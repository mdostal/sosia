// so-18: what is held stays held, a withdrawn fact backs nothing, and only
// what the owner said yes to is proof. All people, companies and words here
// are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addCareerEvidence, confirmCareerEvidenceBySource, invalidateCareerNode, linkCareerNodes, upsertCareerNode, upsertSkillVersion } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { find, open, prove, status } from "../twin.ts";
import { sayYes } from "../yes.ts";

const OWNER = "Robin Vale";
let dir: string, home: string, source: string;

const transcript = (...lines: string[]) => `# Call\n\n## Transcript\n\n${lines.join("\n")}\n`;
/** The held turn, quoted word for word by evidence that does not name its recording. */
const HELD_TURN = "markerspoken the diagnosis came back about the glaze recipe markerquote";

/** Every field of the held recording, and of the evidence taken from it, carries a word with "marker" in it. */
function gigradarDb(): void {
  const db = new DatabaseSync(source);
  db.exec("PRAGMA synchronous = OFF"); // a throwaway file: waiting for a busy disk after every row took 30 s
  const opts = { db, now: "2026-10-01T00:00:00.000Z" };
  db.exec(`CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, occurred_at TEXT NOT NULL, body TEXT NOT NULL, metadata TEXT NOT NULL, UNIQUE (source, external_id))`);
  const add = db.prepare("INSERT INTO episodes VALUES (?, ?, ?, ?, '2026-10-02T15:00:00Z', ?, ?)");
  add.run(1, "circleback", "open-1", "Studio call", transcript("- [0:10] **Robin Vale:** I fire the kiln on Sundays and glaze stoneware."), JSON.stringify({ url: "https://recordings.example/1" }));
  add.run(2, "circleback", "markerexternal", "markertitle clinic", transcript(`- [0:05] **${OWNER}:** ${HELD_TURN}`, "- [0:09] **Markerspeaker Orr:** markerother words"), JSON.stringify({ url: "https://markerurl.example/2", note: "markermeta" }));
  add.run(3, "mail", "mail-7", "A letter", "Hello", "{}");

  const glazing = upsertCareerNode({ kind: "skill", name: "Glazing", fluencyTier: "proficient", confirmationState: "owner_confirmed" }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "answer", source: "answer:glazing", passage: "I glaze stoneware every week", ownerConfirmed: true }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "document", source: "episode:circleback:markerexternal", passage: "markerevidence glaze chemistry", ownerConfirmed: true }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "owner", source: "owner via MCP", passage: `As I said, ${HELD_TURN}.`, ownerConfirmed: true }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "document", source: "episode:circleback:markergone", passage: "markerlost kiln wash", ownerConfirmed: true }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "document", source: "episode:circleback:open-1", passage: "fires the kiln on Sundays", ownerConfirmed: true }, opts);
  addCareerEvidence({ nodeId: glazing.id }, { sourceKind: "document", source: "episode:mail:mail-7", passage: "wrote about celadon", ownerConfirmed: true }, opts);
  const version = upsertSkillVersion({ skillId: glazing.id, version: "cone 6" }, opts);
  addCareerEvidence({ versionId: version.id }, { sourceKind: "document", source: "episode:circleback:markerexternal", passage: "markerversion cone six" }, opts);
  const studio = upsertCareerNode({ kind: "project", name: "Pottery studio" }, opts);
  const edge = linkCareerNodes({ fromId: studio.id, toId: glazing.id, relation: "uses_skill" }, opts);
  addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: "episode:circleback:markerexternal", passage: "markeredge studio glazes" }, opts);

  const fortran = upsertCareerNode({ kind: "skill", name: "Fortran", fluencyTier: "proficient", confirmationState: "owner_confirmed" }, opts);
  addCareerEvidence({ nodeId: fortran.id }, { sourceKind: "answer", source: "answer:fortran", passage: "Fortran solvers for kiln heat flow", ownerConfirmed: true }, opts);
  invalidateCareerNode(fortran.id, {}, { db, now: "2026-10-01T01:00:00.000Z" });
  db.close();
}
const run = (extra: Partial<Parameters<typeof importGigradar>[0]> = {}) => importGigradar({ source, home, ownerNames: [OWNER], now: "2026-10-03T00:00:00Z", ...extra });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-"));
  home = path.join(dir, "twin");
  source = path.join(dir, "gigs.db");
  gigradarDb();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("held words stay held", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    const report = run();
    expect(report.recordings.held).toEqual({ "may be private": 1 });
    db = openTwin(home);
  });
  afterEach(() => db.close());

  it("a marker in every field of a held piece is in no answer", () => {
    const answers: unknown[] = [];
    const words = ["markertitle", "markerspoken", "markerquote", "markerother", "markerspeaker", "markerurl", "markermeta", "markerexternal", "markerevidence", "markerlost", "markergone", "markerversion", "markeredge", "diagnosis", "glaze", "kiln", "clinic", "studio", "cone"];
    for (const word of words) for (const kind of [undefined, "fact", "evidence", "recording"] as const) answers.push(find(db, word, { limit: 50, ...(kind && { kind }) }));
    const evidence = Number((db.prepare("SELECT max(id) AS n FROM career_evidence").get() as { n: number }).n);
    const facts = Number((db.prepare("SELECT max(id) AS n FROM career_nodes").get() as { n: number }).n);
    for (let id = 1; id <= evidence; id++) answers.push(open(db, `sosia:evidence/${id}`));
    for (let id = 1; id <= facts; id++) answers.push(open(db, `sosia:fact/${id}`));
    for (const id of [1, 2, 3]) for (const at of ["", "#turn=0", "#turn=1", "#t=0", "#t=9"]) answers.push(open(db, `sosia:recording/${id}${at}`));
    for (const skill of ["Glazing", "Fortran", "Pottery studio", "diagnosis"]) answers.push(prove(db, skill));
    answers.push(status(db));
    const all = JSON.stringify(answers);
    expect(all).toContain("Glazing");
    expect(all).not.toMatch(/marker/i);
  });

  it("a held recording gives its link, date and reason, and nothing else", () => {
    expect(open(db, "sosia:recording/2#turn=0")).toEqual({ link: "sosia:recording/2#turn=0", visibility: "private", date: "2026-10-02T15:00:00Z", held: "may be private" });
  });

  it("evidence from a held recording, or quoting one, stays out until the owner lets it in", () => {
    const answer = prove(db, "Glazing") as { answer: string; proof: number; held: number; evidence: Array<{ says: string }> };
    expect(answer).toMatchObject({ answer: "proven", proof: 2, held: 3 });
    expect(answer.evidence.map((item) => item.says).sort()).toEqual(["I glaze stoneware every week", "fires the kiln on Sundays", "wrote about celadon"]);
    const reasons = (db.prepare("SELECT reason FROM held_evidence ORDER BY evidence_id").all() as Array<{ reason: string }>).map((row) => row.reason);
    expect(reasons).toEqual(["its recording is held", "it quotes a held recording", "its recording cannot be found", "its recording is held", "its recording is held"]);
    expect(open(db, "sosia:evidence/2")).toMatchObject({ held: "its recording is held", evidence: null });
    expect(status(db)).toMatchObject({ heldEvidence: 5 });

    // Letting the recording in lets its evidence in; the quote that cannot be traced stays with the recording.
    db.close();
    const writable = new DatabaseSync(twinDbPath(home));
    writable.exec("DELETE FROM held_evidence WHERE recording_id = 2; DELETE FROM held_recordings WHERE recording_id = 2;");
    writable.close();
    db = openTwin(home);
    expect((prove(db, "Glazing") as { held: number }).held).toBe(1);
  });

  it("says where each piece came from, and when that cannot be told", () => {
    const origins = (prove(db, "Glazing") as { evidence: Array<{ says: string; origin: unknown }> }).evidence.map(({ says, origin }) => [says, origin]);
    expect(Object.fromEntries(origins)).toEqual({
      "I glaze stoneware every week": { from: "answer" },
      "fires the kiln on Sundays": { from: "recording", link: "sosia:recording/1" },
      "wrote about celadon": { from: "episode", source: "mail" },
    });
  });

  it("a withdrawn fact backs nothing", () => {
    expect(prove(db, "Fortran")).toMatchObject({ answer: "withdrawn", proof: 0, confirmed: false, level: null, evidence: [], say: "Let me check with the team." });
    expect(find(db, "fortran solvers")).toEqual([]);
    const { id } = db.prepare("SELECT id FROM career_nodes WHERE name = 'Fortran'").get() as { id: number };
    expect(open(db, `sosia:fact/${id}`)).toMatchObject({ withdrawn: true });
  });
});

