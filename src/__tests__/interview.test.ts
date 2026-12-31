// The career interview (story so-24): what is asked, what an answer becomes, and what is never written.
// Made-up twins only: every test makes its own, for an owner called Juno Pell.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { listCareerFacets, listAllCareerEvidence, planChapters, rankGapProbes, saveCareerFacet, upsertCareerNode, type CareerDepthProfile } from "../graph/index.ts";
import { probesAsked, chooseFollowUp } from "../interview/follow-up.ts";
import { answerQuestion, catchUp, keepGoing, openGigradarInterview, pauseInterview, questionsView, resumeInterview, skipChapter, skipQuestion, snapshotOf, startInterview, takeBackAnswer, turnLink, wrapUp } from "../interview/session.ts";
import { reindexRecording } from "../index-recordings.ts";
import { holdRecording, releaseRecording } from "../record.ts";
import { accept, fingerprint, refuse, suggest, takeBack, write } from "../record.ts";
import { find, open } from "../twin.ts";
import { all, NOW, OWNER, read, view, waiting, weaver, writings, type Thing } from "./interview-fixture.ts";

// A whole interview is many small writes, each kept on disk before the next question.
vi.setConfig({ testTimeout: 30_000 });

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-interview-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const at = { now: NOW };
const start = (home: string, depth: CareerDepthProfile = "mid_career") => startInterview(home, { depth, now: NOW });
const say = (home: string, text: string, more: { pasted?: boolean; moveOn?: boolean; about?: { name: string } } = {}) => answerQuestion(home, { text, ...more }, at);
const facet = (home: string, name: string, which: string): string | null =>
  read(home, (db) => {
    const node = (db.prepare("SELECT id FROM career_nodes WHERE name = ?").get(name) as { id: number }).id;
    return listCareerFacets(node, { db }).find((item) => item.facet === which)?.value ?? null;
  });
const put = (home: string, name: string, which: "outcomes" | "scale" | "role" | "stack", value: string) =>
  write(home, (db) => saveCareerFacet({ nodeId: (db.prepare("SELECT id FROM career_nodes WHERE name = ?").get(name) as { id: number }).id, facet: which, status: "answered", value, source: "made up" }, { db, now: NOW }));

const CAREER: Thing[] = [
  { kind: "employer", name: "Heddle House", from: "2012-01", to: "2019-01" },
  { kind: "role", name: "Principal weaver", from: "2019-01" },
  { kind: "project", name: "Loom board" },
  { kind: "skill", name: "Tablet weaving", confirmed: true },
];

