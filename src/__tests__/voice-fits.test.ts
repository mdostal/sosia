// Audience marks use invented messages and isolated temporary stores only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addDeck, answerCard, earlierAnswers, fitsOf, fixCard, lessonOf, markFit, pairsOf, roundNow, setStyle, startRound, type Way } from "../voice/cards.ts";
import { openVoice, VOICE_STEPS } from "../voice/store.ts";
import { makeBackup, restoreBackup } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { madeUpDeck } from "./made-up-deck.ts";

let home: string;
let db: DatabaseSync;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-fits-"));
  db = openVoice(home);
});
afterEach(() => {
  db.close();
  fs.rmSync(home, { recursive: true, force: true });
});
const fill = (count = 1, test: number[] = []) => addDeck(db, Buffer.from(JSON.stringify(madeUpDeck(count, { test }))));
function pickFirst(way: Way) {
  setStyle(db, way);
  startRound(db);
  if (way === "one") {
    answerCard(db, 1, "yes", { half: 0 });
    answerCard(db, 1, "no", { half: 1 });
  } else answerCard(db, 1, "first");
}

describe.each(["hand", "both", "one"] as const)("marks in %s", (way) => {
  it.each([
    { name: "neither marked", first: false, second: false, pairs: 1 },
    { name: "picked marked", first: true, second: false, pairs: 1 },
    { name: "other marked", first: false, second: true, pairs: 0 },
    { name: "both marked", first: true, second: true, pairs: 0 },
  ])("$name follows the design table", ({ first, second, pairs }) => {
    fill();
    pickFirst(way);
    const before = pairsOf(db).pairs[0]!;
    const summary = roundNow(db)!.summary;
    if (first) {
      markFit(db, 1, 0, "work", true);
      markFit(db, 1, 0, "friends", true);
    }
    if (second) markFit(db, 1, 1, "friends", true);
    const result = pairsOf(db);
    expect(result.pairs).toHaveLength(pairs);
    if (pairs) expect(result.pairs[0]).toEqual(first ? { ...before, audiences: ["work", "friends"] } : before);
    if (first) expect(result.singles).toContainEqual(expect.objectContaining({ text: before.kept.text, yes: true, audiences: ["work", "friends"] }));
    if (second) expect(result.singles).toContainEqual(expect.objectContaining({ text: before.other.text, yes: true, audiences: ["friends"] }));
    expect(result.singles.filter((s) => !s.yes)).toEqual([]);
    expect(roundNow(db)!.summary!.byVoice).toEqual(summary!.byVoice);
    expect(roundNow(db)!.summary!.picks).toBe(summary!.picks);
  });
});

it.each(["unanswered", "neither", "fixed"] as const)("marked versions teach positively when %s", (answer) => {
  fill();
  const view = startRound(db)!;
  if (answer === "neither") answerCard(db, 1, "neither");
  if (answer === "fixed") fixCard(db, 1, "The borrowed ladder is ready.");
  markFit(db, 1, 1, "work", true);
  expect(pairsOf(db)).toEqual({ pairs: [], singles: [expect.objectContaining({ card: 1, text: view.hand[0]!.second, yes: true, audiences: ["work"] })] });
  if (answer === "unanswered") expect(roundNow(db)!.hand).toHaveLength(1);
});

it("a marked no in the one way never makes a negative single", () => {
  fill();
  setStyle(db, "one");
  startRound(db);
  answerCard(db, 1, "no", { half: 0 });
  expect(pairsOf(db).singles[0]!.yes).toBe(false);
  markFit(db, 1, 0, "work", true);
  expect(pairsOf(db).singles).toEqual([expect.objectContaining({ yes: true, audiences: ["work"] })]);
});

it("marks are independent, latest-write wins even at the same instant, withdrawal means not said", () => {
  fill();
  const now = new Date("2026-01-01T00:00:00Z");
  expect(fitsOf(db, 1)).toEqual({ first: [], second: [] });
  markFit(db, 1, 0, "work", true, now);
  markFit(db, 1, 0, "friends", true, now);
  markFit(db, 1, 1, "work", true, now);
  markFit(db, 1, 0, "work", false, now);
  expect(fitsOf(db, 1)).toEqual({ first: ["friends"], second: ["work"] });
  expect(db.prepare("SELECT marked FROM fits WHERE card = 1 AND half = 0 AND audience = 'work' ORDER BY id").all().map((r) => r.marked)).toEqual([1, 0]);
  db.close();
  db = openVoice(home);
  expect(fitsOf(db, 1)).toEqual({ first: ["friends"], second: ["work"] });
});

