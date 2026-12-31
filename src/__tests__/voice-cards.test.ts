// voice.db and the cards about how the owner sounds (vt-01). Every message,
// person and voice here is made up; no real twin is opened.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addDeck, addDeckFile, answerCard, CardError, cardCounts, changeAnswer, earlierAnswers, fixCard, keepTyping, parseDeck, roundNow, startRound, undoStep, UNDO_STEPS, type DeckCard } from "../voice/cards.ts";
import { openVoice, VOICE_APPLICATION_ID, VOICE_STEPS, voiceFileProblem, voicePath, VoiceStoreError } from "../voice/store.ts";

import { madeUpDeck, VOICES } from "./made-up-deck.ts";

let home: string;
let db: DatabaseSync;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-voice-"));
  db = openVoice(home);
});
afterEach(() => {
  try {
    db.close();
  } catch {
    // closed by the test
  }
  fs.rmSync(home, { recursive: true, force: true });
});

const deck = (cards: DeckCard[]) => Buffer.from(JSON.stringify(cards));
const answersTable = () => db.prepare("SELECT what, card, answer, words, undoes FROM answers ORDER BY id").all() as { what: string; card: number; answer: string | null; words: string | null; undoes: number | null }[];

describe("the voice store", () => {
  it("is made on first use, 0600, with its own application id, a format and secure_delete", () => {
    const file = voicePath(home);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(Number((db.prepare("PRAGMA application_id").get() as { application_id: number }).application_id)).toBe(VOICE_APPLICATION_ID);
    expect(Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)).toBe(VOICE_STEPS.length);
    expect(Number((db.prepare("PRAGMA secure_delete").get() as { secure_delete: number }).secure_delete)).toBe(1);
    expect(voiceFileProblem(file)).toBeNull();
  });

  it("takes an older file forward and keeps what it held; a newer one is refused untouched", () => {
    addDeck(db, deck(madeUpDeck(2)));
    db.close();
    const next = [...VOICE_STEPS, "CREATE TABLE someday (n INTEGER PRIMARY KEY);"];
    db = openVoice(home, next);
    expect(Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)).toBe(next.length);
    expect(cardCounts(db).cards).toBe(2);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'someday'").get()).toBeTruthy();
    db.close();
    const before = fs.readFileSync(voicePath(home));
    expect(() => openVoice(home)).toThrow(VoiceStoreError);
    expect(voiceFileProblem(voicePath(home))).toMatch(/newer/);
    expect(fs.readFileSync(voicePath(home)).equals(before)).toBe(true);
  });

  it("refuses a file that is not a voice store", () => {
    db.close();
    fs.rmSync(voicePath(home));
    const other = new DatabaseSync(voicePath(home));
    other.exec("PRAGMA application_id = 1; CREATE TABLE t (x)");
    other.close();
    expect(() => openVoice(home)).toThrow(/not a voice store/);
  });

  it("passes the restore check when made but never filled in, as openVoice takes it", () => {
    db.close();
    fs.writeFileSync(voicePath(home), "");
    expect(voiceFileProblem(voicePath(home))).toBeNull();
    fs.rmSync(voicePath(home));
    new DatabaseSync(voicePath(home)).close();
    expect(voiceFileProblem(voicePath(home))).toBeNull();
    // An id-0 file with something in it is not new.
    const other = new DatabaseSync(voicePath(home));
    other.exec("CREATE TABLE t (x)");
    other.close();
    expect(voiceFileProblem(voicePath(home))).toMatch(/not a voice store/);
    expect(() => openVoice(home)).toThrow(/not a voice store/);
  });
});

