// The cards about how the owner sounds, in the window and from the command
// line (vt-01). Every twin here is the made-up demo; every voice, card and
// key is made up. No real twin is opened.
import { createHash } from "node:crypto";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { makeBackup, restoreBackup } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { twinDbPath } from "../home.ts";
import { addDeck } from "../voice/cards.ts";
import { openVoice, voicePath, VOICE_STEPS } from "../voice/store.ts";

const CLI = path.resolve(import.meta.dirname, "../cli.ts");
const VOICES = ["early-made-up", "later-made-up"];

let dir: string;
let child: ChildProcess | null = null;
const servers: AppServer[] = [];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-voice-app-"));
});
afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  if (child && child.exitCode === null && child.signalCode === null) {
    const gone = new Promise((resolve) => child!.once("exit", resolve));
    child.kill("SIGTERM");
    await gone;
  }
  child = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

function deck(count: number, test: number[] = []) {
  return Array.from({ length: count }, (_, k) => ({
    id: `invented-${k}`,
    to: "a made-up neighbour",
    about: `invented moment ${k}`,
    plain: `Plain draft ${k} about a borrowed rake.`,
    versions: [
      { voice: VOICES[0], text: `Hey, draft ${k}: the rake is back Friday.` },
      { voice: VOICES[1], text: `Hello, draft ${k}: I will return the rake on Friday.` },
    ],
    teaches: !test.includes(k),
  }));
}

function home(name: string, mode: "own" | "mirror" = "own", cards = 12): string {
  const where = path.join(dir, name);
  makeDemo({ home: where, mode });
  const db = openVoice(where);
  try {
    addDeck(db, Buffer.from(JSON.stringify(deck(cards, [3]))));
  } finally {
    db.close();
  }
  return where;
}

interface Reply {
  status: number;
  text: string;
  json: () => any;
}

function call(port: number, method: string, where: string, key?: string, body?: unknown): Promise<Reply> {
  const origin = `http://127.0.0.1:${port}`;
  const data = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path: where,
        headers: { host: `127.0.0.1:${port}`, origin, ...(key ? { authorization: `Bearer ${key}` } : {}), ...(data === undefined ? {} : { "content-type": "application/json" }) },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({ status: res.statusCode ?? 0, text, json: () => JSON.parse(text) });
        });
      },
    );
    req.on("error", reject);
    req.end(data);
  });
}

async function begin(where: string) {
  const session = new Session();
  const server = await startServer({ home: where, session });
  servers.push(server);
  const key = (await call(server.port, "POST", "/api/start", undefined, { code: session.pageCode })).json().key as string;
  return (method: string, route: string, body?: unknown) => call(server.port, method, route, key, body);
}

const hash = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const namesAVoice = (text: string) => VOICES.some((voice) => text.includes(voice));

