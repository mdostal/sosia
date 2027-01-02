// The owner's own words on one side of a thing (an interview's answer) wait
// under that thing's name. While only a held source gives the thing, they are
// shown nowhere and get no yes; they wait as they are.
import type { DatabaseSync } from "node:sqlite";

import { statesFor } from "./state.ts";

export function facetsOfHeld(db: DatabaseSync, states = statesFor(db)): Set<number> {
  const quiet = new Set<number>();
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'suggestions'").get()) return quiet;
  const rows = db.prepare("SELECT id, json_extract(what, '$.kind') AS kind, json_extract(what, '$.name') AS name FROM suggestions WHERE state = 'waiting' AND json_extract(what, '$.do') = 'facet'").all() as Array<{ id: number; kind: string; name: string }>;
  const named = db.prepare("SELECT id FROM career_nodes WHERE kind = ? AND name = ? COLLATE NOCASE");
  for (const { id, kind, name } of rows) {
    const found = named.all(kind, name) as Array<{ id: number }>;
    if (found.length && found.every((one) => states({ nodeId: Number(one.id) }).state === "held")) quiet.add(Number(id));
  }
  return quiet;
}
