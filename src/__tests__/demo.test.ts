// All people, companies and words here are made up.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { makeDemo } from "../demo.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { countWaiting, listWaiting } from "../owner.ts";
import { find, open, prove, status } from "../twin.ts";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-demo-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const CLI = path.resolve(import.meta.dirname, "..", "cli.ts");
/** Runs the command line with SOSIA_HOME pointing at a folder of this test, never at a real twin. */
const cli = (...args: string[]): string =>
  execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, SOSIA_HOME: path.join(dir, "not-this-one"), XDG_DATA_HOME: path.join(dir, "data") } });

/** Every row of every table, in a stable order. */
function records(file: string): Record<string, unknown[]> {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'find_index_%' ORDER BY name").all() as Array<{ name: string }>).map((row) => row.name);
    const order = (table: string) => (db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ cid: number }>).map((c) => c.cid + 1).join(", ");
    return Object.fromEntries(tables.map((table) => [table, db.prepare(`SELECT * FROM "${table}" ORDER BY ${order(table)}`).all()]));
  } finally {
    db.close();
  }
}

describe("an empty twin", () => {
  it("answers every read of the door without throwing", () => {
    const home = path.join(dir, "twin");
    createTwin(twinDbPath(home), "own").close();
    const db = openTwin(home);
    try {
      expect(find(db, "anything")).toEqual([]);
      expect(find(db, "anything", { kind: "recording" })).toEqual([]);
      expect(open(db, "sosia:fact/1")).toBeNull();
      expect(open(db, "sosia:evidence/1")).toBeNull();
      expect(open(db, "sosia:recording/1")).toBeNull();
      expect(open(db, "sosia:recording/1#turn=2")).toBeNull();
      expect(open(db, "sosia:recording/1#t=65")).toBeNull();
      expect(prove(db, "Soldering")).toMatchObject({ answer: "unknown" });
      expect(status(db)).toMatchObject({ skills: 0, evidence: 0, ownPassages: 0, held: {}, mode: "own" });
      expect(countWaiting(db)).toBe(0);
    } finally {
      db.close();
    }
  });

  it("has the recording and waiting tables as GigRadar defines them", () => {
    const file = twinDbPath(path.join(dir, "twin"));
    createTwin(file, "own").close();
    const db = new DatabaseSync(file, { readOnly: true });
    const cols = (table: string) => (db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>).map((c) => c.name);
    expect(cols("episodes")).toEqual(["id", "source", "external_id", "occurred_at", "title", "participants", "body", "metadata", "content_hash", "file_path", "ingested_at", "updated_at", "consolidated_at"]);
    expect(cols("consolidation_proposals")).toEqual(["id", "episode_id", "kind", "dedupe_key", "label", "payload", "provenance", "status", "result", "created_at", "decided_at"]);
    db.close();
  });

  it("is made in one transaction, and nothing is left when making it stops half way", () => {
    const home = path.join(dir, "twin");
    let inOne = false;
    expect(() =>
      createTwin(twinDbPath(home), "own", {
        midway: (db) => {
          inOne = db.isTransaction;
          throw new Error("stopped");
        },
      }),
    ).toThrow("stopped");
    expect(inOne).toBe(true);
    expect(fs.existsSync(twinDbPath(home))).toBe(false);
    expect(fs.readdirSync(home)).toEqual([]);
    // Nothing in the way of making it again.
    createTwin(twinDbPath(home), "own").close();
    expect(fs.readdirSync(home)).toEqual(["twin.db"]);
  });
});

describe("import keeps GigRadar's own table definitions", () => {
  it("still works when GigRadar's episodes and proposals have columns Sosia does not know", () => {
    const source = path.join(dir, "gigs.db");
    const db = new DatabaseSync(source);
    db.exec("PRAGMA synchronous = OFF");
    const skill = upsertCareerNode({ kind: "skill", name: "Glassblowing" }, { db });
    addCareerEvidence({ nodeId: skill.id }, { sourceKind: "linkedin", source: "profile", passage: "Glassblowing" }, { db });
    db.exec(`CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, occurred_at TEXT NOT NULL, body TEXT NOT NULL, metadata TEXT NOT NULL, mood TEXT);
             CREATE TABLE consolidation_proposals (id INTEGER PRIMARY KEY, episode_id INTEGER REFERENCES episodes(id), kind TEXT NOT NULL, label TEXT NOT NULL, priority INTEGER);
             INSERT INTO episodes VALUES (1, 'circleback', 'c1', 'Studio call', '2026-10-02T15:00:00Z', '# Call\n\n## Transcript\n\n- [0:05] **Ines Hart:** I shaped the vase.\n', '{}', 'calm');
             INSERT INTO consolidation_proposals VALUES (1, 1, 'skill', 'Vase shaping', 3);`);
    db.close();
    const home = path.join(dir, "twin");
    const report = importGigradar({ source, home, ownerNames: ["Ines Hart"], now: "2026-10-03T00:00:00Z" });
    expect(report.tables).toMatchObject({ episodes: 1, consolidation_proposals: 1 });
    const twin = openTwin(home);
    expect(twin.prepare("SELECT mood FROM episodes").get()).toEqual({ mood: "calm" });
    expect(twin.prepare("SELECT priority FROM consolidation_proposals").get()).toEqual({ priority: 3 });
    expect(find(twin, "vase")).toHaveLength(1);
    twin.close();
  });
});

