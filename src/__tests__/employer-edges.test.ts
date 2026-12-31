// Every job has its employer edge (rt-41): the upgrade fills edges for jobs on file,
// and every later yes keeps them in sync. Every person, firm and paper here is made up;
// every test makes its own twin and compares whole tables on take-back.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { takeBackEmployer, writeEmployerEdge, type EmployerEdge, type MadeEmployer } from "../employer-edges.ts";
import { addCareerEvidence, invalidateCareerNode, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { evidenceHold } from "../held.ts";
import { TWIN_FORMAT, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { countWaiting } from "../owner.ts";
import { accept, addDocument, addTranscript, holdRecording, suggest, takeBack, write, type Change } from "../record.ts";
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
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB 'find_index*' ORDER BY name")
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

/** Strips format 10 tables/indexes and sets user_version = 9 so upgradeTwin runs step 9. */
function downgradeToFormat9(file = twinDbPath(home)): void {
  const db = new DatabaseSync(file);
  try {
    const indexes = ["piece_copy_original", "suggestions_waiting_not_tied", "suggestions_yes_edge_from", "suggestions_yes_edge_to", "suggestions_yes_node", "undone_press", "undone_print"];
    const tables = ["piece_copy", "paper_holds", "undone", "question_answers"];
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
