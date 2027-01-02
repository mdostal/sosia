import { CHECKED_SOURCES } from "./recordings.ts";
import { certificateNameKey } from "./certificates.ts";
import { certificateIdentity, employerOf, factChoices, factIdentities, factMatches, matchingFact, sameSuggestionIdentity } from "./suggestion-identity.ts";
// The owner's own reads: everything in the twin, a page at a time. For the
// owner's eyes only. Never offered through src/mcp.ts or to a model. All of
// it only reads. A held piece shows its link, date and reason. Its words come
// back only when the owner asks for them on purpose (`show`).
import type { DatabaseSync } from "node:sqlite";

import { linkedCertificatesFor, type LinkedCertificate } from "./linked-certificates.ts";
import { careerNodeKey, computeFreshness, getCareerNode, getCareerNodes, lifeOf, lifeWords, practiceSpan, type CareerEvidence, type CareerNode, type CareerNodeKind, type ConfirmationState, type FluencyTier, type FactDates, type Freshness, type LifeMark } from "./graph/index.ts";
import { evidenceHolds, evidenceSetAside, originOf, type EvidenceHolds, type Origin } from "./held.ts";
import { getMeta, WAITING_NOT_TIED } from "./home.ts";
import { type HiddenFacts, hiddenFacts } from "./hidden-facts.ts";
import { choicesOf, metadataOf } from "./index-recordings.ts";
import { INTERVIEW } from "./interview/kept.ts";
import { changeKey, KeptChangeSchema, DOCUMENT, levelAfterTest, levelOnFile, saidFreely, sourcesOf, yesWill, type Change, type SuggestionRow, type SuggestionSource } from "./record.ts";
import { EPISODE, GONE, ownerNames, recordingOf, sourceHolds, speakersIn, type EpisodeRow, type Holds } from "./recording-hold.ts";
import { quietTurns } from "./interview/quiet.ts";
import { heldDrops } from "./join-held.ts";
import { edgesShown, factHidden, statesFor, type PieceState, type Stated } from "./state.ts";
import { facetsOfHeld } from "./waiting-facets.ts";
import { open, clock, deniedFacts, levelsNotConfirmed, PROOF_MEANS, standings, type Level, type Proof, type Standing } from "./twin.ts";

/** A page of a list. Pass `next` back as `after` for the page after it; null means this was the last. */
export interface Page<T> {
  items: T[];
  next: string | null;
}
interface Paging {
  after?: string;
  limit?: number;
}


const limitOf = (limit: number | undefined): number => Math.min(Math.max(Math.trunc(limit ?? 50), 1), 200);
/** Pages go by id, so a page never repeats or skips a row, whatever is filtered. */
function afterOf(after: string | undefined): number {
  if (after === undefined) return 0;
  if (!/^\d+$/.test(after)) throw new Error(`Not a cursor from this list: ${after}`);
  return Number(after);
}
function page<T>(rows: T[], limit: number, idOf: (row: T) => number): Page<T> {
  const items = rows.slice(0, limit);
  return { items, next: rows.length > limit ? String(idOf(items[items.length - 1]!)) : null };
}

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
const idOfLink = (value: number | string, kind: "fact" | "recording"): number | null => {
  if (typeof value === "number") return Number.isInteger(value) ? value : null;
  const match = new RegExp(`^sosia:${kind}/(\\d+)$`).exec(value.trim());
  return match ? Number(match[1]) : null;
};
const like = (text: string): string => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export interface FactRow {
  certificates?: LinkedCertificate[];
  /** Present only for a certificate; missing metadata remains unknown. */
  certificate?: { issuer: string | null; credentialId: string | null };
  link: string;
  kind: CareerNodeKind;
  name: string;
  summary: string | null;
  level: Level | null;
  /** A level from another fact the owner said is this one. Their yes did not name it. */
  levelNotConfirmed?: Level;
  confirmation: ConfirmationState;
  confirmed: boolean;
  saidByGigradar: boolean;
  withdrawn: boolean;
  validFrom: string | null;
  validTo: string | null;
  /** "ongoing" only when the source says so; "unknown" when no end is on file. */
  end: FactDates["end"];
  /** True when a date here was read from the source's own words ("Mar 2019"), not stored. */
  datesRead: boolean;
  /** The employers this role was at or this project belongs to, by links that still hold. */
  employers: string[];
  /** The state of each employer link, in the same order as `employers`. */
  employerStates: PieceState[];
  lastPracticedAt: string | null;
  /** How far it stands, as prove() says it: proof, what that proof means and the answer. Never one number. */
  proof: Proof;
  proofMeans: string;
  answer: Standing["answer"];
  /** Computed on read; a null score is unknown, never forgotten. */
  fresh: Freshness;
  /** Evidence on the fact itself that may be shown, and how many pieces are held. */
  evidence: number;
  held: number;
  /** The owner's mark, or null when not said. Never guessed. */
  life: LifeMark | null;
  lifeWords: string;
  /** Years from what was done, or the owner's own word. Null when not on file. A job title does not set this. */
  years: number | null;
  practiceWords: string | null;
}

const EMPLOYER_STATE_RANK: Record<PieceState, number> = { yes: 4, gigradar: 3, taken_in: 2, waits: 1, denied: 0, held: 0 };

/** The employers of each fact, in one read, each with its state. A withdrawn, held or denied link names nobody. */
function employersOf(
  db: DatabaseSync,
  ids: number[],
  shows: (edgeId: number) => boolean,
  states: (piece: { edgeId: number }) => Stated,
): Map<number, Array<{ name: string; state: PieceState }>> {
  const found = new Map<number, Array<{ name: string; state: PieceState }>>();
  if (!ids.length) return found;
  const rows = db
    .prepare(
      `SELECT e.id AS edge, e.from_id AS id, n.name FROM career_edges e JOIN career_nodes n ON n.id = e.to_id
       WHERE e.from_id IN (SELECT value FROM json_each(?)) AND e.relation IN ('role_at', 'part_of') AND n.kind = 'employer' AND e.invalidated_at IS NULL AND n.invalidated_at IS NULL
       ORDER BY e.id`,
    )
    .all(JSON.stringify(ids)) as Array<{ edge: number; id: number; name: string }>;
  for (const { edge, id, name } of rows) {
    if (!shows(edge)) continue;
    const { state } = states({ edgeId: edge });
    const list = found.get(id);
    const existing = list?.find((entry) => entry.name === name);
    if (existing) {
      if (EMPLOYER_STATE_RANK[state] > EMPLOYER_STATE_RANK[existing.state]) existing.state = state;
      continue;
    }
    if (list) list.push({ name, state });
    else found.set(id, [{ name, state }]);
  }
  return found;
}

