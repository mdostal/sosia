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
import { type EvidenceHolds, evidenceHolds, originOf } from "./held.ts";
import { documentTextIdentity } from "./material/text-identity.ts";
import { sourceNames } from "./owner.ts";
import { type Holds, sourceHolds } from "./recording-hold.ts";
import { acceptLineIn, type Change, DecisionError, DOCUMENT, refuseLineIn, type Said, saidFreely, type SuggestionRow, writer } from "./record.ts";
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
interface Words extends Dates { source: string; identity: string; passage: string; link: string }
interface Item extends Dates { id: number; change: Change; employer: string; name: string; print: string; said: Array<Words & { name: string; employer: string | null }> }
interface Filed extends Dates { row: FactRow; confirmed: boolean; employer: string | null; said: Words[]; denied: Words[] }
interface Slot extends Dates { kind: LineKind; fact: Filed | null; items: Item[]; unplaced: boolean }
interface Line extends Slot { key: string; name: string; sources: Set<string>; denied: Words[]; employer: string }
interface Group { key: string; employer: string; spellings: string[]; seen: string[]; sources: Set<string>; lines: Line[] }

const hasTable = (db: DatabaseSync, table: string): boolean => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
const isLineKind = (kind: string): kind is LineKind => (KINDS as readonly string[]).includes(kind);
const memo = <K, V>(make: (key: K) => V): ((key: K) => V) => {
  const known = new Map<K, V>();
  return (key) => {
    if (!known.has(key)) known.set(key, make(key));
    return known.get(key)!;
  };
};
const push = <K, V>(lists: Map<K, V[]>, key: K, ...values: V[]): void => {
  const list = lists.get(key);
  if (list) for (const value of values) list.push(value);
  else lists.set(key, values);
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
 * Looks up sources. What it read stays good between the lines of one answer: a document's words
 * never change. Whether a recording is held can, so that is never kept here: groupLines asks it.
 */
export function reader() {
  type Doc = { hash: string; text: string };
  interface DbCache {
    identities: Map<string, string>;
    metaLoaded: boolean;
    byId?: ReturnType<DatabaseSync["prepare"]>;
    byHash?: ReturnType<DatabaseSync["prepare"]>;
    copies?: Map<string, string>;
    pageUrls?: Map<string, string>;
  }
  const caches = new WeakMap<DatabaseSync, DbCache>();

  function cacheOf(db: DatabaseSync): DbCache {
    let cache = caches.get(db);
    if (!cache) {
      cache = { identities: new Map(), metaLoaded: false };
      caches.set(db, cache);
    }
    return cache;
  }

  function loadMeta(db: DatabaseSync, cache: DbCache): void {
    if (cache.metaLoaded) return;
    cache.metaLoaded = true;
    cache.byId = db.prepare("SELECT hash, text FROM documents WHERE id = ?");
    cache.byHash = db.prepare("SELECT hash, text FROM documents WHERE hash = ?");
    const copies = new Map<string, string>();
    const pageUrls = new Map<string, string>();
    if (hasTable(db, "twin_meta")) {
      for (const row of db.prepare("SELECT key, value FROM twin_meta WHERE (key >= 'gigradar-copy:' AND key < 'gigradar-copy;') OR (key >= 'page-url:' AND key < 'page-url;')").all() as Array<{ key: string; value: string }>) {
        if (row.key.startsWith("gigradar-copy:")) copies.set(row.key.slice(14), row.value);
        else if (row.key.startsWith("page-url:")) pageUrls.set(row.key.slice(9), row.value);
      }
    }
    cache.copies = copies;
    cache.pageUrls = pageUrls;
  }

  /** What tells one source from another: contents, not files (rt-25, rule 3). */
  function identityOf(db: DatabaseSync, source: string): string {
    const cache = cacheOf(db);
    const cut = source.indexOf("#");
    const plain = cut < 0 ? source : source.slice(0, cut);
    let identity = cache.identities.get(plain);
    if (identity === undefined) cache.identities.set(plain, identity = contentOf(db, cache, plain));
    return identity;
  }
  function contentOf(db: DatabaseSync, cache: DbCache, source: string): string {
    if (source === "linkedin" || source.startsWith("linkedin:")) return "linkedin";
    const document = DOCUMENT.exec(source);
    if (!document) {
      const origin = originOf(db, { source, sourceKind: "document" });
      return origin.from === "recording" ? (origin as { link: string }).link : source;
    }
    loadMeta(db, cache);
    let row = cache.byId!.get(Number(document[1])) as Doc | undefined;
    if (!row) return source;
    for (const seen = new Set<string>(); !seen.has(row.hash);) {
      seen.add(row.hash);
      const original = cache.copies!.get(row.hash);
      if (!original) break;
      const file = cache.byHash!.get(original) as Doc | undefined;
      if (!file) return `document:${original}`;
      row = file;
    }
    if (LINKEDIN_TEXT.test(row.text)) return "linkedin";
    const pageUrl = cache.pageUrls!.get(row.hash);
    return (pageUrl ? `page:${pageUrl}` : null) ?? documentTextIdentity(row.text) ?? `document:${row.hash}`;
  }

  /** A waiting suggestion as a card reads it: what its free sources say. */
  function itemOf(db: DatabaseSync, row: SuggestionRow, { change, sources }: Said, employer: string): Item {
    const print = `${row.what}\n${row.sources ?? ""}\n${JSON.stringify(change)}`;
    const dates = (said: Change): Dates => { const read = normalizedDates(said); return read.do === "fact" ? { from: read.from ?? null, to: read.to ?? null } : { from: null, to: null }; };
    const said = sources.map((source) => {
      const own = source.change ?? change;
      return { source: source.source, identity: identityOf(db, source.source), passage: source.passage, link: /^(?:sosia:|https?:)/.test(source.source) ? source.source : `sosia:suggestion/${row.id}`, name: own.name, employer: own.do === "fact" && own.kind !== "employer" ? own.employer ?? null : null, ...dates(own) };
    });
    return { id: row.id, change, employer, name: change.name, print, said, ...dates(change) };
  }
  return { identityOf, itemOf };
}
type Reader = ReturnType<typeof reader>;

/** One waiting suggestion, and the line it is about: an item of a card, or a no (`denies`). */
interface Waiting { denies: boolean; kind: LineKind; employer: string; item: Item }
/** What the lines of one name were made from, and the lines. */
interface Made { items: readonly Item[]; denied: readonly Words[]; print: string; lines: Line[] }
const NONE: readonly never[] = [];

/** The waiting suggestions a card can hold. One from a held recording is left out, words and count, as on Waiting. */
function readWaiting(db: DatabaseSync, read: Reader, holds: Holds): Waiting[] {
  const found: Waiting[] = [];
  for (const row of db.prepare("SELECT * FROM suggestions WHERE state = 'waiting' ORDER BY id").all() as unknown as SuggestionRow[]) {
    const free = saidFreely(row, holds), change = free?.change;
    if (!change || !isLineKind(change.kind) || (change.do !== "fact" && change.do !== "evidence")) continue;
    const denies = change.do === "evidence" && change.stance === "denies";
    const employer = denies || change.kind === "employer" ? change.name : change.do === "fact" ? change.employer : undefined;
    if (!employer) continue;
    found.push({ denies, kind: change.kind, employer, item: read.itemOf(db, row, free!, employer) });
  }
  return found;
}

/**
 * Everything that waits, as employers and their lines. It is read once for a card or an answer; `settle` corrects it
 * after a line was answered, so many lines cost one reading. Good only while nobody else changes the twin (`writer` in
 * record.ts tells): what others wrote, and whether a recording is held, is read here and not again.
 */
export function groupLines(db: DatabaseSync) {
  const read = reader();
  const holds = sourceHolds(db), waiting = readWaiting(db, read, holds);
  const keyOf = memo((kind: LineKind) => memo((name: string) => careerNodeKey(kind, name)));
  const made = new Map<string, Made>();
  let facts = factIdentities(db), groups: Group[] = [];
  const groupOf = (name: string): string => { const key = keyOf("employer")(name); return facts.employerKeys.get(key) ?? key; };
  /** One employer is one line, however it is spelled; any other line has its own name. */
  const nameKey = (kind: LineKind, name: string, group: string): string => (kind === "employer" ? group : keyOf(kind)(name));

  /** By employer and then by line, each oldest first. */
  let items: Map<string, Map<string, Item[]>>, denials: Map<string, Words[]>, claims: Map<string, Set<string>>;
  function sort(gone: ReadonlySet<number>): void {
    items = new Map(); denials = new Map(); claims = new Map();
    for (const { denies, kind, employer, item } of waiting) {
      if (gone.has(item.id)) continue;
      const group = groupOf(employer), line = `${kind}|${nameKey(kind, item.name, group)}`;
      if (denies) { push(denials, line, ...item.said); continue; }
      if (!items.has(group)) items.set(group, new Map());
      push(items.get(group)!, line, item);
      if (!claims.has(line)) claims.set(line, new Set());
      claims.get(line)!.add(group);
    }
  }

  function arrange(): void {
    // What is on file: every fact that waits for a yes, and the ones a suggestion could be about.
    const filed = filedFacts(db, facts, read, evidenceHolds(db, holds));
    const onFile = new Map<string, Map<string, Filed[]>>();
    const put = (group: string, line: string, fact: Filed): void => {
      if (!onFile.has(group)) onFile.set(group, new Map());
      push(onFile.get(group)!, line, fact);
    };
    for (const [first] of facts.byId.values()) {
      const { row, identity } = first!;
      if (row.invalidated_at || !isLineKind(row.kind)) continue;
      const group = row.kind === "employer" ? `node:${row.id}` : identity.employer;
      if (group) {
        const line = `${row.kind}|${nameKey(row.kind, row.name, group)}`;
        if (row.confirmation_state !== "owner_confirmed" || items.get(group)?.has(line)) put(group, line, filed(row));
        continue;
      }
      // No employer on file: it is this line only when one employer claims it and its details say so for certain.
      const line = `${row.kind}|${identity.key}`, claimed = claims.get(line);
      if (claimed?.size !== 1) continue;
      const [only] = claimed as Set<string> & Iterable<string>;
      if (items.get(only!)!.get(line)!.some((item) => factMatches(item.change, facts).sure.some((sure) => sure.id === row.id))) put(only!, line, filed(row));
    }

    groups = [];
    for (const key of new Set([...items.keys(), ...onFile.keys()])) {
      const said = items.get(key) ?? new Map<string, Item[]>(), known = onFile.get(key) ?? new Map<string, Filed[]>();
      const node = key.startsWith("node:") ? facts.byId.get(Number(key.slice(5)))?.[0]?.row : undefined;
      const spelled = [...said.values()].flat().flatMap((item) => item.said.map((one) => (item.change.kind === "employer" ? one.name : one.employer ?? item.employer)));
      const storedAs = [...known.values()].flat().map((fact) => fact.employer).filter((name) => name !== null);
      const employer = node && !node.invalidated_at ? node.name : commonest(spelled.length ? spelled : [...storedAs, ...(node ? [node.name] : [])]);
      const aliases = node && !node.invalidated_at ? (JSON.parse(node.attributes) as { aliases?: unknown }).aliases : [];
      const lines: Line[] = [];
      for (const name of new Set([...said.keys(), ...known.keys()])) lines.push(...linesOf(`${key} ${name}`, name, employer, said.get(name) ?? NONE, known.get(name) ?? NONE));
      if (!lines.length) continue;
      lines.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.sources.size - a.sources.size || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.key < b.key ? -1 : 1));
      const spellings = [...new Set([employer, ...spelled, ...(Array.isArray(aliases) ? aliases.filter((alias): alias is string => typeof alias === "string") : [])])];
      const seen = [...new Set(spellings.map((spelling) => careerNodeKey("employer", spelling)))];
      groups.push({ key, employer, spellings, seen, lines, sources: new Set(lines.flatMap((line) => [...line.sources])) });
    }
    groups.sort((a, b) => b.sources.size - a.sources.size || (a.key < b.key ? -1 : 1));
  }

  /** The lines of one name at one employer: those made before when nothing they are made from is different. */
  function linesOf(at: string, name: string, employer: string, said: readonly Item[], known: readonly Filed[]): Line[] {
    const denied = denials.get(name) ?? NONE, print = JSON.stringify([employer, known]), before = made.get(at);
    if (before && before.items === said && before.denied === denied && before.print === print) return before.lines;
    const lines = slotsOf(name.slice(0, name.indexOf("|")) as LineKind, said, known)
      .filter((slot) => slot.items.length || (slot.fact && !slot.fact.confirmed)).map((slot) => lineOf(slot, employer, denied));
    made.set(at, { items: said, denied, print, lines });
    return lines;
  }

  const answered = new Set<number>();
  sort(answered);
  arrange();
  return {
    get facts() { return facts; },
    get groups() { return groups; },
    /** After the answer to one line of `group` was stored: its suggestions wait no more, and the facts are read again. */
    settle(group: string, ids: readonly number[]): void {
      for (const id of ids) answered.add(id);
      const before = facts.employerKeys;
      facts = factIdentities(db);
      // An employer was made, renamed or let go: any suggestion can belong to another group now.
      if (before.size !== facts.employerKeys.size || [...before].some(([key, node]) => facts.employerKeys.get(key) !== node)) sort(answered);
      else if (ids.length) {
        const lines = items.get(group)!;
        for (const [line, all] of lines) {
          const left = all.filter((item) => !answered.has(item.id));
          if (left.length === all.length) continue;
          if (left.length) { lines.set(line, left); continue; }
          lines.delete(line);
          claims.get(line)!.delete(group);
        }
        // In the order a new reading finds them: by the oldest suggestion of each.
        if (lines.size) items.set(group, new Map([...lines].sort(([, a], [, b]) => a[0]!.id - b[0]!.id)));
        else items.delete(group);
      }
      arrange();
    },
  };
}
type Grouped = ReturnType<typeof groupLines>;

