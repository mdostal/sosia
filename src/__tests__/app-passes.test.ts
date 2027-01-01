// Routes for automatic acceptance (story rt-27b, PANT-4792): "Not yet" on every write door while shut,
// GET /api/auto and POST /api/auto/look reading off and writing nothing, plus the five route cases for look.
// Every person, firm and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import type { TailscaleRunner } from "../app/tailscale.ts";
import { makeDemo } from "../demo.ts";
import { twinDbPath } from "../home.ts";
import { addDocument, suggest } from "../record.ts";

const HOST = "example-passes.example.test";

function fakeTailscale(): TailscaleRunner {
  const serve: { Web: Record<string, unknown>; TCP: Record<string, unknown> } = { Web: {}, TCP: {} };
  const ok = (stdout = "") => ({ ok: true, stdout, stderr: "", code: 0 });
  return async (args) => {
    if (args[0] === "status") return ok(JSON.stringify({ BackendState: "Running", Self: { DNSName: `${HOST}.` } }));
    if (args[1] === "status") return ok(JSON.stringify(serve));
    const port = /--https=(\d+)/.exec(args.join(" "))![1]!;
    serve.Web[`${HOST}:${port}`] = { Handlers: { "/": { Proxy: args.at(-1) } } };
    serve.TCP[port] = { HTTPS: true };
    return ok();
  };
}

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-passes-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Sent {
  key?: string;
  body?: unknown;
}

async function started(mode: "own" | "mirror" = "own") {
  const home = path.join(dir, "twin");
  makeDemo({ home, mode });
  if (mode === "own") {
    for (const name of ["first", "second"]) {
      const passage = `Ferries Lead at Gullwing Ferries, says ${name}.`;
      const { link } = addDocument(home, { name: `${name}.txt`, text: passage });
      suggest(home, { source: link, change: { do: "fact", kind: "role", name: "Ferries Lead", employer: "Gullwing Ferries" }, passage });
    }
  }
  const session = new Session();
  server = await startServer({ home, demoHome: path.join(dir, "demo"), session, tailscale: fakeTailscale() });
  const port = server.port;
  const asker = (host: string, scheme: string) => (method: string, route: string, sent: Sent = {}) =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const payload = sent.body === undefined ? undefined : JSON.stringify(sent.body);
      const headers = {
        host,
        origin: `${scheme}://${host}`,
        ...(sent.key ? { authorization: `Bearer ${sent.key}` } : {}),
        ...(payload === undefined ? {} : { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) }),
      };
      const req = http.request({ host: "127.0.0.1", port, method, path: route, headers, agent: false }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(body) }));
      });
      req.on("error", reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  return { home, key: session.key, here: asker(`127.0.0.1:${port}`, "http"), there: asker(HOST, "https") };
}

describe("automatic acceptance routes while shut", () => {
  it("answers Not yet on set, run, undo and again and changes no table", async () => {
    const app = await started();
    const before = fs.readFileSync(twinDbPath(app.home));
    for (const [route, body] of [
      ["/api/auto/set", { enabled: true }],
      ["/api/auto/run", {}],
      ["/api/auto/undo", { all: true }],
      ["/api/auto/again", { pass: 1 }],
    ] as const) {
      const res = await app.here("POST", route, { key: app.key, body });
      expect(res.status, route).toBe(409);
      expect(res.json.error.code, route).toBe("not_yet");
      expect(res.json.error.message, route).toContain("Not yet");
      expect(JSON.stringify(res.json).toLowerCase(), route).not.toContain("round");
    }
    expect(fs.readFileSync(twinDbPath(app.home)).equals(before)).toBe(true);
  });

  it("answers GET /api/auto with setting off and writes nothing", async () => {
    const app = await started();
    const before = fs.readFileSync(twinDbPath(app.home));
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ enabled: false, level: "careful", open: false, passes: [], lines: [], next: null });
    expect(JSON.stringify(res.json).toLowerCase()).not.toContain("round");
    expect(fs.readFileSync(twinDbPath(app.home)).equals(before)).toBe(true);
  });

  it("rejects round on undo and returns 404 for rate", async () => {
    const app = await started();
    expect((await app.here("POST", "/api/auto/undo", { key: app.key, body: { round: 1 } })).status).toBe(400);
    expect((await app.here("POST", "/api/auto/rate", { key: app.key, body: { line: 1 } })).status).toBe(404);
  });
});

describe("POST /api/auto/look: the five route cases", () => {
  it("is 401 with no key", async () => {
    const app = await started();
    expect((await app.here("POST", "/api/auto/look", { body: {} })).status).toBe(401);
  });

  it("answers a paired device, and 401 once that device is removed", async () => {
    const app = await started();
    const { key } = app;
    expect((await app.here("POST", "/api/devices/enable", { key })).status).toBe(200);
    const { code } = (await app.here("POST", "/api/devices/code", { key })).json;
    const paired = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json;

    const before = fs.readFileSync(twinDbPath(app.home));
    const answered = await app.there("POST", "/api/auto/look", { key: paired.key, body: {} });
    expect(answered.status).toBe(200);
    expect(answered.json).toMatchObject({ enabled: false, level: "careful", open: false, counts: { take: 1 } });
    expect(fs.readFileSync(twinDbPath(app.home)).equals(before)).toBe(true);

    expect((await app.here("DELETE", `/api/devices/${paired.device.id}`, { key })).status).toBe(200);
    expect((await app.there("POST", "/api/auto/look", { key: paired.key, body: {} })).status).toBe(401);
  });

  it("answers 409 mirror on a copy of GigRadar", async () => {
    const app = await started("mirror");
    const res = await app.here("POST", "/api/auto/look", { key: app.key, body: {} });
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe("mirror");
  });

  it("is 413 for a body over 4096 bytes", async () => {
    const app = await started();
    const res = await app.here("POST", "/api/auto/look", { key: app.key, body: { level: "a".repeat(4096) } });
    expect(res.status).toBe(413);
  });

  it("takes only the body it names", async () => {
    const app = await started();
    const res = await app.here("POST", "/api/auto/look", { key: app.key, body: { round: 1 } });
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe("bad_request");
  });
});