describe("what is asked", () => {
  it.each(["early_career", "mid_career", "staff_exec"] as const)("walks the planned chapters of %s in order, each opening with its intro, with no model", (depth) => {
    const home = weaver(root, CAREER);
    const recording = start(home, depth);
    const plan = read(home, (db) => planChapters(snapshotOf(db), depth));
    expect(view(home, recording).chapters.map(({ key, title, budget }) => ({ key, title, budget }))).toEqual(plan.map(({ key, title, budget }) => ({ key, title, budget })));
    const seen: string[] = [];
    for (let i = 0; i < 60; i++) {
      const { question } = view(home, recording);
      if (!question) break;
      const chapter = plan.find((one) => one.key === question.chapter)!;
      if (!seen.includes(question.chapter)) {
        seen.push(question.chapter);
        expect(question.intro).toBe(chapter.intro);
      } else expect(question.intro).toBeNull();
      if (question.about === null) expect(question.text).toBe(chapter.openPrompt);
      keepGoing(home, at);
    }
    expect(view(home, recording).question).toBeNull();
    // Every chapter with something to ask was opened, in the plan's order.
    expect(seen).toEqual(plan.map((one) => one.key).filter((key) => seen.includes(key)));
    expect(seen.length).toBeGreaterThan(2);
    expect(plan.some((one) => !one.nodeIds.length && !one.openPrompt)).toBe(false);
  });

  it("gives the weighted chapters half as many again", () => {
    const home = weaver(root, CAREER);
    const budget = (depth: CareerDepthProfile, key: string) => view(home, start(home, depth)).chapters.find((one) => one.key === key)!.budget;
    expect([budget("early_career", "capstone"), budget("mid_career", "projects"), budget("staff_exec", "flagship"), budget("mid_career", "roles")]).toEqual([3, 6, 9, 4]);
  });

  it("asks the best-ranked gap of the chapter", () => {
    const home = weaver(root);
    const recording = start(home);
    const { question, chapters } = view(home, recording);
    expect(chapters[0]).toMatchObject({ key: "projects", status: "now", asked: 1 });
    const best = read(home, (db) => {
      const snapshot = snapshotOf(db);
      const chapter = planChapters(snapshot, "mid_career")[0]!;
      return rankGapProbes(snapshot, { profile: "mid_career", nodeIds: chapter.nodeIds, facets: chapter.facets, leadProbe: chapter.leadProbe, now: NOW })[0]!;
    });
    expect(question).toMatchObject({ text: best.text, facet: "outcomes", about: "Loom board" });
  });

  it("asks for a number once, then why, and stops at the depth's follow-ups", () => {
    const home = weaver(root);
    const recording = start(home);
    say(home, "We chose a wider reed and the cloth came out better.");
    // The gap itself asked for a number, so it counts: next is why.
    expect(view(home, recording).question).toMatchObject({ facet: "outcomes", followUp: true, text: expect.stringMatching(/^Why that choice/) });
    say(home, "We replaced the old reed with it.");
    const { question } = view(home, recording);
    expect(question!.followUp).toBe(false);
    expect(question!.facet).not.toBe("outcomes");
  });

  it("asks no follow-up in early career after a number was asked, and none after move on", () => {
    const early = weaver(root);
    const recording = start(early, "early_career");
    while (view(early, recording).question!.about === null) keepGoing(early, at);
    say(early, "We chose a wider reed.");
    expect(view(early, recording).question!.followUp).toBe(false);
    wrapUp(early, at);
    fs.rmSync(early, { recursive: true });
    const mid = weaver(root);
    const second = start(mid);
    say(mid, "We chose a wider reed.", { moveOn: true });
    expect(view(mid, second).question!.followUp).toBe(false);
  });

  it("does not ask for a number the facet already holds", () => {
    const words = "Setup went from 40 minutes to 12.";
    const node = { name: "Loom board" };
    expect(chooseFollowUp(node, "outcomes", "It went well.", new Set(["gap"]))).toMatchObject({ probe: "metric" });
    expect(chooseFollowUp(node, "outcomes", `${words}\n\nIt went well.`, new Set(["gap"]))).toBeNull();
    for (const none of ["dates", "links", "summary"] as const) expect(chooseFollowUp(node, none, "We chose it.", new Set())).toBeNull();
    // In order, each once, and never more than the depth allows.
    const order: string[] = [];
    const asked = new Set<never>() as Set<any>;
    for (let next; (next = chooseFollowUp(node, "architecture", order.length ? "We replaced 3 looms." : "We replaced the looms.", asked, 9)); ) {
      order.push(next.probe);
      asked.add(next.probe);
    }
    expect(order).toEqual(["metric", "why", "comparison", "failure"]);
    for (const max of [1, 2, 3]) expect(chooseFollowUp(node, "architecture", "We replaced the looms.", new Set(["gap", "confirm", ...order.slice(0, max)] as any), max)).toBeNull();
    expect([...probesAsked([{ nodeId: 1, facet: "scale", probe: "gap" }, { nodeId: 2, facet: "scale", probe: "metric" }, { nodeId: 1, facet: "scale", probe: "why" }], 1, "scale")]).toEqual(["why"]);
  });

  it("leaves a chapter when its budget is spent, follow-ups counted", () => {
    const home = weaver(root);
    const recording = start(home);
    for (let i = 0; i < 6; i++) {
      expect(view(home, recording).question!.chapter).toBe("projects");
      say(home, "We chose the plain one.");
    }
    const after = view(home, recording);
    expect(after.question).toMatchObject({ chapter: "boundaries", about: null });
    expect(after.chapters[0]).toMatchObject({ status: "done", asked: 6, budget: 6 });
  });

  it("goes on after a pause with the question it stopped at, and asks nothing twice", () => {
    const home = weaver(root, CAREER);
    const recording = start(home);
    const asked: string[] = [];
    for (let i = 0; i < 6; i++) {
      asked.push(view(home, recording).question!.text);
      say(home, "It was 30 percent faster because of the new shed.");
    }
    const stopped = view(home, recording);
    pauseInterview(home, at);
    expect(view(home, recording)).toMatchObject({ state: "paused", question: stopped.question });
    // Nothing is held in memory: every step opens the twin again, as a new server does.
    expect(read(home, (db) => questionsView(db)).open).toMatchObject({ recording, state: "paused" });
    resumeInterview(home, at);
    expect(view(home, recording)).toMatchObject({ state: "going", question: stopped.question });
    expect(view(home, recording).turns).toHaveLength(stopped.turns.length);
    for (; view(home, recording).question; keepGoing(home, at)) asked.push(view(home, recording).question!.text);
    expect(new Set(asked).size).toBe(asked.length);
  });

  it("does not ask what waits for a yes, nor what GigRadar's interviews asked, and leaves their tables as they were", () => {
    const home = weaver(root);
    const node = read(home, (db) => (db.prepare("SELECT id FROM career_nodes").get() as { id: number }).id);
    write(home, (db) => {
      db.exec("DROP TABLE IF EXISTS interview_turns; DROP TABLE IF EXISTS interview_sessions");
      db.exec("CREATE TABLE interview_sessions (id INTEGER PRIMARY KEY, topic TEXT, created_at TEXT); CREATE TABLE interview_turns (id INTEGER PRIMARY KEY, session_id INTEGER, seq INTEGER, role TEXT, text TEXT, node_id INTEGER, facet TEXT, probe TEXT, retracted_at TEXT)");
      db.exec("INSERT INTO interview_sessions VALUES (1, 'Looms', '2026-01-01')");
      const turn = db.prepare("INSERT INTO interview_turns (session_id, seq, role, text, node_id, facet, probe, retracted_at) VALUES (1, ?, ?, ?, ?, ?, ?, ?)");
      turn.run(0, "interviewer", "What is it made with?", node, "stack", "gap", null);
      turn.run(1, "owner", "Beech and brass.", node, "stack", null, null);
      turn.run(2, "owner", "(skip)", node, null, null, null);
      turn.run(3, "owner", "Never mind this one.", node, null, null, "2026-01-01");
    });
    const carried = () => read(home, (db) => JSON.stringify([db.prepare("SELECT * FROM interview_sessions").all(), db.prepare("SELECT * FROM interview_turns").all()]));
    const before = carried();
    const first = start(home);
    say(home, "It saved 3 hours a week because the shed opens wider.");
    wrapUp(home, at);
    const second = start(home);
    const facets: Array<string | null> = [];
    for (; view(home, second).question; keepGoing(home, at)) facets.push(view(home, second).question!.facet);
    expect(facets).not.toContain("outcomes");
    expect(facets).not.toContain("stack");
    expect(first).not.toBe(second);
    expect(carried()).toBe(before);
    expect(read(home, (db) => questionsView(db)).gigradar).toEqual([{ id: 1, title: "Looms", at: "2026-01-01", answers: 1 }]);
    expect(read(home, (db) => openGigradarInterview(db, 1))!.turns.map((turn) => turn.text)).toEqual(["What is it made with?", "Beech and brass.", "(skip)"]);
    expect(read(home, (db) => openGigradarInterview(db, 9))).toBeNull();
  });
});

