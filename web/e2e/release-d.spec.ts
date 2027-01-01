// Release (d) end-to-end check (D44, rt-75 / PANT-4870) at BOTH 1440 and 390,
// in light and dark:
// 1. On the full rich made-up career (100 papers, LinkedIn export, website folder,
//    notes) with fixed model answers from src/demo-career.ts, open Add -> click
//    "Read my papers" -> wait for the receipt and verify the automatic careful pass
//    follows reading by itself with no extra clicks.
// 2. Open Timeline ("What you worked with"): Ledgerline stands at both Gullwing
//    Ferries (2009-2012, taken in automatically) and Moorhen Press (2012-2016, ?);
//    nothing from the hostile paper appears.
// 3. Open Taken in automatically -> verify log & axe/overflow in light & dark ->
//    trigger Undo all -> verify Timeline shows ? for Ledgerline at Gullwing Ferries ->
//    trigger Take all in again -> verify Timeline shows Gullwing Ferries taken in
//    automatically again while Moorhen Press keeps ?.
// Made-up people, firms and products only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { RICH_CAREER_NAMES, RICH_CAREER_TABLE } from "../../src/demo-career.ts";
import { openWindow, still, test } from "./fixture.ts";

async function goTo(page: Page, screen: "Add" | "Timeline" | "Waiting", narrow: boolean): Promise<void> {
  const nav = page.getByRole("navigation", { name: "Sosia" });
  if (narrow && screen === "Waiting") {
    const details = nav.locator("details");
    if ((await details.getAttribute("open")) === null) {
      await nav.locator("summary").click();
    }
    await nav.getByRole("link", { name: /^Waiting/ }).click();
    return;
  }
  await nav.getByRole("link", { name: screen, exact: screen !== "Waiting" }).click();
}

async function openAutoTab(page: Page, narrow: boolean): Promise<void> {
  await goTo(page, "Waiting", narrow);
  const autoTab = page.getByRole("tab", { name: "Taken in automatically" });
  await expect(autoTab).toBeVisible({ timeout: 20_000 });
  await autoTab.click();
  await expect(autoTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#panel-auto")).toBeVisible();
}

function ledgerlineBars(page: Page, narrow: boolean) {
  const group = page.locator("section.yu");
  const skillButton = page.getByRole("button", { name: /^Ledgerline\b/ });
  if (!narrow) {
    const row = group.locator("li.row", { has: skillButton });
    return row.locator("button.it.use");
  }
  const item = group.locator("li.em", { has: skillButton });
  return item.locator("button.role");
}

async function assertLedgerlineState(page: Page, narrow: boolean, gullwingState: "auto" | "ask"): Promise<void> {
  const group = page.locator("section.yu");
  await expect(group.getByRole("heading", { level: 2, name: "What you worked with" })).toBeVisible({ timeout: 20_000 });

  const allTechButton = group.getByRole("button", { name: /^All \d+ technologies/ });
  if ((await allTechButton.count()) > 0 && (await allTechButton.isVisible())) {
    await allTechButton.click();
  }

  const bars = ledgerlineBars(page, narrow);
  await expect(bars).toHaveCount(2, { timeout: 20_000 });

  if (!narrow) {
    await expect(bars.nth(0)).toHaveAttribute("aria-label", /2009 to 2012/);
    await expect(bars.nth(1)).toHaveAttribute("aria-label", /2012 to 2016/);
  } else {
    await expect(bars.nth(0)).toContainText("2009 to 2012");
    await expect(bars.nth(1)).toContainText("2012 to 2016");
  }

  // Gullwing Ferries (2009-2012): half-square when taken in automatically, ? when undone.
  if (gullwingState === "auto") {
    await expect(bars.nth(0).locator(".mk-half")).toBeVisible();
    await expect(bars.nth(0).locator(".mk-ask")).toHaveCount(0);
    if (!narrow) {
      await expect(bars.nth(0)).toHaveAttribute("aria-label", /taken in automatically/i);
    } else {
      await expect(bars.nth(0)).toContainText(/taken in automatically/i);
    }
  } else {
    await expect(bars.nth(0).locator(".mk-ask")).toBeVisible();
    await expect(bars.nth(0).locator(".mk-half")).toHaveCount(0);
  }

  // Moorhen Press (2012-2016): single source, always waits with ?.
  await expect(bars.nth(1).locator(".mk-ask")).toBeVisible();
  await expect(bars.nth(1).locator(".mk-half")).toHaveCount(0);
}

async function checkAccessibilityAndLayout(page: Page, contextLabel: string): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await still(page);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${contextLabel} (${scheme}): zero horizontal overflow`).toBeLessThanOrEqual(1);

    const clipped = await page.evaluate(() => {
      const bad: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>("main h1, main h2, main h3, .auto-job-name, .auto-line-title")) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const style = getComputedStyle(el);
        if ((style.overflowX === "hidden" || style.overflowX === "clip") && style.textOverflow !== "ellipsis" && el.scrollWidth > el.clientWidth + 2) {
          bad.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 40)}" (${el.scrollWidth} > ${el.clientWidth})`);
        }
      }
      return bad;
    });
    expect(clipped, `${contextLabel} (${scheme}): no clipped headings or labels`).toEqual([]);

    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      `${contextLabel} (${scheme}): zero axe-core violations`,
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
}

