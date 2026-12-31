// Who may see each piece (so-03). For anybody but the owner, each piece is
// private, may be described, or public, by its own choice or its source's,
// kept in choices.db by link. New pieces are private; a website, a profile or
// a repository is public from the first read. A client's name comes out only
// after the owner says it may.
// All people, companies and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ChoiceError, CHOICES_FORMAT, openChoices } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { openTwin } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { askForOthers, chooseSeen, chooseSourceSeen, nameClient, othersView, scrubText, seenOf, unnamedClients } from "../for-others.ts";
import { buildServer } from "../mcp.ts";
import { gigradarDb, OWNER } from "./held-fixture.ts";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-others-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A demo twin with one made-up client, named in a public repository and in the owner's own words. */
function demo(): { home: string; db: DatabaseSync; choices: DatabaseSync; client: string } {
  const home = path.join(dir, "demo");
  makeDemo({ home, mode: "own" });
  const writer = new DatabaseSync(path.join(home, "twin.db"));
  const at = { db: writer, now: "2026-06-02T09:00:00.000Z" };
  const client = upsertCareerNode({ kind: "client", name: "Quarry Lane Bakery", summary: "A made-up bakery that ordered a delivery bike." }, at);
  const skill = upsertCareerNode({ kind: "skill", name: "Cargo bike design", fluencyTier: "proficient", confirmationState: "owner_confirmed" }, at);
  addCareerEvidence({ nodeId: skill.id }, { sourceKind: "repo", source: "https://code.example/marlo/cargo-frame", passage: "Cargo frame built for Quarry Lane Bakery's deliveries", ownerConfirmed: true }, at);
  addCareerEvidence({ nodeId: client.id }, { sourceKind: "owner", source: "interview:2026-05-21", passage: "The quarry lane bakery bike carries ninety loaves." }, at);
  writer.close();
  return { home, db: openTwin(home), choices: openChoices(home), client: `sosia:fact/${client.id}` };
}
const evidenceId = (db: DatabaseSync, where: string): number => Number((db.prepare(`SELECT id FROM career_evidence WHERE ${where} ORDER BY id LIMIT 1`).get() as { id: number }).id);
const recordingId = (db: DatabaseSync, title: string): number => Number((db.prepare("SELECT id FROM episodes WHERE title = ?").get(title) as { id: number }).id);

describe("a new piece (AC 1)", () => {
  it("is private: a neighbour gets nothing of it, not even that it is there", () => {
    const { db, choices } = demo();
    const link = `sosia:evidence/${evidenceId(db, "source_kind = 'owner'")}`;
    expect(seenOf(db, choices, link)).toMatchObject({ seen: "private", from: "first read" });
    const opened = askForOthers(db, choices, { tool: "open", link });
    expect(opened).toEqual({ passages: [], described: [] });
    const recording = `sosia:recording/${recordingId(db, "Frame shop planning")}#turn=1`;
    expect(seenOf(db, choices, recording).seen).toBe("private");
    expect(askForOthers(db, choices, { tool: "open", link: recording }).passages).toEqual([]);
    const found = askForOthers(db, choices, { tool: "find", query: "SQLite" });
    expect(JSON.stringify(found)).not.toMatch(/SQLite/);
    db.close();
    choices.close();
  });

  it("a fact that is not a skill, and a document, are private too", () => {
    const { db, choices } = demo();
    const employer = Number((db.prepare("SELECT id FROM career_nodes WHERE kind = 'employer'").get() as { id: number }).id);
    expect(seenOf(db, choices, `sosia:fact/${employer}`).seen).toBe("private");
    expect(seenOf(db, choices, `sosia:evidence/${evidenceId(db, "source_kind = 'document'")}`).seen).toBe("private");
    db.close();
    choices.close();
  });
});