describe("skip, skip chapter, wrap up", () => {
  it("write nothing about the owner, and a skipped question never comes back", () => {
    const home = weaver(root, CAREER);
    const said = () => read(home, (db) => JSON.stringify(["career_nodes", "career_facets", "career_evidence", "suggestions", "owner_yes"].map((table) => db.prepare(`SELECT * FROM ${table}`).all())));
    const before = said();
    const recording = start(home);
    const skipped = view(home, recording).question!;
    skipQuestion(home, at);
    expect(view(home, recording).question!.text).not.toBe(skipped.text);
    const chapter = view(home, recording).question!.chapter;
    skipChapter(home, at);
    expect(view(home, recording).question!.chapter).not.toBe(chapter);
    expect(view(home, recording).chapters.find((one) => one.key === chapter)!.status).toBe("skipped");
    expect(wrapUp(home, at)).toEqual({ waiting: 0 });
    expect(view(home, recording)).toMatchObject({ state: "done", question: null });
    expect(said()).toBe(before);

    const later = start(home);
    const texts: string[] = [];
    for (; view(home, later).question; keepGoing(home, at)) texts.push(view(home, later).question!.text);
    expect(texts).not.toContain(skipped.text);
    // The chapter that was skipped is asked again.
    expect(view(home, later).chapters.find((one) => one.key === chapter)!.asked).toBeGreaterThan(0);
  });

  it("says how many suggestions wait at the end, and leaves them waiting", () => {
    const home = weaver(root);
    start(home);
    say(home, "It saved 3 hours a week because the shed opens wider.");
    expect(wrapUp(home, at)).toEqual({ waiting: 1 });
    expect(waiting(home)).toHaveLength(1);
    expect(() => say(home, "More.")).toThrow(/No interview is going/);
  });
});

