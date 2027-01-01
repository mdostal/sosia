// A paper can be held (rt-54a): then it is not read, not searched, and nothing from it is shown or used, until it is
// let go. Every person, firm and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { listAdded } from "../added.ts";
import { openChoices } from "../choices.ts";
import { makeOwnTwin } from "../first-run.ts";
import { askForOthers } from "../for-others.ts";
import { forget, whatGoes } from "../forget.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { hardlyShown, readHardlyShown } from "../hardly-shown.ts";
import { evidenceHold, holdEvidence, indexEvidence } from "../held.ts";
import { openTwin, setMeta, TWIN_FORMAT } from "../home.ts";
import { readAll } from "../material/read-all.ts";
import { PART_CHARS, readDocument as modelReads } from "../material/suggest.ts";
import { searchablePieces } from "../meaning.ts";
import type { ModelClient } from "../model/client.ts";
import { forModel } from "../model/for-model.ts";
import { listEvidence, listWaiting } from "../owner.ts";
import { documentHeld, holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, addTranscript, holdRecording, releaseRecording, suggest, suggestFromLines, write } from "../record.ts";
import { sourceHeld } from "../recording-hold.ts";
import { find, open, prove, readDocument, resumeFacts } from "../twin.ts";

const at = { now: "2026-07-01T10:00:00.000Z" };
const SAID = "Alex drew the bus timetable for the harbour line by hand";
const TEXT = `Notes\n${SAID}.\nIt took nine weeks.`;

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-paper-hold-"));
  home = path.join(root, "twin");
  makeOwnTwin(home, "Alex Rivera");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const read = <T>(work: (db: DatabaseSync) => T): T => { const db = openTwin(home); try { return work(db); } finally { db.close(); } };
const paper = (name = "timetable-notes.txt", text = TEXT): number => addDocument(home, { name, text }, at).id;
const held = (id: number): string | null => read((db) => documentHeld(db, id));
const hashOf = (id: number): string => read((db) => (db.prepare("SELECT hash FROM documents WHERE id = ?").get(id) as { hash: string }).hash);
const copyOf = (copy: number, original: number): void => { const [a, b] = [hashOf(copy), hashOf(original)]; write(home, (db) => setMeta(db, `gigradar-copy:${a}`, b)); };
/** Evidence of the skill "Timetabling", as a yes or an import leaves it. */
const evidence = (...pieces: Array<{ source: string; passage: string }>): number[] => write(home, (db) => {
  const on = { db, ...at }, skill = upsertCareerNode({ kind: "skill", name: "Timetabling", confirmationState: "owner_confirmed", fluencyTier: "proficient" }, on);
  const ids = pieces.map((piece) => addCareerEvidence({ nodeId: skill.id }, { sourceKind: "document", ...piece }, on).id);
  holdEvidence(db, ids);
  indexEvidence(db);
  return ids;
});
/** What a reader of evidence gives out, as one string each. */
const lists = (): string[] => read((db) => {
  const choices = openChoices(home);
  const all = db.prepare("SELECT id FROM career_evidence").all() as Array<{ id: number }>;
  try {
    return [listEvidence(db, { limit: 200 }), resumeFacts(db, "Timetabling"), prove(db, "Timetabling"), find(db, "harbour timetable"), searchablePieces(db),
      all.map((row) => forModel({ tool: "open", result: open(db, `sosia:evidence/${row.id}`) })), askForOthers(db, choices, { tool: "prove", skill: "Timetabling" })].map((one) => JSON.stringify(one));
  } finally { choices.close(); }
});
const says = (words = "harbour line"): number => lists().filter((one) => one.includes(words)).length;

const model = (opts: { before?: (nth: number) => void; passage?: string } = {}): ModelClient & { asked: string[] } => {
  const asked: string[] = [];
  return { model: "scripted", asked, async ask(prompt: string) {
    asked.push(prompt);
    opts.before?.(asked.length);
    return JSON.stringify({ suggestions: [{ do: "fact", kind: "skill", name: `Timetabling ${asked.length}`, passage: opts.passage ?? SAID }] });
  } } as never;
};
const waiting = (): number => read((db) => listWaiting(db, { limit: 200 }).items.length);
const marks = (): unknown[] => read((db) => db.prepare("SELECT key FROM twin_meta WHERE key LIKE 'read-by-model:%'").all());

