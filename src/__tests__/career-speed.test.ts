// The waiting lists at 30,000 suggestions (rt-56): they say what they said before they were made fast, and stay fast.
// The digests were taken from the code before the change. Every person and firm is made up; every test makes its own twin.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { answerCard, careerCards, groupLines, type CareerCard, type LineAnswer, type LineResult } from "../career-cards.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { catchUp, questionsView, startInterview } from "../interview/session.ts";
import { readDocument } from "../material/suggest.ts";
import { fakeModel } from "../model/fake.ts";
import { listWaiting } from "../owner.ts";
import { addDocument, holdRecording, KeptChangeSchema, releaseRecording, suggest, write } from "../record.ts";
import { nextTalk, readBack, waitingGroups } from "../review.ts";
import { makeLoad } from "./career-load.ts";
import { answerShown } from "./interview-fixture.ts";
import { atRest, took } from "./at-rest.ts";

const NOW = "2026-07-02T10:00:00.000Z", MANY = 30_000, FEW = 2_500;
let root: string, few: string, many: string, copies = 0;
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-career-speed-"));
  few = path.join(root, "few");
  many = path.join(root, "many");
  makeLoad(few, FEW, { firms: 20, papers: 80 });
  makeLoad(many, MANY);
}, 120_000);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

const copyOf = (home: string): string => { const to = path.join(root, `copy-${++copies}`); fs.cpSync(home, to, { recursive: true }); return to; };
function read<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
}
/**
 * Without the number of the paper a place is in, which came with the list of papers on a card (visual check of slice 2).
 * The digests of the cards were taken again in PANT-5088: the key of a line with a held source is made from its free sources only.
 * Without the ids of choices, which dates got others later (date-choice.ts), and without which end a question about dates
 * means, which came later (rt-83): all else has to be as it was.
 */
const digest = (value: unknown): string => createHash("sha256").update(JSON.stringify(value).replace(/"choice":"(?:y\.[0-9a-f]{12}|s\d+|node:\d+)"/g, '"choice":""').replace(/,"ends":"(?:start|end|both)"/g, "").replace(/,"paper":\d+/g, "")).digest("hex").slice(0, 16);
/**
 * What the record holds, without the random name of a row a yes made for itself. Also without what came after the digests
 * were taken: who accepted a suggestion (format 9), and the demo's note of where its four edges are from (rt-51).
 */
/** What each yes covered (PANT-5088), which came later: in a row, and in the row a yes kept. */
const SAW = /,?\\+"ownerSaw\\+":\[(?:\{[^{}]*\{[^{}]*\}\},?)*\]/g;
const record = (home: string): string => read(home, (db) => digest(["suggestions", "career_nodes", "career_evidence", "career_edges", "owner_yes", "evidence_set_aside", "piece_origin"].map((table) =>
  db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all().filter((row) => !String(row.piece).startsWith("sosia:edge/")).map((row) => JSON.stringify({ ...row, fingerprint: undefined, accepted_by: undefined }).replace(/sosia:owner\/card\/[0-9a-f-]+/g, "sosia:owner/card/x").replace(SAW, "")))));
/** Every page of Waiting, the way the window asks for them. */
const pages = (home: string, limit: number) => read(home, (db) => {
  const all = [];
  for (let after: string | undefined; ;) {
    const page = listWaiting(db, { limit, ...(after ? { after } : {}) });
    all.push(page);
    if (!page.next) return all;
    after = page.next;
  }
});
/** A yes, a no or a yes with a date to each line, in turn. */
const answersTo = (card: CareerCard): LineAnswer[] => card.lines.map((line, at) => (at % 3 === 1 ? { key: line.key, yes: false } : at % 3 === 2 ? { key: line.key, yes: true } : { key: line.key, yes: true, from: line.from[0]?.at ?? null, to: line.to.at(-1)?.at ?? null }));
const answer = (home: string, lines: LineAnswer[]): LineResult[] => answerCard(home, { lines }, { now: NOW }).lines;
/** How often each of these is asked of the twin meanwhile. */
function asked(...these: RegExp[]): () => number[] {
  const spy = vi.spyOn(DatabaseSync.prototype, "prepare");
  return () => these.map((one) => spy.mock.calls.filter(([sql]) => one.test(sql)).length);
}

