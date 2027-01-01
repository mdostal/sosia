// Reading all papers in the app's server (rt-73, PANT-4868).
// Keeps reading progress across restarts in `reading.json` beside `twin.db`
// (counts, states and times only — never any paper name or word), resumes
// automatically on restart unless the owner pressed Stop (`byOwner`), treats
// plan rate limits (`too_many`) distinctly with an hourly single-paper retry,
// measures msPerPaper after 5 papers, and calls `runAuto` silently when a
// reading finishes (taking `NotYetError` while passes are shut).
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { NotYetError, runAuto } from "../auto-accept.ts";
import { BUSY_WAIT_MS, getMeta, openTwin, TWIN_APPLICATION_ID, TWIN_FORMAT, twinDbPath } from "../home.ts";
import { BusyError } from "../lock.ts";
import type { ModelClient, ModelErrorCode } from "../model/client.ts";
import { privateFolder } from "../private-folder.ts";
import { DecisionError, MirrorError } from "../record.ts";
import { upgradeHeld } from "../upgrade-held.ts";
import { planToRead, readAll, ReadingBusyError, readingLockHolder, takeReadingLock, type ReadPlan } from "./read-all.ts";
import { registerReadingCacheClearer } from "./reading-cache.ts";

/** File in the twin's folder holding counts, states and times only (never paper names or words). */
export const READING_FILE = "reading.json";
/** How long to wait before trying one paper again after a plan rate limit (`too_many`). */
export const LIMIT_RETRY_MS = 60 * 60 * 1000;
/** Papers read before `msPerPaper` becomes a number (null before this). */
export const MS_PER_PAPER_MIN = 5;

export type ReadingStatus = "going" | "stopped" | "limit" | "done";
export type ReadingStopCode = ModelErrorCode | "incomplete" | "write_problem";

export interface ReadingState {
  state: ReadingStatus;
  byOwner: boolean;
  read: number;
  left: number;
  held: number;
  close: number;
  msPerPaper: number | null;
  stopped: string | null;
}

export interface ReadingRuntime {
  hasStarted: boolean;
  inFlightId: number | null;
  restarted: boolean;
  stopCode: ReadingStopCode | null;
  nextRetryAt: string | null;
  followOn: boolean;
  failedPapers: ReadonlyMap<number, string>;
  runBase: number;
}

export interface ReadingOptions {
  /** Override the delay between single-paper retries while in `"limit"` state (default 1 hour). */
  retryIntervalMs?: number;
  /** Clock in ms (for deterministic timing tests). */
  now?: () => number;
  /** ISO timestamp passed to `readAll` / `runAuto` (for tests). */
  at?: string;
  /** Optional writer for `reading.json` (used to test disk-full handling cleanly). */
  writeStateFile?: (file: string, content: string) => void;
  /** Optional follow-on pass runner (defaults to `runAuto`). */
  runPass?: (home: string, opts?: { stop?: () => boolean }) => Promise<unknown>;
  /** Internal flag set by `resumeReading` so the UI can note reading went on by itself. */
  _restarted?: boolean;
}

interface PersistedReading extends ReadingState {
  startedAt: string | null;
  updatedAt: string;
  elapsedMs: number;
  measured: number;
}

interface ActiveRunner {
  readonly key: string;
  state: ReadingState;
  startedAt: string | null;
  elapsedMs: number;
  measured: number;
  running: boolean;
  followOn: boolean;
  refreshCounts: boolean;
  stopReason: "owner" | "shutdown" | null;
  inFlight: number[];
  restarted: boolean;
  stopCode: ReadingStopCode | null;
  nextRetryAt: string | null;
  failedPapers: Map<number, string>;
  runBase: number;
  abort: AbortController;
  retryTimer: ReturnType<typeof setTimeout> | null;
  done: Promise<void>;
  writeStateFile?: (file: string, content: string) => void;
  now: () => number;
}

interface ActiveFollowOn {
  abort: AbortController;
  done: Promise<void>;
}

const STOP_WORDS: Readonly<Record<ModelErrorCode, string>> = {
  too_many: "Your plan's limit was reached. What was found is kept; Sosia will try again later or when you press Go on.",
  no_model: "No model is chosen yet.",
  bad_key: "The model's key was refused.",
  offline: "The model could not be reached.",
  model_not_running: "The model is not running right now.",
  unknown_model: "That model was not found.",
  not_signed_in: "Sign in to your model first.",
  unsafe_tools: "The model could not be used safely.",
  failed: "The model did not answer several times in a row.",
};

const INCOMPLETE_WORDS = "Some papers could not be read. Press Go on to try them again.";
const WRITE_PROBLEM_WORDS = "Sosia could not save its place while reading.";
const VALID_STATES: ReadonlySet<string> = new Set<ReadingStatus>(["going", "stopped", "limit", "done"]);

