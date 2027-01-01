// All people, companies and words here are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addCareerEvidence, linkCareerNodes, upsertCareerNode, upsertSkillVersion } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { buildServer } from "../mcp.ts";
import { holdReason, isOwner, parseTranscript } from "../recordings.ts";
import { find, named, open, prove, resumeFacts, status } from "../twin.ts";

const OWNER = "Robin Vale";
let dir: string, home: string, source: string;

const transcript = (...lines: string[]) => `# Call\n\n## Notes\n\n- **Robin Vale:** not a turn\n\n## Transcript\n\n${lines.join("\n")}\n`;

function gigradarDb(): DatabaseSync {
  const db = new DatabaseSync(source);
  db.exec("PRAGMA synchronous = OFF");
  const skill = upsertCareerNode({ kind: "skill", name: "Soldering", fluencyTier: "working", confirmationState: "owner_confirmed" }, { db });
  addCareerEvidence({ nodeId: skill.id }, { sourceKind: "linkedin", source: "profile", passage: "Soldering" }, { db });
  addCareerEvidence({ nodeId: skill.id }, { sourceKind: "repo", source: "drone-board", passage: "Hand-soldered flight controller", ownerConfirmed: true }, { db });
  const rusty = upsertCareerNode({ kind: "skill", name: "Perl", fluencyTier: "rusty" }, { db });
  addCareerEvidence({ nodeId: rusty.id }, { sourceKind: "linkedin", source: "profile", passage: "Perl" }, { db });
  const split = upsertCareerNode({ kind: "skill", name: "Terraform", confirmationState: "owner_confirmed" }, { db });
  addCareerEvidence({ nodeId: split.id }, { sourceKind: "repo", source: "infra", passage: "main.tf" }, { db });
  addCareerEvidence({ nodeId: split.id }, { sourceKind: "answer", source: "form", passage: "No Terraform", stance: "denies" }, { db });
  db.exec(`CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, title TEXT NOT NULL, occurred_at TEXT NOT NULL, body TEXT NOT NULL, metadata TEXT NOT NULL);
           CREATE TABLE gigs (id INTEGER PRIMARY KEY, title TEXT);
           CREATE TABLE interview_sessions (id INTEGER PRIMARY KEY);
           CREATE TABLE interview_turns (id INTEGER PRIMARY KEY, session_id INTEGER NOT NULL REFERENCES interview_sessions(id));
           INSERT INTO interview_sessions VALUES (1); INSERT INTO interview_turns VALUES (1, 1);
           INSERT INTO gigs VALUES (1, 'A job');`);
  const add = db.prepare("INSERT INTO episodes VALUES (?, ?, ?, '2026-10-02T15:00:00Z', ?, ?)");
  const meta = JSON.stringify({ url: "https://recordings.example/1" });
  add.run(1, "circleback", "Kiln project", transcript("- [0:21] **Sam Orr:** Our kiln budget is secret.", "- [1:05] **Robin Vale:** I rebuilt the kiln controller", "and cut the cycle time.", "- [1:02:07] **Sam Orr:** Great."), meta);
  add.run(2, "circleback", "Clinic visit", transcript("- [0:05] **Robin Vale:** The diagnosis came back about the kiln."), meta);
  add.run(3, "circleback", "Panel", transcript("- [0:05] **Speaker 1:** I love the kiln."), meta);
  add.run(4, "circleback", "Silent", "# Silent\n", meta);
  return db;
}
const run = () => importGigradar({ source, home, ownerNames: [OWNER], now: "2026-10-03T00:00:00Z" });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-"));
  home = path.join(dir, "twin");
  source = path.join(dir, "gigs.db");
  gigradarDb().close();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("transcripts", () => {
  it("reads turns, hours and wrapped lines, and nothing outside the transcript", () => {
    expect(parseTranscript(transcript("- [1:02:07] **A B:** one", "two", "- **C:** three"))).toEqual([
      { atSeconds: 3727, speaker: "A B", text: "one two" },
      { atSeconds: null, speaker: "C", text: "three" },
    ]);
  });
  it("only takes an exact name as the owner", () => {
    expect(isOwner("robin  vale", [OWNER])).toBe(true);
    expect(isOwner("Robin", [OWNER])).toBe(false);
    expect(isOwner("Speaker 1", [OWNER])).toBe(false);
  });
  it("holds what may be private, whoever said it", () => {
    expect(holdReason("Call", [{ atSeconds: 1, speaker: OWNER, text: "ok" }, { atSeconds: 2, speaker: "X", text: "her biopsy" }], [OWNER])).toBe("may be private");
  });
});

