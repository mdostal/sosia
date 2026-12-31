// Career cards (rt-25): what waits about the owner's jobs, one card per employer. A model that reads
// a few hundred old resumes offers thousands of suggestions about some ten employers. Here they are
// grouped by employer, then into lines, and each line says how many different sources name it.
// Reading writes nothing; every answer goes through src/record.ts. See docs/ARCHITECTURE.md.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { careerNodeKey } from "./graph/index.ts";
import { datesOf, readWrittenDate } from "./graph/dates.ts";
import { checkedDate } from "./graph/life.ts";
import { LINKEDIN_TEXT } from "./hardly-shown.ts";
import { originOf } from "./held.ts";
import { documentCopyOf, documentSourceIdentity } from "./material/text-identity.ts";
import { sourceNameOf } from "./owner.ts";
import { sourceHeld } from "./recording-hold.ts";
import { acceptLineIn, type Change, DecisionError, DOCUMENT, KeptChangeSchema, refuseLineIn, sourcesOf, type SuggestionRow, write } from "./record.ts";
import { datesApart, employerOf, type FactIdentities, factIdentities, factMatches, type FactRow, firstDay, lastDay, normalizedDates, startsMeet } from "./suggestion-identity.ts";

const KINDS = ["employer", "role", "project", "outcome"] as const;
export type LineKind = (typeof KINDS)[number];
type FactChange = Extract<Change, { do: "fact" }>;

/** A date somebody gives, and how many distinct sources give it. */
export interface DateCount { at: string; sources: number }
/** One place a line was read: a link that opens it, the document's name, and the words. */
export interface Place { link: string; name: string | null; passage: string; against?: true }
export interface CareerLine {
  /** Names the line as it was shown. It changes when anything about the line does, so an answer to an older showing is refused. */
  key: string;
  kind: LineKind;
  name: string;
  /** The waiting suggestions of the line. */
  ids: number[];
  /** The fact on file the line is about; `confirmed` when the owner already said yes to it. */
  fact: { id: number; link: string; name: string; confirmed: boolean; from: string | null; to: string | null } | null;
  sources: number;
  ticked: boolean;
  /** Something says it is not so. */
  against: boolean;
  /** Its dates fit more than one stay with this title, or none of them: the owner has to say when it was. */
  unplaced: boolean;
  from: DateCount[];
  to: DateCount[];
  places: Place[];
}
export interface CareerCard { employer: string; spellings: string[]; /** Employer name keys for all spellings of this card; send back in `seen` to page past it. */ seen: string[]; sources: number; lines: CareerLine[] }
export interface CareerCards { cards: CareerCard[]; /** True when more unseen cards remain. */ more: boolean }

interface Dates { from: string | null; to: string | null }
/** One source saying one thing. */
interface Said extends Dates { source: string; identity: string; passage: string; link: string }
interface Item extends Dates { id: number; change: Change; employer: string; name: string; print: string; said: Array<Said & { name: string; employer: string | null }> }
interface Filed extends Dates { row: FactRow; confirmed: boolean; employer: string | null; said: Said[]; denied: Said[] }
interface Slot extends Dates { kind: LineKind; fact: Filed | null; items: Item[]; unplaced: boolean }
interface Line extends Slot { key: string; name: string; sources: Set<string>; denied: Said[]; employer: string }
interface Group { key: string; employer: string; spellings: string[]; seen: string[]; sources: Set<string>; lines: Line[] }

const hasTable = (db: DatabaseSync, table: string): boolean => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);

/** Active automatically-accepted node IDs (rt-27). Facts taken in automatically do not re-appear as waiting lines. */
function activeAutoNodeIds(db: DatabaseSync): Set<number> {
  if (!hasTable(db, "auto_accepts")) return new Set();
  return new Set((db.prepare("SELECT node_id FROM auto_accepts WHERE state = 'active'").all() as Array<{ node_id: number }>).map((r) => Number(r.node_id)));
}

/**
 * Counts distinct sources from their identities. Kept in one function so a later story
 * can refine resume-version similarity without touching callers.
 */
