// rt-22: only invented records in disposable twins. Contract tests precede implementation.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createTwin, twinDbPath } from "../home.ts";
import { addCareerEvidence, invalidateCareerNode, linkCareerNodes, removeCareerNode, upsertCareerNode } from "../graph/index.ts";
import { addNeighbour, changeNeighbour, getNeighbour, neighboursPath, openNeighbours, removeNeighbour } from "../neighbours.ts";
import { buildServer } from "../mcp.ts";
import { addSide, openChoices, removeSide } from "../choices.ts";
import { chooseSeen } from "../for-others.ts";
import { sayYes } from "../yes.ts";
import { addDocument, suggest } from "../record.ts";
import { forget } from "../forget.ts";
import { skillsFor } from "../skills.ts";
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
function many(count: number) {
  db.exec("BEGIN");
  try { return Array.from({ length: count }, (_, i) => skill(`Weaving ${i}`)); } finally { db.exec("COMMIT"); }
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
    many(125);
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
    many(125);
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
    const nodes = many(125);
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

  it("answers as the documented example says, over a made-up twin", async () => {
    const doc = fs.readFileSync(path.join(import.meta.dirname, "../../docs/neighbours.md"), "utf8");
    const steps = JSON.parse(/```json skills-example\n([\s\S]*?)\n```/.exec(doc)![1]!) as Array<{ now?: string; arguments: Record<string, string | null>; answer: Record<string, unknown> }>;
    const shown = (node: { id: number }, extra: object = {}) => addCareerEvidence({ nodeId: node.id }, { sourceKind: "repo", source: "https://example.invalid/kiln-log", passage: "The kiln log uses Kiln control and Glaze maths.", ...extra }, { db });
    const kiln = skill("Kiln control"), glaze = skill("Glaze maths", "concept"), wheel = skill("Wheel throwing"), raku = skill("Raku firing"), slip = skill("Slip casting");
    db.prepare("UPDATE career_nodes SET fluency_tier = 'proficient', attributes = ?, last_practiced_at = '2026-05' WHERE id = ?").run(JSON.stringify({ aliases: ["Kiln running", " kiln control ", ""], how: ["job", "guessing"] }), kiln.id);
    shown(kiln); shown(glaze); sayYes(db, wheel.id);
    shown(raku, { source: "https://example.invalid/raku", passage: "Fires raku." });
    shown(raku, { source: "https://example.invalid/no-raku", passage: "Never fired raku.", stance: "denies" });
    const does: Record<string, () => void> = {
      "Glaze maths is renamed, Raku firing is made private, Slip casting is joined into Kiln control": () => {
        db.prepare("UPDATE career_nodes SET name = 'Glaze chemistry', attributes = ? WHERE id = ?").run(JSON.stringify({ life: "outside" }), glaze.id);
        privateSkill(raku.id);
        invalidateCareerNode(slip.id, { supersededBy: kiln.id }, { db });
      },
    };
    const client = await connect(), marks = new Map<string, string>();
    expect(steps.length).toBe(3);
    for (const step of steps) {
      if (step.now) does[step.now]!();
      const since = step.arguments.since ?? null;
      const said = await call(client, "twin_skills", { ...step.arguments, since: since === null ? null : marks.get(since) ?? since });
      if (typeof said.mark === "string") { marks.set(step.answer.mark as string, said.mark); said.mark = step.answer.mark; }
      expect(said).toEqual(step.answer);
    }
  });

  const evidence = (id: number, source: string, extra: object = {}) => addCareerEvidence({ nodeId: id }, { sourceKind: "repo", source, passage: `Both at ${source}`, ...extra }, { db });
  const used = async () => (await all(await connect())).skills.map(row => row.usedWith);
  it("co-use comes only from what this neighbour may see, that supports it, and that says used", async () => {
    const a = skill("Cloud weaving"), b = skill("Cloud knots");
    db.prepare("INSERT INTO episodes (id, source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at) VALUES (1, 'circleback', 'cb-99', '2026-01-01', 'Made-up call', '[]', 'Weaving and knots', '{}', 'x', '2026-01-01', '2026-01-01')").run();
    db.prepare("INSERT INTO passages (recording_id, seq, speaker, text, own) VALUES (1, 1, 'Robin Vale', 'Weaving and knots', 1)").run();
    const choices = openChoices(home);
    const tell = (item: { id: number }) => chooseSeen(db, choices, `sosia:evidence/${item.id}`, "described");
    try {
      for (const node of [a, b]) {
        // Told themselves, but from a recording that is private, one that is not here, or a source nobody knows.
        for (const source of ["sosia:recording/1#turn=1", "episode:circleback:cb-99", "sosia:recording/77#turn=1"]) tell(evidence(node.id, source, { sourceKind: "document" }));
        tell(evidence(node.id, "sosia:suggestion/5", { sourceKind: "answer" }));
        evidence(node.id, "https://example.invalid/never", { stance: "denies" });
        const aside = evidence(node.id, "https://example.invalid/settled");
        db.prepare("INSERT INTO evidence_set_aside (evidence_id, suggestion_id, at) VALUES (?, 1, '2026-01-01')").run(aside.id);
      }
    } finally { choices.close(); }
    const edge = linkCareerNodes({ fromId: a.id, toId: b.id, relation: "transfers_to", rationale: "Alike" }, { db });
    addCareerEvidence({ edgeId: edge.id }, { sourceKind: "repo", source: "https://example.invalid/alike", passage: "Alike" }, { db });
    db.prepare("DELETE FROM career_evidence WHERE stance = 'denies'").run();
    expect(await used()).toEqual([[], []]);
    // The same twin, once the recording may be told.
    const open = openChoices(home);
    try { chooseSeen(db, open, "sosia:recording/1", "described"); } finally { open.close(); }
    expect(await used()).toEqual([[link(b.id)], [link(a.id)]]);
  });

  it("evidence against a skill never shows it used", async () => {
    const a = skill("Cloud weaving"), b = skill("Cloud knots");
    evidence(a.id, "https://example.invalid/never", { stance: "affirms" });
    evidence(b.id, "https://example.invalid/never", { stance: "denies" });
    evidence(b.id, "https://example.invalid/yes");
    expect(await used()).toEqual([[], []]);
  });

  it("says a dispute, and never a yes beside it", async () => {
    const node = skill("Cloud weaving");
    evidence(node.id, "https://example.invalid/yes"); evidence(node.id, "https://example.invalid/no", { stance: "denies" });
    sayYes(db, node.id);
    evidence(node.id, "https://example.invalid/later", { stance: "denies" });
    const client = await connect(), [row] = (await all(client)).skills, proof = (await call(client, "twin_prove", { skill: node.name })).answer;
    expect(proof.answer).toBe("disputed");
    expect(row).toMatchObject({ disputed: true, confirmed: false, level: proof.level, proof: proof.proof });
  });

  it("does not tell where a private skill went", async () => {
    const hidden = skill("Private weaving"), target = skill("Weaving");
    const client = await connect(), first = await all(client);
    privateSkill(hidden.id);
    invalidateCareerNode(hidden.id, { supersededBy: target.id }, { db });
    expect((await all(client, first.mark)).skills).toEqual([{ link: link(hidden.id), state: "withdrawn" }]);
  });

  it("forgetting leaves nothing in the marks, and the next call starts over", async () => {
    const { link: doc } = addDocument(home, { name: "notes.txt", text: "Cloud weaving in a made-up loft." });
    const node = skill("Cloud weaving"), made = link(node.id);
    sayYes(db, node.id);
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${doc}#line=1`, passage: "Cloud weaving in a made-up loft." }, { db });
    const client = await connect(), first = await all(client);
    expect(fs.readFileSync(neighboursPath(home)).includes(made)).toBe(true);
    forget(home, doc);
    expect(fs.readFileSync(neighboursPath(home)).includes("sosia:fact/")).toBe(false);
    expect(await page(client, first.mark)).toEqual({ error: "mark_unknown" });
    expect((await page(client)).format).toBe("sosia.skills/1");
  });

  it("ignores and keeps marks it cannot read", async () => {
    skill("Cloud weaving");
    const store = openNeighbours(home);
    const odd = { newer: '{"v":2,"at":1}', broken: "{", older: '{"at":1,"rows":{}}', nothing: "null" };
    try {
      for (const [key, value] of Object.entries(odd)) store.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(`skills:${neighbourId}:${key}`, value);
      const client = await connect();
      for (const key of Object.keys(odd)) expect(await page(client, key)).toEqual({ error: "mark_unknown" });
      expect(await page(client, null, "x")).toEqual({ error: "mark_unknown" });
      expect(await page(client, null, "")).toEqual({ error: "mark_unknown" });
      for (let i = 0; i < 70; i++) await page(client);
      for (const key of Object.keys(odd)) expect(store.prepare("SELECT 1 FROM settings WHERE key = ?").get(`skills:${neighbourId}:${key}`)).toBeTruthy();
      expect(Number(store.prepare("SELECT count(*) AS n FROM settings WHERE key LIKE 'skills:%'").get()!.n)).toBe(64 + 4);
    } finally { store.close(); }
  });

  it("one neighbour's many calls do not push out another's mark", async () => {
    skill("Cloud weaving");
    const store = openNeighbours(home);
    const other = addNeighbour(store, { name: "Other learner", reads: ["skills"] }); store.close();
    const first = await all(await connect()), busy = await connect("Other learner", other.token);
    for (let i = 0; i < 70; i++) await page(busy);
    expect((await all(await connect(), first.mark)).skills).toEqual([]);
  });

  it("a side that was removed and one made after it do not share marks", async () => {
    skill("Cloud weaving");
    const choices = openChoices(home);
    try {
      const side = addSide(choices, { name: "First", tone: "" });
      change({ side: side.id });
      const client = await connect(), first = await all(client);
      choices.prepare("UPDATE sides SET made_at = '2020-01-01T00:00:00Z' WHERE id = ?").run(side.id);
      expect(await page(client, first.mark)).toEqual({ error: "mark_unknown" });
      removeSide(choices, side.id);
      expect((await page(client)).error).toBeTruthy();
    } finally { choices.close(); }
  });

  it("a neighbour removed after it was let in gets nothing and leaves nothing", () => {
    skill("Cloud weaving");
    const store = openNeighbours(home);
    try {
      const neighbour = getNeighbour(store, neighbourId)!;
      removeNeighbour(store, neighbourId);
      expect(skillsFor(home, neighbour, {})).toEqual({ error: "mark_unknown" });
      expect(store.prepare("SELECT key FROM settings WHERE key LIKE 'skills:%'").all()).toEqual([]);
    } finally { store.close(); }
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
    many(125);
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
