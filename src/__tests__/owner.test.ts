// All people, companies and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { runAuto, setAuto } from "../auto-accept.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/store.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { buildServer } from "../mcp.ts";
import { opened, type OpenedLine } from "../opened.ts";
import * as owner from "../owner.ts";
import { listEvidence, listFacts, listRecordings, listWaiting, readRecording, type Page } from "../owner.ts";
import { holdPaper } from "../paper-hold.ts";
import { accept, addDocument, addText, listSuggestions, sayNoToFact, sayYesToFact, suggest, suggestFromLines, write } from "../record.ts";
import { answerQuestion } from "../card-questions.ts";
import { careerCards } from "../career-cards.ts";
import { certificateKey } from "../certificates.ts";
import { prove, status } from "../twin.ts";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-owner-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function demo(mode: "own" | "mirror" = "own", before?: (home: string) => void): DatabaseSync {
  const home = path.join(dir, `demo-${mode}`);
  makeDemo({ home, mode });
  before?.(home);
  return openTwin(home);
}

/** Made-up suggestions on the own demo: two for skills, one for a level, and one against Terraform. */
function suggestSome(home: string): void {
  const doc = addDocument(home, { name: "notes.txt", text: "I braze bike frames.\nFortran came back for the jig maths." }).link;
  suggest(home, { source: doc, change: { do: "fact", kind: "skill", name: "Brazing" }, passage: "I braze bike frames.", place: "line 1" }, { now: "2026-07-01T10:00:00.000Z" });
  suggest(home, { source: doc, change: { do: "level", kind: "skill", name: "Fortran", level: "intermediate" }, passage: "Fortran came back for the jig maths." }, { now: "2026-07-01T10:01:00.000Z" });
  suggest(home, { source: "https://code.example/shop-site", change: { do: "evidence", kind: "skill", name: "Terraform", stance: "affirms" }, passage: "infra/main.tf, written by the owner" }, { now: "2026-07-01T10:02:00.000Z" });
  suggest(home, { source: "https://notes.example/t", change: { do: "evidence", kind: "skill", name: "Terraform", stance: "denies" }, passage: "Never touched Terraform." }, { now: "2026-07-01T10:03:00.000Z" });
}

/** Every item of a list, a page at a time. */
function all<T>(read: (after: string | undefined) => Page<T>): { items: T[]; pages: number } {
  const items: T[] = [];
  let after: string | undefined;
  let pages = 0;
  for (;;) {
    const page = read(after);
    pages += 1;
    items.push(...page.items);
    if (page.next === null) return { items, pages };
    expect(pages).toBeLessThan(1000);
    after = page.next;
  }
}

describe("an empty twin that owns its records", () => {
  it("answers every read of owner.ts without throwing", () => {
    const home = path.join(dir, "twin");
    createTwin(twinDbPath(home), "own").close();
    const db = openTwin(home);
    try {
      expect(listFacts(db)).toEqual({ items: [], next: null });
      expect(listFacts(db, { kind: "skill", waiting: true, text: "brazing", limit: 5 })).toEqual({ items: [], next: null });
      expect(listEvidence(db)).toEqual({ items: [], next: null });
      expect(listEvidence(db, { fact: 1 })).toEqual({ items: [], next: null });
      expect(listEvidence(db, { fact: "sosia:fact/1" })).toEqual({ items: [], next: null });
      expect(listRecordings(db)).toEqual({ items: [], next: null });
      expect(listRecordings(db, { held: true })).toEqual({ items: [], next: null });
      expect(listRecordings(db, { held: false })).toEqual({ items: [], next: null });
      expect(readRecording(db, 1)).toBeNull();
      expect(readRecording(db, "sosia:recording/1", { show: true })).toBeNull();
      expect(listWaiting(db)).toEqual({ items: [], next: null });
    } finally {
      db.close();
    }
  });
});

describe("paging", () => {
  it("gives every fact, evidence, recording and waiting suggestion exactly once", () => {
    const db = demo();
    try {
      for (const limit of [1, 2, 3, 7]) {
        // (the own demo gets suggestions in the test below; here the count covers both kinds)
        const facts = all((after) => listFacts(db, { limit, ...(after && { after }) }));
        const evidence = all((after) => listEvidence(db, { limit, ...(after && { after }) }));
        const recordings = all((after) => listRecordings(db, { limit, ...(after && { after }) }));
        const waiting = all((after) => listWaiting(db, { limit, ...(after && { after }) }));
        const count = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n);
        for (const [list, total] of [
          [facts, count("SELECT count(*) AS n FROM career_nodes")],
          [evidence, count("SELECT count(*) AS n FROM career_evidence")],
          [recordings, count("SELECT count(*) AS n FROM episodes")],
          [waiting, count("SELECT count(*) AS n FROM consolidation_proposals WHERE status = 'proposed'") + count("SELECT count(*) AS n FROM suggestions WHERE state = 'waiting'")],
        ] as const) {
          const links = list.items.map((item) => (item as { link: string }).link);
          expect(new Set(links).size).toBe(links.length);
          expect(links.length).toBe(total);
          expect(total).toBeGreaterThan(0);
          if (total > limit) expect(list.pages).toBeGreaterThan(1);
        }
      }
    } finally {
      db.close();
    }
  });

  it("pages through filtered lists without gaps", () => {
    const db = demo();
    try {
      const skills = all((after) => listFacts(db, { kind: "skill", limit: 2, ...(after && { after }) })).items;
      expect(skills.length).toBe(9);
      expect(skills.every((fact) => fact.kind === "skill")).toBe(true);
      const held = all((after) => listRecordings(db, { held: true, limit: 1, ...(after && { after }) })).items;
      expect(held.map((row) => row.held)).toEqual(["may be private", "owner's voice not named"]);
      const shown = all((after) => listRecordings(db, { held: false, limit: 1, ...(after && { after }) })).items;
      expect(shown.map((row) => (row.held === null ? row.title : null))).toEqual(["Frame shop planning", "Workshop walkthrough"]);
    } finally {
      db.close();
    }
  });

  it("refuses a cursor it did not give", () => {
    const db = demo();
    try {
      expect(() => listFacts(db, { after: "not-a-cursor" })).toThrow(/cursor/);
    } finally {
      db.close();
    }
  });
});

describe("facts", () => {
  it("filters by kind, text and what waits for the owner's yes", () => {
    const db = demo();
    try {
      const brazing = listFacts(db, { text: "BRAZ" }).items;
      expect(brazing.map((fact) => fact.name)).toEqual(["Brazing"]);
      expect(brazing[0]).toMatchObject({ kind: "skill", level: "intermediate", confirmed: true, withdrawn: false, evidence: 1, held: 2 });
      const waiting = all((after) => listFacts(db, { waiting: true, limit: 3, ...(after && { after }) })).items;
      expect(waiting.length).toBeGreaterThan(0);
      expect(waiting.every((fact) => !fact.confirmed && !fact.withdrawn)).toBe(true);
      expect(waiting.map((fact) => fact.name)).toContain("TIG welding");
      expect(waiting.map((fact) => fact.name)).not.toContain("Fortran");
      // The owner denied Salesforce: it has its answer and waits for no yes, while the list still says so (PANT-4037).
      expect(waiting.map((fact) => fact.name)).not.toContain("Salesforce");
      expect(listFacts(db, { text: "salesforce" }).items[0]).toMatchObject({ confirmed: false, withdrawn: false, answer: "denied by the owner" });
      expect(status(db)).toMatchObject({ factsDenied: 1 });
      const fortran = listFacts(db, { text: "fortran" }).items[0]!;
      expect(fortran).toMatchObject({ withdrawn: true, link: expect.stringMatching(/^sosia:fact\/\d+$/) });
      expect(listFacts(db, { kind: "employer" }).items.map((fact) => fact.name)).toEqual(["Bramblewick Cycles"]);
    } finally {
      db.close();
    }
  });
});

