// A tie's no and forget; a fact with its ties (rt-47).
// Every person, firm, product and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeBackup } from "../backup.ts";
import { openChoices } from "../choices.ts";
import { chooseSeen } from "../for-others.ts";
import { forget, type ForgetProgress } from "../forget.ts";
import { plan as planForget } from "../forget-twin.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { makeCopy, planCopy, publicPath } from "../public-copy.ts";
import {
  accept,
  acceptTie,
  addDocument,
  DecisionError,
  listSuggestions,
  refusalIndex,
  refuse,
  sayNoToFact,
  sayNoToTie,
  suggest,
  takeBack,
  write,
  type SuggestionRow,
} from "../record.ts";
import { edgeShown, stateOf } from "../state.ts";
import { refusedTie } from "../suggestion-refusals.ts";
import { TieSchema, type Tie } from "../ties.ts";
import { find } from "../twin.ts";
import { slower } from "./at-rest.ts";

let root: string;
let home: string;

const T0 = "2026-07-01T10:00:00.000Z";
const T1 = "2026-07-02T10:00:00.000Z";
const T2 = "2026-07-03T10:00:00.000Z";
const T3 = "2026-07-04T10:00:00.000Z";
const T4 = "2026-07-05T10:00:00.000Z";

function read<T>(work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function everyFile(dir: string, prefix = ""): Array<[string, Buffer]> {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return everyFile(full, rel);
    return entry.isFile() ? [[rel, fs.readFileSync(full)] as [string, Buffer]] : [];
  });
}

const holding = (dir: string, word: string): string[] =>
  everyFile(dir)
    .filter(([, bytes]) => bytes.includes(word))
    .map(([rel]) => rel);

