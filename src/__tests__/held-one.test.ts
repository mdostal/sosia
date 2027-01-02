// "Are these one?" (same-name.ts): one loses nothing and says beforehand what it gets and leaves out, a no to both can be
// taken back in either order, and two employers the owner said are two are counted as two. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { forget } from "../forget.ts";
import { addCareerEvidence, type CareerNodeKind, linkCareerNodes, saveCareerFacet, severalEmployers, upsertCareerNode, upsertSkillVersion } from "../graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { addNeighbour, openNeighbours } from "../neighbours.ts";
import { listFacts } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, sayYesToFact, suggest, takeBack, write, type Change } from "../record.ts";
import { answerSameName, sameNames, takeBackSameName } from "../same-name.ts";
import { skillsFor } from "../skills.ts";
import { find, prove } from "../twin.ts";
import { read, waiting } from "./interview-fixture.ts";

const NOW = "2026-07-01T10:00:00.000Z", LATER = "2026-08-01T10:00:00.000Z", at = { now: NOW }, later = { now: LATER };
/** Only the paper that was held says this word. */
const WORD = "quartzfinch77";

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-one-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Juno Pell"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const paper = (name: string, text: string): { id: number; doc: string; link: string } => {
  const { id, link } = addDocument(home, { name, text }, at);
  return { id, doc: link, link: `${link}#line=1` };
};
const plant = (source: string, kind: CareerNodeKind, name: string, extra: Record<string, unknown> = {}): number =>
  write(home, (db) => {
    const node = upsertCareerNode({ kind, name, confirmationState: "inferred", ...extra }, { db, now: NOW });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source, passage: `${name}, on that page` }, { db, now: NOW });
    db.exec("DELETE FROM find_index");
    indexFacts(db);
    return node.id;
  });
