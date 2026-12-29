// Asking through Heimdall (story ap-25). Heimdall knows the owner's plans and
// keys and which of them works right now; when it runs on this computer and
// has an OpenAI-format address, the settings offer it. Every Heimdall here is
// a stand-in on 127.0.0.1: no real Heimdall is needed, started or read. Every
// plan, model name and token is made up.
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import type { ChatEvent } from "../model/chat.ts";
import { modelClient, tryModel } from "../model/client.ts";
import { MODEL_FILE, readModel, saveModel, viewOf } from "../model/config.ts";
import { lookHere } from "../model/on-this-computer.ts";

const APP = "made-up-heimdall-app-token-0123SECRET";

let dir: string;
let home: string;
const noClaude = () => ({ file: path.join(home, "no-such-claude"), args: [] });
const closers: Array<() => Promise<void>> = [];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-heimdall-"));
  home = path.join(dir, "home");
});
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Seen {
  method: string;
  url: string;
  authorization: string | undefined;
  body: string;
}

interface Plan {
  model: string;
  usedUp?: boolean;
}

interface StandIn {
  /** Where it listens, without a path. */
  address: string;
  seen: Seen[];
  close: () => Promise<void>;
}

const HEALTH_WITH_CHAT = {
  status: "ok",
  chat: { chat_completions: "/v1/chat/completions", models: "/v1/models", app_token_required: true, local_only: true, available: true },
};

/**
 * A stand-in Heimdall. `health` is what GET /health answers. The chat goes to
 * the first plan that is not used up, the way Heimdall's failover does, and
 * says which model answered. With every plan used up it answers like
 * Heimdall: the last failure's status and heimdall_lanes_exhausted.
 */
async function heimdall(opts: { health?: unknown; healthStatus?: number; plans?: Plan[]; chat?: boolean } = {}): Promise<StandIn> {
  const plans = opts.plans ?? [{ model: "made-up-plan-a" }];
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ method: req.method ?? "", url: req.url ?? "", authorization: req.headers.authorization, body });
      const send = (status: number, value: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(value));
      };
      if (req.method === "GET" && req.url === "/health") return send(opts.healthStatus ?? 200, "health" in opts ? opts.health : HEALTH_WITH_CHAT);
      if (opts.chat === false || req.url !== "/v1/chat/completions" || req.method !== "POST") return send(404, { error: "not found" });
      if (req.headers.authorization !== `Bearer ${APP}`) return send(401, { error: { type: "invalid_app_token", message: "made-up refusal" } });
      const plan = plans.find((p) => !p.usedUp);
      if (!plan) return send(402, { error: { type: "heimdall_lanes_exhausted", message: "every lane failed" } });
      const asked = JSON.parse(body) as { stream?: boolean };
      const failedOver = plans.indexOf(plan) > 0 ? { failed_over_from: [{ lane_id: "lane-0", outcome: "out_of_credit" }] } : {};
      const about = { heimdall: { lane_id: `lane-${plans.indexOf(plan)}`, provider: "made-up", model: plan.model, ...failedOver } };
      if (!asked.stream) {
        return send(200, {
          id: "chatcmpl-h",
          object: "chat.completion",
          created: 1,
          model: plan.model,
          choices: [{ index: 0, message: { role: "assistant", content: "OK" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          ...about,
        });
      }
      res.writeHead(200, { "Content-Type": "text/event-stream", "X-Heimdall-Model": plan.model });
      const chunk = (delta: Record<string, unknown>, finish: string | null) =>
        `data: ${JSON.stringify({ id: "chatcmpl-h", object: "chat.completion.chunk", created: 1, model: plan.model, choices: [{ index: 0, delta, finish_reason: finish }], ...about })}\n\n`;
      res.write(chunk({ role: "assistant", content: "" }, null));
      res.write(chunk({ content: "Nothing about that is on file yet." }, null));
      res.write(chunk({}, "stop"));
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  let closed = false;
  const close = () =>
    closed
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          closed = true;
          server.closeAllConnections();
          server.close(() => resolve());
        });
  closers.push(close);
  return { address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen, close };
}