export function distinctSources(identities: Iterable<string>): number {
  return new Set(identities).size;
}
const isLineKind = (kind: string): kind is LineKind => (KINDS as readonly string[]).includes(kind);
const memo = <K, V>(make: (key: K) => V): ((key: K) => V) => {
  const known = new Map<K, V>();
  return (key) => {
    if (!known.has(key)) known.set(key, make(key));
    return known.get(key)!;
  };
};
/** What is said most often, and of those the first in the alphabet. */
const commonest = (words: Iterable<string>): string => {
  const counts = new Map<string, number>();
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
};
/** Dates the wrong way round say nothing about which stay is meant. */
const ordered = ({ from, to }: Dates): boolean => !from || !to || firstDay(from) <= lastDay(to);

/**
 * Looks up sources and suggestions. What it read stays good between the lines of one answer: a
 * document's words never change, and a suggestion is known by all it holds. Whether a recording is
 * held can change between two lines, so that is never kept here: groupLines asks it every time.
 */
function reader() {
  const identities = new Map<string, string>(), items = new Map<number, Item>();

  /** What tells one source from another: contents, not files (rt-25, rule 3). */
  function identityOf(db: DatabaseSync, source: string): string {
    const plain = source.split("#")[0]!;
    let identity = identities.get(plain);
    if (identity === undefined) identities.set(plain, identity = contentOf(db, plain));
    return identity;
  }
  function contentOf(db: DatabaseSync, source: string): string {
    if (source === "linkedin" || source.startsWith("linkedin:")) return "linkedin";
    const document = DOCUMENT.exec(source);
    if (!document) {
      const origin = originOf(db, { source, sourceKind: "document" });
      return origin.from === "recording" ? (origin as { link: string }).link : source;
    }
    type Doc = { hash: string; text: string };
    let row = db.prepare("SELECT hash, text FROM documents WHERE id = ?").get(Number(document[1])) as Doc | undefined;
    if (!row) return source;
    for (const seen = new Set<string>(); !seen.has(row.hash);) {
      seen.add(row.hash);
      const original = documentCopyOf(db, row.hash);
      if (!original) break;
      const file = db.prepare("SELECT hash, text FROM documents WHERE hash = ?").get(original) as Doc | undefined;
      if (!file) return `document:${original}`;
      row = file;
    }
    return LINKEDIN_TEXT.test(row.text) ? "linkedin" : documentSourceIdentity(db, row.hash, row.text) ?? `document:${row.hash}`;
  }

  /** A waiting suggestion as a card reads it, with what held recordings say still in it. */
  function itemOf(db: DatabaseSync, row: SuggestionRow, change: Change, employer: string): Item {
    const print = `${row.what}\n${row.sources ?? ""}`;
    const known = items.get(row.id);
    if (known?.print === print) return known;
    const dates = (said: Change): Dates => { const read = normalizedDates(said); return read.do === "fact" ? { from: read.from ?? null, to: read.to ?? null } : { from: null, to: null }; };
    const said = sourcesOf(row).map((source) => {
      const own = source.change ?? change;
      return { source: source.source, identity: identityOf(db, source.source), passage: source.passage, link: /^(?:sosia:|https?:)/.test(source.source) ? source.source : `sosia:suggestion/${row.id}`, name: own.name, employer: own.do === "fact" && own.kind !== "employer" ? own.employer ?? null : null, ...dates(own) };
    });
    const item: Item = { id: row.id, change, employer, name: change.name, print, said, ...dates(change) };
    items.set(row.id, item);
    return item;
  }
  return { identityOf, itemOf };
}
type Reader = ReturnType<typeof reader>;

