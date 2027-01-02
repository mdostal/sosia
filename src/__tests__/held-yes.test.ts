// The owner's yes beside something held. A held fact is never spoken of, never confirmed by a yes to a free suggestion of
// the same name, and gives it no value; once its source is let go the owner is asked whether the two are one. Also what an
// interview that is under way, an attribute and a skill's version would tell. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { autoLog } from "../auto-accept.ts";
import { careerCards } from "../career-cards.ts";
import { openChoices } from "../choices.ts";
import { connections, themes } from "../connections.ts";
import { askForOthers } from "../for-others.ts";
import { addCareerEvidence, linkCareerNodes, saveCareerFacet, upsertCareerNode, upsertSkillVersion, type CareerNodeKind } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { answerPrompt, readAnswers } from "../interview/read.ts";
import { answerQuestion, questionsView, skipChapter, skipQuestion, startInterview, takeBackAnswer, viewInterview, wrapUp } from "../interview/session.ts";
import type { ModelClient } from "../model/client.ts";
import { addNeighbour, openNeighbours } from "../neighbours.ts";
import { listEvidence, listFacts, listWaiting, openSource, readRecording } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, refuse, sayNoToFact, sayOfFact, sayYesToFact, suggest, takeBack, write, type Change } from "../record.ts";
import { nextTalk, readBack } from "../review.ts";
import { answerSameName, sameNames, takeBackSameName } from "../same-name.ts";
import { skillsFor } from "../skills.ts";
import { spans } from "../spans.ts";
import { statesFor } from "../state.ts";
import { bears, find, named, open, prove, resumeFacts, status } from "../twin.ts";
import { answerShown, read, skipShown, turnNow, waiting } from "./interview-fixture.ts";

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW };
/** Only the held paper says this word. */
const SECRET = "quartzfinch77";

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-yes-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Juno Pell"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const paper = (name: string, text: string): { id: number; link: string } => {
  const { id, link } = addDocument(home, { name, text }, at);
  return { id, link: `${link}#line=1` };
};
/** A fact the paper gives, and nothing else. */
const plant = (source: string, kind: CareerNodeKind, name: string, extra: Record<string, unknown> = {}): number =>
  write(home, (db) => {
    const node = upsertCareerNode({ kind, name, confirmationState: "inferred", ...extra }, { db, now: NOW });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source, passage: `${name}, ${SECRET}` }, { db, now: NOW });
    indexFacts(db);
    return node.id;
  });
const offer = (change: Change, source: string): number => {
  expect(suggest(home, { source, change, passage: change.kind === "tie" as never ? "" : (change as { name: string }).name }, at)).toBe("added");
  return waiting(home).at(-1)!.id;
};
const factOf = (link: string): number => Number(link.split("/").at(-1));

const KINDS: Array<{ kind: CareerNodeKind; name: string; change?: Partial<Extract<Change, { do: "fact" }>>; held?: Record<string, unknown> }> = [
  { kind: "skill", name: "Ash Glazing" },
  { kind: "domain", name: "Kiln History" },
  { kind: "client", name: "Marsh Pottery" },
  { kind: "employer", name: "Quill Kilns" },
  { kind: "project", name: "Long Shelf", change: { from: "2020-01" }, held: { validFrom: "2020-01", validTo: "2020-09" } },
  { kind: "role", name: "Night Stoker", change: { employer: "Quill Kilns", from: "2020-01" }, held: { validFrom: "2020-01", validTo: "2023-11" } },
  { kind: "certification", name: "Harbour Safety", held: { validFrom: "2019-04", attributes: { issuer: `${SECRET} Board`, credentialId: `${SECRET}-9` } } },
];

