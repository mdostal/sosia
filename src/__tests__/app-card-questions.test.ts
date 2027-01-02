// Route tests for POST /api/career-cards/answer-question (story rt-64b, PANT-4858).
// Every person, firm and paper here is made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { frontDoorStandIn } from "./front-door-stand-in.ts";
import { careerCards } from "../career-cards.ts";
import { conflictsOf } from "../card-questions.ts";
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { holdPaper } from "../paper-hold.ts";
import { addDocument, suggest, write } from "../record.ts";
import { putTie } from "./tie-rows.ts";

const HOST = "example-box.example.test";
const NOW = "2026-07-01T10:00:00.000Z";
const AT = { now: NOW };

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-card-questions-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Sent {
  key?: string;
  body?: unknown;
  raw?: string;
  contentType?: string;
}
interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  json: any;
}

async function started(mode: "own" | "mirror" = "own") {
  const home = path.join(dir, `twin-${mode}`);
  makeDemo({ home, mode });
  const session = new Session();
  const door = frontDoorStandIn(path.join(dir, "local-names"));
  server = await startServer({ home, demoHome: path.join(dir, "demo"), session, ...door.options });
  await new Promise((resolve) => setImmediate(resolve));
  const port = server.port;
  const asker = (host: string, scheme: string) => (method: string, route: string, sent: Sent = {}): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const payload = sent.raw !== undefined ? sent.raw : sent.body === undefined ? undefined : JSON.stringify(sent.body);
      const headers = {
        host,
        origin: `${scheme}://${host}`,
        ...(host === HOST ? door.vouch() : {}),
        ...(sent.key ? { authorization: `Bearer ${sent.key}` } : {}),
        ...(payload === undefined
          ? {}
          : {
              "content-type": sent.contentType ?? "application/json",
              "content-length": String(Buffer.byteLength(payload)),
            }),
      };
      const req = http.request({ host: "127.0.0.1", port, method, path: route, headers, agent: false }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, json: JSON.parse(body) }));
      });
      req.on("error", reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  return { home, key: session.key, here: asker(`127.0.0.1:${port}`, "http"), there: asker(HOST, "https") };
}

const hashDb = (home: string): string => createHash("sha256").update(fs.readFileSync(twinDbPath(home))).digest("hex");

function seedDatesConflict(home: string) {
  const p1 = addDocument(home, { name: "gullwing-one.txt", text: "Velvet ledger Systems developer at Gullwing Ferries 2008" }, AT);
  const p2 = addDocument(home, { name: "gullwing-two.txt", text: "Amber folio Systems developer at Gullwing Ferries 2009" }, AT);
  suggest(
    home,
    {
      source: `${p1.link}#line=1`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2008", to: "2011" },
      passage: "Velvet ledger Systems developer at Gullwing Ferries 2008",
    },
    AT,
  );
  suggest(
    home,
    {
      source: `${p2.link}#line=1`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009", to: "2011" },
      passage: "Amber folio Systems developer at Gullwing Ferries 2009",
    },
    AT,
  );
  const db = openTwin(home);
  try {
    const line = careerCards(db, { limit: 10 }).cards.find((c) => c.employer === "Gullwing Ferries")!.lines[0]!;
    const [q] = conflictsOf(db, line);
    return { line, q: q! };
  } finally {
    db.close();
  }
}

