// Backing up and moving a twin (story ap-10). An own twin is the only copy of
// its records, so one file has to carry all of it to another computer.
//
// A backup takes the whole folder but a short named list (LEFT_OUT), so a new
// kind of file can never be forgotten. It is one SQLite file of its own kind:
// a row per file with its bytes and their hash. Each database in the folder is
// copied with SQLite's own backup, page by page, so a twin in use is copied as
// it stood at one moment and every rowid stays the same.
//
// A backup is written beside its target and checked before it takes the
// target's name: a full disk or a crash leaves the last good one as it was.
// A restore unpacks into a folder of its own, checks every hash and the twin,
// and only then swaps it in; the twin that was there is kept aside, whole.
// The cards and every answer about how the owner sounds (voice.db, vt-01) go
// in like any database, and a restore checks it is a voice store this Sosia
// reads before anything is swapped.
import { privateFolder, renameLocked } from "./private-folder.ts";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { backup as copyDatabase, DatabaseSync } from "node:sqlite";

import { DEVICES_FILE, OLD_NODE_DIR } from "./app/devices.ts";
import { assertTwin, BUSY_WAIT_MS, busyAsBusyErrorAsync, isBusy, LESSONS_FILE, OPENING_SEEN, TWIN_FORMAT, twinDbPath, UNFINISHED_FORGET_FILE } from "./home.ts";
import { SEEN_FILE } from "./intake-constants.ts";
import { BusyError, LOCK_FILE, lockHolder, takeLock } from "./lock.ts";
import { KEYED, MODEL_FILE, readModel } from "./model/config.ts";
import { voiceFileProblem, voicePath } from "./voice/store.ts";
import { copyWithoutOwnerToken, makeNewOwnerToken, NeighbourError, neighboursPath } from "./neighbours.ts";

import { undoStoppedWrites } from "./stopped-writes.ts";
import { UPGRADE_HELD_FILE, upgradeHeld, UpgradeHeldError } from "./upgrade-held.ts";
import { twinFormat } from "./upgrade.ts";
import { cleanupBackupLeftovers, pinned, RESTORE_NOT_FINISHED, unlinked } from "./backup-leftovers.ts";
import { assertSoundIdle, cleanSoundScratch } from "./material/sound-worker.ts";
import { stopSpeechSetup } from "./material/speech-setup.ts";
import { READING_LOCK_FILE } from "./material/read-all.ts";
import { READING_FILE } from "./material/reading.ts";
import { PAGE_LIST_FILE } from "./material/page-list-store.ts";

export { RESTORE_NOT_FINISHED, unfinishedRestores } from "./backup-leftovers.ts";

export const BACKUP_APPLICATION_ID = 0x534f5342; // "SOSB"
export const BACKUP_FORMAT = 1;
export const BACKUPS_DIR = "backups";
/** What a backup file is called when it is downloaded or written without a name. */
export const BACKUP_SUFFIX = ".sosia";

/** The short named list: what a backup never holds, and why. Everything else in the folder goes in. */
export const LEFT_OUT: ReadonlyArray<{ what: string; why: string }> = [
  { what: "the model key", why: "a key, or its name in Portunus, belongs to this computer's owner and company account; model.json goes in without it, and the key is given again after a restore" },
  { what: "keys from other apps", why: "they belong to this install and stay on this computer" },
  { what: "the owner token", why: "it lets the owner's own chat read everything through sosia mcp; neighbours.db goes in without it, rebuilt so not even its bytes are left, and a restore makes a new one" },
  { what: "automatic-backup.json", why: "the backup folder, schedule and retention history belong to this computer; a restore keeps them here" },
  { what: UPGRADE_HELD_FILE, why: "it says the owner took an upgrade back on this computer; a twin that is restored is upgraded as any other" },
  { what: LOCK_FILE, why: "it says what runs on this computer right now" },
  { what: `${BACKUPS_DIR}/`, why: "a backup does not carry the backups before it" },
  { what: "meaning-sent.json", why: "what this computer's Mnemosyne instance was sent; the next sync rebuilds it" },
  { what: "speech.bin, tools/ and local transcription work", why: "the model, tools, sound lock and unfinished work belong to this computer" },
  { what: SEEN_FILE, why: "which files in this computer's folders were read already; on another computer the next sync reads them again and adds nothing twice" },
  { what: READING_FILE, why: "where reading all papers stopped on this computer; a restore starts fresh" },
  { what: PAGE_LIST_FILE, why: "the last list of pages from the owner's website; listing the site again rebuilds it" },
  { what: LESSONS_FILE, why: "what the owner said of lines taken in automatically, as ids; sosia auto lessons writes it again from the twin" },
  { what: "switch-tried.json", why: "that a switch was being tried on this computer; it is gone when the try has ended" },
  { what: UNFINISHED_FORGET_FILE, why: "what a forget that was stopped half way has left to do in this folder, as links and prints; forgetting the same source again finishes it" },
  { what: "opening-seen", why: "it says the opening film was played on this computer; a restore keeps the one already here" },
  { what: `${OLD_NODE_DIR}/`, why: "an earlier Sosia's own Tailscale identity belongs to this computer and never travels in a backup" },
  { what: DEVICES_FILE, why: "paired device keys and this computer's tailnet settings belong to this computer only and never travel in a backup" },
  { what: "files being written (*.new, *.tmp, *.part-*, *.making-*, *.upgrading-*, *.restoring-*, *.stale-*)", why: "half-made files that are rebuilt or dropped" },
  { what: "database side files (*-journal, *-wal, *-shm)", why: "each database is copied whole through SQLite, so they are already in it" },
  { what: "links to elsewhere", why: "a symbolic link points outside the folder, at something that is not the twin's" },
];

