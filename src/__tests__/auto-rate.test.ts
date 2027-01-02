// Judging what was taken in (story rt-86, PANT-4882): ratings, the hand, lessons and their routes.
// Every person, firm, product and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { judgeHand, rateAuto, readLessons, runAuto, setAuto, takeBackRating, writeLessons, type AutoLevel } from "../auto-accept.ts";
import { isLeftOut } from "../backup.ts";
import { forget } from "../forget.ts";
import { AUTO_LESSONS, createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { holdPaper } from "../paper-hold.ts";
import { addDocument, DecisionError, sayOfFact, suggest, type Change } from "../record.ts";
// The marker word of marker-everywhere.test.ts; importing that file would run its tests here too.
const MARKER = "quillfeather";
import { frontDoorStandIn } from "./front-door-stand-in.ts";

let root: string;
let home: string;
let docSeq = 0;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-rt86-"));
  home = path.join(root, "twin");
  docSeq = 0;
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-07-01T10:00:00.000Z";
const T1 = "2026-07-02T10:00:00.000Z";
const T2 = "2026-07-03T10:00:00.000Z";
const T3 = "2026-07-04T10:00:00.000Z";
const AT = { now: NOW };
const OPEN = { open: true } as const;

type FactChange = Extract<Change, { do: "fact" }>;

function read<T>(work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

const rows = (sql: string, ...args: Array<string | number>): Array<Record<string, unknown>> =>
  read((db) => (db.prepare(sql).all(...args) as Array<Record<string, unknown>>).map((row) => ({ ...row })));

interface Paper {
  docId: number;
  link: string;
  id: number;
}

function addFactPaper(change: FactChange, passage: string): Paper {
  const doc = addDocument(home, { name: `paper-${++docSeq}.txt`, text: passage }, AT);
  expect(suggest(home, { source: `${doc.link}#line=1`, change, passage }, AT)).toBe("added");
  return { docId: doc.id, link: doc.link, id: Number(rows("SELECT max(id) AS id FROM suggestions")[0]!.id) };
}

/** Two papers saying the same, so a careful pass takes the line in. */
function twoPapers(change: FactChange): [Paper, Paper] {
  const emp = change.employer ? ` at ${change.employer}` : "";
  const dates = change.from ? ` (${change.from})` : "";
  return [addFactPaper(change, `Resume: ${change.name}${emp}${dates}.`), addFactPaper(change, `Reference: ${change.name}${emp}${dates}.`)];
}

/** `count` lines, skills and roles mixed, each with two papers. */
function manyLines(count: number): Map<string, [Paper, Paper]> {
  const papers = new Map<string, [Paper, Paper]>();
  for (let i = 1; i <= count; i++) {
    const name = i % 2 ? `Kiln Skill ${i}` : `Glaze Role ${i}`;
    papers.set(name, twoPapers(i % 2 ? { do: "fact", kind: "skill", name } : { do: "fact", kind: "role", name, employer: "Quill Kilns" }));
  }
  return papers;
}

const run = (level: AutoLevel = "careful", now = NOW) => runAuto(home, { level, now, ...OPEN });

const acceptOf = (name: string): number =>
  Number(
    rows(
      `SELECT a.id FROM auto_accepts a JOIN career_nodes n ON a.target = 'node:' || n.id WHERE n.name = ?`,
      name,
    )[0]!.id,
  );

const factOf = (name: string) => rows("SELECT id, confirmation_state, invalidated_at FROM career_nodes WHERE name = ?", name)[0];
const liveNames = () => rows("SELECT name FROM career_nodes WHERE invalidated_at IS NULL").map((row) => String(row.name));
const hand = () => read((db) => judgeHand(db));
const ratings = () => rows("SELECT accept_id, rating, reason FROM auto_ratings ORDER BY accept_id");

describe("rating a hand: right is a yes, wrong takes out and refuses (AC 1)", () => {
  it("18 right and 2 wrong: the 18 carry the owner's yes, the 2 are gone and stay out of the next pass", async () => {
    const papers = manyLines(20);
    expect((await run()).taken).toBe(20);
    const dealt = hand();
    expect(dealt.lines).toHaveLength(20);
    expect(dealt.open).toBe(20);
    expect(new Set(dealt.lines.slice(0, 4).map((line) => line.kind)).size).toBe(2);
    expect(dealt.lines.every((line) => line.sourcesList.length === 2)).toBe(true);

    const wrong = dealt.lines.slice(0, 2);
    for (const line of dealt.lines.slice(2)) expect(await rateAuto(home, { id: line.id, rating: "right" }, { now: T1, ...OPEN })).toEqual({ rating: "right", reason: null });
    for (const line of wrong) expect(await rateAuto(home, { id: line.id, rating: "wrong", reason: "not_me" }, { now: T1, ...OPEN })).toEqual({ rating: "wrong", reason: "not_me" });

    const after = hand();
    expect(after).toMatchObject({ lines: [], rated: 20, right: 18, open: 0 });
    for (const line of dealt.lines.slice(2)) expect(factOf(line.name)!.confirmation_state).toBe("owner_confirmed");
    for (const line of wrong) {
      expect(liveNames()).not.toContain(line.name);
      const mine = papers.get(line.name)!;
      expect(rows(`SELECT state FROM suggestions WHERE id IN (?, ?)`, mine[0].id, mine[1].id).map((row) => row.state)).toEqual(["no", "no"]);
    }

    // A new paper for a wrong line: the refusal holds, and the next pass still leaves it out.
    const again = wrong[0]!;
    const change: FactChange = again.kind === "skill" ? { do: "fact", kind: "skill", name: again.name } : { do: "fact", kind: "role", name: again.name, employer: "Quill Kilns" };
    const letter = addDocument(home, { name: "letter.txt", text: `Letter: ${again.name}.` }, AT);
    expect(["added", "seen"]).toContain(suggest(home, { source: `${letter.link}#line=1`, change, passage: `Letter: ${again.name}.` }, AT));
    await run("careful", T2);
    for (const line of wrong) expect(liveNames()).not.toContain(line.name);
    expect(ratings()).toHaveLength(20);
  });
});

describe("wrong on a line the owner changed (AC 2)", () => {
  it("keeps 'Print orders' as the owner made it, and keeps the answer with its reason", async () => {
    twoPapers({ do: "fact", kind: "project", name: "Print orders", employer: "Quill Kilns", from: "2018" });
    manyLines(4);
    await run();
    const id = acceptOf("Print orders");
    const fact = factOf("Print orders")!;
    sayOfFact(home, Number(fact.id), { since: "2019" }, { now: T1 });

    const rated = await rateAuto(home, { id, rating: "wrong", reason: "wrong_date" }, { now: T2, ...OPEN });
    expect(rated).toEqual({ rating: "wrong", reason: "wrong_date", kept: "edited by the owner" });
    expect(factOf("Print orders")!.invalidated_at).toBeNull();
    expect(ratings()).toEqual([{ accept_id: id, rating: "wrong", reason: "wrong_date" }]);
    expect(rows("SELECT state FROM auto_accepts WHERE id = ?", id)[0]!.state).toBe("active");
    expect(read((db) => readLessons(db))).toEqual([expect.objectContaining({ accept: id, rating: "wrong", reason: "wrong_date" })]);

    // The same rating again with another reason only changes the reason.
    expect(await rateAuto(home, { id, rating: "wrong", reason: "other" }, { now: T3, ...OPEN })).toEqual({ rating: "wrong", reason: "other", kept: "edited by the owner" });
  });
});

describe("taking a rating back (AC 3)", () => {
  it("Undo after wrong takes the line in again as before, with no rating, and it comes back in the hand", async () => {
    const papers = manyLines(5);
    await run();
    const name = "Kiln Skill 1";
    const id = acceptOf(name);
    await rateAuto(home, { id, rating: "wrong" }, { now: T1, ...OPEN });
    expect(liveNames()).not.toContain(name);

    expect(await takeBackRating(home, id, { now: T2, ...OPEN })).toEqual({ back: true });
    expect(liveNames()).toContain(name);
    expect(factOf(name)!.confirmation_state).toBe("proposed");
    expect(rows("SELECT state FROM auto_accepts WHERE id = ?", id)[0]!.state).toBe("active");
    const mine = papers.get(name)!;
    expect(rows(`SELECT state FROM suggestions WHERE id IN (?, ?)`, mine[0].id, mine[1].id).every((row) => row.state !== "no")).toBe(true);
    expect(ratings()).toEqual([]);
    expect(hand().lines.map((line) => line.id)).toContain(id);
  });

  it("taking back right takes back the yes it gave; changing right to wrong takes the line out", async () => {
    manyLines(5);
    await run();
    const name = "Glaze Role 2";
    const id = acceptOf(name);
    await rateAuto(home, { id, rating: "right" }, { now: T1, ...OPEN });
    expect(factOf(name)!.confirmation_state).toBe("owner_confirmed");
    expect(await takeBackRating(home, id, { now: T2, ...OPEN })).toEqual({ back: true });
    expect(factOf(name)!.confirmation_state).toBe("proposed");

    await rateAuto(home, { id, rating: "right" }, { now: T2, ...OPEN });
    await rateAuto(home, { id, rating: "wrong" }, { now: T3, ...OPEN });
    expect(liveNames()).not.toContain(name);
    expect(ratings()).toEqual([{ accept_id: id, rating: "wrong", reason: null }]);
  });

  it("not sure only keeps the rating, and a reason goes with wrong only", async () => {
    manyLines(5);
    await run();
    const id = acceptOf("Kiln Skill 3");
    expect(await rateAuto(home, { id, rating: "not_sure" }, { now: T1, ...OPEN })).toEqual({ rating: "not_sure", reason: null });
    expect(factOf("Kiln Skill 3")!.confirmation_state).toBe("proposed");
    await expect(rateAuto(home, { id, rating: "right", reason: "other" }, OPEN)).rejects.toBeInstanceOf(DecisionError);
    await expect(takeBackRating(home, 999, OPEN)).rejects.toBeInstanceOf(DecisionError);
  });
});

describe("the hand (AC 4, AC 5, AC 8)", () => {
  it("4 open lines make no hand", async () => {
    manyLines(4);
    await run();
    expect(hand()).toMatchObject({ lines: [], open: 4, rated: 0 });
  });

  it("later is no rating: the line is back in the next hand and out of the count", async () => {
    manyLines(6);
    await run();
    const first = hand().lines;
    expect(first).toHaveLength(6);
    // The owner rates one and lays the rest aside for later.
    await rateAuto(home, { id: first[0]!.id, rating: "right" }, { now: T1, ...OPEN });
    const next = hand();
    expect(next.rated).toBe(1);
    expect(next.lines.map((line) => line.id).sort()).toEqual(first.slice(1).map((line) => line.id).sort());
  });

  it("a paper held after the pass keeps its line out of the hand and the lessons", async () => {
    const papers = manyLines(6);
    await run();
    const name = "Kiln Skill 5";
    const id = acceptOf(name);
    await rateAuto(home, { id, rating: "not_sure" }, { now: T1, ...OPEN });
    await rateAuto(home, { id: acceptOf("Kiln Skill 1"), rating: "right" }, { now: T1, ...OPEN });
    holdPaper(home, papers.get(name)![0].docId);
    const dealt = hand();
    expect(dealt.lines.map((line) => line.id)).not.toContain(id);
    expect(JSON.stringify(dealt)).not.toContain(name);
    expect(read((db) => readLessons(db)).map((lesson) => lesson.accept)).toEqual([acceptOf("Kiln Skill 1")]);

    // With one more held, too few are open for a hand.
    holdPaper(home, papers.get("Kiln Skill 3")![0].docId);
    expect(hand().lines).toEqual([]);
  });

  it("suggests careful when wide got fewer than 9 in 10 right over 20 ratings", async () => {
    setAuto(home, { enabled: true, level: "wide" });
    manyLines(20);
    await run("wide");
    const lines = hand().lines;
    for (const [i, line] of lines.entries()) await rateAuto(home, { id: line.id, rating: i < 3 ? "wrong" : "right" }, { now: T1, ...OPEN });
    expect(hand().suggest).toBe("careful");
    setAuto(home, { enabled: true, level: "careful" });
    expect(hand().suggest).toBeNull();
  });
});

describe("lessons (AC 6, AC 7)", () => {
  it("hold ids, kinds, levels and ratings only: a marker word used as name or employer is in neither the lessons nor auto_ratings", async () => {
    twoPapers({ do: "fact", kind: "role", name: `${MARKER} turner`, employer: `${MARKER} Works` });
    twoPapers({ do: "fact", kind: "skill", name: `${MARKER} brazing` });
    manyLines(3);
    await run();
    for (const line of hand().lines) await rateAuto(home, { id: line.id, rating: line.name.includes(MARKER) ? "wrong" : "right", ...(line.name.includes(MARKER) ? { reason: "wrong_employer" as const } : {}) }, { now: T1, ...OPEN });
    const lessons = read((db) => readLessons(db));
    expect(lessons).toHaveLength(5);
    expect(Object.keys(lessons[0]!).sort()).toEqual(["accept", "at", "kind", "level", "pass", "rating", "reason", "rule", "sources"]);
    expect(JSON.stringify(lessons).toLowerCase()).not.toContain(MARKER);
    expect(JSON.stringify(rows("SELECT * FROM auto_ratings")).toLowerCase()).not.toContain(MARKER);

    const written = writeLessons(home);
    expect(written).toEqual({ file: path.join(home, AUTO_LESSONS), count: 5 });
    expect(fs.statSync(written.file).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(written.file, "utf8").toLowerCase()).not.toContain(MARKER);
    expect(isLeftOut(AUTO_LESSONS)).toBe(true);
  });

  it("a forgotten paper takes its lines and their ratings, and the lessons file is written again", async () => {
    const papers = manyLines(5);
    await run();
    for (const line of hand().lines) await rateAuto(home, { id: line.id, rating: "right" }, { now: T1, ...OPEN });
    const id = acceptOf("Kiln Skill 1");
    expect(writeLessons(home).count).toBe(5);
    const [one, two] = papers.get("Kiln Skill 1")!;
    forget(home, one.link, { now: T2 });
    forget(home, two.link, { now: T2 });
    expect(rows("SELECT * FROM auto_ratings WHERE accept_id = ?", id)).toEqual([]);
    const lines = fs.readFileSync(path.join(home, AUTO_LESSONS), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(lines).toHaveLength(4);
    expect(lines.map((lesson) => lesson.accept)).not.toContain(id);
  });

  it("forget leaves no lessons file where none was asked for", async () => {
    const papers = manyLines(5);
    await run();
    forget(home, papers.get("Kiln Skill 1")![0].link, { now: T2 });
    expect(fs.existsSync(path.join(home, AUTO_LESSONS))).toBe(false);
  });
});

describe("routes: GET /api/auto/judge, POST /api/auto/rate and /api/auto/rate/back", () => {
  let server: AppServer | null = null;
  afterEach(async () => {
    await server?.close();
    server = null;
  });
  const HOST = "example-judge.example.test";

  async function started(opts: { mode?: "own" | "mirror"; twin?: boolean } = {}) {
    if (opts.mode === "mirror") {
      fs.rmSync(home, { recursive: true, force: true });
      createTwin(twinDbPath(home), "mirror").close();
    } else if (opts.twin === false) {
      fs.rmSync(home, { recursive: true, force: true });
    }
    const session = new Session();
    const door = frontDoorStandIn(path.join(root, "local-names"));
    server = await startServer({ home, demoHome: path.join(root, "demo"), session, ...door.options });
    const port = server.port;
    const asker = (host: string, scheme: string) => (method: string, route: string, sent: { key?: string; body?: unknown } = {}) =>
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
    return { key: session.key, here: asker(`127.0.0.1:${port}`, "http"), there: asker(HOST, "https") };
  }

  const ROUTES = [
    ["GET", "/api/auto/judge", undefined],
    ["POST", "/api/auto/rate", { id: 1, rating: "not_sure" }],
    ["POST", "/api/auto/rate/back", { id: 1 }],
  ] as const;

  it("returns 401 with no key, answers a paired device, and 401 once that device is removed", async () => {
    manyLines(5);
    await run();
    const app = await started();
    for (const [method, route, body] of ROUTES) expect((await app.here(method, route, body === undefined ? {} : { body })).status, route).toBe(401);

    const { key } = app;
    expect((await app.here("POST", "/api/devices/enable", { key })).status).toBe(200);
    const { code } = (await app.here("POST", "/api/devices/code", { key })).json;
    const paired = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json;
    for (const [method, route, body] of ROUTES) {
      expect((await app.there(method, route, { key: paired.key, ...(body === undefined ? {} : { body }) })).status, route).toBe(200);
    }
    expect((await app.here("DELETE", `/api/devices/${paired.device.id}`, { key })).status).toBe(200);
    for (const [method, route, body] of ROUTES) {
      expect((await app.there(method, route, { key: paired.key, ...(body === undefined ? {} : { body }) })).status, route).toBe(401);
    }
  });

  it("judges on the own twin: a hand, a rating, a wrong with Undo", async () => {
    manyLines(5);
    await run();
    const app = await started();
    const dealt = await app.here("GET", "/api/auto/judge", { key: app.key });
    expect(dealt.status).toBe(200);
    expect(dealt.json).toMatchObject({ rated: 0, right: 0, open: 5, suggest: null });
    expect(dealt.json.lines).toHaveLength(5);
    const id = dealt.json.lines[0].id;
    const wrong = await app.here("POST", "/api/auto/rate", { key: app.key, body: { id, rating: "wrong", reason: "doubled" } });
    expect(wrong).toEqual({ status: 200, json: { rating: "wrong", reason: "doubled" } });
    expect((await app.here("POST", "/api/auto/rate/back", { key: app.key, body: { id } })).json).toEqual({ back: true });
    expect((await app.here("POST", "/api/auto/rate/back", { key: app.key, body: { id } })).status).toBe(404);
  });

  it("takes only the body it names, and 413 over 4096 bytes", async () => {
    const app = await started();
    for (const body of [{ id: 1 }, { id: 1, rating: "maybe" }, { id: 1, rating: "right", extra: true }, { id: 1, rating: "right", reason: "other" }, { id: 0, rating: "right" }]) {
      const res = await app.here("POST", "/api/auto/rate", { key: app.key, body });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.json.error.code).toBe("bad_request");
    }
    expect((await app.here("POST", "/api/auto/rate/back", { key: app.key, body: { id: 1, rating: "right" } })).status).toBe(400);
    const big = { id: 1, rating: "right", extra: "a".repeat(4096) };
    for (const route of ["/api/auto/rate", "/api/auto/rate/back"]) expect((await app.here("POST", route, { key: app.key, body: big })).status, route).toBe(413);
  });

  it("reads on a copy of GigRadar and answers 409 mirror on both writes", async () => {
    const app = await started({ mode: "mirror" });
    expect((await app.here("GET", "/api/auto/judge", { key: app.key })).json).toMatchObject({ lines: [], rated: 0 });
    for (const [, route, body] of ROUTES.filter(([method]) => method === "POST")) {
      const res = await app.here("POST", route, { key: app.key, body });
      expect(res.status, route).toBe(409);
      expect(res.json.error.code).toBe("mirror");
    }
  });

  it("answers 409 no_twin before there is a twin", async () => {
    const app = await started({ twin: false });
    const res = await app.here("GET", "/api/auto/judge", { key: app.key });
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe("no_twin");
  });
});
