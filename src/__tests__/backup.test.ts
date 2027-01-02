// Backing up and moving a twin (story ap-10). Every twin, chat, piece of
// writing and key here is made up; each test makes its own folders.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openChats, saveChat } from "../app/chats.ts";
import { BACKUP_APPLICATION_ID, LEFT_OUT, makeBackup, readBackupList, restoreBackup } from "../backup.ts";
import { addSide, openChoices, setSourceSide } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, TWIN_FORMAT } from "../home.ts";
import { takeLock } from "../lock.ts";
import { status } from "../twin.ts";
import { addWriting, openWriting } from "../writing.ts";

// Made up, and long enough to find in any file that holds it.
const KEY = "made-up-key-0123456789abcdefNOBODYSfedcba9876543210";

let root: string;
let home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-backup-"));
  home = path.join(root, "home");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** A demo twin with chats, writing, sides, a model with a key and files no story has heard of. */
function fullTwin(at: string): void {
  makeDemo({ home: at });
  const chats = openChats(at);
  saveChat(chats, { id: "00000000-0000-4000-8000-000000000001", said: [{ by: "owner", text: "What does Marlo braze?" }, { by: "model", text: "Head tubes (sosia:fact/1)." }], sent: ["sosia:fact/1"] }, 0);
  saveChat(chats, { id: "00000000-0000-4000-8000-000000000002", said: [{ by: "owner", text: "And the jig?" }, { by: "model", text: "A planner (sosia:fact/2)." }], sent: ["sosia:fact/2"] }, 0);
  chats.close();
  const writing = openWriting(at);
  addWriting(writing, { source: "mail", id: "1", kind: "email", writtenAt: "2014-05-02", title: "Kiln", text: "I fixed the kiln door last night and it closes without a fight now." });
  addWriting(writing, { source: "mail", id: "2", kind: "post", writtenAt: "2015-01-09", title: "Frames", text: "Three frames went out this week, each one brazed and painted by hand." });
  writing.close();
  const choices = openChoices(at);
  const side = addSide(choices, { name: "The shop", tone: "plain" });
  setSourceSide(choices, "mail", side.id);
  choices.close();
  fs.writeFileSync(path.join(at, "model.json"), JSON.stringify({ provider: "anthropic", model: "made-up-model", key: KEY }), { mode: 0o600 });
  fs.writeFileSync(path.join(at, "someday.txt"), "a file no story has heard of yet\n");
  fs.mkdirSync(path.join(at, "later", "deeper"), { recursive: true });
  fs.writeFileSync(path.join(at, "later", "deeper", "notes.bin"), Buffer.from([0, 1, 2, 255, 254]));
  // What is rebuilt or only this computer's: never in a backup.
  fs.writeFileSync(path.join(at, "meaning-sent.json"), "{}");
  fs.writeFileSync(path.join(at, "intake-seen.json"), "{}");
  fs.writeFileSync(path.join(at, "auto-lessons.jsonl"), "{}\n");
  fs.writeFileSync(path.join(at, "page-list.json"), JSON.stringify({ id: "list-1", host: "marlo.example", altHost: null, createdAt: "2026-01-01T00:00:00.000Z", pages: [] }));
  fs.writeFileSync(path.join(at, "intake.json"), JSON.stringify({ folders: [], refuse: ["/made/up/refused"] }));
  fs.writeFileSync(path.join(at, "twin.db.new"), "half an import");
}

/** Every table of every database in a folder, row by row, with the file's own numbers. */
function everything(at: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of fs.readdirSync(at).filter((n) => n.endsWith(".db")).sort()) {
    const db = new DatabaseSync(path.join(at, name), { readOnly: true });
    try {
      const head = (p: string) => Object.values(db.prepare(`PRAGMA ${p}`).get() as Record<string, unknown>)[0];
      out[`${name}#id`] = [head("application_id"), head("user_version")];
      const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{ name: string; sql: string | null }>;
      out[`${name}#schema`] = db.prepare("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").all();
      for (const { name: table, sql } of tables) {
        const q = `"${table.replaceAll('"', '""')}"`;
        const noRowid = /WITHOUT\s+ROWID/i.test(sql ?? "");
        const rows = noRowid ? db.prepare(`SELECT * FROM ${q} ORDER BY 1`).all() : db.prepare(`SELECT rowid AS __rowid, * FROM ${q} ORDER BY rowid`).all();
        out[`${name}/${table}`] = rows;
      }
    } finally {
      db.close();
    }
  }
  return out;
}

const rowCount = (snapshot: Record<string, unknown>) => Object.entries(snapshot).filter(([k]) => !k.includes("#")).reduce((n, [, rows]) => n + (rows as unknown[]).length, 0);

