// Upgrading a twin written by an older Sosia (story ap-10): snapshot, upgrade
// a copy, check it, and only then put it in place. Made-up twins only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { autoLog, autoSettings, runAuto, setAuto } from "../auto-accept.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, setMeta, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { takeLock } from "../lock.ts";
import { holdPaper } from "../paper-hold.ts";
import { accept, addDocument, suggest } from "../record.ts";
import { find, prove, status } from "../twin.ts";
import { UPGRADE_STEPS, upgradeTwin, type UpgradeStop } from "../upgrade.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-upgrade-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** A twin as Sosia wrote it before format 2: no held_evidence, no owner_yes, every piece of evidence in the index. */
function formatOne(home: string): void {
  makeDemo({ home, mode: "mirror" });
  const db = new DatabaseSync(twinDbPath(home));
  db.exec(`
    DROP TABLE held_evidence;
    DROP TABLE owner_yes;
    DELETE FROM find_index WHERE kind = 'evidence';
    INSERT INTO find_index (text, link, kind) SELECT passage, 'sosia:evidence/' || id, 'evidence' FROM career_evidence;
    PRAGMA user_version = 1;
  `);
  db.close();
}

function answers(home: string): unknown {
  const db = openTwin(home);
  try {
    return { status: status(db), find: find(db, "brazing"), prove: prove(db, "TypeScript") };
  } finally {
    db.close();
  }
}

const others = (home: string) => fs.readdirSync(home).filter((n) => n !== "twin.db").sort();

