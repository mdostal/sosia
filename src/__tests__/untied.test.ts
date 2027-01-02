// What has no place in the years (story rt-05): undated work and ties, projects known only from a repository,
// undated moments, and facts not tied to any work. Every person, firm, project and paper here is made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runAuto, takeAgain, undoAuto } from "../auto-accept.ts";
import { makeDemo } from "../demo.ts";
import { richCareer } from "../demo-career.ts";
import {
  CAREER_NODE_KINDS,
  addCareerEvidence,
  careerNodeKey,
  invalidateCareerEdge,
  invalidateCareerNode,
  linkCareerNodes,
  upsertCareerNode,
  type CareerNodeKind,
} from "../graph/index.ts";
import { holdEvidence } from "../held.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { addLinkedInLoose } from "../material/linkedin.ts";
import { startReading, waitForReading } from "../material/reading.ts";
import type { ModelClient } from "../model/client.ts";
import { holdPaper } from "../paper-hold.ts";
import { addDocument, addTranscript, holdRecording, write } from "../record.ts";
import { allSpans } from "../spans.ts";
import { careerStateSnapshot, counted } from "../state.ts";
import { relationOf, TieSchema } from "../ties.ts";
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

  it("keeps a fact whose recording is only gone: it waits in the years or in a tray, and nothing calls it held", () => {
    const home = freshTwin();
    const gone = { sourceKind: "document" as const, source: "sosia:recording/9001#turn=0", passage: "Brazing at Otter Forge." };
    const ids = write(home, (db) => {
      const at = { db, now: NOW };
      const make = (kind: CareerNodeKind, name: string, from: string | null) => {
        const node = upsertCareerNode({ kind, name, validFrom: from, validTo: null, confirmationState: "inferred" }, at);
        addCareerEvidence({ nodeId: node.id }, gone, at);
        return node.id;
      };
      const smith = make("role", "Smith", "2014-02"), skill = make("skill", "Brazing", null), undated = make("role", "Night smith", null);
      const tie = linkCareerNodes({ fromId: smith, toId: skill, relation: "uses_skill", confirmationState: "owner_confirmed" }, at);
      addCareerEvidence({ edgeId: tie.id }, { sourceKind: "answer", source: "interview:2026-05-20", passage: "Yes." }, at);
      return { smith, skill, undated };
    });
    readDb(home, (db) => {
      const all = allSpans(db);
      expect(all.held).toBe(0);
      expect(all.spans.map((s) => [s.skill, s.work])).toEqual([[ids.skill, ids.smith]]);
      expect(trays(db, all).undated.map((r) => r.link)).toContain(`sosia:fact/${ids.undated}`);
      expect(accountedPieces(db).missing).toEqual([]);
    });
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

  it("D34: waiting far-end ties (project->client, skill->client, skill->certification) and active evidenced_by edges keep both ends out of untied", () => {
    const home = freshTwin("d34-far-end-and-evidenced-by");
    const paper = addDocument(
      home,
      {
        name: "notes.txt",
        text: [
          "Offline Atlas Runtime built for Brackenhill Coastal Council.",
          "Used PostgreSQL for Spatial Indexing Specialist.",
          "Used SQL for Relational Storage Architecture.",
          "Used MapLibre for Saltmere Harbour Authority.",
        ].join("\n"),
      },
      AT,
    );
    const heldDoc = addDocument(home, { name: "private.txt", text: "Used HiddenSkill for HiddenCert." }, AT);

    let sqlId = 0;
    let relCertId = 0;
    let pgId = 0;
    let spatialCertId = 0;
    let clientAId = 0;
    let clientBId = 0;
    let projId = 0;
    let cert2014Id = 0;
    let cert2022Id = 0;
    let hiddenSkillId = 0;
    let hiddenCertId = 0;

    write(home, (db) => {
      const on = { db, ...AT };
      const yes = { confirmationState: "owner_confirmed" as const };
      const prop = { confirmationState: "proposed" as const };

      // Active taken_in (proposed) evidenced_by edge: SQL -> Relational Storage Architecture (dated cert).
      sqlId = upsertCareerNode({ kind: "skill", name: "SQL", ...prop }, on).id;
      relCertId = upsertCareerNode({ kind: "certification", name: "Relational Storage Architecture", validFrom: "2021", ...yes }, on).id;
      const evEdge = linkCareerNodes({ fromId: sqlId, toId: relCertId, relation: "evidenced_by", ...prop }, on);
      addCareerEvidence({ edgeId: evEdge.id }, { sourceKind: "document", source: `${paper.link}#line=3`, passage: "Used SQL for Relational Storage Architecture." }, on);

      // Waiting skill -> certification tie: PostgreSQL -> Spatial Indexing Specialist.
      pgId = upsertCareerNode({ kind: "skill", name: "PostgreSQL", ...yes }, on).id;
      spatialCertId = upsertCareerNode({ kind: "certification", name: "Spatial Indexing Specialist", validFrom: "2022", ...yes }, on).id;
      putTie(db, `${paper.link}#line=2`, { kind: "skill", name: "PostgreSQL", to: { kind: "certification", name: "Spatial Indexing Specialist" } });

      // Waiting project -> client tie (no employer on project): Offline Atlas Runtime -> Brackenhill Coastal Council.
      projId = upsertCareerNode({ kind: "project", name: "Offline Atlas Runtime", validFrom: "2023", ...yes }, on).id;
      clientAId = upsertCareerNode({ kind: "client", name: "Brackenhill Coastal Council", ...yes }, on).id;
      putTie(db, `${paper.link}#line=1`, { kind: "project", name: "Offline Atlas Runtime", to: { kind: "client", name: "Brackenhill Coastal Council" } });

      // Waiting skill -> client tie: MapLibre -> Saltmere Harbour Authority.
      upsertCareerNode({ kind: "skill", name: "MapLibre", ...yes }, on);
      clientBId = upsertCareerNode({ kind: "client", name: "Saltmere Harbour Authority", ...yes }, on).id;
      putTie(db, `${paper.link}#line=4`, { kind: "skill", name: "MapLibre", to: { kind: "client", name: "Saltmere Harbour Authority" } });

      // Certificate disambiguation: two certs with same name & different years; waiting tie names only the 2022 one.
      cert2014Id = upsertCareerNode({ kind: "certification", name: "Harbour Safety", identityKey: "harbour-safety-2014", validFrom: "2014", attributes: { issuer: "Port Guild" }, ...yes }, on).id;
      cert2022Id = upsertCareerNode({ kind: "certification", name: "Harbour Safety", identityKey: "harbour-safety-2022", validFrom: "2022", attributes: { issuer: "Maritime Board" }, ...yes }, on).id;
      expect(cert2014Id).not.toBe(cert2022Id);
      upsertCareerNode({ kind: "skill", name: "Radar Plotting", ...yes }, on);
      putTie(db, `${paper.link}#line=2`, {
        kind: "skill",
        name: "Radar Plotting",
        to: { kind: "certification", name: "Harbour Safety", from: "2022", issuer: "Maritime Board" },
      });

      // Held waiting tie must NOT remove a visible skill or certification from untied.
      hiddenSkillId = upsertCareerNode({ kind: "skill", name: "HiddenSkill", ...yes }, on).id;
      hiddenCertId = upsertCareerNode({ kind: "certification", name: "HiddenCert", validFrom: "2020", ...yes }, on).id;
      putTie(db, `${heldDoc.link}#line=1`, { kind: "skill", name: "HiddenSkill", to: { kind: "certification", name: "HiddenCert" } });
    });

    holdPaper(home, heldDoc.id);
    write(home, (db) => holdEvidence(db));

    const first = readDb(home, (db) => ({ trays: trays(db), accounted: accountedPieces(db) }));
    const untiedLinks = new Set(first.trays.untied.map((r) => r.link));

    // Active evidenced_by + waiting far/near ties keep all tied nodes out of untied.
    expect(untiedLinks.has(`sosia:fact/${sqlId}`)).toBe(false);
    expect(untiedLinks.has(`sosia:fact/${relCertId}`)).toBe(false);
    expect(untiedLinks.has(`sosia:fact/${pgId}`)).toBe(false);
    expect(untiedLinks.has(`sosia:fact/${spatialCertId}`)).toBe(false);
    expect(untiedLinks.has(`sosia:fact/${projId}`)).toBe(false);
    expect(untiedLinks.has(`sosia:fact/${clientAId}`)).toBe(false);
    expect(untiedLinks.has(`sosia:fact/${clientBId}`)).toBe(false);

    // Certificate disambiguation: 2022 cert is tied; 2014 cert remains untied.
    expect(untiedLinks.has(`sosia:fact/${cert2022Id}`)).toBe(false);
    expect(untiedLinks.has(`sosia:fact/${cert2014Id}`)).toBe(true);

    // Held waiting tie does NOT tie either visible node.
    expect(untiedLinks.has(`sosia:fact/${hiddenSkillId}`)).toBe(true);
    expect(untiedLinks.has(`sosia:fact/${hiddenCertId}`)).toBe(true);

    expect(first.accounted.missing).toEqual([]);
    expect(first.accounted.doubleCounted).toEqual([]);
    expect(first.accounted.total).toBe(first.accounted.visibleFacts.length);

    // Withdrawing Spatial Indexing Specialist (far end of waiting tie) returns PostgreSQL to untied.
    write(home, (db) => {
      invalidateCareerNode(spatialCertId, {}, { db, ...AT });
    });
    const afterWithdraw = readDb(home, (db) => ({ trays: trays(db), accounted: accountedPieces(db) }));
    expect(afterWithdraw.trays.untied.map((r) => r.link)).toContain(`sosia:fact/${pgId}`);
    expect(afterWithdraw.accounted.missing).toEqual([]);
    expect(afterWithdraw.accounted.doubleCounted).toEqual([]);
  });

  it("PR #284 review findings: denied edges, held non-interference, certificateNameKey normalization, and withdrawn role/project at different employer", () => {
    const home = freshTwin("pr284-review-findings");
    const pub = addDocument(
      home,
      {
        name: "public.txt",
        text: [
          "Used DeniedEdgeSkill at Gullwing Ferries.",
          "Used DeniedCertSkill for DeniedEdgeCert.",
          "Used HeldTargetSkill at SecretOnlyCo.",
          "Used CertNormSkill for Harbour Safety Certification.",
          "Used OtherEmpSkill on Portal at Employer A.",
        ].join("\n"),
      },
      AT,
    );
    const heldDoc = addDocument(home, { name: "held.txt", text: "Private note about SecretOnlyCo and SecretAliasCo." }, AT);

    let deniedEdgeSkillId = 0;
    let deniedCertSkillId = 0;
    let deniedEdgeCertId = 0;
    let heldTargetSkillId = 0;
    let certNormSkillId = 0;
    let certNormCertId = 0;
    let otherEmpSkillId = 0;

    write(home, (db) => {
      const on = { db, ...AT };
      const yes = { confirmationState: "owner_confirmed" as const };

      // Finding 1: denied uses_skill and denied evidenced_by edges must NOT be overridden by a still-waiting tie suggestion.
      const gullwing = upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", ...yes }, on);
      deniedEdgeSkillId = upsertCareerNode({ kind: "skill", name: "DeniedEdgeSkill", ...yes }, on).id;
      const e1 = linkCareerNodes({ fromId: gullwing.id, toId: deniedEdgeSkillId, relation: "uses_skill", ...yes }, on);
      invalidateCareerEdge(e1.id, on);
      putTie(db, `${pub.link}#line=1`, { kind: "skill", name: "DeniedEdgeSkill", to: { kind: "employer", name: "Gullwing Ferries" } });

      deniedCertSkillId = upsertCareerNode({ kind: "skill", name: "DeniedCertSkill", ...yes }, on).id;
      deniedEdgeCertId = upsertCareerNode({ kind: "certification", name: "DeniedEdgeCert", validFrom: "2020", ...yes }, on).id;
      const e2 = linkCareerNodes({ fromId: deniedCertSkillId, toId: deniedEdgeCertId, relation: "evidenced_by", ...yes }, on);
      invalidateCareerEdge(e2.id, on);
      putTie(db, `${pub.link}#line=2`, { kind: "skill", name: "DeniedCertSkill", to: { kind: "certification", name: "DeniedEdgeCert" } });

      // Finding 2: a held employer (and its alias) must NOT suppress an unheld waiting tie targeting that name.
      heldTargetSkillId = upsertCareerNode({ kind: "skill", name: "HeldTargetSkill", ...yes }, on).id;
      const heldEmp = upsertCareerNode({ kind: "employer", name: "SecretOnlyCo", attributes: { aliases: ["SecretAliasCo"] } }, on);
      addCareerEvidence({ nodeId: heldEmp.id }, { sourceKind: "document", source: `${heldDoc.link}#line=1`, passage: "Private note about SecretOnlyCo and SecretAliasCo." }, on);
      putTie(db, `${pub.link}#line=3`, { kind: "skill", name: "HeldTargetSkill", to: { kind: "employer", name: "SecretAliasCo" } });

      // Finding 3: certificateNameKey normalization matches "Certificate" / "Certification" variants.
      certNormSkillId = upsertCareerNode({ kind: "skill", name: "CertNormSkill", ...yes }, on).id;
      certNormCertId = upsertCareerNode({ kind: "certification", name: "Harbour Safety Certificate", validFrom: "2021", ...yes }, on).id;
      putTie(db, `${pub.link}#line=4`, { kind: "skill", name: "CertNormSkill", to: { kind: "certification", name: "Harbour Safety Certification" } });

      // Finding 4: withdrawn project linked via part_of to Employer B (no suggestionEmployer attr) must NOT suppress a waiting tie for "Portal" at Employer A.
      const empB = upsertCareerNode({ kind: "employer", name: "Employer B", ...yes }, on);
      const withdrawnProj = upsertCareerNode({ kind: "project", name: "Portal", ...yes }, on);
      linkCareerNodes({ fromId: withdrawnProj.id, toId: empB.id, relation: "part_of", ...yes }, on);
      invalidateCareerNode(withdrawnProj.id, {}, on);
      otherEmpSkillId = upsertCareerNode({ kind: "skill", name: "OtherEmpSkill", ...yes }, on).id;
      putTie(db, `${pub.link}#line=5`, { kind: "skill", name: "OtherEmpSkill", to: { kind: "project", name: "Portal", employer: "Employer A" } });
    });

    holdPaper(home, heldDoc.id);
    write(home, (db) => holdEvidence(db));

    const { result, accounted } = readDb(home, (db) => ({ result: trays(db), accounted: accountedPieces(db) }));
    const untiedLinks = new Set(result.untied.map((r) => r.link));

    // Finding 1: denied edges stay untied despite still-waiting tie suggestions.
    expect(untiedLinks.has(`sosia:fact/${deniedEdgeSkillId}`)).toBe(true);
    expect(untiedLinks.has(`sosia:fact/${deniedCertSkillId}`)).toBe(true);
    expect(untiedLinks.has(`sosia:fact/${deniedEdgeCertId}`)).toBe(true);

    // Finding 2: held employer / alias does NOT interfere with unheld waiting tie.
    expect(untiedLinks.has(`sosia:fact/${heldTargetSkillId}`)).toBe(false);

    // Finding 3: "Harbour Safety Certificate" matches waiting tie to "Harbour Safety Certification".
    expect(untiedLinks.has(`sosia:fact/${certNormSkillId}`)).toBe(false);
    expect(untiedLinks.has(`sosia:fact/${certNormCertId}`)).toBe(false);

    // Finding 4: withdrawn "Portal" at Employer B does NOT suppress waiting tie for "Portal" at Employer A.
    expect(untiedLinks.has(`sosia:fact/${otherEmpSkillId}`)).toBe(false);

    expect(accounted.missing).toEqual([]);
    expect(accounted.doubleCounted).toEqual([]);
    expect(accounted.total).toBe(accounted.visibleFacts.length);

    // Delta findings: (1) denied part_of edge ignored in employer matching, (2) uses_skill/practiced_in equivalence in deniedTieEdges, (3) withdrawn employer alias does NOT suppress waiting tie.
    const homeDelta = freshTwin("pr284-delta-findings");
    const pub2 = addDocument(
      homeDelta,
      {
        name: "public2.txt",
        text: [
          "Used DeniedEquivSkill for ClientEquiv.",
          "Used VisProjSkill on VisProj at Employer A.",
          "ClientAlias worked with WithdrawnAliasName.",
        ].join("\n"),
      },
      AT,
    );
    let deniedEquivSkillId = 0;
    let clientEquivId = 0;
    let visProjId = 0;
    let visProjSkillId = 0;
    let clientAliasId = 0;
    write(homeDelta, (db) => {
      const on = { db, ...AT };
      const yes = { confirmationState: "owner_confirmed" as const };

      // (1) Visible project with a DENIED part_of edge to Employer B must still match a waiting tie scoped to Employer A.
      const empB2 = upsertCareerNode({ kind: "employer", name: "Employer B", ...yes }, on);
      visProjId = upsertCareerNode({ kind: "project", name: "VisProj", validFrom: "2023", ...yes }, on).id;
      const deniedEmpEdge = linkCareerNodes({ fromId: visProjId, toId: empB2.id, relation: "part_of", ...yes }, on);
      invalidateCareerEdge(deniedEmpEdge.id, on);
      visProjSkillId = upsertCareerNode({ kind: "skill", name: "VisProjSkill", ...yes }, on).id;
      putTie(db, `${pub2.link}#line=2`, { kind: "skill", name: "VisProjSkill", to: { kind: "project", name: "VisProj", employer: "Employer A" } });

      // (2) Denied uses_skill between skill and client must suppress waiting practiced_in tie (uses_skill <-> practiced_in equivalence).
      deniedEquivSkillId = upsertCareerNode({ kind: "skill", name: "DeniedEquivSkill", ...yes }, on).id;
      clientEquivId = upsertCareerNode({ kind: "client", name: "ClientEquiv", ...yes }, on).id;
      const deniedCross = linkCareerNodes({ fromId: clientEquivId, toId: deniedEquivSkillId, relation: "uses_skill", ...yes }, on);
      invalidateCareerEdge(deniedCross.id, on);
      putTie(db, `${pub2.link}#line=1`, { kind: "skill", name: "DeniedEquivSkill", to: { kind: "client", name: "ClientEquiv" } });

      // (3) Withdrawn employer's alias must NOT suppress an unrelated waiting client -> employer tie to that alias name.
      const withdrawnEmp = upsertCareerNode({ kind: "employer", name: "OldCo", attributes: { aliases: ["WithdrawnAliasName"] }, ...yes }, on);
      invalidateCareerNode(withdrawnEmp.id, {}, on);
      clientAliasId = upsertCareerNode({ kind: "client", name: "ClientAlias", ...yes }, on).id;
      putTie(db, `${pub2.link}#line=3`, { kind: "client", name: "ClientAlias", to: { kind: "employer", name: "WithdrawnAliasName" } });
    });

    const deltaRes = readDb(homeDelta, (db) => ({ result: trays(db), accounted: accountedPieces(db) }));
    const deltaUntied = new Set(deltaRes.result.untied.map((r) => r.link));
    expect(deltaUntied.has(`sosia:fact/${visProjId}`)).toBe(false);
    expect(deltaUntied.has(`sosia:fact/${visProjSkillId}`)).toBe(false);
    expect(deltaUntied.has(`sosia:fact/${deniedEquivSkillId}`)).toBe(true);
    expect(deltaUntied.has(`sosia:fact/${clientEquivId}`)).toBe(true);
    expect(deltaUntied.has(`sosia:fact/${clientAliasId}`)).toBe(false);
    expect(deltaRes.accounted.missing).toEqual([]);
    expect(deltaRes.accounted.doubleCounted).toEqual([]);
    expect(deltaRes.accounted.total).toBe(deltaRes.accounted.visibleFacts.length);
  });

  it("D34 rich-career probe: every skill, certification, client and project has a tie OR stands in untied (none in neither, none in both) across pass, Undo all, and Take it in again", async () => {
    const richHome = path.join(dir, "rich-d34-untied");
    const career = richCareer();
    makeDemo({ home: richHome, career: "rich" });
    addLinkedInLoose(
      richHome,
      {
        name: "marlo-quill-linkedin",
        files: career.linkedin.map(({ part, csv }) => ({ name: part, bytes: Buffer.from(csv, "utf8") })),
      },
      AT,
    );
    const scriptedClient: ModelClient = {
      model: "scripted-rich-career",
      async ask(prompt) {
        const match = /^The document is called:\s*(.+)$/m.exec(prompt);
        const name = match?.[1]?.trim() ?? "";
        return career.answers[name] ?? JSON.stringify({ suggestions: [], ties: [] });
      },
    };
    startReading(richHome, scriptedClient, { now: () => Date.parse(NOW) });
    await waitForReading(richHome);
    // With PASSES_OPEN = true, startReading automatically runs the follow-on careful pass; if none ran yet, run one.
    const activeAuto = readDb(richHome, (db) => (db.prepare("SELECT COUNT(*) AS n FROM auto_accepts WHERE state = 'active'").get() as { n: number }).n);
    if (activeAuto === 0) {
      const passRes = await runAuto(richHome, { level: "careful", now: NOW, open: true });
      expect(passRes.taken).toBeGreaterThan(0);
    }

    const assertD34 = (stage: string) => {
      readDb(richHome, (db) => {
        const result = trays(db);
        const accounted = accountedPieces(db);
        expect(accounted.missing, `${stage}: missing`).toEqual([]);
        expect(accounted.doubleCounted, `${stage}: doubleCounted`).toEqual([]);
        expect(accounted.total, `${stage}: total`).toBe(accounted.visibleFacts.length);

        const untiedIds = new Set(result.untied.filter((r) => r.link.startsWith("sosia:fact/")).map((r) => Number(r.link.slice(11))));
        const repoIds = new Set(result.projectsFromRepositories.filter((r) => r.link.startsWith("sosia:fact/")).map((r) => Number(r.link.slice(11))));
        const snapshot = careerStateSnapshot(db);
        const nodes = db
          .prepare("SELECT id, kind, name, attributes, invalidated_at FROM career_nodes WHERE invalidated_at IS NULL")
          .all() as Array<{ id: number; kind: CareerNodeKind; name: string; attributes: string; invalidated_at: string | null }>;
        const visibleNodes = nodes.filter((n) => {
          const st = snapshot.nodeStates({ nodeId: n.id }).state;
          return st !== "denied" && st !== "held";
        });
        const visibleIds = new Set(visibleNodes.map((n) => n.id));

        const tiedByEdge = new Set<number>();
        for (const edge of snapshot.edges) {
          if (!visibleIds.has(edge.a) || !visibleIds.has(edge.b)) continue;
          const st = snapshot.edgeStates.get(edge.id);
          if (!st || (!counted(st) && st.state !== "waits")) continue;
          tiedByEdge.add(edge.a);
          tiedByEdge.add(edge.b);
        }

        const tiedByWaiting = new Set<string>();
        const sugRows = db
          .prepare("SELECT from_source, what, NULLIF(sources, '[]') AS sources FROM suggestions WHERE state = 'waiting' AND instr(what, '\"tie\"')")
          .all() as Array<{ from_source: string; what: string; sources: string | null }>;
        for (const sRow of sugRows) {
          const free =
            sRow.sources === null
              ? snapshot.holds(sRow.from_source) === null
              : (JSON.parse(sRow.sources) as Array<{ source: string }>).some((item) => snapshot.holds(item.source) === null);
          if (!free) continue;
          const parsed = TieSchema.safeParse(JSON.parse(sRow.what));
          if (!parsed.success || !relationOf(parsed.data.kind, parsed.data.to.kind)) continue;
          tiedByWaiting.add(`${parsed.data.kind}|${careerNodeKey(parsed.data.kind, parsed.data.name)}`);
          tiedByWaiting.add(`${parsed.data.to.kind}|${careerNodeKey(parsed.data.to.kind, parsed.data.to.name)}`);
        }

        const inNeither: string[] = [];
        const inBoth: string[] = [];
        for (const node of visibleNodes) {
          if (node.kind !== "skill" && node.kind !== "certification" && node.kind !== "client" && node.kind !== "project") continue;
          if (repoIds.has(node.id)) continue;
          const hasTie = tiedByEdge.has(node.id) || tiedByWaiting.has(`${node.kind}|${careerNodeKey(node.kind, node.name)}`);
          const inUntied = untiedIds.has(node.id);
          if (!hasTie && !inUntied) inNeither.push(`${node.kind}:${node.name}`);
          if (hasTie && inUntied) inBoth.push(`${node.kind}:${node.name}`);
        }
        expect(inNeither, `${stage}: in neither`).toEqual([]);
        expect(inBoth, `${stage}: in both`).toEqual([]);
      });
    };

    assertD34("after careful pass");
    const undone = await undoAuto(richHome, { all: true }, { open: true });
    expect(undone.undone.length).toBeGreaterThan(0);
    assertD34("after Undo all");
    const again = await takeAgain(richHome, undone.press!, { open: true });
    expect(again.leftOut).toEqual([]);
    assertD34("after Take it in again");
  }, 60_000);
});
