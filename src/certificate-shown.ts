// Which details of a certificate may be shown while one of its papers is held (rt-104): its giver, number and dates.
// One rule for every reader: a detail is shown only when somebody who may speak says it OF THIS CERTIFICATE. That is
// what a shown source was read to say of it, a passage that is an entry of this certificate and of nothing else, or the
// owner, for what stood on the screen or what they typed when they said yes. When that cannot be told, it is not shown.
import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { certificateNameKey } from "./certificates.ts";
import { type EvidenceHolds, evidenceHolds, evidenceSetAside, heldOnRecord } from "./evidence-held.ts";
import { readWrittenDate } from "./graph/dates.ts";
import { type CareerNode, getCareerNode } from "./graph/index.ts";
import { datesOfRow } from "./graph/store.ts";
import { activeJoinedSources } from "./joined.ts";
import { ownerNames } from "./recording-hold.ts";

export interface CertificateDetails {
  issuer: string | null;
  credentialId: string | null;
  from: string | null;
  to: string | null;
}
export type Says = { [field in keyof CertificateDetails]?: string | null | undefined };
export type Fact = CertificateDetails & { id: number; name: string };

/**
 * The attribute with what the owner's yeses covered, one entry for each yes: WHICH details were shown to them or typed by
 * them, of a date as far as it was said (4, 7 or 10 characters). Never a detail, nor anything made from one. `by` is the
 * suggestion they said yes to, 0 for a yes to the fact itself; `mark` tells two entries apart. Its life is the table
 * "What a yes covered" in docs/ARCHITECTURE.md; whatever ends it goes through watchOwnerSaw().
 */
const OWNER_SAW = "ownerSaw";
type Saw = { [field in keyof CertificateDetails]?: number };
interface Covered { by: number; mark: string; saw: Saw }

const FIELDS = ["issuer", "credentialId", "from", "to"] as const;
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
const parse = (raw: unknown): Record<string, unknown> => {
  try {
    const value = JSON.parse(String(raw)) as unknown;
    return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const written = (value: unknown): string | null => {
  const read = readWrittenDate(value);
  return read && "at" in read ? read.at : null;
};

/** What is on file of a detail, as far as `said` says it too: a year alone gives no month. */
export function agreed(field: keyof CertificateDetails, onFile: string, said: string | null | undefined): string | null {
  if (!said) return null;
  if (field === "issuer") return certificateNameKey(onFile) === certificateNameKey(said) ? onFile : null;
  if (field === "credentialId") return onFile.normalize("NFKC").trim().toLowerCase() === said.normalize("NFKC").trim().toLowerCase() ? onFile : null;
  const at = written(said);
  return at === null ? null : onFile.startsWith(at) ? at : at.startsWith(onFile) ? onFile : null;
}

const DATE = /(?<![\p{L}\p{N}])(?:\d{4}-\d{2}-\d{2}|\d{4}-\d{2}|\d{1,2}\/\d{4}|\d{1,2} [a-z]{3,9}\.? \d{4}|[a-z]{3,9}\.? \d{1,2},? \d{4}|[a-z]{3,9}\.?,? \d{4}|\d{4})(?![\p{L}\p{N}])/giu;
const RANGE = /^\s*(?:[–—-]|to|until|through)\s*$/i;
/** What stands before a date says which one it is; the last such word counts, and a date alone is the one it was earned. */
const ROLE = /\b(?:(expires?|expired|expiry|expiration|until|through|ran out|runs out)|earned|issued|awarded|obtained|completed|passed|granted|given|received|presented|conferred|from)\b/gi;
/** The words an entry may have beside the name, the giver, the number, the dates and the owner's name. Any other word may be about something else. */
const ENTRY_WORDS = new Set(
  ("certification certifications certificates certifies certify that this is has the a an of by from to in on completion passed completed earned obtained received awarded issued granted given " +
    "presented conferred giver issuer date valid until through expires expire expired expiry expiration ran runs out").split(" "),
);
const NUMBER_WORDS = new Set(["number", "no", "id", "credential", "license", "licence"]);

/** Takes every run of these words out of a text, whatever stands between them; null when it has none. */
export function without(part: string, value: string | null): string | null {
  const wanted = value ? certificateNameKey(value).split(" ").filter(Boolean) : [];
  if (!wanted.length) return null;
  const tokens = [...part.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ key: certificateNameKey(m[0]), at: m.index, end: m.index + m[0].length }));
  let left = "", from = 0;
  for (let i = 0; i + wanted.length <= tokens.length; i += 1) {
    if (!wanted.every((word, j) => tokens[i + j]!.key === word)) continue;
    left += `${part.slice(from, tokens[i]!.at)} ; `;
    i += wanted.length - 1;
    from = tokens[i]!.end;
  }
  return from ? left + part.slice(from) : null;
}