describe("only what the owner said yes to is proof", () => {
  it("a proposal and unconfirmed evidence after the yes change nothing until they get their own yes", () => {
    const db = createTwin(path.join(dir, "own.db"), "own");
    const at = (minute: number) => ({ db, now: `2026-11-01T00:0${minute}:00.000Z` });
    const skill = upsertCareerNode({ kind: "skill", name: "Enameling", fluencyTier: "exposure" }, at(0));
    addCareerEvidence({ nodeId: skill.id }, { sourceKind: "linkedin", source: "profile", passage: "Enameling" }, at(0));
    sayYes(db, skill.id, at(1));
    const before = { answer: "not proven yet", level: "entry", proof: 1 };
    expect(prove(db, "Enameling")).toMatchObject(before);

    upsertCareerNode({ kind: "skill", name: "Enameling", fluencyTier: "architect", confirmationState: "proposed" }, at(2));
    addCareerEvidence({ nodeId: skill.id }, { sourceKind: "repo", source: "kiln-tools", passage: "enamel firing schedules" }, at(2));
    const after = prove(db, "Enameling") as { evidence: Array<{ from: string; counts: boolean }> };
    expect(after).toMatchObject(before);
    expect(after.evidence.find((item) => item.from === "repo")?.counts).toBe(false);

    // The evidence gets its own yes: it is proof now, but the level is still what the owner said yes to.
    confirmCareerEvidenceBySource("kiln-tools", { db });
    expect(prove(db, "Enameling")).toMatchObject({ answer: "proven", level: "entry", proof: 3 });
    // A new yes to the fact takes the level it has now.
    sayYes(db, skill.id, at(3));
    expect(prove(db, "Enameling")).toMatchObject({ answer: "proven", level: "expert", proof: 3 });
    db.close();
  });

  it("a withdrawn fact cannot be said yes to", () => {
    const db = createTwin(path.join(dir, "own.db"), "own");
    const skill = upsertCareerNode({ kind: "skill", name: "Raku" }, { db });
    invalidateCareerNode(skill.id, {}, { db });
    expect(() => sayYes(db, skill.id)).toThrow(/withdrawn/);
    db.close();
  });
});

