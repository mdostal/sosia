// Reading again (rt-59, PANT-4852, D23): reading a paper a second time never
// brings back what the owner decided, attaches a gained employer to the single
// waiting row that can be meant without losing earlier passages, and tracks
// v1 vs v2 read marks. Made-up Marlo Quill / Gullwing Ferries / Moorhen Press
// papers only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { careerCards } from "../career-cards.ts";
import { makeOwnTwin } from "../first-run.ts";
import { forget } from "../forget.ts";
import { getMeta, openTwin, setMeta } from "../home.ts";
import { readAll } from "../material/read-all.ts";
import { readDocument, readVersion, wasRead } from "../material/suggest.ts";
import { fakeModel } from "../model/fake.ts";
import { listWaiting } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import {
  accept,
  addDocument,
  addOwnFact,
  addTranscript,
  holdRecording,
  listSuggestions,
  refuse,
  sourcesOf,
  suggest,
  suggestIn,
  suggestionBatch,
  write,
  type Change,
  type Suggestion,
  type SuggestionRow,
} from "../record.ts";
import { factIdentities, oneMeant } from "../suggestion-identity.ts";

let root: string;
let home: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-reading-again-"));
  home = path.join(root, "twin");
  makeOwnTwin(home, "Marlo Quill");
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW_1 = "2026-07-01T10:00:00.000Z";
const NOW_2 = "2026-07-02T10:00:00.000Z";
const NOW_3 = "2026-07-03T10:00:00.000Z";

const read = <T,>(work: (db: ReturnType<typeof openTwin>) => T): T => {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
};

const allRows = (): Suggestion[] => read((db) => listSuggestions(db));
const waitingRows = (): Suggestion[] => read((db) => listSuggestions(db, "waiting"));

const paper = (name: string, text: string, now = NOW_1): { id: number; link: string; hash: string } => {
  const doc = addDocument(home, { name, text }, { now });
  const hash = read((db) => (db.prepare("SELECT hash FROM documents WHERE id = ?").get(doc.id) as { hash: string }).hash);
  return { id: doc.id, link: doc.link, hash };
};

const reply = (suggestions: unknown[] = [], ties: unknown[] = []): string => JSON.stringify({ suggestions, ties });

