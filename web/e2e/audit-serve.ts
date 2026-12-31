// The window for Ariadne's audit (ap-34): the real server on the made-up demo twin, with
// how-you-sound cards, things waiting for a yes and a scripted model, on a port the system
// picks. Never a real twin: the home is a new temp folder, removed on stop.
//
// A crawler opens the window many times, so the page code here works every time (the real one
// works once). Only for this harness on 127.0.0.1; `sosia app` keeps its one-time codes.
// Run as: node web/e2e/audit-serve.ts [code] [--faults] [--way hand|both|one]   (prints {url, start} on one line)
// --faults opens the demo with a real life's faults (rt-01) and its own cards; --way says how a round of cards
// is shown. The first round is then dealt before the window opens, as a crawl that blocks writes cannot deal one.
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { Session } from "../../src/app/launch.ts";
import { startServer } from "../../src/app/server.ts";
import { makeDemo } from "../../src/demo.ts";
import type { Engine } from "../../src/model/chat.ts";
import { saveModel } from "../../src/model/config.ts";
import { markOpeningSeen } from "../../src/first-run.ts";
import { addDocument, suggest } from "../../src/record.ts";
import { addDeck, setStyle, startRound, WAYS, type Way } from "../../src/voice/cards.ts";
import { openVoice } from "../../src/voice/store.ts";
import { VOICE_DECK } from "./voice-deck.ts";
import { SUGGESTED } from "./waits.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { faults: { type: "boolean" }, way: { type: "string" } } });
if (values.way !== undefined && !(WAYS as readonly string[]).includes(values.way)) throw new Error(`Unknown way: ${values.way}; use ${WAYS.join(", ")}`);
const code = positionals[0] ?? "audit-code";
if (code.startsWith("/")) throw new Error("A code never starts with /");

/** The same code works every time, so a crawler can open the window again and again. */
class AuditSession extends Session {
  override readonly pageCode = code;
  override tradeFor(given: string): { key: string; which: "page" | "typed" } | null {
    return given.trim() === code ? { key: this.key, which: "page" } : null;
  }
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-audit-"));
const demoParent = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-audit-demo-"));
const demoHome = path.join(demoParent, "sosia-demo");
makeDemo({ home, mode: "own", faults: values.faults === true });
const voice = openVoice(home);
if (!values.faults) addDeck(voice, Buffer.from(JSON.stringify(VOICE_DECK)));
if (values.way) setStyle(voice, values.way as Way);
if (values.faults || values.way) startRound(voice);
voice.close();
const note = addDocument(home, { name: "workshop-notes.txt", text: SUGGESTED.map((name) => `Did ${name.toLowerCase()} this week.`).join("\n") });
SUGGESTED.slice(0, 4).forEach((name, i) =>
  suggest(home, { source: note.link, change: { do: "fact", kind: "skill", name }, passage: `Did ${name.toLowerCase()} this week.`, place: `line ${i + 1}` }),
);
saveModel(home, { provider: "ollama", model: "made-up-large:8b" });
markOpeningSeen(home);

// A scripted model: it links only what the twin's own tools gave it.
const scripted: Engine = {
  async *run({ tools }) {
    const link = tools.find({ query: "TypeScript" }).passages[0]?.link ?? "sosia:none";
    yield `They write TypeScript every day (${link}). `;
    yield "Open the link to see where that comes from.";
  },
};

const listen = (server: http.Server) =>
  new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));
// Nothing real is asked: Ollama and Heimdall are looked for on ports nothing listens on.
const closedPort = async () => {
  const s = http.createServer();
  const p = await listen(s);
  await new Promise((resolve) => s.close(resolve));
  return p;
};
const ollamaPort = await closedPort();
const heimdallPort = await closedPort();

const files = fileURLToPath(new URL("../dist/", import.meta.url));
const server = await startServer({
  home,
  demoHome,
  session: new AuditSession(),
  files,
  ollamaAddress: `http://127.0.0.1:${ollamaPort}`,
  heimdallAddress: `http://127.0.0.1:${heimdallPort}`,
  claude: { file: path.join(home, "no-such-claude"), args: [] },
  chatEngine: () => scripted,
});
process.stdout.write(`${JSON.stringify({ url: server.url, start: `${server.url}#${code}` })}\n`);

const stop = async () => {
  await server.close();
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(demoParent, { recursive: true, force: true });
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
