// "One", and then the other fact's source is held again: what the kept fact got from it shows at no outlet, comes back
// exactly when it is let go, and stays where the owner or a free source says the same. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { answerQuestion, conflictsOf, takeBackAnswer } from "../card-questions.ts";
import { careerCards } from "../career-cards.ts";
import { openChoices, pieceSeen } from "../choices.ts";
import { askForOthers, chooseSeen, chooseSourceSeen, seenOf } from "../for-others.ts";
import { forget } from "../forget.ts";
import { addCareerEvidence, type CareerNodeKind, upsertCareerNode, upsertSkillVersion } from "../graph/index.ts";
import { indexEvidence } from "../held.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { joinFacts, undoJoin } from "../join.ts";
import { forModel } from "../model/for-model.ts";
import { addNeighbour, openNeighbours } from "../neighbours.ts";
import { listFacts } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, saySince, sayYesToFact, settleAtStart, suggest, takeBack, write, type Change } from "../record.ts";
import { answerSameName, sameNames, takeBackSameName } from "../same-name.ts";
import { skillsFor } from "../skills.ts";
import { find, named, open, prove, resumeFacts } from "../twin.ts";
import { read, waiting } from "./interview-fixture.ts";

const NOW = "2026-07-01T10:00:00.000Z", LATER = "2026-08-01T10:00:00.000Z", at = { now: NOW }, later = { now: LATER };
/** Only the paper that is held says these. */
const WORD = "quartzfinch77", SECRET = /quartzfinch77|2019-04|2021-11|2023-08|0\.73|architect|expert|2011|"?oak|rake/;

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-again-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Juno Pell"]));
  db.close();
  choose((choices) => { for (const source of ["document", "facts"] as const) chooseSourceSeen(choices, source, "public"); });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function choose<T>(work: (choices: DatabaseSync, db: DatabaseSync) => T): T {
  const choices = openChoices(home);
  try {
    return read(home, (db) => work(choices, db));
  } finally {
    choices.close();
  }
}
const paper = (name: string, text: string): { id: number; doc: string; link: string } => {
  const { id, link } = addDocument(home, { name, text }, at);
  return { id, doc: link, link: `${link}#line=1` };
};
const plant = (source: string, kind: CareerNodeKind, name: string, extra: Record<string, unknown> = {}): number =>
  write(home, (db) => {
    const node = upsertCareerNode({ kind, name, confirmationState: "inferred", ...extra }, { db, now: NOW });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source, passage: `${name}, on that page` }, { db, now: NOW });
    db.exec("DELETE FROM find_index");
    indexFacts(db);
    return node.id;
  });
