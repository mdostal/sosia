// Where the owner's papers disagree: asked on Home three at a time, and at the top of the page it is about
// (rt-83, PANT-4879), in the real window on one made-up twin (e2e/questions.ts).
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

import { openWindow, still, test, type Served } from "./fixture.ts";

/** Set to a folder to keep a picture of every state at every size. */
const PICTURES = process.env["SOSIA_PICTURES"];
const ANSWER = "**/api/career-cards/answer-question";
const SIZES = [
  { name: "1440", width: 1440, height: 900 },
  { name: "390", width: 390, height: 844 },
] as const;

const block = (page: Page): Locator => page.getByRole("region", { name: "Your sources disagree" });
const question = (page: Page, about: string): Locator => page.locator("section.qb:visible", { has: page.getByRole("heading", { name: `Which one is right? — ${about}` }) });

/** One stands whole and the others are a line each (rt-87): this one is opened. */
async function opened(page: Page, line: string | RegExp): Promise<void> {
  await block(page).locator(".home-q-line").getByRole("button", { name: line }).click();
}

async function openHome(page: Page, served: Served): Promise<void> {
  await openWindow(page, served);
  await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
}

async function openHomeAgain(page: Page): Promise<void> {
  await page.goto(`${new URL(page.url()).origin}/#/`);
  await page.reload();
  await expect(block(page)).toBeVisible();
}

/** The address of the page a question is about, opened directly. */
async function openPage(page: Page, served: Served, name: string): Promise<Locator> {
  await page.goto(`${new URL(served.url).origin}/#/timeline?open=${encodeURIComponent(served.links![name]!)}`);
  const article = page.getByRole("article", { name });
  await expect(article.getByRole("heading", { name, exact: true }).first()).toBeVisible();
  return article;
}

async function fits(page: Page, where: string): Promise<void> {
  // The chart measures itself again after a new width: what is still wrong then is wrong.
  const wrong = () =>
    page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth) out.push(`sideways scroll ${document.documentElement.scrollWidth}`);
    for (const el of document.querySelectorAll<HTMLElement>(".home *, article.opened *")) {
      const box = el.getBoundingClientRect(), style = getComputedStyle(el);
      if (!box.width || el.closest(".visually-hidden") || !el.innerText?.trim()) continue;
      if (box.right > window.innerWidth + 1 || box.left < -1) out.push(`off screen: ${el.className || el.tagName} "${el.innerText.slice(0, 40)}"`);
      if (style.overflowX !== "visible" && style.display !== "inline" && el.scrollWidth > el.clientWidth + 1) out.push(`cut: ${el.className || el.tagName} "${el.innerText.slice(0, 40)}"`);
    }
    return out;
  });
  await expect.poll(wrong, { message: where, timeout: 3_000 }).toEqual([]);
}

/** Every control of the questions is big enough for the window it is in. */
async function bigEnough(page: Page, least: number, where: string): Promise<void> {
  const small = await page.locator(".home-q, .pg-conflict").locator("button:visible, a:visible").evaluateAll((all, min) => all.map((el) => ({ says: el.textContent, height: el.getBoundingClientRect().height })).filter((one) => one.height < min - 0.5), least);
  expect(small, where).toEqual([]);
}

