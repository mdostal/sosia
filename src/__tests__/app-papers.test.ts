// The /api/papers routes (story rt-55): holding a paper, letting it go, listing held papers in drawn order,
// reading one paper's hold, and local-only "Show it to me" for a held paper. Every person, firm and paper is made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { HeldPapersAnswer, Hold, PaperHoldAnswer, ShownPaper } from "../../web/src/api/papers.ts";
import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import type { TailscaleRunner } from "../app/tailscale.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, setMeta, twinDbPath } from "../home.ts";
import { holdPaper, PAPER_HOLD_RULE } from "../paper-hold.ts";
import { addDocument, write } from "../record.ts";
import { open, readDocument } from "../twin.ts";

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
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-papers-"));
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

async function started(mode: "own" | "mirror" | "none" = "own") {
  const home = path.join(dir, `twin-${mode}`);
  if (mode !== "none") makeDemo({ home, mode, career: mode === "own" });
  const session = new Session();
  server = await startServer({ home, demoHome: path.join(dir, "demo"), session, tailscale: fakeTailscale() });
  // Let startPaperLook's initial setImmediate inspect the demo twin before tests mutate paper_holds.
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

function setHoldRow(
  home: string,
  docId: number,
  row: { state: "held" | "free"; by: "owner" | "words"; reason: string | null; rule?: string | null },
) {
  write(home, (db) => {
    db.prepare(
      `INSERT OR REPLACE INTO paper_holds (document_id, state, "by", reason, rule, looked_at) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(docId, row.state, row.by, row.reason, row.rule === undefined ? (row.by === "words" ? PAPER_HOLD_RULE : null) : row.rule, NOW);
  });
}

describe("/api/papers routes", () => {
  it("holds and releases a paper, reports its hold state, and updates /api/added with hold", async () => {
    const app = await started();
    const doc = addDocument(app.home, { name: "timetable-notes.txt", text: "North Pier ferry\nWinter timetable" }, AT);
    const id = doc.id;

    // Fresh paper added via addDocument has not been looked at yet until paper_holds has a row.
    write(app.home, (db) => {
      db.prepare("DELETE FROM paper_holds WHERE document_id = ?").run(id);
    });
    const beforeLook = await app.here("GET", `/api/papers/hold?document=${id}`, { key: app.key });
    expect(beforeLook.status).toBe(200);
    expect(beforeLook.json as PaperHoldAnswer).toMatchObject({
      state: "not_looked_at",
      by: null,
      reason: null,
      link: `sosia:document/${id}`,
      name: "timetable-notes.txt",
    });

    // Added lately carries hold for every paper.
    const addedBefore = await app.here("GET", "/api/added", { key: app.key });
    expect(addedBefore.status).toBe(200);
    const addedDocBefore = addedBefore.json.items.find((it: { link: string }) => it.link === doc.link);
    expect(addedDocBefore.hold).toEqual({ state: "not_looked_at", by: null, reason: null });

    // Hold it via POST /api/papers/hold.
    const heldReply = await app.here("POST", "/api/papers/hold", { key: app.key, body: { document: id } });
    expect(heldReply.status).toBe(200);
    expect(heldReply.json).toEqual({ link: doc.link, held: "held by the owner" });

    const afterHold = await app.here("GET", `/api/papers/hold?document=${id}`, { key: app.key });
    expect(afterHold.status).toBe(200);
    expect(afterHold.json as PaperHoldAnswer).toMatchObject({
      state: "held",
      by: "owner",
      reason: "owner",
      name: "timetable-notes.txt",
    });

    // Added lately carries hold without leaking the held paper's name.
    const addedHeld = await app.here("GET", "/api/added", { key: app.key });
    const addedDocHeld = addedHeld.json.items.find((it: { link: string }) => it.link === doc.link);
    expect(addedDocHeld.name).toBeNull();
    expect(addedDocHeld.held).toBe("held by the owner");
    expect(addedDocHeld.hold).toEqual({ state: "held", by: "owner", reason: "owner" });

    // Release it via POST /api/papers/release (also accepts full sosia:document/N link).
    const relReply = await app.here("POST", "/api/papers/release", { key: app.key, body: { document: doc.link } });
    expect(relReply.status).toBe(200);
    expect(relReply.json).toEqual({ link: doc.link, held: null });

    const afterRelease = await app.here("GET", `/api/papers/hold?document=${id}`, { key: app.key });
    expect(afterRelease.status).toBe(200);
    expect(afterRelease.json as Hold).toMatchObject({ state: "free", by: "owner", reason: null });

    const addedFree = await app.here("GET", "/api/added", { key: app.key });
    const addedDocFree = addedFree.json.items.find((it: { link: string }) => it.link === doc.link);
    expect(addedDocFree.name).toBe("timetable-notes.txt");
    expect(addedDocFree.held).toBeNull();
    expect(addedDocFree.hold).toEqual({ state: "free", by: "owner", reason: null });
  });

  it("propagates a held original's hold state to its same-words copy in /api/papers/hold and /api/added", async () => {
    const app = await started();
    const first = addDocument(app.home, { name: "clinic-visit-2025.pdf", text: "Clinic appointment note for Marlo Quill" }, AT);
    const copy = addDocument(app.home, { name: "clinic-copy.txt", text: "Clinic appointment note   for   Marlo Quill" }, AT);
    setHoldRow(app.home, first.id, { state: "held", by: "words", reason: "health" });
    setHoldRow(app.home, copy.id, { state: "free", by: "owner", reason: null });

    const copyHold = await app.here("GET", `/api/papers/hold?document=${copy.id}`, { key: app.key });
    expect(copyHold.status).toBe(200);
    expect(copyHold.json).toMatchObject({ state: "held", by: "words", reason: "health" });

    const added = await app.here("GET", "/api/added", { key: app.key });
    const copyRow = added.json.items.find((it: { link: string }) => it.link === copy.link);
    expect(copyRow.name).toBeNull();
    expect(copyRow.hold).toEqual({ state: "held", by: "words", reason: "health" });
  });

  it("lists 40 held papers in drawn order (unsure, someone_else, health/legal/tax, owner), ten a page, with look progress", async () => {
    const app = await started();
    // Create 40 held papers across all reasons (inserted in reverse priority order to verify sorting!) plus 2 free papers.
    const created: Array<{ id: number; name: string; reason: string; by: "owner" | "words" }> = [];
    const specs: Array<{ count: number; by: "owner" | "words"; reason: "owner" | "health" | "legal" | "tax" | "someone_else" | "unsure" }> = [
      { count: 10, by: "owner", reason: "owner" },
      { count: 5, by: "words", reason: "tax" },
      { count: 4, by: "words", reason: "legal" },
      { count: 4, by: "words", reason: "health" },
      { count: 9, by: "words", reason: "someone_else" },
      { count: 8, by: "words", reason: "unsure" },
    ];
    let n = 0;
    for (const spec of specs) {
      for (let i = 0; i < spec.count; i += 1) {
        n += 1;
        const name = `paper-${String(n).padStart(2, "0")}-${spec.reason}.txt`;
        const doc = addDocument(app.home, { name, text: `Unique made-up text number ${n} for ${spec.reason}` }, AT);
        setHoldRow(app.home, doc.id, { state: "held", by: spec.by, reason: spec.reason });
        created.push({ id: doc.id, name, reason: spec.reason, by: spec.by });
      }
    }
    const freeDoc = addDocument(app.home, { name: "free-notes.txt", text: "Ordinary workshop notes about glazes." }, AT);
    setHoldRow(app.home, freeDoc.id, { state: "free", by: "words", reason: null });
    const unlookedDoc = addDocument(app.home, { name: "pending-notes.txt", text: "Unchecked ferry timetable draft." }, AT);
    write(app.home, (db) => {
      db.prepare("DELETE FROM paper_holds WHERE document_id = ?").run(unlookedDoc.id);
    });

    // Walk all 4 pages of 10.
    const seen: HeldPapersAnswer["items"] = [];
    let after: string | null = null;
    for (let page = 0; page < 4; page += 1) {
      const url = after === null ? "/api/papers/held" : `/api/papers/held?after=${encodeURIComponent(after)}`;
      const reply = await app.here("GET", url, { key: app.key });
      expect(reply.status).toBe(200);
      const body = reply.json as HeldPapersAnswer;
      expect(body.held).toBe(40);
      expect(body.look.going).toBe(false);
      expect(body.look.all - body.look.looked).toBe(1);
      expect(body.look.all).toBeGreaterThanOrEqual(42);
      expect(body.items).toHaveLength(10);
      if (page < 3) expect(body.next).toEqual(expect.any(String));
      else expect(body.next).toBeNull();
      seen.push(...body.items);
      after = body.next;
    }

    // Empty ?after= equals first page.
    const first = await app.here("GET", "/api/papers/held", { key: app.key });
    const emptyAfter = await app.here("GET", "/api/papers/held?after=", { key: app.key });
    expect(emptyAfter.status).toBe(200);
    expect(emptyAfter.json).toEqual(first.json);

    // Every one of the 40 held papers appeared exactly once, in drawn order:
    // unsure (8) -> someone_else (9) -> health|legal|tax (13, by id) -> owner (10).
    expect(seen).toHaveLength(40);
    expect(new Set(seen.map((it) => it.link)).size).toBe(40);
    const rankOf = (r: string | null) => (r === "unsure" ? 0 : r === "someone_else" ? 1 : r === "health" || r === "legal" || r === "tax" ? 2 : 3);
    expect(seen.slice(0, 8).every((it) => it.reason === "unsure")).toBe(true);
    expect(seen.slice(8, 17).every((it) => it.reason === "someone_else")).toBe(true);
    expect(seen.slice(17, 30).every((it) => it.reason === "health" || it.reason === "legal" || it.reason === "tax")).toBe(true);
    expect(seen.slice(30, 40).every((it) => it.reason === "owner" && it.by === "owner")).toBe(true);
    for (let i = 1; i < seen.length; i += 1) {
      const prevRank = rankOf(seen[i - 1]!.reason);
      const currRank = rankOf(seen[i]!.reason);
      expect(currRank).toBeGreaterThanOrEqual(prevRank);
    }

    // Bad cursor returns 400.
    expect((await app.here("GET", "/api/papers/held?after=nope", { key: app.key })).status).toBe(400);
    expect((await app.here("GET", "/api/papers/held?after=9.1", { key: app.key })).status).toBe(400);
  });

  it("shows a held paper's words locally via GET /api/papers/show, while /api/open and /api/documents keep it hidden", async () => {
    const app = await started();
    const doc = addDocument(app.home, { name: "clinic-visit-2025.pdf", text: "Private line one\nPrivate line two" }, AT);
    holdPaper(app.home, doc.id);

    // Local owner at this computer gets the words via /api/papers/show.
    const shown = await app.here("GET", `/api/papers/show?document=${doc.id}&line=2`, { key: app.key });
    expect(shown.status).toBe(200);
    const body = shown.json as ShownPaper;
    expect(body).toMatchObject({
      link: doc.link,
      name: "clinic-visit-2025.pdf",
      held: "held by the owner",
      hold: { state: "held", by: "owner", reason: "owner" },
      note: null,
      lineCount: 2,
    });
    expect(body.lines).toEqual([
      { link: `${doc.link}#line=1`, line: 1, here: false, text: "Private line one" },
      { link: `${doc.link}#line=2`, line: 2, here: true, text: "Private line two" },
    ]);

    // Existing open / readDocument / /api/open / /api/documents/:id STILL keep held papers hidden!
    const apiOpen = await app.here("GET", `/api/open?link=${encodeURIComponent(doc.link)}`, { key: app.key });
    expect(apiOpen.status).toBe(200);
    expect(JSON.stringify(apiOpen.json)).not.toContain("Private line");
    expect(JSON.stringify(apiOpen.json)).not.toContain("clinic-visit-2025");

    const apiDoc = await app.here("GET", `/api/documents/${doc.id}`, { key: app.key });
    expect(apiDoc.status).toBe(200);
    expect(apiDoc.json.name).toBeNull();
    expect(apiDoc.json.lines).toEqual([]);

    const db = openTwin(app.home);
    try {
      expect(JSON.stringify(open(db, doc.link))).not.toContain("Private line");
      expect(readDocument(db, doc.id)?.lines).toEqual([]);
    } finally {
      db.close();
    }
  });

  it("refuses every route with 401 when no key is sent", async () => {
    const app = await started();
    const doc = addDocument(app.home, { name: "notes.txt", text: "Hello" }, AT);
    expect((await app.here("POST", "/api/papers/hold", { body: { document: doc.id } })).status).toBe(401);
    expect((await app.here("POST", "/api/papers/release", { body: { document: doc.id } })).status).toBe(401);
    expect((await app.here("GET", `/api/papers/hold?document=${doc.id}`)).status).toBe(401);
    expect((await app.here("GET", "/api/papers/held")).status).toBe(401);
    expect((await app.here("GET", `/api/papers/show?document=${doc.id}`)).status).toBe(401);
  });

  it("lets a paired device hold, release, read hold and list held, refuses /api/papers/show with 403, and stops all five once removed", async () => {
    const app = await started();
    const { key } = app;
    const doc = addDocument(app.home, { name: "timetable-notes.txt", text: "Secret pier line" }, AT);

    expect((await app.here("POST", "/api/devices/enable", { key })).status).toBe(200);
    const { code } = (await app.here("POST", "/api/devices/code", { key })).json;
    const paired = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json;

    // Paired device can hold, read hold, list held, and release.
    expect((await app.there("POST", "/api/papers/hold", { key: paired.key, body: { document: doc.id } })).status).toBe(200);
    expect((await app.there("GET", `/api/papers/hold?document=${doc.id}`, { key: paired.key })).status).toBe(200);
    expect((await app.there("GET", "/api/papers/held", { key: paired.key })).status).toBe(200);

    // Paired device MUST NOT see a held paper's words via /api/papers/show (403 forbidden, no words leaked!).
    const showRemote = await app.there("GET", `/api/papers/show?document=${doc.id}`, { key: paired.key });
    expect(showRemote.status).toBe(403);
    expect(showRemote.json.error.code).toBe("forbidden");
    expect(JSON.stringify(showRemote.json)).not.toContain("Secret pier line");

    expect((await app.there("POST", "/api/papers/release", { key: paired.key, body: { document: doc.id } })).status).toBe(200);

    // Once removed, ALL 5 routes return 401.
    expect((await app.here("DELETE", `/api/devices/${paired.device.id}`, { key })).status).toBe(200);
    expect((await app.there("POST", "/api/papers/hold", { key: paired.key, body: { document: doc.id } })).status).toBe(401);
    expect((await app.there("POST", "/api/papers/release", { key: paired.key, body: { document: doc.id } })).status).toBe(401);
    expect((await app.there("GET", `/api/papers/hold?document=${doc.id}`, { key: paired.key })).status).toBe(401);
    expect((await app.there("GET", "/api/papers/held", { key: paired.key })).status).toBe(401);
    expect((await app.there("GET", `/api/papers/show?document=${doc.id}`, { key: paired.key })).status).toBe(401);
  });

  it("refuses writes on a mirror with 409 without touching the database, and answers reads with Sosia-Imported-At", async () => {
    const app = await started("mirror");
    let docId = 0;
    const db = new DatabaseSync(twinDbPath(app.home));
    try {
      setMeta(db, "imported_at", NOW);
      const res = db
        .prepare("INSERT INTO documents (hash, name, text, added_at) VALUES (?, ?, ?, ?)")
        .run("hash-mirror-1", "mirror-note.txt", "Mirror line one", NOW);
      docId = Number(res.lastInsertRowid);
    } finally {
      db.close();
    }
    const before = hashDb(app.home);

    const holdRes = await app.here("POST", "/api/papers/hold", { key: app.key, body: { document: docId } });
    expect(holdRes.status).toBe(409);
    expect(holdRes.json.error.code).toBe("mirror");

    const relRes = await app.here("POST", "/api/papers/release", { key: app.key, body: { document: docId } });
    expect(relRes.status).toBe(409);
    expect(relRes.json.error.code).toBe("mirror");

    const getHold = await app.here("GET", `/api/papers/hold?document=${docId}`, { key: app.key });
    expect(getHold.status).toBe(200);
    expect(getHold.headers["sosia-imported-at"]).toBe(NOW);

    const getHeld = await app.here("GET", "/api/papers/held", { key: app.key });
    expect(getHeld.status).toBe(200);
    expect(getHeld.headers["sosia-imported-at"]).toBe(NOW);

    const getShow = await app.here("GET", `/api/papers/show?document=${docId}`, { key: app.key });
    expect(getShow.status).toBe(200);
    expect(getShow.headers["sosia-imported-at"]).toBe(NOW);

    expect(hashDb(app.home)).toBe(before);
  });

  it("refuses oversized bodies with 413, wrong content-type with 415, invalid params with 400, and unknown papers with 404", async () => {
    const app = await started();
    const big = JSON.stringify({ document: 1, pad: "x".repeat(2048) });
    expect((await app.here("POST", "/api/papers/hold", { key: app.key, raw: big })).status).toBe(413);
    expect((await app.here("POST", "/api/papers/release", { key: app.key, raw: big })).status).toBe(413);
    expect((await app.here("POST", "/api/papers/hold", { key: app.key, raw: "document=1", contentType: "text/plain" })).status).toBe(415);
    expect((await app.here("POST", "/api/papers/hold", { key: app.key, body: { document: "nope" } })).status).toBe(400);
    expect((await app.here("POST", "/api/papers/release", { key: app.key, body: {} })).status).toBe(400);
    expect((await app.here("GET", "/api/papers/hold", { key: app.key })).status).toBe(400);
    expect((await app.here("GET", "/api/papers/hold?document=nope", { key: app.key })).status).toBe(400);
    expect((await app.here("GET", "/api/papers/show?document=nope", { key: app.key })).status).toBe(400);
    expect((await app.here("GET", "/api/papers/hold?document=99999", { key: app.key })).status).toBe(404);
    expect((await app.here("GET", "/api/papers/show?document=99999", { key: app.key })).status).toBe(404);
    expect((await app.here("POST", "/api/papers/hold", { key: app.key, body: { document: 99999 } })).status).toBe(404);
    expect((await app.here("POST", "/api/papers/release", { key: app.key, body: { document: 99999 } })).status).toBe(404);
    expect((await app.here("GET", "/api/papers/unknown", { key: app.key })).status).toBe(404);
    expect((await app.here("DELETE", "/api/papers/hold", { key: app.key })).status).toBe(404);

    // A commit record is not a paper: refused as 404.
    let commitId = 0;
    write(app.home, (db) => {
      const res = db
        .prepare("INSERT INTO documents (hash, name, text, added_at) VALUES (?, ?, ?, ?)")
        .run("commit:abc123", "commit-msg", "Commit body", NOW);
      commitId = Number(res.lastInsertRowid);
    });
    expect((await app.here("GET", `/api/papers/hold?document=${commitId}`, { key: app.key })).status).toBe(404);
    expect((await app.here("GET", `/api/papers/show?document=${commitId}`, { key: app.key })).status).toBe(404);
    expect((await app.here("POST", "/api/papers/hold", { key: app.key, body: { document: commitId } })).status).toBe(404);
  });

  it("returns 409 no_twin when no twin exists yet", async () => {
    const app = await started("none");
    expect((await app.here("GET", "/api/papers/held", { key: app.key })).status).toBe(409);
    expect((await app.here("GET", "/api/papers/hold?document=1", { key: app.key })).status).toBe(409);
    expect((await app.here("GET", "/api/papers/show?document=1", { key: app.key })).status).toBe(409);
    expect((await app.here("POST", "/api/papers/hold", { key: app.key, body: { document: 1 } })).status).toBe(409);
    expect((await app.here("POST", "/api/papers/release", { key: app.key, body: { document: 1 } })).status).toBe(409);
  });
});
