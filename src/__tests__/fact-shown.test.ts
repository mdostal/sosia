// The one rule for what may be shown of a fact while one of its papers is held (src/fact-shown.ts). All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, expect, it } from "vitest";

import { careerCards } from "../career-cards.ts";
import { factsShown } from "../fact-shown.ts";
import { addCareerEvidence, getCareerNode, linkCareerNodes, upsertCareerNode, type CareerNodeKind } from "../graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { joinFacts } from "../join.ts";
import { opened } from "../opened.ts";
import { listFacts, listWaiting, openSource } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, suggest, write, type Change } from "../record.ts";
import { answerSameName } from "../same-name.ts";
import { sidesView, sourcePieces } from "../sides.ts";
import { openChoices } from "../choices.ts";
import { allSpans } from "../spans.ts";
import { trays } from "../untied.ts";

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW };
let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-shown-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function read<T>(work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(twinDbPath(home), { readOnly: true });
  try { return work(db); } finally { db.close(); }
}
const paper = (name: string, text: string) => addDocument(home, { name, text }, at);
/** A fact on file with these papers, each behind its one line. */
const fact = (kind: CareerNodeKind, name: string, details: object, papers: Array<{ link: string; text: string }>): number =>
  write(home, (db) => {
    const { id } = upsertCareerNode({ kind, name, ...details } as never, { db, ...at });
    for (const one of papers) addCareerEvidence({ nodeId: id }, { sourceKind: "document", source: `${one.link}#line=1`, passage: one.text }, { db, ...at });
    return id;
  });
const made = (name: string, text: string) => ({ ...paper(name, text), text });
const shown = (id: number) => read((db) => { const { summary, validFrom, validTo, attributes } = factsShown(db).node(getCareerNode(id, { db })!); return { summary, from: validFrom, to: validTo, attributes }; });
const waits = (change: Change, one: { link: string; text: string }): number => {
  suggest(home, { change, passage: one.text, source: `${one.link}#line=1` }, at);
  return read((db) => Number((db.prepare("SELECT MAX(id) AS id FROM suggestions").get() as { id: number }).id));
};
const DATES = { summary: "Kept the kilns warm", validFrom: "1951-03", validTo: "1957-08" }, NOTHING = { summary: null, from: null, to: null };

it("gives back the very same object when nothing of the fact is held", () => {
  const open = made("a.txt", "Kiln keeper"), other = made("b.txt", "Somebody else"), id = fact("role", "Kiln keeper", DATES, [open]);
  fact("role", "Else", {}, [other]);
  holdPaper(home, other.id);
  read((db) => {
    const told = factsShown(db), node = getCareerNode(id, { db })!, row = { id, summary: "x", valid_from: "1951", valid_to: null, attributes: "{}" };
    expect(told.touched(id)).toBe(false);
    expect(told.node(node)).toBe(node);
    expect(told.row(row)).toBe(row);
    expect(told.dates(row)).toBe(row);
    const edge = { id: 1, rationale: "why" }, version = { id: 1, start: "1951", end: null };
    expect(told.edge(edge)).toBe(edge);
    expect(told.version(version)).toBe(version);
  });
});

it("keeps back what only the held paper says, and gives it all again when that is let go", () => {
  const open = made("a.txt", "Kiln keeper"), held = made("b.txt", "Kiln keeper, March 1951 to August 1957: Kept the kilns warm"), id = fact("role", "Kiln keeper", DATES, [open, held]), before = shown(id);
  holdPaper(home, held.id);
  expect(shown(id)).toMatchObject(NOTHING);
  releasePaper(home, held.id);
  expect(shown(id)).toEqual(before);
});

it("shows what an open paper says of this very fact, and only as exactly as it says it", () => {
  const open = made("a.txt", "Kiln keeper, 1951 to August 1957"), near = made("c.txt", "Glaze mixer, March 1951 to August 1957 and Kiln keeper too"), held = made("b.txt", "Kiln keeper, March 1951 to August 1957");
  const id = fact("role", "Kiln keeper", DATES, [open, held]), other = fact("project", "Kiln keeper", DATES, [near, held]);
  holdPaper(home, held.id);
  expect(shown(id)).toMatchObject({ summary: null, from: "1951", to: "1957-08" });
  // Nobody can tell whose years these are, but an open paper of this very fact has them: nothing comes out by showing them.
  expect(shown(other)).toMatchObject({ summary: null, from: "1951-03", to: "1957-08" });
});

