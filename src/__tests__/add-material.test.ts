// The owner adds documents and transcripts (story ap-09). Made-up twins and
// made-up people only: every test makes its own demo twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DEMO_OWNER, makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { ReadError } from "../material/read.ts";
import { accept, addFile, addText, addTranscript, holdRecording, listSuggestions, MirrorError, nameSpeaker, releaseRecording, suggestFromLines, unnameSpeaker } from "../record.ts";
import { find, open } from "../twin.ts";
import { BROKEN, DOCUMENTS } from "./material/make.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-add-"));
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
const doc = (name: string) => DOCUMENTS.find((d) => d.name === name)!;

const KILN_TALK = [
  "[00:02] Speaker 1: Today I want to show how the downdraft kiln breathes.",
  "[00:15] Robin Vale: How long does a reduction firing take?",
  "[00:21] Speaker 1: About eleven hours with the salt glaze cone ten schedule.",
  "[00:40] Robin Vale: Thank you, that helps.",
].join("\n");

describe("adding a file", () => {
  it("keeps the file under files/ by its hash, with its own name only, and its text", async () => {
    const home = twin();
    const paper = doc("heat-flow-paper.pdf");
    const added = await addFile(home, { name: "/Users/someone/Private Folder/heat-flow-paper.pdf", bytes: paper.bytes }, { now: NOW });
    expect(added).toMatchObject({ as: "document", name: "heat-flow-paper.pdf", added: true, lines: 9, pages: 1, note: null });
    const row = read(home, (db) => db.prepare("SELECT name, file, text FROM documents WHERE id = ?").get(added.id) as { name: string; file: string; text: string });
    expect(row.text).toBe(paper.text);
    expect(row.name).not.toMatch(/Private|Users/);
    expect(row.file).toMatch(/^[0-9a-f]{64}\.pdf$/);
    expect(fs.readFileSync(path.join(home, "files", row.file)).equals(paper.bytes)).toBe(true);
  });

  it("gives one document for the same file added twice", async () => {
    const home = twin();
    const letter = doc("teaching-letter.docx");
    const first = await addFile(home, { name: letter.name, bytes: letter.bytes });
    const again = await addFile(home, { name: "copy of letter.docx", bytes: letter.bytes });
    expect(again).toMatchObject({ id: first.id, added: false });
    expect(read(home, (db) => (db.prepare("SELECT count(*) AS n FROM documents").get() as { n: number }).n)).toBe(1);
    expect(fs.readdirSync(path.join(home, "files"))).toHaveLength(1);
  });

  it("says a PDF without text has none, and keeps the file", async () => {
    const home = twin();
    const scan = doc("scanned-certificate.pdf");
    const added = await addFile(home, { name: scan.name, bytes: scan.bytes });
    expect(added).toMatchObject({ as: "document", note: "no text", lines: 0 });
    expect(fs.readdirSync(path.join(home, "files"))).toHaveLength(1);
    expect(read(home, (db) => open(db, added.link))).toMatchObject({ note: "no text", lines: [] });
  });

  it("refuses a broken file with the reason and keeps nothing", async () => {
    const home = twin();
    await expect(addFile(home, { name: BROKEN.name, bytes: BROKEN.bytes })).rejects.toBeInstanceOf(ReadError);
    expect(fs.existsSync(path.join(home, "files"))).toBe(false);
  });

  it("writes nothing to a mirror", async () => {
    const home = twin("mirror");
    await expect(addFile(home, { name: "a.txt", bytes: Buffer.from("words") })).rejects.toBeInstanceOf(MirrorError);
    expect(() => addTranscript(home, { name: "talk", text: KILN_TALK })).toThrow(MirrorError);
    expect(fs.existsSync(path.join(home, "files"))).toBe(false);
  });

  it("keeps pasted text as a document", () => {
    const home = twin();
    const added = addText(home, { name: "Note to self", text: "Line one.\r\nLine two.\n\n" });
    expect(added).toMatchObject({ as: "document", lines: 2, added: true });
    expect(() => addText(home, { name: "x", text: "   " })).toThrow(ReadError);
  });
});

