// The way back after an upgrade (rt-43). An upgrade keeps the old file; this
// says what was written since, and with the owner's yes puts that file back,
// without what was forgotten in the meantime. Today's file is kept. A mark
// (upgrade-held.ts) then stops every upgrade the owner did not ask for.
// Never calls openTwin: that would upgrade at once.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";

import { fsyncDir, fsyncFile } from "./backup.ts";
import { forgottenIn } from "./choices.ts";
import { hasColumn, hasTable, keepForgottenOut, pragma } from "./forget-twin.ts";
import { assertTwin, BUSY_WAIT_MS, getMeta, isBusy, twinDbPath } from "./home.ts";
import { alive, takeLock } from "./lock.ts";
import { renameLocked } from "./private-folder.ts";
import { MirrorError } from "./record.ts";
import { UpgradeError } from "./upgrade.ts";
import { writeUpgradeHeld } from "./upgrade-held.ts";

/** The Sosia to install for a twin of each format: the last one that wrote it, or for 1 to 3, 6, 7 and 9, which no release wrote, the first that reads it. */
export const LAST_VERSION: Readonly<Record<number, string>> = { 1: "0.6.0", 2: "0.6.0", 3: "0.6.0", 4: "0.7.1", 5: "0.7.3", 6: "0.8.0", 7: "0.8.0", 8: "0.13.0", 9: "0.14.0", 10: "0.14.0" };

export interface BackReport {
  /** The format the twin has after going back. */
  to: number;
  snapshot: string;
  installVersion: string;
  /** What was written since the upgrade. ties and automatic are among the yeses; holds are papers the older Sosia does not know as held. */
  lost: { yeses: number; added: number; ties: number; automatic: number; holds: number };
  /** Today's file, once it went back. */
  kept?: string;
}

const SNAPSHOT = /^twin\.db\.before-format-\d+-(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ)(-[0-9a-f]+)?$/;
const LEFT = /^twin\.db\.restoring-(\d+)-[0-9a-f]+(-journal|-wal|-shm)?$/;
const stamp = (now: Date): string => now.toISOString().replace(/\.\d+Z$/, "Z").replace(/[:]/g, "-");

/** The file the last upgrade kept, by the time in its name. Of two within one second, the one with an ending came later. */
function newestSnapshot(home: string): string | null {
  const found = fs.readdirSync(home, { withFileTypes: true }).flatMap((entry) => {
    const match = entry.isFile() ? SNAPSHOT.exec(entry.name) : null;
    return match ? [{ name: entry.name, order: `${match[1]}${match[2] ?? ""}` }] : [];
  });
  return found.sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0)).at(-1)?.name ?? null;
}

/** An old file, read as it is: SQLite makes nothing beside it. */
function readOnly(file: string): DatabaseSync {
  const url = pathToFileURL(file);
  url.searchParams.set("immutable", "1");
  return new DatabaseSync(url, { readOnly: true });
}

function column(db: DatabaseSync, table: string, sql: string): Set<string> {
  return new Set(hasTable(db, table) ? (db.prepare(sql).all() as Array<{ value: string }>).map((row) => row.value) : []);
}

const notIn = (now: Set<string>, then: Set<string>): Set<string> => new Set([...now].filter((value) => !then.has(value)));

function lostSince(today: DatabaseSync, then: DatabaseSync): BackReport["lost"] {
  const YES = "SELECT fingerprint AS value FROM suggestions WHERE state = 'yes'";
  const HASH = "SELECT hash AS value FROM documents";
  const yeses = notIn(column(today, "suggestions", YES), column(then, "suggestions", YES));
  const among = (where: string): number => [...column(today, "suggestions", `${YES} AND ${where}`)].filter((value) => yeses.has(value)).length;
  return {
    yeses: yeses.size,
    added: notIn(column(today, "documents", HASH), column(then, "documents", HASH)).size,
    ties: among("json_extract(what, '$.do') = 'tie'"),
    automatic: hasColumn(today, "suggestions", "accepted_by") ? among("accepted_by = 'auto'") : 0,
    holds: hasTable(today, "paper_holds") && hasColumn(today, "paper_holds", "state") ? Number((today.prepare("SELECT count(*) AS n FROM paper_holds WHERE state = 'held'").get() as { n: number }).n) : 0,
  };
}

/** Which file it would be and what would be lost. Only reads. */
function look(home: string, today: DatabaseSync): BackReport {
  assertTwin(today, twinDbPath(home), { olderIsFine: true });
  if (getMeta(today, "mode") === "mirror") throw new MirrorError();
  const snapshot = newestSnapshot(home);
  if (!snapshot) throw new Error("There is nothing to go back to: no upgrade left an older file here. Nothing was changed");
  const then = readOnly(path.join(home, snapshot));
  try {
    assertTwin(then, snapshot, { olderIsFine: true });
    const to = pragma(then, "user_version");
    if (to >= pragma(today, "user_version")) throw new Error("There is nothing to go back to: this twin is as it was before the last upgrade. Nothing was changed");
    if (getMeta(then, "mode") === "mirror") throw new Error("The file from before the upgrade is a mirror, from before this twin owned its records. Nothing was changed");
    const installVersion = LAST_VERSION[to];
    if (!installVersion) throw new Error(`No Sosia is known for a twin of format ${to}. Nothing was changed`);
    return { to, snapshot, installVersion, lost: lostSince(today, then) };
  } finally {
    then.close();
  }
}

