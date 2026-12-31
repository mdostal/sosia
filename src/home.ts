// Where a twin lives and how its database is opened. A twin's database
// carries its own SQLite application id. Anything else (a job database, a
// stranger's file) is refused before a single table is created in it.
import { privateFolder } from "./private-folder.ts";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { ensureCareerGraphSchema } from "./graph/index.ts";
import { BusyError, lockHolder } from "./lock.ts";
import { upgradeTwin } from "./upgrade.ts";

/** "SOSA" in ASCII. */
export const TWIN_APPLICATION_ID = 0x534f5341;
/** 2: held_evidence and owner_yes (so-18). 3: suggestions, documents and evidence_set_aside (so-06). 4: evidence that is a passed test (so-13). 5: interviews (so-24). 6: document reading notes (rt-15). 7: gathered certificate suggestion sources. 8: piece origin and backup identity (rt-11). 9: automatic acceptance log, rounds and ratings (rt-27). */
export const TWIN_FORMAT = 9;
export const ORIGIN_TABLE = `CREATE TABLE IF NOT EXISTS piece_origin (piece TEXT PRIMARY KEY, program TEXT NOT NULL, said_yes INTEGER NOT NULL CHECK (said_yes IN (0, 1)));`;

/**
 * Automatic acceptance log, rounds and ratings (story rt-27), as format 9 adds them.
 * Automatic acceptances never write owner_yes, owner_confirmed, or confirmation_state = 'owner_confirmed'.
 */
export const AUTO_TABLES = `
  CREATE TABLE IF NOT EXISTS auto_rounds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    level TEXT NOT NULL CHECK (level IN ('careful', 'wide')),
    rule_version TEXT NOT NULL,
    accepted_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'stopped', 'undone'))
  );
  CREATE TABLE IF NOT EXISTS auto_accepts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    round_id INTEGER NOT NULL REFERENCES auto_rounds(id),
    line_key TEXT NOT NULL,
    line_kind TEXT NOT NULL,
    line_name TEXT NOT NULL,
    employer TEXT,
    node_id INTEGER NOT NULL,
    suggestion_ids TEXT NOT NULL,
    take_back_ids TEXT NOT NULL,
    sources_count INTEGER NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('careful', 'wide')),
    rule_version TEXT NOT NULL,
    accepted_at TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'undone', 'owner_yes', 'owner_no'))
  );
  CREATE INDEX IF NOT EXISTS idx_auto_accepts_node ON auto_accepts(node_id, state);
  CREATE INDEX IF NOT EXISTS idx_auto_accepts_round ON auto_accepts(round_id);
  CREATE TABLE IF NOT EXISTS auto_ratings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    auto_accept_id INTEGER NOT NULL UNIQUE REFERENCES auto_accepts(id),
    line_key TEXT NOT NULL,
    line_kind TEXT NOT NULL,
    line_name TEXT NOT NULL,
    employer TEXT,
    sources_count INTEGER NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('careful', 'wide')),
    rule_version TEXT NOT NULL,
    rating TEXT NOT NULL CHECK (rating IN ('right', 'wrong', 'not_sure')),
    reason TEXT CHECK (reason IS NULL OR reason IN ('wrong_date', 'wrong_employer', 'not_me', 'doubled', 'says_too_much', 'other')),
    rated_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

/**
 * What others suggest and the owner decides (story so-06), as format 3 adds
 * them. Only src/record.ts writes to them. IF NOT EXISTS, so the upgrade from
 * format 2 runs the same statements.
 */
export const SUGGESTION_TABLES = `
  -- A change somebody or something suggests. Nothing in it counts until the owner says yes.
  -- state: waiting, yes or no. A "no" keeps its fingerprint, so the same suggestion never comes back.
  -- undo: what the yes changed, so it can be taken back to the row.
  CREATE TABLE IF NOT EXISTS suggestions (
    id INTEGER PRIMARY KEY, from_source TEXT NOT NULL, what TEXT NOT NULL, passage TEXT NOT NULL, place TEXT,
    fingerprint TEXT NOT NULL UNIQUE, state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'yes', 'no')),
    undo TEXT, made_at TEXT NOT NULL, decided_at TEXT, sources TEXT NOT NULL DEFAULT '[]',
    accepted_by TEXT CHECK (accepted_by IS NULL OR accepted_by IN ('owner', 'auto'))
  );
  -- A document the owner brought, kept word for word so a passage taken from it can be checked.
  CREATE TABLE IF NOT EXISTS documents (id INTEGER PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, file TEXT, text TEXT NOT NULL, added_at TEXT NOT NULL, read_note TEXT CHECK (read_note IS NULL OR read_note = 'pictures only'));
  -- Evidence the owner chose against when two sources disagreed. It still opens; it no longer counts.
  CREATE TABLE IF NOT EXISTS evidence_set_aside (evidence_id INTEGER PRIMARY KEY, suggestion_id INTEGER NOT NULL, at TEXT NOT NULL);
