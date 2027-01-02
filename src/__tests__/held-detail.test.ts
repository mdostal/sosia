// When a detail of a fact may be shown while one of its papers is held (src/detail-shown.ts): an open source has it, the
// owner said yes to it or typed it, or it was there before the held paper. And what stays back stays back at every door
// that could still tell: the level, a search by meaning, the order of a search, the key of a card's line, a yes that
// would take away what is not shown. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { careerCards } from "../career-cards.ts";
import { themes } from "../connections.ts";
import { factsShown } from "../fact-shown.ts";
import { addCareerEvidence, getCareerNode, upsertCareerNode, type CareerNodeKind } from "../graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { search, syncMeaning, type MeaningClient } from "../meaning.ts";
import { listEvidence, listFacts } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, sayYesToFact, suggest, write, type Change } from "../record.ts";
import { find, levelsNotShown, prove } from "../twin.ts";

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW }, LATER = { now: "2026-08-01T10:00:00.000Z" };
let root: string, home: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-detail-")); home = twin("twin"); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
function twin(name: string): string {
  const made = path.join(root, name), db = createTwin(twinDbPath(made), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
  return made;
}
function read<T>(work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
  try { return work(db); } finally { db.close(); }
}
type Paper = { id: number; link: string; text: string };
const paper = (name: string, text: string): Paper => ({ ...addDocument(home, { name, text }, at), text });
const attach = (id: number, one: Paper, when = at, passage = one.text): void => write(home, (db) => void addCareerEvidence({ nodeId: id }, { sourceKind: "document", source: `${one.link}#line=1`, passage }, { db, ...when }));
const fact = (kind: CareerNodeKind, name: string, details: object, papers: Paper[]): number => {
  const id = write(home, (db) => upsertCareerNode({ kind, name, ...details } as never, { db, ...at }).id);
  for (const one of papers) attach(id, one);
  return id;
};
const shown = (id: number) => read((db) => { const { summary, validFrom, validTo, fluencyTier, attributes } = factsShown(db).node(getCareerNode(id, { db })!); return { summary, from: validFrom, to: validTo, level: fluencyTier, attributes }; });
const waits = (change: Change, one: Paper): number => {
  suggest(home, { change, passage: one.text, source: `${one.link}#line=1` }, at);
  return read((db) => Number((db.prepare("SELECT MAX(id) AS id FROM suggestions").get() as { id: number }).id));
};
const factOf = (link: string): number => Number(link.split("/")[1]);
const ROLE: Change = { do: "fact", kind: "role", name: "Kiln keeper" }, DATED: Change = { ...ROLE, from: "1951-03", to: "1957-08", summary: "Kept the kilns warm" };
const DATES = { from: "1951-03", to: "1957-08", summary: "Kept the kilns warm" }, FILED = { validFrom: "1951-03", validTo: "1957-08", summary: "Kept the kilns warm" }, NOTHING = { from: null, to: null, summary: null };

it("a yes to a card covers what stood on it, for a role as for a certificate; a yes while it was held covers nothing", () => {
  const held = paper("b.txt", "Kiln keeper, March 1951 to August 1957: Kept the kilns warm"), id = factOf(accept(home, [waits(DATED, held)], at)[0]!.link);
  attach(id, paper("a.txt", "Kiln keeper"), LATER);
  holdPaper(home, held.id);
  expect(shown(id)).toMatchObject(DATES);

  const other = paper("d.txt", "Glaze mixer, March 1951 to August 1957: Kept the kilns warm"), mixer = fact("role", "Glaze mixer", FILED, [paper("c.txt", "Glaze mixer"), other]);
  holdPaper(home, other.id);
  sayYesToFact(home, mixer, at);
  expect(shown(mixer)).toMatchObject(NOTHING);
  releasePaper(home, other.id);

  const third = paper("f.txt", "Slip caster, March 1951 to August 1957: Kept the kilns warm"), caster = fact("role", "Slip caster", FILED, [paper("e.txt", "Slip caster"), third]);
  sayYesToFact(home, caster, at);
  holdPaper(home, third.id);
  expect(shown(caster)).toMatchObject(DATES);
});

it("an older yes, which kept nothing, covers what has not changed since, and no detail that a machine wrote later", () => {
  const open = paper("a.txt", "Kiln keeper"), slip = paper("slip.txt", "Pay slip for the Kiln keeper: 1951-03 to 1957-08, Kept the kilns warm");
  const id = fact("role", "Kiln keeper", { ...FILED, confirmationState: "owner_confirmed" }, [open, slip]);
  holdPaper(home, slip.id);
  expect(shown(id)).toMatchObject(DATES);
  // The record tells that a pass wrote the end after that yes.
  write(home, (db) => {
    const row = db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(id) as object;
    db.prepare("INSERT INTO owner_yes (node_id, said_at) VALUES (?, ?)").run(id, NOW);
    db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at, state, decided_at, undo, accepted_by) VALUES (?, ?, 'x', 'x', ?, 'yes', ?, ?, 'auto')")
      .run(`${slip.link}#line=1`, JSON.stringify(DATED), NOW, LATER.now, JSON.stringify({ seq: 1, nodeId: id, node: { ...row, valid_to: null }, added: [], change: DATED }));
  });
  expect(shown(id)).toMatchObject({ ...DATES, to: null });
});

