// Route and unit tests for POST /api/certificate (story rt-71b, PANT-4865).
// Every person, firm, and certificate here is made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import type { TailscaleRunner } from "../app/tailscale.ts";
import { certificateKey, nameWithVersion, paperOf } from "../certificates.ts";
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, getCareerNode, listCareerEvidence, listCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { openTwin, setMeta, twinDbPath } from "../home.ts";
import { openSource } from "../owner.ts";
import { accept, addText, listSuggestions, refuse, sayNoToFact, suggest, takeBack, write } from "../record.ts";
import { find, proveNode } from "../twin.ts";

const HOST = "example-box.example.test";
const OWNER = "Marlo Quill";
const GIVER = "Tidewell Institute";
const NOW = "2026-07-01T10:00:00.000Z";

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
async function closeServer(): Promise<void> {
  await server?.close();
  server = null;
}
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-certificate-"));
});
afterEach(async () => {
  await closeServer();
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
  json: any;
}

async function started(opts: { mode?: "own" | "mirror"; noTwin?: boolean } = {}) {
  const mode = opts.mode ?? "own";
  const home = path.join(dir, opts.noTwin ? "empty-twin" : `twin-${mode}`);
  fs.mkdirSync(home, { recursive: true });
  if (!opts.noTwin) {
    makeDemo({ home, mode });
    if (mode === "own") {
      write(home, (db) => {
        setMeta(db, "owner_names", JSON.stringify([OWNER]));
      });
    }
  }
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
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(body) }));
      });
      req.on("error", reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  return { home, key: session.key, here: asker(`127.0.0.1:${port}`, "http"), there: asker(HOST, "https") };
}

