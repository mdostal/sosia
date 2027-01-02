// What a switch that was cut off can leave in the twin's folder. Each of these files holds the owner's words, so the next
// switch removes them, and so does forget, which looks only into files it knows. Both hold the folder's lock then.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { BUSY_WAIT_MS, getMeta, openTwin } from "./home.ts";
import { lockHolder } from "./lock.ts";

/** The copy for the way back while it is written. Not "twin.db.before-…": forget opens every file of that name. */
export const COPYING = "twin.db.switch-copy.part-";
/** The copy for the way back once it is whole. */
export const KEPT_COPY = /^twin\.db\.before-switch-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ(?:-[0-9a-f]{8})?$/;
/** The twin as it was when the owner went back. */
export const KEPT_TWIN = /^twin\.db\.after-switch-[^.]+$/;
/** Files that are only ever half made: the import, the copy, and both files of going back. */
const HALF_MADE = [/^twin\.db\.new(?:-journal|-wal|-shm)?$/, /^twin\.db\.switch-copy\.part-\d+-[0-9a-f]{16}$/, /^twin\.db\.(?:back-|after-switch-[^.]+\.part-)\d+-[0-9a-f]{16}(?:-journal|-wal|-shm)?$/];

const isFile = (file: string): boolean => fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() === true;

/** True only when the file begins as a database and SQLite itself calls it damaged; in use or not readable is not damaged. */
function damaged(file: string): boolean {
  const head = Buffer.alloc(16);
  const fd = fs.openSync(file, "r");
  try {
    if (fs.readSync(fd, head, 0, 16, 0) !== 16 || head.toString("latin1") !== "SQLite format 3\0") return false;
  } finally {
    fs.closeSync(fd);
  }
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
    return db.prepare("PRAGMA quick_check(1)").get()?.quick_check !== "ok";
  } catch (error) {
    const { errcode } = error as { errcode?: number };
    // SQLITE_CORRUPT and SQLITE_NOTADB.
    return errcode !== undefined && [11, 26].includes(errcode & 0xff);
  } finally {
    db?.close();
  }
}

/** The copies of switches that succeeded, as the twins kept on going back name them. Null when one of those cannot say. */
function copiesInUse(home: string): Set<string> | null {
  const names = new Set<string>();
  for (const name of fs.readdirSync(home).filter((one) => KEPT_TWIN.test(one))) {
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(path.join(home, name), { readOnly: true, timeout: BUSY_WAIT_MS });
      const copy = getMeta(db, "switch_snapshot");
      if (!copy) return null;
      names.add(copy);
    } catch {
      return null;
    } finally {
      db?.close();
    }
  }
  return names;
}

/** Removes what was never finished. A torn copy goes only while the twin is still a copy of GigRadar, which has it all. */
export function dropCutOffSwitch(home: string): void {
  if (lockHolder(home)?.pid !== process.pid) throw new Error("Cleaning up after a switch needs the folder lock");
  for (const name of fs.readdirSync(home)) {
    const file = path.join(home, name);
    if (HALF_MADE.some((one) => one.test(name)) && isFile(file)) fs.rmSync(file, { force: true });
  }
  const copies = fs.readdirSync(home).filter((name) => KEPT_COPY.test(name) && isFile(path.join(home, name)));
  if (copies.length === 0) return;
  const db = openTwin(home);
  let mirror: boolean;
  try {
    mirror = getMeta(db, "mode") === "mirror";
  } finally {
    db.close();
  }
  const used = mirror ? copiesInUse(home) : null;
  if (!used) return;
  for (const name of copies) if (!used.has(name) && damaged(path.join(home, name))) fs.rmSync(path.join(home, name), { force: true });
}
