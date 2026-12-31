// The state of a piece, and which edges a reader sees (rt-51). Every person, firm and recording here is made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openChoices } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { askForOthers, chooseSeen, seenLimit } from "../for-others.ts";
import { addCareerEvidence, getCareerNode, invalidateCareerNode, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { factIdentities } from "../suggestion-identity.ts";
import { planCopy } from "../public-copy.ts";
import { addTranscript, holdRecording, noteProgram, releaseRecording, suggest, write } from "../record.ts";
import { waitingGroups } from "../review.ts";
import { edgeShown, edgesShown, stateOf, type PieceState, type Reader } from "../state.ts";
import { switchNow } from "../switch.ts";
import { addEdges, EDGE_DOORS, everyDoor, factLink, letAllSee, type EdgeIds } from "./edge-doors.ts";

const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW };
const READERS: Reader[] = ["owner", "model", "neighbour", "public", "resume", "program"];
const everybody = () => true;

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-state-"));
  home = path.join(root, "twin");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const twin = (mode: "own" | "mirror" = "own"): void => {
  const db = createTwin(twinDbPath(home), mode);
  try { setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"])); } finally { db.close(); }
};
const read = <T>(work: (db: DatabaseSync) => T): T => {
  const db = openTwin(home);
  try { return work(db); } finally { db.close(); }
};
const talk = (): { id: number; source: string } => {
  const { id } = addTranscript(home, { name: "Night book.txt", text: "Marlo Quill: I kept the night book at the long kiln.", date: "2026-01-02" }, at) as { id: number };
  return { id, source: `sosia:recording/${id}#turn=0` };
};

describe("the state of a piece", () => {
  /** One role at one firm, and what is done to the edge between them. */
  const edge = (db: DatabaseSync, confirmed = false): { edge: number; role: number } => {
    const firm = upsertCareerNode({ kind: "employer", name: "Ember Works" }, { db, ...at }), role = upsertCareerNode({ kind: "role", name: "Stoker" }, { db, ...at });
    return { edge: linkCareerNodes({ fromId: role.id, toId: firm.id, relation: "role_at", ...(confirmed ? { confirmationState: "owner_confirmed" as const } : {}) }, { db, ...at }).id, role: role.id };
  };
  const HELD = "sosia:recording/99999#turn=0", FREE = "cv.txt";
  const rests = (db: DatabaseSync, on: number, source: string, stance: "affirms" | "denies" | null = null): number => addCareerEvidence({ edgeId: on }, { sourceKind: "document", source, passage: `From ${source}`, stance }, { db, ...at }).id;
  const aside = (db: DatabaseSync, id: number): void => {
    const columns = (db.prepare("SELECT name FROM pragma_table_info('evidence_set_aside') WHERE \"notnull\" = 1 AND name <> 'evidence_id'").all() as Array<{ name: string }>).map((row) => row.name);
    db.prepare(`INSERT INTO evidence_set_aside (evidence_id${columns.map((name) => `, ${name}`).join("")}) VALUES (?${columns.map(() => ", ?").join("")})`).run(id, ...columns.map(() => NOW));
  };
  const yes = (db: DatabaseSync, by: "owner" | "auto", on: { edge: number; role: number }, opts: { source?: string; was?: string | null; node?: number } = {}): void => {
    db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at, state, undo, accepted_by) VALUES (?, '{}', '', '[]', ?, ?, 'yes', ?, ?)")
      .run(opts.source ?? FREE, `${by}-${Math.random()}`, NOW, JSON.stringify({ nodeId: opts.node ?? on.role, employerEdges: [{ id: on.edge, ..."was" in opts ? { was: opts.was } : {} }] }), by);
  };
  const logged = (db: DatabaseSync, target: string, state = "active"): void => {
    const need = (db.prepare("SELECT name, type FROM pragma_table_info('auto_passes') WHERE \"notnull\" = 1 AND dflt_value IS NULL").all() as Array<{ name: string; type: string }>);
    const pass = db.prepare(`INSERT INTO auto_passes (${need.map((row) => row.name).join(", ")}) VALUES (${need.map(() => "?").join(", ")})`).run(...need.map((row) => (row.type === "INTEGER" ? 0 : row.name === "level" ? "careful" : NOW))).lastInsertRowid;
    db.prepare("INSERT INTO auto_accepts (pass_id, line_kind, target, sources_count, accepted_at, state) VALUES (?, 'role', ?, 1, ?, ?)").run(pass, target, NOW, state);
  };
  const gigradar = (db: DatabaseSync, id: number): void => noteProgram(db, `sosia:edge/${id}`, "gigradar");

  const ROWS: Array<[string, PieceState, boolean, (db: DatabaseSync) => number]> = [
    ["nobody looked at it", "waits", false, (db) => edge(db).edge],
    ["nobody looked at it, and it has a free source", "waits", false, (db) => { const { edge: id } = edge(db); rests(db, id, FREE); return id; }],
    ["another program brought it", "waits", false, (db) => { const { edge: id } = edge(db); noteProgram(db, `sosia:edge/${id}`, "linkedin"); return id; }],
    ["all its sources wait", "held", false, (db) => { const { edge: id } = edge(db); rests(db, id, HELD); return id; }],
    ["all its sources wait or were set aside", "held", false, (db) => { const { edge: id } = edge(db); rests(db, id, HELD); aside(db, rests(db, id, FREE)); return id; }],
    ["one of its sources is free", "gigradar", false, (db) => { const { edge: id } = edge(db); rests(db, id, HELD); rests(db, id, FREE); gigradar(db, id); return id; }],
    ["held, before from GigRadar", "held", false, (db) => { const { edge: id } = edge(db); rests(db, id, HELD); gigradar(db, id); return id; }],
    ["held, before withdrawn", "held", false, (db) => { const { edge: id } = edge(db); rests(db, id, HELD); db.prepare("UPDATE career_edges SET invalidated_at = ? WHERE id = ?").run(NOW, id); return id; }],
    ["the owner said yes, and all its sources wait", "yes", false, (db) => { const { edge: id } = edge(db, true); rests(db, id, HELD); return id; }],
    ["the owner said yes, and it has no source", "yes", false, (db) => edge(db, true).edge],
    ["withdrawn, before the yes", "denied", false, (db) => { const { edge: id } = edge(db, true); db.prepare("UPDATE career_edges SET invalidated_at = ? WHERE id = ?").run(NOW, id); return id; }],
    ["denied, and nothing says otherwise", "denied", false, (db) => { const { edge: id } = edge(db); gigradar(db, id); rests(db, id, FREE, "denies"); return id; }],
    ["yes, before from GigRadar", "yes", false, (db) => { const { edge: id } = edge(db, true); gigradar(db, id); return id; }],
    ["from GigRadar", "gigradar", false, (db) => { const { edge: id } = edge(db); gigradar(db, id); return id; }],
    ["from GigRadar, and taken in beside it", "gigradar", true, (db) => { const { edge: id } = edge(db); gigradar(db, id); logged(db, `edge:${id}`); return id; }],
    ["taken in by the log", "taken_in", true, (db) => { const { edge: id } = edge(db); logged(db, `edge:${id}`); return id; }],
    ["taken in, and undone", "waits", false, (db) => { const { edge: id } = edge(db); logged(db, `edge:${id}`, "undone"); return id; }],
    ["made by the owner's yes", "yes", false, (db) => { const made = edge(db); yes(db, "owner", made); return made.edge; }],
    ["made by an automatic yes", "taken_in", true, (db) => { const made = edge(db); yes(db, "auto", made); return made.edge; }],
    ["made by an automatic yes, whatever is stored on it", "taken_in", true, (db) => { const made = edge(db, true); yes(db, "auto", made); return made.edge; }],
    ["made by both", "yes", false, (db) => { const made = edge(db); yes(db, "auto", made); yes(db, "owner", made); return made.edge; }],
    ["opened again by an automatic yes after the owner closed it", "taken_in", true, (db) => { const made = edge(db); yes(db, "owner", made, { was: null }); yes(db, "auto", made, { was: NOW }); return made.edge; }],
    ["listed by a yes on another fact", "waits", false, (db) => { const made = edge(db); yes(db, "owner", made, { node: 999 }); return made.edge; }],
    ["made by an automatic yes whose source waits", "held", false, (db) => { const made = edge(db); yes(db, "auto", made, { source: HELD }); return made.edge; }],
    ["made by two automatic yeses, one of them free", "taken_in", true, (db) => { const made = edge(db); yes(db, "auto", made, { source: HELD }); yes(db, "auto", made); return made.edge; }],
  ];
  it.each(ROWS)("%s: %s", (_what, state, takenIn, make) => {
    twin();
    const id = write(home, make);
    expect(read((db) => stateOf(db, { edgeId: id }))).toEqual({ state, takenIn });
    // What each state means for each reader.
    const shown = state === "held" || state === "denied" ? [] : state === "waits" ? ["owner"] : READERS;
    expect(read((db) => READERS.filter((reader) => edgeShown(db, id, reader, everybody)))).toEqual(shown);
  });

  it("says the same of facts", () => {
    twin();
    const ids = write(home, (db) => {
      const fact = (name: string, more: object = {}) => upsertCareerNode({ kind: "skill", name, ...more }, { db, ...at }).id;
      const on = (nodeId: number, source: string, stance: "denies" | null = null) => { addCareerEvidence({ nodeId }, { sourceKind: "answer", source, passage: source, stance }, { db, ...at }); return nodeId; };
      const gone = fact("Gone"), brought = fact("Brought"), taken = fact("Taken");
      invalidateCareerNode(gone, {}, { db, ...at });
      noteProgram(db, `sosia:fact/${brought}`, "gigradar");
      logged(db, `node:${taken}`);
      return [on(fact("Held"), HELD), gone, on(fact("Denied"), FREE, "denies"), fact("Said", { confirmationState: "owner_confirmed" }), brought, taken, fact("Waits")];
    });
    expect(read((db) => ids.map((nodeId) => stateOf(db, { nodeId }).state))).toEqual(["held", "denied", "denied", "yes", "gigradar", "taken_in", "waits"]);
  });

  it("throws for a piece that is not there, and shows no reader such an edge", () => {
    twin();
    read((db) => {
      expect(() => stateOf(db, { edgeId: 7 })).toThrow("No career edge with id 7");
      expect(READERS.filter((reader) => edgeShown(db, 7, reader, everybody))).toEqual([]);
    });
  });

  it("knows a mirror's proposed edges by its mode", () => {
    twin("mirror");
    const db = new DatabaseSync(twinDbPath(home));
    try { expect(stateOf(db, { edgeId: edge(db).edge })).toEqual({ state: "gigradar", takenIn: false }); } finally { db.close(); }
  });
});

