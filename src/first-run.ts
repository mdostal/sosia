// First run without GigRadar (story ap-02): the owner gives the name their
// documents and transcripts use, and gets one empty twin that owns its
// records. Nothing else is asked first: no account, no address, no model.
// The made-up twin can be looked at first; it lives in its own folder and
// never in the owner's.
import { cleanSoundScratch } from "./material/sound-worker.ts";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { cleanupBackupLeftovers } from "./backup-leftovers.ts";
import { makeDemo } from "./demo.ts";
import { createTwin, OPENING_SEEN, setMeta, twinDbPath } from "./home.ts";

/** The longest name first run takes. */
export const MAX_NAME = 120;

export class FirstRunError extends Error {}

/** The name as the owner gave it, spaces tidied. Null when it is not a name. */
export function ownerName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!name || name.length > MAX_NAME) return null;
  // Letters of some script must be in it; control characters never.
  if (!/\p{L}/u.test(name) || /\p{Cc}/u.test(name)) return null;
  return name;
}

const MAKING = /^twin\.db\.making-(\d+)-[0-9a-f]+(-journal|-wal|-shm)?$/;

const alive = (pid: number): boolean => {
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it lives, and is somebody else's.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/**
 * Removes what a twin left when it was stopped while being made: the files
 * beside twin.db that createTwin builds in, of a process that is gone. A
 * twin that is being made right now, by this process or another, is left.
 * Backup scratch and part files from dead processes or older than a day go too.
 */
export function clearHalfMade(home: string): string[] {
  if (!fs.existsSync(home)) return [];
  const realHome = fs.realpathSync(home);
  const removed = [...cleanupBackupLeftovers(realHome).map(file => path.relative(realHome, file)), ...cleanSoundScratch(realHome)];
  for (const name of fs.readdirSync(home)) {
    const found = MAKING.exec(name);
    if (!found || alive(Number(found[1]))) continue;
    fs.rmSync(path.join(home, name), { force: true });
    removed.push(name);
  }
  return removed;
}

/**
 * Makes the owner's twin: empty, mode own, with the owner's name in it. The
 * twin and the name are written in one transaction, so a first run stopped
 * half way leaves either both or nothing. There is never a second twin.
 */
export function makeOwnTwin(home: string, rawName: unknown): { file: string; owner: string } {
  const owner = ownerName(rawName);
  if (!owner) throw new FirstRunError(`Give the name your documents and transcripts use, up to ${MAX_NAME} characters.`);
  const file = twinDbPath(home);
  if (fs.existsSync(file)) throw new FirstRunError("There is a twin here already. Sosia keeps one twin.");
  clearHalfMade(home);
  createTwin(file, "own", { midway: (db) => setMeta(db, "owner_names", JSON.stringify([owner])) }).close();
  return { file, owner };
}

/** Resolve links in the existing prefix even before first run creates the home. */
function canonical(home: string): string {
  const missing: string[] = [];
  let dir = path.resolve(home);
  while (!fs.lstatSync(dir, { throwIfNoEntry: false })) {
    missing.unshift(path.basename(dir));
    dir = path.dirname(dir);
  }
  return path.join(fs.realpathSync(dir), ...missing);
}

function containsFolder(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

function separate(demo: string, own: string): boolean {
  const ownerPath = canonical(own);
  const demoPath = canonical(demo);
  return !containsFolder(ownerPath, demoPath) && !containsFolder(demoPath, ownerPath);
}

/** True when the folder holds the made-up twin and nothing that is not its own. */
export function holdsDemo(home: string): boolean {
  const file = twinDbPath(home);

  let db: DatabaseSync | null = null;
  try {
    if (!fs.lstatSync(home).isDirectory()) return false;
    const entries = fs.readdirSync(home);
    if (entries.length !== 1 || entries[0] !== path.basename(file)) return false;
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1) return false;
    db = new DatabaseSync(file, { readOnly: true });
    const row = db.prepare("SELECT value FROM twin_meta WHERE key = 'demo'").get() as { value: string } | undefined;
    return row?.value === "made-up";
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

/** Publish the complete demo by rename. A nonempty destination blocks the rename. */
export function readyDemo(demo: string, own?: string): string {
  const where = path.resolve(demo);
  if (own && !separate(where, own)) throw new FirstRunError("The made-up twin needs a folder of its own.");
  if (holdsDemo(where)) return where;
  const existing = fs.lstatSync(where, { throwIfNoEntry: false });
  if (existing && (!existing.isDirectory() || fs.readdirSync(where).length)) {
    throw new FirstRunError("The made-up twin's folder holds something else. Nothing was changed.");
  }
  fs.mkdirSync(path.dirname(where), { recursive: true, mode: 0o700 });
  clearDemoLeftovers(where, own);
  const making = fs.mkdtempSync(where + ".making-" + process.pid + "-");
  try {
    makeDemo({ home: making, mode: "own" });
    fs.renameSync(making, where);
  } catch (error) {
    dropDemo(making, own);
    throw error;
  }
  return where;
}

/** A staging name alone never authorizes deletion. */
function clearDemoLeftovers(where: string, own?: string): void {
  const parent = path.dirname(where);
  const prefix = path.basename(where) + ".making-";
  for (const name of fs.readdirSync(parent)) {
    if (!name.startsWith(prefix)) continue;
    const match = /^(\d+)-(?:[a-zA-Z0-9]{6}|[a-f0-9]{8})$/.exec(name.slice(prefix.length));
    if (match && !alive(Number(match[1]))) dropDemo(path.join(parent, name), own);
  }
}

/** Never recurse. A new entry arriving during cleanup keeps the directory alive. */
export function dropDemo(demo: string, own?: string): boolean {
  const where = path.resolve(demo);
  try {
    if ((own && !separate(where, own)) || !holdsDemo(where)) return false;
    fs.unlinkSync(twinDbPath(where));
    fs.rmdirSync(where);
    return true;
  } catch {
    return false;
  }
}

export const openingSeen = (home: string): boolean => fs.existsSync(path.join(home, OPENING_SEEN));
export function markOpeningSeen(home: string, now = new Date()): void {
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(home, OPENING_SEEN), `${now.toISOString()}\n`, { mode: 0o600 });
}
