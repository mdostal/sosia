// Judging what was taken in automatically (rt-86, .pHive/design/career-forms/): real server, real SQLite, made-up careers only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test, type Served } from "./fixture.ts";

// Each state is walked at every width, in both themes, with axe.
test.describe.configure({ timeout: 90_000 });
const LINES = 7;
const card = (page: Page) => page.locator("#vc-card");
const claim = (page: Page) => page.locator("#jg-claim");

async function openJudge(page: Page): Promise<void> {
  await page.getByRole("link", { name: /Waiting/ }).first().click();
  await page.getByRole("tab", { name: "Taken in automatically" }).click();
  await page.getByRole("link", { name: "Judge what was taken in" }).click();
  await expect(page.getByRole("heading", { name: "Judge what was taken in" })).toBeVisible();
}
/** Puts cards aside until the one that says this is on top. */
async function bring(page: Page, words: string): Promise<void> {
  for (let i = 0; i < LINES && (await claim(page).textContent()) !== words; i += 1) {
    const before = await page.locator("#jg-pos").textContent();
    await card(page).press("ArrowDown");
    await expect(page.locator("#jg-pos")).not.toHaveText(before!);
  }
  await expect(claim(page)).toHaveText(words);
}
async function wellMade(page: Page): Promise<void> {
  await still(page);
  const over = await page.evaluate(() => {
    const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const cut = [...document.querySelectorAll<HTMLElement>("#panel-auto :is(button, a, p, h2, h3, li)")].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== "visible" && !el.closest(".visually-hidden"));
    return { wide, cut: cut.map((el) => el.textContent) };
  });
  expect(over.wide).toBeLessThanOrEqual(1);
  expect(over.cut).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}
/** Every width and both themes, and text at 200 %. */
async function everywhere(page: Page): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [1440, 1100, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await wellMade(page);
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  await wellMade(page);
  await page.evaluate(() => (document.documentElement.style.fontSize = ""));
}
const onFile = (page: Page, name: string) =>
  page.evaluate(async (wanted) => {
    const key = sessionStorage.getItem("sosia-key");
    const all = (await (await fetch("/api/facts?limit=200", { headers: { Authorization: `Bearer ${key}` } })).json()) as { items: Array<{ name: string; confirmed: boolean }> };
    return all.items.find((one) => one.name === wanted)?.confirmed ?? null;
  }, name);

test("none taken in", async ({ page, serve }) => {
  const served = await serve("auto-none");
  await openWindow(page, served);
  await expect(page.getByRole("link", { name: /Waiting/ }).first()).toBeVisible();
  await page.evaluate(() => (location.hash = "#/waiting?tab=auto&judge=1"));
  await expect(page.getByRole("heading", { name: "Nothing taken in automatically yet" })).toBeFocused();
  await expect(page.getByRole("link", { name: "Automatic acceptance in Settings" })).toHaveAttribute("href", "#/settings#automatic");
  await everywhere(page);
});

test("under five lines: no hand", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-few"));
  await openJudge(page);
  await expect(page.getByRole("heading", { name: "Too few to judge yet" })).toBeFocused();
  await expect(card(page)).toHaveCount(0);
  await everywhere(page);
  await page.getByRole("link", { name: "Back to Taken in automatically" }).click();
  await expect(page.getByRole("link", { name: "Judge what was taken in" })).toBeFocused();
});

