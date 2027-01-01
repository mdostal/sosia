// All people, skills and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addCareerEvidence, invalidateCareerNode, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { createTwin, twinDbPath } from "../home.ts";
import { noteProgram } from "../record.ts";
import { BEARS_AT_MOST, bears } from "../twin.ts";

let dir: string, db: DatabaseSync;
/** An edge GigRadar brought: one that nobody looked at is only for the owner to see. */
const linked = (edge: Parameters<typeof linkCareerNodes>[0]) => {
  const made = linkCareerNodes(edge, { db });
  noteProgram(db, `sosia:edge/${made.id}`, "gigradar");
  return made;
};
const node = (kind: "skill" | "domain" | "concept" | "project", name: string, confirmed = false) =>
  upsertCareerNode({ kind, name, ...(confirmed ? { confirmationState: "owner_confirmed" as const } : {}) }, { db });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-bears-"));
  db = createTwin(twinDbPath(path.join(dir, "twin")), "own");
});
afterEach(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("bears (PANT-4259)", () => {
  it("answers what transfers to one skill, with the owner's reason and a link, the owner's yes first", () => {
    const kafka = node("skill", "Kafka");
    const rabbit = node("skill", "RabbitMQ", true);
    addCareerEvidence({ nodeId: rabbit.id }, { sourceKind: "repo", source: "queue-lab", passage: "Ran the broker" }, { db });
    const streams = node("concept", "Event streams");
    linked({ fromId: streams.id, toId: kafka.id, relation: "cross_knowledge", rationale: "Same model of ordered logs" });
    const edge = linked({ fromId: rabbit.id, toId: kafka.id, relation: "transfers_to", rationale: "Both are message brokers", confirmationState: "owner_confirmed" });
    // A plain edge is not a transfer, and an edge out of the skill bears on something else.
    linked({ fromId: node("project", "Kiln monitor").id, toId: kafka.id, relation: "uses_skill" });
    linked({ fromId: kafka.id, toId: node("skill", "Pulsar").id, relation: "transfers_to", rationale: "Also logs" });

    const answer = bears(db, "kafka");
    expect(answer).toMatchObject({ skill: "Kafka", answer: "transfers", held: 0 });
    expect(answer.transfers).toEqual([
      { from: "RabbitMQ", fromKind: "skill", link: `sosia:fact/${rabbit.id}`, fromAnswer: "not proven yet", to: "Kafka", edge: edge.id, relation: "transfers_to", rationale: "Both are message brokers", confirmed: true },
      expect.objectContaining({ from: "Event streams", link: `sosia:fact/${streams.id}`, relation: "cross_knowledge", confirmed: false }),
    ]);
  });
  it("answers for a domain too", () => {
    const fin = node("domain", "Financial services");
    linked({ fromId: node("skill", "Ledger design").id, toId: fin.id, relation: "cross_knowledge", rationale: "Double entry for a co-op" });
    expect(bears(db, "Financial services").transfers.map((t) => t.from)).toEqual(["Ledger design"]);
  });
  it("is unknown, never no, when nothing bears; a withdrawn fact bears nothing", () => {
    expect(bears(db, "Welding")).toEqual({ skill: "Welding", answer: "unknown", transfers: [], held: 0 });
    const go = node("skill", "Golang");
    const from = node("skill", "Rust");
    linked({ fromId: from.id, toId: go.id, relation: "transfers_to", rationale: "Systems work" });
    invalidateCareerNode(from.id, {}, { db });
    expect(bears(db, "Golang")).toMatchObject({ answer: "unknown", transfers: [] });
  });
  it("says nothing of a transfer whose evidence is all held, not even a count", () => {
    const k = node("skill", "Kubernetes");
    const edge = linked({ fromId: node("skill", "Nomad").id, toId: k.id, relation: "transfers_to", rationale: "Scheduler work" });
    const piece = addCareerEvidence({ edgeId: edge.id }, { sourceKind: "answer", source: "talk", passage: "private" }, { db });
    db.prepare("INSERT INTO held_evidence (evidence_id, recording_id, reason) VALUES (?, NULL, 'may be private')").run(piece.id);
    expect(bears(db, "Kubernetes")).toEqual({ skill: "Kubernetes", answer: "unknown", transfers: [], held: 0 });
    db.exec("DELETE FROM held_evidence");
    expect(bears(db, "Kubernetes").transfers.map((one) => one.from)).toEqual(["Nomad"]);
  });
  it("leaves out a transfer that nobody looked at", () => {
    linkCareerNodes({ fromId: node("skill", "Nomad").id, toId: node("skill", "Kubernetes").id, relation: "transfers_to", rationale: "Scheduler work" }, { db });
    expect(bears(db, "Kubernetes")).toEqual({ skill: "Kubernetes", answer: "unknown", transfers: [], held: 0 });
  });
  it("is an answer, not a list: only the name it is given, at most a handful", () => {
    const target = node("skill", "Terraform");
    for (let i = 0; i < BEARS_AT_MOST + 3; i += 1) linked({ fromId: node("skill", `Tool ${i}`).id, toId: target.id, relation: "transfers_to", rationale: "Infra as code" });
    expect(bears(db, "Terraform").transfers).toHaveLength(BEARS_AT_MOST);
    expect(bears(db, "Terra").answer).toBe("unknown");
    for (const text of ['"', "C++ (.net)", "*", "--kind fact", ""]) expect(() => bears(db, text)).not.toThrow();
  });
});