/** What a backup keeps that may look like a secret, and why. */
export const KEPT: ReadonlyArray<{ what: string; why: string }> = [
  { what: "neighbours.db", why: "the programs the owner let in stay, each with a print of its token (never the token), its switch and what it may read, so they keep working after a move" },
];

const NEIGHBOURS_FILE = path.basename(neighboursPath(""));

const TOP_LEFT_OUT = new Set(["automatic-backup.json", LOCK_FILE, BACKUPS_DIR, "meaning-sent.json", SEEN_FILE, READING_FILE, PAGE_LIST_FILE, LESSONS_FILE, UNFINISHED_FORGET_FILE, OPENING_SEEN, DEVICES_FILE, OLD_NODE_DIR, UPGRADE_HELD_FILE, "switch-tried.json"]);
const REBUILT = [/-(journal|wal|shm)$/, /\.(new|tmp)$/, /\.(part|making|upgrading|restoring|stale)-[^/]*$/];

/** Whether a path in the folder (with / between its parts) stays out of a backup. */
export function isLeftOut(rel: string): boolean {
  if (rel === "tools" || rel.startsWith("tools/") || rel.startsWith(".sound.lock") || rel.startsWith(READING_LOCK_FILE)) return true;
  if (/^(speech\.bin$|\.(pending-sound|speech|decode|forget)-)/.test(rel)) return true;
  if (TOP_LEFT_OUT.has(rel.split("/")[0]!)) return true;
  const base = rel.split("/").pop()!;
  return REBUILT.some((pattern) => pattern.test(base));
}

const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");
const SQLITE_HEADER = Buffer.from("SQLite format 3\0", "latin1");
const stamp = (now: Date): string => now.toISOString().replace(/\.\d+Z$/, "Z").replace(/[:]/g, "-");
const rand = (): string => `${process.pid}-${randomBytes(4).toString("hex")}`;
const pragma = (db: DatabaseSync, name: string): number => Number(Object.values(db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown>)[0]);

function isSqlite(file: string): boolean {
  const fd = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(SQLITE_HEADER.length);
    return fs.readSync(fd, head, 0, head.length, 0) === head.length && head.equals(SQLITE_HEADER);
  } finally {
    fs.closeSync(fd);
  }
}

async function copyDatabaseWaiting(source: DatabaseSync, target: string, home: string): Promise<void> {
  const started = Date.now();
  source.exec("BEGIN");
  try {
    source.prepare("SELECT name FROM sqlite_master LIMIT 1").get();
    for (;;) {
      try { await copyDatabase(source, target); return; }
      catch (error) {
        if (!isBusy(error) && !((error as {errcode?:number}).errcode === 0 && (error as Error).message === "not an error")) throw error;
        if (Date.now() - started >= BUSY_WAIT_MS) throw new BusyError(lockHolder(home));
        await new Promise(resolve => setTimeout(resolve, Math.min(50, BUSY_WAIT_MS - (Date.now() - started))));
      }
    }
  } finally { if (source.isTransaction) source.exec("ROLLBACK"); }
}

function integrityOk(file: string): boolean {
  const db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
  try {
    const rows = db.prepare("PRAGMA integrity_check").all() as Array<Record<string, unknown>>;
    return rows.length === 1 && Object.values(rows[0]!)[0] === "ok";
  } catch (error) {
    if (isBusy(error)) throw error;
    return false;
  } finally {
    db.close();
  }
}