/** Everything that waits, as employers and their lines. */
function groupLines(db: DatabaseSync, read: Reader, facts: FactIdentities = factIdentities(db)): Group[] {
  const isHeld = memo((source: string) => sourceHeld(db, source) !== null);
  const itemOf = (row: SuggestionRow, change: Change, employer: string): Item => { const item = read.itemOf(db, row, change, employer); return { ...item, said: item.said.filter((one) => !isHeld(one.source)) }; };
  const groupOf = memo((name: string) => { const key = careerNodeKey("employer", name); return facts.employerKeys.get(key) ?? key; });
  /** One employer is one line, however it is spelled; any other line has its own name. */
  const nameKey = (kind: LineKind, name: string, group: string): string => (kind === "employer" ? group : careerNodeKey(kind, name));

  // What waits. A suggestion from a held recording is left out, words and count, as on Waiting.
  const items = new Map<string, Map<string, Item[]>>(), denials = new Map<string, Said[]>();
  const claims = new Map<string, Set<string>>();
  for (const row of db.prepare("SELECT * FROM suggestions WHERE state = 'waiting' ORDER BY id").all() as unknown as SuggestionRow[]) {
    const change = KeptChangeSchema.parse(JSON.parse(row.what));
    if (!isLineKind(change.kind)) continue;
    if (change.do === "evidence" && change.stance === "denies") {
      const key = `${change.kind}|${nameKey(change.kind, change.name, groupOf(change.name))}`;
      denials.set(key, [...(denials.get(key) ?? []), ...itemOf(row, change, change.name).said]);
      continue;
    }
    const employer = change.kind === "employer" ? change.name : change.do === "fact" ? change.employer : undefined;
    if (!employer || (change.do !== "fact" && change.do !== "evidence")) continue;
    const item = itemOf(row, change, employer);
    if (!item.said.length) continue;
    const group = groupOf(employer), line = `${change.kind}|${nameKey(change.kind, change.name, group)}`;
    const lines = items.get(group) ?? new Map<string, Item[]>();
    items.set(group, lines.set(line, [...(lines.get(line) ?? []), item]));
    claims.set(line, (claims.get(line) ?? new Set()).add(group));
  }

  // What is on file: every fact that waits for a yes, and the ones a suggestion could be about.
  const filed = filedFacts(db, facts, read);
  const autoNodes = activeAutoNodeIds(db);
  const onFile = new Map<string, Map<string, Filed[]>>();
  const put = (group: string, line: string, fact: Filed): void => {
    const lines = onFile.get(group) ?? new Map<string, Filed[]>();
    onFile.set(group, lines.set(line, [...(lines.get(line) ?? []), fact]));
  };
  for (const { row } of facts.entries.filter((entry, at, all) => all.findIndex((other) => other.row.id === entry.row.id) === at)) {
    if (row.invalidated_at || !isLineKind(row.kind)) continue;
    const identity = facts.byId.get(row.id)![0]!.identity;
    const group = row.kind === "employer" ? `node:${row.id}` : identity.employer;
    if (group) {
      const line = `${row.kind}|${nameKey(row.kind, row.name, group)}`;
      if ((row.confirmation_state !== "owner_confirmed" && !autoNodes.has(row.id)) || items.get(group)?.has(line)) put(group, line, filed(row));
      continue;
    }
    // No employer on file: it is this line only when one employer claims it and its details say so for certain.
    const line = `${row.kind}|${identity.key}`, claimed = claims.get(line);
    if (claimed?.size !== 1) continue;
    const [only] = claimed as Set<string> & Iterable<string>;
    if (items.get(only!)!.get(line)!.some((item) => factMatches(item.change, facts).sure.some((sure) => sure.id === row.id))) put(only!, line, filed(row));
  }

  const groups: Group[] = [];
  for (const key of new Set([...items.keys(), ...onFile.keys()])) {
    const said = items.get(key) ?? new Map<string, Item[]>(), known = onFile.get(key) ?? new Map<string, Filed[]>();
    const node = key.startsWith("node:") ? facts.byId.get(Number(key.slice(5)))?.[0]?.row : undefined;
    const spelled = [...said.values()].flat().flatMap((item) => item.said.map((one) => (item.change.kind === "employer" ? one.name : one.employer ?? item.employer)));
    const storedAs = [...known.values()].flat().map((fact) => fact.employer).filter((name) => name !== null);
    const employer = node && !node.invalidated_at ? node.name : commonest(spelled.length ? spelled : [...storedAs, ...(node ? [node.name] : [])]);
    const aliases = node && !node.invalidated_at ? (JSON.parse(node.attributes) as { aliases?: unknown }).aliases : [];
    const lines: Line[] = [];
    for (const name of new Set([...said.keys(), ...known.keys()])) {
      const kind = name.slice(0, name.indexOf("|")) as LineKind;
      for (const slot of slotsOf(kind, said.get(name) ?? [], known.get(name) ?? [])) {
        if (slot.items.length || (slot.fact && !slot.fact.confirmed && !autoNodes.has(slot.fact.row.id))) lines.push(lineOf(slot, employer, denials.get(name) ?? []));
      }
    }
    if (!lines.length) continue;
    lines.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.sources.size - a.sources.size || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.key < b.key ? -1 : 1));
    const spellings = [...new Set([employer, ...spelled, ...(Array.isArray(aliases) ? aliases.filter((alias): alias is string => typeof alias === "string") : [])])];
    const seen = [...new Set(spellings.map((spelling) => careerNodeKey("employer", spelling)))];
    groups.push({ key, employer, spellings, seen, lines, sources: new Set(lines.flatMap((line) => [...line.sources])) });
  }
  return groups.sort((a, b) => b.sources.size - a.sources.size || (a.key < b.key ? -1 : 1));
}

