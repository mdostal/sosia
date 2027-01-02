import { CHECKED_SOURCES } from "./recordings.ts";
import { certificateNameKey } from "./certificates.ts";
import { certificateSaid, versionQuestions, whichVersion, type CertificateSaid, type WhichVersion } from "./certificate-row.ts";
import { certificateIdentity, employerOf, factChoices, factIdentities, factMatches, matchingFact, sameSuggestionIdentity } from "./suggestion-identity.ts";
// The owner's own reads: everything in the twin, a page at a time. For the
// owner's eyes only. Never offered through src/mcp.ts or to a model. All of
// it only reads. A held piece shows its link, date and reason. Its words come
// back only when the owner asks for them on purpose (`show`).
import type { DatabaseSync } from "node:sqlite";

import { factsShown } from "./fact-shown.ts";
import { linkedCertificatesFor, type LinkedCertificate } from "./linked-certificates.ts";
import { NO_PAPER, OWN_TYPING, sourceKeyOf } from "./distinct-sources.ts";
import { careerNodeKey, type CareerEdgeRelation, computeFreshness, datesOfRow, getCareerNode, getCareerNodes, lifeOf, lifeWords, practiceSpan, type CareerEvidence, type CareerNode, type CareerNodeKind, type ConfirmationState, type FluencyTier, type FactDates, type Freshness, type LifeMark } from "./graph/index.ts";
import { severalEmployers } from "./graph/store.ts";
import { evidenceHolds, evidenceSetAside, originOf, type EvidenceHolds, type Origin } from "./held.ts";
import { getMeta, WAITING_NOT_TIED } from "./home.ts";
import { type HiddenFacts, hiddenFacts } from "./hidden-facts.ts";
import { choicesOf, metadataOf } from "./index-recordings.ts";
import { INTERVIEW } from "./interview/kept.ts";
import { changeKey, KeptChangeSchema, DOCUMENT, levelAfterTest, levelOnFile, saidFreely, sourcesOf, yesWill, type Change, type SuggestionRow, type SuggestionSource } from "./record.ts";
import { EPISODE, GONE, ownerNames, recordingOf, sourceHolds, speakersIn, type EpisodeRow, type Holds } from "./recording-hold.ts";
import { quietTurns } from "./interview/quiet.ts";
import { heldDrops } from "./join-held.ts";
import { careerStateSnapshot, edgesShown, factHidden, statesFor, type PieceState, type Stated } from "./state.ts";
import { facetsOfHeld } from "./waiting-facets.ts";
import { open, clock, deniedFacts, levelsNotConfirmed, PROOF_MEANS, standings, type Level, type Proof, type Standing } from "./twin.ts";
import { waitingForRows, type Waiting } from "./row-waiting.ts";
import { lookAround, presenceOf, silent, type Presence, type Relation, type Unfiltered } from "./presence.ts";
import { roleWorkIn, TECH_RELATIONS } from "./role-work.ts";

/** A page of a list. Pass `next` back as `after` for the page after it; null means this was the last. */
export interface Page<T> {
  items: T[];
  next: string | null;
}
interface Paging {
  after?: string;
  limit?: number;
}


