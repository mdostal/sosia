// What a yes to a certificate covered (src/certificate-shown.ts): its whole life, in every order up to four steps, and
// what is no hold at all. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeBackup } from "../backup.ts";
import { forget } from "../forget.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { JoinError } from "../join.ts";
import { certificateDetails, linkedCertificates } from "../linked-certificates.ts";
import { opened } from "../opened.ts";
import { listFacts, type FactRow } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, addOwnFact, addTranscript, DecisionError, sayYesToFact, suggest, takeBack, write } from "../record.ts";
import { answerSameName, sameNames, takeBackSameName } from "../same-name.ts";
import { prove, resumeFacts } from "../twin.ts";

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW };
const NAME = "Wheel throwing", PAPER = "Ember Hall certifies that Marlo Quill passed Wheel throwing in Feb 2018, number EH-4471, good to Feb 2021.";
const FULL = { issuer: "Ember Hall", number: "EH-4471", from: "2018-02", to: "2021-02" }, NONE = { issuer: null, number: null, from: null, to: null };
const SECRET = /Ember|EH-4471|2018|2021/;

let root: string;
beforeEach(() => void (root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-covered-"))));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function newTwin(name = "twin", owner = ["Marlo Quill"]): string {
  const home = path.join(root, name), db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(owner));
  db.close();
  return home;
}
function read<T>(file: string, work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return work(db); } finally { db.close(); }
}
const inTwin = <T>(home: string, work: (db: DatabaseSync) => T): T => read(twinDbPath(home), work);
const paper = (home: string, name: string, text: string) => addDocument(home, { name, text }, at);
type Source = { source: string; passage: string };
const plant = (home: string, sources: Source[], more: { issuer?: string; credentialId?: string; validFrom?: string; validTo?: string } = { issuer: FULL.issuer, credentialId: FULL.number, validFrom: FULL.from, validTo: FULL.to }): number =>
  write(home, (db) => {
    const { issuer, credentialId, ...dates } = more;
    const node = upsertCareerNode({ kind: "certification", name: NAME, ...dates, attributes: { ...(issuer ? { issuer } : {}), ...(credentialId ? { credentialId } : {}) } }, { db, ...at });
    for (const one of sources) addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", ...one }, { db, ...at });
    return node.id;
  });
const rowOf = (db: DatabaseSync, id: number): FactRow | undefined => listFacts(db, { one: id }).items[0];
const details = (row: FactRow | undefined) => row && { issuer: row.issuer, number: row.certificate!.credentialId, from: row.from, to: row.to };
/** A yes to a suggestion of a new shown paper that only names the certificate. */
function yesWithPaper(home: string, n: number, target?: number): { doc: string; suggestion: number; fact: number } {
  const { link } = paper(home, `more-${n}.txt`, `Courses of Marlo Quill, list ${n}\nAlso: ${NAME}`);
  suggest(home, { change: { do: "fact", kind: "certification", name: NAME }, passage: `Also: ${NAME}`, source: `${link}#line=2` }, at);
  const suggestion = inTwin(home, (db) => Number((db.prepare("SELECT MAX(id) AS id FROM suggestions WHERE state = 'waiting'").get() as { id: number }).id));
  const [done] = accept(home, [suggestion], { ...at, ...(target === undefined ? {} : { target }) });
  return { doc: link, suggestion, fact: Number(done!.link.split("/")[1]) };
}