/** Recovers the machine stop code from the plain-word `stopped` message in `reading.json`. */
export function stopCodeFromWords(stopped: string | null): ReadingStopCode | null {
  if (!stopped) return null;
  if (stopped === INCOMPLETE_WORDS) return "incomplete";
  if (stopped === WRITE_PROBLEM_WORDS) return "write_problem";
  for (const [code, words] of Object.entries(STOP_WORDS) as Array<[ModelErrorCode, string]>) {
    if (words === stopped) return code;
  }
  return "failed";
}

const runners = new Map<string, ActiveRunner>();
const activeFollowOns = new Map<string, Set<ActiveFollowOn>>();

function resolveHome(home: string): string {
  try {
    return fs.realpathSync(home);
  } catch {
    return path.resolve(home);
  }
}

export const readingPath = (home: string): string => path.join(home, READING_FILE);

function snapshotOf(state: ReadingState): ReadingState {
  return {
    state: state.state,
    byOwner: state.byOwner,
    read: state.read,
    left: state.left,
    held: state.held,
    close: state.close,
    msPerPaper: state.msPerPaper,
    stopped: state.stopped,
  };
}

function readPersisted(home: string): PersistedReading | null {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(readingPath(home), "utf8"));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.state !== "string" || !VALID_STATES.has(obj.state)) return null;
  const num = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback);
  const msPerPaper = typeof obj.msPerPaper === "number" && Number.isFinite(obj.msPerPaper) && obj.msPerPaper >= 0 ? obj.msPerPaper : null;
  return {
    state: obj.state as ReadingStatus,
    byOwner: obj.byOwner === true,
    read: num(obj.read),
    left: num(obj.left),
    held: num(obj.held),
    close: num(obj.close),
    msPerPaper,
    stopped: typeof obj.stopped === "string" ? obj.stopped : null,
    startedAt: typeof obj.startedAt === "string" ? obj.startedAt : null,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
    elapsedMs: num(obj.elapsedMs),
    measured: num(obj.measured),
  };
}

function defaultWriteStateFile(file: string, content: string): void {
  const dir = path.dirname(file);
  privateFolder(dir);
  const tmp = path.join(dir, `.reading-${process.pid}-${randomBytes(4).toString("hex")}.tmp`);
  try {
    fs.writeFileSync(tmp, content, { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (error) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* best effort cleanup */
    }
    throw error;
  }
}

/**
 * Persists counts, states and times only (never any paper name or word) to `reading.json`.
 * Write errors (such as a full disk) are caught so the reading keeps going without crashing the server.
 */
function persist(
  home: string,
  data: PersistedReading,
  writeStateFile?: (file: string, content: string) => void,
): boolean {
  const clean: PersistedReading = {
    state: data.state,
    byOwner: data.byOwner,
    read: Math.max(0, Math.floor(data.read)),
    left: Math.max(0, Math.floor(data.left)),
    held: Math.max(0, Math.floor(data.held)),
    close: Math.max(0, Math.floor(data.close)),
    msPerPaper: data.msPerPaper === null ? null : Math.max(0, Math.round(data.msPerPaper)),
    stopped: data.stopped,
    startedAt: data.startedAt,
    updatedAt: data.updatedAt,
    elapsedMs: Math.max(0, Math.round(data.elapsedMs)),
    measured: Math.max(0, Math.floor(data.measured)),
  };
  const payload = `${JSON.stringify(clean, null, 2)}\n`;
  try {
    (writeStateFile ?? defaultWriteStateFile)(readingPath(home), payload);
    return true;
  } catch {
    return false;
  }
}

function persistRunner(runner: ActiveRunner): boolean {
  return persist(
    runner.key,
    {
      ...snapshotOf(runner.state),
      startedAt: runner.startedAt,
      updatedAt: new Date(runner.now()).toISOString(),
      elapsedMs: runner.elapsedMs,
      measured: runner.measured,
    },
    runner.writeStateFile,
  );
}

/**
 * Inspects a twin read-only without ever calling `openTwin` or upgrading an older format.
 * Ensures an upgrade or unupgraded twin never auto-resumes or triggers a pass.
 */
function readPlanReadOnly(home: string): ReadPlan | null {
  const file = twinDbPath(home);
  if (!fs.existsSync(file)) return null;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
    const appId = Number((db.prepare("PRAGMA application_id").get() as { application_id: number }).application_id);
    if (appId !== TWIN_APPLICATION_ID) return null;
    const format = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
    if (format !== TWIN_FORMAT) return null;
    if (upgradeHeld(home, format)) return null;
    const hasMeta = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'twin_meta'").get();
    if (!hasMeta || getMeta(db, "mode") !== "own") return null;
    return planToRead(db);
  } catch {
    return null;
  } finally {
    if (db?.isOpen) db.close();
  }
}