describe("the same answers as before", () => {
  it("lists every page of Waiting, with what says the opposite", () => {
    const all = pages(few, 50), items = all.flatMap((page) => page.items);
    expect([all.length, items.length, items.filter((item) => item.held).length, items.reduce((n, item) => n + item.against.length, 0), digest(all)]).toMatchInlineSnapshot(`
      [
        10,
        488,
        6,
        5023,
        "c5b4aeff47d18ad1",
      ]
    `);
    expect(pages(few, 200).flatMap((page) => page.items)).toEqual(items);
  }, 60_000);

  it("lists a page at 30,000", () => {
    const some = read(many, (db) => [listWaiting(db, { limit: 50 }), listWaiting(db, { limit: 50, after: "s15000" })]);
    expect([some.map((page) => page.items.reduce((n, item) => n + item.against.length, 0)), digest(some)]).toMatchInlineSnapshot(`
      [
        [
          12068,
          8499,
        ],
        "cbcc7e4c6b8ada43",
      ]
    `);
  }, 60_000);

  it("makes the same career cards", () => {
    // Card line keys include the distinct source count (rt-62), plus D84 stay merging, D30 shared dates, and inline line questions (rt-64b / rt-18), and a year on file counts only the papers that give it (rt-83), refreshing the card digests below.
    const { cards } = read(few, (db) => careerCards(db, { limit: 100 }));
    expect([cards.length, cards.reduce((n, card) => n + card.lines.length, 0), digest(cards)]).toMatchInlineSnapshot(`
      [
        24,
        1033,
        "ec356c79b61225e3",
      ]
    `);
    expect(digest(read(many, (db) => careerCards(db)))).toMatchInlineSnapshot(`"8302576128786927"`);
  }, 60_000);

  it("asks the same in a review, talk by talk, and reads an answer back the same", () => {
    const found = [few, many].map((home) => read(home, (db) => {
      const groups = waitingGroups(db), talks = [0, 1, 40].map((skip) => nextTalk(db, { skip }));
      const level = readBack(db, "the first expert, the rest basic"), yes = readBack(db, "yes to all", { skip: 40 });
      return [groups.length, groups.reduce((n, group) => n + group.ids.length, 0), digest(groups), digest(talks), digest([level, yes])];
    }));
    expect(found).toMatchInlineSnapshot(`
      [
        [
          772,
          1102,
          "4297b68848b17bdd",
          "3508f819662b125b",
          "5b0df96077629bbe",
        ],
        [
          4603,
          10522,
          "a1be509febef1b10",
          "5ed6d4b1d9005eaa",
          "754f666d8ec8f290",
        ],
      ]
    `);
  }, 60_000);

  it("answers whole cards in one call: every result, and what the record holds then", () => {
    const home = copyOf(few), found = [];
    for (const at of [0, 1, 8]) {
      const card = read(home, (db) => careerCards(db, { limit: 100 })).cards[at]!;
      const results = answer(home, answersTo(card)), count = (state: string) => results.filter((one) => one.state === state).length;
      found.push([card.employer, count("saved"), count("changed"), count("conflict"), digest(results)]);
    }
    expect([...found, record(home)]).toMatchInlineSnapshot(`
      [
        [
          "Quarry Firm 18",
          45,
          3,
          4,
          "b9256b889d0cc8fa",
        ],
        [
          "Quarry Firm 1",
          34,
          6,
          2,
          "3bc613c99b5749c7",
        ],
        [
          "Quarry Firm 7",
          45,
          1,
          3,
          "cdfcb56cadb1affa",
        ],
        "3bb22bf113f8f2c5",
      ]
    `);
    expect(digest(read(home, (db) => careerCards(db, { limit: 100 })))).toMatchInlineSnapshot(`"f97f576a4f2baac9"`);
  }, 120_000);

  it("gives a line in one call what it gets in a call of its own", () => {
    const together = copyOf(few), apart = copyOf(few);
    for (const at of [2, 5]) {
      const lines = answersTo(read(together, (db) => careerCards(db, { limit: 100 })).cards[at]!).slice(0, 25);
      expect(answer(together, lines)).toEqual(lines.flatMap((line) => answer(apart, [line])));
    }
    expect(record(together)).toBe(record(apart));
  }, 120_000);

  it("corrects the groups after every answer to what a new reading gives", () => {
    const home = copyOf(few);
    read(home, (db) => {
      const kept = groupLines(db);
      let stored = 0, employers = 0;
      // The biggest card each time, a line further on: an answer to its employer moves every line of it.
      for (let at = 0; at < 40; at += 1) {
        const group = kept.groups[at % 4]!, line = group.lines[(at * 7) % Math.min(group.lines.length, 12)]!;
        const [result] = answer(home, [{ key: line.key, yes: at % 4 !== 1, ...(at % 4 === 1 ? {} : { from: line.items[0]?.from ?? null, to: null }) }]);
        if (result!.state !== "saved") continue;
        stored += 1;
        if (line.kind === "employer") employers += 1;
        kept.settle(group.key, line.items.map((item) => item.id));
        expect(kept.groups, `after answer ${at}`).toEqual(groupLines(db).groups);
      }
      expect(stored).toBeGreaterThan(25);
      expect(employers).toBeGreaterThan(2);
    });
  }, 60_000);

  it("reads again when somebody else changed the twin, or put another in its place, between two lines", () => {
    const cards = (home: string) => read(home, (db) => careerCards(db, { limit: 100 })).cards;
    /** The lines, with something that happens after the first was stored and before the second is looked at. */
    const meanwhile = (lines: LineAnswer[], then: () => void): LineAnswer[] => {
      let looked = 0;
      const second = lines[1]!;
      return Object.defineProperty([...lines], 1, { get: () => { if (++looked === 2) then(); return second; } });
    };
    const home = copyOf(few), [first, second, third] = cards(home)[0]!.lines.filter((line) => line.ids.length > 1).map((line) => ({ key: line.key, yes: false }));
    const ids = cards(home)[0]!.lines.find((line) => line.key === second!.key)!.ids;
    expect(answer(home, meanwhile([first!, second!, third!], () => write(home, (db) => { db.prepare("DELETE FROM suggestions WHERE id = ?").run(ids[0]!); }))).map((one) => one.state)).toEqual(["saved", "changed", "saved"]);

    // A backup brought back: the answers after it go into the twin that is there now.
    const swapped = copyOf(few), other = copyOf(few), before = record(other);
    expect(answer(swapped, meanwhile([first!, second!], () => fs.renameSync(twinDbPath(other), twinDbPath(swapped)))).map((one) => one.state)).toEqual(["saved", "saved"]);
    expect(record(swapped)).not.toBe(before);
    // Only the second line: the first went into the twin that was put away.
    expect(read(swapped, (db) => db.prepare("SELECT count(*) AS n FROM suggestions WHERE state = 'no'").get()!.n)).toBe(ids.length);
  }, 60_000);

  it("says of two lines that are one job what it said before", () => {
    const home = path.join(root, "one-job");
    makeLoad(home, 0);
    const say = (name: string, more: object) => suggest(home, { source: addDocument(home, { name: `${name}.txt`, text: `${name}, a paper of its own` }, { now: NOW }).link, passage: name, change: { do: "fact", kind: "role", name: "Bellfounder", employer: "Tolling Yard", ...more } }, { now: NOW });
    say("one", { from: "2010", to: "2012" }); say("two", { from: "2014", to: "2016" }); say("three", { from: "2011", to: "2015" }); say("four", { from: "2010" }); say("five", {});
    say("six", { kind: "employer", name: "Tolling Yard", employer: undefined });
    const lines = read(home, (db) => careerCards(db, { limit: 100 })).cards.find((card) => card.employer === "Tolling Yard")!.lines;
    const tries = (order: number[], yes: boolean) => answer(copyOf(home), order.map((at) => ({ key: lines[at]!.key, yes, ...(yes ? { from: "2010", to: "2012" } : {}) }))).map((one) => `${one.state}${one.message ? `: ${one.message}` : ""}`);
    expect(lines.map((line) => [line.kind, line.ids.length, line.unplaced])).toMatchInlineSnapshot(`
      [
        [
          "employer",
          1,
          false,
        ],
        [
          "role",
          2,
          false,
        ],
        [
          "role",
          1,
          true,
        ],
        [
          "role",
          1,
          true,
        ],
        [
          "role",
          1,
          false,
        ],
      ]
    `);
    expect([tries([0, 1, 2, 3, 4], true), tries([4, 3, 2, 1, 0], true), tries([1, 2, 3, 4, 0], false)]).toMatchInlineSnapshot(`
      [
        [
          "saved",
          "saved",
          "conflict: A fact on file already says this, with these dates. Change the dates, or look at that fact first",
          "conflict: A fact on file already says this, with these dates. Change the dates, or look at that fact first",
          "conflict: A fact on file already says this, with these dates. Change the dates, or look at that fact first",
        ],
        [
          "saved",
          "changed: This line changed since it was shown. Look at it again",
          "changed: This line changed since it was shown. Look at it again",
          "changed: This line changed since it was shown. Look at it again",
          "changed: This line changed since it was shown. Look at it again",
        ],
        [
          "saved",
          "changed: This line changed since it was shown. Look at it again",
          "changed: This line changed since it was shown. Look at it again",
          "changed: This line changed since it was shown. Look at it again",
          "saved",
        ],
      ]
    `);
  }, 60_000);

  it("keeps what a reading of 90 suggestions kept", async () => {
    const { home, outcome } = await readNinety();
    expect(outcome.ties).toBe(0);
    expect([outcome.suggestions.length, outcome.repeats, outcome.dropped, digest({ ...outcome, ties: undefined }), record(home)]).toMatchInlineSnapshot(`
      [
        74,
        16,
        0,
        "e49ad7aaef3f4b29",
        "c677e6a21b4d0338",
      ]
    `);
  }, 60_000);
});