export function fsyncFile(file: string): void {
  const fd = fs.openSync(file, "r+");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export function fsyncDir(dir: string): void {
  try {
    const fd = fs.openSync(dir, "r");
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (!["EINVAL", "ENOTSUP", "EOPNOTSUPP", "EISDIR"].includes(code ?? "") && !(process.platform === "win32" && ["EPERM", "EACCES"].includes(code ?? ""))) throw error;
  }
}

function destinationExists(file: string): boolean {
  try { fs.lstatSync(file); return true; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
}

/** Read without opening the neighbours writer or suppressing a busy refusal. */
function backupOwnerToken(home: string): string | null {
  const file = neighboursPath(home);
  if (!fs.existsSync(file)) return null;
  const db = new DatabaseSync(file, {readOnly: true, timeout: BUSY_WAIT_MS});
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'").get()) return null;
    return (db.prepare("SELECT value FROM settings WHERE key = 'owner_token'").get() as {value:string} | undefined)?.value ?? null;
  } finally { db.close(); }
}

/** The key this computer has for its model: the key itself, or its name in Portunus. */
function readKey(home: string): { provider: string; address: string | null; given: { key: string } | { keyFrom: string } } | null {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(home, MODEL_FILE), "utf8")) as Record<string, unknown>;
    const given = typeof raw.key === "string" && raw.key ? { key: raw.key } : typeof raw.keyFrom === "string" && raw.keyFrom ? { keyFrom: raw.keyFrom } : null;
    if (!given) return null;
    return { provider: String(raw.provider), address: typeof raw.address === "string" ? raw.address : null, given };
  } catch {
    return null;
  }
}

export interface BackupReport {
  file: string;
  /** How many files went in. */
  files: number;
  /** Paths in the folder that were not taken, with why: links, or a file that held the model key or the owner token. */
  skipped: Array<{ path: string; why: string }>;
  /** What went in that may look like a secret, and why (KEPT). */
  kept: typeof KEPT;
}

/**
 * Writes everything in the twin's folder but LEFT_OUT to one file. `to`
 * defaults to `<home>/backups/sosia-<time>.sosia`. Takes the folder's lock, so
 * an import, restore or upgrade never runs under it.
 */
type BackupInput = {
  home: string;
  to?: string;
  now?: Date;
  midway?: () => void;
  /** Internal: the caller holds the folder lock through a larger operation. */
  alreadyLocked?: boolean;
};

function assertNotUpgradeHeld(home: string): void {
  if (fs.existsSync(path.join(home, UPGRADE_HELD_FILE)) && fs.existsSync(twinDbPath(home)) && upgradeHeld(home, twinFormat(home))) {
    throw new UpgradeHeldError();
  }
}

export async function makeBackup(input: BackupInput): Promise<BackupReport> {
  if (input.alreadyLocked) {
    if (lockHolder(path.resolve(input.home))?.pid !== process.pid) throw new Error("The backup needs the folder lock");
    return busyAsBusyErrorAsync(input.home, () => makeBackupLocked(input));
  }
  assertNotUpgradeHeld(path.resolve(input.home));
  const release = takeLock(path.resolve(input.home), "backup", input.now);
  try {
    // What a killed backup left is readable: never leave it for a later start of the app.
    cleanupBackupLeftovers(input.home);
    undoStoppedWrites(input.home);
    const chosen = input.to ? path.dirname(path.resolve(input.to)) : null;
    if (chosen && fs.existsSync(chosen)) {
      const destination = fs.realpathSync(chosen);
      cleanupBackupLeftovers(input.home, { destination, checkDestination: pinned(destination, "The backup folder changed during cleanup") });
    }
    return await busyAsBusyErrorAsync(input.home, () => makeBackupLocked(input));
  } finally { release(); }
}

