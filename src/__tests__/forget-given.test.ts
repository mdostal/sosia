// A fact that stays when a paper is forgotten: each value it holds stays while somebody else gives it, and goes when only
// the forgotten paper gave it (forget-given.ts). Every name here is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runAuto } from "../auto-accept.ts";
import { makeBackup } from "../backup.ts";
import { answerQuestion, conflictsOf } from "../card-questions.ts";
import { careerCards } from "../career-cards.ts";
import { forget } from "../forget.ts";
import { upsertCareerNode } from "../graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { joinFacts, undoJoin } from "../join.ts";
import { accept, addDocument, suggest, takeBack, write, type Change } from "../record.ts";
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
    expect(named("Long Shelf")).toMatchObject({ key: "long shelf", attributes: "{}" });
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
});
