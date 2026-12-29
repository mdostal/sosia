// New material lands here (story so-09): folders the owner names are read,
// folders the owner refuses never are. Made-up twins, folders and people only;
// every test makes its own in a temporary folder.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEMO_OWNER, makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { addFolder, allowFolder, readIntake, refuseFolder, removeFolder, syncIntake } from "../intake.ts";
import { search } from "../meaning.ts";
import { nameSpeaker } from "../record.ts";
import { find, open } from "../twin.ts";
import { openWriting } from "../writing.ts";
import { DOCUMENTS } from "./material/make.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-intake-"));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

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
function put(file: string, text: string | Buffer): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}
/** Every byte of the twin's database files, to look for a word in. */
const twinBytes = (home: string): string =>
  fs
    .readdirSync(home)
    .filter((name) => name.startsWith("twin.db"))
    .map((name) => fs.readFileSync(path.join(home, name)).toString("latin1"))
    .join("\n");
const writingTexts = (home: string): string[] => {
  const db = openWriting(home);
  try {
    return (db.prepare("SELECT text FROM pieces").all() as Array<{ text: string }>).map((row) => row.text);
  } finally {
    db.close();
  }
};

/** A Circleback-style export: a heading, then the stored transcript form. */
const WORK_CALL = [
  "# Kiln service call",
  "",
  "## Transcript",
  `- [00:03] **${DEMO_OWNER}:** The bisque shelves crack when the damper sticks shut overnight.`,
  "- [00:20] **Robin Vale:** What do you change first?",
  `- [00:31] **${DEMO_OWNER}:** I replace the damper pin and log the cooling curve every hour.`,
].join("\n");

const UNNAMED_CALL = ["[00:02] Speaker 1: The quenching tank for the tongs sits beside the forge.", "[00:12] Robin Vale: And the anvil height?", "[00:18] Speaker 1: Wrist height, so the hammer falls true."].join("\n");

const PRIVATE_CALL = ["[00:02] Speaker 1: My therapist moved the session to Tuesday.", `[00:09] ${DEMO_OWNER}: Then the glaze firing waits a day.`].join("\n");

const MAIL_FROM_OWNER = [
  `From: ${DEMO_OWNER} <owner@example.org>`,
  "To: Robin Vale <robin@example.org>",
  "Subject: Firing schedule for the spring course",
  "Date: Tue, 3 Mar 2020 09:15:00 +0000",
  "Message-ID: <a1@example.org>",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Robin, the spring course fires on Thursdays this year, because the big kiln needs a full day to cool before we can unload it safely.",
  "",
  "On Mon, 2 Mar 2020, Robin Vale wrote:",
  "> When do we fire?",
].join("\r\n");

const MAIL_FROM_OTHER = [
  "From: Robin Vale <robin@example.org>",
  `To: ${DEMO_OWNER} <owner@example.org>`,
  "Subject: Clay order",
  "Date: Wed, 4 Mar 2020 10:00:00 +0000",
  "",
  "The stoneware order arrives next week with twenty bags of porcelain and a new batch of grog for the throwing class.",
].join("\r\n");

describe("the folder lists", () => {
  it("are empty at first, and never make a file by being read", () => {
    const home = twin();
    expect(readIntake(home)).toEqual({ folders: [], refuse: [] });
    expect(fs.existsSync(path.join(home, "intake.json"))).toBe(false);
  });

  it("keep named and refused folders outside twin.db, readable by the owner only", () => {
    const home = twin();
    const calls = path.join(root, "Studio Calls");
    fs.mkdirSync(calls);
    addFolder(home, calls, "recordings");
    refuseFolder(home, path.join(calls, "Clinic"));
    expect(readIntake(home)).toEqual({ folders: [{ path: calls, as: "recordings" }], refuse: [path.join(calls, "Clinic")] });
    expect(fs.statSync(path.join(home, "intake.json")).mode & 0o077).toBe(0);
    expect(twinBytes(home)).not.toContain("Studio Calls");
    removeFolder(home, calls);
    allowFolder(home, path.join(calls, "Clinic"));
    expect(readIntake(home)).toEqual({ folders: [], refuse: [] });
  });

  it("takes only whole paths, and the same folder once", () => {
    const home = twin();
    expect(() => addFolder(home, "relative/folder")).toThrow(/whole path/);
    const calls = path.join(root, "calls");
    fs.mkdirSync(calls);
    addFolder(home, calls);
    addFolder(home, `${calls}/`);
    expect(readIntake(home).folders).toHaveLength(1);
  });
});

