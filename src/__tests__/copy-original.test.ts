// rt-42: A copy knows its original.
// A copy in piece_copy must never be freer than its original: privacy, outside-work,
// side, set-aside and hold all follow the original, choices made on a copy are
// stored on the original, and a copy whose original row is gone stays held.
// Every person, firm and product here is made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { careerCards } from "../career-cards.ts";
import { addSide, crossing, openChoices, pieceSeen, pieceSide, setSideAsks, setSourceSide } from "../choices.ts";
import { askForOthers, chooseSeen, chooseSourceSeen, seenLimit, seenOf } from "../for-others.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { evidenceHold, evidenceHolds, heldEvidence, holdEvidence, originalOf } from "../held.ts";
import { createTwin, twinDbPath } from "../home.ts";
import { snapshotOf } from "../interview/session.ts";
import { forModel } from "../model/for-model.ts";
import { addNeighbour, openNeighbours } from "../neighbours.ts";
import { listWaiting } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { planCopy } from "../public-copy.ts";
import { addDocument, addTranscript, holdRecording, nameSpeaker, releaseRecording } from "../record.ts";
import { chooseSide, heldBack, letCross, sideLimit, sideOf } from "../sides.ts";
import { skillsFor } from "../skills.ts";
import { spans } from "../spans.ts";
import { edgeStates, edgesShown, statesFor } from "../state.ts";
import { refusalIndex } from "../suggestion-refusals.ts";
import { find, open, prove, standing } from "../twin.ts";

const NOW = "2026-07-01T10:00:00.000Z";
const at = { now: NOW };

