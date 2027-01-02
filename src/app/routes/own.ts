// The routes under /api/own (rt-87): a copy of GigRadar becomes the owner's own twin, and the way back for 14 days.
// The work is src/switch.ts, in a child process (own-run.ts). Both ways are started at this computer only.
import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { BACKUPS_DIR } from "../../backup.ts";
import { BusyError, lockHolder, withLock } from "../../lock.ts";
import { switchState } from "../../switch.ts";
import { AppError, fail, json, openForRequest, readJson, SAFETY_HEADERS } from "../http.ts";
import { KEPT_COPY, dropCutOffSwitch } from "../../switch-leftovers.ts";
import { dropTry, triedBefore, type OwnJob, type OwnSaid } from "../own-run.ts";
import type { OwnAnswer, OwnLine, OwnRefused, OwnStep, OwnView } from "../../../web/src/api/own.ts";

/** The checks in the order they pass. The window has its own list: web/src is not in the package, only its types are read here. */
export const STEPS: readonly OwnStep[] = ["backup", "import", "links", "copy", "yours"];
const RUN = fileURLToPath(new URL("../own-run.ts", import.meta.url));
const place = z.string().trim().min(1).max(4096);
const Own = z.union([z.object({ source: place, gigradar: place }).strict(), z.object({ source: place, neverAsked: z.literal(true) }).strict()]);
const Back = z.object({ yes: z.boolean() }).strict();

/** What the app itself does with this folder ends first and begins again after, as for a restore. */
export interface OwnOptions {
  home: string;
  /** The made-up twin is looked at: it is nobody's copy. */
  demo: boolean;
  rest: () => Promise<(changed: boolean) => Promise<void>>;
}

/** One at a time for a folder in this app; the folder's lock holds off every other program. */
const running = new Map<string, { what: "own" | "back"; done: OwnStep[] }>();
const refused = new Map<string, OwnRefused & { what: "own" | "back" }>();

/** Which line a stage finishes. The backup has no stage of its own: its file is there only once it was read back. */
const STEP_OF: Partial<Record<string, OwnStep>> = { imported: "import", checked: "links", snapshot: "copy", published: "yours" };

function view(home: string, here: boolean): OwnView {
  openForRequest(home).close();
  const state = switchState(home);
  let last = here ? refused.get(home) : undefined;
  const tried = here && !last && !running.has(home) && !lockHolder(home) ? triedBefore(home) : null;
  if (tried) {
    // The app or the computer stopped in the middle of it. One that came through all the same was not cut off.
    if (state.mode === (tried === "own" ? "mirror" : "own")) last = { code: "cut_off", message: "", what: tried };
    else dropTry(home);
  }
  return { ...state, here, ...(last ? { refused: last } : {}) };
}
const viewOrNull = (home: string): OwnView | null => {
  try {
    return view(home, true);
  } catch {
    return null;
  }
};

