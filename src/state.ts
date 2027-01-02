// What state a piece is in, and which edges a reader sees (rt-51). Never from
// the stored `proposed` alone (D56): an edge of GigRadar's, one that was taken
// in automatically and one that nobody has looked at are all stored so.
//
// A held edge is as if it were not there: it gives no name, no date, no count,
// and no gap either. Every reader that takes edges asks `edgesShown` first, or
// says beside its query why it does not.
import type { DatabaseSync } from "node:sqlite";

import { CHECKED_SOURCES } from "./recordings.ts";

import { evidenceHolds, evidenceSetAside, heldOnRecord } from "./evidence-held.ts";
import { backsDirectly, type CareerEvidenceStance } from "./graph/schema.ts";
import { type Holds, holdsOnRecord, sourceHolds } from "./recording-hold.ts";

export type PieceState = "held" | "denied" | "yes" | "gigradar" | "taken_in" | "waits";
export interface Stated {
  state: PieceState;
  /** An automatic acceptance rests on it. Also true beside "gigradar", which it never replaces (D68). */
  takenIn: boolean;
}
export type Piece = { edgeId: number } | { nodeId: number };
export type Reader = "owner" | "model" | "neighbour" | "public" | "resume" | "program";
/** Whether a reader may see a fact, by its link. */
export type Sees = (link: string) => boolean;