describe("reading again: the eight-case table (D23)", () => {
  const RESUME = [
    "Marlo Quill — Resume",
    "Gullwing Ferries",
    "Systems developer, 2009 to 2012.",
    "Systems developer, Gullwing Ferries, built ferry routing.",
    "Harbour coordinator for seasonal crossings.",
    "Harbour coordinator at Gullwing Ferries.",
    "Developer, 2009, early tools.",
    "Developer, 2014, web publishing.",
    "Developer, Moorhen Press, built print pipelines.",
    "Worked with Gullwing Ferries Holdings on timetable dispatch.",
    "Tide table: made timetables for harbour crossings.",
    "Tide table: wrote the timetables for harbour crossings.",
    "Built dispatch screens with Ledgerline at Gullwing Ferries.",
  ].join("\n");

  const SECOND_PAPER = [
    "Marlo Quill — Notes",
    "Gullwing Ferries",
    "Maintained Ledgerline at Gullwing Ferries for dispatch teams.",
  ].join("\n");

  interface TableCase {
    name: string;
    setup: (docId: number) => void;
    secondAnswer: string;
    secondDoc?: () => number;
    check: (outcome: Awaited<ReturnType<typeof readDocument>>) => void;
  }

  const CASES: TableCase[] = [
    {
      name: "same words again",
      setup: (docId) => {
        expect(
          suggest(
            home,
            {
              source: `sosia:document/${docId}#line=13`,
              change: { do: "fact", kind: "skill", name: "Ledgerline" },
              passage: "Built dispatch screens with Ledgerline at Gullwing Ferries.",
            },
            { now: NOW_1 },
          ),
        ).toBe("added");
      },
      secondAnswer: reply([
        {
          do: "fact",
          kind: "skill",
          name: "Ledgerline",
          passage: "Built dispatch screens with Ledgerline at Gullwing Ferries.",
        },
      ]),
      check: (outcome) => {
        expect(outcome.suggestions).toHaveLength(0);
        expect(outcome.repeats).toBe(1);
        expect(allRows()).toHaveLength(1);
        expect(waitingRows()).toHaveLength(1);
      },
    },
    {
      name: "a waiting row gains its employer, one can be meant",
      setup: (docId) => {
        expect(
          suggest(
            home,
            {
              source: `sosia:document/${docId}#line=3`,
              change: { do: "fact", kind: "role", name: "Systems developer" },
              passage: "Systems developer, 2009 to 2012.",
            },
            { now: NOW_1 },
          ),
        ).toBe("added");
      },
      secondAnswer: reply([
        {
          do: "fact",
          kind: "role",
          name: "Systems developer",
          employer: "Gullwing Ferries",
          passage: "Systems developer, Gullwing Ferries, built ferry routing.",
        },
      ]),
      check: () => {
        const rows = allRows();
        expect(rows).toHaveLength(1);
        expect(rows[0]!.state).toBe("waiting");
        expect(rows[0]!.change).toMatchObject({
          do: "fact",
          kind: "role",
          name: "Systems developer",
          employer: "Gullwing Ferries",
        });
        expect(rows[0]!.sources?.map((s) => s.passage)).toEqual([
          "Systems developer, 2009 to 2012.",
          "Systems developer, Gullwing Ferries, built ferry routing.",
        ]);
      },
    },
    {
      name: "a fact with a yes gains its employer",
      setup: (docId) => {
        expect(
          suggest(
            home,
            {
              source: `sosia:document/${docId}#line=5`,
              change: { do: "fact", kind: "role", name: "Harbour coordinator" },
              passage: "Harbour coordinator for seasonal crossings.",
            },
            { now: NOW_1 },
          ),
        ).toBe("added");
        accept(home, [waitingRows()[0]!.id], { now: NOW_1 });
      },
      secondAnswer: reply([
        {
          do: "fact",
          kind: "role",
          name: "Harbour coordinator",
          employer: "Gullwing Ferries",
          passage: "Harbour coordinator at Gullwing Ferries.",
        },
      ]),
      check: () => {
        const nodes = read((db) =>
          db
            .prepare("SELECT id, confirmation_state FROM career_nodes WHERE kind = 'role' AND name = 'Harbour coordinator' AND invalidated_at IS NULL")
            .all() as Array<{ id: number; confirmation_state: string }>,
        );
        expect(nodes).toHaveLength(1);
        expect(nodes[0]!.confirmation_state).toBe("owner_confirmed");
        expect(waitingRows()).toHaveLength(1);
        const card = read((db) => careerCards(db, { limit: 20 }).cards.find((c) => c.employer === "Gullwing Ferries"));
        expect(card).toBeDefined();
        const line = card!.lines.find((l) => l.kind === "role" && l.name === "Harbour coordinator");
        expect(line).toBeDefined();
        expect(line!.fact).toMatchObject({ id: nodes[0]!.id, confirmed: true });
        expect(line!.ids).toEqual([waitingRows()[0]!.id]);
      },
    },
    {
      name: "two could be meant",
      setup: (docId) => {
        expect(
          suggest(
            home,
            {
              source: `sosia:document/${docId}#line=7`,
              change: { do: "fact", kind: "role", name: "Developer", from: "2009" },
              passage: "Developer, 2009, early tools.",
            },
            { now: NOW_1 },
          ),
        ).toBe("added");
        expect(
          suggest(
            home,
            {
              source: `sosia:document/${docId}#line=8`,
              change: { do: "fact", kind: "role", name: "Developer", from: "2014" },
              passage: "Developer, 2014, web publishing.",
            },
            { now: NOW_1 },
          ),
        ).toBe("added");
      },
      secondAnswer: reply([
        {
          do: "fact",
          kind: "role",
          name: "Developer",
          employer: "Moorhen Press",
          passage: "Developer, Moorhen Press, built print pipelines.",
        },
      ]),
      check: (outcome) => {
        expect(outcome.suggestions).toHaveLength(1);
        const rows = waitingRows();
        expect(rows).toHaveLength(3);
        expect(rows.filter((r) => r.change.do === "fact" && !r.change.employer)).toHaveLength(2);
        expect(rows.filter((r) => r.change.do === "fact" && r.change.employer === "Moorhen Press")).toHaveLength(1);
      },
    },
    {
      name: "a name reworded",
      setup: (docId) => {
        // Employer on file with an alias so the reworded spelling lands on the card as "also written".
        const emp = addOwnFact(home, { do: "fact", kind: "employer", name: "Gullwing Ferries" }, { now: NOW_1 });
        const empId = Number(emp.link.split("/")[1]);
        write(home, (db) => {
          db.prepare("UPDATE career_nodes SET attributes = json_set(attributes, '$.aliases', json(?)) WHERE id = ?").run(
            JSON.stringify(["Gullwing Ferries Holdings"]),
            empId,
          );
        });
        expect(
          suggest(
            home,
            {
              source: `sosia:document/${docId}#line=2`,
              change: { do: "fact", kind: "employer", name: "Gullwing Ferries" },
              passage: "Gullwing Ferries",
            },
            { now: NOW_1 },
          ),
        ).toBe("added");
      },
      secondAnswer: reply([
        {
          do: "fact",
          kind: "employer",
          name: "Gullwing Ferries Holdings",
          passage: "Worked with Gullwing Ferries Holdings on timetable dispatch.",
        },
      ]),
      check: (outcome) => {
        expect(outcome.suggestions).toHaveLength(1);
        const rows = waitingRows();
        expect(rows).toHaveLength(2);
        expect(rows.map((r) => r.change.name)).toEqual(["Gullwing Ferries", "Gullwing Ferries Holdings"]);
        const card = read((db) => careerCards(db, { limit: 20 }).cards.find((c) => c.employer === "Gullwing Ferries"));
        expect(card).toBeDefined();
        expect(card!.spellings).toEqual(["Gullwing Ferries", "Gullwing Ferries Holdings"]);
      },
    },
    {
      name: "a summary reworded after a no",
      setup: (docId) => {
        expect(
          suggest(
            home,
            {
              source: `sosia:document/${docId}#line=11`,
              change: { do: "fact", kind: "project", name: "Tide table", summary: "made timetables" },
              passage: "Tide table: made timetables for harbour crossings.",
            },
            { now: NOW_1 },
          ),
        ).toBe("added");
        refuse(home, [waitingRows()[0]!.id], { now: NOW_1 });
      },
      secondAnswer: reply([
        {
          do: "fact",
          kind: "project",
          name: "Tide table",
          summary: "wrote the timetables",
          passage: "Tide table: wrote the timetables for harbour crossings.",
        },
      ]),
      check: (outcome) => {
        expect(outcome.suggestions).toHaveLength(0);
        expect(waitingRows()).toHaveLength(0);
        expect(allRows()).toHaveLength(1);
        expect(allRows()[0]!.state).toBe("no");
      },
    },
    {
      name: "a tie that waits, or has a yes, met again",
      setup: (docId) => {
        expect(
          suggest(
            home,
            {
              source: `sosia:document/${docId}#line=13`,
              change: {
                do: "tie",
                kind: "skill",
                name: "Ledgerline",
                to: { kind: "employer", name: "Gullwing Ferries" },
              },
              passage: "Built dispatch screens with Ledgerline at Gullwing Ferries.",
            },
            { now: NOW_1 },
          ),
        ).toBe("added");
      },
      secondAnswer: reply(
        [],
        [
          {
            do: "tie",
            kind: "skill",
            name: "Ledgerline",
            to: { kind: "employer", name: "Gullwing Ferries" },
            passage: "Built dispatch screens with Ledgerline at Gullwing Ferries.",
          },
        ],
      ),
      check: (outcome) => {
        expect(outcome.ties).toBe(0);
        expect(outcome.repeats).toBe(1);
        expect(allRows()).toHaveLength(1);
        expect(waitingRows()).toHaveLength(1);
      },
    },
    {
      name: "a refused tie met again, in the same or another paper",
      setup: (docId) => {
        expect(
          suggest(
            home,
            {
              source: `sosia:document/${docId}#line=13`,
              change: {
                do: "tie",
                kind: "skill",
                name: "Ledgerline",
                to: { kind: "employer", name: "Gullwing Ferries" },
              },
              passage: "Built dispatch screens with Ledgerline at Gullwing Ferries.",
            },
            { now: NOW_1 },
          ),
        ).toBe("added");
        refuse(home, [waitingRows()[0]!.id], { now: NOW_1 });
      },
      secondDoc: () => paper("notes.txt", SECOND_PAPER, NOW_2).id,
      secondAnswer: reply(
        [],
        [
          {
            do: "tie",
            kind: "skill",
            name: "Ledgerline",
            to: { kind: "employer", name: "Gullwing Ferries" },
            passage: "Maintained Ledgerline at Gullwing Ferries for dispatch teams.",
          },
        ],
      ),
      check: (outcome) => {
        expect(outcome.ties).toBe(0);
        expect(outcome.repeats).toBe(1);
        expect(waitingRows()).toHaveLength(0);
        expect(allRows()).toHaveLength(1);
        expect(allRows()[0]!.state).toBe("no");
      },
    },
  ];

  it.each(CASES)("$name", async (testCase) => {
    const doc = paper("resume.txt", RESUME, NOW_1);
    testCase.setup(doc.id);
    const targetDocId = testCase.secondDoc ? testCase.secondDoc() : doc.id;
    const outcome = await readDocument(home, targetDocId, fakeModel([testCase.secondAnswer]), { now: NOW_2 });
    testCase.check(outcome);
  });
});

