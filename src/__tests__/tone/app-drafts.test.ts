// Drafts in the window (ap-12): POST /api/drafts/check and a chat asked for
// a draft in one side. Nothing is written and nothing is sent anywhere but the
// owner's model. All people, sides and words here are made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../../app/launch.ts";
import { startServer, type AppServer } from "../../app/server.ts";
import { makeDemo } from "../../demo.ts";
import { addCareerEvidence, upsertCareerNode } from "../../graph/index.ts";
import { twinDbPath } from "../../home.ts";
import { saveModel } from "../../model/config.ts";
import { fakeModel, scriptedEngine, type FakeModel, type Line, type Step } from "../../model/fake.ts";
import { WORK_TONE } from "./drafts.ts";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-drafts-app-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

function call(port: number, opts: { method: string; path: string; headers: Record<string, string>; body?: string }): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: opts.method, path: opts.path, headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

const printOf = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** A made-up twin with one passage that holds a number, and one for another side. */
function home(): { home: string; held: string; other: string } {
  const where = path.join(dir, "demo");
  makeDemo({ home: where, mode: "own" });
  const db = new DatabaseSync(twinDbPath(where));
  const at = { db, now: "2026-12-01T00:00:00.000Z" };
  const node = upsertCareerNode({ kind: "project", name: "Queue rewrite" }, at);
  const held = `sosia:evidence/${addCareerEvidence({ nodeId: node.id }, { sourceKind: "owner", source: "owner:queue", passage: "The rewrite cut queue time by 35 percent in the first month." }, at).id}`;
  const other = `sosia:evidence/${addCareerEvidence({ nodeId: node.id }, { sourceKind: "owner", source: "owner:bowls", passage: "MARKER-BOWLS: I sold 12 bowls at the fair." }, at).id}`;
  db.close();
  return { home: where, held, other };
}

