// Where two promises meet: no print outlives the value it was made of, and the owner's own typed years, with all that is
// kept so they can be taken back, stay their word (rt-83). After each forget every print that can be made of a forgotten
// year, in a question or by itself, is looked for in every file. Every firm, job and paper here is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runAuto, undoAuto } from "../auto-accept.ts";
import { answerQuestion, openQuestions, takeBackAnswer, type AskedQuestion } from "../card-questions.ts";
import { openChoices } from "../choices.ts";
import { dateChoice } from "../date-choice.ts";
import { chooseSeen } from "../for-others.ts";
import { forget } from "../forget.ts";
import { careerNodeKey } from "../graph/index.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { joinFacts } from "../join.ts";
import { valuePrint } from "../join-fill.ts";
import { datesPrint } from "../question-prints.ts";
import { accept, addDocument, addOwnFact, suggest, takeBack, write, type Change } from "../record.ts";
import { stopAt } from "./stop-at.ts";

let root: string, home: string, clock: number, n: number;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-typed-forgotten-"));
  home = path.join(root, "twin");
  clock = Date.parse("2026-07-01T10:00:00.000Z");
  n = 0;
  createTwin(twinDbPath(home), "own").close();
  openChoices(home).close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const tick = () => ({ now: new Date((clock += 1000)).toISOString() });
function read<T>(work: (db: DatabaseSync) => T): T { const db = openTwin(home); try { return work(db); } finally { db.close(); } }
const rows = (sql: string) => read((db) => (db.prepare(sql).all() as Array<Record<string, any>>).map((row) => ({ ...row })));
const answers = () => rows("SELECT question, kind, about, answer, suggestion_ids, undo FROM question_answers ORDER BY rowid");
const facts = (): string[] => rows("SELECT name, valid_from, valid_to FROM career_nodes WHERE kind = 'role' AND invalidated_at IS NULL ORDER BY name, id").map((one) => `${one.name} ${one.valid_from ?? "?"}-${one.valid_to ?? "?"}`);

const TITLE = "Lead printer", FIRM = "Ash Press";
interface Paper { link: string; id: number }
function paper(dates: { from?: string; to?: string }, name = TITLE): Paper {
  const words = `Sheet ${(n += 1)}: ${name} at ${FIRM}, ${Object.values(dates).join(" to ")}.`, { link } = addDocument(home, { name: `sheet-${n}.txt`, text: words }, tick());
  suggest(home, { source: link, passage: words, change: { do: "fact", kind: "role", name, employer: FIRM, ...dates } as Change }, tick());
  return { link, id: rows("SELECT max(id) AS id FROM suggestions")[0]!.id };
}
const asked = (): AskedQuestion[] => read((db) => openQuestions(db, { limit: 20 })).questions;
const say = (more: { choice: string } | { dates: { from?: string; to?: string | null } } | { pick: string }, kind = "dates"): { print: string; question: string } => {
  const q = asked().find((one) => one.kind === kind)!;
  expect(q, `${kind} is asked`).toBeDefined();
  const choice = "pick" in more ? { choice: q.choices.find((one) => one.label === more.pick)!.choice } : more;
  return { print: answerQuestion(home, { print: q.print, question: q.question, ...choice }, tick()).print, question: q.question };
};
const pass = () => runAuto(home, { level: "wide", ...tick(), open: true });
const drop = (one: Paper) => forget(home, one.link, tick());

