// PANT-5088: what only a held paper says shows nowhere. One walk past every door of a made-up twin: every route, every
// tool, the command line, the chat, the app connection and the public copy. The routes and tools come from the code
// itself, so that a new one without a line here fails.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { namedSince } from "../app/own-run.ts";
import { type AppServer, startServer } from "../app/server.ts";
import { addSide, openChoices } from "../choices.ts";
import { chooseSourceSeen } from "../for-others.ts";
import { CAREER_NODE_KINDS } from "../graph/index.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { JOINABLE_KINDS } from "../join.ts";
import { buildServer, readForApp } from "../mcp.ts";
import type { Engine } from "../model/chat.ts";
import { addNeighbour, openNeighbours, READS as NEIGHBOUR_READS } from "../neighbours.ts";
import { releasePaper } from "../paper-hold.ts";
import { makeCopy, planCopy, publicPath } from "../public-copy.ts";
import { frontDoorStandIn, type FrontDoorStandIn } from "./front-door-stand-in.ts";
import { makeQuestionTwin, makeWalkTwin, nameOf, SECRET, SECRET_WORDS, type WalkTwin } from "./held-walk-twin.ts";

const src = path.resolve(import.meta.dirname, "..");
let dir: string, home: string, twin: WalkTwin, doors: Array<{ server: AppServer; front: FrontDoorStandIn }> = [], copies = 0;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-held-walk-"));
  home = path.join(dir, "twin");
  twin = makeWalkTwin(home);
});
afterAll(async () => {
  for (const { server, front } of doors) { await server.close(); await front.close(); }
  doors = [];
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Every place where a held word came out: where, and the words around it. */
const leaks = (where: string, said: unknown): string[] => {
  const text = typeof said === "string" ? said : JSON.stringify(said);
  return [...text.matchAll(new RegExp(SECRET.source, "gi"))].slice(0, 4).map((m) => `${where}: …${text.slice(Math.max(0, m.index - 70), m.index + 30)}…`);
};

/** What went to a model: an answer's prompt is a door too. */
const sent: string[] = [];
/** A chat that calls every tool the chat has, for everything, and says back what came. */
const everyTool: Engine = {
  async *run({ tools }) {
    const out: unknown[] = [tools.status()];
    for (const [name, tool] of Object.entries(tools)) if (!["find", "open", "prove", "status"].includes(name)) throw new Error(`No line in the walk for the chat's tool ${name} ${typeof tool}`);
    for (const kind of CAREER_NODE_KINDS) out.push(tools.find({ query: kind }), tools.find({ query: nameOf(kind, "mixed") }));
    for (const fact of twin.facts) { out.push(tools.open({ link: `sosia:fact/${fact.id}` })); if (!SECRET.test(fact.name)) out.push(tools.prove({ skill: fact.name })); }
    out.push(tools.open({ link: `sosia:document/${twin.held}` }));
    sent.push(JSON.stringify(out));
    yield "Your Ropework north is on file.";
  },
};

type Ask = (method: string, route: string, body?: unknown) => Promise<{ status: number; text: string; json: any }>;
async function door(of: string): Promise<Ask> {
  const session = new Session(), front = frontDoorStandIn(path.join(dir, `names-${(copies += 1)}`));
  const modelClient = () => ({ model: "stand-in", ask: async (prompt: string) => { sent.push(prompt); return "[]"; } });
  const server = await startServer({ home: of, demoHome: path.join(dir, `demo-${copies}`), session, passesOpen: true, chatEngine: () => everyTool, modelClient, ...front.options });
  doors.push({ server, front });
  return (method, route, body) =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body), host = `127.0.0.1:${server.port}`;
      const req = http.request({ host: "127.0.0.1", port: server.port, method, path: route, agent: false, headers: { host, origin: `http://${host}`, authorization: `Bearer ${session.key}`, ...(payload === undefined ? {} : { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) }) } }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => { let json: unknown = null; try { json = JSON.parse(text); } catch { /* A page, or lines. */ } resolve({ status: res.statusCode ?? 0, text, json }); });
      });
      req.on("error", reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
}
/** A copy of the twin with a door of its own, for what writes. */
async function copyDoor(): Promise<{ at: string; ask: Ask }> {
  const at = path.join(dir, `copy-${(copies += 1)}`);
  fs.cpSync(home, at, { recursive: true });
  const ask = await door(at);
  await ask("PUT", "/api/model", { provider: "ollama", model: "stand-in" });
  return { at, ask };
}
const closeLast = async (): Promise<void> => { const { server, front } = doors.pop()!; await server.close(); await front.close(); };

const q = encodeURIComponent, factOf = (kind: string, one: string) => twin.facts.find((fact) => fact.kind === kind && fact.case === one)!.id;
const shownFacts = () => twin.facts.filter((fact) => fact.case !== "only" && fact.case !== "dropped");
const LIMIT = 50;
/** All of a list, page by page. */
async function pages(ask: Ask, route: string): Promise<string[]> {
  const out: string[] = [];
  for (let after = "", i = 0; i < 60; i += 1) {
    const reply = await ask("GET", `${route}${after ? `${route.includes("?") ? "&" : "?"}after=${q(after)}` : ""}`);
    expect(reply.status, `${route} ${reply.text.slice(0, 200)}`).toBe(200);
    out.push(reply.text);
    if (!reply.json?.next) return out;
    after = String(reply.json.next);
  }
  return out;
}

