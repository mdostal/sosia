// What the owner answered on a waiting line goes with it when a pass takes the line in (rt-83, second review of #314).
// Every person, firm, certificate and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { rateAuto, runAuto, setAuto, takeAgain, takeBackRating, undoAuto, type AutoLevel } from "../auto-accept.ts";
import { answerQuestion, openQuestions, takeBackAnswer, type AskedQuestion } from "../card-questions.ts";
import { forget } from "../forget.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { opened } from "../opened.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { addDocument, sayYesToFact, suggest, type Change, write } from "../record.ts";

let root: string, home: string, clock: number, n: number;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-answer-pass-"));
  home = path.join(root, "twin");
  clock = Date.parse("2026-07-01T10:00:00.000Z");
  n = 0;
  createTwin(twinDbPath(home), "own").close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const OPEN = { open: true } as const;
const tick = () => ({ now: new Date((clock += 1000)).toISOString() });
function read<T>(work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
}
const rows = (sql: string, ...args: Array<string | number>) => read((db) => (db.prepare(sql).all(...args) as Array<Record<string, any>>).map((row) => ({ ...row })));

interface Paper { doc: number; link: string }
function paper(change: Change): Paper {
  const fact = change as Extract<Change, { do: "fact" }>;
  const at = "to" in change && typeof change.to === "object" ? ` as ${change.to.name}` : ` ${fact.from ?? ""} ${fact.to ?? ""}`;
  const passage = `Paper ${++n} says ${change.name}${"employer" in fact && fact.employer ? ` at ${fact.employer}` : ""}${at}.`.replace(/ +/g, " ");
  const { id: doc, link } = addDocument(home, { name: `paper-${n}.txt`, text: passage }, tick());
  expect(["added", "seen"], passage).toContain(suggest(home, { source: link, change, passage }, tick()));
  return { doc, link };
}
const two = (change: Change): [Paper, Paper] => [paper(change), paper(change)];
const role = (name: string, employer: string, from?: string, to?: string): Change => ({ do: "fact", kind: "role", name, employer, ...(from ? { from } : {}), ...(to ? { to } : {}) });
const printer = (to: string, from = "2009"): Change => role("Lead printer", "Ash Press", from, to);

const run = (level: AutoLevel = "careful") => runAuto(home, { level, ...tick(), ...OPEN });
const undoPass = () => undoAuto(home, { all: true } as never, { ...tick(), ...OPEN });
const list = () => read((db) => openQuestions(db, { limit: 20 }));
const ask = (kind?: string): AskedQuestion => {
  const found = list().questions.find((one) => !kind || one.kind === kind);
  if (!found) throw new Error(`No question ${kind ?? ""}; asked: ${JSON.stringify(list().questions.map((one) => one.kind))}`);
  return found;
};
type Said = { pick: string } | { dates: { from?: string; to?: string | null } } | { choice: string };
function answer(q: AskedQuestion, said: Said): () => void {
  const more = "pick" in said ? { choice: q.choices.find((one) => one.label === said.pick)?.choice ?? `no choice ${said.pick}` } : said;
  answerQuestion(home, { print: q.print, question: q.question, ...more }, tick());
  return () => takeBackAnswer(home, q.print, q.question, tick());
}
const facts = (): string[] => rows("SELECT kind, name, valid_from, valid_to, confirmation_state AS state FROM career_nodes WHERE invalidated_at IS NULL ORDER BY kind, name, valid_from, id").map((one) => `${one.kind} ${one.name} ${one.valid_from ?? "?"}-${one.valid_to ?? "?"}${one.state === "proposed" ? "" : ` ${one.state}`}`);
const idOf = (name: string): number => rows("SELECT id FROM career_nodes WHERE name = ? AND invalidated_at IS NULL", name)[0]!.id;
const page = (name: string) => read((db) => opened(db, idOf(name)))!;
/** All of the record, and what is asked; without the log of the passes, which keeps what was undone. */
const stands = () => ({
  facts: facts(),
  evidence: rows("SELECT target, source, passage, stance FROM career_evidence ORDER BY id"),
  ties: rows("SELECT relation, from_id, to_id, confirmation_state FROM career_edges ORDER BY id"),
  aside: rows("SELECT evidence_id FROM evidence_set_aside ORDER BY 1"),
  suggestions: rows("SELECT id, state, decided_at, undo, accepted_by FROM suggestions ORDER BY id"),
  answers: rows("SELECT question, kind, about, answer, suggestion_ids, undo, state, answered_at FROM question_answers ORDER BY question"),
  asked: list(),
});

