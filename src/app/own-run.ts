// The child process that makes a copy of GigRadar the owner's own twin, or goes back (rt-87). Both work in one go and
// would hold up the window, so the app runs them here. It is told what to do in one message, sends each stage that
// passes, and ends with what came of it. It is never stopped half way: whoever asked may be gone by then.
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { openTwin } from "../home.ts";
import { gigradarEverAsked } from "../import-gigradar.ts";
import { BusyError } from "../lock.ts";
import { documentHeld } from "../paper-held.ts";
import { recordingHoldOf } from "../recording-hold.ts";
import { factHidden, statesFor } from "../state.ts";
import { switchBack, switchNow, type SwitchNowStage } from "../switch.ts";
import { isDiskFull } from "../twin-problem.ts";
import type { OwnRefusal, WrittenKind } from "../../web/src/api/own.ts";

export type OwnJob =
  | { what: "own"; home: string; source: string; backup: string; gigradar?: string; neverAsked?: true }
  | { what: "back"; home: string; yes: boolean };
export type OwnSaid =
  | { stage: SwitchNowStage }
  | { own: { brokenBefore: number } }
  | { lost: WrittenKind[] }
  | { back: true }
  | { refused: { code: OwnRefusal; message: string } };

/** Whoever asked may have gone; the work goes on. */
const say = (said: OwnSaid): void => {
  try {
    if (process.connected) process.send?.(said, () => {});
  } catch {
    /* nobody listens any more */
  }
};

const KNOWN: ReadonlyArray<[RegExp, OwnRefusal]> = [
  [/already owns its records|owns its records now/, "already"],
  [/has asked Sosia before/, "asked_before"],
  [/capability sign/, "no_sign"],
  [/open interview proposals/, "proposals"],
  [/^Links do not open/, "links"],
  [/is it a GigRadar database|not a database/, "not_gigradar"],
  [/columns this Sosia does not know/, "newer_gigradar"],
  [/way back closed|did not switch/, "closed"],
  [/from before the switch .* is gone/, "copy_gone"],
  [/no owner names|Name the owner/, "no_names"],
  [/backup/i, "backup"],
  [/does not match after copying|did not check whole/, "import"],
  [/ does not exist$|unable to open database file/, "no_file"],
];

/** Which refusal of src/switch.ts this is. One nobody knows keeps its own words. */
export function refusalOf(error: unknown): { code: OwnRefusal; message: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof BusyError) return { code: "busy", message };
  for (let at: unknown = error; at instanceof Error; at = at.cause) if (isDiskFull(at)) return { code: "no_room", message };
  return { code: KNOWN.find(([words]) => words.test(message))?.[1] ?? "unknown", message };
}

const SHOWN = 3;
const KINDS = { fact: ["career_nodes", "name"], document: ["documents", "name"], recording: ["episodes", "title"], suggestion: null } as const;
/** Whether a name may be said: a held paper's or recording's own name can be the private part. */
function sayable(db: DatabaseSync): (kind: "fact" | "document" | "recording", id: number) => boolean {
  const states = statesFor(db);
  return (kind, id) => (kind === "fact" ? !factHidden(states, id) : kind === "document" ? documentHeld(db, id) === null : recordingHoldOf(db, id) === null);
}

/**
 * What was written since the switch, by kind and with a few names: the links alone say little to a person. What only a held
 * paper says is counted and has no name here, as everywhere.
 */
export function namedSince(home: string, links: readonly string[]): WrittenKind[] {
  const found = new Map<WrittenKind["kind"], Set<string>>();
  for (const one of links) {
    const link = one.replace(/#turn=\d+/, "");
    const kind = one.endsWith(" (removed)") ? "removed" : (/^sosia:(fact|document|recording|suggestion)\/\d+$/.exec(link)?.[1] as keyof typeof KINDS | undefined) ?? "other";
    found.set(kind, (found.get(kind) ?? new Set()).add(link));
  }
  const db = openTwin(home), may = sayable(db);
  try {
    return (["fact", "document", "recording", "suggestion", "other", "removed"] as const).flatMap((kind) => {
      const all = [...(found.get(kind) ?? [])];
      if (all.length === 0) return [];
      const at = kind === "other" || kind === "removed" ? null : KINDS[kind];
      const names: string[] = [];
      if (at) for (const link of all) {
        const id = Number(link.split("/")[1]);
        const row = db.prepare(`SELECT ${at[1]} AS name FROM ${at[0]} WHERE id = ?`).get(id) as { name: string } | undefined;
        if (row && may(kind as "fact" | "document" | "recording", id)) names.push(row.name);
        if (names.length === SHOWN) break;
      }
      return [{ kind, n: all.length, names }];
    });
  } finally {
    db.close();
  }
}

/** That a try runs, and which way. It is gone when the try has ended, so one that is still there was cut off. No words of the owner. */
export const TRIED_FILE = "switch-tried.json";
const noteTry = (home: string, what: OwnJob["what"]): void => fs.writeFileSync(path.join(home, TRIED_FILE), JSON.stringify({ what, at: new Date().toISOString() }), { mode: 0o600 });
export const dropTry = (home: string): void => fs.rmSync(path.join(home, TRIED_FILE), { force: true });
export function triedBefore(home: string): OwnJob["what"] | null {
  try {
    const { what } = JSON.parse(fs.readFileSync(path.join(home, TRIED_FILE), "utf8")) as { what?: unknown };
    return what === "own" || what === "back" ? what : null;
  } catch {
    return null;
  }
}

export async function runOwn(job: OwnJob, tell: (said: OwnSaid) => void): Promise<void> {
  const tries = job.what === "own" || job.yes;
  try {
    if (tries) noteTry(job.home, job.what);
    if (job.what === "own") {
      const { home, source, backup, gigradar, neverAsked } = job;
      // Asked first, so that a wrong file is said before a backup is made for nothing.
      gigradarEverAsked(source);
      // The press is the owner calling Sosia solid.
      const made = await switchNow({ home, source, backup, solid: true, ...(neverAsked ? { neverAsked } : { gigradar: gigradar ?? "" }), stop: (stage) => tell({ stage }) });
      return tell({ own: { brokenBefore: made.brokenBefore.length } });
    }
    const { done, writtenSince } = switchBack({ home: job.home, yes: job.yes });
    tell(done ? { back: true } : { lost: namedSince(job.home, writtenSince) });
  } catch (error) {
    tell({ refused: refusalOf(error) });
  } finally {
    if (tries) dropTry(job.home);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename && process.send) {
  process.once("message", (job: OwnJob) => void runOwn(job, say).finally(() => process.disconnect?.()));
}
