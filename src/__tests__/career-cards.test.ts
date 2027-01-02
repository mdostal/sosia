// Career cards (rt-25): one card per employer, one line per job, project or outcome.
// Every person, firm and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { answerCard, careerCards, type CareerCard, type CareerLine, type LineAnswer } from "../career-cards.ts";
import { sourceKeyOf } from "../distinct-sources.ts";
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { indexFacts } from "../import-gigradar.ts";
import { openTwin, setMeta, twinDbPath } from "../home.ts";
import { accept, addDocument, addTranscript, DecisionError, holdRecording, listSuggestions, MirrorError, releaseRecording, sayNoToFact, suggest, takeBack, write, type Change } from "../record.ts";

let root: string, home: string, twins = 0;
function fresh(): string {
  const dir = path.join(root, `twin-${++twins}`);
  makeDemo({ home: dir });
  write(dir, (db) => { db.exec("UPDATE career_nodes SET confirmation_state = 'owner_confirmed' WHERE kind IN ('employer','role','project','outcome'); DELETE FROM suggestions"); });
  return dir;
}
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-career-"));
  home = fresh();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-07-01T10:00:00.000Z";
type Fact = Extract<Change, { do: "fact" }>;
function read<T>(work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
}
let papers = 0;
const paper = (text = `Paper ${++papers}, in words of its own.`, name = `paper-${papers}.txt`): string => addDocument(home, { name, text }, { now: NOW }).link;
/** Suggests a fact, with words that are in its source: "Potter at Quill Kilns" when it says that, else all it says. */
function say(source: string, change: Partial<Fact> & { kind: Fact["kind"]; name: string }): string {
  const words = `${change.name} at ${change.employer ?? change.name}`;
  const text = read((db) => (db.prepare("SELECT text FROM documents WHERE id = ?").get(Number(/document\/(\d+)/.exec(source)?.[1] ?? 0)) as { text: string } | undefined)?.text);
  return suggest(home, { source, change: { do: "fact", ...change } as Change, passage: !text || text.includes(words) ? words : text }, { now: NOW });
}
const role = (source: string, name: string, employer: string, from?: string, to?: string): string => say(source, { kind: "role", name, employer, ...(from ? { from } : {}), ...(to ? { to } : {}) });
const cards = (limit = 100): CareerCard[] => read((db) => careerCards(db, { limit }).cards);
const card = (employer: string): CareerCard => cards().find((one) => one.employer === employer)!;
const lines = (employer: string, name?: string): CareerLine[] => (card(employer)?.lines ?? []).filter((line) => name === undefined || line.name === name);
const line = (employer: string, name: string): CareerLine => { const found = lines(employer, name); expect(found).toHaveLength(1); return found[0]!; };
const answer = (...given: LineAnswer[]) => answerCard(home, { lines: given }, { now: NOW }).lines;
const saved = (given: LineAnswer) => { const [result] = answer(given); expect(result).toMatchObject({ state: "saved" }); return result!; };
const node = (id: number) => read((db) => ({ ...db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(id) })) as Record<string, unknown>;
const waiting = () => read((db) => listSuggestions(db, "waiting"));
function rows(): Record<string, unknown[]> {
  const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
  try {
    const all: Record<string, unknown[]> = {};
    // `undone` intentionally records taken-back owner yeses so passes skip them (rt-67).
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'find_index%' AND name <> 'undone' ORDER BY name").all() as Array<{ name: string }>) all[name] = db.prepare(`SELECT * FROM "${name}" ORDER BY 1, 2`).all().map((row) => ({ ...row }));
    all.find_index = db.prepare("SELECT text, link, kind FROM find_index ORDER BY link, text").all().map((row) => ({ ...row }));
    return all;
  } finally { db.close(); }
}
/** A fact GigRadar marked: on file, without the owner's yes. */
function marked(kind: "employer" | "role" | "project", name: string, more: { employer?: number; from?: string; to?: string; source?: string } = {}): number {
  return write(home, (db) => {
    const made = upsertCareerNode({ kind, name, identityKey: `${kind}:${name}:${more.from ?? ""}:${more.employer ?? ""}`, validFrom: more.from ?? null, validTo: more.to ?? null }, { db, now: NOW });
    if (more.employer) linkCareerNodes({ fromId: made.id, toId: more.employer, relation: kind === "role" ? "role_at" : "part_of" }, { db, now: NOW });
    if (more.source) addCareerEvidence({ nodeId: made.id }, { sourceKind: "document", source: more.source, passage: `${name}, on file` }, { db, now: NOW });
    db.exec("DELETE FROM find_index WHERE kind IN ('fact', 'evidence')");
    indexFacts(db);
    return made.id;
  });
}

