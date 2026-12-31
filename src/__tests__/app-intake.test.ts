// The folder routes (story so-09): the owner's lists of folders read and
// folders never read, and "Read now". Made-up twins, folders and people only.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { finishIntakeRead } from "../intake.ts";
import { DEMO_OWNER, makeDemo } from "../demo.ts";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-intake-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Answer {
  status: number;
  json: () => any;
}

function call(port: number, opts: { method?: string; path: string; headers?: Record<string, string>; body?: string }): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path, headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, json: () => JSON.parse(body) }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

async function start(mode: "own" | "mirror" = "own"): Promise<{ port: number; key: string; home: string }> {
  const home = path.join(dir, `twin-${mode}`);
  makeDemo({ home, mode });
  const session = new Session();
  server = await startServer({ home, session });
  const traded = await call(server.port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${server.port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
  return { port: server.port, key: traded.json().key, home };
}

const send = (port: number, key: string, method: string, route: string, body?: unknown) =>
  call(port, { method, path: route, headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

const RECORDING = ["## Transcript", "", `- [00:01] **${DEMO_OWNER}:** We moved the harbour inventory onto the new boards.`, "- [00:09] **Pell Arrowood:** Good, the counts line up now.", ""].join("\n");

describe("/api/intake", () => {
  it("keeps the owner's lists and reads a named folder, never a refused one", async () => {
    const { port, key, home } = await start();
    const named = path.join(dir, "Recordings");
    const refused = path.join(named, "Clinic Letters");
    fs.mkdirSync(refused, { recursive: true });
    fs.writeFileSync(path.join(named, "standup.md"), RECORDING);
    fs.writeFileSync(path.join(refused, "letter.md"), "zqxjv private letter");

    expect((await send(port, key, "GET", "/api/intake")).json()).toEqual({ folders: [], refuse: [] });
    const saved = await send(port, key, "PUT", "/api/intake", { folders: [{ path: named, as: "any" }], refuse: [refused] });
    expect(saved.status).toBe(200);
    expect(saved.json()).toEqual({ folders: [{ path: named, as: "any" }], refuse: [refused] });
    expect((await send(port, key, "GET", "/api/intake")).json().folders).toHaveLength(1);
    expect(fs.existsSync(path.join(home, "intake.json"))).toBe(true);

    const started = await send(port, key, "POST", "/api/intake/sync");
    expect(started.status).toBe(202);
    await finishIntakeRead(home);
    const report = (await send(port, key, "GET", "/api/intake/status")).json().report;
    expect(report.added).toHaveLength(1);
    expect(report.added[0]).toMatchObject({ name: "standup.md", as: "recording" });
    expect(report.refused).toBe(1);
    await send(port, key, "POST", "/api/intake/sync");
    await finishIntakeRead(home);
    const again = (await send(port, key, "GET", "/api/intake/status")).json().report;
    expect(again.added).toHaveLength(0);
    expect(again.unchanged).toBe(1);
  });

  it("refuses a part of a path and a list that is not one", async () => {
    const { port, key } = await start();
    const relative = await send(port, key, "PUT", "/api/intake", { folders: [{ path: "Recordings", as: "any" }], refuse: [] });
    expect(relative.status).toBe(400);
    expect(relative.json().error.message).toMatch(/whole path/);
    expect((await send(port, key, "PUT", "/api/intake", { folders: [{ path: "/x", as: "photos" }], refuse: [] })).status).toBe(400);
    expect((await send(port, key, "PUT", "/api/intake", { folders: [] })).status).toBe(400);
  });

  it("reads nothing into a mirror", async () => {
    const { port, key } = await start("mirror");
    const answer = await send(port, key, "POST", "/api/intake/sync");
    expect(answer.status).toBe(409);
    expect(answer.json().error.code).toBe("mirror");
  });
});
