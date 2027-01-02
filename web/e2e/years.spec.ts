// "What you worked with" on today's timeline (rt-50), on made-up twins only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

async function openTimeline(page: Page, url: Parameters<typeof openWindow>[1]): Promise<Locator> {
  await openWindow(page, url);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
  await page.getByRole("link", { name: "Timeline" }).click();
  const group = page.locator("section.yu");
  await expect(group).toBeVisible();
  return group;
}

/** From a technology's page: its first source in the margin (or at its line, narrow), then the paper itself. */
async function openPaper(opened: Locator): Promise<void> {
  await opened.locator(".pg-src-btn").first().click();
  await opened.getByRole("button", { name: "Open the paper" }).first().click();
}

test("all waiting (career): Ledgerline has two outline ? bars (2009-2012, 2012-2016), none at talk year, leaves What came up, and opens its page, and the paper from there at its line", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("career"));
  await expect(group.getByRole("heading", { level: 2, name: "What you worked with" })).toBeVisible();
  await expect(group).toContainText("Sosia found these in your papers.");
  await expect(group).toContainText("means: waiting for your yes. Press a name to see where it is written and answer on its card.");

  const row = group.locator("li.row", { has: page.getByRole("heading", { level: 3, name: "Ledgerline" }) });
  const bars = row.locator("button.it.use");
  await expect(bars).toHaveCount(2);
  await expect(bars.nth(0)).toHaveAttribute("aria-label", /2009 to 2012/);
  await expect(bars.nth(1)).toHaveAttribute("aria-label", /2012 to 2016/);
  await expect(bars.nth(0).locator(".from-job")).toBeVisible();
  await expect(bars.nth(0).locator(".mk-ask")).toBeVisible();
  await expect(bars.nth(1).locator(".from-job")).toBeVisible();
  await expect(bars.nth(1).locator(".mk-ask")).toBeVisible();

  // Target size: bars >= 24 px high on wide viewports.
  for (let i = 0; i < 2; i++) {
    const box = (await bars.nth(i).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(24);
    expect(box.width).toBeGreaterThanOrEqual(24);
  }

  // Ledgerline left "What came up" below.
  const ribbons = page.locator('[role="button"][aria-label$="shown"]');
  const labels = await ribbons.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  expect(labels.join(" ")).not.toContain("Ledgerline");

  // Pressing a bar opens the technology's page under its row (rt-81); a number there opens the paper at its line, where it can be held.
  await bars.nth(0).click();
  const opened = row.getByRole("article", { name: "Ledgerline" });
  await expect(opened.getByRole("link", { name: "Answer on the card" })).toBeVisible();
  await openPaper(opened);
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Built the timetable service on Ledgerline.");
  await expect(panel.getByRole("button", { name: "Hold this paper" })).toBeVisible();

  // Escape closes the paper, then the passage in the margin, then the page, and returns focus to the bar.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(opened.getByRole("button", { name: "Open the paper" })).toHaveCount(0);
  await expect(opened).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  await expect(bars.nth(0)).toBeFocused();
});