/** Every fact, withdrawn ones too, marked. `waiting`: current facts without the owner's yes that the owner has not denied. `text`: in the name or summary. */
export function listFacts(db: DatabaseSync, opts: Paging & { kind?: CareerNodeKind | CareerNodeKind[]; waiting?: boolean; text?: string } = {}): Page<FactRow> {
  const limit = limitOf(opts.limit);
  const source = sourceHolds(db), states = statesFor(db, source);
  const where = ["n.id > ?"];
  const args: Array<string | number> = [afterOf(opts.after)];
  // One kind, or several: Record's last tab browses every kind no other tab shows (PANT-4042).
  const kinds = opts.kind === undefined ? [] : [opts.kind].flat();
  if (kinds.length) {
    where.push(`n.kind IN (${kinds.map(() => "?").join(", ")})`);
    args.push(...kinds);
  }
  if (opts.waiting) {
    // A fact the owner denied has its answer, a no (PANT-4037), and one a pass took in does not wait either (rt-27b; a GigRadar fact keeps waiting).
    const autoIdSet = new Set<number>();
    if (hasTable(db, "auto_accepts")) {
      for (const row of db.prepare("SELECT DISTINCT CAST(substr(target, 6) AS INTEGER) AS id FROM auto_accepts WHERE state = 'active' AND target LIKE 'node:%'").all() as Array<{ id: number }>) {
        autoIdSet.add(Number(row.id));
      }
    }
    if (
      hasTable(db, "suggestions") &&
      Boolean(db.prepare("SELECT 1 FROM pragma_table_info('suggestions') WHERE name = 'accepted_by'").get())
    ) {
      for (const row of db
        .prepare("SELECT DISTINCT json_extract(undo, '$.madeEmployer.id') AS id FROM suggestions WHERE state = 'yes' AND accepted_by = 'auto' AND undo IS NOT NULL AND json_extract(undo, '$.madeEmployer.id') IS NOT NULL")
        .all() as Array<{ id: number }>) {
        autoIdSet.add(Number(row.id));
      }
    }
    const autoIds = [...autoIdSet];
    const answeredByPass = autoIds.length ? autoIds.filter((id) => states({ nodeId: id }).state === "taken_in") : [];
    where.push("n.invalidated_at IS NULL AND n.confirmation_state <> 'owner_confirmed' AND n.id NOT IN (SELECT value FROM json_each(?))");
    args.push(JSON.stringify([...deniedFacts(db), ...answeredByPass]));
  }
  if (opts.text?.trim()) {
    where.push("(n.name LIKE ? ESCAPE '\\' OR COALESCE(n.summary, '') LIKE ? ESCAPE '\\' OR (n.kind = 'certification' AND COALESCE(json_extract(n.attributes, '$.issuer'), '') LIKE ? ESCAPE '\\'))");
    args.push(like(opts.text.trim()), like(opts.text.trim()), like(opts.text.trim()));
  }
  type RawFactRow = {
    id: number;
    kind: CareerNodeKind;
    name: string;
    summary: string | null;
    fluency_tier: FluencyTier | null;
    confirmation_state: ConfirmationState;
    invalidated_at: string | null;
    last_practiced_at: string | null;
  };
  const rows: RawFactRow[] = [];
  let away: Set<number> | undefined;
  for (const row of db
    .prepare(
      `SELECT n.id, n.kind, n.name, n.summary, n.fluency_tier, n.confirmation_state, n.invalidated_at, n.last_practiced_at
       FROM career_nodes n WHERE ${where.join(" AND ")} ORDER BY n.id`,
    )
    .iterate(...args) as Iterable<RawFactRow>) {
    if (factHidden(states, Number(row.id)) || (row.invalidated_at !== null && (away ??= heldDrops(db, source)).has(Number(row.id)))) continue;
    rows.push(row);
    if (rows.length > limit) break;
  }
  const holds = evidenceHolds(db, source), pieces = db.prepare("SELECT id, source FROM career_evidence WHERE target = ?");
  const nodes = getCareerNodes(rows.slice(0, limit).map((row) => row.id), { db });
  const nodeOf = new Map(nodes.map((node) => [node.id, node]));
  const standing = standings(db, nodes, source);
  const now = new Date();
  const shows = edgesShown(db, "owner", undefined, states), employers = employersOf(db, nodes.map((node) => node.id), shows, states);
  const certificates = linkedCertificatesFor(db, nodes.map(node => node.id));
  const pieceDates = new Map<number, Array<{ from: string | null; to: string | null }>>();
  if (nodes.length) {
    const ids = JSON.stringify(nodes.map(n => n.id));
    const dated = [
      ...db.prepare(`SELECT e.id AS edge, e.from_id AS id, o.valid_from AS from_at, o.valid_to AS to_at FROM career_edges e JOIN career_nodes o ON o.id = e.to_id
        WHERE e.from_id IN (SELECT value FROM json_each(?)) AND e.relation IN ('practiced_in', 'learned_in') AND o.kind IN ('project', 'coursework', 'education', 'milestone') AND e.invalidated_at IS NULL AND o.invalidated_at IS NULL`).all(ids) as Array<{ edge: number; id: number; from_at: string | null; to_at: string | null }>,
      ...db.prepare(`SELECT e.id AS edge, e.to_id AS id, o.valid_from AS from_at, o.valid_to AS to_at FROM career_edges e JOIN career_nodes o ON o.id = e.from_id
        WHERE e.to_id IN (SELECT value FROM json_each(?)) AND e.relation = 'uses_skill' AND o.kind = 'project' AND e.invalidated_at IS NULL AND o.invalidated_at IS NULL`).all(ids) as Array<{ edge: number; id: number; from_at: string | null; to_at: string | null }>,
    ];
    // Only the owner's yes or GigRadar's own record adds years (D25, D68); taken-in, waiting, held and denied edges are left out.
    for (const row of dated) {
      if (!shows(row.edge)) continue;
      const { state } = states({ edgeId: row.edge });
      if (state === "yes" || state === "gigradar") pieceDates.set(row.id, [...(pieceDates.get(row.id) ?? []), { from: row.from_at, to: row.to_at }]);
    }
  }
  const unsaid = levelsNotConfirmed(db, nodeOf.keys());
  const facts = rows.map((row) => {
    const stands = standing.get(row.id);
    const node = nodeOf.get(row.id);
    const proof = stands?.proof ?? 0;
    const evidence = pieces.all(`node:${row.id}`) as Array<{ id: number; source: string }>, held = evidence.filter((piece) => holds(piece) !== null).length;
    const employerEntries = employers.get(row.id) ?? [];
    return {
      link: `sosia:fact/${row.id}`,
      kind: row.kind,
      name: row.name,
      summary: row.summary,
      // The level that stands, as prove() gives it: not one that was only proposed since, and none for a withdrawn fact.
      level: stands?.level ?? null,
      ...(unsaid.has(row.id) ? { levelNotConfirmed: unsaid.get(row.id)! } : {}),
      confirmation: row.confirmation_state,
      confirmed: row.confirmation_state === "owner_confirmed",
      saidByGigradar: row.confirmation_state !== "owner_confirmed" && db.prepare("SELECT 1 FROM piece_origin WHERE piece = ? AND program = 'gigradar' AND said_yes = 1").get(`sosia:fact/${row.id}`) !== undefined,
      withdrawn: row.invalidated_at !== null,
      validFrom: node?.validFrom ?? null,
      validTo: node?.validTo ?? null,
      end: node?.end ?? "unknown",
      datesRead: node?.datesRead ?? false,
      ...(row.kind === "certification" ? { certificate: { issuer: typeof node?.attributes.issuer === "string" ? node.attributes.issuer : null, credentialId: typeof node?.attributes.credentialId === "string" ? node.attributes.credentialId : null } } : {}),
      certificates: (certificates.get(row.id) ?? []),
      employers: employerEntries.map((entry) => entry.name),
      employerStates: employerEntries.map((entry) => entry.state),
      lastPracticedAt: row.last_practiced_at,
      proof,
      proofMeans: PROOF_MEANS[proof],
      answer: stands?.answer ?? (row.invalidated_at ? "withdrawn" : "not proven yet"),
      fresh: computeFreshness({ fluencyTier: row.fluency_tier, lastPracticedAt: row.last_practiced_at, validTo: node?.validTo ?? null }, now),
      evidence: evidence.length - held + (certificates.get(row.id) ?? []).length,
      held,
      life: lifeOf(node?.attributes),
      lifeWords: lifeWords(lifeOf(node?.attributes)),
      ...((mark) => ({ years: mark.years, practiceWords: mark.words }))(practiceSpan({ validFrom: node?.validFrom ?? null, validTo: node?.validTo ?? null, lastPracticedAt: row.last_practiced_at, attributes: node?.attributes ?? {} }, pieceDates.get(row.id) ?? [], now.toISOString())),
    };
  });
  return page(facts, limit, (fact) => Number(fact.link.split("/")[1]));
}

