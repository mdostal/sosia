// Settings #automatic switch and Home first-time notice (rt-28b, Brief D).
// Real server, real SQLite, made-up careers only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

async function checkNoOverflow(page: Page, label = "page"): Promise<void> {
  const res = await page.evaluate(() => {
    const cw = document.documentElement.clientWidth;
    const sw = document.documentElement.scrollWidth;
    const culprits: string[] = [];
    if (sw - cw > 1) {
      for (const el of document.querySelectorAll("*")) {
        const r = el.getBoundingClientRect();
        if (r.right > cw + 1) culprits.push(`${el.tagName}.${el.className}#${el.id}(right=${Math.round(r.right)},w=${Math.round(r.width)})`);
      }
    }
    return { overflow: sw - cw, culprits: culprits.slice(0, 8) };
  });
  expect(res.overflow, `${label}: ${res.culprits.join(", ")}`).toBeLessThanOrEqual(1);
}

test("Settings #automatic: default on at careful, held paper skipped, wide preview before taking, off with date, on runs pass, keyboard flow", async ({ page, serve }) => {
  const served = await serve("auto-switch");
  await openWindow(page, served);

  // Opening Settings directly at #/settings#automatic lands on the #automatic section.
  await page.evaluate(() => {
    location.hash = "#/settings#automatic";
  });
  const section = page.locator("section#automatic");
  await expect(section).toBeVisible();
  const heading = section.getByRole("heading", { level: 2, name: "Take in automatically" });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();

  // Default state: on at careful, count = 4, 3 examples, held paper excluded, zero mo-meet/mo-tick.
  const sw = section.getByRole("switch");
  await expect(sw).toHaveAccessibleName("Automatic acceptance is on");
  await expect(sw).toHaveAttribute("aria-checked", "true");
  const careful = section.getByRole("radio", { name: /Careful/ });
  const wide = section.getByRole("radio", { name: /Wide/ });
  await expect(careful).toHaveAttribute("aria-checked", "true");
  await expect(careful).toContainText("Would take 4 lines now");
  await expect(careful.locator(".sw-ex li")).toHaveCount(3);
  await expect(wide).toContainText("Would take 6 lines now");
  await expect(wide).toContainText("2 more lines than careful");
  expect(await section.textContent()).not.toContain("SecretHarbourNote");
  expect(await section.textContent()).not.toMatch(/\bround\b/i);
  await expect(section.locator(".mo-meet, .mo-tick")).toHaveCount(0);

  // Keyboard-only: reach levels, switch to wide preview, Escape back to careful, keeping focus on them.
  await careful.focus();
  await page.keyboard.press("ArrowDown");
  await expect(wide).toBeFocused();
  await expect(wide).toHaveAttribute("aria-checked", "true");
  const confirm = section.getByRole("region", { name: "Switch to wide?" });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("2 more lines");
  await expect(confirm).toContainText("Nothing has been taken in at wide yet.");

  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(careful).toBeFocused();
  await expect(careful).toHaveAttribute("aria-checked", "true");

  // Turn off with keyboard (Space): off note shows date + link to list; focus stays on switch.
  await sw.focus();
  await page.keyboard.press("Space");
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await expect(sw).toBeFocused();
  await expect(section.getByText(/Off since \d{4}-\d{2}-\d{2}\./)).toBeVisible();
  await expect(section.getByText("Off stops new ones. What was taken in stays; undo it in the list.")).toBeVisible();
  await expect(section.getByRole("link", { name: "Open Taken in automatically" })).toHaveAttribute("href", "#/waiting?tab=auto");

  // Turn back on with keyboard (Enter): runs one pass taking the 4 careful lines; focus stays on switch.
  await page.keyboard.press("Enter");
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await expect(sw).toBeFocused();
  await expect(section.getByText(/Turned on at careful\. Ran a pass: 4 lines taken in\./)).toBeVisible();

  // Now pick wide and confirm: saves wide and runs a pass taking the 2 remaining wide lines.
  await wide.click();
  await expect(section.getByRole("region", { name: "Switch to wide?" })).toContainText("2 more lines");
  await section.getByRole("button", { name: "Use wide and run a pass" }).click();
  await expect(section.getByText(/Saved: wide\. Ran a pass: 2 lines taken in\./)).toBeVisible();
  await expect(wide).toBeFocused();

  // Turn off again: lines already taken in stay in the log.
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await section.getByRole("link", { name: "Open Taken in automatically" }).click();
  await expect(page.getByRole("tab", { name: "Taken in automatically" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText(/Off since/)).toBeVisible();
  await expect(page.getByText("Lead boatbuilder")).toBeVisible();

  await still(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("Settings #automatic error state: keeps switch unchanged, says what happened + Nothing was changed + Try again", async ({ page, serve }) => {
  const served = await serve("auto-switch");
  await openWindow(page, served);
  await page.evaluate(() => {
    location.hash = "#/settings#automatic";
  });
  const section = page.locator("section#automatic");
  const sw = section.getByRole("switch");
  await expect(sw).toBeVisible();
  await expect(sw).toHaveAccessibleName("Automatic acceptance is on");

  let failOnce = true;
  await page.route("**/api/auto/set", async (route) => {
    if (failOnce) {
      failOnce = false;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "failed", message: "The twin is busy right now." } }),
      });
      return;
    }
    await route.continue();
  });

  await sw.click();
  const alert = section.getByRole("alert");
  await expect(alert).toContainText("The twin is busy right now.");
  await expect(alert).toContainText("Nothing was changed. The switch stays as before.");
  await expect(sw).toHaveAttribute("aria-checked", "true");

  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await expect(alert).toBeHidden();
});

