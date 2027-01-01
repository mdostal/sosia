// Every door × every edge state (rt-53). All people, firms, products and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openChoices } from "../choices.ts";
import { doorAnswer } from "../check.ts";
import { askForOthers, chooseSeen, chooseSourceSeen, seenLimit, withoutWords } from "../for-others.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { hardlyShown, markPublic, othersHardlyShown, readHardlyShown } from "../hardly-shown.ts";
import { holdEvidence, indexEvidence } from "../held.ts";
import { createTwin, openTwin, setMeta, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { buildServer } from "../mcp.ts";
import { ask, type Conversation, type Engine } from "../model/chat.ts";
import { forModel, MODEL_EDGES_MAX, MODEL_FACTS_MAX, TAKEN_IN_NOTE } from "../model/for-model.ts";
import { addNeighbour, openNeighbours } from "../neighbours.ts";
import { planCopy } from "../public-copy.ts";
import { addDocument, addTranscript, holdRecording, noteProgram, releaseRecording, write } from "../record.ts";
import { skillsFor } from "../skills.ts";
import { edgeShown, stateOf, type PieceState } from "../state.ts";
import { switchNow } from "../switch.ts";
import { bears, find, open, resumeFacts } from "../twin.ts";
import { upgradeTwin } from "../upgrade.ts";
import { letAllSee } from "./edge-doors.ts";

const NOW = "2026-07-01T10:00:00.000Z";
const AT = { now: NOW };
const OWNER = "Marlo Quill";
const MARKER_USES = "brineglass-tie-marker";
const MARKER_TRANSFERS = "saltmoor-transfer-marker";
const PASSAGE_USES = `Marlo Quill ran Ledgerline at Gullwing Ferries (${MARKER_USES})`;
const PASSAGE_TRANSFERS = `Ledgerline carries over to Port Logistics (${MARKER_TRANSFERS})`;
const EXPECTED_PLAIN_LINE = "Linked: the employer Gullwing Ferries uses the skill Ledgerline";
const EXPECTED_TAKEN_IN_LINE = `${EXPECTED_PLAIN_LINE} ${TAKEN_IN_NOTE}`;

const STATES: readonly PieceState[] = ["yes", "gigradar", "taken_in", "waits", "denied", "held"];

let root: string;
let home: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-rt53-"));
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

interface Fixture {
  skillId: number;
  employerId: number;
  domainId: number;
  usesEdgeId: number;
  usesEvId: number;
  transferEdgeId: number;
  transferEvId: number;
  recordingId: number | null;
}

/**
 * Builds Marlo Quill's twin with:
 * - employer Gullwing Ferries --uses_skill--> skill Ledgerline
 * - skill Ledgerline --transfers_to--> domain Port Logistics
 * both set to `state` (with unique marker words in their passages).
 */
function buildStateTwin(state: PieceState, opts: { employerName?: string; withPassAgreement?: boolean } = {}): Fixture {
  const dbInit = createTwin(twinDbPath(home), "own");
  try {
    setMeta(dbInit, "owner_names", JSON.stringify([OWNER]));
  } finally {
    dbInit.close();
  }

  let recordingId: number | null = null;
  let source = "cv.txt";
  if (state === "held") {
    const added = addTranscript(home, { name: "Ferry dock notes.txt", text: `${OWNER}: ${PASSAGE_USES}.`, date: "2026-02-04" }, AT) as { id: number };
    recordingId = added.id;
    source = `sosia:recording/${recordingId}#turn=0`;
  }

  const fixture = write(home, (db) => {
    const on = { db, now: NOW };
    const yes = { confirmationState: "owner_confirmed" as const };
    const employer = upsertCareerNode({ kind: "employer", name: opts.employerName ?? "Gullwing Ferries", ...yes }, on);
    const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", fluencyTier: "working", ...yes }, on);
    const domain = upsertCareerNode({ kind: "domain", name: "Port Logistics", ...yes }, on);

    const confirmed = state === "yes";
    const usesEdge = linkCareerNodes({ fromId: employer.id, toId: skill.id, relation: "uses_skill", ...(confirmed ? yes : {}) }, on);
    const transferEdge = linkCareerNodes(
      { fromId: skill.id, toId: domain.id, relation: "transfers_to", rationale: "Both track cargo manifests", ...(confirmed ? yes : {}) },
      on,
    );

    const stance = state === "denied" ? ("denies" as const) : null;
    const usesEv = addCareerEvidence({ edgeId: usesEdge.id }, { sourceKind: "document", source, passage: PASSAGE_USES, stance }, on);
    const transferEv = addCareerEvidence({ edgeId: transferEdge.id }, { sourceKind: "document", source, passage: PASSAGE_TRANSFERS, stance }, on);

    if (state === "gigradar" || state === "held" || state === "denied") {
      noteProgram(db, `sosia:edge/${usesEdge.id}`, "gigradar");
      noteProgram(db, `sosia:edge/${transferEdge.id}`, "gigradar");
    }
    if (state === "taken_in" || (state === "gigradar" && opts.withPassAgreement)) {
      logAutoAccept(db, `edge:${usesEdge.id}`);
      logAutoAccept(db, `edge:${transferEdge.id}`);
    }

    holdEvidence(db);
    indexEvidence(db);
    return {
      skillId: skill.id,
      employerId: employer.id,
      domainId: domain.id,
      usesEdgeId: usesEdge.id,
      usesEvId: usesEv.id,
      transferEdgeId: transferEdge.id,
      transferEvId: transferEv.id,
      recordingId,
    };
  });

  if (state === "held" && recordingId !== null) {
    holdRecording(home, recordingId);
  }
  letAllSee(home);
  return fixture;
}

function askNeighbourSkills(dir = home) {
  const store = openNeighbours(dir);
  try {
    const { neighbour } = addNeighbour(store, { name: `Learner ${Math.random()}`, reads: ["skills"] });
    const out = skillsFor(dir, neighbour, {});
    if ("error" in out) throw new Error(String(out.error));
    return out.skills;
  } finally {
    store.close();
  }
}

function snapshotAllDoors(fixture: Fixture, dir = home) {
  return read((db) => {
    const choices = openChoices(dir);
    try {
      const skillLink = `sosia:fact/${fixture.skillId}`;
      const evLink = `sosia:evidence/${fixture.usesEvId}`;
      return {
        resume: resumeFacts(db, "Wanted: Ledgerline"),
        modelOpenFact: forModel({ tool: "open", result: open(db, skillLink) }),
        modelOpenEvidence: forModel({ tool: "open", result: open(db, evLink) }),
        modelFind: forModel({ tool: "find", result: find(db, MARKER_USES) }),
        neighbourSkills: askNeighbourSkills(dir),
        othersOpenFact: askForOthers(db, choices, { tool: "open", link: skillLink }),
        othersOpenEvidence: askForOthers(db, choices, { tool: "open", link: evLink }),
        othersFind: askForOthers(db, choices, { tool: "find", query: MARKER_USES }),
        ownerOpenFact: open(db, skillLink),
        publicCopy: planCopy(dir),
        bears: bears(db, "Port Logistics"),
        doorAnswer: doorAnswer(db, MARKER_USES),
      };
    } finally {
      choices.close();
    }
  }, dir);
}

describe("doors × states table (rt-53)", () => {
  it("exports the shared taken-in note constant and model caps", () => {
    expect(TAKEN_IN_NOTE).toBe("(taken in automatically, not checked)");
    expect(MODEL_FACTS_MAX).toBe(50);
    expect(MODEL_EDGES_MAX).toBe(200);
  });

  // One table: every door (row) × every state (column).
  const TABLE: Array<{
    door: string;
    check: (state: PieceState, fixture: Fixture, snap: ReturnType<typeof snapshotAllDoors>) => void;
  }> = [
    {
      door: "resume (resumeFacts)",
      check(state, _fixture, snap) {
        const hasEmployer = snap.resume.facts.some((f) => f.name === "Gullwing Ferries");
        const hasEdge = snap.resume.edges.length > 0;
        if (state === "yes" || state === "gigradar") {
          expect(hasEmployer).toBe(true);
          expect(hasEdge).toBe(true);
        } else {
          // taken_in adds no job to work; waits, denied, held say nothing
          expect(hasEmployer).toBe(false);
          expect(hasEdge).toBe(false);
        }
        expect(JSON.stringify(snap.resume)).not.toContain(MARKER_USES);
      },
    },
    {
      door: 'model ("Linked:" lines and passages)',
      check(state, _fixture, snap) {
        const linked = snap.modelOpenFact.passages.filter((p) => p.text.startsWith("Linked:"));
        const serialized = JSON.stringify([snap.modelOpenFact, snap.modelOpenEvidence, snap.modelFind]);
        if (state === "yes" || state === "gigradar") {
          expect(linked.map((p) => p.text)).toContain(EXPECTED_PLAIN_LINE);
          expect(serialized).not.toContain(TAKEN_IN_NOTE);
          expect(serialized).toContain(MARKER_USES);
        } else if (state === "taken_in") {
          expect(linked.map((p) => p.text)).toContain(EXPECTED_TAKEN_IN_LINE);
          expect(snap.modelOpenFact.passages.some((p) => p.text.includes(MARKER_USES) && p.text.endsWith(TAKEN_IN_NOTE))).toBe(true);
          expect(snap.modelOpenEvidence.passages.some((p) => p.text.includes(MARKER_USES) && p.text.endsWith(TAKEN_IN_NOTE))).toBe(true);
          expect(snap.modelFind.passages.some((p) => p.text.includes(MARKER_USES) && p.text.endsWith(TAKEN_IN_NOTE))).toBe(true);
        } else {
          // waits, denied, held: no line, no passage anywhere
          expect(linked).toEqual([]);
          expect(serialized).not.toContain("Gullwing Ferries");
          expect(serialized).not.toContain(MARKER_USES);
          expect(serialized).not.toContain(MARKER_TRANSFERS);
        }
      },
    },
    {
      door: "neighbour (skillsFor / how)",
      check(state, _fixture, snap) {
        const ledgerline = snap.neighbourSkills.find((s) => s.state === "present" && s.name === "Ledgerline");
        expect(ledgerline).toBeDefined();
        if (state === "yes" || state === "gigradar") {
          expect(ledgerline && ledgerline.state === "present" ? ledgerline.how : []).toContain("job");
        } else {
          // taken_in, waits, denied, held: never how: "job"
          expect(ledgerline && ledgerline.state === "present" ? ledgerline.how : []).not.toContain("job");
        }
        expect(JSON.stringify(snap.neighbourSkills)).not.toContain(MARKER_USES);
      },
    },
    {
      door: "other programs (openFor & find)",
      check(state, _fixture, snap) {
        const all = [snap.othersOpenFact, snap.othersOpenEvidence, snap.othersFind];
        const serialized = JSON.stringify(all);
        if (state === "yes" || state === "gigradar") {
          expect(snap.othersOpenFact.passages.some((p) => p.text === PASSAGE_USES)).toBe(true);
          expect(snap.othersOpenEvidence.passages.some((p) => p.text === PASSAGE_USES)).toBe(true);
          expect(snap.othersFind.passages.some((p) => p.text === PASSAGE_USES)).toBe(true);
          expect(serialized).not.toContain(TAKEN_IN_NOTE);
        } else if (state === "taken_in") {
          const expected = `${PASSAGE_USES} ${TAKEN_IN_NOTE}`;
          expect(snap.othersOpenFact.passages.some((p) => p.text === expected)).toBe(true);
          expect(snap.othersOpenEvidence.passages.some((p) => p.text === expected)).toBe(true);
          expect(snap.othersFind.passages.some((p) => p.text === expected)).toBe(true);
        } else {
          // waits, denied, held: no tie and no passage anywhere
          expect(serialized).not.toContain(MARKER_USES);
          expect(serialized).not.toContain("Gullwing Ferries");
          expect(snap.othersOpenEvidence).toEqual({ passages: [], described: [] });
          expect(snap.othersFind).toEqual({ passages: [], described: [] });
        }
      },
    },
    {
      door: "one fact opened (open)",
      check(state, fixture, snap) {
        const opened = snap.ownerOpenFact;
        expect(opened && "fact" in opened && opened.fact).toBeTruthy();
        const edges = opened && "fact" in opened && opened.fact ? opened.fact.edges : [];
        const edge = edges.find((e) => e.id === fixture.usesEdgeId);
        if (state === "held" || state === "denied") {
          // The edge itself is filtered out, not only its evidence
          expect(edge).toBeUndefined();
          expect(JSON.stringify(opened)).not.toContain(MARKER_USES);
        } else {
          expect(edge).toBeDefined();
          expect(edge!.state).toBe(state);
          if (state === "yes") expect(edge!.confirmationState).toBe("owner_confirmed");
          else expect(edge!.confirmationState).not.toBe("owner_confirmed");
        }
      },
    },
    {
      door: "public copy (planCopy, unchanged)",
      check(state, _fixture, snap) {
        const words = JSON.stringify(snap.publicCopy);
        if (state === "waits" || state === "denied" || state === "held") {
          expect(words).not.toContain(MARKER_USES);
          expect(words).not.toContain(MARKER_TRANSFERS);
        }
        // Public copy never invents edge relations as skill fields
        expect(snap.publicCopy.skills.every((s) => !JSON.stringify(s).includes(MARKER_USES))).toBe(true);
      },
    },
    {
      door: "bears (transferable experience)",
      check(state, _fixture, snap) {
        if (state === "yes") {
          expect(snap.bears.answer).toBe("transfers");
          expect(snap.bears.transfers).toHaveLength(1);
          expect(snap.bears.transfers[0]).toMatchObject({ from: "Ledgerline", to: "Port Logistics", confirmed: true });
          expect("takenIn" in snap.bears.transfers[0]!).toBe(false);
        } else if (state === "gigradar") {
          expect(snap.bears.answer).toBe("transfers");
          expect(snap.bears.transfers).toHaveLength(1);
          expect(snap.bears.transfers[0]).toMatchObject({ from: "Ledgerline", to: "Port Logistics", confirmed: false });
          expect("takenIn" in snap.bears.transfers[0]!).toBe(false);
        } else if (state === "taken_in") {
          expect(snap.bears.answer).toBe("transfers");
          expect(snap.bears.transfers).toHaveLength(1);
          expect(snap.bears.transfers[0]).toMatchObject({ from: "Ledgerline", to: "Port Logistics", confirmed: false, takenIn: true });
        } else {
          expect(snap.bears).toEqual({ skill: "Port Logistics", answer: "unknown", transfers: [], held: 0 });
        }
      },
    },
    {
      door: "answer check (doorAnswer)",
      check(state, fixture, snap) {
        if (state === "yes" || state === "gigradar") {
          expect(snap.doorAnswer.say).toContain(MARKER_USES);
          expect(snap.doorAnswer.say).not.toContain(TAKEN_IN_NOTE);
          expect(snap.doorAnswer.links).toEqual([`sosia:evidence/${fixture.usesEvId}`]);
        } else if (state === "taken_in") {
          expect(snap.doorAnswer.say).toContain(MARKER_USES);
          expect(snap.doorAnswer.say).toContain(TAKEN_IN_NOTE);
          expect(snap.doorAnswer.links).toEqual([`sosia:evidence/${fixture.usesEvId}`]);
        } else {
          expect(snap.doorAnswer).toEqual({ say: "Let me check.", links: [] });
        }
      },
    },
  ];

  describe.each(STATES)("state: %s", (state) => {
    it.each(TABLE)("$door", ({ check }) => {
      const fixture = buildStateTwin(state);
      read((db) => {
        expect(stateOf(db, { edgeId: fixture.usesEdgeId }).state).toBe(state);
        expect(stateOf(db, { edgeId: fixture.transferEdgeId }).state).toBe(state);
      });
      const snap = snapshotAllDoors(fixture);
      check(state, fixture, snap);
    });
  });

  it("marks taken_in in described and withoutWords answers for other programs", () => {
    const fixture = buildStateTwin("taken_in");
    read((db) => {
      const choices = openChoices(home);
      try {
        chooseSourceSeen(choices, "document", "described");
        const opened = askForOthers(db, choices, { tool: "open", link: `sosia:fact/${fixture.skillId}` });
        expect(opened.described.find((d) => d.link === `sosia:evidence/${fixture.usesEvId}`)).toMatchObject({
          link: `sosia:evidence/${fixture.usesEvId}`,
          takenIn: true,
        });
        chooseSourceSeen(choices, "document", "public");
        const withWords = askForOthers(db, choices, { tool: "open", link: `sosia:fact/${fixture.skillId}` });
        const stripped = withoutWords(db, withWords);
        expect(stripped.described.find((d) => d.link === `sosia:evidence/${fixture.usesEvId}`)).toMatchObject({
          link: `sosia:evidence/${fixture.usesEvId}`,
          takenIn: true,
        });
      } finally {
        choices.close();
      }
    });
  });

  it("delivers the same taken_in markings and silences over MCP (owner and --for-others)", async () => {
    const fixture = buildStateTwin("taken_in");
    const callTool = async (opts: Parameters<typeof buildServer>[2], name: string, args: Record<string, unknown>) => {
      const [a, b] = InMemoryTransport.createLinkedPair();
      const client = new Client({ name: "rt53-test", version: "0" });
      await Promise.all([buildServer(home, undefined, opts).connect(a), client.connect(b)]);
      try {
        const res = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> };
        return JSON.parse(res.content[0]!.text);
      } finally {
        await client.close();
      }
    };

    const ownerOpen = await callTool({}, "twin_open", { link: `sosia:fact/${fixture.skillId}` });
    expect(ownerOpen.passages.map((p: { text: string }) => p.text)).toContain(EXPECTED_TAKEN_IN_LINE);

    const othersOpen = await callTool({ forOthers: true }, "twin_open", { link: `sosia:fact/${fixture.skillId}` });
    expect(othersOpen.passages.map((p: { text: string }) => p.text)).toContain(`${PASSAGE_USES} ${TAKEN_IN_NOTE}`);
  });
});

