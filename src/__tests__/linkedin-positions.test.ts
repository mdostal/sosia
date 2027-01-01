// Story rt-68 (PANT-4861): LinkedIn positions, volunteering, projects, and the
// glued-title matching rule. Made-up people, firms and products only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { answerCard, careerCards } from "../career-cards.ts";
import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { SEEN_FILE } from "../intake.ts";
import { loadFolders } from "../load.ts";
import {
  addLinkedIn,
  hasLinkedInHeaders,
  LINKEDIN_PARTS,
  LINKEDIN_READER,
  LINKEDIN_UNKNOWN_HEADERS,
  readLinkedIn,
} from "../material/linkedin.ts";
import { ReadError } from "../material/read.ts";
import { OTHER_PEOPLE_LINKEDIN_PARTS, ownDocumentText } from "../material/text-identity.ts";
import { accept, addDocument, listSuggestions, refuse, suggest, type Change } from "../record.ts";
import {
  factIdentities,
  factMatches,
  matchingFact,
  sameSuggestionIdentity,
  splitGluedRole,
} from "../suggestion-identity.ts";
import { makeZip } from "./material/make.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-linkedin-positions-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-07-01T10:00:00.000Z";

function twin(): string {
  const home = path.join(root, "twin");
  makeDemo({ home, mode: "own" });
  return home;
}