describe("a new work recording", () => {
  it("is searchable the moment it is synced, at its turn", async () => {
    const home = twin();
    const calls = path.join(root, "Studio Calls");
    put(path.join(calls, "kiln-service-call.md"), WORK_CALL);
    addFolder(home, calls);
    const result = await syncIntake(home, { now: NOW });
    expect(result.added).toHaveLength(1);
    expect(result.added[0]).toMatchObject({ name: "kiln-service-call.md", as: "recording", held: null });
    const link = result.added[0]!.link!;
    const hits = read(home, (db) => find(db, "damper pin cooling curve"));
    expect(hits[0]?.link).toBe(`${link}#turn=2`);
    const searched = await read(home, (db) => search(db, "damper pin cooling curve", { meaning: null }));
    expect(searched.hits.map((hit) => hit.link)).toContain(`${link}#turn=2`);
    expect(read(home, (db) => open(db, `${link}#turn=2`))).toMatchObject({ held: null });
    // Somebody else's turn is never searchable.
    expect(read(home, (db) => find(db, "What do you change first")).filter((hit) => hit.link.startsWith(`${link}#`))).toEqual([]);
  });

  it("is dated by its file", async () => {
    const home = twin();
    const calls = path.join(root, "calls");
    const file = put(path.join(calls, "call.md"), WORK_CALL);
    const when = new Date("2026-06-30T08:00:00.000Z");
    fs.utimesSync(file, when, when);
    addFolder(home, calls);
    const [added] = (await syncIntake(home, { now: NOW })).added;
    const row = read(home, (db) => db.prepare("SELECT occurred_at FROM episodes WHERE id = ?").get(added!.id!) as { occurred_at: string });
    expect(row.occurred_at).toBe(when.toISOString());
  });
});

describe("a refused folder", () => {
  const MARKER = "zqxjv marker from the refused folder";

  function plant(): { home: string; named: string; refused: string } {
    const home = twin();
    const named = path.join(root, "Everything");
    const refused = path.join(named, "Clinic Letters Zq");
    put(path.join(named, "kiln-service-call.md"), WORK_CALL);
    put(path.join(refused, "visit.md"), `# Visit\n\n## Transcript\n- [00:01] **${DEMO_OWNER}:** ${MARKER}`);
    put(path.join(refused, "note.txt"), `${MARKER} in a note`);
    put(path.join(refused, "deeper", "mail.eml"), MAIL_FROM_OWNER.replace("spring course", MARKER));
    return { home, named, refused };
  }

  function expectNothingFrom(home: string, refused: string) {
    expect(twinBytes(home)).not.toContain("zqxjv");
    expect(twinBytes(home)).not.toContain("Clinic Letters");
    expect(twinBytes(home)).not.toContain(refused);
    expect(writingTexts(home).join("\n")).not.toContain("zqxjv");
    expect(read(home, (db) => find(db, "zqxjv"))).toEqual([]);
  }

  it("is never opened, and nothing from it is taken", async () => {
    const { home, named, refused } = plant();
    addFolder(home, named);
    refuseFolder(home, refused);
    const listed = vi.spyOn(fs, "readdirSync");
    const opened = vi.spyOn(fs, "readFileSync");
    const result = await syncIntake(home, { now: NOW });
    const touched = [...listed.mock.calls, ...opened.mock.calls].map((call) => String(call[0]));
    expect(touched.filter((file) => file.startsWith(refused))).toEqual([]);
    expect(result.added.map((one) => one.name)).toEqual(["kiln-service-call.md"]);
    expect(result.refused).toBe(1);
    expectNothingFrom(home, refused);
  });

  it("wins when it is named too, or when a named folder sits inside it", async () => {
    const { home, refused } = plant();
    addFolder(home, refused);
    addFolder(home, path.join(refused, "deeper"));
    refuseFolder(home, refused);
    const result = await syncIntake(home, { now: NOW });
    expect(result.added).toEqual([]);
    expectNothingFrom(home, refused);
  });

  it("is not reached through a symbolic link", async () => {
    const { home, refused } = plant();
    const other = path.join(root, "Other");
    fs.mkdirSync(other);
    fs.symlinkSync(refused, path.join(other, "a-link-to-it"));
    fs.symlinkSync(path.join(refused, "note.txt"), path.join(other, "linked-note.txt"));
    addFolder(home, other);
    refuseFolder(home, refused);
    const result = await syncIntake(home, { now: NOW });
    expect(result.added).toEqual([]);
    expect(result.links).toBe(2);
    expectNothingFrom(home, refused);
  });

  it("refuses a named folder that is itself a link into a refused one", async () => {
    const { home, refused } = plant();
    const link = path.join(root, "looks-harmless");
    fs.symlinkSync(refused, link);
    addFolder(home, link);
    refuseFolder(home, refused);
    const result = await syncIntake(home, { now: NOW });
    expect(result.added).toEqual([]);
    expectNothingFrom(home, refused);
  });
});