const hasTable = (db: DatabaseSync, table: string): boolean =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
const hasColumn = (db: DatabaseSync, table: string, column: string): boolean =>
  Boolean(db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name = ?").get(table, column));

/** A mirror holds only what came from GigRadar. In a twin of its own, `piece_origin` says it per piece. */
export const fromGigradar = (db: DatabaseSync): boolean =>
  hasTable(db, "twin_meta") &&
  (db.prepare("SELECT value FROM twin_meta WHERE key = 'mode'").get() as { value: string } | undefined)?.value === "mirror";

interface NodeRow { id: number; node: number; confirmation: string; gone: string | null }
interface EdgeRow { id: number; a: number; b: number; confirmation: string; gone: string | null; has_a: number; has_b: number; live: number }
interface Rest { id: number; source: string; stance: CareerEvidenceStance | null }
interface EdgeRest extends Rest { kind: string }
interface Yes { auto: boolean; nodeId: number; sources: string[] }

export interface CareerEdgeSummary { id: number; a: number; b: number; relation: string }
export interface StandingEdgeEvidence { id: number; source: string; kind: string }
export interface CareerStateSnapshot {
  edges: CareerEdgeSummary[];
  edgeStates: Map<number, Stated>;
  edgeEvidence: Map<number, StandingEdgeEvidence[]>;
  nodeStates: (piece: Piece) => Stated;
  holds: (source: string) => string | null;
}

const once = <T>(make: () => T): (() => T) => {
  let made: { value: T } | undefined;
  return () => (made ??= { value: make() }).value;
};
/** Past this many questions the whole slice is read at once: a list asks about thousands of edges, a page about a few. */
const FEW = 40;
const oneOrAll = <K, V>(one: (key: K) => V | undefined, all: () => Map<K, V>): ((key: K) => V | undefined) => {
  let asked = 0, read: Map<K, V> | undefined;
  return (key) => (read || (asked += 1) > FEW ? (read ??= all()).get(key) : one(key));
};

const EDGE_SQL =
  "SELECT e.id, e.from_id AS a, e.to_id AS b, e.confirmation_state AS confirmation, e.invalidated_at AS gone, " +
  "f.id IS NOT NULL AS has_a, t.id IS NOT NULL AS has_b, " +
  "f.id IS NOT NULL AND t.id IS NOT NULL AND f.invalidated_at IS NULL AND t.invalidated_at IS NULL AS live " +
  "FROM career_edges e LEFT JOIN career_nodes f ON f.id = e.from_id LEFT JOIN career_nodes t ON t.id = e.to_id";

/** The yeses that made each employer edge, and the automatic ones on each fact. Uses partial index `suggestions_yes` so waiting rows are never scanned. */
function readYeses(db: DatabaseSync): { edges: Map<number, Yes[]>; autoFacts: Set<number> } {
  const edges = new Map<number, Yes[]>(), autoFacts = new Set<number>();
  if (!hasTable(db, "suggestions")) return { edges, autoFacts };
  const hasAcceptedBy = hasColumn(db, "suggestions", "accepted_by");
  const hasSources = hasColumn(db, "suggestions", "sources");
  const sql = hasAcceptedBy
    ? `SELECT accepted_by AS "by", from_source, ${hasSources ? "sources" : "'[]' AS sources"}, json_extract(undo, '$.nodeId') AS node, json_extract(undo, '$.employerEdges') AS edges, json_extract(undo, '$.madeEmployer.id') AS made_emp
       FROM suggestions WHERE state = 'yes' AND undo IS NOT NULL AND (accepted_by = 'auto' OR json_array_length(undo, '$.employerEdges') > 0 OR json_extract(undo, '$.madeEmployer.id') IS NOT NULL)`
    : `SELECT 'owner' AS "by", from_source, ${hasSources ? "sources" : "'[]' AS sources"}, json_extract(undo, '$.nodeId') AS node, json_extract(undo, '$.employerEdges') AS edges, json_extract(undo, '$.madeEmployer.id') AS made_emp
       FROM suggestions WHERE state = 'yes' AND undo IS NOT NULL AND (json_array_length(undo, '$.employerEdges') > 0 OR json_extract(undo, '$.madeEmployer.id') IS NOT NULL)`;
  const rows = db.prepare(sql).all() as Array<{ by: string | null; from_source: string; sources: string | null; node: number | null; edges: string | null; made_emp: number | null }>;
  const autoMadeEmployers = new Set<number>(), ownerMadeEmployers = new Set<number>();
  for (const row of rows) {
    const auto = row.by === "auto", nodeId = row.node === null ? null : Number(row.node);
    if (auto && nodeId !== null) autoFacts.add(nodeId);
    const madeEmp = row.made_emp === null || row.made_emp === undefined ? null : Number(row.made_emp);
    if (madeEmp !== null) (auto ? autoMadeEmployers : ownerMadeEmployers).add(madeEmp);
    const listed = JSON.parse(row.edges ?? "[]") as Array<{ id: number; was?: string | null }>;
    if (!listed.length || nodeId === null) continue;
    const yes: Yes = { auto, nodeId, sources: [row.from_source, ...(JSON.parse(row.sources ?? "[]") as Array<{ source: string }>).map((one) => one.source)] };
    // `was: null` is an edge that stood before this yes: one it closed. It did not make that one.
    for (const { id, was } of listed) if (was !== null) edges.set(id, [...(edges.get(id) ?? []), yes]);
  }
  for (const empId of autoMadeEmployers) if (!ownerMadeEmployers.has(empId)) autoFacts.add(empId);
  if (edges.size > 0 && hasTable(db, "joins")) {
    const activeJoins = db
      .prepare("SELECT keep_id, drop_id, moved FROM joins WHERE undone_at IS NULL ORDER BY id")
      .all() as Array<{ keep_id: number; drop_id: number; moved: string }>;
    if (activeJoins.length > 0) {
      const nodeRedirect = new Map<number, number>();
      const edgeRedirect = new Map<number, number>();
      const gotYes: number[] = [];
      for (const row of activeJoins) {
        nodeRedirect.set(Number(row.drop_id), Number(row.keep_id));
        let moved: Array<{ t?: string; id?: number; from?: number; gone?: number }>;
        try {
          const parsed = JSON.parse(row.moved) as unknown;
          moved = Array.isArray(parsed) ? (parsed as typeof moved) : [];
        } catch {
          moved = [];
        }
        for (const entry of moved) {
          if (entry.t === "edge_new" && typeof entry.from === "number" && typeof entry.id === "number") {
            edgeRedirect.set(entry.from, entry.id);
          }
          // Of two ties that became one, the other one had the owner's yes (src/join.ts).
          if (entry.t === "edge_yes" && typeof entry.id === "number" && !entry.gone) gotYes.push(entry.id);
        }
      }
      if (edgeRedirect.size > 0) {
        const resolveMap = (map: ReadonlyMap<number, number>, start: number): number => {
          let cur = start;
          const seen = new Set<number>([start]);
          while (true) {
            const next = map.get(cur);
            if (next === undefined || seen.has(next)) return cur;
            seen.add(next);
            cur = next;
          }
        };
        for (const [edgeId, list] of [...edges.entries()]) {
          const mappedEdge = resolveMap(edgeRedirect, edgeId);
          if (mappedEdge === edgeId) continue;
          const remapped = list.map((yes) => ({ ...yes, nodeId: resolveMap(nodeRedirect, yes.nodeId) }));
          edges.set(mappedEdge, [...(edges.get(mappedEdge) ?? []), ...remapped]);
        }
      }
      // Only an edge that yeses made is judged by them; any other has the yes stored on it. The fact at its near end is the kept one, or what moved with it.
      for (const id of gotYes) {
        const made = edges.get(id);
        if (made) edges.set(id, [...made, ...[...new Set(made.map((yes) => yes.nodeId))].map((nodeId) => ({ auto: false, nodeId, sources: [] }))]);
      }
    }
  }
  return { edges, autoFacts };
}

/** Shared lazy lookup tables for one read or one transaction. */
interface SharedContext {
  source: (source: string) => string | null;
  mirror: boolean;
  aside: () => Set<number>;
  isHeld: (item: Rest) => boolean;
  /** Only what a hold on record keeps back: gone is not held. */
  onRecord: (item: Rest) => boolean;
  sourceOnRecord: (source: string) => boolean;
  yeses: () => { edges: Map<number, Yes[]>; autoFacts: Set<number> };
  autoTargets: () => Set<string>;
}

function sharedContext(db: DatabaseSync, holds?: Holds): SharedContext {
  const source = holds ?? sourceHolds(db), mirror = fromGigradar(db);
  const aside = once(() => evidenceSetAside(db));
  const evHolds = evidenceHolds(db, source);
  const isHeld = (item: Rest): boolean => evHolds(item) !== null;
  const yeses = once(() => readYeses(db));
  const autoTargets = once(() =>
    hasTable(db, "auto_accepts") && hasColumn(db, "auto_accepts", "target")
      ? new Set((db.prepare("SELECT target FROM auto_accepts WHERE state = 'active'").all() as Array<{ target: string }>).map((row) => row.target))
      : new Set<string>(),
  );
  const recorded = once(() => holdsOnRecord(db, source));
  return { source, mirror, aside, isHeld, onRecord: (item) => heldOnRecord(evHolds, item), sourceOnRecord: (one) => recorded()(one) !== null, yeses, autoTargets };
}

const STATED_HELD: Stated = Object.freeze({ state: "held", takenIn: false });
const STATED_DENIED: Stated = Object.freeze({ state: "denied", takenIn: false });
const STATED_YES: Stated = Object.freeze({ state: "yes", takenIn: false });
const STATED_GIGRADAR: Stated = Object.freeze({ state: "gigradar", takenIn: false });
const STATED_GIGRADAR_AUTO: Stated = Object.freeze({ state: "gigradar", takenIn: true });
const STATED_TAKEN_IN: Stated = Object.freeze({ state: "taken_in", takenIn: true });
const STATED_WAITS: Stated = Object.freeze({ state: "waits", takenIn: false });

/** Zero-alloc parser for canonical non-negative safe integer suffix after a known prefix (e.g. `edge:123`). */
function parsePrefixedId(str: string, offset: number): number {
  const len = str.length;
  if (len <= offset) return -1;
  const first = str.charCodeAt(offset);
  if (first < 48 || first > 57) return -1;
  if (first === 48) return len === offset + 1 ? 0 : -1;
  let n = first - 48;
  for (let i = offset + 1; i < len; i += 1) {
    const c = str.charCodeAt(i);
    if (c < 48 || c > 57) return -1;
    n = n * 10 + (c - 48);
  }
  return Number.isSafeInteger(n) ? n : -1;
}

/** Single source of truth for piece state rules, shared by `statesFor`, `edgeStates`, and `careerStateSnapshot`. */
function computeState(
  ctx: SharedContext,
  kind: "edge" | "fact",
  id: number,
  nodeId: number,
  confirmation: string,
  gone: string | null,
  rests: readonly Rest[],
  fromOrigin: boolean,
  collectStanding?: StandingEdgeEvidence[],
): Stated {
  const yeses = ctx.yeses();
  const rawMade = kind === "edge" && yeses.edges.size > 0 ? yeses.edges.get(id) : undefined;
  let onlyAuto = false;
  let confirmed = false;
  let made: Yes[] | undefined;
  if (rawMade) {
    made = rawMade.filter((yes) => yes.nodeId === nodeId);
    // An employer edge has the state of the yeses that made it (D81), whatever is stored on it.
    onlyAuto = made.length > 0 && made.every((yes) => yes.auto);
    confirmed = made.some((yes) => !yes.auto) || (!onlyAuto && confirmation === "owner_confirmed");
  } else {
    confirmed = confirmation === "owner_confirmed";
  }
  const aside = ctx.aside();
  const hasAside = aside.size > 0;
  let standingCount = 0;
  let hasDenial = false;
  let hasDirect = false;
  for (let i = 0; i < rests.length; i += 1) {
    const item = rests[i]!;
    if (ctx.isHeld(item) || (hasAside && aside.has(Number(item.id)))) continue;
    standingCount += 1;
    if (item.stance === "denies") hasDenial = true;
    else if (collectStanding) collectStanding.push(item as EdgeRest);
    if (backsDirectly(item)) hasDirect = true;
  }
  // An automatic edge without evidence of its own rests on the sources of the yeses that made it.
  const allHeld = rests.length ? standingCount === 0 : onlyAuto && made!.every((yes) => yes.sources.every((one) => ctx.source(one) !== null));
  if (allHeld && !confirmed) return STATED_HELD;
  // The same no as standing() in twin.ts: a denial, and nothing that says otherwise.
  if (gone !== null || (hasDenial && !hasDirect)) return STATED_DENIED;
  if (confirmed) return STATED_YES;
  const autoTargets = ctx.autoTargets();
  const takenIn =
    onlyAuto ||
    (kind === "fact" && yeses.autoFacts.has(id)) ||
    (autoTargets.size > 0 && autoTargets.has(kind === "edge" ? `edge:${id}` : `node:${id}`));
  if (ctx.mirror || fromOrigin) return takenIn ? STATED_GIGRADAR_AUTO : STATED_GIGRADAR;
  return takenIn ? STATED_TAKEN_IN : STATED_WAITS;
}

/**
 * Whether a piece is known only from what is held, so that nobody is shown it: every piece it rests on is held by a
 * hold on record or was set aside, at least one is held, and the owner said no yes to it. Narrower than the state
 * "held", which also says that words cannot be looked up: a source that is not here, or a recording without words,
 * hides no fact, and neither does evidence the owner set aside.
 */
function computeHidden(ctx: SharedContext, kind: "edge" | "fact", id: number, nodeId: number, confirmation: string, rests: readonly Rest[]): boolean {
  const made = kind === "edge" ? ctx.yeses().edges.get(id)?.filter((yes) => yes.nodeId === nodeId) : undefined;
  const onlyAuto = made !== undefined && made.length > 0 && made.every((yes) => yes.auto);
  if (made?.some((yes) => !yes.auto) || (!onlyAuto && confirmation === "owner_confirmed")) return false;
  if (!rests.length) return onlyAuto && made!.every((yes) => yes.sources.length > 0 && yes.sources.every(ctx.sourceOnRecord));
  const aside = ctx.aside();
  let held = false;
  for (const item of rests) {
    if (ctx.onRecord(item)) held = true;
    else if (!aside.has(Number(item.id))) return false;
  }
  return held;
}

/** Whether any paper or recording could be held by a hold on record: a paper that is not free, a recording stored as held, or one from another program, which is asked on reading. */
const anyHold = (db: DatabaseSync): boolean =>
  ["paper_holds WHERE state <> 'free'", "held_recordings", `episodes WHERE source NOT IN (${CHECKED_SOURCES.map((source) => `'${source}'`).join(", ")})`].some((from) => hasTable(db, from.split(" ")[0]!) && !!db.prepare(`SELECT 1 FROM ${from} LIMIT 1`).get());

/** The facts with at least one piece, of their own or of a version, that a hold on record keeps back: only these can be hidden. */
function heldTargets(db: DatabaseSync, ctx: SharedContext): Set<number> {
  // One question for each paper and recording, not for each line of it.
  const asked = new Map<string, boolean>(), onRecord = (source: string): boolean => {
    const cut = source.startsWith("sosia:") ? source.indexOf("#") : -1, whole = cut < 0 ? source : source.slice(0, cut);
    if (!asked.has(whole)) asked.set(whole, ctx.sourceOnRecord(whole));
    return asked.get(whole)!;
  };
  const sources = !anyHold(db) ? [] : (db.prepare("SELECT DISTINCT source FROM career_evidence").all() as Array<{ source: string }>).map((row) => row.source).filter(onRecord);
  const targets = new Set(sources.length ? (db.prepare("SELECT DISTINCT target FROM career_evidence WHERE source IN (SELECT value FROM json_each(?))").all(JSON.stringify(sources)) as Array<{ target: string }>).map((row) => row.target) : []);
  // What is held for what it quotes, or is a copy of, is not told by its source.
  const apart = ["SELECT evidence_id AS id FROM held_evidence", "SELECT copy_id AS id FROM piece_copy"].filter((sql) => hasTable(db, sql.split(" ").at(-1)!));
  if (apart.length) for (const item of db.prepare(`SELECT id, target, source, stance FROM career_evidence WHERE id IN (${apart.join(" UNION ")})`).all() as unknown as Array<Rest & { target: string }>) if (!targets.has(item.target) && ctx.onRecord(item)) targets.add(item.target);
  const found = new Set<number>(), skill = db.prepare("SELECT skill_id FROM career_skill_versions WHERE id = ?");
  for (const target of targets) {
    const id = Number(target.slice(target.indexOf(":") + 1));
    if (target.startsWith("node:")) found.add(id);
    else if (target.startsWith("version:")) { const row = skill.get(id) as { skill_id: number } | undefined; if (row) found.add(Number(row.skill_id)); }
  }
  return found;
}

/** The narrower question beside each `statesFor` function, from the same rows. */
const hiddenOf = new WeakMap<(piece: Piece) => Stated, (piece: Piece) => boolean>();
/** Whether only held sources give this piece, so that it is shown nowhere (`computeHidden`). */
export const pieceHidden = (states: (piece: Piece) => Stated, piece: Piece): boolean => hiddenOf.get(states)?.(piece) ?? states(piece).state === "held";
export const factHidden = (states: (piece: Piece) => Stated, nodeId: number): boolean => pieceHidden(states, { nodeId });

/** Shared edge-row reader attached to each `statesFor` function so `edgesShown` reuses its loaded edges. */
const edgeRowsOf = new WeakMap<(piece: Piece) => Stated, (id: number) => EdgeRow | undefined>();

/**
 * The state of any piece, for one read or one transaction, as `sourceHolds`: never keep it longer.
 * The first that fits: held (all it rests on waits or was set aside, and the owner said no yes), denied
 * (withdrawn, or the owner's no), yes, gigradar, taken in, waits.
 */
export function statesFor(db: DatabaseSync, holds?: Holds): (piece: Piece) => Stated {
  return statesForWithContext(db, sharedContext(db, holds));
}

function statesForWithContext(db: DatabaseSync, ctx: SharedContext): (piece: Piece) => Stated {
  const hasOrigin = hasTable(db, "piece_origin");
  const originReader = (low: string, high: string) => {
    if (!hasOrigin) return () => false;
    const one = db.prepare("SELECT 1 FROM piece_origin WHERE piece = ? AND program = 'gigradar'");
    const all = db.prepare("SELECT piece FROM piece_origin WHERE piece >= ? AND piece < ? AND program = 'gigradar'");
    const lookup = oneOrAll(
      (piece: string) => one.get(piece) !== undefined,
      () => new Map((all.all(low, high) as Array<{ piece: string }>).map((row) => [row.piece, true])),
    );
    return (piece: string) => lookup(piece) === true;
  };
  const broughtEdge = originReader("sosia:edge/", "sosia:edge0");
  const broughtFact = originReader("sosia:fact/", "sosia:fact0");

  const edgeOne = db.prepare(`${EDGE_SQL} WHERE e.id = ?`), edgeAll = db.prepare(EDGE_SQL);
  const edgeRow = oneOrAll(
    (id: number) => edgeOne.get(id) as unknown as EdgeRow | undefined,
    () => new Map((edgeAll.all() as unknown as EdgeRow[]).map((row) => [Number(row.id), row])),
  );
  const factOne = db.prepare("SELECT id, id AS node, confirmation_state AS confirmation, invalidated_at AS gone FROM career_nodes WHERE id = ?");
  const factAll = db.prepare("SELECT id, confirmation_state, invalidated_at FROM career_nodes");
  factAll.setReturnArrays(true);
  const factRow = oneOrAll(
    (id: number) => factOne.get(id) as unknown as NodeRow | undefined,
    () => {
      const map = new Map<number, NodeRow>();
      const rows = factAll.all() as unknown as Array<[number, string, string | null]>;
      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i]!;
        const id = Number(r[0]);
        map.set(id, { id, node: id, confirmation: r[1], gone: r[2] });
      }
      return map;
    },
  );

  const evidenceOne = db.prepare("SELECT id, source, stance FROM career_evidence WHERE target = ?");
  const evidenceRange = (low: string, high: string) => {
    const all = db.prepare("SELECT id, target, source, stance FROM career_evidence WHERE target >= ? AND target < ?");
    all.setReturnArrays(true);
    return oneOrAll(
      (target: string) => evidenceOne.all(target) as unknown as Rest[],
      () => {
        const grouped = new Map<string, Rest[]>();
        const rows = all.all(low, high) as unknown as Array<[number, string, string, CareerEvidenceStance | null]>;
        for (let i = 0; i < rows.length; i += 1) {
          const r = rows[i]!;
          const item: Rest = { id: Number(r[0]), source: r[2], stance: r[3] };
          const list = grouped.get(r[1]);
          if (list) list.push(item);
          else grouped.set(r[1], [item]);
        }
        return grouped;
      },
    );
  };
  const edgeEvidence = evidenceRange("edge:", "edge;");
  const nodeEvidence = evidenceRange("node:", "node;");
  const versionEvidence = evidenceRange("version:", "version;");

  const versionsOne = db.prepare("SELECT id FROM career_skill_versions WHERE skill_id = ?");
  const versionsAll = db.prepare("SELECT id, skill_id FROM career_skill_versions");
  const versionsOf = oneOrAll(
    (id: number) => (versionsOne.all(id) as Array<{ id: number }>).map((row) => Number(row.id)),
    () => {
      const grouped = new Map<number, number[]>();
      for (const row of versionsAll.all() as Array<{ id: number; skill_id: number }>) {
        const skillId = Number(row.skill_id);
        const list = grouped.get(skillId);
        if (list) list.push(Number(row.id));
        else grouped.set(skillId, [Number(row.id)]);
      }
      return grouped;
    },
  );

  const emptyRests: readonly Rest[] = [];
  const known = new Map<string, Stated>();
  const factRests = (id: number): readonly Rest[] => {
    const versions = versionsOf(id), own = nodeEvidence(`node:${id}`);
    return !versions || versions.length === 0
      ? (own ?? emptyRests)
      : [...(own ?? emptyRests), ...versions.flatMap((v) => versionEvidence(`version:${v}`) ?? emptyRests)];
  };
  const read = (kind: "edge" | "fact", id: number): Stated => {
    if (kind === "edge") {
      const row = edgeRow(id);
      if (!row) throw new Error(`No career edge with id ${id}`);
      const rests = edgeEvidence(`edge:${id}`) ?? emptyRests;
      return computeState(ctx, "edge", id, Number(row.a), row.confirmation, row.gone, rests, !ctx.mirror && broughtEdge(`sosia:edge/${id}`));
    }
    const row = factRow(id);
    if (!row) throw new Error(`No career fact with id ${id}`);
    return computeState(ctx, "fact", id, Number(row.node), row.confirmation, row.gone, factRests(id), !ctx.mirror && broughtFact(`sosia:fact/${id}`));
  };
  const states = (piece: Piece): Stated => {
    const [kind, id] = "edgeId" in piece ? (["edge", piece.edgeId] as const) : (["fact", piece.nodeId] as const);
    const key = `${kind}/${id}`, stated = known.get(key) ?? read(kind, id);
    known.set(key, stated);
    return stated;
  };
  edgeRowsOf.set(states, edgeRow);
  const unseen = new Map<string, boolean>(), touched = once(() => heldTargets(db, ctx));
  let asked = 0;
  hiddenOf.set(states, (piece) => {
    // Nearly every fact has nothing held on it at all: whoever asks about many is not made to read all evidence for that.
    if ("nodeId" in piece && (asked += 1) > FEW && !touched().has(piece.nodeId)) return false;
    const [kind, id] = "edgeId" in piece ? (["edge", piece.edgeId] as const) : (["fact", piece.nodeId] as const), key = `${kind}/${id}`;
    const known = unseen.get(key);
    if (known !== undefined) return known;
    const row = kind === "edge" ? edgeRow(id) : factRow(id);
    if (!row) throw new Error(`No career ${kind} with id ${id}`);
    const hidden = computeHidden(ctx, kind, id, kind === "edge" ? Number((row as EdgeRow).a) : id, row.confirmation, kind === "edge" ? (edgeEvidence(`edge:${id}`) ?? emptyRests) : factRests(id));
    unseen.set(key, hidden);
    return hidden;
  });
  return states;
}