/** Facts on file with their dates and what stands behind them. Held evidence, and evidence set aside, counts for nothing. */
function filedFacts(db: DatabaseSync, facts: FactIdentities, read: Reader): (row: FactRow) => Filed {
  const idsOf = (table: string): Set<number> => new Set(hasTable(db, table) ? (db.prepare(`SELECT evidence_id FROM ${table}`).all() as Array<{ evidence_id: number }>).map((row) => row.evidence_id) : []);
  const out = new Set([...idsOf("held_evidence"), ...idsOf("evidence_set_aside")]);
  const evidence = db.prepare("SELECT id, source, source_kind, passage, stance FROM career_evidence WHERE target = ? ORDER BY id");
  return (row) => {
    const { from, to } = datesOf({ kind: row.kind, validFrom: row.valid_from, validTo: row.valid_to, attributes: JSON.parse(row.attributes) });
    const fact: Filed = { row, from, to, confirmed: row.confirmation_state === "owner_confirmed", employer: employerOf(row.id, facts), said: [], denied: [] };
    for (const piece of evidence.all(`node:${row.id}`) as Array<{ id: number; source: string; source_kind: string; passage: string; stance: string | null }>) {
      // The owner's own yes is not a source that says it.
      if (out.has(piece.id) || /^sosia:(?:suggestion|fact)\//.test(piece.source)) continue;
      const identity = piece.source_kind === "linkedin" ? "linkedin" : read.identityOf(db, piece.source);
      (piece.stance === "denies" ? fact.denied : fact.said).push({ source: piece.source, identity, passage: piece.passage, link: piece.source.startsWith("sosia:") ? piece.source : `sosia:evidence/${piece.id}`, from, to });
    }
    return fact;
  };
}

/**
 * One title at one employer is one line, unless its dates show separate stays (rt-25, rule 4). A fact on file is a line of its own.
 * A range that has days in common with two stays that have none in common with each other joins neither: it is a line
 * of its own, for the owner to place. What is left meets all of its stay or none of it, so the order never matters.
 */
function slotsOf(kind: LineKind, items: readonly Item[], filed: readonly Filed[]): Slot[] {
  const slots: Slot[] = [...filed].sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || a.row.id - b.row.id)
    .map((fact) => ({ kind, fact, items: [], unplaced: false, ...(ordered(fact) ? { from: fact.from, to: fact.to } : { from: null, to: null }) }));
  const open = (item: Item, unplaced = false): void => { slots.push({ kind, fact: null, items: [item], from: item.from, to: item.to, unplaced }); };
  if (kind !== "role") {
    for (const item of items) if (slots[0]) slots[0].items.push(item); else open(item);
    return slots;
  }
  type Whole = { from: string; to: string };
  const whole = <T extends Dates>(dates: T): dates is T & Whole => !!dates.from && !!dates.to && ordered(dates);
  const starts = (slot: Slot): string[] => [slot.fact?.from, ...slot.items.map((item) => item.from)].filter((date) => typeof date === "string");
  const ends = (slot: Slot): string[] => [slot.fact?.to, ...slot.items.map((item) => item.to)].filter((date) => typeof date === "string");
  const meets = (dates: string[], date: string | null): boolean => date !== null && dates.some((other) => startsMeet(other, date));

  // Whole stays first. Each range is compared once, however many sources give it.
  const rangeKey = ({ from, to }: Whole): string => `${from}|${to}`;
  const ranges = [...new Map([...slots, ...items].filter(whole).map((one) => [rangeKey(one), { from: one.from, to: one.to }])).values()];
  const bridges = new Set(ranges.filter((range) => {
    const met = ranges.filter((other) => !datesApart(range, other));
    // Two of them are apart exactly when one ends before another starts.
    return met.some((one) => met.some((other) => lastDay(one.to) < firstDay(other.from)));
  }).map(rangeKey));

  const stays: Array<{ from: string; to: string; items: Item[] }> = [];
  const dated = items.filter(whole).sort((a, b) => (firstDay(a.from) < firstDay(b.from) ? -1 : firstDay(a.from) > firstDay(b.from) ? 1 : a.id - b.id));
  for (const item of dated) {
    if (bridges.has(rangeKey(item))) continue;
    const stay = stays.find((one) => !datesApart(one, item));
    if (!stay) { stays.push({ from: item.from, to: item.to, items: [item] }); continue; }
    stay.items.push(item);
    if (lastDay(item.to) > lastDay(stay.to)) stay.to = item.to;
  }

  // Which fact on file a stay is: one it shares days with, else one with no whole dates that fits it.
  const least = (one: string, other: string): string => (one < other ? one : other), most = (one: string, other: string): string => (one > other ? one : other);
  const sharedDays = (a: Whole, b: Whole): number => (Date.parse(least(lastDay(a.to), lastDay(b.to))) || Infinity) - Date.parse(most(firstDay(a.from), firstDay(b.from)));
  const half = slots.filter((slot) => !whole(slot));
  const only = stays.length === 1 && slots.length === 1;
  const undated: typeof stays = [];
  for (const stay of stays) {
    const started = (slot: Slot): boolean => stay.items.some((item) => meets(starts(slot), item.from));
    const best = slots.filter((slot): slot is Slot & Whole => whole(slot) && !bridges.has(rangeKey(slot)) && !datesApart(slot, stay))
      .map((slot, at) => ({ slot, at, start: started(slot), shared: sharedDays(slot, stay) }))
      .sort((a, b) => Number(b.start) - Number(a.start) || b.shared - a.shared || a.at - b.at)[0];
    if (!best) { undated.push(stay); continue; }
    best.slot.items.push(...stay.items);
  }
  for (const stay of undated) {
    const at = half.findIndex((slot) => only || stay.items.some((item) => meets(starts(slot), item.from)) || stay.items.some((item) => meets(ends(slot), item.to)));
    const [slot] = at < 0 ? [] : half.splice(at, 1);
    if (slot) { slot.items.push(...stay.items); slot.from = stay.from; slot.to = stay.to; }
    else slots.push({ kind, fact: null, items: stay.items, from: stay.from, to: stay.to, unplaced: false });
  }
  for (const slot of slots) for (const item of slot.items) {
    if (!whole(slot) || !whole(item)) continue;
    if (firstDay(item.from) < firstDay(slot.from)) slot.from = item.from;
    if (lastDay(item.to) > lastDay(slot.to)) slot.to = item.to;
  }
  // The same bridging range from several sources is one question.
  const between = new Map<string, Slot>();
  for (const item of dated.filter((one) => bridges.has(rangeKey(one)))) {
    const known = between.get(rangeKey(item));
    if (known) { known.items.push(item); continue; }
    open(item, true);
    between.set(rangeKey(item), slots.at(-1)!);
  }

  // Then what gives one date or none. With several stays it goes where its date says, or nowhere.
  let loose: Slot | undefined;
  for (const item of items.filter((one) => !whole(one))) {
    const placed = slots.filter((slot) => !slot.unplaced);
    const inside = (slot: Slot): boolean => { const at = item.from ?? item.to; return at !== null && whole(slot) && lastDay(at) >= firstDay(slot.from) && firstDay(at) <= lastDay(slot.to); };
    const only = (test: (slot: Slot) => boolean): Slot | undefined => { const found = placed.filter(test); return found.length === 1 ? found[0] : undefined; };
    if (!placed.length) { open(item); continue; }
    const home = placed.length === 1 ? placed[0] : ordered(item) ? only((slot) => meets(starts(slot), item.from)) ?? only((slot) => meets(ends(slot), item.to)) ?? only(inside) : undefined;
    if (home) home.items.push(item);
    else if (loose) loose.items.push(item);
    else { open(item, true); loose = slots.at(-1); }
  }
  return slots;
}

