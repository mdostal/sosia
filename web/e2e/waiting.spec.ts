// What waits for the owner's yes (ap-23): yes, no, change it first, take it back, a dispute, a mirror and
// the keyboard alone, on made-up twins only.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

import { openWindow, still, test } from "./fixture.ts";
import { DISPUTED, SUGGESTED } from "./waits.ts";

async function waiting(page: Page): Promise<void> {
  await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
  await page.getByRole("link", { name: /Waiting/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /wait for your yes/ })).toBeVisible();
}

const card = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
/** A technology on the Record: a table row, or a card where the source panel leaves no room for a table. */
const technology = (page: Page, name: string) => page.locator("main").locator("tr, article").filter({ has: page.getByRole("button", { name, exact: true }) });

test("a suggestion stands beside its words, and its source opens", async ({ page, serve }) => {
  await openWindow(page, await serve("waiting"));
  await waiting(page);
  await expect(page.getByRole("heading", { level: 1, name: "12 things wait for your yes" })).toBeVisible();
  const one = card(page, SUGGESTED[0]!);
  await expect(one).toContainText(`Did ${SUGGESTED[0]!.toLowerCase()} this week.`);
  // The page says once, above every card, that nothing here is true until the owner says so.
  await expect(page.getByText("Nothing here is true until you say so.")).toBeVisible();
  // Its source is the note, and it opens at the line the suggestion was read from.
  await expect(one).not.toContainText("From sosia:document/");
  await expect(one).toContainText("From workshop-notes.txt, line 1");
  await one.getByRole("button", { name: "workshop-notes.txt, line 1" }).click();
  const note = page.getByRole("complementary", { name: "Source" });
  await expect(note).toContainText("workshop-notes.txt");
  await expect(note.getByRole("list", { name: "Where it is written" }).locator('[aria-current="true"]')).toHaveText(`Did ${SUGGESTED[0]!.toLowerCase()} this week.`);
  await page.keyboard.press("Escape");
  await expect(note).toBeHidden();
  await expect(one.getByRole("button", { name: `workshop-notes.txt, line 1, where ${SUGGESTED[0]!} comes from`, exact: true })).toBeFocused();
  // The line the words stand on is never below 14 px.
  const place = one.locator("blockquote small");
  await expect(place).toHaveText(/line/);
  expect(parseFloat(await place.evaluate((el) => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
  // The disputed one's evidence on file opens in the source panel.
  const dispute = page.getByRole("group", { name: "Two sources disagree" });
  await dispute.getByRole("button", { name: "Where it comes from" }).click();
  const source = page.getByRole("complementary", { name: "Source" });
  await expect(source).toContainText(DISPUTED.onFile);
  await page.keyboard.press("Escape");
  await expect(source).toBeHidden();
  // No button says yes to everything.
  for (const text of await page.getByRole("button").allTextContents()) expect(text).not.toMatch(/\ball\b|every|by talking/i);
  await still(page);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
});

test("a yes shows on the record at once", async ({ page, serve }) => {
  await openWindow(page, await serve("waiting"));
  await waiting(page);
  const one = card(page, SUGGESTED[0]!);
  await one.getByRole("button", { name: `Yes, ${SUGGESTED[0]!}`, exact: true }).click();
  await expect(one).toContainText("It is on your record now.");
  await one.getByRole("link", { name: "See it on the record" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Everything on file" })).toBeVisible();
  // The link opens the thing's own page, with its row beside it.
  await expect(page.locator("article.opened.pg")).toContainText("You said yes");
  await expect(page.locator(".rec-list-btn[aria-current='true']")).toContainText(SUGGESTED[0]!);
  await expect(page.locator(".rec-list-btn[aria-current='true']")).toContainText("Yes");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: /wait for your yes/ })).toBeVisible();
});

test("change it first says yes in the owner's own words", async ({ page, serve }) => {
  await openWindow(page, await serve("waiting"));
  await waiting(page);
  const one = card(page, SUGGESTED[1]!);
  await one.getByRole("button", { name: "Change it first" }).click();
  await one.getByLabel("Name").fill("Tubeless rim taping");
  await one.getByRole("button", { name: "Yes, as changed" }).click();
  await expect(one).toContainText("It is on your record now.");
  await page.getByRole("link", { name: /Record/ }).click();
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Technologies", exact: true }).click();
  await expect(technology(page, "Tubeless rim taping")).toContainText("Yes");
});

test("a dispute is settled by picking one source, and the other still opens", async ({ page, serve }) => {
  await openWindow(page, await serve("waiting"));
  await waiting(page);
  const dispute = page.getByRole("group", { name: "Two sources disagree" });
  await expect(dispute).toContainText(DISPUTED.against);
  await expect(dispute).toContainText(DISPUTED.onFile);
  // The one on file is right: the suggestion that denies it gets a no.
  await dispute.getByRole("button", { name: "This one is right" }).nth(1).click();
  await expect(card(page, `Not ${DISPUTED.name}`)).toContainText("What was on file stands.");
  await expect(dispute.getByRole("button", { name: "This one is right" })).toHaveCount(0);
  await expect(dispute).toContainText(DISPUTED.against);
  await dispute.getByRole("button", { name: "Where it comes from" }).click();
  await expect(page.getByRole("complementary", { name: "Source" })).toContainText(DISPUTED.onFile);
});

test("a mirror shows what waits with no buttons, and says GigRadar owns it", async ({ page, serve }) => {
  await openWindow(page, await serve("waiting-mirror"));
  await waiting(page);
  await expect(page.getByRole("region", { name: "GigRadar owns this" })).toBeVisible();
  const list = page.getByRole("list", { name: "Waiting for your yes" });
  await expect(list).toContainText(SUGGESTED[0]!);
  for (const name of [/^Yes/, /^No\b/, /Change it/, /Take it back/, /This one is right/]) await expect(list.getByRole("button", { name })).toHaveCount(0);
});

test("ten suggestions are settled from the keyboard alone", async ({ page, serve }) => {
  await openWindow(page, await serve("waiting"));
  await expect(page.getByRole("list", { name: "In your twin" })).toBeVisible();
  // Reach the screen by keyboard too: the navigation link, then Enter.
  await page.getByRole("link", { name: /Waiting/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "12 things wait for your yes" })).toBeVisible();
  await page.keyboard.press("Tab");
  // Tab on until the first Yes has the focus.
  for (let i = 0; i < 40; i += 1) {
    if (await card(page, SUGGESTED[0]!).getByRole("button", { name: `Yes, ${SUGGESTED[0]!}`, exact: true }).evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  for (let i = 0; i < SUGGESTED.length; i += 1) {
    const yes = card(page, SUGGESTED[i]!).getByRole("button", { name: `Yes, ${SUGGESTED[i]!}`, exact: true });
    await expect(yes).toBeFocused();
    // Every other one gets a no: Tab to No, then Enter.
    if (i % 2 === 1) await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(card(page, SUGGESTED[i]!)).toContainText(i % 2 === 1 ? "No." : "It is on your record now.");
    // A polite line says the result and how many are left.
    await expect(page.locator(".waiting-page > [role=status]")).toHaveText(new RegExp(`^${i % 2 === 1 ? "No" : "Yes"}, ${SUGGESTED[i]!}\\..* waits? for your yes\\.$`));
  }
  // The dispute is last, and the keyboard is on its first pick.
  await expect(page.getByRole("group", { name: "Two sources disagree" }).getByRole("button", { name: "This one is right" }).first()).toBeFocused();
  await page.keyboard.press("Enter");
  // Only the fact on file still waits: it is decided on the record, not here.
  await expect(page.getByRole("heading", { level: 1, name: "One thing waits for your yes" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("rows and keys: the same items in less room, decided by Y and N (PANT-4398)", async ({ page, serve }) => {
  await openWindow(page, await serve("waiting"));
  await waiting(page);
  const list = page.getByRole("list", { name: "Waiting for your yes" });
  const tall = (await list.boundingBox())!.height;
  await page.getByRole("group", { name: "Show as" }).getByRole("button", { name: "Rows" }).click();
  await expect(list).toHaveClass(/rows/);
  // The words still stand beside each suggestion, and the list takes less room than the cards did.
  await expect(card(page, SUGGESTED[0]!)).toContainText(`Did ${SUGGESTED[0]!.toLowerCase()} this week.`);
  expect((await list.boundingBox())!.height).toBeLessThan(tall * 0.8);
  await expect(page.getByText(/^Keys:/)).toBeVisible();
  await card(page, SUGGESTED[0]!).getByRole("button", { name: `Yes, ${SUGGESTED[0]!}`, exact: true }).focus();
  await page.keyboard.press("y");
  await expect(card(page, SUGGESTED[0]!)).toContainText("It is on your record now.");
  await expect(card(page, SUGGESTED[1]!).getByRole("button", { name: `Yes, ${SUGGESTED[1]!}`, exact: true })).toBeFocused();
  await page.keyboard.press("n");
  await expect(card(page, SUGGESTED[1]!)).toContainText("No.");
  await page.keyboard.press("k");
  await page.keyboard.press("k");
  await expect(card(page, SUGGESTED[0]!).getByRole("button", { name: "Take it back" })).toBeFocused();
  await page.keyboard.press("u");
  await expect(card(page, SUGGESTED[0]!).getByRole("button", { name: `Yes, ${SUGGESTED[0]!}`, exact: true })).toBeFocused();
  // The pick is kept.
  await page.reload();
  await expect(page.getByRole("button", { name: "Rows" })).toHaveAttribute("aria-pressed", "true");
  await still(page);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
});

for (const width of [390, 1440]) {
  test(`rows at ${width}: a fact that waits keeps its Yes, No and source in view, nothing runs off the side (PANT-4398)`, async ({ page, serve }) => {
    await openWindow(page, await serve("waiting"));
    await waiting(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.getByRole("group", { name: "Show as" }).getByRole("button", { name: "Rows" }).click();
    const fact = card(page, DISPUTED.name);
    const buttons = fact.getByRole("button");
    await expect(buttons).toHaveText([/^Yes/, /^No/, "Where it comes from"]);
    await expect(fact.getByRole("button", { name: `Yes, ${DISPUTED.name}`, exact: true })).toHaveAttribute("aria-keyshortcuts", "y");
    for (const button of await buttons.all()) {
      const box = (await button.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await fact.getByRole("button", { name: `Yes, ${DISPUTED.name}`, exact: true }).focus();
    await page.keyboard.press("y");
    await expect(fact).toContainText("It is on your record now.");
    // A fact's decision is said on the same polite line, with how many still wait.
    await expect(page.locator(".waiting-page > [role=status]")).toHaveText(new RegExp(`^Yes, ${DISPUTED.name}\\..* waits? for your yes\\.$`));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