describe("what is public today (AC 2)", () => {
  it("does not reveal a private skill's renamed canonical name when asked using its old name", () => {
    const { home, db, choices } = demo();
    const writer = new DatabaseSync(path.join(home, "twin.db"));
    try {
      const node = upsertCareerNode({ kind: "skill", name: "Cloud weaving" }, { db: writer });
      writer.prepare("UPDATE career_nodes SET name = ? WHERE id = ?").run("Private cloud craft", node.id);
      chooseSeen(db, choices, `sosia:fact/${node.id}`, "private");
      const answer = askForOthers(db, choices, { tool: "prove", skill: "Cloud weaving" });
      expect(answer.answer?.answer).toBe("unknown");
      expect(JSON.stringify(answer)).not.toContain("Private cloud craft");
      expect([undefined, "Cloud weaving"]).toContain(answer.answer?.skill);
    } finally {
      writer.close();
      db.close();
      choices.close();
    }
  });

  it("a site, a profile or a repository is public on first read, and nothing else is", () => {
    const { db, choices } = demo();
    expect(seenOf(db, choices, `sosia:evidence/${evidenceId(db, "source_kind = 'repo'")}`)).toMatchObject({ seen: "public", from: "first read" });
    expect(seenOf(db, choices, `sosia:evidence/${evidenceId(db, "source_kind = 'linkedin'")}`).seen).toBe("public");
    for (const kind of ["owner", "answer", "document"]) expect(seenOf(db, choices, `sosia:evidence/${evidenceId(db, `source_kind = '${kind}'`)}`).seen).toBe("private");
    const view = othersView(db, choices);
    const by = Object.fromEntries(view.sources.map((source) => [source.source, source.seen]));
    expect(by).toMatchObject({ repo: "public", linkedin: "public", owner: "private", answer: "private", document: "private", recordings: "private", facts: "private" });
    db.close();
    choices.close();
  });

  it("the owner can close a public source, or open one piece of a private one", () => {
    const { db, choices } = demo();
    const repo = `sosia:evidence/${evidenceId(db, "source_kind = 'repo'")}`;
    chooseSourceSeen(choices, "repo", "private");
    expect(seenOf(db, choices, repo)).toMatchObject({ seen: "private", from: "source" });
    const own = `sosia:evidence/${evidenceId(db, "source_kind = 'owner'")}`;
    chooseSeen(db, choices, own, "public");
    expect(seenOf(db, choices, own)).toMatchObject({ seen: "public", from: "piece" });
    // A piece's own choice wins over its source's.
    chooseSeen(db, choices, repo, "public");
    expect(seenOf(db, choices, repo)).toMatchObject({ seen: "public", from: "piece" });
    // Null lets it follow its source again.
    chooseSeen(db, choices, repo, null);
    expect(seenOf(db, choices, repo).from).toBe("source");
    chooseSourceSeen(choices, "repo", null);
    expect(seenOf(db, choices, repo)).toMatchObject({ seen: "public", from: "first read" });
    db.close();
    choices.close();
  });

  it("a skill starts described, can be made private, and can return to its default", () => {
    const { db, choices } = demo();
    const skill = Number((db.prepare("SELECT id FROM career_nodes WHERE kind = 'skill' AND name = 'SQL'").get() as { id: number }).id);
    expect(seenOf(db, choices, `sosia:fact/${skill}`)).toMatchObject({ skill: true, seen: "described", from: "skill" });
    chooseSeen(db, choices, `sosia:fact/${skill}`, "private");
    expect(seenOf(db, choices, `sosia:fact/${skill}`)).toMatchObject({ skill: true, seen: "private", from: "piece" });
    expect(askForOthers(db, choices, { tool: "prove", skill: "SQL" }).answer?.answer).toBe("unknown");
    chooseSeen(db, choices, `sosia:fact/${skill}`, "described");
    expect(seenOf(db, choices, `sosia:fact/${skill}`)).toMatchObject({ seen: "described", from: "piece" });
    chooseSeen(db, choices, `sosia:fact/${skill}`, null);
    expect(seenOf(db, choices, `sosia:fact/${skill}`)).toMatchObject({ seen: "described", from: "skill" });
    expect(() => chooseSeen(db, choices, "sosia:evidence/9999", "public")).toThrow(ChoiceError);
    db.close();
    choices.close();
  });
});

