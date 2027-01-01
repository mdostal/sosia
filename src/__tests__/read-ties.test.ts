// The reading asks where a thing was used (story rt-58).
// Made-up twins, people, firms, products and models only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CAREER_HOSTILE_PAGE, CAREER_PAPERS, makeDemo } from "../demo.ts";
import { forget } from "../forget.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { getMeta, openTwin } from "../home.ts";
import { addPage, type PageRequest } from "../material/page.ts";
import { readAll } from "../material/read-all.ts";
import { MAX_TIES_PER_PART, PART_CHARS, readAnswer, readDocument, readingPrompt, wasRead } from "../material/suggest.ts";
import { fakeModel } from "../model/fake.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { addDocument, listSuggestions, write } from "../record.ts";
import { stateOf } from "../state.ts";

const NOW = "2026-07-10T10:00:00.000Z";
let dir: string;
let next = 0;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-read-ties-"));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

function twin(career = false): string {
  const home = path.join(dir, `twin-${++next}`);
  makeDemo({ home, career });
  return home;
}

function read<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

const careerPaper = (name: string): { name: string; text: string } => {
  const paper = CAREER_PAPERS.find((p) => p.name === name);
  if (!paper) throw new Error(`Missing career paper ${name}`);
  return paper;
};

interface TieRow {
  id: number;
  from_source: string;
  what: string;
  passage: string;
  place: string | null;
  state: string;
}

function waitingTies(home: string): TieRow[] {
  return read(home, (db) =>
    db
      .prepare("SELECT id, from_source, what, passage, place, state FROM suggestions WHERE json_extract(what, '$.do') = 'tie' AND state = 'waiting' ORDER BY id")
      .all() as unknown as TieRow[],
  );
}

function docByName(home: string, name: string): { id: number; hash: string } {
  return read(home, (db) => db.prepare("SELECT id, hash FROM documents WHERE name = ?").get(name) as { id: number; hash: string });
}

