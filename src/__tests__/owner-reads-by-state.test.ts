// The owner's reads × every edge state (rt-52, PANT-4844).
// All people, companies, projects, skills and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { connections } from "../connections.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { holdEvidence, indexEvidence } from "../held.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { listFacts } from "../owner.ts";
import { addDocument, addTranscript, holdRecording, noteProgram, releaseRecording, suggest, write } from "../record.ts";
import { nextTalk, waitingGroups } from "../review.ts";
import { stateOf, type PieceState } from "../state.ts";
import { TieSchema } from "../ties.ts";

const NOW = "2026-07-01T10:00:00.000Z";
const AT = { now: NOW };
const OWNER = "Marlo Quill";
const STATES: readonly PieceState[] = ["yes", "gigradar", "taken_in", "waits", "denied", "held"];

let root: string;
let home: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-rt52-"));
  home = path.join(root, "twin");
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function read<T>(work: (db: DatabaseSync) => T, dir = home): T {
  const db = openTwin(dir);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function logAutoAccept(db: DatabaseSync, target: string, state = "active"): void {
  const need = db
    .prepare("SELECT name, type FROM pragma_table_info('auto_passes') WHERE \"notnull\" = 1 AND dflt_value IS NULL")
    .all() as Array<{ name: string; type: string }>;
  const passId = db
    .prepare(`INSERT INTO auto_passes (${need.map((r) => r.name).join(", ")}) VALUES (${need.map(() => "?").join(", ")})`)
    .run(...need.map((r) => (r.type === "INTEGER" ? 0 : r.name === "level" ? "careful" : NOW))).lastInsertRowid;
  db.prepare("INSERT INTO auto_accepts (pass_id, line_kind, target, sources_count, accepted_at, state) VALUES (?, 'tie', ?, 1, ?, ?)").run(
    passId,
    target,
    NOW,
    state,
  );
}

interface StateFixture {
  skillId: number;
  untiedSkillId: number;
  projectId: number;
  roleId: number;
  employerId: number;
  domainId: number;
  projectSkillEdgeId: number;
  practicedEdgeId: number;
  roleEmployerEdgeId: number;
  transferEdgeId: number;
  recordingId: number | null;
}

/**
 * One made-up twin with the same ties placed in `state`:
 * - Ticket desk (project, 2011 to 2012) --uses_skill--> Ledgerline (skill)
 * - Ledgerline (skill) --practiced_in--> Ticket desk (project, 2011 to 2012) [optional via `relation`]
 * - Dock Clerk (role) --role_at--> Gullwing Ferries (employer)
 * - Ledgerline (skill) --transfers_to--> Port Logistics (domain)
 * - Rope splicing (skill, 2018 to 2020, no ties) as a control
 */
function buildTwin(
  state: PieceState,
  opts: { withPassAgreement?: boolean; skillRelation?: "uses_skill" | "practiced_in"; priorProject?: boolean } = {},
): StateFixture {
  const dbInit = createTwin(twinDbPath(home), "own");
  try {
    setMeta(dbInit, "owner_names", JSON.stringify([OWNER]));
  } finally {
    dbInit.close();
  }

  let recordingId: number | null = null;
  let source = "ferry-notes.txt";
  if (state === "held") {
    const added = addTranscript(home, { name: "Harbour check.txt", text: `${OWNER}: Built Ticket desk with Ledgerline at Gullwing Ferries.`, date: "2026-02-04" }, AT) as { id: number };
    recordingId = added.id;
    source = `sosia:recording/${recordingId}#turn=0`;
  }

  const fixture = write(home, (db) => {
    const on = { db, now: NOW };
    const yes = { confirmationState: "owner_confirmed" as const };

    const employer = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", ...yes }, on);
    const role = upsertCareerNode({ kind: "role", name: "Dock Clerk", validFrom: "2011-01", validTo: "2012-12", ...yes }, on);
    const project = upsertCareerNode({ kind: "project", name: "Ticket desk", validFrom: "2011-01", validTo: "2012-12", ...yes }, on);
    const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", fluencyTier: "working", ...yes }, on);
    const domain = upsertCareerNode({ kind: "domain", name: "Port Logistics", ...yes }, on);
    const untied = upsertCareerNode({ kind: "skill", name: "Rope splicing", fluencyTier: "proficient", validFrom: "2018-01", validTo: "2020-12", ...yes }, on);
    addCareerEvidence({ nodeId: untied.id }, { sourceKind: "owner", source: "owner:1", passage: "Spliced lines from 2018 to 2020." }, on);

    if (opts.priorProject) {
      const later = upsertCareerNode({ kind: "project", name: "Berth roster", validFrom: "2015-01", validTo: "2016-12", ...yes }, on);
      linkCareerNodes({ fromId: later.id, toId: skill.id, relation: "uses_skill", ...yes }, on);
    }

    const confirmed = state === "yes";
    const rel = opts.skillRelation ?? "uses_skill";
    const projectSkillEdge =
      rel === "uses_skill"
        ? linkCareerNodes({ fromId: project.id, toId: skill.id, relation: "uses_skill", ...(confirmed ? yes : {}) }, on)
        : linkCareerNodes({ fromId: skill.id, toId: project.id, relation: "practiced_in", ...(confirmed ? yes : {}) }, on);
    const roleEmployerEdge = linkCareerNodes({ fromId: role.id, toId: employer.id, relation: "role_at", ...(confirmed ? yes : {}) }, on);
    const transferEdge = linkCareerNodes(
      { fromId: skill.id, toId: domain.id, relation: "transfers_to", rationale: "Both track harbour manifests", ...(confirmed ? yes : {}) },
      on,
    );

    const stance = state === "denied" ? ("denies" as const) : null;
    for (const [edgeId, passage] of [
      [projectSkillEdge.id, "Used Ledgerline on Ticket desk (2011 to 2012)."],
      [roleEmployerEdge.id, "Dock Clerk at Gullwing Ferries."],
      [transferEdge.id, "Ledgerline carries over to Port Logistics."],
    ] as const) {
      addCareerEvidence({ edgeId }, { sourceKind: "document", source, passage, stance }, on);
      if (state === "gigradar" || state === "held" || state === "denied") noteProgram(db, `sosia:edge/${edgeId}`, "gigradar");
      if (state === "taken_in" || (state === "gigradar" && opts.withPassAgreement)) logAutoAccept(db, `edge:${edgeId}`);
    }

    holdEvidence(db);
    indexEvidence(db);
    return {
      skillId: skill.id,
      untiedSkillId: untied.id,
      projectId: project.id,
      roleId: role.id,
      employerId: employer.id,
      domainId: domain.id,
      projectSkillEdgeId: projectSkillEdge.id,
      practicedEdgeId: projectSkillEdge.id,
      roleEmployerEdgeId: roleEmployerEdge.id,
      transferEdgeId: transferEdge.id,
      recordingId,
    };
  });

  if (state === "held" && recordingId !== null) holdRecording(home, recordingId);
  return fixture;
}

describe("owner reads × six edge states (rt-52)", () => {
  describe.each(STATES)("state: %s", (state) => {
    it("counts skill years from a dated project only for yes or gigradar, without changing untied skills or row order", () => {
      const fixture = buildTwin(state);
      read((db) => {
        expect(stateOf(db, { edgeId: fixture.projectSkillEdgeId }).state).toBe(state);
        const page = listFacts(db, { limit: 50 });
        const ledgerline = page.items.find((f) => f.name === "Ledgerline")!;
        const rope = page.items.find((f) => f.name === "Rope splicing")!;

        if (state === "yes" || state === "gigradar") {
          expect(ledgerline.years).toBe(1);
          expect(ledgerline.practiceWords).toBe("Dates on what was done.");
        } else {
          expect(ledgerline.years).toBeNull();
          expect(ledgerline.practiceWords).toBeNull();
        }

        // Control skill without ties is untouched
        expect(rope).toMatchObject({ years: 2, level: "advanced", proof: 2 });
        expect(page.items.map((f) => f.name)).toEqual([
          "Gullwing Ferries",
          "Dock Clerk",
          "Ticket desk",
          "Ledgerline",
          "Port Logistics",
          "Rope splicing",
        ]);
      });
    });

    it("applies the same years rule to practiced_in edges to a dated project", () => {
      const fixture = buildTwin(state, { skillRelation: "practiced_in" });
      read((db) => {
        expect(stateOf(db, { edgeId: fixture.practicedEdgeId }).state).toBe(state);
        const ledgerline = listFacts(db, { text: "Ledgerline" }).items[0]!;
        if (state === "yes" || state === "gigradar") expect(ledgerline.years).toBe(1);
        else expect(ledgerline.years).toBeNull();
      });
    });

    it("lists employers beside employerStates in listFacts, omitting held and denied", () => {
      const fixture = buildTwin(state);
      read((db) => {
        expect(stateOf(db, { edgeId: fixture.roleEmployerEdgeId }).state).toBe(state);
        const role = listFacts(db, { kind: "role" }).items.find((f) => f.name === "Dock Clerk")!;
        const skill = listFacts(db, { kind: "skill" }).items.find((f) => f.name === "Ledgerline")!;
        expect(skill.employers).toEqual([]);
        expect(skill.employerStates).toEqual([]);
        if (state === "held" || state === "denied") {
          expect(role.employers).toEqual([]);
          expect(role.employerStates).toEqual([]);
        } else {
          expect(role.employers).toEqual(["Gullwing Ferries"]);
          expect(role.employerStates).toEqual([state]);
        }
      });
    });

    it("includes map edge reasons with state only when edgeShown(owner) allows them", () => {
      const fixture = buildTwin(state);
      read((db) => {
        expect(stateOf(db, { edgeId: fixture.transferEdgeId }).state).toBe(state);
        const pairs = connections(db);
        const projectPair = pairs.find((p) => [p.a.name, p.b.name].sort().join() === "Ledgerline,Ticket desk");
        const transferPair = pairs.find((p) => [p.a.name, p.b.name].sort().join() === "Ledgerline,Port Logistics");

        if (state === "held" || state === "denied") {
          expect(projectPair?.reasons.filter((r) => r.why === "edge") ?? []).toEqual([]);
          expect(transferPair?.reasons.filter((r) => r.why === "edge") ?? []).toEqual([]);
        } else {
          const projectEdgeReason = projectPair?.reasons.find((r) => r.why === "edge");
          const transferEdgeReason = transferPair?.reasons.find((r) => r.why === "edge");
          expect(projectEdgeReason).toMatchObject({
            why: "edge",
            relation: "uses_skill",
            state,
            confirmation: state === "yes" ? "owner_confirmed" : "inferred",
          });
          expect(transferEdgeReason).toMatchObject({
            why: "edge",
            relation: "transfers_to",
            rationale: "Both track harbour manifests",
            state,
            confirmation: state === "yes" ? "owner_confirmed" : "inferred",
          });
        }
      });
    });
  });

  it("keeps Ledgerline's prior years when Ticket desk (2011 to 2012) is taken_in, and counts 2011–2012 once the owner says yes", () => {
    const fixture = buildTwin("taken_in", { priorProject: true });
    // Before yes: only Berth roster (2015–2016) counts -> 1 year
    read((db) => {
      expect(listFacts(db, { text: "Ledgerline" }).items[0]!.years).toBe(1);
    });

    // Owner says yes to the Ticket desk tie -> 2011–2016 counts -> 5 years
    write(home, (db) => {
      db.prepare("UPDATE career_edges SET confirmation_state = 'owner_confirmed' WHERE id = ?").run(fixture.projectSkillEdgeId);
    });
    read((db) => {
      expect(stateOf(db, { edgeId: fixture.projectSkillEdgeId }).state).toBe("yes");
      expect(listFacts(db, { text: "Ledgerline" }).items[0]!.years).toBe(5);
    });
  });

  it("keeps GigRadar years, employer state, and map reasons unchanged when a pass agrees with it (D68)", () => {
    const fixture = buildTwin("gigradar", { withPassAgreement: false });
    const before = read((db) => ({
      skill: listFacts(db, { text: "Ledgerline" }).items[0]!,
      role: listFacts(db, { text: "Dock Clerk" }).items[0]!,
      conns: connections(db),
    }));

    write(home, (db) => {
      logAutoAccept(db, `edge:${fixture.projectSkillEdgeId}`);
      logAutoAccept(db, `edge:${fixture.roleEmployerEdgeId}`);
      logAutoAccept(db, `edge:${fixture.transferEdgeId}`);
    });

    read((db) => {
      expect(stateOf(db, { edgeId: fixture.projectSkillEdgeId })).toEqual({ state: "gigradar", takenIn: true });
      const skill = listFacts(db, { text: "Ledgerline" }).items[0]!;
      const role = listFacts(db, { text: "Dock Clerk" }).items[0]!;
      const conns = connections(db);
      expect(skill.years).toBe(before.skill.years);
      expect(skill.years).toBe(1);
      expect(role.employers).toEqual(before.role.employers);
      expect(role.employerStates).toEqual(["gigradar"]);
      expect(conns).toEqual(before.conns);
    });
  });

  it("hides a held tie from the map and employers while held, and restores it after release", () => {
    const fixture = buildTwin("held");
    read((db) => {
      expect(connections(db).flatMap((c) => c.reasons.filter((r) => r.why === "edge"))).toEqual([]);
      const role = listFacts(db, { kind: "role" }).items[0]!;
      expect(role.employers).toEqual([]);
      expect(role.employerStates).toEqual([]);
    });

    releaseRecording(home, fixture.recordingId!);

    read((db) => {
      const edgeReasons = connections(db).flatMap((c) => c.reasons.filter((r) => r.why === "edge"));
      expect(edgeReasons.length).toBe(2);
      expect(edgeReasons.every((r) => r.why === "edge" && r.state === "gigradar")).toBe(true);
      const role = listFacts(db, { kind: "role" }).items[0]!;
      expect(role.employers).toEqual(["Gullwing Ferries"]);
      expect(role.employerStates).toEqual(["gigradar"]);
    });
  });
});

describe("review skips ties and held edges (rt-52)", () => {
  it("never asks how good somebody is at a waiting tie, and a held edge asks nothing", () => {
    const fixture = buildTwin("held");
    const doc = addDocument(home, { name: "dock-log.txt", text: "Built Ticket desk with Ledgerline for Gullwing Ferries.\nAlso practised Knotwork." }, AT);

    // Waiting tie suggestion (unheld document)
    const tie = TieSchema.parse({ do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "project", name: "Ticket desk" } });
    expect(suggest(home, { source: `${doc.link}#line=1`, change: tie, passage: "Built Ticket desk with Ledgerline for Gullwing Ferries." }, AT)).toBe("added");

    // Also add a waiting tie from the held recording
    const heldTie = TieSchema.parse({ do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "employer", name: "Gullwing Ferries" } });
    suggest(home, { source: `sosia:recording/${fixture.recordingId}#turn=0`, change: heldTie, passage: "Built Ticket desk with Ledgerline at Gullwing Ferries." }, AT);

    // With only waiting ties and held edges, review asks nothing at all
    read((db) => {
      expect(waitingGroups(db)).toEqual([]);
      expect(nextTalk(db)).toBeNull();
    });

    // Add a regular waiting skill suggestion: review asks only about Knotwork, never a tie or held employer
    expect(suggest(home, { source: `${doc.link}#line=2`, change: { do: "fact", kind: "skill", name: "Knotwork" }, passage: "Also practised Knotwork." }, AT)).toBe("added");
    read((db) => {
      const groups = waitingGroups(db);
      expect(groups.map((g) => g.name)).toEqual(["Knotwork"]);
      const talk = nextTalk(db)!;
      expect(talk.asks).toBe("level");
      expect(talk.items.map((item) => item.name)).toEqual(["Knotwork"]);
      expect(talk.question).not.toContain("Ledgerline");
      expect(talk.question).not.toContain("Ticket desk");
      expect(talk.question).not.toContain("Gullwing Ferries");
    });
  });
});