/** A paper of 90 lines, and a model that suggests something of each, at most 30 for a part of the paper. */
async function readNinety() {
  const home = copyOf(few);
  const words = Array.from({ length: 90 }, (_, at) => `Line ${at}: ${at % 3 ? "made" : "earned"} thing ${at % 40} in the yard. ${"It took a winter. ".repeat(20)}`);
  const { id } = addDocument(home, { name: "ninety.txt", text: words.join("\n") }, { now: NOW });
  const suggestions = words.map((passage, at) => ({ passage: passage.slice(0, 60), ...(at % 3 === 0 ? { do: "fact", kind: "certification", name: `Yard Certificate ${at % 7}`, issuer: `Guild ${at % 2}` } : at % 3 === 1 ? { do: "fact", kind: "skill", name: `Thing ${at % 40}` } : { do: "level", kind: "skill", name: `Thing ${at % 40}`, level: "advanced" }) }));
  const count = asked(/kind'\) = 'certification'$/, /FROM suggestions WHERE state='no'/);
  const outcome = await readDocument(home, id, fakeModel([0, 30, 60, 90].map((at) => JSON.stringify({ suggestions: suggestions.slice(at, at + 30) }))), { now: NOW });
  const counted = count();
  vi.restoreAllMocks();
  return { home, outcome, counted };
}

describe("the work is done once", () => {
  it("reads and groups what waits once for a card of 20 lines", () => {
    const home = copyOf(few), card = read(home, (db) => careerCards(db, { limit: 100 })).cards[0]!;
    const parse = vi.spyOn(KeptChangeSchema, "parse"), count = asked(/FROM suggestions WHERE state = 'waiting' ORDER BY id$/);
    expect(answer(home, answersTo(card).slice(0, 20)).filter((one) => one.state === "saved").length).toBeGreaterThan(10);
    expect(count()).toEqual([1]);
    // Each row is parsed for the grouping, and those that are answered again for the yes. Never every row for every line.
    expect(parse.mock.calls.length).toBeLessThan(FEW * 5);
  }, 60_000);

  /** How many rows are parsed and how many statements are made ready: the work, whatever else the computer does. */
  const work = (run: (db: DatabaseSync) => unknown) => read(many, (db) => {
    const parsed = vi.spyOn(KeptChangeSchema, "parse"), made = asked(/./);
    run(db);
    const counted = { parsed: parsed.mock.calls.length, made: made()[0]! };
    vi.restoreAllMocks();
    return counted;
  });
  it("reads for a page of 50 only what can stand against it", () => {
    for (const after of [undefined, "s15000"]) {
      // Before rt-56: 53,454 and 53,458 rows parsed, 36,147 and 31,848 statements.
      // With rt-63 leaving card-kind facts out of listWaiting, a page of 50 packs ~7 of the 8 role denials in career-load (~12k opposing role rows).
      const { parsed, made } = work((db) => listWaiting(db, { limit: 50, ...(after ? { after } : {}) }));
      expect(parsed).toBeLessThan(15_000);
      expect(made).toBeLessThan(10_000);
    }
  }, 60_000);

  it("makes the career cards without asking again for every place", () => {
    // Before: 70,967 rows parsed, 21,795 statements.
    const { parsed, made } = work((db) => careerCards(db));
    expect(parsed).toBeLessThan(2 * MANY);
    expect(made).toBeLessThan(5000);
  }, 60_000);

  it("makes the next talk of a review from one reading of what waits", () => {
    const { parsed, made } = work((db) => nextTalk(db));
    expect(parsed).toBeLessThan(2 * MANY);
    // Before: 163,176 statements, some for every row. Now one or two for each different thing that is named.
    expect(made).toBeLessThan(20_000);
  }, 60_000);

  it("makes one batch for a reading of 90 suggestions", async () => {
    expect((await readNinety()).counted).toEqual([1, 1]);
  }, 60_000);

  it("makes one batch for the answers of an interview that was held", () => {
    const home = copyOf(few), recording = startInterview(home, { now: NOW });
    holdRecording(home, recording);
    for (const text of ["I made the first one of clay.", "The second one was made of glass.", "The third one is of wool."]) answerShown(home, { text, about: { kind: "project", name: text.split(" ").at(-1)! }, moveOn: true }, { now: NOW });
    releaseRecording(home, recording);
    const waits = () => read(home, (db) => Number(db.prepare("SELECT count(*) AS n FROM suggestions WHERE from_source LIKE ?").get(`sosia:recording/${recording}#%`)!.n));
    expect(waits()).toBe(0);
    const count = asked(/FROM suggestions WHERE state='no'/);
    catchUp(home, recording, { now: NOW });
    expect(count()).toEqual([1]);
    expect(waits()).toBe(3);
  }, 60_000);
});

/**
 * The limits are 0.5 s for a page of 50 and 1 s for the cards, the next talk and the next question, measured at a quiet moment (the
 * numbers are in the pull request of rt-56). Processor time stretches too when every core is shared, so here each has twice that;
 * what tells a slow way of doing it from a fast one on any computer is the count of the work above.
 */
describe(`the time it takes, at ${MANY.toLocaleString("en")} waiting`, () => {
  /** The processor time of the best of three tries, as it would be at rest (at-rest.ts): a busy computer stretches the clock on the wall far more. */
  function cpu(run: () => unknown): number {
    return atRest("processor", () => Math.min(...[1, 2, 3].map(() => took("processor", run))));
  }
  it("a page of 50 with what is against it, and the career cards", () => {
    read(many, (db) => {
      expect(cpu(() => listWaiting(db, { limit: 50 }))).toBeLessThan(1000);
      expect(cpu(() => listWaiting(db, { limit: 50, after: "s15000" }))).toBeLessThan(1000);
      expect(cpu(() => careerCards(db))).toBeLessThan(2000);
    });
  }, 60_000);

  it("the next talk of a review", () => {
    read(many, (db) => expect(cpu(() => nextTalk(db))).toBeLessThan(2000));
  }, 60_000);

  it("the next question of an interview", () => {
    const home = copyOf(many);
    startInterview(home, { now: NOW });
    expect(cpu(() => { answerShown(home, { text: "Two of us made it in one winter." }, { now: NOW }); read(home, (db) => questionsView(db, { now: NOW })); })).toBeLessThan(2000);
  }, 60_000);
});
