// The one number of what waits for the owner's yes: the menu, the phone's More and the Waiting screen all say it.
// It is facts that wait, what Waiting lists beside them, and the lines of all job cards; each thing once.
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";

import { countWaitingLines } from "./career-cards.ts";
import { getMeta } from "./home.ts";
import { countWaiting, waitingFactIds } from "./owner.ts";

/** Only free papers are read for it, as for the lists themselves: the number tells nothing of a held one. */
export function countAllWaiting(db: DatabaseSync): number {
  const facts = waitingFactIds(db);
  // A copy of GigRadar has no cards.
  return facts.size + countWaiting(db) + (getMeta(db, "mode") === "own" ? countWaitingLines(db, facts) : 0);
}

/** The last count of each twin file, and what its files looked like then: every page asks, and putting all cards together takes time. */
const last = new Map<string, { looks: string; n: number }>();

const looksOf = (file: string): string =>
  [file, `${file}-wal`]
    .map((one) => fs.statSync(one, { bigint: true, throwIfNoEntry: false }))
    .map((stat) => (stat?.size ? [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(" ") : "none"))
    .join("|");

export function countAllWaitingOnce(file: string, db: DatabaseSync): number {
  // Looked at before the count: a write meanwhile makes the next one count again.
  const looks = looksOf(file), before = last.get(file);
  if (before?.looks === looks) return before.n;
  const n = countAllWaiting(db);
  last.set(file, { looks, n });
  return n;
}
