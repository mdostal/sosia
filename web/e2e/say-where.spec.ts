// "Say where" and "These two are one" on an opened page (rt-85, PANT-4881), in the real window on made-up twins (e2e/places.ts).
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { openWindow, still, test, type Served } from "./fixture.ts";
import { HELD_WORD } from "./places.ts";

/** Set to a folder to keep a picture of every state at every size. */
const PICTURES = process.env["SOSIA_PICTURES"];
const SIZES = [
  { name: "1440", width: 1440, height: 900 },
  { name: "390", width: 390, height: 844 },
] as const;

async function enter(page: Page, served: Served): Promise<void> {
  if (page.url().startsWith(new URL(served.url).origin)) return;
  await openWindow(page, served);
  await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
}

async function openPage(page: Page, served: Served, name: string): Promise<Locator> {
  await enter(page, served);
  await page.goto(`${new URL(served.url).origin}/#/timeline?open=${encodeURIComponent(served.links![name]!)}`);
  const article = page.getByRole("article", { name, exact: true });
  await expect(article.getByRole("heading", { name, exact: true }).first()).toBeVisible();
  return article;
}

async function fits(page: Page, where: string): Promise<void> {
  const wrong = () =>
    page.evaluate(() => {
      const out: string[] = [];
      if (document.documentElement.scrollWidth > window.innerWidth) out.push(`sideways scroll ${document.documentElement.scrollWidth}`);
      for (const el of document.querySelectorAll<HTMLElement>(".pf *")) {
        const box = el.getBoundingClientRect(), style = getComputedStyle(el);
        if (!box.width || !el.innerText?.trim()) continue;
        if (box.right > window.innerWidth + 1 || box.left < -1) out.push(`off screen: ${el.className || el.tagName} "${el.innerText.slice(0, 40)}"`);
        if (style.overflowX !== "visible" && style.display !== "inline" && el.scrollWidth > el.clientWidth + 1) out.push(`cut: ${el.className || el.tagName} "${el.innerText.slice(0, 40)}"`);
      }
      return out;
    });
  await expect.poll(wrong, { message: where, timeout: 3_000 }).toEqual([]);
}

/** A radio button's line is what is pressed. */
async function bigEnough(page: Page, where: string): Promise<void> {
  const small = await page.locator(".pf button, .pf label:has(input), .pf input[type=search]").evaluateAll((all) => all.map((el) => ({ says: el.textContent, height: el.getBoundingClientRect().height })).filter((one) => one.height < 43.5));
  expect(small, where).toEqual([]);
}

