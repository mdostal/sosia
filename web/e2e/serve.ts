// Starts the real server on a made-up twin for one e2e scenario and prints
// where it is. Never a real twin: every home is a new temp folder.
// Run as: node web/e2e/serve.ts <scenario>
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { Session } from "../../src/app/launch.ts";
import { startServer } from "../../src/app/server.ts";
import { installed } from "../../src/app/installed.ts";
import { makeDemo } from "../../src/demo.ts";
import type { Engine } from "../../src/model/chat.ts";
import { saveModel } from "../../src/model/config.ts";
import { addCareerEvidence, upsertCareerNode } from "../../src/graph/store.ts";
import { markOpeningSeen } from "../../src/first-run.ts";
import { createTwin, setMeta, TWIN_FORMAT, twinDbPath } from "../../src/home.ts";
import { addDocument, suggest } from "../../src/record.ts";
import { upgradeTwin } from "../../src/upgrade.ts";
import { addDeck } from "../../src/voice/cards.ts";
import { openVoice } from "../../src/voice/store.ts";
import { NOTES_NAME, READER_MODEL, READER_SUGGESTIONS } from "./journey-material.ts";
import { VOICE_DECK } from "./voice-deck.ts";
import { DISPUTED, SUGGESTED } from "./waits.ts";

// "first": a clean computer, the opening not seen yet. "none": no twin, the opening already seen.
// "journey": a clean computer like "first", with a stand-in reader at an address of its own (journey.spec.ts).
export const SCENARIOS = ["desktop", "demo", "mirror", "first", "none", "empty", "newer", "html", "models", "forty", "chat", "waiting", "waiting-mirror", "voice", "voice-none", "journey", "updated"] as const;
export type Scenario = (typeof SCENARIOS)[number];
/** Made-up skills for the "forty" scenario: 44 of them, more than the map's 40. */
export const FORTY = [
  "Wheel truing", "Frame geometry", "Fillet brazing", "TIG welding", "Tube mitring", "Dropout alignment", "Jig building", "Paint prep",
  "Powder coating", "Thread chasing", "Headset facing", "Bottom bracket reaming", "Spoke tension", "Rim taping", "Hub servicing", "Cable routing",
  "Hydraulic bleeding", "Saddle fitting", "Customer fitting sessions", "Workshop bookkeeping", "Parts ordering", "Supplier calls", "Pricing quotes", "Teaching evening classes",
  "Photography", "Writing build notes", "Lathe work", "Milling", "CAD drawings", "Steel", "Titanium", "Carbon repair",
  "Shop safety", "Shipping crates", "Rust", "TypeScript", "SQL", "Mentoring apprentices", "Wheel building for tandem bicycles", "Go",
  "Bash", "Kanban boards", "Event stalls", "Brake tuning",
];
export const HTML_NAME = '<img src=x onerror="window.__pwned=1">Brazing';

const scenario = (process.argv[2] ?? "demo") as Scenario;
if (!SCENARIOS.includes(scenario)) throw new Error(`No such scenario: ${scenario}`);

const home = fs.mkdtempSync(path.join(os.tmpdir(), `sosia-e2e-${scenario}-`));
// The made-up twin to look at lives beside it, in a folder of its own, made when it is asked for.
const demoParent = fs.mkdtempSync(path.join(os.tmpdir(), `sosia-e2e-${scenario}-demo-`));
const demoHome = path.join(demoParent, "sosia-demo");
if (scenario === "demo" || scenario === "models" || scenario === "chat" || scenario === "voice" || scenario === "voice-none") makeDemo({ home, mode: "own" });
// The owner's own Portunus is never asked by a test: "models" has a made-up one, the rest have none (PANT-4636).
process.env.SOSIA_PORTUNUS = "off";
if (scenario === "models") {
  const command = path.join(demoParent, "portunus");
  const keys = [["made-up-anthropic", "For the made-up bicycle shop"], ["made-up-anthropic-with-a-very-long-name-for-the-second-workshop", ""]].map(([name, description]) => ({ name, description, provider: "anthropic", state: "enabled" }));
  fs.writeFileSync(command, `#!/bin/sh\ncat <<'KEYS'\n${JSON.stringify(keys)}\nKEYS\n`, { mode: 0o700 });
  process.env.SOSIA_PORTUNUS = command;
}
if (scenario === "mirror") makeDemo({ home, mode: "mirror" });
if (scenario === "empty" || scenario === "newer") {
  const db = createTwin(twinDbPath(home), "own");
  if (scenario === "newer") db.exec("PRAGMA user_version = 99");
  db.close();
}
if (scenario === "html") {
  // A twin of its own, so the made-up fact is the first one waiting.
  createTwin(twinDbPath(home), "own").close();
  const db = new DatabaseSync(twinDbPath(home));
  const node = upsertCareerNode({ kind: "skill", name: HTML_NAME, summary: "<script>window.__pwned=2</script>" }, { db });
  addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: "notes.txt", passage: "<b onclick=\"window.__pwned=3\">said</b> in a note" }, { db });
  db.close();
}

