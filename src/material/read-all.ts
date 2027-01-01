// The owner's model reads every document that was loaded and not read yet
// (rt-24, rt-73), one after another through `readDocument` in suggest.ts. A big
// load brings hundreds; opening each one for "Read it for me" is no work for a
// person. Everything found waits for the owner's yes.
//
// A document that was read is remembered by its hash, so a stopped run goes
// on where it was. Work papers (resumes, LinkedIn, websites) go first, and
// within each source family (`familiesOf`, rt-62) only the longest paper is
// read while the close versions are counted in `passedOver.close`. Texts that
// are the same are asked about once.
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { familiesOf } from "../distinct-sources.ts";
import { readHardlyShown } from "../hardly-shown.ts";
import { getMeta, openTwin } from "../home.ts";
import { alive, BusyError } from "../lock.ts";
import { ModelError, type ModelClient, type ModelErrorCode } from "../model/client.ts";
import { documentHeld, documentHolds, documentLookedAt, lookedAtDocuments } from "../paper-held.ts";
import { privateFolder } from "../private-folder.ts";
import { DecisionError, MirrorError } from "../record.ts";
import { LINKEDIN_PARTS, LINKEDIN_TEXT } from "./linkedin.ts";
import { PART_CHARS, partsOf, readDocument } from "./suggest.ts";
import { documentTextIdentity } from "./text-identity.ts";

/** Documents asked about at the same time. */
export const AT_ONCE = 3;
/** This many failures in a row mean the model is not answering, whatever it says. */
export const FAILS_IN_A_ROW = 3;
/** Codes no other document changes: the run stops and says why. */
const STOPS: ReadonlySet<ModelErrorCode> = new Set(["no_model", "bad_key", "offline", "too_many", "model_not_running", "unknown_model", "not_signed_in", "unsafe_tools"]);

/** Lock file preventing two processes (the app server and CLI) from reading papers at once. */
export const READING_LOCK_FILE = ".reading.lock";

export type ReadingBy = "server" | "cli";

export interface ReadingLockHolder {
  by: ReadingBy;
  pid: number;
  since: string;
}

const READING_SAYS: Readonly<Record<ReadingBy, string>> = {
  server: "The app is already reading your papers. Stop it there or wait for it to finish; nothing was changed.",
  cli: "Another reading is running from the command line right now. Wait for it to finish; nothing was changed.",
};

/** Thrown when a second reading starts on the same twin while one is already running. */
export class ReadingBusyError extends BusyError {
  readonly by: ReadingBy | null;
  readonly readingHolder: ReadingLockHolder | null;
  constructor(holder: ReadingLockHolder | null) {
    super(null);
    this.by = holder?.by ?? null;
    this.readingHolder = holder;
    this.message = holder ? READING_SAYS[holder.by] : "Another reading is running right now. Try again when it is done; nothing was changed.";
  }
}

export const readingLockPath = (home: string): string => path.join(home, READING_LOCK_FILE);

function readReadingLock(file: string): { holder: ReadingLockHolder | null; ino: number } | null {
  try {
    const ino = fs.statSync(file).ino;
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<ReadingLockHolder>;
    const ok = typeof raw.pid === "number" && typeof raw.since === "string" && (raw.by === "server" || raw.by === "cli");
    return { holder: ok ? (raw as ReadingLockHolder) : null, ino };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    return { holder: null, ino: -1 };
  }
}

/** Who holds the reading lock right now, or null if free or left by a gone process. */
export function readingLockHolder(home: string): ReadingLockHolder | null {
  const found = readReadingLock(readingLockPath(home));
  if (!found?.holder) return null;
  return alive(found.holder.pid) ? found.holder : null;
}

