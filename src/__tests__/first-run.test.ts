// First run without GigRadar (story ap-02): a name in, one empty twin that
// owns its records out; the made-up twin to look at first, in its own folder.
// Every home is a new temp folder; all names here are made up.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { isLeftOut } from "../backup.ts";
import { DEMO_OWNER } from "../demo.ts";
import { clearHalfMade, dropDemo, holdsDemo, makeOwnTwin, ownerName, readyDemo } from "../first-run.ts";
import { createTwin, getMeta, OPENING_SEEN, openTwin, THEME_FILE, twinDbPath } from "../home.ts";
import { takeLock } from "../lock.ts";
import { themeOf } from "../theme.ts";

const ownerNames = (db: DatabaseSync): unknown => JSON.parse(getMeta(db, "owner_names") ?? "null");

let dir: string;
let home: string;
let demo: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-first-"));
  home = path.join(dir, "sosia");
  demo = path.join(dir, "sosia-demo");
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

function call(port: number, key: string, method: string, route: string, body?: unknown): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    const req = http.request({ host: "127.0.0.1", port, method, path: route, headers }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, json: () => JSON.parse(text) }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

async function start(): Promise<(method: string, route: string, body?: unknown) => Promise<Answer>> {
  const session = new Session();
  server = await startServer({ home, session, demoHome: demo });
  const port = server.port;
  const traded = await new Promise<Answer>((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method: "POST", path: "/api/start", headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, "content-type": "application/json" } },
      (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: () => JSON.parse(text) }));
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify({ code: session.pageCode }));
  });
  const key = traded.json().key as string;
  return (method, route, body) => call(port, key, method, route, body);
}

describe("the owner's name", () => {
  it("is tidied, and refused when it is not a name", () => {
    expect(ownerName("  Ada   Penrose ")).toBe("Ada Penrose");
    expect(ownerName("Zoë Halloran")).toBe("Zoë Halloran");
    for (const bad of ["", "   ", "1234", "a".repeat(121), "Ada\u0007", 7, null, undefined]) expect(ownerName(bad), String(bad)).toBeNull();
  });
});

describe("making the owner's twin", () => {
  it("gives one empty twin in mode own with the owner's name in it, and nothing else", () => {
    makeOwnTwin(home, "Ada Penrose");
    const db = openTwin(home);
    try {
      expect(getMeta(db, "mode")).toBe("own");
      expect(ownerNames(db)).toEqual(["Ada Penrose"]);
      expect(getMeta(db, "imported_at")).toBeNull();
      expect(getMeta(db, "demo")).toBeNull();
      expect((db.prepare("SELECT count(*) AS n FROM career_nodes").get() as { n: number }).n).toBe(0);
    } finally {
      db.close();
    }
    expect(fs.readdirSync(home).filter((name) => name.startsWith("twin.db"))).toEqual(["twin.db"]);
  });

  it("never makes a second twin", () => {
    makeOwnTwin(home, "Ada Penrose");
    expect(() => makeOwnTwin(home, "Someone Else")).toThrow(/one twin/);
    const db = openTwin(home);
    expect(ownerNames(db)).toEqual(["Ada Penrose"]);
    db.close();
  });

  it("clears what a twin stopped half way left, and never one being made", () => {
    fs.mkdirSync(home, { recursive: true });
    // A process that is gone: a child that ran and ended.
    const gone = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
    const stale = [`twin.db.making-${gone}-abcd1234`, `twin.db.making-${gone}-abcd1234-journal`];
    for (const name of stale) fs.writeFileSync(path.join(home, name), "half");
    const mine = `twin.db.making-${process.pid}-0000ffff`;
    fs.writeFileSync(path.join(home, mine), "being made");
    expect(clearHalfMade(home).sort()).toEqual(stale.sort());
    expect(fs.readdirSync(home)).toEqual([mine]);
  });

  it("leaves nothing half made when it is stopped half way", async () => {
    // The same transaction as makeOwnTwin, stopped by a kill in the middle of it.
    const script = `
      import { createTwin, setMeta } from ${JSON.stringify(path.resolve("src/home.ts"))};
      createTwin(${JSON.stringify(twinDbPath(home))}, "own", { midway: (db) => { setMeta(db, "owner_names", "[\\"Ada Penrose\\"]"); process.kill(process.pid, "SIGKILL"); } });
    `;
    const ran = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", script], { encoding: "utf8" });
    expect(ran.signal).toBe("SIGKILL");
    expect(fs.existsSync(twinDbPath(home))).toBe(false);
    expect(fs.readdirSync(home).some((name) => name.includes(".making-"))).toBe(true);
    // The next start goes on: the leftovers go, and first run makes the twin whole.
    const ask = await start();
    expect(fs.readdirSync(home).some((name) => name.includes(".making-"))).toBe(false);
    expect((await ask("GET", "/api/status")).json().twin).toBeNull();
    expect((await ask("POST", "/api/twin", { name: "Ada Penrose" })).status).toBe(201);
  });
});