describe("an answer on one side of a thing", () => {
  const WORDS = "It saved 3 hours a week because the shed opens wider.";

  it("waits with only the new words; a yes joins them to what is on file, and taking it back restores that", () => {
    const home = weaver(root);
    put(home, "Loom board", "outcomes", "Fewer broken threads.");
    const recording = start(home);
    while (view(home, recording).question!.facet !== "scale") keepGoing(home, at);
    put(home, "Loom board", "scale", "One workshop.");
    const { turn } = say(home, "Then 14 workshops, because the guild lent it out.");
    expect(waiting(home)).toMatchObject([{ change: { do: "facet", kind: "project", name: "Loom board", facet: "scale", value: "Then 14 workshops, because the guild lent it out." }, source: turnLink(recording, turn) }]);
    expect(facet(home, "Loom board", "scale")).toBe("One workshop.");
    const id = waiting(home)[0]!.id;
    accept(home, [id], at);
    expect(facet(home, "Loom board", "scale")).toBe("One workshop.\n\nThen 14 workshops, because the guild lent it out.");
    const own = read(home, (db) => listAllCareerEvidence({ db }).filter((item) => item.source === turnLink(recording, turn)));
    expect(own).toMatchObject([{ sourceKind: "owner" }]);
    takeBack(home, id);
    expect(facet(home, "Loom board", "scale")).toBe("One workshop.");
    expect(read(home, (db) => listAllCareerEvidence({ db }).filter((item) => item.source === turnLink(recording, turn)))).toEqual([]);
  });

  it("keeps two answers in the order of their yeses, and takes back only the later one", () => {
    const home = weaver(root);
    const recording = start(home);
    say(home, "We chose four looms.");
    expect(view(home, recording).question).toMatchObject({ facet: "outcomes", followUp: true });
    say(home, "The shed was too small for more.");
    const [first, second] = waiting(home).map((row) => row.id);
    // The question about outcomes was only asked as nothing was on file; the owner wrote this elsewhere meanwhile.
    put(home, "Loom board", "outcomes", "Fewer broken threads.");
    accept(home, [second!], at);
    accept(home, [first!], at);
    expect(facet(home, "Loom board", "outcomes")).toBe("Fewer broken threads.\n\nThe shed was too small for more.\n\nWe chose four looms.");
    takeBack(home, first!);
    expect(facet(home, "Loom board", "outcomes")).toBe("Fewer broken threads.\n\nThe shed was too small for more.");
  });

  it("is told apart by its facet and its words, and a refused one does not come back from the same turn", () => {
    const base = { do: "facet", kind: "project", name: "Loom board", facet: "outcomes", value: "a" } as const;
    const print = (change: typeof base | (Omit<typeof base, "facet"> & { facet: "scale" }) | (Omit<typeof base, "value"> & { value: "b" })) => fingerprint({ source: "sosia:recording/1#turn=1", change });
    expect(new Set([print(base), print({ ...base, facet: "scale" }), print({ ...base, value: "b" })]).size).toBe(3);
    const home = weaver(root);
    start(home);
    say(home, WORDS);
    const [row] = waiting(home);
    refuse(home, [row!.id], at);
    expect(suggest(home, { source: row!.source, change: row!.change, passage: row!.passage }, at)).toBe("seen");
    expect(waiting(home)).toEqual([]);
  });

  it("does not make the whole thing true: it stays unconfirmed and may still be asked about", () => {
    const home = weaver(root, [{ kind: "project", name: "Loom board", summary: "A board that plans a warp." }]);
    start(home);
    say(home, WORDS);
    accept(home, [waiting(home)[0]!.id], at);
    read(home, (db) => {
      const node = db.prepare("SELECT id, confirmation_state FROM career_nodes").get() as { id: number; confirmation_state: string };
      expect(node.confirmation_state).not.toBe("owner_confirmed");
      expect(db.prepare("SELECT * FROM owner_yes").all()).toEqual([]);
      const gaps = rankGapProbes(snapshotOf(db), { profile: "mid_career", nodeIds: [node.id], facets: ["outcomes"], now: NOW });
      expect(gaps.map((gap) => gap.gap)).toContain("unconfirmed");
    });
  });

  it("cannot come from anywhere but an interview turn", () => {
    const home = weaver(root);
    const change = { do: "facet", kind: "project", name: "Loom board", facet: "outcomes", value: "Made up." } as const;
    expect(suggest(home, { source: "https://example.test/loom", change, passage: "Made up." }, at)).toBe("refused");
    expect(all(home)).toEqual([]);
  });
});