describe("GigRadar tie agreed with by a pass (AC6)", () => {
  it("answers identically at every door to before the pass", () => {
    const fixture = buildStateTwin("gigradar", { withPassAgreement: false });
    const before = snapshotAllDoors(fixture);

    write(home, (db) => {
      logAutoAccept(db, `edge:${fixture.usesEdgeId}`);
      logAutoAccept(db, `edge:${fixture.transferEdgeId}`);
    });
    read((db) => {
      expect(stateOf(db, { edgeId: fixture.usesEdgeId })).toEqual({ state: "gigradar", takenIn: true });
      expect(stateOf(db, { edgeId: fixture.transferEdgeId })).toEqual({ state: "gigradar", takenIn: true });
    });

    const after = snapshotAllDoors(fixture);
    expect(after).toEqual(before);
  });
});

describe("private other end: Moorhen Press (AC7)", () => {
  it.each(["yes", "gigradar", "taken_in"] as const)(
    "hides both the tie and its passage for a %s tie when Moorhen Press is private",
    (state) => {
      const fixture = buildStateTwin(state, { employerName: "Moorhen Press" });
      read((db) => {
        const choices = openChoices(home);
        try {
          chooseSeen(db, choices, `sosia:fact/${fixture.employerId}`, "private");
          const openedFact = askForOthers(db, choices, { tool: "open", link: `sosia:fact/${fixture.skillId}` });
          const openedEv = askForOthers(db, choices, { tool: "open", link: `sosia:evidence/${fixture.usesEvId}` });
          const found = askForOthers(db, choices, { tool: "find", query: MARKER_USES });
          const combined = JSON.stringify([openedFact, openedEv, found]);
          expect(combined).not.toContain("Moorhen Press");
          expect(combined).not.toContain(MARKER_USES);
          expect(combined).not.toContain(`sosia:evidence/${fixture.usesEvId}`);
          expect(openedEv).toEqual({ passages: [], described: [] });
          expect(found).toEqual({ passages: [], described: [] });
        } finally {
          choices.close();
        }
      });

      const skills = askNeighbourSkills();
      const ledgerline = skills.find((s) => s.state === "present" && s.name === "Ledgerline");
      expect(ledgerline && ledgerline.state === "present" ? ledgerline.how : []).not.toContain("job");

      const copy = planCopy(home);
      expect(JSON.stringify(copy)).not.toContain(MARKER_USES);
      expect(JSON.stringify(copy)).not.toContain("Moorhen Press");
    },
  );
});

