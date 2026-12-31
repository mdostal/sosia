// What state a piece is in, and which edges a reader sees (rt-51). Never from
// the stored `proposed` alone (D56): an edge of GigRadar's, one that was taken
// in automatically and one that nobody has looked at are all stored so.
//
// A held edge is as if it were not there: it gives no name, no date, no count,
// and no gap either. Every reader that takes edges asks `edgesShown` first, or
// says beside its query why it does not.
import type { DatabaseSync } from "node:sqlite";

import { backsDirectly, type CareerEvidenceStance } from "./graph/schema.ts";
import { GONE, sourceHolds } from "./recording-hold.ts";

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
interface EdgeRow { id: number; a: number; b: number; confirmation: string; gone: string | null; live: number }
interface Rest { id: number; source: string; stance: CareerEvidenceStance | null }
interface HeldWritten { recording_id: number | null; reason: string }
interface Yes { auto: boolean; nodeId: number; sources: string[] }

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
  "f.id IS NOT NULL AND t.id IS NOT NULL AND f.invalidated_at IS NULL AND t.invalidated_at IS NULL AS live " +
  "FROM career_edges e LEFT JOIN career_nodes f ON f.id = e.from_id LEFT JOIN career_nodes t ON t.id = e.to_id";

/** The yeses that made each employer edge, and the automatic ones on each fact. Uses partial index `suggestions_yes` so waiting rows are never scanned. */
function readYeses(db: DatabaseSync): { edges: Map<number, Yes[]>; autoFacts: Set<number> } {
  const edges = new Map<number, Yes[]>(), autoFacts = new Set<number>();
  if (!hasTable(db, "suggestions")) return { edges, autoFacts };
  const hasAcceptedBy = hasColumn(db, "suggestions", "accepted_by");
  const hasSources = hasColumn(db, "suggestions", "sources");
  const sql = hasAcceptedBy
    ? `SELECT accepted_by AS "by", from_source, ${hasSources ? "sources" : "'[]' AS sources"}, json_extract(undo, '$.nodeId') AS node, json_extract(undo, '$.employerEdges') AS edges
       FROM suggestions WHERE state = 'yes' AND undo IS NOT NULL AND (accepted_by = 'auto' OR json_array_length(undo, '$.employerEdges') > 0)`
    : `SELECT 'owner' AS "by", from_source, ${hasSources ? "sources" : "'[]' AS sources"}, json_extract(undo, '$.nodeId') AS node, json_extract(undo, '$.employerEdges') AS edges
       FROM suggestions WHERE state = 'yes' AND undo IS NOT NULL AND json_array_length(undo, '$.employerEdges') > 0`;
  const rows = db.prepare(sql).all() as Array<{ by: string | null; from_source: string; sources: string | null; node: number | null; edges: string | null }>;
  for (const row of rows) {
    const auto = row.by === "auto", nodeId = row.node === null ? null : Number(row.node);
    if (auto && nodeId !== null) autoFacts.add(nodeId);
    const listed = JSON.parse(row.edges ?? "[]") as Array<{ id: number; was?: string | null }>;
    if (!listed.length || nodeId === null) continue;
    const yes: Yes = { auto, nodeId, sources: [row.from_source, ...(JSON.parse(row.sources ?? "[]") as Array<{ source: string }>).map((one) => one.source)] };
    // `was: null` is an edge that stood before this yes: one it closed. It did not make that one.
    for (const { id, was } of listed) if (was !== null) edges.set(id, [...(edges.get(id) ?? []), yes]);
  }
  return { edges, autoFacts };
}

/** Shared lazy lookup tables for one read or one transaction. */
interface SharedContext {
  source: (source: string) => string | null;
  mirror: boolean;
  aside: () => Set<number>;
  isHeld: (item: Rest) => boolean;
  yeses: () => { edges: Map<number, Yes[]>; autoFacts: Set<number> };
  autoTargets: () => Set<string>;
}

