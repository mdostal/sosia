// Release (b) end-to-end walk (rt-60): read marlo-resume.txt with the fixed answer,
// confirm Ledgerline has two outline ? bars (2009-2012 and 2012-2016, none at a later
// talk year), hold the paper and confirm the bars are gone, then walk the way back to
// format 8 (0.13.0) and "Update again". Tested at 1440 and 390. Made-up data only.
import { expect, type Page } from "@playwright/test";

import { openWindow, test } from "./fixture.ts";

async function goTo(page: Page, screen: "Add" | "Timeline" | "Settings", narrow: boolean): Promise<void> {
  const nav = page.getByRole("navigation", { name: "Sosia" });
  if (narrow && screen === "Settings") {
    await nav.locator("summary").click();
    await nav.getByRole("link", { name: "Settings" }).click();
  } else await nav.getByRole("link", { name: screen, exact: true }).click();
  if (screen === "Settings") await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: /^Your records/ }).click();
}

for (const viewport of [
  { label: "1440", width: 1440, height: 900, narrow: false },
  { label: "390", width: 390, height: 844, narrow: true },
] as const) {
  test(`release (b) walk at ${viewport.label}: read paper, ? bars, hold clears bars, way back to 0.13.0 and update again`, async ({ page, serve }) => {
    test.setTimeout(120_000);
    const slow = { timeout: 20_000 };
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));

    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const served = await serve("release-b");
    await openWindow(page, served);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible(slow);
    await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);

    // 1. Add: read marlo-resume.txt with the stand-in fixed answer.
    await goTo(page, "Add", viewport.narrow);
    await expect(page.getByRole("heading", { level: 1, name: "Give your twin something to learn from" })).toBeVisible();
    const resumeRow = page.getByRole("list", { name: "Added lately" }).locator("li").filter({ hasText: "marlo-resume.txt" });
    await expect(resumeRow).toBeVisible(slow);
    await resumeRow.getByRole("button", { name: "Read it for me" }).click();
    await expect(resumeRow).toContainText("2 places where you used something are on the timeline, with ?.", slow);

    // 2. Timeline: Ledgerline has outline ? bars in 2009-2012 and 2012-2016, and no bar at a later talk year.
    await goTo(page, "Timeline", viewport.narrow);
    const group = page.locator("section.yu");
    await expect(group.getByRole("heading", { level: 2, name: "What you worked with" })).toBeVisible(slow);
    await expect(group).toContainText("means: waiting for your yes. Press a name to see where it is written and answer on its card.");

    if (!viewport.narrow) {
      const row = group.locator("li.row", { has: page.getByRole("heading", { level: 3, name: "Ledgerline" }) });
      const bars = row.locator("button.it.use");
      await expect(bars).toHaveCount(2);
      await expect(bars.nth(0)).toHaveAttribute("aria-label", /2009 to 2012/);
      await expect(bars.nth(1)).toHaveAttribute("aria-label", /2012 to 2016/);
      await expect(bars.nth(0).locator(".from-job")).toBeVisible();
      await expect(bars.nth(0).locator(".mk-ask")).toBeVisible();
      await expect(bars.nth(1).locator(".from-job")).toBeVisible();
      await expect(bars.nth(1).locator(".mk-ask")).toBeVisible();
      const labels = await bars.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? "").join(" "));
      expect(labels).not.toMatch(/2024|2025|2026/);
    } else {
      const item = group.locator("li.em", { has: page.getByRole("heading", { level: 3, name: "Ledgerline" }) });
      await expect(item).toContainText("2009 to 2012");
      await expect(item).toContainText("2012 to 2016");
      await expect(item).not.toContainText(/2024|2025|2026/);
      const buttons = item.locator("button.role");
      await expect(buttons).toHaveCount(2);
      await expect(buttons.nth(0).locator(".mk-ask")).toBeVisible();
      await expect(buttons.nth(1).locator(".mk-ask")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }

    // 3. Hold marlo-resume.txt -> the bars from it are gone.
    await goTo(page, "Add", viewport.narrow);
    await page.getByRole("button", { name: "Hold this paper: marlo-resume.txt" }).click();
    await expect(page.getByRole("button", { name: "Let it go: marlo-resume.txt" }).first()).toBeVisible(slow);

    await goTo(page, "Timeline", viewport.narrow);
    await expect(group.getByRole("heading", { level: 2, name: "What you worked with" })).toBeVisible(slow);
    await expect(group.getByRole("heading", { level: 3, name: "Ledgerline" })).toHaveCount(0);
    await expect(group.locator('[aria-label*="Ledgerline"]')).toHaveCount(0);
    await expect(group.locator('[aria-label*="2009 to 2012"], [aria-label*="2012 to 2016"]')).toHaveCount(0);
    await expect(group).not.toContainText("2009 to 2012");
    await expect(group).not.toContainText("2012 to 2016");

    // 4. Settings: walk the way back to format 8 (0.13.0), then "Update again".
    await goTo(page, "Settings", viewport.narrow);
    await expect(page.getByRole("heading", { name: "Before the last update" })).toBeVisible(slow);
    await page.getByRole("button", { name: "Go back to how it was before the update" }).click();
    await expect(page.getByRole("heading", { name: "What you would lose" })).toBeVisible(slow);
    await expect(page.getByRole("list", { name: "What you would lose" })).toContainText("1 held paper");
    await expect(page.locator(".way")).toContainText("0.13.0");

    await page.getByRole("button", { name: "Go back", exact: true }).click();
    await page.getByRole("button", { name: "Go back to before the update" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Your twin is as it was before the update" })).toBeVisible(slow);
    await expect(page.getByText("Install version 0.13.0.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Update again" })).toBeVisible();

    await page.getByRole("button", { name: "Update again" }).click();
    await expect(page.getByRole("navigation", { name: "Sosia" })).toBeVisible(slow);
    await expect(page).toHaveTitle("Sosia");

    await goTo(page, "Settings", viewport.narrow);
    await expect(page.getByRole("button", { name: "Go back to how it was before the update" })).toBeVisible(slow);
    expect(problems).toEqual([]);
  });
}
