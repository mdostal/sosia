// The cards about how the owner sounds (story vt-01): a deck comes in once,
// five cards make a round, and every answer, undo and change is a new row in
// voice.db (store.ts). Where a round stands is read back from its rows, so a
// stop right after an answer opens the round at the next card.
//
// Which voice wrote which version, and whether a card only measures (a test
// card), stay on the server until the round has ended: nothing a round gives
// the window before then names a voice. The two versions are called first and
// second, in an order chosen at random per card when it came in and kept.
import { createHash, randomInt } from "node:crypto";
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { inWrite } from "./store.ts";

export const ROUND_SIZE = 5;
/** Later puts a card behind this many others. */
export const LATER_BEHIND = 3;
/** Undo goes back at most this many steps in a row. */
export const UNDO_STEPS = 40;
/** At most one test card in a round. */
const TESTS_A_ROUND = 1;
export const MAX_DECK_BYTES = 50 * 1024 * 1024;
export const MAX_WORDS = 20_000;

export type Answer = "first" | "second" | "neither" | "later" | "fixed";
export const ANSWERS = ["first", "second", "neither", "later"] as const;
/** What an earlier answer may become. Later is "not known yet", so it is never a change. */
export const CHANGES = ["first", "second", "neither", "fixed"] as const;

const text = (max: number) => z.string().max(max);
const DeckCard = z.object({
  id: z.string().min(1).max(200),
  to: text(200),
  about: text(500),
  plain: text(MAX_WORDS),
  versions: z.tuple([z.object({ voice: z.string().min(1).max(100), text: z.string().min(1).max(MAX_WORDS) }), z.object({ voice: z.string().min(1).max(100), text: z.string().min(1).max(MAX_WORDS) })]),
  teaches: z.boolean(),
});
export const Deck = z.array(DeckCard).max(100_000);
export type DeckCard = z.infer<typeof DeckCard>;