describe("a piece that may be described (AC 3)", () => {
  it("gives the skill and its proof to a neighbour, and none of its words", () => {
    const { db, choices } = demo();
    const id = evidenceId(db, "source_kind = 'owner' AND passage LIKE '%SQLite%'");
    const link = `sosia:evidence/${id}`;
    chooseSeen(db, choices, link, "described");
    const proved = askForOthers(db, choices, { tool: "prove", skill: "SQL" });
    expect(proved.answer).toMatchObject({ skill: "SQL", answer: "proven", proof: 2, confirmed: true, level: "advanced" });
    expect(proved.answer!.evidence).toEqual([expect.objectContaining({ link, from: "owner", words: false })]);
    expect(JSON.stringify(proved)).not.toMatch(/SQLite|by hand/);
    const opened = askForOthers(db, choices, { tool: "open", link });
    expect(opened.passages).toEqual([]);
    expect(opened.described).toEqual([{ link, from: "owner", proof: 2 }]);
    expect(JSON.stringify(opened)).not.toMatch(/SQLite/);
    db.close();
    choices.close();
  });

  it("a private piece adds nothing, not even to the proof", () => {
    const { db, choices } = demo();
    const proved = askForOthers(db, choices, { tool: "prove", skill: "SQL" });
    // Its only proof is the owner's own words, private by default.
    expect(proved.answer).toMatchObject({ skill: "SQL", answer: "not proven yet", proof: 0, evidence: [] });
    expect(JSON.stringify(proved)).not.toMatch(/SQLite|held/);
    db.close();
    choices.close();
  });

  it("a public piece gives its words with its link", () => {
    const { db, choices } = demo();
    const proved = askForOthers(db, choices, { tool: "prove", skill: "TypeScript" });
    expect(proved.answer).toMatchObject({ answer: "proven", proof: 3 });
    expect(proved.passages.map((passage) => passage.text)).toContain("Jig planner: computes tube miters and jig settings for a frame");
    db.close();
    choices.close();
  });

  it("a public recording gives only the owner's own turns", () => {
    const { db, choices } = demo();
    const id = recordingId(db, "Frame shop planning");
    chooseSeen(db, choices, `sosia:recording/${id}`, "public");
    const opened = askForOthers(db, choices, { tool: "open", link: `sosia:recording/${id}#turn=1` });
    expect(opened.passages.length).toBeGreaterThan(0);
    expect(opened.passages.every((passage) => passage.who === "owner")).toBe(true);
    expect(JSON.stringify(opened)).not.toMatch(/Ada Fenwick|cut list\?/);
    db.close();
    choices.close();
  });

  it("unknown stays unknown, never no", () => {
    const { db, choices } = demo();
    const proved = askForOthers(db, choices, { tool: "prove", skill: "Underwater basket weaving" });
    expect(proved.answer).toMatchObject({ answer: "unknown" });
    expect(proved.answer!.say).not.toMatch(/\bno\b/i);
    db.close();
    choices.close();
  });
});

