// Copies the twin's records out of a GigRadar database. GigRadar keeps
// owning them for now, so the result is a mirror: built in a new file,
// compared row by row, and only then put in place of the previous one. The
// source is opened read-only and read in one transaction.
import { renameLocked } from "./private-folder.ts";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { assertTwin, BUSY_WAIT_MS, busyAsBusyError, createTwin, getMeta, setMeta, twinDbPath } from "./home.ts";
import { forgottenIn } from "./choices.ts";
import { keepForgottenOut } from "./forget-twin.ts";
import { holdEvidence } from "./held.ts";
import { lockHolder, withLock } from "./lock.ts";
import { indexRecordings } from "./index-recordings.ts";

/** Parents first, so foreign keys hold while copying. */
const GRAPH_TABLES = ["career_nodes", "career_edges", "career_skill_versions", "career_evidence", "career_facets"];
/** Kept exactly as they are until their own code moves here. */
const CARRIED_TABLES = ["episodes", "corpus_sources", "consolidation_proposals", "interview_sessions", "interview_turns"];

export interface ImportReport {
  file: string;
  tables: Record<string, number>;
  recordings: { searchable: number; held: Record<string, number> };
  ownPassages: number;
  heldEvidence: number;
}

type Row = Record<string, null | number | bigint | string | Uint8Array>;
const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const columns = (db: DatabaseSync, table: string): string[] => (db.prepare(`PRAGMA table_info(${quote(table)})`).all() as Array<{ name: string }>).map((c) => c.name);
const createSql = (db: DatabaseSync, table: string): string | undefined =>
  (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { sql: string } | undefined)?.sql;

function fingerprint(db: DatabaseSync, table: string, cols: readonly string[]): { count: number; hash: string } {
  const list = cols.map(quote).join(", ");
  const hash = createHash("sha256");
  let count = 0;
  for (const row of db.prepare(`SELECT ${list} FROM ${quote(table)} ORDER BY ${list}`).iterate()) {
    hash.update(JSON.stringify(Object.values(row as Row), (_key, value) => (typeof value === "bigint" ? `${value}n` : value)) + "\n");
    count += 1;
  }
  return { count, hash: hash.digest("hex") };
}

function copyTable(from: DatabaseSync, to: DatabaseSync, table: string): number {
  const cols = columns(from, table);
  const unknown = cols.filter((name) => !columns(to, table).includes(name));
  if (unknown.length) throw new Error(`${table} has columns this Sosia does not know: ${unknown.join(", ")}`);
  const insert = to.prepare(`INSERT INTO ${quote(table)} (${cols.map(quote).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`);
  // career_nodes and career_edges point at rows of their own table (supersedes_id), in any order.
  for (const row of from.prepare(`SELECT * FROM ${quote(table)}`).iterate()) insert.run(...cols.map((name) => (row as Row)[name]!));
  const [before, after] = [fingerprint(from, table, cols), fingerprint(to, table, cols)];
  if (before.count !== after.count || before.hash !== after.hash) throw new Error(`${table} does not match after copying (${before.count} rows, got ${after.count})`);
  return after.count;
}

// indexRecordings moved to index-recordings.ts (ap-09), so a transcript the owner adds is checked the same way.
export { indexRecordings };

/** Current facts, and evidence that is not held and does not hang on a withdrawn fact. */
export function indexFacts(db: DatabaseSync): void {
  db.exec(`
    INSERT INTO find_index (text, link, kind)
      SELECT name || ' ' || COALESCE(summary, '') || CASE WHEN kind = 'certification' THEN ' certificate certificates ' || COALESCE(json_extract(attributes, '$.issuer'), '') ELSE '' END, 'sosia:fact/' || id, 'fact' FROM career_nodes WHERE invalidated_at IS NULL;
    INSERT INTO find_index (text, link, kind)
      SELECT e.passage, 'sosia:evidence/' || e.id, 'evidence' FROM career_evidence e
      WHERE e.id NOT IN (SELECT evidence_id FROM held_evidence)
        AND NOT EXISTS (SELECT 1 FROM career_nodes n WHERE e.target = 'node:' || n.id AND n.invalidated_at IS NOT NULL);
  `);
}