describe("a held paper is not read", () => {
  it("is passed over by the big reading, and read once it is let go", async () => {
    const id = paper();
    paper("other.txt", "Alex mends clocks on Sundays.");
    holdPaper(home, id);
    // `--look` says the same without a model.
    expect(await readAll(home, null)).toMatchObject({ left: 1, questionsLeft: 1, passedOver: { held: 1 } });
    const first = model();
    expect(await readAll(home, first)).toMatchObject({ left: 0, passedOver: { held: 1, readBefore: 0, same: 0, copies: 0, byCode: 0 } });
    expect(first.asked).toHaveLength(1);
    expect(first.asked.join()).not.toMatch(/harbour|timetable-notes/);
    releasePaper(home, id);
    const second = model();
    expect(await readAll(home, second)).toMatchObject({ read: 1, passedOver: { held: 0 } });
    expect(second.asked.join()).toContain("harbour");
  });

  it("sends nothing when it or a copy of it is asked for by itself", async () => {
    const id = paper(), tailored = paper("tailored.txt", "Alex, harbour timetables"), reader = model();
    copyOf(tailored, id);
    holdPaper(home, id);
    for (const one of [id, tailored]) await expect(modelReads(home, one, reader)).rejects.toMatchObject({ code: "decided", message: "This paper is held" });
    expect(reader.asked).toEqual([]);
  });

  const long = `${TEXT}\n${"A page about tides.\n".repeat(Math.ceil(PART_CHARS / 20))}`;
  it.each([["between part 1 and 2", 1], ["while the last part is read", 2]])("sends no more and keeps nothing when it is held %s", async (_when, nth) => {
    const id = paper("long.txt", long), reader = model({ before: (n) => { if (n === nth) holdPaper(home, id); } });
    await expect(modelReads(home, id, reader)).rejects.toMatchObject({ code: "decided" });
    expect(reader.asked).toHaveLength(nth);
    releasePaper(home, id);
    expect([waiting(), marks()]).toEqual([0, []]);
  });

  it("counts one held during the big reading as held, not as failed", async () => {
    const id = paper("long.txt", long);
    expect(await readAll(home, model({ before: () => holdPaper(home, id) }))).toMatchObject({ read: 0, failed: 0, left: 0, questionsLeft: 0, stopped: null, passedOver: { held: 1 } });
  });

  it("is still read when nobody looked at it, or when it was let go", async () => {
    const id = paper();
    expect(held(id)).toBeNull();
    releasePaper(home, id);
    expect(held(id)).toBeNull();
    expect(await readAll(home, null)).toMatchObject({ left: 1, passedOver: { held: 0 } });
  });
});

