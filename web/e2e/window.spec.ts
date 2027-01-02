// The built window on the real server, against made-up twins only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

async function counts(page: Page) {
  const list = page.getByRole("list", { name: "In your twin" });
  await expect(list).toBeVisible();
  return list;
}

test("home shows the demo twin's counts and what is missing", async ({ page, serve }) => {
  const problems: string[] = [];
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("requestfailed", (request) => problems.push(`failed: ${request.url()}`));
  const served = await serve("demo");
  await openWindow(page, served);
  const list = await counts(page);
  await expect(list).toContainText(/\d+\s*facts/);
  await expect(list).toContainText(/\d+\s*skills/);
  await expect(page.getByRole("list", { name: "What is missing" })).toBeVisible();
  await expect(page).toHaveURL(served.url);
  // Nothing refused by the CSP, nothing broken, nothing from outside.
  expect(problems).toEqual([]);
});

test("headings are in Alegreya and the text in Alegreya Sans, served by the window itself", async ({ page, serve }) => {
  const fonts: string[] = [];
  page.on("response", (response) => response.url().endsWith(".woff2") && fonts.push(`${response.status()} ${new URL(response.url()).origin}`));
  const served = await serve("demo");
  await openWindow(page, served);
  await counts(page);
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((face) => face.status === "loaded").map((face) => `${face.family.replace(/"/g, "")} ${face.weight}`);
  });
  expect(loaded).toContain("Alegreya 700");
  expect(loaded).toContain("Alegreya Sans 400");
  expect(fonts.length).toBeGreaterThan(0);
  expect(new Set(fonts)).toEqual(new Set([`200 ${new URL(served.url).origin}`]));
  // The OFL asks for its text to go with the fonts.
  const licence = await page.request.get(new URL("/assets/OFL.txt", served.url).href);
  expect(licence.status()).toBe(200);
  expect(await licence.text()).toContain("SIL OPEN FONT LICENSE Version 1.1");
});

test("a waiting fact opens its page", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await counts(page);
  const waiting = page.getByRole("list", { name: "Waiting for your yes" }).getByRole("button").first();
  await waiting.click();
  // A fact has one page, the drawn one (finding 2 of the visual check): here it stands over the margin.
  const source = page.getByRole("complementary", { name: "Opened" });
  await expect(source).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(source).toBeHidden();
  await expect(waiting).toBeFocused();
});

for (const [scenario, title, says] of [
  ["empty", "Empty", /knows nothing yet/i],
  ["newer", "Newer format", /newer Sosia wrote this twin/i],
  ["mirror", "GigRadar owns this", /This twin is a copy/i],
] as const) {
  test(`says what happened and what to do: ${title}`, async ({ page, serve }) => {
    await openWindow(page, await serve(scenario));
    const state = page.getByRole("region", { name: title });
    await expect(state).toContainText(says);
    await expect(state.locator(".todo")).not.toBeEmpty();
  });
}

test("a window without its code asks for one and takes the typed code", async ({ page, serve }) => {
  const served = await serve("demo");
  await page.goto(served.url);
  await expect(page.getByRole("region", { name: "Code needed" })).toBeVisible();
  await page.getByLabel("Code from the terminal").fill(served.typed.toLowerCase());
  await page.getByLabel("Code from the terminal").press("Enter");
  await counts(page);
});

test("a code used a second time says so and how to get a new one, not that Sosia is down", async ({ page, serve }) => {
  const served = await serve("demo");
  await openWindow(page, served);
  await counts(page);
  // A fresh private window, with the same code in the address, then the typed code twice.
  const other = await page.context().browser()!.newContext();
  const again = await other.newPage();
  await openWindow(again, served);
  const state = again.getByRole("region", { name: "Code used already" });
  await expect(state).toContainText(/sosia app/);
  await expect(state).not.toContainText(/closed from another place|did not answer/);
  await again.reload();
  await expect(again.getByRole("region", { name: "Code needed" })).toBeVisible();
  const field = again.getByLabel("Code from the terminal");
  await field.fill(served.typed);
  await field.press("Enter");
  await counts(again);
  const third = await other.newPage();
  await third.goto(served.url);
  await third.getByLabel("Code from the terminal").fill(served.typed);
  await third.getByLabel("Code from the terminal").press("Enter");
  const alert = third.getByRole("alert");
  await expect(alert).toContainText(/used already/);
  await expect(alert).not.toContainText(/did not answer/);
  await other.close();
});

