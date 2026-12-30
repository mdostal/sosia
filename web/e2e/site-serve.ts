// Starts the Ask my twin site (ap-31) on a made-up public copy with a scripted
// model, and prints where it is. Never a real twin: a new temp folder each time.
// Run as: node web/e2e/site-serve.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { PublicEngine } from "../../src/ask-public.ts";
import { writePublicCopy } from "../../src/__tests__/public-fixture.ts";
import { startSite } from "../../site/server.ts";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-e2e-site-"));
writePublicCopy(folder);

/** Answers about glaze from the copy; anything else is not on file. */
const engine: PublicEngine = {
  async *run({ said, tools }) {
    const last = said.at(-1)?.text.toLowerCase() ?? "";
    if (last.includes("glaze")) {
      tools.find({ query: "glaze" });
      yield "I ran forty glaze test tiles to match an old celadon (sosia:evidence/12).";
      return;
    }
    yield "I have not written that down.";
  },
};

const site = await startSite({ folder, config: { copy: path.join(folder, "public.db"), model: { provider: "anthropic", model: "scripted", key: "unused" }, ownerToken: "e".repeat(40) }, engine });
process.stdout.write(`${JSON.stringify({ url: site.url })}\n`);
const stop = async () => {
  await site.close();
  fs.rmSync(folder, { recursive: true, force: true });
  process.exit(0);
};
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
