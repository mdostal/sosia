// Automatic acceptance passes are open (rt-28b): PASSES_OPEN is true, commands and routes run passes
// without "Not yet", and MCP twin_auto_look answers counts with no names.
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
import { answerAutoNotice, autoLog, autoSettings, lookAuto, runAuto, setAuto, takeAgain, undoAuto } from "../auto-accept.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, setMeta, twinDbPath } from "../home.ts";
import { buildServer } from "../mcp.ts";
import { PASSES_OPEN } from "../passes-open.ts";
import { addDocument, suggest, write } from "../record.ts";

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-auto-open-"));
  home = path.join(root, "twin");
  makeDemo({ home });
  for (const name of ["one", "two"]) {
    const passage = `Glaze Maker at Quill Kilns, says ${name}.`;
    suggest(home, { source: addDocument(home, { name: `${name}.txt`, text: passage }).link, change: { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns" }, passage });
  }
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const bytes = () => fs.readFileSync(twinDbPath(home));

it("has PASSES_OPEN true, defaults to on at careful, and runs/undoes/restores passes without open override", async () => {
  expect(PASSES_OPEN).toBe(true);
  expect(fs.readFileSync(path.resolve("src/passes-open.ts"), "utf8")).not.toMatch(/env|argv|getMeta/);

  const db = openTwin(home);
  try {
    expect(autoSettings(db)).toEqual({ enabled: true, level: "careful" });
  } finally {
    db.close();
  }

  const pass = await runAuto(home);
  expect(pass).toMatchObject({ pass: 1, level: "careful", taken: 1, stopped: false });
  const answered = answerAutoNotice(home, pass.pass);
  expect(answered).toEqual({ ok: true, pass: 1 });
  const undone = await undoAuto(home, { all: true });
  expect(undone.undone).toHaveLength(1);
  const restored = await takeAgain(home, undone.press);
  expect(restored.taken).toBe(1);
  expect(setAuto(home, { enabled: false })).toEqual({ enabled: false, level: "careful" });
});

it("treats legacy 'on'/'off' stored while shut as not chosen (on at careful) and writes nothing on look/log", async () => {
  write(home, (db) => {
    setMeta(db, "auto_enabled", "off");
    setMeta(db, "auto_level", "wide");
  });
  const before = bytes(), look = await lookAuto(home);
  expect(look).toMatchObject({ enabled: true, level: "careful", open: true });
  expect(look.counts.take).toBeGreaterThan(0);
  const db = openTwin(home);
  try {
    expect(autoSettings(db)).toEqual({ enabled: true, level: "careful" });
    expect(lookAuto(db)).toEqual(look);
    expect(autoLog(db)).toEqual({
      enabled: true,
      level: "careful",
      open: true,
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

it("runs passes on POST /api/auto/run without 'Not yet' and keeps route validation intact", async () => {
  const session = new Session(), server = await startServer({ home, demoHome: path.join(root, "demo"), session });
  try {
    const origin = `http://127.0.0.1:${server.port}`;
    const traded = await fetch(`${origin}/api/start`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
    const { key } = await traded.json() as { key: string };
    const headers = { origin, "content-type": "application/json", authorization: `Bearer ${key}` };
    const post = async (name: string, body: unknown) => { const res = await fetch(`${origin}/api/auto/${name}`, { method: "POST", headers, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() as any }; };

    expect((await post("look", {})).body).toMatchObject({ enabled: true, open: true, counts: { take: expect.any(Number) } });
    const ran = await post("run", {});
    expect(ran.status).toBe(200);
    expect(ran.body).toMatchObject({ pass: 1, level: "careful", taken: 1, stopped: false });
    expect(JSON.stringify(ran.body)).not.toContain("Not yet");

    const log = await fetch(`${origin}/api/auto`, { headers });
    expect(await log.json()).toMatchObject({ enabled: true, open: true, totalPasses: 1, totalInUse: 1 });
    expect((await post("undo", { round: 1 })).status).toBe(400);
    expect((await post("rate", { line: 1 })).status).toBe(400);
    expect((await fetch(`${origin}/api/auto?before=x`, { headers })).status).toBe(400);
    expect((await fetch(`${origin}/api/auto`)).status).toBe(401);
  } finally {
    await server.close();
  }
});

it("runs sosia auto run/off/on/undo on the command line without 'Not yet', and MCP twin_auto_look returns counts without names", async () => {
  const sosia = (...args: string[]) => spawnSync(process.execPath, [path.resolve("src/cli.ts"), "auto", ...args, "--home", home], { encoding: "utf8" });

  // Usage text contains no "not yet".
  const usage = spawnSync(process.execPath, [path.resolve("src/cli.ts"), "--help"], { encoding: "utf8" });
  expect(usage.stdout.toLowerCase()).not.toContain("not yet");

  const cliLook = JSON.parse(sosia("look").stdout);
  expect(cliLook).toMatchObject({ enabled: true, level: "careful", open: true, counts: { take: 1 } });

  const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "test", version: "0" });
  await Promise.all([buildServer(home).connect(a), client.connect(b)]);
  const result = await client.callTool({ name: "twin_auto_look", arguments: {} }) as { content: Array<{ text: string }> };
  expect(JSON.parse(result.content[0]!.text)).toMatchObject({ enabled: true, level: "careful", open: true, counts: { take: 1 } });
  expect(result.content[0]!.text).not.toMatch(/Glaze|Quill|examples/);
  await client.close();

  const ran = sosia("run");
  expect(ran.status).toBe(0);
  expect(ran.stderr).not.toContain("Not yet");
  expect(JSON.parse(ran.stdout)).toMatchObject({ pass: 1, level: "careful", taken: 1, stopped: false });

  const cliLog = JSON.parse(sosia("log").stdout);
  expect(cliLog).toMatchObject({ enabled: true, level: "careful", open: true, totalPasses: 1, totalInUse: 1 });

  const undone = sosia("undo", "--all");
  expect(undone.status).toBe(0);
  expect(JSON.parse(undone.stdout).undone).toHaveLength(1);
  expect(sosia("undo").stderr).toContain("sosia auto");

  // The lessons of what the owner judged: written when asked for, and only then (rt-86).
  expect(fs.existsSync(path.join(home, "auto-lessons.jsonl"))).toBe(false);
  expect(JSON.parse(sosia("lessons").stdout)).toEqual({ file: path.join(home, "auto-lessons.jsonl"), lessons: 0 });
  expect(fs.statSync(path.join(home, "auto-lessons.jsonl")).mode & 0o777).toBe(0o600);
  expect(sosia("undo").stderr).not.toContain("Not yet");
});