function lineOf(slot: Slot, employer: string, waitingNo: readonly Said[]): Line {
  const denied = [...waitingNo, ...(slot.fact?.denied ?? [])];
  const said = [...slot.items.flatMap((item) => item.said), ...(slot.fact?.said ?? [])];
  const { fact } = slot;
  const items = [...slot.items].sort((a, b) => a.id - b.id);
  const key = createHash("sha256").update(JSON.stringify([
    slot.kind, slot.unplaced, items.map((item) => [item.id, item.print, item.said.map((one) => one.source)]),
    fact && [fact.row.id, fact.row.name, fact.from, fact.to, fact.confirmed, fact.said.map((one) => one.link)],
    denied.map((one) => [one.link, one.passage]),
  ])).digest("hex").slice(0, 32);
  return { ...slot, items, key, employer, denied, name: fact?.row.name ?? commonest(slot.items.flatMap((item) => item.said.map((one) => one.name))), sources: new Set(said.map((one) => one.identity)) };
}

/** Each date with its distinct sources, the most first. `2019` agrees with `2019-03`: the exact date counts for both. */
function countDates(line: Line, end: "from" | "to"): DateCount[] {
  const by = new Map<string, Set<string>>();
  const filed = line.fact?.[end];
  if (filed) by.set(filed, new Set());
  for (const one of [...line.items.flatMap((item) => item.said), ...(line.fact?.said ?? [])]) {
    const at = one[end];
    if (at) by.set(at, (by.get(at) ?? new Set()).add(one.identity));
  }
  const exact = (at: string): boolean => ![...by.keys()].some((other) => other.startsWith(`${at}-`));
  const counts = new Map([...by].filter(([at]) => exact(at)).map(([at, sources]) => [at, new Set(sources)]));
  for (const [at, sources] of by) if (!exact(at)) for (const [other, all] of counts) if (other.startsWith(`${at}-`)) for (const source of sources) all.add(source);
  return [...counts].map(([at, sources]) => ({ at, sources: sources.size })).sort((a, b) => b.sources - a.sources || (a.at < b.at ? -1 : 1));
}

