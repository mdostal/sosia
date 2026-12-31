// What an upgrade checks before the copy takes the old file's place (rt-40a):
// room on the disk, every old row by content, dates as the app reads them, and
// a flush to disk. A wrong "all is well" and a false alarm are both tested.
// Made-up twins only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { addText } from "../record.ts";
import { checkRoom, compareContents, UPGRADE_CHANGES, upgradeTwin, type UpgradeStop } from "../upgrade.ts";

let root: string;
let home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-upgrade-check-"));
  home = path.join(root, "home");
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

const run = (file: string, sql: string) => {
  const db = new DatabaseSync(file);
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
};
/** The simplest older twin: format 7 had no piece_origin and no identity of its own. */
function formatSeven(): string {
  makeDemo({ home, mode: "own" });
  addText(home, { name: "Glaze notes", text: "I mixed the glaze.\nI fired the kiln." });
  const file = twinDbPath(home);
  run(file, "DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version = 7;");
  return file;
}
/** Every file in the folder with its bytes. */
const folder = (): Record<string, string> => Object.fromEntries(fs.readdirSync(home, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [path.join(e.parentPath, e.name), fs.readFileSync(path.join(e.parentPath, e.name)).toString("base64")]));

/** The upgrade with the copy changed after its steps ran: what it says, once the folder is seen to be as it was. */
function spoiled(sql: string): string {
  const before = folder();
  let said = "";
  try {
    upgradeTwin(home, { stop: (step, db) => { if (step === "upgraded") db!.exec(sql); } });
  } catch (error) {
    said = (error as Error).message;
  }
  expect(folder()).toEqual(before);
  return said;
}

