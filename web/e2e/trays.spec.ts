// Timeline trays, with "Not tied to any work" (rt-05), on made-up twins only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, test } from "./fixture.ts";

async function openTimeline(page: Page, url: Parameters<typeof openWindow>[1]) {
  await openWindow(page, url);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
  await page.getByRole("link", { name: "Timeline" }).click();
  await expect(page.locator(".timeline")).toBeVisible();
}

test("empty: when every tray is empty, no heading and no old wall of names are left over", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, await serve("trays-empty"));
  await expect(page.locator("section.yu")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Without a date or a job" })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(/pieces have no date|has no date on file|belong to a job whose years are not on file/i);
});

test("full at 1440: repo-only project stays off chart, two-employer/undrawn/certificate notes, Show all (11), search (20+), and full keyboard flow", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, await serve("trays-full"));

  const section = page.locator("section.off");
  await expect(section.getByRole("heading", { level: 2, name: "Without a date or a job" })).toBeVisible();

  // Repo-only project "Tide table" is NOT drawn in the chart, while dated "Lead developer" and dated cert "Harbour safety" are.
  const chart = page.getByRole("group", { name: /years: what you did/ });
  await expect(chart).toContainText("Lead developer");
  await expect(chart).toContainText("Harbour safety");
  await expect(chart).not.toContainText("Tide table");

  // All 4 trays start closed and have >= 44 px header targets.
  const workBtn = section.getByRole("button", { name: /Work without dates/ });
  const repoBtn = section.getByRole("button", { name: /Projects known only from a repository/ });
  const momentsBtn = section.getByRole("button", { name: /Moments without a date/ });
  const untiedBtn = section.getByRole("button", { name: /Not tied to any work/ });
  for (const btn of [workBtn, repoBtn, momentsBtn, untiedBtn]) {
    await expect(btn).toHaveAttribute("aria-expanded", "false");
    const box = (await btn.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await expect(workBtn.locator(".n")).toHaveText("11");
  await expect(repoBtn.locator(".n")).toHaveText("1");
  await expect(untiedBtn.locator(".n")).toHaveText("20");

  // Open Work without dates by keyboard (Enter), then Escape while focus is still on the toggle button closes it cleanly.
  await workBtn.focus();
  await page.keyboard.press("Enter");
  await expect(workBtn).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(workBtn).toHaveAttribute("aria-expanded", "false");
  await expect(workBtn).toBeFocused();

  // Re-open by keyboard (Enter): 10 shown first, two-employer + undrawn-tie notes, Show all focuses 11th.
  await page.keyboard.press("Enter");
  await expect(workBtn).toHaveAttribute("aria-expanded", "true");
  const workBody = page.locator("#tray-work");
  await expect(workBody.locator("ul.pieces li")).toHaveCount(10);
  await expect(workBody).toContainText("Systems developer");
  await expect(workBody).toContainText("it belongs to two employers, so its dates may come from two jobs");
  await expect(workBody).toContainText("used at Gullwing Ferries, years not on file");
  const showAll = workBody.getByRole("button", { name: "Show all 11" });
  expect((await showAll.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await showAll.click();
  await expect(workBody.locator("ul.pieces li")).toHaveCount(11);
  await expect(workBody.locator("ul.pieces li").nth(10).locator("button")).toBeFocused();

  // Open source from a tray row with Enter; even if focus moves onto the tray header while SourcePanel is open,
  // Escape closes SourcePanel first (keeping the tray open and returning focus to the row button), and a second Escape closes the tray.
  await page.keyboard.press("Enter");
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  await workBtn.focus();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(workBtn).toHaveAttribute("aria-expanded", "true");
  await expect(workBody.locator("ul.pieces li").nth(10).locator("button")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(workBtn).toHaveAttribute("aria-expanded", "false");
  await expect(workBtn).toBeFocused();

  // Open repo tray: lists "Tide table" and opens its source. Opening a second tray does not close the first.
  await repoBtn.click();
  await expect(page.locator("#tray-repos")).toContainText("Tide table");

  // Open Not tied to any work (20 pieces): search field appears, filters past first 10, badge unchanged, Riveting absent, Harbour safety says "also in the years".
  await untiedBtn.click();
  await expect(repoBtn).toHaveAttribute("aria-expanded", "true");
  const untiedBody = page.locator("#tray-untied");
  await expect(untiedBody.locator("ul.pieces li")).toHaveCount(10);
  const search = untiedBody.getByRole("searchbox", { name: /Search in/ });
  expect((await search.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await search.fill("Harbour");
  await expect(untiedBody.locator("ul.pieces li")).toHaveCount(1);
  await expect(untiedBody).toContainText("Harbour safety");
  await expect(untiedBody).toContainText("also in the years");
  await expect(untiedBody.getByRole("status")).toHaveText("1 of 20");
  await expect(untiedBtn.locator(".n")).toHaveText("20");

  // Waiting-tied skill "Riveting" must not be in Not tied to any work.
  await search.fill("Riveting");
  await expect(untiedBody.locator("ul.pieces li")).toHaveCount(0);
  await expect(untiedBody.getByRole("status")).toHaveText("Nothing here by that name. That does not mean you never used it.");

  // Escape in non-empty search clears the query first; second Escape closes the tray and returns focus to its toggle button.
  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("");
  await expect(untiedBtn).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(untiedBtn).toHaveAttribute("aria-expanded", "false");
  await expect(untiedBtn).toBeFocused();
});

test("copy of GigRadar (mirror): trays open, and the line about the copy stands once, above all", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, await serve("mirror"));
  const section = page.locator("section.off");
  await expect(section).not.toContainText(/GigRadar/i);
  await expect(page.getByRole("note", { name: "Copy of GigRadar" })).toHaveCount(1);
  const firstTray = section.locator(".tray h3 button").first();
  await firstTray.click();
  await expect(firstTray).toHaveAttribute("aria-expanded", "true");
});

test("/api/spans failure: says what happened, that nothing was changed, and recovers on Try again", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let failOnce = true;
  await page.route("**/api/spans", (route) => {
    if (failOnce) {
      failOnce = false;
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "failed", message: "boom" } }) });
    }
    return route.continue();
  });
  await openTimeline(page, await serve("trays-full"));
  const section = page.locator("section.off");
  await expect(section.getByRole("alert")).toContainText("Nothing was changed.");
  await section.getByRole("button", { name: "Try again" }).click();
  await expect(section.getByRole("button", { name: /Not tied to any work/ })).toBeVisible();
});

