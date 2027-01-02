// How you sound (vt-04): the hand of two cards, by mouse, touch and keyboard, on a made-up twin
// with made-up cards only. The rows each way leaves are read back from the server.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

type Row = { card: number; answer: string };

async function voice(page: Page): Promise<void> {
  await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
  // On a phone How you sound sits under More in the bar at the bottom (PANT-4307).
  const more = page.locator("nav.bar summary");
  if (await more.isVisible()) await more.click();
  await page.getByRole("link", { name: "How you sound" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "How you sound" })).toBeVisible();
  await expect(page.locator("#vc-card")).toBeVisible();
}

const pos = (page: Page) => page.locator("#vc-pos");

/** What the server holds: one row per answered card, by card. */
async function rows(page: Page): Promise<Row[]> {
  const items = await page.evaluate(async () => {
    const res = await fetch("/api/voice/earlier", { headers: { Authorization: `Bearer ${sessionStorage.getItem("sosia-key") ?? ""}` } });
    return ((await res.json()) as { items: Row[] }).items;
  });
  return items.map(({ card, answer }) => ({ card, answer })).sort((a, b) => a.card - b.card);
}

/** How many cards in the current round are marked as kept for later. */
async function laterCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const res = await fetch("/api/voice/round", { headers: { Authorization: `Bearer ${sessionStorage.getItem("sosia-key") ?? ""}` } });
    const data = (await res.json()) as { hand?: { later?: boolean }[] };
    return (data.hand ?? []).filter((c) => c.later).length;
  });
}

const PATTERN = ["first", "second", "first", "second", "first"];
const expected = (rs: Row[]) => rs.map((r) => r.answer);

/** The strip at the top of the front card: where a drag starts on any device. */
async function strip(page: Page): Promise<{ x: number; y: number }> {
  await still(page);
  const box = (await page.locator("#vc-card .vc-strip").boundingBox())!;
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
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 12; i += 1) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 12, y: y + (dy * i) / 12 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

async function waitCard(page: Page, n: number): Promise<void> {
  if (n > 5) await expect(page.getByRole("button", { name: "Five more" })).toBeVisible();
  else await expect(pos(page)).toHaveText(`Card ${n} of 5`);
}

test("the menu offers How you sound only when there are cards", async ({ page, serve }) => {
  await openWindow(page, await serve("voice-none"));
  await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
  await expect(page.getByRole("link", { name: "How you sound" })).toHaveCount(0);
  await openWindow(page, await serve("voice"));
  await expect(page.getByRole("link", { name: "How you sound" })).toBeVisible();
});

test("five cards by mouse drag give the same rows as by keyboard", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await voice(page);
  for (const [i, want] of PATTERN.entries()) {
    if (want === "second") {
      await mouseDrag(page, 220, 0);
      await expect(page.locator("#vc-card .vc-which")).toHaveText("Version 2, in front");
    }
    await mouseDrag(page, 0, -260);
    await waitCard(page, i + 2);
  }
  expect(expected(await rows(page))).toEqual(PATTERN);
});

test.describe("by touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("five cards by touch give the same rows", async ({ page, serve }) => {
    await openWindow(page, await serve("voice"));
    await voice(page);
    for (const [i, want] of PATTERN.entries()) {
      if (want === "second") {
        await touchDrag(page, -200, 0);
        await expect(page.locator("#vc-card .vc-which")).toHaveText("Version 2, in front");
      }
      await touchDrag(page, 0, -260);
      await waitCard(page, i + 2);
    }
    expect(expected(await rows(page))).toEqual(PATTERN);
  });
});

test("five cards by keyboard, and the end offers Five more and Done", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await voice(page);
  for (const [i, want] of PATTERN.entries()) {
    if (want === "second") {
      await page.keyboard.press("ArrowRight");
      await expect(page.locator("#vc-card .vc-which")).toHaveText("Version 2, in front");
    }
    await page.keyboard.press("ArrowUp");
    await waitCard(page, i + 2);
  }
  expect(expected(await rows(page))).toEqual(PATTERN);
  // No score, no streak, no names of voices or models.
  const end = await page.locator("main").innerText();
  expect(end).not.toMatch(/made-up-(plain|warm)|streak|score|\d+ left/i);
  await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
  await page.getByRole("button", { name: "Five more" }).click();
  await expect(pos(page)).toHaveText("Card 1 of 5");
  await page.keyboard.press("ArrowUp");
  await waitCard(page, 2);
  expect((await rows(page)).length).toBe(6);
});

