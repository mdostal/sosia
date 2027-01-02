// The child process that makes a copy of GigRadar the owner's own twin, or goes back (rt-87). Both work in one go and
// would hold up the window, so the app runs them here. It is told what to do in one message, sends each stage that
// passes, and ends with what came of it. It is never stopped half way: whoever asked may be gone by then.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { getMeta, openTwin } from "../home.ts";
import { gigradarEverAsked } from "../import-gigradar.ts";
import { BusyError, withLock } from "../lock.ts";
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

/** What was written since the switch, by kind and with a few names: the links alone say little to a person. */
export function namedSince(home: string, links: readonly string[]): WrittenKind[] {
  const found = new Map<WrittenKind["kind"], Set<string>>();
  for (const one of links) {
    const link = one.replace(/#turn=\d+/, "");
    const kind = one.endsWith(" (removed)") ? "removed" : (/^sosia:(fact|document|recording|suggestion)\/\d+$/.exec(link)?.[1] as keyof typeof KINDS | undefined) ?? "other";
    found.set(kind, (found.get(kind) ?? new Set()).add(link));
  }
  const db = openTwin(home);
  try {
    return (["fact", "document", "recording", "suggestion", "other", "removed"] as const).flatMap((kind) => {
      const all = [...(found.get(kind) ?? [])];
      if (all.length === 0) return [];
      const at = kind === "other" || kind === "removed" ? null : KINDS[kind];
      const names = at ? all.slice(0, SHOWN).flatMap((link) => (db.prepare(`SELECT ${at[1]} AS name FROM ${at[0]} WHERE id = ?`).get(Number(link.split("/")[1])) as { name: string } | undefined)?.name ?? []) : [];
      return [{ kind, n: all.length, names }];
    });
  } finally {
    db.close();
  }
}

/** The copies switch.ts keeps for the way back. */
export const KEPT_COPY = /^twin\.db\.before-switch-[^.]+$/;

/**
 * A run that was cut off while it wrote its copy leaves a torn one. A backup takes that file along and fails on it, so
 * no later try could pass. It gets a name every backup skips; it is not deleted, for nobody here knows whose it was.
 */
function putTornCopiesAside(home: string): void {
  withLock(home, "switch", () => {
    const db = openTwin(home);
    const mode = getMeta(db, "mode");
    db.close();
    if (mode !== "mirror") return;
    for (const name of fs.readdirSync(home).filter((one) => KEPT_COPY.test(one))) {
      const file = path.join(home, name);
      const found = fs.lstatSync(file);
      if (found.isFile() && (found.size === 0 || !whole(file))) fs.renameSync(file, `${file}.part-${randomBytes(4).toString("hex")}`);
    }
  });
}

/** Only a file SQLite itself calls damaged counts as torn: one that is merely in use or may not be read is left alone. */
function whole(file: string): boolean {
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    return db.prepare("PRAGMA quick_check").get()?.quick_check === "ok";
  } catch (error) {
    const { errcode } = error as { errcode?: number };
    return errcode === undefined || ![11, 26].includes(errcode & 0xff);
  } finally {
    db?.close();
  }
}

export async function runOwn(job: OwnJob, tell: (said: OwnSaid) => void): Promise<void> {
  try {
    if (job.what === "own") {
      const { home, source, backup, gigradar, neverAsked } = job;
      // Asked first, so that a wrong file is said before a backup is made for nothing.
      gigradarEverAsked(source);
      putTornCopiesAside(home);
      // The press is the owner calling Sosia solid.
      const made = await switchNow({ home, source, backup, solid: true, ...(neverAsked ? { neverAsked } : { gigradar: gigradar ?? "" }), stop: (stage) => tell({ stage }) });
      return tell({ own: { brokenBefore: made.brokenBefore.length } });
    }
    const { done, writtenSince } = switchBack({ home: job.home, yes: job.yes });
    tell(done ? { back: true } : { lost: namedSince(job.home, writtenSince) });
  } catch (error) {
    tell({ refused: refusalOf(error) });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename && process.send) {
  process.once("message", (job: OwnJob) => void runOwn(job, say).finally(() => process.disconnect?.()));
}
