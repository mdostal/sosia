// Twin format 10 (rt-40b): the tables, the column and the indexes that later stories write to, and what
// forgetting does to them. Every person, firm and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeBackup, restoreBackup } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { forget } from "../forget.ts";
import { evidenceHold, holdEvidence } from "../held.ts";
import { createTwin, openTwin, TWIN_FORMAT, twinDbPath, WAITING_NOT_TIED } from "../home.ts";
import { accept, addDocument, suggest, write } from "../record.ts";
import { factIdentities, saysTheSame } from "../suggestion-identity.ts";
import { TieSchema } from "../ties.ts";
import { UPGRADE_CHANGES, upgradeTwin } from "../upgrade.ts";

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-format-10-"));
  home = path.join(root, "twin");
  makeDemo({ home });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const at = { now: "2026-07-01T10:00:00.000Z" };
const COLUMNS: Record<string, string[]> = {
  piece_copy: ["copy_id", "original_id"],
  paper_holds: ["document_id", "state", "by", "reason", "rule", "looked_at"],
  undone: ["suggestion_id", "print", "press", "by", "undone_at"],
  question_answers: ["question", "kind", "about", "answer", "suggestion_ids", "undo", "state", "answered_at"],
};
const TABLES = Object.keys(COLUMNS);
const INDEXES = ["piece_copy_original", "suggestions_waiting_not_tied", "suggestions_yes_edge_from", "suggestions_yes_edge_to", "suggestions_yes_node", "undone_press", "undone_print"];

type Row = Record<string, unknown>;
function read<T>(work: (db: DatabaseSync) => T, file = twinDbPath(home)): T {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return work(db); } finally { db.close(); }
}
const all = (sql: string, file?: string): Row[] => read((db) => (db.prepare(sql).all() as Row[]).map((row) => ({ ...row })), file);

