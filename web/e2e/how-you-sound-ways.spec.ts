// How you sound in its other ways (vt-06): both on one card, one card yes or no, and Mix it up, by mouse,
// touch and keyboard, with less motion too, on a made-up twin with made-up cards only. The rows each way
// leaves are read back from the server.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

// A whole round by drag waits for each card to settle: more than the suite's 30 seconds on a busy machine.
test.describe.configure({ timeout: 90_000 });

type Row = { card: number; half?: number | null; answer: string };
type Style = "hand" | "both" | "one" | "mix";
const QUESTION = { both: "Which one is you?", one: "Does this sound like you?" } as const;

const call = (page: Page, method: string, route: string, body?: unknown) =>
  page.evaluate(
    async ({ method, route, body }) => {
      const res = await fetch(route, {
        method,
        headers: { Authorization: `Bearer ${sessionStorage.getItem("sosia-key") ?? ""}`, "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return res.json() as Promise<unknown>;
    },
    { method, route, body },
  );

/** Chooses the way in Settings, as the owner would, then opens How you sound. */
async function voiceAs(page: Page, style: Style): Promise<void> {
  await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
  await page.goto(`${new URL(page.url()).origin}/#/settings`);
  const group = page.getByRole("group", { name: "How cards are shown" });
  const names = { hand: "Hand of cards", both: "Both on one card", one: "One card yes or no", mix: "Mix it up" };
  await group.getByRole("button", { name: names[style] }).click();
  await expect(group.getByRole("button", { name: names[style] })).toHaveAttribute("aria-pressed", "true");
  // On a phone (760 px or less) How you sound is under More in the bar at the bottom.
  const more = page.locator("nav.bar details > summary");
  if (await more.isVisible()) await more.click();
  await page.getByRole("link", { name: "How you sound" }).click();
  await expect(page.locator("#vc-card")).toBeVisible();
}

async function rows(page: Page): Promise<Row[]> {
  const { items } = (await call(page, "GET", "/api/voice/earlier")) as { items: Row[] };
  return items.map(({ card, half, answer }) => ({ card, half: half ?? null, answer })).sort((a, b) => a.card - b.card || (a.half ?? 0) - (b.half ?? 0));
}

const pos = (page: Page) => page.locator("#vc-pos");
const question = (page: Page) => page.locator("#vc-q");

async function strip(page: Page): Promise<{ x: number; y: number }> {
  await still(page);
  const box = (await page.locator("#vc-card .vc-to").boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
async function mouseDrag(page: Page, dx: number, dy: number): Promise<void> {
  const { x, y } = await strip(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i += 1) await page.mouse.move(x + (dx * i) / 12, y + (dy * i) / 12);
  await page.mouse.up();
}
async function touchDrag(page: Page, dx: number, dy: number): Promise<void> {
  const { x, y } = await strip(page);
  await touchLine(page, x, y, dx, dy);
}
async function touchLine(page: Page, x: number, y: number, dx: number, dy: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 12; i += 1) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 12, y: y + (dy * i) / 12 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

const ended = (page: Page) => page.getByRole("button", { name: "Done" }).isVisible();
/** Where the round is: the place and the card's first line, or "ended". Never waits for a card that is gone. */
const placeOf = (page: Page) =>
  page.evaluate(() => {
    const at = document.getElementById("vc-pos")?.textContent;
    const to = document.querySelector("#vc-card .vc-to")?.textContent;
    return at && to ? `${at} ${to}` : "ended";
  });
async function nextCard(page: Page, before: string): Promise<void> {
  await expect.poll(() => placeOf(page), { timeout: 10_000 }).not.toBe(before);
}

// Both on one card. The preference: version 1 on odd cards, version 2 on even ones.
type Input = "mouse" | "touch" | "keyboard";
async function bothRound(page: Page, input: Input): Promise<number[]> {
  const kept: number[] = [];
  while (!(await ended(page))) {
    await expect(question(page)).toHaveText(QUESTION.both);
    const before = await placeOf(page);
    const n = Number((await pos(page).innerText()).match(/Card (\d) of 5/)![1]);
    const keep = n % 2 === 1 ? 1 : 2;
    if (input === "keyboard") {
      // With focus in the card: ← picks version 1, → picks version 2.
      await page.keyboard.press(keep === 1 ? "ArrowLeft" : "ArrowRight");
    } else {
      // Throw left for version 1, throw right for version 2.
      if (input === "touch") await touchDrag(page, keep === 1 ? -220 : 220, 0);
      else await mouseDrag(page, keep === 1 ? -220 : 220, 0);
    }
    kept.push(keep);
    await nextCard(page, before);
  }
  return kept;
}

// One card yes or no. The preference: version 1 sounds like me, version 2 does not.
async function oneRound(page: Page, input: Input): Promise<void> {
  while (!(await ended(page))) {
    await expect(question(page)).toHaveText(QUESTION.one);
    const before = await placeOf(page);
    const version = Number((await page.locator("#vc-card .vc-to").innerText()).match(/Version (\d)\.$/)![1]);
    const yes = version === 1;
    if (input === "keyboard") await page.keyboard.press(yes ? "ArrowRight" : "ArrowLeft");
    else if (input === "touch") await touchDrag(page, yes ? 220 : -220, 0);
    else await mouseDrag(page, yes ? 220 : -220, 0);
    await nextCard(page, before);
  }
}
const oneRule = (r: Row) => (r.half === 0 ? "first" : "neither");

for (const input of ["mouse", "keyboard"] as const) {
  test(`both on one card by ${input}: the kept version is stored as the choice`, async ({ page, serve }) => {
    await openWindow(page, await serve("voice"));
    await voiceAs(page, "both");
    const kept = await bothRound(page, input);
    expect(kept).toHaveLength(5);
    expect((await rows(page)).map((r) => r.answer)).toEqual(kept.map((k) => (k === 1 ? "first" : "second")));
    expect((await rows(page)).every((r) => r.half === null)).toBe(true);
  });

  test(`one card yes or no by ${input}: each version is answered on its own`, async ({ page, serve }) => {
    await openWindow(page, await serve("voice"));
    await voiceAs(page, "one");
    await oneRound(page, input);
    const stored = await rows(page);
    expect(stored).toHaveLength(5);
    for (const r of stored) expect(r.answer).toBe(oneRule(r));
  });
}

test.describe("by touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("both on one card by touch", async ({ page, serve }) => {
    await openWindow(page, await serve("voice"));
    await voiceAs(page, "both");
    const kept = await bothRound(page, "touch");
    expect((await rows(page)).map((r) => r.answer)).toEqual(kept.map((k) => (k === 1 ? "first" : "second")));
  });
  // Chrome ran a flick after a swipe and spent the next tap on stopping it (no click at all). With less motion
  // nothing has to settle first, so the taps here come while that flick would still run.
  test("the first tap after a swipe acts once, on and under the card", async ({ page, serve }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openWindow(page, await serve("voice"));
    await voiceAs(page, "both");
    await page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      window.addEventListener("click", (e) => seen.push((e.target as Element).closest("button")?.textContent ?? "no button"), true);
    });
    const clicks = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen.splice(0));
    for (const card of [1, 2, 3]) {
      await expect(pos(page)).toHaveText(`Card ${card} of 5`);
      await touchDrag(page, -220, 0);
      await expect(pos(page)).toHaveText(`Card ${card + 1} of 5`);
      const v1Work = page.locator("#vc-card").getByRole("group", { name: /Version 1 is good/i }).getByRole("button", { name: "For work" });
      await v1Work.tap();
      await expect(v1Work).toHaveAttribute("aria-pressed", "true");
      expect(await clicks()).toEqual(["For work"]);
    }
    await touchDrag(page, 220, 0);
    await expect(pos(page)).toHaveText("Card 5 of 5");
    await page.getByRole("button", { name: "Version 1 is me" }).tap();
    await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
    expect(await clicks()).toEqual(["Version 1 is me"]);
    // Cards 1 to 3 were thrown left (version 1), card 4 right (version 2), card 5 tapped version 1.
    expect((await rows(page)).map((r) => r.answer)).toEqual(["first", "first", "first", "second", "first"]);
  });

  test("a swipe that begins on a button does not press it, and the next tap does", async ({ page, serve }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openWindow(page, await serve("voice"));
    await voiceAs(page, "both");
    const work = page.locator("#vc-card").getByRole("group", { name: /Version 1 is good/i }).getByRole("button", { name: "For work" });
    for (const [dx, dy] of [[-150, 0], [0, 150]] as const) {
      const box = (await work.boundingBox())!;
      await touchLine(page, box.x + box.width / 2, box.y + box.height / 2, dx, dy);
      await expect(work).toHaveAttribute("aria-pressed", "false");
      await work.tap();
      await expect(work).toHaveAttribute("aria-pressed", "true");
      await work.tap();
      await expect(work).toHaveAttribute("aria-pressed", "false");
    }
    await expect(pos(page)).toHaveText("Card 1 of 5");
  });

  test("a finger moving up on the card's words still scrolls the page", async ({ page, serve }) => {
    await page.setViewportSize({ width: 390, height: 480 });
    await openWindow(page, await serve("voice"));
    await voiceAs(page, "both");
    await still(page);
    await page.evaluate(() => document.getElementById("vc-msg")!.scrollIntoView({ block: "center" }));
    const before = await page.evaluate(() => window.scrollY);
    const box = (await page.locator("#vc-msg").boundingBox())!;
    await touchLine(page, box.x + box.width / 2, box.y + box.height / 2, 0, -150);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 50);
    await expect(pos(page)).toHaveText("Card 1 of 5");
  });
  test("one card yes or no by touch", async ({ page, serve }) => {
    await openWindow(page, await serve("voice"));
    await voiceAs(page, "one");
    await oneRound(page, "touch");
    const stored = await rows(page);
    expect(stored).toHaveLength(5);
    for (const r of stored) expect(r.answer).toBe(oneRule(r));
  });
});

