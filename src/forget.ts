// Forget by link (story so-16). One link names a source: a document, a
// recording or a piece of writing. Forgetting it takes it out of the record,
// the index, the kept files, the chats that were sent it and the training
// set, in this folder's older snapshots and backups too, and keeps a print of
// it (a hash, never a word) so it does not come back.
//
// A mirror is not Sosia's to write, but what it shows is: the piece is taken
// out here and left where it came from. The next import leaves it out.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { writeLessons } from "./auto-accept.ts";
import { cleanupBackupLeftovers } from "./backup-leftovers.ts";
import { BACKUP_APPLICATION_ID, BACKUPS_DIR, unfinishedRestores } from "./backup.ts";
import { clearDistinctSourcesCache } from "./distinct-sources.ts";
import { dropSkillMarks } from "./neighbours.ts";
import { addForgotten, choicesPath, dropChoicesFor, forgottenIn, ForgottenError, openChoices } from "./choices.ts";
import { apply, fileHash, goneLinks, isGone, hasTable, keepForgottenOut, losesYes, plan, pragma, sha256, startsWith, type Plan } from "./forget-twin.ts";
import { assertTwin, BUSY_WAIT_MS, busyAsBusyError, isBusy, getMeta, LESSONS_FILE, openTwin, TWIN_APPLICATION_ID, twinDbPath, UNFINISHED_FORGET_FILE } from "./home.ts";
import { assertSoundIdle, cancelSoundPrints, cleanSoundScratch, dropProgress, soundStatus } from "./material/sound-worker.ts";
import { notifyReadingForgot } from "./material/reading-cache.ts";
import { keepNames, marksThatStay, namesThatGo, namesToKeep, type KeptName } from "./kept-names.ts";
import { letGoOfMarks } from "./hardly-shown.ts";
import { forgetTyped, type SaidToo, settleMarks, saidToo } from "./kept-prints.ts";
import { marksThatWait } from "./own-marks.ts";
import { metadataOf } from "./index-recordings.ts";
import { INTERVIEW } from "./interview/kept.ts";
import { BusyError, takeLock, withLock } from "./lock.ts";
import { documentHeld } from "./paper-held.ts";
import { recordingHoldOf } from "./recording-hold.ts";
import { factHidden, statesFor } from "./state.ts";
import { undoStoppedWrites } from "./stopped-writes.ts";
import { copiesHolding, type CopyState, shrinkCopy } from "./public-copy.ts";
import { recordingPrint } from "./recordings.ts";
import { dropCutOffSwitch, KEPT_TWIN } from "./switch-leftovers.ts";
import { SOSIA_CHAT, SOSIA_INTERVIEW, WRITING_APPLICATION_ID, writingPrint } from "./writing.ts";

export { ForgottenError, forgottenIn, keepForgottenOut, recordingPrint };

export type SourceKind = "document" | "recording" | "writing" | "draft";
const LINK = /^sosia:(document|recording|writing)\/(\d+)$/;
const DRAFT_LINK = /^sosia:draft\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** A link that does not name a source, or a source that is not here. */
export class ForgetError extends Error {
  readonly code: "not_a_source" | "not_found";
  constructor(code: "not_a_source" | "not_found", message: string) {
    super(message);
    this.code = code;
  }
}

const COPIES = (files: readonly string[]): string => `${files.length === 1 ? "The copy" : "The copies"} ${files.join(", ")} in your twin's folder ${files.length === 1 ? "is damaged and cannot be read. It" : "are damaged and cannot be read. They"} may still hold words of what you forget.`;
/** Copies in the folder that cannot be read, found before anything was taken out. Its message may be shown as it is. */
export class DamagedCopyError extends Error {
  readonly files: string[];
  constructor(files: string[]) {
    super(`${COPIES(files)} Nothing was forgotten yet. Delete ${files.length === 1 ? "that file" : "those files"} or move ${files.length === 1 ? "it" : "them"} out of the folder and forget again, or forget it everywhere else.`);
    this.files = files;
  }
}

/** Progress reported while scrubbing backups during forget(). */
export interface ForgetProgress {
  step: "backup";
  done: number;
  total: number;
  file: string;
}

/** What forgetting takes away, said before it does. */
export interface WhatGoes {
  link: string;
  kind: SourceKind;
  name: string;
  /** Where the piece still is when this twin is a mirror: forgetting hides it here and leaves it there. */
  stillIn: "GigRadar" | null;
  evidence: number;
  facts: { gone: string[]; weaker: string[] };
  suggestions: number;
  files: number;
  chats: number;
  writing: number;
  /** Older snapshots and backups in the folder that hold it. */
  snapshots: number;
  backups: number;
  /** What is out of reach and stays as it is. */
  outOfReach: string;
  /** Public copies outside the folder that hold it: they must be replaced. Said before the yes and after. The copy in the folder is made again without it. */
  publicCopies?: CopyState[];
  /** Copies in the folder that are damaged and were left as they are, because the owner said so or the damage showed only on the way. They may hold words of it. */
  copiesLeft?: string[];
  /** What the owner kept private and goes or is gone: these marks stay, by kind and name only, so it is private if it comes back. Said before the yes and after. */
  marksStay?: string;
}

const marksSay = (n: number): string => (n === 1 ? "1 private mark of yours stays, so that thing is private if it comes back." : `${n} private marks of yours stay, so those things are private if they come back.`);

const OUT_OF_REACH =
  "Backups written outside this folder, copies a restore set aside beside it, and exported training datasets are not changed. A model already trained on it keeps what it learned until it is trained again.";