describe("gone is not held", () => {
  const RECORDINGS: Array<[string, (home: string) => string]> = [
    ["a recording that is not here", () => "sosia:recording/77"],
    ["an episode that is not here", () => "episode:circleback:gone-1"],
    ["a recording without a transcript", (home) => {
      const { link } = addTranscript(home, { name: "Studio talk", text: "Marlo Quill: I passed it.\nJuno Pell: Good." }, at);
      write(home, (db) => { const id = Number(link.split("/")[2] ?? link.split("/").at(-1)); db.prepare("DELETE FROM passages WHERE recording_id = ?").run(id); db.prepare("DELETE FROM held_recordings WHERE recording_id = ?").run(id); });
      return link;
    }],
    ["a recording where nobody is named as the owner", (home) => (addTranscript(home, { name: "Studio talk", text: "Speaker 1: I passed it.\nSpeaker 2: Good." }, at)).link],
  ];
  it.each(RECORDINGS)("%s takes nothing from a certificate: before the yes, after it, and with a yes that kept no record", (_what, make) => {
    for (const way of ["no yes", "yes", "older yes"] as const) {
      const home = newTwin(way.replace(" ", "-")), list = paper(home, "list.txt", "Kiln and wheel\nWheel throwing and much else");
      const id = plant(home, [{ source: `${list.link}#line=2`, passage: "Wheel throwing and much else" }, { source: make(home), passage: "I passed it" }]);
      if (way !== "no yes") sayYesToFact(home, id, at);
      if (way === "older yes") write(home, (db) => void db.prepare("UPDATE career_nodes SET attributes = json_remove(attributes, '$.ownerSaw') WHERE id = ?").run(id));
      const skill = write(home, (db) => {
        const made = upsertCareerNode({ kind: "skill", name: "Pottery", confirmationState: "owner_confirmed" }, { db, ...at });
        linkCareerNodes({ fromId: made.id, toId: id, relation: "evidenced_by", confirmationState: "owner_confirmed" }, { db, ...at });
        return made.id;
      });
      inTwin(home, (db) => {
        expect(db.prepare("SELECT COUNT(*) AS n FROM paper_holds WHERE state <> 'free'").get()).toEqual({ n: 0 });
        expect(details(rowOf(db, id)), way).toEqual(FULL);
        expect(opened(db, id)!.fact).toMatchObject({ from: FULL.from, to: FULL.to });
        expect(certificateDetails(db, id)).toEqual({ words: "Given by Ember Hall; Earned 2018-02; Ran out in 2021-02", date: "2018-02" });
        if (way === "no yes") return;
        expect(linkedCertificates(db, skill)).toEqual([{ link: `sosia:fact/${id}`, name: NAME, issuer: FULL.issuer, validFrom: FULL.from, validTo: FULL.to }]);
        expect(JSON.stringify(prove(db, "Pottery"))).not.toMatch(/datesHeld|not shown/);
        expect(resumeFacts(db, "Pottery").facts.find((one) => one.kind === "certification")).toMatchObject({ issuer: FULL.issuer, validFrom: FULL.from, validTo: FULL.to });
      });
    }
  });
});

describe("nothing is said to be held where nothing is", () => {
  it("a recording that is gone leaves an empty giver and number not on file", () => {
    const home = newTwin(), list = paper(home, "list.txt", "Kiln and wheel\nWheel throwing and much else");
    const id = plant(home, [{ source: `${list.link}#line=2`, passage: "Wheel throwing and much else" }, { source: "sosia:recording/77", passage: "I passed it" }], {});
    expect(inTwin(home, (db) => [rowOf(db, id)!.certificateSeen, opened(db, id)!.head.certificate!.seen])).toEqual(Array(2).fill({ version: "none", issuer: "none", number: "none", paper: "none" }));
  });
});