function sharedContext(db: DatabaseSync): SharedContext {
  const source = sourceHolds(db), mirror = fromGigradar(db);
  const aside = once(() =>
    hasTable(db, "evidence_set_aside")
      ? new Set((db.prepare("SELECT evidence_id AS id FROM evidence_set_aside").all() as Array<{ id: number }>).map((row) => Number(row.id)))
      : new Set<number>(),
  );
  // Preloaded map removes all per-item `held_evidence` queries.
  const heldWritten = once(() => {
    const map = new Map<number, HeldWritten>();
    if (!hasTable(db, "held_evidence")) return map;
    for (const row of db.prepare("SELECT evidence_id, recording_id, reason FROM held_evidence").all() as Array<{ evidence_id: number; recording_id: number | null; reason: string }>) {
      map.set(Number(row.evidence_id), { recording_id: row.recording_id === null ? null : Number(row.recording_id), reason: row.reason });
    }
    return map;
  });
  const isHeld = (item: Rest): boolean => {
    if (source(item.source) !== null) return true;
    const row = heldWritten().get(Number(item.id));
    if (!row) return false;
    return row.recording_id === null ? row.reason !== GONE : source(`sosia:recording/${row.recording_id}`) !== null;
  };
  const yeses = once(() => readYeses(db));
  const autoTargets = once(() =>
    hasTable(db, "auto_accepts") && hasColumn(db, "auto_accepts", "target")
      ? new Set((db.prepare("SELECT target FROM auto_accepts WHERE state = 'active'").all() as Array<{ target: string }>).map((row) => row.target))
      : new Set<string>(),
  );
  return { source, mirror, aside, isHeld, yeses, autoTargets };
}

/** Single source of truth for piece state rules, shared by `statesFor` and `edgeStates`. */
function computeState(
  ctx: SharedContext,
  kind: "edge" | "fact",
  id: number,
  nodeId: number,
  confirmation: string,
  gone: string | null,
  rests: readonly Rest[],
  fromOrigin: boolean,
): Stated {
  const target = kind === "edge" ? `edge:${id}` : `node:${id}`;
  const made = kind === "edge" ? (ctx.yeses().edges.get(id) ?? []).filter((yes) => yes.nodeId === nodeId) : [];
  // An employer edge has the state of the yeses that made it (D81), whatever is stored on it.
  const onlyAuto = made.length > 0 && made.every((yes) => yes.auto);
  const confirmed = made.some((yes) => !yes.auto) || (!onlyAuto && confirmation === "owner_confirmed");
  const aside = ctx.aside();
  const stands = rests.filter((item) => !ctx.isHeld(item) && !aside.has(Number(item.id)));
  // An automatic edge without evidence of its own rests on the sources of the yeses that made it.
  const allHeld = rests.length ? !stands.length : onlyAuto && made.every((yes) => yes.sources.every((one) => ctx.source(one) !== null));
  if (allHeld && !confirmed) return { state: "held", takenIn: false };
  // The same no as standing() in twin.ts: a denial, and nothing that says otherwise.
  if (gone !== null || (stands.some((item) => item.stance === "denies") && !stands.some(backsDirectly))) return { state: "denied", takenIn: false };
  if (confirmed) return { state: "yes", takenIn: false };
  const takenIn = onlyAuto || (kind === "fact" && ctx.yeses().autoFacts.has(id)) || ctx.autoTargets().has(target);
  if (ctx.mirror || fromOrigin) return { state: "gigradar", takenIn };
  return { state: takenIn ? "taken_in" : "waits", takenIn };
}

/** Shared edge-row reader attached to each `statesFor` function so `edgesShown` reuses its loaded edges. */
const edgeRowsOf = new WeakMap<(piece: Piece) => Stated, (id: number) => EdgeRow | undefined>();

/**
 * The state of any piece, for one read or one transaction, as `sourceHolds`: never keep it longer.
 * The first that fits: held (all it rests on waits or was set aside, and the owner said no yes), denied
 * (withdrawn, or the owner's no), yes, gigradar, taken in, waits.
 */
