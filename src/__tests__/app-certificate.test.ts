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
import { runAuto, setAuto } from "../auto-accept.ts";
import { answerQuestion, CardQuestionError, conflictsOf, takeBackAnswer } from "../card-questions.ts";
import { answerCard, careerCards } from "../career-cards.ts";
import { certificateKey, nameWithVersion, paperOf } from "../certificates.ts";
import { openChoices } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { askForOthers, chooseSeen, seenOf } from "../for-others.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { addCareerEvidence, getCareerNode, linkCareerNodes, listCareerEvidence, listCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { openTwin, setMeta, twinDbPath } from "../home.ts";
import { forModel } from "../model/for-model.ts";
import { opened } from "../opened.ts";
import { listFacts, listWaiting, openSource } from "../owner.ts";
import { accept, addText, addTranscript, DecisionError, holdRecording, listSuggestions, refuse, sayNoToFact, suggest, takeBack, write } from "../record.ts";
import { statesFor } from "../state.ts";
import { find, open, proveNode, resumeFacts } from "../twin.ts";
import { frontDoorStandIn, TAILNET_HOST as HOST, type FrontDoorStandIn } from "./front-door-stand-in.ts";

const OWNER = "Marlo Quill";
const GIVER = "Tidewell Institute";
const NOW = "2026-07-01T10:00:00.000Z";