describe("what a card holds", () => {
  it("makes two jobs of one title at two employers", () => {
    const a = paper();
    role(a, "Potter", "Quill Kilns"); role(a, "Potter", "Bramble Works");
    expect(cards().map((one) => one.employer).sort()).toEqual(["Bramble Works", "Quill Kilns"]);
    const one = saved({ key: line("Quill Kilns", "Potter").key, yes: true }), two = saved({ key: line("Bramble Works", "Potter").key, yes: true });
    expect(one.fact).not.toBe(two.fact);
    // Both missing employers were made as proposed and wait on their job cards; no role lines remain.
    expect(cards().flatMap((one) => one.lines).map((one) => [one.kind, one.name]).sort()).toEqual([["employer", "Bramble Works"], ["employer", "Quill Kilns"]]);
  });

  it("gathers employer, role, project and outcome, puts employer-less projects on No employer named, and leaves out untied skills", () => {
    const a = paper();
    say(a, { kind: "employer", name: "Quill Kilns" }); role(a, "Potter", "Quill Kilns");
    say(a, { kind: "project", name: "Kiln move", employer: "Quill Kilns" }); say(a, { kind: "outcome", name: "Half the breakage", employer: "Quill Kilns" });
    role(a, "Potter", "QUILL KILNS", "2019"); say(a, { kind: "project", name: "Garden wall" }); say(a, { kind: "skill", name: "Glazing" });
    const quill = card("Quill Kilns");
    expect(quill.lines.map((one) => one.kind)).toEqual(["employer", "role", "project", "outcome"]);
    expect(quill.spellings).toEqual(expect.arrayContaining(["Quill Kilns", "QUILL KILNS"]));
    expect(cards()).toHaveLength(2);
    const none = card("No employer named");
    expect(none.of).toBe("none");
    expect(none.lines.map((one) => [one.kind, one.name])).toEqual([["project", "Garden wall"]]);
  });

  it("does not guess that two spellings are one employer, unless an alias on file says so", () => {
    role(paper(), "Potter", "Quill Kilns"); role(paper(), "Potter", "Quill Kilns Holdings");
    expect(cards()).toHaveLength(2);
    const id = marked("employer", "Quill Kilns");
    write(home, (db) => { db.prepare("UPDATE career_nodes SET attributes = ? WHERE id = ?").run(JSON.stringify({ aliases: ["Quill Kilns Holdings"] }), id); });
    expect(cards()).toHaveLength(1);
    expect(card("Quill Kilns").spellings).toEqual(["Quill Kilns", "Quill Kilns Holdings"]);
    expect(line("Quill Kilns", "Potter")).toMatchObject({ sources: 2, ticked: true });
  });

  it("opens every line: link, document name and passage", () => {
    const a = paper("Potter at Quill Kilns", "cv-one.txt");
    role(`${a}#line=1`, "Potter", "Quill Kilns");
    expect(line("Quill Kilns", "Potter").places).toEqual([{ link: `${a}#line=1`, name: "cv-one.txt, line 1", passage: "Potter at Quill Kilns", paper: 1 }]);
  });

  it("numbers the papers of a card, one number for all lines of a paper and for its close versions", () => {
    const text = `Potter at Quill Kilns from 2018 to 2020.\nI built the glaze finder at Quill Kilns for two winters.\n${Array.from({ length: 40 }, (_, i) => `Firing ${i} went well, and glaze ${i * 7} held on shelf ${i * 3}.`).join("\n")}`;
    const long = paper(text, "cv-one.txt"), near = paper(`${text}\nSigned.`, "cv-one-signed.txt"), other = paper("A letter about Quill Kilns and its potter.", "letter.txt");
    role(`${long}#line=1`, "Potter", "Quill Kilns");
    role(`${long}#line=2`, "Glazer", "Quill Kilns");
    role(`${near}#line=1`, "Potter", "Quill Kilns");
    role(`${other}#line=1`, "Potter", "Quill Kilns");
    const [card] = read((db) => careerCards(db)).cards;
    const papers = new Set(card!.lines.flatMap((one) => one.places.map((place) => place.paper)));
    expect(papers).toEqual(new Set([1, 2]));
    expect(papers.size).toBe(card!.sources);
  });

  it("puts employers with the most distinct sources first, a few at a time, and goes on where it stopped", () => {
    for (let at = 1; at <= 5; at++) for (let n = 0; n < at; n++) role(paper(), "Potter", `Firm ${at}`);
    const first = read((db) => careerCards(db));
    expect(first.cards.map((one) => [one.employer, one.sources])).toEqual([["Firm 5", 5], ["Firm 4", 4], ["Firm 3", 3]]);
    expect(first.more).toBe(true);
    // The last card on page 1 is answered meanwhile.
    saved({ key: first.cards[2]!.lines[0]!.key, yes: false });
    const seen = first.cards.flatMap((one) => one.seen);
    const second = read((db) => careerCards(db, { seen }));
    expect(second.cards.map((one) => one.employer)).toEqual(["Firm 2", "Firm 1"]);
    expect(second.more).toBe(false);
  });

  it("pages by seen employer keys without repeating or skipping after partial answer, employer confirmation, or cleared rival claim", () => {
    // 1. Partial answer drops source count of Firm A from 3 to 1; Firm A must not repeat on page 2.
    for (let n = 0; n < 3; n++) role(paper(), "Potter", "Firm A");
    role(paper(), "Smith", "Firm A");
    for (let n = 0; n < 2; n++) role(paper(), "Potter", "Firm B");
    for (let n = 0; n < 2; n++) role(paper(), "Potter", "Firm C");
    role(paper(), "Potter", "Firm D");
    const page1 = read((db) => careerCards(db, { limit: 3 }));
    expect(page1.cards.map((c) => c.employer)).toEqual(["Firm A", "Firm B", "Firm C"]);
    saved({ key: page1.cards[0]!.lines.find((l) => l.name === "Potter")!.key, yes: true });
    const page2 = read((db) => careerCards(db, { limit: 3, seen: page1.cards.flatMap((c) => c.seen) }));
    expect(page2.cards.map((c) => c.employer)).toEqual(["Firm D"]);
    expect(page2.more).toBe(false);

    // 2. Confirming an employer line changes its internal node id; seen uses name keys so it never repeats.
    home = fresh();
    for (const firm of ["Alpha Works", "Beta Works", "Gamma Works", "Zebra Works"]) {
      const d1 = paper(), d2 = paper();
      say(d1, { kind: "employer", name: firm });
      role(d1, "Potter", firm); role(d2, "Potter", firm);
    }
    const p1 = read((db) => careerCards(db, { limit: 3 }));
    expect(p1.cards.map((c) => c.employer)).toEqual(["Alpha Works", "Beta Works", "Gamma Works"]);
    saved({ key: p1.cards[0]!.lines.find((l) => l.kind === "employer")!.key, yes: true });
    const p2 = read((db) => careerCards(db, { limit: 3, seen: p1.cards.flatMap((c) => c.seen) }));
    expect(p2.cards.map((c) => c.employer)).toEqual(["Zebra Works"]);

    // 3. Clearing a rival claim lets Zeta absorb an unconfirmed employer-less fact; Zeta must not be skipped.
    home = fresh();
    const docF1 = paper(), docF2 = paper();
    write(home, (db) => {
      const node = upsertCareerNode({ kind: "role", name: "Potter", confirmationState: "proposed" }, { db, now: "2026-01-01T00:00:00Z" });
      addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: docF1, passage: "Potter 1", ownerConfirmed: false }, { db, now: "2026-01-01T00:00:00Z" });
      addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: docF2, passage: "Potter 2", ownerConfirmed: false }, { db, now: "2026-01-01T00:00:00Z" });
    });
    for (let n = 0; n < 3; n++) role(paper(), "Potter", "Alpha");
    for (let n = 0; n < 2; n++) role(paper(), "Potter", "Beta");
    for (let n = 0; n < 2; n++) role(paper(), "Potter", "Gamma");
    role(paper(), "Potter", "Zeta");
    const r1 = read((db) => careerCards(db, { limit: 3 }));
    expect(r1.cards.map((c) => c.employer)).toEqual(["Alpha", "Beta", "Gamma"]);
    saved({ key: r1.cards[0]!.lines[0]!.key, yes: false });
    const r2 = read((db) => careerCards(db, { limit: 3, seen: r1.cards.flatMap((c) => c.seen) }));
    expect(r2.cards.map((c) => c.employer)).toEqual(["No employer named", "Zeta"]);
  });
});