function computeMsPerPaper(elapsedMs: number, measured: number): number | null {
  if (measured < MS_PER_PAPER_MIN) return null;
  return Math.max(0, Math.round(elapsedMs / measured));
}

async function runFollowOnPass(runner: ActiveRunner, opts: ReadingOptions): Promise<void> {
  if (runner.stopReason !== null || runner.abort.signal.aborted) return;
  const key = runner.key;

  const abort = new AbortController();
  const onRunnerAbort = (): void => abort.abort();
  runner.abort.signal.addEventListener("abort", onRunnerAbort, { once: true });

  const entry: ActiveFollowOn = { abort, done: Promise.resolve() };
  let set = activeFollowOns.get(key);
  if (!set) {
    set = new Set();
    activeFollowOns.set(key, set);
  }
  set.add(entry);
  runner.followOn = true;

  const task = (async () => {
    try {
      if (runner.stopReason !== null || runner.abort.signal.aborted || abort.signal.aborted) return;
      const shouldStop = (): boolean =>
        runner.stopReason !== null || runner.abort.signal.aborted || abort.signal.aborted;
      await (opts.runPass
        ? opts.runPass(key, { stop: shouldStop })
        : runAuto(key, { ...(opts.at ? { now: opts.at } : {}), stop: shouldStop }));
    } catch (error) {
      if (error instanceof NotYetError || error instanceof DecisionError || error instanceof BusyError || error instanceof MirrorError) {
        return;
      }
      // Never surface a follow-on pass failure as an error on the completed reading or crash the server.
    } finally {
      runner.followOn = false;
      runner.abort.signal.removeEventListener("abort", onRunnerAbort);
      const current = activeFollowOns.get(key);
      if (current) {
        current.delete(entry);
        if (current.size === 0) activeFollowOns.delete(key);
      }
    }
  })();

  entry.done = task;
  await task;
}

function scheduleLimitRetry(runner: ActiveRunner, reader: ModelClient, opts: ReadingOptions, delayMs: number): void {
  if (runner.stopReason !== null || runners.get(runner.key) !== runner) return;
  if (runner.retryTimer) {
    clearTimeout(runner.retryTimer);
    runner.retryTimer = null;
  }
  const wait = Math.max(0, delayMs);
  runner.nextRetryAt = new Date(runner.now() + wait).toISOString();
  const timer = setTimeout(() => {
    runner.retryTimer = null;
    runner.nextRetryAt = null;
    if (runner.stopReason !== null || runners.get(runner.key) !== runner) return;
    const attempt = retryOnePaper(runner, reader, opts);
    runner.done = attempt.catch(() => {});
  }, wait);
  timer.unref();
  runner.retryTimer = timer;
}

