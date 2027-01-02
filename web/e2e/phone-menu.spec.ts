// The phone menu (PANT-4307, voice-cards v3 at 760 px): the logo and name on the top line, one bar at the bottom
// with Talk, Timeline, Map, Add and More. Made-up twins only. SHOTS=<folder> keeps screenshots for visual QA.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

const PHONE = { width: 390, height: 844 };
const SCREENS = [
  { label: "Home", h1: /./, inMore: true },
  { label: "Talk", h1: /./, inMore: false },
  { label: "Timeline", h1: /./, inMore: false },
  { label: "Record", h1: /./, inMore: true },
  { label: "Map", h1: /./, inMore: false },
  { label: "Add", h1: /./, inMore: false },
  { label: "Waiting", h1: /./, inMore: true },
  { label: "How you sound", h1: /How you sound/, inMore: true },
  { label: "Settings", h1: /./, inMore: true },
];

const bar = (page: Page) => page.getByRole("navigation", { name: "Sosia" });
const more = (page: Page) => bar(page).locator("summary");

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}

async function ready(page: Page): Promise<void> {
  await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
}

/** Where the bar starts, and that nothing of the menu sits above main but the top line. */
async function layout(page: Page) {
  return page.evaluate(() => {
    const top = document.querySelector("header.side")!.getBoundingClientRect();
    const barBox = document.querySelector("nav.bar")!.getBoundingClientRect();
    // The app's own menus; Settings has a list of its groups inside the page.
    const navs = [...document.querySelectorAll("nav")].filter((n) => !n.closest("main") && n.getBoundingClientRect().height > 0).length;
    return { top: top.height, barTop: barBox.top, barHeight: barBox.height, navs, sideList: document.querySelectorAll("ul.nav").length };
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`390 wide, ${scheme}: every screen has the top line and one bar, the end of the page clear of it, and axe finds nothing`, async ({ page, serve }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(PHONE);
    await page.emulateMedia({ colorScheme: scheme });
    await openWindow(page, await serve("voice"));
    await ready(page);
    for (const s of SCREENS) {
      if (s.inMore) {
        await more(page).click();
        await bar(page).getByRole("link", { name: new RegExp(`^${s.label}`) }).click();
      } else {
        await bar(page).getByRole("link", { name: s.label, exact: true }).click();
      }
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(s.h1);
      await expect(bar(page).locator("details")).not.toHaveAttribute("open", "");
      await page.waitForTimeout(300);
      const l = await layout(page);
      expect(l, s.label).toMatchObject({ navs: 1, sideList: 0 });
      expect(l.top, s.label).toBeLessThanOrEqual(72);
      expect(l.barHeight, s.label).toBeLessThanOrEqual(64);
      expect(l.barTop + l.barHeight, s.label).toBeCloseTo(PHONE.height, 0);
      // The end of the page: its last thing ends above the bar. Asked again while a list still comes in and the page grows.
      const end = () => page.evaluate(async () => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        await new Promise((resolve) => setTimeout(resolve, 100));
        let bottom = 0;
        for (const el of document.querySelectorAll<HTMLElement>("main *")) {
          const box = el.getBoundingClientRect();
          if (box.height > 0 && box.width > 0 && getComputedStyle(el).position !== "fixed") bottom = Math.max(bottom, box.bottom);
        }
        return bottom;
      });
      await expect.poll(end, { message: `${s.label}: the end of the page is under the bar`, timeout: 10_000 }).toBeLessThanOrEqual(l.barTop + 0.5);
      await page.evaluate(() => window.scrollTo(0, 0));
      // The current screen is marked: in the bar, or in More and on More itself.
      if (s.inMore) {
        await expect(more(page)).toContainText(`now on ${s.label}`);
        await more(page).click();
        await expect(bar(page).getByRole("link", { name: new RegExp(`^${s.label}`) })).toHaveAttribute("aria-current", "page");
        await still(page);
        const axe = await new AxeBuilder({ page }).analyze();
        expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), `${s.label}, More open`).toEqual([]);
        await shot(page, `${scheme}-${s.label.replace(/ /g, "-").toLowerCase()}-more`);
        await page.keyboard.press("Escape");
        await expect(bar(page).locator("details")).not.toHaveAttribute("open", "");
        await expect(more(page)).toBeFocused();
      } else {
        await expect(bar(page).getByRole("link", { name: s.label, exact: true })).toHaveAttribute("aria-current", "page");
        await still(page);
        const axe = await new AxeBuilder({ page }).analyze();
        expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), s.label).toEqual([]);
      }
      await shot(page, `${scheme}-${s.label.replace(/ /g, "-").toLowerCase()}`);
    }
  });
}