describe("distinct sources", () => {
  it("counts the same resume as .docx and .txt once, and two lines of one document once", () => {
    const text = "Marlo Quill\nPotter at Quill Kilns\nSet pots";
    const a = paper(text, "cv.docx"), b = paper(text.replaceAll("\n", "\n\n"), "cv.txt");
    role(`${a}#line=2`, "Potter", "Quill Kilns"); role(`${b}#line=3`, "Potter", "Quill Kilns"); role(`${a}#line=3`, "Potter", "Quill Kilns");
    // D64 (rt-63): one clean source is enough for a tick.
    expect(line("Quill Kilns", "Potter")).toMatchObject({ sources: 1, ticked: true });
    expect(line("Quill Kilns", "Potter").places).toHaveLength(3);
    role(paper(), "Potter", "Quill Kilns");
    expect(line("Quill Kilns", "Potter")).toMatchObject({ sources: 2, ticked: true });
  });

  it("counts a tailored copy for its original", () => {
    const a = paper("The original resume"), b = paper("The original resume, tailored for a pottery");
    write(home, (db) => {
      const hash = (link: string) => (db.prepare("SELECT hash FROM documents WHERE id = ?").get(Number(link.split("/")[1])) as { hash: string }).hash;
      setMeta(db, `gigradar-copy:${hash(b)}`, hash(a));
    });
    role(a, "Potter", "Quill Kilns"); role(b, "Potter", "Quill Kilns");
    expect(line("Quill Kilns", "Potter").sources).toBe(1);
  });

  it("counts every LinkedIn export as one", () => {
    role(paper("LinkedIn export: Positions.csv\nPotter 2019"), "Potter", "Quill Kilns"); role(paper("LinkedIn export: Positions.csv\nPotter 2020"), "Potter", "Quill Kilns");
    expect(line("Quill Kilns", "Potter").sources).toBe(1);
  });

  it("does not leak cached document families across different twins with identical document ids", () => {
    // Updated for rt-62: reader().identityOf moved to src/distinct-sources.ts (sourceKeyOf / familiesOf).
    const other = fresh();
    const doc1 = addDocument(home, { name: "one.txt", text: "First twin document words" }, { now: NOW }).link;
    const doc2 = addDocument(other, { name: "two.txt", text: "Second twin completely different words" }, { now: NOW }).link;
    const doc3 = addDocument(other, { name: "three.txt", text: "Second twin completely different words\n\n" }, { now: NOW }).link;
    expect(doc1).toBe(doc2);
    const db1 = openTwin(home), db2 = openTwin(other);
    try {
      const k1 = sourceKeyOf(db1);
      const k2 = sourceKeyOf(db2);
      expect(k2(doc2)).toBe(k2(doc3));
      expect(k1(doc1)).not.toBe(k1(doc3));
    } finally {
      db1.close();
      db2.close();
    }
  });
});

describe("dates and stays", () => {
  it("gives each date its own count of distinct sources, the most first", () => {
    for (const from of ["2018", "2019", "2019"]) role(paper(), "Potter", "Quill Kilns", from);
    expect(line("Quill Kilns", "Potter").from).toEqual([{ at: "2019", sources: 2 }, { at: "2018", sources: 1 }]);
  });

  it("takes 2019 and 2019-03 for one date, the exact one", () => {
    role(paper(), "Potter", "Quill Kilns", "2019"); role(paper(), "Potter", "Quill Kilns", "2019-03");
    expect(line("Quill Kilns", "Potter").from).toEqual([{ at: "2019-03", sources: 2 }]);
  });

  it("makes two lines of two stays with one title, and one of stays that overlap", () => {
    role(paper(), "Potter", "Quill Kilns", "2010", "2012"); role(paper(), "Potter", "Quill Kilns", "2016", "2018"); role(paper(), "Potter", "Quill Kilns", "2011", "2012-06");
    const stays = lines("Quill Kilns", "Potter");
    expect(stays.map((one) => one.ids.length).sort()).toEqual([1, 2]);
    // An end that is not known never makes a second stay.
    role(paper(), "Smith", "Quill Kilns", "2010", "2012"); role(paper(), "Smith", "Quill Kilns", "2016");
    expect(lines("Quill Kilns", "Smith")).toHaveLength(1);
    const [a, b] = answer(...stays.map((one) => ({ key: one.key, yes: true, from: one.from[0]!.at, to: one.to[0]!.at })));
    expect([a!.state, b!.state]).toEqual(["saved", "saved"]);
    expect(a!.fact).not.toBe(b!.fact);
  });

  it("puts a mention with one date to the stay it fits, and asks when it fits none", () => {
    role(paper(), "Potter", "Quill Kilns", "2010", "2012"); role(paper(), "Potter", "Quill Kilns", "2016", "2018");
    role(paper(), "Potter", "Quill Kilns", "2016-02"); role(paper(), "Potter", "Quill Kilns");  role(paper(), "Potter", "Quill Kilns", "2014");
    const all = lines("Quill Kilns", "Potter");
    expect(all.find((one) => one.from.some((date) => date.at === "2016-02"))).toMatchObject({ sources: 2, unplaced: false });
    const loose = all.find((one) => one.unplaced)!;
    expect(loose).toMatchObject({ sources: 2, ticked: false });
    expect(answer({ key: loose.key, yes: true })).toMatchObject([{ state: "conflict" }]);
    expect(waiting()).toHaveLength(5);
  });

  it("asks for a choice when the sources disagree, and takes a date the owner typed", () => {
    role(paper(), "Potter", "Quill Kilns", "2018", "2021"); role(paper(), "Potter", "Quill Kilns", "2019", "2021");
    const { key } = line("Quill Kilns", "Potter");
    expect(answer({ key, yes: true })).toMatchObject([{ state: "conflict" }]);
    expect(answer({ key, yes: true, from: "2022" })).toMatchObject([{ state: "conflict" }]);
    const { fact } = saved({ key, yes: true, from: "2017-05", to: null });
    expect(node(fact!)).toMatchObject({ valid_from: "2017-05", valid_to: null, confirmation_state: "owner_confirmed" });
    expect(waiting()).toEqual([]);
  });
});

