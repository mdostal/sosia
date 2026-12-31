// Upgrading a twin written by an older Sosia (story ap-10). An own twin is the
// only copy of its records, so the old file is never changed in place:
// lock, look for room, copy the file, upgrade the copy, check it (integrity,
// row counts, every old row by content and the four reads), keep the old file
// as a snapshot, flush both to disk, and only then rename the copy over it. A step that fails, or a crash anywhere, leaves the old twin
// exactly as it was, and the next start tries again.
import { renameLocked } from "./private-folder.ts";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import { datesOf } from "./graph/dates.ts";
import { CAREER_EVIDENCE_KINDS, type CareerNodeKind } from "./graph/schema.ts";
import { holdEvidence } from "./held.ts";
import { assertTwin, BUSY_WAIT_MS, ORIGIN_TABLE, getMeta, setMeta, INTERVIEW_TABLES, SUGGESTION_TABLES, TWIN_FORMAT, twinDbPath } from "./home.ts";
import { indexFacts } from "./import-gigradar.ts";
import { takeLock } from "./lock.ts";
import { find, open, prove, status } from "./twin.ts";

/** Where an upgrade can be stopped, for tests: once there is room and before the copy, after the copy, after the steps ran, after the check, after the snapshot. */
export type UpgradeStop = "planned" | "copied" | "upgraded" | "checked" | "snapshot";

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
};

/**
 * Per step (by the format it starts from), the columns of old rows it may
 * change, by table. Anything else that differs fails the check. No step so far
 * changes an old row. A key column cannot be named: it is how a row is found.
 */
export const UPGRADE_CHANGES: Readonly<Record<number, Record<string, string[]>>> = {};

export interface UpgradeReport {
  from: number;
  to: number;
  /** The old file's name in the twin's folder, kept to go back to. */
  snapshot: string;
}

const formatOf = (db: DatabaseSync): number => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const stamp = (now: Date): string => now.toISOString().replace(/\.\d+Z$/, "Z").replace(/[:]/g, "-");

/** Every table but SQLite's own and the search index, which an upgrade may rebuild. */
const tablesOf = (db: DatabaseSync): string[] =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'find_index%'").all() as Array<{ name: string }>).map(({ name }) => name);

function counts(db: DatabaseSync): Map<string, number> {
  return new Map(tablesOf(db).map((name) => [name, Number((db.prepare(`SELECT count(*) AS n FROM ${quote(name)}`).get() as { n: number }).n)]));
}

class CheckFailed extends Error {
  constructor(why: string) {
    super(`The upgraded copy failed its check (${why}); the twin was not changed`);
  }
}

/** What the steps from this format on may change, together. */
function changesFrom(from: number): Record<string, string[]> {
  const all: Record<string, string[]> = {};
  for (let format = from; format < TWIN_FORMAT; format++) {
    for (const [table, columns] of Object.entries(UPGRADE_CHANGES[format] ?? {})) all[table] = [...(all[table] ?? []), ...columns];
  }
  return all;
}

/** The disk's free bytes, or NaN when it cannot say: some network folders answer with nothing at all. */
function freeOnDisk(dir: string): number {
  try {
    const disk = fs.statfsSync(dir);
    return disk.blocks > 0 ? disk.bavail * disk.bsize : NaN;
  } catch {
    return NaN;
  }
}

/**
 * Room for the copy, SQLite's journal and what the steps add: three times the
 * twin's file. When the disk cannot say what is free the upgrade goes on; a
 * disk that turns out to be full stops it later, with the old file untouched.
 */
export function checkRoom(home: string, file: string, freeBytes: (dir: string) => number = freeOnDisk): void {
  const needed = fs.statSync(file).size * 3;
  const free = freeBytes(home);
  // Rounded apart, so the two never read the same.
  const mb = (bytes: number, round: (n: number) => number) => `${(round(bytes / 1e5) / 10).toFixed(1)} MB`;
  if (free < needed) throw new Error(`The upgrade needs ${mb(needed, Math.ceil)} of free room and found ${mb(free, Math.floor)}; nothing was changed`);
}

const same = (a: SQLOutputValue | undefined, b: SQLOutputValue | undefined): boolean => a === b || (a instanceof Uint8Array && b instanceof Uint8Array && Buffer.compare(a, b) === 0);

/** What datesOf() asks for. */
const DATE_COLUMNS = ["kind", "valid_from", "valid_to", "attributes"];
/** When a fact was true, as the app reads it from these columns. */
function datesRead([kind, validFrom, validTo, text]: SQLOutputValue[]): string {
  let attributes: unknown = null;
  try {
    attributes = JSON.parse(String(text));
  } catch {
    // Unreadable attributes hold no dates, as in src/graph/store.ts.
  }
  const word = (value: SQLOutputValue | undefined) => (value === null || value === undefined ? null : String(value));
  const { from, to, end } = datesOf({ kind: kind as CareerNodeKind, validFrom: word(validFrom), validTo: word(validTo), attributes: (attributes ?? {}) as Record<string, unknown> });
  return JSON.stringify([from, to, end]);
}

