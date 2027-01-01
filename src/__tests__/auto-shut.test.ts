// Passes are shut in every release so far: nothing here opens them. The open engine is tested in auto-accept.test.ts.
// Every person, firm and paper here is made up; every test makes its own twin.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, expect, it } from "vitest";

import { startServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { answerAutoNotice, autoLog, autoSettings, lookAuto, NotYetError, runAuto, setAuto, takeAgain, undoAuto } from "../auto-accept.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, setMeta, twinDbPath } from "../home.ts";
import { buildServer } from "../mcp.ts";
import { PASSES_OPEN } from "../passes-open.ts";
import { addDocument, DecisionError, suggest, write } from "../record.ts";

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-auto-shut-"));
  home = path.join(root, "twin");
  makeDemo({ home });
  for (const name of ["one", "two"]) {
    const passage = `Glaze Maker at Quill Kilns, says ${name}.`;
    suggest(home, { source: addDocument(home, { name: `${name}.txt`, text: passage }).link, change: { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns" }, passage });
  }
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const bytes = () => fs.readFileSync(twinDbPath(home));

it("is shut, throws DecisionError('decided', 'Not yet...'), and nothing but its source file can open it", async () => {
  expect(PASSES_OPEN).toBe(false);
  const before = bytes();
  for (const action of [
    () => runAuto(home),
    () => undoAuto(home, { all: true }),
    () => takeAgain(home, { all: true }),
    async () => setAuto(home, { enabled: true }),
    async () => answerAutoNotice(home, 1),
  ]) {
    let caught: unknown;
    try { await action(); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(NotYetError);
    expect(caught).toBeInstanceOf(DecisionError);
    expect((caught as DecisionError).code).toBe("decided");
    expect((caught as Error).message).toContain("Not yet");
  }
  expect(bytes().equals(before)).toBe(true);
  expect(fs.readFileSync(path.resolve("src/passes-open.ts"), "utf8")).not.toMatch(/env|argv|getMeta/);
});

it("still says what a pass would do, reads the setting as off even if stored on, and writes nothing", async () => {
  // Even if an earlier build left auto_enabled=1 in twin_meta, shut mode reads it as off.
  write(home, (db) => {
    setMeta(db, "auto_enabled", "1");
    setMeta(db, "auto_level", "wide");
  });
  const before = bytes(), look = await lookAuto(home);
  expect(look).toMatchObject({ enabled: false, level: "careful", open: false });
  expect(look.counts.take).toBeGreaterThan(0);
  const db = openTwin(home);
  try {
    expect(autoSettings(db)).toEqual({ enabled: false, level: "careful" });
    expect(lookAuto(db)).toEqual(look);
    expect(autoLog(db)).toEqual({
      enabled: false,
      level: "careful",
      open: false,
      passes: [],
      lines: [],
      next: null,
      disputedCount: 0,
      totalLines: 0,
      totalInUse: 0,
      totalPasses: 0,
      offSince: null,
      notice: null,
    });
  } finally {
    db.close();
  }
  expect(bytes().equals(before)).toBe(true);
});

it("answers not yet on every route that would do something", async () => {
  const session = new Session(), server = await startServer({ home, demoHome: path.join(root, "demo"), session });
  try {
    const origin = `http://127.0.0.1:${server.port}`;
    const traded = await fetch(`${origin}/api/start`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
    const { key } = await traded.json() as { key: string };
    const headers = { origin, "content-type": "application/json", authorization: `Bearer ${key}` };
    const post = async (name: string, body: unknown) => { const res = await fetch(`${origin}/api/auto/${name}`, { method: "POST", headers, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() as any }; };
    const before = bytes();
    for (const [name, body] of [["set", { enabled: false }], ["run", {}], ["undo", { all: true }], ["again", { pass: 1 }]] as const) {
      const answer = await post(name, body);
      expect(answer.status, name).toBe(409);
      expect(answer.body.error.code, name).toBe("not_yet");
      expect(answer.body.error.message, name).toContain("Not yet");
    }
    expect(bytes().equals(before)).toBe(true);
    expect((await post("look", {})).body).toMatchObject({ enabled: false, open: false, counts: { take: expect.any(Number) } });
    expect((await post("undo", { round: 1 })).status).toBe(400);
    expect((await post("rate", { line: 1 })).status).toBe(404);
    const log = await fetch(`${origin}/api/auto`, { headers });
    expect(await log.json()).toMatchObject({ enabled: false, open: false, passes: [], lines: [] });
    expect((await fetch(`${origin}/api/auto?before=x`, { headers })).status).toBe(400);
    expect((await fetch(`${origin}/api/auto`)).status).toBe(401);
  } finally {
    await server.close();
  }
});

it("answers not yet on the command line, while look, log and MCP twin_auto_look answer with setting off and write nothing", async () => {
  const before = bytes();
  const sosia = (...args: string[]) => spawnSync(process.execPath, [path.resolve("src/cli.ts"), "auto", ...args, "--home", home], { encoding: "utf8" });
  for (const args of [["run"], ["on"], ["off"], ["undo", "--all"], ["again", "--line", "1"]]) {
    const ran = sosia(...args);
    expect(ran.status, args.join(" ")).not.toBe(0);
    expect(ran.stderr, args.join(" ")).toContain("Not yet");
  }
  expect(sosia("undo").stderr).toContain("sosia auto");
  const cliLook = JSON.parse(sosia("look").stdout);
  expect(cliLook).toMatchObject({ enabled: false, level: "careful", open: false, counts: { take: 1 } });
  const cliLog = JSON.parse(sosia("log").stdout);
  expect(cliLog).toMatchObject({ enabled: false, level: "careful", open: false, passes: [], lines: [] });

  const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "test", version: "0" });
  await Promise.all([buildServer(home).connect(a), client.connect(b)]);
  const result = await client.callTool({ name: "twin_auto_look", arguments: {} }) as { content: Array<{ text: string }> };
  expect(JSON.parse(result.content[0]!.text)).toMatchObject({ enabled: false, level: "careful", open: false, counts: { take: 1 } });
  expect(result.content[0]!.text).not.toMatch(/Glaze|Quill|examples/);
  await client.close();
  expect(bytes().equals(before)).toBe(true);
});
