// The timeline of a life, on the made-up demo twin only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { openWindow, test } from "./fixture.ts";

async function openTimeline(page: Page, url: Parameters<typeof openWindow>[1]): Promise<Locator> {
  await openWindow(page, url);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
  await page.getByRole("link", { name: "Timeline" }).click();
  const chart = page.getByRole("group", { name: /years: what you did/ });
  await expect(chart).toBeVisible();
  return chart;
}

const ribbons = (chart: Locator) => chart.locator('[role="button"][aria-label$="shown"]');
const words = (page: Page) => page.getByRole("region", { name: "The moment" });

test("shows the roles and the five most frequent themes by year", async ({ page, serve }) => {
  const chart = await openTimeline(page, await serve("demo"));
  await expect(chart.locator(".job").first()).toBeVisible();
  await expect(chart.getByText("2018", { exact: true })).toBeVisible();
  await expect(ribbons(chart)).toHaveCount(5);
  // Empty years stay empty; nothing calls them a gap in work.
  await expect(page.locator("main")).not.toContainText(/gap|unemploy|out of work|between jobs|no job/i);
});

test("a moment's words take at most two clicks, by mouse; the keyboard gets there too", async ({ page, serve }) => {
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
  const chart = await openTimeline(page, await serve("demo"));
  await chart.locator("[data-dot]").first().click();
  const pin = chart.locator(".mo-pin");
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
  await openTimeline(page, await serve("demo"));
  const undated = page.getByRole("button", { name: /have no date|has no date/ });
  await undated.click();
  await expect(undated).toHaveAttribute("aria-expanded", "true");
  const n = Number((await undated.innerText()).match(/\d+/)![0]);
  expect(n).toBeGreaterThan(0);
  await expect(page.getByRole("list", { name: "Without a date" }).getByRole("listitem")).toHaveCount(n);
});

test("gives a screen reader the same years and themes as a table", async ({ page, serve }) => {
  await openTimeline(page, await serve("demo"));
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveCount(7);
  await expect(table.getByRole("rowheader", { name: "2018" })).toHaveCount(1);
  await expect(table.getByRole("rowheader", { name: "2025" })).toHaveCount(1);
});

test("with reduced motion, zooming slides nothing", async ({ page, serve }) => {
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

test("passes axe with nothing serious", async ({ page, serve }) => {
  const chart = await openTimeline(page, await serve("demo"));
  await chart.locator("[data-dot]").first().click();
  await expect(words(page).locator(".q")).toBeVisible();
  // Both panels fade in. Measure contrast once the loaded text is at full opacity.
  await expect(words(page)).toHaveCSS("opacity", "1");
  await expect(page.getByRole("region", { name: "The theme" })).toHaveCSS("opacity", "1");
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
});

test("390 wide: a list by year, newest first, every name in view and nothing narrower than 14 px", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWindow(page, await serve("demo"));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
  await page.getByRole("link", { name: "Timeline" }).click();
  const years = page.getByRole("list", { name: /newest first/ });
  await expect(years).toBeVisible();
  const report = await page.evaluate(() => {
    const cut: string[] = [];
    const small: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("main *"))) {
      // The table is out of sight for screen readers, clipped to 1 px.
      if (el.offsetParent === null || el.closest(".tl-table")) continue;
      const box = el.getBoundingClientRect();
      if (box.width > 0 && (box.right > window.innerWidth + 0.5 || box.left < -0.5)) cut.push(el.outerHTML.slice(0, 60));
      const own = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== "");
      if (own && el.closest(".tl-list") && parseFloat(getComputedStyle(el).fontSize) < 14) small.push(el.outerHTML.slice(0, 60));
    }
    const headings = Array.from(document.querySelectorAll(".tl-list-when")).map((h) => Number(h.textContent));
    return { wide: document.documentElement.scrollWidth > window.innerWidth, cut, small, newestFirst: headings.every((y, i) => i === 0 || y < headings[i - 1]!) };
  });
  expect(report).toEqual({ wide: false, cut: [], small: [], newestFirst: true });
  // Each thing the owner did is named in words, with its dates, in the years it spans.
  const did = years.locator(".tl-list-did li");
  expect(await did.count()).toBeGreaterThan(0);
  for (const item of await did.all()) await expect(item.locator(".fact-name")).not.toBeEmpty();
});

test("390 wide: the chart is a press away, and only it scrolls sideways, not the page", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWindow(page, await serve("demo"));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
  await page.getByRole("link", { name: "Timeline" }).click();
  await page.getByRole("button", { name: "Chart" }).click();
  await expect(page.getByRole("group", { name: /years: what you did/ })).toBeVisible();
  const report = await page.evaluate(() => {
    const cut: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("main *"))) {
      // The chart scrolls on its own; the table is out of sight for screen readers, clipped to 1 px.
      if (el.offsetParent === null || el.closest(".tl-scroll, .tl-table")) continue;
      const box = el.getBoundingClientRect();
      if (box.width > 0 && (box.right > window.innerWidth + 0.5 || box.left < -0.5)) cut.push(el.outerHTML.slice(0, 60));
    }
    return { wide: document.documentElement.scrollWidth > window.innerWidth, cut };
  });
  expect(report).toEqual({ wide: false, cut: [] });
});
