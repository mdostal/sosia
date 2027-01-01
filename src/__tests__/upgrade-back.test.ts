// The way back after an upgrade (rt-43): what would be lost is said first, the
// file from before comes back without what was forgotten since, and nothing
// upgrades it again until the owner asks. Made-up twins only.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { isLeftOut, LEFT_OUT, makeBackup } from "../backup.ts";
import { runAutomaticBackup } from "../automatic-backup.ts";
import { makeDemo } from "../demo.ts";
import { forget } from "../forget.ts";
import { openTwin, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { BusyError, takeLock } from "../lock.ts";
import { addNeighbour, neighboursView, openNeighbours, setNames } from "../neighbours.ts";
import { accept, acceptLineIn, addText, addTranscript, holdRecording, listSuggestions, MirrorError, refuse, sayNoToFact, sayYesToFact, suggestFromLines } from "../record.ts";
import { upsertCareerNode } from "../graph/index.ts";
import { LAST_VERSION, NothingToGoBackError, upgradeBack } from "../upgrade-back.ts";
import { upgradeHeld, UpgradeHeldError, writeUpgradeHeld } from "../upgrade-held.ts";
import { twinFormat, upgradeTwin, type UpgradeStop } from "../upgrade.ts";

const CLI = path.resolve(import.meta.dirname, "..", "cli.ts");
const MARKER = "zq7731xq";
const UPGRADED = new Date("2026-07-01T10:00:00.000Z");
const SNAPSHOT = "twin.db.before-format-7-2026-07-01T10-00-00Z";
const BACK = new Date("2026-07-02T10:00:00.000Z");
const KEPT = "twin.db.before-back-2026-07-02T10-00-00Z";
const NOTHING = { yeses: 0, noes: 0, added: 0, recordings: 0, heldRecordings: 0, ties: 0, automatic: 0, holds: 0 };
const HELD = "This twin is as it was before the update. This version leaves it alone until you ask for the update: `sosia upgrade`.";

let root: string;
let home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-upgrade-back-"));
  home = path.join(root, "home");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function run<T>(file: string, work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(file);
  try {
    return work(db);
  } finally {
    db.close();
  }
}
const file = () => twinDbPath(home);
const bytes = (name = "twin.db") => fs.readFileSync(path.join(home, name)).toString("base64");
/** Every file in the folder with its bytes. */
const folder = (): Record<string, string> => Object.fromEntries(fs.readdirSync(home, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [path.relative(home, path.join(e.parentPath, e.name)), fs.readFileSync(path.join(e.parentPath, e.name)).toString("base64")]));
/** Every row of every ordinary table, to compare two twins by content. */
const rows = (name: string) =>
  run(path.join(home, name), (db) =>
    Object.fromEntries((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name").all() as Array<{ name: string }>).map((t) => [t.name, JSON.stringify(db.prepare(`SELECT * FROM "${t.name}"`).all(), (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v))])),
  );

/** The simplest older twin: format 7 had no piece_origin and no identity of its own. */
function older(mode: "own" | "mirror" = "own"): void {
  makeDemo({ home, mode });
  if (mode === "own") addText(home, { name: "Glaze notes", text: `I mixed the ${MARKER} glaze.\nI fired the kiln.` });
  run(file(), (db) => db.exec("DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version = 7;"));
}
function upgraded(mode: "own" | "mirror" = "own"): void {
  older(mode);
  expect(upgradeTwin(home, { now: UPGRADED })).toMatchObject({ from: 7, snapshot: SNAPSHOT });
}
/** After the upgrade: a document, a yes on a line of it, and a paper that is held (as the story rt-54a will write it). */
function lived(): void {
  const added = addText(home, { name: "Raku notes", text: "Raku firing.\nI fire raku in the pit every spring." });
  suggestFromLines(home, { document: added.id, from: 2, change: { do: "fact", kind: "skill", name: "Raku firing" } });
  const db = openTwin(home);
  const waiting = listSuggestions(db, "waiting").find((s) => s.change.name === "Raku firing")!;
  db.close();
  accept(home, [waiting.id]);
  run(file(), (d) => d.exec(`INSERT OR REPLACE INTO paper_holds (document_id, state, "by", looked_at) SELECT id, CASE id WHEN ${added.id} THEN 'held' ELSE 'free' END, 'owner', '2026-07-01' FROM documents`));
}
function wentBack(): void {
  upgraded();
  upgradeBack(home, { yes: true, now: BACK });
}
const env = () => ({ ...process.env, SOSIA_HOME: path.join(root, "not-this-one"), XDG_DATA_HOME: path.join(root, "data") }) as Record<string, string>;
const cli = (...args: string[]) => JSON.parse(execFileSync(process.execPath, [CLI, ...args, "--home", home], { encoding: "utf8", env: env() })) as Record<string, unknown>;

describe("what going back would lose", () => {
  it("is said by the command without --yes, which writes nothing", () => {
    upgraded();
    const before = folder();
    expect(cli("upgrade", "back")).toEqual({ wentBack: false, to: 7, snapshot: SNAPSHOT, installVersion: "0.8.0", lost: NOTHING, toGoBack: "sosia upgrade back --yes" });
    expect(folder()).toEqual(before);
  });

  it("goes nowhere when the command has a word too many", () => {
    upgraded();
    const before = folder();
    expect(() => cli("upgrade", "back", "7", "--yes")).toThrow("sosia upgrade back");
    expect(folder()).toEqual(before);
  });

  it("counts what was added, accepted and held since", () => {
    upgraded();
    lived();
    const before = folder();
    expect(upgradeBack(home).lost).toEqual({ ...NOTHING, yeses: 1, added: 1, holds: 1 });
    expect(folder()).toEqual(before);
  });

  it("counts ties and yeses nobody was asked about among the yeses, and not a yes given before", () => {
    older();
    const yes = (db: DatabaseSync, name: string, what: string, auto = false) =>
      db.exec(`INSERT INTO suggestions (from_source, what, passage, fingerprint, state, made_at${auto ? ", accepted_by" : ""}) VALUES ('made up', '${what}', 'x', '${name}', 'yes', '2026-07-01'${auto ? ", 'auto'" : ""})`);
    run(file(), (db) => {
      yes(db, "earlier", '{"do":"tie"}');
      db.exec("INSERT INTO suggestions (from_source, what, passage, fingerprint, state, made_at) VALUES ('made up', '{}', 'x', 'waited', 'waiting', '2026-07-01')");
    });
    upgradeTwin(home, { now: UPGRADED });
    run(file(), (db) => {
      db.exec("UPDATE suggestions SET state = 'yes', accepted_by = 'owner' WHERE fingerprint = 'waited'");
      yes(db, "tie", '{"do":"tie"}');
      yes(db, "auto", '{"do":"fact"}', true);
    });
    expect(upgradeBack(home).lost).toEqual({ ...NOTHING, yeses: 3, ties: 1, automatic: 1 });
  });

  it("counts noes, recordings added and recordings held since, and none from before", () => {
    makeDemo({ home, mode: "own" });
    const talk = (name: string, word: string) => addTranscript(home, { name, date: "2026-06-01", text: `Robin: I ${word} the kiln every week.\nAva: How long does it take?` }).id;
    const note = addText(home, { name: "Pit notes", text: "I fire raku.\nI cast iron.\nI weave baskets." });
    const asks = (line: number, name: string) => {
      suggestFromLines(home, { document: note.id, from: line, change: { do: "fact", kind: "skill", name } });
      const db = openTwin(home);
      const { id } = listSuggestions(db, "waiting").find((s) => s.change.name === name)!;
      db.close();
      return id;
    };
    const facts = run(file(), (db) => ["Glaze mixing", "Kiln repair", "Slip casting"].map((name) => upsertCareerNode({ kind: "skill", name }, { db }).id));
    const [before, held] = [talk("Before", "load"), talk("Held before", "open")];
    holdRecording(home, held);
    refuse(home, [asks(1, "Raku")]);
    const waits = asks(2, "Iron casting");
    asks(3, "Basket weaving");
    sayNoToFact(home, facts[0]!);
    run(file(), (db) => db.exec("DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version = 7;"));
    upgradeTwin(home, { now: UPGRADED });
    expect(upgradeBack(home).lost).toEqual(NOTHING);

    refuse(home, [waits]);
    expect(upgradeBack(home).lost).toEqual({ ...NOTHING, noes: 1 });
    // A no and a yes to a fact itself are the owner's too.
    sayNoToFact(home, facts[1]!);
    sayYesToFact(home, facts[2]!);
    expect(upgradeBack(home).lost).toEqual({ ...NOTHING, noes: 2, yeses: 1 });
    holdRecording(home, before);
    expect(upgradeBack(home).lost).toEqual({ ...NOTHING, noes: 2, yeses: 1, heldRecordings: 1 });
    // A new one is gone whole, held or not: it counts once.
    holdRecording(home, talk("After", "unload"));
    expect(upgradeBack(home).lost).toEqual({ ...NOTHING, noes: 2, yeses: 1, heldRecordings: 1, recordings: 1 });
  });

  it("counts a direct yes and a later suggestion yes on the same fact as two yeses, and a combined card yes as one", () => {
    upgraded();
    const wood = run(file(), (db) => upsertCareerNode({ kind: "skill", name: "Wood firing" }, { db }));
    sayYesToFact(home, wood.id);
    expect(upgradeBack(home).lost.yeses).toBe(1);
    const note = addText(home, { name: "Kiln log", text: "I lead wood firing at advanced level." });
    suggestFromLines(home, { document: note.id, from: 1, change: { do: "level", kind: "skill", name: "Wood firing", level: "advanced" } });
    const db = openTwin(home);
    const levelSug = listSuggestions(db, "waiting").find((s) => s.change.name === "Wood firing")!;
    db.close();
    accept(home, [levelSug.id]);
    expect(upgradeBack(home).lost.yeses).toBe(2);

    // A career-card line yes that confirms a waiting fact in the same answer still counts once.
    const ash = run(file(), (db) => upsertCareerNode({ kind: "skill", name: "Ash glaze" }, { db }));
    const note2 = addText(home, { name: "Glaze log", text: "I mix ash glaze for stoneware." });
    suggestFromLines(home, { document: note2.id, from: 1, change: { do: "fact", kind: "skill", name: "Ash glaze" } });
    const db2 = openTwin(home);
    const ashSug = listSuggestions(db2, "waiting").find((s) => s.change.name === "Ash glaze")!;
    db2.close();
    run(file(), (d) => acceptLineIn(d, { ids: [ashSug.id], fact: ash.id, change: { do: "fact", kind: "skill", name: "Ash glaze" }, edit: false }, "2026-07-02T09:00:00Z"));
    expect(upgradeBack(home).lost.yeses).toBe(3);
  });

  it("does not count paper holds that already existed in the snapshot", () => {
    makeDemo({ home, mode: "own" });
    const [before, after, free] = [1, 2, 3].map((n) => addText(home, { name: `Note ${n}`, text: `Kiln entry ${n}.` }).id);
    run(file(), (d) => d.exec(`INSERT OR REPLACE INTO paper_holds (document_id, state, "by", looked_at) VALUES (${before}, 'held', 'owner', '2026-06-01'); DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version = 7;`));
    upgradeTwin(home, { now: UPGRADED });
    expect(upgradeBack(home).lost.holds).toBe(0);
    run(file(), (d) => d.exec(`INSERT OR REPLACE INTO paper_holds (document_id, state, "by", looked_at) VALUES (${after}, 'held', 'owner', '2026-07-02'), (${free}, 'free', 'owner', '2026-07-02');`));
    expect(upgradeBack(home).lost.holds).toBe(1);
  });

  it("names a version for every format there is", () => {
    expect(LAST_VERSION).toEqual({ 1: "0.6.0", 2: "0.6.0", 3: "0.6.0", 4: "0.7.1", 5: "0.7.3", 6: "0.8.0", 7: "0.8.0", 8: "0.13.0", 9: "0.14.0", 10: "0.14.0", 11: "0.17.0" });
    expect(LAST_VERSION[TWIN_FORMAT]).toBeDefined();
  });
});

describe("going back", () => {
  it("puts the file from before in place and keeps today's", () => {
    upgraded();
    lived();
    const snapshot = bytes(SNAPSHOT);
    const today = rows("twin.db");
    expect(upgradeBack(home, { yes: true, now: BACK })).toMatchObject({ to: 7, snapshot: SNAPSHOT, installVersion: "0.8.0", kept: KEPT, lost: { yeses: 1, added: 1, holds: 1 } });
    expect(twinFormat(home)).toBe(7);
    expect(rows("twin.db")).toEqual(rows(SNAPSHOT));
    expect(bytes(SNAPSHOT)).toBe(snapshot);
    expect(rows(KEPT)).toEqual(today);
    expect(fs.readdirSync(home).filter((n) => /restoring|\.tmp$|sosia\.lock|-wal$|-shm$|-journal$/.test(n))).toEqual([]);
    expect(JSON.parse(fs.readFileSync(path.join(home, "upgrade-held.json"), "utf8"))).toEqual({ format: 7, at: BACK.toISOString(), installVersion: "0.8.0" });
    if (process.platform !== "win32") for (const name of ["twin.db", "upgrade-held.json"]) expect(fs.statSync(path.join(home, name)).mode & 0o777).toBe(0o600);
  });

  it("keeps what waits in the log of today's twin, and never lets that log near the old file", () => {
    upgraded();
    // A program that was killed leaves its log beside the twin.
    const killed = spawnSync(process.execPath, ["-e", `const { DatabaseSync } = require("node:sqlite"); const db = new DatabaseSync(process.argv[1]); db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; INSERT INTO twin_meta VALUES ('late', 'kept')"); process.kill(process.pid, "SIGKILL");`, file()]);
    expect(killed.signal).toBe("SIGKILL");
    expect(fs.statSync(`${file()}-wal`).size).toBeGreaterThan(0);
    upgradeBack(home, { yes: true, now: BACK });
    const late = (name: string) => run(path.join(home, name), (db) => db.prepare("SELECT value FROM twin_meta WHERE key = 'late'").get());
    expect(late(KEPT)).toEqual({ value: "kept" });
    expect(late("twin.db")).toBeUndefined();
    expect(rows("twin.db")).toEqual(rows(SNAPSHOT));
  });

  it("is refused while another program reads the twin or changes the folder", () => {
    upgraded();
    const before = folder();
    const other = new DatabaseSync(file());
    other.exec("BEGIN");
    other.prepare("SELECT count(*) FROM career_nodes").get();
    expect(() => upgradeBack(home, { yes: true })).toThrow(/has the twin open.*Nothing was changed/);
    other.close();
    const release = takeLock(home, "backup");
    expect(() => upgradeBack(home, { yes: true })).toThrow(BusyError);
    release();
    expect(folder()).toEqual(before);
  });

  it.each([["the snapshot was cleaned too", false], ["the snapshot came from elsewhere with it", true]])("leaves out a paper forgotten since, when %s", (_how, putBack) => {
    upgraded();
    const old = fs.readFileSync(path.join(home, SNAPSHOT));
    const db = openTwin(home);
    const { id } = db.prepare("SELECT id FROM documents WHERE name = 'Glaze notes'").get() as { id: number };
    db.close();
    forget(home, `sosia:document/${id}`);
    if (putBack) fs.writeFileSync(path.join(home, SNAPSHOT), old);
    upgradeBack(home, { yes: true, now: BACK });
    expect(fs.readFileSync(file()).includes(MARKER)).toBe(false);
    expect(JSON.stringify(rows("twin.db"))).not.toContain(MARKER);
    expect(run(file(), (d) => d.prepare("SELECT count(*) AS n FROM find_index WHERE find_index MATCH ?").get(MARKER))).toEqual({ n: 0 });
    // The snapshot itself is never written here.
    if (putBack) expect(fs.readFileSync(path.join(home, SNAPSHOT)).equals(old)).toBe(true);
  });

  it("takes the newer of two snapshots by its stamp, whatever its format or its date on disk", () => {
    upgraded();
    const older = path.join(home, "twin.db.before-format-6-2026-06-30T10-00-00Z");
    fs.copyFileSync(path.join(home, SNAPSHOT), older);
    run(older, (db) => db.exec("PRAGMA user_version = 6"));
    fs.utimesSync(path.join(home, SNAPSHOT), 1, 1);
    // Not from an upgrade.
    fs.writeFileSync(path.join(home, "twin.db.before-switch-2026-08-01T10-00-00Z"), "made up");
    expect(upgradeBack(home)).toMatchObject({ to: 7, snapshot: SNAPSHOT });
    // Two upgrades within one second: the second name got an ending.
    const later = `${SNAPSHOT}-0a1b2c`;
    fs.copyFileSync(path.join(home, SNAPSHOT), path.join(home, later));
    expect(upgradeBack(home)).toMatchObject({ snapshot: later });
  });

  it("refuses a mirror and changes nothing", () => {
    upgraded("mirror");
    const before = folder();
    expect(() => upgradeBack(home, { yes: true })).toThrow(MirrorError);
    expect(folder()).toEqual(before);
  });

  it("refuses a file from before this twin owned its records", () => {
    upgraded();
    run(path.join(home, SNAPSHOT), (db) => db.exec("UPDATE twin_meta SET value = 'mirror' WHERE key = 'mode'"));
    const before = folder();
    expect(() => upgradeBack(home, { yes: true })).toThrow(/mirror/);
    expect(() => upgradeBack(home)).toThrow(NothingToGoBackError);
    expect(folder()).toEqual(before);
  });

  it("says there is nothing to go back to without such a file, or once it went back", () => {
    makeDemo({ home, mode: "own" });
    const before = folder();
    for (const yes of [false, true]) expect(() => upgradeBack(home, { yes })).toThrow(/nothing to go back to/);
    expect(folder()).toEqual(before);
    const said = spawnSync(process.execPath, [CLI, "upgrade", "back", "--home", home], { encoding: "utf8", env: env() });
    expect(said.status).toBe(1);
    expect(said.stderr).toMatch(/nothing to go back to/);
    fs.rmSync(home, { recursive: true });
    wentBack();
    const back = folder();
    expect(() => upgradeBack(home, { yes: true })).toThrow(/nothing to go back to/);
    expect(folder()).toEqual(back);
  });

  it("refuses a damaged old file and leaves today's twin", () => {
    upgraded();
    const old = path.join(home, SNAPSHOT);
    const whole = fs.readFileSync(old);
    // Its first page still says what it is; the rest is gone.
    fs.writeFileSync(old, Buffer.concat([whole.subarray(0, 4096), Buffer.alloc(whole.length - 4096, 7)]));
    const before = folder();
    expect(() => upgradeBack(home, { yes: true })).toThrow();
    expect(folder()).toEqual(before);
  });

  it("clears a copy left by a process that is gone, and no other", () => {
    upgraded();
    const gone = spawnSync(process.execPath, ["-e", ""]).pid;
    fs.writeFileSync(path.join(home, `twin.db.restoring-${gone}-0a1b2c3d`), MARKER);
    fs.writeFileSync(path.join(home, "twin.db.restoring-notes"), "made up");
    upgradeBack(home, { yes: true, now: BACK });
    expect(fs.readdirSync(home).filter((n) => n.includes("restoring"))).toEqual(["twin.db.restoring-notes"]);
  });
});

describe("stopped on the way back", () => {
  it.each(["copied", "kept", "marked"] as const)("at %s leaves today's twin, which opens", (at) => {
    upgraded();
    lived();
    const before = folder();
    expect(() => upgradeBack(home, { yes: true, stop: (step) => { if (step === at) throw new Error("stopped"); } })).toThrow("stopped");
    const { "upgrade-held.json": mark, ...rest } = folder();
    expect(rest).toEqual(before);
    expect(mark !== undefined).toBe(at === "marked");
    openTwin(home).close();
    expect(twinFormat(home)).toBe(TWIN_FORMAT);
  });

  it("killed right after the mark, today's twin opens too", () => {
    upgraded();
    const today = bytes();
    const script = `import { upgradeBack } from ${JSON.stringify(new URL("../upgrade-back.ts", import.meta.url).href)}; upgradeBack(process.argv[1], { yes: true, stop: (step) => { if (step === "marked") process.kill(process.pid, "SIGKILL"); } });`;
    expect(spawnSync(process.execPath, ["--input-type=module", "-e", script, home]).signal).toBe("SIGKILL");
    expect(upgradeHeld(home, 7)).not.toBeNull();
    expect(bytes()).toBe(today);
    openTwin(home).close();
    // Asked again, it goes back.
    upgradeBack(home, { yes: true });
    expect(twinFormat(home)).toBe(7);
  });
});

describe("a twin that went back", () => {
  it("is left byte for byte by openTwin, forget and an upgrade nobody asked for", async () => {
    wentBack();
    const before = folder();
    for (const work of [() => openTwin(home), () => forget(home, "sosia:document/1"), () => upgradeTwin(home), () => addText(home, { name: "x", text: "Something new." })]) {
      expect(work).toThrow(UpgradeHeldError);
      expect(work).toThrow(HELD);
      expect(folder()).toEqual(before);
    }
    await expect(makeBackup({ home, to: path.join(root, "nope.sosia") })).rejects.toThrow(UpgradeHeldError);
    expect(fs.existsSync(path.join(root, "nope.sosia"))).toBe(false);
    expect(folder()).toEqual(before);
    const auto = await runAutomaticBackup({ home });
    expect(auto.lastSuccess).toBeNull();
    expect(auto.error).toBeNull();
    expect(folder()).toEqual(before);
  });

  it("is left byte for byte when the app starts and is asked", async () => {
    wentBack();
    const before = bytes();
    const session = new Session();
    const server = await startServer({ home, session });
    try {
      const origin = `http://127.0.0.1:${server.port}`;
      const start = await fetch(`${origin}/api/start`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
      const { key } = (await start.json()) as { key: string };
      const answer = await fetch(`${origin}/api/status`, { headers: { origin, authorization: `Bearer ${key}` } });
      expect(answer.ok).toBe(false);
      expect(((await answer.json()) as { error: { code: string } }).error.code).toBe("gone_back");
    } finally {
      await server.close();
    }
    expect(bytes()).toBe(before);
    expect(upgradeHeld(home, 7)).not.toBeNull();
  });

  it("is left byte for byte when sosia mcp starts and is asked", async () => {
    wentBack();
    const before = bytes();
    const client = new Client({ name: "made-up", version: "1" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, "mcp", "--home", home], env: env(), stderr: "pipe" }));
    try {
      const answer = (await client.callTool({ name: "twin_status", arguments: {} })) as { isError?: boolean; content: Array<{ text: string }> };
      expect(answer.isError).toBe(true);
      expect(JSON.parse(answer.content[0]!.text)).toMatchObject({ error: HELD });
    } finally {
      await client.close();
    }
    expect(bytes()).toBe(before);
    expect(upgradeHeld(home, 7)).not.toBeNull();
  });

  it("does not log a neighbour call as answered when the twin is gone back", async () => {
    upgraded();
    const db = openNeighbours(home);
    const made = addNeighbour(db, { name: "Helper", reads: ["status", "find"] });
    setNames(db, true);
    db.close();
    upgradeBack(home, { yes: true, now: BACK });
    const client = new Client({ name: "Helper", version: "1" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, "mcp", "--home", home, "--as", "Helper"], env: { ...env(), SOSIA_TOKEN: made.token }, stderr: "pipe" }));
    try {
      const answer = (await client.callTool({ name: "twin_find", arguments: { query: "kiln" } })) as { isError?: boolean; content: Array<{ text: string }> };
      expect(answer.isError).toBe(true);
      expect(JSON.parse(answer.content[0]!.text)).toMatchObject({ error: HELD });
    } finally {
      await client.close();
    }
    expect(neighboursView(home).neighbours[0]?.lastAnswer).toBeNull();
  });

  it("is upgraded by sosia upgrade, which takes the mark away", () => {
    wentBack();
    expect(cli("upgrade")).toMatchObject({ upgraded: true, from: 7, to: TWIN_FORMAT });
    expect(fs.existsSync(path.join(home, "upgrade-held.json"))).toBe(false);
    openTwin(home).close();
    // And the way back is there again, from the newer snapshot.
    expect(upgradeBack(home).to).toBe(7);
  });

  it.each<UpgradeStop>(["planned", "copied", "upgraded", "checked", "snapshot"])("keeps its bytes and its mark when an asked upgrade stops at %s", (at) => {
    wentBack();
    const before = folder();
    expect(() => upgradeTwin(home, { asked: true, stop: (step) => { if (step === at) throw new Error("stopped"); } })).toThrow("stopped");
    expect(folder()).toEqual(before);
    expect(() => openTwin(home)).toThrow(UpgradeHeldError);
  });
});