describe("an upgrade", () => {
  it("knows a step for every older format", () => {
    for (let from = 1; from < TWIN_FORMAT; from++) expect(UPGRADE_STEPS[from]).toBeTypeOf("function");
  });

  it("brings a format 1 twin to this format, answering like one made new, and keeps the old file as a snapshot", () => {
    const home = path.join(root, "home");
    formatOne(home);
    const old = fs.readFileSync(twinDbPath(home));
    const done = upgradeTwin(home, { now: new Date("2026-07-01T10:00:00Z") })!;
    expect(done).toMatchObject({ from: 1, to: TWIN_FORMAT });
    expect(fs.readFileSync(path.join(home, done.snapshot))).toEqual(old);
    expect(done.snapshot).toMatch(/^twin\.db\.before-format-1-/);

    const fresh = path.join(root, "fresh");
    makeDemo({ home: fresh, mode: "mirror" });
    expect(answers(home)).toEqual(answers(fresh));
    // Held evidence is out of search again.
    const db = openTwin(home);
    expect((db.prepare("SELECT COUNT(*) AS n FROM held_evidence").get() as { n: number }).n).toBeGreaterThan(0);
    db.close();
    // Nothing to do the second time.
    expect(upgradeTwin(home)).toBeNull();
  });

  it("brings a format 2 twin that owns its records to this format, with nothing suggested yet and every answer as before", () => {
    const home = path.join(root, "home");
    makeDemo({ home, mode: "own" });
    const fresh = path.join(root, "fresh");
    makeDemo({ home: fresh, mode: "own" });
    const db = new DatabaseSync(twinDbPath(home));
    db.exec("DROP TABLE suggestions; DROP TABLE documents; DROP TABLE evidence_set_aside; PRAGMA user_version = 2;");
    db.close();
    expect(upgradeTwin(home, { now: new Date("2026-07-01T10:00:00Z") })).toMatchObject({ from: 2, to: TWIN_FORMAT });
    expect(answers(home)).toEqual(answers(fresh));
    const upgraded = openTwin(home);
    try {
      for (const table of ["suggestions", "documents", "evidence_set_aside"]) expect(upgraded.prepare(`SELECT count(*) AS n FROM ${table}`).get()).toMatchObject({ n: 0 });
    } finally {
      upgraded.close();
    }
  });

  it.each<UpgradeStop>(["copied", "upgraded", "checked", "snapshot"])("stopped at %s leaves the old twin untouched, and the next start upgrades it", (at) => {
    const home = path.join(root, "home");
    formatOne(home);
    const old = fs.readFileSync(twinDbPath(home));
    const leftBefore = others(home);
    expect(() =>
      upgradeTwin(home, {
        stop: (step) => {
          if (step === at) throw new Error(`the power went at ${step}`);
        },
      }),
    ).toThrow(/power went/);
    expect(fs.readFileSync(twinDbPath(home))).toEqual(old);
    // No copy, snapshot or lock is left behind.
    expect(others(home)).toEqual(leftBefore);
    // Starting again: openTwin leads the older twin to the upgrade, and it answers.
    const fresh = path.join(root, "fresh");
    makeDemo({ home: fresh, mode: "mirror" });
    expect(answers(home)).toEqual(answers(fresh));
  });

  it("a copy that fails its check is never put in place", () => {
    const home = path.join(root, "home");
    formatOne(home);
    const old = fs.readFileSync(twinDbPath(home));
    expect(() =>
      upgradeTwin(home, {
        stop: (step, db) => {
          if (step === "upgraded") db?.exec("DELETE FROM career_nodes WHERE id = (SELECT MIN(id) FROM career_nodes)");
        },
      }),
    ).toThrow(/check/);
    expect(fs.readFileSync(twinDbPath(home))).toEqual(old);
  });

  it("waits its turn: refuses while a restore holds the folder, and changes nothing", () => {
    const home = path.join(root, "home");
    formatOne(home);
    const old = fs.readFileSync(twinDbPath(home));
    const release = takeLock(home, "restore");
    try {
      expect(() => upgradeTwin(home)).toThrow(/A restore runs/);
      expect(() => openTwin(home)).toThrow(/A restore runs/);
    } finally {
      release();
    }
    expect(fs.readFileSync(twinDbPath(home))).toEqual(old);
  });

  it("still refuses a twin from a newer Sosia", () => {
    const home = path.join(root, "home");
    makeDemo({ home });
    const db = new DatabaseSync(twinDbPath(home));
    db.exec(`PRAGMA user_version = ${TWIN_FORMAT + 1}`);
    db.close();
    expect(() => openTwin(home)).toThrow(/newer Sosia/);
    expect(() => upgradeTwin(home)).toThrow(/newer Sosia/);
  });

  it("starts no automatic pass on upgrade from format 8 and keeps an explicit off choice forever (rt-28b)", () => {
    const home = path.join(root, "home");
    makeDemo({ home, mode: "own" });
    for (const label of ["first", "second"]) {
      const passage = `Harbour Pilot at Gullwing Ferries, ${label}.`;
      const { link } = addDocument(home, { name: `${label}.txt`, text: passage });
      suggest(home, { source: link, change: { do: "fact", kind: "role", name: "Harbour Pilot", employer: "Gullwing Ferries" }, passage });
    }
    setAuto(home, { enabled: false }, { open: true, now: "2026-06-01T10:00:00.000Z" });
    const raw = new DatabaseSync(twinDbPath(home));
    raw.exec("PRAGMA user_version = 8;");
    raw.close();

    const done = upgradeTwin(home, { now: new Date("2026-07-01T10:00:00Z") });
    expect(done).toMatchObject({ from: 8, to: TWIN_FORMAT });

    const db = openTwin(home);
    try {
      expect((db.prepare("SELECT COUNT(*) AS n FROM auto_passes").get() as { n: number }).n).toBe(0);
      expect(autoSettings(db, { open: true })).toEqual({ enabled: false, level: "careful" });
      expect(autoLog(db, { open: true }).offSince).toBe("2026-06-01T10:00:00.000Z");
    } finally {
      db.close();
    }

    // Legacy "off" stored while passes were shut is read as not chosen after upgrade, still running no pass on upgrade.
    const legacyHome = path.join(root, "legacy");
    makeDemo({ home: legacyHome, mode: "own" });
    const ldb = new DatabaseSync(twinDbPath(legacyHome));
    setMeta(ldb, "auto_enabled", "off");
    ldb.exec("PRAGMA user_version = 8;");
    ldb.close();
    expect(upgradeTwin(legacyHome, { now: new Date("2026-07-01T10:00:00Z") })).toMatchObject({ from: 8, to: TWIN_FORMAT });
    const upgradedLegacy = openTwin(legacyHome);
    try {
      expect((upgradedLegacy.prepare("SELECT COUNT(*) AS n FROM auto_passes").get() as { n: number }).n).toBe(0);
      expect(autoSettings(upgradedLegacy, { open: true })).toEqual({ enabled: true, level: "careful" });
    } finally {
      upgradedLegacy.close();
    }
  });

  it("brings a format 10 twin with yeses, holds, and an automatic pass to format 11 with every row untouched and joins empty", async () => {
    const home = path.join(root, "f10");
    makeDemo({ home, mode: "own" });
    const now = "2026-07-01T10:00:00.000Z";
    const yesDoc = addDocument(home, { name: "yes.txt", text: "Built Press tools at Gullwing Ferries." }, { now });
    suggest(home, { source: yesDoc.link, change: { do: "fact", kind: "skill", name: "Press tools" }, passage: "Built Press tools at Gullwing Ferries." }, { now });
    const heldDoc = addDocument(home, { name: "held.txt", text: "Private harbour log." }, { now });
    holdPaper(home, heldDoc.id);
    for (const label of ["p1", "p2"]) {
      const text = `Harbour Pilot at Gullwing Ferries, ${label}.`;
      const doc = addDocument(home, { name: `${label}.txt`, text }, { now });
      suggest(home, { source: doc.link, change: { do: "fact", kind: "role", name: "Harbour Pilot", employer: "Gullwing Ferries" }, passage: text }, { now });
    }
    const yesId = (() => {
      const db = openTwin(home);
      try {
        return Number((db.prepare("SELECT MIN(id) AS id FROM suggestions").get() as { id: number }).id);
      } finally {
        db.close();
      }
    })();
    accept(home, [yesId], { now });
    await runAuto(home, { open: true, now: "2026-07-01T10:05:00.000Z" });

    // Downgrade to format 10 (drop joins table & index, set user_version = 10).
    const raw = new DatabaseSync(twinDbPath(home));
    raw.exec("DROP INDEX IF EXISTS joins_drop; DROP TABLE IF EXISTS joins; PRAGMA user_version = 10;");
    raw.close();

    const dump = (file: string) => {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        const tables = db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB 'find_index*' ORDER BY name")
          .all() as Array<{ name: string }>;
        return Object.fromEntries(tables.map(({ name }) => [name, (db.prepare(`SELECT * FROM "${name}"`).all() as Array<Record<string, unknown>>).map((r) => ({ ...r }))]));
      } finally {
        db.close();
      }
    };

    const before = dump(twinDbPath(home));
    expect(before.joins).toBeUndefined();
    expect(before.paper_holds!.length).toBeGreaterThan(0);
    expect(before.auto_passes!.length).toBeGreaterThan(0);

    const done = upgradeTwin(home, { now: new Date("2026-07-02T10:00:00Z") })!;
    expect(done).toMatchObject({ from: 10, to: 11 });
    expect(done.snapshot).toMatch(/^twin\.db\.before-format-10-/);

    const after = dump(twinDbPath(home));
    expect(after.joins).toEqual([]);
    for (const [table, rows] of Object.entries(before)) {
      expect(after[table], table).toEqual(rows);
    }
    expect(dump(path.join(home, done.snapshot))).toEqual(before);

    // Every stop point on a format 10 -> 11 upgrade leaves the old file untouched.
    for (const stopAt of ["copied", "upgraded", "checked", "snapshot"] as UpgradeStop[]) {
      const stopHome = path.join(root, `f10-stop-${stopAt}`);
      makeDemo({ home: stopHome, mode: "own" });
      const sdb = new DatabaseSync(twinDbPath(stopHome));
      sdb.exec("DROP INDEX IF EXISTS joins_drop; DROP TABLE IF EXISTS joins; PRAGMA user_version = 10;");
      sdb.close();
      const oldBytes = fs.readFileSync(twinDbPath(stopHome));
      expect(() =>
        upgradeTwin(stopHome, {
          stop: (step) => {
            if (step === stopAt) throw new Error(`stopped at ${stopAt}`);
          },
        }),
      ).toThrow(/stopped at/);
      expect(fs.readFileSync(twinDbPath(stopHome))).toEqual(oldBytes);
      expect(others(stopHome)).toEqual([]);
    }
  });
});