function shown(db: DatabaseSync, line: Line): CareerLine {
  const places = new Map<string, Place>();
  const add = (one: Said, against: boolean): void => {
    const key = JSON.stringify([one.source, one.passage, against]);
    if (!places.has(key)) places.set(key, { link: one.link, name: sourceNameOf(db, one.source), passage: one.passage, ...(against ? { against: true } : {}) });
  };
  for (const one of line.items.flatMap((item) => item.said)) add(one, false);
  for (const one of line.fact?.said ?? []) add(one, false);
  for (const one of line.denied) add(one, true);
  const { fact } = line, against = line.denied.length > 0;
  return {
    key: line.key, kind: line.kind, name: line.name, ids: line.items.map((item) => item.id),
    fact: fact && { id: fact.row.id, link: `sosia:fact/${fact.row.id}`, name: fact.row.name, confirmed: fact.confirmed, from: fact.from, to: fact.to },
    sources: line.sources.size, ticked: line.sources.size >= 2 && !against && !line.unplaced, against, unplaced: line.unplaced,
    from: countDates(line, "from"), to: countDates(line, "to"), places: [...places.values()],
  };
}

/** A date the owner typed that the record can store (same reader as `normalizedDates`). */
export function careerDate(text: string): string | null {
  const checked = checkedDate(text);
  if (checked !== text) return null;
  const read = readWrittenDate(checked);
  return read && "at" in read && read.at === text ? read.at : null;
}

export const MAX_SEEN = 300;

/** The next few cards, employers with the most distinct sources first. Reads only. `seen`: employer name keys already shown. */
export function careerCards(db: DatabaseSync, { limit = 3, seen = [] }: { limit?: number; seen?: readonly string[] } = {}): CareerCards {
  if (seen.length > MAX_SEEN) throw new Error(`At most ${MAX_SEEN} seen employer keys may be sent`);
  const shownKeys = new Set(seen);
  const left = groupLines(db, reader()).filter((group) => !group.seen.some((key) => shownKeys.has(key)));
  const page = left.slice(0, limit);
  return {
    cards: page.map((group) => ({ employer: group.employer, spellings: group.spellings, seen: group.seen, sources: group.sources.size, lines: group.lines.map((line) => shown(db, line)) })),
    more: left.length > page.length,
  };
}

