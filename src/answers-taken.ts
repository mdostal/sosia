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

/** The number of the newest yes that an answer was given after, also when that yes was taken back since. */
export const answersSaw = (db: DatabaseSync): number => hasAnswers(db) ? Number((db.prepare("SELECT COALESCE(MAX(json_extract(undo, '$.seqBefore')), 0) AS seq FROM question_answers WHERE undo IS NOT NULL").get() as { seq: number }).seq) : 0;

/** Is an answer about the fact that has this number now? One that got its number back since is another one, unless a pass took the answer in with it. */
export const isAbout = (answer: { answered_at: string; undo: TakenUndo | null }, fact: { id: number; created_at: string }): boolean => fact.created_at <= answer.answered_at || answer.undo?.taken?.includes(fact.id) === true;

/**
 * A yes comes off from under the answers on dates given after it. Their years stay on the fact; what stood before the yes
 * is now what the first of them puts back. Returns the dates the fact is to have.
 */
export function yearsSaidSince(db: DatabaseSync, fact: number, seq: number, before: Record<End, string | null>): Record<End, string | null> {
  const now = db.prepare("SELECT id, created_at, valid_from, valid_to FROM career_nodes WHERE id = ?").get(fact) as { id: number; created_at: string; valid_from: string | null; valid_to: string | null } | undefined;
  if (!now || !hasAnswers(db)) return before;
  const said = new Set<End>(), keep = db.prepare("UPDATE question_answers SET undo = ? WHERE question = ?");
  for (const row of db.prepare("SELECT question, answer, answered_at, undo FROM question_answers WHERE kind = 'dates' AND state = 'answered' AND about = ? AND undo IS NOT NULL ORDER BY rowid").all(`node:${fact}`) as unknown as Array<Row & { answered_at: string }>) {
    const undo = JSON.parse(row.undo!) as Kept & { seqBefore?: number; saw?: unknown };
    if ((undo.seqBefore ?? -1) < seq || !isAbout({ answered_at: row.answered_at, undo }, now)) continue;
    // One that lost a part to a forget puts nothing back any more, but what it said still stands.
    if (undo.prevFrom !== undefined && undo.prevTo !== undefined) {
      // What the yeses covered of it was about another date then.
      if ((!said.has("from") && undo.prevFrom !== before.from) || (!said.has("to") && undo.prevTo !== before.to)) delete undo.saw;
      if (!said.has("from")) undo.prevFrom = before.from;
      if (!said.has("to")) undo.prevTo = before.to;
      keep.run(JSON.stringify(undo), row.question);
    }
    for (const end of endsAnswered(row.answer, undo) ?? []) said.add(end);
  }
  return { from: said.has("from") ? now.valid_from : before.from, to: said.has("to") ? now.valid_to : before.to };
}
