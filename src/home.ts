// Where a twin lives and how its database is opened. A twin's database
// carries its own SQLite application id. Anything else (a job database, a
// stranger's file) is refused before a single table is created in it.
import { privateFolder } from "./private-folder.ts";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { ensureCareerGraphSchema } from "./graph/schema.ts";
import { BusyError, lockHolder } from "./lock.ts";
import { undoStoppedStores } from "./stopped-writes.ts";
import { upgradeTwin } from "./upgrade.ts";

/** "SOSA" in ASCII. */
export const TWIN_APPLICATION_ID = 0x534f5341;
/** 2: held_evidence and owner_yes (so-18). 3: suggestions, documents and evidence_set_aside (so-06). 4: evidence that is a passed test (so-13). 5: interviews (so-24). 6: document reading notes (rt-15). 7: gathered certificate suggestion sources. 8: piece origin and backup identity (rt-11). 9: who accepted a suggestion, and the log of automatic acceptances (rt-27). 10: copies, holds on papers, undos and answers (rt-40b). 11: joining two names (rt-84). */
export const TWIN_FORMAT = 11;
export const ORIGIN_TABLE = `CREATE TABLE IF NOT EXISTS piece_origin (piece TEXT PRIMARY KEY, program TEXT NOT NULL, said_yes INTEGER NOT NULL CHECK (said_yes IN (0, 1)));`;

/**
 * The log of automatic acceptances (story rt-27), as format 9 adds it. It holds ids only: every
 * name is read from the record when it is shown, so a hold hides it and forgetting takes it away.
 */
export const AUTO_TABLES = `
  -- One automatic run. accepted_count: how many lines it took in, whatever became of them. pid: the process it
  -- runs in, so one that stopped half way can be told from one that still runs.
  CREATE TABLE IF NOT EXISTS auto_passes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT NOT NULL, finished_at TEXT,
    level TEXT NOT NULL CHECK (level IN ('careful', 'wide')), rule_version TEXT NOT NULL,
    accepted_count INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'stopped')), pid INTEGER NOT NULL
  );
  -- One line that was taken in. target: node:<id> or edge:<id>. made: the pass made that fact. added: ids of the
  -- evidence it added. open_dates: "from" or "to", where its sources disagree. undone: the owner took it back; its
  -- target may be gone by then, and an id is never given again.
  CREATE TABLE IF NOT EXISTS auto_accepts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, pass_id INTEGER NOT NULL REFERENCES auto_passes(id), line_kind TEXT NOT NULL,
    target TEXT NOT NULL, made INTEGER NOT NULL DEFAULT 0 CHECK (made IN (0, 1)), added TEXT NOT NULL DEFAULT '[]',
    open_dates TEXT NOT NULL DEFAULT '[]', sources_count INTEGER NOT NULL, accepted_at TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'undone'))
  );
  CREATE INDEX IF NOT EXISTS auto_accepts_target ON auto_accepts(target, state);
  CREATE INDEX IF NOT EXISTS auto_accepts_state ON auto_accepts(state, id);
  CREATE INDEX IF NOT EXISTS auto_accepts_pass ON auto_accepts(pass_id);
  -- The suggestions of a line. A suggestion's id can be given again, so a link goes with it.
  CREATE TABLE IF NOT EXISTS auto_accept_suggestions (
    accept_id INTEGER NOT NULL REFERENCES auto_accepts(id) ON DELETE CASCADE,
    suggestion_id INTEGER NOT NULL REFERENCES suggestions(id) ON DELETE CASCADE, PRIMARY KEY (accept_id, suggestion_id)
  );
  CREATE INDEX IF NOT EXISTS auto_accept_suggestions_of ON auto_accept_suggestions(suggestion_id);
  -- What the owner says of a line.
  CREATE TABLE IF NOT EXISTS auto_ratings (
    accept_id INTEGER PRIMARY KEY REFERENCES auto_accepts(id) ON DELETE CASCADE,
    rating TEXT NOT NULL CHECK (rating IN ('right', 'wrong', 'not_sure')),
    reason TEXT CHECK (reason IN ('wrong_date', 'wrong_employer', 'not_me', 'doubled', 'says_too_much', 'other')),
    rated_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
`;

/** What waits and is no tie. A query says exactly this, or SQLite does not use the index made for it. */
export const WAITING_NOT_TIED = "state = 'waiting' AND json_extract(what, '$.do') <> 'tie'";

/**
 * What the career stories need (rt-40b), as format 10 adds it. Frozen: a column more is another upgrade of the
 * owner's twin. No name and no word of a paper is kept here. A suggestion's and a document's id can be given
 * again, so what names one goes with it.
 */