describe("map speed at 5,000 edges (rt-52)", () => {
  it("answers in <= 1 s across 5,000 edges spanning all six states", () => {
    const dbInit = createTwin(twinDbPath(home), "own");
    try {
      setMeta(dbInit, "owner_names", JSON.stringify([OWNER]));
    } finally {
      dbInit.close();
    }

    const EDGE_COUNT = 5000;
    const NODE_COUNT = 250;
    write(home, (db) => {
      const insertNode = db.prepare(
        "INSERT INTO career_nodes (kind, key, name, confirmation_state, created_at, updated_at) VALUES (?, ?, ?, 'owner_confirmed', ?, ?)",
      );
      const nodeIds: number[] = [];
      for (let i = 0; i < NODE_COUNT; i += 1) {
        const kind = i % 5 === 0 ? "project" : "skill";
        const name = `${kind === "project" ? "DockJob" : "CraftBit"}${i}`;
        const id = Number(insertNode.run(kind, `${kind}:${name.toLowerCase()}`, name, NOW, NOW).lastInsertRowid);
        nodeIds.push(id);
      }

      const insertEdge = db.prepare(
        "INSERT INTO career_edges (from_id, to_id, relation, confirmation_state, created_at, updated_at) VALUES (?, ?, 'uses_skill', ?, ?, ?)",
      );
      const insertEv = db.prepare(
        "INSERT INTO career_evidence (target, source_kind, source, passage, stance, created_at) VALUES (?, 'document', ?, ?, ?, ?)",
      );
      const insertOrigin = db.prepare("INSERT INTO piece_origin (piece, program, said_yes) VALUES (?, 'gigradar', 0)");
      const need = db
        .prepare("SELECT name, type FROM pragma_table_info('auto_passes') WHERE \"notnull\" = 1 AND dflt_value IS NULL")
        .all() as Array<{ name: string; type: string }>;
      const passId = db
        .prepare(`INSERT INTO auto_passes (${need.map((r) => r.name).join(", ")}) VALUES (${need.map(() => "?").join(", ")})`)
        .run(...need.map((r) => (r.type === "INTEGER" ? 0 : r.name === "level" ? "careful" : NOW))).lastInsertRowid;
      const insertAuto = db.prepare(
        "INSERT INTO auto_accepts (pass_id, line_kind, target, sources_count, accepted_at, state) VALUES (?, 'tie', ?, 1, ?, 'active')",
      );

      let made = 0;
      for (let a = 0; a < NODE_COUNT && made < EDGE_COUNT; a += 1) {
        for (let b = a + 1; b < NODE_COUNT && made < EDGE_COUNT; b += 1) {
          const state = STATES[made % STATES.length]!;
          const confirmation = state === "yes" ? "owner_confirmed" : "proposed";
          const edgeId = Number(insertEdge.run(nodeIds[a]!, nodeIds[b]!, confirmation, NOW, NOW).lastInsertRowid);
          if (state === "gigradar") {
            insertOrigin.run(`sosia:edge/${edgeId}`);
          } else if (state === "taken_in") {
            insertAuto.run(passId, `edge:${edgeId}`, NOW);
          } else if (state === "denied") {
            insertOrigin.run(`sosia:edge/${edgeId}`);
            insertEv.run(`edge:${edgeId}`, "ferry-notes.txt", "Not used there.", "denies", NOW);
          } else if (state === "held") {
            insertOrigin.run(`sosia:edge/${edgeId}`);
            insertEv.run(`edge:${edgeId}`, "sosia:recording/99999#turn=0", "Held note.", null, NOW);
          }
          made += 1;
        }
      }
      expect(made).toBe(EDGE_COUNT);
    });

    read((db) => {
      // Warm up once, then time the measured read (both checked against 1 s).
      const warm = connections(db);
      const start = performance.now();
      const result = connections(db);
      const elapsedMs = performance.now() - start;

      const edgeReasons = result.flatMap((c) => c.reasons.filter((r) => r.why === "edge"));
      expect(warm.length).toBe(result.length);
      // 4 of 6 states (yes, gigradar, taken_in, waits) are shown; held and denied are omitted.
      const expectedShown = Array.from({ length: EDGE_COUNT }, (_, i) => STATES[i % STATES.length]!).filter(
        (s) => s !== "held" && s !== "denied",
      ).length;
      expect(edgeReasons).toHaveLength(expectedShown);
      expect(edgeReasons.every((r) => r.why === "edge" && r.state !== "held" && r.state !== "denied")).toBe(true);
      expect(new Set(edgeReasons.map((r) => (r.why === "edge" ? r.state : null)))).toEqual(new Set(["yes", "gigradar", "taken_in", "waits"]));
      console.log(`rt-52 map at 5,000 edges: ${elapsedMs.toFixed(1)} ms (${edgeReasons.length} shown reasons)`);
      expect(elapsedMs).toBeLessThanOrEqual(1000);
    });
  });
});
