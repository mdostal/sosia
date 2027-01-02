// Gone is not held. A fact is hidden only when a hold is on record: the owner's, or the one Sosia put on a recording or
// a paper that may be private. A recording that is merely not in the twin, or has no words that can be read, hides
// nothing; one that was held stays held when its file is gone. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { themes } from "../connections.ts";
import { addCareerEvidence, upsertCareerNode, upsertSkillVersion } from "../graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../home.ts";
import { indexFacts } from "../import-gigradar.ts";
import { addNeighbour, openNeighbours } from "../neighbours.ts";
import { listEvidence, listFacts, listRecordings } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { addDocument, addTranscript, holdRecording, releaseRecording, sayYesToFact, write } from "../record.ts";
import { skillsFor } from "../skills.ts";
import { find, open, prove, resumeFacts, status } from "../twin.ts";
import { read } from "./interview-fixture.ts";

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW };
let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-gone-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Juno Pell"]));
  db.close();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const episode = (externalId: string, body: string): number =>
  write(home, (db) => Number(db.prepare("INSERT INTO episodes (source, external_id, title, body, content_hash, occurred_at, ingested_at, updated_at, metadata) VALUES ('circleback', ?, 'Studio call', ?, ?, ?, ?, ?, '{}')").run(externalId, body, `hash-${externalId}`, NOW, NOW, NOW).lastInsertRowid));
const plant = (source: string, name: string): number =>
  write(home, (db) => {
    const node = upsertCareerNode({ kind: "skill", name, fluencyTier: "working" }, { db, now: NOW });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source, passage: `${name} on Sundays` }, { db, now: NOW });
    indexFacts(db);
    return node.id;
  });
/** Takes the file away, as a copy from another program does. Forgetting it in Sosia takes its facts along. */
const lose = (table: "episodes" | "documents", id: number): void => write(home, (db) => { db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id); });
const TALK = "## Transcript\n\n- [0:05] **Juno Pell:** I fire the kiln on Sundays.\n";

/** Each way a source can be away: made here, and held first when a hold is on record. */
const AWAY: Array<[string, (held: boolean) => { source: string; then: () => void }]> = [
  ["an episode that is gone", (held) => {
    if (!held) return { source: "episode:circleback:gone-1", then: () => {} };
    const id = episode("gone-1", TALK);
    return { source: "episode:circleback:gone-1", then: () => { holdRecording(home, id); lose("episodes", id); } };
  }],
  ["a recording that is gone", (held) => {
    if (!held) return { source: "sosia:recording/9001#turn=0", then: () => {} };
    const id = episode("gone-2", TALK);
    return { source: `sosia:recording/${id}#turn=0`, then: () => { holdRecording(home, id); lose("episodes", id); } };
  }],
  ["a recording nobody can read", (held) => {
    const id = episode("mute-1", "");
    return { source: "episode:circleback:mute-1", then: () => { if (held) holdRecording(home, id); else releaseRecording(home, id); } };
  }],
  ["a paper that is gone", (held) => {
    const { id } = addDocument(home, { name: "gone.txt", text: "Ash Glazing on Sundays" }, at);
    addDocument(home, { name: "kept.txt", text: "So that no later paper gets the same number" }, at);
    return { source: `sosia:document/${id}#line=1`, then: () => { if (held) holdPaper(home, id); lose("documents", id); } };
  }],
];

/** Who shows the fact, by name. */
const shownBy = (id: number, name: string): Record<string, unknown> => {
  const store = openNeighbours(home), { neighbour } = addNeighbour(store, { name: `Reader ${++readers}`, reads: ["skills"] });
  store.close();
  return read(home, (db: DatabaseSync) => ({
    list: listFacts(db).items.map((row) => row.name), find: find(db, name).map((hit) => hit.link).filter((link) => link !== "sosia:evidence/1"), opens: open(db, `sosia:fact/${id}`) !== null, proves: prove(db, name).answer !== "unknown",
    resume: JSON.stringify(resumeFacts(db, name)).includes(name), theme: themes(db).some((theme) => theme.name === name),
    counts: [status(db).facts, status(db).skills, status(db).skillsWithLevel], neighbours: (skillsFor(home, neighbour, {}) as unknown as { skills: Array<{ name: string }> }).skills.map((skill) => skill.name),
  }));
};

