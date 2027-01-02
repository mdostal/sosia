// A yes that is gone stays gone. A yes can be taken back and a join undone, and each then puts back what stood there before
// it. What stood there can rest on a yes whose paper was forgotten since. So when papers are forgotten, everything kept for
// being put back is settled as the fact or tie itself is: with no yes left behind it, it is not confirmed there either, and
// what had nothing else to rest on goes instead of coming back. Imports nothing that opens the folder, as forget-twin.ts.
import type { DatabaseSync } from "node:sqlite";

type Row = Record<string, string | number | null>;
interface Marked { id: number; owner_confirmed: number; source_kind?: string }
interface EmployerEntry { id: number; was?: string | null; wasState?: string; wasUpdatedAt?: string }
interface Undo {
  seq?: number;
  nodeId?: number;
  node?: Row | null;
  yes?: Row | null;
  nothing?: true;
  facet?: unknown;
  added?: number[];
  evidence?: Row[];
  marked?: Marked[];
  edge?: { id: number; was: Row | null; added: number[]; marked: Marked[] };
  employerEdges?: EmployerEntry[];
}
interface Yes { id: number; auto: boolean; undo: Undo; changed?: boolean }
interface Entry { t: string; id?: number; was?: number; to?: number; seq?: number; node?: Left; edges?: Array<[number, Left]> }
interface Join { id: number; keep: number; drop: number; seq: number; moved: Entry[] }
/** What is left of its own once papers went: nothing at all, or something but no yes. */
type Left = "nothing" | "no yes";

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
const hasColumn = (db: DatabaseSync, table: string, column: string): boolean => (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some((one) => one.name === column);
const CONFIRMED = "owner_confirmed";
/** Whether a piece says that the owner said so. */
const ownKind = (kind: string, confirmed: number): boolean => kind === "owner" || confirmed === 1;

/** What a forget takes out: numbers of evidence, suggestions, facts and ties. */
export interface Going { evidence: ReadonlySet<number>; suggestions: readonly number[]; nodesGone: ReadonlyArray<{ id: number }>; edgesGone: readonly number[] }

/** Settles what is kept for being put back, before the plan of a forget takes any row out, in the same transaction. */
export function settleKeptYeses(db: DatabaseSync, p: Going): void {
  if (!hasTable(db, "suggestions") || !hasTable(db, "career_evidence") || !hasColumn(db, "suggestions", "undo")) return;
  // A snapshot can be older than the passes and than the mark on a piece.
  const by = hasColumn(db, "suggestions", "accepted_by") ? "accepted_by" : "NULL", confirmed = hasColumn(db, "career_evidence", "owner_confirmed") ? "owner_confirmed" : "0 AS owner_confirmed";
  const going = new Set(p.suggestions), goneNodes = new Set(p.nodesGone.map((one) => one.id)), goneEdges = new Set(p.edgesGone);
  const joins = !hasTable(db, "joins") ? [] : (db.prepare("SELECT id, keep_id, drop_id, moved FROM joins WHERE undone_at IS NULL ORDER BY id").all() as Array<{ id: number; keep_id: number; drop_id: number; moved: string }>)
    .map((row): Join => { const moved = JSON.parse(row.moved) as Entry[]; return { id: Number(row.id), keep: Number(row.keep_id), drop: Number(row.drop_id), seq: moved.find((one) => one.t === "meta")?.seq ?? 0, moved }; });

  // Where each moved piece has been, in order, and the join that brought it there.
  const ways = new Map<number, Array<{ target: string; join: Join | null }>>();
  for (const join of joins) for (const entry of join.moved) {
    if (entry.t !== "ev_node" && entry.t !== "ev_edge") continue;
    const id = Number(entry.id), way = ways.get(id) ?? [{ target: `${entry.t === "ev_node" ? "node" : "edge"}:${Number(entry.was)}`, join: null }];
    way.push({ target: entry.t === "ev_node" ? `node:${join.keep}` : `edge:${Number(entry.to)}`, join });
    ways.set(id, way);
  }
  const movedFrom = new Map<string, number[]>();
  for (const [id, way] of ways) for (const { target } of way.slice(0, -1)) movedFrom.set(target, [...(movedFrom.get(target) ?? []), id]);

  const pieceRow = db.prepare(`SELECT id, target, source_kind, ${confirmed} FROM career_evidence WHERE id = ?`), onTarget = db.prepare(`SELECT id, target, source_kind, ${confirmed} FROM career_evidence WHERE target = ?`);
  interface Piece { id: number; own: boolean; join: Join | null }
  /** Every piece this fact or tie has, or had before it was joined into another one. */
  const piecesOf = (target: string): Piece[] =>
    [...(onTarget.all(target) as Row[]), ...(movedFrom.get(target) ?? []).flatMap((id): Row[] => { const row = pieceRow.get(id) as Row | undefined; return row ? [row] : []; })]
      .map((row) => ({ id: Number(row.id), own: ownKind(String(row.source_kind), Number(row.owner_confirmed)), join: ways.get(Number(row.id))?.find((step) => step.target === target)?.join ?? null }));
  /** What is left of these; null when none of them goes. */
  const leftOf = (pieces: readonly Piece[]): Left | "a yes" | null => {
    const stay = pieces.filter((one) => !p.evidence.has(one.id));
    return stay.length === pieces.length ? null : !stay.length ? "nothing" : stay.some((one) => one.own) ? "a yes" : "no yes";
  };

  const targets = new Set<string>();
  for (const id of p.evidence) {
    const row = pieceRow.get(id) as Row | undefined;
    if (row) for (const target of [String(row.target), ...(ways.get(id) ?? []).map((step) => step.target)]) targets.add(target);
  }
  const read = (rows: unknown): Yes[] => (rows as Array<{ id: number; by: string | null; undo: string }>).map((row) => ({ id: Number(row.id), auto: row.by === "auto", undo: JSON.parse(row.undo) as Undo })).sort((a, b) => (a.undo.seq ?? 0) - (b.undo.seq ?? 0));
  // Which yeses are on a fact or a tie, and which judged it right: read once, since a paper can have given a thousand facts.
  const yesesOn = new Map<string, number[]>(), rightOn = new Map<string, number[]>(), put = (map: Map<string, number[]>, key: string, id: number): void => { const list = map.get(key); if (list) list.push(id); else map.set(key, [id]); };
  for (const row of db.prepare("SELECT id, json_extract(undo, '$.nodeId') AS node, json_extract(undo, '$.edge.id') AS edge, json_extract(undo, '$.right.target') AS right FROM suggestions WHERE state = 'yes' AND undo IS NOT NULL").iterate() as unknown as Iterable<{ id: number; node: number | null; edge: number | null; right: string | null }>) {
    if (row.node !== null) put(yesesOn, `node:${row.node}`, Number(row.id));
    if (row.edge !== null) put(yesesOn, `edge:${row.edge}`, Number(row.id));
    if (row.right !== null) put(rightOn, row.right, Number(row.id));
  }
  const yesRow = db.prepare(`SELECT id, ${by} AS by, undo FROM suggestions WHERE id = ?`), onIt = (target: string): Yes[] => read((yesesOn.get(target) ?? []).map((id) => yesRow.get(id)));
  const rightRow = db.prepare("SELECT json_extract(undo, '$.right') AS right FROM suggestions WHERE id = ?");
  const keepUndo = db.prepare("UPDATE suggestions SET undo = ? WHERE id = ?");

  for (const target of targets) {
    const [of, raw] = target.split(":") as [string, string], id = Number(raw), node = of === "node";
    if ((of !== "node" && of !== "edge") || (node ? goneNodes : goneEdges).has(id)) continue;
    const pieces = piecesOf(target), rated = [...new Set((rightOn.get(target) ?? []).map((one) => (rightRow.get(one) as { right: string }).right))].map((right) => JSON.parse(right) as { evidence: number; seq: number; beside?: true });

    // A fact that was joined into another one, or a tie of it, still has its own row.
    if (movedFrom.has(target) && leftOf(pieces) === "no yes") lower(db, node, id);
    // The one that was kept can be confirmed by what came with the other. Once that is taken apart again it is not.
    const own = leftOf(pieces.filter((one) => one.join === null));
    if (own === "nothing" || own === "no yes") for (const join of joins) {
      if (node ? join.keep !== id : !join.moved.some((entry) => entry.t === "ev_edge" && entry.to === id)) continue;
      let went = join.moved.find((entry) => entry.t === "went");
      if (!went) join.moved.push((went = { t: "went" }));
      if (node) went.node = own;
      else went.edges = [...(went.edges ?? []).filter(([edge]) => edge !== id), [id, own]];
      db.prepare("UPDATE joins SET moved = ? WHERE id = ?").run(JSON.stringify(join.moved), join.id);
    }

    // What each yes that stays found there, the last one first: without what it and those after it brought.
    let then = pieces;
    for (const yes of onIt(target).reverse()) {
      if (going.has(yes.id) || yes.auto) continue;
      const { undo } = yes, seq = undo.seq ?? 0, added = node ? undo.added : undo.edge!.added, had = undo.evidence && new Set(undo.evidence.map((one) => Number(one.id)));
      const marked = new Map(((node ? undo.marked : undo.edge!.marked) ?? []).map((one) => [Number(one.id), one]));
      then = then.filter((one) => (one.join === null || one.join.seq < seq) && (added ? !added.includes(one.id) : !had || had.has(one.id)))
        .map((one) => { const was = marked.get(one.id); return was ? { ...one, own: ownKind(was.source_kind ?? "", was.owner_confirmed) } : one; });
      const left = leftOf(then.map((one) => (rated.some((right) => right.evidence === one.id && right.seq > seq) ? { ...one, own: false } : one)));
      const was = node ? undo.node : undo.edge!.was;
      if (!was || undo.nothing || undo.facet || left === null || left === "a yes") continue;
      if (left === "nothing") { if (node) undo.nothing = true; else undo.edge!.was = null; }
      else if (was.confirmation_state === CONFIRMED) { was.confirmation_state = node ? "inferred" : "proposed"; if (node) undo.yes = null; }
      else continue;
      keepUndo.run(JSON.stringify(undo), yes.id);
    }

    // A tie whose first yes went stays confirmed while the owner judged it right: that yes carries it from now on.
    const carries = pieces.filter((one) => one.own && !p.evidence.has(one.id)).map((one) => rated.find((right) => right.evidence === one.id));
    if (!node && carries.length && carries.every((right) => right?.beside) && pieces.some((one) => one.own && p.evidence.has(one.id))) {
      const first = carries.reduce((a, b) => (b!.seq < a!.seq ? b : a))!, { beside: _, ...rest } = first;
      db.prepare("UPDATE suggestions SET undo = json_set(undo, '$.right', json(?)) WHERE json_extract(undo, '$.right.target') = ? AND json_extract(undo, '$.right.evidence') = ?").run(JSON.stringify({ ...rest, state: "proposed" }), target, first.evidence);
    }
  }
  settleEmployers(db, going, p.evidence, onIt, keepUndo);
}

/** The same for the link to an employer: a yes puts back how it stood, which an earlier yes can have made so. */
function settleEmployers(db: DatabaseSync, going: ReadonlySet<number>, evidence: ReadonlySet<number>, onIt: (target: string) => Yes[], keepUndo: ReturnType<DatabaseSync["prepare"]>): void {
  const facts = db.prepare("SELECT DISTINCT json_extract(undo, '$.nodeId') AS id FROM suggestions WHERE id IN (SELECT value FROM json_each(?)) AND state = 'yes' AND json_type(undo, '$.employerEdges') = 'array' AND json_extract(undo, '$.nodeId') IS NOT NULL").all(JSON.stringify([...going])) as Array<{ id: number }>;
  const proof = db.prepare("SELECT id FROM career_evidence WHERE target = ?");
  for (const { id } of facts) {
    const yeses = onIt(`node:${id}`);
    for (const [n, yes] of yeses.entries()) {
      if (going.has(yes.id) || yes.auto) continue;
      let changed = false;
      for (const edge of yes.undo.employerEdges ?? []) {
        if (edge.was === undefined) continue;
        const entryOf = (one: Yes): EmployerEntry | undefined => one.undo.employerEdges?.find((other) => other.id === edge.id);
        const before = yeses.slice(0, n).filter(entryOf), left = before.filter((one) => !going.has(one.id));
        if (left.length === before.length) continue;
        const added = new Set(yeses.slice(n).flatMap((one) => (entryOf(one) as { added?: number[] } | undefined)?.added ?? []));
        if (!left.length && edge.was === null && before.some((one) => entryOf(one)!.was === undefined) && (proof.all(`edge:${edge.id}`) as Array<{ id: number }>).every((one) => evidence.has(Number(one.id)) || added.has(Number(one.id)))) {
          // The yes that made the link went, and nothing else gives it.
          delete edge.was; delete edge.wasState; delete edge.wasUpdatedAt;
        } else if (edge.wasState === CONFIRMED && left.every((one) => one.auto)) edge.wasState = "proposed";
        else continue;
        changed = true;
      }
      if (changed) keepUndo.run(JSON.stringify(yes.undo), yes.id);
    }
  }
}

/** A fact or tie without a yes behind it is not confirmed. */
export function lower(db: DatabaseSync, node: boolean, id: number): void {
  if (node && hasTable(db, "owner_yes")) db.prepare("DELETE FROM owner_yes WHERE node_id = ?").run(id);
  db.prepare(`UPDATE ${node ? "career_nodes" : "career_edges"} SET confirmation_state = ? WHERE id = ? AND confirmation_state = ?`).run(node ? "inferred" : "proposed", id, CONFIRMED);
}

/**
 * For a twin in which papers were forgotten before this was kept: what is left of a fact whose yes on record has no line
 * any more that says so; null while it has one. Every yes of the owner left a line, so only forgetting took it. `except`:
 * pieces that go too; `marked`: how others stand without the yes that goes.
 */
export function yesWent(db: DatabaseSync, id: number, hasForgotten: () => boolean, except: readonly number[] = [], marked: readonly Marked[] = []): Left | null {
  const was = new Map(marked.map((one) => [Number(one.id), one]));
  const pieces = (db.prepare("SELECT id, source_kind, owner_confirmed FROM career_evidence WHERE target = ?").all(`node:${id}`) as Row[]).filter((one) => !except.includes(Number(one.id)));
  const own = pieces.some((one) => { const before = was.get(Number(one.id)); return ownKind(before?.source_kind ?? String(one.source_kind), before?.owner_confirmed ?? Number(one.owner_confirmed)); });
  return own || !hasForgotten() ? null : pieces.length ? "no yes" : "nothing";
}

/** After a join is undone: the two facts and the ties of the kept one as the forgotten papers left them (`went` in `joins.moved`). True when the kept fact has nothing else to rest on: it goes (`dropFact`). */
export function settleApart(db: DatabaseSync, keep: number, drop: number, moved: readonly unknown[], hasForgotten: () => boolean): boolean {
  const went = (moved as readonly Entry[]).find((one) => one.t === "went"), proof = db.prepare("SELECT source_kind, owner_confirmed FROM career_evidence WHERE target = ?");
  const stands = (target: string): Left | null => { const left = proof.all(target) as Row[]; return !left.length ? "nothing" : left.some((one) => ownKind(String(one.source_kind), Number(one.owner_confirmed))) ? null : "no yes"; };
  for (const [id] of went?.edges ?? []) {
    const left = stands(`edge:${id}`);
    if (left === "nothing") dropEdge(db, id);
    else if (left) lower(db, false, id);
  }
  const onRecord = hasTable(db, "owner_yes") ? db.prepare("SELECT 1 FROM owner_yes o JOIN career_nodes n ON n.id = o.node_id WHERE n.id = ? AND n.confirmation_state = ?") : null;
  const old = (id: number): Left | null => (onRecord?.get(id, CONFIRMED) ? yesWent(db, id, hasForgotten) : null);
  if (old(drop)) lower(db, true, drop);
  const left = went?.node ? stands(`node:${keep}`) : old(keep);
  if (left === "no yes") lower(db, true, keep);
  return left === "nothing";
}

const LOOSE = [["piece_copy", "copy_id"], ["piece_copy", "original_id"], ["held_evidence", "evidence_id"], ["evidence_set_aside", "evidence_id"]] as const;
function dropEvidence(db: DatabaseSync, target: string): void {
  for (const { id } of db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(target) as Array<{ id: number }>) {
    for (const [table, column] of LOOSE) if (hasTable(db, table)) db.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).run(id);
    dropLink(db, `sosia:evidence/${id}`);
  }
  db.prepare("DELETE FROM career_evidence WHERE target = ?").run(target);
}
function dropLink(db: DatabaseSync, link: string): void {
  db.prepare("DELETE FROM piece_origin WHERE piece = ?").run(link);
  db.prepare("DELETE FROM find_index WHERE link = ?").run(link);
}
function dropEdge(db: DatabaseSync, id: number): void {
  dropEvidence(db, `edge:${id}`);
  db.prepare("DELETE FROM career_edges WHERE id = ?").run(id);
  dropLink(db, `sosia:edge/${id}`);
}
/** Takes a fact off file that nothing gives any more, as forgetting its last paper does. */
export function dropFact(db: DatabaseSync, id: number): void {
  for (const edge of db.prepare("SELECT id FROM career_edges WHERE from_id = ? OR to_id = ?").all(id, id) as Array<{ id: number }>) dropEdge(db, Number(edge.id));
  dropEvidence(db, `node:${id}`);
  for (const version of db.prepare("SELECT id FROM career_skill_versions WHERE skill_id = ?").all(id) as Array<{ id: number }>) dropEvidence(db, `version:${version.id}`);
  db.prepare("DELETE FROM career_skill_versions WHERE skill_id = ?").run(id);
  db.prepare("DELETE FROM career_facets WHERE node_id = ?").run(id);
  db.prepare("DELETE FROM owner_yes WHERE node_id = ?").run(id);
  db.prepare("DELETE FROM question_answers WHERE about = ?").run(`node:${id}`);
  db.prepare("UPDATE career_nodes SET supersedes_id = NULL WHERE supersedes_id = ?").run(id);
  db.prepare("DELETE FROM career_nodes WHERE id = ?").run(id);
  dropLink(db, `sosia:fact/${id}`);
}
