// rt-14: only synthetic demo twins, always in disposable folders.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as privacy from "../backup-privacy.ts";
import childProcess from "node:child_process";
import * as backup from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { addWriting, listWriting, openWriting, SOSIA_CHAT } from "../writing.ts";
import { BusyError, lockHolder, takeLock, withLockAsync } from "../lock.ts";
import { forget } from "../forget.ts";
import { addFile } from "../record.ts";
import { makeVerifiedBackupLocked, readAutomaticBackup, runAutomaticBackup, setAutomaticBackupDestination } from "../automatic-backup.ts";

let root: string;
let home: string;
const day = (date: string) => new Date(`${date}T12:00:00.000Z`);
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sosia-auto-backup-")));
  home = path.join(root, "home");
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });
const archives = (folder: string): string[] => fs.existsSync(folder) ? [...fs.readdirSync(folder).filter(name => name.endsWith(".sosia")), ...(fs.existsSync(path.join(folder, "Sosia backups")) ? archives(path.join(folder, "Sosia backups")) : [])].sort() : [];

describe("automatic backups", () => {
  it("backs up an own twin once per day and remembers the deadline across calls", async () => {
    makeDemo({ home, mode: "own" });
    await runAutomaticBackup({ home, now: day("2026-06-01") });
    const first = readAutomaticBackup(home);
    expect(first.lastSuccess).toBe(day("2026-06-01").toISOString());
    expect(first.error).toBeNull();
    expect(archives(first.destination)).toHaveLength(1);
    await runAutomaticBackup({ home, now: new Date("2026-06-02T11:59:59.000Z") });
    expect(archives(first.destination)).toHaveLength(1);
    await runAutomaticBackup({ home, now: day("2026-06-02") });
    expect(archives(first.destination)).toHaveLength(2);
    expect(readAutomaticBackup(home).lastSuccess).toBe(day("2026-06-02").toISOString());
  });

  it("does not automatically back up a mirror", async () => {
    makeDemo({ home, mode: "mirror" });
    await runAutomaticBackup({ home, now: day("2026-06-01") });
    await runAutomaticBackup({ home, now: day("2026-06-03") });
    const state = readAutomaticBackup(home);
    expect(state.lastSuccess).toBeNull();
    expect(archives(state.destination)).toEqual([]);
    const manual = await backup.makeBackup({ home, to: path.join(root, "owner-requested.sosia") });
    expect(fs.existsSync(manual.file)).toBe(true);
  });

  it("retains seven recent copies and the first copy of each month, leaving owner-made files untouched", async () => {
    makeDemo({ home, mode: "own" });
    const destination = path.join(root, "other-disk");
    fs.mkdirSync(destination);
    setAutomaticBackupDestination(home, destination);
    const manual = path.join(destination, "my-backup.sosia");
    await backup.makeBackup({ home, to: manual });
    const manualBytes = fs.readFileSync(manual);
    await runAutomaticBackup({ home, now: day("2026-05-01") });
    const may = readAutomaticBackup(home).lastFile!;
    const files: string[] = [];
    for (let n = 1; n <= 9; n++) {
      await runAutomaticBackup({ home, now: day(`2026-06-0${n}`) });
      files.push(readAutomaticBackup(home).lastFile!);
    }
    expect(fs.existsSync(may)).toBe(true);
    expect(fs.existsSync(files[0]!)).toBe(true);
    expect(fs.existsSync(files[1]!)).toBe(false);
    for (const file of files.slice(2)) expect(fs.existsSync(file)).toBe(true);
    expect(archives(destination)).toHaveLength(10);
    expect(fs.readFileSync(manual)).toEqual(manualBytes);
  });

  it("restores each successful backup in a throwaway folder before reporting success", async () => {
    makeDemo({ home, mode: "own" });
    const restore = vi.spyOn(backup, "restoreBackup");
    await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(restore).toHaveBeenCalledTimes(1);
    const restoredHome = restore.mock.calls[0]![0].home!;
    expect(restoredHome).not.toBe(home);
    expect(fs.existsSync(restoredHome)).toBe(false);
    expect(readAutomaticBackup(home).error).toBeNull();
    expect(readAutomaticBackup(home).lastSuccess).not.toBeNull();
  });

  it("rejects unequal restored counts without replacing the last good backup", async () => {
    makeDemo({ home, mode: "own" });
    await runAutomaticBackup({ home, now: day("2026-06-01") });
    const good = readAutomaticBackup(home);
    const bytes = fs.readFileSync(good.lastFile!);
    const restore = backup.restoreBackup;
    vi.spyOn(backup, "restoreBackup").mockImplementation(async options => {
      const result = await restore(options);
      const db = new DatabaseSync(path.join(options.home!, "twin.db"));
      try {
        const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>;
        const table = tables.find(({ name }) => Number((db.prepare(`SELECT COUNT(*) AS n FROM "${name.replaceAll('"', '""')}"`).get() as { n: number }).n) > 0)!;
        db.exec("PRAGMA foreign_keys = OFF");
        db.exec(`DELETE FROM "${table.name.replaceAll('"', '""')}"`);
      } finally { db.close(); }
      return result;
    });
    await runAutomaticBackup({ home, now: day("2026-06-02") });
    const failed = readAutomaticBackup(home);
    expect(failed.error).toEqual(expect.any(String));
    expect(failed.lastSuccess).toBe(good.lastSuccess);
    expect(failed.lastFile).toBe(good.lastFile);
    expect(fs.readFileSync(good.lastFile!)).toEqual(bytes);
  });

  it("shows a missing destination failure and keeps the last good copy", async () => {
    makeDemo({ home, mode: "own" });
    await runAutomaticBackup({ home, now: day("2026-06-01") });
    const good = readAutomaticBackup(home);
    const bytes = fs.readFileSync(good.lastFile!);
    const destination = path.join(root, "removable-disk");
    fs.mkdirSync(destination);
    setAutomaticBackupDestination(home, destination);
    fs.rmSync(destination, { recursive: true });
    await runAutomaticBackup({ home, now: day("2026-06-02") });
    const failed = readAutomaticBackup(home);
    expect(failed.destination).toBe(destination);
    expect(failed.error).toEqual(expect.any(String));
    expect(failed.lastSuccess).toBe(good.lastSuccess);
    expect(fs.readFileSync(good.lastFile!)).toEqual(bytes);
    expect(fs.existsSync(destination)).toBe(false);
  });

  it("shows a full disk failure and leaves the last good backup untouched", async () => {
    makeDemo({ home, mode: "own" });
    await runAutomaticBackup({ home, now: day("2026-06-01") });
    const good = readAutomaticBackup(home);
    const bytes = fs.readFileSync(good.lastFile!);
    const before = archives(good.destination);
    vi.spyOn(backup, "makeBackup").mockRejectedValueOnce(Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }));
    await runAutomaticBackup({ home, now: day("2026-06-02") });
    const failed = readAutomaticBackup(home);
    expect(failed.error).toEqual(expect.any(String));
    expect(failed.lastSuccess).toBe(good.lastSuccess);
    expect(failed.lastFile).toBe(good.lastFile);
    expect(archives(good.destination)).toEqual(before);
    expect(fs.readFileSync(good.lastFile!)).toEqual(bytes);
  });

  it("forgets a document from automatic backups kept under the twin folder", async () => {
    makeDemo({ home, mode: "own" });
    const marker = "zqAutoBackupForgotten7731xq";
    const document = await addFile(home, { name: "invented-notes.md", bytes: Buffer.from(`I fire pottery in the ${marker} kiln.`) });
    await runAutomaticBackup({ home, now: day("2026-06-01") });
    const state = readAutomaticBackup(home);
    expect(fs.readFileSync(state.lastFile!).includes(marker)).toBe(true);
    forget(home, `sosia:document/${document.id}`);
    for (const file of archives(state.destination)) {
      expect(fs.readFileSync(path.join(state.destination, file)).includes(marker)).toBe(false);
    }
  });
});

