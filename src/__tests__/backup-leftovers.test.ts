import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { cleanupBackupLeftovers } from "../backup-leftovers.ts";
import { BusyError } from "../lock.ts";

let home: string;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-leftovers-")); fs.mkdirSync(path.join(home, "backups")); });
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));
function manualParts(pid: number): string[] {
  const part = path.join(home, "backups", `sosia-2026-07-01T10-00-00Z.sosia.part-${pid}-1234abcd`);
  fs.writeFileSync(part, "invented archive bytes");
  fs.writeFileSync(`${part}-journal`, "invented journal bytes");
  fs.mkdirSync(`${part}.d`); fs.writeFileSync(path.join(`${part}.d`, "0.db"), "invented database bytes");
  return [part, `${part}-journal`, `${part}.d`];
}
it("removes dead default manual partial archives, journals and plaintext work directories only", () => {
  const parts = manualParts(2147483647);
  const unrelated = path.join(home, "backups", "owner.sosia.part-2147483647-1234abcd"); fs.writeFileSync(unrelated, "keep");
  const complete = path.join(home, "backups", "sosia-2026-07-01T10-00-00Z.sosia"); fs.writeFileSync(complete, "keep");
  cleanupBackupLeftovers(home, { requireIdle: true });
  for (const file of parts) expect(fs.existsSync(file)).toBe(false);
  expect(fs.readFileSync(unrelated, "utf8")).toBe("keep"); expect(fs.readFileSync(complete, "utf8")).toBe("keep");
});
it("refuses live young default manual partials, but expires a reused pid after a day", () => {
  const parts = manualParts(process.pid);
  expect(() => cleanupBackupLeftovers(home, { requireIdle: true })).toThrow(BusyError);
  for (const file of parts) expect(fs.existsSync(file)).toBe(true);
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
  for (const file of parts) fs.utimesSync(file, old, old);
  cleanupBackupLeftovers(home, { requireIdle: true });
  for (const file of parts) expect(fs.existsSync(file)).toBe(false);
});