describe("evidence", () => {
  it("lists a fact's evidence, held pieces by link, date and reason only", () => {
    const db = demo();
    try {
      const brazing = listFacts(db, { text: "brazing" }).items[0]!;
      const rows = listEvidence(db, { fact: brazing.link }).items;
      expect(rows.length).toBe(3);
      expect(rows.every((row) => row.fact === brazing.link)).toBe(true);
      const held = rows.filter((row) => row.held !== null);
      expect(held.map((row) => row.held).sort()).toEqual(["it quotes a held recording", "its recording cannot be found"]);
      for (const row of held) {
        expect(row.says).toBeNull();
        expect(row.source).toBeNull();
        expect(JSON.stringify(row)).not.toMatch(/prescription|stainless/);
      }
      const open = rows.find((row) => row.held === null)!;
      expect(open).toMatchObject({ from: "document", says: "Showed the fillet brazing setup on the head tube.", origin: { from: "recording" } });
      expect(listEvidence(db, { fact: Number(brazing.link.split("/")[1]) }).items).toEqual(rows);
    } finally {
      db.close();
    }
  });
});

describe("a held recording", () => {
  it("lists its link, date and reason, and nothing it says", () => {
    const db = demo();
    try {
      const rows = listRecordings(db).items;
      const errand = rows.find((row) => row.held === "may be private")!;
      expect(errand).toEqual({ link: expect.stringMatching(/^sosia:recording\/\d+$/), source: "circleback", date: "2025-11-20T08:15:00Z", held: "may be private", hiddenFacts: 0 });
      expect(JSON.stringify(rows.filter((row) => row.held))).not.toMatch(/errand|prescription|panel|Steel/i);
      const planning = rows.find((row) => row.held === null && row.title === "Frame shop planning")!;
      expect(planning).toMatchObject({ held: null, url: "https://recordings.example/demo-planning", turns: 4, ownTurns: 2 });
    } finally {
      db.close();
    }
  });

  it("gives its words back only when show is asked for", () => {
    const db = demo();
    try {
      const errand = listRecordings(db, { held: true }).items[0]!;
      const closed = readRecording(db, errand.link)!;
      expect(closed).toEqual({ link: errand.link, source: "circleback", date: errand.date, held: "may be private", turns: null, hiddenFacts: 0, canChange: true, released: false, heldByOwner: false, searched: true });
      expect(JSON.stringify(closed)).not.toMatch(/prescription/);
      const shown = readRecording(db, errand.link, { show: true })!;
      expect(shown).toMatchObject({ link: errand.link, title: "Morning errand", held: "may be private" });
      expect(shown.turns!.map((turn) => turn.text).join(" ")).toMatch(/prescription/);
      expect(shown.turns![0]).toMatchObject({ link: `${errand.link}#turn=0`, at: "0:03", owner: true });
    } finally {
      db.close();
    }
  });

  it("reads a whole recording that is not held, every turn", () => {
    const db = demo();
    try {
      const planning = listRecordings(db, { held: false }).items[0]!;
      const whole = readRecording(db, Number(planning.link.split("/")[1]))!;
      expect(whole.held).toBeNull();
      expect(whole.turns!.map((turn) => turn.speaker)).toEqual(["Ada Fenwick", "Marlo Quill", "Ada Fenwick", "Marlo Quill"]);
    } finally {
      db.close();
    }
  });
});

describe("every recording source", () => {
  it("lists and reads recordings that did not come from circleback, held by the same check", () => {
    const home = path.join(dir, "twin");
    const writer = createTwin(twinDbPath(home), "own");
    setMeta(writer, "owner_names", JSON.stringify(["Juno Pell"]));
    const add = writer.prepare(
      `INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at)
       VALUES (?, ?, ?, ?, '[]', ?, '{}', 'x', '2026-01-01', '2026-01-01')`,
    );
    add.run("cardea", "call-1", "2026-02-01T10:00:00Z", "Call about a kiln", "# Call\n\n## Transcript\n\n- [0:04] **Juno Pell:** I fire the kiln on Tuesdays.\n- [0:09] **Caller:** Thanks.\n");
    add.run("memo", "int-1", "2026-02-02T10:00:00Z", "Clinic visit", "# Visit\n\n## Transcript\n\n- **Juno Pell:** The surgeon called back.\n");
    add.run("notes", "n-1", "2026-02-03T10:00:00Z", "Loose note", "Just a note without a transcript.");
    writer.close();
    const db = openTwin(home);
    try {
      const rows = listRecordings(db).items;
      expect(rows.map((row) => row.source)).toEqual(["cardea", "memo", "notes"]);
      expect(rows.map((row) => row.held)).toEqual([null, "may be private", "no transcript"]);
      expect(rows[0]).toMatchObject({ title: "Call about a kiln", turns: 2, ownTurns: 1 });
      expect(JSON.stringify(rows.slice(1))).not.toMatch(/Clinic|surgeon|Loose/);
      const call = readRecording(db, rows[0]!.link)!;
      expect(call.turns!.map((turn) => turn.text)).toEqual(["I fire the kiln on Tuesdays.", "Thanks."]);
      expect(readRecording(db, rows[1]!.link)!.turns).toBeNull();
      expect(readRecording(db, rows[1]!.link, { show: true })!.turns![0]!.text).toBe("The surgeon called back.");
      expect(readRecording(db, rows[2]!.link, { show: true })).toMatchObject({ turns: [], text: "Just a note without a transcript." });
    } finally {
      db.close();
    }
  });
});

