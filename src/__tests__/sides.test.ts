// Sides of one life (so-17): work, a hobby and private life are sides of
// one twin. Skills cross; a piece crosses only with the owner's yes. Sides
// live in choices.db, by link, so they outlive an import.
// All people, companies and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addSide, changeSide, CHOICES_APPLICATION_ID, CHOICES_FORMAT, ChoiceError, listSides, openChoices, removeSide, setSourceSide } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { openTwin } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { forModel } from "../model/for-model.ts";
import { chooseSide, letCross, pieceOf, pieceSideView, sideLimit, sideOf, sidesView, sourcePieces, waitingForSide } from "../sides.ts";
import { find, open, prove } from "../twin.ts";
import { gigradarDb, OWNER } from "./held-fixture.ts";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-sides-"));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function demo(mode: "own" | "mirror" = "own"): { home: string; db: DatabaseSync; choices: DatabaseSync } {
  const home = path.join(dir, `demo-${mode}`);
  makeDemo({ home, mode });
  return { home, db: openTwin(home), choices: openChoices(home) };
}
const evidenceId = (db: DatabaseSync, where: string): number => Number((db.prepare(`SELECT id FROM career_evidence WHERE ${where} ORDER BY id LIMIT 1`).get() as { id: number }).id);

describe("choices.db", () => {
  it("is its own file, private to the owner, with its own number", () => {
    const home = path.join(dir, "home");
    const choices = openChoices(home);
    choices.close();
    const file = path.join(home, "choices.db");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    const raw = new DatabaseSync(file, { readOnly: true });
    expect(Number((raw.prepare("PRAGMA application_id").get() as { application_id: number }).application_id)).toBe(CHOICES_APPLICATION_ID);
    expect(Number((raw.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)).toBe(CHOICES_FORMAT);
    raw.close();
  });

  it("refuses a newer format and a file that is not a choices store, and changes nothing", () => {
    const home = path.join(dir, "home");
    openChoices(home).close();
    const file = path.join(home, "choices.db");
    const raw = new DatabaseSync(file);
    raw.exec("PRAGMA user_version = 99");
    raw.close();
    const before = fs.readFileSync(file);
    expect(() => openChoices(home)).toThrow(/newer Sosia/);
    expect(fs.readFileSync(file).equals(before)).toBe(true);

    const other = path.join(dir, "other");
    fs.mkdirSync(other);
    new DatabaseSync(path.join(other, "choices.db")).close();
    const stranger = new DatabaseSync(path.join(other, "choices.db"));
    stranger.exec("PRAGMA application_id = 7; CREATE TABLE x (y)");
    stranger.close();
    expect(() => openChoices(other)).toThrow(/not a choices store/);
  });

  it("keeps sides with a name and tone rules; names are one per side, whatever the case", () => {
    const choices = openChoices(path.join(dir, "home"));
    const work = addSide(choices, { name: "Work", tone: "Plain and short." });
    addSide(choices, { name: "Pottery", tone: "" });
    expect(() => addSide(choices, { name: "work", tone: "" })).toThrow(ChoiceError);
    expect(() => addSide(choices, { name: "  ", tone: "" })).toThrow(ChoiceError);
    expect(changeSide(choices, work.id, { tone: "Plain, short, no jokes." })).toMatchObject({ name: "Work", tone: "Plain, short, no jokes." });
    expect(listSides(choices).map((side) => side.name)).toEqual(["Pottery", "Work"]);
    expect(removeSide(choices, work.id)).toBe(true);
    expect(changeSide(choices, work.id, { tone: "x" })).toBeNull();
    expect(listSides(choices).map((side) => side.name)).toEqual(["Pottery"]);
    choices.close();
  });
});

describe("a skill crosses (AC 1)", () => {
  it("is found from another side, and says its proof is in another side without naming the piece", () => {
    const { db, choices } = demo();
    const work = addSide(choices, { name: "Work", tone: "" });
    const hobby = addSide(choices, { name: "Hobby", tone: "" });
    // Everything that backs TypeScript in the demo is a repository or the profile.
    setSourceSide(choices, "repo", hobby.id);
    setSourceSide(choices, "linkedin", hobby.id);
    const limit = sideLimit(db, choices, work.id);

    const proved = forModel(db, { tool: "prove", result: prove(db, "TypeScript") }, limit);
    expect(proved.answer?.answer).not.toBe("unknown");
    expect(proved.answer?.link).toMatch(/^sosia:fact\/\d+$/);
    expect(proved.answer?.evidence).toEqual([]);
    expect(proved.answer?.elsewhere).toBe(2);
    expect(proved.answer?.say).toBe("Its proof is in another side of your life.");
    const said = JSON.stringify(proved);
    expect(said).not.toMatch(/jig-planner|code\.example|Jig planner: computes/);
    expect(said).not.toMatch(/sosia:evidence\//);

    // find gives the skill, not the pieces behind it.
    const found = forModel(db, { tool: "find", result: find(db, "TypeScript") }, limit);
    expect(found.passages.some((passage) => passage.link === proved.answer?.link)).toBe(true);
    expect(found.passages.every((passage) => !passage.link.startsWith("sosia:evidence/"))).toBe(true);

    // In its own side the proof is there.
    const own = forModel(db, { tool: "prove", result: prove(db, "TypeScript") }, sideLimit(db, choices, hobby.id));
    expect(own.answer?.evidence?.length).toBe(2);
    expect(own.answer?.elsewhere).toBeUndefined();
    db.close();
    choices.close();
  });
});

describe("a piece crosses only with the owner's yes (AC 2)", () => {
  it("stays out of another side until the owner says yes, and goes out again on no", () => {
    const { db, choices } = demo();
    const work = addSide(choices, { name: "Work", tone: "" });
    const hobby = addSide(choices, { name: "Hobby", tone: "" });
    const id = evidenceId(db, "source_kind = 'owner'");
    const link = `sosia:evidence/${id}`;
    chooseSide(db, choices, link, hobby.id);
    const seen = () => forModel(db, { tool: "open", result: open(db, link) }, sideLimit(db, choices, work.id)).passages.map((passage) => passage.link);
    expect(seen()).toEqual([]);
    expect(forModel(db, { tool: "open", result: open(db, link) }, sideLimit(db, choices, hobby.id)).passages.map((passage) => passage.link)).toEqual([link]);

    letCross(db, choices, link, work.id, true);
    expect(seen()).toEqual([link]);
    letCross(db, choices, link, work.id, false);
    expect(seen()).toEqual([]);
    db.close();
    choices.close();
  });

  it("a piece's own side wins over its source's, and a recording turn is its recording", () => {
    const { db, choices } = demo();
    const work = addSide(choices, { name: "Work", tone: "" });
    const hobby = addSide(choices, { name: "Hobby", tone: "" });
    setSourceSide(choices, "owner", work.id);
    const link = `sosia:evidence/${evidenceId(db, "source_kind = 'owner'")}`;
    expect(sideOf(db, choices, link)).toMatchObject({ side: work.id, from: "source" });
    chooseSide(db, choices, link, hobby.id);
    expect(sideOf(db, choices, link)).toMatchObject({ side: hobby.id, from: "piece" });
    chooseSide(db, choices, link, null);
    expect(sideOf(db, choices, link)).toMatchObject({ side: work.id, from: "source" });
    expect(pieceOf("sosia:recording/3#turn=2")).toBe("sosia:recording/3");
    expect(pieceOf("sosia:fact/9")).toBe("sosia:fact/9");
    expect(pieceOf("not a link")).toBeNull();
    db.close();
    choices.close();
  });
});

describe("a whole source gets its side (AC 3)", () => {
  it("old and new pieces from it have that side after a new import", () => {
    const home = path.join(dir, "mirror");
    const source = path.join(dir, "gigradar.db");
    gigradarDb(source);
    importGigradar({ source, home, ownerNames: [OWNER], now: "2026-10-03T00:00:00.000Z" });
    const choices = openChoices(home);
    const work = addSide(choices, { name: "Work", tone: "" });
    setSourceSide(choices, "gigradar", work.id);
    let db = openTwin(home);
    const old = `sosia:evidence/${evidenceId(db, "source = 'answer:glazing'")}`;
    expect(sideOf(db, choices, old).side).toBe(work.id);
    db.close();

    // GigRadar learns something new; the next import replaces twin.db.
    const more = new DatabaseSync(source);
    const at = { db: more, now: "2026-10-04T00:00:00.000Z" };
    const wheel = upsertCareerNode({ kind: "skill", name: "Throwing", fluencyTier: "working" }, at);
    addCareerEvidence({ nodeId: wheel.id }, { sourceKind: "answer", source: "answer:throwing", passage: "I throw bowls on the wheel on Saturdays" }, at);
    more.close();
    importGigradar({ source, home, ownerNames: [OWNER], now: "2026-10-05T00:00:00.000Z" });

    db = openTwin(home);
    const fresh = `sosia:evidence/${evidenceId(db, "source = 'answer:throwing'")}`;
    expect(sideOf(db, choices, old).side).toBe(work.id);
    expect(sideOf(db, choices, fresh).side).toBe(work.id);
    expect(listSides(choices).map((side) => side.name)).toEqual(["Work"]);
    db.close();
    choices.close();
  });
});

describe("a piece without a side (AC 4)", () => {
  it("stays out of every side, and the app says how many wait", () => {
    const { db, choices } = demo();
    const work = addSide(choices, { name: "Work", tone: "" });
    const waiting = waitingForSide(db, choices);
    expect(waiting).toBeGreaterThan(0);
    const link = `sosia:evidence/${evidenceId(db, "source_kind = 'owner'")}`;
    const out = forModel(db, { tool: "open", result: open(db, link) }, sideLimit(db, choices, work.id));
    expect(out.passages).toEqual([]);
    expect(out.left).toEqual({ elsewhere: 0, waiting: 1 });
    expect(sidesView(db, choices).waiting).toBe(waiting);

    // Giving its source a side takes it off the count.
    setSourceSide(choices, "owner", work.id);
    expect(waitingForSide(db, choices)).toBeLessThan(waiting);
    expect(forModel(db, { tool: "open", result: open(db, link) }, sideLimit(db, choices, work.id)).passages.map((passage) => passage.link)).toEqual([link]);
    db.close();
    choices.close();
  });

  it("without a side chosen for the chat, forModel answers as before", () => {
    const { db, choices } = demo();
    addSide(choices, { name: "Work", tone: "" });
    const link = `sosia:evidence/${evidenceId(db, "source_kind = 'owner'")}`;
    const out = forModel(db, { tool: "open", result: open(db, link) });
    expect(out.passages.map((passage) => passage.link)).toEqual([link]);
    expect(out.left).toBeUndefined();
    db.close();
    choices.close();
  });
});

describe("one twin (AC 5)", () => {
  it("any number of sides leave one twin.db in the folder", () => {
    const { home, db, choices } = demo();
    for (const name of ["Work", "Pottery", "Family", "Running", "Choir", "Garden"]) addSide(choices, { name, tone: "" });
    const [first] = listSides(choices);
    setSourceSide(choices, "recordings", first!.id);
    chooseSide(db, choices, `sosia:evidence/${evidenceId(db, "source_kind = 'owner'")}`, first!.id);
    db.close();
    choices.close();
    const files = fs.readdirSync(home).filter((name) => /\.db$/.test(name));
    expect(files.filter((name) => name === "twin.db")).toHaveLength(1);
    expect(files.sort()).toEqual(["choices.db", "twin.db"]);
  });
});

describe("a piece that changed behind its link", () => {
  it("loses its own side and crossings until the owner looks again", () => {
    const { home, db, choices } = demo();
    const work = addSide(choices, { name: "Work", tone: "" });
    const hobby = addSide(choices, { name: "Hobby", tone: "" });
    const id = evidenceId(db, "source_kind = 'owner'");
    const link = `sosia:evidence/${id}`;
    chooseSide(db, choices, link, work.id);
    letCross(db, choices, link, hobby.id, true);
    db.close();

    const writer = new DatabaseSync(path.join(home, "twin.db"));
    writer.prepare("UPDATE career_evidence SET passage = 'Something else entirely, said later.' WHERE id = ?").run(id);
    writer.close();

    const again = openTwin(home);
    expect(sideOf(again, choices, link)).toMatchObject({ side: null, again: true });
    expect(sideLimit(again, choices, work.id)(link)).toBe("unsided");
    expect(sideLimit(again, choices, hobby.id)(link)).toBe("unsided");
    expect(sidesView(again, choices).again.map((piece) => piece.link)).toEqual([link]);
    // Choosing again takes the new words.
    chooseSide(again, choices, link, work.id);
    expect(sideOf(again, choices, link)).toMatchObject({ side: work.id, again: false });
    expect(sidesView(again, choices).again).toEqual([]);
    again.close();
    choices.close();
  });
});

describe("the sides view", () => {
  it("lists sides, sources with how many pieces each holds, and what waits", () => {
    const { db, choices } = demo();
    const work = addSide(choices, { name: "Work", tone: "Plain." });
    setSourceSide(choices, "repo", work.id);
    const view = sidesView(db, choices);
    expect(view.sides).toEqual([{ id: work.id, name: "Work", tone: "Plain." }]);
    const repo = view.sources.find((source) => source.source === "repo");
    expect(repo).toMatchObject({ label: "Repositories", side: work.id });
    expect(repo!.count).toBeGreaterThan(0);
    expect(view.sources.find((source) => source.source === "gigradar")).toBeUndefined(); // an own twin did not come from GigRadar
    db.close();
    choices.close();
  });

  it("lets a piece that takes its source's side into another side, and give it its own", () => {
    const { db, choices } = demo();
    const work = addSide(choices, { name: "Work", tone: "" });
    const home = addSide(choices, { name: "Private", tone: "" });
    for (const source of sidesView(db, choices).sources) setSourceSide(choices, source.source, work.id);
    setSourceSide(choices, "repo", home.id);

    // Every piece of a source can be found, a page at a time, counted as the screen counts it.
    const counted = sidesView(db, choices).sources.find((source) => source.source === "repo")!.count;
    const sites = sourcePieces(db, choices, "repo", { list: 1 });
    expect(sites).toMatchObject({ source: "repo", label: "Repositories", side: home.id, count: counted, from: 0 });
    expect(sites.pieces).toHaveLength(1);
    expect(sites.pieces[0]).toMatchObject({ side: home.id, from: "source", sourceSide: home.id, again: false, skill: false, crosses: [] });
    if (counted > 1) expect(sourcePieces(db, choices, "repo", { from: 1, list: 1 }).pieces[0]!.link).not.toBe(sites.pieces[0]!.link);
    expect(sourcePieces(db, choices, "repo", { from: counted }).pieces).toEqual([]);

    // The yes: a repository piece is seen from Work, and the Sides screen shows that yes.
    const site = sites.pieces[0]!.link;
    const fromWork = () => forModel(db, { tool: "open", result: open(db, site) }, sideLimit(db, choices, work.id)).passages.map((passage) => passage.link);
    expect(fromWork()).toEqual([]);
    letCross(db, choices, site, work.id, true);
    expect(fromWork()).toEqual([site]);
    expect(sidesView(db, choices).pieces).toContainEqual({ link: site, title: sites.pieces[0]!.title, side: home.id, from: "source", crosses: [work.id] });
    expect(pieceSideView(db, choices, site)).toMatchObject({ side: home.id, from: "source", crosses: [work.id] });
    letCross(db, choices, site, work.id, false);
    expect(fromWork()).toEqual([]);
    expect(sidesView(db, choices).pieces.find((piece) => piece.link === site)).toBeUndefined();

    // One document gets its own side; its source keeps Work.
    const doc = sourcePieces(db, choices, "document").pieces[0]!.link;
    chooseSide(db, choices, doc, home.id);
    expect(pieceSideView(db, choices, doc)).toMatchObject({ side: home.id, from: "piece", sourceSide: work.id });
    expect(sourcePieces(db, choices, "document").pieces.find((piece) => piece.link === doc)).toMatchObject({ side: home.id, from: "piece" });
    chooseSide(db, choices, doc, null);
    expect(pieceSideView(db, choices, doc)).toMatchObject({ side: work.id, from: "source" });

    expect(() => pieceSideView(db, choices, "sosia:evidence/99999")).toThrow(ChoiceError);
    db.close();
    choices.close();
  });

  it("names every piece as a person reads it, never by its raw link", () => {
    const { home, db, choices } = demo();
    const titles = () => sourcePieces(db, choices, "recordings").pieces.map((piece) => piece.title);
    expect(titles()).toEqual(expect.arrayContaining(["Frame shop planning", "Workshop walkthrough", "From Workshop walkthrough"]));
    expect(titles().filter((title) => title.includes("episode:"))).toEqual([]);

    // A recording with no title is named by its day, and so is evidence from it.
    const writer = new DatabaseSync(path.join(home, "twin.db"));
    writer.prepare("UPDATE episodes SET title = '' WHERE external_id = 'demo-walkthrough'").run();
    writer.close();
    expect(titles()).toEqual(expect.arrayContaining(["Recording from 2025-03-14", "From Recording from 2025-03-14"]));
    db.close();
    choices.close();
  });
});
