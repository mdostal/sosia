// What Waiting and a review say about a passed test is what a yes does (PANT-4797). Made-up people only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import { upsertCareerNode, type FluencyTier } from "../graph/index.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { listWaiting } from "../owner.ts";
import { accept, listSuggestions, sayNoToFact, suggest, takeBack, type Change } from "../record.ts";
import { readBack, storeAnswer } from "../review.ts";
import { prove, type Level } from "../twin.ts";

let root: string;
let home: string;
let server: AppServer | null = null;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-test-said-"));
  home = path.join(root, "twin");
  makeDemo({ home, mode: "own" });
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(root, { recursive: true, force: true });
});

const NOW = "2026-08-01T10:00:00.000Z";
function read<T>(work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}
function write(work: (db: DatabaseSync) => void): void {
  const db = new DatabaseSync(twinDbPath(home));
  try {
    work(db);
  } finally {
    db.close();
  }
}
/** Every row the yes may touch. The suggestions keep their state apart. */
const tables = (): string => read((db) => JSON.stringify(["career_nodes", "career_evidence", "career_edges", "owner_yes", "find_index", "evidence_set_aside", "held_evidence", "piece_origin", "suggestions"].map((name) => db.prepare(`SELECT * FROM "${name}" ORDER BY 1, 2`).all())));

let made = 0;
beforeEach(() => void (made = 0));
function offer(change: Change, at: { source?: string; passage?: string } = {}): number {
  expect(suggest(home, { source: at.source ?? `https://tests.example/${++made}`, change, passage: at.passage ?? `${change.name} was read here.` }, { now: NOW })).toBe("added");
  return read((db) => Math.max(...listSuggestions(db, "waiting").map((row) => row.id)));
}
const test = (name: string, level: Level, quiz = "Shop quiz"): Change => ({ do: "test", kind: "skill", name, level, test: quiz });
const level = (name: string, value: Level): Change => ({ do: "level", kind: "skill", name, level: value });
const label = (id: number): string => read((db) => listWaiting(db).items.find((row) => row.id === id)!.label!);
const back = (answer: string) => read((db) => readBack(db, answer));
const store = (answer: string) => {
  const shown = back(answer);
  return { ...shown, ids: storeAnswer(home, answer, shown.token, { now: NOW }).yes.map((yes) => yes.id) };
};
const proof = (name: string) => read((db) => prove(db, name)) as { answer: string; level: Level | null; proof: number; evidence: Array<{ from: string; says: string }> };
const tests = (name: string): number => proof(name).evidence.filter((item) => item.from === "test").length;
const ownWords = (name: string): string[] => proof(name).evidence.filter((item) => item.from === "owner").map((item) => item.says);
function propose(name: string, fluencyTier: FluencyTier): void {
  write((db) => void upsertCareerNode({ kind: "skill", name, fluencyTier, confirmationState: "proposed" }, { db, now: NOW }));
}