describe("acceptance criteria and edge cases", () => {
  it("keeps the same row, fingerprint, and both passages when a waiting row gains its employer", async () => {
    const text = [
      "Marlo Quill",
      "Systems developer",
      "Systems developer, Gullwing Ferries",
    ].join("\n");
    const doc = paper("resume.txt", text);

    await readDocument(
      home,
      doc.id,
      fakeModel([
        reply([{ do: "fact", kind: "role", name: "Systems developer", passage: "Systems developer" }]),
      ]),
      { now: NOW_1 },
    );

    const before = waitingRows();
    expect(before).toHaveLength(1);
    const originalId = before[0]!.id;
    const originalFingerprint = before[0]!.fingerprint;

    const second = await readDocument(
      home,
      doc.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            passage: "Systems developer, Gullwing Ferries",
          },
        ]),
      ]),
      { now: NOW_2 },
    );

    expect(second.suggestions).toHaveLength(0);
    expect(second.repeats).toBe(1);
    const after = allRows();
    expect(after).toHaveLength(1);
    expect(after[0]!.id).toBe(originalId);
    expect(after[0]!.fingerprint).toBe(originalFingerprint);
    expect(after[0]!.state).toBe("waiting");
    expect(after[0]!.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Systems developer",
      employer: "Gullwing Ferries",
    });
    expect(after[0]!.passage).toBe("Systems developer");
    expect(after[0]!.sources?.map((s) => s.passage)).toEqual([
      "Systems developer",
      "Systems developer, Gullwing Ferries",
    ]);

    // Both passages appear on the Gullwing Ferries job card and are written as evidence on yes.
    const card = read((db) => careerCards(db, { limit: 20 }).cards.find((c) => c.employer === "Gullwing Ferries"));
    expect(card).toBeDefined();
    const roleLine = card!.lines.find((l) => l.kind === "role" && l.name === "Systems developer");
    expect(roleLine!.places.map((p) => p.passage)).toEqual([
      "Systems developer",
      "Systems developer, Gullwing Ferries",
    ]);

    const [accepted] = accept(home, [originalId], { now: NOW_3 });
    const nodeId = Number(accepted!.link.split("/")[1]);
    const passages = read((db) =>
      (
        db
          .prepare("SELECT passage FROM career_evidence WHERE target = ? AND source_kind = 'document' ORDER BY id")
          .all(`node:${nodeId}`) as Array<{ passage: string }>
      ).map((r) => r.passage),
    );
    expect(passages).toEqual(["Systems developer", "Systems developer, Gullwing Ferries"]);
  });

  it("asks with a new row when two waiting Developer rows could be meant, and attaches when dates pick one", async () => {
    const text = [
      "Developer, 2009.",
      "Developer, 2014.",
      "Developer, Moorhen Press.",
      "Developer, Moorhen Press, 2014.",
    ].join("\n");
    const doc = paper("career.txt", text);

    await readDocument(
      home,
      doc.id,
      fakeModel([
        reply([
          { do: "fact", kind: "role", name: "Developer", from: "2009", passage: "Developer, 2009." },
          { do: "fact", kind: "role", name: "Developer", from: "2014", passage: "Developer, 2014." },
        ]),
      ]),
      { now: NOW_1 },
    );
    const beforeIds = waitingRows().map((r) => r.id);
    expect(beforeIds).toHaveLength(2);

    // Reading without dates: both 2009 and 2014 could be meant -> one new row asks.
    const second = await readDocument(
      home,
      doc.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Developer",
            employer: "Moorhen Press",
            passage: "Developer, Moorhen Press.",
          },
        ]),
      ]),
      { now: NOW_2 },
    );
    expect(second.suggestions).toHaveLength(1);
    const afterAmbiguous = waitingRows();
    expect(afterAmbiguous).toHaveLength(3);
    expect(afterAmbiguous.find((r) => r.id === beforeIds[0])!.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Developer",
      from: "2009",
    });
    expect(afterAmbiguous.find((r) => r.id === beforeIds[1])!.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Developer",
      from: "2014",
    });

    // Fresh twin: when dates identify only the 2014 waiting row, it attaches cleanly to the 2014 row.
    const home2 = path.join(root, "twin-dated");
    makeOwnTwin(home2, "Marlo Quill");
    const doc2 = addDocument(home2, { name: "career.txt", text }, { now: NOW_1 });
    await readDocument(
      home2,
      doc2.id,
      fakeModel([
        reply([
          { do: "fact", kind: "role", name: "Developer", from: "2009", passage: "Developer, 2009." },
          { do: "fact", kind: "role", name: "Developer", from: "2014", passage: "Developer, 2014." },
        ]),
      ]),
      { now: NOW_1 },
    );
    const db2 = openTwin(home2);
    const row2014Before = listSuggestions(db2, "waiting").find((r) => r.change.do === "fact" && r.change.from === "2014")!;
    db2.close();

    await readDocument(
      home2,
      doc2.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Developer",
            employer: "Moorhen Press",
            from: "2014",
            passage: "Developer, Moorhen Press, 2014.",
          },
        ]),
      ]),
      { now: NOW_2 },
    );
    const db2After = openTwin(home2);
    const rows2After = listSuggestions(db2After, "waiting");
    db2After.close();
    expect(rows2After).toHaveLength(2);
    const row2014After = rows2After.find((r) => r.id === row2014Before.id)!;
    expect(row2014After.fingerprint).toBe(row2014Before.fingerprint);
    expect(row2014After.change).toMatchObject({
      name: "Developer",
      employer: "Moorhen Press",
      from: "2014",
    });
  });

  it("keeps a reworded summary refused after a no, both when unconfirmed and when the fact is confirmed on file", () => {
    const text = [
      "Tide table: made timetables.",
      "Tide table: wrote the timetables.",
      "Harbour log: kept berth records.",
      "Harbour log: maintained berth logs.",
    ].join("\n");
    const doc = paper("projects.txt", text);

    // Unconfirmed fact refused
    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=1`,
          change: { do: "fact", kind: "project", name: "Tide table", summary: "made timetables" },
          passage: "Tide table: made timetables.",
        },
        { now: NOW_1 },
      ),
    ).toBe("added");
    refuse(home, [waitingRows()[0]!.id], { now: NOW_1 });

    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=1`,
          change: { do: "fact", kind: "project", name: "Tide table", summary: "wrote the timetables" },
          passage: "Tide table: made timetables.",
        },
        { now: NOW_2 },
      ),
    ).toBe("seen");
    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=2`,
          change: { do: "fact", kind: "project", name: "Tide table", summary: "wrote the timetables" },
          passage: "Tide table: wrote the timetables.",
        },
        { now: NOW_2 },
      ),
    ).toBe("seen");
    expect(waitingRows()).toHaveLength(0);

    // Confirmed fact on file, source suggestion refused -> reworded summary from same source or paper stays refused
    addOwnFact(home, { do: "fact", kind: "project", name: "Harbour log" }, { now: NOW_1 });
    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=3`,
          change: { do: "fact", kind: "project", name: "Harbour log", summary: "kept berth records" },
          passage: "Harbour log: kept berth records.",
        },
        { now: NOW_1 },
      ),
    ).toBe("added");
    refuse(home, [waitingRows()[0]!.id], { now: NOW_1 });

    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=3`,
          change: { do: "fact", kind: "project", name: "Harbour log", summary: "maintained berth logs" },
          passage: "Harbour log: kept berth records.",
        },
        { now: NOW_2 },
      ),
    ).toBe("seen");
    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=4`,
          change: { do: "fact", kind: "project", name: "Harbour log", summary: "maintained berth logs" },
          passage: "Harbour log: maintained berth logs.",
        },
        { now: NOW_2 },
      ),
    ).toBe("seen");
    expect(waitingRows()).toHaveLength(0);
  });

  it("treats a tie with a yes met again as seen, and keeps a refused tie out in both same and another paper", async () => {
    const text1 = "Gullwing Ferries\nBuilt timetable screens on Ledgerline.\nRan ferry alerts on Beaconlog.";
    const text2 = "Gullwing Ferries\nUsed Beaconlog for harbour alerts.";
    const doc1 = paper("resume.txt", text1);
    const doc2 = paper("notes.txt", text2);

    addOwnFact(home, { do: "fact", kind: "employer", name: "Gullwing Ferries" }, { now: NOW_1 });
    addOwnFact(home, { do: "fact", kind: "skill", name: "Ledgerline" }, { now: NOW_1 });

    // Tie with a yes met again
    await readDocument(
      home,
      doc1.id,
      fakeModel([
        reply(
          [],
          [
            {
              do: "tie",
              kind: "skill",
              name: "Ledgerline",
              to: { kind: "employer", name: "Gullwing Ferries" },
              passage: "Built timetable screens on Ledgerline.",
            },
            {
              do: "tie",
              kind: "skill",
              name: "Beaconlog",
              to: { kind: "employer", name: "Gullwing Ferries" },
              passage: "Ran ferry alerts on Beaconlog.",
            },
          ],
        ),
      ]),
      { now: NOW_1 },
    );
    const ledgerTie = waitingRows().find((r) => r.change.do === "tie" && r.change.name === "Ledgerline")!;
    const beaconTie = waitingRows().find((r) => r.change.do === "tie" && r.change.name === "Beaconlog")!;
    accept(home, [ledgerTie.id], { now: NOW_1 });
    refuse(home, [beaconTie.id], { now: NOW_1 });

    // Read same paper again: accepted tie is seen, refused tie stays refused.
    const sameAgain = await readDocument(
      home,
      doc1.id,
      fakeModel([
        reply(
          [],
          [
            {
              do: "tie",
              kind: "skill",
              name: "Ledgerline",
              to: { kind: "employer", name: "Gullwing Ferries" },
              passage: "Built timetable screens on Ledgerline.",
            },
            {
              do: "tie",
              kind: "skill",
              name: "Beaconlog",
              to: { kind: "employer", name: "Gullwing Ferries" },
              passage: "Ran ferry alerts on Beaconlog.",
            },
          ],
        ),
      ]),
      { now: NOW_2 },
    );
    expect(sameAgain.ties).toBe(0);
    expect(sameAgain.repeats).toBe(2);
    expect(waitingRows()).toHaveLength(0);

    // Read second paper with refused tie: still no, no row.
    const otherPaper = await readDocument(
      home,
      doc2.id,
      fakeModel([
        reply(
          [],
          [
            {
              do: "tie",
              kind: "skill",
              name: "Beaconlog",
              to: { kind: "employer", name: "Gullwing Ferries" },
              passage: "Used Beaconlog for harbour alerts.",
            },
          ],
        ),
      ]),
      { now: NOW_3 },
    );
    expect(otherPaper.ties).toBe(0);
    expect(otherPaper.repeats).toBe(1);
    expect(waitingRows()).toHaveLength(0);
  });

  it("distinguishes v1, v2, and unread marks with readVersion, does not auto-reread v1, and deletes either form on forget", async () => {
    const docV1 = paper("old-resume.txt", "Marlo Quill worked at Gullwing Ferries.");
    const docV2 = paper("new-resume.txt", "Marlo Quill worked at Moorhen Press.");

    // Unread -> null, wasRead false
    expect(read((db) => readVersion(db, docV1.hash))).toBeNull();
    expect(read((db) => wasRead(db, docV1.hash))).toBe(false);

    // Simulate a version 1 plain-date mark on docV1
    write(home, (db) => {
      setMeta(db, `read-by-model:${docV1.hash}`, "2026-06-01T08:00:00.000Z");
    });
    expect(read((db) => wasRead(db, docV1.hash))).toBe(true);
    expect(read((db) => readVersion(db, docV1.hash))).toBe(1);

    // readAll does NOT auto-reread a v1-marked paper
    const autoModel = fakeModel([reply([])]);
    const report = await readAll(home, autoModel, { now: NOW_1 });
    expect(report.read).toBe(1); // Only docV2
    expect(report.passedOver.readBefore).toBe(1); // docV1 passed over
    expect(read((db) => readVersion(db, docV1.hash))).toBe(1);
    expect(read((db) => readVersion(db, docV2.hash))).toBe(2);
    expect(read((db) => wasRead(db, docV2.hash))).toBe(true);

    // Forgetting a v1-marked paper removes its mark
    const docV1Forget = paper("v1-forget.txt", "Marlo Quill built coastal charts.");
    write(home, (db) => {
      setMeta(db, `read-by-model:${docV1Forget.hash}`, "2026-06-01T08:00:00.000Z");
    });
    expect(read((db) => readVersion(db, docV1Forget.hash))).toBe(1);
    forget(home, docV1Forget.link, { now: NOW_2 });
    expect(read((db) => getMeta(db, `read-by-model:${docV1Forget.hash}`))).toBeNull();
    expect(read((db) => wasRead(db, docV1Forget.hash))).toBe(false);
    expect(read((db) => readVersion(db, docV1Forget.hash))).toBeNull();

    // Explicit readDocument on docV1 upgrades its mark to v2
    await readDocument(home, docV1.id, fakeModel([reply([])]), { now: NOW_2 });
    expect(read((db) => wasRead(db, docV1.hash))).toBe(true);
    expect(read((db) => readVersion(db, docV1.hash))).toBe(2);

    // Forgetting a v2-marked paper removes its mark
    forget(home, docV1.link, { now: NOW_3 });
    expect(read((db) => getMeta(db, `read-by-model:${docV1.hash}`))).toBeNull();
    expect(read((db) => wasRead(db, docV1.hash))).toBe(false);
    expect(read((db) => readVersion(db, docV1.hash))).toBeNull();
  });

  it("is stable when reading the same paper three times in different orders", async () => {
    const text = [
      "Marlo Quill",
      "Gullwing Ferries",
      "Systems developer at the harbour.",
      "Systems developer, Gullwing Ferries, timetable systems.",
      "Tide table: made timetables.",
      "Tide table: wrote the timetables.",
      "Used Ledgerline at Gullwing Ferries.",
    ].join("\n");
    const doc = paper("resume.txt", text);

    // Reading 1: Systems developer without employer, Tide table, Ledgerline tie
    await readDocument(
      home,
      doc.id,
      fakeModel([
        reply(
          [
            { do: "fact", kind: "role", name: "Systems developer", passage: "Systems developer at the harbour." },
            { do: "fact", kind: "project", name: "Tide table", summary: "made timetables", passage: "Tide table: made timetables." },
          ],
          [
            {
              do: "tie",
              kind: "skill",
              name: "Ledgerline",
              to: { kind: "employer", name: "Gullwing Ferries" },
              passage: "Used Ledgerline at Gullwing Ferries.",
            },
          ],
        ),
      ]),
      { now: NOW_1 },
    );

    const tideRow = waitingRows().find((r) => r.change.name === "Tide table")!;
    const devRowBefore = waitingRows().find((r) => r.change.name === "Systems developer")!;
    refuse(home, [tideRow.id], { now: NOW_1 });

    // Reading 2: reversed order — Tide table reworded, Ledgerline tie again, Systems developer gains employer
    await readDocument(
      home,
      doc.id,
      fakeModel([
        reply(
          [
            { do: "fact", kind: "project", name: "Tide table", summary: "wrote the timetables", passage: "Tide table: wrote the timetables." },
            { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", passage: "Systems developer, Gullwing Ferries, timetable systems." },
          ],
          [
            {
              do: "tie",
              kind: "skill",
              name: "Ledgerline",
              to: { kind: "employer", name: "Gullwing Ferries" },
              passage: "Used Ledgerline at Gullwing Ferries.",
            },
          ],
        ),
      ]),
      { now: NOW_2 },
    );

    const afterSecond = allRows();
    expect(afterSecond).toHaveLength(3);
    const devAfterSecond = afterSecond.find((r) => r.id === devRowBefore.id)!;
    expect(devAfterSecond.fingerprint).toBe(devRowBefore.fingerprint);
    expect(devAfterSecond.change).toMatchObject({ name: "Systems developer", employer: "Gullwing Ferries" });
    expect(devAfterSecond.sources?.map((s) => s.passage)).toEqual([
      "Systems developer at the harbour.",
      "Systems developer, Gullwing Ferries, timetable systems.",
    ]);

    // Reading 3: different order again, including the earlier employer-less Systems developer form -> nothing new
    const third = await readDocument(
      home,
      doc.id,
      fakeModel([
        reply(
          [
            { do: "fact", kind: "role", name: "Systems developer", passage: "Systems developer at the harbour." },
            { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", passage: "Systems developer, Gullwing Ferries, timetable systems." },
            { do: "fact", kind: "project", name: "Tide table", summary: "wrote the timetables", passage: "Tide table: wrote the timetables." },
          ],
          [
            {
              do: "tie",
              kind: "skill",
              name: "Ledgerline",
              to: { kind: "employer", name: "Gullwing Ferries" },
              passage: "Used Ledgerline at Gullwing Ferries.",
            },
          ],
        ),
      ]),
      { now: NOW_3 },
    );

    expect(third.suggestions).toHaveLength(0);
    expect(third.ties).toBe(0);
    expect(allRows()).toEqual(afterSecond);
  });

  it("never overwrites the owner's edited words when a waiting row or confirmed fact gains its employer", async () => {
    const text = [
      "Systems developer, 2009 to 2012.",
      "Systems developer, Gullwing Ferries, 2009 to 2012, built ferry schedules.",
      "Harbour coordinator, 2013 to 2015.",
      "Harbour coordinator at Moorhen Press, 2013 to 2015, ran dispatch.",
    ].join("\n");
    const doc = paper("resume.txt", text);

    // 1) Owner-edited waiting row
    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=1`,
          change: {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            summary: "Original reading summary",
            from: "2009",
            to: "2012",
          },
          passage: "Systems developer, 2009 to 2012.",
        },
        { now: NOW_1 },
      ),
    ).toBe("added");
    const editedRow = waitingRows()[0]!;
    // Simulate owner's edited wording on the waiting row
    const ownerWorded: Change = {
      do: "fact",
      kind: "role",
      name: "Systems developer",
      summary: "Owner's own description of timetable work",
      from: "2009-04",
      to: "2012-08",
    };
    write(home, (db) => {
      db.prepare("UPDATE suggestions SET what = ? WHERE id = ?").run(JSON.stringify(ownerWorded), editedRow.id);
    });

    await readDocument(
      home,
      doc.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            summary: "Model's replacement summary",
            from: "2009",
            to: "2012",
            passage: "Systems developer, Gullwing Ferries, 2009 to 2012, built ferry schedules.",
          },
        ]),
      ]),
      { now: NOW_2 },
    );

    const updated = allRows().find((r) => r.id === editedRow.id)!;
    expect(updated.fingerprint).toBe(editedRow.fingerprint);
    expect(updated.change).toEqual({
      ...ownerWorded,
      employer: "Gullwing Ferries",
    });
    expect(updated.sources?.map((s) => s.passage)).toEqual([
      "Systems developer, 2009 to 2012.",
      "Systems developer, Gullwing Ferries, 2009 to 2012, built ferry schedules.",
    ]);

    // 2) Owner-edited confirmed fact
    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=3`,
          change: { do: "fact", kind: "role", name: "Harbour coordinator", from: "2013", to: "2015" },
          passage: "Harbour coordinator, 2013 to 2015.",
        },
        { now: NOW_1 },
      ),
    ).toBe("added");
    const coordId = waitingRows().find((r) => r.change.name === "Harbour coordinator")!.id;
    const [coordYes] = accept(home, [coordId], {
      change: {
        do: "fact",
        kind: "role",
        name: "Harbour coordinator",
        summary: "Owner's edited summary on confirmed role",
        from: "2013-02",
        to: "2015-11",
      },
      now: NOW_1,
    });
    const coordNodeId = Number(coordYes!.link.split("/")[1]);

    await readDocument(
      home,
      doc.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Harbour coordinator",
            employer: "Moorhen Press",
            summary: "Model's competing summary",
            from: "2013",
            to: "2015",
            passage: "Harbour coordinator at Moorhen Press, 2013 to 2015, ran dispatch.",
          },
        ]),
      ]),
      { now: NOW_2 },
    );
    const waitingCoord = waitingRows().find((r) => r.change.name === "Harbour coordinator")!;
    accept(home, [waitingCoord.id], { now: NOW_3 });

    const finalNode = read((db) =>
      db.prepare("SELECT name, summary, valid_from, valid_to FROM career_nodes WHERE id = ?").get(coordNodeId),
    );
    expect(finalNode).toEqual({
      name: "Harbour coordinator",
      summary: "Owner's edited summary on confirmed role",
      valid_from: "2013-02",
      valid_to: "2015-11",
    });
  });

  it("keeps a held waiting row held, untouched, and never leaked or merged with an unheld reading", async () => {
    const HELD_MARKER = "zqheldharbour991";
    const heldDoc = paper("draft-resume.txt", `Systems developer working on ${HELD_MARKER}.`);
    const openDoc = paper("public-resume.txt", "Systems developer, Gullwing Ferries.");

    expect(
      suggest(
        home,
        {
          source: `${heldDoc.link}#line=1`,
          change: { do: "fact", kind: "role", name: "Systems developer" },
          passage: `Systems developer working on ${HELD_MARKER}.`,
        },
        { now: NOW_1 },
      ),
    ).toBe("added");
    const heldRowBefore = waitingRows()[0]!;
    holdPaper(home, heldDoc.id);

    // Reading an unheld paper with the employer must NOT merge into the held row or leak its existence.
    const outcome = await readDocument(
      home,
      openDoc.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            passage: "Systems developer, Gullwing Ferries.",
          },
        ]),
      ]),
      { now: NOW_2 },
    );
    expect(outcome.suggestions).toHaveLength(1);

    const rows = allRows();
    expect(rows).toHaveLength(2);
    const heldRowAfter = rows.find((r) => r.id === heldRowBefore.id)!;
    const openRow = rows.find((r) => r.id !== heldRowBefore.id)!;
    expect(heldRowAfter.change).toEqual({ do: "fact", kind: "role", name: "Systems developer" });
    expect(heldRowAfter.sources).toBeUndefined();
    expect(heldRowAfter.fingerprint).toBe(heldRowBefore.fingerprint);
    expect(openRow.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Systems developer",
      employer: "Gullwing Ferries",
    });

    // Held marker must not leak into careerCards or listWaiting.
    const cardsJson = JSON.stringify(read((db) => careerCards(db, { limit: 20 })));
    const waitingJson = JSON.stringify(read((db) => listWaiting(db)));
    expect(cardsJson).not.toContain(HELD_MARKER);
    expect(waitingJson).not.toContain(HELD_MARKER);

    // Releasing the held paper still shows its original intact row on its job card.
    releasePaper(home, heldDoc.id);
    expect(JSON.stringify(read((db) => careerCards(db, { limit: 20 })))).toContain(HELD_MARKER);
  });

  it("does not let a held waiting row create false ambiguity for an unheld waiting row", async () => {
    const heldDoc = paper("draft-notes.txt", "Developer, 2009, harbour notes.");
    const openDoc1 = paper("open-1.txt", "Developer, 2014, web tools.");
    const openDoc2 = paper("open-2.txt", "Developer, Moorhen Press.");

    suggest(
      home,
      {
        source: `${heldDoc.link}#line=1`,
        change: { do: "fact", kind: "role", name: "Developer", from: "2009" },
        passage: "Developer, 2009, harbour notes.",
      },
      { now: NOW_1 },
    );
    const heldRowId = waitingRows()[0]!.id;
    holdPaper(home, heldDoc.id);

    suggest(
      home,
      {
        source: `${openDoc1.link}#line=1`,
        change: { do: "fact", kind: "role", name: "Developer", from: "2014" },
        passage: "Developer, 2014, web tools.",
      },
      { now: NOW_1 },
    );
    const openRowId = waitingRows().find((r) => r.id !== heldRowId)!.id;

    // Only openRowId is visible, so Moorhen Press attaches to openRowId and never touches heldRowId.
    await readDocument(
      home,
      openDoc2.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Developer",
            employer: "Moorhen Press",
            passage: "Developer, Moorhen Press.",
          },
        ]),
      ]),
      { now: NOW_2 },
    );

    const rows = allRows();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === heldRowId)!.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Developer",
      from: "2009",
    });
    expect(rows.find((r) => r.id === openRowId)!.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Developer",
      employer: "Moorhen Press",
      from: "2014",
    });
  });

  it("oneMeant picks only a single compatible waiting scoped row and returns null on doubt", () => {
    const facts = read((db) => factIdentities(db));
    const single = [{ row: 1, change: { do: "fact", kind: "project", name: "Tide table" } as Change }];
    expect(
      oneMeant({ do: "fact", kind: "project", name: "Tide table", employer: "Gullwing Ferries" }, single, facts)?.row,
    ).toBe(1);

    // Non-scoped kind -> null
    expect(
      oneMeant(
        { do: "fact", kind: "skill", name: "Ledgerline", employer: "Gullwing Ferries" },
        [{ row: 1, change: { do: "fact", kind: "skill", name: "Ledgerline" } }],
        facts,
      ),
    ).toBeNull();

    // Conflicting start years -> null (never joins two jobs of one title)
    expect(
      oneMeant(
        { do: "fact", kind: "role", name: "Developer", employer: "Moorhen Press", from: "2014" },
        [{ row: 1, change: { do: "fact", kind: "role", name: "Developer", from: "2009" } }],
        facts,
      ),
    ).toBeNull();

    // Two undated-employer waiting rows with different starts + undated incoming -> null
    expect(
      oneMeant(
        { do: "fact", kind: "role", name: "Developer", employer: "Moorhen Press" },
        [
          { row: 1, change: { do: "fact", kind: "role", name: "Developer", from: "2009" } },
          { row: 2, change: { do: "fact", kind: "role", name: "Developer", from: "2014" } },
        ],
        facts,
      ),
    ).toBeNull();
  });

  it("updates sources[0].change on same-passage employer gain so refusals block repeats and owner edits stay intact", async () => {
    const line = "Systems developer, Gullwing Ferries, 2009 to 2012.";
    const doc1 = paper("resume.txt", `${line}\nSystems developer, 2009 to 2012, dispatch systems.`);
    const doc2 = paper("other-cv.txt", "Systems developer at Gullwing Ferries.");

    // Reading 1: no employer on line 1
    await readDocument(
      home,
      doc1.id,
      fakeModel([
        reply([{ do: "fact", kind: "role", name: "Systems developer", summary: "Initial summary", passage: line }]),
      ]),
      { now: NOW_1 },
    );
    const row1 = waitingRows()[0]!;
    const originalPrint = row1.fingerprint;
    const originalPlace = row1.place;

    // Owner edits summary before Reading 2
    const ownerEdited: Change = {
      do: "fact",
      kind: "role",
      name: "Systems developer",
      summary: "Owner edited wording",
    };
    write(home, (db) => {
      db.prepare("UPDATE suggestions SET what = ? WHERE id = ?").run(JSON.stringify(ownerEdited), row1.id);
    });

    // Reading 2: exact same (source, passage) now extracts employer (and tries a new summary)
    const second = await readDocument(
      home,
      doc1.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            summary: "Model replacement summary",
            passage: line,
          },
        ]),
      ]),
      { now: NOW_2 },
    );
    expect(second.suggestions).toHaveLength(0);
    expect(second.repeats).toBe(1);

    const updatedRaw = read((db) => db.prepare("SELECT * FROM suggestions WHERE id = ?").get(row1.id) as SuggestionRow);
    expect(updatedRaw.fingerprint).toBe(originalPrint);
    const updatedSources = sourcesOf(updatedRaw);
    expect(updatedSources).toHaveLength(1);
    expect(updatedSources[0]!.place).toBe(originalPlace);
    expect(updatedSources[0]!.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Systems developer",
      summary: "Owner edited wording",
      employer: "Gullwing Ferries",
    });

    // Reading 3 repeating the older employer-less form (same passage or another line) stays seen
    const third = await readDocument(
      home,
      doc1.id,
      fakeModel([
        reply([
          { do: "fact", kind: "role", name: "Systems developer", passage: line },
          { do: "fact", kind: "role", name: "Systems developer", passage: "Systems developer, 2009 to 2012, dispatch systems." },
        ]),
      ]),
      { now: NOW_2 },
    );
    expect(third.suggestions).toHaveLength(0);
    expect(third.repeats).toBe(2);
    expect(waitingRows()).toHaveLength(1);

    // Refusing the updated row records the employer, so another paper cannot bring it back
    refuse(home, [row1.id], { now: NOW_2 });
    const fromOther = await readDocument(
      home,
      doc2.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            passage: "Systems developer at Gullwing Ferries.",
          },
        ]),
      ]),
      { now: NOW_3 },
    );
    expect(fromOther.suggestions).toHaveLength(0);
    expect(fromOther.repeats).toBe(1);
    expect(waitingRows()).toHaveLength(0);
  });

  it("copies document evidence onto role_at edge and proposed employer when accepting a same-passage employer gain", async () => {
    const line = "Systems developer, Gullwing Ferries, 2009 to 2012.";
    const doc = paper("resume.txt", line);

    // Reading 1: no employer
    await readDocument(
      home,
      doc.id,
      fakeModel([reply([{ do: "fact", kind: "role", name: "Systems developer", passage: line }])]),
      { now: NOW_1 },
    );
    const row1 = waitingRows()[0]!;

    // Reading 2: exact same (source, passage) gains employer
    await readDocument(
      home,
      doc.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            passage: line,
          },
        ]),
      ]),
      { now: NOW_2 },
    );

    const [accepted] = accept(home, [row1.id], { now: NOW_3 });
    const roleId = Number(accepted!.link.split("/")[1]);

    const evidence = read((db) => {
      const employer = db
        .prepare("SELECT id, confirmation_state FROM career_nodes WHERE kind = 'employer' AND name = 'Gullwing Ferries' AND invalidated_at IS NULL")
        .get() as { id: number; confirmation_state: string } | undefined;
      const edge = employer
        ? (db
            .prepare("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'role_at' AND invalidated_at IS NULL")
            .get(roleId, employer.id) as { id: number } | undefined)
        : undefined;
      const edgePassages = edge
        ? (
            db
              .prepare("SELECT passage FROM career_evidence WHERE target = ? AND source_kind = 'document' ORDER BY id")
              .all(`edge:${edge.id}`) as Array<{ passage: string }>
          ).map((r) => r.passage)
        : [];
      const employerPassages = employer
        ? (
            db
              .prepare("SELECT passage FROM career_evidence WHERE target = ? AND source_kind = 'document' ORDER BY id")
              .all(`node:${employer.id}`) as Array<{ passage: string }>
          ).map((r) => r.passage)
        : [];
      return { employer, edge, edgePassages, employerPassages };
    });

    expect(evidence.employer).toMatchObject({ confirmation_state: "proposed" });
    expect(evidence.edge).toBeDefined();
    expect(evidence.edgePassages).toEqual([line]);
    expect(evidence.employerPassages).toEqual([line]);
  });

  it("does not let a held cross-source employer suppress re-reading an unheld paper", async () => {
    const doc1 = paper("cv-1.txt", "Systems developer, 2009.\nSystems developer at Gullwing Ferries.");
    const doc2 = paper("cv-2.txt", "Systems developer, Gullwing Ferries, dispatch tools.");

    // doc1 creates waiting row without employer; doc2 attaches Gullwing Ferries via oneMeant
    expect(
      suggest(
        home,
        {
          source: `${doc1.link}#line=1`,
          change: { do: "fact", kind: "role", name: "Systems developer" },
          passage: "Systems developer, 2009.",
        },
        { now: NOW_1 },
      ),
    ).toBe("added");
    expect(
      suggest(
        home,
        {
          source: `${doc2.link}#line=1`,
          change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries" },
          passage: "Systems developer, Gullwing Ferries, dispatch tools.",
        },
        { now: NOW_1 },
      ),
    ).toBe("seen");
    expect(waitingRows()).toHaveLength(1);

    // Hold doc2: careerCards hides doc2's employer
    holdPaper(home, doc2.id);
    expect(read((db) => careerCards(db, { limit: 20 }).cards.find((c) => c.employer === "Gullwing Ferries"))).toBeUndefined();

    // Re-read unheld doc1 which itself extracts Gullwing Ferries: MUST NOT be skipped
    const outcome = await readDocument(
      home,
      doc1.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            passage: "Systems developer at Gullwing Ferries.",
          },
        ]),
      ]),
      { now: NOW_2 },
    );
    expect(outcome.suggestions).toHaveLength(1);
    expect(outcome.repeats).toBe(0);

    const card = read((db) => careerCards(db, { limit: 20 }).cards.find((c) => c.employer === "Gullwing Ferries"));
    expect(card).toBeDefined();
    expect(card!.lines.find((l) => l.kind === "role" && l.name === "Systems developer")).toBeDefined();
    // doc2 remains held and never leaks onto the card
    expect(JSON.stringify(card)).not.toContain("dispatch tools");
  });

  it("does not swallow a held source's unseen employer claim after partial refusal and release", async () => {
    const doc1 = paper("cv-1.txt", "Systems developer, 2009.");
    const doc2 = paper("cv-2.txt", "Systems developer, Gullwing Ferries.");

    // doc1 creates waiting row; doc2 attaches Gullwing Ferries onto row 1
    expect(
      suggest(
        home,
        {
          source: `${doc1.link}#line=1`,
          change: { do: "fact", kind: "role", name: "Systems developer" },
          passage: "Systems developer, 2009.",
        },
        { now: NOW_1 },
      ),
    ).toBe("added");
    expect(
      suggest(
        home,
        {
          source: `${doc2.link}#line=1`,
          change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries" },
          passage: "Systems developer, Gullwing Ferries.",
        },
        { now: NOW_1 },
      ),
    ).toBe("seen");
    const mergedRow = waitingRows()[0]!;

    // Hold doc2 and refuse what the owner can see (doc1's employer-less claim only)
    holdPaper(home, doc2.id);
    refuse(home, [mergedRow.id], { now: NOW_2 });
    const undoRaw = read((db) => (db.prepare("SELECT undo FROM suggestions WHERE id = ?").get(mergedRow.id) as { undo: string }).undo);
    expect(undoRaw).not.toContain("Gullwing Ferries");

    // doc1's refused employer-less claim stays refused (even reworded)
    expect(
      suggest(
        home,
        {
          source: `${doc1.link}#line=1`,
          change: { do: "fact", kind: "role", name: "Systems developer", summary: "Reworded summary" },
          passage: "Systems developer, 2009.",
        },
        { now: NOW_2 },
      ),
    ).toBe("seen");

    // Release doc2: doc2's unseen employer claim must NOT be swallowed as "seen" (both via readDocument and direct suggest)
    releasePaper(home, doc2.id);
    const reread = await readDocument(
      home,
      doc2.id,
      fakeModel([
        reply([
          {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            passage: "Systems developer, Gullwing Ferries.",
          },
        ]),
      ]),
      { now: NOW_3 },
    );
    expect(reread.suggestions).toHaveLength(1);
    expect(reread.repeats).toBe(0);
    const open = waitingRows();
    expect(open).toHaveLength(1);
    expect(open[0]!.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Systems developer",
      employer: "Gullwing Ferries",
    });

    // Also verify direct suggest() path on a fresh twin
    const home2 = path.join(root, "twin-partial-refusal-direct");
    makeOwnTwin(home2, "Marlo Quill");
    const d1 = addDocument(home2, { name: "cv-1.txt", text: "Systems developer, 2009." }, { now: NOW_1 });
    const d2 = addDocument(home2, { name: "cv-2.txt", text: "Systems developer, Gullwing Ferries." }, { now: NOW_1 });
    expect(
      suggest(
        home2,
        { source: `${d1.link}#line=1`, change: { do: "fact", kind: "role", name: "Systems developer" }, passage: "Systems developer, 2009." },
        { now: NOW_1 },
      ),
    ).toBe("added");
    expect(
      suggest(
        home2,
        {
          source: `${d2.link}#line=1`,
          change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries" },
          passage: "Systems developer, Gullwing Ferries.",
        },
        { now: NOW_1 },
      ),
    ).toBe("seen");
    const db2 = openTwin(home2);
    const id2 = listSuggestions(db2, "waiting")[0]!.id;
    db2.close();
    holdPaper(home2, d2.id);
    refuse(home2, [id2], { now: NOW_2 });
    releasePaper(home2, d2.id);
    expect(
      suggest(
        home2,
        {
          source: `${d2.link}#line=1`,
          change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries" },
          passage: "Systems developer, Gullwing Ferries.",
        },
        { now: NOW_3 },
      ),
    ).toBe("added");
  });

  it("never mutates an unheld waiting row in-place when an incoming held recording or source adds an employer", () => {
    const SECRET_EMPLOYER = "SecretFerryCorp";
    const doc = paper("open-cv.txt", "Systems developer, 2009 to 2012.");
    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=1`,
          change: { do: "fact", kind: "role", name: "Systems developer" },
          passage: "Systems developer, 2009 to 2012.",
        },
        { now: NOW_1 },
      ),
    ).toBe("added");
    const openBefore = waitingRows()[0]!;

    // Held recording suggested by bare link `sosia:recording/<id>`
    const rec = addTranscript(
      home,
      { name: "private-call.txt", text: `Marlo Quill: I worked as Systems developer at ${SECRET_EMPLOYER}.`, date: "2026-07-01" },
      { now: NOW_1 },
    ) as { id: number; link: string };
    holdRecording(home, rec.id);

    expect(
      suggest(
        home,
        {
          source: rec.link,
          change: { do: "fact", kind: "role", name: "Systems developer", employer: SECRET_EMPLOYER },
          passage: `I worked as Systems developer at ${SECRET_EMPLOYER}.`,
        },
        { now: NOW_2 },
      ),
    ).toBe("added");

    const openAfter = allRows().find((r) => r.id === openBefore.id)!;
    expect(openAfter.change).toEqual({ do: "fact", kind: "role", name: "Systems developer" });
    expect(openAfter.sources).toBeUndefined();
    expect(openAfter.fingerprint).toBe(openBefore.fingerprint);

    const cardsJson = JSON.stringify(read((db) => careerCards(db, { limit: 20 })));
    const waitingJson = JSON.stringify(read((db) => listWaiting(db)));
    expect(cardsJson).not.toContain(SECRET_EMPLOYER);
    expect(waitingJson).not.toContain(SECRET_EMPLOYER);
  });
});

describe("cross-PR integration regressions (rt-59 × rt-68, train/7)", () => {
  it("Finding 2: sameFactExceptSummary matches glued ↔ split roles when an owner-confirmed role is on file (whole: false)", () => {
    // Owner-confirmed role already on file -> refusing a suggestion stores whole: false
    addOwnFact(home, { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2020" }, { now: NOW_1 });

    const doc = paper(
      "linkedin-export.txt",
      "Systems developer at Gullwing Ferries (2020) — old wording.\nSystems developer, Gullwing Ferries (2020) — reworded summary.",
    );
    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=1`,
          change: {
            do: "fact",
            kind: "role",
            name: "Systems developer at Gullwing Ferries",
            from: "2020",
            summary: "Old glued wording.",
          },
          passage: "Systems developer at Gullwing Ferries (2020) — old wording.",
        },
        { now: NOW_1 },
      ),
    ).toBe("added");

    const refusedId = waitingRows()[0]!.id;
    refuse(home, [refusedId], { now: NOW_2 });

    // Re-reading the same document as a split role (same or reworded summary) returns "seen" instead of "added".
    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=2`,
          change: {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            from: "2020",
            summary: "Reworded split summary.",
          },
          passage: "Systems developer, Gullwing Ferries (2020) — reworded summary.",
        },
        { now: NOW_3 },
      ),
    ).toBe("seen");
    expect(waitingRows()).toEqual([]);

    // Exact date comparison is still preserved: a more precise date is not swallowed by a year-only refusal.
    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=2`,
          change: {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            from: "2020-04",
            summary: "Reworded split summary.",
          },
          passage: "Systems developer, Gullwing Ferries (2020) — reworded summary.",
        },
        { now: NOW_3 },
      ),
    ).toBe("added");

    // Reverse direction: refuse split role from doc2 -> re-reading doc2 as glued role returns "seen".
    const doc2 = paper(
      "profile-v2.txt",
      "Gullwing Ferries — Systems developer (2020).\nSystems developer at Gullwing Ferries (2020).",
    );
    expect(
      suggest(
        home,
        {
          source: `${doc2.link}#line=1`,
          change: {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            from: "2020",
            summary: "Split summary.",
          },
          passage: "Gullwing Ferries — Systems developer (2020).",
        },
        { now: NOW_1 },
      ),
    ).toBe("added");
    const splitRefusedId = waitingRows().find((r) => r.source === `${doc2.link}#line=1`)!.id;
    refuse(home, [splitRefusedId], { now: NOW_2 });

    expect(
      suggest(
        home,
        {
          source: `${doc2.link}#line=2`,
          change: {
            do: "fact",
            kind: "role",
            name: "Systems developer at Gullwing Ferries",
            from: "2020",
            summary: "Different glued summary.",
          },
          passage: "Systems developer at Gullwing Ferries (2020).",
        },
        { now: NOW_3 },
      ),
    ).toBe("seen");
  });

  it("Finding 5: oneMeant and opts.batch.waitingScoped recognize waiting glued roles and bail out on ambiguity", () => {
    // Unit test on oneMeant directly
    const facts = read((db) => factIdentities(db));
    const bareRole = { row: "bare", change: { do: "fact" as const, kind: "role" as const, name: "Systems developer", from: "2020" } };
    const gluedSameEmp = { row: "glued-same", change: { do: "fact" as const, kind: "role" as const, name: "Systems developer at Gullwing Ferries", from: "2020" } };
    const gluedOtherEmp = { row: "glued-other", change: { do: "fact" as const, kind: "role" as const, name: "Systems developer at Moorhen Press", from: "2020" } };
    const incomingSplit: Change = { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2020" };

    // Employer-less + matching waiting glued role -> ambiguous -> null
    expect(oneMeant(incomingSplit, [bareRole, gluedSameEmp], facts)).toBeNull();
    // Only a matching waiting glued role -> never mutate the glued row -> null
    expect(oneMeant(incomingSplit, [gluedSameEmp], facts)).toBeNull();
    // Employer-less + glued role at a DIFFERENT employer -> unambiguous -> picks bareRole
    expect(oneMeant(incomingSplit, [bareRole, gluedOtherEmp], facts)?.row).toBe("bare");

    // End-to-end suggestIn with opts.batch (waitingScoped cache)
    const doc1 = paper("cv-bare.txt", "Systems developer (2020).");
    const doc2 = paper("li-glued.txt", "Systems developer at Gullwing Ferries (2020).");
    const doc3 = paper("cv-split.txt", "Gullwing Ferries — Systems developer (2020).");
    expect(
      suggest(
        home,
        { source: `${doc1.link}#line=1`, change: { do: "fact", kind: "role", name: "Systems developer", from: "2020" }, passage: "Systems developer (2020)." },
        { now: NOW_1 },
      ),
    ).toBe("added");
    expect(
      suggest(
        home,
        {
          source: `${doc2.link}#line=1`,
          change: { do: "fact", kind: "role", name: "Systems developer at Gullwing Ferries", from: "2020" },
          passage: "Systems developer at Gullwing Ferries (2020).",
        },
        { now: NOW_1 },
      ),
    ).toBe("added");
    const bareBefore = waitingRows().find((r) => r.source === `${doc1.link}#line=1`)!;

    const batchResult = write(home, (db) => {
      const batch = suggestionBatch(db);
      return suggestIn(
        db,
        {
          source: `${doc3.link}#line=1`,
          change: incomingSplit,
          passage: "Gullwing Ferries — Systems developer (2020).",
        },
        { now: NOW_2, batch },
      );
    });
    expect(batchResult).toBe("added");
    const bareAfter = waitingRows().find((r) => r.id === bareBefore.id)!;
    // Employer-less row MUST remain untouched without merging Gullwing Ferries into it
    expect(bareAfter.change).toEqual({ do: "fact", kind: "role", name: "Systems developer", from: "2020" });
    expect(waitingRows()).toHaveLength(3);
  });
});
