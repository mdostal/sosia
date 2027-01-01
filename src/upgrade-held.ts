// The mark that says the owner took an upgrade back (rt-43). While it is there,
// nothing upgrades the twin until the owner asks. It names the format it is
// for, so a mark left by a crash, beside a twin of another format, does nothing.
// Imports neither home.ts nor upgrade.ts: both come to it.
import fs from "node:fs";
import path from "node:path";

import { renameLocked } from "./private-folder.ts";

export const UPGRADE_HELD_FILE = "upgrade-held.json";

export interface UpgradeHeld {
  format: number;
  at: string;
  /** The Sosia to install for a twin of this format. */
  installVersion: string;
}

export class UpgradeHeldError extends Error {
  constructor() {
    super("This twin is as it was before the update. This version leaves it alone until you ask for the update: `sosia upgrade`.");
  }
}

const markPath = (home: string): string => path.join(home, UPGRADE_HELD_FILE);

/** The mark, when it is for a twin of this format. One that cannot be read holds too: only the owner's word lets it go. */
export function upgradeHeld(home: string, format: number): UpgradeHeld | null {
  let text: string;
  try {
    text = fs.readFileSync(markPath(home), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  try {
    const held = JSON.parse(text) as UpgradeHeld;
    if (Number.isInteger(held.format)) return held.format === format ? held : null;
  } catch {
    // Half a mark, or none of ours.
  }
  return { format, at: "", installVersion: "" };
}

/** Whole or not at all, and on the disk before this returns. */
export function writeUpgradeHeld(home: string, held: UpgradeHeld): void {
  const file = markPath(home);
  const next = `${file}.tmp`;
  fs.rmSync(next, { force: true });
  try {
    fs.writeFileSync(next, `${JSON.stringify(held, null, 2)}\n`, { mode: 0o600, flush: true });
    renameLocked(next, file);
  } finally {
    fs.rmSync(next, { force: true });
  }
}

export function releaseUpgradeHeld(home: string): void {
  fs.rmSync(markPath(home), { force: true });
}