describe("room for an upgrade", () => {
  it("refuses with twice the file's size free, says how much it needs, and changes nothing", () => {
    const size = fs.statSync(formatSeven()).size;
    const before = folder();
    const stops: UpgradeStop[] = [];
    const asked: string[] = [];
    const mb = (Math.ceil((size * 3) / 1e5) / 10).toFixed(1);
    let said = "";
    try {
      upgradeTwin(home, { freeBytes: (dir) => { asked.push(dir); return size * 2; }, stop: (step) => stops.push(step) });
    } catch (error) {
      said = (error as Error).message;
    }
    expect(said).toContain(`needs ${mb} MB`);
    expect(said).toContain("nothing was changed");
    expect(said).not.toContain(root);
    expect(asked).toEqual([home]);
    expect(stops).toEqual([]);
    expect(folder()).toEqual(before);
  });

  it("goes on with exactly three times the size", () => {
    const size = fs.statSync(formatSeven()).size;
    expect(() => checkRoom(home, twinDbPath(home), () => size * 3 - 1)).toThrow(/free/);
    expect(upgradeTwin(home, { freeBytes: () => size * 3 })).toMatchObject({ from: 7, to: TWIN_FORMAT });
  });

  it("asks the disk itself, and a disk that cannot say does not block the upgrade", () => {
    const file = formatSeven();
    const real = fs.statfsSync(home);
    const statfs = vi.spyOn(fs, "statfsSync").mockReturnValue({ ...real, bsize: 512, bavail: 1 } as fs.StatsFs);
    expect(() => checkRoom(home, file)).toThrow(/free/);
    statfs.mockReturnValue({ ...real, blocks: 0, bfree: 0, bavail: 0 } as fs.StatsFs);
    expect(() => checkRoom(home, file)).not.toThrow();
    statfs.mockImplementation(() => { throw Object.assign(new Error("ENOSYS"), { code: "ENOSYS" }); });
    expect(() => checkRoom(home, file)).not.toThrow();
  });

  it("is said in the window too, not called a file that is no twin", async () => {
    formatSeven();
    vi.spyOn(fs, "statfsSync").mockReturnValue({ ...fs.statfsSync(home), bsize: 512, bavail: 1 } as fs.StatsFs);
    const session = new Session();
    const server = await startServer({ home, session });
    try {
      const origin = `http://127.0.0.1:${server.port}`;
      const start = await fetch(`${origin}/api/start`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
      const { key } = (await start.json()) as { key: string };
      const answer = await fetch(`${origin}/api/find?q=kiln`, { headers: { origin, authorization: `Bearer ${key}` } });
      expect(answer.status).toBe(409);
      const { error } = (await answer.json()) as { error: { message: string } };
      expect(error.message).toMatch(/needs .* MB of free room/);
      expect(error.message).not.toContain(root);
    } finally {
      await server.close();
    }
  });
});

describe("an upgrade that stops", () => {
  it.each<UpgradeStop>(["planned", "copied", "upgraded", "checked", "snapshot"])("at %s leaves the old file byte for byte and nothing half made", (at) => {
    formatSeven();
    const before = folder();
    const seen: UpgradeStop[] = [];
    expect(() => upgradeTwin(home, { stop: (step) => { seen.push(step); if (step === at) throw new Error("the power went"); } })).toThrow(/power went/);
    expect(seen.at(-1)).toBe(at);
    expect(folder()).toEqual(before);
  });

  it("calls planned before there is a copy", () => {
    formatSeven();
    const names = fs.readdirSync(home).filter((name) => name !== "sosia.lock").sort();
    let then: string[] = [];
    upgradeTwin(home, { stop: (step) => { if (step === "planned") then = fs.readdirSync(home).filter((name) => name !== "sosia.lock").sort(); } });
    expect(then).toEqual(names);
  });

  it("leaves nothing behind when the disk fails while the snapshot is flushed", () => {
    formatSeven();
    const before = folder();
    let snapshot = false;
    const sync = fs.fsyncSync;
    vi.spyOn(fs, "fsyncSync").mockImplementation((fd) => { if (snapshot) throw Object.assign(new Error("EIO"), { code: "EIO" }); sync(fd); });
    expect(() => upgradeTwin(home, { stop: (step) => { snapshot = step === "snapshot"; } })).toThrow(/EIO/);
    expect(folder()).toEqual(before);
  });
});

describe("the contents of an upgraded copy", () => {
  it("one changed start date fails the check, naming the table", () => {
    formatSeven();
    const said = spoiled("UPDATE career_nodes SET valid_from = '1999-01' WHERE id = (SELECT MIN(id) FROM career_nodes WHERE valid_from IS NOT NULL)");
    expect(said).toMatch(/failed its check .*career_nodes/);
    expect(said).not.toContain("1999");
  });

  it("one changed word in a passage fails the check, and the message holds no passage", () => {
    const file = formatSeven();
    const db = new DatabaseSync(file, { readOnly: true });
    const { id, passage } = db.prepare("SELECT id, passage FROM career_evidence ORDER BY id LIMIT 1").get() as { id: number; passage: string };
    db.close();
    const said = spoiled(`UPDATE career_evidence SET passage = 'Zanzibar ' || passage WHERE id = ${id}`);
    expect(said).toMatch(/failed its check .*career_evidence/);
    expect(said).not.toContain("Zanzibar");
    for (const word of passage.split(/\W+/).filter((w) => w.length > 5)) expect(said).not.toContain(word);
  });

  it("a row swapped for another fails, though the count is the same", () => {
    formatSeven();
    expect(spoiled("UPDATE documents SET id = id + 1000")).toMatch(/documents/);
    expect(spoiled("UPDATE twin_meta SET key = 'other' WHERE key = 'mode'")).toMatch(/twin_meta/);
  });

  it("a read that breaks is named, and its own words, which may quote a row, are not repeated", () => {
    formatSeven();
    expect(spoiled("DROP TABLE find_index")).toBe("The upgraded copy failed its check (a read failed: status); the twin was not changed");
  });

  it("attributes nobody can read were like that before, and do not block the upgrade", () => {
    run(formatSeven(), "UPDATE career_nodes SET attributes = 'not json', evidence_refs = 'nor this'");
    expect(upgradeTwin(home)).toMatchObject({ from: 7, to: TWIN_FORMAT });
  });

  it("only a column its step names may differ", () => {
    formatSeven();
    const changes = UPGRADE_CHANGES as Record<number, Record<string, string[]>>;
    expect(changes).toEqual({});
    const change = "UPDATE career_nodes SET summary = 'said anew'";
    expect(spoiled(change)).toMatch(/career_nodes/);
    try {
      changes[6] = { career_nodes: ["summary"] };
      expect(spoiled(change)).toMatch(/career_nodes/); // another step's
      changes[7] = { career_nodes: ["summary"] };
      expect(spoiled(`${change}; UPDATE career_nodes SET name = name || '!' WHERE id = 1`)).toMatch(/career_nodes/);
      expect(upgradeTwin(home, { stop: (step, db) => { if (step === "upgraded") db!.exec(change); } })).toMatchObject({ from: 7 });
    } finally {
      delete changes[6];
      delete changes[7];
    }
  });
});

describe("compareContents", () => {
  /** Two databases made alike, the second then changed. */
  function pair(sql: string, change: string, changed: Record<string, string[]> = {}): () => void {
    const before = new DatabaseSync(":memory:");
    const after = new DatabaseSync(":memory:");
    before.exec(sql);
    after.exec(sql);
    after.exec(change);
    return () => compareContents(before, after, changed);
  }
  const FACETS = "CREATE TABLE facets (node INTEGER, facet TEXT, value TEXT, PRIMARY KEY (node, facet)); INSERT INTO facets VALUES (2, 'b', 'x'), (1, 'a', 'y'), (1, 'b', 'z'), (10, 'a', NULL);";
  const LOOSE = "CREATE TABLE loose (word TEXT); INSERT INTO loose VALUES ('one'), ('two'), ('two');";

  it("passes when nothing changed, and when tables, rows and columns are new", () => {
    expect(pair(FACETS + LOOSE, "")).not.toThrow();
    expect(pair(FACETS + LOOSE, "CREATE TABLE more (id INTEGER); INSERT INTO facets VALUES (1, 'aa', 'new'), (0, 'a', 'new'); INSERT INTO loose VALUES ('three'); ALTER TABLE facets ADD COLUMN note TEXT DEFAULT 'n'")).not.toThrow();
  });

  it("finds a row by a key of two columns, in whatever order they were declared", () => {
    expect(pair(FACETS, "UPDATE facets SET value = 'q' WHERE node = 1 AND facet = 'b'")).toThrow(/facets/);
    expect(pair(FACETS, "DELETE FROM facets WHERE node = 2")).toThrow(/facets/);
    expect(pair(FACETS, "UPDATE facets SET value = '' WHERE node = 10")).toThrow(/facets/);
    const turned = "CREATE TABLE t (b TEXT, a TEXT, v TEXT, PRIMARY KEY (a, b)) WITHOUT ROWID; INSERT INTO t VALUES ('1','2','v'),('2','1','w');";
    expect(pair(turned, "INSERT INTO t VALUES ('1','1','n')")).not.toThrow();
    expect(pair(turned, "UPDATE t SET v = 'x' WHERE a = '1'")).toThrow(/\bt\b/);
  });

  it("uses the row's own number when there is no key, or the key is empty", () => {
    expect(pair(LOOSE, "UPDATE loose SET word = 'too' WHERE rowid = 3")).toThrow(/loose/);
    const empty = "CREATE TABLE k (key TEXT PRIMARY KEY, v TEXT); INSERT INTO k VALUES (NULL, 'a'), (NULL, 'b'), ('c', 'c');";
    expect(pair(empty, "")).not.toThrow();
    expect(pair(empty, "UPDATE k SET v = 'z' WHERE v = 'b'")).toThrow(/\bk\b/);
    expect(pair("CREATE TABLE r (rowid TEXT); INSERT INTO r VALUES ('same'), ('same');", "UPDATE r SET rowid = 'other' WHERE _rowid_ = 2")).toThrow(/\br\b/);
  });

  it("fails on a table, a row or a column that is gone", () => {
    expect(pair(FACETS, "DROP TABLE facets")).toThrow(/facets/);
    expect(pair(LOOSE, "ALTER TABLE loose RENAME COLUMN word TO term")).toThrow(/loose/);
    expect(pair(FACETS, "DELETE FROM facets WHERE node = 10")).toThrow(/facets/);
  });

  it("is exact about numbers, bytes and kinds of value", () => {
    const odd = "CREATE TABLE odd (id INTEGER PRIMARY KEY, v); INSERT INTO odd VALUES (9007199254740993, 9007199254740993), (2, 1.5), (3, x'00ff'), (4, 'a' || char(0) || 'b'), (5, '1');";
    expect(pair(odd, "")).not.toThrow();
    for (const change of ["v = 9007199254740992 WHERE id > 5", "v = x'00fe' WHERE id = 3", "v = 'a' || char(0) || 'c' WHERE id = 4", "v = 1 WHERE id = 5", "v = NULL WHERE id = 2"]) expect(pair(odd, `UPDATE odd SET ${change}`)).toThrow(/odd/);
  });

  it("leaves the search index and SQLite's own tables alone", () => {
    const index = "CREATE VIRTUAL TABLE find_index USING fts5 (text); INSERT INTO find_index VALUES ('kiln'); CREATE TABLE n (id INTEGER PRIMARY KEY AUTOINCREMENT); INSERT INTO n VALUES (1);";
    expect(pair(index, "DELETE FROM find_index; UPDATE sqlite_sequence SET seq = 9")).not.toThrow();
  });

  const NODES = `CREATE TABLE career_nodes (id INTEGER PRIMARY KEY, kind TEXT, valid_from TEXT, valid_to TEXT, attributes TEXT);
    INSERT INTO career_nodes VALUES (1, 'role', NULL, NULL, '{"start":"Mar 2019","end":"Present"}'), (2, 'skill', NULL, NULL, 'not json');`;
  it("lets a step rewrite a date it names only when the app still reads the same one", () => {
    const named = { career_nodes: ["valid_from", "attributes"] };
    expect(pair(NODES, "UPDATE career_nodes SET valid_from = '2019-03' WHERE id = 1", named)).not.toThrow();
    expect(pair(NODES, "UPDATE career_nodes SET valid_from = '2019-04' WHERE id = 1", named)).toThrow(/career_nodes.*date/);
    expect(pair(NODES, `UPDATE career_nodes SET attributes = '{"start":"Mar 2019"}' WHERE id = 1`, named)).toThrow(/career_nodes.*date/);
  });
});

describe("a finished upgrade", () => {
  it("flushed the snapshot, then the folder, then the copy, before the rename", () => {
    const file = formatSeven();
    const old = fs.statSync(file).ino;
    const events: string[] = [];
    const sync = fs.fsyncSync;
    const rename = fs.renameSync;
    vi.spyOn(fs, "fsyncSync").mockImplementation((fd) => {
      const stat = fs.fstatSync(fd);
      events.push(stat.isDirectory() ? "folder" : stat.ino === old ? "snapshot" : "copy");
      sync(fd);
    });
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      events.push("rename");
      rename(from, to);
    });
    const done = upgradeTwin(home)!;
    expect(events).toEqual(process.platform === "win32" ? ["snapshot", "copy", "rename"] : ["snapshot", "folder", "copy", "rename"]);
    expect(fs.statSync(path.join(home, done.snapshot)).ino).toBe(old);
    openTwin(home).close();
  });

  it("does not need a disk that can flush a folder", () => {
    formatSeven();
    const sync = fs.fsyncSync;
    vi.spyOn(fs, "fsyncSync").mockImplementation((fd) => { if (fs.fstatSync(fd).isDirectory()) throw Object.assign(new Error("EINVAL"), { code: "EINVAL" }); sync(fd); });
    expect(upgradeTwin(home)).toMatchObject({ from: 7 });
  });
});