/** Facts on file with their dates and what stands behind them. Held evidence, and evidence set aside, counts for nothing. */
function filedFacts(db: DatabaseSync, facts: FactIdentities, read: Reader, holds: EvidenceHolds): (row: FactRow) => Filed {
  const aside = new Set(hasTable(db, "evidence_set_aside") ? (db.prepare("SELECT evidence_id FROM evidence_set_aside").all() as Array<{ evidence_id: number }>).map((row) => row.evidence_id) : []);
  const evidence = db.prepare("SELECT id, source, source_kind, passage, stance FROM career_evidence WHERE target = ? ORDER BY id");
  return (row) => {
    const { from, to } = datesOf({ kind: row.kind, validFrom: row.valid_from, validTo: row.valid_to, attributes: JSON.parse(row.attributes) });
    const fact: Filed = { row, from, to, confirmed: row.confirmation_state === "owner_confirmed", employer: employerOf(row.id, facts), said: [], denied: [] };
    for (const piece of evidence.all(`node:${row.id}`) as Array<{ id: number; source: string; source_kind: string; passage: string; stance: string | null }>) {
      // The owner's own yes is not a source that says it.
      if (aside.has(piece.id) || /^sosia:(?:suggestion|fact)\//.test(piece.source) || holds(piece) !== null) continue;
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
  const agrees = (date: string | null | undefined, other: string | null): boolean => !!date && other !== null && startsMeet(date, other);

  // Whole stays first. Each range is compared once, however many sources give it.
  const rangeKey = ({ from, to }: Whole): string => `${from}|${to}`;
  const ranges = [...new Map([...slots, ...items].filter(whole).map((one) => [rangeKey(one), { from: one.from, to: one.to }])).values()];
  // A range meets every stay that starts before it ends and ends after it starts. Two of those are apart
  // exactly when the first to end does so before the last to start, and both of these meet the range.
  const firsts = ranges.map((range) => firstDay(range.from)).sort(), lasts = ranges.map((range) => lastDay(range.to)).sort();
  /** How many of the sorted days come before this one, or are it. */
  const until = (days: string[], day: string, orSame: boolean): number => {
    let low = 0, high = days.length;
    while (low < high) { const mid = (low + high) >> 1; if (days[mid]! < day || (orSame && days[mid] === day)) low = mid + 1; else high = mid; }
    return low;
  };
  const bridges = new Set(ranges.filter((range) => lasts[until(lasts, firstDay(range.from), false)]! < firsts[until(firsts, lastDay(range.to), true) - 1]!).map(rangeKey));

  const stays: Array<{ from: string; to: string; items: Item[] }> = [];
  const dated = items.filter(whole).sort((a, b) => (firstDay(a.from) < firstDay(b.from) ? -1 : firstDay(a.from) > firstDay(b.from) ? 1 : a.id - b.id));
  for (const item of dated) {
    if (bridges.has(rangeKey(item))) continue;
    // They come by their first day, so only the last stay can still be going.
    const stay = stays.at(-1);
    if (!stay || datesApart(stay, item)) { stays.push({ from: item.from, to: item.to, items: [item] }); continue; }
    stay.items.push(item);
    if (lastDay(item.to) > lastDay(stay.to)) stay.to = item.to;
  }

  // Which fact on file a stay is: one it shares days with, else one with no whole dates that fits it.
  const least = (one: string, other: string): string => (one < other ? one : other), most = (one: string, other: string): string => (one > other ? one : other);
  const sharedDays = (a: Whole, b: Whole): number => (Date.parse(least(lastDay(a.to), lastDay(b.to))) || Infinity) - Date.parse(most(firstDay(a.from), firstDay(b.from)));
  const half = slots.filter((slot) => !whole(slot));
  const single = stays.length === 1 && slots.length === 1;
  const undated: typeof stays = [];
  for (const stay of stays) {
    const started = (slot: Slot): boolean => stay.items.some((item) => agrees(slot.fact?.from, item.from));
    const best = slots.filter((slot): slot is Slot & Whole => whole(slot) && !bridges.has(rangeKey(slot)) && !datesApart(slot, stay))
      .map((slot, at) => ({ slot, at, start: started(slot), shared: sharedDays(slot, stay) }))
      .sort((a, b) => Number(b.start) - Number(a.start) || b.shared - a.shared || a.at - b.at)[0];
    if (!best) { undated.push(stay); continue; }
    best.slot.items.push(...stay.items);
  }
  for (const stay of undated) {
    const at = half.findIndex((slot) => single || stay.items.some((item) => agrees(slot.fact?.from, item.from)) || stay.items.some((item) => agrees(slot.fact?.to, item.to)));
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

  // Then what gives one date or none. With several stays it goes where its date says, or nowhere. The stays and
  // their dates are read before the first one is placed, so none is placed by another and the order never matters.
  const placed = slots.filter((slot) => !slot.unplaced).map((slot) => ({
    slot, whole: whole(slot) ? { first: firstDay(slot.from), last: lastDay(slot.to) } : null,
    starts: [...new Set([slot.fact?.from, ...slot.items.map((item) => item.from)])], ends: [...new Set([slot.fact?.to, ...slot.items.map((item) => item.to)])],
  }));
  const only = (test: (one: (typeof placed)[number]) => boolean): Slot | undefined => { const found = placed.filter(test); return found.length === 1 ? found[0]!.slot : undefined; };
  const homes = new Map<string, Slot | undefined>();
  const homeOf = ({ from, to }: Dates): Slot | undefined => {
    if (placed.length < 2) return placed[0]?.slot;
    if (!ordered({ from, to })) return undefined;
    const at = from ?? to;
    return only((one) => one.starts.some((date) => agrees(date, from))) ?? only((one) => one.ends.some((date) => agrees(date, to))) ?? only((one) => at !== null && !!one.whole && lastDay(at) >= one.whole.first && firstDay(at) <= one.whole.last);
  };
  let loose: Slot | undefined;
  for (const item of items.filter((one) => !whole(one))) {
    const key = `${item.from}|${item.to}`;
    if (!homes.has(key)) homes.set(key, homeOf(item));
    const home = homes.get(key) ?? loose;
    if (home) home.items.push(item);
    else { open(item, placed.length > 0); loose = slots.at(-1)!; }
  }
  // Their own line is about all the time they speak of, whichever was read first.
  if (loose) {
    const days = (dates: Array<string | null>, day: (date: string) => string): string[] => dates.filter((date) => date !== null).sort((a, b) => (day(a) + a < day(b) + b ? -1 : 1));
    loose.from = days(loose.items.map((item) => item.from), firstDay)[0] ?? null;
    loose.to = days(loose.items.map((item) => item.to), lastDay).at(-1) ?? null;
  }
  return slots;
}

function lineOf(slot: Slot, employer: string, waitingNo: readonly Words[]): Line {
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

function shown(nameOf: ReturnType<typeof sourceNames>, line: Line): CareerLine {
  const places = new Map<string, Place>();
  const add = (one: Words, against: boolean): void => {
    const key = JSON.stringify([one.source, one.passage, against]);
    if (!places.has(key)) places.set(key, { link: one.link, name: nameOf(one.source), passage: one.passage, ...(against ? { against: true } : {}) });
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
  const left = groupLines(db).groups.filter((group) => !group.seen.some((key) => shownKeys.has(key)));
  const page = left.slice(0, limit), nameOf = sourceNames(db);
  return {
    cards: page.map((group) => ({ employer: group.employer, spellings: group.spellings, seen: group.seen, sources: group.sources.size, lines: group.lines.map((line) => shown(nameOf, line)) })),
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
  const twin = writer(home);
  let grouped: Grouped | undefined;
  /** The line that was stored since the groups were last right. */
  let stored: { group: string; ids: number[] } | null = null;
  try {
    return {
      lines: input.lines.map((answer): LineResult => {
        try {
          let found: { group: Group; line: Line } | undefined;
          const result = twin.write((db, untouched) => {
            // Another window or program can hold a recording or answer first, between two lines: then all is read again.
            if (!grouped || !untouched) grouped = groupLines(db);
            else if (stored) grouped.settle(stored.group, stored.ids);
            stored = null;
            for (const group of grouped.groups) for (const line of group.lines) if (line.key === answer.key) found ??= { group, line };
            return answerIn(db, grouped.facts, found, answer, opts.now ?? new Date().toISOString());
          });
          if (found) stored = { group: found.group.key, ids: found.line.items.map((item) => item.id) };
          return result;
        } catch (error) {
          if (error instanceof DecisionError) return { key: answer.key, state: "conflict", message: error.message };
          throw error;
        }
      }),
    };
  } finally {
    twin.close();
  }
}

function answerIn(db: DatabaseSync, facts: FactIdentities, found: { group: Group; line: Line } | undefined, answer: LineAnswer, now: string): LineResult {
  if (!found) return { key: answer.key, state: "changed", message: "This line changed since it was shown. Look at it again" };
  const { group, line } = found, { fact } = line, employer = line.kind === "employer" ? {} : { employer: line.employer };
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
  const same = factMatches(change, facts);
  if (same.sure.some((row) => row.kind === "employer" || facts.byId.get(row.id)?.some((entry) => entry.identity.employer === group.key))) throw new DecisionError("decided", "A fact on file already says this, with these dates. Change the dates, or look at that fact first");
  // A line with fact: null always makes a new fact and never silently resurrects a withdrawn or employer-less one.
  const result = acceptLineIn(db, { ids, fact: null, apart: true, change, edit: true }, now);
  return { key: line.key, state: "saved", ...result };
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