test("Home notice: exact count, Look dismisses permanently; Undo all asks once and says how many stayed and why", async ({ page, serve }) => {
  // Flow A: Look dismisses and stays gone after reload.
  const servedA = await serve("auto-notice");
  await openWindow(page, servedA);
  const noticeA = page.locator(".home-notice-wrap");
  await expect(noticeA).toContainText("6 lines were taken in automatically, because your papers say so. None of it counts as your yes.");
  await expect(noticeA.locator(".mo-meet, .mo-tick")).toHaveCount(0);

  await still(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await noticeA.getByRole("link", { name: "Look" }).click();
  await expect(page.getByRole("tab", { name: "Taken in automatically" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your twin" })).toBeVisible();
  await expect(page.locator(".home-notice-wrap")).toHaveCount(0);

  // Flow B: Undo all asks once with the count, undoes 4, reports 2 stayed (confirmed role + its linked employer) and why, and stays gone on reload.
  const servedB = await serve("auto-notice");
  await openWindow(page, servedB);
  const noticeB = page.locator(".home-notice-wrap");
  await expect(noticeB).toContainText("6 lines were taken in automatically");

  await noticeB.getByRole("button", { name: "Undo all" }).click();
  await expect(noticeB.getByRole("heading", { level: 2, name: "Undo all 6 lines?" })).toBeVisible();
  await noticeB.getByRole("button", { name: "Undo all 6" }).click();
  await expect(noticeB.getByRole("heading", { level: 2, name: "4 lines undone" })).toBeVisible();
  await expect(noticeB).toContainText(/2 stayed because .*1 confirmed by the owner.*1 something was added to it since|2 stayed because .*1 something was added to it since.*1 confirmed by the owner/);
  await expect(noticeB.getByRole("button", { name: "Take it in again" })).toBeVisible();

  await noticeB.getByRole("button", { name: "Close notice" }).click();
  await expect(page.locator(".home-notice-wrap")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Your twin" })).toBeVisible();
  await expect(page.locator(".home-notice-wrap")).toHaveCount(0);

  // Flow C: A >50-line pass undoes ALL lines across multiple stepped batches instead of stopping at 50.
  const servedC = await serve("auto-full");
  await openWindow(page, servedC);
  const noticeC = page.locator(".home-notice-wrap");
  await expect(noticeC).toContainText("57 lines were taken in automatically");

  await noticeC.getByRole("button", { name: "Undo all" }).click();
  await expect(noticeC.getByRole("heading", { level: 2, name: "Undo all 57 lines?" })).toBeVisible();
  await noticeC.getByRole("button", { name: "Undo all 57" }).click();
  // Spans 2 real stepped batches (50 + 7) and undoes every active line in pass 1.
  await expect(noticeC.getByRole("heading", { level: 2, name: "57 lines undone" })).toBeVisible();
  await expect(noticeC).toContainText("0 stayed.");
});

test("copy of GigRadar (mirror): Settings #automatic is read-only, Home has no notice, responsive 1440/1100/390/320, dark, 200% text, reduced motion, 44px targets", async ({ page, serve }) => {
  // Mirror check on Home and Settings #automatic.
  const mirror = await serve("auto-mirror");
  await openWindow(page, mirror);
  await expect(page.getByRole("heading", { level: 1, name: "Your twin" })).toBeVisible();
  await expect(page.locator(".home-notice-wrap")).toHaveCount(0);

  await page.evaluate(() => {
    location.hash = "#/settings#automatic";
  });
  const mirrorSection = page.locator("section#automatic");
  await expect(mirrorSection).toContainText("It is a copy of what GigRadar holds. Nothing is taken in automatically here");
  await expect(mirrorSection.getByRole("switch")).toHaveCount(0);
  await expect(mirrorSection.getByRole("radio")).toHaveCount(0);
  await still(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // Responsive, dark theme, 200% text, reduced motion, and 44px targets on own twin.
  const own = await serve("auto-notice");
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await openWindow(page, own);

  // Check Home notice across viewports and 44px targets.
  for (const width of [1440, 1100, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator(".home-notice-wrap")).toBeVisible();
    await checkNoOverflow(page);
  }
  const noticeClose = page.locator(".home-notice-wrap").getByRole("button", { name: "Close notice" }).boundingBox();
  const noticeUndo = page.locator(".home-notice-wrap").getByRole("button", { name: "Undo all" }).boundingBox();
  expect((await noticeClose)!.height).toBeGreaterThanOrEqual(44);
  expect((await noticeUndo)!.height).toBeGreaterThanOrEqual(44);
  await still(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // Check Settings #automatic across viewports, 200% text, dark theme, 44px targets.
  await page.evaluate(() => {
    location.hash = "#/settings#automatic";
  });
  const section = page.locator("section#automatic");
  await expect(section.getByRole("switch")).toBeVisible();

  for (const width of [1440, 1100, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await checkNoOverflow(page);
  }

  const swBox = await section.getByRole("switch").boundingBox();
  const carefulBox = await section.getByRole("radio", { name: /Careful/ }).boundingBox();
  expect(swBox!.height).toBeGreaterThanOrEqual(44);
  expect(carefulBox!.height).toBeGreaterThanOrEqual(44);

  // 200% text at 1440 (whole Settings page) and 390 (#automatic section): zero overflow.
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await checkNoOverflow(page, "settings 200% @ 1440px");
  await page.setViewportSize({ width: 390, height: 900 });
  const sectionOverflow = await section.evaluate((el) => {
    const cw = document.documentElement.clientWidth;
    let maxRight = el.getBoundingClientRect().right;
    for (const child of el.querySelectorAll("*")) {
      const r = child.getBoundingClientRect().right;
      if (r > maxRight) maxRight = r;
    }
    return Math.ceil(maxRight - cw);
  });
  expect(sectionOverflow, "#automatic overflow at 390px with 200% text").toBeLessThanOrEqual(1);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await still(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
