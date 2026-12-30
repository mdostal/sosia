// Local names (PANT-4433, vulcan#134): Sosia registers itself in the per-user
// list of running apps, accepts its own `<name>.localhost` Host through the
// shared front door (including streamed chat), keeps the start code and guard,
// and still works without the front door. All people and words here are made up.
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { FRONT_DOOR_FILE, isStale, nameFromHost, readEntry, registryDir } from "../app/local-names.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import { saveModel } from "../model/config.ts";
import { scriptedEngine, type Step } from "../model/fake.ts";

let dir: string;
let regDir: string;
const servers: AppServer[] = [];
const proxies: http.Server[] = [];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-local-names-"));
  regDir = path.join(dir, "local-names");
});

afterEach(async () => {
  for (const s of servers.splice(0)) await s.close();
  for (const p of proxies.splice(0)) {
    await new Promise<void>((resolve) => {
      p.closeAllConnections();
      p.close(() => resolve());
    });
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  json: () => any;
}

function call(port: number, opts: { method?: string; path?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, agent: false, method: opts.method ?? "GET", path: opts.path ?? "/", headers: { host: `127.0.0.1:${port}`, ...opts.headers } },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body, json: () => JSON.parse(body) }));
      },
    );
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

/** A minimal front door that implements the contract: reads `<name>.json` and streams requests/responses with Host unchanged. */
async function startFakeFrontDoor(localNamesDir: string): Promise<{ port: number }> {
  fs.mkdirSync(localNamesDir, { recursive: true, mode: 0o700 });
  const proxy = http.createServer((req, res) => {
    const name = nameFromHost(req.headers.host ?? "");
    if (!name) {
      res.writeHead(421);
      res.end("Misdirected Request");
      return;
    }
    const entry = readEntry(name, { dir: localNamesDir });
    if (!entry) {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }
    const target = new URL(entry.url);
    const upstream = http.request(
      {
        hostname: target.hostname,
        port: Number(target.port),
        method: req.method,
        path: req.url,
        headers: {
          ...req.headers,
          "x-forwarded-for": req.socket.remoteAddress ?? "127.0.0.1",
          "x-forwarded-host": req.headers.host ?? "",
          "x-forwarded-proto": "http",
        },
      },
      (upRes) => {
        res.writeHead(upRes.statusCode ?? 502, upRes.headers);
        upRes.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end("Bad Gateway");
    });
    req.pipe(upstream);
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", () => resolve()));
  proxies.push(proxy);
  const port = (proxy.address() as AddressInfo).port;
  fs.writeFileSync(
    path.join(localNamesDir, FRONT_DOOR_FILE),
    JSON.stringify({ pid: process.pid, port, ipv6: false, started_at: new Date().toISOString() }),
    { mode: 0o600 },
  );
  return { port };
}

function demoHome(name = "demo"): string {
  const home = path.join(dir, name);
  makeDemo({ home, mode: "own" });
  return home;
}

describe("local names", () => {
  it("answers at http://sosia.localhost through the front door, including streamed chat, and still requires the start code", async () => {
    const fd = await startFakeFrontDoor(regDir);
    const home = demoHome();
    saveModel(home, { provider: "ollama", model: "made-up-llm" });
    const session = new Session();
    const steps: Step[] = ["I built the brass jig in 2023."];
    const server = await startServer({
      home,
      session,
      localName: "sosia",
      localNamesDir: regDir,
      chatEngine: () => scriptedEngine(steps),
    });
    servers.push(server);

    expect(server.localName).toBe("sosia");
    expect(server.namedUrl).toBe(`http://sosia.localhost:${fd.port}/`);

    const host = `sosia.localhost:${fd.port}`;
    const origin = `http://${host}`;

    // Window root answers through the front door.
    const root = await call(fd.port, { path: "/", headers: { host } });
    expect(root.status).toBe(200);

    // Health endpoint answers 200 without a key.
    const health = await call(fd.port, { path: "/healthz", headers: { host: "sosia.localhost" } });
    expect(health.status).toBe(200);

    // API still refuses without trading the start code.
    const noKey = await call(fd.port, { path: "/api/status", headers: { host } });
    expect(noKey.status).toBe(401);
    expect(noKey.json().error.code).toBe("session_ended");

    // Trading the start code works through the front door.
    const traded = await call(fd.port, {
      method: "POST",
      path: "/api/start",
      headers: { host, origin, "content-type": "application/json" },
      body: JSON.stringify({ code: session.pageCode }),
    });
    expect(traded.status).toBe(200);
    const key = traded.json().key as string;
    expect(key).toBe(session.key);

    // Authenticated API call works through the front door.
    const status = await call(fd.port, {
      path: "/api/status",
      headers: { host, authorization: `Bearer ${key}` },
    });
    expect(status.status).toBe(200);

    // Streamed chat works through the front door.
    const chat = await call(fd.port, {
      method: "POST",
      path: "/api/chat",
      headers: { host, origin, authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ text: "What did you build?" }),
    });
    expect(chat.status).toBe(200);
    expect(chat.headers["content-type"]).toContain("application/x-ndjson");
    expect(chat.body).toContain('"kind":"text"');
    expect(chat.body).toContain('"kind":"done"');
  });

  it("refuses foreign Host and Origin as today, accepting only Sosia's own name", async () => {
    const home = demoHome();
    const session = new Session();
    const server = await startServer({ home, session, localName: "sosia", localNamesDir: regDir });
    servers.push(server);

    const traded = await call(server.port, {
      method: "POST",
      path: "/api/start",
      headers: { host: "sosia.localhost", origin: "http://sosia.localhost", "content-type": "application/json" },
      body: JSON.stringify({ code: session.pageCode }),
    });
    expect(traded.status).toBe(200);
    const key = traded.json().key as string;

    // Foreign hosts are still refused with 403.
    for (const host of ["evil.example", "other.localhost", "sosia.localhost.evil.example", "sub.sosia.localhost", "front-door.localhost", "www.localhost"]) {
      const res = await call(server.port, { path: "/api/status", headers: { host, authorization: `Bearer ${key}` } });
      expect(res.status, host).toBe(403);
      expect(res.json().error.code).toBe("forbidden");
    }

    // Foreign origins are still refused even with Sosia's own Host and valid key.
    for (const origin of ["http://evil.example", "http://other.localhost", "https://sosia.localhost", "null"]) {
      const res = await call(server.port, {
        path: "/api/status",
        headers: { host: "sosia.localhost", origin, authorization: `Bearer ${key}` },
      });
      expect(res.status, origin).toBe(403);
      expect(res.json().error.code).toBe("forbidden");
    }
  });

  it("writes a private entry with no key, no twin path, and nothing about the owner", async () => {
    const home = demoHome();
    const session = new Session();
    const server = await startServer({ home, session, localName: "sosia", localNamesDir: regDir });
    servers.push(server);

    const file = path.join(regDir, "sosia.json");
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.statSync(regDir).mode & 0o777).toBe(0o700);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);

    const raw = fs.readFileSync(file, "utf8");
    expect(raw).not.toContain(session.key);
    expect(raw).not.toContain(session.pageCode);
    expect(raw).not.toContain(session.typedCode);
    expect(raw).not.toContain(home);

    const entry = JSON.parse(raw);
    expect(entry.schema).toBe(1);
    expect(entry.name).toBe("sosia");
    expect(entry.url).toBe(`http://127.0.0.1:${server.port}`);
    expect(entry.pid).toBe(process.pid);
    expect(entry.health).toBe("/healthz");
    expect(entry.connect).toBe("/connect");
    expect(typeof entry.id).toBe("string");
    expect(typeof entry.started_at).toBe("string");
  });

  it("removes its entry on stop, and ignores/replaces a stale entry after a crash", async () => {
    const home = demoHome();
    const session = new Session();
    const server = await startServer({ home, session, localName: "sosia", localNamesDir: regDir });
    const file = path.join(regDir, "sosia.json");
    expect(fs.existsSync(file)).toBe(true);

    await server.close();
    expect(fs.existsSync(file)).toBe(false);

    // Simulate a crashed process leaving a stale entry behind (dead PID).
    fs.mkdirSync(regDir, { recursive: true, mode: 0o700 });
    const stale = {
      schema: 1,
      id: "00000000-0000-4000-8000-000000000000",
      name: "sosia",
      version: "0.7.0",
      url: "http://127.0.0.1:49999",
      pid: 999999999,
      health: "/healthz",
      connect: null,
      started_at: new Date(Date.now() - 60_000).toISOString(),
    };
    fs.writeFileSync(file, JSON.stringify(stale), { mode: 0o600 });
    expect(await isStale(readEntry("sosia", { dir: regDir }))).toBe(true);

    // A new Sosia claims the name and replaces the stale entry.
    const next = await startServer({ home, session: new Session(), localName: "sosia", localNamesDir: regDir });
    servers.push(next);
    expect(next.localName).toBe("sosia");
    const replaced = readEntry("sosia", { dir: regDir });
    expect(replaced?.pid).toBe(process.pid);
    expect(replaced?.url).toBe(`http://127.0.0.1:${next.port}`);
  });

  it("works as today when no front door is running", async () => {
    const home = demoHome();
    const session = new Session();
    const server = await startServer({ home, session, localName: "sosia", localNamesDir: regDir });
    servers.push(server);

    expect(server.namedUrl).toBeNull();
    expect(server.url).toBe(`http://127.0.0.1:${server.port}/`);

    const traded = await call(server.port, {
      method: "POST",
      path: "/api/start",
      headers: { origin: `http://127.0.0.1:${server.port}`, "content-type": "application/json" },
      body: JSON.stringify({ code: session.pageCode }),
    });
    expect(traded.status).toBe(200);
    const status = await call(server.port, {
      path: "/api/status",
      headers: { authorization: `Bearer ${traded.json().key}` },
    });
    expect(status.status).toBe(200);
  });

  it("resolves LOCAL_NAMES_DIR override", () => {
    expect(registryDir({ LOCAL_NAMES_DIR: regDir })).toBe(path.resolve(regDir));
  });
});