let root: string;
let home: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-copy-original-"));
  home = path.join(root, "twin");
  fs.mkdirSync(home, { recursive: true });
  createTwin(twinDbPath(home), "own").close();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function withDb<T>(work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(twinDbPath(home));
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function withBoth<T>(work: (db: DatabaseSync, choices: DatabaseSync) => T): T {
  return withDb((db) => {
    const choices = openChoices(home);
    try {
      return work(db, choices);
    } finally {
      choices.close();
    }
  });
}

function makeSide(choices: DatabaseSync, name: string, asks: "work" | "outside") {
  const side = addSide(choices, { name, tone: "" });
  setSideAsks(choices, side.id, asks);
  return side;
}

/** Seeds an original evidence row and a copy linked in piece_copy, both indexed in find_index. */
function seedCopyPair(opts: {
  originalSource?: string;
  originalKind?: "document" | "site" | "owner";
  originalPassage?: string;
  copySource?: string;
  copyKind?: "document" | "site" | "owner";
  copyPassage?: string;
  originalLife?: "work" | "outside" | "both";
  originalStance?: "affirms" | "denies" | null;
  copyOnNode?: boolean;
} = {}) {
  return withDb((db) => {
    const on = { db, now: NOW };
    const employer = upsertCareerNode({ kind: "employer", name: "Loom Foundry", confirmationState: "owner_confirmed" }, on);
    const role = upsertCareerNode({ kind: "role", name: "Lead Weaver", confirmationState: "owner_confirmed" }, on);
    const skill = upsertCareerNode(
      {
        kind: "skill",
        name: "Shuttlecraft",
        fluencyTier: "proficient",
        confirmationState: "owner_confirmed",
        ...(opts.originalLife ? { attributes: { life: opts.originalLife } } : {}),
      },
      on,
    );
    const otherSkill = upsertCareerNode({ kind: "skill", name: "Warp Sizing", fluencyTier: "working", confirmationState: "owner_confirmed" }, on);
    const edge = linkCareerNodes({ fromId: role.id, toId: employer.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);

    const original = addCareerEvidence(
      { nodeId: skill.id },
      {
        sourceKind: opts.originalKind ?? "site",
        source: opts.originalSource ?? "https://loom.example/notes",
        passage: opts.originalPassage ?? "Original shuttlecraft passage from the workshop.",
        ownerConfirmed: true,
        stance: opts.originalStance ?? null,
      },
      on,
    );
    const copy = addCareerEvidence(
      opts.copyOnNode ? { nodeId: otherSkill.id } : { edgeId: edge.id },
      {
        sourceKind: opts.copyKind ?? "site",
        source: opts.copySource ?? "https://loom.example/employer-edge",
        passage: opts.copyPassage ?? "Copied shuttlecraft note.",
        ownerConfirmed: true,
        stance: opts.originalStance ?? null,
      },
      on,
    );
    db.prepare("INSERT INTO piece_copy (copy_id, original_id) VALUES (?, ?)").run(copy.id, original.id);
    const idx = db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, 'evidence')");
    idx.run(original.passage, `sosia:evidence/${original.id}`);
    idx.run(copy.passage, `sosia:evidence/${copy.id}`);
    return {
      employer,
      role,
      skill,
      otherSkill,
      edge,
      original,
      copy,
      originalLink: `sosia:evidence/${original.id}`,
      copyLink: `sosia:evidence/${copy.id}`,
    };
  });
}

describe("originalOf", () => {
  it("follows piece_copy once and leaves non-copies and non-evidence links unchanged", () => {
    const { originalLink, copyLink, skill } = seedCopyPair();
    withDb((db) => {
      expect(originalOf(db, copyLink)).toBe(originalLink);
      expect(originalOf(db, originalLink)).toBe(originalLink);
      expect(originalOf(db, `sosia:fact/${skill.id}`)).toBe(`sosia:fact/${skill.id}`);
      expect(originalOf(db, "sosia:recording/1#turn=0")).toBe("sosia:recording/1#turn=0");
      expect(originalOf(db, "not-a-link")).toBe("not-a-link");
    });
  });

  it("returns the link unchanged when the piece_copy table does not exist", () => {
    const bare = new DatabaseSync(":memory:");
    try {
      expect(originalOf(bare, "sosia:evidence/12")).toBe("sosia:evidence/12");
      expect(originalOf(bare, "sosia:fact/3")).toBe("sosia:fact/3");
    } finally {
      bare.close();
    }
  });
});

describe("privacy follows the original", () => {
  it("gives a neighbour neither original nor copy when the original is marked private after the copy exists", () => {
    const { originalLink, copyLink, role, skill } = seedCopyPair({
      originalKind: "site",
      copyKind: "site",
      originalPassage: "Original cobalt glaze ledger.",
      copyPassage: "Copied cobalt glaze ledger.",
    });

    withBoth((db, choices) => {
      // Make role and employer facts visible so edge-evidence visibility depends on the original, not private endpoints.
      chooseSourceSeen(choices, "facts", "public");
      // Before marking private, site evidence is public on first read.
      expect(seenLimit(db, choices)(originalLink)).toBe("public");
      expect(seenLimit(db, choices)(copyLink)).toBe("public");

      // Mark the original private AFTER the copy exists.
      chooseSeen(db, choices, originalLink, "private");

      expect(seenLimit(db, choices)(originalLink)).toBe("private");
      expect(seenLimit(db, choices)(copyLink)).toBe("private");

      // Direct open of either link gives nothing.
      expect(askForOthers(db, choices, { tool: "open", link: originalLink })).toEqual({ passages: [], described: [] });
      expect(askForOthers(db, choices, { tool: "open", link: copyLink })).toEqual({ passages: [], described: [] });

      // Opening the role whose edge carries the copy omits the copy's words.
      const roleOpen = askForOthers(db, choices, { tool: "open", link: `sosia:fact/${role.id}` });
      expect(JSON.stringify(roleOpen)).not.toContain("cobalt glaze");

      // Search and prove give neither.
      const found = askForOthers(db, choices, { tool: "find", query: "cobalt glaze" });
      expect(found.passages).toEqual([]);
      expect(found.described).toEqual([]);

      const proven = askForOthers(db, choices, { tool: "prove", skill: skill.name });
      expect(JSON.stringify(proven)).not.toContain("cobalt glaze");
    });

    // Public copy also excludes both.
    const plan = planCopy(home);
    expect(plan.pieces.map((p) => p.link)).not.toContain(originalLink);
    expect(plan.pieces.map((p) => p.link)).not.toContain(copyLink);
  });
});

describe("outside work and set aside follow the original", () => {
  it("gives nothing of the copy in the public copy or work side when the original's fact is put outside", () => {
    const { originalLink, copyLink, skill, role } = seedCopyPair({
      originalKind: "site",
      copyKind: "site",
      originalPassage: "Original weekend kiln firing.",
      copyPassage: "Copied weekend kiln firing.",
    });

    const work = withBoth((db, choices) => {
      const w = makeSide(choices, "Work", "work");
      setSourceSide(choices, "site", w.id);
      setSourceSide(choices, "facts", w.id);
      chooseSourceSeen(choices, "site", "public");

      // Now put the original's fact outside work after the copy exists.
      db.prepare("UPDATE career_nodes SET attributes = ? WHERE id = ?").run(JSON.stringify({ life: "outside" }), skill.id);

      const limit = sideLimit(db, choices, w.id);
      expect(limit(originalLink)).toBe("hidden");
      expect(limit(copyLink)).toBe("hidden");

      const modelOpen = forModel({ tool: "open", result: open(db, copyLink) }, limit);
      expect(modelOpen.passages).toEqual([]);
      const modelRole = forModel({ tool: "open", result: open(db, `sosia:fact/${role.id}`) }, limit);
      expect(JSON.stringify(modelRole)).not.toContain("weekend kiln");
      return w;
    });

    const plan = planCopy(home);
    expect(plan.pieces.map((p) => p.link)).not.toContain(originalLink);
    expect(plan.pieces.map((p) => p.link)).not.toContain(copyLink);
    expect(work.id).toBeGreaterThan(0);
  });

  it("hides the copy from other sides when the original is placed on a different side", () => {
    const { originalLink, copyLink } = seedCopyPair({
      originalKind: "site",
      copyKind: "site",
    });

    withBoth((db, choices) => {
      const work = makeSide(choices, "Work", "work");
      const hobby = makeSide(choices, "Hobby", "outside");
      setSourceSide(choices, "site", work.id);

      // Put original on Hobby side; copy's source is still "site" (Work).
      chooseSide(db, choices, originalLink, hobby.id);

      expect(sideOf(db, choices, copyLink).side).toBe(hobby.id);
      expect(sideLimit(db, choices, work.id)(copyLink)).toBe("elsewhere");
      expect(sideLimit(db, choices, hobby.id)(copyLink)).toBe("here");
    });
  });

  it("gives nothing of the copy in the public copy, any side, neighbour, or set-aside readers when the original is set aside", () => {
    const { original, copy, originalLink, copyLink, otherSkill } = seedCopyPair({
      originalKind: "site",
      copyKind: "site",
      originalPassage: "Original disputed reed gauge.",
      copyPassage: "Copied disputed reed gauge.",
      copyOnNode: true,
    });

    withBoth((db, choices) => {
      const work = makeSide(choices, "Work", "work");
      const hobby = makeSide(choices, "Hobby", "outside");
      setSourceSide(choices, "site", work.id);
      chooseSourceSeen(choices, "site", "public");
      chooseSeen(db, choices, originalLink, "public");

      // Set aside ONLY the original in evidence_set_aside.
      db.prepare("INSERT INTO evidence_set_aside (evidence_id, suggestion_id, at) VALUES (?, 1, ?)").run(original.id, NOW);

      // Sides: hidden on every side.
      expect(sideLimit(db, choices, work.id)(copyLink)).toBe("hidden");
      expect(sideLimit(db, choices, hobby.id)(copyLink)).toBe("hidden");

      // Neighbour: private, and skillsFor omits it.
      expect(seenLimit(db, choices)(copyLink)).toBe("private");
      expect(askForOthers(db, choices, { tool: "open", link: copyLink })).toEqual({ passages: [], described: [] });
      expect(askForOthers(db, choices, { tool: "find", query: "disputed reed gauge" }).passages).toEqual([]);

      // twin.ts: prove / standing treats copy on otherSkill as set aside.
      const proved = prove(db, otherSkill.name);
      const copyEntry = proved.answer === "unknown" || proved.answer === "withdrawn" ? undefined : proved.evidence.find((e) => e.link === copyLink);
      expect(copyEntry?.setAside).toBe(true);
      expect(standing(db, otherSkill).proof).toBe(0);

      // career-cards.ts: omits set-aside copy from filed evidence.
      const cards = careerCards(db, { limit: 100 });
      expect(JSON.stringify(cards)).not.toContain("disputed reed gauge");

      // interview/session.ts: snapshotOf omits set-aside copy.
      const snap = snapshotOf(db);
      expect(snap.evidence.some((e) => e.passage.includes("disputed reed gauge"))).toBe(false);
    });

    // Public copy gives nothing of original or copy.
    const plan = planCopy(home);
    expect(plan.pieces.map((p) => p.link)).not.toContain(originalLink);
    expect(plan.pieces.map((p) => p.link)).not.toContain(copyLink);

    // skills.ts: skillsFor omits set-aside copy.
    const store = openNeighbours(home);
    try {
      const { neighbour } = addNeighbour(store, { name: "Recruiter", reads: ["skills"] });
      const skills = skillsFor(home, neighbour, {});
      expect(JSON.stringify(skills)).not.toContain("disputed reed gauge");
    } finally {
      store.close();
    }
  });

  it("omits a copy of a set-aside denial from owner againstOf and suggestion-refusals", () => {
    const { original, otherSkill } = seedCopyPair({
      originalKind: "document",
      copyKind: "document",
      originalPassage: "Original denial of warp sizing.",
      copyPassage: "Copied denial of warp sizing.",
      originalStance: "denies",
      copyOnNode: true,
    });

    // Insert a waiting suggestion affirming otherSkill (suggest() would itself refuse it while the denial stands).
    const { link: doc } = addDocument(home, { name: "notes.txt", text: "Used Warp Sizing on two looms." }, at);
    withDb((db) => {
      db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, '[]', 'warp-sizing-yes', ?)").run(
        `${doc}#line=1`,
        JSON.stringify({ do: "fact", kind: "skill", name: otherSkill.name }),
        "Used Warp Sizing on two looms.",
        NOW,
      );

      // Before set-aside, the copy denial appears in againstOf and refusalIndex.
      const beforeWaiting = listWaiting(db, { limit: 50 });
      expect(JSON.stringify(beforeWaiting)).toContain("Copied denial of warp sizing.");
      expect(refusalIndex(db).found.some((r) => r.target === `node:${otherSkill.id}`)).toBe(true);

      // Set aside ONLY the original.
      db.prepare("INSERT INTO evidence_set_aside (evidence_id, suggestion_id, at) VALUES (?, 1, ?)").run(original.id, NOW);

      const afterWaiting = listWaiting(db, { limit: 50 });
      expect(JSON.stringify(afterWaiting)).not.toContain("Copied denial of warp sizing.");
      expect(refusalIndex(db).found.some((r) => r.target === `node:${otherSkill.id}`)).toBe(false);
    });
  });
});

