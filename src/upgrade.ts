// Upgrading a twin written by an older Sosia (story ap-10). An own twin is the
// only copy of its records, so the old file is never changed in place:
// lock, copy the file, upgrade the copy, check it (integrity, row counts and
// the four reads), keep the old file as a snapshot, and only then rename the
// copy over it. A step that fails, or a crash anywhere, leaves the old twin
// exactly as it was, and the next start tries again.
import { renameLocked } from "./private-folder.ts";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { CAREER_EVIDENCE_KINDS } from "./graph/schema.ts";
import { holdEvidence } from "./held.ts";
import { assertTwin, AUTO_TABLES, ORIGIN_TABLE, getMeta, setMeta, INTERVIEW_TABLES, SUGGESTION_TABLES, TWIN_FORMAT, twinDbPath } from "./home.ts";
import { indexFacts } from "./import-gigradar.ts";
import { takeLock } from "./lock.ts";
import { find, open, prove, status } from "./twin.ts";

/** Where an upgrade can be stopped, for tests: after the copy, after the steps ran, after the check, after the snapshot. */
export type UpgradeStop = "copied" | "upgraded" | "checked" | "snapshot";

/** One step per format: takes a twin of format N, in a transaction, to N + 1. */
export const UPGRADE_STEPS: Readonly<Record<number, (db: DatabaseSync) => Record<string, number> | void>> = {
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
  // 4 (so-13): evidence may be a passed test. SQLite cannot change a CHECK in place, so the evidence table is
  // made again with the new kinds and every row copied under its own id; its indexes and counter are kept.
  3: (db) => {
    const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'career_evidence'").get() as { sql: string } | undefined;
    if (!table) return;
    const check = /CHECK\s*\(\s*source_kind\s+IN\s*\([^)]*\)\s*\)/i;
    if (!check.test(table.sql)) throw new Error("The evidence table does not say which kinds it takes; the twin was not changed");
    const kinds = `CHECK (source_kind IN (${CAREER_EVIDENCE_KINDS.map((kind) => `'${kind}'`).join(",")}))`;
    const made = table.sql.replace(check, kinds).replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?"?career_evidence"?/i, "CREATE TABLE career_evidence_format_4");
    const extras = (db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name = 'career_evidence' AND type IN ('index', 'trigger') AND sql IS NOT NULL").all() as Array<{ sql: string }>).map((row) => row.sql);
    const columns = (db.prepare("SELECT name FROM pragma_table_info('career_evidence')").all() as Array<{ name: string }>).map((row) => quote(row.name)).join(", ");
    const counter = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'career_evidence'").get() as { seq: number } | undefined;
    db.exec(made);
    db.exec(`INSERT INTO career_evidence_format_4 (${columns}) SELECT ${columns} FROM career_evidence`);
    db.exec("DROP TABLE career_evidence");
    db.exec("ALTER TABLE career_evidence_format_4 RENAME TO career_evidence");
    for (const sql of extras) db.exec(sql);
    if (counter) db.prepare("INSERT OR REPLACE INTO sqlite_sequence (name, seq) VALUES ('career_evidence', ?)").run(Math.max(Number(counter.seq), Number((db.prepare("SELECT COALESCE(MAX(id), 0) AS n FROM career_evidence").get() as { n: number }).n)));
  },
  // 7: all passages gathered into one certificate question.
  6: (db) => {
    if (!(db.prepare("PRAGMA table_info(suggestions)").all() as Array<{ name: string }>).some((column) => column.name === "sources")) {
      db.exec("ALTER TABLE suggestions ADD COLUMN sources TEXT NOT NULL DEFAULT '[]'");
    }
  },
  // 5 (so-24): where a career interview stands. Starts empty.
  4: (db) => {
    db.exec(INTERVIEW_TABLES);
  },
  // 6 (rt-15): retain what a local reader knows about a picture-only PDF.
  5: (db) => {
    if (!db.prepare("SELECT 1 FROM pragma_table_info('documents') WHERE name = 'read_note'").get()) {
      db.exec("ALTER TABLE documents ADD COLUMN read_note TEXT CHECK (read_note IS NULL OR read_note = 'pictures only')");
    }
  },
  // 8: piece provenance and identity for a checked backup. Ownership is unchanged.
  7: (db) => {
    db.exec(ORIGIN_TABLE);
    if (!getMeta(db, "twin_id")) {
      setMeta(db, "twin_id", randomBytes(16).toString("hex"));
      return {twin_meta: 1};
    }
  },
  // 9 (rt-27): automatic acceptance log, rounds and ratings. Existing yeses stay the owner's.
  8: (db) => {
    if (!(db.prepare("PRAGMA table_info(suggestions)").all() as Array<{ name: string }>).some((column) => column.name === "accepted_by")) {
      db.exec("ALTER TABLE suggestions ADD COLUMN accepted_by TEXT CHECK (accepted_by IS NULL OR accepted_by IN ('owner', 'auto'))");
    }
    db.exec("UPDATE suggestions SET accepted_by = 'owner' WHERE state = 'yes' AND accepted_by IS NULL");
    db.exec(AUTO_TABLES);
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
          // A step declares its intended additions; unexpected changes still fail the count check.
          const additions = step(db);
          for (const [table, count] of Object.entries(additions ?? {})) before.set(table, (before.get(table) ?? 0) + count);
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
    renameLocked(copy, file);
    placed = true;
    return { from, to: TWIN_FORMAT, snapshot: path.basename(snapshot) };
  } finally {
    fs.rmSync(copy, { force: true });
    fs.rmSync(`${copy}-journal`, { force: true });
    if (!placed && snapshot) fs.rmSync(snapshot, { force: true });
    release();
  }
}
