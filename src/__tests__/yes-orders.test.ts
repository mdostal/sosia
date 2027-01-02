// Every order, up to four long, of what can happen to one thing the owner says yes to: yes to one paper and to another,
// yes typed by themselves, each taken back, an automatic pass and its undo, judging it right or wrong and that taken back,
// a hold, a let go, a join and its undo, an answer on its job card, a year they type or pick there and that taken back, a
// forget, and yes again. After each step: it is true only
// while a yes stands, what the owner made private is private whenever it is on file and in every way somebody else can look,
// an answered question is asked again only when one of its own sides was forgotten, a forgotten paper is in no file, no more than a print of what it
// said (made beforehand from all the made-up values), and what they typed is there.
// Every person, firm, product and paper here is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { rateAuto, runAuto, setAuto, takeBackRating, undoAuto } from "../auto-accept.ts";
import { addSide, openChoices, pieceSide } from "../choices.ts";
import { makeOwnTwin } from "../first-run.ts";
import { careerCards } from "../career-cards.ts";
import { answerQuestion, CardQuestionError, conflictsOf, takeBackAnswer } from "../card-questions.ts";
import { askForOthers, chooseSeen, chooseSourceSeen, othersView, seenOf } from "../for-others.ts";
import { planCopy } from "../public-copy.ts";
import { forget, ForgottenError } from "../forget.ts";
import { piecePrint } from "../gone-pieces.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { JoinError, joinFacts, undoJoin } from "../join.ts";
import { listFacts } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, addOwnFact, DecisionError, suggest, takeBack, type Change } from "../record.ts";
import { chooseSide } from "../sides.ts";
import { stopAt } from "./stop-at.ts";
import { datesPrint } from "../question-prints.ts";
import { printsOfName, printsOfValues } from "./value-prints.ts";

type Kind = "job" | "skill" | "certificate" | "tie" | "project";
type Fact = Extract<Change, { do: "fact" }>;
type Step = "sheet2" | "yes1" | "yes2" | "typed" | "auto" | "undo" | "right" | "wrong" | "unrate" | "hold1" | "free1" | "join" | "part" | "ask" | "year" | "pick" | "unask" | "forget1" | "forget2" | `back ${number}`;
/** A yes that was said: the papers it rests on, or the owner's own typing. */
interface Yes { n: number; id: number; papers: number[]; typed: boolean }
interface Paper { n: number; doc: number; words: string; state: "free" | "held" | "forgotten" }
interface Course {
  n: number;
  papers: Paper[];
  yeses: Yes[];
  pass: { id: number; line: number | null; papers: number[] } | null;
  rated: { rating: "right" | "wrong"; papers: number[] } | null;
  join: number | null;
  /** The owner made it private. Nobody takes that away here, so it holds from then on, whatever goes. */
  marked?: true;
  /** Its link after the step before, and the papers forgotten by then: what somebody else sees is looked at anew when either changed. */
  was?: string;
  /** The questions they answered: its print, and for each choice the papers that gave it, or 0. */
  asked: Array<{ print: string; sides: number[][] }>;
  /** The same, for taking the last one back. `year`: they typed it; `on`: the thing on file it was about; `gone`: that left the file since, and a thing that gets its number later is another one. */
  said: Array<{ n: number; back: string; question: string; year: boolean; on: string | null; gone?: true }>;
  /** By paper: on what its pieces were made private. */
  pieces: Record<number, string[]>;
  /** They typed it, and that yes, or the thing, stood while a paper was forgotten, or came after: then its name is their word, and no longer only the paper's. */
  own?: true;
  typed?: true;
}