describe("what waits for a yes", () => {
  it("lists the waiting suggestion with where it came from", () => {
    const db = demo();
    try {
      const rows = listWaiting(db).items;
      expect(rows).toEqual([
        {
          id: expect.any(Number),
          type: "proposal",
          link: expect.stringMatching(/^suggestion\/\d+$/),
          kind: "skill",
          label: "Laser cutting",
          date: "2026-06-01T09:00:00.000Z",
          from: expect.stringMatching(/^sosia:recording\/\d+$/),
          fromName: null,
          held: null,
          passage: null,
          place: null,
          change: null,
          against: [],
        },
      ]);
    } finally {
      db.close();
    }
  });

  it("lists suggestions first, with their words, where they came from and what a yes writes; pages through both kinds", () => {
    const db = demo("own", suggestSome);
    try {
      const rows = listWaiting(db).items;
      expect(rows.map((row) => [row.type, row.label])).toEqual([
        ["suggestion", "Another source for Brazing"],
        ["suggestion", "Terraform"],
        ["suggestion", "Not Terraform"],
        ["proposal", "Laser cutting"],
      ]);
      expect(rows[0]).toMatchObject({ link: expect.stringMatching(/^sosia:suggestion\/\d+$/), from: expect.stringMatching(/^sosia:document\/\d+$/), fromName: "notes.txt", passage: "I braze bike frames.", place: "line 1", change: { do: "fact", name: "Brazing" }, against: [] });
      for (const limit of [1, 2, 3]) expect(all((after) => listWaiting(db, { limit, ...(after && { after }) })).items).toEqual(rows);
      expect(() => listWaiting(db, { after: "x1" })).toThrow();
    } finally {
      db.close();
    }
  });

  it("names a document source by its file and line, and nothing else by a name", () => {
    const db = demo("own", (home) => {
      const doc = addDocument(home, { name: "workshop-notes.txt", text: "Sanded the deck.\nI weld steel gates." }).link;
      suggest(home, { source: `${doc}#line=2`, change: { do: "fact", kind: "skill", name: "Welding" }, passage: "I weld steel gates.", place: "line 2" });
      suggest(home, { source: "https://notes.example/w", change: { do: "fact", kind: "skill", name: "Sanding" }, passage: "Sanded it." });
    });
    try {
      const rows = listWaiting(db).items;
      expect(rows.find((row) => row.label === "Welding")).toMatchObject({ from: expect.stringMatching(/^sosia:document\/\d+#line=2$/), fromName: "workshop-notes.txt, line 2" });
      expect(rows.find((row) => row.label === "Sanding")).toMatchObject({ from: "https://notes.example/w", fromName: null });
      expect(rows.find((row) => row.type === "proposal")!.fromName).toBeNull();
    } finally {
      db.close();
    }
  });

  it("puts what disagrees beside a suggestion: evidence on file that still counts, and the other waiting suggestion", () => {
    const db = demo("own", suggestSome);
    try {
      const rows = listWaiting(db).items;
      const yes = rows.find((row) => row.label === "Terraform")!;
      const no = rows.find((row) => row.label === "Not Terraform")!;
      // The demo's Terraform is disputed: something on file denies it, and something affirms it.
      expect(yes.against.some((side) => side.link.startsWith("sosia:evidence/") && side.stance === "denies")).toBe(true);
      expect(yes.against).toContainEqual(expect.objectContaining({ link: no.link, suggestion: no.id, stance: "denies", says: "Never touched Terraform." }));
      expect(no.against).toContainEqual(expect.objectContaining({ link: yes.link, suggestion: yes.id, stance: "affirms" }));
      expect(no.against.some((side) => side.link.startsWith("sosia:evidence/") && side.stance === "affirms")).toBe(true);
      expect(rows.find((row) => row.label === "Another source for Brazing")!.against).toEqual([]);
    } finally {
      db.close();
    }
  });

  it("keeps the words of a suggestion from a held recording back", () => {
    const db = demo("mirror");
    db.close();
    const file = twinDbPath(path.join(dir, "demo-mirror"));
    const writer = new DatabaseSync(file);
    const errand = writer.prepare("SELECT id FROM episodes WHERE external_id = 'demo-errand'").get() as { id: number };
    writer.prepare(
      `INSERT INTO consolidation_proposals (episode_id, kind, dedupe_key, label, payload, provenance, created_at)
       VALUES (?, 'skill', 'skill:pharmacy', 'Pharmacy errands', '{}', '{}', '2026-06-02')`,
    ).run(errand.id);
    writer.close();
    const reader = openTwin(path.join(dir, "demo-mirror"));
    try {
      const row = listWaiting(reader).items.find((item) => item.from === `sosia:recording/${errand.id}`)!;
      expect(row).toMatchObject({ label: null, held: "may be private" });
      expect(JSON.stringify(row)).not.toMatch(/harmacy/);
    } finally {
      reader.close();
    }
  });
});

describe("the agents' door", () => {
  it("offers none of the owner's reads", async () => {
    const server = buildServer(path.join(dir, "no-twin"));
    const client = new Client({ name: "test", version: "0.0.0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    try {
      const names = (await client.listTools()).tools.map((tool) => tool.name);
      expect(names.length).toBeGreaterThan(0);
      const reads = Object.keys(owner).filter((name) => typeof (owner as Record<string, unknown>)[name] === "function");
      expect(reads.length).toBeGreaterThanOrEqual(5);
      const snake = (name: string) => name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
      for (const name of names) {
        for (const read of reads) expect(name.toLowerCase()).not.toContain(snake(read));
        expect(name).not.toMatch(/facts|evidence|recordings|waiting|list|read_recording/i);
      }
      const source = fs.readFileSync(path.resolve(import.meta.dirname, "..", "mcp.ts"), "utf8");
      expect(source).not.toMatch(/owner\.ts/);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe("a skill's four answers (ap-06)", () => {
  it("puts level, proof, freshness and the owner's yes side by side, each as prove() reads it", () => {
    const db = demo();
    try {
      const skills = all((after) => listFacts(db, { kind: "skill", ...(after && { after }) })).items;
      expect(skills.length).toBeGreaterThan(0);
      for (const skill of skills) {
        expect(skill).toHaveProperty("level");
        expect(skill).toHaveProperty("confirmed");
        expect([0, 1, 2, 3]).toContain(skill.proof);
        expect(typeof skill.proofMeans).toBe("string");
        expect(skill.fresh === null || typeof skill.fresh.score === "number" || skill.fresh.score === null).toBe(true);
        if (skill.withdrawn) continue;
        const proved = prove(db, skill.name);
        expect({ proof: skill.proof, proofMeans: skill.proofMeans, answer: skill.answer, confirmed: skill.confirmed }).toEqual({
          proof: proved.proof,
          proofMeans: proved.proofMeans,
          answer: proved.answer,
          confirmed: proved.confirmed,
        });
        expect(skill.fresh?.score ?? null).toBe((proved as { fresh?: { score: number | null } }).fresh?.score ?? null);
      }
      // Something to show and only mentioned both appear in the demo.
      expect(skills.some((skill) => skill.proof === 3)).toBe(true);
      expect(skills.some((skill) => skill.withdrawn && skill.answer === "withdrawn" && skill.proof === 0)).toBe(true);
    } finally {
      db.close();
    }
  });
});

describe("Record: Jobs, Projects, Technologies (rt-82)", () => {
  const RESUME_V1 = [
    "Marlo Quill — Systems Engineer",
    "Experience across mapping, routing, print production queues and warehouse automation over fourteen years of commercial work.",
    "Worked as Lead engineer at Larkspur Maps from 2019 to 2023 building Print orders, Tile cache and Map export pipelines in Node, Rust, TypeScript and SQLite.",
    "Earlier built dispatch tooling, geospatial indexing, offline map packaging, telemetry checks and automated print proofing for regional map teams.",
    "Collaborated with editors, cartographers and field surveyors on dependable releases, clear documentation and quiet on-call handovers.",
  ].join("\n");
  const RESUME_V2 = [
    "Marlo Quill — Principal Systems Engineer",
    "Experience across mapping, routing, print production queues and warehouse automation over fourteen years of commercial work.",
    "Worked as Lead engineer at Larkspur Maps from 2019 to 2023 building Print orders, Tile cache and Map export pipelines in Node, Rust, TypeScript and SQLite.",
    "Earlier built dispatch tooling, geospatial indexing, offline map packaging, telemetry checks and automated print proofing for regional map teams.",
    "Collaborated with editors, cartographers and field surveyors on dependable releases, clear documentation and quiet on-call handovers.",
  ].join("\n");

  function makeCareerTwin(name: string): { home: string; db: DatabaseSync } {
    const home = path.join(dir, name);
    createTwin(twinDbPath(home), "own").close();
    const db = new DatabaseSync(twinDbPath(home));
    setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
    return { home, db };
  }

  it("AC 1: groups roles under Jobs with employer, years, projects, technologies, distinct sources and owner yes; keeps an employer without a role", () => {
    const { home, db } = makeCareerTwin("ac1");
    try {
      const doc1 = addDocument(home, { name: "cv.txt", text: "Larkspur Maps career history." }).link;
      const doc2 = addDocument(home, { name: "notes.txt", text: "Separate engineering notes about Larkspur Maps and its print orders." }).link;

      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", validFrom: "2018", validTo: "2024", confirmationState: "owner_confirmed" }, { db });
      const role1 = upsertCareerNode({ kind: "role", name: "Senior engineer", validFrom: "2018", validTo: "2021", confirmationState: "owner_confirmed" }, { db });
      const role2 = upsertCareerNode({ kind: "role", name: "Staff engineer", validFrom: "2021", validTo: "2024", confirmationState: "owner_confirmed" }, { db });
      linkCareerNodes({ fromId: role1.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, { db });
      linkCareerNodes({ fromId: role2.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, { db });
      addCareerEvidence({ nodeId: role1.id }, { sourceKind: "document", source: `${doc1}#line=1`, passage: "Senior engineer at Larkspur Maps", ownerConfirmed: true }, { db });
      addCareerEvidence({ nodeId: role1.id }, { sourceKind: "document", source: `${doc2}#line=1`, passage: "Notes on Senior engineer role", ownerConfirmed: true }, { db });
      addCareerEvidence({ nodeId: role2.id }, { sourceKind: "document", source: `${doc1}#line=1`, passage: "Staff engineer at Larkspur Maps", ownerConfirmed: true }, { db });

      const projectNames = ["Print orders", "Tile cache", "Map export"];
      const techNames = ["TypeScript", "SQLite", "Rust", "PostgreSQL", "PostGIS", "Docker", "Linux", "Redis", "GraphQL"];
      const projects = projectNames.map((n) => {
        const p = upsertCareerNode({ kind: "project", name: n, validFrom: "2019", validTo: "2023", confirmationState: "owner_confirmed" }, { db });
        linkCareerNodes({ fromId: p.id, toId: emp.id, relation: "part_of", confirmationState: "owner_confirmed" }, { db });
        addCareerEvidence({ nodeId: p.id }, { sourceKind: "document", source: `${doc1}#line=1`, passage: `${n} at Larkspur Maps`, ownerConfirmed: true }, { db });
        return p;
      });
      techNames.forEach((n, idx) => {
        const t = upsertCareerNode({ kind: "skill", name: n, confirmationState: "owner_confirmed" }, { db });
        linkCareerNodes({ fromId: projects[idx % 3]!.id, toId: t.id, relation: "uses_skill", confirmationState: "owner_confirmed" }, { db });
        addCareerEvidence({ nodeId: t.id }, { sourceKind: "document", source: `${doc1}#line=1`, passage: `Used ${n}`, ownerConfirmed: true }, { db });
      });

      // An employer with no role stays a row of its own in Jobs.
      const solo = upsertCareerNode({ kind: "employer", name: "Solitary Loom", validFrom: "2015", validTo: "2017", confirmationState: "owner_confirmed" }, { db });
      addCareerEvidence({ nodeId: solo.id }, { sourceKind: "document", source: `${doc1}#line=1`, passage: "Worked at Solitary Loom", ownerConfirmed: true }, { db });

      const jobs = listFacts(db, { group: "jobs" }).items;
      const larkspur = jobs.filter((row) => row.employers.includes("Larkspur Maps"));
      expect(larkspur).toHaveLength(2);
      expect(jobs.some((row) => row.kind === "employer" && row.name === "Larkspur Maps")).toBe(false);
      for (const row of larkspur) {
        expect(row.employers).toEqual(["Larkspur Maps"]);
        expect(row.projects).toBe(3);
        expect(row.technologies).toBe(9);
        expect(row.state).toBe("yes");
        expect(row.takenIn).toBe(false);
      }
      expect(larkspur.find((r) => r.name === "Senior engineer")).toMatchObject({ from: "2018", to: "2021", sources: 2 });
      expect(larkspur.find((r) => r.name === "Staff engineer")).toMatchObject({ from: "2021", to: "2024", sources: 1 });
      const soloRow = jobs.find((row) => row.name === "Solitary Loom");
      expect(soloRow).toMatchObject({ kind: "employer", from: "2015", to: "2017", projects: 0, technologies: 0, sources: 1, state: "yes", takenIn: false });
    } finally {
      db.close();
    }
  });

  it("AC 2: two close versions of one resume count as 1 distinct source and match only='one-source'", () => {
    const { home, db } = makeCareerTwin("ac2");
    try {
      const d1 = addDocument(home, { name: "resume-2023-a.txt", text: RESUME_V1 }).link;
      const d2 = addDocument(home, { name: "resume-2023-b.txt", text: RESUME_V2 }).link;
      const other = addDocument(home, { name: "performance-review.txt", text: "Annual review praising reliable on-call rotation and database migrations for the ferry timetable platform." }).link;

      const oneSourceRole = upsertCareerNode({ kind: "role", name: "Lead engineer", validFrom: "2019", validTo: "2023", confirmationState: "owner_confirmed" }, { db });
      addCareerEvidence({ nodeId: oneSourceRole.id }, { sourceKind: "document", source: `${d1}#line=3`, passage: "Lead engineer at Larkspur Maps" }, { db });
      addCareerEvidence({ nodeId: oneSourceRole.id }, { sourceKind: "document", source: `${d2}#line=3`, passage: "Lead engineer at Larkspur Maps" }, { db });

      const twoSourceRole = upsertCareerNode({ kind: "role", name: "Systems developer", validFrom: "2015", validTo: "2019", confirmationState: "owner_confirmed" }, { db });
      addCareerEvidence({ nodeId: twoSourceRole.id }, { sourceKind: "document", source: `${d1}#line=4`, passage: "Systems developer" }, { db });
      addCareerEvidence({ nodeId: twoSourceRole.id }, { sourceKind: "document", source: `${other}#line=1`, passage: "Reliable on-call rotation" }, { db });

      const allJobs = listFacts(db, { group: "jobs" }).items;
      expect(allJobs.find((r) => r.name === "Lead engineer")?.sources).toBe(1);
      expect(allJobs.find((r) => r.name === "Systems developer")?.sources).toBe(2);

      const oneOnly = listFacts(db, { group: "jobs", only: "one-source" }).items;
      expect(oneOnly.map((r) => r.name)).toEqual(["Lead engineer"]);
    } finally {
      db.close();
    }
  });

  it("AC 3: Orderbase taken in automatically is in only='taken-in'; after owner yes it leaves only='taken-in'", async () => {
    const { home, db } = makeCareerTwin("ac3");
    try {
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", validFrom: "2019", validTo: "2023", confirmationState: "owner_confirmed" }, { db });
      const ts = upsertCareerNode({ kind: "skill", name: "TypeScript", confirmationState: "owner_confirmed" }, { db });
      db.close();

      const doc1Text = "Marlo Quill built Orderbase at Larkspur Maps (2020-2022) using TypeScript.";
      const doc2Text = "Reference for Marlo Quill: Orderbase at Larkspur Maps (2020-2022) with TypeScript.";
      const doc1 = addDocument(home, { name: "cv-1.txt", text: doc1Text }).link;
      const doc2 = addDocument(home, { name: "notes-2.txt", text: doc2Text }).link;
      const w = new DatabaseSync(twinDbPath(home));
      addCareerEvidence({ nodeId: emp.id }, { sourceKind: "document", source: doc1, passage: doc1Text, ownerConfirmed: true }, { db: w });
      addCareerEvidence({ nodeId: ts.id }, { sourceKind: "document", source: doc1, passage: doc1Text, ownerConfirmed: true }, { db: w });
      w.close();

      // Suggest Orderbase project + tie to Orderbase from two independent sources, then let auto-accept take both in.
      expect(suggest(home, { source: doc1, change: { do: "fact", kind: "project", name: "Orderbase", employer: "Larkspur Maps", from: "2020", to: "2022" }, passage: doc1Text })).toBe("added");
      expect(suggest(home, { source: doc2, change: { do: "fact", kind: "project", name: "Orderbase", employer: "Larkspur Maps", from: "2020", to: "2022" }, passage: doc2Text })).toBe("added");
      expect(suggest(home, {
        source: doc1,
        change: { do: "tie", kind: "skill", name: "TypeScript", to: { kind: "project", name: "Orderbase", employer: "Larkspur Maps" } },
        passage: doc1Text,
      })).toBe("added");
      expect(suggest(home, {
        source: doc2,
        change: { do: "tie", kind: "skill", name: "TypeScript", to: { kind: "project", name: "Orderbase", employer: "Larkspur Maps" } },
        passage: doc2Text,
      })).toBe("added");
      setAuto(home, { enabled: true, level: "careful" }, { open: true });
      const pass = await runAuto(home, { level: "careful", open: true });
      expect(pass.taken).toBeGreaterThanOrEqual(2);

      const reader1 = openTwin(home);
      try {
        const taken = listFacts(reader1, { kind: "project", only: "taken-in" }).items;
        const orderbase = taken.find((r) => r.name === "Orderbase");
        expect(orderbase).toBeDefined();
        expect(orderbase?.state).toBe("taken_in");
        expect(orderbase?.takenIn).toBe(true);
        const orderbaseId = Number(orderbase!.link.split("/")[1]);
        reader1.close();

        // Owner says yes -> leaves only='taken-in' and only='not-yet'.
        sayYesToFact(home, orderbaseId);
      } finally {
        try { reader1.close(); } catch { /* already closed */ }
      }

      const reader2 = openTwin(home);
      try {
        expect(listFacts(reader2, { kind: "project", only: "taken-in" }).items.some((r) => r.name === "Orderbase")).toBe(false);
        expect(listFacts(reader2, { kind: "project", only: "not-yet" }).items.some((r) => r.name === "Orderbase")).toBe(false);
        const row = listFacts(reader2, { kind: "project" }).items.find((r) => r.name === "Orderbase");
        expect(row?.state).toBe("yes");
      } finally {
        reader2.close();
      }
    } finally {
      try { db.close(); } catch { /* closed above */ }
    }
  });

  it("AC 8 & Projects: technology Where lists 3 jobs + more count and useSpans; project lists forWhom and technologies; held pieces speak nowhere", () => {
    const { home, db } = makeCareerTwin("ac8");
    try {
      const freeDoc = addDocument(home, { name: "career.txt", text: "Career facts." });
      const heldDoc = addDocument(home, { name: "private-diary.txt", text: "Secret client and secret project." });
      db.close();
      holdPaper(home, heldDoc.id);

      const w = new DatabaseSync(twinDbPath(home));
      try {
        const emps = [
          ["Larkspur Maps", "Lead engineer", "2019", "2023"],
          ["Moorhen Press", "Senior engineer", "2016", "2018"],
          ["Gullwing Ferries", "Systems developer", "2013", "2015"],
          ["Kestrel Rail", "Junior developer", "2010", "2012"],
        ] as const;
        const sql = upsertCareerNode({ kind: "skill", name: "SQLite", confirmationState: "owner_confirmed" }, { db: w });
        addCareerEvidence({ nodeId: sql.id }, { sourceKind: "document", source: `${freeDoc.link}#line=1`, passage: "SQLite across jobs", ownerConfirmed: true }, { db: w });

        let larkspurId = 0;
        for (const [empName, roleName, from, to] of emps) {
          const e = upsertCareerNode({ kind: "employer", name: empName, validFrom: from, validTo: to, confirmationState: "owner_confirmed" }, { db: w });
          if (empName === "Larkspur Maps") larkspurId = e.id;
          const r = upsertCareerNode({ kind: "role", name: roleName, validFrom: from, validTo: to, confirmationState: "owner_confirmed" }, { db: w });
          linkCareerNodes({ fromId: r.id, toId: e.id, relation: "role_at", confirmationState: "owner_confirmed" }, { db: w });
          const edge = linkCareerNodes({ fromId: r.id, toId: sql.id, relation: "uses_skill", confirmationState: "owner_confirmed" }, { db: w });
          addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${freeDoc.link}#line=1`, passage: `SQLite at ${empName}`, ownerConfirmed: true }, { db: w });
        }

        // Held employer + held edge to SQLite + held project + held client: must never show or add to counts.
        const heldEmp = upsertCareerNode({ kind: "employer", name: "Secret Vault Corp", validFrom: "2024", validTo: "2025" }, { db: w });
        addCareerEvidence({ nodeId: heldEmp.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "Secret Vault Corp" }, { db: w });
        const heldEdge = linkCareerNodes({ fromId: heldEmp.id, toId: sql.id, relation: "uses_skill" }, { db: w });
        addCareerEvidence({ edgeId: heldEdge.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "SQLite at Secret Vault Corp" }, { db: w });

        const client = upsertCareerNode({ kind: "client", name: "Northsea Hydro", confirmationState: "owner_confirmed" }, { db: w });
        const heldClient = upsertCareerNode({ kind: "client", name: "Covert Client" }, { db: w });
        addCareerEvidence({ nodeId: heldClient.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "Covert Client" }, { db: w });

        const proj = upsertCareerNode({ kind: "project", name: "Print orders", validFrom: "2020", validTo: "2022", confirmationState: "owner_confirmed" }, { db: w });
        linkCareerNodes({ fromId: proj.id, toId: larkspurId, relation: "part_of", confirmationState: "owner_confirmed" }, { db: w });
        linkCareerNodes({ fromId: proj.id, toId: client.id, relation: "client_of", confirmationState: "owner_confirmed" }, { db: w });
        const heldClientEdge = linkCareerNodes({ fromId: proj.id, toId: heldClient.id, relation: "client_of" }, { db: w });
        addCareerEvidence({ edgeId: heldClientEdge.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "For Covert Client" }, { db: w });
        linkCareerNodes({ fromId: proj.id, toId: sql.id, relation: "uses_skill", confirmationState: "owner_confirmed" }, { db: w });
        addCareerEvidence({ nodeId: proj.id }, { sourceKind: "document", source: `${freeDoc.link}#line=1`, passage: "Print orders" }, { db: w });
        addCareerEvidence({ nodeId: proj.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "Private note on Print orders" }, { db: w });

        const heldProj = upsertCareerNode({ kind: "project", name: "Hidden Initiative", validFrom: "2021", validTo: "2022" }, { db: w });
        addCareerEvidence({ nodeId: heldProj.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "Hidden Initiative" }, { db: w });
        const heldProjEdge = linkCareerNodes({ fromId: heldProj.id, toId: larkspurId, relation: "part_of" }, { db: w });
        addCareerEvidence({ edgeId: heldProjEdge.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "Hidden Initiative at Larkspur Maps" }, { db: w });

        const techs = listFacts(w, { kind: ["skill", "concept", "methodology"] }).items;
        const sqlRow = techs.find((r) => r.name === "SQLite")!;
        expect(sqlRow.where).toBeDefined();
        expect(sqlRow.where!.names).toHaveLength(3);
        expect(sqlRow.where!.more).toBe(1);
        expect(sqlRow.where!.names).not.toContain("Secret Vault Corp");
        expect(sqlRow.useSpans?.length).toBeGreaterThan(0);
        expect(sqlRow.from).toBe("2010");
        expect(sqlRow.to).toBe("2023");

        const projRows = listFacts(w, { kind: "project" }).items;
        const printOrders = projRows.find((r) => r.name === "Print orders")!;
        expect(printOrders.forWhom).toEqual(["Larkspur Maps", "Northsea Hydro"]);
        expect(printOrders.forWhom).not.toContain("Covert Client");
        expect(printOrders.technologies).toBe(1);
        expect(printOrders.technologyList).toEqual({ names: ["SQLite"], more: 0 });
        expect(printOrders.sources).toBe(1);
        expect(projRows.some((r) => r.name === "Hidden Initiative")).toBe(false);

        const jobs = listFacts(w, { group: "jobs" }).items;
        expect(jobs.some((r) => r.name === "Secret Vault Corp")).toBe(false);
        const larkspurJob = jobs.find((r) => r.employers.includes("Larkspur Maps"))!;
        expect(larkspurJob.projects).toBe(1);
        expect(larkspurJob.clients).toBe(1);
        expect(larkspurJob.technologyList).toEqual({ names: ["SQLite"], more: 0 });
      } finally {
        w.close();
      }
    } finally {
      try { db.close(); } catch { /* closed */ }
    }
  });

  it("Point 3: technologyList picks first 3 visible names (most used first, then by name), never held or denied, and counts clients on Jobs", () => {
    const { home, db } = makeCareerTwin("point3-tech-preview");
    try {
      const freeDoc = addDocument(home, { name: "cv.txt", text: "Free work record." });
      const heldDoc = addDocument(home, { name: "private.txt", text: "Held skill record." });
      db.close();
      holdPaper(home, heldDoc.id);

      const w = new DatabaseSync(twinDbPath(home));
      try {
        const at = { db: w };
        const yes = { confirmationState: "owner_confirmed" as const };
        const empA = upsertCareerNode({ kind: "employer", name: "Bramblewick Cycles", validFrom: "2018-03", ...yes }, at);
        const roleA = upsertCareerNode({ kind: "role", name: "Tools developer", validFrom: "2018-03", ...yes }, at);
        linkCareerNodes({ fromId: roleA.id, toId: empA.id, relation: "role_at", ...yes }, at);

        const empB = upsertCareerNode({ kind: "employer", name: "Freelance", validFrom: "2016-04", validTo: "2018-02", ...yes }, at);
        const roleB = upsertCareerNode({ kind: "role", name: "Web developer", validFrom: "2016-04", validTo: "2018-02", ...yes }, at);
        linkCareerNodes({ fromId: roleB.id, toId: empB.id, relation: "role_at", ...yes }, at);
        for (const cName of ["Hobnail Bakery", "Quillfeather Books", "Nettlebed Farm"]) {
          const client = upsertCareerNode({ kind: "client", name: cName, ...yes }, at);
          linkCareerNodes({ fromId: roleB.id, toId: client.id, relation: "client_of", ...yes }, at);
        }

        const projA = upsertCareerNode({ kind: "project", name: "Order book", validFrom: "2019", validTo: "2020-05", ...yes }, at);
        linkCareerNodes({ fromId: projA.id, toId: empA.id, relation: "part_of", ...yes }, at);

        const rust = upsertCareerNode({ kind: "skill", name: "Rust", ...yes }, at);
        const alpha = upsertCareerNode({ kind: "skill", name: "AlphaKit", ...yes }, at);
        const beta = upsertCareerNode({ kind: "skill", name: "BetaKit", ...yes }, at);
        const zig = upsertCareerNode({ kind: "skill", name: "Zig", ...yes }, at);
        const heldTech = upsertCareerNode({ kind: "skill", name: "HeldTech" }, at);
        const deniedTech = upsertCareerNode({ kind: "skill", name: "DeniedTech" }, at);
        addCareerEvidence({ nodeId: heldTech.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "HeldTech" }, at);
        addCareerEvidence({ nodeId: rust.id }, { sourceKind: "document", source: `${freeDoc.link}#line=1`, passage: "Rust", ownerConfirmed: true }, at);

        for (const [fromId, toId] of [
          [roleA.id, rust.id], [projA.id, rust.id], [roleB.id, rust.id],
          [roleA.id, alpha.id], [roleB.id, alpha.id], [projA.id, alpha.id],
          [roleA.id, beta.id], [projA.id, beta.id],
          [roleA.id, zig.id], [projA.id, zig.id],
        ] as const) {
          linkCareerNodes({ fromId, toId, relation: "uses_skill", ...yes }, at);
        }
        const heldEdge = linkCareerNodes({ fromId: roleA.id, toId: heldTech.id, relation: "uses_skill" }, at);
        addCareerEvidence({ edgeId: heldEdge.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "Used HeldTech" }, at);
        linkCareerNodes({ fromId: roleA.id, toId: deniedTech.id, relation: "uses_skill" }, at);
        w.close();
        sayNoToFact(home, deniedTech.id);

        const r = openTwin(home);
        try {
          const jobs = listFacts(r, { group: "jobs" }).items;
          const jobA = jobs.find((row) => row.employers.includes("Bramblewick Cycles"))!;
          expect(jobA.technologies).toBe(4);
          expect(jobA.technologyList).toEqual({ names: ["AlphaKit", "Rust", "BetaKit"], more: 1 });
          expect(jobA.technologyList!.names).not.toContain("HeldTech");
          expect(jobA.technologyList!.names).not.toContain("DeniedTech");

          const jobB = jobs.find((row) => row.employers.includes("Freelance"))!;
          expect(jobB.projects).toBe(0);
          expect(jobB.clients).toBe(3);
          expect(jobB.technologyList).toEqual({ names: ["AlphaKit", "Rust"], more: 0 });

          const projs = listFacts(r, { kind: "project" }).items;
          const orderBook = projs.find((row) => row.name === "Order book")!;
          expect(orderBook.technologies).toBe(4);
          expect(orderBook.technologyList).toEqual({ names: ["AlphaKit", "Rust", "BetaKit"], more: 1 });
        } finally {
          r.close();
        }
      } finally {
        try { w.close(); } catch { /* closed */ }
      }
    } finally {
      try { db.close(); } catch { /* closed */ }
    }
  });

  describe("the list and the opened page say the same (rt-82, review of b983e743)", () => {
    const yes = { confirmationState: "owner_confirmed" as const };
    type At = { db: DatabaseSync };
    const node = (at: At, kind: Parameters<typeof upsertCareerNode>[0]["kind"], name: string, more: Partial<Parameters<typeof upsertCareerNode>[0]> = {}) => upsertCareerNode({ kind, name, ...yes, ...more }, at).id;
    const tie = (at: At, fromId: number, toId: number, relation: "role_at" | "part_of" | "uses_skill" | "client_of") => void linkCareerNodes({ fromId, toId, relation, ...yes }, at);
    const made = <T>(name: string, write: (at: At) => T, read: (db: DatabaseSync, ids: T) => void): void => {
      const { home, db } = makeCareerTwin(name);
      let ids: T;
      try {
        ids = write({ db });
      } finally {
        db.close();
      }
      const r = openTwin(home);
      try {
        read(r, ids);
      } finally {
        r.close();
      }
    };
    const idsOf = (lines: OpenedLine[]): number[] => lines.map((l) => Number(l.link.split("/")[1]));

    it("shows on a role's page what is tied only to its employer, under that employer's name", () => {
      made(
        "only-employer",
        (at) => {
          const emp = node(at, "employer", "Loomworks");
          const weaver = node(at, "role", "Weaver");
          const dyer = node(at, "role", "Dyer");
          tie(at, weaver, emp, "role_at");
          tie(at, dyer, emp, "role_at");
          const kit = node(at, "skill", "Dye kit");
          const warp = node(at, "skill", "Warping");
          tie(at, emp, kit, "uses_skill");
          tie(at, weaver, warp, "uses_skill");
          const shared = node(at, "project", "Shuttle");
          tie(at, shared, emp, "part_of");
          const own = node(at, "project", "Loom frame");
          tie(at, own, weaver, "part_of");
          const client = node(at, "client", "Tansy & Rook");
          tie(at, emp, client, "client_of");
          return { weaver, dyer, kit, warp, shared, own, client };
        },
        (db, ids) => {
          const rows = listFacts(db, { group: "jobs" }).items;
          for (const role of [ids.weaver, ids.dyer]) {
            const row = rows.find((r) => r.link === `sosia:fact/${role}`)!;
            const page = opened(db, role)!;
            const lines = page.groups.flatMap((g) => g.lines);
            const all = [...lines, ...lines.flatMap((l) => l.under?.flatMap((u) => u.lines) ?? [])];
            expect(new Set(idsOf(all.filter((l) => [ids.kit, ids.warp].includes(Number(l.link.split("/")[1]))))).size).toBe(row.technologies);
            expect(idsOf(page.groups.filter((g) => g.kind === "projects").flatMap((g) => g.lines)).length).toBe(row.projects);
            const elsewhere = page.groups.filter((g) => g.at === "Loomworks");
            expect(elsewhere.map((g) => [g.kind, idsOf(g.lines)])).toEqual([
              ["projects", [ids.shared]],
              ["technologies", [ids.kit]],
              ["clients", [ids.client]],
            ]);
          }
          const weaving = opened(db, ids.weaver)!.groups.filter((g) => g.at === undefined);
          expect(weaving.find((g) => g.kind === "projects")!.lines.map((l) => l.name)).toEqual(["Loom frame"]);
          expect(weaving.find((g) => g.kind === "technologies")!.lines.map((l) => l.name)).toEqual(["Warping"]);
        },
      );
    });

    it("counts by id: two of one name are two", () => {
      made(
        "two-of-a-name",
        (at) => {
          const first = node(at, "employer", "Harbor", { identityKey: "harbor-one" });
          const second = node(at, "employer", "Harbor", { identityKey: "harbor-two" });
          const skill = node(at, "skill", "Queues");
          const concept = node(at, "concept", "Queues");
          const rust = node(at, "skill", "Rust");
          const proj = node(at, "project", "Berths");
          for (const emp of [first, second]) {
            tie(at, emp, skill, "uses_skill");
            tie(at, proj, emp, "part_of");
          }
          tie(at, first, concept, "uses_skill");
          tie(at, first, rust, "uses_skill");
          return { first, skill, proj };
        },
        (db, ids) => {
          const first = listFacts(db, { group: "jobs" }).items.find((r) => r.link === `sosia:fact/${ids.first}`)!;
          expect(first.technologies).toBe(3);
          expect(first.technologyList).toEqual({ names: ["Queues", "Queues", "Rust"], more: 0, kinds: ["skill", "concept", null] });
          const techs = listFacts(db, { kind: "skill" }).items;
          expect(techs.find((r) => r.link === `sosia:fact/${ids.skill}`)!.where).toEqual({ names: ["Harbor", "Harbor"], more: 0 });
          const project = listFacts(db, { kind: "project" }).items.find((r) => r.link === `sosia:fact/${ids.proj}`)!;
          expect(project.forWhom).toEqual(["Harbor", "Harbor"]);
        },
      );
    });

    it("gives pages by name in one order, each page adding only at the end", () => {
      made(
        "by-name",
        (at) => {
          for (const name of ["Rust", "Zig", "ada", "Élan", "Bash", "Bash", "Git"]) node(at, "skill", name, { identityKey: `${name}-${Math.random()}` });
        },
        (db) => {
          const seen: string[] = [];
          let after: string | undefined;
          do {
            const page = listFacts(db, { kind: "skill", order: "name", limit: 3, ...(after ? { after } : {}) });
            seen.push(...page.items.map((r) => r.name));
            after = page.next ?? undefined;
          } while (after);
          expect(seen).toEqual(["ada", "Bash", "Bash", "Élan", "Git", "Rust", "Zig"]);
        },
      );
    });

    it("joins years of use only where two spans touch or overlap", () => {
      made(
        "spans",
        (at) => {
          const spans = (skill: string, ...all: Array<[string, string | null]>) => {
            const id = node(at, "skill", skill);
            all.forEach(([from, to], i) => {
              const p = node(at, "project", `${skill} ${i}`, { validFrom: from, validTo: to });
              tie(at, p, id, "uses_skill");
            });
          };
          spans("Gap", ["2015-01", "2016-01"], ["2017-12", "2018-06"]);
          spans("Touch", ["2015-01", "2015-06"], ["2015-07", "2016-02"], ["2016-01", "2016-03"]);
          spans("Years", ["2013", "2014"], ["2015", "2016"]);
          spans("Open", ["2013", "2016"], ["2015", null]);
        },
        (db) => {
          const of = (name: string) => listFacts(db, { kind: "skill" }).items.find((r) => r.name === name)!.useSpans;
          expect(of("Gap")).toEqual([{ from: "2015-01", to: "2016-01" }, { from: "2017-12", to: "2018-06" }]);
          expect(of("Touch")).toEqual([{ from: "2015-01", to: "2016-03" }]);
          expect(of("Years")).toEqual([{ from: "2013", to: "2016" }]);
          expect(of("Open")).toEqual([{ from: "2013", to: "2016" }, { from: "2015", to: null }]);
        },
      );
    });

    it("says a job goes on, on its page as in the list", () => {
      made(
        "going",
        (at) => {
          const emp = node(at, "employer", "Loomworks", { validFrom: "2019-01", attributes: { end: "Present" } });
          const role = node(at, "role", "Weaver", { validFrom: "2019-01", attributes: { end: "Present" } });
          tie(at, role, emp, "role_at");
          return { role };
        },
        (db, ids) => {
          expect(listFacts(db, { group: "jobs" }).items[0]!.to).toBe("going");
          const page = opened(db, ids.role)!;
          expect(page.fact.to).toBe("going");
          expect(page.groups[0]!.lines[0]!.to).toBe("going");
        },
      );
    });
  });

  it("AC 9: 5,000 facts and 30,000 waiting suggestions read a filtered page of 50 under 0.5 s CPU", () => {
    const { home, db } = makeCareerTwin("ac9-perf");
    try {
      db.exec("BEGIN");
      const insNode = db.prepare(
        "INSERT INTO career_nodes (kind, name, key, summary, valid_from, valid_to, confirmation_state, attributes, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, ?, ?, '{}', '2026-07-01T10:00:00.000Z', '2026-07-01T10:00:00.000Z')",
      );
      const insEdge = db.prepare(
        "INSERT INTO career_edges (from_id, to_id, relation, confirmation_state, created_at, updated_at) VALUES (?, ?, 'uses_skill', 'owner_confirmed', '2026-07-01T10:00:00.000Z', '2026-07-01T10:00:00.000Z')",
      );
      const insEv = db.prepare(
        "INSERT INTO career_evidence (target, source_kind, source, passage, owner_confirmed, created_at) VALUES (?, 'document', ?, ?, 0, '2026-07-01T10:00:00.000Z')",
      );
      const insSug = db.prepare(
        "INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, state, made_at) VALUES (?, ?, ?, '[]', ?, 'waiting', '2026-07-01T10:00:00.000Z')",
      );
      const roleIds: number[] = [];
      const skillIds: number[] = [];
      for (let i = 1; i <= 5000; i += 1) {
        const kind = i <= 1500 ? "role" : i <= 3000 ? "project" : "skill";
        const conf = i % 3 === 0 ? "owner_confirmed" : "proposed";
        const res = insNode.run(kind, `Item ${i}`, `${kind}:item ${i}`, "2018", "2022", conf);
        const id = Number(res.lastInsertRowid);
        if (kind === "role") roleIds.push(id);
        else if (kind === "skill") skillIds.push(id);
        insEv.run(`node:${id}`, `notes-${i % 25}.txt`, `Line about item ${i}`);
        if (i % 2 === 0) insEv.run(`node:${id}`, `memo-${i % 19}.txt`, `Second mention of item ${i}`);
      }
      for (let i = 0; i < roleIds.length; i += 1) {
        const rid = roleIds[i]!;
        for (let k = 0; k < 5; k += 1) {
          insEdge.run(rid, skillIds[(i * 3 + k) % 40]!);
        }
      }
      for (let s = 1; s <= 30000; s += 1) {
        insSug.run(`notes-${s % 25}.txt`, `{"do":"fact","kind":"skill","name":"Wait ${s}"}`, `Waiting passage ${s}`, `fp-${s}`);
      }
      db.exec("COMMIT");

      const measureCpuSec = (fn: () => unknown): number => {
        const before = process.threadCpuUsage();
        fn();
        const diff = process.threadCpuUsage(before);
        return (diff.user + diff.system) / 1e6;
      };

      const tNotYet = measureCpuSec(() => {
        const p = listFacts(db, { group: "jobs", only: "not-yet", limit: 50 });
        expect(p.items).toHaveLength(50);
        expect(p.items[0]!.technologyList).toEqual({ names: expect.any(Array), more: 2 });
        expect(p.items[0]!.technologyList!.names).toHaveLength(3);
        expect(p.next).not.toBeNull();
      });
      const tOneSource = measureCpuSec(() => {
        const p = listFacts(db, { group: "jobs", only: "one-source", limit: 50 });
        expect(p.items).toHaveLength(50);
        expect(p.items.every((r) => r.sources === 1)).toBe(true);
      });
      const tTakenIn = measureCpuSec(() => {
        const p = listFacts(db, { group: "jobs", only: "taken-in", limit: 50 });
        expect(p.items).toEqual([]);
      });
      const tByName = measureCpuSec(() => {
        const p = listFacts(db, { kind: ["skill", "concept", "methodology"], order: "name", only: "not-yet", limit: 50 });
        expect(p.items).toHaveLength(50);
        const q = listFacts(db, { kind: ["skill", "concept", "methodology"], order: "name", only: "not-yet", after: p.next!, limit: 50 });
        expect(q.items).toHaveLength(50);
      });
      expect(tByName).toBeLessThan(1); // two pages
      expect(tNotYet).toBeLessThan(0.5);
      expect(tOneSource).toBeLessThan(0.5);
      expect(tTakenIn).toBeLessThan(0.5);
    } finally {
      db.close();
    }
    void home;
  });

  it("GET /api/facts validates group and only query parameters", async () => {
    const home = path.join(dir, "http-facts");
    makeDemo({ home, mode: "own" });
    const session = new Session();
    const started = await startServer({ home, session });
    try {
      const origin = `http://127.0.0.1:${started.port}`;
      const tokenRes = await fetch(`${origin}/api/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin },
        body: JSON.stringify({ code: session.pageCode }),
      });
      expect(tokenRes.status).toBe(200);
      const { key } = (await tokenRes.json()) as { key: string };
      const headers = { Authorization: `Bearer ${key}`, Origin: origin };

      const okJobs = await fetch(`${origin}/api/facts?group=jobs&only=not-yet,one-source&limit=50`, { headers });
      expect(okJobs.status).toBe(200);
      const body = (await okJobs.json()) as { items: owner.FactRow[]; next: string | null };
      expect(Array.isArray(body.items)).toBe(true);

      const badGroup = await fetch(`${origin}/api/facts?group=bogus`, { headers });
      expect(badGroup.status).toBe(400);

      const badOnly = await fetch(`${origin}/api/facts?only=bogus`, { headers });
      expect(badOnly.status).toBe(400);
    } finally {
      await started.close();
    }
  });

  it("names no held fact in All facts (rt-82, review of 4aab964c)", () => {
    const { home, db } = makeCareerTwin("held-all");
    const doc = addDocument(home, { name: "private.txt", text: "Sealed skill record." });
    const id = upsertCareerNode({ kind: "skill", name: "Sealed craft" }, { db }).id;
    addCareerEvidence({ nodeId: id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Sealed skill record." }, { db });
    db.close();
    holdPaper(home, doc.id);
    const r = openTwin(home);
    try {
      expect(listFacts(r, {}).items.map((row) => row.name)).not.toContain("Sealed craft");
    } finally {
      r.close();
    }
  });
});

describe("certificates in Record (rt-104)", () => {
  const OWNER = "Juno Perrin";
  const NOW = "2026-07-01T10:00:00.000Z";
  let home: string;
  beforeEach(() => {
    home = path.join(dir, "certs");
    createTwin(twinDbPath(home), "own").close();
    write(home, (db) => setMeta(db, "owner_names", JSON.stringify([OWNER])));
  });

  function cert(name: string, opts: { issuer?: string; evidence?: Array<{ source: string; sourceKind?: "document" | "owner"; passage?: string }> } = {}): number {
    return write(home, (db) => {
      const node = upsertCareerNode(
        { kind: "certification", name, identityKey: certificateKey({ name, ...(opts.issuer ? { issuer: opts.issuer } : {}) }), attributes: opts.issuer ? { issuer: opts.issuer } : {}, confirmationState: "owner_confirmed" },
        { db, now: NOW },
      );
      for (const ev of opts.evidence ?? []) addCareerEvidence({ nodeId: node.id }, { sourceKind: ev.sourceKind ?? "document", source: ev.source, passage: ev.passage ?? name }, { db, now: NOW });
      return node.id;
    });
  }
  const rows = () => {
    const db = openTwin(home);
    try {
      return listFacts(db, { kind: "certification", limit: 100 }).items;
    } finally {
      db.close();
    }
  };
  const rowOf = (name: string) => rows().find((row) => row.name === name)!;

  it("reads the version from the name, and says none when the name has none", () => {
    cert("Orderbase Administrator 4", { issuer: "Orderbase" });
    cert("Orderbase Basics", { issuer: "Orderbase" });
    cert("Ledgerline Level 2", { issuer: "Ledgerline" });
    expect(rowOf("Orderbase Administrator 4")).toMatchObject({ version: "4", issuer: "Orderbase" });
    expect(rowOf("Orderbase Basics")).toMatchObject({ version: null, issuer: "Orderbase" });
    // "Level 2" is part of the name, not a version.
    expect(rowOf("Ledgerline Level 2").version).toBeNull();
  });

  it("has no paper when only a resume names the certificate", () => {
    const resume = addText(home, { name: "juno-resume.pdf", text: `${OWNER}\nLedgerline Reconciler, Ledgerline\nThistledown Safety` });
    cert("Ledgerline Reconciler", { issuer: "Ledgerline", evidence: [{ source: `sosia:document/${resume.id}#line=2`, passage: "Ledgerline Reconciler, Ledgerline" }] });
    expect(rowOf("Ledgerline Reconciler")).toMatchObject({ paper: null, paperHeld: false, ownWord: false, sources: 1 });
  });

  it("gives the uploaded certificate as the paper, at its line", () => {
    const paper = addText(home, { name: "ledgerline-reconciler.pdf", text: `Ledgerline\nCertificate of Completion\nAwarded to ${OWNER}\nLedgerline Reconciler` });
    cert("Ledgerline Reconciler", { issuer: "Ledgerline", evidence: [{ source: `sosia:document/${paper.id}#line=4`, passage: "Ledgerline Reconciler" }] });
    expect(rowOf("Ledgerline Reconciler")).toMatchObject({
      paper: { link: `sosia:document/${paper.id}#line=4`, name: "ledgerline-reconciler.pdf, line 4", passage: "Ledgerline Reconciler" },
      paperHeld: false,
      ownWord: false,
    });
  });

  it("says a held paper is held, and neither its name nor its words", () => {
    const paper = addText(home, { name: "ledgerline-private.pdf", text: `Ledgerline\nAwarded to ${OWNER}\nLedgerline Reconciler\nSeal 7731` });
    cert("Ledgerline Reconciler", { issuer: "Ledgerline", evidence: [{ source: `sosia:document/${paper.id}`, passage: "Seal 7731" }] });
    holdPaper(home, paper.id);
    const row = rowOf("Ledgerline Reconciler");
    expect(row).toMatchObject({ paper: null, paperHeld: true, ownWord: false });
    expect(JSON.stringify(row)).not.toContain("ledgerline-private");
    expect(JSON.stringify(row)).not.toContain("Seal 7731");
    expect(JSON.stringify(row)).not.toContain(`sosia:document/${paper.id}`);
  });

  it("says a certificate the owner typed rests on their own word", () => {
    cert("Thistledown Safety", { issuer: "Thistledown", evidence: [{ source: "sosia:owner/2b7e1c", sourceKind: "owner", passage: "Thistledown Safety" }] });
    expect(rowOf("Thistledown Safety")).toMatchObject({ paper: null, paperHeld: false, ownWord: true });
  });

  it("asks which version when sources say 4 and 5, and carries the chosen one in the name after the answer", () => {
    const older = addText(home, { name: "older.txt", text: "Orderbase Administrator 4 from Orderbase" });
    const newer = addText(home, { name: "newer.txt", text: "Orderbase Administrator 5 from Orderbase" });
    suggestFromLines(home, { document: older.id, from: 1, change: { do: "fact", kind: "certification", name: "Orderbase Administrator 4", issuer: "Orderbase" } }, { now: NOW });
    const waitingNow = () => {
      const db = openTwin(home);
      try {
        return listSuggestions(db, "waiting");
      } finally {
        db.close();
      }
    };
    accept(home, [waitingNow()[0]!.id], { now: NOW });
    suggestFromLines(home, { document: newer.id, from: 1, change: { do: "fact", kind: "certification", name: "Orderbase Administrator 5", issuer: "Orderbase" } }, { now: NOW });

    expect(rowOf("Orderbase Administrator 4")).toMatchObject({ version: "4", versions: ["4", "5"] });

    // The row leads to the opened page; its question is the one answered there.
    const db = openTwin(home);
    const id = Number(rowOf("Orderbase Administrator 4").link.split("/").pop());
    const question = opened(db, id)!.fact.conflict!;
    db.close();
    expect(question.kind).toBe("version");
    const five = question.choices.find((c) => c.label === "Orderbase Administrator 5")!;
    answerQuestion(home, { print: question.print, question: question.question, choice: five.choice }, { now: NOW });

    const after = rowOf("Orderbase Administrator 5");
    expect(after.version).toBe("5");
    expect(after.versions).toBeUndefined();
  });
});
