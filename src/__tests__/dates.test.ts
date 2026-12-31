// Dates the way a source writes them (rt-02): read when a fact is shown, never stored.
// All people, companies and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openChoices } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { askForOthers, chooseSeen } from "../for-others.ts";
import { careerNodeDates, getCareerNode, invalidateCareerNode, linkCareerNodes, listCareerNodes, upsertCareerNode, type CareerNodeKind } from "../graph/index.ts";
import { datesOf, readWrittenDate } from "../graph/dates.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { importGigradar, readForSwitch } from "../import-gigradar.ts";
import { listFacts } from "../owner.ts";
import { find } from "../twin.ts";
import { gigradarDb, OWNER } from "./held-fixture.ts";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-dates-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("a written date", () => {
  it.each([
    ["Mar 2019", "2019-03"],
    ["March 2019", "2019-03"],
    ["Sept. 2019", "2019-09"],
    ["03/2019", "2019-03"],
    ["3/2019", "2019-03"],
    ["4 Mar 2019", "2019-03-04"],
    ["Mar 4, 2019", "2019-03-04"],
    ["Summer 2019", "2019"],
    ["fall 2008", "2008"],
    [" 2019 ", "2019"],
    ["2019-05", "2019-05"],
    ["2019-05-04", "2019-05-04"],
  ])("%s is %s", (text, at) => expect(readWrittenDate(text)).toEqual({ at }));

  it.each(["Present", "present", "Current", "now", "Today"])("%s goes on", (text) => expect(readWrittenDate(text)).toEqual({ ongoing: true }));

  it.each(["", "last spring", "13/2019", "0/2019", "2019-13", "Marble 2019", "about 2019", "2019 or 2020", "45 Mar 2019"])("%j stays unknown", (text) => expect(readWrittenDate(text)).toBeNull());

  it("is unknown when it is no text at all", () => {
    for (const value of [undefined, null, 2019, {}]) expect(readWrittenDate(value)).toBeNull();
  });
});

const row = (more: Partial<Parameters<typeof datesOf>[0]> = {}) => ({ kind: "role" as CareerNodeKind, validFrom: null, validTo: null, attributes: {}, ...more });

describe("the dates of a fact", () => {
  it("come from the written ones when none are stored", () => {
    expect(datesOf(row({ attributes: { start: "Mar 2019", end: "Jun 2021" } }))).toEqual({ from: "2019-03", to: "2021-06", end: "known", read: true });
  });
  it("a stored date always wins", () => {
    expect(datesOf(row({ validFrom: "2018-01", attributes: { start: "Mar 2019", end: "Jun 2021" } }))).toEqual({ from: "2018-01", to: "2021-06", end: "known", read: true });
    expect(datesOf(row({ validFrom: "2018", validTo: "2020", attributes: { start: "Mar 2019", end: "Present" } }))).toEqual({ from: "2018", to: "2020", end: "known", read: false });
  });
  it("go on only when the source says so", () => {
    expect(datesOf(row({ attributes: { start: "Mar 2019", end: "Present" } }))).toEqual({ from: "2019-03", to: null, end: "ongoing", read: true });
    expect(datesOf(row({ attributes: { start: "Mar 2019" } }))).toEqual({ from: "2019-03", to: null, end: "unknown", read: true });
  });
  it("that run backwards are dropped, and the stored one stays", () => {
    expect(datesOf(row({ attributes: { start: "Mar 2021", end: "Jun 2019" } }))).toEqual({ from: null, to: null, end: "unknown", read: false });
    expect(datesOf(row({ validFrom: "2021-03", attributes: { end: "Jun 2019" } }))).toEqual({ from: "2021-03", to: null, end: "unknown", read: false });
  });
  it("are not read for a skill, so a certificate that ran out does not age it", () => {
    expect(datesOf(row({ kind: "skill", attributes: { start: "Mar 2004", end: "Mar 2006" } }))).toEqual({ from: null, to: null, end: "unknown", read: false });
  });
  it("are not read when they may mix two jobs", () => {
    expect(datesOf(row({ attributes: { start: "Mar 2019", end: "Jun 2021" } }), () => true)).toEqual({ from: null, to: null, end: "unknown", read: false });
  });
});

function demo(): { home: string; db: DatabaseSync } {
  const home = path.join(dir, "demo");
  makeDemo({ home, mode: "own" });
  return { home, db: new DatabaseSync(twinDbPath(home)) };
}
const factOf = (db: DatabaseSync, id: number, kind: CareerNodeKind) => listFacts(db, { kind }).items.find((fact) => fact.link === `sosia:fact/${id}`)!;

