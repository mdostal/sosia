// Upgrading a twin written by an older Sosia (story ap-10). An own twin is the
// only copy of its records, so the old file is never changed in place:
// lock, look for room, take the file for this upgrade alone, copy it, upgrade the copy, check it (integrity,
// row counts, every old row by content and the four reads), keep the old file
// as a snapshot, flush both to disk, and only then rename the copy over it. A step that fails, or a crash anywhere, leaves the old twin
// exactly as it was, and the next start tries again.
import { renameLocked } from "./private-folder.ts";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import { resolveEmployerRow, writeEmployerEdge, yesEmployerPassages, type EmployerEdge, type EmployerEdgeSuggestion } from "./employer-edges.ts";
import { CAREER_EVIDENCE_KINDS, type CareerNodeKind } from "./graph/schema.ts";
import { careerNodeKey, datesOfRow, severalEmployers } from "./graph/store.ts";
import { holdEvidence } from "./held.ts";
import { assertTwin, AUTO_TABLES, BUSY_WAIT_MS, CAREER_TABLES, isBusy, JOINS_TABLE, ORIGIN_TABLE, getMeta, setMeta, INTERVIEW_TABLES, SUGGESTION_TABLES, TWIN_FORMAT, twinDbPath } from "./home.ts";
import { indexFacts } from "./import-gigradar.ts";
import { alive, takeLock } from "./lock.ts";
import { factIdentities } from "./suggestion-identity.ts";
import { find, open, prove, status } from "./twin.ts";
import { releaseUpgradeHeld, UPGRADE_HELD_FILE, upgradeHeld, UpgradeHeldError, type UpgradeHeld } from "./upgrade-held.ts";

/** Where an upgrade can be stopped, for tests: once there is room and before the copy, after the copy, after the steps ran, after the check, after the snapshot. */
export type UpgradeStop = "planned" | "copied" | "upgraded" | "checked" | "snapshot";

export interface EmployerEdgesReport {
  edges: number;
  employers: number;
  skipped: number;
  /** Row-count additions per table, checked by upgradeTwin. */
  tables: Record<string, number>;
}