// Reviewer regressions: each fixture contains invented data only.
describe("automatic backup review regressions", () => {
  function seed(folder: string, dates: string[]) {
    fs.mkdirSync(folder, { recursive: true });
    const actual = path.join(folder, "Sosia backups"); fs.mkdirSync(actual, { recursive: true });
    const copies = dates.map(made => ({ made, file: path.join(actual, `automatic-${randomUUID()}.sosia`) }));
    for (const copy of copies) fs.writeFileSync(copy.file, "synthetic retained copy");
    fs.writeFileSync(path.join(home, "automatic-backup.json"), JSON.stringify({ destination: folder, lastSuccess: null, lastFile: null, error: null, attempted: null, copies }));
    return copies;
  }
  it("compares a valid but incomplete archive with the live source", async () => {
    makeDemo({ home, mode: "own" });
    const stale = path.join(root, "stale");
    makeDemo({ home: stale, mode: "own" });
    for (const folder of [home, stale]) {
      const db = new DatabaseSync(path.join(folder, "twin.db"));
      db.exec("CREATE TABLE verification_probe (value TEXT); INSERT INTO verification_probe VALUES ('invented')");
      if (folder === home) db.exec("INSERT INTO verification_probe VALUES ('second invented row')");
      db.close();
    }
    const make = backup.makeBackup;
    vi.spyOn(backup, "makeBackup").mockImplementation(options => make({ ...options, home: stale, alreadyLocked: false }));
    await expect(withLockAsync(home, "backup", () => makeVerifiedBackupLocked({ home, now: day("2026-06-01") }))).rejects.toThrow("counts did not match");
  });
  it("releases the source lock during restore and preserves a new destination", async () => {
    makeDemo({ home, mode: "own" });
    const next = path.join(root, "next"); fs.mkdirSync(next);
    const restore = backup.restoreBackup;
    vi.spyOn(backup, "restoreBackup").mockImplementation(async options => {
      setAutomaticBackupDestination(home, next);
      return restore(options);
    });
    const state = await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(state.destination).toBe(next);
    expect(state.lastSuccess).toBeNull();
  });
  it.each(["chosen", "chosen ancestor", "default", "default ancestor"])("rejects a linked %s folder", async kind => {
    makeDemo({ home, mode: "own" });
    const outside = path.join(root, "outside"); fs.mkdirSync(outside);
    const linked = kind.startsWith("default") ? path.join(home, "backups", ...(kind === "default" ? ["automatic"] : [])) : path.join(root, "linked");
    fs.mkdirSync(path.dirname(linked), { recursive: true });
    fs.symlinkSync(outside, linked, "dir");
    if (kind === "chosen ancestor") fs.mkdirSync(path.join(outside, "nested"));
    if (kind.startsWith("chosen")) expect(() => setAutomaticBackupDestination(home, kind === "chosen" ? linked : path.join(linked, "nested"))).toThrow();
    else expect((await runAutomaticBackup({ home, now: day("2026-06-01") })).lastSuccess).toBeNull();
    expect(archives(outside)).toEqual([]);
  });
  it("keeps the first existing monthly copy in each destination", async () => {
    makeDemo({ home, mode: "own" });
    const old = path.join(root, "old");
    const oldCopies = seed(old, [day("2026-06-01").toISOString()]);
    const next = path.join(root, "next");
    const copies = seed(next, Array.from({ length: 8 }, (_, n) => day(`2026-06-${String(n + 8).padStart(2, "0")}`).toISOString()));
    const stateFile = path.join(home, "automatic-backup.json");
    const state = JSON.parse(fs.readFileSync(stateFile, "utf8")); state.copies.unshift(...oldCopies);
    fs.writeFileSync(stateFile, JSON.stringify(state));
    await runAutomaticBackup({ home, now: day("2026-06-16") });
    expect(fs.existsSync(copies[0]!.file)).toBe(true);
  });
  it("does not let missing copies occupy monthly or recent-day slots", async () => {
    makeDemo({ home, mode: "own" });
    const copies = seed(path.join(root, "disk"), Array.from({ length: 9 }, (_, n) => day(`2026-06-0${n + 1}`).toISOString()));
    fs.unlinkSync(copies[0]!.file); fs.unlinkSync(copies[8]!.file);
    await runAutomaticBackup({ home, now: day("2026-06-10") });
    expect(fs.existsSync(copies[1]!.file)).toBe(true);
    expect(fs.existsSync(copies[2]!.file)).toBe(true);
  });
  it("retains seven distinct local days rather than seven files or UTC days", async () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    makeDemo({ home, mode: "own" });
    const dates = ["2026-06-01T12:00:00Z", ...Array.from({ length: 6 }, (_, n) => `2026-06-0${n + 3}T12:00:00Z`), "2026-06-09T01:00:00Z"];
    const copies = seed(path.join(root, "disk"), dates);
    await runAutomaticBackup({ home, now: day("2026-06-09") });
    expect(fs.existsSync(copies[1]!.file)).toBe(true);
  });
  it("uses local calendar months for monthly retention", async () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    makeDemo({ home, mode: "own" });
    const dates = ["2026-06-01T01:00:00Z", ...Array.from({ length: 9 }, (_, n) => day(`2026-06-0${n + 1}`).toISOString())];
    const copies = seed(path.join(root, "disk"), dates);
    await runAutomaticBackup({ home, now: day("2026-06-10") });
    expect(fs.existsSync(copies[0]!.file)).toBe(true);
    expect(fs.existsSync(copies[1]!.file)).toBe(true);
  });
  it("backs up after the clock moves behind either success or failed attempt", async () => {
    makeDemo({ home, mode: "own" });
    await runAutomaticBackup({ home, now: day("2027-01-10") });
    expect((await runAutomaticBackup({ home, now: day("2026-12-30") })).lastSuccess).toBe(day("2026-12-30").toISOString());
    vi.spyOn(backup, "makeBackup").mockRejectedValueOnce(new Error("synthetic full disk"));
    await runAutomaticBackup({ home, now: day("2027-01-12") });
    expect((await runAutomaticBackup({ home, now: day("2026-12-31") })).lastSuccess).toBe(day("2026-12-31").toISOString());
  });
  it("does not publish or prune after cancellation during restore", async () => {
    makeDemo({ home, mode: "own" });
    await runAutomaticBackup({ home, now: day("2026-06-01") });
    const good = readAutomaticBackup(home);
    const before = archives(good.destination);
    const abort = new AbortController();
    const restore = backup.restoreBackup;
    vi.spyOn(backup, "restoreBackup").mockImplementation(async options => { const result = await restore(options); abort.abort(); return result; });
    await runAutomaticBackup({ home, now: day("2026-06-02"), signal: abort.signal });
    expect(readAutomaticBackup(home).lastSuccess).toBe(good.lastSuccess);
    expect(archives(good.destination)).toEqual(before);
    expect(fs.readdirSync(home).some(name => name.startsWith(".backup-check"))).toBe(false);
  });
  it("refuses forgetting during unlocked restore, then scrubs the published document", async () => {
    makeDemo({ home, mode: "own" });
    const document = await addFile(home, { name: "invented.md", bytes: Buffer.from("I fire pottery in an invented kiln.") });
    const restore = backup.restoreBackup;
    vi.spyOn(backup, "restoreBackup").mockImplementation(async options => { const result = await restore(options); expect(() => forget(home, `sosia:document/${document.id}`)).toThrow(BusyError); return result; });
    const state = await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(state.lastSuccess).not.toBeNull();
    expect(fs.readFileSync(state.lastFile!).includes("invented kiln")).toBe(true);
    forget(home, `sosia:document/${document.id}`);
    expect(fs.readFileSync(state.lastFile!).includes("invented kiln")).toBe(false);
  });
  it("refuses forgetting writing during restore, then scrubs the published writing", async () => {
    makeDemo({ home, mode: "own" });
    const writing = openWriting(home);
    addWriting(writing, { source: SOSIA_CHAT, id: "invented-chat/0", kind: "chat", writtenAt: "2026-06-01", text: "I describe an invented zqWritingForgot7731xq pottery kiln in this invented chat.", thread: "invented-chat" });
    const piece = listWriting(writing)[0]!;
    writing.close();
    const restore = backup.restoreBackup;
    vi.spyOn(backup, "restoreBackup").mockImplementation(async options => {
      const result = await restore(options);
      expect(() => forget(home, piece.link)).toThrow(BusyError);
      return result;
    });
    const state = await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(state.lastSuccess).not.toBeNull();
    expect(fs.readFileSync(state.lastFile!).includes("zqWritingForgot7731xq")).toBe(true);
    forget(home, piece.link);
    expect(fs.readFileSync(state.lastFile!).includes("zqWritingForgot7731xq")).toBe(false);
  });
  it("rejects a same-count source change during restore", async () => {
    makeDemo({ home, mode: "own" });
    const db = new DatabaseSync(path.join(home, "twin.db"));
    db.exec("CREATE TABLE verification_probe (value TEXT); INSERT INTO verification_probe VALUES ('before')"); db.close();
    const restore = backup.restoreBackup;
    vi.spyOn(backup, "restoreBackup").mockImplementation(async options => {
      const result = await restore(options);
      const changed = new DatabaseSync(path.join(home, "twin.db"));
      changed.exec("UPDATE verification_probe SET value = 'after'"); changed.close();
      return result;
    });
    expect((await runAutomaticBackup({ home, now: day("2026-06-01") })).lastSuccess).toBeNull();
  });
  it("revalidates a destination swapped during transfer before publication or cleanup", async () => {
    makeDemo({ home, mode: "own" });
    const folder = path.join(root, "disk"), moved = path.join(root, "moved"), elsewhere = path.join(root, "elsewhere");
    fs.mkdirSync(folder); fs.mkdirSync(elsewhere); setAutomaticBackupDestination(home, folder);
    const copy = fs.promises.copyFile;
    let sentinel = "";
    vi.spyOn(fs.promises, "copyFile").mockImplementation(async (from, to, mode) => {
      await copy(from, to, mode);
      fs.renameSync(folder, moved); fs.symlinkSync(elsewhere, folder, "dir");
      sentinel = path.join(elsewhere, path.basename(String(to)));
      fs.writeFileSync(sentinel, "keep this unrelated file");
    });
    const state = await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(state.lastSuccess).toBeNull();
    expect(fs.readFileSync(sentinel, "utf8")).toBe("keep this unrelated file");
    expect(archives(elsewhere)).toEqual([]);
  });
  it.each(["capture", "transfer"])("cancels after asynchronous %s without publishing", async stage => {
    makeDemo({ home, mode: "own" });
    await runAutomaticBackup({ home, now: day("2026-06-01") });
    const good = readAutomaticBackup(home), before = archives(good.destination);
    const abort = new AbortController();
    if (stage === "capture") {
      const make = backup.makeBackup;
      vi.spyOn(backup, "makeBackup").mockImplementation(async options => { const result = await make(options); abort.abort(); return result; });
    } else {
      const copy = fs.promises.copyFile;
      vi.spyOn(fs.promises, "copyFile").mockImplementation(async (...args) => { await copy(...args); abort.abort(); });
    }
    await runAutomaticBackup({ home, now: day("2026-06-02"), signal: abort.signal });
    expect(readAutomaticBackup(home).lastSuccess).toBe(good.lastSuccess);
    expect(archives(good.destination)).toEqual(before);
    expect(fs.readdirSync(home).some(name => name.startsWith(".backup-check"))).toBe(false);
  });

});


