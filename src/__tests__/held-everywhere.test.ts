// One question, asked everywhere: whatever `sourceHeld` holds, no reader shows and no yes stores, and once it is let
// go its words are back. Every person, firm and recording here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { answerCard, careerCards } from "../career-cards.ts";
import { heldOf } from "../check/score.ts";
import { addSide, openChoices, setPieceSide } from "../choices.ts";
import { themes } from "../connections.ts";
import { DEMO_OWNER, makeDemo } from "../demo.ts";
import { askForOthers, chooseSeen, othersView } from "../for-others.ts";
import { addCareerEvidence, linkCareerNodes, listCareerFacets, upsertCareerNode } from "../graph/index.ts";
import { heldEvidence, holdEvidence } from "../held.ts";
import { openTwin } from "../home.ts";
import { answerQuestion, startInterview } from "../interview/session.ts";
import { forModel } from "../model/for-model.ts";
import { listEvidence, listFacts, listRecordings, listWaiting, openSource } from "../owner.ts";
import { accept, addDocument, addTranscript, decide, DecisionError, holdRecording, listSuggestions, releaseRecording, sayYesToFact, suggest, takeBack, write } from "../record.ts";
import { sourceHeld } from "../recording-hold.ts";
import { nextTalk } from "../review.ts";
import { infoOf, pieces, sidesView } from "../sides.ts";
import { find, open, prove, status } from "../twin.ts";
import { read, waiting, weaver } from "./interview-fixture.ts";

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-everywhere-"));
  home = path.join(root, "twin");
  makeDemo({ home });
  write(home, (db) => { db.exec("UPDATE career_nodes SET confirmation_state = 'owner_confirmed' WHERE kind IN ('employer','role','project','outcome'); DELETE FROM suggestions"); });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW };
/** Only the source says this word. */
const SECRET = "xylophone99";
const WORDS = `I was a ${SECRET} potter`;
const talk = `# Talk\n\n## Transcript\n\n- [0:05] **${DEMO_OWNER}:** ${WORDS} at Quill Kilns.\n`;

const episode = (db: DatabaseSync, source: string, externalId: string, title: string, body: string, id?: number): number =>
  Number(db.prepare("INSERT INTO episodes (id, source, external_id, title, body, content_hash, occurred_at, ingested_at, updated_at, metadata) VALUES (?, ?, ?, ?, ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '{}')").run(id ?? null, source, externalId, title, body, `hash-${externalId}`).lastInsertRowid);

/** A source that waits: its link, why, and what lets it go. */
interface Waits { link: string; why: string; free: () => void }
const states: Array<[string, () => Waits]> = [
  ["held by the owner", () => {
    const { id, link } = addTranscript(home, { name: "talk.txt", text: `${DEMO_OWNER}: ${WORDS} at Quill Kilns.`, date: "2026-01-02" }, at) as { id: number; link: string };
    holdRecording(home, id);
    return { link: `${link}#turn=0`, why: "held by the owner", free: () => { releaseRecording(home, id); } };
  }],
  ["held by the owner, named by its program", () => {
    const id = write(home, (db) => episode(db, "circleback", "cb-1", "Studio call", talk));
    holdRecording(home, id);
    return { link: "episode:circleback:cb-1", why: "held by the owner", free: () => { releaseRecording(home, id); } };
  }],
  ["maybe private and unchecked", () => {
    const id = write(home, (db) => episode(db, "zoom", "z-1", "Therapist session", talk));
    return { link: `sosia:recording/${id}#turn=0`, why: "may be private", free: () => write(home, (db) => { db.prepare("UPDATE episodes SET title = 'Studio call' WHERE id = ?").run(id); }) };
  }],
  ["maybe private and unchecked, named by its program", () => {
    const id = write(home, (db) => episode(db, "zoom", "z-1", "Therapist session", talk));
    return { link: "episode:zoom:z-1", why: "may be private", free: () => write(home, (db) => { db.prepare("UPDATE episodes SET title = 'Studio call' WHERE id = ?").run(id); }) };
  }],
  ["without a transcript", () => {
    const id = write(home, (db) => episode(db, "circleback", "cb-2", "Studio call", ""));
    return { link: "episode:circleback:cb-2", why: "no transcript", free: () => write(home, (db) => { db.prepare("INSERT INTO passages (recording_id, seq, speaker, text, own) VALUES (?, 0, ?, ?, 1)").run(id, DEMO_OWNER, WORDS); }) };
  }],
  ["not here", () => ({ link: "sosia:recording/99999#turn=0", why: "its recording cannot be found", free: () => write(home, (db) => { episode(db, "zoom", "z-2", "Studio call", talk, 99999); }) })],
  ["not here, named by its program", () => ({ link: "episode:zoom:gone", why: "its recording cannot be found", free: () => write(home, (db) => { episode(db, "zoom", "gone", "Studio call", talk); }) })],
];

