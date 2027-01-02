import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { addCareerEvidence, getCareerNode, linkCareerNodes, upsertCareerNode, upsertSkillVersion } from "../graph/index.ts";
import { NOT_SAID, ownWord } from "../graph/life.ts";
import { listFacts } from "../owner.ts";
import { addText, sayOfFact, saySince, setLifeMark } from "../record.ts";
import { OUTSIDE_QUESTIONS } from "../interview/next.ts";
import { keepGoing as moveOn, startInterview, viewInterview } from "../interview/session.ts";
import { addSide, choicesPath, openChoices, setSideAsks, setSourceSeen, setSourceSide } from "../choices.ts";
import { askForOthers, forOthers } from "../for-others.ts";
import { chooseSide, infoOf, letCross, pieceSideView, sideLimit, sidesView } from "../sides.ts";
import { bears, find, named, open, prove, resumeFacts } from "../twin.ts";
import { addNeighbour, changeNeighbour, openNeighbours } from "../neighbours.ts";
import { skillsFor } from "../skills.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { goOn } from "../app/chats.ts";
import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import { lookInTwin } from "../draft/claims.ts";
import { hardlyShown, markPublic, othersHardlyShown, readHardlyShown } from "../hardly-shown.ts";
import { buildServer } from "../mcp.ts";
import { ask, type DoorTools } from "../model/chat.ts";
import { forModel } from "../model/for-model.ts";
import { planCopy } from "../public-copy.ts";
import { skipShown } from "./interview-fixture.ts";

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});
function twin(): { home: string; db: DatabaseSync } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-life-"));
  homes.push(home);
  const db = createTwin(twinDbPath(home), "own");
  return { home, db };
}

describe("rt-21 life outside work", () => {
  it("years and last use come from the owner's own word, not a job title", () => {
    const { home, db } = twin();
    const skill = upsertCareerNode({ kind: "skill", name: "Wheel truing", confirmationState: "owner_confirmed" }, { db });
    const role = upsertCareerNode({ kind: "role", name: "Frame builder", validFrom: "2010-01", validTo: "2020-01", attributes: { title: "Frame builder" } }, { db });
    linkCareerNodes({ fromId: role.id, toId: skill.id, relation: "uses_skill" }, { db });
    db.close();
    expect(openTwin(home).prepare("SELECT 1").get()).toBeTruthy();
    const before = listFacts(openTwin(home), { kind: "skill" }).items[0]!;
    expect(before.years).toBeNull();
    expect(before.lifeWords).toBe(NOT_SAID);
    expect(before.life).toBeNull();
    saySince(home, skill.id, "since 2009");
    const after = listFacts(openTwin(home), { kind: "skill" }).items[0]!;
    expect(after.years).toBeNull();
    expect(after.lastPracticedAt).toBeNull();
    expect(after.practiceWords).toBe(ownWord("2009"));
  });

  it("Talk's outside topic asks from code about doing, not employers, and passes over what was skipped before", () => {
    const { home, db } = twin();
    db.close();
    for (const question of OUTSIDE_QUESTIONS) expect(question).not.toMatch(/employ|hiring|company|job title/i);
    const asked = (id: number) => {
      const read = openTwin(home);
      try {
        return viewInterview(read, id)!.question?.text;
      } finally {
        read.close();
      }
    };
    const first = startInterview(home, { topic: "outside" });
    expect(asked(first)).toBe(OUTSIDE_QUESTIONS[0]);
    skipShown(home);
    expect(asked(first)).toBe(OUTSIDE_QUESTIONS[1]);
    const second = startInterview(home, { topic: "outside" });
    expect(asked(second)).toBe(OUTSIDE_QUESTIONS[1]);
    moveOn(home);
    expect(asked(second)).toBe(OUTSIDE_QUESTIONS[2]);
  });

  it("a work side leaves out an outside mark and keeps both", () => {
    const { home, db } = twin();
    const outside = upsertCareerNode({ kind: "skill", name: "Drone flying", confirmationState: "owner_confirmed" }, { db });
    const both = upsertCareerNode({ kind: "skill", name: "Soldering", confirmationState: "owner_confirmed" }, { db });
    db.close();
    setLifeMark(home, outside.id, "outside");
    setLifeMark(home, both.id, "both");
    const choices = openChoices(home);
    const work = addSide(choices, { name: "Shop", tone: "" });
    setSideAsks(choices, work.id, "work");
    const again = openTwin(home);
    const limit = sideLimit(again, choices, work.id);
    expect(limit(`sosia:fact/${outside.id}`)).not.toBe("here");
    expect(limit(`sosia:fact/${both.id}`)).toBe("here");
    expect(forOthers(again, choices, { tool: "prove", result: prove(again, "Drone flying") }, limit).answer).toMatchObject({ answer: "unknown" });
    expect(forOthers(again, choices, { tool: "prove", result: prove(again, "Soldering") }, limit).answer).toMatchObject({ skill: "Soldering" });
    expect(resumeFacts(again, "Wanted: drone flying and soldering.").requirements.map((row) => row.skill)).toEqual(["Soldering"]);
    const neighbours = openNeighbours(home);
    const made = addNeighbour(neighbours, { name: "Shop learner", reads: ["skills"] });
    changeNeighbour(neighbours, made.neighbour.id, { side: work.id });
    neighbours.close();
    const page = skillsFor(home, { ...made.neighbour, side: work.id }, {});
    expect("skills" in page && page.skills.every((row) => row.state !== "present" || row.name !== "Drone flying")).toBe(true);
    expect("skills" in page && page.skills.some((row) => row.state === "present" && row.name === "Soldering")).toBe(true);
    choices.close();
    again.close();
  });
});