describe("an unnamed voice", () => {
  it("holds the recording until the owner names it once, and a later sync keeps it open", async () => {
    const home = twin();
    const calls = path.join(root, "calls");
    put(path.join(calls, "forge-call.txt"), UNNAMED_CALL);
    addFolder(home, calls, "recordings");
    const [added] = (await syncIntake(home, { now: NOW })).added;
    expect(added).toMatchObject({ as: "recording", held: "owner's voice not named" });
    expect(read(home, (db) => find(db, "quenching tank tongs"))).toEqual([]);

    expect(nameSpeaker(home, added!.link!, "Speaker 1")).toMatchObject({ held: null, searchable: 2 });
    expect(read(home, (db) => find(db, "quenching tank tongs"))[0]?.link).toBe(`${added!.link}#turn=0`);

    // Changed on disk or not, the owner's word holds.
    fs.appendFileSync(path.join(calls, "forge-call.txt"), "\n");
    await syncIntake(home, { now: NOW });
    expect(read(home, (db) => find(db, "quenching tank tongs"))[0]?.link).toBe(`${added!.link}#turn=0`);
  });
});

describe("what else lands", () => {
  it("holds a recording that looks private, and the same file twice is one recording", async () => {
    const home = twin();
    const calls = path.join(root, "calls");
    put(path.join(calls, "a.vtt"), `WEBVTT\n\n00:00:02.000 --> 00:00:05.000\n<v Speaker 1>My therapist moved the session.\n\n00:00:09.000 --> 00:00:12.000\n<v ${DEMO_OWNER}>Then the glaze firing waits a day.`);
    put(path.join(calls, "b.txt"), PRIVATE_CALL);
    put(path.join(calls, "copy", "b.txt"), PRIVATE_CALL);
    addFolder(home, calls, "recordings");
    const result = await syncIntake(home, { now: NOW });
    expect(result.added.map((one) => one.held)).toEqual(["may be private", "may be private", "may be private"]);
    expect(new Set(result.added.map((one) => one.link)).size).toBe(2);
    expect(read(home, (db) => find(db, "glaze firing waits"))).toEqual([]);
  });

  it("takes a document as if the owner had added it", async () => {
    const home = twin();
    const papers = path.join(root, "Papers");
    const paper = DOCUMENTS.find((d) => d.name === "heat-flow-paper.pdf")!;
    put(path.join(papers, paper.name), paper.bytes);
    put(path.join(papers, "studio-notes.md"), "Notes on the studio.\nThe wheel needs a new belt.");
    addFolder(home, papers);
    const result = await syncIntake(home, { now: NOW });
    expect(result.added.map((one) => [one.name, one.as])).toEqual([
      ["heat-flow-paper.pdf", "document"],
      ["studio-notes.md", "document"],
    ]);
    const row = read(home, (db) => db.prepare("SELECT name, file, text FROM documents WHERE id = ?").get(result.added[0]!.id!) as { name: string; file: string; text: string });
    expect(row).toMatchObject({ name: "heat-flow-paper.pdf", text: paper.text });
    expect(fs.readFileSync(path.join(home, "files", row.file)).equals(paper.bytes)).toBe(true);
    expect(result.added[0]!.link).toBe(`sosia:document/${result.added[0]!.id}`);
    expect(twinBytes(home)).not.toContain("Papers");
  });

  it("takes mail the owner sent as writing, and leaves mail from others", async () => {
    const home = twin();
    const mail = path.join(root, "Sent");
    put(path.join(mail, "1.eml"), MAIL_FROM_OWNER);
    put(path.join(mail, "2.eml"), MAIL_FROM_OTHER);
    addFolder(home, mail, "mail");
    const result = await syncIntake(home, { now: NOW });
    expect(result.added).toEqual([expect.objectContaining({ name: "1.eml", as: "mail", link: null, state: "own" })]);
    expect(result.notFromOwner).toBe(1);
    const texts = writingTexts(home);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain("fires on Thursdays");
    expect(texts[0]).not.toContain("When do we fire");
    expect(texts.join("\n")).not.toContain("stoneware");
  });

  it("takes the others when one file cannot be read, and names that one by its file name only", async () => {
    const home = twin();
    const drop = path.join(root, "Drop Box Private");
    put(path.join(drop, "good.md"), WORK_CALL);
    put(path.join(drop, "broken.pdf"), Buffer.from("%PDF-1.4 this is not really a pdf"));
    put(path.join(drop, "nobody-speaks.vtt"), "WEBVTT\n\n");
    addFolder(home, drop);
    const result = await syncIntake(home, { now: NOW });
    expect(result.added.map((one) => one.name)).toEqual(["good.md"]);
    expect(result.failed.map((one) => one.name).sort()).toEqual(["broken.pdf", "nobody-speaks.vtt"]);
    for (const failed of result.failed) {
      expect(failed.why).toBeTruthy();
      expect(failed.why).not.toContain(drop);
    }
    expect(JSON.stringify(result)).not.toContain("Drop Box Private");
  });

  it("reads an unchanged folder once", async () => {
    const home = twin();
    const calls = path.join(root, "calls");
    put(path.join(calls, "call.md"), WORK_CALL);
    put(path.join(calls, "notes.txt"), "A note about the wheel belt.");
    addFolder(home, calls);
    await syncIntake(home, { now: NOW });
    const opened = vi.spyOn(fs, "readFileSync");
    const again = await syncIntake(home, { now: NOW });
    expect(again.added).toEqual([]);
    expect(again.unchanged).toBe(2);
    expect(opened.mock.calls.map((call) => String(call[0])).filter((file) => file.startsWith(calls))).toEqual([]);
    expect(fs.readFileSync(path.join(home, "intake-seen.json"), "utf8")).not.toContain(calls);
  });

  it("leaves hidden files and folders alone, and says a named folder is not there", async () => {
    const home = twin();
    const calls = path.join(root, "calls");
    put(path.join(calls, ".hidden.md"), WORK_CALL);
    put(path.join(calls, ".git", "call.md"), WORK_CALL);
    addFolder(home, calls);
    addFolder(home, path.join(root, "gone"));
    const result = await syncIntake(home, { now: NOW });
    expect(result.added).toEqual([]);
    expect(result.missing).toBe(1);
  });
});