test("after three answers and a reload, card four is shown and the three are listed", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await voice(page);
  for (let i = 0; i < 3; i += 1) {
    await page.getByRole("button", { name: "Version 1 is me" }).click();
    await waitCard(page, i + 2);
  }
  await page.reload();
  await expect(pos(page)).toHaveText("Card 4 of 5");
  const earlier = page.getByRole("complementary", { name: "Earlier answers" });
  const toggle = page.getByRole("button", { name: "Earlier answers" });
  if (await toggle.isVisible()) await toggle.click();
  await expect(earlier.getByRole("listitem")).toHaveCount(3);
});

test("a double Enter answers only one card", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await voice(page);
  await page.getByRole("button", { name: "Version 1 is me" }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await waitCard(page, 2);
  await page.waitForTimeout(500);
  await expect(pos(page)).toHaveText("Card 2 of 5");
  expect((await rows(page)).length).toBe(1);
});

test("a failed save keeps the card, does not say saved, and Try again works", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await voice(page);
  await page.route("**/api/voice/answer", (route) => route.fulfill({ status: 500, json: { error: { code: "internal", message: "The disk said no." } } }));
  const first = await page.locator("#vc-card .vc-msg").innerText();
  await page.getByRole("button", { name: "Version 1 is me" }).click();
  await expect(page.getByRole("alert")).toContainText("Not saved.");
  await expect(pos(page)).toHaveText("Card 1 of 5");
  await expect(page.locator("#vc-card .vc-msg")).toHaveText(first);
  await expect(page.locator(".vc-saved")).toHaveCount(0);
  expect((await rows(page)).length).toBe(0);
  await page.unroute("**/api/voice/answer");
  await page.getByRole("button", { name: "Try again" }).click();
  await waitCard(page, 2);
  await expect(page.locator(".vc-saved")).toBeVisible();
  expect(expected(await rows(page))).toEqual(["first"]);
});

test("a changed earlier answer counts, and the round goes on where it was", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await voice(page);
  await page.getByRole("button", { name: "Version 1 is me" }).click();
  await waitCard(page, 2);
  await page.getByRole("button", { name: "Version 1 is me" }).click();
  await waitCard(page, 3);
  const toggle = page.getByRole("button", { name: "Earlier answers" });
  if (await toggle.isVisible()) await toggle.click();
  const earlier = page.getByRole("complementary", { name: "Earlier answers" });
  await earlier.getByRole("button", { name: /^Change:/ }).last().click();
  await expect(pos(page)).toHaveText("Earlier answer");
  await page.getByRole("button", { name: "Neither" }).click();
  await expect(pos(page)).toHaveText("Card 3 of 5");
  expect(expected(await rows(page))).toEqual(["neither", "first"]);
});

test("Later puts a card off, Undo brings it back, and Fix it keeps the owner's words", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await voice(page);
  const first = await page.locator("#vc-card .vc-msg").innerText();
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.locator("#vc-card .vc-msg")).not.toHaveText(first);
  await expect(pos(page)).toHaveText("Card 1 of 5");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#vc-card .vc-msg")).toHaveText(first);
  await page.getByRole("button", { name: "Fix it" }).click();
  await page.getByLabel("How would you say it?").fill("In my own made-up words.");
  await page.getByRole("button", { name: "Save my words" }).click();
  await waitCard(page, 2);
  expect(expected(await rows(page))).toEqual(["fixed"]);
});

test("with reduced motion nothing flies and everything still works", async ({ page, serve }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openWindow(page, await serve("voice"));
  await voice(page);
  const moving = () => page.evaluate(() => document.getAnimations().filter((a) => JSON.stringify((a.effect as KeyframeEffect).getKeyframes()).includes("translate")).length);
  await mouseDrag(page, 0, -260);
  expect(await page.locator(".vc-ghost").count()).toBe(0);
  expect(await moving()).toBe(0);
  await waitCard(page, 2);
  await page.keyboard.press("ArrowRight");
  expect(await moving()).toBe(0);
  await page.keyboard.press("ArrowUp");
  await waitCard(page, 3);
  expect(await page.locator(".vc-ghost").count()).toBe(0);
  expect(expected(await rows(page))).toEqual(["first", "second"]);
});