/**
 * Every row of `before` is in `after`, with the same value in every column
 * `changed` does not name, and every fact has the same dates. What is new in
 * `after` passes. Both tables are read once, side by side in the order of the
 * key, so nothing is held in memory. Says which table, never what is in it.
 */
export function compareContents(before: DatabaseSync, after: DatabaseSync, changed: Record<string, string[]>): void {
  const here = new Set(tablesOf(after));
  const columnsOf = (db: DatabaseSync, table: string) => db.prepare("SELECT name, pk FROM pragma_table_info(?)").all(table) as Array<{ name: string; pk: number }>;
  for (const table of tablesOf(before)) {
    if (!here.has(table)) throw new CheckFailed(`${table} is missing`);
    const old = columnsOf(before, table);
    const now = new Set(columnsOf(after, table).map((column) => column.name));
    const kept = old.map((column) => column.name).filter((name) => !changed[table]?.includes(name));
    if (kept.some((name) => !now.has(name))) throw new CheckFailed(`${table} lost a column`);

    // Rows whose key is empty (SQLite allows it) come in the order of their row number, the same in both.
    let key = old.filter((column) => column.pk > 0).sort((a, b) => a.pk - b.pk).map((column) => quote(column.name));
    if (!key.length) key = [["rowid", "_rowid_", "oid"].find((name) => !old.some((column) => column.name.toLowerCase() === name)) ?? "rowid"];

    const dated = table === "career_nodes" ? DATE_COLUMNS : [];
    const rows = (db: DatabaseSync, has: (name: string) => boolean) => {
      const columns = [...key, ...kept.map(quote), ...dated.map((name) => (has(name) ? quote(name) : "NULL"))];
      const read = db.prepare(`SELECT ${columns.join(", ")} FROM ${quote(table)} ORDER BY ${key.map((name) => `${name} COLLATE BINARY`).join(", ")}`);
      read.setReadBigInts(true); // a number past 2^53 is an error without it
      read.setReturnArrays(true);
      return read.iterate() as unknown as IterableIterator<SQLOutputValue[]>;
    };
    const others = rows(after, (name) => now.has(name));
    const datesAt = key.length + kept.length;
    try {
      for (const row of rows(before, (name) => old.some((column) => column.name === name))) {
        let other = others.next();
        while (!other.done && !key.every((_, i) => same(row[i], other.value[i]))) other = others.next();
        if (other.done) throw new CheckFailed(`${table} lost a row`);
        const twin = other.value;
        for (let i = key.length; i < datesAt; i++) if (!same(row[i], twin[i])) throw new CheckFailed(`a row of ${table} is not what it was`);
        if (dated.length && datesRead(row.slice(datesAt)) !== datesRead(twin.slice(datesAt))) throw new CheckFailed(`a row of ${table} has another date`);
      }
    } finally {
      others.return?.();
    }
  }
}

/** Its bytes are on the disk, not only on their way. */
function flush(file: string): void {
  // Windows flushes only what is open for writing; elsewhere the old file may be read-only.
  const fd = fs.openSync(file, process.platform === "win32" ? "r+" : "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** The folder's list of names too. Windows cannot, and some network disks do not know how. */
function flushFolder(dir: string): void {
  if (process.platform === "win32") return;
  try {
    flush(dir);
  } catch (error) {
    if (!["EINVAL", "ENOTSUP", "EOPNOTSUPP"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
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
export function upgradeTwin(home: string, opts: { now?: Date; freeBytes?: (dir: string) => number; stop?: (step: UpgradeStop, db?: DatabaseSync) => void } = {}): UpgradeReport | null {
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
    checkRoom(home, file, opts.freeBytes);
    opts.stop?.("planned");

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

      // The check: SQLite says it is whole, no row went missing or changed, and the twin answers.
      const integrity = db.prepare("PRAGMA integrity_check").all() as Array<Record<string, unknown>>;
      if (integrity.length !== 1 || Object.values(integrity[0]!)[0] !== "ok") throw new CheckFailed("it is not whole");
      const after = counts(db);
      for (const [table, n] of before) if (after.get(table) !== n) throw new CheckFailed(`${table} had ${n} rows and has ${after.get(table) ?? 0}`);
      const original = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
      try {
        compareContents(original, db, changesFrom(from));
      } finally {
        original.close();
      }
      // An error of a read may quote the row it broke on, so only the read is named.
      let read = "status";
      try {
        assertTwin(db, "The upgraded copy");
        status(db);
        read = "find";
        find(db, "a");
        const first = db.prepare("SELECT id, name FROM career_nodes WHERE kind = 'skill' ORDER BY id LIMIT 1").get() as { id: number; name: string } | undefined;
        if (first) {
          read = "open";
          open(db, `sosia:fact/${first.id}`);
          read = "prove";
          prove(db, first.name);
        }
      } catch {
        throw new CheckFailed(`a read failed: ${read}`);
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
    flush(snapshot);
    flushFolder(home);
    flush(copy);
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