/** The owner's answer to one line. A date is one of the line's, one the owner typed, or null for "not known". */
export interface LineAnswer { key: string; yes: boolean; from?: string | null | undefined; to?: string | null | undefined }
export interface LineResult {
  key: string;
  /** `changed`: the line is no longer as it was shown. `conflict`: `message` says what is in the way. Neither stored anything. */
  state: "saved" | "changed" | "conflict";
  message?: string;
  /** The fact a yes went onto. */
  fact?: number;
  /** For a yes: hand each to takeBack, in this order, and the twin is as it was. */
  takeBack?: number[];
}

/**
 * The owner's answers to lines of a card. Each line is a transaction of its own, so a stop keeps
 * what was answered. A line that is not named stays waiting: not ticked is not a no.
 */
export function answerCard(home: string, input: { lines: readonly LineAnswer[] }, opts: { now?: string } = {}): { lines: LineResult[] } {
  if (new Set(input.lines.map((line) => line.key)).size !== input.lines.length) throw new DecisionError("decided", "One line was answered twice");
  const read = reader();
  return {
    lines: input.lines.map((answer): LineResult => {
      try {
        return write(home, (db) => answerIn(db, read, answer, opts.now ?? new Date().toISOString()));
      } catch (error) {
        if (error instanceof DecisionError) return { key: answer.key, state: "conflict", message: error.message };
        throw error;
      }
    }),
  };
}

function answerIn(db: DatabaseSync, read: Reader, answer: LineAnswer, now: string): LineResult {
  const facts = factIdentities(db), groups = groupLines(db, read, facts);
  const line = groups.flatMap((group) => group.lines).find((one) => one.key === answer.key);
  if (!line) return { key: answer.key, state: "changed", message: "This line changed since it was shown. Look at it again" };
  const { fact } = line, employer = line.kind === "employer" ? {} : { employer: line.employer };
  if (!answer.yes) {
    refuseLineIn(db, {
      ids: line.items.map((item) => item.id),
      // A fact that says no employer may be about another one: only the suggestions are refused.
      fact: fact && !fact.confirmed && (line.kind === "employer" || fact.employer) ? fact.row.id : null,
      about: fact?.row.id ?? null,
      change: { do: "fact", kind: line.kind, name: line.name, ...employer, ...(line.from ? { from: line.from } : {}), ...(line.to ? { to: line.to } : {}) },
    }, now);
    return { key: line.key, state: "saved" };
  }

  if (line.unplaced && answer.from === undefined) throw new DecisionError("decided", "This could be more than one stay. Say when it started, or that you do not know");
  const from = chosen(line, "from", answer.from), to = chosen(line, "to", answer.to);
  if (!ordered({ from, to })) throw new DecisionError("decided", "Start must not be after end");
  // The first one gives a new fact its details: the one with the chosen dates, then one that says more.
  const fit = (item: Item): number => (item.change.do === "fact" ? 8 : 0) + (from && item.from === from ? 4 : 0) + (to && item.to === to ? 2 : 0) + (item.change.do === "fact" && item.change.summary ? 1 : 0);
  const lead = [...line.items].sort((a, b) => fit(b) - fit(a) || a.id - b.id);
  const ids = lead.map((item) => item.id), dates = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
  if (fact) {
    const kept = { do: "fact", kind: line.kind, name: fact.row.name, ...(fact.row.summary ? { summary: fact.row.summary } : {}), ...(fact.employer ? {} : employer), ...dates } as FactChange;
    const result = acceptLineIn(db, { ids, fact: fact.row.id, change: kept, edit: from !== fact.from || to !== fact.to }, now);
    return { key: line.key, state: "saved", ...result };
  }
  const first = lead[0]!.change, summary = first.do === "fact" ? first.summary : undefined;
  const change: FactChange = { do: "fact", kind: line.kind, name: line.name, ...employer, ...(summary ? { summary } : {}), ...dates };
  const same = factMatches(change, facts), group = groups.find((one) => one.lines.includes(line))!.key;
  if (same.sure.some((row) => row.kind === "employer" || facts.byId.get(row.id)?.some((entry) => entry.identity.employer === group))) throw new DecisionError("decided", "A fact on file already says this, with these dates. Change the dates, or look at that fact first");
  // A line with fact: null always makes a new fact and never silently resurrects a withdrawn or employer-less one.
  const result = acceptLineIn(db, { ids, fact: null, apart: true, change, edit: true }, now);
  return { key: line.key, state: "saved", ...result };
}

