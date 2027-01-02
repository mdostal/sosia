// The drawn timeline with the opened job (rt-80, PANT-4875), on made-up twins only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

async function openTimeline(page: Page, url: Parameters<typeof openWindow>[1]): Promise<Locator> {
  await openWindow(page, url);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
  await page.getByRole("link", { name: "Timeline" }).click();
  const chart = page.getByRole("group", { name: /years: what you did/ });
  await expect(chart).toBeVisible();
  return chart;
}

async function openTimelineAny(page: Page, url: Parameters<typeof openWindow>[1]): Promise<void> {
  await openWindow(page, url);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
  await page.getByRole("link", { name: "Timeline" }).click();
  await expect(page.locator(".timeline, .tl-error")).toBeVisible();
}

/** Every tray, one by one: a list of the closed ones would shrink while it is walked. */
async function openTrays(page: Page): Promise<void> {
  const all = page.locator("section.off h3 > button");
  await expect(all.first()).toBeVisible();
  for (let i = 0; i < (await all.count()); i += 1) {
    if ((await all.nth(i).getAttribute("aria-expanded")) === "false") await all.nth(i).click();
    await expect(all.nth(i)).toHaveAttribute("aria-expanded", "true");
  }
}

const ribbons = (chart: Locator) => chart.locator('[role="button"][aria-label$="shown"]');
const words = (page: Page) => page.getByRole("region", { name: "The moment" });

// ---- Existing demo timeline coverage (rt-80 updates `.job` -> `.tl-it` and `< 1100 px` list-only per story)

test("shows the roles, and only the themes that have a dated moment, by year", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("demo"));
  await expect(chart.locator(".tl-it").first()).toBeVisible();
  await expect(chart.locator(".tl-axis").getByText("2018", { exact: true })).toBeVisible();
  // The made-up twin has five themes, and one of them a date.
  await expect(ribbons(chart)).toHaveCount(1);
  // Empty years stay empty; nothing calls them a gap in work.
  await expect(page.locator("main")).not.toContainText(/gap|unemploy|out of work|between jobs|no job/i);
});

test("a moment's words take at most two clicks, by mouse; the keyboard gets there too", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("demo"));
  let clicks = 0;
  await chart.locator("[data-dot]").first().click();
  clicks += 1;
  await expect(words(page).getByRole("heading", { level: 2 })).toBeVisible();
  await expect(words(page).locator(".q")).not.toBeEmpty();
  await words(page).getByRole("button", { name: "Open its source" }).click();
  clicks += 1;
  await expect(page.getByRole("complementary", { name: "Source" })).toBeVisible();
  // The metric timeline.steps_to_a_source.
  console.log(`timeline.steps_to_a_source=${clicks}`);
  expect(clicks).toBeLessThanOrEqual(2);

  await page.keyboard.press("Escape");
  const last = chart.locator("[data-dot]").last();
  await last.focus();
  await page.keyboard.press("Enter");
  await expect(last).toHaveAttribute("aria-pressed", "true");
  await expect(words(page).getByRole("button", { name: "Open its source" })).toBeVisible();
});

test("a picked moment's line is drawn down to the words, and stays (mo-pin)", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("demo"));
  await chart.locator("[data-dot]").first().click();
  const pin = chart.locator("svg .mo-pin");
  // Its clip has an end to draw towards; without one it is hidden for half the time.
  const [half, end] = await pin.evaluate((el) => {
    const [a] = el.getAnimations();
    a!.pause();
    const at = (ms: number) => ((a!.currentTime = ms), getComputedStyle(el).clipPath);
    const read = [at(210), at(419)];
    a!.finish();
    return read.map((clip) => Number(/([\d.]+)%/.exec(clip)?.[1] ?? 0));
  });
  expect(half).toBeGreaterThan(end!);
  expect(half).toBeLessThan(100);
  // The line has no width of its own, and the clip must not cut it away.
  const r = (await pin.boundingBox())!;
  const clip = { x: Math.floor(r.x - 3), y: Math.ceil(r.y + r.height / 2), width: 8, height: 4 };
  const seen = await page.screenshot({ clip });
  await pin.evaluate((el) => (el.style.visibility = "hidden"));
  expect(seen.equals(await page.screenshot({ clip }))).toBe(false);
});

test("counts the pieces without a date and lists them", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, await serve("demo"));
  const undated = page.getByRole("button", { name: /Moments without a date/ });
  await undated.click();
  await expect(undated).toHaveAttribute("aria-expanded", "true");
  const n = Number((await undated.locator(".n").innerText()).replace(/,/g, ""));
  expect(n).toBeGreaterThan(0);
  await expect(page.locator("#tray-moments ul.pieces li")).toHaveCount(Math.min(n, 10));
});

test("gives a screen reader the same years and themes as a table", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, await serve("demo"));
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveText(["Year", "What you did", "Brazing"]);
  await expect(table.getByRole("rowheader", { name: "2018" })).toHaveCount(1);
  await expect(table.getByRole("rowheader", { name: "2025" })).toHaveCount(1);
});

test("with reduced motion, zooming slides nothing", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const chart = await openTimeline(page, await serve("demo"));
  await chart.locator("[data-dot]").first().click();
  await page.getByRole("button", { name: "Months" }).click();
  await expect(page.locator(".tl-window")).toContainText("2025");
  const stretch = page.locator(".tl-ribbons");
  for (let i = 0; i < 5; i++) {
    const t = await stretch.evaluate((el) => getComputedStyle(el).transform);
    expect(["none", "matrix(1, 0, 0, 1, 0, 0)"]).toContain(t);
    await page.waitForTimeout(40);
  }
});

test("passes axe with nothing serious on demo", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("demo"));
  await chart.locator("[data-dot]").first().click();
  await expect(words(page).locator(".q")).toBeVisible();
  await expect(words(page)).toHaveCSS("opacity", "1");
  await expect(page.getByRole("region", { name: "The theme" })).toHaveCSS("opacity", "1");
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
});

// ---- Drawn timeline with opened job (rt-80) ----