it.each<[string, boolean, object]>([["the owner typed", true, { from: "1951-03", to: "1957-08" }], ["stood on the card, from a paper that is held since", false, { from: "1951-03", to: "1957-08" }]])("a yes covers the dates that %s", (_what, typed, dates) => {
  const open = made("a.txt", "Kiln keeper"), held = made("b.txt", "Kiln keeper, March 1951 to August 1957");
  const plain: Change = { do: "fact", kind: "project", name: "Kiln keeper" }, full: Change = { ...plain, from: "1951-03", to: "1957-08" };
  const [done] = accept(home, [waits(typed ? plain : full, typed ? open : held)], { ...at, ...(typed ? { change: full as never } : {}) });
  const id = Number(done!.link.split("/")[1]);
  accept(home, [waits(typed ? full : plain, typed ? held : open)], at);
  holdPaper(home, held.id);
  expect(shown(id)).toMatchObject(dates);
});

it("a yes that no person gave never passes for the owner's typing", () => {
  const open = made("a.txt", "Kiln keeper"), held = made("b.txt", "Kiln keeper, March 1951 to August 1957");
  const plain: Change = { do: "fact", kind: "project", name: "Kiln keeper" }, full: Change = { ...plain, from: "1951-03", to: "1957-08" };
  const suggestion = waits(plain, open), [done] = accept(home, [suggestion], { ...at, change: full as never }), id = Number(done!.link.split("/")[1]);
  write(home, (db) => void addCareerEvidence({ nodeId: id }, { sourceKind: "document", source: `${held.link}#line=1`, passage: held.text }, { db, ...at }));
  holdPaper(home, held.id);
  expect(shown(id).from).toBe("1951-03");
  write(home, (db) => {
    db.prepare("UPDATE suggestions SET accepted_by = 'auto' WHERE id = ?").run(suggestion);
  });
  expect(shown(id).from).toBeNull();
});

it("a fact that was joined into another is judged by its own papers, which moved with it", () => {
  const open = made("a.txt", "Kiln keeper"), held = made("b.txt", "Kiln minder"), free = made("c.txt", "Kiln helper");
  const keep = fact("role", "Kiln keeper", { confirmationState: "owner_confirmed" }, [open]);
  const drop = fact("role", "Kiln minder", DATES, [held]), other = fact("role", "Kiln helper", { summary: "Swept", confirmationState: "owner_confirmed" }, [free]);
  joinFacts(home, keep, drop, { now: new Date(NOW) });
  joinFacts(home, keep, other, { now: new Date(NOW) });
  holdPaper(home, held.id);
  expect(shown(drop)).toMatchObject(NOTHING);
  expect(shown(other)).toMatchObject({ summary: "Swept" });
  releasePaper(home, held.id);
  expect(shown(drop)).toMatchObject({ summary: DATES.summary, from: "1951-03" });
});

it("a fact that another one was joined into before it was joined on itself is judged by the papers of both", () => {
  const open = made("a.txt", "Kiln keeper"), free = made("c.txt", "Kiln helper"), held = made("b.txt", "Kiln minder, March 1951 to August 1957: Kept the kilns warm"), named = made("d.txt", "Kiln minder");
  const last = fact("role", "Kiln keeper", { confirmationState: "owner_confirmed" }, [open]), middle = fact("role", "Kiln helper", {}, [free]), first = fact("role", "Kiln minder", DATES, [named, held]);
  joinFacts(home, middle, first, { now: new Date(NOW) });
  joinFacts(home, last, middle, { now: new Date(NOW) });
  expect(shown(middle)).toMatchObject({ from: "1951-03", to: "1957-08" });
  holdPaper(home, held.id);
  for (const id of [first, middle, last]) expect(shown(id), `fact ${id}`).toMatchObject(NOTHING);
  for (const filter of [{}, { kind: "role" as const }]) expect(JSON.stringify(read((db) => listFacts(db, filter)))).not.toMatch(/1951|1957|kilns warm/);
  releasePaper(home, held.id);
  expect(shown(middle)).toMatchObject({ from: "1951-03", to: "1957-08" });
});

