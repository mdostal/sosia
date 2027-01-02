// A second paper with the words of a held one (PANT-5088): a signed copy, a scan, a forwarded mail or a note gives
// nothing of it away, on a screen or to a paired neighbour. Only between two papers the owner calls resumes does each
// say its own lines. All names are made up.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { takeLock } from "../lock.ts";
import { buildServer } from "../mcp.ts";
import { addNeighbour, openNeighbours, READS } from "../neighbours.ts";
import { holdPaper } from "../paper-hold.ts";
import { addDocument, write } from "../record.ts";
import { letAllSee } from "./edge-doors.ts";

let root: string, home: string, token: string, server: AppServer, key: string;
beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-copies-"));
  home = path.join(root, "twin");
  const db = createTwin(twinDbPath(home), "own");
  setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  db.close();
  letAllSee(home);
  const neighbours = openNeighbours(home);
  ({ token } = addNeighbour(neighbours, { name: "finch", reads: [...READS] }));
  neighbours.close();
  const session = new Session();
  server = await startServer({ home, demoHome: path.join(root, "demo"), session });
  key = session.key;
});
afterEach(async () => { await server.close(); fs.rmSync(root, { recursive: true, force: true }); });

const LINE = "Kiln keeper at Gullwing Ferries from March 1951 to August 1957", SUM = "Your wage is 7413 crowns a year, paid for the work with Zorvani Group";
const LETTER = ["Dear Marlo Quill,", LINE, SUM, ...Array.from({ length: 10 }, (_, i) => `Clause ${i} of this letter binds both sides through the long winter of the frost`), "With regards"].join("\n");
const HELD_AT = "2026-03-10T10:00:00.000Z", EARLIER = "2026-03-09T10:00:00.000Z", LATER = "2026-03-11T10:00:00.000Z", FIVE_MINUTES_BEFORE = "2026-03-10T09:55:00.000Z";

async function api(method: string, route: string, body?: unknown): Promise<string> {
  const origin = `http://127.0.0.1:${server.port}`;
  const reply = await fetch(origin + route, { method, headers: { origin, authorization: `Bearer ${key}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await reply.text();
  expect(reply.status, `${route} ${text}`).toBe(200);
  return text;
}
/** One career read from both papers, of which one is held afterwards. `marks`: what the owner calls them, set in the window. */
async function career(held: { name: string; text: string; at: string }, open: { name: string; text: string; at: string }, marks: Array<"held" | "open"> = []): Promise<{ facts: number[]; links: { held: string; open: string } }> {
  const at = { now: "2026-03-12T10:00:00.000Z" };
  const add = (one: typeof held) => addDocument(home, one, { now: one.at });
  const links = { held: add(held), open: add(open) };
  const facts = write(home, (db) => ([["role", "Kiln keeper", { validFrom: "1951-03", validTo: "1957-08" }, LINE], ["project", "Ferry tiles", { summary: SUM }, SUM]] as const).map(([kind, name, details, passage]) => {
    const { id } = upsertCareerNode({ kind, name, ...details } as never, { db, ...at });
    for (const { link } of [links.held, links.open]) addCareerEvidence({ nodeId: id }, { sourceKind: "document", source: `${link}#line=1`, passage }, { db, ...at });
    // Something else says that the fact is there, and nothing more.
    addCareerEvidence({ nodeId: id }, { sourceKind: "document", source: "card.txt", passage: name }, { db, ...at });
    return id;
  }));
  for (const which of marks) await api("PUT", "/api/hardly-shown/public", { document: links[which].link, as: "resume" });
  holdPaper(home, links.held.id);
  return { facts, links: { held: links.held.link, open: links.open.link } };
}
/** What the window and a paired neighbour get about these facts. */
async function told(facts: number[]): Promise<{ screen: string; neighbour: string }> {
  const routes = ["/api/facts", "/api/evidence", ...facts.flatMap((id) => [`/api/evidence?fact=${encodeURIComponent(`sosia:fact/${id}`)}`, `/api/open?link=${encodeURIComponent(`sosia:fact/${id}`)}`]), "/api/find?q=Kiln", "/api/find?q=Ferry"];
  const screen: string[] = [], neighbour: string[] = [];
  for (const route of routes) screen.push(await api("GET", route));
  const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "finch", version: "1" });
  await Promise.all([buildServer(home, undefined, { as: "finch", token }).connect(a), client.connect(b)]);
  for (const query of ["Kiln keeper", "Ferry tiles", "Zorvani", "crowns"]) neighbour.push(JSON.stringify((await client.callTool({ name: "twin_find", arguments: { query } })).content));
  for (const link of [...facts.map((id) => `sosia:fact/${id}`), ...Array.from({ length: 6 }, (_, i) => `sosia:evidence/${i + 1}`)]) neighbour.push(JSON.stringify((await client.callTool({ name: "twin_open", arguments: { link } })).content));
  await client.close();
  return { screen: screen.join("\n"), neighbour: neighbour.join("\n").replaceAll('\\"query\\":\\"Zorvani\\"', "") };
}
const SECRET = /7413|Zorvani Group|Gullwing|195[17]/g;
const secrets = ({ screen, neighbour }: { screen: string; neighbour: string }) => ({ screen: [...new Set(screen.match(SECRET))], neighbour: [...new Set(neighbour.match(SECRET))] });
const NOTHING = { screen: [], neighbour: [] };

