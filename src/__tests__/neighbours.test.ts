// Other programs that ask the twin (ap-07): a name, a token, what each may
// read, and a switch. None is needed. All people, programs and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openChoices } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { chooseSeen } from "../for-others.ts";
import { buildServer, type ServerOptions } from "../mcp.ts";
import {
  addNeighbour,
  changeNeighbour,
  isOwnerToken,
  listNeighbours,
  NeighbourError,
  NEIGHBOURS_FORMAT,
  neighboursPath,
  neighboursView,
  namesOn,
  openNeighbours,
  ownerToken,
  removeNeighbour,
  setNames,
  UNKNOWN_NEIGHBOUR,
  whoAsks,
} from "../neighbours.ts";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-neighbours-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** The demo twin, with one of the owner's own passages set to "described". */
function demo(): { home: string; described: string } {
  const home = path.join(dir, "demo");
  makeDemo({ home, mode: "own" });
  const db = new DatabaseSync(path.join(home, "twin.db"), { readOnly: true });
  const choices = openChoices(home);
  const described = `sosia:evidence/${Number((db.prepare("SELECT id FROM career_evidence WHERE source_kind = 'owner' AND passage LIKE '%SQLite%' ORDER BY id LIMIT 1").get() as { id: number }).id)}`;
  chooseSeen(db, choices, described, "described");
  choices.close();
  db.close();
  return { home, described };
}

type Call = (name: string, args?: Record<string, unknown>) => Promise<any>;
const clients: Client[] = [];
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
});

async function connect(home: string, opts: ServerOptions = {}, sideId?: number): Promise<Call> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  clients.push(client);
  await Promise.all([buildServer(home, sideId, opts).connect(a), client.connect(b)]);
  return async (name, args = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
    return JSON.parse(result.content[0]!.text);
  };
}