/** No list is read further than this for one link. */
const UP_TO_MOST = 5_000;
const limitOf = (limit: number | undefined): number => Math.min(Math.max(Math.trunc(limit ?? 50), 1), 200);
/** Pages go by id, so a page never repeats or skips a row, whatever is filtered. */
function afterOf(after: string | undefined): number {
  if (after === undefined) return 0;
  if (!/^\d+$/.test(after)) throw new Error(`Not a cursor from this list: ${after}`);
  return Number(after);
}
/** A page by name goes on after the last row's name and id, which the cursor carries itself. */
const nameCursor = (id: number, name: string): string => `${id}~${Buffer.from(name, "utf8").toString("base64url")}`;
function nameCursorOf(after: string | undefined): { id: number; name: string } | undefined {
  if (after === undefined) return undefined;
  const parts = /^(\d+)~([A-Za-z0-9_-]*)$/.exec(after);
  if (!parts) throw new Error(`Not a cursor from this list: ${after}`);
  return { id: Number(parts[1]), name: Buffer.from(parts[2]!, "base64url").toString("utf8") };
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

export type FactOnly = "not-yet" | "taken-in" | "one-source";
export type FactGroup = "jobs";

export interface FactRow {
  certificates?: LinkedCertificate[];
  /** Present only for a certificate; missing metadata remains unknown. */
  certificate?: { issuer: string | null; credentialId: string | null };
  /** Only on a certificate (src/certificate-row.ts): the version in its name, its giver, and its own paper at its line. */
  version?: string | null;
  issuer?: string | null;
  paper?: CertificateSaid["paper"];
  /** Why one of those is null: nothing on file, or held. */
  certificateSeen?: CertificateSaid["seen"];
  /** Its sources say two versions, and the owner has not answered yet. */
  whichVersion?: WhichVersion;
  link: string;
  kind: CareerNodeKind;
  name: string;
  summary: string | null;
  level: Level | null;
  /** There is a level, and only a held paper says it: then null is "not shown". */
  levelNotShown?: true;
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
  /** A role's or project's employers by id, so two of one name stay two. A project has those of its roles too. */
  employerRefs?: Array<{ link: string; name: string }>;
  lastPracticedAt: string | null;
  /** How far it stands, as prove() says it: proof, what that proof means and the answer. Never one number. */
  proof: Proof;
  proofMeans: string;
  answer: Standing["answer"];
  /** Computed on read; a null score is unknown, never forgotten. */
  fresh: Freshness;
  /** Evidence on the fact itself that may be shown, and how many pieces are held; of a certificate only whether any is (1 or 0). */
  evidence: number;
  held: number;
  /** The owner's mark, or null when not said. Never guessed. */
  life: LifeMark | null;
  lifeWords: string;
  /** Years from what was done, or the owner's own word. Null when not on file. A job title does not set this. */
  years: number | null;
  practiceWords: string | null;
  /** Distinct sources (rt-62); held, set-aside, denying and internal sources do not count. */
  sources: number;
  /** State of this fact from src/state.ts (rt-51). */
  state: PieceState;
  /** Whether an automatic acceptance rests on this fact. */
  takenIn: boolean;
  /** Start date on file, or earliest tied work year for a technology. */
  from: string | null;
  /** End date on file, "going" when ongoing, or latest tied work year for a technology. */
  to: string | null;
  /** For each thing a row or a page can speak of: shown, held, or nothing on file (src/presence.ts). */
  presence?: Presence;
  /** Only on one fact's own row (`one`): every place a technology was used. */
  usedAt?: UsedPlace[];
  /** Only on one fact's own row: what a client is a client of. */
  clientOf?: Array<{ project?: NamedFact; at: NamedFact[] }>;
  /** Merged year spans of tied work for a technology (skill, concept, methodology). */
  useSpans?: UseSpan[];
  /** Some work in `useSpans`, or beside it, has a date on file that is not shown. */
  useDatesHeld?: { from: boolean; to: boolean };
  /** What waits for the owner's yes around this row (src/row-waiting.ts). Absent where nothing does. */
  waiting?: Waiting;
  /** Of an employer with roles on file: how many, the latest one's name, and the least sure state of the employer and all of them. */
  roles?: { count: number; latest: string; state: PieceState; takenIn: boolean };
  /** Distinct visible projects under this role or employer. */
  projects?: number;
  /** Distinct visible clients under this role, employer or its projects. */
  clients?: number;
  /** Distinct visible technologies under this role, employer or project. */
  technologies?: number;
  /** Visible employer and client names for a project. */
  forWhom?: string[];
  /** Visible jobs where a technology was used (up to 3 names, plus how many more). */
  where?: { names: string[]; more: number };
  /** Visible technologies under a job or project (up to 3 names, most used first then by name, plus how many more). */
  technologyList?: { names: string[]; more: number; kinds?: Array<CareerNodeKind | null> };
}

const EMPLOYER_STATE_RANK: Record<PieceState, number> = { yes: 4, gigradar: 3, taken_in: 2, waits: 1, denied: 0, held: 0 };

/** From one date to another, as the work says. One of the two may not be on file. */
export interface UseSpan {
  from: string | null;
  to: string | null;
}

/** A place a technology was used: when, and whether every tie that says so still waits for the owner's yes. */
export interface UsedPlace extends NamedFact {
  spans: UseSpan[];
  waits?: boolean;
}

/** The employers of each fact, in one read, each with its state. Only a tie that shows, to an employer that stands. */
function employersOf(
  db: DatabaseSync,
  ids: number[],
  shows: (edgeId: number) => boolean,
  states: (piece: { edgeId: number }) => Stated,
  visible: (nodeId: number) => boolean,
): Map<number, Array<{ name: string; state: PieceState; employer: number }>> {
  const found = new Map<number, Array<{ name: string; state: PieceState; employer: number }>>();
  if (!ids.length) return found;
  const rows = db
    .prepare(
      `SELECT e.id AS edge, e.from_id AS id, n.id AS employer, n.name FROM career_edges e JOIN career_nodes n ON n.id = e.to_id
       WHERE e.from_id IN (SELECT value FROM json_each(?)) AND e.relation IN ('role_at', 'part_of') AND n.kind = 'employer' AND e.invalidated_at IS NULL AND n.invalidated_at IS NULL
       ORDER BY e.id`,
    )
    .all(JSON.stringify(ids)) as Array<{ edge: number; id: number; employer: number; name: string }>;
  for (const { edge, id, employer, name } of rows) {
    if (!shows(edge) || !visible(employer)) continue;
    const { state } = states({ edgeId: edge });
    const list = found.get(id);
    const existing = list?.find((entry) => entry.employer === employer);
    if (existing) {
      if (EMPLOYER_STATE_RANK[state] > EMPLOYER_STATE_RANK[existing.state]) existing.state = state;
      continue;
    }
    if (list) list.push({ name, state, employer });
    else found.set(id, [{ name, state, employer }]);
  }
  return found;
}

const TECH_KINDS = new Set<CareerNodeKind>(["skill", "concept", "methodology"]);
const WORK_KINDS = new Set<CareerNodeKind>(["role", "project", "employer", "client"]);

interface LightNode {
  id: number;
  kind: CareerNodeKind;
  name: string;
  validFrom: string | null;
  validTo: string | null;
  attributes: string;
  invalidatedAt: string | null;
  /** Which dates on file are not shown (src/fact-shown.ts). Only on a fact with a held paper. */
  datesHeld?: () => { from: boolean; to: boolean };
}

function yearOf(date: string | null): number | null {
  if (!date || date === "going") return null;
  const m = /^(\d{4})/.exec(date);
  return m ? Number(m[1]) : null;
}

/** The month a date is in, counted from year 0. A year alone begins in its January and ends with its December. */
function monthOf(date: string, end: boolean): number | null {
  const m = /^(\d{4})(?:-(\d{2}))?/.exec(date);
  return m ? Number(m[1]) * 12 + (m[2] ? Number(m[2]) - 1 : end ? 11 : 0) : null;
}

/**
 * Joins only the spans that touch or overlap, so that no month with nothing on file is filled in. A span with one date
 * stands by itself: it says neither where it stops or starts, nor that another covers it.
 */
export function mergeUseSpans(spans: readonly UseSpan[]): UseSpan[] {
  const first = (s: UseSpan) => s.from ?? s.to!;
  const sorted = [...spans].sort((a, b) => (monthOf(first(a), false) ?? 0) - (monthOf(first(b), false) ?? 0) || first(a).localeCompare(first(b)));
  const out: UseSpan[] = [];
  let last: UseSpan | undefined; // the latest span with both dates, or still going
  for (const cur of sorted) {
    if (cur.from === null || cur.to === null) {
      if (!out.some((s) => s.to === cur.to && s.from === cur.from)) out.push({ ...cur });
      continue;
    }
    const until = last === undefined ? null : last.to === "going" ? Number.POSITIVE_INFINITY : monthOf(last.to!, true);
    const begins = monthOf(cur.from, false);
    if (until !== null && begins !== null && begins <= until + 1) {
      if (cur.to === "going" || (until !== Number.POSITIVE_INFINITY && (monthOf(cur.to, true) ?? 0) > until)) last!.to = cur.to;
    } else {
      last = { ...cur };
      out.push(last);
    }
  }
  return out;
}

/** An employer's years where it has none of its own: from its first role to its last. An end nobody gives stays open. */
export function yearsOfRoles(roles: readonly { from: string | null; to: string | null }[]): { from: string | null; to: string | null } {
  const dated = roles.filter((d): d is { from: string; to: string | null } => d.from !== null);
  const key = (date: string, end: boolean) => monthOf(date, end) ?? 0;
  const from = dated.map((d) => d.from).sort((a, b) => key(a, false) - key(b, false) || (a < b ? -1 : 1))[0] ?? null;
  if (dated.some((d) => d.to === "going")) return { from, to: "going" };
  if (dated.some((d) => d.to === null)) return { from, to: null };
  return { from, to: dated.map((d) => d.to!).sort((a, b) => key(b, true) - key(a, true) || (a > b ? -1 : 1))[0] ?? null };
}

/**
 * The latest of an employer's roles: one that goes on, then by the latest year known of each (its end, or else its start),
 * then the later start, then the later end, then the first on file. An end nobody gives is neither today nor an end.
 */
export function latestRole<R extends { id: number; from: string | null; to: string | null }>(roles: readonly R[]): R {
  const key = ({ id, from, to }: R): number[] => {
    const start = from === null ? null : monthOf(from, false), end = to === null || to === "going" ? null : monthOf(to, true);
    const known = end ?? start;
    return [to === "going" ? 1 : 0, known === null ? -1 : Math.floor(known / 12), start ?? -1, end ?? -1, -id];
  };
  return roles.map((role) => ({ role, key: key(role) })).reduce((best, one) => {
    const i = one.key.findIndex((value, at) => value !== best.key[at]);
    return i >= 0 && one.key[i]! > best.key[i]! ? one : best;
  }).role;
}

function collectAutoCandidateIds(db: DatabaseSync): Set<number> {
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
      .prepare(
        `SELECT json_extract(undo, '$.nodeId') AS node_id, json_extract(undo, '$.madeEmployer.id') AS emp_id
         FROM suggestions
         WHERE state = 'yes' AND accepted_by = 'auto' AND undo IS NOT NULL`,
      )
      .all() as Array<{ node_id: number | null; emp_id: number | null }>) {
      if (row.node_id !== null && row.node_id !== undefined) autoIdSet.add(Number(row.node_id));
      if (row.emp_id !== null && row.emp_id !== undefined) autoIdSet.add(Number(row.emp_id));
    }
  }
  return autoIdSet;
}

/**
 * Counts distinct non-held, non-set-aside, non-denying, non-internal sources across a set of nodes
 * (or all nodes when `targetIds` is null), in one batched pass using `sourceKeyOf(db)` (rt-62).
 */
