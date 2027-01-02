// All people, companies and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { buildServer } from "../mcp.ts";
import * as owner from "../owner.ts";
import { listEvidence, listFacts, listRecordings, listWaiting, readRecording, type Page } from "../owner.ts";
import { addDocument, suggest } from "../record.ts";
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
