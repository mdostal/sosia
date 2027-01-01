// A tie: suggest, yes, take back (rt-46b).
// Every person, firm, product and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { careerCards } from "../career-cards.ts";
import { addCareerEvidence, invalidateCareerEdge, invalidateCareerNode, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { countWaiting, listEvidence, listWaiting } from "../owner.ts";
import {
  accept,
  acceptTie,
  addDocument,
  addTranscript,
  ChangeSchema,
  DecisionError,
  EditedChangeSchema,
  fingerprint,
  holdRecording,
  listSuggestions,
  nameSpeaker,
  releaseRecording,
  sourcesOf,
  suggest,
  takeBack,
  write,
  type SuggestionRow,
} from "../record.ts";
import { apply as applyForget, plan as planForget } from "../forget-twin.ts";
import { listNotesFolder, readTickedNotes } from "../material/notes.ts";
import { waitingGroups } from "../review.ts";
import { factIdentities, sameSuggestionIdentity } from "../suggestion-identity.ts";
import { endOnFile, liveEdge, TieSchema, type Tie } from "../ties.ts";
import { find } from "../twin.ts";

let root: string;
let home: string;

const T0 = "2026-07-01T10:00:00.000Z";
const T1 = "2026-07-02T10:00:00.000Z";
const T2 = "2026-07-03T10:00:00.000Z";

type Row = Record<string, unknown>;

function read<T>(work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

/** Dumps every user table plus find_index rows so any unexpected change or leftover row fails the test. */
function dumpAllTables(): Record<string, Row[]> {
  const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
  try {
    // `undone` intentionally records taken-back owner yeses so passes skip them (rt-67).
    const tables = (
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB 'find_index*' AND name <> 'undone' ORDER BY name")
        .all() as Array<{ name: string }>
    ).map((r) => r.name);
    const out: Record<string, Row[]> = {};
    for (const table of tables) {
      out[table] = (db.prepare(`SELECT * FROM "${table}"`).all() as Row[]).map((r) => ({ ...r }));
    }
    out.find_index = (db.prepare("SELECT link, kind, text FROM find_index ORDER BY link, kind, text").all() as Row[]).map((r) => ({ ...r }));
    return out;
  } finally {
    db.close();
  }
}

function makeCareer(opts: { from?: string; secondStay?: string } = {}): { employerId: number; roleId: number; secondRoleId?: number; skillId: number } {
  return write(home, (db) => {
    const on = { db, now: T0 };
    const employer = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", attributes: { aliases: ["Gullwing"] }, confirmationState: "owner_confirmed" }, on);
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
    const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "owner_confirmed" }, on);
    return { employerId: employer.id, roleId: role.id, ...(secondRoleId !== undefined ? { secondRoleId } : {}), skillId: skill.id };
  });
}

const RESUME_TEXT = [
  "Marlo Finch",
  "",
  "Systems developer, Gullwing Ferries (2009 - 2012)",
  "- Built fare schedules and ferry logs with Ledgerline.",
  "- Maintained timetable exports in Ledgerline.",
].join("\n");

