// rt-16: made-up certificates and throwaway twins only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { careerCards } from "../career-cards.ts";
import { certificateKey } from "../certificates.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { linkCareerNodes, listCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { listFacts, listWaiting } from "../owner.ts";
import { addLinkedIn, readLinkedIn } from "../material/linkedin.ts";
import { readDocument } from "../material/suggest.ts";
import { fakeModel } from "../model/fake.ts";
import { accept, addText, listSuggestions, suggest, suggestFromLines, takeBack } from "../record.ts";
import { waitingGroups } from "../review.ts";
import { makeZip } from "./material/make.ts";

let root: string;
let home: string;
const NOW = "2026-07-01T10:00:00.000Z";
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-certificates-"));
  home = path.join(root, "demo");
  makeDemo({ home, mode: "own" });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
function read<T>(work: (db: ReturnType<typeof openTwin>) => T): T {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
}
const zip = (rows: string) => makeZip({ "Certifications.csv": `Name,Authority,License Number,Started On,Finished On\n${rows}` });
const answer = (suggestions: unknown[]) => fakeModel([JSON.stringify({ suggestions })]);
const certificate = (name: string, issuer: string, passage: string, more = {}) => ({ do: "fact", kind: "certification", name, issuer, passage, ...more });

describe("certificates as earned facts", () => {
  it("suggests each LinkedIn certificate with its giver, number and written date precision, awaiting yes", () => {
    const bytes = zip("Kiln Safety Certificate,Ember Guild,EG-12,Mar 2019,Mar 2022\nGlaze Chemistry Certificate,Copper School,,2020,");
    const parsed = readLinkedIn(bytes);
    expect(parsed.items.map((item) => item.change)).toEqual([
      { do: "fact", kind: "certification", name: "Kiln Safety Certificate", issuer: "Ember Guild", credentialId: "EG-12", from: "2019-03", to: "2022-03" },
      { do: "fact", kind: "certification", name: "Glaze Chemistry Certificate", issuer: "Copper School", from: "2020" },
    ]);
    addLinkedIn(home, { name: "export.zip", bytes }, { now: NOW });
    expect(read((db) => listSuggestions(db, "waiting"))).toHaveLength(2);
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))).toEqual([]);
  });

  it("keeps an undated resume certificate undated, including after the owner accepts it", async () => {
    const passage = "Kiln Safety Certificate issued by Ember Guild.";
    const doc = addText(home, { name: "resume.txt", text: passage });
    const result = await readDocument(home, doc.id, answer([certificate("Kiln Safety Certificate", "Ember Guild", passage)]), { now: NOW });
    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0]!.change).toEqual({ do: "fact", kind: "certification", name: "Kiln Safety Certificate", issuer: "Ember Guild" });
    accept(home, [read((db) => listSuggestions(db, "waiting"))[0]!.id], { now: NOW });
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))[0]).toMatchObject({ validFrom: null, validTo: null, attributes: { issuer: "Ember Guild" } });
  });

  it("asks once across files for punctuation, case and certificate/certification variants from the same giver", async () => {
    addLinkedIn(home, { name: "export.zip", bytes: zip("Kiln-Safety Certificate,Ember Guild,EG-12,2019,2022") }, { now: NOW });
    const passage = "KILN SAFETY certification — Ember Guild, EG-12, earned 2019, expired 2022.";
    const doc = addText(home, { name: "resume.txt", text: passage });
    await readDocument(home, doc.id, answer([certificate("KILN SAFETY certification", "ember guild", passage, { credentialId: "EG-12", from: "2019", to: "2022" })]), { now: NOW });
    expect(read((db) => listSuggestions(db, "waiting"))).toHaveLength(1);
  });

  it("keeps identically named credentials from different givers separate", () => {
    addLinkedIn(home, { name: "export.zip", bytes: zip("Safety Certificate,Ember Guild,A1,2019,2022\nSafety Certificate,Copper School,B2,2020,2023") }, { now: NOW });
    const waiting = read((db) => listSuggestions(db, "waiting"));
    expect(waiting).toHaveLength(2);
    accept(home, waiting.map((item) => item.id), { now: NOW });
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))).toHaveLength(2);
  });

  it("an expired certificate supports an existing skill only after yes, without changing its freshness or dates", async () => {
    const writable = new DatabaseSync(twinDbPath(home));
    const skill = upsertCareerNode({ kind: "skill", name: "Kiln safety", lastPracticedAt: "2025-06-01" }, { db: writable, now: NOW });
    writable.close();
    const before = read((db) => listFacts(db, { kind: "skill" }).items.find((fact) => fact.link === `sosia:fact/${skill.id}`)!);
    const passage = "Kiln Safety Certificate from Ember Guild, EG-12, earned 2019, expired 2022. Covers Kiln safety.";
    const doc = addText(home, { name: "certificate.txt", text: passage });
    const result = await readDocument(home, doc.id, answer([certificate("Kiln Safety Certificate", "Ember Guild", passage, { credentialId: "EG-12", from: "2019", to: "2022", skills: ["Kiln safety"] })]), { now: NOW });
    // D37 (rt-63): reader emits the certificate (without skills) plus a skill -> certification tie.
    expect(result.suggestions).toHaveLength(1);
    expect(result.ties).toBe(1);
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))).toEqual([]);
    const edgesBefore = read((db) => db.prepare("SELECT COUNT(*) AS n FROM career_edges WHERE from_id = ? OR to_id = ?").get(skill.id, skill.id));
    const waiting = read((db) => listSuggestions(db, "waiting"));
    expect(waiting).toHaveLength(2);
    const [accepted] = accept(home, waiting.map((s) => s.id), { now: NOW });
    const certId = Number(accepted!.link.split("/")[1]);
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))[0]).toMatchObject({ validFrom: "2019", validTo: "2022", attributes: { issuer: "Ember Guild", credentialId: "EG-12" } });
    const after = read((db) => listFacts(db, { kind: "skill" }).items.find((fact) => fact.link === before.link)!);
    expect({ fresh: after.fresh, from: after.validFrom, to: after.validTo }).toEqual({ fresh: before.fresh, from: before.validFrom, to: before.validTo });
    expect(read((db) => db.prepare("SELECT relation FROM career_edges WHERE from_id = ? AND to_id = ?").all(skill.id, certId))).toEqual([{ relation: "evidenced_by" }]);
    expect(edgesBefore).toEqual({ n: 0 });
  });
});