/** One state at both sizes in both colours, then narrow, in between and with text twice as big. */
async function everySize(page: Page, state: string): Promise<void> {
  const before = page.viewportSize()!;
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      // Another width may draw a part anew, which then fades in.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      await still(page);
      const where = `${state}, ${size.name}, ${theme}`;
      await fits(page, where);
      await bigEnough(page, size.width < 1100 ? 44 : 24, where);
      expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`), where).toEqual([]);
      if (PICTURES) await page.screenshot({ path: `${PICTURES}/${state}-${size.name}-${theme}.png`, fullPage: true });
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  for (const width of [320, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await still(page);
    await fits(page, `${state}, ${width}`);
    if (PICTURES) await page.screenshot({ path: `${PICTURES}/${state}-${width}-light.png`, fullPage: true });
  }
  await page.evaluate(() => void (document.documentElement.style.fontSize = "200%"));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await fits(page, `${state}, ${width}, text at 200 %`);
    if (PICTURES) await page.screenshot({ path: `${PICTURES}/${state}-${width}-text200.png`, fullPage: true });
  }
  await page.evaluate(() => void (document.documentElement.style.fontSize = ""));
  await page.setViewportSize(before);
}

test.beforeEach(async ({ page }) => page.setViewportSize({ width: 1440, height: 900 }));

test("none: no block and no heading", async ({ page, serve }) => {
  await openHome(page, await serve("demo"));
  await expect(page.getByText("Your sources disagree")).toHaveCount(0);
  await expect(page.locator(".home-q")).toHaveCount(0);
});

test("three: in the right column on a wide window, after Try a question on a phone, nothing picked", async ({ page, serve }) => {
  test.slow();
  await openHome(page, await serve("questions"));
  const here = block(page);
  await expect(here.getByRole("heading", { level: 3 })).toHaveCount(3);
  const larkspur = question(page, "Larkspur Maps");
  await expect(larkspur).toContainText("Start at Larkspur Maps");
  await expect(larkspur).toContainText("Larkspur Maps, started in 2018 as senior map maker");
  await expect(larkspur).toContainText("Larkspur Maps, senior map maker, 2019 to 2022");
  // The reference letter names the job and no year: it does not count for 2018.
  await expect(larkspur.getByText("1 source says so")).toHaveCount(2);
  await expect(larkspur.getByRole("button", { name: "Open the paper" })).toHaveCount(2);
  await expect(here.locator(".home-q-line")).toContainText(["End of Lead printer at Corrigan & Vale Print", "Gullwing Ferries"]);
  // One that is pressed opens in its place; the one that stood whole is a line now, and nothing is picked by it.
  await opened(page, /Lead printer/);
  await expect(question(page, "Lead printer").getByRole("heading")).toBeFocused();
  await expect(question(page, "Lead printer")).toContainText("End of Lead printer at Corrigan & Vale Print");
  await expect(larkspur).toHaveCount(0);
  await everySize(page, "home-opened");
  await opened(page, /Larkspur Maps/);
  await expect(here.locator(".btn-yes, [aria-pressed=true], :checked")).toHaveCount(0);
  await expect(page.getByText("Harbour safety")).toHaveCount(0);

  const first = page.locator(".home-first"), rest = page.locator(".home-rest");
  const wide = { q: (await here.boundingBox())!, first: (await first.boundingBox())!, rest: (await rest.boundingBox())! };
  expect(wide.q.x).toBeGreaterThan(wide.first.x + wide.first.width);
  expect(Math.round(wide.q.width)).toBe(380);
  expect(wide.rest.y - (wide.first.y + wide.first.height), "no gap in the left column").toBeLessThan(60);
  await page.setViewportSize({ width: 390, height: 844 });
  const inOrder = () =>
    page.evaluate(() => {
      const [first, q, rest] = [".home-first", ".home-q", ".home-rest"].map((one) => document.querySelector(one)!.getBoundingClientRect());
      return q!.top >= first!.bottom && rest!.top >= q!.bottom;
    });
  await expect.poll(inOrder).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await everySize(page, "home-three");
});

test("the walk: an answer on Home closes it on the page and in Waiting, and Undo brings it back in all three", async ({ page, serve }) => {
  const served = await serve("questions");
  await openHome(page, served);
  const badge = await page.locator("nav").first().innerText();
  await question(page, "Larkspur Maps").getByRole("button", { name: "Choose 2019" }).click();
  await expect(block(page).getByText("Saved: 2019")).toBeFocused();
  await expect(block(page)).toContainText("Start at Larkspur Maps");
  await expect(question(page, "Larkspur Maps")).toHaveCount(0);
  await expect(page.getByText("Harbour safety")).toHaveCount(0);

  const other = await page.context().newPage();
  await other.addInitScript((key) => sessionStorage.setItem("sosia-key", key), await page.evaluate(() => sessionStorage.getItem("sosia-key")!));
  let article = await openPage(other, served, "Larkspur Maps");
  await expect(article.locator(".pg-when")).toContainText("2019 to 2022");
  await expect(article.locator(".pg-conflict")).toHaveCount(0);
  await other.goto(`${new URL(served.url).origin}/#/waiting`);
  await expect(other.getByRole("heading", { name: "Corrigan & Vale Print" }).first()).toBeVisible();
  await expect(other.getByRole("button", { name: "Choose 2019" })).toHaveCount(0);

  await page.bringToFront();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(question(page, "Larkspur Maps").getByRole("heading")).toBeFocused();
  await expect(block(page)).toContainText("Undone. Everything is back as it was.");
  expect(await page.locator("nav").first().innerText(), "a question adds nothing to the badge").toBe(badge);
  article = await openPage(other, served, "Larkspur Maps");
  await expect(article.locator(".pg-conflict").getByRole("button", { name: "Choose 2018" })).toBeVisible();
  await other.goto(`${new URL(served.url).origin}/#/waiting`);
  await expect(other.getByRole("button", { name: "Choose 2018" })).toBeVisible();
});