test("a key that stopped working ends the session, nothing is lost", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await counts(page);
  await page.evaluate(() => sessionStorage.setItem("sosia-key", "not-the-key"));
  await page.reload();
  await expect(page.getByRole("region", { name: "Session ended" })).toContainText(/Nothing is lost/);
});

test("the keyboard reaches every control in order, with focus showing", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await counts(page);
  // Home's first steps are drawn once the model and the chats were read; wait for those reads.
  await page.waitForLoadState("networkidle");
  const controls = await page.locator("a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex='-1'])").evaluateAll((els) =>
    els.filter((el) => (el as HTMLElement).offsetParent !== null || el.matches(".skip")).map((el) => el.outerHTML),
  );
  const reached: string[] = [];
  for (let i = 0; i < controls.length; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const style = getComputedStyle(el);
      return { html: el.outerHTML, outline: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2 };
    });
    expect(info.outline, `focus shows on ${info.html.slice(0, 80)}`).toBe(true);
    reached.push(info.html);
  }
  expect(reached).toEqual(controls);
});

for (const scheme of ["light", "dark"] as const) {
  test(`axe finds nothing serious on home, ${scheme}`, async ({ page, serve }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openWindow(page, await serve("demo"));
    await counts(page);
    await still(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}

for (const scenario of ["demo", "none", "newer"] as const) {
  test(`one main part and one h1: ${scenario}`, async ({ page, serve }) => {
    await openWindow(page, await serve(scenario));
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("main")).toHaveCount(1);
  });
}

test("390 wide: nothing cut off, controls 44 px high, text 13 px or more", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWindow(page, await serve("demo"));
  await counts(page);
  const report = await page.evaluate(() => {
    const wide = document.documentElement.scrollWidth > window.innerWidth;
    const small: string[] = [];
    const short: string[] = [];
    const cut: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      if (el.offsetParent === null && getComputedStyle(el).position !== "fixed") continue;
      const hasText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (hasText && parseFloat(getComputedStyle(el).fontSize) < 13) small.push(el.outerHTML.slice(0, 60));
      const box = el.getBoundingClientRect();
      if (el.matches("a[href]:not(.skip), button, input") && box.height < 44) short.push(el.outerHTML.slice(0, 60));
      if (box.width > 0 && (box.right > window.innerWidth + 0.5 || box.left < -0.5) && !el.matches(".skip")) cut.push(el.outerHTML.slice(0, 60));
    }
    return { wide, small, short, cut };
  });
  expect(report).toEqual({ wide: false, small: [], short: [], cut: [] });
});

test("record text that looks like HTML stays text", async ({ page, serve }) => {
  await openWindow(page, await serve("html"));
  await counts(page);
  // Anchored: the Yes and No beside it name Brazing too (PANT-4401).
  const item = page.getByRole("button", { name: /^(?!Yes, |No, ).*Brazing/ });
  await expect(item).toContainText('<img src=x onerror="window.__pwned=1">Brazing');
  await item.click();
  const source = page.getByRole("complementary", { name: "Opened" });
  // The quote stands under its number.
  await source.getByRole("region", { name: /^Where it is written/ }).getByRole("button").first().click();
  await expect(source).toContainText("<script>window.__pwned=2</script>");
  await expect(source).toContainText('<b onclick="window.__pwned=3">said</b> in a note');
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  await expect(page.locator("main img[src='x'], main script, main b[onclick]")).toHaveCount(0);
});

test("movement comes from motion.css, and with less motion asked for nothing travels", async ({ page, serve }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openWindow(page, await serve("demo"));
  await counts(page);
  const slide = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--mo-slide").trim());
  expect(await slide()).toBe("0px");
  // The choice kept in this browser wins over the system's, both ways.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => localStorage.setItem("sosia-motion", "reduce"));
  await page.reload();
  await expect(page.getByRole("region", { name: "Session ended" }).or(page.getByRole("region", { name: "Code needed" })).or(page.getByRole("list", { name: "In your twin" }))).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe("reduce");
  expect(await slide()).toBe("0px");
  // Every rule that moves anything sits in one stylesheet, and only motion.css has keyframes.
  const moving = await page.evaluate(() =>
    Array.from(document.styleSheets).flatMap((sheet) =>
      Array.from(sheet.cssRules)
        .filter((r) => r.cssText.includes("@keyframes") || /(^|[\s;{])(animation|transition)(-[a-z]+)?:/.test(r.cssText))
        .map((r) => r.cssText.slice(0, 40)),
    ),
  );
  expect(moving.length).toBeGreaterThan(0);
  expect(moving.every((rule) => /mo-|prefers-reduced-motion|data-motion/.test(rule))).toBe(true);
});

/** Settings, and in it the group of that name; without one it is Who thinks. */
async function openSettings(page: Page, group?: string) {
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  if (group) await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: new RegExp(`^${group} `) }).click();
}