function parse(link: string): { kind: "document" | "recording" | "writing"; id: number } | { kind: "draft"; id: string } {
  const draft = DRAFT_LINK.exec(link.trim());
  if (draft) return { kind: "draft", id: draft[1]!.toLowerCase() };
  const match = LINK.exec(link.trim());
  if (!match) throw new ForgetError("not_a_source", "Forget takes a document, a recording or a piece of writing: sosia:document/<n>, sosia:recording/<n> or sosia:writing/<n>; a draft pair uses sosia:draft/<uuid>");
  return { kind: match[1] as "document" | "recording" | "writing", id: Number(match[2]) };
}

// ---------------------------------------------------------------- the twin

interface Source {
  /** Prints kept in choices.db, so the source stays out. */
  prints: string[];
  name: string;
  /** An interview's own id: its answers are in the training set under it. */
  interview?: string;
}

/** What a held recording or paper is called, here and in the sentence the window makes of it. */
const HELD_NAME = "a held recording", HELD_PAPER = "a held paper";

/** The source as the live twin has it, and the prints it is known by. */
function sourceIn(db: DatabaseSync, kind: "document" | "recording", id: number): Source {
  if (kind === "document") {
    const row = hasTable(db, "documents") ? (db.prepare("SELECT name, hash, file, text FROM documents WHERE id = ?").get(id) as { name: string; hash: string; file: string | null; text: string } | undefined) : undefined;
    if (!row) throw new ForgetError("not_found", `No document ${id}`);
    return { name: documentHeld(db, id) === null ? row.name : HELD_PAPER, prints: [row.hash, sha256(row.text), fileHash(row.file)].filter((p): p is string => Boolean(p)) };
  }
  const row = db.prepare("SELECT * FROM episodes WHERE id = ?").get(id) as { title: string; source: string; external_id: string; content_hash?: string | null; file_path?: string | null; metadata: string } | undefined;
  if (!row) throw new ForgetError("not_found", `No recording ${id}`);
  // The title of one that waits can itself be the private part, as in every list.
  return { name: recordingHoldOf(db, id) === null ? row.title : HELD_NAME, ...(row.source === INTERVIEW ? { interview: row.external_id } : {}), prints: [recordingPrint(row.source, row.external_id), row.content_hash ?? null, (metadataOf(row.metadata) as { audioHash?: string }).audioHash ?? null, fileHash(row.file_path)].filter((p): p is string => Boolean(p)) };
}

/** Reads the choices of this folder, when there are any. */
function withChoices<T>(home: string, work: (choices: DatabaseSync) => T): T | undefined {
  if (!fs.existsSync(choicesPath(home))) return undefined;
  const choices = openChoices(home);
  try { return work(choices); } finally { choices.close(); }
}

function clearFree(file: string): void {
  const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
  try { db.exec("VACUUM"); } finally { db.close(); }
}

/** Scrubs one twin-shaped file on disk. The links it took out, or null when it held nothing of the source. */
function scrubTwinFile(file: string, prints: ReadonlySet<string>, { preplanned, said }: { preplanned?: Plan | undefined; said?: SaidToo | undefined } = {}): { links: string[]; plan: Plan } | null {
  const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
  try {
    db.exec("PRAGMA secure_delete = ON");
    const p = preplanned ?? plan(db, prints);
    if (!p.links.length && !said) return null;
    db.exec("BEGIN IMMEDIATE");
    if (p.links.length) apply(db, p);
    const typed = said !== undefined && forgetTyped(db, said);
    db.exec("COMMIT");
    if (!p.links.length && !typed) return null;
    clearDistinctSourcesCache(db);
    db.exec("VACUUM");
    return { links: goneLinks(p), plan: p };
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}

// ------------------------------------------------------- chats and writing

/** The chats that were sent one of these links. */
function chatsSent(db: DatabaseSync, links: readonly string[]): string[] {
  if (!hasTable(db, "sent")) return [];
  const ids = new Set<string>();
  const sources = links.filter((link) => LINK.test(link));
  for (const row of db.prepare("SELECT DISTINCT chat_id, link FROM sent").all() as Array<{ chat_id: string; link: string }>) {
    if (links.includes(row.link) || sources.some((link) => startsWith(row.link, link))) ids.add(row.chat_id);
  }
  return [...ids];
}

/** `known`: chats that are known to have been sent it. */
function dropChats(file: string, links: readonly string[], known: readonly string[] = []): string[] {
  if (!fs.existsSync(file)) return [];
  const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
  try {
    const ids = [...new Set([...chatsSent(db, links), ...chatsIn(db, known)])];
    if (!ids.length) return [];
    db.exec("PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; BEGIN IMMEDIATE");
    for (const id of ids) for (const table of ["sent", "said"]) if (hasTable(db, table)) db.prepare(`DELETE FROM ${table} WHERE chat_id = ?`).run(id);
    for (const id of ids) db.prepare("DELETE FROM chats WHERE id = ?").run(id);
    db.exec("COMMIT");
    db.exec("VACUUM");
    return ids;
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}

const chatsIn = (db: DatabaseSync, ids: readonly string[]): string[] => { const has = ids.length && hasTable(db, "chats") ? db.prepare("SELECT 1 FROM chats WHERE id = ?") : null; return has ? ids.filter((id) => has.get(id)) : []; };

/** Shared halves connect pairs: erase and tombstone the entire connected set. */
function connectedPairPrints(db: DatabaseSync, prints: readonly string[]): string[] {
  const all = new Set(prints);
  if (!hasTable(db, "draft_pairs")) return [...all];
  const rows = db.prepare("SELECT fingerprint, draft_fingerprint FROM draft_pairs").all() as Array<{ fingerprint: string; draft_fingerprint: string }>;
  let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows) {
      if (!all.has(row.fingerprint) && !all.has(row.draft_fingerprint)) continue;
      for (const print of [row.fingerprint, row.draft_fingerprint]) if (!all.has(print)) { all.add(print); changed = true; }
    }
  }
  return [...all];
}