const row = (id: number): Record<string, unknown> => read(home, (db) => ({ ...(db.prepare("SELECT * FROM career_nodes WHERE id = ?").get(id) as Record<string, unknown>) }));
const attributes = (id: number): Record<string, unknown> => JSON.parse(String(row(id).attributes)) as Record<string, unknown>;
/** Every row but those of the search index's own tables, of the counters, and of joins, which keep that one was undone. */
const dump = (): unknown => read(home, (db) => (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'find_index_%' AND name NOT IN ('sqlite_sequence', 'undone', 'joins') ORDER BY name").all() as Array<{ name: string }>).map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all().map((one) => JSON.stringify(one)).sort()]));

/** Everything a fact can say of itself, as the held paper says it. */
const ALL = {
  summary: `${WORD} summary`, fluencyTier: "architect", lastPracticedAt: "2025-03", confidence: 0.7, evidenceRefs: [`${WORD} page 3`],
  attributes: { issuer: `${WORD} Board`, credentialId: `${WORD}-9`, url: `https://example.org/${WORD}`, since: "2011", sinceOwn: true, sinceWords: "2011, when the kiln came", kilnSize: 2, tools: ["rake", "scoop"], oven: { fuel: "oak" } },
};
/** The same things, said differently of the fact the owner said yes to. */
const MINE = { summary: "My own summary", last_practiced_at: "2026-01", confidence: 0.2, evidence_refs: '["my page"]', attributes: JSON.stringify({ issuer: "My Board", credentialId: "M-1", url: "https://example.org/mine", since: "2015", sinceOwn: true, sinceWords: "since 2015", kilnSize: 9, tools: ["tongs"], oven: { fuel: "gas" } }) };
const TOLD = [
  ["summary", `${WORD} summary`], ["level", "expert"], ["last_practiced_at", "2025-03"], ["confidence", "0.7"], ["evidence_refs", `${WORD} page 3`],
  ["issuer", `${WORD} Board`], ["credentialId", `${WORD}-9`], ["url", `https://example.org/${WORD}`], ["since", "2011, when the kiln came"], ["kilnSize", "2"], ["tools", "rake, scoop"], ["oven", "fuel: oak"],
].map(([what, value]) => ({ what, value }));
/** What the kept one says of the same, in the order of TOLD. */
const YOURS = ["My own summary", "entry", "2026-01", "0.2", "my page", "My Board", "M-1", "https://example.org/mine", "since 2015", "9", "tongs", "fuel: gas"];
const KINDS: Array<[CareerNodeKind, string, Partial<Extract<Change, { do: "fact" }>>]> = [
  ["skill", "Ash Glazing", {}], ["methodology", "Slow Firing", {}], ["concept", "Heat Work", {}], ["domain", "Kiln History", {}], ["client", "Marsh Pottery", {}], ["employer", "Quill Kilns", {}],
  ["project", "Long Shelf", { from: "2020-01" }], ["role", "Night Stoker", { from: "2020-01" }], ["certification", "Harbour Safety", {}],
];
const sorted = (told: ReadonlyArray<{ what?: string; value?: string }>) => [...told].sort((a, b) => a.what!.localeCompare(b.what!));

/** A held fact that says everything, a yes to its name from a free paper, and then the held paper let go. */
const pairOf = (kind: CareerNodeKind, name: string, more: Partial<Extract<Change, { do: "fact" }>> = {}, held: Record<string, unknown> = ALL) => {
  const secret = paper("held.txt", `${name}, on that page with ${WORD}`), free = paper("free.txt", `${name}, as anybody may read`), other = plant(secret.link, kind, name, { ...held, ...(more.from ? { validFrom: more.from } : {}) });
  holdPaper(home, secret.id);
  expect(suggest(home, { source: free.link, change: { do: "fact", kind, name, ...more } as Change, passage: name }, at)).toBe("added");
  const id = waiting(home).at(-1)!.id, own = Number(accept(home, [id], at)[0]!.link.split("/").at(-1));
  expect(own).not.toBe(other);
  releasePaper(home, secret.id);
  return { secret, id, own, other };
};
const asked = () => read(home, sameNames);

describe.each(KINDS)("one, for a %s", (kind, name, more) => {
  it("fills what the kept one lacks, says so before, and undo is exact", () => {
    const { own, other } = pairOf(kind, name, more), before = dump(), theirs = row(other);
    const [pair] = asked();
    expect(sorted(pair!.takes)).toEqual(sorted(TOLD));
    expect(pair!.differs).toEqual([]);
    const { join } = answerSameName(home, own, other, true, later);
    for (const column of ["summary", "fluency_tier", "last_practiced_at", "confidence", "evidence_refs"]) expect(row(own)[column], column).toEqual(theirs[column]);
    expect(attributes(own)).toMatchObject(ALL.attributes);
    // What a join keeps of itself has none of the words.
    expect(JSON.stringify(read(home, (db) => db.prepare("SELECT moved FROM joins").all()))).not.toMatch(/quartzfinch|kiln|issuer|oak/i);
    takeBackSameName(home, { join: join! }, later);
    expect(dump()).toEqual(before);
  });

  it("keeps its own where both say something, and shows the other value before", () => {
    const { own, other } = pairOf(kind, name, more);
    write(home, (db) => {
      for (const [column, value] of Object.entries(MINE)) db.prepare(`UPDATE career_nodes SET ${column} = ? WHERE id = ?`).run(value, own);
      db.prepare("UPDATE career_nodes SET fluency_tier = 'exposure' WHERE id = ?").run(own);
      db.exec("DELETE FROM find_index");
      indexFacts(db);
    });
    const before = dump(), [pair] = asked();
    expect(pair!.takes).toEqual([]);
    expect(sorted(pair!.differs)).toEqual(sorted(TOLD.map((one, i) => ({ ...one, yours: YOURS[i]! }))));
    const { join } = answerSameName(home, own, other, true, later);
    expect(row(own)).toMatchObject({ ...MINE, fluency_tier: "exposure" });
    takeBackSameName(home, { join: join! }, later);
    expect(dump()).toEqual(before);
  });
});

it("the level comes without a yes to it: shown to the owner as not confirmed, and to nobody else", () => {
  const { own, other } = pairOf("skill", "Ash Glazing");
  answerSameName(home, own, other, true, later);
  const store = openNeighbours(home), { neighbour } = addNeighbour(store, { name: "Reader", reads: ["skills"] });
  store.close();
  expect(read(home, (db) => prove(db, "Ash Glazing"))).toMatchObject({ confirmed: true, level: null, levelNotConfirmed: "expert" });
  expect(read(home, (db) => listFacts(db, {})).items.filter((one) => !one.withdrawn)).toMatchObject([{ name: "Ash Glazing", level: null, levelNotConfirmed: "expert", summary: `${WORD} summary` }]);
  const told = JSON.stringify(skillsFor(home, neighbour, {}));
  expect(told).toContain("Ash Glazing");
  expect(told).not.toMatch(/expert|levelNotConfirmed/);
  // The owner's yes to a level ends it.
  const more = paper("more.txt", "Ash Glazing at entry level");
  suggest(home, { source: more.link, change: { do: "level", kind: "skill", name: "Ash Glazing", level: "entry" }, passage: "Ash Glazing" }, at);
  accept(home, [waiting(home).at(-1)!.id], later);
  const now = read(home, (db) => prove(db, "Ash Glazing"));
  expect(now).toMatchObject({ level: "entry" });
  expect(now).not.toHaveProperty("levelNotConfirmed");
});

it("sides of it and versions are filled too, and what they say differently is shown before", () => {
  const { own, other, secret } = pairOf("skill", "Ash Glazing", {}, {});
  write(home, (db) => {
    for (const [facet, mine, theirs] of [["scale", "Two kilns", "Nine kilns"], ["stack", null, "Oak ash"], ["outcomes", "Less waste", "Less waste"]] as const) {
      if (mine) saveCareerFacet({ nodeId: own, facet, value: mine, status: "answered", source: `sosia:fact/${own}` }, { db, now: NOW });
      saveCareerFacet({ nodeId: other, facet, value: theirs, status: "answered", source: secret.link }, { db, now: NOW });
    }
    for (const [skillId, version, more] of [[own, "2", { start: "2020" }], [other, "2", { start: "2018", end: "2022", note: "wood fired" }], [other, "3", { start: "2023" }]] as const) {
      const { id } = upsertSkillVersion({ skillId, version, ...more }, { db, now: NOW });
      addCareerEvidence({ versionId: id }, { sourceKind: "document", source: secret.link, passage: version }, { db, now: NOW });
    }
  });
  const before = dump(), [pair] = asked();
  expect(pair!.differs).toEqual([{ what: "version start", value: "2: 2018", yours: expect.stringMatching(/^2: /) }, { what: "scale", value: "Nine kilns", yours: expect.any(String) }]);
  expect(pair!.takes).toEqual([{ what: "version end", value: "2: 2022" }, { what: "version note", value: "2: wood fired" }]);
  const { join } = answerSameName(home, own, other, true, later);
  const has = read(home, (db) => [db.prepare("SELECT facet, value FROM career_facets WHERE node_id = ? ORDER BY facet").all(own), db.prepare("SELECT version, start, \"end\", note FROM career_skill_versions WHERE skill_id = ? ORDER BY version").all(own)].map((list) => list.map((one) => Object.values(one))));
  expect(has).toEqual([[["outcomes", "Less waste"], ["scale", "Two kilns"], ["stack", "Oak ash"]], [["2", "2020", "2022", "wood fired"], ["3", "2023", null, null]]]);
  takeBackSameName(home, { join: join! }, later);
  expect(dump()).toEqual(before);
});

it("forgetting the other one's source takes what it filled, and leaves what the owner wrote since", () => {
  const { own, other, secret } = pairOf("skill", "Ash Glazing");
  answerSameName(home, own, other, true, later);
  write(home, (db) => db.prepare("UPDATE career_nodes SET last_practiced_at = '2026-05' WHERE id = ?").run(own));
  expect(read(home, (db) => find(db, WORD))).not.toEqual([]);
  forget(home, secret.doc);
  expect(row(own)).toMatchObject({ name: "Ash Glazing", summary: null, fluency_tier: null, confidence: null, evidence_refs: "[]", attributes: '{"ownerSaw":[]}', last_practiced_at: "2026-05" });
  expect(JSON.stringify(dump())).not.toContain(WORD);
  expect(read(home, (db) => find(db, WORD))).toEqual([]);
});

describe("a name the owner said no to", () => {
  const setUp = (kind: CareerNodeKind = "skill", name = "Ash Glazing") => {
    const secret = paper("held.txt", `${name}, on that page`), free = paper("free.txt", `${name}, as anybody may read`), other = plant(secret.link, kind, name);
    holdPaper(home, secret.id);
    suggest(home, { source: free.link, change: { do: "evidence", kind, name, stance: "denies" } as Change, passage: name }, at);
    const id = waiting(home).at(-1)!.id, first = (): number => Number(accept(home, [id], at)[0]!.link.split("/").at(-1));
    return { secret, id, other, first };
  };

  it.each(["skill", "domain", "project"] as const)("takes the second no back by itself, and the question waits again (%s)", (kind) => {
    const { secret, other, first } = setUp(kind), own = first();
    releasePaper(home, secret.id);
    const before = dump(), question = asked();
    expect(question).toMatchObject([{ denied: true, takes: [], differs: [] }]);
    expect(answerSameName(home, own, other, true, later)).toEqual({});
    expect(row(other).invalidated_at).toBe(LATER);
    expect(asked()).toEqual([]);
    takeBackSameName(home, { own, other });
    expect(dump()).toEqual(before);
    expect(asked()).toEqual(question);
  });

  it("and then yes to the fact that came back: one is not offered and refused, two is kept", () => {
    const { secret, other, first } = setUp(), own = first();
    releasePaper(home, secret.id);
    expect(asked()).toMatchObject([{ denied: true, onlyTwo: false }]);
    sayYesToFact(home, other);
    expect(asked()).toMatchObject([{ denied: true, onlyTwo: true }]);
    const before = dump();
    expect(() => answerSameName(home, own, other, true, later)).toThrow("You said no to one of these and yes to the other, so they stay two");
    expect(dump()).toEqual(before);
    answerSameName(home, own, other, false, later);
    expect(asked()).toEqual([]);
  });

  it("taking back the first no takes the second one back too: everything stands as before", () => {
    const { secret, id, other, first } = setUp();
    releasePaper(home, secret.id);
    const before = dump();
    holdPaper(home, secret.id);
    const own = first();
    releasePaper(home, secret.id);
    answerSameName(home, own, other, true, later);
    takeBack(home, id);
    expect(row(other).invalidated_at).toBeNull();
    const clean = (all: unknown) => (all as Array<[string, string[]]>).filter(([name]) => name !== "paper_holds");
    expect(clean(dump())).toEqual(clean(before));
  });

  it("second no first, then the first no", () => {
    const { secret, id, other, first } = setUp();
    releasePaper(home, secret.id);
    const before = dump();
    holdPaper(home, secret.id);
    const own = first();
    releasePaper(home, secret.id);
    answerSameName(home, own, other, true, later);
    takeBackSameName(home, { own, other });
    takeBack(home, id);
    const clean = (all: unknown) => (all as Array<[string, string[]]>).filter(([name]) => name !== "paper_holds");
    expect(clean(dump())).toEqual(clean(before));
  });
});

it("two employers the owner said are two count as two, and as one until then", () => {
  const { own, other, secret } = pairOf("employer", "Quill Kilns", {}, {});
  const role = plant(secret.link, "role", "Night Stoker", { validFrom: "2020-01" });
  write(home, (db) => {
    for (const toId of [own, other]) {
      const edge = linkCareerNodes({ fromId: role, toId, relation: "role_at", confirmationState: "owner_confirmed" }, { db, now: NOW });
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: secret.link, passage: "Night Stoker at Quill Kilns", ownerConfirmed: true }, { db, now: NOW });
    }
  });
  const several = () => read(home, (db: DatabaseSync) => severalEmployers(db)(role));
  expect(several()).toBe(false);
  answerSameName(home, own, other, false, at);
  expect(several()).toBe(true);
  takeBackSameName(home, { own, other });
  expect(several()).toBe(false);
});

