// A public copy with only what the owner made public (story ap-30). `sosia
// public` writes public.db new: the pieces the owner marked public, the words
// allowed for each, what the owner offers and how to reach them. Everything
// else is absent, not hidden. These tests search the file's bytes.
// All people, companies and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openChoices } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { forget, whatGoes } from "../forget.ts";
import { chooseSeen, chooseSourceSeen, nameClient } from "../for-others.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { openTwin } from "../home.ts";
import { copiesOf, makeCopy, planCopy, PUBLIC_APPLICATION_ID, PublicCopyError, publicPath, setAbout } from "../public-copy.ts";
import { accept, addFile, listSuggestions, suggestFromLines } from "../record.ts";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-public-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const NOW = "2026-07-01T10:00:00.000Z";
/** Words no stemmer changes, each kept in one kind of piece that must stay out. */
const PRIVATE = "zqpriv4417";
const DESCRIBED = "zqdesc5528";
const UNMARKED_DOC = "zqunmk6639";
const UNMARKED_REPO = "zqunrp7740";
const CLIENT = "Zqcorbel Quarry Works";
const CHANGED = "zqchng8851";
/** Words that go: the owner made them public. */
const GOES = "zqgoes9962";

interface Demo {
  home: string;
  links: Record<"privateEv" | "describedEv" | "unmarkedDoc" | "unmarkedRepo" | "goes" | "changed" | "brazingRepo" | "brazingRecording" | "client" | "employer" | "planning", string>;
}

const one = (db: DatabaseSync, sql: string, ...args: Array<string | number>): number => Number((db.prepare(sql).get(...args) as { id: number }).id);

/** A demo twin with one piece of every kind that must stay out, and a few the owner made public. */
function demo(): Demo {
  const home = path.join(dir, "twin");
  makeDemo({ home, mode: "own" });
  const writer = new DatabaseSync(path.join(home, "twin.db"));
  const at = { db: writer, now: "2026-06-02T09:00:00.000Z" };
  const brazing = one(writer, "SELECT id FROM career_nodes WHERE kind = 'skill' AND name = 'Brazing'");
  const sql = one(writer, "SELECT id FROM career_nodes WHERE kind = 'skill' AND name = 'SQL'");
  addCareerEvidence({ nodeId: brazing }, { sourceKind: "repo", source: "https://code.example/marlo/brazing-jig", passage: "Brazing jig for lugged frames, drawn up with Ada Fenwick", ownerConfirmed: true }, at);
  addCareerEvidence({ nodeId: sql }, { sourceKind: "owner", source: "interview:2026-06-01", passage: `My ${PRIVATE} order notes stay mine.` }, at);
  addCareerEvidence({ nodeId: sql }, { sourceKind: "owner", source: "interview:2026-06-02", passage: `The ${DESCRIBED} report runs nightly.` }, at);
  addCareerEvidence({ nodeId: sql }, { sourceKind: "document", source: "shop-notes.md", passage: `The ${UNMARKED_DOC} ledger lives in SQLite.` }, at);
  addCareerEvidence({ nodeId: sql }, { sourceKind: "site", source: "https://marlo.example/shop", passage: `The ${UNMARKED_REPO} page lists the orders.` }, at);
  addCareerEvidence({ nodeId: sql }, { sourceKind: "owner", source: "interview:2026-06-03", passage: `The ${GOES} parts list is in SQLite.` }, at);
  addCareerEvidence({ nodeId: sql }, { sourceKind: "owner", source: "interview:2026-06-04", passage: `The ${CHANGED} queue was moved.` }, at);
  const client = upsertCareerNode({ kind: "client", name: CLIENT, summary: "A made-up quarry that ordered a cargo frame." }, at);
  addCareerEvidence({ nodeId: sql }, { sourceKind: "owner", source: "interview:2026-06-05", passage: `Built the stock list for ${CLIENT} last spring.` }, at);
  writer.close();

  const db = openTwin(home);
  const ev = (where: string) => `sosia:evidence/${one(db, `SELECT id FROM career_evidence WHERE ${where} ORDER BY id LIMIT 1`)}`;
  const links: Demo["links"] = {
    privateEv: ev(`passage LIKE '%${PRIVATE}%'`),
    describedEv: ev(`passage LIKE '%${DESCRIBED}%'`),
    unmarkedDoc: ev(`passage LIKE '%${UNMARKED_DOC}%'`),
    unmarkedRepo: ev(`passage LIKE '%${UNMARKED_REPO}%'`),
    goes: ev(`passage LIKE '%${GOES}%'`),
    changed: ev(`passage LIKE '%${CHANGED}%'`),
    brazingRepo: ev("source = 'https://code.example/marlo/brazing-jig'"),
    brazingRecording: ev("source = 'episode:circleback:demo-walkthrough'"),
    client: `sosia:fact/${client.id}`,
    employer: `sosia:fact/${one(db, "SELECT id FROM career_nodes WHERE kind = 'employer'")}`,
    planning: `sosia:recording/${one(db, "SELECT id FROM episodes WHERE title = 'Frame shop planning'")}`,
  };
  const choices = openChoices(home);
  chooseSeen(db, choices, links.privateEv, "private");
  chooseSeen(db, choices, links.describedEv, "described");
  chooseSeen(db, choices, links.goes, "public");
  chooseSeen(db, choices, links.changed, "public");
  // A source the owner made public: every repository.
  chooseSourceSeen(choices, "repo", "public");
  // The client's own evidence is public, but the client was never named.
  chooseSeen(db, choices, ev(`passage LIKE '%stock list%'`), "public");
  choices.close();
  db.close();
  // The words behind one public link change after the owner chose: it stops counting.
  const again = new DatabaseSync(path.join(home, "twin.db"));
  again.prepare("UPDATE career_evidence SET passage = ? WHERE id = ?").run(`The ${CHANGED} queue was moved twice.`, Number(links.changed.split("/")[1]));
  again.close();
  return { home, links };
}