test("the page asks the same under its head; its answer, its receipt and its Undo stay there", async ({ page, serve }) => {
  test.slow();
  const served = await serve("questions");
  await openHome(page, served);
  await question(page, "Larkspur Maps").getByRole("link", { name: "Larkspur Maps" }).click();
  const article = page.getByRole("article", { name: "Larkspur Maps" });
  const asked = article.locator(".pg-conflict");
  await expect(asked.getByRole("heading", { name: "Which one is right?" })).toBeVisible();
  await expect(asked).toContainText("Start at Larkspur Maps");
  await expect(asked.locator(".pg-src-n").first()).toBeVisible();
  const order = await article.evaluate((el) => el.querySelector(".pg-head")!.getBoundingClientRect().bottom <= el.querySelector(".pg-conflict")!.getBoundingClientRect().top + 1);
  expect(order).toBe(true);
  await everySize(page, "page-open");

  await asked.getByRole("button", { name: "Choose 2019" }).click();
  await expect(asked.getByText("Saved: 2019")).toBeFocused();
  await expect(article.locator(".pg-when")).toContainText("2019 to 2022");
  await expect(asked.getByText("Saved: 2019")).toBeVisible();
  await everySize(page, "page-saved");
  await asked.getByRole("button", { name: "Undo" }).click();
  await expect(asked.getByRole("heading", { name: "Which one is right?" })).toBeFocused();
  await expect(article.locator(".pg-when")).toContainText("2018");

  // Record opens the same page and keeps the receipt too.
  await page.goto(`${new URL(served.url).origin}/#/record?view=certificates`);
  await page.getByRole("button", { name: "Harbour safety 4", exact: true }).click();
  const there = page.locator("article.opened");
  await there.getByRole("button", { name: "I don't know" }).click();
  await expect(there.getByText("Noted: you don't know yet.")).toBeFocused();
  await there.getByRole("button", { name: "Undo" }).click();
  await expect(there.locator(".pg-conflict").getByRole("heading")).toBeFocused();
});

test("answered, later, and after three: enough for now, then the next ones when asked for", async ({ page, serve }) => {
  test.slow();
  await openHome(page, await serve("questions"));
  await question(page, "Larkspur Maps").getByRole("button", { name: "Choose 2018" }).click();
  await expect(page.getByText("Saved: 2018")).toBeFocused();
  await expect(block(page).getByRole("heading", { level: 3 })).toHaveCount(2);
  await everySize(page, "home-answered");
  await question(page, "Lead printer").getByRole("button", { name: "Later" }).click();
  await expect(page.getByText("Saved for later.")).toBeFocused();
  await everySize(page, "home-later");
  await block(page).getByRole("button", { name: "Different firms" }).click();
  await expect(page.getByRole("heading", { name: "That is enough for now" })).toBeFocused();
  await expect(page.getByText("Harbour safety")).toHaveCount(0);
  await everySize(page, "home-done");
  await page.getByRole("button", { name: "Next three" }).click();
  await expect(page.getByRole("heading", { level: 3, name: /Which one is right\?/ }).first()).toBeFocused();
  await expect(block(page).locator(".home-q-line").first()).toBeVisible();
  await expect(block(page).getByText("Harbour safety 4").locator("visible=true").first()).toBeVisible();
  // What was put off comes after the others.
  await expect(block(page).locator("section.qb").last()).toContainText("Lead printer");
  await expect(page.getByText("That is enough for now")).toHaveCount(0);
});