it("withdrawal restores the old pick and marks follow displayed halves, including flipped cards", () => {
  fill();
  db.prepare("UPDATE cards SET flip = 1 WHERE n = 1").run();
  pickFirst("hand");
  const before = pairsOf(db);
  markFit(db, 1, 1, "work", true);
  expect(pairsOf(db).singles[0]!.text).toBe(before.pairs[0]!.other.text);
  expect(earlierAnswers(db)[0]!.fits).toEqual({ first: [], second: ["work"] });
  markFit(db, 1, 1, "work", false);
  expect(pairsOf(db)).toEqual(before);
});

it("a marked rejected version leaves the turned-down lesson", () => {
  fill(2);
  db.prepare("UPDATE cards SET flip = 0").run();
  startRound(db);
  answerCard(db, 1, "second");
  answerCard(db, 2, "second");
  expect(roundNow(db)!.summary!.lesson!.says).toContain("turned down");
  markFit(db, 1, 0, "friends", true);
  markFit(db, 2, 0, "friends", true);
  expect(roundNow(db)!.summary!.lesson?.says ?? "").not.toContain("turned down");
  expect(lessonOf(earlierAnswers(db))?.says ?? "").not.toContain("turned down");
});

it("test cards can be marked but never teach or enter lessons", () => {
  fill(1, [0]);
  startRound(db);
  markFit(db, 1, 0, "work", true);
  markFit(db, 1, 1, "friends", true);
  answerCard(db, 1, "first");
  expect(pairsOf(db)).toEqual({ pairs: [], singles: [] });
  expect(roundNow(db)!.summary!.lesson).toBeNull();
});

it("upgrades a release-format store without changing any answer and restores its older backup", async () => {
  db.close();
  fs.rmSync(path.join(home, "voice.db"));
  makeDemo({ home, mode: "own" });
  db = openVoice(home, VOICE_STEPS.slice(0, 2));
  // Seed the historical schema directly: today's importer requires today's format.
  db.exec("INSERT INTO decks VALUES (1, 'legacy', '2026-01-01'); INSERT INTO cards VALUES (1, 'old-card', 1, 'a friend', 'thanks', 'thanks', 0, 0, '2026-01-01'); INSERT INTO versions VALUES (1, 0, 'made-up-a', 'thanks'), (1, 1, 'made-up-b', 'cheers')");
  db.prepare("INSERT INTO rounds (cards, started_at, way) VALUES ('[1]', '2026-01-01', 'hand')").run();
  db.prepare("INSERT INTO answers (round, card, what, answer, at) VALUES (1, 1, 'answer', 'first', '2026-01-01')").run();
  const answers = db.prepare("SELECT * FROM answers ORDER BY id").all();
  db.close();
  const backup = await makeBackup({ home, to: path.join(home, "old.sosia") });
  db = openVoice(home);
  expect(db.prepare("SELECT * FROM answers ORDER BY id").all()).toEqual(answers);
  expect(fitsOf(db, 1)).toEqual({ first: [], second: [] });
  const restored = path.join(home, "restored");
  await restoreBackup({ file: backup.file, home: restored });
  const other = openVoice(restored);
  try {
    expect(other.prepare("SELECT * FROM answers ORDER BY id").all()).toEqual(answers);
    expect(fitsOf(other, 1)).toEqual({ first: [], second: [] });
    markFit(other, 1, 0, "work", true);
    expect(fitsOf(other, 1).first).toEqual(["work"]);
  } finally { other.close(); }
});


it.each(["work", "friends", null] as const)("exports intended audience %s separately from owner marks", (audience) => {
  addDeck(db, Buffer.from(JSON.stringify(madeUpDeck(3).map((card) => ({ ...card, audience })))));
  setStyle(db, "one");
  startRound(db);
  answerCard(db, 1, "yes", { half: 0 });
  answerCard(db, 1, "no", { half: 1 });
  answerCard(db, 2, "yes", { half: 0 });
  markFit(db, 3, 0, "friends", true);
  const exported = pairsOf(db);
  expect(exported.pairs[0]).toMatchObject({ card: 1, audience });
  expect(exported.pairs[0]!.audiences).toBeUndefined();
  expect(exported.singles.find((one) => one.card === 2)).toMatchObject({ audience, yes: true });
  expect(exported.singles.find((one) => one.card === 3)).toMatchObject({ audience, audiences: ["friends"] });
});
