// The sides of a question the owner answered on a job card: the years and the names its print holds (question-prints.ts).
// Each answer keeps which papers gave each side, by number and never the value, so that a forget can tell whether a side
// went with its last paper. Only then does the question end: its print can be guessed back, so the answer goes on under a
// number of its own. Otherwise the same question would be asked again with nothing changed in it.
// An answer from before that was kept is looked at by its print: what it is made of is found among what the forgotten
// paper said and what is still here.
import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { certificateNameKey } from "./certificates.ts";
import type { End } from "./answers-taken.ts";
import { dateChoice, isDateChoice, ownDatesIn, type PaperDates, sourcesChosen, yearsAsked } from "./date-choice.ts";
import { paperIn } from "./gone-pieces.ts";
import { datesOf } from "./graph/dates.ts";
import { careerNodeKey, type CareerNodeKind } from "./graph/index.ts";
import { valuePrint } from "./join-fill.ts";
import { changesIn, employersIn, factsOfSuggestions, hasTable, suggestions } from "./kept-prints.ts";
import { datesPrint, employerSpellingPrint, oneOrTwoPrint, sourceNoPrint, versionPrint } from "./question-prints.ts";
import type { Change } from "./record.ts";
import { normalizedDates, splitGluedRole } from "./suggestion-identity.ts";

const key = (kind: string, name: string): string => (kind === "certification" ? certificateNameKey(name) : careerNodeKey(kind as CareerNodeKind, name));
/** One name in a question. Years are `from:1992` and `to:1994`. */
export const nameValue = (kind: string, nameKey: string): string => `${kind}:${nameKey}`;

function nameValues(kind: string, name: string): string[] {
  const glued = kind === "role" ? splitGluedRole(name) : null;
  return [nameValue(kind, key(kind, name)), ...(glued ? [nameValue("role", key("role", glued.title)), nameValue("employer", key("employer", glued.employer))] : [])];
}
const yearValues = (from: unknown, to: unknown): string[] => ([["from", from], ["to", to]] as const).flatMap(([end, date]) => (typeof date === "string" && date ? [`${end}:${date.slice(0, 4)}`] : []));
/** Everything one paper says that a question can hold. */
function valuesIn(change: Change): string[] {
  const { from, to, issuer } = change as { from?: unknown; to?: unknown; issuer?: string };
  return [...nameValues(change.kind, change.name), ...employersIn(change).map((name) => nameValue("employer", key("employer", name))), ...(change.do === "tie" ? nameValues(change.to.kind, change.to.name) : []), ...(issuer ? [`issuer:${certificateNameKey(issuer)}`] : []), ...yearValues(from, to)];
}

interface Said { source: string; kind: string; values: string[] }
/** What the suggestions say, by suggestion and by the fact they are on. Read once, when it is first asked for. */
interface Index { by: Map<number, Said[]>; on: Map<number, number[]> }
function indexOf(db: DatabaseSync): Index {
  const by = new Map<number, Said[]>(), on = new Map<number, number[]>(), facts = factsOfSuggestions(db);
  for (const row of suggestions(db)) {
    const id = Number(row.id), sources = JSON.parse(row.sources ?? "[]") as Array<{ source: string; change?: Change }>, what = JSON.parse(row.what) as Change;
    by.set(id, (sources.length ? sources : [{ source: row.from_source, change: what }]).map((one) => ({ source: one.source, kind: what.kind, values: valuesIn(one.change ?? what) })));
    const undo = row.undo?.includes('"nodeId"') ? (JSON.parse(row.undo) as { nodeId?: number }).nodeId : undefined;
    for (const fact of new Set([...(facts.get(id) ?? []), ...(undo === undefined ? [] : [undo])])) on.set(fact, [...(on.get(fact) ?? []), id]);
  }
  return { by, on };
}
/** Every pair of dates that stands here for these: on file, in what the suggestions say, and in what a yes on them puts back. */
function datesHere(db: DatabaseSync, onFile: OnFile, facts: readonly number[], ids: ReadonlySet<number>): PaperDates[] {
  const text = (one: unknown): string | null => (typeof one === "string" && one ? one : null), pair = (from: unknown, to: unknown): PaperDates => ({ from: text(from), to: text(to) });
  const filed = facts.flatMap((fact): PaperDates[] => { const row = onFile.get(fact) as FiledRow | undefined; return row ? [datesOf({ ...row, attributes: JSON.parse(row.attributes) as Record<string, unknown> })].map(({ from, to }) => pair(from, to)) : []; });
  const said = [...suggestions(db)].filter((row) => ids.has(Number(row.id))).flatMap((row) => {
    const node = row.undo?.includes('"node"') ? (JSON.parse(row.undo) as { node?: Omit<FiledRow, "validFrom" | "validTo"> & { valid_from: string | null; valid_to: string | null } | null }).node : null;
    const before = node ? datesOf({ kind: node.kind, validFrom: node.valid_from, validTo: node.valid_to, attributes: JSON.parse(node.attributes) as Record<string, unknown> }) : null;
    return [...changesIn(row).map((change) => normalizedDates(change)).map((change) => pair((change as { from?: unknown }).from, (change as { to?: unknown }).to)), ...(before ? [pair(before.from, before.to)] : [])];
  });
  return [...filed, ...said];
}

