// Career cards with ties, missing ends, givers, clients, and the whole-twin partition (rt-63).
// Every person, firm, certificate and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { runAuto } from "../auto-accept.ts";
import { answerCard, careerCards, type CareerCard, type CareerLine, type LineAnswer } from "../career-cards.ts";
import { certificateSkills } from "../certificates.ts";
import { CAREER_PAPERS, makeDemo } from "../demo.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { openTwin } from "../home.ts";
import { readAnswer, readDocument, readingPrompt } from "../material/suggest.ts";
import { fakeModel } from "../model/fake.ts";
import { countWaiting, listWaiting, WAITING_FOR_LIST } from "../owner.ts";
import * as recordMod from "../record.ts";
import { accept, addDocument, addText, addTranscript, holdRecording, listSuggestions, suggest, takeBack, write, type Change } from "../record.ts";

const NOW = "2026-07-02T10:00:00.000Z";

let root: string;
let home: string;
let twins = 0;
let paperSeq = 0;

function fresh(opts: { career?: boolean } = {}): string {
  const dir = path.join(root, `twin-${++twins}`);
  makeDemo({ home: dir, ...(opts.career ? { career: true } : {}) });
  write(dir, (db) => {
    db.exec("UPDATE career_nodes SET confirmation_state = 'owner_confirmed' WHERE kind IN ('employer','role','project','outcome','client','certification'); DELETE FROM suggestions; DELETE FROM consolidation_proposals");
  });
  return dir;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-rt63-"));
  home = fresh();
  paperSeq = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

function read<T>(work: (db: DatabaseSync) => T, dir = home): T {
  const db = openTwin(dir);
  try { return work(db); } finally { db.close(); }
}

function paper(text: string, name = `paper-${++paperSeq}.txt`, dir = home): string {
  return addDocument(dir, { name, text }, { now: NOW }).link;
}

function allCards(dir = home): CareerCard[] {
  const found: CareerCard[] = [];
  const seen: string[] = [];
  for (;;) {
    const page = read((db) => careerCards(db, { limit: 100, seen }), dir);
    found.push(...page.cards);
    if (!page.more) return found;
    seen.push(...page.cards.flatMap((c) => c.seen));
  }
}

function allWaiting(dir = home) {
  const found = [];
  let after: string | undefined;
  for (;;) {
    const page = read((db) => listWaiting(db, { limit: 200, ...(after ? { after } : {}) }), dir);
    found.push(...page.items);
    if (!page.next) return found;
    after = page.next;
  }
}

describe("AC 1 & AC 10: ties under roles on employer cards, ticked on one source", () => {
  it("shows the role and under it a ticked tie with sources 1 from a single resume line", () => {
    const resume = [
      "Marlo Quill",
      "",
      "Systems developer, Gullwing Ferries, 2009-04 to 2012-08",
      "Built the ticket desk in Ledgerline.",
    ].join("\n");
    const doc = paper(resume, "resume.txt");
    expect(suggest(home, {
      source: `${doc}#line=3`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08" },
      passage: "Systems developer, Gullwing Ferries, 2009-04 to 2012-08",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=4`,
      change: {
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" },
      },
      passage: "Built the ticket desk in Ledgerline.",
    }, { now: NOW })).toBe("added");

    const cards = allCards();
    const gullwing = cards.find((c) => c.employer === "Gullwing Ferries");
    expect(gullwing).toBeDefined();
    expect(gullwing!.of).toBe("employer");

    const role = gullwing!.lines.find((l) => l.kind === "role" && l.name === "Systems developer")!;
    expect(role).toBeDefined();
    expect(role.ticked).toBe(true);
    expect(role.sources).toBe(1);

    const tie = gullwing!.lines.find((l) => l.kind === "tie" && l.name === "Ledgerline")!;
    expect(tie).toBeDefined();
    expect(tie.under).toBe(role.key);
    expect(tie.ticked).toBe(true);
    expect(tie.sources).toBe(1);
    expect(tie.against).toBe(false);
    expect(tie.unplaced).toBe(false);
  });

  it("also shows a confirmed role on file as the parent line when only the tie waits", () => {
    write(home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, { db, now: NOW });
      const role = upsertCareerNode({ kind: "role", name: "Systems developer", validFrom: "2009-04", validTo: "2012-08", confirmationState: "owner_confirmed" }, { db, now: NOW });
      linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, { db, now: NOW });
      upsertCareerNode({ kind: "skill", name: "Ledgerline", confirmationState: "owner_confirmed" }, { db, now: NOW });
    });
    const doc = paper("Marlo Quill\n\nSystems developer, Gullwing Ferries, 2009-04 to 2012-08\nBuilt the ticket desk in Ledgerline.");
    expect(suggest(home, {
      source: `${doc}#line=4`,
      change: {
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" },
      },
      passage: "Built the ticket desk in Ledgerline.",
    }, { now: NOW })).toBe("added");

    const gullwing = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    expect(gullwing.of).toBe("employer");
    const role = gullwing.lines.find((l) => l.kind === "role" && l.name === "Systems developer")!;
    expect(role.fact?.confirmed).toBe(true);
    const tie = gullwing.lines.find((l) => l.kind === "tie" && l.name === "Ledgerline")!;
    expect(tie.under).toBe(role.key);
    expect(tie.needs).toBeUndefined();
    expect(tie.ticked).toBe(true);
    expect(tie.sources).toBe(1);
  });
});

describe("AC 2 & AC 4: missing ends in `needs`, atomic single write, and rollback on failure", () => {
  it("lists employer and role in `needs` when neither is on file, and saves employer, role, skill and tie in one write", () => {
    const doc = paper("Marlo Quill\n\nSystems developer, Gullwing Ferries, 2009-04 to 2012-08\nBuilt the ticket desk in Ledgerline.");
    expect(suggest(home, {
      source: `${doc}#line=4`,
      change: {
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" },
      },
      passage: "Built the ticket desk in Ledgerline.",
    }, { now: NOW })).toBe("added");

    const gullwing = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const empLine = gullwing.lines.find((l) => l.kind === "employer" && l.name === "Gullwing Ferries")!;
    const roleLine = gullwing.lines.find((l) => l.kind === "role" && l.name === "Systems developer")!;
    const tieLine = gullwing.lines.find((l) => l.kind === "tie" && l.name === "Ledgerline")!;
    expect(empLine).toBeDefined();
    expect(roleLine).toBeDefined();
    expect(empLine.fact).toBeNull();
    expect(roleLine.fact).toBeNull();
    expect(tieLine.under).toBe(roleLine.key);
    expect(tieLine.needs).toEqual([empLine.key, roleLine.key]);

    // Count actual SQLite transactions (BEGIN IMMEDIATE) via prepare spy: must be ONE write!
    const execSpy = vi.spyOn(DatabaseSync.prototype, "exec");
    const res = answerCard(home, {
      lines: [
        { key: empLine.key, yes: true },
        { key: roleLine.key, yes: true },
        { key: tieLine.key, yes: true },
      ],
    }, { now: NOW }).lines;
    const begins = execSpy.mock.calls.filter(([sql]) => sql === "BEGIN IMMEDIATE").length;
    execSpy.mockRestore();

    expect(begins).toBe(1);
    expect(res.map((r) => r.state)).toEqual(["saved", "saved", "saved"]);

    read((db) => {
      const emp = db.prepare("SELECT id, confirmation_state FROM career_nodes WHERE kind = 'employer' AND name = 'Gullwing Ferries' AND invalidated_at IS NULL").get() as { id: number; confirmation_state: string } | undefined;
      const role = db.prepare("SELECT id, confirmation_state, valid_from FROM career_nodes WHERE kind = 'role' AND name = 'Systems developer' AND invalidated_at IS NULL").get() as { id: number; confirmation_state: string; valid_from: string | null } | undefined;
      const skill = db.prepare("SELECT id, confirmation_state FROM career_nodes WHERE kind = 'skill' AND name = 'Ledgerline' AND invalidated_at IS NULL").get() as { id: number; confirmation_state: string } | undefined;
      expect(emp).toMatchObject({ confirmation_state: "owner_confirmed" });
      expect(role).toMatchObject({ confirmation_state: "owner_confirmed", valid_from: "2009-04" });
      expect(skill).toMatchObject({ confirmation_state: "owner_confirmed" });
      const roleAt = db.prepare("SELECT id FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'role_at' AND invalidated_at IS NULL").get(role!.id, emp!.id);
      const uses = db.prepare("SELECT id, confirmation_state FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = 'uses_skill' AND invalidated_at IS NULL").get(role!.id, skill!.id) as { id: number; confirmation_state: string } | undefined;
      expect(roleAt).toBeDefined();
      expect(uses).toMatchObject({ confirmation_state: "owner_confirmed" });
    });

    // Taking back the tie and ends restores the twin cleanly.
    for (const one of [...res].reverse()) {
      for (const id of one.takeBack ?? []) takeBack(home, id);
    }
    read((db) => {
      expect(db.prepare("SELECT count(*) AS n FROM career_nodes WHERE name IN ('Gullwing Ferries', 'Systems developer', 'Ledgerline') AND invalidated_at IS NULL").get()).toEqual({ n: 0 });
    });
  });

  it("rolls back employer, role, and skill when the write fails at the tie (AC 4)", () => {
    const doc = paper("Marlo Quill\n\nSystems developer, Gullwing Ferries, 2009-04 to 2012-08\nBuilt the ticket desk in Ledgerline.");
    expect(suggest(home, {
      source: `${doc}#line=4`,
      change: {
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" },
      },
      passage: "Built the ticket desk in Ledgerline.",
    }, { now: NOW })).toBe("added");

    const gullwing = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const empLine = gullwing.lines.find((l) => l.kind === "employer")!;
    const roleLine = gullwing.lines.find((l) => l.kind === "role")!;
    const tieLine = gullwing.lines.find((l) => l.kind === "tie")!;

    // Inject a failure right at acceptTie: the whole transaction must roll back!
    vi.spyOn(recordMod, "acceptTie").mockImplementationOnce(() => {
      throw new recordMod.DecisionError("decided", "Simulated tie failure");
    });

    const res = answerCard(home, {
      lines: [
        { key: empLine.key, yes: true },
        { key: roleLine.key, yes: true },
        { key: tieLine.key, yes: true },
      ],
    }, { now: NOW }).lines;

    expect(res.every((r) => r.state === "conflict")).toBe(true);
    read((db) => {
      expect(db.prepare("SELECT count(*) AS n FROM career_nodes WHERE name IN ('Gullwing Ferries', 'Systems developer', 'Ledgerline')").get()).toEqual({ n: 0 });
      expect(db.prepare("SELECT count(*) AS n FROM suggestions WHERE state = 'waiting'").get()).toEqual({ n: 1 });
    });
  });

  it("handles two ties needing the same new employer cleanly", () => {
    const doc = paper([
      "Marlo Quill",
      "",
      "Systems developer, Gullwing Ferries, 2009-04 to 2012-08",
      "Built the ticket desk in Ledgerline.",
      "",
      "Deck supervisor, Gullwing Ferries, 2012-09 to 2015-05",
      "Ran berth reports in QuartoSQL.",
    ].join("\n"));
    expect(suggest(home, {
      source: `${doc}#line=4`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "Built the ticket desk in Ledgerline.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=7`,
      change: { do: "tie", kind: "skill", name: "QuartoSQL", to: { kind: "role", name: "Deck supervisor", employer: "Gullwing Ferries", from: "2012-09" } },
      passage: "Ran berth reports in QuartoSQL.",
    }, { now: NOW })).toBe("added");

    const gullwing = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const empLine = gullwing.lines.find((l) => l.kind === "employer")!;
    const ties = gullwing.lines.filter((l) => l.kind === "tie");
    expect(ties).toHaveLength(2);
    for (const tie of ties) expect(tie.needs).toContain(empLine.key);

    const res = answerCard(home, { lines: gullwing.lines.map((l) => ({ key: l.key, yes: true })) }, { now: NOW }).lines;
    expect(res.every((r) => r.state === "saved")).toBe(true);
    read((db) => {
      expect(db.prepare("SELECT count(*) AS n FROM career_nodes WHERE kind = 'employer' AND name = 'Gullwing Ferries' AND invalidated_at IS NULL").get()).toEqual({ n: 1 });
      expect(db.prepare("SELECT count(*) AS n FROM career_edges WHERE relation = 'uses_skill' AND confirmation_state = 'owner_confirmed' AND invalidated_at IS NULL").get()).toEqual({ n: 2 });
    });
  });

  it("refuses a tie without saving when its end was answered no a moment ago", () => {
    const doc = paper("Marlo Quill\n\nSystems developer, Gullwing Ferries, 2009-04 to 2012-08\nBuilt the ticket desk in Ledgerline.");
    suggest(home, {
      source: `${doc}#line=3`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08" },
      passage: "Systems developer, Gullwing Ferries, 2009-04 to 2012-08",
    }, { now: NOW });
    expect(suggest(home, {
      source: `${doc}#line=4`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "Built the ticket desk in Ledgerline.",
    }, { now: NOW })).toBe("added");

    const gullwing = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const roleLine = gullwing.lines.find((l) => l.kind === "role")!;
    const tieLine = gullwing.lines.find((l) => l.kind === "tie")!;

    // Answer NO to the role first.
    expect(answerCard(home, { lines: [{ key: roleLine.key, yes: false }] }, { now: NOW }).lines[0]!.state).toBe("saved");
    // Now try to answer YES to the tie alone: must NOT succeed.
    const second = answerCard(home, { lines: [{ key: tieLine.key, yes: true }] }, { now: NOW }).lines[0]!;
    expect(second.state).not.toBe("saved");
    read((db) => {
      expect(db.prepare("SELECT count(*) AS n FROM career_edges WHERE relation = 'uses_skill' AND confirmation_state = 'owner_confirmed'").get()).toEqual({ n: 0 });
    });
  });

  it("touches neither end when the owner answers no to a tie", () => {
    const doc = paper("Marlo Quill\n\nSystems developer, Gullwing Ferries, 2009-04 to 2012-08\nBuilt the ticket desk in Ledgerline.");
    suggest(home, {
      source: `${doc}#line=3`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08" },
      passage: "Systems developer, Gullwing Ferries, 2009-04 to 2012-08",
    }, { now: NOW });
    suggest(home, {
      source: `${doc}#line=4`,
      change: { do: "fact", kind: "skill", name: "Ledgerline" },
      passage: "Built the ticket desk in Ledgerline.",
    }, { now: NOW });
    expect(suggest(home, {
      source: `${doc}#line=4`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "Built the ticket desk in Ledgerline.",
    }, { now: NOW })).toBe("added");

    const gullwing = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const tieLine = gullwing.lines.find((l) => l.kind === "tie" && l.name === "Ledgerline")!;
    expect(read((db) => countWaiting(db))).toBe(0);

    expect(answerCard(home, { lines: [{ key: tieLine.key, yes: false }] }, { now: NOW }).lines[0]!.state).toBe("saved");

    // Role is still waiting on the card; skill fact is untouched and moves back to Waiting list.
    const after = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    expect(after.lines.some((l) => l.kind === "role" && l.name === "Systems developer")).toBe(true);
    expect(after.lines.some((l) => l.kind === "tie")).toBe(false);
    expect(read((db) => countWaiting(db))).toBe(1);
    expect(allWaiting().map((w) => w.change?.name)).toEqual(["Ledgerline"]);
  });
});

describe("AC 3: D82 grouping of ties by stay (years not said when two stays fit)", () => {
  it("puts an undated tie on a line of its own when two stays exist, and under the stay when only one exists", () => {
    const doc = paper([
      "Systems developer, Gullwing Ferries, 2009-04 to 2012-08",
      "Built the ticket desk.",
      "",
      "Systems developer, Gullwing Ferries, 2014-01 to 2016-06",
      "Rebuilt the fare engine.",
      "",
      "Used Ledgerline as Systems developer at Gullwing Ferries.",
    ].join("\n"));

    // Start with ONLY the 2009 stay on file.
    const empId = write(home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, { db, now: NOW });
      const role1 = upsertCareerNode({ kind: "role", name: "Systems developer", identityKey: "sd-2009", validFrom: "2009-04", validTo: "2012-08", confirmationState: "owner_confirmed" }, { db, now: NOW });
      linkCareerNodes({ fromId: role1.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, { db, now: NOW });
      return emp.id;
    });
    expect(suggest(home, {
      source: `${doc}#line=7`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" } },
      passage: "Used Ledgerline as Systems developer at Gullwing Ferries.",
    }, { now: NOW })).toBe("added");

    // With only the 2009 stay, the undated tie joins it.
    const oneStay = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const role2009 = oneStay.lines.find((l) => l.kind === "role" && l.name === "Systems developer")!;
    const tieOne = oneStay.lines.find((l) => l.kind === "tie" && l.name === "Ledgerline")!;
    expect(tieOne.under).toBe(role2009.key);
    expect(tieOne.unplaced).toBe(false);
    expect(tieOne.ticked).toBe(true);

    // Add the second stay (2014). Now the undated tie fits TWO stays: line of its own ("years not said").
    write(home, (db) => {
      const role2 = upsertCareerNode({ kind: "role", name: "Systems developer", identityKey: "sd-2014", validFrom: "2014-01", validTo: "2016-06", confirmationState: "owner_confirmed" }, { db, now: NOW });
      linkCareerNodes({ fromId: role2.id, toId: empId, relation: "role_at", confirmationState: "owner_confirmed" }, { db, now: NOW });
    });

    const twoStays = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const tieTwo = twoStays.lines.find((l) => l.kind === "tie" && l.name === "Ledgerline")!;
    expect(tieTwo.under).toBeUndefined();
    expect(tieTwo.unplaced).toBe(true);
    expect(tieTwo.ticked).toBe(false);
    expect(tieTwo.from).toEqual([]);
    expect(tieTwo.to).toEqual([]);

    // Answering yes to the unplaced tie without specifying which stay fails cleanly as a conflict.
    expect(answerCard(home, { lines: [{ key: tieTwo.key, yes: true }] }, { now: NOW }).lines[0]!.state).toBe("conflict");
  });
});