/**
 * Reads the state of every career edge (or the given `edgeIds`) in one batched pass — one query per
 * backing table, using range-filtered indexes and with zero per-edge queries. Intended for callers
 * that inspect many edges at once (e.g. career spans, connections, multi-employer date checks).
 */
export function edgeStates(db: DatabaseSync, edgeIds?: Iterable<number>): Map<number, Stated> {
  const requested = edgeIds === undefined ? null : [...new Set([...edgeIds].map(Number))];
  const result = new Map<number, Stated>();
  if (requested !== null && requested.length === 0) return result;

  const ctx = sharedContext(db);
  const narrow = requested !== null && requested.length <= FEW;
  const rows = (
    narrow
      ? db.prepare("SELECT id, from_id AS a, confirmation_state AS confirmation, invalidated_at AS gone FROM career_edges WHERE id IN (SELECT value FROM json_each(?))").all(JSON.stringify(requested))
      : db.prepare("SELECT id, from_id AS a, confirmation_state AS confirmation, invalidated_at AS gone FROM career_edges").all()
  ) as Array<{ id: number; a: number; confirmation: string; gone: string | null }>;
  const wanted = requested === null ? null : new Set(requested);
  const filtered = wanted === null ? rows : rows.filter((row) => wanted.has(Number(row.id)));
  if (!filtered.length) return result;

  const evidenceByEdge = new Map<number, Rest[]>();
  const evidenceRows = narrow
    ? (db.prepare("SELECT id, target, source, stance FROM career_evidence WHERE target IN (SELECT value FROM json_each(?))").all(JSON.stringify(filtered.map((row) => `edge:${row.id}`))) as unknown as Array<Rest & { target: string }>)
    : (db.prepare("SELECT id, target, source, stance FROM career_evidence WHERE target >= 'edge:' AND target < 'edge;'").all() as unknown as Array<Rest & { target: string }>);
  for (let i = 0; i < evidenceRows.length; i += 1) {
    const row = evidenceRows[i]!;
    const edgeId = Number(row.target.slice(5));
    if (!Number.isSafeInteger(edgeId) || row.target !== `edge:${edgeId}`) continue;
    const list = evidenceByEdge.get(edgeId);
    if (list) list.push(row);
    else evidenceByEdge.set(edgeId, [row]);
  }

  const origins = new Set<number>();
  if (!ctx.mirror && hasTable(db, "piece_origin")) {
    const originRows = narrow
      ? (db.prepare("SELECT piece FROM piece_origin WHERE piece IN (SELECT value FROM json_each(?)) AND program = 'gigradar'").all(JSON.stringify(filtered.map((row) => `sosia:edge/${row.id}`))) as Array<{ piece: string }>)
      : (db.prepare("SELECT piece FROM piece_origin WHERE piece >= 'sosia:edge/' AND piece < 'sosia:edge0' AND program = 'gigradar'").all() as Array<{ piece: string }>);
    for (let i = 0; i < originRows.length; i += 1) {
      const piece = originRows[i]!.piece;
      const edgeId = Number(piece.slice(11));
      if (Number.isSafeInteger(edgeId) && piece === `sosia:edge/${edgeId}`) origins.add(edgeId);
    }
  }

  const emptyRests: readonly Rest[] = [];
  const hasOrigins = origins.size > 0;
  for (let i = 0; i < filtered.length; i += 1) {
    const row = filtered[i]!;
    const id = Number(row.id);
    const rests = evidenceByEdge.get(id) ?? emptyRests;
    result.set(id, computeState(ctx, "edge", id, Number(row.a), row.confirmation, row.gone, rests, hasOrigins && origins.has(id)));
  }
  return result;
}