/** A job on file without the owner's yes, that only this source is evidence of. */
const filed = (source: string): number => write(home, (db) => {
  const employer = upsertCareerNode({ kind: "employer", name: "Quill Kilns", confirmationState: "owner_confirmed" }, { db, now: NOW });
  const made = upsertCareerNode({ kind: "role", name: "Potter" }, { db, now: NOW });
  linkCareerNodes({ fromId: made.id, toId: employer.id, relation: "role_at" }, { db, now: NOW });
  addCareerEvidence({ nodeId: made.id }, { sourceKind: "document", source, passage: WORDS }, { db, now: NOW });
  return made.id;
});
/** A waiting suggestion from this source, as an import can leave one whatever its source. */
const waits = (source: string): number => write(home, (db) => Number(db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, ?, ?, ?)").run(
  source, JSON.stringify({ do: "fact", kind: "role", name: `${SECRET} Smith`, employer: "Quill Kilns" }), WORDS, `print-${source}`, NOW).lastInsertRowid));

/** Everything that shows or hands on words, by name. */
function everywhere(fact: number): Record<string, unknown> {
  const choices = openChoices(home);
  try {
    return read(home, (db) => {
      const evidence = (db.prepare("SELECT id FROM career_evidence WHERE target = ? ORDER BY id").get(`node:${fact}`) as { id: number }).id;
      return {
        listWaiting: listWaiting(db, { limit: 200 }), nextTalk: nextTalk(db), careerCards: careerCards(db, { limit: 100 }),
        listEvidence: listEvidence(db, { fact }), listFacts: listFacts(db, { kind: "role" }),
        openFact: open(db, `sosia:fact/${fact}`), openEvidence: open(db, `sosia:evidence/${evidence}`), openSource: [openSource(db, `sosia:fact/${fact}`), openSource(db, `sosia:evidence/${evidence}`)],
        forModel: forModel({ tool: "open", result: open(db, `sosia:fact/${fact}`) }),
        forOthers: [askForOthers(db, choices, { tool: "open", link: `sosia:evidence/${evidence}` }), askForOthers(db, choices, { tool: "open", link: `sosia:fact/${fact}` }), othersView(db, choices)],
        sides: [sidesView(db, choices, { list: 5000 }), [...pieces(db)].filter((piece) => piece === `sosia:evidence/${evidence}`)],
        themes: themes(db).filter((theme) => theme.name === "Potter"),
        find: find(db, SECRET),
      };
    });
  } finally { choices.close(); }
}

