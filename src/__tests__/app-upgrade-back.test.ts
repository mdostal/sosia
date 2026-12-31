// The way back, as the window asks for it (rt-44): what would be lost, going
// back, and after it a twin that every route leaves alone. Made-up twins only.
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import type { TailscaleRunner } from "../app/tailscale.ts";
import { makeBackup } from "../backup.ts";
import { addSide, listSides, openChoices, publicAbout, setSourceSide } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { TWIN_FORMAT, twinDbPath } from "../home.ts";
import { takeLock } from "../lock.ts";
import { addText } from "../record.ts";
import { upgradeBack } from "../upgrade-back.ts";
import { twinFormat, upgradeTwin } from "../upgrade.ts";

const HOST = "example-box.example.test";
const SNAPSHOT = "twin.db.before-format-7-2026-07-01T10-00-00Z";
const NOTHING = { yeses: 0, noes: 0, added: 0, recordings: 0, heldRecordings: 0, ties: 0, automatic: 0, holds: 0 };

let dir: string;
let home: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-way-back-"));
  home = path.join(dir, "twin");
});
afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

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

const run = (sql: string, name = "twin.db") => {
  const db = new DatabaseSync(path.join(home, name));
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
};
/** A made-up twin that an update brought from format 7 to today's. */
function upgraded(mode: "own" | "mirror" = "own"): void {
  makeDemo({ home, mode });
  run("DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version = 7;");
  upgradeTwin(home, { now: new Date("2026-07-01T10:00:00Z") });
}
const bytes = () => fs.readFileSync(twinDbPath(home)).toString("base64");
const folder = () => Object.fromEntries(fs.readdirSync(home, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [path.relative(home, path.join(e.parentPath, e.name)), fs.readFileSync(path.join(e.parentPath, e.name)).toString("base64")]));

let lastSessionKey = "";
type Asker = (method: string, route: string, body?: unknown, key?: string) => Promise<{ status: number; json: any }>;
async function started(): Promise<{ here: Asker; there: Asker }> {
  const session = new Session();
  lastSessionKey = session.key;
  server = await startServer({ home, demoHome: path.join(dir, "demo"), session, tailscale: fakeTailscale() });
  const port = server.port;
  const asker = (host: string, scheme: string): Asker => (method, route, body, key = session.key) =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const headers: Record<string, string> = { host, origin: `${scheme}://${host}`, ...(key ? { authorization: `Bearer ${key}` } : {}), ...(payload === undefined ? {} : { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) }) };
      const req = http.request({ host: "127.0.0.1", port, method, path: route, headers, agent: false }, (res) => {
        let said = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (said += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(said) }));
      });
      req.on("error", reject);
      req.end(payload);
    });
  return { here: asker(`127.0.0.1:${port}`, "http"), there: asker(HOST, "https") };
}

describe("what going back would lose", () => {
  it("is told with the version to install, and nothing on disk changes", async () => {
    upgraded();
    const added = addText(home, { name: "Raku notes", text: "I fire raku in the pit." });
    run(`INSERT OR REPLACE INTO paper_holds (document_id, state, "by", looked_at) VALUES (${added.id}, 'held', 'owner', '2026-07-02');`);
    const { here } = await started();
    const before = folder();
    const { status, json } = await here("GET", "/api/upgrade/back");
    expect(status).toBe(200);
    expect(json).toMatchObject({ goneBack: null, report: { to: 7, snapshot: SNAPSHOT, installVersion: "0.8.0", lost: { ...NOTHING, added: 1, holds: 1 } }, version: expect.stringMatching(/^\d+\.\d+\.\d+/) });
    expect(folder()).toEqual(before);
  });

  it("is nothing without a file from before, and says when that file is still a copy", async () => {
    makeDemo({ home, mode: "own" });
    const { here } = await started();
    expect((await here("GET", "/api/upgrade/back")).json).toMatchObject({ goneBack: null, report: null });
    fs.copyFileSync(twinDbPath(home), path.join(home, SNAPSHOT));
    run("PRAGMA user_version = 7; UPDATE twin_meta SET value = 'mirror' WHERE key = 'mode';", SNAPSHOT);
    expect((await here("GET", "/api/upgrade/back")).json).toMatchObject({ goneBack: null, report: null, olderIsCopy: true });
    expect((await here("POST", "/api/upgrade/back", { yes: true })).status).toBe(409);
  });

  it("is an error, never a zero, when it cannot be counted", async () => {
    upgraded();
    fs.writeFileSync(path.join(home, SNAPSHOT), "made up");
    const { here } = await started();
    const { status, json } = await here("GET", "/api/upgrade/back");
    expect(status).toBeGreaterThanOrEqual(400);
    expect(json.report).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain(dir);
  });

  it("is refused for a copy of GigRadar", async () => {
    upgraded("mirror");
    const { here } = await started();
    const before = bytes();
    for (const [method, body] of [["GET", undefined], ["POST", { yes: true }]] as const) expect(await here(method, "/api/upgrade/back", body)).toMatchObject({ status: 409, json: { error: { code: "mirror" } } });
    expect(bytes()).toBe(before);
  });
});