/**
 * One-pass snapshot of all career edges, their states, their standing non-denying evidence, and a
 * node-state reader sharing the exact same hold/aside/yeses context. Avoids rescanning `career_edges`
 * and `career_evidence` or rebuilding `sourceHolds`/`evidenceHolds` for callers that need all of them.
 */
export function careerStateSnapshot(db: DatabaseSync): CareerStateSnapshot {
  const ctx = sharedContext(db);
  const edgeStmt = db.prepare("SELECT id, from_id, to_id, relation, confirmation_state, invalidated_at FROM career_edges ORDER BY id");
  edgeStmt.setReturnArrays(true);
  const edgeRows = edgeStmt.all() as unknown as Array<[number, number, number, string, string, string | null]>;
  const edgeMap = new Map<number, Stated>();
  const edgeEvidence = new Map<number, StandingEdgeEvidence[]>();
  const edges: CareerEdgeSummary[] = new Array(edgeRows.length);

  if (edgeRows.length > 0) {
    const evidenceByEdge = new Map<number, EdgeRest | EdgeRest[]>();
    const evStmt = db.prepare("SELECT id, target, source, stance, source_kind FROM career_evidence WHERE target >= 'edge:' AND target < 'edge;'");
    evStmt.setReturnArrays(true);
    const evidenceRows = evStmt.all() as unknown as Array<[number, string, string, CareerEvidenceStance | null, string]>;
    for (let i = 0; i < evidenceRows.length; i += 1) {
      const row = evidenceRows[i]!;
      const edgeId = parsePrefixedId(row[1], 5);
      if (edgeId < 0) continue;
      const item: EdgeRest = { id: Number(row[0]), source: row[2], stance: row[3], kind: row[4] };
      const existing = evidenceByEdge.get(edgeId);
      if (existing === undefined) evidenceByEdge.set(edgeId, item);
      else if (Array.isArray(existing)) existing.push(item);
      else evidenceByEdge.set(edgeId, [existing, item]);
    }

    const origins = new Set<number>();
    if (!ctx.mirror && hasTable(db, "piece_origin")) {
      const origStmt = db.prepare("SELECT piece FROM piece_origin WHERE piece >= 'sosia:edge/' AND piece < 'sosia:edge0' AND program = 'gigradar'");
      origStmt.setReturnArrays(true);
      const originRows = origStmt.all() as unknown as Array<[string]>;
      for (let i = 0; i < originRows.length; i += 1) {
        const edgeId = parsePrefixedId(originRows[i]![0], 11);
        if (edgeId >= 0) origins.add(edgeId);
      }
    }

    const emptyRests: readonly EdgeRest[] = [];
    const singleBuf: EdgeRest[] = new Array(1);
    const hasOrigins = origins.size > 0;
    // Prime lazy context tables once before looping across all edges.
    ctx.yeses();
    ctx.aside();
    ctx.autoTargets();
    for (let i = 0; i < edgeRows.length; i += 1) {
      const row = edgeRows[i]!;
      const id = Number(row[0]);
      const a = Number(row[1]);
      edges[i] = { id, a, b: Number(row[2]), relation: row[3] };
      const raw = evidenceByEdge.get(id);
      let rests: readonly EdgeRest[];
      if (raw === undefined) rests = emptyRests;
      else if (Array.isArray(raw)) rests = raw;
      else { singleBuf[0] = raw; rests = singleBuf; }
      const standing = rests.length > 0 ? ([] as StandingEdgeEvidence[]) : undefined;
      edgeMap.set(id, computeState(ctx, "edge", id, a, row[4], row[5], rests, hasOrigins && origins.has(id), standing));
      if (standing && standing.length > 0) edgeEvidence.set(id, standing);
    }
  }

  return {
    edges,
    edgeStates: edgeMap,
    edgeEvidence,
    nodeStates: statesForWithContext(db, ctx),
    holds: ctx.source,
  };
}

