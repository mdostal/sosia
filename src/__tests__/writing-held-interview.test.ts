// The answers of a held interview stay out of the voice training (rt-106).
// Every person here is made up; every test makes its own twin.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { answerQuestion, catchUp, startInterview, takeBackAnswer } from "../interview/session.ts";
import { takeLock } from "../lock.ts";
import { holdRecording, releaseRecording } from "../record.ts";
import { followHolds } from "../writing-holds.ts";
import { holdInterview, openWriting, ownerSays, writingStatus } from "../writing.ts";
import { read, weaver } from "./interview-fixture.ts";

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW };
const OWN = "I rebuilt the big loom over one long weekend and it has run quietly since then.";
const PASTED = "The guild wrote that every member brings two finished pieces to the autumn table this year.";
const PRIVATE = "My prescription came late that week so the warping waited until the following Friday morning.";

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-interview-"));
  home = weaver(root);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const start = () => startInterview(home, { depth: "mid_career", now: NOW });
const say = (text: string, pasted = false) => answerQuestion(home, { text, ...(pasted ? { pasted } : {}) }, at);
const letGo = (recording: number) => { releaseRecording(home, recording); catchUp(home, recording, at); };
/** What training/voice.py itself reads from the store. */
const trained = (): string[] => (JSON.parse(execFileSync("python3", ["-B", "-c", "import json, sys; sys.path.insert(0, sys.argv[1]); import voice; print(json.dumps(voice.pieces(sys.argv[2], 'chat')))",
  path.resolve(import.meta.dirname, "../../training"), path.join(home, "writing.db")], { encoding: "utf8", stdio: "pipe" })) as Array<{ own: string }>).map((piece) => piece.own);
function writing<T>(work: (db: DatabaseSync) => T): T {
  const db = openWriting(home);
  try { return work(db); } finally { db.close(); }
}
const states = () => writing((db) => db.prepare("SELECT state, reason, owner_said AS said FROM pieces ORDER BY id").all().map((row) => ({ ...row })));
const counts = () => Object.fromEntries(writing(writingStatus).map((row) => [(row as { state: string }).state, Number((row as { pieces: number }).pieces)]));

describe("an interview that is held", () => {
  it("has none of its answers in what the training script reads, and gives them back as they were", () => {
    const recording = start();
    say(OWN);
    say(PASTED, true);
    const before = states();
    expect(trained()).toEqual([OWN]);
    holdRecording(home, recording);
    expect(trained()).toEqual([]);
    expect(counts()).toEqual({ held: 2 });
    letGo(recording);
    expect(trained()).toEqual([OWN]);
    expect(states()).toEqual(before);
  });

  it("keeps out an answer given while it is held", () => {
    const recording = start();
    holdRecording(home, recording);
    say(OWN);
    expect(trained()).toEqual([]);
    expect(states()).toMatchObject([{ state: "held", reason: "its interview is held" }]);
    letGo(recording);
    expect(trained()).toEqual([OWN]);
  });

  it("is held by an answer that looks private, earlier answers too, until that answer is taken back", () => {
    start();
    say(OWN);
    say(PRIVATE);
    expect(trained()).toEqual([]);
    takeBackAnswer(home, at);
    expect(trained()).toEqual([OWN]);
    expect(states().map((row) => row.state)).toEqual(["own", "left out"]);
  });

  it("leaves an answer the owner left out as left out", () => {
    const recording = start();
    say(OWN);
    say(PASTED);
    takeBackAnswer(home, at);
    holdRecording(home, recording);
    // And one taken back while it is held.
    say(PASTED);
    takeBackAnswer(home, at);
    letGo(recording);
    expect(states().map((row) => row.state)).toEqual(["own", "left out", "left out"]);
    expect(trained()).toEqual([OWN]);
  });

  it("keeps what the owner says about a waiting answer for when it is let go", () => {
    const recording = start();
    say(PASTED, true);
    holdRecording(home, recording);
    expect(writing((db) => ownerSays(db, "own", { kind: "chat" }))).toBe(1);
    expect(trained()).toEqual([]);
    letGo(recording);
    expect(trained()).toEqual([PASTED]);
    expect(states()).toMatchObject([{ state: "own", said: 1 }]);
  });

  it("does not take the name of the hold for a yes to what stands under it", () => {
    const recording = start();
    say(PASTED, true);
    holdRecording(home, recording);
    expect(writing((db) => ownerSays(db, "own", { reason: "its interview is held" }))).toBe(0);
    letGo(recording);
    expect(trained()).toEqual([]);
  });
});

/** A store as an earlier version left it: the interview held in the twin, its answer still "own". */
function fromBefore(): number {
  const recording = start();
  say(OWN);
  holdRecording(home, recording);
  writing((db) => db.exec("UPDATE pieces SET state = held_from_state, reason = held_from_reason; ALTER TABLE pieces DROP COLUMN held_from_state; ALTER TABLE pieces DROP COLUMN held_from_reason; ALTER TABLE pieces DROP COLUMN readers; PRAGMA user_version = 1"));
  expect(() => trained()).toThrow(/sosia writing status/);
  return recording;
}

