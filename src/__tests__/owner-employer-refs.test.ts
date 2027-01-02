import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/store.ts";
import { createTwin, twinDbPath } from "../home.ts";
import { listFacts } from "../owner.ts";
import { addDocument } from "../record.ts";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-refs-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("the employers of a role, by id (rt-80)", () => {
  it("names each with its link, keeps two of one name apart, and never one that is held or denied", () => {
    const home = path.join(dir, "refs");
    createTwin(twinDbPath(home), "own").close();
    const open = addDocument(home, { name: "open.txt", text: "North Star and others." });
    const shut = addDocument(home, { name: "shut.txt", text: "A private firm." });
    const db = new DatabaseSync(twinDbPath(home));
    const at = { db, now: "2026-06-01T09:00:00.000Z" };
    const seen = { sourceKind: "document" as const, source: `${open.link}#line=1`, passage: "North Star." };
    db.prepare(`INSERT OR REPLACE INTO paper_holds (document_id, state, "by", looked_at) VALUES (?, 'held', 'owner', '2026-06-01T09:00:00Z')`).run(shut.id);
    const node = (kind: "employer" | "role" | "project", name: string) => upsertCareerNode({ kind, name, confirmationState: "inferred" }, at);
    const employer = (name: string, as: string, evidence: Parameters<typeof addCareerEvidence>[1]) => {
      const made = node("employer", as);
      db.prepare("UPDATE career_nodes SET name = ? WHERE id = ?").run(name, made.id);
      addCareerEvidence({ nodeId: made.id }, evidence, at);
      return made.id;
    };
    const first = employer("North Star", "North Star one", seen);
    const second = employer("North Star", "North Star two", seen);
    const held = employer("Held Firm", "Held Firm", { sourceKind: "document", source: `${shut.link}#line=1`, passage: "A private firm." });
    const denied = employer("Denied Firm", "Denied Firm", { sourceKind: "answer", source: "interview:2026-05-20", passage: "Never.", stance: "denies" });
    const work = (kind: "role" | "project", name: string, ...of: number[]) => {
      const made = node(kind, name);
      addCareerEvidence({ nodeId: made.id }, seen, at);
      madeOf.set(name, made.id);
      for (const to of of) addCareerEvidence({ edgeId: linkCareerNodes({ fromId: made.id, toId: to, relation: kind === "role" ? "role_at" : "part_of", confirmationState: "inferred" }, at).id }, seen, at);
    };
    const madeOf = new Map<string, number>();
    work("role", "Mate", first);
    work("role", "Pilot", second);
    work("role", "Both", first, second);
    work("role", "Hidden", held);
    work("role", "Refused", denied);
    work("project", "Chart table", second);
    // Part of a job, and of no employer itself: it is at the employer of that job, as the Record says.
    work("project", "Log book", madeOf.get("Mate")!);
    work("project", "Shut book", madeOf.get("Hidden")!);

    const refs = Object.fromEntries(listFacts(db, { kind: ["role", "project"] }).items.map((f) => [f.name, f.employerRefs]));
    const ref = (id: number) => ({ link: `sosia:fact/${id}`, name: "North Star" });
    expect(refs).toEqual({ Mate: [ref(first)], Pilot: [ref(second)], Both: [ref(first), ref(second)], Hidden: [], Refused: [], "Chart table": [ref(second)], "Log book": [ref(first)], "Shut book": [] });
    // Only roles and projects carry it.
    expect(listFacts(db, { kind: "employer" }).items.every((f) => f.employerRefs === undefined)).toBe(true);
    db.close();
  });
});
