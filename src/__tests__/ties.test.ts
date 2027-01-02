// The tie (rt-46a): its shape, the edge its two kinds give, its key and when two are the same.
// Every person, firm, product and certificate here is made up; the one twin is made by the test.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { upsertCareerNode } from "../graph/index.ts";
import { CAREER_NODE_KINDS } from "../graph/schema.ts";
import { openTwin } from "../home.ts";
import { write } from "../record.ts";
import { factIdentities, type FactIdentities } from "../suggestion-identity.ts";
import { relationOf, sameTie, tieKey, TieSchema, type Tie } from "../ties.ts";

const LEDGERLINE = { do: "tie", kind: "skill", name: "Ledgerline", to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" } } as const;
/** A tie from Ledgerline to this end. */
const to = (end: Tie["to"], near: Partial<Tie> = {}): Tie => TieSchema.parse({ do: "tie", kind: "skill", name: "Ledgerline", ...near, to: end });
const role = (more: Partial<Tie["to"]> = {}): Tie => to({ kind: "role", name: "Systems developer", ...more });
const certificate = (more: Partial<Tie["to"]> = {}): Tie => to({ kind: "certification", name: "Harbour Systems Certificate", ...more });

const facts = (employers: Record<string, string> = {}): FactIdentities => ({ entries: [], byKey: new Map(), byId: new Map(), employerKeys: new Map(Object.entries(employers)), hidden: () => false, denied: () => false, heldEmployerNames: new Map() });
const NONE = facts();
/** "Gullwing" is another name of the employer "Gullwing Ferries". */
const ALIAS = facts({ "gullwing ferries": "node:7", gullwing: "node:7", "copperline transit": "node:8" });
/** Asked both ways round, which must never differ. */
function same(a: Tie, b: Tie, known = NONE): boolean {
  const answer = sameTie(a, b, known);
  expect(sameTie(b, a, known)).toBe(answer);
  return answer;
}

describe("the shape", () => {
  it("takes a skill used in a role, and gives back exactly what was said", () => {
    expect(TieSchema.parse(LEDGERLINE)).toStrictEqual(LEDGERLINE);
  });

  it("takes every field of both ends", () => {
    const full = { do: "tie", kind: "skill", name: "Ledgerline", employer: "Gullwing Ferries", to: { kind: "certification", name: "Harbour Systems Certificate", employer: "Gullwing Ferries", from: "2014", issuer: "Tidewater Board", credentialId: "A-1" } };
    expect(TieSchema.parse(full)).toStrictEqual(full);
  });

  it.each([
    ["rel", "uses_skill"], ["relation", "uses_skill"], ["confirmed", true], ["from", "2009"], ["issuer", "Tidewater Board"], ["credentialId", "A-1"],
  ])("refuses %s beside the near end", (field, value) => {
    expect(TieSchema.safeParse({ ...LEDGERLINE, [field]: value }).success).toBe(false);
  });

  it.each([["rel", "uses_skill"], ["confirmed", true], ["to", "2012"], ["version", "3"]])("refuses %s in the far end", (field, value) => {
    expect(TieSchema.safeParse({ ...LEDGERLINE, to: { ...LEDGERLINE.to, [field]: value } }).success).toBe(false);
  });

  it("refuses a missing end, an unknown kind, another claim and an empty part", () => {
    const { to: _far, ...nearOnly } = LEDGERLINE;
    for (const bad of [
      nearOnly,
      { ...LEDGERLINE, do: "fact" },
      { ...LEDGERLINE, kind: "tool" },
      { ...LEDGERLINE, name: "  " },
      { ...LEDGERLINE, employer: "" },
      { ...LEDGERLINE, to: { ...LEDGERLINE.to, kind: "tool" } },
      { ...LEDGERLINE, to: { ...LEDGERLINE.to, name: "" } },
      { ...LEDGERLINE, to: { ...LEDGERLINE.to, employer: " " } },
      { ...LEDGERLINE, to: { ...LEDGERLINE.to, issuer: "" } },
      { ...LEDGERLINE, to: { ...LEDGERLINE.to, credentialId: "" } },
      { ...LEDGERLINE, to: { ...LEDGERLINE.to, employer: null } },
    ]) expect(TieSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it("takes only dates as they are stored, and trims every part", () => {
    for (const from of ["2009", "2009-04", "2009-04-30"]) expect(role({ from }).to.from).toBe(from);
    for (const from of ["", "Apr 2009", "04/2009", "2009-4", "2009-13", "2009-02-30", "present"]) {
      expect(TieSchema.safeParse({ ...LEDGERLINE, to: { ...LEDGERLINE.to, from } }).success, from).toBe(false);
    }
    expect(TieSchema.parse({ ...LEDGERLINE, name: " Ledgerline ", to: { ...LEDGERLINE.to, employer: " Gullwing Ferries ", from: " 2009-04 " } })).toStrictEqual(LEDGERLINE);
  });
});

describe("the edge the two kinds give", () => {
  const used = { relation: "uses_skill", fromNear: false }, practiced = { relation: "practiced_in", fromNear: true };
  const PAIRS: Record<string, { relation: string; fromNear: boolean }> = {
    "skill -> role": used, "skill -> project": used, "skill -> employer": used,
    "concept -> role": used, "concept -> project": used, "concept -> employer": used,
    "methodology -> role": used, "methodology -> project": used, "methodology -> employer": used,
    "skill -> client": practiced, "concept -> client": practiced, "methodology -> client": practiced,
    "client -> employer": { relation: "client_of", fromNear: true },
    "project -> client": { relation: "part_of", fromNear: true },
    "skill -> certification": { relation: "evidenced_by", fromNear: true },
  };

  it.each(CAREER_NODE_KINDS.flatMap((near) => CAREER_NODE_KINDS.map((far) => [near, far] as const)))("%s -> %s", (near, far) => {
    expect(relationOf(near, far)).toStrictEqual(PAIRS[`${near} -> ${far}`] ?? null);
  });
});

describe("the key", () => {
  it("keeps names apart that differ only in a sign", () => {
    const names = ["C", "C++", "C#", "F#", ".NET", "NET"];
    const ties = names.map((name) => ({ ...LEDGERLINE, name }));
    expect(new Set(ties.map((tie) => tieKey(tie))).size).toBe(names.length);
    ties.forEach((a, i) => { ties.forEach((b, j) => { expect(same(a, b)).toBe(i === j); }); });
  });

  it("is these nine parts in this order, with \"\" for what was not said", () => {
    // Written out: it goes into fingerprints that are compared for years. A change here brings refused ties back.
    expect(tieKey(TieSchema.parse(LEDGERLINE))).toBe('["skill","ledgerline","","role","systems developer","gullwing ferries","2009-04","",""]');
    expect(tieKey(to({ kind: "certification", name: "Harbour Systems Certificate", employer: "Copperline Transit Inc.", from: "2014", issuer: "Tidewater Board, Ltd.", credentialId: "AB-1" }, { employer: "Gullwing Ferries Ltd" })))
      .toBe('["skill","ledgerline","gullwing ferries","certification","harbour systems certificate","copperline transit","2014","tidewater board, ltd.","ab-1"]');
    expect(tieKey(to({ kind: "client", name: "Copperline Transit" }))).toBe('["skill","ledgerline","","client","copperline transit","","","",""]');
  });

  it("is one for two spellings of an employer that differ by the legal suffix, capitals or punctuation", () => {
    expect(tieKey(role({ employer: "Gullwing Ferries Ltd" }))).toBe(tieKey(role({ employer: "Gullwing Ferries" })));
    expect(tieKey(role({ employer: "GULLWING  Ferries, Ltd." }))).toBe(tieKey(role({ employer: "Gullwing Ferries" })));
    expect(tieKey(to({ kind: "employer", name: "Gullwing Ferries Ltd" }))).toBe(tieKey(to({ kind: "employer", name: "Gullwing Ferries" })));
    expect(tieKey(to({ kind: "client", name: "Copperline Transit Inc" }))).toBe(tieKey(to({ kind: "client", name: "Copperline Transit" })));
  });

  it("differs when any part differs", () => {
    const ties = [
      role(), role({ employer: "Gullwing Ferries" }), role({ from: "2009" }), role({ from: "2009-04" }), role({ issuer: "Tidewater Board" }), role({ credentialId: "Tidewater Board" }),
      to({ kind: "project", name: "Systems developer" }), to({ kind: "role", name: "Systems lead" }),
      to({ kind: "role", name: "Systems developer" }, { kind: "concept" }), to({ kind: "role", name: "Systems developer" }, { name: "Ledgerline 2" }), to({ kind: "role", name: "Systems developer" }, { employer: "Gullwing Ferries" }),
    ];
    expect(new Set(ties.map(tieKey)).size).toBe(ties.length);
  });

  it.each([
    ["composed and decomposed letters", "Caf\u00e9 Board", "Cafe\u0301 Board"],
    ["a no-break space", "Caf\u00e9 Board", "Caf\u00e9\u00a0Board"],
    ["double spaces, tabs and line ends", "Caf\u00e9 Board", " Caf\u00e9 \t\n Board "],
    ["full-width letters", "Caf\u00e9 Board", "\uff23\uff41\uff46\u00e9 \uff22oard"],
    ["capitals", "Caf\u00e9 Board", "CAF\u00c9 BOARD"],
  ])("is one for %s, in every word of the far end", (_what, plain, other) => {
    for (const field of ["name", "employer", "issuer", "credentialId"] as const) {
      const a = certificate({ [field]: plain }), b = certificate({ [field]: other });
      expect(tieKey(b), field).toBe(tieKey(a));
      expect(same(a, b), field).toBe(true);
    }
  });

  it("keeps the punctuation of a giver, which sameTie looks past", () => {
    const comma = certificate({ issuer: "Tidewater Board, Harbour Office" }), none = certificate({ issuer: "Tidewater Board Harbour Office" });
    expect(tieKey(comma)).not.toBe(tieKey(none));
    expect(same(comma, none)).toBe(true);
  });

  it("does not depend on the order the fields came in", () => {
    expect(tieKey(TieSchema.parse({ to: { from: "2009-04", employer: "Gullwing Ferries", name: "Systems developer", kind: "role" }, name: "Ledgerline", kind: "skill", do: "tie" }))).toBe(tieKey(TieSchema.parse(LEDGERLINE)));
  });
});

describe("the same tie", () => {
  it("tells two certificates of one name apart by their credential id", () => {
    const one = certificate({ credentialId: "A-1" }), two = certificate({ credentialId: "A-2" });
    expect(tieKey(one)).not.toBe(tieKey(two));
    expect(same(one, two)).toBe(false);
    expect(tieKey(certificate({ credentialId: "a-1" }))).toBe(tieKey(one));
    expect(same(certificate({ credentialId: "a-1" }), one)).toBe(true);
  });

  it("tells two certificates apart by who gave them, not by capitals or punctuation", () => {
    expect(same(certificate({ issuer: "Tidewater Board" }), certificate({ issuer: "Copperline Institute" }))).toBe(false);
    expect(same(certificate({ issuer: "Tidewater Board" }), certificate({ issuer: "TIDEWATER BOARD." }))).toBe(true);
  });

  it.each([
    ["the far employer", role(), role({ employer: "Gullwing Ferries" })],
    ["the near employer", to({ kind: "client", name: "Copperline Transit" }, { kind: "project", name: "Night timetable" }), to({ kind: "client", name: "Copperline Transit" }, { kind: "project", name: "Night timetable", employer: "Gullwing Ferries" })],
    ["the start", role(), role({ from: "2009-04" })],
    ["the giver", certificate(), certificate({ issuer: "Tidewater Board" })],
    ["the credential id", certificate(), certificate({ credentialId: "A-1" })],
  ])("is not set apart by %s when only one says it", (_what, without, withIt) => {
    expect(same(without, withIt)).toBe(true);
  });

  it("compares starts at the precision both have", () => {
    expect(same(role({ from: "2009" }), role({ from: "2014" }))).toBe(false);
    expect(same(role({ from: "2009" }), role({ from: "2009-04" }))).toBe(true);
    expect(same(role({ from: "2009-04" }), role({ from: "2009-04-01" }))).toBe(true);
    expect(same(role({ from: "2009-04" }), role({ from: "2009-05" }))).toBe(false);
  });

  it("is another one with another kind or name at either end", () => {
    const base = role();
    expect(same(base, to({ kind: "project", name: "Systems developer" }))).toBe(false);
    expect(same(base, to({ kind: "role", name: "Systems lead" }))).toBe(false);
    expect(same(base, to(base.to, { kind: "concept" }))).toBe(false);
    expect(same(base, to(base.to, { name: "Tideglass" }))).toBe(false);
    expect(same(base, to(base.to, { name: "LEDGERLINE" }))).toBe(true);
  });

  it("takes two names on file for one employer as one, at both ends and as the end itself", () => {
    const short = role({ employer: "Gullwing" }), long = role({ employer: "Gullwing Ferries Ltd" });
    expect(same(short, long, ALIAS)).toBe(true);
    expect(same(short, long)).toBe(false);
    expect(same(short, role({ employer: "Copperline Transit" }), ALIAS)).toBe(false);
    const project = (employer: string) => to({ kind: "client", name: "Harbour Office" }, { kind: "project", name: "Night timetable", employer });
    expect(same(project("Gullwing"), project("Gullwing Ferries"), ALIAS)).toBe(true);
    expect(same(project("Gullwing"), project("Copperline Transit"), ALIAS)).toBe(false);
    const at = (name: string) => to({ kind: "employer", name });
    expect(same(at("Gullwing"), at("Gullwing Ferries"), ALIAS)).toBe(true);
    expect(same(at("Gullwing"), at("Gullwing Ferries"))).toBe(false);
    // A client is not an employer, so an employer's other name says nothing about it.
    const client = (name: string) => to({ kind: "client", name });
    expect(same(client("Gullwing"), client("Gullwing Ferries"), ALIAS)).toBe(false);
  });

  it("reads the other name from a twin, and the key stays the same when the employer comes on file", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-ties-"));
    try {
      const home = path.join(root, "twin");
      makeDemo({ home });
      const known = (): FactIdentities => { const db = openTwin(home); try { return factIdentities(db); } finally { db.close(); } };
      const short = role({ employer: "Gullwing" }), long = role({ employer: "Gullwing Ferries" });
      const before = [tieKey(short), tieKey(long)];
      expect(same(short, long, known())).toBe(false);
      write(home, (db) => { upsertCareerNode({ kind: "employer", name: "Gullwing Ferries", attributes: { aliases: ["Gullwing"] } }, { db }); });
      expect(same(short, long, known())).toBe(true);
      expect([tieKey(short), tieKey(long)]).toStrictEqual(before);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

it("opens no database and does not import the record", () => {
  const source = fs.readFileSync(new URL("../ties.ts", import.meta.url), "utf8");
  expect(source).not.toMatch(/node:sqlite|DatabaseSync|record\.ts["']|home\.ts["']/);
});