describe("held original holds every copy", () => {
  it("puts the copy in held_evidence when the original's recording is held, and releases it when let go", () => {
    const rec = addTranscript(
      home,
      { name: "loom-chat.txt", text: "Owner: I rebuilt the wooden beater bar for the wide loom.", date: "2026-01-02" },
      at,
    ) as { id: number };
    nameSpeaker(home, rec.id, "Owner");
    const { link: doc } = addDocument(home, { name: "free.txt", text: "Public summary." }, at);

    const { original, copy, copyLink } = seedCopyPair({
      originalKind: "document",
      originalSource: `sosia:recording/${rec.id}#turn=0`,
      originalPassage: "I rebuilt the wooden beater bar for the wide loom.",
      copyKind: "document",
      copySource: `${doc}#line=1`,
      // Short passage (< 24 chars) so quote matching cannot catch it; only piece_copy can.
      copyPassage: "Beater bar note.",
    });

    // Hold the recording of the original.
    holdRecording(home, rec.id);

    withDb((db) => {
      const heldRows = (db.prepare("SELECT evidence_id FROM held_evidence").all() as Array<{ evidence_id: number }>).map((r) => Number(r.evidence_id));
      expect(heldRows).toContain(original.id);
      expect(heldRows).toContain(copy.id);
      expect(evidenceHold(db, copy.id)).not.toBeNull();
      expect(heldEvidence(db).has(copy.id)).toBe(true);
      expect(open(db, copyLink)).toMatchObject({ held: expect.any(String) });
      expect(find(db, "Beater bar note")).toEqual([]);
    });

    // Selective holdEvidence(db, [original.id]) also inserts the copy.
    withDb((db) => {
      db.exec("DELETE FROM held_evidence");
      holdEvidence(db, [original.id]);
      const heldRows = (db.prepare("SELECT evidence_id FROM held_evidence").all() as Array<{ evidence_id: number }>).map((r) => Number(r.evidence_id));
      expect(heldRows).toContain(original.id);
      expect(heldRows).toContain(copy.id);
    });

    // Releasing the recording frees the copy again.
    releaseRecording(home, rec.id);

    withDb((db) => {
      const heldRows = (db.prepare("SELECT evidence_id FROM held_evidence").all() as Array<{ evidence_id: number }>).map((r) => Number(r.evidence_id));
      expect(heldRows).not.toContain(copy.id);
      expect(evidenceHold(db, copy.id)).toBeNull();
      expect(open(db, copyLink)).toMatchObject({ evidence: expect.objectContaining({ id: copy.id }) });
    });
  });
});

