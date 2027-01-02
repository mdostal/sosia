// Every order, up to four long, of what can happen to one certificate: the owner types it, says no, a paper says it,
// they say yes to the paper, hold it, let it go, forget it, and take each of their answers back. Each order is walked
// in two twins side by side, the second with a held certificate of the same name in it: nobody may be able to tell.
// Every person, firm and certificate here is made up.
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { certificateRoute } from "../app/routes/certificate.ts";
import { runAuto, setAuto, undoAuto } from "../auto-accept.ts";
import { careerCards } from "../career-cards.ts";
import { certificateKey, sameCertificate } from "../certificates.ts";
import { makeOwnTwin } from "../first-run.ts";
import { forget } from "../forget.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { opened } from "../opened.ts";
import { listFacts, listWaiting, openSource } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addText, DecisionError, suggest, takeBack, write } from "../record.ts";
import { sameNames } from "../same-name.ts";
import { factHidden, statesFor } from "../state.ts";
import { certificateIdentity, type FactRow } from "../suggestion-identity.ts";

const OWNER = "Marlo Quill", GIVER = "Tidewell Institute", NAME = "Harbour Watch";
/** Only the held certificate has these. */
const SECRETS = ["SHB-99", "2029"];
/** Only what the owner typed first has this number: nothing that comes after a no may have it. */
const TYPED_FIRST = "TY-1";
const START = Date.parse("2026-07-01T10:00:00.000Z");
const LATER = "A later change rests on this line; take that one back first.";

type Step = "type" | "another" | "no" | "paper" | "yes" | "auto" | "hold" | "release" | "forget" | `back ${string}`;
interface Paper { doc: number; seal: string; state: "free" | "held" | "forgotten" }
/** One answer of the owner that can be taken back, and the fact it is about. */
interface Answer { label: string; sug?: number; pass?: number; fact: number | null }
interface Course { typed: number; papers: Paper[]; answers: Answer[]; firstTyped: number | null; two: Array<[number, number]> }

const read = <T>(home: string, fn: (db: DatabaseSync) => T): T => {
  const db = openTwin(home);
  try { return fn(db); } finally { db.close(); }
};
const print = (home: string): string => createHash("sha256").update(fs.readFileSync(twinDbPath(home))).digest("hex");
const idOf = (link: string): number => Number(link.slice("sosia:fact/".length));
const waitingFact = (db: DatabaseSync): number | undefined =>
  (db.prepare("SELECT id FROM suggestions WHERE state = 'waiting' AND json_extract(what, '$.do') = 'fact' ORDER BY id DESC LIMIT 1").get() as { id: number } | undefined)?.id;

async function post(home: string, body: unknown): Promise<{ status: number; json: { link?: string; error?: { code: string } } }> {
  const payload = Buffer.from(JSON.stringify(body));
  const req = Object.assign(new EventEmitter(), { method: "POST", headers: { "content-type": "application/json", "content-length": String(payload.length) } }) as unknown as IncomingMessage;
  let status = 0, out = "";
  const res = { setHeader: () => undefined, writeHead: (code: number) => { status = code; return res; }, end: (chunk?: string) => { out += chunk ?? ""; } };
  const done = certificateRoute(req, res as unknown as ServerResponse, { home }, "/api/certificate");
  queueMicrotask(() => { req.emit("data", payload); req.emit("end"); });
  await done;
  return { status, json: JSON.parse(out) };
}

