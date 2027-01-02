// One lock for the twin's folder (story ap-10). Import, restore, upgrade, the
// switch, a backup and src/record.ts each take it, so two of them never change the folder at
// once: the second refuses and says what runs. The lock is a file in the
// folder, made with O_EXCL, that names the process holding it. A lock whose
// process is gone is taken over, so a crash never shuts the owner out.
import { privateFolder } from "./private-folder.ts";
import fs from "node:fs";
import path from "node:path";

export const LOCK_FILE = "sosia.lock";

export type LockWhat = "feed" | "import" | "restore" | "upgrade" | "switch" | "backup" | "record" | "forget" | "public";

export interface LockHolder {
  what: LockWhat;
  pid: number;
  since: string;
}

const SAYS: Readonly<Record<LockWhat, string>> = {
  feed: "A feed is being read",
  import: "An import runs",
  restore: "A restore runs",
  upgrade: "The twin is being upgraded",
  switch: "The switch runs",
  backup: "A backup runs",
  record: "A change to the twin is being written",
  forget: "A source is being forgotten",
  public: "A public copy is being written",
};

/** Says what holds the lock. Its message is Sosia's own and never carries the folder's path. */
export class BusyError extends Error {
  /** Null when the lock file is there but cannot be read yet. */
  readonly holder: LockHolder | null;
  constructor(holder: LockHolder | null, say?: string) {
    super(say ?? `${holder ? SAYS[holder.what] : "Something else changes the twin's folder"} right now. Try again when it is done; nothing was changed.`);
    this.holder = holder;
  }
}

export const lockPath = (home: string): string => path.join(home, LOCK_FILE);

/** Whether a process runs. This one always does. */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it runs, as somebody else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function read(file: string): { holder: LockHolder | null; ino: number } | null {
  try {
    const ino = fs.statSync(file).ino;
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<LockHolder>;
    const ok = typeof raw.pid === "number" && typeof raw.what === "string" && typeof raw.since === "string" && raw.what in SAYS;
    return { holder: ok ? (raw as LockHolder) : null, ino };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    // Half written, or not ours: told as held by nobody known.
    return { holder: null, ino: -1 };
  }
}

/** Who holds the lock now, or null. A lock left by a process that is gone holds nothing. */
export function lockHolder(home: string): LockHolder | null {
  const found = read(lockPath(home));
  if (!found?.holder) return null;
  return alive(found.holder.pid) ? found.holder : null;
}

/** Takes the lock, or throws BusyError. Returns the function that lets it go. */
export function takeLock(home: string, what: LockWhat, now = new Date()): () => void {
  privateFolder(home);
  const file = lockPath(home);
  const mine: LockHolder = { what, pid: process.pid, since: now.toISOString() };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let fd: number;
    try {
      fd = fs.openSync(file, "wx", 0o600);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const found = read(file);
      if (!found) continue;
      if (found.holder && alive(found.holder.pid)) throw new BusyError(found.holder);
      // A file that cannot be read may be one being written this instant: take it over only when it is a few seconds old.
      if (!found.holder) {
        let age = 0;
        try {
          age = Date.now() - fs.statSync(file).mtimeMs;
        } catch {
          continue;
        }
        if (age < 5000) throw new BusyError(null);
      }
      // Left by a process that is gone. Move it aside first, and only drop what was judged stale.
      const aside = `${file}.stale-${process.pid}-${attempt}`;
      try {
        fs.renameSync(file, aside);
      } catch {
        continue;
      }
      if (found.ino !== -1 && fs.statSync(aside).ino !== found.ino) {
        // Somebody took it meanwhile: give theirs back.
        try {
          fs.linkSync(aside, file);
        } catch {
          /* a third took it; theirs stands */
        }
      }
      fs.rmSync(aside, { force: true });
      continue;
    }
    try {
      fs.writeSync(fd, JSON.stringify(mine));
    } finally {
      fs.closeSync(fd);
    }
    const ino = fs.statSync(file).ino;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      // Only our own file: never one a later holder made.
      try {
        if (fs.statSync(file).ino === ino) fs.rmSync(file, { force: true });
      } catch {
        /* gone already */
      }
    };
  }
  throw new BusyError(lockHolder(home));
}

export function withLock<T>(home: string, what: LockWhat, work: () => T): T {
  const release = takeLock(home, what);
  try {
    return work();
  } finally {
    release();
  }
}

export async function withLockAsync<T>(home: string, what: LockWhat, work: () => Promise<T>): Promise<T> {
  const release = takeLock(home, what);
  try {
    return await work();
  } finally {
    release();
  }
}