describe("a mirror", () => {
  it("takes nothing and says it is a copy", async () => {
    const home = twin("mirror");
    const calls = path.join(root, "calls");
    put(path.join(calls, "call.md"), WORK_CALL);
    addFolder(home, calls);
    await expect(syncIntake(home, { now: NOW })).rejects.toThrow(/mirror/);
    expect(read(home, (db) => find(db, "damper pin cooling curve"))).toEqual([]);
    expect(fs.existsSync(path.join(home, "intake-seen.json"))).toBe(false);
  });
});

describe("sosia intake", () => {
  it("names, refuses and syncs folders from the command line", () => {
    const home = twin();
    const calls = path.join(root, "calls");
    put(path.join(calls, "call.md"), WORK_CALL);
    put(path.join(calls, "private", "visit.md"), WORK_CALL.replace("damper", "zqxjv"));
    const cli = (...args: string[]) =>
      JSON.parse(execFileSync(process.execPath, [path.resolve(import.meta.dirname, "..", "cli.ts"), ...args, "--home", home], { encoding: "utf8", env: { ...process.env, SOSIA_HOME: path.join(root, "not-this-one") } })) as Record<string, unknown>;
    cli("intake", "add", calls, "--kind", "recordings");
    expect(cli("intake", "refuse", path.join(calls, "private"))).toEqual({ folders: [{ path: calls, as: "recordings" }], refuse: [path.join(calls, "private")] });
    const synced = cli("intake", "sync");
    expect(synced).toMatchObject({ refused: 1, added: [expect.objectContaining({ name: "call.md", as: "recording" })] });
    expect(read(home, (db) => find(db, "zqxjv"))).toEqual([]);
    expect(cli("intake", "list")).toMatchObject({ refuse: [path.join(calls, "private")] });
  }, 60_000);
});
