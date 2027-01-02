// Where a skill was used, as spans (rt-48). Every person, firm, paper and product here is made up; every test makes its own twin.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { CAREER_PAPERS, makeDemo } from "../demo.ts";
import { addCareerEvidence, invalidateCareerNode, linkCareerNodes, upsertCareerNode, type CareerEdgeRelation, type CareerNodeKind } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { openSource } from "../owner.ts";
import { addDocument, addTranscript, holdRecording, noteProgram, releaseRecording, write } from "../record.ts";
import { type Span, spans, waitingSpans } from "../spans.ts";
import { edgesShown, statesFor } from "../state.ts";
import { makeLoad } from "./career-load.ts";
import { putTie, putTies } from "./tie-rows.ts";
import { atRest } from "./at-rest.ts";

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW };
let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-spans-"));
  home = path.join(root, "twin");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const twin = (): void => { const db = createTwin(twinDbPath(home), "own"); try { setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"])); } finally { db.close(); } };
const read = <T>(work: (db: DatabaseSync) => T, from = home): T => { const db = openTwin(from); try { return work(db); } finally { db.close(); } };
const all = () => read((db) => ({ ...spans(db), waiting: waitingSpans(db) }));

interface Years { from?: string; to?: string; start?: string; end?: string }
const fact = (db: DatabaseSync, kind: CareerNodeKind, name: string, { from, to, start, end }: Years = {}, key?: string): number =>
  upsertCareerNode({ kind, name, ...(from ? { validFrom: from } : {}), ...(to ? { validTo: to } : {}), attributes: { ...(start ? { start } : {}), ...(end ? { end } : {}) }, ...(key ? { identityKey: key } : {}) }, { db, ...at }).id;
const edge = (db: DatabaseSync, fromId: number, toId: number, relation: CareerEdgeRelation, yes = false): number => linkCareerNodes({ fromId, toId, relation, ...(yes ? { confirmationState: "owner_confirmed" as const } : {}) }, { db, ...at }).id;
const rests = (db: DatabaseSync, on: number, source: string, stance: "denies" | null = null): number => addCareerEvidence({ edgeId: on }, { sourceKind: "document", source, passage: `From ${source}`, stance }, { db, ...at }).id;
const short = ({ viaName, from, to, end, draw }: Span) => [viaName, from, to, end, draw];
const talk = (name = "night-book.txt"): { id: number; source: string } => {
  const { id } = addTranscript(home, { name, text: "Marlo Quill: I ran the night book on Ledgerline.", date: "2026-01-02" }, at) as { id: number };
  return { id, source: `sosia:recording/${id}#turn=0` };
};
const LEDGERLINE = { kind: "skill", name: "Ledgerline" } as const;

describe("the made-up career", () => {
  const tied = (yes: boolean): number[] => {
    makeDemo({ home, career: true });
    return write(home, (db) => {
      const id = (name: string) => (db.prepare("SELECT id FROM career_nodes WHERE name = ?").get(name) as { id: number }).id;
      return ["Systems developer", "Senior developer"].map((role) => edge(db, id(role), id("Ledgerline"), "uses_skill", yes));
    });
  };
  it("gives two filled spans for the owner's two ties", () => {
    tied(true);
    const { spans, undrawn, held } = all(), two = spans.filter((span) => ["Systems developer", "Senior developer"].includes(span.viaName));
    expect(two.map(short)).toEqual([["Systems developer", "2009-04", "2012-08", "known", "filled"], ["Senior developer", "2012-09", "2016-02", "known", "filled"]]);
    expect(two.map(({ state, fromGigradar, conflict, suggestion }) => ({ state, fromGigradar, conflict, suggestion }))).toEqual(Array(2).fill({ state: "yes", fromGigradar: false, conflict: false, suggestion: null }));
    expect([undrawn.filter((span) => span.skill === two[0]!.skill), held]).toEqual([[], 0]);
  });

  it("draws a stored waiting edge as an outline that waits", () => {
    const [first] = tied(false);
    expect(all().spans.find((span) => span.edge === first)).toMatchObject({ viaName: "Systems developer", state: "waits", draw: "outline", from: "2009-04", fromGigradar: false });
  });

  it("makes one span of a waiting tie that two papers state, with a paper that opens", () => {
    makeDemo({ home, career: true });
    const papers = CAREER_PAPERS.slice(0, 2).map((paper) => addDocument(home, paper, at).link);
    write(home, (db) => papers.forEach((paper) => putTie(db, `${paper}#line=6`, { ...LEDGERLINE, to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" } })));
    const { waiting, spans } = all();
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ viaName: "Systems developer", from: "2009-04", to: "2012-08", state: "waits", draw: "outline", sources: 2, edge: null, paper: `${papers[0]}#line=6` });
    expect(read((db) => openSource(db, waiting[0]!.paper!))).toMatchObject({ link: `${papers[0]}#line=6` });
    expect(spans.some((span) => span.skill === waiting[0]!.skill)).toBe(false);
  });
});

// One row per drawing rule: the design discussion's table "What it holds", and part 4 of the architect's review.
type Make = (db: DatabaseSync, skill: number) => void;
const uses = (db: DatabaseSync, work: number, skill: number, yes = false): number => edge(db, work, skill, "uses_skill", yes);
/** A firm with roles: `[title, years]`. */
const firm = (db: DatabaseSync, name: string, roles: Array<[string, Years]> = [], years: Years = {}): { id: number; roles: number[] } => {
  const id = fact(db, "employer", name, years);
  return { id, roles: roles.map(([title, dates], n) => { const role = fact(db, "role", title, dates, `${name}-${n}`); edge(db, role, id, "role_at"); return role; }) };
};
const RULES: Array<[string, Make, { drawn?: unknown[][]; undrawn?: unknown[][] }]> = [
  ["a dated project only: filled over its dates, no job outline", (db, skill) => {
    const { id } = firm(db, "Ember Works", [["Stoker", { from: "2009", to: "2012" }]]), project = fact(db, "project", "Night firing", { from: "2010-02", to: "2010-08" });
    edge(db, project, id, "part_of"); uses(db, project, skill);
  }, { drawn: [["Night firing", "2010-02", "2010-08", "known", "filled"]] }],
  ["a dated client: filled over its dates", (db, skill) => { edge(db, skill, fact(db, "client", "Reedbank Trust", { from: "2011", to: "2012" }), "practiced_in"); }, { drawn: [["Reedbank Trust", "2011", "2012", "known", "filled"]] }],
  ["a role: an outline over its own years", (db, skill) => { uses(db, firm(db, "Ember Works", [["Stoker", { from: "2009-04", to: "2012-08" }]]).roles[0]!, skill); }, { drawn: [["Stoker", "2009-04", "2012-08", "known", "outline"]] }],
  ["a role without years: not drawn, and never with its employer's", (db, skill) => { uses(db, firm(db, "Ember Works", [["Stoker", {}]], { from: "2009", to: "2016" }).roles[0]!, skill); }, { undrawn: [["Stoker", null, null, "unknown", "none"]] }],
  ["the employer: its roles that touch or overlap are one stay", (db, skill) => {
    uses(db, firm(db, "Ember Works", [["Foreman", { from: "2012-09", to: "2014" }], ["Stoker", { from: "2009-04", to: "2012-08" }], ["Buyer", { from: "2013", to: "2013" }]]).id, skill);
  }, { drawn: [["Ember Works", "2009-04", "2014", "known", "outline"]] }],
  ["the employer: a year is the whole year, so 2012 touches 2013", (db, skill) => { uses(db, firm(db, "Ember Works", [["Stoker", { from: "2009", to: "2012" }], ["Foreman", { from: "2013", to: "2014" }]]).id, skill); }, { drawn: [["Ember Works", "2009", "2014", "known", "outline"]] }],
  ["the employer with two stays, none named: listed, not drawn", (db, skill) => { uses(db, firm(db, "Ember Works", [["Stoker", { from: "2009", to: "2010" }], ["Foreman", { from: "2014", to: "2016" }]]).id, skill); }, { undrawn: [["Ember Works", null, null, "unknown", "none"]] }],
  ["the employer without a dated role: its own years", (db, skill) => { uses(db, firm(db, "Ember Works", [["Stoker", {}]], { from: "2009", to: "2016" }).id, skill); }, { drawn: [["Ember Works", "2009", "2016", "known", "outline"]] }],
  ["the employer: a role that still goes on keeps the stay open", (db, skill) => { uses(db, firm(db, "Ember Works", [["Stoker", { from: "2009", to: "2012" }], ["Foreman", { start: "Mar 2012", end: "Present" }]]).id, skill); }, { drawn: [["Ember Works", "2009", null, "ongoing", "outline"]] }],
  ["an undated project: some time in the one stay at its employer", (db, skill) => {
    const { id } = firm(db, "Ember Works", [["Stoker", { from: "2009", to: "2012" }]]), project = fact(db, "project", "Night firing");
    edge(db, project, id, "part_of"); uses(db, project, skill);
  }, { drawn: [["Night firing", "2009", "2012", "known", "outline_some"]] }],
  ["an undated client: some time in the one stay it was worked for at", (db, skill) => {
    const { id } = firm(db, "Ember Works", [["Stoker", { from: "2009", to: "2012" }]]), client = fact(db, "client", "Reedbank Trust");
    edge(db, client, id, "client_of"); edge(db, skill, client, "practiced_in");
  }, { drawn: [["Reedbank Trust", "2009", "2012", "known", "outline_some"]] }],
  ["an undated project at an employer with two stays: listed", (db, skill) => {
    const { id } = firm(db, "Ember Works", [["Stoker", { from: "2009", to: "2010" }], ["Foreman", { from: "2014", to: "2016" }]]), project = fact(db, "project", "Night firing");
    edge(db, project, id, "part_of"); uses(db, project, skill);
  }, { undrawn: [["Night firing", null, null, "unknown", "none"]] }],
  ["an undated project of a client: never the years of the client's other projects", (db, skill) => {
    const client = fact(db, "client", "Reedbank Trust"), project = fact(db, "project", "Night firing"), other = fact(db, "project", "Day firing", { from: "2011", to: "2012" });
    edge(db, project, client, "part_of"); edge(db, other, client, "part_of"); uses(db, project, skill);
  }, { undrawn: [["Night firing", null, null, "unknown", "none"]] }],
  ["a dated project and also the job: the outline and the project", (db, skill) => {
    const { id, roles } = firm(db, "Ember Works", [["Stoker", { from: "2009", to: "2012" }]]), project = fact(db, "project", "Night firing", { from: "2010-02", to: "2010-08" });
    edge(db, project, id, "part_of"); uses(db, roles[0]!, skill); uses(db, project, skill);
  }, { drawn: [["Stoker", "2009", "2012", "known", "outline"], ["Night firing", "2010-02", "2010-08", "known", "filled"]] }],
  ["two works: two spans, also when they touch", (db, skill) => { for (const role of firm(db, "Ember Works", [["Stoker", { from: "2009", to: "2010" }], ["Foreman", { from: "2010", to: "2012" }]]).roles) uses(db, role, skill); }, { drawn: [["Stoker", "2009", "2010", "known", "outline"], ["Foreman", "2010", "2012", "known", "outline"]] }],
  ["the source says it goes on: the end is ongoing", (db, skill) => { uses(db, fact(db, "role", "Stoker", { start: "Mar 2019", end: "Present" }), skill); }, { drawn: [["Stoker", "2019-03", null, "ongoing", "outline"]] }],
  ["no end on file: unknown, never ongoing", (db, skill) => { uses(db, fact(db, "role", "Stoker", { from: "2009" }), skill); }, { drawn: [["Stoker", "2009", null, "unknown", "outline"]] }],
  ["only an end: not drawn, and the end is kept to list it", (db, skill) => { uses(db, fact(db, "role", "Stoker", { to: "2011" }), skill); }, { undrawn: [["Stoker", null, "2011", "known", "none"]] }],
  ["a withdrawn work: out", (db, skill) => { const role = fact(db, "role", "Stoker", { from: "2009" }); uses(db, role, skill); invalidateCareerNode(role, {}, { db, ...at }); }, {}],
  ["a withdrawn skill: out", (db, skill) => { uses(db, fact(db, "role", "Stoker", { from: "2009" }), skill); invalidateCareerNode(skill, {}, { db, ...at }); }, {}],
  ["a withdrawn edge: out", (db, skill) => { db.prepare("UPDATE career_edges SET invalidated_at = ? WHERE id = ?").run(NOW, uses(db, fact(db, "role", "Stoker", { from: "2009" }), skill)); }, {}],
  ["an edge a source denies and none affirms: out", (db, skill) => { rests(db, uses(db, fact(db, "role", "Stoker", { from: "2009" }), skill), "cv.txt", "denies"); }, {}],
  ["a pair an older program wrote both ways: one span", (db, skill) => { const project = fact(db, "project", "Night firing", { from: "2010" }); uses(db, project, skill); edge(db, skill, project, "practiced_in"); }, { drawn: [["Night firing", "2010", null, "unknown", "filled"]] }],
  ["a certificate: a point on its own row, no span", (db, skill) => { edge(db, skill, fact(db, "certification", "Kiln Safety", { from: "2014" }), "evidenced_by"); }, {}],
  ["the employer a role only names, without an edge, gives its stay too", (db, skill) => {
    const { id } = firm(db, "Ember Works");
    upsertCareerNode({ kind: "role", name: "Stoker", validFrom: "2009", validTo: "2012", attributes: { suggestionEmployer: "Ember Works" } }, { db, ...at });
    uses(db, id, skill);
  }, { drawn: [["Ember Works", "2009", "2012", "known", "outline"]] }],
];
describe("the drawing rules", () => {
  it.each(RULES)("%s", (_rule, make, { drawn = [], undrawn = [] }) => {
    twin();
    write(home, (db) => make(db, fact(db, "skill", "Ledgerline")));
    const found = all();
    expect({ drawn: found.spans.map(short), undrawn: found.undrawn.map(short), held: found.held, waiting: found.waiting }).toEqual({ drawn, undrawn, held: 0, waiting: [] });
  });

  /** What waits about one work on file, with the years each source gives. */
  const said = (db: DatabaseSync, source: string, change: object) => db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, '', '[]', ?, ?)").run(source, JSON.stringify({ do: "fact", ...change }), createHash("sha256").update(source + JSON.stringify(change)).digest("hex"), NOW);
  it("uses the date on file when sources name another year, and says so; two months of one year are no conflict", () => {
    twin();
    write(home, (db) => {
      const skill = fact(db, "skill", "Ledgerline"), { id, roles } = firm(db, "Ember Works", [["Stoker", { from: "2009-04", to: "2012-08" }], ["Foreman", { from: "2012-09", to: "2015" }]]);
      for (const work of [id, ...roles]) uses(db, work, skill);
      said(db, "a.txt", { kind: "role", name: "Stoker", employer: "Ember Works", from: "2010", to: "2012-08" });
      said(db, "b.txt", { kind: "role", name: "Foreman", employer: "Ember Works", from: "2012-10" });
      // Another firm, and years after this stay: not about it.
      said(db, "c.txt", { kind: "role", name: "Foreman", employer: "Tidewell Yard", from: "2013" });
      said(db, "d.txt", { kind: "role", name: "Foreman", employer: "Ember Works", from: "2020" });
    });
    expect(all().spans.map((span) => [span.viaName, span.from, span.conflict])).toEqual([["Ember Works", "2009-04", true], ["Stoker", "2009-04", true], ["Foreman", "2012-09", false]]);
  });
  it("draws nothing when no year is on file and the sources differ, and says that they do; a held source says nothing", () => {
    twin();
    const { id, source } = talk();
    write(home, (db) => {
      uses(db, firm(db, "Ember Works", [["Stoker", {}]]).roles[0]!, fact(db, "skill", "Ledgerline"));
      said(db, "a.txt", { kind: "role", name: "Stoker", employer: "Ember Works", from: "2009" });
      said(db, source, { kind: "role", name: "Stoker", employer: "Ember Works", from: "2011" });
    });
    expect(all().undrawn).toMatchObject([{ from: null, draw: "none", conflict: true }]);
    holdRecording(home, id);
    expect(all().undrawn).toMatchObject([{ from: null, draw: "none", conflict: false }]);
  });
});

describe("what an edge rests on", () => {
  it("leaves a held edge out of every list and counts it, and gives it back when it is let go", () => {
    twin();
    const { id, source } = talk();
    write(home, (db) => { rests(db, uses(db, fact(db, "role", "Stoker", { from: "2009" }), fact(db, "skill", "Ledgerline")), source); });
    expect(all()).toMatchObject({ spans: [{ sources: 1, paper: expect.stringMatching(/^sosia:evidence\//) }], held: 0 });
    holdRecording(home, id);
    expect(all()).toEqual({ spans: [], undrawn: [], held: 1, waiting: [] });
    releaseRecording(home, id);
    expect(all()).toMatchObject({ spans: [{ sources: 1 }], held: 0 });
  });

  it("counts distinct free sources, not the owner's own yes, and opens the paper at its line", () => {
    twin();
    const { id, source } = talk();
    const paper = addDocument(home, { name: "resume.txt", text: "Stoker, Ember Works\nLedgerline" }, at).link, again = addDocument(home, { name: "resume (1).txt", text: "Stoker,   Ember Works\n\nLedgerline" }, at).link;
    holdRecording(home, id);
    write(home, (db) => {
      const on = uses(db, fact(db, "role", "Stoker", { from: "2009" }), fact(db, "skill", "Ledgerline"));
      for (const one of [source, "notes.txt", paper, `${paper}#line=2`, `${again}#line=3`, "sosia:suggestion/3"]) rests(db, on, one);
    });
    expect(all().spans).toMatchObject([{ sources: 2, paper: `${paper}#line=2` }]);
  });

  it("tells what GigRadar brought: it waits, unless a pass took it in", () => {
    const logged = (db: DatabaseSync, target: string, state = "active"): void => {
      const need = db.prepare("SELECT name, type FROM pragma_table_info('auto_passes') WHERE \"notnull\" = 1 AND dflt_value IS NULL").all() as Array<{ name: string; type: string }>;
      const pass = db.prepare(`INSERT INTO auto_passes (${need.map((row) => row.name).join(", ")}) VALUES (${need.map(() => "?").join(", ")})`).run(...need.map((row) => (row.type === "INTEGER" ? 0 : row.name === "level" ? "careful" : NOW))).lastInsertRowid;
      db.prepare("INSERT INTO auto_accepts (pass_id, line_kind, target, sources_count, accepted_at, state) VALUES (?, 'role', ?, 1, ?, ?)").run(pass, target, NOW, state);
    };
    twin();
    const { gig, taken, gigTaken, undone } = write(home, (db) => {
      const skill = fact(db, "skill", "Ledgerline");
      const [a, b, c, d] = ["Stoker", "Foreman", "Buyer", "Clerk"].map((name) => fact(db, "role", name, { from: "2009" }));
      const [gig, taken, gigTaken, undone] = [a!, b!, c!, d!].map((role) => uses(db, role, skill)) as [number, number, number, number];
      noteProgram(db, `sosia:edge/${gig}`, "gigradar");
      logged(db, `edge:${taken}`, "active");
      noteProgram(db, `sosia:edge/${gigTaken}`, "gigradar");
      logged(db, `edge:${gigTaken}`, "active");
      logged(db, `edge:${undone}`, "undone");
      return { gig, taken, gigTaken, undone };
    });
    const byEdge = new Map(all().spans.map((span) => [span.edge, span]));
    expect(byEdge.get(gig)).toMatchObject({ state: "waits", fromGigradar: true, draw: "outline" });
    expect(byEdge.get(taken)).toMatchObject({ state: "taken_in", fromGigradar: false, draw: "outline" });
    expect(byEdge.get(gigTaken)).toMatchObject({ state: "taken_in", fromGigradar: true, draw: "outline" });
    expect(byEdge.get(undone)).toMatchObject({ state: "waits", fromGigradar: false, draw: "outline" });
  });

  it("hides an edge whose skill or work node is held and does not leak a held node to waiting ties", () => {
    twin();
    const { id, source } = talk();
    write(home, (db) => {
      const skill = fact(db, "skill", "Ledgerline"), role = fact(db, "role", "Stoker", { from: "2009", to: "2012" });
      addCareerEvidence({ nodeId: role }, { sourceKind: "document", source, passage: "Stoker" }, { db, ...at });
      uses(db, role, skill);
      putTie(db, "cv.txt", { ...LEDGERLINE, to: { kind: "role", name: "Stoker" } });
    });
    holdRecording(home, id);
    const found = all();
    expect(found.spans).toEqual([]);
    expect(found.undrawn).toEqual([]);
    expect(found.held).toBe(1);
    // The free waiting tie still appears on its own, without leaking the held node's id or dates.
    expect(found.waiting).toMatchObject([{ viaName: "Stoker", from: null, to: null, draw: "none" }]);
    expect(found.waiting[0]!.work).toBeLessThan(0);
    releaseRecording(home, id);
    expect(all().held).toBe(0);
  });

  it("does not let a held employer's alias merge free waiting ties", () => {
    twin();
    const { id, source } = talk();
    write(home, (db) => {
      fact(db, "skill", "Ledgerline");
      const heldEmp = upsertCareerNode({ kind: "employer", name: "Secret Corp", attributes: { aliases: ["Ember Works"] } }, { db, ...at }).id;
      addCareerEvidence({ nodeId: heldEmp }, { sourceKind: "document", source, passage: "Secret Corp" }, { db, ...at });
      putTie(db, "a.txt", { ...LEDGERLINE, to: { kind: "role", name: "Stoker", employer: "Secret Corp", from: "2009" } });
      putTie(db, "b.txt", { ...LEDGERLINE, to: { kind: "role", name: "Stoker", employer: "Ember Works", from: "2009" } });
      putTie(db, "c.txt", { ...LEDGERLINE, to: { kind: "employer", name: "Secret Corp", from: "2009" } });
      putTie(db, "d.txt", { ...LEDGERLINE, to: { kind: "employer", name: "Ember Works", from: "2009" } });
    });
    holdRecording(home, id);
    const { waiting } = all();
    const roles = waiting.filter((span) => span.viaName === "Stoker");
    const employers = waiting.filter((span) => span.viaName !== "Stoker");
    expect(roles).toHaveLength(2);
    expect(roles.every((span) => span.sources === 1 && span.work < 0)).toBe(true);
    expect(employers).toHaveLength(2);
    expect(employers.every((span) => span.sources === 1 && span.work < 0)).toBe(true);
  });

  it("does not let a later withdrawn or held duplicate employer shadow a live employer", () => {
    // Subcase 1: later withdrawn duplicate
    twin();
    const liveWithdrawn = write(home, (db) => {
      const skill = fact(db, "skill", "Ledgerline");
      const live = fact(db, "employer", "Ember Works", { from: "2009", to: "2012" }, "employer:ember-live");
      const dup = fact(db, "employer", "Ember Works", {}, "employer:ember-withdrawn");
      invalidateCareerNode(dup, {}, { db, ...at });
      // Also a lone withdrawn employer whose alias must not pollute live/free names.
      const old = upsertCareerNode({ kind: "employer", name: "Old Foundry", attributes: { aliases: ["Tidewell Yard"] } }, { db, ...at }).id;
      invalidateCareerNode(old, {}, { db, ...at });
      upsertCareerNode({ kind: "role", name: "Stoker", validFrom: "2009", validTo: "2012", attributes: { suggestionEmployer: "Ember Works" } }, { db, ...at });
      putTie(db, "a.txt", { ...LEDGERLINE, to: { kind: "employer", name: "Ember Works" } });
      putTie(db, "b.txt", { ...LEDGERLINE, to: { kind: "employer", name: "Old Foundry" } });
      putTie(db, "c.txt", { ...LEDGERLINE, to: { kind: "employer", name: "Tidewell Yard", from: "2015" } });
      uses(db, live, skill);
      return live;
    });
    const afterWithdrawn = all();
    expect(afterWithdrawn.spans).toMatchObject([{ work: liveWithdrawn, viaName: "Ember Works", from: "2009", to: "2012" }]);
    expect(afterWithdrawn.waiting).toMatchObject([{ viaName: "Tidewell Yard", from: "2015", sources: 1 }]);
    expect(afterWithdrawn.spans[0]!.suggestion).not.toBeNull();

    // Subcase 2: later held duplicate
    fs.rmSync(home, { recursive: true, force: true });
    twin();
    const { id: recId, source } = talk();
    const liveHeld = write(home, (db) => {
      fact(db, "skill", "Ledgerline");
      const live = fact(db, "employer", "Ember Works", {}, "employer:ember-live");
      upsertCareerNode({ kind: "role", name: "Stoker", validFrom: "2009", validTo: "2012", attributes: { suggestionEmployer: "Ember Works" } }, { db, ...at });
      const dup = fact(db, "employer", "Ember Works", {}, "employer:ember-held");
      addCareerEvidence({ nodeId: dup }, { sourceKind: "document", source, passage: "Ember Works" }, { db, ...at });
      putTie(db, "a.txt", { ...LEDGERLINE, to: { kind: "employer", name: "Ember Works" } });
      return live;
    });
    holdRecording(home, recId);
    const afterHeld = all();
    expect(afterHeld.waiting).toMatchObject([{ work: liveHeld, viaName: "Ember Works", from: "2009", to: "2012", draw: "outline", sources: 1 }]);
  });
});

describe("what waits, by the stay it names (D82)", () => {
  /** "Stoker" at Ember Works, once for each start on file; ties from the starts given. */
  const waits = (stays: Years[], starts: Array<string | null>, employer: string | undefined = "Ember Works"): unknown[][] => {
    twin();
    write(home, (db) => {
      fact(db, "skill", "Ledgerline");
      firm(db, "Ember Works", stays.map((years) => ["Stoker", years]));
      starts.forEach((from, n) => putTie(db, `paper-${n}.txt`, { ...LEDGERLINE, to: { kind: "role", name: "Stoker", ...(employer ? { employer } : {}), ...(from ? { from } : {}) } }));
    });
    return all().waiting.map((span) => [span.from, span.to, span.draw, span.sources, span.work > 0]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  };
  const TWICE = [{ from: "2009", to: "2011" }, { from: "2014", to: "2016" }], ONE_EACH = [["2009", "2011", "outline", 1, true], ["2014", "2016", "outline", 1, true], [null, null, "none", 1, false]];
  it("gives three lines for a title held twice and ties from 2009, from 2014 and with no start", () => expect(waits(TWICE, ["2009", "2014", null])).toEqual(ONE_EACH));
  it("gives the same whatever came first, and without the employer named", () => expect(waits(TWICE, [null, "2014", "2009"], undefined)).toEqual(ONE_EACH));
  it("gives three lines also when neither stay is on file", () => expect(waits([], ["2009", "2014", null])).toEqual([["2009", null, "outline", 1, false], ["2014", null, "outline", 1, false], [null, null, "none", 1, false]]));
  it("gives three lines when the title is on file without years", () => expect(waits([{}], ["2009", "2014", null]).map((line) => line[0])).toEqual(["2009", "2014", null]));
  it("gives one line for one stay, a tie with no start and one from 2009", () => expect(waits([{ from: "2009", to: "2011" }], [null, "2009"])).toEqual([["2009", "2011", "outline", 2, true]]));
  it("gives one line for them when the stay is not on file", () => expect(waits([], [null, "2009", "2009-04"])).toEqual([["2009-04", null, "outline", 3, false]]));
  it("keeps a start that fits two exact ones apart from both", () => expect(waits([], ["2009-02", "2009-09", "2009"]).map((line) => line[0])).toEqual(["2009", "2009-02", "2009-09"]));
  it("puts a start inside the one stay's years there, and says that the years differ", () => {
    expect(waits([{ from: "2009", to: "2012" }], ["2010"])).toEqual([["2009", "2012", "outline", 1, true]]);
    expect(all().waiting[0]!.conflict).toBe(true);
  });
  it("keeps two employers with one title apart, and a tie that names neither", () => {
    twin();
    write(home, (db) => {
      for (const name of ["Ember Works", "Tidewell Yard"]) firm(db, name, [["Stoker", { from: "2009", to: "2010" }]]);
      for (const employer of ["Ember Works Ltd", "Tidewell Yard", undefined]) putTie(db, `${employer}.txt`, { ...LEDGERLINE, to: { kind: "role", name: "Stoker", ...(employer ? { employer } : {}) } });
    });
    expect(all().waiting.map((span) => [span.from, span.sources])).toEqual([["2009", 1], ["2009", 1], [null, 1]]);
  });
  it("does not merge cross-round ties with different starts on an undated role (D82)", () => {
    twin();
    write(home, (db) => {
      fact(db, "skill", "Ledgerline");
      firm(db, "Ember Works", [["Stoker", {}]]);
      // r0 (employer + from) vs r1 (no employer + different from)
      putTie(db, "a.txt", { ...LEDGERLINE, to: { kind: "role", name: "Stoker", employer: "Ember Works", from: "2009" } });
      putTie(db, "b.txt", { ...LEDGERLINE, to: { kind: "role", name: "Stoker", from: "2014" } });
    });
    const got = all().waiting.map((span) => [span.from, span.sources, span.work < 0, span.conflict]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(got).toEqual([["2009", 1, true, false], ["2014", 1, true, false]]);
  });
  it("does not merge cross-round ties with different employers on an employer-less role (D82)", () => {
    twin();
    write(home, (db) => {
      fact(db, "skill", "Ledgerline");
      fact(db, "role", "Stoker", { from: "2009", to: "2011" });
      // r0 (employer + from) vs r2 (different employer + no from)
      putTie(db, "a.txt", { ...LEDGERLINE, to: { kind: "role", name: "Stoker", employer: "Ember Works", from: "2009" } });
      putTie(db, "b.txt", { ...LEDGERLINE, to: { kind: "role", name: "Stoker", employer: "Tidewell Yard" } });
    });
    const got = all().waiting.map((span) => [span.from, span.draw, span.sources, span.work < 0]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(got).toEqual([["2009", "outline", 1, true], [null, "none", 1, true]]);
  });
  it("picks the stay at an employer by the start a tie names, and none without one", () => {
    twin();
    write(home, (db) => {
      firm(db, "Ember Works", [["Stoker", { from: "2009", to: "2010" }], ["Foreman", { from: "2014", to: "2016" }]]);
      putTie(db, "a.txt", { ...LEDGERLINE, to: { kind: "employer", name: "Ember Works", from: "2014" } });
      putTie(db, "b.txt", { ...LEDGERLINE, to: { kind: "employer", name: "Ember Works" } });
    });
    expect(all().waiting.map(short)).toEqual([["Ember Works", "2014", "2016", "known", "outline"], ["Ember Works", null, null, "unknown", "none"]]);
    expect(all().waiting.every((span) => span.work > 0)).toBe(true);
  });
  it("names what is not on file by its oldest suggestion, the skill the same in every span", () => {
    twin();
    const [first, second] = write(home, (db) => ["Stoker", "Foreman"].map((name) => putTie(db, `${name}.txt`, { ...LEDGERLINE, to: { kind: "role", name, from: "2009" } })));
    expect(all().waiting).toMatchObject([{ skill: -first!, work: -first!, via: `sosia:suggestion/${first}`, viaName: "Stoker", suggestion: first }, { skill: -first!, work: -second!, suggestion: second }]);
  });
  it("gives a pair that an edge says already to that edge, and one the owner took away to nobody", () => {
    twin();
    const { on, oldest } = write(home, (db) => {
      const role = fact(db, "role", "Stoker", { from: "2009" }), skill = fact(db, "skill", "Ledgerline"), gone = fact(db, "role", "Foreman", { from: "2010" });
      const on = uses(db, role, skill, true), oldest = putTie(db, "a.txt", { ...LEDGERLINE, to: { kind: "role", name: "Stoker" } });
      putTie(db, "b.txt", { ...LEDGERLINE, to: { kind: "role", name: "Stoker", from: "2009" } });
      putTie(db, "c.txt", { ...LEDGERLINE, to: { kind: "role", name: "Foreman" } });
      invalidateCareerNode(gone, {}, { db, ...at });
      return { on, oldest };
    });
    expect(all()).toMatchObject({ spans: [{ edge: on, suggestion: oldest, state: "yes" }], waiting: [] });
  });
  it("says nothing a held source says: no line, no name, no count", () => {
    twin();
    const held = talk(), gone = "sosia:recording/99999#turn=0";
    holdRecording(home, held.id);
    const free = addDocument(home, { name: "resume.txt", text: "Stoker\nLedgerline" }, at).link;
    write(home, (db) => {
      const to = { kind: "role", name: "Stoker", from: "2009" } as const;
      putTie(db, held.source, { ...LEDGERLINE, name: "Quillfeather", to });
      putTie(db, gone, { ...LEDGERLINE, name: "Quillfeather", to });
      // A row that a held and a free source say together: only the free one's own words speak.
      putTies(db, [{ source: held.source, tie: { ...LEDGERLINE, to: { ...to, name: "Quillfeather" } } }, { source: `${free}#line=2`, tie: { ...LEDGERLINE, to } }]);
    });
    const { waiting } = all();
    expect(waiting).toMatchObject([{ viaName: "Stoker", sources: 1, paper: `${free}#line=2` }]);
    expect(JSON.stringify(waiting)).not.toContain("Quillfeather");
    releaseRecording(home, held.id);
    expect(all().waiting).toHaveLength(2);
    expect(JSON.stringify(all().waiting)).toContain("Quillfeather");
  });
  it("ignores corrupt JSON in node attributes and suggestion sources without throwing", () => {
    twin();
    write(home, (db) => {
      const skill = fact(db, "skill", "Ledgerline");
      const emp = fact(db, "employer", "Ember Works", { from: "2009", to: "2012" });
      const role = fact(db, "role", "Stoker", { from: "2009", to: "2012" });
      db.prepare("UPDATE career_nodes SET attributes = ? WHERE id = ?").run("{aliases:bad-json", emp);
      db.prepare("UPDATE career_nodes SET attributes = ? WHERE id = ?").run("{suggestionEmployer:bad-json", role);
      uses(db, role, skill);
      db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, '', ?, ?, ?)")
        .run("a.txt", JSON.stringify({ do: "tie", ...LEDGERLINE, to: { kind: "role", name: "Foreman", from: "2014" } }), "{bad-sources", "corrupt-1", NOW);
      db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, '', ?, ?, ?)")
        .run("b.txt", JSON.stringify({ do: "tie", ...LEDGERLINE, to: { kind: "role", name: "Foreman", from: "2015" } }), JSON.stringify({ not: "an array" }), "corrupt-2", NOW);
      putTie(db, "c.txt", { ...LEDGERLINE, to: { kind: "role", name: "Buyer", from: "2016" } });
    });
    const found = all();
    expect(found.spans).toMatchObject([{ viaName: "Stoker", from: "2009", to: "2012" }]);
    expect(found.waiting).toMatchObject([{ viaName: "Buyer", from: "2016" }]);
  });
});

describe("one read for all edges", () => {
  it("writes nothing", () => {
    makeDemo({ home, career: true });
    write(home, (db) => { putTie(db, "a.txt", { ...LEDGERLINE, to: { kind: "role", name: "Systems developer" } }); });
    const print = () => createHash("sha256").update(fs.readFileSync(twinDbPath(home))).digest("hex"), before = print();
    read((db) => { const changes = () => (db.prepare("SELECT total_changes() AS n").get() as { n: number }).n, was = changes(); spans(db); waitingSpans(db); expect(changes()).toBe(was); });
    expect(print()).toBe(before);
  });
});

describe("at full size", () => {
  const MANY = 30_000, EDGES = 7_500;
  let place: string, big: string, ties: string;
  beforeAll(() => {
    place = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-spans-full-"));
    [big, ties] = ["full", "ties"].map((name) => path.join(place, name)) as [string, string];
    makeLoad(big, MANY);
    // Edges of every state between 500 skills and the jobs on file, each with a paper.
    write(big, (db) => {
      const works = (db.prepare("SELECT id FROM career_nodes WHERE kind IN ('role', 'employer', 'project')").all() as Array<{ id: number }>).map((row) => row.id), papers = (db.prepare("SELECT id FROM documents").all() as Array<{ id: number }>).map((row) => row.id);
      const skills = Array.from({ length: 500 }, (_, n) => fact(db, "skill", `Tool ${n}`));
      for (let n = 0, made = 0; made < EDGES; n += 1) {
        const work = works[n % works.length]!, on = uses(db, work, skills[Math.floor(n / works.length) % 500]!, n % 5 === 0);
        made += 1;
        rests(db, on, n % 11 === 0 ? "sosia:recording/99999#turn=0" : `sosia:document/${papers[n % papers.length]}#line=1`);
        if (n % 3 === 0) noteProgram(db, `sosia:edge/${on}`, "gigradar");
      }
    });
    fs.cpSync(big, ties, { recursive: true });
    write(ties, (db) => {
      db.exec("DELETE FROM suggestions");
      const jobs = db.prepare("SELECT n.name, e.name AS employer FROM career_nodes n JOIN career_edges r ON r.from_id = n.id AND r.relation = 'role_at' JOIN career_nodes e ON e.id = r.to_id").all() as Array<{ name: string; employer: string }>;
      for (let n = 0; n < MANY; n += 1) {
        const job = jobs[n % jobs.length]!;
        putTie(db, `sosia:document/${1 + (n % 300)}#line=${1 + (n % 40)}`, { kind: "skill", name: `Tool ${(n * 7) % 700}`, to: { kind: "role", name: job.name, employer: job.employer, ...(n % 3 ? { from: ["2004", "2010", "2010-03"][n % 7 % 3]! } : {}) } }, `tie-${n}`);
      }
    });
  }, 180_000);
  afterAll(() => fs.rmSync(place, { recursive: true, force: true }));
  /** The middle of seven runs, each on a twin opened anew, after one that is not counted, as it would be at rest (at-rest.ts). */
  const middle = (home: string, work: (db: DatabaseSync) => void): number => atRest("clock", () => {
    const took = Array.from({ length: 8 }, () => read((db) => { const from = performance.now(); work(db); return performance.now() - from; }, home)).slice(1).sort((a, b) => a - b);
    console.log(`${path.basename(home)}: ${took.map(Math.round).join(" ")} ms, load ${os.loadavg()[0]!.toFixed(0)} on ${os.cpus().length} cores`);
    return took[3]!;
  });

  it("gives the same as asking edge by edge", () => {
    read((db) => {
      const rows = db.prepare(
        `SELECT e.id, e.from_id AS a, e.to_id AS b, na.kind AS ak, nb.kind AS bk
         FROM career_edges e JOIN career_nodes na ON na.id = e.from_id JOIN career_nodes nb ON nb.id = e.to_id
         WHERE e.relation IN ('uses_skill', 'practiced_in') ORDER BY e.id`,
      ).all() as Array<{ id: number; a: number; b: number; ak: string; bk: string }>;
      const skills = new Set(["skill", "concept", "methodology"]), works = new Set(["role", "project", "client", "employer"]);
      const states = statesFor(db), shows = edgesShown(db, "owner", undefined, states), { spans: drawn, undrawn, held } = spans(db);
      let expectedHeld = 0;
      const expectedPairs = new Set<string>();
      for (const row of rows) {
        const skill = skills.has(row.ak) ? row.a : skills.has(row.bk) ? row.b : null;
        const work = works.has(row.ak) ? row.a : works.has(row.bk) ? row.b : null;
        if (skill === null || work === null) continue;
        const sa = states({ nodeId: skill }).state, sb = states({ nodeId: work }).state;
        if (sa === "denied" || sb === "denied") continue;
        const se = states({ edgeId: row.id }).state;
        if (!shows(row.id)) {
          if (se === "held") expectedHeld += 1;
          continue;
        }
        if (sa === "held" || sb === "held") {
          expectedHeld += 1;
          continue;
        }
        expectedPairs.add(`${skill}|${work}`);
      }
      const gotPairs = new Set([...drawn, ...undrawn].map((span) => `${span.skill}|${span.work}`));
      expect(drawn.length + undrawn.length).toBeGreaterThan(6000);
      expect(held).toBe(expectedHeld);
      expect(gotPairs).toEqual(expectedPairs);
      expect([...drawn, ...undrawn].every((span) => shows(span.edge!))).toBe(true);
    }, big);
  });
  it("takes at most 0.2 s for the spans of a full twin", () => expect(middle(big, (db) => { spans(db); })).toBeLessThan(200), 60_000);
  it("takes at most 0.5 s for spans and waitingSpans with 30,000 ties that wait", () => expect(middle(ties, (db) => { spans(db); waitingSpans(db); })).toBeLessThan(500), 60_000);
});