describe("a deck", () => {
  it("keeps the intended audience across reopen, without changing queued cards or making owner marks", () => {
    const cards = madeUpDeck(2).map((card, i) => ({ ...card, audience: i === 0 ? "work" : "friends" }));
    addDeck(db, Buffer.from(JSON.stringify(cards)));
    db.close();
    db = openVoice(home);
    const round = startRound(db)!;
    expect(round.hand.map((card) => card.audience).sort()).toEqual(["friends", "work"]);
    expect(round.hand.every((card) => card.fits.first.length === 0 && card.fits.second.length === 0)).toBe(true);
    addDeck(db, Buffer.from(JSON.stringify(cards.map((card) => ({ ...card, audience: "friends", plain: "changed" })))));
    expect(roundNow(db)!.hand).toEqual(round.hand);
    answerCard(db, round.hand[0]!.card, "first");
    expect(earlierAnswers(db)[0]!.audience).toBe(round.hand[0]!.audience);
  });

  it("upgrades a legacy store without altering queued words, answers or order", () => {
    db.close();
    fs.rmSync(voicePath(home));
    db = openVoice(home, VOICE_STEPS.slice(0, -1));
    db.exec("INSERT INTO decks VALUES (1, 'legacy', '2001-01-01'); INSERT INTO cards VALUES (1, 'old', 1, 'a boss', 'thanks', 'thanks :)', 0, 1, '2001-01-01'); INSERT INTO versions VALUES (1, 0, 'made-up-a', 'thanks :)'), (1, 1, 'made-up-b', 'cheers 😊'); INSERT INTO rounds VALUES (1, '[1]', '2001-01-01', 'hand')");
    db.close();
    db = openVoice(home);
    expect(roundNow(db)!.hand[0]).toMatchObject({ audience: null, plain: "thanks :)", first: "cheers 😊", second: "thanks :)" });
    expect(cardCounts(db)).toEqual({ cards: 1, answered: 0, waiting: 1 });
  });

  it("loads legacy decks with unknown audience and refuses an invalid audience", () => {
    addDeck(db, deck(madeUpDeck(1)));
    expect(startRound(db)!.hand[0]!.audience).toBeNull();
    expect(() => parseDeck(JSON.stringify([{ ...madeUpDeck(1)[0], audience: "made-up-invalid" }]))).toThrow(CardError);
  });

  it("added twice is in the store once, and the file is gone each time", () => {
    const file = path.join(home, "deck.json");
    fs.writeFileSync(file, JSON.stringify(madeUpDeck(7, { test: [3] })));
    expect(addDeckFile(db, file)).toEqual({ added: 7, alreadyThere: 0, test: 1 });
    expect(fs.existsSync(file)).toBe(false);
    fs.writeFileSync(file, JSON.stringify(madeUpDeck(7, { test: [3] })));
    expect(addDeckFile(db, file)).toEqual({ added: 0, alreadyThere: 7, test: 0 });
    expect(fs.existsSync(file)).toBe(false);
    expect(cardCounts(db)).toEqual({ cards: 7, answered: 0, waiting: 7 });
  });

  it("that is not one is refused, says which card, and the file stays", () => {
    const file = path.join(home, "deck.json");
    const cards = madeUpDeck(3) as unknown[];
    (cards[1] as { versions: unknown[] }).versions = [{ voice: "only-one", text: "x" }];
    fs.writeFileSync(file, JSON.stringify(cards));
    expect(() => addDeckFile(db, file)).toThrow(/Card 2/);
    expect(fs.existsSync(file)).toBe(true);
    expect(() => parseDeck("not json")).toThrow(CardError);
    expect(cardCounts(db).cards).toBe(0);
  });

  it("keeps a random order of the two versions per card", () => {
    addDeck(db, deck(madeUpDeck(40)));
    const flips = db.prepare("SELECT flip FROM cards").all() as { flip: number }[];
    const ones = flips.filter((f) => f.flip === 1).length;
    expect(ones).toBeGreaterThan(0);
    expect(ones).toBeLessThan(40);
    const shown = startRound(db)!.hand.map((c) => c.first);
    expect(roundNow(db)!.hand.map((c) => c.first)).toEqual(shown);
  });
});