describe("import", () => {
  it("copies the twin's tables, leaves the job tables and does not touch the source", () => {
    const before = fs.readFileSync(source);
    const report = run();
    expect(report.tables).toMatchObject({ career_nodes: 3, career_evidence: 5, episodes: 4 });
    expect(report.recordings).toEqual({ searchable: 1, held: { "may be private": 1, "owner's voice not named": 1, "no transcript": 1 } });
    expect(report.ownPassages).toBe(1);
    expect(fs.readFileSync(source).equals(before)).toBe(true);
    const db = openTwin(home);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'gigs'").get()).toBeUndefined();
    db.close();
    expect(fs.statSync(twinDbPath(home)).mode & 0o777).toBe(0o600);
  });
  it("can be repeated, and a failed one keeps the previous twin", () => {
    run();
    const db = new DatabaseSync(source);
    db.exec("ALTER TABLE career_nodes ADD COLUMN mystery TEXT");
    db.close();
    expect(run).toThrow(/mystery/);
    const twin = openTwin(home);
    expect(status(twin).facts).toBe(3);
    twin.close();
    expect(fs.readdirSync(home)).toEqual(["twin.db"]);
  });
  it("never overwrites a twin that owns its records, or a file that is not a twin", () => {
    createTwin(twinDbPath(home), "own").close();
    expect(run).toThrow(/owns its records/);
    fs.copyFileSync(source, twinDbPath(home));
    expect(run).toThrow(/not a twin/);
    expect(() => openTwin(home)).toThrow(/not a twin/);
  });
  it("needs to know who the owner is", () => {
    expect(() => importGigradar({ source, home, ownerNames: [" "] })).toThrow(/Name the owner/);
  });
});