test("employer order, full 1440 width, non-overlapping axis, 264 px names, lanes, 44 px open-end, ongoing, School & certificates, legend, denied exclusion, and 3-plot pixel alignment", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("drawn-timeline"));

  // Item 9: top summary counts 4 employers, freelance, names ongoing role, and links to undated work.
  await expect(page.locator(".tl-say")).toContainText("4 employers with dates since 2009, and freelance. Still going: lead builder at Hollowbrook.");
  const undatedLink = page.locator(".tl-say button.tl-jump");
  await expect(undatedLink).toContainText("1 job has no date");

  // Blocker 1: owner-denied role/employer is absent everywhere (rows, table, axis span does not extend to 2006).
  await expect(page.locator("main")).not.toContainText("Denied night shift");
  await expect(page.locator("main")).not.toContainText("Denied Co");
  await expect(chart.locator(".tl-axis")).not.toContainText("2006");

  // Blocker 2: accessible table counts open-ended Workshop manager ONLY in 2012 with "end not on file", never in later years.
  const table = page.getByRole("table");
  const row2012 = table.locator("tr", { has: page.locator('th[scope="row"]', { hasText: /^2012$/ }) });
  await expect(row2012).toContainText("Workshop manager, end not on file");
  const row2013 = table.locator("tr", { has: page.locator('th[scope="row"]', { hasText: /^2013$/ }) });
  await expect(row2013).not.toContainText("Workshop manager");
  const row2025 = table.locator("tr", { has: page.locator('th[scope="row"]', { hasText: /^2025$/ }) });
  await expect(row2025).not.toContainText("Workshop manager");

  // Item 3: at 1440 px, the timeline uses full available width (approx 208..1400, >= 1150 px wide).
  const surfaceBox = (await chart.boundingBox())!;
  expect(surfaceBox.width).toBeGreaterThanOrEqual(1150);

  // Item 1: no two axis labels overlap (including "today" vs "2027").
  const axisOverlap = await chart.locator(".tl-axis b").evaluateAll((els) => {
    const boxes = els
      .filter((el) => (el.textContent ?? "").trim().length > 0)
      .map((el) => ({ text: el.textContent!.trim(), r: el.getBoundingClientRect() }))
      .sort((a, b) => a.r.left - b.r.left);
    for (let i = 1; i < boxes.length; i++) {
      if (boxes[i]!.r.left < boxes[i - 1]!.r.right - 0.5) {
        return `${boxes[i - 1]!.text} overlaps ${boxes[i]!.text}`;
      }
    }
    return null;
  });
  expect(axisOverlap).toBeNull();

  // Row order: still-going first (Hollowbrook), then newest start first (Freelance 2019, Larkspur Maps 2012-09, Thistledown Tools 2012-05, Corrigan & Vale Print 2009-03).
  const rowNames = await chart.locator(".tl-rows:not(.tl-rows-learned) > .tl-row-group .tl-nm b").allInnerTexts();
  expect(rowNames).toEqual(["Hollowbrook", "Freelance", "Larkspur Maps", "Thistledown Tools", "Corrigan & Vale Print"]);

  // 264 px name column wraps cleanly and never clips any employer name.
  const nameCheck = await chart.locator(".tl-rows:not(.tl-rows-learned) > .tl-row-group .tl-nm").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      const b = el.querySelector("b")!;
      return { width: Math.round(r.width), clipped: b.scrollWidth > b.clientWidth + 1 };
    }),
  );
  for (const item of nameCheck) {
    expect(item.width).toBe(264);
    expect(item.clipped).toBe(false);
  }

  // Two overlapping roles at Larkspur Maps stand on two separate lanes inside its one row and carry role dates (item 8).
  const larkspurRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Larkspur Maps/ }) });
  const senior = larkspurRow.getByRole("button", { name: /Senior software developer/ });
  const interim = larkspurRow.getByRole("button", { name: /Interim operations lead/ });
  const seniorBox = (await senior.boundingBox())!;
  const interimBox = (await interim.boundingBox())!;
  expect(seniorBox.height).toBeGreaterThanOrEqual(24);
  expect(interimBox.height).toBeGreaterThanOrEqual(24);
  expect(Math.abs(seniorBox.y - interimBox.y)).toBeGreaterThanOrEqual(24);
  await expect(senior).toContainText("Jun 2014 to Feb 2018");

  // Open-ended role at Thistledown Tools: 44 px thick start, quiet "end not on file" without em-dash (item 8).
  const thistleRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Thistledown Tools/ }) });
  const openBtn = thistleRow.getByRole("button", { name: /Workshop manager.*end not on file/i });
  const openBar = openBtn.locator(".tl-bar-open");
  await expect(openBar).toBeVisible();
  expect(Math.round((await openBar.boundingBox())!.width)).toBe(44);
  await expect(openBtn.locator(".tl-bar-extra")).toHaveText("end not on file");
  expect(await openBtn.innerText()).not.toContain("—");

  // Ongoing bar at Hollowbrook runs to today with a pointed tip.
  const hollowRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Hollowbrook/ }) });
  await expect(hollowRow.locator(".tl-bar-tip")).toBeVisible();
  await expect(hollowRow.locator("button.tl-emp")).toContainText("Since Jan 2021");

  // Item 11: School and certificates row + legend showing all rendered shapes.
  const learnedRow = chart.locator(".tl-rows-learned");
  await expect(learnedRow).toBeVisible();
  await expect(learnedRow).toContainText("Metalwork diploma");
  await expect(learnedRow).toContainText("First aid");
  await expect(learnedRow).toContainText("Brazing level 2");
  await expect(learnedRow).toContainText("Wheel truing");
  await expect(learnedRow.locator(".tl-pt.is-school")).toHaveCount(1);
  await expect(learnedRow.locator(".tl-pt.is-past")).toHaveCount(1);
  const legend = chart.locator(".tl-key");
  await expect(legend).toBeVisible();
  for (const text of ["It ended", "Still going: a source says so", "It may have ended or not", "School", "Certificate", "Certificate that ran out", "Waiting for your yes"]) {
    await expect(legend).toContainText(text);
  }

  // Item 9: clicking undated jump link opens #tray-work and reveals Volunteer mechanic.
  await undatedLink.click();
  await expect(page.locator("#tray-work")).toBeVisible();
  await expect(page.locator("#tray-work")).toContainText("Volunteer mechanic");

  // Item 4: 3-plot pixel alignment (Where you worked, What you worked with, and What came up — checked on demo too where ribbons exist).
  const tlPlot = (await chart.locator(".tl-plot-measure").first().boundingBox())!;
  const yuPlot = (await chart.locator("section.yu .yu-plot-measure").first().boundingBox())!;
  expect(Math.abs(tlPlot.x - yuPlot.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(tlPlot.width - yuPlot.width)).toBeLessThanOrEqual(1);
});

test("What came up plot edges line up to the exact pixel with employer and technology plots (item 4)", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("demo"));
  const tlPlot = (await chart.locator(".tl-plot-measure").first().boundingBox())!;
  const camePlot = (await chart.locator(".tl-came-plot-measure").boundingBox())!;
  expect(Math.abs(tlPlot.x - camePlot.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(tlPlot.width - camePlot.width)).toBeLessThanOrEqual(1);
});