/** Refuses anything at `file` that is not a mirror twin. A twin from an older Sosia may be replaced. */
function assertReplaceable(db: DatabaseSync, file: string): void {
  assertTwin(db, file, { olderIsFine: true });
  if (getMeta(db, "mode") !== "mirror") throw new Error("This twin owns its records now; importing would overwrite them");
}

/**
 * Puts the new file in place of the old one. The old one is locked and its
 * mode read again first, so a twin that came to own its records while this
 * import ran is never replaced.
 */
function replace(building: string, file: string, afterRename?: () => void): void {
  if (!fs.existsSync(file)) {
    // link fails when a file appeared meanwhile, where rename would replace it.
    fs.linkSync(building, file);
    fs.rmSync(building);
    return;
  }
  busyAsBusyError(path.dirname(file), () => {
    const current = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
    try {
      current.exec("BEGIN EXCLUSIVE");
      assertReplaceable(current, file);
      if (process.platform !== "win32") {
        fs.renameSync(building, file);
        afterRename?.();
      }
    } finally {
      if (current.isTransaction) current.exec("ROLLBACK");
      current.close();
    }
  });
  // Windows cannot replace an open SQLite file. The folder lock still
  // excludes a switch to owner mode after the check above.
  if (process.platform === "win32") {
    renameLocked(building, file);
    afterRename?.();
  }
}

export function importGigradar(input: {
  source: string;
  home: string;
  ownerNames: readonly string[];
  now?: string;
  /** Called once the new twin is built and before it replaces the old one. For tests. */
  beforeReplace?: () => void;
}): ImportReport {
  if (!input.ownerNames.some((name) => name.trim())) throw new Error("Name the owner as the transcripts spell it, or nobody's words can be told apart");
  if (!fs.existsSync(input.source)) throw new Error(`${input.source} does not exist`);
  // One lock for the folder (ap-10): never under a restore, an upgrade, a backup or the switch.
  return withLock(input.home, "import", () => build(input));
}

/** Internal composition point: caller holds the folder lock; validation happens before publication. */
export function buildForSwitch(input: Parameters<typeof importGigradar>[0], finish: (file: string, read: GigradarForSwitch) => void, afterRename?: () => void): ImportReport {
  const holder = lockHolder(input.home);
  if (holder?.pid !== process.pid || holder.what !== "switch") throw new Error("The switch must hold the twin folder lock");
  return build(input, finish, afterRename);
}

export function importGigradarHourly(input: Parameters<typeof importGigradar>[0]): ImportReport | { skipped: true } {
  return withLock(input.home, "import", () => busyAsBusyError(input.home, () => {
    const db = new DatabaseSync(twinDbPath(input.home), { readOnly: true, timeout: BUSY_WAIT_MS });
    try {
      assertTwin(db, "The twin", { olderIsFine: true });
      const mode = getMeta(db, "mode");
      if (mode === "own") return { skipped: true };
      if (mode !== "mirror") throw new Error("The twin's mode is unknown; import refused");
    } finally { db.close(); }
    if (!input.ownerNames.some(name => name.trim())) throw new Error("Name the owner for the import");
    return build(input);
  }));
}

function build(input: Parameters<typeof importGigradar>[0], finish?: (file: string, read: GigradarForSwitch) => void, afterRename?: () => void): ImportReport {
  return busyAsBusyError(input.home, () => buildLocked(input, finish, afterRename));
}