/** What every reader says, as one text. */
const everywhere = (facts: number[]): string => {
  const choices = openChoices(home), store = openNeighbours(home);
  const { neighbour } = addNeighbour(store, { name: `Reader ${++readers}`, reads: ["skills"] });
  store.close();
  try {
    return read(home, (db) => JSON.stringify([
      listFacts(db, { limit: 200 }), status(db), themes(db), connections(db), listWaiting(db), careerCards(db), nextTalk(db), readBack(db, "yes"), spans(db), sameNames(db), questionsView(db),
      ...KINDS.flatMap(({ name }) => [find(db, name), prove(db, name), bears(db, name), named(db, name), resumeFacts(db, name)]), find(db, SECRET),
      ...facts.flatMap((id) => [open(db, `sosia:fact/${id}`), openSource(db, `sosia:fact/${id}`), listEvidence(db, { fact: `sosia:fact/${id}` }), askForOthers(db, choices, { tool: "open", link: `sosia:fact/${id}` })]),
      autoLog(db, { program: () => null } as never), skillsFor(home, neighbour, {}),
    ]));
  } finally {
    choices.close();
  }
};
/** The record itself, row by row. Ids a yes used are not given again, so sequences are left out. */
const dump = (): string =>
  read(home, (db) => JSON.stringify(["career_nodes", "career_edges", "career_evidence", "career_skill_versions", "career_facets", "owner_yes", "find_index", "piece_origin"].map((table) => [table, db.prepare(`SELECT * FROM ${table}`).all().map((row) => JSON.stringify(row)).sort()])));
const row = (id: number): Record<string, unknown> => read(home, (db) => db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(id) as Record<string, unknown>);
const live = (kind: string, name: string): number[] => read(home, (db) => (db.prepare("SELECT id FROM career_nodes WHERE kind = ? AND name = ? AND invalidated_at IS NULL ORDER BY id").all(kind, name) as Array<{ id: number }>).map(({ id }) => id));
const stateOf = (id: number): string => read(home, (db) => statesFor(db)({ nodeId: id }).state);

describe.each(KINDS)("a yes to a free suggestion named like a held fact: $kind", ({ kind, name, change: more, held: extra }) => {
  const setUp = () => {
    const secret = paper("held.txt", `${name}, ${SECRET}`), free = paper("free.txt", `${name}, as anybody may read`);
    const held = plant(secret.link, kind, name, { summary: `${SECRET} summary`, fluencyTier: "architect", ...extra });
    if (kind === "role") {
      // The held paper gives the employer too.
      const firm = plant(secret.link, "employer", "Quill Kilns", { summary: `${SECRET} firm` });
      write(home, (db) => {
        const edge = linkCareerNodes({ fromId: held, toId: firm, relation: "role_at" }, { db, now: NOW });
        addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: secret.link, passage: SECRET }, { db, now: NOW });
      });
    }
    holdPaper(home, secret.id);
    expect(stateOf(held)).toBe("held");
    const change = { do: "fact", kind, name, ...more } as Change;
    return { secret, free, held, change, id: offer(change, free.link) };
  };

  it("asks nothing about it, confirms nothing of it, and undo puts everything back", () => {
    const { held, id } = setUp();
    expect(JSON.stringify(read(home, (db) => listWaiting(db)))).not.toContain(`sosia:fact/${held}`);
    const before = dump(), was = row(held);
    const { link } = accept(home, [id], at)[0]!;
    const own = factOf(link);
    expect(own).not.toBe(held);
    expect(row(held)).toEqual(was);
    expect(stateOf(held)).toBe("held");
    expect(stateOf(own)).toBe("yes");
    expect(row(own)).toMatchObject({ name, summary: null, fluency_tier: null, valid_to: null });
    expect(everywhere([own, held])).not.toContain(SECRET);
    expect(read(home, (db) => open(db, `sosia:fact/${held}`))).toBeNull();
    expect(read(home, sameNames)).toEqual([]);
    takeBack(home, id);
    expect(dump()).toBe(before);
    expect(waiting(home).map((one) => one.id)).toEqual([id]);
  });

  it("is followed by one question once the paper is let go, and by one fact after \"the same\"", () => {
    const { secret, held, id } = setUp();
    const own = factOf(accept(home, [id], at)[0]!.link);
    releasePaper(home, secret.id);
    expect(live(kind, name)).toEqual([held, own].sort((a, b) => a - b));
    const before = dump();
    // A role's employer stands beside a held one too, and is asked about first.
    for (let n = 0; n < 3; n += 1) {
      const pair = read(home, sameNames)[0];
      if (!pair) break;
      expect(pair.own.id).not.toBe(pair.other.id);
      answerSameName(home, pair.own.id, pair.other.id, true, at);
    }
    expect(read(home, sameNames)).toEqual([]);
    expect(live(kind, name)).toEqual([own]);
    if (kind === "role") expect(live("employer", "Quill Kilns")).toHaveLength(1);
    expect(stateOf(own)).toBe("yes");
    expect(everywhere([own])).toContain(secret.link);
    for (const { id: join } of read(home, (db) => db.prepare("SELECT id FROM joins WHERE undone_at IS NULL ORDER BY id DESC").all() as Array<{ id: number }>)) takeBackSameName(home, { join }, at);
    expect(live(kind, name)).toHaveLength(2);
    expect(read(home, sameNames).length).toBeGreaterThan(0);
    expect(JSON.parse(dump())[2]).toEqual(JSON.parse(before)[2]);
  });

  it("is not asked again after \"two\", and waits again when that is taken back", () => {
    const { secret, held, id } = setUp();
    const own = factOf(accept(home, [id], at)[0]!.link);
    releasePaper(home, secret.id);
    const before = read(home, sameNames);
    expect(before.map((one) => [one.own.id, one.other.id])).toContainEqual([own, held]);
    answerSameName(home, own, held, false, at);
    expect(read(home, sameNames)).toHaveLength(before.length - 1);
    expect(live(kind, name)).toHaveLength(2);
    expect(() => answerSameName(home, own, held, true, at)).toThrow(/does not wait any more/);
    takeBackSameName(home, { own, other: held });
    expect(read(home, sameNames)).toEqual(before);
  });

  it("is asked only while both show", () => {
    const { secret, id } = setUp();
    accept(home, [id], at);
    releasePaper(home, secret.id);
    expect(read(home, sameNames).length).toBeGreaterThan(0);
    holdPaper(home, secret.id);
    expect(read(home, sameNames)).toEqual([]);
    expect(everywhere([])).not.toContain(SECRET);
  });

  it("a no to it leaves the held one as it is", () => {
    const { held, id } = setUp(), was = row(held);
    refuse(home, [id], at);
    expect(row(held)).toEqual(was);
    expect(stateOf(held)).toBe("held");
  });
});

