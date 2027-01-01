// Notes give ties (story rt-72a): table-driven tests for the three structured
// line forms, heading reach (60 vs 61 lines), corrections, deduplication,
// held sources, tables, bold headings, code fences, "At Sea", and plain mentions.
// Made-up people, firms, products and folders only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { careerCards } from "../career-cards.ts";
import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { listNotesFolder, parseNote, readTickedNotes } from "../material/notes.ts";
import { listWaiting } from "../owner.ts";
import { documentHeld, holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, DecisionError, listSuggestions, refuse, saidFreely, suggest, write, type SuggestionRow } from "../record.ts";
import { sourceHolds } from "../recording-hold.ts";
import { edgesShown, statesFor } from "../state.ts";
import { endsNamed, HEADING_REACH } from "../tie-heading.ts";
import type { Tie } from "../ties.ts";
import { open } from "../twin.ts";

const NOW = "2026-07-12T10:00:00.000Z";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-notes-ties-"));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function twin(opts: { career?: boolean } = {}): string {
  const home = path.join(root, `twin-${Math.random().toString(36).slice(2, 8)}`);
  makeDemo({ home, ...(opts.career ? { career: true } : {}) });
  return home;
}

function read<T>(home: string, work: (db: ReturnType<typeof openTwin>) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function put(file: string, text: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
  return file;
}

function waitingTies(home: string, docLink?: string) {
  return read(home, (db) =>
    listSuggestions(db, "waiting").filter((s) => s.change.do === "tie" && (!docLink || s.source.startsWith(docLink))),
  );
}

function waitingSkills(home: string, docLink?: string) {
  return read(home, (db) =>
    listSuggestions(db, "waiting").filter((s) => s.change.do === "fact" && s.change.kind === "skill" && (!docLink || s.source.startsWith(docLink))),
  );
}

const filler = (n: number): string[] => Array.from({ length: n }, (_, i) => `- Checked ferry log entry ${i + 1}.`);

interface NoteCase {
  name: string;
  career?: boolean;
  text: string;
  ties: Array<{ skill: string; to: Tie["to"]; passage: string }>;
  skills: string[];
}

const TABLE_CASES: readonly NoteCase[] = [
  {
    name: 'AC 1: "Used: Ledgerline at Gullwing Ferries"',
    text: "# Harbour notes\n\nUsed: Ledgerline at Gullwing Ferries\n",
    ties: [{ skill: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Used: Ledgerline at Gullwing Ferries" }],
    skills: ["Ledgerline"],
  },
  {
    name: 'Form 2: "Skills at Gullwing Ferries: Ledgerline, Orderbase"',
    text: "# Harbour notes\n\nSkills at Gullwing Ferries: Ledgerline, Orderbase\n",
    ties: [
      { skill: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Skills at Gullwing Ferries: Ledgerline, Orderbase" },
      { skill: "Orderbase", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Skills at Gullwing Ferries: Ledgerline, Orderbase" },
    ],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: 'AC 2 (note-declared employer): "Skills: Ledgerline, Orderbase" under "## Gullwing Ferries"',
    text: "# Work notes\n\nEmployer: Gullwing Ferries\n\n## Gullwing Ferries\n\nSkills: Ledgerline, Orderbase\n",
    ties: [
      { skill: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Skills: Ledgerline, Orderbase" },
      { skill: "Orderbase", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Skills: Ledgerline, Orderbase" },
    ],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: 'AC 2 (employer on file): "Skills: Ledgerline, Orderbase" under "## Gullwing Ferries"',
    career: true,
    text: "## Gullwing Ferries\n\nSkills: Ledgerline, Orderbase\n",
    ties: [
      { skill: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Skills: Ledgerline, Orderbase" },
      { skill: "Orderbase", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Skills: Ledgerline, Orderbase" },
    ],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: 'Form 3 (role heading): "Skills: Ledgerline, Orderbase" under a role heading of this note',
    text: [
      "# Work notes",
      "",
      "Role: Systems developer at Gullwing Ferries (2009-2012)",
      "",
      "## Systems developer at Gullwing Ferries (2009-2012)",
      "",
      "Skills: Ledgerline, Orderbase",
    ].join("\n"),
    ties: [
      { skill: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" }, passage: "Skills: Ledgerline, Orderbase" },
      { skill: "Orderbase", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" }, passage: "Skills: Ledgerline, Orderbase" },
    ],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: 'Form 3 (bullet and bold Skills label): "- **Skills:** Ledgerline, Orderbase" under "## Gullwing Ferries"',
    career: true,
    text: "## Gullwing Ferries\n\n- **Skills:** Ledgerline, Orderbase\n",
    ties: [
      { skill: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "- **Skills:** Ledgerline, Orderbase" },
      { skill: "Orderbase", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "- **Skills:** Ledgerline, Orderbase" },
    ],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: 'Form 3 (+ bullet Skills label): "+ Skills: Ledgerline, Orderbase" under "## Gullwing Ferries"',
    career: true,
    text: "## Gullwing Ferries\n\n+ Skills: Ledgerline, Orderbase\n",
    ties: [
      { skill: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "+ Skills: Ledgerline, Orderbase" },
      { skill: "Orderbase", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "+ Skills: Ledgerline, Orderbase" },
    ],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: 'Form 3 (+ bullet bold Skills label): "+ **Skills:** Ledgerline, Orderbase" under "## Gullwing Ferries"',
    career: true,
    text: "## Gullwing Ferries\n\n+ **Skills:** Ledgerline, Orderbase\n",
    ties: [
      { skill: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "+ **Skills:** Ledgerline, Orderbase" },
      { skill: "Orderbase", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "+ **Skills:** Ledgerline, Orderbase" },
    ],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: 'Form 3 (first skill fails endsNamed): "Skills: Gullwing Ferries, Ledgerline" under "## Gullwing Ferries"',
    career: true,
    text: "## Gullwing Ferries\n\nSkills: Gullwing Ferries, Ledgerline\n",
    ties: [
      { skill: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Skills: Gullwing Ferries, Ledgerline" },
    ],
    skills: ["Gullwing Ferries", "Ledgerline"],
  },
  {
    name: 'AC 3: "Skills: Ledgerline, Orderbase" under "## Reading list" gives only the two skills',
    career: true,
    text: "## Gullwing Ferries\n\n- Kept the harbour log.\n\n## Reading list\n\nSkills: Ledgerline, Orderbase\n",
    ties: [],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: 'AC 4: "Skills: Ledgerline, Orderbase" with no heading above gives no tie',
    career: true,
    text: "Skills: Ledgerline, Orderbase\n\n## Gullwing Ferries\n",
    ties: [],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: 'AC 5: "corrects:" lines that name both ends give no tie',
    career: true,
    text: [
      "## Gullwing Ferries",
      "",
      "Corrects: Used: Ledgerline at Gullwing Ferries — never used it there",
      "Corrects: Skills at Gullwing Ferries: Ledgerline, Orderbase — wrong company",
      "Corrects: Skill: Ledgerline at Gullwing Ferries — wrong note",
    ].join("\n"),
    ties: [],
    skills: [],
  },
  {
    name: "AC 7 (boundary 60 lines): heading 60 lines above still reaches",
    career: true,
    text: ["## Gullwing Ferries", ...filler(HEADING_REACH - 1), "Skills: Ledgerline, Orderbase"].join("\n"),
    ties: [
      { skill: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Skills: Ledgerline, Orderbase" },
      { skill: "Orderbase", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Skills: Ledgerline, Orderbase" },
    ],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: "AC 7 (61 lines): heading 61 lines above gives no tie",
    career: true,
    text: ["## Gullwing Ferries", ...filler(HEADING_REACH), "Skills: Ledgerline, Orderbase"].join("\n"),
    ties: [],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: "Review: heading in bold gives ties",
    text: "Employer: Gullwing Ferries\n\n**Gullwing Ferries**\n\nSkills: Ledgerline, Orderbase\n",
    ties: [
      { skill: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Skills: Ledgerline, Orderbase" },
      { skill: "Orderbase", to: { kind: "employer", name: "Gullwing Ferries" }, passage: "Skills: Ledgerline, Orderbase" },
    ],
    skills: ["Ledgerline", "Orderbase"],
  },
  {
    name: 'Review: employer named "At Sea" across all three forms',
    text: [
      "# Sea notes",
      "",
      "Used: Ledgerline at At Sea",
      "Skills at At Sea: Orderbase, Copperpot",
      "",
      "## At Sea",
      "",
      "Skills: Tideclock",
    ].join("\n"),
    ties: [
      { skill: "Ledgerline", to: { kind: "employer", name: "At Sea" }, passage: "Used: Ledgerline at At Sea" },
      { skill: "Orderbase", to: { kind: "employer", name: "At Sea" }, passage: "Skills at At Sea: Orderbase, Copperpot" },
      { skill: "Copperpot", to: { kind: "employer", name: "At Sea" }, passage: "Skills at At Sea: Orderbase, Copperpot" },
      { skill: "Tideclock", to: { kind: "employer", name: "At Sea" }, passage: "Skills: Tideclock" },
    ],
    skills: ["Ledgerline", "Orderbase", "Copperpot", "Tideclock"],
  },
  {
    name: "Review: table rows give no ties",
    career: true,
    text: [
      "## Gullwing Ferries",
      "",
      "| Employer | Role | Used |",
      "| --- | --- | --- |",
      "| Gullwing Ferries | Systems developer | Ledgerline |",
      "| Used: Orderbase at Gullwing Ferries | note |",
      "Skills: Copperpot | extra column",
    ].join("\n"),
    ties: [],
    skills: ["Copperpot | extra column"],
  },
  {
    name: "Review: code fences block lines inside and end heading reach",
    career: true,
    text: [
      "## Gullwing Ferries",
      "",
      "```markdown",
      "Used: Ledgerline at Gullwing Ferries",
      "Skills at Gullwing Ferries: Orderbase",
      "Skills: Copperpot",
      "```",
      "",
      "Skills: Tideclock",
    ].join("\n"),
    ties: [],
    skills: ["Tideclock"],
  },
  {
    name: "Review: a line that merely mentions two names gives nothing",
    career: true,
    text: [
      "# Notes",
      "",
      "I read about Ledgerline while visiting Gullwing Ferries last summer.",
      "Gullwing Ferries and Orderbase came up in a harbour newsletter.",
    ].join("\n"),
    ties: [],
    skills: [],
  },
];

describe("rt-72a: notes give ties", () => {
  it.each(TABLE_CASES)("$name", ({ career, text, ties, skills }) => {
    const home = twin({ career });
    const folder = path.join(root, "notes");
    put(path.join(folder, "note.md"), text);

    const listed = listNotesFolder(home, folder);
    expect(listed.notes).toHaveLength(1);
    const outcome = readTickedNotes(home, { folder, notes: [listed.notes[0]!.id], program: "mnemosyne" }, { now: NOW });
    expect(outcome.read).toHaveLength(1);
    const docLink = outcome.read[0]!.link;

    const gotTies = waitingTies(home, docLink);
    expect(gotTies.map((row) => ({ skill: row.change.name, to: (row.change as Tie).to, passage: row.passage }))).toEqual(ties);
    for (const row of gotTies) {
      expect(row.source).toMatch(new RegExp(`^${docLink}#line=\\d+$`));
      const opened = read(home, (db) => open(db, row.source));
      expect(opened && "lines" in opened ? opened.lines.find((line) => line.here)?.text : null).toBe(row.passage);
      const origin = read(home, (db) => db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(`sosia:suggestion/${row.id}`) as { program: string } | undefined);
      expect(origin).toEqual({ program: "mnemosyne" });
    }

    const gotSkills = waitingSkills(home, docLink);
    expect(gotSkills.map((row) => row.change.name)).toEqual(skills);

    // Facts are always stored before ties in the same batch.
    if (gotSkills.length > 0 && gotTies.length > 0) {
      expect(Math.max(...gotSkills.map((s) => s.id))).toBeLessThan(Math.min(...gotTies.map((t) => t.id)));
    }
  });

  it("AC 6: reading the same note twice adds nothing the second time", () => {
    const home = twin({ career: true });
    const folder = path.join(root, "dedup");
    put(
      path.join(folder, "work.md"),
      [
        "## Gullwing Ferries",
        "",
        "Used: Copperpot at Gullwing Ferries",
        "Skills at Gullwing Ferries: Tideclock",
        "Skills: Ledgerline, Orderbase",
      ].join("\n"),
    );

    const id = listNotesFolder(home, folder).notes[0]!.id;
    const first = readTickedNotes(home, { folder, notes: [id] }, { now: NOW });
    expect(first.suggested).toBe(8);
    expect(first.seen).toBe(0);
    expect(waitingTies(home, first.read[0]!.link)).toHaveLength(4);

    const second = readTickedNotes(home, { folder, notes: [id] }, { now: NOW });
    expect(second.suggested).toBe(0);
    expect(second.seen).toBe(8);
    expect(waitingTies(home, first.read[0]!.link)).toHaveLength(4);
  });

  it("keeps refused ties out when a changed note is read again, while adding new ties", () => {
    const home = twin({ career: true });
    const folder = path.join(root, "reread-changed");
    const file = put(path.join(folder, "work.md"), "## Gullwing Ferries\n\nSkills: Ledgerline, Orderbase\n");

    const id1 = listNotesFolder(home, folder).notes[0]!.id;
    const first = readTickedNotes(home, { folder, notes: [id1] }, { now: NOW });
    const ties1 = waitingTies(home, first.read[0]!.link);
    expect(ties1).toHaveLength(2);

    refuse(home, [ties1.find((t) => t.change.name === "Orderbase")!.id], { now: NOW });

    put(file, "## Gullwing Ferries\n\nSkills: Ledgerline, Orderbase\nUsed: Copperpot at Gullwing Ferries\n");
    const id2 = listNotesFolder(home, folder).notes[0]!.id;
    const second = readTickedNotes(home, { folder, notes: [id2] }, { now: NOW });
    expect(second.suggested).toBe(2); // Copperpot skill + Copperpot tie only
    const allWaitingTies = waitingTies(home);
    expect(allWaitingTies.map((t) => t.change.name).sort()).toEqual(["Copperpot", "Ledgerline"]);
  });

  it("AC 8: holding a note holds its ties with it, and releasing brings them back", () => {
    const home = twin({ career: true });
    const folder = path.join(root, "held-after");
    put(path.join(folder, "ferries.md"), "# Ferries\n\nUsed: Ledgerline at Gullwing Ferries\n");

    const id = listNotesFolder(home, folder).notes[0]!.id;
    const outcome = readTickedNotes(home, { folder, notes: [id] }, { now: NOW });
    const docId = outcome.read[0]!.documentId;
    const docLink = outcome.read[0]!.link;
    const tie = waitingTies(home, docLink)[0]!;
    expect(tie).toBeDefined();

    // Visible on careerCards before hold.
    const cardsBefore = read(home, (db) => careerCards(db).cards.find((c) => c.employer === "Gullwing Ferries"));
    expect(cardsBefore?.lines.some((l) => l.kind === "tie" && l.name === "Ledgerline")).toBe(true);

    // Hold the note: its tie is held everywhere and cannot be accepted.
    holdPaper(home, docId);
    const cardsHeld = read(home, (db) => careerCards(db).cards.find((c) => c.employer === "Gullwing Ferries"));
    expect(cardsHeld?.lines.some((l) => l.kind === "tie" && l.name === "Ledgerline")).toBeFalsy();
    const freely = read(home, (db) => {
      const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(tie.id) as SuggestionRow;
      return saidFreely(row, sourceHolds(db));
    });
    expect(freely).toBeNull();
    expect(() => accept(home, [tie.id], { now: NOW })).toThrow(DecisionError);

    // Release the note: its tie is visible again.
    releasePaper(home, docId);
    const cardsAfter = read(home, (db) => careerCards(db).cards.find((c) => c.employer === "Gullwing Ferries"));
    expect(cardsAfter?.lines.some((l) => l.kind === "tie" && l.name === "Ledgerline")).toBe(true);
  });

  it("AC 8: a note held on arrival by paper-hold words check stores no waiting ties or facts", () => {
    const home = twin({ career: true });
    const folder = path.join(root, "held-on-arrival");
    put(
      path.join(folder, "health-visit.md"),
      [
        "# Clinic Visit",
        "",
        "Patient: Marlo Quill",
        "Diagnosis: seasonal allergy; prescription dosage 10 mg/dl.",
        "",
        "## Gullwing Ferries",
        "",
        "Used: Ledgerline at Gullwing Ferries",
        "Skills: Orderbase",
      ].join("\n"),
    );

    const id = listNotesFolder(home, folder).notes[0]!.id;
    const outcome = readTickedNotes(home, { folder, notes: [id] }, { now: NOW });
    expect(outcome.read).toHaveLength(1);
    const docId = outcome.read[0]!.documentId;
    expect(read(home, (db) => documentHeld(db, docId))).not.toBeNull();
    expect(outcome.suggested).toBe(0);
    expect(outcome.skipped).toEqual([]);
    expect(waitingTies(home, outcome.read[0]!.link)).toHaveLength(0);
    expect(waitingSkills(home, outcome.read[0]!.link)).toHaveLength(0);
    expect(read(home, (db) => listWaiting(db).items.filter((i) => i.from?.startsWith(outcome.read[0]!.link)))).toHaveLength(0);
  });

  it("frontmatter corrects: never produces a tie, and parseNote works standalone on self-contained notes", () => {
    const parsed = parseNote(
      [
        "---",
        "title: Self-contained",
        "corrects: Used: Copperpot at Gullwing Ferries",
        "---",
        "# Self-contained",
        "",
        "Employer: Gullwing Ferries",
        "",
        "## Gullwing Ferries",
        "",
        "Skills: Ledgerline, Orderbase",
      ].join("\n"),
    );
    const ties = parsed.items.filter((i) => i.change.do === "tie");
    expect(ties.map((i) => i.change)).toEqual([
      { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" } },
      { do: "tie", kind: "skill", name: "Orderbase", to: { kind: "employer", name: "Gullwing Ferries" } },
    ]);
    expect(parsed.items.some((i) => i.change.do === "tie" && i.change.name === "Copperpot")).toBe(false);
  });

  it("distinguishes two sections in the same note with identical Skills: lines", () => {
    const home = twin({ career: true });
    const folder = path.join(root, "two-sections");
    put(
      path.join(folder, "both.md"),
      [
        "## Gullwing Ferries",
        "",
        "Skills: Ledgerline, Orderbase",
        "",
        "## Moorhen Press",
        "",
        "Skills: Ledgerline, Orderbase",
      ].join("\n"),
    );

    const id = listNotesFolder(home, folder).notes[0]!.id;
    const outcome = readTickedNotes(home, { folder, notes: [id] }, { now: NOW });
    const docLink = outcome.read[0]!.link;
    const ties = waitingTies(home, docLink);
    expect(ties).toHaveLength(4);
    expect(ties.map((t) => `${t.change.name} -> ${(t.change as Tie).to.name}`)).toEqual([
      "Ledgerline -> Gullwing Ferries",
      "Orderbase -> Gullwing Ferries",
      "Ledgerline -> Moorhen Press",
      "Orderbase -> Moorhen Press",
    ]);
  });

  it("ignores held, denied, and withdrawn employers on file when matching headings", () => {
    const home = twin({ career: false });
    const heldDoc = addDocument(home, { name: "held-cv.txt", text: "Employer: Held Harbour\n" }, { now: NOW });
    const activeDoc = addDocument(home, { name: "active-cv.txt", text: "Employer: Denied Dock\nEmployer: Withdrawn Wharf\nEmployer: Refused Reef\n" }, { now: NOW });

    // A proposed employer node whose only evidence comes from a held paper -> state "held".
    write(home, (db) => {
      const heldId = Number(
        db
          .prepare("INSERT INTO career_nodes (kind, key, name, confirmation_state, created_at, updated_at) VALUES ('employer', 'held harbour', 'Held Harbour', 'proposed', ?, ?)")
          .run(NOW, NOW).lastInsertRowid,
      );
      db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, stance, created_at) VALUES (?, 'document', ?, 'Employer: Held Harbour', 'affirms', ?)")
        .run(`node:${heldId}`, `${heldDoc.link}#line=1`, NOW);

      // A node whose only evidence denies it -> state "denied".
      const deniedId = Number(
        db
          .prepare("INSERT INTO career_nodes (kind, key, name, confirmation_state, created_at, updated_at) VALUES ('employer', 'denied dock', 'Denied Dock', 'proposed', ?, ?)")
          .run(NOW, NOW).lastInsertRowid,
      );
      db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, stance, created_at) VALUES (?, 'document', ?, 'corrects: Denied Dock', 'denies', ?)")
        .run(`node:${deniedId}`, `${activeDoc.link}#line=1`, NOW);
    });
    holdPaper(home, heldDoc.id);

    // A refused waiting suggestion -> never enters career_nodes.
    suggest(
      home,
      { change: { do: "fact", kind: "employer", name: "Refused Reef" }, source: `${activeDoc.link}#line=3`, passage: "Employer: Refused Reef" },
      { now: NOW },
    );
    const refusedSug = read(home, (db) => listSuggestions(db, "waiting").find((s) => s.change.name === "Refused Reef")!);
    refuse(home, [refusedSug.id], { now: NOW });

    // An accepted employer later withdrawn (invalidated_at IS NOT NULL).
    suggest(
      home,
      { change: { do: "fact", kind: "employer", name: "Withdrawn Wharf" }, source: `${activeDoc.link}#line=2`, passage: "Employer: Withdrawn Wharf" },
      { now: NOW },
    );
    const withdrawnSug = read(home, (db) => listSuggestions(db, "waiting").find((s) => s.change.name === "Withdrawn Wharf")!);
    accept(home, [withdrawnSug.id], { now: NOW });
    write(home, (db) => {
      db.prepare("UPDATE career_nodes SET invalidated_at = ? WHERE kind = 'employer' AND name = 'Withdrawn Wharf'").run(NOW);
    });

    const folder = path.join(root, "no-leak-employers");
    put(
      path.join(folder, "check.md"),
      [
        "## Held Harbour",
        "",
        "Skills: Ledgerline",
        "",
        "## Denied Dock",
        "",
        "Skills: Orderbase",
        "",
        "## Withdrawn Wharf",
        "",
        "Skills: Copperpot",
        "",
        "## Refused Reef",
        "",
        "Skills: Tideclock",
      ].join("\n"),
    );

    const id = listNotesFolder(home, folder).notes[0]!.id;
    const outcome = readTickedNotes(home, { folder, notes: [id] }, { now: NOW });
    const docLink = outcome.read[0]!.link;
    expect(waitingTies(home, docLink)).toEqual([]);
    expect(waitingSkills(home, docLink).map((s) => s.change.name)).toEqual(["Ledgerline", "Orderbase", "Copperpot", "Tideclock"]);
  });

  it("handles undated role headings, other-employer reach stops, pipe tables without leading pipe, malformed Used:, and tilde/4-backtick fences", () => {
    const home = twin({ career: true });
    const folder = path.join(root, "extra-edges");
    put(
      path.join(folder, "edges.md"),
      [
        "Role: Systems developer",
        "",
        "## Systems developer",
        "",
        "Skills: Ledgerline",
        "",
        "## Gullwing Ferries",
        "",
        "Later moved to Moorhen Press.",
        "Skills: Orderbase",
        "",
        "## Unknown Firm",
        "",
        "Skills: Copperpot",
        "",
        "Used: Tideclock",
        "Used: Ledgerline at Gullwing Ferries | extra column",
        "Skills at Gullwing Ferries: Orderbase | extra column",
        "Employer | Role | Used",
        "Gullwing Ferries | Systems developer | Ledgerline",
        "",
        "~~~~md",
        "## Gullwing Ferries",
        "Used: Copperpot at Gullwing Ferries",
        "Skills: Tideclock",
        "~~~~",
        "",
        "````md",
        "```",
        "Used: Copperpot at Gullwing Ferries",
        "```",
        "````",
      ].join("\n"),
    );

    const id = listNotesFolder(home, folder).notes[0]!.id;
    const outcome = readTickedNotes(home, { folder, notes: [id] }, { now: NOW });
    const docLink = outcome.read[0]!.link;
    const ties = waitingTies(home, docLink);
    expect(ties.map((t) => ({ skill: t.change.name, to: (t.change as Tie).to }))).toEqual([
      { skill: "Ledgerline", to: { kind: "role", name: "Systems developer" } },
    ]);
    expect(waitingSkills(home, docLink).map((s) => s.change.name)).toEqual(["Ledgerline", "Orderbase", "Copperpot"]);
  });

  it("gates role_at edges via edgesShown so held, denied, and withdrawn role_at edges neither leak nor shadow active employers", () => {
    const home = twin({ career: false });
    const heldDoc = addDocument(home, { name: "held-role.txt", text: "Role: Systems developer at Held Harbour\n" }, { now: NOW });
    const activeDoc = addDocument(
      home,
      { name: "active-role.txt", text: "Role: Systems developer at Gullwing Ferries\nRole: Systems developer at Moorhen Press\n" },
      { now: NOW },
    );

    const ids = write(home, (db) => {
      const insertNode = (kind: "role" | "employer", key: string, name: string) =>
        Number(
          db
            .prepare("INSERT INTO career_nodes (kind, key, name, confirmation_state, created_at, updated_at) VALUES (?, ?, ?, 'owner_confirmed', ?, ?)")
            .run(kind, key, name, NOW, NOW).lastInsertRowid,
        );
      const roleId = insertNode("role", "systems developer", "Systems developer");
      const heldEmpId = insertNode("employer", "held harbour", "Held Harbour");
      const deniedEmpId = insertNode("employer", "denied dock", "Denied Dock");
      const withdrawnEmpId = insertNode("employer", "withdrawn wharf", "Withdrawn Wharf");
      const activeEmp1Id = insertNode("employer", "gullwing ferries", "Gullwing Ferries");
      const activeEmp2Id = insertNode("employer", "moorhen press", "Moorhen Press");

      // Insert held, denied, and withdrawn role_at edges BEFORE the active edges so they have lower IDs.
      const heldEdgeId = Number(
        db
          .prepare("INSERT INTO career_edges (from_id, to_id, relation, confirmation_state, created_at, updated_at) VALUES (?, ?, 'role_at', 'proposed', ?, ?)")
          .run(roleId, heldEmpId, NOW, NOW).lastInsertRowid,
      );
      db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, stance, created_at) VALUES (?, 'document', ?, 'Role: Systems developer at Held Harbour', 'affirms', ?)")
        .run(`edge:${heldEdgeId}`, `${heldDoc.link}#line=1`, NOW);

      const deniedEdgeId = Number(
        db
          .prepare("INSERT INTO career_edges (from_id, to_id, relation, confirmation_state, created_at, updated_at) VALUES (?, ?, 'role_at', 'proposed', ?, ?)")
          .run(roleId, deniedEmpId, NOW, NOW).lastInsertRowid,
      );
      db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, stance, created_at) VALUES (?, 'document', ?, 'corrects: role_at Denied Dock', 'denies', ?)")
        .run(`edge:${deniedEdgeId}`, `${activeDoc.link}#line=1`, NOW);

      const withdrawnEdgeId = Number(
        db
          .prepare("INSERT INTO career_edges (from_id, to_id, relation, confirmation_state, invalidated_at, created_at, updated_at) VALUES (?, ?, 'role_at', 'owner_confirmed', ?, ?, ?)")
          .run(roleId, withdrawnEmpId, NOW, NOW, NOW).lastInsertRowid,
      );

      const activeEdge1Id = Number(
        db
          .prepare("INSERT INTO career_edges (from_id, to_id, relation, confirmation_state, created_at, updated_at) VALUES (?, ?, 'role_at', 'owner_confirmed', ?, ?)")
          .run(roleId, activeEmp1Id, NOW, NOW).lastInsertRowid,
      );
      const activeEdge2Id = Number(
        db
          .prepare("INSERT INTO career_edges (from_id, to_id, relation, confirmation_state, created_at, updated_at) VALUES (?, ?, 'role_at', 'owner_confirmed', ?, ?)")
          .run(roleId, activeEmp2Id, NOW, NOW).lastInsertRowid,
      );

      return { heldEdgeId, deniedEdgeId, withdrawnEdgeId, activeEdge1Id, activeEdge2Id };
    });
    holdPaper(home, heldDoc.id);

    // Sanity check: edgesShown and statesFor match the expected states before reading the note.
    read(home, (db) => {
      const states = statesFor(db);
      const shows = edgesShown(db, "owner", undefined, states);
      expect(states({ edgeId: ids.heldEdgeId }).state).toBe("held");
      expect(states({ edgeId: ids.deniedEdgeId }).state).toBe("denied");
      expect(shows(ids.heldEdgeId)).toBe(false);
      expect(shows(ids.deniedEdgeId)).toBe(false);
      expect(shows(ids.withdrawnEdgeId)).toBe(false);
      expect(shows(ids.activeEdge1Id)).toBe(true);
      expect(shows(ids.activeEdge2Id)).toBe(true);
    });

    const folder = path.join(root, "role-at-states");
    put(
      path.join(folder, "roles.md"),
      [
        "## Systems developer at Held Harbour",
        "",
        "Skills: Ledgerline",
        "",
        "## Systems developer at Denied Dock",
        "",
        "Skills: Orderbase",
        "",
        "## Systems developer at Withdrawn Wharf",
        "",
        "Skills: Copperpot",
        "",
        "## Systems developer at Gullwing Ferries",
        "",
        "Skills: Tideclock",
        "",
        "## Systems developer at Moorhen Press",
        "",
        "Skills: Seaweed",
        "",
        "## Systems developer",
        "",
        "Skills: Barnacle",
      ].join("\n"),
    );

    const id = listNotesFolder(home, folder).notes[0]!.id;
    const outcome = readTickedNotes(home, { folder, notes: [id] }, { now: NOW });
    const docLink = outcome.read[0]!.link;
    const ties = waitingTies(home, docLink);
    expect(ties.map((t) => ({ skill: t.change.name, to: (t.change as Tie).to }))).toEqual([
      { skill: "Ledgerline", to: { kind: "role", name: "Systems developer" } },
      { skill: "Orderbase", to: { kind: "role", name: "Systems developer" } },
      { skill: "Copperpot", to: { kind: "role", name: "Systems developer" } },
      { skill: "Tideclock", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" } },
      { skill: "Seaweed", to: { kind: "role", name: "Systems developer", employer: "Moorhen Press" } },
      { skill: "Barnacle", to: { kind: "role", name: "Systems developer" } },
    ]);
  });

  it("keeps + Skills: bullet support strictly opt-in to note mode and resolves past an overlapping first role skill", () => {
    const lines = ["## Gullwing Ferries", "", "+ Skills: Ledgerline, Orderbase"];
    const tie: Tie = { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" } };
    expect(endsNamed(lines, 3, 3, tie, ["Gullwing Ferries"], { note: true })).toBe(true);
    expect(endsNamed(lines, 3, 3, tie, ["Gullwing Ferries"])).toBe(false);

    const parsed = parseNote(
      ["Role: Systems developer", "", "## Systems developer", "", "Skills: Systems developer, Orderbase"].join("\n"),
    );
    expect(parsed.items.filter((i) => i.change.do === "tie").map((i) => i.change)).toEqual([
      { do: "tie", kind: "skill", name: "Orderbase", to: { kind: "role", name: "Systems developer" } },
    ]);
  });
});
