// Who may see each piece, from the app (so-03). They write choices.db
// only; the twin stays as it was. All people, companies and words here are made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { makeDemo } from "../demo.ts";
import { upsertCareerNode } from "../graph/index.ts";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-seen-app-"));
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

/** The demo twin, with one made-up client. */
function demoHome(): { home: string; own: string; repo: string; client: string; skill: string } {
  const home = path.join(dir, "demo");
  makeDemo({ home, mode: "own" });
  const db = new DatabaseSync(path.join(home, "twin.db"));
  const client = upsertCareerNode({ kind: "client", name: "Quarry Lane Bakery", summary: "A made-up bakery." }, { db, now: "2026-06-02T09:00:00.000Z" });
  const id = (sql: string) => Number((db.prepare(sql).get() as { id: number }).id);
  const own = `sosia:evidence/${id("SELECT id FROM career_evidence WHERE source_kind = 'owner' ORDER BY id LIMIT 1")}`;
  const repo = `sosia:evidence/${id("SELECT id FROM career_evidence WHERE source_kind = 'repo' ORDER BY id LIMIT 1")}`;
  const skill = `sosia:fact/${id("SELECT id FROM career_nodes WHERE kind = 'skill' ORDER BY id LIMIT 1")}`;
  db.close();
  return { home, own, repo, client: `sosia:fact/${client.id}`, skill };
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

describe("the who-may-see routes", () => {
  it("show and change each piece's level, each source's, and a client's name, and never write the twin", async () => {
    const { home, own, repo, client, skill } = demoHome();
    const twinBefore = printOf(path.join(home, "twin.db"));
    const { send, port } = await begin(home);

    expect((await send("GET", `/api/seen?link=${encodeURIComponent(own)}`)).json()).toMatchObject({ link: own, seen: "private", from: "first read" });
    expect((await send("GET", `/api/seen?link=${encodeURIComponent(repo)}`)).json()).toMatchObject({ seen: "public", from: "first read" });
    expect((await send("GET", `/api/seen?link=${encodeURIComponent(skill)}`)).json()).toMatchObject({ skill: true, seen: "described" });
    expect((await send("GET", "/api/seen?link=sosia%3Aevidence%2F99999")).status).toBe(404);
    expect((await send("GET", "/api/seen")).status).toBe(400);

    const view = (await send("GET", "/api/seen/sources")).json();
    expect(view.sources.find((s: { source: string }) => s.source === "repo")).toMatchObject({ seen: "public", from: "first read" });
    expect(view.clients).toEqual([{ link: client, name: "Quarry Lane Bakery", named: false }]);

    const described = await send("PUT", "/api/seen/pieces", { link: own, seen: "described" });
    expect(described.json()).toMatchObject({ seen: "described", from: "piece" });
    expect((await send("PUT", "/api/seen/pieces", { link: own, seen: null })).json()).toMatchObject({ seen: "private", from: "first read" });
    // A skill may be kept from everybody, or told as its name and proof; never "public".
    expect((await send("PUT", "/api/seen/pieces", { link: skill, seen: "public" })).status).toBe(400);
    expect((await send("PUT", "/api/seen/pieces", { link: skill, seen: "private" })).json()).toMatchObject({ skill: true, seen: "private" });
    expect((await send("PUT", "/api/seen/pieces", { link: skill, seen: null })).json()).toMatchObject({ skill: true, seen: "described" });
    expect((await send("PUT", "/api/seen/pieces", { link: own, seen: "everyone" })).status).toBe(400);

    const closed = await send("PUT", "/api/seen/sources", { source: "repo", seen: "private" });
    expect(closed.json().sources.find((s: { source: string }) => s.source === "repo")).toMatchObject({ seen: "private", from: "you" });
    expect((await send("PUT", "/api/seen/sources", { source: "somewhere", seen: "public" })).status).toBe(400);

    expect((await send("PUT", "/api/seen/clients", { link: client, yes: true })).json()).toMatchObject({ client: { named: true } });
    expect((await send("GET", "/api/seen/sources")).json().clients[0].named).toBe(true);
    expect((await send("PUT", "/api/seen/clients", { link: own, yes: true })).status).toBe(400);
    expect((await send("PUT", "/api/seen/clients", { link: client })).status).toBe(400);

    // Guarded like every other route.
    expect((await call(port, { path: "/api/seen/sources", headers: { origin: `http://127.0.0.1:${port}` } })).status).toBe(401);

    expect(printOf(path.join(home, "twin.db"))).toBe(twinBefore);
    expect(fs.readdirSync(home).filter((name) => name.endsWith(".db")).sort()).toEqual(["choices.db", "twin.db"]);
  });

  it("shows nothing before there is a twin", async () => {
    const home = path.join(dir, "empty");
    fs.mkdirSync(home);
    const { send } = await begin(home);
    expect((await send("GET", "/api/seen/sources")).json()).toEqual({ sources: [], pieces: [], again: [], clients: [] });
    expect((await send("GET", "/api/seen?link=sosia%3Afact%2F1")).status).toBe(404);
  });
});
