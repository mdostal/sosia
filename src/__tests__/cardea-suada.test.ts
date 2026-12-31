// What two neighbours need from the door (story so-13). A receptionist (Cardea) asks what may be
// said about the owner, and how: it is given one side, and every answer carries that side's tone.
// A coach (Suada) reads what is known and how fresh, and suggests test results; a suggestion
// waits for the owner, and no neighbour can say yes to it. All people, programs and words are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addSide, openChoices, removeSide, setSourceSide } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { chooseSeen } from "../for-others.ts";
import { openTwin } from "../home.ts";
import { buildServer, type ServerOptions } from "../mcp.ts";
import { addNeighbour, changeNeighbour, getNeighbour, openNeighbours, READS } from "../neighbours.ts";
import { accept, listSuggestions } from "../record.ts";
import { prove } from "../twin.ts";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-cardea-suada-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

type Call = (name: string, args?: Record<string, unknown>) => Promise<any>;
const clients: Client[] = [];
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
});

async function connect(home: string, opts: ServerOptions): Promise<{ call: Call; tools: string[] }> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  clients.push(client);
  await Promise.all([buildServer(home, undefined, opts).connect(a), client.connect(b)]);
  const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
  return {
    tools,
    call: async (name, args = {}) => {
      const result = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> };
      return JSON.parse(result.content[0]!.text);
    },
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

const TONE = "Warm and plain.\nAt most 40 words.\nAvoid: synergy, rockstar";

/**
 * The demo twin with two sides: the front desk holds what the owner put on LinkedIn and what
 * they told Sosia; the workshop holds the repositories. The owner's SQL words may be described.
 */
function twinWithSides(): { home: string; desk: number; workshop: number; repo: string; linkedin: string; owner: string } {
  const home = path.join(dir, "demo");
  makeDemo({ home, mode: "own" });
  const db = openTwin(home);
  const choices = openChoices(home);
  const link = (kind: string, like: string) => `sosia:evidence/${Number((db.prepare("SELECT id FROM career_evidence WHERE source_kind = ? AND passage LIKE ? ORDER BY id LIMIT 1").get(kind, like) as { id: number }).id)}`;
  const desk = addSide(choices, { name: "Front desk", tone: TONE }).id;
  const workshop = addSide(choices, { name: "Workshop", tone: "" }).id;
  setSourceSide(choices, "linkedin", desk);
  setSourceSide(choices, "owner", desk);
  setSourceSide(choices, "repo", workshop);
  const owner = link("owner", "%SQLite%");
  chooseSeen(db, choices, owner, "described");
  const found = { home, desk, workshop, repo: link("repo", "%"), linkedin: link("linkedin", "%"), owner };
  choices.close();
  db.close();
  return found;
}

describe("Cardea, given one side", () => {
  it("gets only the pieces that may be shared from that side, with the side's tone", async () => {
    const { home, desk, repo, linkedin, owner } = twinWithSides();
    const { neighbour, token } = withNeighbours(home, (db) => addNeighbour(db, { name: "Cardea", reads: ["find", "open", "prove", "status", "words"] }));
    withNeighbours(home, (db) => changeNeighbour(db, neighbour.id, { side: desk }));
    expect(withNeighbours(home, (db) => getNeighbour(db, neighbour.id)!.side)).toBe(desk);
    const { call } = await connect(home, { as: "Cardea", token });

    const typescript = await call("twin_prove", { skill: "TypeScript" });
    const links = typescript.answer.evidence.map((item: { link: string }) => item.link);
    // The repository is on the workshop side: it is not the front desk's to tell.
    expect(links).not.toContain(repo);
    expect(links).toContain(linkedin);
    expect(typescript.tone).toEqual({ side: "Front desk", tone: TONE, rules: { maxWords: 40, maxSentenceWords: null, avoid: ["synergy", "rockstar"] } });

    // Described stays described: no words, only what it is.
    const sql = await call("twin_prove", { skill: "SQL" });
    expect(sql.answer.evidence).toEqual([expect.objectContaining({ link: owner, words: false })]);
    expect(JSON.stringify(sql)).not.toContain("SQLite");

    // Opening a piece from another side answers as if there were nothing.
    expect(await call("twin_open", { link: repo })).toEqual({ error: "Nothing is stored under that link" });
    expect((await call("twin_status")).tone.side).toBe("Front desk");
  });

  it("without a side gets what the owner lets others see, with no tone", async () => {
    const { home, repo } = twinWithSides();
    const { token } = withNeighbours(home, (db) => addNeighbour(db, { name: "Cardea", reads: ["prove", "words"] }));
    const { call } = await connect(home, { as: "Cardea", token });
    const typescript = await call("twin_prove", { skill: "TypeScript" });
    expect(typescript.answer.evidence.map((item: { link: string }) => item.link)).toContain(repo);
    expect(typescript.tone).toBeUndefined();
  });

  it("whose side is gone is told so, and gets nothing", async () => {
    const { home, desk } = twinWithSides();
    const { neighbour, token } = withNeighbours(home, (db) => addNeighbour(db, { name: "Cardea", reads: ["prove"] }));
    withNeighbours(home, (db) => changeNeighbour(db, neighbour.id, { side: desk }));
    const choices = openChoices(home);
    removeSide(choices, desk);
    choices.close();
    const { call } = await connect(home, { as: "Cardea", token });
    const answer = await call("twin_prove", { skill: "TypeScript" });
    expect(answer).toEqual({ error: expect.stringMatching(/side/i) });
  });

  it("can be taken off its side by the owner", () => {
    const { home, desk } = twinWithSides();
    const { neighbour } = withNeighbours(home, (db) => addNeighbour(db, { name: "Cardea", reads: ["prove"] }));
    withNeighbours(home, (db) => changeNeighbour(db, neighbour.id, { side: desk }));
    withNeighbours(home, (db) => changeNeighbour(db, neighbour.id, { side: null }));
    expect(withNeighbours(home, (db) => getNeighbour(db, neighbour.id)!.side)).toBeNull();
  });
});