describe("a review: one sentence for the whole group, and exactly that", () => {
  it("two lower tests: the level stays, and both are kept as tests", () => {
    offer(test("TypeScript", "intermediate", "Quiz A"));
    offer(test("TypeScript", "entry", "Quiz B"));
    const before = tables();
    const { said, store: stored, ids } = store("TypeScript intermediate");
    expect(said).toBe("I will store: TypeScript: stays expert; the tests are added as proof.");
    // The list under the sentence shows the same level.
    expect(stored[0]).toMatchObject({ name: "TypeScript", level: "expert" });
    expect(proof("TypeScript").level).toBe("expert");
    expect(tests("TypeScript")).toBe(2);
    for (const id of ids.reverse()) takeBack(home, id);
    expect(tables()).toBe(before);
  });

  it("a test and a level: the owner's level is what they say, and the test stays a test", () => {
    offer(test("TypeScript", "intermediate"), { source: "https://tests.example/same", passage: "Passed." });
    offer(level("TypeScript", "intermediate"), { source: "https://tests.example/same", passage: "Passed." });
    const before = tables();
    const { said, store: stored, ids } = store("TypeScript intermediate");
    expect(said).toBe("I will store: TypeScript: goes from expert to intermediate; the test is added as proof.");
    expect(stored[0]).toMatchObject({ level: "intermediate" });
    expect(proof("TypeScript")).toMatchObject({ level: "intermediate", proof: 3 });
    expect(tests("TypeScript")).toBe(1);
    for (const id of ids.reverse()) takeBack(home, id);
    expect(tables()).toBe(before);
  });

  it("the same words from the same place, read as a level first, still become a test", () => {
    const first = offer(level("Brazing", "intermediate"), { source: "https://tests.example/same", passage: "Passed." });
    accept(home, [first], { now: NOW });
    const second = offer(test("Brazing", "intermediate"), { source: "https://tests.example/same", passage: "Passed." });
    const before = tables();
    accept(home, [second], { now: NOW });
    expect(tests("Brazing")).toBe(1);
    takeBack(home, second);
    expect(tables()).toBe(before);
  });

  it("a lower and a higher test, and the lower one said: the higher one does not raise it unsaid", () => {
    offer(test("Brazing", "entry", "Quiz A"));
    offer(test("Brazing", "advanced", "Quiz B"));
    expect(store("Brazing entry").said).toBe("I will store: Brazing: stays intermediate; the tests are added as proof.");
    expect(proof("Brazing").level).toBe("intermediate");
    expect(tests("Brazing")).toBe(2);
  });

  it("tests of a new skill: the level the owner said", () => {
    offer(test("Zephyr weaving", "intermediate", "Quiz A"));
    offer(test("Zephyr weaving", "entry", "Quiz B"));
    expect(store("Zephyr weaving entry").said).toBe("I will store: Zephyr weaving: goes to entry; the tests are added as proof.");
    expect(proof("Zephyr weaving")).toMatchObject({ level: "entry", proof: 3 });
  });
});

describe("a review: another level than the test's is the owner's own word", () => {
  it.each([
    ["Brazing", "intermediate", "advanced", "goes from intermediate to advanced; the test is added as proof"],
    ["TypeScript", "intermediate", "expert", "stays expert; the test is added as proof"],
    ["TypeScript", "advanced", "intermediate", "goes from expert to intermediate; the test is added as proof"],
  ] as const)("%s, a test at %s, the owner says %s", (name, passed, says, words) => {
    offer(test(name, passed));
    const before = tables();
    const { said, ids } = store(`${name} ${says}`);
    expect(said).toBe(`I will store: ${name}: ${words}.`);
    expect(proof(name)).toMatchObject({ level: says, proof: 3 });
    expect(tests(name)).toBe(1);
    expect(ownWords(name).some((line) => line.includes(`${name} at ${says} level; a test was passed at ${passed} level (Shop quiz)`))).toBe(true);
    takeBack(home, ids[0]!);
    expect(tables()).toBe(before);
  });
});

describe("the level on file is the one the owner said yes to", () => {
  it("a lower proposal without a yes does not let a test lower the level", () => {
    accept(home, [offer(level("Glassblowing", "expert"))], { now: NOW });
    propose("Glassblowing", "exposure");
    const id = offer(test("Glassblowing", "intermediate"));
    const before = tables();
    expect(label(id)).toBe("Glassblowing: stays expert; the test is added as proof");
    accept(home, [id], { now: NOW });
    expect(proof("Glassblowing").level).toBe("expert");
    takeBack(home, id);
    expect(tables()).toBe(before);
  });

  it("a higher proposal without a yes does not come in with a test, or with a yes to something else", () => {
    accept(home, [offer(level("Enameling", "entry"))], { now: NOW });
    propose("Enameling", "architect");
    accept(home, [offer({ do: "evidence", kind: "skill", name: "Enameling", stance: "affirms" })], { now: NOW });
    expect(proof("Enameling").level).toBe("entry");
    const id = offer(test("Enameling", "intermediate"));
    expect(label(id)).toBe("Enameling: goes from entry to intermediate");
    accept(home, [id], { now: NOW });
    expect(proof("Enameling").level).toBe("intermediate");
  });

  it("a withdrawn skill has no level: a test sets its own", () => {
    propose("Cobol", "architect");
    const node = read((db) => (db.prepare("SELECT id FROM career_nodes WHERE name = 'Cobol'").get() as { id: number }).id);
    const id = offer(test("Cobol", "entry"));
    sayNoToFact(home, node, { now: NOW });
    const before = tables();
    expect(label(id)).toBe("Cobol: goes to entry; the test is added as proof");
    accept(home, [id], { now: NOW });
    expect(proof("Cobol").level).toBe("entry");
    takeBack(home, id);
    expect(tables()).toBe(before);
  });
});