it("what the owner typed stays, also when a held paper says the same", () => {
  const held = paper("b.txt", "Kiln keeper, 1951 to 1957"), card: Change = { ...ROLE, from: "1951", to: "1957" };
  const id = factOf(accept(home, [waits(card, held)], { ...at, change: { ...card, to: "1955" } as never })[0]!.link);
  attach(id, paper("a.txt", "Kiln keeper"), LATER);
  holdPaper(home, held.id);
  expect(shown(id)).toMatchObject({ from: "1951", to: "1955" });
});

it("what was on file before the held paper came stays, without any yes", () => {
  const open = paper("a.txt", "Kiln keeper"), slip = paper("slip.txt", "Pay slip for the Kiln keeper"), said = paper("said.txt", "Kiln keeper till August 1957");
  const id = fact("role", "Kiln keeper", FILED, [open]);
  attach(id, slip, LATER);
  holdPaper(home, slip.id);
  expect(shown(id)).toMatchObject(DATES);
  // An import tells no more than which paper came first: then the held one must have nothing of it.
  const other = fact("role", "Glaze mixer", FILED, [paper("c.txt", "Glaze mixer")]);
  attach(other, said, LATER);
  write(home, (db) => void db.prepare("UPDATE career_nodes SET updated_at = ? WHERE id = ?").run(LATER.now, other));
  holdPaper(home, said.id);
  expect(shown(other)).toMatchObject({ ...DATES, to: null, summary: null });
});

it("reads ordinary wording, and whole words and numbers only", () => {
  const held = paper("b.txt", "Kiln keeper at Zorvani: 1951 to 1957, a team of 12");
  const say = (text: string) => shown(fact("role", "Kiln keeper", { validFrom: "1951", validTo: "1957", attributes: { team: 12 }, identityKey: text } as never, [paper(`${text}.txt`, text), held]));
  const before = ["Worked as Kiln keeper for the Quill yard between 1951 and 1957", "Kiln keeper | Quill yard, Leeds | 1951 - 1957"].map(say), none = say("Kiln keeper of 120 boats, card KK-1951-77, room 1957");
  expect(before.concat(none)).toHaveLength(3);
  holdPaper(home, held.id);
  const ids = read((db) => (db.prepare("SELECT id FROM career_nodes ORDER BY id").all() as Array<{ id: number }>).map((row) => Number(row.id)));
  expect(ids.map(shown)).toMatchObject([{ from: "1951", to: "1957" }, { from: "1951", to: "1957" }, { from: null, to: null, attributes: {} }]);
});

it("where an open source says another one, that one shows", () => {
  const held = paper("b.txt", "Kiln keeper, 1951 to 1957"), id = fact("role", "Kiln keeper", { validFrom: "1951", validTo: "1957" }, [paper("a.txt", "Kiln keeper, 1950 to 1957"), held]);
  holdPaper(home, held.id);
  expect(shown(id)).toMatchObject({ from: "1950", to: "1957" });
});