interface Case { kind: string; make: () => void; say: Said; facts: string[]; /** The name whose page must not say that its sources agree. */ page?: string; /** What is left of it once the answer is taken back while the pass stands. */ without?: string[]; waits?: true }
const ASH = "employer Ash Press ?-?";
const ends = (): void => { two(printer("2012")); two(printer("2014")); };
const both = (): void => { two(printer("2012", "2008")); two(printer("2014", "2010")); };
const titles = (): void => { two(role("Software engineer", "Twin Forge", "2010", "2012")); two(role("Mechanical engineer", "Twin Forge", "2010", "2012")); };
const firms = (): void => { two(role("Deckhand", "Gullwing Ferries", "2010", "2012")); two(role("Cook", "Gullwing Ferry Co", "2013", "2015")); };
const versions = (): void => { for (const name of ["Harbour safety 4", "Harbour safety 5"]) two({ do: "fact", kind: "certification", name, issuer: "Port School" }); };
const sayNo = (): void => { two(printer("2012")); paper({ do: "evidence", kind: "role", name: "Lead printer", stance: "denies" } as Change); };
const open = [ASH, "role Lead printer 2009-?"];
const CASES: Record<string, Case> = {
  "an end, typed": { kind: "dates", make: ends, say: { dates: { to: "2013" } }, facts: [ASH, "role Lead printer 2009-2013"], page: "Lead printer", without: open },
  "an end, typed: it goes on": { kind: "dates", make: ends, say: { dates: { to: null } }, facts: open, page: "Lead printer", without: open },
  "an end, the first picked": { kind: "dates", make: ends, say: { pick: "2012" }, facts: [ASH, "role Lead printer 2009-2012"], page: "Lead printer", without: open },
  "an end, the last picked": { kind: "dates", make: ends, say: { pick: "2014" }, facts: [ASH, "role Lead printer 2009-2014"], page: "Lead printer", without: open },
  "an end, not known": { kind: "dates", make: ends, say: { choice: "unknown" }, facts: open, page: "Lead printer", without: open },
  "start and end, typed": { kind: "dates", make: both, say: { dates: { from: "2009-03", to: "2013" } }, facts: [ASH, "role Lead printer 2009-03-2013"], page: "Lead printer", without: [ASH, "role Lead printer ?-?"] },
  "start and end, picked": { kind: "dates", make: both, say: { pick: "2010–2014" }, facts: [ASH, "role Lead printer 2010-2014"], page: "Lead printer", without: [ASH, "role Lead printer ?-?"] },
  "one job": { kind: "one_or_two", make: titles, say: { choice: "one" }, facts: ["employer Twin Forge ?-?", "role Mechanical engineer 2010-2012"], page: "Mechanical engineer", without: [] },
  "two jobs": { kind: "one_or_two", make: titles, say: { choice: "two" }, facts: ["employer Twin Forge ?-?", "role Mechanical engineer 2010-2012", "role Software engineer 2010-2012"], without: [] },
  "one job or two, not known": { kind: "one_or_two", make: titles, say: { choice: "unknown" }, facts: [], waits: true },
  "one firm": { kind: "employer_spelling", make: firms, say: { pick: "Gullwing Ferry Co" }, facts: ["employer Gullwing Ferry Co ?-?", "role Cook 2013-2015", "role Deckhand 2010-2012"], without: [] },
  "different firms": { kind: "employer_spelling", make: firms, say: { choice: "other" }, facts: ["employer Gullwing Ferries ?-?", "employer Gullwing Ferry Co ?-?", "role Cook 2013-2015", "role Deckhand 2010-2012"], without: [] },
  "one firm, not known": { kind: "employer_spelling", make: firms, say: { choice: "unknown" }, facts: [], waits: true },
  "the first version": { kind: "version", make: versions, say: { pick: "Harbour safety 4" }, facts: ["certification Harbour safety 4 ?-?"], page: "Harbour safety 4", without: [] },
  "the last version": { kind: "version", make: versions, say: { pick: "Harbour safety 5" }, facts: ["certification Harbour safety 5 ?-?"], page: "Harbour safety 5", without: [] },
  "which version, not known": { kind: "version", make: versions, say: { choice: "unknown" }, facts: [], waits: true },
  "it stays": { kind: "source_no", make: sayNo, say: { choice: "stays" }, facts: [ASH, "role Lead printer 2009-2012"], page: "Lead printer", without: [] },
  "it goes": { kind: "source_no", make: sayNo, say: { choice: "goes" }, facts: [], waits: true },
};

