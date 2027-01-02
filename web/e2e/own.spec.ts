// The own button (rt-87) in the built window: every state at every size, light and dark, and the whole way there and back
// on a made-up GigRadar. Where the pictures go: SHOTS=<folder>.
import fs from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import type { OwnAnswer, OwnView } from "../src/api/own.ts";
import { OWN_REFUSALS, OWN_WORDS as W, SWITCHED_OFF } from "../src/parts/states.ts";
import { openWindow, still, test } from "./fixture.ts";

const COPY: OwnView = { mode: "mirror", switchedAt: null, wayBackUntil: null, wayBack: false, here: true };
const OWN: OwnView = { mode: "own", switchedAt: "2027-01-03T12:00:00.000Z", wayBackUntil: "2027-01-17T12:00:00.000Z", wayBack: true, here: true };
const LONG = `Links do not open: ${Array.from({ length: 30 }, (_, i) => `sosia:recording/${i + 100}#turn=${i}`).join(", ")}`;
const STATES: ReadonlyArray<[string, OwnAnswer, string]> = [
  ["before", COPY, W.copyNow],
  ["running", { running: { what: "own", done: ["backup", "import"] } }, W.checking],
  ["elsewhere", { running: { what: "elsewhere", done: [] } }, W.elsewhere],
  ["stopped", { ...COPY, refused: { code: "no_sign", message: "", what: "own" } }, OWN_REFUSALS.no_sign.what],
  ["stopped-long", { ...COPY, refused: { code: "links", message: LONG, what: "own" } }, OWN_REFUSALS.links.what],
  ["cut-off", { ...COPY, refused: { code: "cut_off", message: "", what: "own" } }, OWN_REFUSALS.cut_off.what],
  ["not-a-file", { ...COPY, refused: { code: "not_file", message: "", what: "own" } }, OWN_REFUSALS.not_file.what],
  ["after", OWN, W.since("3 January 2027")],
  ["closed", { ...OWN, wayBack: false }, W.closed("17 January 2027")],
  ["paired-copy", { ...COPY, here: false }, W.bannerPaired],
  ["paired-own", { ...OWN, here: false }, W.bannerPaired],
];
const go = (page: Page, hash: string) => page.evaluate((to) => void (location.hash = to), hash);
const own = (page: Page) => page.locator(".own");
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};
async function fine(page: Page, what: string): Promise<void> {
  await still(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${what}: sideways`).toBeLessThanOrEqual(0);
  const cut = await page.locator(":is(.own, .set-notes) :is(p, li, h2, h3, button, label, span, small, b)").evaluateAll((all) => all.filter((e) => getComputedStyle(e).display !== "inline" && !e.closest(".visually-hidden") && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  expect(cut, `${what}: cut words`).toEqual([]);
  const small = await page.locator(".own :is(button, .tick, input:not([type=checkbox]))").evaluateAll((all) => all.filter((b) => b.getBoundingClientRect().height < 44).map((b) => b.textContent));
  expect(small, `${what}: small targets`).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), `${what}: axe`).toEqual([]);
}

const SIZES = [
  ...[1440, 390].flatMap((width) => (["light", "dark"] as const).map((scheme) => ({ width, scheme, text: 100 }))),
  { width: 320, scheme: "light" as const, text: 100 },
  { width: 1100, scheme: "dark" as const, text: 100 },
  { width: 1440, scheme: "light" as const, text: 200 },
  { width: 390, scheme: "light" as const, text: 200 },
];
for (const { width, scheme, text } of SIZES) {
  test(`every state, ${width} ${scheme}, text ${text} %`, async ({ page, serve }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    let answer: OwnAnswer = COPY;
    await page.route("**/api/own", (route) => route.fulfill({ json: answer }));
    // One owner of the records: the window's own look at the twin says the same as the button's part.
    let holder: OwnView["mode"] = COPY.mode;
    await page.route("**/api/status", async (route) => {
      const real = await route.fetch();
      const body = (await real.json()) as { twin: { mode: string } | null };
      if ("mode" in answer) holder = answer.mode;
      if (body.twin) body.twin.mode = holder;
      await route.fulfill({ response: real, json: body });
    });
    await page.route("**/api/own/back", (route) => route.fulfill({ json: { writtenSince: [{ kind: "fact", n: 5, names: ["Glazing", "Soldering", "Kiln building"] }, { kind: "document", n: 1, names: ["Raku notes"] }, { kind: "removed", n: 1, names: [] }] } }));
    await openWindow(page, await serve("mirror"));
    await page.getByRole("list", { name: "In your twin" }).waitFor();
    if (text !== 100) await page.evaluate((size) => void (document.documentElement.style.fontSize = `${size}%`), text);
    for (const [name, now, says] of STATES) {
      answer = now;
      await go(page, "#/");
      await page.getByRole("list", { name: "In your twin" }).waitFor();
      await go(page, "#/settings#own-records");
      await expect(page.getByText(says).first(), name).toBeVisible();
      await expect(page.locator("#own-records"), name).toBeFocused();
      await fine(page, name);
      await shot(page, `own-${name}-${width}-${scheme}-${text}`);
      if (name !== "after") continue;
      await own(page).getByRole("button", { name: W.goBack }).click();
      await expect(own(page).getByRole("button", { name: W.keep })).toBeFocused();
      await fine(page, "asked");
      await shot(page, `own-asked-${width}-${scheme}-${text}`);
    }
    // The window goes on looking at the twin: nothing may ask the server any more once it is closed.
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
}

test("there and back on a made-up GigRadar, with keys only, and every screen follows without a reload", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const served = await serve("own");
  const made = served.gigradar!;
  const was = fs.readFileSync(made.source).toString("base64");
  await openWindow(page, served);
  await page.evaluate(() => void ((window as unknown as { kept: boolean }).kept = true));
  // Home says it is a copy and leads to the button.
  await page.locator(".state", { hasText: "GigRadar owns this" }).getByRole("link", { name: W.go }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#own-records")).toBeFocused();
  // It comes first in Your records, as drawn: before what is taken in automatically.
  await expect(page.locator("#automatic-h")).toBeVisible();
  expect(await page.locator("#main h2").first().getAttribute("id")).toBe("own-records");
  const button = own(page).getByRole("button", { name: W.go });
  await expect(button).toBeDisabled();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel(W.file)).toBeFocused();
  await page.keyboard.type(made.source);
  await page.keyboard.press("Tab");
  await page.keyboard.type(made.gigradar);
  await page.keyboard.press("Tab");
  await expect(page.getByLabel(W.never)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(own(page).getByText(W.checking)).toBeFocused();
  await expect(page.locator("#own-records")).toHaveText(W.ownTitle, { timeout: 20_000 });
  await expect(page.locator("#own-records")).toBeFocused();
  await expect(own(page).getByText(W.linksWhole)).toBeVisible();
  await expect(page.getByText(W.bannerCopy)).toHaveCount(0);
  expect(fs.readFileSync(made.source).toString("base64")).toBe(was);
  for (const hash of ["#/", "#/waiting"]) {
    await go(page, hash);
    await expect(page.getByText("GigRadar owns this")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Yes/ }).first()).toBeVisible();
  }
  await go(page, "#/settings#own-records");
  await expect(page.locator("#own-records")).toBeFocused();
  await page.keyboard.press("Tab"); // Waiting
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(own(page).getByRole("button", { name: W.keep })).toBeFocused();
  await expect(own(page).getByText(W.nothingLost)).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#own-records")).toHaveText(W.copyTitle, { timeout: 20_000 });
  await expect(page.locator("#own-records")).toBeFocused();
  await expect(page.getByText(W.bannerCopy)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
});

/** What a page says when the twin is a copy, and what only a twin of its own has. */
const PAGES = [
  { hash: "#/", copy: (page: Page) => page.getByText("GigRadar owns this"), own: (page: Page) => page.getByRole("button", { name: /^Yes/ }).first() },
  { hash: "#/waiting", copy: (page: Page) => page.getByText("GigRadar owns this"), own: (page: Page) => page.getByRole("button", { name: /^Yes/ }).first() },
  { hash: "#/record", copy: (page: Page) => page.getByRole("note", { name: "Copy of GigRadar" }), own: (page: Page) => page.getByRole("group", { name: "Show" }) },
  { hash: "#/settings#light-and-dark", copy: (page: Page) => page.getByText(W.bannerCopy), own: (page: Page) => page.locator("#light-and-dark") },
];
for (const { hash, copy, own: itsOwn } of PAGES) {
  test(`left for ${hash} while it runs: the page follows there and back, without a reload`, async ({ page, serve }) => {
    const served = await serve("own");
    const made = served.gigradar!;
    await openWindow(page, served);
    await page.getByRole("list", { name: "In your twin" }).waitFor();
    await page.evaluate(() => void ((window as unknown as { kept: boolean }).kept = true));
    await go(page, "#/settings#own-records");
    await page.getByLabel(W.file).fill(made.source);
    await page.getByLabel(W.folder).fill(made.gigradar);
    await own(page).getByRole("button", { name: W.go }).click();
    await expect(own(page).getByText(W.checking)).toBeVisible();
    await go(page, hash);
    await expect(own(page)).toHaveCount(0);
    const mode = () => page.evaluate(async () => ((await (await fetch("/api/status", { headers: { authorization: `Bearer ${sessionStorage.getItem("sosia-key")}` } })).json()) as { twin: { mode: string } | null }).twin?.mode);
    await expect.poll(mode, { timeout: 20_000 }).toBe("own");
    await expect(copy(page)).toHaveCount(0, { timeout: 10_000 });
    await expect(itsOwn(page)).toBeVisible();

    await go(page, "#/settings#own-records");
    await own(page).getByRole("button", { name: W.goBack }).click();
    await expect(own(page).getByRole("button", { name: W.keep })).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await go(page, hash);
    await expect(own(page)).toHaveCount(0);
    await expect.poll(mode, { timeout: 20_000 }).toBe("mirror");
    await expect(copy(page).first()).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
  });
}

test("two windows and a double press: one switch, and the other window follows it", async ({ page, context, serve }) => {
  const served = await serve("own");
  const made = served.gigradar!;
  await openWindow(page, served);
  await page.getByRole("list", { name: "In your twin" }).waitFor();
  const key = await page.evaluate(() => sessionStorage.getItem("sosia-key"));
  const other = await context.newPage();
  await other.addInitScript((value) => sessionStorage.setItem("sosia-key", value!), key);
  await other.goto(new URL("/#/settings#own-records", served.url).href);
  await expect(other.getByLabel(W.file)).toBeVisible();
  await other.getByLabel(W.file).fill(made.source);
  await other.getByLabel(W.folder).fill(made.gigradar);
  await go(page, "#/settings#own-records");
  await page.getByLabel(W.file).fill(made.source);
  await page.getByLabel(W.folder).fill(made.gigradar);
  await own(page).getByRole("button", { name: W.go }).dblclick();
  await expect(own(page).getByText(W.noStop)).toBeVisible();
  await own(other).getByRole("button", { name: W.go }).click();
  await expect(other.locator("#own-records")).toHaveText(W.ownTitle, { timeout: 20_000 });
  await expect(page.locator("#own-records")).toHaveText(W.ownTitle, { timeout: 20_000 });
  expect(fs.readdirSync(`${made.home}/backups`).filter((name) => name.startsWith("before-own-"))).toHaveLength(1);
});

test("what is typed in other windows stays when the records change hands, go back, and after a refused try", async ({ page, context, serve }) => {
  test.slow();
  const served = await serve("own");
  const made = served.gigradar!;
  await openWindow(page, served);
  await page.getByRole("list", { name: "In your twin" }).waitFor();
  const key = await page.evaluate(() => sessionStorage.getItem("sosia-key"));
  const beside = async (hash: string): Promise<Page> => {
    const other = await context.newPage();
    await other.addInitScript((value) => sessionStorage.setItem("sosia-key", value!), key);
    // The made-up twin has no open question: one is given, the rest is the real server.
    await other.route("**/api/career-cards/questions*", (route) => route.fulfill({ json: { total: 1, said: [], questions: [{ question: "q1", print: "p1", kind: "dates", ends: "start", choices: [{ choice: "a", label: "2014", sources: [] }, { choice: "b", label: "2015", sources: [] }], about: { link: "sosia:fact/1", name: "Larkspur Maps", at: null } }] } }));
    await other.goto(new URL(`/${hash}`, served.url).href);
    return other;
  };
  /** Types, and marks the field itself: a field made anew with the same words is not the same field. */
  const type = async (field: Locator, words: string) => {
    await field.fill(words);
    await field.evaluate((e) => void ((e as HTMLElement & { kept?: boolean }).kept = true));
  };
  const stands = async (field: Locator, words: string, what: string) => {
    await expect(field, what).toHaveValue(words);
    await expect(field, what).toBeFocused();
    expect(await field.evaluate((e) => (e as HTMLElement & { kept?: boolean }).kept), `${what}: the same field`).toBe(true);
  };
  const status = (at: Page) => at.evaluate(async () => ((await (await fetch("/api/status", { headers: { authorization: `Bearer ${sessionStorage.getItem("sosia-key")}` } })).json()) as { twin: { mode: string } | null }).twin?.mode);
  /** The other windows look every few seconds: each has looked again since. */
  const looked = (pages: Page[]) => Promise.all(pages.map(async (one) => { for (let i = 0; i < 2; i += 1) await one.waitForResponse((r) => new URL(r.url()).pathname === "/api/status" && r.ok(), { timeout: 15_000 }); }));

  await go(page, "#/settings#own-records");
  const sides = await beside("#/sides"), add = await beside("#/add"), certificates = await beside("#/record?view=certificates");
  const name = sides.getByLabel("Name", { exact: true });
  await type(name, "Pottery");
  await add.getByRole("button", { name: /^Paste text/ }).click();
  const text = add.locator("form textarea");
  await type(text, "Glazed three bowls.");
  await certificates.getByRole("button", { name: "Type one in" }).click();
  const typedName = certificates.getByRole("textbox", { name: /^Name/ });
  await type(typedName, "Kiln safety");
  const addIt = add.getByRole("button", { name: "Add it" });
  await expect(addIt).toBeDisabled();

  // Refused: nothing moves in any window.
  await page.getByLabel(W.file).fill(made.source);
  await page.getByLabel(W.folder).fill(made.home);
  await own(page).getByRole("button", { name: W.go }).click();
  await expect(own(page).locator('[data-own="refused"]')).toBeVisible({ timeout: 20_000 });
  await looked([sides, add, certificates]);
  await stands(name, "Pottery", "Your sides, refused");
  await stands(text, "Glazed three bowls.", "Add, refused");
  await stands(typedName, "Kiln safety", "Certificate, refused");
  await expect(addIt).toBeDisabled();

  await page.getByLabel(W.folder).fill(made.gigradar);
  await own(page).getByRole("button", { name: W.again }).click();
  await expect(page.locator("#own-records")).toHaveText(W.ownTitle, { timeout: 20_000 });
  await expect(addIt).toBeEnabled({ timeout: 15_000 });
  await looked([sides, certificates]);
  await stands(typedName, "Kiln safety", "Certificate, own");
  await expect(certificates.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  await stands(name, "Pottery", "Your sides, own");
  await stands(text, "Glazed three bowls.", "Add, own");

  const home = await beside("#/");
  await home.getByRole("button", { name: /^Something else/ }).click();
  const year = home.getByLabel(/dates/i);
  await type(year, "2013");
  const save = home.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeEnabled();

  await own(page).getByRole("button", { name: W.goBack }).click();
  await own(page).getByRole("button", { name: W.keep }).press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#own-records")).toHaveText(W.copyTitle, { timeout: 20_000 });
  expect(await status(page)).toBe("mirror");
  await expect(save).toBeDisabled({ timeout: 15_000 });
  await expect(home.getByText(SWITCHED_OFF)).toBeVisible();
  await expect(addIt).toBeDisabled({ timeout: 15_000 });
  await looked([sides, certificates]);
  await stands(typedName, "Kiln safety", "Certificate, back");
  await expect(certificates.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await stands(name, "Pottery", "Your sides, back");
  await stands(text, "Glazed three bowls.", "Add, back");
  await stands(year, "2013", "Home, back");
  for (const [what, one] of [["home", home], ["add", add]] as const) {
    for (const [width, scheme] of [[1440, "light"], [1440, "dark"], [390, "light"], [390, "dark"], [320, "light"]] as const) {
      await one.setViewportSize({ width, height: 900 });
      await one.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await fine(one, `${what} switched off, ${width} ${scheme}`);
      await shot(one, `off-${what}-${width}-${scheme}`);
    }
  }
  await stands(year, "2013", "Home, at every size");
});

test("a damaged copy in the folder: it is named, the rest can be forgotten, and the receipt says what was left", async ({ page, serve }) => {
  const served = await serve("own");
  const made = served.gigradar!, file = "twin.db.after-switch-2026-12-01T10-00-00Z";
  const whole = fs.readFileSync(`${made.home}/twin.db`);
  fs.writeFileSync(`${made.home}/${file}`, whole.subarray(0, 131_072));
  await openWindow(page, served);
  await go(page, "#/record");
  const box = page.getByRole("searchbox", { name: "Search the twin" });
  await box.fill("kiln controller");
  await box.press("Enter");
  await page.getByRole("button", { name: /Kiln project/ }).first().click();
  await page.getByRole("button", { name: "Forget this source" }).click();
  await page.getByRole("button", { name: "Forget it", exact: true }).click();
  const said = page.getByRole("alert").filter({ hasText: file });
  await expect(said).toBeFocused();
  await expect(said.getByRole("button")).toBeInViewport();
  for (const [width, scheme, text] of [[1440, "light", 100], [1440, "dark", 100], [390, "light", 100], [390, "dark", 100], [320, "light", 100], [1440, "light", 200], [390, "light", 200]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.evaluate((size) => void (document.documentElement.style.fontSize = `${size}%`), text);
    await fine(page, `damaged ${width} ${scheme} ${text}`);
    await shot(page, `damaged-${width}-${scheme}-${text}`);
  }
  await said.getByRole("button", { name: "Forget it everywhere else, leave that copy" }).click();
  await expect(page.getByText(`Not forgotten in ${file}`)).toBeVisible();
});

test("refused on a made-up GigRadar that asked before: the twin is byte for byte the same and the choice stays", async ({ page, serve }) => {
  const served = await serve("own-asked");
  const made = served.gigradar!;
  await openWindow(page, served);
  await go(page, "#/settings#own-records");
  const was = fs.readFileSync(`${made.home}/twin.db`).toString("base64");
  await page.getByLabel(W.file).fill(made.source);
  await page.getByLabel(W.never).check();
  await own(page).getByRole("button", { name: W.go }).click();
  await expect(own(page).getByText(OWN_REFUSALS.asked_before.what)).toBeVisible();
  await expect(own(page).locator('[data-own="refused"]')).toBeFocused();
  expect(fs.readFileSync(`${made.home}/twin.db`).toString("base64")).toBe(was);
  await expect(page.getByLabel(W.file)).toHaveValue(made.source);
  await expect(page.getByLabel(W.never)).toBeChecked();
  // The other way: no sign from its folder.
  await page.getByLabel(W.never).uncheck();
  await page.getByLabel(W.folder).fill(made.gigradar);
  await own(page).getByRole("button", { name: W.again }).click();
  await expect(own(page).getByText(OWN_REFUSALS.no_sign.what)).toBeVisible({ timeout: 15_000 });
});

test("no GigRadar here: nothing of the button, and its address lands on the title", async ({ page, serve }) => {
  await openWindow(page, await serve("voice"));
  await go(page, "#/settings#own-records");
  await expect(page.getByRole("heading", { name: "Back up and move" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expect(own(page)).toHaveCount(0);
  await expect(page.locator(".set-notes")).toHaveCount(0);
});

for (const less of [false, true]) {
  test(`the lines ${less ? "fade in 120 ms with less motion" : "fade in"}`, async ({ page, serve }) => {
    await page.emulateMedia({ reducedMotion: less ? "reduce" : "no-preference" });
    await page.route("**/api/own", (route) => route.fulfill({ json: { running: { what: "own", done: ["backup"] } } }));
    await openWindow(page, await serve("mirror"));
    await go(page, "#/settings#own-records");
    const line = own(page).locator(".own-lines li").first();
    await expect(line).toBeVisible();
    const [name, ms] = await line.evaluate((e) => [getComputedStyle(e).animationName, parseFloat(getComputedStyle(e).animationDuration) * 1000] as const);
    expect(name).toBe("mo-appear");
    if (less) expect(ms).toBe(120);
    else expect(ms).toBeGreaterThan(120);
  });
}
