// What a held recording hides, whichever program it came from: one that may be private hides what is known only from it,
// and the owner is told how much and can decide; a voice nobody named hides words and no fact. All names are made up.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { hiddenFacts } from "../hidden-facts.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { reindexRecording } from "../index-recordings.ts";
import { forModel } from "../model/for-model.ts";
import { listEvidence, listFacts, listRecordings, openSource, readRecording } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { addDocument, addTranscript, holdRecording, nameSpeaker, releaseRecording, unnameSpeaker, write } from "../record.ts";
import { find, open, prove, status } from "../twin.ts";
import { read } from "./interview-fixture.ts";

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW }, OWNER = "Juno Pell", FACT = "Raku Firing", WORDS = "I did the raku firing zanderfish";
let root: string, home: string;
const made = (mode: "own" | "mirror" = "own"): void => {
  home = path.join(root, mode);
  const db = createTwin(twinDbPath(home), mode);
  setMeta(db, "owner_names", JSON.stringify([OWNER]));
  db.close();
};
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-recordings-")); made(); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const said = (speaker: string, more = ""): string => `# Talk\n\n## Transcript\n\n- [0:05] **${speaker}:** ${WORDS}.${more}\n- [0:09] **Marlow Fenwick:** Go on.\n`;
const PRIVATE = "\n- [0:07] **Marlow Fenwick:** After the biopsy.";
const raw = (): DatabaseSync => new DatabaseSync(twinDbPath(home));
/** One that came with an import, as the import leaves it, and a fact known only from it. */
function imported(source: string, body: string, title = "Studio call", fact = FACT, db = raw()): { id: number; fact: number } {
  try {
    const id = Number(db.prepare("INSERT INTO episodes (source, external_id, title, body, content_hash, occurred_at, ingested_at, updated_at, metadata) VALUES (?, ?, ?, ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '{}')").run(source, `${source}-1`, title, body, `hash-${source}`).lastInsertRowid);
    if (source === "circleback") reindexRecording(db, id, [OWNER]);
    return { id, fact: known(db, `episode:${source}:${source}-1`, fact) };
  } finally { db.close(); }
}
function known(db: DatabaseSync, source: string, name = FACT, passage = WORDS): number {
  const node = upsertCareerNode({ kind: "skill", name, summary: `${name} zanderfish` }, { db, now: NOW });
  addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source, passage }, { db, now: NOW });
  db.exec("DELETE FROM find_index");
  indexFacts(db);
  return node.id;
}
/** Whether the fact shows, asked at the owner's list, the search, opening it, what a model is given, and prove. */
const shows = (fact: number, name = FACT): boolean => read(home, (db) => {
  const answers = [
    listFacts(db, {}).items.some((one) => one.name === name), find(db, name).some((hit) => hit.link === `sosia:fact/${fact}`),
    JSON.stringify(open(db, `sosia:fact/${fact}`)).includes(name),
    JSON.stringify(forModel({ tool: "open", result: open(db, `sosia:fact/${fact}`) })).includes(name), prove(db, name).answer !== "unknown",
  ];
  expect(new Set(answers).size, JSON.stringify(answers)).toBe(1);
  return answers[0]!;
});
const wordsShow = (fact: number): boolean => read(home, (db) => JSON.stringify([listEvidence(db, { fact }), openSource(db, `sosia:fact/${fact}`), find(db, "zanderfish"), open(db, `sosia:fact/${fact}`)].map((one) => JSON.stringify(one).replaceAll(`${FACT} zanderfish`, ""))).includes("zanderfish"));
const hidden = () => read(home, (db) => { const { all, by } = hiddenFacts(db); return { all, by: Object.fromEntries(by) }; });
const whole = (id: number) => read(home, (db) => readRecording(db, id)!);

