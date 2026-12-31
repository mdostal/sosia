// A stalled scheduled copy must not keep the app from opening or closing.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { runAutomaticBackup, type AutomaticBackupState } from "../automatic-backup.ts";

vi.mock("../automatic-backup.ts", async importOriginal => ({
  ...await importOriginal<typeof import("../automatic-backup.ts")>(),
  runAutomaticBackup: vi.fn(),
}));

let root: string;
let server: AppServer | undefined;
let release: (() => void) | undefined;
let flight: Promise<AutomaticBackupState> | undefined;
const unchanged: AutomaticBackupState = { destination: "", lastSuccess: null, lastFile: null, error: null, warning: null };
function stall(): Promise<AutomaticBackupState> {
  flight = new Promise(resolve => { release = () => resolve(unchanged); });
  return flight;
}
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-backup-lifecycle-"));
  vi.mocked(runAutomaticBackup).mockReset();
});
afterEach(async () => {
  release?.();
  await flight;
  flight = undefined;
  release = undefined;
  await server?.close();
  server = undefined;
  fs.rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

async function settlesWithin(promise: Promise<unknown>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise.then(() => true),
      new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 250); }),
    ]);
  } finally { clearTimeout(timer); }
}

it("returns the listening server before starting a stalled backup", async () => {
  vi.mocked(runAutomaticBackup).mockImplementation(stall);
  const starting = startServer({ home: path.join(root, "home"), session: new Session(), backupQuietMs: 0 });
  let returned = false;
  const opened = starting.then(value => { server = value; returned = true; });
  try {
    expect(await settlesWithin(opened)).toBe(true);
    expect(returned).toBe(true);
    expect(runAutomaticBackup).not.toHaveBeenCalled();
    await expect.poll(() => vi.mocked(runAutomaticBackup).mock.calls.length).toBe(1);
    const health = await fetch(`${server!.url}healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });
  } finally {
    release?.();
    await opened;
  }
});

it("aborts a stalled backup and closes without waiting for it", async () => {
  vi.mocked(runAutomaticBackup).mockImplementation(stall);
  server = await startServer({ home: path.join(root, "home"), session: new Session(), backupQuietMs: 0 });
  await expect.poll(() => vi.mocked(runAutomaticBackup).mock.calls.length).toBe(1);
  const call = vi.mocked(runAutomaticBackup).mock.calls.at(-1)?.[0];
  const closing = server.close();
  try {
    expect(await settlesWithin(closing)).toBe(true);
    expect(call?.signal?.aborted).toBe(true);
  } finally {
    release?.();
    await closing;
    await flight;
  }
});

it("waits three quiet minutes, and at most two hours on a day without a pause", async () => {
  const intervals = vi.spyOn(globalThis, "setInterval");
  const clock = vi.spyOn(Date, "now");
  const opened = Date.UTC(2026, 0, 5, 9);
  clock.mockReturnValue(opened);
  vi.mocked(runAutomaticBackup).mockResolvedValue(unchanged);
  server = await startServer({ home: path.join(root, "home"), session: new Session() });
  const tick = intervals.mock.calls.findLast(([, delay]) => delay === 60_000)?.[0] as () => void;
  const at = async (minutes: number, tap = false) => {
    clock.mockReturnValue(opened + minutes * 60_000);
    if (tap) await fetch(`${server!.url}api/nothing-here`, { method: "POST" });
    tick();
    await nextTurn();
    return vi.mocked(runAutomaticBackup).mock.calls.length;
  };
  expect(await at(2)).toBe(0);
  expect(await at(3)).toBe(1);
  // Something changes every two minutes: nothing starts, until two hours have passed.
  for (let m = 5; m < 123; m += 2) expect(await at(m, true)).toBe(1);
  expect(await at(123, true)).toBe(2);
});

it("cancels the first scheduled backup when closed immediately after opening", async () => {
  vi.mocked(runAutomaticBackup).mockResolvedValue(unchanged);
  server = await startServer({ home: path.join(root, "home"), session: new Session(), backupQuietMs: 0 });
  await server.close();
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(runAutomaticBackup).not.toHaveBeenCalled();
});