/** Internal writer; its caller owns the folder lock until all checks finish. */
async function makeBackupLocked(input: BackupInput, verify?: (report: BackupReport) => Promise<void>, checkParent?: () => void): Promise<BackupReport> {
  const home = path.resolve(input.home);
  const now = input.now ?? new Date();
  if (!fs.existsSync(twinDbPath(home))) throw new Error("There is no twin here to back up");
  assertNotUpgradeHeld(home);
  const target = path.resolve(input.to ?? path.join(home, BACKUPS_DIR, `sosia-${stamp(now)}${BACKUP_SUFFIX}`));
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  checkParent?.();
  // From here on the real folder: a link the owner chose cannot be turned elsewhere halfway.
  const folder = fs.realpathSync(path.dirname(target));
  const checkFolder = pinned(folder, "The backup folder changed while the backup was made; nothing was kept");
  // Names that cleanupBackupLeftovers knows. The working copies stay in the twin's own folder, never on another disk.
  const part = path.join(folder, `sosia-${now.toISOString().replaceAll(":", "-")}-${randomUUID()}.sosia.part-${process.pid}-${randomUUID()}`);
  const work = path.join(home, `.backup-check.part-${process.pid}-${randomUUID()}`);
  let db: DatabaseSync | null = null;
  try {
    privateFolder(work, true);
    fs.closeSync(fs.openSync(part, "wx", 0o600));
    db = new DatabaseSync(part, {timeout: BUSY_WAIT_MS});
    db.exec(`
      PRAGMA application_id = ${BACKUP_APPLICATION_ID};
      PRAGMA user_version = ${BACKUP_FORMAT};
      PRAGMA journal_mode = DELETE;
      CREATE TABLE backup_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE files (
        path TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('file', 'dir')), mode INTEGER NOT NULL,
        size INTEGER NOT NULL, sha256 TEXT, data BLOB
      );
      BEGIN;
    `);
    const meta = db.prepare("INSERT INTO backup_meta (key, value) VALUES (?, ?)");
    meta.run("made_at", now.toISOString());
    meta.run("twin_format", String(TWIN_FORMAT));
    const identityDb = new DatabaseSync(twinDbPath(home), { readOnly: true, timeout: BUSY_WAIT_MS });
    try {
      const identity = identityDb.prepare("SELECT value FROM twin_meta WHERE key = 'twin_id'").get() as {value:string} | undefined;
      if (identity) meta.run("twin_id", identity.value);
    } finally { identityDb.close(); }
    const insert = db.prepare("INSERT INTO files (path, kind, mode, size, sha256, data) VALUES (?, ?, ?, ?, ?, ?)");
    const has = readKey(home)?.given;
    const key = has && "key" in has ? has.key : null;
    const owner = backupOwnerToken(home);
    const skipped: BackupReport["skipped"] = [];
    let files = 0;

    const walk = async (dir: string, prefix: string): Promise<void> => {
      for (const name of fs.readdirSync(dir).sort()) {
        const rel = prefix ? `${prefix}/${name}` : name;
        const full = path.join(dir, name);
        // The backup being written, when it goes into the folder itself.
        if (full === target || full === part || full === work) continue;
        if (isLeftOut(rel)) continue;
        const stat = fs.lstatSync(full);
        if (stat.isSymbolicLink()) {
          skipped.push({ path: rel, why: "a link to elsewhere" });
          continue;
        }
        if (stat.isDirectory()) {
          insert.run(rel, "dir", stat.mode & 0o777, 0, null, null);
          await walk(full, rel);
          continue;
        }
        if (!stat.isFile()) {
          skipped.push({ path: rel, why: "not a file" });
          continue;
        }
        let data: Buffer;
        if (isSqlite(full)) {
          const copy = path.join(work, `${files}.db`);
          const source = new DatabaseSync(full, { readOnly: true, timeout: BUSY_WAIT_MS });
          try {
            await copyDatabaseWaiting(source, copy, home);
          } finally {
            source.close();
          }
          if (rel === NEIGHBOURS_FILE) {
            // The owner token stays on this computer: the copy is rebuilt without it.
            const clean = path.join(work, `${files}-clean.db`);
            try {
              copyWithoutOwnerToken(copy, clean);
              data = fs.readFileSync(clean);
            } catch {
              skipped.push({ path: rel, why: "it cannot be read, and may hold the owner token" });
              continue;
            } finally {
              fs.rmSync(copy, { force: true });
              fs.rmSync(clean, { force: true });
            }
          } else {
            data = fs.readFileSync(copy);
            fs.rmSync(copy, { force: true });
          }
        } else if (rel === MODEL_FILE) {
          try {
            const { key: _left, keyFrom: _name, ...rest } = JSON.parse(fs.readFileSync(full, "utf8")) as Record<string, unknown>;
            data = Buffer.from(`${JSON.stringify(rest, null, 2)}\n`);
          } catch {
            skipped.push({ path: rel, why: "it cannot be read, and may hold the model key" });
            continue;
          }
        } else data = fs.readFileSync(full);
        if (key && data.includes(key)) {
          skipped.push({ path: rel, why: "it holds the model key" });
          continue;
        }
        if (owner && data.includes(owner)) {
          skipped.push({ path: rel, why: "it holds the owner token" });
          continue;
        }
        insert.run(rel, "file", stat.mode & 0o777, data.length, sha256(data), data);
        files += 1;
      }
    };
    await walk(home, "");
    input.midway?.();
    db.exec("COMMIT");
    db.close();
    db = null;

    // Checked before it takes the name: SQLite says the file is whole, and every file's bytes match their hash.
    if (!integrityOk(part)) throw new Error("The backup did not read back whole; the last backup was kept");
    const check = new DatabaseSync(part, { readOnly: true, timeout: BUSY_WAIT_MS });
    try {
      for (const row of check.prepare("SELECT path, size, sha256, data FROM files WHERE kind = 'file'").iterate() as Iterable<{ path: string; size: number; sha256: string; data: Uint8Array }>) {
        if (row.data.length !== row.size || sha256(row.data) !== row.sha256) throw new Error("The backup did not read back whole; the last backup was kept");
      }
    } finally {
      check.close();
    }
    if (verify) {
      await verify({file: part, files, skipped, kept: KEPT});
      if (destinationExists(target)) throw new Error("The backup destination already exists; choose a new destination");
    }
    fsyncFile(part);
    checkFolder();
    // Verified callers recheck the chosen path too. Preserve its spelling when
    // it contains no redirect (apart from the fixed macOS system aliases).
    checkParent?.();
    let publishTo = path.join(folder, path.basename(target));
    if (checkParent) {
      try {
        unlinked(path.dirname(target));
        if (fs.realpathSync(path.dirname(target)) === folder) publishTo = target;
      } catch { /* A linked home still publishes in the pinned real folder. */ }
    }
    renameLocked(part, publishTo);
    fsyncDir(folder);
    return { file: target, files, skipped, kept: KEPT };
  } finally {
    if (db?.isTransaction) db.exec("ROLLBACK");
    db?.close();
    fs.rmSync(work, { recursive: true, force: true });
    let same = true;
    try { checkFolder(); } catch { same = false; }
    // In a folder that took its place, nothing is ours to remove.
    if (same) for (const suffix of ["", "-journal", "-wal", "-shm"]) fs.rmSync(`${part}${suffix}`, { force: true });
  }
}