describe("in the twin", () => {
  it("a role is dated everywhere, and its row is not touched", () => {
    const { db } = demo();
    const role = upsertCareerNode({ kind: "role", name: "Net mender", attributes: { start: "Mar 2004", end: "Present" } }, { db });
    const stored = () => db.prepare("SELECT valid_from, valid_to FROM career_nodes WHERE id = ?").get(role.id);
    expect(getCareerNode(role.id, { db })).toMatchObject({ validFrom: "2004-03", validTo: null });
    expect(careerNodeDates(role.id, { db })).toEqual({ from: "2004-03", to: null, end: "ongoing", read: true });
    expect(factOf(db, role.id, "role")).toMatchObject({ validFrom: "2004-03", validTo: null, end: "ongoing", datesRead: true });
    // Written again, the text still is not turned into a stored date.
    upsertCareerNode({ kind: "role", name: "Net mender", summary: "Mended nets." }, { db });
    expect(stored()).toEqual({ valid_from: null, valid_to: null });
    // What was true at a date sees it too.
    expect(listCareerNodes({ kind: "role", validAt: "2003" }, { db }).map((node) => node.name)).not.toContain("Net mender");
    db.close();
  });

  it("a role at two employers stays undated, until one link is withdrawn", () => {
    const { db } = demo();
    const role = upsertCareerNode({ kind: "role", name: "Consultant", attributes: { start: "Mar 2004", end: "Jun 2009" } }, { db });
    const [first, second] = ["Tidewater Rope", "Pine Street Press"].map((name) => upsertCareerNode({ kind: "employer", name }, { db }));
    linkCareerNodes({ fromId: role.id, toId: first!.id, relation: "role_at" }, { db });
    expect(factOf(db, role.id, "role")).toMatchObject({ validFrom: "2004-03", validTo: "2009-06", end: "known" });
    linkCareerNodes({ fromId: role.id, toId: second!.id, relation: "role_at" }, { db });
    expect(factOf(db, role.id, "role")).toMatchObject({ validFrom: null, validTo: null, end: "unknown", datesRead: false });
    invalidateCareerNode(second!.id, {}, { db });
    expect(factOf(db, role.id, "role")).toMatchObject({ validFrom: "2004-03", validTo: "2009-06" });
    db.close();
  });

  it("a skill keeps its freshness when its attributes carry a certificate's dates", () => {
    const { db } = demo();
    const skill = upsertCareerNode({ kind: "skill", name: "Rope splicing", attributes: { start: "Mar 2004", end: "Mar 2006" } }, { db });
    expect(factOf(db, skill.id, "skill")).toMatchObject({ validFrom: null, validTo: null, fresh: { score: null, basis: null } });
    db.close();
  });

  it("a list of roles puts what goes on first, then the newest", () => {
    const { db } = demo();
    upsertCareerNode({ kind: "role", name: "Net mender", attributes: { start: "Mar 2004", end: "Jun 2009" } }, { db });
    upsertCareerNode({ kind: "role", name: "Lock keeper", attributes: { start: "Jan 2010", end: "Feb 2012" } }, { db });
    expect(find(db, "roles").map((hit) => hit.title)).toEqual(["role: Frame builder and tools developer", "role: Lock keeper", "role: Net mender"]);
    db.close();
  });

  it("tells somebody else a role's date only when the owner opened the role", () => {
    const { home, db } = demo();
    const role = upsertCareerNode({ kind: "role", name: "Net mender", attributes: { start: "Mar 2004", end: "Jun 2009" } }, { db });
    const choices = openChoices(home);
    const link = `sosia:fact/${role.id}`;
    expect(JSON.stringify(askForOthers(db, choices, { tool: "open", link }))).not.toMatch(/2004/);
    chooseSeen(db, choices, link, "public");
    expect(askForOthers(db, choices, { tool: "open", link }).passages[0]).toMatchObject({ link, date: "2004-03" });
    choices.close();
    db.close();
  });

  it("a mirror with written dates is dated, and still the same as GigRadar", () => {
    const source = path.join(dir, "gigradar.db");
    gigradarDb(source);
    const gig = new DatabaseSync(source);
    const role = upsertCareerNode({ kind: "role", name: "Net mender", attributes: { start: "Mar 2004", end: "Jun 2009" } }, { db: gig });
    gig.close();
    const home = path.join(dir, "mirror");
    importGigradar({ source, home, ownerNames: [OWNER] });
    const db = openTwin(home);
    expect(factOf(db, role.id, "role")).toMatchObject({ validFrom: "2004-03", validTo: "2009-06" });
    expect(readForSwitch(source, db).tables.career_nodes).toMatchObject({ same: true });
    db.close();
  });
});

describe("the employers of a fact (rt-03)", () => {
  it("are named from links that still hold", () => {
    const { db } = demo();
    const role = listFacts(db, { kind: "role" }).items[0]!;
    expect(role.employers).toEqual(["Bramblewick Cycles"]);
    const employer = listFacts(db, { kind: "employer" }).items[0]!;
    expect(employer.employers).toEqual([]);
    invalidateCareerNode(Number(employer.link.split("/")[1]), {}, { db });
    expect(listFacts(db, { kind: "role" }).items[0]!.employers).toEqual([]);
    db.close();
  });
});
