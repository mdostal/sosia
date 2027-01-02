// Wrong and then Undo (story rt-86, PANT-4882): the owner's own marks stay with what comes back, and what is held is
// put back held and mentioned nowhere. Every person, firm, product and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { nameLink } from "../kept-names.ts";
import { autoLog, judgeAgain, judgeHand, LESSONS_FILE, rateAuto, readLessons, runAuto, takeAgain, takeBackRating, undoAuto, writeLessons, type AutoLevel } from "../auto-accept.ts";
import { makeBackup, restoreBackup } from "../backup.ts";
import { addSide, choicesPath, openChoices, type Seen } from "../choices.ts";
import { chooseSeen, chooseSourceSeen, forOthers, nameClient, seenOf } from "../for-others.ts";
import { forget } from "../forget.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { joinFacts, undoJoin } from "../join.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, sayOfFact, suggest, takeBack, type Change } from "../record.ts";
import { chooseSide, letCross, sideOf } from "../sides.ts";
import { statesFor } from "../state.ts";
import { prove } from "../twin.ts";

let root: string, home: string, clock: number;
const fresh = (name = "twin"): void => {
  home = path.join(root, name);
  createTwin(twinDbPath(home), "own").close();
};
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-rate-back-"));
  clock = Date.parse("2026-07-01T10:00:00.000Z");
  fresh();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const OPEN = { open: true } as const;
const tick = () => ({ now: new Date((clock += 1000)).toISOString() });
function read<T>(work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
}
const rows = (sql: string, ...args: Array<string | number>) => read((db) => (db.prepare(sql).all(...args) as Array<Record<string, any>>).map((row) => ({ ...row })));