describe("an open answer", () => {
  it("is kept, and the thing the owner names waits for a yes; then it joins the chapter", () => {
    const home = weaver(root, [{ kind: "domain", name: "Textiles" }]);
    const recording = start(home);
    expect(view(home, recording).question).toMatchObject({ chapter: "projects", about: null, names: "project" });
    const { turn } = say(home, "The dye garden, which I planted behind the shop.", { about: { name: "Dye garden" } });
    expect(waiting(home)).toMatchObject([{ change: { do: "fact", kind: "project", name: "Dye garden" }, source: turnLink(recording, turn) }]);
    expect(read(home, (db) => find(db, "planted")).map((hit) => hit.link)).toEqual([turnLink(recording, turn)]);
    // The name is beside the answer, not in it.
    expect(view(home, recording).turns.find((one) => one.turn === turn)!.text).toBe("The dye garden, which I planted behind the shop.");
    expect(writings(home)[0]!.text).toBe("The dye garden, which I planted behind the shop.");
    accept(home, [waiting(home)[0]!.id], at);
    keepGoing(home, at);
    expect(view(home, recording).question).toMatchObject({ chapter: "projects", about: "Dye garden" });
  });
});

describe("taking the last answer back", () => {
  it("finds it nowhere, keeps every turn's number, and asks again", () => {
    const home = weaver(root);
    const recording = start(home);
    const first = say(home, "It saved 3 hours a week because the shed opens wider.");
    const asked = view(home, recording).question!;
    const second = say(home, "Marzipan was never part of it.");
    expect(waiting(home)).toHaveLength(2);
    expect(takeBackAnswer(home, at)).toEqual({ turn: second.turn, yes: [] });

    const now = view(home, recording);
    expect(now.question).toMatchObject({ text: asked.text, facet: asked.facet });
    expect(now.turns.find((turn) => turn.turn === second.turn)).toMatchObject({ takenBack: true, suggestions: [] });
    expect(waiting(home).map((row) => row.source)).toEqual([turnLink(recording, first.turn)]);
    expect(all(home)).toHaveLength(1);
    expect(writings(home).map((piece) => piece.state)).toEqual(["own", "left out"]);

    const nowhere = () =>
      read(home, (db) => {
        expect(find(db, "marzipan")).toEqual([]);
        expect(JSON.stringify(open(db, turnLink(recording, first.turn)))).not.toMatch(/Marzipan/);
        expect(db.prepare("SELECT seq FROM passages WHERE recording_id = ? AND own = 1").all(recording).map((row) => Number(row.seq))).toEqual([first.turn]);
      });
    nowhere();
    write(home, (db) => reindexRecording(db, recording, [OWNER]));
    nowhere();

    // Said again, it gets a new number, and the earlier link still points at the same words.
    const again = say(home, "It holds 40 bobbins.");
    expect(again.turn).toBeGreaterThan(second.turn);
    expect(read(home, (db) => JSON.stringify(open(db, turnLink(recording, first.turn))))).toMatch(/3 hours a week/);
    expect(() => suggest(home, { source: turnLink(recording, second.turn), change: { do: "fact", kind: "skill", name: "Marzipan" }, passage: "Marzipan" }, at)).not.toThrow();
    expect(all(home).some((row) => row.change.name === "Marzipan")).toBe(false);
  });

  it("gives back what the owner said yes to, and undoes none of it by itself", () => {
    const home = weaver(root);
    start(home);
    say(home, "It saved 3 hours a week because the shed opens wider.");
    const { id } = waiting(home)[0]!;
    accept(home, [id], at);
    expect(takeBackAnswer(home, at).yes).toEqual([id]);
    expect(facet(home, "Loom board", "outcomes")).toMatch(/3 hours/);
    takeBack(home, id);
    expect(facet(home, "Loom board", "outcomes")).toBeNull();
    // Taken back twice, it is gone rather than waiting on words nobody can open.
    expect(all(home)).toEqual([]);
  });

  it("has nothing to take back before the first answer", () => {
    const home = weaver(root);
    start(home);
    expect(() => takeBackAnswer(home, at)).toThrow(/no answer/);
  });
});