describe("second-review regressions", () => {
  it("never prunes the new copy after clock rollback or lets future copies take slots", async () => {
    makeDemo({ home, mode: "own" });
    for (let n = 1; n <= 7; n++) await runAutomaticBackup({ home, now: day(`2027-01-0${n}`) });
    await runAutomaticBackup({ home, now: day("2026-12-30") });
    const newest = await runAutomaticBackup({ home, now: day("2026-12-31") });
    expect(fs.existsSync(newest.lastFile!)).toBe(true);
    const recent: string[] = [];
    for (let n = 2; n <= 9; n++) recent.push((await runAutomaticBackup({ home, now: day(`2026-12-0${n}`) })).lastFile!);
    for (const file of recent.slice(-7)) expect(fs.existsSync(file)).toBe(true);
  });
  it("accepts an unchanged 0755 parent and writes into a private child with private files", async () => {
    makeDemo({ home, mode: "own" });
    const folder = path.join(root, "normal"); fs.mkdirSync(folder, { mode: 0o755 }); fs.chmodSync(folder, 0o755);
    setAutomaticBackupDestination(home, folder);
    const state = await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(state.destination).toBe(folder);
    expect(path.dirname(state.lastFile!)).toBe(path.join(folder, "Sosia backups"));
    expect(fs.statSync(folder).mode & 0o777).toBe(0o755);
    expect(fs.statSync(path.dirname(state.lastFile!)).mode & 0o777).toBe(0o700);
    expect(fs.statSync(state.lastFile!).mode & 0o777).toBe(0o600);
  });
  it("rejects nonsticky folders writable by others without changing their rights", () => {
    makeDemo({ home, mode: "own" });
    const folder = path.join(root, "shared"); fs.mkdirSync(folder); fs.chmodSync(folder, 0o777);
    expect(() => setAutomaticBackupDestination(home, folder)).toThrow();
    expect(fs.statSync(folder).mode & 0o777).toBe(0o777);
  });
  it("retries publication lock contention next tick without a disk error", async () => {
    makeDemo({ home, mode: "own" });
    const copy = fs.promises.copyFile;
    let release: (() => void) | undefined;
    vi.spyOn(fs.promises, "copyFile").mockImplementationOnce(async (...args) => { await copy(...args); release = takeLock(home, "record"); });
    const first = await runAutomaticBackup({ home, now: day("2026-06-01") });
    release!();
    expect(first.error).toBeNull();
    const next = await runAutomaticBackup({ home, now: new Date("2026-06-01T12:01:00Z") });
    expect(next.lastSuccess).toBe("2026-06-01T12:01:00.000Z");
  });
  it("retries source changes without an error and holds the lock after three conflicts", async () => {
    makeDemo({ home, mode: "own" });
    const restore = backup.restoreBackup;
    let conflicts = 0, locked = false;
    vi.spyOn(backup, "restoreBackup").mockImplementation(async options => {
      const result = await restore(options);
      if (lockHolder(home)) locked = true;
      else { fs.writeFileSync(path.join(home, "theme"), `invented-${++conflicts}`); }
      return result;
    });
    for (let n = 0; n < 3; n++) {
      const state = await runAutomaticBackup({ home, now: new Date(`2026-06-01T12:0${n}:00Z`) });
      expect(state.error).toBeNull(); expect(state.lastSuccess).toBeNull();
    }
    const state = await runAutomaticBackup({ home, now: new Date("2026-06-01T12:03:00Z") });
    expect(conflicts).toBe(3); expect(locked).toBe(true);
    expect(state.lastSuccess).toBe("2026-06-01T12:03:00.000Z");
  });
  it("refuses linked switch backup folders before writing outside home", async () => {
    makeDemo({ home, mode: "own" });
    const elsewhere = path.join(root, "elsewhere"); fs.mkdirSync(elsewhere);
    fs.symlinkSync(elsewhere, path.join(home, "backups"), "dir");
    await expect(withLockAsync(home, "switch", () => makeVerifiedBackupLocked({ home }))).rejects.toThrow();
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });
  it("backs up a home reached through a linked ancestor", async () => {
    makeDemo({ home, mode: "own" });
    const link = path.join(root, "linked-parent"); fs.symlinkSync(root, link, "dir");
    const state = await runAutomaticBackup({ home: path.join(link, "home"), now: day("2026-06-01") });
    expect(state.error).toBeNull(); expect(state.lastSuccess).not.toBeNull();
  });
  it("accepts sticky shared parents without changing their mode", () => {
    makeDemo({ home, mode: "own" });
    const folder = path.join(root, "sticky"); fs.mkdirSync(folder); fs.chmodSync(folder, 0o1777);
    expect(setAutomaticBackupDestination(home, folder).destination).toBe(folder);
    expect(fs.statSync(folder).mode & 0o7777).toBe(0o1777);
  });
  it("warns for a recognized permissionless disk, but rejects an unknown privacy failure", async () => {
    makeDemo({ home, mode: "own" });
    const folder = path.join(root, "portable"); fs.mkdirSync(folder); fs.chmodSync(folder, 0o777);
    const disk = vi.spyOn(privacy, "backupDiskHasNoPermissions").mockReturnValue(true);
    setAutomaticBackupDestination(home, folder);
    const state = await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(state.warning).toBe(privacy.BACKUP_PRIVACY_WARNING);
    expect(state.lastSuccess).not.toBeNull();
    disk.mockReturnValue(false);
    const strict = path.join(root, "strict"); fs.mkdirSync(strict);
    vi.spyOn(fs, "chmodSync").mockImplementation(() => { throw new Error("synthetic permissions failure"); });
    expect(() => setAutomaticBackupDestination(home, strict)).toThrow("synthetic permissions failure");
  });
  it("rejects linked or foreign-owned private children before changing rights", () => {
    makeDemo({ home, mode: "own" });
    const folder = path.join(root, "chosen"), elsewhere = path.join(root, "elsewhere"); fs.mkdirSync(folder); fs.mkdirSync(elsewhere);
    const child = path.join(folder, "Sosia backups"); fs.symlinkSync(elsewhere, child, "dir");
    expect(() => setAutomaticBackupDestination(home, folder)).toThrow();
    fs.unlinkSync(child); fs.mkdirSync(child);
    const lstat = fs.lstatSync;
    vi.spyOn(fs, "lstatSync").mockImplementation((file, options) => {
      const stat = lstat(file, options as undefined);
      if (String(file) === child) Object.defineProperty(stat, "uid", { value: process.getuid!() + 1 });
      return stat;
    });
    const chmod = vi.spyOn(fs, "chmodSync");
    expect(() => setAutomaticBackupDestination(home, folder)).toThrow("own backup folder");
    expect(chmod).not.toHaveBeenCalled();
  });
  it("recognizes only explicit filesystem capabilities", () => {
    const statfs = fs.statfsSync;
    vi.spyOn(fs, "statfsSync").mockImplementation(folder => ({ ...statfs(folder), type: 0x2011bab0 }));
    expect(privacy.backupDiskHasNoPermissions(root, "linux")).toBe(true);
    vi.spyOn(childProcess, "execFileSync").mockImplementation(command => {
      if (command === "/bin/df") return "Filesystem 512-blocks Used Available Capacity Mounted on\n/dev/disk9 100 50 50 50% /invented\n";
      return "<key>FilesystemType</key><string>exfat</string>";
    });
    expect(privacy.backupDiskHasNoPermissions(root, "darwin")).toBe(true);
    vi.mocked(childProcess.execFileSync).mockImplementation(() => { throw new Error("probe unavailable"); });
    expect(privacy.backupDiskHasNoPermissions(root, "darwin")).toBe(false);
  });
  it("keeps working with an existing default destination saved under a linked home ancestor", async () => {
    makeDemo({ home, mode: "own" });
    const link = path.join(root, "linked-parent"); fs.symlinkSync(root, link, "dir");
    const aliased = path.join(link, "home");
    fs.writeFileSync(path.join(home, "automatic-backup.json"), JSON.stringify({ destination: path.join(aliased, "backups", "automatic"), copies: [] }));
    const state = await runAutomaticBackup({ home: aliased, now: day("2026-06-01") });
    expect(state.error).toBeNull(); expect(state.lastSuccess).not.toBeNull();
  });

  it("accepts read-only Windows parent ACLs and refuses other-user write access", () => {
    vi.stubEnv("SystemRoot", root);
    const exec = vi.spyOn(childProcess, "execFileSync");
    const acl = (rights: number) => JSON.stringify({ user: "S-1-5-21-100", rules: [{ sid: "S-1-5-32-545", allow: true, rights }] });
    exec.mockReturnValue(acl(0x1200a9)); // ReadAndExecute + Synchronize.
    expect(() => privacy.checkBackupParent(root, false, "win32")).not.toThrow();
    exec.mockReturnValue(acl(0x1200ab)); // Also CreateFiles.
    expect(() => privacy.checkBackupParent(root, false, "win32")).toThrow("other users");
    for (const rights of [0x40000000, 0x10000000]) {
      exec.mockReturnValue(acl(rights));
      expect(() => privacy.checkBackupParent(root, false, "win32")).toThrow("other users");
    }
    exec.mockReturnValue(acl(0x80000000));
    expect(() => privacy.checkBackupParent(root, false, "win32")).not.toThrow();
    exec.mockReturnValue("exFAT");
    expect(privacy.backupDiskHasNoPermissions(root, "win32")).toBe(true);
    exec.mockReturnValue("NTFS");
    expect(privacy.backupDiskHasNoPermissions(root, "win32")).toBe(false);
  });
  it("does not write switch backup candidates through a folder replaced during capture", async () => {
    makeDemo({ home, mode: "own" });
    const folder = path.join(home, "backups"), moved = path.join(home, "moved-backups"), outside = path.join(root, "outside");
    fs.mkdirSync(folder); fs.mkdirSync(outside);
    const make = backup.makeBackup;
    vi.spyOn(backup, "makeBackup").mockImplementation(async options => {
      fs.renameSync(folder, moved); fs.symlinkSync(outside, folder, "dir");
      return make(options);
    });
    await expect(withLockAsync(home, "switch", () => makeVerifiedBackupLocked({ home }))).rejects.toThrow();
    expect(fs.readdirSync(outside)).toEqual([]);
  });

});