describe("a backup", () => {
  it("restored elsewhere holds every row and link the same (backup.rows_lost = 0)", async () => {
    fullTwin(home);
    const before = everything(home);
    expect(rowCount(before)).toBeGreaterThan(50);
    const file = path.join(root, "twin.sosia");
    const made = await makeBackup({ home, to: file });
    expect(made.file).toBe(file);

    const elsewhere = path.join(root, "another-computer", "home");
    const restored = await restoreBackup({ file, home: elsewhere });
    expect(restored.aside).toBeNull();
    const after = everything(elsewhere);
    // backup.rows_lost: every row of every table, counted on both sides.
    const lost = rowCount(before) - rowCount(after);
    expect(lost).toBe(0);
    expect(after).toEqual(before);

    expect(statusOf(elsewhere)).toEqual(statusOf(home));
  });

  it("never holds the model key, and says a key is needed after the restore", async () => {
    fullTwin(home);
    const file = path.join(root, "twin.sosia");
    await makeBackup({ home, to: file });
    const bytes = fs.readFileSync(file);
    expect(bytes.includes(Buffer.from(KEY))).toBe(false);
    expect(bytes.includes(Buffer.from(KEY.slice(10, 40)))).toBe(false);

    const elsewhere = path.join(root, "elsewhere");
    const restored = await restoreBackup({ file, home: elsewhere });
    expect(restored.keyNeeded).toBe(true);
    const model = JSON.parse(fs.readFileSync(path.join(elsewhere, "model.json"), "utf8")) as Record<string, unknown>;
    expect(model).toEqual({ provider: "anthropic", model: "made-up-model" });
    expect(fs.statSync(path.join(elsewhere, "model.json")).mode & 0o777).toBe(0o600);
  });

  it("takes a file and a folder no story has heard of, and leaves out the short named list", async () => {
    fullTwin(home);
    const file = path.join(root, "twin.sosia");
    await makeBackup({ home, to: file });
    const listed = readBackupList(file);
    expect(listed).toContain("someday.txt");
    expect(listed).toContain("later/deeper/notes.bin");
    expect(listed).not.toContain("meaning-sent.json");
    expect(listed).not.toContain("intake-seen.json");
    expect(listed).not.toContain("auto-lessons.jsonl");
    expect(listed).not.toContain("page-list.json");
    // The folders the owner refused go along: a restored twin still never reads them.
    expect(listed).toContain("intake.json");
    expect(listed).not.toContain("twin.db.new");
    expect(listed).not.toContain("sosia.lock");

    const elsewhere = path.join(root, "elsewhere");
    await restoreBackup({ file, home: elsewhere });
    expect(fs.readFileSync(path.join(elsewhere, "someday.txt"), "utf8")).toBe("a file no story has heard of yet\n");
    expect(fs.readFileSync(path.join(elsewhere, "later", "deeper", "notes.bin"))).toEqual(Buffer.from([0, 1, 2, 255, 254]));
    expect(fs.existsSync(path.join(elsewhere, "twin.db.new"))).toBe(false);
    // The list is named, with a reason for each.
    expect(LEFT_OUT.map((x) => x.what)).toEqual(expect.arrayContaining(["the model key", "sosia.lock", "backups/", "meaning-sent.json", "intake-seen.json", "page-list.json", "auto-lessons.jsonl"]));
    for (const item of LEFT_OUT) expect(item.why.length).toBeGreaterThan(5);
  });

  it("is its own kind of file", async () => {
    fullTwin(home);
    const file = path.join(root, "twin.sosia");
    await makeBackup({ home, to: file });
    const db = new DatabaseSync(file, { readOnly: true });
    expect(Number((db.prepare("PRAGMA application_id").get() as { application_id: number }).application_id)).toBe(BACKUP_APPLICATION_ID);
    db.close();
    // A twin is not a backup.
    await expect(restoreBackup({ file: path.join(home, "twin.db"), home: path.join(root, "x") })).rejects.toThrow(/not a Sosia backup/);
  });

  it("on a full disk keeps the last good backup and leaves nothing half written", async () => {
    fullTwin(home);
    const file = path.join(root, "twin.sosia");
    await makeBackup({ home, to: file });
    const good = fs.readFileSync(file);
    fs.writeFileSync(path.join(home, "someday.txt"), "changed since");
    const full = Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    await expect(
      makeBackup({
        home,
        to: file,
        midway: () => {
          throw full;
        },
      }),
    ).rejects.toThrow(/no space left/);
    expect(fs.readFileSync(file)).toEqual(good);
    expect(fs.readdirSync(root).sort()).toEqual(["home", "twin.sosia"]);
  });

  it("goes into the twin's own backups folder by default, and is not backed up again", async () => {
    fullTwin(home);
    const first = await makeBackup({ home, now: new Date("2026-07-01T10:00:00Z") });
    expect(path.dirname(first.file)).toBe(path.join(home, "backups"));
    const second = await makeBackup({ home, now: new Date("2026-07-02T10:00:00Z") });
    expect(readBackupList(second.file).some((p) => p.startsWith("backups"))).toBe(false);
  });

  it("waits for nobody: refuses while an import holds the folder", async () => {
    fullTwin(home);
    const release = takeLock(home, "import");
    try {
      await expect(makeBackup({ home, to: path.join(root, "b.sosia") })).rejects.toThrow(/An import runs/);
    } finally {
      release();
    }
  });
});