async function retryOnePaper(runner: ActiveRunner, reader: ModelClient, opts: ReadingOptions): Promise<void> {
  const isCurrent = (): boolean => runners.get(runner.key) === runner;
  if (runner.stopReason !== null || !isCurrent()) return;
  const retryIntervalMs = opts.retryIntervalMs ?? LIMIT_RETRY_MS;
  let releaseLock: () => void;
  try {
    releaseLock = takeReadingLock(runner.key, "server");
  } catch {
    // Another reading holds the lock right now; wait another interval.
    scheduleLimitRetry(runner, reader, opts, retryIntervalMs);
    return;
  }
  if (runner.stopReason !== null || !isCurrent()) {
    releaseLock();
    return;
  }
  runner.running = true;
  runner.abort = new AbortController();
  const baseElapsed = runner.elapsedMs;
  const baseMeasured = runner.measured;
  const runStart = runner.now();
  let runRead = 0;
  let stopCode: ModelErrorCode | null = null;
  let stopped = false;

  try {
    const report = await readAll(runner.key, reader, {
      max: 1,
      signal: runner.abort.signal,
      ...(opts.at ? { now: opts.at } : {}),
      by: "server",
      _alreadyLocked: true,
      onPlan: (plan) => {
        runner.state.read = plan.passedOver.readBefore;
        runner.state.left = plan.waiting.length;
        runner.state.held = plan.actuallyHeld;
        runner.state.close = plan.passedOver.close;
      },
      onPaperStart: (paper) => {
        if (!runner.inFlight.includes(paper.id)) runner.inFlight.push(paper.id);
      },
      onPaper: (event, rep) => {
        runner.inFlight = runner.inFlight.filter((id) => id !== event.id);
        if (event.kind === "read") {
          runner.failedPapers.delete(event.id);
          runRead += 1;
          runner.state.read += 1;
          runner.measured = baseMeasured + runRead;
          runner.elapsedMs = baseElapsed + Math.max(0, runner.now() - runStart);
          runner.state.msPerPaper = computeMsPerPaper(runner.elapsedMs, runner.measured);
        } else if (event.kind === "held") {
          runner.failedPapers.delete(event.id);
          runner.state.held += 1;
        } else if (event.kind === "unclear" || event.kind === "failed") {
          runner.failedPapers.set(event.id, event.reason ?? "Could not be read.");
        } else if (event.kind === "gone" || event.kind === "unlooked") {
          runner.failedPapers.delete(event.id);
        }
        runner.state.left = rep.left;
        if (runner.stopReason === null && isCurrent()) persistRunner(runner);
      },
      onStop: (code) => {
        stopCode = code;
        stopped = true;
      },
    });
    runner.inFlight = [];

    if (!isCurrent()) {
      releaseLock();
      runner.running = false;
      return;
    }
    if (runner.stopReason === "owner") {
      runner.state.state = "stopped";
      runner.state.byOwner = true;
      runner.state.stopped = null;
      runner.stopCode = null;
      runner.nextRetryAt = null;
      persistRunner(runner);
      releaseLock();
      runner.running = false;
      return;
    }
    if (runner.stopReason === "shutdown") {
      persistRunner(runner);
      releaseLock();
      runner.running = false;
      return;
    }
    if (stopCode === "too_many") {
      runner.state.state = "limit";
      runner.state.byOwner = false;
      runner.state.stopped = STOP_WORDS.too_many;
      runner.stopCode = "too_many";
      persistRunner(runner);
      releaseLock();
      runner.running = false;
      scheduleLimitRetry(runner, reader, opts, retryIntervalMs);
      return;
    }
    if (stopped || report.stopped !== null) {
      runner.state.state = "stopped";
      runner.state.byOwner = false;
      runner.stopCode = stopCode ?? "failed";
      runner.nextRetryAt = null;
      runner.state.stopped = stopCode ? STOP_WORDS[stopCode] : STOP_WORDS.failed;
      persistRunner(runner);
      releaseLock();
      runner.running = false;
      return;
    }
    if (report.left === 0) {
      runner.state.state = "done";
      runner.state.byOwner = false;
      runner.state.stopped = null;
      runner.stopCode = null;
      runner.nextRetryAt = null;
      runner.failedPapers.clear();
      persistRunner(runner);
      releaseLock();
      runner.running = false;
      await runFollowOnPass(runner, opts);
      return;
    }
    // The limit lifted and papers remain: keep the lock and read the rest!
    runner.state.state = "going";
    runner.state.byOwner = false;
    runner.state.stopped = null;
    runner.stopCode = null;
    runner.nextRetryAt = null;
    persistRunner(runner);
    await executeReading(runner, reader, releaseLock, opts);
  } catch {
    runner.inFlight = [];
    try {
      releaseLock();
    } catch {
      /* already released */
    }
    runner.running = false;
    if (isCurrent() && runner.stopReason === null) {
      runner.state.state = "stopped";
      runner.state.byOwner = false;
      runner.stopCode = "write_problem";
      runner.nextRetryAt = null;
      runner.state.stopped = WRITE_PROBLEM_WORDS;
      persistRunner(runner);
    }
  }
}