describe("hold then release per door (AC8)", () => {
  it("is silent at every door while held, then speaks again after release", () => {
    const fixture = buildStateTwin("held");
    const held = snapshotAllDoors(fixture);
    expect(held.resume.facts.some((f) => f.name === "Gullwing Ferries")).toBe(false);
    expect(held.modelOpenFact.passages.some((p) => p.text.startsWith("Linked:") || p.text.includes(MARKER_USES))).toBe(false);
    expect(held.modelOpenEvidence.passages).toEqual([]);
    expect(held.modelFind.passages).toEqual([]);
    expect(held.neighbourSkills.find((s) => s.state === "present" && s.name === "Ledgerline")).toMatchObject({ how: [] });
    expect(JSON.stringify([held.othersOpenFact, held.othersOpenEvidence, held.othersFind])).not.toContain(MARKER_USES);
    expect(held.ownerOpenFact && "fact" in held.ownerOpenFact ? held.ownerOpenFact.fact!.edges : []).toEqual([]);
    expect(JSON.stringify(held.publicCopy)).not.toContain(MARKER_USES);
    expect(held.bears.transfers).toEqual([]);

    releaseRecording(home, fixture.recordingId!);

    const released = snapshotAllDoors(fixture);
    expect(released.resume.facts.some((f) => f.name === "Gullwing Ferries")).toBe(true);
    expect(released.modelOpenFact.passages.map((p) => p.text)).toContain(EXPECTED_PLAIN_LINE);
    expect(released.modelOpenEvidence.passages.some((p) => p.text.includes(MARKER_USES))).toBe(true);
    expect(released.modelFind.passages.some((p) => p.text.includes(MARKER_USES))).toBe(true);
    expect(released.neighbourSkills.find((s) => s.state === "present" && s.name === "Ledgerline")).toMatchObject({ how: ["job"] });
    expect(released.othersOpenFact.passages.some((p) => p.text === PASSAGE_USES)).toBe(true);
    expect(released.othersOpenEvidence.passages.some((p) => p.text === PASSAGE_USES)).toBe(true);
    expect(released.othersFind.passages.some((p) => p.text === PASSAGE_USES)).toBe(true);
    expect(released.ownerOpenFact && "fact" in released.ownerOpenFact ? released.ownerOpenFact.fact!.edges.length : 0).toBe(2);
    expect(released.bears.transfers).toHaveLength(1);
  });
});

