// rt-14: real local HTTP against disposable, invented twins only.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { runAutomaticBackup } from "../automatic-backup.ts";
import { lockHolder, takeLock } from "../lock.ts";
import { makeDemo } from "../demo.ts";

let root: string;
let server: AppServer | null = null;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-auto-app-")); });
afterEach(async () => { await server?.close(); server = null; fs.rmSync(root, { recursive: true, force: true }); });

function call(port: number, method: string, route: string, key?: string, body?: unknown, origin?: string): Promise<{ status: number; json: () => any }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: route, headers: {
      host: `127.0.0.1:${port}`, origin: origin ?? `http://127.0.0.1:${port}`,
      ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }),
    } }, res => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { text += chunk; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, json: () => JSON.parse(text) }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

async function begin(mode?: "own" | "mirror") {
  const home = path.join(root, "home");
  if (mode) makeDemo({ home, mode });
  const session = new Session();
  server = await startServer({ home, session, demoHome: path.join(root, "demo"), backupQuietMs: 0 });
  const port = server.port;
  const traded = await call(port, "POST", "/api/start", undefined, { code: session.pageCode });
  const key = traded.json().key as string;
  if (mode === "own") {
    await expect.poll(async () => (await call(port, "GET", "/api/backup/automatic", key)).json().lastSuccess, { timeout: 5_000 }).not.toBeNull();
  }
  return { home, port, key, send: (method: string, body?: unknown) => call(port, method, "/api/backup/automatic", key, body) };
}

it("checks an own twin backup at startup and exposes its successful state", async () => {
  const { send } = await begin("own");
  const response = await send("GET");
  expect(response.status).toBe(200);
  const state = response.json();
  expect(state).toMatchObject({ destination: expect.any(String), lastSuccess: expect.any(String), lastFile: expect.any(String), error: null });
  expect(fs.existsSync(state.lastFile)).toBe(true);
});

it("does not start while the owner is busy, and a tap waits for a running backup instead of failing", async () => {
  const home = path.join(root, "home");
  makeDemo({ home, mode: "own" });
  const session = new Session();
  server = await startServer({ home, session, demoHome: path.join(root, "demo") });
  const { port } = server;
  const key = (await call(port, "POST", "/api/start", undefined, { code: session.pageCode })).json().key as string;
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect((await call(port, "GET", "/api/backup/automatic", key)).json().lastSuccess).toBeNull();
  expect(fs.existsSync(path.join(home, "backups"))).toBe(false);
  // The first part of a backup runs under the folder's lock from its first moment.
  const backup = runAutomaticBackup({ home });
  expect(lockHolder(home)?.what).toBe("backup");
  const answers = await Promise.all([1, 2, 3].map((id) => call(port, "POST", "/api/facts/yes", key, { id })));
  expect(answers.map((a) => a.json().error?.code ?? "done")).not.toContain("busy");
  expect(answers.map((a) => a.status)).toContain(200);
  await backup;
});

it("leaves mirror backups unneeded at startup", async () => {
  const { send } = await begin("mirror");
  const response = await send("GET");
  expect(response.status).toBe(200);
  expect(response.json()).toMatchObject({ lastSuccess: null, lastFile: null, error: null });
});

it("saves an existing external folder, rejects a missing folder, and requires local authentication", async () => {
  const { port, send, key } = await begin("own");
  const destination = path.join(root, "other-disk");
  fs.mkdirSync(destination);
  const saved = await send("PUT", { destination });
  expect(saved.status).toBe(200);
  expect((await send("GET")).json().destination).toBe(destination);
  expect((await send("PUT", { destination: path.join(root, "missing") })).status).toBe(400);
  expect((await send("GET")).json().destination).toBe(destination);
  expect((await call(port, "GET", "/api/backup/automatic")).status).toBe(401);
  expect((await call(port, "PUT", "/api/backup/automatic", undefined, { destination })).status).toBe(401);
  expect((await call(port, "PUT", "/api/backup/automatic", key, { destination }, "https://untrusted.example")).status).toBe(403);
});


it.each(["record", "backup", "forget", "public"] as const)("returns busy without changing saved state when %s holds the folder", async (operation) => {
  const { home, send } = await begin("own");
  const destination = path.join(root, "other-disk");
  fs.mkdirSync(destination);
  const before = fs.readFileSync(path.join(home, "automatic-backup.json"));
  const release = takeLock(home, operation);
  try {
    const result = await send("PUT", { destination });
    expect(result.status).toBe(409);
    expect(result.json().error.code).toBe("busy");
    expect(fs.readFileSync(path.join(home, "automatic-backup.json"))).toEqual(before);
  } finally { release(); }
});

it("refuses a folder change in the demo and leaves it deletable", async () => {
  const { home, port, key, send } = await begin();
  const destination = path.join(root, "other-disk");
  fs.mkdirSync(destination);
  expect((await call(port, "POST", "/api/demo", key)).status).toBe(200);
  expect((await send("PUT", { destination })).status).toBe(409);
  expect(fs.existsSync(path.join(home, "automatic-backup.json"))).toBe(false);
  expect(fs.existsSync(path.join(root, "demo", "automatic-backup.json"))).toBe(false);
  expect(fs.readdirSync(destination)).toEqual([]);
  const removed = await call(port, "DELETE", "/api/demo", key);
  expect(removed.json()).toEqual({ demo: false, deleted: true });
  expect(fs.existsSync(path.join(root, "demo"))).toBe(false);
});