function distinctSourcesForNodes(
  db: DatabaseSync,
  targetIds: Set<number> | null,
  snap: ReturnType<typeof careerStateSnapshot>,
  isNodeVisible: (id: number) => boolean,
  holds: EvidenceHolds,
  aside: Set<number>,
  keyOf: (source: string, sourceKind?: string) => string,
  countOnlyOne: boolean,
): { counts: Map<number, number>; oneSource: Set<number> } {
  // What names a job at an employer names the employer: "Weaver at Loomworks" is a source for both.
  const jobsOf = new Map<number, number[]>();
  const asked = targetIds === null ? null : new Set(targetIds);
  for (const edge of snap.edges) {
    if (edge.relation !== "role_at" || (targetIds !== null && !targetIds.has(edge.b))) continue;
    const state = snap.edgeStates.get(edge.id)?.state;
    if (!state || state === "held" || state === "denied" || !isNodeVisible(edge.a) || !isNodeVisible(edge.b)) continue;
    jobsOf.set(edge.a, [...(jobsOf.get(edge.a) ?? []), edge.b]);
    asked?.add(edge.a);
  }
  const firstKey = new Map<number, string>();
  const multi = new Set<number>();
  const sets = countOnlyOne ? null : new Map<number, Set<string>>();

  const add = (nodeId: number, source: string, sourceKind: string) => {
    for (const employer of jobsOf.get(nodeId) ?? []) addOne(employer, source, sourceKind);
    addOne(nodeId, source, sourceKind);
  };
  const addOne = (nodeId: number, source: string, sourceKind: string) => {
    if (targetIds !== null && !targetIds.has(nodeId)) return;
    if (NO_PAPER.test(source)) return;
    const key = keyOf(source, sourceKind);
    if (countOnlyOne) {
      if (multi.has(nodeId)) return;
      const prev = firstKey.get(nodeId);
      if (prev === undefined) firstKey.set(nodeId, key);
      else if (prev !== key) multi.add(nodeId);
    } else {
      let s = sets!.get(nodeId);
      if (!s) {
        s = new Set();
        sets!.set(nodeId, s);
      }
      s.add(key);
    }
  };

  // 1. Direct evidence on nodes.
  const nodeEvRows =
    asked !== null && asked.size <= 400
      ? (db
          .prepare("SELECT id, target, source, source_kind, stance FROM career_evidence WHERE target IN (SELECT value FROM json_each(?))")
          .all(JSON.stringify([...asked].map((id) => `node:${id}`))) as Array<{ id: number; target: string; source: string; source_kind: string; stance: string | null }>)
      : (() => {
          const stmt = db.prepare("SELECT id, target, source, source_kind, stance FROM career_evidence WHERE target >= 'node:' AND target < 'node;'");
          stmt.setReturnArrays(true);
          return (stmt.all() as unknown as Array<[number, string, string, string, string | null]>).map((r) => ({
            id: Number(r[0]),
            target: r[1],
            source: r[2],
            source_kind: r[3],
            stance: r[4],
          }));
        })();
  for (let i = 0; i < nodeEvRows.length; i += 1) {
    const ev = nodeEvRows[i]!;
    if (ev.stance === "denies" || aside.has(ev.id) || holds(ev) !== null) continue;
    const nodeId = Number(ev.target.slice(5));
    if (!Number.isSafeInteger(nodeId)) continue;
    add(nodeId, ev.source, ev.source_kind);
  }

  // 2. Skill version evidence.
  if (hasTable(db, "career_skill_versions")) {
    const vRows =
      targetIds !== null && targetIds.size <= 200
        ? (db
            .prepare(
              `SELECT e.id, v.skill_id, e.source, e.source_kind, e.stance
               FROM career_skill_versions v
               JOIN career_evidence e ON e.target = 'version:' || v.id
               WHERE v.skill_id IN (SELECT value FROM json_each(?))`,
            )
            .all(JSON.stringify([...targetIds])) as Array<{ id: number; skill_id: number; source: string; source_kind: string; stance: string | null }>)
        : (db
            .prepare(
              `SELECT e.id, v.skill_id, e.source, e.source_kind, e.stance
               FROM career_skill_versions v
               JOIN career_evidence e ON e.target = 'version:' || v.id`,
            )
            .all() as Array<{ id: number; skill_id: number; source: string; source_kind: string; stance: string | null }>);
    for (let i = 0; i < vRows.length; i += 1) {
      const ev = vRows[i]!;
      if (ev.stance === "denies" || aside.has(ev.id) || holds(ev) !== null) continue;
      add(Number(ev.skill_id), ev.source, ev.source_kind);
    }
  }

  // 3. Standing evidence on visible edges touching the node (far end must be live and not held/denied).
  for (let i = 0; i < snap.edges.length; i += 1) {
    const edge = snap.edges[i]!;
    const aTarget = asked === null || asked.has(edge.a);
    const bTarget = asked === null || asked.has(edge.b);
    if (!aTarget && !bTarget) continue;
    const standing = snap.edgeEvidence.get(edge.id);
    if (!standing || standing.length === 0) continue;
    const edgeState = snap.edgeStates.get(edge.id);
    if (!edgeState || edgeState.state === "held" || edgeState.state === "denied") continue;
    const bVisible = aTarget && isNodeVisible(edge.b);
    const aVisible = bTarget && isNodeVisible(edge.a);
    if (!bVisible && !aVisible) continue;
    for (let j = 0; j < standing.length; j += 1) {
      const ev = standing[j]!;
      if (bVisible) add(edge.a, ev.source, ev.kind);
      if (aVisible) add(edge.b, ev.source, ev.kind);
    }
  }

  const counts = new Map<number, number>();
  const oneSource = new Set<number>();
  if (countOnlyOne) {
    for (const id of firstKey.keys()) {
      if (!multi.has(id)) {
        oneSource.add(id);
        counts.set(id, 1);
      }
    }
  } else {
    for (const [id, set] of sets!) {
      counts.set(id, set.size);
      if (set.size === 1) oneSource.add(id);
    }
  }
  return { counts, oneSource };
}

/** Every fact, withdrawn ones too, marked. `waiting`: current facts without the owner's yes that the owner has not denied. `text`: in the name or summary. */
/** A fact by id, kind and name, where a sentence names it and links to it. */
export interface NamedFact {
  id: number;
  kind: CareerNodeKind;
  name: string;
  /** A role at more than one employer: it is named with them, and none of them counts as the place. */
  at?: NamedFact[];
}

