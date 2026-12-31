// The owner has a paper held, or lets it go (rt-54a). Whether one is held is asked in paper-held.ts, which this file
// gives on: recording-hold.ts asks it too, and must not load record.ts.
import type { DatabaseSync } from "node:sqlite";

import { holdPapersAgain } from "./held.ts";
import { documentHeld } from "./paper-held.ts";
import { DecisionError, write } from "./record.ts";

export { documentHeld } from "./paper-held.ts";

/** What the owner says of one paper takes the place of what was said of it before, by them or by its words. */
function choose(home: string, paper: number | string, state: "held" | "free"): { link: string; held: string | null } {
  const id = Number(/^(?:sosia:document\/)?(\d+)$/.exec(String(paper))?.[1] ?? Number.NaN);
  return write(home, (db: DatabaseSync) => {
    // A commit's record is kept as a document too, and is no paper.
    if (!Number.isInteger(id) || !db.prepare("SELECT 1 FROM documents WHERE id = ? AND hash NOT LIKE 'commit:%'").get(id)) throw new DecisionError("not_found", `There is no paper ${String(paper)}`);
    db.prepare(
      `INSERT INTO paper_holds (document_id, state, "by", reason, rule, looked_at) VALUES (?, ?, 'owner', ?, NULL, ?)
       ON CONFLICT (document_id) DO UPDATE SET state = excluded.state, "by" = excluded."by", reason = excluded.reason, rule = excluded.rule, looked_at = excluded.looked_at`,
    ).run(id, state, state === "held" ? "owner" : null, new Date().toISOString());
    holdPapersAgain(db);
    return { link: `sosia:document/${id}`, held: documentHeld(db, id) };
  });
}

/** Nothing of this paper, or of a copy of it, is read, searched, shown or used until it is let go. */
export const holdPaper = (home: string, paper: number | string) => choose(home, paper, "held");

/** It may be read and used again. `held` still says why when it waits as a copy of another paper that is held. */
export const releasePaper = (home: string, paper: number | string) => choose(home, paper, "free");