describe("which edges a reader sees", () => {
  const telling = (): string[] => read((db) => EDGE_DOORS.filter(({ tells }) => tells(db)).map(({ name }) => name));
  const names = (...readers: Reader[]): string[] => EDGE_DOORS.filter((door) => readers.includes(door.reader)).map(({ name }) => name);
  const make = (opts: Parameters<typeof addEdges>[1]): EdgeIds => {
    const ids = write(home, (db) => addEdges(db, opts));
    letAllSee(home);
    return ids;
  };

  it("is silent at every door while its one source is held, and told again after", () => {
    twin();
    const { id, source } = talk();
    make({ source });
    expect(telling()).toEqual(names(...READERS));
    holdRecording(home, id);
    expect(telling()).toEqual([]);
    releaseRecording(home, id);
    expect(telling()).toEqual(names(...READERS));
  });

  it("is only for the owner while it waits, and gives no years", () => {
    twin();
    const { source } = talk();
    make({ source, from: null });
    expect(telling()).toEqual(names("owner"));
  });

  it("is told by nobody once it is withdrawn", () => {
    twin();
    const { source } = talk(), ids = make({ source });
    write(home, (db) => { for (const id of Object.values(ids)) db.prepare("UPDATE career_edges SET invalidated_at = ? WHERE id = ?").run(NOW, id); });
    expect(telling()).toEqual([]);
  });

  it("is told with the owner's yes and no source at all", () => {
    twin();
    make({ from: null, confirmed: true });
    expect(telling()).toEqual(EDGE_DOORS.filter((door) => door.needs !== "evidence").map(({ name }) => name));
  });

  it("leads no neighbour to a fact that is private", () => {
    twin();
    const { source } = talk(), ids = make({ source });
    const asked = () => read((db) => {
      const choices = openChoices(home);
      try {
        const limit = seenLimit(db, choices), sees = (link: string) => limit(link) !== "private";
        return { shown: edgeShown(db, ids.job, "neighbour", sees), open: JSON.stringify(askForOthers(db, choices, { tool: "open", link: factLink(db, "Stoker") })).includes("evidence/") };
      } finally { choices.close(); }
    });
    expect(asked()).toEqual({ shown: true, open: true });
    read((db) => { const choices = openChoices(home); try { chooseSeen(db, choices, factLink(db, "Ember Works"), "private"); chooseSeen(db, choices, factLink(db, "Night firing"), "private"); } finally { choices.close(); } });
    expect(asked()).toEqual({ shown: false, open: false });
    expect(telling()).not.toContain("how a skill was used, for others");
    // Who may see a fact is not in the twin: a door that does not say so gets nothing.
    expect(read((db) => READERS.filter((reader) => edgesShown(db, reader)(ids.uses)))).toEqual(["owner", "model", "resume", "program"]);
  });

  it("names no employer in a question, and takes no date away, while it is held", () => {
    twin();
    const { id, source } = talk();
    const role = write(home, (db) => {
      const fact = upsertCareerNode({ kind: "role", name: "Stoker", attributes: { start: "Mar 2015", end: "Jun 2018" } }, { db, ...at });
      for (const [name, from] of [["Ember Works", source], ["Tidewell Yard", "cv.txt"]] as const) {
        const { id: edge } = linkCareerNodes({ fromId: fact.id, toId: upsertCareerNode({ kind: "employer", name }, { db, ...at }).id, relation: "role_at" }, { db, ...at });
        addCareerEvidence({ edgeId: edge }, { sourceKind: "document", source: from, passage: name }, { db, ...at });
      }
      return fact.id;
    });
    suggest(home, { source: "cv.txt", change: { do: "fact", kind: "role", name: "Stoker", employer: "Tidewell Yard" }, passage: "Stoker, Tidewell Yard" }, at);
    const now = () => read((db) => ({ from: getCareerNode(role, { db })!.validFrom, employers: factIdentities(db).byId.get(role)!.length, asked: JSON.stringify(waitingGroups(db)) }));
    // With two employers, whose dates they are is not known.
    expect(now()).toMatchObject({ from: null, employers: 2 });
    holdRecording(home, id);
    expect(now()).toMatchObject({ from: "2015-03", employers: 1, asked: expect.not.stringContaining("Ember") });
    releaseRecording(home, id);
    expect(now()).toMatchObject({ from: null, employers: 2 });
  });

  it("changes nothing in the public copy, which takes no edges", () => {
    twin();
    const { source } = talk(), ids = make({ source });
    read((db) => { const choices = openChoices(home); try { for (const name of ["Night firing", "Stoker"]) chooseSeen(db, choices, factLink(db, name), "public"); } finally { choices.close(); } });
    const plan = () => { const { skills, pieces } = planCopy(home); return { skills, facts: pieces.filter((piece) => piece.kind === "fact") }; };
    const before = plan();
    expect(before.facts.length).toBeGreaterThan(0);
    write(home, (db) => { for (const id of Object.values(ids)) db.prepare("UPDATE career_edges SET invalidated_at = ? WHERE id = ?").run(NOW, id); });
    expect(plan()).toEqual(before);
  });
});

