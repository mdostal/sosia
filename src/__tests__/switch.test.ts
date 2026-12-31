// so-15: the switch. All people, companies and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BACKUPS_DIR, BACKUP_SUFFIX, restoreBackup } from "../backup.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { getMeta, openTwin, twinDbPath } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { BusyError, takeLock } from "../lock.ts";
import { accept, addDocument, listSuggestions, suggest } from "../record.ts";
import { switchBack, switchCheck, switchOver, switchState } from "../switch.ts";

const OWNER = "Robin Vale";
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-11-20T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY).toISOString();
let dir: string, home: string, source: string;

function gigradarDb(): void {
  const db = new DatabaseSync(source);
  const skill = upsertCareerNode({ kind: "skill", name: "Soldering", fluencyTier: "working", confirmationState: "owner_confirmed" }, { db });
  addCareerEvidence({ nodeId: skill.id }, { sourceKind: "repo", source: "drone-board", passage: "Hand-soldered flight controller", ownerConfirmed: true }, { db });
  const other = upsertCareerNode({ kind: "skill", name: "Perl", fluencyTier: "rusty" }, { db });
  addCareerEvidence({ nodeId: other.id }, { sourceKind: "linkedin", source: "profile", passage: "Perl" }, { db });
  db.exec(`CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, title TEXT NOT NULL, occurred_at TEXT NOT NULL, body TEXT NOT NULL, metadata TEXT NOT NULL);
    INSERT INTO episodes VALUES (1, 'circleback', 'Kiln project', '2026-10-02T15:00:00Z', '# Call

## Transcript

- [0:05] **Robin Vale:** I rebuilt the kiln controller.
', '{}');
    CREATE TABLE sosia_differences (id INTEGER PRIMARY KEY AUTOINCREMENT, gig_key TEXT NOT NULL, requirement TEXT NOT NULL, gigradar TEXT NOT NULL, sosia TEXT NOT NULL, sosia_link TEXT, matters INTEGER NOT NULL, asked_at TEXT NOT NULL);
    CREATE TABLE sosia_asks (id INTEGER PRIMARY KEY AUTOINCREMENT, gig_key TEXT NOT NULL, asked INTEGER NOT NULL, answered INTEGER NOT NULL, differences INTEGER NOT NULL, reason TEXT, asked_at TEXT NOT NULL);`);
  const ask = db.prepare("INSERT INTO sosia_asks (gig_key, asked, answered, differences, asked_at) VALUES ('job-1', 3, 3, 0, ?)");
  for (const days of [20, 10, 1]) ask.run(daysAgo(days));
  // An old difference that mattered, before the two weeks, and a fresh one that does not matter.
  const diff = db.prepare("INSERT INTO sosia_differences (gig_key, requirement, gigradar, sosia, sosia_link, matters, asked_at) VALUES ('job-1', ?, ?, ?, ?, ?, ?)");
  diff.run("Kilns", "direct", "unknown", null, 1, daysAgo(18));
  diff.run("Soldering", "direct", "proven", `sosia:fact/${skill.id}`, 0, daysAgo(2));
  db.close();
}

const gig = (sql: string, ...args: Array<string | number | null>) => {
  const db = new DatabaseSync(source);
  db.prepare(sql).run(...args);
  db.close();
};
const twinFiles = () => fs.readdirSync(home).sort();
const mode = () => {
  const db = openTwin(home);
  try {
    return getMeta(db, "mode");
  } finally {
    db.close();
  }
};

