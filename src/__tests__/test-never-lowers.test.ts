// A passed test never lowers a level on file (PANT-4797). Made-up people only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { buildServer } from "../mcp.ts";
import { addNeighbour, changeNeighbour, notAllowed, openNeighbours, switchedOff } from "../neighbours.ts";
import { listWaiting } from "../owner.ts";
import { accept, listSuggestions, suggest, takeBack, type Change } from "../record.ts";
import { readBack } from "../review.ts";
import { prove, type Level } from "../twin.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-test-level-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-08-01T10:00:00.000Z";

function twin(): string {
  const home = path.join(root, "twin");
  makeDemo({ home, mode: "own" });
  return home;
}

function read<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function tables(home: string): Map<string, string> {
  const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
  try {
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>;
    return new Map(names.map(({ name }) => [name, JSON.stringify(db.prepare(`SELECT * FROM "${name}" ORDER BY 1`).all())]));
  } finally {
    db.close();
  }
}

function sameTables(home: string, before: Map<string, string>): void {
  const after = tables(home);
  const names = [...new Set([...before.keys(), ...after.keys()])].sort();
  const moved = names.filter((name) => before.get(name) !== after.get(name));
  // reindex rewrites FTS segment pages; the words in find_index match. Taking back an owner yes records `undone` (rt-67).
  expect(moved.filter((name) => name !== "find_index_data" && name !== "find_index_idx" && name !== "undone")).toEqual([]);
}

const levelOf = (home: string, name: string): Level | null => {
  const proof = read(home, (db) => prove(db, name));
  return proof.answer === "unknown" || proof.answer === "withdrawn" ? null : proof.level;
};

function offer(home: string, change: Change, source: string): number {
  expect(suggest(home, { source, change, passage: `${change.name} was read here.` }, { now: NOW })).toBe("added");
  return read(home, (db) => listSuggestions(db, "waiting").find((row) => row.change.do === change.do && row.change.name === change.name)!.id);
}

const testOf = (name: string, level: Level, test: string): Change => ({ do: "test", kind: "skill", name, level, test });