describe("POST /api/twin", () => {
  it("makes the twin from a name, and the status then has it, empty and own", async () => {
    const ask = await start();
    const before = (await ask("GET", "/api/status")).json();
    expect(before.twin).toBeNull();
    const made = await ask("POST", "/api/twin", { name: "Ada Penrose" });
    expect(made.status).toBe(201);
    expect(made.json().twin).toMatchObject({ mode: "own", facts: 0, evidence: 0, ownPassages: 0 });
    expect((await ask("GET", "/api/status")).json().twin).toMatchObject({ mode: "own", facts: 0 });
  });

  it("asks for nothing but the name", async () => {
    const ask = await start();
    expect((await ask("POST", "/api/twin", { name: "Ada Penrose" })).status).toBe(201);
    // No model, no account, no address was needed.
    expect(fs.existsSync(path.join(home, "model.json"))).toBe(false);
  });

  it("refuses a second twin, and the first stays as it was", async () => {
    const ask = await start();
    await ask("POST", "/api/twin", { name: "Ada Penrose" });
    const again = await ask("POST", "/api/twin", { name: "Bo Lindqvist" });
    expect(again.status).toBe(409);
    expect(again.json().error.message).toMatch(/one twin/);
    const db = openTwin(home);
    expect(ownerNames(db)).toEqual(["Ada Penrose"]);
    db.close();
  });

  it("refuses what is not a name, and makes nothing", async () => {
    const ask = await start();
    for (const body of [{}, { name: "" }, { name: "   " }, { name: 3 }]) {
      const answer = await ask("POST", "/api/twin", body);
      expect(answer.status, JSON.stringify(body)).toBe(400);
      expect(answer.json().error.code).toBe("bad_request");
    }
    expect(fs.existsSync(twinDbPath(home))).toBe(false);
  });

  it("waits while something holds the folder", async () => {
    const ask = await start();
    const release = takeLock(home, "import");
    try {
      const answer = await ask("POST", "/api/twin", { name: "Ada Penrose" });
      expect(answer.status).toBe(409);
      expect(answer.json().error.code).toBe("busy");
    } finally {
      release();
    }
    expect(fs.existsSync(twinDbPath(home))).toBe(false);
  });
});

