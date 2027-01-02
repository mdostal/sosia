// Review by talking (story so-05). The waiting list as short talks: about
// eight things at a time, skill levels first, repeats of one fact as one
// question. The owner answers in their own words; the answer is read back as
// what will be stored, and only the owner's yes to that read-back stores it,
// through record.ts in one transaction. What the answer did not make clear
// keeps waiting. Silence is never an answer: nothing here writes on its own.
//
// The reading is plain words, not a model: a level word next to a name, or
// "all of them". Whatever it cannot read for sure stays waiting, and the
// read-back shows the owner exactly what it understood.
import { factChoices, factIdentities, SCOPED } from "./suggestion-identity.ts";
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { careerNodeKey } from "./graph/index.ts";
import { getMeta, openTwin } from "./home.ts";
import { waitingSaid } from "./owner.ts";
import { changeKey, decide, levelAfterTest, levelOnFile, MirrorError, yesWill, type Change, type Decision } from "./record.ts";
import type { Level } from "./twin.ts";

/** About eight things at a time. */
export const TALK_SIZE = 8;
/** The longest answer read. */
export const ANSWER_MAX = 4000;

export type Asks = "level" | "yes";

/** One question: every waiting suggestion about one fact. */
export interface Group {
  kind: Change["kind"];
  /** The key of the fact it is about. */
  key: string | null;
  /** The name as it was first suggested. */
  name: string;
  asks: Asks;
  /** The suggestions it settles, oldest first. */
  ids: number[];
  /** The levels the sources suggested, if any. */
  suggested: Level[];
  /** Where it came from, at most three. */
  passages: Array<{ source: string; passage: string }>;
  /** Every spelling of the name in its suggestions. */
  names: string[];
  changes: Array<{ id: number; change: Change }>;
}

export interface Talk {
  asks: Asks;
  question: string;
  items: Array<Pick<Group, "kind" | "name" | "ids" | "suggested" | "passages">>;
  /** Which talk this is (0 is the first), and how many there are. */
  skip: number;
  talks: number;
  /** Questions waiting in all talks. */
  left: number;
}

export interface Stored {
  kind: string;
  name: string;
  ids: number[];
  /** The level the skill has afterwards. */
  level?: Level;
  /** The level the owner said, when a higher one on file stays. */
  told?: Level;
  answer?: "yes" | "no";
}
export interface Unclear {
  kind: string;
  name: string;
  ids: number[];
  reason: string;
}
export interface ReadBack {
  answer: string;
  /** What will be stored once the owner says yes. */
  store: Stored[];
  /** What stays waiting. */
  unclear: Unclear[];
  /** The read-back in one sentence. */
  said: string;
  /** Names this read-back; only the same one is stored. */
  token: string;
}

export class ChangedError extends Error {
  constructor() {
    super("The read-back changed since it was shown (another answer, or new suggestions); nothing was stored. Read it back again.");
  }
}

const LEVEL_ORDER: readonly Level[] = ["entry", "intermediate", "advanced", "expert"];

/**
 * The waiting suggestions as questions, in the order they are asked: levels
 * first, then the rest; a fact that came up in more places first. A dispute
 * (a source that denies) and a held recording's suggestion are left to the
 * waiting screen, where the passages are side by side.
 */