/** One state at both sizes in both colours, then narrow, in between and with text twice as big. Nothing held is anywhere in it. */
async function everySize(page: Page, state: string): Promise<void> {
  const before = page.viewportSize()!;
  await expect(page.locator("body")).not.toContainText(HELD_WORD);
  const picture = async (name: string) => void (PICTURES && (await page.screenshot({ path: `${PICTURES}/${state}-${name}.png`, fullPage: true })));
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      await still(page);
      const where = `${state}, ${size.name}, ${theme}`;
      await fits(page, where);
      await bigEnough(page, where);
      expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`), where).toEqual([]);
      await picture(`${size.name}-${theme}`);
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  for (const width of [320, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await still(page);
    await fits(page, `${state}, ${width}`);
    await picture(`${width}-light`);
  }
  await page.evaluate(() => void (document.documentElement.style.fontSize = "200%"));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await fits(page, `${state}, ${width}, text at 200 %`);
    await picture(`${width}-text200`);
  }
  await page.evaluate(() => void (document.documentElement.style.fontSize = ""));
  await page.setViewportSize(before);
}

const button = (at: Page | Locator, name: string): Locator => at.getByRole("button", { name, exact: true });
const SAID = "Press tools was used at Larkspur Maps, 2012 to 2018. You said so.";
async function openWhere(here: Locator): Promise<void> {
  await button(here, "Say where").click();
  await expect(here.getByRole("radio").first()).toBeVisible();
}
async function sayLarkspur(here: Locator): Promise<void> {
  await openWhere(here);
  await here.getByRole("radio", { name: /^Larkspur Maps/ }).check();
  await button(here, "Save").click();
  await expect(here.getByRole("heading", { name: SAID })).toBeFocused();
}
async function compare(here: Locator): Promise<void> {
  await button(here, "These two are one").click();
  await here.getByRole("button", { name: "PressTools: Compare with Press tools" }).click();
  await expect(here.getByRole("radio", { name: "Press tools", exact: true })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(6_000);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("say where: open, then saved on the page and the timeline, and undone", async ({ page, serve }) => {
  const here = await openPage(page, await serve("places"), "Press tools");
  await expect(here.getByText("Not tied to any work.")).toHaveCount(1);
  await openWhere(here);
  await expect(here.getByRole("heading", { name: "Where did you use Press tools?" })).toBeFocused();
  await expect(here.locator(".pf-box :checked")).toHaveCount(0);
  await expect(button(here, "Save")).toBeDisabled();
  await expect(here.getByRole("searchbox")).toHaveCount(0);
  await everySize(page, "say-where-open");

  await here.getByRole("radio", { name: /^Larkspur Maps/ }).check();
  await button(here, "Save").click();
  await expect(here.getByRole("heading", { name: SAID })).toBeFocused();
  await expect(here.getByText("It now appears over those years on your timeline")).toBeVisible();
  await expect(here.getByText("Not tied to any work.", { exact: true })).toHaveCount(0);
  await expect(here.getByRole("link", { name: "Larkspur Maps" }).first()).toBeVisible();
  await everySize(page, "say-where-saved");

  await button(here, "Undo").click();
  await expect(here.getByRole("heading", { name: "Removed. Press tools is no longer tied to Larkspur Maps." })).toBeFocused();
  await expect(here.getByText("Not tied to any work.", { exact: true })).toBeVisible();
  await everySize(page, "say-where-undone");
});

test("say where: what was said is drawn on the timeline over those years, without a question mark", async ({ page, serve }) => {
  const served = await serve("places");
  const here = await openPage(page, served, "Press tools");
  await sayLarkspur(here);
  await button(here, "Close").click();
  const row = page.locator("[data-row-key]", { hasText: "Press tools" }).first();
  await expect(row).toBeVisible();
  await expect(row).not.toContainText(/waits|\?/);
  await page.reload();
  await expect(page.locator("[data-row-key]", { hasText: "Press tools" }).first()).toBeVisible();
});

test("say where: not saved keeps the choice, and Try again saves it", async ({ page, serve }) => {
  const here = await openPage(page, await serve("places"), "Press tools");
  await openWhere(here);
  await here.getByRole("radio", { name: /^Larkspur Maps/ }).check();
  await page.route("**/api/say-where", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: { code: "busy", message: "Another program is writing to your twin." } }) }) : route.fallback()));
  await button(here, "Save").click();
  await expect(here.getByRole("alert")).toHaveText("Not saved. Another program is writing to your twin. Your twin did not change.");
  await expect(here.getByRole("radio", { name: /^Larkspur Maps/ })).toBeChecked();
  await everySize(page, "say-where-not-saved");
  await page.unroute("**/api/say-where");
  await button(here, "Try again").click();
  await expect(here.getByRole("heading", { name: SAID })).toBeFocused();
});

test("say where: ten jobs and more have a field to find one", async ({ page, serve }) => {
  const here = await openPage(page, await serve("places-many"), "Press tools");
  await openWhere(here);
  await expect(here.getByRole("radio").first()).toHaveAccessibleName(/^Hollowbrook Millwork Shop lead · 2021 to now/);
  await everySize(page, "say-where-many");
  await here.getByRole("searchbox").fill("tile");
  await expect(here.getByRole("radio")).toHaveCount(1);
  await here.getByRole("searchbox").fill("zzz");
  await expect(here.getByText("Nothing matches “zzz”.")).toBeVisible();
});

test("say where: no job and no project on file", async ({ page, serve }) => {
  const here = await openPage(page, await serve("places-none"), "Press tools");
  await button(here, "Say where").click();
  await expect(here.getByText(/There is no job or project to choose here/)).toBeVisible();
  await everySize(page, "say-where-none");
});

test("join: find the other name, and both lists before anything can be joined", async ({ page, serve }) => {
  const here = await openPage(page, await serve("places"), "Press tools");
  await button(here, "These two are one").click();
  await expect(here.locator(".pf-others li").first()).toContainText("PressTools");
  await everySize(page, "join-choose");
  await here.getByRole("button", { name: "PressTools: Compare with Press tools" }).click();
  await expect(here.getByRole("article", { name: "PressTools" })).toContainText("Map tile service (2014 to 2016)");
  await expect(button(here, "Join")).toBeDisabled();
  await expect(here.locator(".pf-box :checked")).toHaveCount(0);
  await everySize(page, "join-compare");
});

test("join: joined lists the ties of both, and Undo makes two pages again", async ({ page, serve }) => {
  const served = await serve("places");
  const here = await openPage(page, served, "Press tools");
  await sayLarkspur(here);
  await compare(here);
  await here.getByRole("radio", { name: "Press tools", exact: true }).check();
  await button(here, "Join").click();
  await expect(here.getByRole("heading", { name: "Joined PressTools into Press tools." })).toBeFocused();
  for (const place of ["Larkspur Maps", "Map tile service"]) await expect(here.getByRole("link", { name: place }).first()).toBeVisible();
  await everySize(page, "join-joined");
  await button(here, "Undo").click();
  await expect(here.getByRole("heading", { name: "Undone. Press tools and PressTools are two pages again." })).toBeFocused();
  await everySize(page, "join-undone");
  const second = await openPage(page, served, "PressTools");
  await expect(second.getByRole("link", { name: "Map tile service" }).first()).toBeVisible();
});

test("join: when the other name stays, its page comes with the receipt", async ({ page, serve }) => {
  const here = await openPage(page, await serve("places"), "Press tools");
  await compare(here);
  await here.getByRole("radio", { name: "PressTools", exact: true }).check();
  await button(here, "Join").click();
  const other = page.getByRole("article", { name: "PressTools", exact: true });
  await expect(other.getByRole("heading", { name: "Joined Press tools into PressTools." })).toBeFocused();
  await expect(page.locator("article.opened")).toHaveCount(1);
  await button(other, "Undo").click();
  await expect(other.getByRole("heading", { name: "Undone. PressTools and Press tools are two pages again." })).toBeFocused();
});

/** Holds back what the Timeline reads, and optionally what a save answers. */
async function slow(page: Page, reads: number, saves = 0): Promise<void> {
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  await page.route(/\/api\/(spans|facts|themes)\b/, async (route) => (await wait(reads), route.continue()));
  if (saves) await page.route(/\/api\/(say-where|join)(\/undo)?$/, async (route) => (route.request().method() === "POST" && (await wait(saves)), route.continue()));
}
const inForms = (page: Page) => page.evaluate(() => document.activeElement?.closest(".pf") !== null && document.activeElement !== document.body);
/** The line the page stands under: its place in the list. */
const rowOf = (here: Locator) => here.evaluate((el) => el.closest("[data-row-key]")?.getAttribute("data-row-key") ?? "");

test("the next form opened from a receipt stays when the Timeline has been read again and the page moves", async ({ page, serve }) => {
  const here = await openPage(page, await serve("places"), "Press tools");
  const first = await rowOf(here);
  await sayLarkspur(here);
  await expect.poll(() => rowOf(here)).not.toBe(first);
  await slow(page, 600);
  await button(here, "Undo").click();
  await expect(here.getByRole("heading", { name: /^Removed\./ })).toBeFocused();
  const again = page.waitForResponse((r) => r.url().includes("/api/spans"));
  await here.locator(".pf-acts").getByRole("button", { name: /^Say / }).click();
  await here.getByRole("radio", { name: /^Tide charts/ }).check();
  await again;
  await expect.poll(() => rowOf(here)).toBe(first);
  await expect(here.getByRole("radio", { name: /^Tide charts/ })).toBeChecked();
  await expect(here.getByRole("radio", { name: /^Tide charts/ })).toBeFocused();
  await button(here, "Save").click();
  await expect(here.getByRole("heading", { name: /^Press tools was used in Tide charts/ })).toBeFocused();
});

test("a second save that answers after the page moved still gives its receipt and its Undo", async ({ page, serve }) => {
  const here = await openPage(page, await serve("places"), "Press tools");
  const first = await rowOf(here);
  await slow(page, 700);
  await sayLarkspur(here);
  await here.locator(".pf-acts").getByRole("button", { name: /^Say / }).click();
  await here.getByRole("radio", { name: /^Tide charts/ }).check();
  await slow(page, 700, 1_500);
  await button(here, "Save").click();
  await expect.poll(() => rowOf(here)).not.toBe(first);
  await expect(button(here, "Saving…")).toBeFocused();
  await expect(here.getByRole("heading", { name: /^Press tools was used in Tide charts/ })).toBeFocused();
  await button(here, "Undo").click();
  await expect(here.getByRole("heading", { name: "Removed. Press tools is no longer tied to Tide charts." })).toBeFocused();
  await page.waitForTimeout(1_500);
  expect(await inForms(page)).toBe(true);
});

for (const [from, to] of [[1440, 390], [390, 1440]] as const) {
  test(`a page opened by its row keeps its forms when the window goes from ${from} to ${to}`, async ({ page, serve }) => {
    await page.setViewportSize({ width: from, height: 900 });
    await enter(page, await serve("places"));
    await page.goto(`${page.url().replace(/#.*$/, "")}#/timeline`);
    await page.getByRole("button", { name: /^PressTools\b/ }).first().click();
    const here = page.getByRole("article", { name: "PressTools", exact: true });
    await here.locator(".pf-row").getByRole("button", { name: /^Say / }).click();
    await here.getByRole("radio", { name: /^Larkspur Maps/ }).check();
    await page.setViewportSize({ width: to, height: 900 });
    await expect(here.getByRole("radio", { name: /^Larkspur Maps/ })).toBeChecked();
    await expect(here.getByRole("radio", { name: /^Larkspur Maps/ })).toBeFocused();
    await button(here, "Cancel").click();

    await button(here, "These two are one").click();
    await here.getByRole("button", { name: "Press tools: Compare with PressTools" }).click();
    await here.getByRole("radio", { name: "PressTools", exact: true }).check();
    await page.setViewportSize({ width: from, height: 900 });
    await expect(here.getByRole("article")).toHaveCount(2);
    await expect(here.getByRole("radio", { name: "PressTools", exact: true })).toBeChecked();
    await slow(page, 0, 800);
    await button(here, "Join").click();
    await page.setViewportSize({ width: to, height: 900 });
    await expect(button(here, "Joining…")).toBeFocused();
    await expect(here.getByRole("heading", { name: "Joined Press tools into PressTools." })).toBeFocused();
    await page.setViewportSize({ width: from, height: 900 });
    await button(here, "Undo").click();
    await page.setViewportSize({ width: to, height: 900 });
    await expect(here.getByRole("heading", { name: "Undone. PressTools and Press tools are two pages again." })).toBeFocused();
  });
}