describe("the cards in the window", () => {
  it("names no voice in any reply before the round ends, and names them after", async () => {
    const send = await begin(home("here"));
    const replies: string[] = [];
    let round = await send("POST", "/api/voice/round");
    expect(round.status).toBe(200);
    replies.push(round.text);
    expect(round.json().hand).toHaveLength(5);
    const cards = round.json().hand.map((c: { card: number }) => c.card) as number[];
    const first = await send("POST", "/api/voice/answer", { card: cards[0], answer: "first" });
    replies.push(first.text);
    replies.push((await send("PUT", "/api/voice/typing", { card: cards[1], words: "my own half" })).text);
    replies.push((await send("POST", "/api/voice/fix", { card: cards[1], words: "My own words, made up." })).text);
    replies.push((await send("POST", "/api/voice/undo")).text);
    replies.push((await send("POST", "/api/voice/fix", { card: cards[1], words: "My own words, made up." })).text);
    replies.push((await send("POST", "/api/voice/change", { card: cards[0], answer: "neither" })).text);
    replies.push((await send("POST", "/api/voice/answer", { card: cards[2], answer: "second" })).text);
    replies.push((await send("POST", "/api/voice/answer", { card: cards[3], answer: "neither" })).text);
    replies.push((await send("GET", "/api/voice/earlier")).text);
    replies.push((await send("GET", "/api/voice/round")).text);
    for (const text of replies) expect(namesAVoice(text)).toBe(false);

    const last = await send("POST", "/api/voice/answer", { card: cards[4], answer: "first" });
    expect(last.status).toBe(200);
    expect(last.json().ended).toBe(true);
    expect(namesAVoice(last.text)).toBe(true);
    const earlier = (await send("GET", "/api/voice/earlier")).json().items as { voices?: unknown; answer: string; card: number }[];
    expect(earlier).toHaveLength(5);
    expect(earlier.every((item) => item.voices)).toBe(true);
    // The change counts, not the first answer.
    expect(earlier.find((item) => item.card === cards[0])!.answer).toBe("neither");
  });

  it("refuses a card that is not in the round, and a bad answer, without naming paths", async () => {
    const send = await begin(home("here"));
    await send("POST", "/api/voice/round");
    const missing = await send("POST", "/api/voice/answer", { card: 999, answer: "first" });
    expect(missing.status).toBe(404);
    const bad = await send("POST", "/api/voice/answer", { card: 1, answer: "both" });
    expect(bad.status).toBe(400);
    for (const reply of [missing, bad]) expect(reply.text).not.toContain(dir);
  });

  it("has no round before a deck came in, and makes no voice.db for reading", async () => {
    const where = path.join(dir, "bare");
    makeDemo({ home: where });
    const send = await begin(where);
    expect((await send("GET", "/api/voice/round")).json()).toEqual({ round: null, waiting: 0 });
    expect((await send("GET", "/api/voice/earlier")).json()).toEqual({ items: [] });
    expect(fs.existsSync(voicePath(where))).toBe(false);
  });

  it("keeps how cards are shown, deals the next round that way, and takes yes or no for one version", async () => {
    const send = await begin(home("here"));
    expect((await send("GET", "/api/voice/style")).json()).toEqual({ style: "hand" });
    expect((await send("PUT", "/api/voice/style", { style: "sideways" })).status).toBe(400);
    expect((await send("PUT", "/api/voice/style", { style: "one" })).json()).toEqual({ style: "one" });
    expect((await send("GET", "/api/voice/style")).json()).toEqual({ style: "one" });
    const round = (await send("POST", "/api/voice/round")).json();
    expect(round.way).toBe("one");
    const first = round.hand[0] as { card: number; half: number };
    expect([0, 1]).toContain(first.half);
    // A whole answer is not one for a round of single versions.
    expect((await send("POST", "/api/voice/answer", { card: first.card, answer: "first" })).status).toBe(400);
    const yes = await send("POST", "/api/voice/answer", { card: first.card, half: first.half, answer: "yes" });
    expect(yes.status).toBe(200);
    expect(namesAVoice(yes.text)).toBe(false);
    const change = await send("POST", "/api/voice/change", { card: first.card, half: first.half, answer: "no" });
    expect(change.json().answered[0].answer).toBe("neither");
  });

  it("makes no voice.db to keep a style before a deck came in", async () => {
    const where = path.join(dir, "bare");
    makeDemo({ home: where });
    const send = await begin(where);
    expect((await send("GET", "/api/voice/style")).json()).toEqual({ style: "hand" });
    expect((await send("PUT", "/api/voice/style", { style: "mix" })).status).toBe(409);
    expect(fs.existsSync(voicePath(where))).toBe(false);
  });

  it("says how many cards wait before the first round, so the menu can offer them", async () => {
    const send = await begin(home("here"));
    expect((await send("GET", "/api/voice/round")).json()).toEqual({ round: null, waiting: 12 });
  });

  it("leaves a mirror twin's twin.db untouched while cards are answered", async () => {
    const where = home("mirror", "mirror");
    const before = hash(twinDbPath(where));
    const send = await begin(where);
    const cards = (await send("POST", "/api/voice/round")).json().hand.map((c: { card: number }) => c.card) as number[];
    for (const card of cards) expect((await send("POST", "/api/voice/answer", { card, answer: "second" })).status).toBe(200);
    await send("POST", "/api/voice/undo");
    await send("POST", "/api/voice/change", { card: cards[0], answer: "fixed", words: "Made-up words." });
    expect(hash(twinDbPath(where))).toBe(before);
  });

  it("brings the answers back from a backup", async () => {
    const where = home("here");
    const send = await begin(where);
    const cards = (await send("POST", "/api/voice/round")).json().hand.map((c: { card: number }) => c.card) as number[];
    await send("POST", "/api/voice/answer", { card: cards[0], answer: "first" });
    await send("POST", "/api/voice/fix", { card: cards[1], words: "Kept through the backup." });
    await send("PUT", "/api/voice/typing", { card: cards[2], words: "half a sentence" });
    const before = (await send("GET", "/api/voice/earlier")).json();
    for (const server of servers.splice(0)) await server.close();

    const made = await makeBackup({ home: where, to: path.join(dir, "kept.sosia") });
    const elsewhere = path.join(dir, "elsewhere");
    await restoreBackup({ file: made.file, home: elsewhere });
    const again = await begin(elsewhere);
    expect((await again("GET", "/api/voice/earlier")).json()).toEqual(before);
    const round = (await again("GET", "/api/voice/round")).json();
    expect(round.hand[0].card).toBe(cards[2]);
    expect(round.hand[0].typing).toBe("half a sentence");
  });

  it("refuses to restore cards kept by a newer Sosia, and changes nothing", async () => {
    const where = home("here");
    const db = openVoice(where);
    db.exec(`PRAGMA user_version = ${VOICE_STEPS.length + 1}`);
    db.close();
    const made = await makeBackup({ home: where, to: path.join(dir, "newer.sosia") });
    const elsewhere = path.join(dir, "elsewhere");
    await expect(restoreBackup({ file: made.file, home: elsewhere })).rejects.toThrow(/newer Sosia/);
    expect(fs.existsSync(twinDbPath(elsewhere))).toBe(false);
  });

  it("restores cards that were made but never filled in, and the store opens afterwards", async () => {
    for (const [name, fill] of [
      ["empty", (file: string) => fs.writeFileSync(file, "", { mode: 0o600 })],
      ["no-id", (file: string) => new DatabaseSync(file).close()],
    ] as const) {
      const where = path.join(dir, `${name}-here`);
      makeDemo({ home: where });
      fill(voicePath(where));
      const made = await makeBackup({ home: where, to: path.join(dir, `${name}.sosia`) });
      const elsewhere = path.join(dir, `${name}-elsewhere`);
      await restoreBackup({ file: made.file, home: elsewhere });
      expect(fs.existsSync(twinDbPath(elsewhere))).toBe(true);
      const db = openVoice(elsewhere);
      try {
        expect(Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)).toBe(VOICE_STEPS.length);
      } finally {
        db.close();
      }
    }
  });

  it("refuses to restore a voice.db that is someone else's file, and changes nothing", async () => {
    const where = path.join(dir, "here");
    makeDemo({ home: where });
    const other = new DatabaseSync(voicePath(where));
    other.exec("PRAGMA application_id = 1; CREATE TABLE t (x)");
    other.close();
    const made = await makeBackup({ home: where, to: path.join(dir, "foreign.sosia") });
    const elsewhere = path.join(dir, "elsewhere");
    await expect(restoreBackup({ file: made.file, home: elsewhere })).rejects.toThrow(/damaged/i);
    expect(fs.existsSync(twinDbPath(elsewhere))).toBe(false);
  });
});