test("fourteen: the sentence about ten, and no number of what is open", async ({ page, serve }) => {
  test.slow();
  await openHome(page, await serve("questions-many"));
  await expect(block(page)).toContainText("10 that matter most. The other differences stand at their jobs.");
  await expect(block(page).getByRole("heading", { level: 3 })).toHaveCount(3);
  expect(await block(page).innerText()).not.toMatch(/\b14\b/);
  await everySize(page, "home-ten");
});

test("not saved: it stays with what was chosen, says nothing was changed, and Try again saves it", async ({ page, serve }) => {
  test.slow();
  await openHome(page, await serve("questions"));
  await page.route(ANSWER, (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "internal", message: "made-up" } }) }));
  await question(page, "Larkspur Maps").getByRole("button", { name: "Choose 2019" }).click();
  const alert = question(page, "Larkspur Maps").getByRole("alert");
  await expect(alert).toContainText("Nothing was changed.");
  await expect(alert).toContainText("You chose “2019”.");
  await everySize(page, "home-not-saved");
  await page.unroute(ANSWER);
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Saved: 2019")).toBeFocused();
});

test("a paper of it is held from Home: the question goes, and comes back when the paper is let go", async ({ page, serve }) => {
  await openHome(page, await serve("questions"));
  await question(page, "Larkspur Maps").getByRole("button", { name: "Open the paper" }).last().click();
  const panel = page.locator(".source");
  await panel.getByRole("button", { name: /^Hold this paper/ }).click();
  await expect(question(page, "Larkspur Maps")).toHaveCount(0);
  await expect(block(page)).not.toContainText("2019");
  // Right after one press the next is not taken (the panel's own guard against a double press).
  await expect(async () => {
    await panel.getByRole("button", { name: /^Let it go/ }).click({ timeout: 500 });
    await expect(panel).toContainText("Let go. Your twin may use it again.", { timeout: 500 });
  }).toPass();
  await expect(block(page).locator("section.qb").first()).toContainText("Larkspur Maps, senior map maker, 2019 to 2022");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("heading", { level: 1 }), "what was pressed went with the question").toBeFocused();
});

test("after a paper is held no receipt stands that could still say what it said", async ({ page, serve }) => {
  await openHome(page, await serve("questions"));
  await opened(page, /Lead printer/);
  await question(page, "Lead printer").getByRole("button", { name: "Choose 2014" }).click();
  await expect(page.getByText("Saved: 2014")).toBeFocused();
  await opened(page, /Larkspur Maps/);
  await question(page, "Larkspur Maps").getByRole("button", { name: "Open the paper" }).first().click();
  await page.locator(".source").getByRole("button", { name: /^Hold this paper/ }).click();
  await expect(question(page, "Larkspur Maps")).toHaveCount(0);
  await expect(page.getByText("Saved: 2014")).toHaveCount(0);
});

/** Another window on the same twin, as on a second screen. */
async function second(page: Page): Promise<Page> {
  const other = await page.context().newPage();
  await other.addInitScript((key) => sessionStorage.setItem("sosia-key", key), await page.evaluate(() => sessionStorage.getItem("sosia-key")!));
  await other.goto(page.url());
  await expect(question(other, "Larkspur Maps")).toBeVisible();
  return other;
}
const told = (page: Page, path: string): Promise<unknown> =>
  page.evaluate(async (at) => (await fetch(at, { headers: { authorization: `Bearer ${sessionStorage.getItem("sosia-key")}` } })).json(), path);

