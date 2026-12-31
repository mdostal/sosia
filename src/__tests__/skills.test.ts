// rt-22: only invented records in disposable twins. Contract tests precede implementation.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createTwin, twinDbPath } from "../home.ts";
import { addCareerEvidence, invalidateCareerNode, removeCareerNode, upsertCareerNode } from "../graph/index.ts";
import { addNeighbour, changeNeighbour, openNeighbours, removeNeighbour } from "../neighbours.ts";
import { buildServer } from "../mcp.ts";
import { addSide, openChoices } from "../choices.ts";
import { chooseSeen } from "../for-others.ts";
import { sayYes } from "../yes.ts";
import { suggest } from "../record.ts";
import { DatabaseSync } from "node:sqlite";

let home: string;
let db: DatabaseSync;
let token: string;
let neighbourId: number;
const clients: Client[] = [];
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-skills-"));
  db = createTwin(twinDbPath(home), "own");
  const neighbours = openNeighbours(home);
  const made = addNeighbour(neighbours, { name: "Test learner", reads: ["skills", "prove", "open", "find", "status"] });
  token = made.token;
  neighbourId = made.neighbour.id;
  neighbours.close();
});
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
  db.close();
  fs.rmSync(home, { recursive: true, force: true });
});
const link = (id: number) => `sosia:fact/${id}`;
function skill(name: string, kind: "skill" | "concept" | "methodology" = "skill") {
  return upsertCareerNode({ kind, name }, { db });
}
function change(value: Parameters<typeof changeNeighbour>[2]) {
  const store = openNeighbours(home);
  try { return changeNeighbour(store, neighbourId, value); } finally { store.close(); }
}
async function connect(name = "Test learner", key = token) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "Invented test client", version: "1" });
  clients.push(client);
  await Promise.all([buildServer(home, undefined, { as: name, token: key }).connect(a), client.connect(b)]);
  return client;
}
type Row = { link: string; state: string; name?: string; [key: string]: unknown };
type Page = { format: string; mark: string; next: string | null; skills: Row[]; error?: string };
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<any> {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError, JSON.stringify(result)).not.toBe(true);
  return JSON.parse((result.content as Array<{ text: string }>)[0]!.text);
}
async function page(client: Client, since: string | null = null, cursor: string | null = null): Promise<Page> {
  return call(client, "twin_skills", { since, page: cursor });
}
async function all(client: Client, since: string | null = null) {
  let result = await page(client, since);
  expect(result.format).toBe("sosia.skills/1");
  const mark = result.mark;
  const skills = [...result.skills];
  for (let count = 0; result.next !== null; count++) {
    expect(count).toBeLessThan(20);
    result = await page(client, since, result.next);
    expect(result.mark).toBe(mark);
    skills.push(...result.skills);
  }
  return { mark, skills };
}
function privateSkill(id: number) {
  const choices = openChoices(home);
  try { chooseSeen(db, choices, link(id), "private"); } finally { choices.close(); }
}