const subsets = (values: readonly string[]): string[][] => Array.from({ length: 2 ** values.length }, (_, bits) => values.filter((__, i) => bits & (1 << i)));
/** Every print with this year as an end that any question here can have, or that a date has by itself. */
function printsOf(year: string, others: readonly string[]): string[] {
  const scopes = [1, 2, 3, 4].map((id) => `node:${id}`).concat(JSON.stringify(["role", careerNodeKey("employer", FIRM), [careerNodeKey("role", TITLE)]]));
  const all = subsets(others), having = all.map((some) => [...some, year]);
  return [
    valuePrint(year), dateChoice({ from: false, to: true }, `|${year}`), dateChoice({ from: true, to: false }, `${year}|`),
    ...others.flatMap((other) => [`${year}|${other}`, `${other}|${year}`].map((pair) => dateChoice({ from: true, to: true }, pair))),
    ...scopes.flatMap((scope) => all.flatMap((some) => having.flatMap((with_) => [datesPrint(scope, some, with_), datesPrint(scope, with_, some)]))),
  ];
}
/** Without the prints: a random one has any four digits in it now and then. */
const noPrints = (text: string): string => text.replace(/[0-9a-f]{12,}/g, "-");
function expectNothingOf(year: string, others: readonly string[]): void {
  const prints = printsOf(year, others);
  for (const one of fs.readdirSync(home, { withFileTypes: true })) if (one.isFile()) {
    const text = fs.readFileSync(path.join(home, one.name)).toString("latin1");
    expect(prints.filter((print) => text.includes(print)), `${one.name}: a print of ${year}`).toEqual([]);
  }
  for (const row of answers()) expect(noPrints(JSON.stringify(row)), `an answer has ${year}`).not.toContain(year);
}
/** As an earlier Sosia kept it: without who gave each side. */
const old = (): void => write(home, (db) => void db.prepare("UPDATE question_answers SET undo = json_remove(undo, '$.sides') WHERE undo IS NOT NULL").run());

describe.each(["now", "before"] as const)("typed years, kept as %s", (kept) => {
  const settle = (): void => { if (kept === "before") old(); };

  it("on a job on file: the second print goes with the year that was in it, and their year stays", () => {
    const a = paper({ from: "2009", to: "2012" });
    accept(home, [a.id], tick());
    const b = paper({ from: "2009", to: "2014" }), c = paper({ from: "2009", to: "2016" });
    say({ dates: { to: "2013" } });
    settle();
    expect(JSON.parse(answers()[0]!.undo).also, "the fact says their year now").toBeDefined();
    drop(b);
    expectNothingOf("2014", ["2009", "2012", "2013", "2016"]);
    expect([facts(), asked(), answers()[0]!.answer]).toEqual([["Lead printer 2009-2013"], [], "own:|2013"]);
    drop(c);
    expectNothingOf("2016", ["2009", "2012", "2013"]);
    expect([facts(), asked(), answers()[0]!.answer]).toEqual([["Lead printer 2009-2013"], [], "own:|2013"]);
  });

  it("on a job on file: a forget that takes no side leaves both prints, and the answer can be taken back", () => {
    const a = paper({ from: "2009", to: "2012" });
    accept(home, [a.id], tick());
    paper({ from: "2009", to: "2014" });
    const extra = paper({ from: "2001", to: "2002" }, "Night porter"), typed = say({ dates: { to: "2013" } });
    settle();
    const before = answers()[0]!, also = JSON.parse(before.undo).also;
    drop(extra);
    expect([answers()[0]!.question, JSON.parse(answers()[0]!.undo).also]).toEqual([before.question, also]);
    takeBackAnswer(home, typed.print, typed.question, tick());
    expect([facts(), asked().length]).toEqual([["Lead printer 2009-2012"], 1]);
  });

  it.each(["2013", null])("on a line that a pass took in (%s): its question goes with the year, the answer stays on the job", async (to) => {
    paper({ from: "2009", to: "2012" });
    const b = paper({ from: "2009", to: "2014" });
    say({ dates: { to } });
    settle();
    await pass();
    const shown = `Lead printer 2009-${to ?? "?"}`;
    expect(facts()).toEqual([shown]);
    drop(b);
    expectNothingOf("2014", ["2009", "2012", "2013", "pres"]);
    expect([facts(), asked(), answers().map((row) => [row.answer, JSON.parse(row.undo).taken.length])]).toEqual([[shown], [], [[`own:|${to ?? "present"}`, 1]]]);
    await undoAuto(home, { all: true } as never, { ...tick(), open: true });
    expect([facts(), asked(), answers().length]).toEqual([[], [], 1]);
    expectNothingOf("2014", ["2009", "2012", "2013", "pres"]);
  });

  it("on a line that a pass took in: a forget that takes no side leaves its print", async () => {
    paper({ from: "2009", to: "2012" });
    const again = paper({ from: "2009", to: "2014" });
    paper({ from: "2009", to: "2014" });
    const { question } = say({ dates: { to: "2013" } });
    settle();
    await pass();
    drop(again);
    expect([answers().map((row) => row.question), asked()]).toEqual([[question], []]);
  });

  it("their year is in the print of the next question: that print stays as long as the years of the papers do", () => {
    paper({ from: "2009", to: "2012" });
    const b = paper({ from: "2009", to: "2014" });
    say({ dates: { to: "2013" } });
    const c = paper({ from: "2009", to: "2016" }), again = paper({ from: "2009", to: "2016" });
    expect(asked()[0]!.choices.map((one) => [one.label, one.yours ?? false])).toEqual([["2012", false], ["2013", true], ["2014", false], ["2016", false]]);
    const { question } = say({ choice: "unknown" });
    settle();
    drop(again);
    expect([answers().map((row) => row.question).includes(question), asked()]).toEqual([true, []]);
    drop(c);
    expectNothingOf("2016", ["2009", "2012", "2013", "2014"]);
    expect([answers().length, asked()]).toEqual([2, []]);
    drop(b);
    expectNothingOf("2014", ["2009", "2012", "2013", "2016"]);
    expect([answers().length, asked()]).toEqual([2, []]);
  });

  it("a paper that says the year they typed is forgotten: it is their word, so it stays", () => {
    const a = paper({ from: "2009", to: "2012" });
    accept(home, [a.id], tick());
    paper({ from: "2009", to: "2014" });
    say({ dates: { to: "2013" } });
    const same = paper({ from: "2009", to: "2013" });
    settle();
    drop(same);
    expect([facts(), asked(), JSON.parse(answers()[0]!.undo).picked]).toEqual([["Lead printer 2009-2013"], [], { to: valuePrint("2013") }]);
  });

  it("nothing is left of a year that stood on the job before they typed theirs", () => {
    const a = paper({ from: "2009", to: "2012" }), plain = paper({});
    accept(home, [a.id], tick());
    if (rows(`SELECT state FROM suggestions WHERE id = ${plain.id}`)[0]!.state === "waiting") accept(home, [plain.id], { ...tick(), target: 1 });
    paper({ from: "2009", to: "2014" });
    say({ dates: { to: "2013" } });
    settle();
    drop(a);
    expectNothingOf("2012", ["2009", "2013", "2014"]);
    expect([facts(), asked(), answers()[0]!.answer]).toEqual([["Lead printer 2009-2013"], [], "own:|2013"]);
  });

  it("wherever a forget stops, the same forget finishes it", async () => {
    paper({ from: "2009", to: "2012" });
    const b = paper({ from: "2009", to: "2014" });
    say({ dates: { to: "2013" } });
    await pass();
    paper({ from: "2009", to: "2016" });
    say({ dates: { to: "2015" } });
    settle();
    const from = `${home}-start`;
    fs.cpSync(home, from, { recursive: true });
    for (let at = 1, done = false; !done; at += 1) {
      expect(at).toBeLessThan(100);
      fs.rmSync(home, { recursive: true, force: true });
      fs.cpSync(from, home, { recursive: true });
      done = stopAt(at, () => void drop(b));
      if (!done) try { drop(b); } catch (error) { expect(String(error)).toContain("No document"); }
      expectNothingOf("2014", ["2009", "2012", "2013", "2015", "2016"]);
      expect([facts(), asked(), answers().map((row) => row.answer)], `stopped at ${at}`).toEqual([["Lead printer 2009-2015"], [], ["own:|2013", "own:|2015"]]);
    }
  });
});