const damaged = (): Error => new Error("This backup is damaged; nothing was changed");

/** A path from a backup as parts, or null when it could leave the folder or is not one a backup holds. */
function safeParts(rel: string): string[] | null {
  if (!rel || rel.includes("\\") || rel.includes("\0") || rel.startsWith("/")) return null;
  const parts = rel.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return null;
  if (process.platform === "win32" && parts.some((part) =>
    /[:. ]$|:|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part))) return null;
  if (isLeftOut(process.platform === "win32" ? rel.toLowerCase() : rel)) return null;
  return parts;
}

function openBackup(file: string): DatabaseSync {
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
  } catch (error) {
    if (isBusy(error)) throw error;
    throw new Error("This file is not a Sosia backup; nothing was changed");
  }
  try {
    if (pragma(db, "application_id") !== BACKUP_APPLICATION_ID) throw new Error("This file is not a Sosia backup; nothing was changed");
    const format = pragma(db, "user_version");
    if (format > BACKUP_FORMAT) throw new Error(`This backup was made by a newer Sosia (format ${format}); update Sosia first. Nothing was changed`);
  } catch (error) {
    db.close();
    if (isBusy(error)) throw error;
    if (error instanceof Error && /not a Sosia backup|newer Sosia/.test(error.message)) throw error;
    throw new Error("This file is not a Sosia backup; nothing was changed");
  }
  return db;
}

/** The paths a backup holds, folders included. */
export function readBackupList(file: string): string[] {
  const db = openBackup(file);
  try {
    return (db.prepare("SELECT path FROM files ORDER BY path").all() as Array<{ path: string }>).map((row) => row.path);
  } finally {
    db.close();
  }
}

export interface RestoreReport {
  /** How many files were restored. */
  files: number;
  /** The name of the folder beside the twin's that holds what was there before, or null when it was empty. */
  aside: string | null;
  /** The model needs its key typed again on this computer. */
  keyNeeded: boolean;
  /** A new owner token was made (names are on): the old one is refused from now on. */
  newOwnerToken: boolean;
}

/**
 * Puts a backup in the twin's folder. Over a twin, only with `replace`; what
 * was there goes to a folder beside it. Takes the folder's lock first, so an
 * import, upgrade or another restore never runs under it.
 */
