// Upgrading a twin written by an older Sosia (story ap-10). An own twin is the
// only copy of its records, so the old file is never changed in place:
// lock, copy the file, upgrade the copy, check it (integrity, row counts and
// the four reads), keep the old file as a snapshot, and only then rename the
// copy over it. A step that fails, or a crash anywhere, leaves the old twin
// exactly as it was, and the next start tries again.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { holdEvidence } from "./held.ts";
import { assertTwin, SUGGESTION_TABLES, TWIN_FORMAT, twinDbPath } from "./home.ts";
import { indexFacts } from "./import-gigradar.ts";
import { takeLock } from "./lock.ts";
import { find, open, prove, status } from "./twin.ts";

/** Where an upgrade can be stopped, for tests: after the copy, after the steps ran, after the check, after the snapshot. */
export type UpgradeStop = "copied" | "upgraded" | "checked" | "snapshot";

/** One step per format: takes a twin of format N, in a transaction, to N + 1. */
export const UPGRADE_STEPS: Readonly<Record<number, (db: DatabaseSync) => void>> = {
  // 2 (so-18): which evidence is held, and the owner's yes with its date. A mirror copies the yes, not its date,
  // so owner_yes starts empty; held evidence is worked out again and taken out of search.
  1: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS held_evidence (evidence_id INTEGER PRIMARY KEY, recording_id INTEGER, reason TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS owner_yes (node_id INTEGER PRIMARY KEY REFERENCES career_nodes(id) ON DELETE CASCADE, said_at TEXT NOT NULL, fluency_tier TEXT);
    `);
    holdEvidence(db);
    db.exec("DELETE FROM find_index WHERE kind IN ('fact', 'evidence')");
    indexFacts(db);
  },
  // 3 (so-06): suggestions that wait for the owner, the documents they quote, and evidence set aside. All start empty.
  2: (db) => {
    db.exec(SUGGESTION_TABLES);
  },
};

export interface UpgradeReport {
  from: number;
  to: number;
  /** The old file's name in the twin's folder, kept to go back to. */
  snapshot: string;
}

const formatOf = (db: DatabaseSync): number => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const stamp = (now: Date): string => now.toISOString().replace(/\.\d+Z$/, "Z").replace(/[:]/g, "-");

/** Rows in every table but the search index, which an upgrade may rebuild. */
function counts(db: DatabaseSync): Map<string, number> {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'find_index%'").all() as Array<{ name: string }>;
  return new Map(tables.map(({ name }) => [name, Number((db.prepare(`SELECT count(*) AS n FROM ${quote(name)}`).get() as { n: number }).n)]));
}

class CheckFailed extends Error {
  constructor(why: string) {
    super(`The upgraded copy failed its check (${why}); the twin was not changed`);
  }
}

/** The format of the twin in `home`, after checking it is a twin and not from a newer Sosia. */
export function twinFormat(home: string): number {
  const file = twinDbPath(home);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assertTwin(db, file, { olderIsFine: true });
    return formatOf(db);
  } finally {
    db.close();
  }
}

/**
 * Brings the twin in `home` to this Sosia's format. Returns null when there is
 * nothing to do. Takes the folder's lock, so an import or restore never runs
 * under it.
 */
export function upgradeTwin(home: string, opts: { now?: Date; stop?: (step: UpgradeStop, db?: DatabaseSync) => void } = {}): UpgradeReport | null {
  const file = twinDbPath(home);
  if (!fs.existsSync(file)) throw new Error("There is no twin here to upgrade");
  if (twinFormat(home) >= TWIN_FORMAT) return null;
  const now = opts.now ?? new Date();
  const release = takeLock(home, "upgrade", now);
  const copy = `${file}.upgrading-${process.pid}-${randomBytes(4).toString("hex")}`;
  let snapshot: string | null = null;
  let placed = false;
  try {
    // Another start may have upgraded it while this one waited.
    const from = twinFormat(home);
    if (from >= TWIN_FORMAT) return null;

    // The copy is taken while a read holds the file still, so it is the twin as it stood at one moment.
    const source = new DatabaseSync(file);
    try {
      source.exec("BEGIN");
      source.prepare("SELECT count(*) FROM sqlite_master").get();
      fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL);
    } finally {
      if (source.isTransaction) source.exec("ROLLBACK");
      source.close();
    }
    fs.chmodSync(copy, 0o600);
    opts.stop?.("copied");

    const db = new DatabaseSync(copy);
    try {
      db.exec("PRAGMA foreign_keys = ON");
      const before = counts(db);
      db.exec("BEGIN IMMEDIATE");
      try {
        for (let format = from; format < TWIN_FORMAT; format++) {
          const step = UPGRADE_STEPS[format];
          if (!step) throw new Error(`This Sosia cannot upgrade a twin of format ${format}`);
          step(db);
        }
        db.exec(`PRAGMA user_version = ${TWIN_FORMAT}`);
        db.exec("COMMIT");
      } finally {
        if (db.isTransaction) db.exec("ROLLBACK");
      }
      opts.stop?.("upgraded", db);

      // The check: SQLite says it is whole, no row went missing, and the twin answers.
      const integrity = db.prepare("PRAGMA integrity_check").all() as Array<Record<string, unknown>>;
      if (integrity.length !== 1 || Object.values(integrity[0]!)[0] !== "ok") throw new CheckFailed("it is not whole");
      const after = counts(db);
      for (const [table, n] of before) if (after.get(table) !== n) throw new CheckFailed(`${table} had ${n} rows and has ${after.get(table) ?? 0}`);
      try {
        assertTwin(db, "The upgraded copy");
        status(db);
        find(db, "a");
        const first = db.prepare("SELECT id, name FROM career_nodes WHERE kind = 'skill' ORDER BY id LIMIT 1").get() as { id: number; name: string } | undefined;
        if (first) {
          open(db, `sosia:fact/${first.id}`);
          prove(db, first.name);
        }
      } catch (error) {
        throw new CheckFailed(`a read failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      opts.stop?.("checked", db);
    } finally {
      db.close();
    }

    // The old file stays as it is, under a name of its own, before the copy takes its place.
    snapshot = `${file}.before-format-${from}-${stamp(now)}`;
    if (fs.existsSync(snapshot)) snapshot = `${snapshot}-${randomBytes(3).toString("hex")}`;
    try {
      fs.linkSync(file, snapshot);
    } catch {
      fs.copyFileSync(file, snapshot, fs.constants.COPYFILE_EXCL);
    }
    opts.stop?.("snapshot");
    const fd = fs.openSync(copy, "r+");
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(copy, file);
    placed = true;
    return { from, to: TWIN_FORMAT, snapshot: path.basename(snapshot) };
  } finally {
    fs.rmSync(copy, { force: true });
    fs.rmSync(`${copy}-journal`, { force: true });
    if (!placed && snapshot) fs.rmSync(snapshot, { force: true });
    release();
  }
}
