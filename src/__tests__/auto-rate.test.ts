// Judging what was taken in (story rt-86, PANT-4882): right, wrong, not sure, take back, the hand, and the lessons.
// Every person, firm, product and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  AUTO_RATINGS,
  AUTO_REASONS,
  autoLog,
  autoSettings,
  judgeAgain,
  judgeHand,
  LESSONS_FILE,
  rateAuto,
  readLessons,
  runAuto,
  setAuto,
  takeAgain,
  takeBackRating,
  undoAuto,
  writeLessons,
  type AutoLevel,
} from "../auto-accept.ts";
import { answerQuestion, conflictsOf, takeBackAnswer } from "../card-questions.ts";
import { careerCards } from "../career-cards.ts";
import { forget } from "../forget.ts";
import { saveCareerFacet } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { joinFacts, undoJoin } from "../join.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, sayOfFact, sayYesToFact, suggest, takeBack, write, type Change } from "../record.ts";
import { stateOf } from "../state.ts";

let root: string, home: string, clock: number;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-rate-"));
  home = path.join(root, "twin");
  clock = Date.parse("2026-07-01T10:00:00.000Z");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const OPEN = { open: true } as const;
/** Every call is a second later, so an order is an order. */
const tick = () => ({ now: new Date((clock += 1000)).toISOString() });

function read<T>(work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
}
const rows = (sql: string, ...args: Array<string | number>) => read((db) => (db.prepare(sql).all(...args) as Array<Record<string, any>>).map((row) => ({ ...row })));
const last = (table: string) => Number(rows(`SELECT max(id) AS id FROM ${table}`)[0]!.id);