test("after a join where the other name stays, Back, Forward and a new window open the one that stayed", async ({ page, serve }) => {
  const served = await serve("places");
  const here = await openPage(page, served, "Press tools");
  await compare(here);
  await here.getByRole("radio", { name: "PressTools", exact: true }).check();
  await button(here, "Join").click();
  const other = page.getByRole("article", { name: "PressTools", exact: true });
  await expect(other.getByRole("heading", { name: "Joined Press tools into PressTools." })).toBeFocused();
  await page.goBack();
  await expect(other).toBeVisible();
  await expect(page.getByText("could not open this page")).toHaveCount(0);
  await expect(other.locator(".pg-title")).toBeFocused();
  await expect.poll(() => decodeURIComponent(page.url())).toContain(served.links!["PressTools"]!);
  await page.goForward();
  await expect(other).toBeVisible();
  await expect(page.locator("article.opened")).toHaveCount(1);
  await openPage(page, served, "Map developer");
  await page.goto(`${new URL(served.url).origin}/#/timeline?open=${encodeURIComponent(served.links!["Press tools"]!)}`);
  await expect(other).toBeVisible();
  await expect(page.locator("article.opened")).toHaveCount(1);
});

test("join: refused, and an undo that is refused, each with its reason", async ({ page, serve }) => {
  const served = await serve("places");
  const role = await openPage(page, served, "Map developer");
  await button(role, "These two are one").click();
  await role.getByRole("button", { name: "Night clerk: Compare with Map developer" }).click();
  await expect(role.getByRole("alert")).toHaveText("Not joined. Two roles at different employers cannot be joined.");
  await expect(button(role, "Join")).toHaveCount(0);
  await everySize(page, "join-not-joined");

  const here = await openPage(page, served, "Press tools");
  await compare(here);
  await here.getByRole("radio", { name: "Press tools", exact: true }).check();
  await button(here, "Join").click();
  await expect(here.getByRole("heading", { name: "Joined PressTools into Press tools." })).toBeFocused();
  // Something later rests on the join: the two are joined into a third from another window.
  const key = await page.evaluate(() => sessionStorage.getItem("sosia-key"));
  const id = (name: string) => Number(served.links![name]!.split("/").at(-1));
  const later = await page.request.post(`${new URL(served.url).origin}/api/join`, { headers: { Authorization: `Bearer ${key}`, Origin: new URL(served.url).origin }, data: { keep: id("Orderbase"), drop: id("Press tools") } });
  expect(later.status()).toBe(200);
  await button(here, "Undo").click();
  await expect(here.getByRole("alert")).toContainText("Undo refused. A later join");
  await expect(here.getByRole("alert")).not.toContainText(/\d/);
  await everySize(page, "join-undo-refused");
});