async function executeReading(
  runner: ActiveRunner,
  reader: ModelClient,
  releaseLock: () => void,
  opts: ReadingOptions,
): Promise<void> {
  const isCurrent = (): boolean => runners.get(runner.key) === runner;
  const retryIntervalMs = opts.retryIntervalMs ?? LIMIT_RETRY_MS;
  const baseElapsed = runner.elapsedMs;
  const baseMeasured = runner.measured;
  const runStart = runner.now();
  let runRead = 0;
  let stopCode: ModelErrorCode | null = null;
  let stopped = false;
  let lockReleased = false;
  const letGo = (): void => {
    if (lockReleased) return;
    lockReleased = true;
    releaseLock();
  };

  try {
    const report = await readAll(runner.key, reader, {
      signal: runner.abort.signal,
      ...(opts.at ? { now: opts.at } : {}),
      by: "server",
      _alreadyLocked: true,
      onPlan: (plan) => {
        runner.state.read = plan.passedOver.readBefore;
        runner.state.left = plan.waiting.length;
        runner.state.held = plan.actuallyHeld;
        runner.state.close = plan.passedOver.close;
        if (runner.stopReason === null && isCurrent()) persistRunner(runner);
      },
      onPaperStart: (paper) => {
        if (!runner.inFlight.includes(paper.id)) runner.inFlight.push(paper.id);
      },
      onPaper: (event, rep) => {
        runner.inFlight = runner.inFlight.filter((id) => id !== event.id);
        if (event.kind === "read") {
          runner.failedPapers.delete(event.id);
          runRead += 1;
          runner.state.read += 1;
          runner.measured = baseMeasured + runRead;
          runner.elapsedMs = baseElapsed + Math.max(0, runner.now() - runStart);
          runner.state.msPerPaper = computeMsPerPaper(runner.elapsedMs, runner.measured);
        } else if (event.kind === "held") {
          runner.failedPapers.delete(event.id);
          runner.state.held += 1;
        } else if (event.kind === "unclear" || event.kind === "failed") {
          runner.failedPapers.set(event.id, event.reason ?? "Could not be read.");
        } else if (event.kind === "gone" || event.kind === "unlooked") {
          runner.failedPapers.delete(event.id);
        }
        runner.state.left = rep.left;
        if (runner.stopReason === null && isCurrent()) persistRunner(runner);
      },
      onStop: (code) => {
        stopCode = code;
        stopped = true;
      },
    });
    runner.inFlight = [];

    if (!isCurrent()) {
      return;
    }
    if (runner.stopReason === "owner") {
      runner.state.state = "stopped";
      runner.state.byOwner = true;
      runner.state.stopped = null;
      runner.stopCode = null;
      runner.nextRetryAt = null;
      persistRunner(runner);
      return;
    }
    if (runner.stopReason === "shutdown") {
      // Preserve "going" and byOwner: false so the next server start continues automatically.
      persistRunner(runner);
      return;
    }
    if (stopCode === "too_many") {
      runner.state.state = "limit";
      runner.state.byOwner = false;
      runner.state.stopped = STOP_WORDS.too_many;
      runner.stopCode = "too_many";
      persistRunner(runner);
      letGo();
      runner.running = false;
      scheduleLimitRetry(runner, reader, opts, retryIntervalMs);
      return;
    }
    if (stopped || report.stopped !== null) {
      runner.state.state = "stopped";
      runner.state.byOwner = false;
      runner.stopCode = stopCode ?? "failed";
      runner.nextRetryAt = null;
      runner.state.stopped = stopCode ? STOP_WORDS[stopCode] : STOP_WORDS.failed;
      persistRunner(runner);
      return;
    }
    if (report.left > 0) {
      runner.state.state = "stopped";
      runner.state.byOwner = false;
      runner.stopCode = "incomplete";
      runner.nextRetryAt = null;
      runner.state.stopped = INCOMPLETE_WORDS;
      persistRunner(runner);
      return;
    }
    runner.state.state = "done";
    runner.state.byOwner = false;
    runner.state.stopped = null;
    runner.stopCode = null;
    runner.nextRetryAt = null;
    runner.failedPapers.clear();
    persistRunner(runner);
    letGo();
    runner.running = false;
    await runFollowOnPass(runner, opts);
  } catch {
    if (!isCurrent()) return;
    if (runner.stopReason === "owner") {
      runner.state.state = "stopped";
      runner.state.byOwner = true;
      runner.state.stopped = null;
      runner.stopCode = null;
      runner.nextRetryAt = null;
      persistRunner(runner);
    } else if (runner.stopReason === "shutdown") {
      persistRunner(runner);
    } else {
      runner.state.state = "stopped";
      runner.state.byOwner = false;
      runner.stopCode = "write_problem";
      runner.nextRetryAt = null;
      runner.state.stopped = WRITE_PROBLEM_WORDS;
      persistRunner(runner);
    }
  } finally {
    runner.inFlight = [];
    letGo();
    runner.running = false;
  }
}

async function startAfterPrevious(
  prev: ActiveRunner,
  runner: ActiveRunner,
  reader: ModelClient,
  opts: ReadingOptions,
): Promise<void> {
  await prev.done;
  const isCurrent = (): boolean => runners.get(runner.key) === runner;
  if (!isCurrent()) {
    runner.running = false;
    return;
  }
  if (runner.stopReason === "owner") {
    runner.state.state = "stopped";
    runner.state.byOwner = true;
    runner.state.stopped = null;
    persistRunner(runner);
    runner.running = false;
    return;
  }
  if (runner.stopReason === "shutdown") {
    persistRunner(runner);
    runner.running = false;
    return;
  }
  let releaseLock: () => void;
  try {
    releaseLock = takeReadingLock(runner.key, "server");
  } catch (error) {
    runner.running = false;
    if (isCurrent() && runner.stopReason === null) {
      runner.state.state = "stopped";
      runner.state.byOwner = false;
      runner.state.stopped = error instanceof ReadingBusyError ? error.message : WRITE_PROBLEM_WORDS;
      persistRunner(runner);
    }
    return;
  }
  await executeReading(runner, reader, releaseLock, opts);
}