function parseAttributes(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Every live role, project and outcome on file with a `suggestionEmployer` gets its
 * employer edge (story rt-41). In a mirror twin, does nothing. Skip rules run once per
 * fact; then `writeEmployerEdge` runs once per matching yes of that fact, oldest first,
 * so old and new yeses share the same undo shape.
 */
export function addEmployerEdges(db: DatabaseSync, now = new Date().toISOString()): EmployerEdgesReport {
  if (getMeta(db, "mode") !== "own") return { edges: 0, employers: 0, skipped: 0, tables: {} };

  const candidates = db
    .prepare("SELECT id, kind, name, attributes FROM career_nodes WHERE kind IN ('role', 'project', 'outcome') AND invalidated_at IS NULL ORDER BY id")
    .all() as Array<{ id: number; kind: "role" | "project" | "outcome"; name: string; attributes: string }>;

  const hasLiveEmployerEdge = db.prepare(
    `SELECT 1 FROM career_edges e
     JOIN career_nodes n ON n.id = e.to_id
     WHERE e.from_id = ? AND e.relation IN ('role_at', 'part_of') AND n.kind = 'employer' AND e.invalidated_at IS NULL
     LIMIT 1`,
  );
  const hasWithdrawnEdge = db.prepare(
    "SELECT 1 FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = ? AND invalidated_at IS NOT NULL LIMIT 1",
  );
  const yesesOf = db.prepare(
    "SELECT id, from_source, what, passage, sources, undo, accepted_by FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ? ORDER BY COALESCE(json_extract(undo, '$.seq'), id), id",
  );
  const updateUndo = db.prepare("UPDATE suggestions SET undo = ? WHERE id = ?");
  const countHeld = db.prepare("SELECT count(*) AS n FROM held_evidence WHERE evidence_id IN (SELECT value FROM json_each(?))");

  const identities = factIdentities(db);
  let edges = 0;
  let employers = 0;
  let skipped = 0;
  let evidenceAdded = 0;
  let copiesAdded = 0;
  let heldAdded = 0;

  for (const fact of candidates) {
    const attr = parseAttributes(fact.attributes);
    const employerName = typeof attr?.suggestionEmployer === "string" ? attr.suggestionEmployer.trim() : "";
    if (!employerName) continue;

    if (hasLiveEmployerEdge.get(fact.id)) {
      skipped += 1;
      continue;
    }

    const relation = fact.kind === "role" ? "role_at" : "part_of";
    let resolved = resolveEmployerRow(db, employerName, attr, identities.employerKeys);
    if (resolved?.invalidated_at) {
      skipped += 1;
      continue;
    }
    if (resolved && hasWithdrawnEdge.get(fact.id, resolved.id, relation)) {
      skipped += 1;
      continue;
    }

    const targetKeys = new Set<string>([careerNodeKey("employer", employerName)]);
    if (resolved) targetKeys.add(`node:${resolved.id}`);

    const yeses = (yesesOf.all(fact.id) as unknown as EmployerEdgeSuggestion[]).filter((yes) =>
      yesEmployerPassages(yes, targetKeys, identities.employerKeys).names,
    );
    if (!yeses.length) continue;

    let createdEdgeForFact = false;
    for (const yes of yeses) {
      const hadEmployer = Boolean(resolved);
      const by = yes.accepted_by === "auto" ? "auto" : "owner";
      const result = writeEmployerEdge(db, fact.id, employerName, yes, by, now);
      if (!result) continue;

      if (!hadEmployer && result.madeEmployer) {
        employers += 1;
        resolved = { id: result.madeEmployer.id, name: employerName, confirmation_state: "proposed", invalidated_at: null };
        identities.employerKeys.set(careerNodeKey("employer", employerName), `node:${result.madeEmployer.id}`);
        targetKeys.add(`node:${result.madeEmployer.id}`);
      }
      if (!createdEdgeForFact) {
        edges += 1;
        createdEdgeForFact = true;
      }

      const newCopies = [...(result.edge.added ?? []), ...(result.madeEmployer?.added ?? [])];
      if (newCopies.length) {
        evidenceAdded += newCopies.length;
        copiesAdded += newCopies.length;
        heldAdded += Number((countHeld.get(JSON.stringify(newCopies)) as { n: number }).n);
      }

      const undo = yes.undo ? (JSON.parse(yes.undo) as Record<string, unknown>) : {};
      const existingEdges = Array.isArray(undo.employerEdges) ? [...(undo.employerEdges as EmployerEdge[])] : [];
      const matchIdx = existingEdges.findIndex((item) => item.id === result.edge.id);
      if (matchIdx >= 0) existingEdges[matchIdx] = { ...existingEdges[matchIdx], ...result.edge };
      else existingEdges.push(result.edge);
      undo.employerEdges = existingEdges;
      if (result.madeEmployer) undo.madeEmployer = result.madeEmployer;
      updateUndo.run(JSON.stringify(undo), yes.id);
    }
  }

  const tables: Record<string, number> = {};
  if (employers) tables.career_nodes = employers;
  if (edges) tables.career_edges = edges;
  if (evidenceAdded) tables.career_evidence = evidenceAdded;
  if (copiesAdded) tables.piece_copy = copiesAdded;
  if (heldAdded) tables.held_evidence = heldAdded;
  return { edges, employers, skipped, tables };
}

function createFormat10Tables(db: DatabaseSync): void {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('held_evidence') WHERE name = 'source'").get()) db.exec("ALTER TABLE held_evidence ADD COLUMN source TEXT");
  db.exec(CAREER_TABLES);
}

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
  // 9 (rt-27): who accepted a suggestion, and the log of automatic acceptances. Every yes so far is the owner's; the log starts empty.
  8: (db) => {
    if (!db.prepare("SELECT 1 FROM pragma_table_info('suggestions') WHERE name = 'accepted_by'").get()) {
      db.exec("ALTER TABLE suggestions ADD COLUMN accepted_by TEXT CHECK (accepted_by IN ('owner', 'auto'))");
      db.exec("UPDATE suggestions SET accepted_by = 'owner' WHERE state = 'yes'");
    }
    db.exec(AUTO_TABLES);
    db.exec("CREATE INDEX IF NOT EXISTS suggestions_yes ON suggestions(id) WHERE state = 'yes' AND undo IS NOT NULL");
  },
  // 10 (rt-40b / rt-41): copies, holds on papers, undos and answers, what held evidence quotes, and employer edges for jobs on file.
  9: (db) => {
    createFormat10Tables(db);
    return addEmployerEdges(db).tables;
  },
  // 11 (rt-84): joining two names that are one thing. Starts empty; no existing row changes.
  10: (db) => {
    db.exec(JOINS_TABLE);
  },
};

