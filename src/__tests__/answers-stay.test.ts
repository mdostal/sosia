// An answer on a job card is kept under a print of what was asked. After a forget the same question is asked again only when
// one of its own sides went with the paper; and then the print of that side is in no file (src/question-sides.ts). Each is
// done twice: as answers are kept now, with who gave each side, and as an earlier Sosia kept them, without. All made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeBackup } from "../backup.ts";
import { careerCards } from "../career-cards.ts";
import { answerQuestion, conflictsOf, datesPrint, takeBackAnswer, type Question } from "../card-questions.ts";
import { forget } from "../forget.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { accept, addDocument, addOwnFact, suggest, takeBack, write, type Change } from "../record.ts";
import { samePrint } from "../same-name-key.ts";

let root: string, home: string, n: number;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-answers-stay-"));
  home = path.join(root, "twin");
  n = 0;
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const at = (): { now: string } => ({ now: new Date(Date.parse("2026-07-01T10:00:00.000Z") + 60_000 * (n += 1)).toISOString() });
const read = <T>(work: (db: DatabaseSync) => T): T => { const db = openTwin(home); try { return work(db); } finally { db.close(); } };
const all = (sql: string, ...args: Array<string | number>) => read((db) => db.prepare(sql).all(...args) as Array<Record<string, string | number | null>>);
const waits = (change: Change, words: string): { id: number; link: string } => {
  const { link } = addDocument(home, { name: `sheet-${(n += 1)}.txt`, text: words }, at());
  expect(suggest(home, { source: link, passage: words, change }, at())).not.toBe("refused");
  return { id: Number(all("SELECT max(id) AS id FROM suggestions")[0]!.id), link };
};
const asked = (kind: string): Question[] => read((db) => careerCards(db, { limit: 100 }).cards.flatMap((card) => card.lines).flatMap((line) => conflictsOf(db, line)).filter((one) => one.kind === kind));
const rows = () => all("SELECT question, answer, undo FROM question_answers");
const answer = (kind: string, choice: string, from: string): { print: string; question: string } => {
  const [q] = asked(kind);
  expect(q, `${kind} is asked`).toBeDefined();
  const done = answerQuestion(home, { print: q!.print, question: q!.question, choice }, at());
  expect(asked(kind)).toEqual([]);
  if (from === "before") write(home, (db) => void db.prepare("UPDATE question_answers SET undo = json_remove(undo, '$.sides')").run());
  return { print: done.print, question: q!.question };
};
/** Every file of the folder that has this in it, and every file in a backup. Look for a word that no print can have by chance: with letters outside a to f. */
const traces = (value: string): string[] => fs.readdirSync(home, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).flatMap((one) => {
  const file = path.join(one.parentPath, one.name), own = fs.readFileSync(file).includes(value) ? [one.name] : [];
  if (!one.name.endsWith(".sosia")) return own;
  const db = new DatabaseSync(file, { readOnly: true });
  try { return [...own, ...(db.prepare("SELECT path, data FROM files WHERE kind = 'file'").all() as Array<{ path: string; data: Uint8Array }>).filter((row) => Buffer.from(row.data).includes(value)).map((row) => `${one.name}:${row.path}`)]; } finally { db.close(); }
});
const SHELF = { do: "fact", kind: "project", name: "Long Shelf" } as const;
const job = (name: string, employer: string, dates: { from?: string; to?: string } = {}): Change => ({ do: "fact", kind: "role", name, employer, ...dates });

describe.each(["now", "before"] as const)("an answer kept as %s", (from) => {
  it("about two facts of one name is not asked again when a date of one goes", () => {
    const a = waits({ ...SHELF, from: "2019-04" }, "Long Shelf, from April 2019."), b = waits(SHELF, "Long Shelf, plain sheet.");
    accept(home, [...new Set([a.id, b.id])], at());
    const print = samePrint(1, 2);
    write(home, (db) => void db.prepare("INSERT INTO question_answers (question, kind, about, answer, suggestion_ids, undo, state, answered_at) VALUES (?, 'one_or_two', 'node:1', 'two', '[]', ?, 'answered', ?)").run(print, JSON.stringify({ kind: "one_or_two", shownPrint: "", afterPrint: "", pair: [1, 2] }), at().now));
    forget(home, a.link, at());
    expect(rows().map((row) => row.question)).toEqual([print]);
  });

  it.each(["other", "unknown"])("about the spelling of an employer is not asked again when the years of a job go (%s)", (choice) => {
    const a = waits(job("Systems developer", "Gullwing Ferries", { from: "2018", to: "2021" }), "Systems developer, Gullwing Ferries, 2018-2021.");
    waits(job("Systems developer", "Gullwing Ferries"), "Systems developer, Gullwing Ferries.");
    waits(job("Night lead", "Gullwing Ferry Co"), "Night lead, Gullwing Ferry Co.");
    answer("employer_spelling", choice, from);
    forget(home, a.link, at());
    expect(asked("employer_spelling")).toEqual([]);
    expect(rows()).toHaveLength(1);
  });

  it("about the version of a certificate is not asked again when its year goes", () => {
    const say = (name: string, more: object, words: string) => waits({ do: "fact", kind: "certification", name, issuer: "Tidewell Institute", ...more } as Change, words);
    const a = say("Harbour safety 4", { from: "2019" }, "Harbour safety 4, Tidewell Institute, 2019.");
    say("Harbour safety 4", {}, "Harbour safety 4, Tidewell Institute.");
    say("Harbour safety 5", {}, "Harbour safety 5, Tidewell Institute.");
    answer("version", "unknown", from);
    forget(home, a.link, at());
    expect(asked("version")).toEqual([]);
  });

  it("about dates is not asked again when another paper still gives the same year, or the paper gave another", () => {
    const a = waits({ ...SHELF, from: "1992-04" }, "Long Shelf, from April 1992."), b = waits({ ...SHELF, from: "1992-04" }, "Long Shelf, 1992, again.");
    waits({ ...SHELF, from: "1991-03" }, "Long Shelf, from March 1991.");
    const other = waits({ ...SHELF, name: "Wide Shelf", from: "1988" }, "Wide Shelf, from 1988.");
    const { question } = answer("dates", "unknown", from);
    for (const link of [other.link, a.link]) {
      forget(home, link, at());
      expect([asked("dates"), rows().map((row) => row.question)]).toEqual([[], [question]]);
    }
    forget(home, b.link, at());
    expect(traces(question)).toEqual([]);
  });

  it.each(["typed over", "taken back"])("keeps no print of a year that had left the fact before (%s)", async (how) => {
    const a = waits({ ...SHELF, from: "1992-04" }, "Long Shelf, from April 1992.");
    accept(home, [a.id], at());
    waits({ ...SHELF, from: "1991-03" }, "Long Shelf, from March 1991.");
    const { question } = answer("dates", "unknown", from);
    expect(question).toBe(datesPrint("node:1", ["1991", "1992"], []));
    if (how === "typed over") addOwnFact(home, { ...SHELF, from: "1995-01" }, at());
    else takeBack(home, a.id);
    await makeBackup({ home, now: new Date(at().now) });
    expect(traces(question).length).toBeGreaterThan(0);
    forget(home, a.link, at());
    expect(traces(question)).toEqual([]);
  });
});

