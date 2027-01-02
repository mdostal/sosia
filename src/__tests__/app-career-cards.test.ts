// HTTP route tests for /api/career-cards?suggestion=<id>, mirror guard, question payloads, and 30,000-row performance (rt-18).
// Every person, firm, project and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import type { CareerCard, CareerCards } from "../career-cards.ts";
import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { holdPaper } from "../paper-hold.ts";
import { addDocument, suggest, write, type Change } from "../record.ts";

const NOW = "2026-07-05T10:00:00.000Z";
const AT = { now: NOW };

let root: string;
let home: string;
let server: AppServer | undefined;
let seq = 0;

function fresh(mode: "own" | "mirror" = "own"): string {
  const dir = path.join(root, `twin-${++seq}`);
  makeDemo({ home: dir, mode });
  if (mode === "own") {
    write(dir, (db) => {
      db.exec("DELETE FROM suggestions; DELETE FROM career_evidence; DELETE FROM career_edges; DELETE FROM career_nodes; DELETE FROM find_index;");
    });
  }
  return dir;
}

function paper(dir: string, text: string, name?: string): { id: number; link: string } {
  const n = ++seq;
  return addDocument(dir, { name: name ?? `paper-${n}.txt`, text }, AT);
}

function say(dir: string, source: string, change: Change, passage: string): number {
  const res = suggest(dir, { source, change, passage }, AT);
  if (res === "refused") throw new Error("suggest refused");
  const db = openTwin(dir);
  try {
    return (db.prepare("SELECT MAX(id) AS id FROM suggestions").get() as { id: number }).id;
  } finally {
    db.close();
  }
}

async function boot(dir = home): Promise<{ key: string; req: (method: string, urlPath: string, body?: unknown) => Promise<{ status: number; body: Record<string, unknown> }> }> {
  const session = new Session();
  server = await startServer({ home: dir, session });
  const rawReq = (method: string, urlPath: string, body?: unknown, auth?: string) =>
    new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
      const data = body === undefined ? undefined : JSON.stringify(body);
      const r = http.request(
        {
          hostname: "127.0.0.1",
          port: server!.port,
          path: urlPath,
          method,
          headers: {
            origin: `http://127.0.0.1:${server!.port}`,
            ...(auth ? { authorization: `Bearer ${auth}` } : {}),
            ...(data ? { "content-type": "application/json", "content-length": String(Buffer.byteLength(data)) } : {}),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            const raw = Buffer.concat(chunks).toString("utf8");
            resolve({ status: res.statusCode ?? 0, body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {} });
          });
        },
      );
      r.on("error", reject);
      if (data) r.write(data);
      r.end();
    });
  const started = await rawReq("POST", "/api/start", { code: session.pageCode });
  const key = String(started.body.key);
  const req = (method: string, urlPath: string, body?: unknown) => rawReq(method, urlPath, body, key);
  return { key, req };
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-career-cards-"));
  home = fresh();
});