export function waitingGroups(db: DatabaseSync): Group[] {
  const facts = factIdentities(db), waiting = waitingSaid(db);
  // A denial cannot name an employer or a start, so every fact with that name is left to the waiting screen.
  const disputed = new Set<string>();
  const nameOf = (c: Change): string => JSON.stringify([c.kind, careerNodeKey(c.kind, c.name)]);
  for (const { change } of waiting) if (change.do === "evidence" && change.stance === "denies") disputed.add(nameOf(change));
  /** The key of the fact it is about, or undefined when the owner has to choose: asked once for all that name the same thing. */
  const about = new Map<string, string | null | undefined>();
  const aboutOf = (c: Change): string | null | undefined => {
    // Everything a suggestion is matched to a fact by (suggestionIdentity), for all but certificates.
    const said = c.do === "fact" ? c : null, print = JSON.stringify([!!said, c.kind, c.name, said && SCOPED.has(c.kind) ? said.employer : null, said && c.kind === "role" ? said.from : null]);
    if (!about.has(print)) about.set(print, factChoices(c, facts).length ? undefined : changeKey(c, db, facts));
    return about.get(print);
  };
  const groups = new Map<string, Group>();
  for (const { id, change: c, from } of waiting) {
    // The owner's own words on a facet have no level to say: they get their yes beside the answer, or on Waiting.
    // Ties are never asked as a skill level (rt-52); held edges stay out via waitingSaid and factIdentities.
    // Certificates need their giver, number and dates shown individually in Waiting.
    if (c.do === "facet" || c.do === "tie" || c.kind === "certification") continue;
    const factKey = aboutOf(c);
    if (factKey === undefined) continue;
    const asks: Asks = c.kind === "skill" || c.do === "level" || c.do === "test" ? "level" : "yes";
    const key = JSON.stringify([c.kind, factKey, asks]);
    let group = groups.get(key);
    if (!group) {
      const display = c.do === "fact" && c.employer && ["project", "outcome", "role"].includes(c.kind) ? `${c.name} (${c.employer}${c.kind === "role" && c.from ? `, ${c.from}` : ""})` : c.kind === "role" && c.do === "fact" && c.from ? `${c.name} (${c.from})` : c.name;
      group = { kind: c.kind, key: factKey, name: display, asks, ids: [], suggested: [], passages: [], names: [], changes: [] };
      groups.set(key, group);
    }
    group.ids.push(id);
    group.changes.push({ id, change: c });
    if ((c.do === "level" || c.do === "test") && !group.suggested.includes(c.level)) group.suggested.push(c.level);
    for (const name of [group.name, c.name]) if (!group.names.includes(name)) group.names.push(name);
    if (group.passages.length < 3) group.passages.push({ source: from.source, passage: from.passage });
  }
  return [...groups]
    .map(([, group]) => group)
    .filter((group) => !disputed.size || ![...new Set(group.changes.map(({ change }) => change.name))].some((name) => disputed.has(nameOf({ kind: group.kind, name } as Change))))
    .sort((a, b) => (a.asks === b.asks ? 0 : a.asks === "level" ? -1 : 1) || b.ids.length - a.ids.length || a.ids[0]! - b.ids[0]!);
}

function talks(groups: readonly Group[]): Group[][] {
  const out: Group[][] = [];
  for (const asks of ["level", "yes"] as const) {
    const these = groups.filter((group) => group.asks === asks);
    for (let i = 0; i < these.length; i += TALK_SIZE) out.push(these.slice(i, i + TALK_SIZE));
  }
  return out;
}

const QUESTION: Record<Asks, string> = {
  level: 'How good are you at each of these? Say it in your own words, such as "all intermediate" or "the first expert, the rest basic":',
  yes: 'Are these yours? Say yes or no for each, or "yes to all":',
};

/** The talk at `skip` (0 is the first), or null when nothing waits there. Reads only. */
export function nextTalk(db: DatabaseSync, opts: { skip?: number } = {}): Talk | null {
  const groups = waitingGroups(db);
  const all = talks(groups);
  const skip = Math.max(0, Math.trunc(opts.skip ?? 0));
  const these = all[skip];
  if (!these) return null;
  const asks = these[0]!.asks;
  return {
    asks,
    question: `${QUESTION[asks]} ${these.map((group) => group.name).join(", ")}.`,
    items: these.map(({ kind, name, ids, suggested, passages }) => ({ kind, name, ids, suggested, passages })),
    skip,
    talks: all.length,
    left: groups.length,
  };
}

// ---- reading an answer ----