describe("a held paper is never said to be not on file", () => {
  const seen = (home: string, id: number) => inTwin(home, (db) => ({ row: rowOf(db, id)!.certificateSeen!.paper, page: opened(db, id)!.head.certificate!.seen.paper, all: JSON.stringify([rowOf(db, id), opened(db, id)]) }));
  it("after it was joined in by 'are these one?' and is held again, and tells nothing of what it says", () => {
    const { home, kept, held } = joinedTwin();
    answerSameName(home, kept, held.fact, true, at);
    expect(seen(home, kept).row).toBe("there");
    holdPaper(home, held.paper);
    const now = seen(home, kept);
    expect(now).toMatchObject({ row: "not_shown", page: "not_shown" });
    expect(now.all).not.toMatch(SECRET);
    expect(now.all).not.toContain("secret-wheel");
    releasePaper(home, held.paper);
    expect(seen(home, kept).row).toBe("there");
  });
  it.each([
    ["a certificate without a giver", ["Marlo Quill"], PAPER, "secret-wheel.txt", "not_shown"],
    ["no owner's name on file", [], PAPER, "secret-wheel.txt", "not_shown"],
    ["its giver calls it a certificate of its own", ["Marlo Quill"], "Ember Hall Certificate\nMarlo Quill\nWheel throwing", "secret-wheel.txt", "not_shown"],
    ["a held resume is no certificate", ["Marlo Quill"], "Marlo Quill\nWork experience\nWheel throwing", "secret.txt", "none"],
    ["nor is a list of several", ["Marlo Quill"], "Marlo Quill\nCertificates: Wheel throwing, Glazing", "secret.txt", "none"],
    ["nor is a page that only names it", ["Marlo Quill"], "Notes of Marlo Quill\nIn spring I passed Wheel throwing at last, and the glazing room was cold.", "secret.txt", "none"],
    ["also when it calls it a certificate", ["Marlo Quill"], "Marlo Quill wrote that the certificate for Wheel throwing hangs in the hall beside the door.", "secret.txt", "none"],
    ["one that has no name on it may be theirs", ["Marlo Quill"], "Ember Hall Certificate\nWheel throwing", "secret.txt", "not_shown"],
    ["and one with a middle initial", ["Marlo Quill"], "Certificate of Completion\nMarlo J. Quill\nWheel throwing", "secret.txt", "not_shown"],
    ["also when it is made out to them that way", ["Marlo Quill"], "This is to certify that\nMarlo J. Quill\nhas completed\nWheel throwing", "secret.txt", "not_shown"],
    ["and one that puts the family name first", ["Marlo Quill"], "Awarded to Quill, Marlo\nWheel throwing", "secret.txt", "not_shown"],
    ["or has only the first letter", ["Marlo Quill"], "Awarded to M. Quill\nWheel throwing", "secret.txt", "not_shown"],
    ["but a card with the two names on lines of their own can be one", ["Marlo Quill"], "Ember Hall\nWheel throwing\nMarlo Quill", "secret.txt", "not_shown"],
    ["nor one made out to somebody else", ["Marlo Quill"], "Awarded to Juno Pell\nWheel throwing", "secret.txt", "none"],
  ])("%s", (_what, owner, text, file, paperSeen) => {
    const home = newTwin("twin", owner), list = paper(home, "list.txt", "On the list: Wheel throwing"), own = paper(home, file, text);
    const id = plant(home, [{ source: list.link, passage: "On the list: Wheel throwing" }, { source: own.link, passage: "Wheel throwing" }], {});
    holdPaper(home, own.id);
    expect(seen(home, id)).toMatchObject({ row: paperSeen, page: paperSeen });
  });
  it("one the owner typed without a giver, with its paper found later", () => {
    const home = newTwin(), id = addOwnFact(home, { do: "fact", kind: "certification", name: NAME }, at).id, own = paper(home, "secret-wheel.txt", PAPER);
    const fact = inTwin(home, (db) => Number((db.prepare("SELECT id FROM career_nodes WHERE kind = 'certification'").get() as { id: number }).id));
    expect(id).toBeGreaterThan(0);
    write(home, (db) => void addCareerEvidence({ nodeId: fact }, { sourceKind: "document", source: `${own.link}#line=1`, passage: PAPER }, { db, ...at }));
    holdPaper(home, own.id);
    expect(seen(home, fact)).toMatchObject({ row: "not_shown", page: "not_shown" });
  });
});

/** A certificate known only from its own paper, and beside it the one the owner said yes to while that paper was held. Both show now. */
function joinedTwin(name = "twin") {
  const home = newTwin(name), own = paper(home, "secret-wheel.txt", PAPER);
  const fact = plant(home, [{ source: `${own.link}#line=1`, passage: PAPER }]);
  holdPaper(home, own.id);
  const first = yesWithPaper(home, 0);
  expect(first.fact).not.toBe(fact);
  releasePaper(home, own.id);
  return { home, kept: first.fact, first, held: { fact, paper: own.id, link: own.link } };
}