describe("what was found in a held paper", () => {
  it("goes from every list, and comes back when it is let go", () => {
    const id = paper();
    const [from, quoting, own] = evidence({ source: `sosia:document/${id}#line=2`, passage: SAID }, { source: "letter", passage: `As I wrote: ${SAID}, twice.` }, { source: "note", passage: "Alex plans trams too" }) as [number, number, number];
    const before = lists();
    expect(says()).toBeGreaterThan(5);
    expect(holdPaper(home, id)).toEqual({ link: `sosia:document/${id}`, held: "held by the owner" });
    expect(read((db) => db.prepare("SELECT * FROM paper_holds").all())).toEqual([{ document_id: id, state: "held", by: "owner", reason: "owner", rule: null, looked_at: expect.any(String) }]);
    expect(says()).toBe(0);
    expect(read((db) => [from, quoting, own].map((one) => evidenceHold(db, one)))).toEqual(["its paper is held", "it quotes a held paper", null]);
    expect(read((db) => db.prepare("SELECT evidence_id, recording_id, source FROM held_evidence ORDER BY evidence_id").all())).toEqual([from, quoting].map((one) => ({ evidence_id: one, recording_id: null, source: expect.stringContaining(`sosia:document/${id}`) })));
    // Its rows leave the index too, not only the reader.
    expect(read((db) => db.prepare("SELECT link FROM find_index WHERE link IN (?, ?)").all(`sosia:evidence/${from}`, `sosia:evidence/${quoting}`))).toEqual([]);
    expect(read((db) => find(db, "harbour"))).toEqual([]);
    expect(releasePaper(home, id)).toEqual({ link: `sosia:document/${id}`, held: null });
    expect(read((db) => db.prepare("SELECT link FROM find_index WHERE link IN (?, ?) ORDER BY link").all(`sosia:evidence/${from}`, `sosia:evidence/${quoting}`))).toHaveLength(2);
    expect(lists()).toEqual(before);
    expect(read((db) => db.prepare("SELECT * FROM held_evidence").all())).toEqual([]);
  });

  it("stays hidden while another held paper is quoted too, and answers live when a row is freed", () => {
    const first = paper("one.txt", TEXT), second = paper("two.txt", "Alex painted the lighthouse lantern red every autumn.");
    const [id] = evidence({ source: "letter", passage: `${SAID}. Alex painted the lighthouse lantern red every autumn.` }) as [number];
    holdPaper(home, first);
    holdPaper(home, second);
    expect(says()).toBe(0);
    releasePaper(home, first);
    expect(says()).toBe(0);
    // Even before held_evidence is rewritten, evidenceHolds asks the paper live.
    write(home, (db) => { db.prepare("UPDATE paper_holds SET state = 'free' WHERE document_id = ?").run(second); });
    expect(read((db) => evidenceHold(db, id))).toBeNull();
    releasePaper(home, second);
    expect(says()).toBeGreaterThan(5);
  });

  it("stays hidden while a held recording is quoted too, whichever is let go first", () => {
    const id = paper(), talk = addTranscript(home, { name: "talk.txt", text: "Alex Rivera: We tested the ferry bell on the pier at midnight.", date: "2026-01-02" }, at) as { id: number };
    evidence({ source: "letter", passage: `${SAID}. We tested the ferry bell on the pier at midnight.` });
    const hold = [() => holdPaper(home, id), () => holdRecording(home, talk.id)], free = [() => releasePaper(home, id), () => releaseRecording(home, talk.id)];
    for (const [a, b] of [[0, 1], [1, 0]] as const) for (const [c, d] of [[0, 1], [1, 0]] as const) {
      hold[a]!();
      hold[b]!();
      expect(says()).toBe(0);
      free[c]!();
      expect(says()).toBe(0);
      free[d]!();
      expect(says()).toBeGreaterThan(5);
    }
  });

  it("finds a quote that runs over two lines, one sentence of a long line, a single long word, and words typed in another way", () => {
    const id = paper("essay.txt", `The gate opens at dawn\nand the keeper counts the sheep.\nA short one. The bridge was painted green by the volunteers. The end.\nSupercalifragilisticexpialidocious`);
    const quotes = evidence(...["gate opens at dawn and the keeper counts", "He told us: the BRIDGE was painted, green, by the volunteers!", "We heard supercalifragilisticexpialidocious at the pier", "The end.", "The bridge was painted red"].map((passage) => ({ source: "letter", passage })));
    holdPaper(home, id);
    expect(read((db) => quotes.map((one) => evidenceHold(db, one)))).toEqual(["it quotes a held paper", "it quotes a held paper", "it quotes a held paper", null, null]);
  });

  it("holds what a yes brings later, when that quotes it", () => {
    const id = paper(), other = paper("letter.txt", `Dear all,\nremember: ${SAID}, twice.`);
    expect(suggest(home, { source: `sosia:document/${other}#line=2`, change: { do: "fact", kind: "skill", name: "Drawing" }, passage: `remember: ${SAID}, twice.` })).toBe("added");
    holdPaper(home, id);
    accept(home, [read((db) => (db.prepare("SELECT id FROM suggestions").get() as { id: number }).id)], at);
    expect(says()).toBe(0);
    releasePaper(home, id);
    expect(says()).toBeGreaterThan(2);
  });
});