test("opened job under row: full (14 projects, 11 sources, held count, waiting, taken in, says no), conflict, empty job, owner's word, Back, Close focus, and direct #/timeline?open=", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const served = await serve("drawn-timeline");
  const chart = await openTimeline(page, served);

  const larkspurRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Larkspur Maps/ }) });
  const larkspurBtn = larkspurRow.locator("button.tl-emp");
  await larkspurBtn.click();

  // Page stands directly inside Larkspur Maps's row, derives Sep 2012 to Feb 2018 from roles (item 2), and updates URL hash.
  await expect(page).toHaveURL(/#\/timeline\?open=sosia%3Afact%2F\d+/);
  await expect(larkspurBtn).toHaveAttribute("aria-expanded", "true");
  const openedPage = larkspurRow.getByRole("article", { name: /Larkspur Maps/ });
  await expect(openedPage).toBeVisible();
  await expect(openedPage.locator(".pg-when")).toContainText("Sep 2012 to Feb 2018");
  await expect(openedPage.locator(".pg-when")).not.toContainText("Years not on file");

  // Item 12: resizing the viewport or taking a fullPage screenshot does NOT replay the opened Page entry fade.
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    (window as unknown as { __pageAnims?: number }).__pageAnims = 0;
    document.getElementById("tl-opened-page")?.addEventListener("animationstart", () => {
      (window as unknown as { __pageAnims: number }).__pageAnims += 1;
    });
  });
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.waitForTimeout(100);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(100);
  await page.screenshot({ fullPage: true });
  expect(await page.evaluate(() => (window as unknown as { __pageAnims?: number }).__pageAnims ?? 0)).toBe(0);

  // Full state: 14 projects (All 14 expands) and 11 sources (All 11 expands).
  const allProjects = openedPage.getByRole("button", { name: /All 14/ });
  await expect(allProjects).toBeVisible();
  await expect(openedPage.getByText("Kiln atlas")).toHaveCount(0);
  await allProjects.click();
  await expect(openedPage.getByText("Kiln atlas")).toBeVisible();

  const margin = openedPage.getByRole("region", { name: /Where it is written/i });
  const allSources = margin.getByRole("button", { name: /All 11/ });
  await expect(allSources).toBeVisible();
  await allSources.click();
  await expect(margin.getByText("larkspur-note-11.txt")).toBeVisible();

  // Held source is counted only — never leaks held title or passage.
  await expect(openedPage).toContainText("2 held pieces, not shown.");
  await expect(openedPage).not.toContainText("SECRET_DRAWN_HELD_77");
  await expect(openedPage).not.toContainText("larkspur-private-draft.txt");

  // Marks present inside the opened job: taken in automatically (mk-half), waiting (mk-ask), and a source that says no (Sources disagree).
  await expect(openedPage.locator(".mk-half").first()).toBeVisible();
  await expect(openedPage.locator(".mk-ask").first()).toBeVisible();
  await expect(openedPage).toContainText("Sources disagree");

  // Source opens from the margin -> SourcePanel, Escape closes SourcePanel leaving Page open.
  await margin.getByRole("button", { name: /larkspur-note-01\.txt/ }).click();
  await margin.getByRole("button", { name: "Open the paper" }).click();
  const sourcePanel = page.getByRole("complementary", { name: "Source" });
  await expect(sourcePanel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sourcePanel).toBeHidden();
  await expect(openedPage).toBeVisible();

  // Follow "Print orders" link inside Page -> stays under Larkspur Maps, Back returns to Larkspur Maps.
  const printOrdersLink = openedPage.getByRole("link", { name: "Print orders" });
  const printHref = (await printOrdersLink.getAttribute("href"))!;
  await printOrdersLink.click();
  const printPage = larkspurRow.getByRole("article", { name: /Print orders/ });
  await expect(printPage).toBeVisible();
  await expect(page).toHaveURL(new RegExp(printHref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await printPage.getByRole("button", { name: /Back to Larkspur Maps/ }).click();
  await expect(larkspurRow.getByRole("article", { name: /Larkspur Maps/ })).toBeVisible();

  // Pressing another row moves the single page there: Hollowbrook's role has a conflict on top of the page.
  const hollowRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Hollowbrook/ }) });
  await hollowRow.getByRole("button", { name: /Lead builder/ }).click();
  await expect(larkspurRow.getByRole("article")).toHaveCount(0);
  const hollowPage = hollowRow.getByRole("article", { name: /Lead builder/ });
  await expect(hollowPage).toBeVisible();
  await expect(hollowPage).toContainText(/Which one\?|differ|Jun 2020/i);

  // Pressing Thistledown Tools: nothing under the opened job + only the owner's own word.
  const thistleRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Thistledown Tools/ }) });
  const thistleBtn = thistleRow.locator("button.tl-emp");
  await thistleBtn.click();
  const thistlePage = thistleRow.getByRole("article", { name: /Thistledown Tools/ });
  await expect(thistlePage).toBeVisible();
  await expect(thistlePage).toContainText(/No source names a project here/i);
  await expect(thistlePage).toContainText(/Only your own word/i);

  // Close removes Page, clears ?open=, and returns focus to Thistledown Tools's name.
  await thistlePage.getByRole("button", { name: "Close" }).click();
  await expect(thistleRow.getByRole("article")).toHaveCount(0);
  await expect(page).toHaveURL(/#\/timeline$/);
  await expect(thistleBtn).toBeFocused();

  // Direct address: opening #/timeline?open=<Print orders> lands Page directly under Larkspur Maps.
  await page.goto(`${new URL(page.url()).origin}/${printHref}`);
  const directLarkspur = page.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Larkspur Maps/ }) });
  await expect(directLarkspur.getByRole("article", { name: /Print orders/ })).toBeVisible();
});

test("unified Explain box on job and tech bars, and years-from ink line behind job bars, hidden when job scrolled out, with reduced-motion fade", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const served = await serve("drawn-timeline");
  const chart = await openTimeline(page, served);

  // Hovering a job bar opens Explain.
  const jobBar = chart.getByRole("button", { name: /Evening class teacher/ });
  await jobBar.hover();
  const explain = page.locator(".explain");
  await expect(explain).toBeVisible();
  await expect(explain.locator(".ex-name")).toHaveText("Evening class teacher");

  // Focusing Orderbase bar (via keyboard so :focus-visible triggers) opens Explain naming the employer (item 5),
  // frames [data-work-bar] not .tl-it (item 7), and draws the years-from ink line behind opaque text & job bars (item 6).
  const orderRow = chart.locator("section.yu li.row", { has: page.getByRole("heading", { level: 3, name: "Orderbase" }) });
  await orderRow.locator(".skill").focus();
  await page.keyboard.press("Tab");
  const orderBar = orderRow.locator("button.it.use").first();
  await expect(orderBar).toBeFocused();
  await expect(explain).toBeVisible();
  await expect(explain.locator(".ex-name")).toHaveText("Orderbase");
  await expect(explain).toContainText("Corrigan & Vale Print");
  await expect(explain).not.toContainText("Systems builder");

  // Item 7: [data-lit] sits on [data-work-bar] (the bar shape), never on the outer .tl-it button.
  await expect(chart.locator("[data-work-bar][data-lit]")).toHaveCount(1);
  await expect(chart.locator(".tl-it[data-lit]")).toHaveCount(0);

  const line = chart.locator(".years-line");
  await expect(line).toHaveCount(1);
  // Item 6: line colour is --ink, sits behind job bars (3), .yu-head (3), .tl-key (3), and sticky axis (5).
  const lineStyle = await page.evaluate(() => {
    const l = document.querySelector(".years-line")!;
    const bar = document.querySelector(".tl-it")!;
    const yuHead = document.querySelector(".timeline .yu .yu-head")!;
    const tlKey = document.querySelector(".tl-key")!;
    const axis = document.querySelector(".tl-axis")!;
    const wrap = document.querySelector(".tl-jobs-wrap")!;
    const ink = getComputedStyle(document.documentElement).getPropertyValue("--ink").trim();
    const probe = document.createElement("span");
    probe.style.color = ink;
    document.body.appendChild(probe);
    const inkRgb = getComputedStyle(probe).color;
    probe.remove();
    return {
      borderColor: getComputedStyle(l).borderLeftColor,
      inkRgb,
      lineZ: Number(getComputedStyle(l).zIndex),
      barZ: Number(getComputedStyle(bar).zIndex),
      yuHeadZ: Number(getComputedStyle(yuHead).zIndex),
      yuHeadBg: getComputedStyle(yuHead).backgroundColor,
      tlKeyZ: Number(getComputedStyle(tlKey).zIndex),
      tlKeyBg: getComputedStyle(tlKey).backgroundColor,
      axisZ: Number(getComputedStyle(axis).zIndex),
      wrapZ: getComputedStyle(wrap).zIndex,
    };
  });
  expect(lineStyle.borderColor).toBe(lineStyle.inkRgb);
  expect(lineStyle.lineZ).toBeLessThan(lineStyle.barZ);
  expect(lineStyle.lineZ).toBeLessThan(lineStyle.yuHeadZ);
  expect(lineStyle.lineZ).toBeLessThan(lineStyle.tlKeyZ);
  expect(lineStyle.yuHeadBg).not.toBe("rgba(0, 0, 0, 0)");
  expect(lineStyle.tlKeyBg).not.toBe("rgba(0, 0, 0, 0)");
  expect(lineStyle.barZ).toBeLessThan(lineStyle.axisZ);
  expect(lineStyle.wrapZ).toBe("auto");

  // Scroll Corrigan & Vale Print out of the top of the viewport while keeping Orderbase in view:
  // years-from line disappears, while Explain still names Corrigan & Vale Print.
  // A new size closes the box, and the browser tells the page of it at its next drawing: that has to be over before the focus moves.
  const resized = page.evaluate(() => new Promise<void>((done) => window.addEventListener("resize", () => requestAnimationFrame(() => done()), { once: true })));
  await page.setViewportSize({ width: 1440, height: 620 });
  await resized;
  const corriganTop = await chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Corrigan & Vale Print/ }) }).evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
  await page.evaluate((y) => window.scrollTo(0, y + 60), corriganTop);
  await orderRow.locator(".skill").focus();
  await page.keyboard.press("Tab");
  await expect(orderBar).toBeFocused();
  await expect(explain).toBeVisible();
  await expect(explain).toContainText("Corrigan & Vale Print");
  await expect(chart.locator(".years-line")).toHaveCount(0);

  // Reduced motion: mo-pin switches tokens to a 120 ms opacity fade (--mo-shut: 0%, --mo-veil: 0) with no wipe.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await orderRow.locator(".skill").focus();
  await page.keyboard.press("Tab");
  const reducedLine = chart.locator(".years-line.mo-pin");
  await expect(reducedLine).toHaveCount(1);
  const anim = await reducedLine.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      name: cs.animationName,
      duration: cs.animationDuration,
      shut: cs.getPropertyValue("--mo-shut").trim(),
      veil: cs.getPropertyValue("--mo-veil").trim(),
    };
  });
  expect(anim.name).toBe("mo-pin");
  expect(anim.duration).toBe("0.12s");
  expect(anim.shut).toBe("0%");
  expect(anim.veil).toBe("0");
});

