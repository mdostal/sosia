// "Say where" and "These two are one" through their routes (rt-85, PANT-4881). Every person, firm and paper here is made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode, type CareerEdgeRelation, type CareerNodeKind } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { joinFacts } from "../join.ts";
import { opened } from "../opened.ts";
import { checkPapers, holdPaper } from "../paper-hold.ts";
import { addDocument, listSuggestions, reindexFact, suggest, write } from "../record.ts";
import { allSpans } from "../spans.ts";
import { themes } from "../connections.ts";
import { listFacts } from "../owner.ts";
import { open as openDoor } from "../twin.ts";
import { edgesShown, statesFor } from "../state.ts";
import { sayYes } from "../yes.ts";
import { frontDoorStandIn, TAILNET_HOST as HOST, type FrontDoorStandIn } from "./front-door-stand-in.ts";

const NOW = "2026-07-01T10:00:00.000Z";
const HELD = "QUIETLANTERN";

let dir: string;
let server: AppServer | null = null;
let door: FrontDoorStandIn | null = null;
beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-say-where-"))));
afterEach(async () => {
  await server?.close();
  await door?.close();
  server = door = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Sent { key?: string; body?: unknown }
interface Reply { status: number; json: any }

function read<T>(home: string, fn: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

/** Every row of every table, without the search index's own shadow tables. */
const everything = (home: string) =>
  read(home, (db) =>
    Object.fromEntries(
      (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'find_index_%' ORDER BY name").all() as Array<{ name: string }>).map(({ name }) => [
        name,
        db.prepare(`SELECT * FROM "${name}"`).all().map((row) => JSON.stringify(row)).sort(),
      ]),
    ),
  );
const hashDb = (home: string): string => createHash("sha256").update(fs.readFileSync(twinDbPath(home))).digest("hex");

async function twin(mode: "own" | "mirror" = "own") {
  const home = path.join(dir, `twin-${mode}`);
  fs.mkdirSync(home, { recursive: true });
  createTwin(twinDbPath(home), "own").close();
  const resume = addDocument(home, { name: "resume.txt", text: "Press tools at Larkspur Maps\nOrderbase at Larkspur Maps\nPressTools, 2011" }).link;
  const second = addDocument(home, { name: "letter.txt", text: "Orderbase, used at Larkspur Maps" }).link;
  const quiet = addDocument(home, { name: "quiet.txt", text: `${HELD} Works, ${HELD} survey, ${HELD} skill, 1999 to 2000` }).link;
  await checkPapers(home, { now: NOW });
  const ids: Record<string, number> = {};
  write(home, (db) => {
    const on = { db, now: NOW };
    const say = (target: { nodeId: number } | { edgeId: number }, source: string, passage: string) => addCareerEvidence(target, { sourceKind: "document", source, passage }, on);
    const piece = (name: string, kind: CareerNodeKind, from: string | null = null, to: string | null = null, yes = true) => {
      ids[name] = upsertCareerNode({ kind, name, validFrom: from, validTo: to, confirmationState: yes ? "owner_confirmed" : "inferred" }, on).id;
      if (yes) sayYes(db, ids[name]!, { now: NOW });
      if (yes) reindexFact(db, ids[name]!, []);
      return ids[name]!;
    };
    const tie = (from: string, to: string, relation: CareerEdgeRelation, yes = true) =>
      linkCareerNodes({ fromId: ids[from]!, toId: ids[to]!, relation, confirmationState: yes ? "owner_confirmed" : "inferred" }, on).id;
    piece("Larkspur Maps", "employer");
    piece("Map developer", "role", "2012-09", "2018-02");
    tie("Map developer", "Larkspur Maps", "role_at");
    piece("Harrow & Finch", "employer");
    piece("Night clerk", "role", "2020", "2021");
    tie("Night clerk", "Harrow & Finch", "role_at");
    piece("Evening teacher", "role", "2009", "2010");
    piece("Tide charts", "project", "2014", "2015");
    tie("Tide charts", "Larkspur Maps", "part_of");
    piece("Orrin Ferry", "client");
    for (const name of ["Press tools", "PressTools", "Orderbase", "Fennelscript"]) piece(name, "skill");
    say({ nodeId: ids["PressTools"]! }, `${resume}#line=3`, "PressTools, 2011");
    tie("Evening teacher", "PressTools", "uses_skill");
    piece("Map Guild Certificate", "certification", "2014-03");
    // What only a held paper gives: an employer, a project, a skill, and where a free role was.
    const shut = [`${quiet}#line=1`, `${HELD} Works, ${HELD} survey, ${HELD} skill, 1999 to 2000`] as const;
    say({ nodeId: piece(`${HELD} Works`, "employer", null, null, false) }, ...shut);
    say({ nodeId: piece(`${HELD} survey`, "project", "1999", "2000", false) }, ...shut);
    say({ nodeId: piece(`${HELD} skill`, "skill", null, null, false) }, ...shut);
    say({ edgeId: tie("Evening teacher", `${HELD} Works`, "role_at", false) }, ...shut);
    say({ edgeId: tie(`${HELD} survey`, "Fennelscript", "uses_skill", false) }, ...shut);
  });
  holdPaper(home, Number(/document\/(\d+)/.exec(quiet)![1]));
  if (mode === "mirror") {
    const db = new DatabaseSync(twinDbPath(home));
    setMeta(db, "mode", "mirror");
    db.close();
  }
  return { home, ids, resume, second, quiet };
}

async function serve(home: string) {
  const session = new Session();
  const front = (door = frontDoorStandIn(path.join(dir, "names")));
  server = await startServer({ home, demoHome: path.join(dir, "demo"), session, ...front.options });
  await new Promise((resolve) => setImmediate(resolve));
  const port = server.port;
  const asker = (host: string, scheme: string, proof: () => Record<string, string> = () => ({})) => (method: string, route: string, sent: Sent = {}): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const payload = sent.body === undefined ? undefined : JSON.stringify(sent.body);
      const headers = {
        host,
        origin: `${scheme}://${host}`,
        ...proof(),
        ...(sent.key ? { authorization: `Bearer ${sent.key}` } : {}),
        ...(payload === undefined ? {} : { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) }),
      };
      const req = http.request({ host: "127.0.0.1", port, method, path: route, headers, agent: false }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(body) }));
      });
      req.on("error", reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  const here = asker(`127.0.0.1:${port}`, "http"), there = asker(HOST, "https", () => front.vouch());
  const ask = (method: string, route: string, body?: unknown) => here(method, route, { key: session.key, ...(body === undefined ? {} : { body }) });
  return { key: session.key, here, there, ask };
}

