// The way back after an update (rt-44), in the built window: the whole way with keys only, and every
// state of the drawing (.pHive/design/career-hold/) at each size, light and dark. All of it is made up.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

const OPEN = "Go back to how it was before the update";
const TITLE = "Your twin is as it was before the update";
const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent);
const moving = (page: Page) => page.evaluate(() => document.getAnimations().map((a) => (a as CSSAnimation).animationName ?? "transition").filter((name) => name !== "transition"));

/** What an owner would trip over: sideways scrolling, a small target, something faint or unnamed, a focus under the phone's bar. */
async function fine(page: Page, what: string, within: string): Promise<void> {
  await still(page);
  // Only this part is measured: with text at 200 % on a phone, "Restore from a backup file" further down is too wide today.
  expect(await page.locator(`${within}, ${within} *`).evaluateAll((all) => all.filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.textContent)), `${what}: sideways`).toEqual([]);
  const small = await page.locator(`${within} button`).evaluateAll((all) => all.filter((b) => b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44).map((b) => b.textContent));
  expect(small, `${what}: small targets`).toEqual([]);
  const cut = await page.locator(`${within} :is(p, li, h1, h2, h3, button)`).evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  expect(cut, `${what}: cut words`).toEqual([]);
  expect((await new AxeBuilder({ page }).include(within).analyze()).violations, `${what}: axe`).toEqual([]);
  const covered = await page.evaluate(() => {
    const e = document.activeElement;
    if (!e || e === document.body) return null;
    const box = e.getBoundingClientRect(), bar = document.querySelector(".bar")?.getBoundingClientRect().top ?? innerHeight;
    return box.top >= -1 && box.bottom <= bar + 1 ? null : `${e.textContent}: ${box.top} to ${box.bottom}, bar at ${bar}`;
  });
  expect(covered, `${what}: focus out of sight`).toBeNull();
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

for (const motion of ["no-preference", "reduce"] as const) {
  test(`going back and updating again, with keys only, motion ${motion}`, async ({ page, serve }) => {
    // This twin is really written and flushed to disk, which takes long on a busy computer.
    test.setTimeout(90_000);
    const slow = { timeout: 20_000 };
    await page.emulateMedia({ reducedMotion: motion });
    const served = await serve("updated");
    await openWindow(page, served);
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: /^Your records/ }).click();
    await page.getByRole("button", { name: OPEN }).focus();
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __seen?: string[] }).__seen = seen;
      document.addEventListener("animationstart", (e) => seen.push(e.animationName));
    });
    await page.keyboard.press("Enter");
    await expect.poll(() => focused(page), slow).toBe("What you would lose");
    await expect.poll(() => page.evaluate(() => (window as unknown as { __seen?: string[] }).__seen ?? []), slow).toContain("mo-appear");
    const started = await page.evaluate(() => (window as unknown as { __seen?: string[] }).__seen ?? []);
    expect(started.every((name) => name === "mo-appear")).toBe(true);
    expect(await page.locator(".way .mo-appear").first().evaluate((e) => getComputedStyle(e).animationDuration)).toBe(motion === "reduce" ? "0.12s" : "0.16s");
    const list = page.getByRole("list", { name: "What you would lose" });
    await expect(list).toContainText("1 paper you added");
    await expect(list).toContainText("1 held paper");
    await page.keyboard.press("Tab");
    expect(await focused(page)).toBe("Go back");
    const place = () => page.getByRole("button", { name: "Go back", exact: true }).evaluate((b) => b.getBoundingClientRect().top + scrollY);
    const stood = await place();
    await page.keyboard.press("Enter");
    expect(await focused(page)).toBe("Cancel");
    expect(await place()).toBe(stood);
    await page.keyboard.press("Escape");
    expect(await focused(page)).toBe("Go back");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    expect(await focused(page)).toBe("Go back to before the update");
    await page.keyboard.press("Enter");

    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeFocused(slow);
    await expect(page.getByRole("button")).toHaveText(["Update again"]);
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await expect(page).toHaveTitle(TITLE);
    expect(await moving(page)).toEqual([]);
    // Every address is the same page, also when it is opened anew.
    for (const at of ["#/record", "#/timeline", "#/"]) {
      await page.goto(`${served.url}${at}`);
      await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(TITLE, slow);
      await expect(page.getByText(/^Install version \d+\.\d+\.\d+\.$/)).toBeVisible();
    }
    await page.keyboard.press("Tab");
    expect(await focused(page)).toBe("Update again");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("navigation", { name: "Sosia" })).toBeVisible(slow);
    await expect(page).toHaveTitle("Sosia");
    await expect(page.locator("#main h1")).toBeFocused();
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: /^Your records/ }).click();
    await expect(page.getByRole("button", { name: OPEN })).toBeVisible();
  });
}

const LOST = { yeses: 54, automatic: 31, ties: 14, noes: 6, added: 9, recordings: 2, heldRecordings: 1, holds: 3 };
const FEW = { yeses: 1, automatic: 0, ties: 0, noes: 0, added: 2, recordings: 0, heldRecordings: 0, holds: 1 };
const report = (lost: object) => ({ to: 8, snapshot: "twin.db.before-format-8-2027-01-04T12-00-00Z", installVersion: "0.13.0", lost });
const error = (code: string, message = "Made up.") => ({ error: { code, message } });
type Answer = { status?: number; json: unknown } | "never";
const GONE: Answer = { json: { goneBack: { format: 8, at: "2027-01-05T12:00:00Z", installVersion: "0.13.0" }, report: null, version: "0.14.0" } };
const NOTHING: Answer = { json: { goneBack: null, report: null, version: "0.14.0" } };
const press = (name: string) => (page: Page) => page.getByRole("button", { name, exact: true }).click();
const open = async (page: Page) => {
  await press(OPEN)(page);
  await page.getByRole("heading", { name: "What you would lose" }).waitFor();
};