/**
 * Starts reading all unread papers for this twin in the background.
 * Refuses mirrors (`MirrorError`) before anything is sent.
 * Calling `startReading` while a reading is already running is a no-op and returns its state.
 */
export function startReading(home: string, reader: ModelClient, opts: ReadingOptions = {}): ReadingState {
  const key = resolveHome(home);
  const db = openTwin(key);
  let plan: ReadPlan;
  try {
    if (getMeta(db, "mode") !== "own") throw new MirrorError();
    plan = planToRead(db);
  } finally {
    db.close();
  }

  const existing = runners.get(key);
  if (existing?.running && existing.stopReason === null) {
    return snapshotOf(existing.state);
  }
  if (existing?.retryTimer) {
    clearTimeout(existing.retryTimer);
    existing.retryTimer = null;
  }

  const stopping = existing && existing.running && existing.stopReason !== null ? existing : null;
  let releaseLock: (() => void) | null = null;
  if (stopping) {
    // Still fail synchronously if an external/CLI process holds the reading lock.
    const holder = readingLockHolder(key);
    if (holder && (holder.by !== "server" || holder.pid !== process.pid)) {
      throw new ReadingBusyError(holder);
    }
  } else {
    releaseLock = takeReadingLock(key, "server");
  }

  const clock = opts.now ?? (() => Date.now());
  const prior = readPersisted(key);
  const elapsedMs = prior?.elapsedMs ?? existing?.elapsedMs ?? 0;
  const measured = prior?.measured ?? existing?.measured ?? 0;
  const startedAt = prior?.startedAt ?? existing?.startedAt ?? new Date(clock()).toISOString();
  const runBase =
    prior?.state === "done" || existing?.state.state === "done"
      ? plan.passedOver.readBefore
      : existing && existing.runBase <= plan.passedOver.readBefore
        ? existing.runBase
        : 0;

  const initialState: ReadingState = {
    state: plan.waiting.length === 0 ? "done" : "going",
    byOwner: false,
    read: plan.passedOver.readBefore,
    left: plan.waiting.length,
    held: plan.actuallyHeld,
    close: plan.passedOver.close,
    msPerPaper: computeMsPerPaper(elapsedMs, measured),
    stopped: null,
  };

  const runner: ActiveRunner = {
    key,
    state: initialState,
    startedAt,
    elapsedMs,
    measured,
    running: plan.waiting.length > 0,
    followOn: false,
    refreshCounts: false,
    stopReason: null,
    inFlight: [],
    restarted: opts._restarted === true,
    stopCode: null,
    nextRetryAt: null,
    failedPapers: new Map(),
    runBase,
    abort: new AbortController(),
    retryTimer: null,
    done: Promise.resolve(),
    writeStateFile: opts.writeStateFile,
    now: clock,
  };
  runners.set(key, runner);
  persistRunner(runner);

  if (plan.waiting.length === 0) {
    releaseLock?.();
    runner.done = stopping
      ? stopping.done
          .then(() => (runners.get(key) === runner && runner.stopReason === null ? runFollowOnPass(runner, opts) : undefined))
          .catch(() => {})
      : runFollowOnPass(runner, opts).catch(() => {});
    return snapshotOf(runner.state);
  }

  runner.done = stopping
    ? startAfterPrevious(stopping, runner, reader, opts).catch(() => {})
    : executeReading(runner, reader, releaseLock!, opts).catch(() => {});
  return snapshotOf(runner.state);
}

/**
 * Stops an active (or rate-limited) reading on the owner's request (`byOwner: true`).
 * A later server restart will keep it stopped until the owner presses Go on (`startReading`).
 */
export function stopReading(home: string): ReadingState {
  const key = resolveHome(home);
  const runner = runners.get(key);
  if (runner) {
    if (!runner.running && runner.retryTimer === null && runner.state.state === "done") {
      return readingState(key);
    }
    runner.stopReason = "owner";
    if (runner.retryTimer) {
      clearTimeout(runner.retryTimer);
      runner.retryTimer = null;
    }
    runner.state.state = "stopped";
    runner.state.byOwner = true;
    runner.state.stopped = null;
    runner.stopCode = null;
    runner.nextRetryAt = null;
    runner.restarted = false;
    runner.inFlight = [];
    persistRunner(runner);
    runner.abort.abort();
    return snapshotOf(runner.state);
  }
  const current = readingState(key);
  if (current.state === "done") {
    return current;
  }
  const next: ReadingState = { ...current, state: "stopped", byOwner: true, stopped: null };
  const prior = readPersisted(key);
  if (prior || fs.existsSync(twinDbPath(key))) {
    persist(key, {
      ...next,
      startedAt: prior?.startedAt ?? null,
      updatedAt: new Date().toISOString(),
      elapsedMs: prior?.elapsedMs ?? 0,
      measured: prior?.measured ?? 0,
    });
  }
  return next;
}