/** What a passage says of this certificate: only when it, or a line of it, names this one and has no word that could be about anything else. */
export function entrySays(passage: string, fact: Fact, owners: readonly string[]): Says[] {
  return [...new Set([passage, ...passage.split(/[\r\n;•|]+/)])].flatMap((part): Says[] => {
    let rest = without(part, fact.name);
    if (rest === null) return [];
    const said: Says = {};
    for (const field of ["credentialId", "issuer"] as const) {
      const cut = without(rest, fact[field]);
      if (cut !== null) { said[field] = fact[field]; rest = cut; }
    }
    const dates: Array<{ at: string; end: "from" | "to" }> = [];
    let words = "", done = 0;
    for (const match of rest.matchAll(DATE)) {
      // "passed 2019" has the shape of a month and a year.
      const year = written(match[0]) === null ? /\d{4}$/.exec(match[0]) : null, at = written(year?.[0] ?? match[0]);
      if (at === null) continue;
      const before = rest.slice(done, match.index + (year?.index ?? 0)), last = [...before.matchAll(ROLE)].at(-1);
      const range = dates.length > 0 && RANGE.test(before);
      if (range) dates.at(-1)!.end = "from";
      dates.push({ at, end: range || last?.[1] ? "to" : "from" });
      words += `${before} `;
      done = match.index + match[0].length;
    }
    words += rest.slice(done);
    for (const owner of owners) words = without(words, owner) ?? words;
    const allowed = (word: string): boolean => ENTRY_WORDS.has(word) || (said.credentialId !== undefined && NUMBER_WORDS.has(word));
    if (!certificateNameKey(words).split(" ").filter(Boolean).every(allowed)) return [];
    for (const end of ["from", "to"] as const) {
      const those = dates.filter((date) => date.end === end);
      if (those.length === 1) said[end] = those[0]!.at;
    }
    return [said];
  });
}

/**
 * What each source was read to say in the yeses that stand on these facts, each by itself: never what several said
 * together. `undo`: what the yes wrote, and the row it found.
 */
export const saidOf = (db: DatabaseSync, ids: readonly number[]): Said[] => saidBy(db)(ids);
/** One yes, with what each of its sources said. */
export type Said = { undo: Record<string, unknown>; /** A machine's yes, not the owner's. */ auto: boolean; each: Array<{ source: string; change?: unknown }> };
/** The same, for one reader that asks about many facts. */
export function saidBy(db: DatabaseSync): (ids: readonly number[]) => Said[] {
  if (!hasTable(db, "suggestions")) return () => [];
  const yeses = db.prepare("SELECT * FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') IN (SELECT value FROM json_each(?))");
  return (ids) => (yeses.all(JSON.stringify(ids)) as Array<{ from_source: string; what: string; sources: string | null; undo: string; accepted_by?: string | null }>).map((row) => {
    const stored = JSON.parse(row.sources ?? "[]") as Array<{ source: string; change?: unknown }>, what = parse(row.what);
    const each = stored.length > 1 ? stored : [{ source: stored[0]?.source ?? row.from_source, change: stored[0]?.change ?? what }];
    return { undo: parse(row.undo), auto: row.accepted_by === "auto", each };
  });
}

/** What the shown sources of this certificate were read to say of it. */
function readSays(db: DatabaseSync, ids: readonly number[], shown: ReadonlySet<string>): Says[] {
  return saidOf(db, ids).flatMap(({ each }) =>
    each.flatMap(({ source, change }) => {
      const said = change as (Says & { do?: string; kind?: string }) | undefined;
      return said?.do === "fact" && said.kind === "certification" && shown.has(source) ? [said] : [];
    }),
  );
}

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
const factOf = (node: CareerNode): Fact => ({ id: node.id, name: node.name, issuer: text(node.attributes.issuer), credentialId: text(node.attributes.credentialId), from: node.validFrom, to: node.validTo });

