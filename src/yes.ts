// The owner's yes to a fact. It covers the fact as it stood when it was
// given: the evidence already attached and the level it had. Anything a
// tool adds afterwards is a suggestion until it gets a yes of its own. It
// covers the details that were shown, not those only a held paper says
// (owner-saw.ts).
import type { DatabaseSync } from "node:sqlite";

import { keepWhatOwnerSaw } from "./certificate-shown.ts";
import { confirmCareerRows, getCareerNode } from "./graph/index.ts";
import { inTransaction } from "./graph/storage.ts";

export interface OwnerYes {
  saidAt: string;
  fluencyTier: string | null;
}

/** Records the owner's yes to one fact. Saying yes again covers what is attached by then. */
export function sayYes(db: DatabaseSync, nodeId: number, opts: { now?: string } = {}): OwnerYes {
  const now = opts.now ?? new Date().toISOString();
  return inTransaction(db, () => {
    const node = getCareerNode(nodeId, { db });
    if (!node) throw new Error(`No fact with id ${nodeId}`);
    if (node.invalidatedAt) throw new Error(`Fact ${nodeId} was withdrawn; a yes cannot bring it back`);
    confirmCareerRows({ nodeIds: [nodeId] }, { db, now });
    keepWhatOwnerSaw(db, nodeId, 0, node.confirmationState === "owner_confirmed");
    db.prepare("INSERT INTO owner_yes (node_id, said_at, fluency_tier) VALUES (?, ?, ?) ON CONFLICT (node_id) DO UPDATE SET said_at = excluded.said_at, fluency_tier = excluded.fluency_tier")
      .run(nodeId, now, node.fluencyTier);
    return { saidAt: now, fluencyTier: node.fluencyTier };
  });
}

/** When the owner said yes to this fact, or null when that is not on record (a mirror copies the yes, not its date). */
export function ownerYes(db: DatabaseSync, nodeId: number): OwnerYes | null {
  const row = db.prepare("SELECT said_at, fluency_tier FROM owner_yes WHERE node_id = ?").get(nodeId) as { said_at: string; fluency_tier: string | null } | undefined;
  return row ? { saidAt: row.said_at, fluencyTier: row.fluency_tier } : null;
}