/** The fact a question is about, and what is joined into it. */
function factsIn(db: DatabaseSync): (about: string | null) => number[] {
  const drops = hasTable(db, "joins") ? db.prepare("SELECT drop_id AS id FROM joins WHERE keep_id = ? AND undone_at IS NULL") : null;
  return (about) => {
    const fact = /^node:(\d+)$/.exec(about ?? "")?.[1], all = new Set(fact ? [Number(fact)] : []);
    for (const one of all) for (const drop of (drops?.all(one) ?? []) as Array<{ id: number }>) all.add(Number(drop.id));
    return [...all];
  };
}
type OnFile = ReturnType<DatabaseSync["prepare"]>;
interface FiledRow { kind: CareerNodeKind; name: string; validFrom: string | null; validTo: string | null; attributes: string }
const ON_FILE = "SELECT kind, name, valid_from AS validFrom, valid_to AS validTo, attributes FROM career_nodes WHERE id = ?";
function valuesOnFile(onFile: OnFile, fact: number): string[] {
  const row = onFile.get(fact) as FiledRow | undefined;
  if (!row) return [];
  const attributes = JSON.parse(row.attributes) as Record<string, unknown>, { from, to } = datesOf({ ...row, attributes });
  return [...nameValues(row.kind, row.name), ...yearValues(from, to), ...[attributes.issuer].flatMap((one) => (typeof one === "string" ? [`issuer:${certificateNameKey(one)}`] : []))];
}
const saidAbout = (index: Index, facts: readonly number[], ids: readonly number[]): Said[] => [...new Set([...ids, ...facts.flatMap((fact) => index.on.get(fact) ?? [])])].flatMap((id) => index.by.get(id) ?? []);

/** The years the owner typed on a card about these (rt-83): their own word, which no forget of a paper takes. `pres`: it goes on. */
function yearsTyped(db: DatabaseSync, facts: readonly number[], ids: readonly number[]): string[] {
  const rows = db.prepare("SELECT about, suggestion_ids, answer, undo FROM question_answers WHERE state = 'answered' AND answer GLOB 'own:*'").all() as unknown as Array<Omit<Answer, "question" | "kind"> & { answer: string }>;
  return rows.filter((row) => (JSON.parse(row.suggestion_ids) as number[]).some((id) => ids.includes(id)) || facts.some((fact) => row.about === `node:${fact}` || parsed(row.undo).taken?.includes(fact))).flatMap(({ answer }) => {
    const dates = ownDatesIn(answer)!;
    return [...yearValues(dates.from, dates.to), ...(answer.endsWith("|present") ? ["to:pres"] : [])];
  });
}

