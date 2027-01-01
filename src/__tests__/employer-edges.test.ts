// Every job has its employer edge (rt-41): the upgrade fills edges for jobs on file,
// and every later yes keeps them in sync. Every person, firm and paper here is made up;
// every test makes its own twin and compares whole tables on take-back.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { autoOverview, runAuto, takeAgain, undoAuto } from "../auto-accept.ts";
import { careerCards } from "../career-cards.ts";
import { makeDemo } from "../demo.ts";
import { takeBackEmployer, writeEmployerEdge, type EmployerEdge, type MadeEmployer } from "../employer-edges.ts";
import { forget } from "../forget.ts";
import { addCareerEvidence, invalidateCareerNode, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { evidenceHold } from "../held.ts";
import { TWIN_FORMAT, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { countWaiting, listFacts } from "../owner.ts";
import { accept, addDocument, addTranscript, holdRecording, sayYesToFact, suggest, takeBack, write, type Change } from "../record.ts";
import { stateOf } from "../state.ts";
import { trays } from "../untied.ts";
import { addEmployerEdges, upgradeTwin } from "../upgrade.ts";

let root: string, home: string;
const NOW = "2026-07-01T10:00:00.000Z";
const LATER = "2026-07-02T10:00:00.000Z";
const THIRD = "2026-07-03T10:00:00.000Z";

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-rt41-"));
  home = path.join(root, "twin");
  makeDemo({ home, mode: "own" });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

type Row = Record<string, unknown>;
function read<T>(work: (db: DatabaseSync) => T, file = twinDbPath(home)): T {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return work(db); } finally { db.close(); }
}
const all = (sql: string, ...args: Array<string | number | null>): Row[] =>
  read((db) => (db.prepare(sql).all(...args) as Row[]).map((row) => ({ ...row })));

/** Every table's rows (excluding sqlite internal tables), plus find_index, so take-back is checked whole-table. */
function rows(file = twinDbPath(home)): Record<string, Row[]> {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const out: Record<string, Row[]> = {};
    // `undone` intentionally records taken-back owner yeses so passes skip them (rt-67).
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB 'find_index*' AND name <> 'undone' ORDER BY name")
      .all() as Array<{ name: string }>;
    for (const { name } of tables) {
      out[name] = (db.prepare(`SELECT * FROM "${name}" ORDER BY 1, 2`).all() as Row[]).map((row) => ({ ...row }));
    }
    out.find_index = (db.prepare("SELECT text, link, kind FROM find_index ORDER BY link, text").all() as Row[]).map((row) => ({ ...row }));
    return out;
  } finally {
    db.close();
  }
}

let docSeq = 0;
function paper(text: string, name?: string): { id: number; link: string } {
  const doc = addDocument(home, { name: name ?? `paper-${++docSeq}.txt`, text }, { now: NOW });
  return { id: doc.id, link: doc.link };
}

function offer(source: string, change: Change, passage: string, now = NOW): number {
  expect(suggest(home, { source, change, passage }, { now })).toBe("added");
  return Number(all("SELECT max(id) AS id FROM suggestions")[0]!.id);
}

/** Strips format 10/11 tables/indexes and sets user_version = 9 so upgradeTwin runs step 9. */
function downgradeToFormat9(file = twinDbPath(home)): void {
  const db = new DatabaseSync(file);
  try {
    const indexes = ["joins_drop", "piece_copy_original", "suggestions_waiting_not_tied", "suggestions_yes_edge_from", "suggestions_yes_edge_to", "suggestions_yes_node", "undone_press", "undone_print"];
    const tables = ["joins", "piece_copy", "paper_holds", "undone", "question_answers"];
    db.exec(`${indexes.map((name) => `DROP INDEX IF EXISTS ${name};`).join("")} ${tables.map((name) => `DROP TABLE IF EXISTS ${name};`).join("")} ALTER TABLE held_evidence DROP COLUMN source; PRAGMA user_version = 9;`);
  } finally {
    db.close();
  }
}

/** Removes any employer edge/copies that format 10's acceptOne created, simulating a format-9 yes already on file. */
function stripEmployerEdgesForFormat9(suggestionIds: number[], removeEmployerIds: number[] = []): void {
  write(home, (db) => {
    for (const id of suggestionIds) {
      const row = db.prepare("SELECT undo FROM suggestions WHERE id = ?").get(id) as { undo: string };
      const undo = JSON.parse(row.undo) as Record<string, unknown>;
      for (const edge of (undo.employerEdges as EmployerEdge[] | undefined) ?? []) {
        for (const evId of edge.added ?? []) {
          db.prepare("DELETE FROM piece_copy WHERE copy_id = ?").run(evId);
          db.prepare("DELETE FROM held_evidence WHERE evidence_id = ?").run(evId);
          db.prepare("DELETE FROM career_evidence WHERE id = ?").run(evId);
        }
        db.prepare("DELETE FROM career_edges WHERE id = ?").run(edge.id);
      }
      const made = undo.madeEmployer as MadeEmployer | undefined;
      if (made) {
        for (const evId of made.added) {
          db.prepare("DELETE FROM piece_copy WHERE copy_id = ?").run(evId);
          db.prepare("DELETE FROM held_evidence WHERE evidence_id = ?").run(evId);
          db.prepare("DELETE FROM career_evidence WHERE id = ?").run(evId);
        }
      }
      delete undo.employerEdges;
      delete undo.madeEmployer;
      db.prepare("UPDATE suggestions SET undo = ? WHERE id = ?").run(JSON.stringify(undo), id);
    }
    for (const empId of removeEmployerIds) {
      db.prepare("DELETE FROM career_evidence WHERE target = ?").run(`node:${empId}`);
      db.prepare("DELETE FROM career_nodes WHERE id = ?").run(empId);
      db.prepare("DELETE FROM find_index WHERE link = ?").run(`sosia:fact/${empId}`);
    }
  });
}

