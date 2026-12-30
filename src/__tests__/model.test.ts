// The model the owner has (story ap-04): what is on this computer first, then
// the owner's own key or address. Every model here is a stand-in on
// 127.0.0.1, or a fetch that answers in its place. Every key is made up.
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import { modelClient, tryModel } from "../model/client.ts";
import { checkModelAddress, MODEL_FILE, readModel, saveModel, viewOf } from "../model/config.ts";
import { fakeModel } from "../model/fake.ts";
import { lookHere } from "../model/on-this-computer.ts";

const KEY = "made-up-key-0123456789abcdefSECRET";
const OTHER_KEY = "made-up-key-other-9876543210ZZZ";

let dir: string;
let home: string;
const noClaude = () => ({ file: path.join(home, "no-such-claude"), args: [] });
const closers: Array<() => Promise<void>> = [];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-model-"));
  home = path.join(dir, "home");
});
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Seen {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** A stand-in model server on 127.0.0.1 that records every request. */
async function standIn(answer: (seen: Seen) => { status?: number; body: unknown; headers?: Record<string, string> }): Promise<{ address: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const one = { method: req.method ?? "", url: req.url ?? "", headers: req.headers, body };
      seen.push(one);
      const reply = answer(one);
      res.writeHead(reply.status ?? 200, { "Content-Type": "application/json", ...reply.headers });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  closers.push(() => new Promise<void>((resolve) => (server.closeAllConnections(), server.close(() => resolve()))));
  return { address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}

/** A port nothing listens on. */
async function closedPort(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

const chatAnswer = (text = "OK") => ({
  id: "chatcmpl-1",
  object: "chat.completion",
  created: 1,
  model: "made-up-model",
  choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
});

/** A stand-in Ollama: its list of models, and an OpenAI-format chat. */
const ollama = (models = ["made-up-small:1b", "made-up-large:8b"]) =>
  standIn((seen) => (seen.url === "/api/tags" ? { body: { models: models.map((name) => ({ name })) } } : seen.url === "/v1/chat/completions" ? { body: chatAnswer() } : { status: 404, body: {} }));

/** Every file under the folder whose bytes hold the text. */
function filesHolding(folder: string, text: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(folder, { withFileTypes: true, recursive: true })) {
    const file = path.join(entry.parentPath, entry.name);
    if (entry.isFile() && fs.readFileSync(file).includes(text)) out.push(path.relative(folder, file));
  }
  return out;
}

describe("the setting", () => {
  it("keeps a key in model.json, readable by the owner only, and shows it nowhere", () => {
    saveModel(home, { provider: "anthropic", model: "made-up-sonnet", key: KEY });
    const file = path.join(home, MODEL_FILE);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(readModel(home)?.key).toBe(KEY);
    const view = viewOf(readModel(home)!);
    expect(JSON.stringify(view)).not.toContain(KEY);
    expect(view.hasKey).toBe(true);
  });

  it("asks for a key where the company needs one", () => {
    expect(() => saveModel(home, { provider: "openai", model: "made-up-gpt" })).toThrow(/OpenAI needs your own key/);
  });

  it("keeps the key when only the model changes", () => {
    saveModel(home, { provider: "address", model: "a", address: "https://models.example.org/v1", key: KEY });
    saveModel(home, { provider: "address", model: "b", address: "https://models.example.org/v1/" });
    expect(readModel(home)).toEqual({ provider: "address", model: "b", address: "https://models.example.org/v1", key: KEY });
  });

  it("drops the key when the address changes", () => {
    saveModel(home, { provider: "address", model: "a", address: "https://models.example.org/v1", key: KEY });
    saveModel(home, { provider: "address", model: "a", address: "https://other.example.net/v1" });
    expect(readModel(home)?.key).toBeUndefined();
    expect(fs.readFileSync(path.join(home, MODEL_FILE), "utf8")).not.toContain(KEY);
  });

  it("drops the key when the provider changes, even to one that needs a key", () => {
    saveModel(home, { provider: "openai", model: "a", key: KEY });
    expect(() => saveModel(home, { provider: "anthropic", model: "a" })).toThrow(/Anthropic needs your own key/);
    saveModel(home, { provider: "ollama", model: "made-up-small:1b" });
    expect(fs.readFileSync(path.join(home, MODEL_FILE), "utf8")).not.toContain(KEY);
  });

  it("refuses an address on another computer without https", () => {
    expect(checkModelAddress("http://models.example.org/v1")).toMatch(/https/);
    expect(() => saveModel(home, { provider: "address", model: "a", address: "http://203.0.113.7:8080/v1", key: KEY })).toThrow(/https/);
    expect(fs.existsSync(path.join(home, MODEL_FILE))).toBe(false);
    expect(checkModelAddress("http://127.0.0.1:8080/v1")).toBeNull();
    expect(checkModelAddress("http://localhost:8080/v1")).toBeNull();
    expect(checkModelAddress("https://models.example.org/v1")).toBeNull();
    expect(checkModelAddress("https://name:pw@models.example.org/v1")).toMatch(/name or password/);
    expect(checkModelAddress("ftp://models.example.org")).not.toBeNull();
  });

  it("looks for Ollama on this computer only", () => {
    expect(() => saveModel(home, { provider: "ollama", model: "m", address: "https://models.example.org" })).toThrow(/this computer/);
  });

  it("says in one sentence what an online model gets, and nothing for one on this computer", () => {
    const online = viewOf({ provider: "google", model: "made-up-gemini", key: KEY });
    expect(online.online).toBe(true);
    expect(online.sends).toMatch(/^What your twin finds for a question is sent to Google; held pieces never are\.$/);
    expect(online.sends!.split(/[.!?](\s|$)/).filter((s) => s.trim()).length).toBe(1);
    expect(viewOf({ provider: "address", model: "m", address: "https://models.example.org/v1" }).sends).toMatch(/models\.example\.org/);
    expect(viewOf({ provider: "ollama", model: "m", address: "http://127.0.0.1:11434" }).sends).toBeNull();
    expect(viewOf({ provider: "address", model: "m", address: "http://127.0.0.1:9/v1" }).online).toBe(false);
  });
});

describe("what is on this computer", () => {
  it("offers a running Ollama's models without a key, and only asked for its list", async () => {
    const stand = await ollama();
    const found = await lookHere({ claude: noClaude(), ollamaAddress: stand.address, heimdallAddress: `http://127.0.0.1:${await closedPort()}` });
    expect(found.ollama).toEqual({ running: true, address: stand.address, models: ["made-up-small:1b", "made-up-large:8b"] });
    expect(stand.seen.map((s) => `${s.method} ${s.url}`)).toEqual(["GET /api/tags"]);
    expect(stand.seen[0]!.headers.authorization).toBeUndefined();
  });

  it("says Ollama is not running when nothing answers, without throwing", async () => {
    const found = await lookHere({ claude: noClaude(), ollamaAddress: `http://127.0.0.1:${await closedPort()}`, heimdallAddress: `http://127.0.0.1:${await closedPort()}` });
    expect(found.ollama.running).toBe(false);
    expect(found.ollama.models).toEqual([]);
  });

  it("never looks anywhere but this computer", async () => {
    const fetch = vi.fn();
    const found = await lookHere({ claude: noClaude(), ollamaAddress: "http://models.example.org:11434", heimdallAddress: "http://heimdall.example.org:4870", fetch: fetch as unknown as typeof globalThis.fetch });
    expect(fetch).not.toHaveBeenCalled();
    expect(found.ollama.running).toBe(false);
  });
});

describe("one client for every kind", () => {
  it("asks Ollama through its OpenAI-format address, without a key", async () => {
    const stand = await ollama();
    const answer = await tryModel(modelClient({ provider: "ollama", model: "made-up-small:1b", address: stand.address }));
    expect(answer).toMatchObject({ ok: true });
    const chat = stand.seen.find((s) => s.url === "/v1/chat/completions")!;
    expect(JSON.parse(chat.body).model).toBe("made-up-small:1b");
  });

  it("sends the key to the place it was given for, and the test call holds nothing from the twin", async () => {
    const stand = await standIn(() => ({ body: chatAnswer() }));
    await tryModel(modelClient({ provider: "address", model: "made-up", address: `${stand.address}/v1`, key: KEY }));
    expect(stand.seen[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(stand.seen[0]!.body).not.toMatch(/sosia:/);
  });

  it("asks Anthropic, OpenAI and Google at their own addresses", async () => {
    const hosts: string[] = [];
    const fetch = (async (input: string | URL | Request) => {
      hosts.push(new URL(String(input instanceof Request ? input.url : input)).host);
      return new Response(JSON.stringify({ error: { message: "made up" } }), { status: 401, headers: { "Content-Type": "application/json" } });
    }) as typeof globalThis.fetch;
    for (const provider of ["anthropic", "openai", "google"] as const) await tryModel(modelClient({ provider, model: "made-up", key: KEY }, { fetch }));
    expect(hosts).toEqual(["api.anthropic.com", "api.openai.com", "generativelanguage.googleapis.com"]);
  });

  it("never takes a company's address from the environment", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "http://198.51.100.9:8080/v1");
    vi.stubEnv("OPENAI_BASE_URL", "http://198.51.100.9:8080/v1");
    try {
      const hosts: string[] = [];
      const fetch = (async (input: string | URL | Request) => {
        hosts.push(new URL(String(input instanceof Request ? input.url : input)).host);
        return new Response("{}", { status: 401, headers: { "Content-Type": "application/json" } });
      }) as typeof globalThis.fetch;
      for (const provider of ["anthropic", "openai"] as const) await tryModel(modelClient({ provider, model: "made-up", key: KEY }, { fetch }));
      expect(hosts).toEqual(["api.anthropic.com", "api.openai.com"]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("refuses to follow a redirect, so nothing goes somewhere else", async () => {
    const elsewhere = await standIn(() => ({ body: { choices: [] } }));
    const mover = await standIn(() => ({ status: 307, body: {}, headers: { Location: `${elsewhere.address}/v1/chat/completions` } }));
    const answer = await tryModel(modelClient({ provider: "address", model: "m", address: `${mover.address}/v1` }));
    expect(answer).toMatchObject({ ok: false, error: { code: "failed", message: expect.stringContaining("another address") } });
    expect(mover.seen).toHaveLength(1);
    expect(elsewhere.seen).toHaveLength(0);
  });

  it("a wrong Google key is a wrong key, though Google answers 400", async () => {
    const fetch = (async () =>
      new Response(JSON.stringify({ error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })) as typeof globalThis.fetch;
    const answer = await tryModel(modelClient({ provider: "google", model: "made-up", key: KEY }, { fetch }));
    expect(answer).toMatchObject({ ok: false, error: { code: "bad_key" } });
  });

  it("gives each failure its own message, and never the key", async () => {
    const said = (status: number) =>
      standIn((seen) => ({ status, body: { error: { message: `refused ${seen.headers.authorization ?? ""}` } } }));
    const wrong = await said(401);
    const many = await said(429);
    const offline = (async () => {
      throw new TypeError("fetch failed", { cause: Object.assign(new Error(`getaddrinfo ENOTFOUND models.example.org ${KEY}`), { code: "ENOTFOUND" }) });
    }) as typeof globalThis.fetch;
    const answers = [
      await tryModel(modelClient({ provider: "address", model: "m", address: `${wrong.address}/v1`, key: KEY })),
      await tryModel(modelClient({ provider: "address", model: "m", address: "https://models.example.org/v1", key: KEY }, { fetch: offline })),
      await tryModel(modelClient({ provider: "address", model: "m", address: `${many.address}/v1`, key: KEY })),
      await tryModel(modelClient({ provider: "ollama", model: "m", address: `http://127.0.0.1:${await closedPort()}` })),
    ];
    expect(answers.map((a) => (a.ok ? "ok" : a.error.code))).toEqual(["bad_key", "offline", "too_many", "model_not_running"]);
    const messages = answers.map((a) => (a.ok ? "" : a.error.message));
    expect(new Set(messages).size).toBe(4);
    for (const message of messages) expect(message).not.toContain(KEY);
    expect(JSON.stringify(answers)).not.toContain(KEY);
  });

  it("a scripted model answers in tests, and fails on cue", async () => {
    const fake = fakeModel(["Hello.", { fail: "too_many" }]);
    const first = await tryModel(fake);
    // What the model said is not handed back: an address could echo the key.
    expect(first).toEqual({ ok: true, model: expect.any(String) });
    expect(await tryModel(fake)).toMatchObject({ ok: false, error: { code: "too_many" } });
    expect(fake.asked).toHaveLength(2);
  });
});

describe("the model routes", () => {
  let server: AppServer | null = null;
  afterEach(async () => {
    await server?.close();
    server = null;
  });

  async function start(opts: { ollamaAddress?: string; fetch?: typeof globalThis.fetch } = {}) {
    const session = new Session();
    server = await startServer({ home, session, claude: noClaude(), ollamaAddress: opts.ollamaAddress ?? `http://127.0.0.1:${await closedPort()}`, heimdallAddress: `http://127.0.0.1:${await closedPort()}`, ...(opts.fetch ? { fetch: opts.fetch } : {}) });
    const origin = `http://127.0.0.1:${server.port}`;
    const traded = await fetch(`${origin}/api/start`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
    const { key } = (await traded.json()) as { key: string };
    const call = async (method: string, route: string, body?: unknown) => {
      const res = await fetch(`${origin}${route}`, {
        method,
        headers: { authorization: `Bearer ${key}`, ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await res.text();
      return { status: res.status, text, json: () => JSON.parse(text) };
    };
    return { call, origin };
  }

  it("with nothing set up, says what can be used and how to get it, and search and the records still work", async () => {
    makeDemo({ home, mode: "own" });
    const { call } = await start();
    const answer = await call("GET", "/api/model");
    expect(answer.status).toBe(200);
    expect(answer.json()).toMatchObject({ model: null, here: { ollama: { running: false, models: [] } } });
    for (const route of ["/api/status", "/api/search?q=jig", "/api/find?q=jig", "/api/facts", "/api/evidence", "/api/recordings", "/api/waiting"]) {
      expect((await call("GET", route)).status, route).toBe(200);
    }
  });

  it("answers about the model even when there is no twin", async () => {
    const { call } = await start();
    expect((await call("GET", "/api/model")).json().model).toBeNull();
  });

  it("offers a running Ollama, and sends it nothing until the owner chose it", async () => {
    const stand = await ollama();
    const { call } = await start({ ollamaAddress: stand.address });
    expect((await call("GET", "/api/model")).json().here.ollama).toMatchObject({ running: true, models: ["made-up-small:1b", "made-up-large:8b"] });
    expect(stand.seen.every((s) => s.method === "GET" && s.url === "/api/tags")).toBe(true);
    const saved = await call("PUT", "/api/model", { provider: "ollama", model: "made-up-small:1b" });
    expect(saved.status).toBe(200);
    expect(stand.seen.every((s) => s.url === "/api/tags")).toBe(true);
    const tried = (await call("POST", "/api/model/try")).json();
    expect(tried).toMatchObject({ ok: true });
    expect(stand.seen.some((s) => s.url === "/v1/chat/completions")).toBe(true);
  });

  it("says whether the chosen Ollama runs from its list alone, and says nothing it cannot know (PANT-4402)", async () => {
    const stand = await ollama();
    const { call } = await start({ ollamaAddress: stand.address });
    expect((await call("GET", "/api/model/state")).json()).toEqual({ chosen: false, running: null });
    await call("PUT", "/api/model", { provider: "ollama", model: "made-up-small:1b" });
    expect((await call("GET", "/api/model/state")).json()).toEqual({ chosen: true, running: true });
    expect(stand.seen.every((s) => s.method === "GET" && s.url === "/api/tags")).toBe(true);
    saveModel(home, { provider: "ollama", model: "made-up-small:1b", address: `http://127.0.0.1:${await closedPort()}` });
    expect((await call("GET", "/api/model/state")).json()).toEqual({ chosen: true, running: false });
    saveModel(home, { provider: "anthropic", model: "made-up-model", key: KEY });
    const online = await call("GET", "/api/model/state");
    expect(online.json()).toEqual({ chosen: true, running: null });
    expect(online.text).not.toContain(KEY);
  });

  it("keeps the key only in model.json: not in answers, logs or errors", async () => {
    const logged: string[] = [];
    for (const level of ["log", "error", "warn", "info", "debug"] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(" ")));
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => (logged.push(String(chunk)), true));
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => (logged.push(String(chunk)), true));
    const stand = await standIn((seen) => ({ status: 401, body: { error: { message: `bad key ${seen.headers.authorization}` } } }));
    makeDemo({ home, mode: "own" });
    const { call } = await start();
    const bodies: string[] = [];
    const saved = await call("PUT", "/api/model", { provider: "address", model: "m", address: `${stand.address}/v1`, key: KEY });
    bodies.push(saved.text);
    expect(saved.status).toBe(200);
    expect(saved.json().model).toMatchObject({ provider: "address", hasKey: true });
    bodies.push((await call("GET", "/api/model")).text);
    bodies.push((await call("POST", "/api/model/try")).text);
    bodies.push((await call("PUT", "/api/model", { provider: "address", model: "m", address: "http://198.51.100.9/v1", key: KEY })).text);
    bodies.push((await call("PUT", "/api/model", { provider: "nope", key: KEY })).text);
    stderr.mockRestore();
    stdout.mockRestore();
    expect(stand.seen[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
    for (const body of bodies) expect(body).not.toContain(KEY);
    for (const line of logged) expect(line).not.toContain(KEY);
    expect(filesHolding(home, KEY)).toEqual([MODEL_FILE]);
  });

  it("drops the old key when the address changes, and never sends it to the new one", async () => {
    const first = await standIn(() => ({ body: chatAnswer() }));
    const second = await standIn(() => ({ body: chatAnswer() }));
    const { call } = await start();
    await call("PUT", "/api/model", { provider: "address", model: "m", address: `${first.address}/v1`, key: KEY });
    const moved = await call("PUT", "/api/model", { provider: "address", model: "m", address: `${second.address}/v1` });
    expect(moved.json().model.hasKey).toBe(false);
    await call("POST", "/api/model/try");
    expect(second.seen).toHaveLength(1);
    expect(JSON.stringify(second.seen[0]!.headers)).not.toContain(KEY);
    expect(first.seen).toHaveLength(0);
    expect(filesHolding(home, KEY)).toEqual([]);
  });

  it("refuses an address on another computer without https, and keeps what was there", async () => {
    const { call } = await start();
    await call("PUT", "/api/model", { provider: "anthropic", model: "made-up-sonnet", key: OTHER_KEY });
    const refused = await call("PUT", "/api/model", { provider: "address", model: "m", address: "http://models.example.org/v1", key: KEY });
    expect(refused.status).toBe(400);
    expect(refused.json().error).toMatchObject({ code: "bad_request" });
    expect(refused.json().error.message).toMatch(/https/);
    expect(readModel(home)).toMatchObject({ provider: "anthropic", key: OTHER_KEY });
  });

  it("says what an online model gets when it is chosen", async () => {
    const { call } = await start();
    const saved = (await call("PUT", "/api/model", { provider: "openai", model: "made-up-gpt", key: KEY })).json();
    expect(saved.model.sends).toBe("What your twin finds for a question is sent to OpenAI; held pieces never are.");
  });

  it("says there is no model to try yet", async () => {
    const { call } = await start();
    expect((await call("POST", "/api/model/try")).json()).toMatchObject({ ok: false, error: { code: "no_model" } });
  });

  it("refuses a change from another page or without a key", async () => {
    const { origin } = await start();
    const foreign = await fetch(`${origin}/api/model`, { method: "PUT", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" });
    expect(foreign.status).toBe(403);
    const noKey = await fetch(`${origin}/api/model`, { method: "PUT", headers: { origin, "content-type": "application/json" }, body: "{}" });
    expect(noKey.status).toBe(401);
    expect(fs.existsSync(path.join(home, MODEL_FILE))).toBe(false);
  });
});
