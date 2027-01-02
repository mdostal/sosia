// Exhaustive order-walking table test for typed/denied/held/paper certificate flows (review 3).
// Every person, firm, and certificate here is made up.
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { certificateRoute } from "../app/routes/certificate.ts";
import { runAuto, setAuto, undoAuto } from "../auto-accept.ts";
import { answerCard, careerCards } from "../career-cards.ts";
import { certificateKey, sameCertificate } from "../certificates.ts";
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, listCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { openTwin, setMeta, twinDbPath } from "../home.ts";
import { listWaiting, openSource } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addText, DecisionError, listSuggestions, suggest, takeBack, write } from "../record.ts";
import { statesFor } from "../state.ts";
import { certificateIdentity } from "../suggestion-identity.ts";
import { find, open } from "../twin.ts";

const OWNER = "Marlo Quill";
const GIVER = "Tidewell Institute";
const CERT_NAME = "Harbour Watch";
const SECRET_NUM = "SHB-99";
const SECRET_TO = "2029";
const BASE_NOW = Date.parse("2026-07-01T10:00:00.000Z");

type Action =
  | "type"
  | "deny"
  | "typeAgain"
  | "paperCard"
  | "paperAccept"
  | "paperAuto"
  | "hold"
  | "release"
  | "takeBack";

interface UndoEntry {
  label: string;
  kind: "sug" | "auto";
  id: number;
  stateBefore: string;
}

interface TraceState {
  typedOnce: boolean;
  heldDocId: number | null;
  held: boolean;
  releasedWithOverlap: boolean;
  paperSeq: number;
  undos: UndoEntry[];
  lastImmediateUndo?: { id: number; kind: "sug" | "auto"; stateBefore: string };
}