it("a level that only a held paper gives is said by no answer, and one the owner said yes to stays", () => {
  const held = paper("b.txt", "Ropework, expert"), id = fact("skill", "Ropework", { fluencyTier: "architect" }, [paper("a.txt", "Ropework at the quay"), held]);
  const levels = () => read((db) => [prove(db, "Ropework"), listFacts(db, { one: id }).items[0]].map((one) => (one as { level: string | null }).level));
  expect(levels()).toEqual(["expert", "expert"]);
  holdPaper(home, held.id);
  expect(levels()).toEqual([null, null]);
  // Nobody says that there is none.
  const says = () => read((db) => [listFacts(db, { one: id }).items[0]!.levelNotShown, themes(db)[0]!.levelNotShown, levelsNotShown(db)]);
  expect(says()).toEqual([true, true, 1]);
  releasePaper(home, held.id);
  sayYesToFact(home, id, at);
  holdPaper(home, held.id);
  expect(levels()).toEqual(["expert", "expert"]);
  expect(says()).toEqual([undefined, undefined, 0]);
});

it("a yes takes nothing away that it could not show, and writes what its card says", () => {
  const held = paper("b.txt", "Kiln keeper, March 1951 to August 1957: Kept the kilns warm"), id = fact("project", "Kiln keeper", FILED, [paper("a.txt", "Kiln keeper"), held]);
  holdPaper(home, held.id);
  accept(home, [waits({ ...ROLE, kind: "project", from: "1950" } as Change, paper("c.txt", "Kiln keeper from 1950"))], at);
  const filed = read((db) => db.prepare("SELECT valid_from, valid_to, summary, confirmation_state FROM career_nodes WHERE id = ?").get(id));
  expect(filed).toEqual({ valid_from: "1950", valid_to: "1957-08", summary: "Kept the kilns warm", confirmation_state: "owner_confirmed" });
  expect(shown(id)).toMatchObject({ from: "1950", to: null, summary: null });
  releasePaper(home, held.id);
  expect(shown(id)).toMatchObject({ from: "1950", to: "1957-08", summary: "Kept the kilns warm" });
});

it("a search by meaning follows a hold at once, before the next sync and after it", async () => {
  const held = paper("b.txt", "Kiln keeper: the quibblewax one"), id = fact("role", "Kiln keeper", { summary: "The quibblewax one" }, [paper("a.txt", "Kiln keeper"), held]);
  write(home, (db) => void db.prepare("INSERT INTO find_index (text, link, kind) VALUES ('Kiln keeper The quibblewax one', ?, 'fact')").run(`sosia:fact/${id}`));
  const notes = new Map<string, string>();
  const meaning = {
    address: "http://127.0.0.1:1", check: async () => undefined, forget: async (links: string[]) => { for (const link of links) notes.delete(link); return { forgotten: links.length }; },
    save: async (pieces: Array<{ link: string; text: string }>) => { for (const { link, text } of pieces) notes.set(link, text); return { saved: pieces.length }; },
    lookup: async (query: string) => ({ meaning: { on: true }, hits: [...notes].filter(([, text]) => text.includes(query)).map(([link]) => ({ link, writer: { name: "sosia", kind: "program" }, match_type: "meaning" })) }),
  } as unknown as MeaningClient;
  const ask = async (query: string): Promise<string[]> => {
    const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
    try { return (await search(db, query, { meaning, home })).hits.filter((hit) => hit.kind === "fact" && hit.found === "meaning").map((hit) => hit.link); } finally { db.close(); }
  };
  const sync = async (): Promise<void> => { const db = new DatabaseSync(twinDbPath(home), { readOnly: true }); try { await syncMeaning(db, home, meaning); } finally { db.close(); } };
  await sync();
  expect(await ask("quibblewa")).toEqual([`sosia:fact/${id}`]);
  holdPaper(home, held.id);
  expect(await ask("quibblewa")).toEqual([]);
  await sync();
  expect(await ask("quibblewa")).toEqual([]);
  expect(await ask("eeper")).toEqual([`sosia:fact/${id}`]);
});