test("a year they type answers the question of a job that only waits, and says yes to nothing", async ({ page, serve }) => {
  test.slow();
  await openHome(page, await serve("questions"));
  const before = await told(page, "/api/status");
  await opened(page, /Lead printer/);
  const printer = question(page, "Lead printer");
  await printer.getByRole("button", { name: "Something else" }).click();
  await printer.getByRole("textbox").fill("2007");
  await page.keyboard.press("Enter");
  await expect(printer.getByRole("alert")).toHaveText("The end would be before the start.");
  await expect(printer.getByRole("textbox")).toBeFocused();
  await everySize(page, "home-typed-wrong");
  await printer.getByRole("textbox").fill("2013");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved: 2013 as the end")).toBeFocused();
  expect(await told(page, "/api/status"), "no fact and no yes more").toEqual(before);
  await everySize(page, "home-typed");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(question(page, "Lead printer").getByRole("heading")).toBeFocused();
  expect(await told(page, "/api/status")).toEqual(before);
});

/** One press on the server, as the window would send it. */
const press = (page: Page, path: string, body: unknown): Promise<unknown> =>
  page.evaluate(async ([at, sent]) => {
    const reply = await fetch(at!, { method: "POST", headers: { authorization: `Bearer ${sessionStorage.getItem("sosia-key")}`, "content-type": "application/json" }, body: sent! });
    if (!reply.ok) throw new Error(`${at}: ${reply.status} ${await reply.text()}`);
    return reply.json();
  }, [path, JSON.stringify(body)]);

test("a pass takes the job in with the year they typed: it is not asked again, nothing agrees, and undoing the pass asks nothing either", async ({ page, serve }) => {
  await openHome(page, await serve("questions"));
  await opened(page, /Lead printer/);
  const printer = question(page, "Lead printer");
  await printer.getByRole("button", { name: "Something else" }).click();
  await printer.getByRole("textbox").fill("2013");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved: 2013 as the end")).toBeFocused();
  await press(page, "/api/auto/run", { level: "careful" });
  await page.reload();
  await expect(block(page)).toBeVisible();
  await expect(question(page, "Lead printer")).toHaveCount(0);
  await expect(page.getByText("1 line was taken in automatically").locator("..")).toHaveText("1 line was taken in automatically, with your answer. None of it counts as your yes.");
  await expect(page.locator("main")).not.toContainText(/sources agree/);

  await page.goto(`${new URL(page.url()).origin}/#/timeline`);
  await page.getByRole("button", { name: /Lead printer/ }).first().click();
  const article = page.getByRole("article", { name: "Lead printer" });
  await expect(article.locator(".pg-when")).toContainText("2009 to 2013");
  await expect(article.locator(".pg-conflict")).toHaveCount(0);
  await expect(article).not.toContainText(/sources agree/);
  await expect(article).toContainText("taken in automatically, with your answer");

  await press(page, "/api/auto/undo", { all: true });
  await openHomeAgain(page);
  await expect(question(page, "Lead printer")).toHaveCount(0);
});

test("their receipt still undoes the year after a pass took the job in", async ({ page, serve }) => {
  await openHome(page, await serve("questions"));
  await opened(page, /Lead printer/);
  const printer = question(page, "Lead printer");
  await printer.getByRole("button", { name: "Something else" }).click();
  await printer.getByRole("textbox").fill("2013");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved: 2013 as the end")).toBeFocused();
  await press(page, "/api/auto/run", { level: "careful" });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(question(page, "Lead printer").getByRole("button", { name: /^Choose/ })).toHaveText(["Choose 2012", "Choose 2014"]);
  // It is asked of the job now, so it is another question: the keyboard stays at the block.
  await expect(block(page).getByRole("heading", { name: "Your sources disagree" })).toBeFocused();
});

test("an Undo that the owner's own yes stands against says so, and changes nothing", async ({ page, serve }) => {
  await openHome(page, await serve("questions"));
  await opened(page, /Lead printer/);
  await question(page, "Lead printer").getByRole("button", { name: "Choose 2014" }).click();
  await expect(page.getByText("Saved: 2014")).toBeFocused();
  await press(page, "/api/auto/run", { level: "careful" });
  const line = ((await told(page, "/api/auto")) as { lines: Array<{ id: number; name: string }> }).lines.find((one) => one.name === "Lead printer")!;
  await press(page, "/api/auto/rate", { id: line.id, rating: "right" });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  const alert = block(page).getByRole("alert");
  await expect(alert).toContainText("You said yes to something that came in with this answer. Take that yes back first.");
  await everySize(page, "home-undo-refused");
  await expect(block(page).getByText("Saved: 2014")).toBeVisible();
});