export async function restoreBackup(input: {
  file: string;
  home: string;
  replace?: boolean;
  now?: Date;
  /** Called once the old twin is aside and before the backup comes in. For tests: a swap that fails. */
  midSwap?: () => void;
}): Promise<RestoreReport> {
  const home = path.resolve(input.home);
  const now = input.now ?? new Date();
  const release = takeLock(home, "restore", now);
  const parent = path.dirname(home);
  const base = path.basename(home);
  const staging = path.join(parent, `.${base}.restoring-${rand()}`);
  try {
    // A recording being read would end up in the restored twin, and its half-written words beside it.
    assertSoundIdle(home);
    const db = openBackup(path.resolve(input.file));
    if (fs.existsSync(twinDbPath(home)) && !input.replace) {
      db.close();
      throw new Error("This folder already holds a twin. Restore with replace to put the backup in its place; the twin there is kept aside, whole");
    }
    // Yield once, so whoever started this goes on while the backup is unpacked.
    await new Promise((resolve) => setImmediate(resolve));
    let files = 0;
    try {
      privateFolder(staging, true);
      for (const row of db.prepare("SELECT path, kind, mode, size, sha256, data FROM files ORDER BY path").iterate() as Iterable<{ path: string; kind: string; mode: number; size: number; sha256: string | null; data: Uint8Array | null }>) {
        const parts = safeParts(row.path);
        if (!parts) throw damaged();
        const target = path.join(staging, ...parts);
        // Owner-only, whatever the other computer had.
        const mode = Number(row.mode) & 0o700;
        if (row.kind === "dir") {
          fs.mkdirSync(target, { recursive: true, mode: mode | 0o700 });
          continue;
        }
        if (row.kind !== "file" || !row.data || row.data.length !== Number(row.size) || sha256(row.data) !== row.sha256) throw damaged();
        fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
        fs.writeFileSync(target, row.data, { mode: mode | 0o600, flag: "wx" });
        files += 1;
      }
    } finally {
      db.close();
    }

    // The twin in it must be one this Sosia can read (an older one is upgraded when it is opened), and every database whole.
    const staged = twinDbPath(staging);
    if (!fs.existsSync(staged)) throw new Error("This backup holds no twin; nothing was changed");
    for (const name of fs.readdirSync(staging)) {
      const full = path.join(staging, name);
      if (fs.statSync(full).isFile() && isSqlite(full) && !integrityOk(full)) throw damaged();
    }
    // The answers about how the owner sounds: a newer Sosia's cards are not read, nor taken over, by this one.
    const stagedVoice = voicePath(staging);
    if (fs.existsSync(stagedVoice)) {
      const problem = voiceFileProblem(stagedVoice);
      if (problem?.includes("newer")) throw new Error("The cards in this backup were kept by a newer Sosia; update Sosia first. Nothing was changed");
      if (problem) throw damaged();
    }
    const twin = new DatabaseSync(staged, { readOnly: true, timeout: BUSY_WAIT_MS });
    try {
      assertTwin(twin, "The twin in this backup", { olderIsFine: true });
    } finally {
      twin.close();
    }

    // The key stays on the computer it was typed on: kept when the restored model is the same one.
    let keyNeeded = false;
    const stagedModel = path.join(staging, MODEL_FILE);
    if (fs.existsSync(stagedModel)) {
      let model: Record<string, unknown> | null = null;
      try {
        model = JSON.parse(fs.readFileSync(stagedModel, "utf8")) as Record<string, unknown>;
      } catch {
        model = null;
      }
      if (model && typeof model === "object") {
        // Sosia puts no key and no key's name in a backup. A file that has one was made to send this
        // computer's key somewhere: what it says is never taken over, whoever restores it.
        const { key: _key, keyFrom: _keyFrom, ...rest } = model;
        const here = readKey(home);
        const same = here !== null && here.provider === rest.provider && here.address === (typeof rest.address === "string" ? rest.address : null);
        fs.writeFileSync(stagedModel, `${JSON.stringify({ ...rest, ...(same ? here.given : {}) }, null, 2)}\n`, { mode: 0o600 });
        fs.chmodSync(stagedModel, 0o600);
        keyNeeded = !same && (KEYED as readonly string[]).includes(String(rest.provider));
      }
      // A setting Sosia would not save itself is not taken over: the owner chooses a model again.
      try {
        readModel(staging);
      } catch {
        fs.rmSync(stagedModel, { force: true });
        keyNeeded = false;
      }
    }

    // A backup holds no owner token: a new one, when names are on. A neighbours file this Sosia cannot use is left as it is.
    let newOwnerToken = false;
    try {
      newOwnerToken = makeNewOwnerToken(staging);
    } catch (error) {
      if (!(error instanceof NeighbourError)) throw error;
    }

    // The swap: what was there goes aside, what was unpacked comes in. Undone as far as it got if a step fails.
    await stopSpeechSetup(home);
    assertSoundIdle(home);
    cleanSoundScratch(home);
    const there = fs.readdirSync(home).filter((name) => name !== LOCK_FILE && name !== BACKUPS_DIR && name !== OPENING_SEEN && name !== "automatic-backup.json" && name !== "speech.bin" && name !== "tools");
    let aside: string | null = null;
    const movedAside: string[] = [];
    const movedIn: string[] = [];
    try {
      if (there.length) {
        aside = `${base}.before-restore-${stamp(now)}`;
        if (fs.existsSync(path.join(parent, aside))) aside = `${aside}-${randomBytes(3).toString("hex")}`;
        privateFolder(path.join(parent, aside), true);
        // Taken away when the swap is done: if Sosia is stopped before, the next start finds it and tells the owner.
        fs.writeFileSync(path.join(parent, aside, RESTORE_NOT_FINISHED), notFinishedNote(home, path.join(parent, aside)), { mode: 0o600 });
        fsyncDir(path.join(parent, aside));
        fsyncDir(parent);
        for (const name of there) {
          renameLocked(path.join(home, name), path.join(parent, aside, name));
          movedAside.push(name);
        }
      }
      input.midSwap?.();
      for (const name of fs.readdirSync(staging)) {
        renameLocked(path.join(staging, name), path.join(home, name));
        movedIn.push(name);
      }
    } catch (error) {
      for (const name of movedIn) fs.rmSync(path.join(home, name), { recursive: true, force: true });
      for (const name of movedAside) renameLocked(path.join(parent, aside!, name), path.join(home, name));
      if (aside) {
        fs.rmSync(path.join(parent, aside, RESTORE_NOT_FINISHED), { force: true });
        if (!fs.readdirSync(path.join(parent, aside)).length) fs.rmdirSync(path.join(parent, aside));
      }
      throw error;
    }
    fsyncDir(home);
    if (aside) {
      fs.rmSync(path.join(parent, aside, RESTORE_NOT_FINISHED), { force: true });
      fsyncDir(path.join(parent, aside));
    }
    return { files, aside, keyNeeded, newOwnerToken };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
    release();
  }
}

