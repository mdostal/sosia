// `opened`: the tree under a job and GET /api/opened/:id (story rt-78, PANT-4873).
// Every person, firm, paper and product here is made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { answerQuestion } from "../card-questions.ts";
import { careerCards } from "../career-cards.ts";
import { makeDemo } from "../demo.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode, type CareerEdgeRelation, type CareerNodeKind } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { opened, type GroupKind, type Opened, type OpenedLine } from "../opened.ts";
import { listFacts } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { addDocument, decide, noteProgram, suggest, write } from "../record.ts";
import { sourceHolds } from "../recording-hold.ts";
import { talksNaming } from "../connections.ts";
import { frontDoorStandIn, TAILNET_HOST } from "./front-door-stand-in.ts";
import { putTie } from "./tie-rows.ts";

const NOW = "2026-07-01T10:00:00.000Z";
const AT = { now: NOW };

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-opened-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

function freshTwin(name = "twin"): string {
  const home = path.join(dir, name);
  fs.mkdirSync(home, { recursive: true });
  createTwin(twinDbPath(home), "own").close();
  return home;
}

function readTwin<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

const hashDb = (home: string): string => createHash("sha256").update(fs.readFileSync(twinDbPath(home))).digest("hex");

interface Sent {
  key?: string;
  body?: unknown;
}
interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  json: any;
}

async function started(mode: "own" | "mirror" | "none" = "own") {
  const home = path.join(dir, `app-${mode}`);
  if (mode !== "none") makeDemo({ home, mode, career: mode === "own" });
  const session = new Session();
  const door = frontDoorStandIn(path.join(dir, "local-names"));
  server = await startServer({ home, demoHome: path.join(dir, "demo"), session, ...door.options });
  const port = server.port;
  const asker = (host: string, scheme: string) => (method: string, route: string, sent: Sent = {}): Promise<Reply> =>
    new Promise((resolve, reject) => {
      const payload = sent.body === undefined ? undefined : JSON.stringify(sent.body);
      const headers = {
        host,
        origin: `${scheme}://${host}`,
        ...(host === TAILNET_HOST ? door.vouch() : {}),
        ...(sent.key ? { authorization: `Bearer ${sent.key}` } : {}),
        ...(payload === undefined ? {} : { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) }),
      };
      const req = http.request({ host: "127.0.0.1", port, method, path: route, headers, agent: false }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, json: JSON.parse(body) }));
      });
      req.on("error", reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  return { home, key: session.key, here: asker(`127.0.0.1:${port}`, "http"), there: asker(TAILNET_HOST, "https") };
}

