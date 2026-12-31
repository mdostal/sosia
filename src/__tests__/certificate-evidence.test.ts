import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { makeDemo } from "../demo.ts";
import { twinDbPath } from "../home.ts";
import { linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { listFacts } from "../owner.ts";
import { find, open, prove, resumeFacts } from "../twin.ts";
import { indexFacts } from "../import-gigradar.ts";

it("linked expired certificates back a skill, surface their metadata and export without refreshing practice", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-cert-evidence-"));
  makeDemo({ home, mode: "own" });
  const db = new DatabaseSync(twinDbPath(home));
  try {
    const skill = upsertCareerNode({ kind: "skill", name: "Kiln safety", lastPracticedAt: "2025-06-01" }, { db });
    const before = prove(db, skill.name);
    const cert = upsertCareerNode({ kind: "certification", name: "Kiln Safety Certificate", validFrom: "2019", validTo: "2022", attributes: { issuer: "Ember Guild" }, confirmationState: "owner_confirmed" }, { db });
    linkCareerNodes({ fromId: skill.id, toId: cert.id, relation: "evidenced_by", confirmationState: "owner_confirmed" }, { db });
    const answer = prove(db, skill.name);
    expect(answer).toMatchObject({ proof: 1, fresh: "fresh" in before ? before.fresh : undefined, certificates: [{ name: cert.name, issuer: "Ember Guild", validFrom: "2019", validTo: "2022" }] });
    expect("evidence" in answer && answer.evidence).toEqual(expect.arrayContaining([expect.objectContaining({ link: `sosia:fact/${cert.id}`, says: expect.stringContaining("ran out in 2022") })]));
    expect(listFacts(db, { kind: "skill" }).items.find(f => f.name === skill.name)).toMatchObject({ proof: 1, lastPracticedAt: "2025-06-01", certificates: [{ name: cert.name }] });
    expect(open(db, `sosia:fact/${skill.id}`)).toMatchObject({ fact: { certificates: [{ name: cert.name }] } });
    expect(resumeFacts(db, "Looking for Kiln safety experience").facts).toEqual(expect.arrayContaining([expect.objectContaining({ name: cert.name })]));
    db.prepare("UPDATE career_nodes SET invalidated_at = '2026-01-01' WHERE id = ?").run(cert.id);
    expect(prove(db, skill.name)).toMatchObject({ proof: 0, certificates: [] });
    db.prepare("UPDATE career_nodes SET invalidated_at = NULL WHERE id = ?").run(cert.id);
    db.prepare("UPDATE career_edges SET invalidated_at = '2026-01-01' WHERE from_id = ? AND to_id = ?").run(skill.id, cert.id);
    expect(prove(db, skill.name)).toMatchObject({ proof: 0, certificates: [] });
    db.prepare("UPDATE career_edges SET invalidated_at = NULL, confirmation_state = 'proposed' WHERE from_id = ? AND to_id = ?").run(skill.id, cert.id);
    expect(prove(db, skill.name)).toMatchObject({ proof: 0, certificates: [] });
  } finally { db.close(); fs.rmSync(home, { recursive: true, force: true }); }
});
it("finds certificates by giver and certificate aliases", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-cert-search-"));
  makeDemo({ home, mode: "own" });
  const db = new DatabaseSync(twinDbPath(home));
  try {
    upsertCareerNode({ kind: "certification", name: "AWS Solutions Architect", attributes: { issuer: "Ember Guild" } }, { db });
    indexFacts(db);
    expect(find(db, "Ember Guild", { kind: "fact" })).toHaveLength(1);
    expect(find(db, "certificates", { kind: "fact" })).toHaveLength(1);
    expect(find(db, "certificate", { kind: "fact" })).toHaveLength(1);
    expect(listFacts(db, { text: "Ember Guild" }).items).toHaveLength(1);
  } finally { db.close(); fs.rmSync(home, { recursive: true, force: true }); }
});