/** Who gave a side: papers by number, and 0 for what no forget of a paper takes, as the owner's own words. */
export type Sides = Array<Array<string | 0>>;
/** Undefined when a source has no number, or a side is in no suggestion, as a date that a join filled in or a year the owner typed: then the print itself is looked at later. */
export function sidesOf(db: DatabaseSync, values: readonly string[], about: string | null, ids: readonly number[]): Sides | undefined {
  const said = saidAbout(indexOf(db), factsIn(db)(about), ids);
  const sides: Sides = [];
  for (const value of new Set(values)) {
    const side = new Set(said.filter((one) => one.values.includes(value)).map((one) => one.source).map((source) => paperIn(source) ?? (source.startsWith("sosia:") ? 0 : null)));
    if (!side.size || side.has(null)) return undefined;
    sides.push([...side] as Array<string | 0>);
  }
  return sides;
}

/** The years and names that a question of this kind has in its print. "Are these one?" has numbers of facts only. */
const HOLDS: Readonly<Record<string, RegExp>> = { dates: /./, one_or_two: /^(?:from|to|role|employer):/, employer_spelling: /^employer:/, version: /^(?:certification|issuer):/, which_stay: /^(?!from:|to:|issuer:)/, source_no: /^(?!from:|to:)/ };
function canHold(kind: string, about: string | null): RegExp {
  if (!about?.startsWith("node:")) return HOLDS[kind] ?? /./;
  // About a fact on file: by its number.
  return kind === "dates" ? /^(?:from|to):/ : kind === "version" ? /^certification:/ : kind === "source_no" ? /^$/ : (HOLDS[kind] ?? /./);
}
const MOST = 50_000;
const subsets = <T>(values: readonly T[], least = 0): T[][] => (values.length > 14 ? [] : Array.from({ length: 2 ** values.length }, (_, bits) => values.filter((__, i) => bits & (1 << i))).filter((one) => one.length >= least));
/** Of which of these values the print is made; null when of none, or when that cannot be told. */
function madeOf(print: string, kind: string, about: string | null, values: ReadonlySet<string>, ids: readonly number[]): string[] | null {
  const of = (type: string): string[] => [...values].filter((value) => value.startsWith(`${type}:`)).map((value) => value.slice(type.length + 1));
  const back = (type: string, names: readonly string[]): string[] => names.map((name) => `${type}:${name}`);
  const fact = about?.startsWith("node:") ? about : null, kinds = [...new Set([...values].map((value) => value.slice(0, value.indexOf(":"))))].filter((type) => type !== "from" && type !== "to" && type !== "issuer");
  /** Without a fact, a question is about the names of a kind at an employer. */
  const scopes = (): Array<[string, string[]]> => (fact ? [[fact, []]] : kinds.flatMap((type) => subsets(of(type), 1).flatMap((names) => ["", ...of("employer")].map((employer): [string, string[]] => [JSON.stringify([type, employer, [...names].sort()]), [...back(type, names), ...(employer ? back("employer", [employer]) : [])]]))));
  const froms = subsets(of("from")), tos = subsets(of("to"));
  if (kind === "employer_spelling") return subsets(of("employer"), 2).filter((names) => employerSpellingPrint(names) === print).map((names) => back("employer", names))[0] ?? null;
  if (kind === "version") {
    for (const [scope, had] of fact ? [[fact, []] as [string, string[]]] : ["", ...of("issuer")].map((issuer): [string, string[]] => [JSON.stringify(["certification", issuer]), issuer ? back("issuer", [issuer]) : []])) for (const names of subsets(of("certification"), 2)) if (versionPrint(scope, names) === print) return [...had, ...back("certification", names)];
    return null;
  }
  if (kind === "source_no") {
    const denials = subsets(ids.map((id) => `s${id}`));
    if (!fact && scopes().length * denials.length <= MOST) for (const [scope, had] of scopes()) for (const one of denials) if (sourceNoPrint(scope, one) === print) return had;
    return null;
  }
  if (kind !== "dates" && kind !== "one_or_two") return null;
  const heads: Array<[(from: string[], to: string[]) => string, string[]]> = kind === "dates" ? scopes().map(([scope, had]) => [(from, to) => datesPrint(scope, from, to), had]) : subsets(of("role"), 2).flatMap((titles) => ["", ...of("employer")].map((employer): [(from: string[], to: string[]) => string, string[]] => [(from, to) => oneOrTwoPrint(employer, titles, from, to), [...back("role", titles), ...(employer ? back("employer", [employer]) : [])]]));
  if (heads.length * froms.length * tos.length > MOST) return null;
  for (const [make, had] of heads) for (const from of froms) for (const to of tos) if (make(from, to) === print) return [...had, ...back("from", from), ...back("to", to)];
  return null;
}

