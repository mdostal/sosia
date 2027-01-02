// What the owner answered before about a line, when the line has changed since (rt-83): another paper came, one was
// forgotten or is held, or a pass made a fact of it. An answer holds as long as nothing new is said. With a new year or
// name it is asked again, and then their answer is one of the choices. So the cards, Home, the opened page and a pass
// all read the same word.
import type { DatabaseSync } from "node:sqlite";

import { type End, endsAnswered } from "./answers-taken.ts";
import { liveSuggestionsOf, type QuestionAnswerRow, type QuestionContext, type QuestionKind } from "./card-questions.ts";
import { datesDisagree } from "./conflicts.ts";
import { type ChoiceSaid, datesChosen, isDateChoice, isOwnDates, ownDatesIn, type PaperDates } from "./date-choice.ts";
import { datesPrint } from "./question-prints.ts";

const ENDS = ["from", "to"] as const;
const year = (date: string): string => date.slice(0, 4);
const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort();

interface Undo { asked?: End[]; ends?: End[]; covers?: End[]; taken?: number[]; prevFrom?: string | null; prevTo?: string | null; pair?: unknown; /** Who gave the years that stood beside each other (card-questions.ts). */ seen?: ChoiceSaid }
interface Kept { row: QuestionAnswerRow; ids: number[]; undo: Undo | null; n: number }
interface Index { ofLine: Map<number, Kept[]>; ofFact: Map<number, Kept[]>; of: Map<QuestionAnswerRow, Kept> }
const indexes = new WeakMap<ReadonlyMap<string, QuestionAnswerRow>, Index>();
function indexOf(answers: ReadonlyMap<string, QuestionAnswerRow>): Index {
  let index = indexes.get(answers);
  if (index) return index;
  index = { ofLine: new Map(), ofFact: new Map(), of: new Map() };
  const put = (map: Map<number, Kept[]>, id: number, one: Kept): void => void (map.get(id)?.push(one) ?? map.set(id, [one]));
  const rows = [...new Set(answers.values())].filter((row) => row.state === "answered" && row.answer !== null);
  rows.forEach((row, n) => {
    const undo = row.undo ? (JSON.parse(row.undo) as Undo) : null;
    if (undo?.pair) return;
    const one: Kept = { row, ids: JSON.parse(row.suggestion_ids) as number[], undo, n };
    index!.of.set(row, one);
    for (const id of one.ids) put(index!.ofLine, id, one);
    const fact = /^node:(\d+)$/.exec(row.about ?? "")?.[1];
    for (const id of new Set([...(fact ? [Number(fact)] : []), ...(undo?.taken ?? [])])) put(index!.ofFact, id, one);
  });
  indexes.set(answers, index);
  return index;
}

/** The answers of one kind on a line or its fact, the newest first. */
function saidOn(ctx: QuestionContext, kind: QuestionKind, facts: readonly number[], ids: readonly number[]): Kept[] {
  const index = indexOf(ctx.answers);
  const found = new Set([...facts.flatMap((id) => index.ofFact.get(id) ?? []), ...ids.flatMap((id) => index.ofLine.get(id) ?? [])]);
  return [...found].filter((one) => one.row.kind === kind).sort((a, b) => (a.row.answered_at < b.row.answered_at ? 1 : a.row.answered_at > b.row.answered_at ? -1 : b.n - a.n));
}

/** What a pass read of the answers on these suggestions. It looks again right before it writes: another answer is another line. */
export function answersOn(answers: ReadonlyMap<string, QuestionAnswerRow>, ids: readonly number[]): { print: string; questions: string[] } {
  const { ofLine } = indexOf(answers);
  const rows = [...new Set(ids.flatMap((id) => ofLine.get(id) ?? []))].map(({ row }) => row);
  return { print: sorted(rows.map((row) => `${row.question} ${row.answer} ${row.answered_at}`)).join("\n"), questions: rows.map((row) => row.question) };
}

/** Their word on one end of the dates. `holds`: nothing new was said since. `at`: null with `present` or `unknown`, or when nothing free gives it. */
export interface EndSaid { question: string; answer: string; holds: boolean; typed: boolean; at: string | null; present?: true; unknown?: true; legacy?: true }
export interface DatesSaid {
  /** The ends to ask about now. */
  asks: Record<End, boolean>;
  question: string;
  /** The years in that print, also one they typed; "pres" for still there. */
  years: Record<End, string[]>;
  words: Partial<Record<End, EndSaid>>;
}

/**
 * The question about the dates of a line, and what the owner said about it. `years`: every date given for an end, of the
 * fact first. `givers`: the same by source, for what a pick means; the fact first, and `dropId` of one joined into it.
 */