describe("certificate identity and undo regressions", () => {
  it("strips dates invented by the reader from an undated certificate passage", async () => {
    const passage = "Kiln Safety Certificate from Ember Guild.";
    const doc = addText(home, { name: "undated.txt", text: passage });
    const result = await readDocument(home, doc.id, answer([certificate("Kiln Safety Certificate", "Ember Guild", passage, { from: "2019", to: "2022" })]), { now: NOW });
    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0]!.change).not.toHaveProperty("from");
    expect(result.suggestions[0]!.change).not.toHaveProperty("to");
  });

  it.each([
    ["a renewal", "Safety Certificate,Ember Guild,A1,2023,2026", 2],
    ["a different credential number", "Safety Certificate,Ember Guild,A2,2019,2022", 2],
    ["an unknown credential number", "Safety Certificate,Ember Guild,,2019,2022", 1],
    ["an unknown earned date", "Safety Certificate,Ember Guild,A1,,2022", 1],
    ["an unknown giver", "Safety Certificate,,A1,2019,2022", 1],
  ])("resolves %s through acceptance", (_label, row, count) => {
    addLinkedIn(home, { name: "credentials.zip", bytes: zip(`Safety Certificate,Ember Guild,A1,2019,2022\n${row}`) }, { now: NOW });
    const waiting = read((db) => listSuggestions(db, "waiting"));
    expect(waiting).toHaveLength(count);
    accept(home, waiting.map((item) => item.id), { now: NOW });
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))).toHaveLength(count);
  });

  it.each([false, true])("undo restores evidence links and leaves skill ownership and dates unchanged (existing link: %s)", (preexisting) => {
    const change = { do: "fact", kind: "certification", name: "Kiln Safety Certificate", issuer: "Ember Guild", credentialId: "EG-12", from: "2019", to: "2022", skills: ["Kiln safety"] } as const;
    const writable = new DatabaseSync(twinDbPath(home));
    const skill = upsertCareerNode({ kind: "skill", name: "Kiln safety", confirmationState: "inferred", lastPracticedAt: "2025-06-01", validFrom: "2010" }, { db: writable, now: NOW });
    const cert = upsertCareerNode({ kind: "certification", name: change.name, identityKey: certificateKey(change), attributes: { issuer: change.issuer, credentialId: change.credentialId }, validFrom: change.from, validTo: change.to }, { db: writable, now: NOW });
    if (preexisting) linkCareerNodes({ fromId: skill.id, toId: cert.id, relation: "evidenced_by" }, { db: writable, now: NOW });
    writable.close();
    const state = () => read((db) => ({
      skill: db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(skill.id),
      yes: db.prepare("SELECT * FROM owner_yes WHERE node_id = ?").all(skill.id),
      edges: db.prepare("SELECT * FROM career_edges WHERE from_id = ? AND to_id = ?").all(skill.id, cert.id),
    }));
    const before = state();
    const doc = addText(home, { name: "certificate.txt", text: "Kiln Safety Certificate from Ember Guild, EG-12, earned 2019, expired 2022. Covers Kiln safety." });
    suggestFromLines(home, { document: doc.id, from: 1, change: { ...change, skills: [...change.skills] } });
    const suggestion = read((db) => listSuggestions(db, "waiting"))[0]!;
    accept(home, [suggestion.id], { now: NOW });
    expect(state().edges).toHaveLength(1);
    expect(state().skill).toEqual(before.skill);
    expect(state().yes).toEqual(before.yes);
    takeBack(home, suggestion.id);
    expect(state()).toEqual(before);
  });
});