/** The state of one piece. For more than one, ask `statesFor` or `edgeStates` once. */
export const stateOf = (db: DatabaseSync, piece: Piece): Stated => statesFor(db)(piece);

/** Whether something in this state may give years or be counted: what only waits may not. */
export const counted = ({ state }: Stated): boolean => state === "yes" || state === "gigradar" || state === "taken_in";

/**
 * Which edges a reader sees, by id, for one read or one transaction. A held or denied one nobody; one that waits only
 * the owner. Both ends have to be there for the reader: `sees` says which facts are. The owner also sees an edge to a
 * withdrawn fact. Another person's door has to bring `sees`: without it nothing is shown, since who may see a fact is
 * the owner's choice and is not in the twin.
 */
export function edgesShown(db: DatabaseSync, reader: Reader, sees?: Sees, states = statesFor(db)): (edgeId: number) => boolean {
  let ends = edgeRowsOf.get(states);
  if (!ends) {
    const one = db.prepare(`${EDGE_SQL} WHERE e.id = ?`), all = db.prepare(EDGE_SQL);
    ends = oneOrAll(
      (id: number) => one.get(id) as unknown as EdgeRow | undefined,
      () => new Map((all.all() as unknown as EdgeRow[]).map((row) => [Number(row.id), row])),
    );
  }
  const closed = !sees && (reader === "neighbour" || reader === "public");
  return (edgeId) => {
    const row = closed ? undefined : ends(edgeId);
    if (!row || (reader !== "owner" && !row.live)) return false;
    if (sees && !(sees(`sosia:fact/${row.a}`) && sees(`sosia:fact/${row.b}`))) return false;
    if ((row.has_a && factHidden(states, Number(row.a))) || (row.has_b && factHidden(states, Number(row.b)))) return false;
    const stated = states({ edgeId });
    return counted(stated) || (reader === "owner" && stated.state === "waits");
  };
}

/** Whether a reader sees one edge. For more than one, ask `edgesShown` once. */
export const edgeShown = (db: DatabaseSync, edgeId: number, reader: Reader, sees?: Sees): boolean => edgesShown(db, reader, sees)(edgeId);