describe("a pass takes the owner's answer in with the line", () => {
  for (const level of ["careful", "wide"] as const) for (const [name, one] of Object.entries(CASES)) {
    describe(`${name}, ${level}`, () => {
      it("with what they said, never as their yes, and it is not asked again", async () => {
        one.make();
        answer(ask(one.kind), one.say);
        await run(level);
        expect(facts()).toEqual(one.facts);
        expect(list()).toEqual({ total: 0, questions: [] });
        if (one.page) {
          expect(page(one.page).fact.conflict).toBeUndefined();
          expect(page(one.page).head.differed, "its sources do not agree").toBe(true);
        }
        expect(rows("SELECT id FROM suggestions WHERE accepted_by = 'owner'")).toEqual([]);
        // The next pass has nothing to say about it either.
        const before = facts();
        await run(level);
        expect(facts()).toEqual(before);
      });

      it("undone: the answer first, then the pass", async () => {
        one.make();
        const before = stands(), q = ask(one.kind), takeBack = answer(q, one.say);
        await run(level);
        takeBack();
        if (one.waits) expect(facts()).toEqual(one.facts);
        else expect(facts()).toEqual(one.without);
        // It is asked again: on the line as before, or on the page of the job the pass made.
        expect(ask(one.kind).choices.map((c) => [c.label, c.sources.length])).toEqual(q.choices.map((c) => [c.label, c.sources.length]));
        await undoPass();
        expect(stands()).toEqual(before);
      });

      it("undone: the pass first, then the answer", async () => {
        one.make();
        const before = stands(), takeBack = answer(ask(one.kind), one.say), answered = stands();
        await run(level);
        await undoPass();
        expect(stands()).toEqual(answered);
        takeBack();
        expect(stands()).toEqual(before);
      });

      if (!one.waits) it("taken in again with it, and judged wrong and back with it", async () => {
        one.make();
        const takeBack = answer(ask(one.kind), one.say);
        await run(level);
        const taken = facts();
        const { press } = await undoPass();
        await takeAgain(home, press, { ...tick(), ...OPEN });
        expect(facts()).toEqual(taken);
        expect(list().total).toBe(0);
        const line = rows("SELECT id FROM auto_accepts WHERE line_kind <> 'employer' AND state = 'active' ORDER BY id")[0]!.id;
        await rateAuto(home, { id: line, rating: "wrong" }, { ...tick(), ...OPEN });
        await takeBackRating(home, line, { ...tick(), ...OPEN });
        expect(facts()).toEqual(taken);
        expect(list().total).toBe(0);
        takeBack();
        expect(facts()).toEqual(one.without);
      });
    });
  }

  it("which stay a skill belongs to is on file with the answer: a pass changes nothing of it, and it can be taken back after one", async () => {
    two(role("Cook", "Kiln House", "2001", "2003"));
    two(role("Cook", "Kiln House", "2010", "2012"));
    await run();
    const tie = { do: "tie", kind: "skill", name: "Raku firing", to: { kind: "role", name: "Cook", employer: "Kiln House" } } as Change;
    for (let i = 0; i < 2; i++) {
      const passage = `Paper ${i} of the kiln: Raku firing as Cook at Kiln House.`, { link } = addDocument(home, { name: `kiln-${i}.txt`, text: passage }, tick());
      expect(["added", "seen"]).toContain(suggest(home, { source: link, change: tie, passage }, tick()));
    }
    const used = () => rows("SELECT t.name AS skill, f.valid_from AS since FROM career_edges e JOIN career_nodes f ON f.id = e.from_id JOIN career_nodes t ON t.id = e.to_id WHERE e.relation = 'uses_skill'");
    const q = ask("which_stay"), before = stands(), takeBack = answer(q, { choice: q.choices.find((one) => one.label.includes("2010"))!.choice });
    expect(used()).toEqual([{ skill: "Raku firing", since: "2010" }]);
    const answered = stands();
    await run();
    expect(stands()).toEqual(answered);
    takeBack();
    expect(stands()).toEqual(before);
  });
});