/** Takes pieces out of the training set: by print, or the turns of a deleted chat. Prints are kept, so they are never taken back. */
function dropWritingIn(file: string, prints: readonly string[], chatIds: readonly string[], interviews: readonly string[], remember: boolean, at: string): number {
  if (!fs.existsSync(file)) return 0;
  const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
  try {
    if (pragma(db, "application_id") !== WRITING_APPLICATION_ID || !hasTable(db, "pieces")) return 0;
    db.exec("PRAGMA secure_delete = ON; BEGIN IMMEDIATE");
    const connected = connectedPairPrints(db, prints);
    let dropped = 0;
    for (const print of connected) {
      if (hasTable(db, "draft_pairs")) dropped += Number(db.prepare("DELETE FROM draft_pairs WHERE fingerprint = ? OR draft_fingerprint = ?").run(print, print).changes);
      dropped += Number(db.prepare("DELETE FROM pieces WHERE fingerprint = ?").run(print).changes);
    }
    const threads = [...chatIds.map((id) => [SOSIA_CHAT, id] as const), ...interviews.map((id) => [SOSIA_INTERVIEW, id] as const)];
    for (const [source, id] of threads) dropped += Number(db.prepare("DELETE FROM pieces WHERE source = ? AND substr(external_id, 1, ?) = ?").run(source, id.length + 1, `${id}/`).changes);
    if (remember) {
      db.exec("CREATE TABLE IF NOT EXISTS forgotten (fingerprint TEXT PRIMARY KEY, forgotten_at TEXT NOT NULL)");
      for (const print of connected) db.prepare("INSERT OR IGNORE INTO forgotten (fingerprint, forgotten_at) VALUES (?, ?)").run(print, at);
    }
    db.exec("COMMIT");
    db.exec("VACUUM");
    return dropped;
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}

/** The print the training set knows a document by (writing.ts masks it the same way). */
const documentPrint = (text: string): string => writingPrint({ kind: "document", text });

// ------------------------------------------------------------- the folder

/** Every other twin-shaped file in the folder: the snapshots an upgrade, a restore or a switch leaves, and the twin kept on going back. */
function snapshotsIn(home: string): string[] {
  const live = path.resolve(twinDbPath(home));
  return fs
    .readdirSync(home, { withFileTypes: true })
    .filter((entry) => entry.isFile() && (entry.name.startsWith("twin.db.before-") || KEPT_TWIN.test(entry.name)) && !/-(journal|wal|shm)$/.test(entry.name))
    .map((entry) => path.join(home, entry.name))
    .filter((file) => path.resolve(file) !== live && mayHoldWords(file));
}

const SQLITE_HEADER = Buffer.from("SQLite format 3\0", "latin1");
/** Any copy that is not empty. One that lost its first page is no database any more and can still hold every word: it counts, and is named as damaged. */
const mayHoldWords = (file: string): boolean => fs.statSync(file).size > 0;

/** What a forget works on outside its backup. One that was killed leaves it, with the words in it. */
const SCRATCH = /^\.forget-\d+-[0-9a-f]{8}\.tmp/;
/** Only under the folder's lock: no other forget is at work then. */
function dropScratch(home: string): void {
  for (const entry of fs.readdirSync(home, { withFileTypes: true })) if (entry.isFile() && SCRATCH.test(entry.name)) fs.rmSync(path.join(home, entry.name), { force: true });
}

function backupsIn(home: string): string[] {
  const dir = path.join(home, BACKUPS_DIR);
  try {
    if (!fs.lstatSync(dir).isDirectory()) throw new Error("The backup folder must not be a link; nothing was forgotten.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const folders = [dir];
  const automatic = path.join(dir, "automatic");
  // This is a local backup too. Never follow a link to a disk outside the twin.
  try {
    if (!fs.lstatSync(automatic).isDirectory()) throw new Error("The backup folder must not be a link; nothing was forgotten.");
    folders.push(automatic);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return folders.flatMap(folder => fs.readdirSync(folder, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(".sosia") && !entry.name.startsWith("._")) // "._" is macOS's own note beside a file.
    .map(entry => path.join(folder, entry.name)))
    .filter(mayHoldWords);
}

const copiesIn = (home: string): string[] => [...snapshotsIn(home), ...backupsIn(home)];
const nameOf = (home: string, file: string): string => path.relative(home, file).split(path.sep).join("/");
/** SQLITE_CORRUPT and SQLITE_NOTADB. In use is not damaged. */
const isDamage = (error: unknown): boolean => [11, 26].includes(((error as { errcode?: number }).errcode ?? 0) & 0xff);

/**
 * Reads every copy forget will work in, from end to end, and names the ones that are damaged. One of those would stop it half
 * way: the twin clean, and the source still in a copy that was not reached.
 */
function damagedCopies(home: string): string[] {
  return copiesIn(home).filter((file) => {
    let db: DatabaseSync | null = null;
    try {
      // Not read-only: a forget that was killed can have left its journal beside the file, and only an opening that may write rolls it back.
      db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
      if (db.prepare("PRAGMA quick_check(1)").get()?.quick_check !== "ok") return true;
      if (pragma(db, "application_id") !== BACKUP_APPLICATION_ID) return false;
      // What a backup holds can be damaged while the backup itself is a sound database.
      for (const row of db.prepare("SELECT sha256, data FROM files WHERE kind = 'file' AND sha256 IS NOT NULL").iterate() as Iterable<{ sha256: string; data: Uint8Array }>) if (sha256(Buffer.from(row.data)) !== row.sha256) return true;
      return false;
    } catch (error) {
      if (!isDamage(error)) throw error;
      return true;
    } finally {
      db?.close();
    }
  }).map((file) => nameOf(home, file));
}

interface Work {
  prints: Set<string>;
  /** Kept files to delete, by their path in the folder (`files/<name>`). */
  files: string[];
  links: string[];
  /** Links of things that go and may come back from a paper that stays, or as the owner types them: the owner's marks on them wait for that. */
  wait?: ReadonlySet<string>;
  /** The links whose marks waited before anything went. */
  waited?: string[];
  /** The facts that stay and lost some of what said them. */
  weaker?: string[];
  /** What the forgotten papers said, for a snapshot or backup from before they came: the owner may have typed the same by then. */
  said?: SaidToo;
  chats: string[];
  /** Interviews whose answers leave the training set. */
  interviews: string[];
  writingPrints: string[];
  /** What the owner's marks would be kept by, read with the plan and not kept in the note. */
  kept?: KeptName[];
}

const TABLES: Record<string, string> = { document: "documents", recording: "episodes", fact: "career_nodes", evidence: "career_evidence", edge: "career_edges", suggestion: "suggestions" };
/** Without the links that name something in this twin, once it is scrubbed: the number of a paper that went can be given to another one, and a fact can be back by a paper that stays. */
function notIn(twin: DatabaseSync | null, links: readonly string[], of: RegExp = /./): string[] {
  const has = new Map<string, ReturnType<DatabaseSync["prepare"]> | null>();
  return !twin ? [...links] : links.filter((link) => {
    const [, kind, id] = /^sosia:([a-z]+)\/(\d+)$/.exec(link) ?? [], table = kind && of.test(link) ? TABLES[kind] : undefined;
    if (!table) return true;
    if (!has.has(table)) has.set(table, hasTable(twin, table) ? twin.prepare(`SELECT 1 FROM ${table} WHERE id = ?`) : null);
    return !has.get(table)?.get(Number(id));
  });
}
const PAPERS = /^sosia:(document|recording)\//;
/** The links whose marks go. */
const marksThatGo = (work: Work, twin: DatabaseSync | null): string[] => notIn(twin, work.links.filter((link) => !work.wait?.has(link)));

/** Applies the same work to every file inside one backup. True when the backup held any of it. */
function scrubBackup(home: string, file: string, work: Work, at: string): boolean {
  const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
  let changed = false, twin: string | undefined, kept: KeptName[] = [];
  const touched = new Set<number>();
  try {
    if (pragma(db, "application_id") !== BACKUP_APPLICATION_ID) return false;
    db.exec("PRAGMA secure_delete = ON");
    // The twin first: the choices are kept with prints of its words, and are settled by what is left of them.
    const rows = db.prepare("SELECT path, data FROM files WHERE kind = 'file' ORDER BY path <> 'twin.db'").all() as Array<{ path: string; data: Uint8Array }>;
    db.exec("BEGIN IMMEDIATE");
    for (const row of rows) {
      if (work.files.includes(row.path)) {
        db.prepare("DELETE FROM files WHERE path = ?").run(row.path);
        changed = true;
        continue;
      }
      const data = Buffer.from(row.data);
      if (data.length < 16 || !data.subarray(0, 16).equals(SQLITE_HEADER)) continue;
      const tmp = path.join(home, `.forget-${process.pid}-${randomBytes(4).toString("hex")}.tmp`);
      try {
        fs.writeFileSync(tmp, data, { mode: 0o600 });
        if (row.path === "twin.db") kept = namesInBackup(rows.find((one) => one.path === "choices.db")?.data, tmp, home);
        const scrubbed = scrubCopy(tmp, path.basename(row.path), work, at, twin, kept, touched);
        if (row.path === "twin.db") fs.copyFileSync(tmp, (twin = `${tmp}-twin`));
        if (!scrubbed) continue;
        const clean = fs.readFileSync(tmp);
        db.prepare("UPDATE files SET data = ?, size = ?, sha256 = ? WHERE path = ?").run(clean, clean.length, sha256(clean), row.path);
        changed = true;
      } finally {
        fs.rmSync(tmp, { force: true });
        fs.rmSync(`${tmp}-journal`, { force: true });
      }
    }
    db.exec("COMMIT");
    if (changed) db.exec("VACUUM");
    return changed;
  } finally {
    if (twin) fs.rmSync(twin, { force: true });
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}

/** What the owner's marks in a backup would be kept by, read before its twin is scrubbed. */
function namesInBackup(data: Uint8Array | undefined, twin: string, home: string): KeptName[] {
  if (!data) return [];
  const tmp = path.join(home, `.forget-${process.pid}-${randomBytes(4).toString("hex")}.tmp`);
  let choices: DatabaseSync | undefined, db: DatabaseSync | undefined;
  try {
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    return namesToKeep(db = new DatabaseSync(twin, { readOnly: true }), choices = new DatabaseSync(tmp, { readOnly: true }));
  } finally {
    db?.close();
    choices?.close();
    fs.rmSync(tmp, { force: true });
  }
}

/** One store copied out of a backup: scrubbed the way its live file is. `twin`: the twin of that backup, scrubbed already; `touched`: its facts that lost something. */
function scrubCopy(file: string, name: string, work: Work, at: string, twin?: string, kept: readonly KeptName[] = [], touched = new Set<number>()): boolean {
  const id = (() => {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return pragma(db, "application_id");
    } finally {
      db.close();
    }
  })();
  if (id === TWIN_APPLICATION_ID) {
    const scrubbed = scrubTwinFile(file, work.prints, { said: work.said });
    for (const node of scrubbed?.plan.weaker ?? []) touched.add(node.id);
    return scrubbed !== null;
  }
  if (id === WRITING_APPLICATION_ID) return dropWritingIn(file, work.writingPrints, work.chats, work.interviews, true, at) > 0;
  if (name === "chats.db") {
    const db = twin === undefined ? null : new DatabaseSync(twin, { readOnly: true });
    try { return dropChats(file, notIn(db, work.links, PAPERS), work.chats).length > 0; } finally { db?.close(); }
  }
  if (name === "choices.db") {
    const db = new DatabaseSync(file), beside = twin === undefined ? null : new DatabaseSync(twin, { readOnly: true });
    try {
      db.exec("PRAGMA secure_delete = ON");
      const there = beside?.prepare("SELECT 1 FROM career_nodes WHERE id = ?");
      const named = keepNames(db, namesThatGo(kept, touched, (id) => Boolean(there?.get(id))), at);
      const dropped = dropChoicesFor(db, marksThatGo(work, beside)) > 0;
      const settled = beside !== null && settleMarks(beside, db, new Set([...work.links, ...(work.weaker ?? [])]));
      const changed = named || dropped || settled;
      if (changed) db.exec("VACUUM");
      return changed;
    } finally {
      beside?.close();
      db.close();
    }
  }
  return false;
}

/** The piece of writing a link names, from the live training set. */
function pieceIn(home: string, id: number): { name: string; fingerprint: string } {
  const file = path.join(home, "writing.db");
  const db = fs.existsSync(file) ? new DatabaseSync(file, { readOnly: true }) : null;
  try {
    const row = db && hasTable(db, "pieces") ? (db.prepare("SELECT source, kind, title, fingerprint FROM pieces WHERE id = ?").get(id) as { source: string; kind: string; title: string | null; fingerprint: string } | undefined) : undefined;
    if (!row) throw new ForgetError("not_found", `No piece of writing ${id}`);
    return { name: row.title || `${row.kind} from ${row.source}`, fingerprint: row.fingerprint };
  } finally {
    db?.close();
  }
}

/** Both halves of a draft pair go together, including copies in older backups. */
function pairIn(home: string, id: string): { name: string; prints: string[] } {
  const file = path.join(home, "writing.db");
  const db = fs.existsSync(file) ? new DatabaseSync(file, { readOnly: true }) : null;
  try {
    const row = db && hasTable(db, "draft_pairs") ? db.prepare("SELECT neighbour, fingerprint, draft_fingerprint FROM draft_pairs WHERE id = ?").get(id) : undefined;
    if (!row) throw new ForgetError("not_found", `No draft pair ${id}`);
    return { name: `Draft pair from ${row.neighbour}`, prints: [String(row.fingerprint), String(row.draft_fingerprint)] };
  } finally { db?.close(); }
}

/** A writing link may name the approved half of a pair. Forget its draft too. */
function pairedPrints(home: string, fingerprint: string): string[] {
  const db = new DatabaseSync(path.join(home, "writing.db"), { readOnly: true });
  try {
    return connectedPairPrints(db, [fingerprint]);
  } finally { db.close(); }
}

/** How many answers of these interviews are in the training set. */
function interviewPieces(home: string, ids: readonly string[]): number {
  const file = path.join(home, "writing.db");
  if (!ids.length || !fs.existsSync(file)) return 0;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    if (!hasTable(db, "pieces")) return 0;
    return ids.reduce((n, id) => n + Number((db.prepare("SELECT count(*) AS n FROM pieces WHERE source = ? AND substr(external_id, 1, ?) = ?").get(SOSIA_INTERVIEW, id.length + 1, `${id}/`) as { n: number }).n), 0);
  } finally {
    db.close();
  }
}

/**
 * A forget that was stopped half way: some of the folder can still hold the source. What was to be done is kept in the folder, by
 * links and prints and without a word, until all of it is done and was looked at once more. Forgetting the same link again finishes
 * it, and so does forgetting anything else, for the whole of that source: the number of a paper that went can be given to another one.
 */
interface Surveyed { goes: WhatGoes; work: Work; kind: SourceKind; livePlan?: Plan }
interface Kept { goes: WhatGoes; work: Omit<Work, "prints" | "wait" | "said" | "kept"> & { prints: string[]; wait?: string[]; said?: Record<keyof SaidToo, string[]> }; kind: SourceKind }
/** The oldest first. */
function unfinished(home: string): Surveyed[] {
  let all: Kept[];
  try { all = JSON.parse(fs.readFileSync(path.join(home, UNFINISHED_FORGET_FILE), "utf8")) as Kept[]; } catch { return []; }
  return all.map(({ work: { prints, wait, said, ...work }, ...one }) => ({ ...one, work: { ...work, prints: new Set(prints), ...(wait ? { wait: new Set(wait) } : {}), ...(said ? { said: { names: new Set(said.names), words: new Set(said.words), things: new Set(said.things) } } : {}) } }));
}
function keepUnfinished(home: string, all: readonly Surveyed[]): void {
  const file = path.join(home, UNFINISHED_FORGET_FILE), tmp = `${file}.tmp`;
  if (!all.length) return fs.rmSync(file, { force: true });
  fs.writeFileSync(tmp, JSON.stringify(all.map(({ kind, goes, work: { prints, wait, said, kept: _, ...work } }): Kept => ({
    kind, goes: { ...goes, name: "The rest of a source you forgot", facts: { gone: [], weaker: [] } },
    work: { ...work, prints: [...prints], ...(wait ? { wait: [...wait] } : {}), ...(said ? { said: { names: [...said.names], words: [...said.words], things: [...said.things] } } : {}) },
  }))), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Reads what forgetting a link would take, and from where. Writes nothing. */
function survey(home: string, link: string): Surveyed {
  try {
    return surveyed(home, link);
  } catch (error) {
    const { kind, id } = parse(link), left = error instanceof ForgetError && error.code === "not_found" ? unfinished(home).findLast((one) => one.goes.link === `sosia:${kind}/${id}`) : undefined;
    if (!left) throw error;
    return left;
  }
}
function surveyed(home: string, link: string): Surveyed {
  const { kind, id } = parse(link);
  const canonical = `sosia:${kind}/${id}`;
  const base = { link: canonical, kind, evidence: 0, facts: { gone: [] as string[], weaker: [] as string[] }, suggestions: 0, files: 0, chats: 0, writing: 0, snapshots: 0, backups: 0, outOfReach: OUT_OF_REACH };
  if (kind === "draft") {
    const pair = pairIn(home, id);
    const work: Work = { prints: new Set(), files: [], links: [canonical], chats: [], interviews: [], writingPrints: pairedPrints(home, pair.prints[0]!) };
    return { kind, work, goes: { ...base, name: pair.name, stillIn: null, writing: 1, backups: backupsIn(home).length } };
  }
  if (kind === "writing") {
    const piece = pieceIn(home, id);
    const work: Work = { prints: new Set(), files: [], links: [canonical], chats: [], interviews: [], writingPrints: pairedPrints(home, piece.fingerprint) };
    return { kind, work, goes: { ...base, name: piece.name, stillIn: null, writing: 1, backups: backupsIn(home).length } };
  }
  const db = openTwin(home);
  try {
    const source = sourceIn(db, kind, id);
    const prints = new Set(source.prints);
    const p = plan(db, prints);
    const links = goneLinks(p);
    const files = [...p.documents.map((row) => row.file), ...p.episodes.map((row) => row.file)].filter((f): f is string => Boolean(f && fileHash(f) && fs.existsSync(path.join(home, "files", path.basename(f)))));
    const chatsFile = path.join(home, "chats.db");
    let chats: string[] = [];
    if (fs.existsSync(chatsFile)) {
      const c = new DatabaseSync(chatsFile, { readOnly: true });
      try {
        chats = chatsSent(c, links);
      } finally {
        c.close();
      }
    }
    const writingPrints = p.documents.map((row) => documentPrint(row.text)).filter(Boolean);
    const interviews = source.interview ? [source.interview] : [];
    const work: Work = { prints, files: files.map((f) => `files/${path.basename(f)}`), links, said: saidToo(db, p, (source) => isGone(p, source)), weaker: p.weaker.map((node) => `sosia:fact/${node.id}`), chats, interviews, writingPrints };
    work.kept = withChoices(home, (choices) => namesToKeep(db, choices, { touched: new Set([...p.nodesGone, ...p.weaker].map((node) => node.id)) })) ?? [];
    const marksStay = withChoices(home, (choices) => marksThatStay(db, choices, new Set(p.nodesGone.map((node) => node.id)), work.said!.things, work.kept)) ?? 0;
    const mirror = getMeta(db, "mode") === "mirror";
    const states = statesFor(db);
    // A fact that stays but loses the yes goes out of a public copy as well.
    const copies = copiesHolding(home, [...links, ...losesYes(db, p).map((node) => `sosia:fact/${node.id}`)]);
    return {
      kind,
      work,
      livePlan: p,
      goes: {
        ...base,
        name: source.name,
        stillIn: mirror ? "GigRadar" : null,
        evidence: p.evidence.size,
        facts: {
          gone: p.nodesGone.filter((n) => !factHidden(states, n.id)).map((n) => n.name),
          weaker: p.weaker.filter((n) => !factHidden(states, n.id)).map((n) => n.name),
        },
        suggestions: p.suggestions.length,
        files: files.length,
        chats: chats.length,
        writing: chats.length + writingPrints.length + interviewPieces(home, interviews),
        snapshots: snapshotsIn(home).length,
        backups: backupsIn(home).length,
        ...(copies.length ? { publicCopies: copies } : {}),
        ...(marksStay ? { marksStay: marksSay(marksStay) } : {}),
      },
    };
  } finally {
    db.close();
  }
}

const HALF_WAY = "The forget stopped half way. Forget the same source again, or any other, to finish it.";

const sameSource = (a: Surveyed, b: Surveyed): boolean => a.goes.link === b.goes.link && [...a.work.prints].join() === [...b.work.prints].join() && a.work.writingPrints.join() === b.work.writingPrints.join();
/** What there is to do for a source now: when its twin still has it, that is read anew. */
function again(home: string, one: Surveyed): Surveyed {
  const { livePlan: _, ...noted } = one;
  try {
    const now = surveyed(home, one.goes.link);
    if (!sameSource(now, one)) return noted;
    for (const key of ["links", "files", "chats", "interviews"] as const) now.work[key] = [...new Set([...one.work[key], ...now.work[key]])];
    return now;
  } catch (error) {
    if (error instanceof ForgetError) return noted;
    throw error;
  }
}

/** Takes one source out of everything that is in use in this folder. Done twice, it does no more than once. `note`: writes down what is left to do. */
function forgetHere(home: string, { work, kind, livePlan }: Surveyed, at: string, note: () => void): void {
  cleanSoundScratch(home);
  for (const name of fs.readdirSync(home)) {
    const match = /^\.speech-([a-f0-9]{64})\.json$/.exec(name);
    if (match && (work.prints.has(match[1]!) || work.prints.has(recordingPrint("transcript", match[1]!)))) dropProgress(home, match[1]);
    if (/^\.pending-sound-[a-f0-9]{64}$/.test(name)) {
      const file = path.join(home, name);
      let hash: string | undefined;
      try { hash = (JSON.parse(fs.readFileSync(file, "utf8")) as { hash?: string }).hash; }
      catch { fs.rmSync(file, { force: true }); continue; }
      if (hash && (work.prints.has(hash) || work.prints.has(recordingPrint("transcript", hash)))) {
        dropProgress(home, hash);
        fs.rmSync(file, { force: true });
      }
    }
  }
  const twinFile = twinDbPath(home);
  // The prints first: if anything below stops half way, the source still never comes back.
  if (kind !== "writing" && kind !== "draft") {
    const choices = openChoices(home);
    try {
      addForgotten(choices, kind, work.prints, at);
    } finally {
      choices.close();
    }
    /** The owner's marks on a thing that was undone wait for it. With its last paper they go, here and in every backup. */
    const waiting = (): Set<string> => {
      const db = new DatabaseSync(twinFile, { readOnly: true });
      try { return marksThatWait(db); } finally { db.close(); }
    };
    const check = new DatabaseSync(twinFile, { readOnly: true });
    try {
      assertTwin(check, twinFile);
      letGoOfMarks(home, check, work.links);
      // Before the facts go, and with them their names.
      const p = livePlan ?? plan(check, work.prints), touched = new Set([...p.nodesGone, ...p.weaker].map((node) => node.id)), there = check.prepare("SELECT 1 FROM career_nodes WHERE id = ?");
      withChoices(home, (choices) => keepNames(choices, namesThatGo(work.kept ?? namesToKeep(check, choices, { touched }), touched, (id) => Boolean(there.get(id))), at));
    } finally {
      check.close();
    }
    work.waited = [...new Set([...(work.waited ?? []), ...waiting()])];
    note();
    scrubTwinFile(twinFile, work.prints, { preplanned: livePlan });
    work.wait = waiting();
    work.links = [...new Set([...work.links, ...work.waited.filter((link) => !work.wait!.has(link))])];
    note();
    notifyReadingForgot(home);
    for (const file of work.files) fs.rmSync(path.join(home, file), { force: true });
  }
  const twin = new DatabaseSync(twinFile, { readOnly: true });
  try {
    const chats = dropChats(path.join(home, "chats.db"), notIn(twin, work.links), work.chats);
    work.chats = [...new Set([...work.chats, ...chats])];
    dropWritingIn(path.join(home, "writing.db"), work.writingPrints, work.chats, work.interviews, true, at);
    withChoices(home, (choices) => {
      choices.exec("PRAGMA secure_delete = ON");
      dropChoicesFor(choices, marksThatGo(work, twin));
      settleMarks(twin, choices);
    });
  } finally {
    twin.close();
  }
}

/** Whether anything in use in this folder still has some of a source. Reads only. */
function isLeft(home: string, work: Work): boolean {
  const open = <T>(name: string, look: (db: DatabaseSync) => T): T | undefined => {
    const file = path.join(home, name);
    if (!fs.existsSync(file)) return undefined;
    const db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
    try { return look(db); } finally { db.close(); }
  };
  if (work.files.some((file) => fs.existsSync(path.join(home, file)))) return true;
  const [links, marks] = open(path.basename(twinDbPath(home)), (db) => (work.prints.size && plan(db, work.prints).links.length ? [null, null] : [notIn(db, work.links), marksThatGo(work, db)]))!;
  if (!links) return true;
  if (open("chats.db", (db) => chatsSent(db, links).length + chatsIn(db, work.chats).length)) return true;
  if (open("writing.db", (db) => {
    if (!hasTable(db, "pieces")) return false;
    const piece = db.prepare("SELECT 1 FROM pieces WHERE fingerprint = ?"), turn = db.prepare("SELECT 1 FROM pieces WHERE source = ? AND substr(external_id, 1, ?) = ?");
    return work.writingPrints.some((print) => piece.get(print)) || [...work.chats.map((id) => [SOSIA_CHAT, id] as const), ...work.interviews.map((id) => [SOSIA_INTERVIEW, id] as const)].some(([source, id]) => turn.get(source, id.length + 1, `${id}/`));
  })) return true;
  return Boolean(withChoices(home, (choices) => {
    const mark = ["piece_sides", "crossings", "piece_seen", "client_names"].map((table) => choices.prepare(`SELECT 1 FROM ${table} WHERE link = ?`));
    return marks.some((link) => mark.some((one) => one.get(link)));
  }));
}

/** What forgetting this link takes away. Says it before anything is removed (the button asks with this). */
export function whatGoes(home: string, link: string): WhatGoes {
  return survey(home, link).goes;
}

/** The app joins its own recording work before calling synchronous forget(). */
export async function prepareSoundForget(home: string, link: string): Promise<void> {
  const target = parse(link);
  // Nothing is read here: forget() makes its own checks before an older twin is even upgraded.
  if (target.kind !== "recording" || !soundStatus(home).running) return;
  const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
  let prints: Set<string>;
  try { prints = new Set(sourceIn(db, target.kind, target.id).prints); }
  finally { db.close(); }
  await cancelSoundPrints(home, prints);
}

/**
 * Forgets one source everywhere in the folder and keeps it from coming back.
 * Returns what went. Works on a mirror: the piece is taken out here and stays
 * in the program that owns it.
 */
export function forget(home: string, link: string, opts: { now?: string; /** Damaged copies the owner leaves as they are, as DamagedCopyError names them. */ leave?: readonly string[]; onProgress?: (progress: ForgetProgress) => void } = {}): WhatGoes {
  parse(link);
  home = fs.realpathSync(home);
  // Refuse a redirected backup tree before even an upgrade can change the twin.
  backupsIn(home);
  const left = unfinishedRestores(home);
  if (left.length) throw new Error(`A restore was stopped before it finished; nothing was forgotten. ${left[0]!.say}`);
  // Do not upgrade or forget while an active backup still holds plaintext.
  withLock(home, "forget", () => { assertSoundIdle(home, "own"); cleanupBackupLeftovers(home, { requireIdle: true }); });
  // An older twin is upgraded first, under its own lock, so its snapshot is there to be cleaned too.
  openTwin(home).close();
  const at = opts.now ?? new Date().toISOString();
  const release = takeLock(home, "forget");
  try {
    return busyAsBusyError(home, () => {
      // Recheck under the mutation lock: a copy may have started after the upgrade.
      assertSoundIdle(home, "own");
      cleanupBackupLeftovers(home, { requireIdle: true });
      dropScratch(home);
      undoStoppedWrites(home);
      dropCutOffSwitch(home);
      const asked = survey(home, link);
      // Before anything is changed or noted: a recording that is being worked on is refused.
      assertSoundIdle(home, new Set(asked.work.prints));
      // Every copy is read first: a damaged one would stop this half way. The owner hears of it and may leave it.
      const damaged = damagedCopies(home), leave = new Set(opts.leave), skip = new Set(damaged);
      if (damaged.some((name) => !leave.has(name))) throw new DamagedCopyError(damaged);
      const stopped = unfinished(home), before = stopped.filter((one) => !sameSource(one, asked));
      // The lessons of automatic acceptance (rt-86) name lines by id. They go first and are written anew at the end.
      const lessons = fs.existsSync(path.join(home, LESSONS_FILE));
      const all = [...before, asked], ends = (): void => keepUnfinished(home, all);
      ends();
      try {
        if (lessons) fs.rmSync(path.join(home, LESSONS_FILE));
        for (let i = 0; i < all.length; i += 1) {
          // What an earlier one took can be part of this one.
          if (before.length) all[i] = again(home, all[i]!);
          forgetHere(home, all[i]!, at, ends);
        }
        dropSkillMarks(home);
        /** Works in the copies that can be read. Damage that shows only now stops nothing: that copy is named to the owner. */
        const inCopy = (file: string, work: () => void): void => {
          if (skip.has(nameOf(home, file))) return;
          try { work(); } catch (error) {
            if (!isDamage(error)) throw error;
            skip.add(nameOf(home, file));
          }
        };
        for (const file of snapshotsIn(home)) inCopy(file, () => { for (const one of all) scrubTwinFile(file, one.work.prints, { said: one.work.said }); });
        // The one that stopped can have taken its rows out and not cleared the free space, where an undone pass leaves words too.
        if (stopped.length) {
          clearFree(twinDbPath(home));
          for (const file of snapshotsIn(home)) inCopy(file, () => clearFree(file));
        }
        const done = new Set<string>();
        // One can be made while this runs.
        for (let left = backupsIn(home); left.length; left = backupsIn(home).filter((file) => !done.has(file))) for (const file of left) {
          inCopy(file, () => { for (const one of all) scrubBackup(home, file, one.work, at); });
          done.add(file);
          try {
            opts.onProgress?.({ step: "backup", done: done.size, total: Math.max(done.size, left.length), file: path.basename(file) });
          } catch {
            // Never abort scrubbing remaining backups or public copies if a progress listener throws.
          }
        }
        const copies = shrinkCopy(home, { now: at }), { goes } = all.at(-1)!;
        if (fs.existsSync(choicesPath(home))) {
          const choices = openChoices(home);
          try { choices.exec("PRAGMA secure_delete = ON; VACUUM"); } finally { choices.close(); }
        }
        if (copies.length) goes.publicCopies = copies;
        delete goes.copiesLeft;
        if (skip.size) goes.copiesLeft = [...skip];
        // Looked at once more: another program can have written to the chats or the writing meanwhile.
        for (const one of all) if (isLeft(home, one.work)) forgetHere(home, { ...one, livePlan: undefined }, at, ends);
        const left = all.filter((one) => isLeft(home, one.work));
        keepUnfinished(home, left);
        if (left.length) throw new BusyError(null, HALF_WAY);
        // The old file is gone already: when this cannot write, nothing stale is left, and the command makes it again.
        if (lessons) try { writeLessons(home); } catch { /* as above */ }
        return goes;
      } catch (error) {
        if (isBusy(error)) throw new BusyError(null, `Another program holds one of the twin's files. ${HALF_WAY}`);
        throw error;
      }
    });
  } finally {
    release();
  }
}
