// Any module may be the first one a process loads: a helper process starts from first-run.ts, a test from sides.ts.
// Modules that import each other in a ring work from one start and fail from another ("Cannot access … before
// initialization"), and a test of its own never sees it, because vitest loads another module first.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { expect, it } from "vitest";

const run = promisify(execFile);

it.each(["added", "backup", "career-cards", "first-run", "held", "home", "owner", "paper-hold", "paper-held", "record", "recording-hold", "sides", "state", "suggestion-identity", "switch", "twin", "upgrade", "upgrade-back", "upgrade-held"])("%s.ts can be loaded first", async (name) => {
  const url = new URL(`../${name}.ts`, import.meta.url).href;
  const { stdout } = await run(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(url)}); console.log("loaded")`]);
  expect(stdout.trim()).toBe("loaded");
});