describe("suggestions from a held paper", () => {
  const change = { do: "fact", kind: "skill", name: "Drawing" } as const;
  it("wait without their words or the paper's name, take no yes, and are as before when it is let go", () => {
    const id = paper();
    suggest(home, { source: `sosia:document/${id}#line=2`, change, passage: SAID }, at);
    const before = read((db) => listWaiting(db));
    const row = before.items[0]!.id;
    holdPaper(home, id);
    const now = read((db) => listWaiting(db));
    expect(now.items).toMatchObject([{ held: "held by the owner", label: null, fromName: null, passage: null, change: null }]);
    expect(JSON.stringify(now)).not.toMatch(/harbour|timetable-notes/);
    expect(() => accept(home, [row], at)).toThrow();
    expect(suggest(home, { source: `sosia:document/${id}#line=3`, change: { ...change, name: "Waiting" }, passage: "It took nine weeks." })).toBe("refused");
    expect(suggestFromLines(home, { document: id, from: 3, change: { ...change, name: "Waiting" } })).toBe("refused");
    releasePaper(home, id);
    expect(read((db) => listWaiting(db))).toEqual(before);
    expect(suggest(home, { source: `sosia:document/${id}#line=3`, change: { ...change, name: "Waiting" }, passage: "It took nine weeks." })).toBe("added");
  });

  it("speak only from the other source when there is one", () => {
    const id = paper(), other = paper("free.txt", "Drawing, by hand");
    suggest(home, { source: `sosia:document/${id}#line=2`, change, passage: SAID }, at);
    write(home, (db) => { db.prepare("UPDATE suggestions SET sources = ?").run(JSON.stringify([{ source: `sosia:document/${id}#line=2`, passage: SAID, place: null, change }, { source: `sosia:document/${other}#line=1`, passage: "Drawing, by hand", place: null, change }])); });
    holdPaper(home, id);
    expect(read((db) => listWaiting(db)).items).toMatchObject([{ held: null, passage: "Drawing, by hand", fromName: "free.txt, line 1" }]);
    expect(JSON.stringify(read((db) => listWaiting(db)))).not.toContain("harbour");
  });
});

