import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { makeDemo } from "../demo.ts";
import { addNeighbour, changeNeighbour, openNeighbours, removeNeighbour } from "../neighbours.ts";
import { addSide, openChoices } from "../choices.ts";
import { saveModel } from "../model/config.ts";
import { modelClient } from "../model/client.ts";
import { draftPairs, neighbourDraft, neighbourDraftResult, decideDraftPair } from "../neighbour-drafts.ts";
import { openWriting, ownerSays } from "../writing.ts";
import { forget } from "../forget.ts";
vi.mock("../model/client.ts", async importOriginal => ({ ...await importOriginal<typeof import("../model/client.ts")>(), modelClient: vi.fn() }));
let home: string, token: string, id: number, app: AppServer, session: Session;
let clients: Client[] = [];
const request = { message: "Incoming confidential lavender parcel arrived.", reply: "Politely decline and say we can speak later." };
const approved = "Thanks for asking. I cannot help this time, but we can speak later.";
let answer = vi.fn(async (_prompt: string) => ({ text: "Thank you. I built 8 widgets. Let's speak later.", model: "made-up-model" }));
beforeEach(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-draft-"));
  makeDemo({ home, mode: "own" });
  const db = openNeighbours(home);
  const made = addNeighbour(db, { name: "Made-up caller", reads: [] });
  token = made.token; id = made.neighbour.id; db.close();
  saveModel(home, { provider: "ollama", model: "made-up-model" });
  answer = vi.fn(async (_prompt: string) => ({ text: "Thank you. I built 8 widgets. Let's speak later.", model: "made-up-model" }));
  vi.mocked(modelClient).mockImplementation(() => ({ model: "made-up-model", ask: async p => (await answer(p)).text, answer }));
  session = new Session(); app = await startServer({ home, session });
});
afterEach(async () => { for (const client of clients) await client.close(); clients = []; await app.close(); fs.rmSync(home, { recursive: true, force: true }); });
function change(value: Parameters<typeof changeNeighbour>[2]) { const db = openNeighbours(home); try { return changeNeighbour(db, id, value); } finally { db.close(); } }
async function connect(bearer = token) {
  const c = new Client({ name: "made-up neighbour", version: "1" }); clients.push(c);
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${app.port}/mcp`), { requestInit: { headers: { authorization: `Bearer ${bearer}` } } }));
  return c;
}
async function call(c: Client, name: string, args: Record<string, unknown>) { const result = await c.callTool({ name, arguments: args }) as { content: Array<{ text: string }> }; return JSON.parse(result.content[0]!.text); }
async function owner(method: string, route: string, body?: unknown, key = session.key) {
  return fetch(`http://127.0.0.1:${app.port}${route}`, { method, headers: { origin: `http://127.0.0.1:${app.port}`, authorization: `Bearer ${key}`, "content-type": "application/json" }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}

describe("neighbour drafts", () => {
  it("drafts and returns a correction over real /mcp; only the window grants learning, no can revoke, forget removes", async () => {
    const c = await connect();
    expect((await call(c, "twin_draft", request)).error).toBeTruthy();
    expect(answer).not.toHaveBeenCalled();
    change({ reads: ["draft"] });
    const choices = openChoices(home); const side = addSide(choices, { name: "Front desk", tone: "Avoid: widgets" }); choices.close(); change({ side: side.id });
    const draft = await call(c, "twin_draft", request);
    expect(draft).toMatchObject({ model: "made-up-model", side: "Front desk", claims: [expect.objectContaining({ good: false, why: "no link" })], tone: { passed: false } });
    expect(answer.mock.calls[0]![0]).toContain('"Avoid: widgets"');
    expect(fs.existsSync(path.join(home, "writing.db"))).toBe(false);
    expect(await call(c, "twin_draft_result", { id: draft.id, approved, approvedForLearning: true, state: "own" })).toMatchObject({ stored: true, state: "ask" });
    const db = openWriting(home); ownerSays(db, "own", { kind: "chat" }); expect(db.prepare("SELECT count(*) n FROM pieces WHERE state='own'").get()!.n).toBe(0); db.close();
    expect((await owner("POST", `/api/neighbour-drafts/${draft.id}`, { decision: "yes" }, token)).status).toBe(401);
    expect((await owner("GET", "/api/neighbour-drafts")).status).toBe(200);
    expect((await owner("POST", `/api/neighbour-drafts/${draft.id}`, { decision: "yes" })).status).toBe(200);
    expect(draftPairs(home)[0]!.state).toBe("own");
    expect((await owner("POST", `/api/neighbour-drafts/${draft.id}`, { decision: "no" })).status).toBe(200);
    const held = openWriting(home); expect(held.prepare("SELECT count(*) n FROM pieces WHERE state='own'").get()!.n).toBe(0); held.close();
    expect((await owner("DELETE", `/api/neighbour-drafts/${draft.id}`)).status).toBe(200);
    expect(draftPairs(home)).toEqual([]);
    expect((await call(c, "twin_draft_result", { id: draft.id, approved })).error).toBeTruthy();
    change({ on: false }); await expect(c.listTools()).rejects.toThrow();
  });
  it("never persists incoming quotations, result flags cannot grant consent, and not used stores nothing", async () => {
    change({ reads: ["draft"] });
    const draft = await neighbourDraft(home, "Made-up caller", token, request);
    expect(() => neighbourDraftResult(home, "Made-up caller", token, { id: draft.id, approved: request.message })).toThrow("quotes incoming");
    expect(fs.existsSync(path.join(home, "writing.db"))).toBe(false);
    expect(neighbourDraftResult(home, "Made-up caller", token, { id: draft.id, notUsed: true })).toMatchObject({ stored: false });
    expect(() => neighbourDraftResult(home, "Made-up caller", token, { id: draft.id, approved })).toThrow("expired");
    answer.mockResolvedValue({ text: request.message, model: "made-up-model" });
    await expect(neighbourDraft(home, "Made-up caller", token, request)).rejects.toThrow("quoted");
  });
  it("takes ordinary words that both sides use, and refuses a real quotation", async () => {
    change({ reads: ["draft"] });
    const material = { ...request, message: "Hi Reed,\nCould we meet on Tuesday at ten in the north hall to talk about the lavender? Let me know.\nThanks,\nWren" };
    const text = "Hi Wren,\nThanks for asking. Tuesday at ten works. I will let you know about the hall.\nReed";
    answer.mockResolvedValue({ text, model: "made-up-model" });
    const draft = await neighbourDraft(home, "Made-up caller", token, material);
    expect(draft.draft).toBe(text);
    for (const quoted of ["You asked: could we meet on Tuesday at ten in the north hall. Yes.", "Yes.\n> Let me know."]) {
      expect(() => neighbourDraftResult(home, "Made-up caller", token, { id: draft.id, approved: quoted })).toThrow("quotes incoming");
    }
    expect(neighbourDraftResult(home, "Made-up caller", token, { id: draft.id, approved: "Thanks, Tuesday at ten works. Let me know." })).toMatchObject({ stored: true });
    answer.mockResolvedValue({ text: "Fine. Could we meet on Tuesday at ten in the north hall to talk?", model: "made-up-model" });
    await expect(neighbourDraft(home, "Made-up caller", token, material)).rejects.toThrow("quoted");
  });
  it("binds ids to neighbour token, home and side, including rotation and reused row ids", async () => {
    change({ reads: ["draft"] });
    const draft = await neighbourDraft(home, "Made-up caller", token, request);
    const db = openNeighbours(home); const other = addNeighbour(db, { name: "Other caller", reads: ["draft"] }); db.close();
    expect(() => neighbourDraftResult(home, "Other caller", other.token, { id: draft.id, approved })).toThrow("expired");
    const renewed = change({ newToken: true })!;
    expect(() => neighbourDraftResult(home, "Made-up caller", renewed.token, { id: draft.id, approved })).toThrow("expired");
    const neighbours = openNeighbours(home); removeNeighbour(neighbours, id); const replaced = addNeighbour(neighbours, { name: "Made-up caller", reads: ["draft"] }); neighbours.close();
    expect(() => neighbourDraftResult(home, "Made-up caller", replaced.token, { id: draft.id, approved })).toThrow("expired");
  });
  it.each(["off", "right", "side", "token"])("rechecks %s after the model returns", async reason => {
    change({ reads: ["draft"] });
    answer.mockImplementation(async () => {
      if (reason === "off") change({ on: false });
      if (reason === "right") change({ reads: [] });
      if (reason === "side") change({ side: 998 });
      if (reason === "token") change({ newToken: true });
      return { text: "Thanks. I will respond later.", model: "made-up-model" };
    });
    await expect(neighbourDraft(home, "Made-up caller", token, request)).rejects.toThrow();
    expect(fs.existsSync(path.join(home, "writing.db"))).toBe(false);
  });
  it("keeps the hundredth draft usable, and says plainly when a pair is gone or the twin is busy", async () => {
    change({ reads: ["draft"] });
    const first = await neighbourDraft(home, "Made-up caller", token, request);
    for (let i = 1; i < 100; i++) await neighbourDraft(home, "Made-up caller", token, request);
    expect(neighbourDraftResult(home, "Made-up caller", token, { id: first.id, approved })).toMatchObject({ stored: true });
    const gone = `/api/neighbour-drafts/${"0".repeat(8)}-0000-4000-8000-${"0".repeat(12)}`;
    expect((await owner("DELETE", gone)).status).toBe(404);
    expect((await owner("DELETE", `/api/neighbour-drafts/${"-".repeat(36)}`)).status).toBe(404);
    const lock = path.join(home, "sosia.lock");
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, what: "record", since: new Date().toISOString() }));
    expect((await owner("DELETE", `/api/neighbour-drafts/${first.id}`)).status).toBe(409);
    expect((await owner("POST", `/api/neighbour-drafts/${first.id}`, { decision: "yes" })).status).toBe(409);
    fs.unlinkSync(lock);
  });
  it("does not reintroduce forgotten words via a fresh handle", async () => {
    change({ reads: ["draft"] });
    const first = await neighbourDraft(home, "Made-up caller", token, request);
    neighbourDraftResult(home, "Made-up caller", token, { id: first.id, approved });
    decideDraftPair(home, first.id, "yes");
    await forget(home, `sosia:draft/${first.id}`);
    const second = await neighbourDraft(home, "Made-up caller", token, request);
    expect(() => neighbourDraftResult(home, "Made-up caller", token, { id: second.id, approved })).toThrow("forgotten");
  });
});