test("Years, Months, Days keep the middle year stable, re-pressing is a no-op, and List works", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, await serve("drawn-timeline"));

  const yearsBtn = page.getByRole("button", { name: "Years", exact: true });
  const monthsBtn = page.getByRole("button", { name: "Months", exact: true });
  const daysBtn = page.getByRole("button", { name: "Days", exact: true });
  const winLabel = page.locator(".tl-window");

  const initial = await winLabel.innerText();
  await yearsBtn.click();
  await expect(winLabel).toHaveText(initial);

  await monthsBtn.click();
  const midYear = (await winLabel.innerText()).trim();
  expect(midYear).toMatch(/^\d{4}$/);
  await monthsBtn.click();
  await expect(winLabel).toHaveText(midYear);

  await daysBtn.click();
  await expect(winLabel).toContainText(midYear);

  await yearsBtn.click();
  await expect(winLabel).toHaveText(initial);

  // Switch to List: no scale buttons (blocker 6), jobs first, and opening a job puts Page under its block.
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.getByRole("button", { name: "Years", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Months", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Days", exact: true })).toHaveCount(0);
  const empList = page.getByRole("list", { name: /Where you worked/i });
  await expect(empList).toBeVisible();
  const larkspurListBtn = empList.getByRole("button", { name: "Larkspur Maps", exact: true });
  const block = empList.locator(":scope > li", { has: page.getByRole("button", { name: "Larkspur Maps", exact: true }) });
  await larkspurListBtn.click();
  await expect(block.getByRole("article", { name: /Larkspur Maps/ })).toBeVisible();
});

test("opening a row below a tall opened Page does not jump (normal motion, reduced motion, and keyboard Enter, blocker 3)", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const served = await serve("drawn-timeline");

  const runCheck = async (mode: "mouse" | "reduced" | "keyboard") => {
    await page.emulateMedia({ reducedMotion: mode === "reduced" ? "reduce" : "no-preference" });
    const chart = await openTimeline(page, served);
    const larkspurRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Larkspur Maps/ }) });
    await larkspurRow.locator("button.tl-emp").click();
    const larkspurPage = larkspurRow.getByRole("article", { name: /Larkspur Maps/ });
    await expect(larkspurPage).toBeVisible();
    await larkspurPage.getByRole("button", { name: /All 14/ }).click();
    await expect(larkspurPage.getByText("Kiln atlas")).toBeVisible();

    const thistleRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Thistledown Tools/ }) });
    const thistleBtn = thistleRow.locator("button.tl-emp");
    await thistleBtn.scrollIntoViewIfNeeded();
    const beforeY = (await thistleRow.boundingBox())!.y;

    if (mode === "keyboard") {
      await thistleBtn.focus();
      await page.keyboard.press("Enter");
    } else {
      await thistleBtn.click();
    }
    await expect(thistleRow.getByRole("article", { name: /Thistledown Tools/ })).toBeVisible();
    const afterY = (await thistleRow.boundingBox())!.y;
    expect(Math.abs(afterY - beforeY), `mode=${mode}: pressed row must stay at same viewport y`).toBeLessThanOrEqual(2);
  };

  await runCheck("mouse");
  await runCheck("reduced");
  await runCheck("keyboard");
});

test("what is held shows nowhere: no name, year, lane, count or reason, in the chart, the list, the table and the trays", async ({ page, serve }) => {
  const served = await serve("drawn-timeline");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await openTimelineAny(page, served);
    const main = page.locator("main");
    await expect(page.locator(".tl-say")).toContainText("4 employers with dates since 2009");
    await expect(page.locator(".tl-say")).toContainText("1 job has no date");
    await openTrays(page);
    await expect(main).not.toContainText("SECRET_DRAWN_HELD_77");
    await expect(main).not.toContainText(/\bheld\b/i);
    // The years begin with what is shown, not with what is held.
    await expect(main).not.toContainText(/\b(199\d|200[01])\b/);
    expect(await main.evaluate((el) => el.outerHTML)).not.toContain("SECRET_DRAWN_HELD_77");
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const larkspur = page.locator("li.tl-row-group", { hasText: "Larkspur Maps" });
  await expect(larkspur.locator(".tl-it")).toHaveCount(3);
});

for (const how of ["hold", "forget"] as const) {
  test(`a paper that is ${how === "hold" ? "held" : "forgotten"} from an opened piece leaves nothing of itself on the timeline, also when opened again`, async ({ page, serve }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const chart = await openTimeline(page, await serve("drawn-timeline"));
    const opened = page.locator("#tl-opened-page");
    const row = chart.locator("li.tl-row-group", { hasText: "Larkspur Maps" });
    // The employer's page is read first, and must not be remembered as it was.
    await row.locator("button.tl-emp").click();
    await expect(opened.locator(".pg-title")).toHaveText("Larkspur Maps");
    await expect(opened).toContainText("Interim operations lead");
    await page.keyboard.press("Escape");
    await expect(opened).toHaveCount(0);

    await row.getByRole("button", { name: /Interim operations lead/ }).click();
    await expect(opened.locator(".pg-title")).toHaveText("Interim operations lead");
    await opened.getByRole("button", { name: /larkspur-note-03\.txt/ }).first().click();
    await page.getByRole("button", { name: "Open the paper" }).first().click();
    const source = page.getByRole("complementary", { name: "Source" });
    if (how === "hold") {
      await source.getByRole("button", { name: /^Hold this paper/ }).click();
    } else {
      await source.getByRole("button", { name: "Forget this source" }).click();
      await source.getByRole("button", { name: "Forget it" }).click();
    }
    await expect(opened).toHaveCount(0);
    await expect(chart).not.toContainText("Interim operations lead");

    await page.keyboard.press("Escape");
    await chart.locator("li.tl-row-group", { hasText: "Senior software developer" }).getByRole("button", { name: /Senior software developer/ }).click();
    await expect(opened.locator(".pg-title")).toHaveText("Senior software developer");
    await expect(page.locator("main")).not.toContainText("Interim operations lead");
    if (how === "hold") {
      await page.keyboard.press("Escape");
      await row.locator("button.tl-emp").click();
      await expect(opened.locator(".pg-title")).toHaveText("Larkspur Maps");
      await expect(page.locator("main")).not.toContainText("Interim operations lead");
    }
  });
}