/** Runs the child to its end and gives its last word; null when it ended without one. */
function child(job: OwnJob, onStage: (stage: string) => void): Promise<OwnSaid | null> {
  return new Promise((resolve) => {
    let last: OwnSaid | null = null;
    const made = fork(RUN, [], { execPath: process.execPath, execArgv: ["--no-warnings"], stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
    made.on("message", (said: OwnSaid) => ("stage" in said ? onStage(said.stage) : (last = said)));
    made.once("error", () => resolve(last));
    made.once("close", () => resolve(last));
    made.send(job, () => {});
  });
}

const DIED: OwnRefused = { code: "died", message: "Sosia stopped before it was done." };

/** Holds the folder for one run. Throws busy, before anything is stopped or started, when anybody else has it. */
async function held<T>(opts: OwnOptions, what: "own" | "back", work: (done: OwnStep[]) => Promise<{ changed: boolean; value: T }>): Promise<T> {
  const { home } = opts;
  const holder = lockHolder(home);
  if (running.has(home) || holder) throw new AppError(409, "busy", new BusyError(holder ?? { what: "switch", pid: process.pid, since: "" }).message);
  const now = { what, done: [] as OwnStep[] };
  running.set(home, now);
  refused.delete(home);
  try {
    const again = await opts.rest();
    let changed = false;
    try {
      const made = await work(now.done);
      changed = made.changed;
      return made.value;
    } finally {
      await again(changed);
    }
  } finally {
    // The child is gone, also when it was killed: its end is told here, and is no cut.
    dropTry(home);
    running.delete(home);
  }
}

const keptCopies = (home: string): string[] => fs.readdirSync(home).filter((name) => KEPT_COPY.test(name));

/** A child that died has left its copy for the way back, half written or whole, and nothing points at it: the twin is still a copy. */
function dropCopyOfTheDead(home: string, before: readonly string[]): void {
  try {
    withLock(home, "switch", () => {
      // Under the lock nobody else is switching; had somebody finished since, the twin would be their own.
      if (switchState(home).mode !== "mirror") return;
      dropCutOffSwitch(home);
      for (const name of keptCopies(home)) if (!before.includes(name) && fs.lstatSync(path.join(home, name)).isFile()) fs.rmSync(path.join(home, name), { force: true });
    });
  } catch {
    /* somebody else has the folder: the next run clears up what is half made */
  }
}

const fromHome = (given: string): string => (/^~[\\/]/.test(given) ? path.join(os.homedir(), given.slice(2)) : given);
/** What can be seen of the file without opening it. A pipe or a device would never come to an end. */
function notAFile(file: string): OwnRefused | null {
  let found: fs.Stats | undefined;
  try {
    found = fs.statSync(file, { throwIfNoEntry: false });
  } catch {
    /* no rights, a link in a circle, or no path at all */
  }
  if (!found) return { code: "no_file", message: "" };
  return found.isFile() ? null : { code: "not_file", message: "" };
}
const real = (file: string): string => {
  try {
    return fs.realpathSync(file);
  } catch {
    return path.resolve(file);
  }
};

/**
 * - GET /api/own: who owns the records and until when one can go back; while a switch runs, what has passed so far.
 * - POST /api/own {source, gigradar} or {source, neverAsked: true}: the switch, as NDJSON: a line per check, one at the end.
 * - POST /api/own/back {yes: false}: what was written since, and nothing is done. {yes: true}: goes back.
 */
export async function ownRoute(req: IncomingMessage, res: ServerResponse, opts: OwnOptions, pathname: string, remote: boolean): Promise<void> {
  const { home } = opts;
  if (pathname === "/api/own" && req.method === "GET") {
    const now = running.get(home);
    const holder = now ? null : lockHolder(home);
    if (now || holder?.what === "switch") return json(res, 200, { running: now ?? { what: "elsewhere", done: [] } } satisfies OwnAnswer);
    return json(res, 200, view(home, !remote) satisfies OwnAnswer);
  }
  if (req.method !== "POST" || (pathname !== "/api/own" && pathname !== "/api/own/back")) return fail(res, 404, "not_found", "Nothing is here.");
  if (remote) return fail(res, 403, "forbidden", "This works at the computer Sosia runs on.");
  if (opts.demo) return fail(res, 409, "decided", "This is a made-up twin. Leave it first.");

  if (pathname === "/api/own/back") {
    const input = Back.safeParse(await readJson(req, 1024, "a yes or a no"));
    if (!input.success) return fail(res, 400, "bad_request", "That is not a yes or a no.");
    const { yes } = input.data;
    if (!running.has(home) && view(home, true).mode !== "own") return fail(res, 409, "decided", "This twin is a copy of GigRadar already.");
    const look = async () => ({ changed: false, value: await child({ what: "back", home, yes }, () => {}) });
    // Looking changes nothing, so nothing is stopped for it.
    if (!yes) {
      const said = running.has(home) ? { refused: { code: "busy" as const, message: "" } } : (await look()).value;
      if (said && "lost" in said) return json(res, 200, { writtenSince: said.lost });
      return json(res, 409, { error: { code: "decided", message: "Sosia could not tell what was written since." }, refused: said && "refused" in said ? said.refused : DIED });
    }
    const said = await held(opts, "back", async () => {
      const { value } = await look();
      // A child that died may have been done already.
      const now = viewOrNull(home);
      return { changed: now?.mode === "mirror", value: now?.mode === "mirror" ? ("gone" as const) : ((value && "refused" in value ? value.refused : DIED) satisfies OwnRefused) };
    });
    if (said === "gone") return json(res, 200, { done: true, state: view(home, true) });
    refused.set(home, { ...said, what: "back" });
    return json(res, 409, { error: { code: "decided", message: "Sosia did not go back." }, refused: said });
  }

  const input = Own.safeParse(await readJson(req, 16 * 1024, "where GigRadar is"));
  if (!input.success) return fail(res, 400, "bad_request", "Give GigRadar's database file, and its folder or that it never asked Sosia.");
  const source = fromHome(input.data.source);
  const gigradar = "gigradar" in input.data ? fromHome(input.data.gigradar) : undefined;
  if (!path.isAbsolute(source) || (gigradar !== undefined && !path.isAbsolute(gigradar))) return fail(res, 400, "bad_request", "Give the full path, from the top of the disk.");
  if (!running.has(home) && view(home, true).mode !== "mirror") return fail(res, 409, "decided", "This twin owns its records already.");

  const say = (line: OwnLine) => {
    if (!res.writable) return;
    if (!res.headersSent) res.writeHead(200, { ...SAFETY_HEADERS, "Content-Type": "application/x-ndjson; charset=utf-8" });
    res.write(`${JSON.stringify(line)}\n`);
  };
  const end = await held(opts, "own", async (done): Promise<{ changed: boolean; value: OwnRefused | { brokenBefore: number | null } }> => {
    const pass = (step: OwnStep) => {
      // A line stands only under the ones before it.
      for (const one of STEPS.slice(0, STEPS.indexOf(step) + 1)) {
        if (done.includes(one)) continue;
        done.push(one);
        say({ step: one });
      }
    };
    const no = notAFile(source) ?? (real(source).startsWith(real(home) + path.sep) ? ({ code: "own_twin", message: "" } satisfies OwnRefused) : null);
    if (no) return { changed: false, value: no };
    const folder = path.join(home, BACKUPS_DIR);
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const backup = path.join(folder, `before-own-${new Date().toISOString().replace(/\.\d+Z$/, "Z").replaceAll(":", "-")}-${randomBytes(4).toString("hex")}.sosia`);
    const look = setInterval(() => {
      if (!done.includes("backup") && fs.existsSync(backup)) pass("backup");
    }, 100);
    const before = keptCopies(home);
    let said: OwnSaid | null;
    try {
      said = await child({ what: "own", home, source, backup, ...(gigradar === undefined ? { neverAsked: true as const } : { gigradar }) }, (stage) => {
        const step = STEP_OF[stage];
        if (step) pass(step);
      });
    } finally {
      clearInterval(look);
    }
    // What the twin says of itself counts, whatever became of the child.
    if (viewOrNull(home)?.mode === "own") {
      pass("yours");
      return { changed: true, value: { brokenBefore: said && "own" in said ? said.own.brokenBefore : null } };
    }
    if (said && "refused" in said) return { changed: false, value: said.refused };
    dropCopyOfTheDead(home, before);
    return { changed: false, value: DIED };
  });
  if ("code" in end) {
    refused.set(home, { ...end, what: "own" });
    say({ done: false, refused: end, state: viewOrNull(home) });
  } else say({ done: true, state: view(home, true), ...end });
  res.end();
}
