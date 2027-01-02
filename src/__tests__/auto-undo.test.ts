// Undo that holds; take it in again (story rt-67, PANT-4860).
// Every person, firm, product and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import {
  autoLog,
  autoOverview,
  closeStoppedPasses,
  keptLines,
  lookAuto,
  PASSES_OPEN,
  runAuto,
  takeAgain,
  undoAuto,
  type AutoLevel,
  type UndoProgress,
} from "../auto-accept.ts";
import { makeDemo } from "../demo.ts";
import { richCareer } from "../demo-career.ts";
import { forget } from "../forget.ts";
import { addCareerEvidence, confirmCareerRows, invalidateCareerEdge, linkCareerNodes, saveCareerFacet, upsertCareerNode } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { addLinkedInLoose } from "../material/linkedin.ts";
import { startReading, waitForReading } from "../material/reading.ts";
import type { ModelClient } from "../model/client.ts";
import { listFacts } from "../owner.ts";
import { holdPaper } from "../paper-hold.ts";
import {
  accept,
  addDocument,
  listSuggestions,
  noteProgram,
  refuse,
  sayNoToFact,
  sayOfFact,
  sayYesToFact,
  suggest,
  takeBack,
  withdraw,
  write,
  type Change,
} from "../record.ts";
import { stateOf } from "../state.ts";
import type { Tie } from "../ties.ts";
import { trays } from "../untied.ts";
import { addEmployerEdges, upgradeTwin } from "../upgrade.ts";
import { undonePrint } from "../suggestion-identity.ts";

let root: string;
let home: string;
let docSeq = 0;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-rt67-"));
  home = path.join(root, "twin");
  docSeq = 0;
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-07-01T10:00:00.000Z";
const T1 = "2026-07-02T10:00:00.000Z";
const T2 = "2026-07-03T10:00:00.000Z";
const AT = { now: NOW };
const OPEN = { open: true } as const;

type FactChange = Extract<Change, { do: "fact" }>;

function read<T>(work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

const rows = (sql: string, ...args: Array<string | number>): Array<Record<string, unknown>> =>
  read((db) => (db.prepare(sql).all(...args) as Array<Record<string, unknown>>).map((row) => ({ ...row })));

function addPaper(text: string, name?: string): { id: number; link: string } {
  const doc = addDocument(home, { name: name ?? `paper-${++docSeq}.txt`, text }, AT);
  return { id: doc.id, link: doc.link };
}

function addFactPaper(change: FactChange, passage: string, name?: string): { docId: number; link: string; id: number } {
  const doc = addPaper(passage, name);
  expect(suggest(home, { source: `${doc.link}#line=1`, change, passage }, AT)).toBe("added");
  const id = Number(rows("SELECT max(id) AS id FROM suggestions")[0]!.id);
  return { docId: doc.id, link: doc.link, id };
}

function twoFactPapers(change: FactChange, tag = `${++docSeq}`): [ReturnType<typeof addFactPaper>, ReturnType<typeof addFactPaper>] {
  const emp = change.employer ? ` at ${change.employer}` : "";
  const dates = change.from ? ` (${change.from}${change.to ? `-${change.to}` : ""})` : "";
  return [
    addFactPaper(change, `Resume ${tag}: ${change.name}${emp}${dates}.`, `resume-${tag}.txt`),
    addFactPaper(change, `Reference ${tag}: ${change.name}${emp}${dates}.`, `ref-${tag}.txt`),
  ];
}

function addTiePaper(tie: Tie, passage: string, name?: string): { docId: number; link: string; id: number } {
  const doc = addPaper(passage, name);
  expect(suggest(home, { source: `${doc.link}#line=1`, change: tie, passage }, AT)).toBe("added");
  const id = Number(rows("SELECT max(id) AS id FROM suggestions")[0]!.id);
  return { docId: doc.id, link: doc.link, id };
}

const run = (level: AutoLevel = "careful", opts: { now?: string; stop?: () => boolean } = {}) =>
  runAuto(home, { level, now: opts.now ?? NOW, ...OPEN, ...(opts.stop ? { stop: opts.stop } : {}) });

const liveFacts = () =>
  rows("SELECT id, kind, name, valid_from, valid_to, confirmation_state FROM career_nodes WHERE invalidated_at IS NULL ORDER BY id");

const liveEdges = () =>
  rows("SELECT id, from_id, to_id, relation, confirmation_state FROM career_edges WHERE invalidated_at IS NULL ORDER BY id");

function seedGullwingCareer(): { employerId: number; roleId: number; skillId: number } {
  return write(home, (db) => {
    const on = { db, now: NOW };
    const employer = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, on);
    const role = upsertCareerNode(
      {
        kind: "role",
        name: "Systems developer",
        identityKey: "role:systems-dev-2009",
        validFrom: "2009",
        attributes: { suggestionEmployer: "Gullwing Ferries", suggestionEmployerId: employer.id },
        confirmationState: "owner_confirmed",
      },
      on,
    );
    linkCareerNodes({ fromId: role.id, toId: employer.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);
    const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "owner_confirmed" }, on);
    indexFacts(db);
    return { employerId: employer.id, roleId: role.id, skillId: skill.id };
  });
}

describe("AC 1, AC 2, AC 11: undo holds by print and sameTie, takeAgain restores by press, zero names in undone", () => {
  it("skips an undone Ledgerline at Gullwing Ferries tie on subsequent passes, with new papers and D82 dated ties, and stores zero plain names in undone", async () => {
    expect(PASSES_OPEN).toBe(true);
    seedGullwingCareer();
    const undatedTie: Tie = {
      do: "tie",
      kind: "skill",
      name: "Ledgerline",
      to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" },
    };
    const datedTie: Tie = {
      do: "tie",
      kind: "skill",
      name: "Ledgerline",
      to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" },
    };

    addTiePaper(undatedTie, "Systems developer at Gullwing Ferries: built fare tables in Ledgerline.");
    addTiePaper(undatedTie, "Reference for Systems developer at Gullwing Ferries using Ledgerline.");

    const firstPass = await run("careful");
    expect(firstPass).toMatchObject({ taken: 1, stopped: false });
    expect(liveEdges().filter((e) => e.relation === "uses_skill")).toHaveLength(1);

    const undone = await undoAuto(home, { pass: firstPass.pass }, OPEN);
    expect(undone.undone).toHaveLength(1);
    expect(undone.kept).toEqual([]);
    expect(undone.left).toBe(0);
    expect(typeof undone.press).toBe("string");
    expect(undone.press.length).toBeGreaterThan(0);
    expect(liveEdges().filter((e) => e.relation === "uses_skill")).toHaveLength(0);

    // AC 11: undone table holds zero plain names anywhere.
    const undoneRows = rows("SELECT * FROM undone");
    expect(undoneRows.length).toBeGreaterThanOrEqual(1);
    for (const row of undoneRows) {
      expect(row.by).toBe("owner");
      expect(row.press).toBe(undone.press);
    }
    const undoneText = JSON.stringify(undoneRows);
    expect(undoneText).not.toMatch(/Ledgerline|Gullwing|Ferries|Systems|developer|Marlo|Quill/i);

    // Next pass skips it; line keeps waiting.
    expect(await lookAuto(home, "careful", OPEN)).toMatchObject({ counts: { take: 0, undone: 1 } });
    expect(await run("careful")).toMatchObject({ taken: 0 });
    expect(read((db) => listSuggestions(db, "waiting"))).toHaveLength(2);

    // A new paper saying it (undated) AND another saying it with start 2009 (D82) are STILL skipped!
    addTiePaper(undatedTie, "Third note: Systems developer at Gullwing Ferries ran Ledgerline.");
    addTiePaper(datedTie, "Bio (2009): Systems developer at Gullwing Ferries used Ledgerline.");
    addTiePaper(datedTie, "Archive (2009): Systems developer at Gullwing Ferries with Ledgerline.");
    expect(await run("careful")).toMatchObject({ taken: 0 });
    expect(await run("wide")).toMatchObject({ taken: 0 });
    expect(liveEdges().filter((e) => e.relation === "uses_skill")).toHaveLength(0);

    // AC 2: takeAgain by press restores it, clears its undone rows, and a subsequent pass does not skip!
    const again = await takeAgain(home, undone.press, { now: T1, ...OPEN });
    expect(again.taken).toBe(1);
    expect(again.leftOut).toEqual([]);
    expect(liveEdges().filter((e) => e.relation === "uses_skill")).toHaveLength(1);
    expect(rows("SELECT * FROM undone")).toEqual([]);
  });

  it("after takeAgain by press on a fact, undone rows are gone so a later pass does not skip new sources for it", async () => {
    const role: FactChange = { do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" };
    twoFactPapers(role, "deck-a");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);

    const undone = await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(undone.undone).toHaveLength(1);
    expect(rows("SELECT * FROM undone").length).toBeGreaterThan(0);

    const again = await takeAgain(home, undone.press, { now: T1, ...OPEN });
    expect(again.taken).toBe(1);
    expect(again.leftOut).toEqual([]);
    expect(rows("SELECT * FROM undone")).toEqual([]);

    // New papers with the same fact are not skipped as undone on the next pass.
    twoFactPapers(role, "deck-b");
    expect(await run("careful", { now: T2 })).toMatchObject({ taken: 1 });
  });
});

describe("AC 3: owner yes clears undone (including sameTie), taking back owner yes writes a new undone row", () => {
  it("clears undone on owner yes (for ties by sameTie too), and taking back that owner yes writes a new undone row so passes skip it", async () => {
    seedGullwingCareer();
    const undatedTie: Tie = {
      do: "tie",
      kind: "skill",
      name: "Ledgerline",
      to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" },
    };
    const datedTie: Tie = {
      do: "tie",
      kind: "skill",
      name: "Ledgerline",
      to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" },
    };

    const t1 = addTiePaper(undatedTie, "Systems developer at Gullwing Ferries: used Ledgerline.");
    addTiePaper(undatedTie, "Reference: Systems developer at Gullwing Ferries with Ledgerline.");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);

    await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(rows("SELECT * FROM undone").length).toBeGreaterThan(0);

    // Owner says yes to a 2009 tie (different print from undated, same by sameTie!) -> clears undated undone rows!
    const t2009 = addTiePaper(datedTie, "CV 2009: Systems developer at Gullwing Ferries using Ledgerline.");
    accept(home, [t2009.id], { now: T1 });
    expect(rows("SELECT * FROM undone")).toEqual([]);

    // Owner takes back their yes -> writes a NEW undone row!
    takeBack(home, t2009.id);
    const afterTakeBack = rows("SELECT * FROM undone");
    expect(afterTakeBack.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(afterTakeBack)).not.toMatch(/Ledgerline|Gullwing|Systems/);

    // Subsequent pass MUST skip both the 2009 tie and the undated tie (sameTie)!
    expect(await run("careful", { now: T2 })).toMatchObject({ taken: 0 });
    expect(await run("wide", { now: T2 })).toMatchObject({ taken: 0 });
    expect(liveEdges().filter((e) => e.relation === "uses_skill")).toHaveLength(0);
    // Original waiting suggestion is still waiting.
    expect(read((db) => listSuggestions(db, "waiting").some((s) => s.id === t1.id))).toBe(true);
  });

  it("clears undone on owner yes to a fact and skips after takeBack of that owner yes", async () => {
    const role: FactChange = { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns" };
    const [s1] = twoFactPapers(role, "glaze");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);
    await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(rows("SELECT * FROM undone").length).toBeGreaterThan(0);

    accept(home, [s1.id], { now: T1 });
    expect(rows("SELECT * FROM undone")).toEqual([]);

    takeBack(home, s1.id);
    expect(rows("SELECT * FROM undone").length).toBeGreaterThanOrEqual(1);

    expect(await run("careful", { now: T2 })).toMatchObject({ taken: 0 });
    expect(liveFacts().filter((f) => f.kind === "role")).toEqual([]);
  });
});