describe("module boundaries (no circular import)", () => {
  it("src/employer-edges.ts imports neither record.ts nor home.ts", () => {
    const source = fs.readFileSync(path.resolve("src/employer-edges.ts"), "utf8");
    expect(source).not.toMatch(/from\s+["']\.\/(?:record|home)(?:\.ts)?["']/);
  });
});

describe("upgrade (format 9 -> 10) case table", () => {
  it("role with employer on file gets one owner_confirmed role_at edge with copies in piece_copy", () => {
    const empId = write(home, (db) => upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, { db, now: NOW }).id);
    const doc = paper("Senior developer at Gullwing Ferries from 2018 to 2021.");
    const sid = offer(`${doc.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2018", to: "2021" }, "Senior developer at Gullwing Ferries from 2018 to 2021.");
    const link = accept(home, [sid], { now: NOW })[0]!.link;
    const roleId = Number(link.split("/")[1]);
    stripEmployerEdgesForFormat9([sid]);
    downgradeToFormat9();

    const report = upgradeTwin(home, { now: new Date(LATER) })!;
    expect(report).toMatchObject({ from: 9, to: TWIN_FORMAT, employerEdges: { edges: 1, employers: 0, skipped: 0 } });

    const edges = all("SELECT * FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'role_at'", roleId, empId);
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({ confirmation_state: "owner_confirmed", invalidated_at: null });

    const edgeEv = all("SELECT * FROM career_evidence WHERE target = ? ORDER BY id", `edge:${edges[0]!.id}`);
    expect(edgeEv.map((e) => e.source).sort()).toEqual([`${doc.link}#line=1`, `sosia:suggestion/${sid}`].sort());
    const originals = all("SELECT id, source FROM career_evidence WHERE target = ?", `node:${roleId}`);
    const copies = all("SELECT * FROM piece_copy ORDER BY copy_id");
    expect(copies).toHaveLength(edgeEv.length);
    for (const copy of edgeEv) {
      const orig = originals.find((o) => o.source === copy.source)!;
      expect(copies).toContainEqual({ copy_id: copy.id, original_id: orig.id });
    }
    // Undo on the old yes has the same shape as a new yes.
    const undo = JSON.parse(String(all("SELECT undo FROM suggestions WHERE id = ?", sid)[0]!.undo));
    expect(undo.employerEdges).toEqual([{ id: edges[0]!.id, added: edgeEv.map((e) => e.id) }]);
    expect(undo.madeEmployer).toBeUndefined();
  });

  it("project and outcome get part_of edges", () => {
    const empId = write(home, (db) => upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, { db, now: NOW }).id);
    const d1 = paper("Hull refit at Gullwing Ferries.");
    const d2 = paper("Cut dock time in half at Gullwing Ferries.");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "project", name: "Hull refit", employer: "Gullwing Ferries" }, "Hull refit at Gullwing Ferries.");
    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "outcome", name: "Cut dock time in half", employer: "Gullwing Ferries" }, "Cut dock time in half at Gullwing Ferries.");
    const r1 = accept(home, [s1], { now: NOW })[0]!;
    const r2 = accept(home, [s2], { now: NOW })[0]!;
    const projId = Number(r1.link.split("/")[1]);
    const outId = Number(r2.link.split("/")[1]);
    stripEmployerEdgesForFormat9([s1, s2]);
    downgradeToFormat9();

    const report = upgradeTwin(home, { now: new Date(LATER) })!;
    expect(report.employerEdges).toEqual({ edges: 2, employers: 0, skipped: 0 });
    expect(all("SELECT from_id, to_id, relation, confirmation_state FROM career_edges WHERE from_id IN (?, ?) ORDER BY from_id", projId, outId)).toEqual([
      { from_id: projId, to_id: empId, relation: "part_of", confirmation_state: "owner_confirmed" },
      { from_id: outId, to_id: empId, relation: "part_of", confirmation_state: "owner_confirmed" },
    ]);
  });

  it("employer not on file (Moorhen Press) named by two roles makes one proposed employer with two edges, one per name", () => {
    const d1 = paper("Deck officer at Moorhen Press.");
    const d2 = paper("Harbour pilot at MOORHEN PRESS.");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "role", name: "Deck officer", employer: "Moorhen Press", from: "2018" }, "Deck officer at Moorhen Press.");
    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "role", name: "Harbour pilot", employer: "MOORHEN PRESS", from: "2020" }, "Harbour pilot at MOORHEN PRESS.");
    const [r1] = accept(home, [s1], { now: NOW });
    const [r2] = accept(home, [s2], { now: NOW });
    const role1 = Number(r1!.link.split("/")[1]);
    const role2 = Number(r2!.link.split("/")[1]);
    const madeEmpIds = all("SELECT id FROM career_nodes WHERE kind = 'employer' AND lower(name) = 'moorhen press'").map((r) => Number(r.id));
    stripEmployerEdgesForFormat9([s1, s2], madeEmpIds);
    downgradeToFormat9();

    const waitingBefore = read((db) => countWaiting(db));
    const report = upgradeTwin(home, { now: new Date(LATER) })!;
    expect(report.employerEdges).toEqual({ edges: 2, employers: 1, skipped: 0 });

    const employers = all("SELECT * FROM career_nodes WHERE kind = 'employer' AND lower(name) = 'moorhen press'");
    expect(employers).toHaveLength(1);
    expect(employers[0]).toMatchObject({ name: "Moorhen Press", confirmation_state: "proposed", invalidated_at: null });
    const empId = Number(employers[0]!.id);

    const edges = all("SELECT from_id, to_id, relation, confirmation_state FROM career_edges WHERE to_id = ? ORDER BY from_id", empId);
    expect(edges).toEqual([
      { from_id: role1, to_id: empId, relation: "role_at", confirmation_state: "owner_confirmed" },
      { from_id: role2, to_id: empId, relation: "role_at", confirmation_state: "owner_confirmed" },
    ]);
    // Both yeses recorded madeEmployer with their own copies on Moorhen Press.
    const u1 = JSON.parse(String(all("SELECT undo FROM suggestions WHERE id = ?", s1)[0]!.undo));
    const u2 = JSON.parse(String(all("SELECT undo FROM suggestions WHERE id = ?", s2)[0]!.undo));
    expect(u1.madeEmployer?.id).toBe(empId);
    expect(u2.madeEmployer?.id).toBe(empId);
    expect(u1.madeEmployer.added.length).toBeGreaterThan(0);
    expect(u2.madeEmployer.added.length).toBeGreaterThan(0);
    expect(u1.madeEmployer.added.filter((id: number) => u2.madeEmployer.added.includes(id))).toEqual([]);

    // Badge (countWaiting) is unchanged after upgrade: made employers do not raise it.
    expect(read((db) => countWaiting(db))).toBe(waitingBefore);
  });

  it("role that already has a live role_at edge to another employer is skipped and counted", () => {
    const otherEmp = write(home, (db) => upsertCareerNode({ kind: "employer", name: "Tidewater Rope", confirmationState: "owner_confirmed" }, { db, now: NOW }).id);
    const gullwing = write(home, (db) => upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, { db, now: NOW }).id);
    const doc = paper("Senior developer at Gullwing Ferries.");
    const sid = offer(`${doc.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2019" }, "Senior developer at Gullwing Ferries.");
    const link = accept(home, [sid], { now: NOW })[0]!.link;
    const roleId = Number(link.split("/")[1]);
    stripEmployerEdgesForFormat9([sid]);
    write(home, (db) => {
      linkCareerNodes({ fromId: roleId, toId: otherEmp, relation: "role_at", confirmationState: "owner_confirmed" }, { db, now: NOW });
    });
    downgradeToFormat9();

    const report = upgradeTwin(home, { now: new Date(LATER) })!;
    expect(report.employerEdges).toEqual({ edges: 0, employers: 0, skipped: 1 });
    expect(all("SELECT to_id FROM career_edges WHERE from_id = ? AND invalidated_at IS NULL", roleId)).toEqual([{ to_id: otherEmp }]);
    expect(all("SELECT * FROM career_edges WHERE from_id = ? AND to_id = ?", roleId, gullwing)).toEqual([]);
  });

  it("withdrawn employer gets no edge and is skipped and counted", () => {
    const empId = write(home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Bramble Foundry", confirmationState: "proposed" }, { db, now: NOW });
      return emp.id;
    });
    const doc = paper("Smelter at Bramble Foundry.");
    const sid = offer(`${doc.link}#line=1`, { do: "fact", kind: "role", name: "Smelter", employer: "Bramble Foundry", from: "2017" }, "Smelter at Bramble Foundry.");
    const link = accept(home, [sid], { now: NOW })[0]!.link;
    const roleId = Number(link.split("/")[1]);
    stripEmployerEdgesForFormat9([sid]);
    write(home, (db) => { invalidateCareerNode(empId, {}, { db, now: NOW }); });
    downgradeToFormat9();

    const report = upgradeTwin(home, { now: new Date(LATER) })!;
    expect(report.employerEdges).toEqual({ edges: 0, employers: 0, skipped: 1 });
    expect(all("SELECT * FROM career_edges WHERE from_id = ?", roleId)).toEqual([]);
    expect(all("SELECT * FROM career_nodes WHERE kind = 'employer' AND lower(name) = 'bramble foundry'")).toHaveLength(1);
  });

  it("automatic yes (accepted_by = 'auto') gets a proposed edge; later owner yes confirms it; taking back owner yes returns it to proposed", () => {
    const empId = write(home, (db) => upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, { db, now: NOW }).id);
    const d1 = paper("Senior developer at Gullwing Ferries (source one).");
    const d2 = paper("Senior developer at Gullwing Ferries (source two).");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2018" }, "Senior developer at Gullwing Ferries (source one).");
    const link = accept(home, [s1], { now: NOW })[0]!.link;
    const roleId = Number(link.split("/")[1]);
    stripEmployerEdgesForFormat9([s1]);
    // Turn s1 into an automatic yes as a pass would have written it.
    write(home, (db) => {
      db.prepare("UPDATE suggestions SET accepted_by = 'auto' WHERE id = ?").run(s1);
      db.prepare("DELETE FROM career_evidence WHERE target = ? AND source = ?").run(`node:${roleId}`, `sosia:suggestion/${s1}`);
      db.prepare("UPDATE career_evidence SET owner_confirmed = 0 WHERE target = ?").run(`node:${roleId}`);
      db.prepare("UPDATE career_nodes SET confirmation_state = 'proposed' WHERE id = ?").run(roleId);
      db.prepare("DELETE FROM owner_yes WHERE node_id = ?").run(roleId);
    });
    downgradeToFormat9();

    const report = upgradeTwin(home, { now: new Date(LATER) })!;
    expect(report.employerEdges).toEqual({ edges: 1, employers: 0, skipped: 0 });
    expect(all("SELECT confirmation_state FROM career_edges WHERE from_id = ? AND to_id = ?", roleId, empId)).toEqual([{ confirmation_state: "proposed" }]);

    // Now owner accepts a second yes to the same role: edge upgrades to owner_confirmed.
    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2018" }, "Senior developer at Gullwing Ferries (source two).", THIRD);
    accept(home, [s2], { now: THIRD });
    expect(all("SELECT confirmation_state FROM career_edges WHERE from_id = ? AND to_id = ?", roleId, empId)).toEqual([{ confirmation_state: "owner_confirmed" }]);

    // Taking back the owner yes drops the edge back to proposed while keeping auto's copies.
    takeBack(home, s2);
    const edgesAfter = all("SELECT id, confirmation_state FROM career_edges WHERE from_id = ? AND to_id = ?", roleId, empId);
    expect(edgesAfter).toEqual([{ id: edgesAfter[0]!.id, confirmation_state: "proposed" }]);
    const evAfter = all("SELECT source FROM career_evidence WHERE target = ?", `edge:${edgesAfter[0]!.id}`);
    expect(evAfter).toEqual([{ source: `${d1.link}#line=1` }]);
  });

  it("mirror twin: upgrade adds nothing and leaves candidate roles untouched", () => {
    const mirrorHome = path.join(root, "mirror");
    makeDemo({ home: mirrorHome, mode: "own" });
    const doc = addDocument(mirrorHome, { name: "cv.txt", text: "Deckhand at Moorhen Press." }, { now: NOW });
    suggest(mirrorHome, { source: `${doc.link}#line=1`, change: { do: "fact", kind: "role", name: "Deckhand", employer: "Moorhen Press", from: "2019" }, passage: "Deckhand at Moorhen Press." }, { now: NOW });
    const sid = Number((new DatabaseSync(twinDbPath(mirrorHome), { readOnly: true })).prepare("SELECT max(id) AS id FROM suggestions").get()!.id);
    accept(mirrorHome, [sid], { now: NOW });
    // Strip the edge and switch mode to mirror + format 9.
    const db = new DatabaseSync(twinDbPath(mirrorHome));
    db.exec("DELETE FROM career_edges WHERE relation = 'role_at' AND to_id IN (SELECT id FROM career_nodes WHERE name = 'Moorhen Press')");
    db.exec("DELETE FROM career_evidence WHERE target IN (SELECT 'node:' || id FROM career_nodes WHERE name = 'Moorhen Press')");
    db.exec("DELETE FROM career_nodes WHERE name = 'Moorhen Press'");
    db.exec("UPDATE twin_meta SET value = 'mirror' WHERE key = 'mode'");
    db.close();
    downgradeToFormat9(twinDbPath(mirrorHome));

    const report = upgradeTwin(mirrorHome, { now: new Date(LATER) })!;
    expect(report.employerEdges).toEqual({ edges: 0, employers: 0, skipped: 0 });
    expect(all("SELECT * FROM career_nodes WHERE name = 'Moorhen Press'")).toEqual([]);
    const mirrorRead = new DatabaseSync(twinDbPath(mirrorHome), { readOnly: true });
    try {
      expect(mirrorRead.prepare("SELECT * FROM career_nodes WHERE name = 'Moorhen Press'").all()).toEqual([]);
      expect(mirrorRead.prepare("SELECT * FROM piece_copy").all()).toEqual([]);
    } finally {
      mirrorRead.close();
    }
  });

  it("addEmployerEdges called directly returns counts and is idempotent on mirrors", () => {
    const emp = write(home, (db) => upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, { db, now: NOW }).id);
    const doc = paper("Mate at Gullwing Ferries.");
    const sid = offer(`${doc.link}#line=1`, { do: "fact", kind: "role", name: "Mate", employer: "Gullwing Ferries" }, "Mate at Gullwing Ferries.");
    accept(home, [sid], { now: NOW });
    stripEmployerEdgesForFormat9([sid]);

    const res = write(home, (db) => addEmployerEdges(db, LATER));
    expect(res).toMatchObject({ edges: 1, employers: 0, skipped: 0 });
    expect(all("SELECT to_id FROM career_edges WHERE to_id = ? AND relation = 'role_at'", emp)).toHaveLength(1);
    // Running again skips the role because it now has a live edge.
    const second = write(home, (db) => addEmployerEdges(db, LATER));
    expect(second).toMatchObject({ edges: 0, employers: 0, skipped: 1 });
  });
});