describe("choices made on a copy are stored on the original", () => {
  it("stores visibility, side and crossing choices made on the copy under the original and applies them to both", () => {
    const { originalLink, copyLink } = seedCopyPair({
      originalKind: "document",
      copyKind: "document",
    });

    withBoth((db, choices) => {
      chooseSourceSeen(choices, "facts", "public");
      const work = makeSide(choices, "Work", "work");
      const hobby = makeSide(choices, "Hobby", "outside");

      // Visibility choice made on the copy -> stored on original, holds for both.
      chooseSeen(db, choices, copyLink, "public");
      expect(pieceSeen(choices, originalLink)?.seen).toBe("public");
      expect(pieceSeen(choices, copyLink)).toBeNull();
      expect(seenOf(db, choices, originalLink).seen).toBe("public");
      expect(seenOf(db, choices, copyLink).seen).toBe("public");
      expect(seenLimit(db, choices)(originalLink)).toBe("public");
      expect(seenLimit(db, choices)(copyLink)).toBe("public");

      // Side choice made on the copy -> stored on original, holds for both.
      chooseSide(db, choices, copyLink, hobby.id);
      expect(pieceSide(choices, originalLink)?.side).toBe(hobby.id);
      expect(pieceSide(choices, copyLink)).toBeNull();
      expect(sideOf(db, choices, originalLink).side).toBe(hobby.id);
      expect(sideOf(db, choices, copyLink).side).toBe(hobby.id);
      expect(sideLimit(db, choices, hobby.id)(originalLink)).toBe("here");
      expect(sideLimit(db, choices, hobby.id)(copyLink)).toBe("here");
      expect(sideLimit(db, choices, work.id)(originalLink)).toBe("elsewhere");
      expect(sideLimit(db, choices, work.id)(copyLink)).toBe("elsewhere");

      // Crossing choice made on the copy -> stored on original, holds for both.
      letCross(db, choices, copyLink, work.id, true);
      expect(crossing(choices, originalLink, work.id)).not.toBeNull();
      expect(crossing(choices, copyLink, work.id)).toBeNull();
      expect(sideLimit(db, choices, work.id)(originalLink)).toBe("here");
      expect(sideLimit(db, choices, work.id)(copyLink)).toBe("here");
    });
  });
});

