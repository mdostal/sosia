// The own button's routes (rt-87): a copy of a made-up GigRadar becomes the owner's own twin and goes back, in a child
// process that may die at any moment. Every person and thing here is made up.
import { execFileSync, fork } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { refusalOf, type OwnJob, type OwnSaid } from "../app/own-run.ts";
import { STEPS } from "../app/routes/own.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeBackup } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { getMeta, openTwin, setMeta, twinDbPath } from "../home.ts";
import { BusyError, lockHolder, takeLock } from "../lock.ts";
import { addText } from "../record.ts";
import { OWN_STEPS, type OwnLine } from "../../web/src/api/own.ts";
import { frontDoorStandIn } from "./front-door-stand-in.ts";
import { copyOf, makeGigradar, type MadeGigradar } from "./made-gigradar.ts";

const HOST = "example-box.example.test";
let dir: string, home: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-own-route-"));
  home = path.join(dir, "twin");
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

const copy = (opts?: Parameters<typeof makeGigradar>[1]): MadeGigradar => {
  const made = makeGigradar(dir, opts);
  copyOf(home, made);
  return made;
};
interface Asked {
  key?: string;
  body?: unknown;
  onLine?: (line: OwnLine) => void;
}
interface Told {
  status: number;
  json: any;
  lines: OwnLine[];
}
async function started() {
  const session = new Session();
  const door = frontDoorStandIn(path.join(dir, "local-names"));
  server = await startServer({ home, demoHome: path.join(dir, "demo"), session, ...door.options });
  await new Promise((resolve) => setImmediate(resolve));
  const port = server.port;
  const asker = (host: string, scheme: string) => (method: string, route: string, { key = session.key, body, onLine }: Asked = {}): Promise<Told> =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const headers = { host, origin: `${scheme}://${host}`, ...(host === HOST ? door.vouch() : {}), ...(key ? { authorization: `Bearer ${key}` } : {}), ...(payload === undefined ? {} : { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) }) };
      const req = http.request({ host: "127.0.0.1", port, method, path: route, headers, agent: false }, (res) => {
        let said = "", seen = 0;
        res.setEncoding("utf8");
        const stream = /ndjson/.test(res.headers["content-type"] ?? "");
        const lines = () => said.split("\n").slice(0, -1).map((line) => JSON.parse(line) as OwnLine);
        res.on("data", (chunk) => {
          said += chunk;
          if (stream) for (const line of lines().slice(seen)) { seen += 1; onLine?.(line); }
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: stream ? null : JSON.parse(said), lines: stream ? lines() : [] }));
      });
      req.on("error", reject);
      req.end(payload);
    });
  return { here: asker(`127.0.0.1:${port}`, "http"), there: asker(HOST, "https") };
}
const bytes = (file = twinDbPath(home)) => fs.readFileSync(file).toString("base64");
const meta = (key: string): string | null => {
  const db = openTwin(home);
  try {
    return getMeta(db, key);
  } finally {
    db.close();
  }
};
const until = async (ready: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 400; i += 1) {
    if (await ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("it did not come");
};
const END = (told: Told) => told.lines.at(-1)!;

it("forget names a copy that is damaged, and has taken nothing out", async () => {
  copy();
  const name = "twin.db.after-switch-2026-12-01T10-00-00Z";
  fs.writeFileSync(path.join(home, name), fs.readFileSync(twinDbPath(home)).subarray(0, 131_072));
  const was = bytes();
  const { here } = await started();
  const told = await here("POST", "/api/forget", { body: { link: "sosia:recording/1" } });
  expect(told.status).toBe(409);
  expect(told.json.error.code).toBe("damaged_copy");
  expect(told.json.files).toEqual([name]);
  expect(bytes()).toBe(was);
  const done = await here("POST", "/api/forget", { body: { link: "sosia:recording/1", leave: [name] } });
  expect(done.status).toBe(200);
  expect(done.json.goes.copiesLeft).toEqual([name]);
});

describe("making a copy the owner's own", () => {
  it("has the same checks as the window, in the same order", () => expect(STEPS).toEqual(OWN_STEPS));

  it("says a line per check, then the twin is own, and GigRadar's file is as it was", async () => {
    const made = copy();
    const { here } = await started();
    expect((await here("GET", "/api/own")).json).toEqual({ mode: "mirror", switchedAt: null, wayBackUntil: null, wayBack: false, here: true });
    const gigradar = bytes(made.source);
    const beside = fs.readdirSync(dir).sort();
    const told = await here("POST", "/api/own", { body: made });
    expect(told.status).toBe(200);
    expect(told.lines.slice(0, -1)).toEqual(OWN_STEPS.map((step) => ({ step })));
    expect(END(told)).toMatchObject({ done: true, brokenBefore: 0, state: { mode: "own", wayBack: true, here: true } });
    expect(bytes(made.source)).toBe(gigradar);
    expect(fs.readdirSync(dir).sort()).toEqual(beside);
    const now = (await here("GET", "/api/own")).json;
    expect(Date.parse(now.wayBackUntil) - Date.parse(now.switchedAt)).toBe(14 * 24 * 3600 * 1000);
    // Everything else sees it at once: the status, and a write that a copy refuses.
    expect((await here("GET", "/api/status")).json.twin.mode).toBe("own");
    expect((await here("POST", "/api/facts/yes", { body: { id: 1 } })).status).toBe(200);
    // And a second press is told so.
    const twice = await here("POST", "/api/own", { body: made });
    expect([twice.status, twice.json.error.code]).toEqual([409, "decided"]);
    expect(fs.readdirSync(path.join(home, "backups")).filter((name) => name.startsWith("before-own-"))).toHaveLength(1);
  });

  it("never asked: refused when GigRadar has asked, with twin.db byte for byte the same", async () => {
    const made = copy();
    const db = new DatabaseSync(made.source);
    db.exec("CREATE TABLE sosia_switch (id INTEGER PRIMARY KEY, mode TEXT, checked_at TEXT)");
    db.close();
    const { here } = await started();
    const was = bytes();
    const told = await here("POST", "/api/own", { body: { source: made.source, neverAsked: true } });
    expect(told.lines).toHaveLength(1);
    expect(END(told)).toMatchObject({ done: false, refused: { code: "asked_before" }, state: { mode: "mirror" } });
    expect(bytes()).toBe(was);
    // A window opened meanwhile hears how it ended; a paired device does not.
    expect((await here("GET", "/api/own")).json.refused).toMatchObject({ code: "asked_before", what: "own" });
  });

  it.each([
    ["no_file", (made: MadeGigradar) => ({ ...made, source: path.join(dir, "not-there.db") })],
    ["not_gigradar", (made: MadeGigradar) => { fs.writeFileSync(path.join(dir, "notes.db"), "not a database at all, but long enough to be read as one"); return { ...made, source: path.join(dir, "notes.db") }; }],
    ["no_file", (made: MadeGigradar) => { fs.symlinkSync(path.join(dir, "round"), path.join(dir, "round")); return { ...made, source: path.join(dir, "round") }; }],
    ["no_file", (made: MadeGigradar) => ({ ...made, source: "/made-up\0.db" })],
    ["not_file", (made: MadeGigradar) => ({ ...made, source: made.gigradar })],
    ["not_file", (made: MadeGigradar) => { execFileSync("mkfifo", [path.join(dir, "pipe")]); return { ...made, source: path.join(dir, "pipe") }; }],
    ["not_file", (made: MadeGigradar) => ({ source: "/dev/zero", gigradar: made.gigradar })],
    ["own_twin", (made: MadeGigradar) => ({ ...made, source: twinDbPath(home) })],
    ["no_sign", (made: MadeGigradar) => ({ ...made, gigradar: path.join(dir, "nowhere") })],
  ] as const)("refuses %s, and the twin is as it was", async (code, body) => {
    const made = copy();
    const { here } = await started();
    const was = bytes();
    const end = END(await here("POST", "/api/own", { body: body(made) }));
    expect(end, JSON.stringify(end)).toMatchObject({ done: false, refused: { code }, state: { mode: "mirror" } });
    expect(bytes()).toBe(was);
    expect(lockHolder(home)).toBeNull();
    // What can be seen without opening it is said before a child or a backup is made.
    if (["no_file", "not_file", "own_twin"].includes(code)) expect(fs.existsSync(path.join(home, "backups"))).toBe(false);
  });

  it("knows every refusal of the engine, and keeps the words of one it does not know", () => {
    for (const [words, code] of [
      ["This twin already owns its records or its mode is unknown", "already"],
      ["GigRadar still holds open interview proposals; finish them first", "proposals"],
      ["Links do not open: sosia:evidence/2 → edge:900", "links"],
      ["career_nodes has columns this Sosia does not know: colour", "newer_gigradar"],
      ["career_nodes does not match after copying (3 rows, got 2)", "import"],
      ["The backup file hash differs from the live twin", "backup"],
      ["The twin has no owner names for the final import", "no_names"],
      ["The way back closed two weeks after the switch (2027-01-17); the twin keeps its records", "closed"],
      ["The copy from before the switch (twin.db.before) is gone, so there is no way back", "copy_gone"],
      ["The kiln is cold", "unknown"],
    ] as const) expect(refusalOf(new Error(words)), words).toEqual({ code, message: words });
    expect(refusalOf(new BusyError(null)).code).toBe("busy");
    expect(refusalOf(new Error("The backup cannot guard this switch", { cause: Object.assign(new Error("full"), { code: "ENOSPC" }) })).code).toBe("no_room");
  });
});

describe("whatever comes between", () => {
  it("a double press and a second window: one runs, the others are told, and the status answers within a second", async () => {
    const made = copy({ slow: 1200 });
    const { here } = await started();
    const first = here("POST", "/api/own", { body: made });
    await until(() => lockHolder(home)?.what === "switch");
    const again = await here("POST", "/api/own", { body: made });
    expect([again.status, again.json.error.code]).toEqual([409, "busy"]);
    const back = await here("POST", "/api/own/back", { body: { yes: true } });
    expect([back.status, back.json.error.code]).toEqual([409, "busy"]);
    const from = performance.now();
    const status = await here("GET", "/api/status");
    expect(performance.now() - from).toBeLessThan(1000);
    expect(status.json.busy.what).toBe("switch");
    expect((await here("GET", "/api/own")).json).toEqual({ running: { what: "own", done: [] } });
    expect((await here("GET", "/api/facts")).json.error.code).toBe("busy");
    expect(END(await first)).toMatchObject({ done: true });
  });

  it("a backup that runs: nothing is started, and it is said", async () => {
    const made = copy();
    const { here } = await started();
    const was = bytes();
    const release = takeLock(home, "record");
    try {
      const told = await here("POST", "/api/own", { body: made });
      expect([told.status, told.json.error.code]).toEqual([409, "busy"]);
      expect(bytes()).toBe(was);
    } finally {
      release();
    }
    expect(END(await here("POST", "/api/own", { body: made }))).toMatchObject({ done: true });
  });

  it.each(["before the first check", ...OWN_STEPS])("the child dies, %s: the twin is a copy or own, never half, and it can go on", async (when) => {
    const made = copy({ slow: when === "before the first check" ? 1500 : 0 });
    const { here } = await started();
    const was = bytes();
    const kill = () => {
      const pid = lockHolder(home)?.pid;
      if (pid && pid !== process.pid) process.kill(pid, "SIGKILL");
    };
    const run = here("POST", "/api/own", { body: made, onLine: (line) => "step" in line && line.step === when && kill() });
    if (when === "before the first check") {
      await until(() => lockHolder(home)?.what === "switch");
      kill();
    }
    const end = END(await run);
    const mode = meta("mode");
    if ("done" in end && end.done) expect(mode).toBe("own");
    else {
      expect(end).toMatchObject({ refused: { code: "died" }, state: { mode: "mirror" } });
      expect(mode).toBe("mirror");
      expect(bytes()).toBe(was);
      // Its copy for the way back is gone too: a torn one would break every backup from here on.
      expect(fs.readdirSync(home).filter((name) => name.includes("before-switch"))).toEqual([]);
      const second = END(await here("POST", "/api/own", { body: made }));
      expect(second, JSON.stringify(second)).toMatchObject({ done: true });
    }
    const db = openTwin(home);
    expect(db.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    db.close();
  });

  /** The child alone, without the app: as when both were ended and the app is started again. */
  const cutOff = (job: OwnJob, stage: string | null) =>
    new Promise<void>((resolve) => {
      const made = fork(fileURLToPath(new URL("../app/own-run.ts", import.meta.url)), [], { execArgv: ["--no-warnings"], stdio: ["ignore", "ignore", "ignore", "ipc"] });
      made.on("message", (said: OwnSaid) => "stage" in said && said.stage === stage && made.kill("SIGKILL"));
      made.once("close", () => resolve());
      made.send(job);
    });
  const job = (made: MadeGigradar): OwnJob => ({ what: "own", home, ...made, backup: path.join(dir, "before.sosia") });

  it("after a restart that cut it short the page is told so, until the next try; a paired device is not", async () => {
    const made = copy();
    await cutOff(job(made), "checked");
    const { here } = await started();
    const now = (await here("GET", "/api/own")).json;
    expect(now).toMatchObject({ mode: "mirror", refused: { code: "cut_off", what: "own" } });
    expect((await here("GET", "/api/own")).json.refused.code).toBe("cut_off");
    expect(END(await here("POST", "/api/own", { body: made }))).toMatchObject({ done: true });
    expect((await here("GET", "/api/own")).json.refused).toBeUndefined();
    expect((await here("POST", "/api/own/back", { body: { yes: true } })).json.done).toBe(true);
    expect((await here("GET", "/api/own")).json.refused).toBeUndefined();
  });

  it("one that came through although the app was ended says nothing of a cut", async () => {
    const made = copy();
    await cutOff(job(made), null);
    const { here } = await started();
    expect((await here("GET", "/api/own")).json).not.toHaveProperty("refused");
    expect(meta("mode")).toBe("own");
    expect((await here("POST", "/api/own/back", { body: { yes: true } })).json.done).toBe(true);
    expect((await here("GET", "/api/own")).json).not.toHaveProperty("refused");
  });

  it("the note of a try is not in a backup", async () => {
    await cutOff(job(copy()), "checked");
    const { skipped, files } = await makeBackup({ home });
    expect(JSON.stringify([skipped, files])).not.toContain("switch-tried");
  });

  it("whoever asked goes away: it is finished all the same", async () => {
    const made = copy({ slow: 300 });
    const { here } = await started();
    const told = here("POST", "/api/own", { body: made }).catch(() => null);
    await until(() => lockHolder(home)?.what === "switch");
    await until(async () => (await here("GET", "/api/own")).json.mode === "own");
    await told;
  });
});

describe("the way back", () => {
  const switched = async () => {
    const made = copy();
    const asker = await started();
    expect(END(await asker.here("POST", "/api/own", { body: made }))).toMatchObject({ done: true });
    return asker;
  };
  const since = (days: number) => {
    const db = new DatabaseSync(twinDbPath(home));
    const at = Date.now() - days * 24 * 3600 * 1000;
    setMeta(db, "switched_at", new Date(at).toISOString());
    setMeta(db, "way_back_until", new Date(at + 14 * 24 * 3600 * 1000).toISOString());
    db.close();
  };

  it("on day 13 names what was written since and changes nothing; with a yes the twin is the copy again", async () => {
    const { here } = await switched();
    since(13);
    addText(home, { name: "Raku notes", text: "I fire raku in the pit." });
    await here("POST", "/api/facts/yes", { body: { id: 1 } });
    const was = bytes();
    const look = await here("POST", "/api/own/back", { body: { yes: false } });
    expect(look.status).toBe(200);
    expect(look.json.writtenSince).toEqual(expect.arrayContaining([{ kind: "document", n: 1, names: ["Raku notes"] }, { kind: "fact", n: 1, names: ["Soldering"] }]));
    expect(bytes()).toBe(was);
    const gone = await here("POST", "/api/own/back", { body: { yes: true } });
    expect(gone.json).toMatchObject({ done: true, state: { mode: "mirror", wayBack: false } });
    expect(meta("mode")).toBe("mirror");
    const twice = await here("POST", "/api/own/back", { body: { yes: true } });
    expect([twice.status, twice.json.error.code]).toEqual([409, "decided"]);
  });

  it("on day 15 it is not offered, and the date it closed is there", async () => {
    const { here } = await switched();
    since(15);
    const now = (await here("GET", "/api/own")).json;
    expect(now).toMatchObject({ mode: "own", wayBack: false });
    expect(Date.parse(now.wayBackUntil)).toBeLessThan(Date.now());
    const told = await here("POST", "/api/own/back", { body: { yes: true } });
    expect([told.status, told.json.refused.code]).toEqual([409, "closed"]);
    expect(meta("mode")).toBe("own");
  });
});

describe("who may ask", () => {
  const POSTS = [["/api/own", { source: "/made-up/gigradar.db", neverAsked: true }], ["/api/own/back", { yes: true }]] as const;

  it("nobody without a key; a paired device reads the state only; a removed one nothing", async () => {
    copy();
    const { here, there } = await started();
    const was = bytes();
    for (const [route, body] of POSTS) expect((await here("POST", route, { key: "", body })).status).toBe(401);
    expect((await here("GET", "/api/own", { key: "" })).status).toBe(401);
    await here("POST", "/api/devices/enable");
    const { code } = (await here("POST", "/api/devices/code")).json;
    const paired = (await there("POST", "/api/devices/pair", { key: "", body: { code, name: "Made-up phone" } })).json;
    expect((await there("GET", "/api/own", { key: paired.key })).json).toMatchObject({ mode: "mirror", here: false });
    for (const [route, body] of POSTS) expect((await there("POST", route, { key: paired.key, body })).status).toBe(403);
    await here("DELETE", `/api/devices/${paired.device.id}`);
    expect((await there("GET", "/api/own", { key: paired.key })).status).toBe(401);
    for (const [route, body] of POSTS) expect((await there("POST", route, { key: paired.key, body })).status).toBe(401);
    expect(bytes()).toBe(was);
  });

  it("a body that is too long, or is none of ours, is refused before anything starts", async () => {
    const made = copy();
    const { here } = await started();
    const was = bytes();
    expect((await here("POST", "/api/own", { body: { ...made, source: "/x".repeat(20_000) } })).status).toBe(413);
    expect((await here("POST", "/api/own/back", { body: { yes: "y".repeat(2000) } })).status).toBe(413);
    for (const body of [{}, { source: made.source }, { ...made, neverAsked: true }, { source: made.source, neverAsked: false }, { ...made, solid: true }, { ...made, source: "gigradar.db" }, { ...made, source: "  " }]) expect((await here("POST", "/api/own", { body })).status, JSON.stringify(body)).toBe(400);
    expect((await here("POST", "/api/own/back", { body: {} })).status).toBe(400);
    expect((await here("PUT", "/api/own", { body: made })).status).toBe(404);
    expect((await here("GET", "/api/own/back")).status).toBe(404);
    expect(bytes()).toBe(was);
  });

  it("no twin, and a twin that never was a copy", async () => {
    const { here } = await started();
    expect((await here("GET", "/api/own")).json.error.code).toBe("no_twin");
    expect((await here("POST", "/api/own", { body: POSTS[0][1] })).json.error.code).toBe("no_twin");
    makeDemo({ home, mode: "own" });
    expect((await here("GET", "/api/own")).json).toMatchObject({ mode: "own", switchedAt: null });
    expect((await here("POST", "/api/own", { body: POSTS[0][1] })).status).toBe(409);
    expect((await here("POST", "/api/own/back", { body: { yes: true } })).json.refused.code).toBe("closed");
  });
});
