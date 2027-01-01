// Waiting ties as rows, for tests: `suggest` takes no tie before rt-46b. Every tie here is made up.
import type { DatabaseSync } from "node:sqlite";

import { type Tie, tieKey, TieSchema } from "../ties.ts";

type Named = Omit<Tie, "do">;
/** One waiting tie from one source; `print` when the same paper says the same tie again. */
export const putTie = (db: DatabaseSync, source: string, tie: Named, print?: string): number => putTies(db, [{ source, tie }], print);
/** One row that several sources say together, each in its own words. */
export function putTies(db: DatabaseSync, said: Array<{ source: string; tie: Named }>, print?: string): number {
  const all = said.map(({ source, tie }) => ({ source, passage: `${tie.name}, ${tie.to.name}`, place: null, change: TieSchema.parse({ do: "tie", ...tie }) })), [first] = all;
  return Number(db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, ?, ?, '2026-07-01T10:00:00.000Z')")
    .run(first!.source, JSON.stringify(first!.change), first!.passage, JSON.stringify(all.length > 1 ? all : []), print ?? `${first!.source} ${tieKey(first!.change)}`).lastInsertRowid);
}