describe("a window that was open during a forget", () => {
  it("still takes an answer back, or says that part of it was forgotten", () => {
    const a = waits({ ...SHELF, from: "1992-04" }, "Long Shelf, from April 1992.");
    accept(home, [a.id], at());
    waits({ ...SHELF, from: "1991-03" }, "Long Shelf, from March 1991.");
    const first = answer("dates", "unknown", "now");
    addOwnFact(home, { ...SHELF, from: "1995-01" }, at());
    forget(home, a.link, at());
    expect(rows()).toHaveLength(1);
    takeBackAnswer(home, first.print, first.question);
    expect(rows()).toEqual([]);

    const b = waits(job("Glaze Maker", "Quill Kilns", { from: "2018" }), "Glaze Maker, Quill Kilns, 2018."), c = waits(job("Glaze Maker", "Quill Kilns", { from: "2016" }), "Glaze Maker, Quill Kilns, 2016.");
    waits(job("Glaze Maker", "Quill Kilns", { from: "2014" }), "Glaze Maker, Quill Kilns, 2014.");
    expect(c.id).toBeGreaterThanOrEqual(b.id);
    const q = asked("dates").find((one) => one.choices.some((choice) => choice.label === "2018"))!;
    const second = answerQuestion(home, { print: q.print, question: q.question, choice: "unknown" }, at());
    forget(home, b.link, at());
    expect(rows()).toHaveLength(1);
    expect(() => takeBackAnswer(home, second.print, q.question)).toThrow("Part of this answer was forgotten; it cannot be taken back.");
    expect(() => takeBackAnswer(home, "answer.0", "nothing")).toThrow("No answer is stored for that question.");
  });
});

describe("a forget that stopped at a backup", () => {
  it("is finished by forgetting the same paper again", async () => {
    const words = "Long Shelf, code qwintzolk.", a = waits(SHELF, words);
    accept(home, [a.id], at());
    const { file } = await makeBackup({ home, now: new Date(at().now) });
    fs.chmodSync(file, 0o400);
    expect(() => forget(home, a.link, at())).toThrow();
    expect(all("SELECT id FROM documents")).toEqual([]);
    fs.chmodSync(file, 0o600);
    // Nothing of its words is kept meanwhile, and a backup made now does not take the note along.
    expect(fs.readdirSync(home).filter((name) => !name.endsWith("backups") && fs.statSync(path.join(home, name)).isFile() && fs.readFileSync(path.join(home, name)).includes("qwintzolk"))).toEqual([]);
    expect(forget(home, a.link, at()).name).not.toContain("sheet");
    expect(traces("qwintzolk")).toEqual([]);
    expect(fs.readdirSync(home).filter((name) => name.includes("unfinished"))).toEqual([]);
    expect(() => forget(home, a.link, at())).toThrow("No document 1");
  });

  it("is finished as well by forgetting another one, that has its number by now", async () => {
    const a = waits(SHELF, "Long Shelf, code qwintzolk.");
    const { file } = await makeBackup({ home, now: new Date(at().now) });
    fs.chmodSync(file, 0o400);
    expect(() => forget(home, a.link, at())).toThrow();
    fs.chmodSync(file, 0o600);
    const b = waits({ ...SHELF, name: "Wide Shelf" }, "Wide Shelf, code vosprumly.");
    expect(b.link).toBe(a.link);
    forget(home, b.link, at());
    expect([traces("qwintzolk"), traces("vosprumly")]).toEqual([[], []]);
  });
});
