// What has no place in the years (story rt-05): undated work and ties, projects known only from a repository,
// undated moments, and facts not tied to any work. Every person, firm, project and paper here is made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import {
  CAREER_NODE_KINDS,
  addCareerEvidence,
  invalidateCareerNode,
  linkCareerNodes,
  upsertCareerNode,
  type CareerNodeKind,
} from "../graph/index.ts";
import { holdEvidence } from "../held.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { holdPaper } from "../paper-hold.ts";
import { addDocument, addTranscript, holdRecording, write } from "../record.ts";
import { allSpans } from "../spans.ts";
import { accountedPieces, trays, type TrayRow } from "../untied.ts";
import { putTie } from "./tie-rows.ts";

const NOW = "2026-07-01T10:00:00.000Z";
const AT = { now: NOW };

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-untied-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function freshTwin(name = "twin", mode: "own" | "mirror" = "own"): string {
  const home = path.join(dir, name);
  fs.mkdirSync(home, { recursive: true });
  const db = createTwin(twinDbPath(home), mode);
  db.close();
  return home;
}

function readDb<T>(home: string, fn: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

const allRows = (result: ReturnType<typeof trays>): TrayRow[] => [
  ...result.undated,
  ...result.untied,
  ...result.projectsFromRepositories,
];

const hashDb = (home: string): string => createHash("sha256").update(fs.readFileSync(twinDbPath(home))).digest("hex");

describe("trays (src/untied.ts)", () => {
  it("adds up across every CareerNodeKind: none missing and none counted twice", () => {
    const home = freshTwin("every-kind");
    const paper = addDocument(home, { name: "notes.txt", text: "Notes about every kind of work" }, AT).link;

    write(home, (db) => {
      const on = { db, ...AT };
      const yes = { confirmationState: "owner_confirmed" as const };

      // One employer with a dated role, and one standalone employer with nothing linked.
      const datedEmp = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", ...yes }, on);
      const datedRole = upsertCareerNode({ kind: "role", name: "Deck engineer", validFrom: "2015", validTo: "2018", ...yes }, on);
      linkCareerNodes({ fromId: datedRole.id, toId: datedEmp.id, relation: "role_at", ...yes }, on);
      upsertCareerNode({ kind: "employer", name: "Larkspur Dockyard", ...yes }, on);

      // Undated role.
      upsertCareerNode({ kind: "role", name: "Dock volunteer", ...yes }, on);

      // Projects: dated with employer, dated without employer, undated with employer, undated without employer, repo-only.
      const datedProj = upsertCareerNode({ kind: "project", name: "Ferry timetable", validFrom: "2016", ...yes }, on);
      linkCareerNodes({ fromId: datedProj.id, toId: datedEmp.id, relation: "part_of", ...yes }, on);
      upsertCareerNode({ kind: "project", name: "Harbour map", validFrom: "2019", ...yes }, on);
      const undatedEmpProj = upsertCareerNode({ kind: "project", name: "Dock ledger", ...yes }, on);
      linkCareerNodes({ fromId: undatedEmpProj.id, toId: datedEmp.id, relation: "part_of", ...yes }, on);
      upsertCareerNode({ kind: "project", name: "Beacon sketch", ...yes }, on);
      const repoProj = upsertCareerNode({ kind: "project", name: "tide-table", validFrom: "2020", ...yes }, on);
      addCareerEvidence({ nodeId: repoProj.id }, { sourceKind: "repo", source: "https://code.example/marlo/tide-table", passage: "Repository tide-table" }, on);

      // Education: dated and undated.
      upsertCareerNode({ kind: "education", name: "BSc Marine Engineering", validFrom: "2010", validTo: "2014", ...yes }, on);
      upsertCareerNode({ kind: "education", name: "Night school drafting", ...yes }, on);

      // Certifications: dated untied, dated tied, undated untied, undated tied.
      upsertCareerNode({ kind: "certification", name: "Harbour safety", validFrom: "2014", ...yes }, on);
      const tiedCert = upsertCareerNode({ kind: "certification", name: "Boiler ticket", validFrom: "2016", ...yes }, on);
      linkCareerNodes({ fromId: tiedCert.id, toId: datedEmp.id, relation: "evidenced_by", ...yes }, on);
      upsertCareerNode({ kind: "certification", name: "Forklift licence", ...yes }, on);
      const undatedTiedCert = upsertCareerNode({ kind: "certification", name: "Crane signal", ...yes }, on);
      linkCareerNodes({ fromId: undatedTiedCert.id, toId: datedEmp.id, relation: "evidenced_by", ...yes }, on);

      // Skills, concepts, methodologies: tied (drawn), untied.
      const drawnSkill = upsertCareerNode({ kind: "skill", name: "Diesel tuning", ...yes }, on);
      linkCareerNodes({ fromId: datedRole.id, toId: drawnSkill.id, relation: "uses_skill", ...yes }, on);
      upsertCareerNode({ kind: "skill", name: "Brazing", ...yes }, on);
      upsertCareerNode({ kind: "concept", name: "Buoyancy curves", ...yes }, on);
      upsertCareerNode({ kind: "methodology", name: "Hull inspection", ...yes }, on);

      // Clients: untied, and tied to employer.
      upsertCareerNode({ kind: "client", name: "Osprey Shipping", ...yes }, on);
      const tiedClient = upsertCareerNode({ kind: "client", name: "Kestrel Cargo", ...yes }, on);
      linkCareerNodes({ fromId: tiedClient.id, toId: datedEmp.id, relation: "client_of", ...yes }, on);

      // Remaining kinds: domain, deployment, outcome, coursework, milestone.
      upsertCareerNode({ kind: "domain", name: "Coastal ferries", ...yes }, on);
      upsertCareerNode({ kind: "deployment", name: "Pier 4 telemetry", ...yes }, on);
      upsertCareerNode({ kind: "outcome", name: "Halved turnaround time", ...yes }, on);
      upsertCareerNode({ kind: "coursework", name: "Fluid mechanics", ...yes }, on);
      upsertCareerNode({ kind: "milestone", name: "First solo crossing", ...yes }, on);

      // Evidence so every non-repo node also has a source, and one undated moment.
      addCareerEvidence({ nodeId: drawnSkill.id }, { sourceKind: "document", source: `${paper}#line=1`, passage: "Notes about every kind of work" }, on);
    });

    const summary = readDb(home, (db) => {
      const kindsOnFile = new Set(
        (db.prepare("SELECT DISTINCT kind FROM career_nodes WHERE invalidated_at IS NULL").all() as Array<{ kind: CareerNodeKind }>).map((r) => r.kind),
      );
      expect([...kindsOnFile].sort()).toEqual([...CAREER_NODE_KINDS].sort());
      return { trays: trays(db), accounted: accountedPieces(db) };
    });

    expect(summary.accounted.missing).toEqual([]);
    expect(summary.accounted.doubleCounted).toEqual([]);
    expect(summary.accounted.total).toBe(summary.accounted.visibleFacts.length);

    // Every tray row must have a non-empty why, name, and link.
    for (const row of allRows(summary.trays)) {
      expect(row.why.trim().length, `empty why on ${row.name}`).toBeGreaterThan(0);
      expect(row.name.trim().length).toBeGreaterThan(0);
      expect(row.link.trim().length).toBeGreaterThan(0);
    }
  });

  it("adds up cleanly on demo twins (plain, faults, career, and mirror faults)", () => {
    for (const opts of [
      { name: "plain", mode: "own" as const },
      { name: "faults", mode: "own" as const, faults: true },
      { name: "career", mode: "own" as const, career: true },
      { name: "mirror-faults", mode: "mirror" as const, faults: true },
    ]) {
      const home = path.join(dir, opts.name);
      makeDemo({ home, mode: opts.mode, faults: opts.faults, career: opts.career });
      const before = hashDb(home);
      const { result, accounted } = readDb(home, (db) => ({ result: trays(db), accounted: accountedPieces(db) }));
      expect(accounted.missing, opts.name).toEqual([]);
      expect(accounted.doubleCounted, opts.name).toEqual([]);
      expect(accounted.total, opts.name).toBe(accounted.visibleFacts.length);
      for (const row of allRows(result)) expect(row.why.trim().length, `${opts.name}: ${row.name}`).toBeGreaterThan(0);
      // Strictly read-only.
      expect(hashDb(home), opts.name).toBe(before);
    }
  });

  it('says a role linked to two employers belongs to two employers, and "no date in any source" for a single-employer undated role', () => {
    const home = freshTwin("two-employers");
    write(home, (db) => {
      const on = { db, ...AT };
      const yes = { confirmationState: "owner_confirmed" as const };
      const gullwing = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", ...yes }, on);
      const moorhen = upsertCareerNode({ kind: "employer", name: "Moorhen Press", ...yes }, on);
      const shared = upsertCareerNode({ kind: "role", name: "Systems developer", attributes: { start: "Apr 2009", end: "Feb 2016" }, ...yes }, on);
      linkCareerNodes({ fromId: shared.id, toId: gullwing.id, relation: "role_at", ...yes }, on);
      linkCareerNodes({ fromId: shared.id, toId: moorhen.id, relation: "role_at", ...yes }, on);

      const plain = upsertCareerNode({ kind: "role", name: "Volunteer mechanic", ...yes }, on);
      linkCareerNodes({ fromId: plain.id, toId: gullwing.id, relation: "role_at", ...yes }, on);
    });

    const result = readDb(home, (db) => trays(db));
    const sharedRow = result.undated.find((r) => r.name === "Systems developer");
    const plainRow = result.undated.find((r) => r.name === "Volunteer mechanic");
    expect(sharedRow).toMatchObject({
      kind: "role",
      name: "Systems developer",
      why: "it belongs to two employers, so its dates may come from two jobs",
    });
    expect(plainRow).toMatchObject({
      kind: "role",
      name: "Volunteer mechanic",
      why: "no date in any source",
    });
  });

  it("puts repository-only projects in projectsFromRepositories (not drawn, not untied) and removes them when another source backs them", () => {
    const home = freshTwin("repo-only");
    const paper = addDocument(home, { name: "cv.txt", text: "Built Tide table for harbour schedules." }, AT).link;
    let tideId = 0;

    write(home, (db) => {
      const on = { db, ...AT };
      const yes = { confirmationState: "owner_confirmed" as const };
      const tide = upsertCareerNode({ kind: "project", name: "Tide table", validFrom: "2021-03", validTo: "2022-11", ...yes }, on);
      tideId = tide.id;
      addCareerEvidence({ nodeId: tide.id }, { sourceKind: "repo", source: "https://code.example/marlo/tide-table", passage: "Repository tide-table" }, on);
    });

    const first = readDb(home, (db) => ({ trays: trays(db), accounted: accountedPieces(db) }));
    expect(first.trays.projectsFromRepositories).toMatchObject([
      { link: `sosia:fact/${tideId}`, kind: "project", name: "Tide table", why: expect.stringContaining("repository") },
    ]);
    expect(first.trays.undated.some((r) => r.name === "Tide table")).toBe(false);
    expect(first.trays.untied.some((r) => r.name === "Tide table")).toBe(false);
    expect(first.accounted.drawn.has(`sosia:fact/${tideId}`)).toBe(false);

    // Once a non-repository source backs it too, it is no longer repository-only.
    write(home, (db) => {
      addCareerEvidence({ nodeId: tideId }, { sourceKind: "document", source: `${paper}#line=1`, passage: "Built Tide table for harbour schedules." }, { db, ...AT });
    });

    const second = readDb(home, (db) => ({ trays: trays(db), accounted: accountedPieces(db) }));
    expect(second.trays.projectsFromRepositories).toEqual([]);
    expect(second.accounted.drawn.has(`sosia:fact/${tideId}`)).toBe(true);
  });

  it('puts skill "Brazing" in "Not tied to any work" when untied, and removes it once it has a waiting tie', () => {
    const home = freshTwin("brazing-waiting");
    const paper = addDocument(home, { name: "notes.txt", text: "Used Brazing at Gullwing Ferries." }, AT).link;

    write(home, (db) => {
      const on = { db, ...AT };
      const yes = { confirmationState: "owner_confirmed" as const };
      upsertCareerNode({ kind: "skill", name: "Brazing", ...yes }, on);
      const gullwing = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", ...yes }, on);
      const role = upsertCareerNode({ kind: "role", name: "Hull fitter", validFrom: "2018", validTo: "2020", ...yes }, on);
      linkCareerNodes({ fromId: role.id, toId: gullwing.id, relation: "role_at", ...yes }, on);
    });

    const before = readDb(home, (db) => trays(db));
    expect(before.untied.map((r) => r.name)).toContain("Brazing");

    write(home, (db) => {
      putTie(db, `${paper}#line=1`, { kind: "skill", name: "Brazing", to: { kind: "employer", name: "Gullwing Ferries" } });
    });

    const after = readDb(home, (db) => ({ trays: trays(db), accounted: accountedPieces(db) }));
    expect(after.trays.untied.map((r) => r.name)).not.toContain("Brazing");
    expect(after.accounted.missing).toEqual([]);
    expect(after.accounted.doubleCounted).toEqual([]);
  });

  it('marks dated untied certificate "Harbour safety" of 2014 with alsoInYears and counts it once', () => {
    const home = freshTwin("cert-2014");
    let certId = 0;

    write(home, (db) => {
      const on = { db, ...AT };
      certId = upsertCareerNode({ kind: "certification", name: "Harbour safety", validFrom: "2014", confirmationState: "owner_confirmed" }, on).id;
    });

    const { result, accounted } = readDb(home, (db) => ({ result: trays(db), accounted: accountedPieces(db) }));
    expect(accounted.drawn.has(`sosia:fact/${certId}`)).toBe(true);
    expect(result.untied).toMatchObject([
      {
        link: `sosia:fact/${certId}`,
        kind: "certification",
        name: "Harbour safety",
        alsoInYears: true,
        why: expect.stringContaining("also in the years"),
      },
    ]);
    expect(accounted.missing).toEqual([]);
    expect(accounted.doubleCounted).toEqual([]);
    expect(accounted.total).toBe(1);
  });

  it('lists a tie to a job whose years are not on file as "used at Gullwing Ferries, years not on file"', () => {
    const home = freshTwin("undrawn-tie");
    const paper = addDocument(home, { name: "notes.txt", text: "Ledgerline at Gullwing Ferries\nBrazing at Gullwing Ferries" }, AT).link;

    write(home, (db) => {
      const on = { db, ...AT };
      const yes = { confirmationState: "owner_confirmed" as const };
      const gullwing = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", ...yes }, on);
      const ledger = upsertCareerNode({ kind: "skill", name: "Ledgerline", ...yes }, on);
      const edge = linkCareerNodes({ fromId: gullwing.id, toId: ledger.id, relation: "uses_skill", ...yes }, on);
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${paper}#line=1`, passage: "Ledgerline at Gullwing Ferries" }, on);

      upsertCareerNode({ kind: "skill", name: "Brazing", ...yes }, on);
      putTie(db, `${paper}#line=2`, { kind: "skill", name: "Brazing", to: { kind: "employer", name: "Gullwing Ferries" } });
    });

    const { result, accounted } = readDb(home, (db) => ({ result: trays(db), accounted: accountedPieces(db) }));
    expect(result.undated).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "Ledgerline",
          link: `${paper}#line=1`,
          why: "used at Gullwing Ferries, years not on file",
        }),
        expect.objectContaining({
          name: "Brazing",
          link: `${paper}#line=2`,
          why: "used at Gullwing Ferries, years not on file",
          waiting: true,
        }),
      ]),
    );
    // Neither skill is untied, because both have ties.
    expect(result.untied.map((r) => r.name)).not.toContain("Ledgerline");
    expect(result.untied.map((r) => r.name)).not.toContain("Brazing");
    expect(accounted.missing).toEqual([]);
    expect(accounted.doubleCounted).toEqual([]);
  });

  it("hides held, denied, and withdrawn facts, edges, papers, and recordings from every tray", () => {
    const home = freshTwin("held-denied");
    const secretPaper = addDocument(home, { name: "private-notes.txt", text: "Secret craft at Moorhen Press" }, AT);
    const { id: recId } = addTranscript(home, { name: "call.txt", text: "Marlo Quill: Talked about glassblowing.", date: "2026-01-02" }, AT) as { id: number };

    write(home, (db) => {
      const on = { db, ...AT };
      // Held-paper-only skill.
      const heldSkill = upsertCareerNode({ kind: "skill", name: "Glassblowing" }, on);
      addCareerEvidence({ nodeId: heldSkill.id }, { sourceKind: "document", source: `${secretPaper.link}#line=1`, passage: "Secret craft at Moorhen Press" }, on);

      // Held-recording-only undated role.
      const heldRole = upsertCareerNode({ kind: "role", name: "Glass apprentice" }, on);
      addCareerEvidence({ nodeId: heldRole.id }, { sourceKind: "document", source: `sosia:recording/${recId}#turn=0`, passage: "Talked about glassblowing." }, on);

      // Denied skill and withdrawn role.
      const deniedSkill = upsertCareerNode({ kind: "skill", name: "Denied skill" }, on);
      addCareerEvidence({ nodeId: deniedSkill.id }, { sourceKind: "answer", source: "interview:1", passage: "Never used it.", stance: "denies" }, on);
      const withdrawnRole = upsertCareerNode({ kind: "role", name: "Withdrawn role" }, on);
      invalidateCareerNode(withdrawnRole.id, {}, on);

      // Held waiting tie.
      putTie(db, `${secretPaper.link}#line=1`, { kind: "skill", name: "Secret craft", to: { kind: "employer", name: "Moorhen Press" } });
    });

    holdPaper(home, secretPaper.id);
    holdRecording(home, recId);
    write(home, (db) => holdEvidence(db));

    const result = readDb(home, (db) => trays(db));
    const text = JSON.stringify(result);
    expect(text).not.toContain("Glassblowing");
    expect(text).not.toContain("Glass apprentice");
    expect(text).not.toContain("Denied skill");
    expect(text).not.toContain("Withdrawn role");
    expect(text).not.toContain("Secret craft");
    expect(text).not.toContain("private-notes.txt");
  });

  it("never leaks held or denied theme names mentioned in an unheld undated passage into Moments without a date", () => {
    const home = freshTwin("undated-moment-leak");
    const secretPaper = addDocument(home, { name: "held-paper.txt", text: "Used Alchemy privately." }, AT);
    const publicPaper = addDocument(
      home,
      {
        name: "open-notes.txt",
        text: "Talked about Alchemy and Deniedcraft in passing.\nAlso used Welding beside Alchemy and Deniedcraft.",
      },
      AT,
    );

    write(home, (db) => {
      const on = { db, ...AT };
      const yes = { confirmationState: "owner_confirmed" as const };

      // Held theme: only backed by held paper.
      const heldTheme = upsertCareerNode({ kind: "skill", name: "Alchemy" }, on);
      addCareerEvidence({ nodeId: heldTheme.id }, { sourceKind: "document", source: `${secretPaper.link}#line=1`, passage: "Used Alchemy privately." }, on);

      // Denied theme: denied by owner.
      const deniedTheme = upsertCareerNode({ kind: "skill", name: "Deniedcraft" }, on);
      addCareerEvidence({ nodeId: deniedTheme.id }, { sourceKind: "answer", source: "interview:2", passage: "Never did Deniedcraft.", stance: "denies" }, on);

      // Visible theme with an unheld undated passage that ALSO mentions the held and denied themes by name.
      const visibleTheme = upsertCareerNode({ kind: "skill", name: "Welding", ...yes }, on);
      addCareerEvidence(
        { nodeId: visibleTheme.id },
        { sourceKind: "document", source: `${publicPaper.link}#line=2`, passage: "Also used Welding beside Alchemy and Deniedcraft." },
        on,
      );

      // Another unheld undated passage on an employer (not a theme) that mentions ONLY the held and denied themes.
      const employer = upsertCareerNode({ kind: "employer", name: "Larkspur Dockyard", ...yes }, on);
      addCareerEvidence(
        { nodeId: employer.id },
        { sourceKind: "document", source: `${publicPaper.link}#line=1`, passage: "Talked about Alchemy and Deniedcraft in passing." },
        on,
      );
    });

    holdPaper(home, secretPaper.id);
    write(home, (db) => holdEvidence(db));

    const { plain, precomputed } = readDb(home, (db) => ({
      plain: trays(db),
      precomputed: trays(db, allSpans(db)),
    }));
    expect(precomputed).toEqual(plain);

    const moments = plain.undated.filter((row) => row.kind === "moment");
    expect(moments).toHaveLength(1);
    expect(moments[0]!.why).toContain("Welding");
    const serialized = JSON.stringify(plain);
    expect(serialized).not.toContain("Alchemy");
    expect(serialized).not.toContain("Deniedcraft");
  });
});