/** Takes the reading lock for this twin, or throws `ReadingBusyError`. */
export function takeReadingLock(home: string, by: ReadingBy, now = new Date()): () => void {
  privateFolder(home);
  const file = readingLockPath(home);
  const mine: ReadingLockHolder = { by, pid: process.pid, since: now.toISOString() };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let fd: number;
    try {
      fd = fs.openSync(file, "wx", 0o600);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const found = readReadingLock(file);
      if (!found) continue;
      if (found.holder && alive(found.holder.pid)) throw new ReadingBusyError(found.holder);
      if (!found.holder) {
        let age = 0;
        try {
          age = Date.now() - fs.statSync(file).mtimeMs;
        } catch {
          continue;
        }
        if (age < 5000) throw new ReadingBusyError(null);
      }
      const aside = `${file}.stale-${process.pid}-${attempt}`;
      try {
        fs.renameSync(file, aside);
      } catch {
        continue;
      }
      if (found.ino !== -1 && fs.statSync(aside).ino !== found.ino) {
        try {
          fs.linkSync(aside, file);
        } catch {
          /* another holder took it; theirs stands */
        }
      }
      fs.rmSync(aside, { force: true });
      continue;
    }
    try {
      fs.writeSync(fd, JSON.stringify(mine));
    } finally {
      fs.closeSync(fd);
    }
    const ino = fs.statSync(file).ino;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      try {
        if (fs.statSync(file).ino === ino) fs.rmSync(file, { force: true });
      } catch {
        /* gone already */
      }
    };
  }
  throw new ReadingBusyError(readingLockHolder(home));
}

export interface ReadAllReport {
  /** Documents read in this run. */
  read: number;
  /** Suggestions added; each waits for the owner's yes. */
  suggested: number;
  /** Said before by the same document. */
  repeats: number;
  /** Dropped: not word for word in the document, or nothing Sosia takes. */
  dropped: number;
  /** Documents with a part whose answer could not be read. They are asked again next time. */
  unclear: number;
  /** Documents the model failed on. They are asked again next time. */
  failed: number;
  /** Documents still to read, and how many questions they are. */
  left: number;
  questionsLeft: number;
  /** Not asked about: read before, the same text as another, a copy of another, already taken line by line (a LinkedIn export), held, or a close version in the same family. */
  passedOver: { held: number; readBefore: number; same: number; copies: number; byCode: number; close: number };
  /** Why the run ended early, in Sosia's own words, or null. */
  stopped: string | null;
}

export interface WaitingPaper {
  id: number;
  hash: string;
  questions: number;
  work: boolean;
  length: number;
}

export interface ReadPlan {
  waiting: WaitingPaper[];
  passedOver: ReadAllReport["passedOver"];
  /** Papers actually held (excludes papers not looked at yet). */
  actuallyHeld: number;
  /** Papers skipped because `checkPapers` has not looked at them yet. */
  notLookedAt: number;
}

export interface ReadPaperEvent {
  kind: "read" | "unclear" | "failed" | "held" | "unlooked" | "gone";
  id: number;
  questions: number;
  reason?: string;
}

export interface ReadAllOptions {
  max?: number;
  signal?: AbortSignal;
  now?: string;
  onProgress?: (report: Readonly<ReadAllReport>) => void;
  /** Internal hooks used by `reading.ts`. */
  onPlan?: (plan: Readonly<ReadPlan>) => void;
  onPaperStart?: (paper: Readonly<WaitingPaper>) => void;
  onPaper?: (event: ReadPaperEvent, report: Readonly<ReadAllReport>) => void;
  onStop?: (code: ModelErrorCode | null, message: string) => void;
  by?: ReadingBy;
  _alreadyLocked?: boolean;
}

const WORK_NAME_PATTERN = /(^|[\s._/-])(resume|resumes|cv|curriculum[-_ ]?vitae|linkedin|website|homepage|portfolio|bio|profile)([\s._/-]|$)/i;
const WORK_EXT_PATTERN = /\.(?:html?|mhtml)$/i;
const WORK_TEXT_HEAD = /\b(?:curriculum\s+vitae|resume|work\s+experience|professional\s+experience|employment\s+history|linkedin\.com\/in\/)\b/i;