/** What went wrong with a card request. `kind` picks the answer the window gets; the message names no path and no words. */
export class CardError extends Error {
  readonly kind: "bad" | "not_found" | "conflict";
  constructor(kind: CardError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface DeckCounts {
  /** Cards new to the store. */
  added: number;
  /** Cards it already had. */
  alreadyThere: number;
  /** Of the added, cards that only measure. */
  test: number;
}

/** Reads a deck as `training/voice.py cards` writes it. Throws a CardError that says which card is wrong, never what it says. */
export function parseDeck(bytes: Buffer | string): DeckCard[] {
  let value: unknown;
  try {
    value = JSON.parse(typeof bytes === "string" ? bytes : bytes.toString("utf8"));
  } catch {
    throw new CardError("bad", "That file is not a deck of cards (it is not JSON).");
  }
  const parsed = Deck.safeParse(value);
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path[0];
    throw new CardError("bad", typeof where === "number" ? `Card ${where + 1} of the deck is not one Sosia reads.` : "That file is not a deck of cards.");
  }
  return parsed.data;
}

/** Adds a deck. A card the store has (by its id) is left as it is, so a deck added twice is there once. */
export function addDeck(db: DatabaseSync, bytes: Buffer, now = new Date()): DeckCounts {
  const cards = parseDeck(bytes);
  const print = createHash("sha256").update(bytes).digest("hex");
  const at = now.toISOString();
  return inWrite(db, () => {
    const known = db.prepare("SELECT id FROM decks WHERE print = ?").get(print) as { id: number } | undefined;
    const deck = known ? known.id : Number(db.prepare("INSERT INTO decks (print, added_at) VALUES (?, ?)").run(print, at).lastInsertRowid);
    const card = db.prepare("INSERT INTO cards (id, deck, to_whom, about, plain, test, flip, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING");
    const version = db.prepare("INSERT INTO versions (card, side, voice, text) VALUES (?, ?, ?, ?)");
    const counts: DeckCounts = { added: 0, alreadyThere: 0, test: 0 };
    for (const one of cards) {
      const made = card.run(one.id, deck, one.to, one.about, one.plain, one.teaches ? 0 : 1, randomInt(2), at);
      if (!made.changes) {
        counts.alreadyThere += 1;
        continue;
      }
      const n = Number(made.lastInsertRowid);
      one.versions.forEach((v, side) => version.run(n, side, v.voice, v.text));
      counts.added += 1;
      if (!one.teaches) counts.test += 1;
    }
    return counts;
  });
}

/** `sosia voice cards add <file>`: reads the deck once, adds it, and deletes the file once the store has it. */
export function addDeckFile(db: DatabaseSync, file: string): DeckCounts {
  const size = fs.statSync(file).size;
  if (size > MAX_DECK_BYTES) throw new CardError("bad", "That deck is too large.");
  const counts = addDeck(db, fs.readFileSync(file));
  fs.rmSync(file, { force: true });
  return counts;
}

interface CardRow {
  n: number;
  to_whom: string;
  about: string;
  plain: string;
  test: number;
  flip: number;
}
interface StepRow {
  id: number;
  round: number;
  card: number | null;
  what: "answer" | "change" | "undo";
  answer: Answer | null;
  words: string | null;
  undoes: number | null;
  at: string;
}

/** A card in the hand: what the window may show before the round ends. */
export interface OpenCard {
  card: number;
  to: string;
  about: string;
  plain: string;
  first: string;
  second: string;
  /** Put off for later in this round: "You kept this for later". */
  later: boolean;
  /** Words of a fix being typed, kept from before. */
  typing: string | null;
}

/** An answered card. `voices` and `test` are there only once its round has ended. */
export interface AnsweredCard extends Omit<OpenCard, "later" | "typing"> {
  answer: Exclude<Answer, "later">;
  words: string | null;
  round: number;
  at: string;
  /** How often the first answer was changed since. */
  changed: number;
  test?: boolean;
  voices?: { first: string; second: string };
}

export interface RoundSummary {
  /** Counted from the round's own answers, test cards left out. */
  picks: number;
  fixes: number;
  neither: number;
  /** Cards put off and not answered; they come back in a later round and count for nobody. */
  later: number;
  /** How many picks went to each voice. */
  byVoice: Record<string, number>;
  /** Test cards, on a line of their own. */
  test: { picks: number; byVoice: Record<string, number> };
}

export interface RoundView {
  round: number;
  ended: boolean;
  /** The cards still to answer, the next one first. Empty once the round has ended. */
  hand: OpenCard[];
  /** The round's answered cards, in the order they were dealt. */
  answered: AnsweredCard[];
  /** Whether Undo can go back a step. */
  undo: boolean;
  /** Cards with no answer outside this round. */
  waiting: number;
  summary?: RoundSummary;
}

const cardRow = (db: DatabaseSync, n: number): CardRow | undefined =>
  db.prepare("SELECT n, to_whom, about, plain, test, flip FROM cards WHERE n = ?").get(n) as CardRow | undefined;

const versionsOf = (db: DatabaseSync, card: CardRow): { first: { voice: string; text: string }; second: { voice: string; text: string } } => {
  const rows = db.prepare("SELECT side, voice, text FROM versions WHERE card = ? ORDER BY side").all(card.n) as { side: number; voice: string; text: string }[];
  const [a, b] = card.flip ? [rows[1]!, rows[0]!] : [rows[0]!, rows[1]!];
  return { first: { voice: a.voice, text: a.text }, second: { voice: b.voice, text: b.text } };
};

const latestRound = (db: DatabaseSync): { n: number; cards: number[] } | null => {
  const row = db.prepare("SELECT n, cards FROM rounds ORDER BY n DESC LIMIT 1").get() as { n: number; cards: string } | undefined;
  return row ? { n: row.n, cards: JSON.parse(row.cards) as number[] } : null;
};

const undoneIn = (rows: readonly StepRow[]): Set<number> => new Set(rows.filter((r) => r.what === "undo").map((r) => r.undoes!));

/** The steps of a round, as rows, oldest first. */
const stepsOf = (db: DatabaseSync, round: number): StepRow[] =>
  db.prepare("SELECT id, round, card, what, answer, words, undoes, at FROM answers WHERE round = ? ORDER BY id").all(round) as unknown as StepRow[];

/** Where a round stands: the cards still to answer, in order, and the ones put off for later. */
function standing(cards: readonly number[], steps: readonly StepRow[]): { queue: number[]; later: Set<number> } {
  const undone = undoneIn(steps);
  const queue = [...cards];
  const later = new Set<number>();
  for (const step of steps) {
    if (step.what !== "answer" || undone.has(step.id)) continue;
    const at = queue.indexOf(step.card!);
    if (at < 0) continue;
    queue.splice(at, 1);
    if (step.answer === "later") {
      later.add(step.card!);
      // Behind the next three; the last card left ends the round and comes back in another.
      if (queue.length) queue.splice(Math.min(LATER_BEHIND, queue.length), 0, step.card!);
    } else later.delete(step.card!);
  }
  return { queue, later };
}

/** The answer that counts for a card: its latest answer or change that was not undone, Later left out. */
function counting(db: DatabaseSync, card: number): { answer: Exclude<Answer, "later">; words: string | null; round: number; at: string; changed: number } | null {
  const rows = db.prepare("SELECT id, round, card, what, answer, words, undoes, at FROM answers WHERE card = ? AND what != 'undo' ORDER BY id").all(card) as unknown as StepRow[];
  if (!rows.length) return null;
  const ids = rows.map((r) => r.id);
  const marks = db.prepare(`SELECT undoes FROM answers WHERE what = 'undo' AND undoes IN (${ids.map(() => "?").join(",")})`).all(...ids) as { undoes: number }[];
  const undone = new Set(marks.map((m) => m.undoes));
  const live = rows.filter((r) => !undone.has(r.id) && r.answer !== "later");
  const last = live.at(-1);
  if (!last) return null;
  const first = live[0]!;
  return { answer: last.answer as Exclude<Answer, "later">, words: last.words, round: first.round, at: last.at, changed: live.length - 1 };
}

const roundEnded = (db: DatabaseSync, round: number): boolean => {
  const found = db.prepare("SELECT cards FROM rounds WHERE n = ?").get(round) as { cards: string } | undefined;
  if (!found) return false;
  return standing(JSON.parse(found.cards) as number[], stepsOf(db, round)).queue.length === 0;
};

function answeredCard(db: DatabaseSync, row: CardRow, counted: NonNullable<ReturnType<typeof counting>>, reveal: boolean): AnsweredCard {
  const v = versionsOf(db, row);
  return {
    card: row.n,
    to: row.to_whom,
    about: row.about,
    plain: row.plain,
    first: v.first.text,
    second: v.second.text,
    ...counted,
    ...(reveal ? { test: row.test === 1, voices: { first: v.first.voice, second: v.second.voice } } : {}),
  };
}

/** Cards with no answer that counts, not in the open round, the oldest first. */
const waitingCards = (db: DatabaseSync, except: ReadonlySet<number>): CardRow[] =>
  (db.prepare("SELECT n, to_whom, about, plain, test, flip FROM cards ORDER BY n").all() as unknown as CardRow[]).filter((c) => !except.has(c.n) && !counting(db, c.n));

/** How many steps Undo may still go back. */
function undoLeft(steps: readonly StepRow[]): number {
  const undone = undoneIn(steps);
  let inARow = 0;
  for (let k = steps.length - 1; k >= 0 && steps[k]!.what === "undo"; k--) inARow += 1;
  const left = steps.filter((s) => s.what !== "undo" && !undone.has(s.id)).length;
  return Math.max(0, Math.min(left, UNDO_STEPS - inARow));
}

function summarise(answered: readonly AnsweredCard[], laterLeft: number): RoundSummary {
  const summary: RoundSummary = { picks: 0, fixes: 0, neither: 0, later: laterLeft, byVoice: {}, test: { picks: 0, byVoice: {} } };
  for (const card of answered) {
    const voice = card.answer === "first" ? card.voices!.first : card.answer === "second" ? card.voices!.second : null;
    if (card.test) {
      if (voice) {
        summary.test.picks += 1;
        summary.test.byVoice[voice] = (summary.test.byVoice[voice] ?? 0) + 1;
      }
      continue;
    }
    if (voice) {
      summary.picks += 1;
      summary.byVoice[voice] = (summary.byVoice[voice] ?? 0) + 1;
    } else if (card.answer === "fixed") summary.fixes += 1;
    else summary.neither += 1;
  }
  return summary;
}

/** The latest round as the window sees it, or null before the first round. */
export function roundNow(db: DatabaseSync): RoundView | null {
  const round = latestRound(db);
  if (!round) return null;
  const steps = stepsOf(db, round.n);
  const { queue, later } = standing(round.cards, steps);
  const ended = queue.length === 0;
  const typing = new Map((db.prepare("SELECT card, words FROM typing").all() as { card: number; words: string }[]).map((t) => [t.card, t.words]));
  const hand = queue.map((n): OpenCard => {
    const row = cardRow(db, n)!;
    const v = versionsOf(db, row);
    return { card: n, to: row.to_whom, about: row.about, plain: row.plain, first: v.first.text, second: v.second.text, later: later.has(n), typing: typing.get(n) ?? null };
  });
  const answered: AnsweredCard[] = [];
  let laterLeft = 0;
  for (const n of round.cards) {
    const row = cardRow(db, n);
    if (!row) continue;
    const counted = counting(db, n);
    if (counted) answered.push(answeredCard(db, row, counted, ended));
    else if (ended) laterLeft += 1;
  }
  const waiting = waitingCards(db, ended ? new Set() : new Set(round.cards)).length;
  return { round: round.n, ended, hand, answered, undo: undoLeft(steps) > 0, waiting, ...(ended ? { summary: summarise(answered, laterLeft) } : {}) };
}

/** Deals the next round of five, unless one is open (then that one is given). Null when no card waits. */
export function startRound(db: DatabaseSync, now = new Date()): RoundView | null {
  return inWrite(db, () => {
    const open = roundNow(db);
    if (open && !open.ended) return open;
    const deal: number[] = [];
    let tests = 0;
    for (const card of waitingCards(db, new Set())) {
      if (deal.length === ROUND_SIZE) break;
      if (card.test) {
        if (tests >= TESTS_A_ROUND) continue;
        tests += 1;
      }
      deal.push(card.n);
    }
    if (!deal.length) return open;
    db.prepare("INSERT INTO rounds (cards, started_at) VALUES (?, ?)").run(JSON.stringify(deal), now.toISOString());
    return roundNow(db);
  });
}

const openRoundWith = (db: DatabaseSync, card: number): number => {
  const round = latestRound(db);
  if (!round) throw new CardError("conflict", "No round has been dealt yet.");
  const { queue } = standing(round.cards, stepsOf(db, round.n));
  if (!queue.includes(card)) throw new CardError(cardRow(db, card) ? "conflict" : "not_found", "That card is not in the hand.");
  return round.n;
};

const checkWords = (words: string): string => {
  if (!words.trim()) throw new CardError("bad", "A fix needs words.");
  if (words.length > MAX_WORDS) throw new CardError("bad", "That fix is too long.");
  return words;
};

/** Answers a card in the hand. The row is stored before the reply goes back. */
export function answerCard(db: DatabaseSync, card: number, answer: (typeof ANSWERS)[number], now = new Date()): RoundView {
  return inWrite(db, () => {
    const round = openRoundWith(db, card);
    db.prepare("INSERT INTO answers (round, card, what, answer, at) VALUES (?, ?, 'answer', ?, ?)").run(round, card, answer, now.toISOString());
    return roundNow(db)!;
  });
}

/** Saves a fix: the owner's own words are the answer to that card. The words being typed are dropped. */
export function fixCard(db: DatabaseSync, card: number, words: string, now = new Date()): RoundView {
  checkWords(words);
  return inWrite(db, () => {
    const round = openRoundWith(db, card);
    db.prepare("INSERT INTO answers (round, card, what, answer, words, at) VALUES (?, ?, 'answer', 'fixed', ?, ?)").run(round, card, words, now.toISOString());
    db.prepare("DELETE FROM typing WHERE card = ?").run(card);
    return roundNow(db)!;
  });
}

/** Keeps the words of a fix while they are typed; empty words drop them. */
export function keepTyping(db: DatabaseSync, card: number, words: string, now = new Date()): void {
  if (words.length > MAX_WORDS) throw new CardError("bad", "That fix is too long.");
  if (!cardRow(db, card)) throw new CardError("not_found", "There is no such card.");
  if (!words) db.prepare("DELETE FROM typing WHERE card = ?").run(card);
  else db.prepare("INSERT INTO typing (card, words, at) VALUES (?, ?, ?) ON CONFLICT (card) DO UPDATE SET words = excluded.words, at = excluded.at").run(card, words, now.toISOString());
}

/** Takes back the latest step of the latest round, by adding a row that says so. */
export function undoStep(db: DatabaseSync, now = new Date()): RoundView {
  return inWrite(db, () => {
    const round = latestRound(db);
    if (!round) throw new CardError("conflict", "There is nothing to undo.");
    const steps = stepsOf(db, round.n);
    if (undoLeft(steps) === 0) throw new CardError("conflict", "There is nothing more to undo.");
    const undone = undoneIn(steps);
    const last = steps.filter((s) => s.what !== "undo" && !undone.has(s.id)).at(-1)!;
    db.prepare("INSERT INTO answers (round, card, what, undoes, at) VALUES (?, ?, 'undo', ?, ?)").run(round.n, last.card, last.id, now.toISOString());
    return roundNow(db)!;
  });
}

/** Changes an earlier answer: a new row; the earlier ones stay, and the latest counts. */
export function changeAnswer(db: DatabaseSync, card: number, answer: (typeof CHANGES)[number], words: string | null, now = new Date()): RoundView {
  if (answer === "fixed") checkWords(words ?? "");
  else if (words !== null) throw new CardError("bad", "Only a fix has words.");
  return inWrite(db, () => {
    if (!cardRow(db, card)) throw new CardError("not_found", "There is no such card.");
    if (!counting(db, card)) throw new CardError("conflict", "That card has no answer to change.");
    const round = latestRound(db)!;
    db.prepare("INSERT INTO answers (round, card, what, answer, words, at) VALUES (?, ?, 'change', ?, ?, ?)").run(round.n, card, answer, answer === "fixed" ? words : null, now.toISOString());
    if (answer === "fixed") db.prepare("DELETE FROM typing WHERE card = ?").run(card);
    return roundNow(db)!;
  });
}

/** Earlier answers, the latest first. Voices and test cards only for rounds that have ended. */
export function earlierAnswers(db: DatabaseSync): AnsweredCard[] {
  const ended = new Map<number, boolean>();
  const isEnded = (round: number) => {
    if (!ended.has(round)) ended.set(round, roundEnded(db, round));
    return ended.get(round)!;
  };
  const cards = db.prepare("SELECT DISTINCT card FROM answers WHERE card IS NOT NULL").all() as { card: number }[];
  const out: AnsweredCard[] = [];
  for (const { card } of cards) {
    const row = cardRow(db, card);
    const counted = row ? counting(db, card) : null;
    if (row && counted) out.push(answeredCard(db, row, counted, isEnded(counted.round)));
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.card - a.card));
}

/** Counts only, for the command line and Home. */
export function cardCounts(db: DatabaseSync): { cards: number; answered: number; waiting: number } {
  const cards = Number((db.prepare("SELECT count(*) AS n FROM cards").get() as { n: number }).n);
  const waiting = waitingCards(db, new Set()).length;
  return { cards, answered: cards - waiting, waiting };
}
