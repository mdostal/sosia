// Waiting, the Automatic log, Reading, Public, Add and the menus after the visual check of 2 January 2027:
// one number of what waits, a long card folded, one font, and rows that fit a phone. Made-up twins only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1440, height: 900 };

async function open(page: Page, url: Parameters<typeof openWindow>[1], hash: string): Promise<void> {
  await openWindow(page, url);
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
  await page.evaluate((target) => void (location.hash = target), hash);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

const box = async (what: Locator) => (await what.boundingBox())!;
const tooWide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** No sideways scrolling at the widths and the text size the owner may have. */
async function fits(page: Page): Promise<void> {
  for (const width of [1440, 1100, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await tooWide(page), `at ${width}`).toBeLessThanOrEqual(0);
  }
  await page.evaluate(() => void (document.documentElement.style.fontSize = "200%"));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await tooWide(page), `200 % at ${width}`).toBeLessThanOrEqual(0);
  }
  await page.evaluate(() => void (document.documentElement.style.fontSize = ""));
}

async function plainForAxe(page: Page): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await still(page);
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  }
}

test("what waits is one number: the title, the tab, the side menu and the phone's More, and it falls with a yes", async ({ page, serve }) => {
  await page.setViewportSize(WIDE);
  await open(page, await serve("job-cards-130"), "#/waiting");
  const menu = page.getByRole("navigation", { name: "Sosia" });
  await expect(page.getByRole("heading", { level: 1, name: "130 things wait for your yes" })).toBeVisible();
  await expect(menu.getByRole("link", { name: /Waiting/ })).toContainText("130");
  await expect(page.getByRole("tab", { name: /For you/ }).or(page.getByRole("link", { name: /For you/ })).first()).toContainText("130");

  // Folded: the yes covers the ten lines on the screen and says so.
  await page.keyboard.press("Tab");
  await page.getByRole("button", { name: "Yes to 10 lines" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Saved 10 lines for Bramblewick Cycles." })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1, name: "120 things wait for your yes" })).toBeVisible();
  await expect(menu.getByRole("link", { name: /Waiting/ })).toContainText("120");

  await page.setViewportSize(PHONE);
  await expect(menu.locator("summary")).toContainText("120");
  await page.getByRole("button", { name: "Show the next ones" }).click();
  await expect(page.getByRole("button", { name: "Yes to 10 lines" })).toBeVisible();
});

test("a long card folds and unfolds with the keys, fits every width and passes axe", async ({ page, serve }) => {
  await page.setViewportSize(WIDE);
  await open(page, await serve("job-cards-130"), "#/waiting");
  const all = page.getByRole("button", { name: "Show all 130" });
  await all.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Yes to 130 lines" })).toBeVisible();
  const first = page.getByRole("button", { name: "Show the first 10" });
  await first.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Yes to 10 lines" })).toBeVisible();
  await plainForAxe(page);
  await fits(page);
});

test("the log has one font, its dates written out, and Undo at the end of the line on a phone", async ({ page, serve }) => {
  await page.setViewportSize(PHONE);
  await open(page, await serve("auto-few"), "#/waiting?tab=auto");
  await expect(page.locator(".auto-line").first()).toBeVisible();
  const fonts = await page.locator(".auto-root").evaluate((root) => [...new Set([...root.querySelectorAll("button, span, p, small")].map((one) => getComputedStyle(one).fontFamily))]);
  const body = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(fonts).toEqual([body]);
  await expect(page.locator(".auto-pass-meta").first()).toHaveText(/^\d{1,2} [A-Z][a-z]+ \d{4} · /);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const line of await page.locator(".auto-line-row").all()) {
      const row = await box(line), undo = await box(line.getByRole("button", { name: /^Undo/ }));
      expect(Math.abs(row.x + row.width - (undo.x + undo.width))).toBeLessThanOrEqual(1);
      expect(undo.y - row.y).toBeLessThanOrEqual(2);
      expect(undo.height).toBeGreaterThanOrEqual(44);
    }
  }
  await plainForAxe(page);
  await fits(page);
});

