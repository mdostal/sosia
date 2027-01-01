// The /api/reading routes (story rt-74, PANT-4869): GET /api/reading, POST /api/reading/start, POST /api/reading/stop.
// Tests auth (owner + paired/removed device), 409 mirror, 409 no_model, 413 body limit, model labels,
// full reading lifecycle, restart auto-resume, rate-limit waiting, incomplete/failed papers,
// certificate paper status (paperOf), close versions, and held-paper secrecy.
// Every person, firm, and paper here is made up.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ReadingStateAnswer, ReadingView } from "../../web/src/api/reading.ts";
import { Session } from "../app/launch.ts";
import { modelInfoFor } from "../app/routes/reading.ts";
import { startServer, type AppServer } from "../app/server.ts";
import type { TailscaleRunner } from "../app/tailscale.ts";
import { autoOverview, countTakenIn, keptLines, takeAgain, undoAuto } from "../auto-accept.ts";
import { makeOwnTwin } from "../first-run.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { openTwin, setMeta } from "../home.ts";
import { shutdownReading, waitForReading } from "../material/reading.ts";
import { ModelError, type ModelClient } from "../model/client.ts";
import { saveModel } from "../model/config.ts";
import { checkPapers, holdPaper } from "../paper-hold.ts";
import { addDocument, sayYesToFact, write } from "../record.ts";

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

let dir: string;
let server: AppServer | null = null;
const homesToClean: string[] = [];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-reading-"));
  homesToClean.length = 0;
});

afterEach(async () => {
  await server?.close();
  server = null;
  for (const h of homesToClean) await shutdownReading(h);
  fs.rmSync(dir, { recursive: true, force: true });
});

function makeTwin(home: string, mode: "own" | "mirror" = "own"): void {
  homesToClean.push(home);
  makeOwnTwin(home, "Nadia Okafor");
  if (mode === "mirror") {
    write(home, (db) => {
      setMeta(db, "mode", "mirror");
    });
  }
}

function addLookedDoc(home: string, name: string, text: string, _tag?: string): number {
  const { id } = addDocument(home, { name, text }, AT);
  checkPapers(home, { now: NOW });
  return id;
}

function jsonAnswer(
  facts: Array<{ kind: string; name: string; quote?: string; passage?: string; employer?: string; from?: string; to?: string }> = [],
): string {
  return JSON.stringify({
    suggestions: facts.map((f) => ({
      do: "fact",
      kind: f.kind,
      name: f.name,
      ...(f.quote ? { quote: f.quote } : {}),
      ...(f.passage ? { passage: f.passage } : {}),
      ...(f.employer ? { employer: f.employer } : {}),
      ...(f.from ? { from: f.from } : {}),
      ...(f.to ? { to: f.to } : {}),
    })),
    ties: [],
  });
}

function scriptedClient(fn: (prompt: string, opts?: { signal?: AbortSignal }) => Promise<string>): ModelClient {
  return {
    model: "claude-sonnet",
    ask: async (prompt, opts) => fn(prompt, opts),
  };
}

async function launch(
  home: string,
  opts: { modelClient?: (setting: any) => ModelClient } = {},
) {
  const session = new Session();
  server = await startServer({
    home,
    demoHome: path.join(dir, "demo"),
    session,
    tailscale: fakeTailscale(),
    ...(opts.modelClient ? { modelClient: opts.modelClient } : {}),
  });
  await new Promise((resolve) => setImmediate(resolve));
  const port = server.port;
  const asker = (host: string, scheme: string) => (method: string, route: string, sent: Sent = {}): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const payload = sent.raw !== undefined ? sent.raw : sent.body === undefined ? undefined : JSON.stringify(sent.body);
      const headers: Record<string, string> = {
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
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, json: body ? JSON.parse(body) : null }));
      });
      req.on("error", reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  return {
    home,
    key: session.key,
    ask: asker(`127.0.0.1:${port}`, "http"),
    remote: asker(HOST, "https"),
  };
}

