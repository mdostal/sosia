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

test("all waiting (career): Ledgerline has two outline ? bars (2009-2012, 2012-2016), none at talk year, leaves What came up, and opens paper at its line", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("career"));
  await expect(group.getByRole("heading", { level: 2, name: "What you worked with" })).toBeVisible();
  await expect(group).toContainText("Sosia found these in your papers.");
  await expect(group).toContainText("means: not yet, you have not said yes. This version cannot take your answer yet.");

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

  // Pressing a bar opens the paper at its line with the holding sentence.
  await bars.nth(0).click();
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Built the timetable service on Ledgerline.");
  await expect(panel).toContainText("Is this wrong? Hold the paper, and what was found in it goes from here.");
  await expect(panel).toContainText("This version cannot take your answer yet.");

  // Escape closes the panel and returns focus to the bar.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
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

test("full (34 technologies) + undrawn (12): shows 12 wide, 8 phone, All opens rest, undrawn paginates in place, keyboard works", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("career-full"));
  await expect(group.locator("li.row")).toHaveCount(12);

  // Keyboard: focus All button, open with Enter, close with Close the list.
  const allBtn = group.getByRole("button", { name: "All 34 technologies" });
  const allBox = (await allBtn.boundingBox())!;
  expect(allBox.height).toBeGreaterThanOrEqual(44);
  await allBtn.focus();
  await page.keyboard.press("Enter");
  await expect(allBtn).toHaveAttribute("aria-expanded", "true");
  await expect(group.locator("li.row")).toHaveCount(34);
  await group.getByRole("button", { name: "Close the list" }).click();
  await expect(allBtn).toBeFocused();
  await expect(group.locator("li.row")).toHaveCount(12);

  // Undrawn line + in-place pagination.
  await expect(group).toContainText("12 more belong to a job whose years are not on file, so they are not drawn.");
  await group.getByRole("button", { name: "Show their names" }).click();
  await expect(group.locator(".names li")).toHaveCount(10);
  await expect(group).toContainText("10 of 12 shown");
  await group.getByRole("button", { name: "Show 2 more" }).click();
  await expect(group.locator(".names li")).toHaveCount(12);

  // Keyboard: Tab from a technology name to its first bar, Enter opens SourcePanel, Escape returns focus to the bar.
  const firstSkill = group.locator("li.row .skill").first();
  const firstBar = group.locator("li.row button.it.use").first();
  await firstSkill.focus();
  await page.keyboard.press("Tab");
  await expect(firstBar).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: "Source" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(firstBar).toBeFocused();

  // Phone: 8 rows.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(group.locator("li.em")).toHaveCount(8);
});

test("few: shows every row with no All button", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("career-few"));
  await expect(group.locator("li.row")).toHaveCount(3);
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

test("copy of GigRadar (mirror): opens and says why it cannot write", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const group = await openTimeline(page, await serve("mirror"));
  await expect(group).toContainText("You can look and open, but not answer here: this twin is still a copy of what GigRadar holds.");
  await group.locator("button.it.use").first().click();
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("You cannot answer here: this twin is a copy.");
  await expect(panel).not.toContainText("Hold the paper");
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