test("year, month and day stand in one row on a phone, and what is wrong stands under all three", async ({ page, serve }) => {
  await page.setViewportSize(PHONE);
  await open(page, await serve("record-certificates"), "#/record?view=certificates");
  await page.getByRole("button", { name: "Type one in" }).click();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const dates = page.locator(".cf-date");
    await expect(dates).toHaveCount(2);
    for (const date of await dates.all()) {
      const fields = await Promise.all((await date.locator("input").all()).map(box));
      expect(new Set(fields.map((field) => Math.round(field.y))).size).toBe(1);
      for (const field of fields) expect(field.height).toBeGreaterThanOrEqual(44);
      // Four digits are seen whole.
      expect(await date.locator("input").first().evaluate((el: HTMLInputElement) => ((el.value = "2019"), el.scrollWidth <= el.clientWidth))).toBe(true);
    }
  }
  await page.getByLabel(/^Name/).fill("Made-up certificate");
  await page.getByLabel("Year").first().fill("2019");
  await page.getByLabel("Month").first().fill("13");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const wrong = page.locator(".cf-wrong");
  await expect(wrong).toBeVisible();
  const row = await box(page.locator(".cf-parts").first()), words = await box(wrong);
  expect(words.y).toBeGreaterThanOrEqual(row.y + row.height - 1);
  expect(words.width).toBeGreaterThan(row.width * 0.9);
  await expect(page.getByLabel("Month").first()).toHaveAccessibleDescription(/.+/);
  await plainForAxe(page);
});

test("the public copy has nothing to say yes to when nothing would go", async ({ page, serve }) => {
  await page.setViewportSize(PHONE);
  await open(page, await serve("empty"), "#/public");
  await expect(page.getByText(/^Nothing would go yet/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Yes, write/ })).toHaveCount(0);
  expect((await box(page.getByRole("link", { name: "Back to settings" }))).height).toBeGreaterThanOrEqual(44);
  await plainForAxe(page);
  await fits(page);
});

test("Choose files, switched off, looks like every other button that is switched off, also under the pointer and pressed", async ({ page, serve }) => {
  await page.setViewportSize(WIDE);
  await open(page, await serve("mirror"), "#/add");
  const files = page.locator(".file-pick label"), other = page.getByRole("button", { name: "Read now" });
  await expect(other).toBeDisabled();
  await page.locator("#add-files").evaluate((input: HTMLInputElement) => void (input.disabled = true));
  const look = (what: Locator) =>
    what.evaluate((el) => {
      const { color, backgroundColor, borderColor, borderStyle, borderWidth, fontWeight, cursor, boxShadow, opacity, scale, transform } = getComputedStyle(el);
      return { color, backgroundColor, borderColor, borderStyle, borderWidth, fontWeight, cursor, boxShadow, opacity, scale, transform };
    });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
    const looks: Record<string, unknown[]> = { files: [], other: [] };
    for (const [name, what] of [["files", files], ["other", other]] as const) {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
      looks[name]!.push(await look(what));
      await what.scrollIntoViewIfNeeded();
      const at = await box(what);
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.waitForTimeout(300);
      looks[name]!.push(await look(what));
      await page.mouse.down();
      await page.waitForTimeout(300);
      looks[name]!.push(await look(what));
      await page.mouse.up();
    }
    expect(looks.files, colorScheme).toEqual(looks.other);
  }
});

test("Add gives a list the whole width and names one can hit, and the website form is there", async ({ page, serve }) => {
  await page.setViewportSize(WIDE);
  await open(page, await serve("reading"), "#/add");
  const lately = page.getByRole("list", { name: "Added lately" });
  await expect(lately.getByRole("listitem").first()).toBeVisible();
  const parts = page.getByRole("list", { name: "Parts to download" });
  await expect(parts).toBeVisible();
  expect((await box(parts.locator("li > span").first())).width).toBeGreaterThan((await box(parts)).width * 0.9);
  const ways = await Promise.all((await page.locator(".ways > *").all()).map(box));
  expect(new Set(ways.map((way) => Math.round(way.y))).size).toBe(1);

  await page.setViewportSize(PHONE);
  for (const name of await lately.locator("b a").all()) expect((await box(name)).height).toBeGreaterThanOrEqual(44);
  await plainForAxe(page);
  await fits(page);

  await page.evaluate(() => void (location.hash = "#/waiting"));
  await page.getByRole("link", { name: "From your website" }).click();
  await expect(page.getByRole("heading", { name: "From your website" })).toBeFocused();
});