describe("what can come between an answer and a pass", () => {
  it("auto accept is turned off and on again: the answer waits with its line", async () => {
    ends();
    answer(ask(), { dates: { to: "2013" } });
    setAuto(home, { enabled: false }, OPEN);
    await expect(run()).rejects.toThrow();
    expect(facts()).toEqual([]);
    setAuto(home, { enabled: true }, OPEN);
    await run();
    expect(facts()).toEqual([ASH, "role Lead printer 2009-2013"]);
  });

  it("a later paper with a year they saw changes nothing, before and after the pass", async () => {
    ends();
    answer(ask(), { dates: { to: "2013" } });
    paper(printer("2014"));
    expect(list().total).toBe(0);
    await run();
    expect(facts()).toEqual([ASH, "role Lead printer 2009-2013"]);
    paper(printer("2012"));
    expect(list().total).toBe(0);
    await run();
    expect(list().total).toBe(0);
    expect(facts()).toEqual([ASH, "role Lead printer 2009-2013"]);
    expect(page("Lead printer").head.sources).toBe(6);
  });

  for (const [said, jobs] of [["one", ["role Mechanical engineer 2010-2012"]], ["two", ["role Mechanical engineer 2010-2012", "role Software engineer 2010-2012"]]] as const) {
    it(`later papers with either title, after "${said}": it is not asked again, and there ${jobs.length === 1 ? "is no second job" : "are still two"}`, async () => {
      titles();
      const takeBack = answer(ask(), { choice: said });
      await run();
      for (const title of ["Software engineer", "Mechanical engineer"]) {
        two(role(title, "Twin Forge", "2010", "2012"));
        expect(list().total).toBe(0);
        await run();
        expect(facts()).toEqual(["employer Twin Forge ?-?", ...jobs]);
      }
      takeBack();
      expect(facts()).toEqual([]);
      expect(ask("one_or_two").choices[0]!.sources.length).toBe(8);
    });
  }

  for (const [name, one] of Object.entries(CASES).filter(([, one]) => one.kind === "version" && !one.waits)) it(`later papers with either name, after ${name}: it is not asked again`, async () => {
    versions();
    answer(ask(), one.say);
    await run();
    for (const version of ["Harbour safety 4", "Harbour safety 5"]) {
      two({ do: "fact", kind: "certification", name: version, issuer: "Port School" });
      expect(list().total).toBe(0);
      await run();
      expect(facts()).toEqual(one.facts);
    }
  });

  it("later papers with the other spelling, after \"one firm\": it is not asked again, and there is no second firm", async () => {
    firms();
    answer(ask(), { pick: "Gullwing Ferry Co" });
    await run();
    two(role("Bosun", "Gullwing Ferries", "2016", "2017"));
    expect(list().total).toBe(0);
    await run();
    expect(facts()).toEqual(["employer Gullwing Ferry Co ?-?", "role Bosun 2016-2017", "role Cook 2013-2015", "role Deckhand 2010-2012"]);
  });

  it("the spelling they picked is held: no job goes in under the other one, and nothing tells", async () => {
    two(role("Deckhand", "Gullwing Ferries", "2010", "2012"));
    const named = two(role("Cook", "Gullwing Ferry Co", "2013", "2015"));
    answer(ask(), { pick: "Gullwing Ferry Co" });
    for (const one of named) holdPaper(home, one.doc);
    await run();
    expect(facts()).toEqual([]);
    expect(list()).toEqual({ total: 0, questions: [] });
    for (const one of named) releasePaper(home, one.doc);
    await run();
    expect(facts()).toEqual(["employer Gullwing Ferry Co ?-?", "role Cook 2013-2015", "role Deckhand 2010-2012"]);
  });

  it("only the end with the new year is asked again; what they said of the other holds", async () => {
    both();
    answer(ask(), { dates: { from: "2009", to: "2013" } });
    paper(printer("2016", "2008"));
    const q = ask();
    expect([q.ends, q.choices.map((c) => c.label), q.choices.find((c) => c.yours)?.label]).toEqual(["end", ["2012", "2013", "2014", "2016"], "2013"]);
    answer(q, { pick: "2016" });
    await run();
    expect(facts()).toEqual([ASH, "role Lead printer 2009-2016"]);
  });

  it("they take the answer back while a pass is running: the line is not written with it", async () => {
    ends();
    const takeBack = answer(ask(), { dates: { to: "2013" } });
    let once: (() => void) | null = takeBack;
    await runAuto(home, { level: "careful", ...tick(), ...OPEN, stop: () => { once?.(); once = null; return false; } });
    expect(facts().filter((one) => one.startsWith("role"))).toEqual([]);
    expect(ask().choices.map((c) => c.label)).toEqual(["2012", "2014"]);
  });

  for (const when of ["before the pass", "after the pass"]) for (const said of [{ dates: { to: "2013" } }, { pick: "2014" }, { dates: { to: null } }] as Said[]) {
    const label = "pick" in said ? said.pick : "dates" in said ? said.dates.to ?? "present" : "";
    it(`a later paper with a third year, ${when}: it is asked again with ${label} named as their answer, and the line waits`, async () => {
      ends();
      answer(ask(), said);
      if (when === "after the pass") await run();
      const before = facts();
      paper(printer("2016"));
      const q = ask();
      const old = when === "after the pass" ? [label] : ["2012", "2014", label];
      expect(q.choices.map((c) => c.label)).toEqual([...new Set([...old, "2016"])].sort());
      expect(q.choices.filter((c) => c.yours).map((c) => c.label)).toEqual([label]);
      await run();
      expect(facts()).toEqual(before);
      expect(ask().question).toBe(q.question);
      // Said again, it is their year, and the next pass takes it in.
      const takeBack = answer(q, { pick: label });
      await run();
      expect(facts()).toEqual([ASH, `role Lead printer 2009-${label === "present" ? "?" : label}`]);
      expect(list().total).toBe(0);
      takeBack();
      expect(ask().choices.filter((c) => c.yours).map((c) => c.label)).toEqual([label]);
    });
  }

  it("a paper is forgotten: what they typed is still their word", async () => {
    two(printer("2012"));
    const late = two(printer("2014"));
    answer(ask(), { dates: { to: "2013" } });
    for (const one of late) forget(home, one.link);
    await run();
    expect(facts()).toEqual([ASH, "role Lead printer 2009-2013"]);
    await undoPass();
    expect(facts()).toEqual([]);
  });

  it("a paper is forgotten after the pass: their year stays, and the pass can still be undone", async () => {
    two(printer("2012"));
    const late = two(printer("2014"));
    answer(ask(), { dates: { to: "2013" } });
    await run();
    for (const one of late) forget(home, one.link);
    expect(facts()).toEqual([ASH, "role Lead printer 2009-2013"]);
    expect((await undoPass()).kept).toEqual([]);
    expect(facts()).toEqual([]);
  });

  it("a paper of the year they picked is held: the other year never goes in for it, and nothing tells", async () => {
    two(printer("2012"));
    const late = two(printer("2014"));
    answer(ask(), { pick: "2014" });
    for (const one of late) holdPaper(home, one.doc);
    expect(list()).toEqual({ total: 0, questions: [] });
    await run();
    expect(facts().filter((one) => one.startsWith("role"))).toEqual([]);
    for (const one of late) releasePaper(home, one.doc);
    await run();
    expect(facts()).toEqual([ASH, "role Lead printer 2009-2014"]);
  });

  it("the owner says yes to the job with that year: the answer stays until the yes is taken back", async () => {
    ends();
    const takeBack = answer(ask(), { dates: { to: "2013" } });
    await run();
    sayYesToFact(home, idOf("Lead printer"), tick());
    expect(takeBack).toThrow(expect.objectContaining({ code: "decided" }));
    expect(facts()).toEqual([ASH, "role Lead printer 2009-2013 owner_confirmed"]);
  });
});