/**
 * Per step (by the format it starts from), the columns of old rows it may
 * change, by table. Anything else that differs fails the check. Step 9 updates
 * `suggestions.undo` so old yeses carry the same employer-edge undo as new ones.
 * A key column cannot be named: it is how a row is found.
 * A view, trigger or index a step changes or drops is named by itself, with [].
 */
export const UPGRADE_CHANGES: Readonly<Record<number, Record<string, string[]>>> = {
  9: { suggestions: ["undo"] },
};

export interface UpgradeReport {
  from: number;
  to: number;
  /** The old file's name in the twin's folder, kept to go back to. */
  snapshot: string;
  /** Counts from adding employer edges when upgrading through format 10. */
  employerEdges?: { edges: number; employers: number; skipped: number };
}

const formatOf = (db: DatabaseSync): number => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const stamp = (now: Date): string => now.toISOString().replace(/\.\d+Z$/, "Z").replace(/[:]/g, "-");

/** The search index and the tables SQLite keeps for it. An upgrade may rebuild it. */
const FIND_INDEX = ["", "_data", "_idx", "_content", "_docsize", "_config"].map((end) => `'find_index${end}'`).join(", ");
/** Every table but SQLite's own and the search index. In GLOB, unlike LIKE, _ is only itself. */
const tablesOf = (db: DatabaseSync): string[] =>
  (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT IN (${FIND_INDEX})`).all() as Array<{ name: string }>).map(({ name }) => name);

function counts(db: DatabaseSync): Map<string, number> {
  return new Map(tablesOf(db).map((name) => [name, Number((db.prepare(`SELECT count(*) AS n FROM ${quote(name)}`).get() as { n: number }).n)]));
}

export type UpgradeProblem = "no_room" | "in_use" | "not_upgraded";
/** Why an upgrade did not happen. The twin is as it was, and the message never holds a row or a path. */
export class UpgradeError extends Error {
  readonly code: UpgradeProblem;
  constructor(code: UpgradeProblem, message: string) {
    super(message);
    this.code = code;
  }
}
class CheckFailed extends UpgradeError {
  constructor(why: string) {
    super("not_upgraded", `The upgraded copy failed its check (${why}); the twin was not changed`);
  }
}
const inUse = () => new UpgradeError("in_use", "Something else has the twin open; close it and try again. Nothing was changed");

/** What the steps from this format on may change, together. */
function changesFrom(from: number): Record<string, string[]> {
  const all: Record<string, string[]> = {};
  for (let format = from; format < TWIN_FORMAT; format++) {
    for (const [table, columns] of Object.entries(UPGRADE_CHANGES[format] ?? {})) all[table] = [...(Object.hasOwn(all, table) ? all[table]! : []), ...columns];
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
 * twin's file and what still waits in its write-ahead log. When the disk cannot say what is free the upgrade goes on; a
 * disk that turns out to be full stops it later, with the old file untouched.
 */
export function checkRoom(home: string, file: string, freeBytes: (dir: string) => number = freeOnDisk): void {
  const needed = (fs.statSync(file).size + (fs.statSync(`${file}-wal`, { throwIfNoEntry: false })?.size ?? 0)) * 3;
  const free = freeBytes(home);
  // Rounded apart, so the two never read the same.
  const mb = (bytes: number, round: (n: number) => number) => `${(round(bytes / 1e5) / 10).toFixed(1)} MB`;
  if (free < needed) throw new UpgradeError("no_room", `The upgrade needs ${mb(needed, Math.ceil)} of free room and found ${mb(free, Math.floor)}; nothing was changed`);
}

const same = (a: SQLOutputValue | undefined, b: SQLOutputValue | undefined): boolean => a === b || (a instanceof Uint8Array && b instanceof Uint8Array && Buffer.compare(a, b) === 0);

/** What datesOfRow() asks for. */
const DATE_COLUMNS = ["id", "kind", "valid_from", "valid_to", "attributes"];
/** When a fact was true, by the same read as the app's. */
function datesRead([id, kind, validFrom, validTo, attributes]: SQLOutputValue[], several: (id: number) => boolean): string {
  const word = (value: SQLOutputValue | undefined) => (value === null || value === undefined ? null : String(value));
  const { from, to, end } = datesOfRow({ id: Number(id), kind: kind as CareerNodeKind, valid_from: word(validFrom), valid_to: word(validTo), attributes: String(attributes) }, several);
  return JSON.stringify([from, to, end]);
}

/** Views, triggers and indexes with the words that made them. */
const madeOf = (db: DatabaseSync): Map<string, string> =>
  new Map((db.prepare("SELECT type, name, sql FROM sqlite_master WHERE type IN ('view', 'trigger', 'index') AND sql IS NOT NULL").all() as Array<{ type: string; name: string; sql: string }>).map((made) => [`${made.type} ${made.name}`, made.sql]));

/**
 * Every row of `before` is in `after`, with the same value in every column
 * `changed` does not name, and every fact has the same dates. What is new in
 * `after` passes. Views, triggers and indexes are there as they were. Both tables are read once, side by side in the order of the
 * key, so nothing is held in memory. Says which table, never what is in it.
 */
export function compareContents(before: DatabaseSync, after: DatabaseSync, changed: Record<string, string[]>): void {
  const here = new Set(tablesOf(after));
  const columnsOf = (db: DatabaseSync, table: string) => db.prepare("SELECT name, pk FROM pragma_table_info(?)").all(table) as Array<{ name: string; pk: number }>;
  for (const table of tablesOf(before)) {
    if (!here.has(table)) throw new CheckFailed(`${table} is missing`);
    const old = columnsOf(before, table);
    const now = new Set(columnsOf(after, table).map((column) => column.name));
    // Also one that may change: changing is not dropping.
    if (old.some((column) => !now.has(column.name))) throw new CheckFailed(`${table} lost a column`);
    const kept = old.map((column) => column.name).filter((name) => !(Object.hasOwn(changed, table) && changed[table]!.includes(name)));

    let key = old.filter((column) => column.pk > 0).sort((a, b) => a.pk - b.pk).map((column) => quote(column.name));
    if (!key.length) key = [["rowid", "_rowid_", "oid"].find((name) => !old.some((column) => column.name.toLowerCase() === name)) ?? "rowid"];
    // SQLite lets a key be empty, and then it finds no single row: the whole row does.
    else if (before.prepare(`SELECT 1 FROM ${quote(table)} WHERE ${key.map((name) => `${name} IS NULL`).join(" OR ")} LIMIT 1`).get()) key = [...key, ...kept.map(quote)];

    const dated = table === "career_nodes" ? DATE_COLUMNS : [];
    const severalBefore = severalEmployers(before);
    const severalAfter = severalEmployers(after);
    const rows = (db: DatabaseSync) => {
      const columns = [...key, ...kept.map(quote), ...dated.map(quote)];
      const read = db.prepare(`SELECT ${columns.join(", ")} FROM ${quote(table)} ORDER BY ${key.map((name) => `${name} COLLATE BINARY`).join(", ")}`);
      read.setReadBigInts(true); // a number past 2^53 is an error without it
      read.setReturnArrays(true);
      return read.iterate() as unknown as IterableIterator<SQLOutputValue[]>;
    };
    const others = rows(after);
    const datesAt = key.length + kept.length;
    try {
      for (const row of rows(before)) {
        let other = others.next();
        while (!other.done && !key.every((_, i) => same(row[i], other.value[i]))) other = others.next();
        if (other.done) throw new CheckFailed(`${table} lost a row`);
        const twin = other.value;
        for (let i = key.length; i < datesAt; i++) if (!same(row[i], twin[i])) throw new CheckFailed(`a row of ${table} is not what it was`);
        if (dated.length && datesRead(row.slice(datesAt), severalBefore) !== datesRead(twin.slice(datesAt), severalAfter)) throw new CheckFailed(`a row of ${table} has another date`);
      }
    } finally {
      others.return?.();
    }
  }
  const now = madeOf(after);
  for (const [made, sql] of madeOf(before)) {
    if (now.get(made) !== sql && !Object.hasOwn(changed, made.slice(made.indexOf(" ") + 1))) throw new CheckFailed(`the ${made} is not what it was`);
  }
}

const LEFT = /^twin\.db\.upgrading-(\d+)-[0-9a-f]+(-journal|-wal|-shm)?$/;
/**
 * Removes the copies an upgrade left when it was stopped, of a process that is
 * gone. An upgrade never waits half way, so one of this process's own number
 * is from an earlier process that had it.
 */
export function clearStoppedUpgrades(home: string): string[] {
  const left = fs.readdirSync(home, { withFileTypes: true }).filter((entry) => {
    const pid = Number(LEFT.exec(entry.name)?.[1] ?? NaN);
    return entry.isFile() && !Number.isNaN(pid) && (pid === process.pid || !alive(pid));
  });
  for (const { name } of left) fs.rmSync(path.join(home, name), { force: true });
  return left.map(({ name }) => name);
}

/**
 * The twin's file for this upgrade alone, as SQLite reads it, until `close`.
 * Leaving WAL mode takes all of its log into the file and removes it; SQLite
 * does that only when no other connection is open, and else changes nothing.
 * `hold` takes the lock (again) and stops when anybody wrote since the first
 * time. It is asked again after every look at the bare file, because closing
 * a file drops this process's own locks on it (POSIX).
 */
function takeAlone(file: string): { db: DatabaseSync; hold: () => void; copyTo: (copy: string) => void } {
  const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
  let version: unknown;
  const hold = () => {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.exec("BEGIN EXCLUSIVE");
    const now = Object.values(db.prepare("PRAGMA data_version").get()!)[0];
    version ??= now;
    if (now !== version) throw inUse();
  };
  const orInUse = <A extends unknown[]>(work: (...args: A) => void) => (...args: A): void => {
    try {
      work(...args);
    } catch (error) {
      throw isBusy(error) ? inUse() : error;
    }
  };
  try {
    orInUse(() => {
      const mode = Object.values(db.prepare("PRAGMA journal_mode = DELETE").get()!)[0];
      hold();
      if (mode !== "delete" || fs.existsSync(`${file}-wal`)) throw inUse();
      fs.rmSync(`${file}-shm`, { force: true });
    })();
  } catch (error) {
    db.close();
    throw error;
  }
  return {
    db,
    hold: orInUse(hold),
    // Only a read holds the file meanwhile: Windows lets nobody read past an exclusive lock.
    copyTo: orInUse((copy: string) => {
      db.exec("ROLLBACK; BEGIN");
      db.prepare("SELECT count(*) FROM sqlite_master").get();
      fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL);
      hold();
    }),
  };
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
  const db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
  try {
    assertTwin(db, file, { olderIsFine: true });
    return formatOf(db);
  } finally {
    db.close();
  }
}

/** The hold mark when this folder's twin is held before an update; null when there is no twin, no mark, or the mark is for another format. */
export function twinUpgradeHeld(home: string): UpgradeHeld | null {
  if (!fs.existsSync(path.join(home, UPGRADE_HELD_FILE)) || !fs.existsSync(twinDbPath(home))) return null;
  try {
    return upgradeHeld(home, twinFormat(home));
  } catch {
    return null;
  }
}

/**
 * Brings the twin in `home` to this Sosia's format. Returns null when there is
 * nothing to do. Takes the folder's lock, so an import or restore never runs
 * under it. A twin the owner took back (rt-43) is upgraded only when `asked`.
 */
export function upgradeTwin(home: string, opts: { asked?: boolean; now?: Date; freeBytes?: (dir: string) => number; stop?: (step: UpgradeStop, db?: DatabaseSync) => void } = {}): UpgradeReport | null {
  const file = twinDbPath(home);
  if (!fs.existsSync(file)) throw new Error("There is no twin here to upgrade");
  const needed = (): boolean => {
    const format = twinFormat(home);
    if (format >= TWIN_FORMAT) return false;
    if (!opts.asked && upgradeHeld(home, format)) throw new UpgradeHeldError();
    return true;
  };
  if (!needed()) return null;
  const now = opts.now ?? new Date();
  const release = takeLock(home, "upgrade", now);
  const copy = `${file}.upgrading-${process.pid}-${randomBytes(4).toString("hex")}`;
  let snapshot: string | null = null;
  let placed = false;
  let original: ReturnType<typeof takeAlone> | null = null;
  try {
    // Another start may have upgraded it, or the owner taken it back, while this one waited.
    if (!needed()) return null;
    clearStoppedUpgrades(home);
    checkRoom(home, file, opts.freeBytes);
    opts.stop?.("planned");

    // From here to the rename nobody else writes the old file, and what it held is read through SQLite.
    original = takeAlone(file);
    const from = formatOf(original.db);
    const before = counts(original.db);
    original.copyTo(copy);
    fs.chmodSync(copy, 0o600);
    opts.stop?.("copied");

    const db = new DatabaseSync(copy);
    let employerEdges: { edges: number; employers: number; skipped: number } | undefined;
    try {
      db.exec("PRAGMA foreign_keys = ON");
      db.exec("BEGIN IMMEDIATE");
      try {
        for (let format = from; format < TWIN_FORMAT; format++) {
          const step = UPGRADE_STEPS[format];
          if (!step) throw new Error(`This Sosia cannot upgrade a twin of format ${format}`);
          // A step declares its intended additions; unexpected changes still fail the count check.
          let additions: Record<string, number> | void;
          if (format === 9) {
            createFormat10Tables(db);
            const report = addEmployerEdges(db, now.toISOString());
            employerEdges = { edges: report.edges, employers: report.employers, skipped: report.skipped };
            additions = report.tables;
          } else {
            additions = step(db);
          }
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
      compareContents(original.db, db, changesFrom(from));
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
    original.hold();
    flushFolder(home);
    flush(copy);
    // Windows does not rename over a file that is open.
    if (process.platform === "win32") original.db.close();
    renameLocked(copy, file);
    placed = true;
    try {
      releaseUpgradeHeld(home);
      flushFolder(home);
    } catch {
      // The rename is done. After a power cut the folder has the old twin or the new one, each whole.
    }
    return { from, to: TWIN_FORMAT, snapshot: path.basename(snapshot), ...(employerEdges ? { employerEdges } : {}) };
  } finally {
    if (original?.db.isOpen) original.db.close();
    for (const end of ["", "-journal", "-wal", "-shm"]) fs.rmSync(`${copy}${end}`, { force: true });
    if (!placed && snapshot) fs.rmSync(snapshot, { force: true });
    release();
  }
}
