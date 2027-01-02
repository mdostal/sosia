// Stops a piece of work in the middle, as a full disk or a crash would.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { vi } from "vitest";

/** Runs it and stops at the n-th write to a database or the folder. True when it got to the end before that. */
export function stopAt(count: number, work: () => void): boolean {
  let left = count;
  const tick = (): void => { left -= 1; if (left === 0) throw new Error("the lights went out"); };
  const exec = DatabaseSync.prototype.exec, { rmSync, renameSync, writeFileSync } = fs;
  const spies = [
    vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (this: DatabaseSync, sql: string) { if (/BEGIN|COMMIT|VACUUM/.test(sql)) tick(); exec.call(this, sql); }),
    vi.spyOn(fs, "rmSync").mockImplementation((file, options) => { if (!/tmp|lock/.test(path.basename(String(file)))) tick(); rmSync(file, options); }),
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => { tick(); renameSync(from, to); }),
    vi.spyOn(fs, "writeFileSync").mockImplementation((...args) => { tick(); writeFileSync(...args); }),
  ];
  try { work(); return left > 0; } catch (error) { if (String(error).includes("the lights went out")) return false; throw error; } finally { for (const spy of spies) spy.mockRestore(); }
}