const bytesOf = (file: string): Buffer => fs.readFileSync(file);
/** The file holds the words in any case. */
const holds = (file: string, words: string): boolean => bytesOf(file).toString("latin1").toLowerCase().includes(words.toLowerCase());

function copy(home: string, opts: { to?: string } = {}): string {
  const plan = planCopy(home);
  return makeCopy(home, { yes: plan.print, now: NOW, ...opts }).file;
}

describe("what goes into the copy (AC 1)", () => {
  it("holds no byte of a private, described, held, unmarked or changed piece", () => {
    const { home } = demo();
    const file = copy(home);
    expect(file).toBe(publicPath(home));
    expect(holds(file, GOES)).toBe(true);
    for (const marker of [PRIVATE, DESCRIBED, UNMARKED_DOC, UNMARKED_REPO, CHANGED]) expect(holds(file, marker), marker).toBe(false);
    // Held: a recording that may be private, its title, and the evidence that quotes it.
    for (const held of ["Morning errand", "prescription", "Builders' panel", "Steel frames still ride best"]) expect(holds(file, held), held).toBe(false);
    // Unmarked: a recording, an employer and a document nobody chose for.
    for (const unmarked of ["Frame shop planning", "Where are we on the jig planner", "Bramblewick", "old-cv.pdf", "Perl scripts"]) expect(holds(file, unmarked), unmarked).toBe(false);
    // A client nobody said may be named, even inside a public piece's words.
    expect(holds(file, "Zqcorbel")).toBe(false);
    expect(holds(file, "stock list")).toBe(true);
  });

  it("is a new SQLite file of its own, never a cut-down twin", () => {
    const { home } = demo();
    const file = copy(home);
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      expect(Number((db.prepare("PRAGMA application_id").get() as { application_id: number }).application_id)).toBe(PUBLIC_APPLICATION_ID);
      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Array<{ name: string }>).map((row) => row.name);
      expect(tables).toEqual(["about", "pieces", "skills"]);
      expect(Number((db.prepare("PRAGMA freelist_count").get() as { freelist_count: number }).freelist_count)).toBe(0);
    } finally {
      db.close();
    }
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it("holds what the owner offers and how to reach them, once the owner wrote it", () => {
    const { home } = demo();
    setAbout(home, { name: "Marlo Quill", offers: "Custom steel frames and jig planning", reach: "frames@marlo.example" });
    const file = copy(home);
    expect(holds(file, "Custom steel frames")).toBe(true);
    expect(holds(file, "frames@marlo.example")).toBe(true);
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      expect(db.prepare("SELECT name, offers, reach FROM about").get()).toEqual({ name: "Marlo Quill", offers: "Custom steel frames and jig planning", reach: "frames@marlo.example" });
    } finally {
      db.close();
    }
  });

  it("only the owner's own turns of a public recording go, under its title", () => {
    const { home, links } = demo();
    const db = openTwin(home);
    const choices = openChoices(home);
    chooseSeen(db, choices, links.planning, "public");
    choices.close();
    db.close();
    const file = copy(home);
    expect(holds(file, "Frame shop planning")).toBe(true);
    expect(holds(file, "prints the cut list straight from the order")).toBe(true);
    expect(holds(file, "Where are we on the jig planner")).toBe(false);
    expect(holds(file, "Can it print the cut list")).toBe(false);
  });

  it("a named client's public fact goes with its name", () => {
    const { home, links } = demo();
    const db = openTwin(home);
    const choices = openChoices(home);
    nameClient(db, choices, links.client, true);
    chooseSeen(db, choices, links.client, "public");
    choices.close();
    db.close();
    sayYesToAll(home);
    expect(holds(copy(home), "Zqcorbel")).toBe(true);
    const fact = planCopy(home).pieces.find((piece) => piece.link === links.client)!;
    expect(fact.title).toBe(`client: ${CLIENT}`);
    // A client may be one person: the yes screen always points one out.
    expect(fact.people).toContain(CLIENT);
  });
});

