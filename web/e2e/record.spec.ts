// The record, the source panel and what waits for a yes, on made-up twins only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";

/** What a link must make the panel show. */
type Sign = { link: string; kind: "fact" | "evidence" | "recording" | "turn"; text: string; held: string | null };

async function ready(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForFunction(() => sessionStorage.getItem("sosia-key") !== null);
}

/** Every link in the twin, read through the window's own API with the session key. */
async function everyLink(page: Page): Promise<Sign[]> {
  return page.evaluate(async () => {
    const key = sessionStorage.getItem("sosia-key");
    const get = async (path: string) => {
      const res = await fetch(path, { headers: { authorization: `Bearer ${key}` } });
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      return res.json();
    };
    const all = async (path: string) => {
      const items: any[] = [];
      let after: string | null = null;
      do {
        const page: { items: any[]; next: string | null } = await get(`${path}?limit=100${after ? `&after=${after}` : ""}`);
        items.push(...page.items);
        after = page.next;
      } while (after);
      return items;
    };
    const signs: Sign[] = [];
    for (const fact of await all("/api/facts")) signs.push({ link: fact.link, kind: "fact", text: fact.name, held: null });
    for (const piece of await all("/api/evidence")) signs.push({ link: piece.link, kind: "evidence", text: piece.says ?? "", held: piece.held });
    for (const row of await all("/api/recordings")) {
      signs.push({ link: row.link, kind: "recording", text: row.title ?? "", held: row.held });
      if (row.held) continue;
      const recording = await get(`/api/recordings/${row.link.split("/")[1]}`);
      for (const turn of recording.turns) signs.push({ link: turn.link, kind: "turn", text: turn.text, held: null });
    }
    return signs;
  });
}

const source = (page: Page): Locator => page.getByRole("complementary", { name: "Source" });
const start = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 40);

async function openLink(page: Page, link: string): Promise<void> {
  await page.evaluate((hash) => (location.hash = hash), `#/record?open=${encodeURIComponent(link)}`);
}

/** True when the panel shows the record the link names. */
async function shows(page: Page, sign: Sign): Promise<boolean> {
  const panel = source(page);
  try {
    await expect(panel.getByRole("status")).toHaveCount(0);
    await expect(panel.getByRole("alert")).toHaveCount(0);
    // Nobody held what is not here: the window says that in words of its own.
    if (sign.held) await expect(panel).toContainText(sign.held.endsWith("cannot be found") ? "is not in the twin" : sign.held);
    else if (sign.kind === "turn") await expect(panel.locator(".turn.here")).toContainText(start(sign.text));
    else await expect(panel).toContainText(start(sign.text));
    return true;
  } catch {
    return false;
  }
}

test("every link in the demo twin opens its record in the panel", async ({ page, serve }) => {
  test.setTimeout(120_000);
  await openWindow(page, await serve("demo"));
  await ready(page);
  const signs = await everyLink(page);
  expect(signs.some((sign) => sign.kind === "turn")).toBe(true);
  expect(signs.some((sign) => sign.held)).toBe(true);
  const missed: string[] = [];
  for (const sign of signs) {
    await openLink(page, sign.link);
    if (!(await shows(page, sign))) missed.push(sign.link);
  }
  const opened = signs.length - missed.length;
  // The metric app.links_that_open.
  console.log(`app.links_that_open ${opened}/${signs.length} = ${(opened / signs.length).toFixed(3)}`);
  expect(missed).toEqual([]);
});

test("a held recording's words are not on the page until the owner asks", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await ready(page);
  const signs = await everyLink(page);
  const held = signs.find((sign) => sign.kind === "recording" && sign.held)!;
  const words = await page.evaluate(async (link) => {
    const res = await fetch(`/api/recordings/${link.split("/")[1]}?show=1`, { headers: { authorization: `Bearer ${sessionStorage.getItem("sosia-key")}` } });
    return ((await res.json()).turns as { text: string }[]).map((turn) => turn.text);
  }, held.link);
  await openLink(page, held.link);
  await expect(source(page)).toContainText(held.held!);
  const body = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ");
  for (const said of words) expect(await body()).not.toContain(start(said));
  await source(page).getByRole("button", { name: "Show it to me" }).click();
  await expect(source(page)).toContainText(/still held/);
  await expect(source(page)).toContainText(start(words[0]!));
});

test("the panel takes focus when opened by keyboard and gives it back on close", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  const row = page.getByRole("table", { name: "Skills" }).locator("tbody").getByRole("button").first();
  await row.focus();
  await page.keyboard.press("Enter");
  const panel = source(page);
  await expect(panel).toBeVisible();
  expect(await panel.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(row).toBeFocused();
});