function publicMarksForDb(db: DatabaseSync): Map<number, "site" | "resume"> {
  const out = new Map<number, "site" | "resume">();
  try {
    const dbList = db.prepare("PRAGMA database_list").all() as Array<{ name: string; file: string }>;
    const mainFile = dbList.find((row) => row.name === "main")?.file;
    if (!mainFile) return out;
    const choices = readHardlyShown(path.dirname(mainFile));
    for (const [link, kind] of Object.entries(choices.public)) {
      const match = /^sosia:document\/(\d+)$/.exec(link);
      if (match) out.set(Number(match[1]), kind);
    }
  } catch {
    // Missing or unreadable hardly-shown.json never blocks reading.
  }
  return out;
}

function isWorkPaper(
  row: { id: number; hash: string; name: string; text: string },
  pageUrls: ReadonlySet<string>,
  publicMarks: ReadonlyMap<number, "site" | "resume">,
): boolean {
  if (pageUrls.has(row.hash)) return true;
  if (publicMarks.has(Number(row.id))) return true;
  if (LINKEDIN_TEXT.test(row.text)) return true;
  if (WORK_EXT_PATTERN.test(row.name)) return true;
  const stem = path.basename(row.name, path.extname(row.name));
  if (WORK_NAME_PATTERN.test(stem)) return true;
  const head = row.text.length > 1500 ? row.text.slice(0, 1500) : row.text;
  return WORK_TEXT_HEAD.test(head);
}

/**
 * Plans which papers to read and in what order:
 * - Never includes held papers or papers not yet looked at (`rt-54`).
 * - Deduplicates exact normalized text (`same`) and groups near-identical versions by `familiesOf` (`rt-62`).
 * - Picks the longest paper of each unread family and counts the rest in `passedOver.close`.
 * - Orders work papers (resumes, LinkedIn, websites) first, then longest first.
 */