describe("the paper itself", () => {
  it("opens to its link, date and reason, and no list names it or its page address", () => {
    const id = paper(), link = `sosia:document/${id}`;
    write(home, (db) => setMeta(db, `page-url:${hashOf(id)}`, "https://example.invalid/harbour-timetable"));
    evidence({ source: `${link}#line=2`, passage: SAID });
    holdPaper(home, id);
    const opened = { link, visibility: "private", date: at.now, held: "held by the owner" };
    expect(read((db) => [open(db, link), open(db, `${link}#line=2`)])).toEqual([opened, { ...opened, link: `${link}#line=2` }]);
    expect(read((db) => readDocument(db, id))).toMatchObject({ name: null, held: "held by the owner", lines: [] });
    expect(read((db) => listAdded(db)).items).toMatchObject([{ link, name: null, held: "held by the owner", onTheMap: [] }]);
    expect(JSON.stringify(read((db) => [open(db, link), readDocument(db, id), listAdded(db)]))).not.toContain("harbour-timetable");
    expect(whatGoes(home, link)).toMatchObject({ name: "a held paper" });
    releasePaper(home, id);
    expect(read((db) => listAdded(db)).items).toMatchObject([{ link, name: "timetable-notes.txt", url: "https://example.invalid/harbour-timetable", held: null, onTheMap: ["Timetabling"] }]);
  });

  it("stays out of frequent words when held", () => {
    const first = paper("note1.txt", "First note with keelhauling in it");
    for (let n = 2; n <= 5; n += 1) paper(`note${n}.txt`, `Note ${n} mentions keelhauling again`);
    const words = () => read((db) => hardlyShown(db, readHardlyShown(home)).words);
    expect(words().map((w) => w.word)).toContain("keelhauling");
    holdPaper(home, first);
    expect(words().map((w) => w.word)).not.toContain("keelhauling");
    // Even with five other papers, the held first one is never the passage shown.
    paper("note6.txt", "Note 6 mentions keelhauling too");
    expect(words().find((w) => w.word === "keelhauling")?.from.link).not.toContain(`sosia:document/${first}`);
    expect(JSON.stringify(words())).not.toContain("First note");
  });

  it("says why without a word about what is in it", () => {
    const id = paper();
    write(home, (db) => { db.prepare(`INSERT OR REPLACE INTO paper_holds (document_id, state, "by", reason, rule, looked_at) VALUES (?, 'held', 'words', 'health', '1', ?)`).run(id, at.now); });
    expect(held(id)).toBe("may be private");
    // The owner's word takes the place of what the words said.
    releasePaper(home, id);
    expect(held(id)).toBeNull();
    expect(read((db) => db.prepare("SELECT * FROM paper_holds").all())).toEqual([{ document_id: id, state: "free", by: "owner", reason: null, rule: null, looked_at: expect.any(String) }]);
  });

  it("takes its hold with it when it is forgotten", () => {
    const id = paper();
    evidence({ source: "letter", passage: `As I wrote: ${SAID}.` });
    holdPaper(home, id);
    forget(home, `sosia:document/${id}`, at);
    expect(read((db) => [db.prepare("SELECT * FROM paper_holds").all(), db.prepare("SELECT * FROM held_evidence").all()])).toEqual([[], []]);
  });

  it("can be named in three ways, and only a paper that is here can be held", () => {
    const id = paper();
    holdPaper(home, `sosia:document/${id}`);
    expect(read((db) => ["", "#line=2", "#slide=1"].map((place) => sourceHeld(db, `sosia:document/${id}${place}`)))).toEqual(Array(3).fill("held by the owner"));
    expect(read((db) => sourceHeld(db, `sosia:document/${id}0`))).toBeNull();
    write(home, (db) => { db.prepare("INSERT INTO documents (name, hash, text, added_at) VALUES ('commit', ?, 'Fix the bell', ?)").run(`commit:${"a".repeat(40)}`, at.now); });
    for (const wrong of [999, id + 1, "sosia:recording/1", "1x"]) expect(() => holdPaper(home, wrong)).toThrow(expect.objectContaining({ code: "not_found" }));
  });

  it("does not let an older LinkedIn export speak for a held newer one", () => {
    const [old, now] = [1, 2].map((n) => paper(`export-${n}.txt`, `LinkedIn export: Skills.csv\nTimetabling and the harbour line, version ${n}`)) as [number, number];
    evidence({ source: `sosia:document/${old}#line=2`, passage: "Timetabling and the harbour line" });
    const names = () => JSON.stringify(read((db) => hardlyShown(db, readHardlyShown(home)).publicSources));
    expect(names()).toContain("export-2");
    holdPaper(home, now);
    expect(names()).not.toContain("export-");
  });
});