/** Every record in a file: tied to a yes that stands and to a detail that is there, and with nothing in it that says a detail. */
function expectSound(file: string): void {
  read(file, (db) => {
    for (const { id, state, attributes, from, to } of db.prepare("SELECT id, confirmation_state AS state, attributes, valid_from AS 'from', valid_to AS 'to' FROM career_nodes").all() as Array<{ id: number; state: string; attributes: string; from: string | null; to: string | null }>) {
      const { ownerSaw, issuer, credentialId } = JSON.parse(attributes) as { ownerSaw?: Array<{ by: number; mark: string; saw: Record<string, number> }>; issuer?: string; credentialId?: string };
      if (ownerSaw === undefined) continue;
      expect(state, `fact ${id}`).toBe("owner_confirmed");
      for (const { by, mark, saw, ...rest } of ownerSaw) {
        expect(rest).toEqual({});
        expect(mark).toMatch(/^[0-9a-f]{12}$/);
        if (by) expect(db.prepare("SELECT state FROM suggestions WHERE id = ?").get(by)).toEqual({ state: "yes" });
        for (const [field, upTo] of Object.entries(saw)) {
          expect({ issuer, credentialId, from, to }[field], `${field} of fact ${id}`).toBeTruthy();
          expect(field === "from" || field === "to" ? [4, 7, 10] : [1]).toContain(upTo);
        }
      }
    }
  });
}

it("the record of a yes says which details there were, and nothing of what they are", () => {
  const entries = [FULL, { issuer: "Kiln Board", number: "KB-9", from: "1999-05", to: "2001-11" }].map((details, i) => {
    const home = newTwin(`twin-${i}`), id = plant(home, [], { issuer: details.issuer, credentialId: details.number, validFrom: details.from, validTo: details.to });
    sayYesToFact(home, id, at);
    return inTwin(home, (db) => JSON.parse(String((db.prepare("SELECT attributes FROM career_nodes WHERE id = ?").get(id) as { attributes: string }).attributes)).ownerSaw[0] as { mark: string; saw: object });
  });
  expect(entries[0]!.saw).toEqual({ issuer: 1, credentialId: 1, from: 7, to: 7 });
  expect(entries[1]).toEqual(entries[0]);
});

it("a detail that is changed by anybody is not covered any more; one that only got more exact stays as it was seen", async () => {
  const home = newTwin(), list = paper(home, "list.txt", "On the list: Wheel throwing"), own = paper(home, "secret-wheel.txt", PAPER);
  const id = plant(home, [{ source: list.link, passage: "On the list: Wheel throwing" }, { source: own.link, passage: PAPER }], { issuer: "Old Hall", validFrom: "2018" });
  sayYesToFact(home, id, at);
  write(home, (db) => void db.prepare("UPDATE career_nodes SET valid_from = '2018-02', attributes = json_set(attributes, '$.issuer', 'Ember Hall') WHERE id = ?").run(id));
  holdPaper(home, own.id);
  expect(inTwin(home, (db) => details(rowOf(db, id)))).toEqual({ ...NONE, from: "2018" });
  expectSound(twinDbPath(home));
});

it("a yes that came with a paper goes with that paper: the details of the held one do not show on the row that waits again", async () => {
  const home = newTwin(), list = paper(home, "list.txt", "On the list: Wheel throwing"), own = paper(home, "secret-wheel.txt", PAPER);
  const id = plant(home, [{ source: list.link, passage: "On the list: Wheel throwing" }, { source: own.link, passage: PAPER }]);
  const yes = yesWithPaper(home, 1);
  expect(yes.fact).toBe(id);
  snapshot(home);
  await makeBackup({ home, now: new Date(NOW) });
  forget(home, yes.doc, at);
  holdPaper(home, own.id);
  expect(inTwin(home, (db) => ({ confirmed: rowOf(db, id)!.confirmed, ...details(rowOf(db, id)) }))).toEqual({ confirmed: false, ...NONE });
  for (const file of filesOf(home)) expectSound(file);
});

/** An older copy of the twin, as an upgrade leaves it: forgetting rewrites it too. */
const snapshot = (home: string): void => fs.copyFileSync(twinDbPath(home), path.join(home, "twin.db.before-format-3-2026-06-30T10-00-00Z"));
const everyFile = (home: string): string[] => (fs.readdirSync(home, { recursive: true }) as string[]).map((one) => path.join(home, one)).filter((one) => fs.statSync(one).isFile());
/** The twin and its older copies. */
const filesOf = (home: string): string[] => everyFile(home).filter((one) => /^twin\.db(?:\.before-format-.*Z)?$/.test(path.basename(one)));

