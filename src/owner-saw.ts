// What a yes of the owner covered (rt-104, for every kind of fact since PANT-5088). From now on a yes keeps WHICH details
// stood on the card or were typed; an older yes kept nothing, and covers each detail that has not changed since, as far
// as the record tells. Its life is the table "What a yes covered" in docs/ARCHITECTURE.md.
import type { DatabaseSync } from "node:sqlite";

import { certificateNameKey } from "./certificates.ts";
import { datesOf, readWrittenDate } from "./graph/dates.ts";
import { type CareerNode, type CareerNodeKind, getCareerNode } from "./graph/index.ts";
import { foldText } from "./graph/text-key.ts";
import { FILL_COLUMNS, hasTable, keyPrint } from "./joined.ts";

/**
 * The details of a fact by name: `issuer` and `credentialId` of a certificate, `from`, `to`, `going` (it still goes on),
 * `summary`, `level`, `last` (practiced last), and `attr.` with the name of any other attribute.
 */
export type Details = Record<string, string | null | undefined>;
/** What somebody says of a fact, of a date as exactly as they say it. */
export type Says = Details;

/**
 * The attribute with what the owner's yeses covered, one entry for each yes: WHICH details, of a date as far as it was
 * shown (4, 7 or 10 characters). Never a detail, nor anything made from one. `by` is the suggestion they said yes to, 0
 * for a yes to the fact itself; `mark` tells an entry from the one it came after. An empty list says that there was a yes and it covered
 * nothing; no list at all says that the yes is older than this. Whatever ends an entry goes through watchOwnerSaw().
 */
export const OWNER_SAW = "ownerSaw";
/** The attributes without it: nobody reads it, and no answer has it. */
export const withoutSaw = (attributes: object): Record<string, unknown> => { const { [OWNER_SAW]: _saw, ...rest } = attributes as Record<string, unknown>; return rest; };
type Saw = Record<string, number>;
export interface Covered { by: number; mark: string; saw: Saw }

/** What the owner marked on the fact itself, and what Sosia keeps of how it was made: no paper's words. */
export const OWNERS: ReadonlySet<string> = new Set(["life", "since", "sinceOwn", "sinceWords", "how", "autoMadeEmployer", "suggestionEmployerId"]);
/** These attributes are details by another name. */
const ELSEWHERE: ReadonlySet<string> = new Set(["start", "end", OWNER_SAW]);

