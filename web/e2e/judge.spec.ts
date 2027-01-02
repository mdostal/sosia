// Judging what was taken in automatically (rt-86, .pHive/design/career-forms/): real server, real SQLite, made-up careers only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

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
  for (const name of ["Right", "Wrong", "Not sure"]) await expect(page.getByRole("button", { name, exact: true })).toBeDisabled();
  await card(page).press("ArrowRight");
  await expect(page.locator("#jg-pos")).toContainText(`1 of ${LINES}`);
  await card(page).press("ArrowDown");
  await expect(page.locator("#jg-pos")).toContainText(`2 of ${LINES}`);
  await everywhere(page);
});