it("the reason and the years of a tie, and who the employer is, stay back when only a held paper says them", () => {
  const open = made("a.txt", "Kiln keeper"), held = made("b.txt", "Kiln keeper at Zorvani Ferries"), role = fact("role", "Kiln keeper", {}, [open, held]), employer = fact("employer", "Zorvani Ferries", {}, [made("c.txt", "Zorvani Ferries")]);
  const edge = write(home, (db) => {
    const { id } = linkCareerNodes({ fromId: role, toId: employer, relation: "role_at", rationale: "Same ferries", validFrom: "1951" } as never, { db, ...at });
    addCareerEvidence({ edgeId: id }, { sourceKind: "document", source: `${held.link}#line=1`, passage: held.text }, { db, ...at });
    return id;
  });
  holdPaper(home, held.id);
  read((db) => {
    const told = factsShown(db);
    expect(told.edge({ id: edge, rationale: "Same ferries", validFrom: "1951", validTo: null })).toEqual({ id: edge, rationale: null, validFrom: null, validTo: null });
    expect(told.employer(role, "Zorvani Ferries")).toBeNull();
  });
});

it.each(["skill", "education", "concept"] as const)("the panel and the Waiting card say that a detail of a %s is not shown", (kind) => {
  const open = made("a.txt", "Kiln keeper"), held = made("b.txt", "Kiln keeper of Zorvani Guild, March 1951 to August 1957");
  const id = fact(kind, "Kiln keeper", { ...DATES, attributes: { place: "Zorvani Guild" } }, [open, held]);
  waits({ do: "fact", kind, name: "Kiln keeper" }, made("d.txt", "Also: Kiln keeper"));
  const look = () => read((db) => {
    const row = listWaiting(db).items.find((one) => one.type === "suggestion")!;
    return { panel: openSource(db, `sosia:fact/${id}`) as { fact: { notShown?: true } }, card: row.matches?.[0] ?? row.existing };
  });
  const before = look();
  expect(before.panel.fact).not.toHaveProperty("notShown");
  expect(before.card).not.toHaveProperty("notShown");
  holdPaper(home, held.id);
  const now = look();
  expect(now.panel.fact.notShown).toBe(true);
  expect(now.card).toMatchObject({ notShown: true, from: null, to: null, summary: null });
  expect(JSON.stringify(now)).not.toMatch(/Zorvani|1951|1957|kilns warm/);
});

it("a job card has no year that only the held paper gave, and still tells its stay from another", () => {
  const open = made("a.txt", "Notes of a Kiln keeper at Quill Kilns"), held = made("b.txt", "Kiln keeper at Quill Kilns, March 1951 to August 1957"), later = made("c.txt", "Kiln keeper at Quill Kilns, 1990 to 1995");
  const role: Change = { do: "fact", kind: "role", name: "Kiln keeper", employer: "Quill Kilns" };
  const id = fact("role", "Kiln keeper", { ...DATES, attributes: { suggestionEmployer: "Quill Kilns" } }, [open, held]);
  waits(role, open);
  waits({ ...role, from: "1990", to: "1995" }, later);
  holdPaper(home, held.id);
  const lines = read((db) => careerCards(db, { limit: 9 }).cards.flatMap((card) => card.lines)).filter((line) => line.kind === "role");
  expect(JSON.stringify(lines)).not.toMatch(/1951|1957|kilns warm/);
  expect(lines.map((line) => [line.fact?.id ?? null, line.from.map((one) => one.at), line.fact?.from ?? null])).toEqual(expect.arrayContaining([[id, [], null], [null, ["1990"], null]]));
});

it("a certificate without a giver whose only paper is held is not shown, and never not on file", () => {
  const held = made("wheel.txt", "Certificate of completion\nKiln safety\nawarded to Marlo Quill\nMarch 1951"), id = fact("certification", "Kiln safety", { confirmationState: "owner_confirmed" }, [held]);
  holdPaper(home, held.id);
  const none = { issuer: "not_shown", number: "not_shown", paper: "not_shown" };
  read((db) => {
    expect(listFacts(db, { one: id }).items[0]!.certificateSeen).toMatchObject(none);
    expect(opened(db, id)!.head.certificate!.seen).toMatchObject(none);
  });
});

