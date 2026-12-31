// The map of skills and knowledge (ap-28), on made-up twins only.
// Metric map.overlapping_labels (target 0): pills of 40 words that meet, at 1200 and 390 wide.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

async function openMap(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
  await page.getByRole("link", { name: "Map" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "What you are made of" })).toBeVisible();
  // The map is laid out before it shows: a busy computer needs more than the usual five seconds.
  await expect(map(page)).toBeVisible({ timeout: 30_000 });
}

const map = (page: Page) => page.getByRole("group", { name: /^Map of / });

type Box = { x: number; y: number; width: number; height: number };
type Drawn = { name: string; pill: Box; text: Box };

/** Every word on the map, with the box of its pill and of its text, as drawn once the brand fonts have come. */
async function drawn(page: Page): Promise<Drawn[]> {
  // The fonts swap in when they arrive (font-display: swap), so text measured before that is in the fallback.
  await page.evaluate(() => document.fonts.ready);
  return page.locator("g.map-word").evaluateAll((words) =>
    words.map((g) => {
      const box = (el: Element | null): Box => {
        const r = el!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      return { name: g.getAttribute("data-word") ?? "", pill: box(g.querySelector(".map-word-pill")), text: box(g.querySelector("text")) };
    }),
  );
}

const meet = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (inner: Box, outer: Box) => inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;

// Making forty words and laying them out takes a busy computer longer than thirty seconds.
test.describe.configure({ timeout: 120_000 });

test("the demo twin's words are in the same place every time it opens", async ({ page, serve }) => {
  const served = await serve("demo");
  await openWindow(page, served);
  await openMap(page);
  const first = await drawn(page);
  expect(first.length).toBeGreaterThan(3);
  await page.reload();
  await expect(map(page)).toBeVisible();
  expect(await drawn(page)).toEqual(first);
});

for (const [width, height] of [
  [1200, 900],
  [390, 844],
] as const) {
  test(`40 words at ${width} wide: no two meet and no text is cut`, async ({ page, serve }) => {
    await page.setViewportSize({ width, height });
    const served = await serve("forty");
    await openWindow(page, served);
    await openMap(page);
    await expect(map(page)).toHaveAccessibleName(/^Map of 40 words/);
    const words = await drawn(page);
    expect(words).toHaveLength(40);
    let overlapping = 0;
    for (const [i, a] of words.entries()) for (const b of words.slice(i + 1)) if (meet(a.pill, b.pill)) overlapping += 1;
    test.info().annotations.push({ type: "map.overlapping_labels", description: String(overlapping) });
    expect(overlapping, "map.overlapping_labels").toBe(0);
    const cut = words.filter((w) => !inside(w.text, w.pill)).map((w) => w.name);
    expect(cut, "words whose text leaves its pill").toEqual([]);
    // The width estimate errs wide, so no word needed squeezing into its pill.
    expect(await page.locator("g.map-word text[textLength]").count()).toBe(0);
    // The whole map fits the window's width.
    const svg = await map(page).boundingBox();
    expect(svg!.x + svg!.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await still(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test("a picked line says why the two are joined, and its links open", async ({ page, serve }) => {
  const served = await serve("demo");
  await openWindow(page, served);
  await openMap(page);
  // Picked from the keyboard: a level line has no height for the mouse to aim at in a test.
  await page.getByRole("button", { name: /^Jig planner and TypeScript: |^TypeScript and Jig planner: / }).focus();
  await page.keyboard.press("Enter");
  const why = page.getByRole("region", { name: /^Why (Jig planner and TypeScript|TypeScript and Jig planner) are joined$/ });
  await expect(why).toBeVisible();
  const links = why.getByRole("link");
  expect(await links.count()).toBeGreaterThan(1);
  await links.first().click();
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
});

for (const [width, height] of [
  [1280, 900],
  [390, 844],
] as const) {
  test(`at ${width} wide every line has a stretch the mouse can pick`, async ({ page, serve }) => {
    await page.setViewportSize({ width, height });
    const served = await serve("demo");
    await openWindow(page, served);
    await openMap(page);
    await still(page);
    const lines = page.locator("g.map-line");
    expect(await lines.count()).toBeGreaterThan(0);
    for (const line of await lines.all()) {
      await line.scrollIntoViewIfNeeded();
      // Walk the line a pixel at a time and keep the longest stretch where the line, not a word, is under the mouse.
      const stretch = await line.evaluate((g) => {
        const ink = g.querySelector<SVGLineElement>(".map-line-ink")!;
        const m = ink.getScreenCTM()!;
        const end = (x: number, y: number) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f });
        const a = end(ink.x1.baseVal.value, ink.y1.baseVal.value);
        const b = end(ink.x2.baseVal.value, ink.y2.baseVal.value);
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
        let run = 0;
        let best = { length: 0, x: 0, y: 0 };
        for (let i = 0; i <= steps; i += 1) {
          const x = a.x + ((b.x - a.x) * i) / steps;
          const y = a.y + ((b.y - a.y) * i) / steps;
          run = g.contains(document.elementFromPoint(x, y)) ? run + 1 : 0;
          if (run > best.length) best = { length: run, x, y };
        }
        // The middle of the longest stretch.
        const back = best.length / 2 / Math.max(1, steps);
        return { length: best.length, x: best.x - (b.x - a.x) * back, y: best.y - (b.y - a.y) * back };
      });
      const name = (await line.getAttribute("aria-label")) ?? "";
      // The layout leaves 24 px between boxes; a word's tick and outline stand up to 5 px past its box.
      expect(stretch.length, `free stretch of ${name}`).toBeGreaterThanOrEqual(18);
      await page.mouse.click(stretch.x, stretch.y);
      await expect(line, name).toHaveAttribute("aria-pressed", "true");
      await page.mouse.click(stretch.x, stretch.y);
      await expect(line, name).toHaveAttribute("aria-pressed", "false");
    }
  });
}

test("a picked word keeps only its neighbours in front and can become the centre", async ({ page, serve }) => {
  const served = await serve("demo");
  await openWindow(page, served);
  await openMap(page);
  const jig = page.locator('g.map-word[data-word="Jig planner"]');
  await jig.click();
  await expect(jig).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('g.map-word[data-word="TypeScript"]')).not.toHaveClass(/\bback\b/);
  await expect(page.locator('g.map-word[data-word="SQL"]')).not.toHaveClass(/\bback\b/);
  await expect(page.locator('g.map-word[data-word="Brazing"]')).toHaveClass(/\bback\b/);
  const about = page.getByRole("region", { name: "Jig planner", exact: true });
  await expect(about).toContainText("No level set");
  await expect(about).toContainText("Not confirmed by you yet");
  await expect(about.getByRole("link", { name: "Open Jig planner in the record" })).toHaveAttribute("href", /^#\/record\?open=/);
  await about.getByRole("button", { name: "Put it in the middle" }).click();
  const svg = (await map(page).boundingBox())!;
  const pill = (await jig.locator(".map-word-pill").boundingBox())!;
  expect(Math.abs(pill.x + pill.width / 2 - (svg.x + svg.width / 2))).toBeLessThanOrEqual(2);
});

test("the slider counts only what was on file by its year", async ({ page, serve }) => {
  const served = await serve("demo");
  await openWindow(page, served);
  await openMap(page);
  const slider = page.getByRole("slider", { name: "Drag to see how it grew" });
  await slider.focus();
  await page.keyboard.press("Home");
  const valuetext = await slider.getAttribute("aria-valuetext");
  const year = /(\d{4})$/.exec(valuetext ?? "")![1]!;
  // What the server counts by then, through the window's own key.
  const counted: Array<{ name: string; moments: number }> = await page.evaluate(async (until) => {
    const res = await fetch(`/api/themes?until=${until}`, { headers: { authorization: `Bearer ${sessionStorage.getItem("sosia-key")}` } });
    return ((await res.json()) as Array<{ name: string; moments: unknown[]; answer: string }>).filter((t) => t.moments.length > 0 && t.answer !== "denied by the owner" && t.answer !== "withdrawn").map((t) => ({ name: t.name, moments: t.moments.length }));
  }, year);
  await expect(map(page)).toHaveAccessibleName(new RegExp(`^Map of ${counted.length} words?\\.`));
  for (const { name, moments } of counted) await expect(page.locator(`g.map-word[data-word="${name}"]`)).toHaveAttribute("aria-label", new RegExp(`^${name}: ${moments} moments?,`));
  await page.keyboard.press("End");
  await expect(slider).toHaveAttribute("aria-valuetext", "Today");
});

test("with only a keyboard, the list gives the same words, numbers and connections", async ({ page, serve }) => {
  const served = await serve("demo");
  await openWindow(page, served);
  await openMap(page);
  const onMap = await page.locator("g.map-word").evaluateAll((gs) => gs.map((g) => g.getAttribute("aria-label") ?? ""));
  const lines = await page.locator("g.map-line").evaluateAll((gs) => gs.map((g) => g.getAttribute("aria-label") ?? ""));
  await page.getByRole("button", { name: "List" }).focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("list", { name: "Words" });
  await expect(list).toBeVisible();
  for (const label of onMap) {
    const [, name, moments, standing] = /^(.+): (\d+ moments?), (proven|not proven yet)/.exec(label)!;
    const row = list.getByRole("button", { name: new RegExp(`^${name}\\b`) });
    await expect(row).toContainText(moments!);
    await expect(row).toContainText(standing === "proven" ? "Proven" : "Not proven yet");
  }
  for (const label of lines) {
    const [, a, b, how] = /^(.+) and (.+): (.+)$/.exec(label)!;
    await expect(list.getByRole("button", { name: new RegExp(`^${a}\\b`) })).toContainText(`${b} (${how})`);
  }
  const first = list.getByRole("button").first();
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await still(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