test("ticks save across reload, never finish a card, survive undo, work in Earlier answers, and revert on error", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await voice(page);
  const group = page.locator("#vc-card").getByRole("group", { name: /Version 1 is good: optional/i });
  const work = group.getByRole("button", { name: "For work" });
  const friends = group.getByRole("button", { name: "For friends" });
  await expect(work).toHaveAttribute("aria-pressed", "false");
  await expect(friends).toHaveAttribute("aria-pressed", "false");

  // Both ticks on: saved at once, card still waits for its pick after reload.
  await work.click();
  await expect(work).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".vc-saved")).toHaveText("Mark saved");
  await friends.click();
  await expect(friends).toHaveAttribute("aria-pressed", "true");
  await expect(pos(page)).toHaveText("Card 1 of 5");

  await page.reload();
  await expect(pos(page)).toHaveText("Card 1 of 5");
  await expect(work).toHaveAttribute("aria-pressed", "true");
  await expect(friends).toHaveAttribute("aria-pressed", "true");

  // Answer card 1, then undo: card 1 comes back with ticks kept.
  await page.getByRole("button", { name: "Version 1 is me" }).click();
  await waitCard(page, 2);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(pos(page)).toHaveText("Card 1 of 5");
  await expect(work).toHaveAttribute("aria-pressed", "true");

  // Failed tick save reverts the tick and alerts; Try again saves it.
  await page.route("**/api/voice/fits", (route) => route.fulfill({ status: 500, json: { error: { code: "internal", message: "Disk full." } } }));
  await work.click();
  await expect(page.getByRole("alert")).toContainText("Not saved");
  await expect(page.getByRole("alert")).toContainText("Your tick is as it was.");
  await expect(work).toHaveAttribute("aria-pressed", "true");
  await page.unroute("**/api/voice/fits");
  await page.getByRole("alert").getByRole("button", { name: "Try again" }).click();
  await expect(work).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("alert")).toHaveCount(0);

  // Answer card 1, then change its tick in Earlier answers and reload.
  await page.getByRole("button", { name: "Version 1 is me" }).click();
  await waitCard(page, 2);
  const toggle = page.getByRole("button", { name: "Earlier answers" });
  if (await toggle.isVisible()) await toggle.click();
  const earlier = page.getByRole("complementary", { name: "Earlier answers" });
  const earlierWork = earlier.getByRole("button", { name: "For work" }).first();
  await expect(earlierWork).toHaveAttribute("aria-pressed", "false");
  await earlierWork.click();
  await expect(earlierWork).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  if (await toggle.isVisible()) await toggle.click();
  await expect(earlier.getByRole("button", { name: "For work" }).first()).toHaveAttribute("aria-pressed", "true");
});

