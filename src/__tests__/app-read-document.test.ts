// POST /api/documents/<id>/read (story ap-21): the owner's model reads a
// document and suggests. Made-up twins, people and models only.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import { saveModel } from "../model/config.ts";
import { fakeModel, type Line } from "../model/fake.ts";
import { holdPaper } from "../paper-hold.ts";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-read-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

function call(port: number, method: string, route: string, key: string, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method, path: route, headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...(key ? { authorization: `Bearer ${key}` } : {}), "content-type": "application/json" } },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : null }));
      },
    );
    req.on("error", reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

async function start(opts: { mode?: "own" | "mirror"; model?: Line[] } = {}) {
  const home = path.join(dir, `twin-${opts.mode ?? "own"}`);
  makeDemo({ home, mode: opts.mode ?? "own" });
  if (opts.model) saveModel(home, { provider: "ollama", model: "made-up-llm" });
  const session = new Session();
  const script = opts.model ?? [];
  server = await startServer({ home, session, modelClient: () => fakeModel(script) });
  const port = server.port;
  const key = (await call(port, "POST", "/api/start", "", { code: session.pageCode })).json.key as string;
  return { port, key, post: (route: string, body?: unknown) => call(port, "POST", route, key, body) };
}

const NOTES = "Studio notes for the made-up potter.\nI fire wood kilns.\nI teach glaze mixing on Tuesdays.";
const answer = (items: unknown[]) => JSON.stringify({ suggestions: items });

describe("POST /api/documents/<id>/read", () => {
  it("keeps what is in the document, drops what is not, and leaves every yes to the owner", async () => {
    const { post, port, key } = await start({
      model: [answer([
        { do: "fact", kind: "skill", name: "Glaze mixing", passage: "I teach glaze   mixing" },
        { do: "fact", kind: "skill", name: "Welding", passage: "I weld ships." },
      ])],
    });
    const added = (await post("/api/documents/text", { name: "notes", text: NOTES })).json;
    const read = await post(`/api/documents/${added.id}/read`);
    expect(read.status).toBe(200);
    expect(read.json.ok).toBe(true);
    expect(read.json.dropped).toBe(1);
    expect(read.json.ties).toBe(0);
    expect(read.json.suggestions).toHaveLength(1);
    expect(read.json.suggestions[0]).toMatchObject({ place: "line 3", source: `sosia:document/${added.id}#line=3` });
    const waiting = (await call(port, "GET", "/api/waiting", key)).json;
    expect(JSON.stringify(waiting)).toContain("Glaze mixing");
    expect(JSON.stringify(waiting)).not.toContain("Welding");
  });

  it("passes kept tie counts through on POST /api/documents/<id>/read", async () => {
    const resume = "Systems developer, Gullwing Ferries, April 2009 - August 2012\nBuilt the timetable service on Ledgerline.";
    const { post } = await start({
      model: [
        JSON.stringify({
          suggestions: [{ do: "fact", kind: "skill", name: "Ledgerline", passage: "Built the timetable service on Ledgerline." }],
          ties: [
            {
              do: "tie",
              kind: "skill",
              name: "Ledgerline",
              to: { kind: "employer", name: "Gullwing Ferries" },
              passage: "Built the timetable service on Ledgerline.",
            },
          ],
        }),
      ],
    });
    const added = (await post("/api/documents/text", { name: "resume.txt", text: resume })).json;
    const read = await post(`/api/documents/${added.id}/read`);
    expect(read.status).toBe(200);
    expect(read.json.ok).toBe(true);
    expect(read.json.suggestions).toHaveLength(1);
    expect(read.json.ties).toBe(1);
  });

  it("says no model is chosen, and marking by hand still works", async () => {
    const { post } = await start();
    const added = (await post("/api/documents/text", { name: "notes", text: NOTES })).json;
    const read = await post(`/api/documents/${added.id}/read`);
    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ ok: false, error: { code: "no_model" } });
    expect(read.json.error.message).toMatch(/mark/);
    const marked = await post(`/api/documents/${added.id}/suggest`, { from: 2, change: { do: "fact", kind: "skill", name: "Wood firing" } });
    expect(marked.status).toBe(200);
  });

  it("passes a model failure on in plain words", async () => {
    const { post } = await start({ model: [{ fail: "offline" }] });
    const added = (await post("/api/documents/text", { name: "notes", text: NOTES })).json;
    const read = await post(`/api/documents/${added.id}/read`);
    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ ok: false, error: { code: "offline" } });
  });

  it("sends nothing of a held paper, and says that it is held", async () => {
    const { post } = await start({ model: [answer([])] });
    const added = (await post("/api/documents/text", { name: "notes", text: NOTES })).json;
    holdPaper(path.join(dir, "twin-own"), added.id);
    const read = await post(`/api/documents/${added.id}/read`);
    expect(read.status).toBe(409);
    expect(read.json.error.message).toBe("This paper is held. Nothing was changed.");
    expect(JSON.stringify(read.json)).not.toContain("kilns");
  });

  it("refuses a mirror and a document that is not there", async () => {
    const mirror = await start({ mode: "mirror", model: [answer([])] });
    expect((await mirror.post("/api/documents/1/read")).status).toBe(409);
    await server?.close();
    server = null;
    const own = await start({ model: [answer([])] });
    expect((await own.post("/api/documents/9999/read")).status).toBe(404);
  });
});