describe("the door", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    run();
    db = openTwin(home);
  });
  afterEach(() => db.close());

  it("finds the owner's words and opens them at the minute", () => {
    const [hit] = find(db, "kiln controller");
    expect(hit).toMatchObject({ link: "sosia:recording/1#turn=1", title: "Kiln project at 1:05", standing: "said, not confirmed" });
    const opened = open(db, hit!.link) as { url: string; visibility: string; turns: Array<{ at: string; here: boolean; text: string }> };
    expect(opened).toMatchObject({ url: "https://recordings.example/1", visibility: "private" });
    expect(opened.turns.find((turn) => turn.here)).toMatchObject({ at: "1:05", text: "I rebuilt the kiln controller and cut the cycle time." });
    expect((open(db, "sosia:recording/1#t=70") as typeof opened).turns.find((turn) => turn.here)?.at).toBe("1:05");
  });
  it("does not find other people's words or held recordings", () => {
    expect(find(db, "budget secret")).toEqual([]);
    expect(find(db, "kiln", { kind: "recording" }).map((hit) => hit.link)).toEqual(["sosia:recording/1#turn=1"]);
    expect(open(db, "sosia:recording/2")).toEqual({ link: "sosia:recording/2", visibility: "private", date: "2026-10-02T15:00:00Z", held: "may be private" });
  });
  it("survives any query text", () => {
    for (const query of ['"', "a AND OR NOT", "C++ (.net)", "*", "", 'x" OR text:"y']) expect(() => find(db, query)).not.toThrow();
  });
  it("keeps level, proof and confirmation apart", () => {
    const soldering = prove(db, "soldering") as { evidence: Array<{ from: string; counts: boolean }> };
    expect(soldering).toMatchObject({ answer: "proven", level: "intermediate", proof: 3, confirmed: true });
    // A mirror has no date for the owner's yes, so only evidence with its own yes counts.
    expect(soldering.evidence.map((item) => [item.from, item.counts])).toEqual(expect.arrayContaining([["linkedin", false], ["repo", true]]));
    expect(prove(db, "Perl")).toMatchObject({ answer: "not proven yet", level: null, proof: 1, confirmed: false });
    expect(prove(db, "Terraform")).toMatchObject({ answer: "disputed" });
  });
  it("opens a fact with the same answer prove() gives, so the window can say disputed (PANT-4038)", () => {
    for (const skill of ["Terraform", "soldering", "Perl"]) {
      const proved = prove(db, skill) as { link: string; answer: string };
      expect(open(db, proved.link)).toMatchObject({ answer: proved.answer });
    }
  });
  it("says let me check, never no, when it does not know", () => {
    const answer = prove(db, "Welding");
    expect(answer).toMatchObject({ answer: "unknown" });
    expect(answer).not.toHaveProperty("say"); // the wording is the caller's
    expect(answer).not.toHaveProperty("level");
  });
  it("answers which of the owner's skills a listing names, and lists nothing else (so-25)", () => {
    const answers = named(db, "Wanted: hand soldering and Terraform. Bonus: welding, perlite, Go.") as Array<{ skill: string; answer: string; mentions?: unknown }>;
    expect(answers.map((item) => [item.skill, item.answer])).toEqual([["Soldering", "proven"], ["Terraform", "disputed"]]);
    expect(named(db, "Soldering, PERL").map((item) => [item.skill, item.answer])).toEqual([["Perl", "not proven yet"], ["Soldering", "proven"]]);
    expect(answers[0]).not.toHaveProperty("mentions");
    expect(named(db, "")).toEqual([]);
    for (const text of ['"', "C++ (.net)", "*", "--kind fact"]) expect(() => named(db, text)).not.toThrow();
  });
  it("gives the facts behind a resume for a listing: what it names and the work behind that, nothing else (PANT-4258)", () => {
    // A mirror twin is read-only: the made-up work goes into the GigRadar copy, then it is imported again.
    const src = new DatabaseSync(source);
    const node = (kind: Parameters<typeof upsertCareerNode>[0]["kind"], name: string, attributes = {}) => upsertCareerNode({ kind, name, attributes }, { db: src });
    const link = (fromId: number, toId: number, relation: Parameters<typeof linkCareerNodes>[0]["relation"]) => linkCareerNodes({ fromId, toId, relation }, { db: src });
    const solderingId = node("skill", "Soldering").id;
    upsertSkillVersion({ skillId: solderingId, version: "IPC-A-610" }, { db: src });
    const works = node("employer", "Kestrel Works", { start: "2021-01", end: "2024-06" });
    const bench = node("role", "Bench Technician", { start: "2021-01" });
    const board = node("project", "Drone board");
    const shipped = node("outcome", "Shipped 40 boards a week");
    const live = node("deployment", "https://drone.example", { url: "https://drone.example" });
    const lathe = node("skill", "Lathe work");
    const mill = node("employer", "Quiet Mill");
    const clerk = node("role", "Clerk");
    link(bench.id, works.id, "role_at");
    link(board.id, works.id, "part_of");
    link(board.id, solderingId, "uses_skill");
    link(board.id, lathe.id, "uses_skill");
    link(board.id, shipped.id, "achieved");
    link(board.id, live.id, "deployed_as");
    link(clerk.id, mill.id, "role_at");
    addCareerEvidence({ nodeId: bench.id }, { sourceKind: "linkedin", source: "profile", passage: "Hand soldering for repair jobs." }, { db: src });
    addCareerEvidence({ nodeId: board.id }, { sourceKind: "repo", source: "drone-board", passage: "Laid out and soldered the flight controller." }, { db: src });
    addCareerEvidence({ nodeId: board.id }, { sourceKind: "answer", source: "answer:1", passage: "I soldered every board myself.", stance: "affirms" }, { db: src });
    src.close();
    db.close();
    run();
    db = openTwin(home);

    const answer = resumeFacts(db, "Wanted: soldering and Terraform.");
    expect(answer.requirements.map((item) => [item.skill, item.answer])).toEqual([["Soldering", "proven"]]); // Terraform stands disputed
    const byName = new Map(answer.facts.map((fact) => [fact.name, fact]));
    expect([...byName.keys()].sort()).toEqual(["Bench Technician", "Drone board", "Kestrel Works", "Lathe work", "Shipped 40 boards a week", "Soldering", "https://drone.example"]);
    expect(byName.get("Kestrel Works")).toMatchObject({ kind: "employer", start: "2021-01", end: "2024-06" });
    expect(byName.get("https://drone.example")).toMatchObject({ kind: "deployment", url: "https://drone.example" });
    expect(byName.get("Soldering")!.versions.map(({ version }) => version)).toEqual(["IPC-A-610"]);
    expect(byName.get("Drone board")!.evidence.map(({ says, from, answer: own }) => [says, from, own])).toEqual([
      ["Laid out and soldered the flight controller.", "repo", false],
      ["I soldered every board myself.", "answer", true],
    ]);
    expect(answer.edges).toContainEqual({ from: `sosia:fact/${bench.id}`, to: `sosia:fact/${works.id}`, relation: "role_at" });
    expect(answer.edges.every(({ from, to }) => answer.facts.some((fact) => fact.link === from) && answer.facts.some((fact) => fact.link === to))).toBe(true);
    expect(resumeFacts(db, "Wanted: welding.")).toEqual({ requirements: [], facts: [], edges: [] });
    for (const text of ["", '"', "C++ (.net)", "*"]) expect(() => resumeFacts(db, text)).not.toThrow();
  });
  it("every link it hands out opens", () => {
    const links = ["kiln", "soldering", "terraform", "perl"].flatMap((word) => find(db, word)).map((hit) => hit.link);
    links.push(...["Soldering", "Terraform"].flatMap((name) => (prove(db, name) as { evidence: Array<{ link: string }> }).evidence.map((item) => item.link)));
    expect(links.length).toBeGreaterThan(6);
    for (const link of links) expect(open(db, link), link).toBeTruthy();
    expect(() => open(db, "file:///etc/passwd")).toThrow(/Not a twin link/);
  });
  it("answers the same over MCP, reading only, and can only suggest", async () => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([buildServer(home).connect(a), client.connect(b)]);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["twin_find", "twin_open", "twin_prove", "twin_status", "twin_suggest", "twin_hardly_shown", "twin_auto_look"]);
    // Every tool but twin_suggest reads; none says yes, no or takes back (ap-23). twin_hardly_shown (ap-29) reads both lists.
    expect(tools.filter((tool) => !tool.annotations?.readOnlyHint).map((tool) => tool.name)).toEqual(["twin_suggest"]);
    expect(tools.map((tool) => tool.name).join(" ")).not.toMatch(/accept|refuse|take|yes|decide|confirm/i);
    const result = (await client.callTool({ name: "twin_find", arguments: { query: "kiln controller" } })) as { content: Array<{ text: string }> };
    const found = JSON.parse(result.content[0]!.text) as { passages: Array<{ link: string; found: string }>; meaning: { on: boolean } };
    expect(found.passages.map((passage) => passage.link)).toEqual(find(db, "kiln controller").map((hit) => hit.link));
    expect(found.passages.every((passage) => passage.found === "words")).toBe(true);
    expect(found.meaning.on).toBe(false);

    // Through forModel() too, prove and status keep level, proof, freshness, confirmation and counts.
    const call = async (name: string, args: Record<string, unknown>) => JSON.parse(((await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> }).content[0]!.text);
    const proven = await call("twin_prove", { skill: "Soldering" });
    const direct = prove(db, "Soldering") as { level: string; proof: number; fresh: unknown; confirmed: boolean; held: number; evidence: Array<{ link: string; counts: boolean }> };
    expect(proven.answer).toMatchObject({ skill: "Soldering", level: direct.level, proof: direct.proof, fresh: direct.fresh, confirmed: direct.confirmed, held: direct.held });
    expect(proven.answer.evidence.map((item: { counts: boolean }) => item.counts)).toEqual(direct.evidence.map((item) => item.counts));
    expect(proven.passages.map((passage: { link: string }) => passage.link)).toEqual(expect.arrayContaining(direct.evidence.map((item) => item.link)));
    expect((await call("twin_prove", { skill: "Welding" })).answer).toMatchObject({ answer: "unknown", say: expect.stringContaining("add it") });
    const counted = await call("twin_status", {});
    expect(counted.status).toEqual(JSON.parse(JSON.stringify(status(db))));
    const opened = await call("twin_open", { link: found.passages[0]!.link });
    expect(opened.passages.map((passage: { link: string }) => passage.link)).toContain(found.passages[0]!.link);
    await client.close();
  });
  it("gives the owner's chat the four reads only: its model cannot suggest (ap-23)", async () => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([buildServer(home, undefined, { readsOnly: true }).connect(a), client.connect(b)]);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["twin_find", "twin_open", "twin_prove", "twin_status"]);
    expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
    await client.close();
  });
  it("refuses a twin from a newer version", () => {
    const newer = new DatabaseSync(twinDbPath(home));
    setMeta(newer, "x", "y");
    newer.exec("PRAGMA user_version = 99");
    newer.close();
    expect(() => openTwin(home)).toThrow(/newer Sosia/);
  });
});