test("a hand, with its sources, by keys alone", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-judge"));
  await openJudge(page);
  await expect(card(page)).toBeFocused();
  await expect(page.locator("#jg-pos")).toContainText(`1 of ${LINES}`);
  await bring(page, "Brazing was used as Frame builder");
  await everywhere(page);

  // In reading order: the card, its sources, the answers.
  await card(page).focus();
  const reached: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press("Tab");
    reached.push(await page.evaluate(() => document.activeElement!.textContent!));
  }
  expect(reached).toEqual(["cv-2024.pdf, line 7", "letter-from-the-workshop-2025.txt, line 7", "Right", "Wrong", "Not sure", "Later"]);

  const source = page.getByRole("button", { name: "cv-2024.pdf, line 7", exact: true });
  await source.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("“Brazing as Frame builder at Bramblewick Cycles.”")).toBeVisible();
  await everywhere(page);
  await page.getByRole("button", { name: "Open the paper: cv-2024.pdf, line 7" }).press("Enter");
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toContainText("cv-2024.pdf");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.getByText("“Brazing as Frame builder at Bramblewick Cycles.”")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(source).toHaveAttribute("aria-expanded", "false");
  await expect(source).toBeFocused();

  // Right is the owner's yes, and says so; Ctrl Z takes it back.
  await bring(page, "Brazing was used as Frame builder");
  await card(page).press("ArrowRight");
  await expect(page.locator(".jg-under")).toContainText("Right. It counts as your yes from now on.");
  await expect(card(page)).toBeFocused();
  await page.getByRole("button", { name: "Later" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Undo" })).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(claim(page)).toHaveText("Brazing was used as Frame builder");
  await expect(page.locator(".jg-under")).toContainText("Undone. The line is back as before with no rating.");
});

test("wrong, with reasons and Undo", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-judge"));
  await openJudge(page);
  await bring(page, "Brazing level 2");
  await card(page).press("ArrowLeft");
  await expect(page.getByRole("heading", { name: "Taken out." })).toBeFocused();
  expect(await onFile(page, "Brazing level 2")).toBeNull();
  await everywhere(page);

  const at = await page.locator("#jg-pos").textContent();
  const first = page.getByRole("radio", { name: "Wrong date" });
  await first.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Wrong employer" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByRole("radio", { name: "Wrong employer" })).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#jg-pos")).toHaveText(at!);

  await page.locator(".jg-box").getByRole("button", { name: "Undo" }).click();
  await expect(claim(page)).toHaveText("Brazing level 2");
  await expect(card(page)).toBeFocused();
  expect(await onFile(page, "Brazing level 2")).toBe(false);
});

test("wrong on a line the owner changed since: it stays as they made it", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-judge"));
  await openJudge(page);
  await bring(page, "Print orders at Hollowbrook Millwork");
  await page.getByRole("button", { name: "Wrong", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Kept as you changed it." })).toBeFocused();
  await expect(page.locator(".jg-box")).toContainText("because you changed it since");
  expect(await onFile(page, "Print orders")).toBe(false);
  await everywhere(page);
});

test("later, the end of a hand, and the log afterwards", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-judge"));
  await openJudge(page);
  const put = await claim(page).textContent();
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.locator(".jg-under")).toContainText("It stays unrated and comes back in the next hand.");
  await everywhere(page);
  let lost = "";
  for (let i = 2; i <= LINES; i += 1) {
    await expect(page.locator("#jg-pos")).toContainText(`${i} of ${LINES}`);
    if (i === LINES) lost = (await claim(page).textContent())!;
    await page.getByRole("button", { name: i === LINES ? "Wrong" : "Right", exact: true }).click();
  }
  // What was right before it may rest on the last one: then that one stays, and it says so.
  await expect(page.getByRole("heading", { name: `${LINES - 2} of ${LINES - 1} right` })).toBeVisible();
  await expect(page.locator("#jg-box-h")).toBeFocused();
  await expect(page.locator(".jg-box")).toContainText(lost);
  await page.keyboard.press("Escape");
  await expect(page.locator("#jg-tally-h")).toBeFocused();
  await expect(page.locator(".jg-tally")).toContainText("not a score of you");
  await expect(page.locator(".jg-tally")).toContainText("1 for later: not counted. Back in the next hand.");
  await everywhere(page);
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page.getByRole("link", { name: "Judge what was taken in" })).toBeFocused();
  await expect(page.getByText("You judged it right. It counts as your yes.").first()).toBeVisible();
  await everywhere(page);
  // One is left, and that is too few.
  await page.getByRole("link", { name: "Judge what was taken in" }).click();
  await expect(page.getByText("Only 1 line can be judged now.")).toBeVisible();
  expect(put).toBeTruthy();
});

