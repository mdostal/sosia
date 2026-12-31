// Backing up, moving and the one lock in the window's server (ap-10). Every
// twin here is the made-up demo; every key is made up.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { makeDemo } from "../demo.ts";
import { RESTORE_NOT_FINISHED } from "../backup.ts";
import { takeLock } from "../lock.ts";
import { saveModel } from "../model/config.ts";

const KEY = "made-up-key-for-the-window-0123456789NOBODY";

let dir: string;
const servers: AppServer[] = [];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-backup-app-"));
});
afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  json: () => any;
}

function call(port: number, opts: { method?: string; path?: string; headers?: Record<string, string>; body?: Buffer | string }): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path ?? "/", headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        const body = Buffer.concat(chunks);
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body, json: () => JSON.parse(body.toString("utf8")) });
      });
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

async function begin(home: string) {
  const session = new Session();
  const server = await startServer({ home, session });
  servers.push(server);
  const port = server.port;
  const origin = `http://127.0.0.1:${port}`;
  const traded = await call(port, { method: "POST", path: "/api/start", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
  const key = traded.json().key as string;
  const send = (method: string, where: string, body?: Buffer, type = "application/octet-stream") =>
    call(port, { method, path: where, headers: { origin, authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": type }) }, ...(body === undefined ? {} : { body }) });
  // Startup is ready before the scheduled copy completes. These tests exercise
  // separate backup and lock operations once that initial copy has finished.
  if (fs.existsSync(path.join(home, "twin.db"))) {
    await expect.poll(async () => (await send("GET", "/api/backup/automatic")).json().lastSuccess, { timeout: 5_000 }).not.toBeNull();
  }
  return { send };
}

function demoHome(name: string): string {
  const home = path.join(dir, name);
  makeDemo({ home, mode: "own" });
  saveModel(home, { provider: "anthropic", model: "claude-made-up", key: KEY });
  fs.writeFileSync(path.join(home, "someday.txt"), "A file no story has heard of.\n");
  return home;
}

describe("backing up and moving in the window", () => {
  it("backs up to a download without the key, and restores it into an empty folder on another computer", async () => {
    const home = demoHome("here");
    const { send } = await begin(home);
    const made = await send("POST", "/api/backup");
    expect(made.status).toBe(200);
    expect(made.headers["content-type"]).toBe("application/octet-stream");
    expect(made.headers["content-disposition"]).toMatch(/^attachment; filename="sosia-[\w-]+\.sosia"$/);
    expect(made.body.includes(Buffer.from(KEY))).toBe(false);
    // The last good backup stays in the folder too.
    expect(fs.readdirSync(path.join(home, "backups")).filter((f) => f.endsWith(".sosia"))).toHaveLength(1);

    const there = path.join(dir, "there");
    fs.mkdirSync(there);
    const other = await begin(there);
    expect((await other.send("GET", "/api/status")).json()).toMatchObject({ twin: null, busy: null });
    const restored = await other.send("POST", "/api/restore", made.body);
    expect(restored.status).toBe(200);
    expect(restored.json()).toMatchObject({ aside: null, keyNeeded: true });
    expect(restored.body.toString("utf8")).not.toContain(dir);
    expect(fs.readFileSync(path.join(there, "someday.txt"), "utf8")).toBe("A file no story has heard of.\n");
    const a = (await send("GET", "/api/status")).json().twin;
    const b = (await other.send("GET", "/api/status")).json().twin;
    expect(b).toEqual(a);
    // Nothing was left behind in the folder's own backups.
    expect(fs.readdirSync(path.join(there, "backups")).filter((f) => !f.endsWith(".sosia"))).toEqual([]);
  });

  it("asks before it replaces a twin, and keeps the one there aside when told to", async () => {
    const home = demoHome("here");
    const { send } = await begin(home);
    const made = await send("POST", "/api/backup");
    const refused = await send("POST", "/api/restore", made.body);
    expect(refused.status).toBe(409);
    expect(refused.json().error).toMatchObject({ code: "bad_request" });
    expect(refused.json().error.message).toMatch(/already holds a twin/);
    const replaced = await send("POST", "/api/restore?replace=1", made.body);
    expect(replaced.status).toBe(200);
    expect(replaced.json().aside).toMatch(/before-restore/);
    expect(replaced.json().keyNeeded).toBe(false);
  });

  it("refuses a file that is not a backup, and changes nothing", async () => {
    const home = demoHome("here");
    const before = fs.readFileSync(path.join(home, "twin.db"));
    const { send } = await begin(home);
    const backupsBefore = fs.readdirSync(path.join(home, "backups"));
    const answer = await send("POST", "/api/restore?replace=1", Buffer.from("not a backup at all"));
    expect(answer.status).toBe(400);
    expect(answer.json().error.message).toMatch(/not a Sosia backup/);
    expect(fs.readFileSync(path.join(home, "twin.db")).equals(before)).toBe(true);
    expect(fs.readdirSync(path.join(home, "backups"))).toEqual(backupsBefore);
  });

  it("wants the backup as bytes", async () => {
    const { send } = await begin(demoHome("here"));
    expect((await send("POST", "/api/restore", Buffer.from("{}"), "application/json")).status).toBe(415);
  });
});

describe("the one lock in the window", () => {
  it("says an import runs, and still reads the twin meanwhile", async () => {
    const home = demoHome("here");
    const { send } = await begin(home);
    expect((await send("GET", "/api/status")).json().busy).toBeNull();
    const release = takeLock(home, "import", new Date("2026-12-29T10:00:00Z"));
    try {
      const status = (await send("GET", "/api/status")).json();
      expect(status.busy).toEqual({ what: "import", since: "2026-12-29T10:00:00.000Z" });
      expect(status.twin).not.toBeNull();
      expect((await send("GET", "/api/find?q=TypeScript")).status).toBe(200);
      const restore = await send("POST", "/api/restore?replace=1", Buffer.from("x"));
      expect(restore.status).toBe(409);
      expect(restore.json().error).toEqual({ code: "busy", message: expect.stringMatching(/An import runs/) });
      expect((await send("POST", "/api/backup")).json().error.code).toBe("busy");
    } finally {
      release();
    }
    expect((await send("GET", "/api/status")).json().busy).toBeNull();
  });

  it("answers busy to everything but the status while a restore runs", async () => {
    const home = demoHome("here");
    const { send } = await begin(home);
    const release = takeLock(home, "restore");
    try {
      expect((await send("GET", "/api/status")).json().busy).toMatchObject({ what: "restore" });
      const find = await send("GET", "/api/find?q=TypeScript");
      expect(find.status).toBe(409);
      expect(find.json().error.code).toBe("busy");
      expect((await send("GET", "/api/sides")).json().error.code).toBe("busy");
    } finally {
      release();
    }
    expect((await send("GET", "/api/find?q=TypeScript")).status).toBe(200);
  });
});

describe("a restore stopped half way, in the window", () => {
  it("is told by /api/status with the old twin's folder, whether the twin here opens or not; nothing is deleted", async () => {
    const home = demoHome("here");
    const { send } = await begin(home);
    expect((await send("GET", "/api/status")).json().restoreStopped).toBeUndefined();
    const aside = path.join(dir, "here.before-restore-2026-01-02T03-04-05Z");
    fs.mkdirSync(aside);
    fs.writeFileSync(path.join(aside, RESTORE_NOT_FINISHED), "made-up note\n");
    const opens = (await send("GET", "/api/status")).json();
    expect(opens.restoreStopped).toEqual(["here.before-restore-2026-01-02T03-04-05Z"]);
    expect(opens.twin).toBeTruthy();
    // Killed after the old twin went aside and before the backup came in: no twin here.
    fs.renameSync(path.join(home, "twin.db"), path.join(aside, "twin.db"));
    const gone = (await send("GET", "/api/status")).json();
    expect(gone).toEqual({ twin: null, busy: null, opening: "new", restoreStopped: ["here.before-restore-2026-01-02T03-04-05Z"] });
    expect(fs.existsSync(path.join(aside, "twin.db"))).toBe(true);
    expect(fs.existsSync(path.join(aside, RESTORE_NOT_FINISHED))).toBe(true);
  });
});