/** Words that stand only in what is marked outside work. None of them may reach a reader that asks for work. */
const SECRET = /Dronecraft|Zirconwing|zephyr/i;
const NOW = "2026-06-02T09:00:00.000Z";

/**
 * One made-up twin: a skill and a project outside work, with evidence on the fact, on a version, on the link
 * between them and on a link to a skill that is on both sides; a work skill with proof of its own; and a side
 * about work that every source belongs to, so only the mark keeps something out of it.
 */
function life() {
  const home = path.join(twin().home, "life");
  const db = createTwin(twinDbPath(home), "own");
  const yes = { confirmationState: "owner_confirmed" as const };
  const skill = upsertCareerNode({ kind: "skill", name: "Dronecraft", summary: "zephyr summary", fluencyTier: "architect", attributes: { otherNames: ["Zephyr flying"] }, ...yes }, { db, now: NOW });
  const project = upsertCareerNode({ kind: "project", name: "Zirconwing", summary: "zephyr build", ...yes }, { db, now: NOW });
  const both = upsertCareerNode({ kind: "skill", name: "Soldering", fluencyTier: "proficient", ...yes }, { db, now: NOW });
  const work = upsertCareerNode({ kind: "skill", name: "Carpentry", fluencyTier: "proficient", ...yes }, { db, now: NOW });
  const uses = linkCareerNodes({ fromId: project.id, toId: skill.id, relation: "uses_skill", ...yes }, { db, now: NOW });
  const usesBoth = linkCareerNodes({ fromId: project.id, toId: both.id, relation: "uses_skill", ...yes }, { db, now: NOW });
  linkCareerNodes({ fromId: skill.id, toId: work.id, relation: "transfers_to", rationale: "zephyr hands", ...yes }, { db, now: NOW });
  linkCareerNodes({ fromId: work.id, toId: skill.id, relation: "transfers_to", rationale: "zephyr frames", ...yes }, { db, now: NOW });
  const version = upsertSkillVersion({ skillId: skill.id, version: "2" }, { db, now: NOW });
  const say = (target: Parameters<typeof addCareerEvidence>[0], source: string, passage: string) => addCareerEvidence(target, { sourceKind: "repo", source, passage, stance: "affirms", ownerConfirmed: true }, { db, now: NOW }).id;
  const evidence = {
    node: say({ nodeId: skill.id }, "https://example.org/a", "zephyr node words"),
    more: say({ nodeId: skill.id }, "https://example.org/b", "zephyr more words"),
    third: say({ nodeId: skill.id }, "https://example.org/c", "zephyr third words"),
    version: say({ versionId: version.id }, "https://example.org/d", "zephyr version words"),
    edge: say({ edgeId: uses.id }, "https://example.org/e", "zephyr edge words"),
    edgeToBoth: say({ edgeId: usesBoth.id }, "https://example.org/f", "zephyr joint words"),
    project: say({ nodeId: project.id }, "https://example.org/g", "zephyr project words"),
  };
  const open = { work: say({ nodeId: work.id }, "https://example.org/h", "Built a bench"), both: say({ nodeId: both.id }, "https://example.org/i", "Mended a kettle") };
  db.exec("INSERT INTO find_index (text, link, kind) SELECT name || ' ' || COALESCE(summary, ''), 'sosia:fact/' || id, 'fact' FROM career_nodes; INSERT INTO find_index (text, link, kind) SELECT passage, 'sosia:evidence/' || id, 'evidence' FROM career_evidence;");
  db.close();
  setLifeMark(home, skill.id, "outside");
  setLifeMark(home, project.id, "outside");
  setLifeMark(home, both.id, "both");
  const choices = openChoices(home);
  const shop = addSide(choices, { name: "Shop", tone: "" });
  setSideAsks(choices, shop.id, "work");
  for (const source of ["facts", "repo", "owner", "site", "document"]) {
    setSourceSide(choices, source, shop.id);
    setSourceSeen(choices, source, "public");
  }
  const made = document(home);
  const facts = { skill: `sosia:fact/${skill.id}`, project: `sosia:fact/${project.id}`, both: `sosia:fact/${both.id}`, work: `sosia:fact/${work.id}` };
  return { home, choices, shop: shop.id, ids: { skill: skill.id, project: project.id, both: both.id, work: work.id }, facts, evidence: Object.values(evidence).map((id) => `sosia:evidence/${id}`), byName: evidence, open, resume: made };
}