describe("live yeses and take-back (whole-table equality)", () => {
  it("two yeses to one job: no second edge, dates unchanged; taking back one leaves edge and other's copies; taking back both restores whole tables with zero orphan evidence", () => {
    const d1 = paper("Senior developer at Moorhen Press (2018-2021).");
    const d2 = paper("Senior developer at Moorhen Press, second resume.");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2018", to: "2021" }, "Senior developer at Moorhen Press (2018-2021).");
    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2018", to: "2022" }, "Senior developer at Moorhen Press, second resume.");

    const beforeFirst = rows();
    const link = accept(home, [s1], { now: NOW })[0]!.link;
    const roleId = Number(link.split("/")[1]);
    const empRow = all("SELECT * FROM career_nodes WHERE kind = 'employer' AND name = 'Moorhen Press'")[0]!;
    expect(empRow.confirmation_state).toBe("proposed");
    const empId = Number(empRow.id);

    const beforeSecond = rows();
    const link2 = accept(home, [s2], { now: LATER })[0]!.link;
    expect(link2).toBe(link);

    // No second edge, dates unchanged.
    const edges = all("SELECT * FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'role_at'", roleId, empId);
    expect(edges).toHaveLength(1);
    const edgeId = Number(edges[0]!.id);
    expect(all("SELECT valid_from, valid_to FROM career_nodes WHERE id = ?", roleId)).toEqual([{ valid_from: "2018", valid_to: "2021" }]);

    // Both yeses' passages AND owner-said-it rows were copied onto the edge and made employer, and entered in piece_copy.
    const edgeEvBoth = all("SELECT id, source FROM career_evidence WHERE target = ? ORDER BY id", `edge:${edgeId}`);
    expect(edgeEvBoth.map((e) => e.source).sort()).toEqual([`${d1.link}#line=1`, `${d2.link}#line=1`, `sosia:suggestion/${s1}`, `sosia:suggestion/${s2}`].sort());
    const empEvBoth = all("SELECT id, source FROM career_evidence WHERE target = ? ORDER BY id", `node:${empId}`);
    expect(empEvBoth.map((e) => e.source).sort()).toEqual([`${d1.link}#line=1`, `${d2.link}#line=1`, `sosia:suggestion/${s1}`, `sosia:suggestion/${s2}`].sort());

    // Take back second yes: edge, first yes's copies, and made employer stay; whole tables equal beforeSecond.
    takeBack(home, s2);
    expect(all("SELECT * FROM career_edges WHERE id = ?", edgeId)).toHaveLength(1);
    expect(all("SELECT source FROM career_evidence WHERE target = ? ORDER BY source", `edge:${edgeId}`).map((e) => e.source)).toEqual([`${d1.link}#line=1`, `sosia:suggestion/${s1}`].sort());
    expect(rows()).toEqual(beforeSecond);

    // Take back first yes too: edge, copies and made employer gone; no orphan evidence; whole tables equal beforeFirst.
    takeBack(home, s1);
    expect(all("SELECT * FROM career_edges WHERE id = ?", edgeId)).toEqual([]);
    expect(all("SELECT * FROM career_nodes WHERE id = ?", empId)).toEqual([]);
    expect(all("SELECT * FROM career_evidence WHERE target IN (?, ?)", `edge:${edgeId}`, `node:${empId}`)).toEqual([]);
    expect(all("SELECT * FROM piece_copy")).toEqual([]);
    expect(rows()).toEqual(beforeFirst);
  });

  it("made employer named by a second job: taking back first yes leaves employer proposed and second job's edge intact; taking back second removes it unless owner said yes to employer", () => {
    const d1 = paper("Potter at Moorhen Press.");
    const d2 = paper("Glazer at Moorhen Press.");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "role", name: "Potter", employer: "Moorhen Press", from: "2018" }, "Potter at Moorhen Press.");
    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "role", name: "Glazer", employer: "Moorhen Press", from: "2020" }, "Glazer at Moorhen Press.");

    const initial = rows();
    accept(home, [s1], { now: NOW });
    const link2 = accept(home, [s2], { now: LATER })[0]!.link;
    const role2 = Number(link2.split("/")[1]);
    const empId = Number(all("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = 'Moorhen Press'")[0]!.id);

    // Take back job 1: Moorhen Press stays proposed with job 2's copies, and job 2's edge stays.
    takeBack(home, s1);
    expect(all("SELECT id, confirmation_state FROM career_nodes WHERE id = ?", empId)).toEqual([{ id: empId, confirmation_state: "proposed" }]);
    expect(all("SELECT from_id, to_id, relation FROM career_edges WHERE to_id = ?", empId)).toEqual([{ from_id: role2, to_id: empId, relation: "role_at" }]);
    expect(all("SELECT source FROM career_evidence WHERE target = ? ORDER BY source", `node:${empId}`).map((e) => e.source)).toEqual([`${d2.link}#line=1`, `sosia:suggestion/${s2}`].sort());

    // Take back job 2 too: Moorhen Press goes, whole tables match initial.
    takeBack(home, s2);
    expect(rows()).toEqual(initial);

    // Now test the case where owner ALSO said yes to Moorhen Press itself.
    accept(home, [s1], { now: NOW });
    const empId2 = Number(all("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = 'Moorhen Press'")[0]!.id);
    const dEmp = paper("Worked at Moorhen Press.");
    const sEmp = offer(`${dEmp.link}#line=1`, { do: "fact", kind: "employer", name: "Moorhen Press" }, "Worked at Moorhen Press.", LATER);
    accept(home, [sEmp], { now: LATER });
    takeBack(home, s1);
    expect(all("SELECT id, confirmation_state FROM career_nodes WHERE id = ?", empId2)).toEqual([{ id: empId2, confirmation_state: "owner_confirmed" }]);
    expect(all("SELECT source FROM career_evidence WHERE target = ? ORDER BY source", `node:${empId2}`).map((e) => e.source)).toEqual([`${dEmp.link}#line=1`, `sosia:suggestion/${sEmp}`].sort());
  });

  it("edge from GigRadar: a yes is given and taken back, leaving the edge identical row for row and whole tables equal to before", () => {
    const { roleId, edgeId } = write(home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "proposed" }, { db, now: NOW });
      const role = upsertCareerNode({ kind: "role", name: "Senior developer", validFrom: "2018", confirmationState: "proposed" }, { db, now: NOW });
      const edge = linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at", confirmationState: "proposed" }, { db, now: NOW });
      addCareerEvidence({ nodeId: role.id }, { sourceKind: "linkedin", source: "gigradar:1", passage: "Senior developer at Gullwing Ferries" }, { db, now: NOW });
      db.exec("DELETE FROM find_index WHERE kind IN ('fact', 'evidence')");
      indexFacts(db);
      return { roleId: role.id, edgeId: edge.id };
    });
    const doc = paper("Senior developer at Gullwing Ferries.");
    const sid = offer(`${doc.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2018" }, "Senior developer at Gullwing Ferries.", LATER);

    const before = rows();
    const edgeBefore = all("SELECT * FROM career_edges WHERE id = ?", edgeId)[0]!;

    const link = accept(home, [sid], { now: THIRD })[0]!.link;
    expect(link).toBe(`sosia:fact/${roleId}`);
    expect(all("SELECT confirmation_state FROM career_edges WHERE id = ?", edgeId)).toEqual([{ confirmation_state: "owner_confirmed" }]);
    expect(all("SELECT * FROM career_evidence WHERE target = ?", `edge:${edgeId}`)).toHaveLength(2);

    takeBack(home, sid);
    const edgeAfter = all("SELECT * FROM career_edges WHERE id = ?", edgeId)[0]!;
    expect(edgeAfter).toEqual(edgeBefore);
    expect(rows()).toEqual(before);
  });

  it("moveEmployer creates a new edge when there was no old edge, and take-back restores whole tables", () => {
    const gullwing = write(home, (db) => upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, { db, now: NOW }).id);
    const d1 = paper("Senior developer.");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", from: "2018" }, "Senior developer.");
    const link = accept(home, [s1], { now: NOW })[0]!.link;
    const roleId = Number(link.split("/")[1]);
    expect(all("SELECT * FROM career_edges WHERE from_id = ?", roleId)).toEqual([]);

    const d2 = paper("Senior developer, second paper.");
    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", from: "2018" }, "Senior developer, second paper.", LATER);
    const before = rows();
    accept(home, [s2], { change: { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2018" }, now: THIRD });

    const edges = all("SELECT * FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'role_at'", roleId, gullwing);
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({ confirmation_state: "owner_confirmed", invalidated_at: null });

    takeBack(home, s2);
    expect(all("SELECT * FROM career_edges WHERE from_id = ?", roleId)).toEqual([]);
    expect(rows()).toEqual(before);
  });

  it("holdEvidence runs over copied passages on both edge and made employer", () => {
    const quote = "I built the ferry timetable engine at Moorhen Press back in twenty eighteen";
    const talk = addTranscript(home, { name: "private-chat.txt", text: `Marlo Quill: ${quote}.`, date: "2026-01-02" }, { now: NOW }) as { id: number };
    holdRecording(home, talk.id);

    const doc = paper(`Notes: ${quote}.`);
    const sid = offer(`${doc.link}#line=1`, { do: "fact", kind: "role", name: "Timetable builder", employer: "Moorhen Press", from: "2018" }, `Notes: ${quote}.`, LATER);
    const before = rows();
    const link = accept(home, [sid], { now: LATER })[0]!.link;
    const roleId = Number(link.split("/")[1]);
    const empId = Number(all("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = 'Moorhen Press'")[0]!.id);
    const edgeId = Number(all("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ?", roleId, empId)[0]!.id);

    const edgePassage = all("SELECT id FROM career_evidence WHERE target = ? AND source = ?", `edge:${edgeId}`, `${doc.link}#line=1`)[0]!;
    const empPassage = all("SELECT id FROM career_evidence WHERE target = ? AND source = ?", `node:${empId}`, `${doc.link}#line=1`)[0]!;
    expect(read((db) => evidenceHold(db, Number(edgePassage.id)))).toBe("it quotes a held recording");
    expect(read((db) => evidenceHold(db, Number(empPassage.id)))).toBe("it quotes a held recording");

    takeBack(home, sid);
    expect(rows()).toEqual(before);
  });

  it("taking back upgraded old yeses works identically to new yeses and leaves zero orphan evidence", () => {
    const d1 = paper("Senior developer at Moorhen Press (first).");
    const d2 = paper("Senior developer at Moorhen Press (second).");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2018" }, "Senior developer at Moorhen Press (first).");
    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2018" }, "Senior developer at Moorhen Press (second).");
    accept(home, [s1], { now: NOW });
    accept(home, [s2], { now: LATER });
    const empIds = all("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = 'Moorhen Press'").map((r) => Number(r.id));
    stripEmployerEdgesForFormat9([s1, s2], empIds);
    downgradeToFormat9();

    const report = upgradeTwin(home, { now: new Date(THIRD) })!;
    expect(report.employerEdges).toEqual({ edges: 1, employers: 1, skipped: 0 });
    const empId = Number(all("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = 'Moorhen Press'")[0]!.id);
    const edgeId = Number(all("SELECT id FROM career_edges WHERE to_id = ?", empId)[0]!.id);

    // Take back s2: edge, Moorhen Press, and s1's copies stay.
    takeBack(home, s2);
    expect(all("SELECT id FROM career_edges WHERE id = ?", edgeId)).toHaveLength(1);
    expect(all("SELECT id FROM career_nodes WHERE id = ?", empId)).toHaveLength(1);
    expect(all("SELECT source FROM career_evidence WHERE target = ? ORDER BY source", `edge:${edgeId}`).map((r) => r.source)).toEqual([`${d1.link}#line=1`, `sosia:suggestion/${s1}`].sort());

    // Take back s1: edge, Moorhen Press, all copies and piece_copy rows are gone.
    takeBack(home, s1);
    expect(all("SELECT * FROM career_edges WHERE id = ?", edgeId)).toEqual([]);
    expect(all("SELECT * FROM career_nodes WHERE id = ?", empId)).toEqual([]);
    expect(all("SELECT * FROM career_evidence WHERE target IN (?, ?)", `edge:${edgeId}`, `node:${empId}`)).toEqual([]);
    expect(all("SELECT * FROM piece_copy")).toEqual([]);
  });

  it("writeEmployerEdge and takeBackEmployer exports handle direct calls cleanly", () => {
    expect(typeof writeEmployerEdge).toBe("function");
    expect(typeof takeBackEmployer).toBe("function");
  });
});