describe("switched made-up GigRadar twin before and after upgrade (AC9)", () => {
  it("keeps every door equal apart from upgrade-added employer edges and what edgeShown hides", async () => {
    const sourceFile = path.join(root, "gigradar-source.db");
    const src = new DatabaseSync(sourceFile);
    const on = { db: src, now: NOW };
    const yes = { confirmationState: "owner_confirmed" as const };
    const firm = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", ...yes }, on);
    const role = upsertCareerNode({ kind: "role", name: "Dock Clerk", attributes: { start: "2020-01", end: "2023-06" }, ...yes }, on);
    const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", fluencyTier: "working", ...yes }, on);
    const domain = upsertCareerNode({ kind: "domain", name: "Port Logistics", ...yes }, on);
    const e1 = linkCareerNodes({ fromId: role.id, toId: firm.id, relation: "role_at" }, on);
    const e2 = linkCareerNodes({ fromId: role.id, toId: skill.id, relation: "uses_skill" }, on);
    const e3 = linkCareerNodes({ fromId: skill.id, toId: domain.id, relation: "transfers_to", rationale: "Manifest tracking" }, on);
    addCareerEvidence({ edgeId: e1.id }, { sourceKind: "document", source: "cv.txt", passage: "Dock Clerk at Gullwing Ferries" }, on);
    addCareerEvidence({ edgeId: e2.id }, { sourceKind: "document", source: "cv.txt", passage: PASSAGE_USES }, on);
    addCareerEvidence({ edgeId: e3.id }, { sourceKind: "document", source: "cv.txt", passage: PASSAGE_TRANSFERS }, on);
    src.exec(`CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, participants TEXT NOT NULL DEFAULT '[]', occurred_at TEXT NOT NULL, body TEXT NOT NULL, content_hash TEXT NOT NULL, metadata TEXT NOT NULL, file_path TEXT, ingested_at TEXT, updated_at TEXT);
      INSERT INTO episodes VALUES (1, 'circleback', 'dock-1', 'Dock standup', '[]', '2026-01-02T15:00:00Z', '# Call\n\n## Transcript\n\n- [0:05] **${OWNER}:** Checked manifests.\n', 'hash-dock-1', '{}', NULL, '2026-01-02T16:00:00Z', '2026-01-02T16:00:00Z');`);
    src.close();

    importGigradar({ source: sourceFile, home, ownerNames: [OWNER], now: NOW });
    const gigradarDir = path.join(root, "gigradar-app");
    fs.mkdirSync(gigradarDir);
    fs.writeFileSync(path.join(gigradarDir, "package.json"), JSON.stringify({ scripts: { "sosia:capabilities": "node capabilities.cjs" } }));
    fs.writeFileSync(path.join(gigradarDir, "capabilities.cjs"), "console.log(JSON.stringify({keepsCollecting:true,version:1}))");
    await switchNow({ home, source: sourceFile, gigradar: gigradarDir, solid: true, now: new Date(NOW) } as Parameters<typeof switchNow>[0]);
    letAllSee(home);

    // Add a role with suggestionEmployer and an accepted owner yes (no employer edge yet),
    // snapshot every door before the format-10 upgrade, then roll back to format 9 and run upgradeTwin.
    const raw = new DatabaseSync(twinDbPath(home));
    let newRoleId = 0;
    let waitingEdgeId = 0;
    try {
      const upgradedRole = upsertCareerNode(
        { kind: "role", name: "Berth Steward", attributes: { suggestionEmployer: "Gullwing Ferries" }, confirmationState: "owner_confirmed" },
        { db: raw, now: NOW },
      );
      newRoleId = upgradedRole.id;
      raw
        .prepare(
          "INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at, state, undo, accepted_by) VALUES ('cv.txt', ?, 'Berth Steward at Gullwing Ferries', '[]', 'berth-yes', ?, 'yes', ?, 'owner')",
        )
        .run(
          JSON.stringify({ do: "fact", kind: "role", name: "Berth Steward", employer: "Gullwing Ferries" }),
          NOW,
          JSON.stringify({ nodeId: upgradedRole.id }),
        );
      // Also add a waiting edge (neither GigRadar nor confirmed) so edgeShown hides it before and after upgrade.
      const extraSkill = upsertCareerNode({ kind: "skill", name: "Tide Charting", ...yes }, { db: raw, now: NOW });
      waitingEdgeId = linkCareerNodes({ fromId: role.id, toId: extraSkill.id, relation: "uses_skill" }, { db: raw, now: NOW }).id;
    } finally {
      raw.close();
    }

    const strip = (value: unknown) =>
      JSON.parse(JSON.stringify(value, (k, v: unknown) => (["freshness", "fresh", "daysSince"].includes(k) ? undefined : v)));

    const readDoors = () =>
      read((db) => {
        const choices = openChoices(home);
        try {
          const skillLink = `sosia:fact/${skill.id}`;
          const roleLink = `sosia:fact/${role.id}`;
          return strip({
            resume: resumeFacts(db, "Wanted: Ledgerline"),
            modelSkill: forModel({ tool: "open", result: open(db, skillLink) }),
            modelRole: forModel({ tool: "open", result: open(db, roleLink) }),
            othersSkill: askForOthers(db, choices, { tool: "open", link: skillLink }),
            othersRole: askForOthers(db, choices, { tool: "open", link: roleLink }),
            bears: bears(db, "Port Logistics"),
            openSkill: open(db, skillLink),
            openRole: open(db, roleLink),
            publicCopy: planCopy(home),
          });
        } finally {
          choices.close();
        }
      });

    const before = readDoors();
    const beforeSkills = askNeighbourSkills();
    const beforeEdgeIds = new Set<number>();
    read((db) => {
      for (const r of db.prepare("SELECT id FROM career_edges").all() as Array<{ id: number }>) beforeEdgeIds.add(Number(r.id));
    });

    // Roll schema back to format 9 so upgradeTwin exercises the real format 9 -> current upgrade.
    const rollback = new DatabaseSync(twinDbPath(home));
    try {
      rollback.exec("DROP INDEX IF EXISTS joins_drop");
      for (const table of ["joins", "piece_copy", "paper_holds", "undone", "answers"]) rollback.exec(`DROP TABLE IF EXISTS ${table}`);
      rollback.exec("PRAGMA user_version = 9");
    } finally {
      rollback.close();
    }

    const report = upgradeTwin(home, { asked: true });
    expect(report).toMatchObject({ from: 9, to: TWIN_FORMAT });
    expect(report?.employerEdges?.edges).toBe(1);

    const after = readDoors();
    const afterSkills = askNeighbourSkills();

    // Find the employer edge added by the upgrade
    const addedEdges = read((db) =>
      (db.prepare("SELECT id, from_id, to_id, relation FROM career_edges").all() as Array<{ id: number; from_id: number; to_id: number; relation: string }>).filter(
        (e) => !beforeEdgeIds.has(Number(e.id)),
      ),
    );
    expect(addedEdges).toEqual([expect.objectContaining({ from_id: newRoleId, to_id: firm.id, relation: "role_at" })]);
    const addedRoleLink = `sosia:fact/${newRoleId}`;

    // Doors unaffected by the new Berth Steward -> Gullwing Ferries employer edge are strictly equal
    expect(after.modelSkill).toEqual(before.modelSkill);
    expect(after.modelRole).toEqual(before.modelRole);
    expect(after.othersSkill).toEqual(before.othersSkill);
    expect(after.othersRole).toEqual(before.othersRole);
    expect(after.bears).toEqual(before.bears);
    expect(after.openSkill).toEqual(before.openSkill);
    expect(after.openRole).toEqual(before.openRole);
    expect(after.publicCopy).toEqual(before.publicCopy);
    expect(afterSkills).toEqual(beforeSkills);

    // Resume includes the newly-connected Berth Steward role at Gullwing Ferries; removing that upgrade-added edge/role matches before
    expect(after.resume.facts.filter((f: { link: string }) => f.link !== addedRoleLink)).toEqual(before.resume.facts);
    expect(after.resume.edges.filter((e: { from: string }) => e.from !== addedRoleLink)).toEqual(before.resume.edges);

    // Original GigRadar edges stay shown where edgeShown says so, and the waiting edge stays hidden from non-owner doors
    read((db) => {
      for (const id of beforeEdgeIds) {
        if (id === waitingEdgeId) {
          expect(edgeShown(db, id, "resume")).toBe(false);
          expect(edgeShown(db, id, "model")).toBe(false);
        } else {
          expect(edgeShown(db, id, "resume")).toBe(true);
          expect(edgeShown(db, id, "model")).toBe(true);
        }
      }
    });
  });
});

