// A LinkedIn export (story ap-22). Made-up people and a made-up export only:
// every test makes its own demo twin. Code reads the zip, no model.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { addLinkedIn, isLinkedInExport, readLinkedIn } from "../material/linkedin.ts";
import { ReadError } from "../material/read.ts";
import { accept, listSuggestions, refuse } from "../record.ts";
import { open } from "../twin.ts";
import { makeZip } from "./material/make.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-linkedin-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-07-01T10:00:00.000Z";
function twin(mode: "own" | "mirror" = "own"): string {
  const home = path.join(root, `twin-${mode}`);
  makeDemo({ home, mode });
  return home;
}
function read<T>(home: string, work: (db: ReturnType<typeof openTwin>) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

// Other people's words and names: none of them may be kept anywhere.
const SECRET_MESSAGE = "Quillon Marrowfeld says the kiln party is on Thursday";
const SECRET_CONTACT = "Brindlewick Osterhaven";
const SECRET_EMAIL = "brindlewick@example.invalid";

const POSITIONS = [
  "Company Name,Title,Description,Location,Started On,Finished On",
  'Ember Hollow Pottery,Glaze Technician,"Mixed glazes for the salt kiln.',
  'Kept the firing log.",Riverton,Mar 2019,Aug 2022',
  "Copperleaf Studio,Kiln Builder,,Lakeside,Sep 2022,",
].join("\r\n");
const SKILLS = ["Name", "Salt glazing", "Kiln repair"].join("\n");
const EDUCATION = ["School Name,Start Date,End Date,Notes,Degree Name,Activities", "Northvale College of Craft,2014,2018,,BA Ceramics,Pottery club"].join("\n");
const PUBLICATIONS = ["Name,Published On,Description,Publisher,Url", "Reading a Downdraft Kiln,\"Jun 1, 2021\",Notes on draft and reduction,Clay Quarterly,https://example.invalid/kiln"].join("\n");
const MESSAGES = ["CONVERSATION ID,FROM,TO,DATE,CONTENT", `1,${SECRET_CONTACT},Owner,2024-01-01,${SECRET_MESSAGE}`].join("\n");
const CONNECTIONS = ["Notes:", '"When exporting your connection data, you may notice that some of the email addresses are missing."', "", "First Name,Last Name,URL,Email Address,Company,Position,Connected On", `Brindlewick,Osterhaven,https://example.invalid/in/b,${SECRET_EMAIL},Ash Lane,Potter,01 Jan 2024`].join("\n");

function exportZip(files: Record<string, string> = {}): Buffer {
  return makeZip({
    "Positions.csv": POSITIONS,
    "Skills.csv": SKILLS,
    "Education.csv": EDUCATION,
    "Publications.csv": PUBLICATIONS,
    "messages.csv": MESSAGES,
    "Connections.csv": CONNECTIONS,
    "Invitations.csv": `From,To,Sent At,Message\n${SECRET_CONTACT},Owner,2024-01-01,${SECRET_MESSAGE}`,
    ...files,
  });
}

/** Every byte under the twin's folder, as text. */
function everything(home: string): string {
  let all = "";
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else all += fs.readFileSync(file).toString("latin1");
    }
  };
  walk(home);
  return all;
}

describe("reading a LinkedIn export", () => {
  it("knows a LinkedIn export from another zip, and from a Word file", () => {
    expect(isLinkedInExport("Basic_LinkedInDataExport.zip", exportZip())).toBe(true);
    expect(isLinkedInExport("photos.zip", makeZip({ "kiln.txt": "a photo" }))).toBe(false);
    expect(isLinkedInExport("letter.docx", makeZip({ "word/document.xml": "<w:document/>" }))).toBe(false);
    expect(isLinkedInExport("notes.txt", Buffer.from("Skills.csv"))).toBe(false);
  });

  it("finds the roles, skills, education and publications, each with its line, and only those parts", () => {
    const got = readLinkedIn(exportZip());
    expect(got.parts).toEqual(["Positions.csv", "Skills.csv", "Education.csv", "Publications.csv"]);
    const lines = got.text.split("\n");
    const at = (line: number) => lines[line - 1];
    const byName = new Map(got.items.map((item) => [item.change.name, item]));

    // rt-68: Positions.csv now reads title and employer apart instead of gluing "Title at Company".
    const glaze = byName.get("Glaze Technician")!;
    expect(glaze.change).toEqual({ do: "fact", kind: "role", name: "Glaze Technician", employer: "Ember Hollow Pottery", summary: "Mixed glazes for the salt kiln.\nKept the firing log.", from: "2019-03", to: "2022-08" });
    expect(glaze.to - glaze.line).toBe(1);
    expect(at(glaze.line)).toContain("Ember Hollow Pottery,Glaze Technician");
    expect(byName.get("Kiln Builder")!.change).toEqual({ do: "fact", kind: "role", name: "Kiln Builder", employer: "Copperleaf Studio", from: "2022-09" });

    expect(at(byName.get("Salt glazing")!.line)).toBe("Salt glazing");
    expect(byName.get("Kiln repair")!.change).toEqual({ do: "fact", kind: "skill", name: "Kiln repair" });
    expect(byName.get("BA Ceramics, Northvale College of Craft")!.change).toEqual({ do: "fact", kind: "education", name: "BA Ceramics, Northvale College of Craft", summary: "Pottery club", from: "2014", to: "2018" });
    expect(byName.get("Reading a Downdraft Kiln")!.change).toEqual({ do: "fact", kind: "outcome", name: "Reading a Downdraft Kiln", summary: "Published by Clay Quarterly. Notes on draft and reduction", from: "2021-06-01" });
    expect(got.items).toHaveLength(6);

    expect(got.text).not.toContain(SECRET_MESSAGE);
    expect(got.text).not.toContain(SECRET_CONTACT);
    expect(got.text).not.toContain("Brindlewick");
  });

  it("finds the parts in a folder inside the zip, and with a note above the columns", () => {
    const got = readLinkedIn(makeZip({ "Export/Skills.csv": `Notes:\n"Your skills."\n\nName\nWheel throwing` }));
    expect(got.items.map((item) => item.change.name)).toEqual(["Wheel throwing"]);
  });

  it("guesses no date it cannot read", () => {
    const got = readLinkedIn(makeZip({ "Positions.csv": "Company Name,Title,Description,Location,Started On,Finished On\nAsh Lane,Potter,,,sometime," }));
    // rt-68: title and employer are kept apart rather than glued into "Potter at Ash Lane".
    expect(got.items[0]!.change).toEqual({ do: "fact", kind: "role", name: "Potter", employer: "Ash Lane" });
  });

  it("says so when a zip has none of the parts Sosia reads", () => {
    expect(() => readLinkedIn(makeZip({ "messages.csv": MESSAGES }))).toThrow(ReadError);
    expect(() => readLinkedIn(Buffer.from("not a zip"))).toThrow(ReadError);
  });
});

