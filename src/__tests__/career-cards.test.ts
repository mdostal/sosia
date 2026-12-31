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
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { indexFacts } from "../import-gigradar.ts";
import { openTwin, setMeta, twinDbPath } from "../home.ts";
import { accept, addDocument, addTranscript, DecisionError, holdRecording, listSuggestions, MirrorError, releaseRecording, suggest, takeBack, write, type Change } from "../record.ts";

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-career-"));
  home = path.join(root, "twin");
  makeDemo({ home });
  // The demo's own career would be on the cards too: these tests bring their own.
  write(home, (db) => { db.exec("UPDATE career_nodes SET confirmation_state = 'owner_confirmed' WHERE kind IN ('employer','role','project','outcome'); DELETE FROM suggestions"); });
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
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'find_index%' ORDER BY name").all() as Array<{ name: string }>) all[name] = db.prepare(`SELECT * FROM "${name}" ORDER BY 1, 2`).all().map((row) => ({ ...row }));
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
    expect(cards()).toEqual([]);
  });

  it("gathers employer, role, project and outcome, and leaves out what names no employer", () => {
    const a = paper();
    say(a, { kind: "employer", name: "Quill Kilns" }); role(a, "Potter", "Quill Kilns");
    say(a, { kind: "project", name: "Kiln move", employer: "Quill Kilns" }); say(a, { kind: "outcome", name: "Half the breakage", employer: "Quill Kilns" });
    role(a, "Potter", "QUILL KILNS", "2019"); say(a, { kind: "project", name: "Garden wall" }); say(a, { kind: "skill", name: "Glazing" });
    const quill = card("Quill Kilns");
    expect(quill.lines.map((one) => one.kind)).toEqual(["employer", "role", "project", "outcome"]);
    expect(quill.spellings).toEqual(expect.arrayContaining(["Quill Kilns", "QUILL KILNS"]));
    expect(cards()).toHaveLength(1);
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
    expect(line("Quill Kilns", "Potter").places).toEqual([{ link: `${a}#line=1`, name: "cv-one.txt, line 1", passage: "Potter at Quill Kilns" }]);
  });

  it("puts employers with the most distinct sources first, a few at a time, and goes on where it stopped", () => {
    for (let at = 1; at <= 5; at++) for (let n = 0; n < at; n++) role(paper(), "Potter", `Firm ${at}`);
    const first = read((db) => careerCards(db));
    expect(first.cards.map((one) => [one.employer, one.sources])).toEqual([["Firm 5", 5], ["Firm 4", 4], ["Firm 3", 3]]);
    // The card the cursor names is answered meanwhile.
    saved({ key: first.cards[2]!.lines[0]!.key, yes: false });
    const second = read((db) => careerCards(db, { after: first.next! }));
    expect(second.cards.map((one) => one.employer)).toEqual(["Firm 2", "Firm 1"]);
    expect(second.next).toBeNull();
  });
});

describe("distinct sources", () => {
  it("counts the same resume as .docx and .txt once, and two lines of one document once", () => {
    const text = "Robin Vale\nPotter at Quill Kilns\nSet pots";
    const a = paper(text, "cv.docx"), b = paper(text.replaceAll("\n", "\n\n"), "cv.txt");
    role(`${a}#line=2`, "Potter", "Quill Kilns"); role(`${b}#line=3`, "Potter", "Quill Kilns"); role(`${a}#line=3`, "Potter", "Quill Kilns");
    expect(line("Quill Kilns", "Potter")).toMatchObject({ sources: 1, ticked: false });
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
    expect(lines("Quill Kilns").map((one) => one.name)).toEqual(["Smith", "Kiln move"]);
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
    expect(lines("Quill Kilns")).toHaveLength(1);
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
  }, 30_000);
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
    expect(got).toMatchObject({ status: 200, json: { cards: [{ employer: "Quill Kilns" }], next: null } });
    const [a, b] = got.json.cards[0].lines;
    expect(await call("POST", "/api/career-cards", { lines: [{ key: a.key, yes: true }] }, key)).toMatchObject({ status: 200, json: { lines: [{ state: "saved" }] } });
    expect(await call("POST", "/api/career-cards", { lines: [{ key: a.key, yes: true }, { key: b.key, yes: false }] }, key)).toMatchObject({ status: 409, json: { error: { code: "changed" }, lines: [{ state: "changed" }, { state: "saved" }] } });
  });

  it("refuses strangers, anything but an answer, and a large body", async () => {
    const key = await start(), line = { key: "0".repeat(32), yes: true };
    expect((await call("GET", "/api/career-cards")).status).toBe(401);
    expect((await call("POST", "/api/career-cards", { lines: [line] })).status).toBe(401);
    expect((await call("POST", "/api/career-cards", { lines: [line] }, { ...key, origin: "https://evil.example" })).status).toBe(403);
    for (const bad of [{}, { lines: [] }, { lines: [line], all: true }, { lines: [{ ...line, ids: [1] }] }, { lines: [{ ...line, from: "2019-13" }] }, { lines: [{ ...line, yes: "true" }] }, { lines: [line, line] }]) expect((await call("POST", "/api/career-cards", bad, key)).status).toBe(400);
    expect((await call("POST", "/api/career-cards", { lines: [line], more: "x".repeat(20_000) }, key)).status).toBe(413);
    for (const query of ["after=x", "limit=9", "after=1~a&after=1~b"]) expect((await call("GET", `/api/career-cards?${query}`, undefined, key)).status).toBe(400);
    expect((await call("DELETE", "/api/career-cards", undefined, key)).status).toBeGreaterThanOrEqual(400);
  });

  it("is refused on a mirror, both ways", async () => {
    home = path.join(root, "mirror");
    makeDemo({ home, mode: "mirror" });
    const key = await start();
    expect(await call("GET", "/api/career-cards", undefined, key)).toMatchObject({ status: 409, json: { error: { code: "mirror" } } });
    expect(await call("POST", "/api/career-cards", { lines: [{ key: "0".repeat(32), yes: true }] }, key)).toMatchObject({ status: 409, json: { error: { code: "mirror" } } });
  });
});