describe("opened(db, id)", () => {
  it("opens Larkspur Maps with roles, projects (with client and technologies under), group order, and date/name order", () => {
    const home = freshTwin();
    const doc = addDocument(home, { name: "career-notes.txt", text: "Larkspur Maps 2012-2018\nPrint orders for Tansy & Rook\nOrderbase and TypeScript" }, AT);
    const ids = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", validFrom: "2012-09", validTo: "2018-02", ...yes }, on);
      const role2 = upsertCareerNode({ kind: "role", name: "Lead Cartographer", validFrom: "2015-04", validTo: "2018-02", ...yes }, on);
      const role1 = upsertCareerNode({ kind: "role", name: "Cartographer", validFrom: "2012-09", validTo: "2015-03", ...yes }, on);
      const undatedRole = upsertCareerNode({ kind: "role", name: "Advisor", ...yes }, on);
      const proj = upsertCareerNode({ kind: "project", name: "Print orders", validFrom: "2016", validTo: "2017", ...yes }, on);
      const client = upsertCareerNode({ kind: "client", name: "Tansy & Rook", ...yes }, on);
      const orderbase = upsertCareerNode({ kind: "skill", name: "Orderbase", ...yes }, on);
      const ts = upsertCareerNode({ kind: "skill", name: "TypeScript", ...yes }, on);
      const sql = upsertCareerNode({ kind: "skill", name: "SQL", ...yes }, on);
      const cert = upsertCareerNode({ kind: "certification", name: "Map Guild Certificate", validFrom: "2014", ...yes }, on);
      const res = upsertCareerNode({ kind: "outcome", name: "Cut print turnaround by half", validFrom: "2017-05", ...yes }, on);

      const eRole1 = linkCareerNodes({ fromId: role1.id, toId: emp.id, relation: "role_at", ...yes }, on);
      const eRole2 = linkCareerNodes({ fromId: role2.id, toId: emp.id, relation: "role_at", ...yes }, on);
      const eUndated = linkCareerNodes({ fromId: undatedRole.id, toId: emp.id, relation: "role_at", ...yes }, on);
      const eProj = linkCareerNodes({ fromId: proj.id, toId: emp.id, relation: "part_of", ...yes }, on);
      const eProjClient = linkCareerNodes({ fromId: proj.id, toId: client.id, relation: "part_of", ...yes }, on);
      const eProjOb = linkCareerNodes({ fromId: proj.id, toId: orderbase.id, relation: "uses_skill", ...yes }, on);
      const eProjTs = linkCareerNodes({ fromId: proj.id, toId: ts.id, relation: "uses_skill", ...yes }, on);
      const eEmpSql = linkCareerNodes({ fromId: emp.id, toId: sql.id, relation: "uses_skill", ...yes }, on);
      const eClientEmp = linkCareerNodes({ fromId: client.id, toId: emp.id, relation: "client_of", ...yes }, on);
      const eCert = linkCareerNodes({ fromId: cert.id, toId: emp.id, relation: "part_of", ...yes }, on);
      const eRes = linkCareerNodes({ fromId: res.id, toId: emp.id, relation: "achieved", ...yes }, on);

      for (const edgeId of [eRole1.id, eRole2.id, eUndated.id, eProj.id, eProjClient.id, eProjOb.id, eProjTs.id, eEmpSql.id, eClientEmp.id, eCert.id, eRes.id]) {
        addCareerEvidence({ edgeId }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Larkspur Maps 2012-2018" }, on);
      }
      addCareerEvidence({ nodeId: emp.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Larkspur Maps 2012-2018" }, on);
      return { emp: emp.id, role1: role1.id, role2: role2.id, proj: proj.id, client: client.id, orderbase: orderbase.id, ts: ts.id };
    });

    const tree = readTwin(home, (db) => opened(db, ids.emp))!;
    expect(tree).not.toBeNull();
    expect(tree.fact).toEqual({
      id: ids.emp,
      link: `sosia:fact/${ids.emp}`,
      kind: "employer",
      name: "Larkspur Maps",
      from: "2012-09",
      to: "2018-02",
      state: "yes",
      takenIn: false,
    });
    expect(tree.groups.map((g) => g.kind)).toEqual(["roles", "projects", "technologies", "clients", "certificates", "results"]);
    // Roles: oldest start first, undated last.
    expect(tree.groups[0]!.lines.map((l) => l.name)).toEqual(["Cartographer", "Lead Cartographer", "Advisor"]);
    // Projects: Print orders with under holding Tansy & Rook as client and Orderbase + TypeScript as technologies.
    const projects = tree.groups[1]!.lines;
    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({
      name: "Print orders",
      link: `sosia:fact/${ids.proj}`,
      from: "2016",
      to: "2017",
      state: "yes",
      takenIn: false,
      sources: [1],
    });
    const under = projects[0]!.under!;
    expect(under.map((g) => g.kind)).toEqual(["technologies", "clients"]);
    expect(under[0]!.lines.map((l) => l.name)).toEqual(["Orderbase", "TypeScript"]);
    expect(under[1]!.lines.map((l) => l.name)).toEqual(["Tansy & Rook"]);
    expect(tree.held).toBe(0);
    expect(tree.numbered).toHaveLength(1);
    expect(tree.numbered[0]).toMatchObject({ n: 1, name: "career-notes.txt, line 1", also: [] });
  });

  it("applies the finest-end rule (D36): technology on a project does not repeat in top-level technologies", () => {
    const home = freshTwin();
    const doc = addDocument(home, { name: "cv.txt", text: "Larkspur Maps: SQL, Orderbase, Rust; Print orders: Orderbase" }, AT);
    const empId = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", validFrom: "2012-09", validTo: "2018-02", ...yes }, on);
      const role = upsertCareerNode({ kind: "role", name: "Cartographer", validFrom: "2012-09", validTo: "2015-03", ...yes }, on);
      const proj = upsertCareerNode({ kind: "project", name: "Print orders", validFrom: "2016", validTo: "2017", ...yes }, on);
      const sql = upsertCareerNode({ kind: "skill", name: "SQL", ...yes }, on);
      const orderbase = upsertCareerNode({ kind: "skill", name: "Orderbase", ...yes }, on);
      const rust = upsertCareerNode({ kind: "skill", name: "Rust", ...yes }, on);

      const edges = [
        linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at", ...yes }, on),
        linkCareerNodes({ fromId: proj.id, toId: emp.id, relation: "part_of", ...yes }, on),
        linkCareerNodes({ fromId: emp.id, toId: sql.id, relation: "uses_skill", ...yes }, on),
        linkCareerNodes({ fromId: emp.id, toId: orderbase.id, relation: "uses_skill", ...yes }, on),
        linkCareerNodes({ fromId: proj.id, toId: orderbase.id, relation: "uses_skill", ...yes }, on),
        linkCareerNodes({ fromId: role.id, toId: rust.id, relation: "uses_skill", ...yes }, on),
        linkCareerNodes({ fromId: role.id, toId: orderbase.id, relation: "uses_skill", ...yes }, on),
      ];
      for (const e of edges) addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Larkspur Maps: SQL, Orderbase, Rust" }, on);
      return emp.id;
    });

    const tree = readTwin(home, (db) => opened(db, empId))!;
    const topTech = tree.groups.find((g) => g.kind === "technologies")!.lines.map((l) => l.name);
    expect(topTech).toEqual(["Rust", "SQL"]);
    expect(topTech).not.toContain("Orderbase");
    const projTech = tree.groups.find((g) => g.kind === "projects")!.lines[0]!.under!.find((g) => g.kind === "technologies")!.lines.map((l) => l.name);
    expect(projTech).toEqual(["Orderbase"]);
  });

  it("opens either role of Larkspur Maps with its employer first and the employer's projects under both roles", () => {
    const home = freshTwin();
    const doc = addDocument(home, { name: "cv.txt", text: "Larkspur Maps roles and Print orders" }, AT);
    const ids = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", validFrom: "2012-09", validTo: "2018-02", ...yes }, on);
      const role1 = upsertCareerNode({ kind: "role", name: "Cartographer", validFrom: "2012-09", validTo: "2015-03", ...yes }, on);
      const role2 = upsertCareerNode({ kind: "role", name: "Lead Cartographer", validFrom: "2015-04", validTo: "2018-02", ...yes }, on);
      const proj = upsertCareerNode({ kind: "project", name: "Print orders", validFrom: "2016", validTo: "2017", ...yes }, on);
      const ob = upsertCareerNode({ kind: "skill", name: "Orderbase", ...yes }, on);
      for (const e of [
        linkCareerNodes({ fromId: role1.id, toId: emp.id, relation: "role_at", ...yes }, on),
        linkCareerNodes({ fromId: role2.id, toId: emp.id, relation: "role_at", ...yes }, on),
        linkCareerNodes({ fromId: proj.id, toId: emp.id, relation: "part_of", ...yes }, on),
        linkCareerNodes({ fromId: proj.id, toId: ob.id, relation: "uses_skill", ...yes }, on),
      ]) {
        addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Larkspur Maps roles and Print orders" }, on);
      }
      return { emp: emp.id, role1: role1.id, role2: role2.id };
    });

    for (const roleId of [ids.role1, ids.role2]) {
      const tree = readTwin(home, (db) => opened(db, roleId))!;
      expect(tree.groups[0]!.kind).toBe("employers");
      expect(tree.groups[0]!.lines.map((l) => l.name)).toEqual(["Larkspur Maps"]);
      expect(tree.groups[1]!.kind).toBe("projects");
      expect(tree.groups[1]!.lines.map((l) => l.name)).toEqual(["Print orders"]);
      expect(tree.groups[1]!.lines[0]!.under![0]!.lines.map((l) => l.name)).toEqual(["Orderbase"]);
    }
  });

  it("groups two close versions of one resume into one numbered entry with the second in `also`, beside a separate profile", () => {
    const home = freshTwin();
    // 65 shared words (> 40 five-word runs) so distinct-sources puts v1 and v2 in one family.
    const shared =
      "Cartographer at Larkspur Maps designing regional atlas plates, managing automated typesetting pipelines, reviewing vector hillshade contours, coordinating paper stock proofs with regional bindery partners, maintaining spatial index tables across multi-year editions, training junior draughtsmen on map symbol standards, checking coastal elevation readings against harbour surveys, and delivering seasonal print batches on schedule for municipal libraries and bookshops.";
    const v1 = addDocument(home, { name: "resume-spring.txt", text: `Resume Spring Edition.\n${shared}\nUsed Orderbase daily.` }, AT);
    const v2 = addDocument(home, { name: "resume-autumn.txt", text: `Resume Autumn Edition.\n${shared}\nBuilt TypeScript tools.` }, AT);
    const profile = addDocument(home, { name: "profile.txt", text: "Online profile: Worked at Larkspur Maps on atlas printing and SQL queries." }, AT);

    const empId = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", validFrom: "2012-09", validTo: "2018-02", ...yes }, on);
      const ob = upsertCareerNode({ kind: "skill", name: "Orderbase", ...yes }, on);
      const ts = upsertCareerNode({ kind: "skill", name: "TypeScript", ...yes }, on);
      const sql = upsertCareerNode({ kind: "skill", name: "SQL", ...yes }, on);

      addCareerEvidence({ nodeId: emp.id }, { sourceKind: "document", source: `${v1.link}#line=1`, passage: "Resume Spring Edition." }, on);
      const eOb = linkCareerNodes({ fromId: emp.id, toId: ob.id, relation: "uses_skill", ...yes }, on);
      const eTs = linkCareerNodes({ fromId: emp.id, toId: ts.id, relation: "uses_skill", ...yes }, on);
      const eSql = linkCareerNodes({ fromId: emp.id, toId: sql.id, relation: "uses_skill", ...yes }, on);
      addCareerEvidence({ edgeId: eOb.id }, { sourceKind: "document", source: `${v1.link}#line=3`, passage: "Used Orderbase daily." }, on);
      addCareerEvidence({ edgeId: eTs.id }, { sourceKind: "document", source: `${v2.link}#line=3`, passage: "Built TypeScript tools." }, on);
      addCareerEvidence({ edgeId: eSql.id }, { sourceKind: "document", source: `${profile.link}#line=1`, passage: "SQL queries." }, on);
      return emp.id;
    });

    const tree = readTwin(home, (db) => opened(db, empId))!;
    expect(tree.numbered).toHaveLength(2);
    expect(tree.numbered[0]!.n).toBe(1);
    expect(tree.numbered[0]!.name).toBe("resume-spring.txt, line 1");
    expect(tree.numbered[0]!.also).toHaveLength(1);
    expect(tree.numbered[0]!.also[0]).toMatchObject({ name: "resume-autumn.txt, line 3", passage: "Built TypeScript tools." });
    expect(tree.numbered[1]!.n).toBe(2);
    expect(tree.numbered[1]!.name).toBe("profile.txt, line 1");
    expect(tree.numbered[1]!.also).toEqual([]);

    const tech = tree.groups.find((g) => g.kind === "technologies")!.lines;
    const byName = Object.fromEntries(tech.map((l) => [l.name, l.sources]));
    expect(byName).toEqual({ Orderbase: [1], SQL: [2], TypeScript: [1] });
  });

  it("reports states yes, taken_in, gigradar, and waits (with suggestion id) on ties", () => {
    const home = freshTwin();
    const doc = addDocument(home, { name: "cv.txt", text: "Larkspur Maps: Alpha, Beta, Gamma, Delta" }, AT);
    const { empId, waitSugId } = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", ...yes }, on);
      const sYes = upsertCareerNode({ kind: "skill", name: "Alpha", ...yes }, on);
      const sAuto = upsertCareerNode({ kind: "skill", name: "Beta" }, on);
      const sGig = upsertCareerNode({ kind: "skill", name: "Gamma" }, on);

      const eYes = linkCareerNodes({ fromId: emp.id, toId: sYes.id, relation: "uses_skill", ...yes }, on);
      const eAuto = linkCareerNodes({ fromId: emp.id, toId: sAuto.id, relation: "uses_skill" }, on);
      const eGig = linkCareerNodes({ fromId: emp.id, toId: sGig.id, relation: "uses_skill" }, on);

      for (const edgeId of [eYes.id, eAuto.id, eGig.id]) {
        addCareerEvidence({ edgeId }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Larkspur Maps: Alpha, Beta, Gamma, Delta" }, on);
      }
      const passId = Number(
        db
          .prepare("INSERT INTO auto_passes (started_at, finished_at, level, rule_version, accepted_count, status, pid) VALUES (?, ?, 'careful', '2', 1, 'done', 1)")
          .run(NOW, NOW).lastInsertRowid,
      );
      db.prepare("INSERT INTO auto_accepts (pass_id, line_kind, target, made, added, open_dates, sources_count, accepted_at, state) VALUES (?, 'tie', ?, 1, '[]', '[]', 2, ?, 'active')").run(
        passId,
        `edge:${eAuto.id}`,
        NOW,
      );
      noteProgram(db, `sosia:edge/${eGig.id}`, "gigradar");

      const waitSugId = putTie(db, `${doc.link}#line=1`, { kind: "skill", name: "Delta", to: { kind: "employer", name: "Larkspur Maps" } }, "Larkspur Maps: Alpha, Beta, Gamma, Delta");
      return { empId: emp.id, waitSugId };
    });

    const tree = readTwin(home, (db) => opened(db, empId))!;
    const tech = tree.groups.find((g) => g.kind === "technologies")!.lines;
    const byName = Object.fromEntries(tech.map((l) => [l.name, l]));
    expect(byName["Alpha"]).toMatchObject({ state: "yes", takenIn: false });
    expect(byName["Alpha"]!.suggestion).toBeUndefined();
    expect(byName["Beta"]).toMatchObject({ state: "taken_in", takenIn: true });
    expect(byName["Gamma"]).toMatchObject({ state: "gigradar", takenIn: false });
    expect(byName["Delta"]).toMatchObject({
      state: "waits",
      takenIn: false,
      suggestion: `s${waitSugId}`,
      link: `${doc.link}#line=1`,
      sources: [1],
    });
  });

  it("attaches a dates conflict when two papers disagree on start year (2018 vs 2019), and none when they agree (2019 vs March 2019)", () => {
    const home = freshTwin();
    const p1 = addDocument(home, { name: "resume-a.txt", text: "Cartographer at Larkspur Maps 2018 to 2021.\nSurveyor at Larkspur Maps 2019 to 2022." }, AT);
    const p2 = addDocument(home, { name: "resume-b.txt", text: "Cartographer at Larkspur Maps 2019 to 2021.\nSurveyor at Larkspur Maps March 2019 to 2022." }, AT);

    const ids = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", ...yes }, on);
      const conflictRole = upsertCareerNode({ kind: "role", name: "Cartographer", validFrom: "2018", validTo: "2021" }, on);
      const agreeingRole = upsertCareerNode({ kind: "role", name: "Surveyor", validFrom: "2019", validTo: "2022" }, on);
      linkCareerNodes({ fromId: conflictRole.id, toId: emp.id, relation: "role_at", ...yes }, on);
      linkCareerNodes({ fromId: agreeingRole.id, toId: emp.id, relation: "role_at", ...yes }, on);
      addCareerEvidence({ nodeId: conflictRole.id }, { sourceKind: "document", source: `${p1.link}#line=1`, passage: "Cartographer at Larkspur Maps 2018 to 2021." }, on);
      addCareerEvidence({ nodeId: agreeingRole.id }, { sourceKind: "document", source: `${p1.link}#line=2`, passage: "Surveyor at Larkspur Maps 2019 to 2022." }, on);
      return { emp: emp.id, conflictRole: conflictRole.id, agreeingRole: agreeingRole.id };
    });

    suggest(home, {
      source: `${p2.link}#line=1`,
      passage: "Cartographer at Larkspur Maps 2019 to 2021.",
      change: { do: "fact", kind: "role", name: "Cartographer", employer: "Larkspur Maps", from: "2019", to: "2021" },
    }, AT);
    suggest(home, {
      source: `${p2.link}#line=2`,
      passage: "Surveyor at Larkspur Maps March 2019 to 2022.",
      change: { do: "fact", kind: "role", name: "Surveyor", employer: "Larkspur Maps", from: "2019-03", to: "2022" },
    }, AT);

    const { tree, roleTree, cardLineKey } = readTwin(home, (db) => {
      const cards = careerCards(db, { limit: 10 }).cards;
      const cardLine = cards.flatMap((c) => c.lines).find((l) => l.fact?.id === ids.conflictRole);
      return {
        tree: opened(db, ids.emp)!,
        roleTree: opened(db, ids.conflictRole)!,
        cardLineKey: cardLine?.key,
      };
    });

    const roles = tree.groups.find((g) => g.kind === "roles")!.lines;
    const cart = roles.find((l) => l.name === "Cartographer")!;
    const surv = roles.find((l) => l.name === "Surveyor")!;

    expect(cart.conflict).toBeDefined();
    expect(cart.conflict!.kind).toBe("dates");
    expect(cart.conflict!.choices.map((c) => c.label)).toEqual(expect.arrayContaining(["2018", "2019"]));
    expect(cart.conflict!.print).toBe(cardLineKey);
    expect(roleTree.fact.conflict).toEqual(cart.conflict);
    expect(surv.conflict).toBeUndefined();
  });

  it("keeps a held paper's project Cedar completely silent with held = 1, and restores it when released", () => {
    const home = freshTwin();
    const freePaper = addDocument(home, { name: "public-bio.txt", text: "Worked at Bramblewick Cycles as Frame Builder." }, AT);
    const secretPaper = addDocument(home, { name: "private-cedar-notes.txt", text: "Bramblewick Cycles secret project Cedar with titanium lugs." }, AT);

    const ids = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Bramblewick Cycles", ...yes }, on);
      const role = upsertCareerNode({ kind: "role", name: "Frame Builder", ...yes }, on);
      const cedar = upsertCareerNode({ kind: "project", name: "Cedar", validFrom: "2020" }, on);
      const eRole = linkCareerNodes({ fromId: role.id, toId: emp.id, relation: "role_at", ...yes }, on);
      const eCedar = linkCareerNodes({ fromId: cedar.id, toId: emp.id, relation: "part_of" }, on);
      addCareerEvidence({ nodeId: emp.id }, { sourceKind: "document", source: `${freePaper.link}#line=1`, passage: "Worked at Bramblewick Cycles as Frame Builder." }, on);
      addCareerEvidence({ edgeId: eRole.id }, { sourceKind: "document", source: `${freePaper.link}#line=1`, passage: "Worked at Bramblewick Cycles as Frame Builder." }, on);
      addCareerEvidence({ nodeId: cedar.id }, { sourceKind: "document", source: `${secretPaper.link}#line=1`, passage: "Bramblewick Cycles secret project Cedar with titanium lugs." }, on);
      addCareerEvidence({ edgeId: eCedar.id }, { sourceKind: "document", source: `${secretPaper.link}#line=1`, passage: "Bramblewick Cycles secret project Cedar with titanium lugs." }, on);
      return { emp: emp.id, cedar: cedar.id };
    });

    holdPaper(home, secretPaper.id);

    const heldTree = readTwin(home, (db) => opened(db, ids.emp))!;
    const rawHeld = JSON.stringify(heldTree).toLowerCase();
    expect(rawHeld).not.toContain("cedar");
    expect(rawHeld).not.toContain("titanium");
    expect(rawHeld).not.toContain("private-cedar-notes");
    expect(heldTree.held).toBe(1);
    expect(heldTree.groups.find((g) => g.kind === "projects")).toBeUndefined();
    // Opening the held project directly returns null (404).
    expect(readTwin(home, (db) => opened(db, ids.cedar))).toBeNull();

    releasePaper(home, secretPaper.id);

    const freeTree = readTwin(home, (db) => opened(db, ids.emp))!;
    expect(freeTree.held).toBe(0);
    expect(freeTree.groups.find((g) => g.kind === "projects")!.lines.map((l) => l.name)).toEqual(["Cedar"]);
  });

  it("does not let a held project tie hide a free employer technology, and hides held waiting ties behind held count", () => {
    const home = freshTwin();
    const freePaper = addDocument(home, { name: "public.txt", text: "Bramblewick Cycles used Flux." }, AT);
    const secretPaper = addDocument(home, { name: "secret.txt", text: "Bramblewick Cycles project Birch used Flux and Zircon." }, AT);

    const empId = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Bramblewick Cycles", ...yes }, on);
      const birch = upsertCareerNode({ kind: "project", name: "Birch", ...yes }, on);
      const flux = upsertCareerNode({ kind: "skill", name: "Flux", ...yes }, on);
      const eProj = linkCareerNodes({ fromId: birch.id, toId: emp.id, relation: "part_of", ...yes }, on);
      const eEmpFlux = linkCareerNodes({ fromId: emp.id, toId: flux.id, relation: "uses_skill", ...yes }, on);
      const eProjFlux = linkCareerNodes({ fromId: birch.id, toId: flux.id, relation: "uses_skill" }, on);
      addCareerEvidence({ edgeId: eProj.id }, { sourceKind: "document", source: `${freePaper.link}#line=1`, passage: "Bramblewick Cycles" }, on);
      addCareerEvidence({ edgeId: eEmpFlux.id }, { sourceKind: "document", source: `${freePaper.link}#line=1`, passage: "Bramblewick Cycles used Flux." }, on);
      addCareerEvidence({ edgeId: eProjFlux.id }, { sourceKind: "document", source: `${secretPaper.link}#line=1`, passage: "project Birch used Flux" }, on);
      putTie(db, `${secretPaper.link}#line=1`, { kind: "skill", name: "Zircon", to: { kind: "employer", name: "Bramblewick Cycles" } }, "used Zircon");
      return emp.id;
    });

    holdPaper(home, secretPaper.id);

    const heldTree = readTwin(home, (db) => opened(db, empId))!;
    expect(JSON.stringify(heldTree).toLowerCase()).not.toContain("zircon");
    // Flux stays visible at employer level because the project edge is held.
    expect(heldTree.groups.find((g) => g.kind === "technologies")!.lines.map((l) => l.name)).toEqual(["Flux"]);
    expect(heldTree.held).toBe(2);

    releasePaper(home, secretPaper.id);

    const freeTree = readTwin(home, (db) => opened(db, empId))!;
    expect(freeTree.held).toBe(0);
    // Once released, Flux moves under Birch (D36) and Zircon appears under top-level technologies.
    expect(freeTree.groups.find((g) => g.kind === "technologies")!.lines.map((l) => l.name)).toEqual(["Zircon"]);
    expect(freeTree.groups.find((g) => g.kind === "projects")!.lines[0]!.under![0]!.lines.map((l) => l.name)).toEqual(["Flux"]);
  });

  it("returns empty groups for a technology tied to nothing, and null for unknown or withdrawn ids", () => {
    const home = freshTwin();
    const doc = addDocument(home, { name: "cv.txt", text: "Skill: Copper Brazing" }, AT);
    const ids = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const skill = upsertCareerNode({ kind: "skill", name: "Copper Brazing", ...yes }, on);
      addCareerEvidence({ nodeId: skill.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Skill: Copper Brazing" }, on);
      const gone = upsertCareerNode({ kind: "employer", name: "Old Foundry", ...yes }, on);
      db.prepare("UPDATE career_nodes SET invalidated_at = ? WHERE id = ?").run(NOW, gone.id);
      return { skill: skill.id, gone: gone.id };
    });

    const skillTree = readTwin(home, (db) => opened(db, ids.skill))!;
    expect(skillTree).not.toBeNull();
    expect(skillTree.fact).toMatchObject({ id: ids.skill, kind: "skill", name: "Copper Brazing", state: "yes", takenIn: false });
    expect(skillTree.groups).toEqual([]);
    expect(skillTree.held).toBe(0);
    expect(skillTree.numbered).toHaveLength(1);

    expect(readTwin(home, (db) => opened(db, ids.gone))).toBeNull();
    expect(readTwin(home, (db) => opened(db, 999999))).toBeNull();
    expect(readTwin(home, (db) => opened(db, 0))).toBeNull();
    expect(readTwin(home, (db) => opened(db, -3))).toBeNull();
  });

  it("treats cross-employer unscoped waiting ties and multi-stay role ties as ambiguous, and enforces to.employer on orphan roles", () => {
    const home = freshTwin();
    const doc = addDocument(home, { name: "cv.txt", text: "Software Engineer at Acme and Globex; Go, Rust, Zig." }, AT);
    const secretDoc = addDocument(home, { name: "secret.txt", text: "Secret firm role Specialist." }, AT);
    const ids = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const acme = upsertCareerNode({ kind: "employer", name: "Acme", ...yes }, on);
      const globex = upsertCareerNode({ kind: "employer", name: "Globex", ...yes }, on);
      const acmeRole = upsertCareerNode({ kind: "role", identityKey: "se-acme", name: "Software Engineer", validFrom: "2018", ...yes }, on);
      const globexRole = upsertCareerNode({ kind: "role", identityKey: "se-globex", name: "Software Engineer", validFrom: "2020", ...yes }, on);
      const orphanRole = upsertCareerNode({ kind: "role", identityKey: "se-orphan", name: "Software Engineer", ...yes }, on);
      const acmeProj = upsertCareerNode({ kind: "project", identityKey: "atlas-acme", name: "Atlas", ...yes }, on);
      const globexProj = upsertCareerNode({ kind: "project", identityKey: "atlas-globex", name: "Atlas", ...yes }, on);
      const stay1 = upsertCareerNode({ kind: "role", identityKey: "cart-2012", name: "Cartographer", validFrom: "2012-09", ...yes }, on);
      const stay2 = upsertCareerNode({ kind: "role", identityKey: "cart-2018", name: "Cartographer", validFrom: "2018-01", ...yes }, on);
      const publicSpec = upsertCareerNode({ kind: "role", identityKey: "spec-public", name: "Specialist", ...yes }, on);
      const heldSpec = upsertCareerNode({ kind: "role", identityKey: "spec-held", name: "Specialist" }, on);

      for (const e of [
        linkCareerNodes({ fromId: acmeRole.id, toId: acme.id, relation: "role_at", ...yes }, on),
        linkCareerNodes({ fromId: globexRole.id, toId: globex.id, relation: "role_at", ...yes }, on),
        linkCareerNodes({ fromId: acmeProj.id, toId: acme.id, relation: "part_of", ...yes }, on),
        linkCareerNodes({ fromId: globexProj.id, toId: globex.id, relation: "part_of", ...yes }, on),
        linkCareerNodes({ fromId: stay1.id, toId: acme.id, relation: "role_at", ...yes }, on),
        linkCareerNodes({ fromId: stay2.id, toId: acme.id, relation: "role_at", ...yes }, on),
        linkCareerNodes({ fromId: publicSpec.id, toId: acme.id, relation: "role_at", ...yes }, on),
      ]) {
        addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "roles" }, on);
      }
      addCareerEvidence({ nodeId: heldSpec.id }, { sourceKind: "document", source: `${secretDoc.link}#line=1`, passage: "Secret firm role Specialist." }, on);

      // Unscoped tie to shared role title -> ambiguous across Acme/Globex/orphan.
      putTie(db, `${doc.link}#line=1`, { kind: "skill", name: "Go", to: { kind: "role", name: "Software Engineer" } }, "Used Go");
      // Unscoped tie to shared project title -> ambiguous across Acme/Globex.
      putTie(db, `${doc.link}#line=1`, { kind: "skill", name: "Docker", to: { kind: "project", name: "Atlas" } }, "Used Docker");
      // Scoped tie to Acme -> attaches only to Acme (and acmeRole), never Globex or orphanRole.
      putTie(db, `${doc.link}#line=1`, { kind: "skill", name: "Rust", to: { kind: "role", name: "Software Engineer", employer: "Acme" } }, "Used Rust");
      // Scoped tie to Globex -> must NOT be absorbed by orphanRole.
      putTie(db, `${doc.link}#line=1`, { kind: "skill", name: "Zig", to: { kind: "role", name: "Software Engineer", employer: "Globex" } }, "Used Zig");
      // Undated tie to multi-stay role at Acme -> ambiguous on both employer page and individual stay role pages.
      putTie(db, `${doc.link}#line=1`, { kind: "skill", name: "QGIS", to: { kind: "role", name: "Cartographer", employer: "Acme" } }, "Used QGIS");
      // Dated tie to stay2 -> attaches to stay2, not stay1.
      putTie(db, `${doc.link}#line=1`, { kind: "skill", name: "GDAL", to: { kind: "role", name: "Cartographer", employer: "Acme", from: "2018-01" } }, "Used GDAL");
      // Unscoped tie to Specialist where the only other Specialist node is held -> must attach to visible publicSpec (no secrecy leak).
      putTie(db, `${doc.link}#line=1`, { kind: "skill", name: "Erlang", to: { kind: "role", name: "Specialist" } }, "Used Erlang");

      return { acme: acme.id, globex: globex.id, acmeRole: acmeRole.id, globexRole: globexRole.id, orphanRole: orphanRole.id, stay1: stay1.id, stay2: stay2.id };
    });

    expect(new Set([ids.acmeRole, ids.globexRole, ids.orphanRole]).size).toBe(3);
    expect(ids.stay1).not.toBe(ids.stay2);
    holdPaper(home, secretDoc.id);

    const techNames = (tree: Opened | null): string[] =>
      tree?.groups.find((g) => g.kind === "technologies")?.lines.map((l) => l.name ?? "") ?? [];
    const projTechNames = (tree: Opened | null): string[] =>
      tree?.groups.find((g) => g.kind === "projects")?.lines.flatMap((p) => p.under?.find((u) => u.kind === "technologies")?.lines.map((l) => l.name ?? "") ?? []) ?? [];

    readTwin(home, (db) => {
      const acmeTree = opened(db, ids.acme);
      const globexTree = opened(db, ids.globex);
      expect(techNames(acmeTree)).toEqual(["Erlang", "GDAL", "Rust"]);
      expect(projTechNames(acmeTree)).toEqual([]);
      expect(techNames(globexTree)).toEqual(["Zig"]);
      expect(projTechNames(globexTree)).toEqual([]);
      expect(techNames(opened(db, ids.acmeRole))).toEqual(["Rust"]);
      expect(techNames(opened(db, ids.orphanRole))).toEqual([]);
      expect(techNames(opened(db, ids.stay1))).toEqual([]);
      expect(techNames(opened(db, ids.stay2))).toEqual(["GDAL"]);
    });
  });

  it("keeps saidFreely parity when a mixed held+free tie suggestion carries to.from only on its free source", () => {
    const home = freshTwin();
    const secretDoc = addDocument(home, { name: "secret-cv.txt", text: "Cartographer at Larkspur Maps used PostGIS." }, AT);
    const freeDoc = addDocument(home, { name: "public-cv.txt", text: "Cartographer at Larkspur Maps (2018-01) used PostGIS." }, AT);

    const ids = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", ...yes }, on);
      const stay1 = upsertCareerNode({ kind: "role", identityKey: "cart-2012", name: "Cartographer", validFrom: "2012-09", ...yes }, on);
      const stay2 = upsertCareerNode({ kind: "role", identityKey: "cart-2018", name: "Cartographer", validFrom: "2018-01", ...yes }, on);
      for (const r of [stay1, stay2]) {
        const e = linkCareerNodes({ fromId: r.id, toId: emp.id, relation: "role_at", ...yes }, on);
        addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: `${freeDoc.link}#line=1`, passage: "Cartographer at Larkspur Maps" }, on);
      }

      const heldTie = { do: "tie", kind: "skill", name: "PostGIS", to: { kind: "role", name: "Cartographer", employer: "Larkspur Maps" } };
      const freeTie = { do: "tie", kind: "skill", name: "PostGIS", to: { kind: "role", name: "Cartographer", employer: "Larkspur Maps", from: "2018-01" } };
      const sources = [
        { source: `${secretDoc.link}#line=1`, passage: "Secret PostGIS note", place: null, change: heldTie },
        { source: `${freeDoc.link}#line=1`, passage: "Public 2018 PostGIS note", place: null, change: freeTie },
      ];
      db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, ?, ?, ?)").run(
        `${secretDoc.link}#line=1`,
        JSON.stringify(heldTie),
        "Secret PostGIS note",
        JSON.stringify(sources),
        "mixed-held-free-tie-1",
        NOW,
      );
      return { emp: emp.id, stay1: stay1.id, stay2: stay2.id };
    });

    holdPaper(home, secretDoc.id);

    readTwin(home, (db) => {
      const empTree = opened(db, ids.emp)!;
      const stay1Tree = opened(db, ids.stay1)!;
      const stay2Tree = opened(db, ids.stay2)!;

      expect(empTree.groups.find((g) => g.kind === "technologies")?.lines.map((l) => l.name)).toEqual(["PostGIS"]);
      expect(stay2Tree.groups.find((g) => g.kind === "technologies")?.lines.map((l) => l.name)).toEqual(["PostGIS"]);
      expect(stay1Tree.groups.find((g) => g.kind === "technologies")).toBeUndefined();
      expect(JSON.stringify(empTree)).not.toContain("Secret PostGIS");
      expect(JSON.stringify(stay2Tree)).not.toContain("Secret PostGIS");
    });
  });

  it("matches glued role names in waiting ties on role pages and glued role nodes on file", () => {
    const home = freshTwin();
    const doc = addDocument(home, { name: "linkedin.txt", text: "Cartographer at Larkspur Maps used QGIS; Surveyor at Larkspur Maps used GDAL." }, AT);

    const ids = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", ...yes }, on);
      const role = upsertCareerNode({ kind: "role", name: "Cartographer", validFrom: "2012-09", ...yes }, on);
      const gluedRole = upsertCareerNode({ kind: "role", name: "Surveyor at Larkspur Maps", validFrom: "2015-01", ...yes }, on);
      for (const r of [role, gluedRole]) {
        const e = linkCareerNodes({ fromId: r.id, toId: emp.id, relation: "role_at", ...yes }, on);
        addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Larkspur Maps" }, on);
      }
      // Glued role name in waiting tie -> must appear on both employer and role pages.
      putTie(db, `${doc.link}#line=1`, { kind: "skill", name: "QGIS", to: { kind: "role", name: "Cartographer at Larkspur Maps" } }, "Used QGIS");
      // Unwrapped tie targeting glued role node on file -> must match for Larkspur Maps and reject Globex.
      putTie(db, `${doc.link}#line=1`, { kind: "skill", name: "GDAL", to: { kind: "role", name: "Surveyor", employer: "Larkspur Maps" } }, "Used GDAL");
      putTie(db, `${doc.link}#line=1`, { kind: "skill", name: "WrongTool", to: { kind: "role", name: "Surveyor", employer: "Globex" } }, "Used WrongTool");
      return { emp: emp.id, role: role.id, gluedRole: gluedRole.id };
    });

    readTwin(home, (db) => {
      expect(opened(db, ids.emp)!.groups.find((g) => g.kind === "technologies")?.lines.map((l) => l.name)).toEqual(["GDAL", "QGIS"]);
      expect(opened(db, ids.role)!.groups.find((g) => g.kind === "technologies")?.lines.map((l) => l.name)).toEqual(["QGIS"]);
      expect(opened(db, ids.gluedRole)!.groups.find((g) => g.kind === "technologies")?.lines.map((l) => l.name)).toEqual(["GDAL"]);
    });
  });

  it("ignores withdrawn career_edges so they neither inflate held nor suppress live waiting ties", () => {
    const home = freshTwin();
    const freeDoc = addDocument(home, { name: "cv.txt", text: "Larkspur Maps used Rust." }, AT);
    const secretDoc = addDocument(home, { name: "secret.txt", text: "Larkspur Maps used SecretOld." }, AT);

    const empId = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", ...yes }, on);
      const secretSkill = upsertCareerNode({ kind: "skill", name: "SecretOld" }, on);
      const rustSkill = upsertCareerNode({ kind: "skill", name: "Rust", ...yes }, on);

      const eSecret = linkCareerNodes({ fromId: emp.id, toId: secretSkill.id, relation: "uses_skill" }, on);
      addCareerEvidence({ edgeId: eSecret.id }, { sourceKind: "document", source: `${secretDoc.link}#line=1`, passage: "SecretOld" }, on);
      db.prepare("UPDATE career_edges SET invalidated_at = ? WHERE id = ?").run(NOW, eSecret.id);

      const eRust = linkCareerNodes({ fromId: emp.id, toId: rustSkill.id, relation: "uses_skill", ...yes }, on);
      addCareerEvidence({ edgeId: eRust.id }, { sourceKind: "document", source: `${freeDoc.link}#line=1`, passage: "Rust" }, on);
      db.prepare("UPDATE career_edges SET invalidated_at = ? WHERE id = ?").run(NOW, eRust.id);

      putTie(db, `${freeDoc.link}#line=1`, { kind: "skill", name: "Rust", to: { kind: "employer", name: "Larkspur Maps" } }, "Larkspur Maps used Rust.");
      return emp.id;
    });

    holdPaper(home, secretDoc.id);

    const tree = readTwin(home, (db) => opened(db, empId))!;
    expect(tree.held).toBe(0);
    expect(tree.groups.find((g) => g.kind === "technologies")?.lines).toEqual([
      expect.objectContaining({ name: "Rust", state: "waits" }),
    ]);
  });

  it("never emits unanswerable conflict prints on confirmed lines, and reports answerable conflicts on employerless roles", () => {
    const home = freshTwin();
    const p1 = addDocument(home, { name: "cv1.txt", text: "Larkspur Maps; Cartographer; Freelance Cartographer 2018." }, AT);
    const p2 = addDocument(home, { name: "cv2.txt", text: "Larkspur Map Co; Freelance Cartographer 2019; denied role." }, AT);

    const ids = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", ...yes }, on);
      const confirmedRole = upsertCareerNode({ kind: "role", name: "Cartographer", validFrom: "2015", ...yes }, on);
      const unconfirmedRole = upsertCareerNode({ kind: "role", name: "Draughtsman", validFrom: "2016" }, on);
      const freelanceRole = upsertCareerNode({ kind: "role", name: "Freelance Cartographer", validFrom: "2018" }, on);

      linkCareerNodes({ fromId: confirmedRole.id, toId: emp.id, relation: "role_at", ...yes }, on);
      linkCareerNodes({ fromId: unconfirmedRole.id, toId: emp.id, relation: "role_at", ...yes }, on);
      addCareerEvidence({ nodeId: emp.id }, { sourceKind: "document", source: `${p1.link}#line=1`, passage: "Larkspur Maps" }, on);
      addCareerEvidence({ nodeId: confirmedRole.id }, { sourceKind: "document", source: `${p1.link}#line=1`, passage: "Cartographer" }, on);
      addCareerEvidence({ nodeId: unconfirmedRole.id }, { sourceKind: "document", source: `${p1.link}#line=1`, passage: "Draughtsman" }, on);
      addCareerEvidence({ nodeId: freelanceRole.id }, { sourceKind: "document", source: `${p1.link}#line=1`, passage: "Freelance Cartographer 2018" }, on);
      return { emp: emp.id, confirmedRole: confirmedRole.id, unconfirmedRole: unconfirmedRole.id, freelanceRole: freelanceRole.id };
    });

    // Repro A: confirmed employer Larkspur Maps + waiting "Larkspur Map Co" (no waiting item on Larkspur Maps itself).
    suggest(home, {
      source: `${p2.link}#line=1`,
      passage: "Larkspur Map Co",
      change: { do: "fact", kind: "employer", name: "Larkspur Map Co" },
    }, AT);
    // Repro B: confirmed role Cartographer + waiting denial (no waiting item on Cartographer).
    suggest(home, {
      source: `${p2.link}#line=1`,
      passage: "Not a Cartographer",
      change: { do: "evidence", kind: "role", name: "Cartographer", stance: "denies" },
    }, AT);
    // Positive check: unconfirmed role Draughtsman + waiting denial -> answerable conflict.
    suggest(home, {
      source: `${p2.link}#line=1`,
      passage: "Not a Draughtsman",
      change: { do: "evidence", kind: "role", name: "Draughtsman", stance: "denies" },
    }, AT);
    // Repro C: employerless role Freelance Cartographer (2018 on file + 2019 waiting suggestion).
    suggest(home, {
      source: `${p2.link}#line=1`,
      passage: "Freelance Cartographer 2019",
      change: { do: "fact", kind: "role", name: "Freelance Cartographer", from: "2019" },
    }, AT);

    const { empTree, confirmedRoleTree, freelanceTree, cardKeys } = readTwin(home, (db) => {
      const cards = careerCards(db, { limit: 20 }).cards;
      return {
        empTree: opened(db, ids.emp)!,
        confirmedRoleTree: opened(db, ids.confirmedRole)!,
        freelanceTree: opened(db, ids.freelanceRole)!,
        cardKeys: new Set(cards.flatMap((c) => c.lines.map((l) => l.key))),
      };
    });

    // Repro A & B: confirmed lines with no waiting items emit no unanswerable conflict.
    expect(empTree.fact.conflict).toBeUndefined();
    const roles = empTree.groups.find((g) => g.kind === "roles")!.lines;
    expect(roles.find((l) => l.name === "Cartographer")!.conflict).toBeUndefined();
    expect(confirmedRoleTree.fact.conflict).toBeUndefined();

    // Unconfirmed role conflict is present and answerable via careerCards / answerQuestion.
    const draughtsmanConflict = roles.find((l) => l.name === "Draughtsman")!.conflict;
    expect(draughtsmanConflict).toBeDefined();
    expect(cardKeys.has(draughtsmanConflict!.print)).toBe(true);

    // Repro C: employerless role gets its real dates conflict and answerQuestion accepts its print.
    const freelanceConflict = freelanceTree.fact.conflict;
    expect(freelanceConflict).toBeDefined();
    expect(freelanceConflict!.kind).toBe("dates");
    expect(cardKeys.has(freelanceConflict!.print)).toBe(true);
    const chosen = freelanceConflict!.choices.find((c) => c.label === "2018")!;
    const answered = answerQuestion(home, { print: freelanceConflict!.print, question: freelanceConflict!.question, choice: chosen.choice }, AT);
    expect(answered.state).toBe("answered");
  });

  it("deduplicates held counts for a held edge and held waiting tie on the same pair, and sorts raw written valid_from dates", () => {
    const home = freshTwin();
    const freeDoc = addDocument(home, { name: "cv.txt", text: "Larkspur Maps roles." }, AT);
    const secretDoc = addDocument(home, { name: "secret.txt", text: "Larkspur Maps used Zircon." }, AT);

    const empId = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", ...yes }, on);
      const earlyRole = upsertCareerNode({ kind: "role", name: "Junior Mapper", ...yes }, on);
      db.prepare("UPDATE career_nodes SET valid_from = ? WHERE id = ?").run("Sep 2011", earlyRole.id);
      const lateRole = upsertCareerNode({ kind: "role", name: "Lead Mapper", validFrom: "2016-03", ...yes }, on);
      const zircon = upsertCareerNode({ kind: "skill", name: "Zircon" }, on);

      for (const r of [earlyRole, lateRole]) {
        const e = linkCareerNodes({ fromId: r.id, toId: emp.id, relation: "role_at", ...yes }, on);
        addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: `${freeDoc.link}#line=1`, passage: r.name }, on);
      }
      const eZircon = linkCareerNodes({ fromId: emp.id, toId: zircon.id, relation: "uses_skill" }, on);
      addCareerEvidence({ edgeId: eZircon.id }, { sourceKind: "document", source: `${secretDoc.link}#line=1`, passage: "Larkspur Maps used Zircon." }, on);
      putTie(db, `${secretDoc.link}#line=1`, { kind: "skill", name: "Zircon", to: { kind: "employer", name: "Larkspur Maps" } }, "Larkspur Maps used Zircon.");
      return emp.id;
    });

    holdPaper(home, secretDoc.id);

    const tree = readTwin(home, (db) => opened(db, empId))!;
    expect(tree.held).toBe(1);
    expect(tree.groups.find((g) => g.kind === "roles")!.lines.map((l) => l.name)).toEqual(["Junior Mapper", "Lead Mapper"]);
  });

  it("answers within 0.5 s CPU time on 14 projects, 11 sources, 400 ties at one employer, and 30,000 waiting suggestions", () => {
    const home = freshTwin("perf");
    const docLinks: string[] = [];
    for (let s = 1; s <= 11; s += 1) {
      const text = `Source ${s} describes Northwind Press, projects, tools, clients, and long-running work across distinct topics ${s * 97}.`;
      docLinks.push(addDocument(home, { name: `source-${s}.txt`, text }, AT).link);
    }

    const empId = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      const emp = upsertCareerNode({ kind: "employer", name: "Northwind Press", validFrom: "2010", validTo: "2024", ...yes }, on);
      const projects: number[] = [];
      for (let p = 1; p <= 14; p += 1) {
        const proj = upsertCareerNode({ kind: "project", name: `Project ${p}`, validFrom: String(2010 + (p % 10)), validTo: String(2011 + (p % 10)), ...yes }, on);
        const edge = linkCareerNodes({ fromId: proj.id, toId: emp.id, relation: "part_of", ...yes }, on);
        addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${docLinks[p % 11]}#line=1`, passage: `Project ${p} at Northwind Press` }, on);
        projects.push(proj.id);
      }

      // 400 ties at Northwind Press: 360 stored edges across projects & employer + 40 waiting ties.
      const skills: number[] = [];
      for (let k = 1; k <= 400; k += 1) {
        skills.push(upsertCareerNode({ kind: "skill", name: `Tool ${k}`, ...yes }, on).id);
      }
      for (let k = 0; k < 360; k += 1) {
        const targetId = k < 280 ? projects[k % 14]! : emp.id;
        const edge = linkCareerNodes({ fromId: targetId, toId: skills[k]!, relation: "uses_skill", ...yes }, on);
        addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source: `${docLinks[k % 11]}#line=1`, passage: `Used Tool ${k + 1}` }, on);
      }
      const insertSug = db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, '[]', ?, ?)");
      for (let k = 360; k < 400; k += 1) {
        const target = k < 380
          ? { kind: "project", name: `Project ${(k % 14) + 1}`, employer: "Northwind Press" }
          : { kind: "employer", name: "Northwind Press" };
        insertSug.run(
          `${docLinks[k % 11]}#line=1`,
          JSON.stringify({ do: "tie", kind: "skill", name: `Tool ${k + 1}`, to: target }),
          `Used Tool ${k + 1}`,
          `perf-emp-tie-${k}`,
          NOW,
        );
      }

      // 30,000 waiting suggestions across other employers/skills (mix of facts and ties).
      for (let i = 0; i < 30_000; i += 1) {
        const what =
          i % 3 === 0
            ? JSON.stringify({ do: "tie", kind: "skill", name: `OtherTool ${i % 500}`, to: { kind: "employer", name: `OtherFirm ${i % 200}` } })
            : JSON.stringify({ do: "fact", kind: "role", name: `OtherRole ${i % 100}`, employer: `OtherFirm ${i % 200}`, from: "2018", to: "2020" });
        insertSug.run(`${docLinks[i % 11]}#line=1`, what, `Line ${i}`, `perf-wait-${i}`, NOW);
      }
      return emp.id;
    });

    const db = openTwin(home);
    try {
      // Warm page cache & source family cache once, as a live window would have it.
      const warm = opened(db, empId)!;
      expect(warm.groups.find((g) => g.kind === "projects")!.lines).toHaveLength(14);
      expect(warm.numbered).toHaveLength(11);

      let best = { ms: Infinity, wallMs: Infinity, value: null as Opened | null };
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const cpu = process.threadCpuUsage();
        const startedAt = performance.now();
        const value = opened(db, empId);
        const used = process.threadCpuUsage(cpu);
        const ms = (used.user + used.system) / 1000;
        if (ms < best.ms) best = { ms, wallMs: performance.now() - startedAt, value };
      }

      console.log(`rt-78 perf: opened() took ${best.ms.toFixed(1)} ms CPU (${best.wallMs.toFixed(1)} ms wall) on 14 projects, 11 sources, 400 ties, 30,000 waiting`);
      expect(best.ms, `opened() took ${best.ms.toFixed(1)} ms CPU (${best.wallMs.toFixed(1)} ms wall)`).toBeLessThan(500);
      expect(best.value).not.toBeNull();
    } finally {
      db.close();
    }
  }, 60_000);
});