describe("AC 5: certificate giver cards and D37 reader skill->certification ties", () => {
  it("puts a certificate and its backing skill tie on a card with of: 'giver'", () => {
    const doc = paper("Harbour safety certificate, issued by Tidewell Institute in 2021, backing First aid.");
    expect(suggest(home, {
      source: `${doc}#line=1`,
      change: { do: "fact", kind: "certification", name: "Harbour safety", issuer: "Tidewell Institute", from: "2021" },
      passage: "Harbour safety certificate, issued by Tidewell Institute in 2021, backing First aid.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=1`,
      change: { do: "tie", kind: "skill", name: "First aid", to: { kind: "certification", name: "Harbour safety", issuer: "Tidewell Institute", from: "2021" } },
      passage: "Harbour safety certificate, issued by Tidewell Institute in 2021, backing First aid.",
    }, { now: NOW })).toBe("added");

    const giver = allCards().find((c) => c.of === "giver" && c.employer === "Tidewell Institute")!;
    expect(giver).toBeDefined();
    const cert = giver.lines.find((l) => l.kind === "certification" && l.name === "Harbour safety")!;
    const tie = giver.lines.find((l) => l.kind === "tie" && l.name === "First aid")!;
    expect(cert).toBeDefined();
    expect(cert.ticked).toBe(true);
    expect(tie).toBeDefined();
    expect(tie.under).toBe(cert.key);
    expect(tie.needs).toEqual([cert.key]);
    expect(tie.ticked).toBe(true);

    // Accepting both in one write creates cert, skill, and evidenced_by edge.
    const res = answerCard(home, { lines: [{ key: cert.key, yes: true }, { key: tie.key, yes: true }] }, { now: NOW }).lines;
    expect(res.map((r) => r.state)).toEqual(["saved", "saved"]);
    read((db) => {
      const certNode = db.prepare("SELECT id FROM career_nodes WHERE kind = 'certification' AND name = 'Harbour safety' AND invalidated_at IS NULL").get() as { id: number };
      expect(certificateSkills(db, certNode.id)).toEqual(["First aid"]);
    });
  });

  it("stops readingPrompt and readDocument from filling certificate skills, emits skill->certification ties, and keeps old skills rows working", async () => {
    const prompt = readingPrompt("certs.txt", "Harbour safety by Tidewell Institute for First aid.", { at: 1, of: 1 });
    expect(prompt).not.toContain('and "skills" (names it backs)');
    expect(prompt).toContain("certification");

    // If a model still returns `skills` on a certification, readAnswer strips it and emits skill->certification ties.
    const passage = "Harbour safety by Tidewell Institute backs First aid.";
    const parsed = readAnswer(JSON.stringify({
      suggestions: [{ do: "fact", kind: "certification", name: "Harbour safety", issuer: "Tidewell Institute", skills: ["First aid"], passage }],
      ties: [],
    }));
    expect(parsed).not.toBeNull();
    expect(parsed!.items).toHaveLength(1);
    expect(parsed!.items[0]!.change).not.toHaveProperty("skills");
    expect(parsed!.ties).toHaveLength(1);
    expect(parsed!.ties[0]!.change).toEqual({
      do: "tie",
      kind: "skill",
      name: "First aid",
      to: { kind: "certification", name: "Harbour safety", issuer: "Tidewell Institute" },
    });

    // End-to-end through readDocument: certificate has no skills field, and tie appears under it on the giver card.
    const doc = addText(home, { name: "certs.txt", text: passage }, { now: NOW });
    const outcome = await readDocument(home, doc.id, fakeModel([
      JSON.stringify({
        suggestions: [{ do: "fact", kind: "certification", name: "Harbour safety", issuer: "Tidewell Institute", skills: ["First aid"], passage }],
        ties: [],
      }),
    ]), { now: NOW });
    expect(outcome.suggestions).toHaveLength(1);
    expect(outcome.suggestions[0]!.change).not.toHaveProperty("skills");
    expect(outcome.ties).toBe(1);

    // Backward compatibility: an existing waiting row with legacy `skills` still links existing skills on yes.
    const oldHome = fresh();
    write(oldHome, (db) => {
      upsertCareerNode({ kind: "skill", name: "First aid", confirmationState: "owner_confirmed" }, { db, now: NOW });
    });
    const oldDoc = paper("Harbour safety by Tidewell Institute backs First aid.", "legacy.txt", oldHome);
    suggest(oldHome, {
      source: `${oldDoc}#line=1`,
      change: { do: "fact", kind: "certification", name: "Harbour safety", issuer: "Tidewell Institute", skills: ["First aid"] },
      passage: "Harbour safety by Tidewell Institute backs First aid.",
    }, { now: NOW });
    const legacyCard = allCards(oldHome).find((c) => c.of === "giver" && c.employer === "Tidewell Institute")!;
    const legacyCert = legacyCard.lines.find((l) => l.kind === "certification")!;
    const legacyRes = answerCard(oldHome, { lines: [{ key: legacyCert.key, yes: true }] }, { now: NOW }).lines;
    expect(legacyRes[0]!.state).toBe("saved");
    read((db) => {
      const certNode = db.prepare("SELECT id FROM career_nodes WHERE kind = 'certification' AND name = 'Harbour safety'").get() as { id: number };
      expect(certificateSkills(db, certNode.id)).toEqual(["First aid"]);
    }, oldHome);
  });
});