test("with reduced motion, both ways work and nothing flies", async ({ page, serve }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openWindow(page, await serve("voice"));
  const moving = () => page.evaluate(() => document.getAnimations().filter((a) => JSON.stringify((a.effect as KeyframeEffect).getKeyframes()).includes("translate")).length);
  await voiceAs(page, "both");
  const before = await placeOf(page);
  await mouseDrag(page, 220, 0);
  await nextCard(page, before);
  expect(await page.locator(".vc-ghost").count()).toBe(0);
  expect(await moving()).toBe(0);
  expect((await rows(page)).map((r) => r.answer)).toEqual(["second"]);
});

test("with reduced motion, one card yes or no works and nothing flies", async ({ page, serve }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openWindow(page, await serve("voice"));
  const moving = () => page.evaluate(() => document.getAnimations().filter((a) => JSON.stringify((a.effect as KeyframeEffect).getKeyframes()).includes("translate")).length);
  await voiceAs(page, "one");
  const before = await placeOf(page);
  await mouseDrag(page, -220, 0);
  await nextCard(page, before);
  expect(await page.locator(".vc-ghost").count()).toBe(0);
  expect(await moving()).toBe(0);
  expect((await rows(page)).map((r) => r.answer)).toEqual(["neither"]);
});

test("Mix it up keeps one way for the whole round, also after a reload", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await voiceAs(page, "mix");
  const screenWay = async () =>
    (await page.locator(".vc-pair").count()) > 0 ? "both" : (await page.locator(".vc-back").count()) > 0 ? "hand" : "one";
  const firstWay = await screenWay();
  await page.getByRole("button", { name: /^(Version 1 is me|Sounds like me)$/ }).click();
  await expect(pos(page)).toHaveText("Card 2 of 5");
  await page.reload();
  await expect(pos(page)).toHaveText("Card 2 of 5");
  await expect(page.locator("#vc-card")).toBeVisible();
  expect(await screenWay()).toBe(firstWay);
  const way = ((await call(page, "GET", "/api/voice/round")) as { way: string }).way;
  expect(firstWay).toBe(way);
});