for (const close of ["Close", "Escape"] as const) {
  test(`after a hold two pages deep no held name is left to go back to, and ${close} closes the panel alone`, async ({ page, serve }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const chart = await openTimeline(page, await serve("drawn-timeline"));
    const opened = page.locator("#tl-opened-page");
    const title = opened.locator(".pg-title");
    const source = page.getByRole("complementary", { name: "Source" });
    const hold = async (paper: RegExp) => {
      await opened.getByRole("button", { name: paper }).first().click();
      await page.getByRole("button", { name: "Open the paper" }).first().click();
      await source.getByRole("button", { name: /^Hold this paper/ }).click();
      await expect(source.getByRole("button", { name: /^Let it go/ })).toBeVisible();
    };
    const shut = async () => {
      if (close === "Close") await source.getByRole("button", { name: "Close", exact: true }).click();
      else await page.keyboard.press("Escape");
      await expect(source).toHaveCount(0);
    };
    const row = chart.locator("li.tl-row-group", { hasText: "Larkspur Maps" });
    await row.getByRole("button", { name: /Interim operations lead/ }).click();
    await opened.locator("[data-link]", { hasText: "Larkspur Maps" }).first().click();
    await expect(title).toHaveText("Larkspur Maps");
    await hold(/larkspur-note-03\.txt/);
    await expect(page.locator("main")).not.toContainText("Interim operations lead");
    await shut();
    // The page stays, its title has the focus, and nothing leads back to what is held.
    await expect(title).toHaveText("Larkspur Maps");
    await expect(title).toBeFocused();
    await expect(opened.getByText(/^Back/)).toHaveCount(0);

    // A piece that is gone closes its page: the focus goes to the row it stood under.
    await page.keyboard.press("Escape");
    await expect(opened).toHaveCount(0);
    await row.getByRole("button", { name: /Senior software developer/ }).click();
    await expect(title).toHaveText("Senior software developer");
  });
}

test("the page of a piece that goes with its paper closes, and the focus goes to its row", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("drawn-timeline"));
  const opened = page.locator("#tl-opened-page");
  const row = chart.locator("li.tl-row-group", { hasText: "Larkspur Maps" });
  await row.getByRole("button", { name: /Interim operations lead/ }).click();
  await opened.getByRole("button", { name: /larkspur-note-03\.txt/ }).first().click();
  await page.getByRole("button", { name: "Open the paper" }).first().click();
  const source = page.getByRole("complementary", { name: "Source" });
  await source.getByRole("button", { name: /^Hold this paper/ }).click();
  await expect(opened).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(source).toHaveCount(0);
  await expect(row.locator("button.tl-emp")).toBeFocused();
});

test("a career whose jobs have no employer on file is counted, and says what is still going", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimelineAny(page, await serve("career-full"));
  await expect(page.locator(".tl-say")).toContainText("6 pieces of work with dates since 2009, employers not on file. Still going: principal builder.");
  await openTimelineAny(page, await serve("career-few"));
  await expect(page.locator(".tl-say")).toContainText("2 jobs with dates since 2015, employers not on file.");
});

test("a fact whose source is only gone is shown and waits, and is never called a held piece", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("drawn-edges"));
  const row = chart.locator("li.tl-row-group", { hasText: "Buoy keeper" });
  await expect(row.locator(".tl-it .mk-ask")).toBeVisible();
  await expect(row.locator(".tl-it")).toHaveAttribute("aria-label", /waits for your yes/);
  await page.getByRole("button", { name: /1 job has no date/ }).click();
  await expect(page.locator("#tray-work")).toContainText("Lock hand");
  await row.locator("button.tl-emp").click();
  await expect(page.locator("#tl-opened-page .pg-title")).toHaveText("Buoy keeper");
  await expect(page.locator("#tl-opened-page .pg-sure")).toContainText(/waits for your yes/i);
  await expect(page.locator("main")).not.toContainText(/held piece/i);
});

test("few (one employer), empty (nothing on file), mirror (copy of GigRadar), and error + Try again states", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  // Few: one employer only.
  const fewChart = await openTimeline(page, await serve("drawn-few"));
  await expect(page.locator(".tl-say")).toContainText("One employer with dates");
  await expect(fewChart.locator(".tl-rows > .tl-row-group")).toHaveCount(1);

  // Empty: nothing on file.
  await openTimelineAny(page, await serve("empty"));
  await expect(page.locator(".timeline")).toContainText(/Nothing on file has a date yet/i);

  // Mirror: copy of GigRadar opens and says why it cannot write.
  const mirrorChart = await openTimeline(page, await serve("mirror"));
  await expect(page.locator(".timeline")).toContainText(/copy of what GigRadar holds/i);
  const firstEmp = mirrorChart.locator("button.tl-emp").first();
  await firstEmp.click();
  await expect(mirrorChart.getByRole("article")).toContainText(/open everything here and change nothing/i);

  // Error on timeline load + opened Page load: shows "Nothing was changed." and recovers on Try again.
  let failThemes = true;
  let failOpened = true;
  await page.route("**/api/themes", (route) =>
    failThemes ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "failed", message: "boom" } }) }) : route.continue(),
  );
  await page.route("**/api/opened/*", (route) =>
    failOpened ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "failed", message: "boom" } }) }) : route.continue(),
  );
  await openTimelineAny(page, await serve("drawn-timeline"));
  const topAlert = page.locator(".tl-error");
  await expect(topAlert).toContainText("Nothing was changed.");
  failThemes = false;
  await topAlert.getByRole("button", { name: "Try again" }).click();
  const recovered = page.getByRole("group", { name: /years: what you did/ });
  await expect(recovered).toBeVisible();

  const larkspurRow = recovered.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Larkspur Maps/ }) });
  await larkspurRow.locator("button.tl-emp").click();
  await expect(larkspurRow.getByRole("alert")).toContainText("Nothing was changed.");
  failOpened = false;
  await larkspurRow.getByRole("button", { name: "Try again" }).click();
  await expect(larkspurRow.getByRole("article", { name: /Larkspur Maps/ })).toContainText("Print orders");
});