`;

/**
 * Where a career interview stands (story so-24), as format 5 adds it. What was
 * said is a recording (episodes, source "interview"); this keeps what a pause
 * must keep. progress is JSON, written only by src/interview/session.ts.
 */
export const INTERVIEW_TABLES = `
  CREATE TABLE IF NOT EXISTS interviews (
    recording_id INTEGER PRIMARY KEY, depth TEXT NOT NULL CHECK (depth IN ('early_career', 'mid_career', 'staff_exec')),
    state TEXT NOT NULL CHECK (state IN ('going', 'paused', 'done')), progress TEXT NOT NULL, started_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
`;

/**
 * - mirror: a copy of what another program still owns. Import replaces it; nothing may be written to it.
 * - own: this twin is the original. Import refuses to touch it.
 */
export type TwinMode = "mirror" | "own";

export function twinHome(env: NodeJS.ProcessEnv = process.env): string {
  if (env.SOSIA_HOME) return path.resolve(env.SOSIA_HOME);
  return path.join(env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "sosia");
}

export const twinDbPath = (home: string): string => path.join(home, "twin.db");
/** Says the opening film was played on this computer (first-run.ts). Kept in the folder, as the window's own storage changes with its port. */
export const OPENING_SEEN = "opening-seen";
/** Light or dark, when the owner chose one in Settings (theme.ts). Kept in the folder for the same reason. */
export const THEME_FILE = "theme";

const pragma = (db: DatabaseSync, name: string): number => Number(Object.values(db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown>)[0]);

export function assertTwin(db: DatabaseSync, file: string, opts: { olderIsFine?: boolean } = {}): void {
  if (pragma(db, "application_id") !== TWIN_APPLICATION_ID) throw new Error(`${file} is not a twin; nothing was changed`);
  const format = pragma(db, "user_version");
  if (format > TWIN_FORMAT) throw new Error(`${file} was written by a newer Sosia (format ${format}, this one knows ${TWIN_FORMAT})`);
  // An older mirror does not know which evidence is held, so it is not read: importing again rebuilds it.
  if (format < TWIN_FORMAT && !opts.olderIsFine) throw new Error(`${file} was written by an older Sosia (format ${format}); run the import again`);
}

/**
 * The recording and waiting tables, as GigRadar's `src/lib/store/episodes.ts`
 * defines them, so an empty twin can be read like an imported one. An import
 * replaces them with the source's own definitions, so a column GigRadar adds
 * breaks nothing.
 */
export const RECORDING_TABLES: Readonly<Record<string, string>> = {
  episodes: `CREATE TABLE episodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, external_id TEXT NOT NULL, occurred_at TEXT NOT NULL,
    title TEXT NOT NULL, participants TEXT NOT NULL DEFAULT '[]', body TEXT NOT NULL, metadata TEXT NOT NULL DEFAULT '{}',
    content_hash TEXT NOT NULL, file_path TEXT, ingested_at TEXT NOT NULL, updated_at TEXT NOT NULL, consolidated_at TEXT,
    UNIQUE (source, external_id)
  )`,
  consolidation_proposals: `CREATE TABLE consolidation_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, episode_id INTEGER REFERENCES episodes(id) ON DELETE SET NULL,
    kind TEXT NOT NULL, dedupe_key TEXT NOT NULL, label TEXT NOT NULL, payload TEXT NOT NULL, provenance TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'dismissed')),
    result TEXT, created_at TEXT NOT NULL, decided_at TEXT,
    UNIQUE (kind, dedupe_key)
  )`,
};

/**
 * Creates the tables of an empty twin. The file must not exist yet. The twin
 * is built in a file beside it, in one transaction, and only then linked into
 * place: a twin stopped half way leaves no `twin.db` behind.
 */
export function createTwin(file: string, mode: TwinMode, opts: { midway?: (db: DatabaseSync) => void } = {}): DatabaseSync {
  if (fs.existsSync(file)) throw new Error(`${file} already exists`);
  privateFolder(path.dirname(file));
  const making = `${file}.making-${process.pid}-${randomBytes(4).toString("hex")}`;
  fs.closeSync(fs.openSync(making, "wx", 0o600));
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(making);
    db.exec(`PRAGMA foreign_keys = ON; BEGIN IMMEDIATE; PRAGMA application_id = ${TWIN_APPLICATION_ID}; PRAGMA user_version = ${TWIN_FORMAT};`);
    ensureCareerGraphSchema(db);
    db.exec(`
      CREATE TABLE twin_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      -- One spoken turn of a recording. at_seconds is null when the transcript has no times.
      CREATE TABLE passages (
        id INTEGER PRIMARY KEY, recording_id INTEGER NOT NULL, seq INTEGER NOT NULL, at_seconds INTEGER,
        speaker TEXT NOT NULL, text TEXT NOT NULL, own INTEGER NOT NULL CHECK (own IN (0, 1)),
        UNIQUE (recording_id, seq)
      );
      -- Recordings that are kept out of search until the owner says what they are.
      CREATE TABLE held_recordings (recording_id INTEGER PRIMARY KEY, reason TEXT NOT NULL);
      -- Evidence that came out of a held recording, or cannot be told apart from one. Out of every answer while it is here.
      CREATE TABLE held_evidence (evidence_id INTEGER PRIMARY KEY, recording_id INTEGER, reason TEXT NOT NULL);
      -- When the owner said yes to a fact, and the level it had then. Evidence added later needs its own yes to count as proof.
      CREATE TABLE owner_yes (node_id INTEGER PRIMARY KEY REFERENCES career_nodes(id) ON DELETE CASCADE, said_at TEXT NOT NULL, fluency_tier TEXT);
      -- The index says where, the record says what: rebuilt from the tables above at any time.
      CREATE VIRTUAL TABLE find_index USING fts5 (text, link UNINDEXED, kind UNINDEXED, tokenize = 'porter unicode61 remove_diacritics 2');
    `);
    db.exec(SUGGESTION_TABLES);
    db.exec(INTERVIEW_TABLES);
    db.exec(ORIGIN_TABLE);
    db.exec(AUTO_TABLES);
    for (const sql of Object.values(RECORDING_TABLES)) db.exec(sql);
    setMeta(db, "mode", mode);
    setMeta(db, "twin_id", randomBytes(16).toString("hex"));
    opts.midway?.(db);
    db.exec("COMMIT");
    db.close();
    db = null;
    // link fails when a file appeared meanwhile, where rename would replace it.
    fs.linkSync(making, file);
  } catch (error) {
    if (db?.isTransaction) db.exec("ROLLBACK");
    db?.close();
    throw error;
  } finally {
    fs.rmSync(making, { force: true });
    fs.rmSync(`${making}-journal`, { force: true });
  }
  const twin = new DatabaseSync(file);
  twin.exec("PRAGMA foreign_keys = ON");
  return twin;
}

/** How long a connection waits for another one's write before it gives up. */
export const BUSY_WAIT_MS = 5000;

/** True for SQLite's "database is locked" (SQLITE_BUSY or SQLITE_LOCKED, extended codes included). */
export function isBusy(error: unknown): boolean {
  const code = (error as { errcode?: unknown } | null)?.errcode;
  return typeof code === "number" && ((code & 0xff) === 5 || (code & 0xff) === 6);
}

/** Says what is running instead of a raw "database is locked". */
export function busyAsBusyError<T>(home: string, work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (isBusy(error)) throw new BusyError(lockHolder(home));
    throw error;
  }
}

/** Async counterpart: catches SQLite backup promises as well as synchronous reads. */
export async function busyAsBusyErrorAsync<T>(home: string, work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) {
    if (isBusy(error)) throw new BusyError(lockHolder(home));
    throw error;
  }
}

export function openTwin(home: string): DatabaseSync {
  const file = twinDbPath(home);
  if (!fs.existsSync(file)) throw new Error(`No twin in ${home}. Make one in the window (sosia app), or bring one in: sosia import gigradar --db <gigs.db> --owner "<name>"`);
  if (process.platform === "win32") privateFolder(home);
  return busyAsBusyError(home, () => openTwinFile(home, file));
}

function openTwinFile(home: string, file: string): DatabaseSync {
  let db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
  try {
    assertTwin(db, file, { olderIsFine: true });
    if (Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version) < TWIN_FORMAT) {
      // Written by an older Sosia: upgraded on a copy first (story ap-10). If that fails, the old file is untouched.
      db.close();
      upgradeTwin(home);
      db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
      assertTwin(db, file);
    }
  } catch (error) {
    if (db.isOpen) db.close();
    throw error;
  }
  return db;
}

export function setMeta(db: DatabaseSync, key: string, value: string): void {
  db.prepare("INSERT INTO twin_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, value);
}

export function getMeta(db: DatabaseSync, key: string): string | null {
  return (db.prepare("SELECT value FROM twin_meta WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
}
