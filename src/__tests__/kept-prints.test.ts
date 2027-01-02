// A print of a short value is soon guessed back. So no print that is kept beside a choice, an answer or a yes outlives what
// it was made of (src/kept-prints.ts): the choice stays, its print is made anew from what is here, or is empty. All names
// and words are made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeBackup } from "../backup.ts";
import { datesPrint } from "../card-questions.ts";
import { certificateKey } from "../certificates.ts";
import { openChoices, recordPublicCopy } from "../choices.ts";
import { chooseSeen, chooseSourceSeen, seenOf } from "../for-others.ts";
import { forget } from "../forget.ts";
import { joinFacts } from "../join.ts";
import { nameLink } from "../kept-names.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { undonePrint } from "../suggestion-identity.ts";
import { accept, addDocument, addOwnFact, suggest, takeBack, write, type Change } from "../record.ts";
import { printsOfName, printsOfValues } from "./value-prints.ts";

let root: string, home: string, n: number;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-kept-prints-"));
  home = path.join(root, "twin");
  n = 0;
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
  for (const source of ["facts", "document"] as const) choices((marks) => chooseSourceSeen(marks, source as never, "public" as never));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const at = (): { now: string } => ({ now: new Date(Date.parse("2026-07-01T10:00:00.000Z") + 60_000 * (n += 1)).toISOString() });
const read = <T>(work: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(twinDbPath(home), { readOnly: true }); try { return work(db); } finally { db.close(); } };
const all = (sql: string, ...args: Array<string | number>) => read((db) => db.prepare(sql).all(...args) as Array<Record<string, string | number | null>>);
function choices<T>(work: (db: DatabaseSync) => T): T { const db = openChoices(home); try { return work(db); } finally { db.close(); } }
const mark = (fact: number): void => choices((marks) => read((db) => void chooseSeen(db, marks, `sosia:fact/${fact}`, "private")));
const marks = () => choices((db) => db.prepare("SELECT link, seen, print FROM piece_seen").all() as Array<{ link: string; seen: string; print: string }>);
const seen = (fact: number) => choices((kept) => read((db) => seenOf(db, kept, `sosia:fact/${fact}`).seen));
const SHELF = { do: "fact", kind: "project", name: "Long Shelf" } as const, SECRET = "code 4471";
const yes = (change: Change, words: string): { id: number; fact: number; link: string } => {
  const { link } = addDocument(home, { name: `sheet-${(n += 1)}.txt`, text: words }, at());
  suggest(home, { source: link, passage: words, change }, at());
  const id = Number(all("SELECT max(id) AS id FROM suggestions")[0]!.id), [done] = accept(home, [id], at());
  return { id, fact: Number(done!.link.split("/")[1]), link };
};
/** Every file of the folder, and every file in every backup, byte by byte. */
function files(): Array<[string, Buffer]> {
  return (fs.readdirSync(home, { recursive: true, withFileTypes: true })).filter((one) => one.isFile()).flatMap((one): Array<[string, Buffer]> => {
    const file = path.join(one.parentPath, one.name), own: [string, Buffer] = [one.name, fs.readFileSync(file)];
    if (!one.name.endsWith(".sosia")) return [own];
    const db = new DatabaseSync(file, { readOnly: true });
    try { return [own, ...(db.prepare("SELECT path, data FROM files WHERE kind = 'file'").all() as Array<{ path: string; data: Uint8Array }>).map((row): [string, Buffer] => [`${one.name}:${row.path}`, Buffer.from(row.data)])]; } finally { db.close(); }
  });
}
const traces = (values: readonly string[]): string[] => files().flatMap(([name, bytes]) => values.filter((value) => bytes.includes(value)).map((value) => `${name}: ${value}`));
const ofSecret = () => [SECRET, ...printsOfValues({ kinds: ["project"], names: ["Long Shelf"], summaries: [SECRET] })];

