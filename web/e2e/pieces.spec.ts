// The opened page of everything that is not a job (rt-81, PANT-4876), in the real window on one made-up twin (e2e/pieces.ts).
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { openWindow, still, test, type Served } from "./fixture.ts";
import { HELD_WORD, PRINT_ORDERS } from "./pieces.ts";

/** Set to a folder to keep a picture of every state at every size. */
const PICTURES = process.env["SOSIA_PICTURES"];

async function signIn(page: Page, served: Served): Promise<void> {
  await openWindow(page, served);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
}

/** The piece's own address, opened directly. */
async function openPiece(page: Page, served: Served, name: string): Promise<Locator> {
  await page.goto(`${new URL(served.url).origin}/#/timeline?open=${encodeURIComponent(served.links![name]!)}`);
  const article = page.getByRole("article", { name });
  await expect(article).toBeVisible();
  await expect(article.getByRole("heading", { name, exact: true }).first()).toBeInViewport();
  return article;
}

const pageOf = (page: Page) => page.locator("article.opened");

/** Nothing runs off the side, and no words in the page are cut. */
async function nothingCut(page: Page, where: string): Promise<void> {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth) out.push(`sideways scroll ${document.documentElement.scrollWidth}`);
    for (const el of document.querySelectorAll<HTMLElement>("article.opened *")) {
      const style = getComputedStyle(el), box = el.getBoundingClientRect();
      if (!box.width || el.closest(".visually-hidden") || !el.innerText?.trim()) continue;
      if (box.right > window.innerWidth + 1 || box.left < -1) out.push(`off screen: ${el.className || el.tagName} "${el.innerText.slice(0, 40)}"`);
      if (style.overflowX !== "visible" && style.display !== "inline" && el.scrollWidth > el.clientWidth + 1) out.push(`cut: ${el.className || el.tagName} "${el.innerText.slice(0, 40)}"`);
    }
    return out;
  });
  expect(bad, where).toEqual([]);
}

/** Each state of the story: the piece that is in it, and what its page must say. */
const STATES: Array<[state: string, piece: string, says: Array<string | RegExp>, never?: RegExp]> = [
  ["technology, full", "Orderbase", ["Used in 2 jobs, 2009 to 2012 and 2016 to 2017", "Corrigan & Vale Print", "Print orders", "Built the order desk that prints map labels", "Harrow & Finch", "Also came up in 11 talks", /2 held pieces, not shown/]],
  ["technology, few", "Fennelscript", ["Print orders", "Larkspur Maps"], /talks/],
  ["project, taken in automatically", "Print orders", ["Larkspur Maps", "Tansy & Rook", "Orderbase", "Fennelscript", "Half the turnaround on print orders", /taken in automatically/i, ...PRINT_ORDERS.split("\n")]],
  ["client, full", "Tansy & Rook", ["Print orders", "Shelf labels", "Larkspur Maps"]],
  ["certificate, full", "Map Guild Certificate", ["What it says", "MG-77", "Map Guild", "Orderbase"]],
  ["certificate with nothing on it", "Bare Certificate", ["Date not on file"]],
  ["tied to nothing", "Press tools", ["Not tied to any work."]],
  ["only the owner's own word", "Quillnote", [/only your own word/i]],
  ["waiting", "Harbour tables", [/waits for your yes/i, "Larkspur Maps"]],
  ["a source that says no to the piece", "Night dispatch", ["Says no"]],
  ["a source that says no to a place", "Scrimscript", ["Perhaps used in 1 job, Sep 2012 to Feb 2018", "Sources disagree", "Says no"]],
  ["held, only counted", "Wayfinder", ["Larkspur Maps", /2 held pieces|1 held piece/], /1999|2000|survey/],
  ["project, its summary held", "Quay ledger", ["What was built is not shown.", "Larkspur Maps"]],
  ["conflict on top", "Kiln diary", ["2012", "2013"]],
  ["every other kind", "Atlas night", ["Larkspur Maps"]],
];

const SIZES: Array<[width: number, scheme: "light" | "dark", text?: string]> = [[1440, "light"], [1440, "dark"], [390, "light"], [390, "dark"], [1100, "light"], [320, "light"], [1440, "light", "200%"], [390, "light", "200%"]];

