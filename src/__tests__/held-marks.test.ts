// What the owner said of a name that narrows who may see or use it holds for the fact a yes makes beside a held one of
// that name, at every outlet and after every step; taking the yes back takes it away again. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runAuto, undoAuto } from "../auto-accept.ts";
import { addSide, choicesPath, openChoices, pieceSeen, pieceSide, setSideAsks, setSourceSide } from "../choices.ts";
import { askForOthers, chooseSeen, chooseSourceSeen } from "../for-others.ts";
import { addCareerEvidence, type CareerNodeKind, upsertCareerNode } from "../graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { forModel } from "../model/for-model.ts";
import { addNeighbour, changeNeighbour, openNeighbours } from "../neighbours.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, sayOfFact, suggest, takeBack, write, type Change } from "../record.ts";
import { answerSameName, takeBackSameName } from "../same-name.ts";
import { chooseSide, sideLimit } from "../sides.ts";
import { skillsFor } from "../skills.ts";
import { find, named, open, prove, resumeFacts } from "../twin.ts";
import { read, waiting } from "./interview-fixture.ts";

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW }, NAME = "Ash Glazing";

let root: string, home: string, FRIENDS: number, WORK: number;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-marks-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Juno Pell"]));
  db.close();
  choose((choices) => {
    FRIENDS = addSide(choices, { name: "Friends", tone: "light" }).id;
    WORK = addSide(choices, { name: "Work", tone: "plain" }).id;
    setSideAsks(choices, WORK, "work");
    setSideAsks(choices, FRIENDS, "outside");
    // So a fact that is no skill shows too, until a mark says otherwise.
    for (const source of ["document", "facts"] as const) chooseSourceSeen(choices, source, "public");
    for (const source of ["document", "facts"]) setSourceSide(choices, source, WORK);
  });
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
const paper = (name: string, text: string): { id: number; link: string } => {
  const { id, link } = addDocument(home, { name, text }, at);
  return { id, link: `${link}#line=1` };
};
const plant = (source: string, kind: CareerNodeKind, name: string): number =>
  write(home, (db) => {
    const node = upsertCareerNode({ kind, name, confirmationState: "inferred" }, { db, now: NOW });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source, passage: `${name}, on the held page` }, { db, now: NOW });
    indexFacts(db);
    return node.id;
  });
