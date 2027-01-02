// Whether the summary of a fact ("what was built") may be shown while one of its papers is held (rt-81): by the one rule
// of every detail (detail-shown.ts). When it may not, it is "held", so that nobody says there is none on file.
import type { DatabaseSync } from "node:sqlite";

import { judgeOf } from "./certificate-shown.ts";
import type { Judge, ShownReading } from "./detail-shown.ts";
import { getCareerNode } from "./graph/index.ts";

/** What may be said of a fact's summary: the words, "held" where there are some that may not be shown, or null for none on file. */
export function summaryShown(db: DatabaseSync, fact: { id: number; summary: string | null }, read: ShownReading, judge: Judge = judgeOf(db, read)): { words: string } | "held" | null {
  const words = fact.summary?.trim();
  if (!words) return null;
  const node = getCareerNode(fact.id, { db });
  const shown = node ? judge(node).detail("summary", words) : words;
  return shown === null ? "held" : { words: shown };
}