function readDb<T>(home: string, work: (db: ReturnType<typeof openTwin>) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

const GULLWING_ROW = "Gullwing Ferries,Systems developer,Built harbour timetable systems,Harbour,Apr 2009,Aug 2012";
const POSITIONS_CSV = [
  "Company Name,Title,Description,Location,Started On,Finished On",
  GULLWING_ROW,
].join("\n");

const VOLUNTEERING_CSV = [
  "Company Name,Role,Cause,Description,Started On,Finished On",
  "Harbour Bike Kitchen,Volunteer mechanic,Community,Fixed commuter bikes on Saturdays,May 2018,Oct 2021",
].join("\n");

const PROJECTS_CSV = [
  "Title,Description,Url,Started On,Finished On",
  "Tide table,Offline tide predictions for small craft,https://example.invalid/tide-table,Mar 2019,Nov 2020",
].join("\n");

describe("splitGluedRole table of cases", () => {
  it.each([
    ["Systems developer at Gullwing Ferries", { title: "Systems developer", employer: "Gullwing Ferries" }],
    ["Engineer at sea at Gullwing Ferries", { title: "Engineer at sea", employer: "Gullwing Ferries" }],
    ["Systems developer at Atlas Works", { title: "Systems developer", employer: "Atlas Works" }],
    ["Systems developer at GULLWING FERRIES", { title: "Systems developer", employer: "GULLWING FERRIES" }],
    ["Systems developer AT Gullwing Ferries", { title: "Systems developer", employer: "Gullwing Ferries" }],
    ["Systems developer at Dock at Dawn", { title: "Systems developer at Dock", employer: "Dawn" }],
    ["Systems developer at Gullwing-at-Sea", { title: "Systems developer", employer: "Gullwing-at-Sea" }],
    ["Developer at large", { title: "Developer", employer: "large" }],
    ["  Systems developer   at   Gullwing Ferries  ", { title: "Systems developer", employer: "Gullwing Ferries" }],
    ["Developer at-large", null],
    ["Systems developer", null],
    ["at Gullwing Ferries", null],
    ["Systems developer at", null],
    ["Systems developer at ", null],
    ["", null],
  ] as const)("splits %j -> %j", (input, expected) => {
    expect(splitGluedRole(input)).toEqual(expected);
  });
});

describe("rt-68: LinkedIn positions, volunteering and projects reader", () => {
  it("reads Positions.csv as separate title and employer, and leaves empty company with no employer", () => {
    const csv = [
      "Company Name,Title,Description,Location,Started On,Finished On",
      GULLWING_ROW,
      ",Independent consultant,Timetable advisory,Harbour,Sep 2012,Dec 2013",
      "Gullwing Ferries,,Empty title row,,Jan 2014,Dec 2014",
    ].join("\n");
    const got = readLinkedIn(makeZip({ "Positions.csv": csv }));
    expect(got.items).toHaveLength(2);
    expect(got.items[0]!.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Systems developer",
      employer: "Gullwing Ferries",
      summary: "Built harbour timetable systems",
      from: "2009-04",
      to: "2012-08",
    });
    expect(got.items[1]!.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Independent consultant",
      summary: "Timetable advisory",
      from: "2012-09",
      to: "2013-12",
    });
    expect("employer" in got.items[1]!.change).toBe(false);
  });

  it("reads Volunteering.csv as separate title and employer (Company Name or Organization, empty -> no employer)", () => {
    const withOrg = [
      "Organization,Role,Cause,Description,Started On,Finished On",
      "Harbour Bike Kitchen,Volunteer mechanic,Community,Fixed commuter bikes on Saturdays,May 2018,Oct 2021",
      ",Neighbourhood tutor,Education,Helped with maths homework,Jan 2022,",
    ].join("\n");
    const fromCompany = readLinkedIn(makeZip({ "Volunteering.csv": VOLUNTEERING_CSV }));
    expect(fromCompany.items[0]!.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Volunteer mechanic",
      employer: "Harbour Bike Kitchen",
      summary: "Community. Fixed commuter bikes on Saturdays",
      from: "2018-05",
      to: "2021-10",
    });
    const fromOrg = readLinkedIn(makeZip({ "Volunteering.csv": withOrg }));
    expect(fromOrg.items).toHaveLength(2);
    expect(fromOrg.items[0]!.change).toEqual(fromCompany.items[0]!.change);
    expect(fromOrg.items[1]!.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Neighbourhood tutor",
      summary: "Education. Helped with maths homework",
      from: "2022-01",
    });
    expect("employer" in fromOrg.items[1]!.change).toBe(false);
  });

  it("reads Projects.csv as project with dates and no employer, regardless of column order, and refuses unknown headers", () => {
    const got = readLinkedIn(makeZip({ "Projects.csv": PROJECTS_CSV }));
    expect(got.parts).toEqual(["Projects.csv"]);
    expect(got.items).toHaveLength(1);
    expect(got.items[0]!.change).toEqual({
      do: "fact",
      kind: "project",
      name: "Tide table",
      summary: "Offline tide predictions for small craft",
      from: "2019-03",
      to: "2020-11",
    });
    expect("employer" in got.items[0]!.change).toBe(false);

    // Column order free.
    const reordered = "Finished On,Started On,Url,Description,Title\nNov 2020,Mar 2019,https://example.invalid/tide,Offline tide predictions,Tide table";
    expect(readLinkedIn(makeZip({ "Projects.csv": reordered })).items[0]!.change).toEqual({
      do: "fact",
      kind: "project",
      name: "Tide table",
      summary: "Offline tide predictions",
      from: "2019-03",
      to: "2020-11",
    });

    // Unknown headers refused, data row never taken for header.
    const bad = "ProjektName,Jahr\nTide table,2019\n";
    expect(hasLinkedInHeaders("Projects.csv", Buffer.from(bad))).toBe(false);
    expect(() => readLinkedIn(makeZip({ "Projects.csv": bad }))).toThrow(ReadError);
    const trap = "Vorname,Geburtsdatum\nMarlo,Title\n";
    expect(hasLinkedInHeaders("Projects.csv", Buffer.from(trap))).toBe(false);
  });

  it("keeps existing LINKEDIN_PARTS order/names, keeps other people's parts last, and reads exports without Projects.csv as before", () => {
    const withoutProjects = LINKEDIN_PARTS.filter((part) => part !== "Projects.csv");
    expect(withoutProjects).toEqual([
      "Positions.csv",
      "Skills.csv",
      "Education.csv",
      "Publications.csv",
      "Certifications.csv",
      "Honors.csv",
      "Learning.csv",
      "Volunteering.csv",
      "Languages.csv",
      "Profile.csv",
      "Profile Summary.csv",
      "Recommendations_Received.csv",
      "Endorsement_Received_Info.csv",
    ]);
    expect(LINKEDIN_PARTS).toContain("Projects.csv");
    // Projects.csv is an owner part, so it stands before other people's parts and stays in ownDocumentText.
    const projIdx = LINKEDIN_PARTS.indexOf("Projects.csv");
    for (const other of OTHER_PEOPLE_LINKEDIN_PARTS) {
      expect(projIdx).toBeLessThan(LINKEDIN_PARTS.indexOf(other as (typeof LINKEDIN_PARTS)[number]));
    }
    const withRec = readLinkedIn(
      makeZip({
        "Projects.csv": PROJECTS_CSV,
        "Recommendations_Received.csv": "First Name,Last Name,Text,Creation Date,Status\nAda,Fenwick,Kind words,01/01/2023,VISIBLE",
      }),
    );
    expect(ownDocumentText(withRec.text)).toContain("Tide table");
    expect(ownDocumentText(withRec.text)).not.toContain("Kind words");

    // Export without Projects.csv works as before and refuses messages/contacts.
    const noProjects = readLinkedIn(
      makeZip({
        "Positions.csv": POSITIONS_CSV,
        "Skills.csv": "Name\nTimetable design",
        "messages.csv": "FROM,TO,CONTENT\nSomeone,Owner,Private chat",
        "Connections.csv": "First Name,Last Name\nPrivate,Contact",
      }),
    );
    expect(noProjects.parts).toEqual(["Positions.csv", "Skills.csv"]);
    expect(noProjects.text).not.toContain("Private chat");
    expect(noProjects.text).not.toContain("Private,Contact");
  });

  it("raises LINKEDIN_READER to 3 so previously read exports are re-read at the next sync", async () => {
    expect(LINKEDIN_READER).toBe(3);
    const home = twin();
    const folder = path.join(root, "sync-export");
    fs.mkdirSync(folder, { recursive: true });
    const zipPath = path.join(folder, "export.zip");
    fs.writeFileSync(zipPath, makeZip({ "Positions.csv": POSITIONS_CSV, "Projects.csv": PROJECTS_CSV }));

    // Simulate a previous v2 load: Positions.csv was read as glued and accepted, Projects.csv was not yet supported,
    // and seen.json recorded linkedin: 2 for the zip.
    const oldDoc = addDocument(home, { name: "export.zip", text: `LinkedIn export: Positions.csv\n${POSITIONS_CSV}` }, { now: NOW });
    suggest(
      home,
      {
        source: `${oldDoc.link}#line=3`,
        change: {
          do: "fact",
          kind: "role",
          name: "Systems developer at Gullwing Ferries",
          summary: "Built harbour timetable systems",
          from: "2009-04",
          to: "2012-08",
        },
        passage: GULLWING_ROW,
        place: "line 3",
      },
      { now: NOW },
    );
    const [oldSug] = readDb(home, (db) => listSuggestions(db, "waiting"));
    accept(home, [oldSug!.id], { now: NOW });

    const stat = fs.lstatSync(zipPath);
    const { createHash } = await import("node:crypto");
    const fileKey = createHash("sha256").update(fs.realpathSync(zipPath)).digest("hex");
    fs.writeFileSync(
      path.join(home, SEEN_FILE),
      JSON.stringify({ [fileKey]: { size: stat.size, mtimeMs: stat.mtimeMs, linkedin: 2 } }),
    );

    // Sync re-reads the zip because linkedin (2) !== LINKEDIN_READER (3).
    const synced = await loadFolders(home, { folders: [folder], now: NOW });
    expect(synced.counts.cameIn).toBe(1);
    // Only Tide table from Projects.csv waits; the already-accepted Gullwing role is not doubled.
    expect(synced.counts.waiting).toBe(1);
    const waiting = readDb(home, (db) => listSuggestions(db, "waiting"));
    expect(waiting.map((s) => s.change)).toEqual([
      {
        do: "fact",
        kind: "project",
        name: "Tide table",
        summary: "Offline tide predictions for small craft",
        from: "2019-03",
        to: "2020-11",
      },
    ]);
    // Confirmed role kept its original name and no second role was added.
    const roles = readDb(
      home,
      (db) => db.prepare("SELECT name FROM career_nodes WHERE kind = 'role' AND name LIKE '%Systems developer%'").all() as Array<{ name: string }>,
    );
    expect(roles).toEqual([{ name: "Systems developer at Gullwing Ferries" }]);

    // A subsequent sync sees the file as already loaded and adds nothing.
    const again = await loadFolders(home, { folders: [folder], now: NOW });
    expect(again.sameAs).toEqual([{ name: "export.zip", kind: "zip", why: "already loaded" }]);
    expect(again.counts.waiting).toBe(0);
  });
});

