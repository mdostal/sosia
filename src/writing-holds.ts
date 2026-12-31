// Keeps the writing store in step with what the twin holds (rt-106). The two
// are separate files, so the order is fixed: a hold is written here before
// the twin keeps it, and a release only after. Stopped between the two, a
// piece waits; it is never usable while what it rests on is held.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { twinDbPath } from "./home.ts";
import { BusyError, takeLock } from "./lock.ts";
import { interviewHeld } from "./recording-hold.ts";
import { holdInterview, letGoInterview, openWriting, SOSIA_INTERVIEW, WRITING_FORMAT } from "./writing.ts";

const writingIn = (home: string): boolean => fs.existsSync(path.join(home, "writing.db"));

/** Called inside the write that holds an interview, before the twin keeps it. */
export function holdAnswers(twin: DatabaseSync, interview: string): void {
  const file = twin.location(), home = file && path.dirname(file);
  if (!home || !writingIn(home)) return;
  const writing = openWriting(home);
  try {
    holdInterview(writing, interview);
  } finally {
    writing.close();
  }
}

/**
 * Puts the writing store right by what the twin has kept: after a release, and
 * at a start, when a stop or an earlier version may have left it behind. It
 * lets go only while it has the folder to itself; while something else changes
 * the twin it only holds, as a release may not be decided yet.
 */
export function followHolds(home: string): void {
  if (!writingIn(home) || !fs.existsSync(twinDbPath(home))) return;
  let free: (() => void) | null = null;
  try {
    free = takeLock(home, "record");
  } catch (error) {
    if (!(error instanceof BusyError)) throw error;
  }
  try {
    // Not read only: a write that was cut off is rolled back by whoever opens the file next.
    const twin = new DatabaseSync(twinDbPath(home), { timeout: 5000 });
    try {
      twin.exec("PRAGMA query_only = ON");
      const writing = openWriting(home);
      try {
        const interviews = writing.prepare("SELECT DISTINCT substr(external_id, 1, instr(external_id, '/') - 1) AS id FROM pieces WHERE source = ?").all(SOSIA_INTERVIEW) as Array<{ id: string }>;
        for (const { id } of interviews) {
          if (interviewHeld(twin, id)) holdInterview(writing, id);
          else if (free) letGoInterview(writing, id);
        }
        if (Number((writing.prepare("PRAGMA user_version").get() as { user_version: number }).user_version) < WRITING_FORMAT) {
          writing.exec(`PRAGMA user_version = ${WRITING_FORMAT}`);
        }
      } finally {
        writing.close();
      }
    } finally {
      twin.close();
    }
  } finally {
    free?.();
  }
}