function firstWaiting() {
  const db = openTwin(home);
  try {
    return listSuggestions(db, "waiting")[0];
  } finally {
    db.close();
  }
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-switch-"));
  home = path.join(dir, "twin");
  source = path.join(dir, "gigs.db");
  gigradarDb();
  importGigradar({ source, home, ownerNames: [OWNER], now: daysAgo(30) });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("the switch is compared first", () => {
  it("passes when every count and link matches and two weeks were quiet", () => {
    const check = switchCheck({ home, source, now: NOW });
    expect(check.ready).toBe(true);
    expect(check.stops).toEqual([]);
    expect(check.tables.career_nodes).toEqual({ gigradar: 2, twin: 2, same: true });
    expect(check.tables.episodes?.same).toBe(true);
    expect(check.quiet).toMatchObject({ answeredAsks: 3, mattering: 0, notMattering: 1 });
    expect(check.links.broken).toEqual([]);
    expect(check.links.checked).toBeGreaterThan(0);
  });

  it("changes nothing when only checked", () => {
    const before = fs.readFileSync(twinDbPath(home));
    switchCheck({ home, source, now: NOW });
    expect(fs.readFileSync(twinDbPath(home))).toEqual(before);
    expect(mode()).toBe("mirror");
  });

  it("does not happen when a count differs", async () => {
    gig("INSERT INTO episodes VALUES (2, 'circleback', 'Later call', '2026-11-01T10:00:00Z', 'x', '{}')");
    const before = twinFiles();
    await expect(switchOver({ home, source, solid: true, now: NOW })).rejects.toThrow(/episodes.*import again/s);
    expect(mode()).toBe("mirror");
    expect(twinFiles()).toEqual(before);
  });

  it("does not happen when a row differs and the count is the same", async () => {
    gig("UPDATE career_evidence SET passage = 'Soldered a different board' WHERE source = 'drone-board'");
    const check = switchCheck({ home, source, now: NOW });
    expect(check.ready).toBe(false);
    expect(check.tables.career_evidence).toEqual({ gigradar: 2, twin: 2, same: false });
    await expect(switchOver({ home, source, solid: true, now: NOW })).rejects.toThrow(/career_evidence/);
    expect(mode()).toBe("mirror");
  });

  it("does not happen when a link GigRadar holds to the twin does not open", async () => {
    gig("INSERT INTO sosia_differences (gig_key, requirement, gigradar, sosia, sosia_link, matters, asked_at) VALUES ('job-2', 'Perl', 'direct', 'proven', 'sosia:fact/999', 0, ?)", daysAgo(3));
    const check = switchCheck({ home, source, now: NOW });
    expect(check.links.broken).toContain("sosia:fact/999");
    await expect(switchOver({ home, source, solid: true, now: NOW })).rejects.toThrow(/sosia:fact\/999/);
    expect(mode()).toBe("mirror");
  });

  it("does not happen when a link inside the twin does not open", () => {
    const db = new DatabaseSync(twinDbPath(home));
    db.exec("PRAGMA foreign_keys = OFF; INSERT INTO career_evidence (target, source_kind, source, passage, created_at) VALUES ('node:777', 'linkedin', 'profile', 'Ghost', '2026-10-01')");
    db.close();
    const check = switchCheck({ home, source, now: NOW });
    expect(check.links.broken.some((link) => link.includes("node:777"))).toBe(true);
    expect(check.ready).toBe(false);
  });
});

describe("only when the owner calls Sosia solid and two weeks were quiet", () => {
  it("refuses without the owner's word, before anything is opened", async () => {
    await expect(switchOver({ home, source: path.join(dir, "missing.db"), solid: false, now: NOW })).rejects.toThrow(/solid/);
    expect(mode()).toBe("mirror");
  });

  it("refuses after a difference that matters in the last two weeks", async () => {
    gig("INSERT INTO sosia_differences (gig_key, requirement, gigradar, sosia, sosia_link, matters, asked_at) VALUES ('job-3', 'Kilns', 'direct', 'disputed', NULL, 1, ?)", daysAgo(5));
    expect(switchCheck({ home, source, now: NOW }).stops.join(" ")).toMatch(/difference that matters/);
    await expect(switchOver({ home, source, solid: true, now: NOW })).rejects.toThrow(/difference that matters/);
    expect(mode()).toBe("mirror");
  });

  it("refuses with fewer than two weeks of answered asks", async () => {
    gig("DELETE FROM sosia_asks WHERE asked_at < ?", daysAgo(14));
    await expect(switchOver({ home, source, solid: true, now: NOW })).rejects.toThrow(/two weeks/);
  });

  it("refuses when GigRadar has not asked in the last two weeks", async () => {
    gig("DELETE FROM sosia_asks WHERE asked_at > ?", daysAgo(14));
    await expect(switchOver({ home, source, solid: true, now: NOW })).rejects.toThrow(/last two weeks/);
  });

  it("counts an ask Sosia did not answer as not asked", () => {
    gig("UPDATE sosia_asks SET answered = 0, reason = 'timeout' WHERE asked_at > ?", daysAgo(14));
    expect(switchCheck({ home, source, now: NOW }).ready).toBe(false);
  });

  it("refuses while GigRadar holds interview proposals, until the interview runs in Sosia (so-24)", async () => {
    gig("CREATE TABLE interview_proposals (id INTEGER PRIMARY KEY, session_id INTEGER, status TEXT NOT NULL)");
    gig("INSERT INTO interview_proposals VALUES (1, 1, 'waiting')");
    const before = twinFiles();
    const check = switchCheck({ home, source, now: NOW });
    expect(check.ready).toBe(false);
    expect(check.stops.join("\n")).toMatch(/0 interview session\(s\) and 1 interview proposal\(s\).*so-24/);
    await expect(switchOver({ home, source, solid: true, now: NOW })).rejects.toThrow(/so-24/);
    expect(mode()).toBe("mirror");
    expect(twinFiles()).toEqual(before);
  });

  it("refuses while carried interview sessions have nowhere to go, even when they match (so-24)", () => {
    gig("CREATE TABLE interview_sessions (id INTEGER PRIMARY KEY, started_at TEXT NOT NULL)");
    gig("INSERT INTO interview_sessions VALUES (1, '2026-10-05T09:00:00Z')");
    importGigradar({ source, home, ownerNames: [OWNER], now: daysAgo(30) });
    const check = switchCheck({ home, source, now: NOW });
    expect(check.tables.interview_sessions).toMatchObject({ gigradar: 1, twin: 1, same: true });
    expect(check.ready).toBe(false);
    expect(check.stops).toEqual([expect.stringMatching(/1 interview session\(s\).*so-24/)]);
    expect(mode()).toBe("mirror");
  });

  it("refuses when GigRadar never asked Sosia", () => {
    gig("DROP TABLE sosia_asks");
    expect(switchCheck({ home, source, now: NOW }).stops.join(" ")).toMatch(/never asked/);
  });
});

describe("after the switch", () => {
  it("keeps a full backup that restores the mirror and its companion files", async () => {
    fs.writeFileSync(path.join(home, "theme"), "dark", { mode: 0o600 });
    await switchOver({ home, source, solid: true, now: NOW });
    const archives = fs.readdirSync(path.join(home, BACKUPS_DIR)).filter((name) => name.endsWith(BACKUP_SUFFIX));
    expect(archives).toHaveLength(1);
    const restored = path.join(dir, "restored");
    await restoreBackup({ file: path.join(home, BACKUPS_DIR, archives[0]!), home: restored });
    expect(switchState(restored, NOW).mode).toBe("mirror");
    expect(fs.readFileSync(path.join(restored, "theme"), "utf8")).toBe("dark");
    expect(switchCheck({ home: restored, source, now: NOW }).ready).toBe(true);
  });

  it("aborts before changing ownership when the full backup cannot be written", async () => {
    fs.writeFileSync(path.join(home, BACKUPS_DIR), "blocked destination", { mode: 0o600 });
    const before = fs.readFileSync(twinDbPath(home));
    await expect(switchOver({ home, source, solid: true, now: NOW })).rejects.toThrow();
    expect(fs.readFileSync(twinDbPath(home))).toEqual(before);
    expect(mode()).toBe("mirror");
    expect(twinFiles().some((name) => name.includes("before-switch"))).toBe(false);
    const release = takeLock(home, "backup");
    release();
  });

  it("aborts when the backup cannot pass a full restore check", async () => {
    // The archive can carry these bytes, but restoring must reject a damaged voice store.
    fs.writeFileSync(path.join(home, "voice.db"), "damaged synthetic voice store", { mode: 0o600 });
    const before = fs.readFileSync(twinDbPath(home));
    await expect(switchOver({ home, source, solid: true, now: NOW })).rejects.toThrow();
    expect(fs.readFileSync(twinDbPath(home))).toEqual(before);
    expect(mode()).toBe("mirror");
    expect(twinFiles().some((name) => name.includes("before-switch"))).toBe(false);
  });

  it("the twin owns its records, the mirror is kept, and import refuses", async () => {
    const done = await switchOver({ home, source, solid: true, now: NOW });
    expect(done.wayBackUntil).toBe(new Date(NOW.getTime() + 14 * DAY).toISOString());
    expect(fs.existsSync(path.join(home, done.snapshot))).toBe(true);
    expect(mode()).toBe("own");
    expect(switchState(home, NOW)).toMatchObject({ mode: "own", switchedAt: NOW.toISOString(), wayBackUntil: done.wayBackUntil, wayBack: true });
    expect(() => importGigradar({ source, home, ownerNames: [OWNER] })).toThrow(/owns its records/);
    await expect(switchOver({ home, source, solid: true, now: NOW })).rejects.toThrow(/already owns/);
  });

  it("a yes is written, where a mirror refused it", async () => {
    expect(() => addDocument(home, { name: "notes.txt", text: "I weld aluminium frames." })).toThrow(/mirror/);
    await switchOver({ home, source, solid: true, now: NOW });
    const { link } = addDocument(home, { name: "notes.txt", text: "I weld aluminium frames." }, { now: daysAgo(1) });
    const s = { source: link, change: { do: "fact" as const, kind: "skill" as const, name: "Welding" }, passage: "I weld aluminium frames." };
    expect(suggest(home, s)).toBe("added");
    const waiting = firstWaiting();
    expect(accept(home, [waiting!.id], { now: NOW.toISOString() })).toHaveLength(1);
  });

  it("refuses while the folder is locked, and changes nothing", async () => {
    const release = takeLock(home, "backup");
    try {
      await expect(switchOver({ home, source, solid: true, now: NOW })).rejects.toThrow(BusyError);
    } finally {
      release();
    }
    expect(mode()).toBe("mirror");
  });
});

describe("the way back within two weeks", () => {
  it("names everything written since, and changes nothing without yes", async () => {
    await switchOver({ home, source, solid: true, now: NOW });
    const { link } = addDocument(home, { name: "notes.txt", text: "I weld aluminium frames." });
    suggest(home, { source: link, change: { do: "fact", kind: "skill", name: "Welding" }, passage: "I weld aluminium frames." });
    const waiting = firstWaiting();
    const [fact] = accept(home, [waiting!.id], { now: NOW.toISOString() });

    const looked = switchBack({ home, now: new Date(NOW.getTime() + 3 * DAY) });
    expect(looked.done).toBe(false);
    expect(looked.writtenSince).toEqual(expect.arrayContaining([link, `sosia:suggestion/${waiting!.id}`, fact!.link]));
    expect(looked.writtenSince.some((l) => l.startsWith("sosia:evidence/"))).toBe(true);
    expect(mode()).toBe("own");

    const went = switchBack({ home, yes: true, now: new Date(NOW.getTime() + 3 * DAY) });
    expect(went.done).toBe(true);
    expect(went.writtenSince).toEqual(looked.writtenSince);
    expect(fs.existsSync(path.join(home, went.keptAs!))).toBe(true);
    expect(mode()).toBe("mirror");
    expect(switchState(home, NOW).wayBack).toBe(false);
    // GigRadar owns again: the next import replaces the twin.
    expect(() => importGigradar({ source, home, ownerNames: [OWNER] })).not.toThrow();
  });

  it("says nothing was written when nothing was", async () => {
    await switchOver({ home, source, solid: true, now: NOW });
    expect(switchBack({ home, now: NOW }).writtenSince).toEqual([]);
  });

  it("refuses after two weeks", async () => {
    await switchOver({ home, source, solid: true, now: NOW });
    expect(() => switchBack({ home, yes: true, now: new Date(NOW.getTime() + 15 * DAY) })).toThrow(/two weeks/);
    expect(mode()).toBe("own");
  });

  it("refuses on a twin that never switched", () => {
    expect(() => switchBack({ home, now: NOW })).toThrow(/did not switch/);
  });
});
