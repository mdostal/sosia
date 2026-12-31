// Twin format 9 (rt-27a): the log of automatic acceptances. Nothing writes to it yet.
// Every person, firm and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { forget } from "../forget.ts";
import { openTwin, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { accept, addDocument, listSuggestions, refuse, suggest, takeBack, write } from "../record.ts";
import { upgradeTwin } from "../upgrade.ts";

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-auto-tables-"));
  home = path.join(root, "twin");
  makeDemo({ home });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const at = { now: "2026-07-01T10:00:00.000Z" };
const TABLES = ["auto_accept_suggestions", "auto_accepts", "auto_passes", "auto_ratings"];

function read<T>(work: (db: DatabaseSync) => T, file = twinDbPath(home)): T {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return work(db); } finally { db.close(); }
}
/** A paper that says one job, and the suggestion read from it. */
function paper(name: string, change: Record<string, unknown> = {}): { doc: number; link: string; id: number } {
  const passage = `Glaze Maker at Quill Kilns, says ${name}.`;
  const doc = addDocument(home, { name: `${name}.txt`, text: passage }, at);
  expect(suggest(home, { source: doc.link, change: { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns", from: "2020", ...change } as never, passage }, at)).toBe("added");
  return { doc: doc.id, link: doc.link, id: read((db) => (db.prepare("SELECT max(id) AS id FROM suggestions").get() as { id: number }).id) };
}
/** A line of the log, as a pass will write it. */
function logged(target: string, suggestions: number[], opts: { state?: "active" | "undone"; made?: boolean } = {}): number {
  return write(home, (db) => {
    const pass = Number(db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, status, pid) VALUES (?, 'careful', '1', 'done', 1)").run(at.now).lastInsertRowid);
    const id = Number(db.prepare("INSERT INTO auto_accepts (pass_id, line_kind, target, made, sources_count, accepted_at, state) VALUES (?, 'role', ?, ?, 2, ?, ?)").run(pass, target, opts.made ? 1 : 0, at.now, opts.state ?? "active").lastInsertRowid);
    for (const suggestion of suggestions) db.prepare("INSERT INTO auto_accept_suggestions (accept_id, suggestion_id) VALUES (?, ?)").run(id, suggestion);
    db.prepare("INSERT INTO auto_ratings (accept_id, rating, rated_at, updated_at) VALUES (?, 'not_sure', ?, ?)").run(id, at.now, at.now);
    return id;
  });
}
const log = (file?: string) => read((db) => ({
  accepts: (db.prepare("SELECT id, made FROM auto_accepts ORDER BY id").all() as Array<{ id: number; made: number }>).map((row) => ({ ...row })),
  suggestions: (db.prepare("SELECT accept_id, suggestion_id FROM auto_accept_suggestions ORDER BY accept_id, suggestion_id").all() as Array<{ accept_id: number; suggestion_id: number }>).map((row) => [row.accept_id, row.suggestion_id]),
  ratings: (db.prepare("SELECT accept_id FROM auto_ratings ORDER BY accept_id").all() as Array<{ accept_id: number }>).map((row) => row.accept_id),
}), file);

describe("format 9", () => {
  it("upgrades from format 8 with every row as it was, and every yes the owner's", () => {
    const [yes, no] = [paper("one"), paper("two", { name: "Kiln Porter" }), paper("three", { name: "Night Stoker" })];
    accept(home, [yes!.id], at);
    refuse(home, [no!.id], at);
    const everything = (withMark: boolean) => read((db) => Object.fromEntries((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'find_index%' AND name NOT LIKE 'auto_%' ORDER BY name").all() as Array<{ name: string }>)
      .map(({ name }) => [name, (db.prepare(`SELECT * FROM "${name}"`).all() as Array<Record<string, unknown>>).map((row) => { const { accepted_by, ...rest } = row; return withMark && name === "suggestions" ? { ...rest, accepted_by } : rest; })])));
    const schema = () => read((db) => (db.prepare("SELECT name, sql FROM sqlite_master WHERE tbl_name LIKE 'auto_%' ORDER BY name").all() as Array<{ name: string; sql: string | null }>).map((row) => ({ ...row })));
    const before = everything(true), made = schema();
    const old = new DatabaseSync(twinDbPath(home));
    old.exec("DROP TABLE auto_ratings; DROP TABLE auto_accept_suggestions; DROP TABLE auto_accepts; DROP TABLE auto_passes; ALTER TABLE suggestions DROP COLUMN accepted_by; PRAGMA user_version = 8");
    old.close();

    expect(upgradeTwin(home)).toMatchObject({ from: 8, to: TWIN_FORMAT });
    expect(everything(true)).toEqual(before);
    expect(schema()).toEqual(made);
    expect(read((db) => (db.prepare("SELECT state, accepted_by FROM suggestions WHERE id >= ? ORDER BY id").all(yes!.id) as Array<Record<string, unknown>>).map((row) => ({ ...row })))).toEqual([
      { state: "yes", accepted_by: "owner" }, { state: "no", accepted_by: null }, { state: "waiting", accepted_by: null },
    ]);
    // The upgrade starts no pass.
    expect(log()).toEqual({ accepts: [], suggestions: [], ratings: [] });
  });

  it("marks a yes as the owner's, and takes the mark away with the yes", () => {
    const { id } = paper("one");
    const by = () => read((db) => (db.prepare("SELECT accepted_by FROM suggestions WHERE id = ?").get(id) as { accepted_by: string | null }).accepted_by);
    accept(home, [id], at);
    expect(by()).toBe("owner");
    takeBack(home, id);
    expect(by()).toBeNull();
  });

  it("has no column for a name, and finds a line by its fact", () => {
    read((db) => {
      for (const table of TABLES) {
        const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((column) => column.name);
        expect(columns.length, table).toBeGreaterThan(1);
        expect(columns.filter((name) => /name|employer|passage|key/.test(name)), table).toEqual([]);
      }
      expect(JSON.stringify(db.prepare("EXPLAIN QUERY PLAN SELECT id FROM auto_accepts WHERE target = 'node:1' AND state = 'active'").all())).toMatch(/USING (COVERING )?INDEX/);
    });
  });
});

describe("forgetting a paper reaches the log", () => {
  it("takes its suggestion out of a line, and the line and its rating with the last one", async () => {
    const one = paper("one"), two = paper("two");
    accept(home, [one.id, two.id], at);
    const fact = read((db) => (db.prepare("SELECT json_extract(undo, '$.nodeId') AS id FROM suggestions WHERE id = ?").get(one.id) as { id: number }).id);
    const line = logged(`node:${fact}`, [one.id, two.id]);

    await forget(home, one.link);
    expect(log()).toEqual({ accepts: [{ id: line, made: 0 }], suggestions: [[line, two.id]], ratings: [line] });
    await forget(home, two.link);
    expect(log()).toEqual({ accepts: [], suggestions: [], ratings: [] });
  });

  it("reaches the older files in the folder too", async () => {
    const one = paper("one");
    logged("node:1", [one.id]);
    const snapshot = path.join(home, "twin.db.before-format-8-2026-07-01");
    fs.copyFileSync(twinDbPath(home), snapshot);
    await forget(home, one.link);
    expect(log(snapshot)).toEqual({ accepts: [], suggestions: [], ratings: [] });
  });

  it("keeps an undone line as long as another paper says the same", async () => {
    const one = paper("one"), line = logged("node:9999", [one.id], { state: "undone" });
    // Read after the line was undone, so the line does not know it.
    const later = paper("later"), other = paper("other", { from: "2011" });
    await forget(home, one.link);
    expect(log().suggestions).toEqual([[line, later.id]]);
    await forget(home, later.link);
    expect(log()).toEqual({ accepts: [], suggestions: [], ratings: [] });
    expect(read((db) => listSuggestions(db)).map((row) => row.id)).toContain(other.id);
  });

  it("hands a fact that a pass made to the next line that rests on it", async () => {
    const one = paper("one"), two = paper("two");
    accept(home, [one.id, two.id], at);
    const fact = read((db) => (db.prepare("SELECT json_extract(undo, '$.nodeId') AS id FROM suggestions WHERE id = ?").get(one.id) as { id: number }).id);
    logged(`node:${fact}`, [one.id], { made: true });
    const next = logged(`node:${fact}`, [two.id]);
    await forget(home, one.link);
    expect(log().accepts).toEqual([{ id: next, made: 1 }]);
  });

  it("takes a line out with its fact", async () => {
    const one = paper("one"), stays = paper("two", { name: "Kiln Porter" });
    accept(home, [one.id], at);
    const fact = read((db) => (db.prepare("SELECT json_extract(undo, '$.nodeId') AS id FROM suggestions WHERE id = ?").get(one.id) as { id: number }).id);
    logged(`node:${fact}`, [stays.id]);
    await forget(home, one.link);
    expect(log()).toEqual({ accepts: [], suggestions: [], ratings: [] });
    expect(read((db) => db.prepare("PRAGMA foreign_key_check").all())).toEqual([]);
    openTwin(home).close();
  });
});
