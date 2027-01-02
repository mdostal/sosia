// The power goes in the middle of a write: SQLite's journal stands beside the file, and nobody who opens it read-only gets in.
// Every name and paper is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openChats, saveChat } from "../app/chats.ts";
import { installed } from "../app/installed.ts";
import { makeBackup } from "../backup.ts";
import { openChoices } from "../choices.ts";
import { chooseSourceSeen } from "../for-others.ts";
import { forget } from "../forget.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { openNeighbours } from "../neighbours.ts";
import { addDocument } from "../record.ts";
import { undoStoppedWrites } from "../stopped-writes.ts";

let root: string, start: string, link: string, n = 0;
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-stopped-write-"));
  start = path.join(root, "start");
  createTwin(twinDbPath(start), "own").close();
  link = addDocument(start, { name: "sheet.txt", text: "Long Shelf, code 4471." }).link;
  const chats = openChats(start);
  try { saveChat(chats, { id: "00000000-0000-4000-8000-0000000000aa", said: [{ by: "owner", text: "What does the sheet say?" }], sent: [link] }, 0); } finally { chats.close(); }
  const marks = openChoices(start);
  try { chooseSourceSeen(marks, "facts", "public"); } finally { marks.close(); }
  fs.copyFileSync(twinDbPath(start), `${twinDbPath(start)}.before-upgrade`);
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const copy = (): string => { const home = path.join(root, `h${(n += 1)}`); fs.cpSync(start, home, { recursive: true }); return home; };
const readOnly = (file: string): unknown => { const db = new DatabaseSync(file, { readOnly: true }); try { return db.prepare("SELECT name FROM sqlite_schema ORDER BY name").all(); } finally { db.close(); } };
/** Leaves a file half written with its journal, as a power cut does. */
function cutOff(file: string): void {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA cache_size = 1; BEGIN IMMEDIATE; CREATE TABLE half_made (x); INSERT INTO half_made WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 200) SELECT hex(zeroblob(2000)) FROM c");
  for (const end of ["", "-journal"]) fs.copyFileSync(`${file}${end}`, path.join(root, `half${end}`));
  db.exec("ROLLBACK");
  db.close();
  for (const end of ["", "-journal"]) fs.renameSync(path.join(root, `half${end}`), `${file}${end}`);
  expect(() => readOnly(file)).toThrow(/readonly/);
}

describe("a write that was cut off", () => {
  it("does not keep the twin shut: it opens as it was before that write", () => {
    const home = copy(), before = readOnly(twinDbPath(home));
    for (const name of ["twin.db", "choices.db", "chats.db"]) cutOff(path.join(home, name));
    const db = openTwin(home);
    try { expect(db.prepare("SELECT text FROM documents").get()).toEqual({ text: "Long Shelf, code 4471." }); } finally { db.close(); }
    expect(readOnly(twinDbPath(home))).toEqual(before);
    for (const name of ["choices.db", "chats.db"]) expect(JSON.stringify(readOnly(path.join(home, name)))).not.toContain("half_made");
  });

  it.each(["twin.db", "choices.db", "chats.db", "twin.db.before-upgrade"])("in %s stops neither a backup nor a forget", async (name) => {
    const home = copy();
    cutOff(path.join(home, name));
    const made = await makeBackup({ home });
    expect(fs.existsSync(made.file)).toBe(true);
    cutOff(path.join(home, name));
    expect(forget(home, link).copiesLeft).toBeUndefined();
    for (const entry of fs.readdirSync(home, { withFileTypes: true })) if (entry.isFile()) expect(fs.readFileSync(path.join(home, entry.name)).includes("code 4471"), entry.name).toBe(false);
  });

  it("does not send the desktop app to another folder than the one the owner picked", async () => {
    const home = copy(), config = path.join(root, `config${n}`), usual = path.join(root, "usual");
    const app = installed({ HOME: root, SOSIA_CONFIG: config }, "linux", async () => home);
    cutOff(twinDbPath(home));
    expect(await app.pick(path.join(root, "demo"))).toBe(fs.realpathSync(home));
    cutOff(twinDbPath(home));
    expect(app.resolve(usual, path.join(root, "demo"))).toBe(fs.realpathSync(home));
  });

  it("stays as it is in a file of another program that the owner picks by mistake", async () => {
    const other = path.join(root, "other"), file = path.join(other, "twin.db");
    fs.mkdirSync(other);
    const db = new DatabaseSync(file);
    db.exec("CREATE TABLE theirs (x)");
    db.close();
    cutOff(file);
    const before = [file, `${file}-journal`].map((one) => fs.readFileSync(one).toString("latin1"));
    await expect(installed({ HOME: root, SOSIA_CONFIG: path.join(root, "config-other") }, "linux", async () => other).pick(path.join(root, "demo"))).rejects.toThrow(/couldn’t open a twin/);
    expect([file, `${file}-journal`].map((one) => fs.readFileSync(one).toString("latin1"))).toEqual(before);
  });

  it("in the list of connections does not shut it", () => {
    const home = copy();
    openNeighbours(home).close();
    cutOff(path.join(home, "neighbours.db"));
    openNeighbours(home, { readOnly: true }).close();
  });

  it("is left alone while it still goes on, and nobody waits for it", () => {
    const home = copy(), file = twinDbPath(home), writer = new DatabaseSync(file);
    writer.exec("PRAGMA cache_size = 1; BEGIN IMMEDIATE; CREATE TABLE going_on (x); INSERT INTO going_on WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 200) SELECT hex(zeroblob(2000)) FROM c");
    try {
      const at = Date.now();
      undoStoppedWrites(home);
      expect(Date.now() - at).toBeLessThan(1000);
      expect(fs.statSync(`${file}-journal`).size).toBeGreaterThan(0);
      writer.exec("COMMIT");
    } finally { writer.close(); }
    expect(JSON.stringify(readOnly(file))).toContain("going_on");
  });

  it("touches no file that is only half made, no link, and nothing where no write was cut off", () => {
    const home = copy(), outside = path.join(root, "outside.db");
    fs.copyFileSync(twinDbPath(home), outside);
    cutOff(outside);
    fs.symlinkSync(outside, path.join(home, "far.db"));
    fs.symlinkSync(`${outside}-journal`, path.join(home, "far.db-journal"));
    const made = path.join(home, "twin.db.upgrading-1-0a");
    fs.copyFileSync(twinDbPath(home), made);
    cutOff(made);
    const look = (): string[] => fs.readdirSync(home).map((name) => `${name} ${fs.readFileSync(path.join(home, name)).toString("latin1").length} ${fs.statSync(path.join(home, name)).mtimeMs}`);
    const before = look();
    undoStoppedWrites(home);
    undoStoppedWrites(path.join(home, "not-there"));
    expect(look()).toEqual(before);
    expect(() => readOnly(outside)).toThrow(/readonly/);
  });
});