/** Takes a twin made today back to how an older Sosia wrote it. */
function older(format: 7 | 8 | 9, file = twinDbPath(home)): void {
  const db = new DatabaseSync(file);
  db.exec(`${INDEXES.map((name) => `DROP INDEX ${name};`).join("")} ${TABLES.map((name) => `DROP TABLE ${name};`).join("")} ALTER TABLE held_evidence DROP COLUMN source;`);
  if (format < 9) db.exec("DROP TABLE auto_ratings; DROP TABLE auto_accept_suggestions; DROP TABLE auto_accepts; DROP TABLE auto_passes; ALTER TABLE suggestions DROP COLUMN accepted_by;");
  if (format < 8) db.exec("DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id';");
  db.exec(`PRAGMA user_version = ${format}`);
  db.close();
}
/** Every table's columns and every index, trigger and view, by what they are and not by how they were typed. */
const schema = (file?: string) => read((db) => ({
  tables: Object.fromEntries((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{ name: string }>).map(({ name }) => [name, {
    columns: (db.prepare("SELECT cid, name, type, \"notnull\", dflt_value, pk FROM pragma_table_xinfo(?)").all(name) as Row[]).map((row) => ({ ...row })),
    keys: (db.prepare("SELECT \"from\", \"table\", \"to\", on_delete FROM pragma_foreign_key_list(?) ORDER BY 1").all(name) as Row[]).map((row) => ({ ...row })),
  }])),
  rest: (db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type <> 'table' ORDER BY name").all() as Row[]).map((row) => ({ ...row })),
}), file);
/** Every row of every table there is, so that nothing can go missing unseen. */
const everything = (file?: string) => read((db) => Object.fromEntries((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB 'find_index*' ORDER BY name").all() as Array<{ name: string }>)
  .map(({ name }) => [name, (db.prepare(`SELECT * FROM "${name}"`).all() as Row[]).map((row) => ({ ...row }))])), file);

/** A paper that says one job, and the suggestion read from it. */
function paper(name: string, change: Row = {}): { doc: number; link: string; id: number } {
  const passage = `Glaze Maker at Quill Kilns, says ${name}.`;
  const doc = addDocument(home, { name: `${name}.txt`, text: passage }, at);
  expect(suggest(home, { source: doc.link, change: { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns", from: "2020", ...change } as never, passage }, at)).toBe("added");
  return { doc: doc.id, link: doc.link, id: all("SELECT max(id) AS id FROM suggestions")[0]!.id as number };
}
const insert = (table: string, row: Row): number => write(home, (db) => Number(db.prepare(`INSERT INTO ${table} (${Object.keys(row).map((name) => `"${name}"`).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`).run(...(Object.values(row) as string[])).lastInsertRowid));
const evidence = (target: string, source: string, passage: string): number => insert("career_evidence", { target, source_kind: "document", source, passage, created_at: at.now });
const undone = (suggestion: number, print: string, press = "press-1"): number => insert("undone", { suggestion_id: suggestion, print, press, by: "owner", undone_at: at.now });
const factOf = (suggestion: number): number => all(`SELECT json_extract(undo, '$.nodeId') AS id FROM suggestions WHERE id = ${suggestion}`)[0]!.id as number;

/** The twin, a snapshot of it and a backup of it, as they are after forgetting. */
async function afterForgetting(link: string): Promise<string[]> {
  const snapshot = path.join(home, "twin.db.before-format-8-2026-07-01"), saved = path.join(home, "backups", "saved.sosia"), restored = path.join(root, "restored");
  fs.copyFileSync(twinDbPath(home), snapshot);
  await makeBackup({ home, to: saved, now: new Date(at.now) });
  await forget(home, link);
  await restoreBackup({ file: saved, home: restored });
  return [twinDbPath(home), snapshot, twinDbPath(restored)];
}

describe("the upgrade to format 10", () => {
  it("is this Sosia's format, and changes no old column", () => {
    expect(TWIN_FORMAT).toBe(10);
    expect(UPGRADE_CHANGES[9] ?? {}).toEqual({});
  });

  it.each([7, 8, 9] as const)("brings a twin of format %i here whole, with one snapshot, every table empty and the shape of a new one", (format) => {
    const yes = paper("one"), waits = paper("two", { name: "Kiln Porter" });
    accept(home, [yes.id], at);
    insert("held_evidence", { evidence_id: evidence("node:1", "made-up:1", "Said of a kiln."), recording_id: 1, reason: "made up" });
    if (format === 9) {
      const pass = insert("auto_passes", { started_at: at.now, level: "careful", rule_version: "1", status: "done", pid: 1 });
      insert("auto_accepts", { pass_id: pass, line_kind: "role", target: `node:${factOf(yes.id)}`, sources_count: 2, accepted_at: at.now });
    }
    const made = path.join(root, "made.db");
    createTwin(made, "own").close();
    older(format);
    const before = everything();
    expect(Object.keys(before)).not.toContain("piece_copy");

    const done = upgradeTwin(home, { now: new Date(at.now) })!;
    expect(done).toMatchObject({ from: format, to: 10 });
    expect(fs.readdirSync(home).filter((name) => name.startsWith("twin.db.before-"))).toEqual([done.snapshot]);
    expect(done.snapshot).toMatch(new RegExp(`^twin\\.db\\.before-format-${format}-`));
    expect(all("PRAGMA user_version")).toEqual([{ user_version: 10 }]);
    expect(schema()).toEqual(schema(made));

    const after = everything();
    for (const table of TABLES) expect(after[table], table).toEqual([]);
    for (const [table, rows] of Object.entries(before)) {
      const now = after[table]!;
      expect(now.length, table).toBe(rows.length + (format === 7 && table === "twin_meta" ? 1 : 0));
      rows.forEach((row, i) => expect(now[i], table).toMatchObject(row));
    }
    expect(after.held_evidence!.every((row) => row.source === null)).toBe(true);
    expect(after.suggestions!.find((row) => row.id === waits.id)).toMatchObject({ state: "waiting" });
    if (format === 9) expect(after.auto_accepts).toEqual(before.auto_accepts);
    // The old file still opens for the Sosia that wrote it, which refuses the new one by this number.
    expect(all("PRAGMA user_version", path.join(home, done.snapshot))).toEqual([{ user_version: format }]);
    expect(everything(path.join(home, done.snapshot))).toEqual(before);
    openTwin(home).close();
  });

  it("starts at format 1 too, where the held evidence is read before the new column is there", () => {
    older(7);
    const db = new DatabaseSync(twinDbPath(home));
    db.exec("DROP TABLE held_evidence; DROP TABLE owner_yes; PRAGMA user_version = 1");
    db.close();
    expect(upgradeTwin(home)).toMatchObject({ from: 1, to: 10 });
    expect(all("SELECT name FROM pragma_table_info('held_evidence')").map((row) => row.name)).toContain("source");
  });
});

describe("the tables of format 10", () => {
  it("have the columns that were agreed, and the indexes", () => {
    for (const [table, columns] of Object.entries(COLUMNS)) expect(all(`SELECT name FROM pragma_table_info('${table}')`).map((row) => row.name), table).toEqual(columns);
    expect(all("SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name").map((row) => row.name)).toEqual(expect.arrayContaining(INDEXES));
  });

  it("take only the words they know", () => {
    const { doc, id } = paper("one");
    const hold = { document_id: doc, state: "held", by: "words", reason: "health", rule: "1", looked_at: at.now };
    const undo = { suggestion_id: id, print: "p", press: "x", by: "auto", undone_at: at.now };
    const answer = { question: "q", kind: "dates", about: "node:12", answer: `s${id}`, suggestion_ids: `[${id}]`, state: "answered", answered_at: at.now };
    for (const [table, row, wrong] of [["paper_holds", hold, { state: "gone" }], ["paper_holds", hold, { by: "model" }], ["undone", undo, { by: "model" }], ["question_answers", answer, { kind: "salary" }], ["question_answers", answer, { state: "open" }]] as Array<[string, Row, Row]>) {
      expect(() => insert(table, { ...row, ...wrong }), JSON.stringify(wrong)).toThrow(/CHECK/);
    }
    insert("paper_holds", hold);
    insert("undone", undo);
    for (const kind of ["dates", "one_or_two", "employer_spelling", "source_no", "version", "which_stay"]) insert("question_answers", { ...answer, question: kind, kind });
    // Put aside: no answer yet, and not about one fact.
    insert("question_answers", { question: "later", kind: "one_or_two", state: "later", answered_at: at.now });
    expect(() => insert("question_answers", answer) && insert("question_answers", answer)).toThrow(/UNIQUE/);
    // A copy has one original.
    insert("piece_copy", { copy_id: 12, original_id: 7 });
    expect(() => insert("piece_copy", { copy_id: 12, original_id: 8 })).toThrow(/UNIQUE/);
  });

  it("let go of a suggestion or a paper that is deleted, since its number can be given again", () => {
    const { doc, id } = paper("one");
    insert("paper_holds", { document_id: doc, state: "free", by: "owner", looked_at: at.now });
    undone(id, "print-1");
    write(home, (db) => { db.prepare("DELETE FROM suggestions WHERE id = ?").run(id); db.prepare("DELETE FROM documents WHERE id = ?").run(doc); });
    expect(all("SELECT * FROM undone")).toEqual([]);
    expect(all("SELECT * FROM paper_holds")).toEqual([]);
  });

  it("read a page of what waits without ties by index, among 30,000", () => {
    write(home, (db) => {
      const add = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, state, undo, made_at) VALUES ('made-up:1', ?, 'x', ?, ?, ?, ?)");
      for (let i = 0; i < 30_000; i++) add.run(JSON.stringify({ do: i % 3 ? "tie" : "fact", kind: "skill", name: `Glaze ${i}` }), `made-up-${i}`, "waiting", null, at.now);
      for (let i = 0; i < 3_000; i++) add.run('{"do":"fact"}', `yes-${i}`, "yes", JSON.stringify(i % 2 ? { nodeId: i } : { edge: { fromId: i, toId: i + 1 } }), at.now);
    });
    const plan = (sql: string) => JSON.stringify(all(`EXPLAIN QUERY PLAN ${sql}`));
    const page = plan(`SELECT * FROM suggestions WHERE ${WAITING_NOT_TIED} AND id > 9 ORDER BY id LIMIT 50`);
    expect(page).toContain("suggestions_waiting_not_tied");
    expect(page).not.toContain("TEMP B-TREE");
    expect(plan(`SELECT * FROM suggestions WHERE ${WAITING_NOT_TIED} ORDER BY id LIMIT 50`)).toContain("suggestions_waiting_not_tied");
    for (const [field, name] of [["$.nodeId", "suggestions_yes_node"], ["$.edge.fromId", "suggestions_yes_edge_from"], ["$.edge.toId", "suggestions_yes_edge_to"]]) {
      expect(plan(`SELECT id FROM suggestions WHERE state = 'yes' AND json_extract(undo, '${field}') = 5`), field).toContain(name);
    }
  });
});

describe("held evidence that names what it quotes", () => {
  it("waits as long as that source does, and not for ever", () => {
    const { link } = paper("one");
    const quoting = evidence("node:1", "made-up:1", "Said of a kiln.");
    insert("held_evidence", { evidence_id: quoting, recording_id: null, reason: "it quotes a held paper", source: `${link}#line=3` });
    write(home, (db) => holdEvidence(db));
    expect(read((db) => evidenceHold(db, quoting))).toBeNull();

    // A source that does wait: a recording that is not here.
    const other = evidence("node:1", "made-up:2", "Said of another kiln.");
    insert("held_evidence", { evidence_id: other, recording_id: null, reason: "it quotes a held recording", source: "sosia:recording/99999#turn=2" });
    expect(read((db) => evidenceHold(db, other))).toBe("it quotes a held recording");
  });
});

describe("forgetting, in the twin, its snapshot and its backup", () => {
  it("takes the copies of a forgotten piece, and the rows that tie them", async () => {
    const { link } = paper("one"), stays = paper("two", { name: "Kiln Porter" });
    // The copy names another source, so only its row says where it came from.
    const original = evidence("node:1", `${link}#line=1`, "Short."), copy = evidence("node:2", "made-up:1", "Copied.");
    const kept = evidence("node:1", `${stays.link}#line=1`, "Other."), keptCopy = evidence("node:2", "made-up:2", "Copied too.");
    insert("piece_copy", { copy_id: copy, original_id: original });
    insert("piece_copy", { copy_id: keptCopy, original_id: kept });
    for (const file of await afterForgetting(link)) {
      expect(all("SELECT * FROM piece_copy", file), file).toEqual([{ copy_id: keptCopy, original_id: kept }]);
      expect(all(`SELECT id FROM career_evidence WHERE id IN (${[original, copy, kept, keptCopy].join()}) ORDER BY id`, file).map((row) => row.id), file).toEqual([kept, keptCopy]);
    }
  });

  it("takes a thing that only the copy proved, and keeps the original of a copy that goes", async () => {
    const { link } = paper("one");
    const node = insert("career_nodes", { kind: "employer", key: "made-up-kilns", name: "Made-up Kilns", attributes: "{}", created_at: at.now, updated_at: at.now });
    const original = evidence("node:1", `${link}#line=1`, "Short."), copy = evidence(`node:${node}`, "made-up:1", "Copied.");
    insert("piece_copy", { copy_id: copy, original_id: original });
    const stays = evidence("node:1", "made-up:2", "Stays."), gone = evidence("node:1", `${link}#line=2`, "Brief.");
    insert("piece_copy", { copy_id: gone, original_id: stays });
    for (const file of await afterForgetting(link)) {
      expect(all(`SELECT id FROM career_nodes WHERE id = ${node}`, file), file).toEqual([]);
      expect(all("SELECT * FROM piece_copy", file), file).toEqual([]);
      expect(all(`SELECT id FROM career_evidence WHERE id = ${stays}`, file), file).toHaveLength(1);
    }
  });

  it("takes the copy of a yes that goes, and of what proved a link that goes with its fact", async () => {
    const { link } = paper("one");
    const node = (name: string) => insert("career_nodes", { kind: "project", key: name, name, attributes: "{}", created_at: at.now, updated_at: at.now });
    const [weaker, gone, copied] = [node("Made-up kiln"), node("Made-up oven"), node("Made-up shed")];
    // The yes to a fact covered it as it stood, so it goes with the paper; the fact stays.
    evidence(`node:${weaker}`, `${link}#line=1`, "Short.");
    evidence(`node:${weaker}`, "made-up:1", "Stays.");
    const yes = evidence(`node:${weaker}`, `sosia:fact/${weaker}`, "Yes."), yesCopy = evidence("node:2", "made-up:2", "Yes, copied.");
    // The paper is all that proved this one. Its link to another fact goes with it, whatever proved the link.
    evidence(`node:${gone}`, `${link}#line=1`, "Short.");
    const edge = insert("career_edges", { from_id: gone, to_id: 1, relation: "uses_skill", created_at: at.now, updated_at: at.now });
    const proof = evidence(`edge:${edge}`, "made-up:3", "Proof."), proofCopy = evidence(`node:${copied}`, "made-up:4", "Proof, copied.");
    insert("piece_copy", { copy_id: yesCopy, original_id: yes });
    insert("piece_copy", { copy_id: proofCopy, original_id: proof });
    for (const file of await afterForgetting(link)) {
      expect(all(`SELECT id FROM career_nodes WHERE id IN (${weaker}, ${gone}, ${copied})`, file), file).toEqual([{ id: weaker }]);
      expect(all(`SELECT id FROM career_evidence WHERE id IN (${[yes, yesCopy, proof, proofCopy].join()})`, file), file).toEqual([]);
      expect(all("SELECT * FROM piece_copy", file), file).toEqual([]);
    }
  });

  it("takes the hold on a paper with the paper", async () => {
    const gone = paper("one"), stays = paper("two");
    for (const { doc } of [gone, stays]) insert("paper_holds", { document_id: doc, state: "held", by: "owner", looked_at: at.now });
    for (const file of await afterForgetting(gone.link)) expect(all("SELECT document_id FROM paper_holds", file), file).toEqual([{ document_id: stays.doc }]);
  });

  it("takes evidence that was held because it quotes the paper, and its hold", async () => {
    const { link, doc } = paper("one");
    // Too short to be found by its words: only the hold knows. Paper 1 is not paper 12.
    const quoting = evidence("node:1", "made-up:1", "Short."), other = evidence("node:1", "made-up:2", "Brief.");
    insert("held_evidence", { evidence_id: quoting, recording_id: null, reason: "it quotes a held paper", source: `${link}#line=1` });
    insert("held_evidence", { evidence_id: other, recording_id: null, reason: "it quotes a held paper", source: `sosia:document/${doc}2#line=1` });
    for (const file of await afterForgetting(link)) {
      expect(all(`SELECT evidence_id FROM held_evidence WHERE evidence_id IN (${quoting}, ${other})`, file), file).toEqual([{ evidence_id: other }]);
      expect(all(`SELECT id FROM career_evidence WHERE id IN (${quoting}, ${other})`, file), file).toEqual([{ id: other }]);
    }
  });

  it("hands what was undone to those that say the same and wait, else lets it go", async () => {
    const one = paper("one"), alone = paper("alone", { name: "Kiln Porter" });
    undone(one.id, "print-1");
    undone(alone.id, "print-2", "press-2");
    const later = paper("later"), another = paper("another"), no = paper("other", { from: "2011" });
    undone(another.id, "print-1", "press-3");
    for (const file of await afterForgetting(one.link)) {
      expect(all("SELECT suggestion_id, print, press, \"by\", undone_at FROM undone ORDER BY suggestion_id", file), file).toEqual([
        { suggestion_id: alone.id, print: "print-2", press: "press-2", by: "owner", undone_at: at.now },
        { suggestion_id: later.id, print: "print-1", press: "press-1", by: "owner", undone_at: at.now },
        { suggestion_id: another.id, print: "print-1", press: "press-3", by: "owner", undone_at: at.now },
      ]);
      expect(all(`SELECT state FROM suggestions WHERE id = ${no.id}`, file)).toEqual([{ state: "waiting" }]);
    }
    await forget(home, alone.link);
    expect(all("SELECT print FROM undone").map((row) => row.print)).toEqual(["print-1", "print-1"]);
  });

  it("takes an answer with what it is about, with what it chose, and with its last suggestion", async () => {
    const gone = paper("one"), stays = paper("two"), other = paper("three", { name: "Kiln Porter" });
    accept(home, [gone.id], at);
    const fact = factOf(gone.id);
    const answer = (question: string, row: Row) => insert("question_answers", { question, kind: "dates", state: "answered", answered_at: at.now, undo: '{"was":"words of the paper"}', ...row });
    answer("about", { about: `node:${fact}`, answer: "one", suggestion_ids: `[${stays.id}]` });
    answer("chosen", { answer: `s${gone.id}`, suggestion_ids: `[${gone.id},${stays.id}]` });
    answer("stay", { kind: "which_stay", answer: `node:${fact}`, suggestion_ids: `[${stays.id}]` });
    answer("last", { answer: "unknown", suggestion_ids: `[${gone.id}]` });
    answer("both", { about: "node:1", answer: `s${stays.id}`, suggestion_ids: `[${gone.id},${stays.id}]` });
    answer("other", { answer: `s${other.id}`, suggestion_ids: `[${other.id}]` });
    for (const file of await afterForgetting(gone.link)) {
      expect(all("SELECT question, answer, suggestion_ids, undo FROM question_answers ORDER BY question", file), file).toEqual([
        // What it would put back may be words of the forgotten paper.
        { question: "both", answer: `s${stays.id}`, suggestion_ids: `[${stays.id}]`, undo: null },
        { question: "other", answer: `s${other.id}`, suggestion_ids: `[${other.id}]`, undo: '{"was":"words of the paper"}' },
      ]);
    }
  });

  it("still works on a snapshot of format 8, which has none of these", async () => {
    const { link } = paper("one"), snapshot = path.join(home, "twin.db.before-format-8-2026-07-01");
    fs.copyFileSync(twinDbPath(home), snapshot);
    older(8, snapshot);
    await forget(home, link);
    expect(all("SELECT id FROM documents WHERE name = 'one.txt'", snapshot)).toEqual([]);
  });
});

describe("what says the same as something the owner undid", () => {
  const tie = (to: Row, name = "Ledgerline") => TieSchema.parse({ do: "tie", kind: "skill", name, to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", ...to } });
  /** A tie that waits. Nothing suggests one yet (rt-46b), so the row is made by hand. */
  function tied(doc: { link: string }, what: Row, state = "waiting"): number {
    return insert("suggestions", { from_source: `${doc.link}#line=1`, what: JSON.stringify(what), passage: "x", fingerprint: `${doc.link} ${JSON.stringify(what)}`, state, made_at: at.now });
  }
  const line = (suggestion: number): number => {
    const pass = insert("auto_passes", { started_at: at.now, level: "careful", rule_version: "1", status: "done", pid: 1 });
    const id = insert("auto_accepts", { pass_id: pass, line_kind: "tie", target: "edge:9999", sources_count: 2, accepted_at: at.now, state: "undone" });
    insert("auto_accept_suggestions", { accept_id: id, suggestion_id: suggestion });
    return id;
  };

  it("is asked of the whole tie, in the log and in what was undone", async () => {
    const gone = paper("one"), stays = paper("two");
    const undid = tied(gone, tie({ from: "2009" }));
    const same = tied(stays, tie({ from: "2009-04" })), open = tied(stays, tie({}));
    const [otherStay, otherJob, otherSkill] = [tied(stays, tie({ from: "2014" })), tied(stays, tie({ name: "Night porter" })), tied(stays, tie({ from: "2009" }, "Tidebook"))];
    // A fact about the same skill is not the tie.
    const fact = tied(stays, { do: "fact", kind: "skill", name: "Ledgerline" }), refused = tied(stays, tie({ from: "2009", issuer: "x" }), "no");
    const accepted = line(undid);
    undone(undid, "print-1");
    await forget(home, gone.link);
    expect([otherStay, otherJob, otherSkill, fact, refused]).toHaveLength(5);
    expect(all("SELECT accept_id, suggestion_id FROM auto_accept_suggestions ORDER BY suggestion_id")).toEqual([same, open].map((id) => ({ accept_id: accepted, suggestion_id: id })));
    expect(all("SELECT suggestion_id FROM undone ORDER BY suggestion_id").map((row) => row.suggestion_id)).toEqual([same, open]);
  });

  it("knows the other spelling of an employer on file", async () => {
    insert("career_nodes", { kind: "employer", key: "quill-kilns", name: "Quill Kilns", attributes: '{"aliases":["Quill Kiln Works"]}', created_at: at.now, updated_at: at.now });
    const one = paper("one"), other = paper("two", { employer: "Quill Kiln Works" }), another = paper("three", { employer: "Tidewater Potters" });
    undone(one.id, "print-1");
    const accepted = line(one.id);
    await forget(home, one.link);
    expect(all("SELECT suggestion_id FROM undone")).toEqual([{ suggestion_id: other.id }]);
    expect(all("SELECT accept_id, suggestion_id FROM auto_accept_suggestions")).toEqual([{ accept_id: accepted, suggestion_id: other.id }]);
    expect(another.id).toBeGreaterThan(other.id);
  });

  it("is one question for every kind of claim", () => {
    const facts = read((db) => factIdentities(db));
    const role = { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns", from: "2020" } as const;
    expect(saysTheSame(role, { ...role, summary: "Mixes glazes" }, facts)).toBe(true);
    expect(saysTheSame(role, { ...role, from: "2011" }, facts)).toBe(false);
    expect(saysTheSame(tie({ from: "2009" }), tie({}), facts)).toBe(true);
    expect(saysTheSame(tie({}), { do: "fact", kind: "skill", name: "Ledgerline" }, facts)).toBe(false);
  });
});