test("1099 px is list-only with no Chart toggle and no hover box; 1100 px shows the drawn chart", async ({ page, serve }) => {
  const served = await serve("drawn-timeline");

  // 1099 px: list only, no Chart button, pressing opens Page under its block, hover raises no .explain box.
  await page.setViewportSize({ width: 1099, height: 844 });
  await openTimelineAny(page, served);
  await expect(page.getByRole("button", { name: "Chart" })).toHaveCount(0);
  const empList = page.getByRole("list", { name: /Where you worked/i });
  await expect(empList).toBeVisible();
  const larkspurBtn = empList.getByRole("button", { name: "Larkspur Maps", exact: true });
  await larkspurBtn.hover();
  await page.waitForTimeout(200);
  await expect(page.locator(".explain")).toHaveCount(0);
  await larkspurBtn.click();
  const block = empList.locator(":scope > li", { has: page.getByRole("button", { name: "Larkspur Maps", exact: true }) });
  await expect(block.getByRole("article", { name: /Larkspur Maps/ })).toBeVisible();

  // 1100 px: drawn chart appears with Chart/List toggle.
  await page.setViewportSize({ width: 1100, height: 844 });
  await expect(page.getByRole("group", { name: /years: what you did/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Chart" })).toBeVisible();
});

test("keyboard walkthrough: reading order, 44 px targets, Enter acts, and Escape closes Explain -> SourcePanel -> Page one layer at a time", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("drawn-timeline"));

  // Every top control and employer name button meets 44 px target height.
  for (const name of ["Chart", "List", "Years", "Months", "Days"]) {
    const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
    expect(box.height, name).toBeGreaterThanOrEqual(44);
  }
  const larkspurRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Larkspur Maps/ }) });
  const larkspurBtn = larkspurRow.locator("button.tl-emp");
  expect((await larkspurBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // Enter opens Larkspur Maps Page; open SourcePanel from margin; hover a bar to open Explain on top.
  await larkspurBtn.focus();
  await page.keyboard.press("Enter");
  const openedPage = larkspurRow.getByRole("article", { name: /Larkspur Maps/ });
  await expect(openedPage).toBeVisible();

  const margin = openedPage.getByRole("region", { name: /Where it is written/i });
  await margin.getByRole("button", { name: /larkspur-note-01\.txt/ }).click();
  await margin.getByRole("button", { name: "Open the paper" }).click();
  const sourcePanel = page.getByRole("complementary", { name: "Source" });
  await expect(sourcePanel).toBeVisible();

  await chart.getByRole("button", { name: /Evening class teacher/ }).hover();
  await expect(page.locator(".explain")).toBeVisible();

  // Escape #1: closes ONLY Explain.
  await page.keyboard.press("Escape");
  await expect(page.locator(".explain")).toHaveCount(0);
  await expect(sourcePanel).toBeVisible();
  await expect(openedPage).toBeVisible();

  // Escape #2: closes ONLY SourcePanel.
  await page.keyboard.press("Escape");
  await expect(sourcePanel).toBeHidden();
  await expect(openedPage).toBeVisible();

  // Move focus outside #tl-opened-page (to Years button, blocker 5):
  // Escape #3 still folds ONLY the unfolded margin source inside Page, leaving Page open!
  await page.getByRole("button", { name: "Years", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(openedPage).toBeVisible();
  await expect(margin.getByRole("button", { name: "Open the paper" })).toHaveCount(0);

  // Escape #4 (with focus outside Page): closes Page and restores focus to Larkspur Maps button.
  await page.getByRole("button", { name: "Years", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(openedPage).toHaveCount(0);
  await expect(larkspurBtn).toBeFocused();
});

const checkMatrix: Array<[number, number, "light" | "dark"]> = [
  [1440, 900, "light"],
  [1440, 900, "dark"],
  [1100, 900, "light"],
  [390, 844, "light"],
  [390, 844, "dark"],
  [320, 720, "light"],
];

// One test for each width and theme: each has the time limit to itself.
for (const [width, height, colorScheme] of checkMatrix) {
  test(`${width} ${colorScheme}: zero overflow, zero cut text, >=14 px list text, phone jobs-first & token font, and zero serious axe violations`, async ({ page, serve }) => {
    const served = await serve("drawn-timeline");
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width, height });
    await openTimelineAny(page, served);
    // Open Larkspur Maps Page so both timeline and opened job are audited at every viewport/theme.
    const empTrigger =
      width >= 1100
        ? page.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Larkspur Maps/ }) }).locator("button.tl-emp")
        : page.getByRole("list", { name: /Where you worked/i }).getByRole("button", { name: "Larkspur Maps", exact: true });
    await empTrigger.click();
    await expect(page.getByRole("article", { name: /Larkspur Maps/ })).toBeVisible();
    await still(page);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow, `${width} ${colorScheme}: no horizontal overflow`).toBe(false);

    if (width < 1100) {
      // Item 10: jobs first before What you worked with, no skip link, token font, employer names in What you worked with.
      const orderOk = await page.evaluate(() => {
        const worked = document.getElementById("tl-worked-h");
        const withH = document.getElementById("yu-h");
        return Boolean(worked && withH && (worked.compareDocumentPosition(withH) & Node.DOCUMENT_POSITION_FOLLOWING));
      });
      expect(orderOk, `${width} ${colorScheme}: jobs before What you worked with`).toBe(true);
      await expect(page.locator("a.to-years")).toHaveCount(0);
      await expect(page.locator("section.yu")).toContainText("From your time at Corrigan & Vale Print");
      await expect(page.locator("section.yu")).not.toContainText("From your time at Senior software developer");

      const roleFont = await page.locator(".tl-role-btn small").first().evaluate((el) => getComputedStyle(el).fontFamily);
      expect(roleFont.toLowerCase(), `${width} ${colorScheme}: token body font`).toContain("alegreya sans");

      // Every interactive button on narrow list view meets 44 px target height.
      const btnBox = (await empTrigger.boundingBox())!;
      expect(btnBox.height, `${width} ${colorScheme}: employer target >= 44px`).toBeGreaterThanOrEqual(44);

      // Blocker 7: restored per-element cut-text check and >= 14 px font-size check on narrow list view.
      const cutAndFont = await page.evaluate(() => {
        const cut: string[] = [];
        const tiny: string[] = [];
        for (const el of document.querySelectorAll("main *")) {
          if (el.closest(".tl-table")) continue;
          const cs = getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden" || cs.clip === "rect(0px, 0px, 0px, 0px)") continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.right > window.innerWidth + 0.5 || r.left < -0.5) cut.push(`${el.outerHTML.slice(0, 60)} (${Math.round(r.left)}..${Math.round(r.right)} > ${window.innerWidth})`);
          const directText = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent?.trim()).map((n) => n.textContent!.trim()).join(" ");
          if (!directText) continue;
          const fs = parseFloat(cs.fontSize);
          if (fs > 0 && fs < 14) {
            tiny.push(`${el.tagName}.${el.className}: ${fs}px "${directText.slice(0, 30)}"`);
          }
        }
        return { cut, tiny };
      });
      expect(cutAndFont.cut, `${width} ${colorScheme}: no cut text`).toEqual([]);
      expect(cutAndFont.tiny, `${width} ${colorScheme}: all visible text >= 14px`).toEqual([]);
    }

    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(
      serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      `${width} ${colorScheme}: zero serious/critical axe violations`,
    ).toEqual([]);
  });
}

test("200% text at 1440: zero overflow, and both charts keep one axis", async ({ page, serve }) => {
  const served = await serve("drawn-timeline");
  // 200% text size at 1440 px: zero horizontal overflow and employer/tech plot columns stay aligned.
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, served);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const tlPlot200 = (await chart.locator(".tl-plot-measure").first().boundingBox())!;
  const yuPlot200 = (await chart.locator("section.yu .yu-plot-measure").first().boundingBox())!;
  expect(Math.abs(tlPlot200.x - yuPlot200.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(tlPlot200.width - yuPlot200.width)).toBeLessThanOrEqual(1);
});

test("two employers of one name stay two with their own roles, and what the owner denied stands nowhere", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("drawn-edges"));
  const rows = chart.locator('li.tl-row-group[data-employer]:not([data-row-key^="solo:"])');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Harbour pilot" })).not.toContainText("Mate");
  await expect(rows.filter({ hasText: "Deck hand" })).toContainText("Mate");
  await expect(page.locator(".tl-say")).toContainText("2 employers with dates since 2005");
  await openTrays(page);
  await rows.filter({ hasText: "Deck hand" }).locator("button.tl-emp").click();
  await expect(page.locator("#tl-opened-page")).toContainText("Mate");
  await expect(page.locator("body")).not.toContainText("DENIED");
  await page.getByRole("button", { name: "List" }).click();
  await expect(page.locator("#tl-worked-list")).toContainText("Harbour pilot");
  await expect(page.locator("body")).not.toContainText("DENIED");
});