/** A resume on file, marked public, that names none of the skills. */
function document(home: string): string {
  const { link } = addText(home, { name: "resume.txt", text: "A made-up resume." });
  const db = openTwin(home);
  markPublic(home, db, link, "resume");
  db.close();
  return link;
}

/** Runs a chat turn whose model calls every tool, and gives back all it was handed. */
async function chatted(db: DatabaseSync, choices: DatabaseSync, side: number | undefined, facts: Record<string, string>, evidence: string[]): Promise<{ words: string; status: unknown; opened: unknown; sent: string[] }> {
  const got: unknown[] = [];
  let status: unknown;
  let opened: unknown;
  const conversation = { id: "a", said: [{ by: "owner" as const, text: "What can I do?" }], sent: [] as string[], ...(side !== undefined ? { side } : {}) };
  const engine = {
    async *run({ system, tools }: { system: string; tools: DoorTools }) {
      got.push(system, await tools.find({ query: "zephyr" }), await tools.find({ query: "Dronecraft" }), await tools.prove({ skill: "carpentry" }), await tools.prove({ skill: "soldering" }));
      opened = await tools.open({ link: facts.skill! });
      status = await tools.status();
      got.push(opened, status);
      for (const link of [...Object.values(facts), ...evidence]) got.push(await tools.open({ link }));
      yield "Done.";
    },
  };
  for await (const event of ask(db, engine as never, conversation, side !== undefined ? { side: { name: "Shop", tone: "" }, limit: sideLimit(db, choices, side) } : {})) got.push(event);
  return { words: JSON.stringify(got), status, opened, sent: conversation.sent };
}