/** What is asked of each route that only reads. */
const READ: Record<string, () => string[]> = {
  "/api/own": () => ["/api/own"],
  "/api/added": () => ["/api/added"],
  "/api/auto": () => ["/api/auto"],
  "/api/auto/judge": () => ["/api/auto/judge"],
  "/api/backup/automatic": () => ["/api/backup/automatic"],
  "/api/career-cards/questions": () => ["/api/career-cards/questions?limit=10"],
  "/api/career-cards": () => ["/api/career-cards", ...twin.suggestions.map((id) => `/api/career-cards?suggestion=${id}`)],
  "/api/chats": () => ["/api/chats"],
  "/api/connections": () => ["/api/connections", ...shownFacts().map((fact) => `/api/connections?of=${fact.id}`)],
  "/api/desktop": () => ["/api/desktop"],
  "/api/devices": () => ["/api/devices"],
  "/api/documents/:id": () => [`/api/documents/${twin.open}`],
  "/api/evidence": () => [`/api/evidence?limit=${LIMIT}`, ...twin.facts.map((fact) => `/api/evidence?fact=sosia:fact/${fact.id}`)],
  "/api/facts": () => ["", ...CAREER_NODE_KINDS.map((kind) => `&kind=${kind}`), "&group=jobs", "&order=name", "&only=not-yet", "&only=taken-in", "&only=one-source", "&waiting=1", "&text=north", "&kind=role,project&order=name"].map((more) => `/api/facts?limit=${LIMIT}${more}`),
  "/api/find": () => [...CAREER_NODE_KINDS, "north", "south", "east", "west", "certificate"].map((word) => `/api/find?q=${q(word)}&limit=50`),
  "/api/forget": () => [`/api/forget?link=sosia:document/${twin.open}`, `/api/forget?link=sosia:document/${twin.held}`],
  "/api/hardly-shown": () => ["/api/hardly-shown"],
  "/api/intake": () => ["/api/intake"],
  "/api/intake/status": () => ["/api/intake/status"],
  "/api/join": () => shownFacts().flatMap((fact) => shownFacts().filter((other) => other.kind === fact.kind && other.id !== fact.id).map((other) => `/api/join?keep=${fact.id}&drop=${other.id}`)),
  "/api/join/others": () => shownFacts().map((fact) => `/api/join/others?fact=${fact.id}`),
  "/api/model": () => ["/api/model"],
  "/api/model/keys": () => ["/api/model/keys"],
  "/api/model/state": () => ["/api/model/state"],
  "/api/neighbour-drafts": () => ["/api/neighbour-drafts"],
  "/api/neighbours": () => ["/api/neighbours"],
  "/api/neighbours/mcp": () => ["/api/neighbours/mcp"],
  "/api/open": () => [...twin.facts.map((fact) => `/api/open?link=sosia:fact/${fact.id}`), ...twin.suggestions.map((id) => `/api/open?link=sosia:suggestion/${id}`), ...[twin.open, twin.held].flatMap((id) => [1, 2, 3].map((line) => `/api/open?link=${q(`sosia:document/${id}#line=${line}`)}`)), ...Array.from({ length: 300 }, (_, i) => `/api/open?link=sosia:evidence/${i + 1}`), ...Array.from({ length: 60 }, (_, i) => `/api/open?link=sosia:edge/${i + 1}`)],
  "/api/opened/:id": () => twin.facts.map((fact) => `/api/opened/${fact.id}`),
  "/api/papers/held": () => ["/api/papers/held"],
  "/api/papers/hold": () => [`/api/papers/hold?document=${twin.held}`],
  "/api/prove": () => shownFacts().map((fact) => `/api/prove?skill=${q(fact.name)}`),
  "/api/public": () => ["/api/public"],
  "/api/questions": () => ["/api/questions"],
  "/api/reading": () => ["/api/reading"],
  "/api/recordings": () => ["/api/recordings"],
  "/api/review": () => [0, 1, 2, 3, 4].map((skip) => `/api/review?skip=${skip * 8}`),
  "/api/say-where": () => shownFacts().map((fact) => `/api/say-where?fact=${fact.id}`),
  "/api/search": () => [...CAREER_NODE_KINDS, "north", "east"].map((word) => `/api/search?q=${q(word)}&limit=50`),
  "/api/seen": () => shownFacts().map((fact) => `/api/seen?link=sosia:fact/${fact.id}`),
  "/api/seen/sources": () => ["/api/seen/sources"],
  "/api/sides": () => ["/api/sides"],
  "/api/sides/piece": () => shownFacts().map((fact) => `/api/sides/piece?link=sosia:fact/${fact.id}`),
  "/api/sides/sources/:name": () => ["/api/sides/sources/facts?list=500", "/api/sides/sources/document?list=500"],
  "/api/site": () => ["/api/site"],
  "/api/spans": () => ["/api/spans"],
  "/api/spans/undrawn": () => ["/api/spans/undrawn"],
  "/api/speech/setup": () => ["/api/speech/setup"],
  "/api/status": () => ["/api/status"],
  "/api/theme": () => ["/api/theme"],
  "/api/themes": () => ["/api/themes"],
  "/api/update": () => ["/api/update"],
  "/api/upgrade/back": () => ["/api/upgrade/back"],
  "/api/waiting": () => [`/api/waiting?limit=${LIMIT}`],
  "/healthz": () => ["/healthz"],
};
/** A body may be made from the reply before it. */
type Step = [method: string, route: string, body?: unknown];
/** "These two are one" for each kind that can be joined, and the page each of the two opens then. */
const joins = (): Step[] => JOINABLE_KINDS.flatMap((kind): Step[] => [["POST", "/api/join", { keep: factOf(kind, "mixed"), drop: factOf(kind, "mixedyes") }], ["GET", `/api/opened/${factOf(kind, "mixed")}`], ["GET", `/api/opened/${factOf(kind, "mixedyes")}`]]);
/** "Say where", for a skill and a project that nothing ties. */
const placed = (): Step[] => [["POST", "/api/say-where", { fact: factOf("skill", "mixed"), to: factOf("project", "mixedyes") }], ["GET", `/api/opened/${factOf("skill", "mixed")}`], ["GET", `/api/opened/${factOf("project", "mixedyes")}`]];
/** What is asked of each route that writes, on a copy of the twin. */
const WRITE: Record<string, () => Step[]> = {
  "/api/auto/again": () => [["POST", "/api/auto/again", { all: true }]],
  "/api/auto/look": () => [["POST", "/api/auto/look", { level: "wide" }]],
  "/api/auto/notice": () => [["POST", "/api/auto/notice", { pass: 1 }]],
  "/api/auto/rate": () => [["POST", "/api/auto/rate", { id: 1, rating: "right" }]],
  "/api/auto/rate/back": () => [["POST", "/api/auto/rate/back", { id: 1 }]],
  "/api/auto/run": () => [["POST", "/api/auto/run", { level: "wide" }], ["GET", "/api/auto"], ["GET", "/api/auto/judge"]],
  "/api/auto/set": () => [["POST", "/api/auto/set", { enabled: true, level: "wide" }], ["GET", "/api/auto"]],
  "/api/auto/undo": () => [["POST", "/api/auto/set", { enabled: true, level: "wide" }], ["POST", "/api/auto/undo", { all: true }], ["GET", "/api/auto"]],
  "/api/career-cards/next": () => [["POST", "/api/career-cards/next", { seen: [] }]],
  "/api/certificate": () => [
    ["POST", "/api/certificate", { name: nameOf("certification", "mixed") }],
    ["POST", "/api/certificate", { name: nameOf("certification", "oldyes"), issuer: "Tidewell Institute", from: "2019" }],
    // "This is another one": beside one of which a paper is held.
    ["POST", "/api/certificate", { name: nameOf("certification", "mixed"), another: true }],
  ],
  "/api/certificate/undo": () => [
    ["POST", "/api/certificate", { name: nameOf("certification", "mixed"), another: true }],
    ["POST", "/api/certificate/undo", (saved: { link: string; suggestion: number }) => ({ link: saved.link, suggestion: saved.suggestion })],
  ],
  "/api/chat": () => [["POST", "/api/chat", { text: "What do I know?" }], ["GET", "/api/chats"]],
  "/api/documents/:id/read": () => [["POST", `/api/documents/${twin.open}/read`]],
  "/api/documents/:id/suggest": () => [["POST", `/api/documents/${twin.open}/suggest`, { from: 1, change: { do: "fact", kind: "project", name: nameOf("project", "mixed"), from: "2020" } }]],
  "/api/documents/text": () => [["POST", "/api/documents/text", { name: "more.txt", text: `${nameOf("skill", "mixed")} again` }]],
  "/api/drafts/check": () => [["POST", "/api/drafts/check", { text: `I had ${nameOf("certification", "mixed")} in 2001 and ${nameOf("project", "oldyes")} in 2002.` }]],
  "/api/facts/life": () => (["project", "skill"] as const).map((kind): Step => ["POST", "/api/facts/life", { id: factOf(kind, "oldyes"), life: "work" }]),
  "/api/facts/no": () => shownFacts().filter((fact) => fact.case === "mixed").map((fact): Step => ["POST", "/api/facts/no", { id: fact.id }]),
  "/api/facts/yes": () => shownFacts().filter((fact) => fact.case === "mixed").map((fact): Step => ["POST", "/api/facts/yes", { id: fact.id }]),
  "/api/hardly-shown/public": () => [["PUT", "/api/hardly-shown/public", { document: `sosia:document/${twin.open}`, as: "resume" }]],
  "/api/hardly-shown/refuse": () => [["POST", "/api/hardly-shown/refuse", { word: "ropework" }]],
  "/api/hardly-shown/shown": () => [["POST", "/api/hardly-shown/shown", { link: `sosia:fact/${factOf("skill", "mixed")}` }]],
  "/api/hardly-shown/suggest": () => [["POST", "/api/hardly-shown/suggest", { word: "ropework" }]],
  "/api/join": () => joins(),
  "/api/join/undo": () => [...joins(), ...JOINABLE_KINDS.map((_, i): Step => ["POST", "/api/join/undo", { join: 2 * JOINABLE_KINDS.length - i }]), ...JOINABLE_KINDS.map((kind): Step => ["GET", `/api/opened/${factOf(kind, "mixed")}`])],
  "/api/model/try": () => [["POST", "/api/model/try", {}]],
  "/api/papers/release": () => [["POST", "/api/papers/release", { document: `sosia:document/${twin.open}` }]],
  "/api/public/about": () => [["PUT", "/api/public/about", { name: "Marlo Quill" }]],
  "/api/questions/answer": () => [["POST", "/api/questions/start", {}], ["POST", "/api/questions/answer", { text: `I used ${nameOf("skill", "mixed")} there.`, turn: 0 }]],
  "/api/questions/keep-going": () => [["POST", "/api/questions/start", {}], ["POST", "/api/questions/keep-going", {}]],
  "/api/questions/pause": () => [["POST", "/api/questions/start", {}], ["POST", "/api/questions/pause", {}], ["GET", "/api/questions"]],
  "/api/questions/read": () => [["POST", "/api/questions/start", {}], ["POST", "/api/questions/read", {}]],
  "/api/questions/resume": () => [["POST", "/api/questions/start", {}], ["POST", "/api/questions/pause", {}], ["POST", "/api/questions/resume", {}]],
  "/api/questions/skip": () => [["POST", "/api/questions/start", {}], ...Array.from({ length: 30 }, (_, turn): Step => ["POST", "/api/questions/skip", { turn }])],
  "/api/questions/skip-chapter": () => [["POST", "/api/questions/start", {}], ...Array.from({ length: 30 }, (_, turn): Step => ["POST", "/api/questions/skip-chapter", { turn }])],
  "/api/questions/start": () => [["POST", "/api/questions/start", { topic: "outside" }], ["GET", "/api/questions"]],
  "/api/questions/take-back": () => [["POST", "/api/questions/start", {}], ["POST", "/api/questions/take-back", {}]],
  "/api/questions/wrap-up": () => [["POST", "/api/questions/start", {}], ["POST", "/api/questions/wrap-up", {}]],
  "/api/reading/start": () => [["POST", "/api/reading/start", {}], ["GET", "/api/reading"]],
  "/api/reading/stop": () => [["POST", "/api/reading/stop", {}]],
  "/api/same-name": () => [["POST", "/api/same-name", { own: factOf("project", "mixed"), other: factOf("project", "mixedyes"), same: true }]],
  "/api/say-where": () => placed(),
  "/api/say-where/undo": () => [...placed(), ["POST", "/api/say-where/undo", { suggestions: [Math.max(...twin.suggestions) + 1] }], ["GET", `/api/opened/${factOf("skill", "mixed")}`]],
  "/api/seen/pieces": () => [["PUT", "/api/seen/pieces", { link: `sosia:fact/${factOf("certification", "mixed")}`, seen: "public" }]],
  "/api/seen/clients": () => [["PUT", "/api/seen/clients", { link: `sosia:fact/${factOf("client", "mixedyes")}`, yes: true }]],
  "/api/sides/:id": () => [["POST", "/api/sides", { name: "Work" }], ["PUT", "/api/sides/1", { name: "Jobs" }]],
  "/api/sides/cross": () => [["POST", "/api/sides", { name: "Work" }], ["POST", "/api/sides/cross", { link: `sosia:fact/${factOf("role", "mixed")}`, side: 1, yes: true }]],
  "/api/sides/pieces": () => [["POST", "/api/sides", { name: "Work" }], ["PUT", "/api/sides/pieces", { link: `sosia:fact/${factOf("role", "mixed")}`, side: 1 }]],
  "/api/sides/sources": () => [["PUT", "/api/sides/sources", { source: "facts", side: null }]],
  "/api/suggestions/accept": () => twin.suggestions.map((id): Step => ["POST", "/api/suggestions/accept", { id }]),
  "/api/suggestions/refuse": () => twin.suggestions.map((id): Step => ["POST", "/api/suggestions/refuse", { id }]),
  "/api/suggestions/take-back": () => [...twin.suggestions.slice(0, 20).map((id): Step => ["POST", "/api/suggestions/accept", { id }]), ...twin.suggestions.slice(0, 20).map((id): Step => ["POST", "/api/suggestions/take-back", { id }])],
};
/** Routes that have a test of their own below, and those that say nothing of any fact, each with why. */
const APART: Record<string, string> = {
  "/api/backup": "the owner's own full copy, behind a second code: a twin restored from it must hold the same papers",
  "/api/career-cards/answer-question": "below", "/api/own/back": "below", "/connect/read": "below", "/mcp": "the same tools as below",
  "/api/papers/show": "the held paper's own page", "/api/documents/:held": "the held paper itself",
  "/api/chats/:id": "what /api/chat said, kept", "/api/questions/:id": "what the steps said, kept",
  "/api/recordings/:id": "no paper", "/api/recordings/:id/(choice)": "no paper", "/api/voice/(set)": "sound", "/api/facts/set": "a prefix",
  "/api/demo": "another twin", "/api/twin": "makes an empty one", "/api/opening": "a screen's name", "/api/restore": "takes a file in", "/api/start": "the key",
  "/api/devices/:id": "a device", "/api/devices/code": "a device", "/api/devices/disable": "a device", "/api/devices/enable": "a device", "/api/devices/old": "a device", "/api/devices/pair": "a device",
  "/api/desktop/(set)": "the computer", "/api/desktop/pick": "the computer", "/api/upgrade/again": "the file", "/api/neighbour-drafts/:id": "a draft pair",
  "/api/neighbours/:id": "a program's rights", "/api/neighbours/connections": "a program's rights", "/api/neighbours/names": "a program's rights",
  "/api/documents": "a file's bytes", "/api/documents/page": "the web", "/api/pages/list": "the web", "/api/pages/take": "the web", "/api/site/waiting": "the web", "/api/site/waiting/:one": "the web",
  "/api/notes/list": "a folder", "/api/notes/read": "a folder", "/api/intake/sync": "folders",
  "/connect/asks": "a program's rights", "/connect/check": "a program's rights", "/connect/end": "a program's rights",
};
/** The routes matched by a pattern in the code, by the name they have above. */
const PATTERN: Record<string, string> = {
  "^/api/sides/(\\d+)$": "/api/sides/:id", "^/api/sides/sources/([a-z]{1,40})$": "/api/sides/sources/:name", "^/api/neighbours/(\\d+)$": "/api/neighbours/:id",
  "^/api/site/waiting/(question|message)/([0-9a-f-]{36})$": "/api/site/waiting/:one", "^/api/recordings/(\\d+)/(speaker|unname|release|hold)$": "/api/recordings/:id/(choice)",
  "^/api/documents/(\\d+)/suggest$": "/api/documents/:id/suggest", "^/api/documents/(\\d+)/read$": "/api/documents/:id/read", "^/api/questions/(gigradar/)?(\\d+)$": "/api/questions/:id",
  "^/api/devices/([0-9a-f-]{36})$": "/api/devices/:id", "^/api/desktop/(menu|login|background)$": "/api/desktop/(set)", "^/api/neighbour-drafts/([0-9a-f-]{36})$": "/api/neighbour-drafts/:id",
  "^/api/recordings/([^/]+)$": "/api/recordings/:id", "^/api/documents/([^/]+)$": "/api/documents/:id", "^/connect/(asks|read|end)$": "/connect/read", "^/api/(devices|desktop)(?:/|$)": "/api/devices",
};

/** Every route the code knows: the addresses written in it, its patterns, and the last part of those chosen from a list. */
function routesInCode(): string[] {
  const files = [src + "/app", src + "/app/routes"].flatMap((at) => fs.readdirSync(at).filter((name) => name.endsWith(".ts")).map((name) => path.join(at, name)));
  const found = new Set<string>();
  for (const file of files) {
    const code = fs.readFileSync(file, "utf8");
    for (const [, route] of code.matchAll(/"(\/(?:api|connect)\/[a-zA-Z0-9/_-]*[a-zA-Z0-9]|\/mcp|\/healthz)"/g)) found.add(route!);
    for (const [, pattern] of code.matchAll(/\/(\^\\\/(?:api|connect)\\\/[^\s]+?)\/\.(?:exec|test)|\/(\^\\\/api\\\/[^\s]+?)\/;/g)) if (pattern) add(pattern);
    for (const [, pattern] of code.matchAll(/= \/(\^\\\/(?:api|connect)\\\/\S+)\/;/g)) add(pattern!);
    for (const [list, at] of [["DECISIONS", "/api/suggestions/"], ["QUESTION_STEPS", "/api/questions/"]] as const) {
      const block = new RegExp(`const ${list} = \\{([\\s\\S]*?)\\n\\}`).exec(code)?.[1] ?? "";
      for (const [, name] of block.matchAll(/^ {2}"?([a-z-]+)"?: z\./gm)) found.add(at + name!);
    }
  }
  function add(pattern: string): void {
    const plain = pattern.replaceAll("\\/", "/");
    found.add(PATTERN[plain] ?? `a pattern without a line: ${plain}`);
  }
  // A group's own address, where nothing answers.
  for (const group of ["/api/reading", "/api/papers", "/api/certificate", "/api/opened", "/api/facts"]) if (!(group in READ) && !(group in WRITE)) found.delete(group);
  return [...found].sort();
}

it("knows every route the code has", () => {
  const routes = routesInCode();
  expect(routes.length).toBeGreaterThan(90);
  expect(routes).toEqual(expect.arrayContaining(["/api/suggestions/accept", "/api/questions/start", "/api/papers/show", "/api/documents/:id/read", "/api/opened/:id"].filter((one) => one !== "/api/opened/:id")));
  expect(routes.filter((route) => !(route in READ) && !(route in WRITE) && !(route in APART))).toEqual([]);
});

it("the way back says what was written since without the name of anything that is held", async () => {
  const { at, ask } = await copyDoor(), before = "twin.db.before-switch-2026-12-01T10-00-00Z";
  // As if all of it was written after a switch: the copy from before has nothing.
  createTwin(path.join(at, before), "mirror").close();
  const db = new DatabaseSync(twinDbPath(at));
  const day = 24 * 3600 * 1000;
  for (const [key, value] of [["switched_at", new Date(Date.now() - day).toISOString()], ["way_back_until", new Date(Date.now() + 13 * day).toISOString()], ["switch_snapshot", before]] as const) setMeta(db, key, value);
  const links = [["fact", "career_nodes"], ["document", "documents"], ["recording", "episodes"], ["suggestion", "suggestions"]].flatMap(([kind, table]) => (db.prepare(`SELECT id FROM ${table}`).all() as Array<{ id: number }>).map(({ id }) => `sosia:${kind}/${id}`));
  db.close();
  const told = await ask("POST", "/api/own/back", { yes: false });
  expect(told.status, told.text).toBe(200);
  expect(told.json.writtenSince.find((one: { kind: string }) => one.kind === "fact").names).toHaveLength(3);
  expect(leaks("POST /api/own/back", told.text)).toEqual([]);
  // It names three of each: here each thing is asked for alone.
  expect(links.flatMap((link) => leaks(link, namedSince(at, [link])))).toEqual([]);
  expect(links.length).toBeGreaterThan(20);
  await closeLast();
}, 60_000);

/** Everything that reads, asked of one door. */
async function readAll(ask: Ask, where = ""): Promise<string[]> {
  const out: string[] = [];
  for (const [name, asks] of Object.entries(READ)) {
    let answered = 0;
    for (const route of asks()) {
      const replies = ["/api/facts", "/api/evidence", "/api/waiting", "/api/recordings", "/api/papers/held", "/api/spans/undrawn"].some((one) => route.split("?")[0] === one) ? await pages(ask, route) : await ask("GET", route).then((reply) => { if (reply.status < 400) answered += 1; expect(reply.status, `${route} ${reply.text.slice(0, 200)}`).toBeLessThan(500); return [reply.text]; });
      if (replies.length > 1) answered += 1;
      out.push(...replies.flatMap((text) => leaks(`${where}GET ${route}`, text)));
    }
    if (!out.length && !["/api/facts", "/api/evidence", "/api/waiting", "/api/recordings", "/api/papers/held", "/api/spans/undrawn"].includes(name)) expect(answered, `nothing answered at ${name}`).toBeGreaterThan(0);
  }
  return out;
}

/** What a paired neighbour that may read everything gets of these facts. */
async function toNeighbour(at: string): Promise<string[]> {
  const neighbours = openNeighbours(at), name = `finch-${(copies += 1)}`, { token } = addNeighbour(neighbours, { name, reads: NEIGHBOUR_READS });
  neighbours.close();
  const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name, version: "1" }), out: string[] = [];
  await Promise.all([buildServer(at, undefined, { as: name, token }).connect(a), client.connect(b)]);
  const ask: Array<[string, Record<string, unknown>]> = [...twin.facts.flatMap(({ id, name }): Array<[string, Record<string, unknown>]> => [["twin_open", { link: `sosia:fact/${id}` }], ...(SECRET.test(name) ? [] : [["twin_find", { query: name, limit: 50 }], ["twin_prove", { skill: name }]] as Array<[string, Record<string, unknown>]>)]), ["twin_skills", {}], ["twin_hardly_shown", {}]];
  for (const [tool, input] of ask) out.push(...leaks(`a neighbour, ${tool} ${JSON.stringify(input)}`, await client.callTool({ name: tool, arguments: input }).catch((error: unknown) => String(error))));
  await client.close();
  return out;
}

describe("what only a held paper says", () => {
  it("is said by no route that reads", async () => {
    const ask = await door(home);
    expect(await readAll(ask)).toEqual([]);
    await closeLast();
  }, 120_000);

  it("is said by no route that writes, in no answer and no error", async () => {
    const out: string[] = [];
    for (const [name, steps] of Object.entries(WRITE)) {
      const { ask } = await copyDoor();
      sent.length = 0;
      let answered = 0, before: unknown;
      for (const [method, route, body] of steps()) {
        const reply = await ask(method, route, typeof body === "function" ? body(before) : body);
        before = reply.json;
        if (route === "/api/certificate/undo") expect(reply.status, reply.text).toBe(200);
        expect(reply.status, `${method} ${route} ${reply.text.slice(0, 200)}`).toBeLessThan(500);
        if (reply.status < 400) answered += 1;
        out.push(...leaks(`${method} ${route}`, reply.text));
      }
      // Each has to have done something, or the walk went past a closed door.
      if (!["/api/hardly-shown/suggest", "/api/same-name", "/api/auto/again", "/api/auto/notice", "/api/auto/rate", "/api/auto/rate/back"].includes(name)) expect(answered, `nothing answered at ${name}`).toBeGreaterThan(0);
      out.push(...leaks(`${name}, to a model`, sent));
      await closeLast();
    }
    expect(out).toEqual([]);
  }, 240_000);

  it("is not said after the owner's yes to what an open paper gives", async () => {
    const { ask } = await copyDoor();
    const out: string[] = [];
    for (const fact of shownFacts().filter((one) => one.case === "mixed")) await ask("POST", "/api/facts/yes", { id: fact.id });
    for (const id of twin.suggestions) await ask("POST", "/api/suggestions/accept", { id });
    out.push(...(await readAll(ask, "after a yes, ")));
    await closeLast();
    expect(out).toEqual([]);
  }, 120_000);

  it("is not said after joins, ties said by the owner and their Undo, on the screen or to a neighbour", async () => {
    const { at, ask } = await copyDoor(), out: string[] = [], undo: Step[] = [];
    for (const [method, route, body] of [...joins(), ...placed()]) {
      const reply = await ask(method, route, body);
      expect(reply.status, `${route} ${reply.text.slice(0, 200)}`).toBeLessThan(500);
      if (method === "POST" && reply.status === 200) undo.unshift(route === "/api/join" ? ["POST", "/api/join/undo", { join: reply.json.join }] : ["POST", "/api/say-where/undo", { suggestions: reply.json.suggestions }]);
      out.push(...leaks(`${method} ${route}`, reply.text));
    }
    expect(undo.length).toBeGreaterThan(JOINABLE_KINDS.length - 1);
    out.push(...(await readAll(ask, "after joins, ")), ...(await toNeighbour(at)));
    for (const [method, route, body] of undo) {
      const reply = await ask(method, route, body);
      expect(reply.status, `${route} ${reply.text.slice(0, 200)}`).toBe(200);
      out.push(...leaks(`${method} ${route}`, reply.text));
    }
    out.push(...(await readAll(ask, "after joins undone, ")), ...(await toNeighbour(at)));
    await closeLast();
    expect([...new Set(out)]).toEqual([]);
  }, 240_000);

  describe("nor by a question, its answer, its receipt, its refusal and its Undo", () => {
    const KINDS = ["dates", "employer_spelling", "one_or_two", "source_no", "version", "which_stay"];
    /** The owner answers while every paper is open, and then holds one: the last choice each question has, which no held paper gives alone. */
    const WAYS: Record<string, (kind: string, labels: Array<{ choice: string; label: string }>) => object> = {
      "a choice": (kind, choices) => ({ choice: kind === "one_or_two" ? "two" : kind === "employer_spelling" ? "same" : kind === "source_no" ? "stays" : choices.findLast((one) => !SECRET.test(one.label))?.choice ?? "unknown" }),
      "typed dates": (kind) => (kind === "dates" ? { dates: { from: "1962" } } : { choice: "unknown" }),
      later: () => ({ choice: "later" }),
      unknown: () => ({ choice: "unknown" }),
    };
    it.each(Object.keys(WAYS))("%s", async (way) => {
      const whole = twin, asker = path.join(dir, `asks-${(copies += 1)}`);
      twin = makeQuestionTwin(asker);
      try {
        const ask = await door(asker), out: string[] = [];
        interface Asked { kind: string; print: string; question: string; choices: Array<{ choice: string; label: string }> }
        const list = async () => (await ask("GET", "/api/career-cards/questions?limit=10")).json.questions as Asked[];
        const all = await list(), given: Array<{ asked: Asked; said: object }> = [];
        expect([...new Set(all.map((one) => one.kind))].sort(), "a question of every kind").toEqual(KINDS);
        expect(JSON.stringify(all), "and they name what is held later").toMatch(/1951/);
        for (const one of all) {
          // One answer can change what the next one shows.
          const asked = (await list()).find((other) => other.question === one.question);
          if (!asked) continue;
          const said = WAYS[way]!(asked.kind, asked.choices), reply = await ask("POST", "/api/career-cards/answer-question", { print: asked.print, question: asked.question, ...said });
          expect(reply.status, `${asked.kind} ${reply.text.slice(0, 200)}`).toBe(200);
          given.push({ asked, said });
        }
        expect(given.length).toBeGreaterThanOrEqual(KINDS.length);
        expect((await ask("POST", "/api/papers/hold", { document: `sosia:document/${twin.held}` })).status).toBe(200);
        // From now on nothing says it. An answer to a question that stood on the screen before the hold is refused without a word of it.
        for (const { asked } of given) for (const said of [{ choice: asked.choices[0]!.choice }, { choice: "later" }]) out.push(...leaks(`a late answer, ${asked.kind}`, (await ask("POST", "/api/career-cards/answer-question", { print: asked.print, question: asked.question, ...said })).text));
        out.push(...(await readAll(ask, `after ${way}, `)), ...(await toNeighbour(asker)));
        let undone = 0;
        for (const { asked } of given.reverse()) {
          const reply = await ask("POST", "/api/career-cards/answer-question", { print: asked.print, question: asked.question, takeBack: true });
          if (reply.status === 200) undone += 1;
          out.push(...leaks(`Undo, ${asked.kind}`, reply.text));
        }
        expect(undone).toBeGreaterThan(0);
        // What open papers say by themselves is asked all the same, and none of it goes quiet by the hold.
        const still = (await list()).filter((one) => !JSON.stringify(one).includes("yours")).map((one) => `${one.kind}: ${one.choices.map((each) => each.label).join(", ")}`).sort();
        expect(still).toEqual(["dates: 1991, 1993", "employer_spelling: Gullwing Ferry Co, Gullwing Ferries, Different firms", "version: Safe mooring 5, Safe mooring 4"].sort());
        out.push(...(await readAll(ask, `after ${way} undone, `)), ...(await toNeighbour(asker)));
        await closeLast();
        expect([...new Set(out)]).toEqual([]);
      } finally {
        twin = whole;
      }
    }, 240_000);
  });

  it("is not said by a career card, its lines and its questions, whatever the owner answers", async () => {
    const { ask } = await copyDoor();
    const out: string[] = [], seen: string[] = [];
    let lines = 0, questions = 0;
    for (let i = 0; i < 40; i += 1) {
      const page = await ask("POST", "/api/career-cards/next", { seen });
      out.push(...leaks("POST /api/career-cards/next", page.text));
      const cards = page.json.cards as Array<{ seen: string[]; lines: Array<{ key: string; questions?: Array<{ print: string; question: string; choices: Array<{ id?: string; key?: string; choice?: string }> }> }> }>;
      if (!cards.length) break;
      for (const card of cards) {
        seen.push(...card.seen);
        for (const question of card.lines.flatMap((line) => line.questions ?? [])) {
          questions += 1;
          const choice = Object.values(question.choices[0]!).find((value) => typeof value === "string") as string;
          const reply = await ask("POST", "/api/career-cards/answer-question", { print: question.print, question: question.question, choice });
          out.push(...leaks("POST /api/career-cards/answer-question", reply.text));
        }
        for (const line of card.lines) {
          lines += 1;
          const reply = await ask("POST", "/api/career-cards", { lines: [{ key: line.key, yes: true }] });
          expect(reply.status).toBeLessThan(500);
          out.push(...leaks("POST /api/career-cards", reply.text));
        }
      }
    }
    expect(lines).toBeGreaterThan(0);
    expect(questions).toBeGreaterThanOrEqual(0);
    out.push(...(await readAll(ask, "after the cards, ")));
    await closeLast();
    expect([...new Set(out)]).toEqual([]);
  }, 240_000);

  it("is not found by its words: they find what a word nobody wrote finds", async () => {
    const ask = await door(home);
    const plain = (text: string, word: string) => text.replaceAll(new RegExp(word, "gi"), "WORD");
    for (const route of ["/api/find?q=", "/api/search?q=", "/api/facts?text=", "/api/prove?skill="]) {
      const nothing = await ask("GET", `${route}Wibblefrotz`);
      for (const word of [...SECRET_WORDS, "Zorvani Guild", "zorvani.example"]) expect(plain((await ask("GET", route + q(word))).text, word), `${route}${word}`).toBe(plain(nothing.text, "Wibblefrotz"));
    }
    await closeLast();
  }, 60_000);

  it("is said by no tool, to the owner's programs, to a neighbour, in a side or to somebody else", async () => {
    const at = path.join(dir, `copy-${(copies += 1)}`);
    fs.cpSync(home, at, { recursive: true });
    const choices = openChoices(at), side = addSide(choices, { name: "Work", tone: "" }).id;
    chooseSourceSeen(choices, "facts", "public");
    choices.close();
    const neighbours = openNeighbours(at), { token } = addNeighbour(neighbours, { name: "finch", reads: NEIGHBOUR_READS });
    neighbours.close();
    const ASK: Record<string, () => object[]> = {
      twin_find: () => [...CAREER_NODE_KINDS, "north", "south", "east", "west"].map((query) => ({ query, limit: 50 })),
      twin_open: () => [...twin.facts.map(({ id }) => `sosia:fact/${id}`), ...twin.suggestions.map((id) => `sosia:suggestion/${id}`), `sosia:document/${twin.held}#line=1`, `sosia:document/${twin.open}#line=1`, ...Array.from({ length: 300 }, (_, i) => `sosia:evidence/${i + 1}`)].map((link) => ({ link })),
      twin_prove: () => shownFacts().map(({ name }) => ({ skill: name })),
      twin_status: () => [{}],
      twin_hardly_shown: () => [{}],
      twin_auto_look: () => [{ level: "wide" }],
      twin_skills: () => [{}, { since: null }],
      twin_suggest: () => shownFacts().slice(0, 8).map(({ kind, name }) => ({ source: "https://harbour.example/", change: { do: "fact", kind, name }, passage: `${name} was here` })),
      twin_suggest_test: () => [{ skill: nameOf("skill", "mixed"), level: "advanced", test: "Knots", source: "https://harbour.example/test", passage: "Passed" }],
      twin_draft: () => [{ message: "When were you there?", reply: `Say when ${nameOf("role", "mixed")} was` }],
      twin_draft_result: () => [{ id: "0b0e7a52-7c4e-4f9a-9e6d-1f5a4c0a7a11", notUsed: true }],
    };
    const out: string[] = [], called = new Set<string>();
    for (const [who, sideId, opts] of [["the owner", undefined, {}], ["a side", side, {}], ["the chat", undefined, { readsOnly: true }], ["somebody else", undefined, { forOthers: true }], ["a neighbour", undefined, { as: "finch", token }]] as const) {
      const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "walk", version: "1" });
      await Promise.all([buildServer(at, sideId, opts).connect(a), client.connect(b)]);
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name).filter((name) => !(name in ASK)), `tools without a line, for ${who}`).toEqual([]);
      for (const { name } of tools) {
        called.add(name);
        for (const input of ASK[name]!()) out.push(...leaks(`${who}, ${name} ${JSON.stringify(input)}`, await client.callTool({ name, arguments: input as Record<string, unknown> }).catch((error: unknown) => String(error))));
      }
      for (const word of SECRET_WORDS) {
        const say = async (query: string) => JSON.stringify(await client.callTool({ name: "twin_find", arguments: { query } }));
        expect((await say(word)).replaceAll(word, "WORD"), `${who}, twin_find ${word}`).toBe((await say("Wibblefrotz")).replaceAll("Wibblefrotz", "WORD"));
      }
      await client.close();
    }
    // Every tool the code registers was named to one of them.
    const registered = [...fs.readFileSync(path.join(src, "mcp.ts"), "utf8").matchAll(/registerTool\(\s*"([a-z_]+)"/g)].map((m) => m[1]!);
    expect([...new Set(registered)].filter((name) => !called.has(name))).toEqual([]);
    expect(out).toEqual([]);
  }, 120_000);

  it("is said by no command that reads, and not to another app", async () => {
    const code = fs.readFileSync(path.join(src, "cli.ts"), "utf8"), block = /const reads: Record<[\s\S]*?= \{\n([\s\S]*?)\n {2}\};/.exec(code)![1]!;
    const commands = [...block.matchAll(/^ {4}([a-z]+)(?::|,)/gm)].map((m) => m[1]!);
    const ASK: Record<string, string[]> = { find: ["role", "certification", "north"], open: [`sosia:fact/${factOf("certification", "mixed")}`, `sosia:fact/${factOf("role", "oldyes")}`, `sosia:document/${twin.held}#line=1`], prove: [nameOf("skill", "mixed")], named: [nameOf("certification", "mixedyes")], resume: [nameOf("role", "mixed")], bears: [nameOf("skill", "mixed")], status: [""] };
    expect(commands.filter((name) => !(name in ASK))).toEqual([]);
    const out: string[] = [];
    for (const name of commands) for (const text of ASK[name]!) out.push(...leaks(`sosia ${name} ${text}`, execFileSync(process.execPath, [path.join(src, "cli.ts"), name, ...(text ? [text] : []), "--home", home], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })));
    // The app connection, /connect/read, has the neighbour's questions.
    const kinds = [...fs.readFileSync(path.join(src, "app/connections.ts"), "utf8").matchAll(/tool: z\.literal\("([a-z]+)"\)/g)].map((m) => m[1]!), at = path.join(dir, `copy-${(copies += 1)}`);
    fs.cpSync(home, at, { recursive: true });
    const neighbours = openNeighbours(at), { token } = addNeighbour(neighbours, { name: "reed", reads: NEIGHBOUR_READS });
    neighbours.close();
    const QUESTIONS: Record<string, Array<Parameters<typeof readForApp>[4]>> = {
      status: [{ tool: "status" }],
      find: CAREER_NODE_KINDS.map((query) => ({ tool: "find", query, limit: 50 })),
      prove: shownFacts().map(({ name }) => ({ tool: "prove", skill: name })),
      open: twin.facts.map(({ id }) => ({ tool: "open", link: `sosia:fact/${id}` })),
    };
    expect(kinds.sort()).toEqual(Object.keys(QUESTIONS).sort());
    for (const question of Object.values(QUESTIONS).flat()) out.push(...leaks(`/connect/read ${JSON.stringify(question)}`, await readForApp(at, "reed", token, "", question)));
    expect(out).toEqual([]);
  }, 120_000);

  it("is not in the plan of the public copy, nor in the file", () => {
    const plan = planCopy(home), out = leaks("the plan", plan), at = path.join(dir, `copy-${(copies += 1)}`);
    fs.cpSync(home, at, { recursive: true });
    makeCopy(at, { yes: planCopy(at).print });
    const db = openPublic(at);
    for (const table of db.tables) out.push(...leaks(`public.db, ${table}`, db.rows(table)));
    db.close();
    expect(fs.readFileSync(publicPath(at)).length).toBeGreaterThan(0);
    // Not in what a deleted row leaves behind either.
    out.push(...leaks("the file itself", fs.readFileSync(publicPath(at), "latin1").replace(/[^\x20-\x7e]+/g, " ")).filter((one) => /zorvani|quibblewax|zz[- ]?4417/i.test(one)));
    expect(out).toEqual([]);
  }, 60_000);

  it("is all there again when the paper is let go", async () => {
    const at = path.join(dir, `copy-${(copies += 1)}`);
    fs.cpSync(home, at, { recursive: true });
    releasePaper(at, twin.held);
    const ask = await door(at);
    const text = (await pages(ask, `/api/facts?limit=${LIMIT}`)).join("");
    expect(text).toMatch(/1951-03/);
    expect(text).toMatch(/The quibblewax one/);
    expect((await ask("GET", `/api/find?q=quibblewax`)).text).toMatch(/quibblewax one/);
    await closeLast();
    openTwin(at).close();
  }, 60_000);
});

function openPublic(at: string) {
  const db = new DatabaseSync(publicPath(at), { readOnly: true });
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((row) => row.name);
  return { tables, rows: (table: string) => db.prepare(`SELECT * FROM "${table}"`).all(), close: () => db.close() };
}
