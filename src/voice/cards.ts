// The cards about how the owner sounds (story vt-01): a deck comes in once,
// five cards make a round, and every answer, undo and change is a new row in
// voice.db (store.ts). Where a round stands is read back from its rows, so a
// stop right after an answer opens the round at the next card.
//
// Which voice wrote which version, and whether a card only measures (a test
// card), stay on the server until the round has ended: nothing a round gives
// the window before then names a voice. The two versions are called first and
// second, in an order chosen at random per card when it came in and kept.
//
// A round is dealt in one of three ways (vt-06), kept on the round so it never
// changes inside one: hand (two versions, one in front), both (one card, keep
// one version) and one (one version alone, yes or no). In the one way a slot
// is one half of a card; both halves of a message come in the same round where
// they fit, and an answer to a half is saved with its half. A single half is
// never made into a pair.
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
/** Answers to one version alone (the one way): yes, no, or later. Yes is stored as that version's own name, no as neither. */
export const HALF_ANSWERS = ["yes", "no", "later"] as const;
export const HALF_CHANGES = ["yes", "no", "fixed"] as const;

/** How a round shows its cards. */
export type Way = "hand" | "both" | "one";
export const WAYS: readonly Way[] = ["hand", "both", "one"];
/** The owner's choice in Settings: a way, or mix (a different way each round). */
export type Style = Way | "mix";
export const STYLES: readonly Style[] = ["hand", "both", "one", "mix"];
/** Half 0 is the first version as shown, half 1 the second. */
export type Half = 0 | 1;
export const AUDIENCES = ["work", "friends"] as const;
export type Audience = (typeof AUDIENCES)[number];
export interface Fits {
  first: Audience[];
  second: Audience[];
}

/** Current yeses only: no row or a withdrawn mark means not said. */
export function fitsOf(db: DatabaseSync, card: number): Fits {
  const fits: Fits = { first: [], second: [] };
  const rows = db.prepare(`SELECT half, audience FROM fits WHERE card = ? AND marked = 1
    AND id IN (SELECT max(id) FROM fits WHERE card = ? GROUP BY half, audience)
    ORDER BY half, CASE audience WHEN 'work' THEN 0 ELSE 1 END`).all(card, card) as { half: Half; audience: Audience }[];
  for (const row of rows) fits[row.half === 0 ? "first" : "second"].push(row.audience);
  return fits;
}

/** A mark belongs to the displayed half and never answers or completes a card. */
export function markFit(db: DatabaseSync, card: number, half: Half, audience: Audience, marked: boolean, now = new Date()): Fits {
  if (!Number.isSafeInteger(card) || card <= 0 || (half !== 0 && half !== 1) || !AUDIENCES.includes(audience) || typeof marked !== "boolean") throw new CardError("bad", "That is not a mark for this card.");
  return inWrite(db, () => {
    if (!cardRow(db, card)) throw new CardError("not_found", "There is no such card.");
    db.prepare("INSERT INTO fits (card, half, audience, marked, at) VALUES (?, ?, ?, ?, ?)").run(card, half, audience, marked ? 1 : 0, now.toISOString());
    return fitsOf(db, card);
  });
}

