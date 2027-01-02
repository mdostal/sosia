// What the record tells of two things the owner does to a fact besides saying yes: answering a question of Home
// (card-questions.ts) and joining (join.ts). Both move the day a row was last written, although they wrote one or two
// details of it. So "was it there before the held paper came?" (detail-shown.ts) asks here when a detail was written: the
// steps keep the day from before them, and the last one that wrote that very detail counts. And an answer is the owner's
// word: the year they typed or picked and the spellings they called one firm are seen by them like what a yes covered.
// Reads only, ids and days and prints; for one read, as `evidenceHolds`.
import type { DatabaseSync } from "node:sqlite";

import { endsAnswered, isAbout, type TakenUndo } from "./answers-taken.ts";
import { ownDatesIn } from "./date-choice.ts";
import { hasTable, keyPrint, valuePrint, VERSION_COLUMNS } from "./joined.ts";
import { type Brought, type Details, filledBy, parse, type Says } from "./owner-saw.ts";

/** A write of a row: when, when it was written before that, and which details it wrote. */
export interface WrittenStep { at: string; before: string; wrote(field: string): boolean }

/** When this detail was written: back from the row's last write over every step that did not write it. */
export function writtenAt(row: string | undefined, steps: readonly WrittenStep[], field: string): string | undefined {
  const left = [...steps];
  for (let at = row; ;) {
    const i = left.findIndex((step) => step.at === at);
    if (i < 0) return at;
    const [step] = left.splice(i, 1);
    if (step!.wrote(field)) return at;
    at = step!.before;
  }
}

type Undo = TakenUndo & { ends?: Array<"from" | "to">; asked?: Array<"from" | "to">; picked?: { from?: string; to?: string }; aliasCountBefore?: number; aliasCountAfter?: number };
interface Answer { kind: string; answer: string; answered_at: string; undo: Undo | null }
export interface AnsweredFact { id: number; created_at: string; updated_at: string }

/** The answers that stand on a fact; read once for all of them, and again after a write. */
export function answersOn(db: DatabaseSync): (fact: AnsweredFact) => Answer[] {
  if (!hasTable(db, "question_answers")) return () => [];
  const changes = db.prepare("SELECT total_changes() AS n"), rows = db.prepare("SELECT kind, about, answer, answered_at, undo FROM question_answers WHERE state = 'answered' AND answer IS NOT NULL ORDER BY answered_at, rowid");
  let at = -1, on = new Map<number, Answer[]>();
  return (fact) => {
    const now = Number((changes.get() as { n: number }).n);
    if (now !== at) {
      on = new Map();
      for (const { about, undo: raw, ...row } of rows.all() as unknown as Array<Omit<Answer, "undo"> & { about: string | null; undo: string | null }>) {
        const undo = raw ? (parse(raw) as Undo) : null, answer = { ...row, undo };
        for (const id of new Set([...(about?.startsWith("node:") ? [Number(about.slice(5))] : []), ...(undo?.factId === undefined ? [] : [undo.factId]), ...(undo?.taken ?? [])])) on.set(id, [...(on.get(id) ?? []), answer]);
      }
      at = now;
    }
    return (on.get(fact.id) ?? []).filter((one) => isAbout(one, fact));
  };
}

/** The steps the owner's answers were. */
export const stepsOfAnswers = (answers: readonly Answer[], id: number): WrittenStep[] =>
  answers.flatMap(({ kind, answered_at: at, undo }) => {
    if (!undo || undo.factId !== id || !undo.prevUpdatedAt) return [];
    const ends = undo.ends ?? ["from", "to"];
    return [{ at, before: undo.prevUpdatedAt, wrote: (field: string) => (kind === "dates" ? ends.some((end) => end === field) : kind === "employer_spelling" && field === "attr.aliases") }];
  });
/** The steps the joins were that filled something in. */
export const stepsOfJoins = (joins: readonly Brought[], id: number): WrittenStep[] =>
  joins.flatMap((join) => {
    const entry = join.moved.find((one) => (one.t === "dates" || one.t === "fill") && Number(one.id) === id) as { at?: string } | undefined;
    return entry?.at ? [{ at: join.at, before: entry.at, wrote: (field: string) => filledBy(join, field, keyPrint) }] : [];
  });