describe("POST /api/career-cards/answer-question", () => {
  it("refuses with 401 when no key is sent", async () => {
    const app = await started();
    const { q } = seedDatesConflict(app.home);
    const res = await app.here("POST", "/api/career-cards/answer-question", {
      body: { print: q.print, question: q.question, choice: q.choices[1]!.choice },
    });
    expect(res.status).toBe(401);
  });

  it("takes the dates the owner typed, says yes to nothing, and refuses a body that is not one", async () => {
    const app = await started();
    const { q } = seedDatesConflict(app.home);
    const at = { print: q.print, question: q.question }, send = (body: unknown) => app.here("POST", "/api/career-cards/answer-question", { key: app.key, body });
    for (const more of [{ dates: {} }, { dates: { from: 2010 } }, { dates: { from: "2010", yes: true } }, { dates: { from: "2010" }, choice: "unknown" }, { dates: { from: "2012" } }, { dates: { to: "2010" } }]) {
      expect((await send({ ...at, ...more })).status, JSON.stringify(more)).toBe(400);
    }
    const db = () => { const one = openTwin(app.home); try { return one.prepare("SELECT (SELECT COUNT(*) FROM career_nodes) AS facts, (SELECT COUNT(*) FROM suggestions WHERE state = 'yes') AS yes").get(); } finally { one.close(); } };
    const before = db();
    expect(await send({ ...at, dates: { from: "2010" } })).toMatchObject({ status: 200, json: { state: "answered" } });
    expect(db()).toEqual(before);
    expect((await app.here("GET", "/api/career-cards/questions", { key: app.key })).json).toEqual({ total: 0, questions: [], said: [q.question] });
    expect((await send({ ...at, takeBack: true })).status).toBe(200);
    expect((await app.here("GET", "/api/career-cards/questions", { key: app.key })).json).toMatchObject({ total: 1, said: [] });
  });

  it("answers and takes back from a paired device, and refuses with 401 once the device is removed", async () => {
    const app = await started();
    const { q } = seedDatesConflict(app.home);

    expect((await app.here("POST", "/api/devices/enable", { key: app.key })).status).toBe(200);
    const { code } = (await app.here("POST", "/api/devices/code", { key: app.key })).json;
    const paired = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json;

    const answered = await app.there("POST", "/api/career-cards/answer-question", {
      key: paired.key,
      body: { print: q.print, question: q.question, choice: q.choices[1]!.choice },
    });
    expect(answered.status).toBe(200);
    expect(answered.json).toMatchObject({ state: "answered", print: expect.any(String) });

    // Take back from the same paired device works too.
    const undone = await app.there("POST", "/api/career-cards/answer-question", {
      key: paired.key,
      body: { print: answered.json.print, question: q.question, takeBack: true },
    });
    expect(undone.status).toBe(200);

    // Once removed, the device gets 401.
    expect((await app.here("DELETE", `/api/devices/${paired.device.id}`, { key: app.key })).status).toBe(200);
    const afterRemoved = await app.there("POST", "/api/career-cards/answer-question", {
      key: paired.key,
      body: { print: q.print, question: q.question, choice: q.choices[1]!.choice },
    });
    expect(afterRemoved.status).toBe(401);
  });

  it("refuses on a mirror (copy of GigRadar) with 409 and code mirror without touching the database", async () => {
    const app = await started("mirror");
    const before = hashDb(app.home);
    const res = await app.here("POST", "/api/career-cards/answer-question", {
      key: app.key,
      body: { print: "any-print", question: "any-question", choice: "later" },
    });
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe("mirror");
    expect(hashDb(app.home)).toBe(before);
  });

  it("refuses with 413 when the body is too long", async () => {
    const app = await started();
    const res = await app.here("POST", "/api/career-cards/answer-question", {
      key: app.key,
      raw: JSON.stringify({ print: "a".repeat(5000), question: "q", choice: "later" }),
    });
    expect(res.status).toBe(413);
  });

  it("never leaks paper words in route error messages for stale print, foreign choice, double answer, or bad body", async () => {
    const app = await started();
    const { q } = seedDatesConflict(app.home);
    const forbidden = ["Velvet", "Amber", "Gullwing", "Ferries", "Systems", "developer", "ledger", "folio"];
    const checkClean = (reply: Reply) => {
      const text = JSON.stringify(reply.json);
      for (const word of forbidden) expect(text).not.toContain(word);
    };

    const stale = await app.here("POST", "/api/career-cards/answer-question", {
      key: app.key,
      body: { print: "old-print-0000", question: q.question, choice: q.choices[0]!.choice },
    });
    expect(stale.status).toBe(409);
    expect(stale.json.error.code).toBe("changed");
    checkClean(stale);

    const foreign = await app.here("POST", "/api/career-cards/answer-question", {
      key: app.key,
      body: { print: q.print, question: q.question, choice: "s999999" },
    });
    expect(foreign.status).toBe(400);
    expect(foreign.json.error.code).toBe("bad_request");
    checkClean(foreign);

    const ok = await app.here("POST", "/api/career-cards/answer-question", {
      key: app.key,
      body: { print: q.print, question: q.question, choice: q.choices[1]!.choice },
    });
    expect(ok.status).toBe(200);

    const twice = await app.here("POST", "/api/career-cards/answer-question", {
      key: app.key,
      body: { print: q.print, question: q.question, choice: q.choices[0]!.choice },
    });
    expect(twice.status).toBe(409);
    checkClean(twice);

    const bad = await app.here("POST", "/api/career-cards/answer-question", {
      key: app.key,
      body: { print: "Velvet Gullwing", question: "Amber", choice: "Systems", extra: true },
    });
    expect(bad.status).toBe(400);
    checkClean(bad);
  });

  it("never leaks paper or firm words when an internal DecisionError occurs during POST /api/career-cards/answer-question", async () => {
    const app = await started();
    const p1 = addDocument(app.home, { name: "beacon-one.txt", text: "Beacon Ferrywork built for Solway Docks 2012" }, AT);
    const p2 = addDocument(app.home, { name: "beacon-two.txt", text: "Beacon Ferrywork built for Solway Docks 2017" }, AT);
    const pTie = addDocument(app.home, { name: "beacon-tie.txt", text: "Beacon Ferrywork delivered for Solway Docks at Gullwing Ferries" }, AT);

    const { stay2 } = write(app.home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, on);
      // Two stays of the near project ("Beacon Ferrywork") AND two stays of the far client ("Solway Docks"):
      // answering which_stay picks stay2 for the far end, then acceptTie hits DecisionError("Beacon Ferrywork: which stay?").
      const proj1 = upsertCareerNode({ kind: "project", name: "Beacon Ferrywork", identityKey: "proj-1", validFrom: "2012", validTo: "2013", confirmationState: "owner_confirmed" }, on);
      const proj2 = upsertCareerNode({ kind: "project", name: "Beacon Ferrywork", identityKey: "proj-2", validFrom: "2017", validTo: "2018", confirmationState: "owner_confirmed" }, on);
      const cl1 = upsertCareerNode({ kind: "client", name: "Solway Docks", identityKey: "cl-1", validFrom: "2012", validTo: "2013", confirmationState: "owner_confirmed" }, on);
      const cl2 = upsertCareerNode({ kind: "client", name: "Solway Docks", identityKey: "cl-2", validFrom: "2017", validTo: "2018", confirmationState: "owner_confirmed" }, on);
      linkCareerNodes({ fromId: proj1.id, toId: emp.id, relation: "part_of", confirmationState: "owner_confirmed" }, on);
      linkCareerNodes({ fromId: proj2.id, toId: emp.id, relation: "part_of", confirmationState: "owner_confirmed" }, on);
      linkCareerNodes({ fromId: cl1.id, toId: emp.id, relation: "client_of", confirmationState: "owner_confirmed" }, on);
      linkCareerNodes({ fromId: cl2.id, toId: emp.id, relation: "client_of", confirmationState: "owner_confirmed" }, on);
      addCareerEvidence({ nodeId: cl1.id }, { sourceKind: "document", source: `${p1.link}#line=1`, passage: "Solway Docks 2012" }, on);
      addCareerEvidence({ nodeId: cl2.id }, { sourceKind: "document", source: `${p2.link}#line=1`, passage: "Solway Docks 2017" }, on);
      putTie(db, `${pTie.link}#line=1`, { kind: "project", name: "Beacon Ferrywork", employer: "Gullwing Ferries", to: { kind: "client", name: "Solway Docks", employer: "Gullwing Ferries" } });
      return { stay2: cl2.id };
    });

    const db = openTwin(app.home);
    let q: ReturnType<typeof conflictsOf>[number];
    try {
      const card = careerCards(db, { limit: 100 }).cards.find((c) => c.employer === "Gullwing Ferries")!;
      const tieLine = card.lines.find((l) => l.kind === "tie")!;
      q = conflictsOf(db, tieLine)[0]!;
    } finally {
      db.close();
    }
    expect(q.kind).toBe("which_stay");

    const reply = await app.here("POST", "/api/career-cards/answer-question", {
      key: app.key,
      body: { print: q.print, question: q.question, choice: `node:${stay2}` },
    });
    expect(reply.status).toBe(409);
    const bodyText = JSON.stringify(reply.json);
    for (const forbidden of ["Beacon", "Ferrywork", "Solway", "Docks", "Gullwing", "Ferries"]) {
      expect(bodyText).not.toContain(forbidden);
    }
  });
});

