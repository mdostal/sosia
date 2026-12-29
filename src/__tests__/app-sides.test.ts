// The sides routes and a chat in one side (so-17). They write choices.db
// only; the twin stays as it was. All people, companies and words here are made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { makeDemo } from "../demo.ts";
import { saveModel } from "../model/config.ts";
import { scriptedEngine, type Step } from "../model/fake.ts";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-sides-app-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  json: () => any;
}

function call(port: number, opts: { method?: string; path?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path ?? "/", headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body, json: () => JSON.parse(body) }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

function demoHome(): string {
  const home = path.join(dir, "demo");
  makeDemo({ home, mode: "own" });
  return home;
}

const printOf = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

async function begin(home: string, engines: Step[][] = []) {
  const session = new Session();
  const made: ReturnType<typeof scriptedEngine>[] = [];
  server = await startServer({
    home,
    session,
    chatEngine: () => {
      const engine = scriptedEngine(engines[made.length] ?? ["Nothing more."]);
      made.push(engine);
      return engine;
    },
  });
  const port = server.port;
  const traded = await call(port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
  const key = traded.json().key as string;
  const send = (method: string, where: string, body?: unknown) =>
    call(port, { method, path: where, headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { port, key, made, send };
}

describe("the sides routes", () => {
  it("adds, changes and removes sides, sets sources and pieces, and never writes the twin", async () => {
    const home = demoHome();
    const twinBefore = printOf(path.join(home, "twin.db"));
    const { send, port } = await begin(home);

    const empty = await send("GET", "/api/sides");
    expect(empty.status).toBe(200);
    expect(empty.json()).toMatchObject({ sides: [], again: [] });
    expect(empty.json().waiting).toBeGreaterThan(0);
    expect(empty.json().sources.map((s: { source: string }) => s.source)).toContain("repo");

    const work = (await send("POST", "/api/sides", { name: "Work", tone: "Plain and short." })).json().side;
    const hobby = await send("POST", "/api/sides", { name: "Hobby" });
    expect(hobby.status).toBe(201);
    expect((await send("POST", "/api/sides", { name: "work" })).status).toBe(400);
    expect((await send("POST", "/api/sides", { name: "   " })).status).toBe(400);
    expect((await send("PUT", `/api/sides/${work.id}`, { tone: "Plain." })).json().side).toEqual({ ...work, tone: "Plain." });
    expect((await send("PUT", "/api/sides/999", { tone: "x" })).status).toBe(404);

    const bySource = await send("PUT", "/api/sides/sources", { source: "repo", side: work.id });
    expect(bySource.status).toBe(200);
    expect(bySource.json().sources.find((s: { source: string }) => s.source === "repo").side).toBe(work.id);
    expect(bySource.json().waiting).toBeLessThan(empty.json().waiting);
    expect((await send("PUT", "/api/sides/sources", { source: "somewhere", side: work.id })).status).toBe(400);
    expect((await send("PUT", "/api/sides/sources", { source: "repo", side: 999 })).status).toBe(404);

    const piece = empty.json().waitingPieces[0].link as string;
    const chosen = await send("PUT", "/api/sides/pieces", { link: piece, side: hobby.json().side.id });
    expect(chosen.json().pieces).toEqual([expect.objectContaining({ link: piece, side: hobby.json().side.id, crosses: [] })]);
    const crossed = await send("POST", "/api/sides/cross", { link: piece, side: work.id, yes: true });
    expect(crossed.json().pieces[0].crosses).toEqual([work.id]);
    expect((await send("PUT", "/api/sides/pieces", { link: "sosia:evidence/99999", side: work.id })).status).toBe(400);
    expect((await send("POST", "/api/sides/cross", { link: piece, side: work.id })).status).toBe(400);

    const removed = await send("DELETE", `/api/sides/${work.id}`);
    expect(removed.json().sides.map((s: { name: string }) => s.name)).toEqual(["Hobby"]);
    expect((await send("DELETE", `/api/sides/${work.id}`)).status).toBe(404);

    // Bad bodies are refused in Sosia's own words, never with what was sent.
    const notJson = await call(port, { method: "POST", path: "/api/sides", headers: { origin: `http://127.0.0.1:${port}`, authorization: "Bearer nope", "content-type": "application/json" }, body: "{" });
    expect(notJson.status).toBe(401);
    const broken = await send("POST", "/api/sides", "{" as unknown);
    expect(broken.status).toBe(400);
    const tooBig = await send("POST", "/api/sides", { name: "x".repeat(9000) });
    expect(tooBig.status).toBe(413);
    expect(tooBig.body).not.toContain("xxxx");

    expect(printOf(path.join(home, "twin.db"))).toBe(twinBefore);
    expect(fs.readdirSync(home).filter((name) => name.endsWith(".db")).sort()).toEqual(["choices.db", "twin.db"]);
  });

  it("lists a source's pieces and one piece's side, so a piece that takes its source's side can be let into another", async () => {
    const home = demoHome();
    const twinBefore = printOf(path.join(home, "twin.db"));
    const { send } = await begin(home);
    const work = (await send("POST", "/api/sides", { name: "Work" })).json().side;
    const own = (await send("POST", "/api/sides", { name: "Private" })).json().side;
    await send("PUT", "/api/sides/sources", { source: "repo", side: own.id });

    const repo = await send("GET", "/api/sides/sources/repo?list=1");
    expect(repo.status).toBe(200);
    expect(repo.json()).toMatchObject({ source: "repo", label: "Repositories", side: own.id, from: 0 });
    expect(repo.json().count).toBeGreaterThan(0);
    const piece = repo.json().pieces[0];
    expect(piece).toMatchObject({ side: own.id, from: "source", crosses: [] });

    const crossed = await send("POST", "/api/sides/cross", { link: piece.link, side: work.id, yes: true });
    expect(crossed.json().pieces).toContainEqual(expect.objectContaining({ link: piece.link, side: own.id, from: "source", crosses: [work.id] }));
    const one = await send("GET", `/api/sides/piece?link=${encodeURIComponent(piece.link)}`);
    expect(one.json()).toMatchObject({ link: piece.link, side: own.id, from: "source", sourceSide: own.id, crosses: [work.id] });
    expect(one.json().sides.map((s: { name: string }) => s.name)).toEqual(["Private", "Work"]);

    expect((await send("GET", "/api/sides/piece?link=sosia%3Aevidence%2F99999")).status).toBe(404);
    expect((await send("GET", "/api/sides/piece")).status).toBe(400);
    expect((await send("GET", "/api/sides/sources/somewhere")).status).toBe(404);
    expect((await send("GET", "/api/sides/sources/repo?from=-1")).status).toBe(400);
    expect((await send("GET", "/api/sides/sources/repo?list=9999")).status).toBe(400);
    expect(printOf(path.join(home, "twin.db"))).toBe(twinBefore);
  });

  it("is guarded like every other route", async () => {
    const home = demoHome();
    const { port, key } = await begin(home);
    const noOrigin = await call(port, { method: "POST", path: "/api/sides", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ name: "Work" }) });
    expect(noOrigin.status).toBe(403);
    expect((await call(port, { path: "/api/sides" })).status).toBe(401);
  });
});

describe("a chat in one side", () => {
  const lines = (body: string) => body.trim().split("\n").map((line) => JSON.parse(line));

  it("finds a skill from another side without its pieces, and gives the model the side's tone rules", async () => {
    const home = demoHome();
    saveModel(home, { provider: "ollama", model: "made-up-llm" });
    const { send, made } = await begin(home, [[{ call: "prove", input: { skill: "TypeScript" } }, "Yes."], ["More."]]);
    const work = (await send("POST", "/api/sides", { name: "Work", tone: "Speak like a colleague." })).json().side;
    const hobby = (await send("POST", "/api/sides", { name: "Hobby" })).json().side;
    await send("PUT", "/api/sides/sources", { source: "repo", side: hobby.id });
    await send("PUT", "/api/sides/sources", { source: "linkedin", side: hobby.id });

    const answer = await send("POST", "/api/chat", { text: "Do I know TypeScript?", side: work.id });
    expect(answer.status).toBe(200);
    const looked = lines(answer.body).find((event) => event.kind === "looked");
    expect(looked.passages.every((p: { link: string }) => !p.link.startsWith("sosia:evidence/"))).toBe(true);
    const result = made[0]!.seen[0]!.results[0] as { answer: { evidence: unknown[]; elsewhere: number; say: string } };
    expect(result.answer).toMatchObject({ evidence: [], elsewhere: 2, say: "Its proof is in another side of your life." });
    expect(JSON.stringify(result)).not.toContain("jig-planner");
    expect(made[0]!.seen[0]!.input.system).toContain("Work");
    expect(made[0]!.seen[0]!.input.system).toContain("Speak like a colleague.");

    // The chat stays in its side.
    const id = answer.headers["sosia-chat-id"] as string;
    expect((await send("POST", "/api/chat", { id, text: "And now?", side: hobby.id })).status).toBe(400);
    const next = await send("POST", "/api/chat", { id, text: "And now?" });
    expect(next.status).toBe(200);
    expect(made[1]!.seen[0]!.input.system).toContain("Speak like a colleague.");
    expect((await send("POST", "/api/chat", { text: "Hi", side: 999 })).status).toBe(404);
  });

  it("a kept chat goes on in its side after a restart, under the same side rules as a new question", async () => {
    const home = demoHome();
    saveModel(home, { provider: "ollama", model: "made-up-llm" });
    const first = await begin(home, [["Yes."]]);
    const work = (await first.send("POST", "/api/sides", { name: "Work", tone: "Speak like a colleague." })).json().side;
    const hobby = (await first.send("POST", "/api/sides", { name: "Hobby" })).json().side;
    await first.send("PUT", "/api/sides/sources", { source: "repo", side: hobby.id });
    await first.send("PUT", "/api/sides/sources", { source: "linkedin", side: hobby.id });
    const started = await first.send("POST", "/api/chat", { text: "Do I know TypeScript?", side: work.id });
    const id = started.headers["sosia-chat-id"] as string;
    expect((await first.send("GET", `/api/chats/${id}`)).json().side).toBe(work.id);
    expect((await first.send("GET", "/api/chats")).json().items[0].side).toBe(work.id);
    await server!.close();

    // After a restart the kept chat still knows its side; the owner need not send it again.
    const again = await begin(home, [[{ call: "prove", input: { skill: "TypeScript" } }, "Yes."], ["More."]]);
    expect((await again.send("POST", "/api/chat", { id, text: "And now?", side: hobby.id })).status).toBe(400);
    const next = await again.send("POST", "/api/chat", { id, text: "Show me the proof." });
    expect(next.status).toBe(200);
    const seen = again.made[0]!.seen[0]!;
    expect(seen.input.system).toContain("Speak like a colleague.");
    const result = seen.results[0] as { answer: { evidence: unknown[]; elsewhere: number } };
    expect(result.answer).toMatchObject({ evidence: [], elsewhere: 2 });
    expect(JSON.stringify(result)).not.toContain("jig-planner");
    const looked = lines(next.body).find((event) => event.kind === "looked");
    expect(looked.passages.every((p: { link: string }) => !p.link.startsWith("sosia:evidence/"))).toBe(true);

    // A side removed since: the chat cannot go on outside it, as a new question in that side could not.
    expect((await again.send("DELETE", `/api/sides/${work.id}`)).status).toBe(200);
    expect((await again.send("POST", "/api/chat", { id, text: "Still there?" })).status).toBe(404);
    expect((await again.send("POST", "/api/chat", { text: "Still there?", side: work.id })).status).toBe(404);
  });
});