for (const [width, scheme, text] of SIZES) {
  const size = `${width} ${scheme}${text ? ` text ${text}` : ""}`;
  test(`every state at ${size}: says what is on file, nothing cut, nothing held, axe finds nothing`, async ({ page, serve }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const served = await serve("pieces");
    await signIn(page, served);
    if (text) await page.evaluate((s) => (document.documentElement.style.fontSize = s), text);
    for (const [state, piece, says, never] of STATES) {
      const article = await openPiece(page, served, piece);
      for (const words of says) await expect(article, `${state}, ${size}`).toContainText(words);
      if (never) await expect(article, state).not.toContainText(never);
      await expect(page.locator("body")).not.toContainText(HELD_WORD);
      await still(page);
      if (PICTURES) await article.screenshot({ path: `${PICTURES}/${piece.replace(/\W+/g, "-").toLowerCase()}-${size.replace(/\W+/g, "-")}.png` });
      await nothingCut(page, `${state}, ${size}`);
      const found = await new AxeBuilder({ page }).include("article.opened").analyze();
      expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`), `${state}, ${size}`).toEqual([]);
    }
  });
}

for (const width of [1440, 390]) {
  test(`${width}: from a job to a technology to a client and back, page by page`, async ({ page, serve }) => {
    await page.setViewportSize({ width, height: 900 });
    const served = await serve("pieces");
    await signIn(page, served);
    const job = await openPiece(page, served, "Larkspur Maps");
    await job.getByRole("link", { name: "Print orders", exact: true }).first().waitFor();
    await job.getByRole("link", { name: "Orderbase", exact: true }).first().click();
    await expect(pageOf(page)).toHaveAccessibleName("Orderbase");
    await pageOf(page).getByRole("link", { name: "Tansy & Rook", exact: true }).first().click();
    await expect(pageOf(page)).toHaveAccessibleName("Tansy & Rook");
    await pageOf(page).getByRole("link", { name: "Print orders", exact: true }).first().click();
    await expect(pageOf(page)).toHaveAccessibleName("Print orders");

    // Each Back is one page, and the focus is on the link one went by.
    for (const [back, link] of [["Tansy & Rook", "Print orders"], ["Orderbase", "Tansy & Rook"], ["Larkspur Maps", "Orderbase"]] as const) {
      await page.getByRole("button", { name: `Back to ${back}` }).click();
      await expect(pageOf(page)).toHaveAccessibleName(back);
      await expect(pageOf(page).getByRole("link", { name: link, exact: true }).first()).toBeFocused();
    }
    await expect(page.getByRole("button", { name: /^Back to/ })).toHaveCount(0);
  });
}

/** Tabs to what is asked for; every stop on the way is in the page and in reading order. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  let last = await page.evaluate(() => [...document.querySelectorAll("article.opened *")].indexOf(document.activeElement!));
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => [...document.querySelectorAll("article.opened *")].indexOf(document.activeElement!));
    expect(at, "the focus went back or left the page").toBeGreaterThan(last);
    last = at;
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error("never reached by Tab");
}

test("by keyboard only: Enter follows, opens a paper at its line, Escape closes one layer at a time", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const served = await serve("pieces");
  await signIn(page, served);
  const row = page.locator('li.row[data-row-key^="skill:"]', { has: page.getByRole("heading", { level: 3, name: "Orderbase" }) });
  await page.goto(`${new URL(served.url).origin}/#/timeline`);
  await row.locator("button.skill").focus();
  await page.keyboard.press("Enter");
  // The page opens under the row that was pressed, and the focus goes to its title.
  const technology = row.getByRole("article", { name: "Orderbase" });
  await expect(technology.locator(".pg-title")).toBeFocused();

  await tabTo(page, technology.getByRole("link", { name: "Map Guild Certificate", exact: true }));
  await page.keyboard.press("Enter");
  const certificate = page.getByRole("article", { name: "Map Guild Certificate" });
  await expect(certificate.locator(".pg-title")).toBeFocused();

  // Its own paper stands first and opens at the line that says so.
  await expect(certificate.locator("li.pg-src").first()).toContainText("map-guild-certificate.txt");
  await tabTo(page, certificate.locator("li.pg-src").first().getByRole("button").first());
  await page.keyboard.press("Enter");
  await tabTo(page, certificate.getByRole("button", { name: "Open the paper" }));
  await page.keyboard.press("Enter");
  const panel = page.getByRole("complementary", { name: "Source" });
  await expect(panel).toContainText("Map Guild Certificate, number MG-77, earned March 2014");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(certificate).toBeVisible();
  await expect(certificate.getByRole("button", { name: "Open the paper" })).toBeFocused();

  // Then the passage in the margin, then the page.
  await page.keyboard.press("Escape");
  await expect(certificate.getByRole("button", { name: "Open the paper" })).toHaveCount(0);
  await expect(certificate.locator("li.pg-src").first().getByRole("button").first()).toBeFocused();
  // A page one followed a name to is a layer too: back to the technology, then to its row.
  await page.keyboard.press("Escape");
  await expect(pageOf(page)).toHaveAccessibleName("Orderbase");
  await expect(pageOf(page).getByRole("link", { name: "Map Guild Certificate", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(pageOf(page)).toHaveCount(0);
  await expect(row.locator("button.skill")).toBeFocused();
});

test("the talks stay closed until asked, name no held one, and a talk opens as a source", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const served = await serve("pieces");
  await signIn(page, served);
  const article = await openPiece(page, served, "Orderbase");
  const talks = article.getByRole("button", { name: "Also came up in 11 talks" });
  await expect(talks).toHaveAttribute("aria-expanded", "false");
  await expect(article).not.toContainText("Workshop talk");
  await talks.press("Enter");
  await expect(talks).toHaveAttribute("aria-expanded", "true");
  await expect(article.locator("button.pg-talk")).toHaveCount(11);
  await expect(page.locator("body")).not.toContainText(HELD_WORD);
  await article.locator("button.pg-talk").first().click();
  await expect(page.getByRole("complementary", { name: "Source" })).toContainText("We kept the orders in Orderbase.");
});

test("a piece that is tied to nothing has no button that does nothing", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const served = await serve("pieces");
  await signIn(page, served);
  const article = await openPiece(page, served, "Press tools");
  await expect(article.getByRole("button")).toHaveText(["Close", "Say where", "These two are one", "Work or outside work, since when, and who may see it"]);
  await expect(article.getByRole("link")).toHaveCount(0);
});

for (const width of [1440, 390]) {
  test(`${width}: closing a technology without years, opened by its address, leaves the focus on a heading, not nowhere`, async ({ page, serve }) => {
    await page.setViewportSize({ width, height: 900 });
    const served = await serve("pieces");
    await signIn(page, served);
    for (const name of ["Press tools", "Bare Certificate"]) {
      const article = await openPiece(page, served, name);
      await article.getByRole("button", { name: "Close" }).click();
      await expect(pageOf(page)).toHaveCount(0);
      await expect(page.locator("h1:focus, h2:focus")).toHaveCount(1);
    }
  });
}

test("an error says nothing was changed, and Try again opens the page", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const served = await serve("pieces");
  await signIn(page, served);
  let fail = true;
  await page.route("**/api/opened/**", (route) => (fail ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"internal","message":"boom"}}' }) : route.continue()));
  await page.goto(`${new URL(served.url).origin}/#/timeline?open=${encodeURIComponent(served.links!["Tansy & Rook"]!)}`);
  await expect(pageOf(page).getByRole("alert")).toContainText("Nothing was changed");
  fail = false;
  await pageOf(page).getByRole("button", { name: "Try again" }).click();
  await expect(pageOf(page)).toHaveAccessibleName("Tansy & Rook");
  await expect(pageOf(page)).toContainText("Print orders");
});

test("with less motion a technology's page comes without moving", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const served = await serve("pieces");
  await signIn(page, served);
  const article = await openPiece(page, served, "Orderbase");
  const moved = await article.evaluate((el) =>
    [el, ...el.querySelectorAll("*")].flatMap((one) => one.getAnimations()).flatMap((a) => (a.effect as KeyframeEffect).getKeyframes()).filter((k) => ["transform", "translate", "scale", "rotate"].some((p) => k[p] !== undefined && k[p] !== "none")).length,
  );
  expect(moved).toBe(0);
  await article.getByRole("button", { name: /Also came up/ }).click();
  expect(await article.locator(".pg-talks-ic").evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThan(0.02);
});