describe.each(["circleback", "zoom"])("a recording from %s", (source) => {
  it("whose owner's voice is not named hides its words and no fact", () => {
    const { id, fact } = imported(source, said("Speaker 1"));
    expect(whole(id)).toMatchObject({ held: "owner's voice not named", turns: null, hiddenFacts: 0, canChange: true, released: false, heldByOwner: false });
    expect(shows(fact)).toBe(true);
    expect(wordsShow(fact)).toBe(false);
    expect(hidden()).toEqual({ all: 0, by: {} });
    nameSpeaker(home, id, "Speaker 1");
    expect(whole(id).held).toBeNull();
    expect(wordsShow(fact)).toBe(true);
    unnameSpeaker(home, id, "Speaker 1");
    expect(whole(id).held).toBe("owner's voice not named");
    expect(shows(fact)).toBe(true);
  });

  it("that may be private hides what is known only from it, says how many, and shows it when the owner says it is not", () => {
    const { id, fact } = imported(source, said(OWNER, PRIVATE)), link = `sosia:recording/${id}`;
    expect(shows(fact)).toBe(false);
    expect(hidden()).toEqual({ all: 1, by: { [link]: 1 } });
    expect(whole(id)).toMatchObject({ held: "may be private", turns: null, hiddenFacts: 1 });
    expect(JSON.stringify(whole(id))).not.toMatch(/Raku|zanderfish|Studio/);
    expect(read(home, (db) => listRecordings(db, {}).items.find((one) => one.link === link))).toMatchObject({ held: "may be private" });
    expect(releaseRecording(home, id).held).toBeNull();
    expect(shows(fact)).toBe(true);
    expect(wordsShow(fact)).toBe(true);
    expect(hidden().all).toBe(0);
    expect(whole(id)).toMatchObject({ held: null, released: true, hiddenFacts: 0 });
    expect(holdRecording(home, id).held).toBe("held by the owner");
    expect(shows(fact)).toBe(false);
    expect(whole(id)).toMatchObject({ held: "held by the owner", heldByOwner: true, released: false, hiddenFacts: 1 });
    releaseRecording(home, id);
    expect(shows(fact)).toBe(true);
  });

  it("that may be private and names no owner: not private shows the facts, naming the voice shows the words", () => {
    const { id, fact } = imported(source, said("Speaker 1", PRIVATE));
    expect(shows(fact)).toBe(false);
    expect(read(home, (db) => readRecording(db, id, { show: true }))).toMatchObject({ searched: source === "circleback", speakers: [{ name: "Speaker 1", owner: false, said: false }, { name: "Marlow Fenwick", owner: false, said: false }] });
    expect(releaseRecording(home, id).held).toBe("owner's voice not named");
    expect(shows(fact)).toBe(true);
    expect(wordsShow(fact)).toBe(false);
    expect(nameSpeaker(home, id, "Speaker 1").held).toBeNull();
    expect(wordsShow(fact)).toBe(true);
    expect(whole(id)).toMatchObject({ speakers: [{ name: "Speaker 1", owner: true, said: true }, { owner: false, said: false }] });
    expect(() => nameSpeaker(home, id, "Nobody Here")).toThrow(/No one called/);
  });

  it("the owner holds themselves, though nothing in it looks private", () => {
    const { id, fact } = imported(source, said(OWNER));
    expect(shows(fact)).toBe(true);
    holdRecording(home, id);
    expect(shows(fact)).toBe(false);
    expect(hidden().by).toEqual({ [`sosia:recording/${id}`]: 1 });
  });

  it("in a copy of another program's twin: hidden and counted, and nothing there can be changed", () => {
    made("mirror");
    const { id, fact } = imported(source, said(OWNER, PRIVATE));
    expect(shows(fact)).toBe(false);
    expect(hidden().all).toBe(1);
    expect(whole(id)).toMatchObject({ held: "may be private", hiddenFacts: 1, canChange: false });
    for (const change of [releaseRecording, holdRecording]) expect(() => change(home, id)).toThrow();
    expect(shows(fact)).toBe(false);
  });
});

it("a note another program wrote, never spoken, can be held back for what it says and let go", () => {
  const { id, fact } = imported("notes", "Before the biopsy I did the raku firing zanderfish.");
  expect(shows(fact)).toBe(false);
  expect(whole(id)).toMatchObject({ held: "may be private", hiddenFacts: 1 });
  releaseRecording(home, id);
  expect(shows(fact)).toBe(true);
  expect(whole(id)).toMatchObject({ released: true, hiddenFacts: 0 });
});

it("the decision lasts when the same recording comes in again", () => {
  const input = { name: "talk.txt", text: `${OWNER}: ${WORDS}.\nMarlow Fenwick: After the biopsy.`, date: "2026-01-02" };
  const first = addTranscript(home, input, at) as { id: number; held: string | null };
  expect(first.held).toBe("may be private");
  const fact = write(home, (db) => known(db, `sosia:recording/${first.id}#turn=0`));
  expect(shows(fact)).toBe(false);
  releaseRecording(home, first.id);
  expect(addTranscript(home, input, at)).toMatchObject({ id: first.id, added: false, held: null });
  expect(shows(fact)).toBe(true);
  holdRecording(home, first.id);
  expect(addTranscript(home, input, at)).toMatchObject({ id: first.id, added: false, held: "held by the owner" });
  expect(shows(fact)).toBe(false);
});