describe("a client without a yes (AC 4)", () => {
  it("is not named anywhere in a neighbour's answer, in any case", () => {
    const { db, choices } = demo();
    const own = `sosia:evidence/${evidenceId(db, "passage LIKE '%ninety loaves%'")}`;
    chooseSeen(db, choices, own, "public");
    expect(unnamedClients(db, choices)).toEqual(["Quarry Lane Bakery"]);
    const answers = [
      askForOthers(db, choices, { tool: "prove", skill: "Cargo bike design" }),
      askForOthers(db, choices, { tool: "open", link: own }),
      askForOthers(db, choices, { tool: "find", query: "cargo frame" }),
      askForOthers(db, choices, { tool: "find", query: "Quarry Lane Bakery" }),
      askForOthers(db, choices, { tool: "prove", skill: "Quarry Lane Bakery" }),
    ];
    for (const answer of answers) expect(JSON.stringify(answer).toLowerCase()).not.toContain("quarry lane");
    // The words around the name still come back.
    expect(JSON.stringify(answers[0])).toMatch(/Cargo frame built for a client/);
    db.close();
    choices.close();
  });

  it("is not named even when its own fact is public", () => {
    const { db, choices, client } = demo();
    chooseSeen(db, choices, client, "public");
    const opened = askForOthers(db, choices, { tool: "open", link: client });
    expect(opened.passages.length).toBeGreaterThan(0);
    expect(JSON.stringify(opened).toLowerCase()).not.toContain("quarry lane");
    db.close();
    choices.close();
  });

  it("is named once the owner says yes, and not again after a no", () => {
    const { db, choices, client } = demo();
    nameClient(db, choices, client, true);
    expect(unnamedClients(db, choices)).toEqual([]);
    expect(JSON.stringify(askForOthers(db, choices, { tool: "prove", skill: "Cargo bike design" }))).toMatch(/Quarry Lane Bakery/);
    nameClient(db, choices, client, false);
    expect(JSON.stringify(askForOthers(db, choices, { tool: "prove", skill: "Cargo bike design" }))).not.toMatch(/Quarry Lane/);
    expect(seenOf(db, choices, client).client).toEqual({ named: false });
    expect(() => nameClient(db, choices, `sosia:evidence/${evidenceId(db, "source_kind = 'repo'")}`, true)).toThrow(ChoiceError);
    db.close();
    choices.close();
  });
});

describe("taking a client's name out", () => {
  it("ignores case and accents, and takes only whole words", () => {
    expect(scrubText("Built for CAFÉ NOIRE and café noire's van.", ["Cafe Noire"])).toBe("Built for a client and a client's van.");
    expect(scrubText("Started at Arto, not at Art.", ["Art"])).toBe("Started at Arto, not at a client.");
    expect(scrubText("Nothing to take out.", [])).toBe("Nothing to take out.");
  });
});

describe("an import (AC 5)", () => {
  it("leaves every choice where it was", () => {
    const home = path.join(dir, "mirror");
    const source = path.join(dir, "gigradar.db");
    gigradarDb(source);
    importGigradar({ source, home, ownerNames: [OWNER], now: "2026-10-03T00:00:00.000Z" });
    const more = new DatabaseSync(source);
    const client = upsertCareerNode({ kind: "client", name: "Fernhill Pottery Co-op" }, { db: more, now: "2026-10-03T12:00:00.000Z" });
    more.close();
    importGigradar({ source, home, ownerNames: [OWNER], now: "2026-10-03T13:00:00.000Z" });

    let db = openTwin(home);
    const choices = openChoices(home);
    const piece = `sosia:evidence/${evidenceId(db, "source = 'answer:glazing'")}`;
    chooseSeen(db, choices, piece, "described");
    chooseSourceSeen(choices, "gigradar", "private");
    chooseSourceSeen(choices, "answer", "public");
    nameClient(db, choices, `sosia:fact/${client.id}`, true);
    const before = { piece: seenOf(db, choices, piece), view: othersView(db, choices) };
    db.close();

    importGigradar({ source, home, ownerNames: [OWNER], now: "2026-10-05T00:00:00.000Z" });
    db = openTwin(home);
    expect(seenOf(db, choices, piece)).toEqual(before.piece);
    expect(othersView(db, choices)).toEqual(before.view);
    expect(unnamedClients(db, choices)).not.toContain("Fernhill Pottery Co-op");
    db.close();
    choices.close();
  });

  it("a piece whose words changed behind its link is private again until the owner looks", () => {
    const { home, db, choices } = demo();
    const id = evidenceId(db, "source_kind = 'repo'");
    const link = `sosia:evidence/${id}`;
    chooseSeen(db, choices, link, "public");
    db.close();
    const writer = new DatabaseSync(path.join(home, "twin.db"));
    writer.prepare("UPDATE career_evidence SET passage = 'Something else entirely.' WHERE id = ?").run(id);
    writer.close();
    const again = openTwin(home);
    // Stricter wins: not its source's public either.
    expect(seenOf(again, choices, link)).toMatchObject({ seen: "private", again: true });
    expect(othersView(again, choices).again.map((item) => item.link)).toEqual([link]);
    again.close();
    choices.close();
  });
});