/** Every route that reads or changes the twin: each has to leave a twin that went back alone. */
const TWIN_ROUTES: Array<[string, string, unknown?]> = [
  ...["status", "added", "facts", "evidence", "prove?skill=Steel", "waiting", "recordings", "recordings/1", "documents/1", "search?q=steel", "open?link=sosia:fact/1", "themes", "connections", "career-cards", "review", "questions", "sides", "seen", "seen/pieces", "public", "hardly-shown", "forget?link=sosia:document/1"].map((route): [string, string] => ["GET", `/api/${route}`]),
  ["POST", "/api/facts/yes", { id: 1 }],
  ["POST", "/api/facts/no", { id: 1 }],
  ["POST", "/api/facts/life", { id: 1, life: "work" }],
  ["POST", "/api/suggestions/accept", { id: 1 }],
  ["POST", "/api/suggestions/refuse", { id: 1 }],
  ["POST", "/api/documents/text", { name: "x", text: "Something new." }],
  ["POST", "/api/forget", { link: "sosia:document/1" }],
  ["POST", "/api/review", { answer: "yes" }],
  ["POST", "/api/drafts/check", { text: "Hello." }],
  ["POST", "/api/intake/sync", {}],
  ["POST", "/api/backup"],
  ["POST", "/api/notes/list", { folder: "/nonexistent" }],
  ["POST", "/api/notes/read", { folder: "/nonexistent", notes: [] }],
];