it("counts a fact two held sources hold back once in all and for each, a paper and a recording alike", () => {
  const { id, fact } = imported("zoom", said(OWNER, PRIVATE));
  const paper = addDocument(home, { name: "held.txt", text: "Raku kiln, two seasons" }, at);
  write(home, (db) => { known(db, `${paper.link}#line=1`, FACT, "Raku kiln, two seasons"); });
  expect(shows(fact)).toBe(true);
  holdPaper(home, paper.id);
  expect(hidden()).toEqual({ all: 1, by: { [`sosia:recording/${id}`]: 1, [paper.link]: 1 } });
  releasePaper(home, paper.id);
  expect(hidden()).toEqual({ all: 0, by: {} });
});

describe("the app", () => {
  let close: (() => Promise<void>) | null = null;
  afterEach(async () => { await close?.(); close = null; });
  async function start(): Promise<(method: "GET" | "POST", route: string, body?: unknown) => Promise<{ status: number; json: any }>> {
    const session = new Session(), server = await startServer({ home, session });
    close = () => server.close();
    let key = "";
    const ask = (method: "GET" | "POST", route: string, body?: unknown) => new Promise<{ status: number; json: any }>((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port: server.port, method, path: route, headers: { host: `127.0.0.1:${server.port}`, origin: `http://127.0.0.1:${server.port}`, ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) } }, (res) => {
        let text = "";
        res.setEncoding("utf8").on("data", (part) => (text += part)).on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(text) }));
      });
      req.on("error", reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
    key = (await ask("POST", "/api/start", { code: session.pageCode })).json.key;
    return ask;
  }

  it("tells the owner the numbers, and takes the decision on a recording from any program", async () => {
    const { id } = imported("zoom", said("Speaker 1", PRIVATE)), paper = addDocument(home, { name: "held.txt", text: "Slip casting" }, at);
    write(home, (db) => { known(db, `${paper.link}#line=1`, "Slip Casting"); });
    holdPaper(home, paper.id);
    const ask = await start(), row = async () => (await ask("GET", "/api/recordings")).json.items[0];
    expect((await ask("GET", "/api/status")).json.twin.hiddenFacts).toBe(2);
    expect(await row()).toMatchObject({ held: "may be private", hiddenFacts: 1 });
    expect((await ask("GET", "/api/papers/held")).json.items).toMatchObject([{ link: paper.link, hiddenFacts: 1 }]);
    expect((await ask("GET", "/api/added")).json.items.find((one: any) => one.id === paper.id && one.kind === "document")).toMatchObject({ hiddenFacts: 1 });
    expect(await ask("POST", `/api/recordings/${id}/release`)).toMatchObject({ status: 200, json: { held: "owner's voice not named" } });
    expect(await ask("POST", `/api/recordings/${id}/speaker`, { speaker: "Speaker 1" })).toMatchObject({ status: 200, json: { held: null } });
    expect((await ask("GET", "/api/status")).json.twin.hiddenFacts).toBe(1);
    expect(await ask("POST", `/api/recordings/${id}/hold`)).toMatchObject({ status: 200, json: { held: "held by the owner" } });
    expect(await row()).toMatchObject({ held: "held by the owner", hiddenFacts: 1 });
    expect((await ask("POST", "/api/recordings/999/release")).status).toBe(404);
  });

  it("refuses the decision in a copy of another program's twin", async () => {
    made("mirror");
    const { id } = imported("circleback", said(OWNER, PRIVATE)), ask = await start();
    expect((await ask("GET", `/api/recordings/${id}`)).json).toMatchObject({ canChange: false, hiddenFacts: 1 });
    expect(await ask("POST", `/api/recordings/${id}/release`)).toMatchObject({ status: 409, json: { error: { code: "mirror" } } });
  });

  it("says the number to nobody but the owner", () => {
    imported("zoom", said(OWNER, PRIVATE));
    expect(JSON.stringify(read(home, (db) => status(db)))).not.toContain("hiddenFacts");
  });
});