describe("a public skill with a private recording behind it (AC 2)", () => {
  it("the skill is there, and the recording, its title and its link are not", () => {
    const { home, links } = demo();
    const plan = planCopy(home);
    const brazing = plan.skills.find((skill) => skill.name === "Brazing");
    expect(brazing).toBeDefined();
    expect(brazing!.pieces).toEqual([links.brazingRepo]);
    expect(brazing!.proof).toBe(3);
    const file = copy(home);
    expect(holds(file, "Brazing jig for lugged frames")).toBe(true);
    for (const gone of ["Workshop walkthrough", "Showed the fillet brazing setup", "demo-walkthrough", "episode:circleback", links.brazingRecording]) expect(holds(file, gone), gone).toBe(false);
  });

  it("evidence the owner made public from a private recording goes without the recording's title or link", () => {
    const { home, links } = demo();
    const db = openTwin(home);
    const choices = openChoices(home);
    chooseSeen(db, choices, links.brazingRecording, "public");
    choices.close();
    db.close();
    const piece = planCopy(home).pieces.find((item) => item.link === links.brazingRecording)!;
    expect(piece.title).toBe("From a recording");
    expect(piece.where).toBeNull();
    const file = copy(home);
    expect(holds(file, "Showed the fillet brazing setup")).toBe(true);
    for (const gone of ["Workshop walkthrough", "demo-walkthrough", "episode:circleback"]) expect(holds(file, gone), gone).toBe(false);
  });

  it("a skill with no public piece behind it is not in the copy", () => {
    const { home } = demo();
    const names = planCopy(home).skills.map((skill) => skill.name);
    // Salesforce is denied; Perl has only an old document; TypeScript has a public repository.
    expect(names).not.toContain("Salesforce");
    expect(names).not.toContain("Perl");
    expect(names).toContain("TypeScript");
  });
});

describe("the owner's yes before the copy is written (AC 3)", () => {
  it("nothing is written without the yes to the plan as it is now", () => {
    const { home } = demo();
    expect(() => makeCopy(home, { yes: "", now: NOW })).toThrow(PublicCopyError);
    expect(() => makeCopy(home, { yes: "not-the-plan", now: NOW })).toThrow(PublicCopyError);
    expect(fs.existsSync(publicPath(home))).toBe(false);
  });

  it("the first plan says what goes in, what stays out, and that no copy was made", () => {
    const { home, links } = demo();
    const plan = planCopy(home);
    expect(plan.changes).toBeNull();
    expect(plan.copies).toEqual([]);
    expect(plan.pieces.map((piece) => piece.link)).toEqual(expect.arrayContaining([links.goes, links.brazingRepo]));
    expect(plan.pieces.find((piece) => piece.link === links.goes)!.words).toContain(GOES);
    expect(plan.out).toMatchObject({ private: expect.any(Number), described: 1, held: expect.any(Number), unmarked: expect.any(Number), changed: 1 });
    expect(plan.out.held).toBeGreaterThan(0);
  });

  it("a changed set shows the difference, and the old yes no longer writes", () => {
    const { home, links } = demo();
    const first = planCopy(home);
    makeCopy(home, { yes: first.print, now: NOW });
    expect(planCopy(home).changes).toEqual({ added: [], removed: [], changed: [], skillsAdded: [], skillsRemoved: [], about: false });
    expect(copiesOf(home).map((item) => item.state)).toEqual(["current"]);

    const db = openTwin(home);
    const choices = openChoices(home);
    chooseSeen(db, choices, links.unmarkedDoc, "public");
    chooseSeen(db, choices, links.goes, "private");
    choices.close();
    db.close();
    const next = planCopy(home);
    expect(next.print).not.toBe(first.print);
    expect(next.changes!.added.map((item) => item.link)).toEqual([links.unmarkedDoc]);
    expect(next.changes!.removed.map((item) => item.link)).toEqual([links.goes]);
    expect(() => makeCopy(home, { yes: first.print, now: NOW })).toThrow(PublicCopyError);
    makeCopy(home, { yes: next.print, now: NOW });
    expect(holds(publicPath(home), UNMARKED_DOC)).toBe(true);
    expect(holds(publicPath(home), GOES)).toBe(false);
  });
});

