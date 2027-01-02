// A fact that stays when a paper is forgotten: each value it holds stays while somebody else gives it, and goes when only
// the forgotten paper gave it (forget-given.ts). Every name here is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runAuto, undoAuto } from "../auto-accept.ts";
import { makeBackup } from "../backup.ts";
import { answerQuestion, conflictsOf } from "../card-questions.ts";
import { careerCards } from "../career-cards.ts";
import { forget } from "../forget.ts";
import { upsertCareerNode } from "../graph/index.ts";
import { foldText } from "../graph/text-key.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { joinFacts, undoJoin } from "../join.ts";
import { keyPrint, valuePrint } from "../join-fill.ts";
import { holdPaper } from "../paper-hold.ts";
import { accept, addDocument, sayYesToFact, suggest, takeBack, write, type Change } from "../record.ts";
import { read } from "./interview-fixture.ts";

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW };
/** A word only the forgotten paper has, a year only it has, and the line every paper has. */
const WORD = "zqonlya", YEAR = "1987", LINE = "Glaze Maker at Quill Kilns, led the kiln rebuild.";
const OWN = `The ${WORD} pit was lined with brick.`;
type Fact = Extract<Change, { do: "fact" }>;
type More = Partial<Fact>;

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-given-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Juno Pell"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const paper = (name: string, more = `Nothing else in ${name}.`): string => addDocument(home, { name: `${name}.txt`, text: `${LINE}\n${more}` }, at).link;
const maxId = (): number => read(home, (db) => Number((db.prepare("SELECT MAX(id) AS id FROM suggestions").get() as { id: number }).id));
const say = (doc: string, change: More & Pick<Fact, "kind" | "name">, program?: string): number => {
  suggest(home, { source: `${doc}#line=1`, place: "line 1", passage: LINE, change: { do: "fact", ...change }, ...(program ? { program } : {}) }, at);
  return maxId();
};
const yes = (doc: string, change: More & Pick<Fact, "kind" | "name">, edit?: More): number => {
  const id = say(doc, change), [done] = accept(home, [id], { ...at, ...(edit ? { change: { do: "fact", ...change, ...edit } as never } : {}) });
  return Number(done!.link.split("/")[1]);
};
type Row = { id: number; key: string; summary: string | null; valid_from: string | null; valid_to: string | null; attributes: string };
const row = (id: number): Row => read(home, (db) => db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(id) as unknown as Row);
const named = (name: string): Row => read(home, (db) => db.prepare("SELECT * FROM career_nodes WHERE name = ?").get(name) as unknown as Row);
function holding(word: string, dir = home): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? holding(word, full) : fs.readFileSync(full).includes(word) ? [path.relative(home, full)] : [];
  });
}
const pass = (level: "careful" | "wide") => runAuto(home, { level, now: NOW, open: true });
/** Forgets with a snapshot and a backup in the folder. */
async function forgotten(...docs: string[]): Promise<void> {
  if (!fs.existsSync(path.join(home, "twin.db.before-x"))) {
    fs.copyFileSync(twinDbPath(home), path.join(home, "twin.db.before-x"));
    await makeBackup({ home, now: new Date(NOW) });
  }
  for (const doc of docs) forget(home, doc, at);
}
/** The owner picks a date on the card of the line where the papers disagree. */
function pickDates(year: string): void {
  const question = read(home, (db) => careerCards(db, { limit: 100 }).cards.flatMap((card) => card.lines).flatMap((line) => conflictsOf(db, line))).find((one) => one.kind === "dates")!;
  answerQuestion(home, { print: question.print, question: question.question, choice: question.choices.find((one) => one.label.includes(year))!.choice }, at);
}
const ROLE = { kind: "role", name: "Glaze Maker", employer: "Quill Kilns", from: "2011", to: "2013" } as const;
const SKILL = { kind: "skill", name: "Kiln rebuilding" } as const;

