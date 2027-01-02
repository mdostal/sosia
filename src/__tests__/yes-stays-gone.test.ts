// A yes that went stays gone, and what the owner made private comes back private (src/yes-went.ts, src/own-marks.ts).
// yes-orders.test.ts walks every order; here is what it cannot reach: papers that share a sentence, one suggestion of two
// papers, and twins in which papers were forgotten before this was kept. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { nameLink } from "../kept-names.ts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { rateAuto, runAuto, setAuto } from "../auto-accept.ts";
import { makeBackup } from "../backup.ts";
import { openChoices } from "../choices.ts";
import { chooseSeen, chooseSourceSeen, seenOf } from "../for-others.ts";
import { forget } from "../forget.ts";
import { piecePrint } from "../gone-pieces.ts";
import { upsertCareerNode } from "../graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { joinFacts, undoJoin } from "../join.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, suggest, takeBack, write, type Change } from "../record.ts";

let root: string, home: string, n: number;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-stays-gone-"));
  home = path.join(root, "twin");
  n = 0;
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const at = (): { now: string } => ({ now: new Date(Date.parse("2026-07-01T10:00:00.000Z") + 60_000 * (n += 1)).toISOString() });
const read = <T>(work: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(twinDbPath(home), { readOnly: true }); try { return work(db); } finally { db.close(); } };
const all = (sql: string, ...args: Array<string | number>) => read((db) => db.prepare(sql).all(...args) as Array<Record<string, string | number | null>>);
const paper = (text: string) => addDocument(home, { name: `sheet-${(n += 1)}.txt`, text }, at());
const SKILL = { do: "fact", kind: "skill", name: "Raku firing" } as const;
const said = (link: string, passage: string, change: Change = SKILL): number => {
  suggest(home, { source: link, passage, change }, at());
  return Number(all("SELECT MAX(id) AS id FROM suggestions")[0]!.id);
};
const yes = (link: string, passage: string, change?: Change): { id: number; fact: number } => {
  const id = said(link, passage, change), [done] = accept(home, [id], at());
  return { id, fact: Number(done!.link.split("/")[1]) };
};
const state = (fact: number) => all("SELECT confirmation_state AS state FROM career_nodes WHERE id = ?", fact)[0]?.state ?? null;
const choices = <T>(work: (db: DatabaseSync) => T): T => { const db = openChoices(home); try { return work(db); } finally { db.close(); } };
const makePrivate = (link: string): void => choices((marks) => read((db) => void chooseSeen(db, marks, link as never, "private" as never)));
const seen = (link: string) => choices((marks) => read((db) => seenOf(db, marks, link as never).seen));

describe("a yes whose paper is forgotten", () => {
  it("does not come back when a later yes is taken back, with or without another source", () => {
    const a = paper("Raku firing, sheet one."), b = paper("Raku firing, sheet two."), first = yes(a.link, "Raku firing, sheet one."), second = yes(b.link, "Raku firing, sheet two.");
    expect(second.fact).toBe(first.fact);
    forget(home, a.link, at());
    expect(state(first.fact)).toBe("owner_confirmed");
    takeBack(home, second.id);
    expect(state(first.fact)).toBeNull();
    expect(all("SELECT state FROM suggestions")).toEqual([{ state: "waiting" }]);
  });

  it("nor when a join is undone", () => {
    const a = paper("Raku firing, sheet one."), b = paper("Raku kiln work, sheet two."), kept = yes(a.link, "Raku firing, sheet one."), other = yes(b.link, "Raku kiln work, sheet two.", { ...SKILL, name: "Raku kiln work" });
    const { join } = joinFacts(home, kept.fact, other.fact, { now: new Date(at().now) });
    forget(home, a.link, at());
    undoJoin(home, join, { now: new Date(at().now) });
    expect([state(kept.fact), state(other.fact)]).toEqual([null, "owner_confirmed"]);
  });

  it("nor in a twin where it was forgotten before this was kept; a fact that an import confirmed stays so", () => {
    const a = paper("Raku firing, sheet one."), b = paper("Raku firing, sheet two."), c = paper("Slip casting."), first = yes(a.link, "Raku firing, sheet one.");
    const before = { node: all("SELECT * FROM career_nodes WHERE id = ?", first.fact)[0], yes: all("SELECT * FROM owner_yes WHERE node_id = ?", first.fact)[0] }, second = yes(b.link, "Raku firing, sheet two.");
    const imported = write(home, (db) => upsertCareerNode({ kind: "skill", name: "Slip casting", confirmationState: "owner_confirmed" }, { db, ...at() }).id), third = yes(c.link, "Slip casting.", { ...SKILL, name: "Slip casting" });
    expect(third.fact).toBe(imported);
    forget(home, a.link, at());
    // As the version before left it: the yes still keeps the fact as it stood.
    write(home, (db) => void db.prepare("UPDATE suggestions SET undo = json_set(json_remove(undo, '$.nothing'), '$.node', json(?), '$.yes', json(?)) WHERE id = ?").run(JSON.stringify(before.node), JSON.stringify(before.yes), second.id));
    takeBack(home, second.id);
    takeBack(home, third.id);
    expect([state(first.fact), state(imported)]).toEqual([null, "owner_confirmed"]);
  });
});