/** Starts `sosia app` and trades its typed code for a key. */
async function runApp(where: string): Promise<{ port: number; key: string }> {
  let out = "";
  child = spawn(process.execPath, [CLI, "app", "--home", where], { env: { ...process.env, SOSIA_HOME: path.join(dir, "not-this-one"), SOSIA_BROWSER: path.join(dir, "no-browser") }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout!.setEncoding("utf8").on("data", (c) => (out += c));
  child.stderr!.setEncoding("utf8").on("data", (c) => (out += c));
  const deadline = Date.now() + 20_000;
  for (;;) {
    const port = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(out);
    const typed = /\b([0-9A-Z]{5}-[0-9A-Z]{5})\b/.exec(out);
    if (port && typed) {
      const key = (await call(Number(port[1]), "POST", "/api/start", undefined, { code: typed[1] })).json().key as string;
      return { port: Number(port[1]), key };
    }
    if (child.exitCode !== null || Date.now() > deadline) throw new Error(`sosia app did not start:\n${out}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("a server killed right after its reply", () => {
  it("still has the answer on restart, and the round opens at the next card", async () => {
    const where = home("here");
    let app = await runApp(where);
    const cards = (await call(app.port, "POST", "/api/voice/round", app.key)).json().hand.map((c: { card: number }) => c.card) as number[];
    expect((await call(app.port, "POST", "/api/voice/answer", app.key, { card: cards[0], answer: "second" })).status).toBe(200);
    expect((await call(app.port, "PUT", "/api/voice/typing", app.key, { card: cards[1], words: "typed before the crash" })).status).toBe(200);
    const gone = new Promise((resolve) => child!.once("exit", resolve));
    child!.kill("SIGKILL");
    await gone;

    app = await runApp(where);
    const round = (await call(app.port, "GET", "/api/voice/round", app.key)).json();
    expect(round.hand[0].card).toBe(cards[1]);
    expect(round.hand[0].typing).toBe("typed before the crash");
    expect(round.answered.map((a: { card: number; answer: string }) => [a.card, a.answer])).toEqual([[cards[0], "second"]]);
    const earlier = (await call(app.port, "GET", "/api/voice/earlier", app.key)).json().items;
    expect(earlier).toHaveLength(1);
  }, 60_000);
});

describe("sosia voice cards add", () => {
  it("prints counts only, deletes the file, and puts a deck added twice in once", () => {
    const where = path.join(dir, "twin");
    makeDemo({ home: where });
    const add = () => {
      const file = path.join(dir, "deck.json");
      fs.writeFileSync(file, JSON.stringify(deck(7, [2])), { mode: 0o600 });
      const out = execFileSync(process.execPath, [CLI, "voice", "cards", "add", file, "--home", where], { env: { ...process.env, SOSIA_HOME: path.join(dir, "not-this-one") }, encoding: "utf8" });
      expect(fs.existsSync(file)).toBe(false);
      expect(out).not.toMatch(/rake|neighbour|invented|made-up/);
      return JSON.parse(out);
    };
    expect(add()).toMatchObject({ added: 7, alreadyThere: 0, test: 1 });
    expect(add()).toMatchObject({ added: 0, alreadyThere: 7, now: { cards: 7 } });
  });

  it("adds nothing to a folder with no twin, and keeps the file", () => {
    const file = path.join(dir, "deck.json");
    fs.writeFileSync(file, JSON.stringify(deck(2)));
    const empty = path.join(dir, "empty");
    expect(() => execFileSync(process.execPath, [CLI, "voice", "cards", "add", file, "--home", empty], { env: { ...process.env, SOSIA_HOME: path.join(dir, "not-this-one") }, stdio: "pipe" })).toThrow(/no twin/);
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.existsSync(voicePath(empty))).toBe(false);
  });
});

// rt-06: the switches are backend data here; the screen belongs to rt-07.
describe("audience mark endpoint", () => {
  it("persists marks without finishing a card or exposing voices and test flags", async () => {
    const where = home("marks", "own", 5);
    const send = await begin(where);
    const round = (await send("POST", "/api/voice/round")).json();
    const card = round.hand[0].card;
    const result = await send("POST", "/api/voice/fits", { card, half: 0, audience: "work", marked: true });
    expect(result.status).toBe(200);
    expect(result.json()).toMatchObject({ fits: { first: ["work"], second: [] } });
    expect(namesAVoice(result.text)).toBe(false);
    expect(result.text).not.toMatch(/"test"\s*:/);
    const next = (await send("GET", "/api/voice/round")).json();
    expect(next.hand).toHaveLength(round.hand.length);
    expect(next.hand.find((c: { card: number }) => c.card === card).fits).toEqual({ first: ["work"], second: [] });
    const store = openVoice(where);
    try {
      expect(store.prepare("SELECT card, half, audience, marked FROM fits").all()).toEqual([{ card, half: 0, audience: "work", marked: 1 }]);
      expect(store.prepare("SELECT * FROM answers").all()).toEqual([]);
    } finally { store.close(); }
    const withdrawn = await send("POST", "/api/voice/fits", { card, half: 0, audience: "work", marked: false });
    expect(withdrawn.json()).toMatchObject({ fits: { first: [], second: [] } });
  });

  it("validates the whole request and refuses missing cards without writing a mark", async () => {
    const where = home("bad-marks");
    const send = await begin(where);
    const valid = { card: 1, half: 0, audience: "work", marked: true };
    for (const body of [
      { ...valid, card: 0 }, { ...valid, card: 1.5 }, { ...valid, card: "1" },
      { ...valid, half: 2 }, { ...valid, half: null }, { ...valid, half: "0" },
      { ...valid, audience: "family" }, { ...valid, marked: "false" }, { ...valid, marked: 1 },
      { card: 1, half: 0, audience: "work" },
    ]) expect((await send("POST", "/api/voice/fits", body)).status).toBe(400);
    expect((await send("POST", "/api/voice/fits", { ...valid, card: 99999 })).status).toBe(404);
    const store = openVoice(where);
    try { expect(store.prepare("SELECT * FROM fits").all()).toEqual([]); }
    finally { store.close(); }
  });
});