describe("taking back and forgetting (AC 4)", () => {
  async function notes(home: string): Promise<{ link: string; evidence: string }> {
    const added = await addFile(home, { name: "frame-notes.md", bytes: Buffer.from(["Frame notes", `I braze ${GOES}x lugs by hand.`].join("\n")) }, { now: NOW });
    expect(suggestFromLines(home, { document: added.id, from: 2, change: { do: "fact", kind: "skill", name: "Lug brazing" } }, { now: NOW })).toBe("added");
    const db = openTwin(home);
    const waiting = listSuggestions(db, "waiting").find((s) => s.change.name === "Lug brazing")!;
    db.close();
    accept(home, [waiting.id], { now: NOW });
    const twin = openTwin(home);
    const evidence = `sosia:evidence/${one(twin, "SELECT id FROM career_evidence WHERE source LIKE ?", `sosia:document/${added.id}#%`)}`;
    const choices = openChoices(home);
    chooseSeen(twin, choices, evidence, "public");
    choices.close();
    twin.close();
    return { link: `sosia:document/${added.id}`, evidence };
  }

  it("a forgotten piece is gone from the copy in the folder, and a copy elsewhere is out of date", async () => {
    const { home: realHome } = demo();
    // A linked ancestor and its resolved path still identify the same own copy.
    const home = path.join(dir, "linked-home");
    fs.symlinkSync(realHome, home, "dir");
    const piece = await notes(home);
    const elsewhere = path.join(dir, "site", "public.db");
    copy(home);
    copy(home, { to: elsewhere });
    expect(holds(publicPath(home), `${GOES}x`)).toBe(true);
    expect(holds(elsewhere, `${GOES}x`)).toBe(true);

    // Said before the yes, as it is after (PANT-4348). The copy in the folder is Sosia's to write again.
    expect(whatGoes(home, piece.link).publicCopies).toEqual([expect.objectContaining({ file: elsewhere, state: "replace", goes: 2 })]);
    expect(forget(fs.realpathSync(home), piece.link, { now: NOW }).publicCopies).toEqual([expect.objectContaining({ file: elsewhere, state: "replace", goes: 2 })]);
    // Forgetting leaves nothing of the source in the twin's folder: the copy there is made again without it.
    expect(holds(publicPath(home), `${GOES}x`)).toBe(false);
    expect(holds(publicPath(home), GOES)).toBe(true);
    const states = Object.fromEntries(copiesOf(home).map((item) => [item.file, item]));
    expect(states[publicPath(home)]).toMatchObject({ state: "current" });
    // The forgotten line and the skill only it backed.
    expect(states[elsewhere]).toMatchObject({ state: "replace", goes: 2 });
    expect(planCopy(home).pieces.some((item) => item.link === piece.evidence)).toBe(false);
  });

  it("names a copy elsewhere also when the source carried only the yes to a fact in it", async () => {
    const { home } = demo();
    const choices = openChoices(home);
    chooseSourceSeen(choices, "linkedin", "public");
    choices.close();
    const added = await addFile(home, { name: "torch-notes.md", bytes: Buffer.from("Torch notes\nTIG welding, two winters of it.\n") }, { now: NOW });
    expect(suggestFromLines(home, { document: added.id, from: 2, change: { do: "fact", kind: "skill", name: "TIG welding" } }, { now: NOW })).toBe("added");
    const db = openTwin(home);
    const waiting = listSuggestions(db, "waiting").find((s) => s.change.name === "TIG welding")!;
    db.close();
    accept(home, [waiting.id], { now: NOW });
    expect(planCopy(home).skills.map((skill) => skill.name)).toContain("TIG welding");
    const elsewhere = path.join(dir, "site", "public.db");
    copy(home, { to: elsewhere });
    const link = `sosia:document/${added.id}`;
    // The document is private and in no copy; the skill's yes goes with it.
    expect(whatGoes(home, link).publicCopies).toEqual([expect.objectContaining({ file: elsewhere, state: "replace" })]);
    expect(forget(home, link, { now: NOW }).publicCopies).toEqual([expect.objectContaining({ file: elsewhere, state: "replace" })]);
    expect(planCopy(home).skills.map((skill) => skill.name)).not.toContain("TIG welding");
  });

  it("taking a piece back marks every copy that holds it as to be replaced", () => {
    const { home, links } = demo();
    copy(home);
    const db = openTwin(home);
    const choices = openChoices(home);
    chooseSeen(db, choices, links.goes, "private");
    choices.close();
    db.close();
    expect(copiesOf(home)).toEqual([expect.objectContaining({ file: publicPath(home), state: "replace", goes: 1 })]);
    copy(home);
    expect(copiesOf(home)).toEqual([expect.objectContaining({ state: "current", goes: 0 })]);
    expect(holds(publicPath(home), GOES)).toBe(false);
  });

  it("a copy that lacks something newly public is behind, not to be replaced", () => {
    const { home, links } = demo();
    copy(home);
    const db = openTwin(home);
    const choices = openChoices(home);
    chooseSeen(db, choices, links.unmarkedDoc, "public");
    choices.close();
    db.close();
    expect(copiesOf(home)).toEqual([expect.objectContaining({ state: "behind", goes: 0 })]);
  });
});

