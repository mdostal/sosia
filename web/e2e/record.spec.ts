// The record, the source panel and what waits for a yes, on made-up twins only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { openWindow, still, test, type Served } from "./fixture.ts";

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

/** A fact's one page, the drawn one, wherever a link to it was pressed (finding 2 of the visual check). */
const drawn = (page: Page): Locator => page.locator("article.opened.pg");

/** True when the window shows the record the link names: a fact on its drawn page, all else in the source panel. */
async function shows(page: Page, sign: Sign): Promise<boolean> {
  if (sign.kind === "fact")
    return expect(drawn(page).locator(".pg-title"))
      .toContainText(start(sign.text))
      .then(() => expect(source(page)).toHaveCount(0))
      .then(() => true, () => false);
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

test("every link in the demo twin opens its one page", async ({ page, serve }) => {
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
  const row = page.getByRole("table", { name: "Jobs" }).locator("tbody").getByRole("button").first();
  const rowName = (await row.innerText()).split("\n")[0]!.trim();
  await row.focus();
  await page.keyboard.press("Enter");
  const opened = page.locator("article.opened.pg");
  await expect(opened.getByRole("heading", { level: 2 })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  await expect(page.getByRole("table", { name: "Jobs" }).getByRole("button", { name: new RegExp(rowName) })).toBeFocused();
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
  await expect(page.getByRole("alert")).toHaveText(/nothing to show here now.*does not mean no/i);
});

test("a page that is still opening does not take the focus out of the search box", async ({ page, serve }) => {
  await openWindow(page, await serve("record-career"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record?view=technologies");
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/opened/*", async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("table", { name: "Technologies" }).locator("tbody").getByRole("button").first().click();
  const article = page.locator("main article").first();
  await expect(article).toBeVisible();
  const box = page.getByRole("searchbox", { name: "Search the twin" });
  await box.fill("Larkspur");
  await expect(box).toBeFocused();
  letGo();
  await expect(article.locator(".pg-cols, .pg-wait").first()).toBeVisible();
  await expect(article.locator(".pg-wait")).toHaveCount(0);
  await expect(box).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("list", { name: "Found" })).toContainText("Larkspur");
});

for (const width of [1440, 390]) {
  test(`${width}: each press in the list brings the focus to the page it opens, and only the owner takes it away`, async ({ page, serve }) => {
    await page.setViewportSize({ width, height: 900 });
    await openWindow(page, await serve("record-career"));
    await ready(page);
    await page.goto(page.url().replace(/#.*$/, "") + "#/record?view=technologies");
    // Each answer waits until the test lets it go; "fail" answers with an error.
    let gate: Promise<void> = Promise.resolve();
    let letGo = () => {};
    let fail = false;
    const hold = () => (gate = new Promise<void>((resolve) => (letGo = resolve)));
    await page.route("**/api/opened/*", async (route) => {
      await gate;
      if (fail) await route.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"internal","message":"boom"}}' });
      else await route.continue();
    });
    const rows = width === 1440 ? page.getByRole("table", { name: "Technologies" }).locator("tbody").getByRole("button") : page.locator("main .rec-block-btn");
    await expect(rows.first()).toBeVisible();
    const names = (await (width === 1440 ? rows : rows.locator(".rec-row-name")).allTextContents()).slice(0, 4).map((name) => name.trim());
    const row = (i: number) => page.locator("main button").filter({ hasText: names[i]! }).first();
    const box = page.getByRole("searchbox", { name: "Search the twin" });
    const opened = page.getByRole("article").filter({ has: page.locator(".pg-title") }).last();
    const title = opened.locator(".pg-title:focus");
    const open = async () => expect(opened.locator(".pg-wait")).toHaveCount(0);

    hold();
    await row(0).click();
    await expect(opened).toBeVisible();
    await box.focus();
    letGo();
    await open();
    await still(page);
    await expect(box).toBeFocused();

    // The next ones go to their title again, also pressed while another still opens, and when it is the open one.
    await row(1).click();
    await expect(title).toContainText(names[1]!.trim());
    hold();
    await row(2).click();
    await row(3).click();
    letGo();
    await expect(title).toContainText(names[3]!.trim());
    await open();
    await expect(title).toContainText(names[3]!.trim());
    await row(3).click();
    await expect(title).toContainText(names[3]!.trim());
    const top = await opened.locator(".pg-title").evaluate((el) => el.getBoundingClientRect().top);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top).toBeLessThan(900 * 0.8);

    // With a page open already: who goes on to the search box stays there.
    hold();
    await row(0).click();
    await box.focus();
    letGo();
    await expect(opened.locator(".pg-title")).toContainText(names[0]!.trim());
    await open();
    await still(page);
    await expect(box).toBeFocused();

    // One that fails says so under its own title.
    fail = true;
    await row(1).click();
    await expect(opened.getByRole("alert")).toBeVisible();
    await expect(title).toContainText(names[1]!.trim());

    // So does one that was followed from a page and is no row of this tab: its name is not known, its title is not empty.
    fail = false;
    await opened.getByRole("button", { name: "Try again" }).click();
    await open();
    const on = opened.locator("[data-link]").first();
    await expect(on).toBeVisible();
    fail = true;
    await on.click();
    await expect(opened.getByRole("alert")).toBeVisible();
    await expect(title).toHaveText(/\S/);
  });
}

test("in a mirror, an opened record says GigRadar owns it", async ({ page, serve }) => {
  await openWindow(page, await serve("mirror"));
  await ready(page);
  const signs = await everyLink(page);
  await openLink(page, signs[0]!.link);
  await expect(drawn(page)).toBeVisible();
  await expect(page.getByRole("note", { name: "Copy of GigRadar" })).toBeVisible();
  await openLink(page, signs.find((sign) => sign.kind === "evidence")!.link);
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
  await expect(page.getByRole("complementary", { name: /^(Source|Opened)$/ })).toBeVisible();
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
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Technologies", exact: true }).click();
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
      if (path === "#/record") await page.getByRole("table", { name: "Jobs" }).locator("tbody").getByRole("button").first().click();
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
  await page.goto(page.url().replace(/#.*$/, "") + "#/record?view=technologies");
  const techs = page.getByRole("table", { name: "Technologies" });
  await techs.getByRole("button", { name: "Sources" }).click();
  await page.getByRole("button", { name: "Only not yet" }).click();
  await expect(page).toHaveURL(/#\/record\?view=technologies&sort=-sources&only=not-yet$/);
  await page.reload();
  await expect(techs.getByRole("columnheader", { name: /Sources/ })).toHaveAttribute("aria-sort", "descending");
  await expect(page.getByRole("button", { name: "Only not yet" })).toHaveAttribute("aria-pressed", "true");
  for (const yes of await techs.locator("tbody tr td:last-child").allTextContents()) expect(yes).toContain("Not yet");
});

test("1280 wide: opening a job shows the 280 px list beside the opened page with no horizontal scroll (PANT-4043 & rt-82)", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWindow(page, await serve("demo"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  const jobs = page.getByRole("table", { name: "Jobs" });
  await jobs.locator("tbody").getByRole("button").first().click();
  const listCol = page.locator(".rec-list-col");
  const opened = page.locator("article.opened.pg");
  await expect(listCol).toBeVisible();
  await expect(opened).toBeVisible();
  await still(page);
  const listBox = (await listCol.boundingBox())!;
  const pageBox = (await opened.boundingBox())!;
  expect(listBox.width).toBeGreaterThanOrEqual(276);
  expect(listBox.width).toBeLessThanOrEqual(284);
  expect(listBox.x + listBox.width).toBeLessThanOrEqual(pageBox.x + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// The README's picture, from the made-up demo twin: SOSIA_PICTURES=1 npx playwright test -g "README picture".
test("README picture of the record", async ({ page, serve }) => {
  test.skip(!process.env.SOSIA_PICTURES, "only when SOSIA_PICTURES is set");
  await page.setViewportSize({ width: 1600, height: 820 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await openWindow(page, await serve("demo"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  await page.getByRole("table", { name: "Jobs" }).locator("tbody").getByRole("button").first().click();
  await expect(page.locator("article.opened.pg")).toBeVisible();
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

// ---------- rt-82: Record by job, project and technology (Brief G) ----------

test("rt-82 AC 1, 2, 3, 6, 7, 8: Jobs, Projects, Technologies, filters, opened Page, and held silence", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, await serve("record-career"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");

  // Default tab is Jobs, no piece open yet.
  await expect(page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Jobs", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("article.opened.pg")).toHaveCount(0);
  const jobs = page.getByRole("table", { name: "Jobs" });
  await expect(jobs).toBeVisible();

  // Held paper / held employer / held project never appear anywhere.
  const jobsText = await page.locator("main").innerText();
  expect(jobsText).not.toContain("Held client firm");
  expect(jobsText).not.toContain("Secret project");
  expect(jobsText).not.toContain("SECRET_HELD_RECORD_99");

  // AC 1 & Points 1, 3: Larkspur Maps (Senior software developer) shows formatted dates, 3 projects, first 3 technologies + "+6" (with accessible 9 technologies), 2 distinct sources, Yes.
  const larkRow = jobs.locator("tbody tr", { hasText: "Senior software developer" });
  await expect(larkRow).toContainText("Larkspur Maps");
  // One row per employer: its years are those of both roles there (finding 4 of the visual check).
  await expect(larkRow).toContainText("(2 roles)");
  await expect(larkRow).toContainText("Jan 2017 to Jun 2023");
  const larkCells = await larkRow.locator("td").allTextContents();
  expect(larkCells[0]).toBe("Jan 2017 to Jun 2023");
  expect(larkCells[1]).toBe("3 projects");
  expect(larkCells[2]).toContain("SQLite, Orderbase, TypeScript +6");
  expect(larkCells[2]).toContain("9 technologies");
  expect(larkCells[3]).toBe("2");
  expect(larkCells[4]).toBe("Yes");

  // AC 2: Thistledown Tools cited by 2 close resume versions counts as 1 source (not 2).
  const thistleRow = jobs.locator("tbody tr", { hasText: "Thistledown Tools" });
  await expect(thistleRow.locator("td").nth(3)).toHaveText("1");

  // AC 3: One source so far filter keeps Thistledown Tools and hides 2-source Larkspur Maps.
  await page.getByRole("button", { name: "One source so far" }).click();
  await expect(thistleRow).toBeVisible();
  await expect(larkRow).toHaveCount(0);

  // Empty filter state: combining Only taken in automatically + One source so far matches 0 jobs.
  await page.getByRole("button", { name: "Only taken in automatically" }).click();
  const emptyFilter = page.getByRole("region", { name: "Nothing matches this filter" });
  await expect(emptyFilter).toContainText("Only taken in automatically");
  await expect(emptyFilter).toContainText("One source so far");
  await emptyFilter.getByRole("button", { name: /Clear filter/i }).click();
  await expect(larkRow).toBeVisible();

  // AC 6: Open Larkspur Maps -> 280 px list beside opened Page; follow link to Print orders -> Back -> Close restores focus.
  await larkRow.getByRole("button").click();
  const listCol = page.locator(".rec-list-col");
  const opened = page.locator("article.opened.pg");
  await expect(listCol).toBeVisible();
  await expect(opened).toBeVisible();
  const listBox = (await listCol.boundingBox())!;
  expect(listBox.width).toBeGreaterThanOrEqual(276);
  expect(listBox.width).toBeLessThanOrEqual(284);
  await expect(listCol.locator("button[aria-current='true']")).toContainText("Senior software developer");
  await expect(listCol.locator("button[aria-current='true']")).toContainText("Jan 2017 to Jun 2023");
  await expect(opened).not.toContainText("Secret project");

  // Point 5: Print orders' "?" mark explains that its tie to this job waits for your yes (hover, focus, and screen reader).
  const printLine = opened.locator("li.pg-line", { hasText: "Print orders" }).first();
  const tieMark = printLine.getByRole("img", { name: "that it belongs to this job waits for your yes" });
  await expect(tieMark).toBeVisible();
  await tieMark.hover();
  await expect(tieMark.locator(".mk-tip-box")).toBeVisible();
  await expect(tieMark.locator(".mk-tip-box")).toHaveText("that it belongs to this job waits for your yes");
  await tieMark.focus();
  await expect(tieMark).toBeFocused();
  await expect(tieMark.locator(".mk-tip-box")).toBeVisible();

  // Point 2: Every visible text element on the Record screen (including the 280 px list beside the opened page) uses a token font.
  const badFonts = await page.evaluate(() => {
    const allowed = /^"?Alegreya(?:\s+Sans)?"?(?:,|$)/i;
    const faults: string[] = [];
    const root = document.querySelector("main") ?? document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if (!node.textContent || !node.textContent.trim()) continue;
      const el = node.parentElement;
      if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      if (!allowed.test(cs.fontFamily.trim())) {
        faults.push(`${el.tagName.toLowerCase()}.${el.className}: ${cs.fontFamily} ("${node.textContent.trim().slice(0, 30)}")`);
      }
    }
    return faults;
  });
  expect(badFonts).toEqual([]);

  await opened.getByRole("button", { name: /^Close/ }).click();
  await expect(opened).toHaveCount(0);
  await expect(jobs.locator("tbody tr", { hasText: "Senior software developer" }).getByRole("button")).toBeFocused();

  // Projects tab: Print orders shows Larkspur Maps + Tansy & Rook, Feb 2020 to Aug 2022, first 3 technologies, 2 sources, Yes.
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Projects", exact: true }).click();
  const projects = page.getByRole("table", { name: "Projects" });
  const printRow = projects.locator("tbody tr", { hasText: "Print orders" });
  await expect(printRow).toContainText("Larkspur Maps");
  await expect(printRow).toContainText("Tansy & Rook");
  await expect(printRow).toContainText("Feb 2020 to Aug 2022");
  await expect(printRow).toContainText("SQLite, Orderbase, TypeScript");
  await expect(printRow).toContainText("3 technologies");
  await expect(projects).not.toContainText("Secret project");
  await printRow.getByRole("button").click();
  await expect(page.locator("article.opened.pg")).toContainText("Print orders");
  await page.locator("article.opened.pg").getByRole("button", { name: /^Close/ }).click();

  // AC 3 & AC 8: Technologies tab shows Orderbase taken in automatically (Not yet + Taken in), SQLite with "and 1 more" and no "since".
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Technologies", exact: true }).click();
  const techs = page.getByRole("table", { name: "Technologies" });
  const orderbaseRow = techs.locator("tbody tr", { hasText: "Orderbase" });
  await expect(orderbaseRow).toContainText("Not yet");
  await expect(orderbaseRow).toContainText("Taken in");
  const sqliteRow = techs.locator("tbody tr", { hasText: "SQLite" });
  await expect(sqliteRow).toContainText("and 1 more");
  expect(await sqliteRow.innerText()).not.toMatch(/\bsince\b/i);

  // Sort by level stays available on Technologies; Level / Proof / Last used appear on opened Page.
  await page.getByRole("button", { name: /Sort by level/i }).click();
  await expect(techs.locator("tbody tr").first()).toContainText("SQLite");
  await sqliteRow.getByRole("button").click();
  await expect(page.locator("article.opened.pg")).toContainText("Level: Expert");
  await page.locator("article.opened.pg").getByRole("button", { name: /^Close/ }).click();

  // Filter Only taken in automatically on Technologies shows Orderbase and hides SQLite.
  await page.getByRole("button", { name: "Only taken in automatically" }).click();
  await expect(techs.locator("tbody tr", { hasText: "Orderbase" })).toBeVisible();
  await expect(techs.locator("tbody tr", { hasText: "SQLite" })).toHaveCount(0);
});

test("rt-82 AC 4: old addresses view=roles, view=employers and view=skills redirect in place", async ({ page, serve }) => {
  await openWindow(page, await serve("record-career"));
  await ready(page);
  const base = page.url().replace(/#.*$/, "");

  await page.goto(`${base}#/record?view=roles&only=one-source`);
  await expect(page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Jobs", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("table", { name: "Jobs" })).toBeVisible();
  await expect(page).toHaveURL(/#\/record\?view=jobs&only=one-source$/);

  await page.goto(`${base}#/record?view=employers`);
  await expect(page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Jobs", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/#\/record\?view=jobs$/);

  await page.goto(`${base}#/record?view=skills`);
  await expect(page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Technologies", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("table", { name: "Technologies" })).toBeVisible();
  await expect(page).toHaveURL(/#\/record\?view=technologies$/);
});

/** 60 jobs in Record, and its button for the rest. */
async function sixty(page: Page, served: Served): Promise<{ rows: Locator; showMore: Locator }> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, served);
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  return { rows: page.getByRole("table", { name: "Jobs" }).locator("tbody tr"), showMore: page.getByRole("button", { name: "Show more" }) };
}

test("rt-82 AC 5: 60 jobs show 50 first, and Show more", async ({ page, serve }) => {
  const { rows, showMore } = await sixty(page, await serve("record-60"));
  await expect(rows).toHaveCount(50);
  await expect(showMore).toBeVisible();
});

test("rt-82 AC 5: Show more loads all 60", async ({ page, serve }) => {
  const { rows, showMore } = await sixty(page, await serve("record-60"));
  await showMore.click();
  await expect(rows).toHaveCount(60);
});

test("rt-82 AC 5: Show more moves the focus to row 51", async ({ page, serve }) => {
  const { rows, showMore } = await sixty(page, await serve("record-60"));
  await showMore.click();
  await expect(rows.nth(50).getByRole("button")).toBeFocused();
});

test("rt-82 states: empty twin, nothing-found search, and load error with Try again", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, await serve("empty"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  await expect(page.getByRole("region", { name: "No jobs" })).toContainText("No jobs to show here. That does not mean there were none.");
  await expect(page.getByRole("link", { name: "Add a paper" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Tell your twin about it" })).toBeVisible();

  // Nothing found search never says no.
  const box = page.getByRole("searchbox", { name: "Search the twin" });
  await box.fill("quantum telepathy");
  await box.press("Enter");
  await expect(page.getByRole("region", { name: "Nothing found" })).toContainText("Nothing on file about quantum telepathy. That does not mean no.");
  await page.getByRole("button", { name: "Back to everything" }).click();

  // Error state on /api/facts -> 500, Try again recovers.
  let fail = true;
  await page.route("**/api/facts*", async (route) => {
    if (fail) return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "internal", message: "boom" } }) });
    return route.continue();
  });
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Projects", exact: true }).click();
  const alert = page.locator(".rec-err[role='alert']");
  await expect(alert).toContainText("Could not be read");
  await expect(alert).toContainText("Nothing was changed.");
  fail = false;
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("region", { name: "No projects" })).toBeVisible();
});

test("rt-82 copy of GigRadar: single top banner with Make it my own, not repeated inside opened Page", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, await serve("mirror"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  const banner = page.getByRole("note", { name: "Copy of GigRadar" });
  await expect(banner).toHaveCount(1);
  await expect(banner.getByRole("link", { name: "Make it my own" })).toHaveAttribute("href", "#/settings#own-records");
  await page.getByRole("table", { name: "Jobs" }).locator("tbody").getByRole("button").first().click();
  const opened = page.locator("article.opened.pg");
  await expect(opened).toBeVisible();
  await expect(opened.locator(".pg-mirror")).toHaveCount(0);
  await expect(page.getByRole("note", { name: "Copy of GigRadar" })).toHaveCount(1);
});

test("rt-82 keyboard-only walkthrough and reduced motion", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openWindow(page, await serve("record-career"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");

  // Reduced motion sets --mo-touch to 0 (0s/0ms) and --mo-press to 1.
  const motion = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return { touch: style.getPropertyValue("--mo-touch").trim(), press: style.getPropertyValue("--mo-press").trim() };
  });
  expect(motion.touch).toMatch(/^0m?s$/);
  expect(motion.press).toBe("1");

  // Keys: Tab to the next view, Enter picks it, and back again; then a filter, Enter to open, Escape back to the row.
  const show = page.getByRole("group", { name: "Show" });
  const jobsTab = show.getByRole("button", { name: "Jobs", exact: true });
  const projectsTab = show.getByRole("button", { name: "Projects", exact: true });
  await jobsTab.focus();
  await page.keyboard.press("Tab");
  await expect(projectsTab).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("table", { name: "Projects" })).toBeVisible();
  await expect(projectsTab).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("table", { name: "Jobs" })).toBeVisible();

  const filterBtn = page.getByRole("button", { name: "One source so far" });
  await filterBtn.focus();
  await page.keyboard.press("Space");
  await expect(filterBtn).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Space");
  await expect(filterBtn).toHaveAttribute("aria-pressed", "false");

  const firstRowBtn = page.getByRole("table", { name: "Jobs" }).locator("tbody").getByRole("button").first();
  await firstRowBtn.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("article.opened.pg")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("article.opened.pg")).toHaveCount(0);
  await expect(page.getByRole("table", { name: "Jobs" }).locator("tbody").getByRole("button").first()).toBeFocused();
});