/** A small made-up twin in few words: pieces by name, ties between them, and the papers that say so. */
type Piece = { kind: CareerNodeKind; from?: string; to?: string; summary?: string; attributes?: Record<string, string>; proof?: Array<[source: string, passage: string]> };
type Tied = [from: string, to: string, relation: CareerEdgeRelation, ...sources: string[]];
function made(pieces: Record<string, Piece>, ties: Tied[]): { home: string; ids: Record<string, number>; edges: number[]; look: (name: string) => Opened } {
  const home = freshTwin(`made-${fs.readdirSync(dir).length}`);
  const ids: Record<string, number> = {}, edges: number[] = [];
  write(home, (db) => {
    const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
    for (const [name, { kind, from, to, summary, attributes, proof }] of Object.entries(pieces)) {
      ids[name] = upsertCareerNode({ kind, name, validFrom: from ?? null, validTo: to ?? null, summary: summary ?? null, ...(attributes ? { attributes } : {}), ...yes }, on).id;
      for (const [source, passage] of proof ?? []) addCareerEvidence({ nodeId: ids[name]! }, { sourceKind: "document", source, passage }, on);
    }
    for (const [from, to, relation, ...sources] of ties) {
      const edge = linkCareerNodes({ fromId: ids[from]!, toId: ids[to]!, relation, ...yes }, on);
      edges.push(edge.id);
      for (const source of sources) addCareerEvidence({ edgeId: edge.id }, { sourceKind: "document", source, passage: `${from}, ${to}` }, on);
    }
  });
  return { home, ids, edges, look: (name) => readTwin(home, (db) => opened(db, ids[name]!))! };
}
const linesOf = (tree: Opened, kind: GroupKind): OpenedLine[] => tree.groups.find((g) => g.kind === kind)?.lines ?? [];
const underOf = (line: OpenedLine, kind: GroupKind): OpenedLine[] => line.under?.find((g) => g.kind === kind)?.lines ?? [];
const brief = (lines: readonly OpenedLine[]) => lines.map((l) => [l.name, l.from, l.to, l.state]);
const addTalks = (home: string, talks: Array<{ title: string; date: string; turns: Array<[own: 0 | 1, text: string]>; held?: boolean }>): number[] =>
  write(home, (db) =>
    talks.map(({ title, date, turns, held }, index) => {
      const id = Number(
        db
          .prepare("INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at) VALUES ('circleback', ?, ?, ?, '[]', ?, '{}', ?, ?, ?)")
          .run(`t${index}-${title}`, date, title, title, `${index}-${title}`, NOW, NOW).lastInsertRowid,
      );
      turns.forEach(([own, text], seq) => db.prepare("INSERT INTO passages (recording_id, seq, speaker, text, own) VALUES (?, ?, ?, ?, ?)").run(id, seq + 1, own ? "Wren Talbot" : "Ilse Marrow", text, own));
      if (held) db.prepare("INSERT INTO held_recordings (recording_id, reason) VALUES (?, 'others speak in it')").run(id);
      return id;
    }),
  );