const notFinishedNote = (home: string, aside: string): string =>
  `Sosia was putting a backup in ${home} and stopped before it was done.\n` +
  `This folder holds the twin that was there before, whole. Nothing in it was deleted.\n` +
  `To go back to it, move its files back into ${home}. To finish, restore the backup again.\n` +
  `Sosia takes this file away when a restore finishes; it never deletes this folder.\n`;

/** Logical database contents, independent of SQLite's backup page layout. */
function databasePrint(file: string): string {
  const db = new DatabaseSync(file, {readOnly: true, timeout: BUSY_WAIT_MS});
  const encode = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "bigint" ? `${item}n` : item instanceof Uint8Array ? Buffer.from(item).toString("base64") : item);
  try {
    db.exec("BEGIN");
    const schema = db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name").all();
    const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{name:string;sql:string}>;
    const contents = tables.map(({name, sql}) => {
      const selected = /WITHOUT\s+ROWID/i.test(sql) ? "*" : "rowid AS __backup_rowid, *";
      const statement = db.prepare(`SELECT ${selected} FROM "${name.replaceAll('"', '""')}"`);
      statement.setReadBigInts(true);
      const rows = statement.all().map(encode).sort();
      return {name, count: rows.length, hash: sha256(Buffer.from(encode(rows)))};
    });
    return encode({schema, contents});
  } finally { if (db.isTransaction) db.exec("ROLLBACK"); db.close(); }
}

/** Makes and verifies the switch's own backup while its caller holds the folder lock. */
export async function makeVerifiedBackupLocked(input: BackupInput): Promise<BackupReport> {
  return busyAsBusyErrorAsync(input.home, async () => {
    const home = path.resolve(input.home);
    const holder = lockHolder(home);
    if (holder?.pid !== process.pid || holder.what !== "switch") throw new Error("The switch must hold the twin folder lock before making its backup");
    // Refusals happen before even creating a backup directory or scratch file.
    const live = new DatabaseSync(twinDbPath(home), {readOnly: true, timeout: BUSY_WAIT_MS});
    let twinId: string | null;
    try { twinId = (live.prepare("SELECT value FROM twin_meta WHERE key = 'twin_id'").get() as {value:string} | undefined)?.value ?? null; }
    finally { live.close(); }
    if (!twinId) throw new Error("This twin has no backup identity; upgrade first");
    const target = path.resolve(input.to ?? path.join(home, BACKUPS_DIR, `sosia-${(input.now ?? new Date()).toISOString().replaceAll(":", "-")}-${randomUUID()}${BACKUP_SUFFIX}`));
    // The twin itself may lie below a link; its own folder is judged from where it really is.
    const realHome = fs.realpathSync(home);
    const within = (from: string, to = target) => {
      const relative = path.relative(from, to);
      return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative) ? relative : null;
    };
    const relative = within(home) ?? within(realHome);
    // A home reached through a user link and a target reached through /tmp
    // can spell the same physical folder differently. Compare real ancestry
    // before allowing a supposedly external destination, including new parents.
    let ancestor = path.dirname(target);
    const missing: string[] = [];
    while (!fs.existsSync(ancestor)) {
      missing.unshift(path.basename(ancestor));
      const parent = path.dirname(ancestor);
      if (parent === ancestor) break;
      ancestor = parent;
    }
    const physicalTarget = path.join(fs.realpathSync(ancestor), ...missing, path.basename(target));
    const contained = relative ?? within(realHome, physicalTarget);
    if (contained !== null && contained.split(path.sep)[0] !== BACKUPS_DIR) {
      throw new Error("The switch backup destination must be in backups or outside the twin folder");
    }
    const parent = path.dirname(relative === null ? target : path.join(realHome, relative));
    const checkParent = (allowMissing = false) => {
      try { unlinked(parent, allowMissing, relative === null ? undefined : realHome); }
      catch (error) { throw new Error("The backup folder is a link or lies below one; choose the real folder. Nothing was changed", { cause: error }); }
    };
    checkParent(true);
    if (destinationExists(target)) throw new Error("The backup destination already exists; choose a new destination");
    cleanupBackupLeftovers(home);
    if (fs.existsSync(parent)) cleanupBackupLeftovers(home, { destination: parent, checkDestination: pinned(parent, "The backup folder changed during cleanup") });
    return makeBackupLocked({...input, to: target}, report => verifySwitchArchive(input, report, twinId!), checkParent);
  });
}

