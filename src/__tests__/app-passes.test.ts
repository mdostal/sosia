// Routes for automatic acceptance (stories rt-27b & rt-28a):
// - "Not yet" on every write door while shut (PASSES_OPEN stays false)
// - All 5 security/route cases on every route (401 no key, paired device, 401 removed device, 409 mirror / 200 GET mirror, 413 body > 4096)
// - Full grouped overview, pagination of 50, press on undone lines, oneSourceNow, held hiding, look wideWouldAdd & countsByKind,
//   stepped undo (line / job / pass / all / limit / press) and again with leftOut.
// Every person, firm and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { frontDoorStandIn } from "./front-door-stand-in.ts";
import * as autoAccept from "../auto-accept.ts";
import { PASSES_OPEN } from "../auto-accept.ts";
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { holdEvidence } from "../held.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { BusyError } from "../lock.ts";
import { holdPaper } from "../paper-hold.ts";
import { addDocument, refuse, sayYesToFact, suggest, write, type Change } from "../record.ts";

const HOST = "example-passes.example.test";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-passes-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Sent {
  key?: string;
  body?: unknown;
}

async function started(opts: { mode?: "own" | "mirror"; passesOpen?: boolean; seed?: boolean; clean?: boolean } = {}) {
  const mode = opts.mode ?? "own";
  const seed = opts.seed ?? true;
  const home = path.join(dir, "twin");
  if (opts.clean) {
    fs.mkdirSync(home, { recursive: true });
    const db = createTwin(twinDbPath(home), mode);
    db.close();
  } else {
    makeDemo({ home, mode });
  }
  if (mode === "own" && seed) {
    for (const name of ["first", "second"]) {
      const passage = `Ferries Lead at Gullwing Ferries, says ${name}.`;
      const { link } = addDocument(home, { name: `${name}.txt`, text: passage });
      suggest(home, { source: link, change: { do: "fact", kind: "role", name: "Ferries Lead", employer: "Gullwing Ferries" }, passage });
    }
  }
  const session = new Session();
  const door = frontDoorStandIn(path.join(dir, "local-names"));
  server = await startServer({
    home,
    demoHome: path.join(dir, "demo"),
    session,
    ...door.options,
    ...(opts.passesOpen ? { passesOpen: true } : {}),
  });
  const port = server.port;
  const asker = (host: string, scheme: string) => (method: string, route: string, sent: Sent = {}) =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const payload = sent.body === undefined ? undefined : JSON.stringify(sent.body);
      const headers = {
        host,
        origin: `${scheme}://${host}`,
        ...(host === HOST ? door.vouch() : {}),
        ...(sent.key ? { authorization: `Bearer ${sent.key}` } : {}),
        ...(payload === undefined ? {} : { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) }),
      };
      const req = http.request({ host: "127.0.0.1", port, method, path: route, headers, agent: false }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(body) }));
      });
      req.on("error", reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  return { home, key: session.key, here: asker(`127.0.0.1:${port}`, "http"), there: asker(HOST, "https") };
}

describe("automatic acceptance routes when passes are open (PASSES_OPEN = true)", () => {
  it("keeps PASSES_OPEN true, answers POST /api/auto/run with a pass, and never returns 'Not yet'", async () => {
    expect(PASSES_OPEN).toBe(true);
    const app = await started();
    const ran = await app.here("POST", "/api/auto/run", { key: app.key, body: {} });
    expect(ran.status).toBe(200);
    expect(ran.json).toMatchObject({ pass: 1, level: "careful", taken: 1, stopped: false });
    expect(JSON.stringify(ran.json)).not.toContain("Not yet");
    expect(JSON.stringify(ran.json).toLowerCase()).not.toContain("round");

    const notice = await app.here("POST", "/api/auto/notice", { key: app.key, body: { pass: 1 } });
    expect(notice.status).toBe(200);
    expect(notice.json).toEqual({ ok: true, pass: 1 });
  });

  it("answers GET /api/auto with default on at careful and writes nothing", async () => {
    const app = await started();
    const before = fs.readFileSync(twinDbPath(app.home));
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({
      enabled: true,
      level: "careful",
      open: true,
      passes: [],
      lines: [],
      next: null,
      disputedCount: 0,
      totalLines: 0,
      totalInUse: 0,
      totalPasses: 0,
      offSince: null,
      notice: null,
    });
    expect(JSON.stringify(res.json).toLowerCase()).not.toContain("round");
    expect(fs.readFileSync(twinDbPath(app.home)).equals(before)).toBe(true);
  });

  it("rejects round on undo, and a rating without its line", async () => {
    const app = await started();
    expect((await app.here("POST", "/api/auto/undo", { key: app.key, body: { round: 1 } })).status).toBe(400);
    expect((await app.here("POST", "/api/auto/rate", { key: app.key, body: { line: 1 } })).status).toBe(400);
  });
});

describe("all ten automatic acceptance routes: the five route cases", () => {
  const ALL_ROUTES = [
    ["GET", "/api/auto", undefined],
    ["POST", "/api/auto/look", {}],
    ["POST", "/api/auto/set", { enabled: true }],
    ["POST", "/api/auto/run", {}],
    ["POST", "/api/auto/undo", { all: true }],
    ["POST", "/api/auto/again", { pass: 1 }],
    ["GET", "/api/auto/judge", undefined],
    ["POST", "/api/auto/rate", { id: 1, rating: "not_sure" }],
    ["POST", "/api/auto/rate/back", { id: 1 }],
    ["POST", "/api/auto/notice", { pass: 1 }],
  ] as const;

  it("returns 401 with no key on every route", async () => {
    const app = await started({ passesOpen: true });
    for (const [method, route, body] of ALL_ROUTES) {
      expect((await app.here(method, route, body === undefined ? {} : { body })).status, `${method} ${route}`).toBe(401);
    }
  });

  it("answers a paired device on every route, and 401 once that device is removed", async () => {
    const app = await started({ passesOpen: true });
    const { key } = app;
    expect((await app.here("POST", "/api/devices/enable", { key })).status).toBe(200);
    const { code } = (await app.here("POST", "/api/devices/code", { key })).json;
    const paired = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json;

    for (const [method, route, body] of ALL_ROUTES) {
      const answered = await app.there(method, route, { key: paired.key, ...(body === undefined ? {} : { body }) });
      expect(answered.status, `${method} ${route}`).toBe(200);
    }

    expect((await app.here("DELETE", `/api/devices/${paired.device.id}`, { key })).status).toBe(200);
    for (const [method, route, body] of ALL_ROUTES) {
      const denied = await app.there(method, route, { key: paired.key, ...(body === undefined ? {} : { body }) });
      expect(denied.status, `${method} ${route}`).toBe(401);
    }
  });

  it("opens GET /api/auto read-only on a copy of GigRadar and returns 409 mirror on all write/look POST routes", async () => {
    const app = await started({ mode: "mirror" });
    const readRes = await app.here("GET", "/api/auto", { key: app.key });
    expect(readRes.status).toBe(200);
    expect(readRes.json.passes).toEqual([]);

    for (const [, route, body] of ALL_ROUTES.filter(([m]) => m === "POST")) {
      const res = await app.here("POST", route, { key: app.key, body });
      expect(res.status, route).toBe(409);
      expect(res.json.error.code, route).toBe("mirror");
    }
  });

  it("returns 413 for a body over 4096 bytes on every POST route", async () => {
    const app = await started({ passesOpen: true });
    const big = { extra: "a".repeat(4096) };
    for (const [, route] of ALL_ROUTES.filter(([m]) => m === "POST")) {
      expect((await app.here("POST", route, { key: app.key, body: big })).status, route).toBe(413);
    }
  });

  it("takes only the body it names", async () => {
    const app = await started({ passesOpen: true });
    const res = await app.here("POST", "/api/auto/look", { key: app.key, body: { round: 1 } });
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe("bad_request");

    const noticeExtra = await app.here("POST", "/api/auto/notice", { key: app.key, body: { pass: 1, extra: true } });
    expect(noticeExtra.status).toBe(400);
    expect(noticeExtra.json.error.code).toBe("bad_request");
  });
});