/** Does one step. Gives what the owner is told, or null when the step means nothing here. */
async function act(home: string, step: Step, at: Course, depth: number): Promise<unknown> {
  const now = new Date(START + depth * 60_000).toISOString(), paper = at.papers.at(-1);
  if (step === "type" || step === "another") {
    at.typed += 1;
    const live = read(home, shown);
    const reply = await post(home, { name: NAME, issuer: GIVER, ...(at.typed === 1 ? { credentialId: TYPED_FIRST } : {}), ...(step === "another" ? { another: true } : {}) });
    if (reply.status !== 200) return reply;
    const fact = idOf(reply.json.link!), sug = read(home, (db) => (db.prepare("SELECT max(id) AS id FROM suggestions WHERE from_source LIKE 'sosia:owner/%'").get() as { id: number }).id);
    if (at.typed === 1) at.firstTyped = fact;
    if (step === "another") at.two.push(...live.map(({ id }): [number, number] => [id, fact]));
    at.answers.push({ label: `${step}${at.typed}`, sug, fact });
    return reply;
  }
  if (step === "no") {
    const doc = addText(home, { name: `no-${depth}.txt`, text: `Never earned ${NAME}, entry ${depth}.` }, { now });
    const source = `${doc.link}#line=1`;
    const said = suggest(home, { source, change: { do: "evidence", kind: "certification", name: NAME, stance: "denies" }, passage: `Never earned ${NAME}, entry ${depth}.` }, { now });
    if (said !== "added") return said;
    const sug = read(home, (db) => (db.prepare("SELECT id FROM suggestions WHERE from_source = ?").get(source) as { id: number }).id);
    const [yes] = accept(home, [sug], { now });
    at.answers.push({ label: `no${depth}`, sug, fact: null });
    return yes;
  }
  if (step === "paper") {
    const seal = `seal-${at.papers.length + 1}-of-the-paper`, line = `${GIVER} ${NAME} ${seal} 2024`;
    const doc = addText(home, { name: `paper-${at.papers.length + 1}.txt`, text: `Certificate of Completion\nAwarded to ${OWNER}\n${line}` }, { now });
    if (doc.as !== "document") throw new Error("not a paper");
    at.papers.push({ doc: doc.id, seal, state: "free" });
    return suggest(home, { source: `${doc.link}#line=3`, change: { do: "fact", kind: "certification", name: NAME, issuer: GIVER, from: "2024" }, passage: line }, { now });
  }
  if (step === "yes") {
    const sug = read(home, waitingFact);
    if (sug === undefined) return null;
    const [yes] = accept(home, [sug], { now });
    at.answers.push({ label: `yes${depth}`, sug, fact: idOf(yes!.link) });
    return yes;
  }
  if (step === "auto") {
    if (read(home, waitingFact) === undefined) return null;
    const before = read(home, (db) => ({ no: states(db).some((one) => one.state === "denied"), live: shown(db).length }));
    const pass = await runAuto(home, { level: "wide", now });
    if (before.no && !before.live) expect(pass.taken, "the owner's no keeps it from being taken in").toBe(0);
    if (pass.taken) at.answers.push({ label: `auto${depth}`, pass: pass.pass, fact: null });
    return pass;
  }
  if (step === "hold" || step === "release" || step === "forget") {
    if (!paper || paper.state !== (step === "release" ? "held" : "free")) return null;
    if (step === "hold") holdPaper(home, paper.doc);
    else if (step === "release") releasePaper(home, paper.doc);
    else forget(home, `sosia:document/${paper.doc}`, { now });
    paper.state = step === "hold" ? "held" : step === "release" ? "free" : "forgotten";
    return step;
  }
  const answer = at.answers.find((one) => `back ${one.label}` === step)!;
  if (answer.pass !== undefined) {
    const undone = await undoAuto(home, { pass: answer.pass }, { now });
    if (!undone.undone.length) return { kept: undone.kept };
  } else takeBack(home, answer.sug!);
  at.answers = at.answers.filter((one) => one !== answer);
  return step;
}

type Shown = { id: number; state: string; row: FactRow };
function states(db: DatabaseSync): Shown[] {
  const state = statesFor(db);
  return (db.prepare("SELECT * FROM career_nodes WHERE kind = 'certification' ORDER BY id").all() as unknown as FactRow[])
    .filter((row) => !factHidden(state, row.id))
    .map((row) => ({ id: row.id, state: state({ nodeId: row.id }).state, row }));
}
const shown = (db: DatabaseSync): Shown[] => states(db).filter((one) => one.state !== "denied");