if (scenario === "forty") {
  // More made-up skills than the map shows at once, some with long names, each in a few made-up notes.
  createTwin(twinDbPath(home), "own").close();
  const db = new DatabaseSync(twinDbPath(home));
  FORTY.forEach((name, i) => {
    const node = upsertCareerNode({ kind: "skill", name, summary: null }, { db });
    const times = Math.max(1, Math.ceil((FORTY.length - i) / 5));
    for (let j = 0; j < times; j += 1) addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `notes-${(i + j) % 9}.txt`, passage: `${name} came up in note ${j}.` }, { db });
  });
  db.close();
}

if (scenario === "waiting" || scenario === "waiting-mirror") {
  // Ten made-up suggestions from a made-up note, and one skill two sources disagree about.
  createTwin(twinDbPath(home), "own").close();
  const db = new DatabaseSync(twinDbPath(home));
  const node = upsertCareerNode({ kind: "skill", name: DISPUTED.name, summary: null }, { db });
  addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: "club-notes.txt", passage: DISPUTED.onFile }, { db });
  db.close();
  const note = addDocument(home, { name: "workshop-notes.txt", text: SUGGESTED.map((name) => `Did ${name.toLowerCase()} this week.`).join("\n") });
  SUGGESTED.forEach((name, i) =>
    suggest(home, { source: `${note.link}#line=${i + 1}`, change: { do: "fact", kind: "skill", name }, passage: `Did ${name.toLowerCase()} this week.`, place: `line ${i + 1}` }),
  );
  suggest(home, { source: "https://letters.example/a-made-up-letter", change: { do: "evidence", kind: "skill", name: DISPUTED.name, stance: "denies" }, passage: DISPUTED.against });
  if (scenario === "waiting-mirror") {
    // The same twin, then made a mirror: what waits is shown, nothing can be decided.
    const mirror = new DatabaseSync(twinDbPath(home));
    setMeta(mirror, "mode", "mirror");
    mirror.close();
  }
}

// "updated": the demo twin, brought from an older format, and then a paper and a held paper more (rt-44).
if (scenario === "updated") {
  makeDemo({ home, mode: "own" });
  const change = (sql: string) => {
    const db = new DatabaseSync(twinDbPath(home));
    db.exec(sql);
    db.close();
  };
  change(`DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version = ${TWIN_FORMAT - 1};`);
  upgradeTwin(home, { now: new Date("2027-01-04T12:00:00Z") });
  addDocument(home, { name: "raku-notes.txt", text: "I fire raku in the pit." });
  change("CREATE TABLE IF NOT EXISTS paper_holds (hash TEXT PRIMARY KEY, state TEXT NOT NULL); INSERT INTO paper_holds (hash, state) VALUES ('made-up', 'held');");
}

// "voice": the demo twin with twelve made-up cards about how its owner sounds. "voice-none": no cards.
if (scenario === "voice") {
  const voice = openVoice(home);
  addDeck(voice, Buffer.from(JSON.stringify(VOICE_DECK)));
  voice.close();
}

// "chat": the demo twin with a model chosen, and a scripted model instead of a real one. It picks
// what to say from the owner's last question and links only what the twin's own tools gave it.
const OUTSIDE = { picture: "https://shop.example/frame.png", link: "https://shop.example/frames" };
const scripted: Engine = {
  async *run({ said, tools, signal }) {
    const question = said.filter((turn) => turn.by === "owner").at(-1)?.text ?? "";
    const link = tools.find({ query: "TypeScript" }).passages[0]?.link ?? "sosia:none";
    if (/wait/i.test(question)) {
      yield "Part of the answer. ";
      await new Promise<void>((resolve) => (signal.aborted ? resolve() : signal.addEventListener("abort", () => resolve(), { once: true })));
      return;
    }
    if (/shop/i.test(question)) {
      yield `They write TypeScript every day (${link}). `;
      yield `Here is a picture ![a made-up frame](${OUTSIDE.picture}) from [the shop](${OUTSIDE.link}).`;
      return;
    }
    yield `They write TypeScript every day (${link}). `;
    yield "They are faster than most builders.";
  },
};
if (scenario === "chat") saveModel(home, { provider: "ollama", model: "made-up-large:8b" });