describe("import and the switch", () => {
  it("checks the mode again, under a lock, right before it replaces the file", () => {
    run();
    const before = fs.readFileSync(twinDbPath(home));
    const switchToOwn = () => {
      const twin = new DatabaseSync(twinDbPath(home));
      setMeta(twin, "mode", "own");
      twin.close();
    };
    expect(() => run({ beforeReplace: switchToOwn })).toThrow(/owns its records/);
    const twin = openTwin(home);
    expect(status(twin).mode).toBe("own");
    twin.close();
    expect(fs.readFileSync(twinDbPath(home)).length).toBe(before.length);
    expect(fs.readdirSync(home)).toEqual(["twin.db"]);
  });

  it("waits for nobody: a twin locked by a writer is not replaced under it", () => {
    run();
    const writer = new DatabaseSync(twinDbPath(home));
    writer.exec("PRAGMA busy_timeout = 0; BEGIN IMMEDIATE");
    try {
      expect(() => run()).toThrow(/locked|busy/i);
    } finally {
      writer.exec("ROLLBACK");
      writer.close();
    }
    expect(fs.readdirSync(home)).toEqual(["twin.db"]);
  });

  it("does not replace a file that appeared while it ran", () => {
    expect(() => run({ beforeReplace: () => createTwin(twinDbPath(home), "own").close() })).toThrow(/owns its records/);
    const twin = openTwin(home);
    expect(status(twin).mode).toBe("own");
    twin.close();
  });

  it("replaces a mirror from an older Sosia, which the door no longer reads", () => {
    run();
    const old = new DatabaseSync(twinDbPath(home));
    old.exec("PRAGMA user_version = 1");
    old.close();
    expect(() => openTwin(home)).toThrow(/older Sosia/);
    run();
    const twin = openTwin(home);
    expect(status(twin).heldEvidence).toBe(5);
    twin.close();
  });
});
