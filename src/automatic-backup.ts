// Daily copies of the only twin, and a real restore before any copy counts.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { makeBackup, restoreBackup, BACKUPS_DIR, type BackupReport } from "./backup.ts";
import { getMeta, isBusy, twinDbPath } from "./home.ts";
import { withLock, withLockAsync } from "./lock.ts";
import { privateFolder, renameLocked } from "./private-folder.ts";

const FILE = "automatic-backup.json";
const DAY = 24 * 60 * 60 * 1000;
export interface AutomaticBackupState {
  destination: string;
  lastSuccess: string | null;
  lastFile: string | null;
  error: string | null;
}
interface Saved extends AutomaticBackupState {
  attempted: string | null;
  copies: Array<{ file: string; made: string }>;
}
const unsaved = new Map<string, Saved>();
const flights = new Map<string, Promise<AutomaticBackupState>>();
const defaultDestination = (home: string) => path.join(home, BACKUPS_DIR, "automatic");
function read(home: string): Saved {
  home = path.resolve(home);
  const memory = unsaved.get(home);
  if (memory) return memory;
  const empty: Saved = { destination: defaultDestination(home), lastSuccess: null, lastFile: null, error: null, attempted: null, copies: [] };
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(home, FILE), "utf8")) as Saved;
    if (typeof saved.destination !== "string" || !path.isAbsolute(saved.destination) || !Array.isArray(saved.copies)) return empty;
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
  const { destination, lastSuccess, lastFile, error } = read(home);
  return { destination, lastSuccess, lastFile, error };
}

/** The chosen disk must exist. Never recreate an unplugged destination. */
function destination(home: string, chosen: string): string {
  const wanted = path.resolve(chosen);
  if (wanted === defaultDestination(home)) fs.mkdirSync(wanted, { recursive: true, mode: 0o700 });
  if (!fs.statSync(wanted).isDirectory()) throw new Error("Choose an existing backup folder.");
  fs.accessSync(wanted, fs.constants.W_OK);
  const real = fs.realpathSync(wanted);
  const own = fs.realpathSync(home);
  if ((real === own || real.startsWith(own + path.sep)) && real !== path.join(own, BACKUPS_DIR, "automatic")) throw new Error("Choose a backup folder outside the twin's folder.");
  return wanted;
}
export function setAutomaticBackupDestination(home: string, chosen: string): AutomaticBackupState {
  home = path.resolve(home);
  if (!path.isAbsolute(chosen) || chosen.includes("\0")) throw new Error("Give the full path of an existing backup folder.");
  return withLock(home, "backup", () => {
    const state = read(home);
    state.destination = destination(home, chosen);
    state.attempted = null;
    state.error = null;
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
  const target = input.to ?? path.join(input.home, BACKUPS_DIR, `sosia-${now.toISOString().replaceAll(":", "-")}-${randomUUID()}.sosia`);
  const candidate = `${target}.part-${randomUUID()}`;
  const scratch = path.join(input.home, `.backup-check.part-${randomUUID()}`);
  try {
    const report = await makeBackup({ ...input, to: candidate, alreadyLocked: true });
    privateFolder(scratch, true);
    const archived = new DatabaseSync(candidate, { readOnly: true });
    try {
      const row = archived.prepare("SELECT data FROM files WHERE path = 'twin.db' AND kind = 'file'").get() as { data: Uint8Array } | undefined;
      if (!row) throw new Error("The backup holds no twin.");
      fs.writeFileSync(path.join(scratch, "expected.db"), row.data, { mode: 0o600 });
    } finally { archived.close(); }
    const restored = path.join(scratch, "restored");
    await restoreBackup({ file: candidate, home: restored, now });
    if (counts(path.join(scratch, "expected.db")) !== counts(twinDbPath(restored))) throw new Error("The restored backup's counts did not match.");
    renameLocked(candidate, target);
    return { ...report, file: target };
  } finally {
    fs.rmSync(candidate, { force: true });
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

function prune(state: Saved): void {
  const copies = [...state.copies].sort((a, b) => a.made.localeCompare(b.made));
  const keep = new Set(copies.slice(-7).map(c => c.file));
  const months = new Set<string>();
  for (const copy of copies) {
    const month = copy.made.slice(0, 7);
    if (!months.has(month)) { months.add(month); keep.add(copy.file); }
  }
  state.copies = copies.filter(copy => {
    if (keep.has(copy.file)) return true;
    // Only files recorded by this schedule, in its current destination, with its private naming convention.
    if (path.dirname(copy.file) !== state.destination || !/^automatic-[0-9a-f-]+\.sosia$/.test(path.basename(copy.file))) return true;
    try {
      if (fs.lstatSync(copy.file).isFile()) fs.unlinkSync(copy.file);
      else return true;
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") return true; }
    return false;
  });
}
export function runAutomaticBackup(input: { home: string; now?: Date }): Promise<AutomaticBackupState> {
  const home = path.resolve(input.home);
  const existing = flights.get(home);
  if (existing) return existing;
  const run = async () => {
    const now = input.now ?? new Date();
    let state = read(home);
    if (!fs.existsSync(twinDbPath(home)) || (state.lastSuccess && now.getTime() - Date.parse(state.lastSuccess) < DAY) || (state.attempted && now.getTime() - Date.parse(state.attempted) < 60 * 60 * 1000)) return readAutomaticBackup(home);
    try {
      await withLockAsync(home, "backup", async () => {
        const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
        try { if (getMeta(db, "mode") !== "own") return; } finally { db.close(); }
        state = read(home);
        state.attempted = now.toISOString();
        save(home, state);
        const folder = destination(home, state.destination);
        const report = await makeVerifiedBackupLocked({ home, now, to: path.join(folder, `automatic-${randomUUID()}.sosia`) });
        state.lastSuccess = now.toISOString();
        state.lastFile = report.file;
        state.error = null;
        state.copies.push({ file: report.file, made: now.toISOString() });
        save(home, state);
        prune(state);
        save(home, state);
      });
    } catch (error) {
      if (!isBusy(error)) {
        state.error = "The automatic backup could not be made and checked. Check that its folder is connected, writable and has free space. The last good copy was kept.";
        save(home, state);
      }
    }
    return readAutomaticBackup(home);
  };
  const flight = run().finally(() => flights.delete(home));
  flights.set(home, flight);
  return flight;
}