describe("AC 4 & AC 5: takeAgain re-checks held, forgotten, refused, one source and hides held names", () => {
  it("on a 10-line undone pass with 1 held, 1 forgotten, and 1 refused, restores 7 and reports 3 leftOut with null name for held and forgotten", async () => {
    const items: Array<{ name: string; docs: [ReturnType<typeof addFactPaper>, ReturnType<typeof addFactPaper>] }> = [];
    for (let i = 1; i <= 10; i++) {
      const name = `Craft Role ${i}`;
      const docs = twoFactPapers({ do: "fact", kind: "role", name, employer: "Quill Kilns" }, `ten-${i}`);
      items.push({ name, docs });
    }
    const p1 = await run("careful");
    expect(p1.taken).toBe(10);

    const undone = await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(undone.undone).toHaveLength(10);
    expect(undone.left).toBe(0);

    // Line 1: hold both papers
    holdPaper(home, items[0]!.docs[0].docId);
    holdPaper(home, items[0]!.docs[1].docId);
    // Line 2: forget both papers
    forget(home, items[1]!.docs[0].link, { now: T1 });
    forget(home, items[1]!.docs[1].link, { now: T1 });
    // Line 3: refuse its suggestions
    refuse(home, [items[2]!.docs[0].id], { now: T1 });

    const again = await takeAgain(home, undone.press, { now: T2, ...OPEN });
    expect(again.taken).toBe(7);
    expect(again.leftOut).toHaveLength(3);
    expect(again.leftOut).toEqual(
      expect.arrayContaining([
        { name: null, why: "held" },
        { name: null, why: "forgotten" },
        { name: "Craft Role 3", why: "refused" },
      ]),
    );
    // Privacy check: held paper's role name never appears in leftOut.
    expect(JSON.stringify(again.leftOut)).not.toContain("Craft Role 1");
    expect(JSON.stringify(again.leftOut)).not.toContain("Craft Role 2");
  });

  it("reports why 'one source' when one of two papers was forgotten before takeAgain", async () => {
    const [d1] = twoFactPapers({ do: "fact", kind: "role", name: "Kiln Stoker", employer: "Quill Kilns" }, "one-src");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);

    const undone = await undoAuto(home, { pass: p1.pass }, OPEN);
    forget(home, d1.link, { now: T1 });

    const again = await takeAgain(home, undone.press, { now: T2, ...OPEN });
    expect(again.taken).toBe(0);
    expect(again.leftOut).toEqual([{ name: "Kiln Stoker", why: "one source" }]);
  });

  it("AC 5: held paper on an undone line gives leftOut entry with name null and why 'held'", async () => {
    const [d1, d2] = twoFactPapers({ do: "fact", kind: "role", name: "Secret Glazer", employer: "Quill Kilns" }, "held-one");
    const p1 = await run("careful");
    const undone = await undoAuto(home, { pass: p1.pass }, OPEN);

    holdPaper(home, d1.docId);
    holdPaper(home, d2.docId);

    const again = await takeAgain(home, undone.press, { now: T1, ...OPEN });
    expect(again.taken).toBe(0);
    expect(again.leftOut).toEqual([{ name: null, why: "held" }]);
    expect(JSON.stringify(again)).not.toContain("Secret Glazer");
  });
});

describe("AC 6 & AC 7: owner work kept with exact reasons; upgrades and passes are not owner edits", () => {
  it("AC 6: keeps a job confirmed by the owner since the pass with reason 'confirmed by the owner'", async () => {
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries" }, "keep-yes");
    twoFactPapers({ do: "fact", kind: "role", name: "Night Watch", employer: "Gullwing Ferries" }, "undo-free");
    const p1 = await run("careful");
    expect(p1.taken).toBe(2);

    const deck = liveFacts().find((f) => f.name === "Deck Officer")!;
    sayYesToFact(home, Number(deck.id), { now: T1 });

    const undone = await undoAuto(home, { all: true }, OPEN);
    expect(undone.undone).toHaveLength(1);
    expect(undone.kept).toHaveLength(1);
    expect(undone.kept[0]).toMatchObject({ name: "Deck Officer", reason: "confirmed by the owner" });
    expect(liveFacts().filter((f) => f.kind === "role").map((f) => f.name)).toEqual(["Deck Officer"]);
  });

  it("keeps a line edited by the owner (life/since mark) with reason 'edited by the owner'", async () => {
    twoFactPapers({ do: "fact", kind: "skill", name: "Kiln Firing" }, "life-edit");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);

    const skill = liveFacts().find((f) => f.name === "Kiln Firing")!;
    sayOfFact(home, Number(skill.id), { life: "work" }, { now: T1 });

    const undone = await undoAuto(home, { all: true }, OPEN);
    expect(undone.undone).toEqual([]);
    expect(undone.kept).toHaveLength(1);
    expect(undone.kept[0]).toMatchObject({ name: "Kiln Firing", reason: "edited by the owner" });
  });

  it("AC 7: an upgrade or updated_at bump between pass and undo does NOT mark any line as edited by the owner", async () => {
    twoFactPapers({ do: "fact", kind: "employer", name: "Gullwing Ferries" }, "up-emp");
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" }, "up-role");
    const p1 = await run("careful");
    expect(p1.taken).toBe(2);

    // Simulate an upgrade running between pass and undo: addEmployerEdges + touching updated_at on nodes.
    write(home, (db) => {
      addEmployerEdges(db, T1);
      db.prepare("UPDATE career_nodes SET updated_at = ?").run(T2);
    });
    expect(liveEdges().filter((e) => e.relation === "role_at")).toHaveLength(1);

    const undone = await undoAuto(home, { all: true }, OPEN);
    expect(undone.kept).toEqual([]);
    expect(undone.undone).toHaveLength(2);
    expect(liveFacts()).toEqual([]);
    expect(liveEdges()).toEqual([]);
  });

  it("AC 7: full format 9 -> 10 upgradeTwin between pass and undo leaves every pass line undoable", async () => {
    twoFactPapers({ do: "fact", kind: "role", name: "Harbour Pilot", employer: "Gullwing Ferries", from: "2018" }, "upg-f9");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);

    // Downgrade schema to format 9 (keeping the auto-accepted fact), then run real upgradeTwin().
    const db = new DatabaseSync(twinDbPath(home));
    try {
      for (const idx of [
        "piece_copy_original",
        "suggestions_waiting_not_tied",
        "suggestions_yes_edge_from",
        "suggestions_yes_edge_to",
        "suggestions_yes_node",
        "undone_press",
        "undone_print",
      ]) {
        db.exec(`DROP INDEX IF EXISTS ${idx}`);
      }
      for (const tbl of ["joins", "piece_copy", "paper_holds", "undone", "question_answers"]) {
        db.exec(`DROP TABLE IF EXISTS ${tbl}`);
      }
      db.exec("DROP INDEX IF EXISTS joins_drop; ALTER TABLE held_evidence DROP COLUMN source; PRAGMA user_version = 9;");
    } finally {
      db.close();
    }

    const report = upgradeTwin(home, { now: new Date(T1) });
    expect(report).not.toBeNull();
    expect(report!.to).toBe(11);

    const undone = await undoAuto(home, { all: true }, OPEN);
    expect(undone.kept).toEqual([]);
    expect(undone.undone).toHaveLength(1);
    expect(liveFacts()).toEqual([]);
    expect(liveEdges()).toEqual([]);
  });
});

describe("{ job } undo selects lines at one employer on file", () => {
  it("undoes active auto-accept lines standing at the given employer (roles, projects, ties) and leaves other employers alone", async () => {
    const { gullwingId, quillId } = write(home, (db) => {
      const on = { db, now: NOW };
      const g = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, on);
      const q = upsertCareerNode({ kind: "employer", name: "Quill Kilns", confirmationState: "owner_confirmed" }, on);
      upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "owner_confirmed" }, on);
      indexFacts(db);
      return { gullwingId: g.id, quillId: q.id };
    });

    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" }, "g-role");
    twoFactPapers({ do: "fact", kind: "project", name: "Dock Timetable", employer: "Gullwing Ferries" }, "g-proj");
    twoFactPapers({ do: "fact", kind: "role", name: "Kiln Potter", employer: "Quill Kilns", from: "2018" }, "q-role");
    const tie: Tie = { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Deck Officer", employer: "Gullwing Ferries" } };
    addTiePaper(tie, "Deck Officer at Gullwing Ferries used Ledgerline.");
    addTiePaper(tie, "Reference: Deck Officer at Gullwing Ferries with Ledgerline.");

    const p1 = await run("careful");
    expect(p1.taken).toBe(4);

    const undone = await undoAuto(home, { job: gullwingId }, OPEN);
    expect(undone.undone).toHaveLength(3);
    expect(undone.kept).toEqual([]);
    expect(undone.left).toBe(0);

    // Quill Kilns role stays untouched; Gullwing Ferries role, project, and tie are undone.
    const remainingNames = liveFacts().map((f) => f.name);
    expect(remainingNames).toContain("Kiln Potter");
    expect(remainingNames).not.toContain("Deck Officer");
    expect(remainingNames).not.toContain("Dock Timetable");
    expect(liveEdges().filter((e) => e.relation === "uses_skill")).toEqual([]);
    expect(quillId).toBeGreaterThan(0);
  });
});