for (const vp of [
  { width: 1440, height: 900, mode: "split" },
  { width: 1100, height: 850, mode: "inline" },
  { width: 390, height: 844, mode: "blocks" },
  { width: 320, height: 760, mode: "blocks" },
] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`rt-82 ${vp.width}px ${scheme}: layout (${vp.mode}), zero overflow, targets and axe`, async ({ page, serve }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.emulateMedia({ colorScheme: scheme });
      await openWindow(page, await serve("record-career"));
      await ready(page);
      await page.goto(page.url().replace(/#.*$/, "") + "#/record");

      if (vp.mode === "blocks") {
        await expect(page.locator(".rec-block").first()).toBeVisible();
        await page.locator(".rec-block-btn").first().click();
        await expect(page.locator(".rec-block-open article.opened.pg")).toBeVisible();
      } else if (vp.mode === "inline") {
        // At 1100px Technologies column folds into first cell and opening opens an inline row.
        await expect(page.locator("th.col-fold-1")).toBeHidden();
        await page.getByRole("table", { name: "Jobs" }).locator("tbody").getByRole("button").first().click();
        await expect(page.locator("tr.rec-inline-row article.opened.pg")).toBeVisible();
      } else {
        await page.getByRole("table", { name: "Jobs" }).locator("tbody").getByRole("button").first().click();
        await expect(page.locator(".rec-split article.opened.pg")).toBeVisible();
      }

      await still(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow).toBe(false);

      if (vp.width <= 390) {
        // Point 4: on a phone, the search field and its Search button stand in one row, Only stays on the line of its select, and tabs are not pushed down further.
        const qBox = (await page.locator("#find-q").boundingBox())!;
        const searchBtnBox = (await page.locator(".find-row button[type='submit']").boundingBox())!;
        const onlyLabelBox = (await page.locator("label[for=find-kind]").boundingBox())!;
        const onlySelectBox = (await page.getByLabel("Only", { exact: true }).boundingBox())!;
        const tabsBox = (await page.locator(".rec-root .tabs").boundingBox())!;
        expect(Math.abs(qBox.y + qBox.height / 2 - (searchBtnBox.y + searchBtnBox.height / 2))).toBeLessThan(4);
        expect(qBox.x + qBox.width).toBeLessThanOrEqual(searchBtnBox.x + 1);
        expect(Math.abs(onlyLabelBox.y + onlyLabelBox.height / 2 - (onlySelectBox.y + onlySelectBox.height / 2))).toBeLessThan(4);
        expect(onlySelectBox.y).toBeGreaterThanOrEqual(qBox.y + qBox.height - 1);
        expect(tabsBox.y).toBeLessThanOrEqual(270);

        const shortButtons = await page.evaluate(() => {
          const bad: string[] = [];
          for (const el of Array.from(document.querySelectorAll<HTMLElement>(".rec-root .tab, .rec-filter, .rec-block-btn"))) {
            if (el.offsetParent === null) continue;
            const r = el.getBoundingClientRect();
            if (r.height < 43.5) bad.push(`${el.textContent?.trim()}:${Math.round(r.height)}`);
          }
          return bad;
        });
        expect(shortButtons).toEqual([]);
      }

      // Point 2: every visible text element on the screen uses a token font at every viewport & theme.
      const nonTokenFonts = await page.evaluate(() => {
        const allowed = /^"?Alegreya(?:\s+Sans)?"?(?:,|$)/i;
        const faults: string[] = [];
        const root = document.querySelector("main") ?? document.body;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) {
          if (!node.textContent || !node.textContent.trim()) continue;
          const el = node.parentElement;
          if (!el) continue;
          const cs = getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden") continue;
          if (!allowed.test(cs.fontFamily.trim())) {
            faults.push(`${el.tagName.toLowerCase()}.${el.className}: ${cs.fontFamily}`);
          }
        }
        return faults;
      });
      expect(nonTokenFonts).toEqual([]);

      // Opening content can start its own fade after the initial layout checks.
      await still(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  }
}

test("rt-82 200% text size at 1440px reflows to blocks with zero horizontal scroll and zero serious axe issues", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, await serve("record-career"));
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record");
  await expect(page.getByRole("table", { name: "Jobs" })).toBeVisible();

  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expect(page.locator(".rec-block").first()).toBeVisible();
  await page.locator(".rec-block-btn").first().click();
  await expect(page.locator(".rec-block-open article.opened.pg")).toBeVisible();
  await still(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
});

test("rt-82 going back to a page shows the link it was left by, and an opened title has room above it", async ({ page, serve }) => {
  await openWindow(page, await serve("record-career"));
  await ready(page);
  for (const width of [1180, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(page.url().replace(/#.*$/, "") + "#/record?view=projects");
    await page.goto(page.url().replace(/#.*$/, "") + "#/record");
    const opened = page.locator("article.opened.pg"), blocks = page.locator(".rec-block-btn");
    await (width === 390 ? blocks : page.getByRole("table", { name: "Jobs" }).getByRole("button").filter({ hasText: /\w/ })).last().click();
    const title = opened.getByRole("heading").first();
    await expect(title).toBeFocused();
    await expect(title).toBeInViewport();
    expect((await title.boundingBox())!.y).toBeGreaterThan(4);
    const link = opened.locator("[data-link]").last(), to = await link.getAttribute("data-link");
    await link.click();
    await expect(opened.locator(`[data-link="${to}"]`)).toHaveCount(0);
    await page.keyboard.press("Escape");
    const back = opened.locator(`[data-link="${to}"]`).first();
    await expect(back).toBeFocused();
    await expect(back).toBeInViewport();
    const box = (await back.boundingBox())!;
    expect(box.y + box.height).toBeLessThan(844 - 62);
  }
});

// ---------- rt-104: Certificates in Record (Brief G) ----------

const certificates = (page: Page) => page.getByRole("table", { name: "Certificates" });
async function toCertificates(page: Page): Promise<void> {
  await ready(page);
  await page.goto(page.url().replace(/#.*$/, "") + "#/record?view=certificates");
}
/** Nothing of the held paper: not its name, its giver, its number, its years, and not how many are held. */
const HELD_CERT = /SECRET_HELD|Ember Guild|EG-4471|2018|2021-02|Feb 2021|\d+ held/;

test("rt-104: every state of a certificate, in the list and on its page", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, await serve("record-certificates"));
  await toCertificates(page);
  const row = (name: string) => certificates(page).getByRole("row", { name: new RegExp(name) });
  const said = async (name: string) => (await row(name).locator("td").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  // Said in short in each row, and what it means once above them (finding 21 of the visual check).
  const none = "no paper";
  await expect(page.locator("main").getByText(/the certificate itself is not on file/i)).toHaveCount(1);

  await expect(certificates(page).getByRole("button", { name: "Ledgerline 4 certificates" })).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".rec-group-btn")).toHaveCount(1);
  expect(await said("Orderbase Administrator 4")).toEqual(["4", "Ledgerline", "May 2023", "May 2035", "2", "Yes"]);
  expect(await said("Orderbase Basics")).toEqual(["Not on file", "Ledgerline", "Not on file", "Not on file", `1 ${none}`, "? Not yet"]);
  expect(await said("Ledger closing v2")).toEqual(["2", "Ledgerline", "Mar 2019", "Ran out Mar 2022", `1 ${none}`, "Yes"]);
  expect(await said("First aid")).toEqual(["Not on file", "Not on file", "Not on file", "Not on file", `1 ${none}`, "? Not yet"]);
  expect(await said("Ferry radio")).toEqual(["Not on file", "Gullwing Ferries", "2016", "Not on file", `Your own word ${none}`, "Yes"]);
  expect(await said("Kiln firing")).toEqual(["Not shown", "Not shown", "Not shown", "Not shown", "1 paper held, not shown", "? Not yet"]);
  expect((await said("Harbour safety 4"))[0]).toBe("Version 4 or 5: which one?");

  // No answer the window was given says more than the window does.
  const answers = await page.evaluate(async () => {
    const headers = { authorization: `Bearer ${sessionStorage.getItem("sosia-key")}` };
    const list = await (await fetch("/api/facts?kind=certification&order=name", { headers })).json();
    const kiln = list.items.find((item: { name: string }) => item.name === "Kiln firing");
    return [kiln, await (await fetch(`/api/opened/${kiln.link.split("/").at(-1)}`, { headers })).json()].map((one) => JSON.stringify(one));
  });
  for (const answer of answers) expect(answer).not.toMatch(HELD_CERT);

  const pageOf = async (name: string) => {
    await page.locator(".rec-list-btn, .rec-row-btn").filter({ hasText: name }).click();
    const opened = page.locator("article.opened.pg");
    await expect(opened.getByRole("heading").first()).toContainText(name);
    await expect(opened.getByText(/Where it is written|only your own word/).first()).toBeVisible();
    return opened;
  };
  let opened = await pageOf("Orderbase Administrator 4");
  await expect(opened).not.toContainText("certificate itself");
  await expect(opened).toContainText("Earned May 2023, runs out May 2035, from Ledgerline, number LL-2041");
  await opened.getByRole("button", { name: /orderbase-administrator-4\.txt, line 4/ }).click();
  await opened.getByRole("button", { name: "Open the paper" }).click();
  await expect(source(page)).toContainText("Orderbase Administrator 4");
  await page.keyboard.press("Escape");

  opened = await pageOf("Kiln firing");
  await expect(opened).toContainText("The certificate itself is held, not shown.");
  await expect(opened.getByRole("link", { name: /Add it/ })).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toMatch(HELD_CERT);
  expect(await page.locator("main").innerHTML()).not.toMatch(HELD_CERT);

  opened = await pageOf("Ferry radio");
  await expect(opened).toContainText(/You said yes · only your own word/i);

  // Add it only names the certificate on Add.
  await opened.getByRole("link", { name: "Add it: Ferry radio" }).click();
  await expect(page.getByText("For the certificate “Ferry radio”: choose its file here.")).toBeVisible();
});

test("rt-104: which version is asked on its page and its card, and after the answer the name carries it", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, await serve("record-certificates"));
  await toCertificates(page);
  await certificates(page).getByRole("button", { name: "Harbour safety 4" }).click();
  const opened = page.locator("article.opened.pg");
  await expect(opened.getByRole("heading", { name: "Version 4 or 5: which one?" })).toBeVisible();
  await expect(opened.getByRole("button", { name: "Choose Harbour safety 5" })).toBeVisible();
  await opened.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "Version 4 or 5: which one?" }).first().click();
  await expect(page).toHaveURL(/#\/waiting\?card=s\d+$/);
  await page.getByRole("button", { name: /Harbour safety 5/ }).or(page.getByRole("radio", { name: /Harbour safety 5/ })).first().click();
  await expect(page.getByText(/which version/i)).toHaveCount(0);
  await toCertificates(page);
  await expect(certificates(page).getByRole("button", { name: "Harbour safety 5" })).toBeVisible();
  await expect(certificates(page).getByRole("row", { name: /Harbour safety 5/ }).locator("td").first()).toHaveText("5");
  await expect(page.getByText(/which one/)).toHaveCount(0);
});

test("rt-104: keys alone open and close a group, a certificate and its paper, with less motion", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openWindow(page, await serve("record-certificates"));
  await toCertificates(page);
  const group = page.getByRole("button", { name: "Ledgerline 4 certificates" });
  await group.focus();
  await page.keyboard.press("Enter");
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(group).toBeFocused();
  await expect(page.getByRole("button", { name: "Orderbase Basics" })).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(group).toHaveAttribute("aria-expanded", "true");
  const moves = await page.locator("tbody.mo-appear").evaluate((el) => ({ name: getComputedStyle(el).animationName, time: getComputedStyle(el).animationDuration }));
  expect(Number.parseFloat(moves.time)).toBeLessThanOrEqual(0.12);
  await page.keyboard.press("Tab");
  const first = certificates(page).getByRole("button", { name: "Ledger closing v2" });
  await expect(first).toBeFocused();
  await page.keyboard.press("Enter");
  const opened = page.locator("article.opened.pg");
  await expect(opened.getByRole("link", { name: "Add it: Ledger closing v2" })).toBeVisible();
  await opened.getByRole("link", { name: "Add it: Ledger closing v2" }).focus();
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  await expect(first).toBeFocused();

  // Closed stays closed for the visit: another tab and back.
  await group.press("Enter");
  await page.getByRole("button", { name: "Projects", exact: true }).press("Enter");
  await page.getByRole("button", { name: "Certificates", exact: true }).press("Enter");
  await expect(group).toHaveAttribute("aria-expanded", "false");
});

test("rt-104: a copy reads the same and asks for nothing; empty and failed say what happened", async ({ page, serve }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWindow(page, await serve("record-certificates-mirror"));
  await toCertificates(page);
  await expect(certificates(page)).toContainText("Version 4 or 5: which one?");
  await certificates(page).getByRole("button", { name: "Orderbase Basics" }).click();
  await expect(page.locator("article.opened.pg")).toContainText("The certificate itself is not on file.");
  await expect(page.getByRole("link", { name: /Add it|which one|Answer on the card/ })).toHaveCount(0);

  await openWindow(page, await serve("empty"));
  await toCertificates(page);
  await expect(page.getByRole("heading", { name: "No certificates to show" })).toBeVisible();

  let fail = true;
  await page.route("**/api/facts?*", (route) => (fail ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"internal","message":"x"}}' }) : route.continue()));
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Nothing was changed.");
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "No certificates to show" })).toBeVisible();
});