let readers = 0;
it("two held facts of one name are no question the owner hears of", () => {
  const secret = paper("held.txt", `A page with ${SECRET} on it, and nothing else of note`), free = paper("free.txt", "Night Stoker, as anybody may read");
  plant(secret.link, "role", "Night Stoker", { validFrom: "2018-01", attributes: { suggestionEmployer: `${SECRET} Works` } });
  write(home, (db) => {
    const node = upsertCareerNode({ kind: "role", name: "Night Stoker", identityKey: "other", validFrom: "2021-01", attributes: { suggestionEmployer: `${SECRET} Yard` } }, { db, now: NOW });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: secret.link, passage: SECRET }, { db, now: NOW });
  });
  holdPaper(home, secret.id);
  const id = offer({ do: "fact", kind: "role", name: "Night Stoker" } as Change, free.link);
  expect(everywhere([])).not.toContain(SECRET);
  expect(accept(home, [id], at)).toHaveLength(1);
  releasePaper(home, secret.id);
  expect(read(home, sameNames)).toHaveLength(2);
});

it("a yes to a level or to evidence makes a fact of its own too", () => {
  const secret = paper("held.txt", `A page with ${SECRET} on it, and nothing else of note`), free = paper("free.txt", "Ash Glazing, as anybody may read");
  const held = plant(secret.link, "skill", "Ash Glazing", { fluencyTier: "architect" }), was = row(held);
  holdPaper(home, secret.id);
  const own = factOf(accept(home, [offer({ do: "level", kind: "skill", name: "Ash Glazing", level: "entry" }, free.link)], at)[0]!.link);
  expect(own).not.toBe(held);
  expect(row(held)).toEqual(was);
  expect(row(own)).toMatchObject({ fluency_tier: "exposure" });
  // The next one is about the fact that shows.
  expect(factOf(accept(home, [offer({ do: "evidence", kind: "skill", name: "Ash Glazing", stance: "affirms" }, paper("more.txt", "Ash Glazing again").link)], at)[0]!.link)).toBe(own);
  expect(row(held)).toEqual(was);
});