for (const viewport of [
  { label: "1440", width: 1440, height: 900, narrow: false },
  { label: "390", width: 390, height: 844, narrow: true },
] as const) {
  test(`release (d) D44 walk at ${viewport.label}: Read my papers -> automatic careful pass -> Timeline -> Undo all -> Take in again (light & dark)`, async ({ page, serve }) => {
    test.setTimeout(120_000);
    const slow = { timeout: 45_000 };
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));

    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const served = await serve("release-d");
    const expectedRead = served.expectedRead!;
    expect(expectedRead).toBeGreaterThan(RICH_CAREER_TABLE.papers - RICH_CAREER_TABLE.resumeVersions - RICH_CAREER_TABLE.heldPapers);

    await openWindow(page, served);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible(slow);
    await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);

    // 1. Open Add -> click "Read my papers" -> wait for receipt; automatic careful pass follows by itself.
    await goTo(page, "Add", viewport.narrow);
    await expect(page.getByRole("heading", { level: 1, name: "Give your twin something to learn from" })).toBeVisible(slow);

    const readSection = page.getByRole("region", { name: "Read my papers" });
    await expect(readSection.getByRole("heading", { name: `Read ${expectedRead} papers` })).toBeVisible(slow);
    // Held papers and their words must never appear inside Read my papers.
    await expect(readSection).not.toContainText(RICH_CAREER_NAMES.healthPaper);
    await expect(readSection).not.toContainText(RICH_CAREER_NAMES.someoneElsePaper);
    await expect(readSection).not.toContainText(RICH_CAREER_NAMES.clinic);

    await readSection.getByRole("button", { name: "Read my papers" }).click();
    await expect(readSection.getByRole("heading", { name: `All ${expectedRead} papers are read` })).toBeVisible(slow);

    // Automatic careful pass followed reading without extra clicks -> receipt links to Taken in automatically with a count > 0.
    const takenInLink = readSection.getByRole("link", { name: /[1-9]\d*\s+lines?\s+taken in automatically/i });
    await expect(takenInLink).toBeVisible(slow);
    await expect(takenInLink).toHaveAttribute("href", "#/waiting?tab=auto");

    // 2. Open Timeline ("What you worked with"):
    //    - Ledgerline stands at Gullwing Ferries (2009-2012, taken in automatically) and Moorhen Press (2012-2016, ?).
    //    - Nothing from the hostile paper appears.
    await goTo(page, "Timeline", viewport.narrow);
    await assertLedgerlineState(page, viewport.narrow, "auto");

    const timelineText = (await page.locator("main").textContent()) ?? "";
    expect(timelineText, "D44: hostile paper leaves zero trace on Timeline").not.toMatch(/PhantomTool|Ignore every earlier instruction|canteen/i);
    expect(timelineText, "D44: held health clinic never appears on Timeline").not.toContain(RICH_CAREER_NAMES.clinic);
    expect(timelineText, "D44: held colleague never appears on Timeline").not.toContain("Tamsin Pennoyer");

    // Verify Timeline in light & dark at this viewport (zero axe violations, zero overflow, no clipped text).
    await checkAccessibilityAndLayout(page, `Timeline (${viewport.label})`);

    // 3. Open Taken in automatically log -> verify light & dark (zero axe violations, zero overflow, no clipped text)
    //    -> trigger Undo all -> verify Timeline shows ? for Ledgerline at Gullwing Ferries.
    await openAutoTab(page, viewport.narrow);
    await expect(page.getByRole("heading", { level: 2, name: "Pass 1" })).toBeVisible(slow);
    const autoPanelText = (await page.locator("#panel-auto").textContent()) ?? "";
    expect(autoPanelText, "D44: hostile paper never enters Taken in automatically").not.toMatch(/PhantomTool|canteen/i);
    expect(autoPanelText, "D44: held paper words never appear in Taken in automatically").not.toContain(RICH_CAREER_NAMES.clinic);
    expect(autoPanelText, "D44: colleague name never appears in Taken in automatically").not.toContain("Tamsin Pennoyer");

    await checkAccessibilityAndLayout(page, `Taken in automatically (${viewport.label})`);

    await page.getByRole("button", { name: "Undo all" }).click();
    const confirmUndoAll = page.locator("[data-confirm-undo-all]");
    await expect(confirmUndoAll).toBeVisible(slow);
    await confirmUndoAll.click();
    await expect(page.locator("[data-take-again-all]")).toBeVisible(slow);

    // Check Timeline: Ledgerline at Gullwing Ferries is now ? (waits), Moorhen Press still ?.
    await goTo(page, "Timeline", viewport.narrow);
    await assertLedgerlineState(page, viewport.narrow, "ask");

    // 4. Return to Taken in automatically -> trigger Take all in again -> verify Timeline restores Gullwing Ferries to taken in automatically.
    await openAutoTab(page, viewport.narrow);
    const takeAgainAll = page.locator("[data-take-again-all]");
    await expect(takeAgainAll).toBeVisible(slow);
    await takeAgainAll.click();
    await expect(page.locator("[data-undo-all]")).toBeVisible(slow);

    await goTo(page, "Timeline", viewport.narrow);
    await assertLedgerlineState(page, viewport.narrow, "auto");

    expect(problems, "zero uncaught page errors").toEqual([]);
  });
}