for (const width of [1440, 1100, 390, 320] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`rt-104 ${width}px ${scheme}: every opened state fits, targets are large enough, axe finds nothing`, async ({ page, serve }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: scheme });
      await openWindow(page, await serve("record-certificates"));
      await toCertificates(page);
      const open = page.locator(width < 1100 ? ".rec-block-btn" : ".rec-row-btn, .rec-list-btn");
      await expect(open).toHaveCount(8);
      const check = async (state: string) => {
        await still(page);
        const faults = await page.evaluate((least) => {
          const out: string[] = [];
          if (document.documentElement.scrollWidth > window.innerWidth) out.push(`sideways: ${document.documentElement.scrollWidth}`);
          for (const el of document.querySelectorAll<HTMLElement>(".rec-root :is(a, button, h2, h3, p, td, th, dd, span)")) {
            const box = el.getBoundingClientRect();
            if (!box.width || el.closest(".visually-hidden")) continue;
            if (box.right > window.innerWidth + 1 || box.left < -1) out.push(`cut off: ${el.className} ${el.textContent?.slice(0, 30)}`);
            if (el.matches(".rec-group-btn, .rec-which, .pg-paper .lk") && Math.min(box.height, box.width) < least - 0.5) out.push(`small: ${el.className} ${Math.round(box.width)}x${Math.round(box.height)}`);
          }
          return out;
        }, width < 1100 ? 44 : 24);
        expect(faults, state).toEqual([]);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), state).toEqual([]);
      };
      await check("list");
      for (const name of ["Orderbase Administrator 4", "Orderbase Basics", "Kiln firing", "Ferry radio", "Harbour safety 4"]) {
        await open.filter({ hasText: name }).click();
        await expect(page.locator("article.opened.pg").getByRole("heading").first()).toContainText(name.replace("Harbour safety 4", "Harbour safety"));
        // The dates come with the page itself; before them only its name stands there.
        await expect(page.locator("article.opened.pg .pg-when")).toBeVisible();
        await check(name);
        await page.keyboard.press("Escape");
        await expect(page.locator("article.opened.pg")).toHaveCount(0);
      }
      if (width === 1440) {
        await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
        await expect(page.locator(".rec-block-group-head")).toBeVisible();
        await check("text at 200 %");
      }
    });
  }
}

