// Judging what was taken in (rt-86): a hand of cards opened from Taken in automatically, on a real server and real
// SQLite, made-up careers only. Every state, the keyboard rules, less motion, and the layouts.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

test.describe.configure({ timeout: 90_000 });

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

async function openAutoTab(page: Page): Promise<void> {
  // Opened at desktop size; phone widths are set after, as in auto-log.spec.ts.
  await page.getByRole("link", { name: /Waiting/ }).first().click();
  const autoTab = page.getByRole("tab", { name: "Taken in automatically" });
  await autoTab.click();
  await expect(autoTab).toHaveAttribute("aria-selected", "true");
}

async function openJudge(page: Page): Promise<void> {
  await openAutoTab(page);
  await page.getByRole("button", { name: "Judge what was taken in" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Judge what was taken in" })).toBeVisible();
}

const claim = (page: Page) => page.locator("#jg-claim-h");
const card = (page: Page) => page.locator("#jg-card");

async function axeClean(page: Page): Promise<void> {
  await still(page);
  expect((await new AxeBuilder({ page }).include("#panel-auto").analyze()).violations).toEqual([]);
}

async function noOverflow(page: Page): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test("none: nothing taken in, so there is nothing to judge", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-none"));
  await openAutoTab(page);
  await expect(page.getByRole("heading", { level: 2, name: "Nothing taken in yet" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Judge what was taken in" })).toHaveCount(0);
});

test("few: 4 open lines open no hand, and the screen says too few to judge yet", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-judge-few"));
  await openJudge(page);
  await expect(page.getByRole("heading", { name: "Too few to judge yet" })).toBeVisible();
  await expect(page.getByText(/Only 4 lines open have been taken in automatically so far/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Right" })).toHaveCount(0);
  await axeClean(page);
  await page.getByRole("button", { name: "Back to Taken in automatically" }).click();
  await expect(page.getByRole("button", { name: "Judge what was taken in" })).toBeFocused();
});

test("a whole hand by keyboard: right, wrong with reasons, kept as changed, undo, later, and the end", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-few"));
  await openJudge(page);
  await expect(card(page)).toBeFocused();
  await expect(page.getByRole("img", { name: "Card 1 of 5" })).toBeVisible();
  await axeClean(page);

  // Arrows throw the card only while the card itself has the focus.
  const firstClaim = await claim(page).textContent();
  await page.locator("#jg-card .jg-src").first().focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await expect(claim(page)).toHaveText(firstClaim!);
  // Enter on a source opens its quote; Escape closes it and puts the focus back on the card.
  await page.keyboard.press("Enter");
  await expect(page.locator("#jg-card .jg-src").first()).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#jg-card .jg-quote").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#jg-card .jg-quote")).toHaveCount(0);
  await expect(card(page)).toBeFocused();

  const plan = ["later", "wrong-undo-right", "wrong", "right"];
  const gone: string[] = [];
  for (let i = 0; i < 5; i++) {
    await expect(card(page)).toBeFocused();
    await expect(page.getByRole("img", { name: `Card ${i + 1} of 5` })).toBeVisible();
    const name = (await claim(page).textContent())!;
    if (name === "Lead boatbuilder") {
      // The owner said yes to it: wrong keeps it as they made it, with the reason.
      await page.keyboard.press("ArrowLeft");
      await expect(page.getByRole("heading", { name: "Kept as you changed it." })).toBeFocused();
      await expect(page.locator(".jg-wrong-box")).toContainText("confirmed by the owner");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await expect(page.getByRole("radio", { name: "Wrong date" })).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("radio", { name: /Wrong employer/ })).toBeFocused();
      await expect(page.getByRole("radio", { name: /Wrong employer/ })).toHaveAttribute("aria-checked", "true");
      // Arrows inside the reasons move between reasons only: the card stays.
      await expect(claim(page)).toHaveText(name);
      await axeClean(page);
      await page.keyboard.press("Escape");
      continue;
    }
    const step = plan.shift()!;
    if (step === "later") {
      await page.keyboard.press("ArrowDown");
    } else if (step === "right") {
      await page.keyboard.press("ArrowRight");
    } else if (step === "wrong") {
      await page.keyboard.press("ArrowLeft");
      // Taken out, or kept as the owner made it when something was added to it since; either way the rating counts.
      const said = page.locator("#jg-wrong-h, #jg-changed-h");
      await expect(said).toBeFocused();
      if ((await said.getAttribute("id")) === "jg-wrong-h") gone.push(name);
      await page.getByRole("button", { name: "Next card" }).press("Enter");
    } else {
      await page.keyboard.press("ArrowLeft");
      await expect(page.locator("#jg-wrong-h, #jg-changed-h")).toBeFocused();
      // Ctrl Z (Cmd Z on a Mac) undoes the last rating: taken in again, with no rating.
      await page.keyboard.press("ControlOrMeta+z");
      await expect(page.locator(".jg-wrong-box")).toHaveCount(0);
      await expect(page.locator("#jg-feedback")).toContainText("Undone.");
      await expect(card(page)).toBeFocused();
      await expect(claim(page)).toHaveText(name);
      await page.keyboard.press("ArrowRight");
    }
  }

  // The end: later is left out of the count; the tally is of automatic acceptance, not of the owner.
  const tally = page.getByRole("heading", { name: "2 of 4 right" });
  await expect(tally).toBeFocused();
  await expect(page.getByText(/not a score of you/)).toBeVisible();
  await expect(page.getByText(/1 line put aside/)).toBeVisible();
  await expect(page.getByText(/stays at Careful. Sosia never changes the level by itself./)).toBeVisible();
  await axeClean(page);

  // The server agrees: 4 rated, 2 right; the later line is still open and unrated.
  const after = (await call(page, "GET", "/api/auto/judge")) as { rated: number; right: number; open: number };
  expect(after).toMatchObject({ rated: 4, right: 2, open: 1 });

  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Judge what was taken in" })).toBeFocused();
  // The line taken out stays out of the log's lines in use.
  for (const name of gone) await expect(page.locator("li.auto-line", { hasText: name })).toHaveClass(/is-undone/);
});

test("not saved: the card stays, the error says nothing changed, and Try again saves it", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-few"));
  await openJudge(page);
  const first = (await claim(page).textContent())!;
  await page.route("**/api/auto/rate", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "internal", message: "No." } }) }));
  await page.getByRole("button", { name: "Right", exact: true }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Not saved.");
  await expect(alert).toContainText("Nothing changed");
  await expect(claim(page)).toHaveText(first);
  await page.unroute("**/api/auto/rate");
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("img", { name: "Card 2 of 5" })).toBeVisible();
});