/** Everything the owner can see of certificates. */
const view = (db: DatabaseSync): string =>
  JSON.stringify({
    facts: listFacts(db, { kind: "certification" }).items,
    waiting: listWaiting(db).items,
    cards: careerCards(db, { limit: 50 }).cards,
    same: sameNames(db),
    pages: shown(db).map(({ id }) => [opened(db, id), openSource(db, `sosia:fact/${id}`)]),
  });
/** Without what differs from run to run: made-up ids, prints, and the time of this minute. */
const plainly = (text: string): string => text.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|\b[0-9a-f]{32,64}\b|\d{4}-\d\d-\d\dT[\d:.]+Z/g, "#");
/** Where two texts part, with a few words around it. */
const parting = (a: string, b: string): string => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  return a === b ? "" : `without: ${a.slice(Math.max(0, i - 120), i + 120)}\nwith: ${b.slice(Math.max(0, i - 120), i + 120)}`;
};

function holdsTrue(db: DatabaseSync, at: Course, where: string, seen: string): void {
  const live = shown(db), asked = sameNames(db);
  for (const [i, a] of live.entries()) for (const b of live.slice(i + 1)) {
    if (!sameCertificate(certificateIdentity(a.row), certificateIdentity(b.row))) continue;
    const both = (x: number, y: number): boolean => (x === a.id && y === b.id) || (x === b.id && y === a.id);
    expect(at.two.some(([x, y]) => both(x, y)) || asked.some((pair) => both(pair.own.id, pair.other.id)), `${where}: ${a.id} and ${b.id} are one certificate, twice on file`).toBe(true);
  }
  for (const secret of SECRETS) expect(seen.includes(secret), `${where}: shows ${secret} of a held certificate`).toBe(false);
  for (const paper of at.papers) if (paper.state !== "free") expect(seen.includes(paper.seal), `${where}: shows a ${paper.state} paper`).toBe(false);
  for (const { id, state, row } of live) {
    if (state === "yes") expect(at.answers.some((one) => one.fact === id), `${where}: ${id} is true without the owner's yes`).toBe(true);
    if (id !== at.firstTyped) expect(row.attributes.includes(TYPED_FIRST), `${where}: ${id} has a detail of the one they said no to`).toBe(false);
  }
}

const copy = (from: string, to: string): void => {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
};

/** A twin with a certificate known only from a held paper. Both twins have one, so that every id is the same in both. */
function twinWithHeld(home: string, name: string): void {
  fs.mkdirSync(home, { recursive: true });
  makeOwnTwin(home, OWNER);
  setAuto(home, { enabled: true, level: "wide" }, { now: new Date(START).toISOString() });
  const doc = addText(home, { name: "held.txt", text: `${GIVER}\nAwarded to ${OWNER}\n${name}\nNumber SHB-99, until 2029` }, { now: new Date(START).toISOString() });
  if (doc.as !== "document") throw new Error("not a paper");
  write(home, (db) => {
    const node = upsertCareerNode({ kind: "certification", name, identityKey: certificateKey({ name, issuer: GIVER, credentialId: "SHB-99", to: "2029" }), validTo: "2029", attributes: { issuer: GIVER, credentialId: "SHB-99" }, confirmationState: "proposed" }, { db });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${doc.link}#line=3`, passage: name }, { db });
  });
  holdPaper(home, doc.id);
}

const DEPTH = 4;
const FIRST: readonly Step[] = ["type", "another", "no", "paper"];