const START = Date.parse("2026-07-01T10:00:00.000Z"), OPEN = { open: true } as const;
const THINGS: Record<Kind, Change> = {
  job: { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns", from: "2018" },
  skill: { do: "fact", kind: "skill", name: "Raku firing" },
  certificate: { do: "fact", kind: "certification", name: "Harbour Watch", issuer: "Tidewell Institute" },
  project: { do: "fact", kind: "project", name: "Long Shelf" },
  tie: { do: "tie", kind: "skill", name: "Slip casting", to: { kind: "project", name: "Long Shelf" } } as Change,
};
const OTHERS: Partial<Record<Kind, Fact>> = {
  job: { do: "fact", kind: "role", name: "Glaze Lead", employer: "Quill Kilns" },
  skill: { do: "fact", kind: "skill", name: "Raku kiln work" },
  project: { do: "fact", kind: "project", name: "Longer Shelf", from: "2021-06" },
};
const LINES: Record<Kind, string> = { job: "Glaze Maker at Quill Kilns since 2018", skill: "Raku firing", certificate: "Harbour Watch, Tidewell Institute", tie: "Slip casting for Long Shelf", project: "Long Shelf" };
/** What only one paper says of the project: short, so soon guessed back from a print. */
const ONLY: Record<number, Partial<Fact>> = { 1: { summary: "code 4471", from: "2018-03" }, 2: { from: "2019-04" }, 3: { summary: "code 5582", to: "2020-07" } };
const PRINTS: Record<number, string[]> = Object.fromEntries(Object.entries(ONLY).map(([n, { summary, from, to }]) => [n, printsOfValues({
  kinds: ["project"], names: ["Long Shelf", "Longer Shelf"], summaries: summary ? [summary] : [], dates: [from, to].flatMap((date) => date ?? []),
  others: Object.entries(ONLY).flatMap(([other, one]) => (other === n ? [] : [one.from, one.to].flatMap((date) => date ?? []))).concat("2021-06"), facts: [1, 2, 3, 4, 5, 6],
})]));
/** What the owner types on a card. No paper says it. */
const YEAR = { from: "1995", to: "1996" };
const subsets = (values: readonly string[]): string[][] => Array.from({ length: 2 ** values.length }, (_, bits) => values.filter((__, i) => bits & (1 << i)));
/** Every print of a question about the dates of a thing on file, also with years they typed, and the papers that alone give a year in it. */
const QUESTIONS = new Map(subsets(["2018", "2019", "2021", YEAR.from]).flatMap((from) => subsets(["2020", YEAR.to, "pres"]).flatMap((to) => [1, 2, 3, 4, 5, 6].map((id) => [datesPrint(`node:${id}`, from, to), [...(from.includes("2018") ? [1] : []), ...(from.includes("2019") ? [2] : []), ...(to.includes("2020") ? [3] : [])]] as const))));
/** Only what the owner typed has this number. */
const TYPED = "TY-771";

const read = <T>(home: string, fn: (db: DatabaseSync) => T): T => {
  const db = openTwin(home);
  try { return fn(db); } finally { db.close(); }
};
type Row = Record<string, string | number | null>;
const rows = (db: DatabaseSync, sql: string, ...args: Array<string | number>): Row[] => db.prepare(sql).all(...args) as Row[];

/** The thing itself, as it is on file; its evidence hangs on `target`. */
function onFile(db: DatabaseSync, kind: Kind): { target: string; link: string | null; confirmed: boolean; attributes: string } | null {
  if (kind === "tie") {
    const [edge] = rows(db, "SELECT e.id, e.confirmation_state AS state FROM career_edges e JOIN career_nodes a ON a.id = e.from_id JOIN career_nodes b ON b.id = e.to_id WHERE e.invalidated_at IS NULL AND 'Slip casting' IN (a.name, b.name) AND 'Long Shelf' IN (a.name, b.name)");
    return edge ? { target: `edge:${edge.id}`, link: null, confirmed: edge.state === "owner_confirmed", attributes: "{}" } : null;
  }
  const found = rows(db, "SELECT id, confirmation_state AS state, attributes FROM career_nodes WHERE name = ? AND invalidated_at IS NULL", (THINGS[kind] as Fact).name);
  expect(found.length, "it is on file once").toBeLessThanOrEqual(1);
  const [node] = found;
  return node ? { target: `node:${node.id}`, link: `sosia:fact/${node.id}`, confirmed: node.state === "owner_confirmed", attributes: String(node.attributes) } : null;
}

function prepare(home: string, kind: Kind): void {
  fs.mkdirSync(home, { recursive: true });
  makeOwnTwin(home, "Marlo Quill");
  const now = new Date(START).toISOString();
  setAuto(home, { enabled: true, level: "wide" }, { now });
  const other = OTHERS[kind];
  const ends: Fact[] = kind === "tie" ? [{ do: "fact", kind: "skill", name: "Slip casting" }, { do: "fact", kind: "project", name: "Long Shelf" }] : other ? [other] : [];
  if (ends.length) {
    const text = `Another sheet about ${ends.map((one) => one.name).join(" and ")}.`, { link } = addDocument(home, { name: "other.txt", text }, { now });
    for (const change of ends) {
      suggest(home, { source: link, change, passage: text }, { now });
      accept(home, [read(home, (db) => Number(rows(db, "SELECT max(id) AS id FROM suggestions")[0]!.id))], { now });
    }
  }
  const choices = openChoices(home);
  try { for (const source of ["facts", "document", "owner"] as const) chooseSourceSeen(choices, source as never, "public"); if (kind === "project") addSide(choices, { name: "Shelves", tone: "" }); } finally { choices.close(); }
}

const gone = (at: Course, n: number): boolean => at.papers.some((one) => one.n === n && one.state === "forgotten");
/** The yeses that stand: one goes with its last paper. */
const standing = (at: Course): Yes[] => at.yeses.filter((yes) => yes.typed || yes.papers.some((n) => !gone(at, n)));

/** Does one step; null when it means nothing here. */
async function act(home: string, kind: Kind, step: Step, at: Course): Promise<true | null> {
  at.n += 1;
  const now = new Date(START + at.n * 60_000).toISOString(), opts = { now, ...OPEN };
  const thing = THINGS[kind];
  const paper = (n: number): Paper | null => {
    const had = at.papers.find((one) => one.n === n);
    if (had) return had.state === "forgotten" ? null : had;
    const only = kind === "project" ? ONLY[n]! : {}, words = `Sheet zqpaper${n}x says: ${[LINES[kind], ...Object.values(only)].join(", ")}.`, { id: doc, link } = addDocument(home, { name: `sheet-${n}.txt`, text: words }, { now });
    suggest(home, { source: link, change: { ...thing, ...only } as Change, passage: words }, { now });
    const made: Paper = { n, doc, words, state: "free" };
    at.papers.push(made);
    return made;
  };
  /** The papers of a suggestion, by their number here. */
  const papersOf = (id: number): number[] => read(home, (db) => {
    const [row] = rows(db, "SELECT from_source, sources FROM suggestions WHERE id = ?", id);
    const sources = [String(row!.from_source), ...(JSON.parse(String(row!.sources ?? "[]")) as Array<{ source: string }>).map((one) => one.source)];
    return at.papers.filter((one) => sources.includes(`sosia:document/${one.doc}`)).map((one) => one.n);
  });
  // A paper that only waits.
  if (step === "sheet2") return at.papers.some((one) => one.n === 2) ? null : paper(2) && true;
  if (step === "yes1" || step === "yes2") {
    const sheet = paper(step === "yes1" ? 1 : 2);
    if (!sheet || sheet.state !== "free") return null;
    const id = read(home, (db) => rows(db, "SELECT id, from_source, sources FROM suggestions WHERE state = 'waiting' ORDER BY id").find((row) => `${row.from_source}${row.sources}`.includes(`sosia:document/${sheet.doc}`))?.id);
    if (id === undefined) return null;
    accept(home, [Number(id)], { now });
    at.yeses.push({ n: at.n, id: Number(id), papers: papersOf(Number(id)), typed: false });
    return true;
  }
  if (step === "typed") {
    if (kind === "tie" || at.yeses.some((yes) => yes.typed)) return null;
    const { id } = addOwnFact(home, { ...(thing as Fact), ...(kind === "certificate" ? { credentialId: TYPED } : {}) }, { now });
    at.yeses.push({ n: at.n, id, papers: [], typed: true });
    at.typed = true;
    if (at.papers.some((one) => one.state === "forgotten")) at.own = true;
    return true;
  }
  if (step.startsWith("back ")) {
    const yes = at.yeses.find((one) => step === `back ${one.n}`)!;
    if (!yes.typed && !yes.papers.some((n) => !gone(at, n))) return null;
    takeBack(home, yes.id);
    at.yeses = at.yeses.filter((one) => one !== yes);
    // Its papers are off the fact, unless something else has them there.
    if (at.rated) at.rated.papers = at.rated.papers.filter((n) => !yes.papers.includes(n) || at.pass!.papers.includes(n) || at.yeses.some((one) => one.papers.includes(n)));
    return true;
  }
  if (step === "auto") {
    if (at.pass) return null;
    paper(1);
    paper(3);
    const pass = await runAuto(home, { level: "wide", ...opts });
    if (!pass.taken) return null;
    const line = read(home, (db) => { const thingNow = onFile(db, kind); return thingNow ? rows(db, "SELECT id FROM auto_accepts WHERE target = ? AND state = 'active' ORDER BY id DESC", thingNow.target)[0]?.id : undefined; });
    at.pass = { id: pass.pass!, line: line === undefined ? null : Number(line), papers: line === undefined ? [] : read(home, (db) => rows(db, "SELECT suggestion_id AS id FROM auto_accept_suggestions WHERE accept_id = ?", Number(line))).flatMap((row) => papersOf(Number(row.id))) };
    return true;
  }
  if (step === "undo") {
    if (!at.pass || at.rated) return null;
    const undone = await undoAuto(home, { pass: at.pass.id }, { now });
    if (!undone.undone.length) return null;
    at.pass = null;
    return true;
  }
  if (step === "right" || step === "wrong") {
    if (at.pass?.line == null || at.rated || at.pass.papers.every((n) => gone(at, n))) return null;
    await rateAuto(home, { id: at.pass.line, rating: step }, opts);
    at.rated = { rating: step, papers: read(home, (db) => { const thingNow = onFile(db, kind); return !thingNow ? at.pass!.papers : kind === "tie" ? at.pass!.papers.filter((n) => !gone(at, n)).slice(0, 1) : at.papers.filter((one) => one.state !== "forgotten" && rows(db, "SELECT 1 AS yes FROM career_evidence WHERE target = ? AND source = ?", thingNow.target, `sosia:document/${one.doc}`).length).map((one) => one.n); }) };
    return true;
  }
  if (step === "unrate") {
    if (!at.rated || at.pass?.line == null || at.pass.papers.every((n) => gone(at, n))) return null;
    await takeBackRating(home, at.pass.line, opts);
    at.rated = null;
    return true;
  }
  if (step === "hold1" || step === "free1") {
    const sheet = at.papers.find((one) => one.n === 1);
    if (sheet?.state !== (step === "hold1" ? "free" : "held")) return null;
    if (step === "hold1") holdPaper(home, sheet.doc);
    else releasePaper(home, sheet.doc);
    sheet.state = step === "hold1" ? "held" : "free";
    return true;
  }
  if (step === "join") {
    const other = OTHERS[kind];
    if (!other || at.join !== null) return null;
    const ids = read(home, (db) => ({ own: onFile(db, kind)?.target, other: rows(db, "SELECT id FROM career_nodes WHERE name = ? AND invalidated_at IS NULL", other.name)[0]?.id }));
    if (!ids.own || ids.other === undefined) return null;
    at.join = joinFacts(home, Number(ids.own.slice(5)), Number(ids.other), { now: new Date(now) }).join;
    return true;
  }
  if (step === "part") {
    if (at.join === null) return null;
    undoJoin(home, at.join, { now: new Date(now) });
    at.join = null;
    return true;
  }
  if (step === "ask" || step === "year" || step === "pick") {
    const [q] = openQuestions(home);
    if (!q || (step !== "ask" && q.kind !== "dates")) return null;
    const sides = q.choices.map((choice) => [...new Set(choice.sources.map((one) => at.papers.find((sheet) => sheet.state !== "forgotten" && one.link.startsWith(`sosia:document/${sheet.doc}`))?.n ?? 0))]).filter((side) => side.length);
    const say = step === "ask" ? { choice: "unknown" } : step === "pick" ? { choice: q.choices[0]!.choice } : { dates: { ...(q.ends === "end" ? {} : { from: YEAR.from }), ...(q.ends === "start" ? {} : { to: YEAR.to }) } };
    const { print: back } = answerQuestion(home, { print: q.print, question: q.question, ...say }, { now });
    at.said.push({ n: at.n, back, question: q.question, year: step === "year", on: read(home, (db) => onFile(db, kind))?.link ?? null });
    at.asked.push({ print: q.question, sides });
    return true;
  }
  if (step === "unask") {
    const last = at.said.at(-1);
    if (!last) return null;
    try { takeBackAnswer(home, last.back, last.question, { now }); } catch (error) {
      if (error instanceof CardQuestionError) expect(last.n, `right after it: ${error.message}`).not.toBe(at.n - 1);
      throw error;
    }
    at.said.pop();
    at.asked = at.asked.filter((one) => one.print !== last.question);
    if (last.n === at.n - 1) expect(openQuestions(home).map((one) => one.question), "it is asked again").toContain(last.question);
    return true;
  }
  const sheet = at.papers.find((one) => one.n === (step === "forget1" ? 1 : 2));
  if (!sheet || sheet.state === "forgotten") return null;
  forget(home, `sosia:document/${sheet.doc}`, { now });
  sheet.state = "forgotten";
  delete at.pieces[sheet.n];
  if (at.typed && (at.yeses.some((yes) => yes.typed) || read(home, (db) => onFile(db, kind)))) at.own = true;
  return true;
}

const openQuestions = (home: string) => read(home, (db) => careerCards(db, { limit: 100 }).cards.flatMap((card) => card.lines).flatMap((line) => conflictsOf(db, line)));

function holdsTrue(home: string, kind: Kind, at: Course, where: string): void {
  const files = fs.readdirSync(home, { withFileTypes: true }).filter((one) => one.isFile()).map((one) => [one.name, fs.readFileSync(path.join(home, one.name))] as const);
  for (const sheet of at.papers) if (sheet.state === "forgotten") for (const [name, bytes] of files) for (const trace of [`zqpaper${sheet.n}x`, piecePrint(`sosia:document/${sheet.doc}`, sheet.words)]) {
    expect(bytes.includes(trace), `${where}: ${name} has ${trace} of a forgotten paper`).toBe(false);
  }
  if (kind === "project") {
    const gives = new Set(at.papers.flatMap((one) => (one.state === "forgotten" ? [] : PRINTS[one.n]!)));
    const named = at.marked || at.papers.some((one) => one.state !== "forgotten") || at.own || at.yeses.length || read(home, (db) => onFile(db, kind)) ? [] : printsOfName("project", "Long Shelf");
    for (const trace of [...at.papers.flatMap((one) => (one.state === "forgotten" ? [...PRINTS[one.n]!, ...[ONLY[one.n]!.summary, ONLY[one.n]!.from, ONLY[one.n]!.to].flatMap((value) => value ?? [])] : [])), ...(at.papers.length ? named : [])]) {
      if (!gives.has(trace)) for (const [name, bytes] of files) expect(bytes.includes(trace), `${where}: ${name} has ${trace}, made of what is forgotten`).toBe(false);
    }
  }
  if (kind === "project" && at.papers.some((one) => one.state === "forgotten")) for (const [name, bytes] of files) for (const [run] of bytes.toString("latin1").matchAll(/[0-9a-f]{32,}/g)) for (let i = 0; i + 32 <= run.length; i += 1) {
    const papers = QUESTIONS.get(run.slice(i, i + 32));
    if (papers?.some((n) => gone(at, n))) expect.fail(`${where}: ${name} has the print of a question with a year that is forgotten`);
  }
  for (const one of at.said) if (one.on && read(home, (db) => onFile(db, kind))?.link !== one.on) one.gone = true;
  const typed = at.said.at(-1);
  if (typed?.year && typed.on && !typed.gone) {
    const now = read(home, (db) => ({ on: onFile(db, kind)?.link, row: onFile(db, kind) ? rows(db, "SELECT valid_from, valid_to FROM career_nodes WHERE id = ?", Number(typed.on!.slice("sosia:fact/".length)))[0] : undefined, kept: rows(db, "SELECT answer FROM question_answers WHERE answer LIKE 'own:%'").length }));
    // As long as the thing they said it of is there, so is their word. A later yes of theirs says what it is from then on.
    expect([now.kept > 0, at.yeses.some((yes) => yes.n > typed.n) || now.row?.valid_from === YEAR.from || now.row?.valid_to === YEAR.to], `${where}: the year they typed`).toEqual([true, true]);
  }
  const open = at.asked.length ? openQuestions(home) : [];
  for (const one of at.asked) {
    if (one.sides.some((side) => side.every((n) => n !== 0 && gone(at, n)))) for (const [name, bytes] of files) expect(bytes.includes(one.print), `${where}: ${name} has the print of a question with a forgotten side`).toBe(false);
    else expect(open.filter((q) => q.question === one.print), `${where}: an answered question is asked again`).toEqual([]);
  }
  const choices = openChoices(home);
  try {
    read(home, (db) => {
      const now = onFile(db, kind), yeses = standing(at);
      const right = at.rated?.rating === "right" && !at.rated.papers.some((n) => gone(at, n));
      const passed = at.pass !== null && at.rated?.rating !== "wrong" && at.pass.papers.some((n) => !gone(at, n));
      const joined = at.join !== null;
      if (yeses.length || right) expect(now?.confirmed, `${where}: a yes stands and it is not true`).toBe(true);
      else if (now && !joined) expect(now.confirmed, `${where}: true without a yes`).toBe(false);
      if (now && !yeses.length && !passed && !joined && at.rated?.rating !== "wrong") expect.fail(`${where}: on file with nothing that gives it`);
      if (passed && !yeses.length) expect(now, `${where}: what the pass took in is gone`).not.toBeNull();
      if (kind === "certificate" && now) expect(now.attributes.includes(TYPED), `${where}: the number the owner typed`).toBe(yeses.some((yes) => yes.typed));
      // Everything else that is true has a yes too. In a join the other fact's own yes counts: its paper moved here with it.
      for (const row of rows(db, "SELECT n.id, n.name FROM career_nodes n WHERE n.confirmation_state = 'owner_confirmed' AND n.invalidated_at IS NULL AND NOT EXISTS (SELECT 1 FROM career_evidence e WHERE e.target = 'node:' || n.id AND (e.source_kind = 'owner' OR (e.owner_confirmed = 1 AND EXISTS (SELECT 1 FROM joins j, json_each(j.moved) m WHERE j.undone_at IS NULL AND json_extract(m.value, '$.t') = 'ev_node' AND json_extract(m.value, '$.id') = e.id))))")) expect.fail(`${where}: ${row.name} is true with no yes on it`);
      if (!joined) for (const row of rows(db, `SELECT e.id FROM career_edges e WHERE e.confirmation_state = 'owner_confirmed' AND e.invalidated_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM career_evidence v WHERE v.target = 'edge:' || e.id AND v.source_kind = 'owner')
        AND NOT EXISTS (SELECT 1 FROM suggestions s, json_each(s.undo, '$.employerEdges') l WHERE s.state = 'yes' AND s.accepted_by = 'owner' AND json_extract(l.value, '$.id') = e.id)`)) expect.fail(`${where}: tie ${row.id} is true with no yes on it`);
      for (const row of rows(db, "SELECT id FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM career_nodes n WHERE n.id = json_extract(undo, '$.nodeId'))")) expect.fail(`${where}: suggestion ${row.id} is a yes to nothing`);
      for (const row of rows(db, "SELECT id FROM auto_accepts WHERE state = 'active' AND NOT EXISTS (SELECT 1 FROM career_nodes n WHERE target = 'node:' || n.id) AND NOT EXISTS (SELECT 1 FROM career_edges e WHERE target = 'edge:' || e.id)")) expect.fail(`${where}: line ${row.id} is in use for nothing`);
      for (const sheet of at.papers) if (sheet.state === "held") expect(JSON.stringify(listFacts(db, {})).includes(`zqpaper${sheet.n}x`), `${where}: shows a held paper`).toBe(false);

      // What the owner made private.
      if (now?.link) {
        const said = seenOf(db, choices, now.link);
        if (at.marked) {
          expect(said.seen, `${where}: what was private is ${said.seen}`).toBe("private");
        }
        const looked = `${now.link} ${at.papers.filter((one) => one.state === "forgotten").length}`;
        if (at.marked && at.was !== looked) {
          const name = (THINGS[kind] as Fact).name, found = JSON.stringify(askForOthers(db, choices, { tool: "find", query: name }));
          expect(found.includes(`"${now.link}"`), `${where}: a neighbour finds it`).toBe(false);
          const copied = planCopy(home);
          expect(JSON.stringify([copied.pieces.map((one) => one.link), copied.skills.map((one) => one.link)]).includes(`"${now.link}"`), `${where}: in the public copy`).toBe(false);
          expect(othersView(db, choices).pieces.concat(othersView(db, choices).again).map((one) => one.link), `${where}: where the owner can change it`).toContain(now.link);
          at.was = looked;
        }
        if (!at.marked) {
          expect(said.from, `${where}: a mark that nobody made`).not.toBe("piece");
          chooseSeen(db, choices, now.link, "private");
          at.marked = true;
        }
        if (kind === "project" && !pieceSide(choices, now.link)) chooseSide(db, choices, now.link, 1);
      }
      for (const sheet of at.papers) if (sheet.state !== "forgotten") for (const row of rows(db, "SELECT id, target FROM career_evidence WHERE source = ?", `sosia:document/${sheet.doc}`)) {
        const marked = (at.pieces[sheet.n] ??= []), link = `sosia:evidence/${row.id}`, target = String(row.target).split(":")[0] === "node" ? String(row.target) : "edge";
        if (marked.includes(target)) expect(seenOf(db, choices, link).seen, `${where}: a private piece of paper ${sheet.n} on ${row.target}`).toBe("private");
        else { chooseSeen(db, choices, link, "private"); marked.push(target); }
      }
      if (!now && !at.own && at.papers.every((one) => one.state === "forgotten") && at.papers.length) {
        const facts = rows(choices, "SELECT link FROM piece_seen WHERE link LIKE 'sosia:fact/%'").filter((row) => !rows(db, "SELECT 1 AS yes FROM career_nodes WHERE id = ?", Number(String(row.link).slice(11))).length);
        expect(facts, `${where}: a mark of a thing nobody remembers`).toEqual([]);
      }
    });
  } finally { choices.close(); }
}

const STEPS: readonly Step[] = ["sheet2", "yes1", "yes2", "typed", "auto", "undo", "right", "wrong", "unrate", "hold1", "free1", "join", "part", "ask", "year", "pick", "unask", "forget1", "forget2"];
const ON_CARD: readonly Step[] = ["ask", "year", "pick", "unask"];
const copy = (from: string, to: string): void => {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
};
const fresh = (): Course => ({ n: 0, papers: [], yeses: [], pass: null, rated: null, join: null, asked: [], said: [], pieces: {} });
const refused = (error: unknown): boolean => error instanceof DecisionError || error instanceof JoinError || error instanceof ForgottenError || error instanceof CardQuestionError;

/** Does a step on a copy: what holds after it, or null when it means nothing or is refused. A refusal changes nothing. */
async function go(from: string, to: string, kind: Kind, step: Step, course: Course, where: string): Promise<Course | null> {
  copy(from, to);
  const mine = structuredClone(course);
  try {
    if ((await act(to, kind, step, mine)) === null) return null;
  } catch (error) {
    if (refused(error)) return null;
    throw new Error(`${where}: ${String(error)}`, { cause: error });
  }
  holdsTrue(to, kind, mine, where);
  return mine;
}

describe("a yes, in every order up to four", () => {
  let root: string;
  beforeAll(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-yes-orders-")); });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each(["job", "skill", "certificate", "tie", "project"] as const)("%s", async (kind) => {
    const at = (depth: number): string => path.join(root, `${kind}-${depth}`);
    prepare(at(0), kind);
    let walked = 0;
    const walk = async (course: Course, trace: readonly string[]): Promise<void> => {
      for (const step of [...STEPS.filter((one) => !ON_CARD.includes(one) || kind === "project"), ...course.yeses.map((yes): Step => `back ${yes.n}`)]) {
        const next = await go(at(trace.length), at(trace.length + 1), kind, step, course, [...trace, step].join(" > "));
        if (!next) continue;
        walked += 1;
        if (trace.length < 3) await walk(next, [...trace, step]);
      }
    };
    await walk(fresh(), []);
    expect(walked).toBeGreaterThan(200);
  }, 300_000);

  // Longer ones by chance, always the same: where years typed on a card, passes, joins and forgets come after each other.
  it.each([1, 2, 3, 4])("longer, by chance (%i)", async (seed) => {
    const at = (depth: number): string => path.join(root, `chance-${seed}-${depth}`);
    prepare(at(0), "project");
    let state = (seed * 1_618_033_989) % 2147483648, answered = 0, forgotten = 0;
    const chance = (): number => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
    for (let round = 0; round < 120; round += 1) {
      let course = fresh();
      const trace: string[] = [];
      for (let tries = 0; tries < 30 && trace.length < 10; tries += 1) {
        const steps: Step[] = [...STEPS, "year", "year", "auto", ...course.yeses.map((yes): Step => `back ${yes.n}`)], step = steps[Math.floor(chance() * steps.length)]!;
        const from = trace.length % 2 ? 1 : trace.length ? 2 : 0, next = await go(at(from), at(from === 1 ? 2 : 1), "project", step, course, `seed ${seed}: ${[...trace, step].join(" > ")}`);
        if (!next) continue;
        course = next;
        trace.push(step);
      }
      if (course.said.some((one) => one.year)) answered += 1;
      if (course.papers.some((one) => one.state === "forgotten")) forgotten += 1;
    }
    expect([answered > 2, forgotten > 10]).toEqual([true, true]);
  }, 300_000);
});