describe.each(states)("a source %s", (_what, make) => {
  it("shows its words nowhere, and gives them back once it is let go", () => {
    const { link, why, free } = make();
    expect(read(home, (db) => sourceHeld(db, link))).toBe(why);
    const fact = filed(link), id = waits(link);
    // A yes to the fact indexes its evidence again: not this one.
    sayYesToFact(home, fact, at);
    write(home, (db) => { db.prepare("UPDATE career_nodes SET confirmation_state = 'proposed' WHERE id = ?").run(fact); });
    const choices = openChoices(home);
    try { read(home, (db) => { const piece = `sosia:evidence/${(db.prepare("SELECT id FROM career_evidence WHERE target = ?").get(`node:${fact}`) as { id: number }).id}`; chooseSeen(db, choices, piece, "public"); }); } finally { choices.close(); }
    for (const [where, seen] of Object.entries(everywhere(fact))) expect(JSON.stringify(seen), where).not.toContain(SECRET);
    expect(read(home, (db) => listWaiting(db)).items.find((row) => row.id === id)).toMatchObject({ held: why, label: null, passage: null, change: null });
    expect(read(home, (db) => heldOf(db)).texts).toContain(WORDS);

    // Nothing was deleted, so nothing has to be added again.
    free();
    expect(read(home, (db) => sourceHeld(db, link))).toBeNull();
    const back = everywhere(fact);
    for (const where of ["listWaiting", "nextTalk", "careerCards", "listEvidence", "openFact", "openEvidence", "openSource", "forModel", "forOthers"]) expect(JSON.stringify(back[where]), where).toContain(SECRET);
    // The next write to the fact puts it in the index; letting a recording go does so at once.
    if (why !== "held by the owner") sayYesToFact(home, fact, at);
    expect(read(home, (db) => find(db, SECRET)).map((hit) => hit.kind)).toContain("evidence");
  });

  it("is not taken in by a yes that was sent anyway", () => {
    const { link, free } = make(), id = waits(link);
    const before = read(home, (db) => JSON.stringify([db.prepare("SELECT * FROM career_nodes").all(), db.prepare("SELECT * FROM career_evidence").all(), db.prepare("SELECT * FROM suggestions").all()]));
    expect(() => accept(home, [id], at)).toThrow(DecisionError);
    expect(() => decide(home, { yes: [{ id }], now: NOW })).toThrow(DecisionError);
    expect(read(home, (db) => JSON.stringify([db.prepare("SELECT * FROM career_nodes").all(), db.prepare("SELECT * FROM career_evidence").all(), db.prepare("SELECT * FROM suggestions").all()]))).toBe(before);
    free();
    const [yes] = accept(home, [id], at);
    expect(read(home, (db) => JSON.stringify(open(db, yes!.link)))).toContain(WORDS);
    takeBack(home, id);
    expect(read(home, (db) => find(db, SECRET, { kind: "fact" }))).toEqual([]);
    expect(read(home, (db) => listSuggestions(db, "waiting")).map((row) => row.id)).toEqual([id]);
  });
});

describe("letting go and taking back", () => {
  it("leaves every reader as it was when a recording is held and let go", () => {
    const { link, free } = states[0]![1]();
    free();
    const fact = filed(link);
    waits(link);
    // The yes puts the evidence in the index.
    sayYesToFact(home, fact, at);
    const before = everywhere(fact), counts = read(home, (db) => status(db)), index = () => read(home, (db) => db.prepare("SELECT text, link, kind FROM find_index ORDER BY link, text").all().map((row) => ({ ...row })));
    const indexed = index();
    holdRecording(home, link.split("#")[0]!);
    expect(JSON.stringify(everywhere(fact))).not.toContain(SECRET);
    expect(read(home, (db) => status(db)).heldEvidence).toBe(counts.heldEvidence + 1);
    releaseRecording(home, link.split("#")[0]!);
    expect(everywhere(fact)).toEqual(before);
    expect(index()).toEqual(indexed);
  });

  it("takes a yes back while its recording is held, and its words stay hidden", () => {
    const { link, free } = states[0]![1]();
    free();
    const id = waits(link), [yes] = accept(home, [id], at);
    holdRecording(home, link.split("#")[0]!);
    takeBack(home, id);
    expect(read(home, (db) => open(db, yes!.link))).toBeNull();
    const row = () => read(home, (db) => listWaiting(db)).items.find((item) => item.id === id);
    expect(row()).toMatchObject({ held: "held by the owner", passage: null, change: null });
    releaseRecording(home, link.split("#")[0]!);
    expect(row()).toMatchObject({ held: null, passage: WORDS });
  });

  it("holds the other side of a dispute, on file and waiting", () => {
    const denied = "episode:circleback:gone";
    const fact = filed("letter");
    write(home, (db) => {
      addCareerEvidence({ nodeId: fact }, { sourceKind: "document", source: denied, passage: `Never a ${SECRET}`, stance: "denies" }, { db, now: NOW });
      db.prepare("UPDATE career_evidence SET passage = 'Potter at Quill Kilns' WHERE source = 'letter'").run();
      db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, ?, 'no-print', ?)").run(denied, JSON.stringify({ do: "evidence", kind: "role", name: "Potter", stance: "denies" }), `Not a ${SECRET}`, NOW);
    });
    const { link } = addDocument(home, { name: "cv.txt", text: "Potter at Quill Kilns" }, at);
    suggest(home, { source: `${link}#line=1`, change: { do: "fact", kind: "role", name: "Potter", employer: "Quill Kilns" }, passage: "Potter at Quill Kilns" }, at);
    const page = read(home, (db) => listWaiting(db)), row = page.items.find((item) => item.from === `${link}#line=1`)!;
    expect(row.against).toMatchObject([{ held: "its recording cannot be found", says: null, source: null }, { held: "its recording cannot be found", says: null, source: null }]);
    expect(JSON.stringify(page)).not.toContain(SECRET);
  });

  it("a side chosen for a piece does not show it once its recording is held", () => {
    const { link, free } = states[0]![1]();
    free();
    const fact = filed(link), choices = openChoices(home);
    try {
      const piece = read(home, (db) => `sosia:evidence/${(db.prepare("SELECT id FROM career_evidence WHERE target = ?").get(`node:${fact}`) as { id: number }).id}`), recording = link.split("#")[0]!;
      const side = addSide(choices, { name: "Work", tone: "plain" }).id;
      read(home, (db) => { for (const one of [piece, recording]) setPieceSide(choices, one, side, infoOf(db, one, false)!.print); });
      const titles = () => read(home, (db) => sidesView(db, choices).pieces.map((one) => one.title));
      const before = titles();
      expect(before.join()).toContain("talk");
      holdRecording(home, recording);
      expect(titles()).toEqual(["Held until you let it in", "Held until you let it in"]);
      releaseRecording(home, recording);
      expect(titles()).toEqual(before);
    } finally { choices.close(); }
  });
});