describe("going back", () => {
  it("wants a plain yes", async () => {
    upgraded();
    const { here } = await started();
    const before = bytes();
    for (const body of [{}, { yes: false }, { yes: "yes" }, { yes: true, more: 1 }]) {
      expect((await here("POST", "/api/upgrade/back", body)).status).toBe(400);
      expect((await here("POST", "/api/upgrade/again", body)).status).toBe(400);
    }
    expect((await here("PUT", "/api/upgrade/back", { yes: true })).status).toBe(404);
    expect((await here("GET", "/api/upgrade/again")).status).toBe(404);
    // No key (401) and body too long (413).
    for (const [method, route, body] of [["GET", "/api/upgrade/back"], ["POST", "/api/upgrade/back", { yes: true }], ["POST", "/api/upgrade/again", { yes: true }]] as const) {
      expect(await here(method, route, body, "")).toMatchObject({ status: 401, json: { error: { code: "session_ended" } } });
    }
    const tooLong = { yes: true, pad: "x".repeat(2000) };
    expect((await here("POST", "/api/upgrade/back", tooLong)).status).toBe(413);
    expect((await here("POST", "/api/upgrade/again", tooLong)).status).toBe(413);
    expect(bytes()).toBe(before);
  });

  it("then every twin route says gone_back, also after a restart, and twin.db stays byte for byte", async () => {
    upgraded();
    addText(home, { name: "Raku notes", text: "I fire raku in the pit." });
    const first = await started();
    expect(await first.here("POST", "/api/upgrade/back", { yes: true })).toMatchObject({ status: 200, json: { to: 7, installVersion: "0.8.0", lost: { added: 1 } } });
    expect(twinFormat(home)).toBe(7);
    const back = bytes();
    await server!.close();
    const { here } = await started();
    for (const [method, route, body] of TWIN_ROUTES) {
      expect(await here(method, route, body), `${method} ${route}`).toMatchObject({ status: 409, json: { error: { code: "gone_back", message: expect.stringMatching(/as it was before the update/) } } });
    }
    expect(bytes()).toBe(back);
    // What the page needs is still told.
    expect((await here("GET", "/api/upgrade/back")).json).toMatchObject({ goneBack: { format: 7, installVersion: "0.8.0" }, report: null });
    expect((await here("GET", "/api/theme")).status).toBe(200);
    expect(bytes()).toBe(back);
  });

  it("refuses backup, restore, status under backup lock, and public/sides mutations without changing twin.db or choices.db", async () => {
    upgraded();
    const backupFile = path.join(dir, "before.sosia");
    await makeBackup({ home, to: backupFile });
    const choices = openChoices(home);
    const side = addSide(choices, { name: "Craft", tone: "" });
    setSourceSide(choices, "documents", side.id);
    choices.close();
    upgradeBack(home, { yes: true });
    const back = bytes();
    const { here } = await started();

    // GET /api/status must not mask gone_back behind a backup lock.
    const release = takeLock(home, "backup");
    try {
      expect(await here("GET", "/api/status")).toMatchObject({ status: 409, json: { error: { code: "gone_back" } } });
    } finally {
      release();
    }

    // POST /api/backup and POST /api/restore refuse with 409 gone_back.
    expect(await here("POST", "/api/backup")).toMatchObject({ status: 409, json: { error: { code: "gone_back" } } });
    const restoreRes = await fetch(`http://127.0.0.1:${server!.port}/api/restore?replace=1`, {
      method: "POST",
      headers: {
        origin: `http://127.0.0.1:${server!.port}`,
        authorization: `Bearer ${(await here("GET", "/api/theme")) && ""}`,
      },
    });
    expect(restoreRes.status).toBe(401);
    const restoreWithKey = await new Promise<{ status: number; json: any }>((resolve, reject) => {
      const data = fs.readFileSync(backupFile);
      const req = http.request(
        {
          host: "127.0.0.1",
          port: server!.port,
          method: "POST",
          path: "/api/restore?replace=1",
          headers: {
            host: `127.0.0.1:${server!.port}`,
            origin: `http://127.0.0.1:${server!.port}`,
            authorization: `Bearer ${lastSessionKey}`,
            "content-type": "application/octet-stream",
            "content-length": String(data.length),
          },
          agent: false,
        },
        (res) => {
          let said = "";
          res.setEncoding("utf8");
          res.on("data", (chunk) => (said += chunk));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(said) }));
        },
      );
      req.on("error", reject);
      req.end(data);
    });
    expect(restoreWithKey).toMatchObject({ status: 409, json: { error: { code: "gone_back" } } });

    // PUT /api/public/about, DELETE /api/sides/:id, PUT /api/sides/sources, POST /api/sides must not mutate choices.db.
    expect(await here("PUT", "/api/public/about", { name: "Changed While Gone Back" })).toMatchObject({ status: 409, json: { error: { code: "gone_back" } } });
    expect(await here("DELETE", `/api/sides/${side.id}`)).toMatchObject({ status: 409, json: { error: { code: "gone_back" } } });
    expect(await here("PUT", "/api/sides/sources", { source: "documents", side: null })).toMatchObject({ status: 409, json: { error: { code: "gone_back" } } });
    expect(await here("POST", "/api/sides", { name: "Other", tone: "" })).toMatchObject({ status: 409, json: { error: { code: "gone_back" } } });

    const afterChoices = openChoices(home, { readOnly: true });
    try {
      expect(publicAbout(afterChoices).name).toBe("");
      expect(listSides(afterChoices).map((s) => s.id)).toEqual([side.id]);
    } finally {
      afterChoices.close();
    }
    expect(bytes()).toBe(back);
  });

  it("then Update again brings the update back, once", async () => {
    upgraded();
    upgradeBack(home, { yes: true });
    const { here } = await started();
    expect(await here("POST", "/api/upgrade/again", { yes: true })).toMatchObject({ status: 200, json: { from: 7, to: TWIN_FORMAT } });
    expect((await here("GET", "/api/status")).status).toBe(200);
    expect(await here("POST", "/api/upgrade/again", { yes: true })).toMatchObject({ status: 409, json: { error: { code: "decided" } } });
  });

  it("that has no room, or finds the twin in use, says why and changes nothing", async () => {
    upgraded();
    const { here } = await started();
    const before = folder();
    const copy = vi.spyOn(fs, "copyFileSync").mockImplementation((from) => { throw Object.assign(new Error(`ENOSPC: ${String(from)}`), { code: "ENOSPC" }); });
    expect(await here("POST", "/api/upgrade/back", { yes: true })).toEqual({ status: 409, json: { error: { code: "no_room", message: "There is not enough free space for a second copy of your twin." } } });
    copy.mockImplementation(() => { throw new Error(`made up, ${home}`); });
    const odd = await here("POST", "/api/upgrade/back", { yes: true });
    expect(odd).toMatchObject({ status: 500, json: { error: { code: "internal" } } });
    expect(JSON.stringify(odd.json)).not.toContain(dir);
    copy.mockRestore();
    const other = new DatabaseSync(twinDbPath(home));
    other.exec("BEGIN");
    other.prepare("SELECT count(*) FROM career_nodes").get();
    expect(await here("POST", "/api/upgrade/back", { yes: true })).toEqual({ status: 409, json: { error: { code: "in_use", message: "Something else has the twin open; close it and try again." } } });
    other.close();
    const release = takeLock(home, "import");
    expect(await here("POST", "/api/upgrade/back", { yes: true })).toMatchObject({ status: 409, json: { error: { code: "busy" } } });
    release();
    expect(folder()).toEqual(before);
  });

  it("an update that fails again leaves the twin and the mark", async () => {
    upgraded();
    upgradeBack(home, { yes: true });
    const { here } = await started();
    const before = folder();
    const statfs = vi.spyOn(fs, "statfsSync").mockReturnValue({ ...fs.statfsSync(home), bsize: 512, bavail: 1 } as fs.StatsFs);
    expect(await here("POST", "/api/upgrade/again", { yes: true })).toMatchObject({ status: 409, json: { error: { code: "no_room" } } });
    statfs.mockRestore();
    expect(folder()).toEqual(before);
    expect(await here("GET", "/api/status")).toMatchObject({ status: 409, json: { error: { code: "gone_back" } } });
  });
});