describe("sosia demo", () => {
  it("makes a twin that owns its records by default, or a mirror when asked", () => {
    makeDemo({ home: path.join(dir, "own") });
    makeDemo({ home: path.join(dir, "mirror"), mode: "mirror" });
    for (const mode of ["own", "mirror"] as const) {
      const db = openTwin(path.join(dir, mode));
      expect(status(db).mode).toBe(mode);
      db.close();
    }
  });

  it("shows skills, evidence, recordings and something held", () => {
    const home = path.join(dir, "demo");
    makeDemo({ home });
    const db = openTwin(home);
    const now = status(db);
    db.close();
    expect(now.skills).toBeGreaterThan(5);
    expect(now.skillsWithLevel).toBeGreaterThan(3);
    expect(now.evidence).toBeGreaterThan(5);
    expect(now.ownPassages).toBeGreaterThan(0);
    expect(Object.values(now.held).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(1);
    expect(now.heldEvidence).toBeGreaterThanOrEqual(1);
  });

  it("counts what Waiting lists besides facts, so Home and Waiting agree (PANT-4039)", () => {
    const home = path.join(dir, "demo");
    makeDemo({ home });
    const db = openTwin(home);
    try {
      const listed = listWaiting(db, { limit: 100 });
      expect(listed.next).toBeNull();
      expect(countWaiting(db)).toBe(listed.items.length);
      expect(countWaiting(db)).toBeGreaterThan(0);
      // The door's status stays one of the answers a suggestion does not change before the yes.
      expect(status(db)).not.toHaveProperty("suggestionsWaiting");
    } finally {
      db.close();
    }
  });

  it("has every answer prove gives, every level and every proof", () => {
    const home = path.join(dir, "demo");
    makeDemo({ home });
    const db = openTwin(home);
    try {
      const skills = (db.prepare("SELECT name FROM career_nodes WHERE kind = 'skill'").all() as Array<{ name: string }>).map((row) => row.name);
      const answers = [...skills, "Underwater welding"].map((name) => prove(db, name));
      expect(new Set(answers.map((a) => a.answer))).toEqual(new Set(["proven", "not proven yet", "disputed", "denied by the owner", "unknown", "withdrawn"]));
      expect(new Set(answers.map((a) => ("level" in a ? a.level : undefined)).filter((level) => level !== undefined))).toEqual(new Set(["entry", "intermediate", "advanced", "expert", null]));
      expect(new Set(answers.map((a) => ("proof" in a ? a.proof : undefined)).filter((proof) => proof !== undefined))).toEqual(new Set([0, 1, 2, 3]));
      // A recording opens, and a held one keeps its words to itself.
      const [hit] = find(db, "brazing", { kind: "recording" });
      expect(open(db, hit!.link)).toMatchObject({ held: null });
      const heldId = (db.prepare("SELECT recording_id FROM held_recordings ORDER BY recording_id").get() as { recording_id: number }).recording_id;
      expect(Object.keys(open(db, `sosia:recording/${heldId}`)!).sort()).toEqual(["date", "held", "link", "visibility"]);
    } finally {
      db.close();
    }
  });

  it("makes the same records every time", () => {
    makeDemo({ home: path.join(dir, "a") });
    makeDemo({ home: path.join(dir, "b") });
    expect(records(twinDbPath(path.join(dir, "a")))).toEqual(records(twinDbPath(path.join(dir, "b"))));
  });

  it("refuses a folder that already holds a twin, or anything else, and changes nothing", () => {
    const home = path.join(dir, "taken");
    createTwin(twinDbPath(home), "own").close();
    const before = fs.readFileSync(twinDbPath(home));
    expect(() => makeDemo({ home })).toThrow(/not empty/);
    expect(fs.readdirSync(home)).toEqual(["twin.db"]);
    expect(fs.readFileSync(twinDbPath(home)).equals(before)).toBe(true);

    const other = path.join(dir, "other");
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, "writing.db"), "");
    expect(() => makeDemo({ home: other })).toThrow(/not empty/);
    expect(fs.readdirSync(other)).toEqual(["writing.db"]);
  });

  it("runs from the command line into a folder of its own, and the reads take --home", () => {
    const home = path.join(dir, "cli-demo");
    const made = JSON.parse(cli("demo", "--home", home, "--mode", "mirror")) as { home: string; mode: string };
    expect(made).toMatchObject({ home, mode: "mirror" });
    const now = JSON.parse(cli("status", "--home", home)) as ReturnType<typeof status>;
    expect(now).toMatchObject({ mode: "mirror" });
    expect(now.skills).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(dir, "not-this-one"))).toBe(false);
    // Without --home it goes to its own folder, never the twin's.
    const own = JSON.parse(cli("demo")) as { home: string };
    expect(own.home).toBe(path.join(dir, "data", "sosia-demo"));
    expect(() => cli("demo", "--home", home)).toThrow();
  });
});