describe.each(AWAY)("a fact known only from %s", (_what, make) => {
  it("is shown, counted, found, given to neighbours and confirmed like any other, as before", () => {
    const { source, then } = make(false), id = plant(source, "Ash Glazing");
    then();
    expect(shownBy(id, "Ash Glazing")).toEqual({ list: ["Ash Glazing"], find: [`sosia:fact/${id}`], opens: true, proves: true, resume: true, theme: expect.any(Boolean), counts: [1, 1, 1], neighbours: ["Ash Glazing"] });
    sayYesToFact(home, id, at);
    expect(read(home, (db) => status(db).factsConfirmed)).toBe(1);
  });

  it("is hidden while a hold is on record for it, whatever else is held or let go meanwhile", () => {
    const { source, then } = make(true), id = plant(source, "Ash Glazing");
    then();
    expect(read(home, (db) => find(db, "Glazing"))).toEqual([]);
    const hidden = { list: [], find: [], opens: false, proves: false, resume: false, theme: false, counts: [0, 0, 0], neighbours: [] };
    expect(shownBy(id, "Ash Glazing")).toEqual(hidden);
    expect(() => sayYesToFact(home, id, at)).toThrow(`No fact ${id}`);
    const other = addDocument(home, { name: "other.txt", text: "Something else entirely" }, at);
    holdPaper(home, other.id);
    releasePaper(home, other.id);
    addTranscript(home, { name: "new.txt", text: "Juno Pell: Nothing about that.", date: "2026-01-02" }, at);
    expect(shownBy(id, "Ash Glazing")).toEqual(hidden);
  });
});

let readers = 0;
it("a recording that comes back under its name is asked about itself, not about the one that went", () => {
  const first = episode("back-1", TALK), id = plant("episode:circleback:back-1", "Ash Glazing");
  holdRecording(home, first);
  lose("episodes", first);
  releaseRecording(home, episode("back-1", TALK));
  expect(read(home, (db) => listFacts(db).items.map((row) => row.link))).toEqual([`sosia:fact/${id}`]);
  expect(read(home, (db) => listEvidence(db).items[0]!.held)).toBeNull();
});

it("one source that is gone keeps a fact in sight beside one that is held", () => {
  const { id: paper } = addDocument(home, { name: "a.txt", text: "Ash Glazing on Sundays" }, at);
  const id = plant(`sosia:document/${paper}#line=1`, "Ash Glazing");
  holdPaper(home, paper);
  expect(read(home, (db) => listFacts(db).items)).toEqual([]);
  write(home, (db) => { addCareerEvidence({ nodeId: id }, { sourceKind: "document", source: "episode:circleback:gone-1", passage: "Ash Glazing" }, { db, now: NOW }); });
  expect(read(home, (db) => listFacts(db).items.map((row) => row.name))).toEqual(["Ash Glazing"]);
});

it("evidence the owner set aside hides neither a fact nor a version", () => {
  const id = plant("free.txt", "Ash Glazing");
  write(home, (db) => {
    const version = upsertSkillVersion({ skillId: id, version: "cone 6" }, { db, now: NOW });
    addCareerEvidence({ versionId: version.id }, { sourceKind: "document", source: "free.txt", passage: "cone six" }, { db, now: NOW });
    db.exec("INSERT INTO evidence_set_aside (evidence_id, suggestion_id, at) SELECT id, 1, created_at FROM career_evidence");
  });
  read(home, (db) => {
    expect(listFacts(db).items.map((row) => row.name)).toEqual(["Ash Glazing"]);
    expect((open(db, `sosia:fact/${id}`) as { fact: { versions: unknown[] } }).fact.versions).toHaveLength(1);
  });
});

it("the lists of evidence and recordings still say why words are not shown", () => {
  plant("episode:circleback:gone-1", "Ash Glazing");
  episode("mute-1", "");
  expect(read(home, (db) => listEvidence(db).items.map((row) => row.held))).toEqual(["its recording cannot be found"]);
  expect(read(home, (db) => listRecordings(db).items.map((row) => row.held))).toEqual(["no transcript"]);
});