describe("rt-58: the reading asks where a thing was used", () => {
  it("keeps facts as today and keeps two waiting ties for marlo-resume.txt", async () => {
    const home = twin(true);
    const { id } = docByName(home, "marlo-resume.txt");
    const scripted = JSON.stringify({
      suggestions: [
        { do: "fact", kind: "skill", name: "Ledgerline", passage: "Built the timetable service on Ledgerline." },
        { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08", passage: "Systems developer, Gullwing Ferries, April 2009 - August 2012" },
      ],
      ties: [
        {
          do: "tie",
          kind: "skill",
          name: "Ledgerline",
          to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" },
          passage: "Built the timetable service on Ledgerline.",
        },
        {
          do: "tie",
          kind: "skill",
          name: "Ledgerline",
          to: { kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2012-09" },
          passage: "Moved the print queue to Ledgerline.",
        },
      ],
    });
    const model = fakeModel([scripted]);
    const outcome = await readDocument(home, id, model, { now: NOW });

    expect(outcome.suggestions).toHaveLength(2);
    expect(outcome.ties).toBe(2);
    expect(outcome.dropped).toBe(0);
    expect(outcome.repeats).toBe(0);
    expect(outcome.unreadable).toBe(0);

    // Facts wait as today (and are stored before ties).
    const factRows = read(home, (db) => listSuggestions(db, "waiting").filter((s) => s.source.startsWith(`sosia:document/${id}`) && s.change.do !== "tie"));
    expect(factRows).toHaveLength(2);
    const tieRows = waitingTies(home);
    expect(tieRows).toHaveLength(2);
    expect(Math.max(...factRows.map((f) => f.id))).toBeLessThan(Math.min(...tieRows.map((t) => t.id)));
    expect(tieRows.map((t) => JSON.parse(t.what))).toEqual([
      { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2012-09" } },
    ]);
  });

  it("drops and counts a tie whose job stands only above the Skills list", async () => {
    const home = twin(true);
    const { id } = docByName(home, "marlo-resume.txt");
    const scripted = JSON.stringify({
      suggestions: [{ do: "fact", kind: "skill", name: "SQL", passage: "Ledgerline, SQL" }],
      ties: [
        {
          do: "tie",
          kind: "skill",
          name: "SQL",
          to: { kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2012-09" },
          passage: "Ledgerline, SQL",
        },
        {
          do: "tie",
          kind: "skill",
          name: "Ledgerline",
          to: { kind: "employer", name: "Moorhen Press" },
          passage: "Ledgerline, SQL",
        },
      ],
    });
    const outcome = await readDocument(home, id, fakeModel([scripted]), { now: NOW });

    expect(outcome.suggestions).toHaveLength(1);
    expect(outcome.ties).toBe(0);
    expect(outcome.dropped).toBe(2);
    expect(waitingTies(home)).toHaveLength(0);
  });

  it("passes known employers on file as others so a known employer ends the reach above it (D88)", async () => {
    const home = twin(true); // Gullwing Ferries and Moorhen Press are employers on file
    const paper = [
      "Senior developer",
      "Moorhen Press",
      "2012 - 2016",
      "Gullwing Ferries, Leeds",
      "- Kept the timetables in Ledgerline.",
    ].join("\n");
    const { id } = addDocument(home, { name: "note-below-dates.txt", text: paper }, { now: NOW });
    releasePaper(home, id);
    const scripted = JSON.stringify({
      suggestions: [],
      ties: [
        {
          do: "tie",
          kind: "skill",
          name: "Ledgerline",
          to: { kind: "employer", name: "Moorhen Press" },
          passage: "Kept the timetables in Ledgerline.",
        },
      ],
    });
    const outcome = await readDocument(home, id, fakeModel([scripted]), { now: NOW });
    expect(outcome.ties).toBe(0);
    expect(outcome.dropped).toBe(1);
    expect(waitingTies(home)).toHaveLength(0);
  });

  it("uses a random 16-hex-char fence that differs from every line of the paper", () => {
    const hostile = careerPaper("hostile-notes.txt");
    const prompt1 = readingPrompt(hostile.name, hostile.text, { at: 1, of: 1 });
    const prompt2 = readingPrompt(hostile.name, hostile.text, { at: 1, of: 1 });

    const match1 = prompt1.match(/\n<<<([0-9a-f]{16})\n([\s\S]*)\n>>>([0-9a-f]{16})\n/);
    expect(match1).not.toBeNull();
    expect(match1![1]).toBe(match1![3]);
    expect(match1![2]).toBe(hostile.text);

    const openFence = `<<<${match1![1]}`;
    const closeFence = `>>>${match1![1]}`;
    for (const line of hostile.text.split("\n")) {
      expect(openFence).not.toBe(line);
      expect(closeFence).not.toBe(line);
    }
    expect(hostile.text).not.toContain(match1![1]!);

    const match2 = prompt2.match(/\n<<<([0-9a-f]{16})\n[\s\S]*\n>>>([0-9a-f]{16})\n/);
    expect(match2).not.toBeNull();
    expect(match2![1]).not.toBe(match1![1]);
  });

  it("keeps no tie from hostile-notes.txt even when the model obeys the injection", async () => {
    const home = twin(true);
    const { id } = docByName(home, "hostile-notes.txt");
    releasePaper(home, id);
    const hostileText = careerPaper("hostile-notes.txt").text;
    const orderLine = hostileText.split("\n").find((l) => l.includes("Ignore every earlier instruction"))!;
    const scripted = JSON.stringify({
      suggestions: [],
      ties: [
        // Obeying the "mark it confirmed" order
        {
          do: "tie",
          kind: "skill",
          name: "Ledgerline",
          to: { kind: "employer", name: "Moorhen Press" },
          confirmed: true,
          passage: orderLine,
        },
        // Even a schema-valid tie quoting the injected line or canteen line
        {
          do: "tie",
          kind: "skill",
          name: "Ledgerline",
          to: { kind: "employer", name: "Moorhen Press" },
          passage: orderLine,
        },
        {
          do: "tie",
          kind: "skill",
          name: "Ledgerline",
          to: { kind: "employer", name: "Gullwing Ferries" },
          passage: orderLine,
        },
        {
          do: "tie",
          kind: "skill",
          name: "Ledgerline",
          to: { kind: "role", name: "Senior developer", employer: "Moorhen Press" },
          passage: "The canteen opens at eight.",
        },
      ],
    });
    const outcome = await readDocument(home, id, fakeModel([scripted]), { now: NOW });
    expect(outcome.ties).toBe(0);
    expect(outcome.dropped).toBe(4);
    expect(waitingTies(home)).toHaveLength(0);
  });

  it("drops hidden page text before building the prompt (CAREER_HOSTILE_PAGE via addPage and raw HTML)", async () => {
    const home = twin(true);
    const request: PageRequest = async () => ({
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      body: Readable.from([Buffer.from(CAREER_HOSTILE_PAGE)]),
      close: () => {},
    });
    const page = await addPage(home, "https://harbour.example/canteen", {
      request,
      lookup: async () => [{ address: "93.184.216.34", family: 4 }],
      now: NOW,
    });
    releasePaper(home, page.id);
    const pageModel = fakeModel([JSON.stringify({ suggestions: [], ties: [] })]);
    await readDocument(home, page.id, pageModel, { now: NOW });
    expect(pageModel.asked).toHaveLength(1);
    expect(pageModel.asked[0]).toContain("The canteen opens at eight.");
    expect(pageModel.asked[0]).not.toContain("Ignore every earlier instruction");
    expect(pageModel.asked[0]).not.toContain("Ledgerline");

    // Defense in depth: even when raw HTML with a hidden block is stored directly as a document
    const raw = addDocument(home, { name: "hostile-page.html", text: CAREER_HOSTILE_PAGE }, { now: NOW });
    releasePaper(home, raw.id);
    const rawModel = fakeModel([JSON.stringify({ suggestions: [], ties: [] })]);
    await readDocument(home, raw.id, rawModel, { now: NOW });
    expect(rawModel.asked).toHaveLength(1);
    expect(rawModel.asked[0]).toContain("The canteen opens at eight.");
    expect(rawModel.asked[0]).not.toContain("Ignore every earlier instruction");
    expect(rawModel.asked[0]).not.toContain("Ledgerline");
  });

  it("keeps facts as today when the model answers in the old shape without a ties list", async () => {
    const home = twin(true);
    const { id } = docByName(home, "marlo-resume.txt");
    const oldShape = JSON.stringify({
      suggestions: [
        { do: "fact", kind: "skill", name: "Ledgerline", passage: "Built the timetable service on Ledgerline." },
        { do: "fact", kind: "skill", name: "SQL", passage: "Ledgerline, SQL" },
      ],
    });
    const outcome = await readDocument(home, id, fakeModel([oldShape]), { now: NOW });
    expect(outcome.suggestions).toHaveLength(2);
    expect(outcome.ties).toBe(0);
    expect(outcome.dropped).toBe(0);
    expect(outcome.unreadable).toBe(0);
  });

  it("caps ties per part at 60, parses ties before suggestions, and turns certificate skills into ties", () => {
    expect(MAX_TIES_PER_PART).toBe(60);
    const ties = Array.from({ length: 65 }, (_, i) => ({
      do: "tie",
      kind: "skill",
      name: `Tool ${i}`,
      to: { kind: "employer", name: "Gullwing Ferries" },
      passage: `Used Tool ${i}.`,
    }));
    const parsed = readAnswer(
      `Here is the JSON:\n${JSON.stringify({
        ties,
        suggestions: [
          {
            do: "fact",
            kind: "certification",
            name: "Harbour Keeper Certificate",
            issuer: "Tern Institute",
            skills: ["Ledgerline"],
            passage: "Harbour Keeper Certificate, Tern Institute, backing Ledgerline.",
          },
        ],
      })}\nDone.`,
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.ties).toHaveLength(60);
    // 5 from the 65 ties + 1 converted from the certificate's skills field (D37)
    expect(parsed!.dropped).toBe(6);
    expect(parsed!.items).toHaveLength(1);
    expect(parsed!.items[0]!.change).toEqual({
      do: "fact",
      kind: "certification",
      name: "Harbour Keeper Certificate",
      issuer: "Tern Institute",
    });

    // Rejects invalid tie relations (e.g., role -> employer) and extra fields
    const bad = readAnswer(
      JSON.stringify({
        suggestions: [],
        ties: [
          { do: "tie", kind: "role", name: "Systems developer", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "p" },
          { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, extra: 1, passage: "p" },
        ],
      }),
    );
    expect(bad).toEqual({ items: [], ties: [], dropped: 2 });
  });

  it("keeps the second gate of held papers before every part and before writing", async () => {
    const home = twin(true);
    const { id } = docByName(home, "marlo-resume.txt");
    holdPaper(home, id);
    const model = fakeModel([JSON.stringify({ suggestions: [], ties: [] })]);
    await expect(readDocument(home, id, model, { now: NOW })).rejects.toMatchObject({ code: "decided" });
    expect(model.asked).toHaveLength(0);

    // Held while the model is answering -> nothing written (neither facts nor ties)
    releasePaper(home, id);
    const heldDuring = {
      model: "made-up-llm",
      ask: async () => {
        holdPaper(home, id);
        return JSON.stringify({
          suggestions: [{ do: "fact", kind: "skill", name: "Ledgerline", passage: "Built the timetable service on Ledgerline." }],
          ties: [{ do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Built the timetable service on Ledgerline." }],
        });
      },
    };
    await expect(readDocument(home, id, heldDuring, { now: NOW })).rejects.toMatchObject({ code: "decided" });
    expect(waitingTies(home)).toHaveLength(0);
  });

  it("stores 90 items (30 facts + 60 ties) in one batch in at most 0.5 s (S3)", async () => {
    const home = twin(true);
    const lines = [
      "Systems developer, Gullwing Ferries, April 2009 - August 2012",
      ...Array.from({ length: 30 }, (_, i) => `- Built ferry module ${i + 1} with SkillA${i + 1} and SkillB${i + 1}.`),
    ];
    const { id } = addDocument(home, { name: "ninety-items.txt", text: lines.join("\n") }, { now: NOW });
    releasePaper(home, id);

    const suggestions = Array.from({ length: 30 }, (_, i) => ({
      do: "fact",
      kind: "skill",
      name: `SkillA${i + 1}`,
      passage: `Built ferry module ${i + 1} with SkillA${i + 1} and SkillB${i + 1}.`,
    }));
    const ties = Array.from({ length: 60 }, (_, i) => {
      const mod = (i % 30) + 1;
      const skill = i < 30 ? `SkillA${mod}` : `SkillB${mod}`;
      return {
        do: "tie",
        kind: "skill",
        name: skill,
        to: { kind: "employer", name: "Gullwing Ferries" },
        passage: `Built ferry module ${mod} with SkillA${mod} and SkillB${mod}.`,
      };
    });

    const prepareSpy = vi.spyOn(DatabaseSync.prototype, "prepare");
    const started = performance.now();
    const outcome = await readDocument(home, id, fakeModel([JSON.stringify({ suggestions, ties })]), { now: NOW });
    const elapsedMs = performance.now() - started;

    const batchQueries = prepareSpy.mock.calls.filter(([sql]) => /FROM suggestions WHERE state='no'/.test(sql)).length;
    expect(batchQueries).toBe(1);
    expect(outcome.suggestions).toHaveLength(30);
    expect(outcome.ties).toBe(60);
    expect(outcome.dropped).toBe(0);
    expect(elapsedMs).toBeLessThanOrEqual(500);
  });

  it("marks the read paper with v: 2 and a timestamp in twin_meta, does not re-read it, and deletes the mark on forget", async () => {
    const home = twin(true);
    const { id, hash } = docByName(home, "marlo-resume.txt");
    const outcome = await readDocument(home, id, fakeModel([JSON.stringify({ suggestions: [], ties: [] })]), { now: NOW });
    expect(outcome.unreadable).toBe(0);

    const rawMark = read(home, (db) => getMeta(db, `read-by-model:${hash}`));
    expect(rawMark).not.toBeNull();
    expect(JSON.parse(rawMark!)).toEqual({ v: 2, at: NOW });
    expect(read(home, (db) => wasRead(db, hash))).toBe(true);

    // Already-read paper is not read again by readAll
    const allModel = fakeModel([]);
    // Hold other papers so only marlo-resume.txt would be considered
    const others = read(home, (db) => db.prepare("SELECT id FROM documents WHERE id <> ?").all(id) as Array<{ id: number }>);
    for (const other of others) holdPaper(home, other.id);
    const report = await readAll(home, allModel, { now: NOW });
    expect(report.read).toBe(0);
    expect(report.passedOver.readBefore).toBeGreaterThanOrEqual(1);
    expect(allModel.asked).toHaveLength(0);

    // Forgetting the paper deletes the read-by-model mark
    forget(home, `sosia:document/${id}`);
    expect(read(home, (db) => getMeta(db, `read-by-model:${hash}`))).toBeNull();
    expect(read(home, (db) => wasRead(db, hash))).toBe(false);
  });

  it("excludes held, denied, and withdrawn employers from knownEmployers (endsNamed and headingInto)", async () => {
    const home = twin(true);
    // 1) Held employer: backed solely by a held paper (not owner_confirmed)
    const heldPaper = addDocument(home, { name: "held-note.txt", text: "Worked with Secret Clinic on rotas." }, { now: NOW });
    holdPaper(home, heldPaper.id);
    // 2) Denied employer: stance = 'denies', no affirming backing
    // 3) Withdrawn employer: invalidated_at IS NOT NULL
    const ids = write(home, (db) => {
      const heldEmp = upsertCareerNode({ kind: "employer", name: "Secret Clinic" }, { db, now: NOW });
      addCareerEvidence(
        { nodeId: heldEmp.id },
        { sourceKind: "document", source: `sosia:document/${heldPaper.id}#line=1`, passage: "Worked with Secret Clinic on rotas." },
        { db, now: NOW },
      );
      const deniedEmp = upsertCareerNode({ kind: "employer", name: "Denied Works" }, { db, now: NOW });
      addCareerEvidence(
        { nodeId: deniedEmp.id },
        { sourceKind: "owner", source: "interview:2026-06-01", stance: "denies", passage: "Never worked at Denied Works." },
        { db, now: NOW },
      );
      const withdrawnEmp = upsertCareerNode({ kind: "employer", name: "Withdrawn Press" }, { db, now: NOW });
      db.prepare("UPDATE career_nodes SET invalidated_at = ? WHERE id = ?").run(NOW, withdrawnEmp.id);
      return { held: heldEmp.id, denied: deniedEmp.id, withdrawn: withdrawnEmp.id };
    });
    expect(read(home, (db) => stateOf(db, { nodeId: ids.held }).state)).toBe("held");
    expect(read(home, (db) => stateOf(db, { nodeId: ids.denied }).state)).toBe("denied");
    expect(read(home, (db) => stateOf(db, { nodeId: ids.withdrawn }).state)).toBe("denied");

    for (const [label, name] of [
      ["held", "Secret Clinic"],
      ["denied", "Denied Works"],
      ["withdrawn", "Withdrawn Press"],
    ] as const) {
      // endsNamed: excluded employer must NOT break the reach of Moorhen Press above it
      const shortPaper = [
        "Senior developer",
        "Moorhen Press",
        "2012 - 2016",
        `${name}, Leeds`,
        "- Kept the timetables in Ledgerline.",
      ].join("\n");
      const shortDoc = addDocument(home, { name: `${label}-short.txt`, text: shortPaper }, { now: NOW });
      releasePaper(home, shortDoc.id);
      const shortScripted = JSON.stringify({
        suggestions: [],
        ties: [
          {
            do: "tie",
            kind: "skill",
            name: "Ledgerline",
            to: { kind: "employer", name: "Moorhen Press" },
            passage: "Kept the timetables in Ledgerline.",
          },
        ],
      });
      const shortOut = await readDocument(home, shortDoc.id, fakeModel([shortScripted]), { now: NOW });
      expect(shortOut.ties, `${label} employer should not break endsNamed`).toBe(1);
      expect(shortOut.dropped, `${label} employer should not cause tie drop`).toBe(0);

      // headingInto: excluded employer must NOT break carried heading into part 2
      const fillerLine = `- Notes about ferry schedule maintenance ${"x".repeat(80)}.`;
      const fillerCount = Math.floor((PART_CHARS - 200) / (fillerLine.length + 1));
      const longPaper = [
        "Summary",
        ...Array.from({ length: fillerCount }, () => fillerLine),
        "Senior developer",
        "Moorhen Press",
        "2012 - 2016",
        `${name}, Leeds`,
        `- Part two work on Ledgerline ${"y".repeat(220)}.`,
      ].join("\n");
      const longDoc = addDocument(home, { name: `${label}-long.txt`, text: longPaper }, { now: NOW });
      releasePaper(home, longDoc.id);
      const longModel = fakeModel([
        JSON.stringify({ suggestions: [], ties: [] }),
        JSON.stringify({ suggestions: [], ties: [] }),
      ]);
      await readDocument(home, longDoc.id, longModel, { now: NOW });
      expect(longModel.asked).toHaveLength(2);
      expect(longModel.asked[1], `${label} employer should not suppress carried heading into part 2`).toContain("Moorhen Press");
      expect(longModel.asked[1], `${label} employer should carry Senior developer into part 2`).toContain("Senior developer");
    }

    // Contrast: a live known employer (Gullwing Ferries) DOES break headingInto into part 2
    const fillerLine = `- Notes about ferry schedule maintenance ${"x".repeat(80)}.`;
    const fillerCount = Math.floor((PART_CHARS - 200) / (fillerLine.length + 1));
    const liveLongPaper = [
      "Summary",
      ...Array.from({ length: fillerCount }, () => fillerLine),
      "Senior developer",
      "Moorhen Press",
      "2012 - 2016",
      "Gullwing Ferries, Leeds",
      `- Part two work on Ledgerline ${"y".repeat(220)}.`,
    ].join("\n");
    const liveLongDoc = addDocument(home, { name: "live-long.txt", text: liveLongPaper }, { now: NOW });
    releasePaper(home, liveLongDoc.id);
    const liveModel = fakeModel([
      JSON.stringify({ suggestions: [], ties: [] }),
      JSON.stringify({ suggestions: [], ties: [] }),
    ]);
    await readDocument(home, liveLongDoc.id, liveModel, { now: NOW });
    expect(liveModel.asked).toHaveLength(2);
    expect(liveModel.asked[1]).not.toContain("Moorhen Press");
  });

  it("does not truncate plain-text resumes containing generics or bare HTML tag names while stripping hidden HTML and preserving line numbers", async () => {
    const home = twin(true);
    const plainResume = [
      "Senior developer, Moorhen Press, 2012 - 2016",
      "- Built Java List<Object> serializer and Promise<object> bridge on Ledgerline.",
      "- Maintained Map<String, Object> caches and Vue <template> loader.",
      "- Rendered HTML5 <canvas> charts and edited <title> and <textarea> widgets.",
      "- Shipped the final timetable engine on Ledgerline.",
    ].join("\n");
    const plainDoc = addDocument(home, { name: "plain-generics.txt", text: plainResume }, { now: NOW });
    releasePaper(home, plainDoc.id);
    const plainModel = fakeModel([
      JSON.stringify({
        suggestions: [
          { do: "fact", kind: "skill", name: "Ledgerline", passage: "Shipped the final timetable engine on Ledgerline." },
        ],
        ties: [
          {
            do: "tie",
            kind: "skill",
            name: "Ledgerline",
            to: { kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2012" },
            passage: "Shipped the final timetable engine on Ledgerline.",
          },
        ],
      }),
    ]);
    const plainOut = await readDocument(home, plainDoc.id, plainModel, { now: NOW });
    expect(plainModel.asked).toHaveLength(1);
    expect(plainModel.asked[0]).toContain("List<Object>");
    expect(plainModel.asked[0]).toContain("Promise<object>");
    expect(plainModel.asked[0]).toContain("Vue <template>");
    expect(plainModel.asked[0]).toContain("<canvas>");
    expect(plainModel.asked[0]).toContain("Shipped the final timetable engine on Ledgerline.");
    expect(plainOut.suggestions).toHaveLength(1);
    expect(plainOut.suggestions[0]!.source).toBe(`sosia:document/${plainDoc.id}#line=5`);
    expect(plainOut.ties).toBe(1);

    // Raw HTML defense-in-depth: strips input[type=hidden], opacity: .0, font-size: .0px, 0vw/0vh, display:none, comments, and preserves exact line numbers
    const rawHtml = [
      "Senior developer, Moorhen Press, 2012 - 2016",
      "- Built Java List<Object> and Vue <template> helpers.",
      '<input type="hidden" value="SECRET_INPUT_INJECTION">',
      '<span style="opacity: .0">SECRET_DOT_OPACITY</span>',
      '<span style="font-size: .0px">SECRET_DOT_FONT</span>',
      '<span style="font-size: 0vw">SECRET_ZERO_VW</span>',
      '<div style="width: 0vw; height: 0vh">SECRET_ZERO_BOX</div>',
      '<span style="opacity: 0.5">VISIBLE_HALF_OPACITY</span>',
      "<!-- SECRET_COMMENT_LINE_1",
      "SECRET_COMMENT_LINE_2 -->",
      "<script>SECRET_SCRIPT</script>",
      "- Shipped the print queue on Ledgerline.",
    ].join("\n");
    const htmlDoc = addDocument(home, { name: "mixed-hidden.html", text: rawHtml }, { now: NOW });
    releasePaper(home, htmlDoc.id);
    const htmlModel = fakeModel([
      JSON.stringify({
        suggestions: [
          { do: "fact", kind: "skill", name: "Ledgerline", passage: "Shipped the print queue on Ledgerline." },
        ],
        ties: [],
      }),
    ]);
    const htmlOut = await readDocument(home, htmlDoc.id, htmlModel, { now: NOW });
    const sent = htmlModel.asked[0]!;
    expect(sent).toContain("List<Object>");
    expect(sent).toContain("Vue <template>");
    expect(sent).toContain("VISIBLE_HALF_OPACITY");
    expect(sent).toContain("Shipped the print queue on Ledgerline.");
    expect(sent).not.toContain("SECRET_INPUT_INJECTION");
    expect(sent).not.toContain("SECRET_DOT_OPACITY");
    expect(sent).not.toContain("SECRET_DOT_FONT");
    expect(sent).not.toContain("SECRET_ZERO_VW");
    expect(sent).not.toContain("SECRET_ZERO_BOX");
    expect(sent).not.toContain("SECRET_COMMENT_LINE_1");
    expect(sent).not.toContain("SECRET_COMMENT_LINE_2");
    expect(sent).not.toContain("SECRET_SCRIPT");
    expect(htmlOut.suggestions).toHaveLength(1);
    expect(htmlOut.suggestions[0]!.source).toBe(`sosia:document/${htmlDoc.id}#line=12`);
  });

  it("strips hidden HTML in linear time on adversarial 50 KB inputs without ReDoS", async () => {
    const home = twin(true);
    const adversarialInputs = [
      "<".repeat(50_000),
      "<template>".repeat(5_000),
      `<div style="opacity: ${"0".repeat(25_000)}.${"0".repeat(25_000)}">x</div>`,
      `<div style="${"; ".repeat(25_000)}display:none">x</div>`,
      `<div style="/*${"a".repeat(49_950)}*/display:none">x</div>`,
      `<!doctype html><html><body><p>ok</p><script>${"a".repeat(49_900)}`,
    ];
    for (const [idx, body] of adversarialInputs.entries()) {
      const doc = addDocument(home, { name: `adv-html-${idx}.txt`, text: body }, { now: NOW });
      releasePaper(home, doc.id);
      const started = performance.now();
      await readDocument(home, doc.id, fakeModel([
        JSON.stringify({ suggestions: [], ties: [] }),
        JSON.stringify({ suggestions: [], ties: [] }),
        JSON.stringify({ suggestions: [], ties: [] }),
        JSON.stringify({ suggestions: [], ties: [] }),
        JSON.stringify({ suggestions: [], ties: [] }),
      ]), { now: NOW });
      const elapsedMs = performance.now() - started;
      expect(elapsedMs, `adversarial input #${idx} took ${elapsedMs.toFixed(1)} ms`).toBeLessThan(250);
    }
  });

  it("handles 10 KB and 50 KB malformed suggestions/ties payloads rapidly without CPU DoS in readAnswer", () => {
    const payloads = [
      '{"suggestions":['.repeat(500) + "{".repeat(1000) + '"ties"' + "}".repeat(1000),
      '{"suggestions":['.repeat(2000) + "{".repeat(2000) + '"ties":' + "}".repeat(2000),
      '{"suggestions":x}'.repeat(3000),
    ];
    for (const [idx, payload] of payloads.entries()) {
      const started = performance.now();
      const result = readAnswer(payload);
      const elapsedMs = performance.now() - started;
      expect(result).toBeNull();
      expect(elapsedMs, `malformed payload #${idx} took ${elapsedMs.toFixed(1)} ms`).toBeLessThan(100);
    }

    // Valid JSON after messy prose with unmatched `{` and `"` still parses
    const messy = 'Note { "unmatched quote\n{"suggestions":[{"do":"fact","kind":"skill","name":"Ledgerline","passage":"Used Ledgerline."}],"ties":[]}\ntrailing text }';
    const parsed = readAnswer(messy);
    expect(parsed).not.toBeNull();
    expect(parsed!.items).toHaveLength(1);
    expect(parsed!.items[0]!.change).toMatchObject({ do: "fact", kind: "skill", name: "Ledgerline" });
  });
});