const RESULT = { skill: "Brazing", level: "advanced", test: "Brazed joint bend test", source: "https://tests.example/results/brazing-7", passage: "Passed: three of three joints held at the bend, no cracks." };

describe("Suada", () => {
  it("may suggest test results only when the owner lets it", async () => {
    expect(READS).toContain("suggest");
    const { home } = twinWithSides();
    const { token } = withNeighbours(home, (db) => addNeighbour(db, { name: "Suada", reads: ["prove", "status"] }));
    const { call } = await connect(home, { as: "Suada", token });
    expect(await call("twin_suggest_test", RESULT)).toEqual({ error: expect.stringMatching(/suggest/) });
    expect(openTwinSuggestions(home)).toEqual([]);
  });

  it("reads level and freshness, suggests a passed test, and the suggestion waits for the owner's yes", async () => {
    const { home } = twinWithSides();
    const { token } = withNeighbours(home, (db) => addNeighbour(db, { name: "Suada", reads: ["prove", "suggest"] }));
    const { call, tools } = await connect(home, { as: "Suada", token });
    // Nothing a neighbour can call says yes, says no, or takes a yes back.
    expect(tools).toEqual(["twin_draft", "twin_draft_result", "twin_find", "twin_hardly_shown", "twin_open", "twin_prove", "twin_skills", "twin_status", "twin_suggest_test"]);
    // Every tool is listed for every neighbour; the owner's rights decide which ones answer (neighbour-drafts.test.ts).

    const before = await call("twin_prove", { skill: "Brazing" });
    expect(before.answer).toHaveProperty("fresh");
    expect(await call("twin_suggest_test", RESULT)).toEqual({ suggestion: "added", waits: "for the owner's yes in the Sosia window" });
    expect(await call("twin_suggest_test", RESULT)).toMatchObject({ suggestion: "seen" });
    expect(await call("twin_prove", { skill: "Brazing" })).toEqual(before);

    const waiting = openTwinSuggestions(home);
    expect(waiting).toEqual([{ state: "waiting", source: RESULT.source, change: { do: "test", kind: "skill", name: "Brazing", level: "advanced", test: RESULT.test } }]);

    // The owner's yes, in the window, is what makes it count.
    const db = openTwin(home);
    const id = listSuggestions(db, "waiting")[0]!.id;
    db.close();
    accept(home, [id]);
    const after = openTwin(home);
    try {
      expect(prove(after, "Brazing")).toMatchObject({ level: "advanced", proof: 3 });
    } finally {
      after.close();
    }
  });

  it("cannot suggest anything but a test, nor a level out of the four", async () => {
    const { home } = twinWithSides();
    const { token } = withNeighbours(home, (db) => addNeighbour(db, { name: "Suada", reads: ["suggest"] }));
    const { call } = await connect(home, { as: "Suada", token });
    const wrong = await clientError(call, "twin_suggest_test", { ...RESULT, level: "legendary" });
    expect(wrong).toBe(true);
    expect(openTwinSuggestions(home)).toEqual([]);
  });
});

function openTwinSuggestions(home: string) {
  const db = openTwin(home);
  try {
    return listSuggestions(db).map((s) => ({ state: s.state, source: s.source, change: s.change }));
  } finally {
    db.close();
  }
}

/** True when the call is refused before it reaches the twin. */
async function clientError(call: Call, name: string, args: Record<string, unknown>): Promise<boolean> {
  try {
    await call(name, args);
    return false;
  } catch {
    return true;
  }
}