/** The owner says yes to every fact. */
function sayYesToAll(home: string): void {
  const db = new DatabaseSync(path.join(home, "twin.db"));
  db.exec("UPDATE career_nodes SET confirmation_state = 'owner_confirmed'");
  db.close();
}

describe("only what the owner said yes to (PANT-4349)", () => {
  it("keeps a waiting skill or fact out, names it to the owner, and lets it in after the yes", () => {
    const { home, links } = demo();
    const choices = openChoices(home);
    for (const source of ["facts", "document", "linkedin"] as const) chooseSourceSeen(choices, source, "public");
    choices.close();
    // A skill with a public proof that the owner has not said yes to.
    const writer = new DatabaseSync(path.join(home, "twin.db"));
    writer.exec("UPDATE career_nodes SET confirmation_state = 'proposed' WHERE kind = 'skill' AND name = 'Brazing'");
    writer.close();
    const db = openTwin(home);
    const open = (db.prepare("SELECT id, name FROM career_nodes WHERE confirmation_state <> 'owner_confirmed' AND invalidated_at IS NULL").all() as Array<{ id: number; name: string }>).map((row) => ({ link: `sosia:fact/${row.id}`, name: row.name }));
    db.close();
    const before = planCopy(home);
    expect(before.waiting.length).toBeGreaterThan(0);
    expect(before.out.unconfirmed).toBe(before.waiting.length);
    expect(new Set(before.waiting.map((item) => item.link)).size).toBe(before.waiting.length);
    const going = new Set([...before.skills.map((skill) => skill.link), ...before.pieces.map((piece) => piece.link)]);
    for (const item of open) expect(going.has(item.link), item.name).toBe(false);
    expect(before.skills.every((skill) => skill.confirmed)).toBe(true);
    const names = new Set(before.skills.map((skill) => skill.name));
    for (const piece of before.pieces) for (const skill of piece.skills) expect(names.has(skill)).toBe(true);
    sayYesToAll(home);
    const after = planCopy(home);
    expect(after.waiting).toEqual([]);
    expect(after.pieces.map((piece) => piece.link)).toContain(links.employer);
    expect(names).not.toContain("Brazing");
    expect(open.map((item) => item.name)).toContain("Brazing");
    expect(after.skills.map((skill) => skill.name)).toContain("Brazing");
  });
});