describe("what only the forgotten paper gave goes", () => {
  it("the summary of a role that a pass took in from two others", async () => {
    const a = paper("a", OWN), b = paper("b"), c = paper("c");
    say(b, ROLE);
    say(c, ROLE);
    await pass("careful");
    yes(a, { ...ROLE, summary: OWN });
    expect(named("Glaze Maker").summary).toBe(OWN);
    await forgotten(a);
    expect(named("Glaze Maker")).toMatchObject({ summary: null, valid_from: "2011", valid_to: "2013" });
    expect(holding(WORD)).toEqual([]);
  });

  it("a summary two papers of one suggestion gave, when the second is forgotten too", async () => {
    const [a, b] = [paper("a", OWN), paper("b", `Here too. ${OWN}`)], [c, d] = [paper("c"), paper("d")];
    say(c, ROLE);
    say(d, ROLE);
    await pass("careful");
    say(a, { ...ROLE, summary: OWN }, "gigradar");
    const id = say(b, { ...ROLE, summary: OWN }, "gigradar");
    expect(read(home, (db) => JSON.parse(String((db.prepare("SELECT sources FROM suggestions WHERE id = ?").get(id) as { sources: string }).sources)))).toHaveLength(2);
    accept(home, [id], at);
    await forgotten(a);
    expect(named("Glaze Maker").summary).toBe(OWN);
    await forgotten(b);
    expect(named("Glaze Maker")).toMatchObject({ summary: null, valid_from: "2011" });
    expect(holding(WORD)).toEqual([]);
  });

  it("a certificate's number, its giver and an employer's name", async () => {
    const a = paper("a", `Number ${WORD}-44.`), b = paper("b"), c = paper("c"), cert = { kind: "certification", name: "Harbour Safety" } as const;
    say(a, { ...cert, issuer: "Marsh Board", credentialId: `${WORD}-44` });
    say(b, { ...cert, issuer: "Marsh Board" });
    say(c, { ...cert, issuer: "Marsh Board" });
    await pass("careful");
    expect(named("Harbour Safety").attributes).toContain(WORD);
    await forgotten(a);
    expect(named("Harbour Safety").attributes).not.toContain(WORD);
    expect(JSON.parse(named("Harbour Safety").attributes)).toMatchObject({ issuer: "Marsh Board" });
    expect(holding(WORD)).toEqual([]);
  });

  it("the giver of a certificate and the employer of a role, also from the key of the fact", async () => {
    const a = paper("a", `For the ${WORD} board.`), b = paper("b");
    const cert = yes(a, { kind: "certification", name: "Harbour Safety", issuer: `${WORD} board` }), role = yes(a, { kind: "role", name: "Glaze Maker", employer: `${WORD} works`, from: YEAR });
    yes(b, { kind: "certification", name: "Harbour Safety" });
    write(home, (db) => db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, created_at) VALUES (?, 'document', ?, ?, ?)").run(`node:${role}`, `${b}#line=1`, LINE, NOW));
    await forgotten(a);
    expect(row(cert)).toBeTruthy();
    expect(row(role)).toMatchObject({ valid_from: null });
    expect(row(role).key).not.toContain(YEAR);
    expect(holding(WORD)).toEqual([]);
  });

  it("an employer that only one of two papers of a suggestion named, with the link to it", async () => {
    const a = paper("a", `For the ${WORD} works.`), b = paper("b"), shelf = { kind: "project", name: "Long Shelf" } as const;
    say(b, shelf);
    const id = say(a, { ...shelf, employer: `${WORD} works` });
    accept(home, [id], at);
    expect(named(`${WORD} works`)).toBeTruthy();
    await forgotten(a);
    expect(named("Long Shelf")).toMatchObject({ key: "long shelf", attributes: '{"ownerSaw":[]}' });
    expect(holding(WORD)).toEqual([]);
  });

  it("but not while a paper that waits names that employer too", async () => {
    const [a, b, c] = [paper("a"), paper("b"), paper("c")], shelf = { kind: "project", name: "Long Shelf" } as const, there = { ...shelf, employer: `${WORD} works` };
    say(b, shelf);
    accept(home, [say(a, there)], at);
    say(c, { ...there, to: "2013" });
    const links = (): number => read(home, (db) => db.prepare("SELECT 1 FROM career_edges").all().length);
    await forgotten(a);
    expect([links(), JSON.parse(named("Long Shelf").attributes).suggestionEmployer]).toEqual([1, `${WORD} works`]);
    await forgotten(c);
    expect(links()).toBe(0);
    expect(holding(WORD)).toEqual([]);
  });

  it("a date a pass took from it alone", async () => {
    const a = paper("a"), b = paper("b"), c = paper("c"), { to: _to, ...since } = ROLE;
    say(a, ROLE);
    say(b, since);
    say(c, since);
    await pass("wide");
    expect(named("Glaze Maker")).toMatchObject({ valid_from: "2011", valid_to: "2013" });
    await forgotten(a);
    expect(named("Glaze Maker")).toMatchObject({ valid_from: "2011", valid_to: null });
  });

  it("in older snapshots too, which lack tables and columns", async () => {
    const a = paper("a", OWN), b = paper("b"), lacks = ["DROP TABLE twin_meta", "DROP TABLE joins", "DROP TABLE question_answers", "DROP TABLE auto_accept_suggestions; DROP TABLE auto_ratings; DROP TABLE auto_accepts", "DROP TABLE owner_yes", "DROP TABLE find_index", "ALTER TABLE suggestions DROP COLUMN sources"];
    yes(a, { ...SKILL, summary: OWN, from: YEAR });
    yes(b, SKILL);
    for (const [n, sql] of lacks.entries()) {
      const file = path.join(home, `twin.db.before-${n}`);
      fs.copyFileSync(twinDbPath(home), file);
      const db = new DatabaseSync(file);
      db.exec(sql);
      db.close();
    }
    await forgotten(a);
    expect(holding(WORD)).toEqual([]);
    for (const n of lacks.keys()) {
      const db = new DatabaseSync(path.join(home, `twin.db.before-${n}`));
      expect(db.prepare("SELECT summary, valid_from FROM career_nodes").all(), lacks[n]).toMatchObject([{ summary: null, valid_from: null }]);
      db.close();
    }
  });

  it("dates that a pick wrote over, from the key and from a later yes", async () => {
    const a = paper("a"), b = paper("b"), id = yes(a, { ...ROLE, from: YEAR });
    say(b, { ...ROLE, from: "1988" });
    pickDates("1988");
    accept(home, [maxId()], { ...at, target: id });
    expect(row(id).key).toContain(YEAR);
    await forgotten(a);
    expect(row(id)).toMatchObject({ valid_from: "1988", valid_to: "2013" });
    expect(read(home, (db) => JSON.stringify(["career_nodes", "suggestions", "question_answers"].map((table) => db.prepare(`SELECT * FROM ${table}`).all())))).not.toContain(YEAR);
  });

  it("a date the owner picked that only the fact joined into it gave", async () => {
    for (const more of [false, true]) {
      const [a, b] = [paper(`a${more}`), paper(`b${more}`)], { from: _from, to: _to, ...role } = ROLE, name = more ? "Kiln" : "Glaze";
      const keep = yes(a, { ...role, name: `${name} Maker`, from: "2011" }), drop = yes(b, { ...role, name: `${name} Lead`, from: YEAR });
      // The joined fact stays when another paper gives it too, and only its date goes.
      if (more) accept(home, [say(paper("c"), { ...role, name: `${name} Lead` })], { ...at, target: drop });
      joinFacts(home, keep, drop, { now: new Date(NOW) });
      pickDates(YEAR);
      expect(row(keep).valid_from).toBe(YEAR);
      await forgotten(b);
      expect(row(keep).valid_from).toBe("2011");
      expect(holding(YEAR)).toEqual([]);
      expect(read(home, (db) => db.prepare("SELECT undo FROM question_answers").all())).toEqual([]);
    }
  });

  it("the print of a picked start, while the end that was picked with it stays", async () => {
    const [a, b, c] = [paper("a"), paper("b"), paper("c")], { from: _from, to: _to, ...role } = ROLE, ended = { ...role, to: "2013" };
    say(a, { ...ended, from: YEAR });
    say(b, ended);
    say(paper("d"), ended);
    await pass("wide");
    const { id } = named("Glaze Maker");
    expect(row(id)).toMatchObject({ valid_from: YEAR, valid_to: "2013" });
    say(c, { ...role, from: "2001", to: "2015" });
    pickDates(YEAR);
    const picked = (): string => JSON.stringify(read(home, (db) => db.prepare("SELECT undo FROM question_answers").all()));
    expect(picked()).toContain(valuePrint(YEAR));
    await forgotten(a);
    expect(row(id)).toMatchObject({ valid_to: "2013" });
    expect(row(id).valid_from).not.toBe(YEAR);
    expect(picked()).not.toContain(valuePrint(YEAR));
    expect(picked()).toContain(valuePrint("2013"));
  });

  it("a start that a pick wrote over, after the paper that had waited beside it is forgotten first", async () => {
    const [a, b, c] = [paper("a"), paper("b"), paper("c")], { from: _, ...role } = ROLE;
    const fact = yes(a, { ...role, from: YEAR });
    say(b, role);
    say(c, { ...role, from: "2011" });
    pickDates("2011");
    accept(home, [maxId()], at);
    expect(row(fact)).toMatchObject({ valid_from: "2011" });
    await forgotten(b, a);
    expect(holding(YEAR)).toEqual([]);
    expect(row(fact)).toMatchObject({ valid_from: "2011" });
  });

  it("the exact day goes, and the year another paper gives stays", async () => {
    const a = paper("a"), b = paper("b"), id = yes(a, { ...SKILL, from: "2011-03-05" });
    yes(b, { ...SKILL, from: "2011" });
    await forgotten(a);
    expect(row(id).valid_from).toBe("2011");
  });

  it("whoever gave it last, a yes, a pass or what waits, in any order", async () => {
    for (const order of ["abc", "acb", "bac", "bca", "cab", "cba"]) {
      const docs = Object.fromEntries(["a", "b", "c", "d"].map((name) => [name, paper(`${order}-${name}`)])), skill = { kind: "skill", name: `Firing ${order}` } as const, says = { ...skill, summary: `${WORD} ${order}`, from: YEAR };
      const id = yes(docs.a!, says);
      yes(docs.b!, says);
      yes(docs.d!, skill);
      say(docs.c!, says); // Waits.
      for (const [n, one] of [...order].entries()) {
        forget(home, docs[one]!, at);
        expect(row(id), `${order} ${n}`).toMatchObject(n < 2 ? { summary: says.summary, valid_from: YEAR } : { summary: null, valid_from: null });
      }
      expect(holding(WORD), order).toEqual([]);
    }
  });

  it("from the row a later yes keeps for taking it back, and from the other yes of a certificate", async () => {
    const a = paper("a", OWN), b = paper("b"), c = paper("c"), id = yes(a, { ...SKILL, summary: OWN, from: YEAR });
    yes(b, SKILL);
    const last = say(c, SKILL);
    accept(home, [last], { ...at, change: { do: "fact", ...SKILL, summary: "My own words" } });
    const cert = { kind: "certification", name: "Harbour Safety" } as const;
    yes(a, { ...cert, credentialId: `${WORD}-44` });
    yes(b, { ...cert, issuer: "Marsh Board" });
    await forgotten(a);
    expect(holding(WORD)).toEqual([]);
    takeBack(home, last);
    expect(row(id)).toMatchObject({ summary: null, valid_from: null });
  });

  it("from the fact that got it through a join, which stays joined", async () => {
    const a = paper("a", OWN), b = paper("b"), c = paper("c"), keep = yes(b, SKILL), drop = yes(a, { kind: "skill", name: "Rebuilding kilns", summary: OWN, from: YEAR });
    yes(c, { kind: "skill", name: "Rebuilding kilns" });
    const { join } = joinFacts(home, keep, drop, { now: new Date(NOW), sameName: true });
    expect(row(keep)).toMatchObject({ summary: OWN, valid_from: YEAR });
    await forgotten(a);
    expect(row(keep)).toMatchObject({ summary: null, valid_from: null });
    expect(holding(WORD)).toEqual([]);
    undoJoin(home, join, { now: new Date(NOW) });
    expect(row(drop)).toMatchObject({ summary: null, valid_from: null });
  });
});