describe("a restore", () => {
  it("over a twin needs replace, and keeps the old one aside whole", async () => {
    fullTwin(home);
    const file = path.join(root, "twin.sosia");
    await makeBackup({ home, to: file });

    const other = path.join(root, "other");
    makeDemo({ home: other, mode: "mirror" });
    const otherBefore = everything(other);
    await expect(restoreBackup({ file, home: other })).rejects.toThrow(/already holds a twin/);
    expect(everything(other)).toEqual(otherBefore);

    const restored = await restoreBackup({ file, home: other, replace: true, now: new Date("2026-07-03T10:00:00Z") });
    expect(restored.aside).toMatch(/^other\.before-restore-/);
    expect(everything(path.join(root, restored.aside!))).toEqual(otherBefore);
    expect(everything(other)).toEqual(everything(home));
  });

  it("keeps this computer's key when the restored model is the same one", async () => {
    fullTwin(home);
    const file = path.join(root, "twin.sosia");
    await makeBackup({ home, to: file });
    const restored = await restoreBackup({ file, home, replace: true });
    expect(restored.keyNeeded).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(home, "model.json"), "utf8"))).toMatchObject({ key: KEY });
  });

  it("refuses a backup that was changed, and touches nothing", async () => {
    fullTwin(home);
    const file = path.join(root, "twin.sosia");
    await makeBackup({ home, to: file });
    const db = new DatabaseSync(file);
    db.prepare("UPDATE files SET data = ? WHERE path = 'someday.txt'").run(Buffer.from("tampered"));
    db.close();
    const elsewhere = path.join(root, "elsewhere");
    await expect(restoreBackup({ file, home: elsewhere })).rejects.toThrow(/damaged/);
    expect(fs.existsSync(path.join(elsewhere, "twin.db"))).toBe(false);
    expect(fs.readdirSync(root).filter((n) => n.includes("restoring"))).toEqual([]);
  });

  it("refuses a path that leaves the folder", async () => {
    fullTwin(home);
    const file = path.join(root, "twin.sosia");
    await makeBackup({ home, to: file });
    const db = new DatabaseSync(file);
    db.prepare("UPDATE files SET path = '../escaped.txt' WHERE path = 'someday.txt'").run();
    db.close();
    await expect(restoreBackup({ file, home: path.join(root, "elsewhere") })).rejects.toThrow(/damaged/);
    expect(fs.existsSync(path.join(root, "escaped.txt"))).toBe(false);
  });
});

function statusOf(at: string): unknown {
  const db = openTwin(at);
  try {
    return status(db);
  } finally {
    db.close();
  }
}

describe("the command line", () => {
  const CLI = path.resolve(import.meta.dirname, "..", "cli.ts");
  const sosia = (...args: string[]) =>
    spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, SOSIA_HOME: path.join(root, "not-this-one"), XDG_DATA_HOME: path.join(root, "data") } });

  it("backs up, restores and upgrades, and says what it left out", () => {
    fullTwin(home);
    const file = path.join(root, "moved.sosia");
    const made = sosia("backup", "--home", home, "--to", file);
    expect(made.status, made.stderr).toBe(0);
    expect(JSON.parse(made.stdout)).toMatchObject({ file, leftOut: expect.arrayContaining([expect.objectContaining({ what: "the model key" })]) });
    const there = path.join(root, "there");
    const restored = sosia("restore", file, "--home", there);
    expect(restored.status, restored.stderr).toBe(0);
    expect(JSON.parse(restored.stdout)).toMatchObject({ aside: null, keyNeeded: true });
    expect(everything(there)).toEqual(everything(home));
    const again = sosia("restore", file, "--home", there);
    expect(again.status).toBe(1);
    expect(again.stderr).toMatch(/already holds a twin/);
    expect(sosia("restore", file, "--home", there, "--replace").status).toBe(0);
    const upgraded = sosia("upgrade", "--home", there);
    expect(upgraded.status, upgraded.stderr).toBe(0);
    expect(JSON.parse(upgraded.stdout)).toEqual({ upgraded: false, format: TWIN_FORMAT });
  });
});