describe("copy whose original row is gone", () => {
  it("stays held and is not given to a neighbour, side, or public copy", () => {
    const { original, copy, originalLink, copyLink } = seedCopyPair({
      originalKind: "site",
      copyKind: "site",
      originalPassage: "Original orphaned shuttle note.",
      copyPassage: "Copied orphaned shuttle note.",
    });

    withBoth((db, choices) => {
      const work = makeSide(choices, "Work", "work");
      setSourceSide(choices, "site", work.id);
      chooseSourceSeen(choices, "site", "public");
      chooseSeen(db, choices, originalLink, "public");

      // Remove the original row while leaving piece_copy pointing to it.
      db.prepare("DELETE FROM career_evidence WHERE id = ?").run(original.id);

      holdEvidence(db);
      const heldRows = (db.prepare("SELECT evidence_id FROM held_evidence").all() as Array<{ evidence_id: number }>).map((r) => Number(r.evidence_id));
      expect(heldRows).toContain(copy.id);

      const holds = evidenceHolds(db);
      expect(holds({ id: copy.id, source: copy.source })).not.toBeNull();
      expect(heldEvidence(db).has(copy.id)).toBe(true);
      expect(open(db, copyLink)).toMatchObject({ held: expect.any(String) });

      // Neighbour gets nothing.
      expect(seenLimit(db, choices)(copyLink)).toBe("private");
      expect(askForOthers(db, choices, { tool: "open", link: copyLink })).toEqual({ passages: [], described: [] });
      expect(askForOthers(db, choices, { tool: "find", query: "orphaned shuttle" })).toEqual({ passages: [], described: [] });

      // Side gives nothing.
      expect(sideLimit(db, choices, work.id)(copyLink)).toBe("hidden");
    });

    // Public copy gives nothing.
    const plan = planCopy(home);
    expect(plan.pieces.map((p) => p.link)).not.toContain(copyLink);
  });
});