describe("a private mark that waits after a forget", () => {
  it("keeps no print of the forgotten summary, for a paper that stays", async () => {
    const a = yes({ ...SHELF, summary: SECRET }, "Long Shelf, sheet with a code."), c = yes(SHELF, "Long Shelf, plain sheet.");
    mark(a.fact);
    expect(traces(ofSecret()).length).toBeGreaterThan(0);
    await makeBackup({ home, now: new Date(at().now) });
    for (const one of [c, a]) takeBack(home, one.id);
    await makeBackup({ home, now: new Date(at().now) });
    forget(home, a.link, at());
    expect(marks()).toMatchObject([{ link: `sosia:fact/${a.fact}`, seen: "private" }, { link: nameLink("project", "Long Shelf"), seen: "private", print: expect.stringMatching(/^[\d,]*~[\d,]+$/) }]);
    expect(traces(ofSecret())).toEqual([]);
    const [done] = accept(home, [c.id], at());
    expect([Number(done!.link.split("/")[1]), seen(a.fact)]).toEqual([a.fact, "private"]);
  });

  it("is kept by its kind and name alone when only the owner had typed the same", async () => {
    const a = yes({ ...SHELF, summary: SECRET }, "Long Shelf, sheet with a code.");
    mark(a.fact);
    const typed = addOwnFact(home, SHELF, at());
    await makeBackup({ home, now: new Date(at().now) });
    takeBack(home, typed.id);
    takeBack(home, a.id);
    await makeBackup({ home, now: new Date(at().now) });
    forget(home, a.link, at());
    expect(marks()).toEqual([{ link: nameLink("project", "Long Shelf"), seen: "private", print: expect.stringMatching(/^[\d,]*~[\d,]+$/) }]);
    expect(all("SELECT key FROM twin_meta WHERE key LIKE 'gone:%'")).toEqual([]);
    expect(traces(ofSecret())).toEqual([]);
  });

  it("in a backup from before the paper came too", async () => {
    const typed = addOwnFact(home, SHELF, at());
    mark(Number(all("SELECT id FROM career_nodes")[0]!.id));
    takeBack(home, typed.id);
    await makeBackup({ home, now: new Date(at().now) });
    const a = yes(SHELF, "Long Shelf, plain sheet.");
    takeBack(home, a.id);
    const name = nameLink("project", "Long Shelf").slice("sosia:name/".length), others = printsOfName("project", "Long Shelf").filter((print) => print !== name);
    expect(traces(others).length).toBeGreaterThan(0);
    forget(home, a.link, at());
    expect(traces(others)).toEqual([]);
    expect(traces([name]).map((one) => one.split(":")[0])).toEqual(expect.arrayContaining(["choices.db"]));
  });

  it("stays on a fact that stays, for the words it has now", async () => {
    const a = yes({ ...SHELF, summary: SECRET }, "Long Shelf, sheet with a code.");
    yes(SHELF, "Long Shelf, plain sheet.");
    mark(a.fact);
    await makeBackup({ home, now: new Date(at().now) });
    forget(home, a.link, at());
    expect(seen(a.fact)).toBe("private");
    expect(choices((kept) => read((db) => seenOf(db, kept, `sosia:fact/${a.fact}`).again))).toBe(false);
    expect(traces(ofSecret())).toEqual([]);
  });

  it("of a thing only the owner typed is found again after another paper is forgotten", () => {
    const other = yes({ do: "fact", kind: "skill", name: "Raku firing" }, "Raku firing."), typed = addOwnFact(home, SHELF, at());
    const fact = Number(all("SELECT id FROM career_nodes WHERE name = 'Long Shelf'")[0]!.id);
    mark(fact);
    takeBack(home, typed.id);
    forget(home, other.link, at());
    addOwnFact(home, SHELF, at());
    expect(seen(Number(all("SELECT id FROM career_nodes WHERE name = 'Long Shelf'")[0]!.id))).toBe("private");
  });
});

describe("other prints", () => {
  it("of a public copy made elsewhere keep none of what went, and it is still to be replaced", async () => {
    const a = yes({ ...SHELF, summary: SECRET }, "Long Shelf, sheet with a code."), print = "f".repeat(64), link = `sosia:fact/${a.fact}`;
    choices((db) => recordPublicCopy(db, { file: path.join(root, "elsewhere.db"), madeAt: at().now, print, pieces: [[link, print]], skills: [[link, print]], about: "" }));
    await makeBackup({ home, now: new Date(at().now) });
    expect(forget(home, a.link, at()).publicCopies).toMatchObject([{ state: "replace" }]);
    expect(traces([print])).toEqual([]);
  });

  it("of a question on a card is not that of the forgotten year any more, and the answer stays", async () => {
    const own = yes({ ...SHELF, from: "2019-04" }, "Long Shelf, from April 2019."), other = yes({ ...SHELF, name: "Longer Shelf", from: "2018-03" }, "Longer Shelf, from March 2018.");
    joinFacts(home, own.fact, other.fact, { now: new Date(at().now) });
    const asked = datesPrint(`node:${own.fact}`, ["2018", "2019"], []);
    write(home, (db) => void db.prepare("INSERT INTO question_answers (question, kind, about, answer, suggestion_ids, undo, state, answered_at) VALUES (?, 'dates', ?, 'unknown', '[]', ?, 'answered', ?)").run(asked, `node:${own.fact}`, JSON.stringify({ kind: "dates", shownPrint: "s".repeat(32), afterPrint: "a".repeat(32) }), at().now));
    await makeBackup({ home, now: new Date(at().now) });
    forget(home, other.link, at());
    expect(all("SELECT answer FROM question_answers")).toEqual([{ answer: "unknown" }]);
    expect(traces([asked, "s".repeat(32), "a".repeat(32)])).toEqual([]);
  });

  it("of a certificate's number go with the paper that had it, also from a yes to two papers", async () => {
    const CERTIFICATE = { do: "fact", kind: "certification", name: "Harbour Watch", issuer: "Tidewell Institute" } as const, numbered = { ...CERTIFICATE, credentialId: "HW-4471" };
    const say = (change: Change, words: string): string => { const { link } = addDocument(home, { name: `sheet-${(n += 1)}.txt`, text: words }, at()); suggest(home, { source: link, passage: words, change }, at()); return link; };
    const a = say(numbered, "Harbour Watch, Tidewell Institute, HW-4471");
    say(CERTIFICATE, "Harbour Watch, Tidewell Institute, plain");
    const ids = all("SELECT id FROM suggestions").map((row) => Number(row.id));
    expect(ids).toHaveLength(1);
    accept(home, ids, at());
    const key = certificateKey(numbered), print = createHash("sha256").update(key).digest("hex"), secret = ["HW-4471", key, print, undonePrint(numbered)];
    expect(traces(secret).length).toBeGreaterThan(0);
    await makeBackup({ home, now: new Date(at().now) });
    forget(home, a, at());
    expect(all("SELECT state FROM suggestions")).toEqual([{ state: "yes" }]);
    expect(traces(secret)).toEqual([]);
  });
});