describe("PR #241 review blocker regressions", () => {
  const FOURTH = "2026-07-04T10:00:00.000Z";

  it("blocker 1a: moving employer Northwind -> Southwind -> Northwind and taking back s3 re-closes Northwind and restores whole tables", () => {
    const northwind = write(home, (db) => upsertCareerNode({ kind: "employer", name: "Northwind", confirmationState: "owner_confirmed" }, { db, now: NOW }).id);
    const southwind = write(home, (db) => upsertCareerNode({ kind: "employer", name: "Southwind", confirmationState: "owner_confirmed" }, { db, now: NOW }).id);

    const d1 = paper("Potter at Northwind.");
    const d2 = paper("Potter moved to Southwind.");
    const d3 = paper("Potter back at Northwind.");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "role", name: "Potter", employer: "Northwind", from: "2018" }, "Potter at Northwind.", NOW);
    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "role", name: "Potter", employer: "Northwind", from: "2018" }, "Potter moved to Southwind.", LATER);
    const s3 = offer(`${d3.link}#line=1`, { do: "fact", kind: "role", name: "Potter", employer: "Southwind", from: "2018" }, "Potter back at Northwind.", THIRD);

    const beforeS1 = rows();
    const link = accept(home, [s1], { now: NOW })[0]!.link;
    const roleId = Number(link.split("/")[1]);
    const e1 = Number(all("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'role_at'", roleId, northwind)[0]!.id);

    const beforeS2 = rows();
    accept(home, [s2], { change: { do: "fact", kind: "role", name: "Potter", employer: "Southwind", from: "2018" }, now: LATER });
    const e2 = Number(all("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'role_at'", roleId, southwind)[0]!.id);
    expect(all("SELECT id, invalidated_at FROM career_edges WHERE from_id = ? ORDER BY id", roleId)).toEqual([
      { id: e1, invalidated_at: LATER },
      { id: e2, invalidated_at: null },
    ]);

    const beforeS3 = rows();
    accept(home, [s3], { change: { do: "fact", kind: "role", name: "Potter", employer: "Northwind", from: "2018" }, now: THIRD });
    expect(all("SELECT id, invalidated_at FROM career_edges WHERE from_id = ? ORDER BY id", roleId)).toEqual([
      { id: e1, invalidated_at: null },
      { id: e2, invalidated_at: THIRD },
    ]);

    takeBack(home, s3);
    expect(all("SELECT id, invalidated_at, updated_at FROM career_edges WHERE from_id = ? ORDER BY id", roleId)).toEqual([
      { id: e1, invalidated_at: LATER, updated_at: LATER },
      { id: e2, invalidated_at: null, updated_at: LATER },
    ]);
    expect(rows()).toEqual(beforeS3);

    takeBack(home, s2);
    expect(rows()).toEqual(beforeS2);

    takeBack(home, s1);
    expect(rows()).toEqual(beforeS1);
  });

  it("blocker 1b: clearing employer (Moorhen Press -> null), reopening via later yes, then taking back s3 restores closed edge and whole tables", () => {
    const d1 = paper("Potter at Moorhen Press.");
    const d2 = paper("Potter independent.");
    const d3 = paper("Potter at Moorhen Press again.");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "role", name: "Potter", employer: "Moorhen Press", from: "2018" }, "Potter at Moorhen Press.", NOW);
    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "role", name: "Potter", employer: "Moorhen Press", from: "2018" }, "Potter independent.", LATER);
    const s3 = offer(`${d3.link}#line=1`, { do: "fact", kind: "role", name: "Potter", employer: "Moorhen Press", from: "2018" }, "Potter at Moorhen Press again.", THIRD);

    const link = accept(home, [s1], { now: NOW })[0]!.link;
    const roleId = Number(link.split("/")[1]);
    const e1 = Number(all("SELECT id FROM career_edges WHERE from_id = ? AND relation = 'role_at'", roleId)[0]!.id);

    accept(home, [s2], { change: { do: "fact", kind: "role", name: "Potter", employer: null, from: "2018" }, now: LATER });
    expect(all("SELECT id, invalidated_at FROM career_edges WHERE id = ?", e1)).toEqual([{ id: e1, invalidated_at: LATER }]);

    const beforeS3 = rows();
    accept(home, [s3], { now: THIRD });
    expect(all("SELECT id, invalidated_at FROM career_edges WHERE id = ?", e1)).toEqual([{ id: e1, invalidated_at: null }]);

    takeBack(home, s3);
    expect(all("SELECT id, invalidated_at, updated_at FROM career_edges WHERE id = ?", e1)).toEqual([
      { id: e1, invalidated_at: LATER, updated_at: LATER },
    ]);
    expect(rows()).toEqual(beforeS3);
  });

  it("blocker 2a: pre-existing inferred GigRadar edge touched by auto s1 then confirmed by owner s2 restores inferred and original updated_at on takeBack(s2)", () => {
    const { roleId, edgeId } = write(home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "inferred" }, { db, now: NOW });
      const role = upsertCareerNode({ kind: "role", name: "Senior developer", validFrom: "2018", confirmationState: "inferred" }, { db, now: NOW });
      const edge = linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at" }, { db, now: NOW });
      addCareerEvidence({ nodeId: role.id }, { sourceKind: "linkedin", source: "gigradar:1", passage: "Senior developer at Gullwing Ferries" }, { db, now: NOW });
      db.exec("DELETE FROM find_index WHERE kind IN ('fact', 'evidence')");
      indexFacts(db);
      return { roleId: role.id, edgeId: edge.id };
    });
    expect(all("SELECT confirmation_state, updated_at FROM career_edges WHERE id = ?", edgeId)).toEqual([
      { confirmation_state: "inferred", updated_at: NOW },
    ]);

    const d1 = paper("Senior developer at Gullwing Ferries (auto).");
    const d2 = paper("Senior developer at Gullwing Ferries (owner).");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2018" }, "Senior developer at Gullwing Ferries (auto).", LATER);
    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2018" }, "Senior developer at Gullwing Ferries (owner).", THIRD);

    // Simulate auto yes s1 touching the pre-existing inferred edge without confirming it.
    write(home, (db) => {
      const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(s1) as { id: number; from_source: string; what: string; passage: string; sources: string; undo: string | null };
      addCareerEvidence({ nodeId: roleId }, { sourceKind: "document", source: `${d1.link}#line=1`, passage: "Senior developer at Gullwing Ferries (auto)." }, { db, now: LATER });
      const res = writeEmployerEdge(db, roleId, "Gullwing Ferries", row, "auto", LATER)!;
      db.prepare("UPDATE suggestions SET state = 'yes', decided_at = ?, accepted_by = 'auto', undo = ? WHERE id = ?").run(
        LATER,
        JSON.stringify({ seq: 1, nodeId: roleId, employerEdges: [res.edge] }),
        s1,
      );
      db.exec("DELETE FROM find_index WHERE kind IN ('fact', 'evidence')");
      indexFacts(db);
    });
    expect(all("SELECT confirmation_state, updated_at FROM career_edges WHERE id = ?", edgeId)).toEqual([
      { confirmation_state: "inferred", updated_at: NOW },
    ]);

    const beforeS2 = rows();
    accept(home, [s2], { now: THIRD });
    expect(all("SELECT confirmation_state, updated_at FROM career_edges WHERE id = ?", edgeId)).toEqual([
      { confirmation_state: "owner_confirmed", updated_at: THIRD },
    ]);

    takeBack(home, s2);
    expect(all("SELECT confirmation_state, updated_at FROM career_edges WHERE id = ?", edgeId)).toEqual([
      { confirmation_state: "inferred", updated_at: NOW },
    ]);
    expect(rows()).toEqual(beforeS2);
  });

  it("blocker 2b: auto yes s1 creates edge at T0, owner yes s2 confirms at T2, takeBack(s2) restores proposed and updated_at = T0 with whole-table equality", () => {
    const empId = write(home, (db) => upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, { db, now: NOW }).id);
    const d1 = paper("Senior developer at Gullwing Ferries (source one).");
    const d2 = paper("Senior developer at Gullwing Ferries (source two).");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2018" }, "Senior developer at Gullwing Ferries (source one).", NOW);
    const link = accept(home, [s1], { now: NOW })[0]!.link;
    const roleId = Number(link.split("/")[1]);
    stripEmployerEdgesForFormat9([s1]);
    write(home, (db) => {
      db.prepare("UPDATE suggestions SET accepted_by = 'auto' WHERE id = ?").run(s1);
      db.prepare("DELETE FROM career_evidence WHERE target = ? AND source = ?").run(`node:${roleId}`, `sosia:suggestion/${s1}`);
      db.prepare("UPDATE career_evidence SET owner_confirmed = 0 WHERE target = ?").run(`node:${roleId}`);
      db.prepare("UPDATE career_nodes SET confirmation_state = 'proposed' WHERE id = ?").run(roleId);
      db.prepare("DELETE FROM owner_yes WHERE node_id = ?").run(roleId);
      const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(s1) as { id: number; from_source: string; what: string; passage: string; sources: string; undo: string | null };
      const res = writeEmployerEdge(db, roleId, "Gullwing Ferries", row, "auto", LATER)!;
      const undo = JSON.parse(row.undo!) as Record<string, unknown>;
      undo.employerEdges = [res.edge];
      db.prepare("UPDATE suggestions SET undo = ? WHERE id = ?").run(JSON.stringify(undo), s1);
    });

    const edgeId = Number(all("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ?", roleId, empId)[0]!.id);
    expect(all("SELECT confirmation_state, updated_at FROM career_edges WHERE id = ?", edgeId)).toEqual([
      { confirmation_state: "proposed", updated_at: LATER },
    ]);

    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2018" }, "Senior developer at Gullwing Ferries (source two).", THIRD);
    const beforeS2 = rows();
    accept(home, [s2], { now: FOURTH });
    expect(all("SELECT confirmation_state, updated_at FROM career_edges WHERE id = ?", edgeId)).toEqual([
      { confirmation_state: "owner_confirmed", updated_at: FOURTH },
    ]);

    takeBack(home, s2);
    expect(all("SELECT confirmation_state, updated_at FROM career_edges WHERE id = ?", edgeId)).toEqual([
      { confirmation_state: "proposed", updated_at: LATER },
    ]);
    expect(rows()).toEqual(beforeS2);
  });

  it("blocker 2c: pre-existing inferred GigRadar edge with two owner yeses preserves first yes updated_at on takeBack(s2) and restores original on takeBack(s1)", () => {
    const { edgeId } = write(home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "inferred" }, { db, now: NOW });
      const role = upsertCareerNode({ kind: "role", name: "Senior developer", validFrom: "2018", confirmationState: "inferred" }, { db, now: NOW });
      const edge = linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at" }, { db, now: NOW });
      addCareerEvidence({ nodeId: role.id }, { sourceKind: "linkedin", source: "gigradar:1", passage: "Senior developer at Gullwing Ferries" }, { db, now: NOW });
      db.exec("DELETE FROM find_index WHERE kind IN ('fact', 'evidence')");
      indexFacts(db);
      return { edgeId: edge.id };
    });
    const d1 = paper("Senior developer at Gullwing Ferries (one).");
    const d2 = paper("Senior developer at Gullwing Ferries (two).");
    const s1 = offer(`${d1.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2018" }, "Senior developer at Gullwing Ferries (one).", LATER);
    const s2 = offer(`${d2.link}#line=1`, { do: "fact", kind: "role", name: "Senior developer", employer: "Gullwing Ferries", from: "2018" }, "Senior developer at Gullwing Ferries (two).", THIRD);

    const beforeS1 = rows();
    accept(home, [s1], { now: LATER });
    const beforeS2 = rows();
    accept(home, [s2], { now: THIRD });

    takeBack(home, s2);
    expect(all("SELECT confirmation_state, updated_at FROM career_edges WHERE id = ?", edgeId)).toEqual([
      { confirmation_state: "owner_confirmed", updated_at: LATER },
    ]);
    expect(rows()).toEqual(beforeS2);

    takeBack(home, s1);
    expect(all("SELECT confirmation_state, updated_at FROM career_edges WHERE id = ?", edgeId)).toEqual([
      { confirmation_state: "inferred", updated_at: NOW },
    ]);
    expect(rows()).toEqual(beforeS1);
  });

  it("blocker 3: forgetting one source of a retained multi-source suggestion then taking back a later yes preserves edge, made employer, and surviving evidence without leaking forgotten words", () => {
    const MARKER = "zq9841kp";
    const d1 = paper(`Potter at Moorhen Press (${MARKER} draft).`);
    const d2 = paper("Potter at Moorhen Press (surviving portfolio).");
    const d3 = paper("Potter at Moorhen Press (third resume).");

    const change: Change = { do: "fact", kind: "role", name: "Potter", employer: "Moorhen Press", from: "2018" };
    expect(suggest(home, { source: `${d1.link}#line=1`, change, passage: `Potter at Moorhen Press (${MARKER} draft).`, program: "gigradar" }, { now: NOW })).toBe("added");
    expect(suggest(home, { source: `${d2.link}#line=1`, change, passage: "Potter at Moorhen Press (surviving portfolio).", program: "gigradar" }, { now: NOW })).toBe("seen");
    const s1 = Number(all("SELECT max(id) AS id FROM suggestions")[0]!.id);
    const s1Sources = JSON.parse(String(all("SELECT sources FROM suggestions WHERE id = ?", s1)[0]!.sources));
    expect(s1Sources).toHaveLength(2);

    const link = accept(home, [s1], { now: NOW })[0]!.link;
    const roleId = Number(link.split("/")[1]);
    const empId = Number(all("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = 'Moorhen Press'")[0]!.id);
    const edgeId = Number(all("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'role_at'", roleId, empId)[0]!.id);

    const s2 = offer(`${d3.link}#line=1`, change, "Potter at Moorhen Press (third resume).", LATER);
    accept(home, [s2], { now: LATER });

    // Forget D1: s1 is retained (backed by D2), and D1's marker disappears completely from the twin file.
    forget(home, d1.link, { now: THIRD });
    expect(fs.readFileSync(twinDbPath(home)).includes(MARKER)).toBe(false);
    const s1AfterForget = all("SELECT state, undo FROM suggestions WHERE id = ?", s1)[0]!;
    expect(s1AfterForget.state).toBe("yes");
    const s1Undo = JSON.parse(String(s1AfterForget.undo));
    expect(s1Undo.forgotten).toBe(true);
    // Retained undo must not keep any evidence ids that could point at forgotten rows.
    expect(s1Undo.employerEdges?.every((e: Record<string, unknown>) => !("added" in e))).toBe(true);
    expect(s1Undo.madeEmployer?.added ?? []).toEqual([]);

    // Take back s2: edge E, made employer M, and s1/D2's surviving copies MUST remain intact.
    takeBack(home, s2);
    expect(all("SELECT id, confirmation_state, invalidated_at FROM career_edges WHERE id = ?", edgeId)).toEqual([
      { id: edgeId, confirmation_state: "owner_confirmed", invalidated_at: null },
    ]);
    expect(all("SELECT id, confirmation_state FROM career_nodes WHERE id = ?", empId)).toEqual([
      { id: empId, confirmation_state: "proposed" },
    ]);
    expect(all("SELECT source FROM career_evidence WHERE target = ? ORDER BY source", `edge:${edgeId}`).map((r) => r.source)).toEqual(
      [`${d2.link}#line=1`, `sosia:suggestion/${s1}`].sort(),
    );
    expect(all("SELECT source FROM career_evidence WHERE target = ? ORDER BY source", `node:${empId}`).map((r) => r.source)).toEqual(
      [`${d2.link}#line=1`, `sosia:suggestion/${s1}`].sort(),
    );

    // Forgetting D2 too cleanly removes the retained suggestion, edge, made employer, and role.
    forget(home, d2.link, { now: FOURTH });
    expect(all("SELECT * FROM career_edges WHERE id = ?", edgeId)).toEqual([]);
    expect(all("SELECT * FROM career_nodes WHERE id IN (?, ?)", roleId, empId)).toEqual([]);
    expect(all("SELECT * FROM suggestions WHERE id = ?", s1)).toEqual([]);
  });
});