describe("scale & isolation for the model (AC10, S5)", () => {
  function buildWideJobTwin(): { skillId: number; jobId: number; employerId: number; totalFacts: number; totalEdges: number } {
    const dbInit = createTwin(twinDbPath(home), "own");
    try {
      setMeta(dbInit, "owner_names", JSON.stringify([OWNER]));
    } finally {
      dbInit.close();
    }

    return write(home, (db) => {
      const on = { db, now: NOW };
      const yes = { confirmationState: "owner_confirmed" as const };
      const firm = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", ...yes }, on);
      const job = upsertCareerNode({ kind: "role", name: "Harbour Lead", ...yes }, on);
      const asked = upsertCareerNode({ kind: "skill", name: "Ledgerline", fluencyTier: "proficient", ...yes }, on);
      linkCareerNodes({ fromId: job.id, toId: firm.id, relation: "role_at", ...yes }, on);
      const askedJobEdge = linkCareerNodes({ fromId: job.id, toId: asked.id, relation: "uses_skill", ...yes }, on);
      addCareerEvidence({ edgeId: askedJobEdge.id }, { sourceKind: "document", source: "cv.txt", passage: "Harbour Lead ran Ledgerline (asked-job-marker)" }, on);
      const askedFirmEdge = linkCareerNodes({ fromId: firm.id, toId: asked.id, relation: "uses_skill", ...yes }, on);
      addCareerEvidence({ edgeId: askedFirmEdge.id }, { sourceKind: "document", source: "cv.txt", passage: "Gullwing Ferries used Ledgerline (asked-firm-marker)" }, on);

      // Build 141 facts total (employer + 1 primary role + 1 asked skill + 55 sibling roles + 83 unrelated skills = 141)
      // and >= 1,377 edges across the job and its facts, with distinctive edge evidence on unrelated taken_in edges.
      const siblingRoles: number[] = [];
      for (let i = 1; i <= 55; i += 1) {
        const r = upsertCareerNode({ kind: "role", name: `Berth Role ${i}`, ...yes }, on);
        siblingRoles.push(r.id);
        const roleFirmEdge = linkCareerNodes({ fromId: r.id, toId: firm.id, relation: "role_at", ...yes }, on);
        addCareerEvidence({ edgeId: roleFirmEdge.id }, { sourceKind: "document", source: "cv.txt", passage: `Berth Role ${i} at Gullwing (berth-role-ev-${i})` }, on);
      }
      const otherSkills: number[] = [];
      for (let i = 1; i <= 83; i += 1) {
        const s = upsertCareerNode({ kind: "skill", name: `Unrelated Craft ${i}`, ...yes }, on);
        otherSkills.push(s.id);
        const jobSkillEdge = linkCareerNodes({ fromId: job.id, toId: s.id, relation: "uses_skill" }, on);
        logAutoAccept(db, `edge:${jobSkillEdge.id}`);
        addCareerEvidence({ edgeId: jobSkillEdge.id }, { sourceKind: "document", source: "cv.txt", passage: `Unrelated Craft ${i} on Harbour Lead (unrelated-job-ev-${i})` }, on);
        const firmSkillEdge = linkCareerNodes({ fromId: firm.id, toId: s.id, relation: "uses_skill" }, on);
        logAutoAccept(db, `edge:${firmSkillEdge.id}`);
        addCareerEvidence({ edgeId: firmSkillEdge.id }, { sourceKind: "document", source: "cv.txt", passage: `Unrelated Craft ${i} at Gullwing Ferries (unrelated-firm-ev-${i})` }, on);
        // Connect across sibling roles so total edges reach >= 1,377
        for (let j = 0; j < 16; j += 1) {
          linkCareerNodes({ fromId: siblingRoles[(i + j) % siblingRoles.length]!, toId: s.id, relation: "uses_skill", ...yes }, on);
        }
      }

      const raw = resumeFacts(db, "Wanted: Ledgerline");
      return { skillId: asked.id, jobId: job.id, employerId: firm.id, totalFacts: raw.facts.length, totalEdges: raw.edges.length };
    });
  }

  it("caps facts at 50 and edges at 200, puts question-named facts first, and pulls no unrelated skills or edge evidence through one tie", () => {
    const { jobId, employerId, totalFacts, totalEdges } = buildWideJobTwin();
    expect(totalFacts).toBe(141);
    expect(totalEdges).toBeGreaterThanOrEqual(1377);

    read((db) => {
      // 1) Resume shaped for the model
      const shaped = forModel({ tool: "resume", result: resumeFacts(db, "Wanted: Ledgerline"), question: "Wanted: Ledgerline" });
      expect(shaped.resume).toBeDefined();
      expect(shaped.resume!.facts.length).toBeLessThanOrEqual(MODEL_FACTS_MAX);
      expect(shaped.resume!.edges.length).toBeLessThanOrEqual(MODEL_EDGES_MAX);
      // Question-named fact comes first
      expect(shaped.resume!.facts[0]!.name).toBe("Ledgerline");
      // No unrelated skill comes through one tie
      expect(shaped.resume!.facts.some((f) => f.name.startsWith("Unrelated Craft"))).toBe(false);
      expect(JSON.stringify(shaped)).not.toContain("Unrelated Craft");

      // 2) Opening the job directly with the question naming Ledgerline
      const openedJob = forModel({ tool: "open", result: open(db, `sosia:fact/${jobId}`), question: "Ledgerline" });
      const linkedPassages = openedJob.passages.filter((p) => p.text.startsWith("Linked:"));
      expect(linkedPassages.length).toBeLessThanOrEqual(MODEL_EDGES_MAX);
      expect(new Set(openedJob.passages.filter((p) => p.link.startsWith("sosia:fact/")).map((p) => p.link)).size).toBeLessThanOrEqual(MODEL_FACTS_MAX);
      // Question-named skill comes first among linked lines, and no unrelated skills or their edge evidence come through
      expect(linkedPassages[0]!.text).toContain("Ledgerline");
      expect(JSON.stringify(openedJob)).toContain("asked-job-marker");
      expect(JSON.stringify(openedJob)).not.toContain("Unrelated Craft");
      expect(JSON.stringify(openedJob)).not.toContain("unrelated-job-ev-");

      // 3) Opening the employer directly with the question naming Ledgerline leaks zero unrelated edge evidence
      const openedFirm = forModel({ tool: "open", result: open(db, `sosia:fact/${employerId}`), question: "Ledgerline" });
      const firmLinked = openedFirm.passages.filter((p) => p.text.startsWith("Linked:"));
      expect(firmLinked.length).toBeLessThanOrEqual(20);
      expect(firmLinked[0]!.text).toContain("Ledgerline");
      expect(JSON.stringify(openedFirm)).toContain("asked-firm-marker");
      expect(JSON.stringify(openedFirm)).not.toContain("Unrelated Craft");
      expect(JSON.stringify(openedFirm)).not.toContain("unrelated-firm-ev-");
    });
  });

  it("caps edge evidence passages when opening an employer with 250 unrelated taken_in skills carrying edge evidence", () => {
    const dbInit = createTwin(twinDbPath(home), "own");
    try {
      setMeta(dbInit, "owner_names", JSON.stringify([OWNER]));
    } finally {
      dbInit.close();
    }

    const { employerId } = write(home, (db) => {
      const on = { db, now: NOW };
      const yes = { confirmationState: "owner_confirmed" as const };
      const firm = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", ...yes }, on);
      const asked = upsertCareerNode({ kind: "skill", name: "Ledgerline", fluencyTier: "proficient", ...yes }, on);
      const askedEdge = linkCareerNodes({ fromId: firm.id, toId: asked.id, relation: "uses_skill", ...yes }, on);
      addCareerEvidence({ edgeId: askedEdge.id }, { sourceKind: "document", source: "cv.txt", passage: "Gullwing Ferries ran Ledgerline (asked-edge-only)" }, on);
      for (let i = 1; i <= 250; i += 1) {
        const s = upsertCareerNode({ kind: "skill", name: `Side Skill ${i}`, ...yes }, on);
        const edge = linkCareerNodes({ fromId: firm.id, toId: s.id, relation: "uses_skill" }, on);
        logAutoAccept(db, `edge:${edge.id}`);
        addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: "cv.txt", passage: `Side Skill ${i} marker (side-skill-ev-${i})` }, on);
      }
      return { employerId: firm.id };
    });

    read((db) => {
      // With a question naming Ledgerline: only Ledgerline's edge evidence and Linked line come through (3 passages total).
      const focused = forModel({ tool: "open", result: open(db, `sosia:fact/${employerId}`), question: "Where did I use Ledgerline?" });
      expect(focused.passages).toHaveLength(3);
      expect(JSON.stringify(focused)).toContain("asked-edge-only");
      expect(JSON.stringify(focused)).not.toContain("side-skill-ev-");

      // Without a question: capped at maxLinked (20) linked lines and at most 20 edge evidence passages, never 250.
      const unfiltered = forModel({ tool: "open", result: open(db, `sosia:fact/${employerId}`) });
      const linkedCount = unfiltered.passages.filter((p) => p.text.startsWith("Linked:")).length;
      const evCount = unfiltered.passages.filter((p) => p.link.startsWith("sosia:evidence/")).length;
      expect(linkedCount).toBe(20);
      expect(evCount).toBeLessThanOrEqual(20);
      expect(unfiltered.passages.length).toBeLessThanOrEqual(41);
    });
  });

  it("enforces the 50-fact and 200-edge per-question cap across tool calls in chat ask() without leaking over-budget evidence", async () => {
    const { skillId, jobId } = buildWideJobTwin();
    const conversation: Conversation = {
      id: "rt53-cap",
      said: [{ by: "owner", text: "Where did I use Ledgerline?" }],
      sent: [],
    };
    const seenFacts = new Set<string>();
    let seenLinked = 0;
    const overBudgetEvPassages: string[] = [];

    const engine: Engine = {
      async *run({ tools }) {
        // Open the skill, the primary job, and all 55 sibling roles in one question
        const ids = [skillId, jobId];
        read((db) => {
          for (const row of db.prepare("SELECT id FROM career_nodes WHERE name LIKE 'Berth Role %' ORDER BY id").all() as Array<{ id: number }>) {
            ids.push(Number(row.id));
          }
        });
        for (const id of ids) {
          const atCap = seenFacts.size >= MODEL_FACTS_MAX && !seenFacts.has(`sosia:fact/${id}`);
          const out = tools.open({ link: `sosia:fact/${id}` });
          if ("passages" in out) {
            for (const p of out.passages) {
              if (atCap && p.link.startsWith("sosia:evidence/")) overBudgetEvPassages.push(p.text);
              if (p.link.startsWith("sosia:fact/")) seenFacts.add(p.link);
              if (p.text.startsWith("Linked:")) seenLinked += 1;
            }
          }
        }
        yield `You used Ledgerline at Gullwing Ferries (sosia:fact/${skillId}).`;
      },
    };

    const events = [];
    await read(async (db) => {
      for await (const event of ask(db, engine, conversation)) events.push(event);
    });
    expect(seenFacts.size).toBeLessThanOrEqual(MODEL_FACTS_MAX);
    expect(seenLinked).toBeLessThanOrEqual(MODEL_EDGES_MAX);
    expect(seenFacts.has(`sosia:fact/${skillId}`)).toBe(true);
    expect(overBudgetEvPassages).toEqual([]);
  });
});

