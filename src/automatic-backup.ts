// Daily copies of the only twin, and a real restore before any copy counts.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { makeBackup, restoreBackup, fsyncFile, fsyncDir, BACKUPS_DIR, isLeftOut, type BackupReport } from "./backup.ts";
import { getMeta, isBusy, twinDbPath } from "./home.ts";
import { BusyError, withLock, withLockAsync } from "./lock.ts";
import { privateFolder, renameLocked } from "./private-folder.ts";

import { BACKUP_PRIVACY_WARNING, backupDiskHasNoPermissions, checkBackupParent, privateBackupFolder, privateBackupFile } from "./backup-privacy.ts";

import { cleanupBackupLeftovers } from "./backup-leftovers.ts";

const FILE = "automatic-backup.json";
const DAY = 24 * 60 * 60 * 1000;
export interface AutomaticBackupState {
  destination: string;
  lastSuccess: string | null;
  lastFile: string | null;
  error: string | null;
  warning: string | null;
}
interface Saved extends AutomaticBackupState {
  attempted: string | null;
  copies: Array<{ file: string; made: string }>;
}
const unsaved = new Map<string, Saved>();
const changedAttempts = new Map<string, number>();
class SourceChanged extends Error {}
class DestinationChanged extends Error {}
const canonicalHome = (home: string) => fs.existsSync(home) ? fs.realpathSync(home) : path.resolve(home);
const flights = new Map<string, Promise<AutomaticBackupState>>();
const defaultDestination = (home: string) => path.join(home, BACKUPS_DIR, "automatic");
function read(home: string): Saved {
  home = canonicalHome(home);
  const memory = unsaved.get(home);
  if (memory) return memory;
  const empty: Saved = { destination: defaultDestination(home), lastSuccess: null, lastFile: null, error: null, warning: null, attempted: null, copies: [] };
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(home, FILE), "utf8")) as Saved;
    if (typeof saved.destination !== "string" || !path.isAbsolute(saved.destination) || !Array.isArray(saved.copies)) return empty;
    // An older version may have saved the default through an aliased home path.
    const previous = saved.destination;
    const previousHome = path.dirname(path.dirname(previous));
    if (path.basename(previous) === "automatic" && path.basename(path.dirname(previous)) === BACKUPS_DIR && canonicalHome(previousHome) === home) {
      saved.destination = defaultDestination(home);
      if (typeof saved.lastFile === "string" && saved.lastFile.startsWith(previous + path.sep)) saved.lastFile = saved.destination + saved.lastFile.slice(previous.length);
      saved.copies = saved.copies.map(copy => typeof copy.file === "string" && copy.file.startsWith(previous + path.sep) ? { ...copy, file: saved.destination + copy.file.slice(previous.length) } : copy);
    }
    return { ...empty, ...saved, copies: saved.copies.filter(c => typeof c.file === "string" && typeof c.made === "string" && Number.isFinite(Date.parse(c.made))) };
  } catch { return empty; }
}
function save(home: string, state: Saved): void {
  unsaved.set(path.resolve(home), state);
  const file = path.join(home, FILE);
  const part = `${file}.new`;
  try {
    fs.writeFileSync(part, JSON.stringify(state), { mode: 0o600 });
    renameLocked(part, file);
    unsaved.delete(path.resolve(home));
  } catch {
    // A full home disk must still leave the failure visible in this app.
    try { fs.rmSync(part, { force: true }); } catch { /* disk unavailable */ }
  }
}
export function readAutomaticBackup(home: string): AutomaticBackupState {
  const { destination, lastSuccess, lastFile, error, warning } = read(home);
  return { destination, lastSuccess, lastFile, error, warning };
}