test("keys work only inside the card (not in the menu or Fix it), and down throws/keys Later", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await voice(page);
  const first = await page.locator("#vc-card .vc-msg").innerText();
  let answerPosts = 0;
  let fitsPosts = 0;
  page.on("request", (req) => {
    if (req.method() !== "POST") return;
    const p = new URL(req.url()).pathname;
    if (p === "/api/voice/answer") answerPosts += 1;
    if (p === "/api/voice/fits") fitsPosts += 1;
  });

  // Focus in the menu: arrows, W and F do nothing (same card stays, no later, neither tick changes, no request).
  const menuLink = page.getByRole("link", { name: "Home" });
  if (await menuLink.isVisible()) {
    await menuLink.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("w");
    await page.keyboard.press("f");
    await page.waitForTimeout(100);
    expect(answerPosts).toBe(0);
    expect(fitsPosts).toBe(0);
    await expect(page.locator("#vc-card .vc-which")).toHaveText("Version 1, in front");
    await expect(page.locator("#vc-card .vc-msg")).toHaveText(first);
    await expect(pos(page)).toHaveText("Card 1 of 5");
    await expect(page.locator("#vc-card").getByRole("button", { name: "For work" })).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#vc-card").getByRole("button", { name: "For friends" })).toHaveAttribute("aria-pressed", "false");
    expect(await laterCount(page)).toBe(0);
  }

  // Focus in Fix it textarea: arrows, W and F do not answer, lay aside or tick.
  await page.getByRole("button", { name: "Fix it" }).click();
  const box = page.getByLabel("How would you say it?");
  await box.fill("");
  await box.type("wf");
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(100);
  expect(answerPosts).toBe(0);
  expect(fitsPosts).toBe(0);
  await expect(box).toHaveValue("wf");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Drop it" }).click();
  await expect(pos(page)).toHaveText("Card 1 of 5");
  await expect(page.locator("#vc-card .vc-msg")).toHaveText(first);
  expect(await laterCount(page)).toBe(0);

  // Focus in card: ArrowLeft swaps to Version 2, W ticks it, ArrowDown is Later.
  await page.locator("#vc-card").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#vc-card .vc-which")).toHaveText("Version 2, in front");
  await page.keyboard.press("w");
  await expect(page.locator("#vc-card").getByRole("button", { name: "For work" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#vc-card .vc-msg")).not.toHaveText(first);
  await expect(pos(page)).toHaveText("Card 1 of 5");
  expect(await laterCount(page)).toBe(1);

  // Throwing down also keeps the next card for later.
  const second = await page.locator("#vc-card .vc-msg").innerText();
  await mouseDrag(page, 0, 260);
  await expect(page.locator("#vc-card .vc-msg")).not.toHaveText(second);
  await expect(pos(page)).toHaveText("Card 1 of 5");
});

test("long message opens Show all inside the card without shifting buttons, and scrolls with arrows", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await voice(page);
  // Answer round 1 (5 cards), then Five more to reach the long card (card 7, second card of round 2).
  for (let i = 0; i < 5; i += 1) {
    await page.getByRole("button", { name: "Version 1 is me" }).click();
    await waitCard(page, i + 2);
  }
  await page.getByRole("button", { name: "Five more" }).click();
  await expect(pos(page)).toHaveText("Card 1 of 5");
  await page.getByRole("button", { name: "Version 1 is me" }).click();
  await waitCard(page, 2);
  const showAll = page.locator("#vc-card").getByRole("button", { name: /Show all/ });
  if (!(await showAll.isVisible())) {
    await page.locator("#vc-card").focus();
    await page.keyboard.press("ArrowRight");
  }
  await expect(showAll).toBeVisible();
  // Let the arriving/swapped card settle and do the click's scrolling before measuring.
  await still(page);
  await showAll.scrollIntoViewIfNeeded();
  const before = (await page.locator(".vc-answers").boundingBox())!;
  await showAll.click();
  const showLess = page.locator("#vc-card").getByRole("button", { name: /Show less/ });
  await expect(showLess).toBeVisible();
  const after = (await page.locator(".vc-answers").boundingBox())!;
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(4);
  // Focus on the scrollable message: ArrowDown scrolls instead of laying the card aside.
  const msg = page.locator("#vc-card .vc-msg.vc-all");
  const longText = await msg.innerText();
  let answerPosts = 0;
  page.on("request", (req) => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/api/voice/answer") answerPosts += 1;
  });
  await msg.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => msg.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(answerPosts).toBe(0);
  await expect(showLess).toBeVisible();
  await expect(msg).toHaveText(longText);
  await expect(pos(page)).toHaveText("Card 2 of 5");
  expect(await laterCount(page)).toBe(0);
});

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${width} wide, ${scheme}: no text is cut and axe finds nothing`, async ({ page, serve }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 860 });
      await page.emulateMedia({ colorScheme: scheme });
      await openWindow(page, await serve("voice"));
      await voice(page);
      // The long card (the sixth) is cut with Show all; open it on the second round too.
      for (const step of ["card", "earlier"] as const) {
        if (step === "earlier") {
          await page.getByRole("button", { name: "Version 1 is me" }).click();
          await waitCard(page, 2);
          const toggle = page.getByRole("button", { name: "Earlier answers" });
          if (await toggle.isVisible()) await toggle.click();
        }
        await still(page);
        const report = await page.evaluate(() => {
          const cut: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>("main *")) {
            if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue;
            const box = el.getBoundingClientRect();
            if (box.width === 0) continue;
            if (box.right > window.innerWidth + 0.5 || box.left < -0.5) cut.push(el.outerHTML.slice(0, 60));
            // Cut by a part around it: the hand clips the cards at its own edge.
            const deck = el.closest(".vc-deck");
            if (deck && getComputedStyle(deck).overflowX === "clip") {
              const edge = deck.getBoundingClientRect();
              if (box.right > edge.right + 0.5 || box.left < edge.left - 0.5) cut.push(`by the hand: ${el.outerHTML.slice(0, 60)}`);
            }
            const clamped = el.closest(".vc-cut, .vc-q, .visually-hidden");
            if (!clamped && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== "visible") cut.push(el.outerHTML.slice(0, 60));
          }
          return { wide: document.documentElement.scrollWidth > window.innerWidth, cut };
        });
        expect(report, step).toEqual({ wide: false, cut: [] });
        // The answers never touch the card.
        const card = (await page.locator("#vc-card").boundingBox())!;
        const yes = (await page.locator(".vc-answers").boundingBox())!;
        expect(yes.y - (card.y + card.height), step).toBeGreaterThanOrEqual(16);
        const axe = await new AxeBuilder({ page }).analyze();
        expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), step).toEqual([]);
      }
    });
  }
}