let dir: string;
let server: AppServer | null = null;
let door: FrontDoorStandIn | null = null;
async function closeServer(): Promise<void> {
  await server?.close();
  server = null;
  await door?.close();
  door = null;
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

async function started(opts: { mode?: "own" | "mirror"; noTwin?: boolean; name?: string } = {}) {
  const mode = opts.mode ?? "own";
  const home = path.join(dir, opts.name ?? (opts.noTwin ? "empty-twin" : `twin-${mode}`));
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
  const front = (door = frontDoorStandIn(path.join(dir, `names-${path.basename(home)}`)));
  server = await startServer({ home, demoHome: path.join(dir, "demo"), session, ...front.options });
  await new Promise((resolve) => setImmediate(resolve));
  const port = server.port;
  const asker = (host: string, scheme: string, proof: () => Record<string, string> = () => ({})) => (method: string, route: string, sent: Sent = {}): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const payload = sent.raw !== undefined ? sent.raw : sent.body === undefined ? undefined : JSON.stringify(sent.body);
      const headers = {
        host,
        origin: `${scheme}://${host}`,
        ...proof(),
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
  return { home, key: session.key, here: asker(`127.0.0.1:${port}`, "http"), there: asker(HOST, "https", () => front.vouch()) };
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

  it("strips v, ver, and version only before a number, keeps words like Valid, and does not double parenthesised years without a space", () => {
    expect(nameWithVersion("Harbour safety alid", "Valid")).toBe("Harbour safety alid Valid");
    expect(nameWithVersion("Harbour safety a", "va")).toBe("Harbour safety a va");
    expect(nameWithVersion("Harbour safety valid", "alid")).toBe("Harbour safety valid alid");
    expect(nameWithVersion("Harbour safety", "Valid")).toBe("Harbour safety Valid");
    expect(nameWithVersion("Harbour safety Valid", "Valid")).toBe("Harbour safety Valid");
    expect(nameWithVersion("Harbour safety alpha", "v. alpha")).toBe("Harbour safety alpha v. alpha");
    expect(nameWithVersion("Harbour safety 4", "v4")).toBe("Harbour safety 4");
    expect(nameWithVersion("Harbour safety 4", "v. 4")).toBe("Harbour safety 4");
    expect(nameWithVersion("Harbour safety v. 4", "4")).toBe("Harbour safety v. 4");
    expect(nameWithVersion("Harbour safety 4.0", "Version 4.0")).toBe("Harbour safety 4.0");
    expect(nameWithVersion("Harbour safety Version 4.0", "4.0")).toBe("Harbour safety Version 4.0");
    expect(nameWithVersion("Harbour safety(2024)", "2024")).toBe("Harbour safety(2024)");
    expect(nameWithVersion("Harbour safety(v2024)", "2024")).toBe("Harbour safety(v2024)");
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

  it("never lends a denied or withdrawn certificate's giver, number, or dates to a name-only entry at any door, and supports takeBack + re-entry", async () => {
    const app = await started();
    const deniedId = write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Reef Pilot",
          identityKey: certificateKey({ name: "Reef Pilot", issuer: GIVER, credentialId: "RP-9", from: "2020", to: "2023" }),
          summary: "Old summary note",
          validFrom: "2020",
          validTo: "2023",
          attributes: { issuer: GIVER, credentialId: "RP-9" },
          confirmationState: "owner_confirmed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: "owner", source: "sosia:suggestion/901", passage: "The owner said not so.", stance: "denies" },
        { db, now: NOW },
      );
      const skill = upsertCareerNode(
        { kind: "skill", name: "Reef Navigation", confirmationState: "owner_confirmed" },
        { db, now: NOW },
      );
      linkCareerNodes({ fromId: skill.id, toId: node.id, relation: "evidenced_by", confirmationState: "owner_confirmed" }, { db, now: NOW });
      return node.id;
    });

    const assertCleanNameOnly = (link: string) => {
      const id = factIdOf(link);
      const choices = openChoices(app.home);
      try {
        read(app.home, (db) => {
          const node = getCareerNode(id, { db })!;
          expect(node.name).toBe("Reef Pilot");
          expect(node.summary).toBeNull();
          expect(node.validFrom).toBeNull();
          expect(node.validTo).toBeNull();
          expect(node.attributes.issuer).toBeUndefined();
          expect(node.attributes.credentialId).toBeUndefined();

          const opened = open(db, link);
          expect(opened && "fact" in opened && opened.fact).toMatchObject({
            node: { name: "Reef Pilot", summary: null, validFrom: null, validTo: null, attributes: { issuer: null } },
          });
          expect(openSource(db, link)).toMatchObject({
            fact: { certificate: { issuer: null, credentialId: null } },
          });
          const listed = listFacts(db, { kind: "certification" }).items.find((f) => f.link === link)!;
          expect(listed).toMatchObject({
            name: "Reef Pilot",
            summary: null,
            validFrom: null,
            validTo: null,
            certificate: { issuer: null, credentialId: null },
            answer: "proven",
          });
          expect(find(db, GIVER).some((h) => h.link === link)).toBe(false);
          expect(find(db, "RP-9").some((h) => h.link === link)).toBe(false);

          const modelJson = JSON.stringify(forModel({ tool: "open", result: opened }));
          expect(modelJson).not.toContain(GIVER);
          expect(modelJson).not.toContain("RP-9");
          expect(modelJson).not.toContain("Old summary note");

          chooseSeen(db, choices, link, "public");
          const othersJson = JSON.stringify(askForOthers(db, choices, { tool: "open", link }));
          expect(othersJson).not.toContain(GIVER);
          expect(othersJson).not.toContain("RP-9");
          expect(othersJson).not.toContain("Old summary note");

          const resumeFact = resumeFacts(db, "Reef Navigation").facts.find((f) => f.link === link);
          expect(resumeFact).toBeUndefined();
          expect(paperOf(db, id)).toBeNull();
        });
      } finally {
        choices.close();
      }
    };

    // First typed entry after denial: always a fresh fact of its own; denied row stays denied and untouched.
    const first = await app.here("POST", "/api/certificate", { key: app.key, body: { name: "Reef Pilot" } });
    expect(first.status).toBe(200);
    expect(first.json.link).not.toBe(`sosia:fact/${deniedId}`);
    assertCleanNameOnly(first.json.link);

    // Denied row stays denied with its original details untouched.
    const firstSugId = read(app.home, (db) => {
      expect(statesFor(db)({ nodeId: deniedId }).state).toBe("denied");
      const deniedNode = getCareerNode(deniedId, { db })!;
      expect(deniedNode.attributes.issuer).toBe(GIVER);
      expect(deniedNode.attributes.credentialId).toBe("RP-9");
      expect(deniedNode.validFrom).toBe("2020");
      return (db.prepare("SELECT id FROM suggestions WHERE from_source LIKE 'sosia:owner/%' ORDER BY id DESC LIMIT 1").get() as { id: number }).id;
    });

    // Take back removes just the typed row and leaves the refused one refused.
    takeBack(app.home, firstSugId);
    read(app.home, (db) => {
      expect(getCareerNode(factIdOf(first.json.link), { db })).toBeNull();
      expect(statesFor(db)({ nodeId: deniedId }).state).toBe("denied");
      const restored = getCareerNode(deniedId, { db })!;
      expect(restored.attributes.issuer).toBe(GIVER);
      expect(restored.attributes.credentialId).toBe("RP-9");
      expect(restored.validFrom).toBe("2020");
    });

    // Typed a third time (after takeBack): still clean at every door, and a later paper joins the live typed cert, not the refused one.
    const third = await app.here("POST", "/api/certificate", { key: app.key, body: { name: "Reef Pilot" } });
    expect(third.status).toBe(200);
    expect(third.json.link).not.toBe(`sosia:fact/${deniedId}`);
    assertCleanNameOnly(third.json.link);

    const paper = addText(
      app.home,
      { name: "reef-pilot.txt", text: `${GIVER}\nAwarded to ${OWNER}\nReef Pilot\nIssued 2024` },
      { now: NOW },
    );
    expect(
      suggest(
        app.home,
        {
          source: `${paper.link}#line=3`,
          change: { do: "fact", kind: "certification", name: "Reef Pilot", issuer: GIVER, from: "2024" },
          passage: "Reef Pilot",
        },
        { now: NOW },
      ),
    ).toBe("added");
    const waiting = read(app.home, (db) => listSuggestions(db, "waiting"));
    expect(accept(app.home, [waiting[0]!.id], { now: NOW })[0]!.link).toBe(third.json.link);
    expect(read(app.home, (db) => statesFor(db)({ nodeId: deniedId }).state)).toBe("denied");

    // Withdrawn certificate with giver/number: name-only entry is a fresh fact, inherits nothing, and survives takeBack + re-entry.
    const withdrawnId = write(app.home, (db) =>
      upsertCareerNode(
        {
          kind: "certification",
          name: "Storm Lantern",
          identityKey: certificateKey({ name: "Storm Lantern", issuer: GIVER, credentialId: "SL-7", from: "2019" }),
          validFrom: "2019",
          attributes: { issuer: GIVER, credentialId: "SL-7" },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      ).id,
    );
    sayNoToFact(app.home, withdrawnId, { now: NOW });

    const wFirst = await app.here("POST", "/api/certificate", { key: app.key, body: { name: "Storm Lantern" } });
    expect(wFirst.status).toBe(200);
    expect(wFirst.json.link).not.toBe(`sosia:fact/${withdrawnId}`);
    expect(read(app.home, (db) => openSource(db, wFirst.json.link))).toMatchObject({
      fact: { certificate: { issuer: null, credentialId: null }, node: { validFrom: null, validTo: null } },
    });
    const wSugId = read(app.home, (db) =>
      (db.prepare("SELECT id FROM suggestions WHERE from_source LIKE 'sosia:owner/%' ORDER BY id DESC LIMIT 1").get() as { id: number }).id,
    );
    takeBack(app.home, wSugId);
    expect(read(app.home, (db) => getCareerNode(factIdOf(wFirst.json.link), { db }))).toBeNull();
    expect(read(app.home, (db) => getCareerNode(withdrawnId, { db })?.invalidatedAt)).not.toBeNull();
    const wThird = await app.here("POST", "/api/certificate", { key: app.key, body: { name: "Storm Lantern" } });
    expect(wThird.status).toBe(200);
    expect(wThird.json.link).not.toBe(`sosia:fact/${withdrawnId}`);
    read(app.home, (db) => {
      const node = getCareerNode(factIdOf(wThird.json.link), { db })!;
      expect(node.attributes.issuer).toBeUndefined();
      expect(node.attributes.credentialId).toBeUndefined();
      expect(node.validFrom).toBeNull();
    });
  });

  it("does not fail with 409 when a denied name-only certificate coexists with a withdrawn certificate with an issuer", async () => {
    const app = await started();
    const { deniedId, withdrawnId } = write(app.home, (db) => {
      const denied = upsertCareerNode(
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
        { nodeId: denied.id },
        { sourceKind: "owner", source: "sosia:suggestion/902", passage: "The owner said not so.", stance: "denies" },
        { db, now: NOW },
      );
      const withdrawn = upsertCareerNode(
        {
          kind: "certification",
          name: "Foghorn Drill",
          identityKey: certificateKey({ name: "Foghorn Drill", issuer: GIVER }),
          attributes: { issuer: GIVER, credentialId: null },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      );
      return { deniedId: denied.id, withdrawnId: withdrawn.id };
    });
    sayNoToFact(app.home, withdrawnId, { now: NOW });

    const res = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Foghorn Drill", issuer: GIVER },
    });
    expect(res.status).toBe(200);
    read(app.home, (db) => {
      expect(openSource(db, res.json.link)).toMatchObject({
        fact: { certificate: { issuer: GIVER, credentialId: null } },
      });
      expect(getCareerNode(withdrawnId, { db })?.invalidatedAt).not.toBeNull();
    });

    // Take back restores the denied row and typing a third time still succeeds.
    const sugId = read(app.home, (db) =>
      (db.prepare("SELECT id FROM suggestions WHERE from_source LIKE 'sosia:owner/%' ORDER BY id DESC LIMIT 1").get() as { id: number }).id,
    );
    takeBack(app.home, sugId);
    expect(read(app.home, (db) => statesFor(db)({ nodeId: deniedId }).state)).toBe("denied");
    const again = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Foghorn Drill", issuer: GIVER },
    });
    expect(again.status).toBe(200);
  });

  it("answers the same whatever is guessed of a number or a date that only a held paper gives (rt-103)", async () => {
    const app = await started();
    const open = addText(app.home, { name: "badge.txt", text: "Beacon Safety" }, { now: NOW });
    const paper = addText(app.home, { name: "scan.txt", text: "Beacon Safety\nCredential ID: SHB-99\nIssued 2021" }, { now: NOW });
    const id = write(app.home, (db) => {
      const node = upsertCareerNode(
        { kind: "certification", name: "Beacon Safety", identityKey: certificateKey({ name: "Beacon Safety", credentialId: "SHB-99", from: "2021" }), validFrom: "2021", attributes: { credentialId: "SHB-99" }, confirmationState: "proposed" },
        { db, now: NOW },
      );
      for (const doc of [open, paper]) addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Beacon Safety" }, { db, now: NOW });
      return node.id;
    });
    holdPaper(app.home, paper.id);
    const before = hashDb(app.home);
    const replies = [];
    for (const guess of [{ credentialId: "SHB-99" }, { credentialId: "SHB-00" }, { from: "2021" }, { from: "1999" }, {}]) {
      const res = await app.here("POST", "/api/certificate", { key: app.key, body: { name: "Beacon Safety", ...guess } });
      replies.push({ status: res.status, json: res.json });
    }
    expect(new Set(replies.map((one) => JSON.stringify(one))).size).toBe(1);
    expect(replies[0]).toMatchObject({ status: 409, json: { link: `sosia:fact/${id}` } });
    expect(hashDb(app.home)).toBe(before);
  });

  it("answers as if new for a certificate matching a held one, revealing nothing in text, count, or status", async () => {
    const app = await started();
    const secretIssuer = "Secret Harbour Board";
    const secretNumber = "SHB-99";

    // 1. Held via holdPaper.
    const paperDoc = addText(
      app.home,
      { name: "secret-beacon.pdf", text: `${secretIssuer}\nAwarded to ${OWNER}\nBeacon Safety 3\nCredential ID: ${secretNumber}` },
      { now: NOW },
    );
    const heldPaperCertId = write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Beacon Safety 3",
          identityKey: certificateKey({ name: "Beacon Safety 3", issuer: secretIssuer, credentialId: secretNumber, from: "2021" }),
          validFrom: "2021",
          attributes: { issuer: secretIssuer, credentialId: secretNumber },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: "document", source: `${paperDoc.link}#line=3`, passage: "Beacon Safety 3" },
        { db, now: NOW },
      );
      return node.id;
    });
    holdPaper(app.home, paperDoc.id);
    expect(read(app.home, (db) => statesFor(db)({ nodeId: heldPaperCertId }).state)).toBe("held");

    const fromPaper = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Beacon Safety", version: "3" },
    });
    expect(fromPaper.status).toBe(200);
    expect(Object.keys(fromPaper.json)).toEqual(["link", "suggestion"]);
    expect(fromPaper.json.link).not.toBe(`sosia:fact/${heldPaperCertId}`);
    const paperReplyText = JSON.stringify(fromPaper.json);
    expect(paperReplyText).not.toContain(`sosia:fact/${heldPaperCertId}`);
    expect(paperReplyText).not.toContain(secretIssuer);
    expect(paperReplyText).not.toContain(secretNumber);
    expect(paperReplyText).not.toMatch(/held|exists|secret-beacon|2021/i);

    // Compare against a clean twin without any held certificate: same status, shape, and keys.
    const cleanTwin = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour Buoy", version: "1" },
    });
    expect(fromPaper.status).toBe(cleanTwin.status);
    expect(Object.keys(fromPaper.json)).toEqual(Object.keys(cleanTwin.json));

    read(app.home, (db) => {
      expect(openSource(db, fromPaper.json.link)).toMatchObject({
        fact: { certificate: { issuer: null, credentialId: null }, node: { validFrom: null, validTo: null } },
      });
    });

    // Second POST returns 409 exists pointing to the new link, never the held link.
    const paperDup = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Beacon Safety", version: "3" },
    });
    expect(paperDup.status).toBe(409);
    expect(paperDup.json.error.code).toBe("exists");
    expect(paperDup.json.link).toBe(fromPaper.json.link);
    expect(JSON.stringify(paperDup.json)).not.toContain(`sosia:fact/${heldPaperCertId}`);

    // Reading view counts and lists only the typed certificate, never the held one.
    const reading = await app.here("GET", "/api/reading", { key: app.key });
    expect(reading.status).toBe(200);
    const certKind = reading.json.kinds.find((k: { id: string }) => k.id === "certificates");
    expect(certKind.missingPapers.filter((m: { name: string }) => m.name === "Beacon Safety 3")).toEqual([
      { name: "Beacon Safety 3", held: false },
    ]);

    // 2. Held via holdRecording.
    const rec = addTranscript(
      app.home,
      { name: "private-chat.txt", text: `${OWNER}: I hold Mooring Rigging 2 from ${secretIssuer}.`, date: "2025-05-01" },
      { now: NOW },
    );
    const heldRecCertId = write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Mooring Rigging 2",
          identityKey: certificateKey({ name: "Mooring Rigging 2", issuer: secretIssuer }),
          attributes: { issuer: secretIssuer, credentialId: null },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: "document", source: `${rec.link}#turn=0`, passage: "Mooring Rigging 2" },
        { db, now: NOW },
      );
      return node.id;
    });
    holdRecording(app.home, rec.id);
    expect(read(app.home, (db) => statesFor(db)({ nodeId: heldRecCertId }).state)).toBe("held");

    const fromRec = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Mooring Rigging", version: "2", issuer: secretIssuer },
    });
    expect(fromRec.status).toBe(200);
    expect(Object.keys(fromRec.json)).toEqual(["link", "suggestion"]);
    expect(fromRec.json.link).not.toBe(`sosia:fact/${heldRecCertId}`);

    const recDup = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Mooring Rigging", version: "2", issuer: secretIssuer },
    });
    expect(recDup.status).toBe(409);
    expect(recDup.json.error.code).toBe("exists");
    expect(recDup.json.link).toBe(fromRec.json.link);

    // 3. Held via held_evidence and piece_copy.
    const heldCopyCertId = write(app.home, (db) => {
      const origNode = upsertCareerNode(
        { kind: "skill", name: "Buoy Tending", confirmationState: "proposed" },
        { db, now: NOW },
      );
      const origEv = addCareerEvidence(
        { nodeId: origNode.id },
        { sourceKind: "document", source: "sosia:document/9999", passage: "Deck Log 4" },
        { db, now: NOW },
      );
      db.prepare("INSERT INTO held_evidence (evidence_id, recording_id, reason, source) VALUES (?, ?, ?, ?)").run(
        origEv.id,
        rec.id,
        "its recording is held",
        rec.link,
      );
      const cert = upsertCareerNode(
        {
          kind: "certification",
          name: "Deck Log 4",
          identityKey: certificateKey({ name: "Deck Log 4", issuer: GIVER }),
          attributes: { issuer: GIVER, credentialId: null },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      );
      const copyEv = addCareerEvidence(
        { nodeId: cert.id },
        { sourceKind: "document", source: "sosia:document/9999", passage: "Deck Log 4" },
        { db, now: NOW },
      );
      db.prepare("INSERT INTO piece_copy (copy_id, original_id) VALUES (?, ?)").run(copyEv.id, origEv.id);
      return cert.id;
    });
    expect(read(app.home, (db) => statesFor(db)({ nodeId: heldCopyCertId }).state)).toBe("held");

    const fromCopy = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Deck Log", version: "4", issuer: GIVER },
    });
    expect(fromCopy.status).toBe(200);
    expect(Object.keys(fromCopy.json)).toEqual(["link", "suggestion"]);
    expect(fromCopy.json.link).not.toBe(`sosia:fact/${heldCopyCertId}`);

    const copyDup = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Deck Log", version: "4", issuer: GIVER },
    });
    expect(copyDup.status).toBe(409);
    expect(copyDup.json.error.code).toBe("exists");
    expect(copyDup.json.link).toBe(fromCopy.json.link);
  });

  it("refuses control characters in text fields with the same plain 400 error and writes nothing", async () => {
    const app = await started();
    const before = hashDb(app.home);

    const badBodies = [
      { name: "Harbour\u0000safety" },
      { name: "Harbour\nsafety" },
      { name: "Harbour safety\n" },
      { name: "\tHarbour safety" },
      { name: "Harbour\u007fsafety" },
      { name: "Harbour\u0085safety" },
      { name: "Harbour safety", issuer: "Tidewell\rInstitute" },
      { name: "Harbour safety", version: "5\u0007" },
      { name: "Harbour safety", credentialId: "TI\u001b101" },
      { name: "Harbour safety", from: "2014-06\n" },
      { name: "Harbour safety", to: "\t2018-06" },
    ];
    for (const body of badBodies) {
      const res = await app.here("POST", "/api/certificate", { key: app.key, body });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.json).toEqual({ error: { code: "bad_request", message: "That is not a certificate." } });
    }
    expect(hashDb(app.home)).toBe(before);
  });

  it("keeps a confirmed certificate's issuer and number on an edited accept that omits them (review 2 blocker 1)", async () => {
    const app = await started();
    const certId = write(app.home, (db) =>
      upsertCareerNode(
        {
          kind: "certification",
          name: "Kiln Safety",
          identityKey: certificateKey({ name: "Kiln Safety", issuer: GIVER, credentialId: "KS-42", from: "2020", to: "2023" }),
          validFrom: "2020",
          validTo: "2023",
          attributes: { issuer: GIVER, credentialId: "KS-42" },
          confirmationState: "owner_confirmed",
        },
        { db, now: NOW },
      ).id,
    );
    const doc = addText(app.home, { name: "renewal.txt", text: "Kiln Safety certificate 2020-2023." }, { now: NOW });
    suggest(
      app.home,
      {
        source: `${doc.link}#line=1`,
        change: { do: "fact", kind: "certification", name: "Kiln Safety", from: "2020", to: "2023" },
        passage: "Kiln Safety certificate 2020-2023.",
      },
      { now: NOW },
    );
    const sugId = read(app.home, (db) => listSuggestions(db, "waiting")[0]!.id);
    accept(
      app.home,
      [sugId],
      {
        change: { do: "fact", kind: "certification", name: "Kiln Safety", from: "2020", to: "2024", summary: "Renewed" },
        now: NOW,
      },
    );
    read(app.home, (db) => {
      const node = getCareerNode(certId, { db })!;
      expect(node.attributes.issuer).toBe(GIVER);
      expect(node.attributes.credentialId).toBe("KS-42");
      expect(node.validTo).toBe("2024");
      expect(node.summary).toBe("Renewed");
    });
  });

  it("still refuses editing a certificate onto a key held by a withdrawn certificate when a live copy exists under :2 (review 2 blocker 2)", async () => {
    const app = await started();
    const withdrawnId = write(app.home, (db) =>
      upsertCareerNode(
        {
          kind: "certification",
          name: "Foghorn Drill",
          identityKey: certificateKey({ name: "Foghorn Drill", issuer: GIVER }),
          attributes: { issuer: GIVER, credentialId: null },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      ).id,
    );
    sayNoToFact(app.home, withdrawnId, { now: NOW });

    const live = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Foghorn Drill", issuer: GIVER },
    });
    expect(live.status).toBe(200);

    const otherBoard = "Other Harbour Board";
    write(app.home, (db) =>
      upsertCareerNode(
        {
          kind: "certification",
          name: "Foghorn Drill",
          identityKey: certificateKey({ name: "Foghorn Drill", issuer: otherBoard }),
          attributes: { issuer: otherBoard, credentialId: null },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      ),
    );
    const doc = addText(app.home, { name: "other-board.txt", text: `Foghorn Drill from ${otherBoard}.` }, { now: NOW });
    suggest(
      app.home,
      {
        source: `${doc.link}#line=1`,
        change: { do: "fact", kind: "certification", name: "Foghorn Drill", issuer: otherBoard },
        passage: `Foghorn Drill from ${otherBoard}.`,
      },
      { now: NOW },
    );
    const sugId = read(app.home, (db) => listSuggestions(db, "waiting")[0]!.id);
    expect(() =>
      accept(app.home, [sugId], {
        change: { do: "fact", kind: "certification", name: "Foghorn Drill", issuer: GIVER },
        now: NOW,
      }),
    ).toThrow(DecisionError);

    read(app.home, (db) => {
      const liveGiver = listCareerNodes({ kind: "certification" }, { db }).filter(
        (n) => !n.invalidatedAt && n.name === "Foghorn Drill" && n.attributes.issuer === GIVER,
      );
      expect(liveGiver).toHaveLength(1);
    });
  });

  it("supports typing, another: true, and takeBack in any order alongside a denied certificate with no UNIQUE key error (review 2 blocker 3)", async () => {
    const app = await started();
    const deniedId = write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Anchor Watch",
          identityKey: certificateKey({ name: "Anchor Watch" }),
          attributes: { issuer: null, credentialId: null },
          confirmationState: "owner_confirmed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: "owner", source: "sosia:suggestion/903", passage: "The owner said not so.", stance: "denies" },
        { db, now: NOW },
      );
      return node.id;
    });

    const first = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Anchor Watch", issuer: GIVER },
    });
    expect(first.status).toBe(200);
    expect(first.json.link).not.toBe(`sosia:fact/${deniedId}`);

    const second = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Anchor Watch", another: true },
    });
    expect(second.status).toBe(200);
    expect(second.json.link).not.toBe(`sosia:fact/${deniedId}`);
    expect(second.json.link).not.toBe(first.json.link);

    const [sug1, sug2] = read(app.home, (db) =>
      (db.prepare("SELECT id FROM suggestions WHERE from_source LIKE 'sosia:owner/%' ORDER BY id ASC").all() as Array<{ id: number }>).map(
        (r) => r.id,
      ),
    );

    // Taking back the first typed entry must not collide with the second or touch the denied row.
    expect(() => takeBack(app.home, sug1!)).not.toThrow();
    read(app.home, (db) => {
      expect(getCareerNode(factIdOf(first.json.link), { db })).toBeNull();
      expect(statesFor(db)({ nodeId: deniedId }).state).toBe("denied");
      expect(getCareerNode(factIdOf(second.json.link), { db })).not.toBeNull();
    });

    expect(() => takeBack(app.home, sug2!)).not.toThrow();
    read(app.home, (db) => {
      expect(getCareerNode(factIdOf(second.json.link), { db })).toBeNull();
      expect(statesFor(db)({ nodeId: deniedId }).state).toBe("denied");
    });

    const third = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Anchor Watch", issuer: GIVER },
    });
    expect(third.status).toBe(200);
    expect(third.json.link).not.toBe(`sosia:fact/${deniedId}`);
  });

  it("refuses takeBackAnswer of a source_no withdrawal when the owner has since typed the same certificate (review 2 blocker 4)", async () => {
    const app = await started();
    const doc1 = addText(app.home, { name: "claim.txt", text: `Storm Bell from ${GIVER}.` }, { now: NOW });
    const doc2 = addText(app.home, { name: "correction.txt", text: "Never earned Storm Bell." }, { now: NOW });
    const proposedId = write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Storm Bell",
          identityKey: certificateKey({ name: "Storm Bell", issuer: GIVER }),
          attributes: { issuer: GIVER, credentialId: null },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: "document", source: `${doc1.link}#line=1`, passage: `Storm Bell from ${GIVER}.` },
        { db, now: NOW },
      );
      return node.id;
    });
    expect(
      suggest(
        app.home,
        {
          source: `${doc2.link}#line=1`,
          change: { do: "evidence", kind: "certification", name: "Storm Bell", stance: "denies" },
          passage: "Never earned Storm Bell.",
        },
        { now: NOW },
      ),
    ).toBe("added");

    const line = read(app.home, (db) =>
      careerCards(db, { limit: 50 }).cards.flatMap((c) => c.lines).find((l) => l.kind === "certification" && l.name === "Storm Bell")!,
    );
    expect(line).toBeDefined();
    const q = read(app.home, (db) => conflictsOf(db, line)).find((one) => one.kind === "source_no")!;
    expect(q).toBeDefined();

    const answered = answerQuestion(app.home, { print: line.key, question: q.question, choice: "goes" }, { now: NOW });
    expect(read(app.home, (db) => getCareerNode(proposedId, { db })?.invalidatedAt)).not.toBeNull();

    const typed = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Storm Bell", issuer: GIVER },
    });
    expect(typed.status).toBe(200);
    const typedId = factIdOf(typed.json.link);
    const typedSugId = read(app.home, (db) =>
      (db.prepare("SELECT id FROM suggestions WHERE from_source LIKE 'sosia:owner/%' ORDER BY id DESC LIMIT 1").get() as { id: number }).id,
    );

    const beforeUndo = hashDb(app.home);
    let caught: unknown;
    try {
      takeBackAnswer(app.home, answered.print, q.question, { now: NOW });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CardQuestionError);
    expect((caught as CardQuestionError).code).toBe("decided");
    expect((caught as CardQuestionError).message).toBe("A later change rests on this line; take that one back first.");
    expect(hashDb(app.home)).toBe(beforeUndo);
    read(app.home, (db) => {
      const live = listCareerNodes({ kind: "certification" }, { db }).filter((n) => !n.invalidatedAt && n.name === "Storm Bell");
      expect(live.map((n) => n.id)).toEqual([typedId]);
    });

    // Taking back the typed certificate first lets the withdrawal undo succeed cleanly.
    takeBack(app.home, typedSugId);
    expect(() => takeBackAnswer(app.home, answered.print, q.question, { now: NOW })).not.toThrow();
    expect(read(app.home, (db) => getCareerNode(proposedId, { db })?.invalidatedAt)).toBeNull();
  });

  it("behaves identically when typing a denied certificate with or without a held certificate beside it (review 2 blocker 5)", async () => {
    const runCase = async (withHeld: boolean) => {
      const app = await started({ name: withHeld ? "twin-with-held" : "twin-without-held" });
      const deniedId = write(app.home, (db) => {
        const node = upsertCareerNode(
          {
            kind: "certification",
            name: "Beacon Safety 3",
            identityKey: certificateKey({ name: "Beacon Safety 3" }),
            attributes: { issuer: null, credentialId: null },
            confirmationState: "owner_confirmed",
          },
          { db, now: NOW },
        );
        addCareerEvidence(
          { nodeId: node.id },
          { sourceKind: "owner", source: "sosia:suggestion/905", passage: "The owner said not so.", stance: "denies" },
          { db, now: NOW },
        );
        return node.id;
      });
      if (withHeld) {
        const secretDoc = addText(
          app.home,
          { name: "secret-beacon.txt", text: `Secret Board\nAwarded to ${OWNER}\nBeacon Safety 3` },
          { now: NOW },
        );
        const heldId = write(app.home, (db) => {
          const node = upsertCareerNode(
            {
              kind: "certification",
              name: "Beacon Safety 3",
              identityKey: certificateKey({ name: "Beacon Safety 3", issuer: "Secret Board" }),
              attributes: { issuer: "Secret Board", credentialId: null },
              confirmationState: "proposed",
            },
            { db, now: NOW },
          );
          addCareerEvidence(
            { nodeId: node.id },
            { sourceKind: "document", source: `${secretDoc.link}#line=3`, passage: "Beacon Safety 3" },
            { db, now: NOW },
          );
          return node.id;
        });
        holdPaper(app.home, secretDoc.id);
        expect(read(app.home, (db) => statesFor(db)({ nodeId: heldId }).state)).toBe("held");
      }

      const res = await app.here("POST", "/api/certificate", {
        key: app.key,
        body: { name: "Beacon Safety", version: "3" },
      });
      const reading = await app.here("GET", "/api/reading", { key: app.key });
      const certReading = reading.json.kinds.find((k: { id: string }) => k.id === "certificates");
      const snapshot = read(app.home, (db) => {
        const st = statesFor(db);
        return {
          status: res.status,
          keys: Object.keys(res.json),
          reusedDenied: res.json.link === `sosia:fact/${deniedId}`,
          deniedState: st({ nodeId: deniedId }).state,
          readingMissing: certReading.missingPapers.filter((m: { name: string }) => m.name === "Beacon Safety 3"),
          searchCount: find(db, "Beacon Safety 3").length,
          visibleFacts: listFacts(db, { kind: "certification" })
            .items.filter((f) => f.name === "Beacon Safety 3" && st({ nodeId: factIdOf(f.link) }).state !== "held")
            .map((f) => ({ name: f.name, state: st({ nodeId: factIdOf(f.link) }).state, answer: f.answer, confirmed: f.confirmed, certificate: f.certificate })),
        };
      });
      await closeServer();
      return snapshot;
    };

    const withoutHeld = await runCase(false);
    const withHeld = await runCase(true);
    expect(withoutHeld.status).toBe(200);
    expect(withoutHeld.reusedDenied).toBe(false);
    expect(withoutHeld.deniedState).toBe("denied");
    expect(withHeld).toEqual(withoutHeld);
  });

  it("joins a later paper onto the live typed certificate rather than a denied or held copy across both accept and careerCards", async () => {
    const app = await started();

    // 1. Denied cert + typed live cert -> later paper accepted via accept() joins the live typed cert.
    const deniedId = write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Harbour Bell",
          identityKey: certificateKey({ name: "Harbour Bell", issuer: GIVER }),
          attributes: { issuer: GIVER, credentialId: null },
          confirmationState: "owner_confirmed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: "owner", source: "sosia:suggestion/906", passage: "The owner said not so.", stance: "denies" },
        { db, now: NOW },
      );
      return node.id;
    });
    const typed1 = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour Bell", issuer: GIVER },
    });
    expect(typed1.status).toBe(200);
    const typed1Id = factIdOf(typed1.json.link);
    expect(typed1Id).not.toBe(deniedId);

    const paper1 = addText(
      app.home,
      { name: "harbour-bell.txt", text: `${GIVER}\nCertificate of Completion\nAwarded to ${OWNER}\nHarbour Bell\nIssued 2024` },
      { now: NOW },
    );
    expect(
      suggest(
        app.home,
        {
          source: `${paper1.link}#line=4`,
          change: { do: "fact", kind: "certification", name: "Harbour Bell", issuer: GIVER, from: "2024" },
          passage: "Harbour Bell",
        },
        { now: NOW },
      ),
    ).toBe("added");
    const sug1 = read(app.home, (db) => listSuggestions(db, "waiting").find((s) => s.change.do === "fact" && s.change.name === "Harbour Bell")!);
    expect(accept(app.home, [sug1.id], { now: NOW })[0]!.link).toBe(typed1.json.link);
    read(app.home, (db) => {
      expect(paperOf(db, typed1Id)).toBe(paper1.link);
      expect(paperOf(db, deniedId)).toBeNull();
      expect(statesFor(db)({ nodeId: deniedId }).state).toBe("denied");
      const all = listCareerNodes({ kind: "certification" }, { db }).filter((n) => n.name === "Harbour Bell" && !n.invalidatedAt);
      expect(all.map((n) => n.id).sort((a, b) => a - b)).toEqual([deniedId, typed1Id].sort((a, b) => a - b));
    });

    // 2. Denied cert + typed live cert -> later paper accepted via careerCards / answerCard joins the live typed cert.
    const deniedCardId = write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Tide Gauge",
          identityKey: certificateKey({ name: "Tide Gauge", issuer: GIVER }),
          attributes: { issuer: GIVER, credentialId: null },
          confirmationState: "owner_confirmed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: "owner", source: "sosia:suggestion/907", passage: "The owner said not so.", stance: "denies" },
        { db, now: NOW },
      );
      return node.id;
    });
    const typed2 = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Tide Gauge", issuer: GIVER },
    });
    expect(typed2.status).toBe(200);
    const typed2Id = factIdOf(typed2.json.link);

    const paper2 = addText(
      app.home,
      { name: "tide-gauge.txt", text: `${GIVER}\nCertificate of Completion\nAwarded to ${OWNER}\nTide Gauge\nIssued 2025` },
      { now: NOW },
    );
    expect(
      suggest(
        app.home,
        {
          source: `${paper2.link}#line=4`,
          change: { do: "fact", kind: "certification", name: "Tide Gauge", issuer: GIVER, from: "2025" },
          passage: "Tide Gauge",
        },
        { now: NOW },
      ),
    ).toBe("added");
    const cardLines = read(app.home, (db) =>
      careerCards(db, { limit: 50 }).cards.flatMap((c) => c.lines).filter((l) => l.kind === "certification" && l.name === "Tide Gauge"),
    );
    expect(cardLines).toHaveLength(1);
    expect(cardLines[0]!.fact?.link).toBe(typed2.json.link);
    const cardResult = answerCard(app.home, { lines: [{ key: cardLines[0]!.key, yes: true }] }, { now: NOW });
    expect(cardResult.lines[0]?.state).toBe("saved");
    read(app.home, (db) => {
      expect(paperOf(db, typed2Id)).toBe(paper2.link);
      expect(paperOf(db, deniedCardId)).toBeNull();
      expect(statesFor(db)({ nodeId: deniedCardId }).state).toBe("denied");
      const all = listCareerNodes({ kind: "certification" }, { db }).filter((n) => n.name === "Tide Gauge" && !n.invalidatedAt);
      expect(all.map((n) => n.id).sort((a, b) => a - b)).toEqual([deniedCardId, typed2Id].sort((a, b) => a - b));
    });

    // 3. Held cert + typed live cert -> later paper joins the live typed cert.
    const secretDoc = addText(
      app.home,
      { name: "held-compass.txt", text: `${GIVER}\nAwarded to ${OWNER}\nCompass Check` },
      { now: NOW },
    );
    const heldId = write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Compass Check",
          identityKey: certificateKey({ name: "Compass Check", issuer: GIVER }),
          attributes: { issuer: GIVER, credentialId: null },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: "document", source: `${secretDoc.link}#line=3`, passage: "Compass Check" },
        { db, now: NOW },
      );
      return node.id;
    });
    holdPaper(app.home, secretDoc.id);

    const typed3 = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Compass Check", issuer: GIVER },
    });
    expect(typed3.status).toBe(200);
    const typed3Id = factIdOf(typed3.json.link);
    expect(typed3Id).not.toBe(heldId);

    const paper3 = addText(
      app.home,
      { name: "compass-check.txt", text: `${GIVER}\nCertificate of Completion\nAwarded to ${OWNER}\nCompass Check\nIssued 2025` },
      { now: NOW },
    );
    expect(
      suggest(
        app.home,
        {
          source: `${paper3.link}#line=4`,
          change: { do: "fact", kind: "certification", name: "Compass Check", issuer: GIVER, from: "2025" },
          passage: "Compass Check",
        },
        { now: NOW },
      ),
    ).toBe("added");
    const sug3 = read(app.home, (db) => listSuggestions(db, "waiting").find((s) => s.change.do === "fact" && s.change.name === "Compass Check")!);
    expect(accept(app.home, [sug3.id], { now: NOW })[0]!.link).toBe(typed3.json.link);
    read(app.home, (db) => {
      expect(paperOf(db, typed3Id)).toBe(paper3.link);
      expect(statesFor(db)({ nodeId: heldId }).state).toBe("held");
    });
  });

  it("never reuses a denied certificate for a yes, with or without a held one beside it (review 3 blocker 1, A)", async () => {
    // Repro A: Twin A has denied #D; Twin B has #D + held #H. Accepting a free paper must leave #D denied and make a fresh cert on BOTH.
    const runReproA = async (withHeld: boolean) => {
      const app = await started({ name: withHeld ? "r3-a-held" : "r3-a-plain" });
      const deniedId = write(app.home, (db) => {
        const node = upsertCareerNode(
          {
            kind: "certification",
            name: "Reef Watch",
            identityKey: certificateKey({ name: "Reef Watch" }),
            attributes: { issuer: null, credentialId: null },
            confirmationState: "owner_confirmed",
          },
          { db, now: NOW },
        );
        addCareerEvidence(
          { nodeId: node.id },
          { sourceKind: "owner", source: "sosia:suggestion/911", passage: "The owner said not so.", stance: "denies" },
          { db, now: NOW },
        );
        return node.id;
      });
      if (withHeld) {
        const heldDoc = addText(
          app.home,
          { name: "held-reef-watch.txt", text: `${GIVER}\nAwarded to ${OWNER}\nReef Watch` },
          { now: NOW },
        );
        write(app.home, (db) => {
          const node = upsertCareerNode(
            {
              kind: "certification",
              name: "Reef Watch",
              identityKey: certificateKey({ name: "Reef Watch", issuer: GIVER }),
              attributes: { issuer: GIVER, credentialId: null },
              confirmationState: "proposed",
            },
            { db, now: NOW },
          );
          addCareerEvidence(
            { nodeId: node.id },
            { sourceKind: "document", source: `${heldDoc.link}#line=3`, passage: "Reef Watch" },
            { db, now: NOW },
          );
        });
        holdPaper(app.home, heldDoc.id);
      }
      const paper = addText(
        app.home,
        { name: "free-reef-watch.txt", text: `${GIVER}\nCertificate of Completion\nAwarded to ${OWNER}\nReef Watch` },
        { now: NOW },
      );
      expect(
        suggest(
          app.home,
          {
            source: `${paper.link}#line=4`,
            change: { do: "fact", kind: "certification", name: "Reef Watch", issuer: GIVER },
            passage: "Reef Watch",
          },
          { now: NOW },
        ),
      ).toBe("added");
      const sugId = read(app.home, (db) => listSuggestions(db, "waiting").find((s) => s.change.do === "fact" && s.change.name === "Reef Watch")!.id);
      const [accepted] = accept(app.home, [sugId], { now: NOW });
      const snap = read(app.home, (db) => {
        const st = statesFor(db);
        return {
          reusedDenied: accepted!.link === `sosia:fact/${deniedId}`,
          deniedState: st({ nodeId: deniedId }).state,
          visibleCerts: listFacts(db, { kind: "certification" })
            .items.filter((f) => f.name === "Reef Watch" && st({ nodeId: factIdOf(f.link) }).state !== "held")
            .map((f) => ({ name: f.name, state: st({ nodeId: factIdOf(f.link) }).state, issuer: f.certificate?.issuer ?? null })),
        };
      });
      await closeServer();
      return snap;
    };

    const plainA = await runReproA(false);
    const heldA = await runReproA(true);
    expect(plainA.reusedDenied).toBe(false);
    expect(plainA.deniedState).toBe("denied");
    expect(heldA).toEqual(plainA);

  });

  it("never shows or brings back a certificate that is only held (review 3 blocker 1, B)", async () => {
    const app = await started();
    const secretDoc = addText(
      app.home,
      { name: "secret-beacon.txt", text: `Secret Board\nAwarded to ${OWNER}\nBeacon Secret\nCredential ID: SB-99\nIssued 2021` },
      { now: NOW },
    );
    const heldId = write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Beacon Secret",
          identityKey: certificateKey({ name: "Beacon Secret", issuer: "Secret Board", credentialId: "SB-99", from: "2021" }),
          validFrom: "2021",
          attributes: { issuer: "Secret Board", credentialId: "SB-99" },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: "document", source: `${secretDoc.link}#line=3`, passage: "Beacon Secret" },
        { db, now: NOW },
      );
      return node.id;
    });
    holdPaper(app.home, secretDoc.id);

    const freeDocB = addText(app.home, { name: "free-beacon.txt", text: "Beacon Secret mentioned here." }, { now: NOW });
    suggest(
      app.home,
      {
        source: `${freeDocB.link}#line=1`,
        change: { do: "fact", kind: "certification", name: "Beacon Secret" },
        passage: "Beacon Secret mentioned here.",
      },
      { now: NOW },
    );
    read(app.home, (db) => {
      const waitItem = listWaiting(db).items.find((w) => w.kind === "certification" && w.change?.do === "fact" && w.change.name === "Beacon Secret");
      expect(waitItem?.existing).toBeUndefined();
      const waitJson = JSON.stringify(waitItem ?? {});
      expect(waitJson).not.toContain("Secret Board");
      expect(waitJson).not.toContain("SB-99");
      expect(waitJson).not.toContain("2021");
    });
    const sugB = read(app.home, (db) => listSuggestions(db, "waiting").find((s) => s.change.do === "fact" && s.change.name === "Beacon Secret")!.id);
    const [accB] = accept(app.home, [sugB], { now: NOW });
    expect(accB!.link).not.toBe(`sosia:fact/${heldId}`);
    read(app.home, (db) => {
      expect(statesFor(db)({ nodeId: heldId }).state).toBe("held");
      const created = getCareerNode(factIdOf(accB!.link), { db })!;
      expect(created.attributes.issuer).toBeUndefined();
      expect(created.attributes.credentialId).toBeUndefined();
      expect(created.validFrom).toBeNull();
    });

  });

  it("takes in nothing by itself after the owner's no, and makes a fresh certificate on their yes (review 3 blocker 1, C)", async () => {
    const app = await started();
    const deniedC = write(app.home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: "Reef Pilot",
          identityKey: certificateKey({ name: "Reef Pilot", issuer: GIVER, credentialId: "RP-9", from: "2020" }),
          validFrom: "2020",
          attributes: { issuer: GIVER, credentialId: "RP-9" },
          confirmationState: "owner_confirmed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: node.id },
        { sourceKind: "owner", source: "sosia:suggestion/912", passage: "The owner said not so.", stance: "denies" },
        { db, now: NOW },
      );
      return node.id;
    });
    const freeDocC = addText(
      app.home,
      { name: "free-reef-pilot.txt", text: `${GIVER}\nCertificate of Completion\nAwarded to ${OWNER}\n${GIVER} Reef Pilot valid until 2025` },
      { now: NOW },
    );
    expect(
      suggest(
        app.home,
        {
          source: `${freeDocC.link}#line=4`,
          change: { do: "fact", kind: "certification", name: "Reef Pilot", issuer: GIVER, to: "2025" },
          passage: `${GIVER} Reef Pilot valid until 2025`,
        },
        { now: NOW },
      ),
    ).toBe("added");

    // Rule B: automatic pass must NEVER take in a certificate the owner denied.
    setAuto(app.home, { enabled: true, level: "wide" }, { now: NOW });
    const pass = await runAuto(app.home, { level: "wide", now: NOW });
    expect(pass.taken).toBe(0);
    expect(read(app.home, (db) => statesFor(db)({ nodeId: deniedC }).state)).toBe("denied");

    // Explicit owner accept() creates a fresh cert with to = "2025" and none of #D's denied details.
    const sugC = read(app.home, (db) => listSuggestions(db, "waiting").find((s) => s.change.do === "fact" && s.change.name === "Reef Pilot")!.id);
    const [accC] = accept(app.home, [sugC], { now: NOW });
    expect(accC!.link).not.toBe(`sosia:fact/${deniedC}`);
    read(app.home, (db) => {
      expect(statesFor(db)({ nodeId: deniedC }).state).toBe("denied");
      const created = getCareerNode(factIdOf(accC!.link), { db })!;
      expect(created.validTo).toBe("2025");
      expect(created.validFrom).toBeNull();
      expect(created.attributes.credentialId).toBeUndefined();
      expect(created.attributes.issuer).toBe(GIVER);
    });
  });

  it("refuses takeBack of a denies decision when the owner has since typed the same certificate (review 3 blocker 2)", async () => {
    const app = await started();
    const first = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour Watch", issuer: GIVER },
    });
    expect(first.status).toBe(200);
    const firstId = factIdOf(first.json.link);

    const denyDoc = addText(app.home, { name: "deny-watch.txt", text: "Never earned Harbour Watch." }, { now: NOW });
    expect(
      suggest(
        app.home,
        {
          source: `${denyDoc.link}#line=1`,
          change: { do: "evidence", kind: "certification", name: "Harbour Watch", stance: "denies" },
          passage: "Never earned Harbour Watch.",
        },
        { now: NOW },
      ),
    ).toBe("added");
    const denySugId = read(app.home, (db) => listSuggestions(db, "waiting").find((s) => s.change.do === "evidence")!.id);
    accept(app.home, [denySugId], { now: NOW });
    expect(read(app.home, (db) => statesFor(db)({ nodeId: firstId }).state)).toBe("denied");

    const second = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Harbour Watch", issuer: GIVER },
    });
    expect(second.status).toBe(200);
    const secondId = factIdOf(second.json.link);
    expect(secondId).not.toBe(firstId);
    const secondSugId = read(app.home, (db) =>
      (db.prepare("SELECT id FROM suggestions WHERE from_source LIKE 'sosia:owner/%' ORDER BY id DESC LIMIT 1").get() as { id: number }).id,
    );

    const beforeUndo = hashDb(app.home);
    let caught: unknown;
    try {
      takeBack(app.home, denySugId);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DecisionError);
    expect((caught as DecisionError).code).toBe("decided");
    expect((caught as DecisionError).message).toBe("A later change rests on this line; take that one back first.");
    expect(hashDb(app.home)).toBe(beforeUndo);
    read(app.home, (db) => {
      const st = statesFor(db);
      expect(st({ nodeId: firstId }).state).toBe("denied");
      expect(st({ nodeId: secondId }).state).toBe("yes");
    });

    // Taking back the re-typed cert first lets takeBack(denySugId) succeed and restore #1.
    takeBack(app.home, secondSugId);
    expect(() => takeBack(app.home, denySugId)).not.toThrow();
    read(app.home, (db) => {
      expect(getCareerNode(secondId, { db })).toBeNull();
      expect(statesFor(db)({ nodeId: firstId }).state).toBe("yes");
    });
  });

  it("keeps version questions in opened() when a denied certificate with another issuer coexists with a live certificate (review 3 blocker 3)", async () => {
    const app = await started();
    write(app.home, (db) => {
      const denied = upsertCareerNode(
        {
          kind: "certification",
          name: "Siren 4",
          identityKey: certificateKey({ name: "Siren 4", issuer: "Old Board" }),
          attributes: { issuer: "Old Board", credentialId: null },
          confirmationState: "owner_confirmed",
        },
        { db, now: NOW },
      );
      addCareerEvidence(
        { nodeId: denied.id },
        { sourceKind: "owner", source: "sosia:suggestion/913", passage: "The owner said not so.", stance: "denies" },
        { db, now: NOW },
      );
    });

    const live = await app.here("POST", "/api/certificate", {
      key: app.key,
      body: { name: "Siren", version: "4", issuer: "New Board" },
    });
    expect(live.status).toBe(200);
    const roleId = write(app.home, (db) => {
      const role = upsertCareerNode({ kind: "role", name: "Watch Keeper", confirmationState: "owner_confirmed" }, { db, now: NOW });
      linkCareerNodes({ fromId: role.id, toId: factIdOf(live.json.link), relation: "evidenced_by", confirmationState: "owner_confirmed" }, { db, now: NOW });
      return role.id;
    });

    const paper = addText(app.home, { name: "siren-5.txt", text: "Completed Siren 5." }, { now: NOW });
    expect(
      suggest(
        app.home,
        {
          source: `${paper.link}#line=1`,
          change: { do: "fact", kind: "certification", name: "Siren 5" },
          passage: "Completed Siren 5.",
        },
        { now: NOW },
      ),
    ).toBe("added");

    read(app.home, (db) => {
      const cardLine = careerCards(db, { limit: 50 }).cards.flatMap((c) => c.lines).find((l) => l.kind === "certification" && l.fact?.link === live.json.link);
      expect(cardLine).toBeDefined();
      const cardQs = conflictsOf(db, cardLine!).filter((q) => q.kind === "version");
      expect(cardQs).toHaveLength(1);

      // The same question stands on the page of the job the certificate is tied to.
      const line = opened(db, roleId)!.groups.flatMap((group) => group.lines).find((l) => l.link === live.json.link);
      expect(line?.conflict?.kind).toBe("version");
    });
  });
});