for (const style of ["both", "one"] as const) {
  test(`${style}: ticks persist across reload, down is Later, up does nothing, and focus outside card ignores keys`, async ({ page, serve }) => {
    await openWindow(page, await serve("voice"));
    await voiceAs(page, style);
    const group = page.locator("#vc-card").getByRole("group", { name: /Version [12] is good: optional/i }).first();
    const work = group.getByRole("button", { name: "For work" });
    const friends = group.getByRole("button", { name: "For friends" });
    await work.click();
    await expect(work).toHaveAttribute("aria-pressed", "true");
    await friends.click();
    await expect(friends).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(pos(page)).toHaveText("Card 1 of 5");
    await expect(work).toHaveAttribute("aria-pressed", "true");
    await expect(friends).toHaveAttribute("aria-pressed", "true");

    // Focus in the menu: arrows, W and F do nothing.
    const menuLink = page.getByRole("link", { name: "Home" });
    if (await menuLink.isVisible()) {
      await menuLink.focus();
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("w");
      await expect(pos(page)).toHaveText("Card 1 of 5");
      await expect(work).toHaveAttribute("aria-pressed", "true");
    }

    // Focus in card: ArrowUp does nothing; ArrowDown lays the card aside for later.
    const before = await placeOf(page);
    await page.locator("#vc-card").focus();
    await page.keyboard.press("ArrowUp");
    await expect(pos(page)).toHaveText("Card 1 of 5");
    expect(await placeOf(page)).toBe(before);
    await page.keyboard.press("ArrowDown");
    await nextCard(page, before);
    await expect(pos(page)).toHaveText("Card 1 of 5");

    // Throwing down also lays a card aside for later.
    const second = await placeOf(page);
    await mouseDrag(page, 0, 260);
    await nextCard(page, second);
    await expect(pos(page)).toHaveText("Card 1 of 5");
  });
}