test("all waiting (career) at 390 wide: Ledgerline has both jobs, no talk year, 44 px targets, and no horizontal overflow", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const group = await openTimeline(page, await serve("career"));
  const item = group.locator("li.em", { has: page.getByRole("heading", { level: 3, name: "Ledgerline" }) });
  await expect(item).toContainText("2009 to 2012");
  await expect(item).toContainText("2012 to 2016");
  await expect(item).not.toContainText("2025");

  const buttons = item.locator("button.role");
  await expect(buttons).toHaveCount(2);
  for (const btn of await buttons.all()) {
    const box = (await btn.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("full: 34 technologies of six jobs are eight rows, and undrawn ties stand in their tray; keyboard works", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("career-full"));
  // Those of the same job and years share one bar, with all their names.
  await expect(group.locator("li.row")).toHaveCount(8);
  await expect(group.locator("button.skill")).toHaveCount(34);
  await expect(group.getByRole("button", { name: /^All \d+ technologies$/ })).toHaveCount(0);

  // Release (b)'s undrawn line is gone; undrawn ties stand in Work without dates (rt-05).
  await expect(group).not.toContainText("belong to a job whose years are not on file");
  const workTray = page.getByRole("button", { name: /Work without dates/ });
  await workTray.click();
  await expect(page.locator("#tray-work ul.pieces li")).toHaveCount(10);
  await expect(page.locator("#tray-work")).toContainText("used at Evening workshop tutor, years not on file");
  await page.locator("#tray-work").getByRole("button", { name: /Show all 13/ }).click();
  await expect(page.locator("#tray-work ul.pieces li")).toHaveCount(13);

  // Keyboard: Tab from the last name of a row to its first bar, Enter opens the work they share, Escape returns focus to the bar.
  const firstSkill = group.locator("li.row").first().locator(".skill").last();
  const firstBar = group.locator("li.row button.it.use").first();
  await firstSkill.focus();
  await page.keyboard.press("Tab");
  await expect(firstBar).toBeFocused();
  await page.keyboard.press("Enter");
  // The job has a row of its own above: its page stands there, where it always does.
  const opened = page.locator("li.tl-row-group article.opened");
  await expect(opened.locator(".pg-title")).toBeFocused();
  await expect(opened.locator(".pg-title")).toBeInViewport();
  await expect(opened).toHaveAccessibleName(/Junior builder/);
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  await expect(firstBar).toBeFocused();

  // Phone: the same rows, and what they share is said once in each.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(group.locator("li.em")).toHaveCount(8);
  const shared = group.locator("li.em", { has: page.getByRole("button", { name: /^Grafana/ }) });
  expect((await shared.innerText()).match(/2009 to 2012|Mar 2009/g)).toHaveLength(1);
});

test("a life of 90 technologies: 12 rows wide, 8 on the phone, and All opens and closes the rest", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("long-life"));
  await expect(group.locator("li.row")).toHaveCount(12);
  // Keyboard: focus All button, open with Enter, close with Close the list.
  const allBtn = group.getByRole("button", { name: "All 90 technologies" });
  const allBox = (await allBtn.boundingBox())!;
  expect(allBox.height).toBeGreaterThanOrEqual(44);
  await allBtn.focus();
  await page.keyboard.press("Enter");
  await expect(allBtn).toHaveAttribute("aria-expanded", "true");
  expect(await group.locator("li.row").count()).toBeGreaterThan(30);
  await group.getByRole("button", { name: "Close the list" }).click();
  await expect(allBtn).toBeFocused();
  await expect(group.locator("li.row")).toHaveCount(12);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(group.locator("li.em")).toHaveCount(8);
});

test("few: shows every row with no All button", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("career-few"));
  // Three technologies, two of them of the same job and years.
  await expect(group.locator("li.row")).toHaveCount(2);
  await expect(group.locator("li.row .skill")).toHaveCount(3);
  await expect(group.getByRole("button", { name: /^All \d+ technologies$/ })).toHaveCount(0);
});

test("empty before a paper: shows Read a paper leading to Add", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("empty"));
  await expect(group).toContainText("No source says yet where you used what.");
  const link = group.getByRole("link", { name: "Read a paper" });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/#\/add/);
});

test("empty after reading a paper: says no technology named with a job, no Read a paper button", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("career-empty-read"));
  await expect(group).toContainText("Your papers name no technology together with a job. That does not mean there was none.");
  await expect(group.getByRole("link", { name: "Read a paper" })).toHaveCount(0);
});

test("disputed years: shows dashed bar and Which one? mark", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("career-disputed"));
  const bar = group.locator("button.it.use").first();
  await expect(bar.locator(".fuzzy")).toBeVisible();
  await expect(bar.locator(".mk-ask")).toBeVisible();
  await expect(bar).toHaveAttribute("aria-label", /Which one\?/i);
});

test("copy of GigRadar (mirror): opens, says once why it cannot write", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("mirror"));
  await expect(page.getByRole("note", { name: "Copy of GigRadar" })).toHaveCount(1);
  await expect(group).not.toContainText("GigRadar");
  await group.locator("button.skill").first().click();
  const opened = group.locator("article.opened");
  await expect(opened).toBeVisible();
  await expect(opened.getByRole("link", { name: "Answer on the card" })).toHaveCount(0);
  await openPaper(opened);
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("This twin is a copy. Change it in GigRadar.");
  await expect(panel).not.toContainText("Hold this paper");
});

test("error state: says what happened, nothing changed, Try again recovers", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let fail = true;
  await page.route("**/api/spans", (route) => (fail ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ code: "failed", message: "boom" }) }) : route.continue()));
  const group = await openTimeline(page, await serve("career"));
  await expect(group.getByRole("alert")).toContainText("Sosia could not read this just now. Nothing was changed.");
  fail = false;
  await group.getByRole("button", { name: "Try again" }).click();
  await expect(group.getByRole("heading", { level: 3, name: "Ledgerline" })).toBeVisible();
  await expect(group.getByRole("heading", { level: 2, name: "What you worked with" })).toBeFocused();
});