describe("copies of a held paper", () => {
  it("are held with it: the same words, a marked copy and a copy of a copy, whenever they came", () => {
    const id = paper();
    holdPaper(home, id);
    const same = paper("again.txt", `Notes   ${SAID}.\n\nIt took nine weeks.\n`), tailored = paper("tailored.txt", "Alex, harbour timetables"), second = paper("second.txt", "A. Rivera, harbours"), other = paper("other.txt", "Notes on clocks");
    copyOf(tailored, id);
    copyOf(second, tailored);
    // Made from the other file with the same words, and another file with its words.
    const third = paper("third.txt", "Timetables by A. Rivera for the harbour"), thirdSame = paper("third-same.txt", "Timetables   by A. Rivera for the harbour\n");
    copyOf(third, same);
    expect([same, tailored, second, third, thirdSame, other].map(held)).toEqual([...Array(5).fill("held by the owner"), null]);
    // A copy ring does not loop.
    const ringA = paper("ring-a.txt", "Ring paper alpha"), ringB = paper("ring-b.txt", "Ring paper beta");
    copyOf(ringA, ringB);
    copyOf(ringB, ringA);
    expect([ringA, ringB].map(held)).toEqual([null, null]);
    // A copy let go does not let go of the original's words.
    expect(releasePaper(home, same)).toMatchObject({ held: "held by the owner" });
    releasePaper(home, id);
    expect([id, same, tailored, second, third, thirdSame].map(held)).toEqual(Array(6).fill(null));
  });

  it("does not hold the original when only a tailored copy is held", () => {
    const id = paper(), tailored = paper("tailored.txt", "Alex, harbour timetables");
    copyOf(tailored, id);
    holdPaper(home, tailored);
    expect([id, tailored].map(held)).toEqual([null, "held by the owner"]);
  });

  it("holds what quotes a copy or a copy of a same-words file, and gives it back", () => {
    const id = paper(), same = paper("again.txt", `Notes   ${SAID}.\n\nIt took nine weeks.\n`);
    const tailored = paper("tailored.txt", "Alex steers the evening ferry across the bay");
    const fromSame = paper("from-same.txt", "Alex winds the brass tide clock on the pier");
    copyOf(tailored, id);
    copyOf(fromSame, same);
    evidence(
      { source: `sosia:document/${tailored}#line=1`, passage: "steers the evening ferry" },
      { source: "letter", passage: "Alex steers the evening ferry across the bay, I hear" },
      { source: "letter", passage: "Alex winds the brass tide clock on the pier, I hear" },
    );
    holdPaper(home, id);
    expect([says("evening ferry"), says("brass tide clock")]).toEqual([0, 0]);
    releasePaper(home, id);
    expect(says("evening ferry")).toBeGreaterThan(4);
    expect(says("brass tide clock")).toBeGreaterThan(4);
  });

  it("answers anew on an open connection after a hold, a release and an undone change", () => {
    const id = paper(), db = openTwin(home);
    try {
      expect(documentHeld(db, id)).toBeNull();
      holdPaper(home, id);
      expect(documentHeld(db, id)).toBe("held by the owner");
      releasePaper(home, id);
      expect(documentHeld(db, id)).toBeNull();
    } finally { db.close(); }
    write(home, (own) => {
      own.exec("SAVEPOINT a");
      own.prepare(`UPDATE paper_holds SET state = 'held'`).run();
      expect(documentHeld(own, id)).toBe("held by the owner");
      own.exec("ROLLBACK TO a");
      expect(documentHeld(own, id)).toBeNull();
    });
  });

  it("fails closed on a format-10 twin if paper_holds or twin_meta is missing", async () => {
    const id = paper();
    holdPaper(home, id);
    const spy = model();

    // Dropping paper_holds on a format-10 DB must throw rather than send the paper to the model.
    write(home, (db) => { db.exec("DROP TABLE paper_holds"); });
    expect(() => read((db) => documentHeld(db, id))).toThrow(/paper_holds/);
    await expect(modelReads(home, id, spy)).rejects.toThrow(/paper_holds/);
    expect(spy.asked).toHaveLength(0);

    // Pre-format-10 DB without paper_holds still falls back to null.
    write(home, (older) => {
      older.exec("PRAGMA user_version = 9");
      expect(documentHeld(older, id)).toBeNull();
      older.exec(`PRAGMA user_version = ${TWIN_FORMAT}`);
    });

    // Recreate paper_holds and drop twin_meta: format-10 DB must also fail closed.
    write(home, (db) => {
      db.exec(`CREATE TABLE paper_holds (document_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE, state TEXT NOT NULL CHECK (state IN ('held', 'free')), "by" TEXT NOT NULL CHECK ("by" IN ('owner', 'words')), reason TEXT, rule TEXT, at TEXT NOT NULL)`);
      db.prepare(`INSERT INTO paper_holds (document_id, state, "by", reason, rule, at) VALUES (?, 'held', 'owner', 'owner', NULL, ?)`).run(id, at.now);
      db.exec("DROP TABLE twin_meta");
    });
    expect(() => read((db) => documentHeld(db, id))).toThrow(/twin_meta/);
    await expect(modelReads(home, id, spy)).rejects.toThrow(/twin_meta/);
    expect(spy.asked).toHaveLength(0);
  });

  it("holds quotes of a same-words duplicate even when line breaks differ", () => {
    const single = paper("single.txt", "Alex drew the bus timetable for the harbour line by hand and checked every pier clock before dawn.");
    const wrapped = paper("wrapped.txt", "Alex drew the bus timetable for the harbour line by hand\nand checked every pier clock before dawn.");
    evidence({ source: "letter", passage: "and checked every pier clock before dawn" });
    holdPaper(home, single);
    expect(held(wrapped)).toBe("held by the owner");
    expect(says("pier clock")).toBe(0);
    releasePaper(home, single);
    expect(says("pier clock")).toBeGreaterThan(0);
  });
});