/** A port nothing listens on. */
async function closedPort(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

/** A stand-in Ollama with one model, so there is something else to use. */
async function ollama(): Promise<string> {
  const server = http.createServer((req, res) => {
    res.writeHead(req.url === "/api/tags" ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url === "/api/tags" ? { models: [{ name: "made-up-small:1b" }] } : {}));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  closers.push(() => new Promise<void>((resolve) => (server.closeAllConnections(), server.close(() => resolve()))));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

let server: AppServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

async function start(opts: { heimdallAddress: string; ollamaAddress?: string }) {
  const session = new Session();
  server = await startServer({ home, session, claude: noClaude(), heimdallAddress: opts.heimdallAddress, ollamaAddress: opts.ollamaAddress ?? `http://127.0.0.1:${await closedPort()}` });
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
  const chat = async (text: string): Promise<ChatEvent[]> => {
    const answer = await call("POST", "/api/chat", { text });
    expect(answer.status).toBe(200);
    return answer.text
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as ChatEvent);
  };
  return { call, chat };
}

describe("finding Heimdall on this computer", () => {
  it("offers a Heimdall that can carry a request, without a key, and only asked whether it can", async () => {
    const stand = await heimdall();
    const found = await lookHere({ claude: noClaude(), heimdallAddress: stand.address, ollamaAddress: `http://127.0.0.1:${await closedPort()}` });
    expect(found.heimdall).toEqual({ running: true, offered: true, available: true, tokenRequired: true, address: `${stand.address}/v1` });
    expect(stand.seen.map((s) => `${s.method} ${s.url}`)).toEqual(["GET /health"]);
    expect(stand.seen[0]!.authorization).toBeUndefined();
  });

  it("does not offer an older Heimdall without the chat address, and nothing breaks", async () => {
    const older = await heimdall({ health: { status: "ok" }, chat: false });
    const found = await lookHere({ claude: noClaude(), heimdallAddress: older.address, ollamaAddress: await ollama() });
    expect(found.heimdall).toMatchObject({ running: true, offered: false });
    expect(found.ollama).toMatchObject({ running: true, models: ["made-up-small:1b"] });
    expect(older.seen.map((s) => s.url)).toEqual(["/health"]);
  });

  it("offers nothing for a health answer it does not understand, or none at all", async () => {
    for (const health of [null, "ok", { chat: true }, { chat: { chat_completions: "https://elsewhere.example.org/v1/chat/completions" } }, { chat: { chat_completions: 7 } }]) {
      const odd = await heimdall({ health });
      expect((await lookHere({ claude: noClaude(), heimdallAddress: odd.address })).heimdall, JSON.stringify(health)).toMatchObject({ offered: false });
    }
    const broken = await heimdall({ healthStatus: 500 });
    expect((await lookHere({ claude: noClaude(), heimdallAddress: broken.address })).heimdall.offered).toBe(false);
    const gone = await lookHere({ claude: noClaude(), heimdallAddress: `http://127.0.0.1:${await closedPort()}` });
    expect(gone.heimdall).toMatchObject({ running: false, offered: false });
  });

  it("never looks for Heimdall anywhere but this computer", async () => {
    let asked = 0;
    const fetch = (async () => {
      asked += 1;
      return new Response("{}");
    }) as unknown as typeof globalThis.fetch;
    const found = await lookHere({ claude: noClaude(), heimdallAddress: "http://heimdall.example.org:4870", ollamaAddress: "http://models.example.org:11434", fetch });
    expect(asked).toBe(0);
    expect(found.heimdall.offered).toBe(false);
  });
});

describe("the Heimdall setting", () => {
  it("is saved without a key, on this computer only, and says what leaves through it", () => {
    const saved = saveModel(home, { provider: "heimdall", model: "auto", address: "http://127.0.0.1:4870/v1" });
    expect(saved).toEqual({ provider: "heimdall", model: "auto", address: "http://127.0.0.1:4870/v1" });
    const view = viewOf(saved);
    expect(view).toMatchObject({ provider: "heimdall", online: true, to: "Heimdall", hasKey: false });
    expect(view.sends).toMatch(/Heimdall/);
    expect(view.sends!.split(/[.!?](\s|$)/).filter((s) => s.trim()).length).toBe(1);
    expect(() => saveModel(home, { provider: "heimdall", model: "auto", address: "https://heimdall.example.org/v1" })).toThrow(/this computer/);
  });

  it("keeps Heimdall's app token for Sosia like a key: in model.json only, dropped when the address changes", () => {
    saveModel(home, { provider: "heimdall", model: "auto", address: "http://127.0.0.1:4870/v1", key: APP });
    expect(saveModel(home, { provider: "heimdall", model: "made-up-plan-b", address: "http://127.0.0.1:4870/v1" }).key).toBe(APP);
    expect(saveModel(home, { provider: "heimdall", model: "auto", address: "http://127.0.0.1:4871/v1" }).key).toBeUndefined();
    expect(fs.statSync(path.join(home, MODEL_FILE)).mode & 0o777).toBe(0o600);
    expect(readModel(home)?.key).toBeUndefined();
  });
});

describe("asking through Heimdall", () => {
  it("with one plan used up, the answer comes from another that works and says which model it was", async () => {
    const stand = await heimdall({ plans: [{ model: "made-up-plan-a", usedUp: true }, { model: "made-up-plan-b" }] });
    const setting = { provider: "heimdall" as const, model: "auto", address: `${stand.address}/v1`, key: APP };
    expect(await tryModel(modelClient(setting))).toEqual({ ok: true, model: "made-up-plan-b" });
    const chat = stand.seen.find((s) => s.url === "/v1/chat/completions")!;
    expect(chat.authorization).toBe(`Bearer ${APP}`);
    expect(JSON.parse(chat.body).model).toBe("auto");
  });

  it("the chat says which model answered", async () => {
    makeDemo({ home, mode: "own" });
    const stand = await heimdall({ plans: [{ model: "made-up-plan-a", usedUp: true }, { model: "made-up-plan-b" }] });
    const { call, chat } = await start({ heimdallAddress: stand.address });
    const here = (await call("GET", "/api/model")).json().here.heimdall;
    expect(here).toMatchObject({ offered: true });
    expect((await call("PUT", "/api/model", { provider: "heimdall", model: "auto", address: here.address, key: APP })).status).toBe(200);
    // Choosing sent nothing to the chat address; only the health question was asked.
    expect(stand.seen.every((s) => s.url === "/health")).toBe(true);
    const events = await chat("What do I know about kites?");
    expect(events.at(-1)).toEqual({ kind: "done" });
    expect(events).toContainEqual({ kind: "model", model: "made-up-plan-b" });
    expect(stand.seen.filter((s) => s.url === "/health").every((s) => s.authorization === undefined)).toBe(true);
  });

  it("when every plan is used up, says so in Sosia's words and names what else can be used", async () => {
    makeDemo({ home, mode: "own" });
    const stand = await heimdall({ plans: [{ model: "made-up-plan-a", usedUp: true }] });
    const { call, chat } = await start({ heimdallAddress: stand.address });
    await call("PUT", "/api/model", { provider: "heimdall", model: "auto", address: `${stand.address}/v1`, key: APP });
    const end = (await chat("Hello?")).at(-1) as Extract<ChatEvent, { kind: "error" }>;
    expect(end).toMatchObject({ kind: "error", code: "too_many" });
    expect(end.message).toMatch(/Heimdall/);
    expect(end.message).toMatch(/your own key/);
    expect(end.message).not.toMatch(/every lane failed|lanes_exhausted/);
  });

  it("a refused app token is told as Heimdall's, and the token is never repeated", async () => {
    const stand = await heimdall();
    const answer = await tryModel(modelClient({ provider: "heimdall", model: "auto", address: `${stand.address}/v1`, key: "made-up-wrong-token" }));
    expect(answer).toMatchObject({ ok: false, error: { code: "bad_key" } });
    expect(JSON.stringify(answer)).toMatch(/Heimdall/);
    expect(JSON.stringify(answer)).not.toContain("made-up-wrong-token");
  });

  it("when Heimdall stops, the window says so and what else can be used", async () => {
    makeDemo({ home, mode: "own" });
    const stand = await heimdall();
    const { call, chat } = await start({ heimdallAddress: stand.address, ollamaAddress: await ollama() });
    await call("PUT", "/api/model", { provider: "heimdall", model: "auto", address: `${stand.address}/v1`, key: APP });
    await stand.close();

    const end = (await chat("Hello?")).at(-1) as Extract<ChatEvent, { kind: "error" }>;
    expect(end).toMatchObject({ kind: "error", code: "model_not_running" });
    expect(end.message).toMatch(/Heimdall does not answer/);
    expect(end.message).toMatch(/Ollama/);
    expect(end.message).toMatch(/your own key/);

    const tried = (await call("POST", "/api/model/try")).json();
    expect(tried).toMatchObject({ ok: false, error: { code: "model_not_running" } });
    expect(tried.error.message).toMatch(/Heimdall does not answer/);
    expect(tried.error.message).toMatch(/Ollama/);

    const settings = await call("GET", "/api/model");
    expect(settings.status).toBe(200);
    expect(settings.json()).toMatchObject({ model: { provider: "heimdall" }, here: { heimdall: { running: false, offered: false }, ollama: { running: true } } });
  });
});