describe("what GigRadar brought", () => {
  const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
  /** A made-up export with edges of every kind; `held` makes their one source a call that looks private. */
  const exported = (held = false): string => {
    const file = path.join(root, "gigradar.db"), db = new DatabaseSync(file);
    addCareerEvidence({ nodeId: upsertCareerNode({ kind: "skill", name: "Glazing" }, { db, ...at }).id }, { sourceKind: "document", source: "cv.txt", passage: "Glazing" }, { db, ...at });
    db.exec("CREATE TABLE piece_origin (piece TEXT PRIMARY KEY, program TEXT NOT NULL, said_yes INTEGER NOT NULL)");
    addEdges(db, { source: held ? "episode:circleback:call-1" : "cv.txt" });
    db.exec(`DROP TABLE piece_origin; CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, occurred_at TEXT NOT NULL, body TEXT NOT NULL, content_hash TEXT NOT NULL, metadata TEXT NOT NULL, file_path TEXT, ingested_at TEXT, updated_at TEXT);
      INSERT INTO episodes VALUES (1, 'circleback', 'call-1', 'Call with my therapist', '2026-01-02T15:00:00Z', '# Call\n\n## Transcript\n\n- [0:05] **Marlo Quill:** I kept the night book.\n', 'made-up-hash', '{}', NULL, '2026-01-02T16:00:00Z', '2026-01-02T16:00:00Z');`);
    db.close();
    importGigradar({ source: file, home, ownerNames: ["Marlo Quill"], now: NOW });
    letAllSee(home);
    return file;
  };
  const switched = async (source: string): Promise<void> => {
    const gigradar = path.join(root, "gigradar");
    fs.mkdirSync(gigradar);
    fs.writeFileSync(path.join(gigradar, "package.json"), JSON.stringify({ scripts: { "sosia:capabilities": "node capabilities.cjs" } }));
    fs.writeFileSync(path.join(gigradar, "capabilities.cjs"), "console.log(JSON.stringify({keepsCollecting:true,version:1}))");
    await switchNow({ home, source, gigradar, solid: true, now: new Date(NOW) } as Parameters<typeof switchNow>[0]);
  };
  // What the code from before rt-51 (9f913b3) answered at every door, on the same two twins.
  const BEFORE = { mirror: "8609ea7ca8cef4578b1c7b1bae06eecdacbcb5e9f14c6223b7758c55581ca260", switched: "c095c82f4966b981be3a03bd6b0b7a6e9bf87838837d7e4db748a745ebedd193" };

  it("is told at every door as before, in a mirror and after the switch", async () => {
    const source = exported();
    expect(read((db) => EDGE_DOORS.filter(({ tells }) => !tells(db)).map(({ name }) => name))).toEqual([]);
    const mirror = sha(read(everyDoor));
    await switched(source);
    expect(read((db) => EDGE_DOORS.filter(({ tells }) => !tells(db)).map(({ name }) => name))).toEqual([]);
    expect({ mirror, switched: sha(read(everyDoor)) }).toEqual(BEFORE);
  });

  it("is told at no door while its source is held, also after the switch", async () => {
    const source = exported(true), telling = () => read((db) => EDGE_DOORS.filter(({ tells }) => tells(db)).map(({ name }) => name));
    expect(telling()).toEqual([]);
    await switched(source);
    expect(telling()).toEqual([]);
    releaseRecording(home, 1);
    expect(telling()).toEqual(EDGE_DOORS.map(({ name }) => name));
  });

  it("is what the plain demo's four edges are", () => {
    makeDemo({ home });
    read((db) => {
      const ids = (db.prepare("SELECT id FROM career_edges").all() as Array<{ id: number }>).map(({ id }) => id);
      expect(ids.map((edgeId) => stateOf(db, { edgeId }))).toEqual(Array(4).fill({ state: "gigradar", takenIn: false }));
      for (const reader of READERS) expect(ids.every(edgesShown(db, reader, everybody)), reader).toBe(true);
    });
  });
});
