// An answer on a waiting line goes with it when a pass takes the line in (rt-83). The row of the answer says which facts
// the pass made with it (`taken`), and what the pass would have put there without it. So the answer covers the fact as if
// it was given there, and taking back either one leaves the other. Ids, dates' prints and years only; no words of a paper.
import type { DatabaseSync } from "node:sqlite";

import { isOwnDates } from "./date-choice.ts";

export type End = "from" | "to";
const ENDS = ["from", "to"] as const;
/** What a pass takes along of the answers on a line. `ends`: only those an answer covers. */
export interface TakenAnswers {
  /** The prints of the questions, as they are kept. */
  questions: readonly string[];
  ends: Readonly<Partial<Record<End, string | null>>>;
  /** What the sources alone give, for an answer that is taken back later; `open`: the ends they differ on. */
  bare: Readonly<Record<End, string | null>>;
  open: readonly End[];
}
export interface TakenUndo { taken?: number[]; open?: End[]; factId?: number; prevFrom?: string | null; prevTo?: string | null; prevUpdatedAt?: string | null; /** The ends an answer of an earlier version is about, which did not say so itself. */ covers?: End[] }
type Kept = TakenUndo & { kind: string; afterPrint?: string; asked?: End[]; ends?: End[] };
interface Row { question: string; kind: string; about: string | null; answer: string; undo: string | null }

const hasAnswers = (db: DatabaseSync): boolean => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'question_answers'").get() !== undefined;

/** The ends of the dates an answer is about; null where an old one does not say. */
export function endsAnswered(answer: string, undo: { asked?: End[]; ends?: End[]; covers?: End[] } | null): readonly End[] | null {
  if (isOwnDates(answer)) {
    const [from, to] = answer.slice(answer.indexOf(":") + 1).split("|");
    return [...(from ? ["from" as const] : []), ...(to ? ["to" as const] : [])];
  }
  return undo?.asked ?? undo?.ends ?? undo?.covers ?? null;
}

/** The fact a pass just made of a line carries the owner's answers on that line. The oldest first, so they come off in turn. */
export function carryAnswersIn(db: DatabaseSync, fact: number, kind: string, took: TakenAnswers, now: string): void {
  if (!took.questions.length) return;
  const rows = db.prepare("SELECT question, kind, about, answer, undo FROM question_answers WHERE state = 'answered' AND question IN (SELECT value FROM json_each(?)) ORDER BY rowid").all(JSON.stringify(took.questions)) as unknown as Row[];
  const keep = db.prepare("UPDATE question_answers SET about = ?, undo = ? WHERE question = ?");
  const stood: Record<End, string | null> = { ...took.bare };
  for (const row of rows) {
    // Whose firm it is, is said of the firm and not of each job there.
    if (row.kind === "employer_spelling" && (kind !== "employer" || row.answer === "other")) continue;
    const undo = (row.undo ? JSON.parse(row.undo) : { kind: row.kind }) as Kept;
    undo.taken = [...(undo.taken ?? []), fact];
    if (row.kind === "dates") {
      if (!endsAnswered(row.answer, undo)) undo.covers = ENDS.filter((end) => took.ends[end] !== undefined);
      const ends = endsAnswered(row.answer, undo) ?? [];
      Object.assign(undo, { factId: fact, prevFrom: stood.from, prevTo: stood.to, prevUpdatedAt: now });
      const open = took.open.filter((end) => ends.includes(end));
      if (open.length) undo.open = open;
      for (const end of ends) if (took.ends[end] !== undefined) stood[end] = took.ends[end]!;
    }
    keep.run(row.answer === "two" ? row.about : row.about ?? `node:${fact}`, JSON.stringify(undo), row.question);
  }
}

/** The fact is gone with the pass that made it: its line waits again, with the answers as they were given there. */
export function leaveAnswersIn(db: DatabaseSync, fact: number): void {
  if (!hasAnswers(db)) return;
  for (const row of db.prepare("SELECT question, about, undo FROM question_answers WHERE instr(undo, '\"taken\"') > 0").all() as unknown as Row[]) {
    const undo = JSON.parse(row.undo!) as Kept;
    if (!undo.taken?.includes(fact)) continue;
    const left = undo.taken.filter((one) => one !== fact);
    if (left.length) undo.taken = left;
    else delete undo.taken;
    if (undo.factId === fact) for (const key of ["factId", "prevFrom", "prevTo", "prevUpdatedAt", "open", "covers"] as const) delete undo[key];
    db.prepare("UPDATE question_answers SET about = ?, undo = ? WHERE question = ?").run(row.about === `node:${fact}` ? null : row.about, JSON.stringify(undo), row.question);
  }
}