test("settings with nothing set up say what can be used and how to get it", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await counts(page);
  await openSettings(page);
  await expect(page.getByText("No model is chosen yet.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: /Ollama/ })).toContainText("Not running on this computer");
  await page.getByRole("button", { name: /Ollama/ }).click();
  await expect(page.getByRole("group", { name: "Ollama" })).toContainText("ollama pull");
  await expect(page.getByRole("button", { name: /Your own key/ })).toBeVisible();
  await expect(page.getByText(/sign in/i)).toHaveCount(0);
  // Records still work: back home, the counts are there.
  await page.getByRole("link", { name: "Home" }).click();
  await counts(page);
});

for (const scheme of ["light", "dark"] as const) {
  test(`axe finds nothing serious on settings, ${scheme}`, async ({ page, serve }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openWindow(page, await serve("models"));
    await counts(page);
    await openSettings(page);
    await page.getByRole("button", { name: /Your own key/ }).click();
    const form = page.getByRole("form", { name: "Your own key" });
    await form.getByRole("button", { name: "Use a key from Portunus" }).click();
    await expect(form.getByRole("list", { name: "Found in Portunus" }).getByRole("button")).toHaveCount(2);
    await still(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}

test("a key from Portunus is picked by its name, and only the name is kept", async ({ page, serve }) => {
  await openWindow(page, await serve("models"));
  await counts(page);
  await openSettings(page);
  await page.getByRole("button", { name: /Your own key/ }).click();
  const form = page.getByRole("form", { name: "Your own key" });
  await form.getByLabel("Model").fill("made-up-model");
  await form.getByRole("button", { name: "Use a key from Portunus" }).click();
  await form.getByRole("button", { name: /^made-up-anthropic For/ }).click();
  await expect(form).toContainText("Sosia keeps this name only");
  await form.getByRole("button", { name: "Use this model" }).click();
  await expect(page.getByRole("group", { name: "In use" })).toContainText("made-up-model");
  await page.reload();
  await expect(page.getByRole("form", { name: "Your own key" })).toContainText("The key made-up-anthropic from Portunus.");
});

test("a running Ollama's models are offered without a key, and answer once chosen", async ({ page, serve }) => {
  await openWindow(page, await serve("models"));
  await counts(page);
  await openSettings(page);
  const ollama = page.getByRole("button", { name: /Ollama/ });
  await expect(ollama).toContainText("Found, 2 models");
  await ollama.click();
  await expect(ollama).toHaveAttribute("aria-pressed", "true");
  const form = page.getByRole("form", { name: "Ollama" });
  await form.getByLabel("Model").selectOption("made-up-large:8b");
  await expect(form.getByLabel(/key/i)).toHaveCount(0);
  await form.getByRole("button", { name: "Use this model" }).click();
  const inUse = page.getByRole("group", { name: "In use" });
  await expect(inUse).toContainText("made-up-large:8b");
  await inUse.getByRole("button", { name: "Try it" }).click();
  await expect(inUse).toContainText("It answered");
  await expect(ollama.locator(".chip")).toHaveText("In use");
});

// Light and dark (PANT-4406): chosen in Settings, kept in the twin's folder, applied when the window opens again.
test("dark chosen in Settings is there again after the window reloads, and system gives it back to the computer", async ({ page, serve }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openWindow(page, await serve("demo"));
  await counts(page);
  await openSettings(page, "This app");
  const themes = page.getByRole("group", { name: "Light and dark" });
  await themes.getByRole("button", { name: /^Dark/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(themes.getByRole("button", { name: /^Dark/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // The computer says light; the page is drawn on dark paper all the same.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe("rgb(17, 25, 23)");
  await themes.getByRole("button", { name: /^System/ }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  await page.reload();
  await expect(themes.getByRole("button", { name: /^System/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe("rgb(242, 245, 244)");
});

// Sides of one life (so-17): made on the demo twin, kept in choices.db, read back.
async function openSides(page: Page) {
  await openSettings(page, "You");
  await expect(page.getByRole("heading", { level: 2, name: "Your sides" })).toBeVisible();
  await page.getByRole("link", { name: "Change your sides" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your sides" })).toBeVisible();
}

test("a side is added with its tone, a whole source gets it, and settings show it", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await counts(page);
  await openSides(page);
  const add = page.getByRole("button", { name: "Add this side" }).locator("xpath=ancestor::form");
  await add.getByLabel("Name").fill("Work");
  await add.getByLabel("Its tone rules").fill("Short, plain, no jokes");
  await add.getByRole("button", { name: "Add this side" }).click();
  await expect(page.getByText("Short, plain, no jokes", { exact: true })).toBeVisible();
  await expect(page.getByText(/wait for a side|No piece waits/).first()).toBeVisible();
  await page.getByLabel("Side for Recordings").selectOption({ label: "Work" });
  await expect(page.getByLabel("Side for Recordings")).toHaveValue(/\d+/);
  await page.reload();
  await expect(page.getByLabel("Side for Recordings")).toHaveValue(/\d+/);
  await page.getByRole("link", { name: "Back to settings" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Your sides" })).toBeVisible();
  await expect(page.getByText("Short, plain, no jokes", { exact: true })).toBeVisible();
});

test("every side picker has a name of its own, even where pieces share a title", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await counts(page);
  await openSides(page);
  const add = page.getByRole("button", { name: "Add this side" }).locator("xpath=ancestor::form");
  await add.getByLabel("Name").fill("Work");
  await add.getByRole("button", { name: "Add this side" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Waiting for a side" })).toBeVisible();
  const names = await page.getByRole("combobox").evaluateAll((picks) => picks.map((pick) => pick.getAttribute("aria-label")));
  expect(names.length).toBeGreaterThan(1);
  expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([]);
});

for (const scheme of ["light", "dark"] as const) {
  test(`axe finds nothing serious on sides, ${scheme}`, async ({ page, serve }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openWindow(page, await serve("demo"));
    await counts(page);
    await openSides(page);
    for (const name of ["Work", "Pottery"]) {
      const add = page.getByRole("button", { name: "Add this side" }).locator("xpath=ancestor::form");
      await add.getByLabel("Name").fill(name);
      await add.getByRole("button", { name: "Add this side" }).click();
      await expect(page.getByRole("button", { name: `Change ${name}` })).toBeVisible();
    }
    await page.getByLabel("Side for Recordings").selectOption({ label: "Work" });
    await expect(page.getByRole("heading", { level: 2, name: "Whole sources" })).toBeVisible();
    await still(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}

// Who may see each piece (so-03): chosen on the demo twin, kept in choices.db, read back.
async function openSeen(page: Page) {
  await openSettings(page, "Who may see it");
  await page.getByRole("link", { name: "Choose who may see what" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Who may see it" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Whole sources" })).toBeVisible();
}

test("repositories are public as first read, and the owner can close them", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await counts(page);
  await openSeen(page);
  const repos = page.getByLabel("Who may see Repositories");
  await expect(repos).toHaveValue("public");
  await expect(page.getByLabel("Who may see Recordings")).toHaveValue("private");
  await repos.selectOption("private");
  await expect(page.getByRole("button", { name: "As first read" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Who may see Repositories")).toHaveValue("private");
});

for (const scheme of ["light", "dark"] as const) {
  test(`axe finds nothing serious on who may see it, ${scheme}`, async ({ page, serve }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openWindow(page, await serve("demo"));
    await counts(page);
    await openSeen(page);
    await still(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}

// The public copy: what changed since the last one, and what waits for the owner's yes.
for (const scheme of ["light", "dark"] as const) {
  test(`the public copy says what changed and what waits, and axe finds nothing serious, ${scheme}`, async ({ page, serve }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openWindow(page, await serve("demo"));
    await counts(page);
    const to = (hash: string) => page.evaluate((h) => void (location.hash = h), hash);
    await to("#/public");
    await page.getByRole("button", { name: "Yes, write the copy" }).click();
    await expect(page.getByRole("button", { name: "Yes, write a new copy" })).toBeVisible();
    await to("#/seen");
    for (const source of ["Documents", "LinkedIn", "Facts: employers, roles, projects"]) {
      const saved = page.waitForResponse((r) => r.url().includes("/api/seen/sources") && r.request().method() === "PUT");
      await page.getByLabel(`Who may see ${source}`).selectOption("public");
      expect((await saved).ok()).toBe(true);
    }
    await to("#/public");
    await expect(page.getByRole("heading", { level: 3, name: "Would go in", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3, name: "Waiting for your yes" })).toBeVisible();
    await still(page);
    if (process.env.SOSIA_SHOTS) await page.screenshot({ path: `${process.env.SOSIA_SHOTS}/public-${scheme}.png`, fullPage: true });
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}