const text = (max: number) => z.string().max(max);
const DeckCard = z.object({
  id: z.string().min(1).max(200),
  to: text(200),
  audience: z.enum(AUDIENCES).nullable().optional(),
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
    const card = db.prepare("INSERT INTO cards (id, deck, to_whom, about, plain, test, flip, added_at, audience) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING");
    const version = db.prepare("INSERT INTO versions (card, side, voice, text) VALUES (?, ?, ?, ?)");
    const counts: DeckCounts = { added: 0, alreadyThere: 0, test: 0 };
    for (const one of cards) {
      const made = card.run(one.id, deck, one.to, one.about, one.plain, one.teaches ? 0 : 1, randomInt(2), at, one.audience ?? null);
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
  audience: Audience | null;
  about: string;
  plain: string;
  test: number;
  flip: number;
}
interface StepRow {
  id: number;
  round: number;
  card: number | null;
  half: Half | null;
  what: "answer" | "change" | "undo";
  answer: Answer | null;
  words: string | null;
  undoes: number | null;
  at: string;
}

/** A card in the hand: what the window may show before the round ends. */
export interface OpenCard {
  fits: Fits;
  /** Intended reader, not an owner mark. Legacy decks remain unknown. */
  audience: Audience | null;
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
  /** In a round dealt the one way: the version this card asks about. */
  half?: Half;
  /**
   * In a round dealt the one way: whether the other version has no answer yet, so the owner may turn
   * to it and answer that one instead (it then still comes as its own card).
   */
  otherOpen?: boolean;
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

/** One true thing counted from the round's answers, and what the twin does with it. */
export interface Lesson {
  says: string;
  twin: string;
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
  /** What the twin learned from this round, or null when nothing true can be said. */
  lesson: Lesson | null;
}

export interface RoundView {
  round: number;
  /** How this round shows its cards; it never changes inside a round. */
  way: Way;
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
  db.prepare("SELECT n, to_whom, audience, about, plain, test, flip FROM cards WHERE n = ?").get(n) as CardRow | undefined;

const versionsOf = (db: DatabaseSync, card: CardRow): { first: { voice: string; text: string }; second: { voice: string; text: string } } => {
  const rows = db.prepare("SELECT side, voice, text FROM versions WHERE card = ? ORDER BY side").all(card.n) as { side: number; voice: string; text: string }[];
  const [a, b] = card.flip ? [rows[1]!, rows[0]!] : [rows[0]!, rows[1]!];
  return { first: { voice: a.voice, text: a.text }, second: { voice: b.voice, text: b.text } };
};

/** A place in a round: a card, or (the one way) one half of it. */
interface Slot {
  card: number;
  half: Half | null;
}
interface RoundRow {
  n: number;
  way: Way;
  slots: Slot[];
}
const slotsOf = (cards: string): Slot[] => (JSON.parse(cards) as (number | [number, Half])[]).map((s) => (typeof s === "number" ? { card: s, half: null } : { card: s[0], half: s[1] }));
const roundOf = (row: { n: number; cards: string; way: Way }): RoundRow => ({ n: row.n, way: row.way, slots: slotsOf(row.cards) });
const keyOf = (s: Slot) => `${s.card}:${s.half ?? ""}`;

const latestRound = (db: DatabaseSync): RoundRow | null => {
  const row = db.prepare("SELECT n, cards, way FROM rounds ORDER BY n DESC LIMIT 1").get() as { n: number; cards: string; way: Way } | undefined;
  return row ? roundOf(row) : null;
};

const undoneIn = (rows: readonly StepRow[]): Set<number> => new Set(rows.filter((r) => r.what === "undo").map((r) => r.undoes!));

/** The steps of a round, as rows, oldest first. */
const stepsOf = (db: DatabaseSync, round: number): StepRow[] =>
  db.prepare("SELECT id, round, card, half, what, answer, words, undoes, at FROM answers WHERE round = ? ORDER BY id").all(round) as unknown as StepRow[];

/**
 * Where a round stands: the slots still to answer, in order, and the ones put off for later (by keyOf).
 * An answer takes the first slot of its card. In the one way the owner may have looked at the other
 * version and answered that one: then the card's other slot asks about the version not yet answered.
 */
function standing(slots: readonly Slot[], steps: readonly StepRow[]): { queue: Slot[]; later: Set<string> } {
  const undone = undoneIn(steps);
  const queue = slots.map((s) => ({ ...s }));
  const later = new Set<string>();
  for (const step of steps) {
    if (step.what !== "answer" || undone.has(step.id)) continue;
    const at = queue.findIndex((s) => s.card === step.card);
    if (at < 0) continue;
    const [slot] = queue.splice(at, 1);
    const half = step.half ?? slot!.half;
    if (half !== null) for (const s of queue) if (s.card === step.card) s.half = (1 - half) as Half;
    const now: Slot = { card: step.card!, half };
    if (step.answer === "later") {
      later.add(keyOf(now));
      // Behind the next three; the last card left ends the round and comes back in another.
      if (queue.length) queue.splice(Math.min(LATER_BEHIND, queue.length), 0, now);
    } else later.delete(keyOf(now));
  }
  return { queue, later };
}

/** The answer that counts for a card (half null) or one half of it: its latest answer or change that was not undone, Later left out. */
function counting(db: DatabaseSync, card: number, half: Half | null = null): { answer: Exclude<Answer, "later">; words: string | null; round: number; at: string; changed: number } | null {
  const rows = db.prepare("SELECT id, round, card, half, what, answer, words, undoes, at FROM answers WHERE card = ? AND half IS ? AND what != 'undo' ORDER BY id").all(card, half) as unknown as StepRow[];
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
  return standing(slotsOf(found.cards), stepsOf(db, round)).queue.length === 0;
};

function answeredCard(db: DatabaseSync, row: CardRow, counted: NonNullable<ReturnType<typeof counting>>, reveal: boolean, half: Half | null = null): AnsweredCard {
  const v = versionsOf(db, row);
  return {
    card: row.n,
    to: row.to_whom,
    audience: row.audience,
    about: row.about,
    plain: row.plain,
    first: v.first.text,
    second: v.second.text,
    fits: fitsOf(db, row.n),
    ...counted,
    ...(half === null ? {} : { half }),
    ...(reveal ? { test: row.test === 1, voices: { first: v.first.voice, second: v.second.voice } } : {}),
  };
}

/** Cards dealt as a pair (both halves in one round) the one way. */
function dealtAsPairs(db: DatabaseSync): Set<number> {
  const pairs = new Set<number>();
  for (const row of db.prepare("SELECT n, cards, way FROM rounds WHERE way = 'one'").all() as { n: number; cards: string; way: Way }[]) {
    const seen = new Set<number>();
    for (const s of roundOf(row).slots) (seen.has(s.card) ? pairs : seen).add(s.card);
  }
  return pairs;
}

/**
 * A card still to answer: fresh (no answer at all), or one half of a pair still open (the other half
 * answered). An open half comes back only in a one-way round. A single half answered is done.
 */
interface Waiting {
  row: CardRow;
  half: Half | null;
}

/** Cards with no answer that counts, not in the open round, the oldest first. */
function waitingCards(db: DatabaseSync, except: ReadonlySet<number>): Waiting[] {
  const pairs = dealtAsPairs(db);
  const out: Waiting[] = [];
  for (const row of db.prepare("SELECT n, to_whom, audience, about, plain, test, flip FROM cards ORDER BY n").all() as unknown as CardRow[]) {
    if (except.has(row.n) || counting(db, row.n)) continue;
    const h0 = counting(db, row.n, 0);
    const h1 = counting(db, row.n, 1);
    if (!h0 && !h1) out.push({ row, half: null });
    else if (!(h0 && h1) && pairs.has(row.n)) out.push({ row, half: h0 ? 1 : 0 });
  }
  return out;
}

/** How many steps Undo may still go back. */
function undoLeft(steps: readonly StepRow[]): number {
  const undone = undoneIn(steps);
  let inARow = 0;
  for (let k = steps.length - 1; k >= 0 && steps[k]!.what === "undo"; k--) inARow += 1;
  const left = steps.filter((s) => s.what !== "undo" && !undone.has(s.id)).length;
  return Math.max(0, Math.min(left, UNDO_STEPS - inARow));
}

/** Habits a lesson may name: what a message has, and what the twin does when the owner turns it down or says yes. */
const TRAITS: readonly { re: RegExp; what: string; no: string; yes: string }[] = [
  { re: /(kind|warm|best) regards/i, what: "that ends with “regards”", no: "No “Kind regards” in your name.", yes: "You like to close with regards." },
  { re: /I hope (this|you|your|it|we)/i, what: "that says “I hope…”", no: "You start with the point, not with good wishes.", yes: "You put in a kind wish." },
  { re: /!/, what: "with an exclamation mark", no: "You go easy on exclamation marks.", yes: "An exclamation mark is fine by you." },
  { re: /\bjust\b/i, what: "with the word “just” in it", no: "You leave out “just”.", yes: "You soften things with “just”." },
];
const QUOTE_AT = 110;

/**
 * One true thing from the round's own answers, test cards left out: a habit every version the owner
 * judged agrees on (at least two, none the other way), else their own words, else nothing.
 * A pick says yes to one version and no to the other; Neither says no to both; one version alone says
 * yes or no to itself; a fix says yes to the owner's words.
 */
export function lessonOf(answered: readonly AnsweredCard[]): Lesson | null {
  const yes: string[] = [];
  const no: string[] = [];
  const real = answered.filter((a) => !a.test);
  for (const a of real) {
    const rejected = (half: Half) => {
      if (!a.fits?.[half === 0 ? "first" : "second"].length) no.push(half === 0 ? a.first : a.second);
    };
    if (a.answer === "fixed") yes.push(a.words ?? "");
    else if (a.half !== undefined) {
      if (a.answer === "neither") rejected(a.half);
      else yes.push(a.half === 0 ? a.first : a.second);
    } else if (a.answer === "neither") { rejected(0); rejected(1); }
    else if (a.answer === "first") { yes.push(a.first); rejected(1); }
    else { yes.push(a.second); rejected(0); }
  }
  let best: (Lesson & { n: number }) | null = null;
  for (const t of TRAITS) {
    const y = yes.filter((x) => t.re.test(x)).length;
    const n = no.filter((x) => t.re.test(x)).length;
    if (n > 1 && !y && n > (best?.n ?? 1)) best = { n, says: `You turned down every message ${t.what}: ${n} of ${n}.`, twin: t.no };
    if (y > 1 && !n && y > (best?.n ?? 1)) best = { n: y, says: `You said yes to every message ${t.what}: ${y} of ${y}.`, twin: t.yes };
  }
  if (best) return { says: best.says, twin: best.twin };
  const own = real.find((a) => a.answer === "fixed")?.words;
  if (own) return { says: `“${own.length > QUOTE_AT ? `${own.slice(0, QUOTE_AT - 5).replace(/\s\S*$/, "")}…` : own}”`, twin: "Your own words count most, so I start from these." };
  return null;
}

/** The voice an answer said yes to, if any. One version alone: yes is its own name. */
const voiceOf = (card: AnsweredCard): string | null => {
  if (card.answer === "first") return card.voices!.first;
  if (card.answer === "second") return card.voices!.second;
  return null;
};

function summarise(answered: readonly AnsweredCard[], laterLeft: number): RoundSummary {
  const summary: RoundSummary = { picks: 0, fixes: 0, neither: 0, later: laterLeft, byVoice: {}, test: { picks: 0, byVoice: {} }, lesson: lessonOf(answered) };
  for (const card of answered) {
    const voice = voiceOf(card);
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
  const { queue, later } = standing(round.slots, steps);
  const ended = queue.length === 0;
  const typing = new Map((db.prepare("SELECT card, words FROM typing").all() as { card: number; words: string }[]).map((t) => [t.card, t.words]));
  const hand = queue.flatMap((slot): OpenCard[] => {
    const row = cardRow(db, slot.card);
    if (!row) return [];
    const v = versionsOf(db, row);
    const open: OpenCard = { fits: fitsOf(db, slot.card), card: slot.card, to: row.to_whom, audience: row.audience, about: row.about, plain: row.plain, first: v.first.text, second: v.second.text, later: later.has(keyOf(slot)), typing: typing.get(slot.card) ?? null };
    return [slot.half === null ? open : { ...open, half: slot.half, otherOpen: !counting(db, slot.card, (1 - slot.half) as Half) }];
  });
  const answered: AnsweredCard[] = [];
  const cards = [...new Set(round.slots.map((s) => s.card))];
  for (const n of cards) {
    const row = cardRow(db, n);
    if (!row) continue;
    if (round.way === "one") {
      for (const half of [0, 1] as const) {
        const counted = counting(db, n, half);
        // The other half of a pair answered in an earlier round belongs to that round.
        if (counted && counted.round === round.n) answered.push(answeredCard(db, row, counted, ended, half));
      }
    } else {
      const counted = counting(db, n);
      if (counted) answered.push(answeredCard(db, row, counted, ended));
    }
  }
  const laterLeft = ended ? Math.max(0, round.slots.length - answered.length) : 0;
  const waiting = waitingCards(db, ended ? new Set() : new Set(cards)).length;
  return { round: round.n, way: round.way, ended, hand, answered, undo: undoLeft(steps) > 0, waiting, ...(ended ? { summary: summarise(answered, laterLeft) } : {}) };
}

/** The owner's choice of how cards are shown; a hand of cards until they pick another. */
export function styleOf(db: DatabaseSync): Style {
  const row = db.prepare("SELECT way FROM style WHERE id = 1").get() as { way: Style } | undefined;
  return row?.way ?? "hand";
}

/** Keeps the owner's choice. A round already dealt keeps its way; the choice counts from the next one. */
export function setStyle(db: DatabaseSync, style: Style): Style {
  if (!STYLES.includes(style)) throw new CardError("bad", "That is not a way to show cards.");
  db.prepare("INSERT INTO style (id, way) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET way = excluded.way").run(style);
  return style;
}

const randomWay = (ways: readonly Way[]): Way => ways[randomInt(ways.length)]!;

/** The slots of a new round dealt a way, from the cards that wait (oldest first). */
function deal(way: Way, waiting: readonly Waiting[]): Slot[] {
  if (way !== "one") {
    const slots: Slot[] = [];
    let tests = 0;
    for (const { row, half } of waiting) {
      if (slots.length === ROUND_SIZE) break;
      // A half-answered message is not brought back another way.
      if (half !== null) continue;
      if (row.test) {
        if (tests >= TESTS_A_ROUND) continue;
        tests += 1;
      }
      slots.push({ card: row.n, half: null });
    }
    return slots;
  }
  // The one way: no test cards (half a comparison measures nothing). Open halves first, then both halves
  // of new messages where they fit, and one half alone in the last place.
  const open = waiting.filter((w) => w.half !== null && !w.row.test).slice(0, ROUND_SIZE);
  const slots: Slot[] = open.map((w) => ({ card: w.row.n, half: w.half }));
  const pairs: number[] = [];
  let single: number | null = null;
  let room = ROUND_SIZE - slots.length;
  for (const { row, half } of waiting) {
    if (room === 0) break;
    if (half !== null || row.test) continue;
    if (room >= 2) {
      pairs.push(row.n);
      room -= 2;
    } else {
      single = row.n;
      room = 0;
    }
  }
  slots.push(...pairs.map((card) => ({ card, half: 0 as const })), ...pairs.map((card) => ({ card, half: 1 as const })));
  if (single !== null) slots.push({ card: single, half: 0 });
  return slots;
}

/**
 * Deals the next round of five, unless one is open (then that one is given). Null when no card waits.
 * The way is the owner's choice; Mix it up picks one of the two ways the last round was not, with `pick`.
 * When the chosen way has nothing to deal (only test cards left, or only open halves), the next way that
 * has is used.
 */
export function startRound(db: DatabaseSync, now = new Date(), pick: (ways: readonly Way[]) => Way = randomWay): RoundView | null {
  return inWrite(db, () => {
    const open = roundNow(db);
    if (open && !open.ended) return open;
    const waiting = waitingCards(db, new Set());
    if (!waiting.length) return open;
    const style = styleOf(db);
    const chosen = style === "mix" ? pick(WAYS.filter((w) => w !== open?.way)) : style;
    for (const way of [chosen, ...WAYS.filter((w) => w !== chosen)]) {
      const slots = deal(way, waiting);
      if (!slots.length) continue;
      const cards = slots.map((s) => (s.half === null ? s.card : [s.card, s.half]));
      db.prepare("INSERT INTO rounds (cards, way, started_at) VALUES (?, ?, ?)").run(JSON.stringify(cards), way, now.toISOString());
      return roundNow(db);
    }
    return open;
  });
}

/** The open round the card is in. A round dealt the one way needs the half; another way refuses one. */
const openRoundWith = (db: DatabaseSync, card: number, half: Half | null): number => {
  const round = latestRound(db);
  if (!round) throw new CardError("conflict", "No round has been dealt yet.");
  const { queue } = standing(round.slots, stepsOf(db, round.n));
  if (!queue.some((s) => s.card === card)) throw new CardError(cardRow(db, card) ? "conflict" : "not_found", "That card is not in the hand.");
  if ((round.way === "one") !== (half !== null)) throw new CardError("bad", round.way === "one" ? "Say which version the answer is about." : "This round shows both versions; the answer is about the card.");
  if (half !== null && counting(db, card, half)) throw new CardError("conflict", "That version has its answer. Change it under Earlier answers.");
  return round.n;
};

/** What a yes or no to one version is stored as: the version's own name, or neither. */
const halfAnswer = (half: Half, answer: "yes" | "no"): Answer => (answer === "no" ? "neither" : half === 0 ? "first" : "second");

export interface AnswerOptions {
  /** The version the answer is about, in a round dealt the one way. */
  half?: Half;
  now?: Date;
}

const checkWords = (words: string): string => {
  if (!words.trim()) throw new CardError("bad", "A fix needs words.");
  if (words.length > MAX_WORDS) throw new CardError("bad", "That fix is too long.");
  return words;
};

/**
 * Answers a card in the hand. The row is stored before the reply goes back. A round dealt the one way
 * takes yes, no or later for one half; the others take first, second, neither or later.
 */
export function answerCard(db: DatabaseSync, card: number, answer: (typeof ANSWERS)[number] | (typeof HALF_ANSWERS)[number], { half, now = new Date() }: AnswerOptions = {}): RoundView {
  const h = half ?? null;
  if (h === null ? !(ANSWERS as readonly string[]).includes(answer) : !(HALF_ANSWERS as readonly string[]).includes(answer)) throw new CardError("bad", "That is not an answer to this card.");
  return inWrite(db, () => {
    const round = openRoundWith(db, card, h);
    const stored = h !== null && answer !== "later" ? halfAnswer(h, answer as "yes" | "no") : answer;
    db.prepare("INSERT INTO answers (round, card, half, what, answer, at) VALUES (?, ?, ?, 'answer', ?, ?)").run(round, card, h, stored, now.toISOString());
    return roundNow(db)!;
  });
}

/** Saves a fix: the owner's own words are the answer to that card (or that version). The words being typed are dropped. */
export function fixCard(db: DatabaseSync, card: number, words: string, { half, now = new Date() }: AnswerOptions = {}): RoundView {
  checkWords(words);
  return inWrite(db, () => {
    const round = openRoundWith(db, card, half ?? null);
    db.prepare("INSERT INTO answers (round, card, half, what, answer, words, at) VALUES (?, ?, ?, 'answer', 'fixed', ?, ?)").run(round, card, half ?? null, words, now.toISOString());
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
    db.prepare("INSERT INTO answers (round, card, half, what, undoes, at) VALUES (?, ?, ?, 'undo', ?, ?)").run(round.n, last.card, last.half, last.id, now.toISOString());
    return roundNow(db)!;
  });
}

/** Changes an earlier answer (to a card, or with `half` to one version alone): a new row; the earlier ones stay, and the latest counts. */
export function changeAnswer(db: DatabaseSync, card: number, answer: (typeof CHANGES)[number] | (typeof HALF_CHANGES)[number], words: string | null, { half, now = new Date() }: AnswerOptions = {}): RoundView {
  const h = half ?? null;
  if (h === null ? !(CHANGES as readonly string[]).includes(answer) : !(HALF_CHANGES as readonly string[]).includes(answer)) throw new CardError("bad", "That is not an answer to this card.");
  if (answer === "fixed") checkWords(words ?? "");
  else if (words !== null) throw new CardError("bad", "Only a fix has words.");
  return inWrite(db, () => {
    if (!cardRow(db, card)) throw new CardError("not_found", "There is no such card.");
    if (!counting(db, card, h)) throw new CardError("conflict", "That card has no answer to change.");
    const round = latestRound(db)!;
    const stored = h !== null && answer !== "fixed" ? halfAnswer(h, answer as "yes" | "no") : answer;
    db.prepare("INSERT INTO answers (round, card, half, what, answer, words, at) VALUES (?, ?, ?, 'change', ?, ?, ?)").run(round.n, card, h, stored, answer === "fixed" ? words : null, now.toISOString());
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
  const cards = db.prepare("SELECT DISTINCT card, half FROM answers WHERE card IS NOT NULL").all() as { card: number; half: Half | null }[];
  const out: AnsweredCard[] = [];
  for (const { card, half } of cards) {
    const row = cardRow(db, card);
    const counted = row ? counting(db, card, half) : null;
    if (row && counted) out.push(answeredCard(db, row, counted, isEnded(counted.round), half));
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.card - a.card || (b.half ?? 0) - (a.half ?? 0)));
}

export interface Pair {
  /** Intended audience, separate from the owner's marks; null means unknown. */
  audience: Audience | null;
  audiences?: Audience[];
  card: number;
  /** The card's id in its deck. */
  id: string;
  kept: { voice: string; text: string };
  other: { voice: string; text: string };
}
export interface Single {
  /** Intended audience, separate from the owner's marks; null means unknown. */
  audience: Audience | null;
  audiences?: Audience[];
  card: number;
  id: string;
  voice: string;
  text: string;
  yes: boolean;
}

/**
 * The preferences the answers make, the same whichever way they were given (test cards left out):
 * a pick of one version over the other is a pair; in the one way, yes to one half and no to the other is
 * that same pair. A yes or no to one version with no opposite answer to the other is a single, never a pair.
 * Neither, Later and a fix make no pair.
 */
export function pairsOf(db: DatabaseSync): { pairs: Pair[]; singles: Single[] } {
  const pairs: Pair[] = [];
  const singles: Single[] = [];
  for (const row of db.prepare("SELECT n, id, to_whom, audience, about, plain, test, flip FROM cards WHERE test = 0 ORDER BY n").all() as unknown as (CardRow & { id: string })[]) {
    const v = versionsOf(db, row);
    const fits = fitsOf(db, row.n);
    const marks = [fits.first, fits.second];
    for (const h of [0, 1] as const) {
      if (marks[h]!.length) singles.push({ card: row.n, id: row.id, audience: row.audience, ...(h === 0 ? v.first : v.second), yes: true, audiences: marks[h]! });
    }
    const pair = (kept: Half) => {
      if (marks[1 - kept]!.length) return;
      pairs.push({ card: row.n, id: row.id, audience: row.audience, kept: kept === 0 ? v.first : v.second, other: kept === 0 ? v.second : v.first,
        ...(marks[kept]!.length ? { audiences: marks[kept]! } : {}) });
    };
    const whole = counting(db, row.n);
    if (whole) {
      if (whole.answer === "first") pair(0);
      else if (whole.answer === "second") pair(1);
      continue;
    }
    const halves = ([0, 1] as const).map((h) => {
      const c = counting(db, row.n, h);
      return c && c.answer !== "fixed" ? c.answer !== "neither" : null;
    });
    const [a, b] = halves;
    if (a !== null && b !== null && a !== b) pair(a ? 0 : 1);
    else if ((a === null) !== (b === null)) {
      const h = a === null ? 1 : 0;
      const version = h === 0 ? v.first : v.second;
      if (!marks[h]!.length) singles.push({ card: row.n, id: row.id, audience: row.audience, ...version, yes: (h === 0 ? a : b)! });
    }
  }
  return { pairs, singles };
}

/** Counts only, for the command line and Home. */
export function cardCounts(db: DatabaseSync): { cards: number; answered: number; waiting: number } {
  const cards = Number((db.prepare("SELECT count(*) AS n FROM cards").get() as { n: number }).n);
  const waiting = waitingCards(db, new Set()).length;
  return { cards, answered: cards - waiting, waiting };
}