export function statesFor(db: DatabaseSync): (piece: Piece) => Stated {
  const ctx = sharedContext(db);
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
  const factAll = db.prepare("SELECT id, id AS node, confirmation_state AS confirmation, invalidated_at AS gone FROM career_nodes");
  const factRow = oneOrAll(
    (id: number) => factOne.get(id) as unknown as NodeRow | undefined,
    () => new Map((factAll.all() as unknown as NodeRow[]).map((row) => [Number(row.id), row])),
  );

  const evidenceOne = db.prepare("SELECT id, source, stance FROM career_evidence WHERE target = ?");
  const evidenceRange = (low: string, high: string) => {
    const all = db.prepare("SELECT id, target, source, stance FROM career_evidence WHERE target >= ? AND target < ?");
    return oneOrAll(
      (target: string) => evidenceOne.all(target) as unknown as Rest[],
      () => {
        const grouped = new Map<string, Rest[]>();
        for (const row of all.iterate(low, high) as Iterable<Rest & { target: string }>) {
          const list = grouped.get(row.target);
          if (list) list.push(row);
          else grouped.set(row.target, [row]);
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

  const known = new Map<string, Stated>();
  const read = (kind: "edge" | "fact", id: number): Stated => {
    if (kind === "edge") {
      const row = edgeRow(id);
      if (!row) throw new Error(`No career edge with id ${id}`);
      const rests = edgeEvidence(`edge:${id}`) ?? [];
      return computeState(ctx, "edge", id, Number(row.a), row.confirmation, row.gone, rests, !ctx.mirror && broughtEdge(`sosia:edge/${id}`));
    }
    const row = factRow(id);
    if (!row) throw new Error(`No career fact with id ${id}`);
    const versions = versionsOf(id) ?? [];
    const rests = [...(nodeEvidence(`node:${id}`) ?? []), ...versions.flatMap((v) => versionEvidence(`version:${v}`) ?? [])];
    return computeState(ctx, "fact", id, Number(row.node), row.confirmation, row.gone, rests, !ctx.mirror && broughtFact(`sosia:fact/${id}`));
  };
  const states = (piece: Piece): Stated => {
    const [kind, id] = "edgeId" in piece ? (["edge", piece.edgeId] as const) : (["fact", piece.nodeId] as const);
    const key = `${kind}/${id}`, stated = known.get(key) ?? read(kind, id);
    known.set(key, stated);
    return stated;
  };
  edgeRowsOf.set(states, edgeRow);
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

  const evidenceByTarget = new Map<string, Rest[]>();
  const evidenceRows = narrow
    ? (db.prepare("SELECT id, target, source, stance FROM career_evidence WHERE target IN (SELECT value FROM json_each(?))").all(JSON.stringify(filtered.map((row) => `edge:${row.id}`))) as unknown as Array<Rest & { target: string }>)
    : (db.prepare("SELECT id, target, source, stance FROM career_evidence WHERE target >= 'edge:' AND target < 'edge;'").iterate() as Iterable<Rest & { target: string }>);
  for (const row of evidenceRows) {
    const list = evidenceByTarget.get(row.target);
    if (list) list.push(row);
    else evidenceByTarget.set(row.target, [row]);
  }

  const origins = new Set<string>();
  if (!ctx.mirror && hasTable(db, "piece_origin")) {
    const originRows = narrow
      ? (db.prepare("SELECT piece FROM piece_origin WHERE piece IN (SELECT value FROM json_each(?)) AND program = 'gigradar'").all(JSON.stringify(filtered.map((row) => `sosia:edge/${row.id}`))) as Array<{ piece: string }>)
      : (db.prepare("SELECT piece FROM piece_origin WHERE piece >= 'sosia:edge/' AND piece < 'sosia:edge0' AND program = 'gigradar'").all() as Array<{ piece: string }>);
    for (const row of originRows) origins.add(row.piece);
  }

  for (const row of filtered) {
    const id = Number(row.id);
    const rests = evidenceByTarget.get(`edge:${id}`) ?? [];
    result.set(id, computeState(ctx, "edge", id, Number(row.a), row.confirmation, row.gone, rests, origins.has(`sosia:edge/${id}`)));
  }
  return result;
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
    const stated = states({ edgeId });
    return counted(stated) || (reader === "owner" && stated.state === "waits");
  };
}

/** Whether a reader sees one edge. For more than one, ask `edgesShown` once. */
export const edgeShown = (db: DatabaseSync, edgeId: number, reader: Reader, sees?: Sees): boolean => edgesShown(db, reader, sees)(edgeId);
