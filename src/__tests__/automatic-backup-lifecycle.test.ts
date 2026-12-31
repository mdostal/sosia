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
  const starting = startServer({ home: path.join(root, "home"), session: new Session() });
  let returned = false;
  const opened = starting.then(value => { server = value; returned = true; });
  try {
    expect(await settlesWithin(opened)).toBe(true);
    expect(returned).toBe(true);
    expect(runAutomaticBackup).not.toHaveBeenCalled();
    await nextTurn();
    expect(runAutomaticBackup).toHaveBeenCalledOnce();
    const health = await fetch(`${server!.url}healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });
  } finally {
    release?.();
    await opened;
  }
});

it("aborts a stalled backup and closes without waiting for it", async () => {
  const intervals = vi.spyOn(globalThis, "setInterval");
  vi.mocked(runAutomaticBackup).mockResolvedValue(unchanged);
  server = await startServer({ home: path.join(root, "home"), session: new Session() });
  // Delay the next scheduled attempt without changing the HTTP server's timers.
  vi.mocked(runAutomaticBackup).mockImplementation(stall);
  // The first attempt runs on the next event-loop turn after startServer returns.
  await nextTurn();
  const tick = intervals.mock.calls.findLast(([, delay]) => delay === 60_000)?.[0];
  expect(tick).toBeTypeOf("function");
  (tick as () => void)();
  expect(release).toBeTypeOf("function");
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

it("cancels the first scheduled backup when closed immediately after opening", async () => {
  vi.mocked(runAutomaticBackup).mockResolvedValue(unchanged);
  server = await startServer({ home: path.join(root, "home"), session: new Session() });
  await server.close();
  await nextTurn();
  expect(runAutomaticBackup).not.toHaveBeenCalled();
});
