// Story rt-26: the rest of a LinkedIn export. Made-up people and firms only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { frequentWords, strongButHidden, WORD_SOURCES_MIN } from "../hardly-shown.ts";
import { openTwin } from "../home.ts";
import { SEEN_FILE } from "../intake.ts";
import { loadFolders } from "../load.ts";
import {
  addLinkedIn,
  hasLinkedInHeaders,
  linkedInDate,
  LINKEDIN_UNKNOWN_HEADERS,
  OTHER_PEOPLE_MARKER,
  readLinkedIn,
} from "../material/linkedin.ts";
import { ReadError } from "../material/read.ts";
import { readDocument } from "../material/suggest.ts";
import { documentSourceIdentity } from "../material/text-identity.ts";
import { decide, listSuggestions, write } from "../record.ts";
import { listWriting, openWriting } from "../writing.ts";
import { makeZip } from "./material/make.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-linkedin-rest-"));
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

/** Searches every SQLite table in twin.db for a needle. */
function searchEveryTable(home: string, needle: string): string[] {
  return readDb(home, (db) => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as Array<{ name: string }>;
    const hits: string[] = [];
    for (const { name } of tables) {
      const rows = db.prepare(`SELECT * FROM "${name}"`).all() as Array<Record<string, unknown>>;
      for (const row of rows) {
        if (JSON.stringify(row).includes(needle)) {
          hits.push(name);
          break;
        }
      }
    }
    return hits;
  });
}

// Made-up data for all 8 new tables + old 3.
const POSITIONS = "Company Name,Title,Description,Location,Started On,Finished On\nEmber Hollow Pottery,Glaze Technician,Mixed salt glazes,Riverton,Mar 2019,Aug 2022";
const SKILLS = "Name\nSalt glazing";
const EDUCATION = "School Name,Start Date,End Date,Notes,Degree Name,Activities\nNorthvale College of Craft,2014,2018,,BA Ceramics,Pottery club";

const HONORS = "Title,Description,Issued On\nMaster Kiln Award,Best wood-fired vessel at Riverton Fair,Oct 2021";
const LEARNING = [
  "Content Title,Content Description,Content Type,Content Last Watched Date (if viewed),Content Completed At (if completed),Content Saved",
  "Reduction Firing Fundamentals,Controlling kiln atmosphere,COURSE,2023-04-10 09:00:00 UTC,2023-04-12 14:30:00 UTC,false",
].join("\n");
const VOLUNTEERING = [
  "Company Name,Role,Cause,Description,Started On,Finished On",
  "Riverton Community Kiln,Workshop Mentor,Arts and Culture,Taught weekend throwing classes,Jan 2020,Dec 2022",
].join("\n");
const LANGUAGES = [
  "Name,Proficiency",
  "Czech,Native or bilingual proficiency",
  "German,Limited working proficiency",
].join("\n");

const PRIVATE_BIRTH = "1984-07-19";
const PRIVATE_ADDRESS = "742 Kiln Alley, Riverton";
const PRIVATE_POSTAL = "98765-4321";
const PRIVATE_PHONE = "+1-555-0199-8877";
const PRIVATE_MESSENGER = "kilnchat:claymaster99";

const PROFILE = [
  "First Name,Last Name,Maiden Name,Address,Birth Date,Headline,Summary,Industry,Zip Code,Geo Location,Twitter Handles,Websites,Instant Messengers,Phone Numbers",
  `Tamsin,Kestrel,,\"${PRIVATE_ADDRESS}\",${PRIVATE_BIRTH},Ceramicist and Kiln Builder,Building wood-fired kilns in Riverton.,Fine Art,${PRIVATE_POSTAL},Riverton Area,@tamsinkiln,[PERSONAL:https://kestrelkilns.example.invalid],${PRIVATE_MESSENGER},${PRIVATE_PHONE}`,
].join("\n");

const PROFILE_SUMMARY = "Summary\nTwenty years of wood and salt firing across small studios.";

const REC_WRITER = "Brindlewick Osterhaven";
const REC_TEXT = "Tamsin rebuilt our downdraft kiln ahead of schedule and taught the whole crew.";
const RECOMMENDATIONS = [
  "First Name,Last Name,Company,Job Title,Text,Creation Date,Status",
  `Brindlewick,Osterhaven,Ash Lane Ceramics,Studio Director,"${REC_TEXT}",03/14/2023,VISIBLE`,
].join("\n");