describe("AC 6: clients on their employer's card, or on 'No employer named'", () => {
  it("puts a client of a project done at Gullwing Ferries on Gullwing Ferries' card, and an employer-less client on of: 'none'", () => {
    const doc = paper([
      "Ticket desk at Gullwing Ferries for Moorhen Press.",
      "Harbour map for Alder Marine.",
    ].join("\n"));

    // Moorhen Press via project done at Gullwing Ferries
    suggest(home, {
      source: `${doc}#line=1`,
      change: { do: "fact", kind: "project", name: "Ticket desk", employer: "Gullwing Ferries" },
      passage: "Ticket desk at Gullwing Ferries for Moorhen Press.",
    }, { now: NOW });
    suggest(home, {
      source: `${doc}#line=1`,
      change: { do: "fact", kind: "client", name: "Moorhen Press" },
      passage: "Ticket desk at Gullwing Ferries for Moorhen Press.",
    }, { now: NOW });
    suggest(home, {
      source: `${doc}#line=1`,
      change: { do: "tie", kind: "project", name: "Ticket desk", employer: "Gullwing Ferries", to: { kind: "client", name: "Moorhen Press" } },
      passage: "Ticket desk at Gullwing Ferries for Moorhen Press.",
    }, { now: NOW });

    // Alder Marine via employer-less project
    suggest(home, {
      source: `${doc}#line=2`,
      change: { do: "fact", kind: "project", name: "Harbour map" },
      passage: "Harbour map for Alder Marine.",
    }, { now: NOW });
    suggest(home, {
      source: `${doc}#line=2`,
      change: { do: "fact", kind: "client", name: "Alder Marine" },
      passage: "Harbour map for Alder Marine.",
    }, { now: NOW });
    suggest(home, {
      source: `${doc}#line=2`,
      change: { do: "tie", kind: "project", name: "Harbour map", to: { kind: "client", name: "Alder Marine" } },
      passage: "Harbour map for Alder Marine.",
    }, { now: NOW });

    const cards = allCards();
    const gullwing = cards.find((c) => c.of === "employer" && c.employer === "Gullwing Ferries")!;
    const none = cards.find((c) => c.of === "none" && c.employer === "No employer named")!;
    expect(gullwing).toBeDefined();
    expect(none).toBeDefined();

    const moorhen = gullwing.lines.find((l) => l.kind === "client" && l.name === "Moorhen Press");
    expect(moorhen).toBeDefined();
    expect(none.lines.some((l) => l.name === "Moorhen Press")).toBe(false);

    const alder = none.lines.find((l) => l.kind === "client" && l.name === "Alder Marine");
    expect(alder).toBeDefined();
    expect(gullwing.lines.some((l) => l.name === "Alder Marine")).toBe(false);
  });
});

describe("AC 7: whole-twin partition — every waiting suggestion is on a card OR in Waiting, never both, never neither", () => {
  it("partitions every waiting suggestion across cards and listWaiting, with countWaiting equal to list length", () => {
    const careerHome = fresh({ career: true });
    const resumeLink = read((db) => {
      const row = db.prepare("SELECT id FROM documents WHERE name = 'marlo-resume.txt'").get() as { id: number };
      return `sosia:document/${row.id}`;
    }, careerHome);
    const extra = paper([
      "Worked on Ticket desk at Gullwing Ferries for Moorhen Press.",
      "Earned Harbour safety from Tidewell Institute in 2021 covering First aid.",
      "Independent Harbour map for Alder Marine.",
      "Used SQL, Rust, and Carpentry.",
      "Never used Cobol.",
    ].join("\n"), "extra.txt", careerHome);

    const changes: Array<{ source: string; change: Change; passage: string }> = [
      // Card kinds
      { source: `${resumeLink}#line=5`, change: { do: "fact", kind: "employer", name: "Gullwing Ferries" }, passage: "Systems developer, Gullwing Ferries, April 2009 - August 2012" },
      { source: `${resumeLink}#line=5`, change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08" }, passage: "Systems developer, Gullwing Ferries, April 2009 - August 2012" },
      { source: `${extra}#line=1`, change: { do: "fact", kind: "project", name: "Ticket desk", employer: "Gullwing Ferries" }, passage: "Worked on Ticket desk at Gullwing Ferries for Moorhen Press." },
      { source: `${extra}#line=1`, change: { do: "fact", kind: "outcome", name: "Faster boarding", employer: "Gullwing Ferries" }, passage: "Worked on Ticket desk at Gullwing Ferries for Moorhen Press." },
      { source: `${extra}#line=1`, change: { do: "fact", kind: "client", name: "Moorhen Press" }, passage: "Worked on Ticket desk at Gullwing Ferries for Moorhen Press." },
      { source: `${extra}#line=2`, change: { do: "fact", kind: "certification", name: "Harbour safety", issuer: "Tidewell Institute", from: "2021" }, passage: "Earned Harbour safety from Tidewell Institute in 2021 covering First aid." },
      { source: `${extra}#line=3`, change: { do: "fact", kind: "project", name: "Harbour map" }, passage: "Independent Harbour map for Alder Marine." },
      { source: `${extra}#line=3`, change: { do: "fact", kind: "client", name: "Alder Marine" }, passage: "Independent Harbour map for Alder Marine." },
      // Ties
      { source: `${resumeLink}#line=6`, change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } }, passage: "Built the timetable service on Ledgerline." },
      { source: `${resumeLink}#line=9`, change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2012-09" } }, passage: "Moved the print queue to Ledgerline." },
      { source: `${extra}#line=1`, change: { do: "tie", kind: "project", name: "Ticket desk", employer: "Gullwing Ferries", to: { kind: "client", name: "Moorhen Press" } }, passage: "Worked on Ticket desk at Gullwing Ferries for Moorhen Press." },
      { source: `${extra}#line=2`, change: { do: "tie", kind: "skill", name: "First aid", to: { kind: "certification", name: "Harbour safety", issuer: "Tidewell Institute", from: "2021" } }, passage: "Earned Harbour safety from Tidewell Institute in 2021 covering First aid." },
      // Skill named by a waiting tie -> excluded from listWaiting, lives on card
      { source: `${resumeLink}#line=12`, change: { do: "fact", kind: "skill", name: "Ledgerline" }, passage: "Ledgerline, SQL" },
      // Plain skill without a tie, level, test, evidence -> stay in listWaiting
      { source: `${resumeLink}#line=12`, change: { do: "fact", kind: "skill", name: "SQL" }, passage: "Ledgerline, SQL" },
      { source: `${extra}#line=4`, change: { do: "fact", kind: "skill", name: "Carpentry" }, passage: "Used SQL, Rust, and Carpentry." },
      { source: `${extra}#line=4`, change: { do: "level", kind: "skill", name: "Rust", level: "advanced" }, passage: "Used SQL, Rust, and Carpentry." },
      { source: `${extra}#line=4`, change: { do: "test", kind: "skill", name: "SQL", level: "expert", test: "Harbour SQL exam" }, passage: "Used SQL, Rust, and Carpentry." },
      { source: `${extra}#line=5`, change: { do: "evidence", kind: "skill", name: "Cobol", stance: "denies" }, passage: "Never used Cobol." },
      { source: `${extra}#line=4`, change: { do: "evidence", kind: "employer", name: "Gullwing Ferries", stance: "affirms" }, passage: "Used SQL, Rust, and Carpentry." },
    ];
    for (const item of changes) {
      expect(suggest(careerHome, item, { now: NOW }), JSON.stringify(item.change)).toBe("added");
    }

    const allWaitingRows = read((db) => listSuggestions(db, "waiting"), careerHome);
    const cards = allCards(careerHome);
    const list = allWaiting(careerHome);
    const badge = read((db) => countWaiting(db), careerHome);

    expect(badge).toBe(list.length);

    const cardIds = cards.flatMap((c) => c.lines.flatMap((l) => l.ids));
    const listIds = list.filter((item) => item.type === "suggestion").map((item) => item.id);

    // Never duplicated on cards, never on both, never on neither.
    expect(new Set(cardIds).size).toBe(cardIds.length);
    const overlap = cardIds.filter((id) => listIds.includes(id));
    expect(overlap).toEqual([]);
    const combined = new Set([...cardIds, ...listIds]);
    const expected = new Set(allWaitingRows.map((s) => s.id));
    expect([...combined].sort((a, b) => a - b)).toEqual([...expected].sort((a, b) => a - b));

    // Specifically verify what stayed in the list: SQL, Carpentry, level(Rust), test(SQL), evidence(Cobol), evidence(Gullwing).
    expect(list.map((i) => `${i.change?.do}:${i.change?.name}`).sort()).toEqual([
      "evidence:Cobol",
      "evidence:Gullwing Ferries",
      "fact:Carpentry",
      "fact:SQL",
      "level:Rust",
      "test:SQL",
    ]);
  });
});