/** Orderbase at a press by its own tie, and in a project at a second job. */
const orderbase = () =>
  made(
    {
      "Corrigan & Vale Print": { kind: "employer", from: "2009", to: "2012" },
      "Larkspur Maps": { kind: "employer" },
      "Map developer": { kind: "role", from: "2012-09", to: "2018-02" },
      "Print orders": { kind: "project", from: "2016", to: "2017" },
      "Tansy & Rook": { kind: "client" },
      "Half the turnaround": { kind: "outcome" },
      Orderbase: { kind: "skill", proof: [["resume.txt", "Skills: Orderbase"]] },
      Fennelscript: { kind: "skill" },
      "Press tools": { kind: "skill" },
      "Map Guild Certificate": { kind: "certification", from: "2014", attributes: { issuer: "Map Guild", credentialId: "MG-77" }, proof: [["certificate.txt", "Map Guild Certificate, number MG-77, by Map Guild"]] },
    },
    [
      ["Corrigan & Vale Print", "Orderbase", "uses_skill", "resume.txt"],
      ["Map developer", "Larkspur Maps", "role_at"],
      ["Print orders", "Larkspur Maps", "part_of", "notes.txt"],
      ["Print orders", "Tansy & Rook", "part_of", "notes.txt"],
      ["Print orders", "Orderbase", "uses_skill", "notes.txt"],
      ["Print orders", "Fennelscript", "uses_skill"],
      ["Print orders", "Half the turnaround", "achieved"],
      ["Orderbase", "Map Guild Certificate", "evidenced_by"],
    ],
  );