describe("judging over the routes (rt-86)", () => {
  it("deals no hand under five lines, rates, says why a line stays, and takes it back", async () => {
    const app = await started();
    await app.here("POST", "/api/auto/run", { key: app.key, body: {} });
    expect((await app.here("GET", "/api/auto/judge", { key: app.key })).json).toEqual({ lines: [], rated: 0, right: 0, open: 1, careful: false });
    const rate = (body: unknown) => app.here("POST", "/api/auto/rate", { key: app.key, body });
    const log = async () => (await app.here("GET", "/api/auto", { key: app.key })).json.lines[0];
    expect((await rate({ id: 1, rating: "wrong", reason: "doubled" })).json).toEqual({ rating: "wrong" });
    expect(await log()).toMatchObject({ state: "undone", rating: "wrong", name: "Ferries Lead" });
    expect((await app.here("POST", "/api/auto/rate/back", { key: app.key, body: { id: 1 } })).json).toEqual({ left: 0 });
    expect(await log()).toMatchObject({ state: "active", rating: null });
    sayYesToFact(app.home, Number((await log()).link.split("/")[1]));
    expect((await rate({ id: 1, rating: "wrong" })).json).toEqual({ rating: "wrong", kept: "confirmed by the owner" });
    expect((await rate({ id: 1, rating: "right" })).json).toEqual({ rating: "right" });
  });
  it("says how the other cards of the hand stand after each answer and each undo", async () => {
    const app = await started();
    const quay: Change = { do: "fact", kind: "employer", name: "Saltmarsh Quay" }, job: Change = { do: "fact", kind: "role", name: "Rope Lead", employer: "Saltmarsh Quay" };
    const skill: Change = { do: "fact", kind: "skill", name: "Splicing" }, tie = { do: "tie", kind: "skill", name: "Splicing", to: { kind: "role", name: "Rope Lead", employer: "Saltmarsh Quay" } } as Change;
    for (const who of ["One", "Two"]) {
      const said: Array<[Change, string]> = [[quay, `${who}: Saltmarsh Quay.`], [job, `${who}: Rope Lead at Saltmarsh Quay.`], [skill, `${who}: Splicing.`], [tie, `${who}: Splicing as Rope Lead at Saltmarsh Quay.`]];
      const { link } = addDocument(app.home, { name: `${who}.txt`, text: said.map(([, words]) => words).join("\n") });
      for (const [change, passage] of said) suggest(app.home, { source: link, change, passage });
    }
    await app.here("POST", "/api/auto/run", { key: app.key, body: {} });
    const { lines } = (await app.here("GET", "/api/auto/judge", { key: app.key })).json as { lines: Array<{ id: number; kind: string; name: string; under: number; keeps: string | null }> };
    const by = (kind: string, name?: string) => lines.find((one) => one.kind === kind && (!name || one.name === name))!;
    const at = by("employer", "Saltmarsh Quay"), role = by("role", "Rope Lead"), splicing = by("skill"), tied = by("tie");
    expect([at, role, splicing, tied].map((one) => [one.under, one.keeps])).toEqual([[2, null], [1, null], [1, null], [0, null]]);
    const post = async (route: string, body: object) => (await app.here("POST", `/api/auto/${route}`, { key: app.key, body })).json;
    const rest = [at.id, role.id, splicing.id, tied.id];

    // Their yes to the tie keeps what it rests on.
    expect(await post("rate", { id: tied.id, rating: "right", rest })).toEqual({
      rating: "right",
      rest: [at, role, splicing].map(({ id }) => ({ id, under: expect.any(Number), keeps: "something under it is confirmed by the owner" })),
    });
    const fresh = [[at.id, 2], [role.id, 1], [splicing.id, 1], [tied.id, 0]].map(([id, under]) => ({ id, under, keeps: null }));
    expect(await post("rate/back", { id: tied.id, rest })).toEqual({ left: 0, rest: fresh });
    // What went out with a wrong one is no card any more, and is one again after the undo.
    const wrong = await post("rate", { id: role.id, rating: "wrong", rest: [at.id, splicing.id, tied.id] });
    expect(wrong).toEqual({ rating: "wrong", also: [tied.id], under: 1, rest: [{ id: at.id, under: 0, keeps: null }, { id: splicing.id, under: 0, keeps: null }] });
    expect(await post("rate/back", { id: role.id, rest })).toEqual({ left: 0, rest: fresh });
    expect((await app.here("POST", "/api/auto/rate", { key: app.key, body: { id: tied.id, rating: "right", rest: ["x"] } })).status).toBe(400);
  });
  it("refuses what it does not know, and says that nothing was changed", async () => {
    const app = await started();
    await app.here("POST", "/api/auto/run", { key: app.key, body: {} });
    for (const body of [{ id: 1 }, { id: 0, rating: "right" }, { id: 1, rating: "good" }, { id: 1, rating: "right", reason: "other" }, { id: 1, rating: "wrong", reason: "a word" }, { id: 1, rating: "right", extra: 1 }]) {
      expect((await app.here("POST", "/api/auto/rate", { key: app.key, body })).status, JSON.stringify(body)).toBe(400);
    }
    expect((await app.here("POST", "/api/auto/rate", { key: app.key, body: { id: 77, rating: "right" } })).status).toBe(404);
    expect((await app.here("POST", "/api/auto/rate/back", { key: app.key, body: { id: 77 } })).status).toBe(404);
    await app.here("POST", "/api/auto/undo", { key: app.key, body: { line: 1 } });
    const gone = await app.here("POST", "/api/auto/rate", { key: app.key, body: { id: 1, rating: "right" } });
    expect([gone.status, gone.json.error.code, gone.json.error.message]).toEqual([409, "not_in_use", "It is no longer in use. Nothing was changed."]);
  });
  it("answers 409 no_twin before there is a twin", async () => {
    const app = await started();
    fs.rmSync(app.home, { recursive: true, force: true });
    for (const [method, route, body] of [["GET", "/api/auto/judge", undefined], ["POST", "/api/auto/rate", { id: 1, rating: "right" }], ["POST", "/api/auto/rate/back", { id: 1 }]] as const) {
      const res = await app.here(method, route, { key: app.key, ...(body ? { body } : {}) });
      expect([res.status, res.json.error.code], route).toEqual([409, "no_twin"]);
    }
  });
});