export const parse = (raw: unknown): Record<string, unknown> => {
  try {
    const value = JSON.parse(String(raw)) as unknown;
    return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
export const isDate = (field: string): boolean => field === "from" || field === "to" || field === "last";

interface Row { kind: string; valid_from?: unknown; valid_to?: unknown; summary?: unknown; fluency_tier?: unknown; last_practiced_at?: unknown; confidence?: unknown; evidence_refs?: unknown; attributes?: unknown }
function detailsIn(kind: CareerNodeKind, validFrom: string | null, validTo: string | null, summary: unknown, level: unknown, last: unknown, attributes: Record<string, unknown>): Details {
  const { from, to, end } = datesOf({ kind, validFrom, validTo, attributes }), certificate = kind === "certification", found: Details = { from, to, summary: text(summary), level: text(level), last: text(last) };
  if (end === "ongoing") found.going = "1";
  for (const [key, value] of Object.entries(attributes)) {
    if (OWNERS.has(key) || ELSEWHERE.has(key) || value === null || value === "") continue;
    if (certificate && (key === "issuer" || key === "credentialId")) found[key] = text(value);
    else found[`attr.${key}`] = JSON.stringify(value);
  }
  return found;
}
/** The details a fact has on file. */
export const detailsOf = (node: CareerNode): Details => detailsIn(node.kind, node.validFrom, node.validTo, node.summary, node.fluencyTier, node.lastPracticedAt, node.attributes);
/** The same of a row of career_nodes, also of one that a yes kept; with what only the record itself reads. */
export const detailsOfRow = (row: Row): Details => ({
  ...(typeof row.confidence === "number" ? { confidence: String(row.confidence) } : {}), ...(typeof row.evidence_refs === "string" ? { refs: row.evidence_refs } : {}),
  ...detailsIn(row.kind as CareerNodeKind, text(row.valid_from), text(row.valid_to), row.summary, row.fluency_tier, row.last_practiced_at, typeof row.attributes === "string" ? parse(row.attributes) : ((row.attributes ?? {}) as Record<string, unknown>)),
});

const written = (value: unknown): string | null => {
  const read = readWrittenDate(value);
  return read && "at" in read ? read.at : null;
};
/** What is on file of a detail, as far as `said` says it too: a year alone gives no month. */
export function agreed(field: string, onFile: string, said: string | null | undefined): string | null {
  if (!said) return null;
  if (said === onFile) return onFile;
  if (isDate(field)) {
    const at = written(said);
    return at === null ? null : onFile.startsWith(at) ? at : at.startsWith(onFile) ? onFile : null;
  }
  if (field === "issuer") return certificateNameKey(onFile) === certificateNameKey(said) ? onFile : null;
  return foldText(onFile).trim() === foldText(said).trim() ? onFile : null;
}

/** One yes that stands, with what each of its sources said. */
export interface Said {
  id: number;
  seq: number;
  at: string | null;
  /** What the yes wrote, and the row it found. */
  undo: Record<string, unknown>;
  /** A machine's yes, not the owner's. */
  auto: boolean;
  each: Array<{ source: string; change?: unknown }>;
}
/**
 * What each source was read to say in the yeses that stand on these facts, each by itself: never what several said
 * together. For one reader that asks about many facts: which yes is of which fact is read once, and again after a write.
 */
export function saidBy(db: DatabaseSync): (ids: readonly number[]) => Said[] {
  if (!hasTable(db, "suggestions")) return () => [];
  const changes = db.prepare("SELECT total_changes() AS n"), rows = db.prepare("SELECT * FROM suggestions WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id");
  let at = -1, of = new Map<number, number[]>();
  return (ids) => {
    const now = Number((changes.get() as { n: number }).n);
    if (now !== at) {
      of = new Map();
      for (const row of db.prepare("SELECT id, json_extract(undo, '$.nodeId') AS node FROM suggestions WHERE state = 'yes'").iterate() as Iterable<{ id: number; node: number | null }>) if (row.node !== null) of.set(Number(row.node), [...(of.get(Number(row.node)) ?? []), Number(row.id)]);
      at = now;
    }
    const wanted = ids.flatMap((id) => of.get(id) ?? []);
    if (!wanted.length) return [];
    return (rows.all(JSON.stringify(wanted)) as Array<{ id: number; from_source: string; what: string; sources: string | null; undo: string; accepted_by?: string | null; decided_at?: string | null }>).map((row) => {
      const stored = JSON.parse(row.sources ?? "[]") as Array<{ source: string; change?: unknown }>, undo = parse(row.undo);
      return { id: Number(row.id), seq: Number(undo.seq ?? 0), at: row.decided_at ?? null, undo, auto: row.accepted_by === "auto", each: stored.length > 1 ? stored : [{ source: stored[0]?.source ?? row.from_source, change: stored[0]?.change ?? parse(row.what) }] };
    }).sort((a, b) => a.seq - b.seq || a.id - b.id);
  };
}
/** The details the fact had just before a yes: none when the yes made it, undefined when that is not on record. */
export const hadBefore = ({ undo }: Said, kind: string): Details | undefined => (undo.node === null ? {} : typeof undo.node === "object" ? detailsOfRow({ kind, ...(undo.node as object) }) : undefined);

/** The moves of the joins that stand and brought something to this fact. */
export interface Brought { at: string; moved: ReadonlyArray<{ t: string; id?: number; f?: number; to?: number; c?: number[]; k?: Array<[string, ...unknown[]]> }> }
const COLUMN: Record<string, (typeof FILL_COLUMNS)[number]> = { summary: "summary", level: "fluency_tier", last: "last_practiced_at" };
/** Whether a join gave the fact this detail. */
export const filledBy = (join: Brought, field: string, keyPrint: (key: string) => string): boolean =>
  join.moved.some((entry) =>
    entry.t === "dates" ? (field === "from" && entry.f === 1) || (field === "to" && entry.to === 1)
    : entry.t !== "fill" ? false
    : field in COLUMN ? entry.c!.includes(FILL_COLUMNS.indexOf(COLUMN[field]!))
    : field === "going" ? [keyPrint("end")].some((print) => entry.k!.some(([one]) => one === print))
    : entry.k!.some(([one]) => one === keyPrint(field.replace(/^attr\./, ""))));

const entriesOf = (node: CareerNode): Covered[] => (Array.isArray(node.attributes[OWNER_SAW]) ? (node.attributes[OWNER_SAW] as unknown as Covered[]) : []);
/** The entries whose yes stands: the fact still has the owner's yes, and the one this entry came with was not taken back or forgotten. */
function standing(db: DatabaseSync, node: CareerNode): Covered[] {
  const entries = node.confirmationState === "owner_confirmed" ? entriesOf(node) : [];
  if (!entries.some((one) => one.by)) return entries;
  const yes = db.prepare("SELECT * FROM suggestions WHERE id = ? AND state = 'yes'");
  return entries.filter((one) => { const row = one.by ? (yes.get(one.by) as { accepted_by?: string | null } | undefined) : {}; return row !== undefined && row.accepted_by !== "auto"; });
}
/** What a fact says now of one detail, as far as it was covered. */
const coveredPart = (details: Details, field: string, upTo: number | undefined): string | null => {
  const value = details[field] ?? null;
  return !upTo || value === null ? null : isDate(field) ? value.slice(0, upTo) : value;
};

const coveredBy = (db: DatabaseSync, node: CareerNode, details = detailsOf(node)): Says[] => standing(db, node).map(({ saw }) => Object.fromEntries(Object.keys(saw).map((field) => [field, coveredPart(details, field, saw[field])])));
/** What the yeses that kept it covered of a certificate, one for each: a join that is taken back leaves it (join-held.ts). */
export function entriesCover(db: DatabaseSync, id: number): Says[] {
  const node = getCareerNode(id, { db });
  return node?.kind === "certification" ? coveredBy(db, node) : [];
}
/** What the standing yeses to this fact covered, one for each. An older yes, which kept nothing, covers what has not changed since. */
export function ownerCovers(db: DatabaseSync, node: CareerNode, older: () => { yeses: readonly Said[]; joins: readonly Brought[]; keyPrint: (key: string) => string }): Says[] {
  if (node.confirmationState !== "owner_confirmed") return [];
  const details = detailsOf(node);
  if (node.attributes[OWNER_SAW] !== undefined) return coveredBy(db, node, details);
  const { yeses, joins, keyPrint } = older(), mine = yeses.filter((one) => Number(one.undo.nodeId) === node.id);
  const said = hasTable(db, "owner_yes") ? (db.prepare("SELECT said_at, fluency_tier FROM owner_yes WHERE node_id = ?").get(node.id) as { said_at: string; fluency_tier: string | null } | undefined) : undefined;
  const lastYes = [said?.said_at ?? "", ...mine.filter((one) => !one.auto).map((one) => one.at ?? "")].sort().at(-1)!;
  const covers = (field: string, value: string): boolean => {
    // The level they said yes to is on record by itself.
    if (field === "level" && said) return said.fluency_tier === value;
    if (joins.some((join) => filledBy(join, field, keyPrint) && join.at >= lastYes)) return false;
    let now: string | null = value;
    for (const one of [...mine].reverse()) {
      const had = hadBefore(one, node.kind);
      if (had === undefined) continue;
      // This yes is the last that wrote it: the owner's own, or one of a machine that the owner said yes to later.
      if ((had[field] ?? null) !== now) return !one.auto || (one.at !== null && lastYes > one.at);
      now = had[field] ?? null;
    }
    return true;
  };
  return [Object.fromEntries(Object.entries(details).filter(([field, value]) => value && covers(field, value)))];
}

function keepEntries(db: DatabaseSync, id: number, entries: readonly Covered[], yes = true): void {
  const at = `$.${OWNER_SAW}`;
  // An empty list stays while there is a yes: without it that yes would be taken for an older one.
  if (yes) db.prepare("UPDATE career_nodes SET attributes = json_set(attributes, ?, json(?)) WHERE id = ?").run(at, JSON.stringify(entries.filter((one) => Object.keys(one.saw).length)), id);
  else db.prepare("UPDATE career_nodes SET attributes = json_remove(attributes, ?) WHERE id = ?").run(at, id);
}
/** Keeps what a yes covers, inside the write of that yes. `shown`: what stands on the screen now or is typed, as far as it may be shown. `was`: the details before this yes changed them, which the older entries are about. */
export function keepSaw(db: DatabaseSync, node: CareerNode, by: number, shown: Details, was?: Details): void {
  const saw: Saw = Object.fromEntries(Object.entries(shown).flatMap(([field, value]) => (value ? [[field, isDate(field) ? value.length : 1]] : [])));
  const now = detailsOf(node), entries = !was ? entriesOf(node) : entriesOf(node).map((one) => ({ ...one, saw: Object.fromEntries(Object.entries(one.saw).filter(([field, upTo]) => coveredPart(was, field, upTo) === coveredPart(now, field, upTo))) })), mark = keyPrint(JSON.stringify([node.id, by, entries.map((one) => one.mark)])).slice(0, 12);
  keepEntries(db, node.id, [...entries.filter((one) => one.by !== by), { by, mark, saw }]);
}

/** What the entries covered of these details, for an answer that changes them for as long as it stands (card-questions.ts). Undefined when nothing. */
export function sawOf(db: DatabaseSync, id: number, fields: readonly string[]): Covered[] | undefined {
  const node = getCareerNode(id, { db });
  const kept = (node ? entriesOf(node) : []).map((one) => ({ ...one, saw: Object.fromEntries(Object.entries(one.saw).filter(([field]) => fields.includes(field))) })).filter((one) => Object.keys(one.saw).length);
  return kept.length ? kept : undefined;
}
/** The answer is taken back and the details are what they were: what the yeses that still stand covered of them is covered again. */
export function giveSawBack(db: DatabaseSync, id: number, kept: readonly Covered[] | undefined): void {
  const node = kept && getCareerNode(id, { db });
  if (!node || node.confirmationState !== "owner_confirmed" || node.attributes[OWNER_SAW] === undefined) return;
  const entries = entriesOf(node), back = (one: Covered): Covered => ({ ...one, saw: { ...kept.find((other) => other.mark === one.mark)?.saw, ...one.saw } });
  // In the order they came: an entry that covered nothing else had gone.
  const gone = kept.filter((one) => !entries.some((other) => other.mark === one.mark));
  keepEntries(db, id, [...gone, ...entries.map(back)]);
}

/**
 * Around every write to a twin (`write` in record.ts) and every forget, in the twin and in each backup (`apply` in
 * forget-twin.ts): call it first, and what it gives back last, in the same transaction. An entry ends with its yes, and
 * for each detail when that detail is gone or is another one than it was, whoever changed it.
 */
export function watchOwnerSaw(db: DatabaseSync): () => void {
  // Each step asks once for all of them, and only what changed is looked at: a twin can have thousands, and every write comes by here.
  interface SawRow { id: number; kind: string; confirmation_state: string; attributes: string; print: string }
  const columns = "json_array(name, summary, valid_from, valid_to, last_practiced_at, fluency_tier, confirmation_state, attributes)";
  const rows = db.prepare(`SELECT *, ${columns} AS print FROM career_nodes WHERE instr(attributes, '"${OWNER_SAW}"') > 0 ORDER BY id`);
  const prints = db.prepare(`SELECT id, ${columns} AS print FROM career_nodes WHERE instr(attributes, '"${OWNER_SAW}"') > 0`);
  // A yes to the fact itself has a line of its own among the sources; forgetting one of them takes that yes away too.
  const own = db.prepare("SELECT substr(target, 6) AS id FROM career_evidence WHERE source_kind = 'owner' AND source LIKE 'sosia:fact/%' AND target = 'node:' || substr(source, 12)");
  const saidOf = (): Set<number> => new Set((own.all() as Array<{ id: string }>).map((row) => Number(row.id)));
  const yesNow = (): Set<number> => new Set(hasTable(db, "suggestions") ? (db.prepare("SELECT id FROM suggestions WHERE state = 'yes'").all() as Array<{ id: number }>).map((row) => Number(row.id)) : []);
  const coveredIn = (attributes: unknown): Covered[] => { const list = parse(attributes)[OWNER_SAW]; return Array.isArray(list) ? (list as Covered[]) : []; };
  const was = new Map((prints.all() as Array<{ id: number; print: string }>).map((row) => [Number(row.id), row.print]));
  const saidThen = was.size ? saidOf() : new Set<number>(), yesThen = was.size ? yesNow() : new Set<number>();
  const changes = db.prepare("SELECT total_changes() AS n"), then = (changes.get() as { n: number }).n;
  /** A row as it was, from its print. */
  const stoodAs = (kind: string, print: string): { details: Details; entries: Covered[] } => {
    const [, summary, valid_from, valid_to, last_practiced_at, fluency_tier, , attributes] = JSON.parse(print) as unknown[];
    return { details: detailsOfRow({ kind, summary, valid_from, valid_to, last_practiced_at, fluency_tier, attributes }), entries: coveredIn(attributes) };
  };
  return () => {
    if ((changes.get() as { n: number }).n === then) return;
    const is = prints.all() as Array<{ id: number; print: string }>;
    if (!is.length) return;
    const saidNow = saidOf(), yes = yesNow(), ended = [...yesThen].filter((id) => !yes.has(id));
    const touched = new Set(is.filter((row) => was.get(Number(row.id)) !== row.print || saidThen.has(Number(row.id)) !== saidNow.has(Number(row.id)) || (ended.length > 0 && ended.some((id) => row.print.includes(`\\"by\\":${id},`)))).map((row) => Number(row.id)));
    if (!touched.size) return;
    for (const row of rows.iterate() as Iterable<unknown> as Iterable<SawRow>) {
      const id = Number(row.id);
      if (!touched.has(id)) continue;
      const print = was.get(id), stood = print === undefined ? undefined : stoodAs(row.kind, print), node = getCareerNode(id, { db })!, now = detailsOf(node), had = new Map((stood?.entries ?? []).map((one) => [one.mark, one]));
      const stands = standing(db, node).filter((one) => one.by !== 0 || saidNow.has(id) || (had.has(one.mark) && !saidThen.has(id)));
      const left = stands.map((one): Covered => {
        const before = had.get(one.mark);
        // A detail this write said anew, or put back with an entry from before, has nothing to be compared with.
        const same = (field: string): boolean => !before?.saw[field] || coveredPart(stood!.details, field, one.saw[field]) === coveredPart(now, field, one.saw[field]);
        return { ...one, saw: Object.fromEntries(Object.entries(one.saw).filter(([field, upTo]) => upTo && (now[field] ?? null) !== null && same(field))) };
      }).filter((one) => Object.keys(one.saw).length);
      const confirmed = node.confirmationState === "owner_confirmed";
      if (!confirmed || JSON.stringify(left) !== JSON.stringify(node.attributes[OWNER_SAW])) keepEntries(db, id, left, confirmed);
    }
  };
}