const entriesOf = (node: CareerNode): Covered[] => (Array.isArray(node.attributes[OWNER_SAW]) ? (node.attributes[OWNER_SAW] as unknown as Covered[]) : []);
/** The entries whose yes stands: the fact still has the owner's yes, and the one this entry came with was not taken back or forgotten. */
function standing(db: DatabaseSync, node: CareerNode): Covered[] {
  const entries = node.confirmationState === "owner_confirmed" ? entriesOf(node) : [];
  if (!entries.some((one) => one.by)) return entries;
  const yes = db.prepare("SELECT 1 FROM suggestions WHERE id = ? AND state = 'yes'");
  return entries.filter((one) => !one.by || yes.get(one.by) !== undefined);
}
/** What a fact says now of one detail, as far as it was covered. */
const coveredPart = (fact: CertificateDetails, field: keyof CertificateDetails, upTo: number | undefined): string | null =>
  !upTo ? null : field === "from" || field === "to" ? (fact[field]?.slice(0, upTo) ?? null) : fact[field];

/** What the standing yeses to this certificate covered, one for each. */
export function ownerCovers(db: DatabaseSync, id: number): Says[] {
  const node = getCareerNode(id, { db });
  if (node?.kind !== "certification") return [];
  const fact = factOf(node);
  return standing(db, node).map(({ saw }) => Object.fromEntries(FIELDS.map((field) => [field, coveredPart(fact, field, saw[field])])));
}

export interface ShownDetails extends CertificateDetails {
  /** A source of it is held, so a detail that is missing here is "not shown", never "not on file". */
  held: boolean;
}

export interface ShownReading {
  evHolds: EvidenceHolds;
  aside: ReadonlySet<number>;
}

/**
 * The details of a certificate that may be shown. `also`: what the owner sees or types at this moment. Only a hold that
 * is on record (`heldOnRecord`) takes any away: a source that is not here, or says nothing that can be read, is not held.
 */
export function detailsShown(db: DatabaseSync, fact: Fact, read: ShownReading, also: readonly Says[] = []): ShownDetails {
  const evidence = db.prepare("SELECT id, source, passage, stance FROM career_evidence WHERE target = ? ORDER BY id").all(`node:${fact.id}`) as Array<{ id: number; source: string; passage: string; stance: string | null }>;
  const { issuer, credentialId, from, to } = fact, onFile = { issuer, credentialId, from, to };
  if (!evidence.some((e) => heldOnRecord(read.evHolds, e))) return { ...onFile, held: false };
  const open = evidence.filter((e) => read.evHolds(e) === null && !read.aside.has(Number(e.id)) && e.stance !== "denies"), owners = ownerNames(db);
  // A certificate that was joined into this one brought its sources along, and a yes of its own.
  const ids = [fact.id, ...activeJoinedSources(db, fact.id)];
  const says = [...also, ...ids.flatMap((id) => ownerCovers(db, id)), ...readSays(db, ids, new Set(open.map((e) => e.source))), ...open.flatMap((e) => entrySays(e.passage, fact, owners))];
  const shown: ShownDetails = { issuer: null, credentialId: null, from: null, to: null, held: true };
  for (const field of FIELDS) {
    const value = onFile[field];
    if (value !== null) shown[field] = says.map((one) => agreed(field, value, one[field])).reduce((best, one) => (one !== null && one.length > (best?.length ?? 0) ? one : best), null);
  }
  return shown;
}

/** detailsShown() for certificates on file. For one read, as `evidenceHolds`. */
export function certificatesShown(db: DatabaseSync, read: ShownReading = { evHolds: evidenceHolds(db), aside: evidenceSetAside(db) }): (node: CareerNode) => ShownDetails {
  return (node) => detailsShown(db, factOf(node), read);
}

function keepEntries(db: DatabaseSync, id: number, entries: readonly Covered[]): void {
  const left = entries.filter((one) => Object.keys(one.saw).length), at = `$.${OWNER_SAW}`;
  // Nothing covered leaves nothing behind, not even an empty list.
  if (left.length) db.prepare("UPDATE career_nodes SET attributes = json_set(attributes, ?, json(?)) WHERE id = ?").run(at, JSON.stringify(left), id);
  else db.prepare("UPDATE career_nodes SET attributes = json_remove(attributes, ?) WHERE id = ?").run(at, id);
}

/**
 * Keeps what a yes of the owner to a certificate covers, inside the write of that yes: the details that are shown now,
 * and those of `also`. What is held back now is not in it, so it stays "not shown" after the yes, until its paper is let
 * go. `by`: the suggestion they said yes to, 0 for the fact itself.
 */