afterEach(async () => {
  if (server) {
    await server.close();
    server = undefined;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

describe("GET /api/career-cards?suggestion=<id>", () => {
  it("returns a single card that is NOT among the first three cards", async () => {
    const firms = ["Alder Rail", "Birch Works", "Cedar Dock", "Dune Forge", "Elm Glass"];
    let fifthSuggestion = 0;
    for (let i = 0; i < firms.length; i++) {
      const firm = firms[i]!;
      const sources = firms.length - i; // 5, 4, 3, 2, 1 so Elm Glass is 5th (not in top 3)
      for (let s = 0; s < sources; s++) {
        const doc = paper(home, `Worked as Potter at ${firm} in source ${s + 1}.`);
        const id = say(
          home,
          `${doc.link}#line=1`,
          { do: "fact", kind: "role", name: "Potter", employer: firm, from: "2018", to: "2020" },
          `Worked as Potter at ${firm} in source ${s + 1}.`,
        );
        if (firm === "Elm Glass") fifthSuggestion = id;
      }
    }

    const { req } = await boot();
    const first = await req("GET", "/api/career-cards");
    expect(first.status).toBe(200);
    const firstCards = (first.body as unknown as CareerCards).cards;
    expect(firstCards.map((c) => c.employer)).toEqual(["Alder Rail", "Birch Works", "Cedar Dock"]);

    const single = await req("GET", `/api/career-cards?suggestion=${fifthSuggestion}`);
    expect(single.status).toBe(200);
    const card = single.body.card as CareerCard;
    expect(card.employer).toBe("Elm Glass");
    expect(card.lines.some((l) => l.ids.includes(fifthSuggestion))).toBe(true);
  });

  it("returns 404 after the suggestion is answered, for missing id, held paper, and non-job-card suggestions", async () => {
    const openDoc = paper(home, "Worked as Loom tender at Reed Mill.");
    const liveId = say(
      home,
      `${openDoc.link}#line=1`,
      { do: "fact", kind: "role", name: "Loom tender", employer: "Reed Mill", from: "2020", to: "2021" },
      "Worked as Loom tender at Reed Mill.",
    );

    const heldDoc = paper(home, "Private draft for Pine Wharf.");
    const heldId = say(
      home,
      `${heldDoc.link}#line=1`,
      { do: "fact", kind: "role", name: "Planner", employer: "Pine Wharf", from: "2019", to: "2020" },
      "Private draft for Pine Wharf.",
    );
    holdPaper(home, heldDoc.id);

    const skillDoc = paper(home, "Used Ledgerline on several tasks.");
    const untiedSkillId = say(
      home,
      `${skillDoc.link}#line=1`,
      { do: "fact", kind: "skill", name: "Ledgerline" },
      "Used Ledgerline on several tasks.",
    );

    const { req } = await boot();
    // Found before answering
    const found = await req("GET", `/api/career-cards?suggestion=${liveId}`);
    expect(found.status).toBe(200);
    const card = found.body.card as CareerCard;
    const roleLine = card.lines.find((l) => l.ids.includes(liveId))!;
    expect(roleLine).toBeDefined();

    // Answer the line via POST /api/career-cards
    const saved = await req("POST", "/api/career-cards", { lines: [{ key: roleLine.key, yes: true }] });
    expect(saved.status).toBe(200);

    // 404 after answered
    expect((await req("GET", `/api/career-cards?suggestion=${liveId}`)).status).toBe(404);
    // 404 for nonexistent id
    expect((await req("GET", "/api/career-cards?suggestion=999999")).status).toBe(404);
    // 404 for held suggestion
    expect((await req("GET", `/api/career-cards?suggestion=${heldId}`)).status).toBe(404);
    // 404 for untied skill (stands on no job card)
    expect((await req("GET", `/api/career-cards?suggestion=${untiedSkillId}`)).status).toBe(404);
  });

  it("refuses invalid suggestion values, duplicate keys, and extra params with 400", async () => {
    const { req } = await boot();
    const badUrls = [
      "/api/career-cards?suggestion=0",
      "/api/career-cards?suggestion=-1",
      "/api/career-cards?suggestion=abc",
      "/api/career-cards?suggestion=1.5",
      "/api/career-cards?suggestion=",
      "/api/career-cards?suggestion=1&suggestion=2",
      "/api/career-cards?suggestion=1&limit=3",
      "/api/career-cards?after=x",
      "/api/career-cards?limit=9",
    ];
    for (const url of badUrls) {
      const res = await req("GET", url);
      expect(res.status, url).toBe(400);
      expect((res.body.error as { message: string }).message, url).toBe("Send seen cards to POST /api/career-cards/next.");
    }
  });

  it("keeps 409 mirror on GET /api/career-cards and ?suggestion=<id>", async () => {
    const mirror = fresh("mirror");
    const { req } = await boot(mirror);
    const all = await req("GET", "/api/career-cards");
    expect(all.status).toBe(409);
    expect((all.body.error as { code: string }).code).toBe("mirror");

    const one = await req("GET", "/api/career-cards?suggestion=1");
    expect(one.status).toBe(409);
    expect((one.body.error as { code: string }).code).toBe("mirror");
  });

  it("includes open question details with print matching line.key on disputed lines", async () => {
    const p1 = paper(home, "Systems developer at Gullwing Ferries from 2008 to 2011.");
    const p2 = paper(home, "Systems developer at Gullwing Ferries from 2009 to 2011.");
    const s1 = say(home, `${p1.link}#line=1`, { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2008", to: "2011" }, "Systems developer at Gullwing Ferries from 2008 to 2011.");
    say(home, `${p2.link}#line=1`, { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009", to: "2011" }, "Systems developer at Gullwing Ferries from 2009 to 2011.");

    const { req } = await boot();
    const res = await req("GET", `/api/career-cards?suggestion=${s1}`);
    expect(res.status).toBe(200);
    const card = res.body.card as CareerCard;
    const role = card.lines.find((l) => l.kind === "role" && l.name === "Systems developer")!;
    expect(role.ticked).toBe(false);
    expect(role.question).toBeDefined();
    expect(role.questions?.length).toBe(1);
    const q = role.questions![0]!;
    expect(q.kind).toBe("dates");
    expect(q.print).toBe(role.key);
    expect(q.question).toBe(role.question);
    expect(q.choices).toHaveLength(2);

    const answered = await req("POST", "/api/career-cards/answer-question", {
      print: q.print,
      question: q.question,
      choice: q.choices[1]!.choice,
    });
    expect(answered.status).toBe(200);
    expect(answered.body.state).toBe("answered");
  });

  it("returns oneSource count when no cards wait and exposes twinId on /api/status", async () => {
    const p1 = paper(home, "Single-source role at Alder Rail.");
    const s1 = say(
      home,
      `${p1.link}#line=1`,
      { do: "fact", kind: "role", name: "Deckhand", employer: "Alder Rail", from: "2020", to: "2021" },
      "Single-source role at Alder Rail.",
    );

    const { req } = await boot();
    const status = await req("GET", "/api/status");
    expect(status.status).toBe(200);
    expect(typeof (status.body.twin as { twinId?: string }).twinId).toBe("string");
    expect(((status.body.twin as { twinId?: string }).twinId ?? "").length).toBeGreaterThan(0);

    // Accept all waiting lines on Alder Rail so 0 career cards remain, leaving single-source facts on file.
    const initial = await req("GET", "/api/career-cards");
    const card = (initial.body as unknown as CareerCards).cards[0]!;
    const roleLine = card.lines.find((l) => l.ids.includes(s1))!;
    const saved = await req("POST", "/api/career-cards", { lines: [{ key: roleLine.key, yes: true }] });
    expect(saved.status).toBe(200);
    // Confirm the unconfirmed employer line created alongside the role.
    const second = await req("GET", "/api/career-cards");
    const remaining = (second.body as unknown as CareerCards).cards[0];
    if (remaining) {
      const savedEmp = await req("POST", "/api/career-cards", {
        lines: remaining.lines.map((l) => ({ key: l.key, yes: true })),
      });
      expect(savedEmp.status).toBe(200);
    }

    const empty = await req("GET", "/api/career-cards");
    expect(empty.status).toBe(200);
    expect((empty.body as unknown as CareerCards).cards).toEqual([]);
    expect((empty.body as { oneSource?: number }).oneSource).toBeGreaterThanOrEqual(1);
  });
});

describe("performance: 30,000 waiting rows", () => {
  // 2 s, or on a computer busy with other work four times what reading the same cards took just
  // before: twenty lines must never cost anything near twenty readings. Measured up to three times.
  it("answers 20 lines on a twin with 30,000 waiting rows in <= 2 s", { retry: 2 }, async () => {
    const doc = paper(home, "Bulk synthetic career fixture for speed testing.");
    const doc2 = paper(home, "Second synthetic fixture for speed testing.");
    write(home, (db) => {
      const insert = db.prepare(
        `INSERT INTO suggestions (from_source, what, passage, place, fingerprint, made_at) VALUES (?, ?, ?, NULL, ?, ?)`,
      );
      // 20 lines on one target employer with 2 sources each (40 rows)
      for (let i = 0; i < 20; i++) {
        const change = JSON.stringify({
          do: "fact",
          kind: "project",
          name: `Kiln job ${String(i + 1).padStart(2, "0")}`,
          employer: "Target Works",
          from: "2020",
          to: "2021",
        });
        insert.run(`${doc.link}#line=1`, change, `Project ${i + 1}`, `fp-t1-${i}`, NOW);
        insert.run(`${doc2.link}#line=1`, change, `Project ${i + 1}`, `fp-t2-${i}`, NOW);
      }
      // Fill up to 30,000 waiting rows across other suggestions (untied skills & other firms)
      for (let i = 40; i < 30_000; i++) {
        const change =
          i % 3 === 0
            ? JSON.stringify({ do: "fact", kind: "skill", name: `Skill ${i}` })
            : JSON.stringify({
                do: "fact",
                kind: "project",
                name: `Side task ${i}`,
                employer: `Other Firm ${i % 400}`,
                from: "2019",
                to: "2020",
              });
        insert.run(`${doc.link}#line=1`, change, `Row ${i}`, `fp-bulk-${i}`, NOW);
      }
    });

    const { req } = await boot();
    const readStart = performance.now();
    const first = await req("GET", "/api/career-cards");
    const readMs = performance.now() - readStart;
    expect(first.status).toBe(200);
    const targetCard = (first.body as unknown as CareerCards).cards.find((c) => c.employer === "Target Works")!;
    expect(targetCard).toBeDefined();
    const twenty = targetCard.lines.filter((l) => l.kind === "project").slice(0, 20);
    expect(twenty).toHaveLength(20);

    const start = performance.now();
    const saved = await req("POST", "/api/career-cards", {
      lines: twenty.map((l) => ({ key: l.key, yes: true })),
    });
    const elapsedMs = performance.now() - start;

    expect(saved.status).toBe(200);
    expect((saved.body.lines as Array<{ state: string }>).every((l) => l.state === "saved")).toBe(true);
    expect(elapsedMs, `reading took ${readMs.toFixed(0)} ms`).toBeLessThanOrEqual(Math.max(2000, 4 * readMs));
  });
});
