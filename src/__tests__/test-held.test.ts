// A passed test that names a held or missing recording: Waiting, its label, the other side of a dispute, a review and
// the yes give one answer (PANT-4797). Made-up people only; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { openChoices } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { askForOthers, chooseSeen } from "../for-others.ts";
import { addCareerEvidence, getCareerNode, upsertCareerNode } from "../graph/index.ts";
import { openTwin } from "../home.ts";
import { listFacts, listWaiting, waitingLabel } from "../owner.ts";
import { accept, decide, DecisionError, sayNoToFact, suggest, write, type Change } from "../record.ts";
import { waitingGroups } from "../review.ts";
import { statusWithin, prove, status, type Level } from "../twin.ts";

let root: string, home: string;
let server: AppServer | null = null;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-test-held-"));
  home = path.join(root, "twin");
  makeDemo({ home, mode: "own" });
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(root, { recursive: true, force: true });
});

const NOW = "2026-08-01T10:00:00.000Z", at = { now: NOW };
const SECRET = "Secret private words.";
function read<T>(work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}
const tables = (): string => read((db) => JSON.stringify(["career_nodes", "career_evidence", "owner_yes", "find_index", "held_evidence", "piece_origin", "suggestions"].map((name) => db.prepare(`SELECT * FROM "${name}" ORDER BY 1, 2`).all())));
const test = (name: string, level: Level): Change => ({ do: "test", kind: "skill", name, level, test: "Shop quiz" });
/** A waiting suggestion, as an older version or an import can have left it: `suggest` refuses a held turn itself. */
const leave = (source: string, change: Change, more: Array<{ source: string; passage: string }> = []): number =>
  write(home, (db) => Number(db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, ?, ?, ?)").run(source, JSON.stringify(change), more[0]?.passage ?? SECRET, JSON.stringify(more.map((one) => ({ ...one, place: null, change }))), `print-${source}-${change.name}`, NOW).lastInsertRowid));
const row = (id: number) => read((db) => listWaiting(db, { limit: 200 })).items.find((item) => item.type === "suggestion" && item.id === id)!;
const label = (id: number) => read((db) => waitingLabel(db, id));
const inReview = (id: number): boolean => read((db) => waitingGroups(db)).some((group) => group.ids.includes(id));
const recording = (externalId: string): number => read((db) => Number((db.prepare("SELECT id FROM episodes WHERE external_id = ?").get(externalId) as { id: number }).id));
const hold = (externalId: string): void => write(home, (db) => void db.prepare("INSERT INTO held_recordings (recording_id, reason) VALUES (?, 'may be private')").run(recording(externalId)));

async function window(): Promise<(body: unknown) => Promise<{ status: number; body: { error?: { code: string; message: string } } }>> {
  const session = new Session();
  server = await startServer({ home, session });
  const base = `http://127.0.0.1:${server.port}`;
  const send = (route: string, body: unknown, key = "") => fetch(`${base}/api/${route}`, { method: "POST", headers: { origin: base, "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) });
  const { key } = (await (await send("start", { code: session.pageCode })).json()) as { key: string };
  return async (body) => {
    const res = await send("suggestions/accept", body, key);
    return { status: res.status, body: (await res.json()) as { error?: { code: string; message: string } } };
  };
}

const GONE = "its recording cannot be found";
const sources: Array<[string, () => string, string]> = [
  ["a held recording", () => `sosia:recording/${recording("demo-errand")}`, "may be private"],
  ["a turn of a held recording", () => `sosia:recording/${recording("demo-errand")}#turn=0`, "may be private"],
  ["a held recording, named by its program", () => "episode:circleback:demo-errand", "may be private"],
  ["a missing recording", () => "sosia:recording/99999", GONE],
  ["a turn of a missing recording", () => "sosia:recording/99999#turn=0", GONE],
  ["a missing recording, named by its program", () => "episode:circleback:does-not-exist-999", GONE],
];

describe.each(sources)("a test from %s", (_what, link, why) => {
  it("only waits, in Waiting and in a review, and shows none of its words", () => {
    const id = leave(link(), test("Zig", "advanced"));
    expect(row(id)).toMatchObject({ held: why, label: null, passage: null, change: null });
    expect(label(id)).toBeNull();
    expect(inReview(id)).toBe(false);
    expect(JSON.stringify(row(id))).not.toContain(SECRET);
  });

  it("is refused with any label and without one: it stays waiting and nothing changes", async () => {
    const id = leave(link(), test("Zig", "advanced"));
    const send = await window(), before = tables();
    const words = "Zig: goes to advanced; the test is added as proof";
    for (const [body, code] of [[{ id, label: words }, "changed"], [{ id, label: null }, "decided"], [{ id }, "decided"], [{ id, change: test("Zig", "expert") }, "decided"]] as const) {
      const refused = await send(body);
      expect([refused.status, refused.body.error?.code]).toEqual([409, code]);
      expect(refused.body.error!.message).toMatch(/recording/);
    }
    expect(() => accept(home, [id], at)).toThrow(DecisionError);
    expect(() => decide(home, { yes: [{ id }], now: NOW })).toThrow(DecisionError);
    expect(tables()).toBe(before);
  });

  it("is the other side of a dispute without its words", () => {
    leave(link(), { do: "evidence", kind: "skill", name: "Brazing", stance: "denies" });
    const node = read((db) => Number((db.prepare("SELECT id FROM career_nodes WHERE name = 'Brazing'").get() as { id: number }).id));
    write(home, (db) => void addCareerEvidence({ nodeId: node }, { sourceKind: "answer", source: `${link()}`, passage: SECRET, stance: "denies" }, { db, now: NOW }));
    const id = leave("https://tests.example/1", test("Brazing", "advanced"), [{ source: "https://tests.example/1", passage: "Passed." }]);
    expect(row(id).against).toHaveLength(2);
    // Evidence says in its own words why it is held.
    expect(row(id).against.map((other) => other.held)).toEqual([why === GONE ? GONE : "its recording is held", why]);
    for (const other of row(id).against) expect(other).toMatchObject({ says: null, source: null, sourceName: null });
  });

  it("beside a free source shows only the free words, and a yes takes in only those", () => {
    const free = "https://tests.example/1";
    const id = leave(free, test("Zig", "advanced"), [{ source: free, passage: "Passed." }, { source: link(), passage: SECRET }]);
    // Nothing of the held one: no words, no link, no reason, no count.
    expect(row(id)).toMatchObject({ held: null, sources: [{ held: null, passage: "Passed.", source: free }] });
    for (const hidden of [SECRET, link(), why]) expect(JSON.stringify(row(id))).not.toContain(hidden);
    accept(home, [id], at);
    const zig = read((db) => prove(db, "Zig")) as { proof: number; evidence: Array<{ from: string; says: string }> };
    expect(zig.proof).toBe(3);
    expect(zig.evidence.filter((item) => item.from === "test").map((item) => item.says)).toEqual(["Passed."]);
  });
});

it.each([["episode:circleback:demo-planning"], ["sosia:recording/"]])("a recording held after its test was shown (%s): 409 changed, and nothing is stored", async (named) => {
  const link = named.endsWith("/") ? `${named}${recording("demo-planning")}` : named;
  expect(suggest(home, { source: link, change: test("Brazing", "advanced"), passage: "Passed." }, at)).toBe("added");
  const id = read((db) => listWaiting(db, { limit: 200 })).items.find((item) => item.from === link)!.id;
  const shown = label(id);
  expect(shown).toBe("Brazing: goes from intermediate to advanced");
  hold("demo-planning");
  const send = await window(), before = tables();
  expect(label(id)).toBeNull();
  expect(await send({ id, label: shown })).toEqual({ status: 409, body: { error: { code: "changed", message: "This changed since it was shown. Nothing was stored. Its recording is held now." } } });
  expect(tables()).toBe(before);
});

describe("the level Record and the count give is the one that stands", () => {
  const skill = (name: string) => read((db) => listFacts(db, { text: name, limit: 200 })).items.find((fact) => fact.name === name)!;
  const count = (): number => read((db) => {
    const all = status(db).skillsWithLevel;
    expect(statusWithin(db, () => "here").skillsWithLevel).toBe(all);
    return all;
  });
  const told = () => {
    const choices = openChoices(home);
    try {
      return read((db) => {
        for (const { name, link } of listFacts(db, { kind: "skill", limit: 200 }).items) if (["Enameling", "Kilnwork"].includes(name)) chooseSeen(db, choices, link, "described");
        return askForOthers(db, choices, { tool: "status" }).status;
      });
    } finally {
      choices.close();
    }
  };
  const file = (name: string, said: Level | null): number => {
    const change: Change = said ? { do: "level", kind: "skill", name, level: said } : { do: "fact", kind: "skill", name };
    accept(home, [leave(`https://notes.example/${name}`, change)], at);
    return read((db) => Number((db.prepare("SELECT id FROM career_nodes WHERE name = ?").get(name) as { id: number }).id));
  };
  const propose = (name: string): void => write(home, (db) => void upsertCareerNode({ kind: "skill", name, fluencyTier: "architect", confirmationState: "proposed" }, { db, now: NOW }));

  it("a proposal on a confirmed skill is not the owner's level", () => {
    const before = count(), others = told()!;
    const first = file("Enameling", "entry");
    file("Kilnwork", null);
    propose("Enameling");
    propose("Kilnwork");
    expect(read((db) => getCareerNode(first, { db }))!.fluencyTier).toBe("architect");
    expect(skill("Enameling")).toMatchObject({ confirmed: true, level: "entry" });
    expect(skill("Kilnwork")).toMatchObject({ confirmed: true, level: null });
    for (const name of ["Enameling", "Kilnwork"]) expect(skill(name).level).toBe((read((db) => prove(db, name)) as { level: Level | null }).level);
    expect(count()).toBe(before + 1);
    // A neighbour that may see both is told the same.
    expect(told()).toEqual({ skills: others.skills + 2, skillsWithLevel: others.skillsWithLevel + 1 });
  });

  it("a withdrawn skill has no level", () => {
    propose("Cobol");
    expect(skill("Cobol")).toMatchObject({ confirmed: false, level: "expert" });
    sayNoToFact(home, Number(skill("Cobol").link.split("/")[1]), at);
    expect(skill("Cobol")).toMatchObject({ withdrawn: true, level: null });
  });
});