describe("seventh door: hardlyShown, othersHardlyShown, and MCP twin_hardly_shown", () => {
  interface HardlyFixture {
    skillId: number;
    employerId: number;
    edgeId: number;
    edgeEvId: number;
    edgeEvLink: string;
    resumeLink: string | null;
  }

  function buildHardlyShownTwin(
    state: PieceState,
    opts: { employerName?: string; withResume?: boolean; setAside?: boolean } = {},
  ): HardlyFixture {
    const dbInit = createTwin(twinDbPath(home), "own");
    try {
      setMeta(dbInit, "owner_names", JSON.stringify([OWNER]));
    } finally {
      dbInit.close();
    }

    let recordingId: number | null = null;
    let source = "https://marlo.example/ferries";
    if (state === "held") {
      const added = addTranscript(home, { name: "Ferry dock notes.txt", text: `${OWNER}: ${PASSAGE_USES}.`, date: "2026-02-04" }, AT) as { id: number };
      recordingId = added.id;
      source = `sosia:recording/${recordingId}#turn=0`;
    }

    let resumeLink: string | null = null;
    if (opts.withResume !== false) {
      const doc = addDocument(home, { name: "resume.txt", text: "Marlo Quill\nHarbour safety and dispatch." }, AT);
      resumeLink = doc.link;
      read((db) => markPublic(home, db, doc.link, "resume"));
    }

    const fixture = write(home, (db) => {
      const on = { db, now: NOW };
      const yes = { confirmationState: "owner_confirmed" as const };
      const employer = upsertCareerNode({ kind: "employer", name: opts.employerName ?? "Gullwing Ferries", ...yes }, on);
      const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", fluencyTier: "working", ...yes }, on);
      // Make Ledgerline strong via 3 independent owner/answer sources.
      addCareerEvidence({ nodeId: skill.id }, { sourceKind: "owner", source: "owner-note-1", passage: "I have used Ledgerline for cargo logs.", ownerConfirmed: true }, on);
      addCareerEvidence({ nodeId: skill.id }, { sourceKind: "owner", source: "owner-note-2", passage: "Ledgerline tracks every sailing.", ownerConfirmed: true }, on);
      addCareerEvidence({ nodeId: skill.id }, { sourceKind: "answer", source: "answer-ledgerline", passage: "I rely on Ledgerline daily.", ownerConfirmed: true }, on);

      const confirmed = state === "yes";
      const edge = linkCareerNodes({ fromId: employer.id, toId: skill.id, relation: "uses_skill", ...(confirmed ? yes : {}) }, on);
      // Attach site evidence to the edge so publicSources would pick it up if unfiltered.
      const ev = addCareerEvidence({ edgeId: edge.id }, { sourceKind: "site", source, passage: PASSAGE_USES, stance: null }, on);
      if (state === "denied") {
        // Deny the edge while keeping the non-denying site evidence row to test denied-edge filtering thoroughly.
        db.prepare("UPDATE career_edges SET invalidated_at = ? WHERE id = ?").run(NOW, edge.id);
      }
      if (state === "gigradar" || state === "held" || state === "denied") {
        noteProgram(db, `sosia:edge/${edge.id}`, "gigradar");
      }
      if (state === "taken_in") {
        logAutoAccept(db, `edge:${edge.id}`);
      }
      if (opts.setAside) {
        db.prepare("INSERT INTO evidence_set_aside (evidence_id, suggestion_id, at) VALUES (?, 1, ?)").run(ev.id, NOW);
      }

      holdEvidence(db);
      indexEvidence(db);
      return {
        skillId: skill.id,
        employerId: employer.id,
        edgeId: edge.id,
        edgeEvId: ev.id,
        edgeEvLink: `sosia:evidence/${ev.id}`,
        resumeLink,
      };
    });

    if (state === "held" && recordingId !== null) {
      holdRecording(home, recordingId);
    }
    letAllSee(home);
    return fixture;
  }

  it.each(["waits", "denied", "held"] as const)(
    "never exposes %s edge evidence in hardlyShown or othersHardlyShown (moments, shownIn, or publicSources)",
    (state) => {
      const fixture = buildHardlyShownTwin(state);
      read((db) => {
        expect(stateOf(db, { edgeId: fixture.edgeId }).state).toBe(state);
        const owner = hardlyShown(db, readHardlyShown(home));
        expect(owner.publicSources.map((s) => s.link)).not.toContain(fixture.edgeEvLink);
        expect(JSON.stringify(owner.publicSources)).not.toContain("marlo.example");
        const ownerSkill = owner.skills.find((s) => s.name === "Ledgerline")!;
        expect(ownerSkill).toBeDefined();
        expect(ownerSkill.shownIn).toEqual([]);
        expect(ownerSkill.moments.map((m) => m.link)).not.toContain(fixture.edgeEvLink);

        const choices = openChoices(home);
        try {
          const seen = seenLimit(db, choices);
          expect(seen(fixture.edgeEvLink)).toBe("private");
          const others = othersHardlyShown(db, readHardlyShown(home), { seen, words: true, clients: [], scrub: (t) => t });
          const othersSkill = others.skills.find((s) => s.name === "Ledgerline")!;
          expect(othersSkill).toBeDefined();
          expect(othersSkill.shownIn).toEqual([]);
          expect(othersSkill.moments.map((m) => m.link)).not.toContain(fixture.edgeEvLink);
          expect(JSON.stringify(others)).not.toContain(fixture.edgeEvLink);
        } finally {
          choices.close();
        }
      });
    },
  );

  it.each(["waits", "denied", "held"] as const)(
    "does not let %s site edge evidence turn known: false into known: true",
    (state) => {
      buildHardlyShownTwin(state, { withResume: false });
      read((db) => {
        expect(hardlyShown(db, readHardlyShown(home)).known).toBe(false);
        const choices = openChoices(home);
        try {
          expect(othersHardlyShown(db, readHardlyShown(home), { seen: seenLimit(db, choices), words: true, clients: [], scrub: (t) => t }).known).toBe(false);
        } finally {
          choices.close();
        }
      });
    },
  );

  it("never exposes set-aside edge evidence in hardlyShown or othersHardlyShown", () => {
    const fixture = buildHardlyShownTwin("yes", { setAside: true });
    read((db) => {
      const owner = hardlyShown(db, readHardlyShown(home));
      expect(owner.publicSources.map((s) => s.link)).not.toContain(fixture.edgeEvLink);
      const ownerSkill = owner.skills.find((s) => s.name === "Ledgerline")!;
      expect(ownerSkill.shownIn).toEqual([]);
      expect(ownerSkill.moments.map((m) => m.link)).not.toContain(fixture.edgeEvLink);

      const choices = openChoices(home);
      try {
        const seen = seenLimit(db, choices);
        expect(seen(fixture.edgeEvLink)).toBe("private");
        const others = othersHardlyShown(db, readHardlyShown(home), { seen, words: true, clients: [], scrub: (t) => t });
        const othersSkill = others.skills.find((s) => s.name === "Ledgerline")!;
        expect(othersSkill.shownIn).toEqual([]);
        expect(othersSkill.moments.map((m) => m.link)).not.toContain(fixture.edgeEvLink);
      } finally {
        choices.close();
      }
    });
  });

  it.each(["yes", "gigradar", "taken_in"] as const)(
    "hides %s edge evidence in othersHardlyShown when employer Moorhen Press is private",
    (state) => {
      const fixture = buildHardlyShownTwin(state, { employerName: "Moorhen Press" });
      read((db) => {
        const choices = openChoices(home);
        try {
          chooseSeen(db, choices, `sosia:fact/${fixture.employerId}`, "private");
          const seen = seenLimit(db, choices);
          expect(seen(fixture.edgeEvLink)).toBe("private");
          const others = othersHardlyShown(db, readHardlyShown(home), { seen, words: true, clients: [], scrub: (t) => t });
          const othersSkill = others.skills.find((s) => s.name === "Ledgerline")!;
          expect(othersSkill).toBeDefined();
          expect(othersSkill.shownIn).toEqual([]);
          expect(othersSkill.moments.map((m) => m.link)).not.toContain(fixture.edgeEvLink);
          expect(JSON.stringify(others)).not.toContain(fixture.edgeEvLink);
          expect(JSON.stringify(others)).not.toContain("Moorhen Press");
        } finally {
          choices.close();
        }
      });
    },
  );

  it("marks taken_in edge evidence moments with takenIn: true while keeping yes/gigradar plain", () => {
    for (const state of ["yes", "gigradar", "taken_in"] as const) {
      fs.rmSync(home, { recursive: true, force: true });
      const fixture = buildHardlyShownTwin(state);
      read((db) => {
        const owner = hardlyShown(db, readHardlyShown(home));
        const ownerMoment = owner.skills.find((s) => s.name === "Ledgerline")!.moments.find((m) => m.link === fixture.edgeEvLink);
        expect(ownerMoment).toBeDefined();
        if (state === "taken_in") expect(ownerMoment!.takenIn).toBe(true);
        else expect("takenIn" in ownerMoment!).toBe(false);

        const choices = openChoices(home);
        try {
          const others = othersHardlyShown(db, readHardlyShown(home), { seen: seenLimit(db, choices), words: true, clients: [], scrub: (t) => t });
          const othersSkill = others.skills.find((s) => s.name === "Ledgerline")!;
          expect(othersSkill.shownIn).toContain("site");
          const othersMoment = othersSkill.moments.find((m) => m.link === fixture.edgeEvLink);
          expect(othersMoment).toBeDefined();
          if (state === "taken_in") expect(othersMoment!.takenIn).toBe(true);
          else expect("takenIn" in othersMoment!).toBe(false);
        } finally {
          choices.close();
        }
      });
    }
  });

  it("enforces edge-state and private-employer gates over MCP twin_hardly_shown", async () => {
    const callTool = async (opts: Parameters<typeof buildServer>[2]) => {
      const [a, b] = InMemoryTransport.createLinkedPair();
      const client = new Client({ name: "rt53-hardly-test", version: "0" });
      await Promise.all([buildServer(home, undefined, opts).connect(a), client.connect(b)]);
      try {
        const res = (await client.callTool({ name: "twin_hardly_shown", arguments: {} })) as { content: Array<{ text: string }> };
        return JSON.parse(res.content[0]!.text);
      } finally {
        await client.close();
      }
    };

    const waiting = buildHardlyShownTwin("waits");
    const ownerWait = await callTool({});
    expect(JSON.stringify(ownerWait)).not.toContain(waiting.edgeEvLink);
    const othersWait = await callTool({ forOthers: true });
    expect(JSON.stringify(othersWait)).not.toContain(waiting.edgeEvLink);
    expect(othersWait.skills.find((s: { name: string }) => s.name === "Ledgerline").shownIn).toEqual([]);

    fs.rmSync(home, { recursive: true, force: true });
    const privateEmployer = buildHardlyShownTwin("yes", { employerName: "Moorhen Press" });
    read((db) => {
      const choices = openChoices(home);
      try {
        chooseSeen(db, choices, `sosia:fact/${privateEmployer.employerId}`, "private");
      } finally {
        choices.close();
      }
    });
    const othersPrivate = await callTool({ forOthers: true });
    expect(JSON.stringify(othersPrivate)).not.toContain(privateEmployer.edgeEvLink);
    expect(othersPrivate.skills.find((s: { name: string }) => s.name === "Ledgerline").shownIn).toEqual([]);
  });
});
