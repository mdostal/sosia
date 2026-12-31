// What an upgrade checks before the copy takes the old file's place (rt-40a):
// room on the disk, every old row by content, dates as the app reads them, and
// a flush to disk. A wrong "all is well" and a false alarm are both tested.
// Made-up twins only.
import fs from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import { clearHalfMade } from "../first-run.ts";
import { getCareerNode } from "../graph/index.ts";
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
  run(file, "DROP TABLE paper_holds; DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version = 7;");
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

  it("counts what waits in the write-ahead log too", () => {
    const file = formatSeven();
    fs.writeFileSync(`${file}-wal`, Buffer.alloc(100_000));
    const size = fs.statSync(file).size + 100_000;
    expect(() => checkRoom(home, file, () => size * 3 - 1)).toThrow(/free room/);
    expect(() => checkRoom(home, file, () => size * 3)).not.toThrow();
  });
});

describe("what the window hears when the twin does not open", () => {
  async function status(): Promise<{ status: number; error: { code: string; message: string } }> {
    const session = new Session();
    const server = await startServer({ home, session });
    try {
      const origin = `http://127.0.0.1:${server.port}`;
      const start = await fetch(`${origin}/api/start`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
      const { key } = (await start.json()) as { key: string };
      const answer = await fetch(`${origin}/api/status`, { headers: { origin, authorization: `Bearer ${key}` } });
      const { error } = (await answer.json()) as { error: { code: string; message: string } };
      expect(error.message).not.toContain(root);
      return { status: answer.status, error };
    } finally {
      await server.close();
    }
  }

  it("too little room is no_room, with what is needed and found", async () => {
    formatSeven();
    vi.spyOn(fs, "statfsSync").mockReturnValue({ ...fs.statfsSync(home), bsize: 512, bavail: 1 } as fs.StatsFs);
    expect(await status()).toMatchObject({ status: 409, error: { code: "no_room", message: expect.stringMatching(/needs .* MB of free room and found .* MB/) } });
  });

  it("a twin another program holds is in_use", async () => {
    const other = new DatabaseSync(formatSeven());
    other.exec("BEGIN");
    other.prepare("SELECT count(*) FROM career_nodes").get();
    try {
      expect(await status()).toMatchObject({ status: 409, error: { code: "in_use", message: expect.stringContaining("Something else has the twin open; close it and try again") } });
    } finally {
      other.close();
    }
  });

  it("a failed check is not_upgraded, and any other fault is unreadable: neither says there is no twin", async () => {
    const file = formatSeven();
    run(file, "UPDATE career_nodes SET kind = 'skill'; DROP TABLE find_index");
    expect(await status()).toMatchObject({ status: 409, error: { code: "not_upgraded" } });
    const fault = (code: string) => vi.spyOn(fs, "copyFileSync").mockImplementation(() => { throw Object.assign(new Error(`${code}: ${root}`), { code }); });
    fault("EACCES");
    expect(await status()).toMatchObject({ status: 409, error: { code: "unreadable" } });
    // A disk that fills up while the copy is made is too little room as well.
    fault("ENOSPC");
    expect(await status()).toMatchObject({ status: 409, error: { code: "no_room" } });
  });
});

/** Every table's rows, as SQLite reads them. */
function rows(file: string): Record<string, unknown[]> {
  const db = new DatabaseSync(file);
  try {
    const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'find_index%'").all() as Array<{ name: string }>).map((t) => t.name);
    return Object.fromEntries(names.map((name) => [name, db.prepare(`SELECT * FROM "${name}"`).all().map((row) => ({ ...row }))]));
  } finally {
    db.close();
  }
}
const whole = (file: string) => {
  const db = new DatabaseSync(file);
  try {
    return [Object.values(db.prepare("PRAGMA integrity_check").get()!)[0], Object.values(db.prepare("PRAGMA user_version").get()!)[0]];
  } finally {
    db.close();
  }
};
const beside = () => fs.readdirSync(home).filter((name) => /-(wal|shm|journal)$|upgrading|before-format|sosia\.lock/.test(name));
const HELD = /Something else has the twin open; close it and try again/;

describe("a twin with a write-ahead log, or open elsewhere", () => {
  it("left by a crash, the log is taken in, and nothing of it is beside the new file", () => {
    const file = formatSeven();
    // A program killed with its last write only in the log.
    const child = spawnSync(process.execPath, ["-e", `const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(${JSON.stringify(file)});d.exec("PRAGMA journal_mode=WAL;PRAGMA wal_autocheckpoint=0;UPDATE documents SET name='Kiln log';DELETE FROM career_evidence WHERE id=(SELECT MAX(id) FROM career_evidence);CREATE INDEX made_late ON documents(name)");process.kill(process.pid,"SIGKILL")`]);
    expect(child.signal).toBe("SIGKILL");
    expect(fs.statSync(`${file}-wal`).size).toBeGreaterThan(0);
    const aside = path.join(root, "aside.db");
    fs.copyFileSync(file, aside);
    fs.copyFileSync(`${file}-wal`, `${aside}-wal`);
    const before = rows(aside);
    let atRename: string[] = [];
    const done = upgradeTwin(home, { stop: (step) => { if (step === "snapshot") atRename = beside(); } })!;
    expect(atRename.filter((name) => /^twin\.db-/.test(name))).toEqual([]);
    expect(beside()).toEqual([done.snapshot]);
    expect(whole(twinDbPath(home))).toEqual(["ok", TWIN_FORMAT]);
    for (const [table, had] of Object.entries(before)) if (table !== "twin_meta" && table !== "sqlite_sequence") expect(rows(twinDbPath(home))[table]).toEqual(had);
    expect(rows(path.join(home, done.snapshot)).documents).toEqual(before.documents);
  });

  it.each(["WAL", "DELETE"])("in %s mode a reader elsewhere stops it, the twin stays as it was, and it goes once the reader is gone", (mode) => {
    const file = formatSeven();
    run(file, `PRAGMA journal_mode = ${mode}`);
    const reader = new DatabaseSync(file);
    reader.exec("BEGIN");
    reader.prepare("SELECT count(*) FROM career_evidence").get();
    if (mode === "WAL") run(file, "PRAGMA wal_autocheckpoint = 0; DELETE FROM career_evidence WHERE id = (SELECT MAX(id) FROM career_evidence)");
    const old = fs.readFileSync(file);
    const before = rows(file);
    expect(() => upgradeTwin(home)).toThrow(HELD);
    expect(fs.readFileSync(file)).toEqual(old);
    expect(rows(file)).toEqual(before);
    expect(beside().filter((name) => !/^twin\.db-/.test(name))).toEqual([]);
    reader.close();
    expect(upgradeTwin(home)).toMatchObject({ from: 7 });
    expect(whole(file)).toEqual(["ok", TWIN_FORMAT]);
    expect(rows(file).career_evidence).toEqual(before.career_evidence);
  });

  it("a writer elsewhere stops it", () => {
    const writer = new DatabaseSync(formatSeven());
    writer.exec("BEGIN IMMEDIATE");
    try {
      expect(() => upgradeTwin(home)).toThrow(HELD);
    } finally {
      writer.close();
    }
  });

  it("another program cannot write while the folder and the copy are flushed", () => {
    // Flushing the snapshot, which is the old file under a second name, drops the lock; it is taken again at once.
    const file = formatSeven();
    const sync = fs.fsyncSync;
    const tried: string[] = [];
    vi.spyOn(fs, "fsyncSync").mockImplementation((fd) => {
      if (fs.fstatSync(fd).ino !== fs.statSync(file).ino && !tried.length) tried.push(spawnSync(process.execPath, ["-e", `const {DatabaseSync}=require("node:sqlite");new DatabaseSync(${JSON.stringify(file)}).exec("DELETE FROM documents")`], { encoding: "utf8" }).stderr);
      sync(fd);
    });
    expect(upgradeTwin(home)).toMatchObject({ from: 7 });
    expect(tried[0]).toMatch(/database is locked/);
  });

  it.each<UpgradeStop>(["copied", "upgraded", "checked", "snapshot"])("another program cannot write between %s and the rename", (at) => {
    const file = formatSeven();
    let tried: unknown = null;
    upgradeTwin(home, {
      stop: (step) => {
        if (step !== at) return;
        tried = spawnSync(process.execPath, ["-e", `const {DatabaseSync}=require("node:sqlite");new DatabaseSync(${JSON.stringify(file)}).exec("DELETE FROM documents")`], { encoding: "utf8" }).stderr;
      },
    });
    expect(tried).toMatch(/database is locked/);
    expect(rows(file).documents).toHaveLength(1);
  });

  it("a write that slipped in while the file was copied stops it", () => {
    // Reading a file by its bytes drops this process's own lock on it, so the moment after the copy is looked at again.
    const file = formatSeven();
    const copy = fs.copyFileSync;
    vi.spyOn(fs, "copyFileSync").mockImplementation((from, to, mode) => {
      copy(from, to, mode);
      expect(spawnSync(process.execPath, ["-e", `const {DatabaseSync}=require("node:sqlite");new DatabaseSync(${JSON.stringify(file)}).exec("UPDATE documents SET name='Late'")`]).status).toBe(0);
    });
    expect(() => upgradeTwin(home)).toThrow(HELD);
    vi.restoreAllMocks();
    expect(rows(file).documents).toMatchObject([{ name: "Late" }]);
    expect(beside()).toEqual([]);
  });
});

describe("what a stopped upgrade left", () => {
  const dead = () => spawnSync(process.execPath, ["-e", "0"]).pid;
  it("goes before the room is counted, and nothing else goes", () => {
    formatSeven();
    const pid = dead();
    const child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"]);
    try {
      const gone = ["", "-journal", "-wal", "-shm"].map((end) => `twin.db.upgrading-${pid}-0a1b2c3d${end}`);
      const stays = [`twin.db.upgrading-${child.pid}-0a1b2c3d`, `twin.db.upgrading-${pid}-0a1b2c3d.txt`, `my-twin.db.upgrading-${pid}-0a1b2c3d`, "twin.db.upgrading-notes", `twin.db.before-format-6-x`];
      for (const name of [...gone, ...stays]) fs.writeFileSync(path.join(home, name), "made up");
      fs.mkdirSync(path.join(home, `twin.db.upgrading-${pid}-ffffffff`));
      let counted: string[] = [];
      upgradeTwin(home, { freeBytes: () => { counted = fs.readdirSync(home); return Infinity; } });
      for (const name of gone) expect(counted).not.toContain(name);
      for (const name of [...stays, `twin.db.upgrading-${pid}-ffffffff`]) expect(fs.readdirSync(home)).toContain(name);
    } finally {
      child.kill();
    }
  });

  it("goes at the start of the window too, when the twin needs no upgrade any more", () => {
    makeDemo({ home, mode: "own" });
    const name = `twin.db.upgrading-${dead()}-0a1b2c3d`;
    fs.writeFileSync(path.join(home, name), "made up");
    expect(clearHalfMade(home)).toContain(name);
    expect(fs.existsSync(path.join(home, name))).toBe(false);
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
    expect(changes).toEqual({ 9: { suggestions: ["undo"] } });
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
    expect(pair(empty, "DELETE FROM k; INSERT INTO k VALUES (NULL, 'new'), ('c', 'c'), (NULL, 'b'), (NULL, 'a')")).not.toThrow();
    expect(pair("CREATE TABLE r (rowid TEXT); INSERT INTO r VALUES ('same'), ('same');", "UPDATE r SET rowid = 'other' WHERE _rowid_ = 2")).toThrow(/\br\b/);
  });

  it("fails on a table, a row or a column that is gone", () => {
    expect(pair(FACETS, "DROP TABLE facets")).toThrow(/facets/);
    expect(pair(LOOSE, "ALTER TABLE loose RENAME COLUMN word TO term")).toThrow(/loose/);
    // Also a column a step may change: changing is not dropping.
    expect(pair(FACETS, "ALTER TABLE facets DROP COLUMN value", { facets: ["value"] })).toThrow(/facets lost a column/);
    expect(pair(FACETS, "ALTER TABLE facets RENAME COLUMN value TO worth", { facets: ["value"] })).toThrow(/facets lost a column/);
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
    // Names that only look like theirs are the twin's own.
    for (const name of ["findXindex", "sqliteXown", "find_index_notes"]) expect(pair(`CREATE TABLE ${name} (id INTEGER PRIMARY KEY, v); INSERT INTO ${name} VALUES (1, 'a')`, `UPDATE ${name} SET v = 'b'`)).toThrow(name);
  });

  it("wants every view, trigger and index back as it was, unless a step names it", () => {
    const made = `${LOOSE} CREATE VIEW seen AS SELECT word FROM loose; CREATE INDEX by_word ON loose(word); CREATE TRIGGER told AFTER INSERT ON loose BEGIN DELETE FROM loose WHERE word = 'x'; END;`;
    expect(pair(made, "CREATE INDEX more ON loose(word)")).not.toThrow();
    for (const [name, kind] of [["seen", "VIEW"], ["by_word", "INDEX"], ["told", "TRIGGER"]] as const) {
      expect(pair(made, `DROP ${kind} ${name}`)).toThrow(name);
      expect(pair(made, `DROP ${kind} ${name}`, { [name]: [] })).not.toThrow();
    }
    expect(pair(made, "DROP INDEX by_word; CREATE INDEX by_word ON loose(word DESC)")).toThrow(/by_word/);
  });

  it("takes only names a step wrote down, not what every object has", () => {
    const odd = "CREATE TABLE t (id INTEGER PRIMARY KEY, v); CREATE VIEW toString AS SELECT v FROM t; CREATE TABLE constructor (id INTEGER PRIMARY KEY, v); INSERT INTO constructor VALUES (1, 'a');";
    expect(pair(odd, "")).not.toThrow();
    expect(pair(odd, "DROP VIEW toString")).toThrow(/toString/);
    expect(pair(odd, "UPDATE constructor SET v = 'b'")).toThrow(/a row of constructor/);
  });

  const EDGES = "CREATE TABLE career_edges (id INTEGER PRIMARY KEY, from_id INTEGER, to_id INTEGER, relation TEXT, invalidated_at TEXT);";
  const NODES = `${EDGES}
    CREATE TABLE career_nodes (id INTEGER PRIMARY KEY, kind TEXT, valid_from TEXT, valid_to TEXT, attributes TEXT, invalidated_at TEXT);
    INSERT INTO career_nodes VALUES (1, 'role', NULL, NULL, '{"start":"Mar 2019","end":"Present"}', NULL), (2, 'skill', NULL, NULL, 'not json', NULL);`;
  it("lets a step rewrite a date it names only when the app still reads the same one", () => {
    const named = { career_nodes: ["valid_from", "attributes"] };
    expect(pair(NODES, "UPDATE career_nodes SET valid_from = '2019-03' WHERE id = 1", named)).not.toThrow();
    expect(pair(NODES, "UPDATE career_nodes SET valid_from = '2019-04' WHERE id = 1", named)).toThrow(/career_nodes.*date/);
    expect(pair(NODES, `UPDATE career_nodes SET attributes = '{"start":"Mar 2019"}' WHERE id = 1`, named)).toThrow(/career_nodes.*date/);
  });

  it("reads the dates of a job with two employers as the app does: not from its words", () => {
    makeDemo({ home, mode: "own" });
    const file = twinDbPath(home);
    const now = "'2026-01-01T00:00:00Z'";
    run(file, `
      INSERT INTO career_nodes (id, kind, key, name, attributes, created_at, updated_at) VALUES
        (9001, 'role', 'k1', 'Frame builder', '{"start":"Mar 2019","end":"Present"}', ${now}, ${now}), (9002, 'employer', 'k2', 'Quill Cycles', '{}', ${now}, ${now}), (9003, 'employer', 'k3', 'Tin Lantern', '{}', ${now}, ${now});
      INSERT INTO career_edges (from_id, to_id, relation, confirmation_state, created_at, updated_at) VALUES (9001, 9002, 'role_at', 'owner_confirmed', ${now}, ${now}), (9001, 9003, 'role_at', 'owner_confirmed', ${now}, ${now});`);
    const compare = (change: string): { read: (string | null)[]; check: () => void } => {
      const other = path.join(root, `other-${Math.random()}.db`);
      fs.copyFileSync(file, other);
      run(other, change);
      const db = new DatabaseSync(other);
      const read = getCareerNode(9001, { db })!;
      db.close();
      return { read: [read.validFrom, read.validTo], check: () => {
        const [before, after] = [new DatabaseSync(file, { readOnly: true }), new DatabaseSync(other, { readOnly: true })];
        try { compareContents(before, after, { career_nodes: ["valid_from", "attributes"] }); } finally { before.close(); after.close(); }
      } };
    };
    const filled = compare("UPDATE career_nodes SET valid_from = '2019-03' WHERE id = 9001");
    expect(filled.read).toEqual(["2019-03", null]);
    expect(filled.check).toThrow(/career_nodes.*date/);
    const cleared = compare("UPDATE career_nodes SET attributes = '{}' WHERE id = 9001");
    expect(cleared.read).toEqual([null, null]);
    expect(cleared.check).not.toThrow();
  });
});

describe("a finished upgrade", () => {
  it("flushed the snapshot, then the folder, then the copy, before the rename, and the folder again after it", () => {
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
    expect(events).toEqual(process.platform === "win32" ? ["snapshot", "copy", "rename"] : ["snapshot", "folder", "copy", "rename", "folder"]);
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
