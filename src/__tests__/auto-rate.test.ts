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
  it("leaves 'Print orders' as the owner made it after they changed its year", async () => {
    both({ kind: "project", name: "Print orders", from: "2019" });
    await run();
    paper(fact({ kind: "project", name: "Print orders", from: "2018" }), "Print orders at Quill Kilns since 2018.");
    const card = read((db) => careerCards(db).cards.flatMap((one) => one.lines).find((one) => one.name === "Print orders")!);
    const [question] = read((db) => conflictsOf(db, card));
    expect(question!.kind).toBe("dates");
    const choice = question!.choices.find((one) => one.choice.startsWith("s"))!.choice;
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
  it("cannot be taken back while its paper is held: it says so, and everything is as it was", async () => {
    const [one] = both();
    await run();
    const [line] = active();
    await rate(line!.id, "wrong");
    holdPaper(home, one.doc);
    const before = everything();
    await expect(back(line!.id)).rejects.toThrow(/held|one source/);
    expect(everything()).toEqual(before);
    releasePaper(home, one.doc);
    await back(line!.id);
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
    expect(hand()).toEqual({ lines: [], rated: 0, right: 0, open: 4 });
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
  const NAMES = ["Glaze Maker", "Raku firing", "Kiln Porter"] as const;

  async function play(seed: number, steps: number): Promise<void> {
    const next = random(seed), pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
    const papers = tied(), porter = both({ name: "Kiln Porter" });
    const of: Record<string, Paper[]> = { "Glaze Maker": papers.role, "Raku firing": papers.skill, tie: papers.tie, "Kiln Porter": porter };
    const all = Object.values(of).flat(), gone = new Set<string>(), held = new Set<string>();
    /** The owner's own yes and mark, by name; what they called right and wrong, by line. */
    const yes = new Set<string>(), marked = new Set<string>(), right = new Map<number, string>(), wrong = new Map<number, string>();
    const borrowed = new Set<string>();
    /** A third paper on the job, which the owner said yes to on its own. */
    let third: Paper | null = null, saidThird = false;
    const trail: string[] = [];
    /** How many papers a line had counts anew once one is forgotten. */
    const settled = (all: ReturnType<typeof meaning>) => (gone.size ? plain(all) : all);
    const say = (text: string) => `seed ${seed}: ${trail.join(" > ")} | ${text}`;
    await run();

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
    const check = () => {
      for (const name of yes) expect(named(name), say(`${name} lost the owner's yes`)).toMatchObject({ state: "owner_confirmed" });
      if (saidThird) expect(named("Glaze Maker"), say("the yes to the third paper is lost")).toMatchObject({ state: "owner_confirmed" });
      for (const name of marked) expect(rows("SELECT attributes FROM career_nodes WHERE name = ?", name)[0]?.attributes ?? "", say(`${name} lost the owner's mark`)).toContain("outside");
      const confirmed = nodes().filter((node) => node.state === "owner_confirmed").map((node) => String(node.name));
      for (const name of confirmed) expect(yes.has(name) || [...right.values()].includes(name) || (saidThird && name === "Glaze Maker"), say(`${name} has a yes nobody gave`)).toBe(true);
      if (!gone.size) for (const name of right.values()) if (name !== "tie" && !borrowed.has(name)) expect(confirmed, say(`${name} was called right`)).toContain(name);
      expect(rows("SELECT o.node_id FROM owner_yes o JOIN career_nodes n ON n.id = o.node_id WHERE n.confirmation_state <> 'owner_confirmed'"), say("a yes without a confirmed fact")).toEqual([]);
      for (const [id, name] of wrong) if (name !== "tie" && !yes.has(name) && !marked.has(name) && !(saidThird && name === "Glaze Maker") && rows("SELECT state FROM auto_accepts WHERE id = ?", id)[0]?.state === "undone") expect(named(name), say(`${name} came back after wrong`)).toBeUndefined();
      expect(rows("PRAGMA foreign_key_check"), say("a row that hangs")).toEqual([]);
      expect(rows("SELECT link FROM find_index WHERE link LIKE 'sosia:evidence/%' AND CAST(substr(link, 16) AS INTEGER) NOT IN (SELECT id FROM career_evidence)"), say("the index names what is gone")).toEqual([]);
      const dealt = hand(), lessons = read(readLessons);
      for (const id of [...dealt.lines.map((line) => line.id), ...lessons.map((lesson) => lesson.id)]) {
        const sug = rows("SELECT s.from_source AS link FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id = ?", id);
        expect(sug.some((row) => held.has(String(row.link).split("#")[0]!)), say("a held line is shown")).toBe(false);
      }
      expect(dealt.right, say("more right than judged")).toBeLessThanOrEqual(dealt.rated);
    };

    check();
    for (let step = 0; step < steps; step += 1) {
      const lines = rows("SELECT id FROM auto_accepts ORDER BY id").map((row) => Number(row.id));
      const id = lines.length ? pick(lines) : 0, name = id ? nameOfLine(id) : "", what = next();
      if (what < 0.5 && !id) continue;
      if (what < 0.16) {
        // On what has the owner's yes already it adds no second one, so that yes taken back is the only one.
        const had = named(name)?.state === "owner_confirmed" && ![...right.values()].includes(name);
        if (await attempt(`right ${id} ${name}`, () => rate(id, "right"))) { wrong.delete(id); right.set(id, name); if (had) borrowed.add(name); }
      } else if (what < 0.34) {
        const before = meaning(), had = rows("SELECT rating FROM auto_ratings WHERE accept_id = ?", id)[0]?.rating;
        let kept: string | undefined;
        if (await attempt(`wrong ${id} ${name}`, async () => { kept = (await rate(id, "wrong")).kept; })) {
          right.delete(id); wrong.set(id, name);
          if (!had && next() < 0.6) {
            let left = 0;
            expect(await attempt(`back ${id}`, async () => { ({ left } = await back(id)); }), say("a wrong that was just given cannot be undone")).toBe(true);
            wrong.delete(id);
            // Only a tie whose own paper is held may stay out, and then it is said.
            const tieHeld = papers.tie.some((one) => held.has(one.link));
            if (left) expect(tieHeld, say("something stayed out")).toBe(true);
            else expect(settled(meaning()), say(`undo of wrong is not what was there${kept ? ` (kept: ${kept})` : ""}`)).toEqual(settled(before));
          }
        }
      } else if (what < 0.4) {
        if (await attempt(`not sure ${id} ${name}`, () => rate(id, "not_sure"))) { right.delete(id); wrong.delete(id); }
      } else if (what < 0.5) {
        if (await attempt(`back ${id} ${name}`, () => back(id))) { right.delete(id); wrong.delete(id); }
      } else if (what < 0.58) {
        const which = pick(NAMES), node = named(which);
        if (node && await attempt(`yes ${which}`, () => sayYesToFact(home, Number(node.id), tick()))) yes.add(which);
      } else if (what < 0.615) {
        if (saidThird && third) { if (await attempt("third paper back", () => takeBack(home, third!.id))) saidThird = false; }
        else if (!third) {
          trail.push("third paper");
          const change = fact({ summary: "Ran every kiln." }), { link, id: doc } = addDocument(home, { name: "third.txt", text: "Third says: Glaze Maker at Quill Kilns, ran every kiln." }, tick());
          if (suggest(home, { source: link, change, passage: "Third says: Glaze Maker at Quill Kilns, ran every kiln." }, tick()) === "added") {
            third = { doc, link, id: last("suggestions") };
            if (await attempt("yes to it", () => accept(home, [third!.id], tick()))) saidThird = true;
          }
        } else if (await attempt("yes to it", () => accept(home, [third!.id], tick()))) saidThird = true;
      } else if (what < 0.64) {
        const node = named("Raku firing");
        if (node && await attempt("mark Raku firing", () => sayOfFact(home, Number(node.id), { life: "outside" }, tick()))) marked.add("Raku firing");
      } else if (what < 0.7) {
        if (id) await attempt(`undo ${id} ${name}`, () => undoAuto(home, { line: id }, { ...tick(), ...OPEN }));
      } else if (what < 0.77) {
        if (id) await attempt(`again ${id} ${name}`, () => takeAgain(home, { line: id }, { ...tick(), ...OPEN }));
      } else if (what < 0.85) {
        await attempt("pass", () => run(pick(["careful", "wide"] as const)));
      } else if (what < 0.95) {
        const one = pick(all.filter((each) => !gone.has(each.link)));
        if (held.has(one.link)) { if (await attempt(`let go ${one.link}`, () => releasePaper(home, one.doc))) held.delete(one.link); }
        else if (await attempt(`hold ${one.link}`, () => holdPaper(home, one.doc))) held.add(one.link);
      } else if (gone.size < 2) {
        const one = pick(all.filter((each) => !gone.has(each.link)));
        trail.push(`forget ${one.link}`);
        forget(home, one.link, tick());
        gone.add(one.link); held.delete(one.link);
        // A yes covers the fact as it stood: forgetting a paper of it takes the yes too, as it always did.
        for (const [about, list] of Object.entries(of)) if (list.includes(one)) { yes.delete(about); if (!named(about)) marked.delete(about); }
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
