// A private mark is the owner's own act, not the paper's (src/kept-names.ts): forgetting a paper never takes it away. What
// is kept then is a print of the kind and the name, and whatever comes back under that name is private from the first
// moment, whichever way it comes. All names and words are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { makeBackup, restoreBackup } from "../backup.ts";
import { openChoices } from "../choices.ts";
import { careerCards, type CareerLine } from "../career-cards.ts";
import { answerQuestion, conflictsOf, takeBackAnswer } from "../card-questions.ts";
import { askForOthers, chooseSeen, chooseSourceSeen, othersView, seenLimit, seenOf } from "../for-others.ts";
import { forget, whatGoes } from "../forget.ts";
import { upsertCareerNode } from "../graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { joinFacts, undoJoin } from "../join.ts";
import { nameLink } from "../kept-names.ts";
import { planCopy } from "../public-copy.ts";
import { accept, addDocument, addOwnFact, suggest, takeBack, write, type Change } from "../record.ts";
import { printsOfName, printsOfValues } from "./value-prints.ts";

let root: string, home: string, n: number;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-marks-stay-"));
  home = path.join(root, "twin");
  n = 0;
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
  choices((marks) => chooseSourceSeen(marks, "facts", "public"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const at = (): { now: string } => ({ now: new Date(Date.parse("2026-07-01T10:00:00.000Z") + 60_000 * (n += 1)).toISOString() });
const read = <T>(work: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(twinDbPath(home), { readOnly: true }); try { return work(db); } finally { db.close(); } };
const all = (sql: string, ...args: Array<string | number>) => read((db) => db.prepare(sql).all(...args) as Array<Record<string, string | number | null>>);
function choices<T>(work: (db: DatabaseSync) => T): T { const db = openChoices(home); try { return work(db); } finally { db.close(); } }
const both = <T>(work: (db: DatabaseSync, marks: DatabaseSync) => T): T => choices((marks) => read((db) => work(db, marks)));
const choose = (fact: number, seen: "private" | "described" | "public" | null): void => both((db, marks) => chooseSeen(db, marks, `sosia:fact/${fact}`, seen));
const kept = () => choices((db) => db.prepare("SELECT link, seen, print FROM piece_seen").all() as Array<{ link: string; seen: string; print: string }>);
const SHELF = { do: "fact", kind: "project", name: "Long Shelf" } as const, FIRING = { do: "fact", kind: "skill", name: "Raku firing" } as const, SECRET = "code 4471";
const waits = (change: Change, words: string): { id: number; link: string } => {
  const { link } = addDocument(home, { name: `sheet-${(n += 1)}.txt`, text: words }, at());
  expect(suggest(home, { source: link, passage: words, change }, at())).not.toBe("refused");
  return { id: Number(all("SELECT max(id) AS id FROM suggestions")[0]!.id), link };
};
const say = (id: number): number => Number(accept(home, [id], at())[0]!.link.split("/")[1]);
const yes = (change: Change, words: string) => { const one = waits(change, words); return { ...one, fact: say(one.id) }; };
const factOf = (name: string): number => Number(all("SELECT id FROM career_nodes WHERE name = ? AND invalidated_at IS NULL", name)[0]!.id);
/** What somebody else gets to see of it, every way there is: `public`, `described`, or `private` when none tells of it. */
const shown = (name: string): string => {
  const link = `sosia:fact/${factOf(name)}`, one = both((db, marks) => seenOf(db, marks, link).seen);
  expect(both((db, marks) => seenLimit(db, marks)(link)), "one and many").toBe(one);
  const found = JSON.stringify(both((db, marks) => askForOthers(db, marks, { tool: "find", query: name })));
  const copied = JSON.stringify(planCopy(home).pieces.map((piece) => piece.link));
  if (one === "private") { expect(found).not.toContain(`"${link}"`); expect(found).not.toContain(name); }
  else expect(found).toContain(link);
  if (one !== "public") expect(copied).not.toContain(`"${link}"`);
  return one;
};
const ONE = "1 private mark of yours stays, so that thing is private if it comes back.";
const DOES = "says it again";

describe("what the owner made private, once its paper is forgotten", () => {
  it("is private when they type it again, or had typed it before", () => {
    const a = yes({ ...SHELF, summary: SECRET }, "Long Shelf, sheet with a code.");
    choose(a.fact, "private");
    takeBack(home, addOwnFact(home, SHELF, at()).id);
    expect(forget(home, a.link, at()).marksStay).toBe(ONE);
    addOwnFact(home, SHELF, at());
    expect(shown("Long Shelf")).toBe("private");
  });

  it("is private when a paper that waited all along gets a yes", () => {
    const d = waits(SHELF, `Long Shelf, another paper ${DOES}.`), a = yes({ ...SHELF, summary: SECRET }, "Long Shelf, sheet with a code.");
    choose(a.fact, "private");
    expect(whatGoes(home, a.link).marksStay).toBe(ONE);
    forget(home, a.link, at());
    say(d.id);
    expect(shown("Long Shelf")).toBe("private");
  });

  it("is private when nothing else said it and a new paper does, also one with an employer", () => {
    const a = yes({ ...SHELF, summary: SECRET }, "Long Shelf, sheet with a code.");
    choose(a.fact, "private");
    takeBack(home, a.id);
    forget(home, a.link, at());
    yes({ ...SHELF, employer: "Quill Kilns" } as Change, `Long Shelf at Quill Kilns ${DOES}.`);
    expect(shown("Long Shelf")).toBe("private");
  });

  it("is private when something else puts it on file", () => {
    const a = yes(SHELF, "Long Shelf, plain sheet.");
    choose(a.fact, "private");
    forget(home, a.link, at());
    write(home, (db) => void upsertCareerNode({ kind: "project", name: "Long Shelf", confirmationState: "proposed" }, { db, now: at().now }));
    expect(both((db, marks) => seenOf(db, marks, `sosia:fact/${factOf("Long Shelf")}`).seen)).toBe("private");
  });

  it("is private when it had only a join left, and that is undone", () => {
    const other = yes({ ...SHELF, name: "Wide Shelf" }, "Wide Shelf, plain sheet."), a = yes(SHELF, "Long Shelf, plain sheet.");
    choose(a.fact, "private");
    const { join } = joinFacts(home, a.fact, other.fact, { now: new Date(at().now) });
    forget(home, a.link, at());
    undoJoin(home, join, { now: new Date(at().now) });
    yes(SHELF, `Long Shelf ${DOES}.`);
    expect([shown("Long Shelf"), shown("Wide Shelf")]).toEqual(["private", "public"]);
  });

  it("is private under the name its paper gave, when the owner had changed it", () => {
    const a = yes(SHELF, "Long Shelf, plain sheet.");
    write(home, (db) => void db.prepare("UPDATE career_nodes SET name = 'Tall Shelf' WHERE id = ?").run(a.fact));
    choose(a.fact, "private");
    forget(home, a.link, at());
    for (const name of ["Long Shelf", "Tall Shelf"]) {
      yes({ ...SHELF, name }, `${name} ${DOES}.`);
      expect(shown(name)).toBe("private");
    }
  });

  it("goes for a skill: it is not told of, and no more than described was no mark", () => {
    const a = yes(FIRING, "Raku firing, sheet one."), b = yes({ ...FIRING, name: "Slip casting" }, "Slip casting, sheet two.");
    choose(a.fact, "private");
    choose(b.fact, "described");
    for (const one of [a, b]) forget(home, one.link, at());
    for (const name of ["Raku firing", "Slip casting"]) yes({ ...FIRING, name }, `${name} ${DOES}.`);
    expect([shown("Raku firing"), shown("Slip casting")]).toEqual(["private", "described"]);
  });

  it("goes for what they let be described only: it waits for another look", () => {
    const a = yes(SHELF, "Long Shelf, plain sheet.");
    choose(a.fact, "described");
    forget(home, a.link, at());
    yes(SHELF, `Long Shelf ${DOES}.`);
    expect(shown("Long Shelf")).toBe("private");
  });

  it("does not close another job of the same title that was open all along", () => {
    const job = (employer: string): Change => ({ do: "fact", kind: "role", name: "Glaze Maker", employer });
    const a = yes(job("Quill Kilns"), "Glaze Maker at Quill Kilns."), b = yes(job("Tidewell Pottery"), "Glaze Maker at Tidewell Pottery.");
    expect(a.fact).not.toBe(b.fact);
    choose(a.fact, "private");
    forget(home, a.link, at());
    const seen = (fact: number) => both((db, marks) => seenOf(db, marks, `sosia:fact/${fact}`).seen);
    expect(seen(b.fact)).toBe("public");
    choose(b.fact, "described");
    choose(b.fact, null);
    const again = yes(job("Quill Kilns"), `Glaze Maker at Quill Kilns ${DOES}.`);
    expect([seen(again.fact), seen(b.fact)]).toEqual(["private", "public"]);
  });

  it("stays so until the owner takes the mark away, where it is shown", () => {
    for (const next of ["public", null] as const) {
      const a = yes(SHELF, `Long Shelf, sheet before ${next}.`);
      choose(a.fact, "private");
      forget(home, a.link, at());
      const b = yes(SHELF, `Long Shelf, sheet after ${next}.`);
      expect(both(othersView).pieces).toMatchObject([{ link: `sosia:fact/${b.fact}`, seen: "private" }]);
      choose(b.fact, next);
      expect(shown("Long Shelf")).toBe("public");
      choose(b.fact, null);
      forget(home, b.link, at());
      const c = yes(SHELF, `Long Shelf, third sheet ${next}.`);
      expect(shown("Long Shelf")).toBe("public");
      expect(forget(home, c.link, at()).marksStay).toBeUndefined();
      expect(kept()).toEqual([]);
    }
  });

  it("is private through the app's own routes, and taken away there", async () => {
    const a = yes(SHELF, "Long Shelf, plain sheet.");
    choose(a.fact, "private");
    const session = new Session(), server = await startServer({ home, session }), origin = `http://127.0.0.1:${server.port}`;
    try {
      const { key } = await (await fetch(`${origin}/api/start`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) })).json() as { key: string };
      const send = async (method: string, where: string, body?: unknown) => (await (await fetch(`${origin}${where}`, { method, headers: { origin, authorization: `Bearer ${key}`, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })).json()) as Record<string, never>;
      expect(await send("GET", `/api/forget?link=${encodeURIComponent(a.link)}`)).toMatchObject({ marksStay: ONE });
      expect(await send("POST", "/api/forget", { link: a.link })).toMatchObject({ forgotten: true, goes: { marksStay: ONE } });
      const link = `sosia:fact/${yes(SHELF, `Long Shelf ${DOES}.`).fact}`, one = `/api/seen?link=${encodeURIComponent(link)}`;
      expect(await send("GET", one)).toMatchObject({ seen: "private", from: "piece", again: false });
      expect(await send("GET", "/api/seen/sources")).toMatchObject({ pieces: [{ link, seen: "private" }] });
      await send("PUT", "/api/seen/pieces", { link, seen: null });
      expect(await send("GET", one)).toMatchObject({ seen: "public", from: "source" });
    } finally { await server.close(); }
  });

  it("keeps the kind and the name only, in every copy, and a restored backup knows it as well", async () => {
    const a = yes({ ...SHELF, summary: SECRET, from: "2018-03" }, `Long Shelf, ${SECRET}, 2018-03.`);
    choose(a.fact, "private");
    await makeBackup({ home, now: new Date(at().now) });
    takeBack(home, a.id);
    const { file } = await makeBackup({ home, now: new Date(at().now) });
    forget(home, a.link, at());
    const dir = path.join(root, "back");
    await restoreBackup({ file, home: dir });
    const secrets = [SECRET, ...printsOfValues({ kinds: ["project"], names: ["Long Shelf"], summaries: [SECRET], dates: ["2018-03"], facts: [a.fact] })];
    for (const folder of [home, dir]) {
      home = folder;
      expect(kept()).toHaveLength(1);
      expect(printsOfName("project", "Long Shelf").some((print) => kept()[0]!.link.endsWith(print))).toBe(true);
      expect(kept()[0]!.print, "numbers of facts only").toMatch(/^[\d,]*~[\d,]+$/);
      for (const one of fs.readdirSync(home, { recursive: true, withFileTypes: true })) if (one.isFile()) for (const secret of secrets) expect(fs.readFileSync(path.join(one.parentPath, one.name)).includes(secret), one.name).toBe(false);
      yes(SHELF, `Long Shelf ${DOES}.`);
      expect(shown("Long Shelf")).toBe("private");
    }
  });
});

describe("every name a private thing has had", () => {
  /** Nobody else gets it, by any way and under any of these names. */
  const hidden = (fact: number, names: readonly string[]): void => {
    const link = `sosia:fact/${fact}`, found = names.map((query) => JSON.stringify(both((db, marks) => askForOthers(db, marks, { tool: "find", query }))));
    expect(both((db, marks) => seenOf(db, marks, link).seen)).toBe("private");
    for (const one of [...found, JSON.stringify(planCopy(home).pieces.map((piece) => piece.link))]) expect(one).not.toContain(`"${link}"`);
  };
  const seen = (fact: number) => both((db, marks) => seenOf(db, marks, `sosia:fact/${fact}`).seen);
  const job = (name: string, employer?: string): Change => ({ do: "fact", kind: "role", name, ...(employer ? { employer } : {}) });
  const nameOf = (fact: number) => all("SELECT name FROM career_nodes WHERE id = ?", fact)[0]?.name;

  it.each([[["Glaze Maker", "Quill Kilns"], ["Glaze Maker at Quill Kilns"]], [["Glaze Maker at Quill Kilns"], ["Glaze Maker", "Quill Kilns"]]] as const)("a job title with its employer glued on is the same job: %s", (first, then) => {
    for (const waited of [true, false]) {
      const words = `${then.join(", ")}, waited ${waited}.`, before = waited ? waits(job(...(then as [string])), words) : null;
      const a = yes(job(...(first as [string])), `${first.join(", ")}, one sheet, ${waited}.`);
      choose(a.fact, "private");
      forget(home, a.link, at());
      const c = before ?? waits(job(...(then as [string])), words), fact = say(c.id);
      hidden(fact, ["Glaze Maker", "Glaze Maker at Quill Kilns"]);
      expect(kept().map((row) => row.link)).toEqual([nameLink("role", "Glaze Maker")]);
      choose(fact, null);
      expect(seen(fact)).toBe("public");
      expect(kept()).toEqual([]);
      forget(home, c.link, at());
    }
  });

  it("an employer, before and after the answer about its spelling, and when that is taken back", () => {
    const a = yes(job("Systems developer", "Gullwing Ferries"), "Systems developer, Gullwing Ferries.");
    choose(factOf("Gullwing Ferries"), "private");
    forget(home, a.link, at());
    const c = waits(job("Night lead", "Gullwing Ferry Co"), "Night lead, Gullwing Ferry Co."), b = yes(job("Systems developer", "Gullwing Ferries"), `Systems developer, Gullwing Ferries, ${DOES}.`), employer = factOf("Gullwing Ferries");
    const both2 = ["Gullwing Ferries", "Gullwing Ferry Co"];
    hidden(employer, both2);
    const q = read((db) => careerCards(db, { limit: 100 }).cards.flatMap((card) => card.lines).flatMap((line) => conflictsOf(db, line))).find((one) => one.kind === "employer_spelling")!;
    const done = answerQuestion(home, { print: q.print, question: q.question, choice: q.choices.find((one) => one.label === "Gullwing Ferry Co")!.choice }, at());
    expect(nameOf(employer)).toBe("Gullwing Ferry Co");
    hidden(employer, both2);
    takeBackAnswer(home, done.print, q.question);
    hidden(employer, both2);
    answerQuestion(home, { print: q.print, question: q.question, choice: q.choices.find((one) => one.label === "Gullwing Ferry Co")!.choice }, at());
    forget(home, b.link, at());
    say(c.id);
    hidden(factOf("Gullwing Ferry Co"), both2);
    forget(home, c.link, at());
    yes(job("Systems developer", "Gullwing Ferries"), "Systems developer, Gullwing Ferries, once more.");
    hidden(factOf("Gullwing Ferries"), both2);
    choose(factOf("Gullwing Ferries"), "public");
    expect(kept().filter((row) => row.link.startsWith("sosia:name/"))).toEqual([]);
  });

  it("a certificate, before and after the answer about its version, and when that is taken back", () => {
    const cert = (version: number): Change => ({ do: "fact", kind: "certification", name: `Harbour safety ${version}`, issuer: "Tidewell Institute" }), names = ["Harbour safety 4", "Harbour safety 5"];
    const a = yes(cert(4), "Harbour safety 4, Tidewell Institute.");
    choose(a.fact, "private");
    forget(home, a.link, at());
    const b = yes(cert(4), `Harbour safety 4, Tidewell Institute, ${DOES}.`), c = waits(cert(5), "Harbour safety 5, Tidewell Institute."), d = waits(cert(4), "Harbour safety 4, Tidewell Institute, waits.");
    hidden(b.fact, names);
    const line: CareerLine = {
      key: "cert-version-line-key-0000000001", kind: "certification", name: names[0]!, ids: [c.id, d.id], fact: { id: b.fact, link: `sosia:fact/${b.fact}`, name: names[0]!, confirmed: true, from: null, to: null },
      sources: 2, ticked: false, against: false, unplaced: false, from: [], to: [], places: [{ link: d.link, name: "one", passage: names[0]! }, { link: c.link, name: "two", passage: names[1]! }],
    };
    const q = read((db) => conflictsOf(db, line)).find((one) => one.kind === "version")!, choice = `s${c.id}`;
    const done = answerQuestion(home, { print: q.print, question: q.question, choice }, { ...at(), line });
    expect(nameOf(b.fact)).toBe("Harbour safety 5");
    hidden(b.fact, names);
    takeBackAnswer(home, done.print, q.question);
    expect(nameOf(b.fact)).toBe("Harbour safety 4");
    hidden(b.fact, names);
    answerQuestion(home, { print: q.print, question: q.question, choice }, { ...at(), line });
    for (const one of [b, c, d]) forget(home, one.link, at());
    for (const version of [5, 4]) { const d = yes(cert(version), `Harbour safety ${version}, Tidewell Institute, last sheet.`); hidden(d.fact, names); forget(home, d.link, at()); }
  });

  it("a name that only a paper forgotten earlier gave, and both names after a join", () => {
    const a = yes(job("Systems developer", "Gullwing Ferries"), "Systems developer, Gullwing Ferries."), employer = factOf("Gullwing Ferries");
    choose(employer, "private");
    write(home, (db) => void db.prepare("UPDATE career_nodes SET attributes = json_set(attributes, '$.aliases', json('[\"Gullwing Boats\"]')) WHERE id = ?").run(employer));
    const b = yes(job("Night lead", "Gullwing Ferries"), "Night lead, Gullwing Ferries.");
    forget(home, b.link, at());
    write(home, (db) => void db.prepare("UPDATE career_nodes SET attributes = json_remove(attributes, '$.aliases') WHERE id = ?").run(employer));
    forget(home, a.link, at());
    yes(job("Cook", "Gullwing Boats"), "Cook, Gullwing Boats.");
    hidden(factOf("Gullwing Boats"), ["Gullwing Boats"]);

    const wide = yes({ ...SHELF, name: "Wide Shelf" }, "Wide Shelf, plain sheet."), long = yes(SHELF, "Long Shelf, plain sheet.");
    choose(wide.fact, "private");
    joinFacts(home, wide.fact, long.fact, { now: new Date(at().now) });
    forget(home, wide.link, at());
    forget(home, long.link, at());
    for (const name of ["Wide Shelf", "Long Shelf"]) hidden(yes({ ...SHELF, name }, `${name} ${DOES}.`).fact, [name]);
  });

  it("stays with the other job of that title when the owner opens one of two", () => {
    const quill = yes(job("Glaze Maker", "Quill Kilns"), "Glaze Maker, Quill Kilns."), tide = yes(job("Glaze Maker", "Tidewell Pottery"), "Glaze Maker, Tidewell Pottery.");
    for (const one of [quill, tide]) choose(one.fact, "private");
    for (const one of [quill, tide]) forget(home, one.link, at());
    const again = [yes(job("Glaze Maker", "Quill Kilns"), `Glaze Maker, Quill Kilns, ${DOES}.`), yes(job("Glaze Maker", "Tidewell Pottery"), `Glaze Maker, Tidewell Pottery, ${DOES}.`)];
    choose(again[0]!.fact, null);
    expect(again.map((one) => seen(one.fact))).toEqual(["public", "private"]);
  });
});