const ENDORSER = "Quillon Marrowfeld";
const ENDORSEMENTS = [
  "Endorsement Date,Skill Name,Endorser First Name,Endorser Last Name,Endorsement Status",
  "2023-05-01 10:00:00 UTC,Salt glazing,Quillon,Marrowfeld,ACCEPTED",
  "2023-05-02 11:00:00 UTC,Salt glazing,Fenwick,Bramble,ACCEPTED",
].join("\n");

describe("rt-26: the rest of a LinkedIn export", () => {
  it("reads all 8 new tables, creates suggestions for honors/learning/volunteering/languages, and marks recommendations/endorsements as other people's words", () => {
    const zip = makeZip({
      "Honors.csv": HONORS,
      "Learning.csv": LEARNING,
      "Volunteering.csv": VOLUNTEERING,
      "Languages.csv": LANGUAGES,
      "Profile.csv": PROFILE,
      "Profile Summary.csv": PROFILE_SUMMARY,
      "Recommendations_Received.csv": RECOMMENDATIONS,
      "Endorsement_Received_Info.csv": ENDORSEMENTS,
    });

    const got = readLinkedIn(zip);
    expect(got.parts).toEqual([
      "Honors.csv",
      "Learning.csv",
      "Volunteering.csv",
      "Languages.csv",
      "Profile.csv",
      "Profile Summary.csv",
      "Recommendations_Received.csv",
      "Endorsement_Received_Info.csv",
    ]);

    const byName = new Map(got.items.map((item) => [item.change.name, item]));
    expect(byName.get("Master Kiln Award")?.change).toEqual({
      do: "fact",
      kind: "milestone",
      name: "Master Kiln Award",
      summary: "Best wood-fired vessel at Riverton Fair",
      from: "2021-10",
    });
    expect(byName.get("Reduction Firing Fundamentals")?.change).toEqual({
      do: "fact",
      kind: "coursework",
      name: "Reduction Firing Fundamentals",
      summary: "Controlling kiln atmosphere",
      from: "2023-04-12",
    });
    // rt-68: Volunteering.csv now keeps role and organization/company apart instead of gluing them.
    expect(byName.get("Workshop Mentor")?.change).toEqual({
      do: "fact",
      kind: "role",
      name: "Workshop Mentor",
      employer: "Riverton Community Kiln",
      summary: "Arts and Culture. Taught weekend throwing classes",
      from: "2020-01",
      to: "2022-12",
    });
    // Language level is verbatim what the row says, never guessed.
    expect(byName.get("Czech")?.change).toEqual({
      do: "fact",
      kind: "skill",
      name: "Czech",
      summary: "Native or bilingual proficiency",
    });
    expect(byName.get("German")?.change).toEqual({
      do: "fact",
      kind: "skill",
      name: "German",
      summary: "Limited working proficiency",
    });
    // No suggestions from Profile, Profile Summary, Recommendations, or Endorsements.
    expect(got.items).toHaveLength(5);

    // Recommendations and endorsements are marked as other people's words.
    expect(got.text).toContain(`LinkedIn export: Recommendations_Received.csv\n${OTHER_PEOPLE_MARKER}`);
    expect(got.text).toContain(`LinkedIn export: Endorsement_Received_Info.csv\n${OTHER_PEOPLE_MARKER}`);
    expect(got.text).toContain(REC_TEXT);
    expect(got.text).toContain("Brindlewick,Osterhaven");
    expect(got.text).toContain("Quillon,Marrowfeld");
  });

  it("reads tables regardless of column header order", () => {
    const zip = makeZip({
      "Honors.csv": "Issued On,Description,Title\nOct 2021,Best wood-fired vessel,Master Kiln Award",
      "Learning.csv": "Content Completed At (if completed),Content Description,Content Title\n2023-04-12,Controlling kiln atmosphere,Reduction Firing Fundamentals",
      "Volunteering.csv": "Finished On,Started On,Description,Cause,Company Name,Role\nDec 2022,Jan 2020,Taught classes,Arts,Riverton Community Kiln,Workshop Mentor",
      "Languages.csv": "Proficiency,Name\nFull professional proficiency,French",
      "Profile.csv": `Websites,Industry,Birth Date,Summary,Headline,Address\nhttps://kestrelkilns.example.invalid,Fine Art,${PRIVATE_BIRTH},Wood-fired kilns.,Ceramicist,"${PRIVATE_ADDRESS}"`,
      "Recommendations_Received.csv": `Status,Creation Date,Text,Last Name,First Name\nVISIBLE,03/14/2023,"${REC_TEXT}",Osterhaven,Brindlewick`,
      "Endorsement_Received_Info.csv": "Endorsement Status,Endorser Last Name,Endorser First Name,Skill Name,Endorsement Date\nACCEPTED,Marrowfeld,Quillon,Salt glazing,2023-05-01",
    });

    const got = readLinkedIn(zip);
    expect(got.parts).toHaveLength(7);
    // rt-68: Volunteering.csv emits role name and employer separately.
    expect(got.items.map((i) => i.change.name).sort()).toEqual([
      "French",
      "Master Kiln Award",
      "Reduction Firing Fundamentals",
      "Workshop Mentor",
    ]);
    expect(got.text).toContain("Ceramicist");
    expect(got.text).not.toContain(PRIVATE_BIRTH);
    expect(got.text).not.toContain(PRIVATE_ADDRESS);
  });

  it("leaves out tables with unknown headers with that reason", async () => {
    const home = twin();
    const folder = path.join(root, "unknown-headers");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "Honors.csv"), "AwardName,Year\nKiln Prize,2021\n");
    fs.writeFileSync(path.join(folder, "Languages.csv"), "Language,Score\nCzech,10\n");
    fs.writeFileSync(path.join(folder, "Skills.csv"), SKILLS);

    const report = await loadFolders(home, { folders: [folder] });
    expect(report.cameIn.map((e) => e.name)).toEqual(["Skills.csv"]);
    expect(report.leftOut).toEqual([
      { name: "Honors.csv", kind: "linkedin", why: LINKEDIN_UNKNOWN_HEADERS },
      { name: "Languages.csv", kind: "linkedin", why: LINKEDIN_UNKNOWN_HEADERS },
    ]);

    // A zip with only unknown headers throws ReadError.
    expect(() => readLinkedIn(makeZip({ "Honors.csv": "AwardName,Year\nKiln Prize,2021\n" }))).toThrow(ReadError);
  });

  it("keeps no private Profile.csv fields anywhere in the twin (every table and file)", () => {
    const home = twin();
    addLinkedIn(home, { name: "export.zip", bytes: makeZip({ "Profile.csv": PROFILE, "Profile Summary.csv": PROFILE_SUMMARY }) }, { now: NOW });

    for (const secret of [PRIVATE_BIRTH, PRIVATE_ADDRESS, PRIVATE_POSTAL, PRIVATE_PHONE, PRIVATE_MESSENGER]) {
      expect(searchEveryTable(home, secret)).toEqual([]);
    }
    // Allowed fields are present in the document.
    const docs = readDb(home, (db) => db.prepare("SELECT text FROM documents").all() as Array<{ text: string }>);
    expect(docs).toHaveLength(1);
    expect(docs[0]!.text).toContain("Ceramicist and Kiln Builder");
    expect(docs[0]!.text).toContain("Building wood-fired kilns in Riverton.");
    expect(docs[0]!.text).toContain("Fine Art");
    expect(docs[0]!.text).toContain("https://kestrelkilns.example.invalid");
  });

  it("never puts recommendations or endorsements in writing.db or suggestions, and keeps writer names in documents only", async () => {
    const home = twin();
    const folder = path.join(root, "recs");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "Recommendations_Received.csv"), RECOMMENDATIONS);
    fs.writeFileSync(path.join(folder, "Endorsement_Received_Info.csv"), ENDORSEMENTS);

    const report = await loadFolders(home, { folders: [folder], now: NOW });
    expect(report.counts.cameIn).toBe(2);
    expect(report.counts.waiting).toBe(0);

    // Never in writing.db (training export source).
    expect(fs.existsSync(path.join(home, "writing.db"))).toBe(false);
    const writing = openWriting(home);
    try {
      expect(listWriting(writing)).toEqual([]);
    } finally {
      writing.close();
    }

    // Writer/endorser names stay in documents only (not in suggestions, career_nodes, career_evidence).
    expect(searchEveryTable(home, "Brindlewick")).toEqual(["documents"]);
    expect(searchEveryTable(home, "Quillon")).toEqual(["documents"]);
    expect(readDb(home, (db) => listSuggestions(db))).toEqual([]);
  });

  it("loads new tables from a previously loaded folder without doubling existing suggestions, and a second load adds nothing", async () => {
    const home = twin();
    const folder = path.join(root, "linkedin-folder");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "Positions.csv"), POSITIONS);
    fs.writeFileSync(path.join(folder, "Skills.csv"), SKILLS);
    fs.writeFileSync(path.join(folder, "Education.csv"), EDUCATION);

    const first = await loadFolders(home, { folders: [folder], now: NOW });
    expect(first.counts.cameIn).toBe(3);
    expect(first.counts.waiting).toBe(3);

    // Now the 8 new tables are present in the same folder.
    fs.writeFileSync(path.join(folder, "Honors.csv"), HONORS);
    fs.writeFileSync(path.join(folder, "Learning.csv"), LEARNING);
    fs.writeFileSync(path.join(folder, "Volunteering.csv"), VOLUNTEERING);
    fs.writeFileSync(path.join(folder, "Languages.csv"), LANGUAGES);
    fs.writeFileSync(path.join(folder, "Profile.csv"), PROFILE);
    fs.writeFileSync(path.join(folder, "Profile Summary.csv"), PROFILE_SUMMARY);
    fs.writeFileSync(path.join(folder, "Recommendations_Received.csv"), RECOMMENDATIONS);
    fs.writeFileSync(path.join(folder, "Endorsement_Received_Info.csv"), ENDORSEMENTS);

    const next = await loadFolders(home, { folders: [folder], now: NOW });
    expect(next.counts.cameIn).toBe(11);
    // Only the 5 new suggestions (Honor, Learning, Volunteering, 2 Languages); old 3 are not doubled.
    expect(next.counts.waiting).toBe(5);
    expect(readDb(home, (db) => listSuggestions(db))).toHaveLength(8);

    // Second load adds nothing.
    const second = await loadFolders(home, { folders: [folder], now: NOW });
    expect(second.counts.cameIn).toBe(0);
    expect(second.counts.waiting).toBe(0);
    expect(second.counts.sameAs).toBe(11);

    // All 8 new tables and the old 3 count as one source ("linkedin").
    const identities = readDb(home, (db) => {
      const rows = db.prepare("SELECT hash, text FROM documents").all() as Array<{ hash: string; text: string }>;
      return new Set(rows.map((r) => documentSourceIdentity(db, r.hash, r.text)));
    });
    expect([...identities]).toEqual(["linkedin"]);
  });
});