test("no two axis labels overlap at any scale or width, also with larger text", async ({ page, serve }) => {
  const served = await serve("drawn-timeline");
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, served);
  const clashes = () =>
    page.evaluate(() => {
      const found: string[] = [];
      for (const axis of document.querySelectorAll(".tl-axis-plot, .yu-axis")) {
        const boxes = [...axis.querySelectorAll("b")]
          .filter((b) => (b.textContent || b.getAttribute("data-label") || "") !== "")
          .map((b) => ({ text: b.textContent || b.getAttribute("data-label"), r: b.getBoundingClientRect() }))
          .sort((a, b) => a.r.left - b.r.left);
        for (let i = 1; i < boxes.length; i++) if (boxes[i]!.r.left < boxes[i - 1]!.r.right - 0.5) found.push(`${boxes[i - 1]!.text} | ${boxes[i]!.text}`);
      }
      return found;
    });
  for (const size of ["100%", "200%"]) {
    await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
    for (const width of [1100, 1250, 1440, 2200]) {
      await page.setViewportSize({ width, height: 900 });
      for (const scale of ["Years", "Months", "Days"]) {
        await page.getByRole("button", { name: scale, exact: true }).click();
        await expect.poll(clashes, { message: `${width} ${size} ${scale}` }).toEqual([]);
      }
    }
  }
});

test("the years-from line crosses no words, and resizing never replays the opened page's entry", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("drawn-timeline"));
  const bar = chart.locator('section.yu button.it.use[aria-label^="Orderbase"]');
  await bar.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await bar.hover();
  await expect(chart.locator(".years-line")).toHaveCount(1);
  await still(page);
  // Along the line, wherever words stand, something opaque lies between them and the line.
  const crossed = await chart.evaluate((surface) => {
    const line = surface.querySelector(".years-line")!.getBoundingClientRect();
    const x = line.left + line.width / 2;
    const bad: string[] = [];
    const walk = document.createTreeWalker(surface, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const el = node.parentElement!;
      if (!node.textContent!.trim() || el.closest(".explain, .visually-hidden")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        if (x < r.left || x > r.right || r.bottom <= line.top || r.top >= line.bottom) continue;
        let covered = false;
        for (let up: Element | null = el; up && up !== surface; up = up.parentElement) {
          const style = getComputedStyle(up);
          if (style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.zIndex !== "auto") covered = true;
          else if (style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.position !== "static") covered = true;
        }
        if (!covered) bad.push(node.textContent!.trim().slice(0, 40));
      }
    }
    return bad;
  });
  expect(crossed).toEqual([]);

  await page.mouse.move(2, 2);
  await page.evaluate(() => window.scrollTo(0, 0));
  await chart.locator("li.tl-row-group", { hasText: "Larkspur Maps" }).locator("button.tl-emp").click();
  await expect(page.locator("#tl-opened-page")).toBeVisible();
  await still(page);
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    document.addEventListener("animationstart", (e) => (e.target as Element).closest("#tl-opened-page") && seen.push(e.animationName));
  });
  for (const [width, height] of [[1440, 700], [1200, 900], [1000, 900], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(250);
  }
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
});

test("no label of a bar is cut or leaves the screen, at any scale or width, also for work with no employer", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, await serve("drawn-edges"));
  await expect(page.locator(".tl-say")).not.toContainText(/freelance/i);
  await expect(page.locator("li.tl-row-group", { hasText: "Independent Advisor" })).toContainText("employer not on file");
  const cut = () =>
    page.evaluate(() => {
      const found: string[] = [];
      const surface = document.querySelector(".tl-surface")!.getBoundingClientRect();
      for (const el of document.querySelectorAll<HTMLElement>(".tl-bar-label, .tl-bar-extra")) {
        const r = el.getBoundingClientRect();
        const inner = [...el.children].map((c) => c.getBoundingClientRect().right);
        if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) found.push(`cut: ${el.textContent} (${el.clientWidth} of ${el.scrollWidth})`);
        else if (Math.max(r.right, ...inner) > surface.right + 0.5) found.push(`outside: ${el.textContent}`);
      }
      return found;
    });
  for (const width of [1100, 1250, 1440, 2200]) {
    await page.setViewportSize({ width, height: 900 });
    for (const scale of ["Years", "Months", "Days"]) {
      await page.getByRole("button", { name: scale, exact: true }).click();
      await expect.poll(cut, { message: `${width} ${scale}` }).toEqual([]);
    }
  }
});

test("pointing at a job or reaching it by keyboard rings its bar, never the wider button around the name", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("drawn-timeline"));
  const job = chart.locator('button.tl-it[aria-label^="Evening class teacher"]');
  const look = () =>
    job.evaluate((el) => {
      const button = getComputedStyle(el);
      const bar = getComputedStyle(el.querySelector(".tl-bar-track")!);
      const solid = getComputedStyle(el.querySelector(".tl-bar-s, .tl-bar-tip")!);
      return { button: [button.boxShadow, button.outlineStyle], bar: bar.outlineStyle, shape: solid.boxShadow !== "none" };
    });
  await job.locator(".tl-bar-track").hover();
  await still(page);
  await expect.poll(async () => (await look()).button[0]).toBe("none");
  expect((await look()).shape).toBe(true);

  await page.mouse.move(2, 2);
  // Reached by keyboard: from the control before it.
  await job.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(job).toBeFocused();
  expect(await look()).toMatchObject({ button: ["none", "none"], bar: "solid" });
});

test("after Back the page stands in the row of the address, in the chart and on the phone", async ({ page, serve }) => {
  const served = await serve("drawn-timeline");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await openTimelineAny(page, served);
    const rows = page.locator(width >= 1100 ? "li.tl-row-group" : "li.tl-em");
    const first = rows.filter({ hasText: "Larkspur Maps" });
    const second = rows.filter({ hasText: "Hollowbrook" });
    await first.locator(width >= 1100 ? "button.tl-emp" : "button.tl-emp-btn").click();
    await expect(first.locator("#tl-opened-page")).toBeVisible();
    await second.locator(width >= 1100 ? "button.tl-emp" : "button.tl-emp-btn").click();
    await expect(second.locator("#tl-opened-page")).toBeVisible();
    await page.goBack();
    await expect(first.locator("#tl-opened-page")).toContainText("Larkspur Maps");
    await expect(second.locator("#tl-opened-page")).toHaveCount(0);
  }
});