describe("opened from the other end (rt-81)", () => {
  it("lists a technology once per stay, oldest first, each with its years, and its certificate after them", () => {
    const { look, ids } = orderbase();
    const tree = look("Orderbase");
    expect(tree.groups.map((g) => g.kind)).toEqual(["employers", "certificates"]);
    const [corrigan, larkspur, ...rest] = linesOf(tree, "employers");
    expect(rest).toEqual([]);
    expect(corrigan).toMatchObject({ name: "Corrigan & Vale Print", from: "2009", to: "2012", state: "yes", sources: [1] });
    expect(corrigan!.under).toBeUndefined();
    // The project's own years, not those of the whole stay.
    expect(larkspur).toMatchObject({ name: "Larkspur Maps", link: `sosia:fact/${ids["Larkspur Maps"]}`, from: "2016", to: "2017", state: "yes", sources: [] });
    const [project] = underOf(larkspur!, "projects");
    expect(project).toMatchObject({ name: "Print orders", from: "2016", to: "2017", sources: [2] });
    expect(underOf(project!, "clients").map((l) => l.name)).toEqual(["Tansy & Rook"]);
    expect(underOf(project!, "results").map((l) => l.name)).toEqual(["Half the turnaround"]);
    // Other technologies of the project are on the project's page.
    expect(underOf(project!, "technologies")).toEqual([]);
    expect(tree.numbered.map((p) => p.link)).toHaveLength(2 + 1);
    expect(tree.held).toBe(0);
  });

  it("keeps one line for a stay that is named by its employer and by a project there", () => {
    const { look } = made(
      { "Larkspur Maps": { kind: "employer", from: "2012", to: "2018" }, "Print orders": { kind: "project", from: "2016", to: "2017" }, Orderbase: { kind: "skill" } },
      [["Larkspur Maps", "Orderbase", "uses_skill", "a.txt"], ["Print orders", "Larkspur Maps", "part_of"], ["Print orders", "Orderbase", "uses_skill", "b.txt"]],
    );
    const lines = linesOf(look("Orderbase"), "employers");
    expect(brief(lines)).toEqual([["Larkspur Maps", "2012", "2018", "yes"]]);
    expect(underOf(lines[0]!, "projects").map((l) => l.name)).toEqual(["Print orders"]);
  });

  it("keeps two stays at one employer apart, and says no stay where nothing on file says which", () => {
    const { look } = made(
      {
        "Larkspur Maps": { kind: "employer" },
        Draughtsperson: { kind: "role", from: "2003", to: "2006" },
        "Map lead": { kind: "role", from: "2012", to: "2018" },
        "First atlas": { kind: "project", from: "2004", to: "2005" },
        Orderbase: { kind: "skill" },
        Fennelscript: { kind: "skill" },
      },
      [
        ["Draughtsperson", "Larkspur Maps", "role_at"],
        ["Map lead", "Larkspur Maps", "role_at"],
        ["First atlas", "Larkspur Maps", "part_of"],
        ["First atlas", "Orderbase", "uses_skill"],
        ["Map lead", "Orderbase", "uses_skill"],
        ["Larkspur Maps", "Fennelscript", "uses_skill"],
      ],
    );
    const stays = linesOf(look("Orderbase"), "employers");
    expect(brief(stays)).toEqual([["Larkspur Maps", "2004", "2005", "yes"], ["Larkspur Maps", "2012", "2018", "yes"]]);
    expect(underOf(stays[1]!, "roles").map((l) => l.name)).toEqual(["Map lead"]);
    expect(stays.some((line) => line.noStay)).toBe(false);
    expect(brief(linesOf(look("Fennelscript"), "employers"))).toEqual([["Larkspur Maps", null, null, "yes"]]);
    expect(linesOf(look("Fennelscript"), "employers")[0]!.noStay).toBe(true);
  });

  it("lists a place that waits with its suggestion, and gives a stay that counts no date from it", () => {
    const { home, look } = orderbase();
    write(home, (db) => {
      upsertCareerNode({ kind: "employer", name: "Harrow & Finch", validFrom: "2020", validTo: "2021", confirmationState: "owner_confirmed" }, { db, now: NOW });
      upsertCareerNode({ kind: "employer", name: "Gull Atlas", confirmationState: "owner_confirmed" }, { db, now: NOW });
      putTie(db, "note.txt", { kind: "skill", name: "Orderbase", to: { kind: "employer", name: "Harrow & Finch" } });
      putTie(db, "note.txt", { kind: "skill", name: "Orderbase", to: { kind: "employer", name: "Corrigan & Vale Print" } });
    });
    const lines = linesOf(look("Orderbase"), "employers");
    expect(brief(lines)).toEqual([
      ["Corrigan & Vale Print", "2009", "2012", "yes"],
      ["Larkspur Maps", "2016", "2017", "yes"],
      ["Harrow & Finch", "2020", "2021", "waits"],
    ]);
    expect(lines[2]!.suggestion).toMatch(/^s\d+$/);
    expect(lines[0]!.suggestion).toBeUndefined();
  });

  it("shows a project's employer, client, technologies and result", () => {
    const { look } = orderbase();
    const tree = look("Print orders");
    expect(tree.groups.map((g) => [g.kind, g.lines.map((l) => l.name)])).toEqual([
      ["employers", ["Larkspur Maps"]],
      ["clients", ["Tansy & Rook"]],
      ["technologies", ["Fennelscript", "Orderbase"]],
      ["results", ["Half the turnaround"]],
    ]);
    // The years in the head are the project's. The employer's line says none that are not.
    expect(linesOf(tree, "employers")[0]).toMatchObject({ from: null, to: null, sources: [1] });
  });

  it("shows a client's projects with where they were, what they used and what came of them", () => {
    const { look } = orderbase();
    const tree = look("Tansy & Rook");
    expect(tree.groups.map((g) => g.kind)).toEqual(["employers", "projects"]);
    expect(linesOf(tree, "employers").map((l) => l.name)).toEqual(["Larkspur Maps"]);
    const [project] = linesOf(tree, "projects");
    expect(project).toMatchObject({ name: "Print orders", ats: ["Larkspur Maps"], from: "2016", to: "2017" });
    expect(underOf(project!, "technologies").map((l) => l.name)).toEqual(["Fennelscript", "Orderbase"]);
    expect(underOf(project!, "results").map((l) => l.name)).toEqual(["Half the turnaround"]);
  });

  it("shows what a certificate says and for what, its own paper first", () => {
    const { look } = orderbase();
    const tree = look("Map Guild Certificate");
    expect(tree.groups.map((g) => [g.kind, g.lines.map((l) => l.name)])).toEqual([["technologies", ["Orderbase"]]]);
    expect(tree.head.certificate).toMatchObject({ issuer: "Map Guild", credentialId: "MG-77", seen: { issuer: "there", number: "there" } });
    expect(tree.numbered[0]).toMatchObject({ n: 1, passage: "Map Guild Certificate, number MG-77, by Map Guild" });
  });

  it("gives every other kind its ties by the kind of the other end", () => {
    const { look, ids } = made(
      {
        "Drew two atlases": { kind: "milestone" },
        "Larkspur Maps": { kind: "employer", from: "2012", to: "2018" },
        "Press night": { kind: "coursework" },
        Lettering: { kind: "skill" },
        "Type school": { kind: "education" },
      },
      [["Drew two atlases", "Larkspur Maps", "part_of", "a.txt"], ["Drew two atlases", "Lettering", "evidenced_by"], ["Press night", "Drew two atlases", "related_to"], ["Lettering", "Type school", "learned_in"]],
    );
    const tree = look("Drew two atlases");
    expect(tree.groups.map((g) => [g.kind, g.lines.map((l) => [l.name, l.sameName])])).toEqual([
      ["employers", [["Larkspur Maps", undefined]]],
      ["technologies", [["Lettering", undefined]]],
      ["others", [["Press night", "coursework"]]],
    ]);
    expect(linesOf(look("Lettering"), "others").map((l) => [l.name, l.link, l.sameName])).toEqual(
      [["Drew two atlases", `sosia:fact/${ids["Drew two atlases"]}`, "milestone"], ["Type school", `sosia:fact/${ids["Type school"]}`, "education"]],
    );
  });

  it("only counts a held place, and lets no name, date or giver of it out, also not through a talk", () => {
    const { home, look, ids } = made(
      {
        "Gull Atlas": { kind: "employer", from: "2001", to: "2002" },
        "Secret survey": { kind: "project", from: "1999", to: "2000" },
        "Quiet client": { kind: "client" },
        Orderbase: { kind: "skill" },
        "Map Guild Certificate": { kind: "certification", attributes: { issuer: "Quiet Guild", credentialId: "QG-9" } },
      },
      [["Gull Atlas", "Orderbase", "uses_skill", "a.txt"], ["Secret survey", "Gull Atlas", "part_of"], ["Secret survey", "Quiet client", "part_of"], ["Orderbase", "Map Guild Certificate", "evidenced_by", "b.txt"]],
    );
    const paper = addDocument(home, { name: "quiet-paper.txt", text: "Secret survey for Quiet client with Orderbase, Quiet Guild QG-9" }, AT);
    write(home, (db) => {
      const on = { db, now: NOW };
      const edge = linkCareerNodes({ fromId: ids["Secret survey"]!, toId: ids["Orderbase"]!, relation: "uses_skill" }, on);
      const proof = { sourceKind: "document" as const, source: `${paper.link}#line=1`, passage: "Secret survey for Quiet client with Orderbase, Quiet Guild QG-9" };
      for (const target of [{ edgeId: edge.id }, { nodeId: ids["Secret survey"]! }, { nodeId: ids["Map Guild Certificate"]! }, { nodeId: ids["Quiet client"]! }]) addCareerEvidence(target, proof, on);
      addCareerEvidence({ nodeId: ids["Map Guild Certificate"]! }, { sourceKind: "document", source: "b.txt", passage: "Map Guild Certificate" }, on);
      db.prepare("UPDATE career_nodes SET confirmation_state = 'inferred' WHERE id IN (?, ?, ?)").run(ids["Secret survey"]!, ids["Quiet client"]!, ids["Map Guild Certificate"]!);
    });
    addTalks(home, [
      { title: "Open talk", date: "2024-03-01T09:00:00Z", turns: [[1, "We moved it to Orderbase."]] },
      { title: "Hush talk", date: "2023-03-01T09:00:00Z", turns: [[1, "Orderbase, but keep it quiet."]], held: true },
    ]);
    holdPaper(home, paper.id);

    const tree = look("Orderbase");
    expect(tree.held).toBe(2);
    expect(brief(linesOf(tree, "employers"))).toEqual([["Gull Atlas", "2001", "2002", "yes"]]);
    expect(linesOf(tree, "talks").map((l) => l.name)).toEqual(["Open talk"]);
    const certificate = look("Map Guild Certificate");
    expect(certificate.head.certificate).toMatchObject({ issuer: null, credentialId: null, seen: { issuer: "not_shown", number: "not_shown" } });
    for (const page of [tree, certificate, look("Gull Atlas")]) expect(JSON.stringify(page)).not.toMatch(/Secret|Quiet|QG-9|Hush|1999|2023/);

    releasePaper(home, paper.id);
    expect(linesOf(look("Orderbase"), "employers").flatMap((l) => underOf(l, "projects")).map((l) => l.name)).toEqual(["Secret survey"]);
    expect(look("Map Guild Certificate").head.certificate).toMatchObject({ issuer: "Quiet Guild", credentialId: "QG-9", seen: { issuer: "there", number: "there" } });
  });

  const BUILT = "Built the order desk that prints labels for forty shops.";

  it("says what was built on a project's page and on its line under a job and a technology, and nothing where the twin has none", () => {
    const { look } = made(
      { "Larkspur Maps": { kind: "employer", from: "2012", to: "2018" }, "Order desk": { kind: "project", summary: `${BUILT}\nThen the shelf labels.` }, "Shelf labels": { kind: "project" }, Orderbase: { kind: "skill", summary: "The ordering tool of the press." }, "Half the turnaround": { kind: "outcome", summary: "From four days to two." } },
      [["Order desk", "Larkspur Maps", "part_of"], ["Shelf labels", "Larkspur Maps", "part_of"], ["Order desk", "Orderbase", "uses_skill"], ["Order desk", "Half the turnaround", "achieved"]],
    );
    expect(look("Order desk").fact.summary).toBe(`${BUILT}\nThen the shelf labels.`);
    const none = look("Shelf labels").fact;
    expect("summary" in none || "summaryHeld" in none).toBe(false);
    expect(look("Orderbase").fact.summary).toBe("The ordering tool of the press.");
    expect(look("Half the turnaround").fact.summary).toBe("From four days to two.");
    // A line has its first line only.
    expect(linesOf(look("Larkspur Maps"), "projects").map((l) => [l.name, l.summary])).toEqual([["Order desk", BUILT], ["Shelf labels", undefined]]);
    expect(underOf(linesOf(look("Orderbase"), "employers")[0]!, "projects")[0]!.summary).toBe(BUILT);
  });

  describe("a summary with a held paper", () => {
    /** Two papers name one project; each `says` is what that paper was read to say of it. The second is held. */
    const two = (open: string | undefined, held: string | undefined, edit?: string, saw = false) => {
      const { home, ids, look } = made({ "Larkspur Maps": { kind: "employer" } }, []);
      const papers = ["open-notes.txt", "quiet-paper.txt"].map((name, i) => addDocument(home, { name, text: `Order desk, paper ${i + 1}` }, AT));
      const change = { do: "fact" as const, kind: "project" as const, name: "Order desk" };
      [open, held].forEach((summary, i) => suggest(home, { source: `${papers[i]!.link}#line=1`, change: { ...change, ...(summary ? { summary } : {}) }, passage: `Order desk, paper ${i + 1}` }, AT));
      // The first yes writes the fact, so the paper that gives a summary comes first.
      const waiting = readTwin(home, (db) => db.prepare("SELECT id FROM suggestions WHERE state = 'waiting' ORDER BY instr(what, '\"summary\"') = 0, id DESC").all() as Array<{ id: number }>);
      const said = decide(home, { yes: waiting.map(({ id }) => ({ id, ...(edit ? { change: { ...change, summary: edit } } : {}) })), now: NOW }).yes;
      ids["Order desk"] = Number(said[0]!.link.slice("sosia:fact/".length));
      // A yes that did not have it before it, as when the paper was held by then.
      if (!saw) write(home, (db) => void db.prepare("UPDATE career_nodes SET attributes = json_set(attributes, '$.ownerSaw', json('[]')) WHERE id = ?").run(ids["Order desk"]!));
      holdPaper(home, papers[1]!.id);
      return { home, held: papers[1]!.id, page: () => look("Order desk") };
    };

    it("is not shown when only the held paper gave it, in no part of any answer, and comes back with the paper", () => {
      const { home, held, page } = two(undefined, BUILT);
      expect(page().fact.summaryHeld).toBe(true);
      expect(JSON.stringify(page())).not.toMatch(/prints labels/);
      releasePaper(home, held);
      expect(page().fact).toMatchObject({ summary: BUILT });
      expect("summaryHeld" in page().fact).toBe(false);
    });

    it("is shown when an open paper gave it too, or the held one gave none", () => {
      expect(two(BUILT, BUILT).page().fact.summary).toBe(BUILT);
      expect(two(BUILT, undefined).page().fact.summary).toBe(BUILT);
    });

    it("is shown when it stood on the card the owner said yes to, though only the held paper gave it", () => {
      expect(two(undefined, BUILT, undefined, true).page().fact.summary).toBe(BUILT);
    });

    it("is shown when it is in the owner's own words", () => {
      expect(two(undefined, "A quiet desk.", "My own desk for forty shops.").page().fact.summary).toBe("My own desk for forty shops.");
    });

    it("is not taken for the owner's words when the sources of the yes did not keep their own", () => {
      const { home, page } = two(undefined, "A quiet desk.", "A desk nobody can place.");
      expect(page().fact.summary).toBe("A desk nobody can place.");
      write(home, (db) => {
        for (const { id, source } of db.prepare("SELECT id, from_source AS source FROM suggestions WHERE state = 'yes'").all() as Array<{ id: number; source: string }>)
          db.prepare("UPDATE suggestions SET sources = ? WHERE id = ?").run(JSON.stringify([{ source }, { source: "another.txt" }]), id);
      });
      expect(page().fact.summaryHeld).toBe(true);
      expect(JSON.stringify(page())).not.toMatch(/nobody can place/);
    });

    it("is not shown when nothing on file tells who gave it, and its line on another page is silent too", () => {
      const { home, look, ids } = made({ "Larkspur Maps": { kind: "employer" }, "Order desk": { kind: "project", summary: BUILT, proof: [["notes.txt", "Order desk"]] } }, [["Order desk", "Larkspur Maps", "part_of"]]);
      const paper = addDocument(home, { name: "quiet-paper.txt", text: "Order desk" }, AT);
      write(home, (db) => {
        db.prepare("UPDATE career_nodes SET confirmation_state = 'inferred' WHERE id = ?").run(ids["Order desk"]!);
        addCareerEvidence({ nodeId: ids["Order desk"]! }, { sourceKind: "document", source: `${paper.link}#line=1`, passage: "Order desk" }, { db, now: NOW });
      });
      expect(look("Order desk").fact.summary).toBe(BUILT);
      holdPaper(home, paper.id);
      expect(look("Order desk").fact.summaryHeld).toBe(true);
      expect(JSON.stringify([look("Order desk"), look("Larkspur Maps")])).not.toMatch(/prints labels/);
    });
  });

  it("gives a certificate's years and giver by one rule: its own page, a technology's page and a job's", () => {
    const { home, look, ids } = made(
      { "Larkspur Maps": { kind: "employer" }, Glazing: { kind: "skill" }, "Glaze Certificate": { kind: "certification", from: "2003-03", to: "2004", attributes: { issuer: "Kiln Guild", credentialId: "KG-5" }, proof: [["list.txt", "Glaze Certificate"], ["talk.txt", "Glaze Certificate was not given by Kiln Guild"]] } },
      [["Glazing", "Glaze Certificate", "evidenced_by", "list.txt"], ["Glaze Certificate", "Larkspur Maps", "part_of"]],
    );
    const line = (name: string) => brief(linesOf(look(name), "certificates"))[0];
    expect(line("Glazing")).toEqual(["Glaze Certificate", "2003-03", "2004", "yes"]);
    const paper = addDocument(home, { name: "quiet-paper.txt", text: "Glaze Certificate by Kiln Guild, KG-5, March 2003 until 2004" }, AT);
    write(home, (db) => {
      db.prepare("UPDATE career_nodes SET confirmation_state = 'inferred' WHERE id = ?").run(ids["Glaze Certificate"]!);
      addCareerEvidence({ nodeId: ids["Glaze Certificate"]! }, { sourceKind: "document", source: `${paper.link}#line=1`, passage: "Glaze Certificate by Kiln Guild, KG-5, March 2003 until 2004" }, { db, now: NOW });
    });
    holdPaper(home, paper.id);

    const own = look("Glaze Certificate");
    expect(own.fact).toMatchObject({ from: null, to: null });
    expect(own.head.certificate).toMatchObject({ issuer: null, credentialId: null, seen: { issuer: "not_shown", number: "not_shown" } });
    expect(own.head.presence).toMatchObject({ start: "not_shown", end: "not_shown" });
    for (const name of ["Glazing", "Larkspur Maps"]) expect(line(name)).toEqual(["Glaze Certificate", null, null, "yes"]);
    expect(JSON.stringify([own, look("Glazing"), look("Larkspur Maps")])).not.toMatch(/2003|2004|KG-5/);
    // Its giver stands only in the open words that say who did not give it.
    expect(own.numbered.map((one) => one.passage).filter((passage) => passage.includes("Kiln Guild"))).toEqual(["Glaze Certificate was not given by Kiln Guild"]);
    // Record's row of it, and of the technology, by the same rule.
    const rows = readTwin(home, (db) => ["Glaze Certificate", "Glazing"].map((name) => listFacts(db, { one: ids[name]! }).items[0]!));
    expect(rows[0]).toMatchObject({ issuer: null, from: null, to: null, certificateSeen: { issuer: "not_shown", number: "not_shown" } });
    expect(JSON.stringify(rows)).not.toMatch(/2003|2004|KG-5|Kiln Guild/);
  });

  it("gives a source that says no its own number, also when the same paper says yes to something else, and keeps a held one back", () => {
    const { home, look, ids, edges } = orderbase();
    const held = addDocument(home, { name: "quiet-no.txt", text: "Orderbase was never used at the press" }, AT);
    write(home, (db) => {
      const no = (target: { nodeId: number } | { edgeId: number }, source: string, passage: string) => addCareerEvidence(target, { sourceKind: "document", source, passage, stance: "denies" }, { db, now: NOW });
      no({ edgeId: edges[0]! }, "notes.txt", "The press never had Orderbase");
      no({ edgeId: edges[0]! }, `${held.link}#line=1`, "Orderbase was never used at the press");
      addCareerEvidence({ nodeId: ids["Print orders"]! }, { sourceKind: "document", source: "notes.txt", passage: "Print orders" }, { db, now: NOW });
      no({ nodeId: ids["Print orders"]! }, "letter.txt", "Print orders was not theirs");
    });
    holdPaper(home, held.id);
    const tree = look("Orderbase");
    const [corrigan, larkspur] = linesOf(tree, "employers");
    const against = tree.numbered.filter((one) => one.against);
    expect(against.map((one) => one.passage)).toEqual(["The press never had Orderbase"]);
    expect(corrigan!.sources).toContain(against[0]!.n);
    // The same paper, where it says yes, is another number without the cross.
    const yes = tree.numbered.find((one) => one.passage === "Print orders, Orderbase");
    expect(underOf(larkspur!, "projects")[0]!.sources).toEqual([yes!.n]);
    expect(yes!.against).toBeUndefined();
    expect(JSON.stringify(tree)).not.toMatch(/quiet-no|never used at the press/);
    expect(look("Print orders").numbered.filter((one) => one.against).map((one) => one.passage)).toEqual(["Print orders was not theirs"]);
  });

  it("does not show a place the owner said no to, nor its waiting tie again", () => {
    const { home, look, edges } = orderbase();
    write(home, (db) => {
      db.prepare("DELETE FROM career_evidence WHERE target = ?").run(`edge:${edges[0]!}`);
      addCareerEvidence({ edgeId: edges[0]! }, { sourceKind: "document", source: "b.txt", passage: "Never used Orderbase there", stance: "denies" }, { db, now: NOW });
      putTie(db, "note.txt", { kind: "skill", name: "Orderbase", to: { kind: "employer", name: "Corrigan & Vale Print" } });
    });
    const tree = look("Orderbase");
    expect(linesOf(tree, "employers").map((l) => l.name)).toEqual(["Larkspur Maps"]);
    expect(tree.held).toBe(0);
  });

  it("says that a role's years are not shown where a held second employer keeps them back, for the technology used there too", () => {
    const { home, look, ids } = made(
      {
        "Larkspur Maps": { kind: "employer" },
        "Quiet Atlas": { kind: "employer" },
        "Map developer": { kind: "role", attributes: { start: "May 2012", end: "June 2018" } },
        "Map keeper": { kind: "role" },
        Orderbase: { kind: "skill" },
        Fennelscript: { kind: "skill" },
      },
      [["Map developer", "Larkspur Maps", "role_at"], ["Map developer", "Orderbase", "uses_skill"], ["Map keeper", "Larkspur Maps", "role_at"], ["Map keeper", "Fennelscript", "uses_skill"]],
    );
    expect(look("Map developer").fact).toMatchObject({ from: "2012-05", to: "2018-06" });
    const paper = addDocument(home, { name: "quiet.txt", text: "Map developer at Quiet Atlas" }, AT);
    write(home, (db) => {
      const on = { db, now: NOW };
      linkCareerNodes({ fromId: ids["Map developer"]!, toId: ids["Quiet Atlas"]!, relation: "role_at", confirmationState: "owner_confirmed" }, on);
      addCareerEvidence({ nodeId: ids["Quiet Atlas"]! }, { sourceKind: "document", source: `${paper.link}#line=1`, passage: "Map developer at Quiet Atlas" }, on);
      db.prepare("UPDATE career_nodes SET confirmation_state = 'inferred' WHERE id = ?").run(ids["Quiet Atlas"]!);
    });
    // Two employers that are both shown: nothing on file says of which the years are.
    expect(look("Map developer")).toMatchObject({ fact: { from: null, to: null }, head: { presence: { start: "none", end: "none" } } });
    holdPaper(home, paper.id);
    for (const name of ["Map developer", "Orderbase", "Larkspur Maps"]) {
      const page = look(name);
      expect([name, page.head.presence.start, page.head.presence.end]).toEqual([name, "not_shown", "not_shown"]);
      expect(JSON.stringify(page)).not.toMatch(/Quiet/);
    }
    // A role that has no date at all has none to hold back.
    for (const name of ["Map keeper", "Fennelscript"]) expect(look(name).head.presence.start).toBe("none");
  });

  it("names the talks that name a technology, newest first, 50 at most, and counts the held ones", () => {
    const { home, look, ids } = orderbase();
    const talks = Array.from({ length: 13 }, (_, i) => ({
      title: `Talk ${i + 1}`,
      date: `2024-01-${String(i + 1).padStart(2, "0")}T09:00:00Z`,
      turns: [[0, "Do you know Orderbase?"], [1, i % 2 ? "Yes, orderbase." : "I used Orderbase, Orderbase!"]] as Array<[0 | 1, string]>,
      held: i < 2,
    }));
    const made = addTalks(home, [
      ...talks,
      { title: "Only a guest said it", date: "2024-02-01T09:00:00Z", turns: [[0, "Orderbase is fine."], [1, "Is it?"]] },
      { title: "Another word", date: "2024-02-02T09:00:00Z", turns: [[1, "We kept an Orderbaseline."]] },
    ]);
    const tree = look("Orderbase");
    const listed = linesOf(tree, "talks");
    expect(listed).toHaveLength(11);
    expect(listed[0]).toEqual({ name: "Talk 13", link: `sosia:recording/${made[12]}#turn=2`, state: "waits", takenIn: false, from: "2024-01-13", to: null, sources: [] });
    expect(tree.held).toBe(2);
    expect(tree.groups.at(-1)!.kind).toBe("talks");
    // Talking about it is not using it.
    expect(linesOf(tree, "employers")).toHaveLength(2);
    // Talks are about a technology only: the page of a project has none.
    expect(linesOf(look("Print orders"), "talks")).toEqual([]);

    addTalks(home, Array.from({ length: 45 }, (_, i) => ({ title: `More ${i}`, date: "2025-05-05T09:00:00Z", turns: [[1, "Orderbase"]] as Array<[0 | 1, string]> })));
    expect(linesOf(look("Orderbase"), "talks")).toHaveLength(50);
    const all = readTwin(home, (db) => talksNaming(db, { id: ids["Orderbase"]!, name: "Orderbase" }, sourceHolds(db)));
    expect([all.shown.length, all.held]).toEqual([56, 2]);
  });

  it("answers for a technology within 0.5 s CPU time with 400 places, 30,000 waiting suggestions and 40,000 turns", () => {
    const home = freshTwin("perf-other");
    const id = write(home, (db) => {
      const on = { db, now: NOW };
      const skill = upsertCareerNode({ kind: "skill", name: "Orderbase", confirmationState: "owner_confirmed" }, on).id;
      for (let e = 0; e < 20; e += 1) {
        const employer = upsertCareerNode({ kind: "employer", name: `Firm ${e}`, validFrom: String(1990 + e), validTo: String(1991 + e), confirmationState: "owner_confirmed" }, on).id;
        for (let p = 0; p < 20; p += 1) {
          const project = upsertCareerNode({ kind: "project", name: `Work ${e}-${p}`, validFrom: String(1990 + e), confirmationState: "owner_confirmed" }, on).id;
          linkCareerNodes({ fromId: project, toId: employer, relation: "part_of", confirmationState: "owner_confirmed" }, on);
          linkCareerNodes({ fromId: project, toId: skill, relation: "uses_skill", confirmationState: "owner_confirmed" }, on);
        }
      }
      const insert = db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, '[]', ?, ?)");
      for (let i = 0; i < 30_000; i += 1) {
        const what = i % 3 === 0
          ? { do: "tie", kind: "skill", name: `Other ${i % 500}`, to: { kind: "employer", name: `Firm ${i % 20}` } }
          : { do: "fact", kind: "role", name: `Role ${i % 100}`, employer: `Firm ${i % 200}`, from: "2018", to: "2020" };
        insert.run("paper.txt", JSON.stringify(what), `Line ${i}`, `perf-${i}`, NOW);
      }
      return skill;
    });
    addTalks(home, Array.from({ length: 200 }, (_, t) => ({
      title: `Talk ${t}`,
      date: "2024-01-01T09:00:00Z",
      turns: Array.from({ length: 200 }, (_, i) => [1, i === 150 ? "So Orderbase it was." : `Turn ${i}: we spoke about the week, the plan, and who would bring the maps along to the next one.`] as [1, string]),
    })));
    const db = openTwin(home);
    try {
      expect(linesOf(opened(db, id)!, "employers")).toHaveLength(20);
      let best = Infinity;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const before = process.threadCpuUsage();
        opened(db, id);
        const used = process.threadCpuUsage(before);
        best = Math.min(best, (used.user + used.system) / 1000);
      }
      console.log(`rt-81 perf: a technology's page took ${best.toFixed(1)} ms CPU`);
      expect(best).toBeLessThan(500);
    } finally {
      db.close();
    }
  }, 60_000);
});