test("a paper with another year: it is asked again, with the year they gave as their answer", async ({ page, serve }) => {
  test.slow();
  await openHome(page, await serve("questions-again"));
  await opened(page, /Lead printer/);
  const printer = question(page, "Lead printer");
  const side = printer.locator(".qb-side", { hasText: "Your answer" });
  await expect(side.locator(".qb-side-label")).toHaveText("2013");
  await expect(side).not.toContainText("says so");
  await expect(printer.getByRole("button", { name: /^Choose/ })).toHaveText(["Choose 2013", "Choose 2016"]);
  await printer.scrollIntoViewIfNeeded();
  await everySize(page, "home-asked-again");
  await side.getByRole("button", { name: "Choose 2013" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved: 2013")).toBeFocused();
  await expect(question(page, "Lead printer")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(question(page, "Lead printer").locator(".qb-side", { hasText: "Your answer" })).toContainText("2013");
});

test("the same firm: the button says so, and both names stay with their papers", async ({ page, serve }) => {
  test.slow();
  await openHome(page, await serve("questions"));
  await question(page, "Larkspur Maps").getByRole("button", { name: "Later" }).click();
  await opened(page, "Gullwing Ferries");
  const firm = block(page).locator("section.qb", { hasText: "the same firm" });
  for (const name of ["Gullwing Ferries", "Gullwing Ferry Co"]) {
    await expect(firm.getByText(name, { exact: true }).first()).toBeVisible();
    await expect(firm.getByRole("button", { name: `They are the same: “${name}”` })).toBeVisible();
  }
  await expect(firm.getByText("1 source says so")).toHaveCount(2);
  await everySize(page, "home-same-firm");
  await firm.getByRole("button", { name: "They are the same: “Gullwing Ferries”" }).click();
  await expect(page.getByText("Saved: they are the same, “Gullwing Ferries”")).toBeFocused();
});

test("two windows: an answer that comes too late is said once and names its question; a hold over there takes the receipt here", async ({ page, serve }) => {
  test.slow();
  await openHome(page, await serve("questions"));
  const other = await second(page);
  await question(other, "Larkspur Maps").getByRole("button", { name: "Choose 2018" }).click();
  await expect(other.getByText("Saved: 2018")).toBeFocused();
  // This window has not read again: it still asks.
  await page.evaluate(() => window.addEventListener("focus", (event) => event.stopImmediatePropagation(), { capture: true }));
  await question(page, "Larkspur Maps").getByRole("button", { name: "Choose 2019" }).click();
  const late = page.getByText("Your answer about Larkspur Maps was not saved: something about it changed meanwhile.");
  await expect(late).toBeFocused();
  await expect(question(page, "Larkspur Maps")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await everySize(page, "home-too-late");

  await question(page, "Lead printer").getByRole("button", { name: "Open the paper" }).first().click();
  await page.locator(".source").getByRole("button", { name: /^Hold this paper/ }).click();
  await expect(question(page, "Lead printer")).toHaveCount(0);
  await expect(other.getByText("Saved: 2018")).toBeVisible();
  await page.goto(page.url().replace(/#.*/, "#/waiting"));
  const key = await page.evaluate(() => sessionStorage.getItem("sosia-key")!);
  const origin = new URL(page.url()).origin;
  const papers = (await (await page.request.get(`${origin}/api/career-cards/questions`, { headers: { authorization: `Bearer ${key}` } })).json()) as { said: string[] };
  expect(papers.said, "the answer of the other window may still be shown").toHaveLength(1);
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(other.getByText("Saved: 2018")).toBeVisible();
  await expect(question(other, "Lead printer")).toHaveCount(0);
});

test("a paper held in another window takes the receipt of its question with it", async ({ page, serve }) => {
  await openHome(page, await serve("questions"));
  const other = await second(page);
  await question(other, "Larkspur Maps").getByRole("button", { name: "Open the paper" }).last().click();
  await expect(other.locator(".source")).toBeVisible();
  await page.bringToFront();
  await question(page, "Larkspur Maps").getByRole("button", { name: "Choose 2019" }).click();
  await expect(page.getByText("Saved: 2019")).toBeVisible();
  await other.locator(".source").getByRole("button", { name: /^Hold this paper/ }).click();
  await expect(other.locator(".source").getByRole("button", { name: /^Let it go/ })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Saved: 2019")).toHaveCount(0);
  await expect(block(page)).not.toContainText("Larkspur Maps");
});

test("a copy of GigRadar shows the questions and takes no answer", async ({ page, serve }) => {
  test.slow();
  const served = await serve("questions-copy");
  await openHome(page, served);
  await expect(block(page).getByRole("heading", { level: 3 })).toHaveCount(3);
  await expect(block(page).getByRole("button", { name: /Choose|same|Different|know|Later|else/ })).toHaveCount(0);
  await expect(page.getByText("This twin is a copy.", { exact: false })).toBeVisible();
  await everySize(page, "home-copy");
  const article = await openPage(page, served, "Larkspur Maps");
  await expect(article.locator(".pg-conflict")).toContainText("2019");
  await expect(article.locator(".pg-conflict").getByRole("button", { name: /Choose|know|Later|else/ })).toHaveCount(0);
});

test("keys alone: reading order, Escape closes one layer, Enter answers and undoes", async ({ page, serve }) => {
  await openHome(page, await serve("questions"));
  const larkspur = question(page, "Larkspur Maps");
  await page.getByRole("link", { name: /What am I best at/ }).focus();
  const said: string[] = [];
  // The left column first (rt-87): the four counts stand between the question to try and these.
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab");
    said.push(await page.evaluate(() => document.activeElement!.textContent!.trim()));
  }
  expect(said.slice(0, 4).every((name) => name.endsWith("→"))).toBe(true);
  expect(said.slice(4)).toEqual(["Larkspur Maps", "Open the paper", "Choose 2018", "Open the paper", "Choose 2019", "Something else", "I don't know", "Later"]);
  // A paper opens over it and gives the focus back.
  await larkspur.getByRole("button", { name: "Open the paper" }).first().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".source")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".source")).toHaveCount(0);
  await expect(larkspur.getByRole("button", { name: "Open the paper" }).first()).toBeFocused();
  // Their own date: Escape closes only the field.
  await larkspur.getByRole("button", { name: "Something else" }).press("Enter");
  await expect(larkspur.getByRole("textbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(larkspur.getByRole("button", { name: "Something else" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.type("2017-04");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved: 2017-04 as the start")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Undo" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(larkspur.getByRole("heading")).toBeFocused();
  await larkspur.getByRole("button", { name: "Choose 2018" }).press("Enter");
  await expect(page.getByText("Saved: 2018")).toBeFocused();
});

test("less motion: the receipt is there without moving", async ({ page, serve }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openHome(page, await serve("questions"));
  await question(page, "Larkspur Maps").getByRole("button", { name: "Choose 2018" }).click();
  await expect(page.getByText("Saved: 2018")).toBeFocused();
  const moves = await page.locator(".home-q .mo-meet, .home-q .mo-tick, .home-q .mo-appear").evaluateAll((all) =>
    all.flatMap((el) =>
      el.getAnimations().map((a) => {
        const time = Number(a.effect!.getComputedTiming().duration);
        a.pause();
        a.currentTime = 0;
        const { transform, translate } = getComputedStyle(el);
        return { time, still: (transform === "none" || new DOMMatrix(transform).isIdentity) && (translate === "none" || /^0px/.test(translate)) };
      }),
    ),
  );
  for (const one of moves) {
    expect(one.time).toBeLessThanOrEqual(120);
    expect(one.still).toBe(true);
  }
});