const TWO_STAYS_RESUME = [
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

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-tie-yes-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  try {
    setMeta(db, "owner_names", JSON.stringify(["Marlo Finch"]));
  } finally {
    db.close();
  }
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("endOnFile and liveEdge in src/ties.ts", () => {
  it("resolves a unique live end, employer aliases, certificates, withdrawn as none, and two stays as several", () => {
    const { employerId, roleId, secondRoleId, skillId } = makeCareer({ from: "2009", secondStay: "2014" });
    const certId = write(home, (db) => {
      const cert = upsertCareerNode(
        { kind: "certification", name: "Harbour Systems Certificate", validFrom: "2014", attributes: { issuer: "Tidewater Board", credentialId: "HS-44" }, confirmationState: "owner_confirmed" },
        { db, now: T0 },
      );
      return cert.id;
    });

    read((db) => {
      const facts = factIdentities(db);
      const skill = endOnFile({ kind: "skill", name: "Ledgerline" }, facts);
      expect(typeof skill === "object" && skill.id).toBe(skillId);

      // Employer matched through alias
      const emp = endOnFile({ kind: "employer", name: "Gullwing" }, facts);
      expect(typeof emp === "object" && emp.id).toBe(employerId);

      // Two stays without start -> several; with start -> unique
      expect(endOnFile({ kind: "role", name: "Systems developer", employer: "Gullwing Ferries" }, facts)).toBe("several");
      const stay1 = endOnFile({ kind: "role", name: "Systems developer", employer: "Gullwing", from: "2009" }, facts);
      expect(typeof stay1 === "object" && stay1.id).toBe(roleId);
      const stay2 = endOnFile({ kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2014" }, facts);
      expect(typeof stay2 === "object" && stay2.id).toBe(secondRoleId);

      // Unknown -> none
      expect(endOnFile({ kind: "skill", name: "Unknown Craft" }, facts)).toBe("none");

      // Certificate matched with issuer & credentialId
      const cert = endOnFile({ kind: "certification", name: "Harbour Systems Certificate", issuer: "Tidewater Board", credentialId: "HS-44" }, facts);
      expect(typeof cert === "object" && cert.id).toBe(certId);
      expect(endOnFile({ kind: "certification", name: "Harbour Systems Certificate", credentialId: "OTHER" }, facts)).toBe("none");
    });

    // Withdrawn node -> none
    write(home, (db) => {
      invalidateCareerNode(skillId, {}, { db, now: T1 });
    });
    read((db) => {
      expect(endOnFile({ kind: "skill", name: "Ledgerline" }, factIdentities(db))).toBe("none");
    });
  });

  it("finds edges in both directions, treats uses_skill and practiced_in as one, keeps other pairs apart, and returns withdrawn edges", () => {
    const { roleId, skillId, employerId } = makeCareer();
    const clientId = write(home, (db) => upsertCareerNode({ kind: "client", name: "Copperline Transit", confirmationState: "owner_confirmed" }, { db, now: T0 }).id);

    const practicedId = write(home, (db) => linkCareerNodes({ fromId: skillId, toId: roleId, relation: "practiced_in", confirmationState: "proposed" }, { db, now: T0 }).id);
    const clientOfId = write(home, (db) => linkCareerNodes({ fromId: clientId, toId: employerId, relation: "client_of", confirmationState: "proposed" }, { db, now: T0 }).id);

    read((db) => {
      // uses_skill matches practiced_in in either direction
      expect(liveEdge(db, skillId, roleId, "uses_skill")?.id).toBe(practicedId);
      expect(liveEdge(db, roleId, skillId, "uses_skill")?.id).toBe(practicedId);
      expect(liveEdge(db, roleId, skillId, "practiced_in")?.id).toBe(practicedId);

      // No other pair counts as one relation
      expect(liveEdge(db, clientId, employerId, "client_of")?.id).toBe(clientOfId);
      expect(liveEdge(db, employerId, clientId, "client_of")?.id).toBe(clientOfId);
      expect(liveEdge(db, clientId, employerId, "part_of")).toBeNull();
      expect(liveEdge(db, skillId, roleId, "learned_in")).toBeNull();
    });

    // Withdrawn edge is given back too
    write(home, (db) => {
      invalidateCareerEdge(practicedId, { db, now: T1 });
    });
    read((db) => {
      const found = liveEdge(db, skillId, roleId, "uses_skill");
      expect(found?.id).toBe(practicedId);
      expect(found?.invalidatedAt).toBe(T1);
    });
  });
});

describe("suggesting a tie", () => {
  it("keeps one waiting row from marlo-resume.txt out of countWaiting, listWaiting, and waitingGroups, and shows it on careerCards", () => {
    makeCareer();
    const doc = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    const waitingBefore = read((db) => countWaiting(db));

    const outcome = suggest(
      home,
      { source: `${doc.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline.", place: "line 4" },
      { now: T0 },
    );
    expect(outcome).toBe("added");

    read((db) => {
      const rows = listSuggestions(db, "waiting");
      expect(rows).toHaveLength(1);
      expect(rows[0]!.change).toStrictEqual(TIE_2009);
      expect(countWaiting(db)).toBe(waitingBefore);
      expect(listWaiting(db).items).toEqual([]);
      expect(waitingGroups(db)).toEqual([]);
      const cards = careerCards(db).cards;
      expect(cards).toHaveLength(1);
      expect(cards[0]!.employer).toBe("Gullwing Ferries");
      expect(cards[0]!.lines.some((line) => line.kind === "tie" && line.name === "Ledgerline")).toBe(true);
    });
  });

  it("returns seen for the same tie from the same paper again, and adds a second row from a second paper", () => {
    makeCareer();
    const doc1 = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    const doc2 = addDocument(
      home,
      {
        name: "marlo-notes.txt",
        text: "Systems developer at Gullwing Ferries (2009): used Ledgerline for berth tables.",
      },
      { now: T0 },
    );

    expect(suggest(home, { source: `${doc1.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("added");
    // Same line again
    expect(suggest(home, { source: `${doc1.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("seen");
    // Another line of the same paper -> still one row per paper and pair
    expect(suggest(home, { source: `${doc1.link}#line=5`, change: TIE_2009, passage: "- Maintained timetable exports in Ledgerline." }, { now: T0 })).toBe("seen");
    expect(read((db) => listSuggestions(db, "waiting"))).toHaveLength(1);

    // Second paper -> 2nd row
    expect(
      suggest(home, { source: `${doc2.link}#line=1`, change: TIE_2009, passage: "Systems developer at Gullwing Ferries (2009): used Ledgerline for berth tables." }, { now: T0 }),
    ).toBe("added");
    expect(read((db) => listSuggestions(db, "waiting"))).toHaveLength(2);
  });

  it("keeps one row with 2009 when suggested without start then with 2009 (or reverse), and two rows for 2009 and 2014", () => {
    makeCareer({ from: "2009", secondStay: "2014" });
    // Order 1: without start, then with 2009
    const doc1 = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    expect(suggest(home, { source: `${doc1.link}#line=4`, change: TIE_NO_START, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("added");
    expect(suggest(home, { source: `${doc1.link}#line=5`, change: TIE_2009, passage: "- Maintained timetable exports in Ledgerline." }, { now: T0 })).toBe("seen");
    const rows1 = read((db) => listSuggestions(db, "waiting"));
    expect(rows1).toHaveLength(1);
    expect(rows1[0]!.change).toStrictEqual(TIE_2009);

    // Order 2: with 2009, then without start (on a fresh paper)
    const doc2 = addDocument(home, { name: "marlo-cv-2.txt", text: RESUME_TEXT + "\n- Tuned Ledgerline queries." }, { now: T0 });
    expect(suggest(home, { source: `${doc2.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("added");
    expect(suggest(home, { source: `${doc2.link}#line=5`, change: TIE_NO_START, passage: "- Maintained timetable exports in Ledgerline." }, { now: T0 })).toBe("seen");
    const rows2 = read((db) => listSuggestions(db, "waiting").filter((s) => s.source.startsWith(doc2.link)));
    expect(rows2).toHaveLength(1);
    expect(rows2[0]!.change).toStrictEqual(TIE_2009);

    // Two stays (2009 and 2014) in one paper -> two rows
    const doc3 = addDocument(home, { name: "marlo-two-stays.txt", text: TWO_STAYS_RESUME }, { now: T0 });
    expect(suggest(home, { source: `${doc3.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules with Ledgerline." }, { now: T0 })).toBe("added");
    expect(suggest(home, { source: `${doc3.link}#line=7`, change: TIE_2014, passage: "- Rebuilt berth dispatch in Ledgerline." }, { now: T0 })).toBe("added");
    const rows3 = read((db) => listSuggestions(db, "waiting").filter((s) => s.source.startsWith(doc3.link)));
    expect(rows3).toHaveLength(2);
    expect(rows3.map((r) => (r.change as Tie).to.from)).toEqual(["2009", "2014"]);
  });

  it("refuses ties from a held paper or held recording, and leaves their passage out of every list", () => {
    makeCareer();
    const secret = "quillfeather-berth-ledgerline";
    const doc = addDocument(
      home,
      { name: "held-resume.txt", text: `Systems developer, Gullwing Ferries (2009 - 2012)\n- Built ${secret} schedules with Ledgerline.` },
      { now: T0 },
    );
    write(home, (db) => {
      db.prepare('INSERT OR REPLACE INTO paper_holds (document_id, state, "by", reason, looked_at) VALUES (?, \'held\', \'owner\', \'private\', ?)').run(doc.id, T0);
    });
    expect(
      suggest(home, { source: `${doc.link}#line=2`, change: TIE_2009, passage: `- Built ${secret} schedules with Ledgerline.` }, { now: T0 }),
    ).toBe("refused");

    const rec = addTranscript(
      home,
      { name: "held-call.txt", text: `Marlo: As Systems developer at Gullwing Ferries (2009) I used Ledgerline for ${secret}.`, date: "2026-07-01" },
      { now: T0 },
    ) as { id: number; link: string };
    nameSpeaker(home, rec.id, "Marlo");
    holdRecording(home, rec.id);
    expect(
      suggest(home, { source: `${rec.link}#turn=0`, change: TIE_2009, passage: `As Systems developer at Gullwing Ferries (2009) I used Ledgerline for ${secret}.` }, { now: T0 }),
    ).toBe("refused");

    read((db) => {
      expect(listSuggestions(db)).toEqual([]);
      expect(listWaiting(db).items).toEqual([]);
      expect(listEvidence(db).items).toEqual([]);
      expect(find(db, secret)).toEqual([]);
    });

    // Releasing the recording allows the tie to be suggested
    releaseRecording(home, rec.id);
    expect(
      suggest(home, { source: `${rec.link}#turn=0`, change: TIE_2009, passage: `As Systems developer at Gullwing Ferries (2009) I used Ledgerline for ${secret}.` }, { now: T0 }),
    ).toBe("added");
  });

  it("refuses a tie with an unsupported pair of kinds or when the passage/heading does not name both ends", () => {
    makeCareer();
    const doc = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    // Unsupported kind pair (role -> employer has relationOf === null)
    const unsupported = TieSchema.parse({ do: "tie", kind: "role", name: "Systems developer", to: { kind: "employer", name: "Gullwing Ferries" } });
    expect(suggest(home, { source: `${doc.link}#line=4`, change: unsupported, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("refused");

    // Wrong skill not named in the passage
    const unmentioned = TieSchema.parse({ do: "tie", kind: "skill", name: "Copperpot", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" } });
    expect(suggest(home, { source: `${doc.link}#line=4`, change: unmentioned, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("refused");

    expect(read((db) => listSuggestions(db))).toEqual([]);
  });

  it("rejects do: 'tie' in ChangeSchema and EditedChangeSchema so neighbours cannot send or edit one", () => {
    expect(ChangeSchema.safeParse(TIE_2009).success).toBe(false);
    expect(EditedChangeSchema.safeParse(TIE_2009).success).toBe(false);
  });
});

describe("owner yes and exact take back", () => {
  it("writes a uses_skill edge (role -> skill), evidence, piece_copy, owner row, and restores every table verbatim on take back", () => {
    const { roleId, skillId } = makeCareer();
    const doc = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    const passage = "- Built fare schedules and ferry logs with Ledgerline.";
    // Put an existing evidence row with the same source & passage on the skill node so the tie's copy goes into piece_copy.
    const originalEvidenceId = write(home, (db) =>
      addCareerEvidence({ nodeId: skillId }, { sourceKind: "document", source: `${doc.link}#line=4`, passage, ownerConfirmed: true }, { db, now: T0 }).id,
    );

    expect(suggest(home, { source: `${doc.link}#line=4`, change: TIE_2009, passage, place: "line 4" }, { now: T0 })).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    const beforeYes = dumpAllTables();

    const accepted = accept(home, [tieId], { now: T1 });
    expect(accepted).toHaveLength(1);
    expect(accepted[0]!.id).toBe(tieId);

    const afterYes = dumpAllTables();
    // Exactly one uses_skill edge from role -> skill, owner_confirmed
    const usesEdges = afterYes.career_edges!.filter((e) => e.relation === "uses_skill");
    expect(usesEdges).toHaveLength(1);
    expect(usesEdges[0]).toMatchObject({
      from_id: roleId,
      to_id: skillId,
      relation: "uses_skill",
      confirmation_state: "owner_confirmed",
      invalidated_at: null,
    });
    const edgeId = Number(usesEdges[0]!.id);
    expect(accepted[0]!.link).toBe(`sosia:edge/${edgeId}`);

    // Evidence on the edge: paper passage + "owner said it" row
    const edgeEv = afterYes.career_evidence!.filter((e) => e.target === `edge:${edgeId}`);
    expect(edgeEv).toHaveLength(2);
    const paperEv = edgeEv.find((e) => e.source === `${doc.link}#line=4`);
    const ownerEv = edgeEv.find((e) => e.source === `sosia:suggestion/${tieId}`);
    expect(paperEv).toBeDefined();
    expect(paperEv!.passage).toBe(passage);
    expect(paperEv!.owner_confirmed).toBe(1);
    expect(ownerEv).toBeDefined();
    expect(ownerEv!.source_kind).toBe("owner");
    expect(String(ownerEv!.passage)).toContain("The owner said it on 2026-07-02");
    expect(String(ownerEv!.passage)).toContain("Ledgerline");
    expect(String(ownerEv!.passage)).toContain("Systems developer");

    // Copied evidence recorded in piece_copy
    expect(afterYes.piece_copy).toContainEqual({ copy_id: Number(paperEv!.id), original_id: originalEvidenceId });

    // find_index has the new edge evidence rows
    expect(afterYes.find_index!.some((r) => r.link === `sosia:evidence/${paperEv!.id}`)).toBe(true);
    expect(afterYes.find_index!.some((r) => r.link === `sosia:evidence/${ownerEv!.id}`)).toBe(true);

    // Suggestion row records state, accepted_by, and undo WITHOUT nodeId
    const sugRow = afterYes.suggestions!.find((s) => s.id === tieId)!;
    expect(sugRow.state).toBe("yes");
    expect(sugRow.accepted_by).toBe("owner");
    const undo = JSON.parse(String(sugRow.undo));
    expect(undo.nodeId).toBeUndefined();
    expect(undo.edge).toMatchObject({
      id: edgeId,
      was: null,
      fromId: roleId,
      toId: skillId,
      marked: [],
    });
    expect(undo.edge.added).toHaveLength(2);

    // Take back -> EVERY SINGLE TABLE matches beforeYes verbatim!
    takeBack(home, tieId);
    const afterTakeBack = dumpAllTables();
    expect(afterTakeBack).toStrictEqual(beforeYes);
    expect(read((db) => listSuggestions(db, "waiting"))).toHaveLength(1);
  });

  it("reuses a pre-existing practiced_in edge between the pair without making a second edge, and restores it verbatim on take back", () => {
    const { roleId, skillId } = makeCareer();
    const existingEdgeId = write(home, (db) => linkCareerNodes({ fromId: skillId, toId: roleId, relation: "practiced_in", confirmationState: "proposed" }, { db, now: T0 }).id);
    const doc = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    expect(suggest(home, { source: `${doc.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    const beforeYes = dumpAllTables();

    const accepted = accept(home, [tieId], { now: T1 });
    expect(accepted[0]!.link).toBe(`sosia:edge/${existingEdgeId}`);

    const afterYes = dumpAllTables();
    const pairEdges = afterYes.career_edges!.filter((e) => [e.from_id, e.to_id].includes(roleId) && [e.from_id, e.to_id].includes(skillId));
    expect(pairEdges).toHaveLength(1);
    expect(pairEdges[0]).toMatchObject({ id: existingEdgeId, relation: "practiced_in", confirmation_state: "owner_confirmed", invalidated_at: null });

    takeBack(home, tieId);
    expect(dumpAllTables()).toStrictEqual(beforeYes);
  });

  it("allows only the owner (not auto) to revive a withdrawn edge, and restores its withdrawn state on take back", () => {
    const { roleId, skillId } = makeCareer();
    const doc = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    expect(suggest(home, { source: `${doc.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("added");
    const withdrawnEdgeId = write(home, (db) => {
      const edge = linkCareerNodes({ fromId: roleId, toId: skillId, relation: "uses_skill", confirmationState: "proposed" }, { db, now: T0 });
      invalidateCareerEdge(edge.id, { db, now: T0 });
      return edge.id;
    });
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    const beforeYes = dumpAllTables();

    // Auto cannot revive a withdrawn edge
    expect(() =>
      write(home, (db) => {
        const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(tieId) as SuggestionRow;
        acceptTie(db, row, TIE_2009, T1, "auto");
      }),
    ).toThrow(DecisionError);
    expect(dumpAllTables()).toStrictEqual(beforeYes);

    // Owner revives it
    accept(home, [tieId], { now: T1 });
    const revived = dumpAllTables().career_edges!.find((e) => e.id === withdrawnEdgeId)!;
    expect(revived.invalidated_at).toBeNull();
    expect(revived.confirmation_state).toBe("owner_confirmed");

    // Take back restores the withdrawn edge verbatim
    takeBack(home, tieId);
    expect(dumpAllTables()).toStrictEqual(beforeYes);
  });

  it("fails with 'is not on file yet' when an end is missing or withdrawn, and 'which stay?' when two stays fit, changing nothing", () => {
    const doc = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    expect(suggest(home, { source: `${doc.link}#line=4`, change: TIE_NO_START, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);

    // Neither end on file
    const beforeMissing = dumpAllTables();
    expect(() => accept(home, [tieId], { now: T1 })).toThrow(/is not on file yet/i);
    expect(dumpAllTables()).toStrictEqual(beforeMissing);

    // Two stays on file, tie has no start -> "which stay?"
    const { skillId } = makeCareer({ from: "2009", secondStay: "2014" });
    const beforeSeveral = dumpAllTables();
    expect(() => accept(home, [tieId], { now: T1 })).toThrow(/which stay\?/i);
    expect(dumpAllTables()).toStrictEqual(beforeSeveral);

    // Withdrawn near end -> "is not on file yet"
    write(home, (db) => {
      invalidateCareerNode(skillId, {}, { db, now: T1 });
    });
    const beforeWithdrawn = dumpAllTables();
    expect(() => accept(home, [tieId], { now: T2 })).toThrow(/is not on file yet/i);
    expect(dumpAllTables()).toStrictEqual(beforeWithdrawn);
  });

  it("refuses taking back the first of two yeses on one edge until the second is taken back", () => {
    makeCareer();
    const doc1 = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    const doc2 = addDocument(home, { name: "marlo-notes.txt", text: "Systems developer at Gullwing Ferries (2009): used Ledgerline daily." }, { now: T0 });
    expect(suggest(home, { source: `${doc1.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("added");
    expect(suggest(home, { source: `${doc2.link}#line=1`, change: TIE_2009, passage: "Systems developer at Gullwing Ferries (2009): used Ledgerline daily." }, { now: T0 })).toBe("added");
    const [firstId, secondId] = read((db) => listSuggestions(db, "waiting").map((s) => s.id)) as [number, number];

    const beforeAny = dumpAllTables();
    accept(home, [firstId], { now: T1 });
    const afterFirst = dumpAllTables();
    accept(home, [secondId], { now: T2 });

    expect(() => takeBack(home, firstId)).toThrow(DecisionError);
    // Taking back in reverse order succeeds and restores each step exactly
    takeBack(home, secondId);
    expect(dumpAllTables()).toStrictEqual(afterFirst);
    takeBack(home, firstId);
    expect(dumpAllTables()).toStrictEqual(beforeAny);
  });

  it("deletes undone rows with the accepted row's print on owner yes (D81) and never blocks taking back a fact", () => {
    const doc1 = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    const doc2 = addDocument(home, { name: "marlo-notes.txt", text: "Systems developer at Gullwing Ferries (2009): used Ledgerline daily." }, { now: T0 });

    // Create the career through suggestions so we have a fact yes on Ledgerline
    makeCareer();
    expect(suggest(home, { source: `${doc1.link}#line=4`, change: { do: "evidence", kind: "skill", name: "Ledgerline", stance: "affirms" }, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("added");
    expect(suggest(home, { source: `${doc1.link}#line=4`, change: TIE_2009, passage: "- Built fare schedules and ferry logs with Ledgerline." }, { now: T0 })).toBe("added");
    expect(suggest(home, { source: `${doc2.link}#line=1`, change: TIE_2009, passage: "Systems developer at Gullwing Ferries (2009): used Ledgerline daily." }, { now: T0 })).toBe("added");

    const allWaiting = read((db) => listSuggestions(db, "waiting"));
    const factSugId = allWaiting.find((s) => s.change.do === "evidence")!.id;
    const [tie1Id, tie2Id] = allWaiting.filter((s) => s.change.do === "tie").map((s) => s.id) as [number, number];

    // Seed undone rows: one print shared by tie1 & tie2, one print for factSug, and one unrelated print
    write(home, (db) => {
      const ins = db.prepare('INSERT INTO undone (suggestion_id, print, press, "by", undone_at) VALUES (?, ?, ?, ?, ?)');
      ins.run(tie1Id, "tie-line-print", "press-1", "auto", T0);
      ins.run(tie2Id, "tie-line-print", "press-1", "auto", T0);
      ins.run(factSugId, "fact-line-print", "press-2", "auto", T0);
      ins.run(tie2Id, "unrelated-print", "press-3", "auto", T0);
    });

    // Owner accepts the fact suggestion first -> clears fact-line-print from undone
    accept(home, [factSugId], { now: T1 });
    expect(read((db) => db.prepare("SELECT print FROM undone ORDER BY print, suggestion_id").all() as Array<{ print: string }>)).toEqual([
      { print: "tie-line-print" },
      { print: "tie-line-print" },
      { print: "unrelated-print" },
    ]);

    // Owner accepts tie1 AFTER factSug -> clears all rows with tie-line-print, keeps unrelated-print
    accept(home, [tie1Id], { now: T2 });
    expect(read((db) => db.prepare("SELECT suggestion_id, print FROM undone ORDER BY print").all())).toEqual([
      { suggestion_id: tie2Id, print: "unrelated-print" },
    ]);

    // Tie's undo has no nodeId, so taking back the earlier fact yes is NOT blocked by the later tie yes!
    expect(() => takeBack(home, factSugId)).not.toThrow();
  });

  it("restores marked evidence (owner_confirmed) on a pre-existing proposed edge verbatim on take back", () => {
    const { roleId, skillId } = makeCareer();
    const doc = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    const passage = "- Built fare schedules and ferry logs with Ledgerline.";
    const { edgeId, evId } = write(home, (db) => {
      const edge = linkCareerNodes({ fromId: roleId, toId: skillId, relation: "uses_skill", confirmationState: "proposed" }, { db, now: T0 });
      const ev = addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${doc.link}#line=4`, passage, ownerConfirmed: false }, { db, now: T0 });
      return { edgeId: edge.id, evId: ev.id };
    });

    expect(suggest(home, { source: `${doc.link}#line=4`, change: TIE_2009, passage, place: "line 4" }, { now: T0 })).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    const beforeYes = dumpAllTables();

    accept(home, [tieId], { now: T1 });
    const afterYes = dumpAllTables();
    const markedEv = afterYes.career_evidence!.find((e) => e.id === evId)!;
    expect(markedEv.owner_confirmed).toBe(1);
    const sugRow = afterYes.suggestions!.find((s) => s.id === tieId)!;
    const undo = JSON.parse(String(sugRow.undo));
    expect(undo.edge.id).toBe(edgeId);
    expect(undo.edge.marked).toContainEqual(expect.objectContaining({ id: evId, owner_confirmed: 0 }));

    takeBack(home, tieId);
    expect(dumpAllTables()).toStrictEqual(beforeYes);
  });

  it("takes back an auto-accepted tie (by = 'auto') verbatim", () => {
    const { roleId, skillId } = makeCareer();
    const doc = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    const passage = "- Built fare schedules and ferry logs with Ledgerline.";
    expect(suggest(home, { source: `${doc.link}#line=4`, change: TIE_2009, passage, place: "line 4", program: "gigradar" }, { now: T0 })).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    const beforeAuto = dumpAllTables();

    write(home, (db) => {
      const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(tieId) as SuggestionRow;
      acceptTie(db, row, TIE_2009, T1, "auto");
    });

    const afterAuto = dumpAllTables();
    const usesEdges = afterAuto.career_edges!.filter((e) => e.relation === "uses_skill" && e.from_id === roleId && e.to_id === skillId);
    expect(usesEdges).toHaveLength(1);
    expect(usesEdges[0]!.confirmation_state).toBe("proposed");
    const sugRow = afterAuto.suggestions!.find((s) => s.id === tieId)!;
    expect(sugRow.state).toBe("yes");
    expect(sugRow.accepted_by).toBe("auto");
    // No owner evidence row on auto accept
    const edgeEv = afterAuto.career_evidence!.filter((e) => e.target === `edge:${usesEdges[0]!.id}`);
    expect(edgeEv).toHaveLength(1);
    expect(edgeEv[0]!.owner_confirmed).toBe(0);

    takeBack(home, tieId);
    expect(dumpAllTables()).toStrictEqual(beforeAuto);
  });
});

describe("review regressions: GigRadar coexistence, D82 fuller-claim updates, notes & forget", () => {
  it("keeps a GigRadar tie and a GigRadar fact for the same skill independent in both orders", () => {
    makeCareer();
    const doc = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    const passage = "- Built fare schedules and ferry logs with Ledgerline.";
    const fact = { do: "fact" as const, kind: "skill" as const, name: "Ledgerline" };

    // Order 1: GigRadar tie first, then GigRadar fact
    expect(suggest(home, { source: `${doc.link}#line=4`, change: TIE_2009, passage, place: "line 4", program: "gigradar" }, { now: T0 })).toBe("added");
    expect(suggest(home, { source: `${doc.link}#line=4`, change: fact, passage, place: "line 4", program: "gigradar" }, { now: T0 })).toBe("added");

    read((db) => {
      const facts = factIdentities(db);
      expect(sameSuggestionIdentity(fact, TIE_2009, facts)).toBe(false);
      expect(sameSuggestionIdentity(TIE_2009, fact, facts)).toBe(false);
      expect(sameSuggestionIdentity(TIE_2009, TIE_2009, facts)).toBe(false);

      const waiting = listSuggestions(db, "waiting");
      expect(waiting).toHaveLength(2);
      const tieRow = db.prepare("SELECT * FROM suggestions WHERE json_extract(what, '$.do') = 'tie'").get() as SuggestionRow;
      expect(sourcesOf(tieRow)).toHaveLength(1);
      expect(sourcesOf(tieRow)[0]!.change).toStrictEqual(TIE_2009);

      // rt-63: a waiting skill fact named by a waiting tie is left out of countWaiting/listWaiting and shown on careerCards.
      expect(countWaiting(db)).toBe(0);
      expect(listWaiting(db).items).toEqual([]);
      expect(waitingGroups(db)).toHaveLength(1);
    });

    // Order 2 (fresh doc, different skill): GigRadar fact first, then GigRadar tie
    const doc2 = addDocument(
      home,
      {
        name: "marlo-notes-2.txt",
        text: "Systems developer, Gullwing Ferries (2009 - 2012)\n- Built dispatch charts with Brasscompass.",
      },
      { now: T0 },
    );
    const fact2 = { do: "fact" as const, kind: "skill" as const, name: "Brasscompass" };
    const tie2 = TieSchema.parse({
      do: "tie",
      kind: "skill",
      name: "Brasscompass",
      to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" },
    });
    expect(suggest(home, { source: `${doc2.link}#line=2`, change: fact2, passage: "- Built dispatch charts with Brasscompass.", program: "gigradar" }, { now: T0 })).toBe("added");
    expect(suggest(home, { source: `${doc2.link}#line=2`, change: tie2, passage: "- Built dispatch charts with Brasscompass.", program: "gigradar" }, { now: T0 })).toBe("added");

    read((db) => {
      expect(listSuggestions(db, "waiting")).toHaveLength(4);
      expect(countWaiting(db)).toBe(0);
    });
  });

  it("updates from_source, passage, place, sources, and fingerprint on D82 fuller-claim upgrade (un-tagged and program-tagged)", () => {
    makeCareer({ from: "2009", secondStay: "2014" });

    // 1. Un-tagged: undated tie on line 4 (2009 bullet) upgraded by 2014 tie on line 7 (2014 bullet)
    const doc1 = addDocument(home, { name: "two-stays-1.txt", text: TWO_STAYS_RESUME }, { now: T0 });
    expect(
      suggest(home, { source: `${doc1.link}#line=4`, change: TIE_NO_START, passage: "- Built fare schedules with Ledgerline.", place: "line 4" }, { now: T0 }),
    ).toBe("added");
    expect(
      suggest(home, { source: `${doc1.link}#line=7`, change: TIE_2014, passage: "- Rebuilt berth dispatch in Ledgerline.", place: "line 7" }, { now: T0 }),
    ).toBe("seen");

    read((db) => {
      const row = db.prepare("SELECT * FROM suggestions WHERE from_source LIKE ?").get(`${doc1.link}#%`) as SuggestionRow;
      expect(JSON.parse(row.what)).toStrictEqual(TIE_2014);
      expect(row.from_source).toBe(`${doc1.link}#line=7`);
      expect(row.passage).toBe("- Rebuilt berth dispatch in Ledgerline.");
      expect(row.place).toBe("line 7");
      expect(row.sources).toBe("[]");
      expect(sourcesOf(row)).toStrictEqual([
        { source: `${doc1.link}#line=7`, passage: "- Rebuilt berth dispatch in Ledgerline.", place: "line 7", change: TIE_2014 },
      ]);
      expect(row.fingerprint).toBe(fingerprint({ source: `${doc1.link}#line=7`, change: TIE_2014 }));
    });

    // 2. Program-tagged ("gigradar"): sources[0] and fingerprint stay synced with the upgraded fuller claim
    const doc2 = addDocument(home, { name: "two-stays-2.txt", text: `${TWO_STAYS_RESUME}\n- Verified manifest logs.` }, { now: T0 });
    expect(
      suggest(home, { source: `${doc2.link}#line=4`, change: TIE_NO_START, passage: "- Built fare schedules with Ledgerline.", place: "line 4", program: "gigradar" }, { now: T0 }),
    ).toBe("added");
    expect(
      suggest(home, { source: `${doc2.link}#line=7`, change: TIE_2014, passage: "- Rebuilt berth dispatch in Ledgerline.", place: "line 7", program: "gigradar" }, { now: T0 }),
    ).toBe("seen");

    read((db) => {
      const row = db.prepare("SELECT * FROM suggestions WHERE from_source LIKE ?").get(`${doc2.link}#%`) as SuggestionRow;
      expect(JSON.parse(row.what)).toStrictEqual(TIE_2014);
      expect(row.from_source).toBe(`${doc2.link}#line=7`);
      expect(row.passage).toBe("- Rebuilt berth dispatch in Ledgerline.");
      expect(row.place).toBe("line 7");
      const stored = JSON.parse(row.sources ?? "[]");
      expect(stored).toStrictEqual([
        { source: `${doc2.link}#line=7`, passage: "- Rebuilt berth dispatch in Ledgerline.", place: "line 7", change: TIE_2014, program: "gigradar" },
      ]);
      expect(sourcesOf(row)[0]!.change).toStrictEqual(TIE_2014);
      expect(row.fingerprint).toBe(fingerprint({ source: `${doc2.link}#line=7`, change: TIE_2014, program: "gigradar" }));
    });

    // 3. Cross-program: existing "gigradar" waiting tie upgraded by un-tagged call keeps stored "gigradar" program in fingerprint & sources
    const doc3 = addDocument(home, { name: "resume-cross-1.txt", text: `${RESUME_TEXT}\n- Checked ferry schedules.` }, { now: T0 });
    expect(
      suggest(home, { source: `${doc3.link}#line=4`, change: TIE_NO_START, passage: "- Built fare schedules and ferry logs with Ledgerline.", place: "line 4", program: "gigradar" }, { now: T0 }),
    ).toBe("added");
    expect(
      suggest(home, { source: `${doc3.link}#line=5`, change: TIE_2009, passage: "- Maintained timetable exports in Ledgerline.", place: "line 5" }, { now: T0 }),
    ).toBe("seen");

    read((db) => {
      const row = db.prepare("SELECT * FROM suggestions WHERE from_source LIKE ?").get(`${doc3.link}#%`) as SuggestionRow;
      expect(JSON.parse(row.what)).toStrictEqual(TIE_2009);
      expect(row.from_source).toBe(`${doc3.link}#line=5`);
      expect(row.passage).toBe("- Maintained timetable exports in Ledgerline.");
      expect(row.place).toBe("line 5");
      expect(sourcesOf(row)).toStrictEqual([
        { source: `${doc3.link}#line=5`, passage: "- Maintained timetable exports in Ledgerline.", place: "line 5", change: TIE_2009, program: "gigradar" },
      ]);
      expect(row.fingerprint).toBe(fingerprint({ source: `${doc3.link}#line=5`, change: TIE_2009, program: "gigradar" }));
    });

    // 4. Cross-program reverse: existing un-tagged waiting tie upgraded by "gigradar" call keeps un-tagged fingerprint
    const doc4 = addDocument(home, { name: "resume-cross-2.txt", text: `${RESUME_TEXT}\n- Audited dock manifests.` }, { now: T0 });
    expect(
      suggest(home, { source: `${doc4.link}#line=4`, change: TIE_NO_START, passage: "- Built fare schedules and ferry logs with Ledgerline.", place: "line 4" }, { now: T0 }),
    ).toBe("added");
    expect(
      suggest(home, { source: `${doc4.link}#line=5`, change: TIE_2009, passage: "- Maintained timetable exports in Ledgerline.", place: "line 5", program: "gigradar" }, { now: T0 }),
    ).toBe("seen");

    read((db) => {
      const row = db.prepare("SELECT * FROM suggestions WHERE from_source LIKE ?").get(`${doc4.link}#%`) as SuggestionRow;
      expect(JSON.parse(row.what)).toStrictEqual(TIE_2009);
      expect(row.from_source).toBe(`${doc4.link}#line=5`);
      expect(row.passage).toBe("- Maintained timetable exports in Ledgerline.");
      expect(row.place).toBe("line 5");
      expect(row.sources).toBe("[]");
      expect(row.fingerprint).toBe(fingerprint({ source: `${doc4.link}#line=5`, change: TIE_2009 }));
    });

    // 5. Mutual merge: neither bullet strictly subsumes the other -> keeps both source entries without misattribution
    const certDoc = addDocument(
      home,
      {
        name: "cert-merge.txt",
        text: [
          "Harbour Systems Certificate",
          "- Earned Harbour Systems Certificate from Tidewater Board using Ledgerline.",
          "- Credential HS-44 for Harbour Systems Certificate covered Ledgerline.",
        ].join("\n"),
      },
      { now: T0 },
    );
    const certIssuer = TieSchema.parse({
      do: "tie",
      kind: "skill",
      name: "Ledgerline",
      to: { kind: "certification", name: "Harbour Systems Certificate", issuer: "Tidewater Board" },
    });
    const certCred = TieSchema.parse({
      do: "tie",
      kind: "skill",
      name: "Ledgerline",
      to: { kind: "certification", name: "Harbour Systems Certificate", credentialId: "HS-44" },
    });
    expect(
      suggest(home, { source: `${certDoc.link}#line=2`, change: certIssuer, passage: "- Earned Harbour Systems Certificate from Tidewater Board using Ledgerline.", place: "line 2" }, { now: T0 }),
    ).toBe("added");
    expect(
      suggest(home, { source: `${certDoc.link}#line=3`, change: certCred, passage: "- Credential HS-44 for Harbour Systems Certificate covered Ledgerline.", place: "line 3" }, { now: T0 }),
    ).toBe("seen");

    read((db) => {
      const row = db.prepare("SELECT * FROM suggestions WHERE from_source LIKE ?").get(`${certDoc.link}#%`) as SuggestionRow;
      expect(JSON.parse(row.what)).toStrictEqual({
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "certification", name: "Harbour Systems Certificate", issuer: "Tidewater Board", credentialId: "HS-44" },
      });
      const entries = sourcesOf(row);
      expect(entries).toHaveLength(2);
      expect(entries[0]).toMatchObject({ source: `${certDoc.link}#line=2`, change: certIssuer });
      expect(entries[1]).toMatchObject({ source: `${certDoc.link}#line=3`, change: certCred });
    });
  });

  it("does not let a waiting skill tie act as an untyped correction target in readTickedNotes", () => {
    makeCareer();
    const doc = addDocument(
      home,
      { name: "tie-only-skill.txt", text: "Systems developer, Gullwing Ferries (2009 - 2012)\n- Built dispatch logs with Anchorloom." },
      { now: T0 },
    );
    const tieOnly = TieSchema.parse({
      do: "tie",
      kind: "skill",
      name: "Anchorloom",
      to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" },
    });
    expect(suggest(home, { source: `${doc.link}#line=2`, change: tieOnly, passage: "- Built dispatch logs with Anchorloom." }, { now: T0 })).toBe("added");

    const notesDir = path.join(root, "notes");
    fs.mkdirSync(notesDir);
    fs.writeFileSync(path.join(notesDir, "fix.md"), "Correction: Anchorloom\n");
    const listed = listNotesFolder(home, notesDir);
    const res = readTickedNotes(home, { folder: notesDir, notes: listed.notes.map((n) => n.id) }, { now: T1 });
    expect(res.suggested).toBe(0);
    expect(res.skipped).toHaveLength(1);
    expect(res.skipped[0]!.reason).toContain("Could not tell");
  });

  it("removes piece_origin for sosia:edge/<id> when forgetting the sole source of an accepted program-tagged tie", () => {
    makeCareer();
    const doc = addDocument(home, { name: "marlo-resume.txt", text: RESUME_TEXT }, { now: T0 });
    const passage = "- Built fare schedules and ferry logs with Ledgerline.";
    expect(suggest(home, { source: `${doc.link}#line=4`, change: TIE_2009, passage, program: "gigradar" }, { now: T0 })).toBe("added");
    const tieId = read((db) => listSuggestions(db, "waiting")[0]!.id);
    const accepted = accept(home, [tieId], { now: T1 });
    const link = accepted[0]!.link;
    expect(link).toMatch(/^sosia:edge\/\d+$/);

    read((db) => {
      expect(db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(link)).toEqual({ program: "gigradar" });
    });

    write(home, (db) => {
      const docRow = db.prepare("SELECT hash FROM documents WHERE id = ?").get(doc.id) as { hash: string };
      const p = planForget(db, new Set([docRow.hash]));
      applyForget(db, p);
    });

    read((db) => {
      expect(db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(link)).toBeUndefined();
    });
  });
});