describe("what somebody else gives stays", () => {
  it("a fact joined into it, until that one is forgotten too", async () => {
    const a = paper("a", OWN), b = paper("b"), c = paper("c", `As well: ${OWN}`), says = { summary: OWN, from: YEAR }, keep = yes(a, { ...SKILL, ...says });
    yes(b, SKILL);
    const drop = yes(c, { kind: "skill", name: "Rebuilding kilns", ...says });
    joinFacts(home, keep, drop, { now: new Date(NOW) });
    await forgotten(a);
    expect(row(keep)).toMatchObject({ summary: OWN, valid_from: YEAR });
    await forgotten(c);
    expect(row(keep)).toMatchObject({ summary: null, valid_from: null });
    expect(holding(WORD)).toEqual([]);
  });

  it("what a paper said under the name of a fact that was joined into it and is out again", async () => {
    const [a, b] = [paper("a"), paper("b")], keep = yes(a, { ...SKILL, summary: OWN }), other = yes(a, { kind: "skill", name: "Ash glazing" });
    joinFacts(home, keep, other, { now: new Date(NOW) });
    const last = say(b, { kind: "skill", name: "Ash glazing", summary: OWN });
    accept(home, [last], at);
    await forgotten(a);
    expect(row(keep).summary).toBe(OWN);
    takeBack(home, last);
    await forgotten(b);
    expect(holding(WORD)).toEqual([]);
  });

  it("a date the owner picked, as long as a paper that gives it is there", async () => {
    const a = paper("a"), b = paper("b"), c = paper("c"), d = paper("d"), { to: _to, ...since } = ROLE;
    const id = yes(a, ROLE);
    yes(d, since);
    say(b, ROLE);
    say(c, { ...ROLE, to: "2014" });
    pickDates("2013");
    await forgotten(a);
    expect(row(id)).toMatchObject({ valid_from: "2011", valid_to: "2013" });
    await forgotten(b);
    expect(row(id)).toMatchObject({ valid_from: "2011", valid_to: null });
  });

  it("what stood there before, also when the yes had written over it", async () => {
    const a = paper("a", OWN), b = paper("b");
    const id = write(home, (db) => upsertCareerNode({ kind: "skill", name: SKILL.name, summary: "From an import", validFrom: YEAR, confirmationState: "inferred" }, { db, now: NOW }).id);
    expect(yes(a, { ...SKILL, summary: OWN, from: YEAR })).toBe(id);
    yes(b, SKILL);
    await forgotten(a);
    expect(row(id)).toMatchObject({ summary: "From an import", valid_from: YEAR });
    expect(holding(WORD)).toEqual([]);
  });

  it("the owner's own words, also after every paper that says the same is forgotten", async () => {
    const a = paper("a"), b = paper("b"), c = paper("c"), id = yes(a, { ...SKILL, summary: "Of the paper" }, { summary: "I rebuilt kilns", from: "2001" });
    yes(b, { ...SKILL, summary: "I rebuilt kilns" });
    yes(c, SKILL);
    await forgotten(a, b);
    expect(row(id)).toMatchObject({ summary: "I rebuilt kilns", valid_from: "2001" });
  });

  it("the number of a certificate they typed with a yes, when the paper that had given it is forgotten, held before or not", async () => {
    for (const hold of [false, true]) {
      const [a, b] = [paper(`a${hold}`), paper(`b${hold}`)], cert = { kind: "certification", name: hold ? "Reef Watch" : "Harbour Watch" } as const;
      const id = yes(a, { ...cert, credentialId: "HW-12" });
      accept(home, [say(b, cert)], { ...at, change: { do: "fact", ...cert, credentialId: "HW-12" } as never });
      if (hold) holdPaper(home, Number(a.split("/")[1]));
      await forgotten(a);
      expect(JSON.parse(row(id).attributes)).toMatchObject({ credentialId: "HW-12" });
    }
  });

  it("but not a number that the record filled in with that yes", async () => {
    const [a, b] = [paper("a"), paper("b")], cert = { kind: "certification", name: "Harbour Watch" } as const, id = yes(a, { ...cert, credentialId: WORD });
    yes(b, cert);
    await forgotten(a);
    expect(holding(WORD)).toEqual([]);
    expect(row(id)).toBeTruthy();
  });
});