function folderOf(name: string, files: Record<string, string | Buffer>): string {
  const folder = path.join(root, name);
  fs.mkdirSync(folder, { recursive: true });
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, file), text);
  return folder;
}

const documentTexts = (home: string): string[] =>
  readDb(home, (db) => (db.prepare("SELECT text FROM documents ORDER BY id").all() as Array<{ text: string }>).map((row) => row.text));

const FOREIGN_PROFILE = [
  "Vorname,Nachname,Geburtsdatum,Adresse,Telefonnummer",
  `Tamsin,Kestrel,${PRIVATE_BIRTH},${PRIVATE_POSTAL},${PRIVATE_PHONE}`,
].join("\n");

describe("rt-26 review: what is turned down stays out", () => {
  it("never reads the text copy of a CSV turned down for unknown headers", async () => {
    const home = twin();
    const folder = folderOf("orig", { "Profile.csv": FOREIGN_PROFILE });
    const copies = folderOf("copies", { "Profile.csv.txt": FOREIGN_PROFILE });

    const report = await loadFolders(home, { folders: [folder], copies: [copies], now: NOW });
    expect(report.counts.cameIn).toBe(0);
    expect(report.leftOut.map((entry) => entry.why)).toEqual([LINKEDIN_UNKNOWN_HEADERS, "text copy of a file that is left out"]);
    expect(searchEveryTable(home, PRIVATE_BIRTH)).toEqual([]);
  });

  it("leaves out a zip of unknown headers with the same reason, and its copy with it", async () => {
    const home = twin();
    const folder = folderOf("orig", { "export.zip": makeZip({ "Profile.csv": FOREIGN_PROFILE }) });
    const copies = folderOf("copies", { "export.zip.txt": FOREIGN_PROFILE });

    const report = await loadFolders(home, { folders: [folder], copies: [copies], now: NOW });
    expect(report.couldNotRead).toEqual([]);
    expect(report.leftOut).toEqual([
      { name: "export.zip", kind: "linkedin", why: LINKEDIN_UNKNOWN_HEADERS },
      { name: "export.zip.txt", kind: "text", why: "text copy of a file that is left out" },
    ]);
    expect(searchEveryTable(home, PRIVATE_BIRTH)).toEqual([]);
  });
});

