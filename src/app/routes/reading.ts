// Routes for reading all papers (rt-74, PANT-4869):
// - GET  /api/reading       : ReadingState plus model label, sources by kind, going/close/failed lists, receipt
// - POST /api/reading/start : starts reading in the background (409 mirror, 409 no_model, 409 busy, 413 body limit)
// - POST /api/reading/stop  : stops reading with byOwner: true (409 mirror, 413 body limit)
//
// Held-paper secrecy: GET /api/reading NEVER returns any held paper's name, words, or copy.
// Held papers are listed only through GET /api/papers/held (rt-55).
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import type {
  ReadingCertPaper,
  ReadingCloseVersion,
  ReadingFailedPaper,
  ReadingModelInfo,
  ReadingPaperItem,
  ReadingSourceKind,
  ReadingStateAnswer,
  ReadingView,
  SourceKindId,
} from "../../../web/src/api/reading.ts";
import { keptLines } from "../../auto-accept.ts";
import { countOneSourceFacts } from "../../career-cards.ts";
import { paperOf } from "../../certificates.ts";
import { familiesOf } from "../../distinct-sources.ts";
import { readHardlyShown } from "../../hardly-shown.ts";
import { getMeta, twinDbPath } from "../../home.ts";
import { LINKEDIN_PARTS } from "../../material/linkedin.ts";
import { planToRead, ReadingBusyError } from "../../material/read-all.ts";
import { readingRuntime, readingState, startReading, stopReading } from "../../material/reading.ts";
import { documentTextIdentity } from "../../material/text-identity.ts";
import type { ModelClient } from "../../model/client.ts";
import { destination, isLocal, ModelSettingError, readModel, type ModelSetting } from "../../model/config.ts";
import { countWaiting } from "../../owner.ts";
import { documentHolds, lookedAtDocuments, TRANSCRIPT_NAME_PATTERN } from "../../paper-held.ts";
import { paperLookProgress } from "../../paper-hold.ts";
import { PASSES_OPEN } from "../../passes-open.ts";
import { MirrorError } from "../../record.ts";
import { sourceHolds } from "../../recording-hold.ts";
import { statesFor } from "../../state.ts";
import { AppError, badRequest, decisionError, fail, json, openForRequest, readBody, withTwin } from "../http.ts";

const BODY_MAX = 1024;
const KIND_ORDER: readonly SourceKindId[] = ["resumes", "linkedin", "site", "certificates", "said", "notes"];