describe("third-review regressions", () => {
  it("cleans dead-process scratch and validated destination parts before making a backup", async () => {
    makeDemo({ home, mode: "own" });
    const scratch = path.join(home, `.backup-check.part-2147483647-${randomUUID()}`);
    fs.mkdirSync(scratch); fs.writeFileSync(path.join(scratch, "plain-copy"), "invented private document");
    const selected = path.join(root, "disk"); fs.mkdirSync(selected); setAutomaticBackupDestination(home, selected);
    const folder = path.join(selected, "Sosia backups");
    const part = path.join(folder, `automatic-${randomUUID()}.sosia.part-2147483647-${randomUUID()}`);
    fs.writeFileSync(part, "invented archive fragment");
    const manual = path.join(folder, "owner.sosia.part-2147483647-unrecognized"); fs.writeFileSync(manual, "keep");
    const restore = vi.spyOn(backup, "restoreBackup");
    const copy = vi.spyOn(fs.promises, "copyFile");
    await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(fs.existsSync(scratch)).toBe(false); expect(fs.existsSync(part)).toBe(false);
    expect(fs.readFileSync(manual, "utf8")).toBe("keep");
    expect(path.basename(path.dirname(restore.mock.calls[0]![0].home))).toMatch(new RegExp(`^\\.backup-check\\.part-${process.pid}-[0-9a-f-]{36}$`));
    expect(String(copy.mock.calls[0]![1])).toMatch(new RegExp(`\\.part-${process.pid}-[0-9a-f-]{36}$`));
  });
  it("discards a candidate when the chosen destination changes and keeps the new warning", async () => {
    makeDemo({ home, mode: "own" });
    const next = path.join(root, "portable"); fs.mkdirSync(next);
    const old = readAutomaticBackup(home).destination;
    const restore = backup.restoreBackup;
    vi.spyOn(backup, "restoreBackup").mockImplementationOnce(async options => {
      const result = await restore(options);
      vi.spyOn(privacy, "backupDiskHasNoPermissions").mockReturnValue(true);
      setAutomaticBackupDestination(home, next);
      return result;
    });
    const first = await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(first.destination).toBe(next); expect(first.warning).toBe(privacy.BACKUP_PRIVACY_WARNING);
    expect(first.lastSuccess).toBeNull(); expect(archives(old)).toEqual([]);
    const second = await runAutomaticBackup({ home, now: new Date("2026-06-01T12:01:00Z") });
    expect(second.lastSuccess).toBe("2026-06-01T12:01:00.000Z");
    expect(path.dirname(second.lastFile!)).toBe(path.join(next, "Sosia backups"));
  });
  it.each([0, 1000])("discards a candidate when another process published %i ms after this run began", async offset => {
    makeDemo({ home, mode: "own" });
    const now = day("2026-06-01"), stateFile = path.join(home, "automatic-backup.json");
    let winner = "", saved = "";
    const restore = backup.restoreBackup;
    vi.spyOn(backup, "restoreBackup").mockImplementationOnce(async options => {
      const result = await restore(options);
      winner = path.join(readAutomaticBackup(home).destination, `automatic-${randomUUID()}.sosia`);
      await backup.makeBackup({ home, to: winner });
      saved = JSON.stringify({ ...readAutomaticBackup(home), lastSuccess: new Date(now.getTime() + offset).toISOString(), lastFile: winner, attempted: null, copies: [{ file: winner, made: new Date(now.getTime() + offset).toISOString() }] });
      fs.writeFileSync(stateFile, saved);
      return result;
    });
    const state = await runAutomaticBackup({ home, now });
    expect(state.lastFile).toBe(winner);
    expect(fs.readFileSync(stateFile, "utf8")).toBe(saved);
    expect(archives(state.destination)).toEqual([path.basename(winner)]);
  });
  it("keeps a saved disk error across a source-conflict retry until success", async () => {
    makeDemo({ home, mode: "own" });
    const stateFile = path.join(home, "automatic-backup.json");
    fs.writeFileSync(stateFile, JSON.stringify({ ...readAutomaticBackup(home), error: "saved disk fault", attempted: "2026-06-01T10:00:00Z", copies: [] }));
    expect(setAutomaticBackupDestination(home, readAutomaticBackup(home).destination).error).toBe("saved disk fault");
    const restore = backup.restoreBackup;
    vi.spyOn(backup, "restoreBackup").mockImplementationOnce(async options => {
      const result = await restore(options); fs.writeFileSync(path.join(home, "theme"), "dark"); return result;
    });
    expect((await runAutomaticBackup({ home, now: day("2026-06-01") })).error).toBe("saved disk fault");
    const success = await runAutomaticBackup({ home, now: new Date("2026-06-01T12:01:00Z") });
    expect(success.error).toBeNull(); expect(success.lastSuccess).not.toBeNull();
  });
  it("syncs the copied archive and destination before saving success", async () => {
    makeDemo({ home, mode: "own" });
    const events: string[] = [];
    const copy = fs.promises.copyFile, rename = fs.renameSync, sync = fs.fsyncSync;
    let transferred = false;
    vi.spyOn(fs.promises, "copyFile").mockImplementation(async (...args) => { await copy(...args); transferred = true; });
    vi.spyOn(fs, "fsyncSync").mockImplementation(fd => { if (transferred) events.push(fs.fstatSync(fd).isDirectory() ? "directory synced" : "file synced"); sync(fd); });
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (transferred && String(to).endsWith(".sosia")) events.push("archive renamed");
      if (transferred && String(to).endsWith("automatic-backup.json")) events.push("success saved");
      rename(from, to);
    });
    await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(events).toEqual(["file synced", "archive renamed", "directory synced", "success saved"]);
  });
  it("keeps the last good copy and reports a real destination fsync error", async () => {
    makeDemo({ home, mode: "own" });
    const good = await runAutomaticBackup({ home, now: day("2026-06-01") });
    const bytes = fs.readFileSync(good.lastFile!);
    const copy = fs.promises.copyFile, sync = fs.fsyncSync;
    let transferred = false;
    vi.spyOn(fs.promises, "copyFile").mockImplementation(async (...args) => { await copy(...args); transferred = true; });
    vi.spyOn(fs, "fsyncSync").mockImplementation(fd => {
      if (transferred && fs.fstatSync(fd).isDirectory()) throw Object.assign(new Error("synthetic EIO"), { code: "EIO" });
      sync(fd);
    });
    const failed = await runAutomaticBackup({ home, now: day("2026-06-02") });
    expect(failed.lastSuccess).toBe(good.lastSuccess); expect(failed.lastFile).toBe(good.lastFile);
    expect(failed.error).toEqual(expect.any(String)); expect(fs.readFileSync(good.lastFile!)).toEqual(bytes);
  });

});