/** Current reading state for this twin. */
export function readingState(home: string): ReadingState {
  const key = resolveHome(home);
  const runner = runners.get(key);
  if (runner && (runner.running || runner.retryTimer !== null || runner.state.state !== "going")) {
    if (!runner.running || runner.refreshCounts) {
      runner.refreshCounts = false;
      const livePlan = readPlanReadOnly(key);
      if (livePlan) {
        runner.state.read = livePlan.passedOver.readBefore;
        runner.state.left = livePlan.waiting.length;
        runner.state.held = livePlan.actuallyHeld;
        runner.state.close = livePlan.passedOver.close;
      }
    }
    return snapshotOf(runner.state);
  }
  const persisted = readPersisted(key);
  const livePlan = readPlanReadOnly(key);
  if (persisted) {
    const someoneReads = readingLockHolder(key) !== null;
    const state: ReadingStatus = persisted.state === "going" && !someoneReads ? "stopped" : persisted.state;
    return {
      state,
      byOwner: persisted.byOwner,
      read: livePlan ? livePlan.passedOver.readBefore : persisted.read,
      left: livePlan ? livePlan.waiting.length : persisted.left,
      held: livePlan ? livePlan.actuallyHeld : persisted.held,
      close: livePlan ? livePlan.passedOver.close : persisted.close,
      msPerPaper: persisted.msPerPaper,
      stopped: persisted.stopped,
    };
  }
  if (livePlan) {
    return {
      state: "stopped",
      byOwner: false,
      read: livePlan.passedOver.readBefore,
      left: livePlan.waiting.length,
      held: livePlan.actuallyHeld,
      close: livePlan.passedOver.close,
      msPerPaper: null,
      stopped: null,
    };
  }
  return {
    state: "stopped",
    byOwner: false,
    read: 0,
    left: 0,
    held: 0,
    close: 0,
    msPerPaper: null,
    stopped: null,
  };
}

/** In-memory runtime details for the reading UI (never persisted to reading.json). */
export function readingRuntime(home: string): ReadingRuntime {
  const key = resolveHome(home);
  const runner = runners.get(key);
  if (runner) {
    return {
      hasStarted: true,
      inFlightId: runner.inFlight[0] ?? null,
      restarted: runner.restarted,
      stopCode: runner.stopCode ?? stopCodeFromWords(runner.state.stopped),
      nextRetryAt: runner.nextRetryAt,
      followOn: runner.followOn,
      failedPapers: new Map(runner.failedPapers),
      runBase: runner.runBase,
    };
  }
  const persisted = readPersisted(key);
  if (persisted) {
    const stopCode = stopCodeFromWords(persisted.stopped);
    const updatedMs = Date.parse(persisted.updatedAt);
    const nextRetryAt =
      persisted.state === "limit" && Number.isFinite(updatedMs)
        ? new Date(updatedMs + LIMIT_RETRY_MS).toISOString()
        : null;
    return {
      hasStarted: true,
      inFlightId: null,
      restarted: false,
      stopCode,
      nextRetryAt,
      followOn: false,
      failedPapers: new Map(),
      runBase: 0,
    };
  }
  return {
    hasStarted: false,
    inFlightId: null,
    restarted: false,
    stopCode: null,
    nextRetryAt: null,
    followOn: false,
    failedPapers: new Map(),
    runBase: 0,
  };
}

/** Whether `home` has an unfinished reading that was not stopped by the owner and should resume on server start. */
export function needsResume(home: string): boolean {
  const key = resolveHome(home);
  if (!fs.existsSync(readingPath(key))) return false;
  const persisted = readPersisted(key);
  return Boolean(persisted && !persisted.byOwner && persisted.state !== "done");
}

/**
 * Called once at the start of the server.
 * Never starts a reading the first time: only resumes a reading that was already
 * started and was not stopped by the owner (`byOwner === false`) and is not `"done"`.
 */