/** Steps after the one that puts it on file. */
const DEEP = 3;
type Called = "title" | "firm" | "version";
const fact = (kind: Fact["kind"], name: string, more: Partial<Fact> = {}): Fact => ({ do: "fact", kind, name, ...more });
/** Two writings of one thing that Sosia itself takes for one, or makes one by an answer; and something else beside it that nobody marked. */
const CALLED: Record<Called, { kind: string; names: [string, string]; said: [Fact, Fact]; beside: Fact }> = {
  title: { kind: "role", names: ["Glaze Maker", "Glaze Maker at Quill Kilns"], said: [fact("role", "Glaze Maker", { employer: "Quill Kilns" }), fact("role", "Glaze Maker at Quill Kilns")], beside: fact("role", "Kiln Lead", { employer: "Quill Kilns" }) },
  firm: { kind: "employer", names: ["Gullwing Ferries", "Gullwing Ferry Co"], said: [fact("role", "Systems developer", { employer: "Gullwing Ferries" }), fact("role", "Night lead", { employer: "Gullwing Ferry Co" })], beside: fact("role", "Cook", { employer: "Tidewell Pottery" }) },
  version: { kind: "certification", names: ["Harbour safety 4", "Harbour safety 5"], said: [fact("certification", "Harbour safety 4", { issuer: "Tidewell Institute" }), fact("certification", "Harbour safety 5", { issuer: "Tidewell Institute" })], beside: fact("certification", "Knot tying", { issuer: "Tidewell Institute" }) },
};
type NameStep = "sheet1" | "sheet2" | "sheet3" | "yes1" | "yes2" | "yes3" | "typed" | "untyped" | "rename" | "unname" | "forget1" | "forget2" | "stop1" | "stop2";
const NAME_STEPS: readonly NameStep[] = ["sheet2", "sheet3", "yes1", "yes2", "yes3", "typed", "untyped", "rename", "unname", "forget1", "forget2", "stop1", "stop2"];
/** `names`: every name the marked thing has had. A paper that is `stopped` is partly forgotten. */
interface Names { n: number; marked: boolean; names: string[]; papers: Record<number, { doc: number; id: number; state: "here" | "stopped" | "forgotten" }>; typed: number | null; answer: { print: string; question: string } | null }