/** Each state of the drawing's two tables: what the server says, what is pressed, and the words that show it is there. */
const IN_SETTINGS: Array<{ name: string; get?: Answer[]; post?: Answer; lost?: object; press?: Array<(page: Page) => Promise<void>>; says: string | RegExp }> = [
  { name: "offer", says: "Sosia first shows you what you would lose." },
  { name: "report", press: [open], says: "Lost too, but not counted: anything else you changed." },
  { name: "few", lost: FEW, press: [open], says: "No recordings you held" },
  { name: "asked", press: [open, press("Go back")], says: "Once it has begun it cannot be stopped." },
  { name: "running", post: "never", press: [open, press("Go back"), press("Go back to before the update")], says: "Going back. This cannot be stopped now. Keep Sosia open." },
  { name: "failed", post: { status: 409, json: error("no_room", "There is not enough free space for a second copy of your twin.") }, press: [open, press("Go back"), press("Go back to before the update")], says: "Your twin is as it is now, and nothing was changed." },
  { name: "counting", get: ["never"], press: [press(OPEN)], says: "Counting what you would lose. Nothing is changed." },
  { name: "not-counted", get: [{ status: 500, json: error("internal") }], press: [press(OPEN)], says: "so it does not offer to go back. Nothing was changed." },
  { name: "none", get: [NOTHING, NOTHING], says: "No twin from before an update is kept here." },
  { name: "device", get: [{ status: 403, json: error("forbidden") }], says: "is done at the computer Sosia runs on." },
  { name: "mirror", get: [{ status: 409, json: error("mirror") }], says: "so there is nothing to go back to here." },
];
const ONE_PAGE: Array<{ name: string; get?: Answer; post?: Answer; again?: boolean; says: string }> = [
  { name: "done", says: "Install version 0.13.0." },
  { name: "again", post: "never", again: true, says: "Updating your twin. Keep Sosia open." },
  { name: "again-failed", post: { status: 409, json: error("not_upgraded") }, again: true, says: "It is as it was before the update, and nothing was changed." },
  { name: "done-device", get: { status: 403, json: error("forbidden") }, says: "What to do now stands on the computer Sosia runs on." },
];

const SIZES = [
  ...[1440, 390].flatMap((width) => (["light", "dark"] as const).map((scheme) => ({ width, scheme, text: 100 }))),
  { width: 320, scheme: "light" as const, text: 100 },
  { width: 1100, scheme: "dark" as const, text: 100 },
  { width: 1440, scheme: "light" as const, text: 200 },
  { width: 390, scheme: "light" as const, text: 200 },
];
for (const { width, scheme, text } of SIZES) {
  test(`every state, ${width} ${scheme}, text ${text} %`, async ({ page, serve }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const large = async () => { if (text !== 100) await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}%`; }, text); };
    let gets: Answer[] = [], get: Answer = NOTHING, post: Answer = "never", gone = false;
    const say = (route: Parameters<Parameters<Page["route"]>[1]>[0], answer: Answer) => (answer === "never" ? undefined : route.fulfill({ status: answer.status ?? 200, json: answer.json }));
    await page.route("**/api/upgrade/*", (route) => say(route, route.request().method() === "POST" ? post : (gets.shift() ?? get)));
    await page.route("**/api/status", (route) => (gone ? route.fulfill({ status: 409, json: error("gone_back") }) : route.continue()));
    await openWindow(page, await serve("demo"));
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: /^Your records/ }).click();
    // Opened wide, where Settings stands in the menu. Only an opened window shows this part. A reload before that would throw the one-time code away.
    await page.getByRole("heading", { name: "Before the last update" }).waitFor();
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    for (const state of IN_SETTINGS) {
      get = { json: { goneBack: null, report: report(state.lost ?? LOST), version: "0.14.0" } };
      // What is pressed asks a second time: the first answer is the offer, but for the states that have none.
      gets = state.get ? (state.press ? [get, ...state.get] : [...state.get]) : [];
      post = state.post ?? "never";
      await page.reload();
      await large();
      await page.getByRole("heading", { name: "Before the last update" }).waitFor();
      // The parts above are read too, and would push this one down after the press.
      await page.waitForLoadState("networkidle");
      for (const step of state.press ?? []) await step(page);
      await expect(page.locator(".way")).toContainText(state.says);
      if (!state.press) await page.locator(".way").scrollIntoViewIfNeeded();
      await fine(page, state.name, ".way");
      await shot(page, `back-${state.name}-${width}-${scheme}${text === 100 ? "" : `-${text}`}`);
    }
    gone = true;
    for (const state of ONE_PAGE) {
      get = state.get ?? GONE;
      gets = [];
      post = state.post ?? "never";
      await page.reload();
      await large();
      if (state.again) await press("Update again")(page);
      await expect(page.locator(".gone-back")).toContainText(state.says);
      await fine(page, state.name, ".gone-back");
      await shot(page, `back-${state.name}-${width}-${scheme}${text === 100 ? "" : `-${text}`}`);
    }
  });
}