describe("a passed test never lowers a level on file", () => {
  it("lower, same, higher, and no level", () => {
    const home = twin();
    expect(levelOf(home, "TypeScript")).toBe("expert");
    const lower = offer(home, testOf("TypeScript", "intermediate", "Shop quiz"), "https://tests.example/quiz");
    expect(read(home, (db) => listWaiting(db).items.find((row) => row.id === lower)!.label)).toBe("TypeScript: stays expert; the test is added as proof");
    accept(home, [lower], { now: NOW });
    expect(levelOf(home, "TypeScript")).toBe("expert");
    const shown = read(home, (db) => prove(db, "TypeScript"));
    expect(shown.answer !== "unknown" && shown.answer !== "withdrawn" && shown.evidence.some((item) => item.from === "test")).toBe(true);

    const same = offer(home, testOf("TypeScript", "expert", "Shop quiz again"), "https://tests.example/again");
    expect(read(home, (db) => listWaiting(db).items.find((row) => row.id === same)!.label)).toContain("stays expert; the test is added as proof");
    accept(home, [same], { now: NOW });
    expect(levelOf(home, "TypeScript")).toBe("expert");

    const higher = offer(home, testOf("Brazing", "advanced", "Bead test"), "https://tests.example/bead");
    expect(levelOf(home, "Brazing")).toBe("intermediate");
    expect(read(home, (db) => listWaiting(db).items.find((row) => row.id === higher)!.label)).toBe("Brazing: goes from intermediate to advanced");
    accept(home, [higher], { now: NOW });
    expect(levelOf(home, "Brazing")).toBe("advanced");

    const fresh = offer(home, testOf("Zephyr weaving", "entry", "First loom"), "https://tests.example/loom");
    expect(read(home, (db) => listWaiting(db).items.find((row) => row.id === fresh)!.label)).toBe("Zephyr weaving: goes to entry; the test is added as proof");
    accept(home, [fresh], { now: NOW });
    expect(levelOf(home, "Zephyr weaving")).toBe("entry");
  });

  it("the owner's own lower level, and an edited test, may still go down", () => {
    const home = twin();
    accept(home, [offer(home, { do: "level", kind: "skill", name: "Brazing", level: "expert" }, "https://notes.example/own")], { now: NOW });
    accept(home, [offer(home, { do: "level", kind: "skill", name: "Brazing", level: "entry" }, "https://notes.example/own-lower")], { now: NOW });
    expect(levelOf(home, "Brazing")).toBe("entry");

    accept(home, [offer(home, { do: "level", kind: "skill", name: "Brazing", level: "expert" }, "https://notes.example/own-again")], { now: NOW });
    const edited = offer(home, testOf("Brazing", "expert", "Edited exam"), "https://tests.example/edited");
    accept(home, [edited], { now: NOW, change: testOf("Brazing", "intermediate", "Edited exam") });
    expect(levelOf(home, "Brazing")).toBe("intermediate");
  });

  it("two tests and take-backs put every table back, in order", () => {
    const home = twin();
    const first = offer(home, testOf("Brazing", "advanced", "First exam"), "https://tests.example/one");
    const waitingFirst = tables(home);
    accept(home, [first], { now: NOW });
    const second = offer(home, testOf("Brazing", "entry", "Second exam"), "https://tests.example/two");
    const waitingSecond = tables(home);
    accept(home, [second], { now: "2026-08-02T10:00:00.000Z" });
    expect(levelOf(home, "Brazing")).toBe("advanced");
    expect(tables(home).get("suggestions")).not.toBe(waitingSecond.get("suggestions"));
    takeBack(home, second);
    sameTables(home, waitingSecond);
    takeBack(home, first);
    const back = tables(home);
    for (const name of ["career_nodes", "career_evidence", "owner_yes", "find_index"]) expect(back.get(name)).toBe(waitingFirst.get(name));
    const left = JSON.parse(back.get("suggestions")!) as Array<{ id: number; state: string }>;
    expect(left.map((row) => [row.id, row.state])).toEqual([[1, "waiting"], [2, "waiting"]]);
  });

  it("a review reads the same words back", () => {
    const home = twin();
    offer(home, testOf("TypeScript", "intermediate", "Shop quiz"), "https://tests.example/quiz");
    offer(home, testOf("Brazing", "advanced", "Bead test"), "https://tests.example/bead");
    const shown = read(home, (db) => readBack(db, "TypeScript intermediate, Brazing advanced"));
    expect(shown.said).toContain("TypeScript: stays expert; the test is added as proof");
    expect(shown.said).toContain("Brazing: goes from intermediate to advanced");
  });

  it("a neighbour's test through MCP does not lower the level, and the neighbour's words stay", async () => {
    const home = twin();
    accept(home, [offer(home, { do: "level", kind: "skill", name: "Brazing", level: "expert" }, "https://notes.example/own")], { now: NOW });
    const neighbours = openNeighbours(home);
    const made = addNeighbour(neighbours, { name: "Suada", reads: ["suggest", "prove"] });
    const off = addNeighbour(neighbours, { name: "Harbor Desk", reads: ["suggest"] });
    changeNeighbour(neighbours, off.neighbour.id, { on: false });
    neighbours.close();
    expect(switchedOff("Harbor Desk")).toBe("The owner has switched Harbor Desk off in Sosia. Nothing was read.");
    expect(notAllowed("Suada", "find")).toBe("The owner has not let Suada search the twin. Nothing was read.");

    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([buildServer(home, undefined, { as: "Suada", token: made.token }).connect(a), client.connect(b)]);
    try {
      const denied = await client.callTool({ name: "twin_find", arguments: { query: "Brazing" } });
      expect(JSON.parse((denied.content as Array<{ text: string }>)[0]!.text).error).toBe("The owner has not let Suada search the twin. Nothing was read.");
      const added = await client.callTool({
        name: "twin_suggest_test",
        arguments: { skill: "Brazing", level: "entry", test: "Neighbour quiz", source: "https://tests.example/neighbour", passage: "Passed the short quiz." },
      });
      expect(JSON.parse((added.content as Array<{ text: string }>)[0]!.text)).toEqual({ suggestion: "added", waits: "for the owner's yes in the Sosia window" });
    } finally {
      await client.close();
    }
    const id = read(home, (db) => listSuggestions(db, "waiting").find((row) => row.change.do === "test")!.id);
    expect(read(home, (db) => listWaiting(db).items.find((row) => row.id === id)!.label)).toBe("Brazing: stays expert; the test is added as proof");
    accept(home, [id], { now: NOW });
    expect(levelOf(home, "Brazing")).toBe("expert");
  });
});