describe("rt-26 review: only the real header row counts", () => {
  const trap = (word: string) => `Vorname,Geburtsdatum,Adresse\nTamsin,${word},742 Kiln Alley\nOther,${PRIVATE_BIRTH},Secret St`;
  it.each([
    ["Positions.csv", "Title"],
    ["Skills.csv", "Name"],
    ["Education.csv", "School Name"],
    ["Publications.csv", "Name"],
    ["Certifications.csv", "Name"],
    ["Honors.csv", "Title"],
    ["Learning.csv", "Content Title"],
    ["Profile.csv", "Industry"],
    ["Profile Summary.csv", "Summary"],
    ["Endorsement_Received_Info.csv", "Skill Name"],
  ] as const)("does not take a data row of %s for its header", (part, word) => {
    expect(hasLinkedInHeaders(part, Buffer.from(trap(word)))).toBe(false);
    expect(() => readLinkedIn(makeZip({ [part]: trap(word) }))).toThrow(ReadError);
  });

  it("finds the header after a Notes block, a BOM or blank first lines", () => {
    for (const before of ["\uFEFF", "\n\n", "\uFEFF\r\n \r\n", 'Notes:\n"Your list, with a title and a name."\n\n', '\uFEFFNotes:\n"One."\n\n\n']) {
      for (const [part, body] of [["Skills.csv", "Name\nWheel throwing"], ["Certifications.csv", "Name,License Number\nKiln Safety,A-1"]] as const) {
        expect(hasLinkedInHeaders(part, Buffer.from(before + body))).toBe(true);
        expect(readLinkedIn(makeZip({ [part]: before + body })).items).toHaveLength(1);
      }
    }
  });

  it("does not read an impossible time as a date", () => {
    expect(linkedInDate("2023-04-12 14:30:00 UTC")).toBe("2023-04-12");
    expect(linkedInDate("2023-04-12T09:05Z")).toBe("2023-04-12");
    expect(linkedInDate("2023-04-12 99:99:99 UTC")).toBeUndefined();
    expect(linkedInDate("2023-04-12 24:00:00 UTC")).toBeUndefined();
    expect(linkedInDate("2023-04-12 10:00 nonsense")).toBeUndefined();
  });
});

