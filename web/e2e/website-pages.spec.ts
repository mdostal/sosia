// The website's pages, ticked and taken (rt-70 / PANT-4863), against the real server and made-up sites.
import fs from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { openWindow, still, test, type Served } from "./fixture.ts";

const SHOTS = process.env.SOSIA_SHOTS;

async function openAdd(page: Page, served: Served) {
  await openWindow(page, served);
  await page.getByRole("navigation").getByRole("link", { name: "Add" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Give your twin something to learn from" })).toBeVisible();
}

const line = (page: Page) => page.locator("[data-site]");
const part = (page: Page) => page.locator("#under.site-part");

/** Opens the part and looks for the pages of a made-up site, with keys only. */
async function look(page: Page, host: string) {
  await line(page).focus();
  await page.keyboard.press("Enter");
  const field = page.getByLabel("The address of your website");
  await expect(field).toBeFocused();
  await field.fill(`https://${host}`);
  await page.waitForTimeout(450);
  await page.keyboard.press("Enter");
}

async function shot(page: Page, name: string, target?: Locator) {
  if (!SHOTS) return;
  await still(page);
  await (target ?? part(page)).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function accessible(page: Page) {
  await still(page);
  const { violations } = await new AxeBuilder({ page }).include("#read").analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

async function noSideways(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

/** Every tick line and every button of the part is 44 px high at least. */
async function targets(page: Page) {
  const small = await part(page).evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("button, label.page1, input.field, a")]
      .filter((el) => el.closest("p") === null && el.getBoundingClientRect().height < 43.5)
      .map((el) => el.textContent),
  );
  expect(small).toEqual([]);
}

for (const width of [1440, 390] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`all states at ${width} ${scheme}`, async ({ page, serve }) => {
      test.setTimeout(90_000);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await openAdd(page, await serve("website"));
      const tag = `${width}-${scheme}`;
      const check = async (name: string) => {
        await noSideways(page);
        await targets(page);
        await accessible(page);
        await shot(page, `${name}-${tag}`);
      };
      const again = async () => {
        await page.keyboard.press("Escape");
        await expect(part(page)).toHaveCount(0);
        await expect(line(page)).toBeFocused();
      };

      // Ask.
      await line(page).click();
      await expect(page.getByLabel("The address of your website")).toBeFocused();
      await check("ask");
      await again();

      // Not reached (another host), no text, one page, cut at 60.
      await look(page, "away.example");
      await expect(part(page)).toContainText("Not opened. away.example leads to another site. Give that address if it is yours.");
      await check("away");
      await again();

      await look(page, "scripts.example");
      await expect(part(page)).toContainText("This page shows nothing without scripts. Save it and add the file.");
      await check("notext");
      await again();

      await look(page, "one.example");
      await expect(part(page).getByRole("heading", { name: "One page on one.example" })).toBeFocused();
      await expect(part(page).getByRole("button", { name: "Take 1 page" })).toBeVisible();
      await expect(part(page).getByRole("button", { name: "All" })).toHaveCount(0);
      await check("one");

      // Keep the list, then drop it with a new address after it was taken.
      // One press counts once: the next one waits out the 400 ms.
      await page.waitForTimeout(450);
      await part(page).getByRole("button", { name: "Take 1 page" }).press("Enter");
      await expect(part(page)).toContainText("1 taken.");
      await page.waitForTimeout(450);
      await again();

      await look(page, "many.example");
      await expect(part(page)).toContainText("There are more than 60. These are the first 60; add others by their address.");
      await expect(part(page).getByRole("checkbox")).toHaveCount(60);
      expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
      await check("sixty");
      // The button stays in sight under a long list.
      await expect(part(page).getByRole("button", { name: "Take 60 pages" })).toBeInViewport();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/sixty-view-${tag}.png` });
      await part(page).getByRole("button", { name: "None" }).click();
      await expect(part(page).getByRole("button", { name: "Take no page" })).toHaveAttribute("aria-disabled", "true");
      await check("none");
      await part(page).getByRole("button", { name: "All" }).click();

      // Closed with a list: the line says so, and Open leads back.
      await again();
      await expect(line(page)).toContainText("Open");
      await expect(page.getByRole("list", { name: "What is in" })).toContainText("60 pages found. Tick the ones you want.");
      await shot(page, `closed-list-${tag}`, line(page));
    });

    test(`had, take 9, failed and looking at ${width} ${scheme}`, async ({ page, serve }) => {
      test.setTimeout(90_000);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await openAdd(page, await serve("website"));
      const tag = `${width}-${scheme}`;
      const check = async (name: string) => {
        await noSideways(page);
        await targets(page);
        await accessible(page);
        await shot(page, `${name}-${tag}`);
      };

      await look(page, "had.example");
      await expect(part(page).getByRole("heading", { name: "12 pages on had.example. Tick the ones about your work." })).toBeFocused();
      await expect(part(page).getByRole("button", { name: "Take 10 pages" })).toBeVisible();
      await expect(part(page).getByText("On file already. Tick it to look for a newer version.")).toHaveCount(2);
      await check("had");

      // Keys: Close, the ticks in order, the button, All, None.
      await page.keyboard.press("Tab");
      await expect(part(page).getByRole("button", { name: "Close" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(part(page).getByRole("checkbox").nth(0)).toBeFocused();
      for (let i = 1; i <= 2; i++) await page.keyboard.press("Tab");
      await page.keyboard.press("Space");
      await expect(part(page).getByRole("button", { name: "Take 9 pages" })).toBeVisible();
      for (let i = 3; i <= 12; i++) await page.keyboard.press("Tab");
      await expect(part(page).getByRole("button", { name: "Take 9 pages" })).toBeFocused();
      await page.waitForTimeout(450);
      await page.keyboard.press("Tab");
      await expect(part(page).getByRole("button", { name: "All" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(part(page).getByRole("button", { name: "None" })).toBeFocused();
      await part(page).getByRole("button", { name: "Take 9 pages" }).press("Enter");
      await expect(part(page)).toContainText("9 taken.");
      await expect(page.getByRole("list", { name: "What is in" })).toContainText("11 pages in, none read");
      await expect(part(page).locator(".site-now")).toBeFocused();
      await check("taken");
      await page.waitForTimeout(450);
      await part(page).getByRole("button", { name: "Go to Read my papers" }).press("Enter");
      await expect(page.locator("#read-now")).toBeFocused();

      await look(page, "fail.example");
      await expect(part(page).getByRole("button", { name: "Take 12 pages" })).toBeVisible();
      await page.waitForTimeout(450);
      await part(page).getByRole("button", { name: "Take 12 pages" }).press("Enter");
      await expect(part(page)).toContainText("9 taken.");
      await expect(part(page).getByRole("heading", { name: "3 were not taken:" })).toBeVisible();
      await expect(part(page)).toContainText("Not taken: it leads to another site.");
      await expect(part(page)).toContainText("This page shows nothing without scripts. Save it and add the file.");
      await check("failed");
      await page.waitForTimeout(450);
      await part(page).getByRole("button", { name: /Try again.*Teaching/ }).press("Enter");
      await expect(part(page)).toContainText("10 taken.");
      await expect(part(page).getByRole("heading", { name: "2 were not taken:" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(line(page)).toBeFocused();

      // Looking: it goes on while closed and over another screen, and can be stopped.
      await look(page, "slow.example");
      await expect(part(page)).toContainText("This may take some minutes. You may leave this page and come back.");
      await expect(part(page).locator(".site-now")).toBeFocused();
      await check("looking");
      await page.getByRole("navigation").getByRole("link", { name: "Map" }).click();
      await page.getByRole("navigation").getByRole("link", { name: "Add" }).click();
      await expect(page.getByRole("list", { name: "What is in" })).toContainText("Looking for the pages of slow.example.");
      await line(page).click();
      await part(page).getByRole("button", { name: "Stop looking" }).press("Enter");
      await expect(page.getByLabel("The address of your website")).toHaveValue("https://slow.example");
      await expect(page.getByLabel("The address of your website")).toBeFocused();
    });
  }
}

test("320, 1100 and text at 200 %, with less motion", async ({ page, serve }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openAdd(page, await serve("website"));
  await look(page, "many.example");
  await expect(part(page).getByRole("checkbox")).toHaveCount(60);
  expect(await page.evaluate(() => document.getAnimations().filter((a) => Number(a.effect?.getComputedTiming().endTime) > 200).length)).toBe(0);
  for (const [width, height] of [[1100, 800], [320, 640]] as const) {
    await page.setViewportSize({ width, height });
    await noSideways(page);
    await targets(page);
    await accessible(page);
    await shot(page, `sixty-${width}`);
  }
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    await noSideways(page);
    await accessible(page);
    await shot(page, `text200-${width}`);
    // With the keys, what has the focus is never under the button that takes the pages.
    await part(page).getByRole("checkbox").nth(0).focus();
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press("Tab");
      const covered = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const take = document.querySelector<HTMLElement>(".site-part .take")!;
        if (take.contains(el) || getComputedStyle(take).position !== "sticky") return false;
        const box = (el.closest("label") ?? el).getBoundingClientRect();
        return box.bottom > take.getBoundingClientRect().top + 1 && box.top < take.getBoundingClientRect().bottom;
      });
      expect(covered, `tick ${i}`).toBe(false);
    }
  }
});

test("a copy opens the part and says why it cannot take pages", async ({ page, serve }) => {
  for (const width of [1440, 390]) {
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 844 });
      await openAdd(page, await serve("website-mirror"));
      await line(page).press("Enter");
      await expect(part(page)).toContainText("This twin is a copy of what GigRadar holds, so it cannot take pages.");
      await expect(part(page).getByRole("textbox")).toHaveCount(0);
      await expect(part(page).getByRole("heading", { name: "Your website" })).toBeFocused();
      await accessible(page);
      await shot(page, `mirror-${width}-${scheme}`);
      await page.keyboard.press("Escape");
      await expect(line(page)).toBeFocused();
    }
  }
});

/** The server dies as a machine going down would: nothing is answered, nothing is said. */
function stopServer(served: Served) {
  process.kill(served.pid!, "SIGKILL");
  for (const folder of served.folders!) fs.rmSync(folder, { recursive: true, force: true });
}

const UNKNOWN = "Sosia could not say what was taken. Some pages may be on file. Look under Added lately before you try again.";

for (const width of [1440, 390] as const) {
  test(`the server stops while pages are taken, at ${width}`, async ({ page, serve }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const served = await serve("website");
    await openAdd(page, served);
    await look(page, "dies.example");
    await expect(part(page).getByRole("button", { name: "Take 12 pages" })).toBeVisible();
    await page.waitForTimeout(450);
    await part(page).getByRole("button", { name: "Take 12 pages" }).press("Enter");
    await expect(part(page)).toContainText("Taking 12 pages.");
    // Seven pages are on file by now; the eighth never comes.
    await page.waitForTimeout(1500);
    const refresh = page.waitForEvent("requestfailed", (r) => r.url().endsWith("/api/reading"));
    stopServer(served);
    await refresh;
    await expect(part(page)).toContainText(UNKNOWN);
    // The card says that the server does not answer, and the website's result stands beside it.
    await expect(page.locator("#read-now")).toContainText("Sosia could not look at your papers.");
    await expect(part(page)).not.toContainText(/nothing was changed/i);
    await expect(part(page).getByRole("alert")).toBeInViewport();
    await shot(page, `server-stopped-${width}`);
    await page.keyboard.press("Escape");
    await expect(page.locator(".site-alone")).toContainText(UNKNOWN);
  });

  test(`the server stops during a Try again that was closed, at ${width}`, async ({ page, serve }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const served = await serve("website");
    await openAdd(page, served);
    await look(page, "gone.example");
    await expect(part(page).getByRole("button", { name: "Take 12 pages" })).toBeVisible();
    await page.waitForTimeout(450);
    await part(page).getByRole("button", { name: "Take 12 pages" }).press("Enter");
    await expect(part(page)).toContainText("11 taken.");
    await page.waitForTimeout(450);
    await part(page).getByRole("button", { name: /Try again.*Teaching/ }).press("Enter");
    // Closing does not stop it: the line still has the take.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("list", { name: "What is in" })).toContainText("11 taken, 1 not.");
    const refresh = page.waitForEvent("requestfailed", (r) => r.url().endsWith("/api/reading"));
    stopServer(served);
    await refresh;
    await expect(page.locator("#read-now")).toContainText("Sosia could not look at your papers.");
    await expect(page.locator(".site-alone")).toContainText(UNKNOWN);
    await still(page);
    await shot(page, `server-stopped-closed-${width}`, page.locator(".site-alone"));
  });
}

test("a look that fails after the part was closed and opened keeps the address", async ({ page, serve }) => {
  await openAdd(page, await serve("website"));
  await look(page, "late.example");
  await page.keyboard.press("Escape");
  await line(page).click();
  await expect(page.getByLabel("The address of your website")).toHaveValue("https://late.example");
  await expect(part(page)).toContainText("Nothing was taken.");
  await page.keyboard.press("Escape");
  await line(page).click();
  await expect(page.getByLabel("The address of your website")).toHaveValue("https://late.example");
});

test("one take that ended asks for the lists once, also when a Try again takes long", async ({ page, serve }) => {
  await openAdd(page, await serve("website"));
  await look(page, "gone.example");
  await expect(part(page).getByRole("button", { name: "Take 12 pages" })).toBeVisible();
  await page.waitForTimeout(450);
  await part(page).getByRole("button", { name: "Take 12 pages" }).press("Enter");
  await expect(part(page)).toContainText("11 taken.");
  // A first Try again that got no clear answer, then one that takes long (gone.example never answers it).
  await page.route("**/api/pages/take", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "internal", message: "x" } }) }), { times: 1 });
  await page.waitForTimeout(450);
  await part(page).getByRole("button", { name: /Try again.*Teaching/ }).press("Enter");
  await expect(part(page)).toContainText(UNKNOWN);
  await page.waitForTimeout(800);
  const asked: string[] = [];
  // What the take and the lists ask; the window's own look at its status is another matter.
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path !== "/api/status") asked.push(path);
  });
  await part(page).getByRole("button", { name: /Try again.*Teaching/ }).press("Enter");
  await page.waitForTimeout(3000);
  expect(asked).toEqual(["/api/pages/take"]);
});

test("a list another window replaced leaves the focus in the part, and a found list has another address", async ({ page, context, serve }) => {
  const served = await serve("website");
  await openAdd(page, served);
  await look(page, "fail.example");
  await expect(part(page).getByRole("button", { name: "Take 12 pages" })).toBeVisible();
  await page.waitForTimeout(450);
  await part(page).getByRole("button", { name: "Take 12 pages" }).press("Enter");
  await expect(part(page)).toContainText("9 taken.");

  // A second window of the same session: the start code works once, so it takes the key along.
  const key = await page.evaluate(() => sessionStorage.getItem("sosia-key"));
  const other = await context.newPage();
  await other.addInitScript((held) => sessionStorage.setItem("sosia-key", held!), key);
  await other.goto(served.url);
  await other.getByRole("navigation").getByRole("link", { name: "Add" }).click();
  await look(other, "marlo.example");
  await expect(part(other).getByRole("button", { name: "Take 12 pages" })).toBeVisible();
  await other.waitForTimeout(450);
  await part(other).getByRole("button", { name: "Another address" }).press("Enter");
  await expect(other.getByLabel("The address of your website")).toHaveValue("https://marlo.example");
  await expect(other.getByLabel("The address of your website")).toBeFocused();

  await page.waitForTimeout(450);
  await part(page).getByRole("button", { name: /Try again.*Teaching/ }).press("Enter");
  await expect(part(page).getByRole("alert")).toContainText("That page list is no longer current.");
  await expect(part(page).locator(".site-trouble")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(line(page)).toBeFocused();
});
