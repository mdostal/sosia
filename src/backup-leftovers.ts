// Only temporary names produced by verified backups; never manual or unknown files.
import fs from "node:fs";
import path from "node:path";
import { BusyError, lockHolder } from "./lock.ts";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const OWNER = `(?:([1-9][0-9]*)-)?${UUID}`;
const SCRATCH = new RegExp(`^\\.backup-check\\.part-${OWNER}$`);
const TARGET = `(?:automatic-${UUID}|sosia-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}\\.[0-9]{3}Z-${UUID})\\.sosia`;
const PART = new RegExp(`^${TARGET}\\.part-${OWNER}(?:-journal|-wal|-shm)?$`);
const MANUAL_PART = /^sosia-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z\.sosia\.part-([1-9][0-9]*)-[0-9a-f]{8}(-journal|-wal|-shm|\.d)?$/;
const DAY = 24 * 60 * 60 * 1000;

/** Refuse redirects, including an ancestor changed after the owner chose a folder. `from` is a real folder that needs no check. */
export function unlinked(folder: string, allowMissing = false, from = path.parse(folder).root): void {
  let current = from;
  for (const part of path.relative(from, folder).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let stat: fs.Stats;
    try { stat = fs.lstatSync(current); }
    catch (error) {
      if (allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    // macOS exposes its system temporary directories through these fixed aliases.
    const systemAlias = process.platform === "darwin" && current !== folder && ["/var", "/tmp", "/etc"].includes(current) && fs.realpathSync(current) === `/private${current}`;
    if ((stat.isSymbolicLink() && !systemAlias) || (!stat.isDirectory() && !systemAlias)) throw new Error("Choose a backup folder without symbolic links.");
  }
}
/** Pins a real folder: the check throws when another folder, or a link, stands in its place. */
export function pinned(folder: string, message: string): () => void {
  const original = fs.lstatSync(folder);
  const check = () => {
    const current = fs.lstatSync(folder, { throwIfNoEntry: false });
    if (!current?.isDirectory() || current.dev !== original.dev || current.ino !== original.ino) throw new Error(message);
  };
  check();
  return check;
}
function running(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code !== "ESRCH"; }
}
function directory(folder: string): fs.Stats | null {
  try { const stat = fs.lstatSync(folder); return stat.isDirectory() ? stat : null; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}
/** Caller may hold the home lock; startup leaves live work alone. `now` is wall time, not a backup date. */
export function cleanupBackupLeftovers(home: string, options: {
  requireIdle?: boolean;
  now?: Date;
  /** An already validated external backup folder, with its identity recheck. */
  destination?: string;
  checkDestination?: () => void;
} = {}): string[] {
  if (!fs.existsSync(home)) return [];
  home = fs.realpathSync(home);
  const removed: string[] = [];
  let active = false;
  const now = (options.now ?? new Date()).getTime();
  const scan = (folder: string, scratch: boolean, recheck: () => void, defaultManual = false) => {
    recheck();
    const original = directory(folder);
    if (!original) return;
    for (const name of fs.readdirSync(folder)) {
      const manual = defaultManual ? MANUAL_PART.exec(name) : null;
      const found = (scratch ? SCRATCH : PART).exec(name) ?? manual;
      const tree = scratch || manual?.[2] === ".d";
      if (!found) continue;
      recheck();
      const parent = directory(folder);
      if (!parent || parent.dev !== original.dev || parent.ino !== original.ino) throw new Error("The backup folder changed during cleanup.");
      const file = path.join(folder, name);
      let stat: fs.Stats;
      try { stat = fs.lstatSync(file); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") continue; throw error; }
      if (!(tree ? stat.isDirectory() : stat.isFile())) continue;
      const pid = found[1] ? Number(found[1]) : null;
      if (now - stat.mtimeMs <= DAY && (pid === null || !Number.isSafeInteger(pid) || running(pid))) { active = true; continue; }
      recheck();
      const current = directory(folder);
      if (!current || current.dev !== original.dev || current.ino !== original.ino) throw new Error("The backup folder changed during cleanup.");
      // rm does not traverse symbolic links inside a scratch tree.
      fs.rmSync(file, { recursive: tree, force: true });
      removed.push(file);
    }
  };
  const homeStat = directory(home)!;
  const checkHome = () => { const stat = directory(home); if (!stat || stat.dev !== homeStat.dev || stat.ino !== homeStat.ino) throw new Error("The twin folder changed during cleanup."); };
  scan(home, true, checkHome);
  scan(home, false, checkHome);
  const backups = path.join(home, "backups");
  const backupStat = directory(backups);
  if (backupStat) {
    const checkBackups = () => { checkHome(); const stat = directory(backups); if (!stat || stat.dev !== backupStat.dev || stat.ino !== backupStat.ino) throw new Error("The backup folder changed during cleanup."); };
    scan(backups, false, checkBackups, true);
    scan(path.join(backups, "automatic"), false, checkBackups);
  }
  if (options.destination) {
    if (!options.checkDestination) throw new Error("Backup cleanup needs a validated destination.");
    scan(options.destination, false, options.checkDestination);
  }
  if (options.requireIdle && active) throw new BusyError(null);
  return removed;
}

/** Left in the folder a restore puts the old twin in, while the swap runs. Found beside the twin's folder, it says the swap was stopped. */
export const RESTORE_NOT_FINISHED = "RESTORE-NOT-FINISHED.txt";

/**
 * Restores that were stopped in the swap (the process killed, the computer
 * off): folders beside the twin's that still hold RESTORE_NOT_FINISHED. Read
 * when Sosia starts, so the owner is told where the old twin is. Reads only;
 * deletes nothing. While a restore runs, its own note is not one of them.
 */
export function unfinishedRestores(home: string): Array<{ folder: string; say: string }> {
  const resolved = path.resolve(home);
  if (lockHolder(resolved)?.what === "restore") return [];
  const parent = path.dirname(resolved);
  const prefix = `${path.basename(resolved)}.before-restore-`;
  let names: string[];
  try {
    names = fs.readdirSync(parent);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.startsWith(prefix) && fs.existsSync(path.join(parent, name, RESTORE_NOT_FINISHED)))
    .sort()
    .map((name) => {
      const folder = path.join(parent, name);
      return {
        folder,
        say: `A restore was stopped before it was done. The twin that was here before is safe, whole, in ${folder}. Nothing was deleted. The twin here may hold only part of the backup: restore the backup again, or move the old twin's files back from that folder.`,
      };
    });
}