export interface EvidenceRow {
  link: string;
  /** The fact it hangs on (also through a version or a link of it), or its raw target. */
  fact: string;
  from: CareerEvidence["sourceKind"];
  date: string;
  /** Why it is held, or null. A held piece gives no source, origin or words. */
  held: string | null;
  source: string | null;
  origin: Origin | null;
  says: string | null;
  stance: CareerEvidence["stance"];
  ownerConfirmed: boolean;
}

/** Every piece of evidence. `fact`: only what hangs on that fact, its versions or its links. */
export function listEvidence(db: DatabaseSync, opts: Paging & { fact?: number | string } = {}): Page<EvidenceRow> {
  const limit = limitOf(opts.limit);
  const where = ["e.id > ?"];
  const args: Array<string | number> = [afterOf(opts.after)];
  if (opts.fact !== undefined) {
    const id = idOfLink(opts.fact, "fact");
    if (id === null) throw new Error(`Not a fact link: ${String(opts.fact)}`);
    // Bound as text: node:sqlite binds a number as REAL, and 'node:' || 9 is 'node:9.0'.
    where.push(`(e.target = 'node:' || ?
      OR e.target IN (SELECT 'version:' || v.id FROM career_skill_versions v WHERE v.skill_id = ?)
      OR e.target IN (SELECT 'edge:' || g.id FROM career_edges g WHERE g.from_id = ? OR g.to_id = ?))`);
    args.push(String(id), id, id, id);
    // An edge that is held says nothing here either, not even that a piece of it waits.
    const shows = edgesShown(db, "owner");
    const away = (db.prepare("SELECT id FROM career_edges WHERE from_id = ? OR to_id = ?").all(id, id) as Array<{ id: number }>).filter((edge) => !shows(edge.id)).map((edge) => `edge:${edge.id}`);
    where.push("e.target NOT IN (SELECT value FROM json_each(?))");
    args.push(JSON.stringify(away));
  }
  const rows = db.prepare(`SELECT e.* FROM career_evidence e WHERE ${where.join(" AND ")} ORDER BY e.id LIMIT ?`).all(...args, limit + 1) as Array<{
    id: number;
    target: string;
    source_kind: CareerEvidence["sourceKind"];
    source: string;
    passage: string;
    owner_confirmed: number;
    stance?: CareerEvidence["stance"];
    created_at: string;
  }>;
  const factOf = (target: string): string => {
    const [kind, raw] = target.split(":");
    const id = Number(raw);
    if (kind === "node") return `sosia:fact/${id}`;
    if (kind === "version") {
      const row = db.prepare("SELECT skill_id FROM career_skill_versions WHERE id = ?").get(id) as { skill_id: number } | undefined;
      if (row) return `sosia:fact/${row.skill_id}`;
    }
    if (kind === "edge") {
      // Only which fact a piece belongs to: a held one is listed without its words, and nothing says that it is of an edge.
      const row = db.prepare("SELECT from_id FROM career_edges WHERE id = ?").get(id) as { from_id: number } | undefined;
      if (row) return `sosia:fact/${row.from_id}`;
    }
    return target;
  };
  const holds = evidenceHolds(db);
  const items = rows.map((row): EvidenceRow => {
    const held = holds(row);
    return {
      link: `sosia:evidence/${row.id}`,
      fact: factOf(row.target),
      from: row.source_kind,
      date: row.created_at,
      held,
      source: held ? null : row.source,
      origin: held ? null : originOf(db, { source: row.source, sourceKind: row.source_kind }),
      says: held ? null : row.passage,
      stance: row.stance ?? null,
      ownerConfirmed: row.owner_confirmed === 1,
    };
  });
  return page(items, limit, (row) => Number(row.link.split("/")[1]));
}