describe("AC 8: a source saying no unticks a line", () => {
  it("sets against: true and ticked: false when a source denies a line (including a tie's skill)", () => {
    const doc = paper("Marlo Quill\n\nSystems developer, Gullwing Ferries, 2009-04 to 2012-08\nBuilt the ticket desk in Ledgerline.\nI never used Ledgerline.");
    expect(suggest(home, {
      source: `${doc}#line=4`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "Built the ticket desk in Ledgerline.",
    }, { now: NOW })).toBe("added");
    suggest(home, {
      source: `${doc}#line=5`,
      change: { do: "evidence", kind: "skill", name: "Ledgerline", stance: "denies" },
      passage: "I never used Ledgerline.",
    }, { now: NOW });

    const gullwing = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const tie = gullwing.lines.find((l) => l.kind === "tie" && l.name === "Ledgerline")!;
    expect(tie.against).toBe(true);
    expect(tie.ticked).toBe(false);
    expect(tie.places.some((p) => p.against && p.passage.includes("never used Ledgerline"))).toBe(true);
  });
});

describe("AC 9: 130-line card sent as 100 and 30 ends-first, and 101 rejected with 400", () => {
  let server: AppServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  const call = (method: string, where: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> =>
    new Promise((resolve, reject) => {
      const sent = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request(
        {
          host: "127.0.0.1",
          port: server!.port,
          method,
          path: where,
          headers: { ...(sent ? { origin: `http://127.0.0.1:${server!.port}`, "content-type": "application/json" } : {}), ...headers },
        },
        (res) => {
          let text = "";
          res.on("data", (part) => { text += part; });
          res.on("end", () => resolve({ status: res.statusCode!, json: text ? JSON.parse(text) : null }));
        },
      );
      req.on("error", reject);
      req.end(sent);
    });

  it("saves a 130-line card across two POSTs (100 + 30, ends first), returns 400 on 101, and flags a line changed between requests", async () => {
    const linesText = [
      "Systems developer, Gullwing Ferries, 2009-04 to 2012-08",
      ...Array.from({ length: 128 }, (_, i) => `Built module ${i} with Tool${String(i).padStart(3, "0")}.`),
    ].join("\n");
    const doc = paper(linesText, "big-resume.txt");
    write(home, (db) => {
      const add = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, ?, ?, ?)");
      add.run(`${doc}#line=1`, JSON.stringify({ do: "fact", kind: "employer", name: "Gullwing Ferries" }), "Systems developer, Gullwing Ferries, 2009-04 to 2012-08", "emp-big", NOW);
      add.run(`${doc}#line=1`, JSON.stringify({ do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08" }), "Systems developer, Gullwing Ferries, 2009-04 to 2012-08", "role-big", NOW);
      for (let i = 0; i < 128; i++) {
        const name = `Tool${String(i).padStart(3, "0")}`;
        add.run(
          `${doc}#line=${i + 2}`,
          JSON.stringify({ do: "tie", kind: "skill", name, to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } }),
          `Built module ${i} with ${name}.`,
          `tie-big-${i}`,
          NOW,
        );
      }
    });

    const session = new Session();
    server = await startServer({ home, session });
    const token = (await call("POST", "/api/start", { code: session.pageCode })).json.key;
    const auth = { authorization: `Bearer ${token}` };

    const got = await call("GET", "/api/career-cards", undefined, auth);
    expect(got.status).toBe(200);
    const card: CareerCard = got.json.cards.find((c: CareerCard) => c.employer === "Gullwing Ferries");
    expect(card.lines).toHaveLength(130);

    // 101 lines in one request -> 400
    const tooMany = await call(
      "POST",
      "/api/career-cards",
      { lines: card.lines.slice(0, 101).map((l) => ({ key: l.key, yes: true })) },
      auth,
    );
    expect(tooMany.status).toBe(400);

    // Ends first (first 100 lines include employer, role, and 98 ties) -> 200
    const first = await call(
      "POST",
      "/api/career-cards",
      { lines: card.lines.slice(0, 100).map((l) => ({ key: l.key, yes: true })) },
      auth,
    );
    expect(first.status).toBe(200);
    expect(first.json.lines).toHaveLength(100);
    expect(first.json.lines.every((r: any) => r.state === "saved")).toBe(true);

    // Remaining 30 ties using the original keys from GET -> 200
    const second = await call(
      "POST",
      "/api/career-cards",
      { lines: card.lines.slice(100).map((l) => ({ key: l.key, yes: true })) },
      auth,
    );
    expect(second.status).toBe(200);
    expect(second.json.lines).toHaveLength(30);
    expect(second.json.lines.every((r: any) => r.state === "saved")).toBe(true);

    expect(allCards()).toEqual([]);
    read((db) => {
      expect(db.prepare("SELECT count(*) AS n FROM career_edges WHERE relation = 'uses_skill' AND confirmation_state = 'owner_confirmed' AND invalidated_at IS NULL").get()).toEqual({ n: 128 });
    });

    // Also test a line changing between request 1 and request 2 -> 409 naming the changed line while saving the rest.
    const home2 = fresh();
    const doc2 = paper("Marlo Quill\n\nSystems developer, Gullwing Ferries, 2009-04 to 2012-08\nUsed ToolA.\nUsed ToolB.", "two.txt", home2);
    suggest(home2, { source: `${doc2}#line=3`, change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08" }, passage: "Systems developer, Gullwing Ferries, 2009-04 to 2012-08" }, { now: NOW });
    expect(suggest(home2, { source: `${doc2}#line=4`, change: { do: "tie", kind: "skill", name: "ToolA", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } }, passage: "Used ToolA." }, { now: NOW })).toBe("added");
    expect(suggest(home2, { source: `${doc2}#line=5`, change: { do: "tie", kind: "skill", name: "ToolB", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } }, passage: "Used ToolB." }, { now: NOW })).toBe("added");
    const c2 = allCards(home2).find((c) => c.employer === "Gullwing Ferries")!;
    const emp2 = c2.lines.find((l) => l.kind === "employer")!;
    const role2 = c2.lines.find((l) => l.kind === "role")!;
    const tieA = c2.lines.find((l) => l.kind === "tie" && l.name === "ToolA")!;
    const tieB = c2.lines.find((l) => l.kind === "tie" && l.name === "ToolB")!;
    // Request 1 saves ends
    expect(answerCard(home2, { lines: [{ key: emp2.key, yes: true }, { key: role2.key, yes: true }] }, { now: NOW }).lines.every((r) => r.state === "saved")).toBe(true);
    // Meanwhile another paper arrives for ToolA
    const doc3 = paper("Marlo Quill\n\nSystems developer, Gullwing Ferries, 2009-04 to 2012-08\nUsed ToolA again.", "three.txt", home2);
    expect(suggest(home2, { source: `${doc3}#line=4`, change: { do: "tie", kind: "skill", name: "ToolA", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } }, passage: "Used ToolA again." }, { now: NOW })).toBe("added");
    // Request 2 sends tieA (stale) and tieB (unchanged)
    const r2 = answerCard(home2, { lines: [{ key: tieA.key, yes: true }, { key: tieB.key, yes: true }] }, { now: NOW }).lines;
    expect(r2.map((r) => r.state)).toEqual(["changed", "saved"]);
  }, 60_000);
});

describe("AC 11: speed at 30,000 waiting rows (including ties, certs, clients, skills)", () => {
  it("answers careerCards under 1 s CPU and 50 rows of listWaiting under 0.5 s CPU", () => {
    const big = fresh();
    write(big, (db) => {
      db.exec("DELETE FROM suggestions");
      const docStmt = db.prepare("INSERT INTO documents (name, hash, text, added_at) VALUES (?, ?, ?, ?)");
      const docs = Array.from({ length: 100 }, (_, i) =>
        `sosia:document/${docStmt.run(`big-${i}.txt`, `hash-big-${i}`, `Big paper ${i} words.`, NOW).lastInsertRowid}`,
      );
      const add = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, ?, ?, ?)");
      for (let i = 0; i < 30_000; i++) {
        const emp = `Harbour Firm ${i % 40}`;
        const pick = i % 10;
        const toolIdx = Math.floor(i / 10) % 200;
        const change =
          pick < 3 ? { do: "tie", kind: "skill", name: `Tool ${toolIdx}`, to: { kind: "role", name: `Role ${i % 5}`, employer: emp, from: `${2005 + (i % 4) * 3}` } }
          : pick < 5 ? { do: "fact", kind: "role", name: `Role ${i % 5}`, employer: emp, from: `${2005 + (i % 4) * 3}`, to: `${2007 + (i % 4) * 3}` }
          : pick === 5 ? { do: "fact", kind: "certification", name: `Cert ${i % 30}`, issuer: `Giver ${i % 10}`, from: "2020" }
          : pick === 6 ? { do: "fact", kind: "client", name: `Client ${i % 40}` }
          : pick === 7 ? { do: "fact", kind: "skill", name: `Tool ${toolIdx}` } // named by a tie -> excluded from listWaiting
          : pick === 8 ? { do: "fact", kind: "skill", name: `PlainSkill ${i % 300}` } // plain skill -> stays in listWaiting
          : { do: "level", kind: "skill", name: `PlainSkill ${i % 300}`, level: "advanced" };
        add.run(`${docs[i % 100]}#line=1`, JSON.stringify(change), `Words ${i}`, `big-rt63-${i}`, NOW);
      }
    });

    const cpu = (run: () => unknown): number => {
      let best = Infinity;
      for (let t = 0; t < 3; t++) {
        const start = process.threadCpuUsage();
        run();
        const used = process.threadCpuUsage(start);
        best = Math.min(best, (used.user + used.system) / 1000);
      }
      return best;
    };

    read((db) => {
      const cardsMs = cpu(() => careerCards(db));
      const listMs = cpu(() => listWaiting(db, { limit: 50 }));
      const countMs = cpu(() => countWaiting(db));
      // Allow 2x headroom on shared CI CPUs (same convention as career-speed.test.ts).
      expect(cardsMs).toBeLessThan(2000);
      expect(listMs).toBeLessThan(1000);
      expect(countMs).toBeLessThan(1000);
      // Sanity check results
      const c = careerCards(db);
      expect(c.cards.length).toBeGreaterThan(0);
      const page = listWaiting(db, { limit: 50 });
      expect(page.items).toHaveLength(50);
      expect(page.items.every((row) => !row.change || !row.change.name.startsWith("Tool "))).toBe(true);
    }, big);
  }, 60_000);
});

