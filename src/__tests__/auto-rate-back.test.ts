// Wrong and then Undo (story rt-86, PANT-4882): the owner's own marks stay with what comes back, and what is held is
// put back held and mentioned nowhere. Every person, firm, product and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { autoLog, judgeAgain, judgeHand, LESSONS_FILE, rateAuto, readLessons, runAuto, takeAgain, takeBackRating, undoAuto, writeLessons, type AutoLevel } from "../auto-accept.ts";
import { addSide, choicesPath, openChoices, type Seen } from "../choices.ts";
import { chooseSeen, nameClient, seenOf } from "../for-others.ts";
import { forget } from "../forget.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, sayOfFact, suggest, takeBack, type Change } from "../record.ts";
import { chooseSide, letCross, sideOf } from "../sides.ts";
import { statesFor } from "../state.ts";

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
/** What is on file and who may see it, held or not, without the ids and times a new row gets. */
const stands = () => {
  const facts = rows("SELECT id, kind, name, valid_from, valid_to, confirmation_state AS state FROM career_nodes WHERE invalidated_at IS NULL ORDER BY kind, name, id");
  return {
    facts: facts.map(({ id, ...one }) => ({ ...one, held: read((db) => statesFor(db)({ nodeId: Number(id) }).state === "held"), ...seen(`sosia:fact/${id}`), side: side(`sosia:fact/${id}`) })),
    evidence: rows("SELECT id, source, passage, source_kind, substr(target, 1, 4) AS on_ FROM career_evidence ORDER BY source, passage, on_, id").map(({ id, ...one }) => ({ ...one, ...seen(`sosia:evidence/${id}`), side: side(`sosia:evidence/${id}`) })),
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

  it("go when the last paper that could bring the thing back is forgotten, and not before", async () => {
    const { project, skill } = workshop();
    await run();
    see(factLink("Print orders"), "private");
    see(evidenceLink("Print orders", project[0]), "described");
    see(factLink("Raku firing"), "private");
    const kept = factLink("Raku firing"), all = marks();
    await rate(lineOf("employer"), "wrong");
    await rate(lineOf("skill"), "wrong");
    expect(marks()).toEqual(all);
    forget(home, project[0].link, tick());
    expect(marks()).toHaveLength(2);
    forget(home, project[1].link, tick());
    expect(marks()).toEqual([`piece_seen ${kept}`]);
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

describe("any marks and any holds", () => {
  /** A small repeatable dice. */
  const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const WIDTH = { private: 0, described: 1, public: 2 };

  async function play(seed: number): Promise<void> {
    const next = dice(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!, trail: string[] = [`seed ${seed}`];
    const made = workshop(), all = Object.values(made).flat();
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
    const held = new Set<Paper>();
    const turn = (one: Paper): void => { if (held.delete(one)) { trail.push(`let go ${one.link}`); releasePaper(home, one.doc); } else { trail.push(`hold ${one.link}`); held.add(one); holdPaper(home, one.doc); } };
    for (const one of all) if (next() < 0.2) turn(one);

    for (let round = 0; round < 3; round += 1) {
      const dealt = read((db) => judgeHand(db, { fewest: 1 })).lines;
      if (!dealt.length) return;
      const line = pick(dealt), before = stands(), was = [...held];
      const level = new Map(rows("SELECT id, name FROM career_nodes").map(({ id, name }) => [String(name), seen(`sosia:fact/${id}`).seen]));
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
