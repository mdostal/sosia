// A passed test as evidence (story so-13): a program that runs tests suggests a result, the
// suggestion waits, and only the owner's yes makes it count. Format 4 lets evidence be a test.
// Made-up twins only: every test makes its own demo twin in a folder of its own.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { CAREER_EVIDENCE_KINDS } from "../graph/schema.ts";
import { openTwin, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { accept, fingerprint, listSuggestions, suggest, takeBack, type NewSuggestion } from "../record.ts";
import { PROOF_OF, prove } from "../twin.ts";
import { UPGRADE_STEPS, upgradeTwin } from "../upgrade.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-test-evidence-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-07-01T10:00:00.000Z";

function twin(): string {
  const home = path.join(root, "twin");
  makeDemo({ home, mode: "own" });
  return home;
}

function read<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

/** A made-up bend test the welder passed. */
const PASSED: NewSuggestion = {
  source: "https://tests.example/results/brazing-7",
  change: { do: "test", kind: "skill", name: "Brazing", level: "advanced", test: "Brazed joint bend test" },
  passage: "Passed: three of three joints held at the bend, no cracks.",
};

describe("a passed test", () => {
  it("is a kind of evidence that proves as much as something to show", () => {
    expect(CAREER_EVIDENCE_KINDS).toContain("test");
    expect(PROOF_OF.test).toBe(3);
  });

  it("waits as a suggestion and changes nothing until the owner says yes", () => {
    const home = twin();
    const before = read(home, (db) => prove(db, "Brazing"));
    expect(suggest(home, PASSED, { now: NOW })).toBe("added");
    expect(read(home, (db) => prove(db, "Brazing"))).toEqual(before);
    expect(read(home, (db) => listSuggestions(db, "waiting").map((s) => s.change))).toEqual([PASSED.change]);
  });

  it("once the owner says yes, changes level and proof, and its evidence links to the test", () => {
    const home = twin();
    const before = read(home, (db) => prove(db, "Brazing"));
    expect(before.answer).not.toBe("unknown");
    suggest(home, PASSED, { now: NOW });
    const id = read(home, (db) => listSuggestions(db).find((s) => s.fingerprint === fingerprint(PASSED))!.id);
    accept(home, [id], { now: NOW });

    const after = read(home, (db) => prove(db, "Brazing"));
    if (after.answer === "unknown" || after.answer === "withdrawn") throw new Error(`Brazing is ${after.answer}`);
    expect(after.level).toBe("advanced");
    expect(after.level).not.toBe((before as { level: string | null }).level);
    expect(after.proof).toBe(3);
    expect(after.proof).toBeGreaterThan((before as { proof: number }).proof);
    const test = after.evidence.find((item) => item.from === "test");
    expect(test).toMatchObject({ counts: true, says: PASSED.passage });
    const row = read(home, (db) => db.prepare("SELECT source_kind, source, owner_confirmed FROM career_evidence WHERE id = ?").get(Number(test!.link.split("/")[1])));
    expect(row).toEqual({ source_kind: "test", source: PASSED.source, owner_confirmed: 1 });

    // The yes can be taken back, and then the test counts for nothing again.
    takeBack(home, id);
    expect(read(home, (db) => prove(db, "Brazing"))).toMatchObject({ level: (before as { level: string | null }).level, proof: (before as { proof: number }).proof });
  });

  it("a different level from the same test is a different suggestion", () => {
    const home = twin();
    suggest(home, PASSED, { now: NOW });
    expect(suggest(home, { ...PASSED, passage: "Same result, other words." }, { now: NOW })).toBe("seen");
    expect(suggest(home, { ...PASSED, change: { ...PASSED.change, level: "expert" } as NewSuggestion["change"] }, { now: NOW })).toBe("added");
  });
});

/** A twin as format 3 wrote it: evidence could not yet be a test. */
function formatThree(home: string): void {
  makeDemo({ home, mode: "own" });
  const db = new DatabaseSync(twinDbPath(home));
  const sql = (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'career_evidence'").get() as { sql: string }).sql;
  const old = sql.replace(/,\s*'test'/, "").replace(/'test'\s*,\s*/, "").replace("CREATE TABLE career_evidence", "CREATE TABLE career_evidence_old");
  expect(old).not.toContain("'test'");
  db.exec(`BEGIN; ${old}; INSERT INTO career_evidence_old SELECT * FROM career_evidence; DROP TABLE career_evidence; ALTER TABLE career_evidence_old RENAME TO career_evidence;
    CREATE INDEX IF NOT EXISTS idx_career_evidence_target ON career_evidence(target); PRAGMA user_version = 3; COMMIT;`);
  expect(() => db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, created_at) VALUES ('node:1', 'test', 'x', 'y', 'z')").run()).toThrow(/CHECK/);
  db.close();
}

describe("format 4", () => {
  it("is this format, with a step from 3", () => {
    expect(TWIN_FORMAT).toBe(4);
    expect(UPGRADE_STEPS[3]).toBeTypeOf("function");
  });

  it("an upgrade from 3 keeps every piece of evidence under its own id, and lets a test in", () => {
    const home = path.join(root, "home");
    formatThree(home);
    const evidence = (file: string) => {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        return db.prepare("SELECT * FROM career_evidence ORDER BY id").all().map((row) => ({ ...row }));
      } finally {
        db.close();
      }
    };
    const before = evidence(twinDbPath(home));
    expect(upgradeTwin(home, { now: new Date(NOW) })).toMatchObject({ from: 3, to: 4 });
    expect(evidence(twinDbPath(home))).toEqual(before);

    suggest(home, PASSED, { now: NOW });
    const id = read(home, (db) => listSuggestions(db)[0]!.id);
    accept(home, [id], { now: NOW });
    expect(read(home, (db) => prove(db, "Brazing"))).toMatchObject({ level: "advanced", proof: 3 });
    // New evidence carries on after the last id, never reusing one.
    const ids = read(home, (db) => (db.prepare("SELECT id FROM career_evidence WHERE source = ?").all(PASSED.source) as Array<{ id: number }>).map((row) => row.id));
    expect(Math.min(...ids)).toBeGreaterThan(Math.max(...before.map((row) => Number(row.id))));
  });
});