describe("the owner's yes", () => {
  it("puts every suggestion onto one fact with the chosen dates, and no other date changes them", () => {
    const from = ["2018", "2019", "2019", "2020"], sources = from.map(() => paper());
    from.forEach((date, at) => role(sources[at]!, "Potter", "Quill Kilns", date, "2024"));
    const before = rows();
    const { fact, takeBack: back } = saved({ key: line("Quill Kilns", "Potter").key, yes: true, from: "2019" });
    expect(node(fact!)).toMatchObject({ name: "Potter", valid_from: "2019", valid_to: "2024", confirmation_state: "owner_confirmed" });
    const evidence = read((db) => db.prepare("SELECT source FROM career_evidence WHERE target = ?").all(`node:${fact}`)) as Array<{ source: string }>;
    expect(evidence.map((one) => one.source)).toEqual(expect.arrayContaining(sources));
    expect(read((db) => db.prepare("SELECT count(*) AS n FROM career_nodes WHERE kind = 'role' AND name = 'Potter'").get())).toEqual({ n: 1 });
    for (const id of back!) takeBack(home, id);
    expect(rows()).toEqual(before);
  });

  it("says yes to what GigRadar marked, with and without suggestions and new dates, and takes it back whole", () => {
    const employer = marked("employer", "Quill Kilns", { source: paper() });
    const potter = marked("role", "Potter", { employer, from: "2019", source: paper() }), smith = marked("role", "Smith", { employer, from: "2015", source: paper() });
    role(paper(), "Potter", "Quill Kilns", "2019-03");
    expect(line("Quill Kilns", "Potter")).toMatchObject({ sources: 2, ticked: true, fact: { id: potter, confirmed: false }, from: [{ at: "2019-03", sources: 2 }] });
    const before = rows();
    const given = answer(
      { key: line("Quill Kilns", "Quill Kilns").key, yes: true },
      { key: line("Quill Kilns", "Potter").key, yes: true, from: "2019-03" },
      { key: line("Quill Kilns", "Smith").key, yes: true, from: "2016" },
    );
    expect(given.map((one) => [one.state, one.fact])).toEqual([["saved", employer], ["saved", potter], ["saved", smith]]);
    expect(node(potter)).toMatchObject({ valid_from: "2019-03", confirmation_state: "owner_confirmed" });
    expect(node(smith)).toMatchObject({ valid_from: "2016", confirmation_state: "owner_confirmed" });
    expect(cards()).toEqual([]);
    for (const one of [...given].reverse()) for (const id of one.takeBack!) takeBack(home, id);
    expect(rows()).toEqual(before);
  });

  it("adds a source to a fact the owner confirmed, and leaves its dates", () => {
    role(paper(), "Potter", "Quill Kilns", "2019", "2021");
    const { fact } = saved({ key: line("Quill Kilns", "Potter").key, yes: true });
    role(paper(), "Potter", "Quill Kilns", "2018", "2021");
    const again = line("Quill Kilns", "Potter");
    expect(again).toMatchObject({ fact: { id: fact, confirmed: true }, sources: 2 });
    const before = rows(), given = saved({ key: again.key, yes: true });
    expect(given.fact).toBe(fact);
    expect(node(fact!)).toMatchObject({ valid_from: "2019", valid_to: "2021" });
    for (const id of given.takeBack!) takeBack(home, id);
    expect(rows()).toEqual(before);
  });

  it("does not take a job on file without an employer for this one, unless it says so", () => {
    const loose = marked("role", "Potter", { from: "2001" });
    write(home, (db) => { db.prepare("UPDATE career_nodes SET confirmation_state = 'owner_confirmed' WHERE id = ?").run(loose); });
    role(paper(), "Potter", "Quill Kilns");
    expect(line("Quill Kilns", "Potter").fact).toBeNull();
    const before = rows(), given = saved({ key: line("Quill Kilns", "Potter").key, yes: true });
    expect(given.fact).not.toBe(loose);
    for (const id of given.takeBack!) takeBack(home, id);
    expect(rows()).toEqual(before);
  });

  it("does not make a second fact when the owner types the dates of one on file", () => {
    role(paper(), "Potter", "Quill Kilns", "2010", "2012"); saved({ key: line("Quill Kilns", "Potter").key, yes: true });
    role(paper(), "Potter", "Quill Kilns", "2016", "2018");
    const { key } = line("Quill Kilns", "Potter"), before = rows();
    expect(answer({ key, yes: true, from: "2010", to: "2012" })).toMatchObject([{ state: "conflict" }]);
    expect(rows()).toEqual(before);
  });

  it("counts only for the lines that were named; the others stay waiting", () => {
    const a = paper();
    role(a, "Potter", "Quill Kilns"); role(a, "Smith", "Quill Kilns"); say(a, { kind: "project", name: "Kiln move", employer: "Quill Kilns" });
    saved({ key: line("Quill Kilns", "Potter").key, yes: true });
    expect(waiting().map((one) => one.change.name).sort()).toEqual(["Kiln move", "Smith"]);
    expect(lines("Quill Kilns").map((one) => one.name)).toEqual(["Quill Kilns", "Smith", "Kiln move"]);
    // Nobody said no: another paper that names it is another source.
    role(paper(), "Smith", "Quill Kilns");
    expect(line("Quill Kilns", "Smith").sources).toBe(2);
  });
});

describe("the owner's no", () => {
  it("holds when another file says it again, whatever its dates for that stay", () => {
    role(paper(), "Potter", "Quill Kilns", "2010", "2012");
    saved({ key: line("Quill Kilns", "Potter").key, yes: false });
    expect(role(paper(), "Potter", "Quill Kilns", "2010", "2012")).toBe("seen");
    expect(role(paper(), "Potter", "QUILL KILNS", "2011")).toBe("seen");
    expect(role(paper(), "Potter", "Quill Kilns")).toBe("seen");
    expect(cards()).toEqual([]);
    // Another employer, and another stay, were never refused.
    expect(role(paper(), "Potter", "Bramble Works", "2010", "2012")).toBe("added");
    expect(role(paper(), "Potter", "Quill Kilns", "2016", "2018")).toBe("added");
    expect(role(paper(), "Potter", "Quill Kilns", "2016")).toBe("added");
  });

  it("withdraws a fact that waited, and keeps one the owner confirmed", () => {
    const employer = marked("employer", "Quill Kilns"), potter = marked("role", "Potter", { employer, from: "2019" });
    saved({ key: line("Quill Kilns", "Potter").key, yes: false });
    expect(node(potter).invalidated_at).not.toBeNull();
    expect(role(paper(), "Potter", "Quill Kilns", "2019")).toBe("seen");
    role(paper(), "Smith", "Quill Kilns", "2010", "2012");
    const { fact } = saved({ key: line("Quill Kilns", "Smith").key, yes: true });
    role(paper(), "Smith", "Quill Kilns", "2011", "2012");
    saved({ key: line("Quill Kilns", "Smith").key, yes: false });
    expect(node(fact!)).toMatchObject({ invalidated_at: null, confirmation_state: "owner_confirmed" });
  });
});

describe("what stands against a line, and what is held", () => {
  it("marks a line that something denies, and starts it without a tick", () => {
    role(paper(), "Potter", "Quill Kilns"); role(paper(), "Potter", "Quill Kilns");
    suggest(home, { source: paper("I was never a potter."), change: { do: "evidence", kind: "role", name: "Potter", stance: "denies" }, passage: "I was never a potter" }, { now: NOW });
    const against = line("Quill Kilns", "Potter");
    expect(against).toMatchObject({ against: true, ticked: false, sources: 2 });
    expect(against.places.filter((place) => place.against).map((place) => place.passage)).toEqual(["I was never a potter"]);
  });

  it("leaves out what a held recording says, until it is let in", () => {
    const talk = addTranscript(home, { name: "call.txt", text: "Marlo Quill: I was Potter at Quill Kilns.\nAda Orr: Good.", date: "2026-01-02" }, { now: NOW });
    const link = (talk as { link: string }).link, id = Number(link.split("/")[1]);
    expect(role(`${link}#turn=0`, "Potter", "Quill Kilns")).toBe("added");
    expect(line("Quill Kilns", "Potter")).toMatchObject({ sources: 1 });
    holdRecording(home, id);
    expect(cards()).toEqual([]);
    role(paper(), "Potter", "Quill Kilns");
    expect(line("Quill Kilns", "Potter")).toMatchObject({ sources: 1 });
    expect(JSON.stringify(cards())).not.toContain(link);
    releaseRecording(home, id);
    expect(line("Quill Kilns", "Potter").sources).toBe(2);
  });
});

