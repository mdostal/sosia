// Home in two columns (rt-87) in the built window: an own twin, a copy and an empty one at each size, the order on a phone,
// and that a part moved to the other column keeps what was done in it. All of it is made up.
// Where the pictures go: SHOTS=<folder>.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

const order = (page: Page) => page.locator(".home h2").allTextContents();
const WIDE = ["Try a question", "First steps", "In it", "What is missing", "Your sources disagree"];
const PHONE = ["Try a question", "Your sources disagree", "First steps", "In it", "What is missing"];

async function fine(page: Page, what: string): Promise<void> {
  await still(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${what}: sideways`).toBeLessThanOrEqual(0);
  const cut = await page.locator(".home :is(p, li, h2, h3, button, a)").evaluateAll((all) => all.filter((e) => getComputedStyle(e).display !== "inline" && !e.closest(".visually-hidden") && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  expect(cut, `${what}: cut words`).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), `${what}: axe`).toEqual([]);
}

const SIZES = [
  ...[1440, 390].flatMap((width) => (["light", "dark"] as const).map((scheme) => ({ width, scheme, text: 100 }))),
  { width: 320, scheme: "light" as const, text: 100 },
  { width: 1100, scheme: "dark" as const, text: 100 },
  { width: 1440, scheme: "light" as const, text: 200 },
  { width: 390, scheme: "light" as const, text: 200 },
];
for (const scenario of ["questions", "demo", "mirror", "auto-notice", "empty"] as const) {
  test(`${scenario}, at every size`, async ({ page, serve }) => {
    test.slow();
    await openWindow(page, await serve(scenario));
    await page.getByRole("heading", { name: "Try a question" }).waitFor();
    for (const { width, scheme, text } of SIZES) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
      await page.evaluate((size) => void (document.documentElement.style.fontSize = `${size}%`), text);
      const two = width >= 1100 && text === 100 && scenario !== "empty";
      await expect(page.locator(".home-two")).toHaveCount(two ? 1 : 0);
      if (scenario === "questions") await expect.poll(() => order(page)).toEqual(two ? WIDE : PHONE);
      if (scenario === "mirror") await expect(page.getByRole("button", { name: /^(Yes|No), / })).toHaveCount(0);
      if (two) {
        const box = (at: string) => page.locator(at).first().evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
        const left = await box(".home-rest"), right = await box('[aria-labelledby="missing"]'), top = await box(".home-first");
        expect(Math.round(right.width)).toBe(380);
        expect(Math.round(right.left - left.right)).toBe(40);
        expect(Math.abs(right.top - top.top)).toBeLessThan(2);
      }
      await fine(page, `${scenario} ${width} ${scheme} ${text}`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/home-${scenario}-${width}-${scheme}-${text}.png`, fullPage: true });
    }
  });
}

test("three open questions keep Home short: one whole, the others a line each", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, await serve("questions"));
  const asks = page.locator(".home-q");
  await expect(asks.locator(".home-q-line")).toHaveCount(2);
  await expect(asks.locator("section.qb:visible")).toHaveCount(1);
  // Three whole ones were about 2600 px; what waits for a yes stands right under this block.
  const height = () => asks.evaluate((e) => e.getBoundingClientRect().height);
  expect(await height()).toBeLessThan(1000);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await order(page))[1]).toBe("Your sources disagree");
  expect(await height()).toBeLessThan(1000);
  const steps = await page.getByRole("heading", { name: "First steps" }).evaluate((e) => e.getBoundingClientRect().top + scrollY);
  expect(steps, "First steps on a phone").toBeLessThan(2 * 844);
});

test("a receipt and the focus stay when the window becomes narrow and wide again", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, await serve("questions"));
  await page.getByRole("button", { name: "Choose 2019" }).click();
  await expect(page.getByText("Saved: 2019")).toBeFocused();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => (await order(page))[1]).toBe(width === 390 ? "Your sources disagree" : "First steps");
    await expect(page.getByText("Saved: 2019")).toBeFocused();
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  }
});

test("with keys only: the left column, then the right, in the order it is read", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 1400 });
  await openWindow(page, await serve("questions"));
  await page.getByRole("heading", { name: "First steps" }).waitFor();
  const reached: string[] = [];
  await page.locator(".sample-question").focus();
  for (let i = 0; i < 80; i++) {
    const part = await page.evaluate(() => {
      const at = document.activeElement;
      return [...document.querySelectorAll(".home h2")].findLast((h) => at?.closest(".home") && h.compareDocumentPosition(at) & Node.DOCUMENT_POSITION_FOLLOWING)?.textContent ?? "";
    });
    if (part && reached.at(-1) !== part) reached.push(part);
    await page.keyboard.press("Tab");
  }
  // Nothing under What is missing can be pressed here.
  expect(reached.slice(0, 4)).toEqual(WIDE.filter((part) => part !== "What is missing"));
});
