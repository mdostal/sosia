// What the owner answered and joined while a paper is held later (src/detail-shown.ts, src/written.ts): a year they typed
// or picked and a firm they called the same are their word and stay, an answer, a join or a tie makes nothing else go
// quiet, and what only the held paper says stays back in "Say where" and "These two are one" too. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { type AnswerQuestionInput, answerQuestion, openBetween, openQuestions, takeBackAnswer } from "../card-questions.ts";
import { factsShown } from "../fact-shown.ts";
import { addCareerEvidence, type CareerNodeKind, getCareerNode, linkCareerNodes, listCareerEdges, upsertCareerNode, upsertSkillVersion } from "../graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { joinFacts, undoJoin } from "../join.ts";
import { opened } from "../opened.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { piecesShown } from "../pieces-shown.ts";
import { addDocument, sayWhere, sayWhereUndone, sayYesToFact, suggest, write } from "../record.ts";

const day = (at: string) => ({ now: `2026-${at}T10:00:00.000Z` });
const MADE = day("07-01"), LATER = day("08-01"), ANSWERED = day("09-01");
const SUMMARY = "Kept the kilns warm through every winter";
let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-answers-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function read<T>(work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
  try { return work(db); } finally { db.close(); }
}
interface Paper { id: number; link: string; text: string }
let papers = 0;
const paper = (text: string): Paper => ({ ...addDocument(home, { name: `paper-${(papers += 1)}.txt`, text }, MADE), text });
const attach = (target: { nodeId: number } | { edgeId: number } | { versionId: number }, one: Paper, when = MADE): void =>
  write(home, (db) => void addCareerEvidence(target as never, { sourceKind: "document", source: `${one.link}#line=1`, passage: one.text }, { db, ...when }));
const fact = (kind: CareerNodeKind, name: string, details: object, ...on: Paper[]): number => {
  const id = write(home, (db) => upsertCareerNode({ kind, name, ...details } as never, { db, ...MADE }).id);
  for (const one of on) attach({ nodeId: id }, one);
  return id;
};
const shown = (id: number) => read((db) => { const { summary, validFrom, validTo, attributes } = factsShown(db).node(getCareerNode(id, { db })!); return { summary, from: validFrom, to: validTo, aliases: attributes.aliases }; });
const waits = (one: Paper, kind: "employer" | "role" | "certification", name: string, from?: string, more: object = {}): void =>
  void suggest(home, { source: `${one.link}#line=1`, change: { do: "fact", kind, name, ...(from ? { from } : {}), ...more }, passage: one.text }, MADE);
const question = () => read((db) => openQuestions(db, { limit: 10 })).questions[0]!;
/** Answers what is asked first: with the choice of that label, or as given. Gives back how to undo it. */
const answers = (input: string | Omit<AnswerQuestionInput, "print" | "question">, when = ANSWERED): (() => void) => {
  const q = question(), said = typeof input === "string" ? { choice: q.choices.find((one) => one.label === input)!.choice } : input;
  answerQuestion(home, { print: q.print, question: q.question, ...said } as AnswerQuestionInput, when);
  return () => takeBackAnswer(home, q.print, q.question, when);
};

