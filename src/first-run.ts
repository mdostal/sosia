// First run without GigRadar (story ap-02): the owner gives the name their
// documents and transcripts use, and gets one empty twin that owns its
// records. Nothing else is asked first: no account, no address, no model.
// The made-up twin can be looked at first; it lives in its own folder and
// never in the owner's.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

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
 */
export function clearHalfMade(home: string): string[] {
  if (!fs.existsSync(home)) return [];
  const removed: string[] = [];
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

/** True when the folder holds the made-up twin and nothing that is not its own. */
export function holdsDemo(home: string): boolean {
  const file = twinDbPath(home);
  if (!fs.existsSync(file)) return false;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const row = db.prepare("SELECT value FROM twin_meta WHERE key = 'demo'").get() as { value: string } | undefined;
    return row?.value === "made-up";
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

/**
 * The made-up twin, ready to look at in its own folder. It is built in a
 * folder beside that one and moved into place whole, so a demo stopped half
 * way leaves nothing to clear but that folder, which the next look removes.
 * A folder there that holds something else is never touched.
 */
export function readyDemo(demo: string): string {
  const where = path.resolve(demo);
  clearDemoLeftovers(where);
  if (holdsDemo(where)) return where;
  if (fs.existsSync(where) && fs.readdirSync(where).length) throw new FirstRunError("The made-up twin's folder holds something else. Nothing was changed.");
  fs.mkdirSync(path.dirname(where), { recursive: true, mode: 0o700 });
  const making = `${where}.making-${process.pid}-${randomBytes(4).toString("hex")}`;
  try {
    makeDemo({ home: making, mode: "own" });
    fs.rmSync(where, { recursive: true, force: true }); // empty, or not there
    fs.renameSync(making, where);
  } finally {
    fs.rmSync(making, { recursive: true, force: true });
  }
  return where;
}

/** Folders a stopped demo left beside its own, of a process that is gone. */
function clearDemoLeftovers(where: string): void {
  const parent = path.dirname(where);
  if (!fs.existsSync(parent)) return;
  const prefix = `${path.basename(where)}.making-`;
  for (const name of fs.readdirSync(parent)) {
    if (!name.startsWith(prefix)) continue;
    const pid = Number(/^(\d+)-/.exec(name.slice(prefix.length))?.[1]);
    if (!Number.isInteger(pid) || alive(pid)) continue;
    fs.rmSync(path.join(parent, name), { recursive: true, force: true });
  }
}

/** Deletes the made-up twin's folder, only when it holds the made-up twin. */
export function dropDemo(demo: string): boolean {
  const where = path.resolve(demo);
  if (!holdsDemo(where)) return false;
  fs.rmSync(where, { recursive: true, force: true });
  return true;
}

export const openingSeen = (home: string): boolean => fs.existsSync(path.join(home, OPENING_SEEN));
export function markOpeningSeen(home: string, now = new Date()): void {
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(home, OPENING_SEEN), `${now.toISOString()}\n`, { mode: 0o600 });
}
