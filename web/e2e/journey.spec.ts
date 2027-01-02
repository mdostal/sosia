// The whole way in one run (PANT-4360): from a clean computer to a skill that is proven, on the record,
// found by search, and shown on the map as strong but hardly shown. A made-up owner, made-up notes, a
// made-up public profile, and a stand-in reader on this computer: no network, no real model, no real twin.
import { expect, type Page } from "@playwright/test";

import { makeZip } from "../../src/__tests__/material/make.ts";
import { openWindow, still, test } from "./fixture.ts";
import { EXPORT_FILES, EXPORT_NAME, LINE_OF, NOTES, NOTES_NAME, PROJECT, READER_MODEL, READER_SUGGESTIONS, SKILL } from "./journey-material.ts";

const card = (page: Page, passage: string) => page.getByRole("list", { name: "Waiting for your yes" }).getByRole("listitem").filter({ hasText: passage });

test("first run to a proven skill: the film, a name, a model, a document, a yes, a talk, the record and the map", async ({ page, serve }) => {
  // Every step waits on the window and the server; on a busy computer this runs well past the usual 30 s.
  test.setTimeout(180_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const served = await serve("journey");
  expect(served.readerAddress).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/v1$/);
  await openWindow(page, served);

  // 1. First run: the film, a made-up name, Make my twin, with the keyboard.
  const film = page.getByRole("region", { name: "The opening", exact: true });
  await expect(film).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Skip" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(film).toBeHidden();
  const name = page.getByLabel("What are you called?");
  await name.focus();
  await page.keyboard.type("Robin Vale");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Make my twin" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Empty" })).toBeVisible();

  // 2. Settings: the stand-in reader at its own address, then asked once.
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await page.getByRole("button", { name: /Your own key/ }).click();
  const own = page.getByRole("form", { name: "Your own key" });
  await own.getByLabel("Who").selectOption({ label: "Another address" });
  await own.getByLabel("Model").fill(READER_MODEL);
  await own.getByLabel("Address").fill(served.readerAddress!);
  await own.getByRole("button", { name: "Use this model" }).click();
  const inUse = page.getByRole("group", { name: "In use" });
  await expect(inUse).toContainText(READER_MODEL);
  await inUse.getByRole("button", { name: "Try it" }).click();
  await expect(inUse).toContainText("It answered");

  // 3. Add: the made-up notes, read by the stand-in.
  await page.getByRole("link", { name: "Add" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Give your twin something to learn from" })).toBeVisible();
  await page.getByLabel("Choose files").setInputFiles({ name: NOTES_NAME, mimeType: "text/plain", buffer: Buffer.from(NOTES) });
  await expect(page.getByRole("list", { name: "Files sent" })).toContainText("5 lines read");
  const added = page.getByRole("list", { name: "Added lately" }).getByRole("listitem").filter({ hasText: NOTES_NAME });
  await added.getByRole("button", { name: "Read it for me" }).click();
  await expect(added).toContainText("3 suggestions wait for your yes in Waiting.");

  // 4. Waiting: skill fact and skill evidence wait in Waiting; the project waits on career cards (rt-63; screen is rt-18).
  // Each Waiting suggestion's source opens the notes at its line. Yes to the skill (and to the project via /api/career-cards);
  // the third, the skill's evidence, is left for the talk.
  await page.getByRole("link", { name: /Waiting/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "2 things wait for your yes" })).toBeVisible();
  for (const { passage } of [READER_SUGGESTIONS[0], READER_SUGGESTIONS[2]]) {
    const one = card(page, passage);
    // The source button says the file and the line it was read from (PANT-4398), then the item it decides (PANT-4399).
    await one.getByRole("button", { name: `${NOTES_NAME}, line ${LINE_OF[passage]}, where ` }).click();
    const source = page.getByRole("complementary", { name: "Source" });
    await expect(source).toContainText(NOTES_NAME);
    const marked = source.getByRole("list", { name: "Where it is written" }).locator('[aria-current="true"]');
    await expect(marked).toHaveText(passage);
    expect(NOTES.split("\n")[LINE_OF[passage]! - 1]).toBe(passage);
    await page.keyboard.press("Escape");
    await expect(source).toBeHidden();
  }
  const firstSkill = card(page, READER_SUGGESTIONS[0].passage);
  await firstSkill.getByRole("button", { name: /^Yes, / }).click();
  await expect(firstSkill).toContainText("Yes. It is on your record now.");
  const cardSaved = await page.evaluate(async (projectName) => {
    const key = sessionStorage.getItem("sosia-key")!;
    const got = await fetch("/api/career-cards", { headers: { authorization: `Bearer ${key}` } }).then((r) => r.json());
    const line = got.cards.flatMap((c: { lines: Array<{ kind: string; name: string; key: string }> }) => c.lines).find((l: { kind: string; name: string }) => l.kind === "project" && l.name === projectName);
    if (!line) return null;
    return fetch("/api/career-cards", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ lines: [{ key: line.key, yes: true }] }),
    }).then((r) => r.json());
  }, PROJECT);
  expect(cardSaved?.lines?.[0]?.state).toBe("saved");

  // 5. Talk: the level question, answered in plain words, read back, then stored.
  await page.getByRole("link", { name: "Talk" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Talk to your twin" })).toBeVisible();
  const review = page.getByRole("region", { name: "What waits for you" });
  await expect(review).toContainText("How good are you at each of these?");
  await expect(review.locator(".review-items")).toContainText(SKILL);
  await review.getByLabel("In your own words").fill(`${SKILL}: expert, I true wheels every week.`);
  await review.getByRole("button", { name: "Read it back" }).click();
  await expect(review.getByRole("list", { name: "Will be stored" })).toHaveText(`${SKILL}: expert`);
  await expect(review.getByRole("list", { name: "Stays waiting" })).toHaveCount(0);
  await review.getByRole("button", { name: "Yes, store this" }).click();
  await expect(review).toContainText("Stored. One suggestion was settled, with your words as proof.");

  // 6. Record: the skill has the owner's yes under Technologies, and its opened page the level and the owner's word as proof. Search finds it.
  await page.goto(`${served.url}#/record?view=technologies`);
  const row = page.getByRole("table", { name: "Technologies" }).getByRole("row", { name: new RegExp(SKILL) });
  await expect(row.getByRole("cell").last()).toHaveText("Yes");
  await row.getByRole("button", { name: SKILL, exact: true }).click();
  await expect(page.locator("main")).toContainText("Level: Expert");
  await expect(page.locator("main")).toContainText("Proof: You said it");
  const box = page.getByRole("searchbox", { name: "Search the twin" });
  await box.fill(SKILL);
  await box.press("Enter");
  await expect(page.getByRole("list", { name: "Found" })).toContainText(SKILL);

  // A yes and a level from the same notes still leave just one source (PANT-4361).
  // Mark and accept two more documents so the skill reaches three.
  for (const [file, passage] of [
    ["ride.txt", "I laced two wheels for the autumn ride."],
    ["class.txt", "I taught a class on truing wheels."],
  ] as const) {
    await page.getByRole("link", { name: "Add" }).click();
    await page.getByLabel("Choose files").setInputFiles({ name: file, mimeType: "text/plain", buffer: Buffer.from(passage) });
    const note = page.getByRole("list", { name: "Added lately" }).getByRole("listitem").filter({ hasText: file });
    await note.getByRole("button", { name: "Read and mark" }).click();
    await page.getByRole("checkbox", { name: "Line 1" }).check();
    await page.getByLabel("Line 1 shows the skill").fill(SKILL);
    await page.getByRole("button", { name: "Suggest it" }).click();
    await expect(page.getByText("Suggested. It waits for your yes in Waiting.")).toBeVisible();
    await page.getByRole("link", { name: /Waiting/ }).click();
    const one = card(page, passage);
    await one.getByRole("button", { name: /^Yes, / }).click();
    await expect(one).toContainText("Yes. It is on your record now.");
  }

  // 7. Map: a made-up public profile export that leaves the skill out. The skill is strong, but hardly shown;
  // what backs it and where it is missing both open.
  await page.getByRole("link", { name: "Add" }).click();
  await page.getByLabel("Choose files").setInputFiles({ name: EXPORT_NAME, mimeType: "application/zip", buffer: makeZip({ ...EXPORT_FILES }) });
  await expect(page.getByRole("list", { name: "Files sent" }).getByRole("listitem").filter({ hasText: EXPORT_NAME })).toContainText("See what waits");
  await page.getByRole("link", { name: "Map" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "What you are made of" })).toBeVisible();
  const hidden = page.getByRole("list", { name: "Strong, but hardly shown" });
  const skill = hidden.getByRole("listitem").filter({ has: page.getByRole("heading", { name: SKILL }) });
  await expect(skill).toBeVisible();
  await expect(skill).toContainText("You said it, expert, in 3 sources");
  await expect(hidden).not.toContainText(PROJECT);
  const source = page.getByRole("complementary", { name: "Source" });
  const missing = skill.getByRole("list", { name: `Where ${SKILL} is missing` });
  await expect(missing.getByRole("listitem")).toHaveCount(1);
  await missing.getByRole("link", { name: `LinkedIn (${EXPORT_NAME})` }).click();
  await expect(source).toContainText(EXPORT_NAME);
  await page.keyboard.press("Escape");
  await expect(source).toBeHidden();
  const backs = skill.getByRole("list", { name: `What backs ${SKILL}` });
  await expect(backs.getByRole("listitem")).toHaveCount(3);
  await backs.getByRole("link").first().click();
  await expect(source).toContainText("Evidence");
  await expect(source).toContainText(READER_SUGGESTIONS[0].passage);
  await still(page);
  expect(problems).toEqual([]);
});