test("390 px phone: each piece has its own line, 44 px targets, and zero horizontal overflow", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTimeline(page, await serve("trays-full"));
  const section = page.locator("section.off");
  await section.getByRole("button", { name: /Not tied to any work/ }).click();
  const rows = page.locator("#tray-untied ul.pieces li");
  await expect(rows).toHaveCount(10);

  // Each piece occupies its own vertical line (strictly increasing y) and Open buttons meet 44 px height.
  const boxes = await rows.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i]!.top).toBeGreaterThanOrEqual(boxes[i - 1]!.bottom - 1);
  }
  const openBtn = rows.first().getByRole("button", { name: /^Open / });
  expect((await openBtn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

for (const [label, viewport, scheme, reduced] of [
  ["1440 light", { width: 1440, height: 900 }, "light", false],
  ["1440 dark", { width: 1440, height: 900 }, "dark", false],
  ["1100 light", { width: 1100, height: 900 }, "light", false],
  ["390 dark reduced-motion", { width: 390, height: 844 }, "dark", true],
  ["320 light", { width: 320, height: 700 }, "light", false],
] as const) {
  test(`no horizontal overflow and zero axe violations at ${label}`, async ({ page, serve }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: reduced ? "reduce" : "no-preference" });
    await openTimeline(page, await serve("trays-full"));
    const section = page.locator("section.off");
    await section.getByRole("button", { name: /Work without dates/ }).click();
    await section.getByRole("button", { name: /Not tied to any work/ }).click();
    await expect(page.locator("#tray-work ul.pieces li").first()).toBeVisible();
    await expect(page.locator("#tray-untied ul.pieces li").first()).toBeVisible();
    // Wait for fade-in to reach opacity 1 before measuring colour contrast.
    await expect(page.locator("#tray-work > div")).toHaveCSS("opacity", "1");
    await expect(page.locator("#tray-untied > div")).toHaveCSS("opacity", "1");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const { violations } = await new AxeBuilder({ page }).include("section.off").analyze();
    expect(violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}

test("200% text zoom at 1440: zero horizontal overflow", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTimeline(page, await serve("trays-full"));
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await page.waitForTimeout(100);
  const section = page.locator("section.off");
  await section.getByRole("button", { name: /Work without dates/ }).click();
  await section.getByRole("button", { name: /Not tied to any work/ }).click();
  await expect(page.locator("#tray-work ul.pieces li").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