describe("a quote, a letter and a mixed suggestion", () => {
  it("holds evidence that quotes an unchecked recording that waits, for as long as it waits", () => {
    const id = write(home, (db) => episode(db, "zoom", "z-3", "Therapist session", `# Talk\n\n## Transcript\n\n- [0:05] **${DEMO_OWNER}:** The ${SECRET} glaze cracked on every second bowl.\n`));
    const fact = filed("letter");
    write(home, (db) => {
      db.prepare("UPDATE career_evidence SET passage = ? WHERE source = 'letter'").run(`As I said: the ${SECRET} glaze cracked on every second bowl.`);
      holdEvidence(db);
    });
    expect(read(home, (db) => JSON.stringify(open(db, `sosia:fact/${fact}`)))).not.toContain(SECRET);
    write(home, (db) => { db.prepare("UPDATE episodes SET title = 'Studio call' WHERE id = ?").run(id); });
    expect(read(home, (db) => JSON.stringify(open(db, `sosia:fact/${fact}`)))).toContain(SECRET);
  });

  it("shows a letter, which never had a transcript, unless it looks private", () => {
    const id = write(home, (db) => episode(db, "mail", "m-1", "About the kiln", "Hello"));
    expect(read(home, (db) => sourceHeld(db, "episode:mail:m-1"))).toBeNull();
    write(home, (db) => { db.prepare("UPDATE episodes SET body = 'The diagnosis is back' WHERE id = ?").run(id); });
    expect(read(home, (db) => sourceHeld(db, "episode:mail:m-1"))).toBe("may be private");
  });

  it("keeps the words of a held source out of a line that a free one says too", () => {
    const { link } = addDocument(home, { name: "cv.txt", text: "Potter at Quill Kilns" }, at);
    const plain = { do: "fact", kind: "role", name: "Potter", employer: "Quill Kilns" };
    write(home, (db) => {
      const held = { source: "episode:circleback:gone", passage: WORDS, place: null, change: { ...plain, summary: `The ${SECRET} one`, from: "2011" } };
      db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, ?, 'mixed', ?)").run(held.source, JSON.stringify(held.change), WORDS, JSON.stringify([held, { source: `${link}#line=1`, passage: "Potter at Quill Kilns", place: null, change: plain }]), NOW);
    });
    const card = read(home, (db) => careerCards(db)).cards[0]!;
    expect(card.lines).toMatchObject([{ name: "Potter", sources: 1, from: [] }]);
    const [result] = answerCard(home, { lines: [{ key: card.lines[0]!.key, yes: true }] }, at).lines;
    expect(result).toMatchObject({ state: "saved" });
    expect(read(home, (db) => JSON.stringify([open(db, `sosia:fact/${result!.fact}`), db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(result!.fact!)]))).not.toContain(SECRET);
  });
});