describe("AC 8 (S4): 1,000-line undo speed, progress, stop at 400 with left 600 and resume with same press", () => {
  function seedActivePass(count: number): number {
    return write(home, (db) => {
      const doc1 = Number(
        db.prepare("INSERT INTO documents (name, hash, text, added_at) VALUES (?, ?, ?, ?)").run("bulk-1.txt", "h1", "bulk 1", NOW).lastInsertRowid,
      );
      const doc2 = Number(
        db.prepare("INSERT INTO documents (name, hash, text, added_at) VALUES (?, ?, ?, ?)").run("bulk-2.txt", "h2", "bulk 2", NOW).lastInsertRowid,
      );
      const passId = Number(
        db
          .prepare("INSERT INTO auto_passes (started_at, finished_at, level, rule_version, status, accepted_count, pid) VALUES (?, ?, 'careful', '2', 'done', ?, ?)")
          .run(NOW, NOW, count, process.pid).lastInsertRowid,
      );
      const insNode = db.prepare(
        "INSERT INTO career_nodes (kind, key, name, attributes, confirmation_state, created_at, updated_at) VALUES ('skill', ?, ?, '{}', 'proposed', ?, ?)",
      );
      const insEv = db.prepare(
        "INSERT INTO career_evidence (target, source_kind, source, passage, created_at) VALUES (?, 'document', ?, ?, ?)",
      );
      const insSug = db.prepare(
        "INSERT INTO suggestions (from_source, what, passage, fingerprint, state, made_at, decided_at, undo, accepted_by) VALUES (?, ?, ?, ?, 'yes', ?, ?, ?, 'auto')",
      );
      const insAcc = db.prepare(
        "INSERT INTO auto_accepts (pass_id, line_kind, target, made, added, open_dates, sources_count, accepted_at, state) VALUES (?, 'skill', ?, 1, ?, '[]', 2, ?, 'active')",
      );
      const insLink = db.prepare("INSERT INTO auto_accept_suggestions (accept_id, suggestion_id) VALUES (?, ?)");
      const insIdx = db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, ?)");

      for (let i = 1; i <= count; i++) {
        const name = `Craft Skill ${i}`;
        const key = `craft skill ${i}`;
        const nodeId = Number(insNode.run(key, name, NOW, NOW).lastInsertRowid);
        const ev1 = Number(insEv.run(`node:${nodeId}`, `sosia:document/${doc1}#line=${i}`, `${name} line 1`, NOW).lastInsertRowid);
        const ev2 = Number(insEv.run(`node:${nodeId}`, `sosia:document/${doc2}#line=${i}`, `${name} line 2`, NOW).lastInsertRowid);
        const what = JSON.stringify({ do: "fact", kind: "skill", name });
        const undoJson = JSON.stringify({ seq: i, nodeId });
        const s1 = Number(insSug.run(`sosia:document/${doc1}#line=${i}`, what, `${name} line 1`, `fp-a-${i}`, NOW, NOW, undoJson).lastInsertRowid);
        const s2 = Number(insSug.run(`sosia:document/${doc2}#line=${i}`, what, `${name} line 2`, `fp-b-${i}`, NOW, NOW, undoJson).lastInsertRowid);
        const accId = Number(insAcc.run(passId, `node:${nodeId}`, JSON.stringify([ev1, ev2]), NOW).lastInsertRowid);
        insLink.run(accId, s1);
        insLink.run(accId, s2);
        insIdx.run(name, `sosia:fact/${nodeId}`, "fact");
        insIdx.run(`${name} line 1`, `sosia:evidence/${ev1}`, "evidence");
        insIdx.run(`${name} line 2`, `sosia:evidence/${ev2}`, "evidence");
      }
      return passId;
    });
  }

  it("undoes 1,000 lines in <= 10 s and reports progress", async () => {
    const passId = seedActivePass(1000);
    const updates: UndoProgress[] = [];
    const started = performance.now();
    const res = await undoAuto(home, { pass: passId }, { ...OPEN, onProgress: (p) => updates.push({ ...p }) });
    const elapsedMs = performance.now() - started;

    expect(res.undone).toHaveLength(1000);
    expect(res.kept).toEqual([]);
    expect(res.left).toBe(0);
    expect(res.stopped).toBe(false);
    expect(elapsedMs).toBeLessThan(10_000);
    expect(updates.length).toBeGreaterThanOrEqual(20);
    expect(updates.at(-1)).toEqual({ done: 1000, total: 1000, undone: 1000, kept: 0, left: 0 });
    expect(liveFacts()).toEqual([]);
    expect(rows("SELECT count(*) AS n FROM undone")[0]!.n).toBe(2000);
    expect(rows("SELECT count(*) AS n FROM suggestions WHERE state = 'waiting'")[0]!.n).toBe(2000);
  }, 30_000);

  it("stops cleanly at 400 with left: 600, nothing half-undone, and resumes to completion under the same press", async () => {
    const passId = seedActivePass(1000);
    let seenDone = 0;
    const part1 = await undoAuto(home, { pass: passId }, {
      ...OPEN,
      onProgress: (p) => { seenDone = p.done; },
      stop: () => seenDone >= 400,
    });

    expect(part1.stopped).toBe(true);
    expect(part1.undone).toHaveLength(400);
    expect(part1.left).toBe(600);
    expect(liveFacts()).toHaveLength(600);
    expect(rows("SELECT count(*) AS n FROM auto_accepts WHERE state = 'undone'")[0]!.n).toBe(400);
    expect(rows("SELECT count(*) AS n FROM auto_accepts WHERE state = 'active'")[0]!.n).toBe(600);
    // Nothing half-undone: every undone accept has 0 evidence and waiting suggestions; every active accept has 2 evidence and yes suggestions.
    expect(rows("SELECT count(*) AS n FROM suggestions WHERE state = 'waiting'")[0]!.n).toBe(800);
    expect(rows("SELECT count(*) AS n FROM suggestions WHERE state = 'yes'")[0]!.n).toBe(1200);
    expect(rows("SELECT count(*) AS n FROM career_evidence")[0]!.n).toBe(1200);
    expect(rows("SELECT count(*) AS n FROM undone")[0]!.n).toBe(800);

    // Resume with the same press token.
    const part2 = await undoAuto(home, { pass: passId }, { ...OPEN, press: part1.press });
    expect(part2.stopped).toBe(false);
    expect(part2.undone).toHaveLength(600);
    expect(part2.left).toBe(0);
    // Every undone row now shares the completed press!
    const distinctPresses = rows("SELECT DISTINCT press FROM undone");
    expect(distinctPresses).toEqual([{ press: part2.press }]);
    expect(liveFacts()).toEqual([]);
  }, 30_000);

  it("stepped undo with limit advances past >= limit kept lines without looping or duplicating kept receipts", async () => {
    for (let i = 1; i <= 6; i++) {
      twoFactPapers({ do: "fact", kind: "project", name: `Stepped Project ${i}`, employer: "Gullwing Ferries" }, `stepped-${i}`);
    }
    const p1 = await run("careful");
    expect(p1.taken).toBe(6);

    // Owner confirms the 3 newest lines (highest accept ids, which sit at the front of orderedPrimary).
    const accepts = rows("SELECT id, target FROM auto_accepts WHERE state = 'active' ORDER BY id DESC") as Array<{ id: number; target: string }>;
    const confirmedAcceptIds = accepts.slice(0, 3).map((r) => Number(r.id));
    for (const row of accepts.slice(0, 3)) {
      sayYesToFact(home, Number(row.target.slice("node:".length)), { now: T1 });
    }

    let press: string | undefined;
    const lefts: number[] = [];
    const keptIds: number[] = [];
    const undoneIds: number[] = [];
    let steps = 0;
    for (;;) {
      steps += 1;
      expect(steps).toBeLessThanOrEqual(10);
      const res = await undoAuto(home, { all: true }, { limit: 2, ...(press ? { press } : {}), ...OPEN });
      press = res.press;
      lefts.push(res.left);
      keptIds.push(...res.kept.map((k) => k.id));
      undoneIds.push(...res.undone);
      if (res.left === 0) {
        expect(res.stopped).toBe(false);
        break;
      }
      expect(res.stopped).toBe(true);
    }

    expect(lefts).toEqual([4, 2, 0]);
    expect(keptIds).toEqual(confirmedAcceptIds);
    expect(new Set(keptIds).size).toBe(3);
    expect(undoneIds).toHaveLength(3);
    expect(rows("SELECT count(*) AS n FROM auto_accepts WHERE state = 'undone'")[0]!.n).toBe(3);
    expect(rows("SELECT count(*) AS n FROM auto_accepts WHERE state = 'active'")[0]!.n).toBe(3);

    // Taking in again by the final press restores the 3 undone lines cleanly.
    const again = await takeAgain(home, press!, { now: T2, ...OPEN });
    expect(again.taken).toBe(3);
    expect(again.leftOut).toEqual([]);
  });
});

describe("AC 9: GigRadar undo removes only the pass's sources and takenIn mark", () => {
  it("preserves GigRadar job and its evidence while removing the pass's added sources and takenIn mark", async () => {
    const { roleId, gigEvId } = write(home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "proposed" }, on);
      const role = upsertCareerNode(
        {
          kind: "role",
          name: "Deck Officer",
          attributes: { suggestionEmployer: "Gullwing Ferries", suggestionEmployerId: emp.id },
          confirmationState: "proposed",
        },
        on,
      );
      linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at", confirmationState: "proposed" }, on);
      noteProgram(db, `sosia:fact/${emp.id}`, "gigradar");
      noteProgram(db, `sosia:fact/${role.id}`, "gigradar");
      const ev = addCareerEvidence({ nodeId: role.id }, { sourceKind: "document", source: "gigradar:profile", passage: "Deck Officer at Gullwing Ferries" }, on);
      noteProgram(db, `sosia:evidence/${ev.id}`, "gigradar");
      indexFacts(db);
      return { roleId: role.id, gigEvId: ev.id };
    });

    expect(read((db) => stateOf(db, { nodeId: roleId }))).toEqual({ state: "gigradar", takenIn: false });

    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries" }, "gig-add");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);
    expect(read((db) => stateOf(db, { nodeId: roleId }))).toEqual({ state: "gigradar", takenIn: true });
    expect(rows("SELECT id FROM career_evidence WHERE target = ?", `node:${roleId}`)).toHaveLength(3);

    const undone = await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(undone.undone).toHaveLength(1);
    expect(undone.kept).toEqual([]);

    // GigRadar node & evidence remain; pass's sources & takenIn mark are gone!
    expect(read((db) => stateOf(db, { nodeId: roleId }))).toEqual({ state: "gigradar", takenIn: false });
    expect(rows("SELECT id FROM career_evidence WHERE target = ?", `node:${roleId}`)).toEqual([{ id: gigEvId }]);
    expect(rows("SELECT id FROM career_nodes WHERE id = ? AND invalidated_at IS NULL", roleId)).toEqual([{ id: roleId }]);
  });
});

describe("AC 10: stale running pass with dead pid is closed as stopped on server startup", () => {
  it("closes dead-pid running pass row on startServer so a new pass can run, while living pid stays running", async () => {
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries" }, "stale-pid");
    write(home, (db) => {
      db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, status, pid) VALUES (?, 'careful', '2', 'running', ?)").run(NOW, 2147483646);
    });

    const server = await startServer({ home, demoHome: path.join(root, "demo"), session: new Session() });
    try {
      expect(rows("SELECT id, status, finished_at IS NOT NULL AS closed FROM auto_passes ORDER BY id")).toEqual([
        { id: 1, status: "stopped", closed: 1 },
      ]);
    } finally {
      await server.close();
    }

    // A new pass can run cleanly now.
    const next = await run("careful", { now: T1 });
    expect(next).toMatchObject({ pass: 2, taken: 1, stopped: false });

    // Living pid is NOT closed by closeStoppedPasses and still blocks runAuto.
    write(home, (db) => {
      db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, status, pid) VALUES (?, 'careful', '2', 'running', ?)").run(T1, process.ppid);
    });
    expect(closeStoppedPasses(home, { now: T2 })).toBe(0);
    expect(rows("SELECT status FROM auto_passes WHERE id = 3")[0]!.status).toBe("running");
    await expect(run("careful", { now: T2 })).rejects.toThrow(/runs already/i);
  });
});

