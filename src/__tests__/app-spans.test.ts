// The /api/spans routes (story rt-48). Every person, firm, paper and product here is made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { SpansAnswer, UndrawnAnswer } from "../../web/src/api/spans.ts";
import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import type { TailscaleRunner } from "../app/tailscale.ts";
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { setMeta, twinDbPath } from "../home.ts";
import { addDocument, addTranscript, holdRecording, write } from "../record.ts";
import { putTie } from "./tie-rows.ts";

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
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-spans-"));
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
interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  json: any;
}

async function started(mode: "own" | "mirror" | "none" = "own") {
  const home = path.join(dir, `twin-${mode}`);
  if (mode !== "none") makeDemo({ home, mode, career: mode === "own" });
  const session = new Session();
  server = await startServer({ home, demoHome: path.join(dir, "demo"), session, tailscale: fakeTailscale() });
  const port = server.port;
  const asker = (host: string, scheme: string) => (method: string, route: string, sent: Sent = {}): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const payload = sent.body === undefined ? undefined : JSON.stringify(sent.body);
      const headers = {
        host,
        origin: `${scheme}://${host}`,
        ...(sent.key ? { authorization: `Bearer ${sent.key}` } : {}),
        ...(payload === undefined ? {} : { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) }),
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

describe("/api/spans and /api/spans/undrawn", () => {
  it("answers rows, held and undrawn counts, pages undrawn ten at a time, and writes nothing", async () => {
    const app = await started();
    const paper = addDocument(app.home, { name: "notes.txt", text: "Ledgerline at Stoker\nKiln work" }, AT).link;
    const { id: recordingId } = addTranscript(app.home, { name: "hold.txt", text: "Marlo Quill: Kept the boiler.", date: "2026-01-02" }, AT) as { id: number };
    holdRecording(app.home, recordingId);

    write(app.home, (db) => {
      const role = (name: string) => (db.prepare("SELECT id FROM career_nodes WHERE name = ?").get(name) as { id: number }).id;
      const ledger = role("Ledgerline");
      linkCareerNodes({ fromId: role("Systems developer"), toId: ledger, relation: "uses_skill", confirmationState: "owner_confirmed" }, { db, ...AT });

      // One held edge: omitted from rows/undrawn, counted in held.
      const heldRole = upsertCareerNode({ kind: "role", name: "Night watch", validFrom: "2010", validTo: "2011" }, { db, ...AT }).id;
      const heldEdge = linkCareerNodes({ fromId: heldRole, toId: ledger, relation: "uses_skill" }, { db, ...AT }).id;
      addCareerEvidence({ edgeId: heldEdge }, { sourceKind: "document", source: `sosia:recording/${recordingId}#turn=0`, passage: "Kept the boiler." }, { db, ...AT });

      // One drawn waiting tie (earliest year -> sorts before 2009).
      putTie(db, `${paper}#line=1`, { kind: "skill", name: "Kiln craft", to: { kind: "role", name: "Apprentice", from: "2007" } });

      // 14 undrawn spans: 10 undated stored edges + 4 undated waiting ties.
      for (let i = 0; i < 10; i += 1) {
        const undated = upsertCareerNode({ kind: "role", name: `Undated job ${i}` }, { db, ...AT }).id;
        const on = linkCareerNodes({ fromId: undated, toId: ledger, relation: "uses_skill" }, { db, ...AT }).id;
        addCareerEvidence({ edgeId: on }, { sourceKind: "document", source: `${paper}#line=1`, passage: "Ledgerline" }, { db, ...AT });
      }
      for (let i = 0; i < 4; i += 1) {
        putTie(db, `${paper}#line=2`, { kind: "skill", name: "Kiln craft", to: { kind: "role", name: `Loose job ${i}` } });
      }
    });

    const before = hashDb(app.home);

    const summary = await app.here("GET", "/api/spans", { key: app.key });
    expect(summary.status).toBe(200);
    const body = summary.json as SpansAnswer;
    expect(body.held).toBe(1);
    expect(body.undrawn).toBe(14);
    expect(body.trays).toBeDefined();
    expect(body.trays.undated.filter((row) => row.why.includes("years not on file"))).toHaveLength(14);
    expect(Array.isArray(body.trays.untied)).toBe(true);
    expect(Array.isArray(body.trays.projectsFromRepositories)).toBe(true);
    expect(body.rows.slice(0, 2).map((row) => row.name)).toEqual(["Kiln craft", "Ledgerline"]);
    expect(body.rows[0]!.spans).toMatchObject([{ viaName: "Apprentice", from: "2007", state: "waits", draw: "outline", edge: null }]);
    expect(body.rows[1]!.spans).toMatchObject([{ viaName: "Systems developer", from: "2009-04", state: "yes", draw: "filled" }]);

    // Page 1 (both without ?after and with empty ?after=).
    const first = await app.here("GET", "/api/spans/undrawn", { key: app.key });
    expect(first.status).toBe(200);
    const page1 = first.json as UndrawnAnswer;
    expect(page1.items).toHaveLength(10);
    expect(page1.next).toEqual(expect.any(String));
    const emptyAfter = await app.here("GET", "/api/spans/undrawn?after=", { key: app.key });
    expect(emptyAfter.status).toBe(200);
    expect(emptyAfter.json).toEqual(page1);

    // Page 2 picks up cleanly and finishes with next: null.
    const second = await app.here("GET", `/api/spans/undrawn?after=${encodeURIComponent(page1.next!)}`, { key: app.key });
    expect(second.status).toBe(200);
    const page2 = second.json as UndrawnAnswer;
    expect(page2.items).toHaveLength(4);
    expect(page2.next).toBeNull();

    const allItems = [...page1.items, ...page2.items];
    expect(new Set(allItems.map((item) => `${item.skill}|${item.work}|${item.workName}`)).size).toBe(14);
    expect(allItems.every((item) => item.paper === `${paper}#line=1` || item.paper === `${paper}#line=2`)).toBe(true);

    // Bad cursor, wrong method and unknown path.
    const bad = await app.here("GET", "/api/spans/undrawn?after=nope", { key: app.key });
    expect(bad.status).toBe(400);
    expect(bad.json.error.code).toBe("bad_request");
    expect((await app.here("POST", "/api/spans", { key: app.key })).status).toBe(404);
    expect((await app.here("GET", "/api/spans/nope", { key: app.key })).status).toBe(404);

    // Nothing was written.
    expect(hashDb(app.home)).toBe(before);
  });

  it("is 401 with no key on both routes", async () => {
    const app = await started();
    expect((await app.here("GET", "/api/spans")).status).toBe(401);
    expect((await app.here("GET", "/api/spans/undrawn")).status).toBe(401);
  });

  it("answers a paired device, and no longer once it is removed", async () => {
    const app = await started();
    const { key } = app;
    expect((await app.here("POST", "/api/devices/enable", { key })).status).toBe(200);
    const { code } = (await app.here("POST", "/api/devices/code", { key })).json;
    const paired = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json;

    const spansReply = await app.there("GET", "/api/spans", { key: paired.key });
    expect(spansReply.status).toBe(200);
    expect(Array.isArray(spansReply.json.rows)).toBe(true);
    const undrawnReply = await app.there("GET", "/api/spans/undrawn", { key: paired.key });
    expect(undrawnReply.status).toBe(200);
    expect(Array.isArray(undrawnReply.json.items)).toBe(true);

    expect((await app.here("DELETE", `/api/devices/${paired.device.id}`, { key })).status).toBe(200);
    expect((await app.there("GET", "/api/spans", { key: paired.key })).status).toBe(401);
    expect((await app.there("GET", "/api/spans/undrawn", { key: paired.key })).status).toBe(401);
  });

  it("reads a mirror without writing and carries Sosia-Imported-At", async () => {
    const app = await started("mirror");
    const db = new DatabaseSync(twinDbPath(app.home));
    try { setMeta(db, "imported_at", NOW); } finally { db.close(); }
    const before = hashDb(app.home);

    const spansReply = await app.here("GET", "/api/spans", { key: app.key });
    expect(spansReply.status).toBe(200);
    expect(spansReply.headers["sosia-imported-at"]).toBe(NOW);
    const undrawnReply = await app.here("GET", "/api/spans/undrawn", { key: app.key });
    expect(undrawnReply.status).toBe(200);
    expect(undrawnReply.headers["sosia-imported-at"]).toBe(NOW);
    expect(hashDb(app.home)).toBe(before);
  });

  it("returns 409 no_twin when no twin exists yet", async () => {
    const app = await started("none");
    const reply = await app.here("GET", "/api/spans", { key: app.key });
    expect(reply.status).toBe(409);
    expect(reply.json.error.code).toBe("no_twin");
  });
});
