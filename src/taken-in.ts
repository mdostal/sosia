// What was taken in automatically and still stands (rt-27), for the readers that mark it. The log is written in src/auto-accept.ts.
import type { DatabaseSync } from "node:sqlite";

const hasLog = (db: DatabaseSync): boolean => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auto_accepts'").get();

/** Whether a fact is in use without the owner's yes, because a pass took it in. */
export function takenIn(db: DatabaseSync, nodeId: number): boolean {
  return hasLog(db) && !!db.prepare("SELECT 1 FROM auto_accepts a JOIN career_nodes n ON n.id = ? WHERE a.target = 'node:' || n.id AND a.state = 'active' AND n.confirmation_state <> 'owner_confirmed'").get(nodeId);
}

/**
 * The facts that no longer wait because a pass took them in. A fact that came from GigRadar and only got
 * another source from a pass is not among them: it keeps waiting as it did.
 */
export function answeredByPass(db: DatabaseSync): Set<number> {
  if (!hasLog(db)) return new Set();
  const rows = db.prepare(`SELECT DISTINCT CAST(substr(target, 6) AS INTEGER) AS id FROM auto_accepts a WHERE state = 'active' AND target LIKE 'node:%'
    AND (EXISTS (SELECT 1 FROM auto_accepts m WHERE m.target = a.target AND m.state = 'active' AND m.made = 1)
      OR NOT EXISTS (SELECT 1 FROM piece_origin o WHERE o.piece = 'sosia:fact/' || substr(a.target, 6) AND o.program = 'gigradar'))`).all() as Array<{ id: number }>;
  return new Set(rows.map((row) => Number(row.id)));
}