function read<T>(home: string, fn: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

const hashDb = (home: string): string => createHash("sha256").update(fs.readFileSync(twinDbPath(home))).digest("hex");
const factIdOf = (link: string): number => Number(/^sosia:fact\/(\d+)$/.exec(link)![1]!);

describe("nameWithVersion", () => {
  it("appends the version to the certificate name when not already present", () => {
    expect(nameWithVersion("Harbour safety", "5")).toBe("Harbour safety 5");
    expect(nameWithVersion("  Harbour safety  ", "  5  ")).toBe("Harbour safety 5");
    expect(nameWithVersion("Harbour safety", "2024")).toBe("Harbour safety 2024");
  });

  it("does not double a version already at the end of the name", () => {
    expect(nameWithVersion("Harbour safety 5", "5")).toBe("Harbour safety 5");
    expect(nameWithVersion("Harbour safety v5", "5")).toBe("Harbour safety v5");
    expect(nameWithVersion("Harbour safety v5", "v5")).toBe("Harbour safety v5");
    expect(nameWithVersion("Harbour safety 5", "v5")).toBe("Harbour safety 5");
    expect(nameWithVersion("Harbour safety (v5)", "5")).toBe("Harbour safety (v5)");
    expect(nameWithVersion("Harbour safety 2024", "2024")).toBe("Harbour safety 2024");
    expect(nameWithVersion("Harbour safety (2024)", "2024")).toBe("Harbour safety (2024)");
  });

  it("leaves the trimmed name alone when version is omitted or blank", () => {
    expect(nameWithVersion("Harbour safety")).toBe("Harbour safety");
    expect(nameWithVersion("  Harbour safety  ", "   ")).toBe("Harbour safety");
  });

  it("does not confuse a trailing digit of another number for the version", () => {
    expect(nameWithVersion("Harbour safety 15", "5")).toBe("Harbour safety 15 5");
    expect(nameWithVersion("Harbour safety 4.5", "5")).toBe("Harbour safety 4.5 5");
  });
});

describe("POST /api/certificate", () => {
  it("saves a typed certificate with version folded into the name, owner's yes, owner word, and null paperOf", async () => {
    const app = await started();
    const res = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour safety", issuer: GIVER, version: "5", from: "2014-06" },
    });
    expect(res.status).toBe(200);
    expect(res.json.link).toMatch(/^sosia:fact\/\d+$/);
    const id = factIdOf(res.json.link);

    read(app.home, (db) => {
      const node = getCareerNode(id, { db })!;
      expect(node).toBeTruthy();
      expect(node.kind).toBe("certification");
      expect(node.name).toBe("Harbour safety 5");
      expect(node.confirmationState).toBe("owner_confirmed");
      expect(node.validFrom).toBe("2014-06");
      expect(node.validTo).toBeNull();
      expect(node.fluencyTier).toBeNull();
      expect(node.attributes.issuer).toBe(GIVER);
      expect(node.attributes.credentialId).toBeUndefined();
      expect(openSource(db, res.json.link)).toMatchObject({
        fact: { certificate: { issuer: GIVER, credentialId: null } },
      });

      const yesRow = db.prepare("SELECT node_id FROM owner_yes WHERE node_id = ?").get(id);
      expect(yesRow).toBeTruthy();

      const ev = listCareerEvidence({ nodeId: id }, { db });
      expect(ev.length).toBeGreaterThan(0);
      expect(ev.every((row) => row.sourceKind === "owner")).toBe(true);

      const proof = proveNode(db, node.name, node, { mentions: false });
      expect(proof).toMatchObject({ answer: "proven", confirmed: true, proof: 2, proofMeans: "the owner said it" });

      expect(paperOf(db, id)).toBeNull();
    });

    // Reading view reports the typed certificate as missing its paper ("The certificate itself is not on file").
    const reading = await app.here("GET", "/api/reading", { key: app.key });
    expect(reading.status).toBe(200);
    const certKind = reading.json.kinds.find((k: { id: string }) => k.id === "certificates");
    expect(certKind.missingPapers).toContainEqual({ name: "Harbour safety 5", held: false });
  });

  it("does not double the version when the name already ends with it", async () => {
    const app = await started();
    const res = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour safety 5", version: "5" },
    });
    expect(res.status).toBe(200);
    const id = factIdOf(res.json.link);
    expect(read(app.home, (db) => getCareerNode(id, { db })?.name)).toBe("Harbour safety 5");
  });

  it("handles a year version, a 200-character name, and rejects spaces-only names", async () => {
    const app = await started();
    const yearRes = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Tidal Charting", version: "2024" },
    });
    expect(yearRes.status).toBe(200);
    expect(read(app.home, (db) => getCareerNode(factIdOf(yearRes.json.link), { db })?.name)).toBe("Tidal Charting 2024");

    const yearAgain = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Beacon Watch 2024", version: "2024" },
    });
    expect(yearAgain.status).toBe(200);
    expect(read(app.home, (db) => getCareerNode(factIdOf(yearAgain.json.link), { db })?.name)).toBe("Beacon Watch 2024");

    const longName = `Harbour ${"signal ".repeat(27)}map`.slice(0, 200);
    expect(longName.length).toBe(200);
    const longRes = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: longName },
    });
    expect(longRes.status).toBe(200);
    expect(read(app.home, (db) => getCareerNode(factIdOf(longRes.json.link), { db })?.name)).toBe(longName.trim());

    const before = hashDb(app.home);
    const spaces = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "    " },
    });
    expect(spaces.status).toBe(400);
    expect(spaces.json.error.code).toBe("bad_request");
    expect(hashDb(app.home)).toBe(before);
  });

  it("stores omitted fields as unknown (null), never empty string or 'no'", async () => {
    const app = await started();
    const res = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Coastal First Aid" },
    });
    expect(res.status).toBe(200);
    const id = factIdOf(res.json.link);
    read(app.home, (db) => {
      const node = getCareerNode(id, { db })!;
      expect(node.name).toBe("Coastal First Aid");
      expect(node.summary).toBeNull();
      expect(node.validFrom).toBeNull();
      expect(node.validTo).toBeNull();
      expect(node.attributes.issuer).toBeUndefined();
      expect(node.attributes.credentialId).toBeUndefined();
      expect(openSource(db, res.json.link)).toMatchObject({
        fact: { certificate: { issuer: null, credentialId: null } },
      });
      expect(paperOf(db, id)).toBeNull();
    });
  });

  it("returns 409 exists with the first link on duplicate, saves a second with another: true, and allows another credentialId", async () => {
    const app = await started();
    const first = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour safety", issuer: GIVER, version: "5", from: "2014-06" },
    });
    expect(first.status).toBe(200);

    const dup = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour safety", issuer: GIVER, version: "5", from: "2014-06" },
    });
    expect(dup.status).toBe(409);
    expect(dup.json.error.code).toBe("exists");
    expect(dup.json.link).toBe(first.json.link);

    const second = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour safety", issuer: GIVER, version: "5", from: "2014-06", another: true },
    });
    expect(second.status).toBe(200);
    expect(second.json.link).not.toBe(first.json.link);

    const certs = read(app.home, (db) =>
      listCareerNodes({ kind: "certification" }, { db }).filter((n) => n.name === "Harbour safety 5" && !n.invalidatedAt),
    );
    expect(certs).toHaveLength(2);

    // Same certificate name + issuer with a different credentialId saves separately without needing another: true.
    const numOne = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Pier Radio", issuer: GIVER, credentialId: "TI-101" },
    });
    const numTwo = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Pier Radio", issuer: GIVER, credentialId: "TI-202" },
    });
    expect(numOne.status).toBe(200);
    expect(numTwo.status).toBe(200);
    expect(numTwo.json.link).not.toBe(numOne.json.link);
  });

  it("rejects backwards dates, unparseable dates, impossible calendar dates, and unknown fields with 400 and writes nothing", async () => {
    const app = await started();
    const before = hashDb(app.home);

    const badBodies = [
      { name: "Harbour safety", from: "2016", to: "2014" },
      { name: "Harbour safety", from: "2014-06-30", to: "2014-06-01" },
      { name: "Harbour safety", from: "June" },
      { name: "Harbour safety", to: "Mar 2019" },
      { name: "Harbour safety", from: "2014-02-30" },
      { name: "Harbour safety", to: "2014-13" },
      { name: "Harbour safety", extra: "nope" },
      { name: "Harbour safety", level: "expert" },
    ];
    for (const body of badBodies) {
      const res = await app.here("POST", "/api/certificate", { key: app.key, body });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.json.error.code).toBe("bad_request");
    }
    expect(hashDb(app.home)).toBe(before);

    // Valid YYYY, YYYY-MM, and YYYY-MM-DD dates are accepted.
    const valid = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Signal Lamp", from: "2014-06-15", to: "2018-06-15" },
    });
    expect(valid.status).toBe(200);
    const node = read(app.home, (db) => getCareerNode(factIdOf(valid.json.link), { db })!);
    expect(node.validFrom).toBe("2014-06-15");
    expect(node.validTo).toBe("2018-06-15");
  });

  it("allows typing a certificate that was refused, withdrawn, or denied before", async () => {
    const app = await started();
    const doc = addText(app.home, { name: "notes.txt", text: "Completed Harbour safety 5 at Tidewell Institute." }, { now: NOW });
    suggest(
      app.home,
      {
        source: `${doc.link}#line=1`,
        change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER, from: "2014-06" },
        passage: "Completed Harbour safety 5 at Tidewell Institute.",
      },
      { now: NOW },
    );
    const sugId = read(app.home, (db) => listSuggestions(db, "waiting")[0]!.id);
    refuse(app.home, [sugId], { now: NOW });

    const typedRefused = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour safety", issuer: GIVER, version: "5", from: "2014-06" },
    });
    expect(typedRefused.status).toBe(200);
    expect(read(app.home, (db) => getCareerNode(factIdOf(typedRefused.json.link), { db })?.confirmationState)).toBe("owner_confirmed");

    // Withdrawn proposed certificate: typing it brings it on file with the owner's yes.
    const withdrawnId = write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Night Watch 2",
          identityKey: certificateKey({ name: "Night Watch 2", issuer: GIVER }),
          attributes: { issuer: GIVER, credentialId: null },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      );
      return node.id;
    });
    sayNoToFact(app.home, withdrawnId, { now: NOW });

    const typedWithdrawn = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Night Watch", version: "2", issuer: GIVER },
    });
    expect(typedWithdrawn.status).toBe(200);
    const restored = read(app.home, (db) => getCareerNode(factIdOf(typedWithdrawn.json.link), { db })!);
    expect(restored.invalidatedAt).toBeNull();
    expect(restored.confirmationState).toBe("owner_confirmed");

    // Denied certificate (stance = 'denies'): typing it succeeds with a new owner yes.
    write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Foghorn Drill",
          identityKey: certificateKey({ name: "Foghorn Drill" }),
          attributes: { issuer: null, credentialId: null },
          confirmationState: "owner_confirmed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: "owner", source: "sosia:suggestion/999", passage: "The owner said not so.", stance: "denies" },
        { db, now: NOW },
      );
    });
    const typedDenied = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Foghorn Drill", issuer: GIVER },
    });
    expect(typedDenied.status).toBe(200);
    read(app.home, (db) => {
      const node = getCareerNode(factIdOf(typedDenied.json.link), { db })!;
      const proof = proveNode(db, node.name, node, { mentions: false });
      expect(proof.answer).toBe("proven");
      expect(proof.confirmed).toBe(true);
    });
  });

  it("joins a later certificate paper onto the typed certificate via sameCertificate", async () => {
    const app = await started();
    const typed = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour safety", issuer: GIVER, version: "5", from: "2014-06" },
    });
    expect(typed.status).toBe(200);
    const id = factIdOf(typed.json.link);
    expect(read(app.home, (db) => paperOf(db, id))).toBeNull();

    const paper = addText(
      app.home,
      {
        name: "harbour-safety-5.txt",
        text: `${GIVER}\nCertificate of Completion\nAwarded to ${OWNER}\nHarbour safety 5\nCredential ID: TI-501\nIssued June 2014`,
      },
      { now: NOW },
    );
    const suggested = suggest(
      app.home,
      {
        source: `${paper.link}#line=4`,
        change: { do: "fact", kind: "certification", name: "Harbour safety 5", issuer: GIVER, credentialId: "TI-501", from: "2014-06" },
        passage: "Harbour safety 5\nCredential ID: TI-501",
      },
      { now: NOW },
    );
    expect(suggested).toBe("added");
    const waiting = read(app.home, (db) => listSuggestions(db, "waiting"));
    expect(waiting).toHaveLength(1);
    const accepted = accept(app.home, [waiting[0]!.id], { now: NOW });
    expect(accepted[0]!.link).toBe(typed.json.link);

    read(app.home, (db) => {
      const certs = listCareerNodes({ kind: "certification" }, { db }).filter((n) => n.name === "Harbour safety 5" && !n.invalidatedAt);
      expect(certs).toHaveLength(1);
      expect(paperOf(db, id)).toBe(paper.link);
    });
  });

  it("never sets any skill level or skill date from a typed certificate", async () => {
    const app = await started();
    const skillsBefore = read(app.home, (db) =>
      listCareerNodes({ kind: "skill" }, { db }).map((s) => ({
        id: s.id,
        name: s.name,
        fluencyTier: s.fluencyTier,
        validFrom: s.validFrom,
        validTo: s.validTo,
        lastPracticedAt: s.lastPracticedAt,
      })),
    );
    const res = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour safety", issuer: GIVER, version: "5", from: "2014-06", to: "2018-06" },
    });
    expect(res.status).toBe(200);
    const skillsAfter = read(app.home, (db) =>
      listCareerNodes({ kind: "skill" }, { db }).map((s) => ({
        id: s.id,
        name: s.name,
        fluencyTier: s.fluencyTier,
        validFrom: s.validFrom,
        validTo: s.validTo,
        lastPracticedAt: s.lastPracticedAt,
      })),
    );
    expect(skillsAfter).toEqual(skillsBefore);
  });

  it("removes the certificate cleanly when taken back", async () => {
    const app = await started();
    const res = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour safety", issuer: GIVER, version: "5", from: "2014-06" },
    });
    expect(res.status).toBe(200);
    const id = factIdOf(res.json.link);
    const sugId = read(app.home, (db) =>
      (db.prepare("SELECT id FROM suggestions WHERE from_source LIKE 'sosia:owner/%' ORDER BY id DESC LIMIT 1").get() as { id: number }).id,
    );

    takeBack(app.home, sugId);

    read(app.home, (db) => {
      expect(getCareerNode(id, { db })).toBeNull();
      expect(db.prepare("SELECT 1 FROM owner_yes WHERE node_id = ?").get(id)).toBeUndefined();
      expect(listCareerEvidence({ nodeId: id }, { db })).toEqual([]);
      expect(listSuggestions(db, "waiting").filter((s) => s.source.startsWith("sosia:owner/"))).toEqual([]);
      expect(find(db, "Harbour safety 5").some((h) => h.link === res.json.link)).toBe(false);
    });
  });

  it("enforces all route rules: no_twin, 401 without key, paired device, removed device, mirror, 413 over 4 KB, and 404 for other methods", async () => {
    // 409 no_twin when no twin exists.
    const empty = await started({ noTwin: true });
    const noTwin = await empty.here("POST", "/api/certificate", { key: empty.key, body: { name: "Harbour safety" } });
    expect(noTwin.status).toBe(409);
    expect(noTwin.json.error.code).toBe("no_twin");
    await closeServer();

    // Own twin: 401 with no key, paired device saves, removed paired device gets 401, >4 KB gets 413, wrong method gets 404.
    const app = await started({ mode: "own" });
    const noKey = await app.here("POST", "/api/certificate", { body: { name: "Harbour safety" } });
    expect(noKey.status).toBe(401);

    expect((await app.here("POST", "/api/devices/enable", { key: app.key })).status).toBe(200);
    const { code } = (await app.here("POST", "/api/devices/code", { key: app.key })).json;
    const paired = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json;

    const fromPaired = await app.there("POST", "/api/certificate", {
      key: paired.key,
      body: { name: "Harbour safety", issuer: GIVER, version: "5" },
    });
    expect(fromPaired.status).toBe(200);
    expect(fromPaired.json.link).toMatch(/^sosia:fact\/\d+$/);

    expect((await app.here("DELETE", `/api/devices/${paired.device.id}`, { key: app.key })).status).toBe(200);
    const afterRemove = await app.there("POST", "/api/certificate", {
      key: paired.key,
      body: { name: "Coastal First Aid" },
    });
    expect(afterRemove.status).toBe(401);

    const beforeTooBig = hashDb(app.home);
    const tooBig = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "a".repeat(4096) },
    });
    expect(tooBig.status).toBe(413);
    expect(hashDb(app.home)).toBe(beforeTooBig);

    expect((await app.here("GET", "/api/certificate", { key: app.key })).status).toBe(404);
    expect((await app.here("POST", "/api/certificate/extra", { key: app.key, body: { name: "Harbour safety" } })).status).toBe(404);
    await closeServer();

    // Mirror twin: 409 mirror and nothing changed.
    const mirror = await started({ mode: "mirror" });
    const beforeMirror = hashDb(mirror.home);
    const onMirror = await mirror.here("POST", "/api/certificate", {
      key: mirror.key,
      body: { name: "Harbour safety", issuer: GIVER },
    });
    expect(onMirror.status).toBe(409);
    expect(onMirror.json.error.code).toBe("mirror");
    expect(hashDb(mirror.home)).toBe(beforeMirror);
  });
});