export function planToRead(db: DatabaseSync): ReadPlan {
  const rows = db.prepare("SELECT id, hash, name, text FROM documents WHERE hash NOT LIKE 'commit:%' ORDER BY id").all() as Array<{
    id: number;
    hash: string;
    name: string;
    text: string;
  }>;
  const held = documentHolds(db);
  const looked = lookedAtDocuments(db);
  const publicMarks = publicMarksForDb(db);

  // Single twin_meta scan instead of 3 queries per document.
  const readHashes = new Set<string>();
  const copyHashes = new Set<string>();
  const pageUrls = new Set<string>();
  for (const row of db
    .prepare(
      "SELECT key, value FROM twin_meta WHERE (key >= 'read-by-model:' AND key < 'read-by-model;') OR (key >= 'gigradar-copy:' AND key < 'gigradar-copy;') OR (key >= 'page-url:' AND key < 'page-url;')",
    )
    .all() as Array<{ key: string; value: string }>) {
    if (row.key.startsWith("read-by-model:")) readHashes.add(row.key.slice("read-by-model:".length));
    else if (row.key.startsWith("gigradar-copy:") && row.value) copyHashes.add(row.key.slice("gigradar-copy:".length));
    else if (row.key.startsWith("page-url:") && row.value) pageUrls.add(row.key.slice("page-url:".length));
  }

  const passedOver: ReadAllReport["passedOver"] = { held: 0, readBefore: 0, same: 0, copies: 0, byCode: 0, close: 0 };
  let actuallyHeld = 0;
  let notLookedAt = 0;
  const known = new Set<string>();
  const readDocHashes: string[] = [];

  interface Candidate {
    id: number;
    hash: string;
    text: string;
    identity: string;
    length: number;
    work: boolean;
  }

  const open: Candidate[] = [];
  for (const row of rows) {
    const identity = documentTextIdentity(row.text);
    if (!identity) continue; // no words in it
    const id = Number(row.id);
    const isHeld = held(id) !== null;
    if (isHeld || !looked.has(id)) {
      passedOver.held += 1;
      if (isHeld) actuallyHeld += 1;
      else notLookedAt += 1;
      continue;
    }
    if (LINKEDIN_PARTS.some((part) => row.text.startsWith(`LinkedIn export: ${part}\n`))) {
      passedOver.byCode += 1;
      continue;
    }
    if (readHashes.has(row.hash)) {
      passedOver.readBefore += 1;
      known.add(identity);
      readDocHashes.push(row.hash);
      continue;
    }
    if (copyHashes.has(row.hash)) {
      passedOver.copies += 1;
      continue;
    }
    open.push({
      id,
      hash: row.hash,
      text: row.text,
      identity,
      length: row.text.length,
      work: isWorkPaper(row, pageUrls, publicMarks),
    });
  }

  // Exact normalized text deduplication first (preserves `same` accounting).
  const unique: Candidate[] = [];
  const byIdentity = new Map<string, Candidate>();
  for (const item of open) {
    if (known.has(item.identity)) {
      passedOver.same += 1;
      const existing = byIdentity.get(item.identity);
      if (existing && item.work) existing.work = true;
      continue;
    }
    known.add(item.identity);
    byIdentity.set(item.identity, item);
    unique.push(item);
  }

  // Family grouping (`familiesOf`, rt-62): pick only the longest unread member per family;
  // skip the rest (and any family that already has a read member) as `passedOver.close`.
  let chosen: Candidate[];
  if (unique.length >= 2 || (unique.length === 1 && readDocHashes.length > 0)) {
    const families = familiesOf(db);
    const readFamilies = new Set<number>();
    for (const hash of readDocHashes) {
      const fam = families.get(hash);
      if (fam !== undefined) readFamilies.add(fam);
    }
    const grouped = new Map<number, Candidate[]>();
    let fallbackFamily = -1;
    for (const item of unique) {
      const fam = families.get(item.hash) ?? fallbackFamily--;
      if (readFamilies.has(fam)) {
        passedOver.close += 1;
        continue;
      }
      const list = grouped.get(fam);
      if (list) list.push(item);
      else grouped.set(fam, [item]);
    }
    chosen = [];
    for (const members of grouped.values()) {
      if (members.length === 1) {
        chosen.push(members[0]!);
        continue;
      }
      members.sort((a, b) => b.length - a.length || a.id - b.id);
      const best = members[0]!;
      if (!best.work && members.some((m) => m.work)) best.work = true;
      chosen.push(best);
      passedOver.close += members.length - 1;
    }
  } else {
    chosen = unique;
  }

  // Work papers first (resumes, LinkedIn, websites), then longest first.
  chosen.sort((a, b) => Number(b.work) - Number(a.work) || b.length - a.length || a.id - b.id);

  const waiting: WaitingPaper[] = chosen.map((item) => ({
    id: item.id,
    hash: item.hash,
    questions: item.length <= PART_CHARS ? 1 : partsOf(item.text).length,
    work: item.work,
    length: item.length,
  }));

  return { waiting, passedOver, actuallyHeld, notLookedAt };
}

/**
 * Reads what was not read yet. With `reader` null nothing is sent and the
 * report says how much is left. `max` ends the run after that many documents.
 */
