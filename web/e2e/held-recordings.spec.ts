// What is held, said and decided in the window: recordings another program wrote, the counts, a copy of another twin,
// and "Are these one?". Made-up twins only. SOSIA_PICTURES names a folder to leave pictures in.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

const SIZES = [{ width: 1440, height: 900 }, { width: 390, height: 844 }], LOOKS = ["light", "dark"] as const;

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((to) => (location.hash = to), hash);
}
/** The recordings that wait, by why: read through the window's own API. */
const held = (page: Page): Promise<Record<string, string>> =>
  page.evaluate(async () => {
    const res = await fetch("/api/recordings?limit=100", { headers: { authorization: `Bearer ${sessionStorage.getItem("sosia-key")}` } });
    return Object.fromEntries(((await res.json()).items as Array<{ link: string; source: string; held: string | null }>).filter((row) => row.held && row.source === "zoom").map((row) => [row.held!, `#/recording/${row.link.split("/")[1]}`]));
  });
/** Every size and look: no sideways scroll, nothing axe finds, and a picture when asked for. */
async function look(page: Page, name: string): Promise<void> {
  for (const size of SIZES) for (const colorScheme of LOOKS) {
    await page.setViewportSize(size);
    await page.emulateMedia({ colorScheme });
    await still(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} ${size.width}`).toBeLessThanOrEqual(0);
    expect((await new AxeBuilder({ page }).analyze()).violations.map((one) => `${one.id}: ${one.nodes.map((node) => node.target).join(" ")}`), `${name} ${size.width} ${colorScheme}`).toEqual([]);
    if (process.env.SOSIA_PICTURES) await page.screenshot({ path: `${process.env.SOSIA_PICTURES}/${name}-${size.width}-${colorScheme}.png`, fullPage: true });
  }
  await page.setViewportSize(SIZES[0]!);
}
async function opened(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
}

test("a recording another program wrote is decided on its own page, by keys alone", async ({ page, serve }) => {
  test.setTimeout(90_000);
  await openWindow(page, await serve("held-recordings"));
  await opened(page);
  await expect(page.getByText("3 facts are not shown, because what they are known from is held.")).toBeVisible();
  await look(page, "home");
  const at = await held(page);
  await go(page, "#/record?view=held");
  await expect(page.getByText("3 facts are not shown because of what is held.")).toBeVisible();
  await expect(page.getByRole("link", { name: /may be private.*2 facts are not shown while this is held/ })).toBeVisible();
  await look(page, "record-held");
  await go(page, "#/add");
  await expect(page.locator(".held-rows")).toContainText("1 fact is not shown while this is held.");
  await go(page, at["may be private"]!);
  await expect(page.getByText("2 facts are not shown while this is held.")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("lug filing");
  await look(page, "private");
  for (const button of await page.locator(".recording button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.getByRole("button", { name: "Show it to me" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "It is not private" })).toBeFocused();
  await page.keyboard.press("Enter");
  const said = page.getByRole("status").filter({ hasText: "It is not held as private" });
  await expect(said).toBeFocused();
  await look(page, "not-private");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Show it to me" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("I did the lug filing on the tandem.")).toBeVisible();
  await look(page, "voice-shown");
  await page.getByRole("button", { name: "Speaker 1: that is me" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Workshop call" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Speaker 1 is you" })).toBeFocused();
  await look(page, "named");
  await page.getByRole("button", { name: "Hold it", exact: true }).click();
  await expect(page.getByText("2 facts are not shown while this is held.")).toBeVisible();
  await page.getByRole("button", { name: "Let it go" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Workshop call" })).toBeVisible();
  await go(page, at["owner's voice not named"]!);
  await expect(page.getByText(/This hides no fact/)).toBeVisible();
  await expect(page.getByText(/not shown while/)).toHaveCount(0);
  await look(page, "voice");
});

test("a fact that is not held does not open as held, and on a phone its page comes into view", async ({ page, serve }) => {
  test.setTimeout(90_000);
  await openWindow(page, await serve("held-recordings"));
  await opened(page);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await go(page, "#/record?view=technologies");
    await page.getByRole("button", { name: /^Fork rakes/ }).first().click();
    const title = page.getByRole("heading", { name: "Fork rakes", exact: true });
    await expect(title).toBeInViewport();
    await expect(title).toBeFocused();
    await expect(page.locator("main")).not.toContainText(/A held piece|kept out until you decide/i);
    await expect(page.locator("main")).toContainText(/waits for your yes/i);
    await look(page, `not-held-${size.width}`);
    await go(page, "#/home");
  }
});

test("a copy says where a held recording can be changed, and has no button that does nothing", async ({ page, serve }) => {
  await openWindow(page, await serve("held-recordings-mirror"));
  await opened(page);
  const at = await held(page);
  await go(page, at["may be private"]!);
  await expect(page.getByText("2 facts are not shown while this is held.")).toBeVisible();
  await expect(page.getByText(/this cannot be decided here/)).toBeVisible();
  await expect(page.locator(".recording button")).toHaveText(["Show it to me"]);
  await look(page, "copy");
});

test("are these one: yours beside the other's, no second card of the name, and only two after a no and a yes", async ({ page, serve }) => {
  await openWindow(page, await serve("same-name"));
  await opened(page);
  await go(page, "#/waiting");
  const asks = page.getByRole("list", { name: "Are these one?" });
  await expect(asks.getByRole("listitem").filter({ hasText: "advanced is yours, the other says expert" }).first()).toBeVisible();
  await expect(asks.getByRole("button", { name: "Yes, one, Rim drilling" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Lug filing", exact: true })).toHaveCount(0);
  await look(page, "same-name");
  await asks.getByRole("button", { name: "No, two, Lug filing" }).click();
  await expect(page.getByRole("heading", { name: "Lug filing", exact: true })).toBeVisible();
});
