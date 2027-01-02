// What is kept with a print ends with what it was made of. The owner's choice about a fact is kept with a print of its words
// (sides.ts), and so are the choices a join or a yes puts back, what they typed and took back, a line they undid and a
// question they answered. Such words are often short, and a short value is soon guessed back from its print. So after a
// forget a print stays only while something that is still here, on file or waiting, makes it. The choice itself stays:
// private stays private, with a print of the words there are now or an empty one, and anything else waits until the
// owner looks again, as after any change of words.
import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { type GonePiece, goneYeses, idsIn, keepGoneYes, piecePrint, piecesIn } from "./gone-pieces.ts";
import { careerNodeKey } from "./graph/index.ts";
import type { Change } from "./record.ts";
import { factPrint, printsOf } from "./sides.ts";
import { undonePrint } from "./suggestion-identity.ts";

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
const hasColumn = (db: DatabaseSync, table: string, column: string): boolean => (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some((one) => one.name === column);
const FACT = /^sosia:fact\/(\d+)$/, PIECE = /^sosia:(evidence|document|suggestion|recording)\/(\d+)$/;

interface Source { source: string; passage: string; change?: Change }
interface Said { id: number; state: string; what: string; from_source: string; passage: string; sources: string | null; undo: string | null }
/** What a suggestion says, by each of its papers. */
const changesIn = (row: Pick<Said, "what" | "sources">): Change[] => [JSON.parse(row.what) as Change, ...(JSON.parse(row.sources ?? "[]") as Source[]).flatMap(({ change }) => change ?? [])];
function* suggestions(db: DatabaseSync): Generator<Said> {
  if (!hasTable(db, "suggestions")) return;
  yield* db.prepare(`SELECT id, state, what, from_source, passage, ${hasColumn(db, "suggestions", "sources") ? "sources" : "NULL AS sources"}, ${hasColumn(db, "suggestions", "undo") ? "undo" : "NULL AS undo"} FROM suggestions`).iterate() as unknown as Iterable<Said>;
}
const employersIn = (change: Change): string[] => [change.kind === "employer" ? change.name : null, "employer" in change ? change.employer : null, change.do === "tie" ? (change.to.kind === "employer" ? change.to.name : change.to.employer) : null].flatMap((name) => name?.trim() || []);
/** The name of a thing the owner typed, as a print: with its employer, since two jobs can have one title. */
export const typedPrint = (change: Change): string => factPrint(change.kind, careerNodeKey(change.kind, change.name), "employer" in change && change.employer ? careerNodeKey("employer", change.employer) : null);

/** The prints that the words of a fact here can make: on file, in what is joined into it, in what a yes puts back, and in what waits for it. `now` is the one to keep with a private mark. */
function wordsHere(db: DatabaseSync): (fact: number) => { has: (print: string) => boolean; now: string } {
  const node = db.prepare("SELECT kind, name, summary FROM career_nodes WHERE id = ?");
  const drops = hasTable(db, "joins") ? db.prepare("SELECT drop_id AS id FROM joins WHERE keep_id = ? AND undone_at IS NULL") : null;
  type Words = { kind: string; name: string; summary: string | null };
  // The suggestions are read once, and only when a print is not that of what is on file.
  let said: { on: Map<number, Words[]>; employers: Set<string> } | undefined;
  const readAll = (): NonNullable<typeof said> => {
    const on = new Map<number, Words[]>(), employers = new Set<string>(), facts = new Map<number, number[]>();
    const tell = (suggestion: number, fact: number): void => { facts.set(suggestion, [...(facts.get(suggestion) ?? []), fact]); };
    for (const yes of goneYeses(db)) if (yes.fact !== undefined) tell(yes.suggestion, yes.fact);
    if (hasTable(db, "auto_accepts")) for (const row of db.prepare("SELECT l.suggestion_id AS id, a.target FROM auto_accepts a JOIN auto_accept_suggestions l ON l.accept_id = a.id WHERE a.target LIKE 'node:%'").all() as Array<{ id: number; target: string }>) tell(Number(row.id), Number(row.target.slice(5)));
    for (const row of suggestions(db)) {
      const changes = changesIn(row), undo = row.undo?.includes('"nodeId"') ? (JSON.parse(row.undo) as { nodeId?: number; node?: Words | null }) : null;
      for (const change of changes) for (const name of employersIn(change)) employers.add(factPrint("employer", name, null));
      for (const fact of new Set([...(facts.get(Number(row.id)) ?? []), ...(undo?.nodeId === undefined ? [] : [undo.nodeId])])) {
        const words = on.get(fact) ?? [];
        on.set(fact, words);
        for (const change of changes) if (change.do !== "tie") words.push({ kind: change.kind, name: change.name, summary: (change as { summary?: string }).summary ?? null });
        if (undo?.node && undo.nodeId === fact) words.push(undo.node);
      }
    }
    return { on, employers };
  };
  return (fact) => {
    const row = node.get(fact) as Words | undefined, now = row && factPrint(row.kind, row.name, row.summary), own = now === undefined ? [] : printsOf(now);
    let more: { prints: Set<string>; first: string } | undefined;
    const others = (): NonNullable<typeof more> => {
      said ??= readAll();
      const words = [...((said.on.get(fact)) ?? [])], seen = new Set([fact]);
      for (const id of seen) {
        const row = node.get(id) as Words | undefined;
        if (row) words.push(row);
        for (const drop of (drops?.all(id) ?? []) as Array<{ id: number }>) seen.add(Number(drop.id));
      }
      const first = words[0], prints = new Set<string>(), summaries = [...new Set([null, ...words.map((one) => one.summary || null)])];
      for (const key of new Set(words.map((one) => JSON.stringify([one.kind, one.name])))) for (const summary of summaries) { const [kind, name] = JSON.parse(key) as [string, string]; for (const print of printsOf(factPrint(kind, name, summary))) prints.add(print); }
      return { prints, first: first ? factPrint(first.kind, first.name, first.summary || null) : "" };
    };
    return {
      has: (print) => own.includes(print) || (more ??= others()).prints.has(print) || (now === undefined && said!.employers.has(print)),
      get now() { return now ?? (more ??= others()).first; },
    };
  };
}

/** What a mark is left with: null while its print may stay. */
const printLeft = (here: { has: (print: string) => boolean; now: string }, value: unknown, print: string): string | null => (print === "" || here.has(print) ? null : value === "private" ? here.now : "");

type Kept = { id?: number; seen?: [string, string, string] | 0; side?: [number, string, string] | 0 };
/** The choices a join or a yes would put back (`HadMarks` in own-marks.ts), and the print of a fact's words while some of them are out (`followChoices` in join-held.ts). */
function settlePutBack(db: DatabaseSync): void {
  const here = wordsHere(db);
  const settle = (one: Kept, id: number): boolean => {
    let changed = false;
    for (const had of [one.seen, one.side]) if (had) { const left = printLeft(here(id), had[0], had[1]); if (left !== null) { had[1] = left; changed = true; } }
    return changed;
  };
  if (hasTable(db, "suggestions") && hasColumn(db, "suggestions", "undo")) for (const row of db.prepare("SELECT id, undo FROM suggestions WHERE instr(undo, '\"carried\"')").all() as Array<{ id: number; undo: string }>) {
    const undo = JSON.parse(row.undo) as { carried?: Kept[] };
    if ((undo.carried ?? []).map((one) => settle(one, one.id!)).some(Boolean)) db.prepare("UPDATE suggestions SET undo = ? WHERE id = ?").run(JSON.stringify(undo), row.id);
  }
  if (hasTable(db, "joins")) for (const row of db.prepare("SELECT id, moved FROM joins WHERE instr(moved, '\"marks\"') OR instr(moved, '\"out\"')").all() as Array<{ id: number; moved: string }>) {
    const moved = JSON.parse(row.moved) as Array<Kept & { t: string; out?: { was: string } }>;
    let changed = false;
    for (const one of moved) {
      if (one.t === "marks") changed = settle(one, one.id!) || changed;
      else if (one.out && !here(one.id!).has(one.out.was)) { delete one.out; changed = true; }
    }
    if (changed) db.prepare("UPDATE joins SET moved = ? WHERE id = ?").run(JSON.stringify(moved), row.id);
  }
}

/** The years and names a question on a card was asked with: of its suggestions, and of the fact it is about with what is joined into it. One about the dates of a fact has no name in it. */
function askedWith(db: DatabaseSync, kind: string, about: string | null, ids: readonly number[]): Set<string> {
  const values = new Set<string>(), say = (kind: string, name: string | null | undefined): void => { if (name) values.add(`${kind}:${careerNodeKey(kind as Change["kind"], name)}`); };
  const year = (end: string, date: unknown): void => { if (typeof date === "string" && date) values.add(`${end}:${date.slice(0, 4)}`); };
  for (const row of db.prepare(`SELECT what, ${hasColumn(db, "suggestions", "sources") ? "sources" : "NULL AS sources"} FROM suggestions WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)) as unknown as Said[]) for (const change of changesIn(row)) {
    say(change.kind, change.name);
    for (const name of employersIn(change)) say("employer", name);
    if (change.do === "tie") say(change.to.kind, change.to.name);
    year("from", (change as { from?: string }).from);
    year("to", (change as { to?: string }).to);
  }
  const fact = /^node:(\d+)$/.exec(about ?? "")?.[1], years = kind === "dates" && fact !== undefined;
  if (fact) for (const row of db.prepare(`SELECT kind, name, valid_from, valid_to FROM career_nodes WHERE id = ?${hasTable(db, "joins") ? " OR id IN (WITH RECURSIVE d(id) AS (SELECT ? UNION SELECT j.drop_id FROM joins j JOIN d ON j.keep_id = d.id WHERE j.undone_at IS NULL) SELECT id FROM d)" : ""}`).all(...(hasTable(db, "joins") ? [Number(fact), Number(fact)] : [Number(fact)])) as Array<{ kind: string; name: string; valid_from: string | null; valid_to: string | null }>) {
    say(row.kind, row.name);
    year("from", row.valid_from);
    year("to", row.valid_to);
  }
  return years ? new Set([...values].filter((value) => /^(?:from|to):/.test(value))) : values;
}

/** What a forget takes, by number, and the suggestions that go on with other papers. */
interface Going { suggestions: readonly number[]; retainedSuggestions: ReadonlyArray<{ id: number }>; trimmed: ReadonlyArray<{ id: number }> }

/** What forgotten papers said, as prints of what the owner could have typed too: names, and words. */
export interface SaidToo { names: Set<string>; words: Set<string> }
export function saidToo(db: DatabaseSync, p: Going, isGone: (source: string) => boolean): SaidToo {
  const touched = JSON.stringify([...p.suggestions, ...p.retainedSuggestions.map((row) => row.id), ...p.trimmed.map((row) => row.id)]), names = new Set<string>(), words = new Set<string>();
  if (hasTable(db, "suggestions")) for (const row of db.prepare(`SELECT what, from_source, passage, ${hasColumn(db, "suggestions", "sources") ? "sources" : "NULL AS sources"} FROM suggestions WHERE id IN (SELECT value FROM json_each(?))`).all(touched) as unknown as Said[]) {
    const all = (JSON.parse(row.sources ?? "[]") as Source[]), what = JSON.parse(row.what) as Change;
    for (const one of all.length ? all : [{ source: row.from_source, passage: row.passage, change: what }]) if (isGone(one.source)) {
      const change = one.change ?? what;
      names.add(typedPrint(change));
      for (const said of [one.passage, change.name, (change as { summary?: string }).summary]) if (said) words.add(piecePrint("sosia:owner", said.trim()));
    }
  }
  return { names, words };
}

/**
 * Around a forget, in the twin, a snapshot and a backup: call it before anything goes, and the answer once all is gone.
 * `isGone`: whether a source is one of those forgotten.
 */
export function watchPrints(db: DatabaseSync, p: Going, isGone: (source: string) => boolean): () => void {
  const said = saidToo(db, p, isGone);
  const questions = hasTable(db, "question_answers") ? (db.prepare("SELECT question, kind, about, suggestion_ids FROM question_answers").all() as Array<{ question: string; kind: string; about: string | null; suggestion_ids: string }>).map((row) => ({ ...row, had: askedWith(db, row.kind, row.about, JSON.parse(row.suggestion_ids) as number[]) })) : [];
  return () => {
    forgetTyped(db, said);
    for (const { question, had } of questions) {
      const row = db.prepare("SELECT kind, about, suggestion_ids, undo FROM question_answers WHERE question = ?").get(question) as { kind: string; about: string | null; suggestion_ids: string; undo: string | null } | undefined;
      if (!row) continue;
      const left = askedWith(db, row.kind, row.about, JSON.parse(row.suggestion_ids) as number[]);
      // Nobody can be asked that question again, so its print need only be one of its own. The answer stays.
      if ([...had].some((value) => !left.has(value))) db.prepare("UPDATE question_answers SET question = ?, undo = json_remove(undo, '$.shownPrint', CASE WHEN json_extract(undo, '$.afterPrint') LIKE 'answer.%' THEN '$.shownPrint' ELSE '$.afterPrint' END) WHERE question = ?").run(randomBytes(16).toString("hex"), question);
    }
    settleUndone(db);
    settlePutBack(db);
  };
}

/** What the owner typed and took back is known by prints of the name and the words. When a forgotten paper said the same and nothing that stays does, they go as well. True when any went. */
export function forgetTyped(db: DatabaseSync, { names, words }: SaidToo): boolean {
  const there = db.prepare("SELECT 1 FROM career_evidence WHERE id = ?"), node = db.prepare("SELECT 1 FROM career_nodes WHERE id = ?");
  const typed = goneYeses(db).filter((yes) => yes.typed !== undefined && names.has(yes.typed) && !(yes.fact !== undefined && node.get(yes.fact)));
  const known = (one: GonePiece): boolean => words.has(one.print) && !there.get(one.id);
  const lines = hasTable(db, "auto_accepts") && hasColumn(db, "auto_accepts", "added") ? (db.prepare("SELECT id, added FROM auto_accepts WHERE instr(added, '{')").all() as Array<{ id: number; added: string }>).filter((line) => piecesIn(line.added).some(known)) : [];
  const yeses = goneYeses(db).filter((yes) => yes.pieces.some(known));
  if (!typed.length && !lines.length && !yeses.length) return false;
  let changed = false;
  const stays = new Set<string>();
  for (const row of suggestions(db)) for (const change of changesIn(row)) for (const print of [typedPrint(change), piecePrint("sosia:owner", change.name.trim()), piecePrint("sosia:owner", ((change as { summary?: string }).summary ?? "").trim())]) stays.add(print);
  const left = (pieces: readonly GonePiece[]): GonePiece[] => pieces.filter((one) => !known(one) || stays.has(one.print)), ended = new Set(typed.filter((yes) => !stays.has(yes.typed!)).map((yes) => yes.suggestion));
  for (const yes of new Map([...typed, ...yeses].map((one) => [one.suggestion, one])).values()) {
    const pieces = left(yes.pieces);
    if (!ended.has(yes.suggestion) && pieces.length === yes.pieces.length) continue;
    keepGoneYes(db, ended.has(yes.suggestion) ? { suggestion: yes.suggestion, pieces: [] } : { ...yes, pieces });
    changed = true;
  }
  for (const line of lines) {
    const had = piecesIn(line.added), pieces = left(had);
    if (pieces.length === had.length) continue;
    db.prepare("UPDATE auto_accepts SET added = ? WHERE id = ?").run(JSON.stringify([...idsIn(line.added), ...pieces]), line.id);
    changed = true;
  }
  return changed;
}

/** A line the owner undid goes on to what says the same (forget-twin.ts). Its print, when nothing here makes it, becomes one of nothing: that still tells that it came from another one. */
function settleUndone(db: DatabaseSync): void {
  if (!hasTable(db, "undone")) return;
  const rows = db.prepare("SELECT u.suggestion_id AS id, u.print, s.what FROM undone u JOIN suggestions s ON s.id = u.suggestion_id").all() as Array<{ id: number; print: string; what: string }>;
  const odd = rows.filter((row) => row.print !== undonePrint(JSON.parse(row.what) as Change) && !row.print.startsWith(OF_NOTHING) && /^[0-9a-f]{64}$/.test(row.print));
  if (!odd.length) return;
  const made = new Set<string>();
  for (const row of suggestions(db)) for (const change of changesIn(row)) made.add(undonePrint(change));
  // All that one line went on to are cleared together, so they keep one print.
  for (const print of new Set(odd.map((row) => row.print))) if (!made.has(print)) db.prepare("UPDATE undone SET print = ? WHERE print = ?").run(OF_NOTHING + randomBytes(28).toString("hex"), print);
}
/** So that the next forget leaves it. */
const OF_NOTHING = "00000000";

const MARKS = [["piece_seen", "seen"], ["piece_sides", "side_id"], ["crossings", "side_id"], ["client_names", "NULL"]] as const;
/**
 * After a forget, in choices.db and its copy in each backup: every mark keeps its print only while the twin beside it makes
 * it. True when anything changed. `gone`, in a backup: the links of what went or lost words, for the list of what a public copy
 * held: that copy is still to be replaced, which an empty print says as well. The live list is seen to in public-copy.ts.
 */
export function settleMarks(db: DatabaseSync, choices: DatabaseSync, gone: ReadonlySet<string> = new Set()): boolean {
  const here = wordsHere(db), words: Record<string, string> = { evidence: "SELECT source AS a, passage AS b FROM career_evidence", document: "SELECT name AS a, text AS b FROM documents", suggestion: "SELECT what AS a, passage AS b FROM suggestions", recording: "SELECT title AS a, body AS b FROM episodes" };
  let waits: Map<number, GonePiece> | undefined, changed = false;
  const piecesOut = (): Map<number, GonePiece> => new Map([...goneYeses(db).flatMap((yes) => yes.pieces), ...(hasTable(db, "auto_accepts") ? (db.prepare("SELECT added FROM auto_accepts WHERE instr(added, '{')").all() as Array<{ added: string }>).flatMap((line) => piecesIn(line.added)) : [])].map((one) => [one.id, one]));
  const left = (link: string, value: unknown, print: string): string | null => {
    const fact = FACT.exec(link)?.[1], [, kind, id] = PIECE.exec(link) ?? [];
    if (fact) return printLeft(here(Number(fact)), value, print);
    // As infoOf (sides.ts) makes it, which needs more tables than an old backup has.
    const row = kind && words[kind] ? (db.prepare(`${words[kind]} WHERE id = ?`).get(Number(id)) as { a: string; b: string } | undefined) : undefined;
    // A piece that is out has the words of a paper that is still here, or of the owner.
    if (!row) return kind === "evidence" && (waits ??= piecesOut()).get(Number(id))?.paper ? null : "";
    const now = piecePrint(row.a, row.b);
    return printLeft({ has: (one) => printsOf(now).includes(one), now }, value, print);
  };
  for (const [table, value] of MARKS) {
    if (!hasTable(choices, table)) continue;
    const keep = choices.prepare(`UPDATE ${table} SET print = ? WHERE rowid = ?`);
    for (const row of choices.prepare(`SELECT rowid AS id, link, ${value} AS value, print FROM ${table} WHERE print <> ''`).all() as Array<{ id: number; link: string; value: unknown; print: string }>) {
      const print = left(row.link, row.value, row.print);
      if (print === null || print === row.print) continue;
      keep.run(print, row.id);
      changed = true;
    }
  }
  if (gone.size && hasTable(choices, "public_copies")) for (const row of choices.prepare("SELECT rowid AS id, pieces, skills FROM public_copies").all() as Array<{ id: number; pieces: string; skills: string }>) {
    let some = false;
    const without = (raw: string): string => JSON.stringify((JSON.parse(raw) as Array<[string, string]>).map(([link, print]) => { if (!gone.has(link) || !print) return [link, print]; some = true; return [link, ""]; }));
    const pieces = without(row.pieces), skills = without(row.skills);
    if (!some) continue;
    choices.prepare("UPDATE public_copies SET print = '', pieces = ?, skills = ? WHERE rowid = ?").run(pieces, skills, row.id);
    changed = true;
  }
  return changed;
}