describe("edge cases: double undo, double takeAgain, all forgotten, concurrent pass, forget heirs, withdraw & cert regroup", () => {
  it("double undo is a no-op and double takeAgain does not duplicate facts or evidence", async () => {
    twoFactPapers({ do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns" }, "dbl");
    const p1 = await run("careful");
    const u1 = await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(u1.undone).toHaveLength(1);
    const u2 = await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(u2.undone).toEqual([]);
    expect(u2.left).toBe(0);

    const a1 = await takeAgain(home, u1.press, { now: T1, ...OPEN });
    expect(a1.taken).toBe(1);
    expect(a1.leftOut).toEqual([]);
    const a2 = await takeAgain(home, u1.press, { now: T2, ...OPEN });
    expect(a2.taken).toBe(0);
    expect(a2.leftOut).toEqual([]);
    const roles = liveFacts().filter((f) => f.kind === "role");
    expect(roles).toHaveLength(1);
    expect(rows("SELECT * FROM career_evidence WHERE target = ?", `node:${roles[0]!.id}`)).toHaveLength(2);
  });

  it("takeAgain after ALL lines of a press were forgotten reports every line as forgotten", async () => {
    const a = twoFactPapers({ do: "fact", kind: "role", name: "Role Alpha", employer: "Quill Kilns" }, "all-f1");
    const b = twoFactPapers({ do: "fact", kind: "role", name: "Role Beta", employer: "Quill Kilns" }, "all-f2");
    const p1 = await run("careful");
    expect(p1.taken).toBe(2);
    const undone = await undoAuto(home, { pass: p1.pass }, OPEN);

    for (const item of [...a, ...b]) forget(home, item.link, { now: T1 });
    expect(rows("SELECT * FROM undone")).toEqual([]);
    expect(rows("SELECT * FROM auto_accepts")).toEqual([]);

    const again = await takeAgain(home, undone.press, { now: T2, ...OPEN });
    expect(again.taken).toBe(0);
    expect(again.leftOut).toEqual([
      { name: null, why: "forgotten" },
      { name: null, why: "forgotten" },
    ]);
  });

  it("refuses undo while a live pass is running in another process", async () => {
    twoFactPapers({ do: "fact", kind: "role", name: "Bench Hand", employer: "Quill Kilns" }, "conc");
    const p1 = await run("careful");
    write(home, (db) => {
      db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, status, pid) VALUES (?, 'careful', '2', 'running', ?)").run(T1, process.ppid);
    });
    await expect(undoAuto(home, { pass: p1.pass }, OPEN)).rejects.toThrow(/runs already/i);
    expect(read((db) => autoLog(db, OPEN).lines[0]!.state)).toBe("active");
  });

  it("moves undone rows to an unforgotten heir (including glued/split role) and deletes them when the last paper is forgotten", async () => {
    const [d1, d2] = twoFactPapers({ do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2020" }, "heir");
    const p1 = await run("careful");
    await undoAuto(home, { pass: p1.pass }, OPEN);

    // Add a glued-role paper that says the same thing.
    const glued = addFactPaper(
      { do: "fact", kind: "role", name: "Systems developer at Gullwing Ferries", from: "2020" },
      "Bio: Systems developer at Gullwing Ferries (2020).",
      "glued-heir.txt",
    );

    // Forget both original papers -> undone row must move to the glued heir!
    forget(home, d1.link, { now: T1 });
    forget(home, d2.link, { now: T1 });
    const moved = rows("SELECT suggestion_id FROM undone");
    expect(moved).toEqual([{ suggestion_id: glued.id }]);
    expect(await run("wide", { now: T1 })).toMatchObject({ taken: 0 });

    // Forget the last surviving paper -> undone row goes completely!
    forget(home, glued.link, { now: T2 });
    expect(rows("SELECT * FROM undone")).toEqual([]);
  });

  it("cleans up undone rows when withdraw or certificate regrouping deletes a waiting suggestion", async () => {
    // 1. withdraw() cleans up undone row
    const d = addFactPaper({ do: "fact", kind: "skill", name: "Brazing" }, "Brazing copper pipes.");
    write(home, (db) => {
      db.prepare('INSERT INTO undone (suggestion_id, print, press, "by", undone_at) VALUES (?, ?, ?, ?, ?)').run(d.id, "print-w", "p_test:1:1", "owner", NOW);
      withdraw(db, `${d.link}#line=1`);
    });
    expect(rows("SELECT * FROM undone WHERE suggestion_id = ?", d.id)).toEqual([]);

    // 2. Certificate regrouping cleans up undone row when a waiting cert row is merged away
    const c1 = addPaper("Earned Harbour Safety Certificate in 2021.", "cert-1.txt");
    const c2 = addPaper("Earned Harbour Safety Certificate from Marine Board, ID HS-42, in 2021.", "cert-2.txt");
    expect(
      suggest(home, { source: `${c1.link}#line=1`, change: { do: "fact", kind: "certification", name: "Harbour Safety Certificate", from: "2021" }, passage: "Earned Harbour Safety Certificate in 2021." }, AT),
    ).toBe("added");
    const firstCertId = Number(rows("SELECT max(id) AS id FROM suggestions")[0]!.id);
    write(home, (db) => {
      db.prepare('INSERT INTO undone (suggestion_id, print, press, "by", undone_at) VALUES (?, ?, ?, ?, ?)').run(firstCertId, "print-cert", "p_cert:1:1", "owner", NOW);
    });
    // Second paper with same cert regroups; ensure no orphaned undone rows pointing to deleted suggestions exist.
    suggest(
      home,
      {
        source: `${c2.link}#line=1`,
        change: { do: "fact", kind: "certification", name: "Harbour Safety Certificate", issuer: "Marine Board", credentialId: "HS-42", from: "2021" },
        passage: "Earned Harbour Safety Certificate from Marine Board, ID HS-42, in 2021.",
      },
      AT,
    );
    expect(rows("SELECT u.suggestion_id FROM undone u LEFT JOIN suggestions s ON s.id = u.suggestion_id WHERE s.id IS NULL")).toEqual([]);
  });
});

describe("review regressions: closeStoppedPasses mirror/format-9 safety, addEmployerEdges undo order, and moved glued-role heir clearing", () => {
  it("closeStoppedPasses and startServer return cleanly on a mirror twin with a dead-PID running pass without throwing MirrorError or changing bytes", async () => {
    const mirrorHome = path.join(root, "mirror-twin");
    const db = createTwin(twinDbPath(mirrorHome), "mirror");
    try {
      setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
      db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, status, pid) VALUES (?, 'careful', '2', 'running', ?)").run(NOW, 2147483646);
    } finally {
      db.close();
    }

    const before = fs.readFileSync(twinDbPath(mirrorHome));
    expect(closeStoppedPasses(mirrorHome, { now: T1 })).toBe(0);
    expect(fs.readFileSync(twinDbPath(mirrorHome)).equals(before)).toBe(true);

    const server = await startServer({ home: mirrorHome, demoHome: path.join(root, "demo"), session: new Session() });
    try {
      expect(fs.readFileSync(twinDbPath(mirrorHome)).equals(before)).toBe(true);
    } finally {
      await server.close();
    }
  });

  it("closeStoppedPasses and startServer never silently upgrade a format-9 twin with a dead-PID running pass", async () => {
    const f9Home = path.join(root, "format9-twin");
    const db = createTwin(twinDbPath(f9Home), "own");
    try {
      setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
      db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, status, pid) VALUES (?, 'careful', '2', 'running', ?)").run(NOW, 2147483646);
      for (const idx of [
        "piece_copy_original",
        "suggestions_waiting_not_tied",
        "suggestions_yes_edge_from",
        "suggestions_yes_edge_to",
        "suggestions_yes_node",
        "undone_press",
        "undone_print",
      ]) {
        db.exec(`DROP INDEX IF EXISTS ${idx}`);
      }
      for (const tbl of ["piece_copy", "paper_holds", "undone", "question_answers"]) {
        db.exec(`DROP TABLE IF EXISTS ${tbl}`);
      }
      db.exec("ALTER TABLE held_evidence DROP COLUMN source; PRAGMA user_version = 9;");
    } finally {
      db.close();
    }

    const before = fs.readFileSync(twinDbPath(f9Home));
    expect(closeStoppedPasses(f9Home, { now: T1 })).toBe(0);
    expect(fs.readFileSync(twinDbPath(f9Home)).equals(before)).toBe(true);

    const server = await startServer({ home: f9Home, demoHome: path.join(root, "demo"), session: new Session() });
    try {
      const check = new DatabaseSync(twinDbPath(f9Home), { readOnly: true });
      try {
        const version = Number((check.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
        expect(version).toBe(9);
      } finally {
        check.close();
      }
      expect(fs.readFileSync(twinDbPath(f9Home)).equals(before)).toBe(true);
    } finally {
      await server.close();
    }
  });

  it("undoAuto({ all: true }) undoes both Role (id=1) and Employer (id=2) cleanly after addEmployerEdges upgrade even when Role was accepted before Employer", async () => {
    // Pass 1 accepts Role (id=1) while Employer is not yet on file.
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" }, "ord-role");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);

    // Pass 2 accepts Employer (id=2).
    twoFactPapers({ do: "fact", kind: "employer", name: "Gullwing Ferries" }, "ord-emp");
    const p2 = await run("careful", { now: T1 });
    expect(p2.taken).toBe(1);

    // Upgrade links Role -> Employer via role_at edge stored in Role's suggestion undo.
    write(home, (db) => {
      addEmployerEdges(db, T1);
    });
    expect(liveEdges().filter((e) => e.relation === "role_at")).toHaveLength(1);

    const acceptsBefore = rows("SELECT id, line_kind FROM auto_accepts ORDER BY id");
    expect(acceptsBefore).toEqual([
      { id: 1, line_kind: "role" },
      { id: 2, line_kind: "employer" },
    ]);

    const undone = await undoAuto(home, { all: true }, OPEN);
    expect(undone.kept).toEqual([]);
    expect(undone.undone).toEqual([1, 2]);
    expect(liveFacts()).toEqual([]);
    expect(liveEdges()).toEqual([]);
  });

  it("preserves Gullwing Ferries and the confirmed Role's role_at edge on undoAuto({ all: true }) when Pass 1 Role created madeEmployer and Pass 2 Employer attached (made=0)", async () => {
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" }, "ord-keep-role");
    await run("careful");
    twoFactPapers({ do: "fact", kind: "employer", name: "Gullwing Ferries" }, "ord-keep-emp");
    await run("careful", { now: T1 });
    write(home, (db) => {
      addEmployerEdges(db, T1);
    });
    const role = liveFacts().find((f) => f.kind === "role")!;
    sayYesToFact(home, Number(role.id), { now: T2 });

    const undone = await undoAuto(home, { all: true }, OPEN);
    expect(undone.undone).toEqual([2]);
    expect(undone.kept).toEqual([
      expect.objectContaining({ id: 1, name: "Deck Officer", reason: "confirmed by the owner" }),
    ]);
    expect(liveFacts().map((f) => [f.kind, f.name]).sort()).toEqual([
      ["employer", "Gullwing Ferries"],
      ["role", "Deck Officer"],
    ]);
    expect(liveEdges().filter((e) => e.relation === "role_at")).toHaveLength(1);
  });

  it("clears a forget-migrated (gluedHeir, splitPrint) undone row when the owner accepts a matching glued-role suggestion, so subsequent passes no longer skip it", async () => {
    const splitRole: FactChange = { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2020" };
    const gluedRole: FactChange = { do: "fact", kind: "role", name: "Systems developer at Gullwing Ferries", from: "2020" };

    const [d1, d2] = twoFactPapers(splitRole, "mig-split");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);
    await undoAuto(home, { pass: p1.pass }, OPEN);

    // Add a surviving glued-role heir and forget both original split-role papers.
    const gluedHeir = addFactPaper(gluedRole, "CV: Systems developer at Gullwing Ferries (2020).", "mig-glued-heir.txt");
    forget(home, d1.link, { now: T1 });
    forget(home, d2.link, { now: T1 });
    expect(rows("SELECT suggestion_id FROM undone")).toEqual([{ suggestion_id: gluedHeir.id }]);

    // Owner accepts a separate matching glued-role suggestion -> moved undone row MUST be cleared!
    const gluedAccept = addFactPaper(gluedRole, "Bio: Systems developer at Gullwing Ferries (2020).", "mig-glued-accept.txt");
    accept(home, [gluedAccept.id], { now: T1 });
    expect(rows("SELECT * FROM undone")).toEqual([]);

    // Remove the accepted paper so the role is no longer already owner_confirmed, then verify
    // subsequent passes no longer skip new papers for that role as undone.
    forget(home, gluedAccept.link, { now: T1 });
    twoFactPapers(splitRole, "mig-split-after");
    expect(await lookAuto(home, "careful", OPEN)).toMatchObject({ counts: { undone: 0, take: 1 } });
    expect(await run("careful", { now: T2 })).toMatchObject({ taken: 1 });
  });

  it("clears a forget-migrated (gluedHeir, splitPrint) undone row when takeAgain restores a matching role", async () => {
    const splitRole: FactChange = { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2020" };
    const gluedRole: FactChange = { do: "fact", kind: "role", name: "Systems developer at Gullwing Ferries", from: "2020" };

    // Auto-accept split role, undo it, and keep press for takeAgain.
    const [d1, d2] = twoFactPapers(splitRole, "ta-split");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);
    const undone = await undoAuto(home, { pass: p1.pass }, OPEN);

    // Add a separate glued-role paper and another split-role paper; forget d1 & d2 so the undone print migrates to the glued heir (while another pair of split papers can be taken again).
    const gluedHeir = addFactPaper(gluedRole, "CV: Systems developer at Gullwing Ferries (2020).", "ta-glued-heir.txt");
    const [d3, d4] = twoFactPapers(splitRole, "ta-split-stay");
    forget(home, d1.link, { now: T1 });
    forget(home, d2.link, { now: T1 });
    expect(rows("SELECT suggestion_id FROM undone ORDER BY suggestion_id")).toEqual(
      [gluedHeir.id, d3.id, d4.id].sort((a, b) => a - b).map((id) => ({ suggestion_id: id })),
    );

    // takeAgain restores the split role via d3/d4 and MUST also clear the moved (gluedHeir, splitPrint) row!
    const again = await takeAgain(home, undone.press, { now: T1, ...OPEN });
    expect(again.taken).toBe(1);
    expect(rows("SELECT * FROM undone")).toEqual([]);
  });

  it("preserves cross-stay isolation when accepting a dated tie against an undated-tie heir holding prints moved from two stays", async () => {
    write(home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, on);
      const r2009 = upsertCareerNode(
        { kind: "role", name: "Systems developer", identityKey: "role:sys-2009", validFrom: "2009", attributes: { suggestionEmployer: "Gullwing Ferries", suggestionEmployerId: emp.id }, confirmationState: "owner_confirmed" },
        on,
      );
      const r2014 = upsertCareerNode(
        { kind: "role", name: "Systems developer", identityKey: "role:sys-2014", validFrom: "2014", attributes: { suggestionEmployer: "Gullwing Ferries", suggestionEmployerId: emp.id }, confirmationState: "owner_confirmed" },
        on,
      );
      linkCareerNodes({ fromId: r2009.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);
      linkCareerNodes({ fromId: r2014.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);
      upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "owner_confirmed" }, on);
      indexFacts(db);
    });

    const tie2009: Tie = { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" } };
    const tie2014: Tie = { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2014" } };
    const tieOpen: Tie = { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" } };

    const a1 = addTiePaper(tie2009, "2009 CV: Systems developer at Gullwing Ferries used Ledgerline.");
    const a2 = addTiePaper(tie2009, "2009 Ref: Systems developer at Gullwing Ferries with Ledgerline.");
    const b1 = addTiePaper(tie2014, "2014 CV: Systems developer at Gullwing Ferries used Ledgerline.");
    const b2 = addTiePaper(tie2014, "2014 Ref: Systems developer at Gullwing Ferries with Ledgerline.");
    const open = addTiePaper(tieOpen, "Summary: Systems developer at Gullwing Ferries used Ledgerline.");

    const p1 = await run("careful");
    expect(p1.taken).toBe(2);
    await undoAuto(home, { pass: p1.pass }, OPEN);

    // Forget all dated papers -> both prints move onto the undated heir `open`.
    for (const item of [a1, a2, b1, b2]) forget(home, item.link, { now: T1 });
    expect(rows("SELECT suggestion_id FROM undone")).toEqual([{ suggestion_id: open.id }, { suggestion_id: open.id }]);
    const kept = JSON.stringify(rows("SELECT print FROM undone"));
    for (const tie of [tie2009, tie2014]) expect(kept).not.toContain(undonePrint(tie));

    // No year of a forgotten paper can be guessed back from what the heir keeps (kept-prints.ts). So nobody can tell any more
    // which of the two is the 2009 one: both stay after a yes to a new 2009 tie, and the 2014 stay is still out.
    const new2009 = addTiePaper(tie2009, "2009 Bio: Systems developer at Gullwing Ferries ran Ledgerline.");
    accept(home, [new2009.id], { now: T1 });
    expect(rows("SELECT suggestion_id FROM undone")).toEqual([{ suggestion_id: open.id }, { suggestion_id: open.id }]);

    // New 2014 papers are STILL skipped: the heir remembers that it was undone.
    addTiePaper(tie2014, "2014 Bio: Systems developer at Gullwing Ferries ran Ledgerline.");
    addTiePaper(tie2014, "2014 Note: Systems developer at Gullwing Ferries used Ledgerline.");
    expect(await run("careful", { now: T2 })).toMatchObject({ taken: 0 });
  });

  it("Case A: Pass 1 (made=1) + Pass 2 (made=0) on same Role + addEmployerEdges + owner confirms role_at -> undoAuto({ all: true }) keeps Role and owner-confirmed role_at edge", async () => {
    const roleChange: FactChange = { do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" };
    twoFactPapers(roleChange, "case-a-p1");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);

    // Pass 2 adds more evidence to the same Role (made=0).
    twoFactPapers(roleChange, "case-a-p2");
    const p2 = await run("careful", { now: T1 });
    expect(p2.taken).toBe(1);

    expect(rows("SELECT id, made FROM auto_accepts ORDER BY id")).toEqual([
      { id: 1, made: 1 },
      { id: 2, made: 0 },
    ]);

    // addEmployerEdges creates role_at edge (proposed) and stores it on both passes' suggestions.
    write(home, (db) => {
      addEmployerEdges(db, T1);
    });
    const roleAt = liveEdges().find((e) => e.relation === "role_at")!;
    expect(roleAt).toMatchObject({ relation: "role_at", confirmation_state: "proposed" });

    // Owner confirms the role_at edge.
    write(home, (db) => {
      confirmCareerRows({ edgeIds: [Number(roleAt.id)] }, { db, now: T2 });
    });

    // undoAuto({ all: true }) processes id=2 (made=0) before id=1 (made=1); neither may downgrade or delete the owner-confirmed edge or Role.
    const undone = await undoAuto(home, { all: true }, OPEN);
    expect(undone.undone).toEqual([]);
    expect(undone.kept).toEqual([
      expect.objectContaining({ id: 2, name: "Deck Officer", reason: "confirmed by the owner" }),
      expect.objectContaining({ id: 1, name: "Deck Officer", reason: "confirmed by the owner" }),
    ]);
    expect(liveFacts().filter((f) => f.kind === "role")).toHaveLength(1);
    expect(liveEdges().find((e) => e.id === roleAt.id)).toMatchObject({
      id: roleAt.id,
      relation: "role_at",
      confirmation_state: "owner_confirmed",
    });
  });

  it("Case B (confirm & withdraw): pre-existing inferred Role + Pass 1 (made=0) + addEmployerEdges + owner confirms or withdraws role_at -> undoAuto keeps the edge intact", async () => {
    const seedInferredRole = () => {
      const { roleId } = write(home, (db) => {
        const on = { db, now: NOW };
        const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "proposed" }, on);
        const role = upsertCareerNode(
          {
            kind: "role",
            name: "Deck Officer",
            validFrom: "2020",
            attributes: { suggestionEmployer: "Gullwing Ferries", suggestionEmployerId: emp.id },
            confirmationState: "inferred",
          },
          on,
        );
        indexFacts(db);
        return { roleId: role.id };
      });
      return roleId;
    };

    // Subcase 1: owner confirms role_at -> undoAuto keeps Pass 1 and preserves owner_confirmed edge.
    const roleId1 = seedInferredRole();
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" }, "case-b-confirm");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);
    expect(rows("SELECT id, made FROM auto_accepts")).toEqual([{ id: 1, made: 0 }]);

    write(home, (db) => {
      addEmployerEdges(db, T1);
    });
    const edge1 = liveEdges().find((e) => e.relation === "role_at")!;
    write(home, (db) => {
      confirmCareerRows({ edgeIds: [Number(edge1.id)] }, { db, now: T2 });
    });

    const undoneConfirm = await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(undoneConfirm.undone).toEqual([]);
    expect(undoneConfirm.kept).toEqual([
      expect.objectContaining({ id: 1, name: "Deck Officer", reason: "confirmed by the owner" }),
    ]);
    expect(liveEdges().find((e) => e.id === edge1.id)).toMatchObject({
      id: edge1.id,
      from_id: roleId1,
      relation: "role_at",
      confirmation_state: "owner_confirmed",
    });

    // Subcase 2 (fresh twin in same test): owner withdraws role_at -> undoAuto keeps Pass 1 and preserves withdrawn edge row.
    fs.rmSync(home, { recursive: true, force: true });
    const db2 = createTwin(twinDbPath(home), "own");
    setMeta(db2, "owner_names", JSON.stringify(["Marlo Quill"]));
    db2.close();

    const roleId2 = seedInferredRole();
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" }, "case-b-withdraw");
    const p2 = await run("careful");
    expect(p2.taken).toBe(1);
    expect(rows("SELECT id, made FROM auto_accepts")).toEqual([{ id: 1, made: 0 }]);

    write(home, (db) => {
      addEmployerEdges(db, T1);
    });
    const edge2 = liveEdges().find((e) => e.relation === "role_at")!;
    write(home, (db) => {
      invalidateCareerEdge(Number(edge2.id), { db, now: T2 });
    });

    const undoneWithdraw = await undoAuto(home, { pass: p2.pass }, OPEN);
    expect(undoneWithdraw.undone).toEqual([]);
    expect(undoneWithdraw.kept).toEqual([
      expect.objectContaining({ id: 1, name: "Deck Officer", reason: "you said no to it since" }),
    ]);
    expect(rows("SELECT id, from_id, relation, invalidated_at FROM career_edges WHERE id = ?", Number(edge2.id))).toEqual([
      { id: edge2.id, from_id: roleId2, relation: "role_at", invalidated_at: T2 },
    ]);

    // Subcase 3: extra evidence added directly to pass-created role_at -> undoAuto keeps Pass 1 and preserves the edge + extra evidence.
    fs.rmSync(home, { recursive: true, force: true });
    const db3 = createTwin(twinDbPath(home), "own");
    setMeta(db3, "owner_names", JSON.stringify(["Marlo Quill"]));
    db3.close();

    seedInferredRole();
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" }, "case-b-extra");
    const p3 = await run("careful");
    expect(p3.taken).toBe(1);
    write(home, (db) => {
      addEmployerEdges(db, T1);
    });
    const edge3 = liveEdges().find((e) => e.relation === "role_at")!;
    const extraEvId = write(home, (db) =>
      addCareerEvidence(
        { edgeId: Number(edge3.id) },
        { sourceKind: "document", source: "owner:note#1", passage: "Owner note on role_at edge." },
        { db, now: T2 },
      ).id,
    );

    const undoneExtra = await undoAuto(home, { pass: p3.pass }, OPEN);
    expect(undoneExtra.undone).toEqual([]);
    expect(undoneExtra.kept).toEqual([
      expect.objectContaining({ id: 1, name: "Deck Officer", reason: "something was added to it since" }),
    ]);
    expect(liveEdges().find((e) => e.id === edge3.id)).toMatchObject({ id: edge3.id, relation: "role_at" });
    expect(rows("SELECT id FROM career_evidence WHERE id = ?", extraEvId)).toEqual([{ id: extraEvId }]);
  });

  it("made=0 undo without owner edits still cleanly removes ONLY its own copied evidence and untouched pass-created role_at edge", async () => {
    const roleChange: FactChange = { do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" };

    // 1. Pass 1 (made=1) + Pass 2 (made=0) + addEmployerEdges, untouched -> undoing only Pass 2 removes only Pass 2's evidence, leaving Role and role_at with Pass 1's evidence; undoing Pass 1 then removes both.
    twoFactPapers(roleChange, "clean-p1");
    const p1 = await run("careful");
    twoFactPapers(roleChange, "clean-p2");
    const p2 = await run("careful", { now: T1 });
    write(home, (db) => {
      addEmployerEdges(db, T1);
    });
    const roleAt = liveEdges().find((e) => e.relation === "role_at")!;
    expect(rows("SELECT id FROM career_evidence WHERE target = ?", `edge:${roleAt.id}`)).toHaveLength(4);

    const u2 = await undoAuto(home, { pass: p2.pass }, OPEN);
    expect(u2.undone).toEqual([2]);
    expect(u2.kept).toEqual([]);
    expect(liveEdges().find((e) => e.id === roleAt.id)).toMatchObject({ id: roleAt.id, confirmation_state: "proposed" });
    expect(rows("SELECT id FROM career_evidence WHERE target = ?", `edge:${roleAt.id}`)).toHaveLength(2);

    const u1 = await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(u1.undone).toEqual([1]);
    expect(u1.kept).toEqual([]);
    expect(liveFacts()).toEqual([]);
    expect(liveEdges()).toEqual([]);

    // 2. Pre-existing inferred Role + Pass 1 (made=0) + addEmployerEdges, untouched -> undoing Pass 1 removes the pass-created edge while preserving the inferred Role.
    const inferredRoleChange: FactChange = { do: "fact", kind: "role", name: "Harbour Master", employer: "Quill Kilns", from: "2019" };
    const { roleId } = write(home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Quill Kilns", confirmationState: "proposed" }, on);
      const role = upsertCareerNode(
        {
          kind: "role",
          name: "Harbour Master",
          validFrom: "2019",
          attributes: { suggestionEmployer: "Quill Kilns", suggestionEmployerId: emp.id },
          confirmationState: "inferred",
        },
        on,
      );
      indexFacts(db);
      return { roleId: role.id };
    });
    twoFactPapers(inferredRoleChange, "clean-inferred");
    const p3 = await run("careful", { now: T1 });
    expect(p3.taken).toBe(1);
    write(home, (db) => {
      addEmployerEdges(db, T1);
    });
    expect(liveEdges().filter((e) => e.relation === "role_at")).toHaveLength(1);

    const u3 = await undoAuto(home, { pass: p3.pass }, OPEN);
    expect(u3.undone).toHaveLength(1);
    expect(u3.kept).toEqual([]);
    expect(liveEdges().filter((e) => e.relation === "role_at")).toEqual([]);
    expect(liveFacts().find((f) => f.id === roleId)).toMatchObject({ id: roleId, confirmation_state: "inferred" });

    // 3. Pre-existing owner_confirmed role_at edge + Pass 1 (made=0) + writeEmployerEdge (was: null, wasState: "owner_confirmed") -> undoAuto cleanly removes ONLY Pass 1's copied evidence while preserving the pre-existing owner_confirmed edge.
    const preConfirmedRoleChange: FactChange = { do: "fact", kind: "role", name: "Signal Keeper", employer: "Quill Kilns", from: "2018" };
    const { preEdgeId, preEdgeEvId } = write(home, (db) => {
      const on = { db, now: NOW };
      const emp = upsertCareerNode({ kind: "employer", name: "Quill Kilns", confirmationState: "owner_confirmed" }, on);
      const role = upsertCareerNode(
        {
          kind: "role",
          name: "Signal Keeper",
          validFrom: "2018",
          attributes: { suggestionEmployer: "Quill Kilns", suggestionEmployerId: emp.id },
          confirmationState: "inferred",
        },
        on,
      );
      const edge = linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);
      const ev = addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: "owner:existing#1", passage: "Pre-existing edge evidence." }, on);
      indexFacts(db);
      return { preEdgeId: edge.id, preEdgeEvId: ev.id };
    });
    twoFactPapers(preConfirmedRoleChange, "clean-pre-confirmed");
    const p4 = await run("careful", { now: T1 });
    expect(p4.taken).toBe(1);
    // takeInIn automatically called writeEmployerEdge for both backing suggestions, copying both passages onto edge:preEdgeId.
    expect(rows("SELECT id FROM career_evidence WHERE target = ?", `edge:${preEdgeId}`)).toHaveLength(3);

    const u4 = await undoAuto(home, { pass: p4.pass }, OPEN);
    expect(u4.undone).toHaveLength(1);
    expect(u4.kept).toEqual([]);
    expect(liveEdges().find((e) => e.id === preEdgeId)).toMatchObject({ id: preEdgeId, confirmation_state: "owner_confirmed" });
    expect(rows("SELECT id FROM career_evidence WHERE target = ?", `edge:${preEdgeId}`)).toEqual([{ id: preEdgeEvId }]);
  });

  it("sequential undo of Pass 1 (Role creating madeEmployer) then Pass 2 (Employer) leaves zero orphaned employers", async () => {
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" }, "seq-role");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);

    twoFactPapers({ do: "fact", kind: "employer", name: "Gullwing Ferries" }, "seq-emp");
    const p2 = await run("careful", { now: T1 });
    expect(p2.taken).toBe(1);

    // Undo Pass 1 first: Gullwing Ferries stays alive because Pass 2 still rests on it.
    const u1 = await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(u1.undone).toHaveLength(1);
    expect(u1.kept).toEqual([]);
    expect(liveFacts().map((f) => [f.kind, f.name])).toEqual([["employer", "Gullwing Ferries"]]);
    expect(liveEdges()).toEqual([]);

    // Undo Pass 2 next: Gullwing Ferries is cleanly deleted with zero orphans.
    const u2 = await undoAuto(home, { pass: p2.pass }, OPEN);
    expect(u2.undone).toHaveLength(1);
    expect(u2.kept).toEqual([]);
    expect(liveFacts()).toEqual([]);
    expect(liveEdges()).toEqual([]);
  });

  it("PR #283 finding 1: Pass 2 explicit Employer stays made=0 on auto madeEmployer so Pass 2->Pass 1 and 3-pass (Role1->Employer->Role2) undo cleanly", async () => {
    // Subcase A: Pass 1 Role (madeEmployer) -> Pass 2 Employer -> undo Pass 2 FIRST -> undo Pass 1.
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Gullwing Ferries", from: "2020" }, "f1a-role");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);

    twoFactPapers({ do: "fact", kind: "employer", name: "Gullwing Ferries" }, "f1a-emp");
    const p2 = await run("careful", { now: T1 });
    expect(p2.taken).toBe(1);
    expect(rows("SELECT made FROM auto_accepts WHERE pass_id = ?", p2.pass)).toEqual([{ made: 0 }]);

    const u2 = await undoAuto(home, { pass: p2.pass }, OPEN);
    expect(u2.undone).toHaveLength(1);
    expect(u2.kept).toEqual([]);
    // Gullwing Ferries and Deck Officer's role_at edge remain intact for Pass 1.
    expect(liveFacts().map((f) => [f.kind, f.name]).sort()).toEqual([
      ["employer", "Gullwing Ferries"],
      ["role", "Deck Officer"],
    ]);
    expect(liveEdges().filter((e) => e.relation === "role_at")).toHaveLength(1);

    const u1 = await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(u1.undone).toHaveLength(1);
    expect(u1.kept).toEqual([]);
    expect(liveFacts()).toEqual([]);
    expect(liveEdges()).toEqual([]);

    // Subcase B: 3-pass (Role1 -> Employer -> Role2) -> undo Pass 1 -> undo Pass 2 -> undo Pass 3.
    twoFactPapers({ do: "fact", kind: "role", name: "Kiln Stoker", employer: "Moorhen Press", from: "2018" }, "f1b-r1");
    const b1 = await run("careful", { now: T1 });
    expect(b1.taken).toBe(1);

    twoFactPapers({ do: "fact", kind: "employer", name: "Moorhen Press" }, "f1b-emp");
    const b2 = await run("careful", { now: T2 });
    expect(b2.taken).toBe(1);

    twoFactPapers({ do: "fact", kind: "role", name: "Kiln Foreman", employer: "Moorhen Press", from: "2020" }, "f1b-r2");
    const b3 = await run("careful", { now: "2026-07-04T10:00:00.000Z" });
    expect(b3.taken).toBe(1);

    const ub1 = await undoAuto(home, { pass: b1.pass }, OPEN);
    expect(ub1.undone).toHaveLength(1);
    expect(ub1.kept).toEqual([]);

    const ub2 = await undoAuto(home, { pass: b2.pass }, OPEN);
    expect(ub2.undone).toHaveLength(1);
    expect(ub2.kept).toEqual([]);
    expect(liveFacts().map((f) => [f.kind, f.name]).sort()).toEqual([
      ["employer", "Moorhen Press"],
      ["role", "Kiln Foreman"],
    ]);
    expect(liveEdges().filter((e) => e.relation === "role_at")).toHaveLength(1);

    const ub3 = await undoAuto(home, { pass: b3.pass }, OPEN);
    expect(ub3.undone).toHaveLength(1);
    expect(ub3.kept).toEqual([]);
    expect(liveFacts()).toEqual([]);
    expect(liveEdges()).toEqual([]);
    expect(read((db) => listFacts(db, { waiting: true }).items)).toEqual([]);
  });

  it("PR #283 finding 2: keptLines returns [] for single-pass Employer + Role with zero owner edits, and protects Employer when Role is confirmed or a manual edge is added", async () => {
    // Single careful pass taking both Employer "Solstice Co" (made=1) and Role "Deck Officer" at "Solstice Co".
    twoFactPapers({ do: "fact", kind: "employer", name: "Solstice Co" }, "f2-emp");
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, "f2-role");
    const p1 = await run("careful");
    expect(p1.taken).toBe(2);
    expect(liveEdges().filter((e) => e.relation === "role_at")).toHaveLength(1);

    // Zero owner edits -> keptLines must be empty.
    expect(read((db) => keptLines(db))).toEqual([]);

    // Undoing ONLY the Employer line while the auto Role still rests on it keeps Employer so Role's role_at edge is never stranded.
    const empAcceptId = Number(rows("SELECT id FROM auto_accepts WHERE line_kind = 'employer'")[0]!.id);
    const uEmpOnly = await undoAuto(home, { line: empAcceptId }, OPEN);
    expect(uEmpOnly.undone).toEqual([]);
    expect(uEmpOnly.kept).toEqual([expect.objectContaining({ id: empAcceptId, name: "Solstice Co", reason: "something was added to it since" })]);
    expect(liveEdges().filter((e) => e.relation === "role_at")).toHaveLength(1);

    // Full undo removes both cleanly with kept: [].
    const uAll = await undoAuto(home, { all: true }, OPEN);
    expect(uAll.kept).toEqual([]);
    expect(uAll.undone).toHaveLength(2);
    expect(liveFacts()).toEqual([]);
    expect(liveEdges()).toEqual([]);

    // Subcase B: owner confirms Role -> keptLines protects BOTH Role and Employer, matching undoAuto({ all: true }).
    const homeConfirm = path.join(root, "f2-confirm");
    const dbConfirm = createTwin(twinDbPath(homeConfirm), "own");
    setMeta(dbConfirm, "owner_names", JSON.stringify(["Marlo Quill"]));
    dbConfirm.close();
    const seedTwo = (targetHome: string, change: FactChange, stem: string) => {
      const label = change.employer ? `${change.name} at ${change.employer}` : change.name;
      for (const n of [1, 2]) {
        const d = addDocument(targetHome, { name: `${stem}-${n}.txt`, text: `${label} (source ${n}).` }, { now: NOW });
        suggest(targetHome, { source: `${d.link}#line=1`, change, passage: `${label} (source ${n}).` }, { now: NOW });
      }
    };
    seedTwo(homeConfirm, { do: "fact", kind: "employer", name: "Solstice Co" }, "f2c-emp");
    seedTwo(homeConfirm, { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, "f2c-role");
    await runAuto(homeConfirm, { level: "careful", now: NOW, ...OPEN });
    const roleConfirmId = (() => {
      const db = openTwin(homeConfirm);
      try {
        return Number((db.prepare("SELECT id FROM career_nodes WHERE kind = 'role' AND name = 'Deck Officer'").get() as { id: number }).id);
      } finally {
        db.close();
      }
    })();
    sayYesToFact(homeConfirm, roleConfirmId, { now: T1 });
    const keptConfirm = (() => {
      const db = openTwin(homeConfirm);
      try {
        return keptLines(db);
      } finally {
        db.close();
      }
    })();
    expect(keptConfirm).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Deck Officer", reason: "confirmed by the owner" }),
        expect.objectContaining({ name: "Solstice Co", reason: "something was added to it since" }),
      ]),
    );
    expect(keptConfirm).toHaveLength(2);
    const undoConfirm = await undoAuto(homeConfirm, { all: true }, OPEN);
    expect(undoConfirm.undone).toEqual([]);
    expect(undoConfirm.kept).toHaveLength(2);

    // Subcase C: owner adds a manual edge to Solstice Co -> keptLines protects Solstice Co (while Role is not kept).
    const homeManual = path.join(root, "f2-manual");
    const dbManual = createTwin(twinDbPath(homeManual), "own");
    setMeta(dbManual, "owner_names", JSON.stringify(["Marlo Quill"]));
    dbManual.close();
    seedTwo(homeManual, { do: "fact", kind: "employer", name: "Solstice Co" }, "f2m-emp");
    seedTwo(homeManual, { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, "f2m-role");
    await runAuto(homeManual, { level: "careful", now: NOW, ...OPEN });
    write(homeManual, (db) => {
      const empId = Number((db.prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = 'Solstice Co'").get() as { id: number }).id);
      const skill = upsertCareerNode({ kind: "skill", name: "Navigation", confirmationState: "owner_confirmed" }, { db, now: T1 });
      linkCareerNodes({ fromId: empId, toId: skill.id, relation: "uses_skill", confirmationState: "owner_confirmed" }, { db, now: T1 });
    });
    const keptManual = (() => {
      const db = openTwin(homeManual);
      try {
        return keptLines(db);
      } finally {
        db.close();
      }
    })();
    expect(keptManual).toEqual([expect.objectContaining({ name: "Solstice Co", reason: "something was added to it since" })]);
  });

  it("PR #283 finding 3: Pass 1 Role (madeEmployer) -> Pass 2 Tie (Skill -> Employer) -> undo Pass 1 -> undo Pass 2 leaves zero orphaned madeEmployer", async () => {
    // Seed an existing confirmed skill so Pass 2 only takes the Skill -> Employer tie.
    const skillId = write(home, (db) => {
      const skill = upsertCareerNode({ kind: "skill", name: "Rust", confirmationState: "owner_confirmed" }, { db, now: NOW });
      indexFacts(db);
      return skill.id;
    });

    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, "f3-role");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);

    const tieChange: Tie = { do: "tie", kind: "skill", name: "Rust", to: { kind: "employer", name: "Solstice Co" } };
    const t1 = addDocument(home, { name: "f3-tie-1.txt", text: "Solstice Co\nBuilt services in Rust at Solstice Co." }, { now: T1 });
    const t2 = addDocument(home, { name: "f3-tie-2.txt", text: "Solstice Co\nUsed Rust for Solstice Co tooling." }, { now: T1 });
    suggest(home, { source: `${t1.link}#line=2`, change: tieChange, passage: "Built services in Rust at Solstice Co." }, { now: T1 });
    suggest(home, { source: `${t2.link}#line=2`, change: tieChange, passage: "Used Rust for Solstice Co tooling." }, { now: T1 });
    const p2 = await run("careful", { now: T1 });
    expect(p2.taken).toBe(1);
    expect(liveEdges().filter((e) => e.relation === "uses_skill")).toHaveLength(1);

    // Undo Pass 1 first: Solstice Co stays alive because Pass 2's uses_skill tie still reaches it.
    const u1 = await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(u1.undone).toHaveLength(1);
    expect(u1.kept).toEqual([]);
    expect(liveFacts().some((f) => f.kind === "employer" && f.name === "Solstice Co")).toBe(true);

    // Undo Pass 2 next: the empty auto madeEmployer Solstice Co must be cleanly removed (zero orphans, zero waiting facts).
    const u2 = await undoAuto(home, { pass: p2.pass }, OPEN);
    expect(u2.undone).toHaveLength(1);
    expect(u2.kept).toEqual([]);
    expect(liveFacts().map((f) => [f.id, f.kind, f.name])).toEqual([[skillId, "skill", "Rust"]]);
    expect(liveEdges()).toEqual([]);
    expect(read((db) => listFacts(db, { waiting: true }).items)).toEqual([]);
  });

  it("PR #283 delta finding 1: interleaved 3-pass undo (Role1 -> Employer/Tie -> undo P1 -> Role2 -> undo P2 -> undo P3) leaves zero orphaned autoMadeEmployer", async () => {
    // Subcase A: Pass 1 Role1 -> Pass 2 Employer -> undo Pass 1 -> Pass 3 Role2 -> undo Pass 2 -> undo Pass 3.
    twoFactPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, "d1a-role1");
    const p1 = await run("careful");
    expect(p1.taken).toBe(1);

    twoFactPapers({ do: "fact", kind: "employer", name: "Solstice Co" }, "d1a-emp");
    const p2 = await run("careful", { now: T1 });
    expect(p2.taken).toBe(1);

    const u1 = await undoAuto(home, { pass: p1.pass }, OPEN);
    expect(u1.undone).toHaveLength(1);
    expect(u1.kept).toEqual([]);
    expect(liveFacts().some((f) => f.kind === "employer" && f.name === "Solstice Co")).toBe(true);

    twoFactPapers({ do: "fact", kind: "role", name: "Chief Mate", employer: "Solstice Co", from: "2022" }, "d1a-role2");
    const p3 = await run("careful", { now: T2 });
    expect(p3.taken).toBe(1);

    const u2 = await undoAuto(home, { pass: p2.pass }, OPEN);
    expect(u2.undone).toHaveLength(1);
    expect(u2.kept).toEqual([]);
    // While Role2 (Pass 3) still rests on Solstice Co, Solstice Co must remain live with evidence and state 'taken_in' (never 0-evidence 'waits').
    const empMid = liveFacts().find((f) => f.kind === "employer" && f.name === "Solstice Co");
    expect(empMid).toBeDefined();
    expect(read((db) => stateOf(db, { nodeId: Number(empMid!.id) }))).toEqual({ state: "taken_in", takenIn: true });
    expect(
      read((db) => (db.prepare("SELECT COUNT(*) AS n FROM career_evidence WHERE target = ?").get(`node:${empMid!.id}`) as { n: number }).n),
    ).toBeGreaterThan(0);
    expect(read((db) => listFacts(db, { waiting: true }).items)).toEqual([]);

    const u3 = await undoAuto(home, { pass: p3.pass }, OPEN);
    expect(u3.undone).toHaveLength(1);
    expect(u3.kept).toEqual([]);
    expect(liveFacts()).toEqual([]);
    expect(liveEdges()).toEqual([]);
    expect(read((db) => listFacts(db, { waiting: true }).items)).toEqual([]);

    // Subcase C: sayNoToFact on madeEmployer -> undoAuto Role1 preserves withdrawn employer refusal.
    const homeWithdraw = path.join(root, "d3-withdraw");
    const dbW = createTwin(twinDbPath(homeWithdraw), "own");
    setMeta(dbW, "owner_names", JSON.stringify(["Marlo Quill"]));
    dbW.close();
    const wa = addDocument(homeWithdraw, { name: "w-a.txt", text: "Deck Officer at Solstice Co\nWorked at Solstice Co." }, { now: NOW });
    const wb = addDocument(homeWithdraw, { name: "w-b.txt", text: "Deck Officer at Solstice Co\nServed at Solstice Co." }, { now: NOW });
    suggest(homeWithdraw, { source: `${wa.link}#line=1`, change: { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, passage: "Deck Officer at Solstice Co" }, { now: NOW });
    suggest(homeWithdraw, { source: `${wb.link}#line=1`, change: { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, passage: "Deck Officer at Solstice Co" }, { now: NOW });
    const wp1 = await runAuto(homeWithdraw, { level: "careful", now: NOW, ...OPEN });
    expect(wp1.taken).toBe(1);
    const wEmpId = (() => {
      const db = openTwin(homeWithdraw);
      try {
        return Number((db.prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = 'Solstice Co'").get() as { id: number }).id);
      } finally {
        db.close();
      }
    })();
    sayNoToFact(homeWithdraw, wEmpId, { now: T1 });
    await undoAuto(homeWithdraw, { pass: wp1.pass }, OPEN);
    const dbWCheck = openTwin(homeWithdraw);
    try {
      const wRow = dbWCheck.prepare("SELECT id, invalidated_at FROM career_nodes WHERE id = ?").get(wEmpId) as
        | { id: number; invalidated_at: string | null }
        | undefined;
      expect(wRow?.id).toBe(wEmpId);
      expect(wRow?.invalidated_at).not.toBeNull();
    } finally {
      dbWCheck.close();
    }

    // Subcase D: auto Role1 -> owner accept Employer (and Tie) -> undoAuto P1 -> owner takeBack Employer (and Tie) leaves zero orphaned autoMadeEmployer.
    const homeOwnerEmp = path.join(root, "d3-owner-emp");
    const dbOE = createTwin(twinDbPath(homeOwnerEmp), "own");
    setMeta(dbOE, "owner_names", JSON.stringify(["Marlo Quill"]));
    dbOE.close();
    const oea = addDocument(homeOwnerEmp, { name: "oe-a.txt", text: "Deck Officer at Solstice Co\nWorked at Solstice Co." }, { now: NOW });
    const oeb = addDocument(homeOwnerEmp, { name: "oe-b.txt", text: "Deck Officer at Solstice Co\nServed at Solstice Co." }, { now: NOW });
    suggest(homeOwnerEmp, { source: `${oea.link}#line=1`, change: { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, passage: "Deck Officer at Solstice Co" }, { now: NOW });
    suggest(homeOwnerEmp, { source: `${oeb.link}#line=1`, change: { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, passage: "Deck Officer at Solstice Co" }, { now: NOW });
    const oep1 = await runAuto(homeOwnerEmp, { level: "careful", now: NOW, ...OPEN });
    expect(oep1.taken).toBe(1);
    const oec = addDocument(homeOwnerEmp, { name: "oe-c.txt", text: "Solstice Co\nAbout Solstice Co." }, { now: T1 });
    suggest(homeOwnerEmp, { source: `${oec.link}#line=1`, change: { do: "fact", kind: "employer", name: "Solstice Co" }, passage: "Solstice Co" }, { now: T1 });
    const empSug = (() => {
      const db = openTwin(homeOwnerEmp);
      try {
        return listSuggestions(db, "waiting").find((s) => s.change.do === "fact" && s.change.kind === "employer")!;
      } finally {
        db.close();
      }
    })();
    accept(homeOwnerEmp, [empSug.id], { now: T1 });
    await undoAuto(homeOwnerEmp, { pass: oep1.pass }, OPEN);
    takeBack(homeOwnerEmp, empSug.id);
    const dbOECheck = openTwin(homeOwnerEmp);
    try {
      expect(dbOECheck.prepare("SELECT id FROM career_nodes WHERE invalidated_at IS NULL").all()).toEqual([]);
      expect(listFacts(dbOECheck, { waiting: true }).items).toEqual([]);
    } finally {
      dbOECheck.close();
    }

    const homeOwnerTie = path.join(root, "d3-owner-tie");
    const dbOT = createTwin(twinDbPath(homeOwnerTie), "own");
    setMeta(dbOT, "owner_names", JSON.stringify(["Marlo Quill"]));
    const otSkillId = upsertCareerNode({ kind: "skill", name: "Rust", confirmationState: "owner_confirmed" }, { db: dbOT, now: NOW }).id;
    indexFacts(dbOT);
    dbOT.close();
    const ota = addDocument(homeOwnerTie, { name: "ot-a.txt", text: "Deck Officer at Solstice Co\nWorked at Solstice Co." }, { now: NOW });
    const otb = addDocument(homeOwnerTie, { name: "ot-b.txt", text: "Deck Officer at Solstice Co\nServed at Solstice Co." }, { now: NOW });
    suggest(homeOwnerTie, { source: `${ota.link}#line=1`, change: { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, passage: "Deck Officer at Solstice Co" }, { now: NOW });
    suggest(homeOwnerTie, { source: `${otb.link}#line=1`, change: { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, passage: "Deck Officer at Solstice Co" }, { now: NOW });
    const otp1 = await runAuto(homeOwnerTie, { level: "careful", now: NOW, ...OPEN });
    expect(otp1.taken).toBe(1);
    const otc = addDocument(homeOwnerTie, { name: "ot-c.txt", text: "Solstice Co\nBuilt services in Rust at Solstice Co." }, { now: T1 });
    suggest(
      homeOwnerTie,
      { source: `${otc.link}#line=2`, change: { do: "tie", kind: "skill", name: "Rust", to: { kind: "employer", name: "Solstice Co" } }, passage: "Built services in Rust at Solstice Co." },
      { now: T1 },
    );
    const tieSug = (() => {
      const db = openTwin(homeOwnerTie);
      try {
        return listSuggestions(db, "waiting").find((s) => s.change.do === "tie")!;
      } finally {
        db.close();
      }
    })();
    accept(homeOwnerTie, [tieSug.id], { now: T1 });
    await undoAuto(homeOwnerTie, { pass: otp1.pass }, OPEN);
    takeBack(homeOwnerTie, tieSug.id);
    const dbOTCheck = openTwin(homeOwnerTie);
    try {
      expect(dbOTCheck.prepare("SELECT id, kind, name FROM career_nodes WHERE invalidated_at IS NULL").all()).toEqual([
        { id: otSkillId, kind: "skill", name: "Rust" },
      ]);
      expect(dbOTCheck.prepare("SELECT id FROM career_edges WHERE invalidated_at IS NULL").all()).toEqual([]);
      expect(listFacts(dbOTCheck, { waiting: true }).items).toEqual([]);
    } finally {
      dbOTCheck.close();
    }

    // Subcase B: Pass 1 Role1 -> Pass 2 Tie -> undo Pass 1 -> Pass 3 Role2 -> undo Pass 2 -> undo Pass 3.
    const homeTie = path.join(root, "d1-tie");
    const dbTie = createTwin(twinDbPath(homeTie), "own");
    setMeta(dbTie, "owner_names", JSON.stringify(["Marlo Quill"]));
    const skillId = upsertCareerNode({ kind: "skill", name: "Rust", confirmationState: "owner_confirmed" }, { db: dbTie, now: NOW }).id;
    indexFacts(dbTie);
    dbTie.close();

    const seedTwo = (change: Change, stem: string, at: string) => {
      const text =
        change.do === "fact"
          ? `${change.name}${change.employer ? ` at ${change.employer}` : ""}`
          : `${change.name}`;
      const a = addDocument(homeTie, { name: `${stem}-a.txt`, text: `${text}\nFirst note about ${text}.` }, { now: at });
      const b = addDocument(homeTie, { name: `${stem}-b.txt`, text: `${text}\nSecond note about ${text}.` }, { now: at });
      suggest(homeTie, { source: `${a.link}#line=1`, change, passage: text }, { now: at });
      suggest(homeTie, { source: `${b.link}#line=1`, change, passage: text }, { now: at });
    };

    seedTwo({ do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, "d1b-role1", NOW);
    const tp1 = await runAuto(homeTie, { level: "careful", now: NOW, ...OPEN });
    expect(tp1.taken).toBe(1);

    const tieChange: Tie = { do: "tie", kind: "skill", name: "Rust", to: { kind: "employer", name: "Solstice Co" } };
    const td1 = addDocument(homeTie, { name: "d1b-tie-1.txt", text: "Solstice Co\nBuilt services in Rust at Solstice Co." }, { now: T1 });
    const td2 = addDocument(homeTie, { name: "d1b-tie-2.txt", text: "Solstice Co\nUsed Rust for Solstice Co tooling." }, { now: T1 });
    suggest(homeTie, { source: `${td1.link}#line=2`, change: tieChange, passage: "Built services in Rust at Solstice Co." }, { now: T1 });
    suggest(homeTie, { source: `${td2.link}#line=2`, change: tieChange, passage: "Used Rust for Solstice Co tooling." }, { now: T1 });
    const tp2 = await runAuto(homeTie, { level: "careful", now: T1, ...OPEN });
    expect(tp2.taken).toBe(1);

    const tu1 = await undoAuto(homeTie, { pass: tp1.pass }, OPEN);
    expect(tu1.undone).toHaveLength(1);
    expect(tu1.kept).toEqual([]);

    seedTwo({ do: "fact", kind: "role", name: "Chief Mate", employer: "Solstice Co", from: "2022" }, "d1b-role2", T2);
    const tp3 = await runAuto(homeTie, { level: "careful", now: T2, ...OPEN });
    expect(tp3.taken).toBe(1);

    const tu2 = await undoAuto(homeTie, { pass: tp2.pass }, OPEN);
    expect(tu2.undone).toHaveLength(1);
    expect(tu2.kept).toEqual([]);

    const tu3 = await undoAuto(homeTie, { pass: tp3.pass }, OPEN);
    expect(tu3.undone).toHaveLength(1);
    expect(tu3.kept).toEqual([]);

    const dbCheck = openTwin(homeTie);
    try {
      const remaining = dbCheck
        .prepare("SELECT id, kind, name FROM career_nodes WHERE invalidated_at IS NULL ORDER BY id")
        .all() as Array<{ id: number; kind: string; name: string }>;
      expect(remaining).toEqual([{ id: skillId, kind: "skill", name: "Rust" }]);
      expect(dbCheck.prepare("SELECT id FROM career_edges WHERE invalidated_at IS NULL").all()).toEqual([]);
      expect(listFacts(dbCheck, { waiting: true }).items).toEqual([]);
    } finally {
      dbCheck.close();
    }
  });

  it("PR #283 delta finding 2: owner edits on autoMadeEmployer (summary, aliases, dates, facets, manual evidence) are preserved across both 1-pass and 2-pass undo", async () => {
    const cases: Array<{
      name: string;
      edit: (db: DatabaseSync, empId: number) => void;
      assertPreserved: (db: DatabaseSync, empId: number) => void;
    }> = [
      {
        name: "summary",
        edit: (db, empId) => {
          db.prepare("UPDATE career_nodes SET summary = ? WHERE id = ?").run("Regional ferry operator", empId);
        },
        assertPreserved: (db, empId) => {
          const row = db.prepare("SELECT summary FROM career_nodes WHERE id = ?").get(empId) as { summary: string | null } | undefined;
          expect(row?.summary).toBe("Regional ferry operator");
        },
      },
      {
        name: "aliases (employer_spelling)",
        edit: (db, empId) => {
          const row = db.prepare("SELECT attributes FROM career_nodes WHERE id = ?").get(empId) as { attributes: string | null };
          const attrs = row.attributes ? (JSON.parse(row.attributes) as Record<string, unknown>) : {};
          attrs.aliases = ["Solstice Ltd"];
          db.prepare("UPDATE career_nodes SET attributes = ? WHERE id = ?").run(JSON.stringify(attrs), empId);
        },
        assertPreserved: (db, empId) => {
          const row = db.prepare("SELECT attributes FROM career_nodes WHERE id = ?").get(empId) as { attributes: string | null } | undefined;
          expect(row).toBeDefined();
          expect((JSON.parse(row!.attributes!) as Record<string, unknown>).aliases).toEqual(["Solstice Ltd"]);
        },
      },
      {
        name: "valid_from",
        edit: (db, empId) => {
          db.prepare("UPDATE career_nodes SET valid_from = ? WHERE id = ?").run("2020-01", empId);
        },
        assertPreserved: (db, empId) => {
          const row = db.prepare("SELECT valid_from FROM career_nodes WHERE id = ?").get(empId) as { valid_from: string | null } | undefined;
          expect(row?.valid_from).toBe("2020-01");
        },
      },
      {
        name: "career_facets",
        edit: (db, empId) => {
          saveCareerFacet({ nodeId: empId, facet: "domain", status: "answered", value: "Maritime", source: "sosia:owner" }, { db, now: T1 });
        },
        assertPreserved: (db, empId) => {
          const facet = db.prepare("SELECT value FROM career_facets WHERE node_id = ? AND facet = 'domain'").get(empId) as
            | { value: string | null }
            | undefined;
          expect(facet?.value).toBe("Maritime");
        },
      },
      {
        name: "manual evidence",
        edit: (db, empId) => {
          addCareerEvidence(
            { nodeId: empId },
            { sourceKind: "owner", source: "sosia:owner", passage: "Owner note on Solstice Co", ownerConfirmed: false },
            { db, now: T1 },
          );
        },
        assertPreserved: (db, empId) => {
          const ev = db.prepare("SELECT passage FROM career_evidence WHERE target = ? AND source = 'sosia:owner'").get(`node:${empId}`) as
            | { passage: string }
            | undefined;
          expect(ev?.passage).toBe("Owner note on Solstice Co");
        },
      },
    ];

    for (const [idx, scenario] of cases.entries()) {
      // 1-pass path (takeBackEmployer deletes Role1 and checks madeEmployer)
      const h1 = path.join(root, `d2-1pass-${idx}`);
      const d1 = createTwin(twinDbPath(h1), "own");
      setMeta(d1, "owner_names", JSON.stringify(["Marlo Quill"]));
      d1.close();
      const a1 = addDocument(h1, { name: "r1-a.txt", text: "Deck Officer at Solstice Co\nWorked at Solstice Co." }, { now: NOW });
      const b1 = addDocument(h1, { name: "r1-b.txt", text: "Deck Officer at Solstice Co\nServed at Solstice Co." }, { now: NOW });
      suggest(h1, { source: `${a1.link}#line=1`, change: { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, passage: "Deck Officer at Solstice Co" }, { now: NOW });
      suggest(h1, { source: `${b1.link}#line=1`, change: { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, passage: "Deck Officer at Solstice Co" }, { now: NOW });
      const p1 = await runAuto(h1, { level: "careful", now: NOW, ...OPEN });
      expect(p1.taken).toBe(1);

      const empId1 = write(h1, (db) => {
        const id = Number((db.prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = 'Solstice Co'").get() as { id: number }).id);
        scenario.edit(db, id);
        return id;
      });
      await undoAuto(h1, { pass: p1.pass }, OPEN);
      const check1 = openTwin(h1);
      try {
        scenario.assertPreserved(check1, empId1);
      } finally {
        check1.close();
      }

      // 2-pass path (Pass 1 Role1 -> Pass 2 Employer -> undo P1 -> edit emp -> undo P2 -> pruneEmptyAutoMadeEmployer)
      const h2 = path.join(root, `d2-2pass-${idx}`);
      const d2 = createTwin(twinDbPath(h2), "own");
      setMeta(d2, "owner_names", JSON.stringify(["Marlo Quill"]));
      d2.close();
      const r2a = addDocument(h2, { name: "r2-a.txt", text: "Deck Officer at Solstice Co\nWorked at Solstice Co." }, { now: NOW });
      const r2b = addDocument(h2, { name: "r2-b.txt", text: "Deck Officer at Solstice Co\nServed at Solstice Co." }, { now: NOW });
      suggest(h2, { source: `${r2a.link}#line=1`, change: { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, passage: "Deck Officer at Solstice Co" }, { now: NOW });
      suggest(h2, { source: `${r2b.link}#line=1`, change: { do: "fact", kind: "role", name: "Deck Officer", employer: "Solstice Co", from: "2021" }, passage: "Deck Officer at Solstice Co" }, { now: NOW });
      const rp1 = await runAuto(h2, { level: "careful", now: NOW, ...OPEN });
      expect(rp1.taken).toBe(1);

      const e2a = addDocument(h2, { name: "e2-a.txt", text: "Solstice Co\nAbout Solstice Co." }, { now: T1 });
      const e2b = addDocument(h2, { name: "e2-b.txt", text: "Solstice Co\nMore about Solstice Co." }, { now: T1 });
      suggest(h2, { source: `${e2a.link}#line=1`, change: { do: "fact", kind: "employer", name: "Solstice Co" }, passage: "Solstice Co" }, { now: T1 });
      suggest(h2, { source: `${e2b.link}#line=1`, change: { do: "fact", kind: "employer", name: "Solstice Co" }, passage: "Solstice Co" }, { now: T1 });
      const rp2 = await runAuto(h2, { level: "careful", now: T1, ...OPEN });
      expect(rp2.taken).toBe(1);

      await undoAuto(h2, { pass: rp1.pass }, OPEN);
      const empId2 = write(h2, (db) => {
        const id = Number((db.prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = 'Solstice Co'").get() as { id: number }).id);
        scenario.edit(db, id);
        return id;
      });
      await undoAuto(h2, { pass: rp2.pass }, OPEN);
      const check2 = openTwin(h2);
      try {
        scenario.assertPreserved(check2, empId2);
      } finally {
        check2.close();
      }
    }
  });

  it("rich career probe (D34 / rt-75): LinkedIn + startReading + careful pass leaves zero missing employer edges and keeps Pressroom Job Board out of untied", async () => {
    const richHome = path.join(root, "rich-career-d34");
    const career = richCareer();
    makeDemo({ home: richHome, career: "rich" });
    addLinkedInLoose(
      richHome,
      {
        name: "marlo-quill-linkedin",
        files: career.linkedin.map(({ part, csv }) => ({ name: part, bytes: Buffer.from(csv, "utf8") })),
      },
      { now: NOW },
    );

    const scriptedClient: ModelClient = {
      model: "scripted-rich-career",
      async ask(prompt) {
        const match = /^The document is called:\s*(.+)$/m.exec(prompt);
        const name = match?.[1]?.trim() ?? "";
        return career.answers[name] ?? JSON.stringify({ suggestions: [], ties: [] });
      },
    };
    startReading(richHome, scriptedClient, { now: () => Date.parse(NOW) });
    await waitForReading(richHome);
    await runAuto(richHome, { level: "careful", now: T1, ...OPEN });

    const db = openTwin(richHome);
    try {
      // Every active role, project, and outcome naming a suggestionEmployer must have a live role_at / part_of edge.
      const missing = db
        .prepare(
          `SELECT n.id, n.kind, n.name, json_extract(n.attributes, '$.suggestionEmployer') AS emp
           FROM career_nodes n
           WHERE n.invalidated_at IS NULL
             AND n.kind IN ('role', 'project', 'outcome')
             AND TRIM(COALESCE(json_extract(n.attributes, '$.suggestionEmployer'), '')) <> ''
             AND NOT EXISTS (
               SELECT 1 FROM career_edges e
               JOIN career_nodes emp ON emp.id = e.to_id
               WHERE e.from_id = n.id
                 AND e.relation IN ('role_at', 'part_of')
                 AND e.invalidated_at IS NULL
                 AND emp.kind = 'employer'
                 AND emp.invalidated_at IS NULL
             )`,
        )
        .all() as Array<{ id: number; kind: string; name: string; emp: string }>;
      expect(missing).toEqual([]);

      // Pressroom Job Board must exist, link via part_of to Corrigan & Vale Print, and NOT be in trays(db).untied.
      const pressroom = db
        .prepare("SELECT id, confirmation_state FROM career_nodes WHERE kind = 'project' AND name = 'Pressroom Job Board' AND invalidated_at IS NULL")
        .get() as { id: number; confirmation_state: string } | undefined;
      expect(pressroom).toBeDefined();
      const pressroomEdge = db
        .prepare(
          `SELECT e.relation, e.confirmation_state, emp.name AS employer
           FROM career_edges e
           JOIN career_nodes emp ON emp.id = e.to_id
           WHERE e.from_id = ? AND e.invalidated_at IS NULL`,
        )
        .get(pressroom!.id) as { relation: string; confirmation_state: string; employer: string } | undefined;
      expect(pressroomEdge).toEqual({
        relation: "part_of",
        confirmation_state: "proposed",
        employer: "Corrigan & Vale Print",
      });
      expect(trays(db).untied.map((row) => row.name)).not.toContain("Pressroom Job Board");

      // No auto-written employer edge may ever be owner_confirmed.
      const confirmedAutoEdges = db
        .prepare(
          `SELECT e.id FROM career_edges e
           WHERE e.relation IN ('role_at', 'part_of')
             AND e.confirmation_state = 'owner_confirmed'`,
        )
        .all();
      expect(confirmedAutoEdges).toEqual([]);

      // autoOverview resolves real numeric jobIds for active employer-scoped lines.
      const overview = autoOverview(db, OPEN);
      const scopedActive = overview.lines.filter((line) => line.state === "active" && line.employer !== null);
      expect(scopedActive.length).toBeGreaterThan(0);
      for (const line of scopedActive) {
        expect(typeof line.jobId).toBe("number");
      }
    } finally {
      db.close();
    }
  }, 60_000);
});