describe("a year the owner answered", () => {
  /** A firm with a start from one paper, another start from a second one that waits, and a paper with no year. */
  const disputed = (more: object = {}) => {
    const dated = paper("Larkspur Maps, March 1951"), plain = paper("The ledger of Larkspur Maps"), other = paper("Larkspur Maps from 1957");
    const id = fact("employer", "Larkspur Maps", { validFrom: "1951-03", ...more }, dated, plain);
    waits(other, "employer", "Larkspur Maps", "1957");
    return { id, dated, plain, other };
  };

  it.each([["typed", { dates: { from: "1949" } }, "1949"], ["picked, the one on file", "1951-03", "1951-03"], ["picked, the other one", "1957", "1957"]] as const)("is their word and stays when a paper is held: %s", (_how, said, year) => {
    const { id, dated, other } = disputed();
    answers(said as never);
    expect(shown(id).from).toBe(year);
    for (const one of [dated, other]) {
      holdPaper(home, one.id);
      expect(shown(id).from, one.text).toBe(year);
      expect(read((db) => piecesShown(db).piece(id))?.from).toBe(year);
      expect(read((db) => opened(db, id))?.fact.from).toBe(year);
      releasePaper(home, one.id);
    }
  });

  it("stays on the fact it was joined into, and not once it is taken back", () => {
    const { id, dated } = disputed(), back = answers({ dates: { from: "1949" } });
    const keep = fact("employer", "Larkspur Mapmakers", {}, paper("The ledger of Larkspur Mapmakers"));
    const { join } = joinFacts(home, keep, id, { now: new Date(day("10-01").now) });
    holdPaper(home, dated.id);
    expect(shown(keep).from).toBe("1949");
    undoJoin(home, join, { now: new Date(day("10-02").now) });
    expect(shown(id).from).toBe("1949");
    back();
    expect(shown(id).from, "what it puts back only the held paper says").toBeNull();
    releasePaper(home, dated.id);
    expect(shown(id).from).toBe("1951-03");
  });

  it("covers the end it is about and no other", () => {
    const dated = paper("Larkspur Maps, March 1951 to August 1963"), id = fact("employer", "Larkspur Maps", { validFrom: "1951-03", validTo: "1963-08", summary: SUMMARY }, dated, paper("The ledger of Larkspur Maps"));
    waits(paper("Larkspur Maps from 1957"), "employer", "Larkspur Maps", "1957");
    answers("1957");
    holdPaper(home, dated.id);
    expect(shown(id)).toMatchObject({ from: "1957", to: null, summary: null });
  });
});