describe("a marked line", () => {
  it("once suggested and accepted, its evidence opens the document at that line", async () => {
    const home = twin();
    const notes = doc("kiln-log.md");
    const added = await addFile(home, { name: notes.name, bytes: notes.bytes });
    const lines = notes.text.split("\n");
    const at = lines.findIndex((line) => line.startsWith("- ")) + 1;
    expect(suggestFromLines(home, { document: added.id, from: at, change: { do: "fact", kind: "skill", name: "Kiln firing" } })).toBe("added");
    const waiting = read(home, (db) => listSuggestions(db, "waiting")).find((s) => s.change.name === "Kiln firing")!;
    expect(waiting.source).toBe(`sosia:document/${added.id}#line=${at}`);
    expect(waiting.passage).toBe(lines[at - 1]);
    const [done] = accept(home, [waiting.id]);
    const evidence = read(home, (db) => db.prepare("SELECT id, source FROM career_evidence WHERE target = ? AND source LIKE 'sosia:document/%'").get(done!.link.replace("sosia:fact/", "node:")) as { id: number; source: string });
    const opened = read(home, (db) => open(db, evidence.source)) as { lines: Array<{ line: number; here: boolean; text: string }> };
    expect(opened.lines.find((line) => line.here)).toEqual(expect.objectContaining({ line: at, text: lines[at - 1] }));
  });

  it("refuses lines the document does not have, and nothing is true before a yes", async () => {
    const home = twin();
    const added = addText(home, { name: "two lines", text: "I fire kilns.\nI throw pots." });
    expect(suggestFromLines(home, { document: added.id, from: 3, change: { do: "fact", kind: "skill", name: "Pottery" } })).toBe("refused");
    expect(suggestFromLines(home, { document: added.id, from: 2, change: { do: "fact", kind: "skill", name: "Pottery" } })).toBe("added");
    expect(read(home, (db) => find(db, "pottery", { kind: "fact" }))).toEqual([]);
  });
});

describe("a transcript", () => {
  it("is held while the owner's voice is not named, and searchable once they say 'that is me'", () => {
    const home = twin();
    const added = addTranscript(home, { name: "kiln-walkthrough.txt", text: KILN_TALK, date: "2026-06-01" });
    expect(added).toMatchObject({ as: "recording", held: "owner's voice not named", searchable: 0, turns: 4 });
    expect(read(home, (db) => find(db, "downdraft"))).toEqual([]);
    expect(read(home, (db) => open(db, added.link))).toMatchObject({ held: "owner's voice not named" });

    expect(nameSpeaker(home, added.link, "Speaker 1")).toMatchObject({ held: null, searchable: 2 });
    const hits = read(home, (db) => find(db, "downdraft"));
    expect(hits.map((hit) => hit.link)).toEqual([`${added.link}#turn=0`]);
    // Only the owner's words are searched; the guest's are not.
    expect(read(home, (db) => find(db, "reduction"))).toEqual([]);
    const opened = read(home, (db) => open(db, `${added.link}#turn=2`)) as { turns: Array<{ here: boolean; owner: boolean; text: string }> };
    expect(opened.turns.find((turn) => turn.here)).toMatchObject({ owner: true, text: expect.stringMatching(/eleven hours/) });

    expect(unnameSpeaker(home, added.link, "Speaker 1")).toMatchObject({ held: "owner's voice not named" });
    expect(read(home, (db) => find(db, "downdraft"))).toEqual([]);
  });

  it("once added and found, its link opens at the right turn", () => {
    const home = twin();
    const added = addTranscript(home, { name: "studio-call", text: KILN_TALK.replaceAll("Speaker 1", DEMO_OWNER) });
    expect(added).toMatchObject({ held: null, searchable: 2 });
    const [hit] = read(home, (db) => find(db, "salt glaze schedule"));
    expect(hit!.link).toBe(`${added.link}#turn=2`);
    const opened = read(home, (db) => open(db, hit!.link)) as { turns: Array<{ here: boolean; at: string; text: string }> };
    expect(opened.turns.find((turn) => turn.here)).toMatchObject({ at: "0:21", text: expect.stringMatching(/cone ten/) });
  });

  it("is one recording when added twice", () => {
    const home = twin();
    const first = addTranscript(home, { name: "a", text: KILN_TALK });
    const again = addTranscript(home, { name: "b", text: `${KILN_TALK}\n` });
    expect(again).toMatchObject({ id: first.id, added: false });
  });

  it("refuses text where no one speaks", () => {
    const home = twin();
    expect(() => addTranscript(home, { name: "prose", text: "Just a paragraph about glazes." })).toThrow(ReadError);
  });

  it("comes from a file, too", async () => {
    const home = twin();
    const vtt = Buffer.from(`WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v ${DEMO_OWNER}>The wheel needs a new belt.\n`);
    const added = await addFile(home, { name: "repair.vtt", bytes: vtt, as: "transcript" });
    expect(added).toMatchObject({ as: "recording", held: null, searchable: 1 });
    expect(fs.readdirSync(path.join(home, "files"))[0]).toMatch(/\.vtt$/);
  });
});