describe("say where: the places", () => {
  it("lists the jobs newest first with their titles and years, then the projects, and nothing a held paper gives", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    const got = await ask("GET", `/api/say-where?fact=${ids["Press tools"]}`);
    expect(got.status).toBe(200);
    expect(got.json.fact).toMatchObject({ name: "Press tools", kind: "skill" });
    expect(got.json.places.map((p: any) => [p.kind, p.name, p.from, p.to, p.titles ?? null, p.at ?? null])).toEqual([
      ["employer", "Harrow & Finch", "2020", "2021", ["Night clerk"], null],
      ["employer", "Larkspur Maps", "2012-09", "2018-02", ["Map developer"], null],
      // Its employer is only in a held paper: the role stands by itself and nothing says there is more.
      ["role", "Evening teacher", "2009", "2010", null, null],
      ["project", "Tide charts", "2014", "2015", null, "Larkspur Maps"],
    ]);
    expect(JSON.stringify(got.json)).not.toContain(HELD);
  });

  it("offers a client its jobs and projects, a project its clients, and nothing to a certificate", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    const kinds = async (name: string) => (await ask("GET", `/api/say-where?fact=${ids[name]}`)).json.places.map((p: any) => p.kind);
    expect(await kinds("Orrin Ferry")).toEqual(["employer", "employer", "project"]);
    expect(await kinds("Tide charts")).toEqual(["client"]);
    expect(await kinds("Map Guild Certificate")).toEqual([]);
  });

  it("does not know a fact only a held paper gives", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    expect((await ask("GET", `/api/say-where?fact=${ids[`${HELD} skill`]}`)).status).toBe(404);
    expect((await ask("POST", "/api/say-where", { fact: ids["Press tools"], to: ids[`${HELD} Works`] })).status).toBe(404);
    expect((await ask("GET", "/api/say-where?fact=9999")).status).toBe(404);
    expect((await ask("GET", "/api/say-where?fact=x")).status).toBe(400);
  });
});