it("the order of a search says nothing of the words that are not shown, and is the same as ever where all are", () => {
  const orders = ["Ferry ferry ferry ferry", "Long words about everything there is beside the boats at the far quay in the winter of that year"].map((summary, i) => {
    home = twin(`order-${i}`);
    const held = paper("b.txt", `Ferry ledger: ${summary}`);
    const ids = [fact("project", "Ferry ledger", { summary }, [paper("a.txt", "Ferry ledger"), held]), fact("project", "Ferry crew", { summary: "Kept the boats running through all of that long winter" }, [paper("c.txt", "Ferry crew")]), fact("project", "The old ferry", { summary: "Painted it in one long week with many hands" }, [paper("d.txt", "The old ferry")])];
    for (let n = 0; n < 40; n += 1) fact("project", `Other thing ${n}`, { summary: "Nothing to do with it" }, [paper(`o${n}.txt`, `Other thing ${n}`)]);
    write(home, (db) => { db.exec("DELETE FROM find_index"); db.exec("INSERT INTO find_index (text, link, kind) SELECT name || ' ' || COALESCE(summary, ''), 'sosia:fact/' || id, 'fact' FROM career_nodes"); });
    const order = () => read((db) => find(db, "ferry", { kind: "fact" }).map((hit) => ids.indexOf(factOf(hit.link))));
    const before = order();
    holdPaper(home, held.id);
    return { before, now: order() };
  });
  expect(orders[0]!.before).not.toEqual(orders[1]!.before);
  expect(orders[0]!.now).toEqual(orders[1]!.now);
  // "Ferry ledger" alone is the shortest text with the word.
  expect(orders[0]!.now[0]).toBe(0);
});

it("the key of a card's line is the same whatever the held paper says", () => {
  const keys = ["Zorvani Guild", "Quibble Board"].map((issuer, i) => {
    home = twin(`key-${i}`);
    const change: Change = { do: "fact", kind: "certification", name: "Safe mooring" }, open = paper("a.txt", "Safe mooring"), held = paper("b.txt", "Safe mooring of a guild");
    waits(change, open);
    suggest(home, { change: { ...change, issuer } as Change, passage: held.text, source: `${held.link}#line=1` }, at);
    const key = () => read((db) => careerCards(db, { limit: 9 }).cards.flatMap((card) => card.lines).map((line) => line.key));
    const before = key();
    holdPaper(home, held.id);
    return { before, now: key() };
  });
  expect(keys[0]!.before).not.toEqual(keys[1]!.before);
  expect(keys[0]!.now).toHaveLength(1);
  expect(keys[0]!.now).toEqual(keys[1]!.now);
});

it("a level word about a job, a firm or a degree gives no skill its level; one right beside its name does", () => {
  const held = paper("b.txt", "Nobody there is better at it than Marlo"), lines: Array<[string, string, string | null]> = [
    ["Kubernetes", "Solutions architect at Gullwing Ferries: Kubernetes, Terraform", null],
    ["Jira", "Scrum master, ran the board in Jira", null],
    ["Statistics", "Master of Science, Harbour School: Statistics", null],
    ["Ropework", "Skills: Knots (basic), Ropework (expert)", "architect"],
  ];
  const ids = lines.map(([name, line]) => {
    const id = fact("skill", name, { fluencyTier: "architect" }, [paper(`${name}.txt`, line)]);
    // The pass over the held paper wrote the fact in the same go.
    attach(id, held, LATER);
    write(home, (db) => void db.prepare("UPDATE career_nodes SET updated_at = ? WHERE id = ?").run(LATER.now, id));
    return id;
  });
  holdPaper(home, held.id);
  expect(ids.map((id) => shown(id).level)).toEqual(lines.map(([, , level]) => level));
});