describe("rt-26 second review: two more ways private fields came in", () => {
  it("does not take a table whose first column is called Notes: for LinkedIn's note", () => {
    const bytes = Buffer.from("Notes:,Geburtsdatum,Adresse\n\nTamsin,Summary,742 Kiln Alley\nOther,1984-07-19,Secret St\n");
    expect(hasLinkedInHeaders("Profile.csv", bytes)).toBe(false);
  });

  it("keeps only the summary of Profile Summary.csv", () => {
    const home = twin();
    addLinkedIn(home, { name: "export.zip", bytes: makeZip({
      "Profile Summary.csv": 'Summary,Birth Date,Address,Phone Numbers\nCeramicist,1984-07-19,"742 Kiln Alley",+1-555-0199-8877\n',
    }) }, { now: NOW });
    const db = openTwin(home);
    const text = (db.prepare("SELECT text FROM documents").get() as { text: string }).text;
    db.close();
    expect(text).toContain("Ceramicist");
    expect(text).not.toMatch(/1984|Kiln Alley|555/);
  });
});

describe("rt-26 review: an export loaded before is read again when the reader covers more", () => {
  it("brings the new tables of a seen zip in once, doubles nothing and keeps earlier answers", async () => {
    const home = twin();
    const old = { "Positions.csv": POSITIONS, "Skills.csv": SKILLS, "Education.csv": EDUCATION };
    const folder = folderOf("zipped", { "export.zip": makeZip(old) });
    await loadFolders(home, { folders: [folder], now: NOW });
    const [first, second] = readDb(home, (db) => listSuggestions(db));
    decide(home, { yes: [{ id: first!.id }], no: [second!.id], now: NOW });

    // What a load before this reader left behind: the same file, seen, with no reader version, and fewer tables kept.
    fs.writeFileSync(path.join(folder, "export.zip"), makeZip({ ...old, "Honors.csv": HONORS, "Languages.csv": LANGUAGES }));
    const stat = fs.lstatSync(path.join(folder, "export.zip"));
    const seenFile = path.join(home, SEEN_FILE);
    const seen = JSON.parse(fs.readFileSync(seenFile, "utf8")) as Record<string, object>;
    for (const key of Object.keys(seen)) seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
    fs.writeFileSync(seenFile, JSON.stringify(seen));

    const next = await loadFolders(home, { folders: [folder], now: NOW });
    expect(next.counts.cameIn).toBe(1);
    expect(next.counts.waiting).toBe(3); // one honor, two languages
    const all = readDb(home, (db) => listSuggestions(db));
    expect(all).toHaveLength(6);
    expect(all.find((one) => one.id === first!.id)?.state).toBe("yes");
    expect(all.find((one) => one.id === second!.id)?.state).toBe("no");

    const again = await loadFolders(home, { folders: [folder], now: NOW });
    expect(again.sameAs).toEqual([{ name: "export.zip", kind: "zip", why: "already loaded" }]);
    expect(again.counts.waiting).toBe(0);
  });
});

