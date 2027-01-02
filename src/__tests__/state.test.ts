// The state of a piece, and which edges a reader sees (rt-51). Every person, firm and recording here is made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openChoices } from "../choices.ts";
import { connections } from "../connections.ts";
import { makeDemo } from "../demo.ts";
import { askForOthers, chooseSeen, seenLimit } from "../for-others.ts";
import { addCareerEvidence, getCareerNode, invalidateCareerNode, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { indexEvidence } from "../held.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { searchablePieces } from "../meaning.ts";
import { forModel } from "../model/for-model.ts";
import { listFacts } from "../owner.ts";
import { factIdentities } from "../suggestion-identity.ts";
import { planCopy } from "../public-copy.ts";
import { addTranscript, holdRecording, noteProgram, releaseRecording, suggest, write } from "../record.ts";
import { waitingGroups } from "../review.ts";
import { edgeShown, edgesShown, edgeStates, stateOf, type PieceState, type Reader } from "../state.ts";
import { switchNow } from "../switch.ts";
import { bears, find, open } from "../twin.ts";
import { addEdges, EDGE_DOORS, everyDoor, factLink, letAllSee, PASSAGE, type EdgeIds } from "./edge-doors.ts";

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
    const ids = write(home, (db) => { const made = addEdges(db, opts); indexEvidence(db); return made; });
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
        noteProgram(db, `sosia:edge/${edge}`, "gigradar");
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

  it("never lets a waiting, auto-held, missing-source-held, or denied role_at edge wipe role dates", () => {
    twin();
    const { id: recId, source } = talk();
    const { roleId, autoEdgeId, goneEdgeId, deniedEdgeId, waitingEdgeId } = write(home, (db) => {
      const on = { db, ...at };
      const role = upsertCareerNode({ kind: "role", name: "Stoker", attributes: { start: "Mar 2015", end: "Jun 2018" }, confirmationState: "owner_confirmed" }, on);
      const firmA = upsertCareerNode({ kind: "employer", name: "Ember Works", confirmationState: "owner_confirmed" }, on);
      const firmB = upsertCareerNode({ kind: "employer", name: "Waiting Yard", confirmationState: "owner_confirmed" }, on);
      const firmC = upsertCareerNode({ kind: "employer", name: "Auto Yard", confirmationState: "owner_confirmed" }, on);
      const firmD = upsertCareerNode({ kind: "employer", name: "Gone Yard", confirmationState: "owner_confirmed" }, on);
      const firmE = upsertCareerNode({ kind: "employer", name: "Denied Yard", confirmationState: "owner_confirmed" }, on);
      // Confirmed employer A
      linkCareerNodes({ fromId: role.id, toId: firmA.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);
      // 1) Waiting role_at edge (proposed, no piece_origin, not taken_in)
      const waitingEdge = linkCareerNodes({ fromId: role.id, toId: firmB.id, relation: "role_at", confirmationState: "proposed" }, on);
      // 2) Automatic role_at edge resting on recording recId (no career_evidence of its own)
      const autoEdge = linkCareerNodes({ fromId: role.id, toId: firmC.id, relation: "role_at" }, on);
      db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at, state, undo, accepted_by) VALUES (?, '{}', '', '[]', 'auto-role-at', ?, 'yes', ?, 'auto')")
        .run(source, NOW, JSON.stringify({ nodeId: role.id, employerEdges: [{ id: autoEdge.id }] }));
      // 3) Held role_at edge with missing recording (no held_evidence row)
      const goneEdge = linkCareerNodes({ fromId: role.id, toId: firmD.id, relation: "role_at" }, on);
      addCareerEvidence({ edgeId: goneEdge.id }, { sourceKind: "document", source: "sosia:recording/99999#turn=0", passage: "Gone" }, on);
      noteProgram(db, `sosia:edge/${goneEdge.id}`, "gigradar");
      // 4) Denied role_at edge (stance = 'denies', no invalidated_at)
      const deniedEdge = linkCareerNodes({ fromId: role.id, toId: firmE.id, relation: "role_at" }, on);
      addCareerEvidence({ edgeId: deniedEdge.id }, { sourceKind: "document", source: "cv.txt", passage: "Not there", stance: "denies" }, on);
      noteProgram(db, `sosia:edge/${deniedEdge.id}`, "gigradar");
      return { roleId: role.id, autoEdgeId: autoEdge.id, goneEdgeId: goneEdge.id, deniedEdgeId: deniedEdge.id, waitingEdgeId: waitingEdge.id };
    });
    letAllSee(home);
    // While recId is free, autoEdge is taken_in (counted), so role has 2 counted employers (A + C) -> dates null.
    expect(read((db) => ({
      states: [waitingEdgeId, autoEdgeId, goneEdgeId, deniedEdgeId].map((edgeId) => stateOf(db, { edgeId }).state),
      from: getCareerNode(roleId, { db })!.validFrom,
    }))).toEqual({ states: ["waits", "taken_in", "held", "denied"], from: null });

    // Hold recId -> autoEdge becomes held; only Employer A counts -> dates must stand at every door!
    holdRecording(home, recId);
    read((db) => {
      const choices = openChoices(home);
      try {
        expect(stateOf(db, { edgeId: autoEdgeId }).state).toBe("held");
        expect(getCareerNode(roleId, { db })!.validFrom).toBe("2015-03");
        expect(listFacts(db, { kind: "role" }).items.find((f) => f.link === `sosia:fact/${roleId}`)!.validFrom).toBe("2015-03");
        expect(askForOthers(db, choices, { tool: "open", link: `sosia:fact/${roleId}` }).passages[0]!.date).toBe("2015-03");
        expect(forModel({ tool: "open", result: open(db, `sosia:fact/${roleId}`) }).passages[0]!.text).toContain("since 2015-03");
        expect(find(db, "roles").find((h) => h.link === `sosia:fact/${roleId}`)!.date).toBe("2015-03");
      } finally { choices.close(); }
    });
  });

  it("hides edge evidence on waiting, private-end, set-aside-held, and withdrawn edges across find, open, model, neighbour, meaning, and public.db", () => {
    // 1) Waiting edge evidence
    twin();
    const waitIds = make({ source: "cv.txt", from: null });
    read((db) => {
      const choices = openChoices(home);
      const evId = (db.prepare("SELECT id FROM career_evidence WHERE target = ?").get(`edge:${waitIds.job}`) as { id: number }).id;
      try {
        expect(stateOf(db, { edgeId: waitIds.job })).toEqual({ state: "waits", takenIn: false });
        expect(askForOthers(db, choices, { tool: "find", query: "night book" }).passages).toEqual([]);
        expect(askForOthers(db, choices, { tool: "open", link: `sosia:evidence/${evId}` }).passages).toEqual([]);
        expect(forModel({ tool: "find", result: find(db, "night book") }).passages).toEqual([]);
        expect(forModel({ tool: "open", result: open(db, `sosia:evidence/${evId}`) }).passages).toEqual([]);
        expect(planCopy(home).pieces.some((piece) => piece.words.includes(PASSAGE))).toBe(false);
      } finally { choices.close(); }
    });

    // 2) Private-end edge evidence
    fs.rmSync(home, { recursive: true, force: true });
    twin();
    const privIds = make({ source: "cv.txt" });
    read((db) => {
      const choices = openChoices(home);
      const evId = (db.prepare("SELECT id FROM career_evidence WHERE target = ?").get(`edge:${privIds.job}`) as { id: number }).id;
      try {
        chooseSeen(db, choices, factLink(db, "Ember Works"), "private");
        expect(askForOthers(db, choices, { tool: "find", query: "night book" }).passages.some((p) => p.link === `sosia:evidence/${evId}`)).toBe(false);
        expect(askForOthers(db, choices, { tool: "open", link: `sosia:evidence/${evId}` })).toEqual({ passages: [], described: [] });
        expect(planCopy(home).pieces.some((piece) => piece.link === `sosia:evidence/${evId}`)).toBe(false);
      } finally { choices.close(); }
    });

    // 3) Set-aside-held and withdrawn edge evidence
    fs.rmSync(home, { recursive: true, force: true });
    twin();
    const badIds = make({ source: "cv.txt" });
    const { asideEv, withdrawnEv } = write(home, (db) => {
      const ev1 = (db.prepare("SELECT id FROM career_evidence WHERE target = ?").get(`edge:${badIds.job}`) as { id: number }).id;
      const ev2 = (db.prepare("SELECT id FROM career_evidence WHERE target = ?").get(`edge:${badIds.part}`) as { id: number }).id;
      db.prepare("INSERT INTO evidence_set_aside (evidence_id, suggestion_id, at) VALUES (?, 1, ?)").run(ev1, NOW);
      db.prepare("UPDATE career_edges SET invalidated_at = ? WHERE id = ?").run(NOW, badIds.part);
      indexEvidence(db);
      return { asideEv: ev1, withdrawnEv: ev2 };
    });
    read((db) => {
      const choices = openChoices(home);
      try {
        for (const evId of [asideEv, withdrawnEv]) {
          const link = `sosia:evidence/${evId}`;
          expect(find(db, "night book").some((hit) => hit.link === link)).toBe(false);
          expect(open(db, link)).toBeNull();
          expect(searchablePieces(db).some((piece) => piece.link === link)).toBe(false);
          expect(askForOthers(db, choices, { tool: "find", query: "night book" }).passages.some((p) => p.link === link)).toBe(false);
          expect(askForOthers(db, choices, { tool: "open", link })).toEqual({ passages: [], described: [] });
          expect(planCopy(home).pieces.some((piece) => piece.link === link)).toBe(false);
        }
      } finally { choices.close(); }
    });
  });

  it("never reports an automatic yes as owner_confirmed or confirmed: true in open, connections, or bears", () => {
    twin();
    const { roleId, roleEdgeId, transferEdgeId } = write(home, (db) => {
      const on = { db, ...at };
      const role = upsertCareerNode({ kind: "role", name: "Stoker", confirmationState: "owner_confirmed" }, on);
      const firm = upsertCareerNode({ kind: "employer", name: "Ember Works", confirmationState: "owner_confirmed" }, on);
      const skill = upsertCareerNode({ kind: "skill", name: "Kiln watching", confirmationState: "owner_confirmed" }, on);
      const domain = upsertCareerNode({ kind: "domain", name: "Heat care", confirmationState: "owner_confirmed" }, on);
      const roleEdge = linkCareerNodes({ fromId: role.id, toId: firm.id, relation: "role_at", confirmationState: "owner_confirmed" }, on);
      const transferEdge = linkCareerNodes({ fromId: skill.id, toId: domain.id, relation: "cross_knowledge", rationale: "Same heat work", confirmationState: "owner_confirmed" }, on);
      db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at, state, undo, accepted_by) VALUES ('cv.txt', '{}', '', '[]', 'auto-1', ?, 'yes', ?, 'auto')")
        .run(NOW, JSON.stringify({ nodeId: role.id, employerEdges: [{ id: roleEdge.id }] }));
      db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at, state, undo, accepted_by) VALUES ('cv.txt', '{}', '', '[]', 'auto-2', ?, 'yes', ?, 'auto')")
        .run(NOW, JSON.stringify({ nodeId: skill.id, employerEdges: [{ id: transferEdge.id }] }));
      return { roleId: role.id, roleEdgeId: roleEdge.id, transferEdgeId: transferEdge.id };
    });
    read((db) => {
      expect(stateOf(db, { edgeId: roleEdgeId })).toEqual({ state: "taken_in", takenIn: true });
      expect(stateOf(db, { edgeId: transferEdgeId })).toEqual({ state: "taken_in", takenIn: true });
      const opened = open(db, `sosia:fact/${roleId}`);
      const openedEdge = opened && "fact" in opened ? opened.fact!.edges.find((e) => e.id === roleEdgeId) : undefined;
      expect(openedEdge).toMatchObject({ state: "taken_in", confirmationState: "proposed" });
      const conn = connections(db).find((c) => [c.a.name, c.b.name].includes("Kiln watching") && [c.a.name, c.b.name].includes("Heat care"));
      const edgeReason = conn?.reasons.find((r) => r.why === "edge");
      expect(edgeReason && "confirmation" in edgeReason ? edgeReason.confirmation : null).toBe("proposed");
      const borne = bears(db, "Heat care");
      expect(borne.transfers).toHaveLength(1);
      expect(borne.transfers[0]!.confirmed).toBe(false);
    });
  });

  it("batches edge state reads in edgeStates and matches stateOf across empty, small, large, and full batches", () => {
    twin();
    const { ids, expected } = write(home, (db) => {
      const on = { db, ...at };
      const role = upsertCareerNode({ kind: "role", name: "Stoker", confirmationState: "owner_confirmed" }, on);
      const makeFirm = (n: number) => upsertCareerNode({ kind: "employer", name: `Firm ${n}`, confirmationState: "owner_confirmed" }, on);
      const ids: number[] = [];
      const expected = new Map<number, { state: PieceState; takenIn: boolean }>();
      // Create > FEW (40) edges covering all 6 states so both narrow (<= FEW) and wide (> FEW) paths execute.
      for (let i = 0; i < 48; i += 1) {
        const firm = makeFirm(i);
        const kind = i % 6;
        const confirmed = kind === 0;
        const e = linkCareerNodes({ fromId: role.id, toId: firm.id, relation: "role_at", ...(confirmed ? { confirmationState: "owner_confirmed" as const } : {}) }, on);
        ids.push(e.id);
        if (kind === 0) {
          expected.set(e.id, { state: "yes", takenIn: false });
        } else if (kind === 1) {
          noteProgram(db, `sosia:edge/${e.id}`, "gigradar");
          expected.set(e.id, { state: "gigradar", takenIn: false });
        } else if (kind === 2) {
          db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at, state, undo, accepted_by) VALUES ('cv.txt', '{}', '', '[]', ?, ?, 'yes', ?, 'auto')")
            .run(`auto-batch-${i}`, NOW, JSON.stringify({ nodeId: role.id, employerEdges: [{ id: e.id }] }));
          expected.set(e.id, { state: "taken_in", takenIn: true });
        } else if (kind === 3) {
          addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: "sosia:recording/99999#turn=0", passage: "Held" }, on);
          noteProgram(db, `sosia:edge/${e.id}`, "gigradar");
          expected.set(e.id, { state: "held", takenIn: false });
        } else if (kind === 4) {
          addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: "cv.txt", passage: "No", stance: "denies" }, on);
          noteProgram(db, `sosia:edge/${e.id}`, "gigradar");
          expected.set(e.id, { state: "denied", takenIn: false });
        } else {
          expected.set(e.id, { state: "waits", takenIn: false });
        }
      }
      return { ids, expected };
    });
    read((db) => {
      expect(edgeStates(db, []).size).toBe(0);
      const small = edgeStates(db, ids.slice(0, 6));
      expect(small.size).toBe(6);
      for (const id of ids.slice(0, 6)) expect(small.get(id)).toEqual(expected.get(id));
      const wide = edgeStates(db, ids);
      expect(wide.size).toBe(ids.length);
      const all = edgeStates(db);
      expect(all.size).toBe(ids.length);
      for (const id of ids) {
        const single = stateOf(db, { edgeId: id });
        expect(wide.get(id)).toEqual(single);
        expect(all.get(id)).toEqual(single);
        expect(all.get(id)).toEqual(expected.get(id));
      }
    });
  });

  it("ignores denied employer edges in factIdentities", () => {
    twin();
    const roleId = write(home, (db) => {
      const on = { db, ...at };
      const role = upsertCareerNode({ kind: "role", name: "Stoker" }, on);
      const firm = upsertCareerNode({ kind: "employer", name: "Denied Works" }, on);
      const edge = linkCareerNodes({ fromId: role.id, toId: firm.id, relation: "role_at" }, on);
      addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: "cv.txt", passage: "Not there", stance: "denies" }, on);
      noteProgram(db, `sosia:edge/${edge.id}`, "gigradar");
      return role.id;
    });
    read((db) => {
      expect(factIdentities(db).byId.get(roleId)!.every((entry) => entry.identity.employer === null)).toBe(true);
    });
  });
});

