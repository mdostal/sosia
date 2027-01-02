// The Questions routes (story so-24): start, answer, skip, pause, take back and read, over HTTP. Made-up twins only.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { saveModel } from "../model/config.ts";
import { fakeModel, type FakeModel, type Line } from "../model/fake.ts";
import { read, turnNow, weaver } from "./interview-fixture.ts";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-questions-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

function call(port: number, method: string, route: string, key: string, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: route, headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...(key ? { authorization: `Bearer ${key}` } : {}), "content-type": "application/json" } }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : null }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

async function run(home: string, script?: Line[]) {
  const model: FakeModel = fakeModel(script ?? []);
  if (script) saveModel(home, { provider: "ollama", model: "made-up-llm" });
  const session = new Session();
  server = await startServer({ home, session, modelClient: () => model });
  const { port } = server;
  const key = (await call(port, "POST", "/api/start", "", { code: session.pageCode })).json.key as string;
  return { port, model, get: (route: string) => call(port, "GET", route, key), post: (step: string, body: unknown = {}) => call(port, "POST", `/api/${step}`, key, body), /** An answer or a skip of the question that shows. */ say: (step: string, body: object = {}) => call(port, "POST", `/api/questions/${step}`, key, { turn: turnNow(home), ...body }), noKey: (method: string, route: string) => call(port, method, route, "", method === "POST" ? {} : undefined) };
}