test("not saved: the card stays, and Try again saves it", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-judge"));
  await openJudge(page);
  const words = await claim(page).textContent();
  await page.route("**/api/auto/rate", (route) => route.abort());
  await card(page).press("ArrowRight");
  await expect(page.getByRole("alert")).toContainText("Not saved. Could not save that rating. Nothing changed on your twin.");
  await expect(claim(page)).toHaveText(words!);
  await everywhere(page);
  await page.unroute("**/api/auto/rate");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#jg-pos")).toContainText(`2 of ${LINES}`);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a throw answers, and with less motion nothing travels", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-judge"));
  await openJudge(page);
  const throwIt = async (dx: number) => {
    const box = (await card(page).boundingBox())!;
    await page.mouse.move(box.x + 200, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x + 200 + dx, box.y + 12, { steps: 6 });
    await page.mouse.up();
  };
  await throwIt(40);
  await expect(page.locator("#jg-pos")).toContainText(`1 of ${LINES}`);
  await throwIt(260);
  await expect(page.locator("#jg-pos")).toContainText(`2 of ${LINES}`);
  await expect(page.locator(".jg-under")).toContainText("Right.");

  await still(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const way of ["ArrowUp", "ArrowDown", "ArrowLeft"]) {
    await card(page).focus();
    await page.keyboard.press(way);
    const moving = await page.evaluate(() =>
      document.getAnimations().flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().map((k) => String(k.transform ?? "none"))).filter((t) => t !== "none"),
    );
    expect(moving).toEqual([]);
    await expect(page.locator(".vc-ghost")).toHaveCount(0);
    await still(page);
  }
});

test("44 px targets by thumb at 390", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWindow(page, await serve("auto-judge"));
  await expect(page.locator("main")).toBeVisible();
  await page.evaluate(() => (location.hash = "#/waiting?tab=auto&judge=1"));
  await expect(card(page)).toBeVisible();
  await page.getByRole("button", { name: "cv-2024.pdf" }).first().click();
  await card(page).press("ArrowLeft");
  await expect(page.locator("#jg-box-h")).toBeFocused();
  await still(page);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("#panel-auto :is(button, a)")].map((el) => ({ el: el.textContent, h: el.getBoundingClientRect().height, w: el.getBoundingClientRect().width })).filter((one) => one.h < 43.5 || one.w < 43.5),
  );
  expect(small).toEqual([]);
});

test("a copy of GigRadar: every card can be read, and nothing is written", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-judge-copy"));
  await openJudge(page);
  await expect(page.locator(".auto-copy")).toContainText("nothing can be judged here");
  // A switched-off Right is as readable as the other two, and not soft words on the owner's colour.
  const look = (key: string) => page.locator(`[data-jg="${key}"]`).evaluate((el) => { const { color, backgroundColor } = getComputedStyle(el); return { color, backgroundColor }; });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await still(page);
    expect(await look("right")).toEqual(await look("wrong"));
  }
  for (const name of ["Right", "Wrong", "Not sure"]) await expect(page.getByRole("button", { name, exact: true })).toBeDisabled();
  await card(page).press("ArrowRight");
  await expect(page.locator("#jg-pos")).toContainText(`1 of ${LINES}`);
  await card(page).press("ArrowDown");
  await expect(page.locator("#jg-pos")).toContainText(`2 of ${LINES}`);
  await everywhere(page);
});

/** A second window on the same twin, open at this address. */
async function second(page: Page, served: Served, hash: string): Promise<Page> {
  const key = await page.evaluate(() => sessionStorage.getItem("sosia-key") ?? "");
  const other = await page.context().newPage();
  await other.addInitScript((k) => sessionStorage.setItem("sosia-key", k), key);
  await other.goto(`${served.url}${hash}`);
  return other;
}
const LOG = "#/waiting?tab=auto", JUDGE = "#/waiting?tab=auto&judge=1";
const say = (page: Page, route: string, body: object) =>
  page.evaluate(async ([to, what]) => {
    const key = sessionStorage.getItem("sosia-key");
    const res = await fetch(to as string, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(what) });
    return [res.status, await res.text()] as const;
  }, [route, body] as const);