function makeCareer(opts: { from?: string; secondStay?: string } = {}): {
  employerId: number;
  otherEmployerId: number;
  roleId: number;
  secondRoleId?: number;
  otherRoleId: number;
  skillId: number;
  secondSkillId: number;
} {
  return write(home, (db) => {
    const on = { db, now: T0 };
    const employer = upsertCareerNode(
      { kind: "employer", name: "Gullwing Ferries", attributes: { aliases: ["Gullwing"] }, confirmationState: "owner_confirmed" },
      on,
    );
    const otherEmployer = upsertCareerNode({ kind: "employer", name: "Moorhen Press", confirmationState: "owner_confirmed" }, on);
    const role = upsertCareerNode(
      {
        kind: "role",
        name: "Systems developer",
        identityKey: opts.from ? `role:systems-dev-${opts.from}` : "role:systems-dev",
        validFrom: opts.from ?? "2009",
        attributes: { suggestionEmployer: "Gullwing Ferries", suggestionEmployerId: employer.id },
        confirmationState: "owner_confirmed",
      },
      on,
    );
    linkCareerNodes({ fromId: role.id, toId: employer.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);

    let secondRoleId: number | undefined;
    if (opts.secondStay) {
      const role2 = upsertCareerNode(
        {
          kind: "role",
          name: "Systems developer",
          identityKey: `role:systems-dev-${opts.secondStay}`,
          validFrom: opts.secondStay,
          attributes: { suggestionEmployer: "Gullwing Ferries", suggestionEmployerId: employer.id },
          confirmationState: "owner_confirmed",
        },
        on,
      );
      linkCareerNodes({ fromId: role2.id, toId: employer.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);
      secondRoleId = role2.id;
    }

    const otherRole = upsertCareerNode(
      {
        kind: "role",
        name: "Senior developer",
        identityKey: "role:senior-dev-2012",
        validFrom: "2012",
        attributes: { suggestionEmployer: "Moorhen Press", suggestionEmployerId: otherEmployer.id },
        confirmationState: "owner_confirmed",
      },
      on,
    );
    linkCareerNodes({ fromId: otherRole.id, toId: otherEmployer.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);

    const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "owner_confirmed" }, on);
    const secondSkill = upsertCareerNode({ kind: "skill", name: "Brasscompass", confirmationState: "owner_confirmed" }, on);
    return {
      employerId: employer.id,
      otherEmployerId: otherEmployer.id,
      roleId: role.id,
      ...(secondRoleId !== undefined ? { secondRoleId } : {}),
      otherRoleId: otherRole.id,
      skillId: skill.id,
      secondSkillId: secondSkill.id,
    };
  });
}

const RESUME_A = [
  "Marlo Finch",
  "",
  "Systems developer, Gullwing Ferries (2009 - 2012)",
  "- Built fare schedules and ferry logs with Ledgerline.",
  "- Maintained berth charts in Brasscompass.",
].join("\n");

const RESUME_B = [
  "Marlo Finch — Career Summary",
  "",
  "Systems developer, Gullwing Ferries (2009 - 2012)",
  "- Operated docking schedules using Ledgerline.",
  "",
  "Senior developer, Moorhen Press (2012 - 2016)",
  "- Built edition queues with Ledgerline.",
].join("\n");

const TWO_STAYS_PAPER = [
  "Marlo Finch",
  "",
  "Systems developer, Gullwing Ferries (2009 - 2011)",
  "- Built fare schedules with Ledgerline.",
  "",
  "Systems developer, Gullwing Ferries (2014 - 2016)",
  "- Rebuilt berth dispatch in Ledgerline.",
].join("\n");

const TIE_NO_START: Tie = TieSchema.parse({
  do: "tie",
  kind: "skill",
  name: "Ledgerline",
  to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" },
});

const TIE_2009: Tie = TieSchema.parse({
  do: "tie",
  kind: "skill",
  name: "Ledgerline",
  to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" },
});

const TIE_2014: Tie = TieSchema.parse({
  do: "tie",
  kind: "skill",
  name: "Ledgerline",
  to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2014" },
});

const TIE_SENIOR: Tie = TieSchema.parse({
  do: "tie",
  kind: "skill",
  name: "Ledgerline",
  to: { kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2012" },
});

const TIE_BRASS_2009: Tie = TieSchema.parse({
  do: "tie",
  kind: "skill",
  name: "Brasscompass",
  to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" },
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-tie-no-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Finch"]));
  db.close();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("tie refusals (refusalIndex.ties, refusedTie, refuse, sayNoToTie)", () => {
  it("given a no to Ledgerline at Systems developer, returns 'seen' from a second paper and touches neither end", () => {
    const { roleId, skillId } = makeCareer();
    const doc1 = addDocument(home, { name: "paper-1.txt", text: RESUME_A }, { now: T0 });
    const doc2 = addDocument(home, { name: "paper-2.txt", text: RESUME_B }, { now: T0 });

    expect(
      suggest(home, { source: `${doc1.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 }),
    ).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);

    const nodesBefore = read((db) =>
      db.prepare("SELECT * FROM career_nodes WHERE id IN (?, ?) ORDER BY id").all(roleId, skillId),
    );
    refuse(home, [tieId], { now: T1 });

    // Neither end was touched, and refusalIndex keeps ties apart from found.
    read((db) => {
      const nodesAfter = db.prepare("SELECT * FROM career_nodes WHERE id IN (?, ?) ORDER BY id").all(roleId, skillId);
      expect(nodesAfter).toStrictEqual(nodesBefore);

      const idx = refusalIndex(db);
      expect(idx.ties).toHaveLength(1);
      expect(idx.ties[0]).toMatchObject({ tie: TIE_2009, at: T1, source: `${doc1.link}#line=4` });
      expect(idx.found.some((r) => r.change.do === "tie" || r.target === `node:${skillId}` || r.target === `node:${roleId}`)).toBe(false);
      expect(refusedTie(TIE_2009, idx)).toBe(true);
    });

    // A second paper saying the same pair gets "seen".
    expect(
      suggest(home, { source: `${doc2.link}#line=4`, change: TIE_2009, passage: "- Operated docking schedules using Ledgerline." }, { now: T2 }),
    ).toBe("seen");

    // Suggesting the skill fact itself is NOT blocked because the tie refusal stayed out of `found`.
    expect(
      suggest(
        home,
        { source: `${doc2.link}#line=4`, change: { do: "fact", kind: "skill", name: "Ledgerline" }, passage: "- Operated docking schedules using Ledgerline." },
        { now: T2 },
      ),
    ).toBe("added");
  });

  it("given that no, when a paper says Ledgerline at Senior developer, returns 'added'", () => {
    makeCareer();
    const doc1 = addDocument(home, { name: "paper-1.txt", text: RESUME_A }, { now: T0 });
    const doc2 = addDocument(home, { name: "paper-2.txt", text: RESUME_B }, { now: T0 });

    expect(
      suggest(home, { source: `${doc1.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 }),
    ).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    refuse(home, [tieId], { now: T1 });

    expect(read((db) => refusedTie(TIE_SENIOR, refusalIndex(db)))).toBe(false);
    expect(
      suggest(home, { source: `${doc2.link}#line=7`, change: TIE_SENIOR, passage: "- Built edition queues with Ledgerline." }, { now: T2 }),
    ).toBe("added");
  });

  it("given a no to a tie without a start on a title held twice, returns 'seen' for both 2009 and 2014 via sameTie (D82)", () => {
    makeCareer({ from: "2009", secondStay: "2014" });
    const doc1 = addDocument(home, { name: "paper-undated.txt", text: RESUME_A }, { now: T0 });
    const doc2 = addDocument(home, { name: "paper-two-stays.txt", text: TWO_STAYS_PAPER }, { now: T0 });

    expect(
      suggest(home, { source: `${doc1.link}#line=4`, change: TIE_NO_START, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 }),
    ).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    refuse(home, [tieId], { now: T1 });

    read((db) => {
      const idx = refusalIndex(db);
      expect(refusedTie(TIE_2009, idx)).toBe(true);
      expect(refusedTie(TIE_2014, idx)).toBe(true);
      // Employer alias also matches via sameTie.
      const aliased = TieSchema.parse({
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "role", name: "Systems developer", employer: "Gullwing", from: "2014" },
      });
      expect(refusedTie(aliased, idx)).toBe(true);
    });

    expect(
      suggest(home, { source: `${doc2.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules with Ledgerline." }, { now: T2 }),
    ).toBe("seen");
    expect(
      suggest(home, { source: `${doc2.link}#line=7`, change: TIE_2014, passage: "- Rebuilt berth dispatch in Ledgerline." }, { now: T2 }),
    ).toBe("seen");
  });

  it("given a no to only the 2009 stay, returns 'seen' for 2009 and 'added' for 2014", () => {
    makeCareer({ from: "2009", secondStay: "2014" });
    const doc1 = addDocument(home, { name: "paper-1.txt", text: RESUME_A }, { now: T0 });
    const doc2 = addDocument(home, { name: "paper-2.txt", text: TWO_STAYS_PAPER }, { now: T0 });

    expect(
      suggest(home, { source: `${doc1.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 }),
    ).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    refuse(home, [tieId], { now: T1 });

    expect(
      suggest(home, { source: `${doc2.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules with Ledgerline." }, { now: T2 }),
    ).toBe("seen");
    expect(
      suggest(home, { source: `${doc2.link}#line=7`, change: TIE_2014, passage: "- Rebuilt berth dispatch in Ledgerline." }, { now: T2 }),
    ).toBe("added");
  });

  it("given a refused employer (suggested or on file), returns 'seen' for a new tie at it (direct or via a role there)", () => {
    const doc1 = addDocument(
      home,
      {
        name: "paper-emp-1.txt",
        text: "Worked at Quarry Rail.\nSystems developer, Quarry Rail (2010 - 2012)\n- Built timetables with Ledgerline at Quarry Rail.",
      },
      { now: T0 },
    );
    // 1. Refused waiting employer suggestion
    expect(
      suggest(home, { source: `${doc1.link}#line=1`, change: { do: "fact", kind: "employer", name: "Quarry Rail" }, passage: "Worked at Quarry Rail." }, { now: T0 }),
    ).toBe("added");
    const empSugId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    refuse(home, [empSugId], { now: T1 });

    const directTie = TieSchema.parse({ do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "employer", name: "Quarry Rail" } });
    const roleAtRefusedEmp = TieSchema.parse({
      do: "tie",
      kind: "skill",
      name: "Ledgerline",
      to: { kind: "role", name: "Systems developer", employer: "Quarry Rail", from: "2010" },
    });
    expect(suggest(home, { source: `${doc1.link}#line=3`, change: directTie, passage: "- Built timetables with Ledgerline at Quarry Rail." }, { now: T2 })).toBe("seen");
    expect(suggest(home, { source: `${doc1.link}#line=3`, change: roleAtRefusedEmp, passage: "- Built timetables with Ledgerline at Quarry Rail." }, { now: T2 })).toBe("seen");

    // 2. Withdrawn employer fact on file (via sayNoToFact)
    const waitingEmpId = write(home, (db) =>
      upsertCareerNode({ kind: "employer", name: "Saltmarsh Docks", attributes: { aliases: ["Saltmarsh"] } }, { db, now: T0 }).id,
    );
    sayNoToFact(home, waitingEmpId, { now: T1 });
    const doc2 = addDocument(
      home,
      {
        name: "paper-emp-2.txt",
        text: "Systems developer, Saltmarsh Docks (2015 - 2017)\n- Shipped crane alerts with Ledgerline at Saltmarsh.",
      },
      { now: T0 },
    );
    const directWithdrawn = TieSchema.parse({ do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "employer", name: "Saltmarsh" } });
    const roleWithdrawn = TieSchema.parse({
      do: "tie",
      kind: "skill",
      name: "Ledgerline",
      to: { kind: "role", name: "Systems developer", employer: "Saltmarsh Docks", from: "2015" },
    });
    expect(suggest(home, { source: `${doc2.link}#line=2`, change: directWithdrawn, passage: "- Shipped crane alerts with Ledgerline at Saltmarsh." }, { now: T2 })).toBe("seen");
    expect(suggest(home, { source: `${doc2.link}#line=2`, change: roleWithdrawn, passage: "- Shipped crane alerts with Ledgerline at Saltmarsh." }, { now: T2 })).toBe("seen");
  });

  it("sayNoToTie withdraws an existing tie edge, hides it from readers and find, touches neither end, and blocks re-suggesting", () => {
    const { roleId, skillId } = makeCareer();
    const doc1 = addDocument(home, { name: "paper-1.txt", text: RESUME_A }, { now: T0 });
    const doc2 = addDocument(home, { name: "paper-2.txt", text: RESUME_B }, { now: T0 });

    expect(
      suggest(home, { source: `${doc1.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 }),
    ).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    const link = accept(home, [tieId], { now: T1 })[0]!.link;
    const edgeId = Number(link.slice("sosia:edge/".length));

    const nodesBefore = read((db) => db.prepare("SELECT * FROM career_nodes WHERE id IN (?, ?) ORDER BY id").all(roleId, skillId));
    expect(read((db) => find(db, "ferry logs").length)).toBeGreaterThan(0);

    sayNoToTie(home, edgeId, { now: T2 });

    // Edge is withdrawn, neither end is touched, edge evidence leaves find_index, stateOf is denied, edgeShown is false.
    read((db) => {
      expect(db.prepare("SELECT * FROM career_nodes WHERE id IN (?, ?) ORDER BY id").all(roleId, skillId)).toStrictEqual(nodesBefore);
      const edge = db.prepare("SELECT invalidated_at FROM career_edges WHERE id = ?").get(edgeId) as { invalidated_at: string | null };
      expect(edge.invalidated_at).toBe(T2);
      expect(stateOf(db, { edgeId })).toEqual({ state: "denied", takenIn: false });
      expect(edgeShown(db, edgeId, "owner")).toBe(false);
      expect(find(db, "ferry logs")).toEqual([]);
      expect(refusedTie(TIE_2009, refusalIndex(db))).toBe(true);
    });

    // Re-suggesting from a second paper returns "seen".
    expect(
      suggest(home, { source: `${doc2.link}#line=4`, change: TIE_2009, passage: "- Operated docking schedules using Ledgerline." }, { now: T3 }),
    ).toBe("seen");

    // Saying no again or to a nonexistent edge throws DecisionError.
    expect(() => sayNoToTie(home, edgeId, { now: T3 })).toThrow(DecisionError);
    expect(() => sayNoToTie(home, 999999, { now: T3 })).toThrow(DecisionError);
  });

  it("sayNoToTie rejects non-tie edges (role_at, project->employer part_of, in_domain, achieved) with DecisionError('decided')", () => {
    const { employerId, roleId } = makeCareer();
    const { roleAtId, partOfEmpId, inDomainId, achievedId } = write(home, (db) => {
      const on = { db, now: T0 };
      const roleAt = db
        .prepare("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'role_at'")
        .get(roleId, employerId) as { id: number };
      const project = upsertCareerNode({ kind: "project", name: "Harbor Timetable", confirmationState: "owner_confirmed" }, on);
      const domain = upsertCareerNode({ kind: "domain", name: "Maritime Logistics", confirmationState: "owner_confirmed" }, on);
      const outcome = upsertCareerNode({ kind: "outcome", name: "Cut boarding time in half", confirmationState: "owner_confirmed" }, on);
      const partOfEmp = linkCareerNodes({ fromId: project.id, toId: employerId, relation: "part_of", confirmationState: "owner_confirmed" }, on);
      const inDomain = linkCareerNodes({ fromId: roleId, toId: domain.id, relation: "in_domain", confirmationState: "owner_confirmed" }, on);
      const achieved = linkCareerNodes({ fromId: roleId, toId: outcome.id, relation: "achieved", confirmationState: "owner_confirmed" }, on);
      return { roleAtId: Number(roleAt.id), partOfEmpId: partOfEmp.id, inDomainId: inDomain.id, achievedId: achieved.id };
    });

    for (const nonTieId of [roleAtId, partOfEmpId, inDomainId, achievedId]) {
      let caught: unknown;
      try {
        sayNoToTie(home, nonTieId, { now: T1 });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(DecisionError);
      expect((caught as DecisionError).code).toBe("decided");
    }

    read((db) => {
      const rows = db
        .prepare("SELECT id, invalidated_at FROM career_edges WHERE id IN (?, ?, ?, ?)")
        .all(roleAtId, partOfEmpId, inDomainId, achievedId) as Array<{ id: number; invalidated_at: string | null }>;
      expect(rows).toHaveLength(4);
      expect(rows.every((row) => row.invalidated_at === null)).toBe(true);
    });
  });

  it("refusing a merged waiting tie with complementary partial sources does not widen across other stays or employers", () => {
    makeCareer({ from: "2009", secondStay: "2014" });
    const mergedPaper = addDocument(
      home,
      {
        name: "merged-partial.txt",
        text: [
          "Systems developer, Gullwing Ferries (2009 - 2011)",
          "- Built fare schedules in Ledgerline.",
          "- Tuned harbor queues with Ledgerline.",
        ].join("\n"),
      },
      { now: T0 },
    );
    const otherPaper = addDocument(
      home,
      {
        name: "other-stays.txt",
        text: [
          "Systems developer, Gullwing Ferries (2009 - 2011)",
          "- Maintained boarding alerts in Ledgerline.",
          "",
          "Systems developer, Gullwing Ferries (2014 - 2016)",
          "- Rebuilt berth dispatch in Ledgerline.",
          "",
          "Systems developer, Moorhen Press (2009 - 2011)",
          "- Shipped press schedules in Ledgerline.",
        ].join("\n"),
      },
      { now: T0 },
    );

    const partialEmployer = TieSchema.parse({
      do: "tie",
      kind: "skill",
      name: "Ledgerline",
      to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" },
    });
    const partialStart = TieSchema.parse({
      do: "tie",
      kind: "skill",
      name: "Ledgerline",
      to: { kind: "role", name: "Systems developer", from: "2009" },
    });
    expect(suggest(home, { source: `${mergedPaper.link}#line=2`, change: partialEmployer, passage: "- Built fare schedules in Ledgerline." }, { now: T0 })).toBe("added");
    expect(suggest(home, { source: `${mergedPaper.link}#line=3`, change: partialStart, passage: "- Tuned harbor queues with Ledgerline." }, { now: T0 })).toBe("seen");

    const waiting = read((db) => listSuggestions(db, "waiting"));
    expect(waiting).toHaveLength(1);
    expect(waiting[0]!.change).toEqual(TIE_2009);
    expect(waiting[0]!.sources).toHaveLength(2);

    refuse(home, [waiting[0]!.id], { now: T1 });

    const tieOtherEmployer = TieSchema.parse({
      do: "tie",
      kind: "skill",
      name: "Ledgerline",
      to: { kind: "role", name: "Systems developer", employer: "Moorhen Press", from: "2009" },
    });

    read((db) => {
      const idx = refusalIndex(db);
      expect(refusedTie(TIE_2009, idx)).toBe(true);
      expect(refusedTie(TIE_2014, idx)).toBe(false);
      expect(refusedTie(tieOtherEmployer, idx)).toBe(false);
    });

    expect(suggest(home, { source: `${otherPaper.link}#line=2`, change: TIE_2009, passage: "- Maintained boarding alerts in Ledgerline." }, { now: T2 })).toBe("seen");
    expect(suggest(home, { source: `${otherPaper.link}#line=5`, change: TIE_2014, passage: "- Rebuilt berth dispatch in Ledgerline." }, { now: T2 })).toBe("added");
    expect(suggest(home, { source: `${otherPaper.link}#line=8`, change: tieOtherEmployer, passage: "- Shipped press schedules in Ledgerline." }, { now: T2 })).toBe("added");
  });
});

describe("forgetting a tie's paper (edgesGone and weakerEdges)", () => {
  it("given a yes to a tie, when its only paper is forgotten, then the edge is gone", () => {
    makeCareer();
    const marker = "zqxj7412k";
    const text = `Systems developer, Gullwing Ferries (2009 - 2012)\n- Built ${marker} schedules with Ledgerline.`;
    const doc = addDocument(home, { name: "only-paper.txt", text }, { now: T0 });
    const passage = `- Built ${marker} schedules with Ledgerline.`;

    expect(suggest(home, { source: `${doc.link}#line=2`, change: TIE_2009, passage }, { now: T0 })).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    const link = accept(home, [tieId], { now: T1 })[0]!.link;
    const edgeId = Number(link.slice("sosia:edge/".length));

    forget(home, doc.link, { now: T2 });

    read((db) => {
      expect(db.prepare("SELECT * FROM career_edges WHERE id = ?").get(edgeId)).toBeUndefined();
      expect(db.prepare("SELECT * FROM career_evidence WHERE target = ?").all(`edge:${edgeId}`)).toEqual([]);
      expect(db.prepare("SELECT * FROM piece_origin WHERE piece = ?").get(link)).toBeUndefined();
    });
    expect(holding(home, marker)).toEqual([]);
  });

  it("given a tie from two papers, stays owner_confirmed while owner evidence survives, else drops to proposed via weakerEdges", () => {
    // Sub-case A: both papers accepted by owner -> forgetting paper 1 leaves paper 2's owner evidence -> edge stays owner_confirmed.
    makeCareer();
    const doc1 = addDocument(home, { name: "tie-paper-1.txt", text: RESUME_A }, { now: T0 });
    const doc2 = addDocument(home, { name: "tie-paper-2.txt", text: RESUME_B }, { now: T0 });

    expect(
      suggest(home, { source: `${doc1.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 }),
    ).toBe("added");
    expect(
      suggest(home, { source: `${doc2.link}#line=4`, change: TIE_2009, passage: "- Operated docking schedules using Ledgerline." }, { now: T0 }),
    ).toBe("added");
    const [s1, s2] = read((db) => listSuggestions(db, "waiting").map((s) => s.id)) as [number, number];
    const link = accept(home, [s1], { now: T1 })[0]!.link;
    accept(home, [s2], { now: T2 });
    const edgeId = Number(link.slice("sosia:edge/".length));

    read((db) => {
      const hash1 = (db.prepare("SELECT hash FROM documents WHERE id = ?").get(doc1.id) as { hash: string }).hash;
      const p = planForget(db, new Set([hash1]));
      expect(p.edgesGone).not.toContain(edgeId);
      expect(p.weakerEdges).not.toContain(edgeId);
    });

    forget(home, doc1.link, { now: T3 });
    read((db) => {
      const edge = db.prepare("SELECT confirmation_state FROM career_edges WHERE id = ?").get(edgeId) as { confirmation_state: string } | undefined;
      expect(edge).toEqual({ confirmation_state: "owner_confirmed" });
    });

    // Sub-case B: paper 1 accepted by owner, paper 2 accepted automatically (non-owner evidence) -> forgetting paper 1 drops edge to proposed.
    const doc3 = addDocument(
      home,
      { name: "tie-paper-3.txt", text: "Systems developer, Gullwing Ferries (2009 - 2012)\n- Built berth charts in Brasscompass." },
      { now: T0 },
    );
    const doc4 = addDocument(
      home,
      { name: "tie-paper-4.txt", text: "Systems developer, Gullwing Ferries (2009 - 2012)\n- Tuned tidal charts with Brasscompass." },
      { now: T0 },
    );
    expect(
      suggest(home, { source: `${doc3.link}#line=2`, change: TIE_BRASS_2009, passage: "- Built berth charts in Brasscompass." }, { now: T0 }),
    ).toBe("added");
    expect(
      suggest(home, { source: `${doc4.link}#line=2`, change: TIE_BRASS_2009, passage: "- Tuned tidal charts with Brasscompass." }, { now: T0 }),
    ).toBe("added");
    const [b1, b2] = read((db) => listSuggestions(db, "waiting").map((s) => s.id)) as [number, number];
    const brassLink = accept(home, [b1], { now: T1 })[0]!.link;
    const brassEdgeId = Number(brassLink.slice("sosia:edge/".length));
    write(home, (db) => {
      const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(b2) as SuggestionRow;
      acceptTie(db, row, TIE_BRASS_2009, T2, "auto");
    });

    read((db) => {
      const hash3 = (db.prepare("SELECT hash FROM documents WHERE id = ?").get(doc3.id) as { hash: string }).hash;
      const p = planForget(db, new Set([hash3]));
      expect(p.edgesGone).not.toContain(brassEdgeId);
      expect(p.weakerEdges).toContain(brassEdgeId);
    });

    forget(home, doc3.link, { now: T3 });
    read((db) => {
      const edge = db.prepare("SELECT confirmation_state FROM career_edges WHERE id = ?").get(brassEdgeId) as { confirmation_state: string } | undefined;
      expect(edge).toEqual({ confirmation_state: "proposed" });
      const ev = db.prepare("SELECT source, owner_confirmed FROM career_evidence WHERE target = ?").all(`edge:${brassEdgeId}`) as Array<{
        source: string;
        owner_confirmed: number;
      }>;
      expect(ev).toEqual([{ source: `${doc4.link}#line=2`, owner_confirmed: 0 }]);
    });
  });

  it("purges FTS5 tombstones from twin.db and backups even when sayNoToTie already removed find_index rows", async () => {
    makeCareer();
    const marker = "zqxj8811secret";
    const text = `Systems developer, Gullwing Ferries (2009 - 2012)\n- Built ${marker} dispatch tables with Ledgerline.`;
    const doc = addDocument(home, { name: "tombstone-paper.txt", text }, { now: T0 });
    const passage = `- Built ${marker} dispatch tables with Ledgerline.`;

    expect(suggest(home, { source: `${doc.link}#line=2`, change: TIE_2009, passage }, { now: T0 })).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    const link = accept(home, [tieId], { now: T1 })[0]!.link;
    const edgeId = Number(link.slice("sosia:edge/".length));

    // sayNoToTie deletes the find_index row without running FTS5 'optimize', leaving marker bytes in find_index_data segments.
    sayNoToTie(home, edgeId, { now: T2 });
    await makeBackup({ home, to: path.join(home, "backups", "after-say-no.sosia") });

    forget(home, doc.link, { now: T3 });

    expect(fs.readFileSync(twinDbPath(home)).includes(marker)).toBe(false);
    expect(holding(home, marker)).toEqual([]);
  });

  it("omits already-proposed and dangling edge targets from Plan.weakerEdges", () => {
    const { roleId, skillId } = makeCareer();
    const doc1 = addDocument(home, { name: "prop-1.txt", text: "Built route tables with Ledgerline." }, { now: T0 });
    const doc2 = addDocument(home, { name: "prop-2.txt", text: "Maintained dock logs with Ledgerline." }, { now: T0 });
    const proposedEdgeId = write(home, (db) => {
      const edge = linkCareerNodes({ fromId: roleId, toId: skillId, relation: "uses_skill", confirmationState: "proposed" }, { db, now: T0 });
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${doc1.link}#line=1`, passage: "Built route tables with Ledgerline.", ownerConfirmed: true }, { db, now: T0 });
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${doc2.link}#line=1`, passage: "Maintained dock logs with Ledgerline.", ownerConfirmed: false }, { db, now: T0 });
      // Also add evidence pointing at a dangling edge id (no row in career_edges).
      db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, owner_confirmed, created_at) VALUES (?, 'document', ?, ?, 1, ?)").run(
        "edge:999999",
        `${doc1.link}#line=1`,
        "Built route tables with Ledgerline.",
        T0,
      );
      db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, owner_confirmed, created_at) VALUES (?, 'document', ?, ?, 0, ?)").run(
        "edge:999999",
        `${doc2.link}#line=1`,
        "Maintained dock logs with Ledgerline.",
        T0,
      );
      return edge.id;
    });

    read((db) => {
      const hash1 = (db.prepare("SELECT hash FROM documents WHERE id = ?").get(doc1.id) as { hash: string }).hash;
      const p = planForget(db, new Set([hash1]));
      expect(p.weakerEdges).not.toContain(proposedEdgeId);
      expect(p.weakerEdges).not.toContain(999999);
    });
  });

  it("still scrubs every backup and shrinks public.db when onProgress throws", async () => {
    const marker = "zqxj8822prog";
    const doc = addDocument(home, { name: "progress-throw.txt", text: `Built ${marker} schedules in Ledgerline.` }, { now: T0 });
    expect(
      suggest(
        home,
        { source: `${doc.link}#line=1`, change: { do: "fact", kind: "skill", name: "Ledgerline" }, passage: `Built ${marker} schedules in Ledgerline.` },
        { now: T0 },
      ),
    ).toBe("added");
    const sugId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    accept(home, [sugId], { now: T1 });

    // Create two backups while twin.db holds the marker.
    await makeBackup({ home, to: path.join(home, "backups", "one.sosia") });
    await makeBackup({ home, to: path.join(home, "backups", "two.sosia") });

    // Mark the document's evidence public and write public.db so shrinkCopy() must also run after the backup loop.
    const evLink = read((db) => {
      const row = db.prepare("SELECT id FROM career_evidence WHERE source = ?").get(`${doc.link}#line=1`) as { id: number };
      return `sosia:evidence/${row.id}`;
    });
    const db = openTwin(home);
    const choices = openChoices(home);
    try {
      chooseSeen(db, choices, evLink, "public");
    } finally {
      choices.close();
      db.close();
    }
    const copyPlan = planCopy(home);
    makeCopy(home, { yes: copyPlan.print, now: T1 });
    expect(fs.readFileSync(publicPath(home)).includes(marker)).toBe(true);
    expect(holding(home, marker).length).toBeGreaterThanOrEqual(4);

    let calls = 0;
    const goes = forget(home, doc.link, {
      now: T2,
      onProgress: () => {
        calls += 1;
        throw new Error("progress listener disconnected");
      },
    });
    expect(goes.backups).toBe(2);
    expect(calls).toBe(2);
    expect(fs.readFileSync(publicPath(home)).includes(marker)).toBe(false);
    expect(holding(home, marker)).toEqual([]);
  });
});

describe("taking back a fact with its ties (D35, D81)", () => {
  it("given a role made by a yes and three accepted ties on it (plus an extra edge), takes back ties newest-seq first with zero orphan evidence", () => {
    // Seed skills and an unrelated domain node; employer and role will be created by accepting the role suggestion!
    const { domainId } = write(home, (db) => {
      const on = { db, now: T0 };
      upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "owner_confirmed" }, on);
      upsertCareerNode({ kind: "skill", name: "Brasscompass", confirmationState: "owner_confirmed" }, on);
      const domain = upsertCareerNode({ kind: "domain", name: "Maritime Logistics", confirmationState: "owner_confirmed" }, on);
      return { domainId: domain.id };
    });

    const doc1 = addDocument(home, { name: "role-paper-1.txt", text: RESUME_A }, { now: T0 });
    const doc2 = addDocument(home, { name: "role-paper-2.txt", text: RESUME_B }, { now: T0 });

    // Suggest and accept the role (creates the role node with undo.node === null, plus employer edge + madeEmployer)
    expect(
      suggest(
        home,
        {
          source: `${doc1.link}#line=3`,
          change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009", to: "2012" },
          passage: "Systems developer, Gullwing Ferries (2009 - 2012)",
        },
        { now: T0 },
      ),
    ).toBe("added");
    const roleSugId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    const roleLink = accept(home, [roleSugId], { now: T1 })[0]!.link;
    const roleId = Number(roleLink.slice("sosia:fact/".length));

    // Suggest and accept THREE ties on that role:
    // Tie 1 (seq N+1) and Tie 2 (seq N+2) share the SAME edge (role -> Ledgerline), so taking back out of order would fail!
    // Tie 3 (seq N+3) creates a second edge (role -> Brasscompass).
    expect(
      suggest(home, { source: `${doc1.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T1 }),
    ).toBe("added");
    expect(
      suggest(home, { source: `${doc2.link}#line=4`, change: TIE_2009, passage: "- Operated docking schedules using Ledgerline." }, { now: T1 }),
    ).toBe("added");
    expect(
      suggest(home, { source: `${doc1.link}#line=5`, change: TIE_BRASS_2009, passage: "- Maintained berth charts in Brasscompass." }, { now: T1 }),
    ).toBe("added");
    const [tie1Id, tie2Id, tie3Id] = read((db) => listSuggestions(db, "waiting").map((s) => s.id)) as [number, number, number];

    accept(home, [tie1Id], { now: T2 });
    accept(home, [tie2Id], { now: T3 });
    accept(home, [tie3Id], { now: T4 });

    // Also attach a non-tie edge (in_domain) with evidence directly on the role so we verify its evidence is cleaned before DELETE FROM career_nodes.
    const extraEdgeId = write(home, (db) => {
      const edge = linkCareerNodes({ fromId: roleId, toId: domainId, relation: "in_domain", confirmationState: "proposed" }, { db, now: T4 });
      addCareerEvidence(
        { edgeId: edge.id },
        { sourceKind: "document", source: `${doc1.link}#line=3`, passage: "Systems developer, Gullwing Ferries (2009 - 2012)" },
        { db, now: T4 },
      );
      return edge.id;
    });

    // Take back the role in one call!
    takeBack(home, roleSugId);

    read((db) => {
      // Role is gone, and its made employer + role_at edge went through takeBackEmployer.
      expect(db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(roleId)).toBeUndefined();
      expect(db.prepare("SELECT * FROM career_nodes WHERE kind = 'employer'").all()).toEqual([]);
      expect(db.prepare("SELECT * FROM career_edges WHERE from_id = ? OR to_id = ? OR id = ?").all(roleId, roleId, extraEdgeId)).toEqual([]);

      // The role suggestion and all three ties wait again!
      const states = db
        .prepare("SELECT id, state, undo, accepted_by FROM suggestions WHERE id IN (?, ?, ?, ?) ORDER BY id")
        .all(roleSugId, tie1Id, tie2Id, tie3Id) as Array<{ id: number; state: string; undo: string | null; accepted_by: string | null }>;
      expect(states).toEqual([
        { id: roleSugId, state: "waiting", undo: null, accepted_by: null },
        { id: tie1Id, state: "waiting", undo: null, accepted_by: null },
        { id: tie2Id, state: "waiting", undo: null, accepted_by: null },
        { id: tie3Id, state: "waiting", undo: null, accepted_by: null },
      ]);

      // ZERO orphan career_evidence, held_evidence, piece_copy, or edge find_index rows!
      const orphanNodeEv = db
        .prepare("SELECT id FROM career_evidence WHERE target LIKE 'node:%' AND CAST(substr(target, 6) AS INTEGER) NOT IN (SELECT id FROM career_nodes)")
        .all();
      const orphanEdgeEv = db
        .prepare("SELECT id FROM career_evidence WHERE target LIKE 'edge:%' AND CAST(substr(target, 6) AS INTEGER) NOT IN (SELECT id FROM career_edges)")
        .all();
      expect(orphanNodeEv).toEqual([]);
      expect(orphanEdgeEv).toEqual([]);
      expect(db.prepare("SELECT * FROM piece_copy").all()).toEqual([]);
      expect(db.prepare("SELECT * FROM held_evidence WHERE evidence_id NOT IN (SELECT id FROM career_evidence)").all()).toEqual([]);
      expect(
        db
          .prepare("SELECT link FROM find_index WHERE link LIKE 'sosia:evidence/%' AND CAST(substr(link, 16) AS INTEGER) NOT IN (SELECT id FROM career_evidence)")
          .all(),
      ).toEqual([]);
    });
  });

  it("given a role on file before the yes, when that yes is taken back, keeps the role as before and its tie accepted (D81)", () => {
    // Role already exists on file before any suggestion yes (proposed).
    const { roleId, skillId } = write(home, (db) => {
      const on = { db, now: T0 };
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, on);
      const role = upsertCareerNode(
        {
          kind: "role",
          name: "Systems developer",
          validFrom: "2009",
          attributes: { suggestionEmployer: "Gullwing Ferries", suggestionEmployerId: emp.id },
          confirmationState: "proposed",
        },
        on,
      );
      linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at", confirmationState: "proposed" }, on);
      const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "owner_confirmed" }, on);
      return { roleId: role.id, skillId: skill.id };
    });

    const roleBefore = read((db) => db.prepare("SELECT id, name, confirmation_state, valid_from FROM career_nodes WHERE id = ?").get(roleId));
    const doc = addDocument(home, { name: "paper-1.txt", text: RESUME_A }, { now: T0 });

    expect(
      suggest(
        home,
        {
          source: `${doc.link}#line=3`,
          change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009", to: "2012" },
          passage: "Systems developer, Gullwing Ferries (2009 - 2012)",
        },
        { now: T0 },
      ),
    ).toBe("added");
    const roleSugId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    accept(home, [roleSugId], { now: T1 });

    expect(
      suggest(home, { source: `${doc.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T1 }),
    ).toBe("added");
    const tieSugId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    const edgeLink = accept(home, [tieSugId], { now: T2 })[0]!.link;
    const edgeId = Number(edgeLink.slice("sosia:edge/".length));

    // Take back the role's yes: role was already on file (undo.node !== null), so role returns as before and tie stays accepted!
    takeBack(home, roleSugId);

    read((db) => {
      const roleAfter = db.prepare("SELECT id, name, confirmation_state, valid_from FROM career_nodes WHERE id = ?").get(roleId);
      expect(roleAfter).toStrictEqual(roleBefore);

      const tieSug = db.prepare("SELECT state, accepted_by FROM suggestions WHERE id = ?").get(tieSugId);
      expect(tieSug).toEqual({ state: "yes", accepted_by: "owner" });

      const edge = db.prepare("SELECT id, from_id, to_id, confirmation_state, invalidated_at FROM career_edges WHERE id = ?").get(edgeId);
      expect(edge).toEqual({ id: edgeId, from_id: roleId, to_id: skillId, confirmation_state: "owner_confirmed", invalidated_at: null });
    });
  });
});

describe("S7: forgetting one paper with 30,000 waiting rows and three backups", () => {
  it(
    "forgets one paper in at most 5 s, calls onProgress once per backup, and scrubs every byte of the paper",
    async () => {
      const marker = "zqxj9942w";
      const s7Home = path.join(root, "s7-twin");
      fs.mkdirSync(s7Home, { recursive: true });
      const db = createTwin(twinDbPath(s7Home), "own");
      try {
        db.exec("BEGIN");
        const document = db.prepare("INSERT INTO documents (name, hash, text, added_at) VALUES (?, ?, ?, ?)");
        const suggestion = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, ?, ?, ?)");
        const evidence = db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, created_at) VALUES (?, 'document', ?, ?, ?)");
        const index = db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, ?)");
        const skills = Array.from({ length: 1000 }, (_, i) => upsertCareerNode({ kind: "skill", name: `Craft ${i}` }, { db, now: T0 }).id);
        for (const id of skills) index.run(`Craft ${id}`, `sosia:fact/${id}`, "fact");
        for (let d = 1; d <= 100; d += 1) {
          const tag = d === 1 ? marker : `batch${d}`;
          const lines = Array.from({ length: 300 }, (_, i) => `Page ${d} line ${i} tells of the ${tag} kiln, the shelf and the ${i % 7} bowls`);
          const id = document.run(`notes-${d}.txt`, `hash-${d}`, lines.join("\n"), T0).lastInsertRowid;
          lines.forEach((line, i) => {
            const source = `sosia:document/${id}#line=${i + 1}`;
            suggestion.run(source, JSON.stringify({ do: "fact", kind: "skill", name: `Craft ${d} ${i}` }), line, `print-${d}-${i}`, T0);
            if (i < 100) {
              const evId = evidence.run(`node:${skills[(d * 100 + i) % 1000]}`, source, line, T0).lastInsertRowid;
              index.run(line, `sosia:evidence/${evId}`, "evidence");
            }
          });
        }
        const epId = Number(
          db
            .prepare(
              "INSERT INTO episodes (source, external_id, title, body, content_hash, occurred_at, ingested_at, updated_at, metadata) VALUES ('circleback', 'long', 'Long talk', '', 'hash-long', ?, ?, ?, '{}')",
            )
            .run(T0, T0, T0).lastInsertRowid,
        );
        for (let n = 0; n < 20_000; n += 1) index.run(`Turn ${n} about clay and the wheel`, `sosia:recording/${epId}#turn=${n}`, "recording");
        db.exec("COMMIT");
      } finally {
        db.close();
      }

      for (const n of [1, 2, 3]) {
        await makeBackup({ home: s7Home, to: path.join(s7Home, "backups", `made-${n}.sosia`) });
      }

      const progress: ForgetProgress[] = [];
      // The processor's time, as it would be at rest (at-rest.ts). It reads and writes four whole files, and how long the disk
      // makes it wait for other programs is not this code's doing.
      const before = slower("processor"), start = performance.now(), used = process.threadCpuUsage();
      const goes = forget(s7Home, "sosia:document/1", {
        now: T1,
        onProgress: (step) => progress.push(step),
      });
      const clock = (performance.now() - start) / 1000, { user, system } = process.threadCpuUsage(used);
      const took = (user + system) / 1e6 / ((before + slower("processor")) / 2);
      console.log(`S7 (tie-no.test.ts): one source forgotten in ${took.toFixed(2)} s (${clock.toFixed(2)} s on the clock), with 30,000 waiting rows and 3 backups (limit: 5 s)`);

      expect(goes).toMatchObject({ suggestions: 300, evidence: 100, backups: 3 });
      expect(progress).toHaveLength(3);
      expect(progress.map((p) => [p.done, p.total])).toEqual([
        [1, 3],
        [2, 3],
        [3, 3],
      ]);
      expect(took).toBeLessThanOrEqual(5);
      // Every word of the forgotten source is scrubbed from the active twin and all three backups.
      expect(holding(s7Home, marker)).toEqual([]);
    },
    60_000,
  );
});