describe("an answer about a job on file, with a line that waits beside it", () => {
  const late: Record<string, { first: () => void; then: () => void; kind: string; say: Said; facts: string[] }> = {
    "an end, typed": { first: () => two(printer("2012")), then: () => two(printer("2014")), kind: "dates", say: { dates: { to: "2013" } }, facts: [ASH, "role Lead printer 2009-2013"] },
    "an end, picked": { first: () => two(printer("2012")), then: () => two(printer("2014")), kind: "dates", say: { pick: "2014" }, facts: [ASH, "role Lead printer 2009-2014"] },
    "an end, not known": { first: () => two(printer("2012")), then: () => two(printer("2014")), kind: "dates", say: { choice: "unknown" }, facts: [ASH, "role Lead printer 2009-2012"] },
    "another version": { first: () => two({ do: "fact", kind: "certification", name: "Harbour safety 4", issuer: "Port School" }), then: () => two({ do: "fact", kind: "certification", name: "Harbour safety 5", issuer: "Port School" }), kind: "version", say: { pick: "Harbour safety 5" }, facts: ["certification Harbour safety 5 ?-?"] },
    "it stays": { first: () => two(printer("2012")), then: () => { paper({ do: "evidence", kind: "role", name: "Lead printer", stance: "denies" } as Change); two(printer("2012-03")); }, kind: "source_no", say: { choice: "stays" }, facts: [ASH, "role Lead printer 2009-2012"] },
    "one firm": { first: () => two(role("Deckhand", "Gullwing Ferries", "2010", "2012")), then: () => two(role("Cook", "Gullwing Ferry Co", "2013", "2015")), kind: "employer_spelling", say: { pick: "Gullwing Ferry Co" }, facts: ["employer Gullwing Ferry Co ?-?", "role Cook 2013-2015", "role Deckhand 2010-2012"] },
  };
  for (const [name, { first, then, kind, say, facts: after }] of Object.entries(late)) it(`${name}: it stands through the pass, and each can be undone, in both orders`, async () => {
    first();
    await run();
    then();
    const before = stands(), q = ask(kind);
    let takeBack = answer(q, say);
    const answered = stands();
    let { pass } = await run();
    expect(facts()).toEqual(after);
    expect(list().total).toBe(0);
    const undoThis = () => undoAuto(home, { pass }, { ...tick(), ...OPEN });
    expect((await undoThis()).kept).toEqual([]);
    expect(stands()).toEqual(answered);
    takeBack();
    expect(stands()).toEqual(before);
    // The other way round, in a pass of its own: what was undone is not taken in by itself again.
    write(home, (db) => db.exec("DELETE FROM undone"));
    takeBack = answer(ask(kind), say);
    ({ pass } = await run());
    expect(facts()).toEqual(after);
    takeBack();
    expect((await undoThis()).kept).toEqual([]);
    expect(stands()).toEqual(before);
  });
});