describe("rt-68: card matching and glued-title rule", () => {
  it("merges LinkedIn position and resume role onto one Gullwing Ferries card line with sources 2", () => {
    const home = twin();
    addLinkedIn(home, { name: "export.zip", bytes: makeZip({ "Positions.csv": POSITIONS_CSV }) }, { now: NOW });

    const resumeText = "Gullwing Ferries — Systems developer (Apr 2009 to Aug 2012): Built ferry timetable schedules.";
    const resume = addDocument(home, { name: "resume.txt", text: resumeText }, { now: NOW });
    expect(
      suggest(
        home,
        {
          source: `${resume.link}#line=1`,
          change: {
            do: "fact",
            kind: "role",
            name: "Systems developer",
            employer: "Gullwing Ferries",
            from: "2009-04",
            to: "2012-08",
          },
          passage: resumeText,
          place: "line 1",
        },
        { now: NOW },
      ),
    ).toBe("added");

    const { cards } = readDb(home, (db) => careerCards(db, { limit: 20 }));
    const gullwing = cards.find((c) => c.employer === "Gullwing Ferries");
    expect(gullwing).toBeDefined();
    const roleLines = gullwing!.lines.filter((l) => l.kind === "role");
    expect(roleLines).toHaveLength(1);
    expect(roleLines[0]).toMatchObject({
      name: "Systems developer",
      sources: 2,
      ticked: true,
    });
  });

  it("adds no second job and never renames a confirmed glued fact when the export is read again or another source arrives", () => {
    const home = twin();
    // Simulate a twin that read this export under v2 and accepted "Systems developer at Gullwing Ferries".
    const oldDoc = addDocument(home, { name: "export-old.zip", text: `LinkedIn export: Positions.csv\n${POSITIONS_CSV}` }, { now: NOW });
    suggest(
      home,
      {
        source: `${oldDoc.link}#line=3`,
        change: {
          do: "fact",
          kind: "role",
          name: "Systems developer at Gullwing Ferries",
          summary: "Built harbour timetable systems",
          from: "2009-04",
          to: "2012-08",
        },
        passage: GULLWING_ROW,
        place: "line 3",
      },
      { now: NOW },
    );
    const [oldSug] = readDb(home, (db) => listSuggestions(db, "waiting"));
    const [accepted] = accept(home, [oldSug!.id], { now: NOW });
    const factId = Number(accepted!.link.slice("sosia:fact/".length));

    // Re-read the same export with the new reader.
    const second = addLinkedIn(home, { name: "export-new.zip", bytes: makeZip({ "Positions.csv": POSITIONS_CSV }) }, { now: NOW });
    expect(second).toMatchObject({ suggested: 0, seen: 1 });
    expect(readDb(home, (db) => listSuggestions(db, "waiting"))).toEqual([]);

    // Now a resume (different source/passage) also claims the split role.
    const resumeText = "Systems developer at Gullwing Ferries (2009-04 to 2012-08).";
    const resume = addDocument(home, { name: "resume.txt", text: resumeText }, { now: NOW });
    const splitChange: Change = {
      do: "fact",
      kind: "role",
      name: "Systems developer",
      employer: "Gullwing Ferries",
      from: "2009-04",
      to: "2012-08",
    };
    expect(
      suggest(home, { source: `${resume.link}#line=1`, change: splitChange, passage: resumeText }, { now: NOW }),
    ).toBe("added");

    // factMatches finds the confirmed glued fact as sure.
    const matched = readDb(home, (db) => matchingFact(splitChange, factIdentities(db)));
    expect(matched?.id).toBe(factId);
    expect(matched?.name).toBe("Systems developer at Gullwing Ferries");

    // Card attaches the waiting resume suggestion to the existing confirmed fact without creating a second job.
    const { cards } = readDb(home, (db) => careerCards(db, { limit: 20 }));
    const gullwing = cards.find((c) => c.employer === "Gullwing Ferries");
    expect(gullwing).toBeDefined();
    const roleLines = gullwing!.lines.filter((l) => l.kind === "role");
    expect(roleLines).toHaveLength(1);
    expect(roleLines[0]!.fact).toMatchObject({
      id: factId,
      name: "Systems developer at Gullwing Ferries",
      confirmed: true,
    });
    expect(roleLines[0]!.sources).toBe(2);

    // Accepting the card line updates the same fact, adds no second job, and keeps its original name.
    const answered = answerCard(home, { lines: [{ key: roleLines[0]!.key, yes: true }] }, { now: NOW });
    expect(answered.lines[0]).toMatchObject({ state: "saved", fact: factId });

    const allRoles = readDb(
      home,
      (db) => db.prepare("SELECT id, name FROM career_nodes WHERE kind = 'role' AND name LIKE '%Systems developer%'").all() as Array<{ id: number; name: string }>,
    );
    expect(allRoles).toEqual([{ id: factId, name: "Systems developer at Gullwing Ferries" }]);

    // Even after the confirmed glued fact has a role_at edge, a third source still matches it and adds no second job.
    const notesText = "Worked as Systems developer for Gullwing Ferries from April 2009.";
    const notes = addDocument(home, { name: "notes.txt", text: notesText }, { now: NOW });
    suggest(home, { source: `${notes.link}#line=1`, change: splitChange, passage: notesText }, { now: NOW });
    const matchedAgain = readDb(home, (db) => matchingFact(splitChange, factIdentities(db)));
    expect(matchedAgain?.id).toBe(factId);
    const { cards: cardsAfter } = readDb(home, (db) => careerCards(db, { limit: 20 }));
    const gullwingAfter = cardsAfter.find((c) => c.employer === "Gullwing Ferries");
    expect(gullwingAfter!.lines.filter((l) => l.kind === "role")).toHaveLength(1);
    expect(gullwingAfter!.lines.find((l) => l.kind === "role")!.fact?.id).toBe(factId);
  });

  it("joins a waiting old glued suggestion onto the new split role's line rather than standing beside it, and a third import adds nothing", () => {
    const home = twin();
    // Old v2 waiting suggestion (glued, no employer).
    const oldDoc = addDocument(home, { name: "export-old.zip", text: `LinkedIn export: Positions.csv\n${POSITIONS_CSV}` }, { now: NOW });
    suggest(
      home,
      {
        source: `${oldDoc.link}#line=3`,
        change: {
          do: "fact",
          kind: "role",
          name: "Systems developer at Gullwing Ferries",
          summary: "Built harbour timetable systems",
          from: "2009-04",
          to: "2012-08",
        },
        passage: GULLWING_ROW,
        place: "line 3",
      },
      { now: NOW },
    );
    const [oldWaiting] = readDb(home, (db) => listSuggestions(db, "waiting"));

    // Read the export again with the new reader.
    const second = addLinkedIn(home, { name: "export-v3.zip", bytes: makeZip({ "Positions.csv": POSITIONS_CSV }) }, { now: NOW });
    expect(second.suggested).toBe(1);

    const { cards } = readDb(home, (db) => careerCards(db, { limit: 20 }));
    // No separate "No employer named" line for the old glued role.
    const noneCard = cards.find((c) => c.of === "none");
    expect(noneCard?.lines.filter((l) => l.name.includes("Gullwing")) ?? []).toEqual([]);

    // One single line on the Gullwing Ferries card holding BOTH suggestions.
    const gullwing = cards.find((c) => c.employer === "Gullwing Ferries");
    expect(gullwing).toBeDefined();
    const roleLines = gullwing!.lines.filter((l) => l.kind === "role");
    expect(roleLines).toHaveLength(1);
    expect(roleLines[0]!.ids).toContain(oldWaiting!.id);
    expect(roleLines[0]!.ids).toHaveLength(2);
    expect(roleLines[0]!.sources).toBe(1); // Both came from LinkedIn exports -> 1 distinct source.
    expect(roleLines[0]!.ticked).toBe(true);
    expect(roleLines[0]!.questions ?? []).toEqual([]);

    // Reading the same export a third time adds nothing.
    const third = addLinkedIn(home, { name: "export-v3-again.zip", bytes: makeZip({ "Positions.csv": POSITIONS_CSV }) }, { now: NOW });
    expect(third).toMatchObject({ suggested: 0, seen: 1 });

    // Accepting the joined line creates one role fact and settles both suggestions.
    const res = answerCard(home, { lines: [{ key: roleLines[0]!.key, yes: true }] }, { now: NOW });
    expect(res.lines[0]!.state).toBe("saved");
    expect(readDb(home, (db) => listSuggestions(db, "waiting"))).toEqual([]);
    const madeRoles = readDb(
      home,
      (db) => db.prepare("SELECT name FROM career_nodes WHERE kind = 'role' AND name LIKE '%Systems developer%'").all() as Array<{ name: string }>,
    );
    expect(madeRoles).toHaveLength(1);
  });

  it("never guesses an employer: 'Developer at large' with no employer 'large' stays unmatched", () => {
    const home = twin();
    const doc = addDocument(home, { name: "bio.txt", text: "Worked as Developer at large from 2019 to 2021.\nDeveloper at Gullwing Ferries." }, { now: NOW });
    const atLarge: Change = { do: "fact", kind: "role", name: "Developer at large", from: "2019", to: "2021" };
    const bareDev: Change = { do: "fact", kind: "role", name: "Developer", from: "2019", to: "2021" };
    const gullwingDev: Change = { do: "fact", kind: "role", name: "Developer", employer: "Gullwing Ferries", from: "2019", to: "2021" };

    suggest(home, { source: `${doc.link}#line=1`, change: atLarge, passage: "Worked as Developer at large from 2019 to 2021." }, { now: NOW });
    suggest(home, { source: `${doc.link}#line=2`, change: gullwingDev, passage: "Developer at Gullwing Ferries." }, { now: NOW });

    readDb(home, (db) => {
      const facts = factIdentities(db);
      expect(sameSuggestionIdentity(atLarge, bareDev, facts)).toBe(false);
      expect(sameSuggestionIdentity(atLarge, gullwingDev, facts)).toBe(false);
      expect(factMatches(atLarge, facts).maybe).toEqual([]);
    });

    const { cards } = readDb(home, (db) => careerCards(db, { limit: 20 }));
    expect(cards.find((c) => c.employer.toLowerCase() === "large")).toBeUndefined();
    const noneCard = cards.find((c) => c.of === "none");
    expect(noneCard?.lines.some((l) => l.name === "Developer at large")).toBe(true);
  });

  it("handles titles with 'at', employers with 'at' (inside a word vs whole word), ALL CAPS companies, and two stays at one employer", () => {
    const home = twin();
    const text = [
      "Engineer at sea at Gullwing Ferries (2010-01 to 2012-06).",
      "Systems developer at Atlas Works (2013-01 to 2015-01).",
      "Systems developer at Dock at Dawn (2015-02 to 2016-02).",
      "Systems developer at GULLWING FERRIES (2009-04 to 2012-08).",
      "Systems developer at Gullwing Ferries (2018-01 to 2020-06).",
    ].join("\n");
    const doc = addDocument(home, { name: "history.txt", text }, { now: NOW });

    // 1. Title containing "at" itself: last whole-word "at" splits cleanly.
    const seaGlued: Change = { do: "fact", kind: "role", name: "Engineer at sea at Gullwing Ferries", from: "2010-01", to: "2012-06" };
    const seaSplit: Change = { do: "fact", kind: "role", name: "Engineer at sea", employer: "Gullwing Ferries", from: "2010-01", to: "2012-06" };

    // 2. Employer containing "at" inside a word ("Atlas Works") -> matches.
    const atlasGlued: Change = { do: "fact", kind: "role", name: "Systems developer at Atlas Works", from: "2013-01", to: "2015-01" };
    const atlasSplit: Change = { do: "fact", kind: "role", name: "Systems developer", employer: "Atlas Works", from: "2013-01", to: "2015-01" };

    // 3. Employer containing whole-word "at" ("Dock at Dawn") -> last whole-word "at" splits before "Dawn", so stays safely unmatched.
    const dockGlued: Change = { do: "fact", kind: "role", name: "Systems developer at Dock at Dawn", from: "2015-02", to: "2016-02" };
    const dockSplit: Change = { do: "fact", kind: "role", name: "Systems developer", employer: "Dock at Dawn", from: "2015-02", to: "2016-02" };

    // 4. Company in ALL CAPS ("GULLWING FERRIES") -> matches "Gullwing Ferries".
    const capsGlued: Change = { do: "fact", kind: "role", name: "Systems developer at GULLWING FERRIES", from: "2009-04", to: "2012-08" };
    const stay1Split: Change = { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08" };

    // 5. Two stays at one employer: stay 2 (2018-01) must NOT match stay 1 (2009-04).
    const stay2Split: Change = { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2018-01", to: "2020-06" };

    readDb(home, (db) => {
      const facts = factIdentities(db);
      expect(sameSuggestionIdentity(seaGlued, seaSplit, facts)).toBe(true);
      expect(sameSuggestionIdentity(seaSplit, seaGlued, facts)).toBe(true);
      expect(sameSuggestionIdentity(atlasGlued, atlasSplit, facts)).toBe(true);
      expect(sameSuggestionIdentity(dockGlued, dockSplit, facts)).toBe(false);
      expect(sameSuggestionIdentity(capsGlued, stay1Split, facts)).toBe(true);
      expect(sameSuggestionIdentity(capsGlued, stay2Split, facts)).toBe(false);
    });

    // Put Stay 1 (ALL CAPS glued) on file with owner's yes, then suggest both Stay 1 (split) and Stay 2 (split).
    suggest(home, { source: `${doc.link}#line=4`, change: capsGlued, passage: text.split("\n")[3]! }, { now: NOW });
    const [capsSug] = readDb(home, (db) => listSuggestions(db, "waiting"));
    const [capsFact] = accept(home, [capsSug!.id], { now: NOW });
    const stay1Id = Number(capsFact!.link.slice("sosia:fact/".length));

    const resume = addDocument(
      home,
      { name: "resume.txt", text: "Stay 1: Systems developer 2009-04..2012-08.\nStay 2: Systems developer 2018-01..2020-06." },
      { now: NOW },
    );
    suggest(home, { source: `${resume.link}#line=1`, change: stay1Split, passage: "Stay 1: Systems developer 2009-04..2012-08." }, { now: NOW });
    suggest(home, { source: `${resume.link}#line=2`, change: stay2Split, passage: "Stay 2: Systems developer 2018-01..2020-06." }, { now: NOW });

    readDb(home, (db) => {
      const facts = factIdentities(db);
      expect(matchingFact(stay1Split, facts)?.id).toBe(stay1Id);
      expect(matchingFact(stay2Split, facts)).toBeUndefined();
      expect(factMatches(stay2Split, facts).maybe).toEqual([]);
    });

    const { cards } = readDb(home, (db) => careerCards(db, { limit: 20 }));
    const gullwing = cards.find((c) => c.employer === "Gullwing Ferries");
    expect(gullwing).toBeDefined();
    const roleLines = gullwing!.lines.filter((l) => l.kind === "role");
    expect(roleLines).toHaveLength(2);
    const stay1Line = roleLines.find((l) => l.from.some((d) => d.at === "2009-04"));
    const stay2Line = roleLines.find((l) => l.from.some((d) => d.at === "2018-01"));
    expect(stay1Line?.fact).toMatchObject({ id: stay1Id, name: "Systems developer at GULLWING FERRIES", confirmed: true });
    expect(stay2Line?.fact).toBeNull();
  });

  it("refusal of an old glued role covers the new split role on re-import", () => {
    const home = twin();
    const oldDoc = addDocument(home, { name: "export-old.zip", text: `LinkedIn export: Positions.csv\n${POSITIONS_CSV}` }, { now: NOW });
    suggest(
      home,
      {
        source: `${oldDoc.link}#line=3`,
        change: {
          do: "fact",
          kind: "role",
          name: "Systems developer at Gullwing Ferries",
          summary: "Built harbour timetable systems",
          from: "2009-04",
          to: "2012-08",
        },
        passage: GULLWING_ROW,
      },
      { now: NOW },
    );
    const [oldSug] = readDb(home, (db) => listSuggestions(db, "waiting"));
    refuse(home, [oldSug!.id], { now: NOW });

    const again = addLinkedIn(home, { name: "export-v3.zip", bytes: makeZip({ "Positions.csv": POSITIONS_CSV }) }, { now: NOW });
    expect(again).toMatchObject({ suggested: 0, seen: 1 });
    expect(readDb(home, (db) => listSuggestions(db, "waiting"))).toEqual([]);
  });

  it("leaves unknown-header Projects.csv out during loadFolders with LINKEDIN_UNKNOWN_HEADERS", async () => {
    const home = twin();
    const folder = path.join(root, "bad-projects");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "Projects.csv"), "ProjektName,Jahr\nTide table,2019\n");
    const report = await loadFolders(home, { folders: [folder], now: NOW });
    expect(report.cameIn).toEqual([]);
    expect(report.leftOut).toEqual([{ name: "Projects.csv", kind: "linkedin", why: LINKEDIN_UNKNOWN_HEADERS }]);
  });
});