describe("answers one by one", () => {
  it("stores nothing for a line that changed since it was shown, and keeps the others", () => {
    role(paper(), "Potter", "Quill Kilns"); role(paper(), "Smith", "Quill Kilns");
    const potter = line("Quill Kilns", "Potter").key, smith = line("Quill Kilns", "Smith").key;
    role(paper(), "Potter", "Quill Kilns");
    expect(answer({ key: potter, yes: true }, { key: smith, yes: true }).map((one) => one.state)).toEqual(["changed", "saved"]);
    expect(line("Quill Kilns", "Potter").ids).toHaveLength(2);
  });

  it("keeps every answer so far when it stops halfway", () => {
    for (const name of ["Potter", "Smith", "Weaver"]) role(paper(), name, "Quill Kilns");
    const keys = lines("Quill Kilns").map((one) => one.key);
    // Stops as the third line is about to be written.
    let count = 0;
    const given = keys.map((key) => ({ key, get yes(): boolean { if (++count === 3) throw new Error("the app closed"); return true; } }));
    expect(() => answerCard(home, { lines: given })).toThrow("the app closed");
    expect(lines("Quill Kilns").filter((one) => one.kind !== "employer")).toHaveLength(1);
    expect(waiting()).toHaveLength(1);
  });

  it("lets one of two answers win", () => {
    role(paper(), "Potter", "Quill Kilns");
    const { key } = line("Quill Kilns", "Potter");
    expect([answer({ key, yes: true })[0]!.state, answer({ key, yes: false })[0]!.state]).toEqual(["saved", "changed"]);
    expect(() => answer({ key, yes: true }, { key, yes: false })).toThrow(DecisionError);
  });

  it("does not lose to an answer given on Waiting", () => {
    role(paper(), "Potter", "Quill Kilns");
    const { key, ids } = line("Quill Kilns", "Potter");
    accept(home, ids);
    expect(answer({ key, yes: false })).toMatchObject([{ state: "changed" }]);
  });

  it("is refused on a mirror", () => {
    home = path.join(root, "mirror");
    makeDemo({ home, mode: "mirror" });
    expect(() => answer({ key: "0".repeat(32), yes: true })).toThrow(MirrorError);
  });
});

describe("many", () => {
  it("gives the first cards of 6,000 suggestions in under a second, and answers a line of hundreds", () => {
    const docs = Array.from({ length: 240 }, () => paper());
    write(home, (db) => {
      const add = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, ?, ?, ?)");
      for (let n = 0; n < 6000; n++) {
        const change = { do: "fact", kind: n % 3 ? "role" : "project", name: n % 10 ? `Work ${Math.floor(n / 240)}` : "Potter", employer: `Firm ${n % 10}`, from: String(2000 + (n % 4)) };
        add.run(`${docs[n % 240]}#line=${n}`, JSON.stringify(change), `Words ${n}`, `made-up-${n}`, NOW);
      }
    });
    const began = performance.now(), first = read((db) => careerCards(db));
    expect(performance.now() - began).toBeLessThan(1000);
    expect(first.cards).toHaveLength(3);
    const biggest = first.cards[0]!.lines.reduce((a, b) => (b.ids.length > a.ids.length ? b : a)), left = waiting().length;
    const at = performance.now();
    saved({ key: biggest.key, yes: true, from: biggest.from[0]!.at });
    if (process.env.CAREER_TIMES) console.log({ first: at - began, lines: biggest.ids.length, answer: performance.now() - at });
    expect(biggest.ids.length).toBeGreaterThan(300);
    expect(waiting()).toHaveLength(left - biggest.ids.length);
    // A card of tens of lines, in one go.
    const whole = first.cards[1]!.lines, start = performance.now();
    expect(answer(...whole.map((one) => ({ key: one.key, yes: true, from: one.from[0]!.at }))).every((one) => one.state === "saved")).toBe(true);
    if (process.env.CAREER_TIMES) console.log({ lines: whole.length, answers: performance.now() - start });
  }, 120_000); // hundreds of commits: a busy disk makes it slow; the one-second limit above is on the read
});

describe("/api/career-cards", () => {
  let server: AppServer | undefined;
  afterEach(async () => { await server?.close(); server = undefined; });
  const call = (method: string, where: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> => new Promise((resolve, reject) => {
    const sent = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: "127.0.0.1", port: server!.port, method, path: where, headers: { ...(sent ? { origin: `http://127.0.0.1:${server!.port}`, "content-type": "application/json" } : {}), ...headers } }, (res) => {
      let text = ""; res.on("data", (part) => { text += part; }); res.on("end", () => resolve({ status: res.statusCode!, json: text ? JSON.parse(text) : null }));
    });
    req.on("error", reject); req.end(sent);
  });
  async function start(): Promise<Record<string, string>> {
    const session = new Session();
    server = await startServer({ home, session });
    return { authorization: `Bearer ${(await call("POST", "/api/start", { code: session.pageCode })).json.key}` };
  }

  it("gives cards and takes answers; a line that changed is 409 and says which", async () => {
    role(paper(), "Potter", "Quill Kilns"); role(paper(), "Smith", "Quill Kilns");
    const key = await start();
    const got = await call("GET", "/api/career-cards", undefined, key);
    expect(got).toMatchObject({ status: 200, json: { cards: [{ employer: "Quill Kilns" }], more: false } });
    const next = await call("POST", "/api/career-cards/next", { seen: got.json.cards[0].seen }, key);
    expect(next).toMatchObject({ status: 200, json: { cards: [], more: false } });
    const [a, b] = got.json.cards[0].lines;
    expect(await call("POST", "/api/career-cards", { lines: [{ key: a.key, yes: true }] }, key)).toMatchObject({ status: 200, json: { lines: [{ state: "saved" }] } });
    expect(await call("POST", "/api/career-cards", { lines: [{ key: a.key, yes: true }, { key: b.key, yes: false }] }, key)).toMatchObject({ status: 409, json: { error: { code: "changed" }, lines: [{ state: "changed" }, { state: "saved" }] } });
  });

  it("refuses strangers, anything but an answer, years before 1000, and a large body", async () => {
    const key = await start(), line = { key: "0".repeat(32), yes: true };
    expect((await call("GET", "/api/career-cards")).status).toBe(401);
    expect((await call("POST", "/api/career-cards", { lines: [line] })).status).toBe(401);
    expect((await call("POST", "/api/career-cards/next", { seen: [] })).status).toBe(401);
    expect((await call("POST", "/api/career-cards", { lines: [line] }, { ...key, origin: "https://evil.example" })).status).toBe(403);
    expect((await call("POST", "/api/career-cards/next", { seen: [] }, { ...key, origin: "https://evil.example" })).status).toBe(403);
    for (const bad of [{}, { lines: [] }, { lines: [line], all: true }, { lines: [{ ...line, ids: [1] }] }, { lines: [{ ...line, from: "2019-13" }] }, { lines: [{ ...line, from: "0000" }] }, { lines: [{ ...line, from: "0999" }] }, { lines: [{ ...line, yes: "true" }] }, { lines: [line, line] }]) expect((await call("POST", "/api/career-cards", bad, key)).status).toBe(400);
    for (const bad of [{ seen: "a" }, { seen: [""] }, { seen: Array.from({ length: 301 }, (_, i) => `k${i}`) }, { seen: [], extra: 1 }]) expect((await call("POST", "/api/career-cards/next", bad, key)).status).toBe(400);
    expect((await call("POST", "/api/career-cards", { lines: [line], more: "x".repeat(20_000) }, key)).status).toBe(413);
    for (const query of ["after=x", "limit=9"]) expect((await call("GET", `/api/career-cards?${query}`, undefined, key)).status).toBe(400);
    expect((await call("DELETE", "/api/career-cards", undefined, key)).status).toBeGreaterThanOrEqual(400);
    expect((await call("GET", "/api/career-cards/next", undefined, key)).status).toBe(404);
  });

  it("is refused on a mirror, both ways", async () => {
    home = path.join(root, "mirror");
    makeDemo({ home, mode: "mirror" });
    const key = await start();
    expect(await call("GET", "/api/career-cards", undefined, key)).toMatchObject({ status: 409, json: { error: { code: "mirror" } } });
    expect(await call("POST", "/api/career-cards/next", { seen: [] }, key)).toMatchObject({ status: 409, json: { error: { code: "mirror" } } });
    expect(await call("POST", "/api/career-cards", { lines: [{ key: "0".repeat(32), yes: true }] }, key)).toMatchObject({ status: 409, json: { error: { code: "mirror" } } });
  });
});