describe("complete automatic acceptance routes (open in tests while PASSES_OPEN stays false)", () => {
  it("POST /api/auto/look returns countsByKind, wideWouldAdd, and up to 3 non-held examples", async () => {
    const app = await started({ passesOpen: true });
    // One single-source line naming both employer and role -> wide adds 1 over careful.
    const onePassage = "Deck Master at Gullwing Ferries from 2021 to 2023.";
    const { link: oneLink } = addDocument(app.home, { name: "single.txt", text: onePassage });
    suggest(app.home, {
      source: oneLink,
      change: { do: "fact", kind: "role", name: "Deck Master", employer: "Gullwing Ferries", from: "2021", to: "2023" },
      passage: onePassage,
    });
    // One held paper line -> excluded from examples and counts.take.
    const heldPassage = "Secret Pilot at Gullwing Ferries from 2022 to 2024.";
    const heldDoc = addDocument(app.home, { name: "private-note.txt", text: heldPassage });
    suggest(app.home, {
      source: heldDoc.link,
      change: { do: "fact", kind: "role", name: "Secret Pilot", employer: "Gullwing Ferries" },
      passage: heldPassage,
    });
    holdPaper(app.home, heldDoc.id);

    const look = await app.here("POST", "/api/auto/look", { key: app.key, body: { level: "careful" } });
    expect(look.status).toBe(200);
    expect(look.json.counts.take).toBe(1);
    expect(look.json.countsByKind).toEqual({ role: 1 });
    expect(look.json.wideWouldAdd).toBe(1);
    expect(look.json.examples).toHaveLength(1);
    expect(JSON.stringify(look.json)).not.toContain("Secret Pilot");
  });

  it("groups GET /api/auto by pass and job, paginates 50 lines, carries press on undone, flags oneSourceNow, and hides held names", async () => {
    const app = await started({ passesOpen: true, seed: false });
    const larkspurA = Array.from({ length: 55 }, (_, i) => `Map Layer ${String(i + 1).padStart(2, "0")} at Larkspur Maps.`).join("\n");
    const larkspurB = Array.from({ length: 55 }, (_, i) => `Map Layer ${String(i + 1).padStart(2, "0")} built at Larkspur Maps.`).join("\n");
    const corriganA = "Press Tool 1 at Corrigan Print.\nPress Tool 2 at Corrigan Print.\nLead Cartographer at Larkspur Maps.";
    const corriganC = "Press Tool 1 used at Corrigan Print.\nPress Tool 2 used at Corrigan Print.";
    const d1 = addDocument(app.home, { name: "cv-a.txt", text: `${larkspurA}\n${corriganA}` });
    const d2 = addDocument(app.home, { name: "cv-b.txt", text: `${larkspurB}\nNot Lead Cartographer.` });
    const d3 = addDocument(app.home, { name: "cv-c.txt", text: corriganC });

    // Create 55 two-source lines at Larkspur Maps + 2 at Corrigan Print so pagination (>50) is exercised.
    for (let i = 1; i <= 55; i++) {
      const name = `Map Layer ${String(i).padStart(2, "0")}`;
      const change = { do: "fact" as const, kind: "project" as const, name, employer: "Larkspur Maps", from: "2020", to: "2022" };
      expect(suggest(app.home, { source: `${d1.link}#line=${i}`, change, passage: `${name} at Larkspur Maps.` })).toBe("added");
      expect(suggest(app.home, { source: `${d2.link}#line=${i}`, change, passage: `${name} built at Larkspur Maps.` })).toBe("added");
    }
    for (let i = 1; i <= 2; i++) {
      const name = `Press Tool ${i}`;
      const change = { do: "fact" as const, kind: "project" as const, name, employer: "Corrigan Print" };
      expect(suggest(app.home, { source: `${d1.link}#line=${55 + i}`, change, passage: `${name} at Corrigan Print.` })).toBe("added");
      expect(suggest(app.home, { source: `${d3.link}#line=${i}`, change, passage: `${name} used at Corrigan Print.` })).toBe("added");
    }
    // Also add one disputed waiting pair (sources disagree) -> disputedCount >= 1.
    expect(
      suggest(app.home, {
        source: `${d1.link}#line=58`,
        change: { do: "fact", kind: "role", name: "Lead Cartographer", employer: "Larkspur Maps", from: "2018" },
        passage: "Lead Cartographer at Larkspur Maps.",
      }),
    ).toBe("added");
    expect(
      suggest(app.home, {
        source: `${d2.link}#line=56`,
        change: { do: "evidence", kind: "role", name: "Lead Cartographer", stance: "denies" },
        passage: "Not Lead Cartographer.",
      }),
    ).toBe("added");

    // Run pass 1 with limit: 57
    const ran = await app.here("POST", "/api/auto/run", { key: app.key, body: { level: "careful", limit: 60 } });
    expect(ran.status).toBe(200);
    expect(ran.json.taken).toBe(57);

    // Page 1 of GET /api/auto has 50 lines + next cursor, grouped jobs on pass 1, disputedCount >= 1, and sourcesList
    const page1 = await app.here("GET", "/api/auto", { key: app.key });
    expect(page1.status).toBe(200);
    expect(page1.json.passes).toHaveLength(1);
    expect(page1.json.passes[0].jobs.map((j: any) => [j.name, j.count])).toEqual([
      ["Larkspur Maps", 55],
      ["Corrigan Print", 2],
    ]);
    expect(page1.json.lines).toHaveLength(50);
    expect(page1.json.next).toBeTypeOf("number");
    expect(page1.json.disputedCount).toBeGreaterThanOrEqual(1);
    expect(page1.json.lines[0].sourcesList.length).toBeGreaterThanOrEqual(1);
    expect(page1.json.lines[0].sourcesList[0].link).toMatch(/^sosia:document\/\d+/);

    // Page 2 fetches remaining 7 lines
    const page2 = await app.here("GET", `/api/auto?before=${page1.json.next}`, { key: app.key });
    expect(page2.status).toBe(200);
    expect(page2.json.lines).toHaveLength(7);
    expect(page2.json.next).toBeNull();

    // Hold d3 -> Corrigan Print active lines now rest on one source (d1 only) -> oneSourceNow = true!
    holdPaper(app.home, d3.id);
    const corriganJob = page1.json.passes[0].jobs.find((j: any) => j.name === "Corrigan Print");
    const afterHold = await app.here("GET", `/api/auto?pass=1&job=${encodeURIComponent(corriganJob.key)}`, { key: app.key });
    expect(afterHold.status).toBe(200);
    expect(afterHold.json.lines).toHaveLength(2);
    expect(afterHold.json.lines.every((l: any) => l.oneSourceNow === true)).toBe(true);

    // Undo one Corrigan Print line (while d3 is held) -> undone line has press, and its name & sources are hidden (null / [])!
    const lineToUndo = afterHold.json.lines[0];
    const undoneOne = await app.here("POST", "/api/auto/undo", { key: app.key, body: { line: lineToUndo.id } });
    expect(undoneOne.status).toBe(200);
    expect(undoneOne.json.undone).toEqual([lineToUndo.id]);
    expect(undoneOne.json.press).toMatch(/^p_/);

    const afterUndoHeld = await app.here("GET", "/api/auto?pass=1&job=p1:none", { key: app.key });
    const hiddenLine = afterUndoHeld.json.lines.find((l: any) => l.id === lineToUndo.id);
    expect(hiddenLine).toMatchObject({
      id: lineToUndo.id,
      state: "undone",
      name: null,
      employer: null,
      when: null,
      sourcesList: [],
      press: undoneOne.json.press,
    });
    expect(JSON.stringify(hiddenLine)).not.toContain("Press Tool");
    expect(JSON.stringify(hiddenLine)).not.toContain("cv-c.txt");
  });

  it("supports stepped undo with limit & press, job undo with kept-yes, and again with leftOut reasons", async () => {
    const app = await started({ passesOpen: true, seed: false });
    const names = ["Deck Lead", "Berth Planner", "Tide Watcher", "Signal Keeper", "Harbour Guide"];
    const d1 = addDocument(app.home, {
      name: "notes-1.txt",
      text: names.map((n) => `${n} at Gullwing Ferries.`).join("\n"),
    });
    const d2 = addDocument(app.home, {
      name: "notes-2.txt",
      text: names.map((n) => `${n} at Gullwing Ferries (2).`).join("\n"),
    });
    const dHeld = addDocument(app.home, {
      name: "notes-held.txt",
      text: "Signal Keeper at Gullwing Ferries (2).",
    });

    for (let i = 0; i < names.length; i++) {
      const name = names[i]!;
      const from = String(2016 + i);
      const to = String(2017 + i);
      const change = { do: "fact" as const, kind: "role" as const, name, employer: "Gullwing Ferries", from, to };
      expect(suggest(app.home, { source: `${d1.link}#line=${i + 1}`, change, passage: `${name} at Gullwing Ferries.` })).toBe("added");
      const secondDoc = name === "Signal Keeper" ? dHeld : d2;
      const secondLine = name === "Signal Keeper" ? 1 : i + 1;
      expect(suggest(app.home, { source: `${secondDoc.link}#line=${secondLine}`, change, passage: `${name} at Gullwing Ferries (2).` })).toBe("added");
    }

    const ran = await app.here("POST", "/api/auto/run", { key: app.key, body: { level: "careful" } });
    expect(ran.status).toBe(200);
    expect(ran.json.taken).toBe(5);

    // Owner says yes to "Deck Lead" -> undo must keep it and report why.
    const log1 = await app.here("GET", "/api/auto", { key: app.key });
    const deckLine = log1.json.lines.find((l: any) => l.name === "Deck Lead");
    const deckFactId = Number(deckLine.link.slice("sosia:fact/".length));
    sayYesToFact(app.home, deckFactId);

    // Stepped undo: first 2 lines with limit: 2 -> stopped: true, left > 0
    const step1 = await app.here("POST", "/api/auto/undo", { key: app.key, body: { all: true, limit: 2 } });
    expect(step1.status).toBe(200);
    expect(step1.json.stopped).toBe(true);
    expect(step1.json.left).toBe(3);

    // Resume stepped undo with same press and limit: 5 -> finishes rest, keeps Deck Lead
    const step2 = await app.here("POST", "/api/auto/undo", { key: app.key, body: { all: true, limit: 5, press: step1.json.press } });
    expect(step2.status).toBe(200);
    expect(step2.json.stopped).toBe(false);
    expect(step2.json.left).toBe(0);
    expect(step2.json.kept).toEqual([expect.objectContaining({ id: deckLine.id, name: "Deck Lead" })]);

    // Hold dHeld (used by Signal Keeper) and refuse one suggestion of Tide Watcher
    holdPaper(app.home, dHeld.id);
    const db = openTwin(app.home);
    const tideSugId = (
      db.prepare("SELECT id FROM suggestions WHERE state = 'waiting' AND what LIKE '%Tide Watcher%' LIMIT 1").get() as { id: number }
    ).id;
    db.close();
    refuse(app.home, [tideSugId]);

    // Take in again by the shared press -> 2 come back (Harbour Guide, Berth Planner), 2 left out (held + refused)
    const again = await app.here("POST", "/api/auto/again", { key: app.key, body: { press: step2.json.press } });
    expect(again.status).toBe(200);
    expect(again.json.taken).toBe(2);
    expect(again.json.leftOut).toEqual(
      expect.arrayContaining([
        { name: null, why: "held" },
        { name: "Tide Watcher", why: "refused" },
      ]),
    );
    expect(JSON.stringify(again.json)).not.toContain("Signal Keeper");
  });

  it("sets offSince when automatic acceptance is turned off and clears it when turned back on", async () => {
    const app = await started({ passesOpen: true });
    const offRes = await app.here("POST", "/api/auto/set", { key: app.key, body: { enabled: false } });
    expect(offRes.status).toBe(200);
    expect(offRes.json.enabled).toBe(false);
    const logOff = await app.here("GET", "/api/auto", { key: app.key });
    expect(logOff.json.enabled).toBe(false);
    expect(logOff.json.offSince).toBeTruthy();

    const onRes = await app.here("POST", "/api/auto/set", { key: app.key, body: { enabled: true } });
    expect(onRes.status).toBe(200);
    expect(onRes.json.enabled).toBe(true);
    const logOn = await app.here("GET", "/api/auto", { key: app.key });
    expect(logOn.json.offSince).toBeNull();
  });

  it("hides piece_copy, quoting held_evidence, and set-aside passages from GET /api/auto on a mixed active line", async () => {
    const app = await started({ passesOpen: true, seed: false });
    const d1 = addDocument(app.home, { name: "free-a.txt", text: "Glaze Rack built at Quill Kilns." });
    const d2 = addDocument(app.home, { name: "free-b.txt", text: "Glaze Rack maintained at Quill Kilns." });
    const secretLine = "Confidential clinic note about amberglaze treatment on every second bowl.";
    const heldDoc = addDocument(app.home, { name: "private-clinic.txt", text: secretLine });
    const change = { do: "fact" as const, kind: "project" as const, name: "Glaze Rack", employer: "Quill Kilns" };
    expect(suggest(app.home, { source: `${d1.link}#line=1`, change, passage: "Glaze Rack built at Quill Kilns." })).toBe("added");
    expect(suggest(app.home, { source: `${d2.link}#line=1`, change, passage: "Glaze Rack maintained at Quill Kilns." })).toBe("added");

    const ran = await app.here("POST", "/api/auto/run", { key: app.key, body: { level: "careful" } });
    expect(ran.status).toBe(200);
    expect(ran.json.taken).toBe(1);

    const before = await app.here("GET", "/api/auto", { key: app.key });
    const line = before.json.lines.find((l: any) => l.name === "Glaze Rack");
    const nodeId = Number(line.link.slice("sosia:fact/".length));

    write(app.home, (db) => {
      // Written after the papers came: a letter from before them could not quote them (`couldQuote`).
      const on = { db, now: new Date().toISOString() };
      const origHeld = addCareerEvidence({ nodeId }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "Held original HELD_COPY_SECRET" }, on);
      const copied = addCareerEvidence({ nodeId }, { sourceKind: "document", source: `${d1.link}#line=1`, passage: "Copied passage HELD_COPY_SECRET" }, on);
      db.prepare("INSERT INTO piece_copy (copy_id, original_id) VALUES (?, ?)").run(copied.id, origHeld.id);
      addCareerEvidence({ nodeId }, { sourceKind: "document", source: "letter", passage: `Quoted here: ${secretLine}` }, on);
      const setAsideEv = addCareerEvidence({ nodeId }, { sourceKind: "document", source: `${d2.link}#line=1`, passage: "Retired passage SET_ASIDE_SECRET" }, on);
      db.prepare("INSERT OR IGNORE INTO evidence_set_aside (evidence_id, suggestion_id, at) VALUES (?, 1, ?)").run(setAsideEv.id, "2026-07-01T10:00:00.000Z");
    });
    holdPaper(app.home, heldDoc.id);
    write(app.home, (db) => {
      holdEvidence(db);
    });

    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    const mixedLine = res.json.lines.find((l: any) => l.name === "Glaze Rack");
    expect(mixedLine).toBeTruthy();
    expect(mixedLine.sourcesList.length).toBeGreaterThanOrEqual(2);
    const serialized = JSON.stringify(res.json);
    expect(serialized).not.toContain("HELD_COPY_SECRET");
    expect(serialized).not.toContain("amberglaze");
    expect(serialized).not.toContain("SET_ASIDE_SECRET");
  });

  it("advances stepped POST /api/auto/undo past >= limit kept lines without looping or duplicating kept receipts", async () => {
    const app = await started({ passesOpen: true, seed: false });
    const names = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"];
    const d1 = addDocument(app.home, { name: "step-1.txt", text: names.map((n) => `${n} at Gullwing Ferries.`).join("\n") });
    const d2 = addDocument(app.home, { name: "step-2.txt", text: names.map((n) => `${n} confirmed at Gullwing Ferries.`).join("\n") });
    for (let i = 0; i < names.length; i++) {
      const name = names[i]!;
      const change = { do: "fact" as const, kind: "project" as const, name, employer: "Gullwing Ferries" };
      expect(suggest(app.home, { source: `${d1.link}#line=${i + 1}`, change, passage: `${name} at Gullwing Ferries.` })).toBe("added");
      expect(suggest(app.home, { source: `${d2.link}#line=${i + 1}`, change, passage: `${name} confirmed at Gullwing Ferries.` })).toBe("added");
    }

    const ran = await app.here("POST", "/api/auto/run", { key: app.key, body: { level: "careful" } });
    expect(ran.status).toBe(200);
    expect(ran.json.taken).toBe(6);

    // Confirm the 3 newest lines (front of orderedPrimary because chosen orders id DESC).
    const log = await app.here("GET", "/api/auto", { key: app.key });
    const newestThree = log.json.lines.slice(0, 3);
    for (const line of newestThree) {
      sayYesToFact(app.home, Number(line.link.slice("sosia:fact/".length)));
    }

    let press: string | undefined;
    const lefts: number[] = [];
    const keptIds: number[] = [];
    const undoneIds: number[] = [];
    let steps = 0;
    for (;;) {
      steps += 1;
      expect(steps).toBeLessThanOrEqual(10);
      const res = await app.here("POST", "/api/auto/undo", {
        key: app.key,
        body: { all: true, limit: 2, ...(press ? { press } : {}) },
      });
      expect(res.status).toBe(200);
      press = res.json.press;
      lefts.push(res.json.left);
      keptIds.push(...res.json.kept.map((k: any) => k.id));
      undoneIds.push(...res.json.undone);
      if (res.json.left === 0) {
        expect(res.json.stopped).toBe(false);
        break;
      }
      expect(res.json.stopped).toBe(true);
    }

    expect(lefts).toEqual([4, 2, 0]);
    expect(keptIds).toHaveLength(3);
    expect(new Set(keptIds).size).toBe(3);
    expect(undoneIds).toHaveLength(3);

    const again = await app.here("POST", "/api/auto/again", { key: app.key, body: { press } });
    expect(again.status).toBe(200);
    expect(again.json.taken).toBe(3);
    expect(again.json.leftOut).toEqual([]);
  });

  it("omits source passages when a line's employer node is held, and counts disputes accurately past 500 waiting rows", async () => {
    const app = await started({ passesOpen: true, seed: false });
    const empDoc = addDocument(app.home, { name: "emp-hold.txt", text: "Marlo Quill worked at HiddenDock Ltd." });
    const p1 = addDocument(app.home, { name: "role-a.txt", text: "Harbour Engineer at HiddenDock Ltd." });
    const p2 = addDocument(app.home, { name: "role-b.txt", text: "Served as Harbour Engineer at HiddenDock Ltd." });
    write(app.home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "HiddenDock Ltd", confirmationState: "proposed" }, { db, now: "2026-06-01T00:00:00.000Z" });
      addCareerEvidence({ nodeId: emp.id }, { sourceKind: "document", source: `${empDoc.link}#line=1`, passage: "Marlo Quill worked at HiddenDock Ltd." }, { db, now: "2026-06-01T00:00:00.000Z" });
      indexFacts(db);
    });
    expect(suggest(app.home, { source: `${p1.link}#line=1`, change: { do: "fact", kind: "role", name: "Harbour Engineer", employer: "HiddenDock Ltd" }, passage: "Harbour Engineer at HiddenDock Ltd." })).toBe("added");
    expect(suggest(app.home, { source: `${p2.link}#line=1`, change: { do: "fact", kind: "role", name: "Harbour Engineer", employer: "HiddenDock Ltd" }, passage: "Served as Harbour Engineer at HiddenDock Ltd." })).toBe("added");

    const ran = await app.here("POST", "/api/auto/run", { key: app.key, body: { level: "careful" } });
    expect(ran.status).toBe(200);
    expect(ran.json.taken).toBe(1);

    holdPaper(app.home, empDoc.id);
    const heldLog = await app.here("GET", "/api/auto", { key: app.key });
    expect(heldLog.status).toBe(200);
    expect(heldLog.json.lines[0]).toMatchObject({ name: "Harbour Engineer", employer: null });
    expect(heldLog.json.lines[0].sourcesList.length).toBe(2);
    expect(heldLog.json.lines[0].sourcesList.every((s: any) => s.passage === "")).toBe(true);
    expect(JSON.stringify(heldLog.json)).not.toContain("HiddenDock");

    // Seed >500 clean waiting rows -> fast path returns disputedCount = 0; adding a conflicting role title flips it to >= 1.
    const bulkDoc = addDocument(app.home, { name: "bulk-a.txt", text: "Bulk projects at QuayWorks.\nPort Planner at QuayWorks (2021-2023)." });
    const bulkDoc2 = addDocument(app.home, { name: "bulk-b.txt", text: "Dock Architect at QuayWorks (2021-2023)." });
    write(app.home, (db) => {
      const ins = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, state, made_at) VALUES (?, ?, ?, ?, 'waiting', ?)");
      for (let i = 0; i < 520; i++) {
        ins.run(`${bulkDoc.link}#line=1`, JSON.stringify({ do: "fact", kind: "project", name: `Bulk Project ${i}`, employer: "QuayWorks", from: "2022" }), `Bulk Project ${i}`, `bulk-${i}`, "2026-06-01T00:00:00.000Z");
      }
    });
    const cleanBulk = await app.here("GET", "/api/auto", { key: app.key });
    expect(cleanBulk.status).toBe(200);
    expect(cleanBulk.json.disputedCount).toBe(0);

    expect(suggest(app.home, { source: `${bulkDoc.link}#line=1`, change: { do: "fact", kind: "role", name: "Port Planner", employer: "QuayWorks", from: "2021", to: "2023" }, passage: "Port Planner at QuayWorks (2021-2023)." })).toBe("added");
    expect(suggest(app.home, { source: `${bulkDoc2.link}#line=1`, change: { do: "fact", kind: "role", name: "Dock Architect", employer: "QuayWorks", from: "2021", to: "2023" }, passage: "Dock Architect at QuayWorks (2021-2023)." })).toBe("added");

    const disputedBulk = await app.here("GET", "/api/auto", { key: app.key });
    expect(disputedBulk.status).toBe(200);
    expect(disputedBulk.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  const seedBulkWaiting = (home: string, docLink: string) => {
    write(home, (db) => {
      const ins = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, state, made_at) VALUES (?, ?, ?, ?, 'waiting', ?)");
      for (let i = 0; i < 520; i++) {
        ins.run(`${docLink}#line=1`, JSON.stringify({ do: "fact", kind: "project", name: `Bulk Line ${i}`, employer: "North Pier", from: "2022" }), `Bulk Line ${i}`, `b-${i}`, "2026-06-01T00:00:00.000Z");
      }
    });
  };

  it("counts disputedCount past 500 waiting rows for a 3-title one_name bridge on a clean twin", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const d1 = addDocument(app.home, { name: "b1.txt", text: "Bulk Line.\nSoftware Engineer at North Pier.\nPrincipal Engineer at North Pier." });
    const d2 = addDocument(app.home, { name: "b2.txt", text: "Software Engineer at North Pier (2)." });
    const d3 = addDocument(app.home, { name: "b3.txt", text: "Principal Engineer at North Pier (3)." });
    const d4 = addDocument(app.home, { name: "b4.txt", text: "Engineer at North Pier (4)." });
    seedBulkWaiting(app.home, d1.link);
    // Sanity check: clean twin with only bulk waiting rows takes the fast zero-dispute path.
    const baseline = await app.here("GET", "/api/auto", { key: app.key });
    expect(baseline.status).toBe(200);
    expect(baseline.json.disputedCount).toBe(0);
    expect(suggest(app.home, { source: `${d1.link}#line=2`, change: { do: "fact", kind: "role", name: "Software Engineer", employer: "North Pier", from: "2020", to: "2022" }, passage: "Software Engineer at North Pier." })).toBe("added");
    expect(suggest(app.home, { source: `${d2.link}#line=1`, change: { do: "fact", kind: "role", name: "Software Engineer", employer: "North Pier", from: "2020", to: "2022" }, passage: "Software Engineer at North Pier (2)." })).toBe("added");
    expect(suggest(app.home, { source: `${d1.link}#line=3`, change: { do: "fact", kind: "role", name: "Principal Engineer", employer: "North Pier", from: "2020", to: "2022" }, passage: "Principal Engineer at North Pier." })).toBe("added");
    expect(suggest(app.home, { source: `${d3.link}#line=1`, change: { do: "fact", kind: "role", name: "Principal Engineer", employer: "North Pier", from: "2020", to: "2022" }, passage: "Principal Engineer at North Pier (3)." })).toBe("added");
    expect(suggest(app.home, { source: `${d4.link}#line=1`, change: { do: "fact", kind: "role", name: "Engineer", employer: "North Pier", from: "2020", to: "2022" }, passage: "Engineer at North Pier (4)." })).toBe("added");
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("counts disputedCount past 500 waiting rows for a multi-source filed role conflicting with a waiting role on its 2nd source", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const d1 = addDocument(app.home, { name: "f1.txt", text: "Bulk Line.\nPort Planner at North Pier." });
    const d2 = addDocument(app.home, { name: "f2.txt", text: "Port Planner at North Pier.\nDock Architect at North Pier." });
    write(app.home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "North Pier", confirmationState: "owner_confirmed" }, { db, now: "2026-06-01T00:00:00.000Z" });
      const role = upsertCareerNode({ kind: "role", name: "Port Planner", validFrom: "2020", validTo: "2022", confirmationState: "proposed", attributes: { suggestionEmployer: "North Pier", suggestionEmployerId: emp.id } }, { db, now: "2026-06-01T00:00:00.000Z" });
      addCareerEvidence({ nodeId: role.id }, { sourceKind: "document", source: `${d1.link}#line=2`, passage: "Port Planner at North Pier." }, { db, now: "2026-06-01T00:00:00.000Z" });
      addCareerEvidence({ nodeId: role.id }, { sourceKind: "document", source: `${d2.link}#line=1`, passage: "Port Planner at North Pier." }, { db, now: "2026-06-01T00:00:00.000Z" });
      indexFacts(db);
    });
    seedBulkWaiting(app.home, d1.link);
    expect(suggest(app.home, { source: `${d2.link}#line=2`, change: { do: "fact", kind: "role", name: "Dock Architect", employer: "North Pier", from: "2020", to: "2022" }, passage: "Dock Architect at North Pier." })).toBe("added");
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("counts disputedCount past 500 waiting rows for an invalidated node targeted by a waiting tie", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const d1 = addDocument(app.home, { name: "inv1.txt", text: "Bulk Line.\nRust at Old Yard." });
    seedBulkWaiting(app.home, d1.link);
    expect(suggest(app.home, { source: `${d1.link}#line=2`, change: { do: "tie", kind: "skill", name: "Rust", to: { kind: "employer", name: "Old Yard" } }, passage: "Rust at Old Yard." })).toBe("added");
    write(app.home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Old Yard", confirmationState: "proposed" }, { db, now: "2026-06-01T00:00:00.000Z" });
      db.prepare("UPDATE career_nodes SET invalidated_at = ? WHERE id = ?").run("2026-06-02T00:00:00.000Z", emp.id);
      indexFacts(db);
    });
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("counts disputedCount past 500 waiting rows for an ASCII denied skill vs non-ASCII waiting suggestion", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const d1 = addDocument(app.home, { name: "uni1.txt", text: "Bulk Line.\nNot Cafe.\nCafé skill." });
    write(app.home, (db) => {
      const sk = upsertCareerNode({ kind: "skill", name: "Cafe", confirmationState: "proposed" }, { db, now: "2026-06-01T00:00:00.000Z" });
      addCareerEvidence({ nodeId: sk.id }, { sourceKind: "document", source: `${d1.link}#line=2`, passage: "Not Cafe.", stance: "denies" }, { db, now: "2026-06-01T00:00:00.000Z" });
      indexFacts(db);
    });
    seedBulkWaiting(app.home, d1.link);
    expect(suggest(app.home, { source: `${d1.link}#line=3`, change: { do: "fact", kind: "skill", name: "Café" }, passage: "Café skill." })).toBe("added");
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("counts disputedCount past 500 waiting rows for a tie with both $.employer and $.to.employer spelling conflict", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const d1 = addDocument(app.home, { name: "tie1.txt", text: "Bulk Line.\nProject Alpha for Client Beta at North Piers and North Pier." });
    seedBulkWaiting(app.home, d1.link);
    expect(
      suggest(app.home, {
        source: `${d1.link}#line=2`,
        change: { do: "tie", kind: "project", name: "Project Alpha", employer: "North Pier", to: { kind: "client", name: "Client Beta", employer: "North Piers" } },
        passage: "Project Alpha for Client Beta at North Piers and North Pier.",
      }),
    ).toBe("added");
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("counts disputedCount past 500 waiting rows when an unrelated promotion stay coexists with a conflicting one_or_two stay", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const d1 = addDocument(app.home, { name: "ms1.txt", text: "Bulk Line.\nPort Planner 2018-2019 at North Pier.\nDock Architect 2018-2019 at North Pier.\nPort Planner 2021-2023 at North Pier." });
    const d2 = addDocument(app.home, { name: "ms2.txt", text: "Dock Architect 2021-2023 at North Pier." });
    seedBulkWaiting(app.home, d1.link);
    // Earlier stay (same source d1 -> promotion) must NOT mask the later conflicting stay (d1 vs d2 -> one_or_two).
    expect(suggest(app.home, { source: `${d1.link}#line=2`, change: { do: "fact", kind: "role", name: "Port Planner", employer: "North Pier", from: "2018", to: "2019" }, passage: "Port Planner 2018-2019 at North Pier." })).toBe("added");
    expect(suggest(app.home, { source: `${d1.link}#line=3`, change: { do: "fact", kind: "role", name: "Dock Architect", employer: "North Pier", from: "2018", to: "2019" }, passage: "Dock Architect 2018-2019 at North Pier." })).toBe("added");
    expect(suggest(app.home, { source: `${d1.link}#line=4`, change: { do: "fact", kind: "role", name: "Port Planner", employer: "North Pier", from: "2021", to: "2023" }, passage: "Port Planner 2021-2023 at North Pier." })).toBe("added");
    expect(suggest(app.home, { source: `${d2.link}#line=1`, change: { do: "fact", kind: "role", name: "Dock Architect", employer: "North Pier", from: "2021", to: "2023" }, passage: "Dock Architect 2021-2023 at North Pier." })).toBe("added");
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("counts disputedCount past 500 waiting rows when two active employer nodes share an alias and core", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const d1 = addDocument(app.home, { name: "ea1.txt", text: "Bulk Line.\nWorked at North Pier.\nWorked at North Piers." });
    write(app.home, (db) => {
      const e1 = upsertCareerNode({ kind: "employer", name: "North Pier", confirmationState: "owner_confirmed" }, { db, now: "2026-06-01T00:00:00.000Z" });
      const e2 = upsertCareerNode({ kind: "employer", name: "North Piers", confirmationState: "proposed", attributes: { aliases: ["North Pier"] } }, { db, now: "2026-06-01T00:00:00.000Z" });
      addCareerEvidence({ nodeId: e1.id }, { sourceKind: "document", source: `${d1.link}#line=2`, passage: "Worked at North Pier." }, { db, now: "2026-06-01T00:00:00.000Z" });
      addCareerEvidence({ nodeId: e2.id }, { sourceKind: "document", source: `${d1.link}#line=3`, passage: "Worked at North Piers." }, { db, now: "2026-06-01T00:00:00.000Z" });
      indexFacts(db);
    });
    seedBulkWaiting(app.home, d1.link);
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("counts disputedCount past 500 waiting rows for sub-year disjoint stays sharing a year", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const d1 = addDocument(app.home, { name: "sy1.txt", text: "Bulk Line.\nPort Planner Jan-May 2021.\nDock Architect Jan-May 2021.\nPort Planner Jul-Dec 2021." });
    const d2 = addDocument(app.home, { name: "sy2.txt", text: "Dock Architect Jul-Dec 2021." });
    seedBulkWaiting(app.home, d1.link);
    expect(suggest(app.home, { source: `${d1.link}#line=2`, change: { do: "fact", kind: "role", name: "Port Planner", employer: "North Pier", from: "2021-01", to: "2021-05" }, passage: "Port Planner Jan-May 2021." })).toBe("added");
    expect(suggest(app.home, { source: `${d1.link}#line=3`, change: { do: "fact", kind: "role", name: "Dock Architect", employer: "North Pier", from: "2021-01", to: "2021-05" }, passage: "Dock Architect Jan-May 2021." })).toBe("added");
    expect(suggest(app.home, { source: `${d1.link}#line=4`, change: { do: "fact", kind: "role", name: "Port Planner", employer: "North Pier", from: "2021-07", to: "2021-12" }, passage: "Port Planner Jul-Dec 2021." })).toBe("added");
    expect(suggest(app.home, { source: `${d2.link}#line=1`, change: { do: "fact", kind: "role", name: "Dock Architect", employer: "North Pier", from: "2021-07", to: "2021-12" }, passage: "Dock Architect Jul-Dec 2021." })).toBe("added");
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("counts disputedCount past 500 waiting rows for an employer-less filed role whose title contains ' at '", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const d1 = addDocument(app.home, { name: "el1.txt", text: "Bulk Line.\nVP at Large at North Pier Jul-Dec 2021.\nDock Architect at North Pier 2021-May." });
    const d2 = addDocument(app.home, { name: "el2.txt", text: "VP at Large 2021-May." });
    // Without the employer-less filed role on d2, the two waiting roles on d1 alone share a source (promotion, 0 disputes).
    write(app.home, (db) => {
      const role = upsertCareerNode({ kind: "role", name: "VP at Large", validFrom: "2021", validTo: "2021-05", confirmationState: "proposed" }, { db, now: "2026-06-01T00:00:00.000Z" });
      addCareerEvidence({ nodeId: role.id }, { sourceKind: "document", source: `${d2.link}#line=1`, passage: "VP at Large 2021-May." }, { db, now: "2026-06-01T00:00:00.000Z" });
      indexFacts(db);
    });
    seedBulkWaiting(app.home, d1.link);
    expect(suggest(app.home, { source: `${d1.link}#line=2`, change: { do: "fact", kind: "role", name: "VP at Large", employer: "North Pier", from: "2021-07", to: "2021-12" }, passage: "VP at Large at North Pier Jul-Dec 2021." })).toBe("added");
    expect(suggest(app.home, { source: `${d1.link}#line=3`, change: { do: "fact", kind: "role", name: "Dock Architect", employer: "North Pier", from: "2021", to: "2021-05" }, passage: "Dock Architect at North Pier 2021-May." })).toBe("added");
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("counts disputedCount past 500 waiting rows for punctuation title variants sharing a careerNodeKey", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const d1 = addDocument(app.home, { name: "pv1.txt", text: "Bulk Line.\nLead engineers at North Pier.\nLead engineer at North Pier." });
    const d2 = addDocument(app.home, { name: "pv2.txt", text: "Lead, engineers at North Pier." });
    seedBulkWaiting(app.home, d1.link);
    expect(suggest(app.home, { source: `${d2.link}#line=1`, change: { do: "fact", kind: "role", name: "Lead, engineers", employer: "North Pier", from: "2020", to: "2022" }, passage: "Lead, engineers at North Pier." })).toBe("added");
    expect(suggest(app.home, { source: `${d1.link}#line=2`, change: { do: "fact", kind: "role", name: "Lead engineers", employer: "North Pier", from: "2020", to: "2022" }, passage: "Lead engineers at North Pier." })).toBe("added");
    expect(suggest(app.home, { source: `${d1.link}#line=3`, change: { do: "fact", kind: "role", name: "Lead engineer", employer: "North Pier", from: "2020", to: "2022" }, passage: "Lead engineer at North Pier." })).toBe("added");
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("counts disputedCount past 500 waiting rows for a glued-title waiting role with an explicit employer", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const d1 = addDocument(app.home, { name: "gl1.txt", text: "Bulk Line.\nVP at North Pier 2020-2021.\nVice President 2022-2023.\nThe at North Pier 2020-2023." });
    seedBulkWaiting(app.home, d1.link);
    expect(suggest(app.home, { source: `${d1.link}#line=2`, change: { do: "fact", kind: "role", name: "VP at North Pier", employer: "North Pier", from: "2020", to: "2021" }, passage: "VP at North Pier 2020-2021." })).toBe("added");
    expect(suggest(app.home, { source: `${d1.link}#line=3`, change: { do: "fact", kind: "role", name: "Vice President", employer: "North Pier", from: "2022", to: "2023" }, passage: "Vice President 2022-2023." })).toBe("added");
    expect(suggest(app.home, { source: `${d1.link}#line=4`, change: { do: "fact", kind: "role", name: "The at North Pier", employer: "North Pier", from: "2020", to: "2023" }, passage: "The at North Pier 2020-2023." })).toBe("added");
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("counts disputedCount past 500 waiting rows for an owner-confirmed denial whose backing paper is held", async () => {
    const app = await started({ passesOpen: true, seed: false, clean: true });
    const dHeld = addDocument(app.home, { name: "held-deny.txt", text: "Did not work at South Quay." });
    const d1 = addDocument(app.home, { name: "sq1.txt", text: "Bulk Line.\nRust at South Quay." });
    seedBulkWaiting(app.home, d1.link);
    expect(suggest(app.home, { source: `${d1.link}#line=2`, change: { do: "tie", kind: "skill", name: "Rust", to: { kind: "employer", name: "South Quay" } }, passage: "Rust at South Quay." })).toBe("added");
    write(app.home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "South Quay", confirmationState: "proposed" }, { db, now: "2026-06-01T00:00:00.000Z" });
      const ev = addCareerEvidence({ nodeId: emp.id }, { sourceKind: "document", source: `${dHeld.link}#line=1`, passage: "Did not work at South Quay.", stance: "denies", ownerConfirmed: true }, { db, now: "2026-06-01T00:00:00.000Z" });
      expect(ev.id).toBeGreaterThan(0);
      indexFacts(db);
    });
    holdPaper(app.home, dHeld.id);
    const res = await app.here("GET", "/api/auto", { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json.disputedCount).toBeGreaterThanOrEqual(1);
  });

  it("runs a pass when turned on via POST /api/auto/set, keeps lines when turned off, and persists notice answers (rt-28b)", async () => {
    const app = await started({ passesOpen: true });

    // Turning off before any pass keeps passes at 0 and records offSince.
    const off1 = await app.here("POST", "/api/auto/set", { key: app.key, body: { enabled: false } });
    expect(off1.status).toBe(200);
    expect(off1.json).toEqual({ enabled: false, level: "careful" });
    expect((await app.here("GET", "/api/auto", { key: app.key })).json.totalPasses).toBe(0);

    // Turning back on runs one pass and takes the seeded multi-source role.
    const on = await app.here("POST", "/api/auto/set", { key: app.key, body: { enabled: true } });
    expect(on.status).toBe(200);
    expect(on.json.enabled).toBe(true);
    expect(on.json.pass).toMatchObject({ pass: 1, taken: 1, stopped: false });

    // Home notice appears with pass 1 and taken 1.
    const afterOn = await app.here("GET", "/api/auto", { key: app.key });
    expect(afterOn.json.notice).toEqual({ pass: 1, taken: 1 });
    expect(afterOn.json.totalInUse).toBe(1);

    // Turning off again keeps the taken-in line and sets offSince.
    const off2 = await app.here("POST", "/api/auto/set", { key: app.key, body: { enabled: false } });
    expect(off2.status).toBe(200);
    const afterOff = await app.here("GET", "/api/auto", { key: app.key });
    expect(afterOff.json.totalInUse).toBe(1);
    expect(afterOff.json.offSince).toBeTruthy();

    // Answering the notice clears it and keeps it gone; bad body returns 400.
    const bad = await app.here("POST", "/api/auto/notice", { key: app.key, body: { pass: 0 } });
    expect(bad.status).toBe(400);
    const answered = await app.here("POST", "/api/auto/notice", { key: app.key, body: { pass: 1 } });
    expect(answered.status).toBe(200);
    expect(answered.json).toEqual({ ok: true, pass: 1 });
    expect((await app.here("GET", "/api/auto", { key: app.key })).json.notice).toBeNull();
  });

  it("reverts auto_enabled and auto_off_since when POST /api/auto/set { enabled: true } hits BusyError during runAuto", async () => {
    const app = await started({ passesOpen: true });

    const off = await app.here("POST", "/api/auto/set", { key: app.key, body: { enabled: false } });
    expect(off.status).toBe(200);
    const before = (await app.here("GET", "/api/auto", { key: app.key })).json;
    expect(before.enabled).toBe(false);
    expect(before.offSince).toBeTruthy();

    const spy = vi
      .spyOn(autoAccept, "runAuto")
      .mockRejectedValueOnce(new BusyError({ what: "backup", pid: process.pid, since: "2026-07-01T10:00:00.000Z" }));
    try {
      const failed = await app.here("POST", "/api/auto/set", { key: app.key, body: { enabled: true } });
      expect(failed.status).toBe(409);
      expect(failed.json.error.code).toBe("busy");

      // SQLite was reverted to the exact prior disabled state and offSince.
      const afterFail = (await app.here("GET", "/api/auto", { key: app.key })).json;
      expect(afterFail.enabled).toBe(false);
      expect(afterFail.level).toBe("careful");
      expect(afterFail.offSince).toBe(before.offSince);
      expect(afterFail.totalPasses).toBe(0);
    } finally {
      spy.mockRestore();
    }

    // Retry succeeds cleanly and runs the pass.
    const retried = await app.here("POST", "/api/auto/set", { key: app.key, body: { enabled: true } });
    expect(retried.status).toBe(200);
    expect(retried.json.enabled).toBe(true);
    expect(retried.json.pass).toMatchObject({ pass: 1, taken: 1, stopped: false });
  });
});