describe("levels that are not known", () => {
  it("a yes to a withdrawn fact does not bring its old level back", () => {
    propose("Cobol", "architect");
    const node = read((db) => (db.prepare("SELECT id FROM career_nodes WHERE name = 'Cobol'").get() as { id: number }).id);
    const id = offer({ do: "evidence", kind: "skill", name: "Cobol", stance: "affirms" });
    sayNoToFact(home, node, { now: NOW });
    const before = tables();
    accept(home, [id], { now: NOW });
    expect(proof("Cobol").level).toBeNull();
    takeBack(home, id);
    expect(tables()).toBe(before);
  });

  it("a test of one of two facts with the same name says no level before the owner picks", () => {
    for (const employer of ["Northwind", "Eastwind"]) accept(home, [offer({ do: "fact", kind: "project", name: "Kiln rebuild", employer })], { now: NOW });
    const id = offer({ do: "test", kind: "project", name: "Kiln rebuild", level: "intermediate", test: "Shop quiz" });
    expect(label(id)).toBe("Kiln rebuild: a test was passed at intermediate level; it never lowers the level");
  });
});

describe("the owner's evidence row", () => {
  it("a lower test: says the test was passed at that level, not that the skill is", () => {
    accept(home, [offer(test("TypeScript", "entry", "Basics quiz"))], { now: NOW });
    const line = ownWords("TypeScript").find((words) => words.includes("Basics quiz"))!;
    expect(line).toBe("The owner said it on 2026-08-01: TypeScript: a test was passed at entry level (Basics quiz).");
  });

  it("an edited test keeps the level on file unless the owner changed the level", () => {
    const id = offer(test("TypeScript", "intermediate", "Shop quis"));
    accept(home, [id], { now: NOW, change: test("TypeScript", "intermediate", "Shop quiz") });
    expect(proof("TypeScript").level).toBe("expert");
  });
});

describe("the level changed between showing and answering", () => {
  it("a review stores nothing", () => {
    offer(test("TypeScript", "intermediate"));
    const shown = back("TypeScript intermediate");
    write((db) => void db.exec("UPDATE owner_yes SET fluency_tier = 'exposure' WHERE node_id = (SELECT id FROM career_nodes WHERE name = 'TypeScript')"));
    write((db) => void db.exec("UPDATE career_nodes SET fluency_tier = 'exposure' WHERE name = 'TypeScript'"));
    const before = tables();
    expect(() => storeAnswer(home, "TypeScript intermediate", shown.token, { now: NOW })).toThrow(/changed/);
    expect(tables()).toBe(before);
  });

  it("Waiting: 409 with the new words, then a yes to those; without a label nothing is checked", async () => {
    const quiz = offer(test("TypeScript", "intermediate"));
    const lower = offer(level("TypeScript", "entry"));
    const other = offer(test("TypeScript", "advanced", "Other quiz"));
    const session = new Session();
    server = await startServer({ home, session });
    const base = `http://127.0.0.1:${server.port}`;
    const send = (route: string, body: unknown, key = "") => fetch(`${base}/api/${route}`, { method: "POST", headers: { origin: base, "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) });
    const { key } = (await (await send("start", { code: session.pageCode })).json()) as { key: string };
    const shown = label(quiz);
    expect((await send("suggestions/accept", { id: lower }, key)).status).toBe(200);

    const before = tables();
    const refused = await send("suggestions/accept", { id: quiz, label: shown }, key);
    expect(refused.status).toBe(409);
    const words = "TypeScript: goes from entry to intermediate";
    expect(await refused.json()).toEqual({ error: { code: "changed", message: `This changed since it was shown. Nothing was stored. It now says: ${words}.` } });
    expect(tables()).toBe(before);
    expect(label(quiz)).toBe(words);
    expect((await send("suggestions/accept", { id: quiz, label: words }, key)).status).toBe(200);
    expect(proof("TypeScript").level).toBe("intermediate");
    expect((await send("suggestions/accept", { id: other }, key)).status).toBe(200);
    // Decided already is still said as such.
    expect(((await (await send("suggestions/accept", { id: quiz, label: words }, key)).json()) as { error: { code: string } }).error.code).toBe("decided");
  });
});