// The plain expectation, kept beside the twin. A detail shows when nothing is held, or a standing yes covered it; the
// shown papers here only name the certificate, so none of them says a detail. A yes to the fact itself goes with any of
// its sources that is forgotten (forget-twin.ts, `yesToo`).
interface World { joins: boolean; fact: number; other: number | null; paper: { id: number; link: string } }
interface Plain { held: boolean; joined: number | null; forgotten: boolean; yeses: Array<{ doc: string | null; suggestion: number | null; covers: boolean }>; n: number }
const STEPS = ["yes", "take back", "hold", "let go", "join", "undo the join", "forget the paper", "forget the yes"] as const;
type Step = (typeof STEPS)[number];

const there = (world: World, now: Plain): boolean => !now.forgotten && (!world.joins || now.joined !== null);
const shows = (world: World, now: Plain): boolean => there(world, now) && (!now.held || now.yeses.some((one) => one.covers));

/** Takes one step on the twin and on the plain expectation. False when it cannot be taken here. */
function take(home: string, world: World, now: Plain, step: Step): boolean {
  const last = now.yeses.at(-1);
  switch (step) {
    case "yes": {
      const covers = shows(world, now);
      if (!now.yeses.length) { sayYesToFact(home, world.fact, at); now.yeses.push({ doc: null, suggestion: null, covers }); return true; }
      const made = yesWithPaper(home, (now.n += 1), world.joins ? world.fact : undefined);
      expect(made.fact).toBe(world.fact);
      now.yeses.push({ doc: made.doc, suggestion: made.suggestion, covers });
      return true;
    }
    case "take back":
      if (last?.suggestion == null || now.yeses.length < 2) return false;
      takeBack(home, last.suggestion);
      now.yeses.pop();
      return true;
    case "hold":
      if (now.held || now.forgotten) return false;
      holdPaper(home, world.paper.id);
      return (now.held = true);
    case "let go":
      if (!now.held || now.forgotten) return false;
      releasePaper(home, world.paper.id);
      now.held = false;
      return true;
    case "join":
      if (!world.joins || now.joined !== null || now.held || now.forgotten) return false;
      expect(inTwin(home, sameNames)).toHaveLength(1);
      now.joined = answerSameName(home, world.fact, world.other!, true, at).join!;
      return true;
    case "undo the join":
      if (now.joined === null || now.forgotten) return false;
      takeBackSameName(home, { join: now.joined }, at);
      now.joined = null;
      return true;
    case "forget the paper":
      if (now.forgotten) return false;
      snapshot(home);
      forget(home, world.paper.link, at);
      now.forgotten = true;
      now.yeses = now.yeses.filter((one) => one.doc !== null);
      now.held = false;
      return true;
    case "forget the yes":
      if (last?.doc == null || now.yeses.length < 2) return false;
      snapshot(home);
      forget(home, last.doc, at);
      now.yeses.pop();
      now.yeses = now.yeses.filter((one) => one.doc !== null);
      return true;
  }
}