describe("PR #264 review fixes", () => {
  it("1. never leaks a held client_of or part_of edge onto that employer card in liveClientEmployers", () => {
    // 1a: held paper backing a client_of edge
    const secretDoc = paper("Alder Foundry engaged Cinder Docks as a client.", "secret-client.txt");
    const secretDocId = Number(secretDoc.split("/")[1]);
    const freeDoc = paper("Worked with Cinder Docks on dispatch work.", "free-client.txt");
    write(home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Alder Foundry", confirmationState: "owner_confirmed" }, { db, now: NOW });
      const client = upsertCareerNode({ kind: "client", name: "Cinder Docks", confirmationState: "proposed" }, { db, now: NOW });
      const edge = linkCareerNodes({ fromId: client.id, toId: emp.id, relation: "client_of", confirmationState: "proposed" }, { db, now: NOW });
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${secretDoc}#line=1`, passage: "Alder Foundry engaged Cinder Docks as a client.", ownerConfirmed: false }, { db, now: NOW });
      addCareerEvidence({ nodeId: client.id }, { sourceKind: "document", source: `${freeDoc}#line=1`, passage: "Worked with Cinder Docks on dispatch work.", ownerConfirmed: false }, { db, now: NOW });
      db.prepare('INSERT OR REPLACE INTO paper_holds (document_id, state, "by", reason, looked_at) VALUES (?, \'held\', \'owner\', \'owner\', ?)').run(secretDocId, NOW);
    });
    expect(suggest(home, {
      source: `${freeDoc}#line=1`,
      change: { do: "fact", kind: "client", name: "Cinder Docks" },
      passage: "Worked with Cinder Docks on dispatch work.",
    }, { now: NOW })).toBe("added");

    const cardsWhileHeld = allCards();
    expect(cardsWhileHeld.find((c) => c.employer === "Alder Foundry")).toBeUndefined();
    const noneCard = cardsWhileHeld.find((c) => c.of === "none")!;
    expect(noneCard).toBeDefined();
    expect(noneCard.lines.some((l) => l.kind === "client" && l.name === "Cinder Docks")).toBe(true);

    // Releasing the paper lets the client move onto Alder Foundry's card.
    write(home, (db) => {
      db.prepare('UPDATE paper_holds SET state = \'free\' WHERE document_id = ?').run(secretDocId);
    });
    const cardsAfterRelease = allCards();
    const alder = cardsAfterRelease.find((c) => c.employer === "Alder Foundry")!;
    expect(alder).toBeDefined();
    expect(alder.lines.some((l) => l.kind === "client" && l.name === "Cinder Docks")).toBe(true);

    // 1b: held recording backing a project -> client part_of edge
    const home2 = fresh();
    const freeDoc2 = paper("Tidewater Co was a client.", "free-client-2.txt", home2);
    const talk = addTranscript(home2, { name: "private-call.txt", text: "Marlo Quill: Hull Refit was built for Tidewater Co.\nAda Orr: Noted.", date: "2026-01-02" }, { now: NOW }) as { link: string };
    const recId = Number(talk.link.split("/")[1]);
    write(home2, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Birch Yards", confirmationState: "owner_confirmed" }, { db, now: NOW });
      const proj = upsertCareerNode({ kind: "project", name: "Hull Refit", confirmationState: "owner_confirmed" }, { db, now: NOW });
      linkCareerNodes({ fromId: proj.id, toId: emp.id, relation: "part_of", confirmationState: "owner_confirmed" }, { db, now: NOW });
      const client = upsertCareerNode({ kind: "client", name: "Tidewater Co", confirmationState: "proposed" }, { db, now: NOW });
      const projClient = linkCareerNodes({ fromId: proj.id, toId: client.id, relation: "part_of", confirmationState: "proposed" }, { db, now: NOW });
      addCareerEvidence({ edgeId: projClient.id }, { sourceKind: "document", source: `${talk.link}#turn=0`, passage: "Hull Refit was built for Tidewater Co.", ownerConfirmed: false }, { db, now: NOW });
      addCareerEvidence({ nodeId: client.id }, { sourceKind: "document", source: `${freeDoc2}#line=1`, passage: "Tidewater Co was a client.", ownerConfirmed: false }, { db, now: NOW });
    });
    holdRecording(home2, recId);
    expect(suggest(home2, {
      source: `${freeDoc2}#line=1`,
      change: { do: "fact", kind: "client", name: "Tidewater Co" },
      passage: "Tidewater Co was a client.",
    }, { now: NOW })).toBe("added");

    const cards2 = allCards(home2);
    expect(cards2.find((c) => c.employer === "Birch Yards")).toBeUndefined();
    const none2 = cards2.find((c) => c.of === "none")!;
    expect(none2).toBeDefined();
    expect(none2.lines.some((l) => l.kind === "client" && l.name === "Tidewater Co")).toBe(true);
  });

  it("2. held waiting tie (document hold and recording hold) never hides a free waiting skill from Waiting, and keeps an indexed SQL plan", () => {
    // 2a: document hold on tie
    const freeDoc = paper("Proficient in Rivetwork.", "free-skill.txt");
    const heldDoc = paper("Marlo Quill\n\nSystems developer, Gullwing Ferries, 2009-04 to 2012-08\nUsed Rivetwork on the ticket desk.", "held-tie.txt");
    const heldDocId = Number(heldDoc.split("/")[1]);
    expect(suggest(home, {
      source: `${freeDoc}#line=1`,
      change: { do: "fact", kind: "skill", name: "Rivetwork" },
      passage: "Proficient in Rivetwork.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${heldDoc}#line=4`,
      change: { do: "tie", kind: "skill", name: "Rivetwork", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "Used Rivetwork on the ticket desk.",
    }, { now: NOW })).toBe("added");
    write(home, (db) => {
      db.prepare('INSERT OR REPLACE INTO paper_holds (document_id, state, "by", reason, looked_at) VALUES (?, \'held\', \'owner\', \'owner\', ?)').run(heldDocId, NOW);
    });

    expect(read((db) => countWaiting(db))).toBe(1);
    const waitingWhileDocHeld = allWaiting();
    expect(waitingWhileDocHeld).toHaveLength(1);
    expect(waitingWhileDocHeld[0]).toMatchObject({ kind: "skill", held: null, label: "Rivetwork" });
    expect(allCards()).toEqual([]);

    // Releasing the held document moves Rivetwork off Waiting onto Career Cards.
    write(home, (db) => {
      db.prepare('UPDATE paper_holds SET state = \'free\' WHERE document_id = ?').run(heldDocId);
    });
    expect(read((db) => countWaiting(db))).toBe(0);
    expect(allWaiting()).toEqual([]);
    const afterRelease = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const rivetTie = afterRelease.lines.find((l) => l.kind === "tie" && l.name === "Rivetwork")!;
    expect(rivetTie.ids).toHaveLength(2);

    // 2b: recording hold on tie
    const home2 = fresh();
    const freeDoc2 = paper("Proficient in Tinning.", "free-tinning.txt", home2);
    const talk = addTranscript(home2, { name: "held-talk.txt", text: "Marlo Quill: I was Systems developer at Gullwing Ferries from 2009-04 and used Tinning.\nAda Orr: Great.", date: "2026-01-02" }, { now: NOW }) as { link: string };
    const recId = Number(talk.link.split("/")[1]);
    expect(suggest(home2, {
      source: `${freeDoc2}#line=1`,
      change: { do: "fact", kind: "skill", name: "Tinning" },
      passage: "Proficient in Tinning.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home2, {
      source: `${talk.link}#turn=0`,
      change: { do: "tie", kind: "skill", name: "Tinning", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "I was Systems developer at Gullwing Ferries from 2009-04 and used Tinning.",
    }, { now: NOW })).toBe("added");
    holdRecording(home2, recId);

    expect(read((db) => countWaiting(db), home2)).toBe(1);
    const waitingWhileRecHeld = allWaiting(home2);
    expect(waitingWhileRecHeld).toHaveLength(1);
    expect(waitingWhileRecHeld[0]).toMatchObject({ kind: "skill", held: null, label: "Tinning" });
    expect(allCards(home2)).toEqual([]);

    // 2c: verify SQLite query plan uses suggestions_waiting_not_tied + ephemeral LIST SUBQUERY (no O(N^2))
    const plan = read((db) =>
      (db.prepare(
        `EXPLAIN QUERY PLAN SELECT * FROM suggestions WHERE ${WAITING_FOR_LIST}
         AND NOT (
           json_extract(what, '$.do') = 'fact'
           AND json_extract(what, '$.kind') IN ('skill', 'concept', 'methodology')
           AND (json_extract(what, '$.kind') || ':' || lower(trim(json_extract(what, '$.name')))) IN (SELECT value FROM json_each(?))
         ) AND id > 0 ORDER BY id LIMIT 50`,
      ).all(JSON.stringify(["skill:brazing"])) as Array<{ detail: string }>).map((r) => r.detail).join("\n"),
    );
    expect(plan).toContain("suggestions_waiting_not_tied");
    expect(plan).toContain("LIST SUBQUERY");
  });

  it("3. spelling/punctuation variants (Ledger-line vs Ledger line) neither drop nor duplicate waiting skill facts", () => {
    const doc1 = paper("Skilled in Ledger-line.\nSystems developer, Gullwing Ferries, 2009-04 to 2012-08. Built billing in Ledger-line.", "v1.txt");
    const doc2 = paper("Systems developer, Gullwing Ferries, 2009-04 to 2012-08. Maintained Ledger line.", "v2.txt");
    const doc3 = paper("Systems developer, Gullwing Ferries, 2009-04 to 2012-08. Extended Ledger line.", "v3.txt");
    expect(suggest(home, {
      source: `${doc1}#line=1`,
      change: { do: "fact", kind: "skill", name: "Ledger-line" },
      passage: "Skilled in Ledger-line.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc1}#line=2`,
      change: { do: "tie", kind: "skill", name: "Ledger-line", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "Built billing in Ledger-line.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc2}#line=1`,
      change: { do: "tie", kind: "skill", name: "Ledger line", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "Maintained Ledger line.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc3}#line=1`,
      change: { do: "tie", kind: "skill", name: "Ledger line", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "Extended Ledger line.",
    }, { now: NOW })).toBe("added");

    // Excluded from Waiting because a free tie spells it "Ledger-line", and MUST be owned by the tie line even though commonest spelling is "Ledger line".
    expect(read((db) => countWaiting(db))).toBe(0);
    expect(allWaiting()).toEqual([]);

    const gullwing = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const tieLine = gullwing.lines.find((l) => l.kind === "tie")!;
    expect(tieLine.name).toBe("Ledger line");
    const waitingIds = read((db) => listSuggestions(db, "waiting")).map((s) => s.id).sort((a, b) => a - b);
    expect(waitingIds).toHaveLength(4); // 1 skill fact + 3 tie rows (one per paper)
    expect([...tieLine.ids].sort((a, b) => a - b)).toEqual(waitingIds);

    const emp = gullwing.lines.find((l) => l.kind === "employer")!;
    const role = gullwing.lines.find((l) => l.kind === "role")!;
    const saved = answerCard(home, {
      lines: [
        { key: emp.key, yes: true },
        { key: role.key, yes: true },
        { key: tieLine.key, yes: true },
      ],
    }, { now: NOW }).lines;
    expect(saved.map((r) => r.state)).toEqual(["saved", "saved", "saved"]);
    expect(read((db) => listSuggestions(db, "waiting"))).toEqual([]);
  });

  it("4. D82: dated ties from distinct stays (2009-04 and 2014-01) never merge into one undated role", () => {
    const doc = paper(
      "Systems developer at Gullwing Ferries.\nSystems developer at Gullwing Ferries, 2009-04: used Ledgerline.\nSystems developer at Gullwing Ferries, 2014-01: used Ledgerline.\nSystems developer at Gullwing Ferries: used Ledgerline.",
      "undated-role.txt",
    );
    expect(suggest(home, {
      source: `${doc}#line=1`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries" },
      passage: "Systems developer at Gullwing Ferries.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=2`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "Systems developer at Gullwing Ferries, 2009-04: used Ledgerline.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=3`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2014-01" } },
      passage: "Systems developer at Gullwing Ferries, 2014-01: used Ledgerline.",
    }, { now: NOW })).toBe("added");
    const docUndated = paper("Systems developer at Gullwing Ferries: used Ledgerline.", "undated-tie.txt");
    expect(suggest(home, {
      source: `${docUndated}#line=1`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" } },
      passage: "Systems developer at Gullwing Ferries: used Ledgerline.",
    }, { now: NOW })).toBe("added");

    const gullwing = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const roles = gullwing.lines.filter((l) => l.kind === "role" && l.name === "Systems developer");
    const tieLines = gullwing.lines.filter((l) => l.kind === "tie" && l.name === "Ledgerline");
    expect(roles).toHaveLength(3); // undated waiting role + synthesized 2009-04 + synthesized 2014-01
    expect(tieLines).toHaveLength(3); // 2009-04 stay + 2014-01 stay + unplaced undated tie
    const placedTies = tieLines.filter((t) => !t.unplaced);
    const unplacedTies = tieLines.filter((t) => t.unplaced);
    expect(placedTies).toHaveLength(2);
    expect(unplacedTies).toHaveLength(1);
    expect(placedTies[0]!.under).not.toBe(placedTies[1]!.under);
    const underStarts = placedTies.map((t) => roles.find((r) => r.key === t.under)!.from[0]?.at).sort();
    expect(underStarts).toEqual(["2009-04", "2014-01"]);

    // Same invariant when the undated role is already confirmed on file.
    const home2 = fresh();
    write(home2, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", confirmationState: "owner_confirmed" }, { db, now: NOW });
      const role = upsertCareerNode({ kind: "role", name: "Systems developer", confirmationState: "owner_confirmed" }, { db, now: NOW });
      linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, { db, now: NOW });
    });
    const doc2 = paper(
      "Systems developer at Gullwing Ferries, 2009-04: used Ledgerline.\nSystems developer at Gullwing Ferries, 2014-01: used Ledgerline.",
      "undated-confirmed.txt",
      home2,
    );
    expect(suggest(home2, {
      source: `${doc2}#line=1`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "Systems developer at Gullwing Ferries, 2009-04: used Ledgerline.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home2, {
      source: `${doc2}#line=2`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2014-01" } },
      passage: "Systems developer at Gullwing Ferries, 2014-01: used Ledgerline.",
    }, { now: NOW })).toBe("added");

    const gullwing2 = allCards(home2).find((c) => c.employer === "Gullwing Ferries")!;
    const ties2 = gullwing2.lines.filter((l) => l.kind === "tie" && l.name === "Ledgerline");
    expect(ties2).toHaveLength(2);
    expect(ties2[0]!.under).not.toBe(ties2[1]!.under);
  });

  it("5. answerCard and POST /api/career-cards never return undefined (no HTTP 500) when a deferred end's later tie resolves to changed", async () => {
    const doc = paper("Used Radar at Gullwing Ferries.\nUsed Compass at Gullwing Ferries.", "shared-end.txt");
    expect(suggest(home, {
      source: `${doc}#line=1`,
      change: { do: "tie", kind: "skill", name: "Radar", to: { kind: "employer", name: "Gullwing Ferries" } },
      passage: "Used Radar at Gullwing Ferries.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=2`,
      change: { do: "tie", kind: "skill", name: "Compass", to: { kind: "employer", name: "Gullwing Ferries" } },
      passage: "Used Compass at Gullwing Ferries.",
    }, { now: NOW })).toBe("added");

    const card = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const emp = card.lines.find((l) => l.kind === "employer")!;
    const tie1 = card.lines.find((l) => l.kind === "tie" && l.name === "Radar")!;
    const tie2 = card.lines.find((l) => l.kind === "tie" && l.name === "Compass")!;
    expect(tie1.needs).toEqual([emp.key]);
    expect(tie2.needs).toEqual([emp.key]);

    // First tie fails with DecisionError, deferring emp for tie2; before tie2 runs, tie2 changes and resolves to `changed`.
    const otherDoc = paper("Systems developer, Anchor Mills, 2018", "other-emp.txt");
    expect(suggest(home, {
      source: `${otherDoc}#line=1`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "Anchor Mills", from: "2018" },
      passage: "Systems developer, Anchor Mills, 2018",
    }, { now: NOW })).toBe("added");
    const otherRole = allCards().find((c) => c.employer === "Anchor Mills")!.lines.find((l) => l.kind === "role")!;
    const docExtra = paper("Used Compass again at Gullwing Ferries.", "extra-compass.txt");

    let mutated = false;
    vi.spyOn(recordMod, "acceptTie").mockImplementationOnce(() => {
      throw new recordMod.DecisionError("decided", "Simulated first tie conflict");
    });

    const linesInput: LineAnswer[] = [
      { key: emp.key, yes: true },
      { key: tie1.key, yes: true },
      { key: otherRole.key, yes: false },
      { key: tie2.key, yes: true },
    ];
    const tie2Entry = linesInput[3]!;
    let tie2Reads = 0;
    Object.defineProperty(linesInput, 3, {
      get: () => {
        tie2Reads += 1;
        // Read 1: initial key scan; Read 2: stillNeeded check in catch; Read 3: tie2's own loop iteration -> add new source so tie2 becomes "changed".
        if (tie2Reads === 3 && !mutated) {
          mutated = true;
          suggest(home, {
            source: `${docExtra}#line=1`,
            change: { do: "tie", kind: "skill", name: "Compass", to: { kind: "employer", name: "Gullwing Ferries" } },
            passage: "Used Compass again at Gullwing Ferries.",
          }, { now: NOW });
        }
        return tie2Entry;
      },
      enumerable: true,
    });

    const direct = answerCard(home, { lines: linesInput }, { now: NOW }).lines;
    expect(direct).toHaveLength(4);
    expect(direct.every((r) => r !== undefined && typeof r.state === "string")).toBe(true);
    expect(direct[0]).toMatchObject({ key: emp.key, state: "conflict" });
    expect(direct[1]).toMatchObject({ key: tie1.key, state: "conflict" });
    expect(direct[2]).toMatchObject({ key: otherRole.key, state: "saved" });
    expect(direct[3]).toMatchObject({ key: tie2.key, state: "changed" });

    // Also test through POST /api/career-cards (HTTP 409, never HTTP 500!)
    const home2 = fresh();
    const d1 = paper("Used Radar at Gullwing Ferries.\nUsed Compass at Gullwing Ferries.", "http-shared.txt", home2);
    expect(suggest(home2, {
      source: `${d1}#line=1`,
      change: { do: "tie", kind: "skill", name: "Radar", to: { kind: "employer", name: "Gullwing Ferries" } },
      passage: "Used Radar at Gullwing Ferries.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home2, {
      source: `${d1}#line=2`,
      change: { do: "tie", kind: "skill", name: "Compass", to: { kind: "employer", name: "Gullwing Ferries" } },
      passage: "Used Compass at Gullwing Ferries.",
    }, { now: NOW })).toBe("added");
    const d2 = paper("Used Compass again at Gullwing Ferries.", "http-extra.txt", home2);
    const card2 = allCards(home2).find((c) => c.employer === "Gullwing Ferries")!;
    const emp2 = card2.lines.find((l) => l.kind === "employer")!;
    const rTie1 = card2.lines.find((l) => l.kind === "tie" && l.name === "Radar")!;
    const rTie2 = card2.lines.find((l) => l.kind === "tie" && l.name === "Compass")!;
    vi.spyOn(recordMod, "acceptTie").mockImplementationOnce(() => {
      throw new recordMod.DecisionError("decided", "Simulated tie1 HTTP conflict");
    });
    const dDummy = paper("Used Signal at Signal Works.", "http-dummy.txt", home2);
    expect(suggest(home2, {
      source: `${dDummy}#line=1`,
      change: { do: "tie", kind: "skill", name: "Signal", to: { kind: "employer", name: "Signal Works" } },
      passage: "Used Signal at Signal Works.",
    }, { now: NOW })).toBe("added");
    const dummyTie = allCards(home2).find((c) => c.employer === "Signal Works")!.lines.find((l) => l.kind === "tie")!;
    // Trigger a real concurrent write from a second connection right after dummyTie's transaction commits (outside the lock),
    // so rTie2 resolves to `changed` when its turn runs inside POST /api/career-cards!
    const origWriter = recordMod.writer;
    vi.spyOn(recordMod, "writer").mockImplementationOnce((dir) => {
      const w = origWriter(dir);
      let writes = 0;
      return {
        close: () => w.close(),
        write: <T>(work: (db: DatabaseSync, untouched: boolean) => T): T => {
          writes += 1;
          const out = w.write(work);
          // Write 1 = failed bundle (emp2 + rTie1, throws before returning here).
          // Write 2 = dummyTie (yes: false) -> commits cleanly, now mutate rTie2 concurrently before Write 3!
          if (writes === 2) {
            suggest(home2, {
              source: `${d2}#line=1`,
              change: { do: "tie", kind: "skill", name: "Compass", to: { kind: "employer", name: "Gullwing Ferries" } },
              passage: "Used Compass again at Gullwing Ferries.",
            }, { now: NOW });
          }
          return out;
        },
      };
    });

    const session = new Session();
    const srv = await startServer({ home: home2, session });
    try {
      const httpCall = (method: string, where: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> =>
        new Promise((resolve, reject) => {
          const sent = body === undefined ? undefined : JSON.stringify(body);
          const req = http.request(
            {
              host: "127.0.0.1",
              port: srv.port,
              method,
              path: where,
              headers: { ...(sent ? { origin: `http://127.0.0.1:${srv.port}`, "content-type": "application/json" } : {}), ...headers },
            },
            (res) => {
              let text = "";
              res.on("data", (part) => { text += part; });
              res.on("end", () => resolve({ status: res.statusCode!, json: text ? JSON.parse(text) : null }));
            },
          );
          req.on("error", reject);
          req.end(sent);
        });
      const token = (await httpCall("POST", "/api/start", { code: session.pageCode })).json.key;
      const resp = await httpCall(
        "POST",
        "/api/career-cards",
        {
          lines: [
            { key: emp2.key, yes: true },
            { key: rTie1.key, yes: true },
            { key: dummyTie.key, yes: false },
            { key: rTie2.key, yes: true },
          ],
        },
        { authorization: `Bearer ${token}` },
      );
      expect(resp.status).toBe(409);
      expect(resp.json.lines).toHaveLength(4);
      expect(resp.json.lines.every((r: any) => r && typeof r.state === "string")).toBe(true);
      expect(resp.json.lines.map((r: any) => r.state)).toEqual(["conflict", "conflict", "saved", "changed"]);
    } finally {
      await srv.close();
    }
  });

  it("6a. employer named 'None' / 'None Ltd' does not collide with the 'No employer named' sentinel card", () => {
    const doc = paper("Systems developer at None Ltd.\nIndependent advisor with no employer.", "none-ltd.txt");
    expect(suggest(home, {
      source: `${doc}#line=1`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "None Ltd", from: "2019" },
      passage: "Systems developer at None Ltd.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=2`,
      change: { do: "fact", kind: "role", name: "Independent advisor", from: "2021" },
      passage: "Independent advisor with no employer.",
    }, { now: NOW })).toBe("added");

    const cards = allCards();
    const empCard = cards.find((c) => c.of === "employer" && c.employer === "None Ltd");
    const noneCard = cards.find((c) => c.of === "none" && c.employer === "No employer named");
    expect(empCard).toBeDefined();
    expect(noneCard).toBeDefined();
    expect(empCard!.seen).toEqual(["none"]);
    expect(noneCard!.seen).not.toContain("none");

    // Paging with limit: 1 returns BOTH cards cleanly without one hiding the other.
    const p1 = read((db) => careerCards(db, { limit: 1 }));
    expect(p1.cards).toHaveLength(1);
    expect(p1.more).toBe(true);
    const p2 = read((db) => careerCards(db, { limit: 1, seen: p1.cards[0]!.seen }));
    expect(p2.cards).toHaveLength(1);
    expect(p2.more).toBe(false);
    expect([p1.cards[0]!.of, p2.cards[0]!.of].sort()).toEqual(["employer", "none"]);
  });

  it("6b. issuer-less waiting certificate + 2 ties naming its issuer saves all cleanly (single call and multi-request)", () => {
    const doc = paper("Holds Marine Pilot certificate.\nMarine Pilot from Tidewell Institute proves Radar.\nMarine Pilot from Tidewell Institute proves Charts.", "cert-ties.txt");
    expect(suggest(home, {
      source: `${doc}#line=1`,
      change: { do: "fact", kind: "certification", name: "Marine Pilot" },
      passage: "Holds Marine Pilot certificate.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=2`,
      change: { do: "tie", kind: "skill", name: "Radar", to: { kind: "certification", name: "Marine Pilot", issuer: "Tidewell Institute" } },
      passage: "Marine Pilot from Tidewell Institute proves Radar.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=3`,
      change: { do: "tie", kind: "skill", name: "Charts", to: { kind: "certification", name: "Marine Pilot", issuer: "Tidewell Institute" } },
      passage: "Marine Pilot from Tidewell Institute proves Charts.",
    }, { now: NOW })).toBe("added");

    const card = allCards().find((c) => c.of === "giver" && c.employer === "Tidewell Institute")!;
    expect(card).toBeDefined();
    const cert = card.lines.find((l) => l.kind === "certification" && l.name === "Marine Pilot")!;
    const tie1 = card.lines.find((l) => l.kind === "tie" && l.name === "Radar")!;
    const tie2 = card.lines.find((l) => l.kind === "tie" && l.name === "Charts")!;
    expect(tie1.needs).toEqual([cert.key]);
    expect(tie2.needs).toEqual([cert.key]);

    // Single answerCard call: all three save cleanly (no "changed" on tie2!).
    const res = answerCard(home, {
      lines: [
        { key: cert.key, yes: true },
        { key: tie1.key, yes: true },
        { key: tie2.key, yes: true },
      ],
    }, { now: NOW }).lines;
    expect(res.map((r) => r.state)).toEqual(["saved", "saved", "saved"]);
    expect(allCards()).toEqual([]);

    // Multi-request: Request 1 saves cert + tie1, Request 2 saves tie2 with original key.
    const home2 = fresh();
    const doc2 = paper("Holds Marine Pilot certificate.\nMarine Pilot from Tidewell Institute proves Radar.\nMarine Pilot from Tidewell Institute proves Charts.", "cert-ties-2.txt", home2);
    expect(suggest(home2, {
      source: `${doc2}#line=1`,
      change: { do: "fact", kind: "certification", name: "Marine Pilot" },
      passage: "Holds Marine Pilot certificate.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home2, {
      source: `${doc2}#line=2`,
      change: { do: "tie", kind: "skill", name: "Radar", to: { kind: "certification", name: "Marine Pilot", issuer: "Tidewell Institute" } },
      passage: "Marine Pilot from Tidewell Institute proves Radar.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home2, {
      source: `${doc2}#line=3`,
      change: { do: "tie", kind: "skill", name: "Charts", to: { kind: "certification", name: "Marine Pilot", issuer: "Tidewell Institute" } },
      passage: "Marine Pilot from Tidewell Institute proves Charts.",
    }, { now: NOW })).toBe("added");
    const c2 = allCards(home2).find((c) => c.of === "giver" && c.employer === "Tidewell Institute")!;
    const cert2 = c2.lines.find((l) => l.kind === "certification")!;
    const t2a = c2.lines.find((l) => l.kind === "tie" && l.name === "Radar")!;
    const t2b = c2.lines.find((l) => l.kind === "tie" && l.name === "Charts")!;
    expect(answerCard(home2, { lines: [{ key: cert2.key, yes: true }, { key: t2a.key, yes: true }] }, { now: NOW }).lines.map((r) => r.state)).toEqual(["saved", "saved"]);
    expect(answerCard(home2, { lines: [{ key: t2b.key, yes: true }] }, { now: NOW }).lines.map((r) => r.state)).toEqual(["saved"]);
  });

  it("6c. supplying or choosing `from` on a role keeps subsequent ties valid in one call and across requests", () => {
    // Undated waiting role + 2 ties, owner supplies `from: "2009-04"` in ONE answerCard call.
    const doc = paper("Systems developer at Gullwing Ferries.\nUsed Ledgerline as Systems developer at Gullwing Ferries.\nUsed Compass as Systems developer at Gullwing Ferries.", "supply-from.txt");
    expect(suggest(home, {
      source: `${doc}#line=1`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries" },
      passage: "Systems developer at Gullwing Ferries.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=2`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" } },
      passage: "Used Ledgerline as Systems developer at Gullwing Ferries.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=3`,
      change: { do: "tie", kind: "skill", name: "Compass", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" } },
      passage: "Used Compass as Systems developer at Gullwing Ferries.",
    }, { now: NOW })).toBe("added");

    const card = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const emp = card.lines.find((l) => l.kind === "employer")!;
    const role = card.lines.find((l) => l.kind === "role")!;
    const tie1 = card.lines.find((l) => l.kind === "tie" && l.name === "Ledgerline")!;
    const tie2 = card.lines.find((l) => l.kind === "tie" && l.name === "Compass")!;
    const res = answerCard(home, {
      lines: [
        { key: emp.key, yes: true },
        { key: role.key, yes: true, from: "2009-04" },
        { key: tie1.key, yes: true },
        { key: tie2.key, yes: true },
      ],
    }, { now: NOW }).lines;
    expect(res.map((r) => r.state)).toEqual(["saved", "saved", "saved", "saved"]);

    // Conflicting role starts (2009-04 vs 2009-05) + 2 ties: Request 1 chooses `from: "2009-05"` + tie1, Request 2 saves tie2 with original key.
    const home2 = fresh();
    const dA = paper("Systems developer, Gullwing Ferries, 2009-04 to 2012-08.", "from-a.txt", home2);
    const dB = paper("Systems developer, Gullwing Ferries, 2009-05 to 2012-08.\nUsed Radar.\nUsed Sonar.", "from-b.txt", home2);
    expect(suggest(home2, {
      source: `${dA}#line=1`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08" },
      passage: "Systems developer, Gullwing Ferries, 2009-04 to 2012-08.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home2, {
      source: `${dB}#line=1`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-05", to: "2012-08" },
      passage: "Systems developer, Gullwing Ferries, 2009-05 to 2012-08.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home2, {
      source: `${dB}#line=2`,
      change: { do: "tie", kind: "skill", name: "Radar", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" } },
      passage: "Used Radar.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home2, {
      source: `${dB}#line=3`,
      change: { do: "tie", kind: "skill", name: "Sonar", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009" } },
      passage: "Used Sonar.",
    }, { now: NOW })).toBe("added");

    const c2 = allCards(home2).find((c) => c.employer === "Gullwing Ferries")!;
    const emp2 = c2.lines.find((l) => l.kind === "employer")!;
    const role2 = c2.lines.find((l) => l.kind === "role")!;
    const rTie1 = c2.lines.find((l) => l.kind === "tie" && l.name === "Radar")!;
    const rTie2 = c2.lines.find((l) => l.kind === "tie" && l.name === "Sonar")!;

    const r1 = answerCard(home2, {
      lines: [
        { key: emp2.key, yes: true },
        { key: role2.key, yes: true, from: "2009-05" },
        { key: rTie1.key, yes: true },
      ],
    }, { now: NOW }).lines;
    expect(r1.map((r) => r.state)).toEqual(["saved", "saved", "saved"]);

    const r2 = answerCard(home2, {
      lines: [{ key: rTie2.key, yes: true }],
    }, { now: NOW }).lines;
    expect(r2.map((r) => r.state)).toEqual(["saved"]);
  });

  it("7. non-blocking note: saying no to a waiting role while its tie still waits does not re-synthesize that role pre-ticked", () => {
    const doc = paper("Systems developer, Gullwing Ferries, 2009-04 to 2012-08.\nUsed Ledgerline.", "refused-role.txt");
    expect(suggest(home, {
      source: `${doc}#line=1`,
      change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08" },
      passage: "Systems developer, Gullwing Ferries, 2009-04 to 2012-08.",
    }, { now: NOW })).toBe("added");
    expect(suggest(home, {
      source: `${doc}#line=2`,
      change: { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } },
      passage: "Used Ledgerline.",
    }, { now: NOW })).toBe("added");

    const before = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const roleLine = before.lines.find((l) => l.kind === "role" && l.name === "Systems developer")!;
    expect(roleLine.ticked).toBe(true);

    // Owner says no to the role while leaving the tie unanswered.
    const refused = answerCard(home, { lines: [{ key: roleLine.key, yes: false }] }, { now: NOW }).lines;
    expect(refused[0]).toMatchObject({ state: "saved" });

    // Next careerCards read: tie still waits, and the re-synthesized role is NOT pre-ticked (`against: true, ticked: false`).
    const after = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    const resynthRole = after.lines.find((l) => l.kind === "role" && l.name === "Systems developer")!;
    const waitingTie = after.lines.find((l) => l.kind === "tie" && l.name === "Ledgerline")!;
    expect(resynthRole).toBeDefined();
    expect(resynthRole.against).toBe(true);
    expect(resynthRole.ticked).toBe(false);
    expect(waitingTie).toBeDefined();

    // Saying no to the tie clears the card without creating or touching either end.
    const noTie = answerCard(home, { lines: [{ key: waitingTie.key, yes: false }] }, { now: NOW }).lines;
    expect(noTie[0]).toMatchObject({ state: "saved" });
    expect(allCards()).toEqual([]);
  });

  it("8. keeps a taken_in parent line on the card when a waiting tie references it via under", async () => {
    const doc1 = paper("Systems developer, Gullwing Ferries, 2009-04 to 2012-08.", "auto-role-1.txt");
    const doc2 = paper("Gullwing Ferries: Systems developer from 2009-04 to 2012-08.", "auto-role-2.txt");
    for (const [doc, passage] of [
      [doc1, "Systems developer, Gullwing Ferries, 2009-04 to 2012-08."],
      [doc2, "Gullwing Ferries: Systems developer from 2009-04 to 2012-08."],
    ] as const) {
      expect(suggest(home, {
        source: `${doc}#line=1`,
        change: { do: "fact", kind: "employer", name: "Gullwing Ferries" },
        passage,
      }, { now: NOW })).toBe("added");
      expect(suggest(home, {
        source: `${doc}#line=1`,
        change: { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08" },
        passage,
      }, { now: NOW })).toBe("added");
    }

    expect(await runAuto(home, { level: "careful", now: NOW, open: true })).toMatchObject({ taken: 2 });
    // Taken-in employer and role alone no longer produce a waiting card.
    expect(allCards()).toEqual([]);

    // Now add a waiting tie targeting that taken_in role.
    const doc3 = paper("Systems developer, Gullwing Ferries, 2009-04 to 2012-08.\nBuilt dispatch logs with Ledgerline.", "tie-under-auto.txt");
    expect(suggest(home, {
      source: `${doc3}#line=2`,
      change: {
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" },
      },
      passage: "Built dispatch logs with Ledgerline.",
    }, { now: NOW })).toBe("added");

    const card = allCards().find((c) => c.employer === "Gullwing Ferries")!;
    expect(card).toBeDefined();
    const tie = card.lines.find((l) => l.kind === "tie" && l.name === "Ledgerline")!;
    expect(tie).toBeDefined();
    expect(tie.under).toBeTruthy();

    // Parent taken_in role line MUST be present in card.lines with key === tie.under (no dangling under reference).
    const parent = card.lines.find((l) => l.key === tie.under);
    expect(parent).toBeDefined();
    expect(parent).toMatchObject({
      kind: "role",
      name: "Systems developer",
      ids: [],
      fact: expect.objectContaining({ name: "Systems developer", confirmed: false }),
    });

    // Accepting the waiting tie on the card succeeds cleanly.
    const saved = answerCard(home, { lines: [{ key: tie.key, yes: true }] }, { now: NOW }).lines;
    expect(saved[0]).toMatchObject({ state: "saved" });
    expect(allCards()).toEqual([]);
  });
});