/** Refuse redirects, including an ancestor changed after the owner chose a folder. */
function unlinked(folder: string, allowMissing = false): void {
  let current = path.parse(folder).root;
  for (const part of folder.slice(current.length).split(path.sep).filter(Boolean)) {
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
/** The chosen disk must exist. Never recreate an unplugged destination. */
function destination(home: string, chosen: string): { chosen: string; folder: string; noPermissions: boolean } {
  const wanted = path.resolve(chosen);
  const isDefault = wanted === defaultDestination(home);
  unlinked(wanted, isDefault);
  if (isDefault) fs.mkdirSync(wanted, { recursive: true, mode: 0o700 });
  unlinked(wanted);
  fs.accessSync(wanted, fs.constants.W_OK);
  const real = fs.realpathSync(wanted);
  if ((real === home || real.startsWith(home + path.sep)) && !isDefault) throw new Error("Choose a backup folder outside the twin's folder.");
  const noPermissions = backupDiskHasNoPermissions(wanted);
  if (!isDefault) checkBackupParent(wanted, noPermissions);
  const folder = isDefault ? wanted : path.join(wanted, "Sosia backups");
  unlinked(folder, true);
  privateBackupFolder(folder, noPermissions);
  unlinked(folder);
  return { chosen: wanted, folder, noPermissions };
}
function identity(folder: string): string {
  unlinked(folder);
  const stat = fs.lstatSync(folder, { bigint: true });
  return `${fs.realpathSync(folder)}:${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
}
function guardFolder(folder: string): () => void {
  const original = identity(folder);
  return () => { if (identity(folder) !== original) throw new Error("The backup folder changed."); };
}
export function setAutomaticBackupDestination(home: string, chosen: string): AutomaticBackupState {
  home = canonicalHome(home);
  if (!path.isAbsolute(chosen) || chosen.includes("\0")) throw new Error("Give the full path of an existing backup folder.");
  return withLock(home, "backup", () => {
    const state = read(home);
    const selected = destination(home, chosen);
    state.destination = selected.chosen;
    state.warning = selected.noPermissions ? BACKUP_PRIVACY_WARNING : null;
    state.attempted = null;
    save(home, state);
    return readAutomaticBackup(home);
  });
}
function counts(file: string): string {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{ name: string }>;
    return JSON.stringify(tables.map(({ name }) => [name, db.prepare(`SELECT COUNT(*) AS n FROM "${name.replaceAll('"', '""')}"`).get()!.n]));
  } finally { db.close(); }
}

/** Caller holds the source folder lock. Publish only after the throwaway restore counts equal. */
export async function makeVerifiedBackupLocked(input: { home: string; now?: Date; to?: string }): Promise<BackupReport> {
  const now = input.now ?? new Date();
  const home = canonicalHome(input.home);
  cleanupBackupLeftovers(home);
  const target = input.to ?? path.join(home, BACKUPS_DIR, `sosia-${now.toISOString().replaceAll(":", "-")}-${randomUUID()}.sosia`);
  unlinked(path.dirname(target), true);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const checkTarget = guardFolder(path.dirname(target));
  const scratch = path.join(home, `.backup-check.part-${process.pid}-${randomUUID()}`);
  privateFolder(scratch, true);
  const checkScratch = guardFolder(scratch);
  const candidate = path.join(scratch, "candidate.sosia");
  const part = `${target}.part-${process.pid}-${randomUUID()}`;
  try {
    const expected = counts(twinDbPath(home));
    const report = await makeBackup({ home, now, to: candidate, alreadyLocked: true });
    checkScratch();
    const restored = path.join(scratch, "restored");
    await restoreBackup({ file: candidate, home: restored, now });
    checkScratch();
    if (expected !== counts(twinDbPath(restored))) throw new Error("The restored backup's counts did not match.");
    checkTarget();
    await fs.promises.copyFile(candidate, part, fs.constants.COPYFILE_EXCL);
    checkTarget();
    privateBackupFile(part, false);
    fsyncFile(part);
    renameLocked(part, target);
    fsyncDir(path.dirname(target));
    return { ...report, file: target };
  } finally {
    try { checkTarget(); fs.rmSync(part, { force: true }); } catch { /* Do not follow a replaced destination. */ }
    try { checkScratch(); fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* Do not follow a replaced home. */ }
  }
}

function localDate(made: string): string {
  const date = new Date(made);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
/** Only existing regular files in this folder can claim a day or month. */
function prune(copies: Saved["copies"], folder: string, check: () => void, now: Date, newest: string): Set<string> {
  const eligible: Saved["copies"] = [];
  const removed = new Set<string>();
  check();
  for (const copy of copies) {
    if (path.dirname(copy.file) !== folder || !/^automatic-[0-9a-f-]+\.sosia$/.test(path.basename(copy.file))) continue;
    try { if (fs.lstatSync(copy.file).isFile()) eligible.push(copy); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") removed.add(copy.file); }
  }
  eligible.sort((a, b) => Date.parse(a.made) - Date.parse(b.made));
  const current = eligible.filter(copy => Date.parse(copy.made) <= now.getTime());
  const days = [...new Set(current.map(copy => localDate(copy.made)))].sort().slice(-7);
  const keep = new Set([newest, ...eligible.filter(copy => Date.parse(copy.made) > now.getTime() || days.includes(localDate(copy.made))).map(copy => copy.file)]);
  const months = new Set<string>();
  for (const copy of current) {
    const month = localDate(copy.made).slice(0, 7);
    if (!months.has(month)) { months.add(month); keep.add(copy.file); }
  }
  for (const copy of eligible) {
    if (keep.has(copy.file)) continue;
    try {
      check();
      if (!fs.lstatSync(copy.file).isFile()) continue;
      fs.unlinkSync(copy.file);
      removed.add(copy.file);
    } catch { /* When in doubt, keep it. */ }
  }
  return removed;
}
/** Reject a snapshot when forget, restore, or another write changed its source while checking. */
function sourceVersion(home: string): string {
  const entries: string[] = [];
  const walk = (folder: string, prefix: string) => {
    const stat = fs.lstatSync(folder, { bigint: true });
    if (!stat.isDirectory()) throw new Error("The source folder changed.");
    entries.push(`${prefix}:${stat.dev}:${stat.ino}`);
    for (const name of fs.readdirSync(folder).sort()) {
      const rel = prefix ? `${prefix}/${name}` : name;
      // WAL bytes are part of a live database even though the archive carries a SQLite snapshot.
      if (isLeftOut(rel) && !(rel.endsWith("-wal") && !isLeftOut(rel.slice(0, -4)))) continue;
      const file = path.join(folder, name);
      const item = fs.lstatSync(file, { bigint: true });
      if (item.isDirectory()) walk(file, rel);
      else if (item.isFile()) entries.push(`${rel}:${item.dev}:${item.ino}:${item.size}:${item.mtimeNs}:${item.ctimeNs}`);
    }
  };
  walk(home, "");
  return entries.join("|");
}
function recently(at: string | null, now: Date, interval: number): boolean {
  const elapsed = at ? now.getTime() - Date.parse(at) : NaN;
  return elapsed >= 0 && elapsed < interval;
}
const holding = new Map<string, Promise<unknown>>();
/** Resolves when this process's automatic backup lets go of the folder, or at once when it holds nothing. */
export async function backupLetsGo(home: string, most = 20_000): Promise<void> {
  const held = holding.get(canonicalHome(home));
  if (!held) return;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([held.catch(() => {}), new Promise((resolve) => { timer = setTimeout(resolve, most); })]);
  clearTimeout(timer);
}
/** Holds the folder for a backup, and lets the app's own requests wait for it instead of failing. */
async function hold<T>(home: string, work: () => Promise<T>): Promise<T> {
  const held = withLockAsync(home, "backup", work);
  holding.set(home, held);
  try { return await held; } finally { holding.delete(home); }
}
export function runAutomaticBackup(input: { home: string; now?: Date; signal?: AbortSignal }): Promise<AutomaticBackupState> {
  const home = canonicalHome(input.home);
  const existing = flights.get(home);
  if (existing) return existing;
  const run = async () => {
    const now = input.now ?? new Date();
    const state = read(home);
    if (input.signal?.aborted || !fs.existsSync(twinDbPath(home)) || recently(state.lastSuccess, now, DAY) || recently(state.attempted, now, 60 * 60 * 1000)) return readAutomaticBackup(home);
    let scratch: string | undefined;
    let checkScratch: (() => void) | undefined;
    let part: string | undefined;
    let checkDestination: (() => void) | undefined;
    try {
      const capture = async () => {
        input.signal?.throwIfAborted();
        cleanupBackupLeftovers(home);
        const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
        try { if (getMeta(db, "mode") !== "own") return null; } finally { db.close(); }
        const latest = read(home);
        if (recently(latest.lastSuccess, now, DAY) || recently(latest.attempted, now, 60 * 60 * 1000)) return null;
        const { chosen, folder, noPermissions } = destination(home, latest.destination);
        checkDestination = guardFolder(folder);
        cleanupBackupLeftovers(home, { destination: folder, checkDestination });
        scratch = path.join(home, `.backup-check.part-${process.pid}-${randomUUID()}`);
        privateFolder(scratch, true);
        checkScratch = guardFolder(scratch);
        const candidate = path.join(scratch, "candidate.sosia");
        const expected = counts(twinDbPath(home));
        await makeBackup({ home, now, to: candidate, alreadyLocked: true });
        input.signal?.throwIfAborted();
        return { chosen, folder, noPermissions, candidate, expected, previousSuccess: latest.lastSuccess, previousFile: latest.lastFile, version: sourceVersion(home), target: path.join(folder, `automatic-${randomUUID()}.sosia`) };
      };
      const complete = async (captured: NonNullable<Awaited<ReturnType<typeof capture>>>, locked: boolean) => {
      input.signal?.throwIfAborted();
      checkScratch!();
      const restored = path.join(scratch!, "restored");
      await restoreBackup({ file: captured.candidate, home: restored, now });
      input.signal?.throwIfAborted();
      checkScratch!();
      if (captured.expected !== counts(twinDbPath(restored))) throw new Error("The restored backup's counts did not match.");
      checkDestination!();
      part = `${captured.target}.part-${process.pid}-${randomUUID()}`;
      // The slow disk transfer and restore do not monopolize the live twin's lock.
      await fs.promises.copyFile(captured.candidate, part, fs.constants.COPYFILE_EXCL);
      input.signal?.throwIfAborted();
      checkDestination!();
      privateBackupFile(part, captured.noPermissions);
      fsyncFile(part);
      const publish = () => {
        input.signal?.throwIfAborted();
        const latest = read(home);
        if (latest.destination !== captured.chosen) throw new DestinationChanged("The chosen backup folder changed.");
        if (recently(latest.lastSuccess, now, DAY) || (latest.lastSuccess !== null && (latest.lastSuccess !== captured.previousSuccess || latest.lastFile !== captured.previousFile))) return false;
        if (sourceVersion(home) !== captured.version) throw new SourceChanged("The source changed while its backup was checked.");
        checkDestination!();
        renameLocked(part!, captured.target);
        fsyncDir(path.dirname(captured.target));
        latest.lastSuccess = now.toISOString();
        latest.lastFile = captured.target;
        latest.error = null;
        latest.attempted = null;
        latest.warning = captured.noPermissions ? BACKUP_PRIVACY_WARNING : null;
        latest.copies.push({ file: captured.target, made: now.toISOString() });
        save(home, latest);
        return true;
      };
      const didPublish = locked ? publish() : withLock(home, "backup", publish);
      changedAttempts.delete(home);
      return didPublish ? captured : null;
      };
      const published = (changedAttempts.get(home) ?? 0) >= 3
        ? await hold(home, async () => { const captured = await capture(); return captured ? complete(captured, true) : null; })
        : await (async () => { const captured = await hold(home, capture); return captured ? complete(captured, false) : null; })();
      if (!published) return readAutomaticBackup(home);
      input.signal?.throwIfAborted();
      const removed = prune(read(home).copies, published.folder, checkDestination!, now, published.target);
      if (removed.size) withLock(home, "backup", () => {
        input.signal?.throwIfAborted();
        const latest = read(home);
        latest.copies = latest.copies.filter(copy => !removed.has(copy.file));
        save(home, latest);
      });
    } catch (error) {
      const retry = error instanceof SourceChanged || error instanceof DestinationChanged || error instanceof BusyError || isBusy(error);
      if (error instanceof SourceChanged) changedAttempts.set(home, (changedAttempts.get(home) ?? 0) + 1);
      else changedAttempts.delete(home);
      if (!input.signal?.aborted) {
        try { withLock(home, "backup", () => {
          const latest = read(home);
          latest.attempted = retry ? null : now.toISOString();
          if (!retry) latest.error = "The automatic backup could not be made and checked. Check that its folder is connected, writable and has free space. The last good copy was kept.";
          save(home, latest);
        }); } catch { /* A live writer owns the folder; do not overwrite its state. */ }
      }
    } finally {
      if (part) { try { checkDestination!(); fs.rmSync(part, { force: true }); } catch { /* Never remove through a changed folder. */ } }
      if (scratch) { try { checkScratch!(); fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* Never remove through a changed folder. */ } }
    }
    return readAutomaticBackup(home);
  };
  const flight = run().finally(() => flights.delete(home));
  flights.set(home, flight);
  return flight;
}