describe("nothing else goes quiet", () => {
  const SAID = { validFrom: "1951-03", validTo: "1963-08", summary: SUMMARY }, ALL = { from: "1951-03", to: "1963-08", summary: SUMMARY };
  /** On file before a paper with the same words came, which is then held. */
  const before = (kind: CareerNodeKind = "employer") => {
    const late = paper(`Larkspur Maps, March 1951 to August 1963: ${SUMMARY}`), id = fact(kind, "Larkspur Maps", SAID, paper("The ledger of Larkspur Maps"));
    attach({ nodeId: id }, late, LATER);
    return { id, late };
  };

  it("when the owner answers a question, and when they take the answer back", () => {
    const { id, late } = before();
    waits(paper("Larkspur Maps from 1957"), "employer", "Larkspur Maps", "1957");
    const back = answers("1957");
    holdPaper(home, late.id);
    expect(shown(id)).toMatchObject({ ...ALL, from: "1957" });
    back();
    expect(shown(id)).toMatchObject(ALL);
  });

  it("when two answers follow each other", () => {
    const late = paper(`Gullwing Ferries, March 1951 to August 1963: ${SUMMARY}`), id = fact("employer", "Gullwing Ferries", SAID, paper("The ledger of Gullwing Ferries"));
    attach({ nodeId: id }, late, LATER);
    waits(paper("Gullwing Ferries from 1957"), "employer", "Gullwing Ferries", "1957");
    waits(paper("Gullwing Ferry Co"), "employer", "Gullwing Ferry Co");
    const first = question().kind;
    answers(first === "dates" ? "1957" : { choice: "same" }, day("09-01"));
    const second = question().kind;
    expect(new Set([first, second])).toEqual(new Set(["dates", "employer_spelling"]));
    answers(second === "dates" ? "1957" : { choice: "same" }, day("09-02"));
    holdPaper(home, late.id);
    expect(shown(id)).toMatchObject({ ...ALL, from: "1957" });
  });

  it("what a yes covered is covered again after an answer that was taken back", () => {
    const dated = paper("Larkspur Maps, March 1951"), id = fact("employer", "Larkspur Maps", { validFrom: "1951-03" }, dated, paper("The ledger of Larkspur Maps"));
    sayYesToFact(home, id, LATER);
    waits(paper("Larkspur Maps from 1957"), "employer", "Larkspur Maps", "1957");
    const was = read((db) => db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(id));
    answers("1957")();
    expect(read((db) => db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(id))).toEqual(was);
    holdPaper(home, dated.id);
    expect(shown(id).from).toBe("1951-03");
  });

  it("when another one is joined into it and fills a date, nor when that is undone", () => {
    const late = paper(`Larkspur Maps, March 1951: ${SUMMARY}`), id = fact("employer", "Larkspur Maps", { validFrom: "1951-03", summary: SUMMARY }, paper("The ledger of Larkspur Maps"));
    attach({ nodeId: id }, late, LATER);
    const drop = fact("employer", "Larkspur Mapmakers", { validTo: "1963" }, paper("Larkspur Mapmakers until 1963"));
    const { join } = joinFacts(home, id, drop, { now: new Date(ANSWERED.now) });
    holdPaper(home, late.id);
    expect(shown(id)).toMatchObject({ from: "1951-03", to: "1963", summary: SUMMARY });
    undoJoin(home, join);
    expect(shown(id)).toMatchObject({ from: "1951-03", to: null, summary: SUMMARY });
  });

  it("when a tie is said again, comes over with a join, or a join gives it the yes", () => {
    const why = { validFrom: "1951-03", rationale: "The maps were printed with this very press" };
    const firm = fact("employer", "Larkspur Maps", {}, paper("The ledger of Larkspur Maps")), late = paper("Press work at Larkspur Maps, March 1951: the maps were printed with this very press");
    const tie = (skill: number) => {
      const id = write(home, (db) => linkCareerNodes({ fromId: firm, toId: skill, relation: "uses_skill", ...why }, { db, ...MADE }).id);
      attach({ edgeId: id }, paper(`At Larkspur Maps, number ${id}`));
      return id;
    };
    const seen = (skill: number) => read((db) => { const edge = listCareerEdges({ nodeId: skill }, { db }).find((one) => one.fromId === firm && !one.invalidatedAt)!, { validFrom, rationale } = factsShown(db).edge(edge); return { validFrom, rationale }; });
    const skill = fact("skill", "Presswork", {}, paper("Presswork")), said = tie(skill);
    attach({ edgeId: said }, late, LATER);
    holdPaper(home, late.id);
    expect(seen(skill)).toEqual(why);
    const { suggestions } = sayWhere(home, skill, firm, ANSWERED);
    expect(seen(skill), "the owner's yes takes nothing away").toEqual(why);
    sayWhereUndone(home, suggestions);
    expect(seen(skill)).toEqual(why);

    const other = fact("skill", "Press work", {}, paper("Press work")), keep = fact("skill", "Press working", {}, paper("Press working"));
    releasePaper(home, late.id);
    attach({ edgeId: tie(other) }, late, LATER);
    joinFacts(home, keep, other, { now: new Date(ANSWERED.now) });
    holdPaper(home, late.id);
    expect(seen(keep), "a tie that came over").toEqual(why);
  });

  it("when a version gets its end from another one", () => {
    const late = paper("Presswork 4, March 1951"), skill = fact("skill", "Presswork", {}, paper("Presswork")), other = fact("skill", "Press work", {}, paper("Press work"));
    const make = (of: number, more: object) => write(home, (db) => upsertSkillVersion({ skillId: of, version: "4", ...more }, { db, ...MADE }).id);
    const kept = make(skill, { start: "1951-03" });
    make(other, { end: "1963" });
    attach({ versionId: kept }, paper("Presswork 4"));
    attach({ versionId: kept }, late, LATER);
    joinFacts(home, skill, other, { now: new Date(ANSWERED.now), sameName: true });
    holdPaper(home, late.id);
    const row = read((db) => db.prepare("SELECT id, start, end FROM career_skill_versions WHERE id = ?").get(kept)) as { id: number; start: string; end: string };
    expect(row.start).toBe("1951-03");
    expect(read((db) => factsShown(db).version(row)).start).toBe("1951-03");
  });
});