describe("another device", () => {
  it("is refused all of it, and hears gone_back like this computer", async () => {
    upgraded();
    const { here, there } = await started();
    expect((await here("POST", "/api/devices/enable")).status).toBe(200);
    const { code } = (await here("POST", "/api/devices/code")).json;
    const { key } = (await there("POST", "/api/devices/pair", { code, name: "Phone" }, "none")).json;
    const before = bytes();
    for (const [method, route] of [["GET", "back"], ["POST", "back"], ["POST", "again"]]) expect(await there(method!, `/api/upgrade/${route}`, method === "POST" ? { yes: true } : undefined, key)).toMatchObject({ status: 403, json: { error: { code: "forbidden" } } });
    expect(bytes()).toBe(before);
    expect((await here("POST", "/api/upgrade/back", { yes: true })).status).toBe(200);
    expect(await there("GET", "/api/status", undefined, key)).toMatchObject({ status: 409, json: { error: { code: "gone_back" } } });
    expect(await there("POST", "/api/upgrade/again", { yes: true }, key)).toMatchObject({ status: 403 });
    // Removed device gets 401 on all upgrade routes.
    const devices = (await here("GET", "/api/devices")).json.devices as Array<{ id: string }>;
    expect((await here("DELETE", `/api/devices/${devices[0]!.id}`)).status).toBe(200);
    for (const [method, route] of [["GET", "back"], ["POST", "back"], ["POST", "again"]]) {
      expect(await there(method!, `/api/upgrade/${route}`, method === "POST" ? { yes: true } : undefined, key)).toMatchObject({ status: 401, json: { error: { code: "session_ended" } } });
    }
    expect(twinFormat(home)).toBe(7);
  });

  it("pauses automatic update polling while the twin is gone back", async () => {
    upgraded();
    upgradeBack(home, { yes: true });
    const get = vi.fn(async () => new Response("{}", { status: 200 }));
    const { publicKey } = generateKeyPairSync("ed25519");
    const session = new Session();
    server = await startServer({ home, demoHome: path.join(dir, "demo"), session, updates: { current: path.join(dir, "Sosia.AppImage"), key: publicKey, get, address: "https://example.test/releases" } });
    const origin = `http://127.0.0.1:${server.port}`;
    const res = await fetch(`${origin}/api/update`, { headers: { origin, authorization: `Bearer ${session.key}` } });
    expect(res.status).toBe(200);
    expect(get).not.toHaveBeenCalled();
  });
});