function buildLocked(input: Parameters<typeof importGigradar>[0], finish?: (file: string, read: GigradarForSwitch) => void, afterRename?: () => void): ImportReport {
  const file = twinDbPath(input.home);
  let identity: string | null = null;
  if (fs.existsSync(file)) {
    const current = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
    try {
      assertReplaceable(current, file);
      identity = getMeta(current, "twin_id");
    } finally {
      current.close();
    }
  }
  const building = `${file}.new`;
  fs.rmSync(building, { force: true });
  fs.rmSync(`${building}-journal`, { force: true });
  const source = new DatabaseSync(input.source, { readOnly: true, timeout: BUSY_WAIT_MS });
  let twin: DatabaseSync | null = null;
  try {
    source.exec("BEGIN");
    for (const table of ["career_nodes", "career_evidence", "episodes"]) if (!createSql(source, table)) throw new Error(`${input.source} has no ${table} table; is it a GigRadar database?`);
    twin = createTwin(building, "mirror");
    twin.exec("BEGIN; PRAGMA defer_foreign_keys = ON;");
    const tables: Record<string, number> = {};
    for (const table of GRAPH_TABLES) if (createSql(source, table)) tables[table] = copyTable(source, twin, table);
    for (const table of CARRIED_TABLES) {
      const sql = createSql(source, table);
      if (!sql) continue;
      // An empty twin has its own copy of some of these; the source's definition wins, new columns and all.
      twin.exec(`DROP TABLE IF EXISTS ${quote(table)}`);
      twin.exec(sql);
      tables[table] = copyTable(source, twin, table);
    }
    // What the owner forgot stays out (so-16): hidden here, still in GigRadar.
    const forgotten = keepForgottenOut(twin, forgottenIn(input.home));
    const spoken = indexRecordings(twin, input.ownerNames);
    const heldEvidence = holdEvidence(twin);
    indexFacts(twin);
    if (identity) setMeta(twin, "twin_id", identity);
    setMeta(twin, "imported_at", input.now ?? new Date().toISOString());
    setMeta(twin, "owner_names", JSON.stringify(input.ownerNames));
    twin.exec("COMMIT");
    if (forgotten) twin.exec("VACUUM");
    const read = finish ? readSwitchSnapshot(source, twin) : null;
    twin.close();
    twin = null;
    if (finish && read) finish(building, read);
    input.beforeReplace?.();
    replace(building, file, afterRename);
    return { file, tables, ...spoken, heldEvidence };
  } catch (error) {
    twin?.close();
    fs.rmSync(building, { force: true });
    throw error;
  } finally {
    source.close();
  }
}

/** One copied table, GigRadar's rows against the twin's, by count and by a fingerprint of every row. */
export interface TableMatch {
  gigradar: number;
  twin: number;
  same: boolean;
}

/** What the switch (so-15) needs from GigRadar's database: the tables compared with the twin, and GigRadar's own log of asking Sosia (so-07). */
export interface GigradarForSwitch {
  tables: Record<string, TableMatch>;
  everAsked: boolean;
  /** Null when GigRadar has no log of asking Sosia. */
  asks: Array<{ asked: number; answered: number; askedAt: string }> | null;
  /** Null when GigRadar has no log of differences. */
  differences: Array<{ matters: boolean; askedAt: string; link: string | null }> | null;
  /** GigRadar's interviews: sessions carried, and proposals the import does not carry. Both move only once the interview runs in Sosia (so-24). */
  interviews: { sessions: number; proposals: number; openProposals: number };
}

/**
 * Reads GigRadar's database for the switch, read-only and in one
 * transaction, and compares every table the import copies with the twin's
 * copy. The twin is only read.
 */
export function readForSwitch(sourceFile: string, twin: DatabaseSync): GigradarForSwitch {
  return busyAsBusyError(path.dirname(sourceFile), () => readForSwitchLocked(sourceFile, twin));
}

