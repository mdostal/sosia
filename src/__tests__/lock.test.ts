// One lock for the twin's folder (story ap-10): import, restore, upgrade and
// the switch never change the folder at the same time. Made-up twins only.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeBackup, restoreBackup } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { BusyError, LOCK_FILE, lockHolder, takeLock, withLock } from "../lock.ts";
import { status } from "../twin.ts";

let root: string, home: string, source: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-lock-"));
  home = path.join(root, "home");
  // A made-up mirror twin reads like a GigRadar database: the same graph and recording tables.
  makeDemo({ home: path.join(root, "gigradar"), mode: "mirror" });
  source = twinDbPath(path.join(root, "gigradar"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const runImport = (beforeReplace?: () => void) => importGigradar({ source, home, ownerNames: ["Marlo Quill"], now: "2026-07-01T00:00:00Z", ...(beforeReplace ? { beforeReplace } : {}) });
const facts = () => {
  const db = openTwin(home);
  try {
    return status(db).facts;
  } finally {
    db.close();
  }
};

describe("the lock", () => {
  it("is taken once, says who holds it, and is let go", () => {
    const release = takeLock(home, "import");
    expect(lockHolder(home)).toMatchObject({ what: "import", pid: process.pid });
    expect(fs.statSync(path.join(home, LOCK_FILE)).mode & 0o777).toBe(0o600);
    expect(() => takeLock(home, "restore")).toThrow(BusyError);
    expect(() => takeLock(home, "restore")).toThrow(/An import runs right now/);
    release();
    expect(lockHolder(home)).toBeNull();
    expect(fs.existsSync(path.join(home, LOCK_FILE))).toBe(false);
    withLock(home, "restore", () => expect(lockHolder(home)?.what).toBe("restore"));
    expect(lockHolder(home)).toBeNull();
  });

  it("left by a process that is gone is taken over", () => {
    // A real process that has ended, so its pid is free.
    const gone = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" });
    const pid = Number(gone.stdout);
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, LOCK_FILE), JSON.stringify({ what: "import", pid, since: "2026-01-01T00:00:00Z" }));
    expect(lockHolder(home)).toBeNull();
    const release = takeLock(home, "upgrade");
    expect(lockHolder(home)).toMatchObject({ what: "upgrade" });
    release();
  });

  it("does not take over a lock file being written this instant", () => {
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, LOCK_FILE), "");
    expect(() => takeLock(home, "import")).toThrow(BusyError);
  });

  it("lets go only of its own file", () => {
    const release = takeLock(home, "backup");
    fs.rmSync(path.join(home, LOCK_FILE));
    const theirs = takeLock(home, "import");
    release();
    expect(lockHolder(home)?.what).toBe("import");
    theirs();
  });
});

describe("an import and a restore at the same time", () => {
  it("a restore started first makes the import refuse, and the twin is whole", async () => {
    runImport();
    const file = path.join(root, "twin.sosia");
    await makeBackup({ home, to: file });
    const restoring = restoreBackup({ file, home, replace: true });
    // The restore holds the folder from its first step.
    expect(() => runImport()).toThrow(/A restore runs/);
    await restoring;
    expect(facts()).toBeGreaterThan(0);
    expect(lockHolder(home)).toBeNull();
    // And afterwards the import goes through.
    expect(runImport().tables.career_nodes).toBeGreaterThan(0);
  });

  it("an import that runs makes the restore refuse, and the twin is whole", async () => {
    runImport();
    const file = path.join(root, "twin.sosia");
    await makeBackup({ home, to: file });
    let refused: unknown = null;
    let restoring: Promise<unknown> | null = null;
    runImport(() => {
      restoring = restoreBackup({ file, home, replace: true }).catch((error: unknown) => {
        refused = error;
      });
    });
    await restoring;
    expect(refused).toBeInstanceOf(BusyError);
    expect(String(refused)).toMatch(/An import runs/);
    expect(facts()).toBeGreaterThan(0);
    expect(fs.readdirSync(home).sort()).toEqual(["twin.db"]);
    expect(fs.readdirSync(root).filter((n) => n.includes("restoring") || n.includes("before-restore"))).toEqual([]);
  });
});