interface Answer { question: string; kind: string; about: string | null; suggestion_ids: string; undo: string | null }
const parsed = (undo: string | null): { sides?: Sides; pair?: unknown; was?: string; afterPrint?: string; shownPrint?: string; also?: string; taken?: number[]; picked?: { from?: string; to?: string } } => JSON.parse(undo ?? "{}") as object;
/** The fact a question was asked about. A pass puts an answer on the fact it makes of a line (answers-taken.ts): that one was asked about by its names. */
const askedAbout = ({ about }: Pick<Answer, "about">, undo: { taken?: number[] }): string | null => (undo.taken?.some((fact) => about === `node:${fact}`) ? null : about);
/** What an answer is taken back by, when it starts with this: a number of its own and no print. */
export const ANSWER = "answer.";

/** Around a forget, in every twin: call it before anything goes, and the answer once all is gone. `gone`: what the forgotten papers said. */
export function watchSides(db: DatabaseSync, isGone: (source: string) => boolean, gone: readonly Change[]): () => void {
  if (!hasTable(db, "question_answers")) return () => undefined;
  const factsAbout = factsIn(db), onFile = db.prepare(ON_FILE);
  const all = (db.prepare("SELECT question, kind, about, answer, suggestion_ids, undo FROM question_answers").all() as unknown as Array<Answer & { answer: string | null }>).filter((row) => !parsed(row.undo).pair).map((row) => ({ ...row, had: parsed(row.undo).sides ? [] : factsAbout(row.about).flatMap((fact) => valuesOnFile(onFile, fact)) }));
  const said = new Map<string, Set<string>>();
  for (const change of gone) said.set(change.kind, new Set([...(said.get(change.kind) ?? []), ...valuesIn(change)]));
  const kindOf = db.prepare("SELECT kind FROM career_nodes WHERE id = ?"), before = all.some((row) => !parsed(row.undo).sides) ? indexOf(db) : null;
  const kindsOf = (row: Answer): string[] => [...new Set([...factsAbout(row.about).flatMap((fact) => (kindOf.get(fact) as { kind: string } | undefined)?.kind ?? []), ...(JSON.parse(row.suggestion_ids) as number[]).flatMap((id) => before?.by.get(id)?.[0]?.kind ?? [])])];
  /** Whether a forgotten paper speaks of the very thing, or of an employer, that the question was about. */
  const near = (row: Answer & { had: string[] }): boolean => {
    const names = new Set([...row.had, ...(before ? saidAbout(before, factsAbout(row.about), JSON.parse(row.suggestion_ids) as number[]).flatMap((one) => one.values) : [])]);
    return gone.some((change) => (row.kind === "employer_spelling" ? employersIn(change).flatMap((name) => nameValues("employer", name)) : nameValues(change.kind, change.name)).some((value) => names.has(value)));
  };
  const rows = all.map((row) => { const own = parsed(row.undo).sides ? [] : kindsOf(row); return { ...row, near: own.length > 0 && near(row), said: new Set([...row.had, ...(own.length ? own : [...said.keys()]).flatMap((kind) => [...(said.get(kind) ?? [])])]) }; });
  const dated = gone.some((change) => { const { from, to } = change as { from?: string; to?: string }; return Boolean(from || to); });
  return () => {
    const read = db.prepare("SELECT about, suggestion_ids, undo FROM question_answers WHERE question = ?");
    let after: Index | undefined;
    for (const row of rows) {
      const now = read.get(row.question) as Pick<Answer, "about" | "suggestion_ids" | "undo"> | undefined;
      if (!now) continue;
      const had = parsed(row.undo), ids = JSON.parse(now.suggestion_ids) as number[], about = askedAbout(row, had), holds = canHold(row.kind, about);
      let values: Set<string> | undefined;
      const here = (): Set<string> => { if (values) return values; after ??= indexOf(db); const facts = factsAbout(now.about); return values = new Set([...facts.flatMap((fact) => valuesOnFile(onFile, fact)), ...saidAbout(after, facts, ids).flatMap((one) => one.values), ...(row.kind === "dates" ? yearsTyped(db, facts, [...ids, ...facts.flatMap((fact) => after!.on.get(fact) ?? [])]) : [])].filter((value) => holds.test(value))); };
      const madeHere = (): boolean => madeOf(row.question, row.kind, about, here(), ids) !== null;
      let ends: boolean, sides = had.sides;
      if (sides) {
        // One that is empty went before, and its print with it.
        const left = sides.map((side) => side.filter((one) => one === 0 || !isGone(`sosia:${one}`)));
        const went = left.some((side, i) => !side.length && sides![i]!.length > 0);
        ends = went && !madeHere();
        // Something newer gives that side now, and by whom is not known: from then on its print is looked at.
        sides = went && !ends ? undefined : left;
      } else {
        const lost = [...row.said].filter((value) => holds.test(value) && !here().has(value));
        const made = lost.length && !madeHere() ? madeOf(row.question, row.kind, about, new Set([...here(), ...lost]), ids) : [];
        // Of what it is made cannot be told: then a paper that spoke of the same may be in it.
        ends = made === null ? row.near : made.some((value) => lost.includes(value));
      }
      const undo = parsed(now.undo), was = [had.afterPrint, had.was].find((one) => one?.startsWith(ANSWER));
      if (sides) undo.sides = sides;
      else delete undo.sides;
      // A window that is still open asks by this, and is told that part of the answer is gone.
      if (!now.undo?.includes('"afterPrint"') && was) undo.was = was;
      if (dated && row.kind === "dates" && row.answer && isDateChoice(row.answer)) {
        // A year they picked is known by prints of it, in the answer as well. With the last one that gives it the answer goes:
        // nothing gives it, so it is none (card-questions.ts). `said` cannot tell, since the fact can have another date by now.
        after ??= indexOf(db);
        const facts = factsAbout(now.about), dates = datesHere(db, onFile, facts, new Set([...ids, ...facts.flatMap((fact) => after!.on.get(fact) ?? [])]));
        const ends = undo as { asked?: End[]; ends?: End[]; covers?: End[] }, chosen = sourcesChosen(row.answer, dates).length > 0;
        const yearOf = (end: End): string | undefined => dates.flatMap((one) => one[end] ?? []).find((date) => [4, 7, 10].some((length) => valuePrint(date.slice(0, length)) === undo.picked?.[end]))?.slice(0, 4);
        const years = { from: yearOf("from"), to: yearOf("to") }, prints = Object.keys(undo.picked ?? {}) as End[], left = prints.filter((end) => years[end]);
        for (const end of prints) if (!years[end]) delete undo.picked![end];
        if (!chosen && !left.length) { db.prepare("DELETE FROM question_answers WHERE question = ?").run(row.question); continue; }
        // The choice is a print of both years together. With one of them gone it is the other alone that they picked.
        if (!chosen && left.length === 1) {
          for (const key of ["asked", "ends", "covers"] as const) if (ends[key]) ends[key] = ends[key].filter((end) => end === left[0]);
          const only = { from: left[0] === "from", to: left[0] === "to" };
          db.prepare("UPDATE question_answers SET answer = ? WHERE question = ?").run(dateChoice(only, yearsAsked({ from: years.from ?? null, to: years.to ?? null }, only)!), row.question);
        }
      }
      // The question as it reads with the year they typed on the fact: a second print, and nobody kept who gave its sides.
      if (undo.also && madeOf(undo.also, row.kind, row.about, here(), ids) === null) delete undo.also;
      if (ends) { delete undo.shownPrint; if (!undo.afterPrint?.startsWith(ANSWER)) delete undo.afterPrint; }
      const next = Object.keys(undo).length ? JSON.stringify(undo) : null;
      if (ends) db.prepare("UPDATE question_answers SET question = ?, undo = ? WHERE question = ?").run(randomBytes(16).toString("hex"), next, row.question);
      else if (next !== now.undo) db.prepare("UPDATE question_answers SET undo = ? WHERE question = ?").run(next, row.question);
    }
  };
}