describe("a held recording in an own twin", () => {
  const PRIVATE = [`[00:01] ${DEMO_OWNER}: The doctor gave the diagnosis on Monday.`, `[00:09] ${DEMO_OWNER}: The salt kiln loads on Friday.`].join("\n");

  it("is searchable when the owner releases it, and can be held again", () => {
    const home = twin();
    const added = addTranscript(home, { name: "monday", text: PRIVATE });
    expect(added).toMatchObject({ held: "may be private" });
    expect(read(home, (db) => find(db, "kiln loads"))).toEqual([]);

    expect(releaseRecording(home, added.id)).toMatchObject({ held: null, searchable: 2 });
    expect(read(home, (db) => find(db, "kiln loads")).map((hit) => hit.link)).toEqual([`${added.link}#turn=1`]);

    expect(holdRecording(home, added.id)).toMatchObject({ held: "held by the owner", searchable: 0 });
    expect(read(home, (db) => find(db, "kiln loads"))).toEqual([]);
    expect(read(home, (db) => open(db, added.link))).toMatchObject({ held: "held by the owner" });
  });

  it("holds the evidence quoting it too, and lets it go with it", () => {
    const home = twin();
    const added = addTranscript(home, { name: "monday", text: PRIVATE });
    releaseRecording(home, added.id);
    const quote = "The salt kiln loads on Friday.";
    addText(home, { name: "copy", text: quote });
    const docId = read(home, (db) => (db.prepare("SELECT id FROM documents WHERE text = ?").get(quote) as { id: number }).id);
    suggestFromLines(home, { document: docId, from: 1, change: { do: "fact", kind: "skill", name: "Salt firing" } });
    const s = read(home, (db) => listSuggestions(db, "waiting")).find((row) => row.change.name === "Salt firing")!;
    const fact = accept(home, [s.id])[0]!;
    const evidence = read(home, (db) => (db.prepare("SELECT id FROM career_evidence WHERE target = ? AND source LIKE 'sosia:document/%'").get(`node:${fact.link.split("/")[1]}`) as { id: number }).id);
    const link = `sosia:evidence/${evidence}`;
    const found = () => read(home, (db) => find(db, "salt kiln loads", { kind: "evidence", limit: 50 })).some((hit) => hit.link === link);
    expect(found()).toBe(true);
    holdRecording(home, added.id);
    expect(found()).toBe(false);
    releaseRecording(home, added.id);
    expect(found()).toBe(true);
  });

  it("refuses a speaker who is not in it, and any change to a mirror", () => {
    const home = twin();
    const added = addTranscript(home, { name: "talk", text: KILN_TALK });
    expect(() => nameSpeaker(home, added.id, "Nobody Here")).toThrow(/No one called/);
    const mirror = twin("mirror");
    const id = read(mirror, (db) => (db.prepare("SELECT id FROM episodes LIMIT 1").get() as { id: number }).id);
    expect(() => releaseRecording(mirror, id)).toThrow(MirrorError);
  });
});