describe("papers with different ends and no answer", () => {
  it("the job is taken in with its end open, its page does not say they agree, and it is still asked", async () => {
    ends();
    const before = stands(), q = ask();
    await run();
    expect(facts()).toEqual(open);
    expect(page("Lead printer").head.differed).toBe(true);
    const asked = ask();
    expect(asked.choices.map((c) => [c.label, c.sources.length])).toEqual(q.choices.map((c) => [c.label, c.sources.length]));
    expect(page("Lead printer").fact.conflict).toMatchObject({ question: asked.question });
    const takeBack = answer(asked, { pick: "2014" });
    expect(facts()).toEqual([ASH, "role Lead printer 2009-2014"]);
    expect(list().total).toBe(0);
    takeBack();
    expect(facts()).toEqual(open);
    expect(ask()).toEqual(asked);
    await undoPass();
    expect(stands()).toEqual(before);
  });

  it("is not asked while one of them is held, and nothing says that they differ", async () => {
    two(printer("2012"));
    const late = two(printer("2014"));
    await run();
    for (const one of late) holdPaper(home, one.doc);
    expect(list()).toEqual({ total: 0, questions: [] });
    expect(page("Lead printer").head.differed).toBeUndefined();
  });

  it("says that none of the papers names the year only where that is true: one gives the start, another the end", async () => {
    two(role("Lead printer", "Ash Press", "2015"));
    two(role("Lead printer", "Ash Press", undefined, "2018"));
    await run();
    expect(facts()).toEqual([ASH, "role Lead printer 2015-2018"]);
    paper(role("Lead printer", "Ash Press", "2014", "2019"));
    const [theirs, other] = ask().choices.reverse();
    expect([theirs!.label, theirs!.sources.length, theirs!.unsaid]).toEqual(["2015–2018", 4, undefined]);
    expect([other!.label, other!.sources.length, other!.unsaid]).toEqual(["2014–2019", 1, undefined]);
  });
});