describe("GET /api/career-cards/questions (rt-83)", () => {
  const ROUTE = "/api/career-cards/questions";

  it("gives the open questions with what each is about, to the owner only", async () => {
    const app = await started();
    const { q } = seedDatesConflict(app.home);
    expect((await app.here("GET", ROUTE)).status).toBe(401);
    const res = await app.here("GET", `${ROUTE}?limit=10`, { key: app.key });
    expect(res.status).toBe(200);
    const mine = res.json.questions.find((one: { question: string }) => one.question === q.question);
    expect(mine).toMatchObject({ print: q.print, kind: "dates", about: { name: "Systems developer", at: "Gullwing Ferries" } });
    expect(res.json.total).toBeGreaterThanOrEqual(res.json.questions.length);
    expect((await app.here("GET", ROUTE, { key: app.key })).json.questions.length).toBeLessThanOrEqual(3);
  });

  it("works from a paired device and not once it is removed", async () => {
    const app = await started();
    await app.here("POST", "/api/devices/enable", { key: app.key });
    const { code } = (await app.here("POST", "/api/devices/code", { key: app.key })).json;
    const paired = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json;
    expect((await app.there("GET", ROUTE, { key: paired.key })).status).toBe(200);
    await app.here("DELETE", `/api/devices/${paired.device.id}`, { key: app.key });
    expect((await app.there("GET", ROUTE, { key: paired.key })).status).toBe(401);
  });

  it("can be read on a copy of GigRadar and changes nothing there", async () => {
    const app = await started("mirror");
    const before = hashDb(app.home);
    const res = await app.here("GET", ROUTE, { key: app.key });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ total: expect.any(Number), questions: expect.any(Array), said: [] });
    expect(hashDb(app.home)).toBe(before);
  });

  it("says 409 without a twin, 400 to a limit that is none, and 404 to anything but a read", async () => {
    const app = await started();
    for (const bad of ["limit=0", "limit=11", "limit=x", "limit=3&limit=4", "other=1", `limit=${"9".repeat(4000)}`]) {
      const res = await app.here("GET", `${ROUTE}?${bad}`, { key: app.key });
      expect(res.status, bad.slice(0, 20)).toBe(400);
    }
    expect((await app.here("POST", ROUTE, { key: app.key, body: {} })).status).toBe(404);
    fs.rmSync(twinDbPath(app.home));
    const none = await app.here("GET", ROUTE, { key: app.key });
    expect([none.status, none.json.error.code]).toEqual([409, "no_twin"]);
  });

  it("says nothing of a question while one of its papers is held: no words, no year, no count", async () => {
    const app = await started();
    const before = (await app.here("GET", ROUTE, { key: app.key })).json.total;
    const { q } = seedDatesConflict(app.home);
    expect((await app.here("GET", ROUTE, { key: app.key })).json.total).toBe(before + 1);
    const id = Number(/document\/(\d+)/.exec(q.choices[0]!.sources[0]!.link)![1]);
    holdPaper(app.home, id);
    const held = await app.here("GET", `${ROUTE}?limit=10`, { key: app.key });
    expect(held.json.total).toBe(before);
    expect(JSON.stringify(held.json)).not.toMatch(/Velvet|Amber|Gullwing Ferries 200/);
  });
});