async function verifySwitchArchive(input: BackupInput, report: BackupReport, twinId: string): Promise<void> {
  const home = path.resolve(input.home);
  checkSwitchBackup(report.file, twinId, input.now ?? new Date(), home);
  const work = path.join(home, `.backup-check.part-${process.pid}-${randomUUID()}`);
  privateFolder(work);
  const archive = openBackup(report.file);
  try {
    const archived = new Set<string>();
    for (const row of archive.prepare("SELECT path, kind, data FROM files ORDER BY path").all() as Array<{path:string;kind:string;data:Uint8Array}>) {
      if (row.kind !== "file") continue;
      archived.add(row.path);
      const current = path.join(home, ...safeParts(row.path)!);
      const restored = path.join(work, "restored", ...safeParts(row.path)!);
      fs.mkdirSync(path.dirname(restored), {recursive:true, mode:0o700});
      fs.writeFileSync(restored, row.data, {mode:0o600});
      if (isSqlite(restored)) {
        let compare = current;
        if (row.path === NEIGHBOURS_FILE) {
          const copy = path.join(work, "neighbours-live.db");
          const source = new DatabaseSync(current, {readOnly:true, timeout:BUSY_WAIT_MS});
          try { await copyDatabaseWaiting(source, copy, home); } finally { source.close(); }
          compare = path.join(work, "neighbours-clean.db");
          copyWithoutOwnerToken(copy, compare);
        }
        if (databasePrint(restored) !== databasePrint(compare)) throw new Error("The backup database counts or hashes differ from the live twin");
      } else {
        let data = fs.readFileSync(current);
        if (row.path === MODEL_FILE) {
          const {key: _key, keyFrom: _keyFrom, ...rest} = JSON.parse(data.toString()) as Record<string,unknown>;
          data = Buffer.from(`${JSON.stringify(rest, null, 2)}\n`);
        }
        if (sha256(data) !== sha256(row.data)) throw new Error("The backup file hash differs from the live twin");
      }
    }
    const skipped = new Set(report.skipped.map(row => row.path));
    const present = new Set<string>();
    const walk = (dir: string, prefix = ""): void => {
      for (const name of fs.readdirSync(dir)) {
        const rel = prefix ? `${prefix}/${name}` : name;
        if (isLeftOut(rel) || skipped.has(rel)) continue;
        const full = path.join(dir, name);
        const stat = fs.lstatSync(full);
        if (stat.isDirectory()) walk(full, rel);
        else if (stat.isFile()) present.add(rel);
      }
    };
    walk(home);
    if (present.size !== archived.size || [...present].some(file => !archived.has(file))) throw new Error("The backup file list differs from the live twin");
  } finally { archive.close(); fs.rmSync(work, {recursive:true, force:true}); }
}

/** A recent, whole archive belonging to this twin, checked without restoring it. */
export function checkSwitchBackup(file: string, twinId: string | null, now: Date, home = path.dirname(file)): void {
  if (!twinId) throw new Error("This twin has no backup identity; upgrade and make a fresh backup first");
  let db: DatabaseSync | null = null;
  let work: string | null = null;
  try {
    db = openBackup(file);
    if (!integrityOk(file)) throw new Error("damaged");
    const made = db.prepare("SELECT value FROM backup_meta WHERE key = 'made_at'").get() as {value:string} | undefined;
    const age = now.getTime() - Date.parse(made?.value ?? "");
    if (!Number.isFinite(age) || age < 0 || age >= 3600000) throw new Error("not less than one hour old, or in the future");
    const identity = db.prepare("SELECT value FROM backup_meta WHERE key = 'twin_id'").get() as {value:string} | undefined;
    if (identity?.value !== twinId) throw new Error("belongs to another twin, or its identity is unknown");
    work = path.join(home, `.backup-check.part-${process.pid}-${randomUUID()}`);
    privateFolder(work);
    let twin = false;
    for (const row of db.prepare("SELECT path, kind, size, sha256, data FROM files").all() as Array<{path:string;kind:string;size:number;sha256:string;data:Uint8Array}>) {
      if (!safeParts(row.path)) throw new Error("invalid archive path");
      if (row.kind === "dir") continue;
      if (row.kind !== "file" || row.data.length !== row.size || sha256(row.data) !== row.sha256) throw new Error("damaged contents");
      const checked = path.join(work, ...safeParts(row.path)!);
      fs.mkdirSync(path.dirname(checked), {recursive: true, mode: 0o700});
      fs.writeFileSync(checked, row.data, {mode: 0o600});
      if ((isSqlite(checked) || row.path.endsWith(".db")) && !integrityOk(checked)) throw new Error("damaged database");
      if (row.path === "twin.db") {
        const saved = new DatabaseSync(checked, {readOnly: true, timeout: BUSY_WAIT_MS});
        try {
          assertTwin(saved, "The backup twin", {olderIsFine: true});
          const id = saved.prepare("SELECT value FROM twin_meta WHERE key = 'twin_id'").get() as {value:string} | undefined;
          if (id?.value !== twinId) throw new Error("holds another twin");
        } finally { saved.close(); }
        twin = true;
      }
    }
    if (!twin) throw new Error("holds no twin");
  } catch (error) {
    if (isBusy(error)) throw new BusyError(lockHolder(home));
    throw new Error(`The backup cannot guard this switch: ${error instanceof Error ? error.message : String(error)}`);
  } finally { db?.close(); if (work) fs.rmSync(work, {recursive:true, force:true}); }
}
