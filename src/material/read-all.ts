// The owner's model reads every document that was loaded and not read yet
// (rt-24), one after another through `readDocument` in suggest.ts. A big load
// brings hundreds; opening each one for "Read it for me" is no work for a
// person. Everything found waits for the owner's yes.
//
// A document that was read is remembered by its hash, so a stopped run goes
// on where it was. Texts that are the same are asked about once.
import type { DatabaseSync } from "node:sqlite";

import { getMeta, openTwin } from "../home.ts";
import { BusyError } from "../lock.ts";
import { ModelError, type ModelClient, type ModelErrorCode } from "../model/client.ts";
import { DecisionError, MirrorError } from "../record.ts";
import { LINKEDIN_PARTS } from "./linkedin.ts";
import { partsOf, readDocument, wasRead } from "./suggest.ts";
import { documentCopyOf, documentTextIdentity } from "./text-identity.ts";
import { documentHolds, lookedAtDocuments } from "../paper-held.ts";

/** Documents asked about at the same time. */
export const AT_ONCE = 3;
/** This many failures in a row mean the model is not answering, whatever it says. */
export const FAILS_IN_A_ROW = 3;
/** Codes no other document changes: the run stops and says why. */
const STOPS: ReadonlySet<ModelErrorCode> = new Set(["no_model", "bad_key", "offline", "too_many", "model_not_running", "unknown_model", "not_signed_in", "unsafe_tools"]);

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
  /** Not asked about: read before, the same text as another, a copy of another, already taken line by line (a LinkedIn export), or held. */
  passedOver: { held: number; readBefore: number; same: number; copies: number; byCode: number };
  /** Why the run ended early, in Sosia's own words, or null. */
  stopped: string | null;
}

interface Waiting { id: number; questions: number }

function toRead(db: DatabaseSync): { waiting: Waiting[]; passedOver: ReadAllReport["passedOver"] } {
  const rows = db.prepare("SELECT id, hash, name, text FROM documents WHERE hash NOT LIKE 'commit:%' ORDER BY id").all() as Array<{ id: number; hash: string; name: string; text: string }>;
  const held = documentHolds(db);
  const looked = lookedAtDocuments(db);
  const passedOver = { held: 0, readBefore: 0, same: 0, copies: 0, byCode: 0 };
  const known = new Set<string>();
  const open: Array<{ row: (typeof rows)[number]; identity: string }> = [];
  for (const row of rows) {
    const identity = documentTextIdentity(row.text);
    if (!identity) continue; // no words in it
    if (held(row.id) !== null || !looked.has(Number(row.id))) passedOver.held += 1;
    else if (LINKEDIN_PARTS.some((part) => row.text.startsWith(`LinkedIn export: ${part}\n`))) passedOver.byCode += 1;
    else if (wasRead(db, row.hash)) { passedOver.readBefore += 1; known.add(identity); }
    else if (documentCopyOf(db, row.hash)) passedOver.copies += 1;
    else open.push({ row, identity });
  }
  const waiting: Waiting[] = [];
  for (const { row, identity } of open) {
    if (known.has(identity)) { passedOver.same += 1; continue; }
    known.add(identity);
    waiting.push({ id: Number(row.id), questions: partsOf(row.text).length });
  }
  return { waiting, passedOver };
}

/**
 * Reads what was not read yet. With `reader` null nothing is sent and the
 * report says how much is left. `max` ends the run after that many documents.
 */
export async function readAll(home: string, reader: ModelClient | null, opts: { max?: number; signal?: AbortSignal; now?: string; onProgress?: (report: Readonly<ReadAllReport>) => void } = {}): Promise<ReadAllReport> {
  const db = openTwin(home);
  let plan: ReturnType<typeof toRead>;
  try {
    if (getMeta(db, "mode") !== "own") throw new MirrorError();
    plan = toRead(db);
  } finally {
    db.close();
  }
  const report: ReadAllReport = { read: 0, suggested: 0, repeats: 0, dropped: 0, unclear: 0, failed: 0, left: plan.waiting.length, questionsLeft: plan.waiting.reduce((n, one) => n + one.questions, 0), passedOver: plan.passedOver, stopped: null };
  if (!reader) return report;

  const queue = plan.waiting.slice(0, opts.max ?? plan.waiting.length);
  const halt = new AbortController();
  const signal = opts.signal ? AbortSignal.any([opts.signal, halt.signal]) : halt.signal;
  let failsInARow = 0;
  const work = async (): Promise<void> => {
    for (let one = queue.shift(); one && !signal.aborted; one = queue.shift()) {
      try {
        const outcome = await readDocument(home, one.id, reader, { signal, ...(opts.now ? { now: opts.now } : {}) });
        failsInARow = 0;
        report.suggested += outcome.suggestions.length;
        report.repeats += outcome.repeats;
        report.dropped += outcome.dropped;
        if (outcome.unreadable) report.unclear += 1;
        else {
          report.read += 1;
          report.left -= 1;
          report.questionsLeft -= one.questions;
        }
      } catch (error) {
        if (signal.aborted) return;
        // Forgotten or held while it waited in the queue.
        if (error instanceof DecisionError) { if (error.code === "decided") report.passedOver.held += 1; report.left -= 1; report.questionsLeft -= one.questions; continue; }
        // Something else writes to the twin, such as a backup: this one is asked again next time.
        if (!(error instanceof ModelError || error instanceof BusyError)) { halt.abort(); throw error; }
        report.failed += 1;
        failsInARow += 1;
        if ((error instanceof ModelError && STOPS.has(error.code)) || failsInARow >= FAILS_IN_A_ROW) {
          report.stopped ??= error.message;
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
}
