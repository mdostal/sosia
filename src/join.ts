// Two names that are one thing, in the record (story rt-84, PANT-4880).
// Joins two facts of one kind in one atomic write(), keeping every row's history so undo
// walks `moved` backwards to the exact pre-join state. Never writes a second employer edge
// for one fact, never turns a yes on `drop` itself into a yes on `keep`, and never stores names
// or paper words in `joins.moved`. A tie is one thing under both names: the owner's yes to it stays (rt-85).
import type { DatabaseSync } from "node:sqlite";

import { OWN_TYPING, sourceKeyOf } from "./distinct-sources.ts";
import {
  CAREER_FACETS,
  careerNodeKey,
  getCareerNode,
  invalidateCareerEdge,
  invalidateCareerNode,
  linkCareerNodes,
  removeCareerEdge,
  type CareerEdgeRelation,
  type CareerNode,
  type CareerNodeKind,
  type ConfirmationState,
} from "./graph/index.ts";
import { lifeOf } from "./graph/life.ts";
import { firstDay, lastDay } from "./suggestion-identity.ts";
import { datesOfRow, severalEmployers } from "./graph/store.ts";
import { evidenceHolds, evidenceSetAside } from "./held.ts";
import { getMeta } from "./home.ts";
import { activeJoinedSources, joinedInto, joinedTrail } from "./joined.ts";
import { keepCertificatesOne, reindexFact, write } from "./record.ts";

export { activeJoinedSources, joinedInto, joinedTrail };
import { sourceHolds } from "./recording-hold.ts";
import { edgesShown, statesFor } from "./state.ts";
import { factIdentities } from "./suggestion-identity.ts";
import { type FactsShown, factsShown } from "./fact-shown.ts";
import { attributesShown } from "./held-names.ts";
import { emptyAgain, fillFrom, lastPiece, type FillEntry, type Stood } from "./join-fill.ts";
import { giveUpFills } from "./join-held.ts";
import { keepName } from "./kept-names.ts";
import { dropMarks, everForgotten, giveMarksBack, takeMarks, type HadMarks } from "./own-marks.ts";
import { saidTwo } from "./same-name-key.ts";
import { standing } from "./twin.ts";
import { dropFact, settleApart } from "./yes-went.ts";

/** Kinds that may be joined. Certificates are excluded (D29: their number and date tell them apart). */
export const JOINABLE_KINDS: readonly CareerNodeKind[] = ["skill", "employer", "role", "client", "project"];
const JOINABLE_SET = new Set<CareerNodeKind>(JOINABLE_KINDS);

export type JoinErrorCode = "not_found" | "refused";