export function listFacts(
  db: DatabaseSync,
  opts: Paging & {
    kind?: CareerNodeKind | CareerNodeKind[];
    group?: FactGroup;
    /** "name": by name, then id, across all pages. Without it, by id. */
    order?: "name";
    /** One fact's own row, with every place it was used: what the opened page's head says. */
    one?: number;
    waiting?: boolean;
    only?: FactOnly | FactOnly[];
    text?: string;
    /** The first page goes on until this fact's row, if the list has one: a link to it then shows it. */
    upTo?: number;
  } = {},
): Page<FactRow> {
  let limit = limitOf(opts.limit);
  const byName = opts.order === "name";
  const cursor = byName ? nameCursorOf(opts.after) : undefined;
  const after = byName ? 0 : afterOf(opts.after);
  const onlyList: FactOnly[] = opts.only === undefined ? [] : [...new Set([opts.only].flat())];
  const wantNotYet = onlyList.includes("not-yet");
  const wantTakenIn = onlyList.includes("taken-in");
  const wantOneSource = onlyList.includes("one-source");

  const snap = careerStateSnapshot(db);
  const states = snap.nodeStates;
  const source = snap.holds;
  const holds = evidenceHolds(db, source);
  const aside = evidenceSetAside(db);
  const keyOf = sourceKeyOf(db);
  // What only a held paper says of a fact is in no field of its row, and neither finds nor sorts it.
  const told = factsShown(db, { evHolds: holds, aside });

  // Fast lookup of live nodes for visibility checks and graph projections.
  const allNodeRows = (() => {
    const stmt = db.prepare("SELECT id, kind, name, valid_from, valid_to, attributes, invalidated_at FROM career_nodes");
    stmt.setReturnArrays(true);
    return stmt.all() as unknown as Array<[number, CareerNodeKind, string, string | null, string | null, string, string | null]>;
  })();
  const lightById = new Map<number, LightNode>();
  const liveNodeIds = new Set<number>();
  for (let i = 0; i < allNodeRows.length; i += 1) {
    const r = allNodeRows[i]!;
    const id = Number(r[0]);
    const ln: LightNode = { id, kind: r[1], name: r[2], validFrom: r[3], validTo: r[4], attributes: r[5], invalidatedAt: r[6] };
    if (told.touched(id)) {
      // Worked out for the facts this page is about, not for every one on file.
      let as: { valid_from: string | null; valid_to: string | null; attributes: string } | undefined;
      const shown = () => (as ??= told.dates({ id, valid_from: r[3], valid_to: r[4], attributes: r[5] }));
      Object.defineProperties(ln, { validFrom: { get: () => shown().valid_from }, validTo: { get: () => shown().valid_to }, attributes: { get: () => shown().attributes } });
      ln.datesHeld = () => told.datesHeld({ id, kind: r[1], valid_from: r[3], valid_to: r[4], attributes: r[5] });
    }
    lightById.set(id, ln);
    if (ln.invalidatedAt === null) liveNodeIds.add(id);
  }

  // What is hidden is src/state.ts's to say (`factHidden`): a fact whose source is only gone is still shown.
  const isVisibleNode = (id: number): boolean => liveNodeIds.has(id) && !factHidden(states, id) && states({ nodeId: id }).state !== "denied";

  // Build visible adjacency once when needed for jobs/projects/technologies or group=jobs.
  const visibleOut = new Map<number, Array<{ to: number; relation: CareerEdgeRelation; waits: boolean }>>();
  const visibleIn = new Map<number, Array<{ from: number; relation: CareerEdgeRelation; waits: boolean }>>();
  /** The employers of a role, and the roles of an employer: in Jobs the employer is the row, and its roles stand on its page. */
  const rolesAt = new Map<number, number[]>();
  const employersWithRole = new Map<number, number[]>();
  for (let i = 0; i < snap.edges.length; i += 1) {
    const edge = snap.edges[i]!;
    const est = snap.edgeStates.get(edge.id);
    if (!est || est.state === "held" || est.state === "denied") continue;
    if (!isVisibleNode(edge.a) || !isVisibleNode(edge.b)) continue;
    let outList = visibleOut.get(edge.a);
    if (!outList) { outList = []; visibleOut.set(edge.a, outList); }
    outList.push({ to: edge.b, relation: edge.relation as CareerEdgeRelation, waits: est.state === "waits" });
    let inList = visibleIn.get(edge.b);
    if (!inList) { inList = []; visibleIn.set(edge.b, inList); }
    inList.push({ from: edge.a, relation: edge.relation as CareerEdgeRelation, waits: est.state === "waits" });
    if (edge.relation === "role_at" && lightById.get(edge.a)?.kind === "role" && lightById.get(edge.b)?.kind === "employer") {
      for (const [map, end, other] of [[employersWithRole, edge.b, edge.a], [rolesAt, edge.a, edge.b]] as const) if (!map.get(end)?.includes(other)) map.set(end, [...(map.get(end) ?? []), other]);
    }
  }

  const where = ["n.id > ?"];
  const args: Array<string | number> = [after];
  if (opts.one !== undefined) {
    where.push("n.id = ?");
    args.push(opts.one);
  }
  const kinds = opts.kind === undefined ? [] : [opts.kind].flat();
  if (opts.group === "jobs") {
    where.push("n.invalidated_at IS NULL");
    where.push("n.kind IN ('role', 'employer')");
  } else if (kinds.length) {
    where.push(`n.kind IN (${kinds.map(() => "?").join(", ")})`);
    args.push(...kinds);
  }
  if (opts.waiting) {
    // A fact the owner denied has its answer, a no (PANT-4037), and one a pass took in does not wait either (rt-27b; a GigRadar fact keeps waiting).
    const autoIds = [...collectAutoCandidateIds(db)];
    const answeredByPass = autoIds.length ? autoIds.filter((id) => states({ nodeId: id }).state === "taken_in") : [];
    where.push("n.invalidated_at IS NULL AND n.confirmation_state <> 'owner_confirmed' AND n.id NOT IN (SELECT value FROM json_each(?))");
    args.push(JSON.stringify([...deniedFacts(db), ...answeredByPass]));
  }
  if (wantNotYet && opts.group !== "jobs") {
    where.push("n.invalidated_at IS NULL AND n.confirmation_state <> 'owner_confirmed'");
  }
  /** The state a row in Jobs shows: of an employer, the least sure one of itself and its roles. */
  const SURE_LAST: readonly PieceState[] = ["yes", "gigradar", "taken_in", "waits"];
  const rowState = (id: number): Stated => {
    const own = states({ nodeId: id });
    if (opts.group !== "jobs" || own.state === "denied" || own.state === "held") return own;
    return (employersWithRole.get(id) ?? []).map((role) => states({ nodeId: role })).reduce((least, one) => (SURE_LAST.indexOf(one.state) > SURE_LAST.indexOf(least.state) ? one : least), own);
  };
  if (wantTakenIn && opts.group !== "jobs") {
    const autoCandidates = [...collectAutoCandidateIds(db)].filter((id) => {
      if (!liveNodeIds.has(id)) return false;
      const st = states({ nodeId: id });
      return st.takenIn && st.state !== "yes" && st.state !== "denied";
    });
    if (autoCandidates.length === 0) return { items: [], next: null };
    where.push("n.id IN (SELECT value FROM json_each(?))");
    args.push(JSON.stringify(autoCandidates));
  }
  if (opts.text?.trim()) {
    where.push("(n.name LIKE ? ESCAPE '\\' OR COALESCE(n.summary, '') LIKE ? ESCAPE '\\' OR (n.kind = 'certification' AND COALESCE(json_extract(n.attributes, '$.issuer'), '') LIKE ? ESCAPE '\\'))");
    args.push(like(opts.text.trim()), like(opts.text.trim()), like(opts.text.trim()));
  }

  let oneSourceIds: Set<number> | null = null;
  if (wantOneSource) {
    oneSourceIds = distinctSourcesForNodes(db, null, snap, isVisibleNode, holds, aside, keyOf, true).oneSource;
    if (oneSourceIds.size === 0) return { items: [], next: null };
  }

  type RawFact = {
    id: number;
    kind: CareerNodeKind;
    name: string;
    summary: string | null;
    fluency_tier: FluencyTier | null;
    confirmation_state: ConfirmationState;
    invalidated_at: string | null;
    last_practiced_at: string | null;
  };
  /** Every match in name order, starting after the name and id the cursor carries: that row may be gone or renamed by now. */
  const namedRows = (): RawFact[] => {
    const collator = new Intl.Collator("en");
    const compare = (a: { id: number; name: string }, b: { id: number; name: string }) => collator.compare(a.name, b.name) || a.id - b.id;
    const all = (db.prepare(sql).all(...args) as RawFact[]).sort(compare);
    return cursor ? all.filter((row) => compare(row, cursor) > 0) : all;
  };
  /** The text filter above, asked of what is shown: LIKE takes A and a for one letter, and no others. */
  const saidIn = (row: RawFact, text: string): boolean => {
    const issuer = row.kind === "certification" ? told.node(getCareerNode(row.id, { db })!).attributes.issuer : null, small = (value: string) => value.replace(/[A-Z]/g, (c) => c.toLowerCase());
    return [row.name, row.summary, issuer].some((value) => typeof value === "string" && small(value).includes(small(text)));
  };
  const sql = `SELECT n.id, n.kind, n.name, n.summary, n.fluency_tier, n.confirmation_state, n.invalidated_at, n.last_practiced_at
               FROM career_nodes n WHERE ${where.join(" AND ")} ORDER BY n.id`;

  const picked: RawFact[] = [];
  let away: Set<number> | undefined;
  // Every list goes through here, so that no held fact is named in any.
  for (const row of byName ? namedRows() : (db.prepare(sql).iterate(...args) as Iterable<RawFact>)) {
    const id = Number(row.id);
    if (opts.group === "jobs" && row.kind === "role" && rolesAt.has(id)) continue;
    if (oneSourceIds !== null && !oneSourceIds.has(id)) continue;
    if (factHidden(states, id) || (row.invalidated_at !== null && (away ??= heldDrops(db, source)).has(id))) continue;
    const st = rowState(id);
    if (wantNotYet && (st.state === "yes" || st.state === "denied")) continue;
    if (wantTakenIn && opts.group === "jobs" && (!st.takenIn || st.state === "yes" || st.state === "denied")) continue;
    if (told.touched(id) && opts.text?.trim() && !saidIn(told.row(row), opts.text.trim())) continue;
    picked.push(told.row(row));
    if (id === opts.upTo) limit = Math.max(limit, picked.length);
    if (picked.length > limit && (opts.upTo === undefined || picked.length > UP_TO_MOST || picked.some((one) => Number(one.id) === opts.upTo))) break;
  }

  const pageSlice = picked.slice(0, limit);
  const pageIds = pageSlice.map((row) => Number(row.id));
  const pageIdSet = new Set(pageIds);
  const sourceCounts = distinctSourcesForNodes(db, pageIdSet, snap, isVisibleNode, holds, aside, keyOf, false).counts;

  const pieces = db.prepare("SELECT id, source FROM career_evidence WHERE target = ?");
  const nodes = getCareerNodes(pageIds, { db });
  const nodeOf = new Map(nodes.map((node) => [node.id, told.node(node)])), rawOf = new Map(nodes.map((node) => [node.id, node]));
  const standing = standings(db, nodes, source);
  const now = new Date();
  const shows = edgesShown(db, "owner", undefined, states);
  const employers = employersOf(db, pageIds, shows, states, isVisibleNode);
  const certificates = new Map([...linkedCertificatesFor(db, pageIds)].map(([id, list]) => [id, list.filter((c) => isVisibleNode(Number(c.link.slice("sosia:fact/".length))))]));
  const pieceDates = new Map<number, Array<{ from: string | null; to: string | null }>>();
  if (nodes.length) {
    const ids = JSON.stringify(pageIds);
    const dated = [
      ...db.prepare(`SELECT e.id AS edge, e.from_id AS id, o.id AS other, o.valid_from AS from_at, o.valid_to AS to_at FROM career_edges e JOIN career_nodes o ON o.id = e.to_id
        WHERE e.from_id IN (SELECT value FROM json_each(?)) AND e.relation IN ('practiced_in', 'learned_in') AND o.kind IN ('project', 'coursework', 'education', 'milestone') AND e.invalidated_at IS NULL AND o.invalidated_at IS NULL`).all(ids) as Array<{ edge: number; id: number; other: number; from_at: string | null; to_at: string | null }>,
      ...db.prepare(`SELECT e.id AS edge, e.to_id AS id, o.id AS other, o.valid_from AS from_at, o.valid_to AS to_at FROM career_edges e JOIN career_nodes o ON o.id = e.from_id
        WHERE e.to_id IN (SELECT value FROM json_each(?)) AND e.relation = 'uses_skill' AND o.kind = 'project' AND e.invalidated_at IS NULL AND o.invalidated_at IS NULL`).all(ids) as Array<{ edge: number; id: number; other: number; from_at: string | null; to_at: string | null }>,
    ];
    // Only the owner's yes or GigRadar's own record adds years (D25, D68); taken-in, waiting, held and denied edges are left out.
    for (const row of dated) {
      if (!shows(row.edge) || !isVisibleNode(row.other)) continue;
      const { state } = states({ edgeId: row.edge });
      if (state === "yes" || state === "gigradar") pieceDates.set(row.id, [...(pieceDates.get(row.id) ?? []), ((at) => ({ from: at.valid_from, to: at.valid_to }))(told.row({ id: row.other, valid_from: row.from_at, valid_to: row.to_at }))]);
    }
  }

  const techsOfNode = (nodeId: number, into: Set<number>) => {
    for (const e of visibleOut.get(nodeId) ?? []) {
      if (e.relation === "uses_skill" && TECH_KINDS.has(lightById.get(e.to)!.kind)) into.add(e.to);
    }
    for (const e of visibleIn.get(nodeId) ?? []) {
      if ((e.relation === "practiced_in" || e.relation === "learned_in") && TECH_KINDS.has(lightById.get(e.from)!.kind)) into.add(e.from);
    }
  };
  const projectsOfNode = (nodeId: number, into: Set<number>) => {
    for (const e of visibleIn.get(nodeId) ?? []) {
      if (e.relation === "part_of" && lightById.get(e.from)?.kind === "project") into.add(e.from);
    }
  };
  const clientsOfNode = (nodeId: number, into: Set<number>) => {
    for (const e of visibleOut.get(nodeId) ?? []) {
      const target = lightById.get(e.to);
      if (target?.kind === "client" && (e.relation === "client_of" || e.relation === "part_of")) into.add(e.to);
    }
    for (const e of visibleIn.get(nodeId) ?? []) {
      const src = lightById.get(e.from);
      if (src?.kind === "client" && (e.relation === "client_of" || e.relation === "part_of")) into.add(e.from);
    }
  };
  const roleWork = roleWorkIn({
    ties: (ids) =>
      ids.flatMap((id) => [
        ...(visibleOut.get(id) ?? []).map((e) => ({ from: id, to: e.to, relation: e.relation })),
        ...(visibleIn.get(id) ?? []).map((e) => ({ from: e.from, to: id, relation: e.relation })),
      ]),
    kind: (id) => lightById.get(id)?.kind,
  });
  // Count how many distinct visible work pieces use each referenced technology, cached once per listFacts call.
  const techUsageCache = new Map<number, number>();
  const techUseCount = (techId: number): number => {
    const cached = techUsageCache.get(techId);
    if (cached !== undefined) return cached;
    const work = new Set<number>();
    for (const e of visibleIn.get(techId) ?? []) {
      if (e.relation === "uses_skill" && WORK_KINDS.has(lightById.get(e.from)!.kind)) work.add(e.from);
    }
    for (const e of visibleOut.get(techId) ?? []) {
      if ((e.relation === "practiced_in" || e.relation === "learned_in") && WORK_KINDS.has(lightById.get(e.to)!.kind)) work.add(e.to);
    }
    techUsageCache.set(techId, work.size);
    return work.size;
  };
  const summarizeTechs = (techIds: Set<number>): NonNullable<FactRow["technologyList"]> => {
    if (techIds.size === 0) return { names: [], more: 0 };
    const ordered = [...techIds]
      .map((tid) => ({ id: tid, name: lightById.get(tid)!.name, uses: techUseCount(tid) }))
      .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name, "en") || a.id - b.id);
    const shown = ordered.slice(0, 3);
    // Two of one name in this list are told apart by their kind.
    const kinds = shown.map((t) => (ordered.some((o) => o.id !== t.id && o.name === t.name) ? lightById.get(t.id)!.kind : null));
    return { names: shown.map((t) => t.name), more: Math.max(0, ordered.length - 3), ...(kinds.some(Boolean) ? { kinds } : {}) };
  };
  const employersOfVisibleNode = (nodeId: number): LightNode[] => {
    const out: LightNode[] = [];
    for (const e of visibleOut.get(nodeId) ?? []) {
      if ((e.relation === "role_at" || e.relation === "part_of") && lightById.get(e.to)?.kind === "employer") {
        out.push(lightById.get(e.to)!);
      }
    }
    return out;
  };
  /** A project's employers that stand: its own, and those of the jobs it is part of. */
  function employersForProject(nodeId: number): LightNode[] {
    const found = new Map(employersOfVisibleNode(nodeId).map((e) => [e.id, e]));
    for (const e of visibleOut.get(nodeId) ?? []) {
      if (e.relation === "part_of" && lightById.get(e.to)?.kind === "role") for (const at of employersOfVisibleNode(e.to)) found.set(at.id, at);
    }
    return [...found.values()];
  }
  const named = (nodeId: number): NamedFact => {
    const node = lightById.get(nodeId)!;
    const fact: NamedFact = { id: nodeId, kind: node.kind, name: node.name };
    // A role at several employers may be that many jobs of one title: nothing says which the tie is about.
    const at = node.kind === "role" ? employersOfVisibleNode(nodeId) : [];
    return at.length > 1 ? { ...fact, at: at.map((e) => named(e.id)) } : fact;
  };
  /** As a row names a place: a role at several employers with all of them. */
  const placeName = (fact: NamedFact): string => (fact.at ? `${fact.name} at ${fact.at.map((a) => a.name).join(" and ")}` : fact.name);
  // Every tie that is not withdrawn, held ones too: what is only held must not be said to be missing.
  const unfiltered = (() => {
    const withdrawn = new Set((db.prepare("SELECT id FROM career_edges WHERE invalidated_at IS NOT NULL").all() as Array<{ id: number }>).map((r) => Number(r.id)));
    const all = new Map<number, Array<{ id: number; a: number; b: number; relation: string }>>();
    for (const edge of snap.edges) {
      if (withdrawn.has(edge.id)) continue;
      for (const end of [edge.a, edge.b]) {
        const list = all.get(end);
        if (list) list.push(edge);
        else all.set(end, [edge]);
      }
    }
    return all;
  })();
  const papered = new Set<string>();
  const heldTargets = (() => {
    const targets = pageIds.flatMap((id) => [`node:${id}`, ...(unfiltered.get(id) ?? []).map((edge) => `edge:${edge.id}`)]);
    for (const list of certificates.values()) targets.push(...list.map((c) => `node:${c.link.slice("sosia:fact/".length)}`));
    if (hasTable(db, "career_skill_versions")) {
      const versions = db.prepare("SELECT id, skill_id FROM career_skill_versions WHERE skill_id IN (SELECT value FROM json_each(?))").all(JSON.stringify(pageIds)) as Array<{ id: number; skill_id: number }>;
      targets.push(...versions.map((v) => `version:${v.id}`));
    }
    const found = new Set<string>();
    const rows = db.prepare("SELECT id, source, target FROM career_evidence WHERE target IN (SELECT value FROM json_each(?))").all(JSON.stringify(targets)) as Array<{ id: number; source: string; target: string }>;
    const versionOf = new Map<string, number>();
    if (hasTable(db, "career_skill_versions")) for (const v of db.prepare("SELECT id, skill_id FROM career_skill_versions").all() as Array<{ id: number; skill_id: number }>) versionOf.set(`version:${v.id}`, Number(v.skill_id));
    for (const row of rows) {
      papered.add(row.target);
      if (holds(row) === null) continue;
      const skill = versionOf.get(row.target);
      found.add(skill === undefined ? row.target : `node:${skill}`);
    }
    return found;
  })();
  const graph: Unfiltered = {
    touching: (nodeId) => unfiltered.get(nodeId) ?? [],
    edgeState: (edgeId) => snap.edgeStates.get(edgeId)?.state ?? "denied",
    node: (nodeId) => {
      if (!liveNodeIds.has(nodeId)) return null;
      const node = lightById.get(nodeId)!;
      const { from, to } = datesOfLight(node);
      return { kind: node.kind, state: states({ nodeId }).state, hidden: factHidden(states, nodeId), from: from !== null, to: to !== null, ...datesHeldOf(node, { from, to }) };
    },
    hasPaper: (target) => papered.has(target),
    heldPaper: (target) => heldTargets.has(target),
  };
  /** For whom a client is a client: of which projects, and at which employers (or, with none on file, in which role). */
  const clientTies = (client: number): NonNullable<FactRow["clientOf"]> => {
    const tied = [
      ...(visibleOut.get(client) ?? []).map((e) => ({ id: e.to, relation: e.relation })),
      ...(visibleIn.get(client) ?? []).map((e) => ({ id: e.from, relation: e.relation })),
    ].filter((e) => e.relation === "client_of" || e.relation === "part_of");
    const ids = [...new Set(tied.map((e) => e.id))].sort((a, b) => a - b);
    // The employer of a role, where it has exactly one: else the role itself.
    const placesOf = (role: number) => {
      const at = employersOfVisibleNode(role);
      return at.length === 1 ? [at[0]!.id] : [role];
    };
    const kindOf = (nodeId: number) => lightById.get(nodeId)!.kind;
    return ids.flatMap((other) => {
      if (kindOf(other) === "employer") return [{ at: [named(other)] }];
      if (kindOf(other) === "role") return [{ at: placesOf(other).map(named) }];
      if (kindOf(other) !== "project") return [];
      const at = new Set<number>(employersOfVisibleNode(other).map((e) => e.id));
      for (const e of visibleOut.get(other) ?? []) if (e.relation === "part_of" && kindOf(e.to) === "role") for (const id of placesOf(e.to)) at.add(id);
      return [{ project: named(other), at: [...at].map(named) }];
    });
  };
  // Whether a role's written dates may be of another job: the same question the opened page asks.
  const several = severalEmployers(db);
  const datesOfLight = (ln: LightNode): { from: string | null; to: string | null } => {
    const d = datesOfRow({ id: ln.id, kind: ln.kind, valid_from: ln.validFrom, valid_to: ln.validTo, attributes: ln.attributes }, several);
    return { from: d.from, to: d.end === "ongoing" ? "going" : d.to };
  };

  /** The dates on file that are left out: those only a held paper gives, and a role's own where an employer that nobody is shown may be meant (src/presence.ts). */
  const datesHeldOf = (ln: LightNode, read: { from: string | null; to: string | null }): { datesHeld?: { from: boolean; to: boolean } } => {
    const only = ln.datesHeld?.();
    if (ln.kind !== "role" || (read.from !== null && read.to !== null) || !several(ln.id) || employersOfVisibleNode(ln.id).length > 1) return only?.from || only?.to ? { datesHeld: only } : {};
    const written = datesOfRow({ id: ln.id, kind: ln.kind, valid_from: ln.validFrom, valid_to: ln.validTo, attributes: ln.attributes }, () => false);
    return { datesHeld: { from: only?.from || (read.from === null && written.from !== null), to: only?.to || (read.to === null && (written.to !== null || written.end === "ongoing")) } };
  };

  /** The pieces a row counts or names: none of them is also counted as waiting. */
  const has = new Map<number, number[]>();
  const unsaid = levelsNotConfirmed(db, nodeOf.keys());
  const certificateIds = pageSlice.filter((row) => row.kind === "certification").map((row) => Number(row.id));
  const reading = { holds: source, evHolds: holds, aside, nameOf: sourceNames(db), sourceKey: keyOf, states, shows };
  const versionAsked = certificateIds.length ? versionQuestions(db, certificateIds, reading) : null;
  const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);
  const built: FactRow[] = pageSlice.map((row) => {
    const id = Number(row.id);
    const stands = standing.get(id);
    let node = nodeOf.get(id);
    const onFile = rawOf.get(id);
    const said =
      row.kind === "certification" && onFile
        ? certificateSaid(db, { id, name: row.name, issuer: text(onFile.attributes.issuer), credentialId: text(onFile.attributes.credentialId), from: onFile.validFrom, to: onFile.validTo, quiet: row.invalidated_at !== null || states({ nodeId: id }).state === "denied" }, reading)
        : null;
    // What only a held paper says of a certificate is in no field of its row.
    if (said && node) node = { ...node, validFrom: said.from, validTo: said.to };
    const which = versionAsked?.get(id);
    const proof = stands?.proof ?? 0;
    const evidence = pieces.all(`node:${id}`) as Array<{ id: number; source: string }>;
    const held = evidence.filter((piece) => holds(piece) !== null).length;
    const employerEntries = employers.get(id) ?? [];
    const stated = states({ nodeId: id });
    let from: string | null = node?.validFrom ?? null;
    let to: string | null = node?.end === "ongoing" ? "going" : (node?.validTo ?? null);

    let roles: FactRow["roles"];
    let projects: number | undefined;
    let clients: number | undefined;
    let technologies: number | undefined;
    let forWhom: string[] | undefined;
    let whereField: { names: string[]; more: number } | undefined;
    let technologyList: FactRow["technologyList"];
    let useSpans: UseSpan[] | undefined, useDatesHeld: FactRow["useDatesHeld"];
    let usedAt: FactRow["usedAt"];
    let clientOf: FactRow["clientOf"];

    if (row.kind === "role" || row.kind === "employer") {
      let projIds = new Set<number>();
      let clientIds = new Set<number>();
      let techIds = new Set<number>();
      if (row.kind === "role") {
        // The same placement the opened page uses (src/role-work.ts), so the counts are its lines.
        ({ projects: projIds, clients: clientIds, technologies: techIds } = roleWork(id).all);
      } else {
        // As its page has it: what is tied to it, to its roles, and the projects of a role that was nowhere else.
        for (const at of [id, ...(employersWithRole.get(id) ?? [])]) {
          if (at === id || rolesAt.get(at)!.length === 1) projectsOfNode(at, projIds);
          clientsOfNode(at, clientIds);
          techsOfNode(at, techIds);
        }
        for (const pid of projIds) {
          clientsOfNode(pid, clientIds);
          techsOfNode(pid, techIds);
        }
      }
      projects = projIds.size;
      clients = clientIds.size;
      technologies = techIds.size;
      technologyList = summarizeTechs(techIds);
      has.set(id, [...projIds, ...clientIds, ...techIds]);
      const held = row.kind === "employer" ? (employersWithRole.get(id) ?? []).map((role) => lightById.get(role)!) : [];
      if (held.length) {
        const dated = held.map((role) => ({ id: role.id, name: role.name, ...datesOfLight(role) }));
        if (from === null && to === null) ({ from, to } = yearsOfRoles(dated));
        const least = [stated, ...held.map((role) => states({ nodeId: role.id }))].reduce((a, b) => (SURE_LAST.indexOf(b.state) > SURE_LAST.indexOf(a.state) ? b : a));
        roles = { count: held.length, latest: latestRole(dated).name, state: least.state, takenIn: least.takenIn };
      }
    } else if (row.kind === "project") {
      const named = new Map<number, string>();
      // A project of a job is for that job's employer, whether or not it is tied to the employer itself.
      for (const emp of employersForProject(id)) named.set(emp.id, emp.name);
      for (const e of visibleOut.get(id) ?? []) {
        const target = lightById.get(e.to);
        if (target?.kind === "client" && (e.relation === "client_of" || e.relation === "part_of")) named.set(target.id, target.name);
      }
      for (const e of visibleIn.get(id) ?? []) {
        const src = lightById.get(e.from);
        if (src?.kind === "client" && e.relation === "client_of") named.set(src.id, src.name);
      }
      forWhom = [...named.values()];
      const forWhomIds = [...named.keys()];
      const techIds = new Set<number>();
      techsOfNode(id, techIds);
      technologies = techIds.size;
      technologyList = summarizeTechs(techIds);
      has.set(id, [...forWhomIds, ...techIds]);
    } else if (TECH_KINDS.has(row.kind)) {
      // A tie counts in either direction, as it does on a role's page. A piece of work waits while all its ties do.
      const workIds = new Map<number, boolean>();
      const use = (work: number, waits: boolean) => void workIds.set(work, waits && (workIds.get(work) ?? true));
      for (const e of visibleIn.get(id) ?? []) {
        if (TECH_RELATIONS.has(e.relation) && WORK_KINDS.has(lightById.get(e.from)!.kind)) use(e.from, e.waits);
      }
      for (const e of visibleOut.get(id) ?? []) {
        if (TECH_RELATIONS.has(e.relation) && WORK_KINDS.has(lightById.get(e.to)!.kind)) use(e.to, e.waits);
      }
      const rawSpans: UseSpan[] = [], counts = [...workIds.values()].some((waiting) => !waiting);
      const jobEntries: Array<{ name: string; sortKey: number; id: number; span: UseSpan | null; waits: boolean }> = [];
      let span: UseSpan | null = null;
      let waits = false;
      const placeEntry = (nodeId: number, sortKey: number) => jobEntries.push({ name: placeName(named(nodeId)), sortKey, id: nodeId, span, waits });
      for (const [wid, workWaits] of workIds) {
        const w = lightById.get(wid)!;
        const d = datesOfLight(w);
        // An employer with no years of its own has those of the roles there.
        const at = w.kind === "employer" ? (visibleIn.get(wid) ?? []).filter((e) => e.relation === "role_at").map((e) => lightById.get(e.from)!) : [];
        const roles = !d.from && !d.to ? at : [];
        for (const kept of [w, ...roles].map((one) => one.datesHeld?.())) if (kept?.from || kept?.to) useDatesHeld = { from: kept.from || useDatesHeld?.from === true, to: kept.to || useDatesHeld?.to === true };
        // The stay there, as the opened page has it (staysAt in src/opened.ts). Of several stays nothing says which.
        const stays = mergeUseSpans(at.map(datesOfLight).filter((one) => one.from !== null));
        span = stays.length ? (stays.length === 1 ? stays[0]! : null) : d.from || d.to ? { from: d.from, to: d.to } : null;
        waits = workWaits;
        // What waits gives no year beside what counts: the page's head says it so too.
        if (span && (!waits || !counts)) rawSpans.push(span);
        const sortKey = d.to === "going" ? 9999 : (yearOf(d.to) ?? yearOf(d.from) ?? 0);
        if (w.kind === "role" || w.kind === "project") {
          const emps = employersOfVisibleNode(w.id);
          if (emps.length && !(w.kind === "role" && emps.length > 1)) {
            for (const emp of emps) placeEntry(emp.id, sortKey);
          } else {
            placeEntry(w.id, sortKey);
          }
        } else {
          placeEntry(w.id, sortKey);
        }
      }
      jobEntries.sort((a, b) => (b.sortKey !== a.sortKey ? b.sortKey - a.sortKey : a.id - b.id));
      const jobs = new Map<number, string>();
      for (const entry of jobEntries) if (!jobs.has(entry.id)) jobs.set(entry.id, entry.name);
      const uniqueJobs = [...jobs.values()];
      if (opts.one !== undefined) {
        usedAt = [...jobs.keys()].map((place) => {
          const here = jobEntries.filter((entry) => entry.id === place);
          return {
            ...named(place),
            spans: mergeUseSpans(here.flatMap((entry) => (entry.span ? [entry.span] : []))),
            ...(here.every((entry) => entry.waits) ? { waits: true } : {}),
          };
        });
      }
      has.set(id, [...jobs.keys(), ...workIds.keys()]);
      whereField = { names: uniqueJobs.slice(0, 3), more: Math.max(0, uniqueJobs.length - 3) };
      useSpans = mergeUseSpans(rawSpans);
      if (useSpans.length > 0) {
        from = useSpans.find((s) => s.from !== null)?.from ?? null;
        to = useSpans.some((s) => s.to === "going")
          ? "going"
          : (useSpans[useSpans.length - 1]!.to ?? null);
      }
    }

    if (row.kind === "client" && opts.one !== undefined) clientOf = clientTies(id);

    const sources = sourceCounts.get(id) ?? 0;

    return {
      link: `sosia:fact/${id}`,
      kind: row.kind,
      name: row.name,
      summary: row.summary,
      // The level that stands, as prove() gives it: not one that was only proposed since, and none for a withdrawn fact.
      level: stands?.level ?? null,
      ...(stands && !stands.level && told.hides(row.id).levelNotShown ? { levelNotShown: true as const } : {}),
      ...(unsaid.has(row.id) ? { levelNotConfirmed: unsaid.get(row.id)! } : {}),
      confirmation: row.confirmation_state,
      confirmed: row.confirmation_state === "owner_confirmed",
      saidByGigradar: row.confirmation_state !== "owner_confirmed" && db.prepare("SELECT 1 FROM piece_origin WHERE piece = ? AND program = 'gigradar' AND said_yes = 1").get(`sosia:fact/${id}`) !== undefined,
      withdrawn: row.invalidated_at !== null,
      validFrom: node?.validFrom ?? null,
      validTo: node?.validTo ?? null,
      end: node?.end ?? "unknown",
      datesRead: node?.datesRead ?? false,
      ...(said ? { certificate: { issuer: said.issuer, credentialId: said.credentialId }, version: said.version, issuer: said.issuer, paper: said.paper, certificateSeen: said.seen } : {}),
      ...(which ? { whichVersion: whichVersion(which) } : {}),
      certificates: (certificates.get(id) ?? []).map((c) => (heldTargets.has(`node:${c.link.slice("sosia:fact/".length)}`) ? { ...c, datesHeld: true } : c)),
      employers: employerEntries.map((entry) => entry.name),
      employerStates: employerEntries.map((entry) => entry.state),
      ...(row.kind === "role" || row.kind === "project" ? { employerRefs: [...new Map([...employerEntries.map((e) => [e.employer, e.name] as const), ...(row.kind === "project" ? employersForProject(id) : []).map((e) => [e.id, e.name] as const)])].map(([at, name]) => ({ link: `sosia:fact/${at}`, name })) } : {}),
      lastPracticedAt: row.last_practiced_at,
      proof,
      proofMeans: PROOF_MEANS[proof],
      answer: stands?.answer ?? (row.invalidated_at ? "withdrawn" : "not proven yet"),
      fresh: computeFreshness({ fluencyTier: row.fluency_tier, lastPracticedAt: row.last_practiced_at, validTo: node?.validTo ?? null }, now),
      evidence: evidence.length - held + (certificates.get(id) ?? []).length,
      held: said ? Math.min(held, 1) : held,
      life: lifeOf(node?.attributes),
      lifeWords: lifeWords(lifeOf(node?.attributes)),
      ...((mark) => ({ years: mark.years, practiceWords: mark.words }))(practiceSpan({ validFrom: node?.validFrom ?? null, validTo: node?.validTo ?? null, lastPracticedAt: row.last_practiced_at, attributes: node?.attributes ?? {} }, pieceDates.get(id) ?? [], now.toISOString())),
      sources,
      state: stated.state,
      takenIn: stated.takenIn,
      from,
      to,
      ...(useSpans !== undefined ? { useSpans } : {}),
      ...(useDatesHeld ? { useDatesHeld } : {}),
      ...(usedAt !== undefined ? { usedAt } : {}),
      ...(clientOf !== undefined ? { clientOf } : {}),
      ...(roles !== undefined ? { roles } : {}),
      ...(projects !== undefined ? { projects } : {}),
      ...(clients !== undefined ? { clients } : {}),
      ...(technologies !== undefined ? { technologies } : {}),
      ...(forWhom !== undefined ? { forWhom } : {}),
      ...(whereField !== undefined ? { where: whereField } : {}),
      ...(technologyList !== undefined ? { technologyList } : {}),
    };
  });
  // What waits around the rows of this page, and only of this page, in one scan.
  const saidNo = new Map<number, number[]>();
  for (const edge of snap.edges) {
    if (snap.edgeStates.get(edge.id)?.state !== "denied") continue;
    for (const [end, other] of [[edge.a, edge.b], [edge.b, edge.a]] as const) saidNo.set(end, [...(saidNo.get(end) ?? []), other]);
  }
  const waiting = waitingForRows(
    db,
    {
      work: () =>
        [...lightById.values()]
          .filter((n) => (n.kind === "role" || n.kind === "employer" || n.kind === "project") && isVisibleNode(n.id))
          .map((n) => ({ id: n.id, kind: n.kind, name: n.name, attributes: n.attributes, from: datesOfLight(n).from })),
      employersOf: (nodeId) => (lightById.get(nodeId)!.kind === "project" ? employersForProject(nodeId) : employersOfVisibleNode(nodeId)).map((e) => e.id),
      scope: (nodeId, kind) => {
        if (kind === "project") return new Set([nodeId]);
        if (kind === "role") return new Set([nodeId, ...roleWork(nodeId).all.projects]);
        const found = new Set([nodeId]);
        for (const e of visibleIn.get(nodeId) ?? []) {
          const from = lightById.get(e.from)!.kind;
          if ((e.relation === "role_at" && from === "role") || (e.relation === "part_of" && from === "project")) found.add(e.from);
        }
        for (const role of employersWithRole.get(nodeId) ?? []) if (rolesAt.get(role)!.length === 1) projectsOfNode(role, found);
        return found;
      },
      node: (nodeId) => (liveNodeIds.has(nodeId) ? lightById.get(nodeId) : undefined),
      tied: (nodeId) => [...(visibleOut.get(nodeId) ?? []).map((e) => e.to), ...(visibleIn.get(nodeId) ?? []).map((e) => e.from)],
      refused: (nodeId) => saidNo.get(nodeId) ?? [],
      visible: isVisibleNode,
      shows,
    },
    pageSlice.map((row) => ({ id: Number(row.id), kind: row.kind, name: row.name, has: has.get(Number(row.id)) ?? [] })),
    source,
  );

  const facts = built.map((fact, i): FactRow => {
    const row = pageSlice[i]!;
    const id = Number(row.id);
    const around = lookAround(graph, id);
    const here = waiting.get(id);
    // A waiting line that is held is on file too, and not to be said to be missing.
    for (const [relation, count] of Object.entries(here?.held ?? {}) as Array<[keyof Waiting, number]>) if (count) around[relation].held = around.under.held = true;
    const waits: Partial<Record<Relation, boolean>> = {};
    for (const [relation, count] of Object.entries(here?.waiting ?? {}) as Array<[keyof Waiting, number]>) if (count) waits[relation] = waits.under = true;
    // A technology's years are those of its work: with no date at all, and work that waits, so do its years.
    if (TECH_KINDS.has(row.kind) && waits.used && fact.from === null && fact.to === null) waits.start = waits.end = true;
    const found = presenceOf(
      // A role's row counts what is placed with it; what stands elsewhere in sight is not its own.
      row.kind === "role" ? { ...around, project: { shown: false, held: around.project.held }, client: { shown: false, held: around.client.held }, technology: { shown: false, held: around.technology.held } } : around,
      {
        sources: fact.sources > 0,
        employer: fact.employers.length > 0 || (row.kind === "project" && employersForProject(id).length > 0),
        project: (fact.projects ?? 0) > 0,
        client: (fact.clients ?? 0) > 0,
        technology: (fact.technologies ?? 0) > 0,
        used: (fact.where?.names.length ?? 0) > 0,
        start: fact.from !== null,
        end: fact.to !== null,
      },
      waits,
    );
    // Of what the owner said no to, or withdrew, nothing is said to be missing: its work is left out, not absent.
    const quiet = row.invalidated_at !== null || fact.state === "denied";
    return {
      presence: quiet ? silent() : found,
      ...fact,
      ...(!quiet && here && Object.values(here.waiting).some(Boolean) ? { waiting: here.waiting } : {}),
    };
  });
  return {
    items: facts,
    next: picked.length > limit ? (byName ? nameCursor(pageIds[pageIds.length - 1]!, pageSlice[pageSlice.length - 1]!.name) : String(pageIds[pageIds.length - 1]!)) : null,
  };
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
  /** What the owner calls that source: a paper by its name, what they said as their own word. Null: it has no name. */
  sourceName: string | null;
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
  const holds = evidenceHolds(db), nameOf = sourceNames(db);
  const items = rows.map((row): EvidenceRow => {
    const held = holds(row);
    return {
      link: `sosia:evidence/${row.id}`,
      fact: factOf(row.target),
      from: row.source_kind,
      date: row.created_at,
      held,
      source: held ? null : row.source,
      sourceName: held ? null : nameOf(row.source),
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
  matches?: Array<{link:string;name:string;employer:string|null;from:string|null;to:string|null;summary?:string|null;confirmed?:boolean;notShown?:true}>;
  /** `notShown`: a paper of it is held, so a detail that is null is not shown, which is not the same as not on file. */
  existing?: { confirmed?: boolean; name: string; employer?: string | null; summary: string | null; from: string | null; to: string | null; notShown?: true };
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
export const OWN_WORD = "Your own word";

export function sourceNames(db: DatabaseSync): (source: string | null) => string | null {
  const known = new Map<number, string | null>(), holds = sourceHolds(db), read = hasTable(db, "documents") ? db.prepare("SELECT name FROM documents WHERE id = ?") : null;
  return (source) => {
    // The owner is no paper: what they said is named as theirs, wherever a source is named.
    if (source !== null && OWN_TYPING.test(source)) return OWN_WORD;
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
    const states = statesFor(db, holds), facts = factIdentities(db, edgesShown(db, "owner", undefined, states), states), told = factsShown(db, { evHolds: evidenceHeld }), page = rows.map((row) => waitsAs(row, holds));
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
      const matches = factChoices(change, facts).filter((n) => !factHidden(states, n.id)).map((n) => told.row(n));
      const existingRow = matches.length || key === null ? undefined : db.prepare("SELECT id, name, summary, confirmation_state = 'owner_confirmed' AS confirmed, valid_from AS 'from', valid_to AS 'to' FROM career_nodes WHERE kind = ? AND key = ? AND invalidated_at IS NULL").get(change.kind, key) as ({ id: number } & NonNullable<WaitingRow["existing"]>) | undefined;
      const onFile = existingRow && told.row({ id: Number(existingRow.id), summary: existingRow.summary, valid_from: existingRow.from, valid_to: existingRow.to });
      const existing: WaitingRow["existing"] = existingRow && onFile && !factHidden(states, onFile.id)
        ? { name: existingRow.name, summary: onFile.summary, confirmed: existingRow.confirmed, from: onFile.valid_from, to: onFile.valid_to, ...(told.touched(onFile.id) ? { notShown: true as const } : {}) }
        : undefined;
      if (existing && !known && existingRow) existing.employer = told.employer(Number(existingRow.id), employerOf(Number(existingRow.id), facts));
      if (existing && known) { const dates = certificateIdentity(told.row(known)); existing.from = dates.from ?? null; existing.to = dates.to ?? null; }
      items.push({
        ...(!held && matches.length ? {matches:matches.map(n=>({link:`sosia:fact/${n.id}`,name:n.name,employer:told.employer(n.id,employerOf(n.id,facts)),from:n.valid_from,to:n.valid_to,summary:n.summary,confirmed:n.confirmation_state==='owner_confirmed',...(told.touched(n.id)?{notShown:true as const}:{})}))} : {}),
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
  const told = result && "fact" in result && result.fact ? factsShown(db) : undefined;
  // A paper of it is held: what is missing here is not shown, and the panel does not say that it is not on file.
  const notShown = told && result && "fact" in result && result.fact && told.touched(result.fact.node.id) ? { notShown: true as const } : {};
  if (result && "fact" in result && result.fact && result.fact.node.kind !== "certification") return { ...result, fact: { ...result.fact, ...notShown, evidence: result.fact.evidence.map(e => ({ ...e, context: context(e.source, result.fact.node.id) })) } };
  if (!result || !("fact" in result) || !result.fact || result.fact.node.kind !== "certification") return result;
  const onFile = getCareerNode(result.fact.node.id, { db }), node = onFile && told!.node(onFile);
  return { ...result, fact: { ...result.fact, ...notShown, evidence: result.fact.evidence.map(e => ({ ...e, context: context(e.source, result.fact.node.id) })), certificate: {
    issuer: typeof node?.attributes.issuer === "string" ? node.attributes.issuer : null,
    credentialId: typeof node?.attributes.credentialId === "string" ? node.attributes.credentialId : null,
  } } };
}