it("a certificate that got its paper from a joined one says not shown when that paper is held again", () => {
  const held = made("wheel.txt", "Ember Hall certifies that Marlo Quill passed Wheel throwing in Feb 1951."), open = made("list.txt", "Wheel throwing");
  const drop = fact("certification", "Wheel throwing", { validFrom: "1951-02", attributes: { issuer: "Ember Hall" } }, [held]);
  holdPaper(home, held.id);
  const keep = Number(accept(home, [waits({ do: "fact", kind: "certification", name: "Wheel throwing" }, open)], at)[0]!.link.split("/")[1]);
  releasePaper(home, held.id);
  answerSameName(home, keep, drop, true, at);
  const seen = () => read((db) => listFacts(db, { one: keep }).items[0]!);
  expect(seen()).toMatchObject({ issuer: "Ember Hall", certificateSeen: { paper: "there" } });
  holdPaper(home, held.id);
  expect(seen()).toMatchObject({ issuer: null, paper: null, certificateSeen: { issuer: "not_shown", number: "not_shown", paper: "not_shown" } });
});

it("the Sides screen keeps the words and the title of a held paper back in the list of a source too", () => {
  const open = made("a.txt", "Kiln keeper"), held = made("quibble.txt", "Kiln keeper, the quibble one");
  fact("role", "Kiln keeper", { summary: "The quibble one" }, [open, held]);
  holdPaper(home, held.id);
  const choices = openChoices(home);
  try {
    read((db) => {
      for (const source of ["facts", "document"] as const) expect(JSON.stringify(sourcePieces(db, choices, source, { list: 50 }))).not.toMatch(/quibble/i);
      expect(JSON.stringify(sidesView(db, choices))).not.toMatch(/quibble/i);
    });
  } finally { choices.close(); }
});

it("years that only a held paper of the work gives are not shown, and never not on file: the technology, the employer, the bars and the tray", () => {
  const open = made("a.txt", "Kiln keeper, since March 1951"), held = made("b.txt", "Kiln keeper, March 1951 to August 1957");
  const role = fact("role", "Kiln keeper", DATES, [open, held]), yard = fact("project", "Glaze yard", DATES, [made("f.txt", "Glaze yard"), held]);
  const skill = fact("skill", "Glazing", {}, [made("c.txt", "Glazing")]), other = fact("skill", "Sieving", {}, [made("d.txt", "Sieving")]), employer = fact("employer", "Quill Kilns", {}, [made("e.txt", "Quill Kilns")]);
  write(home, (db) => {
    for (const [fromId, toId, relation] of [[role, skill, "uses_skill"], [yard, other, "uses_skill"], [role, employer, "role_at"]] as const) linkCareerNodes({ fromId, toId, relation, confirmationState: "owner_confirmed" } as never, { db, ...at });
  });
  const look = () => read((db) => {
    const row = (id: number) => listFacts(db, { one: id }).items[0]!, all = allSpans(db);
    return { role: row(role), skill: row(skill), other: row(other), employer: row(employer), page: opened(db, other)!.head, bars: [...all.spans, ...all.undrawn], why: trays(db, all).undated.map((one) => one.why) };
  });
  const before = look();
  expect(before.skill).not.toHaveProperty("useDatesHeld");
  expect(before.bars.some((one) => "datesHeld" in one)).toBe(false);
  // No open paper gives the project's years; one gives the start of the role.
  holdPaper(home, held.id);
  const now = look();
  expect(now.role).toMatchObject({ validFrom: "1951-03", validTo: null, presence: { start: "there", end: "not_shown" } });
  expect(now.skill).toMatchObject({ useSpans: [{ from: "1951-03", to: null }], useDatesHeld: { from: false, to: true }, presence: { end: "not_shown" } });
  expect(now.other).toMatchObject({ useSpans: [], useDatesHeld: { from: true, to: true }, presence: { start: "not_shown", end: "not_shown" } });
  expect(now.page.useDatesHeld).toEqual({ from: true, to: true });
  expect(now.employer.presence).toMatchObject({ end: "not_shown" });
  expect(now.bars.map((one) => one.datesHeld)).toEqual([true, true]);
  expect(now.why).toContain("used at Glaze yard, years not shown");
  expect(JSON.stringify(now)).not.toMatch(/1957/);
});