describe("the made-up twin", () => {
  it("is shown from its own folder, never the owner's, and leaving it brings first run back and deletes it", async () => {
    const ask = await start();
    const looked = await ask("POST", "/api/demo");
    // Another program is told the folder where the neighbours added now are kept (PANT-4750).
    expect((await ask("GET", "/api/neighbours/mcp")).json().command.env).toEqual({ SOSIA_HOME: demo });
    expect(looked.status).toBe(200);
    expect(holdsDemo(demo)).toBe(true);
    expect(fs.existsSync(twinDbPath(home))).toBe(false);
    const status = (await ask("GET", "/api/status")).json();
    expect(status.demo).toBe(true);
    expect(status.twin.facts).toBeGreaterThan(0);
    // The reads are the made-up twin's.
    expect((await ask("GET", "/api/facts")).json().items.length).toBeGreaterThan(0);

    const left = await ask("DELETE", "/api/demo");
    expect(left.json()).toEqual({ demo: false, deleted: true });
    expect(fs.existsSync(demo)).toBe(false);
    const after = (await ask("GET", "/api/status")).json();
    expect(after.twin).toBeNull();
    expect(after.demo).toBeUndefined();
  });

  it("goes when the owner makes their own twin while looking at it", async () => {
    const ask = await start();
    await ask("POST", "/api/demo");
    expect((await ask("POST", "/api/twin", { name: "Ada Penrose" })).status).toBe(201);
    expect(fs.existsSync(demo)).toBe(false);
    const status = (await ask("GET", "/api/status")).json();
    expect(status.demo).toBeUndefined();
    expect(status.twin.facts).toBe(0);
  });

  it("is not offered once the owner has a twin", async () => {
    makeOwnTwin(home, "Ada Penrose");
    const ask = await start();
    const answer = await ask("POST", "/api/demo");
    expect(answer.status).toBe(409);
    expect(fs.existsSync(demo)).toBe(false);
  });

  it("is shown again after a start that left it, and a folder holding something else is never touched", async () => {
    readyDemo(demo);
    expect(readyDemo(demo)).toBe(path.resolve(demo));
    expect(dropDemo(demo)).toBe(true);
    fs.mkdirSync(demo);
    fs.writeFileSync(path.join(demo, "notes.txt"), "mine");
    expect(() => readyDemo(demo)).toThrow(/something else/);
    expect(dropDemo(demo)).toBe(false);
    expect(fs.readFileSync(path.join(demo, "notes.txt"), "utf8")).toBe("mine");
  });

  it("holds the made-up owner", () => {
    readyDemo(demo);
    const db = new DatabaseSync(twinDbPath(demo), { readOnly: true });
    expect(ownerNames(db)).toEqual([DEMO_OWNER]);
    db.close();
  });

  it.each(["own", "mirror"] as const)("leaves a nested %s twin intact even through a linked home", async (mode) => {
    readyDemo(demo);
    const nested = path.join(demo, "mine");
    createTwin(twinDbPath(nested), mode).close();
    if (mode === "mirror") fs.symlinkSync(nested, home);
    else home = nested;
    const ask = await start();
    expect((await ask("DELETE", "/api/demo")).json().deleted).toBe(false);
    expect((await ask("GET", "/api/status")).json().twin.mode).toBe(mode);
  });

  it("refuses a demo above a future home through an existing link", async () => {
    fs.symlinkSync(dir, home);
    home = path.join(home, "sosia-demo", "mine");
    const ask = await start();
    const look = await ask("POST", "/api/demo");
    const made = await ask("POST", "/api/twin", { name: "Ada Penrose" });
    expect(made.status).toBe(201);
    expect(fs.existsSync(twinDbPath(home))).toBe(true);
    expect(look.status).toBe(409);
  });

  it("never deletes an unopened demo", async () => {
    readyDemo(demo);
    const ask = await start();
    expect((await ask("DELETE", "/api/demo")).json().deleted).toBe(false);
    expect(holdsDemo(demo)).toBe(true);
  });

  it("leaves a changed folder alone when leaving an active demo", async () => {
    const ask = await start();
    expect((await ask("POST", "/api/demo")).status).toBe(200);
    const other = path.join(demo, "elsewhere");
    makeOwnTwin(other, "Ada Penrose");
    expect((await ask("DELETE", "/api/demo")).json()).toEqual({ demo: false, deleted: false });
    expect(fs.existsSync(twinDbPath(other))).toBe(true);
    expect(holdsDemo(demo)).toBe(false);
  });

  it("checks the home again when leaving", async () => {
    const ask = await start();
    await ask("POST", "/api/demo");
    fs.symlinkSync(demo, home);
    expect((await ask("DELETE", "/api/demo")).json().deleted).toBe(false);
    expect(holdsDemo(demo)).toBe(true);
  });

  it("opens the owner's twin when the demo path links to it", async () => {
    makeOwnTwin(home, "Ada Penrose");
    fs.symlinkSync(home, demo);
    const ask = await start();
    expect((await ask("POST", "/api/demo")).status).toBe(409);
    expect((await ask("DELETE", "/api/demo")).json().deleted).toBe(false);
    expect((await ask("GET", "/api/status")).json().twin.mode).toBe("own");
  });

  it("refuses a linked demo directory or database", () => {
    readyDemo(home);
    fs.symlinkSync(home, demo);
    expect(dropDemo(demo)).toBe(false);
    fs.unlinkSync(demo);
    fs.mkdirSync(demo);
    fs.symlinkSync(twinDbPath(home), twinDbPath(demo));
    expect(dropDemo(demo)).toBe(false);
    expect(holdsDemo(home)).toBe(true);
  });

  it("never treats a staging name as proof that a folder is disposable", () => {
    const other = demo + ".making-99999999-abcd1234";
    makeOwnTwin(other, "Ada Penrose");
    readyDemo(demo);
    expect(fs.existsSync(twinDbPath(other))).toBe(true);
  });

  it("never lives in the owner's folder", async () => {
    await expect(startServer({ home, session: new Session(), demoHome: path.join(home, "demo") })).rejects.toThrow(/folder of its own/);
    await expect(startServer({ home, session: new Session(), demoHome: home })).rejects.toThrow(/folder of its own/);
  });
});