/** b. The years an answer gave the fact, as far as they are on file now. A picked one is known by its print. */
export function yearsAnswered(answers: readonly Answer[], fact: AnsweredFact, details: Details): Says[] {
  return answers.flatMap(({ kind, answer, answered_at, undo }) => {
    if (kind !== "dates" || answer === "unknown" || answer === "other") return [];
    const own = ownDatesIn(answer);
    if (own) return [{ from: own.from, to: own.to }];
    const picked = (end: "from" | "to"): string | null => {
      const value = details[end] ?? null;
      if (value === null) return null;
      if (undo?.picked) return [value, value.slice(0, 7), value.slice(0, 4)].find((one) => valuePrint(one) === undo.picked![end]) ?? null;
      // An answer of an earlier version kept no print: it is the year on file as long as nobody wrote the fact since.
      return fact.updated_at === answered_at && (endsAnswered(answer, undo) ?? []).includes(end) ? value : null;
    };
    return [{ from: picked("from"), to: picked("to") }];
  });
}
/** b. The spellings the owner said are one firm with this one: an answer keeps which of its other names came with it. */
export const spellingsAnswered = (answers: readonly Answer[], aliases: unknown): string[] =>
  !Array.isArray(aliases) ? [] : answers.flatMap(({ kind, answer, undo }) => (kind !== "employer_spelling" || answer === "other" || answer === "unknown" || undo?.aliasCountAfter === undefined ? [] : aliases.slice(undo.aliasCountBefore ?? 0, undo.aliasCountAfter).filter((one): one is string => typeof one === "string")));

interface Moved { t: string; id?: number; from?: number; at?: string; v?: Array<[id: number, at: string, columns: number[]]> }
/**
 * When a part of a tie or a version was written: a yes and a join write neither the reason nor the years of a tie. The
 * steps are read when somebody asks, as most ties have neither; the row's own day alone is `steps: false`.
 */
export function partWritten(db: DatabaseSync, table: "career_edges" | "career_skill_versions", id: number): (column: string, steps?: boolean) => string | undefined {
  const day = (db.prepare(`SELECT updated_at FROM ${table} WHERE id = ?`).get(id) as { updated_at: string } | undefined)?.updated_at;
  let steps: WrittenStep[] | undefined;
  return (column, back = true) => (back ? writtenAt(day, (steps ??= table === "career_edges" ? stepsOfTie(db, id) : stepsOfVersion(db, id)), column) : day);
}
function joinsWith(db: DatabaseSync, id: number): Array<{ at: string; moved: Moved[] }> {
  if (!hasTable(db, "joins")) return [];
  return (db.prepare("SELECT joined_at AS at, moved FROM joins WHERE undone_at IS NULL AND instr(moved, ?) > 0 ORDER BY id").all(String(id)) as Array<{ at: string; moved: string }>).map(({ at, moved }) => ({ at, moved: JSON.parse(moved) as Moved[] }));
}
const stepsOfVersion = (db: DatabaseSync, id: number): WrittenStep[] =>
  joinsWith(db, id).flatMap(({ at, moved }) => moved.flatMap((one) => (one.t === "fill" ? (one.v ?? []) : [])).flatMap(([of, before, columns]) => (Number(of) === id ? [{ at, before, wrote: (column: string) => columns.some((n) => VERSION_COLUMNS[n] === column) }] : [])));
function stepsOfTie(db: DatabaseSync, id: number): WrittenStep[] {
  const wrote = (): boolean => false;
  const yeses = hasTable(db, "suggestions") ? (db.prepare("SELECT decided_at AS at, json_extract(undo, '$.edge.was.updated_at') AS before FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.edge.id') = ?").all(id) as Array<{ at: string | null; before: string | null }>) : [];
  return [
    ...yeses.flatMap(({ at, before }) => (at && before ? [{ at, before, wrote }] : [])),
    ...joinsWith(db, id).flatMap(({ at, moved }) => moved.filter((one) => Number(one.id) === id).flatMap((one) => {
      // A tie that came over with a join is the other fact's, word for word: it was written when that one was.
      const before = one.t === "edge_yes" ? one.at : one.t === "edge_new" ? moved.find((other) => other.t === "edge_drop" && Number(other.id) === Number(one.from))?.at : undefined;
      return before ? [{ at, before, wrote }] : [];
    })),
  ];
}
