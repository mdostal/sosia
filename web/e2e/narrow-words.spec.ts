// A narrow window never breaks a word in the middle (PANT-4044): at 390 px every word on every screen of the
// made-up twins sits on one line, and every button is at least 44 px high and wide. SHOTS=<folder> keeps screenshots.
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

const PHONE = { width: 390, height: 844 };
const PATHS = ["#/", "#/talk", "#/timeline", "#/record", "#/record?view=skills", "#/map", "#/add", "#/waiting", "#/voice", "#/settings", "#/settings?group=who", "#/settings?group=you", "#/settings?group=see", "#/settings?group=records", "#/settings?group=app"];

/** Words drawn on more than one line, except a word wider than its own box (a path or an address may break). */
function brokenWords(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const broken: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || parent.closest("[aria-hidden=true], .skip, svg, script, style") || parent.offsetParent === null) continue;
      const text = node.textContent ?? "";
      for (const m of text.matchAll(/\S{2,}/g)) {
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        if (rects.length < 2) continue;
        const tops = new Set(rects.map((r) => Math.round(r.top / 4)));
        if (tops.size < 2) continue;
        const width = rects.reduce((sum, r) => sum + r.width, 0);
        const box = parent.closest("p, li, td, th, div, button, a, span")?.getBoundingClientRect().width ?? Infinity;
        if (width > box) continue;
        broken.push(`${m[0]} (in ${parent.tagName.toLowerCase()}.${parent.className})`);
      }
    }
    return [...new Set(broken)];
  });
}

/** Buttons and links that look like buttons, narrower or lower than 44 px. */
function smallButtons(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("button, summary, a.btn, a.row-button")]
      .filter((el) => el.offsetParent !== null && !el.closest(".skip"))
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width < 44 || box.height < 44;
      })
      .map((el) => `${el.className}: ${el.textContent?.trim().slice(0, 30)} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`),
  );
}

for (const scenario of ["demo", "voice"] as const) {
  test(`390 wide, ${scenario}: no word is broken in the middle and every button is 44 px each way`, async ({ page, serve }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(PHONE);
    await openWindow(page, await serve(scenario));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const base = page.url().replace(/#.*$/, "");
    for (const path of PATHS) {
      await page.goto(base + path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await still(page);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${scenario}-${path.replace(/\W+/g, "_")}.png`, fullPage: true });
      expect.soft(await brokenWords(page), `${scenario} ${path}: words broken in the middle`).toEqual([]);
      expect.soft(await smallButtons(page), `${scenario} ${path}: buttons under 44 px`).toEqual([]);
    }
  });
}