describe("the Questions routes", () => {
  it("start, answer, pause, and go on after a restart of the server", async () => {
    const home = weaver(dir);
    const first = await run(home);
    expect((await first.get("/api/questions")).json).toMatchObject({ mirror: false, open: null, past: [], gigradar: [], model: false, guess: { profile: "mid_career" }, depths: [{ minutes: 5 }, { minutes: 20 }, { minutes: 45 }] });
    const started = await first.post("questions/start", { depth: "mid_career" });
    expect(started.status).toBe(200);
    expect(started.json.interview.question).toMatchObject({ about: "Loom board" });
    const answered = (await first.say("answer", { text: "It saved 3 hours a week because the shed opens wider." })).json.interview;
    expect(answered).toMatchObject({ answers: 1, waiting: 1, unread: 1 });
    // The suggestion is the same one Waiting shows, and the same yes.
    const { items } = (await first.get("/api/waiting")).json;
    expect(items).toMatchObject([{ label: "Loom board, outcomes", passage: "It saved 3 hours a week because the shed opens wider.", change: { do: "facet" } }]);
    expect((await first.post("suggestions/accept", { id: items[0].id })).status).toBe(200);
    expect((await first.post("questions/pause")).json.interview.state).toBe("paused");
    await server!.close();

    const second = await run(home);
    const { open } = (await second.get("/api/questions")).json;
    expect(open).toMatchObject({ state: "paused", question: answered.question });
    expect((await second.post("questions/resume")).json.interview).toMatchObject({ state: "going", question: answered.question });
    expect((await second.say("skip")).json.interview.question.text).not.toBe(answered.question.text);
    await second.post("questions/keep-going");
    await second.say("skip-chapter");
    expect((await second.post("questions/wrap-up")).json).toMatchObject({ waiting: 0, interview: { state: "done", question: null } });
    expect((await second.get("/api/questions")).json).toMatchObject({ open: null, past: [{ id: open.recording, answers: 1 }] });
    expect((await second.get(`/api/questions/${open.recording}`)).json).toMatchObject({ recording: open.recording });
  });

  it("reads with the owner's model, says so when there is none, and keeps the answers either way", async () => {
    const home = weaver(dir);
    const none = await run(home);
    await none.post("questions/start", { depth: "mid_career" });
    await none.say("answer", { text: "I warped it with linen." });
    const refused = await none.post("questions/read");
    expect(refused.status).toBe(200);
    expect(refused.json).toMatchObject({ ok: false, error: { code: "no_model", message: expect.stringMatching(/needs a model/) }, interview: { unread: 1 } });
    await server!.close();

    const some = await run(home, [JSON.stringify({ suggestions: [{ do: "fact", kind: "skill", name: "Warping", passage: "I warped it with linen" }] })]);
    const { recording } = (await some.post("questions/pause")).json.interview;
    await some.post("questions/wrap-up");
    const read = (await some.post("questions/read", { recording })).json;
    expect(read).toMatchObject({ ok: true, suggested: 1, interview: { unread: 0, waiting: 2 } });
    expect((await some.post("questions/read", { recording: 999 })).status).toBe(404);
  });

  it("takes an answer back with what it suggested, and gives back what had a yes", async () => {
    const app = await run(weaver(dir));
    await app.post("questions/start", { depth: "mid_career" });
    await app.say("answer", { text: "It saved 3 hours a week because the shed opens wider." });
    const id = (await app.get("/api/waiting")).json.items[0].id;
    await app.post("suggestions/accept", { id });
    expect((await app.post("questions/take-back")).json).toMatchObject({ yes: [id], interview: { answers: 0 } });
    expect((await app.post("suggestions/take-back", { id })).status).toBe(200);
    expect((await app.get("/api/waiting")).json.items).toEqual([]);
    expect((await app.post("questions/take-back")).status).toBeGreaterThanOrEqual(400);
  });

  it("suggests the answers of a held interview once it is let go", async () => {
    const app = await run(weaver(dir));
    await app.post("questions/start", { depth: "mid_career" });
    const { interview } = (await app.say("answer", { text: "It saved 3 hours a week, time for my prescription at the clinic." })).json;
    expect(interview).toMatchObject({ held: "may be private", waiting: 0 });
    expect((await app.post(`recordings/${interview.recording}/release`)).status).toBe(200);
    expect((await app.get(`/api/questions/${interview.recording}`)).json).toMatchObject({ held: null, waiting: 1 });
  });

  it("refuses a mirror in words, a step that is none, and a page without the key", async () => {
    const app = await run(weaver(dir, undefined, "mirror"));
    expect((await app.get("/api/questions")).json).toMatchObject({ mirror: true });
    const refused = await app.post("questions/start", {});
    expect(refused.status).toBe(409);
    expect(refused.json.error.message).toMatch(/GigRadar asks until the switch/);
    expect((await app.post("questions/toString", {})).status).toBe(404);
    expect((await app.say("answer", { text: "" })).status).toBe(400);
    expect((await app.post("questions/start", { depth: "wizard" })).status).toBe(400);
    expect((await app.get("/api/questions/7")).status).toBe(404);
    expect((await app.get("/api/questions/gigradar/7")).status).toBe(404);
    for (const [method, route] of [["GET", "/api/questions"], ["POST", "/api/questions/start"]] as const) expect((await app.noKey(method, route)).status).toBe(401);
  });

  it("takes no answer and no skip that does not say which question, or that says another one, and changes nothing", async () => {
    const home = weaver(dir, [{ kind: "project", name: "Loom board" }, { kind: "project", name: "Dye book" }]), app = await run(home);
    const { recording } = (await app.post("questions/start", { depth: "mid_career" })).json.interview;
    const all = () => read(home, (db) => JSON.stringify(["interviews", "episodes", "suggestions", "find_index"].map((table) => db.prepare(`SELECT * FROM ${table}`).all())));
    const before = all(), { turn } = (await app.get(`/api/questions/${recording}`)).json.question;
    for (const [step, body] of [["answer", { text: "It is of oak." }], ["skip", {}], ["skip-chapter", {}]] as const) {
      const none = await app.post(`questions/${step}`, body), other = await app.post(`questions/${step}`, { ...body, turn: turn + 2 });
      expect(none).toMatchObject({ status: 400, json: { error: { message: expect.stringMatching(/turn/) } } });
      expect(other).toMatchObject({ status: 409, json: { error: { message: expect.stringMatching(/^Another question waits now. Look at it first/) } } });
      expect(all(), step).toBe(before);
    }
    expect((await app.post("questions/skip", { turn })).status).toBe(200);
    expect(all()).not.toBe(before);
  });

  it("says so when no interview is going", async () => {
    const app = await run(weaver(dir));
    const nothing = await app.say("answer", { text: "Hello." });
    expect(nothing.status).toBe(404);
    expect(nothing.json.error.message).toMatch(/No interview is going/);
  });
});