it("two jobs of one name are not put together once their employers are two", () => {
  const secret = paper("held.txt", `Night Stoker at Quill Kilns, with ${WORD}`), free = paper("free.txt", "Night Stoker at Quill Kilns from 2020");
  const firm = plant(secret.link, "employer", "Quill Kilns"), job = plant(secret.link, "role", "Night Stoker", { validFrom: "2020-01" });
  write(home, (db) => {
    const edge = linkCareerNodes({ fromId: job, toId: firm, relation: "role_at" }, { db, now: NOW });
    addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: secret.link, passage: "Night Stoker at Quill Kilns" }, { db, now: NOW });
  });
  holdPaper(home, secret.id);
  suggest(home, { source: free.link, change: { do: "fact", kind: "role", name: "Night Stoker", employer: "Quill Kilns", from: "2020-01" } as Change, passage: "Night Stoker at Quill Kilns" }, at);
  accept(home, [waiting(home).at(-1)!.id], at);
  releasePaper(home, secret.id);
  const [firms, jobs] = asked();
  expect([firms!.kind, jobs!.kind]).toEqual(["employer", "role"]);
  answerSameName(home, firms!.own.id, firms!.other.id, false, at);
  expect(() => answerSameName(home, jobs!.own.id, jobs!.other.id, true, later)).toThrow(/employer/);
  takeBackSameName(home, { own: firms!.own.id, other: firms!.other.id });
  expect(answerSameName(home, jobs!.own.id, jobs!.other.id, true, later).join).toBeGreaterThan(0);
});