describe("the owner's own words on a facet", () => {
  const WORD = "secretmarker88", ANSWER = `It saved 3 hours a week with ${WORD} because the shed opens wider.`;
  const asked = () => {
    home = weaver(root);
    const recording = startInterview(home, { depth: "mid_career", now: NOW });
    answerQuestion(home, { text: ANSWER }, at);
    const row = waiting(home).find((one) => one.change.do === "facet")!;
    const stored = () => read(home, (db) => JSON.stringify([db.prepare("SELECT * FROM career_facets").all(), db.prepare("SELECT * FROM career_evidence").all()]));
    const node = read(home, (db) => (db.prepare("SELECT id FROM career_nodes").get() as { id: number }).id);
    const seen = () => read(home, (db) => JSON.stringify([open(db, `sosia:fact/${node}`), find(db, WORD), prove(db, "Loom board"), listWaiting(db)]));
    return { recording, id: row.id, stored, seen, node };
  };
  const holds: Array<[string, (recording: number) => () => void]> = [
    ["held by the owner", (recording) => { holdRecording(home, recording); return () => { releaseRecording(home, recording); }; }],
    ["without its transcript", (recording) => {
      const rows = write(home, (db) => { const all = db.prepare("SELECT * FROM passages WHERE recording_id = ?").all(recording); db.prepare("DELETE FROM passages WHERE recording_id = ?").run(recording); return all; });
      return () => write(home, (db) => { for (const row of rows) db.prepare(`INSERT INTO passages (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`).run(...Object.values(row)); });
    }],
  ];
  it.each(holds)("are not stored by a yes while the interview is %s", (_what, hold) => {
    const { recording, id, stored, seen } = asked();
    const free = hold(recording);
    expect(() => accept(home, [id], at)).toThrow(DecisionError);
    expect(stored()).not.toContain(WORD);
    expect(seen()).not.toContain(WORD);
    free();
    accept(home, [id], at);
    expect(seen()).toContain(WORD);
  });
  it.each(holds)("are hidden after the yes while the interview is %s, and come back exactly", (_what, hold) => {
    const { recording, id, stored, seen, node } = asked();
    accept(home, [id], at);
    const before = [stored(), seen()], free = hold(recording);
    expect(seen()).not.toContain(WORD);
    expect(stored()).toBe(before[0]);
    free();
    expect([stored(), seen()]).toEqual(before);
    takeBack(home, id);
    expect(read(home, (db) => listCareerFacets(node, { db }))).toEqual([]);
  });
});

it("asks about each source once, over thousands of rows", () => {
  const { link } = states[2]![1]();
  write(home, (db) => {
    const employer = upsertCareerNode({ kind: "employer", name: "Quill Kilns", confirmationState: "owner_confirmed" }, { db, now: NOW });
    const made = upsertCareerNode({ kind: "role", name: "Potter" }, { db, now: NOW });
    linkCareerNodes({ fromId: made.id, toId: employer.id, relation: "role_at" }, { db, now: NOW });
    const put = db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, owner_confirmed, created_at) VALUES (?, 'document', ?, ?, 0, ?)");
    for (let i = 0; i < 5000; i += 1) put.run(`node:${made.id}`, link.replace(/turn=\d+/, `turn=${i}`), `Passage ${i}`, NOW);
    const wait = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, ?, ?, ?)");
    for (let i = 0; i < 2000; i += 1) wait.run(link.replace(/turn=\d+/, `turn=${i}`), JSON.stringify({ do: "fact", kind: "role", name: `Smith ${i}`, employer: "Quill Kilns" }), WORDS, `many-${i}`, NOW);
  });
  read(home, (db) => {
    let bodies = 0;
    const counted = new Proxy(db, { get: (target, name) => { const value = Reflect.get(target, name) as unknown; if (name !== "prepare") return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value; return (sql: string) => { if (/FROM episodes WHERE id = \?/.test(sql) && /\bbody\b/.test(sql)) bodies += 1; return target.prepare(sql); }; } });
    expect(heldEvidence(counted).size).toBeGreaterThanOrEqual(5000);
    expect(bodies).toBe(1);
    expect(careerCards(counted).cards.flatMap((card) => card.lines.flatMap((line) => line.places))).toEqual([]);
    expect(bodies).toBe(2);
    expect(listRecordings(db, { held: true }).items.length).toBeGreaterThan(0);
  });
});