test("a certificate is never joined, and a copy says why nothing is written", async ({ page, serve }) => {
  const own = await openPage(page, await serve("places"), "Map Guild Certificate");
  await expect(button(own, "These two are one")).toHaveCount(0);
  await expect(button(own, "Say where")).toHaveCount(0);
  const copy = await openPage(page, await serve("places-copy"), "Press tools");
  await openWhere(copy);
  await expect(copy.getByRole("radio").first()).toBeDisabled();
  await expect(copy.locator(".pf-copy")).toContainText("This twin is a copy of what GigRadar holds");
  await everySize(page, "say-where-copy");
});

test("with the keyboard alone: choose, save, undo; Escape closes one layer and the focus stays", async ({ page, serve }) => {
  const here = await openPage(page, await serve("places"), "Press tools");
  const opener = button(here, "Say where");
  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(here.getByRole("heading", { name: "Where did you use Press tools?" })).toBeFocused();
  await expect(here.getByRole("radio").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(here.getByRole("radio")).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(here).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(here.getByRole("radio").first()).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await expect(here.getByRole("radio", { name: /^Larkspur Maps/ })).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(button(here, "Save")).toBeFocused();
  // The page moves to another row after this save. The focus is there again in the same drawing: between the two a key would go to the top of the window.
  await page.evaluate(() => {
    (window as unknown as { onBody: number }).onBody = 0;
    new MutationObserver(() => {
      if (document.querySelector("[data-pf=undo]") && document.activeElement === document.body) (window as unknown as { onBody: number }).onBody++;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.keyboard.press("Enter");
  await expect(here.getByRole("heading", { name: SAID })).toBeFocused();
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => (window as unknown as { onBody: number }).onBody)).toBe(0);
  await page.keyboard.press("Tab");
  await expect(button(here, "Undo")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(here.getByRole("heading", { name: /^Removed\./ })).toBeFocused();
});

test("less motion: nothing moves, it only fades", async ({ page, serve }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const here = await openPage(page, await serve("places"), "Press tools");
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { moved: string[] }).moved = []);
    document.addEventListener("animationstart", (e) => {
      const el = e.target as HTMLElement;
      if (!el.closest(".pf")) return;
      for (const a of el.getAnimations()) for (const frame of (a.effect as KeyframeEffect).getKeyframes()) if (Object.keys(frame).some((k) => !["offset", "computedOffset", "easing", "composite", "opacity"].includes(k))) seen.push((a as CSSAnimation).animationName);
    });
  });
  await sayLarkspur(here);
  await button(here, "Undo").click();
  await expect(here.getByRole("heading", { name: /^Removed\./ })).toBeFocused();
  await compare(here);
  expect(await page.evaluate(() => (window as unknown as { moved: string[] }).moved)).toEqual([]);
});

test("the same forms stand on Record's page, and stay there", async ({ page, serve }) => {
  const served = await serve("places");
  await enter(page, served);
  await page.goto(`${new URL(served.url).origin}/#/record?view=technologies`);
  await page.getByRole("table", { name: "Technologies" }).getByRole("button", { name: /^Press tools/ }).click();
  const here = page.getByRole("article", { name: "Press tools", exact: true });
  await sayLarkspur(here);
  await compare(here);
  await here.getByRole("radio", { name: "PressTools", exact: true }).check();
  await button(here, "Join").click();
  const other = page.getByRole("article", { name: "PressTools", exact: true });
  await expect(other.getByRole("heading", { name: "Joined Press tools into PressTools." })).toBeFocused();
  await expect(other.getByRole("link", { name: "Larkspur Maps" }).first()).toBeVisible();
});