const urlOf = (metadata: string): string | null => {
  try {
    const url = (JSON.parse(metadata) as { url?: unknown }).url;
    return typeof url === "string" ? url : null;
  } catch {
    return null;
  }
};

export type RecordingRow =
  | { link: string; source: string; date: string; held: string; /** How many facts show nowhere while it is held. */ hiddenFacts: number }
  | { link: string; source: string; date: string; held: null; title: string; url: string | null; turns: number; ownTurns: number };

/** Every recording, from every source. A held one gives its link, date and reason only; its title can be the private part. */
export function listRecordings(db: DatabaseSync, opts: Paging & { held?: boolean } = {}): Page<RecordingRow> {
  const limit = limitOf(opts.limit);
  if (!hasTable(db, "episodes")) return { items: [], next: null };
  let names: string[] | null = null;
  const lazyNames = () => (names ??= ownerNames(db));
  const items: RecordingRow[] = [];
  let hidden: HiddenFacts | undefined;
  let more = false;
  for (const row of db.prepare(`${EPISODE} WHERE id > ? ORDER BY id`).iterate(afterOf(opts.after)) as Iterable<EpisodeRow>) {
    const { turns, held } = recordingOf(db, row, lazyNames);
    if (opts.held !== undefined && opts.held !== (held !== null)) continue;
    if (items.length === limit) {
      more = true;
      break;
    }
    const base = { link: `sosia:recording/${row.id}`, source: row.source, date: row.occurred_at };
    items.push(held ? { ...base, held, hiddenFacts: (hidden ??= hiddenFacts(db)).by.get(base.link) ?? 0 } : { ...base, held: null, title: row.title, url: urlOf(row.metadata), turns: turns.length, ownTurns: turns.filter((turn) => turn.own).length });
  }
  return { items, next: more ? items[items.length - 1]!.link.split("/")[1]! : null };
}

export interface RecordingTurn {
  link: string;
  at: string | null;
  speaker: string;
  owner: boolean;
  text: string;
}
/** What the page needs for the owner to decide. */
export interface RecordingChoice {
  /** How many facts show nowhere while it is held. */
  hiddenFacts: number;
  /** False in a copy of another program's twin: nothing can be decided here. */
  canChange: boolean;
  /** The owner said it is not private, or holds it. */
  released: boolean;
  heldByOwner: boolean;
  /** Whether the twin searches recordings from this program at all: the words of one it did not take in itself are not in the index. */
  searched: boolean;
}
export type Recording = RecordingChoice & (
  | { link: string; source: string; date: string; held: string; turns: null }
  | { link: string; source: string; date: string; held: string | null; title: string; url: string | null; turns: RecordingTurn[]; text?: string; localMedia?: boolean; /** Who speaks in it. An interview has nobody to name. */ speakers: Array<{ name: string; owner: boolean; /** The owner said so here, and can say otherwise. */ said: boolean }> }
);

/**
 * A whole recording, every turn. A held one opens to its link, date and
 * reason, unless the owner asks to see it (`show`), and then its words come
 * back as well. A recording without a transcript gives its text.
 */
export function readRecording(db: DatabaseSync, id: number | string, opts: { show?: boolean } = {}): Recording | null {
  const recordingId = idOfLink(id, "recording");
  if (recordingId === null) throw new Error(`Not a recording link: ${String(id)}`);
  if (!hasTable(db, "episodes")) return null;
  const row = db.prepare(`${EPISODE} WHERE id = ?`).get(recordingId) as EpisodeRow | undefined;
  if (!row) return null;
  const { turns, held } = recordingOf(db, row, () => ownerNames(db));
  const link = `sosia:recording/${row.id}`;
  const said = choicesOf(row.metadata), choice: RecordingChoice = { hiddenFacts: held ? (hiddenFacts(db).by.get(link) ?? 0) : 0, canChange: getMeta(db, "mode") === "own", released: said.notPrivate === true, heldByOwner: said.heldByOwner === true, searched: (CHECKED_SOURCES as readonly string[]).includes(row.source) };
  if (held && !opts.show) return { link, source: row.source, date: row.occurred_at, held, turns: null, ...choice };
  const quiet = quietTurns(db, Number(row.id));
  return {
    link,
    source: row.source,
    date: row.occurred_at,
    held,
    title: row.title,
    url: urlOf(row.metadata),
    turns: turns.filter((turn) => !quiet.has(turn.seq)).map((turn) => ({ link: `${link}#turn=${turn.seq}`, at: turn.atSeconds === null ? null : clock(turn.atSeconds), speaker: turn.speaker, owner: turn.own, text: turn.text })),
    ...(turns.length ? {} : { text: row.body }),
    ...(metadataOf(row.metadata).localMedia === true ? { localMedia: true } : {}),
    speakers: row.source === INTERVIEW ? [] : speakersIn(db, Number(row.id)).map((one) => ({ ...one, said: said.ownerSpeakers?.includes(one.name) === true })),
    ...choice,
  };
}