it("a name the owner denied is denied for the other one too, once they say it is the same", () => {
  const secret = paper("held.txt", `A page with ${SECRET} on it, and nothing else of note`), free = paper("free.txt", "Ash Glazing, as anybody may read");
  const held = plant(secret.link, "skill", "Ash Glazing");
  holdPaper(home, secret.id);
  const own = factOf(accept(home, [offer({ do: "evidence", kind: "skill", name: "Ash Glazing", stance: "denies" }, free.link)], at)[0]!.link);
  expect(stateOf(held)).toBe("held");
  releasePaper(home, secret.id);
  expect(read(home, sameNames)).toMatchObject([{ denied: true, own: { id: own }, other: { id: held } }]);
  answerSameName(home, own, held, true, at);
  expect(stateOf(held)).toBe("denied");
  expect(read(home, sameNames)).toEqual([]);
});

describe("the labels on Waiting and in the read-back", () => {
  const changes: Array<[string, Change]> = [
    ["level", { do: "level", kind: "skill", name: "Ash Glazing", level: "intermediate" }],
    ["test", { do: "test", kind: "skill", name: "Ash Glazing", level: "intermediate", test: "Glaze quiz" }],
    ["evidence", { do: "evidence", kind: "skill", name: "Ash Glazing", stance: "affirms" }],
    ["fact", { do: "fact", kind: "skill", name: "Ash Glazing" }],
    ["certificate", { do: "fact", kind: "certification", name: "Harbour Safety" }],
    ["role", { do: "fact", kind: "role", name: "Night Stoker", from: "2020" }],
  ];
  it.each(changes)("say the same of a %s with a held fact on file as without one", (_what, change) => {
    const said = (withHeld: boolean): unknown => {
      home = path.join(root, withHeld ? "with" : "without");
      const db = createTwin(twinDbPath(home), "own");
      setMeta(db, "owner_names", JSON.stringify(["Juno Pell"]));
      db.close();
      const secret = paper("held.txt", `A page with ${SECRET} on it, and nothing else of note`), free = paper("free.txt", "Free words on Ash Glazing, Harbour Safety and the Night Stoker, for anybody to read");
      if (withHeld) {
        plant(secret.link, "skill", "Ash Glazing", { fluencyTier: "architect", summary: SECRET });
        plant(secret.link, "certification", "Harbour Safety", { validFrom: "2019-04", attributes: { issuer: SECRET, credentialId: "N-9" } });
        plant(secret.link, "role", "Night Stoker", { validFrom: "2020-03", validTo: "2022-08" });
      }
      holdPaper(home, secret.id);
      offer(change, free.link);
      return read(home, (db) => ({ waiting: listWaiting(db), talk: nextTalk(db), back: readBack(db, "yes"), cards: careerCards(db).cards }));
    };
    expect(JSON.stringify(said(true))).toBe(JSON.stringify(said(false)));
  });
});

it("a visible fact's attributes, key and other names never name a held one", () => {
  const secret = paper("held.txt", `A page with ${SECRET} on it, and nothing else of note`), free = paper("free.txt", "Free words on Ash Glazing, Harbour Safety and the Night Stoker, for anybody to read");
  const firm = plant(secret.link, "employer", `${SECRET} Works`, { attributes: { aliases: [`${SECRET} Yard`] } });
  const skill = plant(secret.link, "skill", `${SECRET} Firing`);
  const role = plant(free.link, "role", "Night Stoker", {
    identityKey: `night stoker@${SECRET} works`,
    attributes: { suggestionEmployer: `${SECRET} Works`, suggestionEmployerId: firm, aliases: [`${SECRET} Firing`, "Stoker of the night"], parent: { link: `sosia:fact/${skill}`, name: `${SECRET} Firing` }, seenIn: secret.link, note: `Hired by ${SECRET} Yard`, shift: "late" },
  });
  const glazing = plant(free.link, "skill", "Ash Glazing", { attributes: { otherNames: [`${SECRET} Firing`, "Wood ash glaze"], aliases: [`${SECRET} Firing`] } });
  holdPaper(home, secret.id);
  // The passage of the free paper is not what this is about.
  write(home, (db) => db.exec("UPDATE career_evidence SET passage = 'free words'; DELETE FROM find_index"));
  expect(everywhere([role, glazing])).not.toContain(SECRET);
  const opened = read(home, (db) => open(db, `sosia:fact/${role}`)) as { fact: { node: { attributes: Record<string, unknown> } } };
  expect(opened.fact.node).not.toHaveProperty("key");
  expect(opened.fact.node.attributes).toEqual({ aliases: ["Stoker of the night"], parent: {}, shift: "late" });
  releasePaper(home, secret.id);
  const back = read(home, (db) => open(db, `sosia:fact/${role}`)) as typeof opened;
  expect(back.fact.node.attributes).toMatchObject({ suggestionEmployer: `${SECRET} Works`, suggestionEmployerId: firm, note: `Hired by ${SECRET} Yard` });
});