/** Generic line shape for automatic acceptance (rt-27). Other line kinds can produce the same shape. */
export interface AutoLineCandidate {
  key: string;
  kind: LineKind;
  name: string;
  employer: string;
  ids: number[];
  fact: { id: number; name: string; confirmed: boolean; from: string | null; to: string | null } | null;
  sources: number;
  against: boolean;
  unplaced: boolean;
  from: DateCount[];
  to: DateCount[];
  passages: string[];
  rawSources: string[];
  suggestionDos: string[];
}

/** All waiting career-card lines, with distinct source counts and dates, for automatic acceptance. Reads only. */
export function careerLinesForAuto(db: DatabaseSync): AutoLineCandidate[] {
  const facts = factIdentities(db);
  const groups = groupLines(db, reader(), facts);
  const out: AutoLineCandidate[] = [];
  for (const group of groups) {
    for (const line of group.lines) {
      if (!line.items.length) continue;
      const said = [...line.items.flatMap((item) => item.said), ...(line.fact?.said ?? [])];
      out.push({
        key: line.key,
        kind: line.kind,
        name: line.name,
        employer: line.employer,
        ids: line.items.map((item) => item.id),
        fact: line.fact ? { id: line.fact.row.id, name: line.fact.row.name, confirmed: line.fact.confirmed, from: line.fact.from, to: line.fact.to } : null,
        sources: distinctSources(said.map((one) => one.identity)),
        against: line.denied.length > 0,
        unplaced: line.unplaced,
        from: countDates(line, "from"),
        to: countDates(line, "to"),
        passages: said.map((one) => one.passage),
        rawSources: said.map((one) => one.source),
        suggestionDos: line.items.map((item) => item.change.do),
      });
    }
  }
  return out;
}

/** Accepts one career-card line in automatic mode inside an active write transaction. */
export function acceptAutoCareerLineIn(db: DatabaseSync, key: string, now: string): { fact: number; takeBack: number[] } | null {
  const read = reader();
  const facts = factIdentities(db), groups = groupLines(db, read, facts);
  const line = groups.flatMap((group) => group.lines).find((one) => one.key === key);
  if (!line || !line.items.length) return null;
  const { fact } = line, employer = line.kind === "employer" ? {} : { employer: line.employer };
  const from = chosen(line, "from", undefined), to = chosen(line, "to", undefined);
  if (!ordered({ from, to })) return null;
  const fit = (item: Item): number => (item.change.do === "fact" ? 8 : 0) + (from && item.from === from ? 4 : 0) + (to && item.to === to ? 2 : 0) + (item.change.do === "fact" && item.change.summary ? 1 : 0);
  const lead = [...line.items].sort((a, b) => fit(b) - fit(a) || a.id - b.id);
  const ids = lead.map((item) => item.id), dates = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
  if (fact) {
    const kept = { do: "fact", kind: line.kind, name: fact.row.name, ...(fact.row.summary ? { summary: fact.row.summary } : {}), ...(fact.employer ? {} : employer), ...dates } as FactChange;
    return acceptLineIn(db, { ids, fact: fact.row.id, change: kept, edit: from !== fact.from || to !== fact.to }, now, "auto");
  }
  const first = lead[0]!.change, summary = first.do === "fact" ? first.summary : undefined;
  const change: FactChange = { do: "fact", kind: line.kind, name: line.name, ...employer, ...(summary ? { summary } : {}), ...dates };
  const same = factMatches(change, facts), group = groups.find((one) => one.lines.includes(line))!.key;
  if (same.sure.some((row) => row.kind === "employer" || facts.byId.get(row.id)?.some((entry) => entry.identity.employer === group))) return null;
  return acceptLineIn(db, { ids, fact: null, apart: true, change, edit: true }, now, "auto");
}

/** The date to keep. One the owner did not choose stays as it is on file; for a new fact it has to be clear. */
function chosen(line: Line, end: "from" | "to", said: string | null | undefined): string | null {
  if (said === null) return null;
  if (said !== undefined) {
    const at = careerDate(said);
    if (!at) throw new DecisionError("decided", `Not a date: use 2019, 2019-03 or 2019-03-01`);
    return at;
  }
  if (line.fact) return line.fact[end];
  const dates = countDates(line, end);
  if (dates.length > 1) throw new DecisionError("decided", `The sources give more than one ${end === "from" ? "start" : "end"}. Choose one`);
  return dates[0]?.at ?? null;
}