function read<T>(home: string, fn: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function hashDb(home: string): string {
  return createHash("sha256").update(fs.readFileSync(twinDbPath(home))).digest("hex");
}

/** Canonical snapshot of certification graph state right before a decision, to verify undo restores it exactly. */
function graphState(home: string): string {
  return read(home, (db) => {
    const nodes = db
      .prepare(
        "SELECT id, kind, key, name, summary, valid_from, valid_to, attributes, confirmation_state, invalidated_at FROM career_nodes WHERE kind = 'certification' ORDER BY id",
      )
      .all();
    const evidence = db
      .prepare(
        "SELECT id, target, source_kind, source, passage, owner_confirmed, stance FROM career_evidence WHERE target IN (SELECT 'node:' || id FROM career_nodes WHERE kind = 'certification') ORDER BY id",
      )
      .all();
    const yeses = db
      .prepare(
        "SELECT node_id, fluency_tier FROM owner_yes WHERE node_id IN (SELECT id FROM career_nodes WHERE kind = 'certification') ORDER BY node_id",
      )
      .all();
    const aside = db.prepare("SELECT evidence_id, suggestion_id FROM evidence_set_aside ORDER BY evidence_id, suggestion_id").all();
    return JSON.stringify({ nodes, evidence, yeses, aside });
  });
}

async function postCertificate(home: string, body: Record<string, unknown>): Promise<{ status: number; json: any }> {
  const payload = JSON.stringify(body);
  const req = new EventEmitter() as IncomingMessage;
  req.method = "POST";
  req.url = "/api/certificate";
  req.headers = {
    "content-type": "application/json",
    "content-length": String(Buffer.byteLength(payload)),
  };

  let status = 200;
  let out = "";
  const res = {
    statusCode: 200,
    setHeader() {},
    writeHead(code: number) {
      status = code;
      this.statusCode = code;
      return this;
    },
    end(chunk?: string | Buffer) {
      if (chunk) out += chunk.toString();
      return this;
    },
  } as unknown as ServerResponse;

  const done = certificateRoute(req, res, { home }, "/api/certificate");
  queueMicrotask(() => {
    req.emit("data", Buffer.from(payload));
    req.emit("end");
  });
  await done;
  return { status, json: JSON.parse(out) };
}

function assertInvariants(home: string, trace: readonly string[], st: TraceState, lastReply?: unknown): void {
  const ctx = `trace=[${trace.join(" -> ")}]`;

  if (st.held && lastReply !== undefined) {
    const replyJson = JSON.stringify(lastReply);
    expect(replyJson, `${ctx}: reply leaked secret number`).not.toContain(SECRET_NUM);
    expect(replyJson, `${ctx}: reply leaked secret date`).not.toContain(SECRET_TO);
  }

  read(home, (db) => {
    const states = statesFor(db);
    const certs = db
      .prepare("SELECT id, name, attributes, valid_from, valid_to, invalidated_at FROM career_nodes WHERE kind = 'certification' AND invalidated_at IS NULL ORDER BY id")
      .all() as Array<{ id: number; name: string; attributes: string; valid_from: string | null; valid_to: string | null; invalidated_at: string | null }>;

    const liveVisible = certs.filter((row) => {
      const s = states({ nodeId: Number(row.id) }).state;
      return s !== "denied" && s !== "held";
    });

    // Invariant 1: never two identical live visible certificates without `another: true`
    // (unless a held copy was released after a separate live copy was lawfully created while it was hidden).
    if (!st.releasedWithOverlap) {
      for (let i = 0; i < liveVisible.length; i += 1) {
        for (let j = i + 1; j < liveVisible.length; j += 1) {
          const dup = sameCertificate(certificateIdentity(liveVisible[i]!), certificateIdentity(liveVisible[j]!));
          expect(dup, `${ctx}: duplicate live certificates #${liveVisible[i]!.id} and #${liveVisible[j]!.id}`).toBe(false);
        }
      }
    }

    // Invariant 2: no hidden number or date in any answer while held.
    if (st.held) {
      const waitJson = JSON.stringify(listWaiting(db).items);
      expect(waitJson, `${ctx}: waiting leaked secret number`).not.toContain(SECRET_NUM);
      expect(waitJson, `${ctx}: waiting leaked secret date`).not.toContain(SECRET_TO);

      const cardsJson = JSON.stringify(careerCards(db, { limit: 50 }).cards);
      expect(cardsJson, `${ctx}: cards leaked secret number`).not.toContain(SECRET_NUM);
      expect(cardsJson, `${ctx}: cards leaked secret date`).not.toContain(SECRET_TO);

      expect(find(db, SECRET_NUM), `${ctx}: find leaked secret number`).toEqual([]);

      for (const row of liveVisible) {
        const link = `sosia:fact/${Number(row.id)}`;
        const openJson = JSON.stringify({ open: open(db, link), source: openSource(db, link) });
        expect(openJson, `${ctx}: open(${link}) leaked secret number`).not.toContain(SECRET_NUM);
        expect(openJson, `${ctx}: open(${link}) leaked secret date`).not.toContain(SECRET_TO);
      }
    }
  });
}

describe("certificate action order table (up to length 4)", () => {
  let root: string;
  let templateDb: string;
  let workHome: string;

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-cert-orders-"));
    const seedHome = path.join(root, "seed");
    fs.mkdirSync(seedHome, { recursive: true });
    makeDemo({ home: seedHome, mode: "own" });
    write(seedHome, (db) => {
      setMeta(db, "owner_names", JSON.stringify([OWNER]));
    });
    setAuto(seedHome, { enabled: true, level: "wide" }, { now: new Date(BASE_NOW).toISOString() });
    templateDb = path.join(root, "template.db");
    fs.copyFileSync(twinDbPath(seedHome), templateDb);

    workHome = path.join(root, "work");
    fs.mkdirSync(workHome, { recursive: true });
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("walks every reachable sequence up to length 4 and holds all invariants after every step", async () => {
    const MAX_DEPTH = 4;
    const snapPaths = Array.from({ length: MAX_DEPTH + 2 }, (_, i) => path.join(root, `snap-${i}.db`));
    const workDb = twinDbPath(workHome);
    fs.copyFileSync(templateDb, snapPaths[0]!);

    let stepsExecuted = 0;
    let sequencesChecked = 0;
    const seenActions = new Set<string>();

    async function walk(depth: number, st: TraceState, trace: string[]): Promise<void> {
      if (depth === MAX_DEPTH) {
        sequencesChecked += 1;
        return;
      }

      const candidates: Array<{ action: Action; undoIndex?: number }> = [
        { action: st.typedOnce ? "typeAgain" : "type" },
        { action: "deny" },
        { action: "paperCard" },
        { action: "paperAccept" },
        { action: "paperAuto" },
      ];
      if (!st.held) candidates.push({ action: "hold" });
      if (st.held) candidates.push({ action: "release" });
      for (let idx = 0; idx < st.undos.length; idx += 1) {
        candidates.push({ action: "takeBack", undoIndex: idx });
      }

      for (const cand of candidates) {
        fs.copyFileSync(snapPaths[depth]!, workDb);
        for (const ext of ["-wal", "-shm"]) {
          if (fs.existsSync(workDb + ext)) fs.rmSync(workDb + ext);
        }

        const now = new Date(BASE_NOW + (depth + 1) * 60_000).toISOString();
        const next: TraceState = {
          typedOnce: st.typedOnce,
          heldDocId: st.heldDocId,
          held: st.held,
          releasedWithOverlap: st.releasedWithOverlap,
          paperSeq: st.paperSeq,
          undos: [...st.undos],
        };
        const label = cand.action === "takeBack" ? `takeBack(${st.undos[cand.undoIndex!]!.label})` : cand.action;
        const nextTrace = [...trace, label];
        let lastReply: unknown;
        let progressed = false;

        try {
          if (cand.action === "type" || cand.action === "typeAgain") {
            const beforeState = graphState(workHome);
            const reply = await postCertificate(workHome, { name: CERT_NAME, issuer: GIVER });
            lastReply = reply;
            expect([200, 409], `unexpected status on ${nextTrace.join(" -> ")}`).toContain(reply.status);
            if (reply.status === 200) {
              next.typedOnce = true;
              const sugId = read(workHome, (db) =>
                (db.prepare("SELECT id FROM suggestions WHERE from_source LIKE 'sosia:owner/%' ORDER BY id DESC LIMIT 1").get() as { id: number }).id,
              );
              next.undos.push({ label, kind: "sug", id: sugId, stateBefore: beforeState });
              next.lastImmediateUndo = { id: sugId, kind: "sug", stateBefore: beforeState };
              progressed = true;
            }
          } else if (cand.action === "deny") {
            const doc = addText(workHome, { name: `deny-${depth}.txt`, text: `Never earned ${CERT_NAME}.` }, { now });
            const added = suggest(
              workHome,
              {
                source: `${doc.link}#line=1`,
                change: { do: "evidence", kind: "certification", name: CERT_NAME, stance: "denies" },
                passage: `Never earned ${CERT_NAME}.`,
              },
              { now },
            );
            if (added === "added") {
              const denySug = read(workHome, (db) =>
                listSuggestions(db, "waiting").find((s) => s.change.do === "evidence" && s.change.kind === "certification" && s.change.name === CERT_NAME),
              );
              if (denySug) {
                const beforeState = graphState(workHome);
                accept(workHome, [denySug.id], { now });
                next.undos.push({ label: "deny", kind: "sug", id: denySug.id, stateBefore: beforeState });
                next.lastImmediateUndo = { id: denySug.id, kind: "sug", stateBefore: beforeState };
                progressed = true;
              }
            }
          } else if (cand.action === "paperAccept") {
            const seq = ++next.paperSeq;
            const doc = addText(
              workHome,
              { name: `paper-acc-${seq}.txt`, text: `${GIVER}\nCertificate of Completion\nAwarded to ${OWNER}\n${CERT_NAME}\nIssued 2024` },
              { now },
            );
            const added = suggest(
              workHome,
              {
                source: `${doc.link}#line=4`,
                change: { do: "fact", kind: "certification", name: CERT_NAME, issuer: GIVER, from: "2024" },
                passage: `${GIVER} ${CERT_NAME}`,
              },
              { now },
            );
            if (added === "added") {
              const sug = read(workHome, (db) =>
                listSuggestions(db, "waiting").find((s) => s.change.do === "fact" && s.change.kind === "certification" && s.change.name === CERT_NAME),
              );
              if (sug) {
                const beforeState = graphState(workHome);
                accept(workHome, [sug.id], { now });
                next.undos.push({ label: `paperAccept#${seq}`, kind: "sug", id: sug.id, stateBefore: beforeState });
                next.lastImmediateUndo = { id: sug.id, kind: "sug", stateBefore: beforeState };
                progressed = true;
              }
            }
          } else if (cand.action === "paperCard") {
            const seq = ++next.paperSeq;
            const doc = addText(
              workHome,
              { name: `paper-card-${seq}.txt`, text: `${GIVER}\nCertificate of Completion\nAwarded to ${OWNER}\n${CERT_NAME}\nIssued 2024` },
              { now },
            );
            const added = suggest(
              workHome,
              {
                source: `${doc.link}#line=4`,
                change: { do: "fact", kind: "certification", name: CERT_NAME, issuer: GIVER, from: "2024" },
                passage: `${GIVER} ${CERT_NAME}`,
              },
              { now },
            );
            if (added === "added") {
              const line = read(workHome, (db) =>
                careerCards(db, { limit: 50 }).cards.flatMap((c) => c.lines).find((l) => l.kind === "certification" && l.name === CERT_NAME),
              );
              if (line) {
                const beforeState = graphState(workHome);
                const res = answerCard(workHome, { lines: [{ key: line.key, yes: true }] }, { now });
                const first = res.lines[0];
                if (first && first.state === "saved" && first.takeBack?.length) {
                  next.undos.push({ label: `paperCard#${seq}`, kind: "sug", id: first.takeBack[0]!, stateBefore: beforeState });
                  next.lastImmediateUndo = { id: first.takeBack[0]!, kind: "sug", stateBefore: beforeState };
                  progressed = true;
                }
              }
            }
          } else if (cand.action === "paperAuto") {
            const hadDeniedNoLive = read(workHome, (db) => {
              const states = statesFor(db);
              const certs = listCareerNodes({ kind: "certification" }, { db }).filter((c) => !c.invalidatedAt && c.name === CERT_NAME);
              const hasDenied = certs.some((c) => states({ nodeId: c.id }).state === "denied");
              const hasLive = certs.some((c) => {
                const s = states({ nodeId: c.id }).state;
                return s !== "denied" && s !== "held";
              });
              return hasDenied && !hasLive;
            });
            const seq = ++next.paperSeq;
            const doc = addText(
              workHome,
              { name: `paper-auto-${seq}.txt`, text: `${GIVER}\nCertificate of Completion\nAwarded to ${OWNER}\n${CERT_NAME}\nIssued 2024` },
              { now },
            );
            const added = suggest(
              workHome,
              {
                source: `${doc.link}#line=4`,
                change: { do: "fact", kind: "certification", name: CERT_NAME, issuer: GIVER, from: "2024" },
                passage: `${GIVER} ${CERT_NAME}`,
              },
              { now },
            );
            if (added === "added") {
              const beforeState = graphState(workHome);
              const pass = await runAuto(workHome, { level: "wide", now });
              if (hadDeniedNoLive) {
                expect(pass.took, `${nextTrace.join(" -> ")}: auto-accepted denied cert`).toBe(0);
              }
              if (pass.took > 0) {
                next.undos.push({ label: `paperAuto#${seq}`, kind: "auto", id: pass.pass, stateBefore: beforeState });
                next.lastImmediateUndo = { id: pass.pass, kind: "auto", stateBefore: beforeState };
                progressed = true;
              }
            }
          } else if (cand.action === "hold") {
            if (next.heldDocId === null) {
              const secretPaper = addText(
                workHome,
                {
                  name: "secret-watch.txt",
                  text: `${GIVER}\nAwarded to ${OWNER}\n${CERT_NAME}\nCredential ID: ${SECRET_NUM}\nValid until ${SECRET_TO}`,
                },
                { now },
              );
              write(workHome, (db) => {
                const node = upsertCareerNode(
                  {
                    kind: "certification",
                    name: CERT_NAME,
                    identityKey: certificateKey({ name: CERT_NAME, issuer: GIVER, credentialId: SECRET_NUM, to: SECRET_TO }),
                    validTo: SECRET_TO,
                    attributes: { issuer: GIVER, credentialId: SECRET_NUM },
                    confirmationState: "proposed",
                  },
                  { db, now },
                );
                addCareerEvidence(
                  { nodeId: node.id },
                  { sourceKind: "document", source: `${secretPaper.link}#line=3`, passage: CERT_NAME },
                  { db, now },
                );
              });
              next.heldDocId = secretPaper.id;
            }
            holdPaper(workHome, next.heldDocId);
            next.held = true;
            progressed = true;
          } else if (cand.action === "release") {
            const hadLiveBeforeRelease = read(workHome, (db) => {
              const states = statesFor(db);
              return listCareerNodes({ kind: "certification" }, { db }).some((c) => {
                if (c.invalidatedAt || c.name !== CERT_NAME) return false;
                const s = states({ nodeId: c.id }).state;
                return s !== "denied" && s !== "held";
              });
            });
            releasePaper(workHome, next.heldDocId!);
            next.held = false;
            if (hadLiveBeforeRelease) next.releasedWithOverlap = true;
            progressed = true;
          } else if (cand.action === "takeBack") {
            const target = st.undos[cand.undoIndex!]!;
            const hashBefore = hashDb(workHome);
            let refused = false;
            try {
              if (target.kind === "sug") {
                takeBack(workHome, target.id);
              } else {
                const u = await undoAuto(workHome, { pass: target.id }, { now });
                if (u.undone === 0) refused = true;
              }
            } catch (error) {
              expect(error, `${nextTrace.join(" -> ")}: unexpected non-DecisionError on undo`).toBeInstanceOf(DecisionError);
              expect(hashDb(workHome), `${nextTrace.join(" -> ")}: refused undo mutated DB`).toBe(hashBefore);
              refused = true;
            }
            if (!refused) {
              if (
                st.lastImmediateUndo &&
                st.lastImmediateUndo.kind === target.kind &&
                st.lastImmediateUndo.id === target.id
              ) {
                expect(graphState(workHome), `${nextTrace.join(" -> ")}: undo did not restore exact state before`).toBe(
                  st.lastImmediateUndo.stateBefore,
                );
              }
              next.undos = st.undos.filter((_, i) => i !== cand.undoIndex);
              progressed = true;
            }
          }
        } catch (error) {
          throw new Error(`Crash on ${nextTrace.join(" -> ")}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
        }

        stepsExecuted += 1;
        seenActions.add(cand.action);
        assertInvariants(workHome, nextTrace, next, lastReply);

        if (progressed && depth + 1 < MAX_DEPTH) {
          fs.copyFileSync(workDb, snapPaths[depth + 1]!);
          await walk(depth + 1, next, nextTrace);
        } else {
          sequencesChecked += 1;
        }
      }
    }

    await walk(0, { typedOnce: false, heldDocId: null, held: false, releasedWithOverlap: false, paperSeq: 0, undos: [] }, []);

    expect(stepsExecuted).toBeGreaterThan(200);
    expect(sequencesChecked).toBeGreaterThan(100);
    for (const action of ["type", "deny", "typeAgain", "paperCard", "paperAccept", "paperAuto", "hold", "release", "takeBack"] as const) {
      expect(seenActions.has(action), `action ${action} was never exercised`).toBe(true);
    }
  }, 20_000);
});