const letter = { name: "offer.txt", text: LETTER, at: HELD_AT };
const signed = `${LETTER}\nSigned: Marlo Quill`, note = `To remember:\n${LINE}\n${SUM}`;
const scan = `SCANNED PAGE 1\n${LETTER.replace(/\n/g, " ").replace(/((?:\S+ ){9})/g, "$1\n")}`, mail = `From: marlo@quill.example\nSubject: Fwd: offer\n\nSee below.\n\n> ${LETTER.replace(/\n/g, "\n> ")}`;
const COPIES = [
  ["a signed copy, a day later", "offer-signed.txt", signed, LATER], ["a signed copy, a day earlier", "offer-signed.txt", signed, EARLIER],
  ["a new scan, a day later", "scan.txt", scan, LATER], ["a mail that forwards it, a day later", "fwd.txt", mail, LATER],
  ["a note, 5 minutes earlier", "note.txt", note, FIVE_MINUTES_BEFORE], ["a note, a day later", "note.txt", note, LATER], ["a note of the same load", "note.txt", note, HELD_AT],
] as const;

describe("another paper with the words of a held letter", () => {
  it.each(COPIES)("%s gives nothing of it", async (_what, name, text, at) => {
    const { facts } = await career(letter, { name, text, at });
    expect(secrets(await told(facts))).toEqual(NOTHING);
  });
  it.each(COPIES)("%s: nor when it is called a resume and the letter is not", async (_what, name, text, at) => {
    const { facts } = await career(letter, { name, text, at }, ["open"]);
    expect(secrets(await told(facts))).toEqual(NOTHING);
  });
});

describe("two versions of a resume, one of them held", () => {
  const version = (more: string) => `Marlo Quill, resume\nWork experience\n${LINE}\n${SUM}\n${more}`;
  const orders = [["the older one is held", HELD_AT, LATER], ["the newer one is held", HELD_AT, EARLIER]] as const;
  const both = (at: string, other: string) => [{ name: "resume-a.txt", text: version("Ends here"), at }, { name: "resume-b.txt", text: version("One more line"), at: other }] as const;
  it.each(orders)("%s: the other keeps its years and its words", async (_what, at, other) => {
    const { facts } = await career(...both(at, other), ["held", "open"]), said = await told(facts);
    for (const text of [said.screen, said.neighbour]) for (const word of ["1951-03", "1957", "7413"]) expect(text).toContain(word);
  });
  it.each([[[]], [["held"]], [["open"]]] as const)("with only %j called a resume by the owner, a name and a heading are no proof", async (marks) => {
    const { facts } = await career(...both(HELD_AT, LATER), [...marks]);
    expect(secrets(await told(facts))).toEqual(NOTHING);
  });
  it("one load tells no order: it waits", async () => {
    const { facts } = await career(...both(HELD_AT, HELD_AT), ["held", "open"]);
    expect(secrets(await told(facts))).toEqual(NOTHING);
  });
  it("a line the resume does not have itself waits", async () => {
    const { facts } = await career(both(HELD_AT, LATER)[0], { name: "resume-b.txt", text: "Something else altogether", at: LATER }, ["held", "open"]);
    expect(secrets(await told(facts))).toEqual(NOTHING);
  });
  it("the owner's mark counts at once, and so does taking it back", async () => {
    const { facts, links } = await career(...both(HELD_AT, LATER), ["held"]);
    await api("PUT", "/api/hardly-shown/public", { document: links.open, as: "resume" });
    expect(secrets(await told(facts)).neighbour).toContain("1951");
    await api("PUT", "/api/hardly-shown/public", { document: links.open, as: null });
    expect(secrets(await told(facts))).toEqual(NOTHING);
  });
  it.each(["the twin is busy", "the write fails half way"])("the mark and what waits change together or not at all: %s", async (how) => {
    const { facts, links } = await career(...both(HELD_AT, LATER), ["held", "open"]), file = path.join(home, "hardly-shown.json");
    const kept = () => { const db = openTwin(home); try { return [fs.readFileSync(file, "utf8"), db.prepare("SELECT * FROM held_evidence ORDER BY evidence_id").all()]; } finally { db.close(); } };
    const put = async (as: "resume" | null) => { const origin = `http://127.0.0.1:${server.port}`, reply = await fetch(`${origin}/api/hardly-shown/public`, { method: "PUT", headers: { origin, authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ document: links.open, as }) }); return { status: reply.status, text: await reply.text() }; };
    /** Nothing can be written until this is called. */
    const stop = (): (() => void) => {
      if (how === "the twin is busy") return takeLock(home, "record");
      write(home, (db) => db.exec("CREATE TRIGGER no_hold BEFORE INSERT ON held_evidence BEGIN SELECT RAISE(ABORT, 'disk is full'); END; CREATE TRIGGER no_free BEFORE DELETE ON held_evidence BEGIN SELECT RAISE(ABORT, 'disk is full'); END"));
      return () => write(home, (db) => db.exec("DROP TRIGGER no_hold; DROP TRIGGER no_free"));
    };
    for (const as of [null, "resume"] as const) {
      const was = kept(), goOn = stop(), { status, text } = await put(as);
      goOn();
      expect(status, text).toBe(how === "the twin is busy" ? 409 : 500);
      if (status === 500) expect(text).toContain("Nothing was changed.");
      expect(kept()).toEqual(was);
      expect(secrets(await told(facts)).neighbour.length > 0).toBe(as === null);
      expect((await put(as)).status).toBe(200);
    }
    expect(secrets(await told(facts)).neighbour).toContain("1951");
  });
});