describe("a print of a value never outlives the fact or the value", () => {
  const DAY = `${YEAR}-03`, PRINT = keyPrint(JSON.stringify(["valid_from", DAY]));
  const marks = (): unknown[] => read(home, (db) => db.prepare("SELECT key, value FROM twin_meta WHERE key LIKE 'given:%'").all());
  /** Three papers say the role, two of them the start, and the first is forgotten: the role stays with a mark, also in the copies. */
  async function marked(take: (ids: number[]) => unknown): Promise<[string, string, number]> {
    const [a, b, c] = [paper("a"), paper("b"), paper("c")], { from: _, ...role } = ROLE;
    await take([say(a, { ...role, from: DAY }), say(b, { ...role, from: DAY }), say(c, { ...role, from: DAY })]);
    forget(home, a, at);
    expect(JSON.stringify(marks())).toContain(PRINT);
    fs.copyFileSync(twinDbPath(home), path.join(home, "twin.db.before-x"));
    await makeBackup({ home, now: new Date(NOW) });
    expect(holding(PRINT).length).toBeGreaterThanOrEqual(3);
    return [b, c, named("Glaze Maker").id];
  }
  const none = async (...docs: string[]): Promise<void> => {
    expect(marks()).toEqual([]);
    for (const doc of docs) forget(home, doc, at);
    for (const word of [PRINT, "given:", DAY]) expect(holding(word)).toEqual([]);
  };

  it("when what a pass took in is undone", async () => {
    const [b, c] = await marked(() => pass("wide"));
    await undoAuto(home, { all: true }, { now: NOW, open: true });
    expect(named("Glaze Maker")).toBeUndefined();
    await none(b, c);
  });

  it("when the yeses are taken back", async () => {
    const [a, b, c] = [paper("a"), paper("b"), paper("c")], id = yes(b, SKILL), first = maxId(), print = keyPrint(JSON.stringify(["summary", foldText(OWN).trim()]));
    yes(a, { ...SKILL, summary: OWN }, { summary: OWN });
    yes(c, { ...SKILL, summary: OWN, to: "2014" });
    const last = maxId();
    await forgotten(a);
    expect(JSON.stringify(marks())).toContain(print);
    takeBack(home, last);
    takeBack(home, first);
    expect(row(id)).toBeUndefined();
    await none(b, c);
    expect([...holding(print), ...holding(WORD)]).toEqual([]);
  });

  it("when the fact is joined into another and out again, and is forgotten", async () => {
    const [b, c, drop] = await marked(() => pass("wide")), d = paper("d"), keep = yes(d, { kind: "role", name: "Glazer", employer: "Quill Kilns" });
    joinFacts(home, keep, drop, { now: new Date(NOW), sameName: true });
    undoJoin(home, 1, { now: new Date(NOW) });
    joinFacts(home, keep, drop, { now: new Date(NOW), sameName: true });
    for (const doc of [b, c]) forget(home, doc, at);
    await none();
  });

  it("when the fact stays and has another value, by whatever wrote it", async () => {
    const [b, c, id] = await marked(() => pass("wide"));
    write(home, (db) => db.prepare("UPDATE career_nodes SET valid_from = NULL, key = 'glaze maker' WHERE id = ?").run(id));
    expect(JSON.stringify(marks())).not.toContain(PRINT);
    for (const doc of [b, c]) forget(home, doc, at);
    await none();
  });

  it("when an older step left one: the next forget takes it", async () => {
    const [a, b] = [paper("a"), paper("b")];
    yes(b, SKILL);
    const db = new DatabaseSync(twinDbPath(home));
    setMeta(db, "given:99", JSON.stringify([PRINT]));
    db.close();
    fs.copyFileSync(twinDbPath(home), path.join(home, "twin.db.before-x"));
    await makeBackup({ home, now: new Date(NOW) });
    forget(home, a, at);
    await none();
  });
});

