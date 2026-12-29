// A backup and the neighbours (ap-10 with ap-07): the programs the owner let in
// move with the twin, the owner's own token never does. Every twin, name and
// token here is made up; each test makes its own folders.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { KEPT, LEFT_OUT, makeBackup, RESTORE_NOT_FINISHED, restoreBackup, unfinishedRestores } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { takeLock } from "../lock.ts";
import { addNeighbour, changeNeighbour, isOwnerToken, NEIGHBOURS_APPLICATION_ID, NEIGHBOURS_FORMAT, neighboursPath, neighboursView, openNeighbours, ownerToken, setNames, whoAsks } from "../neighbours.ts";

let root: string;
let home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-backup-nb-"));
  home = path.join(root, "home");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** A demo twin with names on (so an owner token is there), one neighbour on and one switched off. */
function twinWithNeighbours(at: string): { owner: string; shop: string; ledger: string } {
  makeDemo({ home: at });
  const db = openNeighbours(at);
  try {
    setNames(db, true);
    const shop = addNeighbour(db, { name: "Made-up Shop", reads: ["find", "open", "status"] });
    const ledger = addNeighbour(db, { name: "Made-up Ledger", reads: ["prove"] });
    changeNeighbour(db, ledger.neighbour.id, { on: false });
    return { owner: ownerToken(at)!, shop: shop.token, ledger: ledger.token };
  } finally {
    db.close();
  }
}