/** One thing on file or waiting that says the opposite of a suggestion. */
export interface AgainstRow {
  /** `sosia:evidence/<id>` for evidence on file, `sosia:suggestion/<id>` for another waiting suggestion. */
  link: string;
  /** The suggestion's id, when it is one; the owner can pick it instead. */
  suggestion: number | null;
  /** Where it comes from, to open; null when held. */
  source: string | null;
  /** That source as the owner reads it, a document's name and line; null when it has none. */
  sourceName: string | null;
  says: string | null;
  held: string | null;
  stance: "affirms" | "denies";
}

export interface WaitingRow {
  matches?: Array<{link:string;name:string;employer:string|null;from:string|null;to:string|null;summary?:string|null;confirmed?:boolean}>;
  existing?: { confirmed?: boolean; name: string; employer?: string | null; summary: string | null; from: string | null; to: string | null };
  sources?: Array<{ change?: Change; source: string; passage: string | null; place: string | null; held: string | null; sourceName: string | null }>;
  id: number;
  /** "suggestion": the owner can say yes or no here. "proposal": it came with an import, and only waits. */
  type: "suggestion" | "proposal";
  link: string;
  kind: string;
  /** null when it came from a held recording: the suggestion can repeat what is held. */
  label: string | null;
  date: string;
  from: string | null;
  /** Where it came from as the owner reads it: a document's name and line ("notes.txt, line 1"); null when it has none. */
  fromName: string | null;
  held: string | null;
  /** The words it was read from, null when held. Always null for a proposal. */
  passage: string | null;
  place: string | null;
  /** What a yes would write; null for a proposal, or when held. */
  change: Change | null;
  /** What says the opposite: evidence on file that still counts, and other waiting suggestions. Empty when nothing does. */
  against: AgainstRow[];
}

/** A document source by its name and line, or slide, as the owner reads it; null for anything else, or a document no longer here. */
export const sourceNameOf = (db: DatabaseSync, source: string | null): string | null => sourceNames(db)(source);
/** sourceNameOf() for the many sources of one read. Never keep it longer: a document can go. */
export function sourceNames(db: DatabaseSync): (source: string | null) => string | null {
  const known = new Map<number, string | null>(), holds = sourceHolds(db), read = hasTable(db, "documents") ? db.prepare("SELECT name FROM documents WHERE id = ?") : null;
  return (source) => {
    const document = source === null ? null : DOCUMENT.exec(source);
    if (!document || !read) return null;
    const id = Number(document[1]);
    if (!known.has(id)) known.set(id, holds(source!) === null ? (read.get(id) as { name: string } | undefined)?.name ?? null : null);
    const name = known.get(id)!;
    return name === null || document[2] === undefined ? name : `${name}, ${document[0].includes("#slide=") ? "slide" : "line"} ${document[2]}`;
  };
}
const denies = (change: Change): boolean => change.do === "evidence" && change.stance === "denies";
/** What a yes to a test does to the level on file. When the owner still has to say which fact it is, that level is not known yet. */
function testWords(db: DatabaseSync, change: Extract<Change, { do: "test" }>, key: string | null, unclear: boolean): string {
  if (unclear) return `${change.name}: a test was passed at ${change.level} level; it never lowers the level`;
  const onFile = levelOnFile(db, change.kind, key);
  return `${change.name}: ${yesWill(onFile, levelAfterTest(onFile, change.level), [change.level])}`;
}
const wording = (change: Change): string =>
  change.do === "tie"
    ? `${change.name} and ${change.to.name}`
    : change.do === "facet"
      ? `${change.name}, ${change.facet}`
      : change.do === "level"
        ? `${change.name}, at ${change.level} level`
        : change.do === "evidence"
          ? (change.stance === "denies" ? `Not ${change.name}` : change.name)
          : change.name;

const CARD_FACT_KINDS = "'employer', 'role', 'project', 'outcome', 'client', 'certification'";
const TIE_NEAR_KINDS = "'skill', 'concept', 'methodology'";

/** Matches SQLite `kind || ':' || lower(trim(name))` (ASCII spaces trimmed, ASCII letters lowercased). */
export const nearFactKey = (kind: string, name: string): string =>
  `${kind}:${name.replace(/^ +| +$/g, "").replace(/[A-Z]/g, (c) => c.toLowerCase())}`;

/**
 * One shared SQL condition for what Waiting counts and lists (rt-63): leaves out ties,
 * facts of a kind that career cards take, and (via `waitingListWhere`) any skill, concept
 * or methodology named by a free (unheld) waiting tie. Plain skills without a free tie,
 * levels, tests and evidence stay rows.
 */
export const WAITING_FOR_LIST = `${WAITING_NOT_TIED}
  AND NOT (json_extract(what, '$.do') = 'fact' AND json_extract(what, '$.kind') IN (${CARD_FACT_KINDS}))`;

/**
 * Near-end keys (`kind:lower(trim(name))`) of every free (unheld) waiting tie whose near end is
 * a skill, concept or methodology. Uses `sourceHolds` with the same multi-source rule as
 * `saidFreely`, so a held paper (including copies/duplicates) or held recording never hides a
 * free waiting skill from Waiting or leaks its presence.
 */