export function resumeReading(home: string, reader: ModelClient | null, opts: ReadingOptions = {}): void {
  const key = resolveHome(home);
  if (!fs.existsSync(readingPath(key))) return;
  const persisted = readPersisted(key);
  if (!persisted || persisted.byOwner || persisted.state === "done") return;
  if (!reader) return;
  const existing = runners.get(key);
  if (existing && (existing.running || existing.retryTimer !== null)) return;

  // Read-only check: never upgrades an older twin or touches a mirror.
  const plan = readPlanReadOnly(key);
  if (!plan) return;

  if (persisted.state === "limit") {
    const clock = opts.now ?? (() => Date.now());
    const retryIntervalMs = opts.retryIntervalMs ?? LIMIT_RETRY_MS;
    if (plan.waiting.length === 0) {
      const doneState: ReadingState = {
        state: "done",
        byOwner: false,
        read: plan.passedOver.readBefore,
        left: 0,
        held: plan.actuallyHeld,
        close: plan.passedOver.close,
        msPerPaper: computeMsPerPaper(persisted.elapsedMs, persisted.measured),
        stopped: null,
      };
      const runner: ActiveRunner = {
        key,
        state: doneState,
        startedAt: persisted.startedAt,
        elapsedMs: persisted.elapsedMs,
        measured: persisted.measured,
        running: false,
        followOn: false,
        refreshCounts: false,
        stopReason: null,
        inFlight: [],
        restarted: true,
        stopCode: null,
        nextRetryAt: null,
        failedPapers: new Map(),
        runBase: 0,
        abort: new AbortController(),
        retryTimer: null,
        done: Promise.resolve(),
        writeStateFile: opts.writeStateFile,
        now: clock,
      };
      runners.set(key, runner);
      persistRunner(runner);
      runner.done = runFollowOnPass(runner, opts).catch(() => {});
      return;
    }
    const runner: ActiveRunner = {
      key,
      state: {
        state: "limit",
        byOwner: false,
        read: plan.passedOver.readBefore,
        left: plan.waiting.length,
        held: plan.actuallyHeld,
        close: plan.passedOver.close,
        msPerPaper: computeMsPerPaper(persisted.elapsedMs, persisted.measured),
        stopped: persisted.stopped ?? STOP_WORDS.too_many,
      },
      startedAt: persisted.startedAt,
      elapsedMs: persisted.elapsedMs,
      measured: persisted.measured,
      running: false,
      followOn: false,
      refreshCounts: false,
      stopReason: null,
      inFlight: [],
      restarted: true,
      stopCode: "too_many",
      nextRetryAt: null,
      failedPapers: new Map(),
      runBase: 0,
      abort: new AbortController(),
      retryTimer: null,
      done: Promise.resolve(),
      writeStateFile: opts.writeStateFile,
      now: clock,
    };
    runners.set(key, runner);
    const updatedMs = Date.parse(persisted.updatedAt);
    const elapsedSinceUpdate = Number.isFinite(updatedMs) ? Math.max(0, clock() - updatedMs) : retryIntervalMs;
    const delay = Math.max(0, retryIntervalMs - elapsedSinceUpdate);
    scheduleLimitRetry(runner, reader, opts, delay);
    return;
  }

  try {
    startReading(key, reader, { ...opts, _restarted: true });
  } catch {
    // Busy (CLI reading), mirror, or unavailable twin: leave startup clean.
  }
}

/**
 * Cleanly stops any active reading work during server shutdown, folder switch, or restore-replace
 * WITHOUT setting `byOwner: true`, so the next server start resumes where it stopped.
 */
export async function shutdownReading(home: string): Promise<void> {
  const key = resolveHome(home);
  const runner = runners.get(key);
  if (runner) {
    runner.stopReason = "shutdown";
    if (runner.retryTimer) {
      clearTimeout(runner.retryTimer);
      runner.retryTimer = null;
    }
    runner.abort.abort();
  }
  const followOns = activeFollowOns.get(key);
  if (followOns) {
    for (const entry of followOns) entry.abort.abort();
  }
  const waits: Promise<void>[] = [];
  if (runner) waits.push(runner.done);
  if (followOns) for (const entry of followOns) waits.push(entry.done);
  if (waits.length) await Promise.all(waits);
  if (runner && runners.get(key) === runner) runners.delete(key);
}

/** Waits for any currently running reading (or its follow-on pass) to settle and returns its state. */
export async function waitForReading(home: string): Promise<ReadingState> {
  const key = resolveHome(home);
  const runner = runners.get(key);
  if (runner) await runner.done;
  return readingState(key);
}

/** Clears in-memory reading cache/state for `home` (called when a paper is forgotten). */
export function clearReadingState(home: string): void {
  const key = resolveHome(home);
  const runner = runners.get(key);
  if (!runner) return;
  if (!runner.running && !runner.followOn && runner.retryTimer === null) {
    runners.delete(key);
    return;
  }
  // Defer count refresh until the caller's forget transaction commits and releases SQLite.
  runner.refreshCounts = true;
}

registerReadingCacheClearer(clearReadingState);