const LEVEL_WORDS: ReadonlyArray<[Level, RegExp]> = [
  ["expert", /\b(?:expert|master(?:y|ed)?|inside out|world class)\b/g],
  ["advanced", /\b(?:advanced|proficient|strong|very good|senior|fluent)\b/g],
  ["intermediate", /\b(?:intermediate|working|decent|comfortable|competent|okay|ok|fair|moderate|solid|mid[- ]?level|average)\b/g],
  ["entry", /\b(?:entry|beginner|basics?|novice|a little|a bit|junior|learning|starter)\b/g],
];
const YES = /\b(?:yes|yep|yeah|right|correct|true|that'?s me|mine)\b/;
const NO = /\b(?:no|nope|wrong|never|not (?:mine|me|true|right)|someone else|somebody else)\b/;
/** Words that make a piece unsure; it stays waiting. */
const UNSURE = /\b(?:maybe|perhaps|probably|unsure|not sure|no idea|guess|don'?t know|do not know|can'?t say|depends)\b/;
/** Words that turn a level around ("not expert"). */
const NOT = /\b(?:not|never|no|hardly|barely)\b|n't\b/;
/** Words that put a name off; it stays waiting. */
const LATER = /\b(?:skip(?:s|ped|ping)?|later|not now)\b/;
/** The only words that may stand between a name and a value said after it; commas, colons and dashes may too. */
const JOINING = /\b(?:and|or|both|also|too|as well|i'm|i|am|is|are|at|in|with|to|of|a|an|the|my|it|that's|it's|them|these|those|all|each|every|everything|level|thanks|thank you|honestly|well|um)\b|'m\b/g;
/** What may stand with a value that says nothing else ("I would say expert"), besides the joining words. */
const SAYING = /\b(?:i would say|i'd say|i guess|probably|which is|so|definitely)\b/g;
const EVERY = /\b(?:all|every|each|them|these|those|both|everything|the rest|the others|others|rest)\b/;
// A contrast word stays in the piece it starts: it is a word between what came before and what follows.
const PIECES = /[.;,!?\n]+|(?=\b(?:but|while|whereas|except|apart from)\b)/;
/** Places in the question's list ("the first", "the 2nd", "the last"), in the order the question named them. */
const PLACES: ReadonlyArray<[number, RegExp]> = [
  [0, /\b(?:first|1st)\b(?: one)?/g],
  [1, /\b(?:second|2nd)\b(?: one)?/g],
  [2, /\b(?:third|3rd)\b(?: one)?/g],
  [3, /\b(?:fourth|4th)\b(?: one)?/g],
  [4, /\b(?:fifth|5th)\b(?: one)?/g],
  [5, /\b(?:sixth|6th)\b(?: one)?/g],
  [6, /\b(?:seventh|7th)\b(?: one)?/g],
  [7, /\b(?:eighth|8th)\b(?: one)?/g],
  [-1, /\b(?:last)\b(?: one)?/g],
];

type Value = Level | "yes" | "no";

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const fold = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'");
/** Stands where a name was, so what follows it is not at the start of the piece. */
const MARK = " \u0001 ";
const namePattern = (name: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}+#])`, "gu");

/**
 * The answer in pieces, split at punctuation and contrast words. A full stop
 * strictly inside a known name ("Node.js") does not split. One at the start or
 * end of a name does, as any other: ".NET" after "(Rust entry)" may just as
 * well end that sentence.
 */
function splitPieces(text: string, names: readonly string[]): string[] {
  const inside = new Set<number>();
  for (const name of names) {
    const from = /^\.*/.exec(name)![0].length, to = name.length - /\.*$/.exec(name)![0].length;
    for (const { index } of text.matchAll(namePattern(name))) for (let i = index + from; i < index + to; i++) if (text[i] === ".") inside.add(i);
  }
  const HIDDEN = "\u0000";
  const hidden = text.replace(/\./g, (dot, at: number) => (inside.has(at) ? HIDDEN : dot));
  return hidden.split(PIECES).map((piece) => piece.replaceAll(HIDDEN, "."));
}

/** The value one piece of the answer gives, "unsure" when it gives more than one or turns it around, null when it gives none. */
function valueOf(piece: string, asks: Asks): Value | "unsure" | null {
  if (UNSURE.test(piece)) return "unsure";
  if (asks === "yes") {
    const yes = YES.test(piece.replace(/\bnot (?:mine|me|true|right)\b/g, " "));
    const no = NO.test(piece);
    return yes && no ? "unsure" : yes ? "yes" : no ? "no" : null;
  }
  const found = new Set<Level>();
  for (const [level, words] of LEVEL_WORDS) if (piece.match(words)) found.add(level);
  if (!found.size) return null;
  if (found.size > 1 || NOT.test(piece)) return "unsure";
  return [...found][0]!;
}

const levelsOut = (text: string): string => LEVEL_WORDS.reduce((rest, [, words]) => rest.replace(words, " "), text);

/** Whether a piece, its names taken out, has only value words and joining words left. */
function understood(piece: string, asks: Asks): boolean {
  const rest = asks === "level" ? levelsOut(piece) : piece.replace(new RegExp(NO, "g"), " ").replace(new RegExp(YES, "g"), " ");
  return !/[\p{L}\p{N}]/u.test(rest.replace(JOINING, " "));
}

/** A name stands at the start of a piece or after a joining word; elsewhere a word such as "basic" is the level. */
const namePlace = (before: string): boolean => /(?:^|\b(?:and|or|both|also)|&)$/.test(before.replace(/["“”'()[\]{}]/g, " ").trim());

const bare = (name: string): string => name.replace(/^\.+|\.+$/g, "");

/**
 * Every way the talk's names may be written, longest first, each with what it may mean. A name
 * is also known without its first and last full stop, which the split takes off. More than one
 * question for a spelling ("Kiln rebuild" at two employers, ".NET" and "NET") does not say which is meant.
 * A name cut at a leading full stop ("net") only makes its item wait: "not a .NET expert" splits before it.
 */
function spellings(groups: readonly Group[]): Array<{ name: string; means: Group[]; waits: boolean }> {
  const holders = new Map<string, { full: Set<Group>; cut: Set<Group> }>();
  const cutAtStart = new Set<string>();
  const hold = (name: string, as: "full" | "cut", group: Group) => {
    if (!name) return;
    if (!holders.has(name)) holders.set(name, { full: new Set(), cut: new Set() });
    holders.get(name)![as].add(group);
  };
  for (const group of groups) {
    for (const name of group.names.map((one) => fold(one).trim())) {
      hold(name, "full", group);
      if (bare(name) !== name) hold(bare(name), "cut", group);
      if (name.startsWith(".")) cutAtStart.add(bare(name));
    }
  }
  return [...holders]
    .map(([name, { full, cut }]) => {
      // The one question that is shown by this name has it before those that only also go by it.
      const shown = [...full].filter((group) => fold(group.name).trim() === name);
      return { name, means: !cut.size && shown.length === 1 ? shown : [...new Set([...full, ...cut])], waits: !full.size && cutAtStart.has(name) };
    })
    .sort((a, b) => b.name.length - a.name.length);
}

/** Reads the answer against the talk's questions: what it settles and what it leaves. */
function readAnswer(answer: string, groups: readonly Group[]): { got: Map<Group, Value>; unsure: Set<Group>; lost: string[] } {
  const asks = groups[0]?.asks ?? "level";
  // Longest names first, each masked once found, so "Java" is not found inside "Java EE".
  const spelled = spellings(groups);
  const got = new Map<Group, Value>();
  const unsure = new Set<Group>();
  const give = (group: Group, value: Value | "unsure") => {
    if (unsure.has(group)) return;
    const had = got.get(group);
    if (value === "unsure" || (had && had !== value)) {
      got.delete(group);
      unsure.add(group);
    } else got.set(group, value);
  };
  let pending: Group[] = [];
  let every: Value | null = null;
  let everyUnsure = false;
  // A value said for nobody it could place: "the rest" cannot be read without knowing who it meant.
  let stray = false;
  // Pieces about something that could not be placed: "the rest" cannot be told then.
  const lost: string[] = [];
  // The last piece left its names waiting over words it did not understand: a bare value after it is theirs.
  let left = false;
  /** In doubt: what was named and has no value yet stays waiting, and takes none later. */
  const close = (more: readonly Group[] = []) => {
    for (const group of [...pending, ...more]) give(group, "unsure");
    pending = [];
  };
  // The one name of the last piece, left over words that were not understood: a value that comes alone is still its own.
  let held: Group | null = null;
  for (const raw of splitPieces(fold(answer), spelled.map((item) => item.name))) {
    if (!/[\p{L}\p{N}]/u.test(raw)) continue;
    const owner = held;
    held = null;
    const after = left;
    left = false;
    let piece = ` ${raw} `;
    const named: Group[] = [];
    const cut: Group[] = [];
    let several = false, levelName = false;
    for (const { name, means, waits } of spelled) {
      // A name that is also a level word ("BASIC"): the name only where a name stands.
      const word = asks === "level" && !/[\p{L}\p{N}]/u.test(levelsOut(name));
      let found = false;
      piece = piece.replace(namePattern(name), (match, at: number, whole: string) => {
        if (word && !namePlace(whole.slice(0, at))) return match;
        found = true;
        return MARK;
      });
      if (!found) continue;
      several ||= means.length > 1;
      levelName ||= word;
      for (const group of means) {
        const into = waits && means.length === 1 ? cut : named;
        if (!into.includes(group)) into.push(group);
      }
    }
    // "The first", "the last": the skill at that place in the question's list.
    for (const [place, words] of PLACES) {
      if (!piece.match(words)) continue;
      piece = piece.replace(words, " ");
      const group = place < 0 ? groups[groups.length - 1] : groups[place];
      if (group && !named.includes(group)) named.push(group);
      // A place the list does not have ("the fifth" of three) cannot be read.
      else if (!group) stray = true;
    }
    const value = valueOf(piece, asks);
    // Only a value: no name, known or unknown, and nothing else but fillers. It does not speak for "all".
    const alone = value !== null && !named.length && !cut.length && !EVERY.test(piece) && understood(piece.replace(SAYING, " "), asks);
    if (owner) {
      give(owner, alone ? value : "unsure");
      if (alone) continue;
    }
    for (const group of cut) give(group, "unsure");
    // What is said beside such a name was about it.
    if (cut.length && !named.length) {
      close();
      continue;
    }
    const clear = understood(alone ? piece.replace(SAYING, " ") : piece, asks);
    // "Skip Rust", "Rust later", or a spelling that may mean several: what is named, and what waited, takes none.
    if (several || LATER.test(piece)) {
      const about = named.length + pending.length;
      close(named);
      if (several || !about || !understood(piece.replace(new RegExp(LATER, "g"), " ").replace(/\bfor now\b/, " "), asks)) lost.push(raw.trim());
      // A value beside it, for nobody named ("the rest basic later"), cannot be placed.
      if (!named.length && value !== null) stray = true;
      continue;
    }
    if (named.length) {
      if (value === null) {
        // Other words ("I have only read about") leave it waiting. "Rust, basic" may be a name or a level.
        left = !clear;
        if (!clear && named.length === 1 && !NOT.test(piece)) {
          // Not given up yet: the next piece says.
          close();
          held = named[0]!;
        } else if (!clear || (levelName && pending.length)) close(named);
        else pending.push(...named);
        continue;
      }
      if (!clear) close();
      for (const group of [...pending, ...named]) give(group, value);
      pending = [];
      continue;
    }
    // No name: it may finish the names before it, or speak for all of them.
    if (value === null) {
      if (!clear) {
        // After a name that still waits for its value, the words are about that name.
        if (!pending.length) lost.push(raw.trim());
        close();
      }
      continue;
    }
    if (after && !pending.length && !EVERY.test(piece) && understood(piece.replace(/\bwhich\b/, " "), asks)) continue;
    // "Rust. I would say expert": words stand between, so the value is not Rust's, nor anybody else's.
    if (!clear && pending.length) {
      close();
      if (!EVERY.test(piece)) continue;
    }
    if (pending.length) {
      for (const group of pending) give(group, value);
      pending = [];
    } else if (EVERY.test(piece) || groups.length === 1) {
      if (value === "unsure" || (every && every !== value)) everyUnsure = true;
      else every = value;
    } else stray = true;
  }
  // A name said without a value stays waiting, and "all of them" does not cover it.
  close();
  if (held) give(held, "unsure");
  // A value said for nobody leaves the rest unclear: it might have meant any of them.
  if (stray) {
    for (const group of groups) if (!got.has(group)) give(group, "unsure");
  } else if (every && !everyUnsure && !lost.length) {
    for (const group of groups) if (!got.has(group) && !unsure.has(group)) got.set(group, every);
  }
  return { got, unsure, lost: every || stray ? lost : [] };
}

/** The levels of a group's waiting tests. */
const passed = (group: Group): Level[] => group.changes.flatMap(({ change }) => (change.do === "test" ? [change.level] : []));

/**
 * The level the owner's answer leaves a skill at. Saying the level of a waiting test is a yes to
 * that test, which never lowers. Any other level, or one a source suggests as a level, is the owner's own word.
 */
function levelAfter(group: Group, onFile: Level | null, said: Level): Level {
  const toTest = passed(group).includes(said) && !group.changes.some(({ change }) => change.do === "level");
  return toTest ? levelAfterTest(onFile, said) : said;
}

function sentence(item: Stored, group: Group, onFile: Level | null): string {
  if (!item.level) return `${item.name}: ${item.answer}`;
  const tests = passed(group);
  return tests.length || (onFile && onFile !== item.level) ? `${item.name}: ${yesWill(onFile, item.level, tests)}` : `${item.name} at ${item.level} level`;
}

/** What the answer would store and what stays waiting, for the talk at `skip`. Reads only. */
export function readBack(db: DatabaseSync, answer: string, opts: { skip?: number } = {}): ReadBack {
  const text = answer.trim().slice(0, ANSWER_MAX);
  const groups = talks(waitingGroups(db))[Math.max(0, Math.trunc(opts.skip ?? 0))] ?? [];
  const { got, unsure, lost } = readAnswer(text, groups);
  const store: Stored[] = [];
  const unclear: Unclear[] = [];
  const sentences: string[] = [];
  for (const group of groups) {
    const value = got.get(group);
    const base = { kind: group.kind, name: group.name, ids: group.ids };
    if (!value) {
      unclear.push({ ...base, reason: unsure.has(group) ? "The answer was not clear about it." : "The answer did not say." });
      continue;
    }
    const onFile = levelOnFile(db, group.kind, group.key);
    let item: Stored;
    if (value === "yes" || value === "no") item = { ...base, answer: value };
    else {
      const level = levelAfter(group, onFile, value);
      item = { ...base, level, ...(level === value ? {} : { told: value }) };
    }
    store.push(item);
    sentences.push(sentence(item, group, onFile));
  }
  const missed = lost.length ? ` "The rest" was not taken, as this was not understood: ${lost.map((piece) => `"${piece}"`).join(", ")}.` : "";
  const said = `${store.length ? `I will store: ${sentences.join("; ")}.${unclear.length ? ` Still waiting: ${unclear.map((item) => item.name).join(", ")}.` : ""}` : "Nothing to store yet; everything keeps waiting."}${missed}`;
  const token = createHash("sha256").update(JSON.stringify([text, said, store, unclear.map((item) => item.ids)])).digest("hex");
  return { answer: text, store, unclear, said, token };
}

/** The decisions a stored item makes: every suggestion of its group. A test stays a test; each yes leaves the level the read-back said. */
function decisions(group: Group, item: Stored): { yes: Decision[]; no: number[] } {
  if (item.answer === "no") return { yes: [], no: group.ids };
  if (!item.level) return { yes: group.ids.map((id) => ({ id })), no: [] };
  const level = item.level;
  // With no level suggested, the owner's level goes on one suggestion of the group: a fact if there is one.
  const carrier = group.changes.some(({ change }) => change.do === "level" || change.do === "test") ? null : (group.changes.find(({ change }) => change.do === "fact") ?? group.changes[0]!).id;
  const yes = group.changes.map(({ id, change }): Decision & { first: boolean } => {
    if (change.do === "test") return { id, leaves: { level, said: !item.told }, first: false };
    if (change.do === "level") {
      if (change.level === level) return { id, first: false };
      return { id, change: { do: "level", kind: change.kind, name: change.name, level }, first: false };
    }
    if (id === carrier) return { id, change: { do: "level", kind: change.kind, name: change.name, level }, first: false };
    return { id, first: true };
  });
  // Facts and evidence first, so the level is the last thing written.
  return { yes: [...yes.filter((d) => d.first), ...yes.filter((d) => !d.first)].map(({ first: _first, ...decision }) => decision), no: [] };
}

/**
 * The owner's yes to a read-back: stores exactly what it said, in one
 * transaction, with the answer as the owner's evidence. Anything else (another
 * answer, new suggestions since) is a ChangedError and nothing is stored.
 */
export function storeAnswer(home: string, answer: string, token: string, opts: { skip?: number; now?: string } = {}): { yes: Array<{ id: number; link: string }>; no: number[]; unclear: Unclear[] } {
  const db = openTwin(home);
  let shown: ReadBack;
  let groups: Group[];
  const still = (now: ReadBack): void => {
    if (now.token !== token) throw new ChangedError();
  };
  try {
    if (getMeta(db, "mode") !== "own") throw new MirrorError();
    shown = readBack(db, answer, opts);
    groups = talks(waitingGroups(db))[Math.max(0, Math.trunc(opts.skip ?? 0))] ?? [];
  } finally {
    db.close();
  }
  still(shown);
  if (!shown.store.length) return { yes: [], no: [], unclear: shown.unclear };
  const yes: Decision[] = [];
  const no: number[] = [];
  for (const item of shown.store) {
    const group = groups.find((g) => g.ids[0] === item.ids[0])!;
    const made = decisions(group, item);
    yes.push(...made.yes);
    no.push(...made.no);
  }
  const done = decide(home, { yes, no, said: shown.answer, check: (db) => still(readBack(db, answer, opts)), ...(opts.now ? { now: opts.now } : {}) });
  return { ...done, unclear: shown.unclear };
}

export { LEVEL_ORDER };