// ---------- A certificate the owner types in (rt-103, PANT-4899) ----------
const TYPED_NUMBER = "TW-7781-Q";
/** Set to a folder to keep a picture of every state at every size. */
const PICTURES = process.env["SOSIA_PICTURES"];

/** One state at 1440 and 390 in both colours, then 320, 1100 and with text twice as big. */
async function typedAtEverySize(page: Page, state: string): Promise<void> {
  const before = page.viewportSize()!;
  const picture = async (name: string) => void (PICTURES && (await page.screenshot({ path: `${PICTURES}/${state}-${name}.png`, fullPage: true })));
  const fits = async (where: string) => {
    const wrong = () =>
      page.evaluate(() => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) out.push(`sideways scroll ${document.documentElement.scrollWidth}`);
        for (const el of document.querySelectorAll<HTMLElement>(".cf *")) {
          const box = el.getBoundingClientRect(), style = getComputedStyle(el);
          if (!box.width || !el.innerText?.trim()) continue;
          if (box.right > window.innerWidth + 1 || box.left < -1) out.push(`off screen: ${el.className || el.tagName}`);
          if (style.overflowX !== "visible" && style.display !== "inline" && el.scrollWidth > el.clientWidth + 1) out.push(`cut: ${el.className || el.tagName}`);
        }
        return out;
      });
    await expect.poll(wrong, { message: where, timeout: 3_000 }).toEqual([]);
  };
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      await still(page);
      const where = `${state}, ${size.width}, ${theme}`;
      await fits(where);
      const small = await page.locator(".cf button, .cf input").evaluateAll((all) => all.map((el) => ({ says: el.textContent, height: el.getBoundingClientRect().height })).filter((one) => one.height < 43.5));
      expect(small, where).toEqual([]);
      expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`), where).toEqual([]);
      await picture(`${size.width}-${theme}`);
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  for (const width of [320, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await still(page);
    await fits(`${state}, ${width}`);
    await picture(`${width}-light`);
  }
  await page.evaluate(() => void (document.documentElement.style.fontSize = "200%"));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await fits(`${state}, ${width}, text at 200 %`);
    await picture(`${width}-text200`);
  }
  await page.evaluate(() => void (document.documentElement.style.fontSize = ""));
  await page.setViewportSize(before);
}

const onCertificates = async (page: Page, served: Served) => {
  await openWindow(page, served);
  await ready(page);
  await page.goto(`${new URL(served.url).origin}/#/record?view=certificates`);
  await expect(page.getByRole("button", { name: "Type one in" })).toBeVisible();
};
const typed = (page: Page) => page.locator(".cf");
const field = (page: Page, name: RegExp) => typed(page).getByRole("textbox", { name });
const datePart = (page: Page, side: "From" | "Until", part: string) => typed(page).getByRole("group", { name: new RegExp(`^${side}`) }).getByRole("textbox", { name: part });
const press = (page: Page, name: string) => typed(page).getByRole("button", { name, exact: true }).click();
const onFile = (page: Page, name: string) => typed(page).getByRole("heading", { name: `${name} is on file.` });

