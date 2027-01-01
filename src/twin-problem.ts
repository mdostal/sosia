// Why a twin does not open, as a plain sentence (rt-40a). One place decides,
// for the window and for every program at the door. A sentence never holds a
// folder or a row; the error itself is kept as `cause`, for this computer's
// own log.
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";

import { openTwin, twinDbPath } from "./home.ts";
import { BusyError } from "./lock.ts";
import { UpgradeError, type UpgradeProblem } from "./upgrade.ts";
import { UpgradeHeldError } from "./upgrade-held.ts";

export type TwinProblemCode = "busy" | "no_twin" | "newer_format" | UpgradeProblem | "gone_back" | "unreadable";
export class TwinProblem extends Error {
  readonly code: TwinProblemCode;
  constructor(code: TwinProblemCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.code = code;
  }
}

const SQLITE_FULL = 13;
const SQLITE_NOTADB = 26;

/** The disk has no room for what was being written. */
export function isDiskFull(error: unknown): boolean {
  const { code, errcode } = (error ?? {}) as { code?: unknown; errcode?: unknown };
  return code === "ENOSPC" || code === "EDQUOT" || errcode === SQLITE_FULL;
}

/** What Sosia itself says stopped it: something runs, the owner took the upgrade back, or it did not happen. Null for any other error. */
export function knownProblem(error: unknown): TwinProblem | null {
  if (error instanceof TwinProblem) return error;
  if (error instanceof BusyError) return new TwinProblem("busy", error.message, error);
  if (error instanceof UpgradeHeldError) return new TwinProblem("gone_back", error.message, error);
  if (!(error instanceof UpgradeError)) return null;
  return new TwinProblem(error.code, error.code === "not_upgraded" ? "This twin is from an older Sosia and could not be upgraded. It was left as it was; the Sosia that wrote it still reads it." : `${error.message}.`, error);
}

/** Why the twin did not open, or an upgrade of it did not happen: always a TwinProblem. */
export function whyNotOpen(error: unknown): TwinProblem {
  const known = knownProblem(error);
  if (known) return known;
  const { errcode } = (error ?? {}) as { errcode?: unknown };
  const message = error instanceof Error ? error.message : "";
  if (isDiskFull(error)) return new TwinProblem("no_room", "There is not enough free room on the disk to open the twin. It was left as it was.", error);
  if (message.includes("newer Sosia")) return new TwinProblem("newer_format", "This twin was written by a newer Sosia. Update Sosia to read it.", error);
  if (message.includes("is not a twin") || errcode === SQLITE_NOTADB) return new TwinProblem("no_twin", "The file in the twin's folder is not a twin.", error);
  // Any other fault says nothing about whether there is a twin.
  return new TwinProblem("unreadable", "Sosia could not open the twin. It was left as it was. Try again in a moment.", error);
}

/** openTwin() for anybody but the command line: it throws only a TwinProblem. */
export function openTwinOrSay(home: string): DatabaseSync {
  if (!fs.existsSync(twinDbPath(home))) throw new TwinProblem("no_twin", "There is no twin yet.");
  try {
    return openTwin(home);
  } catch (error) {
    throw whyNotOpen(error);
  }
}