describe("reading routes (/api/reading, rt-74)", () => {
  it("enforces owner key, paired device access, and removed device 401 on all three routes", async () => {
    const home = path.join(dir, "twin-auth");
    makeTwin(home, "own");
    saveModel(home, { provider: "claude", model: "sonnet" });
    addLookedDoc(home, "nadia-resume.txt", "Nadia Okafor Resume\nStaff Engineer at Cedar Foundry 2021-2025.", "h-auth-1");

    const calls: string[] = [];
    const { key, ask: local, remote } = await launch(home, {
      modelClient: () =>
        scriptedClient(async (p) => {
          calls.push(p);
          return jsonAnswer();
        }),
    });

    // Without key -> 401 on all three routes
    expect((await local("GET", "/api/reading")).status).toBe(401);
    expect((await local("POST", "/api/reading/start", { body: {} })).status).toBe(401);
    expect((await local("POST", "/api/reading/stop", { body: {} })).status).toBe(401);

    // Pair a remote device
    expect((await local("POST", "/api/devices/enable", { key, body: {} })).status).toBe(200);
    const issued = await local("POST", "/api/devices/code", { key, body: {} });
    expect(issued.status).toBe(200);
    const paired = await remote("POST", "/api/devices/pair", { body: { code: issued.json.code, name: "Phone" } });
    expect(paired.status).toBe(201);
    const phoneKey = paired.json.key as string;

    // Paired device can read GET /api/reading, start, and stop
    const view = await remote("GET", "/api/reading", { key: phoneKey });
    expect(view.status).toBe(200);
    expect((view.json as ReadingView).left).toBe(1);
    const stopped = await remote("POST", "/api/reading/stop", { key: phoneKey, body: {} });
    expect(stopped.status).toBe(200);

    // Remove the paired device -> 401 on all three routes
    const list = await local("GET", "/api/devices", { key });
    const deviceId = list.json.devices[0].id as string;
    expect((await local("DELETE", `/api/devices/${deviceId}`, { key })).status).toBe(200);

    expect((await remote("GET", "/api/reading", { key: phoneKey })).status).toBe(401);
    expect((await remote("POST", "/api/reading/start", { key: phoneKey, body: {} })).status).toBe(401);
    expect((await remote("POST", "/api/reading/stop", { key: phoneKey, body: {} })).status).toBe(401);
  });

  it("returns 409 mirror on start/stop, 409 no_model without a model, and 413 on oversized bodies", async () => {
    const mirrorHome = path.join(dir, "twin-mirror");
    makeTwin(mirrorHome, "mirror");
    saveModel(mirrorHome, { provider: "claude", model: "sonnet" });
    let asked = 0;
    const mirror = await launch(mirrorHome, {
      modelClient: () =>
        scriptedClient(async () => {
          asked += 1;
          return jsonAnswer();
        }),
    });

    const mv = await mirror.ask("GET", "/api/reading", { key: mirror.key });
    expect(mv.status).toBe(200);
    expect((mv.json as ReadingView).mode).toBe("mirror");
    expect((mv.json as ReadingView).kinds).toHaveLength(6);

    const ms = await mirror.ask("POST", "/api/reading/start", { key: mirror.key, body: {} });
    expect(ms.status).toBe(409);
    expect(ms.json.error.code).toBe("mirror");

    const mstop = await mirror.ask("POST", "/api/reading/stop", { key: mirror.key, body: {} });
    expect(mstop.status).toBe(409);
    expect(mstop.json.error.code).toBe("mirror");
    expect(asked).toBe(0);

    await server?.close();
    server = null;

    // Own twin without a saved model -> 409 no_model + 413 oversized body
    const ownHome = path.join(dir, "twin-nomodel");
    makeTwin(ownHome, "own");
    addLookedDoc(ownHome, "notes.txt", "Built internal build tooling at Linden Labs.", "h-nm-1");
    const own = await launch(ownHome);

    const v = await own.ask("GET", "/api/reading", { key: own.key });
    expect(v.status).toBe(200);
    expect((v.json as ReadingView).model).toBeNull();

    const startRes = await own.ask("POST", "/api/reading/start", { key: own.key, body: {} });
    expect(startRes.status).toBe(409);
    expect(startRes.json.error.code).toBe("no_model");

    const big = "x".repeat(2048);
    expect((await own.ask("POST", "/api/reading/start", { key: own.key, raw: big })).status).toBe(413);
    expect((await own.ask("POST", "/api/reading/stop", { key: own.key, raw: big })).status).toBe(413);
  });

  it("maps every model provider to its own plain-word destination label without hardcoding Claude", () => {
    expect(modelInfoFor(null)).toBeNull();
    expect(modelInfoFor({ provider: "claude", model: "sonnet" })).toMatchObject({ who: "your Claude", here: false });
    expect(modelInfoFor({ provider: "ollama", model: "llama3" })).toMatchObject({ who: "the model on this computer", here: true });
    expect(modelInfoFor({ provider: "openai", model: "gpt-4o" })).toMatchObject({ who: "OpenAI", here: false });
    expect(modelInfoFor({ provider: "anthropic", model: "claude-sonnet" })).toMatchObject({ who: "Anthropic", here: false });
    expect(modelInfoFor({ provider: "google", model: "gemini" })).toMatchObject({ who: "Google", here: false });
    expect(modelInfoFor({ provider: "heimdall", model: "auto" })).toMatchObject({ who: "Heimdall", here: false });
    expect(modelInfoFor({ provider: "address", model: "local", address: "http://127.0.0.1:8080/v1" })).toMatchObject({
      who: "the model on this computer",
      here: true,
    });
    expect(modelInfoFor({ provider: "address", model: "remote", address: "https://models.example.test/v1" })).toMatchObject({
      who: "models.example.test",
      here: false,
    });
  });

  it("runs Start -> Going (with current paper) -> Stop (byOwner) -> Go on -> Done with receipt (passes open -> takenIn 0 when nothing qualifies)", async () => {
    const home = path.join(dir, "twin-life");
    makeTwin(home, "own");
    saveModel(home, { provider: "ollama", model: "llama3" });

    addLookedDoc(home, "nadia-resume.txt", "Nadia Okafor Resume\nPrincipal Engineer at Cedar Foundry 2021-2025.", "h-life-1");
    addLookedDoc(home, "project-notes.txt", "Designed distributed queue in Rust for Alder Systems.", "h-life-2");
    const heldId = addLookedDoc(home, "secret-private-note.txt", "Private clinic visit notes with Dr. Finch.", "h-life-held");
    holdPaper(home, heldId);

    let releaseFirst: (() => void) | null = null;
    let firstInFlightResolve: (() => void) | null = null;
    const firstInFlight = new Promise<void>((resolve) => {
      firstInFlightResolve = resolve;
    });
    let callCount = 0;

    const { key, ask: local } = await launch(home, {
      modelClient: () =>
        scriptedClient(async (_prompt, opts) => {
          callCount += 1;
          if (callCount === 1) {
            firstInFlightResolve?.();
            await new Promise<void>((resolve, reject) => {
              releaseFirst = resolve;
              opts?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
            });
          }
          return jsonAnswer([{ kind: "role", name: "Principal Engineer", quote: "Principal Engineer at Cedar Foundry" }]);
        }),
    });

    // Before start
    const before = (await local("GET", "/api/reading", { key })).json as ReadingView;
    expect(before.hasStarted).toBe(false);
    expect(before.state).toBe("stopped");
    expect(before.left).toBe(2);
    expect(before.held).toBe(1);
    expect(before.model?.who).toBe("the model on this computer");
    expect(before.model?.here).toBe(true);
    expect(JSON.stringify(before)).not.toContain("secret-private-note.txt");

    // Start reading
    const started = await local("POST", "/api/reading/start", { key, body: {} });
    expect(started.status).toBe(200);
    expect((started.json as ReadingStateAnswer).state).toBe("going");

    await firstInFlight;
    const going = (await local("GET", "/api/reading", { key })).json as ReadingView;
    expect(going.state).toBe("going");
    expect(going.hasStarted).toBe(true);
    expect(going.current).toBe("nadia-resume.txt");
    expect(JSON.stringify(going)).not.toContain("secret-private-note.txt");

    // Stop reading by owner
    const stopped = await local("POST", "/api/reading/stop", { key, body: {} });
    expect(stopped.status).toBe(200);
    expect((stopped.json as ReadingStateAnswer).state).toBe("stopped");
    expect((stopped.json as ReadingStateAnswer).byOwner).toBe(true);

    // Go on and finish
    releaseFirst = null;
    const resumed = await local("POST", "/api/reading/start", { key, body: {} });
    expect(resumed.status).toBe(200);
    await waitForReading(home);

    const done = (await local("GET", "/api/reading", { key })).json as ReadingView;
    expect(done.state).toBe("done");
    expect(done.left).toBe(0);
    expect(done.read).toBe(2);
    expect(done.goes).toHaveLength(0);
    expect(done.held).toBe(1);
    expect(done.receipt.passesOpen).toBe(true);
    expect(done.receipt.takenIn).toBe(0);
    expect(typeof done.receipt.questions).toBe("number");
    expect(typeof done.receipt.oneSource).toBe("number");
    expect(JSON.stringify(done)).not.toContain("secret-private-note.txt");

    // Adding 1 new paper after 2 are already read: Going (goes) lists ONLY the 1 unread paper, excluding already-read papers
    addLookedDoc(home, "fresh-talk-notes.txt", "Talked about storage replication at Maple Conf.", "h-life-3");
    const afterAdd = (await local("GET", "/api/reading", { key })).json as ReadingView;
    expect(afterAdd.read).toBe(2);
    expect(afterAdd.left).toBe(1);
    expect(afterAdd.goes).toHaveLength(1);
    expect(afterAdd.goes[0]!.name).toBe("fresh-talk-notes.txt");
    expect(afterAdd.goes[0]!.read).toBe(false);
  });

  it("reports restarted: true after server restart resumes an interrupted reading", async () => {
    const home = path.join(dir, "twin-restart");
    makeTwin(home, "own");
    saveModel(home, { provider: "claude", model: "sonnet" });
    addLookedDoc(home, "p1.txt", "Lead engineer on Harbour bridge sensors.", "h-res-1");
    addLookedDoc(home, "p2.txt", "Built telemetry collector for Cedar Foundry.", "h-res-2");

    let hitResolve: (() => void) | null = null;
    let hit = new Promise<void>((r) => {
      hitResolve = r;
    });
    const gate = () =>
      scriptedClient(async (_p, opts) => {
        hitResolve?.();
        await new Promise<void>((_resolve, reject) => {
          opts?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
        return jsonAnswer();
      });

    const first = await launch(home, { modelClient: gate });
    expect((await first.ask("POST", "/api/reading/start", { key: first.key, body: {} })).status).toBe(200);
    await hit;

    // Clean server shutdown preserves state = "going" and byOwner = false
    await server?.close();
    server = null;

    // Restart server: auto-resumes with restarted: true
    hit = new Promise<void>((r) => {
      hitResolve = r;
    });
    const second = await launch(home, { modelClient: gate });
    await hit;

    const view = (await second.ask("GET", "/api/reading", { key: second.key })).json as ReadingView;
    expect(view.state).toBe("going");
    expect(view.restarted).toBe(true);
  });

  it("exposes rate-limit waiting (stopCode too_many + nextRetryAt) and incomplete failed papers with plain reasons", async () => {
    const limitHome = path.join(dir, "twin-limit");
    makeTwin(limitHome, "own");
    saveModel(limitHome, { provider: "claude", model: "sonnet" });
    addLookedDoc(limitHome, "resume-a.txt", "Nadia Okafor Resume at Birch Works.", "h-lim-1");

    const lim = await launch(limitHome, {
      modelClient: () =>
        scriptedClient(async () => {
          throw new ModelError("too_many", "Rate limit reached");
        }),
    });
    expect((await lim.ask("POST", "/api/reading/start", { key: lim.key, body: {} })).status).toBe(200);
    await waitForReading(limitHome);

    const limView = (await lim.ask("GET", "/api/reading", { key: lim.key })).json as ReadingView;
    expect(limView.state).toBe("limit");
    expect(limView.stopCode).toBe("too_many");
    expect(limView.nextRetryAt).not.toBeNull();
    expect(Number.isNaN(Date.parse(limView.nextRetryAt!))).toBe(false);

    await server?.close();
    server = null;

    // Incomplete reading: 1 good paper + 1 paper returning unusable answer -> stopCode "incomplete" with failed list
    const incHome = path.join(dir, "twin-inc");
    makeTwin(incHome, "own");
    saveModel(incHome, { provider: "claude", model: "sonnet" });
    addLookedDoc(incHome, "good-paper.txt", "Good paper about Cedar Foundry work.", "h-inc-1");
    addLookedDoc(incHome, "garbled-scan.txt", "Unreadable scan content from older archive.", "h-inc-2");

    const inc = await launch(incHome, {
      modelClient: () =>
        scriptedClient(async (prompt) => {
          if (prompt.includes("Unreadable scan")) return "not valid json at all";
          return jsonAnswer();
        }),
    });
    expect((await inc.ask("POST", "/api/reading/start", { key: inc.key, body: {} })).status).toBe(200);
    await waitForReading(incHome);

    const incView = (await inc.ask("GET", "/api/reading", { key: inc.key })).json as ReadingView;
    expect(incView.state).toBe("stopped");
    expect(incView.byOwner).toBe(false);
    expect(incView.stopCode).toBe("incomplete");
    expect(incView.failed).toHaveLength(1);
    expect(incView.failed[0]!.name).toBe("garbled-scan.txt");
    expect(incView.failed[0]!.reason).toContain("answer could not be used");
  });

  it("reports certificate paper status via paperOf (missing vs held without leaking held name) and close versions", async () => {
    const home = path.join(dir, "twin-certs-close");
    makeTwin(home, "own");
    saveModel(home, { provider: "claude", model: "sonnet" });

    // Resume + close shorter version -> closeVersions lists shorter version pointing to longer one
    const baseText = [
      "Nadia Okafor — Curriculum Vitae",
      "Principal Systems Engineer at Cedar Foundry from 2021 to 2025.",
      "Led the complete migration of the regional order routing cluster across three data centers with automated failover and zero customer downtime.",
      "Designed and operated a streaming telemetry pipeline in Rust and Go handling forty thousand structured events every second with strict latency budgets.",
      "Mentored nine senior engineers across storage, networking, and reliability teams while running quarterly disaster recovery drills.",
      "Senior Software Engineer at Alder Works from 2018 to 2021.",
      "Built the distributed build cache and artifact verification service used daily by two hundred product engineers across four offices.",
      "Education: Bachelor of Science in Computer Science from Riverport University.",
    ].join("\n");
    const longId = addLookedDoc(home, "nadia-resume-2025.txt", `${baseText}\nAlso spoke at Northern Systems Conference on fault tolerance and storage engines.`, "h-cv-long");
    const shortId = addLookedDoc(home, "nadia-resume-short.txt", baseText, "h-cv-short");
    expect(longId).toBeGreaterThan(0);
    expect(shortId).toBeGreaterThan(0);

    // Certificate without paper on file ("Harbour safety")
    const resumeDocLink = `sosia:document/${longId}`;
    // Certificate whose paper IS on file but HELD ("Kiln inspection")
    const heldCertDocId = addLookedDoc(
      home,
      "secret-kiln-cert-scan.pdf",
      "Kiln inspection\nAwarded to Nadia Okafor\nIssued by Riverport Guild\nCredential ID: KG-4421",
      "h-cert-held",
    );

    write(home, (db) => {
      const harbour = upsertCareerNode(
        { kind: "certification", name: "Harbour safety", confirmationState: "owner_confirmed" },
        { db },
      );
      addCareerEvidence(
        { nodeId: harbour.id },
        { source: resumeDocLink, sourceKind: "document", passage: "Harbour safety", stance: "affirms" },
        { db },
      );

      const kiln = upsertCareerNode(
        { kind: "certification", name: "Kiln inspection", attributes: { issuer: "Riverport Guild" }, confirmationState: "owner_confirmed" },
        { db },
      );
      // Free mention from resume + held actual certificate paper
      addCareerEvidence(
        { nodeId: kiln.id },
        { source: resumeDocLink, sourceKind: "document", passage: "Kiln inspection", stance: "affirms" },
        { db },
      );
      addCareerEvidence(
        { nodeId: kiln.id },
        {
          source: `sosia:document/${heldCertDocId}`,
          sourceKind: "document",
          passage: "Kiln inspection awarded to Nadia Okafor",
          stance: "affirms",
        },
        { db },
      );
    });
    holdPaper(home, heldCertDocId);

    const { key, ask: local } = await launch(home, {
      modelClient: () => scriptedClient(async () => jsonAnswer()),
    });

    const view = (await local("GET", "/api/reading", { key })).json as ReadingView;
    // Close versions
    expect(view.close).toBe(1);
    expect(view.closeVersions).toHaveLength(1);
    expect(view.closeVersions[0]!.name).toBe("nadia-resume-short.txt");
    expect(view.closeVersions[0]!.closeOf).toBe("nadia-resume-2025.txt");

    // Certificates missingPapers
    const certKind = view.kinds.find((k) => k.id === "certificates")!;
    expect(certKind.missingPapers).toEqual([
      { name: "Harbour safety", held: false },
      { name: "Kiln inspection", held: true },
    ]);
    // Held paper's filename must NEVER appear anywhere in GET /api/reading
    expect(JSON.stringify(view)).not.toContain("secret-kiln-cert-scan.pdf");

    // Reading a single close version by itself via existing POST /api/documents/:id/read
    const readOne = await local("POST", `/api/documents/${shortId}/read`, { key, body: {} });
    expect(readOne.status).toBe(200);
    const afterOne = (await local("GET", "/api/reading", { key })).json as ReadingView;
    expect(afterOne.closeVersions.some((c) => c.name === "nadia-resume-short.txt")).toBe(false);
    expect(afterOne.read).toBe(1);
  });

  it("counts active auto-accepted lines in receipt.takenIn (not keptLines), tracks undoAuto/takeAgain/partial undo, and returns 0 without auto_accepts table", async () => {
    const home = path.join(dir, "twin-taken-in");
    makeTwin(home, "own");
    saveModel(home, { provider: "ollama", model: "llama3" });

    // Two distinct, non-close papers agreeing on a role + employer + skills so the follow-on careful pass takes them in.
    addLookedDoc(
      home,
      "nadia-resume-2025.txt",
      "Nadia Okafor Resume\nPrincipal Engineer at Cedar Foundry (2021-2025). Led distributed storage services written in Rust and SQLite.",
      "h-ti-1",
    );
    addLookedDoc(
      home,
      "cedar-project-retro.txt",
      "Cedar Foundry Retro Notes\nAs Principal Engineer at Cedar Foundry from 2021 to 2025, Nadia rebuilt the telemetry store written in Rust and SQLite.",
      "h-ti-2",
    );

    const { key, ask: local } = await launch(home, {
      modelClient: () =>
        scriptedClient(async () =>
          jsonAnswer([
            {
              kind: "role",
              name: "Principal Engineer",
              employer: "Cedar Foundry",
              from: "2021",
              to: "2025",
              passage: "Principal Engineer at Cedar Foundry",
            },
            {
              kind: "skill",
              name: "Rust",
              passage: "written in Rust",
            },
            {
              kind: "skill",
              name: "SQLite",
              passage: "and SQLite",
            },
          ]),
        ),
    });

    const started = await local("POST", "/api/reading/start", { key, body: {} });
    expect(started.status).toBe(200);
    await waitForReading(home);

    const readDb = <T>(work: (db: ReturnType<typeof openTwin>) => T): T => {
      const db = openTwin(home);
      try {
        return work(db);
      } finally {
        db.close();
      }
    };

    // Immediately after automatic follow-on careful pass: nothing is owner-edited (keptLines is empty),
    // yet active auto-accepted lines > 0 and receipt.takenIn must match autoOverview(db).totalInUse.
    const afterPass = (await local("GET", "/api/reading", { key })).json as ReadingView;
    const overviewAfterPass = readDb((db) => autoOverview(db));
    const keptAfterPass = readDb((db) => keptLines(db));
    expect(afterPass.state).toBe("done");
    expect(afterPass.receipt.passesOpen).toBe(true);
    expect(keptAfterPass).toHaveLength(0);
    expect(overviewAfterPass.totalInUse).toBeGreaterThanOrEqual(2);
    expect(afterPass.receipt.takenIn).toBe(overviewAfterPass.totalInUse);

    // Undo all -> receipt.takenIn drops to 0, matching autoOverview.totalInUse.
    await undoAuto(home, { all: true }, AT);
    const afterUndoAll = (await local("GET", "/api/reading", { key })).json as ReadingView;
    expect(afterUndoAll.receipt.takenIn).toBe(0);
    expect(readDb((db) => autoOverview(db).totalInUse)).toBe(0);

    // Take all in again -> receipt.takenIn returns to the active count.
    await takeAgain(home, { all: true }, AT);
    const afterTakeAgain = (await local("GET", "/api/reading", { key })).json as ReadingView;
    expect(afterTakeAgain.receipt.takenIn).toBe(overviewAfterPass.totalInUse);
    expect(readDb((db) => autoOverview(db).totalInUse)).toBe(overviewAfterPass.totalInUse);

    // Owner confirms one auto-accepted skill, then undo all -> only that confirmed line stays active.
    const rustNodeId = readDb(
      (db) => (db.prepare("SELECT id FROM career_nodes WHERE kind = 'skill' AND name = 'Rust' AND invalidated_at IS NULL").get() as { id: number }).id,
    );
    sayYesToFact(home, rustNodeId, AT);
    await undoAuto(home, { all: true }, AT);
    const afterPartialUndo = (await local("GET", "/api/reading", { key })).json as ReadingView;
    const overviewAfterPartial = readDb((db) => autoOverview(db));
    expect(overviewAfterPartial.totalInUse).toBe(1);
    expect(afterPartialUndo.receipt.takenIn).toBe(1);

    // Older twin schema without auto_accepts table -> countTakenIn safely returns 0.
    const oldHome = path.join(dir, "twin-no-auto-table");
    makeTwin(oldHome, "own");
    write(oldHome, (db) => {
      db.exec("DROP TABLE auto_ratings; DROP TABLE auto_accept_suggestions; DROP TABLE auto_accepts; DROP TABLE auto_passes");
    });
    const oldDb = openTwin(oldHome);
    try {
      expect(countTakenIn(oldDb)).toBe(0);
    } finally {
      oldDb.close();
    }
  });
});
