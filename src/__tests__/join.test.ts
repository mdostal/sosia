// Joining two names that are one, in the record (story rt-84, PANT-4880).
// Every person, firm, product and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeBackup, restoreBackup } from "../backup.ts";
import { answerQuestion, takeBackAnswer } from "../card-questions.ts";
import { careerCards } from "../career-cards.ts";
import { makeDemo } from "../demo.ts";
import { forget } from "../forget.ts";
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
import { addNeighbour, openNeighbours } from "../neighbours.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import {
  accept,
  addDocument,
  MirrorError,
  noteProgram,
  sayNoToFact,
  sayNoToTie,
  suggest,
  write,
} from "../record.ts";
import { skillsFor } from "../skills.ts";
import { statesFor } from "../state.ts";
import { factIdentities, factMatches } from "../suggestion-identity.ts";
import { refusalIndex, refusedAcross } from "../suggestion-refusals.ts";
import { open } from "../twin.ts";
import { accountedPieces } from "../untied.ts";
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
    expect(pick2013.choice).toBe(`node:${drop.id}`);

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
});