test("reduced motion, 320 px, 1100 px, 200% text, light and dark pass axe with no serious violations", async ({ page, serve }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const served = await serve("career-full");

  for (const [width, height, colorScheme] of [
    [1440, 900, "light"],
    [1440, 900, "dark"],
    [1100, 900, "light"],
    [390, 844, "light"],
    [390, 844, "dark"],
    [320, 720, "light"],
  ] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width, height });
    const group = await openTimeline(page, served);
    await expect(group).toBeVisible();
    await still(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width} ${colorScheme}`).toBe(true);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), `${width} ${colorScheme}`).toEqual([]);
  }

  // 200% text check at 1440 px: no horizontal overflow.
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, served);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("skip links stay on Timeline and move focus on both wide and phone viewports", async ({ page, serve }) => {
  const served = await serve("career");

  // Wide: Skip what you worked with -> #tl-came-up, still on Timeline.
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, served);
  const skipWide = page.locator("a.yu-skip");
  await skipWide.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your life, and what keeps coming back");
  await expect(page).toHaveURL(/#\/timeline$/);
  await expect(page.locator("#tl-came-up")).toBeFocused();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest("#tl-came-up")))).toBe(true);

  // Phone: jobs stand first before What you worked with, so no phone skip link is needed (rt-80).
  await page.setViewportSize({ width: 390, height: 844 });
  await openTimeline(page, served);
  await expect(page.locator("a.to-years")).toHaveCount(0);
  const workedFirst = await page.evaluate(() => {
    const worked = document.getElementById("tl-worked-h");
    const withH = document.getElementById("yu-h");
    return Boolean(worked && withH && (worked.compareDocumentPosition(withH) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  expect(workedFirst).toBe(true);
});

test("sticky .yu-axis keeps focused bars clear (scroll-padding-top) and bounds <Explain> below it", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("long-life"));
  await group.getByRole("button", { name: "All 90 technologies" }).click();
  expect(await group.locator("li.row").count()).toBeGreaterThan(30);

  const scrollPaddingTop = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
  expect(scrollPaddingTop).toBeGreaterThanOrEqual(24);

  // Scroll deep into the rows so .yu-axis is stuck to the top of the viewport.
  const midRow = group.locator("li.row").nth(20);
  await midRow.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 260));
  const axisBox = (await group.locator(".yu-axis").boundingBox())!;
  expect(axisBox.y).toBeLessThanOrEqual(1);
  expect(axisBox.height).toBeGreaterThanOrEqual(24);

  // Focus a bar right below the sticky axis via keyboard so :focus-visible triggers <Explain>,
  // and verify <Explain> never overlaps the sticky .yu-axis.
  const visibleRowIndex = await group.locator("li.row").evaluateAll((els, axisBottom) => {
    return els.findIndex((el) => {
      const bar = el.querySelector("button.it.use");
      if (!bar) return false;
      const r = bar.getBoundingClientRect();
      return r.top >= axisBottom && r.top < axisBottom + 60;
    });
  }, axisBox.y + axisBox.height);
  expect(visibleRowIndex).toBeGreaterThan(0);

  const targetRow = group.locator("li.row").nth(visibleRowIndex);
  const targetBar = targetRow.locator("button.it.use").first();
  await targetRow.locator(".skill").last().focus();
  await page.keyboard.press("Tab");
  await expect(targetBar).toBeFocused();

  const barBox = (await targetBar.boundingBox())!;
  const stuckAxis = (await group.locator(".yu-axis").boundingBox())!;
  expect(barBox.y).toBeGreaterThanOrEqual(stuckAxis.y + stuckAxis.height - 1);

  const explainBox = page.locator(".explain");
  await expect(explainBox).toBeVisible();
  const tipRect = (await explainBox.boundingBox())!;
  expect(tipRect.y).toBeGreaterThanOrEqual(stuckAxis.y + stuckAxis.height - 0.5);

  // Shift+Tab further up past the top of the viewport: focused controls must scroll clear of the sticky axis.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Shift+Tab");
    const focusedState = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      const axis = document.querySelector(".yu-axis");
      if (!el || !axis) return null;
      return {
        top: el.getBoundingClientRect().top,
        axisBottom: axis.getBoundingClientRect().bottom,
        isInRows: Boolean(el.closest(".yu-rows")),
      };
    });
    expect(focusedState?.isInRows).toBe(true);
    expect(focusedState!.top).toBeGreaterThanOrEqual(focusedState!.axisBottom - 1);
  }
});

test("collapsing All closes the page open in it; phone dialog marks background inert so Tab stays inside", async ({ page, serve }) => {
  // Desktop: open bar inside #yu-rest, then collapse All -> its page closes and focus goes to All button.
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("long-life"));
  const allBtn = group.getByRole("button", { name: "All 90 technologies" });
  await allBtn.click();
  await page.locator("#yu-rest button.it.use").first().click();
  const opened = page.locator("#yu-rest article.opened");
  await expect(opened).toBeVisible();

  await allBtn.click();
  await expect(page.locator("article.opened")).toHaveCount(0);
  await expect(allBtn).toBeFocused();

  // Phone: a technology that no fact holds yet has no page. Its paper opens as a modal dialog and makes background inert.
  await page.setViewportSize({ width: 390, height: 844 });
  const phoneGroup = await openTimeline(page, await serve("pieces"));
  const phoneBar = phoneGroup.locator("li.em", { has: page.getByRole("heading", { level: 3, name: "Platewise" }) }).getByRole("button", { name: /^Platewise/ }).first();
  await phoneBar.click();

  const dialog = page.getByRole("dialog", { name: "Source" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(
    await page.evaluate(() => {
      const timeline = document.querySelector<HTMLElement>(".timeline");
      const nav = document.querySelector<HTMLElement>("nav.bar");
      return Boolean(timeline?.inert && nav?.inert);
    }),
  ).toBe(true);

  // Tab repeatedly: focus must never escape into the background timeline or bottom navigation bar.
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    const escaped = await page.evaluate(() => {
      const el = document.activeElement;
      return Boolean(el && (el.closest(".timeline") || el.closest("nav.bar") || el.closest("a.skip")));
    });
    expect(escaped).toBe(false);
  }

  // Escape closes dialog, restores background inert, and returns focus to the triggering bar.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(
    await page.evaluate(() => {
      const timeline = document.querySelector<HTMLElement>(".timeline");
      const nav = document.querySelector<HTMLElement>("nav.bar");
      return Boolean(!timeline?.inert && !nav?.inert);
    }),
  ).toBe(true);
  await expect(phoneBar).toBeFocused();
});

test("holding a paper from a technology's page refreshes bars and undrawn ties in place", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("career-full"));
  await expect(group.locator("button.it.use").first()).toBeVisible();

  // Open Work without dates tray first so tray rows must refresh when the backing paper is held.
  const workTray = page.getByRole("button", { name: /Work without dates/ });
  await workTray.click();
  await expect(workTray.locator(".n")).toHaveText("13");
  await expect(page.locator("#tray-work ul.pieces li")).toHaveCount(10);

  // Open a technology's page, its paper from there, and hold it.
  await group.getByRole("button", { name: /^Orderbase/ }).first().click();
  await openPaper(group.locator("article.opened"));
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: /Hold this paper/i }).click();

  // Without reloading, paper-backed bars vanish (leaving only the 2 owner-confirmed ties) and paper-backed undrawn ties leave the tray.
  await expect(group.locator("button.it.use")).toHaveCount(2);
  // Only the open page counts what it does not show; no row does.
  await expect(group.locator("article.opened")).toContainText("1 held piece, not shown.");
  expect(await group.locator("li.row > :not(.tl-row-page)").allInnerTexts()).not.toContainEqual(expect.stringMatching(/\bheld\b/i));
  await expect(group.locator("button.skill")).toHaveCount(2);
  await expect(workTray.locator(".n")).toHaveText("1");
  await expect(page.locator("#tray-work ul.pieces li")).toHaveCount(1);

  // Letting the paper go (after PaperHold's 400 ms anti-double-press cooldown) brings all 34 technologies and all 13 undated items back in place without reloading.
  await page.waitForTimeout(450);
  await panel.getByRole("button", { name: /Let it go/i }).click();
  await expect(group.locator("li.row")).toHaveCount(8);
  await expect(workTray.locator(".n")).toHaveText("13");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  // Opening SourcePanel from an undrawn tie in the tray and holding its paper keeps SourcePanel open and returns focus cleanly on Escape.
  await expect(page.locator("#tray-work ul.pieces li")).toHaveCount(10);
  await page.locator("#tray-work").getByRole("button", { name: /^Open Craft tool 1$/ }).click();
  await expect(panel).toBeVisible();
  await page.waitForTimeout(450);
  await panel.getByRole("button", { name: /Hold this paper/i }).click();
  await expect(workTray.locator(".n")).toHaveText("1");
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("button", { name: /Let it go/i })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(workTray).toBeFocused();
});