it("a version only held papers give is hidden, and is back with them", () => {
  const secret = paper("held.txt", `A page with ${SECRET} on it, and nothing else of note`), free = paper("free.txt", "Ash Glazing 2");
  const skill = plant(free.link, "skill", "Ash Glazing");
  write(home, (db) => {
    db.exec("UPDATE career_evidence SET passage = 'free words'");
    for (const [version, sources] of [["2", [free.link]], [`${SECRET} 7`, [secret.link]], ["5", [secret.link, free.link]], ["9", []]] as Array<[string, string[]]>) {
      const { id } = upsertSkillVersion({ skillId: skill, version, start: "2020" }, { db, now: NOW });
      for (const source of sources) addCareerEvidence({ versionId: id }, { sourceKind: "document", source, passage: version === "5" ? "five" : version }, { db, now: NOW });
    }
  });
  const versions = (): string[][] => read(home, (db) => [
    (open(db, `sosia:fact/${skill}`) as { fact: { versions: Array<{ version: string }> } }).fact.versions.map((one) => one.version),
    (resumeFacts(db, "Ash Glazing") as unknown as { facts: Array<{ versions: Array<{ version: string }> }> }).facts[0]!.versions.map((one) => one.version),
  ]);
  const all = versions();
  expect(all[0]).toHaveLength(4);
  holdPaper(home, secret.id);
  for (const list of versions()) expect([...list].sort()).toEqual(["2", "5", "9"]);
  expect(everywhere([skill])).not.toContain(SECRET);
  releasePaper(home, secret.id);
  expect(versions()).toEqual(all);
});