describe("an earlier copy, once a yes is gone", () => {
  it("must be replaced, and the plan says in words what comes out", () => {
    const { home, links } = demo();
    const choices = openChoices(home);
    chooseSourceSeen(choices, "recordings", "public");
    choices.close();
    copy(home);
    const db = new DatabaseSync(path.join(home, "twin.db"));
    db.exec("UPDATE career_nodes SET confirmation_state = 'inferred' WHERE name = 'Brazing'");
    db.close();
    const back = openTwin(home);
    const again = openChoices(home);
    chooseSeen(back, again, links.brazingRecording, "private");
    again.close();
    back.close();
    const plan = planCopy(home);
    expect(plan.copies[0]!.state).toBe("replace");
    expect(plan.changes!.skillsRemoved).toEqual(["Brazing"]);
    const gone = plan.changes!.removed.find((item) => item.link === links.brazingRecording)!;
    expect(gone.from).toBe("A recording");
    expect(gone.words).toBeTruthy();
  });

  it("does not say a fact waits when the owner said no to it", () => {
    const { home, links } = demo();
    const choices = openChoices(home);
    chooseSourceSeen(choices, "facts", "public");
    choices.close();
    expect(planCopy(home).waiting.map((item) => item.link)).toContain(links.employer);
    const db = new DatabaseSync(path.join(home, "twin.db"));
    addCareerEvidence({ nodeId: Number(links.employer.split("/")[1]) }, { sourceKind: "owner", source: "interview:2026-06-09", passage: "I never worked there.", stance: "denies", ownerConfirmed: true }, { db, now: NOW });
    db.close();
    const plan = planCopy(home);
    expect(plan.waiting.map((item) => item.link)).not.toContain(links.employer);
    expect(plan.pieces.map((piece) => piece.link)).not.toContain(links.employer);
  });
});

describe("other people in a piece (AC 5)", () => {
  it.each(["inferred", "taken back"])("still names a person that an import took for a company: %s", (how) => {
    const { home, links } = demo();
    const db = new DatabaseSync(path.join(home, "twin.db"));
    const node = upsertCareerNode({ kind: "employer", name: "Ada Fenwick" }, { db, now: NOW });
    if (how === "taken back") db.prepare("UPDATE career_nodes SET confirmation_state = 'owner_confirmed', invalidated_at = ? WHERE id = ?").run(NOW, node.id);
    db.close();
    expect(planCopy(home).pieces.find((item) => item.link === links.brazingRepo)!.people).toContain("Ada Fenwick");
  });

  it("takes a small word for an opening only where a sentence opens", () => {
    const { home, links } = demo();
    const db = new DatabaseSync(path.join(home, "twin.db"));
    upsertCareerNode({ kind: "project", name: "Cargo Bench" }, { db, now: NOW });
    db.prepare("UPDATE career_evidence SET passage = ? WHERE id = ?").run("Drawn with An Nguyen and My Tran. My Tran cut it. Paired with In Park. The Cargo Bench holds it.", Number(links.brazingRepo.split("/")[1]));
    db.close();
    sayYesToAll(home);
    expect(planCopy(home).pieces.find((item) => item.link === links.brazingRepo)!.people).toEqual(["An Nguyen", "My Tran", "In Park"]);
  });

  it("names another person in a piece shown for the yes", () => {
    const { home, links } = demo();
    const piece = planCopy(home).pieces.find((item) => item.link === links.brazingRepo)!;
    expect(piece.people).toContain("Ada Fenwick");
  });

  it("does not take a company, a project or a bit of a title for a person (PANT-4346)", () => {
    const { home, links } = demo();
    const db = openTwin(home);
    const choices = openChoices(home);
    chooseSourceSeen(choices, "facts", "public");
    chooseSourceSeen(choices, "recordings", "public");
    const company = (db.prepare("SELECT name FROM career_nodes WHERE kind = 'employer'").get() as { name: string }).name;
    choices.close();
    db.close();
    sayYesToAll(home);
    const { pieces } = planCopy(home);
    expect(pieces.map((piece) => piece.link)).toContain(links.employer);
    const people = new Set(pieces.flatMap((piece) => piece.people));
    expect(people).toContain("Ada Fenwick");
    expect(people).not.toContain(company);
    expect([...people].filter((name) => /^(From|The|In|With)\b/.test(name))).toEqual([]);
  });

  it("never points at the owner's own name", () => {
    const { home, links } = demo();
    const db = openTwin(home);
    const choices = openChoices(home);
    chooseSeen(db, choices, links.planning, "public");
    choices.close();
    db.close();
    const plan = planCopy(home);
    for (const piece of plan.pieces) expect(piece.people).not.toContain("Marlo Quill");
  });
});