describe.each([["typed", { dates: { to: "2013" } }], ["not known", { choice: "unknown" }], ["picked", { pick: "2012" }]] as const)("an answer on a job on file that is %s, when one of the other years is forgotten", (_, more) => {
  const stays = (one: Paper): void => {
    say(more);
    const shown = facts();
    expect(asked()).toEqual([]);
    drop(one);
    expectNothingOf("2016", ["2009", "2012", "2013", "2014"]);
    expect([asked(), facts(), answers().length], "nothing new is said, so nothing is asked").toEqual([[], shown, 1]);
    paper({ from: "2009", to: "2018" });
    expect(asked().length, "a new year is asked about").toBe(1);
  };

  it("with lines that wait", () => {
    accept(home, [paper({ from: "2009", to: "2012" }).id], tick());
    paper({ from: "2009", to: "2014" });
    stays(paper({ from: "2009", to: "2016" }));
  });

  it("with another job joined into it", () => {
    const one = paper({ from: "2009", to: "2012" }), other = paper({ from: "2009", to: "2014" }, "Head printer");
    accept(home, [one.id], tick());
    accept(home, [other.id], rows(`SELECT state FROM suggestions WHERE id = ${other.id}`)[0]!.state === "waiting" && read((db) => openQuestions(db, { limit: 5 })).questions.length ? { ...tick(), target: "new" } : tick());
    const ids = rows("SELECT id, name FROM career_nodes WHERE kind = 'role' ORDER BY id");
    joinFacts(home, ids[0]!.id, ids[1]!.id, { now: new Date(tick().now) });
    stays(paper({ from: "2009", to: "2016" }));
  });

  it("with the papers a pass took it in from", async () => {
    for (const to of ["2012", "2012", "2014", "2014"]) paper({ from: "2009", to });
    const last = paper({ from: "2009", to: "2016" });
    await pass();
    expect(facts()).toEqual(["Lead printer 2009-?"]);
    stays(last);
  });
});

