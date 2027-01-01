// Read-only join chain lookups (story rt-84). Kept free of imports so twin.ts, skills.ts,
// card-questions.ts and career-cards.ts can read active joins without forming import circles.
import type { DatabaseSync } from "node:sqlite";

const hasJoinsTable = (db: DatabaseSync): boolean =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'joins'").get());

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

/** All active `drop_id`s joined directly or transitively into `keepId` (breadth-first, cycle-safe). */
export function activeJoinedSources(db: DatabaseSync, keepId: number): number[] {
  if (!hasJoinsTable(db)) return [];
  const step = db.prepare("SELECT drop_id FROM joins WHERE keep_id = ? AND undone_at IS NULL ORDER BY id");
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