function check(home: string, world: World, now: Plain, trail: string): void {
  inTwin(home, (db) => {
    const row = rowOf(db, world.fact), raw = db.prepare("SELECT valid_from AS 'from', valid_to AS 'to', json_extract(attributes, '$.issuer') AS issuer, json_extract(attributes, '$.credentialId') AS number FROM career_nodes WHERE id = ?").get(world.fact);
    // Forgotten with nothing left to say it: the row has what it has, and nothing of it is hidden.
    if (now.forgotten) {
      if (world.joins) {
        expect(raw, trail).toEqual(NONE);
        expect(JSON.stringify([db.prepare("SELECT undo, what, sources FROM suggestions").all(), db.prepare("SELECT moved FROM joins").all(), db.prepare("SELECT attributes FROM career_nodes").all()]), trail).not.toMatch(/Ember|EH-4471/);
        for (const file of everyFile(home)) expect(fs.readFileSync(file).includes("EH-4471"), `${trail}: ${path.basename(file)}`).toBe(false);
      }
      if (row) expect(details(row), trail).toEqual({ ...raw });
      return;
    }
    expect(row, trail).toBeDefined();
    expect(details(row), trail).toEqual(shows(world, now) ? FULL : NONE);
    expect(row!.confirmed, trail).toBe(now.yeses.length > 0);
    expect(row!.certificateSeen!.paper, trail).toBe(!there(world, now) ? "none" : now.held ? "not_shown" : "there");
    const words = certificateDetails(db, world.fact)!.words;
    if (shows(world, now)) expect(words, trail).toMatch(SECRET); else expect(JSON.stringify([words, row, opened(db, world.fact)]), trail).not.toMatch(SECRET);
    if (world.other !== null && now.joined === null) expect(details(rowOf(db, world.other)), trail).toEqual(now.held ? undefined : FULL);
  });
  for (const file of trail.includes("forget") ? filesOf(home) : [twinDbPath(home)]) expectSound(file);
}

describe("every order of yes, take back, hold, let go, join, undo the join and forget, up to four steps", () => {
  const worlds: Array<[string, (name: string) => { home: string; world: World; now: Plain }]> = [
    ["a certificate on a shown list and on its own paper", (name) => {
      const home = newTwin(name), list = paper(home, "list.txt", "On the list: Wheel throwing"), own = paper(home, "secret-wheel.txt", PAPER);
      const fact = plant(home, [{ source: list.link, passage: "On the list: Wheel throwing" }, { source: own.link, passage: PAPER }]);
      return { home, world: { joins: false, fact, other: null, paper: own }, now: { held: false, joined: null, forgotten: false, yeses: [], n: 0 } };
    }],
    ["one the owner said yes to beside the one that was held", (name) => {
      const { home, kept, first, held } = joinedTwin(name);
      return { home, world: { joins: true, fact: kept, other: held.fact, paper: { id: held.paper, link: held.link } }, now: { held: false, joined: null, forgotten: false, yeses: [{ doc: first.doc, suggestion: first.suggestion, covers: false }], n: 0 } };
    }],
  ];
  for (const [what, make] of worlds) it.each(STEPS)(`${what}: first %s`, (first) => {
    const start = make("start");
    let walked = 0;
    const walk = (home: string, now: Plain, trail: Step[], next: readonly Step[]): void => {
      for (const step of next) {
        const copy = `${home}-${STEPS.indexOf(step)}`, then = structuredClone(now), name = [...trail, step].join(", ");
        fs.cpSync(home, copy, { recursive: true });
        let taken = false;
        try {
          taken = take(copy, start.world, then, step);
        } catch (error) {
          // The twin says no to an order that rests on something later; then nothing may have changed.
          if (!(error instanceof DecisionError || error instanceof JoinError)) throw new Error(name, { cause: error });
          check(copy, start.world, now, `${name} (refused)`);
        }
        if (taken) {
          walked += 1;
          check(copy, start.world, then, name);
          if (trail.length < 3) walk(copy, then, [...trail, step], STEPS);
        }
        fs.rmSync(copy, { recursive: true, force: true });
      }
    };
    walk(start.home, start.now, [], [first]);
    if (["yes", "hold", "forget the paper"].includes(first) || (start.world.joins && first === "join")) expect(walked).toBeGreaterThan(3);
  }, 120_000);
});

it("a yes that was lost to forgetting does not come back with a later one that is taken back", () => {
  const home = newTwin(), list = paper(home, "list.txt", "On the list: Wheel throwing"), own = paper(home, "secret-wheel.txt", PAPER);
  const id = plant(home, [{ source: list.link, passage: "On the list: Wheel throwing" }, { source: own.link, passage: PAPER }]);
  sayYesToFact(home, id, at);
  const first = yesWithPaper(home, 1), second = yesWithPaper(home, 2);
  holdPaper(home, own.id);
  forget(home, second.doc, at);
  expect(inTwin(home, (db) => details(rowOf(db, id)))).toEqual(FULL);
  takeBack(home, first.suggestion);
  expect(inTwin(home, (db) => details(rowOf(db, id)))).toEqual(NONE);
});