function freeWaitingTieNearKeys(db: DatabaseSync, holds: Holds): string[] {
  const rows = db
    .prepare(
      `SELECT from_source, sources, what
       FROM suggestions
       WHERE state = 'waiting'
         AND json_extract(what, '$.do') = 'tie'
         AND json_extract(what, '$.kind') IN (${TIE_NEAR_KINDS})`,
    )
    .all() as Array<{ from_source: string; sources: string | null; what: string }>;
  const keys = new Set<string>();
  for (const row of rows) {
    let raw: { kind?: unknown; name?: unknown };
    try {
      raw = JSON.parse(row.what) as { kind?: unknown; name?: unknown };
    } catch {
      continue;
    }
    const stored = row.sources && row.sources !== "[]"
      ? (JSON.parse(row.sources) as Array<{ source: string; change?: { kind?: unknown; name?: unknown } }>)
      : [];
    const allSources =
      stored.length === 1
        ? [{ source: stored[0]!.source, change: stored[0]!.change ?? raw }]
        : stored.length > 1
          ? stored
          : [{ source: row.from_source, change: raw }];
    const free = allSources.filter((s) => holds(s.source) === null);
    if (!free.length) continue;
    if (free.length === allSources.length) {
      if (typeof raw.kind === "string" && typeof raw.name === "string") keys.add(nearFactKey(raw.kind, raw.name));
      continue;
    }
    const speak = free.filter((s): s is { source: string; change: { kind?: unknown; name?: unknown } } => s.change !== undefined);
    const chosen = speak.find((s) => s.source === row.from_source) ?? speak[0];
    if (!chosen) continue;
    if (typeof chosen.change.kind === "string" && typeof chosen.change.name === "string") {
      keys.add(nearFactKey(chosen.change.kind, chosen.change.name));
    }
  }
  return [...keys];
}

function waitingListWhere(db: DatabaseSync, holds: Holds): { sql: string; args: string[] } {
  const tiedKeys = freeWaitingTieNearKeys(db, holds), quiet = [...facetsOfHeld(db)];
  const list = quiet.length ? `${WAITING_FOR_LIST}\n  AND id NOT IN (${quiet.join(", ")})` : WAITING_FOR_LIST;
  if (!tiedKeys.length) return { sql: list, args: [] };
  return {
    sql: `${list}
  AND NOT (
    json_extract(what, '$.do') = 'fact'
    AND json_extract(what, '$.kind') IN (${TIE_NEAR_KINDS})
    AND (json_extract(what, '$.kind') || ':' || lower(trim(json_extract(what, '$.name')))) IN (SELECT value FROM json_each(?))
  )`,
    args: [JSON.stringify(tiedKeys)],
  };
}

/**
 * How many rows listWaiting has in all, for the window's count (PANT-4039). Kept out of
 * status(): a suggestion changes no answer before the yes, and status is one of the answers.
 */
export function countWaiting(db: DatabaseSync): number {
  const count = (sql: string, ...args: string[]): number => Number((db.prepare(sql).get(...args) as { n: number }).n);
  let suggestions = 0;
  if (hasTable(db, "suggestions")) {
    const where = waitingListWhere(db, sourceHolds(db));
    suggestions = count(`SELECT count(*) AS n FROM suggestions WHERE ${where.sql}`, ...where.args);
  }
  return (
    suggestions +
    (hasTable(db, "consolidation_proposals") ? count("SELECT count(*) AS n FROM consolidation_proposals WHERE status = 'proposed'") : 0)
  );
}

/**
 * Suggestions that wait for the owner's yes, then proposals that came with
 * an import. Nothing here is true yet. Suggestions page as `s<id>`, proposals
 * by their id.
 */