interface Paper { doc: number; link: string; id: number }
function paper(change: Change, passage: string, name = `paper-${clock}.txt`): Paper {
  const { id: doc, link } = addDocument(home, { name, text: passage }, tick());
  expect(suggest(home, { source: link, change, passage }, tick())).toBe("added");
  return { doc, link, id: last("suggestions") };
}
type FactOf = Partial<Extract<Change, { do: "fact" }>>;
const fact = (more: FactOf = {}): Extract<Change, { do: "fact" }> => ({ do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns", ...more });
/** Two papers that say the same. */
function both(more: FactOf = {}, tag = ""): [Paper, Paper] {
  const change = fact(more), at = change.employer ? ` at ${change.employer}` : "";
  return [
    paper(change, `One${tag} says: ${change.name}${at}.`, `one${tag}-${change.name}.txt`),
    paper(change, `Two${tag} says: ${change.name}${at}.`, `two${tag}-${change.name}.txt`),
  ];
}
const TIE: Change = { do: "tie", kind: "skill", name: "Raku firing", to: { kind: "role", name: "Glaze Maker", employer: "Quill Kilns" } } as Change;
/** A job, a skill, and the tie between them, each said by two papers. */
function tied(): { role: Paper[]; skill: Paper[]; tie: Paper[] } {
  const role = both(), skill = both({ kind: "skill", name: "Raku firing", employer: undefined });
  const words = (who: string) => `${who}: Raku firing as Glaze Maker at Quill Kilns.`;
  return { role, skill, tie: [paper(TIE, words("Third"), "tie-a.txt"), paper(TIE, words("Fourth"), "tie-b.txt")] };
}
const run = (level: AutoLevel = "careful") => runAuto(home, { level, ...tick(), ...OPEN });
const rate = (id: number, rating: (typeof AUTO_RATINGS)[number], reason?: (typeof AUTO_REASONS)[number]) => rateAuto(home, { id, rating, ...(reason ? { reason } : {}) }, { ...tick(), ...OPEN });
const back = (id: number) => takeBackRating(home, id, { ...tick(), ...OPEN });
const hand = () => read((db) => judgeHand(db));
const ratings = () => rows("SELECT accept_id AS id, rating, reason FROM auto_ratings ORDER BY accept_id");
const active = () => rows("SELECT id, target FROM auto_accepts WHERE state = 'active' ORDER BY id");
const lineOf = (name: string) => read((db) => autoLog(db, OPEN)).lines.find((line) => line.name === name)!;
const nodes = () => rows("SELECT id, kind, name, valid_from, valid_to, confirmation_state AS state FROM career_nodes WHERE invalidated_at IS NULL ORDER BY id");
const named = (name: string) => nodes().find((node) => node.name === name);
/** Every row of every table, as it is stored. */
const everything = () => read((db) => Object.fromEntries((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'find_index_%' AND name <> 'sqlite_sequence' ORDER BY name").all() as Array<{ name: string }>)
  .map(({ name }) => [name, (db.prepare(`SELECT * FROM "${name}"`).all() as Array<Record<string, unknown>>).map((row) => JSON.stringify(row)).sort()])));
/** What is in use and what waits, without the ids and times that a new row gets. */
const meaning = () => ({
  facts: rows("SELECT kind, name, valid_from, valid_to, confirmation_state, attributes LIKE '%life%' AS life FROM career_nodes WHERE invalidated_at IS NULL ORDER BY kind, name"),
  ties: rows("SELECT f.name AS a, e.relation, t.name AS b, e.confirmation_state AS state FROM career_edges e JOIN career_nodes f ON f.id = e.from_id JOIN career_nodes t ON t.id = e.to_id WHERE e.invalidated_at IS NULL ORDER BY a, relation, b"),
  evidence: rows("SELECT source, passage, source_kind, owner_confirmed, stance FROM career_evidence WHERE target LIKE 'node:%' OR target LIKE 'edge:%' ORDER BY source, passage, target LIKE 'edge:%'"),
  suggestions: rows("SELECT id, state, accepted_by FROM suggestions ORDER BY id"),
  log: rows("SELECT a.id, a.state, a.made, a.sources_count, r.rating, r.reason FROM auto_accepts a LEFT JOIN auto_ratings r ON r.accept_id = a.id ORDER BY a.id"),
  undone: rows("SELECT suggestion_id, print FROM undone ORDER BY suggestion_id, print"),
  found: rows("SELECT text, kind FROM find_index ORDER BY text, kind"),
});

/** After a paper was forgotten: a line counts its papers anew, and forgetting names a fact without a yes "inferred" that is made as "proposed". */
const plain = (all: ReturnType<typeof meaning>) => ({
  ...all,
  log: all.log.map(({ sources_count: _, ...rest }) => rest),
  facts: all.facts.map((one) => ({ ...one, confirmation_state: one.confirmation_state === "owner_confirmed" })),
});

describe("right", () => {
  it("is the owner's yes to a fact, and take back removes exactly that", async () => {
    both({ from: "2020" });
    await run();
    const before = everything(), [line] = active();
    expect(await rate(line!.id, "right")).toEqual({ rating: "right" });
    expect(named("Glaze Maker")).toMatchObject({ state: "owner_confirmed" });
    expect(rows("SELECT node_id FROM owner_yes")).toHaveLength(1);
    expect(read((db) => stateOf(db, { nodeId: named("Glaze Maker")!.id })).state).toBe("yes");
    expect(ratings()).toEqual([{ id: line!.id, rating: "right", reason: null }]);

    await back(line!.id);
    expect(everything()).toEqual(before);
  });
  it("is the owner's yes to a tie, and take back removes exactly that", async () => {
    tied();
    await run();
    const before = everything(), line = active().find((one) => String(one.target).startsWith("edge:"))!;
    await rate(line.id, "right");
    const edge = Number(String(line.target).slice(5));
    expect(rows("SELECT confirmation_state AS state FROM career_edges WHERE id = ?", edge)).toEqual([{ state: "owner_confirmed" }]);
    expect(read((db) => stateOf(db, { edgeId: edge })).state).toBe("yes");
    expect(rows("SELECT source_kind FROM career_evidence WHERE target = ? AND source_kind = 'owner'", `edge:${edge}`)).toHaveLength(1);
    // Neither end got a yes with it.
    expect(rows("SELECT * FROM owner_yes")).toEqual([]);
    await back(line.id);
    expect(everything()).toEqual(before);
  });
  it("keeps a yes the owner gave before the rating", async () => {
    both();
    await run();
    const [line] = active();
    sayYesToFact(home, named("Glaze Maker")!.id, tick());
    await rate(line!.id, "right");
    await back(line!.id);
    expect(named("Glaze Maker")).toMatchObject({ state: "owner_confirmed" });
    expect(ratings()).toEqual([]);
  });
  it("is not taken back from under a later yes: it says what to do first", async () => {
    both({ from: "2020" });
    await run();
    const [line] = active(), id = named("Glaze Maker")!.id;
    await rate(line!.id, "right");
    const third = paper(fact({ from: "2020", summary: "Ran every kiln." }), "Glaze Maker at Quill Kilns from 2020, ran every kiln.");
    accept(home, [third.id], tick());
    expect(rows("SELECT json_extract(undo, '$.nodeId') AS id FROM suggestions WHERE id = ?", third.id)).toEqual([{ id }]);
    const before = everything();
    await expect(back(line!.id)).rejects.toThrow(/said yes to it again since/);
    expect(everything()).toEqual(before);
    takeBack(home, third.id);
    await back(line!.id);
    expect(named("Glaze Maker")).toMatchObject({ state: "proposed", valid_from: "2020" });
    expect(rows("SELECT * FROM owner_yes")).toEqual([]);
  });
  it("is not taken back from under a later join, and is after the join was undone", async () => {
    both({ kind: "skill", name: "Raku firing", employer: undefined });
    both({ kind: "skill", name: "Raku-firing work", employer: undefined });
    await run();
    const keep = named("Raku firing")!.id, drop = named("Raku-firing work")!.id;
    const line = active().find((one) => one.target === `node:${keep}`)!;
    await rate(line.id, "right");
    const join = joinFacts(home, keep, drop, { now: new Date(tick().now) });
    const before = everything();
    await expect(back(line.id)).rejects.toThrow(/joined with another fact since/);
    expect(everything()).toEqual(before);
    undoJoin(home, join.join, { now: new Date(tick().now) });
    await back(line.id);
    expect(named("Raku firing")).toMatchObject({ state: "proposed" });
  });
});

describe("not sure", () => {
  it("writes the row and nothing else; the last answer counts", async () => {
    both();
    await run();
    const before = everything(), [line] = active();
    expect(await rate(line!.id, "not_sure")).toEqual({ rating: "not_sure" });
    const { auto_ratings: made, ...rest } = everything(), { auto_ratings: none, ...was } = before;
    expect(rest).toEqual(was);
    expect([none, made]).toEqual([[], [expect.stringContaining("not_sure")]]);

    await rate(line!.id, "right");
    await rate(line!.id, "not_sure");
    // The yes of the rating goes with the rating.
    expect(named("Glaze Maker")).toMatchObject({ state: "proposed" });
    expect(ratings()).toEqual([{ id: line!.id, rating: "not_sure", reason: null }]);
  });
  it("takes a reason only with wrong, and only words it knows", async () => {
    both();
    await run();
    const [line] = active();
    await expect(rate(line!.id, "right", "other")).rejects.toThrow(/reason/);
    await expect(rate(99, "right")).rejects.toMatchObject({ code: "not_found" });
    await expect(back(99)).rejects.toMatchObject({ code: "not_found" });
    expect(ratings()).toEqual([]);
  });
});

describe("wrong", () => {
  it("takes the line out, and no later pass brings it back, whatever paper says it", async () => {
    both({ from: "2020" });
    await run();
    const [line] = active();
    expect(await rate(line!.id, "wrong", "not_me")).toEqual({ rating: "wrong" });
    expect(nodes().filter((node) => node.kind === "role")).toEqual([]);
    expect(rows("SELECT DISTINCT state FROM suggestions")).toEqual([{ state: "no" }]);
    expect(ratings()).toEqual([{ id: line!.id, rating: "wrong", reason: "not_me" }]);
    expect(await run("wide")).toMatchObject({ taken: 0 });
    const { link } = addDocument(home, { name: "third.txt", text: "Third says: Glaze Maker at Quill Kilns." }, tick());
    suggest(home, { source: link, change: fact({ from: "2020" }), passage: "Third says: Glaze Maker at Quill Kilns." }, tick());
    expect(await run("wide")).toMatchObject({ taken: 0 });
    expect(named("Glaze Maker")).toBeUndefined();
  });
  it("is taken back to what was there, with the ties that went with it", async () => {
    tied();
    await run();
    const before = meaning(), line = lineOf("Glaze Maker");
    await rate(line.id, "wrong", "wrong_date");
    expect(rows("SELECT * FROM career_edges WHERE relation = 'uses_skill'")).toEqual([]);
    // What rested on it waits; it was not said no to.
    expect(rows("SELECT state, count(*) AS n FROM suggestions GROUP BY state ORDER BY state")).toEqual([{ state: "no", n: 2 }, { state: "waiting", n: 2 }, { state: "yes", n: 2 }]);
    expect(await back(line.id)).toEqual({ left: 0 });
    expect(meaning()).toEqual(before);
  });
  it("never touches a later yes, and says so", async () => {
    both();
    await run();
    const [line] = active();
    sayYesToFact(home, named("Glaze Maker")!.id, tick());
    const { auto_ratings: _, ...before } = everything();
    expect(await rate(line!.id, "wrong", "other")).toEqual({ rating: "wrong", kept: "confirmed by the owner" });
    const { auto_ratings: made, ...after } = everything();
    expect(after).toEqual(before);
    expect(made).toHaveLength(1);
    await back(line!.id);
    expect(named("Glaze Maker")).toMatchObject({ state: "owner_confirmed" });
    expect(ratings()).toEqual([]);
  });
  it("keeps a fact the owner put their own words to", async () => {
    both();
    await run();
    const [line] = active(), node = named("Glaze Maker")!.id;
    write(home, (db) => saveCareerFacet({ nodeId: node, facet: "outcomes", status: "answered", value: "Fewer cracked pots.", source: "sosia:owner" }, { db, ...tick() }));
    expect(await rate(line!.id, "wrong")).toEqual({ rating: "wrong", kept: "edited by the owner" });
    expect(named("Glaze Maker")).toBeDefined();
  });
  it("comes back as it was, also when a paper speaks against it since", async () => {
    both();
    both({ name: "Kiln Porter" }, "-b");
    await run();
    const line = lineOf("Kiln Porter");
    await rate(line.id, "wrong");
    const { link } = addDocument(home, { name: "third.txt", text: "Third: no Kiln Porter at Quill Kilns." }, tick());
    suggest(home, { source: link, change: { do: "evidence", kind: "role", name: "Kiln Porter", stance: "denies" }, passage: "Third: no Kiln Porter at Quill Kilns." }, tick());
    expect(await back(line.id)).toEqual({ left: 0 });
    expect(named("Kiln Porter")).toBeDefined();
  });
  it("gives an employer its papers back that only the job named, after the owner said yes to it", async () => {
    both();
    await run();
    sayYesToFact(home, Number(named("Quill Kilns")!.id), tick());
    const [line] = active(), before = meaning();
    await rate(line!.id, "wrong");
    expect(named("Quill Kilns")).toMatchObject({ state: "owner_confirmed" });
    await back(line!.id);
    expect(meaning()).toEqual(before);
  });
  it("leaves 'Print orders' as the owner made it after they changed its year", async () => {
    both({ kind: "project", name: "Print orders", from: "2019" });
    await run();
    paper(fact({ kind: "project", name: "Print orders", from: "2018" }), "Print orders at Quill Kilns since 2018.");
    const card = read((db) => careerCards(db).cards.flatMap((one) => one.lines).find((one) => one.name === "Print orders")!);
    const [question] = read((db) => conflictsOf(db, card));
    expect(question!.kind).toBe("dates");
    const choice = question!.choices.find((one) => one.choice.startsWith("y.") && one.label.includes("2018"))!.choice;
    const answered = answerQuestion(home, { print: question!.print, question: question!.question, choice }, tick());
    expect(named("Print orders")).toMatchObject({ valid_from: "2018", state: "proposed" });
    const line = lineOf("Print orders");
    expect(await rate(line.id, "wrong")).toEqual({ rating: "wrong", kept: "edited by the owner" });
    expect(named("Print orders")).toMatchObject({ valid_from: "2018" });
    // The log's own undo keeps it as well.
    expect(await undoAuto(home, { line: line.id }, { ...tick(), ...OPEN })).toMatchObject({ undone: [], kept: [{ reason: "edited by the owner" }] });
    // Once the owner took their answer back, nothing of theirs is in the way.
    takeBackAnswer(home, answered.print, question!.question, tick());
    expect(await rate(line.id, "wrong")).toEqual({ rating: "wrong" });
    expect(named("Print orders")).toBeUndefined();
  });
  it("after right: the yes that came from the rating goes, and the line with it", async () => {
    both();
    await run();
    const [line] = active(), before = meaning();
    await rate(line!.id, "right");
    expect(await rate(line!.id, "wrong")).toEqual({ rating: "wrong" });
    expect(named("Glaze Maker")).toBeUndefined();
    await back(line!.id);
    expect(meaning()).toEqual(before);
    await rate(line!.id, "wrong");
    expect(await rate(line!.id, "right")).toEqual({ rating: "right" });
    expect(named("Glaze Maker")).toMatchObject({ state: "owner_confirmed" });
    await back(line!.id);
    expect(meaning()).toEqual(before);
  });
  it("says that the fact stays when the pass only added papers to it", async () => {
    both({ from: "2020" });
    await run();
    paper(fact({ from: "2020" }), "Third: Glaze Maker at Quill Kilns.");
    paper(fact({ from: "2020" }), "Fourth: Glaze Maker at Quill Kilns.");
    await run();
    const second = active().at(-1)!;
    expect(active().filter((one) => one.target === second.target)).toHaveLength(2);
    expect(await rate(second.id, "wrong")).toEqual({ rating: "wrong", stays: true });
    expect(named("Glaze Maker")).toBeDefined();
  });
  it("says no only to the added papers then: a job there and its tie still come in", async () => {
    const EMPLOYER: FactOf = { kind: "employer", name: "Quill Kilns", employer: undefined };
    both(EMPLOYER);
    await run();
    both(EMPLOYER, "-more");
    await run();
    expect(await rate(active().at(-1)!.id, "wrong")).toEqual({ rating: "wrong", stays: true });
    tied();
    expect(await run()).toMatchObject({ taken: 3 });
  });
  it("changes only the reason when it is said again", async () => {
    both();
    await run();
    const [line] = active();
    await rate(line!.id, "wrong");
    const before = meaning();
    await rate(line!.id, "wrong", "doubled");
    expect(ratings()).toEqual([{ id: line!.id, rating: "wrong", reason: "doubled" }]);
    expect({ ...meaning(), log: [] }).toEqual({ ...before, log: [] });
    await rate(line!.id, "wrong");
    expect(ratings()).toEqual([{ id: line!.id, rating: "wrong", reason: null }]);
  });
  it("is taken back while its paper is held, and stays held; no other answer is taken until it is let go", async () => {
    const [one] = both();
    await run();
    const [line] = active(), before = meaning();
    await rate(line!.id, "wrong");
    holdPaper(home, one.doc);
    const wrong = everything();
    await expect(rate(line!.id, "right")).rejects.toMatchObject({ code: "not_in_use" });
    expect(everything()).toEqual(wrong);
    expect(await back(line!.id)).toEqual({ left: 0 });
    expect(read((db) => judgeHand(db, { fewest: 1 })).lines).toEqual([]);
    releasePaper(home, one.doc);
    expect(meaning()).toEqual(before);
  });
  it("cannot be taken back once the owner said no to its employer: it says so, and everything is as it was", async () => {
    both({ kind: "employer", name: "Quill Kilns", employer: undefined });
    both();
    await run();
    const [shop, job] = active();
    await rate(job!.id, "wrong");
    await rate(shop!.id, "wrong");
    const before = everything();
    await expect(back(job!.id)).rejects.toThrow("It cannot be taken in again: you said no to its employer");
    expect(everything()).toEqual(before);
    await back(shop!.id);
    await back(job!.id);
    expect(named("Glaze Maker")).toBeDefined();
  });
  it("is taken back with the one paper that is left, and an open date stays open", async () => {
    const [one] = [paper(fact({ from: "2019" }), "One: Glaze Maker at Quill Kilns since 2019."), paper(fact(), "Two: Glaze Maker at Quill Kilns.")];
    await run();
    expect(named("Glaze Maker")).toMatchObject({ valid_from: null });
    const [line] = active();
    forget(home, rows("SELECT from_source FROM suggestions WHERE id <> ?", one!.id)[0]!.from_source, tick());
    const before = meaning();
    await rate(line!.id, "wrong");
    await back(line!.id);
    expect(plain(meaning())).toEqual(plain(before));
  });
  it("does not judge a line that the owner took out themself", async () => {
    both();
    await run();
    const [line] = active();
    await undoAuto(home, { line: line!.id }, { ...tick(), ...OPEN });
    for (const rating of AUTO_RATINGS) await expect(rate(line!.id, rating)).rejects.toThrow(/no longer in use/);
    expect(ratings()).toEqual([]);
  });
  it("does not judge a line whose paper is held", async () => {
    const [one] = both();
    await run();
    const [line] = active();
    holdPaper(home, one.doc);
    for (const rating of AUTO_RATINGS) await expect(rate(line!.id, rating)).rejects.toThrow(/held/);
  });
  it("takes two presses at once one after the other", async () => {
    both();
    both({ name: "Kiln Porter" });
    await run();
    const ids = active().map((one) => Number(one.id));
    await Promise.all(ids.map((id) => rate(id, "wrong")));
    expect(ratings()).toHaveLength(ids.length);
    expect(nodes().filter((node) => node.kind === "role")).toEqual([]);
  });
});

/** An employer, a job and a project there, a skill, and the tie of the skill to the job. */
function shop(): void {
  both({ kind: "employer", name: "Quill Kilns", employer: undefined });
  both({ from: "2018" });
  both({ kind: "project", name: "Print orders" });
  both({ kind: "skill", name: "Raku firing", employer: undefined });
  paper(TIE, "Third: Raku firing as Glaze Maker at Quill Kilns.", "tie-a.txt");
  paper(TIE, "Fourth: Raku firing as Glaze Maker at Quill Kilns.", "tie-b.txt");
}
const inUse = () => read((db) => autoLog(db, OPEN)).lines.filter((line) => line.state === "active").map((line) => line.name).sort();
const logged = (id: number) => read((db) => autoLog(db, OPEN)).lines.find((line) => line.id === id)!;

describe("wrong keeps a line out as the log's own undo does", () => {
  const PROJECT: FactOf = { kind: "project", name: "Kiln ledger" }, CERT: FactOf = { kind: "certification", name: "Kiln safety", employer: undefined, issuer: "Guild of Kilns" };
  const cases: Array<[string, FactOf, FactOf]> = [
    ["a job with a year, then without", { from: "2018" }, {}],
    ["a job with years, then without", { from: "2018", to: "2021" }, {}],
    ["a job without a year, then with", {}, { from: "2018" }],
    ["a project with a year, then without", { ...PROJECT, from: "2019" }, PROJECT],
    ["a project without a year, then with", PROJECT, { ...PROJECT, from: "2019" }],
    ["a certificate with a year, then without", { ...CERT, from: "2019" }, CERT],
    ["a certificate without a year, then with", CERT, { ...CERT, from: "2019" }],
    ["an employer, said again", { kind: "employer", name: "Quill Kilns", employer: undefined }, { kind: "employer", name: "Quill Kilns Ltd", employer: undefined }],
  ];
  for (const [what, first, then] of cases) for (const level of ["careful", "wide"] as const) it(`${what}, at ${level}`, async () => {
    const out: Record<string, number> = {};
    for (const how of ["wrong", "undo"] as const) {
      home = path.join(root, `${how}-twin`);
      createTwin(twinDbPath(home), "own").close();
      for (const who of ["First", "Second"]) {
        const text = `${who} says: ${first.name ?? "Glaze Maker"} at ${first.employer ?? first.issuer ?? "Quill Kilns"}.`;
        suggest(home, { source: addDocument(home, { name: `${who}.txt`, text }, tick()).link, change: fact(first), passage: text }, tick());
      }
      await run();
      const line = active().at(-1)!;
      if (how === "wrong") await rate(line.id, "wrong");
      else await undoAuto(home, { line: line.id }, { ...tick(), ...OPEN });
      // A refused suggestion may be known already, so what it says is not asked here.
      for (const who of ["Fifth", "Sixth"]) {
        const text = `${who} says: ${then.name ?? "Glaze Maker"} at ${then.employer ?? then.issuer ?? "Quill Kilns"}.`;
        suggest(home, { source: addDocument(home, { name: `${who}.txt`, text }, tick()).link, change: fact(then), passage: text }, tick());
      }
      await run(level);
      out[how] = nodes().filter((node) => node.kind === (first.kind ?? "role")).length;
    }
    expect(out).toEqual({ wrong: 0, undo: 0 });
  });
  it("lets a second stay with clearly other years come in as a new line", async () => {
    both({ from: "2010", to: "2012" });
    await run();
    await rate(active()[0]!.id, "wrong");
    both({ from: "2019", to: "2021" }, "-later");
    await run();
    expect(nodes().filter((node) => node.kind === "role").map((node) => node.valid_from)).toEqual(["2019"]);
  });
});

describe("wrong takes what came in under it along", () => {
  it("and no other job brings a wrong employer back", async () => {
    shop();
    await run();
    const employer = lineOf("Quill Kilns");
    await rate(employer.id, "wrong");
    both({ name: "Night Stoker" });
    expect(await run("wide")).toMatchObject({ taken: 0 });
    expect(named("Quill Kilns")).toBeUndefined();
    await back(employer.id);
    await run();
    expect(named("Night Stoker")).toBeDefined();
  });
  it("an employer with a job, a project and a tie under it, and undo brings all back", async () => {
    shop();
    await run();
    const before = meaning(), employer = lineOf("Quill Kilns"), others = active().map((one) => Number(one.id)).filter((id) => id !== employer.id && logged(id).name !== "Raku firing");
    expect(others).toHaveLength(3);
    expect(read((db) => judgeHand(db, { fewest: 1 })).lines.find((line) => line.id === employer.id)).toMatchObject({ under: 3, keeps: null });
    const rated = await rate(employer.id, "wrong");
    expect(rated).toEqual({ rating: "wrong", also: others.sort((a, b) => a - b), under: 3 });
    expect(nodes().map((node) => node.name)).toEqual(["Raku firing"]);
    expect(await run("wide")).toMatchObject({ taken: 0 });
    expect(await back(employer.id)).toEqual({ left: 0 });
    expect(meaning()).toEqual(before);
  });
  it("a skill and a job say how many ties go with them", async () => {
    shop();
    await run();
    const { lines } = read((db) => judgeHand(db, { fewest: 1 }));
    expect(Object.fromEntries(lines.map((line) => [line.name, line.under]))).toEqual({ "Quill Kilns": 3, "Glaze Maker": 1, "Print orders": 0, "Raku firing": 1, "Glaze Maker — Raku firing": 0 });
    const tie = lines.find((line) => line.kind === "tie")!;
    expect(await rate(lines.find((line) => line.name === "Raku firing")!.id, "wrong")).toEqual({ rating: "wrong", also: [tie.id], under: 1 });
    for (const rating of AUTO_RATINGS) await expect(rate(tie.id, rating)).rejects.toMatchObject({ code: "not_in_use" });
  });
  it("counts a job once, however many passes added to it", async () => {
    shop();
    await run();
    paper(fact({ from: "2018" }), "Fifth: Glaze Maker at Quill Kilns since 2018.");
    await run("wide");
    const employer = lineOf("Quill Kilns"), before = meaning();
    expect(read((db) => judgeHand(db, { fewest: 1 })).lines.find((line) => line.id === employer.id)).toMatchObject({ under: 3 });
    await rate(employer.id, "wrong");
    expect(inUse()).toEqual(["Raku firing"]);
    await back(employer.id);
    expect(meaning()).toEqual(before);
  });
  for (const [what, work, reason] of [
    ["their yes", () => sayYesToFact(home, Number(named("Glaze Maker")!.id), tick()), "something under it is confirmed by the owner"],
    ["their edit", () => write(home, (db) => saveCareerFacet({ nodeId: Number(named("Glaze Maker")!.id), facet: "outcomes", status: "answered", value: "Fewer cracked pots.", source: "sosia:owner" }, { db, ...tick() })), "something under it is edited by the owner"],
  ] as const) it(`stays when something under it has ${what}, and says so before, after and in the log`, async () => {
    shop();
    await run();
    work();
    const employer = lineOf("Quill Kilns"), { auto_ratings: _, ...before } = everything();
    expect(read((db) => judgeHand(db, { fewest: 1 })).lines.find((line) => line.id === employer.id)).toMatchObject({ keeps: reason });
    expect(await rate(employer.id, "wrong")).toEqual({ rating: "wrong", kept: reason });
    const { auto_ratings: __, ...after } = everything();
    expect(after).toEqual(before);
    expect(logged(employer.id)).toMatchObject({ state: "active", rating: "wrong", kept: reason });
  });
});

describe("the yes on file", () => {
  for (const at of [0, 1]) it(`is what the log says, also after a forget of paper ${at + 1} took it`, async () => {
    const which = both()[at]!;
    await run();
    const [line] = active();
    expect(logged(line!.id)).toMatchObject({ rating: null, yes: false, yesWent: false });
    await rate(line!.id, "right");
    expect(logged(line!.id)).toMatchObject({ rating: "right", yes: true, yesWent: false });
    forget(home, which.link, tick());
    expect(named("Glaze Maker")!.state).not.toBe("owner_confirmed");
    expect(logged(line!.id)).toMatchObject({ rating: "right", yes: false, yesWent: true });
  });
  it("of right is its own: another yes taken back does not lose it, and it does not lose another yes", async () => {
    both();
    await run();
    const [line] = active(), third = paper(fact({ summary: "Ran kilns." }), "Third: Glaze Maker at Quill Kilns, ran kilns.");
    const before = meaning();
    accept(home, [third.id], tick());
    await rate(line!.id, "right");
    takeBack(home, third.id);
    expect(named("Glaze Maker")).toMatchObject({ state: "owner_confirmed" });
    expect(read((db) => stateOf(db, { nodeId: named("Glaze Maker")!.id })).state).toBe("yes");
    expect(logged(line!.id)).toMatchObject({ yes: true });
    await back(line!.id);
    expect({ ...meaning(), undone: [] }).toEqual({ ...before, undone: [] });

    accept(home, [third.id], tick());
    await rate(line!.id, "right");
    await back(line!.id);
    expect(named("Glaze Maker")).toMatchObject({ state: "owner_confirmed" });
  });
  it("stays under another yes that came after it, and goes when it is the last", async () => {
    both();
    await run();
    const [line] = active(), third = paper(fact({ summary: "Ran kilns." }), "Third: Glaze Maker at Quill Kilns, ran kilns.");
    accept(home, [third.id], tick());
    await rate(line!.id, "right");
    takeBack(home, third.id);
    accept(home, [third.id], tick());
    await expect(rate(line!.id, "wrong")).rejects.toThrow("You said yes to it again since");
    takeBack(home, third.id);
    expect(named("Glaze Maker")).toMatchObject({ state: "owner_confirmed" });
    await back(line!.id);
    expect(named("Glaze Maker")).toMatchObject({ state: "proposed" });
    expect(rows("SELECT * FROM owner_yes")).toEqual([]);
  });
  it("they gave on the same day stays when the rating is taken back", async () => {
    both();
    await run();
    const [line] = active();
    sayYesToFact(home, Number(named("Glaze Maker")!.id), tick());
    const before = everything();
    await rate(line!.id, "right");
    await back(line!.id);
    expect(everything()).toEqual(before);
  });
  it("of a tie is its own as well", async () => {
    tied();
    await run();
    const line = active().find((one) => String(one.target).startsWith("edge:"))!, third = paper(TIE, "Fifth: Raku firing as Glaze Maker at Quill Kilns.", "tie-c.txt");
    const before = meaning(), state = () => rows("SELECT confirmation_state AS state FROM career_edges WHERE id = ?", Number(String(line.target).slice(5)))[0]!.state;
    accept(home, [third.id], tick());
    await rate(line.id, "right");
    takeBack(home, third.id);
    expect(state()).toBe("owner_confirmed");
    await back(line.id);
    expect(state()).toBe("proposed");
    expect({ ...meaning(), undone: [] }).toEqual({ ...before, undone: [] });
  });
  it("of two lines on one fact: each right has its own", async () => {
    both();
    await run();
    both({}, "-more");
    await run();
    const [first, second] = active();
    expect(first!.target).toBe(second!.target);
    await rate(first!.id, "right");
    await rate(second!.id, "right");
    await back(first!.id);
    expect(named("Glaze Maker")).toMatchObject({ state: "owner_confirmed" });
    await back(second!.id);
    expect(named("Glaze Maker")).toMatchObject({ state: "proposed" });
    expect(rows("SELECT * FROM owner_yes")).toEqual([]);
    expect(rows("SELECT * FROM career_evidence WHERE source_kind = 'owner'")).toEqual([]);
  });
});

describe("undo of wrong brings every paper back", () => {
  for (const [first, later] of [["careful", "wide"], ["wide", "wide"], ["wide", "careful"]] as const) it(`from a pass at ${first} and one at ${later}`, async () => {
    setAuto(home, { level: first }, OPEN);
    both();
    await run(first);
    paper(fact(), "Third: Glaze Maker at Quill Kilns.");
    if (later === "careful") paper(fact(), "Fourth: Glaze Maker at Quill Kilns.");
    await run(later);
    setAuto(home, { level: "careful" }, OPEN);
    expect(active()).toHaveLength(2);
    for (const { id } of active()) {
      const before = meaning();
      await rate(id, "wrong");
      expect(await back(id)).toEqual({ left: 0 });
      expect(meaning()).toEqual(before);
    }
  });
});

it("reads the log and the hand after every paper of an employer was forgotten, and its job is still there", async () => {
  const own = both({ kind: "employer", name: "Quill Kilns", employer: undefined });
  both();
  await run();
  for (const one of own) forget(home, one.link, tick());
  expect(named("Glaze Maker")).toBeDefined();
  expect(lineOf("Glaze Maker")).toMatchObject({ employer: "Quill Kilns" });
  expect(read((db) => judgeHand(db, { fewest: 1 })).lines.map((line) => line.name)).toEqual(["Glaze Maker"]);
});

it("the only open paper of a fact comes back, also when what is left of the fact is held", async () => {
  const [first, second] = both();
  await run();
  const third = paper(fact({ summary: "Ran kilns." }), "Third: Glaze Maker at Quill Kilns, ran kilns.");
  await run("wide");
  const line = active().at(-1)!;
  expect(rows("SELECT s.id FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id = ?", line.id)).toEqual([{ id: third.id }]);
  forget(home, first.link, tick());
  holdPaper(home, second.doc);
  const before = meaning();
  expect(await rate(line.id, "wrong")).toEqual({ rating: "wrong", stays: true });
  expect(await back(line.id)).toEqual({ left: 0 });
  expect(meaning()).toEqual(before);
});

it("a job taken back in does not land on another job of the same stay", async () => {
  both(); both({ name: "Kiln Porter", from: "2018" });
  await run("wide");
  const glaze = lineOf("Glaze Maker"), before = nodes().map(({ id: _, ...rest }) => rest);
  await rate(glaze.id, "wrong");
  paper(fact({ from: "2018" }), "More: Glaze Maker at Quill Kilns since 2018.");
  paper(fact({ name: "Kiln Porter" }), "More: Kiln Porter at Quill Kilns.");
  await run("wide");
  await rate(glaze.id, "right");
  expect(named("Kiln Porter")).toMatchObject({ state: "proposed" });
  expect(named("Glaze Maker")).toMatchObject({ state: "owner_confirmed" });
  expect(nodes()).toHaveLength(before.length);
});

describe("papers", () => {
  it("are counted once each, with their places under them, on the card and in the log", async () => {
    const { link } = addDocument(home, { name: "cv.txt", text: "Glaze Maker at Quill Kilns.\nAlso Glaze Maker for Quill Kilns." }, tick());
    suggest(home, { source: `${link}#line=1`, change: fact(), passage: "Glaze Maker at Quill Kilns.", place: "line 1" }, tick());
    suggest(home, { source: `${link}#line=2`, change: fact(), passage: "Also Glaze Maker for Quill Kilns.", place: "line 2" }, tick());
    paper(fact(), "Second: Glaze Maker at Quill Kilns.", "second.txt");
    await run();
    const line = lineOf("Glaze Maker"), card = read((db) => judgeHand(db, { fewest: 1 })).lines[0]!;
    expect(line.sources).toBe(2);
    for (const list of [line.sourcesList, card.sourcesList]) {
      expect(list).toHaveLength(2);
      expect(list[0]).toMatchObject({ title: "cv.txt", place: "line 1", more: [{ title: "cv.txt", place: "line 2", passage: "Also Glaze Maker for Quill Kilns." }] });
      expect(list[1]!.more).toBeUndefined();
    }
  });
});

describe("a refused right", () => {
  it("leaves the old rating of a line that was kept and then taken out in the log", async () => {
    both();
    await run();
    const [line] = active(), third = paper(fact({ summary: "Ran kilns." }), "Third: Glaze Maker at Quill Kilns, ran kilns.");
    accept(home, [third.id], tick());
    expect(await rate(line!.id, "wrong", "doubled")).toMatchObject({ kept: "confirmed by the owner" });
    takeBack(home, third.id);
    expect(await undoAuto(home, { line: line!.id }, { ...tick(), ...OPEN })).toMatchObject({ undone: [line!.id] });
    const before = everything();
    for (const rating of ["right", "not_sure"] as const) await expect(rate(line!.id, rating)).rejects.toMatchObject({ code: "not_in_use" });
    expect(everything()).toEqual(before);
  });
});

describe("the hand", () => {
  const many = (count: number) => { for (let i = 0; i < count; i += 1) both({ name: `Trial glaze ${i}`, kind: i % 2 ? "project" : "role" }, `-${i}`); };
  const open = () => hand().open;

  it("deals up to twenty, and 18 of 20 right leaves 18 yeses and 2 gone", async () => {
    many(22);
    await run();
    const dealt = hand();
    expect(dealt.lines).toHaveLength(20);
    expect(dealt).toMatchObject({ rated: 0, right: 0 });
    expect(dealt.open).toBeGreaterThanOrEqual(22);
    // The kinds are mixed: the first two are not of one kind.
    expect(new Set(dealt.lines.slice(0, 3).map((line) => line.kind)).size).toBeGreaterThan(1);
    const [no1, no2, ...yes] = dealt.lines;
    for (const line of [no1!, no2!]) await rate(line.id, "wrong");
    for (const line of yes) await rate(line.id, "right");
    expect(hand()).toMatchObject({ rated: 20, right: 18 });
    for (const line of yes) expect(named(line.name)).toMatchObject({ state: "owner_confirmed" });
    await run();
    for (const line of [no1!, no2!]) expect(named(line.name)).toBeUndefined();
  }, 60_000);
  it("has no hand under five lines", async () => {
    both({ kind: "skill", name: "Raku firing", employer: undefined });
    both({ kind: "skill", name: "Slip casting", employer: undefined });
    both({ kind: "skill", name: "Wax resist", employer: undefined });
    both({ kind: "skill", name: "Kiln repair", employer: undefined });
    await run();
    expect(hand()).toEqual({ lines: [], rated: 0, right: 0, open: 4, careful: false });
    both({ kind: "skill", name: "Tile setting", employer: undefined });
    await run();
    expect(hand().lines).toHaveLength(5);
  });
  it("deals the newest pass first, and a line with a rating not again", async () => {
    many(6);
    await run();
    const first = hand().lines.map((line) => line.id);
    both({ name: "Night Stoker" });
    await run();
    expect(hand().lines[0]!.name).toBe("Night Stoker");
    await rate(first[0]!, "not_sure");
    expect(hand().lines.map((line) => line.id)).not.toContain(first[0]);
  });
  it("says what it is, where, when, and from which papers, without a word that is not so", async () => {
    tied();
    many(4);
    both({ name: "Night Stoker", employer: "Gullwing Ferries", from: "2018", to: "2020" });
    await run();
    const { lines } = hand();
    expect(lines.find((line) => line.name === "Night Stoker")).toMatchObject({
      kind: "role", employer: "Gullwing Ferries", when: "2018 to 2020", level: "careful", pass: 1, made: true, ends: null, link: expect.stringMatching(/^sosia:fact\//),
      sourcesList: [{ title: "one-Night Stoker.txt", passage: "One says: Night Stoker at Gullwing Ferries." }, { title: "two-Night Stoker.txt" }],
    });
    expect(lines.find((line) => line.kind === "tie")).toMatchObject({ ends: { from: "Glaze Maker", to: "Raku firing", fromKind: "role", toKind: "skill", relation: "uses_skill" }, link: expect.stringMatching(/^sosia:edge\//) });
    expect(lines.find((line) => line.kind === "skill")).toMatchObject({ employer: null, when: null });
  });
  it("leaves out a line whose paper is held, and counts it nowhere", async () => {
    many(6);
    const [one] = both({ name: "Cobalt-marker", employer: "Marker-house" });
    await run();
    const line = lineOf("Cobalt-marker"), all = open();
    await rate(line.id, "not_sure");
    expect(read(readLessons).map((lesson) => lesson.id)).toEqual([line.id]);
    await back(line.id);
    expect(open()).toBe(all);
    holdPaper(home, one.doc);
    expect(JSON.stringify(hand())).not.toMatch(/marker/i);
    expect(open()).toBeLessThan(all);
    releasePaper(home, one.doc);
    await rate(line.id, "not_sure");
    holdPaper(home, one.doc);
    expect(read(readLessons)).toEqual([]);
    expect(hand()).toMatchObject({ rated: 0 });
  });
  it("leaves out a line that a paper denies since", async () => {
    many(6);
    const [, two] = both({ kind: "project", name: "Kiln Controller" });
    await run();
    expect(hand().lines.map((line) => line.name)).toContain("Kiln Controller");
    suggest(home, { source: two.link, change: { do: "evidence", kind: "project", name: "Kiln Controller", stance: "denies" }, passage: "Two says: Kiln Controller at Quill Kilns." }, tick());
    expect(hand().lines.map((line) => line.name)).not.toContain("Kiln Controller");
  });
  it("leaves out what has the owner's yes or no already", async () => {
    many(7);
    await run();
    const [first] = hand().lines, node = named(first!.name)!;
    sayYesToFact(home, node.id, tick());
    expect(hand().lines.map((line) => line.id)).not.toContain(first!.id);
  });
  it("speaks for careful only from 20 judged lines at wide, and under nine in ten right", async () => {
    setAuto(home, { level: "wide" }, OPEN);
    many(22);
    await run("wide");
    const { lines } = hand();
    for (const [i, line] of lines.slice(0, 19).entries()) await rate(line.id, i < 3 ? "wrong" : "right");
    expect(hand()).toMatchObject({ careful: false });
    await rate(lines[19]!.id, "not_sure");
    expect(hand()).toMatchObject({ careful: false });
    await rate(lines[19]!.id, "right");
    expect(hand()).toMatchObject({ careful: true });
    setAuto(home, { level: "careful" }, OPEN);
    expect(hand()).toMatchObject({ careful: false });
    setAuto(home, { level: "wide" }, OPEN);
    await rate(lines[0]!.id, "right");
    expect(hand()).toMatchObject({ careful: false });
  }, 60_000);
  it("never changes the level, whatever the tally", async () => {
    setAuto(home, { level: "wide" }, OPEN);
    many(6);
    await run("wide");
    for (const line of hand().lines) await rate(line.id, "wrong");
    expect(read((db) => autoSettings(db, OPEN))).toEqual({ enabled: true, level: "wide" });
  });
});

describe("lessons", () => {
  const MARK = "marblewort";
  it("hold ids and no name, and are on disk only when asked for, for the owner only", async () => {
    both({ name: `${MARK} Keeper`, employer: `${MARK} Works` });
    await run();
    const line = lineOf(`${MARK} Keeper`);
    await rate(line.id, "wrong", "says_too_much");
    expect(fs.readdirSync(home).some((file) => /lesson/i.test(file))).toBe(false);
    expect(read(readLessons)).toEqual([{ id: line.id, line_kind: "role", sources_count: 2, level: "careful", rule_version: expect.any(String), rating: "wrong", reason: "says_too_much" }]);
    const made = writeLessons(home);
    expect(made).toEqual({ file: path.join(home, LESSONS_FILE), lessons: 1 });
    expect(fs.statSync(made.file).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(made.file, "utf8").toLowerCase()).not.toContain(MARK);
    expect(JSON.stringify(rows("SELECT * FROM auto_ratings")).toLowerCase()).not.toContain(MARK);
  });
  it("lose the lines of a forgotten paper, and the file is written anew", async () => {
    const [one, two] = both(), _other = both({ name: "Kiln Porter" });
    await run();
    await rate(lineOf("Glaze Maker").id, "wrong");
    const stays = lineOf("Kiln Porter").id;
    await rate(stays, "right");
    const { file } = writeLessons(home);
    forget(home, one.link, tick());
    forget(home, two.link, tick());
    expect(read(readLessons).map((lesson) => lesson.id)).toEqual([stays]);
    expect(fs.readFileSync(file, "utf8").trim().split("\n").map((text) => JSON.parse(text).id)).toEqual([stays]);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });
  it("are not made by a forget when nobody asked for them", async () => {
    const [one] = both();
    await run();
    await rate(lineOf("Glaze Maker").id, "right");
    forget(home, one.link, tick());
    expect(fs.existsSync(path.join(home, LESSONS_FILE))).toBe(false);
  });
});

/**
 * Made-up sequences. What must be so is kept here from what the owner did, not read from the code under test:
 * who said yes, what was edited, what was called wrong, and which papers are held.
 */
describe("any order of what the owner can do", () => {
  const random = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const NAMES = ["Glaze Maker", "Raku firing", "Kiln Porter", "Quill Kilns", "Print orders"] as const;
  /** What rests on what, as a reader would say it. */
  const UNDER: Record<string, readonly string[]> = { "Quill Kilns": ["Glaze Maker", "Kiln Porter", "Print orders", "tie"], "Glaze Maker": ["tie"], "Raku firing": ["tie"] };
  const SAID: Record<string, FactOf> = { "Glaze Maker": {}, "Kiln Porter": { name: "Kiln Porter" }, "Print orders": { kind: "project", name: "Print orders" }, "Raku firing": { kind: "skill", name: "Raku firing", employer: undefined }, "Quill Kilns": { kind: "employer", name: "Quill Kilns", employer: undefined } };

  async function play(seed: number, steps: number): Promise<void> {
    const next = random(seed), pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
    // In half of them the employer has a line of its own, and a project; the job has a year in some.
    const shopped = next() < 0.5, employer = shopped ? both(SAID["Quill Kilns"]) : [], orders = shopped ? both(SAID["Print orders"]) : [];
    const papers = tied(), porter = both({ name: "Kiln Porter", ...(next() < 0.5 ? { from: "2018" } : {}) });
    const of: Record<string, Paper[]> = { "Glaze Maker": papers.role, "Raku firing": papers.skill, tie: papers.tie, "Kiln Porter": porter, "Quill Kilns": employer, "Print orders": orders };
    const all = Object.values(of).flat(), gone = new Set<string>(), held = new Set<string>();
    /** The owner's own yes and mark, by name; what they called right and wrong, by line. */
    const yes = new Set<string>(), marked = new Set<string>(), right = new Map<number, string>(), wrong = new Map<number, string>();
    /** What went out with a wrong one, and what the log's own undo took out: no pass brings either back by itself. */
    const along = new Set<string>();
    /** Lines that only added papers to what was there: a wrong one leaves it. */
    const stayed = new Set<number>();
    /** A third paper on the job, which the owner said yes to on its own. */
    let third: Paper | null = null, saidThird = false;
    /** A forget under that later yes: taking the later one back brings the earlier yes with it, as for any two yeses. */
    let yesBelow = false;
    const trail: string[] = [];
    /** How many papers a line had counts anew once one is forgotten. */
    const settled = (all: ReturnType<typeof meaning>) => (gone.size ? plain(all) : all);
    const say = (text: string) => `seed ${seed}: ${trail.join(" > ")} | ${text}`;
    await run(pick(["careful", "wide"] as const));

    const tieThere = () => rows("SELECT 1 FROM career_edges WHERE relation = 'uses_skill' AND invalidated_at IS NULL").length > 0;
    const there = (name: string) => (name === "tie" ? tieThere() : named(name) !== undefined);
    /** Whether the owner said yes to it or changed it, by what they did here. */
    const owns = (name: string) => yes.has(name) || marked.has(name) || [...right.values()].includes(name) || (saidThird && name === "Glaze Maker");
    const nameOfLine = (id: number): string => {
      const sug = rows("SELECT suggestion_id AS id FROM auto_accept_suggestions WHERE accept_id = ?", id).map((row) => Number(row.id));
      return Object.keys(of).find((name) => of[name]!.some((one) => sug.includes(one.id))) ?? "forgotten";
    };
    /** Does it, or finds that nothing at all was changed. */
    const attempt = async (what: string, work: () => unknown): Promise<boolean> => {
      trail.push(what);
      const before = everything();
      try { await work(); return true; } catch (error) {
        trail.push(`(${(error as Error).message})`);
        expect(everything(), say("a refusal changed something")).toEqual(before);
        return false;
      }
    };
    /** The owner's own yes to the job puts it and its employer on file, whatever they called wrong. */
    const ownersWay = () => { for (const one of ["Glaze Maker", "Quill Kilns"]) { along.delete(one); for (const [line, about] of wrong) if (about === one) stayed.add(line); } };
    /** A wrong one taken back in brings what went with it. */
    const broughtBack = (id: number, name: string) => { if (wrong.has(id)) for (const one of [name, ...(UNDER[name] ?? [])]) along.delete(one); };
    const check = () => {
      for (const name of yes) expect(named(name), say(`${name} lost the owner's yes`)).toMatchObject({ state: "owner_confirmed" });
      if (saidThird) expect(named("Glaze Maker"), say("the yes to the third paper is lost")).toMatchObject({ state: "owner_confirmed" });
      for (const name of marked) expect(rows("SELECT attributes FROM career_nodes WHERE name = ?", name)[0]?.attributes ?? "", say(`${name} lost the owner's mark`)).toContain("outside");
      const confirmed = nodes().filter((node) => node.state === "owner_confirmed").map((node) => String(node.name));
      for (const name of confirmed) expect(yes.has(name) || [...right.values()].includes(name) || ((saidThird || yesBelow) && name === "Glaze Maker"), say(`${name} has a yes nobody gave`)).toBe(true);
      if (!gone.size) for (const name of right.values()) if (name !== "tie") expect(confirmed, say(`${name} was called right`)).toContain(name);
      expect(rows("SELECT o.node_id FROM owner_yes o JOIN career_nodes n ON n.id = o.node_id WHERE n.confirmation_state <> 'owner_confirmed'"), say("a yes without a confirmed fact")).toEqual([]);
      for (const name of along) expect(there(name), say(`${name} went out and came back by itself`)).toBe(false);
      for (const [id, name] of wrong) if (!stayed.has(id) && name !== "tie" && !yes.has(name) && !marked.has(name) && !(saidThird && name === "Glaze Maker") && rows("SELECT state FROM auto_accepts WHERE id = ?", id)[0]?.state === "undone") expect(named(name), say(`${name} came back after wrong`)).toBeUndefined();
      expect(rows("PRAGMA foreign_key_check"), say("a row that hangs")).toEqual([]);
      expect(rows("SELECT link FROM find_index WHERE link LIKE 'sosia:evidence/%' AND CAST(substr(link, 16) AS INTEGER) NOT IN (SELECT id FROM career_evidence)"), say("the index names what is gone")).toEqual([]);
      const dealt = hand(), lessons = read(readLessons);
      for (const id of [...dealt.lines.map((line) => line.id), ...lessons.map((lesson) => lesson.id)]) {
        const sug = rows("SELECT s.from_source AS link FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id = ?", id);
        expect(sug.some((row) => held.has(String(row.link).split("#")[0]!)), say("a held line is shown")).toBe(false);
      }
      expect(dealt.right, say("more right than judged")).toBeLessThanOrEqual(dealt.rated);
    };

    /** Steps that belong together and that chance alone seldom deals: what the reviews found was always one of these. */
    interface Move { what: number; of?: string; dated?: boolean; level?: AutoLevel }
    const RIGHT = 0.01, WRONG = 0.2, THIRD = 0.61, PAPER = 0.79;
    const plots: ReadonlyArray<() => Move[]> = [
      // Another yes first, then right, then that other yes back.
      () => [{ what: THIRD }, { what: RIGHT, of: "Glaze Maker" }, { what: THIRD }],
      // A later pass at another level adds a paper, and then it is wrong.
      () => { const of = pick(["Glaze Maker", "Kiln Porter"]); return [{ what: PAPER, of, dated: false, level: "wide" }, { what: WRONG, of }]; },
    ];
    let plot: Move[] = [];

    check();
    for (let step = 0; step < steps; step += 1) {
      if (!plot.length && next() < 0.2) plot = pick(plots)();
      const move = plot.shift();
      const lines = rows("SELECT id FROM auto_accepts ORDER BY id").map((row) => Number(row.id));
      const about = move?.of && lines.find((line) => nameOfLine(line) === move.of);
      const id = about || (lines.length ? pick(lines) : 0), name = id ? nameOfLine(id) : "", what = move?.what ?? next();
      if (what < 0.5 && !id) continue;
      if (what < 0.16) {
        if (await attempt(`right ${id} ${name}`, () => rate(id, "right"))) { broughtBack(id, name); wrong.delete(id); right.set(id, name); }
      } else if (what < 0.34) {
        const before = meaning(), was = rows("SELECT rating FROM auto_ratings WHERE accept_id = ?", id)[0]?.rating, outBefore = new Set(along), wasOut = rows("SELECT state FROM auto_accepts WHERE id = ?", id)[0]?.state === "undone";
        const [card] = read((db) => judgeAgain(db, [id]));
        let said: Awaited<ReturnType<typeof rate>> | undefined;
        if (await attempt(`wrong ${id} ${name}`, async () => { said = await rate(id, "wrong"); })) {
          const { kept } = said!;
          if (card) expect([kept ?? null, kept ? 0 : said!.under ?? 0], say("the card did not say what wrong would do")).toEqual([card.keeps, kept ? 0 : card.under]);
          right.delete(id); wrong.set(id, name);
          if (!was) {
            const mine = [name, ...(UNDER[name] ?? [])].filter(owns);
            if (kept !== undefined) {
              // After a forget, a yes or a mark may be there that the forget left.
              if (!gone.size) expect(mine, say(`kept (${kept}) for nothing the owner did`)).not.toEqual([]);
              if (!owns(name) && mine.length) expect(kept, say("the reason names the line itself")).toMatch(/under it/);
            } else if (!said!.stays) {
              expect(mine, say("what the owner said yes to or changed went out")).toEqual([]);
              for (const one of [name, ...(UNDER[name] ?? [])]) { expect(there(one), say(`${one} is still there`)).toBe(false); if (one !== name) along.add(one); }
            }
          }
          if (said!.stays) stayed.add(id);
          else if (!wasOut) stayed.delete(id);
          if (!was && !plot.length && next() < 0.4 && SAID[name]) {
            // Papers that say the same, with a year and without, and passes over them.
            plot = [{ what: PAPER, of: name, dated: true, level: "wide" }, { what: PAPER, of: name, dated: false, level: "wide" }];
          } else if (!was && next() < 0.8) {
            let left = -1;
            expect(await attempt(`back ${id}`, async () => { ({ left } = await back(id)); }), say("a wrong that was just given cannot be undone")).toBe(true);
            wrong.delete(id);
            along.clear();
            for (const one of outBefore) along.add(one);
            // Whatever is held: it was so before too, and is so again.
            expect(left, say("something stayed out")).toBe(0);
            expect(settled(meaning()), say(`undo of wrong is not what was there${kept ? ` (kept: ${kept})` : ""}`)).toEqual(settled(before));
          }
        }
      } else if (what < 0.4) {
        if (await attempt(`not sure ${id} ${name}`, () => rate(id, "not_sure"))) { broughtBack(id, name); right.delete(id); wrong.delete(id); }
      } else if (what < 0.5) {
        if (await attempt(`back ${id} ${name}`, () => back(id))) { broughtBack(id, name); right.delete(id); wrong.delete(id); }
      } else if (what < 0.58) {
        const which = pick(NAMES), node = named(which);
        if (node && await attempt(`yes ${which}`, () => sayYesToFact(home, Number(node.id), tick()))) yes.add(which);
      } else if (what < 0.6) {
        // Two writers at once: each answer counts, one after the other.
        const two = pick(lines), other = nameOfLine(two), first = pick(["right", "not_sure"] as const), second = pick(["right", "not_sure"] as const);
        trail.push(`at once: ${first} ${id} ${name}, ${second} ${two} ${other}`);
        const answers = await Promise.allSettled([rate(id, first), rate(two, second)]);
        for (const [i, [line, about, rating]] of ([[id, name, first], [two, other, second]] as const).entries()) if (answers[i]!.status === "fulfilled") {
          broughtBack(line, about); wrong.delete(line); right.delete(line);
          if (rating === "right") right.set(line, about);
        }
      } else if (what < 0.615) {
        if (saidThird && third) { if (await attempt("third paper back", () => takeBack(home, third!.id))) saidThird = false; }
        else if (!third) {
          trail.push("third paper");
          const change = fact({ summary: "Ran every kiln." }), { link, id: doc } = addDocument(home, { name: "third.txt", text: "Third says: Glaze Maker at Quill Kilns, ran every kiln." }, tick());
          if (suggest(home, { source: link, change, passage: "Third says: Glaze Maker at Quill Kilns, ran every kiln." }, tick()) === "added") {
            third = { doc, link, id: last("suggestions") };
            if (await attempt("yes to it", () => accept(home, [third!.id], tick()))) { saidThird = true; ownersWay(); }
          }
        } else if (await attempt("yes to it", () => accept(home, [third!.id], tick()))) { saidThird = true; ownersWay(); }
      } else if (what < 0.64) {
        const node = named("Raku firing");
        if (node && await attempt("mark Raku firing", () => sayOfFact(home, Number(node.id), { life: "outside" }, tick()))) marked.add("Raku firing");
      } else if (what < 0.7) {
        if (id) await attempt(`undo ${id} ${name}`, () => undoAuto(home, { line: id }, { ...tick(), ...OPEN }));
      } else if (what < 0.77) {
        if (id) { await attempt(`again ${id} ${name}`, () => takeAgain(home, { line: id }, { ...tick(), ...OPEN })); along.delete(name); along.delete("Quill Kilns"); }
      } else if (what < 0.81) {
        // Another paper that says one of them, with a year or without, and a pass over it.
        const which = move?.of ?? pick(NAMES.filter((one) => of[one]!.length)), dated = (which === "Glaze Maker" || which === "Kiln Porter" || which === "Print orders") && (move?.dated ?? next() < 0.5);
        const text = `Paper ${step} says: ${which} at Quill Kilns${dated ? " since 2018" : ""}.`, { id: doc, link } = addDocument(home, { name: `more-${step}.txt`, text }, tick());
        trail.push(`paper: ${which}${dated ? " 2018" : ""} ${link}`);
        if (suggest(home, { source: link, change: fact({ ...SAID[which], ...(dated ? { from: "2018" } : {}) }), passage: text }, tick()) === "added") { const one = { doc, link, id: last("suggestions") }; of[which]!.push(one); all.push(one); }
        await attempt("pass", () => run(move?.level ?? pick(["careful", "wide"] as const)));
      } else if (what < 0.86) {
        await attempt("pass", () => run(pick(["careful", "wide"] as const)));
      } else if (what < 0.95) {
        const one = pick(all.filter((each) => !gone.has(each.link)));
        if (held.has(one.link)) { if (await attempt(`let go ${one.link}`, () => releasePaper(home, one.doc))) held.delete(one.link); }
        else if (await attempt(`hold ${one.link}`, () => holdPaper(home, one.doc))) held.add(one.link);
      } else if (gone.size < 2) {
        const one = pick(all.filter((each) => !gone.has(each.link)));
        trail.push(`forget ${one.link}`);
        /** Whether the thing rests on this paper: one that only waits beside it takes nothing with it. */
        const restsOnIt = new Set(NAMES.filter((name) => named(name) && rows("SELECT 1 FROM career_evidence WHERE target = ? AND source = ?", `node:${named(name)!.id}`, one.link).length));
        if (saidThird && of["Glaze Maker"]!.includes(one) && (yes.has("Glaze Maker") || [...right.values()].includes("Glaze Maker"))) yesBelow = true;
        forget(home, one.link, tick());
        gone.add(one.link); held.delete(one.link);
        // A yes covers the fact as it stood: forgetting a paper of it takes the yes too, as it always did.
        for (const [about, list] of Object.entries(of)) if (list.includes(one) && (about === "tie" || restsOnIt.has(about as (typeof NAMES)[number]))) { yes.delete(about); for (const [line, name] of right) if (name === about) right.delete(line); if (!named(about)) marked.delete(about); }
        // An employer that only its jobs name has their papers, and its yes goes with one of them, unless other words of the owner stand behind it.
        if (!shopped && restsOnIt.has("Quill Kilns") && !saidThird) yes.delete("Quill Kilns");
        if (!named("Raku firing")) { yes.delete("Raku firing"); marked.delete("Raku firing"); }
        for (const kept of [right, wrong]) for (const line of kept.keys()) if (!rows("SELECT 1 FROM auto_accepts WHERE id = ?", line).length) kept.delete(line);
      }
      check();
    }
    fs.rmSync(home, { recursive: true, force: true });
  }

  const SEEDS = Number(process.env.RATE_SEEDS ?? 24), FROM = Number(process.env.RATE_FROM ?? 1);
  for (let part = 0; part < 4; part += 1) {
    it(`holds, part ${part + 1} of 4`, async () => {
      for (let seed = FROM + part; seed < FROM + SEEDS; seed += 4) {
        home = path.join(root, `twin-${seed}`);
        const db = createTwin(twinDbPath(home), "own");
        setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
        db.close();
        await play(seed, 14);
      }
    }, 600_000);
  }
});

it("has the ratings and reasons of the format", () => {
  expect(AUTO_RATINGS).toEqual(["right", "wrong", "not_sure"]);
  expect(AUTO_REASONS).toEqual(["wrong_date", "wrong_employer", "not_me", "doubled", "says_too_much", "other"]);
});