// Where the window looks for Ollama. Never the real one on 11434: a port that
// was just closed (nothing there), or for "models" a stand-in with made-up models.
const listen = (server: http.Server) =>
  new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));
let standIn: http.Server | undefined;
let ollamaPort: number;
if (scenario === "models") {
  standIn = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.method === "GET" && req.url === "/api/tags") {
      res.end(JSON.stringify({ models: [{ name: "made-up-small:1b" }, { name: "made-up-large:8b" }] }));
      return;
    }
    if (req.method === "POST" && req.url === "/v1/chat/completions") {
      req.resume();
      req.on("end", () =>
        res.end(
          JSON.stringify({
            id: "made-up",
            object: "chat.completion",
            created: 0,
            model: "made-up-large:8b",
            choices: [{ index: 0, message: { role: "assistant", content: "OK" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
        ),
      );
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });
  ollamaPort = await listen(standIn);
} else {
  const closed = http.createServer();
  ollamaPort = await listen(closed);
  await new Promise((resolve) => closed.close(resolve));
}

// For "journey", a stand-in reader that speaks OpenAI's format at an address of its own, never a real model.
// Asked to read the made-up notes, it suggests what READER_SUGGESTIONS says, word for word from the notes;
// asked anything else (the owner's "Try it"), it answers OK.
let reader: http.Server | undefined;
let readerAddress: string | undefined;
if (scenario === "journey") {
  reader = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.statusCode = 404;
      res.end("{}");
      return;
    }
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => (body += chunk));
    req.on("end", () => {
      const asked = JSON.stringify((JSON.parse(body) as { messages?: unknown }).messages ?? "");
      const reading = asked.includes("You read a document");
      const content = reading ? JSON.stringify({ suggestions: asked.includes(NOTES_NAME) ? READER_SUGGESTIONS : [] }) : "OK";
      res.end(
        JSON.stringify({
          id: "made-up",
          object: "chat.completion",
          created: 0,
          model: READER_MODEL,
          choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      );
    });
  });
  readerAddress = `http://127.0.0.1:${await listen(reader)}/v1`;
}

// No real Heimdall is ever asked: it is looked for on a port nothing listens on.
const noHeimdall = http.createServer();
const heimdallPort = await listen(noHeimdall);
await new Promise((resolve) => noHeimdall.close(resolve));

// Only "first" is a clean computer: everywhere else the opening was seen already (after the twin is made: makeDemo wants an empty folder).
if (scenario !== "first" && scenario !== "journey") markOpeningSeen(home);
const session = new Session();
const files = fileURLToPath(new URL("../dist/", import.meta.url));
// Never the real claude command either: a path where nothing is.
let desktop;
if (scenario === "desktop") {
  const chosen = path.join(demoParent, "Robin");
  createTwin(twinDbPath(chosen), "own").close();
  let invalid = true;
  desktop = installed({ HOME: demoParent, SOSIA_CONFIG: path.join(demoParent, "config"), SOSIA_EXEC: "/example/Sosia", SOSIA_TRAY: "1" }, "linux", async () => {
    if (!invalid) return chosen;
    invalid = false;
    return home;
  });
}
const server = await startServer({ desktop, home, demoHome, session, files, ollamaAddress: `http://127.0.0.1:${ollamaPort}`, heimdallAddress: `http://127.0.0.1:${heimdallPort}`, claude: { file: path.join(home, "no-such-claude"), args: [] }, ...(scenario === "chat" ? { chatEngine: () => scripted } : {}) });
process.stdout.write(`${JSON.stringify({ url: server.url, code: session.pageCode, typed: session.typedCode, demoHome, ...(readerAddress ? { readerAddress } : {}) })}\n`);

const stop = async () => {
  await server.close();
  standIn?.closeAllConnections();
  standIn?.close();
  reader?.closeAllConnections();
  reader?.close();
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(demoParent, { recursive: true, force: true });
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