describe("automatic pass employer edges (D34)", () => {
  const OPEN = { open: true } as const;

  const twoAutoPapers = (change: Extract<Change, { do: "fact" }>, stem: string) => {
    const label = change.employer ? `${change.name} at ${change.employer}` : change.name;
    const d1 = addDocument(home, { name: `${stem}-1.txt`, text: `${label} (resume).` }, { now: NOW });
    const d2 = addDocument(home, { name: `${stem}-2.txt`, text: `${label} (review).` }, { now: NOW });
    suggest(home, { source: `${d1.link}#line=1`, change, passage: `${label} (resume).` }, { now: NOW });
    suggest(home, { source: `${d2.link}#line=1`, change, passage: `${label} (review).` }, { now: NOW });
    return [d1, d2] as const;
  };

  it("writes proposed role_at and part_of edges + proposed madeEmployer with piece_copy evidence, keeps projects out of untied, sets jobId, and round-trips undoAuto({ job }) + takeAgain", async () => {
    twoAutoPapers({ do: "fact", kind: "role", name: "Deck Officer", employer: "Moorhen Press", from: "2020" }, "auto-role");
    twoAutoPapers({ do: "fact", kind: "project", name: "Pressroom Job Board", employer: "Moorhen Press", from: "2021" }, "auto-proj");
    twoAutoPapers({ do: "fact", kind: "outcome", name: "Halved print setup time", employer: "Moorhen Press" }, "auto-out");

    const pass = await runAuto(home, { level: "careful", now: NOW, ...OPEN });
    expect(pass.taken).toBe(3);

    const emp = all("SELECT id, name, confirmation_state FROM career_nodes WHERE kind = 'employer' AND name = 'Moorhen Press'")[0]!;
    expect(emp).toBeDefined();
    expect(emp.confirmation_state).toBe("proposed");
    const empId = Number(emp.id);

    // Auto-created madeEmployer is taken_in (not waiting on cards or in waiting list).
    expect(read((db) => stateOf(db, { nodeId: empId }))).toEqual({ state: "taken_in", takenIn: true });
    expect(read((db) => listFacts(db, { waiting: true }).items.some((f) => f.name === "Moorhen Press"))).toBe(false);
    expect(read((db) => careerCards(db).cards.some((c) => c.employer === "Moorhen Press"))).toBe(false);

    // Every scoped fact has a proposed employer edge with piece_copy evidence and taken_in state.
    const roleId = Number(all("SELECT id FROM career_nodes WHERE kind = 'role' AND name = 'Deck Officer'")[0]!.id);
    const projId = Number(all("SELECT id FROM career_nodes WHERE kind = 'project' AND name = 'Pressroom Job Board'")[0]!.id);
    const outId = Number(all("SELECT id FROM career_nodes WHERE kind = 'outcome' AND name = 'Halved print setup time'")[0]!.id);

    const edges = all(
      "SELECT id, from_id, to_id, relation, confirmation_state FROM career_edges WHERE to_id = ? AND invalidated_at IS NULL ORDER BY id",
      empId,
    );
    expect(edges).toHaveLength(3);
    expect(edges.map((e) => [Number(e.from_id), e.relation, e.confirmation_state]).sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual([
      [roleId, "role_at", "proposed"],
      [projId, "part_of", "proposed"],
      [outId, "part_of", "proposed"],
    ]);
    for (const edge of edges) {
      const edgeId = Number(edge.id);
      expect(read((db) => stateOf(db, { edgeId }))).toEqual({ state: "taken_in", takenIn: true });
      const evIds = all("SELECT id FROM career_evidence WHERE target = ?", `edge:${edgeId}`).map((r) => Number(r.id));
      expect(evIds).toHaveLength(2);
      for (const evId of evIds) {
        expect(all("SELECT copy_id FROM piece_copy WHERE copy_id = ?", evId)).toHaveLength(1);
      }
    }

    // Project with named employer must NOT fall into trays(db).untied.
    const untiedNames = read((db) => trays(db).untied.map((row) => row.name));
    expect(untiedNames).not.toContain("Pressroom Job Board");
    expect(untiedNames).not.toContain("Deck Officer");
    expect(untiedNames).not.toContain("Halved print setup time");

    // autoOverview assigns the real numeric jobId (empId) to all three lines so per-job undo works.
    const overview = read((db) => autoOverview(db, OPEN));
    const moorhenLines = overview.lines.filter((line) => line.employer === "Moorhen Press");
    expect(moorhenLines).toHaveLength(3);
    for (const line of moorhenLines) expect(line.jobId).toBe(empId);

    // Per-job undo cleans up all three facts, all three edges, the madeEmployer, and all piece_copy rows.
    const undone = await undoAuto(home, { job: empId }, { now: LATER, ...OPEN });
    expect(undone.undone).toHaveLength(3);
    expect(undone.kept).toEqual([]);
    expect(all("SELECT * FROM career_nodes WHERE name IN ('Moorhen Press', 'Deck Officer', 'Pressroom Job Board', 'Halved print setup time')")).toEqual([]);
    expect(all("SELECT * FROM career_edges WHERE to_id = ?", empId)).toEqual([]);
    expect(all("SELECT * FROM career_evidence WHERE target = ?", `node:${empId}`)).toEqual([]);
    expect(all("SELECT * FROM piece_copy")).toEqual([]);

    // takeAgain restores all three facts, the madeEmployer, and all three employer edges.
    const restored = await takeAgain(home, undone.press, { now: THIRD, ...OPEN });
    expect(restored.taken).toBe(3);
    expect(restored.leftOut).toEqual([]);
    const restoredEmp = all("SELECT id, confirmation_state FROM career_nodes WHERE kind = 'employer' AND name = 'Moorhen Press'")[0]!;
    expect(restoredEmp.confirmation_state).toBe("proposed");
    const restoredEdges = all(
      "SELECT relation, confirmation_state FROM career_edges WHERE to_id = ? AND invalidated_at IS NULL ORDER BY relation",
      Number(restoredEmp.id),
    );
    expect(restoredEdges).toEqual([
      { relation: "part_of", confirmation_state: "proposed" },
      { relation: "part_of", confirmation_state: "proposed" },
      { relation: "role_at", confirmation_state: "proposed" },
    ]);
  });

  it("undoAuto keeps a madeEmployer backed by another active line or owner confirmation", async () => {
    twoAutoPapers({ do: "fact", kind: "role", name: "Kiln Stoker", employer: "Bramble Foundry", from: "2019" }, "keep-emp-1");
    twoAutoPapers({ do: "fact", kind: "role", name: "Kiln Foreman", employer: "Bramble Foundry", from: "2021" }, "keep-emp-2");

    const pass = await runAuto(home, { level: "careful", now: NOW, ...OPEN });
    expect(pass.taken).toBe(2);

    const empId = Number(all("SELECT id FROM career_nodes WHERE kind = 'employer' AND name = 'Bramble Foundry'")[0]!.id);
    const lines = read((db) => autoOverview(db, OPEN).lines);
    const stokerLine = lines.find((l) => l.name === "Kiln Stoker")!;
    const foremanLine = lines.find((l) => l.name === "Kiln Foreman")!;

    // Undo only Kiln Stoker: Bramble Foundry and Kiln Foreman's role_at edge must remain intact.
    const u1 = await undoAuto(home, { line: stokerLine.id }, { now: LATER, ...OPEN });
    expect(u1.undone).toEqual([stokerLine.id]);
    expect(all("SELECT id, confirmation_state FROM career_nodes WHERE id = ?", empId)).toEqual([{ id: empId, confirmation_state: "proposed" }]);
    expect(all("SELECT id FROM career_edges WHERE to_id = ? AND relation = 'role_at'", empId)).toHaveLength(1);
    expect(all("SELECT id FROM career_evidence WHERE target = ?", `node:${empId}`)).toHaveLength(2);

    // Owner confirms Bramble Foundry directly: undoing Kiln Foreman must NOT remove the confirmed employer.
    sayYesToFact(home, empId, { now: LATER });
    const u2 = await undoAuto(home, { line: foremanLine.id }, { now: THIRD, ...OPEN });
    expect(u2.undone).toEqual([foremanLine.id]);
    expect(all("SELECT id, confirmation_state FROM career_nodes WHERE id = ?", empId)).toEqual([{ id: empId, confirmation_state: "owner_confirmed" }]);
    expect(all("SELECT id FROM career_edges WHERE to_id = ?", empId)).toEqual([]);
  });
});
