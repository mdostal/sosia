// Other programs that ask the twin, from the app (ap-07). The routes write
// neighbours.db only; the twin stays as it was. All people and programs here are made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { makeDemo } from "../demo.ts";
import { neighboursPath, whoAsks } from "../neighbours.ts";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-neighbours-app-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Answer {
  status: number;
  body: string;
  json: () => any;
}

function call(port: number, opts: { method?: string; path?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path ?? "/", headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body, json: () => JSON.parse(body) }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

const printOf = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

async function begin(home: string) {
  const session = new Session();
  server = await startServer({ home, session });
  const port = server.port;
  const traded = await call(port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
  const key = traded.json().key as string;
  const send = (method: string, where: string, body?: unknown) =>
    call(port, { method, path: where, headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { port, send };
}

describe("the neighbours routes", () => {
  it("with no neighbour, answer an empty list and make no file (AC 1)", async () => {
    const home = path.join(dir, "demo");
    makeDemo({ home, mode: "own" });
    const { send } = await begin(home);
    expect((await send("GET", "/api/neighbours")).json()).toEqual({ names: false, neighbours: [] });
    expect(fs.existsSync(neighboursPath(home))).toBe(false);
    expect((await send("PUT", "/api/neighbours/1", { on: false })).status).toBe(404);
    expect((await send("DELETE", "/api/neighbours/1")).status).toBe(404);
    expect(fs.existsSync(neighboursPath(home))).toBe(false);
  });

  it("add, switch, limit, renew and remove a neighbour, and turn names on, never writing the twin", async () => {
    const home = path.join(dir, "demo");
    makeDemo({ home, mode: "own" });
    const twinBefore = printOf(path.join(home, "twin.db"));
    const { send, port } = await begin(home);

    const made = await send("POST", "/api/neighbours", { name: "Ledger Fox", reads: ["prove", "words"] });
    expect(made.status).toBe(201);
    const { neighbour, token } = made.json();
    expect(neighbour).toMatchObject({ name: "Ledger Fox", reads: ["prove", "words"], on: true, lastAskedAt: null });
    expect(whoAsks(home, "Ledger Fox", token).ok).toBe(true);
    // The token is shown once: never in the list.
    const listed = await send("GET", "/api/neighbours");
    expect(listed.body).not.toContain(token);
    expect(listed.json().neighbours).toHaveLength(1);

    expect((await send("POST", "/api/neighbours", { name: "ledger fox", reads: [] })).status).toBe(400);
    expect((await send("POST", "/api/neighbours", { name: "Harbor Desk", reads: ["everything"] })).status).toBe(400);
    expect((await send("POST", "/api/neighbours", { reads: [] })).status).toBe(400);

    const off = await send("PUT", `/api/neighbours/${neighbour.id}`, { on: false, reads: ["prove"] });
    expect(off.json().neighbour).toMatchObject({ on: false, reads: ["prove"] });
    expect(off.json().token).toBeUndefined();
    expect(whoAsks(home, "Ledger Fox", token)).toMatchObject({ ok: false, why: "off" });

    const renewed = (await send("PUT", `/api/neighbours/${neighbour.id}`, { newToken: true })).json();
    expect(renewed.token).toBeTruthy();
    expect(renewed.token).not.toBe(token);
    expect(whoAsks(home, "Ledger Fox", token)).toMatchObject({ ok: false, why: "unknown" });

    expect((await send("PUT", "/api/neighbours/names", { on: true })).json()).toMatchObject({ names: true });
    expect((await send("PUT", "/api/neighbours/names", { on: "yes" })).status).toBe(400);

    expect((await send("DELETE", `/api/neighbours/${neighbour.id}`)).json()).toEqual({ names: true, neighbours: [] });
    expect((await send("DELETE", `/api/neighbours/${neighbour.id}`)).status).toBe(404);

    // Guarded like every other route.
    expect((await call(port, { path: "/api/neighbours", headers: { origin: `http://127.0.0.1:${port}` } })).status).toBe(401);
    expect(printOf(path.join(home, "twin.db"))).toBe(twinBefore);
    expect(fs.statSync(neighboursPath(home)).mode & 0o777).toBe(0o600);
  });

  it("gives a neighbour one side of the owner's life, only one that is there, and takes it away again (so-13)", async () => {
    const home = path.join(dir, "demo");
    makeDemo({ home, mode: "own" });
    const { send } = await begin(home);
    const { neighbour } = (await send("POST", "/api/neighbours", { name: "Harbor Desk", reads: ["prove"] })).json();
    expect(neighbour.side).toBeNull();
    const desk = (await send("POST", "/api/sides", { name: "Front desk", tone: "Warm and plain." })).json().side;
    expect(desk?.id).toBeGreaterThan(0);

    expect((await send("PUT", `/api/neighbours/${neighbour.id}`, { side: desk.id })).json().neighbour).toMatchObject({ side: desk.id });
    expect((await send("PUT", `/api/neighbours/${neighbour.id}`, { side: desk.id + 100 })).status).toBe(404);
    expect((await send("PUT", `/api/neighbours/${neighbour.id}`, { side: "Front desk" })).status).toBe(400);
    expect((await send("PUT", `/api/neighbours/${neighbour.id}`, { side: null })).json().neighbour).toMatchObject({ side: null });
    expect((await send("PUT", `/api/neighbours/${neighbour.id}`, { reads: ["prove", "suggest"] })).json().neighbour).toMatchObject({ reads: ["prove", "suggest"] });
  });

  it("says so, in its own words, when the neighbours file is not one Sosia wrote", async () => {
    const home = path.join(dir, "demo");
    makeDemo({ home, mode: "own" });
    fs.writeFileSync(neighboursPath(home), "not a database at all, just made-up words");
    const { send } = await begin(home);
    const answer = await send("POST", "/api/neighbours", { name: "Ledger Fox", reads: [] });
    expect(answer.status).toBe(409);
    expect(answer.json().error.message).toBe("The neighbours file in the twin's folder is not one Sosia wrote.");
    expect((await send("GET", "/api/neighbours")).status).toBe(409);
    expect(fs.readFileSync(neighboursPath(home), "utf8")).toBe("not a database at all, just made-up words");
  });
});
