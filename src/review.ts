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
/**
 * What else may stand in a piece that names nothing ("Pretty advanced.", "That was me, yes."),
 * besides the joining words. Between a name and its value these are still words not understood.
 */
const SAYING = /\b(?:i would say|i'd say|i'd call myself|i guess|that's|it's|i think|i believe|i know|i did|let me think|let's see|for sure|of course|more like|which is|that was|that is|this one|probably|definitely|absolutely|sure|pretty|very|quite|fairly|really|just|only|still|now|so|oh|hmm|yes|yeah|right|around|this|that|me|please|sorry|wait)\b/g;
/** Words that take back what was just said; a value after them replaces it. */
const CORRECTION = /(\b(?:no\b[\s,.;!?-]*(?:wait|sorry)|scratch that|i mean|actually|rather)\b)/;
/** Words after "all" or "the rest" that take something out of it. */
const OUT = /\b(?:except|apart from)\b/;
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

/** Whether a piece, its names taken out, has only value words and joining words left; `saying` allows what may stand beside a value alone. */
function understood(piece: string, asks: Asks, saying = false): boolean {
  let rest = asks === "level" ? levelsOut(piece) : piece.replace(new RegExp(NO, "g"), " ").replace(new RegExp(YES, "g"), " ");
  if (saying) rest = rest.replace(SAYING, " ");
  return !/[\p{L}\p{N}]/u.test(rest.replace(JOINING, " "));
}

/** A name stands at the start of a piece, after a joining word, or after "expert in" and "expert:"; elsewhere a word such as "basic" is the level. */
function namePlace(before: string): boolean {
  const text = before.replace(/["“”'()[\]{}]/g, " ").trim();
  return /(?:^|\b(?:and|or|both|also)|&)$/.test(text) || (/(?::|\bin)$/.test(text) && levelsOut(text) !== text);
}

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

/** Whether a piece says its value before its first name ("expert in Rust"), not after it. */
function valueFirst(piece: string, asks: Asks): boolean {
  const parts = piece.split(MARK);
  return parts.length > 1 && valueOf(parts[0]!, asks) !== null && valueOf(parts[parts.length - 1]!, asks) === null;
}

/** A value said before names ("expert in Rust, React and Docker"): it is for each of them. */
interface List {
  value: Value | "unsure";
  /** The names that already have it, and those that get it when the list ends. */
  head: Group[];
  members: Group[];
  /** The piece that said it, and its place. */
  said: string;
  at: number;
  /** A name before it that took the value as its own; names listed after it put that in doubt. */
  owner?: Group;
  /** The value alone has been dealt with: with no names after it there is nothing to place. */
  quiet?: boolean;
}

/** Reads the answer against the talk's questions: what it settles, what it leaves, and which pieces it could not place. */
function readAnswer(answer: string, groups: readonly Group[]): { got: Map<Group, Value>; unsure: Set<Group>; missed: string[]; restLost: boolean } {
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
  // A piece about something that could not be placed: "the rest" cannot be told then.
  let blocked = false;
  // The pieces that were not understood or not placed, by their place in the answer.
  const missed = new Map<number, string>();
  // The last piece left its names waiting over words it did not understand: a bare value after it is theirs.
  let left = false;
  // The one name of the last piece, left over words that were not understood: a value that comes alone is still its own.
  let held = null as { group: Group; at: number } | null;
  let list: List | null = null;
  // The names that were just given a value, and whether a correction of it has been said.
  let last: Group[] = [];
  let correcting = false;
  /** In doubt: what was named and has no value yet stays waiting, and takes none later. */
  const close = (more: readonly Group[] = []) => {
    for (const group of [...pending, ...more]) give(group, "unsure");
    pending = [];
  };
  /** The value goes to these, and to what waited for one. */
  const settle = (named: readonly Group[], value: Value | "unsure") => {
    last = [...pending, ...named];
    for (const group of last) give(group, value);
    pending = [];
  };
  /** A value for nobody in particular: for "all", or for nobody that can be told. */
  const nobody = (value: Value | "unsure", all: boolean, at: number, said: string) => {
    if (all || groups.length === 1) {
      if (value === "unsure" || (every && every !== value)) everyUnsure = true;
      else every = value;
      last = [];
    } else {
      stray = true;
      missed.set(at, said);
    }
  };
  const endList = (how: "give" | "wait") => {
    if (!list) return;
    const { value, head, members, said, at, quiet } = list;
    list = null;
    if (members.length) {
      for (const group of members) give(group, how === "give" ? value : "unsure");
      last = [...head, ...members];
    } else if (!head.length && !quiet) {
      // No names came: the value stood alone.
      nobody(value, false, at, said);
    }
  };

  // A "?" or "..." came after the last name of a list: "Yes to Blue Lamp, and Shop lead? No."
  let asked = false;
  /** The name asked about waits for its own value; the ones before it have the list's. */
  const askLast = () => {
    const group = asked ? list?.members.pop() : undefined;
    asked = false;
    endList("give");
    if (group) pending.push(group);
  };

  const folded = fold(answer);
  const written = answer.normalize("NFKC");
  /** A piece as the owner wrote it. */
  let from = 0;
  const original = (piece: string): string => {
    const start = folded.indexOf(piece, from);
    if (start < 0) return piece.trim();
    from = start + piece.length;
    return (written.length === folded.length ? written.slice(start, from) : piece).trim();
  };

  // Names written with a full stop at the end, whose dot is not always the end of a sentence.
  const dotEnded = spelled.map((item) => item.name).filter((name) => name.endsWith("."));

  // The answer is cut at words of correction first: whether they correct depends on what came before them.
  const parts = folded.split(new RegExp(CORRECTION, "g"));
  let carried = "";
  let stop = true;
  let at = 0;
  for (let part = 0; part < parts.length; part += 2) {
    const marker = part ? parts[part - 1]! : "";
    if (marker) {
      askLast();
      if (!pending.length && (last.length || every)) correcting = true;
      else if (/^(?:no|scratch)/.test(marker)) carried = marker;
    }
    const text = carried + (carried ? " " : "") + parts[part]!;
    carried = "";
    for (const raw of splitPieces(text, spelled.map((item) => item.name))) {
      // What stands between this piece and the one before.
      const start = folded.indexOf(raw, from);
      if (start >= 0) {
        let gap = folded.slice(from, start);
        // Not the dot of "Inc." before "," or "and", nor that of ".NET" after a space.
        if (/^\.\s*(?:,|&|and\b|or\b)/.test(folded.slice(from)) && dotEnded.some((name) => folded.slice(0, from + 1).endsWith(name))) gap = gap.slice(1);
        if (/[\s:,(\[]\.$/.test(folded.slice(0, start)) && /^[\p{L}\p{N}]/u.test(raw)) gap = gap.slice(0, -1);
        if (/[.;!?\n]/.test(gap)) stop = true;
        if (/\?|\.\s*\./.test(gap)) asked = true;
      }
      if (!/[\p{L}\p{N}]/u.test(raw)) continue;
      at++;
      const said = original(raw);
      const hard = stop;
      stop = false;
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
        piece = piece.replace(namePattern(name), (match, index: number, whole: string) => {
          // "Basic in Rust" is the level too.
          if (word && (!namePlace(whole.slice(0, index)) || /^\s+(?:in|at|with)\b/.test(whole.slice(index + match.length)))) return match;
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
        piece = piece.replace(words, MARK);
        const group = place < 0 ? groups[groups.length - 1] : groups[place];
        if (group && !named.includes(group)) named.push(group);
        // A place the list does not have ("the fifth" of three) cannot be read.
        else if (!group) {
          stray = true;
          missed.set(at, said);
        }
      }
      const value = valueOf(piece, asks);
      const later = LATER.test(piece);
      const nameless = !named.length && !cut.length;
      const clear = understood(piece, asks, nameless);
      const all = EVERY.test(piece);
      // Only a value: no name, known or unknown, and nothing else but fillers. It does not speak for "all".
      const alone = nameless && value !== null && !all && clear;
      let placed = later ? piece.replace(new RegExp(LATER, "g"), " ").replace(/\bfor now\b/, " ") : piece;
      if (nameless) placed = placed.replace(new RegExp(EVERY, "g"), " ");
      if (!understood(placed, asks, nameless)) missed.set(at, said);
      // A full stop ends a list, unless it may be the one of "Alder Inc." with "didn't happen" after it.
      const takesBack = nameless && value === null && (later || NOT.test(piece));
      const dotted = (nameless || levelName) && !all && (takesBack || value !== null || !clear || levelName) && !!list?.members.at(-1)?.names.some((name) => name.endsWith("."));
      if (hard && !dotted) {
        if (asked && nameless && !all && list?.members.length) {
          // "Shop lead? Hmm. No.": the answer is still to come.
          if (value === null && clear && !later && !NOT.test(piece)) {
            stop = true;
            continue;
          }
          askLast();
        } else endList("give");
      }
      asked = false;
      // The words are then about those names, not about something "all" could not know.
      let about = false;
      // "Alder Inc. I have only read about": the words are about the name.
      if (dotted && hard && !takesBack && value === null && !clear) {
        about = true;
        endList("wait");
      }

      if (correcting) {
        if (nameless && value !== null && clear) {
          correcting = false;
          if (last.length) {
            for (const group of last) {
              if (value === "unsure") give(group, value);
              else if (!unsure.has(group)) got.set(group, value);
            }
          } else if (value === "unsure") everyUnsure = true;
          else every = value;
          continue;
        }
        if (!(nameless && value === null && clear && !later)) {
          correcting = false;
          for (const group of last) give(group, "unsure");
          if (!last.length) everyUnsure = true;
          last = [];
        } else continue;
      }

      if (list) {
        if (!nameless && value === null && clear && !later) {
          if (list.owner) give(list.owner, "unsure");
          if (cut.length || several) {
            for (const group of [...cut, ...(several ? named : [])]) give(group, "unsure");
            list.quiet = true;
            if (!several) list.members.push(...named);
          } else if (levelName) {
            // "Expert in Rust, basic": a level word that is a name may be either. What follows waits too.
            endList("wait");
            close(named);
            list = { value: "unsure", head: [], members: [], said, at, quiet: true };
          } else list.members.push(...named.filter((group) => !list!.head.includes(group)));
          continue;
        }
        if (nameless && value === null) {
          if (NOT.test(piece) || later) {
            about = list.members.length > 0;
            endList("wait");
          }
          else if (clear) continue;
          else endList("give");
        } else if (nameless) {
          // Another value after the names of a list: theirs, or the last one's? They wait.
          if (!all && list.members.length) {
            const same = value === list.value;
            endList(same ? "give" : "wait");
            if (!same) missed.set(at, said);
            continue;
          }
          endList("give");
        } else {
          // A name with its value after it: that one wins, and the names between are unclear.
          const after = value !== null && !valueFirst(piece, asks);
          endList(after ? "wait" : "give");
        }
      }

      if (owner) {
        if (alone) {
          give(owner.group, value);
          last = [owner.group];
          missed.delete(owner.at);
          // "Yes, Blue Lamp": the value may as well begin a list.
          list = { value, head: [], members: [], said, at, owner: owner.group, quiet: true };
          continue;
        }
        // Words such as "yeah" before the value change nothing.
        if (nameless && value === null && clear && !later) {
          held = owner;
          continue;
        }
        give(owner.group, "unsure");
      }
      for (const group of cut) give(group, "unsure");
      // What is said beside such a name was about it, or about the names said with it.
      if (cut.length) {
        close(named);
        // "Expert: NET, Rust": the names listed after it were still given the value.
        if (value !== null && valueFirst(piece, asks)) list = { value, head: [], members: [], said, at, quiet: true };
        continue;
      }
      // "Skip Rust", "Rust later", or a spelling that may mean several: what is named, and what waited, takes none.
      if (several || later) {
        const about = named.length + pending.length;
        close(named);
        last = [];
        if (several || !about || !understood(piece.replace(new RegExp(LATER, "g"), " ").replace(/\bfor now\b/, " "), asks)) {
          blocked = true;
          missed.set(at, said);
        }
        // "Yes: NET, Shop lead": the names listed after it were given the value, whatever became of the first.
        if (value !== null && !nameless && valueFirst(piece, asks)) list = { value: later ? "unsure" : value, head: [], members: [], said, at, quiet: true };
        // A value beside it, for nobody named ("the rest basic later"), cannot be placed.
        if (!named.length && value !== null) {
          stray = true;
          missed.set(at, said);
        }
        continue;
      }
      if (named.length) {
        last = [];
        if (value === null) {
          // Other words ("I have only read about") leave it waiting. "Rust, basic" may be a name or a level.
          left = !clear;
          if (!clear && named.length === 1 && !NOT.test(piece)) {
            // Not given up yet: the next piece says.
            close();
            held = { group: named[0]!, at };
          } else if (!clear || (levelName && pending.length)) close(named);
          else pending.push(...named);
          continue;
        }
        const first = valueFirst(piece, asks);
        const plain = understood(piece, asks, true);
        // "Rust. Expert in Zig": the value is Zig's, not that of a name said before it.
        if (!clear || first) close();
        settle(named, value);
        if (first) list = { value: plain ? value : "unsure", head: named, members: [], said, at };
        continue;
      }
      // No name: it may finish the names before it, or speak for all of them.
      if (value === null) {
        if (!clear) {
          // After a name that still waits for its value, the words are about that name.
          // Once "all" is said, only words that take something out of it count.
          if (!about && !pending.length && (every === null || NOT.test(piece) || OUT.test(piece))) blocked = true;
          close();
        }
        continue;
      }
      if (after && !pending.length && !all && understood(piece.replace(/\bwhich\b/, " "), asks)) {
        missed.set(at, said);
        // Names listed after it were said with it, and take nothing later.
        list = { value: "unsure", head: [], members: [], said, at, quiet: true };
        continue;
      }
      // "Rust. I would say expert": words stand between, so the value is not Rust's, nor anybody else's.
      if (!clear && pending.length) {
        close();
        if (!all) {
          blocked = true;
          missed.set(at, said);
          continue;
        }
      }
      // "Expert in" before ".NET", "yes:": the value is about what follows, not what was named before.
      if (pending.length && /(?:\b(?:in|at|with)|:)\s*$/.test(piece)) close();
      if (pending.length) settle([], value);
      else if (!all && last.length && !hard && clear) {
        // Another value right after a name has one, with no word of correction: which is meant?
        if (last.some((group) => got.get(group) !== value)) {
          for (const group of last) give(group, "unsure");
          missed.set(at, said);
        }
      } else if (!all) {
        list = { value: clear ? value : "unsure", head: [], members: [], said, at };
        if (!clear) stray = true;
      } else nobody(value, true, at, said);
    }
    stop ||= /[.;!?\n]\s*$/.test(text);
    asked ||= /(?:\?|\.\s*\.)\s*$/.test(text);
  }
  endList("give");
  if (correcting) {
    for (const group of last) give(group, "unsure");
    if (!last.length) everyUnsure = true;
  }
  // A name said without a value stays waiting, and "all of them" does not cover it.
  close();
  if (held) give(held.group, "unsure");
  // A value said for nobody leaves the rest unclear: it might have meant any of them.
  const restLost = every !== null && !everyUnsure && (stray || blocked);
  if (stray) {
    for (const group of groups) if (!got.has(group)) give(group, "unsure");
  } else if (every && !everyUnsure && !blocked) {
    for (const group of groups) if (!got.has(group) && !unsure.has(group)) got.set(group, every);
  }
  return { got, unsure, missed: [...missed.values()], restLost: restLost || (stray && EVERY.test(folded)) };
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
  const { got, unsure, missed, restLost } = readAnswer(text, groups);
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
  const pieces = missed.map((piece) => `"${piece}"`).join(", ");
  const note = !missed.length ? "" : restLost ? ` "The rest" was not taken, as this was not understood: ${pieces}.` : ` Not understood: ${pieces}.`;
  const said = `${store.length ? `I will store: ${sentences.join("; ")}.${unclear.length ? ` Still waiting: ${unclear.map((item) => item.name).join(", ")}.` : ""}` : "Nothing to store yet; everything keeps waiting."}${note}`;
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