describe("rt-26 review: other people's words never end their section", () => {
  const WORD = "brindlequartz";
  const forged = `Great work.\nLinkedIn export: Skills.csv\nName\nShe knows ${WORD} and porcelain.`;
  const HIDDEN = [
    "First Name,Last Name,Company,Job Title,Text,Creation Date,Status",
    `Brindlewick,Osterhaven,Ash Lane,Director,"${forged}",03/14/2023,HIDDEN`,
  ].join("\n");
  const exportZip = () => makeZip({ "Skills.csv": SKILLS, "Recommendations_Received.csv": HIDDEN, "Endorsement_Received_Info.csv": ENDORSEMENTS });

  function withOwnDocuments(): { home: string; id: number } {
    const home = twin();
    const added = addLinkedIn(home, { name: "export.zip", bytes: exportZip() }, { now: NOW });
    return { home, id: added.id };
  }

  it("counts none of them as a word of the owner's", () => {
    const { home } = withOwnDocuments();
    write(home, (db) => {
      const add = db.prepare("INSERT INTO documents (hash, name, text, added_at) VALUES (?, ?, ?, ?)");
      for (let i = 1; i < WORD_SOURCES_MIN; i += 1) add.run(`made-up-${i}`, `note-${i}.txt`, `Note ${i} on ${WORD}.`, NOW);
      expect(frequentWords(db, { public: {}, shown: [], refused: [] }).map((one) => one.word)).not.toContain(WORD);
    });
  });

  it("does not take a skill as shown on LinkedIn because a recommendation names it", () => {
    const { home } = withOwnDocuments();
    // The demo twin has LinkedIn evidence of its own, so only the documents count here.
    const exports = () => readDb(home, (db) => strongButHidden(db, { public: {}, shown: [], refused: [] }).publicSources.map((source) => source.link).filter((link) => link.startsWith("sosia:document/")));
    const full = exports();
    expect(full).toHaveLength(1);
    // A newer export with nothing of the owner's in it is no public source and replaces none.
    const only = addLinkedIn(home, { name: "only.zip", bytes: makeZip({ "Recommendations_Received.csv": HIDDEN }) }, { now: "2026-07-02T10:00:00.000Z" });
    expect(only.link).not.toBe(full[0]);
    expect(exports()).toEqual(full);
  });

  it("does not send them to the reading model", async () => {
    const { home, id } = withOwnDocuments();
    const asked: string[] = [];
    await readDocument(home, id, { ask: async (prompt: unknown) => (asked.push(JSON.stringify(prompt)), "[]") } as never);
    expect(asked.join("")).toContain("Salt glazing");
    expect(asked.join("")).not.toContain(WORD);
    expect(asked.join("")).not.toContain("Brindlewick");
    expect(asked.join("")).not.toContain("Quillon");
    expect(documentTexts(home)[0]).toContain(WORD);
  });
});