describe("format-10 held_evidence.source on copies", () => {
  it("does not permanently hold a copy when the original's held_evidence.source is free, and follows release when held", () => {
    const { original, copy } = seedCopyPair({
      originalKind: "document",
      copyKind: "document",
      originalPassage: "Original harbour schedule note.",
      copyPassage: "Copied harbour schedule note.",
    });

    withBoth((db) => {
      const doc = db.prepare("INSERT INTO documents (name, hash, text, added_at) VALUES (?, ?, ?, ?)").run("notes.txt", "hash-free-doc", "Free harbour schedule note.", NOW);
      const freeDocSource = `sosia:document/${Number(doc.lastInsertRowid)}`;
      // Original has a format-10 held_evidence row pointing at a free document (recording_id = NULL).
      db.prepare("INSERT INTO held_evidence (evidence_id, recording_id, reason, source) VALUES (?, NULL, ?, ?)").run(original.id, "it quotes a held paper", freeDocSource);

      expect(evidenceHold(db, original.id)).toBeNull();
      expect(evidenceHold(db, copy.id)).toBeNull();

      holdEvidence(db, [copy.id]);
      expect(evidenceHold(db, copy.id)).toBeNull();
      expect(db.prepare("SELECT * FROM held_evidence WHERE evidence_id = ?").get(copy.id)).toBeUndefined();
    });

    // Now test a format-10 source row pointing to a held recording (recording_id = NULL, source = sosia:recording/<id>):
    // copy should inherit the source column, stay held while the recording is held, and become free once released.
    const rec = addTranscript(
      home,
      { name: "private-check-in.txt", text: "Owner: Private medical appointment discussed here.", date: "2026-01-02" },
      at,
    ) as { id: number };
    nameSpeaker(home, rec.id, "Owner");
    holdRecording(home, rec.id);
    const recSource = `sosia:recording/${rec.id}`;
    const pair2 = seedCopyPair({
      originalKind: "document",
      copyKind: "document",
      originalPassage: "Original short excerpt.",
      copyPassage: "Copied short excerpt.",
    });

    withBoth((db) => {
      db.prepare("INSERT INTO held_evidence (evidence_id, recording_id, reason, source) VALUES (?, NULL, ?, ?)").run(pair2.original.id, "it quotes a held recording", recSource);
      holdEvidence(db, [pair2.copy.id]);
      expect(evidenceHold(db, pair2.original.id)).toBe("it quotes a held recording");
      expect(evidenceHold(db, pair2.copy.id)).toBe("it quotes a held recording");
      const copyRow = db.prepare("SELECT source FROM held_evidence WHERE evidence_id = ?").get(pair2.copy.id) as { source: string | null } | undefined;
      expect(copyRow?.source).toBe(recSource);
    });

    releaseRecording(home, rec.id);
    withBoth((db) => {
      expect(evidenceHold(db, pair2.original.id)).toBeNull();
      expect(evidenceHold(db, pair2.copy.id)).toBeNull();
    });
  });
});