/** Today's twin for this alone: its log is in the file and nobody writes it. Asked again after the bare file was read, which drops the lock (POSIX). */
function holdAlone(file: string): { db: DatabaseSync; again: () => void } {
  const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
  const inUse = () => new UpgradeError("in_use", "Something else has the twin open; close it and try again. Nothing was changed");
  let version: number | undefined;
  const again = () => {
    try {
      if (db.isTransaction) db.exec("ROLLBACK");
      db.exec("BEGIN EXCLUSIVE");
    } catch (error) {
      throw isBusy(error) ? inUse() : error;
    }
    const now = pragma(db, "data_version");
    version ??= now;
    if (now !== version) throw inUse();
  };
  try {
    let mode: unknown;
    try {
      mode = Object.values(db.prepare("PRAGMA journal_mode = DELETE").get()!)[0];
    } catch (error) {
      throw isBusy(error) ? inUse() : error;
    }
    if (mode !== "delete") throw inUse();
    again();
    // A log that stays would be read into the old file once it has this name.
    if (fs.existsSync(`${file}-wal`)) throw inUse();
    fs.rmSync(`${file}-shm`, { force: true });
    return { db, again };
  } catch (error) {
    db.close();
    throw error;
  }
}

/** The old file's copy: without what was forgotten since, and whole. */
function makeReady(home: string, copy: string, to: number): void {
  const db = new DatabaseSync(copy);
  try {
    db.exec("PRAGMA journal_mode = DELETE");
    db.exec("BEGIN IMMEDIATE");
    const removed = keepForgottenOut(db, forgottenIn(home));
    db.exec("COMMIT");
    if (removed) db.exec("VACUUM");
    assertTwin(db, "The file from before the upgrade", { olderIsFine: true });
    const integrity = db.prepare("PRAGMA integrity_check").all() as Array<Record<string, unknown>>;
    if (integrity.length !== 1 || Object.values(integrity[0]!)[0] !== "ok" || pragma(db, "user_version") !== to) throw new Error("The file from before the upgrade is damaged. Nothing was changed");
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}

/**
 * Says what going back would lose; with `yes`, goes back. The mark is written
 * before the rename: a crash between the two leaves today's twin with a mark
 * for another format, never an old twin that upgrades itself again.
 */
export function upgradeBack(home: string, opts: { yes?: boolean; now?: Date; stop?: (step: "copied" | "kept" | "marked") => void } = {}): BackReport {
  const file = twinDbPath(home);
  if (!fs.existsSync(file)) throw new Error("There is no twin here to take back");
  // Said before anything is taken or written, also with yes.
  const today = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
  try {
    const report = look(home, today);
    if (!opts.yes) return report;
  } finally {
    today.close();
  }

  const now = opts.now ?? new Date();
  const release = takeLock(home, "upgrade", now);
  const copy = `${file}.restoring-${process.pid}-${randomBytes(4).toString("hex")}`;
  let kept: string | null = null;
  let placed = false;
  let held: ReturnType<typeof holdAlone> | null = null;
  try {
    for (const name of fs.readdirSync(home)) {
      const pid = Number(LEFT.exec(name)?.[1] ?? NaN);
      if (!Number.isNaN(pid) && (pid === process.pid || !alive(pid))) fs.rmSync(path.join(home, name), { force: true });
    }
    held = holdAlone(file);
    const report = look(home, held.db);
    fs.copyFileSync(path.join(home, report.snapshot), copy, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(copy, 0o600);
    opts.stop?.("copied");
    makeReady(home, copy, report.to);
    fsyncFile(copy);

    let name = `${file}.before-back-${stamp(now)}`;
    if (fs.existsSync(name)) name = `${name}-${randomBytes(3).toString("hex")}`;
    kept = name;
    try {
      fs.linkSync(file, kept);
    } catch {
      fs.copyFileSync(file, kept, fs.constants.COPYFILE_EXCL);
    }
    fsyncFile(kept);
    held.again();
    opts.stop?.("kept");

    writeUpgradeHeld(home, { format: report.to, at: now.toISOString(), installVersion: report.installVersion });
    fsyncDir(home);
    opts.stop?.("marked");
    // Windows does not rename over a file that is open.
    if (process.platform === "win32") held.db.close();
    renameLocked(copy, file);
    placed = true;
    try {
      fsyncDir(home);
    } catch {
      // The rename is done. After a power cut the folder has today's twin or the old one, each whole.
    }
    return { ...report, kept: path.basename(kept) };
  } finally {
    if (held?.db.isOpen) held.db.close();
    for (const end of ["", "-journal", "-wal", "-shm"]) fs.rmSync(`${copy}${end}`, { force: true });
    if (!placed && kept) fs.rmSync(kept, { force: true });
    release();
  }
}