describe("a backup and the neighbours", () => {
  it("never holds the owner token, not even in freed pages", async () => {
    const { owner } = twinWithNeighbours(home);
    expect(owner).toBeTruthy();
    expect(fs.readFileSync(neighboursPath(home)).includes(owner)).toBe(true);
    const made = await makeBackup({ home, to: path.join(root, "out.sosia") });
    const bytes = fs.readFileSync(made.file);
    expect(bytes.includes(owner)).toBe(false);
    expect(bytes.includes(Buffer.from(owner, "utf8").toString("hex"))).toBe(false);
    // The neighbours file went in, cleaned: no file was skipped for it.
    expect(made.skipped).toEqual([]);
    const db = new DatabaseSync(made.file, { readOnly: true });
    try {
      const row = db.prepare("SELECT data FROM files WHERE path = 'neighbours.db'").get() as { data: Uint8Array };
      const copy = path.join(root, "copy.db");
      fs.writeFileSync(copy, row.data);
      const nb = new DatabaseSync(copy, { readOnly: true });
      try {
        expect((nb.prepare("SELECT value FROM settings WHERE key = 'owner_token'").get() as unknown) ?? null).toBeNull();
        expect(nb.prepare("SELECT value FROM settings WHERE key = 'names'").get()).toEqual({ value: "1" });
        expect(Number((nb.prepare("PRAGMA application_id").get() as { application_id: number }).application_id)).toBe(NEIGHBOURS_APPLICATION_ID);
        expect(Number((nb.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)).toBe(NEIGHBOURS_FORMAT);
        expect(Number((nb.prepare("PRAGMA freelist_count").get() as { freelist_count: number }).freelist_count)).toBe(0);
      } finally {
        nb.close();
      }
    } finally {
      db.close();
    }
    // The twin's own file is untouched: the owner's chat still works here.
    expect(ownerToken(home)).toBe(owner);
  });

  it("names what it leaves out and what it keeps", async () => {
    twinWithNeighbours(home);
    const made = await makeBackup({ home, to: path.join(root, "out.sosia") });
    expect(LEFT_OUT.map((item) => item.what)).toContain("the owner token");
    expect(KEPT.map((item) => item.what)).toContain("neighbours.db");
    expect(made.kept).toEqual(KEPT);
  });

  it("after a restore, the old owner token is refused, a new one is made, and each neighbour gets what it got before", async () => {
    const { owner, shop, ledger } = twinWithNeighbours(home);
    const before = { shop: whoAsks(home, "Made-up Shop", shop), ledger: whoAsks(home, "Made-up Ledger", ledger), view: neighboursView(home) };
    const made = await makeBackup({ home, to: path.join(root, "out.sosia") });
    const elsewhere = path.join(root, "elsewhere");
    const report = await restoreBackup({ file: made.file, home: elsewhere });
    expect(report.newOwnerToken).toBe(true);
    expect(isOwnerToken(elsewhere, owner)).toBe(false);
    const fresh = ownerToken(elsewhere);
    expect(fresh).toBeTruthy();
    expect(fresh).not.toBe(owner);
    expect(isOwnerToken(elsewhere, fresh!)).toBe(true);
    expect(whoAsks(elsewhere, "Made-up Shop", shop)).toEqual(before.shop);
    expect(whoAsks(elsewhere, "Made-up Ledger", ledger)).toEqual(before.ledger);
    expect(neighboursView(elsewhere)).toEqual(before.view);
    expect(whoAsks(elsewhere, "Made-up Shop", owner)).toEqual({ ok: false, why: "unknown", say: expect.any(String) });
  });

  it("with names off, a restore makes no owner token", async () => {
    makeDemo({ home });
    const db = openNeighbours(home);
    addNeighbour(db, { name: "Made-up Shop", reads: ["find"] });
    db.close();
    const made = await makeBackup({ home, to: path.join(root, "out.sosia") });
    const elsewhere = path.join(root, "elsewhere");
    const report = await restoreBackup({ file: made.file, home: elsewhere });
    expect(report.newOwnerToken).toBe(false);
    expect(ownerToken(elsewhere)).toBeNull();
  });
});

describe("a restore that was stopped half way", () => {
  it("leaves a note beside the old twin, which the next start finds and tells in plain words; nothing is deleted", async () => {
    twinWithNeighbours(home);
    const made = await makeBackup({ home, to: path.join(root, "out.sosia") });
    // Killed in the swap: the old twin is aside with its note, the new one only partly in.
    const aside = path.join(root, "home.before-restore-2026-01-02T03-04-05Z");
    fs.mkdirSync(aside);
    fs.writeFileSync(path.join(aside, RESTORE_NOT_FINISHED), "made-up note\n");
    fs.renameSync(path.join(home, "twin.db"), path.join(aside, "twin.db"));
    const left = fs.readdirSync(root).sort();
    const found = unfinishedRestores(home);
    expect(found).toHaveLength(1);
    expect(found[0]!.folder).toBe(aside);
    expect(found[0]!.say).toContain(aside);
    expect(found[0]!.say).toMatch(/safe/);
    expect(found[0]!.say).toMatch(/nothing was deleted/i);
    // Asking twice changes nothing and deletes nothing.
    unfinishedRestores(home);
    expect(fs.readdirSync(root).sort()).toEqual(left);
    expect(fs.existsSync(path.join(aside, "twin.db"))).toBe(true);
    expect(fs.existsSync(made.file)).toBe(true);
  });

  it("a restore that finished leaves no note", async () => {
    twinWithNeighbours(home);
    const made = await makeBackup({ home, to: path.join(root, "out.sosia") });
    const report = await restoreBackup({ file: made.file, home, replace: true });
    expect(report.aside).toBeTruthy();
    expect(fs.existsSync(path.join(root, report.aside!, RESTORE_NOT_FINISHED))).toBe(false);
    expect(unfinishedRestores(home)).toEqual([]);
  });

  it("a restore that fails in the swap puts the twin back and leaves no note", async () => {
    twinWithNeighbours(home);
    const made = await makeBackup({ home, to: path.join(root, "out.sosia") });
    const report = restoreBackup({ file: made.file, home, replace: true, midSwap: () => { throw new Error("made-up failure"); } });
    await expect(report).rejects.toThrow("made-up failure");
    expect(fs.existsSync(path.join(home, "twin.db"))).toBe(true);
    expect(unfinishedRestores(home)).toEqual([]);
    expect(fs.readdirSync(root).filter((name) => name.includes("before-restore"))).toEqual([]);
  });

  it("is told on the command line's next start, on stderr, and not to sosia mcp's caller", () => {
    makeDemo({ home });
    const aside = path.join(root, "home.before-restore-2026-01-02T03-04-05Z");
    fs.mkdirSync(aside);
    fs.writeFileSync(path.join(aside, RESTORE_NOT_FINISHED), "made-up note\n");
    const cli = path.resolve(import.meta.dirname, "..", "cli.ts");
    const run = spawnSync(process.execPath, [cli, "status", "--home", home], { encoding: "utf8", env: { ...process.env, SOSIA_HOME: path.join(root, "not-this-one"), XDG_DATA_HOME: path.join(root, "data") } });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stderr).toContain(`safe, whole, in ${aside}`);
    expect(run.stdout).not.toContain("before-restore");
    expect(fs.existsSync(path.join(aside, RESTORE_NOT_FINISHED))).toBe(true);
  });

  it("is not told while a restore runs", () => {
    makeDemo({ home });
    const aside = path.join(root, "home.before-restore-2026-01-02T03-04-05Z");
    fs.mkdirSync(aside);
    fs.writeFileSync(path.join(aside, RESTORE_NOT_FINISHED), "made-up note\n");
    const release = takeLock(home, "restore");
    try {
      expect(unfinishedRestores(home)).toEqual([]);
    } finally {
      release();
    }
    expect(unfinishedRestores(home)).toHaveLength(1);
  });
});
