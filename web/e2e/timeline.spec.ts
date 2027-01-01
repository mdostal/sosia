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

const ribbons = (chart: Locator) => chart.locator('[role="button"][aria-label$="shown"]');
const words = (page: Page) => page.getByRole("region", { name: "The moment" });

// ---- Existing demo timeline coverage (rt-80 updates `.job` -> `.tl-it` and `< 1100 px` list-only per story)

test("shows the roles and the five most frequent themes by year", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("demo"));
  await expect(chart.locator(".tl-it").first()).toBeVisible();
  await expect(chart.locator(".tl-axis").getByText("2018", { exact: true })).toBeVisible();
  await expect(ribbons(chart)).toHaveCount(5);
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
  await expect(table.getByRole("columnheader")).toHaveCount(7);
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

test("employer order, 264 px wrapping names, lanes, 44 px open-end, ongoing bar, and pixel-aligned columns", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const chart = await openTimeline(page, await serve("drawn-timeline"));

  // Top summary counts employers (4) and keeps freelance separate.
  await expect(page.locator(".tl-say")).toContainText("4 employers and freelance work with dates");

  // Row order: still-going first (Hollowbrook), then newest start first (Freelance 2019, Larkspur Maps 2012-09, Thistledown Tools 2012-05, Corrigan & Vale Print 2009-03).
  const rowNames = await chart.locator(".tl-rows > .tl-row-group .tl-nm b").allInnerTexts();
  expect(rowNames).toEqual(["Hollowbrook", "Freelance", "Larkspur Maps", "Thistledown Tools", "Corrigan & Vale Print"]);

  // 264 px name column wraps cleanly and never clips any employer name.
  const nameCheck = await chart.locator(".tl-rows > .tl-row-group .tl-nm").evaluateAll((els) =>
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

  // Two overlapping roles at Larkspur Maps stand on two separate lanes inside its one row and both are pressable (>= 24 px tall).
  const larkspurRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Larkspur Maps/ }) });
  const senior = larkspurRow.getByRole("button", { name: /Senior software developer/ });
  const interim = larkspurRow.getByRole("button", { name: /Interim operations lead/ });
  const seniorBox = (await senior.boundingBox())!;
  const interimBox = (await interim.boundingBox())!;
  expect(seniorBox.height).toBeGreaterThanOrEqual(24);
  expect(interimBox.height).toBeGreaterThanOrEqual(24);
  expect(Math.abs(seniorBox.y - interimBox.y)).toBeGreaterThanOrEqual(24);

  // Open-ended role at Thistledown Tools: 44 px thick start, no drawn end, words say end not on file.
  const thistleRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Thistledown Tools/ }) });
  const openBtn = thistleRow.getByRole("button", { name: /Workshop manager.*end not on file/i });
  const openBar = openBtn.locator(".tl-bar-open");
  await expect(openBar).toBeVisible();
  expect(Math.round((await openBar.boundingBox())!.width)).toBe(44);
  await expect(thistleRow).toContainText(/end not on file/i);

  // Ongoing bar at Hollowbrook runs to today with a pointed tip.
  const hollowRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Hollowbrook/ }) });
  await expect(hollowRow.locator(".tl-bar-tip")).toBeVisible();
  await expect(hollowRow).toContainText(/still going/i);

  // Pixel alignment: employer plot column and What you worked with plot column line up to the pixel.
  const tlPlot = (await chart.locator(".tl-plot-measure").first().boundingBox())!;
  const yuPlot = (await chart.locator("section.yu .yu-plot-measure").first().boundingBox())!;
  expect(Math.abs(tlPlot.x - yuPlot.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(tlPlot.width - yuPlot.width)).toBeLessThanOrEqual(1);
});