interface Paper { doc: number; link: string; id: number }
const SHOP: Change = { do: "fact", kind: "employer", name: "Quill Kilns" };
const ROLE: Change = { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns", from: "2018", to: "2021" };
const SKILL: Change = { do: "fact", kind: "skill", name: "Raku firing" };
const PROJECT: Change = { do: "fact", kind: "project", name: "Print orders", employer: "Quill Kilns", from: "2019" };
const TIE = { do: "tie", kind: "skill", name: "Raku firing", to: { kind: "role", name: "Glaze Maker", employer: "Quill Kilns" } } as Change;
function paper(change: Change, passage: string): Paper {
  const { id: doc, link } = addDocument(home, { name: `paper-${clock}.txt`, text: passage }, tick());
  expect(suggest(home, { source: link, change, passage }, tick())).toBe("added");
  return { doc, link, id: Number(rows("SELECT max(id) AS id FROM suggestions")[0]!.id) };
}
const both = (change: Change, words: string): [Paper, Paper] => [paper(change, `One says: ${words}`), paper(change, `Two says: ${words}`)];
/** An employer, a job, a skill, the tie between them, and a project, each from two papers. */
const workshop = () => ({
  shop: both(SHOP, "Quill Kilns."),
  role: both(ROLE, "Glaze Maker at Quill Kilns, 2018 to 2021."),
  skill: both(SKILL, "Raku firing."),
  tie: both(TIE, "Raku firing as Glaze Maker at Quill Kilns."),
  project: both(PROJECT, "Print orders at Quill Kilns since 2019."),
});
/** Two papers that each say all of these in one sentence. */
function together(changes: readonly Change[], words: string): Paper[] {
  return ["One", "Two"].flatMap((who) => {
    const passage = `${who} says: ${words}`, { id: doc, link } = addDocument(home, { name: `paper-${clock}.txt`, text: passage }, tick());
    return changes.map((change) => {
      expect(suggest(home, { source: link, change, passage }, tick()), JSON.stringify(change)).toBe("added");
      return { doc, link, id: Number(rows("SELECT max(id) AS id FROM suggestions")[0]!.id) };
    });
  });
}
const run = (level: AutoLevel = "careful") => runAuto(home, { level, ...tick(), ...OPEN });
const rate = (id: number, rating: "right" | "wrong" | "not_sure") => rateAuto(home, { id, rating }, { ...tick(), ...OPEN });
const back = (id: number) => takeBackRating(home, id, { ...tick(), ...OPEN });
const lineOf = (kind: string): number => Number(rows("SELECT id FROM auto_accepts WHERE line_kind = ? ORDER BY id", kind)[0]!.id);
const idOf = (name: string): number | undefined => rows("SELECT id FROM career_nodes WHERE name = ? AND invalidated_at IS NULL", name)[0]?.id;
const factLink = (name: string): string => `sosia:fact/${idOf(name)}`;
const evidenceLink = (name: string, doc: Paper): string => `sosia:evidence/${rows("SELECT id FROM career_evidence WHERE target = ? AND source = ?", `node:${idOf(name)}`, doc.link)[0]!.id}`;
const log = () => read((db) => autoLog(db, OPEN)).lines;
const card = (id: number) => read((db) => judgeHand(db, { fewest: 1 })).lines.find((line) => line.id === id);

function choosing<T>(work: (db: DatabaseSync, choices: DatabaseSync) => T): T {
  const choices = openChoices(home);
  try { return read((db) => work(db, choices)); } finally { choices.close(); }
}
const see = (link: string, seen: Seen | null) => choosing((db, choices) => chooseSeen(db, choices, link, seen));
const seen = (link: string) => choosing((db, choices) => { const { seen, from, again } = seenOf(db, choices, link); return { seen, from, again }; });
const side = (link: string) => choosing((db, choices) => sideOf(db, choices, link).side);
/** Every choice the owner made, as it is stored, without where it points. */
const TABLES = ["piece_seen", "piece_sides", "crossings", "client_names"];
const marks = (): string[] => choosing((_, choices) => TABLES.flatMap((table) => (choices.prepare(`SELECT link FROM ${table} ORDER BY link`).all() as Array<{ link: string }>).map((row) => `${table} ${row.link}`)));

const NODES = ["Quill Kilns", "Glaze Maker", "Raku firing", "Print orders"];
/** What a piece of evidence is said of, by name. */
const ON = "coalesce((SELECT name FROM career_nodes WHERE e.target = 'node:' || id), (SELECT f.name || ' > ' || t.name FROM career_edges g JOIN career_nodes f ON f.id = g.from_id JOIN career_nodes t ON t.id = g.to_id WHERE e.target = 'edge:' || g.id))";
/** What is on file and who may see it, held or not, without the ids and times a new row gets. */
const stands = () => {
  const facts = rows("SELECT id, kind, name, valid_from, valid_to, confirmation_state AS state FROM career_nodes WHERE invalidated_at IS NULL ORDER BY kind, name, id");
  return {
    facts: facts.map(({ id, ...one }) => ({ ...one, held: read((db) => statesFor(db)({ nodeId: Number(id) }).state === "held"), ...seen(`sosia:fact/${id}`), side: side(`sosia:fact/${id}`) })),
    // Each piece has its own number again, on the thing it was said of.
    evidence: rows(`SELECT id, source, passage, source_kind, ${ON} AS on_ FROM career_evidence e ORDER BY id`).map((one) => ({ ...one, ...seen(`sosia:evidence/${one.id}`), side: side(`sosia:evidence/${one.id}`) })),
    copies: rows("SELECT copy_id, original_id FROM piece_copy ORDER BY copy_id"),
    held: rows("SELECT e.source, e.passage, substr(e.target, 1, 4) AS on_, h.reason FROM held_evidence h JOIN career_evidence e ON e.id = h.evidence_id ORDER BY 1, 2, 3"),
    ties: rows("SELECT f.name AS a, e.relation, t.name AS b, e.confirmation_state AS state FROM career_edges e JOIN career_nodes f ON f.id = e.from_id JOIN career_nodes t ON t.id = e.to_id WHERE e.invalidated_at IS NULL ORDER BY a, relation, b"),
    suggestions: rows("SELECT id, state, accepted_by FROM suggestions ORDER BY id"),
    lines: rows("SELECT a.id, a.state, a.made, a.sources_count, r.rating FROM auto_accepts a LEFT JOIN auto_ratings r ON r.accept_id = a.id ORDER BY a.id"),
    undone: rows("SELECT suggestion_id, print FROM undone ORDER BY 1, 2"),
    found: rows("SELECT text, kind FROM find_index ORDER BY text, kind"),
    log: log().map(({ name, state, sources, rating, yes, kept }) => ({ name, state, sources, rating, yes, kept })),
  };
};

describe("the owner's own marks", () => {
  /** Both ways to take a line out and in again. */
  const WAYS = {
    "wrong and undo": async (id: number) => { await rate(id, "wrong"); return () => back(id); },
    "the log's undo and take it in again": async (id: number) => { const { press } = await undoAuto(home, { line: id }, { ...tick(), ...OPEN }); return () => takeAgain(home, press, { ...tick(), ...OPEN }); },
  };
  for (const [way, out] of Object.entries(WAYS)) {
    it(`keep a skill private, after ${way}`, async () => {
      workshop();
      await run();
      see(factLink("Raku firing"), "private");
      const before = stands(), again = await out(lineOf("skill"));
      expect(idOf("Raku firing")).toBeUndefined();
      await again();
      expect(seen(factLink("Raku firing"))).toEqual({ seen: "private", from: "piece", again: false });
      expect(stands()).toEqual(before);
    });
    it(`keep a project's side, its way into another, and who may see it and its papers, after ${way}`, async () => {
      const { project } = workshop();
      await run();
      const [work, home_] = choosing((_, choices) => [addSide(choices, { name: "Work", tone: "" }).id, addSide(choices, { name: "Kiln nights", tone: "" }).id]);
      choosing((db, choices) => { chooseSide(db, choices, factLink("Print orders"), work!); letCross(db, choices, factLink("Print orders"), home_!, true); });
      see(factLink("Print orders"), "public");
      see(evidenceLink("Print orders", project[0]), "described");
      const before = stands(), had = marks().length;
      await (await out(lineOf("project")))();
      expect(side(factLink("Print orders"))).toBe(work);
      expect(choosing((_, choices) => choices.prepare("SELECT link FROM crossings").all())).toEqual([{ link: factLink("Print orders") }]);
      expect(seen(evidenceLink("Print orders", project[0])).seen).toBe("described");
      expect(stands()).toEqual(before);
      expect(marks()).toHaveLength(had);
    });
    it(`keep a client's name let out, after ${way}`, async () => {
      both({ do: "fact", kind: "client", name: "Ferry Bakery", employer: "Quill Kilns" } as Change, "Ferry Bakery, client of Quill Kilns.");
      await run();
      choosing((db, choices) => nameClient(db, choices, factLink("Ferry Bakery"), true));
      await (await out(lineOf("client")))();
      expect(choosing((db, choices) => seenOf(db, choices, factLink("Ferry Bakery")).client)).toEqual({ named: true });
    });
    it(`keep an employer private that only its job names, after ${way}`, async () => {
      both(ROLE, "Glaze Maker at Quill Kilns, 2018 to 2021.");
      await run();
      see(factLink("Quill Kilns"), "described");
      see(factLink("Glaze Maker"), "private");
      const before = stands();
      await (await out(lineOf("role")))();
      expect(seen(factLink("Quill Kilns"))).toEqual({ seen: "described", from: "piece", again: false });
      expect(stands()).toEqual(before);
    });
  }

  const GLAZING: Change = { do: "fact", kind: "skill", name: "Tin glazing" };
  const lineOn = (name: string): number => Number(rows("SELECT l.accept_id AS id FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE json_extract(s.what, '$.do') = 'fact' AND json_extract(s.what, '$.name') = ? ORDER BY 1", name)[0]!.id);
  const piecesOf = (name: string): string[] => rows("SELECT e.id FROM career_evidence e JOIN career_nodes n ON e.target = 'node:' || n.id WHERE n.name = ? ORDER BY e.id", name).map((row) => `sosia:evidence/${row.id}`);
  for (const [way, out] of Object.entries(WAYS)) {
    it(`on evidence stay on the thing it proves, when an employer and its job are said in one sentence, after ${way}`, async () => {
      together([SHOP, ROLE], "Glaze Maker at Quill Kilns, 2018 to 2021.");
      await run();
      const [work, nights] = choosing((_, choices) => [addSide(choices, { name: "Work", tone: "" }).id, addSide(choices, { name: "Kiln nights", tone: "" }).id]);
      const own = piecesOf("Glaze Maker")[0]!;
      see(own, "public");
      choosing((db, choices) => { chooseSide(db, choices, own, work!); letCross(db, choices, own, nights!, true); });
      const before = stands(), had = marks();
      // The log undoes an employer only when nothing of it is left.
      const jobBack = way.startsWith("the log") ? await out(lineOf("role")) : null, shopBack = await out(lineOf("employer"));
      await shopBack();
      await jobBack?.();
      expect(marks()).toEqual(had);
      expect(seen(own).seen).toBe("public");
      expect(stands().evidence).toEqual(before.evidence);
    });
    for (const order of [[0, 1], [1, 0]]) it(`on evidence stay on their own skill of two in one sentence, the ${order[0] ? "second" : "first"} back first, after ${way}`, async () => {
      together([SKILL, GLAZING], "Raku firing and Tin glazing.");
      await run();
      choosing((_, choices) => chooseSourceSeen(choices, "document", "public"));
      for (const link of piecesOf("Raku firing")) see(link, "private");
      const told = (skill: string) => choosing((db, choices) => forOthers(db, choices, { tool: "prove", result: prove(db, skill) })) as { answer: { proof: number }; passages: Array<{ text: string }> };
      const words = (skill: string) => { const { answer, passages } = told(skill); return [answer.proof, passages.map((one) => one.text)]; };
      const before = stands(), proof = [words("Raku firing"), words("Tin glazing")];
      const backs = [await out(lineOn("Raku firing")), await out(lineOn("Tin glazing"))];
      for (const one of order) await backs[one]!();
      expect([words("Raku firing"), words("Tin glazing")]).toEqual(proof);
      expect(stands().evidence).toEqual(before.evidence);
    });
    it(`on evidence are not taken by something else of the same sentence in between, after ${way}`, async () => {
      const said = together([SKILL], "Raku firing and Tin glazing.");
      await run();
      choosing((_, choices) => chooseSourceSeen(choices, "document", "public"));
      const own = piecesOf("Raku firing")[0]!;
      see(own, "private");
      const again = await out(lineOn("Raku firing")), passage = String(rows("SELECT passage FROM suggestions WHERE id = ?", said[0]!.id)[0]!.passage);
      suggest(home, { source: said[0]!.link, change: GLAZING, passage }, tick());
      accept(home, [Number(rows("SELECT max(id) AS id FROM suggestions")[0]!.id)], tick());
      expect(seen(piecesOf("Tin glazing")[0]!)).toMatchObject({ seen: "public", from: "source" });
      await again();
      expect(piecesOf("Raku firing")).toContain(own);
      expect(seen(own)).toMatchObject({ seen: "private", from: "piece" });
    });
    it(`on evidence hold for a link that says the same and stays, after ${way}`, async () => {
      both(ROLE, "Glaze Maker at Quill Kilns, 2018 to 2021.");
      together([SKILL, GLAZING, { ...TIE, name: "Tin glazing" } as Change], "Raku firing and Tin glazing as Glaze Maker at Quill Kilns.");
      await run();
      choosing((_, choices) => chooseSourceSeen(choices, "document", "public"));
      const copies = rows("SELECT copy_id, original_id FROM piece_copy c JOIN career_evidence e ON e.id = c.copy_id JOIN career_edges g ON e.target = 'edge:' || g.id WHERE g.relation = 'uses_skill' ORDER BY 1");
      expect(copies).toHaveLength(2);
      const first = rows("SELECT n.name FROM career_evidence e JOIN career_nodes n ON e.target = 'node:' || n.id WHERE e.id = ?", copies[0]!.original_id)[0]!.name as string;
      for (const { original_id } of copies) see(`sosia:evidence/${original_id}`, "private");
      // Only when the piece it is a copy of belongs to something else than its own two ends.
      expect(first).toBe("Raku firing");
      const before = stands(), limited = () => copies.map(({ copy_id }) => choosing((db, choices) => seenOf(db, choices, `sosia:evidence/${copy_id}`).seen)), was = limited();
      const again = await out(lineOn("Raku firing"));
      expect(rows("SELECT id FROM career_evidence WHERE id = ?", copies[0]!.copy_id)).toHaveLength(1);
      expect(limited()).toEqual(was);
      await again();
      expect(stands()).toMatchObject({ evidence: before.evidence, copies: before.copies });
      expect(marks()).toHaveLength(2);
    });
  }
  // ---- a piece that did not come back yet, and one that stands alone meanwhile (fourth review) ----
  const choicesKnow = (link: string): number => choosing((_, choices) => TABLES.reduce((sum, table) => sum + choices.prepare(`SELECT 1 FROM ${table} WHERE link = ?`).all(link).length, 0));
  const pieceOn = (name: string, doc: Paper): string => evidenceLink(name, doc);
  /** Three papers say it; the first is the owner's own business, and is held while the line is taken in again. */
  async function oneStaysOut(): Promise<{ own: string; papers: Paper[] }> {
    const papers = ["One", "Two", "Three"].map((who) => paper(SKILL, `${who} says: Raku firing.`));
    await run();
    choosing((_, choices) => chooseSourceSeen(choices, "document", "public"));
    const own = pieceOn("Raku firing", papers[0]!);
    see(own, "private");
    const { press } = await undoAuto(home, { line: lineOf("skill") }, { ...tick(), ...OPEN });
    holdPaper(home, papers[0]!.doc);
    await takeAgain(home, press, { ...tick(), ...OPEN });
    releasePaper(home, papers[0]!.doc);
    expect(piecesOf("Raku firing")).toHaveLength(2);
    return { own, papers };
  }
  const LATER: Record<string, (paper: Paper) => Promise<unknown>> = {
    "the owner's yes": async ({ id }) => accept(home, [id], tick()),
    "a wide pass": () => run("wide"),
    "a yes, taken back, and a wide pass": async ({ id }) => { accept(home, [id], tick()); takeBack(home, id); await takeAgain(home, { all: true }, { ...tick(), ...OPEN }); accept(home, [id], tick()); },
  };
  for (const [how, later] of Object.entries(LATER)) it(`on a piece that was held while its line came back stay its own, when ${how} brings it`, async () => {
    const { own, papers } = await oneStaysOut();
    expect(choicesKnow(own)).toBe(1);
    await later(papers[0]!);
    expect(pieceOn("Raku firing", papers[0]!)).toBe(own);
    expect(seen(own)).toMatchObject({ seen: "private", from: "piece" });
    forget(home, papers[0]!.link, tick());
    expect(choicesKnow(own)).toBe(0);
  });
  it("on a piece that was held while its line came back go when its paper is forgotten, and not with another", async () => {
    const { own, papers } = await oneStaysOut();
    forget(home, papers[1]!.link, tick());
    expect(choicesKnow(own)).toBe(1);
    forget(home, papers[0]!.link, tick());
    expect(choicesKnow(own)).toBe(0);
    const known = (JSON.parse(String(rows("SELECT added FROM auto_accepts")[0]!.added)) as Array<{ id?: number }>).flatMap((one) => one.id ?? []);
    expect(known.map((id) => `sosia:evidence/${id}`)).toEqual([pieceOn("Raku firing", papers[2]!)]);
  });

  /** The tie's pieces are copies of those under Raku firing, which is not one of its two ends. */
  async function tieOfAnother(): Promise<{ original: string; copy: string; papers: Paper[] }> {
    both(ROLE, "Glaze Maker at Quill Kilns, 2018 to 2021.");
    const papers = together([SKILL, GLAZING, { ...TIE, name: "Tin glazing" } as Change], "Raku firing and Tin glazing as Glaze Maker at Quill Kilns.");
    await run();
    choosing((_, choices) => chooseSourceSeen(choices, "document", "public"));
    const original = piecesOf("Raku firing")[0]!, { copy_id } = rows("SELECT copy_id FROM piece_copy c JOIN career_evidence e ON e.id = c.copy_id JOIN career_edges g ON e.target = 'edge:' || g.id WHERE g.relation = 'uses_skill' AND original_id = ?", Number(original.split("/")[1]))[0]!;
    return { original, copy: `sosia:evidence/${copy_id}`, papers };
  }
  for (const [way, out] of Object.entries(WAYS)) {
    it(`on a copy that stood alone hold after the original is back: private and a side, after ${way}`, async () => {
      const { original, copy } = await tieOfAnother();
      const work = choosing((_, choices) => addSide(choices, { name: "Work", tone: "" }).id);
      const again = await out(lineOn("Raku firing"));
      see(copy, "private");
      choosing((db, choices) => chooseSide(db, choices, copy, work));
      await again();
      for (const link of [copy, original]) expect([seen(link).seen, side(link)]).toEqual(["private", work]);
      expect(choicesKnow(copy)).toBe(0);
    });
    it(`on a copy never let out what the original keeps in, after ${way}`, async () => {
      const { original, copy } = await tieOfAnother();
      const [work, nights] = choosing((_, choices) => [addSide(choices, { name: "Work", tone: "" }).id, addSide(choices, { name: "Kiln nights", tone: "" }).id]);
      see(original, "private");
      const again = await out(lineOn("Raku firing"));
      see(copy, "public");
      choosing((db, choices) => { chooseSide(db, choices, copy, work!); letCross(db, choices, copy, nights!, true); });
      await again();
      for (const link of [copy, original]) expect(seen(link).seen).toBe("private");
      expect(choosing((_, choices) => choices.prepare("SELECT link FROM crossings").all())).toEqual([]);
    });
    it(`hold for a link that became a copy of the copy, after ${way}`, async () => {
      both(ROLE, "Glaze Maker at Quill Kilns, 2018 to 2021.");
      both(GLAZING, "Tin glazing.");
      both({ do: "fact", kind: "skill", name: "Kiln repair" }, "Kiln repair.");
      const tie = (name: string) => ({ ...TIE, name }) as Change, [said] = together([SKILL, tie("Tin glazing")], "Raku firing, Tin glazing and Kiln repair as Glaze Maker at Quill Kilns.");
      await run();
      choosing((_, choices) => chooseSourceSeen(choices, "document", "public"));
      const original = piecesOf("Raku firing")[0]!, on = (name: string): string => `sosia:evidence/${rows("SELECT e.id FROM career_evidence e JOIN career_edges g ON e.target = 'edge:' || g.id JOIN career_nodes n ON n.id IN (g.from_id, g.to_id) WHERE n.name = ? AND e.source = ?", name, said!.link)[0]!.id}`;
      const again = await out(lineOn("Raku firing"));
      suggest(home, { source: said!.link, change: tie("Kiln repair"), passage: String(rows("SELECT passage FROM suggestions WHERE id = ?", said!.id)[0]!.passage) }, tick());
      accept(home, [Number(rows("SELECT max(id) AS id FROM suggestions")[0]!.id)], tick());
      see(on("Kiln repair"), "private");
      expect(seen(on("Tin glazing")).seen).toBe("private");
      await again();
      for (const link of [original, on("Tin glazing"), on("Kiln repair")]) expect(choosing((db, choices) => seenOf(db, choices, link))).toMatchObject({ link: original, seen: "private" });
    });
  }
  it("go on to the copy when the owner's yes to the original is taken back", async () => {
    const { original, copy, papers } = await tieOfAnother();
    see(original, "private");
    const { press } = await undoAuto(home, { line: lineOn("Raku firing") }, { ...tick(), ...OPEN });
    accept(home, [papers[0]!.id], tick());
    expect(seen(copy).seen).toBe("private");
    takeBack(home, papers[0]!.id);
    expect(seen(copy).seen).toBe("private");
    await takeAgain(home, press, { ...tick(), ...OPEN });
    for (const link of [copy, original]) expect(seen(link).seen).toBe("private");
    expect(choicesKnow(copy)).toBe(0);
  });

  for (const first of ["the employer's own line", "its job"]) it(`on an employer's piece hold when the yes to ${first} brings it back after all of it was out`, async () => {
    const said = together([SHOP, ROLE], "Glaze Maker at Quill Kilns, 2018 to 2021.");
    await run();
    choosing((_, choices) => chooseSourceSeen(choices, "document", "public"));
    const own = pieceOn("Quill Kilns", said[0]!);
    see(own, "private");
    await undoAuto(home, { line: lineOf("role") }, { ...tick(), ...OPEN });
    await undoAuto(home, { line: lineOf("employer") }, { ...tick(), ...OPEN });
    accept(home, [said[first === "its job" ? 1 : 0]!.id], tick());
    expect(pieceOn("Quill Kilns", said[0]!)).toBe(own);
    expect(seen(own)).toMatchObject({ seen: "private", from: "piece" });
  });

  it("on evidence of a forgotten paper are forgotten too, and the others wait", async () => {
    const said = together([SKILL, GLAZING], "Raku firing and Tin glazing.");
    await run();
    const [gone, left] = piecesOf("Raku firing");
    see(gone!, "private");
    see(left!, "described");
    await rate(lineOn("Raku firing"), "wrong");
    const saved = path.join(home, "backups", "saved.sosia"), restored = path.join(root, "restored");
    await makeBackup({ home, to: saved });
    forget(home, said[0]!.link, tick());
    await restoreBackup({ file: saved, home: restored });
    expect(marks()).toEqual([`piece_seen ${left}`]);
    for (const at of [home, restored]) {
      const db = openTwin(at), choices = openChoices(at);
      const { added } = db.prepare("SELECT added FROM auto_accepts WHERE state = 'undone'").get() as { added: string };
      expect((JSON.parse(added) as Array<{ id: number }>).map((one) => `sosia:evidence/${one.id}`)).toEqual([left]);
      expect(choices.prepare("SELECT link FROM piece_seen").all().map((row) => row.link)).toEqual([left]);
      db.close();
      choices.close();
    }
    await back(lineOn("Raku firing"));
    expect(piecesOf("Raku firing")).toEqual([left]);
    expect(seen(left!)).toMatchObject({ seen: "described", from: "piece" });
  });

  it("stay with everything that goes along with an employer", async () => {
    workshop();
    await run();
    const work = choosing((_, choices) => addSide(choices, { name: "Work", tone: "" }).id);
    choosing((db, choices) => chooseSide(db, choices, factLink("Print orders"), work));
    see(factLink("Glaze Maker"), "described");
    see(factLink("Quill Kilns"), "public");
    const before = stands();
    expect(await rate(lineOf("employer"), "wrong")).toMatchObject({ under: 3 });
    expect(await back(lineOf("employer"))).toEqual({ left: 0 });
    expect(stands()).toEqual(before);
  });

  it("hold for the fact that the owner's own yes brings back in between, and after that yes is taken back", async () => {
    const { project } = workshop();
    await run();
    see(factLink("Print orders"), "private");
    see(factLink("Raku firing"), "private");
    await rate(lineOf("employer"), "wrong");
    accept(home, [project[0].id], tick());
    expect(seen(factLink("Print orders"))).toEqual({ seen: "private", from: "piece", again: false });
    // A paper the line did not have says it too.
    await undoAuto(home, { line: lineOf("skill") }, { ...tick(), ...OPEN });
    accept(home, [paper(SKILL, "Third says: Raku firing.").id], tick());
    expect(seen(factLink("Raku firing"))).toEqual({ seen: "private", from: "piece", again: false });
    takeBack(home, project[0].id);
    await back(lineOf("employer"));
    expect(seen(factLink("Print orders"))).toEqual({ seen: "private", from: "piece", again: false });
  });

  it("never go to another thing that only has the same title", async () => {
    both(ROLE, "Glaze Maker at Quill Kilns, 2018 to 2021.");
    await run();
    see(factLink("Glaze Maker"), "public");
    await rate(lineOf("role"), "wrong");
    both({ ...ROLE, employer: "Ferry Pottery" } as Change, "Glaze Maker at Ferry Pottery, 2018 to 2021.");
    await run();
    expect(seen(factLink("Glaze Maker"))).toMatchObject({ seen: "private", from: "first read" });
  });

  it("go by number when the last paper that could bring the thing back is forgotten, and not before; private ones stay by name", async () => {
    const { project, skill } = workshop();
    await run();
    see(factLink("Print orders"), "private");
    see(evidenceLink("Print orders", project[0]), "described");
    see(factLink("Raku firing"), "private");
    const kept = factLink("Raku firing"), all = marks(), numbered = () => marks().filter((one) => !one.includes("sosia:name/"));
    await rate(lineOf("employer"), "wrong");
    await rate(lineOf("skill"), "wrong");
    expect(numbered()).toEqual(all);
    forget(home, project[0].link, tick());
    expect(numbered()).toHaveLength(2);
    forget(home, project[1].link, tick());
    expect(numbered()).toEqual([`piece_seen ${kept}`]);
    expect(marks()).toContain(`piece_seen ${nameLink("project", "Print orders")}`);
    forget(home, skill[0].link, tick());
    await back(lineOf("skill"));
    expect(seen(factLink("Raku firing"))).toEqual({ seen: "private", from: "piece", again: false });
  });
});

describe("what is held", () => {
  it("is in no count and no answer, and is back as it stood after undo", async () => {
    const { project } = workshop();
    await run();
    for (const { doc } of project) holdPaper(home, doc);
    const before = stands(), employer = lineOf("employer"), hidden = lineOf("project");
    expect(card(employer)).toMatchObject({ under: 2 });
    const said = await rate(employer, "wrong");
    expect(said).toMatchObject({ under: 2 });
    expect(said.also).not.toContain(hidden);
    expect(read((db) => judgeAgain(db, [hidden]))).toEqual([]);
    expect(log().find((line) => line.id === hidden)).toMatchObject({ name: null });
    expect(await back(employer)).toEqual({ left: 0 });
    expect(stands()).toEqual(before);
    for (const { doc } of project) releasePaper(home, doc);
    expect(log().find((line) => line.id === hidden)).toMatchObject({ name: "Print orders", state: "active", sources: 2 });
  });
  it("with one of two papers held, the thing is there after undo as it was before", async () => {
    const { project, tie } = workshop();
    await run();
    holdPaper(home, project[0].doc);
    holdPaper(home, tie[1].doc);
    const before = stands();
    await rate(lineOf("employer"), "wrong");
    expect(await back(lineOf("employer"))).toEqual({ left: 0 });
    expect(stands()).toEqual(before);
  });
  it("is not told when it is a line that only added a paper to something that may be named", async () => {
    workshop();
    await run();
    const third = paper(PROJECT, "Three says: Print orders at Quill Kilns since 2019.");
    await run("wide");
    const [made, added] = rows("SELECT id FROM auto_accepts WHERE line_kind = 'project' ORDER BY id").map((row) => Number(row.id));
    holdPaper(home, third.doc);
    const before = stands(), said = await rate(lineOf("employer"), "wrong");
    expect(said.also).toContain(made);
    expect(said.also).not.toContain(added);
    await back(lineOf("employer"));
    expect(stands()).toEqual(before);
  });
  it("that was held only after wrong comes back held, also the line itself", async () => {
    const { shop, project } = workshop();
    await run();
    const before = stands();
    await rate(lineOf("employer"), "wrong");
    for (const { doc } of [...shop, ...project]) holdPaper(home, doc);
    expect(await back(lineOf("employer"))).toEqual({ left: 0 });
    expect(read((db) => statesFor(db)({ nodeId: idOf("Quill Kilns")! }).state)).toBe("held");
    for (const { doc } of [...shop, ...project]) releasePaper(home, doc);
    expect(stands()).toEqual(before);
  });
  it("gives no reason of its own away when it makes the line stay", async () => {
    const { project } = workshop();
    await run();
    sayOfFact(home, idOf("Print orders")!, { life: "outside" }, tick());
    for (const { doc } of project) holdPaper(home, doc);
    const employer = lineOf("employer");
    expect(read((db) => statesFor(db)({ nodeId: idOf("Print orders")! }).state)).toBe("held");
    expect(card(employer)).toMatchObject({ under: 2, keeps: "something else on file rests on it" });
    expect(await rate(employer, "wrong")).toEqual({ rating: "wrong", kept: "something else on file rests on it" });
  });
});

describe("a forgotten paper", () => {
  it("is in no lesson's count, also in the file the forget writes anew", async () => {
    const { skill } = workshop();
    await run();
    const line = lineOf("skill");
    await rate(line, "right");
    writeLessons(home);
    forget(home, skill[0].link, tick());
    expect(read(readLessons)).toMatchObject([{ id: line, rating: "right", sources_count: 1 }]);
    expect(fs.readFileSync(path.join(home, LESSONS_FILE), "utf8")).toContain('"sources_count":1');
  });
});

describe("undo when something happened in between", () => {
  it("leaves what the owner said yes to as it is, and brings the rest back", async () => {
    const { project } = workshop();
    await run();
    const employer = lineOf("employer");
    await rate(employer, "wrong");
    accept(home, [project[0].id], tick());
    const own = rows("SELECT name, valid_from, confirmation_state FROM career_nodes WHERE name = 'Print orders'");
    expect(await back(employer)).toEqual({ left: 0 });
    expect(NODES.map((name) => rows("SELECT 1 FROM career_nodes WHERE name = ?", name).length)).toEqual([1, 1, 1, 1]);
    expect(rows("SELECT name, valid_from, confirmation_state FROM career_nodes WHERE name = 'Print orders'")).toEqual(own);
    expect(rows("SELECT line_kind, state FROM auto_accepts ORDER BY id").filter((line) => line.state !== "active")).toEqual([{ line_kind: "project", state: "undone" }]);
    expect(rows("SELECT * FROM auto_ratings")).toEqual([]);
  });
  it("is all of it or nothing: stopped half way, the twin is as after wrong", async () => {
    workshop();
    await run();
    const employer = lineOf("employer");
    await rate(employer, "wrong");
    const before = stands();
    // The last thing an undo writes is the rating that goes.
    const db = openTwin(home); db.close();
    const raw = new DatabaseSync(twinDbPath(home));
    raw.exec("CREATE TRIGGER stop BEFORE DELETE ON auto_ratings BEGIN SELECT RAISE(ABORT, 'stopped here'); END");
    raw.close();
    await expect(back(employer)).rejects.toThrow(/stopped here/);
    expect(stands()).toEqual(before);
    const again = new DatabaseSync(twinDbPath(home));
    again.exec("DROP TRIGGER stop");
    again.close();
    expect(await back(employer)).toEqual({ left: 0 });
    expect(idOf("Quill Kilns")).toBeDefined();
  });
  it("does not put an employer on file again whose own papers were all forgotten", async () => {
    const { shop } = workshop();
    await run();
    for (const { link } of shop) forget(home, link, tick());
    const before = stands();
    await rate(lineOf("role"), "wrong");
    await back(lineOf("role"));
    expect(stands()).toEqual(before);
  });
  it("says in the log that the no was to the employer, not to its job", async () => {
    workshop();
    await run();
    await rate(lineOf("employer"), "wrong");
    for (const kind of ["role", "tie"]) {
      const { left, leftOut } = await takeAgain(home, { line: lineOf(kind) }, { ...tick(), ...OPEN });
      expect(left).toMatchObject([{ reason: "you said no to its employer" }]);
      expect(leftOut).toMatchObject([{ why: "employer refused" }]);
    }
    expect((await takeAgain(home, { line: lineOf("employer") }, { ...tick(), ...OPEN })).left).toMatchObject([{ reason: "you said no to it" }]);
  });
});

describe("what was joined into another in between", () => {
  const CRAFT: Change = { do: "fact", kind: "skill", name: "Raku kiln craft" };
  const ties = () => rows("SELECT f.name AS a, f.invalidated_at AS gone, t.name AS b FROM career_edges e JOIN career_nodes f ON f.id = e.from_id JOIN career_nodes t ON t.id = e.to_id WHERE e.relation = 'uses_skill' AND e.invalidated_at IS NULL");
  it("a tie comes back on the skill that is kept, as with take it in again", async () => {
    workshop();
    both(CRAFT, "Raku kiln craft.");
    await run();
    await rate(lineOf("tie"), "wrong");
    joinFacts(home, idOf("Raku kiln craft")!, idOf("Raku firing")!, { now: new Date(tick().now) });
    expect(await back(lineOf("tie"))).toEqual({ left: 0 });
    expect(ties().map((row) => [row.a, row.b].sort())).toEqual([["Glaze Maker", "Raku kiln craft"]]);
    expect(ties()[0]!.gone).toBeNull();
  });
  it("papers added to a skill come back on the one that is kept", async () => {
    workshop();
    await run();
    paper(SKILL, "Three says: Raku firing.");
    await run("wide");
    const added = Number(rows("SELECT id FROM auto_accepts WHERE line_kind = 'skill' AND made = 0")[0]!.id);
    both(CRAFT, "Raku kiln craft.");
    await run();
    await rate(added, "wrong");
    joinFacts(home, idOf("Raku kiln craft")!, idOf("Raku firing")!, { now: new Date(tick().now) });
    expect(await back(added)).toEqual({ left: 0 });
    expect(rows(`SELECT ${ON} AS on_ FROM career_evidence e WHERE passage = 'Three says: Raku firing.'`)).toEqual([{ on_: "Raku kiln craft" }]);
  });
  it("a job whose employer was joined into another says that, and not that the owner said no", async () => {
    workshop();
    both({ do: "fact", kind: "employer", name: "Ferry Pottery" }, "Ferry Pottery.");
    await run();
    const { join } = joinFacts(home, idOf("Ferry Pottery")!, idOf("Quill Kilns")!, { now: new Date(tick().now) });
    const why = "its employer is joined with another; undo the join first";
    expect(card(lineOf("role"))).toMatchObject({ keeps: why });
    expect(await rate(lineOf("role"), "wrong")).toEqual({ rating: "wrong", kept: why });
    await back(lineOf("role"));
    undoJoin(home, join, { now: new Date(tick().now) });
    expect(await rate(lineOf("role"), "wrong")).not.toHaveProperty("kept");
  });
});

describe("any marks and any holds", () => {
  /** A small repeatable dice. */
  const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const WIDTH = { private: 0, described: 1, public: 2 };

  async function play(seed: number): Promise<void> {
    const next = dice(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!, trail: string[] = [`seed ${seed}`];
    // In half of them one sentence says all of it, and the marks on a piece are only its own.
    const all = next() < 0.5 ? Object.values(workshop()).flat() : [...together([SHOP, ROLE, SKILL, { do: "fact", kind: "skill", name: "Tin glazing" }, { ...TIE, name: "Tin glazing" } as Change], "Raku firing and Tin glazing as Glaze Maker at Quill Kilns."), ...both(PROJECT, "Print orders at Quill Kilns since 2019.")].filter((one, i, list) => list.findIndex((other) => other.doc === one.doc) === i);
    if (next() < 0.3) paper(pick([ROLE, SKILL, PROJECT]), "Third says: much the same of Quill Kilns.");
    await run();
    if (next() < 0.5) await run("wide");
    const sides = choosing((_, choices) => ["Work", "Kiln nights"].map((name) => addSide(choices, { name, tone: "" }).id));
    for (const name of NODES) {
      const link = factLink(name);
      if (next() < 0.5) { const to = pick(name === "Raku firing" ? (["private", "described"] as const) : (["private", "described", "public"] as const)); trail.push(`${name} ${to}`); see(link, to); }
      if (next() < 0.4 && name !== "Raku firing") { trail.push(`${name} side`); choosing((db, choices) => { chooseSide(db, choices, link, pick(sides)); if (next() < 0.5) letCross(db, choices, link, pick(sides), true); }); }
    }
    for (const one of rows("SELECT id FROM career_evidence WHERE target LIKE 'node:%'")) if (next() < 0.15) see(`sosia:evidence/${one.id}`, pick(["private", "described", "public"] as const));
    if (next() < 0.5) { trail.push("papers public"); choosing((_, choices) => chooseSourceSeen(choices, "document", "public")); }
    const held = new Set<Paper>();
    const turn = (one: Paper): void => { if (held.delete(one)) { trail.push(`let go ${one.link}`); releasePaper(home, one.doc); } else { trail.push(`hold ${one.link}`); held.add(one); holdPaper(home, one.doc); } };
    for (const one of all) if (next() < 0.2) turn(one);

    for (let round = 0; round < 3; round += 1) {
      const dealt = read((db) => judgeHand(db, { fewest: 1 })).lines;
      if (!dealt.length) return;
      const line = pick(dealt), before = stands(), was = [...held];
      const level = new Map(rows("SELECT id, name FROM career_nodes").map(({ id, name }) => [String(name), seen(`sosia:fact/${id}`).seen]));
      const proof = new Map(rows("SELECT id FROM career_evidence").map(({ id }) => [Number(id), seen(`sosia:evidence/${id}`).seen]));
      // What may be told of: on file, with a name, and with no held paper of its own.
      const onHeld = (id: number) => rows("SELECT s.from_source AS link FROM auto_accept_suggestions l JOIN suggestions s ON s.id = l.suggestion_id WHERE l.accept_id = ?", id).some(({ link }) => [...held].some((one) => one.link === link));
      const active = (): number[] => rows("SELECT id FROM auto_accepts WHERE state = 'active' ORDER BY id").map((one) => Number(one.id));
      const loud = log().filter((one) => one.state === "active" && one.name !== null && !onHeld(one.id)).map((one) => one.id).sort((a, b) => a - b);
      const why = () => trail.join("; ");
      const out = await rate(line.id, "wrong");
      trail.push(`wrong ${line.id} ${line.name}`);
      expect(out.kept, why()).toBeUndefined();
      expect(out.under ?? 0, why()).toBe(line.under);
      const left = active();
      expect(out.also ?? [], why()).toEqual(loud.filter((id) => id !== line.id && !left.includes(id)));
      for (const [name, width] of level) { const id = idOf(name); if (id) expect(WIDTH[seen(`sosia:fact/${id}`).seen], `${why()}: ${name}`).toBeLessThanOrEqual(WIDTH[width]); }
      for (const { id } of rows("SELECT id FROM career_evidence")) expect(WIDTH[seen(`sosia:evidence/${id}`).seen], `${why()}: evidence ${id}`).toBeLessThanOrEqual(WIDTH[proof.get(Number(id))!]);
      // Something is held or let go in between, and then as it was again, at once or after the undo.
      const moved = all.filter(() => next() < 0.15);
      for (const one of moved) turn(one);
      const early = next() < 0.5;
      if (early) for (const one of moved) turn(one);
      expect(await back(line.id), why()).toEqual({ left: 0 });
      trail.push("undo");
      if (!early) for (const one of moved) turn(one);
      expect([...held].sort((a, b) => a.doc - b.doc), why()).toEqual(was.sort((a, b) => a.doc - b.doc));
      expect(stands(), why()).toEqual(before);
    }
  }
  const SEEDS = Number(process.env.RATE_SEEDS ?? 12), FROM = Number(process.env.RATE_FROM ?? 1);
  for (let part = 0; part < 2; part += 1) {
    it(`come back exactly, part ${part + 1} of 2`, async () => {
      for (let seed = FROM + part; seed < FROM + SEEDS; seed += 2) {
        fresh(`twin-${seed}`);
        await play(seed);
        fs.rmSync(home, { recursive: true, force: true });
      }
    }, 600_000);
  }
});