describe("cross-feature interactions: state, spans, sides, and paper holds on copies", () => {
  it("treats a copy of dynamically held paper evidence or missing original as held in statesFor, edgeStates, edgesShown, and spans", () => {
    const doc = addDocument(home, { name: "ledger-notes.txt", text: "Used Ledgerline on the harbour timetable." }, at);
    const freeDoc = addDocument(home, { name: "public-notes.txt", text: "Public summary note." }, at);

    const { edgeId, copyId, origId } = withBoth((db) => {
      const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "proposed" }, { db, now: NOW });
      const role = upsertCareerNode({ kind: "role", name: "Systems developer", validFrom: "2019", validTo: "2022", confirmationState: "owner_confirmed" }, { db, now: NOW });
      const edge = linkCareerNodes({ fromId: skill.id, toId: role.id, relation: "uses_skill", confirmationState: "proposed" }, { db, now: NOW });
      const orig = addCareerEvidence({ nodeId: role.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Used Ledgerline on the harbour timetable." }, { db, now: NOW });
      // Copy on the edge has a free own source, but points to orig via piece_copy.
      const copy = addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${freeDoc.link}#line=1`, passage: "Copied harbour timetable note." }, { db, now: NOW });
      db.prepare("INSERT INTO piece_copy (copy_id, original_id) VALUES (?, ?)").run(copy.id, orig.id);
      return { edgeId: edge.id, copyId: copy.id, origId: orig.id };
    });

    // Hold the paper dynamically (no held_evidence row for copyId).
    holdPaper(home, doc.id);
    withBoth((db) => {
      expect(statesFor(db)({ edgeId }).state).toBe("held");
      expect(edgeStates(db).get(edgeId)?.state).toBe("held");
      expect(edgesShown(db, "owner")(edgeId)).toBe(false);
      expect(spans(db).spans).toEqual([]);
      expect(spans(db).held).toBe(1);
    });

    // Release the paper -> edge waits again.
    releasePaper(home, doc.id);
    withBoth((db) => {
      expect(statesFor(db)({ edgeId }).state).toBe("waits");
      expect(edgeStates(db).get(edgeId)?.state).toBe("waits");
      expect(edgesShown(db, "owner")(edgeId)).toBe(true);
      expect(spans(db).spans).toHaveLength(1);
    });

    // Delete original row -> orphaned copy is held (ORIGINAL_GONE), never free.
    withBoth((db) => {
      db.prepare("DELETE FROM career_evidence WHERE id = ?").run(origId);
      expect(statesFor(db)({ edgeId }).state).toBe("held");
      expect(edgeStates(db).get(edgeId)?.state).toBe("held");
      expect(edgesShown(db, "owner")(edgeId)).toBe(false);
      expect(spans(db).spans).toEqual([]);
      expect(copyId).toBeGreaterThan(0);
    });
  });

  it("hides copies of set-aside edge evidence across state, spans, and sides", () => {
    const freeDoc = addDocument(home, { name: "free-notes.txt", text: "Used Ledgerline at Gullwing Ferries." }, at);
    const secondDoc = addDocument(home, { name: "second-notes.txt", text: "Second free note about Ledgerline." }, at);

    withBoth((db) => {
      const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "owner_confirmed" }, { db, now: NOW });
      const role = upsertCareerNode({ kind: "role", name: "Systems developer", validFrom: "2019", validTo: "2022", confirmationState: "owner_confirmed" }, { db, now: NOW });
      const edge = linkCareerNodes({ fromId: skill.id, toId: role.id, relation: "uses_skill", confirmationState: "owner_confirmed" }, { db, now: NOW });
      const orig = addCareerEvidence({ nodeId: role.id }, { sourceKind: "document", source: `${freeDoc.link}#line=1`, passage: "Original set-aside note." }, { db, now: NOW });
      const copy = addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${freeDoc.link}#line=1`, passage: "Copied set-aside note." }, { db, now: NOW });
      db.prepare("INSERT INTO piece_copy (copy_id, original_id) VALUES (?, ?)").run(copy.id, orig.id);
      // Set aside ONLY the original.
      db.prepare("INSERT INTO evidence_set_aside (evidence_id, suggestion_id, at) VALUES (?, 1, ?)").run(orig.id, NOW);

      // spans(): copy of set-aside evidence must not be counted in sources or surfaced as paper.
      const s1 = spans(db).spans.find((one) => one.edge === edge.id);
      expect(s1).toMatchObject({ sources: 0, paper: null });

      // sides.ts heldBack(): copy of set-aside edge evidence must be redacted even when the confirmed edge itself shows.
      const redacted = heldBack(db)(`sosia:evidence/${copy.id}`, { skill: false, sources: ["document"], print: "p", title: "Copied set-aside note.", text: "secret" });
      expect(redacted.title).toBe("Held until you let it in");
      expect(redacted.text).toBe("");

      // On an unconfirmed edge resting solely on the set-aside copy, state.ts treats the edge as held.
      const skill2 = upsertCareerNode({ kind: "skill", name: "HarbourSQL", confirmationState: "proposed" }, { db, now: NOW });
      const edge2 = linkCareerNodes({ fromId: skill2.id, toId: role.id, relation: "uses_skill", confirmationState: "proposed" }, { db, now: NOW });
      const copy2 = addCareerEvidence({ edgeId: edge2.id }, { sourceKind: "document", source: `${secondDoc.link}#line=1`, passage: "Unconfirmed copy." }, { db, now: NOW });
      db.prepare("INSERT INTO piece_copy (copy_id, original_id) VALUES (?, ?)").run(copy2.id, orig.id);
      expect(statesFor(db)({ edgeId: edge2.id }).state).toBe("held");
      expect(edgeStates(db).get(edge2.id)?.state).toBe("held");
    });
  });

  it("does not keep an edge stuck held in state.ts when format-10 held_evidence.source points to a free paper", () => {
    const freeDoc = addDocument(home, { name: "free-paper.txt", text: "Free paper words." }, at);
    withBoth((db) => {
      const skill = upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "proposed" }, { db, now: NOW });
      const role = upsertCareerNode({ kind: "role", name: "Systems developer", validFrom: "2019", validTo: "2022", confirmationState: "owner_confirmed" }, { db, now: NOW });
      const edge = linkCareerNodes({ fromId: skill.id, toId: role.id, relation: "uses_skill", confirmationState: "proposed" }, { db, now: NOW });
      const ev = addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${freeDoc.link}#line=1`, passage: "Free paper words." }, { db, now: NOW });
      db.prepare("INSERT INTO held_evidence (evidence_id, recording_id, reason, source) VALUES (?, NULL, ?, ?)").run(ev.id, "it quotes a held paper", freeDoc.link);

      expect(statesFor(db)({ edgeId: edge.id }).state).toBe("waits");
      expect(edgeStates(db).get(edge.id)?.state).toBe("waits");
      expect(edgesShown(db, "owner")(edge.id)).toBe(true);
    });
  });
});
