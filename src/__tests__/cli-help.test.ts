import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-help-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const CLI = path.resolve(import.meta.dirname, "..", "cli.ts");
/** Runs the command line with SOSIA_HOME pointing at a folder of this test; throws when it exits other than 0. */
const cli = (...args: string[]): string =>
  execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, SOSIA_HOME: path.join(dir, "not-this-one"), XDG_DATA_HOME: path.join(dir, "data") } });

describe("sosia --help", () => {
  it("prints the whole usage on the top level, for --help and -h", () => {
    for (const flag of ["--help", "-h"]) {
      const said = cli(flag);
      expect(said).toContain("sosia app ");
      expect(said).toContain("sosia import gigradar");
      expect(said).toContain("The twin lives in SOSIA_HOME");
    }
  });

  it("prints only a command's own lines, with their continuations", () => {
    const app = cli("app", "--help");
    expect(app).toMatch(/^sosia app /);
    expect(app).not.toContain("sosia repo");
    expect(app).toContain("The twin lives in SOSIA_HOME");
    const mcp = cli("mcp", "-h");
    expect(mcp).toContain("--as answers one neighbour");
    expect(mcp).not.toContain("sosia app");
    const upgrade = cli("upgrade", "--help");
    expect(upgrade).toContain("sosia upgrade back [--yes]");
    const writing = cli("writing", "--help");
    expect(writing).toContain("sosia writing add");
    expect(writing).toContain("sosia writing say");
    expect(writing).not.toContain("sosia status");
  });

  it("prints the whole usage for a command it does not know", () => {
    expect(cli("nonsense", "--help")).toContain("sosia app ");
  });

  it("touches no twin", () => {
    cli("status", "--help");
    expect(fs.existsSync(path.join(dir, "not-this-one"))).toBe(false);
  });
});