async function begin(where: string, opts: { script?: Line[]; engines?: Step[][] } = {}) {
  const session = new Session();
  const models: FakeModel[] = [];
  const engines: ReturnType<typeof scriptedEngine>[] = [];
  server = await startServer({
    home: where,
    session,
    modelClient: () => {
      const model = fakeModel(opts.script ?? ['{"remarks":[]}']);
      models.push(model);
      return model;
    },
    chatEngine: () => {
      const engine = scriptedEngine(opts.engines?.[engines.length] ?? ["Nothing more."]);
      engines.push(engine);
      return engine;
    },
  });
  const port = server.port;
  const traded = await call(port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
  const key = (JSON.parse(traded.body) as { key: string }).key;
  const send = async (method: string, where: string, body: unknown) => {
    const answer = await call(port, { method, path: where, headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { ...answer, json: () => JSON.parse(answer.body) };
  };
  const sides = async () => {
    const work = (await send("POST", "/api/sides", { name: "Work", tone: WORK_TONE })).json().side as { id: number };
    const hobby = (await send("POST", "/api/sides", { name: "Hobby", tone: "" })).json().side as { id: number };
    return { work, hobby };
  };
  return { port, key, send, models, engines, sides };
}

const goblins = (number: string, link: string) => `This sprint we hunted the goblin of the slow queue through the caves of the build. In the end it ran ${number} percent faster (${link}). The goblin sulks in its cave.`;

describe("POST /api/drafts/check", () => {
  it("with no model, a pasted draft is still checked by the plain rules, and comes back as it went (AC 6)", async () => {
    const twin = home();
    const before = printOf(twinDbPath(twin.home));
    const { send, sides, models } = await begin(twin.home);
    const { work } = await sides();
    const text = "Thanks all. Let's circle back on the queue next week.";
    const checked = await send("POST", "/api/drafts/check", { text, side: work.id });
    expect(checked.status).toBe(200);
    expect(checked.json()).toMatchObject({ draft: text, claims: [], tone: { reading: "no_model", passed: false, remarks: [{ kind: "word", sentence: "Let's circle back on the queue next week." }] } });
    expect(models).toEqual([]);
    expect(printOf(twinDbPath(twin.home))).toBe(before);
  });

  it("asks the owner's model to read it against the side's rules, and leaves it unchanged (AC 2)", async () => {
    const twin = home();
    saveModel(twin.home, { provider: "ollama", model: "made-up-llm" });
    const sentence = "Like a dawn over a sleeping valley, the deploy blossomed.";
    const { send, sides, models } = await begin(twin.home, { script: [JSON.stringify({ remarks: [{ sentence, why: "Too flowery for work." }] })] });
    const { work } = await sides();
    const text = `The deploy is out. ${sentence}`;
    const checked = (await send("POST", "/api/drafts/check", { text, side: work.id })).json();
    expect(checked.draft).toBe(text);
    expect(checked.tone).toMatchObject({ reading: "done", passed: false, remarks: [{ kind: "reading", sentence, why: "Too flowery for work." }] });
    expect(models[0]!.asked[0]).toContain(WORK_TONE);
  });

  it("I mean it passes the goblin report's tone, and a number the twin does not hold is still marked (AC 3, AC 4)", async () => {
    const twin = home();
    saveModel(twin.home, { provider: "ollama", model: "made-up-llm" });
    const { send, sides, models } = await begin(twin.home, { script: [JSON.stringify({ remarks: [{ sentence: "The goblin sulks in its cave.", why: "Too playful." }] })] });
    const { work } = await sides();
    await send("PUT", "/api/sides/pieces", { link: twin.held, side: work.id });

    const good = (await send("POST", "/api/drafts/check", { text: goblins("35", twin.held), side: work.id, meanIt: true })).json();
    expect(good.tone).toMatchObject({ passed: true, meantIt: true, reading: "off", remarks: [] });
    expect(good.claims).toEqual([expect.objectContaining({ good: true, links: [twin.held] })]);
    expect(models.flatMap((model) => model.asked)).toEqual([]);

    const wrong = (await send("POST", "/api/drafts/check", { text: goblins("90", twin.held), side: work.id, meanIt: true })).json();
    expect(wrong.tone).toMatchObject({ passed: true, meantIt: true });
    expect(wrong.claims).toEqual([expect.objectContaining({ good: false, numbers: ["90"] })]);
  });

  it("marks a piece from another side without a yes, and never shows its words (AC 5)", async () => {
    const twin = home();
    const { send, sides } = await begin(twin.home);
    const { work, hobby } = await sides();
    await send("PUT", "/api/sides/pieces", { link: twin.other, side: hobby.id });
    const checked = await send("POST", "/api/drafts/check", { text: `I sold bowls at the fair (${twin.other}).`, side: work.id });
    expect(checked.json().claims[0]).toMatchObject({ good: false, why: "a piece from another side, without your yes" });
    expect(checked.body).not.toContain("MARKER-BOWLS");
  });

  it("refuses what is not a draft in Sosia's own words", async () => {
    const twin = home();
    const { send } = await begin(twin.home);
    expect((await send("POST", "/api/drafts/check", { text: "" })).status).toBe(400);
    expect((await send("POST", "/api/drafts/check", "{")).status).toBe(400);
    expect((await send("POST", "/api/drafts/check", { text: "Hi.", side: 999 })).status).toBe(404);
    const tooLong = await send("POST", "/api/drafts/check", { text: "word ".repeat(5000) });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body).not.toContain("word word");
  });
});

describe("a chat asked for a draft", () => {
  const lines = (body: string) => body.trim().split("\n").map((line) => JSON.parse(line) as { kind: string; claims?: unknown[] });

  it("keeps a piece from another side out of the request, and the draft cannot carry it (AC 5)", async () => {
    const twin = home();
    saveModel(twin.home, { provider: "ollama", model: "made-up-llm" });
    const { send, sides, engines } = await begin(twin.home, { engines: [[{ call: "open", input: { link: twin.other } }, { call: "open", input: { link: twin.held } }, `The queue got 35 percent faster (${twin.held}). I sold bowls at the fair (${twin.other}).`]] });
    const { work, hobby } = await sides();
    await send("PUT", "/api/sides/pieces", { link: twin.other, side: hobby.id });
    await send("PUT", "/api/sides/pieces", { link: twin.held, side: work.id });

    const answer = await send("POST", "/api/chat", { text: "Draft a short update for the team.", side: work.id, draft: true });
    expect(answer.status).toBe(200);
    const seen = engines[0]!.seen[0]!;
    expect(seen.input.system).toMatch(/draft/i);
    expect(seen.input.system).toMatch(/GigRadar/);
    expect(JSON.stringify(seen)).not.toContain("MARKER-BOWLS");
    const claims = lines(answer.body).find((event) => event.kind === "claims")!.claims;
    expect(claims).toEqual([expect.objectContaining({ good: true, links: [twin.held] }), expect.objectContaining({ good: false, links: [twin.other] })]);
  });
});