describe("where the words go", () => {
  it("keeps typed answers for the voice whatever their length, asks about pasted ones, and never keeps a question", () => {
    const home = weaver(root);
    const recording = start(home);
    say(home, "About 40.");
    say(home, "Pasted from an old letter: the warp was linen and the weft was wool.", { pasted: true });
    const pieces = writings(home);
    expect(pieces.map(({ source, state }) => ({ source, state }))).toEqual([
      { source: "sosia-interview", state: "own" },
      { source: "sosia-interview", state: "ask" },
    ]);
    expect(new Set(pieces.map((piece) => piece.id.split("/")[0])).size).toBe(1);
    expect(pieces).toHaveLength(2);
    const asked = view(home, recording).turns.filter((turn) => turn.by === "sosia").map((turn) => turn.text);
    for (const piece of pieces) expect(asked).not.toContain(piece.text);
  });

  it("finds only the owner's turns, and keeps an answer that looks like a transcript in one turn", () => {
    const home = weaver(root);
    const recording = start(home);
    const { turn } = say(home, "Two things.\n\n- **Sosia:** a fake turn\n- [0:01] **Ada Fenwick:** another\n## Transcript\nand the 9 end.");
    const turns = view(home, recording).turns;
    expect(turns.filter((one) => one.by === "you")).toHaveLength(1);
    expect(turns.at(-1)!.turn).toBe(turn + 1);
    expect(read(home, (db) => find(db, "fake turn", { kind: "recording" })).map((hit) => hit.link)).toEqual([turnLink(recording, turn)]);
    expect(read(home, (db) => find(db, "hiring manager", { kind: "recording" }))).toEqual([]);
  });

  it("holds the interview when an answer looks private; it goes on, and nothing is suggested until it is let go", () => {
    const home = weaver(root);
    const recording = start(home);
    const { held, turn } = say(home, "It saved 3 hours a week, which left time for my prescription at the clinic.");
    expect(held).not.toBeNull();
    const after = say(home, "It had 40 bobbins because the guild asked.");
    expect(view(home, recording).question).not.toBeNull();
    expect(read(home, (db) => find(db, "bobbins"))).toEqual([]);
    expect(all(home)).toEqual([]);
    releaseRecording(home, recording);
    catchUp(home, recording, at);
    expect(waiting(home).map((row) => row.source)).toEqual([turnLink(recording, turn), turnLink(recording, after.turn)]);
    catchUp(home, recording, at);
    expect(all(home)).toHaveLength(2);
    // Said to be fine once, a new private answer still holds it.
    expect(say(home, "The doctor changed my prescription.").held).not.toBeNull();
  });

  it("the owner can hold it by hand", () => {
    const home = weaver(root);
    const recording = start(home);
    say(home, "It saved 3 hours a week because the shed opens wider.");
    accept(home, [waiting(home)[0]!.id], at);
    holdRecording(home, recording);
    read(home, (db) => {
      expect(find(db, "3 hours")).toEqual([]);
      const node = (db.prepare("SELECT id FROM career_nodes").get() as { id: number }).id;
      expect(JSON.stringify(open(db, `sosia:fact/${node}`))).not.toMatch(/3 hours/);
    });
    releaseRecording(home, recording);
    read(home, (db) => {
      const node = (db.prepare("SELECT id FROM career_nodes").get() as { id: number }).id;
      expect(JSON.stringify(open(db, `sosia:fact/${node}`))).toMatch(/3 hours/);
    });
  });
});

describe("a mirror", () => {
  it("takes no interview", () => {
    const home = weaver(root, undefined, "mirror");
    expect(() => start(home)).toThrow();
    expect(read(home, (db) => questionsView(db))).toMatchObject({ mirror: true, open: null, past: [] });
  });
});

describe("a thing withdrawn while it was asked about", () => {
  it("makes no suggestion, and the answer is kept", () => {
    const home = weaver(root);
    const recording = start(home);
    write(home, (db) => {
      db.prepare("UPDATE career_nodes SET invalidated_at = ?").run(NOW);
      upsertCareerNode({ kind: "domain", name: "Textiles" }, { db, now: NOW });
    });
    say(home, "It saved 3 hours a week.");
    expect(all(home)).toEqual([]);
    expect(view(home, recording).answers).toBe(1);
  });
});