describe("a private thing with two names, in every order up to four", () => {
  let root: string, stops = 0;
  beforeAll(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-name-orders-")); });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  function does(home: string, what: Called, step: NameStep, at: Names): true | null {
    at.n += 1;
    const now = new Date(START + at.n * 60_000).toISOString(), { said, names } = CALLED[what], n = Number(/\d$/.exec(step)?.[0] ?? 0);
    // The third says what the first does.
    const sheet = (): Names["papers"][number] => at.papers[n] ??= (() => {
      const change = said[n === 2 ? 1 : 0]!, words = `Sheet zqpaper${n}x says: ${change.name}, ${change.employer ?? change.issuer ?? ""}.`, { id: doc, link } = addDocument(home, { name: `sheet-${n}.txt`, text: words }, { now });
      suggest(home, { source: link, change, passage: words }, { now });
      return { doc, id: 0, state: "here" as const };
    })();
    if (step.startsWith("sheet")) return at.papers[n] ? null : (sheet(), true);
    if (step.startsWith("yes")) {
      const one = sheet();
      if (one.state !== "here") return null;
      const id = read(home, (db) => rows(db, "SELECT id, from_source, sources FROM suggestions WHERE state = 'waiting' ORDER BY id").find((row) => `${row.from_source}${row.sources}`.includes(`sosia:document/${one.doc}"`) || row.from_source === `sosia:document/${one.doc}`)?.id);
      if (id === undefined) return null;
      accept(home, [Number(id)], { now });
      return true;
    }
    if (step === "typed") { if (at.typed !== null) return null; at.typed = addOwnFact(home, said[0], { now }).id; return true; }
    if (step === "untyped") { if (at.typed === null) return null; takeBack(home, at.typed); at.typed = null; return true; }
    if (step === "rename") {
      const q = openQuestions(home).find((one) => one.kind === "employer_spelling" || one.kind === "version") , current = read(home, (db) => live(db, what)[0]?.name);
      const choice = q?.choices.find((one) => names.includes(one.label) && one.label !== current);
      if (!q || !choice || at.answer) return null;
      at.answer = { print: answerQuestion(home, { print: q.print, question: q.question, choice: choice.choice }, { now }).print, question: q.question };
      return true;
    }
    if (step === "unname") { if (!at.answer) return null; takeBackAnswer(home, at.answer.print, at.answer.question); at.answer = null; return true; }
    const one = at.papers[n];
    if (!one || one.state === "forgotten") return null;
    const there = (): boolean => read(home, (db) => rows(db, "SELECT id FROM documents WHERE id = ?", one.doc).length > 0), noted = (): boolean => fs.existsSync(path.join(home, ".forget-unfinished.json"));
    if (step.startsWith("stop")) {
      if (one.state === "stopped") return null;
      // At another write each time.
      const done = stopAt((stops = (stops % 45) + 1), () => void forget(home, `sosia:document/${one.doc}`, { now }));
      one.state = done ? "forgotten" : "stopped";
      if (!done) expect(there() || noted(), "it can be forgotten again").toBe(true);
      if (!done && !noted()) one.state = "here";
      return true;
    }
    forget(home, `sosia:document/${one.doc}`, { now });
    one.state = "forgotten";
    for (const other of Object.values(at.papers)) if (other.state === "stopped") other.state = "forgotten";
    expect(noted(), "all is done").toBe(false);
    return true;
  }
  const live = (db: DatabaseSync, what: Called): Row[] => rows(db, "SELECT id, name, attributes FROM career_nodes WHERE kind = ? AND invalidated_at IS NULL ORDER BY id", CALLED[what].kind).filter((row) => CALLED[what].names.includes(String(row.name)));
  const plain = (name: string): string => name.replace(/ at Quill Kilns$/, "");

  function privateStill(home: string, what: Called, at: Names, where: string): void {
    for (const [n, one] of Object.entries(at.papers)) if (one.state === "forgotten") for (const entry of fs.readdirSync(home, { withFileTypes: true })) if (entry.isFile()) expect(fs.readFileSync(path.join(home, entry.name)).includes(`zqpaper${n}x`), `${where}: ${entry.name} has a forgotten paper`).toBe(false);
    const choices = openChoices(home);
    try {
      read(home, (db) => {
        const on = live(db, what), copied = JSON.stringify(planCopy(home).pieces.map((one) => one.link)), mine = othersView(db, choices), listed = JSON.stringify([...mine.pieces, ...mine.again]);
        if (!at.marked && on[0]) { chooseSeen(db, choices, `sosia:fact/${on[0].id}`, "private"); at.marked = true; at.names = [String(on[0].name)]; return; }
        for (const row of on) {
          const had = [String(row.name), ...((JSON.parse(String(row.attributes)) as { aliases?: string[] }).aliases ?? [])];
          if (!had.some((name) => at.names.map(plain).includes(plain(name)))) continue;
          at.names.push(...had);
          const link = `"sosia:fact/${row.id}"`;
          expect(seenOf(db, choices, `sosia:fact/${row.id}`).seen, `${where}: ${row.name} was private`).toBe("private");
          for (const query of CALLED[what].names) expect(JSON.stringify(askForOthers(db, choices, { tool: "find", query })).includes(link), `${where}: a neighbour finds ${row.name}`).toBe(false);
          expect(copied.includes(link), `${where}: ${row.name} is in the public copy`).toBe(false);
          expect(listed.includes(link), `${where}: where the owner can change it`).toBe(true);
        }
        const [other] = rows(db, "SELECT id FROM career_nodes WHERE name = ?", CALLED[what].beside.name);
        expect(seenOf(db, choices, `sosia:fact/${other!.id}`).seen, `${where}: what nobody marked`).toBe("public");
      });
    } finally { choices.close(); }
  }

  it.each(["title", "firm", "version"] as const)("%s", (what) => {
    const at = (depth: number): string => path.join(root, `${what}-${depth}`), did = new Map<string, number>();
    fs.mkdirSync(at(0), { recursive: true });
    makeOwnTwin(at(0), "Marlo Quill");
    addOwnFact(at(0), CALLED[what].beside, { now: new Date(START).toISOString() });
    const choices = openChoices(at(0));
    try { for (const source of ["facts", "document", "owner"] as const) chooseSourceSeen(choices, source as never, "public"); } finally { choices.close(); }
    const walk = (course: Names, trace: readonly NameStep[]): void => {
      for (const step of trace.length ? NAME_STEPS : (["yes1", "yes2", "typed"] as const)) {
        const from = at(trace.length), to = at(trace.length + 1), mine = structuredClone(course), where = [...trace, step].join(" > ");
        copy(from, to);
        try { if (does(to, what, step, mine) === null) continue; } catch (error) {
          if (refused(error) || error instanceof CardQuestionError) continue;
          throw new Error(`${where}: ${String(error)}`, { cause: error });
        }
        privateStill(to, what, mine, where);
        did.set(step, (did.get(step) ?? 0) + 1);
        if (trace.length < DEEP) walk(mine, [...trace, step]);
      }
    };
    walk({ n: 0, marked: false, names: [], papers: {}, typed: null, answer: null }, []);
    for (const step of NAME_STEPS) if (what !== "title" || !step.endsWith("name")) expect(did.get(step), step).toBeGreaterThan(0);
  }, 300_000);
});