export function listWaiting(db: DatabaseSync, opts: Paging & { against?: boolean } = {}): Page<WaitingRow> {
  const limit = limitOf(opts.limit);
  const after = opts.after;
  if (after !== undefined && !/^s?\d+$/.test(after)) throw new Error(`Not a cursor from this list: ${after}`);
  const inSuggestions = after === undefined || after.startsWith("s");
  const items: WaitingRow[] = [];
  // Asked once per source for the whole page, and by every part of it.
  const holds = sourceHolds(db), evidenceHeld = evidenceHolds(db, holds), nameOf = sourceNames(db);

  if (inSuggestions && hasTable(db, "suggestions")) {
    const from = after === undefined ? 0 : Number(after.slice(1));
    const where = waitingListWhere(db, holds);
    const rows = db.prepare(`SELECT * FROM suggestions WHERE ${where.sql} AND id > ? ORDER BY id LIMIT ?`).all(...where.args, from, limit + 1) as unknown as SuggestionRow[];
    const states = statesFor(db, holds), facts = factIdentities(db, edgesShown(db, "owner", undefined, states), states), page = rows.map((row) => waitsAs(row, holds));
    const waitingByName = new Map<string, Waits[]>();
    if (opts.against !== false) {
      for (const row of couldOppose(db, page)) {
        const other = waitsAs(row, holds), name = nameKey(other.change), group = waitingByName.get(name) ?? [];
        group.push(other); waitingByName.set(name, group);
      }
    }
    for (const [at, row] of rows.entries()) {
      const { held, change, from } = page[at]!;
      const key = changeKey(change, db, facts);
      const knownRaw = change.kind === "certification" ? matchingFact(change, facts) : undefined;
      const known = knownRaw && !factHidden(states, knownRaw.id) ? knownRaw : undefined;
      const matches = factChoices(change, facts).filter((n) => !factHidden(states, n.id));
      const existingRow = matches.length || key === null ? undefined : db.prepare("SELECT id, name, summary, confirmation_state = 'owner_confirmed' AS confirmed, valid_from AS 'from', valid_to AS 'to' FROM career_nodes WHERE kind = ? AND key = ? AND invalidated_at IS NULL").get(change.kind, key) as ({ id: number } & NonNullable<WaitingRow["existing"]>) | undefined;
      const existing: WaitingRow["existing"] = existingRow && !factHidden(states, Number(existingRow.id))
        ? { name: existingRow.name, summary: existingRow.summary, confirmed: existingRow.confirmed, from: existingRow.from, to: existingRow.to }
        : undefined;
      if (existing && !known && existingRow) existing.employer = employerOf(Number(existingRow.id), facts);
      if (existing && known) { const dates = certificateIdentity(known); existing.from = dates.from ?? null; existing.to = dates.to ?? null; }
      items.push({
        ...(!held && matches.length ? {matches:matches.map(n=>({link:`sosia:fact/${n.id}`,name:n.name,employer:employerOf(n.id,facts),from:n.valid_from,to:n.valid_to,summary:n.summary,confirmed:n.confirmation_state==='owner_confirmed'}))} : {}),
        ...(held || !existing ? {} : { existing: {...existing,confirmed:!!existing.confirmed} }),
        id: row.id,
        type: "suggestion",
        // One that waits is left out while another says it, and so is its count. When none may speak, all of them are hidden.
        sources: (JSON.parse(row.sources ?? "[]") as SuggestionSource[]).filter((source) => held || holds(source.source) === null).map((source) => {
          const why = held && (holds(source.source) ?? held);
          return { ...(why || !source.change ? {} : { change: source.change }), source: source.source, passage: why ? null : source.passage, place: why ? null : source.place, held: why, sourceName: why ? null : nameOf(source.source) };
        }),
        link: `sosia:suggestion/${row.id}`,
        kind: change.kind,
        label: held ? null : `${existing?.confirmed && change.do === "fact" ? "Another source for " : ""}${change.do === "test" ? testWords(db, change, key, matches.length > 0) : wording(change)}`,
        date: row.made_at,
        from: from.source,
        fromName: nameOf(from.source),
        held,
        passage: held ? null : from.passage,
        place: held ? null : from.place,
        change: held ? null : change,
        against: held || opts.against === false || (key === null && change.kind !== "certification")
          ? []
          : againstOf(
              db,
              row.id,
              from.source,
              change,
              key === null ? [] : nodesOf(db, change, key, facts),
              (waitingByName.get(nameKey(change)) ?? []).filter((other) =>
                change.kind === "certification"
                  ? sameSuggestionIdentity(change, other.change, facts)
                  : scopeless(change) || scopeless(other.change) || changeKey(other.change, db, facts) === key,
              ),
              evidenceHeld,
              nameOf,
            ),
      });
    }
    if (items.length > limit) return { items: items.slice(0, limit), next: `s${items[limit - 1]!.id}` };
  }

  if (hasTable(db, "consolidation_proposals") && items.length < limit + 1) {
    const from = after === undefined || after.startsWith("s") ? 0 : Number(after);
    const room = limit + 1 - items.length;
    const rows = db
      .prepare("SELECT id, episode_id, kind, label, created_at FROM consolidation_proposals WHERE status = 'proposed' AND id > ? ORDER BY id LIMIT ?")
      .all(from, room) as Array<{ id: number; episode_id: number | null; kind: string; label: string; created_at: string }>;
    for (const row of rows) {
      const link = row.episode_id === null ? null : `sosia:recording/${row.episode_id}`, held = link && holds(link);
      // A recording that is not here has nothing to open.
      items.push({ id: row.id, type: "proposal", link: `suggestion/${row.id}`, kind: row.kind, label: held ? null : row.label, date: row.created_at, from: held === GONE ? null : link, fromName: null, held, passage: null, place: null, change: null, against: [] });
    }
  }
  if (items.length <= limit) return { items, next: null };
  const shown = items.slice(0, limit);
  const last = shown[shown.length - 1]!;
  return { items: shown, next: last.type === "suggestion" ? `s${last.id}` : String(last.id) };
}

/** The words Waiting has now for one suggestion: null when it is held, undefined when it does not wait. */
export const waitingLabel = (db: DatabaseSync, id: number): string | null | undefined =>
  listWaiting(db, { after: `s${id - 1}`, limit: 1, against: false }).items.find((row) => row.type === "suggestion" && row.id === id)?.label;

/** A waiting suggestion as Waiting reads it. `held`: none of its sources may speak; its change then only finds what it is about. */
interface Waits { id: number; held: string | null; change: Change; from: SuggestionSource }
function waitsAs(row: SuggestionRow, holds: Holds): Waits {
  const said = saidFreely(row, holds);
  if (said) return { id: row.id, held: null, change: said.change, from: said.from };
  const held = holds(row.from_source) ?? sourcesOf(row).map((source) => holds(source.source)).find((why) => why !== null)!;
  return { id: row.id, held, change: KeptChangeSchema.parse(JSON.parse(row.what)), from: { source: row.from_source, passage: row.passage, place: row.place } };
}

/** What each waiting suggestion says that may speak, oldest first, for who needs only that and not a row of the window. */
export function waitingSaid(db: DatabaseSync): Waits[] {
  if (!hasTable(db, "suggestions")) return [];
  const holds = sourceHolds(db), quiet = facetsOfHeld(db);
  return (db.prepare(`SELECT * FROM suggestions WHERE ${WAITING_NOT_TIED} ORDER BY id`).all() as unknown as SuggestionRow[]).filter((row) => !quiet.has(Number(row.id))).map((row) => waitsAs(row, holds)).filter((one) => !one.held);
}

/** The words of a fact, without its employer and start. A certificate's giver and number stay part of it; a tie names both ends. */
const nameKey = (change: Change): string =>
  change.do === "tie"
    ? `${change.kind}:${careerNodeKey(change.kind, change.name)}:${change.to.kind}:${change.to.kind === "certification" ? certificateNameKey(change.to.name) : careerNodeKey(change.to.kind, change.to.name)}`
    : `${change.kind}:${change.kind === "certification" ? certificateNameKey(change.name) : careerNodeKey(change.kind, change.name)}`;
/**
 * The waiting suggestions that could say the opposite of one on this page: the same name, the other stance. Of all the
 * others only their names are looked at, since 30,000 can wait. A suggestion can have a source with words of its own,
 * and speaks with those when the others are held (saidFreely), so each of its names counts. Who really says the
 * opposite is for againstOf.
 */
