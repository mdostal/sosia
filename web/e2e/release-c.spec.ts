// Release (c) end-to-end check (D60, rt-18) at BOTH 1440 and 390:
// On Timeline with a ? at Ledgerline, pressing the bar leads to its job card (#/waiting?card=s<id>);
// answering Yes takes the ? away on Timeline; pressing Undo brings the ? back on Timeline.
// Also verifies "cannot take your answer yet" is nowhere in the built web app (web/dist/).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, type Page } from "@playwright/test";

import { openWindow, test } from "./fixture.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, "../dist");

async function goToTimeline(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Timeline", exact: true }).click();
  await expect(page.locator("section.yu")).toBeVisible();
}

function ledgerlineButtons(page: Page, narrow: boolean) {
  const group = page.locator("section.yu");
  if (!narrow) {
    const row = group.locator("li.row", { has: page.getByRole("heading", { level: 3, name: "Ledgerline" }) });
    return row.locator("button.it.use");
  }
  const item = group.locator("li.em", { has: page.getByRole("heading", { level: 3, name: "Ledgerline" }) });
  return item.locator("button.role");
}

for (const viewport of [
  { label: "1440", width: 1440, height: 900, narrow: false },
  { label: "390", width: 390, height: 844, narrow: true },
] as const) {
  test(`release (c) walk at ${viewport.label}: Timeline ? bar -> job card -> Yes clears ? -> Undo brings ? back`, async ({ context, page, serve }) => {
    test.setTimeout(90_000);
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));

    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const served = await serve("career");
    await openWindow(page, served);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);

    // 1. Timeline shows Ledgerline with two ? bars (2009-2012 at Gullwing Ferries, 2012-2016 at Moorhen Press).
    await goToTimeline(page);
    const group = page.locator("section.yu");
    await expect(group).not.toContainText("cannot take your answer yet");
    const bars = ledgerlineButtons(page, viewport.narrow);
    await expect(bars).toHaveCount(2);
    await expect(bars.nth(0).locator(".mk-ask")).toBeVisible();
    await expect(bars.nth(1).locator(".mk-ask")).toBeVisible();

    // Target size check: >= 24px on 1440, >= 44px on 390.
    const box = (await bars.nth(0).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(viewport.narrow ? 44 : 24);

    // 2. Press the Gullwing Ferries (2009-2012) bar -> SourcePanel -> "Answer on the card" -> #/waiting?card=s<id>.
    await bars.nth(0).click();
    const panel = viewport.narrow
      ? page.getByRole("dialog", { name: "Source" })
      : page.getByRole("complementary", { name: "Source" });
    await expect(panel).toBeVisible();
    const answerLink = panel.getByRole("link", { name: "Answer on the card" });
    await expect(answerLink).toHaveAttribute("href", /^#\/waiting\?card=s\d+$/);
    await answerLink.click();

    // 3. Lands on Waiting with Gullwing Ferries card first and focused.
    await expect(page).toHaveURL(/#\/waiting\?card=s\d+$/);
    const card = page.locator("section.wait-cards article.jc-card").first();
    const cardHeading = card.getByRole("heading", { level: 2, name: "Gullwing Ferries", exact: true });
    await expect(cardHeading).toBeVisible();
    await expect(cardHeading).toBeFocused();
    await expect(card).toContainText("Opened from your timeline");

    // 4. Press Yes on the card -> receipt appears with Undo.
    await card.getByRole("button", { name: /^Yes to \d+ lines?$/ }).click();
    const receipt = page.getByRole("heading", { name: /Saved \d+ lines? for Gullwing Ferries\./ });
    await expect(receipt).toBeVisible();
    await expect(receipt).toBeFocused();

    // 5. Check Timeline in a second tab sharing this session key (so Undo stays live on tab 1):
    // the ? is GONE on Gullwing Ferries (2009-2012)!
    const sessionKey = await page.evaluate(() => sessionStorage.getItem("sosia-key") ?? "");
    const tab2 = await context.newPage();
    try {
      await tab2.setViewportSize({ width: viewport.width, height: viewport.height });
      await tab2.addInitScript((k) => {
        sessionStorage.setItem("sosia-key", k);
      }, sessionKey);
      await tab2.goto(`${served.url}#/timeline`);
      await expect(tab2.locator("section.yu")).toBeVisible();
      const barsAfterYes = ledgerlineButtons(tab2, viewport.narrow);
      await expect(barsAfterYes).toHaveCount(2);
      // Gullwing Ferries (2009-2012) no longer has the ? mark; Moorhen Press (2012-2016) still waits.
      await expect(barsAfterYes.nth(0).locator(".mk-ask")).toHaveCount(0);
      await expect(barsAfterYes.nth(1).locator(".mk-ask")).toBeVisible();
    } finally {
      await tab2.close();
    }

    // 6. Press Undo on the job card -> navigate back to Timeline -> the ? is BACK on Gullwing Ferries!
    const receiptCard = page.locator("article.jc-saved").filter({ has: receipt });
    await receiptCard.getByRole("button", { name: "Undo" }).click();
    await expect(card).toContainText("Undone. Everything is back as it was.");
    await card.getByRole("link", { name: "Back to timeline" }).click();
    await expect(page.locator("section.yu")).toBeVisible();

    const barsAfterUndo = ledgerlineButtons(page, viewport.narrow);
    await expect(barsAfterUndo).toHaveCount(2);
    await expect(barsAfterUndo.nth(0).locator(".mk-ask")).toBeVisible();
    await expect(barsAfterUndo.nth(1).locator(".mk-ask")).toBeVisible();

    if (viewport.narrow) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    expect(problems).toEqual([]);
  });
}

test('built web app (web/dist/) never contains "cannot take your answer yet"', async () => {
  expect(fs.existsSync(distDir), "web/dist/ must exist before running E2E").toBe(true);
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
  const files = walk(distDir);
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    expect(content.toLowerCase(), `found holding sentence in ${path.relative(distDir, file)}`).not.toContain("cannot take your answer yet");
  }
});