test("390 wide: every screen by keyboard alone, More opened with Enter and Space", async ({ page, serve }) => {
  await page.setViewportSize(PHONE);
  await openWindow(page, await serve("voice"));
  await ready(page);
  const tabTo = async (name: RegExp) => {
    for (let i = 0; i < 80; i += 1) {
      await page.keyboard.press("Tab");
      const here = await page.evaluate(() => (document.activeElement?.closest("nav.bar") ? (document.activeElement as HTMLElement).innerText : ""));
      if (name.test(here)) return;
    }
    throw new Error(`never reached ${name}`);
  };
  for (const label of ["Talk", "Timeline", "Map", "Add"]) {
    await tabTo(new RegExp(`^${label}$`));
    await page.keyboard.press("Enter");
    await expect(bar(page).getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
  }
  for (const [i, label] of ["Home", "Record", "Waiting", "How you sound", "Settings"].entries()) {
    await tabTo(/^More/);
    await page.keyboard.press(i % 2 ? "Space" : "Enter");
    await expect(bar(page).locator("details")).toHaveAttribute("open", "");
    await tabTo(new RegExp(`^${label}`));
    await page.keyboard.press("Enter");
    await expect(more(page)).toContainText(`now on ${label}`);
    await expect(bar(page).locator("details")).not.toHaveAttribute("open", "");
    await expect(bar(page).locator(`details a[aria-current="page"]`)).toHaveText(new RegExp(`${label}`));
  }
});

test("390 wide, by touch: More opens with a tap, closes with a tap outside, and its links go", async ({ browser, serve }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: PHONE });
  const page = await context.newPage();
  try {
    await openWindow(page, await serve("voice"));
    await ready(page);
    await more(page).tap();
    await expect(bar(page).locator("details")).toHaveAttribute("open", "");
    await page.locator("main h1").tap();
    await expect(bar(page).locator("details")).not.toHaveAttribute("open", "");
    await more(page).tap();
    await bar(page).getByRole("link", { name: "Settings" }).tap();
    await expect(more(page)).toContainText("now on Settings");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Settings/);
    await bar(page).getByRole("link", { name: "Map", exact: true }).tap();
    await expect(bar(page).getByRole("link", { name: "Map", exact: true })).toHaveAttribute("aria-current", "page");
  } finally {
    await context.close();
  }
});

test("390 wide: More carries the count of what waits, the same as the Waiting screen, and says it", async ({ page, serve }) => {
  await page.setViewportSize(PHONE);
  await openWindow(page, await serve("waiting"));
  await expect(more(page).locator(".count")).toBeVisible();
  const n = Number(await more(page).locator(".count [aria-hidden]").innerText());
  expect(n).toBeGreaterThan(0);
  await expect(more(page)).toContainText(`${n} waiting for your yes`);
  await more(page).click();
  await bar(page).getByRole("link", { name: /^Waiting/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(String(n));
  // A choice in More leaves focus on More.
  await expect(more(page)).toBeFocused();
  await more(page).click();
  await expect(bar(page).getByRole("link", { name: /^Waiting/ })).toContainText(`${n} waiting for your yes`);
});

test("390 wide: the source panel ends above the bar", async ({ page, serve }) => {
  await page.setViewportSize(PHONE);
  await openWindow(page, await serve("waiting"));
  await more(page).click();
  await bar(page).getByRole("link", { name: /^Waiting/ }).click();
  await page.locator("main").getByRole("button", { name: "Where it comes from" }).first().click();
  const panel = page.locator(".source");
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  const barTop = (await page.locator("nav.bar").boundingBox())!.y;
  expect(box.y + box.height).toBeLessThanOrEqual(barTop + 0.5);
});

test("390x844 How you sound: a card, Version N is me, Later and Neither in the first view", async ({ page, serve }) => {
  await page.setViewportSize(PHONE);
  await openWindow(page, await serve("voice"));
  await ready(page);
  await more(page).click();
  await bar(page).getByRole("link", { name: "How you sound" }).click();
  await expect(page.locator("#vc-card")).toBeVisible();
  await still(page);
  const barTop = (await page.locator("nav.bar").boundingBox())!.y;
  for (const target of [page.locator("#vc-card"), page.getByRole("button", { name: /^Version \d is me$/ }), page.getByRole("button", { name: "Later" }), page.getByRole("button", { name: "Neither" })]) {
    const box = (await target.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(barTop);
  }
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await shot(page, "voice-first-view");
});

test("the wide window keeps the side menu and has no bar", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await openWindow(page, await serve("voice"));
  await ready(page);
  await expect(page.locator("nav.bar")).toHaveCount(0);
  const side = page.getByRole("navigation", { name: "Sosia" });
  await expect(side.getByRole("link")).toHaveText(["Home", "Talk", "Timeline", "Record", "Map", "Add", "Waiting", "How you sound", "Settings"].map((l, i) => (i === 0 ? `¶${l}` : l)));
  const box = (await side.boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.width).toBeCloseTo(168, 0);
  await shot(page, "wide-home");
});

test("with less motion asked for, More opens without anything moving", async ({ page, serve }) => {
  await page.setViewportSize(PHONE);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openWindow(page, await serve("voice"));
  await ready(page);
  await still(page);
  await more(page).click();
  const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
  expect(moving).toBe(0);
  const transitions = await page.evaluate(() => [...document.querySelectorAll("nav.bar, nav.bar *")].map((el) => getComputedStyle(el).transitionDuration).filter((d) => d.split(",").some((x) => parseFloat(x) > 0)));
  expect(transitions).toEqual([]);
});
