// Read-only join chain lookups (story rt-84). Kept free of our own imports so twin.ts, skills.ts,
// card-questions.ts and career-cards.ts can read active joins without forming import circles.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
const hasJoinsTable = (db: DatabaseSync): boolean => hasTable(db, "joins");

/**
 * Follows an active join chain from `id` to its terminal kept fact, returning both the kept target
 * and every dropped node id traversed along the chain (`[id, ...intermediates]`).
 * Guards against cycles and returns null on pre-format-11 databases or when not joined.
 */
export function joinedTrail(db: DatabaseSync, id: number): { target: number; trail: number[] } | null {
  if (!hasJoinsTable(db)) return null;
  const step = db.prepare("SELECT keep_id FROM joins WHERE drop_id = ? AND undone_at IS NULL ORDER BY id DESC LIMIT 1");
  let current = id;
  const trail: number[] = [];
  const seen = new Set<number>([id]);
  while (true) {
    const row = step.get(current) as { keep_id: number } | undefined;
    if (!row) break;
    const next = Number(row.keep_id);
    if (seen.has(next)) break;
    seen.add(next);
    trail.push(current);
    current = next;
  }
  return trail.length ? { target: current, trail } : null;
}

/**
 * The fact another one was joined into, followed to the end of any active chain.
 * Guards against cycles and returns null on pre-format-11 databases or when not joined.
 */
export function joinedInto(db: DatabaseSync, id: number): number | null {
  return joinedTrail(db, id)?.target ?? null;
}

/** Every fact that was joined into another one, and still is. */
export const joinedAway = (db: DatabaseSync): Set<number> =>
  new Set(hasJoinsTable(db) ? (db.prepare("SELECT DISTINCT drop_id AS id FROM joins WHERE undone_at IS NULL").all() as Array<{ id: number }>).map((row) => Number(row.id)) : []);

/** The columns "one" fills when the kept fact has none (join-fill.ts). A join keeps the number of the column, so the order stays. */
export const FILL_COLUMNS = ["summary", "fluency_tier", "last_practiced_at", "confidence", "evidence_refs"] as const;

/** A join keeps the name of an attribute it filled only as this print (join-fill.ts). */
export const keyPrint = (key: string): string => createHash("sha256").update(key).digest("hex").slice(0, 16);
/** So what was filled is known again when the other fact shows it differently by then: a name in it can be held since. */
export const valuePrint = (value: unknown): string => keyPrint(JSON.stringify(value));
/** The columns of a version a join fills; it keeps the number of each, so the order stays. */
export const VERSION_COLUMNS = ["start", "end", "note"] as const;

/** The facts that got their level from the one joined into them. The owner's yes does not cover it. */
export function levelsFromJoins(db: DatabaseSync): Set<number> {
  if (!hasJoinsTable(db)) return new Set();
  return new Set((db.prepare("SELECT j.keep_id AS id FROM joins j, json_each(j.moved) e, json_each(e.value, '$.c') c WHERE j.undone_at IS NULL AND json_extract(e.value, '$.t') = 'fill' AND c.value = ?").all(FILL_COLUMNS.indexOf("fluency_tier")) as Array<{ id: number }>).map((row) => Number(row.id)));
}

/** Asked once for each fact of a list, so it is prepared once for each connection. */
const dropsOf = new WeakMap<DatabaseSync, ReturnType<DatabaseSync["prepare"]>>();
/** All active `drop_id`s joined directly or transitively into `keepId` (breadth-first, cycle-safe). */
export function activeJoinedSources(db: DatabaseSync, keepId: number): number[] {
  let step = dropsOf.get(db);
  if (!step) {
    if (!hasJoinsTable(db)) return [];
    dropsOf.set(db, (step = db.prepare("SELECT drop_id FROM joins WHERE keep_id = ? AND undone_at IS NULL ORDER BY id")));
  }
  const found: number[] = [];
  const seen = new Set<number>([keepId]);
  const queue = [keepId];
  while (queue.length) {
    const target = queue.shift()!;
    for (const row of step.all(target) as Array<{ drop_id: number }>) {
      const dropId = Number(row.drop_id);
      if (seen.has(dropId)) continue;
      seen.add(dropId);
      found.push(dropId);
      queue.push(dropId);
    }
  }
  return found;
}

interface Moves { keep: number; drop: number; moved: ReadonlyArray<{ t: string; id?: number; was?: number; to?: number }> }
const activeMoves = (db: DatabaseSync): Moves[] =>
  hasJoinsTable(db)
    ? (db.prepare("SELECT keep_id, drop_id, moved FROM joins WHERE undone_at IS NULL ORDER BY id").all() as Array<{ keep_id: number; drop_id: number; moved: string }>).map((row) => ({ keep: Number(row.keep_id), drop: Number(row.drop_id), moved: JSON.parse(row.moved) as Moves["moved"] }))
    : [];

/**
 * The evidence a fact (with its versions), or one version, had of its own: what a join moved away from it counts, and
 * what one brought to it does not. `brought`: that counts too, so it is all a fact had when it was joined away itself.
 */
export function originalPieces(db: DatabaseSync, joins: readonly Moves[] = activeMoves(db), brought = false): (of: "fact" | "version", id: number) => Array<{ id: number; source: string }> {
  const left = new Map<string, number[]>(), came = new Map<string, Set<number>>(), versionsLeft = new Map<number, number[]>(), versionsCame = new Map<number, Set<number>>();
  const add = <K>(map: Map<K, number[]>, key: K, id: number): void => void map.set(key, [...(map.get(key) ?? []), id]);
  const put = <K>(map: Map<K, Set<number>>, key: K, id: number): void => void map.set(key, (map.get(key) ?? new Set()).add(id));
  for (const { keep, moved } of joins) for (const entry of moved) {
    const id = Number(entry.id), was = Number(entry.was);
    if (entry.t === "ev_node") { add(left, `node:${was}`, id); put(came, `node:${keep}`, id); }
    if (entry.t === "ev_ver") { add(left, `version:${was}`, id); put(came, `version:${Number(entry.to)}`, id); }
    if (entry.t === "ver") { add(versionsLeft, was, id); put(versionsCame, keep, id); }
  }
  const at = db.prepare("SELECT id, source FROM career_evidence WHERE target = ? OR id IN (SELECT value FROM json_each(?)) ORDER BY id"), versions = db.prepare("SELECT id FROM career_skill_versions WHERE skill_id = ?");
  const on = (target: string): Array<{ id: number; source: string }> =>
    (at.all(target, JSON.stringify(left.get(target) ?? [])) as Array<{ id: number; source: string }>).filter((one) => brought || !came.get(target)?.has(Number(one.id)));
  return (of, id) => {
    if (of === "version") return on(`version:${id}`);
    const own = [...(versions.all(id) as Array<{ id: number }>).map((row) => Number(row.id)), ...(versionsLeft.get(id) ?? [])].filter((one) => brought || !versionsCame.get(id)?.has(one));
    return [...on(`node:${id}`), ...own.flatMap((one) => on(`version:${one}`))];
  };
}