export const CAREER_TABLES = `
  -- Evidence that was copied to another fact or link. original_id is the first original, never a copy. It may be
  -- gone, and then the copy waits.
  CREATE TABLE IF NOT EXISTS piece_copy (copy_id INTEGER PRIMARY KEY, original_id INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS piece_copy_original ON piece_copy(original_id);
  -- Whether a paper waits. No row: nobody looked at it yet. rule: the version of the check that said so.
  CREATE TABLE IF NOT EXISTS paper_holds (
    document_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE, state TEXT NOT NULL CHECK (state IN ('held', 'free')),
    "by" TEXT NOT NULL CHECK ("by" IN ('owner', 'words')), reason TEXT, rule TEXT, looked_at TEXT NOT NULL
  );
  -- What was taken back, so no pass takes it in again. print: what the line says, one-way. press: one press of
  -- the button, the set that "Take it in again" brings back. One suggestion can stand for several such lines: a tie
  -- without a start says the same as the one from 2009 and as the one from 2014.
  CREATE TABLE IF NOT EXISTS undone (
    suggestion_id INTEGER NOT NULL REFERENCES suggestions(id) ON DELETE CASCADE, print TEXT NOT NULL, press TEXT NOT NULL,
    "by" TEXT NOT NULL CHECK ("by" IN ('owner', 'auto')), undone_at TEXT NOT NULL, PRIMARY KEY (suggestion_id, print)
  );
  CREATE INDEX IF NOT EXISTS undone_print ON undone(print);
  CREATE INDEX IF NOT EXISTS undone_press ON undone(press);
  -- The owner's answer where sources disagree. question: a one-way print of it. about: node:<id>, edge:<id> or null.
  -- answer: what was chosen, s<id> or node:<id>, or a fixed word; own:<from>|<to> is the dates the owner typed. undo: JSON, what the answer changed, in ids.
  CREATE TABLE IF NOT EXISTS question_answers (
    question TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('dates', 'one_or_two', 'employer_spelling', 'source_no', 'version', 'which_stay')),
    about TEXT, answer TEXT, suggestion_ids TEXT NOT NULL DEFAULT '[]', undo TEXT,
    state TEXT NOT NULL CHECK (state IN ('answered', 'later')), answered_at TEXT NOT NULL
  );
  -- The waiting list without ties, page by page, and the yeses that rest on a fact or a link.
  CREATE INDEX IF NOT EXISTS suggestions_waiting_not_tied ON suggestions(id) WHERE ${WAITING_NOT_TIED};
  CREATE INDEX IF NOT EXISTS suggestions_yes_node ON suggestions(json_extract(undo, '$.nodeId')) WHERE state = 'yes';
  CREATE INDEX IF NOT EXISTS suggestions_yes_edge_from ON suggestions(json_extract(undo, '$.edge.fromId')) WHERE state = 'yes';
  CREATE INDEX IF NOT EXISTS suggestions_yes_edge_to ON suggestions(json_extract(undo, '$.edge.toId')) WHERE state = 'yes';
`;

/**
 * Two names that are one thing (story rt-84), as format 11 adds it. `moved` holds JSON with ids and
 * numbers only — never a name or a word of a paper — so undo walks it backwards and forgetting scrubs it.
 */
export const JOINS_TABLE = `
  CREATE TABLE IF NOT EXISTS joins (
    id INTEGER PRIMARY KEY,
    keep_id INTEGER NOT NULL,
    drop_id INTEGER NOT NULL,
    moved TEXT NOT NULL,
    joined_at TEXT NOT NULL,
    undone_at TEXT
  );
  CREATE INDEX IF NOT EXISTS joins_drop ON joins(drop_id) WHERE undone_at IS NULL;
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
  -- accepted_by: whose acceptance a yes is. An automatic one is never the owner's.
  CREATE TABLE IF NOT EXISTS suggestions (
    id INTEGER PRIMARY KEY, from_source TEXT NOT NULL, what TEXT NOT NULL, passage TEXT NOT NULL, place TEXT,
    fingerprint TEXT NOT NULL UNIQUE, state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'yes', 'no')),
    undo TEXT, made_at TEXT NOT NULL, decided_at TEXT, sources TEXT NOT NULL DEFAULT '[]',
    accepted_by TEXT CHECK (accepted_by IN ('owner', 'auto'))
  );
  -- A document the owner brought, kept word for word so a passage taken from it can be checked.
  CREATE TABLE IF NOT EXISTS documents (id INTEGER PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, file TEXT, text TEXT NOT NULL, added_at TEXT NOT NULL, read_note TEXT CHECK (read_note IS NULL OR read_note = 'pictures only'));
  -- Evidence the owner chose against when two sources disagreed. It still opens; it no longer counts.
  CREATE TABLE IF NOT EXISTS evidence_set_aside (evidence_id INTEGER PRIMARY KEY, suggestion_id INTEGER NOT NULL, at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS suggestions_yes ON suggestions(id) WHERE state = 'yes' AND undo IS NOT NULL;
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
/** What the owner said of lines taken in automatically, as ids (rt-86). `sosia auto lessons` writes it, and nothing else makes it. It is in no backup. */
export const LESSONS_FILE = "auto-lessons.jsonl";
/** What a forget that was stopped half way has left to do (forget.ts). */
export const UNFINISHED_FORGET_FILE = ".forget-unfinished.json";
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
      -- source: what it quotes, when that is known; it waits as long as that does.
      CREATE TABLE held_evidence (evidence_id INTEGER PRIMARY KEY, recording_id INTEGER, reason TEXT NOT NULL, source TEXT);
      -- When the owner said yes to a fact, and the level it had then. Evidence added later needs its own yes to count as proof.
      CREATE TABLE owner_yes (node_id INTEGER PRIMARY KEY REFERENCES career_nodes(id) ON DELETE CASCADE, said_at TEXT NOT NULL, fluency_tier TEXT);
      -- The index says where, the record says what: rebuilt from the tables above at any time.
      CREATE VIRTUAL TABLE find_index USING fts5 (text, link UNINDEXED, kind UNINDEXED, tokenize = 'porter unicode61 remove_diacritics 2');
    `);
    db.exec(SUGGESTION_TABLES);
    db.exec(INTERVIEW_TABLES);
    db.exec(ORIGIN_TABLE);
    db.exec(AUTO_TABLES);
    db.exec(CAREER_TABLES);
    db.exec(JOINS_TABLE);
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
  undoStoppedStores(home);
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