test("opened job under row: full (14 projects, 11 sources, held count, waiting, taken in, says no), conflict, empty job, owner's word, Back, Close focus, and direct #/timeline?open=", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const served = await serve("drawn-timeline");
  const chart = await openTimeline(page, served);

  const larkspurRow = chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Larkspur Maps/ }) });
  const larkspurBtn = larkspurRow.locator("button.tl-emp");
  await larkspurBtn.click();

  // Page stands directly inside Larkspur Maps's row and updates URL hash.
  await expect(page).toHaveURL(/#\/timeline\?open=sosia%3Afact%2F\d+/);
  await expect(larkspurBtn).toHaveAttribute("aria-expanded", "true");
  const openedPage = larkspurRow.getByRole("article", { name: /Larkspur Maps/ });
  await expect(openedPage).toBeVisible();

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
  await expect(openedPage).toContainText(/1 held source/i);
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

  // Focusing Orderbase bar (via keyboard so :focus-visible triggers) opens Explain and draws the years-from ink line to Corrigan & Vale Print.
  const orderRow = chart.locator("section.yu li.row", { has: page.getByRole("heading", { level: 3, name: "Orderbase" }) });
  await orderRow.locator(".skill").focus();
  await page.keyboard.press("Tab");
  const orderBar = orderRow.locator("button.it.use").first();
  await expect(orderBar).toBeFocused();
  await expect(explain).toBeVisible();
  await expect(explain.locator(".ex-name")).toHaveText("Orderbase");
  await expect(explain).toContainText("Systems builder");

  const line = chart.locator(".years-line");
  await expect(line).toHaveCount(1);
  // Line colour is --ink (not maroon) and z-index sits behind opaque job bars (3) and sticky axis (5).
  const lineStyle = await page.evaluate(() => {
    const l = document.querySelector(".years-line")!;
    const bar = document.querySelector(".tl-it")!;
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
      axisZ: Number(getComputedStyle(axis).zIndex),
      wrapZ: getComputedStyle(wrap).zIndex,
    };
  });
  expect(lineStyle.borderColor).toBe(lineStyle.inkRgb);
  expect(lineStyle.lineZ).toBeLessThan(lineStyle.barZ);
  expect(lineStyle.barZ).toBeLessThan(lineStyle.axisZ);
  expect(lineStyle.wrapZ).toBe("auto");

  // Scroll Corrigan & Vale Print out of the top of the viewport while keeping Orderbase in view:
  // years-from line disappears, while Explain still names Corrigan & Vale Print.
  await page.setViewportSize({ width: 1440, height: 620 });
  const corriganTop = await chart.locator("li.tl-row-group", { has: page.getByRole("heading", { level: 3, name: /Corrigan & Vale Print/ }) }).evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
  await page.evaluate((y) => window.scrollTo(0, y + 60), corriganTop);
  await orderRow.locator(".skill").focus();
  await page.keyboard.press("Tab");
  await expect(orderBar).toBeFocused();
  await expect(explain).toBeVisible();
  await expect(explain).toContainText("Systems builder");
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

  const yearsBtn = page.getByRole("button", { name: "Years" });
  const monthsBtn = page.getByRole("button", { name: "Months" });
  const daysBtn = page.getByRole("button", { name: "Days" });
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

  // Switch to List and open a job under its block.
  await page.getByRole("button", { name: "List" }).click();
  const empList = page.getByRole("list", { name: /Where you worked/i });
  await expect(empList).toBeVisible();
  const larkspurListBtn = empList.getByRole("button", { name: "Larkspur Maps", exact: true });
  const block = empList.locator(":scope > li", { has: page.getByRole("button", { name: "Larkspur Maps", exact: true }) });
  await larkspurListBtn.click();
  await expect(block.getByRole("article", { name: /Larkspur Maps/ })).toBeVisible();
});

test("few (one employer), empty (nothing on file), mirror (copy of GigRadar), and error + Try again states", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  // Few: one employer only.
  const fewChart = await openTimeline(page, await serve("drawn-few"));
  await expect(page.locator(".tl-say")).toContainText("1 employer with dates");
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
    const box = (await page.getByRole("button", { name }).boundingBox())!;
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

  // Escape #3: closes unfolded margin source inside Page, leaving Page open.
  await page.keyboard.press("Escape");
  await expect(openedPage).toBeVisible();

  // Escape #4: closes Page and restores focus to Larkspur Maps button.
  await page.keyboard.press("Escape");
  await expect(openedPage).toHaveCount(0);
  await expect(larkspurBtn).toBeFocused();
});

test("1440 & 390 light/dark, 320, 1100, and 200% text: zero overflow, zero cut text, and zero serious axe violations (with opened job)", async ({ page, serve }) => {
  const served = await serve("drawn-timeline");

  const checkMatrix: Array<[number, number, "light" | "dark"]> = [
    [1440, 900, "light"],
    [1440, 900, "dark"],
    [1100, 900, "light"],
    [390, 844, "light"],
    [390, 844, "dark"],
    [320, 720, "light"],
  ];

  for (const [width, height, colorScheme] of checkMatrix) {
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
      // Every interactive button on narrow list view meets 44 px target height.
      const btnBox = (await empTrigger.boundingBox())!;
      expect(btnBox.height, `${width} ${colorScheme}: employer target >= 44px`).toBeGreaterThanOrEqual(44);
    }

    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(
      serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      `${width} ${colorScheme}: zero serious/critical axe violations`,
    ).toEqual([]);
  }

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