describe("choices.db, format 2", () => {
  it("takes a format 1 file from so-17 forward and keeps its sides", () => {
    const home = path.join(dir, "old");
    fs.mkdirSync(home, { recursive: true });
    const file = path.join(home, "choices.db");
    const old = new DatabaseSync(file);
    old.exec(`PRAGMA application_id = ${0x534f5343}; PRAGMA user_version = 1;
      CREATE TABLE sides (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, tone TEXT NOT NULL DEFAULT '', made_at TEXT NOT NULL);
      CREATE TABLE source_sides (source TEXT PRIMARY KEY, side_id INTEGER NOT NULL, set_at TEXT NOT NULL);
      CREATE TABLE piece_sides (link TEXT PRIMARY KEY, side_id INTEGER NOT NULL, print TEXT NOT NULL, set_at TEXT NOT NULL);
      CREATE TABLE crossings (link TEXT NOT NULL, side_id INTEGER NOT NULL, print TEXT NOT NULL, said_at TEXT NOT NULL, PRIMARY KEY (link, side_id));
      INSERT INTO sides (name, made_at) VALUES ('Work', '2026-10-01');`);
    old.close();
    const read = openChoices(home, { readOnly: true });
    expect(Number((read.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)).toBe(CHOICES_FORMAT);
    expect((read.prepare("SELECT name FROM sides").all() as Array<{ name: string }>).map((row) => row.name)).toEqual(["Work"]);
    expect(read.prepare("SELECT count(*) AS n FROM source_seen").get()).toEqual({ n: 0 });
    expect(read.prepare("SELECT count(*) AS n FROM public_copies").get()).toEqual({ n: 0 });
    expect(read.prepare("SELECT count(*) AS n FROM side_asks").get()).toEqual({ n: 0 });
    read.close();
    expect(CHOICES_FORMAT).toBe(5);
  });
});

describe("sosia mcp --for-others", () => {
  it("answers over MCP with only what others may see, and never names an unnamed client", async () => {
    const { home, db, choices } = demo();
    const own = `sosia:evidence/${evidenceId(db, "source_kind = 'owner' AND passage LIKE '%SQLite%'")}`;
    db.close();
    choices.close();
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([buildServer(home, undefined, { forOthers: true }).connect(a), client.connect(b)]);
    const call = async (name: string, args: Record<string, unknown>) => JSON.parse(((await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> }).content[0]!.text);
    for (const answer of [await call("twin_find", { query: "cargo frame" }), await call("twin_prove", { skill: "Cargo bike design" }), await call("twin_find", { query: "Quarry Lane Bakery" })]) {
      expect(JSON.stringify(answer).toLowerCase()).not.toContain("quarry lane");
    }
    expect(await call("twin_open", { link: own })).toEqual({ error: "Nothing is stored under that link" });
    expect(JSON.stringify(await call("twin_find", { query: "SQLite" }))).not.toMatch(/SQLite/);
    expect((await call("twin_prove", { skill: "TypeScript" })).answer).toMatchObject({ answer: "proven" });
    await client.close();
  });

  it("does not mix a side with --for-others", () => {
    const { home, db, choices } = demo();
    db.close();
    choices.close();
    expect(() => buildServer(home, 1, { forOthers: true })).toThrow();
  });
});