describe("the mark", () => {
  it("counts only for its own format", () => {
    older();
    expect(upgradeHeld(home, 7)).toBeNull();
    writeUpgradeHeld(home, { format: 6, at: "2026-07-02T10:00:00.000Z", installVersion: "0.8.0" });
    expect(upgradeHeld(home, 7)).toBeNull();
    openTwin(home).close();
    expect(twinFormat(home)).toBe(TWIN_FORMAT);
  });

  it("that cannot be read still holds, until the owner asks", () => {
    older();
    fs.writeFileSync(path.join(home, "upgrade-held.json"), "{ half");
    expect(() => openTwin(home)).toThrow(UpgradeHeldError);
    expect(upgradeTwin(home, { asked: true })).toMatchObject({ from: 7 });
    expect(fs.existsSync(path.join(home, "upgrade-held.json"))).toBe(false);
  });

  it("stays out of a backup, and the backup says so", async () => {
    upgraded();
    writeUpgradeHeld(home, { format: 7, at: "2026-07-02T10:00:00.000Z", installVersion: "0.8.0" });
    expect(isLeftOut("upgrade-held.json")).toBe(true);
    expect(LEFT_OUT.find(({ what }) => what === "upgrade-held.json")?.why).toBeTruthy();
    const made = await makeBackup({ home, to: path.join(root, "out.sosia") });
    const paths = run(made.file, (db) => (db.prepare("SELECT path FROM files").all() as Array<{ path: string }>).map((row) => row.path));
    expect(paths).toContain("twin.db");
    expect(paths).not.toContain("upgrade-held.json");
  });
});