describe("another one, and Undo (rt-103)", () => {
  type App = Awaited<ReturnType<typeof started>>;
  const typed = (app: App, body: object) => app.here("POST", "/api/certificate", { key: app.key, body });
  const undo = (app: App, made: { link: string; suggestion: number }) => app.here("POST", "/api/certificate/undo", { key: app.key, body: made });
  /** Everything a typed certificate may touch, as it stands. */
  const onFile = (home: string) =>
    read(home, (db) =>
      ["career_nodes", "career_edges", "career_evidence", "owner_yes", "suggestions", "question_answers", "held_evidence", "evidence_set_aside"].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()),
    );
  /** A certificate from two papers, one of which alone gives its number; that one is held when asked for. */
  function fromPapers(app: App, name: string, held: boolean): number {
    const open = addText(app.home, { name: `${name}-badge.txt`, text: name }, { now: NOW });
    const paper = addText(app.home, { name: `${name}-scan.txt`, text: `${name}\nCredential ID: SHB-99` }, { now: NOW });
    const id = write(app.home, (db) => {
      const node = upsertCareerNode({ kind: "certification", name, identityKey: certificateKey({ name, credentialId: "SHB-99" }), attributes: { credentialId: "SHB-99" }, confirmationState: "proposed" }, { db, now: NOW });
      for (const doc of [open, paper]) addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: name }, { db, now: NOW });
      return node.id;
    });
    if (held) holdPaper(app.home, paper.id);
    return id;
  }

  it("another: true saves beside an open one of the same name that has no number or date", async () => {
    const app = await started();
    const first = await typed(app, { name: "Rope splicing" });
    for (const body of [{ name: "Rope splicing" }, { name: "Rope splicing", from: "2015" }, { name: "Rope splicing", credentialId: "R-1" }]) {
      expect((await typed(app, body)).status).toBe(409);
      const second = await typed(app, { ...body, another: true });
      expect(second.status).toBe(200);
      expect(second.json.link).not.toBe(first.json.link);
      expect((await undo(app, second.json)).status).toBe(200);
    }
  });

  it("another: true is answered alike whether a held paper has the same number or another", async () => {
    const app = await started();
    const id = fromPapers(app, "Beacon Safety", true);
    const shapes = [];
    for (const credentialId of ["SHB-99", "SHB-00"]) {
      const refused = await typed(app, { name: "Beacon Safety", credentialId });
      expect(refused).toMatchObject({ status: 409, json: { link: `sosia:fact/${id}` } });
      const saved = await typed(app, { name: "Beacon Safety", credentialId, another: true });
      shapes.push([saved.status, Object.keys(saved.json)]);
      expect((await undo(app, saved.json)).status).toBe(200);
    }
    expect(shapes[0]).toEqual([200, ["link", "suggestion"]]);
    expect(shapes[1]).toEqual(shapes[0]);
  });

  it("Undo takes all of it back and changes nothing else, also beside a held one of the same name", async () => {
    for (const [at, held] of [false, true].entries()) {
      const app = await started({ name: `undo-${at}` });
      fromPapers(app, "Beacon Safety", held);
      const before = onFile(app.home);
      const saved = await typed(app, { name: "Beacon Safety", credentialId: "NEW-1", from: "2019", issuer: GIVER, another: true });
      expect((await undo(app, saved.json)).status).toBe(200);
      expect(onFile(app.home)).toEqual(before);
      expect((await undo(app, saved.json)).status).toBe(404);
    }
  });

  it("Undo keeps a held paper's certificate as it was, and it shows once let go", async () => {
    const app = await started();
    const id = fromPapers(app, "Beacon Safety", false);
    const docs = read(app.home, (db) => db.prepare("SELECT id FROM documents ORDER BY id DESC LIMIT 2").all() as Array<{ id: number }>);
    for (const doc of docs) holdPaper(app.home, Number(doc.id));
    const before = onFile(app.home);
    const saved = await typed(app, { name: "Beacon Safety" });
    expect(saved.status).toBe(200);
    expect((await undo(app, saved.json)).status).toBe(200);
    expect(onFile(app.home)).toEqual(before);
    for (const doc of docs) releasePaper(app.home, Number(doc.id));
    expect(read(app.home, (db) => statesFor(db)({ nodeId: id }).state)).not.toBe("held");
  });

  it("Undo leaves a later paper that only waits", async () => {
    const app = await started();
    const saved = await typed(app, { name: "Kiln reading", issuer: GIVER });
    const paper = addText(app.home, { name: "kiln.txt", text: "Kiln reading" }, { now: NOW });
    suggest(app.home, { source: `${paper.link}#line=1`, change: { do: "fact", kind: "certification", name: "Kiln reading" }, passage: "Kiln reading" }, { now: NOW });
    expect((await undo(app, saved.json)).status).toBe(200);
    expect(read(app.home, (db) => listSuggestions(db, "waiting").map((one) => one.source))).toContain(`${paper.link}#line=1`);
    expect(read(app.home, (db) => db.prepare("SELECT 1 FROM documents WHERE id = ?").get(paper.id))).toBeTruthy();
  });

  it("refuses Undo, changing nothing, when something later rests on it", async () => {
    const later: Array<[string, (app: App, id: number) => void]> = [
      ["a paper with a yes", (app) => {
        const paper = addText(app.home, { name: "kiln.txt", text: "Kiln reading" }, { now: NOW });
        suggest(app.home, { source: `${paper.link}#line=1`, change: { do: "fact", kind: "certification", name: "Kiln reading" }, passage: "Kiln reading" }, { now: NOW });
        accept(app.home, [read(app.home, (db) => listSuggestions(db, "waiting").find((one) => one.source === `${paper.link}#line=1`)!.id)], { now: NOW });
      }],
      ["a tie", (app, id) => write(app.home, (db) => {
        const skill = upsertCareerNode({ kind: "skill", name: "Firing", confirmationState: "proposed" }, { db, now: NOW });
        linkCareerNodes({ fromId: skill.id, toId: id, relation: "evidenced_by", confirmationState: "owner_confirmed" }, { db, now: NOW });
      })],
    ];
    for (const [at, [what, happen]] of later.entries()) {
      const app = await started({ name: `later-${at}` });
      const saved = await typed(app, { name: "Kiln reading" });
      happen(app, factIdOf(saved.json.link));
      const before = onFile(app.home);
      const res = await undo(app, saved.json);
      expect([what, res.status, res.json.error?.code]).toEqual([what, 409, "decided"]);
      expect(onFile(app.home)).toEqual(before);
    }
  });

  it("Undo answers only for the certificate that was typed and saved, and never on a copy", async () => {
    const app = await started();
    const saved = await typed(app, { name: "Kiln reading" });
    expect((await undo(app, { ...saved.json, link: "sosia:fact/999999" })).status).toBe(404);
    expect((await undo(app, { link: saved.json.link, suggestion: 999999 })).status).toBe(404);
    expect((await app.here("POST", "/api/certificate/undo", { key: app.key, body: { suggestion: 1 } })).status).toBe(400);
    await closeServer();
    const copy = await started({ mode: "mirror" });
    expect((await undo(copy, { link: "sosia:fact/1", suggestion: 1 })).status).toBeGreaterThanOrEqual(400);
  });

  it("a certificate made private is private again when it is typed once more after Undo", async () => {
    const app = await started();
    const saved = await typed(app, { name: "Kiln reading" });
    const seen = (link: string) => {
      const db = openTwin(app.home), choices = openChoices(app.home);
      try {
        return seenOf(db, choices, link).seen;
      } finally {
        choices.close();
        db.close();
      }
    };
    const choices = openChoices(app.home), db = openTwin(app.home);
    chooseSeen(db, choices, saved.json.link, "private");
    choices.close();
    db.close();
    expect((await undo(app, saved.json)).status).toBe(200);
    const again = await typed(app, { name: "Kiln reading" });
    expect(again.json.link).toBe(saved.json.link);
    expect(seen(again.json.link)).toBe("private");
  });
});