function withNeighbours<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openNeighbours(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

describe("no neighbour (AC 1)", () => {
  it("leaves every door as it was, and makes no file", async () => {
    const { home, described } = demo();
    const owner = await connect(home);
    expect((await owner("twin_find", { query: "SQLite" })).passages.length).toBeGreaterThan(0);
    const others = await connect(home, { forOthers: true });
    expect((await others("twin_find", { query: "SQLite" })).described.map((item: { link: string }) => item.link)).toContain(described);
    expect(fs.existsSync(neighboursPath(home))).toBe(false);
    expect(neighboursView(home)).toEqual({ names: false, neighbours: [] });
    expect(namesOn(home)).toBe(false);
    expect(ownerToken(home)).toBeNull();
  });

  it("a program that gives a name nobody added is told so, and gets nothing", async () => {
    const { home } = demo();
    const call = await connect(home, { as: "Ledger Fox", token: "made-up" });
    expect(await call("twin_prove", { skill: "TypeScript" })).toEqual({ error: UNKNOWN_NEIGHBOUR });
    expect(fs.existsSync(neighboursPath(home))).toBe(false);
  });
});

describe("the store", () => {
  it("is the owner's own: 0600, its own id and format, a token kept only as a print", () => {
    const { home } = demo();
    const { neighbour, token } = withNeighbours(home, (db) => addNeighbour(db, { name: "Ledger Fox", reads: ["prove", "nonsense", "find"] }));
    expect(neighbour).toMatchObject({ name: "Ledger Fox", reads: ["find", "prove"], on: true, lastAskedAt: null });
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(fs.statSync(neighboursPath(home)).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(neighboursPath(home)).includes(Buffer.from(token))).toBe(false);
    const raw = new DatabaseSync(neighboursPath(home), { readOnly: true });
    expect(Number((raw.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)).toBe(NEIGHBOURS_FORMAT);
    raw.close();
  });

  it("refuses a second name the same, an empty one, and one that would break a command line", () => {
    const { home } = demo();
    withNeighbours(home, (db) => {
      addNeighbour(db, { name: "Ledger Fox", reads: [] });
      expect(() => addNeighbour(db, { name: "ledger fox", reads: [] })).toThrow(NeighbourError);
      expect(() => addNeighbour(db, { name: "  ", reads: [] })).toThrow(NeighbourError);
      expect(() => addNeighbour(db, { name: "fox; rm -rf", reads: [] })).toThrow(NeighbourError);
    });
  });

  it("a new token ends the old one at once; a removed neighbour is unknown", () => {
    const { home } = demo();
    const { neighbour, token } = withNeighbours(home, (db) => addNeighbour(db, { name: "Ledger Fox", reads: ["prove"] }));
    expect(whoAsks(home, "Ledger Fox", token).ok).toBe(true);
    const fresh = withNeighbours(home, (db) => changeNeighbour(db, neighbour.id, { newToken: true }))!;
    expect(fresh.token).toBeTruthy();
    expect(whoAsks(home, "Ledger Fox", token)).toMatchObject({ ok: false, why: "unknown" });
    expect(whoAsks(home, "Ledger Fox", fresh.token).ok).toBe(true);
    expect(withNeighbours(home, (db) => removeNeighbour(db, neighbour.id))).toBe(true);
    expect(whoAsks(home, "Ledger Fox", fresh.token)).toMatchObject({ ok: false, why: "unknown" });
    expect(withNeighbours(home, listNeighbours)).toEqual([]);
  });

  it("refuses a foreign file and leaves it as it is", () => {
    const { home } = demo();
    const other = new DatabaseSync(neighboursPath(home));
    other.exec("CREATE TABLE x (y)");
    other.close();
    const before = fs.readFileSync(neighboursPath(home));
    expect(() => openNeighbours(home)).toThrow(NeighbourError);
    expect(fs.readFileSync(neighboursPath(home)).equals(before)).toBe(true);
  });
});

describe("a neighbour switched off (AC 2)", () => {
  it("gets nothing through sosia mcp, is told why, and the owner sees when it asked", async () => {
    const { home } = demo();
    const { neighbour, token } = withNeighbours(home, (db) => addNeighbour(db, { name: "Ledger Fox", reads: ["find", "open", "prove", "status", "words"] }));
    const call = await connect(home, { as: "Ledger Fox", token });
    expect((await call("twin_prove", { skill: "TypeScript" })).answer).toMatchObject({ answer: "proven" });
    withNeighbours(home, (db) => changeNeighbour(db, neighbour.id, { on: false }));
    for (const [tool, args] of [["twin_find", { query: "TypeScript" }], ["twin_prove", { skill: "TypeScript" }], ["twin_status", {}], ["twin_open", { link: "sosia:fact/1" }]] as const) {
      expect(await call(tool, args)).toEqual({ error: "The owner has switched Ledger Fox off in Sosia. Nothing was read." });
    }
    const seen = withNeighbours(home, listNeighbours)[0]!;
    expect(seen.lastAskedAt).not.toBeNull();
    expect(seen.lastAnswer).toMatch(/switched off/);
    // Switched on again, it is answered at once.
    withNeighbours(home, (db) => changeNeighbour(db, neighbour.id, { on: true }));
    expect((await call("twin_status")).status.skills).toBeGreaterThan(0);
  });

  it("a wrong token is told the same as an unknown name, never that the name is there", async () => {
    const { home } = demo();
    withNeighbours(home, (db) => addNeighbour(db, { name: "Ledger Fox", reads: ["prove"] }));
    expect(await (await connect(home, { as: "Ledger Fox", token: "not-the-token" }))("twin_prove", { skill: "TypeScript" })).toEqual({ error: UNKNOWN_NEIGHBOUR });
    expect(await (await connect(home, { as: "Ledger Fox" }))("twin_prove", { skill: "TypeScript" })).toEqual({ error: UNKNOWN_NEIGHBOUR });
  });
});

describe("two neighbours with different limits (AC 3)", () => {
  it("each gets only what it may, asking the same", async () => {
    const { home, described } = demo();
    const fox = withNeighbours(home, (db) => addNeighbour(db, { name: "Ledger Fox", reads: ["prove"] }));
    const desk = withNeighbours(home, (db) => addNeighbour(db, { name: "Harbor Desk", reads: ["find", "prove", "words"] }));
    const asFox = await connect(home, { as: "Ledger Fox", token: fox.token });
    const asDesk = await connect(home, { as: "Harbor Desk", token: desk.token });

    // The same proof question: the desk may quote public words, the fox gets them only described.
    const deskProve = await asDesk("twin_prove", { skill: "TypeScript" });
    const foxProve = await asFox("twin_prove", { skill: "TypeScript" });
    expect(deskProve.answer).toMatchObject({ answer: "proven" });
    expect(foxProve.answer).toMatchObject({ answer: "proven", proof: deskProve.answer.proof });
    expect(deskProve.passages.length).toBeGreaterThan(0);
    expect(foxProve.passages).toEqual([]);
    expect(foxProve.described.length).toBeGreaterThan(0);
    expect(foxProve.answer.evidence.every((item: { words: boolean }) => !item.words)).toBe(true);
    const quoted = deskProve.passages.filter((passage: { link: string }) => passage.link.startsWith("sosia:evidence/"));
    expect(quoted.length).toBeGreaterThan(0);
    // No words at all reach the fox: no passage, and no described piece carries text.
    expect(JSON.stringify(foxProve)).not.toMatch(/"text"|"says"|"passage"/);

    // The same search: the fox may not search at all, and is told so.
    expect(await asFox("twin_find", { query: "SQLite" })).toEqual({ error: "The owner has not let Ledger Fox search the twin. Nothing was read." });
    const deskFind = await asDesk("twin_find", { query: "SQLite" });
    expect(deskFind.described.map((item: { link: string }) => item.link)).toContain(described);
    expect(JSON.stringify(deskFind)).not.toMatch(/SQLite/);
    expect(await asDesk("twin_status")).toEqual({ error: "The owner has not let Harbor Desk ask how much is in the twin. Nothing was read." });

    // A limit changed by the owner counts at the next question.
    withNeighbours(home, (db) => changeNeighbour(db, fox.neighbour.id, { reads: ["prove", "words"] }));
    expect((await asFox("twin_prove", { skill: "TypeScript" })).passages).toEqual(deskProve.passages);
  });

  it("a neighbour sees what others may see and nothing private, whatever it may read", async () => {
    const { home } = demo();
    const desk = withNeighbours(home, (db) => addNeighbour(db, { name: "Harbor Desk", reads: ["find", "open", "prove", "status", "words"] }));
    const call = await connect(home, { as: "Harbor Desk", token: desk.token });
    const db = new DatabaseSync(path.join(home, "twin.db"), { readOnly: true });
    const own = `sosia:evidence/${Number((db.prepare("SELECT id FROM career_evidence WHERE source_kind = 'document' ORDER BY id LIMIT 1").get() as { id: number }).id)}`;
    db.close();
    expect(await call("twin_open", { link: own })).toEqual({ error: "Nothing is stored under that link" });
  });

  it("does not mix a name with a side or with --for-others", () => {
    const { home } = demo();
    expect(() => buildServer(home, 1, { as: "Ledger Fox" })).toThrow();
    expect(() => buildServer(home, undefined, { as: "Ledger Fox", forOthers: true })).toThrow();
  });
});

describe("a caller without a name, once names are on (AC 4)", () => {
  it("gets only public pieces, from either door", async () => {
    const { home, described } = demo();
    withNeighbours(home, (db) => setNames(db, true));
    expect(namesOn(home)).toBe(true);
    const others = await connect(home, { forOthers: true });
    const owner = await connect(home);
    for (const call of [others, owner]) {
      const found = await call("twin_find", { query: "SQLite" });
      expect(found.described).toEqual([]);
      expect(JSON.stringify(found)).not.toContain(described);
      expect(JSON.stringify(found)).not.toMatch(/SQLite/);
      const proven = await call("twin_prove", { skill: "TypeScript" });
      expect(proven.answer).toMatchObject({ answer: "proven" });
      expect(proven.passages.length).toBeGreaterThan(0);
      expect(proven.described).toEqual([]);
    }
  });

  it("the owner's own chat gives the owner's token and still reads everything", async () => {
    const { home } = demo();
    withNeighbours(home, (db) => setNames(db, true));
    const token = ownerToken(home)!;
    expect(isOwnerToken(home, token)).toBe(true);
    expect(isOwnerToken(home, "made-up")).toBe(false);
    const owner = await connect(home, { ownerToken: token });
    expect(JSON.stringify(await owner("twin_find", { query: "SQLite" }))).toMatch(/SQLite/);
    const wrong = await connect(home, { ownerToken: "made-up" });
    expect(JSON.stringify(await wrong("twin_find", { query: "SQLite" }))).not.toMatch(/SQLite/);
  });

  it("with names off again, both doors answer as before", async () => {
    const { home, described } = demo();
    withNeighbours(home, (db) => setNames(db, true));
    withNeighbours(home, (db) => setNames(db, false));
    expect(ownerToken(home)).toBeNull();
    expect(JSON.stringify(await (await connect(home))("twin_find", { query: "SQLite" }))).toMatch(/SQLite/);
    expect(JSON.stringify(await (await connect(home, { forOthers: true }))("twin_find", { query: "SQLite" }))).toContain(described);
  });
});

describe("twin_suggest (ap-23)", () => {
  const brazing = { source: "https://notes.example/frames", change: { do: "fact", kind: "skill", name: "Glassblowing" }, passage: "I blow glass floats on weekends." };
  const proof = (home: string) => {
    const db = new DatabaseSync(path.join(home, "twin.db"), { readOnly: true });
    try {
      return {
        waiting: Number((db.prepare("SELECT count(*) AS n FROM suggestions WHERE state = 'waiting'").get() as { n: number }).n),
        facts: Number((db.prepare("SELECT count(*) AS n FROM career_nodes").get() as { n: number }).n),
      };
    } finally {
      db.close();
    }
  };

  it("lets the owner's programs suggest; it waits, and nothing is true until the owner's yes", async () => {
    const { home } = demo();
    const before = proof(home);
    const call = await connect(home);
    expect(await call("twin_suggest", brazing)).toEqual({ suggestion: "added", waits: expect.stringMatching(/yes/) });
    expect(await call("twin_suggest", brazing)).toMatchObject({ suggestion: "seen" });
    expect(proof(home)).toEqual({ waiting: before.waiting + 1, facts: before.facts });
    expect((await call("twin_prove", { skill: "Glassblowing" })).answer).toMatchObject({ answer: "unknown" });
    // No tool says yes, says no or takes back.
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    clients.push(client);
    await Promise.all([buildServer(home).connect(a), client.connect(b)]);
    expect((await client.listTools()).tools.map((tool) => tool.name).filter((name) => /accept|refuse|take|yes|decide|confirm/i.test(name))).toEqual([]);
  });

  it("is not on the door for others, and refuses a caller without the owner's token once names are on", async () => {
    const { home } = demo();
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    clients.push(client);
    await Promise.all([buildServer(home, undefined, { forOthers: true }).connect(a), client.connect(b)]);
    expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain("twin_suggest");

    withNeighbours(home, (db) => setNames(db, true));
    const before = proof(home);
    const nameless = await connect(home);
    expect(await nameless("twin_suggest", brazing)).toEqual({ error: expect.stringMatching(/owner/) });
    expect(proof(home)).toEqual(before);
    const owner = await connect(home, { ownerToken: ownerToken(home)! });
    expect(await owner("twin_suggest", brazing)).toMatchObject({ suggestion: "added" });
  });

  it("is refused on a mirror", async () => {
    const home = path.join(dir, "mirror");
    makeDemo({ home, mode: "mirror" });
    const call = await connect(home);
    expect(await call("twin_suggest", brazing)).toMatchObject({ suggestion: "refused" });
  });
});