test("with less motion the hand still works, in dark at 390", async ({ page, serve }) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await openWindow(page, await serve("auto-few"));
  await openJudge(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Later", exact: true }).click();
  await expect(page.getByRole("img", { name: "Card 2 of 5" })).toBeVisible();
  await expect(card(page)).toBeFocused();
  // With less motion nothing moves, turns or grows (motion.yaml less_motion): only fades of 120 ms at most are left.
  const moving = await page.evaluate(() =>
    document.getAnimations().flatMap((a) => {
      const frames = (a.effect as KeyframeEffect).getKeyframes();
      const moves = frames.some((f) => ["transform", "translate", "rotate", "scale"].some((k) => k in f && f[k] !== "none" && f[k] !== "1"));
      const long = Number(a.effect?.getComputedTiming().duration ?? 0) > 120;
      return moves || long ? [JSON.stringify(frames)] : [];
    }),
  );
  expect(moving).toEqual([]);
  await noOverflow(page);
  await axeClean(page);
});

test("a copy of GigRadar reads only", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-mirror"));
  await openJudge(page);
  await expect(page.getByRole("region", { name: /A copy of GigRadar/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Right", exact: true })).toBeDisabled();
  const first = (await claim(page).textContent())!;
  await card(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect(claim(page)).toHaveText(first);
  await axeClean(page);
});

for (const width of [1440, 1100, 390, 320]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`layout at ${width} in ${scheme}: no overflow, 44 px targets, axe clean`, async ({ page, serve }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openWindow(page, await serve("auto-few"));
      await openJudge(page);
      await page.setViewportSize({ width, height: width <= 390 ? 844 : 900 });
      await still(page);
      await noOverflow(page);
      for (const name of ["Right", "Wrong", "Not sure", "Later"]) {
        const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
      }
      await axeClean(page);
    });
  }
}

test("200% text: nothing runs off the side", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, await serve("auto-few"));
  await openJudge(page);
  // The page's style-src 'self' refuses an added style tag; an inline style on the root is allowed from script.
  await page.evaluate(() => document.documentElement.style.setProperty("font-size", "200%", "important"));
  await still(page);
  await noOverflow(page);
  await page.getByRole("button", { name: "Wrong", exact: true }).click();
  await expect(page.getByRole("radiogroup")).toBeVisible();
  await noOverflow(page);
});