function readForSwitchLocked(sourceFile: string, twin: DatabaseSync): GigradarForSwitch {
  if (!fs.existsSync(sourceFile)) throw new Error(`${sourceFile} does not exist`);
  const source = new DatabaseSync(sourceFile, { readOnly: true, timeout: BUSY_WAIT_MS });
  try {
    source.exec("BEGIN");
    return readSwitchSnapshot(source, twin);
  } finally {
    if (source.isTransaction) source.exec("ROLLBACK");
    source.close();
  }
}

/** Whether GigRadar ever asked Sosia anything: a fact, a difference, or who owns the records (which it then acts on). */
function everAsked(source: DatabaseSync): boolean {
  // The table that keeps the answer about the switch is made on the first ask, so its being there is enough.
  if (createSql(source, "sosia_switch")) return true;
  return ["sosia_asks", "sosia_differences"].some((table) => !!createSql(source, table) && source.prepare(`SELECT 1 FROM ${quote(table)} LIMIT 1`).get() !== undefined);
}

/** The same question before anything is written, read-only. */
export function gigradarEverAsked(sourceFile: string): boolean {
  return busyAsBusyError(path.dirname(sourceFile), () => {
    if (!fs.existsSync(sourceFile)) throw new Error(`${sourceFile} does not exist`);
    const source = new DatabaseSync(sourceFile, { readOnly: true, timeout: BUSY_WAIT_MS });
    try {
      if (!createSql(source, "career_nodes")) throw new Error("GigRadar has no career_nodes table; is it a GigRadar database?");
      return everAsked(source);
    } finally { source.close(); }
  });
}

/** Reads the same source transaction that supplied the last import. */
function readSwitchSnapshot(source: DatabaseSync, twin: DatabaseSync): GigradarForSwitch {
  if (!createSql(source, "career_nodes")) throw new Error(`GigRadar has no career_nodes table; is it a GigRadar database?`);
  const tables: Record<string, TableMatch> = {};
  for (const table of [...GRAPH_TABLES, ...CARRIED_TABLES]) {
    if (!createSql(source, table)) continue;
    const cols = columns(source, table);
    const theirs = fingerprint(source, table, cols);
    const known = createSql(twin, table) ? columns(twin, table) : [];
    if (!cols.every((name) => known.includes(name))) {
      tables[table] = { gigradar: theirs.count, twin: known.length ? (twin.prepare(`SELECT count(*) AS n FROM ${quote(table)}`).get() as { n: number }).n : 0, same: false };
      continue;
    }
    const ours = fingerprint(twin, table, cols);
    tables[table] = { gigradar: theirs.count, twin: ours.count, same: theirs.count === ours.count && theirs.hash === ours.hash };
  }
  const asks = createSql(source, "sosia_asks")
    ? (source.prepare("SELECT asked, answered, asked_at FROM sosia_asks ORDER BY asked_at").all() as Array<{ asked: number; answered: number; asked_at: string }>).map((row) => ({
        asked: Number(row.asked),
        answered: Number(row.answered),
        askedAt: row.asked_at,
      }))
    : null;
  const differences = createSql(source, "sosia_differences")
    ? (source.prepare("SELECT matters, asked_at, sosia_link FROM sosia_differences ORDER BY asked_at").all() as Array<{ matters: number; asked_at: string; sosia_link: string | null }>).map((row) => ({
        matters: Number(row.matters) === 1,
        askedAt: row.asked_at,
        link: row.sosia_link,
      }))
    : null;
  const rows = (table: string): number => (createSql(source, table) ? (source.prepare(`SELECT count(*) AS n FROM ${quote(table)}`).get() as { n: number }).n : 0);
  return { tables, everAsked: everAsked(source), asks, differences, interviews: { sessions: rows("interview_sessions"), proposals: rows("interview_proposals"), openProposals: createSql(source, "interview_proposals") ? Number((source.prepare("SELECT count(*) AS n FROM interview_proposals WHERE status IS NULL OR status NOT IN ('accepted', 'rejected', 'approved', 'dismissed')").get() as {n:number}).n) : 0 } };
}