describe("say where: the owner's word and its undo", () => {
  it("ties with the owner's yes, draws it over the job's years, and Undo gives back exactly what was there", async () => {
    const { home, ids } = await twin();
    const before = everything(home);
    const { ask } = await serve(home);
    const saved = await ask("POST", "/api/say-where", { fact: ids["Press tools"], to: ids["Larkspur Maps"] });
    expect(saved).toMatchObject({ status: 200, json: { link: expect.stringMatching(/^sosia:edge\//), place: { name: "Larkspur Maps", from: "2012-09", to: "2018-02" }, drawn: true, untiedBefore: true, fresh: true } });
    expect(saved.json.suggestions).toEqual([saved.json.suggestion]);
    read(home, (db) => {
      const edge = Number(saved.json.link.slice("sosia:edge/".length));
      expect(statesFor(db)({ edgeId: edge }).state).toBe("yes");
      expect(db.prepare("SELECT from_source, accepted_by FROM suggestions WHERE id = ?").get(saved.json.suggestion)).toMatchObject({ from_source: expect.stringMatching(/^sosia:owner\//), accepted_by: "owner" });
      const drawn = allSpans(db).spans.filter((s) => s.skill === ids["Press tools"]);
      expect(drawn).toHaveLength(1);
      expect(drawn[0]).toMatchObject({ viaName: "Larkspur Maps", state: "yes" });
      expect(JSON.stringify(opened(db, ids["Press tools"]!))).toContain("Larkspur Maps");
    });
    expect((await ask("GET", `/api/say-where?fact=${ids["Press tools"]}`)).json.places.map((p: any) => p.name)).not.toContain("Larkspur Maps");
    // Said twice is once.
    expect(await ask("POST", "/api/say-where", { fact: ids["Press tools"], to: ids["Larkspur Maps"] })).toMatchObject({ status: 409, json: { error: { code: "decided" } } });
    expect((await ask("POST", "/api/say-where/undo", { suggestions: saved.json.suggestions })).status).toBe(200);
    expect(everything(home)).toEqual(before);
  });

  it("counts and names no paper for what the owner said: not on the page, the row, the timeline or the map", async () => {
    const { home, ids, resume } = await twin();
    write(home, (db) => void addCareerEvidence({ nodeId: ids["Press tools"]! }, { sourceKind: "document", source: `${resume}#line=1`, passage: "Press tools at Larkspur Maps" }, { db, now: NOW }));
    const numbers = () =>
      read(home, (db) => {
        const row = (id: number) => listFacts(db, { one: id }).items[0]!.sources;
        const page = opened(db, ids["Press tools"]!)!;
        const map = new Map(themes(db).map((theme) => [theme.name, theme.sources]));
        return { tool: row(ids["Press tools"]!), job: row(ids["Larkspur Maps"]!), page: page.numbered.map((one) => one.link), head: page.head.sources, map: [map.get("Press tools"), map.get("Map developer")], firm: opened(db, ids["Larkspur Maps"]!)!.numbered.length };
      });
    const before = numbers();
    expect(before.tool).toBe(1);
    const { ask } = await serve(home);
    const saved = await ask("POST", "/api/say-where", { fact: ids["Press tools"], to: ids["Larkspur Maps"] });
    expect(numbers()).toEqual(before);
    read(home, (db) => {
      expect(allSpans(db).spans.filter((span) => span.skill === ids["Press tools"]).map(({ sources, paper }) => ({ sources, paper }))).toEqual([{ sources: 0, paper: null }]);
      // An agent sees the owner's own words as theirs, as before.
      const proof = db.prepare("SELECT id, source_kind FROM career_evidence WHERE target = ? AND source LIKE 'sosia:owner/%'").get(`edge:${saved.json.link.slice("sosia:edge/".length)}`) as { id: number; source_kind: string };
      expect(proof.source_kind).toBe("owner");
      expect(openDoor(db, `sosia:evidence/${proof.id}`)).toMatchObject({ evidence: { source_kind: "owner" } });
    });
  });

  it("says at the line that it is the owner's own word, and not where a paper says it, held or not", async () => {
    const { home, ids, resume, quiet } = await twin();
    const { ask } = await serve(home);
    const saved = await ask("POST", "/api/say-where", { fact: ids["Press tools"], to: ids["Larkspur Maps"] });
    const line = async () => (await ask("GET", `/api/opened/${ids["Press tools"]}`)).json.groups.flatMap((g: any) => g.lines).find((l: any) => l.name === "Larkspur Maps");
    expect(await line()).toMatchObject({ state: "yes", sources: [], ownWord: true });
    const edgeId = Number(saved.json.link.slice("sosia:edge/".length));
    const paper = (source: string) => write(home, (db) => void addCareerEvidence({ edgeId }, { sourceKind: "document", source, passage: "Press tools there" }, { db, now: NOW }));
    paper(`${quiet}#line=1`);
    expect(await line()).not.toHaveProperty("ownWord");
    paper(`${resume}#line=1`);
    expect(await line()).toMatchObject({ sources: [1] });
    expect(await line()).not.toHaveProperty("ownWord");
    // Named, and never by its address, wherever a source is named.
    const rows = (await ask("GET", "/api/evidence")).json.items;
    expect(rows.find((one: any) => one.source?.startsWith("sosia:owner/")).sourceName).toBe("Your own word");
    expect(rows.find((one: any) => one.source === `${resume}#line=1`).sourceName).toBe("resume.txt, line 1");
  });

  it("gives a technology's row the years of the page's head: the stay at a job with no years of its own", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    await ask("POST", "/api/say-where", { fact: ids["Press tools"], to: ids["Larkspur Maps"] });
    const row = read(home, (db) => listFacts(db, { kind: "skill" }).items.find((one) => one.name === "Press tools")!);
    expect(row.useSpans).toEqual([{ from: "2012-09", to: "2018-02" }]);
    expect([row.from, row.to]).toEqual(["2012-09", "2018-02"]);
  });

  it("gives the yes to the ties that waited for the same two, keeps every source, and Undo lets them wait again", async () => {
    const { home, ids, resume, second } = await twin();
    const tie = { do: "tie" as const, kind: "skill" as const, name: "Orderbase", to: { kind: "employer" as const, name: "Larkspur Maps" } };
    suggest(home, { source: `${resume}#line=2`, change: tie, passage: "Orderbase at Larkspur Maps" }, { now: NOW });
    suggest(home, { source: `${second}#line=1`, change: tie, passage: "Orderbase, used at Larkspur Maps" }, { now: NOW });
    const waited = read(home, (db) => listSuggestions(db, "waiting").map((s) => s.id));
    const { ask } = await serve(home);
    const saved = await ask("POST", "/api/say-where", { fact: ids["Orderbase"], to: ids["Larkspur Maps"] });
    expect(saved).toMatchObject({ status: 200, json: { fresh: false } });
    expect([...saved.json.suggestions].sort()).toEqual([...waited].sort());
    read(home, (db) => {
      expect(listSuggestions(db, "waiting")).toEqual([]);
      expect(db.prepare("SELECT count(*) AS n FROM suggestions").get()).toEqual({ n: waited.length });
      const edge = saved.json.link.replace("sosia:", "").replace("/", ":");
      const sources = (db.prepare("SELECT source, source_kind FROM career_evidence WHERE target = ?").all(edge) as any[]).map((e) => `${e.source_kind} ${e.source}`);
      expect(sources).toEqual(expect.arrayContaining([`document ${resume}#line=2`, `document ${second}#line=1`, expect.stringMatching(/^owner sosia:suggestion\//)]));
      const used = opened(db, ids["Orderbase"]!)!;
      expect(JSON.stringify(used).match(/"name":"Larkspur Maps","link":"sosia:fact/g)).toHaveLength(1);
    });
    expect((await ask("POST", "/api/say-where/undo", { suggestions: saved.json.suggestions })).status).toBe(200);
    read(home, (db) => {
      expect(listSuggestions(db, "waiting").map((s) => s.id)).toEqual(waited);
      expect(db.prepare("SELECT count(*) AS n FROM career_evidence WHERE target LIKE 'edge:%' AND source_kind = 'owner'").get()).toEqual({ n: 0 });
    });
  });

  it("does not say it was tied to nothing when a held paper knows where", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    const saved = await ask("POST", "/api/say-where", { fact: ids["Fennelscript"], to: ids["Larkspur Maps"] });
    expect(saved.json).toMatchObject({ untiedBefore: false, fresh: true });
    expect(JSON.stringify(saved.json)).not.toContain(HELD);
  });

  it("ties a client to a project whichever of the two was open", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    const saved = await ask("POST", "/api/say-where", { fact: ids["Orrin Ferry"], to: ids["Tide charts"] });
    expect(saved.status).toBe(200);
    read(home, (db) => {
      const edge = db.prepare("SELECT from_id, to_id, relation FROM career_edges WHERE id = ?").get(Number(saved.json.link.slice("sosia:edge/".length)));
      expect(edge).toEqual({ from_id: ids["Tide charts"], to_id: ids["Orrin Ferry"], relation: "part_of" });
    });
  });

  it("refuses two kinds that have no tie, and an undo that is none", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    const before = everything(home);
    expect((await ask("POST", "/api/say-where", { fact: ids["Map Guild Certificate"], to: ids["Larkspur Maps"] })).status).toBe(400);
    expect((await ask("POST", "/api/say-where", { fact: ids["Press tools"], to: ids["Press tools"] })).status).toBe(400);
    expect((await ask("POST", "/api/say-where", { fact: ids["Press tools"], to: ids["Larkspur Maps"], more: 1 })).status).toBe(400);
    expect((await ask("POST", "/api/say-where/undo", { suggestions: [999] })).status).toBe(404);
    expect((await ask("POST", "/api/say-where/undo", { suggestions: [] })).status).toBe(400);
    expect(everything(home)).toEqual(before);
  });

  it("says in one sentence, without a number, why an undo is refused", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    const saved = await ask("POST", "/api/say-where", { fact: ids["Press tools"], to: ids["Larkspur Maps"] });
    joinFacts(home, ids["PressTools"]!, ids["Press tools"]!);
    const before = everything(home);
    const refused = await ask("POST", "/api/say-where/undo", { suggestions: saved.json.suggestions });
    expect(refused).toMatchObject({ status: 409, json: { error: { code: "decided", message: "A later join rests on this tie; undo that join first." } } });
    expect(everything(home)).toEqual(before);
  });
});

describe("join", () => {
  it("lists the other pieces of one kind to look for, without a held one", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    const got = await ask("GET", `/api/join/others?fact=${ids["Press tools"]}`);
    expect(got.json.others.map((o: any) => o.name)).toEqual(["Fennelscript", "Orderbase", "PressTools"]);
    expect(got.json.others.find((o: any) => o.name === "PressTools")).toMatchObject({ ties: 1, sources: 1, from: "2009", to: "2010" });
    expect(JSON.stringify(got.json)).not.toContain(HELD);
    expect((await ask("GET", `/api/join/others?fact=${ids["Map Guild Certificate"]}`)).json.others).toEqual([]);
  });

  it("looks at both, joins, lists the ties of both, and Undo brings the two pages back as they were", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    expect((await ask("POST", "/api/say-where", { fact: ids["Press tools"], to: ids["Larkspur Maps"] })).status).toBe(200);
    const before = everything(home);
    const look = await ask("GET", `/api/join?keep=${ids["Press tools"]}&drop=${ids["PressTools"]}`);
    expect(look.json.refused).toBeNull();
    expect(look.json.keep).toMatchObject({ name: "Press tools", yes: true, tied: [{ name: "Larkspur Maps", from: "2012-09", to: "2018-02" }] });
    expect(look.json.drop).toMatchObject({ name: "PressTools", sources: 1, tied: [{ name: "Evening teacher", from: "2009", to: "2010" }] });
    expect(JSON.stringify(look.json)).not.toContain(HELD);
    expect(everything(home)).toEqual(before);
    const joined = await ask("POST", "/api/join", { keep: ids["Press tools"], drop: ids["PressTools"] });
    expect(joined).toMatchObject({ status: 200, json: { join: expect.any(Number), keep: `sosia:fact/${ids["Press tools"]}` } });
    read(home, (db) => {
      const page = JSON.stringify(opened(db, ids["Press tools"]!));
      expect(page).toContain("Larkspur Maps");
      expect(page).toContain("Evening teacher");
      expect(opened(db, ids["PressTools"]!)).toBeNull();
    });
    // The address of before opens the one that stayed, until the two are two again.
    expect(await ask("GET", `/api/opened/${ids["PressTools"]}`)).toMatchObject({ status: 200, json: { fact: { id: ids["Press tools"], name: "Press tools" } } });
    expect(await ask("POST", "/api/join/undo", { join: joined.json.join })).toMatchObject({ status: 200, json: { drop: `sosia:fact/${ids["PressTools"]}` } });
    expect((await ask("GET", `/api/opened/${ids["PressTools"]}`)).json.fact.name).toBe("PressTools");
    const after = everything(home);
    delete (before as any).joins;
    delete (after as any).joins;
    expect(after).toEqual(before);
    expect(await ask("POST", "/api/join/undo", { join: joined.json.join })).toMatchObject({ status: 409, json: { error: { message: "This join was already undone." } } });
  });

  it("refuses with its sentence and changes nothing", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    const before = hashDb(home);
    const roles = { keep: ids["Map developer"], drop: ids["Night clerk"] };
    expect((await ask("GET", `/api/join?keep=${roles.keep}&drop=${roles.drop}`)).json.refused).toBe("Two roles at different employers cannot be joined.");
    expect(await ask("POST", "/api/join", roles)).toMatchObject({ status: 409, json: { error: { code: "decided", message: "Two roles at different employers cannot be joined." } } });
    expect((await ask("POST", "/api/join", { keep: ids["Press tools"], drop: ids["Larkspur Maps"] })).status).toBe(409);
    expect((await ask("POST", "/api/join", { keep: ids["Map Guild Certificate"], drop: ids["Press tools"] })).status).toBe(409);
    expect((await ask("GET", `/api/join?keep=${ids["Press tools"]}&drop=${ids[`${HELD} skill`]}`)).status).toBe(404);
    expect((await ask("POST", "/api/join", { keep: ids["Press tools"], drop: ids[`${HELD} skill`] })).status).toBe(404);
    expect((await ask("POST", "/api/join/undo", { join: 77 })).status).toBe(404);
    expect(hashDb(home)).toBe(before);
  });

  it("does not say what only a held paper knows when it refuses", async () => {
    const { home, ids } = await twin();
    const { ask } = await serve(home);
    const refused = (await ask("GET", `/api/join?keep=${ids["Map developer"]}&drop=${ids["Evening teacher"]}`)).json;
    expect(JSON.stringify(refused)).not.toContain(HELD);
    expect(refused.refused).not.toContain("different employers");
    expect((await ask("POST", "/api/join", { keep: ids["Map developer"], drop: ids["Evening teacher"] })).json.error.message).toBe(refused.refused);
  });
});

describe("who may ask", () => {
  it("answers nobody without a key, a paired device until it is removed, and no body that is too long", async () => {
    const { home, ids } = await twin();
    const { key, here, there, ask } = await serve(home);
    const skill = ids["Press tools"], job = ids["Larkspur Maps"];
    const routes: Array<[string, string, unknown?]> = [
      ["GET", `/api/say-where?fact=${skill}`],
      ["POST", "/api/say-where", { fact: skill, to: job }],
      ["POST", "/api/say-where/undo", { suggestions: [1] }],
      ["GET", `/api/join/others?fact=${skill}`],
      ["GET", `/api/join?keep=${skill}&drop=${ids["PressTools"]}`],
      ["POST", "/api/join", { keep: skill, drop: ids["PressTools"] }],
      ["POST", "/api/join/undo", { join: 1 }],
    ];
    for (const [method, route, body] of routes) expect((await here(method, route, body ? { body } : {})).status, route).toBe(401);

    await here("POST", "/api/devices/enable", { key });
    const { code } = (await here("POST", "/api/devices/code", { key })).json;
    const paired = (await there("POST", "/api/devices/pair", { body: { code, name: "Phone" } })).json;
    const device = (method: string, route: string, body?: unknown) => there(method, route, { key: paired.key, ...(body ? { body } : {}) });
    expect((await device(...routes[0]!)).status).toBe(200);
    const saved = await device(...routes[1]!);
    expect(saved.status).toBe(200);
    expect((await device("POST", "/api/say-where/undo", { suggestions: saved.json.suggestions })).status).toBe(200);
    expect((await device(...routes[3]!)).status).toBe(200);
    expect((await device(...routes[4]!)).status).toBe(200);
    const joined = await device(...routes[5]!);
    expect(joined.status).toBe(200);
    expect((await device("POST", "/api/join/undo", { join: joined.json.join })).status).toBe(200);

    for (const [method, route] of routes.filter(([m]) => m === "POST")) expect((await ask(method, route, { fact: 1, to: "x".repeat(9000) })).status, route).toBe(413);

    await here("DELETE", `/api/devices/${paired.device.id}`, { key });
    for (const route of routes) expect((await device(...route)).status, route[1]).toBe(401);
  });

  it("writes nothing into a mirror, and shows it", async () => {
    const { home, ids } = await twin("mirror");
    const { ask } = await serve(home);
    const before = hashDb(home);
    expect((await ask("GET", `/api/say-where?fact=${ids["Press tools"]}`)).status).toBe(200);
    for (const [route, body] of [
      ["/api/say-where", { fact: ids["Press tools"], to: ids["Larkspur Maps"] }],
      ["/api/say-where/undo", { suggestions: [1] }],
      ["/api/join", { keep: ids["Press tools"], drop: ids["PressTools"] }],
      ["/api/join/undo", { join: 1 }],
    ] as const) expect(await ask("POST", route, body), route).toMatchObject({ status: 409, json: { error: { code: "mirror" } } });
    expect(hashDb(home)).toBe(before);
  });

  it("says that there is no twin", async () => {
    const home = path.join(dir, "none");
    fs.mkdirSync(home);
    const { ask } = await serve(home);
    for (const [method, route, body] of [["GET", "/api/say-where?fact=1"], ["POST", "/api/say-where", { fact: 1, to: 2 }], ["GET", "/api/join?keep=1&drop=2"], ["POST", "/api/join", { keep: 1, drop: 2 }]] as Array<[string, string, unknown?]>)
      expect(await ask(method, route, body), route).toMatchObject({ status: 409, json: { error: { code: "no_twin" } } });
  });
});

it("an edge the record shows as waiting stays one that can be said", async () => {
  const { home, ids } = await twin();
  const edge = write(home, (db) => linkCareerNodes({ fromId: ids["Larkspur Maps"]!, toId: ids["Fennelscript"]!, relation: "uses_skill", confirmationState: "inferred" }, { db, now: NOW }).id);
  const before = everything(home);
  const { ask } = await serve(home);
  const places = (await ask("GET", `/api/say-where?fact=${ids["Fennelscript"]}`)).json.places;
  expect(places.find((p: any) => p.name === "Larkspur Maps")).toBeTruthy();
  const saved = await ask("POST", "/api/say-where", { fact: ids["Fennelscript"], to: ids["Larkspur Maps"] });
  expect(saved.json).toMatchObject({ link: `sosia:edge/${edge}`, untiedBefore: false, fresh: false });
  read(home, (db) => expect(edgesShown(db, "owner")(edge)).toBe(true));
  await ask("POST", "/api/say-where/undo", { suggestions: saved.json.suggestions });
  expect(everything(home)).toEqual(before);
});

describe("one thing, one page", () => {
  it("reads the first page of a list on until the row a link asks for, and no further without it", async () => {
    const { home } = await twin();
    write(home, (db) => {
      for (let i = 10; i < 80; i++) upsertCareerNode({ kind: "domain", name: `Field ${i}`, confirmationState: "owner_confirmed" }, { db, now: NOW });
    });
    const { ask } = await serve(home);
    const list = async (more = "") => (await ask("GET", `/api/facts?kind=domain&order=name&limit=50${more}`)).json;
    const all = (await ask("GET", "/api/facts?kind=domain&order=name&limit=200")).json.items;
    const far = all[64].link;
    expect((await list()).items).toHaveLength(50);
    const upTo = await list(`&upTo=${encodeURIComponent(far)}`);
    expect(upTo.items.map((one: any) => one.link)).toEqual(all.slice(0, 65).map((one: any) => one.link));
    expect((await list(`&after=${encodeURIComponent(upTo.next)}`)).items.map((one: any) => one.link)).toEqual(all.slice(65).map((one: any) => one.link));
    // A row this list does not have changes nothing: it is no longer than without.
    const none = await list("&upTo=sosia:fact/999999");
    expect(none).toEqual(await list());
  });

  it("opens a withdrawn fact as its name and where it was written, and a held one not at all", async () => {
    const { home, ids } = await twin();
    write(home, (db) => void db.prepare("UPDATE career_nodes SET invalidated_at = ? WHERE id IN (?, ?)").run(NOW, ids["PressTools"]!, ids[`${HELD} skill`]!));
    const { ask } = await serve(home);
    const gone = await ask("GET", `/api/opened/${ids["PressTools"]}`);
    expect(gone).toMatchObject({ status: 200, json: { withdrawn: true, groups: [], fact: { name: "PressTools" }, numbered: [{ n: 1, name: "resume.txt, line 3", passage: "PressTools, 2011" }] } });
    expect((await ask("GET", `/api/opened/${ids[`${HELD} skill`]}`)).status).toBe(404);
  });

  it("says how many passages each held paper keeps back, and none of their words", async () => {
    const { home } = await twin();
    const { ask } = await serve(home);
    const held = (await ask("GET", "/api/papers/held?passages=1")).json;
    expect(held.items).toMatchObject([{ name: "quiet.txt", passages: 5 }]);
    expect(held.others).toEqual([]);
    expect(JSON.stringify(held)).not.toContain(HELD);
    expect((await ask("GET", "/api/papers/held")).json.items[0]).not.toHaveProperty("passages");
  });
});
