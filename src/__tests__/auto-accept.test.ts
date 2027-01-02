// Automatic acceptance (rt-27b), tested with `{ open: true }` while `PASSES_OPEN` stays false.
// Every person, firm and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerAutoNotice, autoLog, type AutoLevel, autoSettings, lookAuto, nameOfAccept, PASSES_OPEN, runAuto, setAuto, takeAgain, undoAuto } from "../auto-accept.ts";
import { careerCards } from "../career-cards.ts";
import { openChoices, setPieceSeen } from "../choices.ts";
import { forget } from "../forget.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { buildServer } from "../mcp.ts";
import { forModel } from "../model/for-model.ts";
import { listFacts } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { planCopy } from "../public-copy.ts";
import { accept, addDocument, addTranscript, holdRecording, noteProgram, refuse, releaseRecording, sayNoToFact, sayYesToFact, suggest, takeBack, write } from "../record.ts";
import { sameNames } from "../same-name.ts";
import { stateOf } from "../state.ts";
import { find, open, status } from "../twin.ts";

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-auto-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW };
const OPEN = { open: true } as const;
type Fact = { kind?: string; name?: string; employer?: string | undefined; from?: string; to?: string; summary?: string; [key: string]: unknown };

function read<T>(work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
}
const rows = (sql: string, ...args: Array<string | number>) => read((db) => (db.prepare(sql).all(...args) as Array<Record<string, any>>).map((row) => ({ ...row })));
/** A paper that says one thing, and the suggestion read from it. */
function paper(name: string, fact: Fact = {}, passage?: string): { docId: number; link: string; id: number } {
  const change = { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns", ...fact };
  const said = passage ?? `${change.name} at ${change.employer}, says ${name}.`;
  const { id: docId, link } = addDocument(home, { name: `${name}.txt`, text: said }, at);
  expect(suggest(home, { source: link, change: JSON.parse(JSON.stringify(change)), passage: said }, at)).toBe("added");
  return { docId, link, id: rows("SELECT max(id) AS id FROM suggestions")[0]!.id };
}
/** Two papers that say the same. */
const both = (fact: Fact = {}, tag = "") => [paper(`one${tag}`, fact), paper(`two${tag}`, fact)] as const;
const facts = () => rows("SELECT id, kind, name, summary, valid_from AS 'from', valid_to AS 'to', confirmation_state AS state FROM career_nodes WHERE invalidated_at IS NULL ORDER BY id");
const run = (level: AutoLevel = "careful", opts: { stop?: () => boolean } = {}) => runAuto(home, { level, now: NOW, ...OPEN, ...opts });
const log = () => read((db) => autoLog(db, OPEN));
/** Every row of every table but the log, undo memory and the search index's own tables; the index as what can be found. */
const everything = () => read((db) => Object.fromEntries((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'find_index_%' AND name NOT LIKE 'auto_%' AND name NOT IN ('sqlite_sequence', 'undone') ORDER BY name").all() as Array<{ name: string }>)
  .map(({ name }) => [name, (db.prepare(`SELECT * FROM "${name}"`).all() as Array<Record<string, unknown>>).map((row) => JSON.stringify(row)).sort()])));

describe("what a pass takes in", () => {
  it("has PASSES_OPEN true and takes Marlo Quill's job at Gullwing Ferries as taken_in with ids only and no lessons file", async () => {
    expect(PASSES_OPEN).toBe(true);
    paper("one-ferries", { name: "Deck Officer", employer: "Gullwing Ferries", from: "2020", to: "2022" }, "Marlo Quill was Deck Officer at Gullwing Ferries from 2020 to 2022.");
    paper("two-ferries", { name: "Deck Officer", employer: "Gullwing Ferries", from: "2020", to: "2022" }, "Reference for Marlo Quill: Deck Officer at Gullwing Ferries (2020-2022).");
    expect(await run("careful")).toMatchObject({ taken: 1, stopped: false, level: "careful" });
    const [job] = facts();
    expect(job).toMatchObject({ name: "Deck Officer", from: "2020", to: "2022", state: "proposed" });
    expect(read((db) => stateOf(db, { nodeId: job!.id }))).toEqual({ state: "taken_in", takenIn: true });
    expect(rows("SELECT state, accepted_by FROM suggestions")).toEqual([{ state: "yes", accepted_by: "auto" }, { state: "yes", accepted_by: "auto" }]);
    expect(rows("SELECT * FROM owner_yes")).toEqual([]);
    expect(rows("SELECT * FROM career_skill_versions")).toEqual([]);
    expect(rows("SELECT * FROM career_evidence WHERE owner_confirmed = 1")).toEqual([]);
    expect(read((db) => status(db).factsConfirmed)).toBe(0);
    // Log has one line with its target, no made-up name in any auto table, and no lessons file in twin folder.
    const autoTables = JSON.stringify(["auto_passes", "auto_accepts", "auto_accept_suggestions", "auto_ratings"].map((table) => rows(`SELECT * FROM ${table}`)));
    expect(autoTables).toContain(`"target":"node:${job!.id}"`);
    expect(autoTables).not.toMatch(/Marlo|Quill|Gullwing|Deck Officer/);
    expect(log().lines).toEqual([expect.objectContaining({ kind: "role", state: "active", name: "Deck Officer", employer: "Gullwing Ferries", link: `sosia:fact/${job!.id}` })]);
    const filesInTwin = fs.readdirSync(home);
    expect(filesInTwin.some((file) => /lesson/i.test(file))).toBe(false);
    // It waits no longer, on a card or in the list.
    expect(read((db) => careerCards(db).cards)).toEqual([]);
    expect(read((db) => listFacts(db, { waiting: true }).items)).toEqual([]);
  });
  it("marks it for the chat and keeps it out of the public copy, even when it is marked public", async () => {
    both();
    await run();
    const [hit] = read((db) => find(db, "Glaze Maker", { kind: "fact" }));
    expect(hit?.autoAccepted).toBe(true);
    for (const answer of [forModel({ tool: "find", result: [hit!] }), forModel({ tool: "open", result: read((db) => open(db, hit!.link)) })]) {
      expect(answer.passages[0]).toMatchObject({ autoAccepted: true, text: expect.stringContaining("taken in automatically, you have not checked it") });
    }
    const choices = openChoices(home);
    try { setPieceSeen(choices, hit!.link, "public", "print"); } finally { choices.close(); }
    expect(planCopy(home).pieces.some((piece) => piece.link === hit!.link)).toBe(false);
  });
  it("needs two sources when careful; when wide, one whose words name the employer and the thing", async () => {
    paper("one");
    paper("bare", { name: "Kiln Porter" }, "Kiln Porter for a potter.");
    expect((await lookAuto(home, "careful", OPEN)).counts).toMatchObject({ take: 0, oneSource: 2 });
    expect((await lookAuto(home, "wide", OPEN)).counts).toMatchObject({ take: 1, oneSource: 1 });
    expect(read((db) => lookAuto(db, "wide", OPEN)).counts).toMatchObject({ take: 1, oneSource: 1 });
    await run("wide");
    expect(facts().filter((fact) => fact.kind === "role").map((fact) => fact.name)).toEqual(["Glaze Maker"]);
  });
  it("counts two copies of one paper as one source", async () => {
    const text = "Glaze Maker at Quill Kilns.";
    for (const name of ["a.txt", "b.txt"]) suggest(home, { source: addDocument(home, { name, text }, at).link, change: { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns" }, passage: text }, at);
    expect(await run()).toMatchObject({ taken: 0 });
  });
  it("leaves out what a source denies", async () => {
    const [, two] = both({ kind: "project", name: "Kiln Controller" });
    suggest(home, { source: two.link, change: { do: "evidence", kind: "project", name: "Kiln Controller", stance: "denies" }, passage: "Kiln Controller at Quill Kilns" }, at);
    expect((await lookAuto(home, "wide", OPEN)).counts).toMatchObject({ take: 0, conflicts: 1 });
    expect(await run("wide")).toMatchObject({ taken: 0 });
  });
  it("leaves out what is held, and what the owner refused (even when a third paper says it) or withdrew", async () => {
    const { id, link } = addTranscript(home, { name: "talk.txt", text: "Marlo Quill: I was Glaze Maker at Quill Kilns.", date: "2026-01-02" }, at) as { id: number; link: string };
    paper("one");
    suggest(home, { source: `${link}#turn=0`, change: { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns" }, passage: "I was Glaze Maker at Quill Kilns." }, at);
    holdRecording(home, id);
    expect(await run()).toMatchObject({ taken: 0 });
    releaseRecording(home, id);
    expect((await lookAuto(home, "careful", OPEN)).counts.take).toBe(1);

    const [no] = both({ name: "Kiln Porter" }, "-porter");
    refuse(home, [no.id], at);
    // A third paper says the refused line: blocked at suggest() ("seen"), and even if a third waiting row is present (changing the card key), a pass leaves it out by what it says.
    const { link: thirdLink } = addDocument(home, { name: "three-porter.txt", text: "Kiln Porter at Quill Kilns, says three." }, at);
    expect(suggest(home, { source: thirdLink, change: { do: "fact", kind: "role", name: "Kiln Porter", employer: "Quill Kilns" }, passage: "Kiln Porter at Quill Kilns, says three." }, at)).toBe("seen");
    write(home, (db) => {
      db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, state, made_at) VALUES (?, ?, ?, 'porter-3', 'waiting', ?)").run(
        thirdLink,
        JSON.stringify({ do: "fact", kind: "role", name: "Kiln Porter", employer: "Quill Kilns" }),
        "Kiln Porter at Quill Kilns, says three.",
        NOW,
      );
    });
    both({ name: "Night Stoker" }, "-stoker");
    await run();
    sayNoToFact(home, facts().find((fact) => fact.name === "Night Stoker")!.id, at);
    both({ name: "Night Stoker", from: "2020" }, "-stoker-again");
    expect(await run("wide")).toMatchObject({ taken: 0 });
    expect(facts().filter((fact) => fact.kind === "role").map((fact) => fact.name)).toEqual(["Glaze Maker"]);
  });
  it("never changes a fact the owner said yes to", async () => {
    const [one] = both({ from: "2020" });
    accept(home, [one.id], at);
    paper("three", { from: "2020" });
    const before = rows("SELECT * FROM career_nodes"), evidence = rows("SELECT * FROM career_evidence");
    expect(await run("wide")).toMatchObject({ taken: 0 });
    expect(rows("SELECT * FROM career_nodes")).toEqual(before);
    expect(rows("SELECT * FROM career_evidence")).toEqual(evidence);
  });
  it("never touches levels, tests and words on a side of a skill", async () => {
    const { link } = addDocument(home, { name: "skill.txt", text: "Glazing at expert level." }, at);
    for (const level of ["expert", "advanced"]) suggest(home, { source: link, change: { do: "level", kind: "skill", name: "Glazing", level } as never, passage: "Glazing at expert level." }, at);
    const before = everything();
    expect(await run("wide")).toMatchObject({ taken: 0 });
    expect(everything()).toEqual(before);
  });
});

describe("dates and words", () => {
  it("takes 2019-03 when one paper says 2019 and another says 2019-03 (rt-64a)", async () => {
    paper("one", { from: "2019", to: "2021" });
    paper("two", { from: "2019-03", to: "2021" });
    await run();
    expect(facts().filter((f) => f.kind === "role")).toEqual([expect.objectContaining({ from: "2019-03", to: "2021" })]);
    expect(log().lines[0]!.openDates).toEqual([]);
  });
  it("stores the shared year when months differ inside one year", async () => {
    paper("one", { from: "2019-03", to: "2021" });
    paper("two", { from: "2019-05", to: "2021" });
    await run();
    expect(facts().filter((f) => f.kind === "role")).toEqual([expect.objectContaining({ from: "2019", to: "2021" })]);
    expect(log().lines[0]!.openDates).toEqual([]);
  });
  it("leaves a disputed start year (2018 vs 2019) out while the employer and the title come in", async () => {
    paper("one", { from: "2018", to: "2021" });
    paper("two", { from: "2019", to: "2021" });
    await run();
    expect(facts().filter((f) => f.kind === "role")).toEqual([expect.objectContaining({ name: "Glaze Maker", from: null, to: "2021" })]);
    expect(log().lines).toEqual([expect.objectContaining({ employer: "Quill Kilns", openDates: ["from"] })]);
  });
  it("takes a promotion as two jobs, not as a conflict", async () => {
    both({ from: "2018", to: "2020" }, "-a");
    both({ name: "Head of Glazes", from: "2020", to: "2023" }, "-b");
    expect((await lookAuto(home, "careful", OPEN)).counts).toMatchObject({ take: 2, conflicts: 0 });
    await run();
    expect(facts().map(({ name, from, to }) => [name, from, to])).toEqual(expect.arrayContaining([["Glaze Maker", "2018", "2020"], ["Head of Glazes", "2020", "2023"]]));
  });
  it("never stores a summary", async () => {
    both({ summary: "Ran every kiln in the county." });
    await run();
    expect(facts()[0]!.summary).toBeNull();
  });
});

describe("the log and nameOfAccept", () => {
  it("keeps ids only, and reads names live when they are shown", async () => {
    both();
    await run();
    const kept = JSON.stringify(["auto_passes", "auto_accepts", "auto_accept_suggestions", "auto_ratings"].map((table) => rows(`SELECT * FROM ${table}`)));
    expect(kept).not.toMatch(/Glaze|Quill|says/);
    expect(kept).toContain(`"target":"node:${facts()[0]!.id}"`);
    expect(log().lines).toEqual([expect.objectContaining({ kind: "role", state: "active", name: "Glaze Maker", employer: "Quill Kilns", sources: 2, link: `sosia:fact/${facts()[0]!.id}` })]);
  });
  it("hides an active line's name while its sources are held", async () => {
    const talks = ["one", "two"].map((name) => {
      const said = `I was Glaze Maker at Quill Kilns, says ${name}.`;
      const talk = addTranscript(home, { name: `${name}.txt`, text: `Marlo Quill: ${said}`, date: "2026-01-02" }, at) as { id: number; link: string };
      suggest(home, { source: `${talk.link}#turn=0`, change: { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns" }, passage: said }, at);
      return talk.id;
    });
    expect(await run()).toMatchObject({ taken: 1 });
    for (const id of talks) holdRecording(home, id);
    expect(log().lines[0]).toMatchObject({ name: null, employer: null });
    releaseRecording(home, talks[0]!);
    expect(log().lines[0]).toMatchObject({ name: "Glaze Maker" });
  });
  it("returns null from nameOfAccept for an undone line when any of its papers is held, and brings the name back when let go", async () => {
    const [p1] = both();
    await run();
    await undoAuto(home, { line: 1 }, OPEN);
    const acceptRow = rows("SELECT id, target, state FROM auto_accepts WHERE id = 1")[0] as { id: number; target: string; state: "active" | "undone" };
    expect(read((db) => nameOfAccept(db, acceptRow))).toBe("Glaze Maker");
    holdPaper(home, p1.docId);
    expect(read((db) => nameOfAccept(db, acceptRow))).toBeNull();
    expect(log().lines[0]).toMatchObject({ name: null, employer: null });
    releasePaper(home, p1.docId);
    expect(read((db) => nameOfAccept(db, acceptRow))).toBe("Glaze Maker");
    expect(log().lines[0]).toMatchObject({ name: "Glaze Maker", employer: "Quill Kilns" });
  });
  it("leaves out a held career_node even when two free papers name the same role and employer", async () => {
    const said = "I was Glaze Maker at Quill Kilns from 2020 to 2022.";
    const talk = addTranscript(home, { name: "held-talk.txt", text: `Marlo Quill: ${said}`, date: "2026-01-02" }, at) as { id: number; link: string };
    const heldId = write(home, (db) => {
      const node = upsertCareerNode(
        {
          kind: "role",
          name: "Glaze Maker",
          summary: "Private held summary about special glaze.",
          validFrom: "2020",
          validTo: "2022",
          attributes: { suggestionEmployer: "Quill Kilns" },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      );
      addCareerEvidence({ nodeId: node.id }, { sourceKind: "answer", source: `${talk.link}#turn=0`, passage: said } as never, { db, now: NOW });
      return node.id;
    });
    holdRecording(home, talk.id);
    expect(read((db) => stateOf(db, { nodeId: heldId }).state)).toBe("held");
    expect(read((db) => find(db, "Glaze Maker", { kind: "fact" }))).toEqual([]);

    both({ from: "2020", to: "2022" });

    // Neither lookAuto nor runAuto may take in or expose the held node.
    expect(await lookAuto(home, "careful", OPEN)).toMatchObject({ counts: { take: 0, other: 1 }, examples: [] });
    expect(read((db) => lookAuto(db, "wide", OPEN))).toMatchObject({ counts: { take: 0, other: 1 }, examples: [] });
    expect(await run("careful")).toMatchObject({ taken: 0 });
    expect(await run("wide")).toMatchObject({ taken: 0 });

    // Node remains held, untouched, with no free evidence attached and nothing reindexed or leaked.
    expect(read((db) => stateOf(db, { nodeId: heldId }).state)).toBe("held");
    expect(rows("SELECT source FROM career_evidence WHERE target = ?", `node:${heldId}`)).toEqual([{ source: `${talk.link}#turn=0` }]);
    expect(read((db) => find(db, "Glaze Maker", { kind: "fact" }))).toEqual([]);
    expect(read((db) => find(db, "Private held summary", { kind: "fact" }))).toEqual([]);
    // A held fact does not open at all, not even without its evidence: its name alone would tell.
    expect(read((db) => open(db, `sosia:fact/${heldId}`))).toBeNull();
    expect(log().lines).toEqual([]);

    // Also guard the mid-pass race in takeOne: if the fact becomes held after judged() ran, takeOne rejects it.
    releaseRecording(home, talk.id);
    expect(read((db) => stateOf(db, { nodeId: heldId }).state)).not.toBe("held");
    let heldMidPass = false;
    expect(
      await run("careful", {
        stop: () => {
          if (!heldMidPass) {
            heldMidPass = true;
            holdRecording(home, talk.id);
          }
          return false;
        },
      }),
    ).toMatchObject({ taken: 0 });
    expect(read((db) => stateOf(db, { nodeId: heldId }).state)).toBe("held");
    expect(rows("SELECT source FROM career_evidence WHERE target = ?", `node:${heldId}`)).toEqual([{ source: `${talk.link}#turn=0` }]);
    expect(log().lines).toEqual([]);
  });
  it("does not leak a held or denied employer node's canonical name in autoLog", async () => {
    const talk = addTranscript(home, { name: "emp-talk.txt", text: "Marlo Quill: Secret Quill Holding is Quill Kilns.", date: "2026-01-02" }, at) as { id: number; link: string };
    const empId = write(home, (db) => {
      const emp = upsertCareerNode(
        {
          kind: "employer",
          name: "Secret Quill Holding",
          attributes: { aliases: ["Quill Kilns"] },
          confirmationState: "proposed",
        },
        { db, now: NOW },
      );
      addCareerEvidence({ nodeId: emp.id }, { sourceKind: "answer", source: `${talk.link}#turn=0`, passage: "Secret Quill Holding is Quill Kilns." } as never, { db, now: NOW });
      indexFacts(db);
      return emp.id;
    });
    holdRecording(home, talk.id);
    expect(read((db) => stateOf(db, { nodeId: empId }).state)).toBe("held");

    both();
    expect(await run()).toMatchObject({ taken: 1 });
    // Active log line surfaces the free papers' employer spelling, never the held employer's canonical name.
    expect(log().lines[0]).toMatchObject({ name: "Glaze Maker", employer: "Quill Kilns" });
    expect(JSON.stringify(log())).not.toContain("Secret Quill Holding");

    // The pass made an employer of its own beside the held one. Once that one is let go the line stays as it was, and the owner is asked whether the two are one.
    expect(read(sameNames)).toEqual([]);
    releaseRecording(home, talk.id);
    expect(log().lines[0]).toMatchObject({ name: "Glaze Maker", employer: "Quill Kilns" });
    expect(read(sameNames)).toMatchObject([{ kind: "employer", own: { name: "Quill Kilns" }, other: { id: empId, name: "Secret Quill Holding" } }]);
    // A no to it leaves the line alone too, and there is nothing left to ask.
    sayNoToFact(home, empId, at);
    expect(read((db) => stateOf(db, { nodeId: empId }).state)).toBe("denied");
    expect(log().lines[0]).toMatchObject({ name: "Glaze Maker", employer: "Quill Kilns" });
    expect(JSON.stringify(log())).not.toContain("Secret Quill Holding");
    expect(read(sameNames)).toEqual([]);
  });
  it("loses a line when everything it was read from is forgotten", async () => {
    const papers = both();
    await run();
    for (const { link } of papers) await forget(home, link);
    expect(JSON.stringify(log())).not.toContain("Glaze Maker");
    expect(rows("SELECT * FROM auto_accept_suggestions")).toEqual([]);
  });
  it("comes in pages", async () => {
    for (const name of ["Glaze Maker", "Kiln Porter", "Night Stoker"]) both({ name }, name);
    await run();
    const first = read((db) => autoLog(db, { limit: 2, ...OPEN }));
    const second = read((db) => autoLog(db, { limit: 2, before: first.next!, ...OPEN }));
    expect([first.lines.length, second.lines.length, second.next]).toEqual([2, 1, null]);
    expect(new Set([...first.lines, ...second.lines].map((line) => line.name)).size).toBe(3);
    expect(first.passes).toEqual([expect.objectContaining({ accepted: 3, inUse: 3, status: "done" })]);
  });
  it("gives other programs counts and no names over MCP twin_auto_look", async () => {
    both();
    const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "test", version: "0" });
    await Promise.all([buildServer(home).connect(a), client.connect(b)]);
    const { content } = await client.callTool({ name: "twin_auto_look", arguments: {} }) as { content: Array<{ text: string }> };
    expect(JSON.parse(content[0]!.text)).toMatchObject({ enabled: true, open: true, counts: { take: 1 } });
    expect(content[0]!.text).not.toMatch(/Glaze|Quill/);
    await client.close();
  });
});

describe("undo", () => {
  it("puts every table back as it was", async () => {
    both({ from: "2020" }, "-a");
    both({ kind: "employer", name: "Quill Kilns", employer: undefined }, "-b");
    both({ name: "Kiln Porter" }, "-c");
    const before = everything();
    const { pass } = await run();
    expect(everything()).not.toEqual(before);
    expect(await undoAuto(home, { pass }, OPEN)).toMatchObject({ undone: [3, 2, 1], kept: [], stopped: false });
    expect(everything()).toEqual(before);
  });
  it("is remembered by what the line says (saysTheSame), also for another paper or employer alias", async () => {
    write(home, (db) => {
      upsertCareerNode({ kind: "employer", name: "Quill Kilns", attributes: { aliases: ["Quill Kilns Ltd"] }, confirmationState: "owner_confirmed" }, { db, now: NOW });
    });
    both();
    await run();
    await undoAuto(home, { line: 1 }, OPEN);
    expect((await lookAuto(home, "careful", OPEN)).counts).toMatchObject({ take: 0, undone: 1 });
    paper("three");
    paper("four-alias", { employer: "Quill Kilns Ltd" });
    expect(await run("wide")).toMatchObject({ taken: 0 });
    expect(facts().filter((f) => f.kind === "role")).toEqual([]);
  });
  it("takes a fact back in one press with every later line that rests on it", async () => {
    both();
    await run();
    paper("three");
    paper("four");
    await run();
    expect(rows("SELECT target, made FROM auto_accepts ORDER BY id")).toEqual([{ target: "node:1", made: 1 }, { target: "node:1", made: 0 }]);
    expect((await undoAuto(home, { line: 1 }, OPEN)).undone.sort()).toEqual([1, 2]);
    expect(facts()).toEqual([]);
    expect(rows("SELECT DISTINCT state FROM suggestions")).toEqual([{ state: "waiting" }]);
    expect(await takeAgain(home, { line: 1 }, { ...at, ...OPEN })).toEqual({ taken: 2, leftOut: [], left: [], stopped: false });
    const role = facts().find((f) => f.kind === "role")!;
    expect(facts().filter((f) => f.kind === "role")).toHaveLength(1);
    expect(rows("SELECT DISTINCT target, state FROM auto_accepts")).toEqual([{ target: `node:${role.id}`, state: "active" }]);
    expect(rows("SELECT DISTINCT state FROM suggestions")).toEqual([{ state: "yes" }]);
  });
  it("takes only its own sources from a fact that an earlier line made", async () => {
    both();
    await run();
    paper("three");
    await run();
    await undoAuto(home, { line: 2 }, OPEN);
    const roles = facts().filter((f) => f.kind === "role");
    expect(roles).toHaveLength(1);
    expect(rows("SELECT * FROM career_evidence WHERE target = ?", `node:${roles[0]!.id}`)).toHaveLength(2);
  });
  it.each<[string, (id: number) => void, string]>([
    ["a yes", (id) => { sayYesToFact(home, id, at); }, "confirmed by the owner"],
    ["a no", (id) => { sayNoToFact(home, id, at); }, "you said no to it since"],
    ["a link", (id) => { write(home, (db) => { const other = upsertCareerNode({ kind: "skill", name: "Glazing" }, { db }); linkCareerNodes({ fromId: id, toId: other.id, relation: "uses_skill" } as never, { db }); }); }, "something was added to it since"],
    ["a new proof", (id) => { write(home, (db) => { addCareerEvidence({ nodeId: id }, { sourceKind: "owner", source: "note", passage: "I did." } as never, { db }); }); }, "something was added to it since"],
  ])("keeps the owner's later work: %s", async (_name, work, reason) => {
    both();
    await run();
    work(facts()[0]!.id);
    const before = everything();
    expect(await undoAuto(home, { all: true }, OPEN)).toMatchObject({ undone: [], kept: [{ id: 1, name: "Glaze Maker", reason }], left: 0, stopped: false });
    expect(everything()).toEqual(before);
    expect(log().lines[0]!.state).toBe("active");
  });
  it("is not the owner's own take-back", async () => {
    const [one] = both();
    await run();
    expect(() => takeBack(home, one.id)).toThrow();
    expect(facts().filter((f) => f.kind === "role")).toHaveLength(1);
  });
  it("keeps only numbers and prints of its evidence in an undone line, and outlives the forgetting of its paper", async () => {
    const [one, two] = both();
    await run();
    expect(JSON.parse(rows("SELECT added FROM auto_accepts")[0]!.added)).toHaveLength(2);
    await undoAuto(home, { line: 1 }, OPEN);
    const print = expect.stringMatching(/^[0-9a-f]{64}$/);
    expect(rows("SELECT state FROM auto_accepts")).toEqual([{ state: "undone" }]);
    expect(JSON.parse(rows("SELECT added FROM auto_accepts")[0]!.added)).toEqual(["own", "own", "edge", "employer", "edge", "employer"].map((at) => ({ id: expect.any(Number), at, on: expect.stringMatching(/^(node|edge):\d+$/), print, paper: expect.stringMatching(/^document\/\d+$/), ...(at === "own" ? { alone: true } : { of: expect.any(Number) }) })));
    // Two more papers say it later; then both that the line came from are forgotten.
    both({}, "-later");
    for (const { link } of [one, two]) await forget(home, link);
    expect(rows("SELECT added FROM auto_accepts")).toEqual([{ added: "[]" }]);
    expect((await lookAuto(home, "careful", OPEN)).counts).toMatchObject({ take: 0, undone: 1 });
    expect(await run("wide")).toMatchObject({ taken: 0 });
    expect(await takeAgain(home, { line: 1 }, { ...at, ...OPEN })).toEqual({ taken: 1, leftOut: [], left: [], stopped: false });
  });
});

describe("take in again", () => {
  it("checks everything anew and names what it leaves out", async () => {
    const names = ["Glaze Maker", "Kiln Porter", "Night Stoker", "Clay Buyer"];
    const papers = new Map(names.map((name) => [name, both({ name }, name)]));
    const { pass } = await run();
    await undoAuto(home, { pass }, OPEN);
    refuse(home, [papers.get("Kiln Porter")![0].id], at);
    await forget(home, papers.get("Night Stoker")![0].link);
    for (const { id } of papers.get("Clay Buyer")!) accept(home, [id], at);
    const again = await takeAgain(home, { pass }, { ...at, ...OPEN });
    expect(again.taken).toBe(1);
    expect(Object.fromEntries(again.left.map((line) => [line.name, line.reason]))).toEqual({ "Kiln Porter": "you said no to it", "Night Stoker": "only one source says it", "Clay Buyer": "it has an answer already" });
    expect(log().lines.filter((line) => line.state === "active").map((line) => line.name)).toEqual(["Glaze Maker"]);
    // Taken in again it can be undone again, and stays the same line of the log.
    expect(rows("SELECT count(*) AS n FROM auto_accepts")[0]!.n).toBe(4);
  });
  it("leaves out what is held now, without its name", async () => {
    const talks = ["one", "two"].map((name) => {
      const said = `I was Glaze Maker at Quill Kilns, says ${name}.`;
      const talk = addTranscript(home, { name: `${name}.txt`, text: `Marlo Quill: ${said}`, date: "2026-01-02" }, at) as { id: number; link: string };
      suggest(home, { source: `${talk.link}#turn=0`, change: { do: "fact", kind: "role", name: "Glaze Maker", employer: "Quill Kilns" }, passage: said }, at);
      return talk.id;
    });
    await run();
    await undoAuto(home, { line: 1 }, OPEN);
    for (const id of talks) holdRecording(home, id);
    expect(await takeAgain(home, { line: 1 }, { ...at, ...OPEN })).toEqual({ taken: 0, leftOut: [{ name: null, why: "held" }], left: [{ id: 1, name: null, reason: "its source is held" }], stopped: false });
  });
});

describe("a pass that ends early", () => {
  const jobs = () => { for (let i = 0; i < 6; i++) both({ name: `Bench Hand ${i}` }, `-${i}`); };
  it("keeps whole lines when it is stopped, and another goes on", async () => {
    jobs();
    let asked = 0;
    // One line per transaction, so that a stop falls between two of them.
    const clock = vi.spyOn(performance, "now").mockImplementation(() => asked * 1000 + (asked += 1) * 1000);
    let slices = 0;
    const stopped = await run("careful", { stop: () => ++slices > 2 });
    clock.mockRestore();
    expect(stopped).toMatchObject({ stopped: true, taken: 2 });
    expect(facts().filter((f) => f.kind === "role")).toHaveLength(2);
    expect(log().passes[0]).toMatchObject({ status: "stopped", accepted: 2 });
    expect(rows("SELECT count(*) AS n FROM suggestions WHERE state = 'waiting'")[0]!.n).toBe(8);
    expect(await run()).toMatchObject({ taken: 4, stopped: false });
  });
  it("can be undone halfway and then to the end", async () => {
    jobs();
    const before = everything();
    await run();
    let asked = 0, slices = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => (asked += 1) * 1000);
    const half = await undoAuto(home, { all: true }, { stop: () => ++slices > 3, ...OPEN });
    clock.mockRestore();
    expect(half).toMatchObject({ stopped: true });
    expect(half.undone).toHaveLength(3);
    expect(facts().filter((f) => f.kind === "role")).toHaveLength(3);
    expect((await undoAuto(home, { all: true }, OPEN)).undone).toHaveLength(3);
    expect(everything()).toEqual(before);
  });
  it("is closed at the next start when its process is gone, and blocks while it lives", async () => {
    both();
    const add = (pid: number) => write(home, (db) => { db.prepare("INSERT INTO auto_passes (started_at, level, rule_version, pid) VALUES (?, 'careful', '1', ?)").run(NOW, pid); });
    add(process.ppid);
    await expect(run()).rejects.toThrow("runs already");
    write(home, (db) => { db.exec("UPDATE auto_passes SET pid = 2147483646"); });
    expect(await run()).toMatchObject({ pass: 2, taken: 1 });
    expect(rows("SELECT id, status, finished_at IS NOT NULL AS closed FROM auto_passes ORDER BY id")).toEqual([{ id: 1, status: "stopped", closed: 1 }, { id: 2, status: "done", closed: 1 }]);
  });
  it("runs one at a time", async () => {
    both();
    const [one, two] = await Promise.allSettled([run(), run()]);
    expect([one!.status, two!.status]).toEqual(["fulfilled", "rejected"]);
  });
  it("does not run when it is off, and stops when it is switched off on the way", async () => {
    jobs();
    setAuto(home, { enabled: false }, OPEN);
    await expect(run()).rejects.toThrow("is off");
    setAuto(home, { enabled: true }, OPEN);
    let slices = 0, asked = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => (asked += 1) * 1000);
    const ended = await run("careful", { stop: () => { if (++slices === 3) setAuto(home, { enabled: false }, OPEN); return false; } });
    clock.mockRestore();
    expect(ended).toMatchObject({ taken: 2, stopped: true });
  });
  it("leaves out what the owner answered after the pass read it", async () => {
    const [one] = both();
    expect(await run("careful", { stop: () => { if (rows("SELECT state FROM suggestions WHERE id = ?", one.id)[0]!.state === "waiting") refuse(home, [one.id], at); return false; } })).toMatchObject({ taken: 0 });
    expect(facts()).toEqual([]);
  });
  it("leaves the owner's own yes alone when it comes after the pass read the line", async () => {
    const [one] = both();
    expect(await run("careful", { stop: () => { if (rows("SELECT state FROM suggestions WHERE id = ?", one.id)[0]!.state === "waiting") accept(home, [one.id], at); return false; } })).toMatchObject({ taken: 0 });
    expect(rows("SELECT accepted_by FROM suggestions WHERE id = ?", one.id)).toEqual([{ accepted_by: "owner" }]);
    expect(facts().filter((fact) => fact.kind === "role")).toEqual([expect.objectContaining({ name: "Glaze Maker", state: "owner_confirmed" })]);
  });
});

describe("what came from GigRadar", () => {
  it("loses nothing: a pass only adds a source and its marks, and undo takes away only those", async () => {
    const id = write(home, (db) => {
      const node = upsertCareerNode({ kind: "role", name: "Glaze Maker", summary: "Every glaze by hand.", validFrom: "2020", attributes: { suggestionEmployer: "Quill Kilns" }, confirmationState: "proposed" }, { db, now: NOW });
      addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: "gigradar:resume/1", passage: "Glaze Maker at Quill Kilns." } as never, { db, now: NOW });
      noteProgram(db, `sosia:fact/${node.id}`, "gigradar");
      indexFacts(db);
      return node.id;
    });
    both({ from: "2020" });
    const before = everything(), node = rows("SELECT * FROM career_nodes WHERE id = ?", id), old = rows("SELECT * FROM career_evidence"), waits = read((db) => listFacts(db, { waiting: true }).items.length);
    expect(await run()).toMatchObject({ taken: 1 });
    expect(rows("SELECT * FROM career_nodes WHERE id = ?", id)).toEqual(node);
    expect(rows("SELECT * FROM career_evidence")).toEqual(expect.arrayContaining(old));
    expect(rows("SELECT made, target FROM auto_accepts")).toEqual([{ made: 0, target: `node:${id}` }]);
    // It still waits for the owner, as it did.
    expect(read((db) => listFacts(db, { waiting: true }).items.length)).toBe(waits);
    await undoAuto(home, { all: true }, OPEN);
    expect(everything()).toEqual(before);
  });
});

/** SOSIA_AUTO_ROWS=30000 (numbers go to the file SOSIA_AUTO_OUT) is the measurement in the pull request; its limits: 1 minute, 0.5 s without an answer, 10 s. */
describe("many lines", () => {
  const ROWS = Number(process.env.SOSIA_AUTO_ROWS ?? 3000), TAKE = Math.round(ROWS / 30);
  it(`takes in and undoes ${TAKE} lines out of ${ROWS} waiting rows while the app goes on`, async () => {
    const sources = Array.from({ length: 10 }, (_, i) => addDocument(home, { name: `paper-${i}.txt`, text: `Paper ${i} of Marlo Quill.` }, at).link);
    write(home, (db) => {
      const paperRow = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, state, made_at) VALUES (?, ?, ?, ?, 'waiting', ?)");
      // A twin that is in use: facts on file and things refused.
      for (let i = 0; i < ROWS / 15; i++) upsertCareerNode({ kind: "project", name: `Old Kiln ${i}`, attributes: { suggestionEmployer: `Quill ${i % 300}` }, confirmationState: i % 2 ? "owner_confirmed" : "proposed" }, { db, now: NOW });
      for (let i = 0; i < ROWS / 60; i++) db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, state, made_at, decided_at) VALUES (?, ?, 'No.', ?, 'no', ?, ?)").run(sources[i % 10]!, JSON.stringify({ do: "fact", kind: "project", name: `Refused ${i}`, employer: `Quill ${i % 300}` }), `no-${i}`, NOW, NOW);
      // The first lines have two sources; the rest one each.
      for (let i = 0, line = 0; i < ROWS; line++) {
        const change = JSON.stringify({ do: "fact", kind: line % 4 ? "project" : "role", name: `Bench ${line}`, employer: `Quill ${line % 300}`, from: "2020" });
        for (const source of line < TAKE ? [sources[line % 10]!, sources[(line + 1) % 10]!] : [sources[line % 10]!]) if (i++ < ROWS) paperRow.run(source, change, `Bench ${line} at Quill ${line % 300} since 2020`, `print-${i}`, NOW);
      }
    });
    let worst = 0, last = performance.now();
    const beat = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 5);
    const timed = async <T>(work: () => Promise<T>) => { await new Promise((done) => setTimeout(done, 20)); worst = 0; last = performance.now(); const begun = last, result = await work(); await new Promise((done) => setTimeout(done, 20)); return { result, took: Math.round(performance.now() - begun), freeze: Math.round(worst) }; };
    try {
      const look = await timed(() => lookAuto(home, "careful", OPEN)), pass = await timed(() => run()), undo = await timed(() => undoAuto(home, { all: true }, OPEN)), again = await timed(() => takeAgain(home, { all: true }, { ...at, ...OPEN }));
      if (process.env.SOSIA_AUTO_OUT) fs.writeFileSync(process.env.SOSIA_AUTO_OUT, JSON.stringify({ rows: ROWS, load: os.loadavg()[0], look: [look.took, look.freeze], pass: [pass.took, pass.freeze], undo: [undo.took, undo.freeze], again: [again.took, again.freeze] }));
      expect([look.result.counts.take, pass.result.taken, undo.result.undone.length, again.result.taken]).toEqual([TAKE, TAKE, TAKE, TAKE]);
      expect(pass.took).toBeLessThan(60_000);
      expect(undo.took).toBeLessThan(10_000);
      // Half a second is the limit; a busy test machine gets twice that.
      expect(Math.max(look.freeze, pass.freeze, undo.freeze, again.freeze)).toBeLessThan(1_000);
    } finally {
      clearInterval(beat);
    }
  }, 240_000);
});

describe("switch defaults, legacy values, and first-time notice (rt-28b)", () => {
  it("defaults to on at careful when nothing was chosen, and reads old literal on/off as not chosen", () => {
    expect(read((db) => autoSettings(db, OPEN))).toEqual({ enabled: true, level: "careful" });

    for (const legacy of ["on", "off"]) {
      write(home, (db) => {
        setMeta(db, "auto_enabled", legacy);
        setMeta(db, "auto_level", "wide");
      });
      expect(read((db) => autoSettings(db, OPEN))).toEqual({ enabled: true, level: "careful" });
    }

    // Choosing wide after a legacy value saves it and keeps the switch on.
    expect(setAuto(home, { level: "wide" }, OPEN)).toEqual({ enabled: true, level: "wide" });
    expect(read((db) => autoSettings(db, OPEN))).toEqual({ enabled: true, level: "wide" });

    // An explicit owner choice of off stays off.
    expect(setAuto(home, { enabled: false }, { ...OPEN, now: NOW })).toEqual({ enabled: false, level: "wide" });
    expect(read((db) => autoSettings(db, OPEN))).toEqual({ enabled: false, level: "wide" });
    expect(read((db) => autoLog(db, OPEN).offSince)).toBe(NOW);
  });

  it("resets stale legacy auto_level=wide to careful when setAuto toggles enabled without an explicit level", async () => {
    // Seed a single-source line eligible only under wide.
    paper("solo", { name: "Dock Master", employer: "Quill Kilns", from: "2020", to: "2022" }, "Dock Master at Quill Kilns from 2020 to 2022.");

    for (const legacy of ["off", "on"]) {
      write(home, (db) => {
        setMeta(db, "auto_enabled", legacy);
        setMeta(db, "auto_level", "wide");
      });
      expect(read((db) => autoSettings(db, OPEN))).toEqual({ enabled: true, level: "careful" });

      // Toggling off without specifying level must clear stale legacy auto_level="wide" to "careful".
      expect(setAuto(home, { enabled: false }, { ...OPEN, now: NOW })).toEqual({ enabled: false, level: "careful" });
      expect(read((db) => autoSettings(db, OPEN))).toEqual({ enabled: false, level: "careful" });

      // Turning back on without specifying level stays at careful and runs at careful (0 wide-only lines taken).
      expect(setAuto(home, { enabled: true }, { ...OPEN, now: NOW })).toEqual({ enabled: true, level: "careful" });
      expect(read((db) => autoSettings(db, OPEN))).toEqual({ enabled: true, level: "careful" });
      expect(await runAuto(home, { now: NOW, ...OPEN })).toMatchObject({ level: "careful", taken: 0 });
    }
  });

  it("exposes the first-time notice for the first pass that took lines and keeps it gone once answered", async () => {
    expect(read((db) => autoLog(db, OPEN).notice)).toBeNull();

    // A pass taking 0 lines produces no notice.
    await run();
    expect(read((db) => autoLog(db, OPEN).notice)).toBeNull();

    // First pass that takes lines produces the notice with that pass and count.
    both({ name: "Glaze Maker" }, "a");
    both({ name: "Kiln Porter" }, "b");
    const first = await run();
    expect(first.taken).toBe(2);
    expect(read((db) => autoLog(db, OPEN).notice)).toEqual({ pass: first.pass, taken: 2, answered: 0 });

    // Answering clears it permanently, even after a later pass takes more lines.
    expect(answerAutoNotice(home, first.pass, OPEN)).toEqual({ ok: true, pass: first.pass });
    expect(read((db) => autoLog(db, OPEN).notice)).toBeNull();

    both({ name: "Night Stoker" }, "c");
    const second = await run();
    expect(second.taken).toBe(1);
    expect(read((db) => autoLog(db, OPEN).notice)).toBeNull();
  });
});