describe("one firm", () => {
  it("the spellings they called the same stay theirs, and go with the answer", () => {
    const first = paper("Gullwing Ferries"), second = paper("Gullwing Ferry Co"), id = fact("employer", "Gullwing Ferries", {}, first);
    waits(second, "employer", "Gullwing Ferry Co");
    const back = answers({ choice: "same" });
    expect(shown(id).aliases).toEqual(["Gullwing Ferry Co"]);
    attach({ nodeId: id }, second, LATER);
    holdPaper(home, second.id);
    expect(shown(id).aliases).toEqual(["Gullwing Ferry Co"]);
    back();
    expect(shown(id).aliases).toBeUndefined();
  });

  it("an alias nobody said yes to stays back", () => {
    const secret = paper("Zorvani Ferry Co"), id = fact("employer", "Gullwing Ferries", { attributes: { aliases: ["Zorvani Ferry Co"] } }, paper("Gullwing Ferries"), secret), second = paper("Gullwing Ferry Co");
    waits(second, "employer", "Gullwing Ferry Co");
    answers({ choice: "same" });
    holdPaper(home, secret.id);
    expect(shown(id).aliases).toEqual(["Gullwing Ferry Co"]);
  });
});

describe("Say where, and These two are one", () => {
  it("leave out a year only a held paper gives, and no other", () => {
    const open = paper("Printer at the press, 1951 to 1957"), dated = paper("Binder, 1961 to 1963"), no = paper("A card that names no year");
    const printer = fact("role", "Printer", { validFrom: "1951", validTo: "1957" }, open, no), binder = fact("role", "Binder", { validFrom: "1961", validTo: "1963" }, paper("Binder"), dated);
    for (const one of [dated, no]) holdPaper(home, one.id);
    const years = (id: number) => read((db) => { const { from, to } = piecesShown(db).piece(id)!; return [from, to]; });
    expect(years(printer), "an open paper says it").toEqual(["1951", "1957"]);
    expect(years(binder)).toEqual([null, null]);
  });

  it("the name that stays is the one the owner chose, and the join undone takes it back", () => {
    const own = paper("The ledger of Larkspur Maps"), keep = fact("employer", "Larkspur Maps", {}, own), drop = fact("employer", "Harrow Atlases", {}, paper("Atlases drawn for Harrow Atlases"));
    const { join } = joinFacts(home, keep, drop);
    holdPaper(home, own.id);
    expect(read((db) => opened(db, keep))?.fact.name).toBe("Larkspur Maps");
    undoJoin(home, join);
    expect(read((db) => opened(db, keep))).toBeNull();
    expect(read((db) => opened(db, drop))?.fact.name).toBe("Harrow Atlases");
  });
});

it("an end that was open and has a year only a held paper gives is open still", () => {
  const dated = paper("Larkspur Maps until 1963"), id = fact("employer", "Larkspur Maps", { validTo: "1963" }, paper("Larkspur Maps"), dated);
  waits(paper("Larkspur Maps to 1957"), "employer", "Larkspur Maps", undefined, { to: "1957" });
  waits(paper("Larkspur Maps to 1959"), "employer", "Larkspur Maps", undefined, { to: "1959" });
  write(home, (db) => {
    const pass = Number(db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, status, pid) VALUES (?, 'careful', '1', 'done', 1)").run(MADE.now).lastInsertRowid);
    const made = Number(db.prepare("INSERT INTO auto_accepts (pass_id, line_kind, target, sources_count, accepted_at, open_dates) VALUES (?, 'employer', ?, 2, ?, '[\"to\"]')").run(pass, `node:${id}`, MADE.now).lastInsertRowid);
    for (const row of db.prepare("SELECT id FROM suggestions").all() as Array<{ id: number }>) db.prepare("INSERT INTO auto_accept_suggestions (accept_id, suggestion_id) VALUES (?, ?)").run(made, row.id);
  });
  expect(read((db) => openBetween(db, id))).toBe(false);
  holdPaper(home, dated.id);
  expect(read((db) => openBetween(db, id))).toBe(true);
});