test("what came in with a wrong line goes with it, and comes back with it", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-judge"));
  await openJudge(page);
  // The job says how many; its tie is no card any more while it is out.
  await bring(page, "Frame builder at Bramblewick Cycles");
  await expect(page.locator("#jg-note")).toContainText("Wrong takes it out, and takes out 1 more that came in with it.");
  const before = (await page.locator("#jg-pos span").first().textContent())!, [at, of] = before.split(" of ").map(Number) as [number, number];
  await everywhere(page);
  await card(page).press("ArrowLeft");
  await expect(page.locator(".jg-box")).toContainText("is out, and so is 1 more that came in with it.");
  expect(await onFile(page, "Frame builder")).toBeNull();
  await everywhere(page);
  const tieIsLeft = page.getByText("Brazing was used as Frame builder");
  await page.keyboard.press("Escape");
  await expect(tieIsLeft).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(claim(page)).toHaveText("Frame builder at Bramblewick Cycles");
  await expect(page.locator("#jg-pos span").first()).toHaveText(`${at} of ${of}`);
  expect(await onFile(page, "Frame builder")).toBe(false);
});

test("an employer with something under it that the owner changed: the card says that Wrong leaves it", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-judge"));
  await openJudge(page);
  await bring(page, "Hollowbrook Millwork");
  await expect(page.locator("#jg-note")).toContainText("Wrong is noted, but it stays, because you changed something that rests on it.");
  await card(page).press("ArrowLeft");
  await expect(page.locator(".jg-box")).toContainText("stays, because you changed something that rests on it. Your “wrong” is noted.");
  expect(await onFile(page, "Hollowbrook Millwork")).toBe(false);
  await page.evaluate((to) => (location.hash = to), LOG);
  await expect(page.getByText("You judged it wrong. It stays, because you changed something that rests on it.")).toBeVisible();
  await everywhere(page);
});

test("on a phone the box after Wrong is in view, wherever the page was", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWindow(page, await serve("auto-judge"));
  await expect(page.locator("main")).toBeVisible();
  await page.evaluate((to) => (location.hash = to), JUDGE);
  await expect(card(page)).toBeVisible();
  for (const where of ["top", "answers"]) {
    await page.evaluate((to) => (to === "top" ? scrollTo(0, 0) : document.querySelector(".jg-ans")!.scrollIntoView({ block: "end" })), where);
    await page.getByRole("button", { name: "Wrong", exact: true }).click();
    await expect(page.locator("#jg-box-h")).toBeFocused();
    await still(page);
    const box = page.locator(".jg-box");
    await expect(box).toBeInViewport({ ratio: 0.99 });
    // In view, and nothing lies over it: not the next card, not the menu at the bottom.
    const covered = await box.evaluate((el) =>
      [el.querySelector("h3")!, ...el.querySelectorAll("button")].filter((one) => {
        const { left, top, width, height } = one.getBoundingClientRect();
        return [0.1, 0.9].some((at) => !one.contains(document.elementFromPoint(left + width / 2, top + height * at)));
      }).map((one) => one.textContent));
    expect(covered).toEqual([]);
    await box.getByRole("button", { name: "Undo" }).click();
    await expect(box).toHaveCount(0);
  }
});

