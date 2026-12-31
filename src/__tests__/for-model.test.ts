// What a model sees of the made-up demo twin (ap-05): every value it may
// repeat stands in a passage with a link, and nothing withdrawn is handed on.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { forModel, NOT_ON_FILE } from "../model/for-model.ts";
import { find, open, prove } from "../twin.ts";

let dir: string;
let db: DatabaseSync;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-for-model-"));
  makeDemo({ home: path.join(dir, "demo") });
  db = openTwin(path.join(dir, "demo"));
});
afterEach(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
const factId = (name: string): number => (db.prepare("SELECT id FROM career_nodes WHERE name = ?").get(name) as { id: number }).id;
const openFact = (name: string) => forModel(db, { tool: "open", result: open(db, `sosia:fact/${factId(name)}`) }).passages;

describe("what a model sees", () => {
  it("has a passage for a skill's level, proof, freshness and the owner's yes, under the skill's own link", () => {
    const { answer, passages } = forModel(db, { tool: "prove", result: prove(db, "TypeScript") });
    const own = passages.filter((passage) => passage.link === answer!.link);
    expect(own).toHaveLength(1);
    expect(own[0]!.text).toMatch(/^skill: TypeScript \(proven\)\. Level: expert\. Proof 3 of 3: there is something to show\. Freshness: last used \d+ days ago, (?:not )?rusty\. Confirmed by the owner$/);
    expect(forModel(db, { tool: "prove", result: prove(db, "Kubernetes") }).passages[0]!.text).toContain("No level on file");
  });

  it("gives nothing of a withdrawn fact, and no link to it", () => {
    const proved = forModel(db, { tool: "prove", result: prove(db, "Fortran") });
    expect(proved.answer).toMatchObject({ answer: "withdrawn", say: NOT_ON_FILE });
    expect(JSON.stringify(proved)).not.toContain(`sosia:fact/${factId("Fortran")}`);
    expect(openFact("Fortran")).toEqual([]);
  });

  it("opens a role with the employer it is linked to, by name and link only", () => {
    const linked = openFact("Frame builder and tools developer").find((passage) => passage.link === `sosia:fact/${factId("Bramblewick Cycles")}`);
    expect(linked?.text).toBe("Linked: the role Frame builder and tools developer is a role at the employer Bramblewick Cycles");
  });

  it("leaves a withdrawn fact out of what another is linked to", () => {
    const writer = new DatabaseSync(path.join(dir, "demo", "twin.db"));
    writer.prepare("UPDATE career_nodes SET invalidated_at = '2026-06-02T00:00:00.000Z' WHERE name = 'Bramblewick Cycles'").run();
    writer.close();
    expect(openFact("Frame builder and tools developer").some((passage) => passage.text.startsWith("Linked"))).toBe(false);
  });

  it("says where evidence came from, and never passes the day it was added for the day it was said", () => {
    const evidence = forModel(db, { tool: "find", result: find(db, "Kubernetes") }).passages.find((passage) => passage.link.startsWith("sosia:evidence/"));
    expect(evidence).toMatchObject({ from: "the owner's own answer", who: "owner", date: null });
    const said = forModel(db, { tool: "find", result: find(db, "silver brazing", { kind: "recording" }) }).passages[0];
    expect(said!.date).toMatch(/^2025-03-14/);
  });
});

describe("how a fact is described to a model", () => {
  it("is the twin's own entry, never a document", () => {
    const facts = [...forModel(db, { tool: "find", result: find(db, "project") }).passages, ...openFact("Jig planner"), ...forModel(db, { tool: "prove", result: prove(db, "TypeScript") }).passages].filter((passage) => passage.link.startsWith("sosia:fact/"));
    expect(facts.length).toBeGreaterThan(3);
    expect(facts.every((passage) => passage.who === "entry" && passage.from === "the twin's own entry")).toBe(true);
  });

  it("reads a link the way it goes, from either end", () => {
    const line = "Linked: the project Jig planner is part of the employer Bramblewick Cycles";
    expect(openFact("Jig planner").map((passage) => passage.text)).toContain(line);
    expect(openFact("Bramblewick Cycles").map((passage) => passage.text)).toContain(line);
  });

  it("says a fact the owner denied is denied, and not that it waits for a yes", () => {
    const told = [...forModel(db, { tool: "find", result: find(db, "Salesforce", { kind: "fact" }) }).passages, ...openFact("Salesforce"), ...forModel(db, { tool: "prove", result: prove(db, "Salesforce") }).passages].filter((passage) => passage.link === `sosia:fact/${factId("Salesforce")}`);
    expect(told).toHaveLength(3);
    for (const passage of told) {
      expect(passage.text).toContain("denied by the owner");
      expect(passage.text).not.toMatch(/not confirmed/i);
    }
  });

  it("names the opened fact in no linked passage when that fact is in another side", () => {
    const opened = `sosia:fact/${factId("Jig planner")}`;
    const { passages } = forModel(db, { tool: "open", result: open(db, opened) }, (link) => (link === opened ? "elsewhere" : "here"));
    expect(JSON.stringify(passages.filter((passage) => passage.link.startsWith("sosia:fact/")))).toBe("[]");
  });
});

describe("a search for nothing but a kind", () => {
  it("lists the facts of that kind", () => {
    expect(find(db, "employer")[0]).toMatchObject({ kind: "fact", title: "employer: Bramblewick Cycles" });
    expect(find(db, "Roles").map((hit) => hit.title)).toEqual(["role: Frame builder and tools developer"]);
    expect(find(db, "skills", { kind: "fact", limit: 3 })).toHaveLength(3);
    expect(find(db, "skills", { limit: 50 }).some((hit) => hit.title === "skill: Fortran")).toBe(false);
  });

  it("changes nothing for other words, or for a search among recordings", () => {
    expect(find(db, "employer brazing").some((hit) => hit.title.startsWith("employer:"))).toBe(false);
    expect(find(db, "project", { kind: "recording" })).toEqual([]);
  });
});