function couldOppose(db: DatabaseSync, page: readonly Waits[]): SuggestionRow[] {
  const free = page.filter((one) => !one.held).map((one) => one.change);
  const wanted = new Set(free.map((change) => `${denies(change) ? 0 : 1} ${nameKey(change)}`));
  const sides = JSON.stringify([...new Set(free.map((change) => `${denies(change) ? 0 : 1} ${change.kind}`))]);
  const side = (json: string, at: string): string => `(json_extract(${json}, '${at}.do') = 'evidence' AND json_extract(${json}, '${at}.stance') = 'denies') || ' ' || json_extract(${json}, '${at}.kind')`;
  const said = db.prepare(`SELECT id, side, name FROM (
      SELECT id, ${side("what", "$")} AS side, json_extract(what, '$.name') AS name FROM suggestions WHERE ${WAITING_NOT_TIED}
      UNION ALL SELECT s.id, ${side("e.value", "$.change")}, json_extract(e.value, '$.change.name') FROM suggestions s, json_each(s.sources) e WHERE s.state = 'waiting' AND json_extract(s.what, '$.do') <> 'tie' AND json_array_length(s.sources) > 1
    ) WHERE side IN (SELECT value FROM json_each(?))`).all(sides) as Array<{ id: number; side: string; name: string }>;
  const keys = new Map<string, boolean>();
  const isWanted = ({ side, name }: { side: string; name: string }): boolean => {
    const key = `${side} ${name}`;
    if (!keys.has(key)) keys.set(key, wanted.has(`${side.slice(0, 2)}${nameKey({ kind: side.slice(2), name } as Change)}`));
    return keys.get(key)!;
  };
  return db.prepare("SELECT * FROM suggestions WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id").all(JSON.stringify([...new Set(said.filter(isWanted).map((one) => one.id))])) as unknown as SuggestionRow[];
}
/** A denial cannot name an employer or a start: it may mean any fact with that name, so it is shown beside each. */
const scopeless = (change: Change): boolean => change.do === "evidence" && change.kind !== "certification";
function nodesOf(db: DatabaseSync, change: Change, key: string, facts: ReturnType<typeof factIdentities>): number[] {
  const node = db.prepare("SELECT id FROM career_nodes WHERE kind = ? AND key = ?").get(change.kind, key) as { id: number } | undefined;
  return [...new Set([...(node && !facts.hidden(node.id) ? [node.id] : []), ...(change.kind === "certification" ? [] : factMatches(change, facts).maybe.map((row) => row.id))])];
}

/** What says the opposite of one suggestion, on file and waiting. Set-aside evidence no longer counts, so it is left out. */
function againstOf(db: DatabaseSync, id: number, source: string, change: Change, nodes: readonly number[], waiting: readonly Waits[], evidenceHeld: EvidenceHolds, nameOf: ReturnType<typeof sourceNames>): AgainstRow[] {
  const no = denies(change);
  const opposite = (stance: string | null): boolean => (no ? stance !== "denies" : stance === "denies");
  const rows: AgainstRow[] = [];
  const aside = evidenceSetAside(db);
  for (const node of nodes) {
    const evidence = db.prepare("SELECT id, source, passage, stance FROM career_evidence WHERE target = 'node:' || ? ORDER BY id").all(String(node)) as Array<{ id: number; source: string; passage: string; stance: string | null }>;
    for (const piece of evidence) {
      // The same pieces a yes would set aside (record.ts): for a "no", every piece that does not deny.
      if (aside.has(Number(piece.id)) || !opposite(piece.stance) || piece.source === source) continue;
      const held = evidenceHeld(piece);
      rows.push({ link: `sosia:evidence/${piece.id}`, suggestion: null, source: held ? null : piece.source, sourceName: held ? null : nameOf(piece.source), says: held ? null : piece.passage, held, stance: no ? "affirms" : "denies" });
    }
  }
  for (const other of waiting) {
    if (other.id === id) continue;
    if (!opposite(denies(other.change) ? "denies" : "affirms")) continue;
    const { held, from } = other;
    rows.push({ link: `sosia:suggestion/${other.id}`, suggestion: other.id, source: held ? null : from.source, sourceName: held ? null : nameOf(from.source), says: held ? null : from.passage, held, stance: denies(other.change) ? "denies" : "affirms" });
  }
  return rows;
}

/** Owner window only: certificate numbers never belong to the program door. */
export function openSource(db: DatabaseSync, link: string) {
  const result = open(db, link);
  const context = (source: string, nodeId: number): string[] => {
    if (!hasTable(db, "suggestions")) return [];
    const rows = db.prepare("SELECT from_source, what, place, sources FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ? AND (from_source = ? OR EXISTS (SELECT 1 FROM json_each(suggestions.sources) WHERE json_extract(value, '$.source') = ?))").all(nodeId, source, source) as Array<{ from_source: string; what: string; place: string | null; sources: string }>;
    return [...new Set(rows.flatMap(row => {
      const stored = JSON.parse(row.sources) as Array<{ source: string; place: string | null; change?: Change }>;
      const parts = stored.length ? stored : [{ source: row.from_source, place: row.place, change: JSON.parse(row.what) as Change }];
      return parts.filter(p => p.source === source).map(p => [p.change?.name, p.change?.do === "fact" ? `${p.change.from ?? "unknown"} to ${p.change.to ?? "unknown"}` : null, p.place].filter(Boolean).join("; "));
    }))];
  };
  if (result && "evidence" in result && result.evidence) {
    const target = (db.prepare("SELECT target FROM career_evidence WHERE id = ?").get(Number(link.split('/')[1])) as { target: string }).target;
    return { ...result, context: target.startsWith('node:') ? context(result.evidence.source, Number(target.slice(5))) : [] };
  }
  if (result && "fact" in result && result.fact && result.fact.node.kind !== "certification") return { ...result, fact: { ...result.fact, evidence: result.fact.evidence.map(e => ({ ...e, context: context(e.source, result.fact.node.id) })) } };
  if (!result || !("fact" in result) || !result.fact || result.fact.node.kind !== "certification") return result;
  const node = getCareerNode(result.fact.node.id, { db });
  return { ...result, fact: { ...result.fact, evidence: result.fact.evidence.map(e => ({ ...e, context: context(e.source, result.fact.node.id) })), certificate: {
    issuer: typeof node?.attributes.issuer === "string" ? node.attributes.issuer : null,
    credentialId: typeof node?.attributes.credentialId === "string" ? node.attributes.credentialId : null,
  } } };
}