test("Home shows five cards about how you sound, and Start opens them", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  const card = page.getByRole("region", { name: "How you sound" });
  await expect(card).toContainText("Five short cards");
  await card.getByRole("link", { name: "Start" }).click();
  await expect(page.locator("#vc-card")).toBeVisible();
});

test("with no cards, neither Home nor Settings says anything about cards", async ({ page, serve }) => {
  await openWindow(page, await serve("voice-none"));
  await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
  await expect(page.getByRole("region", { name: "How you sound" })).toHaveCount(0);
  await page.goto(`${new URL(page.url()).origin}/#/settings`);
  await expect(page.getByRole("heading", { name: "Who thinks with your twin" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How cards are shown" })).toHaveCount(0);
});

for (const style of ["both", "one"] as const) {
  for (const [width, scheme] of [[390, "dark"], [1280, "light"]] as const) {
    test(`${style}, ${width} wide, ${scheme}: nothing is wider than the window and axe finds nothing`, async ({ page, serve }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 860 });
      await page.emulateMedia({ colorScheme: scheme });
      await openWindow(page, await serve("voice"));
      await voiceAs(page, style);
      await still(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      const card = (await page.locator("#vc-card").boundingBox())!;
      const answers = (await page.locator(".vc-answers").boundingBox())!;
      expect(answers.y - (card.y + card.height)).toBeGreaterThanOrEqual(16);
      const axe = await new AxeBuilder({ page }).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  }
}
