// Where a twin lives and how its database is opened. A twin's database
// carries its own SQLite application id. Anything else (a job database, a
// stranger's file) is refused before a single table is created in it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { ensureCareerGraphSchema } from "./graph/index.ts";

/** "SOSA" in ASCII. */
export const TWIN_APPLICATION_ID = 0x534f5341;
/** 2: held_evidence and owner_yes (so-18). */
export const TWIN_FORMAT = 2;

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

const pragma = (db: DatabaseSync, name: string): number => Number(Object.values(db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown>)[0]);

export function assertTwin(db: DatabaseSync, file: string, opts: { olderIsFine?: boolean } = {}): void {
  if (pragma(db, "application_id") !== TWIN_APPLICATION_ID) throw new Error(`${file} is not a twin; nothing was changed`);
  const format = pragma(db, "user_version");
  if (format > TWIN_FORMAT) throw new Error(`${file} was written by a newer Sosia (format ${format}, this one knows ${TWIN_FORMAT})`);
  // An older mirror does not know which evidence is held, so it is not read: importing again rebuilds it.
  if (format < TWIN_FORMAT && !opts.olderIsFine) throw new Error(`${file} was written by an older Sosia (format ${format}); run the import again`);
}

/** Creates the tables of an empty twin. The file must not exist yet. */
export function createTwin(file: string, mode: TwinMode): DatabaseSync {
  if (fs.existsSync(file)) throw new Error(`${file} already exists`);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.closeSync(fs.openSync(file, "wx", 0o600));
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA application_id = ${TWIN_APPLICATION_ID}; PRAGMA user_version = ${TWIN_FORMAT}; PRAGMA foreign_keys = ON;`);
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
  setMeta(db, "mode", mode);
  return db;
}

export function openTwin(home: string): DatabaseSync {
  const file = twinDbPath(home);
  if (!fs.existsSync(file)) throw new Error(`No twin in ${home}. Make one with: sosia import gigradar --db <gigs.db> --owner "<name>"`);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assertTwin(db, file);
  } catch (error) {
    db.close();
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