describe("review fixes (withdrawn, held recordings, LinkedIn, spanning dates)", () => {
  it("never resurrects a withdrawn fact (with or without employer) when saying yes to a fact: null line", () => {
    const d0 = paper(), d1 = paper();
    const withdrawnId = write(home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Quill Kilns", confirmationState: "owner_confirmed" }, { db, now: "2026-01-01T00:00:00Z" });
      const node = upsertCareerNode({ kind: "role", name: "Potter", validFrom: "2019", validTo: "2021", confirmationState: "proposed" }, { db, now: "2026-01-01T00:00:00Z" });
      linkCareerNodes({ fromId: node.id, toId: emp.id, relation: "role_at", confirmationState: "owner_confirmed" }, { db, now: "2026-01-01T00:00:00Z" });
      addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: d0, passage: "Potter, on file", ownerConfirmed: false }, { db, now: "2026-01-01T00:00:00Z" });
      return node.id;
    });
    role(d1, "Potter", "Quill Kilns", "2019", "2021");
    sayNoToFact(home, withdrawnId);
    const shownLine = line("Quill Kilns", "Potter");
    expect(shownLine.fact).toBeNull();
    const res = saved({ key: shownLine.key, yes: true });
    expect(res.fact).not.toBe(withdrawnId);
    const oldRow = read((db) => db.prepare("SELECT invalidated_at FROM career_nodes WHERE id = ?").get(withdrawnId) as { invalidated_at: string | null });
    expect(oldRow.invalidated_at).not.toBeNull();

    // Also when the withdrawn fact had no employer:
    home = fresh();
    const d2 = paper(), d3 = paper();
    const noEmpId = write(home, (db) => {
      const node = upsertCareerNode({ kind: "role", name: "Potter", validFrom: "2019", validTo: "2021", confirmationState: "proposed" }, { db, now: "2026-01-01T00:00:00Z" });
      addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: d2, passage: "Potter, no employer", ownerConfirmed: false }, { db, now: "2026-01-01T00:00:00Z" });
      return node.id;
    });
    role(d3, "Potter", "Quill Kilns", "2019", "2021");
    sayNoToFact(home, noEmpId);
    const res2 = saved({ key: line("Quill Kilns", "Potter").key, yes: true });
    expect(res2.fact).not.toBe(noEmpId);
    const oldNoEmp = read((db) => db.prepare("SELECT invalidated_at FROM career_nodes WHERE id = ?").get(noEmpId) as { invalidated_at: string | null });
    expect(oldNoEmp.invalidated_at).not.toBeNull();
  });

  it("drops held recording sources (sosia:recording and episode:circleback), invalidates old key (409), and never confirms held evidence", () => {
    const doc = paper("Potter at Quill Kilns");
    const recId = write(home, (db) => {
      const res = db.prepare("INSERT INTO episodes (source, external_id, title, body, content_hash, occurred_at, ingested_at, updated_at, metadata) VALUES ('circleback', 'cb-secret', 'Private chat', 'I was a Potter at Quill Kilns', 'hash-cb-secret', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '{}')").run();
      const id = Number(res.lastInsertRowid);
      db.prepare("INSERT INTO passages (recording_id, seq, speaker, text, own) VALUES (?, 0, 'Robin Vale', 'I was a Potter at Quill Kilns', 1)").run(id);
      return id;
    });
    // Multi-source suggestion combining doc + recording
    suggest(home, { change: { do: "fact", kind: "role", name: "Potter", employer: "Quill Kilns" }, source: `${doc}#line=1`, passage: "Potter at Quill Kilns", program: "gigradar" });
    write(home, (db) => {
      const row = db.prepare("SELECT id FROM suggestions ORDER BY id DESC LIMIT 1").get() as { id: number };
      const change = { do: "fact", kind: "role", name: "Potter", employer: "Quill Kilns" };
      const sources = JSON.stringify([
        { source: `${doc}#line=1`, passage: "Potter at Quill Kilns", change },
        { source: `sosia:recording/${recId}#turn=0`, passage: "I was a Potter at Quill Kilns", change },
      ]);
      db.prepare("UPDATE suggestions SET sources = ? WHERE id = ?").run(sources, row.id);
    });
    const before = line("Quill Kilns", "Potter");
    expect(before.sources).toBe(2);
    expect(before.ticked).toBe(true);

    holdRecording(home, recId);
    // Old key is now stale (changed)
    expect(answerCard(home, { lines: [{ key: before.key, yes: true }] }).lines[0]).toMatchObject({ state: "changed" });
    const after = line("Quill Kilns", "Potter");
    expect(after.sources).toBe(1);
    expect(after.ticked).toBe(true);
    const res = saved({ key: after.key, yes: true });
    const ev = read((db) => db.prepare("SELECT source FROM career_evidence WHERE target = ?").all(`node:${res.fact}`) as Array<{ source: string }>);
    expect(ev.some((e) => e.source.includes(`recording/${recId}`))).toBe(false);

    // Circleback episode source pointing to a held recording is left out completely
    suggest(home, { change: { do: "fact", kind: "role", name: "Baker", employer: "Quill Kilns" }, source: "episode:circleback:cb-secret", passage: "Baker at Quill Kilns" });
    expect(read((db) => careerCards(db)).cards.flatMap((one) => one.lines).filter((one) => one.kind !== "employer")).toEqual([]);
  });

  it("counts LinkedIn profile evidence on file and a LinkedIn export document as one source", () => {
    write(home, (db) => {
      const emp = upsertCareerNode({ kind: "employer", name: "Quill Kilns", confirmationState: "proposed" }, { db, now: "2026-01-01T00:00:00Z" });
      const node = upsertCareerNode({ kind: "role", name: "Potter", confirmationState: "proposed" }, { db, now: "2026-01-01T00:00:00Z" });
      linkCareerNodes({ fromId: node.id, toId: emp.id, relation: "role_at", confirmationState: "proposed" }, { db, now: "2026-01-01T00:00:00Z" });
      addCareerEvidence({ nodeId: node.id }, { sourceKind: "linkedin", source: "profile", passage: "Potter at Quill Kilns", ownerConfirmed: false }, { db, now: "2026-01-01T00:00:00Z" });
    });
    const liDoc = paper("LinkedIn export: Positions.csv\nPotter, Quill Kilns", "Positions.csv");
    role(`${liDoc}#line=2`, "Potter", "Quill Kilns");
    expect(line("Quill Kilns", "Potter")).toMatchObject({ sources: 1, ticked: true });
  });

  it("keeps a spanning range separate and unticked instead of merging two separate stays", () => {
    role(paper(), "Potter", "Quill Kilns", "2010", "2012");
    role(paper(), "Potter", "Quill Kilns", "2010", "2018");
    role(paper(), "Potter", "Quill Kilns", "2016", "2018");
    const lines = read((db) => careerCards(db)).cards[0]!.lines;
    expect(lines).toHaveLength(3);
    const unplaced = lines.filter((l) => l.unplaced);
    expect(unplaced).toHaveLength(1);
    expect(unplaced[0]!.ticked).toBe(false);
    expect(unplaced[0]!.from.map((d) => d.at)).toEqual(["2010"]);
    expect(unplaced[0]!.to.map((d) => d.at)).toEqual(["2018"]);
  });
});