describe("a store that is behind the twin", () => {
  it("still refuses training after openWriting adds columns without checking holds", () => {
    fromBefore();
    const versionBefore = writing((db) => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version));
    const hasColumn = writing((db) => (db.prepare("PRAGMA table_info(pieces)").all() as Array<{ name: string }>).some((c) => c.name === "held_from_state"));
    expect(hasColumn).toBe(true);
    expect(versionBefore).toBe(1);
    expect(() => trained()).toThrow(/sosia writing status/);
    followHolds(home);
    const versionAfter = writing((db) => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version));
    expect(versionAfter).toBe(2);
    expect(trained()).toEqual([]);
  });

  it("from before this, has the answers of a held interview out once the app starts", async () => {
    const recording = fromBefore();
    const app = await startServer({ home, session: new Session() });
    await app.close();
    expect(trained()).toEqual([]);
    letGo(recording);
    expect(trained()).toEqual([OWN]);
  });

  it("reconciles holds when switching to a folder through desktop pick", async () => {
    fromBefore();
    const empty = path.join(root, "empty");
    const session = new Session();
    const app = await startServer({
      home: empty,
      session,
      desktop: { resolve: (h) => h, close: () => {}, view: () => ({ override: false, login: false, background: false, menu: false }), pick: async () => home, set: () => {} },
    });
    try {
      const res = await fetch(`${app.url}api/desktop/pick`, {
        method: "POST",
        headers: { Origin: new URL(app.url).origin, Authorization: `Bearer ${session.key}` },
      });
      expect(res.status).toBe(200);
    } finally {
      await app.close();
    }
    expect(writing((db) => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version))).toBe(2);
    expect(trained()).toEqual([]);
  });

  it("is put right by the writing command before it counts", () => {
    fromBefore();
    const cli = path.resolve(import.meta.dirname, "../cli.ts");
    const status = JSON.parse(execFileSync(process.execPath, [cli, "writing", "status", "--home", home], { encoding: "utf8" })) as Array<{ state: string; pieces: number }>;
    expect(status.map(({ state, pieces }) => [state, pieces])).toEqual([["held", 1]]);
  });

  it("holds but does not let go while the folder is being changed", () => {
    const OTHER = "I wound twelve spools of unbleached linen before the afternoon rain started.";
    const released = start();
    say(OTHER);
    const releasedId = read(home, (db) => (db.prepare("SELECT external_id AS id FROM episodes WHERE id = ?").get(released) as { id: string }).id);
    holdRecording(home, released);
    releaseRecording(home, released);
    const held = start();
    say(OWN);
    const heldId = read(home, (db) => (db.prepare("SELECT external_id AS id FROM episodes WHERE id = ?").get(held) as { id: string }).id);
    holdRecording(home, held);
    writing((db) => {
      holdInterview(db, releasedId);
      db.prepare("UPDATE pieces SET state = held_from_state, reason = held_from_reason, held_from_state = NULL, held_from_reason = NULL WHERE substr(external_id, 1, ?) = ?")
        .run(heldId.length + 1, `${heldId}/`);
      db.exec("PRAGMA user_version = 1");
    });
    const free = takeLock(home, "record");
    try { followHolds(home); } finally { free(); }
    expect(trained()).toEqual([]);
    expect(states().map((row) => row.state)).toEqual(["held", "held"]);
    followHolds(home);
    expect(trained()).toEqual([OTHER]);
    expect(states().map((row) => row.state)).toEqual(["own", "held"]);
  });

  it("lets go what was written as held when the twin never kept the hold", () => {
    const recording = start();
    say(OWN);
    const external = read(home, (db) => (db.prepare("SELECT external_id AS id FROM episodes WHERE id = ?").get(recording) as { id: string }).id);
    writing((db) => holdInterview(db, external));
    expect(trained()).toEqual([]);
    followHolds(home);
    expect(trained()).toEqual([OWN]);
  });

  it("lets go an interview's answers when releaseRecording runs, without needing catchUp", () => {
    const recording = start();
    say(OWN);
    holdRecording(home, recording);
    expect(trained()).toEqual([]);
    releaseRecording(home, recording);
    expect(trained()).toEqual([OWN]);
  });

  it("holds the answers of an interview the twin no longer has", () => {
    start();
    say(OWN);
    const db = new DatabaseSync(path.join(home, "twin.db"));
    db.exec("PRAGMA foreign_keys = OFF; DELETE FROM episodes WHERE source = 'interview'");
    db.close();
    followHolds(home);
    expect(trained()).toEqual([]);
  });
});
