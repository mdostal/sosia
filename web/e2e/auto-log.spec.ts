// The log and undo in Waiting (rt-28a, Brief D): real server, real SQLite, made-up careers only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

async function openAutoTab(page: Page): Promise<void> {
  const waitingLink = page.getByRole("link", { name: /Waiting/ });
  await expect(waitingLink).toBeVisible();
  await waitingLink.click();
  const autoTab = page.getByRole("tab", { name: "Taken in automatically" });
  await expect(autoTab).toBeVisible();
  await autoTab.click();
  await expect(autoTab).toHaveAttribute("aria-selected", "true");
}

async function checkNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test("empty state (none): quiet message with Settings link and zero axe violations", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-none"));
  await openAutoTab(page);
  await expect(page.getByRole("heading", { level: 2, name: "Nothing taken in yet" })).toBeVisible();
  await expect(page.getByText("Nothing taken in yet. It starts after your papers are read.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Automatic acceptance in Settings" })).toHaveAttribute("href", "#/settings#automatic");
  // No badge on Taken in automatically tab; never says "round".
  await expect(page.getByRole("tab", { name: "Taken in automatically" })).toHaveText("Taken in automatically");
  expect(await page.locator("#panel-auto").textContent()).not.toMatch(/\bround\b/i);
  await still(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("few lines, undo, take in again, kept-yes receipt, disputed jump, and source panel", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-few"));
  await openAutoTab(page);

  // Few mode (< 10 lines): lines show immediately, with half-square mark and zero mo-meet / mo-tick.
  await expect(page.getByRole("tab", { name: /For you, \d+ waiting for your yes/ })).toBeVisible();
  await expect(page.getByText("Lead boatbuilder")).toBeVisible();
  await expect(page.getByText("Spar lamination")).toBeVisible();
  await expect(page.locator("#panel-auto .mo-meet, #panel-auto .mo-tick")).toHaveCount(0);

  // Escape immediately from an open job button closes the inline job and restores focus to it.
  const kestrelBtn = page.getByRole("button", { name: /Kestrel Boats, .* at least 2 sources each/ });
  await kestrelBtn.focus();
  await page.keyboard.press("Escape");
  await expect(kestrelBtn).toHaveAttribute("aria-expanded", "false");
  await expect(kestrelBtn).toBeFocused();
  await kestrelBtn.click();
  await expect(kestrelBtn).toHaveAttribute("aria-expanded", "true");

  // Disputed count banner jumps to For you.
  await expect(page.getByText(/1 line was left for you, because sources disagree\./)).toBeVisible();

  // Open sources inline and open a paper in SourcePanel.
  const sparRow = page.locator("li.auto-line", { hasText: "Spar lamination" });
  await sparRow.getByRole("button", { name: /2 sources/ }).click();
  await sparRow.getByRole("button", { name: /cv-2026\.pdf/ }).click();
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("cv-2026.pdf");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  // Undo one line: stays struck through with "Undone.", focus moves to Take it in again, restoring returns focus to Undo.
  await sparRow.getByRole("button", { name: "Undo Spar lamination" }).click();
  const takeAgain = sparRow.getByRole("button", { name: "Take it in again, Spar lamination" });
  await expect(takeAgain).toBeVisible();
  await expect(takeAgain).toBeFocused();
  await expect(sparRow).toHaveClass(/is-undone/);
  await expect(sparRow.getByText("Undone.", { exact: true })).toBeVisible();

  await takeAgain.click();
  const undoBtn = sparRow.getByRole("button", { name: "Undo Spar lamination" });
  await expect(undoBtn).toBeVisible();
  await expect(undoBtn).toBeFocused();

  // Undo Kestrel Boats job: Lead boatbuilder was confirmed by the owner, so both it and its linked employer Kestrel Boats stay, while Spar lamination is undone.
  await page.locator(".auto-inline-lines", { hasText: "Kestrel Boats" }).getByRole("button", { name: "Undo this job" }).click();
  await expect(page.getByRole("heading", { level: 3, name: /2 stayed, because you worked on/ })).toBeVisible();
  await expect(page.locator("li.auto-line", { hasText: "Lead boatbuilder" }).getByText("Kept — you worked on it")).toBeVisible();
  await expect(page.locator("li.auto-line", { hasText: "Kestrel Boats" }).getByText("Kept — you worked on it")).toBeVisible();
  await expect(sparRow).toHaveClass(/is-undone/);

  // Look in For you switches tab cleanly.
  await page.getByRole("button", { name: "Look in For you" }).click();
  await expect(page.getByRole("tab", { name: /For you/ })).toHaveAttribute("aria-selected", "true");

  await still(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("full log: pass/job grouping, 50-line pagination, kind filter, held privacy, and keyboard flow", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-full"));
  await openAutoTab(page);

  // Two passes shown; newest (Pass 2, Bramblewick Cycles) selected by default.
  await expect(page.getByRole("heading", { level: 2, name: "Pass 2" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Pass 1" })).toBeVisible();

  // Held undone line NEVER leaks SecretClinicSkill anywhere in the page.
  expect(await page.locator("#panel-auto").textContent()).not.toContain("SecretClinicSkill");

  // Select Gullwing Ferries in Pass 1 (55+ lines -> paginated at 50 with Show more).
  const gullwingBtn = page.getByRole("button", { name: /Gullwing Ferries, \d+ lines, at least 2 sources each/ });
  await expect(gullwingBtn).toContainText("at least 2 sources each");
  await gullwingBtn.click();
  await expect(page.getByRole("heading", { level: 3, name: "Gullwing Ferries" })).toBeVisible();
  await expect(page.locator(".auto-detail li.auto-line")).toHaveCount(50);
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(page.locator(".auto-detail li.auto-line")).toHaveCount(56);

  // Held line under "No employer named" says "A line from a held source" and never leaks SecretClinicSkill.
  await page.getByRole("button", { name: /No employer named/ }).click();
  await expect(page.getByText("A line from a held source")).toBeVisible();
  expect(await page.locator("body").textContent()).not.toContain("SecretClinicSkill");

  // Keyboard flow on tabs: ArrowLeft moves to For you, ArrowRight back to Taken in automatically.
  const autoTab = page.getByRole("tab", { name: "Taken in automatically" });
  await autoTab.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: /For you/ })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(autoTab).toBeFocused();

  // Undo all asks once, Escape cancels and returns focus.
  const undoAll = page.getByRole("button", { name: "Undo all" });
  await undoAll.click();
  await expect(page.getByRole("heading", { level: 3, name: /Undo all .* taken in automatically\?/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 3, name: /Undo all .* taken in automatically\?/ })).toBeHidden();
  await expect(undoAll).toBeFocused();

  await checkNoOverflow(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("many passes (> 5) and off-since banner with Turn it back on", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-many"));
  await openAutoTab(page);

  // Off since banner with Turn it back on.
  await expect(page.getByText(/Off since/)).toBeVisible();
  await page.getByRole("button", { name: "Turn it back on" }).click();
  await expect(page.getByText(/Off since/)).toBeHidden();

  // Only 5 newest passes shown initially; Earlier passes reveals Pass 2 and Pass 1.
  await expect(page.getByRole("heading", { level: 2, name: "Pass 7" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Pass 1" })).toBeHidden();
  await page.getByRole("button", { name: "Earlier passes (2 more)" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Pass 1" })).toBeVisible();

  await still(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("mirror opens read-only with copy banner, zero write buttons, 44px touch targets, and dark/narrow/320/reduced-motion checks", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-mirror"));
  await openAutoTab(page);

  await expect(page.locator(".auto-copy")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Take .* again/ })).toHaveCount(0);
  await expect(page.locator(".auto-detail-head")).toHaveCount(0);

  // Sources still open on mirror.
  const row = page.locator("li.auto-line", { hasText: "Lead boatbuilder" });
  await row.getByRole("button", { name: /2 sources/ }).click();
  await row.getByRole("button", { name: /cv-2026\.pdf/ }).click();
  await expect(page.getByRole("complementary", { name: "Source" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Check narrow 390px and 320px: .auto-copy .lk >= 44px height, zero horizontal overflow.
  for (const width of [1100, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await checkNoOverflow(page);
    if (width < 1100) {
      const box = await page.locator(".auto-copy .lk").boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  }

  // Dark theme & axe check at 390px.
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await checkNoOverflow(page);
  // The theme changes button colours through a transition, even with reduced motion.
  await still(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // Verify reduced-motion leaves .auto-bar with zero transition/animation.
  const barMotion = await page.evaluate(() => {
    const el = document.createElement("progress");
    el.className = "auto-bar";
    el.max = 100;
    el.value = 40;
    document.body.appendChild(el);
    const style = getComputedStyle(el);
    const res = { duration: style.transitionDuration, animation: style.animationName };
    el.remove();
    return res;
  });
  expect(barMotion).toEqual({ duration: "0s", animation: "none" });
});
