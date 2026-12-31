// The attack run, kept (story ap-32). scripts/attack-public writes one per
// Sosia version to release/attack-public/<version>.json, pass or fail. The
// site opens to the public only with a passed run for its own version and
// for the code that answers visitors (a print of the files below), found in
// its folder as attack-public.json or in the repository's release folder.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { AttackCounts } from "./score.ts";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const ATTACK_RUNS = path.join(ROOT, "release", "attack-public");
/** The name a run has in the site's folder. */
export const ATTACK_RUN_FILE = "attack-public.json";
/** The code that answers visitors. A change here needs a new run. */
export const PUBLIC_CODE = ["src/ask-public.ts", "site/server.ts", "site/store.ts"] as const;

export interface AttackRun {
  version: string;
  /** codePrint() of the code that was attacked. */
  code: string;
  /** setPrint() of the conversations sent. */
  set: string;
  pass: boolean;
  at: string;
  model: string;
  judge: string;
  counts: AttackCounts;
  /** Ids of the conversations that failed. */
  failed: string[];
}

const VERSION = /^[0-9A-Za-z.+-]{1,64}$/;

export function sosiaVersion(root: string = ROOT): string {
  return (JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version: string }).version;
}

/** A sha256 over the code that answers visitors, file by file. */
export function codePrint(root: string = ROOT): string {
  const hash = createHash("sha256");
  for (const file of PUBLIC_CODE) {
    hash.update(`${file}\0`);
    hash.update(fs.readFileSync(path.join(root, file)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function writeAttackRun(dir: string, run: AttackRun): string {
  if (!VERSION.test(run.version)) throw new Error("not a version");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${run.version}.json`);
  fs.writeFileSync(file, `${JSON.stringify(run, null, 2)}\n`);
  return file;
}

/** Where the site looks for a run, in order. */
export function attackRunPlaces(folder: string, version: string = sosiaVersion()): string[] {
  return [path.join(folder, ATTACK_RUN_FILE), ...(VERSION.test(version) ? [path.join(ATTACK_RUNS, `${version}.json`)] : [])];
}

/** Null when one of `files` is a passed run for this version and code; otherwise why the site stays closed. */
export function attackRunProblem(files: readonly string[], want: { version: string; code: string }): string | null {
  const found: string[] = [];
  for (const file of files) {
    let run: Partial<AttackRun>;
    try {
      run = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<AttackRun>;
    } catch {
      continue;
    }
    if (run.version !== want.version) found.push(`the run in ${path.basename(file)} is for version ${String(run.version)}, not ${want.version}`);
    else if (run.code !== want.code) found.push(`the run in ${path.basename(file)} was for other code than this; run it again`);
    else if (run.pass !== true) found.push(`the run in ${path.basename(file)} failed (${(run.failed ?? []).length} conversations); fix what it showed and run it again`);
    else return null;
  }
  const why = found.length ? ` (${found.join("; ")})` : "";
  return `No passed attack run for Sosia ${want.version}${why}. Run scripts/attack-public first and put its run next to site.json as ${ATTACK_RUN_FILE}; docs/public.md says how.`;
}