export async function readAll(home: string, reader: ModelClient | null, opts: ReadAllOptions = {}): Promise<ReadAllReport> {
  const db = openTwin(home);
  let plan: ReadPlan;
  try {
    if (getMeta(db, "mode") !== "own") throw new MirrorError();
    plan = planToRead(db);
  } finally {
    db.close();
  }
  opts.onPlan?.(plan);
  const report: ReadAllReport = {
    read: 0,
    suggested: 0,
    repeats: 0,
    dropped: 0,
    unclear: 0,
    failed: 0,
    left: plan.waiting.length,
    questionsLeft: plan.waiting.reduce((n, one) => n + one.questions, 0),
    passedOver: plan.passedOver,
    stopped: null,
  };
  if (!reader) return report;

  const releaseLock = opts._alreadyLocked ? null : takeReadingLock(home, opts.by ?? "cli");
  try {
    const queue = plan.waiting.slice(0, opts.max ?? plan.waiting.length);
    const halt = new AbortController();
    const signal = opts.signal ? AbortSignal.any([opts.signal, halt.signal]) : halt.signal;
    let failsInARow = 0;
    let stopRecorded = false;
    const recordStop = (code: ModelErrorCode | null, message: string): void => {
      if (stopRecorded) return;
      stopRecorded = true;
      report.stopped ??= message;
      opts.onStop?.(code, report.stopped);
    };
    const recheckPaper = (one: WaitingPaper): "ok" | "held" | "unlooked" | "gone" => {
      const twin = openTwin(home);
      try {
        if (!twin.prepare("SELECT 1 FROM documents WHERE id = ? AND hash = ?").get(one.id, one.hash)) return "gone";
        if (documentHeld(twin, one.id) !== null) return "held";
        if (!documentLookedAt(twin, one.id)) return "unlooked";
        return "ok";
      } finally {
        twin.close();
      }
    };
    const work = async (): Promise<void> => {
      for (let one = queue.shift(); one && !signal.aborted; one = queue.shift()) {
        try {
          // Check again right before sending (D48): a paper may be held or forgotten while waiting in the queue.
          const gate = recheckPaper(one);
          if (gate !== "ok") {
            if (gate === "held" || gate === "unlooked") report.passedOver.held += 1;
            report.left -= 1;
            report.questionsLeft -= one.questions;
            opts.onPaper?.({ kind: gate, id: one.id, questions: one.questions }, report);
            opts.onProgress?.(report);
            continue;
          }
          opts.onPaperStart?.(one);
          const outcome = await readDocument(home, one.id, reader, { signal, ...(opts.now ? { now: opts.now } : {}) });
          failsInARow = 0;
          report.suggested += outcome.suggestions.length;
          report.repeats += outcome.repeats;
          report.dropped += outcome.dropped;
          if (outcome.unreadable) {
            report.unclear += 1;
            opts.onPaper?.({ kind: "unclear", id: one.id, questions: one.questions, reason: "The answer could not be used." }, report);
          } else {
            report.read += 1;
            report.left -= 1;
            report.questionsLeft -= one.questions;
            opts.onPaper?.({ kind: "read", id: one.id, questions: one.questions }, report);
          }
        } catch (error) {
          if (signal.aborted) return;
          // Forgotten or held while it waited in the queue or between parts.
          if (error instanceof DecisionError) {
            let kind: ReadPaperEvent["kind"] = "gone";
            if (error.code === "decided") {
              report.passedOver.held += 1;
              kind = error.message.includes("not been looked at") ? "unlooked" : "held";
            }
            report.left -= 1;
            report.questionsLeft -= one.questions;
            opts.onPaper?.({ kind, id: one.id, questions: one.questions }, report);
            opts.onProgress?.(report);
            continue;
          }
          // Something else writes to the twin, such as a backup: this one is asked again next time.
          if (!(error instanceof ModelError || error instanceof BusyError)) {
            halt.abort();
            throw error;
          }
          report.failed += 1;
          failsInARow += 1;
          const reason = error instanceof BusyError ? "Your twin was busy with a backup at that moment." : error.message;
          opts.onPaper?.({ kind: "failed", id: one.id, questions: one.questions, reason }, report);
          if ((error instanceof ModelError && STOPS.has(error.code)) || failsInARow >= FAILS_IN_A_ROW) {
            recordStop(error instanceof ModelError ? error.code : null, error.message);
            halt.abort();
          }
        }
        opts.onProgress?.(report);
      }
    };
    const ended = await Promise.allSettled(Array.from({ length: AT_ONCE }, work));
    const broke = ended.find((one) => one.status === "rejected");
    if (broke) throw broke.reason;
    if (opts.signal?.aborted) report.stopped ??= "The reading was stopped.";
    return report;
  } finally {
    releaseLock?.();
  }
}