const live = (kind: string): number[] => read(home, (db) => (db.prepare("SELECT id FROM career_nodes WHERE kind = ? AND name = ? AND invalidated_at IS NULL ORDER BY id").all(kind, NAME) as Array<{ id: number }>).map(({ id }) => id));
/** Every row of both files, but the search index's own tables, the counters and when a hold or a join was last changed. */
const rows = (db: DatabaseSync): unknown => (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'find_index_%' AND name NOT LIKE 'auto_%' AND name NOT IN ('sqlite_sequence', 'undone', 'joins', 'paper_holds') ORDER BY name").all() as Array<{ name: string }>).map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all().map((row) => JSON.stringify(row)).sort()]);
const dump = (): unknown => {
  const choices = new DatabaseSync(choicesPath(home), { readOnly: true });
  try {
    return [read(home, rows), rows(choices)];
  } finally {
    choices.close();
  }
};

/** Every outlet where one of these facts shows; with `pieces`, also what is attached to it. Who may see a piece has its own choice, so a private fact says nothing of those. */
const shownAt = (ids: number[], pieces = true): string[] => {
  const links = read(home, (db) => new Set(ids.flatMap((id) => [`sosia:fact/${id}`, ...(!pieces ? [] : (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${id}`) as Array<{ id: number }>)).map((one) => `sosia:evidence/${one.id}`)])));
  const has = (answer: unknown): boolean => [...JSON.stringify(answer).matchAll(/sosia:(?:fact|evidence)\/\d+/g)].some(([link]) => links.has(link));
  const store = openNeighbours(home), reader = (name: string, side: number | null) => {
    const { neighbour } = addNeighbour(store, { name: `${name} ${++readerCount}`, reads: ["skills"] });
    return changeNeighbour(store, neighbour.id, { side })!.neighbour;
  };
  const readers = { "for others": reader("Anybody", null), "side Friends": reader("Friend", FRIENDS), "side Work": reader("Colleague", WORK) };
  store.close();
  return choose((choices, db) => {
    const found: string[] = [], look = (what: string, answer: unknown) => void (has(answer) && found.push(what));
    for (const [who, neighbour] of Object.entries(readers)) {
      const side = neighbour.side === null ? undefined : sideLimit(db, choices, neighbour.side);
      look(`${who}: twin_skills`, skillsFor(home, neighbour, {}));
      look(`${who}: twin_prove`, askForOthers(db, choices, { tool: "prove", skill: NAME }, side));
      look(`${who}: twin_find`, askForOthers(db, choices, { tool: "find", query: NAME }, side));
      look(`${who}: twin_open`, [...links].map((link) => askForOthers(db, choices, { tool: "open", link }, side)));
      if (!side) continue;
      // The owner's own talk in that side.
      look(`${who}: talk, prove`, forModel({ tool: "prove", result: prove(db, NAME, side), requestedSkill: NAME }, side));
      look(`${who}: talk, find`, forModel({ tool: "find", result: find(db, NAME) }, side));
      look(`${who}: talk, open`, [...links].map((link) => forModel({ tool: "open", result: open(db, link) }, side)));
    }
    look("resume", resumeFacts(db, `Wanted: ${NAME}`));
    look("job answer", named(db, `Wanted: ${NAME}`));
    return found;
  });
};

const DOORS = ["twin_skills", "twin_prove", "twin_find", "twin_open"], TALK = ["talk, prove", "talk, find", "talk, open"];
const of = (who: string, what: string[]): string[] => what.map((one) => `${who}: ${one}`);
const CASES = [
  { what: "a skill made private", kind: "skill", mark: (id: number) => choose((choices, db) => chooseSeen(db, choices, `sosia:fact/${id}`, "private")), not: /twin_/, pieces: false, control: [...of("for others", DOORS), ...of("side Friends", DOORS), ...of("side Work", DOORS)] },
  { what: "a skill marked outside work", kind: "skill", mark: (id: number) => void sayOfFact(home, id, { life: "outside" }), not: /Work|resume|job/, pieces: true, control: [...of("side Work", [...DOORS, ...TALK]), "resume", "job answer"] },
  { what: "a skill marked work", kind: "skill", mark: (id: number) => void sayOfFact(home, id, { life: "work" }), not: /Friends/, pieces: true, control: of("side Friends", [...DOORS, ...TALK]) },
  { what: "a project made private", kind: "project", mark: (id: number) => choose((choices, db) => chooseSeen(db, choices, `sosia:fact/${id}`, "private")), not: /twin_(prove|open)/, pieces: false, control: [...of("for others", ["twin_open"]), ...of("side Work", ["twin_open"])] },
  { what: "a project of one side", kind: "project", mark: (id: number) => choose((choices, db) => chooseSide(db, choices, `sosia:fact/${id}`, FRIENDS)), not: /Work/, pieces: false, control: of("side Work", ["twin_find", "twin_open", "talk, find", "talk, open"]) },
] as const;

describe.each(CASES)("$what, held, and a yes to its name from a free source", ({ kind, mark, not, pieces, control }) => {
  const setUp = (marked = true) => {
    const secret = paper("held.txt", `${NAME}, on the held page`), free = paper("free.txt", `${NAME}, as anybody may read`), held = plant(secret.link, kind, NAME);
    if (marked) mark(held);
    holdPaper(home, secret.id);
    const change = { do: "fact", kind, name: NAME } as Change;
    expect(suggest(home, { source: free.link, change, passage: NAME }, at)).toBe("added");
    return { secret, free, held, id: waiting(home).at(-1)!.id };
  };
  const yes = (id: number): number => Number(accept(home, [id], at)[0]!.link.split("/").at(-1));
  const keeps = (step: string): void => expect(shownAt(live(kind), pieces).filter((one) => not.test(one)), step).toEqual([]);

  it("is not there by itself: without the mark these outlets do show it", () => {
    const { id } = setUp(false);
    yes(id);
    expect(shownAt(live(kind), pieces).filter((one) => not.test(one))).toEqual(control);
  });

  it("keeps the mark after the yes, once let go, after one, two, held again and every undo", () => {
    const { secret, held, id } = setUp(), before = dump();
    const own = yes(id);
    keeps("yes");
    takeBack(home, id);
    expect(dump()).toEqual(before);
    expect(yes(id)).toBeGreaterThan(held);
    const [now] = live(kind).filter((one) => one !== held), kept = now ?? own;
    const said = dump();
    releasePaper(home, secret.id);
    keeps("let go");
    const asked = dump();
    const { join } = answerSameName(home, kept, held, true, at);
    expect(live(kind)).toEqual([kept]);
    keeps("one");
    holdPaper(home, secret.id);
    keeps("one, held again");
    releasePaper(home, secret.id);
    takeBackSameName(home, { join: join! }, at);
    keeps("one, taken back");
    expect((dump() as unknown[])[1]).toEqual((asked as unknown[])[1]);
    answerSameName(home, kept, held, false, at);
    keeps("two");
    takeBackSameName(home, { own: kept, other: held });
    expect(dump()).toEqual(asked);
    holdPaper(home, secret.id);
    keeps("held again");
    expect(JSON.stringify((dump() as unknown[])[1])).toBe(JSON.stringify((said as unknown[])[1]));
    takeBack(home, id);
    expect(dump()).toEqual(before);
  });
});

let readerCount = 0;
it("one keeps the stricter mark of the two, whichever has it, and is not refused for it", () => {
  for (const [n, [mine, theirs, want]] of ([["outside", "work", "outside"], ["work", "outside", "outside"], [null, "work", "work"], ["both", "work", "work"], ["outside", null, "outside"]] as const).entries()) {
    const name = `${NAME} ${n}`, secret = paper(`held ${n}.txt`, `${name} held`), free = paper(`free ${n}.txt`, `${name} free`), held = plant(secret.link, "skill", name);
    holdPaper(home, secret.id);
    suggest(home, { source: free.link, change: { do: "fact", kind: "skill", name } as Change, passage: name }, at);
    const own = Number(accept(home, [waiting(home).at(-1)!.id], at)[0]!.link.split("/").at(-1));
    releasePaper(home, secret.id);
    if (mine) sayOfFact(home, own, { life: mine });
    if (theirs) sayOfFact(home, held, { life: theirs });
    const before = dump(), life = () => read(home, (db) => (JSON.parse((db.prepare("SELECT attributes FROM career_nodes WHERE id = ?").get(own) as { attributes: string }).attributes) as { life?: string }).life ?? null);
    const { join } = answerSameName(home, own, held, true, at);
    expect(life(), `${mine} and ${theirs}`).toBe(want);
    takeBackSameName(home, { join: join! }, at);
    expect(life()).toBe(mine);
    expect((dump() as unknown[])[1]).toEqual((before as unknown[])[1]);
  }
});

it("what lets something out is never carried, and a choice the owner made since is not undone", () => {
  const secret = paper("held.txt", `${NAME} held`), free = paper("free.txt", `${NAME} free`), held = plant(secret.link, "project", NAME);
  choose((choices, db) => chooseSeen(db, choices, `sosia:fact/${held}`, "public"));
  holdPaper(home, secret.id);
  suggest(home, { source: free.link, change: { do: "fact", kind: "project", name: NAME } as Change, passage: NAME }, at);
  const id = waiting(home).at(-1)!.id, own = Number(accept(home, [id], at)[0]!.link.split("/").at(-1));
  expect(choose((choices) => pieceSeen(choices, `sosia:fact/${own}`))).toBeNull();
  releasePaper(home, secret.id);
  choose((choices, db) => chooseSeen(db, choices, `sosia:fact/${held}`, "private"));
  const { join } = answerSameName(home, own, held, true, at);
  expect(choose((choices) => pieceSeen(choices, `sosia:fact/${own}`))).toMatchObject({ seen: "private" });
  choose((choices, db) => chooseSeen(db, choices, `sosia:fact/${own}`, "described"));
  takeBackSameName(home, { join: join! }, at);
  expect(choose((choices) => pieceSeen(choices, `sosia:fact/${own}`))).toMatchObject({ seen: "described" });
});

it("an employer made beside a held one gets its marks too", () => {
  const secret = paper("held.txt", "Quill Kilns held"), free = paper("free.txt", "Night Stoker at Quill Kilns"), firm = plant(secret.link, "employer", "Quill Kilns");
  choose((choices, db) => {
    chooseSeen(db, choices, `sosia:fact/${firm}`, "private");
    chooseSide(db, choices, `sosia:fact/${firm}`, FRIENDS);
  });
  holdPaper(home, secret.id);
  suggest(home, { source: free.link, change: { do: "fact", kind: "role", name: "Night Stoker", employer: "Quill Kilns", from: "2020-01" } as Change, passage: "Night Stoker at Quill Kilns" }, at);
  const before = dump(), id = waiting(home).at(-1)!.id;
  accept(home, [id], at);
  const made = read(home, (db) => (db.prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND id <> ?").get(firm) as { id: number }).id);
  expect(choose((choices) => [pieceSeen(choices, `sosia:fact/${made}`)?.seen, pieceSide(choices, `sosia:fact/${made}`)?.side])).toEqual(["private", FRIENDS]);
  takeBack(home, id);
  expect(dump()).toEqual(before);
});

it("an automatic pass carries them, and its undo takes them away", async () => {
  const secret = paper("held.txt", `${NAME} held`), held = plant(secret.link, "project", NAME);
  sayOfFact(home, held, { life: "outside" });
  choose((choices, db) => {
    chooseSeen(db, choices, `sosia:fact/${held}`, "private");
    chooseSide(db, choices, `sosia:fact/${held}`, FRIENDS);
  });
  holdPaper(home, secret.id);
  for (const n of ["one", "two"]) {
    const text = `${NAME} at Quill Kilns, says ${n}.`, free = paper(`${n}.txt`, text);
    expect(suggest(home, { source: free.link, change: { do: "fact", kind: "project", name: NAME, employer: "Quill Kilns" } as Change, passage: text }, at)).toBe("added");
  }
  const before = dump();
  expect(await runAuto(home, { level: "wide", now: NOW, open: true })).toMatchObject({ taken: 1 });
  const [own] = live("project").filter((one) => one !== held);
  expect(choose((choices, db) => [pieceSeen(choices, `sosia:fact/${own}`)?.seen, pieceSide(choices, `sosia:fact/${own}`)?.side, (JSON.parse((db.prepare("SELECT attributes FROM career_nodes WHERE id = ?").get(own!) as { attributes: string }).attributes) as { life?: string }).life])).toEqual(["private", FRIENDS, "outside"]);
  expect(shownAt([own!], false)).toEqual(of("side Friends", ["talk, find", "talk, open"]));
  expect(await undoAuto(home, { all: true }, { open: true })).toMatchObject({ kept: [] });
  expect(dump()).toEqual(before);
});
