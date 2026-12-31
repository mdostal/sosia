// The hardly-shown routes (story ap-29). Made-up twins, words and people only.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import { addDocument } from "../record.ts";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-hardly-"));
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


describe("/api/hardly-shown", () => {
  it("answers both lists, keeps the owner's choices, and makes nothing true", async () => {
    const { port, key, home } = await start();
    const first = await send(port, key, "GET", "/api/hardly-shown");
    expect(first.status).toBe(200);
    const list = first.json();
    expect(typeof list.known).toBe("boolean");
    expect(Array.isArray(list.words)).toBe(true);
    if (!list.known) expect(list.offer.to).toBe("#/add");

    // Mark a document as a resume: the list then knows a public source.
    const { link } = addDocument(home, { name: "resume.txt", text: "Harbour boards and tide work." });
    const marked = await send(port, key, "PUT", "/api/hardly-shown/public", { document: link, as: "resume" });
    expect(marked.status).toBe(200);
    expect(marked.json().known).toBe(true);
    expect(marked.json().publicSources.some((s: { kind: string }) => s.kind === "resume")).toBe(true);
    expect(marked.json().documents).toContainEqual(expect.objectContaining({ link, as: "resume" }));

    const refused = await send(port, key, "POST", "/api/hardly-shown/refuse", { word: "Lighthouse" });
    expect(refused.status).toBe(200);
    expect(JSON.parse(fs.readFileSync(path.join(home, "hardly-shown.json"), "utf8")).refused).toContain("lighthouse");

    expect((await send(port, key, "POST", "/api/hardly-shown/suggest", { word: "zqxjvword" })).status).toBe(400);
    expect((await send(port, key, "POST", "/api/hardly-shown/shown", { link: "sosia:fact/999999" })).status).toBe(400);
    expect((await send(port, key, "PUT", "/api/hardly-shown/public", { document: "sosia:document/999999", as: "site" })).status).toBe(400);
    expect((await send(port, key, "POST", "/api/hardly-shown/refuse", { word: 3 })).status).toBe(400);
    expect((await send(port, key, "DELETE", "/api/hardly-shown")).status).toBe(404);
  });

  it("reads a mirror and changes nothing in it, its choices included", async () => {
    const { port, key, home } = await start("mirror");
    expect((await send(port, key, "GET", "/api/hardly-shown")).status).toBe(200);
    const refused = await send(port, key, "POST", "/api/hardly-shown/refuse", { word: "Lighthouse" });
    expect(refused.status).toBe(409);
    expect(refused.json().error.code).toBe("mirror");
    expect(fs.existsSync(path.join(home, "hardly-shown.json"))).toBe(false);
  });

  it("asks for the key like every other route", async () => {
    const { port } = await start();
    expect((await call(port, { path: "/api/hardly-shown", headers: { origin: `http://127.0.0.1:${port}` } })).status).toBe(401);
  });
});