describe("an interview under way, when the thing it asks about becomes held", () => {
  const A = `${SECRET} board`, B = "Dye book";
  /** Two projects, each from its own paper. The interview asks about the first one. */
  const setUp = () => {
    const papers = { [A]: paper("a.txt", "first"), [B]: paper("b.txt", "second") };
    const ids = { [A]: plant(papers[A]!.link, "project", A, { confirmationState: "inferred" }), [B]: plant(papers[B]!.link, "project", B) };
    write(home, (db) => db.exec(`UPDATE career_evidence SET passage = 'words'`));
    const recording = startInterview(home, { depth: "mid_career", now: NOW });
    for (let n = 0; n < 6 && look(recording).question?.about !== A; n += 1) skipShown(home, at);
    expect(look(recording).question?.about).toBe(A);
    return { recording, paper: papers[A]!, node: ids[A]! };
  };
  const look = (recording: number) => read(home, (db) => viewInterview(db, recording))!;
  const told = (recording: number): string => read(home, (db) => JSON.stringify([viewInterview(db, recording), questionsView(db), readRecording(db, recording), readRecording(db, recording, { show: true }), listWaiting(db), nextTalk(db), readBack(db, "yes"), find(db, SECRET), open(db, `sosia:recording/${recording}`)]));

  it("goes on to the next question without naming it", () => {
    const { recording, paper: held } = setUp();
    holdPaper(home, held.id);
    const before = dump(), { question } = look(recording);
    expect(question).not.toBeNull();
    expect(question!.about).not.toBe(A);
    expect(told(recording)).not.toContain(SECRET);
    expect(dump()).toBe(before);
    // Words typed under the old question never become the answer to the new one.
    expect(() => answerQuestion(home, { text: "It holds the looms." } as never, at)).toThrow(/Say which question this is about/);
    expect(() => answerQuestion(home, { text: "It holds the looms.", turn: question!.turn - 1 }, at)).toThrow(/Another question waits now/);
    for (const pass of [skipQuestion, skipChapter]) expect(() => pass(home, question!.turn - 1, at)).toThrow(/Another question waits now/);
    expect(dump()).toBe(before);
    answerQuestion(home, { text: "We dyed the wool in the yard.", turn: question!.turn }, at);
    expect(told(recording)).not.toContain(SECRET);
    expect(look(recording).turns.map((one) => one.text)).toContain("We dyed the wool in the yard.");
    for (let n = 0; n < 12 && look(recording).question; n += 1) {
      expect(look(recording).question!.about).not.toBe(A);
      skipShown(home, at);
    }
    expect(told(recording)).not.toContain(SECRET);
  });

  it("shows, asks, sends and counts nothing of an answer about it, and has all of it back once let go", async () => {
    const { recording, paper: held } = setUp();
    answerShown(home, { text: "It tells each weaver which loom is free." }, at);
    const facet = waiting(home).filter((one) => one.change.do === "facet");
    expect(facet).toHaveLength(1);
    const before = { ...look(recording), updatedAt: "" };
    expect(JSON.stringify(before)).toContain(A);
    holdPaper(home, held.id);
    expect(told(recording)).not.toContain(SECRET);
    expect(read(home, (db) => listWaiting(db)).items).toEqual([]);
    expect(look(recording)).toMatchObject({ waiting: 0, unread: 0, answers: 0 });
    const sent: string[] = [];
    const reader = { setting: {}, chat: async (input: unknown) => { sent.push(JSON.stringify(input)); return { text: "[]" }; } } as unknown as ModelClient;
    await readAnswers(home, recording, reader, at);
    expect(sent).toEqual([]);
    expect(() => takeBackAnswer(home, at)).toThrow(/no answer to take back/);
    expect(() => accept(home, [facet[0]!.id], at)).toThrow(/^What these words are about is not in the record now$/);
    releasePaper(home, held.id);
    expect(told(recording)).toContain(SECRET);
    expect({ ...look(recording), updatedAt: "" }).toEqual(before);
  });

  it("asks about it again once it is let go", () => {
    const { recording, paper: held } = setUp();
    holdPaper(home, held.id);
    skipShown(home, at);
    releasePaper(home, held.id);
    const asked: Array<string | null> = [];
    for (let n = 0; n < 20 && look(recording).question; n += 1) {
      asked.push(look(recording).question!.about);
      skipShown(home, at);
    }
    expect(asked).toContain(A);
  });

  it("can be wrapped up", () => {
    const { recording, paper: held } = setUp();
    answerShown(home, { text: "It tells each weaver which loom is free." }, at);
    holdPaper(home, held.id);
    expect(wrapUp(home, at)).toEqual({ waiting: 0 });
    expect(told(recording)).not.toContain(SECRET);
  });

  it("leaves the time at a held employer out of the chapters and the prompt", () => {
    const secret = paper("firm.txt", "firm"), free = paper("job.txt", "job");
    const firm = plant(secret.link, "employer", `${SECRET} Works`), role = plant(free.link, "role", "Night Stoker", { validFrom: "2018-01", validTo: "2021-01" });
    write(home, (db) => {
      db.exec("UPDATE career_evidence SET passage = 'words'");
      const edge = linkCareerNodes({ fromId: role, toId: firm, relation: "role_at" }, { db, now: NOW });
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: free.link, passage: "words" }, { db, now: NOW });
    });
    const recording = startInterview(home, { depth: "staff_exec", now: NOW });
    expect(told(recording)).toContain(SECRET);
    holdPaper(home, secret.id);
    expect(told(recording)).not.toContain(SECRET);
    for (let n = 0; n < 20 && look(recording).question; n += 1) {
      answerQuestion(home, { text: `Number ${n} of the night shifts.`, turn: look(recording).question!.turn, moveOn: true }, at);
      expect(told(recording)).not.toContain(SECRET);
    }
    expect(answerPrompt({ question: "What was it?", chapter: "", thing: null, facet: null, answer: "words" })).not.toContain("The chapter");
  });
});

