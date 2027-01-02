// Joining two names that are one, in the record (story rt-84, PANT-4880).
// Every person, firm, product and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runAuto, undoAuto } from "../auto-accept.ts";
import { makeBackup, restoreBackup } from "../backup.ts";
import { answerQuestion, takeBackAnswer } from "../card-questions.ts";
import { careerCards } from "../career-cards.ts";
import { addSide, openChoices, setSourceSide } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { forget } from "../forget.ts";
import { askForOthers, chooseSeen } from "../for-others.ts";
import {
  addCareerEvidence,
  getCareerNode,
  linkCareerNodes,
  saveCareerFacet,
  severalEmployers,
  upsertCareerNode,
  upsertSkillVersion,
  type CareerAttributes,
  type CareerEdgeRelation,
  type CareerNodeKind,
} from "../graph/index.ts";
import { openTwin, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { joinFacts, joinedInto, joinLook, JoinError, undoJoin } from "../join.ts";
import { forModel, NOT_ON_FILE, type SideOf } from "../model/for-model.ts";
import { addNeighbour, openNeighbours } from "../neighbours.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import {
  accept,
  addDocument,
  DecisionError,
  MirrorError,
  noteProgram,
  sayNoToFact,
  sayNoToTie,
  suggest,
  takeBack,
  write,
} from "../record.ts";
import { chooseSide, sideLimit } from "../sides.ts";
import { skillsFor } from "../skills.ts";
import { edgesShown, statesFor } from "../state.ts";
import { factIdentities, factMatches } from "../suggestion-identity.ts";
import { refusalIndex, refusedAcross } from "../suggestion-refusals.ts";
import { open, prove, resumeFacts } from "../twin.ts";
import { accountedPieces, trays } from "../untied.ts";
import { addEdges, EDGE_DOORS, letAllSee, PASSAGE } from "./edge-doors.ts";

let root: string;
let home: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-join-"));
  home = path.join(root, "twin");
  makeDemo({ home, mode: "own" });
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const T0 = "2026-07-01T10:00:00.000Z";
const T1 = "2026-07-01T11:00:00.000Z";
const T2 = "2026-07-01T12:00:00.000Z";
const T3 = "2026-07-01T13:00:00.000Z";

function read<T>(work: (db: DatabaseSync) => T, file = twinDbPath(home)): T {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function dumpTables(file = twinDbPath(home), exclude: readonly string[] = []): Record<string, Array<Record<string, unknown>>> {
  const skip = new Set(exclude);
  return read((db) => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB 'find_index*' ORDER BY name")
      .all() as Array<{ name: string }>;
    return Object.fromEntries(
      tables
        .filter(({ name }) => !skip.has(name))
        .map(({ name }) => [
          name,
          (db.prepare(`SELECT * FROM "${name}"`).all() as Array<Record<string, unknown>>).map((row) => ({ ...row })),
        ]),
    );
  }, file);
}

function makeFact(
  opts: {
    kind: CareerNodeKind;
    name: string;
    validFrom?: string;
    validTo?: string;
    confirmed?: boolean;
    attributes?: CareerAttributes;
    docText?: string;
    docName?: string;
  },
  now = T0,
): { id: number; docId?: number; docLink?: string; evId?: number } {
  const doc = opts.docText ? addDocument(home, { name: opts.docName ?? `${opts.name.replace(/\W+/g, "_")}.txt`, text: opts.docText }, { now }) : null;
  return write(home, (db) => {
    const at = { db, now };
    const node = upsertCareerNode(
      {
        kind: opts.kind,
        name: opts.name,
        ...(opts.validFrom ? { validFrom: opts.validFrom } : {}),
        ...(opts.validTo ? { validTo: opts.validTo } : {}),
        ...(opts.attributes ? { attributes: opts.attributes } : {}),
        confirmationState: opts.confirmed ? "owner_confirmed" : "inferred",
      },
      at,
    );
    if (opts.confirmed) {
      db.prepare("INSERT OR IGNORE INTO owner_yes (node_id, said_at) VALUES (?, ?)").run(node.id, now);
      addCareerEvidence({ nodeId: node.id }, { sourceKind: "owner", source: `sosia:fact/${node.id}`, passage: "The owner said it." }, at);
    }
    let evId: number | undefined;
    if (doc) {
      evId = addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: doc.link, passage: opts.docText! }, at).id;
    }
    return { id: node.id, ...(doc ? { docId: doc.id, docLink: doc.link } : {}), ...(evId !== undefined ? { evId } : {}) };
  });
}

function linkWithEvidence(
  fromId: number,
  toId: number,
  relation: CareerEdgeRelation,
  source: string,
  passage: string,
  opts: { confirmed?: boolean; origin?: string; now?: string } = {},
): { edgeId: number; evId: number } {
  const now = opts.now ?? T0;
  return write(home, (db) => {
    const at = { db, now };
    const edge = linkCareerNodes(
      { fromId, toId, relation, ...(opts.confirmed ? { confirmationState: "owner_confirmed" as const } : {}) },
      at,
    );
    const ev = addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: source, passage }, at);
    if (opts.confirmed) {
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "owner", source: `sosia:edge/${edge.id}`, passage: "The owner said it." }, at);
    }
    if (opts.origin) noteProgram(db, `sosia:edge/${edge.id}`, opts.origin);
    return { edgeId: edge.id, evId: ev.id };
  });
}