describe("the opening film", () => {
  it("is new until the window says it was played, and then stays seen", async () => {
    const ask = await start();
    expect((await ask("GET", "/api/status")).json().opening).toBe("new");
    expect((await ask("POST", "/api/opening")).status).toBe(200);
    expect((await ask("GET", "/api/status")).json().opening).toBeUndefined();
    expect(fs.existsSync(path.join(home, OPENING_SEEN))).toBe(true);
    // It is this computer's, not the twin's: no backup carries it.
    expect(isLeftOut(OPENING_SEEN)).toBe(true);
  });
});

describe("light or dark (PANT-4406)", () => {
  it("follows the computer until chosen, and keeps the choice in the twin's folder", async () => {
    const ask = await start();
    expect((await ask("GET", "/api/theme")).json()).toEqual({ theme: "system" });
    expect((await ask("PUT", "/api/theme", { theme: "dark" })).json()).toEqual({ theme: "dark" });
    expect(fs.readFileSync(path.join(home, THEME_FILE), "utf8").trim()).toBe("dark");
    expect((fs.statSync(path.join(home, THEME_FILE)).mode & 0o777).toString(8)).toBe("600");
    // A new start (a new window address) reads it again.
    await server?.close();
    server = null;
    const again = await start();
    expect((await again("GET", "/api/theme")).json()).toEqual({ theme: "dark" });
    expect((await again("PUT", "/api/theme", { theme: "system" })).json()).toEqual({ theme: "system" });
    expect(fs.existsSync(path.join(home, THEME_FILE))).toBe(false);
  });

  it("refuses anything but system, light or dark, and reads a strange file as system", async () => {
    const ask = await start();
    expect((await ask("PUT", "/api/theme", { theme: "blue" })).status).toBe(400);
    expect(themeOf(home)).toBe("system");
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, THEME_FILE), "sepia\n");
    expect((await ask("GET", "/api/theme")).json()).toEqual({ theme: "system" });
  });

  it("is the owner's own while the made-up twin is looked at", async () => {
    const ask = await start();
    expect((await ask("POST", "/api/demo")).status).toBe(200);
    expect((await ask("PUT", "/api/theme", { theme: "light" })).status).toBe(200);
    expect(themeOf(home)).toBe("light");
    expect(fs.existsSync(path.join(demo, THEME_FILE))).toBe(false);
  });
});


it("startup removes dead backup plaintext and expired reused-pid leftovers, leaving live and unrelated files", async () => {
  fs.mkdirSync(home, { recursive: true });
  const gone = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  const uuid = "00000000-0000-4000-8000-000000000001";
  const dead = path.join(home, `.backup-check.part-${gone}-${uuid}`);
  const expired = path.join(home, `.backup-check.part-${process.pid}-00000000-0000-4000-8000-000000000002`);
  const live = path.join(home, `.backup-check.part-${process.pid}-00000000-0000-4000-8000-000000000003`);
  const unrelated = path.join(home, ".backup-check.part-not-ours");
  for (const folder of [dead, expired, live, unrelated]) {
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, "private-text.txt"), "invented private backup text");
  }
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
  fs.utimesSync(expired, old, old);
  const copies = path.join(home, "backups", "automatic");
  fs.mkdirSync(copies, { recursive: true });
  const part = path.join(copies, `automatic-${uuid}.sosia.part-${gone}-${uuid}`);
  fs.writeFileSync(part, "invented private backup text");
  const outside = path.join(dir, "outside");
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "keep.txt"), "outside is unchanged");
  const link = path.join(home, `.backup-check.part-${gone}-00000000-0000-4000-8000-000000000004`);
  fs.symlinkSync(outside, link, "dir");
  await start();
  expect(fs.existsSync(dead)).toBe(false);
  expect(fs.existsSync(expired)).toBe(false);
  expect(fs.existsSync(part)).toBe(false);
  expect(fs.existsSync(live)).toBe(true);
  expect(fs.existsSync(unrelated)).toBe(true);
  expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
  expect(fs.readFileSync(path.join(outside, "keep.txt"), "utf8")).toBe("outside is unchanged");
});