describe("a certificate, in every order up to four", () => {
  let root: string;
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-cert-orders-"));
    twinWithHeld(path.join(root, "plain"), "Kelp Sorting");
    twinWithHeld(path.join(root, "beside"), NAME);
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each(FIRST)("starting with: %s", async (first) => {
    const kinds = ["plain", "beside"] as const;
    const at = (kind: string, depth: number): string => path.join(root, `${first}-${kind}-${depth}`);
    for (const kind of kinds) copy(path.join(root, kind), at(kind, 0));
    const done = new Map<string, number>();

    const walk = async (course: Course, trace: readonly string[]): Promise<void> => {
      const depth = trace.length;
      const steps: Step[] = depth === 0 ? [first] : ["type", "another", "no", "paper", "yes", "auto", "hold", "release", "forget", ...course.answers.map((one): Step => `back ${one.label}`)];
      for (const step of steps) {
        const where = [...trace, step].join(" > "), told: string[] = [];
        let on = true;
        let next: Course | undefined;
        for (const kind of kinds) {
          const home = at(kind, depth + 1);
          copy(at(kind, depth), home);
          const mine = structuredClone(course);
          let said: unknown;
          try {
            said = await act(home, step, mine, depth + 1);
          } catch (error) {
            if (!(error instanceof DecisionError)) throw new Error(`${where} (${kind}): ${String(error)}`, { cause: error });
            if (step.startsWith("back ")) expect(error.message === LATER || /take that one back first|log of automatic|^No suggestion \d+$/.test(error.message), `${where}: ${error.message}`).toBe(true);
            said = error.message;
            if (!step.startsWith("no")) expect(print(home), `${where} (${kind}): a refusal changed something`).toBe(print(at(kind, depth)));
          }
          if (said === null) {
            expect(told, `${where}: means something in one twin only`).toEqual([]);
            continue;
          }
          // A no to a certificate that nobody has spoken of is not taken: nothing to go on from.
          if (said === "refused") on = false;
          told.push(read(home, (db) => {
            const seen = plainly(`${JSON.stringify(said)}\n${view(db)}`);
            holdsTrue(db, mine, `${where} (${kind})`, seen);
            return seen;
          }));
          next = mine;
        }
        if (!next) continue;
        expect(told.length, `${where}: means something in one twin only`).toBe(2);
        expect(parting(told[0]!, told[1]!), `${where}: a held certificate of that name can be told`).toBe("");
        done.set(step.split(/[ \d]/)[0]!, (done.get(step.split(/[ \d]/)[0]!) ?? 0) + 1);
        if (on && depth + 1 < DEPTH) await walk(next, [...trace, step]);
      }
    };
    await walk({ typed: 0, papers: [], answers: [], firstTyped: null, two: [] }, []);
    if (first === "no") expect([...done]).toEqual([["no", 1]]);
    else expect([...done.keys()].sort()).toEqual(["another", "auto", "back", "forget", "hold", "no", "paper", "release", "type", "yes"]);
  }, 120_000);

  // What the table leaves out: the held certificate itself is let go, and the text that carried the owner's no is forgotten.
  const walkTo = async (home: string, steps: readonly Step[]): Promise<Course> => {
    copy(path.join(root, "beside"), home);
    const course: Course = { typed: 0, papers: [], answers: [], firstTyped: null, two: [] };
    for (const [i, step] of steps.entries()) await act(home, step, course, i + 1);
    return course;
  };

  it.each<[Step[]]>([[["type", "back type1", "type"]], [["paper", "yes"]], [["paper", "auto"]]])("asks whether the two are one once the held one is let go: %j", async (steps) => {
    const home = path.join(root, `let-go-${steps.join("-")}`), course = await walkTo(home, steps);
    expect(read(home, sameNames)).toEqual([]);
    releasePaper(home, 1);
    const [own, other] = read(home, shown).map((one) => one.id).sort((a, b) => b - a);
    expect(read(home, sameNames).map((pair) => [pair.own.id, pair.other.id])).toEqual([[own, other]]);
    // Nothing that is taken back now puts a second one on file, so nothing stops it.
    await act(home, `back ${course.answers[0]!.label}`, course, steps.length + 1);
    expect(read(home, shown).map((one) => one.id)).toEqual([other]);
  });

  it("does not bring a certificate back beside the same one when the text with the no is forgotten", async () => {
    const home = path.join(root, "no-forgotten");
    await walkTo(home, ["type", "no", "type"]);
    const live = read(home, shown).map((one) => one.id), said = read(home, (db) => (db.prepare("SELECT from_source FROM suggestions WHERE what LIKE '%denies%'").get() as { from_source: string }).from_source.split("#")[0]!);
    expect(live).toHaveLength(1);
    forget(home, said);
    expect(read(home, shown).map((one) => one.id)).toEqual(live);
    expect(JSON.stringify(read(home, shown))).not.toContain(TYPED_FIRST);
  });
});