describe("the POST routes, over HTTP", () => {
  it("say nothing of a held fact of any kind, in no answer and no error", async () => {
    const secret = paper("held.txt", `${SECRET} Throwing, and nothing else of note`), free = paper("free.txt", KINDS.map(({ name }) => name).join(", "));
    const held = KINDS.map(({ kind, name, held: extra }) => ({ kind, name: `${SECRET} ${name}`, id: plant(secret.link, kind, `${SECRET} ${name}`, { summary: SECRET, ...extra }) }));
    const twins = KINDS.map(({ kind, name, held: extra }) => ({ kind, name, id: plant(secret.link, kind, name, { summary: SECRET, fluencyTier: "architect", ...extra }) }));
    const shownSkill = plant(free.link, "skill", "Free Firing");
    write(home, (db) => {
      db.prepare("UPDATE career_evidence SET passage = 'free words' WHERE source = ?").run(free.link);
      saveCareerFacet({ nodeId: held[0]!.id, facet: "scale", value: SECRET, status: "answered", source: secret.link }, { db, now: NOW });
      const edge = linkCareerNodes({ fromId: shownSkill, toId: held[1]!.id, relation: "in_domain" }, { db, now: NOW });
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: free.link, passage: "free words" }, { db, now: NOW });
    });
    const recording = startInterview(home, { depth: "mid_career", now: NOW });
    answerShown(home, { text: "It was ready in spring." }, at);
    const facets = waiting(home).map((one) => one.id);
    const fromHeld = offer({ do: "fact", kind: "skill", name: `${SECRET} Throwing` }, secret.link);
    holdPaper(home, secret.id);
    const offered = KINDS.map(({ kind, name, change }) => offer({ do: "fact", kind, name, ...change } as Change, free.link));

    const probe = process.env.SOSIA_UPDATE_PROBE;
    process.env.SOSIA_UPDATE_PROBE = "1";
    const session = new Session(), server = await startServer({ home, port: 0, session });
    const answers: Array<{ route: string; sent: string; status: number; body: string }> = [];
    try {
      const origin = `http://127.0.0.1:${server.port}`;
      const { key } = (await (await fetch(`${origin}/api/start`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) })).json()) as { key: string };
      const post = async (route: string, body: unknown, method = "POST"): Promise<{ status: number; body: string }> => {
        const res = await fetch(`${origin}${route}`, { method, headers: { authorization: `Bearer ${key}`, origin, "content-type": "application/json" }, body: JSON.stringify(body) });
        const answer = { route, sent: JSON.stringify(body), status: res.status, body: await res.text() };
        answers.push(answer);
        return answer;
      };
      // Nothing that is sent says the word, so an answer that has it got it from the twin.
      await post("/api/sides", { name: "Outside" });
      const side = (JSON.parse(answers.at(-1)!.body) as { side: { id: number } }).side.id;
      const everyHeld = [...held, ...twins];
      for (const { id } of everyHeld) {
        await post("/api/facts/yes", { id });
        await post("/api/facts/no", { id });
        await post("/api/facts/life", { id, life: "work" });
        await post("/api/facts/life", { id, since: "2020" });
        await post("/api/same-name", { own: shownSkill, other: id, same: true });
        await post("/api/same-name", { own: id, other: shownSkill, same: false });
        await post("/api/hardly-shown/shown", { link: `sosia:fact/${id}` });
        await post("/api/sides/cross", { link: `sosia:fact/${id}`, side, yes: true });
        await post("/api/sides/pieces", { link: `sosia:fact/${id}`, side }, "PUT");
        await post("/api/forget", { link: `sosia:fact/${id}` });
        for (const other of offered) await post("/api/suggestions/accept", { id: other, target: id });
      }
      for (const id of [...facets, fromHeld]) {
        await post("/api/suggestions/accept", { id });
        await post("/api/suggestions/refuse", { id });
        await post("/api/suggestions/take-back", { id });
      }
      // The cards as they stand, each line with a yes: taken back right after, so the rest is asked of the same twin.
      const cards = (JSON.parse((await post("/api/career-cards/next", { seen: [] })).body) as { cards: Array<{ lines: Array<{ key: string }> }> }).cards;
      for (const { key: line } of cards.flatMap(({ lines }) => lines)) {
        const { lines } = JSON.parse((await post("/api/career-cards", { lines: [{ key: line, yes: true }] })).body) as { lines?: Array<{ takeBack?: number[] }> };
        for (const id of lines?.[0]?.takeBack ?? []) await post("/api/suggestions/take-back", { id });
      }
      const review = await post("/api/review", { answer: "yes" });
      const token = (JSON.parse(review.body) as { token?: string }).token;
      await post("/api/review", { answer: "yes", yes: token ?? "none" });
      for (const level of ["careful", "wide"]) await post("/api/auto/look", { level });
      for (const [step, body] of [["pause", {}], ["resume", {}], ["answer", { text: "It was ready in spring." }], ["skip", {}], ["answer", { text: "More of it.", about: { kind: "skill", name: "Ash Glazing" } }], ["take-back", {}], ["skip-chapter", {}], ["keep-going", {}], ["read", { recording }], ["wrap-up", {}], ["start", {}]] as const) await post(`/api/questions/${step}`, step === "answer" || step.startsWith("skip") ? { turn: turnNow(home), ...body } : body);
      for (const [n, id] of offered.entries()) {
        const { kind, name } = KINDS[n]!;
        await post("/api/suggestions/accept", { id });
        await post("/api/suggestions/take-back", { id });
        await post("/api/suggestions/accept", { id, change: { do: "fact", kind, name: `${name} too` } });
        await post("/api/suggestions/take-back", { id });
        await post("/api/suggestions/refuse", { id });
      }
      await post("/api/documents/text", { name: "another.txt", text: "Ash Glazing", as: "document" });
      await post("/api/drafts/check", { text: "I know Ash Glazing and worked as Night Stoker at Quill Kilns." });
      for (const word of ["Glazing", "History"]) for (const step of ["suggest", "refuse"]) await post(`/api/hardly-shown/${step}`, { word });
      await post("/api/career-cards", { lines: [{ key: "0".repeat(32), yes: true }] });
      await post("/api/career-cards/answer-question", { print: "0".repeat(32), question: "none", choice: "none" });
      await post("/api/auto/set", { enabled: true, level: "wide" });
      await post("/api/auto/run", {});
      await post("/api/public", { print: "0".repeat(64) });
    } finally {
      await server.close();
      if (probe === undefined) delete process.env.SOSIA_UPDATE_PROBE;
      else process.env.SOSIA_UPDATE_PROBE = probe;
    }
    expect(answers.filter(({ body }) => body.toLowerCase().includes(SECRET)).map(({ route, sent, body }) => `${route} ${sent}: ${body}`)).toEqual([]);
    expect(answers.filter(({ status: code }) => code >= 500).map(({ route, sent, body }) => `${route} ${sent}: ${body}`)).toEqual([]);
    // The walk did walk: every route took at least one call it could read.
    const unread = [...new Set(answers.map(({ route }) => route))].filter((route) => answers.filter((one) => one.route === route).every(({ body }) => /"bad_request"/.test(body)));
    // Forgetting takes no fact at all, and a word is only offered when it stands in the list: both say so of anything.
    expect(unread).toEqual(["/api/forget", "/api/hardly-shown/suggest"]);
    for (const route of ["/api/suggestions/accept", "/api/suggestions/take-back", "/api/career-cards", "/api/questions/answer", "/api/auto/run"]) expect(answers.some((one) => one.route === route && one.status === 200), route).toBe(true);
    for (const { id } of [...held, ...twins]) expect(stateOf(id)).toBe("held");
  });
});

it("a held fact takes no yes, no no and no mark by its number", () => {
  const secret = paper("held.txt", `A page with ${SECRET} on it, and nothing else of note`), free = paper("free.txt", "Ash Glazing, as anybody may read");
  const held = plant(secret.link, "skill", "Ash Glazing");
  holdPaper(home, secret.id);
  const own = factOf(accept(home, [offer({ do: "fact", kind: "skill", name: "Ash Glazing" }, free.link)], at)[0]!.link);
  expect(own).not.toBe(held);
  // By its number: it takes neither, and the answer is the one for a number nobody has.
  const was = row(held);
  for (const say of [sayYesToFact, sayNoToFact]) expect(() => say(home, held, at)).toThrow(new RegExp(`^No fact ${held}$`));
  expect(() => sayOfFact(home, held, { life: "work" } as never, at)).toThrow("That fact is not here");
  expect(row(held)).toEqual(was);
  expect(stateOf(held)).toBe("held");
  const db: DatabaseSync = openTwin(home);
  try { expect(JSON.stringify(prove(db, "Ash Glazing"))).not.toContain(SECRET); } finally { db.close(); }
});
