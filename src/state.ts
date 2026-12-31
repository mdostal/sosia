// What state a piece is in, and which edges a reader sees (rt-51). Never from
// the stored `proposed` alone (D56): an edge of GigRadar's, one that was taken
// in automatically and one that nobody has looked at are all stored so.
//
// A held edge is as if it were not there: it gives no name, no date, no count,
// and no gap either. Every reader that takes edges asks `edgesShown` first, or
// says beside its query why it does not.
import type { DatabaseSync } from "node:sqlite";

import { backsDirectly, type CareerEvidence } from "./graph/index.ts";
import { evidenceHolds } from "./held.ts";
import { getMeta } from "./home.ts";
import { sourceHolds } from "./recording-hold.ts";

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

/** A mirror holds only what came from GigRadar. In a twin of its own, `piece_origin` says it per piece. */
export const fromGigradar = (db: DatabaseSync): boolean => getMeta(db, "mode") === "mirror";

/** A yes that names an employer edge, or an automatic one on a fact. */
interface Row { id: number; node: number; confirmation: string; gone: string | null }
type Rest = Pick<CareerEvidence, "id" | "source" | "stance">;
interface Yes { auto: boolean; nodeId: number; sources: string[] }

const once = <T>(make: () => T): (() => T) => {
  let made: { value: T } | undefined;
  return () => (made ??= { value: make() }).value;
};
/** Past this many questions the whole table is read at once: a list asks about thousands of edges, a page about a few. */
const FEW = 40;
const oneOrAll = <K, V>(one: (key: K) => V | undefined, all: () => Map<K, V>): ((key: K) => V | undefined) => {
  let asked = 0, read: Map<K, V> | undefined;
  return (key) => (read || (asked += 1) > FEW ? (read ??= all()).get(key) : one(key));
};
const hasColumn = (db: DatabaseSync, table: string, column: string): boolean => Boolean(db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name = ?").get(table, column));

/** The yeses that made each employer edge, and the automatic ones on each fact. One read of the yeses, none of what waits. */
function readYeses(db: DatabaseSync): { edges: Map<number, Yes[]>; autoFacts: Set<number> } {
  const edges = new Map<number, Yes[]>(), autoFacts = new Set<number>();
  // While an older twin is being upgraded it has no such column yet, and nothing automatic in it.
  if (!hasColumn(db, "suggestions", "accepted_by")) return { edges, autoFacts };
  const rows = db.prepare(`SELECT accepted_by AS "by", from_source, sources, json_extract(undo, '$.nodeId') AS node, json_extract(undo, '$.employerEdges') AS edges FROM suggestions
    WHERE state = 'yes' AND undo IS NOT NULL AND (accepted_by = 'auto' OR json_array_length(undo, '$.employerEdges') > 0)`).all() as Array<{ by: string | null; from_source: string; sources: string | null; node: number; edges: string | null }>;
  for (const row of rows) {
    const auto = row.by === "auto", nodeId = Number(row.node);
    if (auto) autoFacts.add(nodeId);
    const listed = JSON.parse(row.edges ?? "[]") as Array<{ id: number; was?: string | null }>;
    if (!listed.length) continue;
    const yes: Yes = { auto, nodeId, sources: [row.from_source, ...(JSON.parse(row.sources ?? "[]") as Array<{ source: string }>).map((one) => one.source)] };
    // `was: null` is an edge that stood before this yes: one it closed. It did not make that one.
    for (const { id, was } of listed) if (was !== null) edges.set(id, [...(edges.get(id) ?? []), yes]);
  }
  return { edges, autoFacts };
}

/**
 * The state of any piece, for one read or one transaction, as `sourceHolds`: never keep it longer.
 * The first that fits: held (all it rests on waits or was set aside, and the owner said no yes), denied
 * (withdrawn, or the owner's no), yes, gigradar, taken in, waits.
 */
export function statesFor(db: DatabaseSync): (piece: Piece) => Stated {
  const source = sourceHolds(db), asks = evidenceHolds(db, source), mirror = fromGigradar(db);
  const aside = once(() => new Set((db.prepare("SELECT evidence_id AS id FROM evidence_set_aside").all() as Array<{ id: number }>).map((row) => Number(row.id))));
  // Evidence that nobody wrote down as held waits only for its source: most of it, so `held.ts` is asked for the rest.
  const written = once(() => new Set(hasColumn(db, "held_evidence", "evidence_id") ? (db.prepare("SELECT evidence_id AS id FROM held_evidence").all() as Array<{ id: number }>).map((row) => Number(row.id)) : []));
  const isHeld = (item: Rest): boolean => (source(item.source) !== null || written().has(Number(item.id))) && asks(item) !== null;
  const yeses = once(() => readYeses(db));
  const origin = once(() => ({ one: db.prepare("SELECT 1 FROM piece_origin WHERE piece = ? AND program = 'gigradar'"), all: db.prepare("SELECT piece FROM piece_origin WHERE program = 'gigradar'") }));
  const brought = oneOrAll((piece: string) => origin().one.get(piece) !== undefined, () => new Map((origin().all.all() as Array<{ piece: string }>).map((row) => [row.piece, true])));
  const log = once(() => new Set(hasColumn(db, "auto_accepts", "target") ? (db.prepare("SELECT target FROM auto_accepts WHERE state = 'active'").all() as Array<{ target: string }>).map((row) => row.target) : []));
  const rowOf = (table: string, node: string) => {
    const sql = `SELECT id, ${node} AS node, confirmation_state AS confirmation, invalidated_at AS gone FROM ${table}`, one = db.prepare(`${sql} WHERE id = ?`), all = db.prepare(sql);
    return oneOrAll((id: number) => one.get(id) as unknown as Row | undefined, () => new Map((all.all() as unknown as Row[]).map((row) => [Number(row.id), row])));
  };
  const rows = { edge: rowOf("career_edges", "from_id"), fact: rowOf("career_nodes", "id") };
  const evidence = db.prepare("SELECT id, source, stance FROM career_evidence WHERE target = ?"), everything = db.prepare("SELECT id, target, source, stance FROM career_evidence ORDER BY id");
  const restsOn = oneOrAll((target: string) => evidence.all(target) as unknown as Rest[], () => {
    const all = new Map<string, Rest[]>();
    for (const row of everything.iterate() as Iterable<Rest & { target: string }>) {
      const list = all.get(row.target);
      if (list) list.push(row);
      else all.set(row.target, [row]);
    }
    return all;
  });
  const versions = db.prepare("SELECT id FROM career_skill_versions WHERE skill_id = ?");
  const known = new Map<string, Stated>();

  const read = (kind: "edge" | "fact", id: number): Stated => {
    const row = rows[kind](id);
    if (!row) throw new Error(`No career ${kind} with id ${id}`);
    const target = kind === "edge" ? `edge:${id}` : `node:${id}`;
    const made = kind === "edge" ? (yeses().edges.get(id) ?? []).filter((yes) => yes.nodeId === Number(row.node)) : [];
    // An employer edge has the state of the yeses that made it (D81), whatever is stored on it.
    const onlyAuto = made.length > 0 && made.every((yes) => yes.auto);
    const confirmed = made.some((yes) => !yes.auto) || (!onlyAuto && row.confirmation === "owner_confirmed");
    const targets = [target, ...(kind === "fact" ? (versions.all(id) as Array<{ id: number }>).map((version) => `version:${version.id}`) : [])];
    const rests = targets.flatMap((one) => restsOn(one) ?? []);
    const stands = rests.filter((item) => !isHeld(item) && !aside().has(Number(item.id)));
    // An automatic edge without evidence of its own rests on the sources of the yeses that made it.
    const allHeld = rests.length ? !stands.length : onlyAuto && made.every((yes) => yes.sources.every((one) => source(one) !== null));
    if (allHeld && !confirmed) return { state: "held", takenIn: false };
    // The same no as standing() in twin.ts: a denial, and nothing that says otherwise.
    if (row.gone !== null || (stands.some((item) => item.stance === "denies") && !stands.some(backsDirectly))) return { state: "denied", takenIn: false };
    if (confirmed) return { state: "yes", takenIn: false };
    const takenIn = onlyAuto || (kind === "fact" && yeses().autoFacts.has(id)) || log().has(target);
    if (mirror || brought(`sosia:${kind}/${id}`)) return { state: "gigradar", takenIn };
    return { state: takenIn ? "taken_in" : "waits", takenIn };
  };
  return (piece) => {
    const [kind, id] = "edgeId" in piece ? (["edge", piece.edgeId] as const) : (["fact", piece.nodeId] as const);
    const key = `${kind}/${id}`, stated = known.get(key) ?? read(kind, id);
    known.set(key, stated);
    return stated;
  };
}

/** The state of one piece. For more than one, ask `statesFor` once. */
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
  type Ends = { id: number; a: number; b: number; live: number };
  const sql = "SELECT e.id, f.id AS a, t.id AS b, f.invalidated_at IS NULL AND t.invalidated_at IS NULL AS live FROM career_edges e JOIN career_nodes f ON f.id = e.from_id JOIN career_nodes t ON t.id = e.to_id";
  const one = db.prepare(`${sql} WHERE e.id = ?`), all = db.prepare(sql);
  const ends = oneOrAll((id: number) => one.get(id) as Ends | undefined, () => new Map((all.all() as Ends[]).map((row) => [Number(row.id), row])));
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