describe("what GigRadar brought", () => {
  const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
  /** Without what `GET /api/facts` and the window's lists began to tell after `BEFORE` was recorded: `employerRefs` (rt-80), `roles` (Jobs has one row per employer) and `sourceName` (a source by its name). */
  const asBefore = (told: string): string => JSON.stringify(JSON.parse(told, (key, value: unknown) => (["employerRefs", "roles", "sourceName"].includes(key) ? undefined : value)));
  /** A made-up export with edges of every kind; `held` makes their one source a call that looks private. */
  const exported = (held = false): string => {
    const file = path.join(root, "gigradar.db"), db = new DatabaseSync(file);
    addCareerEvidence({ nodeId: upsertCareerNode({ kind: "skill", name: "Glazing" }, { db, ...at }).id }, { sourceKind: "document", source: "cv.txt", passage: "Glazing" }, { db, ...at });
    db.exec("CREATE TABLE piece_origin (piece TEXT PRIMARY KEY, program TEXT NOT NULL, said_yes INTEGER NOT NULL)");
    addEdges(db, { source: held ? "episode:circleback:call-1" : "cv.txt" });
    db.exec(`DROP TABLE piece_origin; CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, participants TEXT NOT NULL DEFAULT '[]', occurred_at TEXT NOT NULL, body TEXT NOT NULL, content_hash TEXT NOT NULL, metadata TEXT NOT NULL, file_path TEXT, ingested_at TEXT, updated_at TEXT);
      INSERT INTO episodes VALUES (1, 'circleback', 'call-1', 'Call with my therapist', '[]', '2026-01-02T15:00:00Z', '# Call\n\n## Transcript\n\n- [0:05] **Marlo Quill:** I kept the night book.\n', 'made-up-hash', '{}', NULL, '2026-01-02T16:00:00Z', '2026-01-02T16:00:00Z');`);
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
  // What the code from before rt-51 (9f913b3) answered at every door, on the same two twins. Without a fact's `key`, which
  // no door gives any more (it can name a held fact): the code from before that gives these two as well, once `key` is left out.
  const BEFORE = { mirror: "21d76d36f642216e525cf246c45a37968045841e62bf32280a83cf1a60682bca", switched: "80387cf189461d20d8fba177300de9705aed589962c1c8172254afc0320e4c75" };

  it("is told at every door as before, in a mirror and after the switch", async () => {
    const source = exported();
    expect(read((db) => EDGE_DOORS.filter(({ tells }) => !tells(db)).map(({ name }) => name))).toEqual([]);
    const mirror = sha(asBefore(read(everyDoor)));
    await switched(source);
    expect(read((db) => EDGE_DOORS.filter(({ tells }) => !tells(db)).map(({ name }) => name))).toEqual([]);
    expect({ mirror, switched: sha(asBefore(read(everyDoor))) }).toEqual(BEFORE);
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