describe("GET /api/opened/:id", () => {
  it("enforces auth (401), paired and removed devices, bad ids (400), missing/held (404), no_twin (409), and read-only mirror (200)", async () => {
    const app = await started("own");
    const doc = addDocument(app.home, { name: "held-only.txt", text: "Secret firm hidden project." }, AT);
    const ids = write(app.home, (db) => {
      const emp = db.prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND invalidated_at IS NULL LIMIT 1").get() as { id: number };
      const gone = upsertCareerNode({ kind: "employer", name: "Closed Mill", confirmationState: "owner_confirmed" }, { db, now: NOW });
      db.prepare("UPDATE career_nodes SET invalidated_at = ? WHERE id = ?").run(NOW, gone.id);
      const heldEmp = upsertCareerNode({ kind: "employer", name: "Hidden Forge" }, { db, now: NOW });
      addCareerEvidence({ nodeId: heldEmp.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Secret firm hidden project." }, { db, now: NOW });
      return { emp: emp.id, gone: gone.id, heldEmp: heldEmp.id };
    });
    holdPaper(app.home, doc.id);

    const before = hashDb(app.home);

    // No key -> 401.
    expect((await app.here("GET", `/api/opened/${ids.emp}`)).status).toBe(401);

    // Owner key -> 200.
    const ok = await app.here("GET", `/api/opened/${ids.emp}`, { key: app.key });
    expect(ok.status).toBe(200);
    expect((ok.json as Opened).fact.id).toBe(ids.emp);

    // Non-numeric ids -> 400.
    for (const badPath of ["/api/opened/abc", "/api/opened/-1", "/api/opened/0", "/api/opened/1.5", "/api/opened/"]) {
      const res = await app.here("GET", badPath, { key: app.key });
      expect(res.status, badPath).toBe(400);
      expect(res.json.error.code).toBe("bad_request");
    }

    // A withdrawn one is its name and where it was written: every link to a thing on file opens its one page (finding 2).
    expect((await app.here("GET", `/api/opened/${ids.gone}`, { key: app.key })).json).toMatchObject({ withdrawn: true, groups: [] });
    // Missing and held ids -> 404.
    for (const missingId of [999999, ids.heldEmp]) {
      const res = await app.here("GET", `/api/opened/${missingId}`, { key: app.key });
      expect(res.status, String(missingId)).toBe(404);
      expect(res.json.error.code).toBe("not_found");
    }

    // Wrong method / extra path -> 404.
    expect((await app.here("POST", `/api/opened/${ids.emp}`, { key: app.key })).status).toBe(404);
    expect((await app.here("GET", `/api/opened/${ids.emp}/extra`, { key: app.key })).status).toBe(404);

    // Paired device gets 200, then 401 once removed.
    expect((await app.here("POST", "/api/devices/enable", { key: app.key })).status).toBe(200);
    const { code } = (await app.here("POST", "/api/devices/code", { key: app.key })).json;
    const paired = (await app.there("POST", "/api/devices/pair", { body: { code, name: "Tablet" } })).json;
    expect((await app.there("GET", `/api/opened/${ids.emp}`, { key: paired.key })).status).toBe(200);
    expect((await app.here("DELETE", `/api/devices/${paired.device.id}`, { key: app.key })).status).toBe(200);
    expect((await app.there("GET", `/api/opened/${ids.emp}`, { key: paired.key })).status).toBe(401);

    // Nothing written to twin.db.
    expect(hashDb(app.home)).toBe(before);
  });

  it("answers 409 no_twin when no twin exists", async () => {
    const app = await started("none");
    const res = await app.here("GET", "/api/opened/1", { key: app.key });
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe("no_twin");
  });

  it("reads a mirror without writing and sends Sosia-Imported-At", async () => {
    const app = await started("mirror");
    const db = new DatabaseSync(twinDbPath(app.home));
    let empId: number;
    try {
      setMeta(db, "imported_at", NOW);
      empId = (db.prepare("SELECT id FROM career_nodes WHERE kind = 'employer' AND invalidated_at IS NULL LIMIT 1").get() as { id: number }).id;
    } finally {
      db.close();
    }
    const before = hashDb(app.home);

    const res = await app.here("GET", `/api/opened/${empId}`, { key: app.key });
    expect(res.status).toBe(200);
    expect(res.headers["sosia-imported-at"]).toBe(NOW);
    expect((res.json as Opened).fact.id).toBe(empId);
    expect(hashDb(app.home)).toBe(before);
  });

  it("derives employer from/to from visible roles when the employer has no own dates, and never invents a year when no role has one", () => {
    const home = freshTwin("derived-dates");
    const doc = addDocument(home, { name: "roles.txt", text: "Employer roles with dates." }, AT);
    const ids = write(home, (db) => {
      const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
      // 1. Employer with 3 closed dated roles (no own dates).
      const empClosed = upsertCareerNode({ kind: "employer", name: "Larkspur Maps", ...yes }, on);
      const r1 = upsertCareerNode({ kind: "role", name: "Software developer", validFrom: "2012-09", validTo: "2014-05", ...yes }, on);
      const r2 = upsertCareerNode({ kind: "role", name: "Senior software developer", validFrom: "2014-06", validTo: "2018-02", ...yes }, on);
      const r3 = upsertCareerNode({ kind: "role", name: "Interim operations lead", validFrom: "2017-02", validTo: "2017-08", ...yes }, on);
      for (const r of [r1, r2, r3]) {
        const e = linkCareerNodes({ fromId: r.id, toId: empClosed.id, relation: "role_at", ...yes }, on);
        addCareerEvidence({ edgeId: e.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: r.name }, on);
      }

      // 2. Employer with an ongoing role (no own dates).
      const empGoing = upsertCareerNode({ kind: "employer", name: "Hollowbrook", ...yes }, on);
      const rGoing = upsertCareerNode({ kind: "role", name: "Lead builder", validFrom: "2021-01", validTo: null, attributes: { end: "Present" }, ...yes }, on);
      const eGoing = linkCareerNodes({ fromId: rGoing.id, toId: empGoing.id, relation: "role_at", ...yes }, on);
      addCareerEvidence({ edgeId: eGoing.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Lead builder" }, on);

      // 3. Employer with an open-ended role (validTo null, not ongoing -> end not on file).
      const empOpen = upsertCareerNode({ kind: "employer", name: "Thistledown Tools", ...yes }, on);
      const rOpen = upsertCareerNode({ kind: "role", name: "Workshop manager", validFrom: "2012-05", validTo: null, ...yes }, on);
      const eOpen = linkCareerNodes({ fromId: rOpen.id, toId: empOpen.id, relation: "role_at", ...yes }, on);
      addCareerEvidence({ edgeId: eOpen.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Workshop manager" }, on);

      // 4. Employer with only undated role -> stays null / null.
      const empUndated = upsertCareerNode({ kind: "employer", name: "Elderberry Trust", ...yes }, on);
      const rUndated = upsertCareerNode({ kind: "role", name: "Advisor", ...yes }, on);
      const eUndated = linkCareerNodes({ fromId: rUndated.id, toId: empUndated.id, relation: "role_at", ...yes }, on);
      addCareerEvidence({ edgeId: eUndated.id }, { sourceKind: "document", source: `${doc.link}#line=1`, passage: "Advisor" }, on);

      return { empClosed: empClosed.id, empGoing: empGoing.id, empOpen: empOpen.id, empUndated: empUndated.id };
    });

    const closedTree = readTwin(home, (db) => opened(db, ids.empClosed))!;
    expect(closedTree.fact.from).toBe("2012-09");
    expect(closedTree.fact.to).toBe("2018-02");

    const goingTree = readTwin(home, (db) => opened(db, ids.empGoing))!;
    expect(goingTree.fact.from).toBe("2021-01");
    expect(goingTree.fact.to).toBe("going");

    const openTree = readTwin(home, (db) => opened(db, ids.empOpen))!;
    expect(openTree.fact.from).toBe("2012-05");
    expect(openTree.fact.to).toBeNull();

    const undatedTree = readTwin(home, (db) => opened(db, ids.empUndated))!;
    expect(undatedTree.fact.from).toBeNull();
    expect(undatedTree.fact.to).toBeNull();
  });
});