describe("second review: one question about held recordings, and separate stays", () => {
  /** A recording in the twin that nobody marked as held: its own title or its missing words hold it. */
  const recorded = (source: string, externalId: string, title: string, body: string): number => write(home, (db) => Number(db.prepare(
    "INSERT INTO episodes (source, external_id, title, body, content_hash, occurred_at, ingested_at, updated_at, metadata) VALUES (?, ?, ?, ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '{}')",
  ).run(source, externalId, title, body, `hash-${externalId}`).lastInsertRowid));
  /** One suggestion that a paper and a recording both say. */
  const saidByBoth = (second: string): number => {
    const doc = paper("Potter at Quill Kilns");
    const change = { do: "fact", kind: "role", name: "Potter", employer: "Quill Kilns" } as const;
    suggest(home, { change, source: `${doc}#line=1`, passage: "Potter at Quill Kilns", program: "gigradar" });
    return write(home, (db) => {
      const { id } = db.prepare("SELECT id FROM suggestions ORDER BY id DESC LIMIT 1").get() as { id: number };
      db.prepare("UPDATE suggestions SET sources = ? WHERE id = ?").run(JSON.stringify([{ source: `${doc}#line=1`, passage: "Potter at Quill Kilns", change }, { source: second, passage: "I was a Potter at Quill Kilns", change }]), id);
      return id;
    });
  };
  const talk = "# Talk\n\n## Transcript\n\n- [0:05] **Robin Vale:** I was a Potter at Quill Kilns.\n";
  const evidence = (fact: number) => read((db) => (db.prepare("SELECT source FROM career_evidence WHERE target = ? ORDER BY id").all(`node:${fact}`) as Array<{ source: string }>).map((row) => row.source));
  const unmarked: Array<[string, () => string]> = [
    ["an unchecked source with a private title", () => `sosia:recording/${recorded("zoom", "z-1", "Therapist session", talk)}#turn=0`],
    ["a recording without a transcript", () => { recorded("circleback", "cb-empty", "Studio call", ""); return "episode:circleback:cb-empty"; }],
  ];
  for (const [what, make] of unmarked) {
    it(`never takes in ${what}: a card's yes`, () => {
      const second = make();
      saidByBoth(second);
      const shown = line("Quill Kilns", "Potter");
      expect(shown).toMatchObject({ sources: 1, ticked: true });
      const { fact } = saved({ key: shown.key, yes: true });
      expect(evidence(fact!)).not.toContain(second);
      expect(evidence(fact!).some((source) => source.startsWith("sosia:document/"))).toBe(true);
    });
    it(`never takes in ${what}: a yes on Waiting`, () => {
      const second = make(), id = saidByBoth(second);
      const [yes] = accept(home, [id], { now: NOW });
      const fact = Number(yes!.link.split("/")[1]);
      expect(evidence(fact)).not.toContain(second);
      expect(evidence(fact).some((source) => source.startsWith("sosia:document/"))).toBe(true);
    });
  }

  it("asks again for every line whether a recording is held", () => {
    const { link } = addTranscript(home, { name: "talk.txt", text: "Marlo Quill: I was a Smith at Quill Kilns for years.\nAda Orr: Good.", date: "2026-01-02" }, { now: NOW }) as { link: string };
    const id = Number(link.split("/")[1]);
    role(paper(), "Potter", "Quill Kilns");
    suggest(home, { source: `${link}#turn=0`, change: { do: "fact", kind: "role", name: "Smith", employer: "Quill Kilns" }, passage: "I was a Smith at Quill Kilns" }, { now: NOW });
    const potter = line("Quill Kilns", "Potter"), smith = line("Quill Kilns", "Smith");
    const given: LineAnswer[] = [{ key: potter.key, yes: true }, { key: smith.key, yes: true }];
    // Somebody holds the recording after the first line was saved: the second answer is looked at twice, first for doubles.
    let looked = 0;
    const second = given[1]!;
    Object.defineProperty(given, 1, { get: () => { if (++looked === 2) holdRecording(home, id); return second; } });
    const [one, two] = answerCard(home, { lines: given }, { now: NOW }).lines;
    expect(one).toMatchObject({ state: "saved" });
    expect(two).toMatchObject({ state: "changed" });
    expect(read((db) => db.prepare("SELECT count(*) AS n FROM career_nodes WHERE kind = 'role' AND name = 'Smith' AND confirmation_state = 'owner_confirmed'").get())).toEqual({ n: 0 });
  });

  const orders = <T>(all: readonly T[]): T[][] => (all.length < 2 ? [[...all]] : all.flatMap((one, at) => orders([...all.slice(0, at), ...all.slice(at + 1)]).map((rest) => [one, ...rest])));
  type Stay = [string, string];
  const bridged: Array<[string, Stay[], Stay[]]> = [
    ["shorter than one of them", [["2010", "2012"], ["2014", "2020"]], [["2011", "2015"]]],
    ["shorter than both", [["2010", "2014"], ["2016", "2020"]], [["2014", "2016"]]],
    ["longer than both", [["2010", "2012"], ["2016", "2018"]], [["2010", "2018"]]],
    ["and three stays", [["2008", "2009"], ["2011", "2013"], ["2015", "2017"]], [["2009", "2015"]]],
  ];
  for (const [what, apart, between] of bridged) {
    it(`never joins two stays through a range ${what}, whatever comes first`, () => {
      for (const order of orders([...apart, ...between])) {
        home = fresh();
        for (const [from, to] of order) role(paper(), "Potter", "Quill Kilns", from, to);
        const found = lines("Quill Kilns", "Potter").map((one) => ({ from: one.from.map((date) => date.at), to: one.to.map((date) => date.at), unplaced: one.unplaced, ticked: one.ticked }));
        expect(found).toHaveLength(apart.length + between.length);
        for (const [from, to] of apart) expect(found).toContainEqual({ from: [from], to: [to], unplaced: false, ticked: true });
        for (const [from, to] of between) expect(found).toContainEqual({ from: [from], to: [to], unplaced: true, ticked: false });
      }
    });
  }

  it("does not let a fact on file that spans two stays join them, and still puts one stay on the fact it fits", () => {
    const employer = marked("employer", "Quill Kilns");
    marked("role", "Potter", { employer, from: "2010", to: "2020", source: paper() });
    role(paper(), "Potter", "Quill Kilns", "2010", "2012"); role(paper(), "Potter", "Quill Kilns", "2015", "2020");
    expect(lines("Quill Kilns", "Potter").map((one) => [one.fact !== null, one.ids.length]).sort()).toEqual([[false, 1], [false, 1], [true, 0]]);
    marked("role", "Smith", { employer, from: "2010", to: "2012", source: paper() });
    role(paper(), "Smith", "Quill Kilns", "2011", "2012"); role(paper(), "Smith", "Quill Kilns", "2010-03", "2012");
    expect(lines("Quill Kilns", "Smith")).toMatchObject([{ sources: 3, unplaced: false }]);
  });
});