describe("what the owner made private", () => {
  it("is private again with their next yes, and only its kind and name are remembered once its paper is forgotten", async () => {
    for (const source of ["facts", "document"] as const) choices((db) => chooseSourceSeen(db, source as never, "public" as never));
    const a = paper("Raku firing, sheet one."), first = yes(a.link, "Raku firing, sheet one.");
    const pieces = () => all("SELECT 'sosia:evidence/' || id AS link FROM career_evidence WHERE target = ?", `node:${first.fact}`).map((one) => String(one.link));
    for (const link of [`sosia:fact/${first.fact}`, ...pieces()]) makePrivate(link);
    takeBack(home, first.id);
    accept(home, [first.id], at());
    const [fact] = all("SELECT id FROM career_nodes WHERE name = 'Raku firing'");
    expect([`sosia:fact/${fact!.id}`, ...pieces()].map(seen)).toEqual(["private", "private", "private"]);
    await makeBackup({ home, now: new Date(at().now) });
    takeBack(home, first.id);
    forget(home, a.link, at());
    expect(choices((db) => db.prepare("SELECT link, print FROM piece_seen").all())).toEqual([{ link: nameLink("skill", "Raku firing"), print: expect.stringMatching(/^[\d,]*~[\d,]+$/) }]);
    expect(all("SELECT key FROM twin_meta WHERE key LIKE 'gone:%'")).toEqual([]);
  });
});

describe("what two papers say", () => {
  it("stays with the one that is left, when the other was held and is then forgotten", () => {
    const line = "Raku firing and glaze mixing at the long kiln, all winter.", a = paper(line), b = paper(`${line}\nMore of it.`), mine = yes(b.link, line);
    holdPaper(home, a.id);
    expect(all("SELECT source FROM held_evidence WHERE source IS NOT NULL").length).toBeGreaterThan(0);
    forget(home, a.link, at());
    expect(state(mine.fact)).toBe("owner_confirmed");
    expect(all("SELECT source FROM career_evidence WHERE target = ? AND source_kind = 'document'", `node:${mine.fact}`)).toEqual([{ source: b.link }]);
    expect(all("SELECT * FROM held_evidence")).toEqual([]);
    releasePaper(home, b.id);
  });

  it("leaves no print of either in the log of a pass, once the owner judged it wrong and both are forgotten", async () => {
    setAuto(home, { enabled: true, level: "wide" }, at());
    const job = { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns" } as const, lines = ["one", "two", "three"].map((one) => `Glaze Maker at Quill Kilns, sheet ${one}.`), papers = lines.map(paper);
    for (const i of [0, 1]) suggest(home, { source: papers[i]!.link, passage: lines[i]!, change: job, program: "gigradar" }, at());
    // A third one says the same and waits, since it is held: the line of the log goes on with it.
    said(papers[2]!.link, lines[2]!, job);
    holdPaper(home, papers[2]!.id);
    await runAuto(home, { level: "wide", ...at(), open: true });
    const line = all("SELECT id FROM auto_accepts WHERE state = 'active' AND added LIKE '%,%' ORDER BY id")[0]!;
    await rateAuto(home, { id: Number(line.id), rating: "wrong" }, { ...at(), open: true });
    const log = (): string => JSON.stringify(all("SELECT added FROM auto_accepts"));
    for (const i of [0, 1]) expect(log()).toContain(piecePrint(papers[i]!.link, lines[i]!));
    for (const i of [0, 1]) {
      forget(home, papers[i]!.link, at());
      expect(all("SELECT id FROM auto_accepts WHERE id = ?", line.id!)).toHaveLength(1);
      expect(log()).not.toContain(piecePrint(papers[i]!.link, lines[i]!));
    }
  });
});