test("two windows: a yes of right is its own beside another yes", async ({ page, serve }) => {
  const served = await serve("auto-judge-more");
  await openWindow(page, served);
  await expect(page.locator("main")).toBeVisible();
  const other = await second(page, served, LOG);
  const { id, target } = await other.evaluate(async () => {
    const key = sessionStorage.getItem("sosia-key");
    const all = (await (await fetch("/api/career-cards", { headers: { Authorization: `Bearer ${key}` } })).json()) as { cards: Array<{ lines: Array<{ ids: number[]; fact: { id: number } }> }> };
    const line = all.cards[0]!.lines[0]!;
    return { id: line.ids[0]!, target: line.fact.id };
  });
  const line = (from: Page) => from.evaluate(async () => {
    const key = sessionStorage.getItem("sosia-key");
    const all = (await (await fetch("/api/auto?pass=1&limit=50", { headers: { Authorization: `Bearer ${key}` } })).json()) as { lines: Array<{ id: number; name: string; rating: string | null; yes: boolean; yesWent: boolean }> };
    const { id, rating, yes, yesWent } = all.lines.find((one) => one.name === "Frame builder")!;
    return { id, rating, yes, yesWent };
  });
  const { id: log } = await line(page);
  expect(await say(other, "/api/suggestions/accept", { id, target })).toEqual([200, expect.any(String)]);
  expect(await onFile(page, "Frame builder")).toBe(true);
  // Right in one window, the other yes taken back in the other: this yes carries it.
  expect(await say(page, "/api/auto/rate", { id: log, rating: "right" })).toEqual([200, expect.any(String)]);
  expect(await say(other, "/api/suggestions/take-back", { id })).toEqual([200, expect.any(String)]);
  expect(await onFile(page, "Frame builder")).toBe(true);
  expect(await line(other)).toEqual({ id: log, rating: "right", yes: true, yesWent: false });
  // And taken back as well: it is as it was taken in.
  expect(await say(other, "/api/auto/rate/back", { id: log })).toEqual([200, expect.any(String)]);
  expect(await onFile(page, "Frame builder")).toBe(false);
});

test("two windows: a card that went out in the other one leaves with a plain sentence", async ({ page, serve }) => {
  const served = await serve("auto-judge");
  await openWindow(page, served);
  await openJudge(page);
  const other = await second(page, served, JUDGE);
  await expect(card(other)).toBeVisible();
  await bring(page, "Brazing was used as Frame builder");
  await bring(other, "Frame builder at Bramblewick Cycles");
  await card(other).press("ArrowLeft");
  await expect(other.getByRole("heading", { name: "Taken out." })).toBeFocused();
  // The tie went out with the job. Its card here cannot be judged any more.
  await card(page).press("ArrowRight");
  await expect(page.locator(".jg-under")).toContainText("That line can no longer be judged, so its card is gone. Nothing was changed.");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(page.getByText("Brazing was used as Frame builder")).toHaveCount(0);
  await wellMade(page);
  // Undone over there, and both answer at once: each answer counts, and both windows say what is on file.
  await other.locator(".jg-box").getByRole("button", { name: "Undo" }).click();
  await expect(claim(other)).toHaveText("Frame builder at Bramblewick Cycles");
  await page.reload();
  await expect(card(page)).toBeVisible();
  await bring(page, "Brazing level 2");
  await Promise.all([card(other).press("ArrowRight"), card(page).press("ArrowRight")]);
  for (const one of [other, page]) await expect(one.locator(".jg-under")).toContainText("Right. It counts as your yes from now on.");
  expect(await onFile(page, "Brazing level 2")).toBe(true);
  expect(await onFile(page, "Frame builder")).toBe(true);
});

test("after a poor hand from wide: careful is named, and another hand waits for the press", async ({ page, serve }) => {
  await openWindow(page, await serve("auto-judge-more"));
  await openJudge(page);
  for (let i = 1; i <= 20; i += 1) {
    await expect(page.locator("#jg-pos")).toContainText(`${i} of 20`);
    await page.getByRole("button", { name: i % 4 ? "Right" : "Not sure", exact: true }).click();
  }
  await expect(page.getByRole("heading", { name: "15 of 15 right" })).toBeFocused();
  await expect(page.locator(".jg-tally")).toContainText("At careful, two sources must agree.");
  await expect(card(page)).toHaveCount(0);
  await everywhere(page);
  await page.getByRole("button", { name: "Another hand" }).click();
  await expect(card(page)).toBeFocused();
  await expect(page.locator("#jg-pos")).toContainText("1 of ");
});