describe("third review: many ranges, and mentions with half a date", () => {
  type When = [string | null, string | null];
  /** Waiting suggestions put in at once, each from a source of its own; gives the dates each id was made with. */
  const put = (db: DatabaseSync, all: readonly When[]): Map<number, string> => {
    db.exec("DELETE FROM suggestions");
    const add = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, 'Potter at Quill Kilns', ?, ?)");
    return new Map(all.map(([from, to], at) => [Number(add.run(`letter-${at}`, JSON.stringify({ do: "fact", kind: "role", name: "Potter", employer: "Quill Kilns", ...(from ? { from } : {}), ...(to ? { to } : {}) }), `when-${at}`, NOW).lastInsertRowid), `${from}..${to}`]));
  };
  const said = (all: readonly When[]): void => { write(home, (db) => { put(db, all); }); };
  /** The lines as sets of dates, so the order things were read in does not show. */
  const placed = (db: DatabaseSync, all: readonly When[]): string[] => {
    const when = put(db, all);
    return careerCards(db).cards.flatMap((one) => one.lines).map((one) => `${one.unplaced ? "?" : ""}${one.ids.map((id) => when.get(id)).sort().join(" + ")}`).sort();
  };
  const day = (start: number, add: number): string => new Date(Date.UTC(start, 0, 1 + add)).toISOString().slice(0, 10);

  it("reads 2,000 ranges that all overlap in seconds", () => {
    said(Array.from({ length: 2000 }, (_, i): When => [day(2010, i), day(2016, i)]));
    const start = performance.now(), found = lines("Quill Kilns", "Potter");
    expect(performance.now() - start).toBeLessThan(4000);
    expect(found).toHaveLength(1);
    expect(found[0]!.ids).toHaveLength(2000);
  }, 60_000);

  it("reads 2,000 stays apart, a range over all of them and 2,000 half dates in seconds", () => {
    said([...Array.from({ length: 2000 }, (_, i): When => [day(2000, i * 3), day(2000, i * 3 + 1)]), [day(2000, 0), day(2000, 6000)], ...Array.from({ length: 2000 }, (_, i): When => [day(2000, i * 3), null])]);
    const start = performance.now(), found = lines("Quill Kilns", "Potter");
    expect(performance.now() - start).toBeLessThan(8000);
    expect(found).toHaveLength(2001);
    expect(found.filter((one) => one.unplaced)).toHaveLength(1);
  }, 60_000);

  it("does not let one half date carry another to a stay it shares no day with", () => {
    const stays: When[] = [["2010-01", "2012-05"], ["2012-08", "2015-01"]], march: When = ["2012-03", null], year: When = ["2012", null];
    const want = ["2010-01..2012-05 + 2012-03..null", "2012-08..2015-01 + 2012..null"];
    write(home, (db) => {
      expect(placed(db, [...stays, march, year])).toEqual(want);
      expect(placed(db, [...stays, year, march])).toEqual(want);
    });
  });

  it("gives the same lines whatever was read first, with dates of any precision", () => {
    let seed = 20260701;
    const next = (below: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * below); };
    const some = (year: number): string => { const month = String(1 + next(12)).padStart(2, "0"); return [`${year}`, `${year}-${month}`, `${year}-${month}-${String(1 + next(28)).padStart(2, "0")}`][next(3)]!; };
    const mixed = <T>(all: readonly T[]): T[] => { const left = [...all]; return all.map(() => left.splice(next(left.length), 1)[0]!); };
    // One transaction for all of it: only reading is tried here, not storing.
    write(home, (db) => {
      for (let round = 0; round < 400; round += 1) {
        const all = Array.from({ length: 4 + next(5) }, (): When => {
          const from = 2010 + next(6), to = from + next(3);
          return ([[some(from), some(to)], [some(from), some(to)], [some(from), null], [some(from), null], [null, some(to)], [null, null]] as When[])[next(6)]!;
        });
        const first = placed(db, all);
        expect(first.join(" + ").replaceAll("?", "").split(" + ").sort()).toEqual(all.map(([from, to]) => `${from}..${to}`).sort());
        for (let again = 0; again < 5; again += 1) expect(placed(db, mixed(all)), JSON.stringify(all)).toEqual(first);
      }
    });
  }, 60_000);
});
