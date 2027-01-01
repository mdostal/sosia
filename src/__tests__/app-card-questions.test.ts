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
import type { TailscaleRunner } from "../app/tailscale.ts";
import { careerCards } from "../career-cards.ts";
import { conflictsOf } from "../card-questions.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { addDocument, suggest } from "../record.ts";

const HOST = "example-box.example.test";
const NOW = "2026-07-01T10:00:00.000Z";
const AT = { now: NOW };

function fakeTailscale(): TailscaleRunner {
  const serve: { Web: Record<string, unknown>; TCP: Record<string, unknown> } = { Web: {}, TCP: {} };
  const ok = (stdout = "") => ({ ok: true, stdout, stderr: "", code: 0 });
  return async (args) => {
    if (args[0] === "status") return ok(JSON.stringify({ BackendState: "Running", Self: { DNSName: `${HOST}.` } }));
    if (args[1] === "status") return ok(JSON.stringify(serve));
    const port = /--https=(\d+)/.exec(args.join(" "))![1]!;
    serve.Web[`${HOST}:${port}`] = { Handlers: { "/": { Proxy: args.at(-1) } } };
    serve.TCP[port] = { HTTPS: true };
    return ok();
  };
}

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
  server = await startServer({ home, demoHome: path.join(dir, "demo"), session, tailscale: fakeTailscale() });
  await new Promise((resolve) => setImmediate(resolve));
  const port = server.port;
  const asker = (host: string, scheme: string) => (method: string, route: string, sent: Sent = {}): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const payload = sent.raw !== undefined ? sent.raw : sent.body === undefined ? undefined : JSON.stringify(sent.body);
      const headers = {
        host,
        origin: `${scheme}://${host}`,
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
});