for (const width of [1440, 390]) {
  test(`after every open, close, Back and Forward the focus is on the page's title or the pressed button (${width})`, async ({ page, serve }) => {
    await page.setViewportSize({ width, height: 900 });
    await openTimelineAny(page, await serve("drawn-timeline"));
    const emp = (name: string) =>
      width >= 1100
        ? page.locator("li.tl-row-group", { hasText: name }).locator("button.tl-emp")
        : page.locator("li.tl-em", { hasText: name }).locator("button.tl-emp-btn");
    const larkspur = emp("Larkspur Maps"), hollow = emp("Hollowbrook");
    const title = (name: string) => expect(page.locator("#tl-opened-page .pg-title:focus"), `title of ${name}`).toContainText(name);
    const button = (of: Locator) => expect(of).toBeFocused();

    await larkspur.press("Enter");
    await title("Larkspur Maps");
    await page.keyboard.press("Escape");
    await button(larkspur);
    await page.keyboard.press("Enter"); // the second opening
    await title("Larkspur Maps");
    await page.keyboard.press("Escape");
    await button(larkspur);
    await page.keyboard.press("Enter");
    await title("Larkspur Maps");
    await hollow.press("Enter");
    await title("Hollowbrook");
    for (let turn = 0; turn < 2; turn++) {
      await page.goBack();
      await title("Larkspur Maps");
      await page.goForward();
      await title("Hollowbrook");
    }
    await page.locator("#tl-opened-page").getByRole("button", { name: "Close" }).click();
    await button(hollow);
    await page.goBack();
    await title("Hollowbrook");
    await page.goForward();
    await button(hollow);
    // Pressing the open one again closes it.
    await hollow.press("Enter");
    await title("Hollowbrook");
    await hollow.press("Enter");
    await button(hollow);
  });
}

test("a page that is still opening does not take the focus back from where the owner went meanwhile", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimelineAny(page, await serve("drawn-timeline"));
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/opened/*", async (route) => {
    await held;
    await route.continue();
  });
  const emp = (name: string) => page.locator("li.tl-row-group", { hasText: name }).locator("button.tl-emp");
  await emp("Larkspur Maps").press("Enter");
  await expect(page.locator("#tl-opened-page .pg-title:focus")).toContainText("Larkspur Maps");
  await emp("Hollowbrook").focus();
  letGo();
  await expect(page.locator("#tl-opened-page .pg-cols")).toBeVisible();
  await expect(emp("Hollowbrook")).toBeFocused();
});

test("a skill page followed from a job stays in that job's row after Forward and reload", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, await serve("drawn-timeline"));
  const row = page.locator("li.tl-row-group", { hasText: "Corrigan & Vale Print" });
  await row.locator("button.tl-emp").click();
  await row.locator("#tl-opened-page").getByRole("link", { name: "Orderbase" }).or(row.locator("#tl-opened-page").getByRole("button", { name: "Orderbase" })).first().click();
  await expect(row.getByRole("article", { name: /Orderbase/ })).toBeVisible();
  await page.goBack();
  await expect(row.getByRole("article", { name: /Corrigan/ })).toBeVisible();
  await page.goForward();
  await expect(row.getByRole("article", { name: /Orderbase/ })).toBeVisible();
  await page.reload();
  await expect(row.getByRole("article", { name: /Orderbase/ })).toBeVisible();
});

test("a scroll does not cut off the movement of the years-from line", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("drawn-timeline"));
  const bar = chart.locator('section.yu button.it.use[aria-label^="Orderbase"]');
  await bar.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await bar.hover();
  await expect(chart.locator(".years-line.mo-pin")).toHaveCount(1);
  await page.evaluate(() => new Promise<void>((done) => {
    window.addEventListener("scroll", () => requestAnimationFrame(() => requestAnimationFrame(() => done())), { once: true });
    // Up: the page may end right below the bar.
    window.scrollBy(0, -2);
  }));
  await expect(chart.locator(".years-line.mo-pin")).toHaveCount(1, { timeout: 100 });
});

test("in a contrast theme the outline of an open bar is the bar's", async ({ page, serve }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("drawn-timeline"));
  const job = chart.locator('button.tl-it[aria-label^="Evening class teacher"]');
  await job.click();
  await expect(job).toHaveAttribute("aria-expanded", "true");
  const outlines = () => job.evaluate((el) => [getComputedStyle(el).outlineStyle, getComputedStyle(el.querySelector(".tl-bar-track")!).outlineStyle]);
  expect(await outlines()).toEqual(["none", "solid"]);
});

// Record brings an opened title, and on the way back the link one came from, into view. In the timeline a row stands above the page: nothing may jump.
for (const width of [1440, 1180, 390]) {
  for (const by of ["mouse", "keys"] as const) {
    test(`${width} by ${by}: what is opened and what one comes back to stand in view, and nothing jumps`, async ({ page, serve }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openTimelineAny(page, await serve("drawn-timeline"));
      const opened = page.locator("#tl-opened-page");
      const title = opened.locator(".pg-title");
      const row =
        width >= 1100
          ? page.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Larkspur Maps/ }) }).locator("button.tl-emp")
          : page.getByRole("list", { name: /Where you worked/i }).getByRole("button", { name: "Larkspur Maps", exact: true });
      const act = async (target: Locator) => {
        if (by === "mouse") return target.click();
        await target.focus();
        await page.keyboard.press("Enter");
      };
      /** Under the axis that stays at the top, above the bar at the bottom of a phone, and reached by no more than one move. */
      const inView = async (target: Locator, what: string) => {
        await expect(target, what).toBeVisible();
        await still(page);
        const seen = await target.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const axis = document.querySelector(".tl-axis")?.getBoundingClientRect();
          const over = document.elementFromPoint(box.left + Math.min(20, box.width / 2), box.top + Math.min(12, box.height / 2));
          return { top: box.top, bottom: box.bottom, axis: axis && axis.top <= 1 ? axis.bottom : 0, clear: Boolean(over && (el.contains(over) || over.contains(el))) };
        });
        expect(seen.top, `${what}: not above the window`).toBeGreaterThanOrEqual(seen.axis - 1);
        expect(seen.bottom, `${what}: not below the window`).toBeLessThanOrEqual(800);
        expect(seen.clear, `${what}: nothing lies over it`).toBe(true);
      };
      const watch = () =>
        page.evaluate(() => {
          const w = window as unknown as { places: number[] };
          w.places = [];
          const step = () => {
            const y = Math.round(window.scrollY);
            if (w.places.at(-1) !== y) w.places.push(y);
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        });
      const moves = () => page.evaluate(() => {
        const w = window as unknown as { places: number[] };
        const all = w.places;
        w.places = all.slice(-1);
        return all.length - 1;
      });

      await row.scrollIntoViewIfNeeded();
      await still(page);
      await watch();
      await page.waitForTimeout(50);
      const before = (await row.boundingBox())!.y;
      await act(row);
      await inView(title, "the opened title");
      await expect(title).toBeFocused();
      await inView(row, "the pressed row");
      expect(await moves(), "opening moves at most once").toBeLessThanOrEqual(1);
      if (before < 400) expect(Math.abs((await row.boundingBox())!.y - before), "the pressed row stays where it was").toBeLessThanOrEqual(1);

      const link = opened.locator("a, button").filter({ hasText: /^Print orders/ }).first();
      await link.scrollIntoViewIfNeeded();
      await act(link);
      await expect(title).toHaveText("Print orders");
      await inView(title, "the title of what was followed");

      await act(opened.locator(".pg-back"));
      await expect(title).toHaveText("Larkspur Maps");
      await expect(link).toBeFocused();
      await inView(link, "the link one came from");

      await act(link);
      await expect(title).toHaveText("Print orders");
      await page.goBack();
      await expect(title).toHaveText("Larkspur Maps");
      await expect(link).toBeFocused();
      await inView(link, "the link, after the browser's Back");
      await page.goForward();
      await expect(title).toHaveText("Print orders");
      await inView(title, "the title, after the browser's Forward");
      await page.goBack();
      await expect(title).toHaveText("Larkspur Maps");

      await moves();
      await act(opened.getByRole("button", { name: "Close", exact: true }));
      await expect(opened).toHaveCount(0);
      await expect(row).toBeFocused();
      await inView(row, "the row, after closing");
      expect(await moves(), "closing moves at most twice: the page is gone, then the row").toBeLessThanOrEqual(2);
    });
  }
}