describe("the key of a thing a pass took in with an answer that was taken back since", () => {
  const give = (change: object): Paper => {
    const words = `Sheet ${(n += 1)}: ${Object.values(change).slice(2).join(", ")}.`, { link } = addDocument(home, { name: `sheet-${n}.txt`, text: words }, tick());
    suggest(home, { source: link, passage: words, change: change as Change }, tick());
    return { link, id: rows("SELECT max(id) AS id FROM suggestions")[0]!.id };
  };
  const ROLE = { do: "fact", kind: "role", name: TITLE, employer: FIRM }, SHEET = { do: "fact", kind: "certification", name: "Glaze Safety", issuer: "Wide Shelf Guild" };
  const everything = (): string => JSON.stringify(read((db) => (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'find_index_%'").all() as Array<{ name: string }>).map(({ name }) => db.prepare(`SELECT * FROM "${name}"`).all())));

  describe.each([["a job", ROLE], ["a project", { ...ROLE, kind: "project", name: "Long Shelf" }]] as const)("%s", (_, thing) => {
    const choose = () => say({ choice: asked().find((q) => q.kind === "dates")!.choices.find((c) => c.label.includes("1994"))!.choice });
    it.each([["picked", false], ["typed", false], ["picked", true], ["typed", true]] as const)("has nothing of a year they %s, with a yes of their own after it: %s", async (how, yes) => {
      const a = give({ ...thing, from: "1994", to: "1999" });
      give({ ...thing, from: "1991", to: "1998" });
      const one = how === "typed" ? say({ dates: { from: "1994", to: "1999" } }) : choose();
      await pass();
      expect(rows("SELECT valid_from FROM career_nodes WHERE valid_from IS NOT NULL")).toEqual([{ valid_from: "1994" }]);
      takeBackAnswer(home, one.print, one.question, tick());
      if (yes) addOwnFact(home, { ...ROLE, ...thing } as Parameters<typeof addOwnFact>[1], tick());
      drop(a);
      expect(noPrints(everything())).not.toContain("1994");
    });

    it("keeps a year that another paper gives", async () => {
      const a = give({ ...thing, from: "1994", to: "1999" });
      give({ ...thing, from: "1994", to: "1999" });
      give({ ...thing, from: "1991", to: "1998" });
      const one = choose();
      await pass();
      const { key } = rows("SELECT key FROM career_nodes WHERE valid_from IS NOT NULL")[0]!;
      takeBackAnswer(home, one.print, one.question, tick());
      drop(a);
      expect(rows("SELECT key FROM career_nodes WHERE kind <> 'employer'")).toEqual([{ key }]);
    });
  });

  it.each([
    ["employer_spelling", "co", "Gullwing Ferry Co", { ...ROLE, name: "Cook", employer: "Gullwing Ferry Co", from: "2013", to: "2015" }, { ...ROLE, name: "Deckhand", employer: "Gullwing Ferries", from: "2010", to: "2012" }],
    ["one_or_two", "one", "Mechanical engineer", { ...ROLE, name: "Mechanical engineer", from: "2010", to: "2012" }, { ...ROLE, name: "Software engineer", from: "2010", to: "2012" }],
    ["version", "", "Harbour safety 4", { ...SHEET, name: "Harbour safety 4" }, { ...SHEET, name: "Harbour safety 5" }],
  ])("has nothing of a name from the answer to %s", async (kind, token, name, first, second) => {
    const a = give(first), again = give(first);
    give(second);
    give(second);
    const q = asked().find((one) => one.kind === kind);
    expect(q, `${kind} is asked`).toBeDefined();
    const one = say({ choice: (q!.choices.find((c) => c.choice === token) ?? q!.choices.find((c) => c.label.includes(name)))!.choice }, kind);
    await pass();
    expect(everything()).toContain(name);
    takeBackAnswer(home, one.print, one.question, tick());
    drop(a);
    drop(again);
    expect(everything().toLowerCase()).not.toContain(name.toLowerCase());
  });
});

it("wherever a forget stops, the next one leaves nothing in the free space of an undone pass either", async () => {
  // Enough of them for pages of their own, so that undoing the pass sets pages free.
  const names = Array.from({ length: 120 }, (_, i) => `Zinnober shelf ${i}`), line = (name: string): string => `Lead printer on ${name} at ${FIRM}, 1994 to 1999.`;
  const { link } = addDocument(home, { name: "long-sheet.txt", text: names.map(line).join("\n\n") }, tick()), other = paper({ from: "2009", to: "2012" });
  for (const name of names) suggest(home, { source: link, passage: line(name), change: { do: "fact", kind: "project", name, employer: FIRM, from: "1994", to: "1999" } as Change }, tick());
  const { pass: id } = await pass();
  expect(rows("SELECT id FROM career_nodes").length).toBeGreaterThan(120);
  await undoAuto(home, { pass: id! }, { ...tick(), open: true });
  const from = `${home}-start`, left = (): boolean => fs.readFileSync(twinDbPath(home)).includes("Zinnober");
  fs.cpSync(home, from, { recursive: true });
  for (const next of [link, other.link]) for (let at = 1, done = false; !done; at += 1) {
    fs.rmSync(home, { recursive: true, force: true });
    fs.cpSync(from, home, { recursive: true });
    done = stopAt(at, () => void forget(home, link, tick()));
    const there = rows("SELECT id FROM documents WHERE name = 'long-sheet.txt'").length > 0;
    if (there && next !== link) continue;
    if (!done) try { forget(home, next, tick()); } catch (error) { expect(String(error)).toContain("No document"); }
    expect(left(), `stopped at ${at}`).toBe(false);
  }
});

describe("a start and an end picked together", () => {
  it.each(["now", "before"] as const)("leave the one that a paper still gives, kept as %s", async (kept) => {
    const a = paper({ from: "2008", to: "2013" });
    for (const _ of [1, 2]) paper({ to: "2013" });
    await pass();
    expect(facts()).toEqual(["Lead printer 2008-2013"]);
    paper({ from: "2011", to: "2015" });
    say({ choice: asked()[0]!.choices.find((one) => one.label.includes("2008"))!.choice });
    if (kept === "before") old();
    drop(a);
    expectNothingOf("2008", ["2011", "2013", "2015"]);
    const [one] = answers();
    expect([one!.answer, JSON.parse(one!.undo)]).toEqual([dateChoice({ from: false, to: true }, "|2013"), expect.objectContaining({ ends: ["to"], picked: { to: valuePrint("2013") } })]);
    expect([facts()[0]!.slice(-4), asked().filter((q) => q.ends !== "start")], "the end stays theirs").toEqual(["2013", []]);
  });
});

describe("a thing on file", () => {
  const SHELF = { do: "fact", kind: "project", name: "Long Shelf" } as const;
  const shelf = (to?: string): Paper => {
    const words = `Sheet ${(n += 1)}: Long Shelf${to ? ` until ${to}` : ""}.`, { link } = addDocument(home, { name: `sheet-${n}.txt`, text: words }, tick());
    suggest(home, { source: link, passage: words, change: { ...SHELF, ...(to ? { to } : {}) } }, tick());
    return { link, id: rows("SELECT max(id) AS id FROM suggestions")[0]!.id };
  };
  const ownYes = () => addOwnFact(home, SHELF, tick());
  /** Another thing joined into it, so that it stays on file when its own paper goes. */
  const another = (): void => {
    addOwnFact(home, { ...SHELF, name: "Longer Shelf" }, tick());
    joinFacts(home, 1, 2, { now: new Date(tick().now) });
  };
  const until = () => rows("SELECT valid_to FROM career_nodes WHERE invalidated_at IS NULL").map((row) => row.valid_to);
  /** A private thing keeps its number for when it comes back. */
  const keepNumber = (): void => read((db) => { const choices = openChoices(home); try { chooseSeen(db, choices, "sosia:fact/1", "private"); } finally { choices.close(); } });

  describe.each(["now", "before"] as const)("with a year they picked, kept as %s", (kept) => {
    it("loses it with the last paper that gave it, also when it had another date since", () => {
      const a = shelf("2012");
      accept(home, [a.id], tick());
      shelf("2014");
      say({ pick: "2012" });
      // Their own yes, without a date, says what it is from then on.
      ownYes();
      expect(until()).toEqual([null]);
      if (kept === "before") old();
      drop(a);
      expectNothingOf("2012", ["2014"]);
    });

    it("keeps it while another paper gives it", () => {
      const a = shelf("2012");
      accept(home, [a.id], tick());
      shelf("2012");
      shelf("2014");
      say({ pick: "2012" });
      ownYes();
      if (kept === "before") old();
      const { answer } = answers()[0]!;
      drop(a);
      expect([answers().map((row) => [row.answer, JSON.parse(row.undo).picked]), asked()]).toEqual([[[answer, { to: valuePrint("2012") }]], []]);
    });
  });

  it("has nothing of a year where the yes before the answer was taken back and it is on file again under its number", () => {
    const a = shelf("2012"), b = shelf("2014");
    accept(home, [a.id], tick());
    say({ dates: { to: "2013" } });
    keepNumber();
    takeBack(home, a.id);
    accept(home, [b.id], tick());
    expect(rows("SELECT 'node:' || id AS about FROM career_nodes")).toEqual([{ about: answers()[0]!.about }]);
    drop(a);
    expectNothingOf("2012", ["2013", "2014"]);
    expect([answers()[0]!.answer, until()]).toEqual(["own:|2013", ["2014"]]);
  });

  it.each([["typed", { dates: { to: "2013" } }, "2013"], ["picked", { pick: "2014" }, "2014"]] as const)("keeps the year they %s when a yes from before it is taken back, and the answer then puts back what stood before that yes", (_, more, year) => {
    const a = shelf("2012");
    accept(home, [a.id], tick());
    const own = ownYes();
    shelf("2014");
    shelf("2015");
    const one = say(more);
    takeBack(home, own.id);
    expect([until(), asked()]).toEqual([[year], []]);
    takeBackAnswer(home, one.print, one.question, tick());
    expect([until(), asked().length]).toEqual([["2012"], 1]);
  });

  it.each([["typed", { dates: { to: "2013" } }, "2013"], ["picked", { pick: "2014" }, "2014"]] as const)("keeps the year they %s also when a paper beside it was forgotten before that yes is taken back", (_, more, year) => {
    accept(home, [shelf("2012").id], tick());
    const own = ownYes();
    shelf("2014");
    const gone = shelf("2015");
    say(more);
    drop(gone);
    takeBack(home, own.id);
    expect([until(), asked()]).toEqual([[year], []]);
  });

  it("keeps the first year they typed when a yes between two is taken back, and then the second", () => {
    const a = shelf("2012");
    accept(home, [a.id], tick());
    shelf("2014");
    say({ dates: { to: "2013" } });
    const own = ownYes();
    shelf("2016");
    const second = say({ dates: { to: "2015" } });
    takeBack(home, own.id);
    expect(until()).toEqual(["2015"]);
    takeBackAnswer(home, second.print, second.question, tick());
    expect(until()).toEqual(["2013"]);
  });

  it("keeps the order of an answer and a yes after it, when a yes before both is taken back first", () => {
    accept(home, [shelf("2012").id], tick());
    const under = ownYes();
    shelf("2014");
    shelf("2015");
    const one = say({ dates: { to: "2013" } });
    takeBack(home, under.id);
    const later = ownYes();
    expect(until()).toEqual([null]);
    expect(() => takeBackAnswer(home, one.print, one.question, tick())).toThrow(/later/i);
    takeBack(home, later.id);
    expect(until()).toEqual(["2013"]);
    takeBackAnswer(home, one.print, one.question, tick());
    expect(until()).toEqual(["2012"]);
  });

  it("has nothing of a forgotten year under two answers, when a yes before both was taken back between them", () => {
    const a = shelf("2012");
    accept(home, [a.id], tick());
    another();
    const under = ownYes();
    shelf("2014");
    shelf("2015");
    say({ dates: { to: "2013" } });
    takeBack(home, under.id);
    shelf("2016");
    say({ dates: { to: "2013" } });
    drop(a);
    expectNothingOf("2012", ["2013", "2014", "2015", "2016"]);
    expect([until(), asked()]).toEqual([["2013"], []]);
  });

  it("has nothing of a forgotten year that a yes taken back before would have put back", () => {
    const a = shelf("2012");
    accept(home, [a.id], tick());
    another();
    const own = ownYes();
    shelf("2014");
    shelf("2015");
    say({ dates: { to: "2013" } });
    takeBack(home, own.id);
    drop(a);
    expectNothingOf("2012", ["2013", "2014", "2015"]);
    expect(until()).toEqual(["2013"]);
  });

  it("loses a forgotten year from what its yeses put back, also where an answer about it is older than itself", () => {
    const a = shelf("2012"), b = shelf("2014");
    accept(home, [a.id], tick());
    say({ pick: "2012" });
    keepNumber();
    takeBack(home, a.id);
    accept(home, [b.id], tick());
    ownYes();
    drop(b);
    for (const row of rows("SELECT undo FROM suggestions WHERE undo IS NOT NULL")) expect(noPrints(String(row.undo))).not.toContain("2014");
  });

  it("is not asked the very question they answered because they said something else of the line since", () => {
    const a = shelf("2012");
    shelf("2014");
    accept(home, [a.id], tick());
    const { question } = say({ dates: { to: "2013" } });
    keepNumber();
    takeBack(home, a.id);
    say({ choice: "unknown" });
    ownYes();
    expect(rows("SELECT 'node:' || id AS about FROM career_nodes")).toEqual([{ about: answers()[0]!.about }]);
    expect(asked().map((one) => one.question)).not.toContain(question);
  });
});

describe("one firm under two names, where a pass took a job in because of the answer and the paper of the first name is forgotten", () => {
  const at = (name: string, firm: string): Paper => {
    const words = `Sheet ${(n += 1)}: ${name} at ${firm}.`, { link } = addDocument(home, { name: `sheet-${n}.txt`, text: words }, tick());
    suggest(home, { source: link, passage: words, change: { do: "fact", kind: "role", name, employer: firm } }, tick());
    return { link, id: rows("SELECT max(id) AS id FROM suggestions")[0]!.id };
  };
  it.each([["the other name is picked", { pick: "Gullwing Ferry Co" }, true], ["they are the same", { choice: "same" }, false]] as const)("%s: taken back, the job waits again and nothing is left of that name", async (_, more, renumbered) => {
    const a = at("Deckhand", "Gullwing Ferries");
    accept(home, [a.id], tick());
    at("Cook", "Gullwing Ferry Co");
    const one = say(more, "employer_spelling");
    await pass();
    expect(facts()).toEqual(["Cook ?-?", "Deckhand ?-?"]);
    drop(a);
    const [row] = answers();
    expect([row!.question !== one.question, JSON.parse(row!.undo).afterPrint], "it goes by another number when that name is nowhere on the firm").toEqual([renumbered, one.print]);
    takeBackAnswer(home, one.print, one.question, tick());
    expect([answers(), rows("SELECT state FROM suggestions").map((one) => one.state), rows("SELECT name FROM career_nodes")]).toEqual([[], ["waiting"], []]);
    for (const file of fs.readdirSync(home, { withFileTypes: true })) if (file.isFile()) expect(fs.readFileSync(path.join(home, file.name)).includes("Gullwing Ferries"), file.name).toBe(false);
  });

  it("the firm stays when another paper gives it", async () => {
    const a = at("Deckhand", "Gullwing Ferries"), also = at("Bosun", "Gullwing Ferries");
    accept(home, [a.id, also.id], tick());
    at("Cook", "Gullwing Ferry Co");
    const one = say({ pick: "Gullwing Ferry Co" }, "employer_spelling");
    await pass();
    drop(a);
    takeBackAnswer(home, one.print, one.question, tick());
    expect([facts(), rows("SELECT name FROM career_nodes WHERE kind = 'employer'").map((row) => row.name)]).toEqual([["Bosun ?-?"], ["Gullwing Ferries"]]);
  });
});
