// How many facts show nowhere because of what is held (state.ts, `factHidden`), for the owner alone: a number, never a
// name. In all, and for each paper and recording that holds one back. A fact two of them hold back counts for both:
// letting either one go shows it.
import type { DatabaseSync } from "node:sqlite";

import { evidenceHolds, heldOnRecord } from "./evidence-held.ts";
import { episodeIdOf, sourceHolds } from "./recording-hold.ts";
import { factHidden, statesFor } from "./state.ts";

export interface HiddenFacts { all: number; /** By `sosia:document/<id>` and `sosia:recording/<id>`. */ by: ReadonlyMap<string, number> }

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

export function hiddenFacts(db: DatabaseSync): HiddenFacts {
  const holds = sourceHolds(db), states = statesFor(db, holds), evHolds = evidenceHolds(db, holds), by = new Map<string, number>();
  const pieces = db.prepare("SELECT id, source FROM career_evidence WHERE target = ? OR target IN (SELECT 'version:' || id FROM career_skill_versions WHERE skill_id = ?)");
  const quoted = hasTable(db, "held_evidence") ? db.prepare("SELECT recording_id, source FROM held_evidence WHERE evidence_id = ?") : null;
  let all = 0;
  for (const row of db.prepare("SELECT id FROM career_nodes WHERE invalidated_at IS NULL").all() as Array<{ id: number }>) {
    const id = Number(row.id);
    if (!factHidden(states, id)) continue;
    all += 1;
    const from = new Set<string>();
    for (const piece of pieces.all(`node:${id}`, id) as Array<{ id: number; source: string }>) {
      if (!heldOnRecord(evHolds, piece)) continue;
      const episode = episodeIdOf(db, piece.source), held = quoted?.get(piece.id) as { recording_id: number | null; source: string | null } | undefined;
      if (holds(piece.source) !== null) from.add(episode !== null ? `sosia:recording/${episode}` : piece.source.replace(/#.*$/, ""));
      else if (held?.source) from.add(held.source);
      else if (held?.recording_id) from.add(`sosia:recording/${held.recording_id}`);
    }
    for (const source of from) by.set(source, (by.get(source) ?? 0) + 1);
  }
  return { all, by };
}
