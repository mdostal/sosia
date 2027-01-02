// Settings in five groups (rt-87) in the built window: each group at each size, light and dark, every old address, the
// groups as the first page on a phone, and the whole way with keys only. All of it is made up.
// Where the pictures go: SHOTS=<folder>.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { headingOf, SECTIONS } from "../src/parts/settings-groups.ts";
import { openWindow, still, test } from "./fixture.ts";

const NAMES = ["Who thinks", "You", "Who may see it", "Your records", "This app"];
const IDS = ["who", "you", "see", "records", "app"];
const groups = (page: Page) => page.getByRole("navigation", { name: "Settings" });
const focused = (page: Page) => page.evaluate(() => ({ id: document.activeElement?.id, text: document.activeElement?.textContent, group: (document.activeElement as HTMLElement | null)?.dataset.group }));
const go = (page: Page, hash: string) => page.evaluate((to) => void (location.hash = to), hash);
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

/** What an owner would trip over: sideways scrolling, cut words, a small target, something faint or unnamed. */
async function fine(page: Page, what: string): Promise<void> {
  await still(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${what}: sideways`).toBeLessThanOrEqual(0);
  expect(await page.locator(".settings *").evaluateAll((all) => all.filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.textContent)), `${what}: out of the window`).toEqual([]);
  const cut = await page.locator(".settings :is(p, li, h1, h2, h3, button, a, small, b)").evaluateAll((all) => all.filter((e) => getComputedStyle(e).display !== "inline" && !e.closest(".visually-hidden") && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  expect(cut, `${what}: cut words`).toEqual([]);
  const small = await page.locator(".settings :is(button, .set-groups a, .set-back)").evaluateAll((all) => all.filter((b) => b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44).map((b) => b.textContent));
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
  test(`each group, ${width} ${scheme}, text ${text} %`, async ({ page, serve }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await openWindow(page, await serve("voice"));
    await page.getByRole("list", { name: "In your twin" }).waitFor();
    if (text !== 100) await page.evaluate((size) => void (document.documentElement.style.fontSize = `${size}%`), text);
    await go(page, "#/settings");
    await expect(groups(page).getByRole("link")).toHaveCount(5);
    const phone = width <= 760;
    if (phone) {
      await expect(page.locator(".settings h2")).toHaveCount(0);
      await fine(page, "menu");
      await shot(page, `settings-menu-${width}-${scheme}-${text}`);
    }
    for (const [i, id] of IDS.entries()) {
      await go(page, `#/settings?group=${id}`);
      if (phone) await expect(page.getByRole("heading", { level: 1 })).toHaveText(NAMES[i]!);
      else await expect(groups(page).locator('[aria-current="page"] b')).toHaveText(NAMES[i]!);
      await page.waitForLoadState("networkidle");
      await expect(page.locator(".set-open h2").first()).toBeVisible();
      await fine(page, id);
      await shot(page, `settings-${id}-${width}-${scheme}-${text}`);
    }
  });
}

for (const width of [1440, 390]) {
  test(`every old address opens its group with the focus on its heading, ${width}`, async ({ page, serve }) => {
    await page.setViewportSize({ width, height: 844 });
    // Cards are here, and an update to go back from is made up; a browser has no desktop app and no Tailscale.
    await page.route("**/api/upgrade/back", (route) => route.fulfill({ json: { goneBack: null, report: { to: 8, snapshot: "twin.db.before-format-8-2027-01-04T12-00-00Z", installVersion: "0.13.0", lost: { yeses: 1, automatic: 0, ties: 0, noes: 0, added: 0, recordings: 0, heldRecordings: 0, holds: 0 } }, version: "0.14.0" } }));
    await page.route("**/api/desktop", (route) => route.fulfill({ json: { home: "/made-up/twin", override: false } }));
    await openWindow(page, await serve("voice"));
    await page.getByRole("list", { name: "In your twin" }).waitFor();
    for (const { id, group } of SECTIONS) {
      if (id === "own-records") continue; // only there on a copy, and after one: own.spec.ts
      for (const address of [`#/settings#${id}`, `#/settings?section=${id}`]) {
        await go(page, "#/");
        await page.getByRole("list", { name: "In your twin" }).waitFor();
        await go(page, address);
        const heading = page.locator(`#${headingOf(id)}`);
        await expect(heading, address).toBeFocused();
        await page.waitForLoadState("networkidle");
        await expect(heading, address).toBeFocused();
        await expect(heading, address).toBeInViewport();
        if (width === 390) await expect(page.getByRole("heading", { level: 1 })).toHaveText(NAMES[IDS.indexOf(group)]!);
        else await expect(groups(page).locator('[aria-current="page"]')).toHaveAttribute("data-group", group);
      }
    }
    await go(page, "#/settings#neighbours");
    await expect(page.locator("#neighbours")).toBeFocused();
    await shot(page, `settings-old-address-${width}`);
    // The same when the window is opened on it.
    await page.reload();
    await expect(page.locator("#neighbours")).toBeFocused();
    await expect(page.locator("#neighbours")).toBeInViewport();
  });
}

test("on a phone, with keys only: a group, Back, and Escape", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWindow(page, await serve("demo"));
  await page.getByRole("list", { name: "In your twin" }).waitFor();
  await go(page, "#/settings");
  await groups(page).getByRole("link").first().focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  expect((await focused(page)).group).toBe("records");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Your records" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  expect((await focused(page)).text).toBe("Settings");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await focused(page)).group).toBe("records");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Your records" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await focused(page)).group).toBe("records");
  // The window's own Back goes the same way.
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Your records" })).toBeFocused();
});

test("on a wide window, with keys only: another group opens beside its line, and the next key goes into it", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, await serve("demo"));
  await page.getByRole("list", { name: "In your twin" }).waitFor();
  await go(page, "#/settings");
  await groups(page).getByRole("link").first().focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "Light and dark" })).toBeVisible();
  expect((await focused(page)).group).toBe("app");
  await page.keyboard.press("Tab");
  expect((await focused(page)).text).toMatch(/^System/);
});