export function datesSaid(db: DatabaseSync, ctx: QuestionContext, line: { scope: string; fact: number | null; ids: readonly number[]; from: readonly string[]; to: readonly string[]; givers: ReadonlyArray<PaperDates & { dropId?: number }> }): DatesSaid {
  const given: Record<End, string[]> = { from: [...line.from], to: [...line.to] }, asks = { from: datesDisagree(given.from), to: datesDisagree(given.to) };
  const years = (): DatesSaid["years"] => ({ from: sorted(given.from.map(year)), to: sorted(given.to.map(year)) });
  const print = (): string => datesPrint(line.scope, years().from, years().to);
  const index = indexOf(ctx.answers), same = asks.from || asks.to ? ctx.answers.get(print()) : undefined, direct = same?.state === "answered" ? index.of.get(same) : undefined;
  const said = saidOn(ctx, "dates", line.fact === null ? [] : [line.fact], line.ids).filter((one) => line.fact !== null || one.row.about === null);
  if (direct && !said.includes(direct)) said.push(direct);
  const words: DatesSaid["words"] = {};
  if (!said.length) return { asks, question: print(), years: years(), words };
  const known = new Map<Kept, Record<End, Set<string>>>();
  const knownTo = (one: Kept): Record<End, Set<string>> => {
    let years = known.get(one);
    if (!years) {
      const { seen, prevFrom, prevTo } = one.undo ?? {}, before = { from: prevFrom, to: prevTo };
      // What others on file gave beside it counts as seen, also when the question goes by another number since (question-sides.ts).
      // What the fact itself said then is `before`; an answer that changed nothing on it, or that lost that with a paper, has none.
      const onFile = line.givers.filter((giver, i) => (giver.dropId !== undefined ? seen?.n.includes(giver.dropId) : i === 0 && line.fact !== null && prevFrom === undefined && seen?.n.includes(line.fact)));
      const sources = [...liveSuggestionsOf(db, [...new Set([...one.ids, ...(seen?.s ?? [])])], ctx).flatMap(({ sources }) => sources), ...onFile];
      known.set(one, (years = { from: new Set(), to: new Set() }));
      for (const end of ENDS) for (const date of [...sources.map((source) => source[end]), before[end]]) if (date) years[end].add(year(date));
    }
    return years;
  };
  const asked = { ...asks };
  for (const end of ENDS) {
    const about = said.filter((one) => (one === direct ? asked[end] : endsAnswered(one.row.answer!, one.undo)?.includes(end) ?? line.fact === null));
    const isMine = (one: Kept): boolean => one === direct || (line.fact === null ? one.row.about === null : index.ofFact.get(line.fact)?.includes(one) === true);
    // What they said of this very thing goes before what they said of a line while it waited.
    const one = about.find(isMine) ?? about[0];
    if (!one) continue;
    const answer = one.row.answer!, typed = isOwnDates(answer), unknown = answer === "unknown", picked = isDateChoice(answer);
    const dates = typed ? ownDatesIn(answer) : picked ? (line.fact !== null && datesChosen(answer, line.givers.slice(0, 1))) || datesChosen(answer, line.givers) : null;
    const at = dates?.[end] ?? null, mine = isMine(one);
    const years = knownTo(one)[end], news = given[end].some((date) => !years.has(year(date)) && (at === null || year(date) !== year(at)));
    const legacy = !typed && !unknown && !picked;
    const holds = mine && (one === direct || (!news && !legacy && endsAnswered(answer, one.undo) !== null)) && (!picked || dates !== null);
    words[end] = { question: one.row.question, answer, holds, typed, at, ...(typed && at === null ? { present: true as const } : {}), ...(unknown ? { unknown: true as const } : {}), ...(legacy ? { legacy: true as const } : {}) };
    if (holds) asks[end] = false;
    else if (typed) {
      const other = given[end].length > 0;
      given[end].push(at ?? "pres");
      asks[end] = at === null ? other : datesDisagree(given[end]);
    }
  }
  return { asks, question: print(), years: years(), words };
}

/** An answer on "one job or two?" or "which version?" that still holds: no title and no year is new to it. */
export function stillSaid(db: DatabaseSync, ctx: QuestionContext, kind: "one_or_two" | "version", line: { print: string; facts: readonly number[]; ids: readonly number[]; names: Iterable<string>; keyOf: (name: string) => string; from?: readonly string[]; to?: readonly string[] }): QuestionAnswerRow | null {
  const direct = ctx.answers.get(line.print);
  if (direct?.state === "answered") return direct;
  const names = [...line.names];
  for (const { row, ids, undo } of saidOn(ctx, kind, line.facts, line.ids)) {
    const live = liveSuggestionsOf(db, ids, ctx), sources = live.flatMap(({ sources }) => sources), on = line.facts.map((id) => ctx.facts.byId.get(id)?.[0]?.row);
    const named = new Set([...sources.map((one) => line.keyOf(one.name)), ...on.flatMap((fact) => (fact ? [line.keyOf(fact.name)] : []))]);
    const years = (end: End): Set<string> => new Set([...sources.map((one) => one[end]), ...on.map((fact) => (end === "from" ? fact?.valid_from : fact?.valid_to)), end === "from" ? undo?.prevFrom : undo?.prevTo].flatMap((date) => (date ? [year(date)] : [])));
    if (names.every((name) => named.has(name)) && ENDS.every((end) => { const had = years(end); return (line[end] ?? []).every((date) => had.has(year(date))); })) return row;
  }
  return null;
}

/** A version or a firm they picked that nothing free names now: no other name may stand in for it. */
export const pickedOn = (ctx: QuestionContext, kind: "version" | "employer_spelling", ids: readonly number[]): QuestionAnswerRow | null => saidOn(ctx, kind, [], ids)[0]?.row ?? null;

/** The jobs on file that the owner said are one job under several titles, each with every title they saw. */
export function oneJobs(db: DatabaseSync, ctx: QuestionContext): Map<number, readonly string[]> {
  const jobs = new Map<number, readonly string[]>();
  for (const [fact, said] of indexOf(ctx.answers).ofFact) {
    const names = said.filter(({ row }) => row.kind === "one_or_two" && row.answer === "one").flatMap(({ ids }) => liveSuggestionsOf(db, ids, ctx).flatMap(({ sources }) => sources.map((one) => one.name)));
    if (names.length) jobs.set(fact, names);
  }
  return jobs;
}