describe("twin_skills sosia.skills/1", () => {
  it("requires its own permission, rechecks revocation and keeps owner/public servers without the tool", async () => {
    skill("Cloud weaving");
    const client = await connect();
    expect((await client.listTools()).tools.find(t => t.name === "twin_skills")?.annotations?.readOnlyHint).toBe(true);
    change({ reads: ["prove", "status"] });
    const denied = await page(client);
    expect(denied.error).toBeTruthy();
    expect(denied.skills).toBeUndefined();
    change({ reads: ["skills"] });
    expect((await all(client)).skills).toHaveLength(1);
    change({ on: false });
    expect((await page(client)).error).toBeTruthy();
    for (const options of [{}, { forOthers: true }, { readsOnly: true }]) {
      const [a, b] = InMemoryTransport.createLinkedPair();
      const owner = new Client({ name: "Test owner", version: "1" });
      clients.push(owner);
      await Promise.all([buildServer(home, undefined, options).connect(a), owner.connect(b)]);
      expect((await owner.listTools()).tools.map(t => t.name)).not.toContain("twin_skills");
    }
  });

  it("exports kinds, unknown nulls and the same scoped proof and yes as twin_prove", async () => {
    const node = skill("Cloud weaving");
    sayYes(db, node.id);
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: "hidden-note", passage: "Cloud weaving with private details." }, { db });
    skill("Cloud theory", "concept");
    skill("Cloud method", "methodology");
    skill("Not a skill", "skill");
    const client = await connect();
    const result = await all(client);
    const proof = (await call(client, "twin_prove", { skill: node.name })).answer;
    expect(result.skills.find(row => row.link === link(node.id))).toMatchObject({
      state: "present", name: node.name, otherNames: [], kind: "skill", life: null, how: [], lastUsed: null,
      level: proof.level, proof: proof.proof, proofMeans: proof.proofMeans, confirmed: proof.confirmed, usedWith: [],
    });
    expect(result.skills.map(row => row.kind)).toEqual(expect.arrayContaining(["skill", "concept", "method"]));
    expect(JSON.stringify(result)).not.toContain("private details");
  });

  it("does not turn an unanswered suggestion into a skill", async () => {
    suggest(home, { source: "made-up-note", passage: "I can weave clouds.", change: { do: "fact", kind: "skill", name: "Pending weaving" } });
    expect((await all(await connect())).skills).toEqual([]);
  });

  it("keeps rename links stable and returns only changes after a durable mark", async () => {
    const node = skill("Old weaving");
    const first = await all(await connect());
    db.prepare("UPDATE career_nodes SET name = ? WHERE id = ?").run("New weaving", node.id);
    const next = await all(await connect(), first.mark);
    expect(next.skills).toEqual([expect.objectContaining({ link: link(node.id), name: "New weaving", state: "present" })]);
    expect((await all(await connect(), next.mark)).skills).toEqual([]);
  });

  it("withdraws removed, refused, joined and private records without names or reasons", async () => {
    const removed = skill("Removed weaving"), refused = skill("Refused weaving"), joined = skill("Joined weaving"), hidden = skill("Private weaving"), target = skill("Remaining weaving");
    const client = await connect();
    const first = await all(client);
    removeCareerNode(removed.id, { db });
    invalidateCareerNode(refused.id, {}, { db });
    invalidateCareerNode(joined.id, { supersededBy: target.id }, { db });
    privateSkill(hidden.id);
    const next = await all(client, first.mark);
    expect(next.skills).toEqual(expect.arrayContaining([
      { link: link(removed.id), state: "withdrawn" }, { link: link(refused.id), state: "withdrawn" },
      { link: link(joined.id), state: "withdrawn", joinedInto: link(target.id) }, { link: link(hidden.id), state: "withdrawn" },
    ]));
    privateSkill(target.id);
    const replay = await all(client, first.mark);
    expect(replay.skills.find(row => row.link === link(joined.id))).toEqual({ link: link(joined.id), state: "withdrawn" });
  });

  it("does not disclose explicitly private skills through existing neighbour doors", async () => {
    const node = skill("Secret weaving");
    const client = await connect();
    await all(client);
    privateSkill(node.id);
    expect((await all(client)).skills).toEqual([]);
    expect((await call(client, "twin_prove", { skill: node.name })).answer.answer).toBe("unknown");
    const opened = await call(client, "twin_open", { link: link(node.id) });
    expect(JSON.stringify(opened)).not.toContain(node.name);
    expect(JSON.stringify(await call(client, "twin_find", { query: "weaving" }))).not.toContain(node.name);
  });

  it("keeps skills across sides but excludes co-use from hidden or other-side pieces", async () => {
    const a = skill("Cloud weaving"), b = skill("Cloud knots");
    for (const node of [a, b]) addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: "same-private-document", passage: "Cloud weaving and Cloud knots used together." }, { db });
    const choices = openChoices(home);
    const side = addSide(choices, { name: "Made-up side", tone: "Plain." });
    choices.close();
    change({ side: side.id });
    const result = await all(await connect());
    expect(result.skills).toHaveLength(2);
    expect(result.skills.every(row => Array.isArray(row.usedWith) && row.usedWith.length === 0)).toBe(true);
  });

  it("rejects unknown marks, other-neighbour marks and cursors", async () => {
    for (let i = 0; i < 125; i++) skill(`Weaving ${i}`);
    const client = await connect();
    expect(await page(client, "made-up-unknown-mark")).toEqual({ error: "mark_unknown" });
    const first = await page(client);
    expect(first.next).toEqual(expect.any(String));
    const store = openNeighbours(home);
    const other = addNeighbour(store, { name: "Other learner", reads: ["skills"] });
    store.close();
    const outsider = await connect("Other learner", other.token);
    expect(await page(outsider, first.mark)).toEqual({ error: "mark_unknown" });
    expect((await page(outsider, null, first.next)).error).toBeTruthy();
    expect((await page(client, null, "made-up-cursor")).error).toBeTruthy();
  });

  it("pages consistently and never loses a change made between pages", async () => {
    for (let i = 0; i < 125; i++) skill(`Weaving ${i}`);
    const client = await connect();
    const first = await page(client);
    expect(first.skills.length).toBeLessThanOrEqual(100);
    expect(first.next).toEqual(expect.any(String));
    const target = first.skills[0]!;
    db.prepare("UPDATE career_nodes SET name = ? WHERE id = ?").run("Changed during load", Number(target.link.split("/").at(-1)));
    const continuation = await page(client, null, first.next);
    if (continuation.error) {
      expect(continuation.error).toBe("mark_unknown");
      expect((await all(client)).skills.find(row => row.link === target.link)?.name).toBe("Changed during load");
    } else {
      expect(continuation.mark).toBe(first.mark);
      expect(new Set([...first.skills, ...continuation.skills].map(row => row.link)).size).toBe(125);
      expect((await all(client, first.mark)).skills).toContainEqual(expect.objectContaining({ link: target.link, name: "Changed during load" }));
    }
  });

  it("never emits saved private names when visibility is revoked during pagination", async () => {
    const nodes = Array.from({ length: 125 }, (_, i) => skill(`Weaving ${i}`));
    const client = await connect();
    const first = await page(client);
    expect(first.next).toEqual(expect.any(String));
    const unseen = nodes.find(node => !first.skills.some(row => row.link === link(node.id)))!;
    privateSkill(unseen.id);
    const next = await page(client, null, first.next);
    expect(JSON.stringify(next)).not.toContain(unseen.name);
    if (next.error) expect(next.error).toBe("mark_unknown");
    else expect(next.skills.find(row => row.link === link(unseen.id))?.state).not.toBe("present");
  });

  it("executes the documented skills example with a made-up twin", async () => {
    const doc = fs.readFileSync(path.join(import.meta.dirname, "../../docs/neighbours.md"), "utf8");
    const examples = [...doc.matchAll(/```json skills-example\n([\s\S]*?)\n```/g)].map(match => JSON.parse(match[1]!));
    expect(examples.length).toBeGreaterThan(0);
    const client = await connect();
    for (const example of examples) {
      expect(example.call).toBe("twin_skills");
      expect(await call(client, example.call, example.arguments)).toMatchObject(example.answer);
    }
  });

  it("reports co-use from visible shared evidence and removes it when that evidence becomes private", async () => {
    const a = skill("Cloud weaving"), b = skill("Cloud knots");
    const pieces = [a, b].map(node => addCareerEvidence({ nodeId: node.id }, {
      sourceKind: "repo", source: "https://example.invalid/cloud-demo", passage: "Cloud weaving and Cloud knots used together.",
    }, { db }));
    const client = await connect();
    const first = await all(client);
    expect(first.skills.find(row => row.link === link(a.id))?.usedWith).toEqual([link(b.id)]);
    expect(first.skills.find(row => row.link === link(b.id))?.usedWith).toEqual([link(a.id)]);
    const choices = openChoices(home);
    try { for (const item of pieces) chooseSeen(db, choices, `sosia:evidence/${item.id}`, "private"); } finally { choices.close(); }
    const next = await all(client, first.mark);
    expect(next.skills).toHaveLength(2);
    expect(next.skills.every(row => Array.isArray(row.usedWith) && row.usedWith.length === 0)).toBe(true);
  });

  it("expires old marks and scopes them to token generations and recreated neighbours", async () => {
    skill("Cloud weaving");
    const client = await connect();
    const old = await all(client);
    const date = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 8 * 24 * 60 * 60 * 1000);
    try { expect(await page(client, old.mark)).toEqual({ error: "mark_unknown" }); } finally { date.mockRestore(); }
    const beforeRotation = await all(client);
    const rotated = change({ newToken: true })!;
    const renewed = await connect("Test learner", rotated.token!);
    expect(await page(renewed, beforeRotation.mark)).toEqual({ error: "mark_unknown" });
    expect((await page(client)).error).toBeTruthy();
    const beforeRemoval = await all(renewed);
    const store = openNeighbours(home);
    removeNeighbour(store, neighbourId);
    const recreated = addNeighbour(store, { name: "Test learner", reads: ["skills"] });
    store.close();
    expect(recreated.neighbour.id).toBe(neighbourId);
    expect(await page(await connect("Test learner", recreated.token), beforeRemoval.mark)).toEqual({ error: "mark_unknown" });
  });

  it("rejects incomplete marks and old cursors after the neighbour changes side", async () => {
    for (let i = 0; i < 125; i++) skill(`Weaving ${i}`);
    const client = await connect();
    const first = await page(client);
    expect(first.next).toEqual(expect.any(String));
    expect(await page(client, first.mark)).toEqual({ error: "mark_unknown" });
    const choices = openChoices(home);
    const side = addSide(choices, { name: "Different side", tone: "Plain." });
    choices.close();
    change({ side: side.id });
    expect(await page(client, null, first.next)).toEqual({ error: "mark_unknown" });
    const restarted = await all(client);
    expect(restarted.skills).toHaveLength(125);
  });
});