describe("an employer the owner said yes to", () => {
  const shelf = { kind: "project", name: "Long Shelf" } as const, works = `${WORD} works`;
  /** One suggestion from two papers, of which only the first names the employer. */
  const both = (): [string, string, string] => {
    const [a, b, c] = [paper("a"), paper("b", `Also at ${works}.`), paper("c")];
    say(b, shelf, "gigradar");
    say(c, shelf, "gigradar");
    const id = say(a, { ...shelf, employer: works });
    expect(read(home, (db) => JSON.parse((db.prepare("SELECT sources FROM suggestions WHERE id = ?").get(id) as { sources: string }).sources))).toHaveLength(3);
    accept(home, [id], at);
    return [a, b, c];
  };
  const tied = (): number => read(home, (db) => db.prepare("SELECT 1 FROM career_edges").all().length);

  it("stays with its link while another paper of the suggestion is there, and goes with the last one", async () => {
    const [a, b, c] = both();
    sayYesToFact(home, named(works).id, at);
    await forgotten(a);
    expect(named(works)).toBeTruthy();
    expect([tied(), JSON.parse(named("Long Shelf").attributes).suggestionEmployer]).toEqual([1, works]);
    await forgotten(c);
    expect([named(works)?.key, tied()]).toEqual([works, 1]);
    await forgotten(b);
    expect(holding(WORD)).toEqual([]);
  });

  it("goes as before without a yes of its own", async () => {
    const [a] = both();
    await forgotten(a);
    expect([named(works), tied()]).toEqual([undefined, 0]);
  });

  it.each(["first", "last"])("does not stay for a yes that lost its link to it, when the other yes (given %s) is taken back", async (when) => {
    const [a, b, c] = [paper("a"), paper("b"), paper("c")];
    const other = (): void => void yes(b, { kind: "project", name: "Short Bench", employer: works }), lead = (): number => read(home, (db) => Number((db.prepare("SELECT id FROM suggestions WHERE what LIKE '%Short Bench%'").get() as { id: number }).id));
    if (when === "first") other();
    say(a, shelf, "gigradar");
    accept(home, [say(c, { ...shelf, employer: works })], at);
    if (when === "last") other();
    await forgotten(c);
    expect([Boolean(named(works)), tied()]).toEqual([true, 1]);
    takeBack(home, lead());
    expect([named(works), tied(), Boolean(named("Long Shelf"))]).toEqual([undefined, 0, true]);
    await forgotten(b, a);
    expect(holding(WORD)).toEqual([]);
  });

  it("stays when the suggestion of the employer itself came from both", async () => {
    const [a, b] = [paper("a"), paper("b")], employer = { kind: "employer", name: works } as const;
    say(a, employer);
    const id = yes(b, employer);
    await forgotten(a);
    expect(row(id)).toMatchObject({ name: works });
    await forgotten(b);
    expect(holding(WORD)).toEqual([]);
  });
});