async function overMcp(home: string, side: number | undefined, calls: Array<[string, Record<string, unknown>]>): Promise<string[]> {
  const server = buildServer(home, side);
  const client = new Client({ name: "made-up", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  try {
    const out: string[] = [];
    for (const [name, args] of calls) out.push(((await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> }).content[0]!.text);
    return out;
  } finally {
    await client.close();
    await server.close();
  }
}

describe("what is marked outside work, for every reader", () => {
  it("is nowhere in a side about work, nor a count of it", async () => {
    const one = life();
    const db = openTwin(one.home);
    const limit = sideLimit(db, one.choices, one.shop);
    for (const link of [one.facts.skill, one.facts.project, ...one.evidence]) expect(limit(link)).toBe("hidden");
    for (const link of [one.facts.both, one.facts.work, `sosia:evidence/${one.open.work}`]) expect(limit(link)).toBe("here");

    // Somebody else, through the gate.
    for (const askFor of [{ tool: "find", query: "zephyr" }, { tool: "find", query: "Dronecraft" }, { tool: "open", link: one.facts.skill }, { tool: "open", link: one.facts.both }, ...one.evidence.map((link) => ({ tool: "open", link })), { tool: "prove", skill: "soldering" }] as const) expect(JSON.stringify(askForOthers(db, one.choices, askFor as never, limit)), JSON.stringify(askFor)).not.toMatch(SECRET);
    expect(askForOthers(db, one.choices, { tool: "prove", skill: "dRONEcraft" }, limit).answer).toMatchObject({ skill: "dRONEcraft", answer: "unknown" });
    expect(askForOthers(db, one.choices, { tool: "status" }, limit).status).toEqual({ skills: 2, skillsWithLevel: 2 });

    // The owner's own model, over the chat and over MCP: the same as for something never told.
    const chat = await chatted(db, one.choices, one.shop, one.facts, one.evidence);
    expect(chat.words).not.toMatch(SECRET);
    expect(chat.opened).toEqual({ error: "Nothing is stored under that link." });
    expect(chat.status).toMatchObject({ status: { skills: 2, skillsWithLevel: 2, facts: 2, factsConfirmed: 2, factsDenied: 0, evidence: 2 } });
    for (const call of [{ tool: "find" as const, result: find(db, "zephyr") }, { tool: "open" as const, result: open(db, one.facts.both) }, { tool: "open" as const, result: open(db, one.evidence[0]!) }]) expect(forModel(call, limit).left).toEqual({ elsewhere: 0, waiting: 0 });
    const [hidden, never, opened, missing, status, shown] = await overMcp(one.home, one.shop, [["twin_prove", { skill: "dRONEcraft" }], ["twin_prove", { skill: "Basketry" }], ["twin_open", { link: one.facts.skill }], ["twin_open", { link: "sosia:fact/9999" }], ["twin_status", {}], ["twin_hardly_shown", {}]]);
    expect(hidden!.replace("dRONEcraft", "Basketry")).toBe(never);
    expect(opened).toBe(missing);
    expect(JSON.parse(status!)).toMatchObject({ status: { skills: 2, facts: 2, evidence: 2 } });
    expect(shown).not.toMatch(SECRET);

    // The list for a neighbour on that side.
    const neighbours = openNeighbours(one.home);
    const { neighbour } = addNeighbour(neighbours, { name: "Shop learner", reads: ["skills"] });
    changeNeighbour(neighbours, neighbour.id, { side: one.shop });
    neighbours.close();
    const page = JSON.stringify(skillsFor(one.home, { ...neighbour, side: one.shop }, {}));
    expect(page).not.toMatch(SECRET);
    expect(page).toContain("Soldering");
    expect(page).not.toContain(one.facts.project);

    // What a draft in that side may point at.
    expect(lookInTwin(db, limit)(one.facts.skill)).toEqual({ state: "unknown" });
    db.close();
    one.choices.close();
  });

  it("changes nothing about hardly shown in a side about work: no source, no count, no missing word", () => {
    const made = (outside: boolean) => {
      const home = path.join(twin().home, "pair");
      const db = createTwin(twinDbPath(home), "own");
      const yes = { confirmationState: "owner_confirmed" as const };
      const say = (target: Parameters<typeof addCareerEvidence>[0], sourceKind: "repo" | "site", source: string) => addCareerEvidence(target, { sourceKind, source, passage: "made up", stance: "affirms", ownerConfirmed: true }, { db, now: NOW });
      const work = upsertCareerNode({ kind: "skill", name: "Carpentry", fluencyTier: "proficient", ...yes }, { db, now: NOW });
      for (const at of ["a", "b", "c"]) say({ nodeId: work.id }, "repo", `https://example.org/${at}`);
      const both = upsertCareerNode({ kind: "skill", name: "Soldering", fluencyTier: "proficient", ...yes }, { db, now: NOW });
      say({ nodeId: both.id }, "repo", "https://example.org/d");
      const marked: number[] = [];
      if (outside) {
        const skill = upsertCareerNode({ kind: "skill", name: "Dronecraft", ...yes }, { db, now: NOW });
        const project = upsertCareerNode({ kind: "project", name: "Zirconwing", ...yes }, { db, now: NOW });
        const edge = linkCareerNodes({ fromId: project.id, toId: both.id, relation: "uses_skill" }, { db, now: NOW });
        say({ nodeId: skill.id }, "site", "https://zephyr.example/");
        for (const at of ["e", "f"]) addCareerEvidence({ edgeId: edge.id }, { sourceKind: "repo", source: `https://example.org/${at}`, passage: "zephyr Soldering", stance: "affirms", ownerConfirmed: true }, { db, now: NOW });
        marked.push(skill.id, project.id);
      }
      db.close();
      for (const id of marked) setLifeMark(home, id, "outside");
      for (let i = 0; i < 5; i += 1) addText(home, { name: `n${i}.txt`, text: `Dronecraft ${"x".repeat(i + 4)}` });
      const choices = openChoices(home);
      const shop = addSide(choices, { name: "Shop", tone: "" });
      setSideAsks(choices, shop.id, "work");
      for (const source of ["facts", "repo", "owner", "site", "document"]) (setSourceSide(choices, source, shop.id), setSourceSeen(choices, source, "public"));
      const read = openTwin(home);
      const side = sideLimit(read, choices, shop.id);
      const look = () => ({
        mine: hardlyShown(read, readHardlyShown(home), { side }),
        others: othersHardlyShown(read, readHardlyShown(home), { side, seen: () => "public", words: true, clients: [], scrub: (text) => text }),
      });
      const before = look();
      const { link } = addText(home, { name: "resume.txt", text: "A made-up resume." });
      markPublic(home, read, link, "resume");
      const after = look();
      read.close();
      choices.close();
      return { before, after };
    };
    const without = made(false);
    expect(made(true)).toEqual(without);
    expect([without.before.mine.known, without.after.mine.known]).toEqual([false, true]);
    expect(without.after.mine.words.map((w) => w.word)).toEqual(["Dronecraft"]);
    expect(without.after.mine.skills.map((s) => s.name)).toEqual(["Carpentry"]);
  });

  it("never answers for something at work of the same name, nor hides it", () => {
    const one = life();
    const write = new DatabaseSync(twinDbPath(one.home));
    const concept = upsertCareerNode({ kind: "concept", name: "Dronecraft", confirmationState: "owner_confirmed" }, { db: write, now: NOW });
    addCareerEvidence({ nodeId: concept.id }, { sourceKind: "repo", source: "https://example.org/z", passage: "Drew it at work", stance: "affirms", ownerConfirmed: true }, { db: write, now: NOW });
    write.close();
    const db = openTwin(one.home);
    const limit = sideLimit(db, one.choices, one.shop);
    const link = `sosia:fact/${concept.id}`;
    for (const answers of [named(db, "Wanted: Dronecraft"), resumeFacts(db, "Wanted: Dronecraft").requirements]) {
      expect(answers.map((row) => row.link)).toEqual([link]);
      expect(JSON.stringify(answers)).not.toMatch(/zephyr/);
    }
    expect(prove(db, "Dronecraft", limit).link).toBe(link);
    expect(forModel({ tool: "prove", result: prove(db, "Dronecraft", limit), requestedSkill: "Dronecraft" }, limit).answer).toMatchObject({ link });
    expect(askForOthers(db, one.choices, { tool: "prove", skill: "Dronecraft" }, limit).answer).toMatchObject({ link });
    // The owner, asking from all of their life, still gets the skill.
    expect(prove(db, "Dronecraft").link).toBe(one.facts.skill);
    db.close();
    one.choices.close();
  });

  it("comes in once let in, also a project that has no side of its own", () => {
    const one = life();
    const db = openTwin(one.home);
    setSourceSide(one.choices, "facts", null);
    expect(sideLimit(db, one.choices, one.shop)(one.facts.project)).toBe("hidden");
    letCross(db, one.choices, one.facts.project, one.shop, true);
    expect(sideLimit(db, one.choices, one.shop)(one.facts.project)).toBe("here");
    expect(sidesView(db, one.choices).letIn.map((piece) => piece.link)).toEqual([one.facts.project]);
    db.close();
    one.choices.close();
  });

  it("is in no resume, job answer or public copy", () => {
    const one = life();
    const db = openTwin(one.home);
    const wanted = "Wanted: Dronecraft, Soldering and Carpentry. Zirconwing.";
    expect(named(db, wanted).map((row) => row.skill).sort()).toEqual(["Carpentry", "Soldering"]);
    const facts = resumeFacts(db, wanted);
    expect(facts.requirements.map((row) => row.skill).sort()).toEqual(["Carpentry", "Soldering"]);
    expect(JSON.stringify(facts)).not.toMatch(SECRET);
    // The name asked for comes back as it was asked, and nothing else.
    expect(bears(db, "dronecraft")).toEqual({ skill: "dronecraft", answer: "unknown", transfers: [], held: 0 });
    expect(bears(db, "Carpentry")).toEqual({ skill: "Carpentry", answer: "unknown", transfers: [], held: 0 });
    const plan = planCopy(one.home);
    expect(JSON.stringify(plan)).not.toMatch(SECRET);
    expect(plan.skills.map((row) => row.name).sort()).toEqual(["Carpentry", "Soldering"]);
    expect(plan.out.outsideWork).toBe(1 + one.evidence.length);
    db.close();
    one.choices.close();
  });

  it("reaches the owner as before, and a side only once the owner says what it is about", async () => {
    const one = life();
    const db = openTwin(one.home);
    expect((await chatted(db, one.choices, undefined, one.facts, one.evidence)).words).toMatch(SECRET);
    expect(hardlyShown(db, readHardlyShown(one.home)).skills.map((row) => row.name)).toContain("Dronecraft");
    const club = addSide(one.choices, { name: "Hobby", tone: "" });
    // Its name says nothing. It may be work, so what is outside work only stays out.
    expect(sideLimit(db, one.choices, club.id)(one.facts.skill)).toBe("hidden");
    setSideAsks(one.choices, club.id, "outside");
    expect(sideLimit(db, one.choices, club.id)(one.facts.skill)).toBe("here");
    expect(sideLimit(db, one.choices, club.id)(one.facts.both)).toBe("here");
    db.close();
    setLifeMark(one.home, one.ids.work, "work");
    const again = openTwin(one.home);
    expect(sideLimit(again, one.choices, club.id)(one.facts.work)).toBe("hidden");
    expect(sideLimit(again, one.choices, one.shop)(one.facts.work)).toBe("here");
    again.close();
    one.choices.close();
  });

  it("comes in with what is said of it when the owner lets it in, and goes when they take that back", () => {
    const one = life();
    const db = openTwin(one.home);
    letCross(db, one.choices, one.facts.skill, one.shop, true);
    const node = () => sideLimit(db, one.choices, one.shop);
    expect([one.byName.node, one.byName.version].map((id) => node()(`sosia:evidence/${id}`))).toEqual(["here", "here"]);
    // Said of the project too, which did not come in.
    expect(node()(`sosia:evidence/${one.byName.edge}`)).toBe("hidden");
    expect(node()(one.facts.project)).toBe("hidden");
    expect(askForOthers(db, one.choices, { tool: "prove", skill: "Dronecraft" }, node()).answer).toMatchObject({ answer: "proven", evidence: [{}, {}, {}] });
    expect(named(db, "Dronecraft").map((row) => row.skill)).toEqual(["Dronecraft"]);
    expect(resumeFacts(db, "Dronecraft").facts.map((row) => row.name)).toEqual(["Dronecraft"]);
    expect(bears(db, "Carpentry").transfers.map((row) => row.from)).toEqual(["Dronecraft"]);
    expect(planCopy(one.home).skills.map((row) => row.name)).toContain("Dronecraft");
    expect(sidesView(db, one.choices).letIn).toEqual([{ link: one.facts.skill, title: "skill: Dronecraft", life: "outside", crosses: [one.shop] }]);
    expect(pieceSideView(db, one.choices, one.facts.skill)).toMatchObject({ skill: true, life: "outside", keptOutOf: [one.shop], crosses: [one.shop] });
    letCross(db, one.choices, one.facts.project, one.shop, true);
    expect(node()(`sosia:evidence/${one.byName.edge}`)).toBe("here");
    expect(sidesView(db, one.choices).pieces).toContainEqual(expect.objectContaining({ link: one.facts.project, crosses: [one.shop] }));
    letCross(db, one.choices, one.facts.skill, one.shop, false);
    expect(node()(one.facts.skill)).toBe("hidden");
    expect(named(db, "Dronecraft")).toEqual([]);
    expect(sidesView(db, one.choices).letIn).toEqual([]);
    // A skill nobody marked belongs to every side: there is nothing to let in.
    expect(() => letCross(db, one.choices, one.facts.work, one.shop, true)).toThrow(/every side/);
    db.close();
    one.choices.close();
  });

  it("changes no choice the owner made about a piece, whatever the mark becomes", () => {
    const one = life();
    let db = openTwin(one.home);
    const club = addSide(one.choices, { name: "Club", tone: "" });
    const [project, evidence] = [one.facts.project, `sosia:evidence/${one.open.work}`];
    db.close();
    setLifeMark(one.home, one.ids.project, null);
    db = openTwin(one.home);
    // The print is what it was before there were marks, so choices of an older Sosia still count.
    expect(infoOf(db, evidence, false)!.print).toBe(createHash("sha256").update("https://example.org/h\0Built a bench").digest("hex"));
    expect(infoOf(db, project, false)!.print).toBe(createHash("sha256").update("project\0Zirconwing\0zephyr build").digest("hex"));
    chooseSide(db, one.choices, project, club.id);
    letCross(db, one.choices, project, one.shop, true);
    expect(sideLimit(db, one.choices, one.shop)(project)).toBe("here");
    db.close();
    setLifeMark(one.home, one.ids.project, "outside");
    db = openTwin(one.home);
    // The yes was given before the mark, so it lets nothing in now.
    expect(sideLimit(db, one.choices, one.shop)(project)).toBe("hidden");
    expect(pieceSideView(db, one.choices, project)).toMatchObject({ side: club.id, from: "piece", again: false, crosses: [], keptOutOf: [club.id, one.shop] });
    expect(sidesView(db, one.choices).again).toEqual([]);
    letCross(db, one.choices, project, one.shop, true);
    letCross(db, one.choices, one.facts.skill, one.shop, true);
    db.close();
    setLifeMark(one.home, one.ids.project, null);
    setLifeMark(one.home, one.ids.skill, null);
    db = openTwin(one.home);
    expect(sideLimit(db, one.choices, one.shop)(project)).toBe("here");
    expect(sidesView(db, one.choices)).toMatchObject({ again: [], letIn: [] });
    db.close();
    one.choices.close();
  });

  it("goes out of a kept chat of that side once it is marked", async () => {
    const one = life();
    setLifeMark(one.home, one.ids.skill, null);
    setLifeMark(one.home, one.ids.project, null);
    let db = openTwin(one.home);
    const chat = await chatted(db, one.choices, one.shop, one.facts, one.evidence);
    expect(chat.sent).toEqual(expect.arrayContaining([one.facts.skill, ...one.evidence]));
    const kept = { id: "a", said: [], sent: chat.sent, side: one.shop };
    expect(goOn(db, kept).sent).toEqual(expect.arrayContaining([one.facts.skill, ...one.evidence]));
    db.close();
    setLifeMark(one.home, one.ids.skill, "outside");
    setLifeMark(one.home, one.ids.project, "outside");
    db = openTwin(one.home);
    const left = goOn(db, kept).sent;
    for (const link of [one.facts.skill, one.facts.project, ...one.evidence]) expect(left).not.toContain(link);
    expect(left).toContain(one.facts.both);
    db.close();
    one.choices.close();
  });

  it("is left out with no choices kept yet, and reading makes none", () => {
    const one = life();
    one.choices.close();
    for (const file of fs.readdirSync(one.home)) if (file.startsWith("choices.db")) fs.rmSync(path.join(one.home, file));
    const db = openTwin(one.home);
    expect(named(db, "Dronecraft")).toEqual([]);
    expect(resumeFacts(db, "Dronecraft").requirements).toEqual([]);
    expect(bears(db, "Dronecraft").answer).toBe("unknown");
    expect(fs.existsSync(choicesPath(one.home))).toBe(false);
    db.close();
  });
});

describe("saying it", () => {
  it("keeps the mark and since when in one write, clears either, and touches nothing else", () => {
    const { home, db } = twin();
    const id = upsertCareerNode({ kind: "skill", name: "Raku", attributes: { how: ["hobby"] } }, { db }).id;
    const employer = upsertCareerNode({ kind: "employer", name: "Kiln Works" }, { db }).id;
    db.close();
    const row = () => {
      const read = openTwin(home);
      try {
        return JSON.parse((read.prepare("SELECT attributes FROM career_nodes WHERE id = ?").get(id) as { attributes: string }).attributes);
      } finally {
        read.close();
      }
    };
    sayOfFact(home, id, { life: "outside", since: "since 2009, on and off" });
    expect(row()).toEqual({ how: ["hobby"], life: "outside", since: "2009", sinceOwn: true, sinceWords: "since 2009, on and off" });
    for (const [since, read] of [["2009-present", "2009"], ["2009-2015", "2009"], ["since 2009-ish", "2009"], ["since 2009-04", "2009-04"]] as const) {
      sayOfFact(home, id, { since });
      const now = openTwin(home);
      expect(getCareerNode(id, { db: now })!.attributes).toMatchObject({ since: read, sinceWords: since });
      now.close();
    }
    sayOfFact(home, id, { since: null });
    for (const since of ["0000", "1492", "2999", "2009-02-30", "2009-13", "a while", "12009"]) expect(() => sayOfFact(home, id, { life: "work", since }), since).toThrow(/Say a year/);
    expect(row().life).toBe("outside");
    sayOfFact(home, id, { since: null });
    expect(row()).toEqual({ how: ["hobby"], life: "outside" });
    setLifeMark(home, id, null);
    expect(row()).toEqual({ how: ["hobby"] });
    expect(() => setLifeMark(home, employer, "work")).toThrow(/Only a skill or a project/);
    expect(() => setLifeMark(home, 999, "work")).toThrow(/not here/);
  });

  it("over the window's own route: one write, refused on a mirror and before there is a twin", async () => {
    const one = life();
    one.choices.close();
    const mirror = path.join(twin().home, "mirror");
    makeDemo({ home: mirror, mode: "mirror" });
    const empty = path.join(twin().home, "empty");
    const calls = async (home: string, work: (send: (method: string, where: string, body?: unknown) => Promise<{ status: number; body: any }>) => Promise<void>) => {
      const session = new Session();
      const server = await startServer({ home, session });
      const origin = `http://127.0.0.1:${server.port}`;
      try {
        const { key } = (await (await fetch(`${origin}/api/start`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) })).json()) as { key: string };
        await work(async (method, where, body) => {
          const res = await fetch(`${origin}${where}`, { method, headers: { origin, authorization: `Bearer ${key}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
          return { status: res.status, body: await res.json() };
        });
      } finally {
        await server.close();
      }
    };
    await calls(one.home, async (send) => {
      const { work: id } = one.ids;
      expect(await send("POST", "/api/facts/life", { id, life: "outside", since: "2009" })).toEqual({ status: 200, body: { link: one.facts.work } });
      const fact = async () => (await send("GET", `/api/open?link=${encodeURIComponent(one.facts.work)}`)).body.fact.node.attributes;
      expect(await fact()).toMatchObject({ life: "outside", since: "2009" });
      const bad = await send("POST", "/api/facts/life", { id, life: "work", since: "3009" });
      expect([bad.status, bad.body.error.message]).toEqual([409, "Say a year that has begun, such as 2009. Nothing was changed."]);
      expect(await fact()).toMatchObject({ life: "outside", since: "2009" });
      expect((await send("POST", "/api/facts/life", { id, life: "hobby" })).status).toBe(400);
      expect((await send("POST", "/api/facts/life", { id: 9999, life: "work" })).status).toBe(404);
      await send("POST", "/api/facts/life", { id, life: null, since: null });
      expect(await fact()).toEqual({});
      expect((await send("PUT", `/api/sides/${one.shop}`, { asks: "outside" })).body.side).toMatchObject({ name: "Shop", asks: "outside" });
      expect((await send("PUT", `/api/sides/${one.shop}`, { name: "Shop floor" })).body.side).toMatchObject({ name: "Shop floor", asks: "outside" });
      expect((await send("PUT", `/api/sides/${one.shop}`, { asks: null })).body.side.asks).toBeNull();
      expect((await send("PUT", `/api/sides/${one.shop}`, { asks: "hobby" })).status).toBe(400);
    });
    await calls(mirror, async (send) => expect(await send("POST", "/api/facts/life", { id: 1, life: "work" })).toMatchObject({ status: 409, body: { error: { code: "mirror" } } }));
    await calls(empty, async (send) => expect(await send("POST", "/api/facts/life", { id: 1, life: "work" })).toMatchObject({ status: 409, body: { error: { code: "no_twin" } } }));
  });
});
