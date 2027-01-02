// A write that was cut off (the power went, the process was killed) leaves SQLite's journal beside the file. SQLite puts the file
// back as it was before that write, but only when it is opened by someone who may write. Most of Sosia opens read-only and would
// get "attempt to write a readonly database" each time, for good. So whoever comes first puts the files back here.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const JOURNAL = "-journal";
/** Files being made. Whoever finds one that was left throws it away, journal and all. */
const HALF_MADE = /\.(new|tmp|part|making|upgrading|restoring|stale|back)(-|$)/;

/** Puts one file back when a write in it was cut off. Never throws: what cannot be put back is told by whoever opens the file. */
export function undoStoppedWrite(file: string): void {
  try {
    const journal = fs.lstatSync(`${file}${JOURNAL}`, { throwIfNoEntry: false });
    if (!journal?.isFile() || journal.size === 0 || !fs.existsSync(file)) return;
    // While another program writes, the journal is its own, and SQLite leaves it alone. The short wait is for one that puts the same file back.
    const db = new DatabaseSync(file, { timeout: 250 });
    try { db.prepare("SELECT count(*) FROM sqlite_schema").get(); } finally { db.close(); }
  } catch { /* as above */ }
}

/** The same for every database of a twin's folder, its snapshots and its backups. Follows no link. */
export function undoStoppedWrites(home: string): void {
  for (const folder of [home, path.join(home, "backups"), path.join(home, "backups", "automatic")]) {
    try {
      if (folder !== home && !fs.lstatSync(folder).isDirectory()) return;
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const name = entry.name.slice(0, -JOURNAL.length);
        if (entry.isFile() && entry.name.endsWith(JOURNAL) && !HALF_MADE.test(name)) undoStoppedWrite(path.join(folder, name));
      }
    } catch { return; }
  }
}

/** The stores that are read beside the twin. */
const STORES = ["twin.db", "choices.db", "chats.db", "writing.db"];
/** For each time the twin is opened: four looks at the folder, and nothing more when no write was cut off. */
export function undoStoppedStores(home: string): void {
  for (const name of STORES) undoStoppedWrite(path.join(home, name));
}
