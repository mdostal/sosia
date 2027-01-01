// The rules of src/app/routes/ (story rt-101), shown on the hardly-shown routes. Made-up twins, words and people only.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import type { TailscaleRunner } from "../app/tailscale.ts";
import { makeDemo } from "../demo.ts";

const HOST = "example-box.example.test";
const ROUTES = fileURLToPath(new URL("../app/routes/", import.meta.url));

/** A made-up tailscale that keeps what `serve` was told. */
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
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-routes-"));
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

/** Sosia on a made-up twin, asked from this computer (`here`) and through the tailnet (`there`). */
async function started(mode: "own" | "mirror" = "own") {
  const home = path.join(dir, "twin");
  makeDemo({ home, mode });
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

describe("a route in src/app/routes/: hardly-shown", () => {
  it("is 401 with no key", async () => {
    const app = await started();
    expect((await app.here("GET", "/api/hardly-shown")).status).toBe(401);
  });

  it("answers a paired device, and no longer once it is removed", async () => {
    const app = await started();
    const { key } = app;
    expect((await app.here("POST", "/api/devices/enable", { key })).status).toBe(200);
    const { code } = (await app.here("POST", "/api/devices/code", { key })).json;
    const paired = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json;
    const answered = await app.there("GET", "/api/hardly-shown", { key: paired.key });
    expect(answered.status).toBe(200);
    expect(Array.isArray(answered.json.words)).toBe(true);
    expect((await app.here("DELETE", `/api/devices/${paired.device.id}`, { key })).status).toBe(200);
    expect((await app.there("GET", "/api/hardly-shown", { key: paired.key })).status).toBe(401);
  });

  it("changes nothing on a mirror", async () => {
    const app = await started("mirror");
    const refused = await app.here("POST", "/api/hardly-shown/refuse", { key: app.key, body: { word: "Ledgerline" } });
    expect(refused.status).toBe(409);
    expect(refused.json.error.code).toBe("mirror");
    expect(fs.existsSync(path.join(app.home, "hardly-shown.json"))).toBe(false);
  });

  it("is 413 for a body over 4096 bytes", async () => {
    const app = await started();
    const long = await app.here("POST", "/api/hardly-shown/refuse", { key: app.key, body: { word: "a".repeat(4096) } });
    expect(long.status).toBe(413);
    expect(fs.existsSync(path.join(app.home, "hardly-shown.json"))).toBe(false);
  });

  it("takes only the body it names", async () => {
    const app = await started();
    const extra = await app.here("POST", "/api/hardly-shown/refuse", { key: app.key, body: { word: "Ledgerline", more: 1 } });
    expect(extra.status).toBe(400);
    expect(extra.json.error.code).toBe("bad_request");
  });
});

describe("the route files", () => {
  it("never import server.ts", () => {
    const files = fs.readdirSync(ROUTES, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"));
    expect(files).toContain("hardly-shown.ts");
    for (const file of files) {
      const text = fs.readFileSync(path.join(ROUTES, file), "utf8");
      // `from "…"`, `import "…"` and `import("…")` alike.
      const imported = [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g)].map((found) => found[1]!);
      expect(imported.filter((name) => /(^|\/)server(\.ts)?$/.test(name)), file).toEqual([]);
    }
  });
});