describe("a round", () => {
  beforeEach(() => {
    addDeck(db, deck(madeUpDeck(12, { test: [1, 2] })));
  });

  it("is five cards, at most one of them a test card, and names no voice before it ends", () => {
    const round = startRound(db)!;
    expect(round.hand).toHaveLength(5);
    expect(round.ended).toBe(false);
    const tests = db.prepare("SELECT count(*) AS n FROM cards WHERE test = 1 AND n IN (SELECT value FROM json_each((SELECT cards FROM rounds)))").get() as { n: number };
    expect(tests.n).toBe(1);
    const said = JSON.stringify(round);
    for (const voice of VOICES) expect(said).not.toContain(voice);
    expect(said).not.toMatch(/"test"|"voices?"/);
    const after = answerCard(db, round.hand[0]!.card, "first");
    expect(JSON.stringify(after)).not.toMatch(/early-made-up|later-made-up|"test"|"voices?"/);
    expect(JSON.stringify(earlierAnswers(db))).not.toMatch(/early-made-up|later-made-up|"test"|"voices?"/);
  });

  it("goes on at the next card, and says the voices once it has ended", () => {
    const round = startRound(db)!;
    const [a, b, c, d, e] = round.hand.map((x) => x.card);
    answerCard(db, a!, "first");
    db.close();
    db = openVoice(home);
    expect(roundNow(db)!.hand[0]!.card).toBe(b);
    answerCard(db, b!, "second");
    answerCard(db, c!, "neither");
    fixCard(db, d!, "Ladder back Friday, thanks.");
    const ended = answerCard(db, e!, "first");
    expect(ended.ended).toBe(true);
    expect(ended.hand).toEqual([]);
    expect(ended.answered.every((x) => x.voices && typeof x.test === "boolean")).toBe(true);
    const s = ended.summary!;
    expect(s.picks + s.test.picks + s.fixes + s.neither).toBe(5);
    expect(s.fixes).toBe(1);
    expect(s.later).toBe(0);
    // The next round deals cards nobody has answered.
    const next = startRound(db)!;
    expect(next.round).toBe(round.round + 1);
    expect(next.hand.map((x) => x.card)).not.toContain(a);
  });

  it("puts a card off behind the next three, and Later counts for nobody", () => {
    const round = startRound(db)!;
    const [a, b, c, d, e] = round.hand.map((x) => x.card);
    const after = answerCard(db, a!, "later");
    expect(after.hand.map((x) => x.card)).toEqual([b, c, d, a, e]);
    expect(after.hand[3]!.later).toBe(true);
    expect(after.answered).toEqual([]);
    expect(earlierAnswers(db)).toEqual([]);
    for (const n of [b, c, d]) answerCard(db, n!, "first");
    answerCard(db, a!, "second");
    // The last card put off ends the round and waits for another.
    const ended = answerCard(db, e!, "later");
    expect(ended.ended).toBe(true);
    expect(ended.summary!.later).toBe(1);
    expect(ended.answered.map((x) => x.card)).not.toContain(e);
    expect(startRound(db)!.hand.map((x) => x.card)).toContain(e);
  });

  it("undo and change add rows; the earlier rows stay and the latest counts", () => {
    const round = startRound(db)!;
    const [a, b] = round.hand.map((x) => x.card);
    answerCard(db, a!, "first");
    const undone = undoStep(db);
    expect(undone.hand[0]!.card).toBe(a);
    answerCard(db, a!, "second");
    answerCard(db, b!, "neither");
    changeAnswer(db, a!, "fixed", "My own words about the ladder.");
    changeAnswer(db, a!, "neither", null);
    const rows = answersTable();
    expect(rows.map((r) => [r.what, r.answer])).toEqual([
      ["answer", "first"],
      ["undo", null],
      ["answer", "second"],
      ["answer", "neither"],
      ["change", "fixed"],
      ["change", "neither"],
    ]);
    const a1 = earlierAnswers(db).find((x) => x.card === a)!;
    expect(a1.answer).toBe("neither");
    expect(a1.changed).toBe(2);
    // Undo takes back the last change, and the one before counts again.
    undoStep(db);
    expect(earlierAnswers(db).find((x) => x.card === a)!.answer).toBe("fixed");
    expect(answersTable()).toHaveLength(7);
  });

  it("undo goes back at most forty steps in a row", () => {
    const round = startRound(db)!;
    const [a] = round.hand.map((x) => x.card);
    // Put the front card off and on again: many steps in one round.
    let hand = round.hand.map((x) => x.card);
    for (let k = 0; k < UNDO_STEPS + 5; k++) hand = answerCard(db, hand[0]!, "later").hand.map((x) => x.card);
    for (let k = 0; k < UNDO_STEPS; k++) undoStep(db);
    expect(() => undoStep(db)).toThrow(/nothing more/);
    expect(roundNow(db)!.undo).toBe(false);
    expect(a).toBeDefined();
  }, 30_000); // many saves to the disk; says nothing about speed

  it("refuses an answer to a card not in the hand, and a change of a card with no answer", () => {
    const round = startRound(db)!;
    expect(() => answerCard(db, 9999, "first")).toThrow(CardError);
    expect(() => changeAnswer(db, round.hand[0]!.card, "first", null)).toThrow(/no answer/);
    expect(() => fixCard(db, round.hand[0]!.card, "   ")).toThrow(/needs words/);
    expect(answersTable()).toEqual([]);
  });

  it("keeps the words of a fix while they are typed, and drops them once saved", () => {
    const round = startRound(db)!;
    const card = round.hand[0]!.card;
    keepTyping(db, card, "Ladder back on Fri");
    db.close();
    db = openVoice(home);
    expect(roundNow(db)!.hand[0]!.typing).toBe("Ladder back on Fri");
    fixCard(db, card, "Ladder back on Friday.");
    expect(db.prepare("SELECT count(*) AS n FROM typing").get()).toEqual({ n: 0 });
    expect(earlierAnswers(db)[0]).toMatchObject({ card, answer: "fixed", words: "Ladder back on Friday." });
  });
});