export function keepWhatOwnerSaw(db: DatabaseSync, id: number, by: number, also: readonly Says[] = []): void {
  const node = getCareerNode(id, { db });
  if (node?.kind !== "certification") return;
  const shown = detailsShown(db, factOf(node), { evHolds: evidenceHolds(db), aside: evidenceSetAside(db) }, also);
  const saw: Saw = {};
  for (const field of FIELDS) if (shown[field] !== null) saw[field] = field === "from" || field === "to" ? shown[field].length : 1;
  keepEntries(db, id, [...entriesOf(node).filter((one) => one.by !== by), { by, mark: randomBytes(6).toString("hex"), saw }]);
}

/**
 * Around every write to a twin (`write` in record.ts) and every forget, in the twin and in each backup (`apply` in
 * forget-twin.ts): call it first, and what it gives back last, in the same transaction. An entry ends with its yes, and
 * for each detail when that detail is gone or is another one than it was, whoever changed it.
 */
export function watchOwnerSaw(db: DatabaseSync): () => void {
  // Each step asks once for all of them, and only what changed is looked at: a twin can have hundreds, and every write comes by here.
  interface SawRow { id: number; name: string; valid_from: string | null; valid_to: string | null; confirmation_state: string; attributes: string }
  const rows = db.prepare("SELECT id, name, valid_from, valid_to, confirmation_state, attributes FROM career_nodes WHERE kind = 'certification' AND json_type(attributes, ?) IS NOT NULL ORDER BY id");
  const read = (): SawRow[] => rows.all(`$.${OWNER_SAW}`) as unknown as SawRow[];
  // A yes to the fact itself has a line of its own among the sources; forgetting one of them takes that yes away too.
  const own = db.prepare("SELECT value AS id FROM json_each(?) WHERE EXISTS (SELECT 1 FROM career_evidence WHERE target = 'node:' || value AND source = 'sosia:fact/' || value AND source_kind = 'owner')");
  const saidOf = (all: readonly SawRow[]): Set<number> => new Set(!all.length ? [] : (own.all(JSON.stringify(all.map((row) => row.id))) as Array<{ id: number }>).map((row) => row.id));
  const coveredIn = (row: SawRow): Covered[] => { const list = parse(row.attributes)[OWNER_SAW]; return Array.isArray(list) ? (list as Covered[]) : []; };
  const was = new Map(read().map((row) => [row.id, row])), saidThen = saidOf([...was.values()]);
  return () => {
    const is = read();
    if (!is.length) return;
    const saidNow = saidOf(is), entries = is.flatMap((row) => coveredIn(row).map(({ by }) => [row.id, by] as const)).filter(([, by]) => by !== 0);
    const ended = new Set(!entries.length ? [] : (db.prepare("SELECT value AS id FROM json_each(?) WHERE NOT EXISTS (SELECT 1 FROM suggestions WHERE id = value AND state = 'yes')").all(JSON.stringify([...new Set(entries.map(([, by]) => by))])) as Array<{ id: number }>).map((row) => row.id));
    const touched = new Set(entries.filter(([, by]) => ended.has(by)).map(([id]) => id));
    for (const row of is) {
      const then = was.get(row.id);
      if (then && !touched.has(row.id) && saidThen.has(row.id) === saidNow.has(row.id) && (["name", "valid_from", "valid_to", "confirmation_state", "attributes"] as const).every((column) => then[column] === row[column])) continue;
      const node = getCareerNode(row.id, { db })!, now = factOf(node), had = new Map((then ? coveredIn(then) : []).map((one) => [one.mark, one])), stood = then && detailsOf(then);
      const stands = standing(db, node).filter((one) => one.by !== 0 || saidNow.has(node.id) || (had.has(one.mark) && !saidThen.has(node.id)));
      const left = stands.map((one): Covered => {
        const before = had.get(one.mark);
        // A detail this write said anew, or put back with an entry from before, has nothing to be compared with.
        const same = (field: keyof CertificateDetails): boolean => !before?.saw[field] || coveredPart(stood!, field, one.saw[field]) === coveredPart(now, field, one.saw[field]);
        return { ...one, saw: Object.fromEntries(FIELDS.flatMap((field) => (one.saw[field] && now[field] !== null && same(field) ? [[field, one.saw[field]]] : []))) };
      });
      if (JSON.stringify(left) !== JSON.stringify(node.attributes[OWNER_SAW])) keepEntries(db, node.id, left);
    }
  };
}
/** The details of a certificate by its row alone. */
function detailsOf(row: { id: number; valid_from: string | null; valid_to: string | null; attributes: string }): CertificateDetails {
  const { issuer, credentialId } = parse(row.attributes), { from, to } = datesOfRow({ ...row, kind: "certification" }, () => false);
  return { issuer: text(issuer), credentialId: text(credentialId), from, to };
}
