// rt-14: only synthetic demo twins, always in disposable folders.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as backup from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { forget } from "../forget.ts";
import { addFile } from "../record.ts";
import { readAutomaticBackup, runAutomaticBackup, setAutomaticBackupDestination } from "../automatic-backup.ts";

let root: string;
let home: string;
const day = (date: string) => new Date(`${date}T12:00:00.000Z`);
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-auto-backup-"));
  home = path.join(root, "home");
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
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
