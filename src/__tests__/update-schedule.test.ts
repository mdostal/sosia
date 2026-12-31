import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { updateSchedule, UPDATE_EVERY } from "../app/update-schedule.ts";

let home: string;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-schedule-")); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-01")); });
afterEach(() => { vi.useRealTimers(); fs.rmSync(home, { recursive: true, force: true }); });

it("looks every five minutes, retains results, and keeps the deadline across restarts", async () => {
  const check = vi.fn(async () => "release");
  const options = { home, enabled: () => true, check };
  const first = updateSchedule(options);
  await first.run();
  await vi.advanceTimersByTimeAsync(UPDATE_EVERY - 60_000);
  expect(check).toHaveBeenCalledTimes(1);
  first.stop();
  const next = updateSchedule(options);
  await next.run();
  expect(check).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(check).toHaveBeenCalledTimes(2);
  expect(next.value).toBe("release");
  next.stop();
});

it("retries failures later and stops all scheduled work on close", async () => {
  const check = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("back");
  const schedule = updateSchedule({ home, enabled: () => true, check });
  await expect(schedule.run()).rejects.toThrow("offline");
  await vi.advanceTimersByTimeAsync(UPDATE_EVERY - 60_000);
  expect(check).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(schedule.value).toBe("back");
  schedule.stop();
  await vi.advanceTimersByTimeAsync(UPDATE_EVERY);
  expect(check).toHaveBeenCalledTimes(2);
});

it("does nothing while disabled and coalesces explicit looks", async () => {
  let enabled = false;
  let finish!: (value: string) => void;
  const check = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
  const schedule = updateSchedule({ home, enabled: () => enabled, check });
  await schedule.run(true);
  await vi.advanceTimersByTimeAsync(UPDATE_EVERY);
  expect(check).not.toHaveBeenCalled();
  enabled = true;
  const a = schedule.run(true);
  const b = schedule.run(true);
  await Promise.resolve();
  expect(check).toHaveBeenCalledTimes(1);
  finish("ready");
  expect(await a).toBe("ready");
  expect(await b).toBe("ready");
  enabled = false;
  await vi.advanceTimersByTimeAsync(UPDATE_EVERY);
  expect(check).toHaveBeenCalledTimes(1);
  schedule.stop();
});


it("does not retry early when the wall clock moves backwards", async () => {
  const check = vi.fn(async () => "ok");
  const schedule = updateSchedule({ home, enabled: () => true, check });
  await schedule.run();
  vi.setSystemTime(new Date("2025-12-31"));
  await schedule.run();
  expect(check).toHaveBeenCalledTimes(1);
  schedule.stop();
});

it("sets a release that would not install aside, across restarts, and no other", async () => {
  const options = { home, enabled: () => true, check: async () => "ok" };
  const first = updateSchedule(options);
  first.setAside("9.0.0", 60_000);
  await first.run(true);
  first.stop();
  const next = updateSchedule(options);
  expect(next.isAside("9.0.0")).toBe(true);
  expect(next.isAside("9.0.1")).toBe(false);
  vi.setSystemTime(Date.now() + 60_000);
  expect(next.isAside("9.0.0")).toBe(false);
  next.stop();
});

it("looks itself after an automatic look that was already under way", async () => {
  const kinds: boolean[] = [];
  const schedule = updateSchedule({ home, enabled: () => true, check: async (manual) => { kinds.push(manual); return "ok"; } });
  await Promise.all([schedule.run(), schedule.run(true), schedule.run(true)]);
  expect(kinds).toEqual([false, true]);
  schedule.stop();
});
