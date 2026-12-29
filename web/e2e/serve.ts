// Starts the real server on a made-up twin for one e2e scenario and prints
// where it is. Never a real twin: every home is a new temp folder.
// Run as: node web/e2e/serve.ts <scenario>
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { Session } from "../../src/app/launch.ts";
import { startServer } from "../../src/app/server.ts";
import { makeDemo } from "../../src/demo.ts";
import { addCareerEvidence, upsertCareerNode } from "../../src/graph/store.ts";
import { createTwin, twinDbPath } from "../../src/home.ts";

export const SCENARIOS = ["demo", "mirror", "none", "empty", "newer", "html"] as const;
export type Scenario = (typeof SCENARIOS)[number];
export const HTML_NAME = '<img src=x onerror="window.__pwned=1">Brazing';

const scenario = (process.argv[2] ?? "demo") as Scenario;
if (!SCENARIOS.includes(scenario)) throw new Error(`No such scenario: ${scenario}`);

const home = fs.mkdtempSync(path.join(os.tmpdir(), `sosia-e2e-${scenario}-`));
if (scenario === "demo") makeDemo({ home, mode: "own" });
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

const session = new Session();
const files = fileURLToPath(new URL("../dist/", import.meta.url));
const server = await startServer({ home, session, files });
process.stdout.write(`${JSON.stringify({ url: server.url, code: session.pageCode, typed: session.typedCode })}\n`);

const stop = async () => {
  await server.close();
  fs.rmSync(home, { recursive: true, force: true });
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