describe("rt-84: joining two names that are one", () => {
  it("AC 1 & AC 2: joins Press tools (2 ties) and PressTools (3 ties, 1 shared) into 4 ties, stores id-only moved JSON, keeps D34 accounting clean, and undoes row for row", () => {
    expect(TWIN_FORMAT).toBe(11);
    const doc1 = addDocument(home, { name: "mill-a.txt", text: "Built Press tools on Loom A and Loom B." }, { now: T0 });
    const doc2 = addDocument(home, { name: "mill-b.txt", text: "Used PressTools on Loom A, Loom C and Loom D." }, { now: T0 });

    const keep = makeFact({ kind: "skill", name: "Press tools", confirmed: true, docText: "Press tools manual.", docName: "pt-keep.txt" });
    const drop = makeFact({ kind: "skill", name: "PressTools", confirmed: true, docText: "PressTools logbook.", docName: "pt-drop.txt" });

    const loomA = makeFact({ kind: "project", name: "Loom A", validFrom: "2020", validTo: "2021", confirmed: true, docText: "Loom A build." });
    const loomB = makeFact({ kind: "project", name: "Loom B", validFrom: "2021", validTo: "2022", confirmed: true, docText: "Loom B build." });
    const loomC = makeFact({ kind: "project", name: "Loom C", validFrom: "2022", validTo: "2023", confirmed: true, docText: "Loom C build." });
    const loomD = makeFact({ kind: "project", name: "Loom D", validFrom: "2023", validTo: "2024", confirmed: true, docText: "Loom D build." });

    // Shared source evidence on both facts (duplicate should stay on withdrawn drop).
    write(home, (db) => {
      const at = { db, now: T0 };
      addCareerEvidence({ nodeId: keep.id }, { sourceKind: "document", source: doc1.link, passage: "Built Press tools on Loom A and Loom B." }, at);
      addCareerEvidence({ nodeId: drop.id }, { sourceKind: "document", source: doc1.link, passage: "Built Press tools on Loom A and Loom B." }, at);
      // Direct edge between keep and drop (must be withdrawn on join and restored on undo).
      linkCareerNodes({ fromId: drop.id, toId: keep.id, relation: "related_to" }, at);
      // Skill versions: one shared ("2.0") and one unique to drop ("3.1").
      const vKeep = upsertSkillVersion({ skillId: keep.id, version: "2.0" }, at);
      const vDropSame = upsertSkillVersion({ skillId: drop.id, version: "2.0" }, at);
      addCareerEvidence({ versionId: vDropSame.id }, { sourceKind: "document", source: doc2.link, passage: "PressTools 2.0 on Loom C." }, at);
      const vDropOnly = upsertSkillVersion({ skillId: drop.id, version: "3.1" }, at);
      addCareerEvidence({ versionId: vDropOnly.id }, { sourceKind: "document", source: doc2.link, passage: "PressTools 3.1 on Loom D." }, at);
      expect(vKeep.id).toBeGreaterThan(0);
      // Facets: keep has 'architecture', drop has both 'architecture' (stays on drop) and 'scale' (moves to keep).
      saveCareerFacet({ nodeId: keep.id, facet: "architecture", status: "answered", value: "Modular frame", source: doc1.link }, at);
      saveCareerFacet({ nodeId: drop.id, facet: "architecture", status: "answered", value: "Old frame note", source: doc2.link }, at);
      saveCareerFacet({ nodeId: drop.id, facet: "scale", status: "answered", value: "Twelve presses", source: doc2.link }, at);
    });

    const keepEdgeA = linkWithEvidence(loomA.id, keep.id, "uses_skill", doc1.link, "Used Press tools on Loom A.", { confirmed: true });
    linkWithEvidence(loomB.id, keep.id, "uses_skill", doc1.link, "Used Press tools on Loom B.", { confirmed: true });

    const dropEdgeA = linkWithEvidence(loomA.id, drop.id, "uses_skill", doc2.link, "Used PressTools on Loom A.", { confirmed: true });
    linkWithEvidence(loomC.id, drop.id, "uses_skill", doc2.link, "Used PressTools on Loom C.", { confirmed: true });
    linkWithEvidence(loomD.id, drop.id, "uses_skill", doc2.link, "Used PressTools on Loom D.", { confirmed: true });

    const beforeAll = dumpTables(twinDbPath(home), ["joins"]);

    // joinLook is pure read and counts the 1 doubled tie (Loom A).
    const look = read((db) => joinLook(db, keep.id, drop.id));
    expect(look.refused).toBeNull();
    expect(look.keep).toMatchObject({ link: `sosia:fact/${keep.id}`, name: "Press tools", kind: "skill" });
    expect(look.keep.ties).toContain("Loom A");
    expect(look.keep.ties).toContain("Loom B");
    expect(look.drop).toMatchObject({ link: `sosia:fact/${drop.id}`, name: "PressTools", kind: "skill" });
    expect(look.drop.ties).toContain("Loom A");
    expect(look.drop.ties).toContain("Loom C");
    expect(look.drop.ties).toContain("Loom D");
    expect(look.doubled).toBe(1);
    expect(dumpTables(twinDbPath(home), ["joins"])).toEqual(beforeAll);

    // Join!
    const res = joinFacts(home, keep.id, drop.id, { now: new Date(T1) });
    expect(res.keep).toBe(`sosia:fact/${keep.id}`);
    expect(res.join).toBeGreaterThan(0);

    read((db) => {
      // Press tools now has 4 live ties (Loom A, B, C, D); duplicate edge on drop is withdrawn and its evidence moved to keepEdgeA.
      const keepTies = db
        .prepare("SELECT from_id, to_id, relation FROM career_edges WHERE (from_id = ? OR to_id = ?) AND invalidated_at IS NULL ORDER BY id")
        .all(keep.id, keep.id) as Array<{ from_id: number; to_id: number; relation: string }>;
      expect(keepTies).toHaveLength(4);
      expect(keepTies.map((e) => e.from_id).sort((a, b) => a - b)).toEqual([loomA.id, loomB.id, loomC.id, loomD.id].sort((a, b) => a - b));

      // Duplicate edge on drop is withdrawn, its document evidence is on keepEdgeA.
      const dropA = db.prepare("SELECT invalidated_at FROM career_edges WHERE id = ?").get(dropEdgeA.edgeId) as { invalidated_at: string | null };
      expect(dropA.invalidated_at).toBe(T1);
      const keepAEv = db.prepare("SELECT id FROM career_evidence WHERE target = ? AND id = ?").get(`edge:${keepEdgeA.edgeId}`, dropEdgeA.evId);
      expect(keepAEv).toBeDefined();

      // Drop is withdrawn (never deleted), and joinedInto resolves drop -> keep.
      const dropNode = getCareerNode(drop.id, { db });
      expect(dropNode?.invalidatedAt).toBe(T1);
      expect(joinedInto(db, drop.id)).toBe(keep.id);
      expect(joinedInto(db, keep.id)).toBeNull();

      // Direct edge between keep and drop is withdrawn.
      const between = db
        .prepare("SELECT invalidated_at FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'related_to'")
        .get(drop.id, keep.id) as { invalidated_at: string | null };
      expect(between.invalidated_at).toBe(T1);

      // Versions & facets moved properly without overwriting existing keep facets.
      const keepVers = (db.prepare("SELECT version FROM career_skill_versions WHERE skill_id = ? ORDER BY version").all(keep.id) as Array<{ version: string }>).map((v) => v.version);
      expect(keepVers).toEqual(["2.0", "3.1"]);
      const keepFacets = db.prepare("SELECT facet, value FROM career_facets WHERE node_id = ? ORDER BY facet").all(keep.id) as Array<{ facet: string; value: string }>;
      expect(keepFacets).toEqual([
        { facet: "architecture", value: "Modular frame" },
        { facet: "scale", value: "Twelve presses" },
      ]);

      // joins.moved holds ONLY ids/numbers/timestamps: ZERO fact names or paper words!
      const joinRow = db.prepare("SELECT moved, undone_at FROM joins WHERE id = ?").get(res.join) as { moved: string; undone_at: string | null };
      expect(joinRow.undone_at).toBeNull();
      for (const forbidden of ["Press tools", "PressTools", "Loom", "manual", "logbook", "Modular", "Twelve", "mill-a", "mill-b", "architecture", "scale", "2.0", "3.1"]) {
        expect(joinRow.moved).not.toContain(forbidden);
      }

      // D34 accounting stays clean after join!
      const acc = accountedPieces(db);
      expect(acc.missing).toEqual([]);
      expect(acc.doubleCounted).toEqual([]);
    });

    // Undo puts every table back row-for-row, and marks joins.undone_at!
    const undone = undoJoin(home, res.join, { now: new Date(T2) });
    expect(undone.drop).toBe(`sosia:fact/${drop.id}`);
    expect(dumpTables(twinDbPath(home), ["joins"])).toEqual(beforeAll);

    read((db) => {
      const joinRow = db.prepare("SELECT undone_at FROM joins WHERE id = ?").get(res.join) as { undone_at: string | null };
      expect(joinRow.undone_at).toBe(T2);
      expect(joinedInto(db, drop.id)).toBeNull();
      const acc = accountedPieces(db);
      expect(acc.missing).toEqual([]);
      expect(acc.doubleCounted).toEqual([]);
    });
  });

  it("AC 3: joining two roles at Larkspur Maps (one employerless, and both with employer edges) keeps one employer edge and fills/undoes missing dates", () => {
    const larkspur = makeFact({ kind: "employer", name: "Larkspur Maps", confirmed: true, docText: "Worked at Larkspur Maps." });
    const roleA = makeFact({ kind: "role", name: "Map Maker", validFrom: "2018", confirmed: true, docText: "Map Maker at Larkspur Maps from 2018." });
    const roleB = makeFact({ kind: "role", name: "Cartographer", validTo: "2021", confirmed: true, docText: "Cartographer until 2021." });
    linkWithEvidence(roleA.id, larkspur.id, "role_at", roleA.docLink!, "Map Maker at Larkspur Maps.", { confirmed: true });

    const before = dumpTables(twinDbPath(home), ["joins"]);
    const { join } = joinFacts(home, roleA.id, roleB.id, { now: new Date(T1) });

    read((db) => {
      const empEdges = db
        .prepare("SELECT to_id FROM career_edges WHERE from_id = ? AND relation = 'role_at' AND invalidated_at IS NULL")
        .all(roleA.id) as Array<{ to_id: number }>;
      expect(empEdges).toEqual([{ to_id: larkspur.id }]);
      expect(severalEmployers(db)(roleA.id)).toBe(false);
      // Keep's start stayed 2018 and missing end was filled from drop (2021).
      const node = getCareerNode(roleA.id, { db })!;
      expect(node.validFrom).toBe("2018");
      expect(node.validTo).toBe("2021");
    });

    undoJoin(home, join, { now: new Date(T2) });
    expect(dumpTables(twinDbPath(home), ["joins"])).toEqual(before);

    // Also test when BOTH roles have role_at to Larkspur Maps -> still exactly one live employer edge.
    linkWithEvidence(roleB.id, larkspur.id, "role_at", roleB.docLink!, "Cartographer at Larkspur Maps.", { confirmed: true });
    const { join: j2 } = joinFacts(home, roleA.id, roleB.id, { now: new Date(T2) });
    read((db) => {
      const empEdges = db
        .prepare("SELECT to_id FROM career_edges WHERE from_id = ? AND relation = 'role_at' AND invalidated_at IS NULL")
        .all(roleA.id) as Array<{ to_id: number }>;
      expect(empEdges).toEqual([{ to_id: larkspur.id }]);
      expect(severalEmployers(db)(roleA.id)).toBe(false);
    });
    undoJoin(home, j2, { now: new Date(T3) });
  });

  it("AC 4: differing dates (2012 vs 2013) keep 2012 on keep, surface one dates question on the job card, and answering blocks undo until taken back", () => {
    const emp = makeFact({ kind: "employer", name: "Gullwing Ferries", confirmed: true, docText: "Gullwing Ferries." });
    const keep = makeFact({ kind: "role", name: "Harbour Pilot", validFrom: "2012", validTo: "2016", confirmed: true, docText: "Harbour Pilot 2012-2016 at Gullwing Ferries." });
    const drop = makeFact({ kind: "role", name: "Port Pilot", validFrom: "2013", validTo: "2016", confirmed: true, docText: "Port Pilot 2013-2016 at Gullwing Ferries." });
    linkWithEvidence(keep.id, emp.id, "role_at", keep.docLink!, "Harbour Pilot at Gullwing Ferries.", { confirmed: true });
    linkWithEvidence(drop.id, emp.id, "role_at", drop.docLink!, "Port Pilot at Gullwing Ferries.", { confirmed: true });

    const { join } = joinFacts(home, keep.id, drop.id, { now: new Date(T1) });

    // Dates on keep stay 2012 (never silently overwritten).
    read((db) => {
      const node = getCareerNode(keep.id, { db })!;
      expect(node.validFrom).toBe("2012");
      expect(node.validTo).toBe("2016");
    });

    // Job card surfaces keep's line with ONE open `dates` question offering both 2012 and 2013.
    const { cards } = read((db) => careerCards(db, { limit: 20 }));
    const card = cards.find((c) => c.employer === "Gullwing Ferries");
    expect(card).toBeDefined();
    const line = card!.lines.find((l) => l.fact?.id === keep.id);
    expect(line).toBeDefined();
    const dateQs = (line!.questions ?? []).filter((q) => q.kind === "dates");
    expect(dateQs).toHaveLength(1);
    const q = dateQs[0]!;
    expect(q.choices.map((c) => c.label).sort()).toEqual(["2012", "2013"]);
    const pick2013 = q.choices.find((c) => c.label === "2013")!;
    expect(pick2013.sources.length).toBeGreaterThan(0);

    // Answering the dates question updates keep to 2013 and blocks undoJoin until taken back.
    const answered = answerQuestion(home, { print: line!.key, question: q.question, choice: pick2013.choice }, { now: T2 });
    expect(answered.state).toBe("answered");
    read((db) => {
      expect(getCareerNode(keep.id, { db })!.validFrom).toBe("2013");
    });
    expect(() => undoJoin(home, join, { now: new Date(T3) })).toThrow(JoinError);

    // Taking back the answer restores 2012 and allows undoJoin cleanly.
    takeBackAnswer(home, answered.print, q.question, { now: T3 });
    read((db) => {
      expect(getCareerNode(keep.id, { db })!.validFrom).toBe("2012");
    });
    undoJoin(home, join, { now: new Date("2026-07-01T14:00:00.000Z") });
    read((db) => {
      expect(getCareerNode(drop.id, { db })!.invalidatedAt).toBeNull();
    });
  });

  it("AC 5: a new paper naming PressTools after join matches Press tools without creating a new fact, renaming Press tools, or treating PressTools as refused", () => {
    const keep = makeFact({ kind: "skill", name: "Press tools", confirmed: true, docText: "Press tools spec." });
    const drop = makeFact({ kind: "skill", name: "PressTools", confirmed: true, docText: "PressTools notes." });
    joinFacts(home, keep.id, drop.id, { now: new Date(T1) });

    // Refusal index does NOT consider PressTools refused!
    read((db) => {
      const facts = factIdentities(db);
      const change = { do: "fact", kind: "skill", name: "PressTools" } as const;
      expect(factMatches(change, facts).sure.map((r) => r.id)).toEqual([keep.id]);
      expect(refusedAcross(db, change, refusalIndex(db, facts))).toBe(false);
    });

    // Suggest and accept a new paper naming PressTools -> lands on Press tools, keeps name "Press tools", no new skill node.
    const later = addDocument(home, { name: "later-cv.txt", text: "Built harbour rigs with PressTools." }, { now: T2 });
    expect(
      suggest(
        home,
        { source: later.link, change: { do: "fact", kind: "skill", name: "PressTools" }, passage: "Built harbour rigs with PressTools." },
        { now: T2 },
      ),
    ).toBe("added");
    const sugId = read((db) => Number((db.prepare("SELECT MAX(id) AS id FROM suggestions").get() as { id: number }).id));
    const countBefore = read((db) => Number((db.prepare("SELECT COUNT(*) AS n FROM career_nodes WHERE kind = 'skill'").get() as { n: number }).n));
    accept(home, [sugId], { now: T3 });

    read((db) => {
      const countAfter = Number((db.prepare("SELECT COUNT(*) AS n FROM career_nodes WHERE kind = 'skill'").get() as { n: number }).n);
      expect(countAfter).toBe(countBefore);
      const keepNode = getCareerNode(keep.id, { db })!;
      expect(keepNode.name).toBe("Press tools");
      const ev = db.prepare("SELECT target FROM career_evidence WHERE source = ?").get(later.link) as { target: string } | undefined;
      expect(ev?.target).toBe(`node:${keep.id}`);
    });
  });

  it("AC 6: undo refuses when a later yes rests on a moved tie, and A->B->C chains open(A)->C, skills delta, and block undoing A->B until B->C is undone", () => {
    const project = makeFact({ kind: "project", name: "Pier Crane", validFrom: "2020", validTo: "2022", confirmed: true, docText: "Pier Crane." });
    const a = makeFact({ kind: "skill", name: "PressTools", confirmed: true, docText: "PressTools A." });
    const b = makeFact({ kind: "skill", name: "P-Tools", confirmed: true, docText: "P-Tools B." });
    const c = makeFact({ kind: "skill", name: "Press tools", confirmed: true, docText: "Press tools C." });
    // Unconfirmed tie on A that will move onto B then C.
    linkWithEvidence(project.id, a.id, "uses_skill", a.docLink!, "Used PressTools on Pier Crane.", { confirmed: false });

    // Record a neighbour skills snapshot before joining so we can check delta joinedInto.
    const store = openNeighbours(home);
    const { neighbour } = addNeighbour(store, { name: "Skill Learner", reads: ["skills"] });
    store.close();
    const snap0 = skillsFor(home, neighbour, {});
    expect("mark" in snap0).toBe(true);

    // Join A -> B, then B -> C.
    const jAB = joinFacts(home, b.id, a.id, { now: new Date(T1) });
    const jBC = joinFacts(home, c.id, b.id, { now: new Date(T2) });

    read((db) => {
      expect(joinedInto(db, a.id)).toBe(c.id);
      expect(joinedInto(db, b.id)).toBe(c.id);
      expect(joinedInto(db, c.id)).toBeNull();

      // open("sosia:fact/<A>") follows the chain to C with joinedFrom!
      const opened = open(db, `sosia:fact/${a.id}`);
      expect(opened && "link" in opened && opened.link).toBe(`sosia:fact/${c.id}`);
      expect(opened && "joinedFrom" in opened && opened.joinedFrom).toBe(`sosia:fact/${a.id}`);
    });

    // skills delta reports A withdrawn with joinedInto -> C!
    const delta = skillsFor(home, neighbour, { since: (snap0 as { mark: string }).mark });
    expect("skills" in delta).toBe(true);
    const aDelta = (delta as { skills: Array<{ link: string; state: string; joinedInto?: string }> }).skills.find((s) => s.link === `sosia:fact/${a.id}`);
    expect(aDelta).toEqual({ link: `sosia:fact/${a.id}`, state: "withdrawn", joinedInto: `sosia:fact/${c.id}` });

    // Undoing A -> B while B -> C is active MUST refuse cleanly!
    const snapMid = dumpTables();
    expect(() => undoJoin(home, jAB.join, { now: new Date(T3) })).toThrow(JoinError);
    expect(dumpTables()).toEqual(snapMid);

    // Owner says yes (via tie suggestion) to the moved tie on C -> undoing B -> C MUST refuse cleanly!
    const confirmDoc = addDocument(home, { name: "confirm-tie.txt", text: "Used Press tools on Pier Crane." }, { now: T3 });
    expect(
      suggest(
        home,
        {
          source: confirmDoc.link,
          change: { do: "tie", kind: "skill", name: "Press tools", to: { kind: "project", name: "Pier Crane" } },
          passage: "Used Press tools on Pier Crane.",
        },
        { now: T3 },
      ),
    ).toBe("added");
    const tieSugId = read((db) => Number((db.prepare("SELECT MAX(id) AS id FROM suggestions").get() as { id: number }).id));
    accept(home, [tieSugId], { now: T3 });
    const snapAfterYes = dumpTables();
    expect(() => undoJoin(home, jBC.join, { now: new Date("2026-07-01T14:00:00.000Z") })).toThrow(JoinError);
    expect(dumpTables()).toEqual(snapAfterYes);

    // Owner says no to a moved tie -> undoing MUST also refuse cleanly!
    const p2 = makeFact({ kind: "project", name: "Dry Dock", validFrom: "2020", validTo: "2021", confirmed: true, docText: "Dry Dock." });
    const sKeep = makeFact({ kind: "skill", name: "Tar caulking", confirmed: true, docText: "Tar caulking." });
    const sDrop = makeFact({ kind: "skill", name: "TarCaulk", confirmed: true, docText: "TarCaulk." });
    linkWithEvidence(p2.id, sDrop.id, "uses_skill", sDrop.docLink!, "Used TarCaulk at Dry Dock.", { confirmed: false });
    const jNo = joinFacts(home, sKeep.id, sDrop.id, { now: new Date(T1) });
    const movedEdge = read((db) =>
      Number((db.prepare("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'uses_skill' AND invalidated_at IS NULL").get(p2.id, sKeep.id) as { id: number }).id),
    );
    sayNoToTie(home, movedEdge, { now: T2 });
    const snapAfterNo = dumpTables();
    expect(() => undoJoin(home, jNo.join, { now: new Date(T3) })).toThrow(JoinError);
    expect(dumpTables()).toEqual(snapAfterNo);

    // Test clean chain unwind on a fresh chain without a later yes:
    const x = makeFact({ kind: "skill", name: "RopeWork", confirmed: true, docText: "RopeWork." });
    const y = makeFact({ kind: "skill", name: "R-Work", confirmed: true, docText: "R-Work." });
    const z = makeFact({ kind: "skill", name: "Rope work", confirmed: true, docText: "Rope work." });
    const jXY = joinFacts(home, y.id, x.id, { now: new Date(T1) });
    const jYZ = joinFacts(home, z.id, y.id, { now: new Date(T2) });
    expect(() => undoJoin(home, jXY.join, { now: new Date(T3) })).toThrow(JoinError);
    undoJoin(home, jYZ.join, { now: new Date(T3) });
    undoJoin(home, jXY.join, { now: new Date("2026-07-01T14:00:00.000Z") });
    read((db) => {
      expect(joinedInto(db, x.id)).toBeNull();
      expect(getCareerNode(x.id, { db })!.invalidatedAt).toBeNull();
      expect(getCareerNode(y.id, { db })!.invalidatedAt).toBeNull();
    });
  });

  it("AC 7: state of keep stays its own — a yes only on drop leaves keep waiting", () => {
    const keep = makeFact({ kind: "skill", name: "Tide tables", confirmed: false, docText: "Draft notes mention Tide tables." });
    const drop = makeFact({ kind: "skill", name: "TideTables", confirmed: true, docText: "Confirmed TideTables." });

    read((db) => {
      const states = statesFor(db);
      expect(states({ nodeId: keep.id }).state).toBe("waits");
      expect(states({ nodeId: drop.id }).state).toBe("yes");
    });

    joinFacts(home, keep.id, drop.id, { now: new Date(T1) });

    read((db) => {
      const states = statesFor(db);
      expect(states({ nodeId: keep.id }).state).toBe("waits");
      expect(getCareerNode(keep.id, { db })!.confirmationState).toBe("inferred");
      const ownerYes = db.prepare("SELECT 1 FROM owner_yes WHERE node_id = ?").get(keep.id);
      expect(ownerYes).toBeUndefined();
      // Drop's owner-self confirmation row stayed on withdrawn drop, not moved onto keep.
      const keepOwnerSelf = db
        .prepare("SELECT 1 FROM career_evidence WHERE target = ? AND source_kind = 'owner'")
        .get(`node:${keep.id}`);
      expect(keepOwnerSelf).toBeUndefined();
    });
  });

  it("AC 9: forgetting a paper behind moved evidence scrubs twin, snapshot, backup, and joins.moved while undo still works for the rest; forgetting sole source of drop drops the join row", async () => {
    const marker = "qzx9184m";
    const keep = makeFact({ kind: "skill", name: "Anchor smithing", confirmed: true, docText: "Forged anchors at North Yard." });
    const drop = makeFact({ kind: "skill", name: "AnchorSmith", confirmed: true, docText: `AnchorSmith work at ${marker} pier.` });
    const dropSecondDoc = addDocument(home, { name: "second-smith.txt", text: "AnchorSmith repairs in winter." }, { now: T0 });
    const stayEvId = write(home, (db) =>
      addCareerEvidence({ nodeId: drop.id }, { sourceKind: "document", source: dropSecondDoc.link, passage: "AnchorSmith repairs in winter." }, { db, now: T0 }).id,
    );

    const { join } = joinFacts(home, keep.id, drop.id, { now: new Date(T1) });
    const snapshot = path.join(home, "twin.db.before-format-10-2026-07-01T10-00-00Z");
    const saved = path.join(home, "backups", "saved.sosia");
    const restored = path.join(root, "restored");
    fs.copyFileSync(twinDbPath(home), snapshot);
    await makeBackup({ home, to: saved, now: new Date(T1) });

    forget(home, drop.docLink!, { now: T2 });
    await restoreBackup({ file: saved, home: restored });

    for (const file of [twinDbPath(home), snapshot, twinDbPath(restored)]) {
      expect(fs.readFileSync(file).includes(marker)).toBe(false);
      read((db) => {
        const row = db.prepare("SELECT moved FROM joins WHERE id = ?").get(join) as { moved: string };
        const moved = JSON.parse(row.moved) as Array<{ t: string; id?: number }>;
        expect(moved.some((e) => e.t === "ev_node" && e.id === drop.evId)).toBe(false);
        expect(moved.some((e) => e.t === "ev_node" && e.id === stayEvId)).toBe(true);
      }, file);
    }

    // Undo still works for the surviving moved evidence!
    undoJoin(home, join, { now: new Date(T3) });
    read((db) => {
      expect(getCareerNode(drop.id, { db })!.invalidatedAt).toBeNull();
      const ev = db.prepare("SELECT target FROM career_evidence WHERE id = ?").get(stayEvId) as { target: string };
      expect(ev.target).toBe(`node:${drop.id}`);
    });

    // Now test forgetting the SOLE paper behind a joined drop -> drop node and joins row are completely deleted!
    const soleMarker = "wvp4429k";
    const soleKeep = makeFact({ kind: "skill", name: "Keel laying", confirmed: true, docText: "Keel laying at South Slip." });
    const soleDrop = makeFact({ kind: "skill", name: "KeelLay", confirmed: false, docText: `KeelLay note with ${soleMarker}.` });
    const { join: soleJoin } = joinFacts(home, soleKeep.id, soleDrop.id, { now: new Date(T1) });
    forget(home, soleDrop.docLink!, { now: T2 });
    read((db) => {
      expect(db.prepare("SELECT 1 FROM career_nodes WHERE id = ?").get(soleDrop.id)).toBeUndefined();
      expect(db.prepare("SELECT 1 FROM joins WHERE id = ?").get(soleJoin)).toBeUndefined();
      expect(fs.readFileSync(twinDbPath(home)).includes(soleMarker)).toBe(false);
    });
  });

  it("AC 10: a held paper behind a tie of drop stays silent at every door (EDGE_DOORS) after join, and appears once released", () => {
    const heldPaper = addDocument(home, { name: "held-kiln.txt", text: PASSAGE }, { now: T0 });
    holdPaper(home, heldPaper.id);
    letAllSee(home);

    // Create the EDGE_DOORS graph where the edges rest on the held paper, plus an alternate skill/role/project
    // whose held edge moves onto the canonical EDGE_DOORS nodes via joinFacts!
    const ids = write(home, (db) => {
      const at = { db, now: T0 };
      const yes = { confirmationState: "owner_confirmed" as const };
      addEdges(db, { source: heldPaper.link, from: null, confirmed: false });
      // Also attach a second held edge via a joined drop skill ("KilnWatching") -> "Kiln watching"
      const keepSkill = db.prepare("SELECT id FROM career_nodes WHERE name = 'Kiln watching'").get() as { id: number };
      const dropSkill = upsertCareerNode({ kind: "skill", name: "KilnWatching", ...yes }, at);
      const keepProject = db.prepare("SELECT id FROM career_nodes WHERE name = 'Night firing'").get() as { id: number };
      const dropEdge = linkCareerNodes({ fromId: keepProject.id, toId: dropSkill.id, relation: "uses_skill" }, at);
      addCareerEvidence({ edgeId: dropEdge.id }, { sourceKind: "document", source: heldPaper.link, passage: PASSAGE }, at);
      return { keepSkillId: Number(keepSkill.id), dropSkillId: dropSkill.id };
    });

    joinFacts(home, ids.keepSkillId, ids.dropSkillId, { now: new Date(T1) });

    // Every door in EDGE_DOORS MUST stay completely silent about the held edges & passage!
    const db = openTwin(home);
    try {
      for (const door of EDGE_DOORS) {
        expect(door.tells(db), `door "${door.name}" leaked a held moved tie`).toBe(false);
      }
    } finally {
      db.close();
    }

    // Releasing the paper makes the moved tie visible through owner doors.
    releasePaper(home, heldPaper.id);
    const dbAfter = openTwin(home);
    try {
      const openDoor = EDGE_DOORS.find((d) => d.name === "the edges in open")!;
      expect(openDoor.tells(dbAfter)).toBe(true);
    } finally {
      dbAfter.close();
    }
  });

  it("AC 11: refuses certificates, mismatched kinds, non-joinable kinds, roles at different employers, withdrawn/denied facts, self-join, and mirrors with plain sentences and zero writes", () => {
    const cert1 = makeFact({ kind: "certification", name: "Harbour Safety 1", confirmed: true, docText: "Cert 1." });
    const cert2 = makeFact({ kind: "certification", name: "Harbour Safety 2", confirmed: true, docText: "Cert 2." });
    const skill = makeFact({ kind: "skill", name: "Sail stitching", confirmed: true, docText: "Sail stitching." });
    const concept = makeFact({ kind: "concept", name: "Sail lofting", confirmed: true, docText: "Sail lofting." });
    const dom1 = makeFact({ kind: "domain", name: "Harbour craft", confirmed: true, docText: "Domain 1." });
    const dom2 = makeFact({ kind: "domain", name: "Harbour trades", confirmed: true, docText: "Domain 2." });
    const emp1 = makeFact({ kind: "employer", name: "Gullwing Ferries", confirmed: true, docText: "Gullwing Ferries." });
    const emp2 = makeFact({ kind: "employer", name: "Larkspur Maps", confirmed: true, docText: "Larkspur Maps." });
    const role1 = makeFact({ kind: "role", name: "Deckhand", confirmed: true, docText: "Deckhand at Gullwing Ferries." });
    const role2 = makeFact({ kind: "role", name: "Deck hand", confirmed: true, docText: "Deck hand at Larkspur Maps." });
    linkWithEvidence(role1.id, emp1.id, "role_at", role1.docLink!, "Deckhand at Gullwing Ferries.", { confirmed: true });
    linkWithEvidence(role2.id, emp2.id, "role_at", role2.docLink!, "Deck hand at Larkspur Maps.", { confirmed: true });
    const deniedSkill = makeFact({ kind: "skill", name: "Broken oar", confirmed: false, docText: "Broken oar." });
    sayNoToFact(home, deniedSkill.id, { now: T0 });
    const liveSkill2 = makeFact({ kind: "skill", name: "Canvas work", confirmed: true, docText: "Canvas work." });
    const withdrawnSkill = makeFact({ kind: "skill", name: "Old canvas", confirmed: true, docText: "Old canvas." });
    write(home, (db) => {
      db.prepare("UPDATE career_nodes SET invalidated_at = ? WHERE id = ?").run(T0, withdrawnSkill.id);
    });

    const cases: Array<[string, number, number, RegExp]> = [
      ["two certificates", cert1.id, cert2.id, /certificate/i],
      ["mismatched kinds", skill.id, concept.id, /different kinds/i],
      ["non-joinable kind", dom1.id, dom2.id, /can be joined/i],
      ["roles at different employers", role1.id, role2.id, /different employers/i],
      ["withdrawn fact", liveSkill2.id, withdrawnSkill.id, /withdrawn|denied/i],
      ["denied fact", liveSkill2.id, deniedSkill.id, /withdrawn|denied/i],
      ["self-join", skill.id, skill.id, /itself/i],
    ];

    const before = dumpTables();
    for (const [label, k, d, pattern] of cases) {
      const look = read((db) => joinLook(db, k, d));
      expect(look.refused, `joinLook(${label})`).toMatch(pattern);
      expect(() => joinFacts(home, k, d, { now: new Date(T1) }), `joinFacts(${label})`).toThrow(JoinError);
      expect(() => joinFacts(home, k, d, { now: new Date(T1) }), `joinFacts(${label}) message`).toThrow(pattern);
    }
    expect(() => read((db) => joinLook(db, skill.id, 999999))).toThrow(JoinError);
    expect(() => joinFacts(home, skill.id, 999999, { now: new Date(T1) })).toThrow(JoinError);
    expect(dumpTables()).toEqual(before);

    // Mirror twin refuses with MirrorError and writes nothing.
    const mirrorHome = path.join(root, "mirror");
    makeDemo({ home: mirrorHome, mode: "mirror" });
    const mirrorBefore = fs.readFileSync(twinDbPath(mirrorHome));
    const [m1, m2] = read(
      (db) => (db.prepare("SELECT id FROM career_nodes WHERE kind = 'skill' AND invalidated_at IS NULL ORDER BY id LIMIT 2").all() as Array<{ id: number }>).map((r) => Number(r.id)),
      twinDbPath(mirrorHome),
    );
    expect(() => joinFacts(mirrorHome, m1!, m2!, { now: new Date(T1) })).toThrow(MirrorError);
    expect(fs.readFileSync(twinDbPath(mirrorHome))).toEqual(mirrorBefore);
  });

  it("AC 12: a held paper behind drop's differing date does not surface a dates question until released", () => {
    const emp = makeFact({ kind: "employer", name: "Moorhen Press", confirmed: true, docText: "Moorhen Press." });
    const keep = makeFact({ kind: "role", name: "Typesetter", validFrom: "2014", validTo: "2017", confirmed: true, docText: "Typesetter 2014-2017." });
    const heldDrop = makeFact({ kind: "role", name: "Type Setter", validFrom: "2015", validTo: "2017", confirmed: false, docText: "Type Setter 2015-2017." });
    linkWithEvidence(keep.id, emp.id, "role_at", keep.docLink!, "Typesetter at Moorhen Press.", { confirmed: true });
    linkWithEvidence(heldDrop.id, emp.id, "role_at", heldDrop.docLink!, "Type Setter at Moorhen Press.", { confirmed: false });
    holdPaper(home, heldDrop.docId!);

    joinFacts(home, keep.id, heldDrop.id, { now: new Date(T1) });

    // While heldDrop's paper is held, NO dates question surfaces!
    const whileHeld = read((db) => careerCards(db, { limit: 20 }));
    const cardHeld = whileHeld.cards.find((c) => c.employer === "Moorhen Press");
    const lineHeld = cardHeld?.lines.find((l) => l.fact?.id === keep.id);
    expect(lineHeld?.questions?.some((q) => q.kind === "dates") ?? false).toBe(false);

    // Once released, the dates question appears!
    releasePaper(home, heldDrop.docId!);
    const afterRelease = read((db) => careerCards(db, { limit: 20 }));
    const cardOpen = afterRelease.cards.find((c) => c.employer === "Moorhen Press");
    const lineOpen = cardOpen?.lines.find((l) => l.fact?.id === keep.id);
    expect(lineOpen?.questions?.some((q) => q.kind === "dates")).toBe(true);
  });

  it("High 1: does not copy dates from a held drop onto unheld keep, and joinLook hides held employer edges instead of leaking suggestionEmployer", () => {
    const emp = makeFact({ kind: "employer", name: "Osprey Yard", confirmed: true, docText: "Osprey Yard." });
    const keep = makeFact({ kind: "role", name: "Hullwright", confirmed: true, docText: "Hullwright work." });
    const heldDrop = makeFact({
      kind: "role",
      name: "Hull Wright",
      validFrom: "2019",
      validTo: "2021",
      confirmed: false,
      attributes: { suggestionEmployer: "Osprey Yard" },
      docText: "Hull Wright at Osprey Yard 2019-2021.",
    });
    // Also attach a held employer edge on heldDrop (backed by heldDrop's held paper)
    linkWithEvidence(heldDrop.id, emp.id, "role_at", heldDrop.docLink!, "Hull Wright at Osprey Yard.", { confirmed: false });
    holdPaper(home, heldDrop.docId!);

    // joinLook must NOT leak held employer via suggestionEmployer fallback or held dates
    const look = read((db) => joinLook(db, keep.id, heldDrop.id));
    expect(look.drop.employer).toBeNull();
    expect(look.drop.from).toBeNull();
    expect(look.drop.to).toBeNull();

    // Also test an unheld drop whose ONLY employer edge is held, with suggestionEmployer attribute set
    const unheldDropWithHeldEmp = makeFact({
      kind: "role",
      name: "Boat Builder",
      confirmed: true,
      attributes: { suggestionEmployer: "Osprey Yard" },
      docText: "Boat Builder.",
    });
    linkWithEvidence(unheldDropWithHeldEmp.id, emp.id, "role_at", heldDrop.docLink!, "Boat Builder at Osprey Yard.", { confirmed: false });
    const look2 = read((db) => joinLook(db, keep.id, unheldDropWithHeldEmp.id));
    expect(look2.drop.employer).toBeNull();

    // Joining heldDrop into keep must NOT copy 2019/2021 onto keep!
    joinFacts(home, keep.id, heldDrop.id, { now: new Date(T1) });
    read((db) => {
      const opened = open(db, `sosia:fact/${keep.id}`);
      expect(opened && "fact" in opened && opened.fact.node.validFrom).toBeNull();
      expect(opened && "fact" in opened && opened.fact.node.validTo).toBeNull();
    });
  });

  it("High 2: refuses joining a life:outside (or life:work) drop into a less-restricted keep, and openFor checks joinedFrom visibility/side", () => {
    const keepSkill = makeFact({ kind: "skill", name: "Wood carving", confirmed: true, docText: "Wood carving at work." });
    const outsideDrop = makeFact({
      kind: "skill",
      name: "WoodCarving",
      confirmed: true,
      attributes: { life: "outside" },
      docText: "Secret hobby WoodCarving.",
    });
    const hobbyProj = makeFact({
      kind: "project",
      name: "Garden Bench",
      confirmed: true,
      attributes: { life: "outside" },
      docText: "Garden Bench hobby.",
    });
    linkWithEvidence(hobbyProj.id, outsideDrop.id, "uses_skill", outsideDrop.docLink!, "Used WoodCarving on Garden Bench.", { confirmed: true });

    // Refuses joining life:outside drop into unmarked keep (both joinLook and joinFacts)
    const look = read((db) => joinLook(db, keepSkill.id, outsideDrop.id));
    expect(look.refused).toMatch(/outside work/i);
    expect(() => joinFacts(home, keepSkill.id, outsideDrop.id, { now: new Date(T1) })).toThrow(JoinError);

    // Also refuses joining life:work drop into unmarked keep
    const workDrop = makeFact({ kind: "skill", name: "WorkCarving", confirmed: true, attributes: { life: "work" }, docText: "WorkCarving." });
    expect(read((db) => joinLook(db, keepSkill.id, workDrop.id)).refused).toMatch(/work/i);
    expect(() => joinFacts(home, keepSkill.id, workDrop.id, { now: new Date(T1) })).toThrow(JoinError);

    // Joining outside -> outside still succeeds, and stays hidden from Work / resumeFacts!
    const keepOutside = makeFact({
      kind: "skill",
      name: "Carving wood",
      confirmed: true,
      attributes: { life: "outside" },
      docText: "Hobby carving wood.",
    });
    const { join: outsideJoin } = joinFacts(home, keepOutside.id, outsideDrop.id, { now: new Date(T1) });
    expect(outsideJoin).toBeGreaterThan(0);
    read((db) => {
      const res = resumeFacts(db, "Need Carving wood and WoodCarving");
      expect(res.requirements).toEqual([]);
      expect(res.facts.some((f) => f.link === `sosia:fact/${keepOutside.id}`)).toBe(false);
    });

    // openFor: private drop in choices.db must return none when opening sosia:fact/<drop>
    const pubKeep = makeFact({ kind: "skill", name: "Rivet work", confirmed: true, docText: "Rivet work." });
    const privDrop = makeFact({ kind: "skill", name: "RivetWork", confirmed: true, docText: "RivetWork." });
    const choices = openChoices(home);
    try {
      read((db) => {
        chooseSeen(db, choices, `sosia:fact/${privDrop.id}`, "private");
      });
      joinFacts(home, pubKeep.id, privDrop.id, { now: new Date(T1) });
      const ans = read((db) => askForOthers(db, choices, { tool: "open", link: `sosia:fact/${privDrop.id}` }));
      expect(ans).toEqual({ passages: [], described: [] });

      // Off-side drop must also return none when opening sosia:fact/<drop> on another side
      const workSide = addSide(choices, { name: "Work", tone: "plain" });
      const hobbySide = addSide(choices, { name: "Hobby", tone: "plain" });
      const projKeep = makeFact({ kind: "project", name: "Harbour Pier", confirmed: true, docText: "Harbour Pier." });
      const projDrop = makeFact({ kind: "project", name: "Old Pier", confirmed: true, docText: "Old Pier." });
      read((db) => {
        chooseSeen(db, choices, `sosia:fact/${projKeep.id}`, "public");
        chooseSeen(db, choices, `sosia:fact/${projDrop.id}`, "public");
        chooseSide(db, choices, `sosia:fact/${projKeep.id}`, workSide.id);
        chooseSide(db, choices, `sosia:fact/${projDrop.id}`, hobbySide.id);
      });
      joinFacts(home, projKeep.id, projDrop.id, { now: new Date(T1) });
      const offSideAns = read((db) =>
        askForOthers(db, choices, { tool: "open", link: `sosia:fact/${projDrop.id}` }, sideLimit(db, choices, workSide.id)),
      );
      expect(offSideAns).toEqual({ passages: [], described: [] });
    } finally {
      choices.close();
    }
  });

  it("High 3 (3A, 3B, 3C, 3D): pre-join takeBack and undoAuto refuse against active joins, and undoJoin detects corrupted ev_edge / auto_accepts", async () => {
    // 3A: pre-join fact yes that created drop (undo.node === null)
    const keepA = makeFact({ kind: "skill", name: "Rope splice", confirmed: true, docText: "Rope splice." });
    const docA = addDocument(home, { name: "splice-a.txt", text: "Used RopeSplice on deck." }, { now: T0 });
    suggest(home, { source: docA.link, change: { do: "fact", kind: "skill", name: "RopeSplice" }, passage: "Used RopeSplice on deck." }, { now: T0 });
    const sugCreateDrop = read((db) => Number((db.prepare("SELECT MAX(id) AS id FROM suggestions").get() as { id: number }).id));
    accept(home, [sugCreateDrop], { now: T0 });
    const dropAId = read((db) => Number((db.prepare("SELECT id FROM career_nodes WHERE name = 'RopeSplice'").get() as { id: number }).id));
    const jA = joinFacts(home, keepA.id, dropAId, { now: new Date(T1) });

    expect(() => takeBack(home, sugCreateDrop)).toThrow(DecisionError);
    read((db) => {
      expect(getCareerNode(dropAId, { db })).not.toBeNull();
      expect(joinedInto(db, dropAId)).toBe(keepA.id);
    });
    // After undoJoin, takeBack succeeds cleanly!
    undoJoin(home, jA.join, { now: new Date(T2) });
    takeBack(home, sugCreateDrop);
    expect(read((db) => getCareerNode(dropAId, { db }))).toBeNull();

    // 3B: pre-join tie yes on drop
    const projB = makeFact({ kind: "project", name: "Sloop Rig", validFrom: "2020", validTo: "2021", confirmed: true, docText: "Sloop Rig." });
    const keepB = makeFact({ kind: "skill", name: "Sail trim", confirmed: true, docText: "Sail trim." });
    const dropB = makeFact({ kind: "skill", name: "SailTrim", confirmed: true, docText: "SailTrim." });
    const docB = addDocument(home, { name: "trim-b.txt", text: "Used SailTrim on Sloop Rig." }, { now: T0 });
    suggest(
      home,
      { source: docB.link, change: { do: "tie", kind: "skill", name: "SailTrim", to: { kind: "project", name: "Sloop Rig" } }, passage: "Used SailTrim on Sloop Rig." },
      { now: T0 },
    );
    const sugTieDrop = read((db) => Number((db.prepare("SELECT MAX(id) AS id FROM suggestions").get() as { id: number }).id));
    accept(home, [sugTieDrop], { now: T0 });
    const jB = joinFacts(home, keepB.id, dropB.id, { now: new Date(T1) });

    expect(() => takeBack(home, sugTieDrop)).toThrow(DecisionError);
    // Undoing the join restores dropEdge, and then takeBack succeeds!
    undoJoin(home, jB.join, { now: new Date(T2) });
    takeBack(home, sugTieDrop);

    // 3C: pre-join fact yes that confirmed existing drop (undo.node !== null)
    const keepC = makeFact({ kind: "skill", name: "Pitch caulk", confirmed: true, docText: "Pitch caulk." });
    const dropC = makeFact({ kind: "skill", name: "PitchCaulk", confirmed: false, docText: "PitchCaulk draft." });
    const docC = addDocument(home, { name: "caulk-c.txt", text: "Confirmed PitchCaulk." }, { now: T0 });
    suggest(home, { source: docC.link, change: { do: "fact", kind: "skill", name: "PitchCaulk" }, passage: "Confirmed PitchCaulk." }, { now: T0 });
    const sugConfirmDrop = read((db) => Number((db.prepare("SELECT MAX(id) AS id FROM suggestions").get() as { id: number }).id));
    accept(home, [sugConfirmDrop], { now: T0 });
    const jC = joinFacts(home, keepC.id, dropC.id, { now: new Date(T1) });

    expect(() => takeBack(home, sugConfirmDrop)).toThrow(DecisionError);
    read((db) => {
      // dropC must remain withdrawn!
      expect(getCareerNode(dropC.id, { db })?.invalidatedAt).toBe(T1);
    });
    undoJoin(home, jC.join, { now: new Date(T2) });
    takeBack(home, sugConfirmDrop);

    // 3D: undoAuto on moved auto_accepts edge with made = 0 must keep line; corrupted ev_edge / auto_accepts must be caught by undoJoin
    const projD = makeFact({ kind: "project", name: "Kettle Wharf", validFrom: "2020", validTo: "2022", confirmed: true, docText: "Kettle Wharf." });
    const keepD = makeFact({ kind: "skill", name: "Iron rivets", confirmed: true, docText: "Iron rivets." });
    const dropD = makeFact({ kind: "skill", name: "IronRivets", confirmed: true, docText: "IronRivets." });
    const existingEdgeD = linkWithEvidence(projD.id, dropD.id, "uses_skill", dropD.docLink!, "Initial IronRivets on Kettle Wharf.", { confirmed: false });
    const docD1 = addDocument(home, { name: "rivets-1.txt", text: "Used IronRivets on Kettle Wharf." }, { now: T0 });
    const docD2 = addDocument(home, { name: "rivets-2.txt", text: "Applied IronRivets at Kettle Wharf." }, { now: T0 });
    suggest(home, { source: docD1.link, change: { do: "tie", kind: "skill", name: "IronRivets", to: { kind: "project", name: "Kettle Wharf" } }, passage: "Used IronRivets on Kettle Wharf." }, { now: T0 });
    suggest(home, { source: docD2.link, change: { do: "tie", kind: "skill", name: "IronRivets", to: { kind: "project", name: "Kettle Wharf" } }, passage: "Applied IronRivets at Kettle Wharf." }, { now: T0 });
    const passD = await runAuto(home, { open: true, now: T0 });
    expect(passD.taken).toBeGreaterThan(0);

    const autoRowBefore = read((db) =>
      db.prepare("SELECT id, made, added FROM auto_accepts WHERE target = ? AND state = 'active'").get(`edge:${existingEdgeD.edgeId}`) as
        | { id: number; made: number; added: string }
        | undefined,
    );
    expect(autoRowBefore).toBeDefined();
    expect(autoRowBefore!.made).toBe(0);

    const jD = joinFacts(home, keepD.id, dropD.id, { now: new Date(T1) });

    // undoAuto on that moved line MUST refuse/keep it rather than deleting evidence and marking state='undone'!
    const undoRes = await undoAuto(home, { line: autoRowBefore!.id }, { open: true, now: T2 });
    expect(undoRes.undone).toEqual([]);
    expect(undoRes.kept.length).toBe(1);
    read((db) => {
      const autoNow = db.prepare("SELECT state FROM auto_accepts WHERE id = ?").get(autoRowBefore!.id) as { state: string };
      expect(autoNow.state).toBe("active");
    });

    // If auto_accepts state or ev_edge is corrupted directly, undoJoin MUST detect and refuse!
    const movedAutoId = autoRowBefore!.id;
    write(home, (db) => {
      db.prepare("UPDATE auto_accepts SET state = 'undone' WHERE id = ?").run(movedAutoId);
    });
    expect(() => undoJoin(home, jD.join, { now: new Date(T2) })).toThrow(JoinError);
    // Restore auto_accepts state, then delete one moved ev_edge -> undoJoin must also detect missing ev_edge!
    const movedEvIds = JSON.parse(autoRowBefore!.added) as number[];
    write(home, (db) => {
      db.prepare("UPDATE auto_accepts SET state = 'active' WHERE id = ?").run(movedAutoId);
      db.prepare("DELETE FROM career_evidence WHERE id = ?").run(movedEvIds[0]!);
    });
    expect(() => undoJoin(home, jD.join, { now: new Date(T2) })).toThrow(JoinError);
  });

  it("High 4 (4A & 4B): auto-created employer edge keeps taken_in after joinFacts and stays held when its backing papers are held", async () => {
    const doc1 = addDocument(home, { name: "auto-emp-1.txt", text: "Worked as Crane Lead at Beacon Dock." }, { now: T0 });
    const doc2 = addDocument(home, { name: "auto-emp-2.txt", text: "Served as Crane Lead at Beacon Dock." }, { now: T0 });
    suggest(home, { source: doc1.link, change: { do: "fact", kind: "role", name: "Crane Lead", employer: "Beacon Dock" }, passage: "Worked as Crane Lead at Beacon Dock." }, { now: T0 });
    suggest(home, { source: doc2.link, change: { do: "fact", kind: "role", name: "Crane Lead", employer: "Beacon Dock" }, passage: "Served as Crane Lead at Beacon Dock." }, { now: T0 });
    const pass = await runAuto(home, { open: true, now: T0 });
    expect(pass.taken).toBeGreaterThan(0);

    const dropRole = read((db) => db.prepare("SELECT id FROM career_nodes WHERE kind = 'role' AND name = 'Crane Lead'").get() as { id: number });
    const empEdgeBefore = read((db) =>
      db.prepare("SELECT id, to_id FROM career_edges WHERE from_id = ? AND relation IN ('role_at', 'part_of') AND invalidated_at IS NULL").get(dropRole.id) as {
        id: number;
        to_id: number;
      },
    );
    expect(read((db) => statesFor(db)({ edgeId: empEdgeBefore.id }))).toEqual({ state: "taken_in", takenIn: true });

    // Employerless keep role
    const keepRole = makeFact({ kind: "role", name: "Gantry Lead", confirmed: true, docText: "Gantry Lead duties." });
    const { join } = joinFacts(home, keepRole.id, dropRole.id, { now: new Date(T1) });

    const movedEdge = read((db) =>
      db.prepare("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation IN ('role_at', 'part_of') AND invalidated_at IS NULL").get(keepRole.id, empEdgeBefore.to_id) as {
        id: number;
      },
    );
    // 4A: moved employer edge stays taken_in (NOT waits!)
    expect(read((db) => statesFor(db)({ edgeId: movedEdge.id }))).toEqual({ state: "taken_in", takenIn: true });

    // 4B: when both backing papers are held, evidence-less auto-created employer edge stays held (NOT waits!)
    holdPaper(home, doc1.id);
    holdPaper(home, doc2.id);
    read((db) => {
      const states = statesFor(db);
      expect(states({ edgeId: movedEdge.id })).toEqual({ state: "held", takenIn: false });
      expect(edgesShown(db, "owner", undefined, states)(movedEdge.id)).toBe(false);
    });

    // Release and undoJoin -> restored edge on dropRole is taken_in again!
    releasePaper(home, doc1.id);
    releasePaper(home, doc2.id);
    undoJoin(home, join, { now: new Date(T2) });
    expect(read((db) => statesFor(db)({ edgeId: empEdgeBefore.id }))).toEqual({ state: "taken_in", takenIn: true });
  });

  it("Medium 5: forgetJoins updates st on weakened edge_new and transfers toAt/toSt when first ev_edge on shared edge is forgotten", () => {
    // 5A: edge_new confirmed by docA (owner_confirmed=1) + docB (unconfirmed); forget docA weakens edge_new -> undoJoin still succeeds!
    const docA = addDocument(home, { name: "med5-a.txt", text: "Used ChainHoist on Dock 1." }, { now: T0 });
    const docB = addDocument(home, { name: "med5-b.txt", text: "ChainHoist serviced Dock 1." }, { now: T0 });
    const proj = makeFact({ kind: "project", name: "Dock 1", validFrom: "2020", validTo: "2021", confirmed: true, docText: "Dock 1." });
    const keep = makeFact({ kind: "skill", name: "Chain hoist", confirmed: true, docText: "Chain hoist." });
    const drop = makeFact({ kind: "skill", name: "ChainHoist", confirmed: true, docText: "ChainHoist." });

    write(home, (db) => {
      const at = { db, now: T0 };
      const edge = linkCareerNodes({ fromId: proj.id, toId: drop.id, relation: "uses_skill", confirmationState: "owner_confirmed" }, at);
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: docA.link, passage: "Used ChainHoist on Dock 1.", ownerConfirmed: true }, at);
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: docB.link, passage: "ChainHoist serviced Dock 1.", ownerConfirmed: false }, at);
    });

    const { join: jWeak } = joinFacts(home, keep.id, drop.id, { now: new Date(T1) });
    forget(home, docA.link, { now: T2 });
    // After forgetting docA, moved edge_new dropped from owner_confirmed -> proposed; undoJoin must still succeed!
    undoJoin(home, jWeak, { now: new Date(T3) });
    read((db) => {
      expect(getCareerNode(drop.id, { db })?.invalidatedAt).toBeNull();
    });

    // 5B: shared edge on keep receiving two ev_edge rows (ev1 from docC, ev2 from docD); forgetting docC must transfer toAt/toSt to ev2
    const docC = addDocument(home, { name: "med5-c.txt", text: "WinchGear pull 1." }, { now: T0 });
    const docD = addDocument(home, { name: "med5-d.txt", text: "WinchGear pull 2." }, { now: T0 });
    const proj2 = makeFact({ kind: "project", name: "Dock 2", validFrom: "2020", validTo: "2021", confirmed: true, docText: "Dock 2." });
    const keep2 = makeFact({ kind: "skill", name: "Winch gear", confirmed: true, docText: "Winch gear." });
    const drop2 = makeFact({ kind: "skill", name: "WinchGear", confirmed: true, docText: "WinchGear." });
    const keepEdge = linkWithEvidence(proj2.id, keep2.id, "uses_skill", keep2.docLink!, "Winch gear at Dock 2.", { confirmed: true });
    write(home, (db) => {
      const at = { db, now: T0 };
      const dropEdge = linkCareerNodes({ fromId: proj2.id, toId: drop2.id, relation: "uses_skill", confirmationState: "proposed" }, at);
      addCareerEvidence({ edgeId: dropEdge.id }, { sourceKind: "document", source: docC.link, passage: "WinchGear pull 1." }, at);
      addCareerEvidence({ edgeId: dropEdge.id }, { sourceKind: "document", source: docD.link, passage: "WinchGear pull 2." }, at);
    });

    const { join: jShared } = joinFacts(home, keep2.id, drop2.id, { now: new Date(T1) });
    forget(home, docC.link, { now: T2 });
    read((db) => {
      const row = db.prepare("SELECT moved FROM joins WHERE id = ?").get(jShared) as { moved: string };
      const entries = JSON.parse(row.moved) as Array<{ t: string; to?: number; toAt?: string; toSt?: number }>;
      const surviving = entries.filter((e) => e.t === "ev_edge" && e.to === keepEdge.edgeId);
      expect(surviving).toHaveLength(1);
      expect(surviving[0]!.toAt).toBe(T0);
      expect(surviving[0]!.toSt).toBe(2);
    });
    // And undoJoin still succeeds cleanly and restores ev2 back to drop2's edge!
    undoJoin(home, jShared, { now: new Date(T3) });
    read((db) => {
      expect(getCareerNode(drop2.id, { db })?.invalidatedAt).toBeNull();
    });
  });

  it("Medium 6: out-of-order undoJoin across two joins into same keep (A->C, B->C) with identical edge evidence refuses j1 until j2 is undone", () => {
    const sharedDoc = addDocument(home, { name: "shared-loom.txt", text: "Used LoomTool on Loom Z." }, { now: T0 });
    const loom = makeFact({ kind: "project", name: "Loom Z", validFrom: "2020", validTo: "2021", confirmed: true, docText: "Loom Z." });
    const a = makeFact({ kind: "skill", name: "LoomTool A", confirmed: true, docText: "LoomTool A." });
    const b = makeFact({ kind: "skill", name: "LoomTool B", confirmed: true, docText: "LoomTool B." });
    const c = makeFact({ kind: "skill", name: "Loom tool", confirmed: true, docText: "Loom tool." });

    linkWithEvidence(loom.id, a.id, "uses_skill", sharedDoc.link, "Used LoomTool on Loom Z.", { confirmed: false });
    linkWithEvidence(loom.id, b.id, "uses_skill", sharedDoc.link, "Used LoomTool on Loom Z.", { confirmed: false });

    const j1 = joinFacts(home, c.id, a.id, { now: new Date(T1) });
    const j2 = joinFacts(home, c.id, b.id, { now: new Date(T2) });

    // Undoing j1 out of order MUST refuse so c doesn't lose its live tie while b is still joined!
    expect(() => undoJoin(home, j1.join, { now: new Date(T3) })).toThrow(JoinError);

    // Undoing j2 then j1 succeeds and restores both!
    undoJoin(home, j2.join, { now: new Date(T3) });
    undoJoin(home, j1.join, { now: new Date("2026-07-01T14:00:00.000Z") });
    read((db) => {
      const aLive = db.prepare("SELECT 1 FROM career_edges WHERE from_id = ? AND to_id = ? AND invalidated_at IS NULL").get(loom.id, a.id);
      const bLive = db.prepare("SELECT 1 FROM career_edges WHERE from_id = ? AND to_id = ? AND invalidated_at IS NULL").get(loom.id, b.id);
      expect(aLive).toBeDefined();
      expect(bLive).toBeDefined();
    });
  });

  describe("rt-85: a tie both names have keeps the owner's yes, whichever of the two has it", () => {
    const edgeOf = (id: number) => read((db) => ({ ...(db.prepare("SELECT * FROM career_edges WHERE id = ?").get(id) as Record<string, unknown>) }));
    const stateOf = (id: number) => read((db) => statesFor(db)({ edgeId: id }).state);
    const evidenceOn = (id: number) => read((db) => (db.prepare("SELECT source FROM career_evidence WHERE target = ? ORDER BY id").all(`edge:${id}`) as Array<{ source: string }>).map((row) => row.source));
    /** Both names are tied to Dock 7. Only the second one's tie has the owner's yes, and it rests on its own paper. */
    function both(yes = true) {
      const dock = makeFact({ kind: "project", name: "Dock 7", validFrom: "2020", validTo: "2021", confirmed: true, docText: "Dock 7." });
      const keep = makeFact({ kind: "skill", name: "Chain hoist", confirmed: true, docText: "Chain hoist." });
      const drop = makeFact({ kind: "skill", name: "ChainHoist", confirmed: true, docText: "ChainHoist." });
      const paper = addDocument(home, { name: "dock-7.txt", text: "ChainHoist on Dock 7." }, { now: T0 });
      const kept = linkWithEvidence(dock.id, keep.id, "uses_skill", keep.docLink!, "Chain hoist on Dock 7.");
      const dropped = linkWithEvidence(dock.id, drop.id, "uses_skill", paper.link, "ChainHoist on Dock 7.", { confirmed: yes });
      return { dock, keep, drop, paper, kept: kept.edgeId, dropped: dropped.edgeId };
    }

    it("the kept tie gets the yes with what it rests on, and Undo gives back both row for row", () => {
      const { keep, drop, paper, kept, dropped } = both();
      expect([stateOf(kept), stateOf(dropped)]).toEqual(["waits", "yes"]);
      const before = dumpTables(undefined, ["joins"]);
      const { join } = joinFacts(home, keep.id, drop.id, { now: new Date(T1) });
      expect(stateOf(kept)).toBe("yes");
      expect(evidenceOn(kept)).toEqual([keep.docLink, paper.link, `sosia:edge/${dropped}`]);
      undoJoin(home, join, { now: new Date(T2) });
      expect(dumpTables(undefined, ["joins"])).toEqual(before);
    });

    it("gives no yes where neither has one, or where the owner said no to the kept tie", () => {
      const plain = both(false);
      joinFacts(home, plain.keep.id, plain.drop.id, { now: new Date(T1) });
      expect(stateOf(plain.kept)).toBe("waits");
    });

    it("a no of the owner's on the kept tie is not turned into a yes", () => {
      const { keep, drop, kept } = both();
      write(home, (db) => void db.prepare("DELETE FROM career_evidence WHERE target = ?").run(`edge:${kept}`));
      write(home, (db) => void addCareerEvidence({ edgeId: kept }, { sourceKind: "owner", source: "sosia:owner/1", passage: "Not there.", stance: "denies" }, { db, now: T0 }));
      const was = edgeOf(kept);
      expect(stateOf(kept)).toBe("denied");
      joinFacts(home, keep.id, drop.id, { now: new Date(T1) });
      expect(edgeOf(kept)).toEqual(was);
    });

    it("an employer tie that a pass made has the yes too", () => {
      const firm = makeFact({ kind: "employer", name: "Harrow & Finch", confirmed: true, docText: "Harrow & Finch." });
      const keep = makeFact({ kind: "role", name: "Night clerk", confirmed: false, docText: "Night clerk." });
      const drop = makeFact({ kind: "role", name: "Nightclerk", confirmed: true, docText: "Nightclerk." });
      const kept = linkWithEvidence(keep.id, firm.id, "role_at", keep.docLink!, "Night clerk at Harrow & Finch.");
      linkWithEvidence(drop.id, firm.id, "role_at", drop.docLink!, "Nightclerk at Harrow & Finch.", { confirmed: true });
      write(home, (db) =>
        db
          .prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at, state, accepted_by, undo) VALUES (?, '{}', 'x', 'auto-1', ?, 'yes', 'auto', ?)")
          .run(keep.docLink!, T0, JSON.stringify({ seq: 1, nodeId: keep.id, employerEdges: [{ id: kept.edgeId }] })),
      );
      expect(stateOf(kept.edgeId)).toBe("taken_in");
      const { join } = joinFacts(home, keep.id, drop.id, { now: new Date(T1) });
      expect(stateOf(kept.edgeId)).toBe("yes");
      undoJoin(home, join, { now: new Date(T2) });
      expect(stateOf(kept.edgeId)).toBe("taken_in");
    });

    it("the yes still waits for a later join to be undone first, and is given back in turn", () => {
      const { dock, keep, drop, kept } = both();
      const third = makeFact({ kind: "skill", name: "Hoisting chain", confirmed: true, docText: "Hoisting chain." });
      linkWithEvidence(dock.id, third.id, "uses_skill", third.docLink!, "Hoisting chain on Dock 7.", { confirmed: true });
      const before = dumpTables(undefined, ["joins"]);
      const one = joinFacts(home, keep.id, drop.id, { now: new Date(T1) });
      const two = joinFacts(home, keep.id, third.id, { now: new Date(T2) });
      expect(() => undoJoin(home, one.join, { now: new Date(T3) })).toThrow(/undo that join first/);
      expect(stateOf(kept)).toBe("yes");
      undoJoin(home, two.join, { now: new Date(T3) });
      undoJoin(home, one.join, { now: new Date(T3) });
      expect(dumpTables(undefined, ["joins"])).toEqual(before);
    });

    it("a yes that came with a later join blocks the undo of an earlier one with the true reason", () => {
      const { dock, keep, drop, kept } = both();
      const first = makeFact({ kind: "skill", name: "Hoisting chain", confirmed: true, docText: "Hoisting chain." });
      linkWithEvidence(dock.id, first.id, "uses_skill", first.docLink!, "Hoisting chain on Dock 7.");
      const before = dumpTables(undefined, ["joins"]);
      const one = joinFacts(home, keep.id, first.id, { now: new Date(T1) });
      const two = joinFacts(home, keep.id, drop.id, { now: new Date(T2) });
      expect(stateOf(kept)).toBe("yes");
      expect(() => undoJoin(home, one.join, { now: new Date(T3) })).toThrow(/undo that join first/);
      undoJoin(home, two.join, { now: new Date(T3) });
      undoJoin(home, one.join, { now: new Date(T3) });
      expect(dumpTables(undefined, ["joins"])).toEqual(before);
    });

    it("forgetting the paper the yes rested on takes the yes away with it, and Undo still works", () => {
      const { keep, drop, paper, kept, dropped } = both(false);
      // The yes was given to a suggestion of that paper alone.
      expect(suggest(home, { source: paper.link, change: { do: "tie", kind: "skill", name: "ChainHoist", to: { kind: "project", name: "Dock 7" } }, passage: "ChainHoist on Dock 7." }, { now: T0 })).toBe("added");
      accept(home, [read((db) => Number((db.prepare("SELECT MAX(id) AS id FROM suggestions").get() as { id: number }).id))], { now: T0 });
      expect(stateOf(dropped)).toBe("yes");
      const was = edgeOf(kept);
      const { join } = joinFacts(home, keep.id, drop.id, { now: new Date(T1) });
      forget(home, paper.link, { now: T2 });
      expect(stateOf(kept)).toBe("waits");
      expect(evidenceOn(kept)).toEqual([keep.docLink]);
      undoJoin(home, join, { now: new Date(T3) });
      expect(edgeOf(kept)).toEqual(was);
      expect(read((db) => db.prepare("SELECT 1 FROM career_edges WHERE id = ?").get(dropped))).toBeUndefined();
      expect(read((db) => getCareerNode(drop.id, { db })!.invalidatedAt)).toBeNull();
    });

    it("forgetting the kept tie's own paper leaves the yes, and Undo takes it back to the other name", () => {
      const { keep, drop, kept, dropped } = both();
      const own = addDocument(home, { name: "own-7.txt", text: "Hoist on Dock 7." }, { now: T0 });
      write(home, (db) => void addCareerEvidence({ edgeId: kept }, { sourceKind: "document", source: own.link, passage: "Hoist on Dock 7." }, { db, now: T0 }));
      const { join } = joinFacts(home, keep.id, drop.id, { now: new Date(T1) });
      forget(home, own.link, { now: T2 });
      expect(stateOf(kept)).toBe("yes");
      undoJoin(home, join, { now: new Date(T3) });
      expect([stateOf(kept), stateOf(dropped)]).toEqual(["waits", "yes"]);
    });

    it("a tie only a held paper gives comes with the other name's yes, without the held words", () => {
      const { keep, drop, kept, paper } = both();
      const secret = addDocument(home, { name: "secret-7.txt", text: "Chain hoist, quietly, on Dock 7." }, { now: T0 });
      write(home, (db) => void db.prepare("UPDATE career_evidence SET source = ?, passage = 'Chain hoist, quietly, on Dock 7.' WHERE target = ?").run(secret.link, `edge:${kept}`));
      holdPaper(home, secret.id);
      expect(read((db) => edgesShown(db, "owner")(kept))).toBe(false);
      const { join } = joinFacts(home, keep.id, drop.id, { now: new Date(T1) });
      expect(read((db) => edgesShown(db, "owner")(kept))).toBe(true);
      expect(read((db) => db.prepare("SELECT 1 FROM find_index WHERE text LIKE '%quietly%'").get())).toBeUndefined();
      expect(paper.link).toBeTruthy();
      undoJoin(home, join, { now: new Date(T2) });
      expect(read((db) => edgesShown(db, "owner")(kept))).toBe(false);
    });
  });

  it("Medium 7: existingWithdrawn check matches uses_skill/practiced_in pairs so denied ties are never revived", () => {
    const loomW = makeFact({ kind: "project", name: "Loom W", validFrom: "2020", validTo: "2021", confirmed: true, docText: "Loom W." });
    const keep = makeFact({ kind: "skill", name: "Shuttle craft", confirmed: true, docText: "Shuttle craft." });
    const drop = makeFact({ kind: "skill", name: "ShuttleCraft", confirmed: true, docText: "ShuttleCraft." });

    // Keep has withdrawn practiced_in (keep -> loomW)
    const deniedEdge = linkWithEvidence(keep.id, loomW.id, "practiced_in", keep.docLink!, "Shuttle craft practiced in Loom W.", { confirmed: false });
    sayNoToTie(home, deniedEdge.edgeId, { now: T0 });

    // Drop has live uses_skill (loomW -> drop)
    linkWithEvidence(loomW.id, drop.id, "uses_skill", drop.docLink!, "Loom W uses ShuttleCraft.", { confirmed: false });

    joinFacts(home, keep.id, drop.id, { now: new Date(T1) });

    read((db) => {
      const liveSkillEdge = db
        .prepare(
          `SELECT id FROM career_edges
           WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
             AND relation IN ('uses_skill', 'practiced_in')
             AND invalidated_at IS NULL`,
        )
        .get(keep.id, loomW.id, loomW.id, keep.id);
      expect(liveSkillEdge).toBeUndefined();
    });
  });

  it("Medium 8: undoJoin does not re-index set-aside edge evidence into find_index", () => {
    const proj = makeFact({ kind: "project", name: "Barge Yard", validFrom: "2020", validTo: "2021", confirmed: true, docText: "Barge Yard." });
    const keep = makeFact({ kind: "skill", name: "Oakum", confirmed: true, docText: "Oakum." });
    const drop = makeFact({ kind: "skill", name: "OakumFiber", confirmed: true, docText: "OakumFiber." });
    const asidePassage = "Unique aside passage qrt7712b on Barge Yard.";
    const { evId } = linkWithEvidence(proj.id, drop.id, "uses_skill", drop.docLink!, asidePassage, { confirmed: false });
    // Also add a standing evidence row so the edge itself stays live/shown
    write(home, (db) => {
      const edge = db.prepare("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ?").get(proj.id, drop.id) as { id: number };
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: proj.docLink!, passage: "Standing OakumFiber tie." }, { db, now: T0 });
      db.prepare("INSERT INTO evidence_set_aside (evidence_id, suggestion_id, at) VALUES (?, 1, ?)").run(evId, T0);
      db.prepare("DELETE FROM find_index WHERE link = ?").run(`sosia:evidence/${evId}`);
    });

    const beforeIndexed = read((db) => Boolean(db.prepare("SELECT 1 FROM find_index WHERE link = ?").get(`sosia:evidence/${evId}`)));
    expect(beforeIndexed).toBe(false);

    const { join } = joinFacts(home, keep.id, drop.id, { now: new Date(T1) });
    undoJoin(home, join, { now: new Date(T2) });

    const afterIndexed = read((db) => Boolean(db.prepare("SELECT 1 FROM find_index WHERE link = ?").get(`sosia:evidence/${evId}`)));
    expect(afterIndexed).toBe(false);
  });

  it("Low 2: prove(dropName) resolves joinedInto to keep (respecting private drop in proveFor), and waitingTiedNodeIds follows joinedInto", () => {
    const keep = makeFact({ kind: "skill", name: "Press tools", confirmed: true, docText: "Press tools manual." });
    const drop = makeFact({ kind: "skill", name: "PressTools", confirmed: true, docText: "PressTools logbook." });
    joinFacts(home, keep.id, drop.id, { now: new Date(T1) });

    // prove("PressTools") follows joinedInto to Press tools -> proven, NOT withdrawn!
    read((db) => {
      const proved = prove(db, "PressTools");
      expect(proved.answer).toBe("proven");
      expect("link" in proved && proved.link).toBe(`sosia:fact/${keep.id}`);
      expect("joinedFrom" in proved && proved.joinedFrom).toBe(`sosia:fact/${drop.id}`);
    });

    // If drop was marked private in choices.db, askForOthers({ tool: "prove", skill: "PressTools" }) returns unknown without leaking keep!
    const choices = openChoices(home);
    try {
      read((db) => {
        chooseSeen(db, choices, `sosia:fact/${drop.id}`, "private");
      });
      const ans = read((db) => askForOthers(db, choices, { tool: "prove", skill: "PressTools" }));
      expect(ans.answer).toMatchObject({ skill: "PressTools", answer: "unknown" });
      expect(ans.passages).toEqual([]);
    } finally {
      choices.close();
    }

    // waitingTiedNodeIds: a waiting tie naming PressTools resolves through joinedInto to Press tools (keep)
    const proj = makeFact({ kind: "project", name: "Timber Slip", validFrom: "2020", validTo: "2021", confirmed: true, docText: "Timber Slip." });
    const tieDoc = addDocument(home, { name: "waiting-tie.txt", text: "Used PressTools on Timber Slip." }, { now: T2 });
    suggest(
      home,
      {
        source: tieDoc.link,
        change: { do: "tie", kind: "skill", name: "PressTools", to: { kind: "project", name: "Timber Slip" } },
        passage: "Used PressTools on Timber Slip.",
      },
      { now: T2 },
    );
    read((db) => {
      const t = trays(db);
      // Because PressTools joined into Press tools, the waiting tie to Timber Slip resolves to Press tools
      // so Press tools is NOT treated as untied (it leaves `untied` and stays accounted for in `undated`).
      expect(t.untied.some((r) => r.link === `sosia:fact/${keep.id}`)).toBe(false);
      expect(t.undated.some((r) => r.link === `sosia:fact/${keep.id}`)).toBe(true);
      const acc = accountedPieces(db);
      expect(acc.missing).toEqual([]);
      expect(acc.doubleCounted).toEqual([]);
    });
  });

  it("Delta 1: joining two employers moves unique role_at and part_of edges onto keep and restores cleanly on undo", () => {
    const empKeep = makeFact({ kind: "employer", name: "North Harbor Works", confirmed: true, docText: "North Harbor Works." });
    const empDrop = makeFact({ kind: "employer", name: "N. Harbor Works Ltd", confirmed: true, docText: "N. Harbor Works Ltd." });
    const empThird = makeFact({ kind: "employer", name: "South Quay Co", confirmed: true, docText: "South Quay Co." });

    const captain = makeFact({ kind: "role", name: "Captain", validFrom: "2020", validTo: "2022", confirmed: true, docText: "Captain role." });
    const harborProj = makeFact({ kind: "project", name: "Project Harbor", validFrom: "2021", validTo: "2022", confirmed: true, docText: "Project Harbor." });
    const bosun = makeFact({ kind: "role", name: "Bosun", validFrom: "2019", validTo: "2020", confirmed: true, docText: "Bosun role." });
    const mate = makeFact({ kind: "role", name: "Mate", validFrom: "2022", validTo: "2023", confirmed: true, docText: "Mate role." });

    const captainDropEdge = linkWithEvidence(captain.id, empDrop.id, "role_at", captain.docLink!, "Captain at N. Harbor Works Ltd.", { confirmed: true });
    const harborDropEdge = linkWithEvidence(harborProj.id, empDrop.id, "part_of", harborProj.docLink!, "Project Harbor part of N. Harbor Works Ltd.", { confirmed: true });
    const bosunThirdEdge = linkWithEvidence(bosun.id, empThird.id, "role_at", bosun.docLink!, "Bosun at South Quay Co.", { confirmed: true });
    const bosunDropEdge = linkWithEvidence(bosun.id, empDrop.id, "role_at", empDrop.docLink!, "Bosun also listed at N. Harbor Works Ltd.", { confirmed: false });
    const mateKeepEdge = linkWithEvidence(mate.id, empKeep.id, "role_at", empKeep.docLink!, "Mate at North Harbor Works.", { confirmed: true });
    const mateDropEdge = linkWithEvidence(mate.id, empDrop.id, "role_at", empDrop.docLink!, "Mate at N. Harbor Works Ltd.", { confirmed: false });

    const { join } = joinFacts(home, empKeep.id, empDrop.id, { now: new Date(T1) });

    read((db) => {
      // Unique role_at and part_of edges moved cleanly onto empKeep as live edges
      const capOnKeep = db
        .prepare("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'role_at' AND invalidated_at IS NULL")
        .get(captain.id, empKeep.id) as { id: number } | undefined;
      expect(capOnKeep).toBeDefined();
      const capEvs = db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`edge:${capOnKeep!.id}`) as Array<{ id: number }>;
      expect(capEvs.some((r) => Number(r.id) === captainDropEdge.evId)).toBe(true);

      const projOnKeep = db
        .prepare("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'part_of' AND invalidated_at IS NULL")
        .get(harborProj.id, empKeep.id) as { id: number } | undefined;
      expect(projOnKeep).toBeDefined();
      const projEvs = db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`edge:${projOnKeep!.id}`) as Array<{ id: number }>;
      expect(projEvs.some((r) => Number(r.id) === harborDropEdge.evId)).toBe(true);

      // Bosun already had a live employer edge to empThird, so must NOT gain a second live employer edge to empKeep
      const bosunLive = db
        .prepare("SELECT id, to_id FROM career_edges WHERE from_id = ? AND relation IN ('role_at', 'part_of') AND invalidated_at IS NULL")
        .all(bosun.id) as Array<{ id: number; to_id: number }>;
      expect(bosunLive.map((r) => Number(r.to_id))).toEqual([empThird.id]);
      expect(Number(bosunLive[0]!.id)).toBe(bosunThirdEdge.edgeId);

      // Mate already had a live employer edge to empKeep, so drop's evidence merged into it
      const mateLive = db
        .prepare("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'role_at' AND invalidated_at IS NULL")
        .all(mate.id, empKeep.id) as Array<{ id: number }>;
      expect(mateLive.map((r) => Number(r.id))).toEqual([mateKeepEdge.edgeId]);
      const mateEvs = db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`edge:${mateKeepEdge.edgeId}`) as Array<{ id: number }>;
      expect(mateEvs.some((r) => Number(r.id) === mateDropEdge.evId)).toBe(true);
    });

    // undoJoin restores all original edges on empDrop and removes created edges on empKeep
    undoJoin(home, join, { now: new Date(T2) });
    read((db) => {
      expect(db.prepare("SELECT invalidated_at FROM career_edges WHERE id = ?").get(captainDropEdge.edgeId)).toEqual({ invalidated_at: null });
      expect(db.prepare("SELECT invalidated_at FROM career_edges WHERE id = ?").get(harborDropEdge.edgeId)).toEqual({ invalidated_at: null });
      expect(db.prepare("SELECT invalidated_at FROM career_edges WHERE id = ?").get(bosunDropEdge.edgeId)).toEqual({ invalidated_at: null });
      expect(db.prepare("SELECT invalidated_at FROM career_edges WHERE id = ?").get(mateDropEdge.edgeId)).toEqual({ invalidated_at: null });
      expect(db.prepare("SELECT 1 FROM career_edges WHERE from_id = ? AND to_id = ?").get(captain.id, empKeep.id)).toBeUndefined();
      expect(db.prepare("SELECT 1 FROM career_edges WHERE from_id = ? AND to_id = ?").get(harborProj.id, empKeep.id)).toBeUndefined();
    });
  });

  it("Delta 2: chained joins A -> B -> C enforce intermediate node visibility/side in openFor, proveFor, skillsFor, and forModel", () => {
    const choices = openChoices(home);
    try {
      const workSide = addSide(choices, { name: "Work", tone: "plain" });
      const hobbySide = addSide(choices, { name: "Hobby", tone: "plain" });

      // 2.1: A (public) -> B (private) -> C (public): openFor(A) returns 0 passages
      const pA = makeFact({ kind: "project", name: "Drydock Alpha", confirmed: true, docText: "Drydock Alpha." });
      const pB = makeFact({ kind: "project", name: "Drydock Beta", confirmed: true, docText: "Drydock Beta." });
      const pC = makeFact({ kind: "project", name: "Drydock Gamma", confirmed: true, docText: "Drydock Gamma." });
      read((db) => {
        chooseSeen(db, choices, `sosia:fact/${pA.id}`, "public");
        chooseSeen(db, choices, `sosia:fact/${pB.id}`, "private");
        chooseSeen(db, choices, `sosia:fact/${pC.id}`, "public");
      });
      joinFacts(home, pB.id, pA.id, { now: new Date(T1) });
      joinFacts(home, pC.id, pB.id, { now: new Date(T2) });
      const ans1 = read((db) => askForOthers(db, choices, { tool: "open", link: `sosia:fact/${pA.id}` }));
      expect(ans1).toEqual({ passages: [], described: [] });

      // 2.2: A (Work, public) -> B (Hobby, described) -> C (Work, public)
      const qA = makeFact({ kind: "project", name: "Beacon A", confirmed: true, docText: "Beacon A." });
      const qB = makeFact({ kind: "project", name: "Beacon B", confirmed: true, docText: "Beacon B." });
      const qC = makeFact({ kind: "project", name: "Beacon C", confirmed: true, docText: "Beacon C." });
      read((db) => {
        chooseSeen(db, choices, `sosia:fact/${qA.id}`, "public");
        chooseSeen(db, choices, `sosia:fact/${qB.id}`, "described");
        chooseSeen(db, choices, `sosia:fact/${qC.id}`, "public");
        chooseSide(db, choices, `sosia:fact/${qA.id}`, workSide.id);
        chooseSide(db, choices, `sosia:fact/${qB.id}`, hobbySide.id);
        chooseSide(db, choices, `sosia:fact/${qC.id}`, workSide.id);
        chooseSide(db, choices, `sosia:evidence/${qC.evId!}`, workSide.id);
      });
      joinFacts(home, qB.id, qA.id, { now: new Date(T1) });
      joinFacts(home, qC.id, qB.id, { now: new Date(T2) });

      const ans2Default = read((db) => askForOthers(db, choices, { tool: "open", link: `sosia:fact/${qA.id}` }));
      expect(ans2Default.passages).toHaveLength(0);
      expect(ans2Default.described).toHaveLength(1);

      const ans2Work = read((db) =>
        askForOthers(db, choices, { tool: "open", link: `sosia:fact/${qA.id}` }, sideLimit(db, choices, workSide.id)),
      );
      expect(ans2Work).toEqual({ passages: [], described: [] });

      // 2.3: sA ("PressTools", default/described) -> sB ("PressTooling", private) -> sC ("Press tools", default/described)
      const sA = makeFact({ kind: "skill", name: "PressTools", confirmed: true, docText: "PressTools note." });
      const sB = makeFact({ kind: "skill", name: "PressTooling", confirmed: true, docText: "PressTooling note." });
      const sC = makeFact({ kind: "skill", name: "Press tools", confirmed: true, docText: "Press tools note." });
      read((db) => {
        chooseSeen(db, choices, `sosia:fact/${sB.id}`, "private");
      });
      const neighbours = openNeighbours(home);
      const { neighbour } = addNeighbour(neighbours, { name: "Dock neighbour", reads: ["skills"] });
      neighbours.close();
      const snap0 = skillsFor(home, neighbour, {});
      expect("mark" in snap0).toBe(true);
      const snapMark = (snap0 as { mark: string }).mark;
      joinFacts(home, sB.id, sA.id, { now: new Date(T1) });
      joinFacts(home, sC.id, sB.id, { now: new Date(T2) });

      const ans3 = read((db) => askForOthers(db, choices, { tool: "prove", skill: "PressTools" }));
      expect(ans3.answer).toMatchObject({ skill: "PressTools", answer: "unknown" });
      expect(ans3.passages).toEqual([]);
      expect(ans3.described).toEqual([]);

      // skillsFor delta also must not leak joinedInto through private intermediate sB
      const delta = skillsFor(home, neighbour, { since: snapMark });
      const sADelta = (delta as { skills: Array<{ link: string; state: string; joinedInto?: string }> }).skills.find(
        (s) => s.link === `sosia:fact/${sA.id}`,
      );
      expect(sADelta).toEqual({ link: `sosia:fact/${sA.id}`, state: "withdrawn" });

      // 2.4: forModel open & prove on single-hop B (Hobby) -> C (Work) and chained A (Work) -> B (Hobby) -> C (Work)
      setSourceSide(choices, "document", workSide.id);
      const singleB = makeFact({ kind: "project", name: "Kiln Shed", confirmed: true, docText: "Kiln Shed." });
      const singleC = makeFact({ kind: "project", name: "Shop Kiln", confirmed: true, docText: "Shop Kiln." });
      read((db) => {
        chooseSide(db, choices, `sosia:fact/${singleB.id}`, hobbySide.id);
        chooseSide(db, choices, `sosia:fact/${singleC.id}`, workSide.id);
        chooseSide(db, choices, `sosia:evidence/${singleC.evId!}`, workSide.id);
      });
      joinFacts(home, singleC.id, singleB.id, { now: new Date(T1) });

      read((db) => {
        const workLim = sideLimit(db, choices, workSide.id);
        // Single-hop open: B (Hobby) -> C (Work)
        const singleOpen = forModel({ tool: "open", result: open(db, `sosia:fact/${singleB.id}`) }, workLim);
        expect(singleOpen.passages).toEqual([]);
        expect(singleOpen.left?.elsewhere).toBeGreaterThanOrEqual(1);

        // Chained open: qA (Work) -> qB (Hobby) -> qC (Work)
        const chainOpen = forModel({ tool: "open", result: open(db, `sosia:fact/${qA.id}`) }, workLim);
        expect(chainOpen.passages).toEqual([]);
        expect(chainOpen.left?.elsewhere).toBeGreaterThanOrEqual(1);

        // Single-hop prove: sB (elsewhere) -> sC (here)
        const singleProveElsewhere: SideOf = (link) => (link === `sosia:fact/${sB.id}` ? "elsewhere" : "here");
        const sp = forModel({ tool: "prove", result: prove(db, "PressTooling"), requestedSkill: "PressTooling" }, singleProveElsewhere);
        expect(sp.passages).toEqual([]);
        expect(sp.answer).toBeUndefined();
        expect(sp.left).toEqual({ elsewhere: 1, waiting: 0 });

        // Chained prove: sA (here) -> sB (elsewhere) -> sC (here)
        const cp = forModel({ tool: "prove", result: prove(db, "PressTools"), requestedSkill: "PressTools" }, singleProveElsewhere);
        expect(cp.passages).toEqual([]);
        expect(cp.answer).toBeUndefined();
        expect(cp.left).toEqual({ elsewhere: 1, waiting: 0 });

        // Single-hop & chained prove when intermediate/source is hidden: returns unknown, zero count
        const hiddenMid: SideOf = (link) => (link === `sosia:fact/${sB.id}` ? "hidden" : "here");
        const spHidden = forModel({ tool: "prove", result: prove(db, "PressTooling"), requestedSkill: "PressTooling" }, hiddenMid);
        expect(spHidden.answer).toEqual({ skill: "PressTooling", answer: "unknown", say: NOT_ON_FILE });
        expect(spHidden.passages).toEqual([]);
        expect(spHidden.left).toEqual({ elsewhere: 0, waiting: 0 });

        const cpHidden = forModel({ tool: "prove", result: prove(db, "PressTools"), requestedSkill: "PressTools" }, hiddenMid);
        expect(cpHidden.answer).toEqual({ skill: "PressTools", answer: "unknown", say: NOT_ON_FILE });
        expect(cpHidden.passages).toEqual([]);
        expect(cpHidden.left).toEqual({ elsewhere: 0, waiting: 0 });
      });
    } finally {
      choices.close();
    }
  });

  it("Delta 3: forgetJoins keeps surviving edge_new (stripping dead from and updating st) so out-of-order guard and undoJoin clean up edge 3", () => {
    const docA = addDocument(home, { name: "delta3-a.txt", text: "Used LatheA on Hull 4." }, { now: T0 });
    const docB = addDocument(home, { name: "delta3-b.txt", text: "Used LatheB on Hull 4." }, { now: T0 });
    const hull = makeFact({ kind: "project", name: "Hull 4", validFrom: "2020", validTo: "2022", confirmed: true, docText: "Hull 4." });
    const a = makeFact({ kind: "skill", name: "LatheA", confirmed: true, docText: "LatheA." });
    const b = makeFact({ kind: "skill", name: "LatheB", confirmed: true, docText: "LatheB." });
    const c = makeFact({ kind: "skill", name: "Lathe work", confirmed: true, docText: "Lathe work." });

    let eAId = 0;
    let eBId = 0;
    write(home, (db) => {
      const at = { db, now: T0 };
      const eA = linkCareerNodes({ fromId: hull.id, toId: a.id, relation: "uses_skill", confirmationState: "owner_confirmed" }, at);
      eAId = eA.id;
      addCareerEvidence({ edgeId: eA.id }, { sourceKind: "document", source: docA.link, passage: "Used LatheA on Hull 4.", ownerConfirmed: true }, at);
      const eB = linkCareerNodes({ fromId: hull.id, toId: b.id, relation: "uses_skill", confirmationState: "proposed" }, at);
      eBId = eB.id;
      addCareerEvidence({ edgeId: eB.id }, { sourceKind: "document", source: docB.link, passage: "Used LatheB on Hull 4.", ownerConfirmed: false }, at);
    });

    // j1 creates edge 3 (hull -> c) from eA; j2 merges evB into edge 3
    const j1 = joinFacts(home, c.id, a.id, { now: new Date(T1) });
    const edge3Id = read((db) =>
      Number((db.prepare("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND invalidated_at IS NULL").get(hull.id, c.id) as { id: number }).id),
    );
    const j2 = joinFacts(home, c.id, b.id, { now: new Date(T2) });

    // Forgetting docA deletes eA while edge 3 survives (backed by evB, weakened to proposed)
    forget(home, docA.link, { now: T3 });

    read((db) => {
      expect(db.prepare("SELECT 1 FROM career_edges WHERE id = ?").get(eAId)).toBeUndefined();
      expect(db.prepare("SELECT confirmation_state FROM career_edges WHERE id = ?").get(edge3Id)).toEqual({ confirmation_state: "proposed" });
      const j1Moved = JSON.parse((db.prepare("SELECT moved FROM joins WHERE id = ?").get(j1.join) as { moved: string }).moved) as Array<Record<string, unknown>>;
      const edgeNew = j1Moved.find((e) => e.t === "edge_new" && e.id === edge3Id);
      expect(edgeNew).toBeDefined();
      expect(edgeNew!.from).toBeUndefined();
      expect(edgeNew!.st).toBe(1);
    });

    // Out-of-order guard: undoJoin(j1) MUST still refuse while j2 is active!
    expect(() => undoJoin(home, j1.join, { now: new Date("2026-07-01T14:00:00.000Z") })).toThrow(JoinError);

    // Undoing j2 then j1 succeeds cleanly and deletes edge 3 (zero orphaned live edges on c)!
    undoJoin(home, j2.join, { now: new Date("2026-07-01T14:00:00.000Z") });
    undoJoin(home, j1.join, { now: new Date("2026-07-01T15:00:00.000Z") });

    read((db) => {
      expect(db.prepare("SELECT 1 FROM career_edges WHERE id = ?").get(edge3Id)).toBeUndefined();
      expect(db.prepare("SELECT id FROM career_edges WHERE (from_id = ? OR to_id = ?) AND invalidated_at IS NULL").all(c.id, c.id)).toEqual([]);
      expect(db.prepare("SELECT invalidated_at FROM career_edges WHERE id = ?").get(eBId)).toEqual({ invalidated_at: null });
    });
  });
});