describe("adding a LinkedIn export", () => {
  it("suggests each role, skill, education and publication from its line, and makes no fact", () => {
    const home = twin();
    const factsBefore = read(home, (db) => (db.prepare("SELECT COUNT(*) AS n FROM career_nodes").get() as { n: number }).n);
    const added = addLinkedIn(home, { name: "/Users/someone/Downloads/Basic_LinkedInDataExport.zip", bytes: exportZip() }, { now: NOW });
    expect(added).toMatchObject({ as: "linkedin", name: "Basic_LinkedInDataExport.zip", added: true, suggested: 6, seen: 0 });

    const waiting = read(home, (db) => listSuggestions(db, "waiting"));
    expect(waiting).toHaveLength(6);
    const text = read(home, (db) => (db.prepare("SELECT text FROM documents WHERE id = ?").get(added.id) as { text: string }).text).split("\n");
    for (const s of waiting) {
      const m = /^sosia:document\/(\d+)#line=(\d+)$/.exec(s.source)!;
      expect(Number(m[1])).toBe(added.id);
      expect(s.passage.split("\n")[0]).toBe(text[Number(m[2]) - 1]);
      expect(s.place).toMatch(/^lines? \d+/);
    }
    const skill = waiting.find((s) => s.change.name === "Salt glazing")!;
    const opened = read(home, (db) => open(db, skill.source));
    expect(opened).toMatchObject({ name: "Basic_LinkedInDataExport.zip" });
    expect(read(home, (db) => (db.prepare("SELECT COUNT(*) AS n FROM career_nodes").get() as { n: number }).n)).toBe(factsBefore);

    // A yes makes the fact, with its line as evidence.
    const [made] = accept(home, [skill.id], { now: NOW });
    expect(made!.link).toMatch(/^sosia:fact\/\d+$/);
    const evidence = read(home, (db) => db.prepare("SELECT source, passage FROM career_evidence WHERE source = ?").all(skill.source) as Array<{ source: string; passage: string }>);
    expect(evidence).toEqual([{ source: skill.source, passage: "Salt glazing" }]);
  });

  it("stores no message and no contact anywhere, and never keeps the zip", () => {
    const home = twin();
    addLinkedIn(home, { name: "export.zip", bytes: exportZip() }, { now: NOW });
    const all = everything(home);
    expect(all).not.toContain(SECRET_MESSAGE);
    expect(all).not.toContain(SECRET_CONTACT);
    expect(all).not.toContain("Brindlewick");
    expect(all).not.toContain(SECRET_EMAIL);
    expect(fs.existsSync(path.join(home, "files"))).toBe(false);
    expect(read(home, (db) => db.prepare("SELECT file FROM documents").all())).toEqual([{ file: null }]);
  });

  it("suggests only what is new in a newer export", () => {
    const home = twin();
    addLinkedIn(home, { name: "export-1.zip", bytes: exportZip() }, { now: NOW });
    const first = read(home, (db) => listSuggestions(db));
    refuse(home, [first.find((s) => s.change.name === "Kiln repair")!.id]);

    const newer = exportZip({
      "Skills.csv": `${SKILLS}\nRaku firing`,
      "Positions.csv": `${POSITIONS}\r\nCinder Row Works,Studio Lead,,Lakeside,Jan 2025,`,
    });
    const again = addLinkedIn(home, { name: "export-2.zip", bytes: newer }, { now: NOW });
    expect(again).toMatchObject({ as: "linkedin", added: true, suggested: 2, seen: 6 });
    const all = read(home, (db) => listSuggestions(db));
    // rt-68: Studio Lead carries its employer separately instead of gluing "Studio Lead at Cinder Row Works".
    expect(all.slice(first.length).map((s) => s.change.name).sort()).toEqual(["Raku firing", "Studio Lead"]);
    // The refused skill does not come back.
    expect(all.filter((s) => s.change.name === "Kiln repair")).toHaveLength(1);

    const same = addLinkedIn(home, { name: "export-2 copy.zip", bytes: newer }, { now: NOW });
    expect(same).toMatchObject({ added: false, suggested: 0, seen: 8 });
  });

  it("writes nothing to a mirror", () => {
    const home = twin("mirror");
    expect(() => addLinkedIn(home, { name: "export.zip", bytes: exportZip() }, { now: NOW })).toThrow(/mirror/);
  });
});
