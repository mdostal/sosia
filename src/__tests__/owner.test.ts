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
import { answerQuestion } from "../card-questions.ts";
import { answerCard, careerCards } from "../career-cards.ts";
import { certificateDetails } from "../linked-certificates.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { buildServer } from "../mcp.ts";
import { opened, type OpenedLine } from "../opened.ts";
import * as owner from "../owner.ts";
import { latestRole, listEvidence, listFacts, listRecordings, listWaiting, readRecording, type Page } from "../owner.ts";
import { checkPapers, holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, addOwnFact, decide, sayNoToFact, sayYesToFact, suggest, takeBack } from "../record.ts";
import { prove, status } from "../twin.ts";
import { sayYes } from "../yes.ts";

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
      // One row per employer: its roles are counted there and stand on its page (the visual check, finding 4).
      expect(jobs.some((row) => row.kind === "role")).toBe(false);
      expect(jobs.filter((row) => row.name === "Larkspur Maps")).toHaveLength(1);
      const larkspur = jobs.find((row) => row.name === "Larkspur Maps")!;
      expect(larkspur).toMatchObject({ kind: "employer", projects: 3, technologies: 9, state: "yes", takenIn: false, from: "2018", to: "2024", sources: 2, roles: { count: 2, latest: "Staff engineer", state: "yes" } });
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
        const larkspurJob = jobs.find((r) => r.name === "Larkspur Maps")!;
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
          const jobA = jobs.find((row) => row.name === "Bramblewick Cycles")!;
          expect(jobA.technologies).toBe(4);
          expect(jobA.technologyList).toEqual({ names: ["AlphaKit", "Rust", "BetaKit"], more: 1 });
          expect(jobA.technologyList!.names).not.toContain("HeldTech");
          expect(jobA.technologyList!.names).not.toContain("DeniedTech");

          const jobB = jobs.find((row) => row.name === "Freelance")!;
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
          const rows = listFacts(db, { kind: "role" }).items;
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

    it("has one row in Jobs for an employer, with its roles, and the row and the page agree (finding 4)", () => {
      made(
        "one-employer-row",
        (at) => {
          const emp = node(at, "employer", "Loomworks");
          const other = node(at, "employer", "Dyeworks");
          const weaver = node(at, "role", "Weaver", { validFrom: "2012-03", validTo: "2014-05" });
          const lead = node(at, "role", "Lead weaver", { validFrom: "2014-06", validTo: "2018-02", confirmationState: "proposed" });
          const both = node(at, "role", "Adviser");
          for (const role of [weaver, lead, both]) tie(at, role, emp, "role_at");
          tie(at, both, other, "role_at");
          const alone = node(at, "role", "Potter");
          const frame = node(at, "project", "Loom frame");
          tie(at, frame, lead, "part_of"); // Tied to the role and not to the employer.
          const elsewhere = node(at, "project", "Vat plan");
          tie(at, elsewhere, both, "part_of"); // Nobody knows at which of the two.
          const warp = node(at, "skill", "Warping");
          tie(at, frame, warp, "uses_skill");
          return { emp, other, alone, frame };
        },
        (db, ids) => {
          const rows = listFacts(db, { group: "jobs" }).items;
          expect(rows.map((r) => r.link)).toEqual([ids.emp, ids.other, ids.alone].map((id) => `sosia:fact/${id}`));
          expect(rows[0]).toMatchObject({ from: "2012-03", to: "2018-02", projects: 1, technologies: 1, roles: { count: 3, latest: "Lead weaver", state: "waits" } });
          const page = opened(db, ids.emp)!;
          expect(page.fact).toMatchObject({ from: "2012-03", to: "2018-02" });
          expect(page.groups.find((g) => g.kind === "roles")!.lines).toHaveLength(3);
          expect(idsOf(page.groups.find((g) => g.kind === "projects")!.lines)).toEqual([ids.frame]);
          expect(page.groups.find((g) => g.kind === "projects")!.lines[0]!.under!.map((g) => g.kind)).toEqual(["technologies"]);
          // A role that waits keeps its employer's row under "Only not yet", with the mark that says so.
          expect(listFacts(db, { group: "jobs", only: "not-yet" }).items.map((r) => r.link)).toEqual([`sosia:fact/${ids.emp}`]);
        },
      );
    });

    it.each<[string, string, Array<[string, string | null, string | null]>]>([
      ["a later start with no end on file, after one that ended", "B", [["A", "2010", "2012"], ["B", "2013", null]]],
      ["an end nobody knows is not until today", "B", [["A", "2013", null], ["B", "2015", "2018"]]],
      ["nor is it an end: in the same year the later start", "B", [["A", "2010", "2013"], ["B", "2013", null]]],
      ["what goes on comes first", "A", [["A", "2010", "going"], ["B", "2019", "2024"]]],
      ["two that go on: the later start", "B", [["A", "2010", "going"], ["B", "2012", "going"]]],
      ["a month against a year: the later start", "B", [["A", "2012", "2018-11"], ["B", "2014", "2018"]]],
      ["months of one year", "B", [["A", "2018-02", "2018-05"], ["B", "2018-06", "2018-09"]]],
      ["the same start: the later end", "B", [["A", "2016", "2018-02"], ["B", "2016", "2018-09"]]],
      ["only an end is known", "B", [["A", "2010", "2014"], ["B", null, "2016"]]],
      ["one without any date", "B", [["A", null, null], ["B", "2001", null]]],
      ["none has a date: the first on file", "A", [["A", null, null], ["B", null, null]]],
      ["the same dates: the first on file", "A", [["A", "2016", "2018"], ["B", "2016", "2018"]]],
    ])("the latest role: %s", (_says, latest, roles) => {
      const all = roles.map(([name, from, to], i) => ({ id: i + 1, name, from, to }));
      expect(latestRole(all).name).toBe(latest);
      expect(latestRole([...all].reverse()).name).toBe(latest);
    });

    it("Jobs names the later role where nobody gave its end", () => {
      made(
        "latest-role",
        (at) => {
          const emp = node(at, "employer", "Loomworks");
          for (const role of [node(at, "role", "Weaver", { validFrom: "2010", validTo: "2012" }), node(at, "role", "Lead weaver", { validFrom: "2013" })]) tie(at, role, emp, "role_at");
          return { emp };
        },
        (db) => expect(listFacts(db, { group: "jobs" }).items[0]!.roles).toMatchObject({ count: 2, latest: "Lead weaver" }),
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

describe("Record: Certificates (rt-104)", () => {
  const at = "2026-07-01T10:00:00.000Z";
  type Said = { paper: { link: string }; line?: number; passage: string };
  function certTwin(name: string) {
    const home = path.join(dir, name);
    createTwin(twinDbPath(home), "own").close();
    const db = new DatabaseSync(twinDbPath(home));
    setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
    const paper = (file: string, text: string) => addDocument(home, { name: file, text });
    const cert = (named: string, more: { issuer?: string; number?: string; from?: string; to?: string; yes?: boolean; said?: Said[] } = {}): number => {
      const node = upsertCareerNode(
        {
          kind: "certification",
          name: named,
          validFrom: more.from ?? null,
          validTo: more.to ?? null,
          attributes: { issuer: more.issuer ?? null, credentialId: more.number ?? null },
          ...(more.yes ? { confirmationState: "owner_confirmed" as const } : {}),
        },
        { db, now: at },
      );
      for (const one of more.said ?? []) addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${one.paper.link}${one.line ? `#line=${one.line}` : ""}`, passage: one.passage }, { db, now: at });
      if (more.yes) sayYes(db, node.id, { now: at });
      return node.id;
    };
    const row = (id: number) => listFacts(db, { kind: "certification", order: "name" }).items.find((r) => r.link === `sosia:fact/${id}`);
    return { home, db, paper, cert, row };
  }
  const RESUME = "Marlo Quill\nResume\nCertificates: Orderbase Administrator 4, Ledgerline\nFirst aid";
  const PAPER = "Ledgerline\nCertificate of Completion\nAwarded to Marlo Quill\nOrderbase Administrator 4\nIssued Mar 2019";

  it("AC 1: the version is the one in the name by the rule of certificates.ts, and none when none is written", () => {
    const t = certTwin("cert-version");
    const resume = t.paper("marlo-resume.txt", RESUME);
    const said = [{ paper: resume, line: 3, passage: "Orderbase Administrator 4, Ledgerline" }];
    const four = t.cert("Orderbase Administrator 4", { said });
    const basics = t.cert("Orderbase Basics", { said });
    const level = t.cert("Brazing level 2", { said });
    expect(t.row(four)).toMatchObject({ version: "4", certificateSeen: { version: "there" } });
    expect(t.row(basics)).toMatchObject({ version: null, certificateSeen: { version: "none" } });
    expect(t.row(level)).toMatchObject({ version: null, certificateSeen: { version: "none" } });
    t.db.close();
  });

  it("gives the giver and the paper at its line, and null for a certificate a resume alone names", () => {
    const t = certTwin("cert-paper");
    const resume = t.paper("marlo-resume.txt", RESUME);
    const own = t.paper("orderbase-4.txt", PAPER);
    const withPaper = t.cert("Orderbase Administrator 4", {
      issuer: "Ledgerline",
      said: [{ paper: resume, line: 3, passage: "Orderbase Administrator 4, Ledgerline" }, { paper: own, line: 4, passage: "Orderbase Administrator 4" }],
    });
    const resumeOnly = t.cert("First aid", { said: [{ paper: resume, line: 4, passage: "First aid" }] });
    expect(t.row(withPaper)).toMatchObject({
      issuer: "Ledgerline",
      paper: { link: `${own.link}#line=4`, name: "orderbase-4.txt, line 4", passage: "Orderbase Administrator 4" },
      certificateSeen: { issuer: "there", paper: "there" },
      sources: 2,
    });
    expect(t.row(resumeOnly)).toMatchObject({ issuer: null, paper: null, certificateSeen: { issuer: "none", paper: "none", number: "none" }, sources: 1 });
    expect(opened(t.db, withPaper)!.head.certificate).toMatchObject({ issuer: "Ledgerline", paper: { link: `${own.link}#line=4` }, seen: { paper: "there" } });
    expect(opened(t.db, resumeOnly)!.head.certificate).toMatchObject({ issuer: null, paper: null, seen: { paper: "none" } });
    t.db.close();
  });

  it("a certificate the owner typed has no source and no paper, and is not said to be held", () => {
    const t = certTwin("cert-own");
    t.db.close();
    const typed = addOwnFact(t.home, { do: "fact", kind: "certification", name: "Ferry radio", issuer: "Gullwing Ferries" }, { now: at });
    const db = new DatabaseSync(twinDbPath(t.home));
    const row = listFacts(db, { one: typed.id }).items[0]!;
    expect(row).toMatchObject({ issuer: "Gullwing Ferries", paper: null, sources: 0, confirmed: true, certificateSeen: { paper: "none" } });
    expect(row.presence!.sources).toBe("none");
    expect(opened(db, typed.id)!).toMatchObject({ numbered: [], head: { sources: 0, certificate: { seen: { paper: "none" } } } });
    db.close();
  });

  it("a certificate that only held papers name is in no row, no count and on no page", async () => {
    const t = certTwin("cert-only-held");
    const own = t.paper("secret-ledgerline.txt", PAPER);
    const only = t.cert("Orderbase Administrator 4", { issuer: "Ledgerline", from: "2019-03", said: [{ paper: own, line: 4, passage: "Orderbase Administrator 4" }] });
    await checkPapers(t.home, { now: at });
    holdPaper(t.home, own.id);
    const page = listFacts(t.db, { kind: "certification", order: "name" });
    expect(page.items).toEqual([]);
    expect(t.row(only)).toBeUndefined();
    expect(opened(t.db, only)).toBeNull();
    t.db.close();
  });

  it("a held paper beside a shown source: nothing only it says is given, and not how many are held", async () => {
    const t = certTwin("cert-held-beside");
    const list = t.paper("course-list.txt", "Courses of Marlo Quill\nOn the list: Orderbase Administrator");
    const own = t.paper("secret-name.txt", "Zephyr Guild certifies that Marlo Quill passed Orderbase Administrator in Mar 2019, number ZG-7781, good to Apr 2022.");
    const second = t.paper("secret-copy.txt", "Seen again: Zephyr Guild certifies that Marlo Quill passed Orderbase Administrator, number ZG-7781.");
    const id = t.cert("Orderbase Administrator", {
      issuer: "Zephyr Guild", number: "ZG-7781", from: "2019-03", to: "2022-04",
      said: [{ paper: list, line: 2, passage: "On the list: Orderbase Administrator" }, { paper: own, line: 1, passage: "Zephyr Guild certifies that Marlo Quill passed Orderbase Administrator in Mar 2019" }, { paper: second, line: 1, passage: "Marlo Quill passed Orderbase Administrator" }],
    });
    await checkPapers(t.home, { now: at });
    holdPaper(t.home, own.id);
    holdPaper(t.home, second.id);
    const row = t.row(id)!;
    expect(row).toMatchObject({
      version: null, issuer: null, paper: null, from: null, to: null, validFrom: null, validTo: null,
      certificate: { issuer: null, credentialId: null },
      certificateSeen: { version: "not_shown", issuer: "not_shown", number: "not_shown", paper: "not_shown" },
      sources: 1, held: 1,
    });
    expect(row.presence).toMatchObject({ start: "not_shown", end: "not_shown" });
    const page = opened(t.db, id)!;
    expect(page.fact).toMatchObject({ from: null, to: null });
    expect(page.head).toMatchObject({ heldSources: 1, certificate: { paper: null, seen: { paper: "not_shown" } } });
    for (const answer of [row, page]) expect(JSON.stringify(answer)).not.toMatch(/secret|Zephyr|ZG-7781|2019|2022|confidential|document\/[23]/i);

    // Let go again, everything is back.
    releasePaper(t.home, own.id);
    expect(t.row(id)).toMatchObject({ issuer: "Zephyr Guild", validFrom: "2019-03", certificateSeen: { paper: "there" } });
    t.db.close();
  });

  it("what a shown source says too stays, to the day it says it: the year without the month", async () => {
    const t = certTwin("cert-held-partly");
    const list = t.paper("course-list.txt", "Certificates: First aid\nCourses of Marlo Quill\nOrderbase Administrator, Zephyr Guild, 2019");
    const own = t.paper("secret-name.txt", "Zephyr Guild certifies that Marlo Quill passed Orderbase Administrator in Mar 2019.");
    const said = [{ paper: list, line: 3, passage: "Orderbase Administrator, Zephyr Guild, 2019" }, { paper: own, line: 1, passage: "Marlo Quill passed Orderbase Administrator in Mar 2019" }];
    const id = t.cert("Orderbase Administrator", { issuer: "Zephyr Guild", from: "2019-03", said });
    await checkPapers(t.home, { now: at });
    holdPaper(t.home, own.id);
    expect(t.row(id)).toMatchObject({ issuer: "Zephyr Guild", validFrom: "2019", from: "2019", paper: null, certificateSeen: { issuer: "there", paper: "not_shown" } });
    t.db.close();
  });

  it("the owner's own yes keeps its details as their word; the held paper is still not named", async () => {
    const t = certTwin("cert-held-yes");
    const own = t.paper("secret-name.txt", PAPER);
    const id = t.cert("Orderbase Administrator 4", { issuer: "Ledgerline", from: "2019-03", yes: true, said: [{ paper: own, line: 4, passage: "Orderbase Administrator 4" }] });
    await checkPapers(t.home, { now: at });
    holdPaper(t.home, own.id);
    const row = t.row(id)!;
    expect(row).toMatchObject({ version: "4", issuer: "Ledgerline", validFrom: "2019-03", paper: null, certificateSeen: { paper: "not_shown" } });
    expect(JSON.stringify([row, opened(t.db, id)])).not.toMatch(/secret-name|document\/1/);
    t.db.close();
  });

  const NOTHING = { issuer: null, from: null, to: null, validFrom: null, validTo: null, certificate: { issuer: null, credentialId: null } };
  const HIDDEN = { issuer: "not_shown", number: "not_shown", paper: "not_shown" };
  const GIVEN = { issuer: "Ember Hall", from: "2018-02", to: "2021-02", certificate: { issuer: "Ember Hall", credentialId: "EH-4471" } };
  const WHEEL = "Ember Hall certifies that Marlo Quill passed Wheel throwing in Feb 2018, number EH-4471, good to Feb 2021.";
  const wheel = { do: "fact", kind: "certification", name: "Wheel throwing" } as const;
  const wheelFull = { ...wheel, issuer: "Ember Hall", credentialId: "EH-4471", from: "2018-02", to: "2021-02" };
  /** A certificate on a shown list and on its own paper, which is held. */
  async function heldWheel(name: string) {
    const t = certTwin(name);
    const list = t.paper("list.txt", "Courses of Marlo Quill\nOn the list: Wheel throwing"), own = t.paper("secret-wheel.txt", WHEEL);
    const id = t.cert("Wheel throwing", { issuer: "Ember Hall", number: "EH-4471", from: "2018-02", to: "2021-02", said: [{ paper: list, line: 2, passage: "On the list: Wheel throwing" }, { paper: own, line: 1, passage: WHEEL }] });
    await checkPapers(t.home, { now: at });
    holdPaper(t.home, own.id);
    return { ...t, id, list, own };
  }
  const silent = (t: { db: DatabaseSync; row: (id: number) => unknown }, id: number) => {
    expect(t.row(id)).toMatchObject({ ...NOTHING, certificateSeen: HIDDEN });
    expect(JSON.stringify([t.row(id), opened(t.db, id)])).not.toMatch(/Ember|EH-4471|2018|2021/);
  };

  it.each([
    ["the giver and the months of a job", "Marlo Quill\nPotter at Gullwing, Mar 2019 to Apr 2022\nEvenings at Zephyr Guild\nCertificates: Kiln firing", "Certificates: Kiln firing"],
    ["only the years of jobs", "Marlo Quill\nPotter, 2015 to 2019\nGlazer, 2020 to 2022\nCertificates: Kiln firing", "Certificates: Kiln firing"],
  ])("a shown resume that says %s brings nothing of a held certificate back", async (_what, text, passage) => {
    const t = certTwin("cert-resume");
    const resume = t.paper("marlo-resume.txt", text);
    const own = t.paper("secret-kiln.txt", "Zephyr Guild certifies that Marlo Quill passed Kiln firing in Mar 2019, number ZG-7781, good to Apr 2022.");
    const id = t.cert("Kiln firing", { issuer: "Zephyr Guild", number: "ZG-7781", from: "2019-03", to: "2022-04", said: [{ paper: resume, passage }, { paper: own, line: 1, passage: "Marlo Quill passed Kiln firing in Mar 2019" }] });
    await checkPapers(t.home, { now: at });
    holdPaper(t.home, own.id);
    expect(t.row(id)).toMatchObject({ ...NOTHING, certificateSeen: HIDDEN });
    expect(t.row(id)!.presence).toMatchObject({ start: "not_shown", end: "not_shown" });
    expect(opened(t.db, id)!.fact).toMatchObject({ from: null, to: null });
    t.db.close();
  });

  // What is beside it in the passage that is attached to it may be of something else, but it is open: nothing comes out by showing it.
  it.each([
    ["Potter at Zephyr Guild, Mar 2019 to Apr 2022\nCertificates: Kiln firing", { issuer: "Zephyr Guild", from: "2019-03", to: "2022-04", certificate: { issuer: "Zephyr Guild", credentialId: null } }],
    ["Certificates: Kiln firing, Glazing (Zephyr Guild, 2019)", { issuer: "Zephyr Guild", from: "2019", to: null }],
    ["Kiln firing, issued by Zephyr Guild Mar 2019, expires 2022", { issuer: "Zephyr Guild", from: "2019-03", to: "2022" }],
    ["Certificate: Kiln firing\nZephyr Guild, number ZG-7781\n2019 to 2022", { issuer: "Zephyr Guild", from: "2019", to: "2022", certificate: { issuer: "Zephyr Guild", credentialId: "ZG-7781" } }],
    ["Kiln firing (2022)", { issuer: null, from: null, to: "2022" }],
    ["Kiln firing, number 2019", NOTHING],
    ["Kiln firing advanced, Zephyr Guild, 2019", { issuer: "Zephyr Guild", from: "2019", to: null }],
    ["Kiln firing, room 2022, KF-2019-3", NOTHING],
  ])("an open passage of this certificate says what it contains: %s", async (passage, says) => {
    const t = certTwin("cert-entry");
    const list = t.paper("list.txt", `Courses of Marlo Quill\n${passage}`), own = t.paper("secret-kiln.txt", "Zephyr Guild certifies that Marlo Quill passed Kiln firing.");
    const id = t.cert("Kiln firing", { issuer: "Zephyr Guild", number: "ZG-7781", from: "2019-03", to: "2022-04", said: [{ paper: list, line: 2, passage }, { paper: own, line: 1, passage: "Marlo Quill passed Kiln firing" }] });
    await checkPapers(t.home, { now: at });
    holdPaper(t.home, own.id);
    expect(t.row(id)).toMatchObject(says);
    t.db.close();
  });

  it("what a shown source was read to say of it stays, also where its passage does not", async () => {
    const t = certTwin("cert-claim");
    const list = t.paper("list.txt", "Courses of Marlo Quill\nOn the list: Wheel throwing"), own = t.paper("secret-wheel.txt", WHEEL);
    suggest(t.home, { change: { ...wheel, issuer: "Ember Hall", from: "2018" }, passage: "On the list: Wheel throwing", source: `${list.link}#line=2` }, { now: at });
    suggest(t.home, { change: wheelFull, passage: WHEEL, source: `${own.link}#line=1` }, { now: at });
    const waits = (t.db.prepare("SELECT id FROM suggestions WHERE state = 'waiting' ORDER BY id").all() as Array<{ id: number }>).map((one) => Number(one.id));
    accept(t.home, waits, { now: at });
    const id = Number((t.db.prepare("SELECT id FROM career_nodes WHERE kind = 'certification'").get() as { id: number }).id);
    // As a yes that had none of it before it.
    t.db.prepare("UPDATE career_nodes SET attributes = json_set(attributes, '$.ownerSaw', json('[]')) WHERE id = ?").run(id);
    await checkPapers(t.home, { now: at });
    holdPaper(t.home, own.id);
    expect(t.row(id)).toMatchObject({ issuer: "Ember Hall", from: "2018", to: null, certificate: { credentialId: null }, certificateSeen: { issuer: "there", number: "not_shown" } });
    // And a yes from before Sosia kept what was shown covers what has not changed since.
    t.db.prepare("UPDATE career_nodes SET attributes = json_remove(attributes, '$.ownerSaw') WHERE id = ?").run(id);
    expect(t.row(id)).toMatchObject(GIVEN);
    t.db.close();
  });

  it("a yes while the details are not shown does not bring them in; letting the paper go does", async () => {
    const t = await heldWheel("cert-yes-held");
    silent(t, t.id);
    sayYesToFact(t.home, t.id, { now: at });
    expect(t.row(t.id)!.confirmed).toBe(true);
    silent(t, t.id);
    releasePaper(t.home, t.own.id);
    expect(t.row(t.id)).toMatchObject(GIVEN);
    // Held once more: the yes still did not cover them.
    holdPaper(t.home, t.own.id);
    silent(t, t.id);
    t.db.close();
  });

  it("nor does a yes to a suggestion, a yes by talking, or a yes on a career card, with or without a date typed", async () => {
    for (const way of ["accept", "decide", "card", "card date"] as const) {
      const t = await heldWheel(`cert-way-${way.replace(" ", "-")}`);
      const more = t.paper("more.txt", "More courses of Marlo Quill\nAlso: Wheel throwing");
      suggest(t.home, { change: wheel, passage: "Also: Wheel throwing", source: `${more.link}#line=2` }, { now: at });
      const waits = Number((t.db.prepare("SELECT id FROM suggestions WHERE state = 'waiting'").get() as { id: number }).id);
      if (way === "accept") accept(t.home, [waits], { now: at });
      else if (way === "decide") decide(t.home, { yes: [{ id: waits }], said: "yes", now: at });
      else {
        const line = careerCards(t.db).cards.flatMap((card) => card.lines).find((one) => one.kind === "certification")!;
        const { lines } = answerCard(t.home, { lines: [{ key: line.key, yes: true, ...(way === "card date" ? { from: "2018-02" } : {}) }] }, { now: at });
        expect(lines[0]).toMatchObject({ state: "saved", fact: t.id });
      }
      expect(t.row(t.id)!.confirmed, way).toBe(true);
      if (way === "card date") expect(t.row(t.id)).toMatchObject({ ...NOTHING, from: "2018-02", validFrom: "2018-02" });
      else silent(t, t.id);
      t.db.close();
    }
  });

  it("what the owner types stays their word beside the held paper; what they did not type stays not shown", async () => {
    const t = await heldWheel("cert-typed");
    const more = t.paper("more.txt", "More courses of Marlo Quill\nAlso: Wheel throwing");
    suggest(t.home, { change: wheel, passage: "Also: Wheel throwing", source: `${more.link}#line=2` }, { now: at });
    const waits = Number((t.db.prepare("SELECT id FROM suggestions WHERE state = 'waiting'").get() as { id: number }).id);
    accept(t.home, [waits], { change: { ...wheel, issuer: "Ember Hall" }, now: at });
    expect(t.row(t.id)).toMatchObject({ issuer: "Ember Hall", from: null, to: null, certificate: { credentialId: null }, certificateSeen: { issuer: "there", number: "not_shown" } });
    t.db.close();
  });

  it("a yes taken back takes what it covered with it", async () => {
    const t = certTwin("cert-take-back");
    const list = t.paper("list.txt", "Courses of Marlo Quill\nOn the list: Wheel throwing"), own = t.paper("secret-wheel.txt", WHEEL);
    const id = t.cert("Wheel throwing", { issuer: "Ember Hall", number: "EH-4471", from: "2018-02", to: "2021-02", said: [{ paper: list, line: 2, passage: "On the list: Wheel throwing" }, { paper: own, line: 1, passage: WHEEL }] });
    suggest(t.home, { change: wheel, passage: "Wheel throwing", source: `${list.link}#line=2` }, { now: at });
    const waits = Number((t.db.prepare("SELECT id FROM suggestions WHERE state = 'waiting'").get() as { id: number }).id);
    accept(t.home, [waits], { now: at });
    await checkPapers(t.home, { now: at });
    holdPaper(t.home, own.id);
    expect(t.row(id)).toMatchObject(GIVEN); // They stood on the screen when the owner said yes.
    takeBack(t.home, waits);
    silent(t, id);
    t.db.close();
  });

  it("a skill it stands behind, and what other programs and the public copy read of it, tell nothing either after the yes", async () => {
    const t = await heldWheel("cert-elsewhere");
    const skill = t.cert("x"); // Made a skill below: only the tie matters.
    t.db.prepare("UPDATE career_nodes SET kind = 'skill', name = 'Pottery', key = 'pottery' WHERE id = ?").run(skill);
    linkCareerNodes({ fromId: skill, toId: t.id, relation: "evidenced_by", confirmationState: "owner_confirmed" }, { db: t.db, now: at });
    sayYesToFact(t.home, t.id, { now: at });
    const row = listFacts(t.db, { one: skill }).items[0]!;
    expect(row.certificates).toEqual([{ link: `sosia:fact/${t.id}`, name: "Wheel throwing", issuer: null, validFrom: null, validTo: null, datesHeld: true }]);
    const said = [row, certificateDetails(t.db, t.id), prove(t.db, "Pottery")];
    expect(JSON.stringify(said)).not.toMatch(/Ember|EH-4471|2018|2021|not on file/);
    t.db.close();
  });

  it("AC 6: sources that say 4 and 5 give the open question with both versions and its card; the answer puts the version in the name", () => {
    const t = certTwin("cert-which");
    const a = t.paper("list-a.txt", "Courses of Marlo Quill\nOrderbase Administrator 4, Ledgerline");
    const b = t.paper("list-b.txt", "More courses of Marlo Quill\nOrderbase Administrator 5, Ledgerline");
    const id = t.cert("Orderbase Administrator 4", { issuer: "Ledgerline", said: [{ paper: a, line: 2, passage: "Orderbase Administrator 4, Ledgerline" }] });
    t.db.close();
    suggest(t.home, { change: { do: "fact", kind: "certification", name: "Orderbase Administrator 5", issuer: "Ledgerline" }, passage: "Orderbase Administrator 5, Ledgerline", source: `${b.link}#line=2` }, { now: at });
    const db = new DatabaseSync(twinDbPath(t.home));
    const waits = Number((db.prepare("SELECT id FROM suggestions WHERE state = 'waiting'").get() as { id: number }).id);
    const row = listFacts(db, { one: id }).items[0]!;
    expect(row.whichVersion).toEqual({ versions: ["4", "5"], card: waits });
    const page = opened(db, id)!;
    expect(page.head.certificate!.which).toEqual({ versions: ["4", "5"], card: waits });
    expect(page.fact.conflict!.kind).toBe("version");

    const asked = page.fact.conflict!;
    db.close();
    answerQuestion(t.home, { print: asked.print, question: asked.question, choice: `s${waits}` }, { now: at });
    const after = new DatabaseSync(twinDbPath(t.home));
    const now = listFacts(after, { kind: "certification" }).items;
    expect(now.some((r) => r.version === "5" && r.name === "Orderbase Administrator 5" && !r.whichVersion)).toBe(true);
    after.close();
  });

  it("only a certificate has these fields, and a withdrawn one says nothing is missing", () => {
    const t = certTwin("cert-other-kinds");
    const skill = upsertCareerNode({ kind: "skill", name: "Orderbase" }, { db: t.db, now: at });
    const gone = t.cert("Old badge");
    t.db.prepare("UPDATE career_nodes SET invalidated_at = ? WHERE id = ?").run(at, gone);
    const row = listFacts(t.db, { one: skill.id }).items[0]!;
    for (const field of ["version", "issuer", "paper", "certificateSeen", "whichVersion"]) expect(row).not.toHaveProperty(field);
    expect(t.row(gone)).toMatchObject({ paper: null, certificateSeen: { version: "there", issuer: "there", number: "there", paper: "there" } });
    t.db.close();
  });
});