test("search finds by words, and nothing found never says no", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  const box = page.getByRole("searchbox", { name: "Search the twin" });
  await box.fill("brazing");
  await box.press("Enter");
  await expect(page.getByRole("list", { name: "Found" }).getByRole("listitem").first()).toBeVisible();
  await box.fill("underwater basket weaving");
  await box.press("Enter");
  const nothing = page.getByRole("region", { name: "Nothing found" });
  await expect(nothing).toContainText("That does not mean no.");
  await openLink(page, "sosia:fact/99999");
  await expect(source(page).getByRole("alert")).toHaveText(/not on file.*does not mean no/i);
});

test("in a mirror, an opened record says GigRadar owns it", async ({ page, serve }) => {
  await openWindow(page, await serve("mirror"));
  await ready(page);
  const signs = await everyLink(page);
  await openLink(page, signs[0]!.link);
  await expect(source(page).getByRole("region", { name: "GigRadar owns this" })).toContainText(/Change it in GigRadar/);
  await page.goto(page.url().replace(/#.*$/, "") + "#/waiting");
  await expect(page.getByRole("region", { name: "GigRadar owns this" })).toBeVisible();
});

test("what waits for a yes is shown, and each fact has its own yes and no", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await ready(page);
  await page.getByRole("link", { name: "Waiting" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/wait for your yes/);
  // Every fact that waits has one Yes and one No (PANT-4410), and nothing says yes to everything.
  const facts = page.locator("[data-fact]");
  const count = await facts.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    await expect(facts.nth(i).getByRole("button", { name: /^Yes, / })).toHaveCount(1);
    await expect(facts.nth(i).getByRole("button", { name: /^No, / })).toHaveCount(1);
  }
  for (const text of await page.getByRole("button").allTextContents()) expect(text).not.toMatch(/\ball\b|every/i);
  await page.getByRole("button", { name: "Where it comes from" }).first().click();
  await expect(source(page)).toBeVisible();
});

test("a fact that waits is said yes to, and another no, and the record shows both", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await ready(page);
  await page.getByRole("link", { name: "Waiting" }).click();
  const yes = page.getByRole("listitem", { name: "TIG welding", exact: true });
  await yes.getByRole("button", { name: "Yes, TIG welding", exact: true }).click();
  await expect(yes).toContainText("It is on your record now.");
  await expect(yes.getByRole("button", { name: /^(Yes|No), / })).toHaveCount(0);
  const no = page.getByRole("listitem", { name: "Kubernetes", exact: true });
  await no.getByRole("button", { name: "No, Kubernetes", exact: true }).click();
  await expect(no).toContainText("It is off your record and will not come back.");
  await expect(no.getByRole("button", { name: /^(Yes|No|Where it comes from), / })).toHaveCount(0);
  // Both stick: after a reload, neither waits any more.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/wait for your yes/);
  await expect(page.getByRole("listitem", { name: "TIG welding", exact: true })).toHaveCount(0);
  await expect(page.getByRole("listitem", { name: "Kubernetes", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: /Record/ }).click();
  await expect(page.getByRole("row", { name: /TIG welding/ })).toContainText("Yes");
});

for (const path of ["#/record", "#/waiting", "#/recording/1?turn=1"]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`axe finds nothing serious on ${path}, ${scheme}`, async ({ page, serve }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openWindow(page, await serve("demo"));
      await ready(page);
      await page.goto(page.url().replace(/#.*$/, "") + path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByRole("main")).toHaveCount(1);
      if (path === "#/record") await page.getByRole("table", { name: "Skills" }).locator("tbody").getByRole("button").first().click();
      if (path === "#/waiting") await expect(page.getByRole("list", { name: "Waiting for your yes" })).toBeVisible();
      if (path.startsWith("#/recording/")) await expect(page.getByRole("list", { name: "What was said" })).toBeVisible();
      await still(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  }
}

test("390 wide: the record's controls are 44 px high and nothing is cut off", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWindow(page, await serve("demo"));
  await ready(page);
  for (const path of ["#/record", "#/waiting"]) {
    await page.goto(page.url().replace(/#.*$/, "") + path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const report = await page.evaluate(() => {
      const short: string[] = [];
      const cut: string[] = [];
      for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
        if (el.offsetParent === null || el.closest(".table-wrap")) continue;
        const box = el.getBoundingClientRect();
        if (el.matches("a[href]:not(.skip), button, input, select") && box.height < 44) short.push(el.outerHTML.slice(0, 60));
        if (box.width > 0 && (box.right > window.innerWidth + 0.5 || box.left < -0.5) && !el.matches(".skip")) cut.push(el.outerHTML.slice(0, 60));
      }
      return { wide: document.documentElement.scrollWidth > window.innerWidth, short, cut };
    });
    expect(report, path).toEqual({ wide: false, short: [], cut: [] });
  }
});

test("390 wide: Only stays on the line of its select (PANT-4405)", async ({ page, serve }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWindow(page, await serve("demo"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  const label = (await page.locator("label[for=find-kind]").boundingBox())!;
  const select = (await page.getByLabel("Only", { exact: true }).boundingBox())!;
  expect(Math.abs(label.y + label.height / 2 - (select.y + select.height / 2))).toBeLessThan(4);
  expect(select.x - (label.x + label.width)).toBeLessThan(24);
});

test("a sort and the not-yet filter outlive a reload (PANT-4405)", async ({ page, serve }) => {
  await openWindow(page, await serve("demo"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  const skills = page.getByRole("table", { name: "Skills" });
  await skills.getByRole("button", { name: "Proof" }).click();
  await page.getByRole("button", { name: "Only not yet" }).click();
  await expect(page).toHaveURL(/#\/record\?sort=-proof&only=not-yet$/);
  await page.reload();
  await expect(skills.getByRole("columnheader", { name: /Proof/ })).toHaveAttribute("aria-sort", "descending");
  await expect(page.getByRole("button", { name: "Only not yet" })).toHaveAttribute("aria-pressed", "true");
  for (const yes of await skills.locator("tbody tr td:last-child").allTextContents()) expect(yes).toBe("Not yet");
});

test("1280 wide: an open source leaves the skill table's columns in view (PANT-4043)", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWindow(page, await serve("demo"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  const skills = page.getByRole("table", { name: "Skills" });
  await skills.locator("tbody").getByRole("button").first().click();
  await expect(source(page)).toBeVisible();
  await still(page);
  const panel = (await source(page).boundingBox())!;
  for (const name of ["Level", "Proof", "Last used", "Your yes"]) {
    const head = (await skills.getByRole("columnheader", { name }).boundingBox())!;
    expect(head.x + head.width, name).toBeLessThanOrEqual(panel.x);
  }
  expect(await page.evaluate(() => document.querySelector(".table-wrap")!.scrollWidth <= document.querySelector(".table-wrap")!.clientWidth)).toBe(true);
});

// The README's picture, from the made-up demo twin: SOSIA_PICTURES=1 npx playwright test -g "README picture".
test("README picture of the record", async ({ page, serve }) => {
  test.skip(!process.env.SOSIA_PICTURES, "only when SOSIA_PICTURES is set");
  await page.setViewportSize({ width: 1600, height: 820 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await openWindow(page, await serve("demo"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  await page.getByRole("table", { name: "Skills" }).locator("tbody").getByRole("button").first().click();
  await expect(source(page).getByRole("status")).toHaveCount(0);
  await page.screenshot({ path: new URL("../../docs/pictures/record.png", import.meta.url).pathname });
});

for (const scheme of ["light", "dark"] as const) {
  test(`forgetting a turn clears the panel and refreshes Record in ${scheme}`, async ({ page, serve }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openWindow(page, await serve("demo"));
    await ready(page);
    await page.goto(page.url().replace(/#.*$/, "") + "#/record");
    const box = page.getByRole("searchbox", { name: "Search the twin" });
    await box.fill("jig planner");
    await box.press("Enter");
    const hit = page.getByRole("button", { name: /Frame shop planning at 0:40/ });
    await hit.press("Enter");
    const panel = source(page);
    await expect(panel).toContainText("every tube miter");
    await expect(panel.getByText("Who may see it")).toBeVisible();
    await panel.getByRole("button", { name: "Forget this source" }).press("Enter");
    await panel.getByRole("button", { name: "Forget it" }).press("Enter");
    await expect(panel.getByRole("status")).toContainText("is forgotten here");
    await expect(panel.getByRole("status")).toBeFocused();
    await expect(panel).not.toContainText("every tube miter");
    await expect(panel.getByRole("link")).toHaveCount(0);
    await expect(panel.getByText("Who may see it")).toHaveCount(0);
    await expect(panel.getByRole("button")).toHaveText("Close");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await expect(page.getByRole("list", { name: "Found" })).toContainText(/jig planner/i);
    await expect(hit).toHaveCount(0);
    await expect(page.getByText(/every tube miter/)).toHaveCount(0);
  });
}