const RESUME_NAME_PATTERN = /(^|[\s._/-])(resume|resumes|cv|curriculum[-_ ]?vitae)([\s._/-]|$)/i;
const RESUME_TEXT_HEAD = /\b(?:curriculum\s+vitae|resume|work\s+experience|professional\s+experience|employment\s+history)\b/i;
const CERT_NAME_PATTERN = /(^|[\s._/-])(cert|certs|certif|certificate|certificates|certification|certifications|diploma|licen[cs]e|credential)([\s._/-]|$)/i;
const TRANSCRIPT_HEAD = /^(?:\uFEFF)?(?:WEBVTT\b|##\s+Transcript\s*$)/m;

interface DocRow {
  id: number;
  hash: string;
  name: string;
  text: string;
}

/** Human-readable model destination label; never hardcodes "your Claude" for another provider. */
export function modelInfoFor(setting: ModelSetting | null): ReadingModelInfo | null {
  if (!setting) return null;
  if (setting.provider === "claude") {
    return { who: "your Claude", here: false, provider: setting.provider, model: setting.model };
  }
  if (setting.provider === "ollama") {
    return { who: "the model on this computer", here: true, provider: setting.provider, model: setting.model };
  }
  if (setting.provider === "address") {
    const here = Boolean(setting.address && isLocal(setting.address));
    return {
      who: here ? "the model on this computer" : destination(setting),
      here,
      provider: setting.provider,
      model: setting.model,
    };
  }
  return { who: destination(setting), here: false, provider: setting.provider, model: setting.model };
}

function readSavedModel(home: string): ModelSetting | null {
  try {
    return readModel(home);
  } catch (error) {
    if (error instanceof ModelSettingError) return null;
    throw error;
  }
}

function publicMarksFor(home: string): Map<number, "site" | "resume"> {
  const out = new Map<number, "site" | "resume">();
  try {
    const choices = readHardlyShown(home);
    for (const [link, kind] of Object.entries(choices.public)) {
      const match = /^sosia:document\/(\d+)$/.exec(link);
      if (match) out.set(Number(match[1]), kind);
    }
  } catch {
    // Missing or unreadable hardly-shown.json never blocks reading view.
  }
  return out;
}

function isLinkedInDoc(row: DocRow): boolean {
  return row.hash.startsWith("linkedin:") || LINKEDIN_PARTS.some((part) => row.text.startsWith(`LinkedIn export: ${part}\n`));
}

function classifyDoc(
  row: DocRow,
  pageUrls: ReadonlySet<string>,
  publicMarks: ReadonlyMap<number, "site" | "resume">,
  certDocIds: ReadonlySet<number>,
): SourceKindId {
  if (isLinkedInDoc(row)) return "linkedin";
  if (pageUrls.has(row.hash) || publicMarks.get(row.id) === "site") return "site";
  if (certDocIds.has(row.id)) return "certificates";
  const stem = path.basename(row.name, path.extname(row.name));
  if (publicMarks.get(row.id) === "resume" || RESUME_NAME_PATTERN.test(stem)) return "resumes";
  if (CERT_NAME_PATTERN.test(stem)) return "certificates";
  if (TRANSCRIPT_NAME_PATTERN.test(row.name) || TRANSCRIPT_HEAD.test(row.text)) return "said";
  const head = row.text.length > 1500 ? row.text.slice(0, 1500) : row.text;
  if (RESUME_TEXT_HEAD.test(head)) return "resumes";
  return "notes";
}

function countJobsAndTech(db: DatabaseSync, states: ReturnType<typeof statesFor>): { jobs: number; tech: number } {
  const jobNames = new Set<string>();
  const techNames = new Set<string>();

  const nodes = db
    .prepare("SELECT id, kind, name FROM career_nodes WHERE kind IN ('role', 'skill') AND invalidated_at IS NULL")
    .all() as Array<{ id: number; kind: string; name: string }>;
  for (const node of nodes) {
    const st = states({ nodeId: Number(node.id) }).state;
    if (st === "held" || st === "denied") continue;
    const key = node.name.trim().toLowerCase();
    if (!key) continue;
    if (node.kind === "role") jobNames.add(key);
    else if (node.kind === "skill") techNames.add(key);
  }

  const holds = sourceHolds(db);
  const suggestions = db
    .prepare("SELECT from_source, sources, what FROM suggestions WHERE state = 'waiting' AND json_extract(what, '$.do') = 'fact'")
    .all() as Array<{ from_source: string | null; sources: string | null; what: string }>;
  for (const sug of suggestions) {
    let free = false;
    if (sug.sources && sug.sources !== "[]") {
      try {
        const list = JSON.parse(sug.sources) as Array<{ source?: unknown }>;
        free = list.some((s) => typeof s.source === "string" && holds(s.source) === null);
      } catch {
        free = false;
      }
    } else if (sug.from_source) {
      free = holds(sug.from_source) === null;
    }
    if (!free) continue;
    try {
      const parsed = JSON.parse(sug.what) as { kind?: unknown; name?: unknown } | null;
      if (!parsed || typeof parsed.name !== "string") continue;
      const key = parsed.name.trim().toLowerCase();
      if (!key) continue;
      if (parsed.kind === "role") jobNames.add(key);
      else if (parsed.kind === "skill") techNames.add(key);
    } catch {
      // ignore malformed suggestion payload
    }
  }

  return { jobs: jobNames.size, tech: techNames.size };
}

/**
 * Builds the full `GET /api/reading` payload from an open twin DB and its folder.
 * Pure read; NEVER leaks any held paper's name, words, or copy.
 */
export function readingView(db: DatabaseSync, home: string): ReadingView {
  const mode: "own" | "mirror" = getMeta(db, "mode") === "mirror" ? "mirror" : "own";
  const base = readingState(home);
  const runtime = readingRuntime(home);
  const plan = planToRead(db);
  const look = paperLookProgress(db, home);
  const model = modelInfoFor(readSavedModel(home));

  const held = documentHolds(db);
  const looked = lookedAtDocuments(db);
  const publicMarks = publicMarksFor(home);
  const states = statesFor(db);
  const recHolds = sourceHolds(db);

  // Certificates: check paperOf (rt-71a) for visible non-held, non-denied certifications.
  const certDocIds = new Set<number>();
  const missingCertPapers: ReadingCertPaper[] = [];
  const certNodes = db
    .prepare("SELECT id, name FROM career_nodes WHERE kind = 'certification' AND invalidated_at IS NULL ORDER BY name, id")
    .all() as Array<{ id: number; name: string }>;
  for (const cert of certNodes) {
    const id = Number(cert.id);
    const st = states({ nodeId: id }).state;
    if (st === "held" || st === "denied") continue;
    const paper = paperOf(db, id);
    if (paper === "held") {
      missingCertPapers.push({ name: cert.name, held: true });
    } else if (paper === null) {
      missingCertPapers.push({ name: cert.name, held: false });
    } else {
      const m = /^sosia:document\/(\d+)$/.exec(paper);
      if (m) certDocIds.add(Number(m[1]));
    }
  }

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

  const docs = (
    db.prepare("SELECT id, hash, name, text FROM documents WHERE hash NOT LIKE 'commit:%' ORDER BY id").all() as Array<{
      id: number;
      hash: string;
      name: string;
      text: string;
    }>
  ).map((r) => ({ id: Number(r.id), hash: r.hash, name: r.name, text: r.text }));

  const docById = new Map<number, DocRow>();
  const kindOfDoc = new Map<number, SourceKindId>();
  const kindMap = new Map<SourceKindId, ReadingSourceKind>(
    KIND_ORDER.map((id) => [
      id,
      {
        id,
        in: 0,
        read: 0,
        notRead: 0,
        held: 0,
        close: 0,
        ...(id === "linkedin" ? { byLine: true } : {}),
        ...(id === "certificates" ? { missingPapers: missingCertPapers } : {}),
      },
    ]),
  );

  // Count visible (non-held) recordings under "said" so interviews/talks count as added.
  const episodes = db.prepare("SELECT id FROM episodes ORDER BY id").all() as Array<{ id: number }>;
  const saidKind = kindMap.get("said")!;
  for (const ep of episodes) {
    if (recHolds(`sosia:recording/${ep.id}`) !== null) continue;
    saidKind.in += 1;
    saidKind.read += 1;
  }

  const waitingIds = new Set(plan.waiting.map((w) => w.id));
  const readFreeDocs: DocRow[] = [];
  const openUnread: Array<{ doc: DocRow; identity: string; length: number }> = [];
  const knownIdentities = new Set<string>();

  for (const doc of docs) {
    docById.set(doc.id, doc);
    const kind = classifyDoc(doc, pageUrls, publicMarks, certDocIds);
    kindOfDoc.set(doc.id, kind);
    const bucket = kindMap.get(kind)!;

    const identity = documentTextIdentity(doc.text);
    if (!identity) continue;
    if (copyHashes.has(doc.hash)) continue;

    const isHeld = held(doc.id) !== null;
    if (isHeld) {
      bucket.in += 1;
      bucket.held += 1;
      continue;
    }
    if (!looked.has(doc.id)) {
      bucket.in += 1;
      continue;
    }
    if (isLinkedInDoc(doc)) {
      bucket.in += 1;
      bucket.read += 1;
      continue;
    }
    bucket.in += 1;
    if (readHashes.has(doc.hash)) {
      bucket.read += 1;
      knownIdentities.add(identity);
      readFreeDocs.push(doc);
      continue;
    }
    openUnread.push({ doc, identity, length: doc.text.length });
  }

  // Deduplicate exact text matches (`same`) and find close versions via `familiesOf`,
  // mirroring `planToRead` so close versions and counts match 1:1.
  const uniqueUnread: Array<{ doc: DocRow; length: number }> = [];
  for (const item of openUnread) {
    if (knownIdentities.has(item.identity)) continue;
    knownIdentities.add(item.identity);
    uniqueUnread.push({ doc: item.doc, length: item.length });
  }

  const closeVersions: ReadingCloseVersion[] = [];
  if (uniqueUnread.length >= 2 || (uniqueUnread.length === 1 && readFreeDocs.length > 0)) {
    const families = familiesOf(db);
    // Longest non-held read paper per family (never held!).
    const readRepByFamily = new Map<number, DocRow>();
    for (const rdoc of readFreeDocs) {
      const fam = families.get(rdoc.hash);
      if (fam === undefined) continue;
      const cur = readRepByFamily.get(fam);
      if (!cur || rdoc.text.length > cur.text.length || (rdoc.text.length === cur.text.length && rdoc.id < cur.id)) {
        readRepByFamily.set(fam, rdoc);
      }
    }
    const grouped = new Map<number, Array<{ doc: DocRow; length: number }>>();
    let fallbackFamily = -1;
    for (const item of uniqueUnread) {
      const fam = families.get(item.doc.hash) ?? fallbackFamily--;
      const readRep = readRepByFamily.get(fam);
      if (readRep) {
        const k = kindOfDoc.get(item.doc.id) ?? "notes";
        kindMap.get(k)!.close += 1;
        closeVersions.push({
          link: `sosia:document/${item.doc.id}`,
          name: item.doc.name,
          kind: k,
          closeOf: readRep.name,
        });
        continue;
      }
      const list = grouped.get(fam);
      if (list) list.push(item);
      else grouped.set(fam, [item]);
    }
    for (const members of grouped.values()) {
      if (members.length <= 1) continue;
      members.sort((a, b) => b.length - a.length || a.doc.id - b.doc.id);
      const best = members[0]!;
      for (const other of members.slice(1)) {
        const k = kindOfDoc.get(other.doc.id) ?? "notes";
        kindMap.get(k)!.close += 1;
        closeVersions.push({
          link: `sosia:document/${other.doc.id}`,
          name: other.doc.name,
          kind: k,
          closeOf: best.doc.name,
        });
      }
    }
  }

  for (const w of plan.waiting) {
    const k = kindOfDoc.get(w.id) ?? "notes";
    kindMap.get(k)!.notRead += 1;
  }

  // Going list: waiting papers in exact plan order, followed by already-read free papers.
  const goes: ReadingPaperItem[] = [];
  for (const w of plan.waiting) {
    const doc = docById.get(w.id);
    if (!doc || held(doc.id) !== null || !looked.has(doc.id)) continue;
    goes.push({
      link: `sosia:document/${doc.id}`,
      name: doc.name,
      kind: kindOfDoc.get(doc.id) ?? "notes",
      read: false,
    });
  }
  for (const doc of readFreeDocs) {
    if (waitingIds.has(doc.id)) continue;
    goes.push({
      link: `sosia:document/${doc.id}`,
      name: doc.name,
      kind: kindOfDoc.get(doc.id) ?? "notes",
      read: true,
    });
  }

  // Currently reading paper name (ONLY if non-held and looked at).
  let current: string | null = null;
  if (runtime.inFlightId !== null) {
    const curDoc = docById.get(runtime.inFlightId);
    if (curDoc && held(curDoc.id) === null && looked.has(curDoc.id)) {
      current = curDoc.name;
    }
  }

  // Failed papers (ONLY non-held, looked-at, still-unread papers).
  const failed: ReadingFailedPaper[] = [];
  for (const [docId, reason] of runtime.failedPapers) {
    const doc = docById.get(docId);
    if (!doc || held(doc.id) !== null || !looked.has(doc.id) || readHashes.has(doc.hash)) continue;
    failed.push({
      link: `sosia:document/${doc.id}`,
      name: doc.name,
      kind: kindOfDoc.get(doc.id) ?? "notes",
      reason,
    });
  }

  const found = countJobsAndTech(db, states);
  const receipt = {
    passesOpen: PASSES_OPEN,
    takenIn: PASSES_OPEN ? keptLines(db).length : null,
    questions: countWaiting(db),
    oneSource: countOneSourceFacts(db),
  };

  return {
    state: base.state,
    byOwner: base.byOwner,
    read: base.read,
    left: base.left,
    held: plan.actuallyHeld,
    close: plan.passedOver.close,
    msPerPaper: base.msPerPaper,
    stopped: base.stopped,
    mode,
    hasStarted: runtime.hasStarted,
    restarted: runtime.restarted,
    stopCode: runtime.stopCode,
    nextRetryAt: runtime.nextRetryAt,
    followOn: runtime.followOn,
    runBase: runtime.runBase,
    unlooked: plan.notLookedAt,
    look,
    model,
    current,
    found,
    receipt,
    kinds: KIND_ORDER.map((id) => kindMap.get(id)!),
    goes,
    closeVersions,
    failed,
  };
}

/** Accepts an empty body or a small JSON object; rejects oversized payloads with 413. */
async function checkSmallOptionalBody(req: IncomingMessage): Promise<void> {
  const body = await readBody(req, BODY_MAX);
  if (body === null) throw new AppError(413, "bad_request", "That request is too long.");
  const trimmed = body.trim();
  if (!trimmed) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw badRequest("That request is not one Sosia understands.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw badRequest("That request is not one Sosia understands.");
  }
}

export async function readingRoute(
  req: IncomingMessage,
  res: ServerResponse,
  opts: { home: string; clientFor: (setting: ModelSetting) => ModelClient },
  pathname: string,
): Promise<void> {
  try {
    if (pathname === "/api/reading" && req.method === "GET") {
      const { value, importedAt } = withTwin(opts.home, (db): ReadingView => readingView(db, opts.home));
      return json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
    }

    if (pathname === "/api/reading/start" && req.method === "POST") {
      await checkSmallOptionalBody(req);
      if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
      const db = openForRequest(opts.home);
      try {
        if (getMeta(db, "mode") !== "own") throw new MirrorError();
      } finally {
        db.close();
      }
      const setting = readSavedModel(opts.home);
      if (!setting) {
        return fail(res, 409, "no_model", "No model is chosen yet. Choose a model in Settings first.");
      }
      const answer: ReadingStateAnswer = startReading(opts.home, opts.clientFor(setting));
      return json(res, 200, answer);
    }

    if (pathname === "/api/reading/stop" && req.method === "POST") {
      await checkSmallOptionalBody(req);
      if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
      const db = openForRequest(opts.home);
      try {
        if (getMeta(db, "mode") !== "own") throw new MirrorError();
      } finally {
        db.close();
      }
      const answer: ReadingStateAnswer = stopReading(opts.home);
      return json(res, 200, answer);
    }

    return fail(res, 404, "not_found", "Nothing is here.");
  } catch (error) {
    if (error instanceof ReadingBusyError) return fail(res, 409, "busy", error.message);
    if (error instanceof AppError) throw error;
    throw decisionError(error);
  }
}