describe("certificates through evidence and review", () => {
  it("shows opposing proof for a uniquely named certificate and applies denial to that same fact", () => {
    addLinkedIn(home, { name: "certificate.zip", bytes: zip("Safety Certificate,Ember Guild,A1,2019,2022") }, { now: NOW });
    const first = read((db) => listSuggestions(db, "waiting"))[0]!;
    const [earned] = accept(home, [first.id], { now: NOW });
    expect(suggest(home, { source: "https://notes.example.invalid/correction", change: { do: "evidence", kind: "certification", name: "Safety Certificate", stance: "denies" }, passage: "The Safety Certificate was never earned." }, { now: NOW })).toBe("added");
    const denial = read((db) => listWaiting(db).items)[0]!;
    expect(denial.against.some((side) => side.link.startsWith("sosia:evidence/") && side.stance === "affirms")).toBe(true);
    const [decided] = accept(home, [denial.id], { now: NOW });
    expect(decided!.link).toBe(earned!.link);
    expect(read((db) => listCareerNodes({ kind: "certification" }, { db }))).toHaveLength(1);
  });

  it("refuses name-only certificate evidence when two issuers make the target ambiguous", () => {
    addLinkedIn(home, { name: "certificate.zip", bytes: zip("Safety Certificate,Ember Guild,A1,2019,2022\nSafety Certificate,Copper School,B1,2019,2022") }, { now: NOW });
    accept(home, read((db) => listSuggestions(db, "waiting")).map((item) => item.id), { now: NOW });
    expect(suggest(home, { source: "https://notes.example.invalid/correction", change: { do: "evidence", kind: "certification", name: "Safety Certificate", stance: "denies" }, passage: "The Safety Certificate was never earned." }, { now: NOW })).toBe("refused");
    expect(read((db) => listSuggestions(db, "waiting"))).toEqual([]);
  });

  it("does not mistake a year-shaped credential number for an earned date", async () => {
    const passage = "Kiln Safety Certificate from Ember Guild, credential number 2024.";
    const doc = addText(home, { name: "credential.txt", text: passage });
    const result = await readDocument(home, doc.id, answer([certificate("Kiln Safety Certificate", "Ember Guild", passage, { credentialId: "2024", from: "2024" })]), { now: NOW });
    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0]!.change).not.toHaveProperty("from");
    expect(result.suggestions[0]!.change).toHaveProperty("credentialId", "2024");
  });

  it("keeps separate credentials on giver career cards and excludes them from waiting list and talk groups", () => {
    addLinkedIn(home, { name: "certificate.zip", bytes: zip("Safety Certificate,Ember Guild,A1,2019,2022\nSafety Certificate,Copper School,B1,2019,2022") }, { now: NOW });
    expect(read((db) => listWaiting(db).items.filter((item) => item.kind === "certification"))).toEqual([]);
    expect(read((db) => careerCards(db).cards.filter((card) => card.of === "giver").map((card) => card.employer).sort())).toEqual(["Copper School", "Ember Guild"]);
    expect(read((db) => waitingGroups(db))).toEqual([]);
  });
});