it("a summary with a name or a number of the held paper came from there, whenever it was written", () => {
  const summary = "Led the billing migration for Zorvani Group, replacing a legacy platform and cutting hosting costs by 37 percent";
  const held = paper("call.txt", "And we got Zorvani off the old stack with the billing move, 37% cheaper in the end"), other = paper("note.txt", "We spoke about Ropework and the weather");
  const make = (name: string, text: string, one: Paper, written: string) => {
    const id = fact(name === "Ropework" ? "skill" : "project", name, { summary: text }, [paper(`${name}.txt`, `${name} at Gullwing Ferries`)]);
    attach(id, one, LATER);
    write(home, (db) => void db.prepare("UPDATE career_nodes SET updated_at = ? WHERE id = ?").run(written, id));
    return id;
  };
  const again = "2026-09-01T10:00:00.000Z", ids = [make("Billing move", summary, held, again), make("Ropework", "Used Ropework daily", other, again), make("Berth planner", "Replaced the paper lists", held, LATER.now), make("Tide table", "Replaced the paper lists", held, again)];
  holdPaper(home, held.id);
  holdPaper(home, other.id);
  expect(ids.map((id) => shown(id).summary)).toEqual([null, "Used Ropework daily", null, "Replaced the paper lists"]);
});

describe("an open line with the words of a held paper", () => {
  const LINE = "Kiln keeper, Zorvani Pottery, March 1951 to August 1957", REST = Array.from({ length: 12 }, (_, i) => `Kept oven ${i} of the yard warm through the winter of the long frost`).join("\n");
  const JAN = "2026-01-05T10:00:00.000Z", MAY = "2026-05-05T10:00:00.000Z";
  const put = (name: string, text: string, now: string): Paper => ({ ...addDocument(home, { name, text }, { now }), text: LINE });
  /** The role stands on both papers; the other one is held. Whether its years and the open line show. */
  const look = (open: Paper, held: Paper, read_ = LATER) => {
    const id = fact("role", "Kiln keeper", { validFrom: "1951-03", validTo: "1957-08" }, []);
    attach(id, held, read_);
    attach(id, open, read_);
    // The fact came in with both readings, so only the lines can tell who says its years.
    write(home, (db) => void db.prepare("UPDATE career_nodes SET created_at = ?, updated_at = ? WHERE id = ?").run(read_.now, read_.now, id));
    holdPaper(home, held.id);
    const { from } = shown(id), passages = read((db) => listEvidence(db, { fact: `sosia:fact/${id}` }).items.map((one) => one.says)).filter(Boolean);
    return [from, passages.length];
  };
  const version = (more: string) => `${LINE}\n${REST}\n${more}`;
  it.each([["the older version is held", MAY, JAN], ["the newer version is held", JAN, MAY]])("%s: the other says it itself", (_what, open, held) => {
    expect(look(put("resume-a.txt", version("One more line"), open), put("resume-b.txt", version("And another end"), held))).toEqual(["1951-03", 1]);
  });
  it("a note that was there before the held paper cannot quote it", () => {
    expect(look(put("note.txt", `For the record: ${LINE}`, JAN), put("letter.txt", `${LINE}\nKept away.`, MAY))).toEqual(["1951-03", 1]);
  });
  it.each([["a later note", MAY], ["a note of the same day's load", JAN]])("%s may quote it, and waits with it", (_what, when) => {
    expect(look(put("note.txt", `For the record: ${LINE}`, when), put("letter.txt", `${LINE}\nKept away.`, JAN))).toEqual([null, 0]);
  });
  it("words that do not stand in their own paper are as old as their reading", () => {
    expect(look({ ...put("note.txt", "Something else altogether", JAN), text: LINE }, put("letter.txt", `${LINE}\nKept away.`, MAY))).toEqual([null, 0]);
  });
  it("is asked again when a paper is held, also of what was held for it by an older Sosia", () => {
    const open = put("resume-a.txt", version("One more line"), MAY), held = put("resume-b.txt", version("And another end"), JAN);
    look(open, held);
    write(home, (db) => void db.prepare("INSERT INTO held_evidence (evidence_id, recording_id, reason, source) SELECT id, NULL, 'it quotes a held paper', ? FROM career_evidence WHERE source LIKE ?").run(held.link, `${open.link}#%`));
    holdPaper(home, paper("else.txt", "Nothing to do with it").id);
    expect(read((db) => db.prepare("SELECT COUNT(*) AS n FROM held_evidence WHERE reason = 'it quotes a held paper'").get())).toEqual({ n: 0 });
  });
});