test("rt-103: a certificate is typed in: empty, only the name, saved, on file already, another date", async ({ page, serve }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await onCertificates(page, await serve("record-certificates"));
  const opener = page.getByRole("button", { name: "Type one in" });

  await opener.click();
  await expect(typed(page).getByRole("heading", { name: "Type a certificate" })).toBeFocused();
  for (const box of await typed(page).getByRole("textbox").all()) await expect(box).toHaveValue("");
  await typedAtEverySize(page, "cert-empty");

  await field(page, /^Name/).fill("Rope splicing");
  await press(page, "Save");
  await expect(onFile(page, "Rope splicing")).toBeFocused();
  await expect(typed(page).getByText("your own word")).toBeVisible();
  await expect(typed(page).locator("dd")).toHaveText(["not on file", "not on file", "not on file", "not on file"]);
  await expect(page.getByRole("button", { name: "Rope splicing", exact: true })).toBeVisible();
  await typedAtEverySize(page, "cert-only-name");

  const full = async (from: string) => {
    await field(page, /^Name/).fill("Orderbase Basics");
    await field(page, /^Given by/).fill("Gullwing");
    await field(page, /^Version/).fill("4");
    await datePart(page, "From", "Year").fill(from);
  };
  await press(page, "Type another");
  await full("2011");
  await field(page, /^Number/).fill(TYPED_NUMBER);
  await typedAtEverySize(page, "cert-year-only");
  await press(page, "Save");
  await expect(onFile(page, "Orderbase Basics 4")).toBeFocused();
  await expect(page.locator("body")).not.toContainText(TYPED_NUMBER);
  expect(page.url()).not.toContain(TYPED_NUMBER);
  await typedAtEverySize(page, "cert-saved");

  // The same again: no second one, and the one on file opens.
  await press(page, "Type another");
  await full("2011");
  await press(page, "Save");
  await expect(typed(page).getByRole("alert")).toContainText("This one is on file already.");
  await expect(typed(page).getByRole("button", { name: "Open it" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Orderbase Basics 4", exact: true })).toHaveCount(1);
  await typedAtEverySize(page, "cert-exists");
  await press(page, "Open it");
  await expect(page.getByRole("article", { name: "Orderbase Basics 4" })).toBeVisible();
  await page.getByRole("button", { name: /^Close/ }).first().click();

  await press(page, "Change date or number");
  await expect(datePart(page, "From", "Year")).toBeFocused();
  await datePart(page, "From", "Year").fill("2015");
  await press(page, "Save");
  await expect(onFile(page, "Orderbase Basics 4")).toBeFocused();
  await expect(page.getByRole("button", { name: "Orderbase Basics 4", exact: true })).toHaveCount(2);

  await page.goto(page.url().replace(/#.*/, "#/timeline"));
  await expect(page.locator("main")).toContainText("Orderbase Basics 4");
  await expect(page.locator("main")).toContainText("2011");
});

test("rt-103: not saved, a year that cannot be read, and what was typed stays", async ({ page, serve }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await onCertificates(page, await serve("record-certificates"));
  await page.getByRole("button", { name: "Type one in" }).click();
  await field(page, /^Name/).fill("Orderbase Basics 9");
  await datePart(page, "From", "Year").fill("20111");
  await field(page, /^Number/).fill(TYPED_NUMBER);
  await press(page, "Save");
  await expect(datePart(page, "From", "Year")).toBeFocused();
  await expect(typed(page).getByText("Use four digits, like 2011.", { exact: true })).toBeVisible();
  await expect(typed(page).getByRole("alert")).not.toContainText(TYPED_NUMBER);
  await typedAtEverySize(page, "cert-bad-year");

  await datePart(page, "From", "Year").fill("2011");
  await page.route("**/api/certificate", (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"internal","message":"x"}}' }), { times: 1 });
  await press(page, "Try again");
  await expect(typed(page).getByRole("alert")).toContainText("Sosia could not save that. Your twin did not change");
  await typedAtEverySize(page, "cert-not-saved");

  // Left and opened again.
  await page.goto(page.url().replace(/#.*/, "#/timeline"));
  await page.goto(page.url().replace(/#.*/, "#/record?view=certificates"));
  await expect(field(page, /^Name/)).toHaveValue("Orderbase Basics 9");
  await expect(field(page, /^Number/)).toHaveValue(TYPED_NUMBER);
  await press(page, "Try again");
  await expect(onFile(page, "Orderbase Basics 9")).toBeFocused();
});

test("rt-103: with keys alone, in reading order; Escape closes one layer; less motion only fades", async ({ page, serve }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await onCertificates(page, await serve("record-certificates"));
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { moved: string[] }).moved = []);
    document.addEventListener("animationstart", (e) => {
      const el = e.target as HTMLElement;
      if (!el.closest(".cf")) return;
      for (const a of el.getAnimations()) for (const frame of (a.effect as KeyframeEffect).getKeyframes()) if (Object.keys(frame).some((k) => !["offset", "computedOffset", "easing", "composite", "opacity"].includes(k))) seen.push((a as CSSAnimation).animationName);
    });
  });
  const opener = page.getByRole("button", { name: "Type one in" });
  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(typed(page).getByRole("heading", { name: "Type a certificate" })).toBeFocused();
  const order: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    order.push(await page.evaluate(() => (document.activeElement as HTMLElement).getAttribute("data-cf") ?? document.activeElement!.textContent ?? ""));
  }
  expect(order).toEqual(["name", "issuer", "version", "fromY", "fromM", "fromD", "toY", "toM", "toD", "number", "save", "Cancel"]);
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await expect(typed(page).locator("form")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Rope splicing");
  await page.keyboard.press("Enter");
  await expect(onFile(page, "Rope splicing")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as { moved: string[] }).moved)).toEqual([]);
});

test("rt-103: a copy says why it cannot write", async ({ page, serve }) => {
  await onCertificates(page, await serve("record-certificates-mirror"));
  await page.getByRole("button", { name: "Type one in" }).click();
  await expect(typed(page).getByText("This twin is a copy of what GigRadar holds", { exact: false })).toBeVisible();
  await expect(typed(page).getByRole("button", { name: "Save" })).toBeDisabled();
  await typedAtEverySize(page, "cert-copy");
});

test("rt-103: one on file already is never a dead end, and what was typed is taken back with Undo", async ({ page, serve }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await onCertificates(page, await serve("record-certificates"));
  const rows = (name: string) => page.getByRole("button", { name, exact: true });
  await page.getByRole("button", { name: "Type one in" }).click();
  // One with nothing to tell apart, and one whose paper is held: both offer the same.
  const offered: string[] = [];
  for (const name of ["First aid", "Kiln firing"]) {
    await field(page, /^Name/).fill(name);
    await datePart(page, "From", "Year").fill("2015");
    await field(page, /^Number/).fill("AB-2");
    await datePart(page, "From", "Year").press("Enter");
    await expect(typed(page).getByRole("alert")).toContainText("This one is on file already.");
    offered.push((await typed(page).getByRole("alert").innerText()).replaceAll(name, "…"));
    if (name === "First aid") await typedAtEverySize(page, "cert-exists-another");
    await press(page, "This is another one");
    await expect(onFile(page, name)).toBeFocused();
    await expect(rows(name)).toHaveCount(2);
    await press(page, "Undo");
    await expect(typed(page).getByRole("heading", { name: `Removed. ${name} is no longer on file.` })).toBeFocused();
    await expect(rows(name)).toHaveCount(1);
    if (name === "First aid") await typedAtEverySize(page, "cert-undone");
    await press(page, "Type another");
  }
  expect(new Set(offered).size).toBe(1);
});
