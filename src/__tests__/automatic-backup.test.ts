// rt-14: only synthetic demo twins, always in disposable folders.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as backup from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { addWriting, listWriting, openWriting, SOSIA_CHAT } from "../writing.ts";
import { withLockAsync } from "../lock.ts";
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
const archives = (folder: string) => fs.existsSync(folder) ? fs.readdirSync(folder).filter(name => name.endsWith(".sosia")).sort() : [];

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
    fs.rmdirSync(destination);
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
    const copies = dates.map(made => ({ made, file: path.join(folder, `automatic-${randomUUID()}.sosia`) }));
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
    expect(state.lastSuccess).not.toBeNull();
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
  it("does not republish data forgotten during the unlocked restore", async () => {
    makeDemo({ home, mode: "own" });
    const document = await addFile(home, { name: "invented.md", bytes: Buffer.from("I fire pottery in an invented kiln.") });
    const restore = backup.restoreBackup;
    vi.spyOn(backup, "restoreBackup").mockImplementation(async options => { const result = await restore(options); forget(home, `sosia:document/${document.id}`); return result; });
    const state = await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(state.lastSuccess).toBeNull();
    expect(archives(state.destination)).toEqual([]);
  });
  it("does not republish writing forgotten without changing twin.db", async () => {
    makeDemo({ home, mode: "own" });
    const writing = openWriting(home);
    addWriting(writing, { source: SOSIA_CHAT, id: "invented-chat/0", kind: "chat", writtenAt: "2026-06-01", text: "I describe an invented pottery kiln in this invented chat.", thread: "invented-chat" });
    const piece = listWriting(writing)[0]!;
    writing.close();
    const restore = backup.restoreBackup;
    let forgotten = false;
    vi.spyOn(backup, "restoreBackup").mockImplementation(async options => {
      const result = await restore(options);
      forget(home, piece.link); forgotten = true;
      return result;
    });
    const state = await runAutomaticBackup({ home, now: day("2026-06-01") });
    expect(forgotten).toBe(true);
    expect(state.lastSuccess).toBeNull();
    expect(archives(state.destination)).toEqual([]);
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
