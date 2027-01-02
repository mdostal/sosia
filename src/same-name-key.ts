// The owner's answers to "are these one?" (same-name.ts), by ids only. Kept free of imports of Sosia's own, so the graph,
// the joins and the yeses can read them without forming import circles.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const samePrint = (own: number, other: number): string => createHash("sha256").update(JSON.stringify(["same_name", own, other])).digest("hex");

/** What an answer that is no join left: `two`, or with `no` the second no: the other fact's `updated_at` before it, and when it was said. */
export interface SameAnswer { kind: "one_or_two"; shownPrint: ""; afterPrint: ""; pair: [own: number, other: number]; no?: { was: string; at: string } }

export function sameAnswers(db: DatabaseSync): SameAnswer[] {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'question_answers'").get()) return [];
  return (db.prepare("SELECT undo FROM question_answers WHERE kind = 'one_or_two' AND state = 'answered' AND json_type(undo, '$.pair') = 'array'").all() as Array<{ undo: string }>).map((row) => JSON.parse(row.undo) as SameAnswer);
}

/** Whether the owner said that two facts of one name are two. */
export function saidTwo(db: DatabaseSync): (a: number, b: number) => boolean {
  let two: Set<string> | undefined;
  return (a, b) => (two ??= new Set(sameAnswers(db).filter((one) => !one.no).flatMap(({ pair: [own, other] }) => [`${own}|${other}`, `${other}|${own}`]))).has(`${a}|${b}`);
}