const COLUMNS = ["summary", "fluency_tier", "last_practiced_at", "confidence", "evidence_refs", "valid_from", "valid_to", "attributes", "updated_at"] as const;
const row = (id: number): Record<(typeof COLUMNS)[number], string | number | null> => read(home, (db) => { const all = db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(id) as Record<string, string | number | null>; return Object.fromEntries(COLUMNS.map((column) => [column, all[column]])) as never; });
const index = (): unknown => read(home, (db) => db.prepare("SELECT text, link FROM find_index ORDER BY link, text").all());
const dump = (): unknown => read(home, (db) => (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'find_index_%' AND name NOT IN ('sqlite_sequence', 'undone', 'joins', 'paper_holds') ORDER BY name").all() as Array<{ name: string }>).map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all().map((one) => JSON.stringify(one)).sort()]));

const ALL = {
  summary: `${WORD} summary`, fluencyTier: "architect", lastPracticedAt: "2023-08", confidence: 0.73, evidenceRefs: [`${WORD} page 3`], validFrom: "2019-04", validTo: "2021-11",
  attributes: { issuer: `${WORD} Board`, credentialId: `${WORD}-9`, url: `https://example.org/${WORD}`, since: "2011", sinceOwn: true, sinceWords: "2011, when the kiln came", otherNames: [`${WORD} work`], tools: ["rake", "scoop"], oven: { fuel: "oak" } },
};
type More = Partial<Extract<Change, { do: "fact" }>>;
const KINDS: Array<[CareerNodeKind, string]> = [["skill", "Ash Glazing"], ["methodology", "Slow Firing"], ["concept", "Heat Work"], ["domain", "Kiln History"], ["client", "Marsh Pottery"], ["employer", "Quill Kilns"], ["project", "Long Shelf"], ["certification", "Harbour Safety"]];

const yesTo = (link: string, change: Change): number => {
  expect(suggest(home, { source: link, change, passage: "name" in change ? change.name : "" }, at)).toBe("added");
  return Number(accept(home, [waiting(home).at(-1)!.id], at)[0]!.link.split("/").at(-1));
};
/** A held fact that says everything, a yes to its name from a free paper, the held paper let go: two of one name. */
const pairOf = (kind: CareerNodeKind, name: string, held: Record<string, unknown> = ALL, more: More = {}) => {
  const secret = paper("held.txt", `${name}, on that page with ${WORD}`), free = paper("free.txt", `${name}, as anybody may read`), other = plant(secret.link, kind, name, held);
  holdPaper(home, secret.id);
  const own = yesTo(free.link, { do: "fact", kind, name, ...more } as Change);
  expect(own).not.toBe(other);
  releasePaper(home, secret.id);
  return { secret, free, own, other };
};

/** Everything anybody is told of these facts, by who tells it. */
/** Named by a count: a random number can hold one of the secret words. */
let readers = 0;
const outlets = (ids: number[], name: string): Record<string, string> => {
  const store = openNeighbours(home), { neighbour } = addNeighbour(store, { name: `Reader ${++readers}`, reads: ["skills"] });
  store.close();
  const links = ids.map((id) => `sosia:fact/${id}`), text = (value: unknown): string => JSON.stringify(value) ?? "";
  return choose((choices, db) => ({
    row: text(db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(ids[0]!)),
    versions: text(db.prepare("SELECT * FROM career_skill_versions WHERE skill_id = ?").all(ids[0]!)),
    "search index": text(db.prepare("SELECT text FROM find_index").all()),
    "a word of it": text(find(db, WORD)),
    list: text(listFacts(db, {})),
    "list, a word of it": text(listFacts(db, { text: WORD }).items),
    search: text(find(db, name)),
    open: text(links.map((link) => open(db, link))),
    prove: text(prove(db, name)),
    resume: text([resumeFacts(db, `Wanted: ${name}`), named(db, `Wanted: ${name}`)]),
    "talk, find": text(forModel({ tool: "find", result: find(db, name) })),
    "talk, prove": text(forModel({ tool: "prove", result: prove(db, name), requestedSkill: name })),
    "talk, open": text(links.map((link) => forModel({ tool: "open", result: open(db, link) }))),
    twin_skills: text(skillsFor(home, neighbour, {})),
    twin_find: text([askForOthers(db, choices, { tool: "find", query: name }), (askForOthers(db, choices, { tool: "find", query: WORD }) as { hits?: unknown }).hits]),
    twin_open: text(links.map((link) => askForOthers(db, choices, { tool: "open", link }))),
    twin_prove: text(askForOthers(db, choices, { tool: "prove", skill: name })),
  }));
};
const telling = (ids: number[], name: string): string[] => Object.entries(outlets(ids, name)).flatMap(([who, said]) => (SECRET.test(said) ? [who] : []));

describe.each(KINDS)("one, then held again, for a %s", (kind, name) => {
  it("tells it nowhere, brings it back exactly, and undo is exact from both", () => {
    const { secret, own, other } = pairOf(kind, name), before = dump(), lone = row(own);
    const { join } = answerSameName(home, own, other, true, later);
    const filled = row(own), full = index();
    expect(telling([own, other], name)).toEqual(expect.arrayContaining(["row", "search index", "a word of it", "list", "open"]));
    for (let round = 0; round < 2; round += 1) {
      holdPaper(home, secret.id);
      expect(telling([own, other], name)).toEqual([]);
      expect(row(own)).toEqual({ ...lone, updated_at: filled.updated_at });
      releasePaper(home, secret.id);
      expect(row(own)).toEqual(filled);
      expect(index()).toEqual(full);
    }
    holdPaper(home, secret.id);
    takeBackSameName(home, { join: join! }, later);
    // The held fact has its own line in the index again, which no search gives.
    expect(telling([own], name)).toEqual(["search index"]);
    releasePaper(home, secret.id);
    expect(dump()).toEqual(before);
  });

  it("forgets it while it is held, and after", () => {
    for (const held of [true, false]) {
      const { secret, own, other } = pairOf(kind, held ? name : `${name} Two`);
      const lone = row(own);
      answerSameName(home, own, other, true, later);
      if (held) holdPaper(home, secret.id);
      forget(home, secret.doc);
      expect(row(own)).toEqual({ ...lone, updated_at: expect.any(String) });
      expect(JSON.stringify(dump())).not.toMatch(/quartzfinch77/);
    }
  });
});

it("keeps what another free source says, or the owner", () => {
  const { secret, own, other } = pairOf("certification", "Harbour Safety");
  answerSameName(home, own, other, true, later);
  write(home, (db) => {
    // A yes to the same giver, with its words, from somewhere else.
    db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at, state, undo) VALUES ('https://example.org/list', ?, 'x', 'f1', ?, 'yes', ?)").run(JSON.stringify({ do: "fact", kind: "certification", name: "Harbour Safety", issuer: `${WORD} Board` }), NOW, JSON.stringify({ nodeId: own }));
  });
  holdPaper(home, secret.id);
  expect(JSON.parse(String(row(own).attributes))).toEqual({ ownerSaw: [], issuer: `${WORD} Board` });
  expect(row(own)).toMatchObject({ summary: null, valid_from: null });
});

it("since when, said of the kept fact itself, is the owner's and stays; taken away it stays away", () => {
  const { secret, own, other } = pairOf("skill", "Ash Glazing");
  answerSameName(home, own, other, true, later);
  saySince(home, own, "2011, when the kiln came");
  holdPaper(home, secret.id);
  expect(JSON.parse(String(row(own).attributes))).toEqual({ ownerSaw: [], since: "2011", sinceOwn: true, sinceWords: "2011, when the kiln came" });
  saySince(home, own, null);
  releasePaper(home, secret.id);
  expect(JSON.parse(String(row(own).attributes))).not.toHaveProperty("since");
  expect(row(own).summary).toBe(ALL.summary);
});

it("a second paper that says the same, and is free, keeps them; held too, they go", () => {
  const { secret, own, other } = pairOf("skill", "Ash Glazing"), second = paper("second.txt", "Ash glazing work, as the guild wrote it"), third = plant(second.link, "skill", "Ash Glazing Work", ALL);
  answerSameName(home, own, other, true, later);
  joinFacts(home, own, third, { now: new Date(LATER) });
  const filled = row(own);
  holdPaper(home, secret.id);
  expect(row(own)).toMatchObject({ summary: ALL.summary, fluency_tier: "architect", valid_from: "2019-04", attributes: filled.attributes });
  holdPaper(home, second.id);
  expect(telling([own, other, third], "Ash Glazing")).toEqual([]);
  releasePaper(home, second.id);
  expect(row(own)).toMatchObject({ summary: ALL.summary, last_practiced_at: "2023-08" });
});

it("through two joins: the value goes and comes with the fact it first stood on, and is forgotten with it", () => {
  const { secret, own, other } = pairOf("skill", "Ash Glazing"), listed = paper("list.txt", "Ember craft, on the list"), last = plant(listed.link, "skill", "Ember Craft");
  const lone = row(last);
  answerSameName(home, own, other, true, later);
  const second = joinFacts(home, last, own, { now: new Date(LATER) }).join;
  // A plain join takes only the dates along.
  expect(row(last)).toMatchObject({ valid_from: "2019-04", valid_to: "2021-11" });
  const filled = row(last);
  holdPaper(home, secret.id);
  expect(telling([last, own, other], "Ember Craft")).toEqual([]);
  releasePaper(home, secret.id);
  expect(row(last)).toEqual(filled);
  holdPaper(home, secret.id);
  undoJoin(home, second);
  expect(row(last)).toEqual(lone);
  releasePaper(home, secret.id);
  joinFacts(home, last, own, { now: new Date(LATER) });
  forget(home, secret.doc);
  expect(row(last)).toMatchObject({ valid_from: null, valid_to: null });
});

describe("a plain join", () => {
  const setUp = () => {
    const secret = paper("held.txt", "Ember craft, on that page"), free = paper("free.txt", "Ash glazing, as anybody may read");
    const own = plant(free.link, "skill", "Ash Glazing"), other = plant(secret.link, "skill", "Ember Craft", ALL), before = dump();
    return { secret, own, other, before, join: joinFacts(home, own, other, { now: new Date(LATER) }).join };
  };
  it("gives the dates back to a hold, and has them again", () => {
    const { secret, own, other, before, join } = setUp(), filled = row(own);
    expect(filled).toMatchObject({ valid_from: "2019-04", valid_to: "2021-11" });
    holdPaper(home, secret.id);
    expect(telling([own, other], "Ash Glazing")).toEqual([]);
    releasePaper(home, secret.id);
    expect(row(own)).toEqual(filled);
    holdPaper(home, secret.id);
    undoJoin(home, join);
    releasePaper(home, secret.id);
    expect(dump()).toEqual(before);
  });
  it("a yes to the whole fact keeps the dates that stood on the screen, and no others", () => {
    const { secret, own } = setUp();
    holdPaper(home, secret.id);
    sayYesToFact(home, own, { now: LATER });
    releasePaper(home, secret.id);
    expect(row(own)).toMatchObject({ valid_from: "2019-04" });
    holdPaper(home, secret.id);
    expect(row(own)).toMatchObject({ valid_from: null, valid_to: null });
  });
  it("said yes to with them there, they stay", () => {
    const { secret, own } = setUp();
    sayYesToFact(home, own, { now: LATER });
    holdPaper(home, secret.id);
    expect(row(own)).toMatchObject({ valid_from: "2019-04", valid_to: "2021-11" });
  });
});

it("the notes and dates of a version go and come too", () => {
  const { secret, own, other, free } = pairOf("skill", "Ash Glazing", {});
  write(home, (db) => {
    for (const [skillId, source, more] of [[own, free.link, {}], [other, secret.link, { start: "2019-04", end: "2021-11", note: `${WORD} fired` }]] as const) {
      const { id } = upsertSkillVersion({ skillId, version: "2", ...more }, { db, now: NOW });
      addCareerEvidence({ versionId: id }, { sourceKind: "document", source, passage: "two" }, { db, now: NOW });
    }
    db.exec("DELETE FROM find_index");
    indexFacts(db);
    indexEvidence(db);
  });
  const before = dump(), { join } = answerSameName(home, own, other, true, later), versions = () => read(home, (db) => JSON.stringify(db.prepare("SELECT * FROM career_skill_versions WHERE skill_id = ?").all(own))), filled = versions();
  expect(filled).toContain(WORD);
  holdPaper(home, secret.id);
  expect(telling([own, other], "Ash Glazing")).toEqual([]);
  releasePaper(home, secret.id);
  expect(versions()).toBe(filled);
  holdPaper(home, secret.id);
  takeBackSameName(home, { join: join! }, later);
  releasePaper(home, secret.id);
  expect(dump()).toEqual(before);
});

it("who may see the fact stays as chosen while words are out, and a choice made then does not cover what comes back", () => {
  const { secret, own, other } = pairOf("project", "Long Shelf"), link = `sosia:fact/${own}`, seen = () => choose((choices, db) => seenOf(db, choices, link));
  answerSameName(home, own, other, true, later);
  choose((choices, db) => chooseSeen(db, choices, link, "public"));
  holdPaper(home, secret.id);
  expect(seen()).toMatchObject({ seen: "public", again: false });
  releasePaper(home, secret.id);
  expect(seen()).toMatchObject({ seen: "public", again: false });
  holdPaper(home, secret.id);
  choose((choices, db) => chooseSeen(db, choices, link, "public"));
  releasePaper(home, secret.id);
  expect(seen()).toMatchObject({ seen: "private", again: true });
  expect(choose((choices) => pieceSeen(choices, link))?.seen).toBe("public");
});

it("a fact that loses its only free source by forgetting is held, and so is what was taken from it", () => {
  const { secret, own, other } = pairOf("skill", "Ash Glazing"), extra = paper("extra.txt", "Ash glazing once more");
  write(home, (db) => addCareerEvidence({ nodeId: other }, { sourceKind: "document", source: extra.link, passage: "once more" }, { db, now: NOW }));
  answerSameName(home, own, other, true, later);
  holdPaper(home, secret.id);
  expect(row(own).summary).toBe(ALL.summary);
  forget(home, extra.doc);
  expect(row(own).summary).toBeNull();
  expect(read(home, sameNames)).toEqual([]);
});

it("a twin whose join an earlier Sosia left showing it is put right at the start, without another write", () => {
  const { secret, own, other } = pairOf("skill", "Ash Glazing");
  answerSameName(home, own, other, true, later);
  const filled = row(own);
  // Held as the Sosia before did it: the source alone.
  const db = new DatabaseSync(twinDbPath(home));
  db.prepare("INSERT OR REPLACE INTO paper_holds (document_id, state, \"by\", looked_at) VALUES (?, 'held', 'owner', ?)").run(secret.id, NOW);
  db.close();
  expect(row(own).summary).toBe(ALL.summary);
  settleAtStart(home);
  expect(row(own)).toMatchObject({ summary: null, fluency_tier: null, valid_from: null });
  releasePaper(home, secret.id);
  expect(row(own)).toEqual(filled);
  const before = fs.readFileSync(twinDbPath(home));
  settleAtStart(home);
  expect(fs.readFileSync(twinDbPath(home)).equals(before)).toBe(true);
});

const asked = () => read(home, (db) => careerCards(db, { limit: 100 }).cards.flatMap((card) => card.lines).flatMap((line) => conflictsOf(db, line)));
describe.each(["project", "role"] as const)("a date the owner picked on the card of a %s", (kind) => {
  const more = kind === "role" ? { employer: "Quill Kilns" } : {};
  const setUp = (year: string) => {
    const pair = pairOf(kind, "Long Shelf", { validFrom: "2019-04", ...(kind === "role" ? { attributes: { suggestionEmployer: "Quill Kilns" } } : {}) }, more);
    answerSameName(home, pair.own, pair.other, true, later);
    expect(row(pair.own)).toMatchObject({ valid_from: "2019-04" });
    const third = paper("third.txt", "Long Shelf, from 2020");
    suggest(home, { source: third.link, change: { do: "fact", kind, name: "Long Shelf", ...more, from: "2020-01" } as Change, passage: "Long Shelf" }, later);
    const question = asked().find((one) => one.kind === "dates")!, choice = question.choices.find((one) => one.label.startsWith(year))!.choice;
    const answer = answerQuestion(home, { print: question.print, question: question.question, choice }, later);
    return { ...pair, question, answer };
  };
  it.each([["2019", "2019-04"], ["2020", "2020-01"]])("stays when the paper is held again: %s", (year, date) => {
    const { secret, own } = setUp(year);
    for (const turn of [holdPaper, releasePaper, holdPaper]) {
      turn(home, secret.id);
      expect(row(own)).toMatchObject({ valid_from: date });
      expect(asked().filter((one) => one.kind === "dates")).toEqual([]);
    }
  });
  it("taken back while the paper is held, the held date is out again, and comes back with the paper", () => {
    const { secret, own, question, answer } = setUp("2019");
    holdPaper(home, secret.id);
    takeBackAnswer(home, answer.print, question.question, later);
    expect(row(own)).toMatchObject({ valid_from: null });
    releasePaper(home, secret.id);
    expect(row(own)).toMatchObject({ valid_from: "2019-04" });
  });
  it("forgotten, the paper takes its date with it", () => {
    const { secret, own } = setUp("2019");
    forget(home, secret.doc);
    expect(row(own)).toMatchObject({ valid_from: null });
  });
});

describe("a pick about one end of the dates", () => {
  const asked = () => read(home, (db) => careerCards(db, { limit: 100 }).cards.flatMap((card) => card.lines).flatMap((line) => conflictsOf(db, line))).find((one) => one.kind === "dates")!;
  const say = (name: string, dates: { from?: string; to?: string }) => {
    const other = paper(name, `Long Shelf, as ${name} has it`);
    suggest(home, { source: other.link, change: { do: "fact", kind: "project", name: "Long Shelf", ...dates }, passage: "Long Shelf" }, later);
    return other;
  };
  const pick = (label: string) => { const one = asked(); answerQuestion(home, { print: one.print, question: one.question, choice: one.choices.find((choice) => choice.label.startsWith(label))!.choice }, later); };
  const CASES = [
    ["their own start, the end is the held one's", { validTo: "2021-11" }, { from: "2020-01" }, { from: "2018-03" }, "2020", { valid_from: "2020-01", valid_to: null }],
    ["the held start, the end was never asked", { validFrom: "2019-04", validTo: "2021-11" }, {}, { from: "2020-01" }, "2019", { valid_from: "2019-04", valid_to: null }],
    ["their own end, the start is the held one's", { validFrom: "2019-04" }, { to: "2021-10" }, { to: "2023-01" }, "2021", { valid_from: null, valid_to: "2021-10" }],
  ] as const;
  it.each(CASES)("says nothing of the other end: %s", (_, held, own, said, label, left) => {
    const pair = pairOf("project", "Long Shelf", held, own);
    answerSameName(home, pair.own, pair.other, true, later);
    say("third.txt", said);
    const fourth = say("fourth.txt", "from" in said ? { from: "2017-03" } : { to: "2024-03" });
    pick(label);
    const full = row(pair.own);
    for (const more of [() => {}, () => forget(home, fourth.doc)]) {
      more();
      holdPaper(home, pair.secret.id);
      expect(row(pair.own)).toMatchObject(left);
      releasePaper(home, pair.secret.id);
      expect(row(pair.own)).toMatchObject({ valid_from: full.valid_from, valid_to: full.valid_to });
    }
  });
  it("given while the paper was held, it does not cover what comes back, also when another paper is forgotten", () => {
    const pair = pairOf("project", "Long Shelf", { validTo: "2021-11" }, { from: "2020-01" });
    answerSameName(home, pair.own, pair.other, true, later);
    holdPaper(home, pair.secret.id);
    say("third.txt", { from: "2018-03" });
    const fourth = say("fourth.txt", { from: "2017-03" });
    pick("2020");
    releasePaper(home, pair.secret.id);
    forget(home, fourth.doc);
    holdPaper(home, pair.secret.id);
    expect(row(pair.own)).toMatchObject({ valid_from: "2020-01", valid_to: null });
  });
  it.each([["two papers are", false], ["one paper is", true]])("covers only the date they saw, not another one a join once brought in, when %s forgotten", (_, onePaper) => {
    const first = paper("held.txt", "Long Shelf, as the first has it"), second = paper("second.txt", "Long Shelf, as the second has it"), free = paper("free.txt", "Long Shelf, as anybody may read");
    plant(first.link, "project", "Long Shelf", { validFrom: "2019-04" });
    plant(second.link, "project", "Long Shelf", { identityKey: "long shelf planted 2", validFrom: "2016-05" });
    holdPaper(home, first.id);
    holdPaper(home, second.id);
    const own = yesTo(free.link, { do: "fact", kind: "project", name: "Long Shelf" });
    const one = () => { for (const pair of read(home, (db) => sameNames(db))) answerSameName(home, pair.own.id, pair.other.id, true, later); };
    releasePaper(home, first.id);
    one();
    holdPaper(home, first.id);
    releasePaper(home, second.id);
    one();
    say("third.txt", { from: "2021-03" });
    const last = onePaper ? second : paper("fourth.txt", "Long Shelf, as the fourth has it");
    suggest(home, { source: last.link, change: { do: "fact", kind: "project", name: "Long Shelf", from: "2017-03" }, passage: "Long Shelf" }, later);
    pick("2016");
    if (!onePaper) {
      forget(home, last.doc);
      expect(row(own)).toMatchObject({ valid_from: "2016-05" });
    }
    forget(home, second.doc);
    expect(row(own)).toMatchObject({ valid_from: null });
  });
});

it("a yes to the whole fact goes on counting when what a second join filled in goes and comes", () => {
  const secret = paper("held.txt", "Oak Shelf, on that page"), free = paper("free.txt", "Long Shelf, as anybody may read");
  const own = plant(free.link, "project", "Long Shelf"), other = plant(secret.link, "project", "Oak Shelf", { validFrom: "2019-04" });
  joinFacts(home, own, other, { now: new Date(LATER), sameName: true });
  sayYesToFact(home, own, later);
  const second = paper("second.txt", "Long Shelf, and its end"), end = plant(second.link, "project", "Ash Shelf", { validTo: "2021-11" });
  joinFacts(home, own, end, { now: new Date(LATER) });
  expect(row(own)).toMatchObject({ valid_to: "2021-11" });
  holdPaper(home, second.id);
  expect(row(own)).toMatchObject({ valid_from: "2019-04", valid_to: null });
  releasePaper(home, second.id);
  holdPaper(home, secret.id);
  expect(row(own)).toMatchObject({ valid_from: "2019-04", valid_to: "2021-11" });
  holdPaper(home, second.id);
  expect(row(own)).toMatchObject({ valid_from: "2019-04", valid_to: null });
});

it("a yes to the whole fact while the paper is held covers what it showed then, and not what is held", () => {
  const { secret, free, own, other } = pairOf("project", "Long Shelf", { validFrom: "2019-04", summary: `${WORD} summary` });
  answerSameName(home, own, other, true, later);
  const second = paper("second.txt", "Oak Shelf, as the second has it"), third = plant(second.link, "project", "Oak Shelf");
  joinFacts(home, own, third, { now: new Date(LATER) });
  const full = row(own);
  expect(full).toMatchObject({ valid_from: "2019-04", summary: `${WORD} summary` });
  // Without its own paper the fact waits for a yes again, and the second paper keeps it showing.
  forget(home, free.doc);
  holdPaper(home, secret.id);
  sayYesToFact(home, own, later);
  for (const more of [() => {}, () => write(home, () => undefined)]) {
    more();
    expect(row(own)).toMatchObject({ valid_from: null, summary: null });
    expect(telling([own], "Long Shelf")).toEqual([]);
  }
  releasePaper(home, secret.id);
  expect(row(own)).toMatchObject({ valid_from: "2019-04", summary: `${WORD} summary` });
  holdPaper(home, secret.id);
  expect(row(own)).toMatchObject({ valid_from: null, summary: null });
});

it("what the owner said yes to stays when a paper that has nothing to do with it is forgotten", () => {
  const { secret, free, own, other } = pairOf("project", "Long Shelf", ALL), unrelated = paper("z.txt", "Ember craft, on the list");
  plant(unrelated.link, "skill", "Ember Craft");
  answerSameName(home, own, other, true, later);
  const second = paper("second.txt", "Oak Shelf, as the second has it"), third = plant(second.link, "project", "Oak Shelf");
  joinFacts(home, own, third, { now: new Date(LATER) });
  forget(home, free.doc);
  sayYesToFact(home, own, later);
  const full = row(own);
  expect(full).toMatchObject({ valid_from: "2019-04", summary: `${WORD} summary` });
  for (const step of [() => holdPaper(home, secret.id), () => forget(home, unrelated.doc), () => releasePaper(home, secret.id), () => holdPaper(home, secret.id)]) {
    step();
    expect(row(own)).toEqual(full);
  }
  // With the paper that gave them they do go.
  forget(home, secret.doc);
  expect(row(own)).toMatchObject({ valid_from: null, summary: null });
});

describe.each(KINDS)("two joined facts of a %s that give the same, and the paper of the first is forgotten", (kind, name) => {
  /** Both say all of it, so only the first join fills anything in. */
  const both = () => {
    const first = pairOf(kind, name), second = paper("second.txt", `Ash ${name}, as the second has it`), same = plant(second.link, kind, `Ash ${name}`, ALL);
    answerSameName(home, first.own, first.other, true, later);
    const { join } = joinFacts(home, first.own, same, { now: new Date(LATER), sameName: true });
    return { ...first, second, same, join };
  };

  it("what both gave is the second one's from then on: it goes and comes with it", () => {
    const { secret, second, own, same } = both(), full = row(own);
    forget(home, secret.doc);
    expect(row(own)).toEqual(full);
    for (let round = 0; round < 2; round += 1) {
      holdPaper(home, second.id);
      expect(telling([own, same], name)).toEqual([]);
      releasePaper(home, second.id);
      expect(row(own)).toEqual(full);
    }
    forget(home, second.doc);
    expect(telling([own], name)).toEqual([]);
  });

  it("held at the time, it comes back when it is let go, whether or not the first was held too", () => {
    const { secret, second, own, same } = both(), full = row(own);
    for (const paperHeld of [second, secret]) holdPaper(home, paperHeld.id);
    forget(home, secret.doc);
    expect(telling([own, same], name)).toEqual([]);
    releasePaper(home, second.id);
    expect(row(own)).toEqual(full);
  });

  it("the second join can still be taken back, and takes it along", () => {
    const { secret, own, join } = both();
    forget(home, secret.doc);
    undoJoin(home, join, { now: new Date(LATER) });
    expect(row(own)).toMatchObject({ summary: null, valid_from: null, valid_to: null });
    expect(JSON.stringify(row(own))).not.toMatch(SECRET);
  });
});

it("a third one is next in line, also through a fact that was joined on", () => {
  const { secret, free, own, other } = pairOf("project", "Long Shelf", { validFrom: "2019-04", summary: `${WORD} summary` });
  const papers = ["one", "two"].map((each) => paper(`${each}.txt`, `Ash Shelf ${each}, as it has it`));
  const [one, two] = papers.map((each, at) => plant(each.link, "project", `Ash Shelf ${at}`, { validFrom: "2019-04", summary: `${WORD} summary` })) as [number, number];
  // The first two meet in a fact of their own, which then goes into the owner's.
  const middle = plant(free.link, "project", "Ash Middle"), when = { now: new Date(LATER), sameName: true } as const;
  for (const [keep, drop] of [[middle, other], [middle, one], [own, middle], [own, two]] as const) joinFacts(home, keep, drop, when);
  const full = row(own);
  expect(full).toMatchObject({ valid_from: "2019-04", summary: `${WORD} summary` });
  for (const gone of [secret, papers[0]!]) {
    forget(home, gone.doc);
    expect(row(own)).toEqual(full);
  }
  holdPaper(home, papers[1]!.id);
  expect(row(own)).toMatchObject({ valid_from: null, summary: null });
  releasePaper(home, papers[1]!.id);
  expect(row(own)).toEqual(full);
  forget(home, papers[1]!.doc);
  expect(row(own)).toMatchObject({ valid_from: null, summary: null });
});

it("the notes and dates of a version that two joined facts give are the second one's once the first is forgotten", () => {
  const { secret, own, other, free } = pairOf("skill", "Ash Glazing", {}), second = paper("second.txt", "Ash Firing, as the second has it"), same = plant(second.link, "skill", "Ash Firing");
  write(home, (db) => {
    const said = { start: "2019-04", end: "2021-11", note: `${WORD} fired` };
    for (const [skillId, source, more] of [[own, free.link, {}], [other, secret.link, said], [same, second.link, said]] as const) {
      const { id } = upsertSkillVersion({ skillId, version: "2", ...more }, { db, now: NOW });
      addCareerEvidence({ versionId: id }, { sourceKind: "document", source, passage: "two" }, { db, now: NOW });
    }
  });
  for (const drop of [other, same]) joinFacts(home, own, drop, { now: new Date(LATER), sameName: true });
  const versions = () => read(home, (db) => JSON.stringify(db.prepare("SELECT start, end, note FROM career_skill_versions WHERE skill_id = ?").all(own))), filled = versions();
  expect(filled).toContain(WORD);
  forget(home, secret.doc);
  expect(versions()).toBe(filled);
  holdPaper(home, second.id);
  expect(versions()).not.toMatch(SECRET);
  releasePaper(home, second.id);
  expect(versions()).toBe(filled);
  forget(home, second.doc);
  expect(versions()).not.toMatch(SECRET);
});

describe("after the paper of the first of two that give the same is forgotten", () => {
  const GIVES = { validFrom: "2019-04", summary: `${WORD} summary` }, when = { now: new Date(LATER), sameName: true } as const;
  /** The owner's own fact, the first joined into it, and what makes the next ones. */
  const begin = () => {
    const { secret, own, other } = pairOf("project", "Long Shelf", GIVES);
    joinFacts(home, own, other, when);
    const next = (name: string, gives: Record<string, unknown> = GIVES) => {
      const from = paper(`${name}.txt`, `Ash ${name}, as it has it`), id = plant(from.link, "project", `Ash ${name}`, gives);
      return { from, join: joinFacts(home, own, id, when).join };
    };
    return { secret, own, next };
  };

  it("what the owner said yes to in between stays when the second join is taken back", () => {
    const { secret, own, next } = begin();
    const words = paper("own.txt", "Long Shelf, and what it was");
    expect(yesTo(words.link, { do: "fact", kind: "project", name: "Long Shelf", from: "2019-04", summary: GIVES.summary })).toBe(own);
    const second = next("Second"), full = row(own);
    forget(home, secret.doc);
    undoJoin(home, second.join, when);
    expect(row(own)).toMatchObject({ summary: full.summary, valid_from: "2019-04" });
  });

  it("another date, picked on a card, stays too", () => {
    const { secret, own, next } = begin(), words = paper("own.txt", "Long Shelf, since 2020");
    suggest(home, { source: words.link, change: { do: "fact", kind: "project", name: "Long Shelf", from: "2020-01" } as Change, passage: "Long Shelf" }, later);
    const question = asked().find((one) => one.kind === "dates")!, { choice } = question.choices.find((one) => one.label.startsWith("2020"))!;
    answerQuestion(home, { print: question.print, question: question.question, choice }, later);
    const second = next("Second");
    forget(home, secret.doc);
    undoJoin(home, second.join, when);
    expect(row(own)).toMatchObject({ summary: null, valid_from: "2020-01" });
  });

  it("a third one that gives the same keeps it when the second is taken back", () => {
    const { secret, own, next } = begin(), second = next("Second"), third = next("Third"), full = row(own);
    forget(home, secret.doc);
    undoJoin(home, second.join, when);
    expect(row(own)).toMatchObject({ summary: full.summary, valid_from: full.valid_from });
    holdPaper(home, third.from.id);
    expect(row(own)).toMatchObject({ summary: null, valid_from: null });
  });

  it.each([true, false])("a choice of who may see it, made while the words are out, does not cover them when they come back (made before too: %s)", (before) => {
    const { secret, own, next } = begin(), second = next("Second"), link = `sosia:fact/${own}`, seen = () => choose((choices, db) => seenOf(db, choices, link));
    const show = () => choose((choices, db) => chooseSeen(db, choices, link, "public"));
    if (before) show();
    for (const one of [secret, second.from]) holdPaper(home, one.id);
    forget(home, secret.doc);
    if (before) expect(seen()).toMatchObject({ seen: "public", again: false });
    else show();
    releasePaper(home, second.from.id);
    expect(row(own)).toMatchObject({ summary: GIVES.summary });
    if (before) expect(seen()).toMatchObject({ seen: "public", again: false });
    else expect(seen()).not.toMatchObject({ seen: "public", again: false });
  });
});

describe("what a forgotten paper gave through a join does not come back from an undo", () => {
  const ALSO = { ...ALL, fluencyTier: undefined };
  const begin = () => {
    const pair = pairOf("project", "Long Shelf", ALSO), words = paper("own.txt", "Long Shelf, and what it was");
    answerSameName(home, pair.own, pair.other, true, later);
    return { ...pair, words };
  };
  const undoOf = (id: number): string => read(home, (db) => String((db.prepare("SELECT undo FROM suggestions WHERE id = ?").get(id) as { undo: string | null } | undefined)?.undo));
  const lastYes = (): number => read(home, (db) => Number((db.prepare("SELECT MAX(id) AS id FROM suggestions WHERE state = 'yes'").get() as { id: number }).id));

  it("of a yes that said some of the same", () => {
    const { secret, own, words } = begin();
    expect(yesTo(words.link, { do: "fact", kind: "project", name: "Long Shelf", from: "2019-04", summary: ALL.summary })).toBe(own);
    const yes = lastYes();
    expect(undoOf(yes)).toMatch(WORD);
    forget(home, secret.doc);
    expect(row(own)).toMatchObject({ summary: ALL.summary, valid_from: "2019-04", valid_to: null });
    expect(undoOf(yes).replace(/"change":.*/, "")).not.toMatch(SECRET);
    takeBack(home, yes);
    expect(JSON.stringify(row(own))).not.toMatch(SECRET);
  });

  it("but what the owner had said before that yes does", () => {
    const { secret, own, words } = begin(), more = paper("more.txt", "Long Shelf, once more");
    yesTo(words.link, { do: "fact", kind: "project", name: "Long Shelf", from: "2019-04" });
    yesTo(more.link, { do: "fact", kind: "project", name: "Long Shelf", from: "2019-04", summary: ALL.summary });
    const yes = lastYes();
    forget(home, secret.doc);
    takeBack(home, yes);
    expect(row(own)).toMatchObject({ summary: null, valid_from: "2019-04", valid_to: null });
  });

  /** The number of the last answer. */
  const kept = (): string => read(home, (db) => String((db.prepare("SELECT question FROM question_answers ORDER BY rowid DESC LIMIT 1").get() as { question: string }).question));

  it("nor of a date picked on a card", () => {
    const { secret, own } = begin(), third = paper("third.txt", "Long Shelf, from 2020");
    suggest(home, { source: third.link, change: { do: "fact", kind: "project", name: "Long Shelf", from: "2020-01" } as Change, passage: "Long Shelf" }, later);
    const question = asked().find((one) => one.kind === "dates")!, { choice } = question.choices.find((one) => one.label.startsWith("2020"))!;
    const answer = answerQuestion(home, { print: question.print, question: question.question, choice }, later);
    forget(home, secret.doc);
    expect(row(own)).toMatchObject({ valid_from: "2020-01" });
    // The question was a print of the forgotten year with the other one, so the answer has another number now.
    expect(kept()).not.toBe(question.question);
    takeBackAnswer(home, answer.print, kept(), later);
    expect(JSON.stringify(row(own))).not.toMatch(SECRET);
    expect(read(home, (db) => JSON.stringify(db.prepare("SELECT * FROM question_answers").all()))).not.toMatch(SECRET);
  });

  /** Yes to a line of a free paper, in the owner's own words. */
  const typed = (link: string, change: More, own: More): number => {
    expect(suggest(home, { source: link, change: { do: "fact", kind: "project", name: "Long Shelf", ...change } as Change, passage: "Long Shelf" }, later)).toBe("added");
    const id = waiting(home).at(-1)!.id;
    accept(home, [id], { ...later, change: { do: "fact", kind: "project", name: "Long Shelf", ...own } as never });
    return id;
  };

  it("but the words the owner typed themselves stay", () => {
    const { secret, own, words } = begin(), more = paper("more.txt", "Long Shelf, once more");
    typed(words.link, { summary: "A shelf" }, { summary: ALL.summary, from: "2019-04" });
    const last = typed(more.link, { from: "2020-02" }, { from: "2020-01" });
    forget(home, secret.doc);
    takeBack(home, last);
    expect(row(own)).toMatchObject({ summary: ALL.summary, valid_from: "2019-04", valid_to: null });
  });

  it("but a date the owner picked that a kept paper gives too stays", () => {
    const { secret, own } = begin(), pick = (name: string, lines: string[], year: string) => {
      for (const [at, from] of lines.entries()) suggest(home, { source: paper(`${name}-${at}.txt`, `Long Shelf, ${name}, ${at}`).link, change: { do: "fact", kind: "project", name: "Long Shelf", from } as Change, passage: "Long Shelf" }, later);
      const question = asked().find((one) => one.kind === "dates")!, { choice } = question.choices.find((one) => one.label.startsWith(year))!;
      return { question: question.question, print: answerQuestion(home, { print: question.print, question: question.question, choice }, later).print };
    };
    pick("first", ["2020-01", "2019-04"], "2019");
    const second = pick("second", ["2022-05"], "2022");
    forget(home, secret.doc);
    expect(row(own)).toMatchObject({ valid_from: "2022-05" });
    takeBackAnswer(home, second.print, kept(), later);
    expect(row(own)).toMatchObject({ valid_from: "2019-04" });
  });

  it("nor of a list that was filled while a name in it was held", () => {
    const hidden = paper("hidden.txt", "Marsh Pottery, on that page");
    plant(hidden.link, "client", "Marsh Pottery");
    const pair = pairOf("project", "Long Shelf", { attributes: { tools: ["spade", "Marsh Pottery", WORD], oven: { fuel: WORD, maker: "Marsh Pottery" } } }), more = paper("more.txt", "Long Shelf, once more");
    holdPaper(home, hidden.id);
    answerSameName(home, pair.own, pair.other, true, later);
    expect(JSON.parse(String(row(pair.own).attributes)).tools).toEqual(["spade", WORD]);
    const yes = typed(more.link, { from: "2020-02" }, { from: "2020-01" });
    expect(undoOf(yes)).toMatch(WORD);
    releasePaper(home, hidden.id);
    forget(home, pair.secret.doc);
    expect(undoOf(yes)).not.toMatch(WORD);
    takeBack(home, yes);
    expect(String(row(pair.own).attributes)).not.toMatch(/quartzfinch77|spade/);
  });

  it("but what stood there before the join stays", () => {
    const secret = paper("held.txt", `Long Shelf, on that page with ${WORD}`), mine = paper("mine.txt", "Long Shelf, on that page, as it says itself"), more = paper("more.txt", "Long Shelf, once more");
    const own = plant(mine.link, "project", "Long Shelf", { summary: ALL.summary }), other = write(home, (db) => upsertCareerNode({ kind: "project", name: "Long Shelf two", confirmationState: "inferred", summary: ALL.summary }, { db, now: NOW }).id);
    write(home, (db) => addCareerEvidence({ nodeId: other }, { sourceKind: "document", source: secret.link, passage: "Long Shelf two" }, { db, now: NOW }));
    const yes = typed(more.link, { from: "2020-02" }, { from: "2020-02" });
    expect(row(own).summary).toBeNull();
    joinFacts(home, own, other, { now: new Date(LATER), sameName: true });
    expect(row(own).summary).toBe(ALL.summary);
    forget(home, secret.doc);
    takeBack(home, yes);
    expect(row(own)).toMatchObject({ summary: ALL.summary, valid_from: null });
  });

  const own = (name: string, more: More): { doc: string; id: number } => {
    const page = paper(`${name}.txt`, `Long Shelf, as ${name} has it`);
    const id = plant(page.link, "project", "Long Shelf", { identityKey: name, summary: ALL.summary, ...more });
    return { doc: page.doc, id };
  };

  it("nor from a yes that got the number of one taken back after the join", () => {
    const first = paper("first.txt", "Whittling, now and then");
    expect(suggest(home, { source: first.link, change: { do: "fact", kind: "skill", name: "Whittling" } as Change, passage: "Whittling" }, at)).toBe("added");
    const whittling = waiting(home).at(-1)!.id, mine = own("mine", { summary: null } as never), secret = own("held", {});
    accept(home, [whittling], at);
    joinFacts(home, mine.id, secret.id, { now: new Date(LATER), sameName: true });
    takeBack(home, whittling);
    const yes = typed(paper("more.txt", "Long Shelf, once more").link, { from: "2020-02" }, { from: "2020-01", summary: "Other words" });
    expect(undoOf(yes)).toMatch(WORD);
    forget(home, secret.doc);
    expect(undoOf(yes)).not.toMatch(WORD);
    takeBack(home, yes);
    expect(row(mine.id).summary).toBeNull();
  });

  it("nor when a second join filled the same while the first paper was held", () => {
    const mine = own("mine", { summary: null } as never), one = own("one", {});
    joinFacts(home, mine.id, one.id, { now: new Date(LATER), sameName: true });
    const last = typed(paper("last.txt", "Long Shelf, at last").link, { from: "2020-03" }, { from: "2020-03" });
    expect(undoOf(last)).toMatch(WORD);
    const page = Number(one.doc.split("/").at(-1));
    holdPaper(home, String(page));
    const two = own("two", {});
    joinFacts(home, mine.id, two.id, { now: new Date("2026-09-01T10:00:00.000Z"), sameName: true });
    releasePaper(home, String(page));
    forget(home, one.doc);
    expect(undoOf(last)).toMatch(WORD);
    forget(home, two.doc);
    expect(undoOf(last)).not.toMatch(WORD);
    takeBack(home, last);
    expect(row(mine.id).summary).toBeNull();
  });

  it("but what stood there before two joins that gave the same stays", () => {
    const mine = own("mine", {});
    const yes = typed(paper("more.txt", "Long Shelf, once more").link, { from: "2020-02" }, { from: "2020-02" }), one = own("one", {}), two = own("two", {});
    joinFacts(home, mine.id, one.id, { now: new Date("2026-08-02T10:00:00.000Z"), sameName: true });
    joinFacts(home, mine.id, two.id, { now: new Date("2026-08-03T10:00:00.000Z"), sameName: true });
    forget(home, one.doc);
    forget(home, two.doc);
    expect(row(mine.id).summary).toBeNull();
    takeBack(home, yes);
    expect(row(mine.id).summary).toBe(ALL.summary);
  });
});