/** Fixed-message errors for joining and undoing a join; never carry words of any paper. */
export class JoinError extends Error {
  readonly code: JoinErrorCode;
  constructor(code: JoinErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface Side {
  link: string;
  name: string;
  kind: CareerNodeKind;
  employer: string | null;
  from: string | null;
  to: string | null;
  ties: string[];
  sources: number;
  yes: boolean;
}

export interface JoinLook {
  keep: Side;
  drop: Side;
  doubled: number;
  refused: string | null;
}

/**
 * Compact id-only record of what a join changed, walked backwards by `undoJoin` and scrubbed by `forget-twin.ts`.
 * Holds zero names and zero paper words.
 */
export type MovedEntry =
  | { t: "meta"; seq: number; keepAt: string; keepYes: string | null; ans: number; auto: number; aside: number }
  | { t: "edge_new"; id: number; from?: number; origin?: 1; st?: number }
  | { t: "edge_drop"; id: number; at: string; to?: number }
  | { t: "auto_edge"; id: number; was: number; to: number }
  | { t: "ev_edge"; id: number; was: number; to: number; toAt?: string; toSt?: number }
  /** The tie that stays had no yes of the owner's and the one that went did: `id` has it now, `st` and `at` are what it had. `gone`: the paper it rested on was forgotten since. */
  | { t: "edge_yes"; id: number; was: number; st: number; at: string; gone?: 1 }
  | { t: "ev_node"; id: number; was: number }
  | { t: "ver"; id: number; was: number; at: string }
  | { t: "ev_ver"; id: number; was: number; to: number }
  | { t: "facet"; id: number; f: number; at: string }
  | { t: "dates"; id: number; f: 0 | 1; to: 0 | 1; at: string; y?: number; over?: 1; stood?: Stood[] }
  | FillEntry
  | ({ t: "marks"; id: number } & HadMarks)
  /** Papers of the kept fact's own, or of a tie of it, were forgotten since, and with them its yes (yes-went.ts). */
  | { t: "went"; node?: string; edges?: Array<[number, string]> }
  | { t: "drop"; id: number; at: string };

const STATE_OF: readonly ConfirmationState[] = ["inferred", "proposed", "owner_confirmed"];
const STATE_CODE: Readonly<Record<ConfirmationState, number>> = { inferred: 0, proposed: 1, owner_confirmed: 2 };

interface RawNodeRow {
  id: number;
  kind: CareerNodeKind;
  key: string;
  name: string;
  attributes: string;
  valid_from: string | null;
  valid_to: string | null;
  invalidated_at: string | null;
  confirmation_state: ConfirmationState;
  updated_at: string;
}

interface RawEdgeRow {
  id: number;
  from_id: number;
  to_id: number;
  relation: CareerEdgeRelation;
  rationale: string | null;
  bridge_ref: string | null;
  valid_from: string | null;
  valid_to: string | null;
  invalidated_at: string | null;
  evidence_refs: string | null;
  confidence: number | null;
  confirmation_state: ConfirmationState;
  updated_at: string;
}

interface JoinRow {
  id: number;
  keep_id: number;
  drop_id: number;
  moved: string;
  joined_at: string;
  undone_at: string | null;
}

const hasTable = (db: DatabaseSync, table: string): boolean =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

function parseAttr(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function parseRefs(raw: string | null): string[] {
  try {
    const parsed = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((ref): ref is string => typeof ref === "string") : [];
  } catch {
    return [];
  }
}

function isSkillPair(relation: string): boolean {
  return relation === "uses_skill" || relation === "practiced_in";
}

function isOwnerSelfEvidence(row: { source_kind: string; source: string }): boolean {
  return row.source_kind === "owner" && /^sosia:(?:suggestion|fact|edge)\//.test(row.source);
}

/** Normalized key identifying the logical tie an edge represents relative to one endpoint (`owner`). */
function edgeMatchKey(edge: { from_id: number; to_id: number; relation: string }, owner: number): string {
  const other = edge.from_id === owner ? edge.to_id : edge.from_id;
  if (isSkillPair(edge.relation)) return `skill:${other}`;
  const dir = edge.from_id === owner ? "out" : "in";
  return `${dir}:${edge.relation}:${other}`;
}

/** Employer scope keys for a role node, consulting live employer edges first and then attributes.suggestionEmployer. */
function roleEmployerKeys(db: DatabaseSync, row: RawNodeRow, employerKeyMap: ReadonlyMap<string, string>): Set<string> {
  const keys = new Set<string>();
  const edgeRows = db
    .prepare(
      `SELECT e.to_id, n.name FROM career_edges e JOIN career_nodes n ON n.id = e.to_id
       WHERE e.from_id = ? AND e.relation IN ('role_at', 'part_of') AND n.kind = 'employer' AND e.invalidated_at IS NULL AND n.invalidated_at IS NULL`,
    )
    .all(row.id) as Array<{ to_id: number; name: string }>;
  // Two employers of one name are not two that differ, until the owner says they are two (same-name.ts asks).
  const apart = saidTwo(db);
  for (const e of edgeRows) {
    const named = employerKeyMap.get(careerNodeKey("employer", e.name)), own = `node:${e.to_id}`;
    keys.add(named?.startsWith("node:") && !apart(Number(named.slice(5)), Number(e.to_id)) ? named : own);
  }
  if (keys.size) return keys;
  const attr = parseAttr(row.attributes);
  if (typeof attr.suggestionEmployerId === "number" && Number.isInteger(attr.suggestionEmployerId)) {
    const resolved = joinedInto(db, attr.suggestionEmployerId) ?? attr.suggestionEmployerId;
    const emp = db.prepare("SELECT id FROM career_nodes WHERE id = ? AND kind = 'employer' AND invalidated_at IS NULL").get(resolved) as { id: number } | undefined;
    if (emp) {
      keys.add(`node:${emp.id}`);
      return keys;
    }
  }
  if (typeof attr.suggestionEmployer === "string" && attr.suggestionEmployer.trim()) {
    const raw = careerNodeKey("employer", attr.suggestionEmployer);
    if (raw) keys.add(employerKeyMap.get(raw) ?? raw);
  }
  return keys;
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const item of a) if (!b.has(item)) return false;
  return true;
}

function refusalReason(db: DatabaseSync, keepRow: RawNodeRow, dropRow: RawNodeRow, keepNode: CareerNode, dropNode: CareerNode, sameName = false): string | null {
  if (getMeta(db, "mode") === "mirror") {
    return "This twin is a mirror: another program owns its records, so nothing is written to it here";
  }
  if (keepRow.id === dropRow.id) {
    return "A fact cannot be joined with itself";
  }
  if (keepRow.invalidated_at !== null || dropRow.invalidated_at !== null) {
    return "A withdrawn fact cannot be joined";
  }
  // Only the owner's own answer to "are these one?" (same-name.ts) puts two certificates together: a number, giver or date that differs stood in the question.
  if (!sameName && keepRow.kind === "certification" && dropRow.kind === "certification") {
    return "Certificates are not joined; their number and date tell them apart";
  }
  if (keepRow.kind !== dropRow.kind) {
    return "Two facts of different kinds cannot be joined";
  }
  if (!sameName && !JOINABLE_SET.has(keepRow.kind)) {
    return "Only skills, employers, roles, clients and projects can be joined";
  }
  const keepDenied = keepNode.confirmationState !== "owner_confirmed" && standing(db, keepNode).answer === "denied by the owner";
  const dropDenied = dropNode.confirmationState !== "owner_confirmed" && standing(db, dropNode).answer === "denied by the owner";
  if (keepDenied || dropDenied) {
    return "A denied fact cannot be joined";
  }
  const keepLife = lifeOf(keepNode.attributes);
  const dropLife = lifeOf(dropNode.attributes);
  // Said one by the owner, the stricter mark of the two stays (own-marks.ts).
  if (!sameName && dropLife === "outside" && keepLife !== "outside") {
    return "A fact marked outside work cannot be joined into one that is not marked outside work";
  }
  if (!sameName && dropLife === "work" && keepLife !== "work") {
    return "A fact marked work cannot be joined into one that is not marked work";
  }
  if (keepRow.kind === "role") {
    const identities = factIdentities(db);
    const keepEmps = roleEmployerKeys(db, keepRow, identities.employerKeys);
    const dropEmps = roleEmployerKeys(db, dropRow, identities.employerKeys);
    if (keepEmps.size > 0 && dropEmps.size > 0 && !sameSet(keepEmps, dropEmps)) {
      return "Two roles at different employers cannot be joined";
    }
  }
  return null;
}

function datesHeldForNode(
  db: DatabaseSync,
  nodeId: number,
  holds: ReturnType<typeof sourceHolds>,
  evHolds: ReturnType<typeof evidenceHolds>,
  aside: ReadonlySet<number>,
  states: ReturnType<typeof statesFor>,
): boolean {
  if (states({ nodeId }).state === "held") return true;
  const evRows = db
    .prepare("SELECT id, source, source_kind, stance FROM career_evidence WHERE target = ?")
    .all(`node:${nodeId}`) as Array<{ id: number; source: string; source_kind: string; stance: string | null }>;
  const sourcePieces = evRows.filter((ev) => !aside.has(Number(ev.id)) && ev.stance !== "denies" && !isOwnerSelfEvidence(ev));
  return sourcePieces.length > 0 && !sourcePieces.some((ev) => evHolds(ev) === null && holds(ev.source) === null);
}

function buildSide(
  db: DatabaseSync,
  row: RawNodeRow,
  several: (id: number) => boolean,
  shows: (edgeId: number) => boolean,
  holds: ReturnType<typeof sourceHolds>,
  evHolds: ReturnType<typeof evidenceHolds>,
  aside: ReadonlySet<number>,
  sourceKey: ReturnType<typeof sourceKeyOf>,
  states: ReturnType<typeof statesFor>,
  details: FactsShown,
): { side: Side; visibleEdges: Array<{ id: number; from_id: number; to_id: number; relation: string; other_id: number; other_name: string; other_kind: CareerNodeKind }> } {
  const rowDatesHeld = datesHeldForNode(db, row.id, holds, evHolds, aside, states);
  const { from, to } = rowDatesHeld ? { from: null, to: null } : datesOfRow(details.row(row), several);
  const edgeRows = db
    .prepare(
      `SELECT e.id, e.from_id, e.to_id, e.relation,
              CASE WHEN e.from_id = ? THEN t.id ELSE f.id END AS other_id,
              CASE WHEN e.from_id = ? THEN t.name ELSE f.name END AS other_name,
              CASE WHEN e.from_id = ? THEN t.kind ELSE f.kind END AS other_kind
       FROM career_edges e
       JOIN career_nodes f ON f.id = e.from_id
       JOIN career_nodes t ON t.id = e.to_id
       WHERE (e.from_id = ? OR e.to_id = ?) AND e.invalidated_at IS NULL AND f.invalidated_at IS NULL AND t.invalidated_at IS NULL
       ORDER BY e.id`,
    )
    .all(row.id, row.id, row.id, row.id, row.id) as Array<{
    id: number;
    from_id: number;
    to_id: number;
    relation: string;
    other_id: number;
    other_name: string;
    other_kind: CareerNodeKind;
  }>;
  const visibleEdges = edgeRows.filter((e) => shows(Number(e.id)));
  const hasHiddenEmployerEdge = edgeRows.some(
    (e) => e.from_id === row.id && (e.relation === "role_at" || e.relation === "part_of") && e.other_kind === "employer" && !shows(Number(e.id)),
  );

  let employer: string | null = null;
  for (const e of visibleEdges) {
    if (e.from_id === row.id && (e.relation === "role_at" || e.relation === "part_of") && e.other_kind === "employer") {
      employer = e.other_name;
      break;
    }
  }
  if (!employer && !hasHiddenEmployerEdge && !rowDatesHeld && (row.kind === "role" || row.kind === "project" || row.kind === "outcome")) {
    const attr = attributesShown(db, row.name, parseAttr(details.row(row).attributes), states, holds);
    if (typeof attr.suggestionEmployer === "string" && attr.suggestionEmployer.trim()) {
      employer = attr.suggestionEmployer.trim();
    }
  }

  const ties = [...new Set(visibleEdges.map((e) => e.other_name))].sort((a, b) => a.localeCompare(b));
  const sources = new Set<string>();
  const evRows = db
    .prepare("SELECT id, source, source_kind, stance FROM career_evidence WHERE target = ?")
    .all(`node:${row.id}`) as Array<{ id: number; source: string; source_kind: string; stance: string | null }>;
  for (const ev of evRows) {
    if (aside.has(Number(ev.id)) || ev.stance === "denies" || isOwnerSelfEvidence(ev) || OWN_TYPING.test(ev.source)) continue;
    if (evHolds(ev) !== null || holds(ev.source) !== null) continue;
    sources.add(sourceKey(ev.source, ev.source_kind));
  }

  return {
    side: {
      link: `sosia:fact/${row.id}`,
      name: row.name,
      kind: row.kind,
      employer,
      from,
      to,
      ties,
      sources: sources.size,
      yes: row.confirmation_state === "owner_confirmed",
    },
    visibleEdges,
  };
}

/**
 * Pure read: previews joining `drop` into `keep`, counting visible shared ties (`doubled`)
 * and returning a plain refusal sentence when joining is not allowed. Writes nothing.
 */
export function joinLook(db: DatabaseSync, keep: number, drop: number): JoinLook {
  const keepRow = db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(keep) as RawNodeRow | undefined;
  if (!keepRow) throw new JoinError("not_found", `No fact ${keep}`);
  const dropRow = db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(drop) as RawNodeRow | undefined;
  if (!dropRow) throw new JoinError("not_found", `No fact ${drop}`);
  const keepNode = getCareerNode(keep, { db })!;
  const dropNode = getCareerNode(drop, { db })!;

  const holds = sourceHolds(db);
  const evHolds = evidenceHolds(db, holds);
  const aside = evidenceSetAside(db);
  const states = statesFor(db, holds);
  const shows = edgesShown(db, "owner", undefined, states);
  const sourceKey = sourceKeyOf(db);
  const several = severalEmployers(db), details = factsShown(db, { evHolds, aside });

  const keepBuilt = buildSide(db, keepRow, several, shows, holds, evHolds, aside, sourceKey, states, details);
  const dropBuilt = buildSide(db, dropRow, several, shows, holds, evHolds, aside, sourceKey, states, details);
  const refused = refusalReason(db, keepRow, dropRow, keepNode, dropNode);

  let doubled = 0;
  if (keep !== drop) {
    const keepKeys = new Set(keepBuilt.visibleEdges.map((e) => edgeMatchKey(e, keep)));
    for (const e of dropBuilt.visibleEdges) {
      if (e.other_id === keep) continue;
      if (keepKeys.has(edgeMatchKey(e, drop))) doubled += 1;
    }
  }

  return { keep: keepBuilt.side, drop: dropBuilt.side, doubled, refused };
}

function currentMaxSeq(db: DatabaseSync): number {
  if (!hasTable(db, "suggestions")) return 0;
  const row = db
    .prepare("SELECT COALESCE(MAX(CAST(json_extract(undo, '$.seq') AS INTEGER)), 0) AS m FROM suggestions WHERE undo IS NOT NULL")
    .get() as { m: number };
  return Number(row.m ?? 0);
}

function maxRowId(db: DatabaseSync, table: string, col = "rowid"): number {
  if (!hasTable(db, table)) return 0;
  const row = db.prepare(`SELECT COALESCE(MAX(${col}), 0) AS m FROM ${table}`).get() as { m: number };
  return Number(row.m ?? 0);
}

/** Finds a live edge on `keep` matching the edge `E` moved from `drop` to `(newFrom, newTo)`. */
function findLiveMatchingEdge(
  db: DatabaseSync,
  keep: number,
  newFrom: number,
  newTo: number,
  relation: CareerEdgeRelation,
  isEmployerEdge: boolean,
): RawEdgeRow | undefined {
  if (isSkillPair(relation)) {
    const other = newFrom === keep ? newTo : newFrom;
    return db
      .prepare(
        `SELECT * FROM career_edges
         WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
           AND relation IN ('uses_skill', 'practiced_in')
           AND invalidated_at IS NULL
         ORDER BY relation <> ?, id
         LIMIT 1`,
      )
      .get(keep, other, other, keep, relation) as RawEdgeRow | undefined;
  }
  if (isEmployerEdge) {
    return db
      .prepare(
        `SELECT * FROM career_edges
         WHERE from_id = ? AND to_id = ? AND relation IN ('role_at', 'part_of') AND invalidated_at IS NULL
         ORDER BY relation <> ?, id
         LIMIT 1`,
      )
      .get(newFrom, newTo, relation) as RawEdgeRow | undefined;
  }
  return db
    .prepare("SELECT * FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = ? AND invalidated_at IS NULL LIMIT 1")
    .get(newFrom, newTo, relation) as RawEdgeRow | undefined;
}

/** Finds a withdrawn edge on `keep` matching the edge `E` moved from `drop` to `(newFrom, newTo)` (including skill pairs and employer edges). */
function findWithdrawnMatchingEdge(
  db: DatabaseSync,
  keep: number,
  newFrom: number,
  newTo: number,
  relation: CareerEdgeRelation,
  isEmployerEdge: boolean,
): { id: number } | undefined {
  if (isSkillPair(relation)) {
    const other = newFrom === keep ? newTo : newFrom;
    return db
      .prepare(
        `SELECT id FROM career_edges
         WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
           AND relation IN ('uses_skill', 'practiced_in')
           AND invalidated_at IS NOT NULL
         LIMIT 1`,
      )
      .get(keep, other, other, keep) as { id: number } | undefined;
  }
  if (isEmployerEdge) {
    return db
      .prepare(
        `SELECT id FROM career_edges
         WHERE from_id = ? AND to_id = ? AND relation IN ('role_at', 'part_of') AND invalidated_at IS NOT NULL
         LIMIT 1`,
      )
      .get(newFrom, newTo) as { id: number } | undefined;
  }
  return db
    .prepare("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = ? AND invalidated_at IS NOT NULL LIMIT 1")
    .get(newFrom, newTo, relation) as { id: number } | undefined;
}

/**
 * Joins `drop` into `keep` in one atomic `write()`.
 * Moves edges, evidence, versions and facets to `keep`, fills missing dates on `keep`,
 * withdraws `drop` without deleting it, and records id-only undo steps in `joins`.
 */
export function joinFacts(home: string, keep: number, drop: number, opts?: { now?: Date; sameName?: true }): { join: number; keep: string } {
  const now = (opts?.now ?? new Date()).toISOString();
  return write(home, (db) => {
    const keepRow = db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(keep) as RawNodeRow | undefined;
    if (!keepRow) throw new JoinError("not_found", `No fact ${keep}`);
    const dropRow = db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(drop) as RawNodeRow | undefined;
    if (!dropRow) throw new JoinError("not_found", `No fact ${drop}`);
    const keepNode = getCareerNode(keep, { db })!;
    const dropNode = getCareerNode(drop, { db })!;

    const refused = refusalReason(db, keepRow, dropRow, keepNode, dropNode, opts?.sameName);
    if (refused) throw new JoinError("refused", refused);

    const moved: MovedEntry[] = [];
    const ownerYesRow = hasTable(db, "owner_yes")
      ? (db.prepare("SELECT said_at FROM owner_yes WHERE node_id = ?").get(keep) as { said_at: string } | undefined)
      : undefined;
    moved.push({
      t: "meta",
      seq: currentMaxSeq(db),
      keepAt: keepRow.updated_at,
      keepYes: ownerYesRow?.said_at ?? null,
      ans: maxRowId(db, "question_answers"),
      auto: maxRowId(db, "auto_accepts", "id"),
      aside: maxRowId(db, "evidence_set_aside"),
    });

    const holds = sourceHolds(db);
    const evHolds = evidenceHolds(db, holds);
    const aside = evidenceSetAside(db);
    const states = statesFor(db, holds);
    const dropDatesHeld = datesHeldForNode(db, drop, holds, evHolds, aside, states);
    const several = severalEmployers(db);
    const keepDates = datesOfRow(keepRow, several);
    const dropDates = dropDatesHeld ? { from: null, to: null } : datesOfRow(dropRow, several);

    const hasEvidenceAt = db.prepare("SELECT 1 FROM career_evidence WHERE target = ? AND source = ? AND passage = ? LIMIT 1");
    const moveEvidence = db.prepare("UPDATE career_evidence SET target = ? WHERE id = ?");
    const listTargetEvidence = db.prepare("SELECT id, source_kind, source, passage FROM career_evidence WHERE target = ? ORDER BY id");
    const hasOrigin = hasTable(db, "piece_origin");
    const readOrigin = hasOrigin ? db.prepare("SELECT program, said_yes FROM piece_origin WHERE piece = ?") : null;
    const writeOrigin = hasOrigin ? db.prepare("INSERT OR REPLACE INTO piece_origin (piece, program, said_yes) VALUES (?, ?, ?)") : null;
    const hasAuto = hasTable(db, "auto_accepts");
    const readAuto = hasAuto ? db.prepare("SELECT id FROM auto_accepts WHERE target = ? AND state = 'active' ORDER BY id") : null;
    const moveAuto = hasAuto ? db.prepare("UPDATE auto_accepts SET target = ? WHERE id = ?") : null;
    const nodeKindStmt = db.prepare("SELECT kind FROM career_nodes WHERE id = ?");
    const liveEmployerOnStmt = db.prepare(
      `SELECT e.id, e.to_id FROM career_edges e JOIN career_nodes n ON n.id = e.to_id
       WHERE e.from_id = ? AND e.relation IN ('role_at', 'part_of') AND n.kind = 'employer' AND e.invalidated_at IS NULL AND n.invalidated_at IS NULL`,
    );

    const unindexedEdgeEvidence: number[] = [];

    // 1. Move every live edge of `drop` to `keep`.
    const dropEdges = db
      .prepare("SELECT * FROM career_edges WHERE (from_id = ? OR to_id = ?) AND invalidated_at IS NULL ORDER BY id")
      .all(drop, drop) as unknown as RawEdgeRow[];

    // Asked before anything moves, while each yes still stands where the owner gave it.
    const saidYes = new Set(dropEdges.filter((edge) => states({ edgeId: edge.id }).state === "yes").map((edge) => edge.id));

    for (const edge of dropEdges) {
      const other = edge.from_id === drop ? edge.to_id : edge.from_id;

      // Edge directly between `keep` and `drop`: withdraw it.
      if (other === keep) {
        invalidateCareerEdge(edge.id, { db, now });
        moved.push({ t: "edge_drop", id: edge.id, at: edge.updated_at });
        for (const ev of listTargetEvidence.all(`edge:${edge.id}`) as Array<{ id: number }>) {
          unindexedEdgeEvidence.push(Number(ev.id));
        }
        continue;
      }

      const newFrom = edge.from_id === drop ? keep : edge.from_id;
      const newTo = edge.to_id === drop ? keep : edge.to_id;
      const toKind = (nodeKindStmt.get(newTo) as { kind: CareerNodeKind } | undefined)?.kind;
      const isEmployerEdge = (edge.relation === "role_at" || edge.relation === "part_of") && toKind === "employer";

      const existingLive = findLiveMatchingEdge(db, keep, newFrom, newTo, edge.relation, isEmployerEdge);
      if (existingLive) {
        // Keep `keep`'s edge, move `drop`'s non-duplicate, non-owner-self evidence to it, and withdraw `drop`'s edge.
        const target = `edge:${existingLive.id}`;
        const keptState = saidYes.has(edge.id) ? statesFor(db, holds)({ edgeId: existingLive.id }).state : "yes";
        const givesYes = keptState !== "yes" && keptState !== "denied";
        let recordedTargetMeta = false;
        for (const ev of listTargetEvidence.all(`edge:${edge.id}`) as Array<{ id: number; source_kind: string; source: string; passage: string }>) {
          if ((isOwnerSelfEvidence(ev) && !givesYes) || hasEvidenceAt.get(target, ev.source, ev.passage)) {
            unindexedEdgeEvidence.push(Number(ev.id));
            continue;
          }
          moveEvidence.run(target, ev.id);
          moved.push({
            t: "ev_edge",
            id: Number(ev.id),
            was: edge.id,
            to: existingLive.id,
            ...(!recordedTargetMeta ? { toAt: existingLive.updated_at, toSt: STATE_CODE[existingLive.confirmation_state] } : {}),
          });
          recordedTargetMeta = true;
        }
        if (givesYes) {
          db.prepare("UPDATE career_edges SET confirmation_state = 'owner_confirmed', updated_at = ? WHERE id = ?").run(now, existingLive.id);
          moved.push({ t: "edge_yes", id: existingLive.id, was: edge.id, st: STATE_CODE[existingLive.confirmation_state], at: existingLive.updated_at });
        }
        invalidateCareerEdge(edge.id, { db, now });
        moved.push({ t: "edge_drop", id: edge.id, at: edge.updated_at, to: existingLive.id });
        continue;
      }

      // Never revive a previously withdrawn edge on `keep`, and never write a second live employer edge for one fact.
      const existingWithdrawn = findWithdrawnMatchingEdge(db, keep, newFrom, newTo, edge.relation, isEmployerEdge);
      const otherLiveEmployer = isEmployerEdge
        ? (liveEmployerOnStmt.all(newFrom) as Array<{ id: number; to_id: number }>).some((e) => Number(e.id) !== edge.id && Number(e.to_id) !== newTo)
        : false;
      if (existingWithdrawn || otherLiveEmployer) {
        invalidateCareerEdge(edge.id, { db, now });
        moved.push({ t: "edge_drop", id: edge.id, at: edge.updated_at });
        for (const ev of listTargetEvidence.all(`edge:${edge.id}`) as Array<{ id: number }>) {
          unindexedEdgeEvidence.push(Number(ev.id));
        }
        continue;
      }

      // Create the moved edge via src/graph (`linkCareerNodes`) and withdraw `drop`'s edge.
      const created = linkCareerNodes(
        {
          fromId: newFrom,
          toId: newTo,
          relation: edge.relation,
          rationale: edge.rationale,
          bridgeRef: edge.bridge_ref,
          validFrom: edge.valid_from,
          validTo: edge.valid_to,
          evidenceRefs: parseRefs(edge.evidence_refs),
          confidence: edge.confidence,
          confirmationState: edge.confirmation_state,
        },
        { db, now },
      );

      let copiedOrigin = false;
      if (readOrigin && writeOrigin) {
        const origin = readOrigin.get(`sosia:edge/${edge.id}`) as { program: string; said_yes: number } | undefined;
        if (origin) {
          writeOrigin.run(`sosia:edge/${created.id}`, origin.program, origin.said_yes);
          copiedOrigin = true;
        }
      }
      moved.push({
        t: "edge_new",
        id: created.id,
        from: edge.id,
        ...(copiedOrigin ? { origin: 1 as const } : {}),
        st: STATE_CODE[edge.confirmation_state],
      });

      if (readAuto && moveAuto) {
        for (const autoRow of readAuto.all(`edge:${edge.id}`) as Array<{ id: number }>) {
          moveAuto.run(`edge:${created.id}`, autoRow.id);
          moved.push({ t: "auto_edge", id: Number(autoRow.id), was: edge.id, to: created.id });
        }
      }

      const newTarget = `edge:${created.id}`;
      for (const ev of listTargetEvidence.all(`edge:${edge.id}`) as Array<{ id: number; source_kind: string; source: string; passage: string }>) {
        moveEvidence.run(newTarget, ev.id);
        moved.push({ t: "ev_edge", id: Number(ev.id), was: edge.id, to: created.id });
      }

      invalidateCareerEdge(edge.id, { db, now });
      moved.push({ t: "edge_drop", id: edge.id, at: edge.updated_at });
    }

    // 2. Move evidence of `drop` to `keep` (keeping duplicates and owner-self confirmation rows on withdrawn `drop`).
    const keepTarget = `node:${keep}`;
    for (const ev of listTargetEvidence.all(`node:${drop}`) as Array<{ id: number; source_kind: string; source: string; passage: string }>) {
      if (isOwnerSelfEvidence(ev) || hasEvidenceAt.get(keepTarget, ev.source, ev.passage)) continue;
      moveEvidence.run(keepTarget, ev.id);
      moved.push({ t: "ev_node", id: Number(ev.id), was: drop });
    }

    // 3. Move skill versions of `drop` to `keep` (merging evidence when `keep` already has that version).
    const dropVersions = db
      .prepare("SELECT id, version, updated_at FROM career_skill_versions WHERE skill_id = ? ORDER BY id")
      .all(drop) as Array<{ id: number; version: string; updated_at: string }>;
    const keepVersionStmt = db.prepare("SELECT id FROM career_skill_versions WHERE skill_id = ? AND version = ?");
    const moveVersionStmt = db.prepare("UPDATE career_skill_versions SET skill_id = ? WHERE id = ?");
    for (const ver of dropVersions) {
      const existing = keepVersionStmt.get(keep, ver.version) as { id: number } | undefined;
      if (!existing) {
        moveVersionStmt.run(keep, ver.id);
        moved.push({ t: "ver", id: Number(ver.id), was: drop, at: ver.updated_at });
      } else {
        const target = `version:${existing.id}`;
        for (const ev of listTargetEvidence.all(`version:${ver.id}`) as Array<{ id: number; source_kind: string; source: string; passage: string }>) {
          if (isOwnerSelfEvidence(ev) || hasEvidenceAt.get(target, ev.source, ev.passage)) continue;
          moveEvidence.run(target, ev.id);
          moved.push({ t: "ev_ver", id: Number(ev.id), was: Number(ver.id), to: Number(existing.id) });
        }
      }
    }

    // 4. Move facets of `drop` to `keep` (keeping any facet `keep` already has).
    const dropFacets = db
      .prepare("SELECT facet, updated_at FROM career_facets WHERE node_id = ? ORDER BY facet")
      .all(drop) as Array<{ facet: (typeof CAREER_FACETS)[number]; updated_at: string }>;
    const hasFacetStmt = db.prepare("SELECT 1 FROM career_facets WHERE node_id = ? AND facet = ?");
    const moveFacetStmt = db.prepare("UPDATE career_facets SET node_id = ? WHERE node_id = ? AND facet = ?");
    for (const facet of dropFacets) {
      if (hasFacetStmt.get(keep, facet.facet)) continue;
      const idx = CAREER_FACETS.indexOf(facet.facet);
      if (idx < 0) continue;
      moveFacetStmt.run(keep, drop, facet.facet);
      moved.push({ t: "facet", id: drop, f: idx, at: facet.updated_at });
    }

    // 5. Fill missing dates on `keep` from `drop` without overwriting existing dates or making a backwards range.
    const wantFrom = keepDates.from === null && dropDates.from !== null ? dropDates.from : null;
    const wantTo = keepDates.to === null && dropDates.to !== null ? dropDates.to : null;
    const candidateFrom = wantFrom ?? keepDates.from;
    const candidateTo = wantTo ?? keepDates.to;
    const rangeOk = !candidateFrom || !candidateTo || firstDay(candidateFrom) <= lastDay(candidateTo);
    if (rangeOk && (wantFrom !== null || wantTo !== null)) {
      db.prepare("UPDATE career_nodes SET valid_from = COALESCE(?, valid_from), valid_to = COALESCE(?, valid_to), updated_at = ? WHERE id = ?").run(
        wantFrom,
        wantTo,
        now,
        keep,
      );
      moved.push({
        t: "dates",
        id: keep,
        f: wantFrom !== null ? 1 : 0,
        to: wantTo !== null ? 1 : 0,
        at: keepRow.updated_at,
        y: lastPiece(db),
      });
    }

    if (opts?.sameName) {
      // The owner saw on the question what the kept fact gets from the other one, and the stricter of their own marks stays.
      const fill = fillFrom(db, keep, drop, { states, holds }, keepRow.updated_at, now);
      if (fill) moved.push(fill);
      const marks = takeMarks(db, keep, [drop], now);
      if (marks) moved.push({ t: "marks", id: keep, ...marks });
    }

    // 6. Withdraw `drop`, keeping its row so old links open `keep`.
    invalidateCareerNode(drop, {}, { db, now });
    moved.push({ t: "drop", id: drop, at: dropRow.updated_at });

    // 7. Reindex `keep`, `drop`, and remove unmoved evidence of withdrawn edges from `find_index`.
    reindexFact(db, keep, []);
    reindexFact(db, drop, []);
    if (unindexedEdgeEvidence.length) {
      db.prepare("DELETE FROM find_index WHERE link IN (SELECT value FROM json_each(?))").run(
        JSON.stringify(unindexedEdgeEvidence.map((id) => `sosia:evidence/${id}`)),
      );
    }

    // 8. Record the join with id-only JSON in `joins`.
    const inserted = db
      .prepare("INSERT INTO joins (keep_id, drop_id, moved, joined_at, undone_at) VALUES (?, ?, ?, ?, NULL)")
      .run(keep, drop, JSON.stringify(moved), now);
    return { join: Number(inserted.lastInsertRowid), keep: `sosia:fact/${keep}` };
  });
}

/**
 * Undoes a join by walking `joins.moved` backwards in one atomic `write()`.
 * Refuses cleanly (naming the reason and changing nothing) when a later yes, no, edit,
 * answer or chained join rests on a row it would move.
 */
export function undoJoin(home: string, join: number, opts?: { now?: Date }): { drop: string } {
  const now = (opts?.now ?? new Date()).toISOString();
  return write(home, (db) => keepCertificatesOne(db, () => {
    const row = db.prepare("SELECT * FROM joins WHERE id = ?").get(join) as JoinRow | undefined;
    if (!row) throw new JoinError("not_found", `No join ${join}`);
    if (row.undone_at !== null) throw new JoinError("refused", `Join ${join} was already undone`);

    const keepId = Number(row.keep_id);
    const dropId = Number(row.drop_id);

    // Chained join check (e.g. A -> B then B -> C): refuse undoing A -> B until B -> C is undone.
    const chained = db
      .prepare("SELECT id FROM joins WHERE drop_id = ? AND undone_at IS NULL AND id <> ? LIMIT 1")
      .get(keepId, join) as { id: number } | undefined;
    if (chained) {
      throw new JoinError("refused", `A later join (join ${chained.id}) moved this fact into another; undo that join first`);
    }

    const moved = JSON.parse(row.moved) as MovedEntry[];
    const meta = moved.find((e): e is Extract<MovedEntry, { t: "meta" }> => e.t === "meta");
    // What came over from a forgotten join did not change the fact when this one was made.
    const filled = moved.some((e) => (e.t === "dates" || e.t === "fill") && !e.over);
    const seqAtJoin = meta?.seq ?? 0;

    // Check whether a later active join rests on any edge, version, or date written by this join.
    const createdEdgeIds = new Set(moved.filter((e): e is Extract<MovedEntry, { t: "edge_new" }> => e.t === "edge_new").map((e) => e.id));
    const gotYes = new Map(moved.filter((e): e is Extract<MovedEntry, { t: "edge_yes" }> => e.t === "edge_yes").map((e) => [e.id, e]));
    const sharedEdgeIds = new Set(moved.flatMap((e) => (e.t === "edge_drop" && e.to !== undefined ? [e.to] : [])));
    const movedVersionIds = new Set(moved.filter((e): e is Extract<MovedEntry, { t: "ver" }> => e.t === "ver").map((e) => e.id));
    const laterJoins = db
      .prepare("SELECT id, keep_id, moved FROM joins WHERE id > ? AND undone_at IS NULL ORDER BY id")
      .all(join) as Array<{ id: number; keep_id: number; moved: string }>;
    for (const later of laterJoins) {
      const laterMoved = JSON.parse(later.moved) as MovedEntry[];
      const touches = laterMoved.some(
        (e) =>
          (e.t === "ev_edge" && createdEdgeIds.has(e.to)) ||
          (e.t === "edge_drop" && e.to !== undefined && createdEdgeIds.has(e.to)) ||
          (e.t === "edge_drop" && e.to !== undefined && gotYes.has(e.to)) ||
          (e.t === "edge_yes" && sharedEdgeIds.has(e.id)) ||
          (e.t === "ev_ver" && movedVersionIds.has(e.to)) ||
          ((e.t === "dates" || e.t === "fill") && !e.over && later.keep_id === keepId && filled),
      );
      if (touches) {
        throw new JoinError("refused", `A later join (join ${later.id}) rests on what this join moved; undo that join first`);
      }
    }

    const keepRow = db.prepare("SELECT id, invalidated_at, updated_at, confirmation_state FROM career_nodes WHERE id = ?").get(keepId) as
      | { id: number; invalidated_at: string | null; updated_at: string; confirmation_state: ConfirmationState }
      | undefined;
    const dropRow = db.prepare("SELECT id, invalidated_at, updated_at FROM career_nodes WHERE id = ?").get(dropId) as
      | { id: number; invalidated_at: string | null; updated_at: string }
      | undefined;
    if (!keepRow || !dropRow) {
      throw new JoinError("refused", "One of the facts in this join is no longer on file");
    }
    if (keepRow.invalidated_at !== null) {
      throw new JoinError("refused", "A later change withdrew the kept fact; take that one back first");
    }
    if (dropRow.invalidated_at === null) {
      throw new JoinError("refused", "A later change brought back the withdrawn fact; take that one back first");
    }

    // Check for later yes / answer / edit / pass resting on `keep`.
    const laterFactYes = hasTable(db, "suggestions")
      ? (db
          .prepare(
            "SELECT id FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ? AND CAST(json_extract(undo, '$.seq') AS INTEGER) > ? LIMIT 1",
          )
          .get(keepId, seqAtJoin) as { id: number } | undefined)
      : undefined;
    if (laterFactYes) {
      throw new JoinError("refused", `A later yes (suggestion ${laterFactYes.id}) changed the same fact; take that one back first`);
    }

    const laterAnswer = hasTable(db, "question_answers")
      ? (db
          .prepare("SELECT question FROM question_answers WHERE state = 'answered' AND about = ? AND (rowid > ? OR answered_at > ?) LIMIT 1")
          .get(`node:${keepId}`, meta?.ans ?? 0, row.joined_at) as { question: string } | undefined)
      : undefined;
    if (laterAnswer) {
      throw new JoinError("refused", "A later answer changed the same fact; take that one back first");
    }

    const currentKeepYes = hasTable(db, "owner_yes")
      ? ((db.prepare("SELECT said_at FROM owner_yes WHERE node_id = ?").get(keepId) as { said_at: string } | undefined)?.said_at ?? null)
      : null;
    if (meta && currentKeepYes !== meta.keepYes && currentKeepYes !== null) {
      throw new JoinError("refused", "A later yes changed the same fact; take that one back first");
    }

    const expectedKeepAt = filled ? row.joined_at : meta?.keepAt;
    if (expectedKeepAt && keepRow.updated_at !== expectedKeepAt) {
      throw new JoinError("refused", "A later edit changed the same fact; take that one back first");
    }

    if (hasTable(db, "auto_accepts")) {
      const laterAutoFact = db
        .prepare("SELECT id FROM auto_accepts WHERE state = 'active' AND target = ? AND (id > ? OR accepted_at > ?) LIMIT 1")
        .get(`node:${keepId}`, meta?.auto ?? 0, row.joined_at) as { id: number } | undefined;
      if (laterAutoFact) {
        throw new JoinError("refused", "A later pass changed the same fact; take that one back first");
      }
    }

    // Check every moved evidence row against later evidence_set_aside.
    const movedEvIds = new Set<number>();
    const movedEdgeEvByTarget = new Map<number, Set<number>>();
    const movedAutoEdgeIds = new Set<number>();
    for (const entry of moved) {
      if (entry.t === "ev_node" || entry.t === "ev_ver") movedEvIds.add(entry.id);
      else if (entry.t === "ev_edge") {
        movedEvIds.add(entry.id);
        let set = movedEdgeEvByTarget.get(entry.to);
        if (!set) { set = new Set(); movedEdgeEvByTarget.set(entry.to, set); }
        set.add(entry.id);
      } else if (entry.t === "auto_edge") {
        movedAutoEdgeIds.add(entry.id);
      }
    }
    if (movedEvIds.size && hasTable(db, "evidence_set_aside")) {
      const asideAfter = db
        .prepare("SELECT evidence_id FROM evidence_set_aside WHERE evidence_id IN (SELECT value FROM json_each(?)) AND (rowid > ? OR at > ?) LIMIT 1")
        .get(JSON.stringify([...movedEvIds]), meta?.aside ?? 0, row.joined_at) as { evidence_id: number } | undefined;
      if (asideAfter) {
        throw new JoinError("refused", "A later decision set aside evidence that moved; take that one back first");
      }
    }

    // Check every newly created edge (`edge_new`) for later yes, no, edit, or pass.
    const edgeCheckStmt = db.prepare("SELECT id, confirmation_state, invalidated_at, updated_at FROM career_edges WHERE id = ?");
    const edgeEvCheckStmt = db.prepare("SELECT id, source_kind, stance FROM career_evidence WHERE target = ?");
    const laterEdgeSugStmt = hasTable(db, "suggestions")
      ? db.prepare(
          `SELECT id FROM suggestions
           WHERE state = 'yes'
             AND CAST(json_extract(undo, '$.seq') AS INTEGER) > ?
             AND (json_extract(undo, '$.edge.id') = ? OR EXISTS (SELECT 1 FROM json_each(json_extract(undo, '$.employerEdges')) WHERE json_extract(value, '$.id') = ?))
           LIMIT 1`,
        )
      : null;
    const autoEdgeCheckStmt = hasTable(db, "auto_accepts")
      ? db.prepare("SELECT id FROM auto_accepts WHERE state = 'active' AND target = ?")
      : null;
    const evTargetStmt = db.prepare("SELECT target FROM career_evidence WHERE id = ?");
    const autoRowCheckStmt = hasTable(db, "auto_accepts")
      ? db.prepare("SELECT target, state FROM auto_accepts WHERE id = ?")
      : null;

    /** What is stored on a tie by now: the yes this join gave it, or what it had. */
    const yesCode = (edgeId: number, had: number): number => {
      const yes = gotYes.get(edgeId);
      return !yes ? had : yes.gone ? STATE_CODE.proposed : STATE_CODE.owner_confirmed;
    };
    for (const entry of moved) {
      if (entry.t === "ev_edge") {
        const curEv = evTargetStmt.get(entry.id) as { target: string } | undefined;
        if (!curEv || curEv.target !== `edge:${entry.to}`) {
          throw new JoinError("refused", "A later change altered evidence that moved; take that one back first");
        }
      } else if (entry.t === "ev_node") {
        const curEv = evTargetStmt.get(entry.id) as { target: string } | undefined;
        if (!curEv || curEv.target !== `node:${keepId}`) {
          throw new JoinError("refused", "A later change altered evidence that moved; take that one back first");
        }
      } else if (entry.t === "ev_ver") {
        const curEv = evTargetStmt.get(entry.id) as { target: string } | undefined;
        if (!curEv || curEv.target !== `version:${entry.to}`) {
          throw new JoinError("refused", "A later change altered evidence that moved; take that one back first");
        }
      } else if (entry.t === "auto_edge" && autoRowCheckStmt) {
        const curAuto = autoRowCheckStmt.get(entry.id) as { target: string; state: string } | undefined;
        if (!curAuto || curAuto.state !== "active" || curAuto.target !== `edge:${entry.to}`) {
          throw new JoinError("refused", "A later change altered an automatic acceptance that moved; take that one back first");
        }
      } else if (entry.t === "edge_drop") {
        const curDrop = edgeCheckStmt.get(entry.id) as { invalidated_at: string | null } | undefined;
        if (!curDrop || curDrop.invalidated_at === null) {
          throw new JoinError("refused", "A later change altered a withdrawn tie from this join; take that one back first");
        }
      }
      if (entry.t === "edge_new") {
        const cur = edgeCheckStmt.get(entry.id) as
          | { id: number; confirmation_state: ConfirmationState; invalidated_at: string | null; updated_at: string }
          | undefined;
        if (!cur) {
          throw new JoinError("refused", "A later change removed a tie that moved; take that one back first");
        }
        if (cur.invalidated_at !== null) {
          throw new JoinError("refused", "A later no withdrew a tie that moved; take that one back first");
        }
        const sugYes = laterEdgeSugStmt?.get(seqAtJoin, entry.id, entry.id) as { id: number } | undefined;
        if (sugYes) {
          throw new JoinError("refused", `A later yes (suggestion ${sugYes.id}) changed a tie that moved; take that one back first`);
        }
        if (entry.st !== undefined && STATE_CODE[cur.confirmation_state] !== yesCode(entry.id, entry.st)) {
          throw new JoinError("refused", "A later yes changed a tie that moved; take that one back first");
        }
        const allowedEv = movedEdgeEvByTarget.get(entry.id) ?? new Set<number>();
        const curEvs = edgeEvCheckStmt.all(`edge:${entry.id}`) as Array<{ id: number; source_kind: string; stance: string | null }>;
        for (const ev of curEvs) {
          if (allowedEv.has(Number(ev.id))) continue;
          if (ev.stance === "denies") {
            throw new JoinError("refused", "A later no changed a tie that moved; take that one back first");
          }
          throw new JoinError("refused", "A later yes changed a tie that moved; take that one back first");
        }
        if (autoEdgeCheckStmt) {
          const autos = autoEdgeCheckStmt.all(`edge:${entry.id}`) as Array<{ id: number }>;
          if (autos.some((a) => !movedAutoEdgeIds.has(Number(a.id)))) {
            throw new JoinError("refused", "A later pass changed a tie that moved; take that one back first");
          }
        }
        if (cur.updated_at !== row.joined_at) {
          throw new JoinError("refused", "A later edit changed a tie that moved; take that one back first");
        }
      } else if ((entry.t === "ev_edge" && entry.toAt !== undefined) || (entry.t === "edge_yes" && !createdEdgeIds.has(entry.id))) {
        // Shared edge on `keep` that received moved evidence, or the yes, from `drop`.
        const shared = entry.t === "edge_yes" ? { id: entry.id, at: entry.at, st: entry.st } : { id: entry.to, at: entry.toAt, st: entry.toSt };
        const cur = edgeCheckStmt.get(shared.id) as
          | { id: number; confirmation_state: ConfirmationState; invalidated_at: string | null; updated_at: string }
          | undefined;
        if (!cur || cur.invalidated_at !== null) {
          throw new JoinError("refused", "A later no withdrew a tie that moved; take that one back first");
        }
        const sugYes = laterEdgeSugStmt?.get(seqAtJoin, shared.id, shared.id) as { id: number } | undefined;
        if (sugYes) {
          throw new JoinError("refused", `A later yes (suggestion ${sugYes.id}) changed a tie that moved; take that one back first`);
        }
        if (shared.st !== undefined && STATE_CODE[cur.confirmation_state] !== yesCode(shared.id, shared.st)) {
          throw new JoinError("refused", "A later yes changed a tie that moved; take that one back first");
        }
        if (cur.updated_at !== (gotYes.has(shared.id) ? row.joined_at : shared.at)) {
          throw new JoinError("refused", "A later edit changed a tie that moved; take that one back first");
        }
      } else if (entry.t === "ver") {
        const ver = db.prepare("SELECT skill_id, updated_at FROM career_skill_versions WHERE id = ?").get(entry.id) as
          | { skill_id: number; updated_at: string }
          | undefined;
        if (!ver || Number(ver.skill_id) !== keepId || ver.updated_at !== entry.at) {
          throw new JoinError("refused", "A later edit changed a version that moved; take that one back first");
        }
      } else if (entry.t === "facet") {
        const facetName = CAREER_FACETS[entry.f];
        const fac = facetName
          ? (db.prepare("SELECT updated_at FROM career_facets WHERE node_id = ? AND facet = ?").get(keepId, facetName) as { updated_at: string } | undefined)
          : undefined;
        if (!fac || fac.updated_at !== entry.at) {
          throw new JoinError("refused", "A later edit changed a facet that moved; take that one back first");
        }
      }
    }

    // Walk `moved` backwards and restore every row cleanly.
    const restoreEdge = db.prepare("UPDATE career_edges SET invalidated_at = NULL, updated_at = ? WHERE id = ?");
    const moveEv = db.prepare("UPDATE career_evidence SET target = ? WHERE id = ?");
    const moveAuto = hasTable(db, "auto_accepts") ? db.prepare("UPDATE auto_accepts SET target = ? WHERE id = ?") : null;
    const dropOrigin = hasTable(db, "piece_origin") ? db.prepare("DELETE FROM piece_origin WHERE piece = ?") : null;
    const restoreVer = db.prepare("UPDATE career_skill_versions SET skill_id = ? WHERE id = ?");
    const restoreFacet = db.prepare("UPDATE career_facets SET node_id = ? WHERE node_id = ? AND facet = ?");
    const restoredEdgeIds: number[] = [];

    if (moved.some((e) => (e.t === "dates" || e.t === "fill") && e.over)) giveUpFills(db, dropId);
    for (let i = moved.length - 1; i >= 0; i -= 1) {
      const entry = moved[i]!;
      if ((entry.t === "fill" || entry.t === "dates") && entry.over) continue;
      switch (entry.t) {
        case "meta":
          break;
        case "drop":
          db.prepare("UPDATE career_nodes SET invalidated_at = NULL, updated_at = ? WHERE id = ?").run(entry.at, entry.id);
          break;
        case "marks":
          giveMarksBack(db, entry.id, entry);
          break;
        case "fill":
          emptyAgain(db, entry);
          break;
        case "dates":
          db.prepare(
            `UPDATE career_nodes SET valid_from = CASE WHEN ? = 1 THEN NULL ELSE valid_from END,
             valid_to = CASE WHEN ? = 1 THEN NULL ELSE valid_to END, updated_at = ? WHERE id = ?`,
          ).run(entry.f, entry.to, entry.at, entry.id);
          break;
        case "facet": {
          const facetName = CAREER_FACETS[entry.f];
          if (facetName) restoreFacet.run(entry.id, keepId, facetName);
          break;
        }
        case "ev_ver":
          moveEv.run(`version:${entry.was}`, entry.id);
          break;
        case "ver":
          restoreVer.run(entry.was, entry.id);
          break;
        case "ev_node":
          moveEv.run(`node:${entry.was}`, entry.id);
          break;
        case "edge_drop":
          restoreEdge.run(entry.at, entry.id);
          restoredEdgeIds.push(entry.id);
          break;
        case "edge_yes":
          db.prepare("UPDATE career_edges SET confirmation_state = ?, updated_at = ? WHERE id = ?").run(STATE_OF[entry.st]!, entry.at, entry.id);
          break;
        case "ev_edge":
          moveEv.run(`edge:${entry.was}`, entry.id);
          break;
        case "auto_edge":
          moveAuto?.run(`edge:${entry.was}`, entry.id);
          break;
        case "edge_new":
          if (entry.origin) dropOrigin?.run(`sosia:edge/${entry.id}`);
          removeCareerEdge(entry.id, { db });
          break;
      }
    }

    // A yes whose paper was forgotten meanwhile does not come back with the rows it was on.
    const nothingLeft = settleApart(db, keepId, dropId, moved, () => everForgotten(db));

    // Restore find_index for `keep`, `drop`, and unheld, non-set-aside evidence of shown un-withdrawn edges.
    reindexFact(db, keepId, []);
    reindexFact(db, dropId, []);
    if (restoredEdgeIds.length) {
      const holds = evidenceHolds(db);
      const aside = evidenceSetAside(db);
      const shows = edgesShown(db, "owner");
      const targets = restoredEdgeIds.map((id) => `edge:${id}`);
      const edgeEvs = db
        .prepare("SELECT id, target, source, passage FROM career_evidence WHERE target IN (SELECT value FROM json_each(?)) ORDER BY id")
        .all(JSON.stringify(targets)) as Array<{ id: number; target: string; source: string; passage: string }>;
      if (edgeEvs.length) {
        const links = edgeEvs.map((ev) => `sosia:evidence/${ev.id}`);
        db.prepare("DELETE FROM find_index WHERE link IN (SELECT value FROM json_each(?))").run(JSON.stringify(links));
        const ins = db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, 'evidence')");
        for (const ev of edgeEvs) {
          const edgeId = Number(ev.target.slice(5));
          if (holds(ev) === null && !aside.has(Number(ev.id)) && shows(edgeId)) {
            ins.run(ev.passage, `sosia:evidence/${ev.id}`);
          }
        }
      }
    }

    if (nothingLeft) {
      db.prepare("DELETE FROM joins WHERE keep_id = ? OR drop_id = ?").run(keepId, keepId);
      keepName(db, keepId, now);
      dropFact(db, keepId);
      dropMarks(db, `sosia:fact/${keepId}`);
    } else db.prepare("UPDATE joins SET undone_at = ? WHERE id = ?").run(now, join);
    return { drop: `sosia:fact/${dropId}` };
  }));
}
