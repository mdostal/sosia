// Low-level evidence hold checks shared by `src/held.ts` and `src/state.ts`,
// kept free of `src/state.ts` so both modules stay acyclic in ESM.
import type { DatabaseSync } from "node:sqlite";

import { DOCUMENT_SOURCE } from "./paper-held.ts";
import { GONE, type Holds, holdsOnRecord, looksPastHolds, recordingHold, sourceHolds } from "./recording-hold.ts";
import { CHECKED_SOURCES, VOICE_NOT_NAMED } from "./recordings.ts";

export const ITS_RECORDING = "its recording is held";
export const ORIGINAL_GONE = "its original cannot be found";
export const ITS_PAPER = "its paper is held";
const EVIDENCE_LINK = /^sosia:evidence\/(\d+)$/;

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

/** The original evidence link a copy came from, following `piece_copy` once; unchanged when there is no row or no table. */
export function originalOf(db: DatabaseSync, link: string): string {
  const match = EVIDENCE_LINK.exec(link.trim());
  if (!match || !hasTable(db, "piece_copy")) return link;
  const row = db.prepare("SELECT original_id FROM piece_copy WHERE copy_id = ?").get(Number(match[1])) as { original_id: number } | undefined;
  return row ? `sosia:evidence/${Number(row.original_id)}` : link;
}

/** Evidence ids set aside by the owner's yes, together with every copy of them. */
export function evidenceSetAside(db: DatabaseSync): Set<number> {
  if (!hasTable(db, "evidence_set_aside")) return new Set();
  const aside = new Set((db.prepare("SELECT evidence_id FROM evidence_set_aside").all() as Array<{ evidence_id: number }>).map((row) => Number(row.evidence_id)));
  if (aside.size && hasTable(db, "piece_copy")) {
    for (const row of db.prepare("SELECT copy_id FROM piece_copy WHERE original_id IN (SELECT value FROM json_each(?))").all(JSON.stringify([...aside])) as Array<{ copy_id: number }>) {
      aside.add(Number(row.copy_id));
    }
  }
  return aside;
}

export type EvidencePiece = { id: number; source: string };
/** Why a piece of evidence is held, or null when it may be shown. For one read or one transaction, as `sourceHolds`. */
export type EvidenceHolds = (item: EvidencePiece) => string | null;

/** For each answer evidenceHolds gave: whether the hold is on record (`holdsOnRecord`), from the same rows. */
const recorded = new WeakMap<EvidenceHolds, (item: EvidencePiece) => boolean>();
/** The sources each answer asked, so that `targetsHeld` asks no second time: a recording's answer can mean reading its words. */
const recordOf = new WeakMap<EvidenceHolds, () => Holds>();
/** Whether a hold is on record for a piece of evidence, or for what it quotes or is a copy of. Gone is not held. */
export const heldOnRecord = (holds: EvidenceHolds, item: EvidencePiece): boolean => recorded.get(holds)?.(item) ?? holds(item) !== null;

export function evidenceHolds(db: DatabaseSync, holds: Holds = sourceHolds(db)): EvidenceHolds {
  if (looksPastHolds(db)) return () => null;
  let stored: Map<number, { recording_id: number | null; reason: string; source: string | null }> | undefined;
  const loadStored = () => {
    const map = new Map<number, { recording_id: number | null; reason: string; source: string | null }>();
    if (!hasTable(db, "held_evidence")) return map;
    for (const row of db.prepare("SELECT * FROM held_evidence").all() as Array<{ evidence_id: number; recording_id: number | null; reason: string; source?: string | null }>) {
      map.set(Number(row.evidence_id), {
        recording_id: row.recording_id === null ? null : Number(row.recording_id),
        reason: row.reason,
        source: row.source ?? null,
      });
    }
    return map;
  };
  // Bulk-load `piece_copy` once per read instead of issuing per-row lookups across thousands of evidence pieces.
  let copies: Map<number, EvidencePiece | null> | undefined;
  const loadCopies = () => {
    const map = new Map<number, EvidencePiece | null>();
    if (!hasTable(db, "piece_copy")) return map;
    for (const row of db.prepare(
      "SELECT pc.copy_id, pc.original_id, e.id AS orig_id, e.source AS orig_source FROM piece_copy pc LEFT JOIN career_evidence e ON e.id = pc.original_id",
    ).all() as Array<{ copy_id: number; original_id: number; orig_id: number | null; orig_source: string | null }>) {
      const copyId = Number(row.copy_id);
      if (copyId === Number(row.original_id)) continue;
      map.set(copyId, row.orig_id === null ? null : { id: Number(row.orig_id), source: row.orig_source! });
    }
    return map;
  };
  const gone = (table: "episodes" | "documents", id: number): boolean => !hasTable(db, table) || db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id) === undefined;
  /** Its own paper was held and is not here any more: nobody let it go. */
  const lostPaper = (row: { reason: string }, source: string): boolean => {
    const document = row.reason === ITS_PAPER ? DOCUMENT_SOURCE.exec(source) : null;
    return document !== null && gone("documents", Number(document[1]));
  };
  const check = ({ id, source }: EvidencePiece): string | null => {
    const own = holds(source);
    if (own !== null) return own === GONE ? GONE : DOCUMENT_SOURCE.test(source) ? ITS_PAPER : ITS_RECORDING;
    const map = (stored ??= loadStored());
    if (map.size === 0) return null;
    const row = map.get(Number(id));
    // A twin on its way up from format 1 has no source yet.
    if (row && lostPaper(row, source)) return row.reason;
    if (row?.source) return holds(row.source) === null ? null : row.reason;
    // What was stored about its own source is answered above, as it is now. A quote waits as long as what it quotes.
    if (!row || (row.recording_id === null ? row.reason === GONE || row.reason === ORIGINAL_GONE : holds(`sosia:recording/${row.recording_id}`) === null)) return null;
    return row.reason;
  };
  let record: Holds | undefined;
  const sources = (): Holds => (record ??= holdsOnRecord(db, holds));
  const onRecord = ({ id, source }: EvidencePiece): boolean => {
    const asked = sources();
    if (asked(source) !== null) return true;
    const row = (stored ??= loadStored()).get(Number(id));
    if (!row) return false;
    // The same of its own recording.
    if (row.reason === ITS_RECORDING) return holds(source) === GONE && row.recording_id !== null && gone("episodes", row.recording_id) && recordingHold(db, row.recording_id) !== VOICE_NOT_NAMED;
    if (row.reason === ITS_PAPER) return lostPaper(row, source);
    // What it quotes.
    return (row.source !== null && asked(row.source) !== null) || (row.recording_id !== null && asked(`sosia:recording/${row.recording_id}`) !== null);
  };
  const answer: EvidenceHolds = (item) => {
    const map = (copies ??= loadCopies());
    if (map.size > 0) {
      const original = map.get(Number(item.id));
      if (original !== undefined) {
        if (original === null) return ORIGINAL_GONE;
        const held = check(original);
        if (held !== null) return held;
      }
    }
    return check(item);
  };
  recordOf.set(answer, sources);
  recorded.set(answer, (item) => {
    const original = (copies ??= loadCopies()).get(Number(item.id));
    return (original ? onRecord(original) : false) || onRecord(item);
  });
  return answer;
}

/** Whether any paper or recording could be held by a hold on record: a paper that is not free, a recording stored as held, or one from another program, which is asked on reading. */
const anyHold = (db: DatabaseSync): boolean =>
  ["paper_holds WHERE state <> 'free'", "held_recordings", `episodes WHERE source NOT IN (${CHECKED_SOURCES.map((source) => `'${source}'`).join(", ")})`].some((from) => hasTable(db, from.split(" ")[0]!) && !!db.prepare(`SELECT 1 FROM ${from} LIMIT 1`).get());

/** The targets (`node:1`, `edge:2`, `version:3`) with at least one piece of evidence that a hold on record keeps back. */
export function targetsHeld(db: DatabaseSync, holds: EvidenceHolds, sourceOnRecord: (source: string) => boolean = ((record: Holds) => (source: string) => record(source) !== null)(recordOf.get(holds)?.() ?? holdsOnRecord(db, sourceHolds(db)))): Set<string> {
  if (looksPastHolds(db)) return new Set();
  // One question for each paper and recording, not for each line of it.
  const asked = new Map<string, boolean>(), onRecord = (source: string): boolean => {
    const cut = source.startsWith("sosia:") ? source.indexOf("#") : -1, whole = cut < 0 ? source : source.slice(0, cut);
    if (!asked.has(whole)) asked.set(whole, sourceOnRecord(whole));
    return asked.get(whole)!;
  };
  const sources = !anyHold(db) ? [] : (db.prepare("SELECT DISTINCT source FROM career_evidence").all() as Array<{ source: string }>).map((row) => row.source).filter(onRecord);
  const targets = new Set(sources.length ? (db.prepare("SELECT DISTINCT target FROM career_evidence WHERE source IN (SELECT value FROM json_each(?))").all(JSON.stringify(sources)) as Array<{ target: string }>).map((row) => row.target) : []);
  // What is held for what it quotes, or is a copy of, is not told by its source.
  const apart = ["SELECT evidence_id AS id FROM held_evidence", "SELECT copy_id AS id FROM piece_copy"].filter((sql) => hasTable(db, sql.split(" ").at(-1)!));
  if (apart.length) for (const item of db.prepare(`SELECT id, target, source FROM career_evidence WHERE id IN (${apart.join(" UNION ")})`).all() as unknown as Array<EvidencePiece & { target: string }>) if (!targets.has(item.target) && heldOnRecord(holds, item)) targets.add(item.target);
  return targets;
}

/** Why this evidence is held, or null when it may be shown. For more than one, ask `evidenceHolds` once. */
export function evidenceHold(db: DatabaseSync, evidenceId: number): string | null {
  const row = db.prepare("SELECT id, source FROM career_evidence WHERE id = ?").get(evidenceId) as EvidencePiece | undefined;
  return row ? evidenceHolds(db)(row) : null;
}

/** The ids of all evidence that is held now. */
export function heldEvidence(db: DatabaseSync, holds: EvidenceHolds = evidenceHolds(db)): Set<number> {
  const held = new Set<number>();
  for (const row of db.prepare("SELECT id, source FROM career_evidence").iterate() as Iterable<EvidencePiece>) if (holds(row) !== null) held.add(Number(row.id));
  return held;
}

/** Drops held evidence from a list. */
export const shown = <T extends EvidencePiece>(db: DatabaseSync, items: readonly T[], holds: EvidenceHolds = evidenceHolds(db)): T[] => items.filter((item) => holds(item) === null);

/** The reason written on an edge, unless every piece of its evidence waits: the reason came from there too. An edge without evidence keeps it. */
export const reasonShown = (reason: string | null, evidence: readonly EvidencePiece[], holds: EvidenceHolds): string | null =>
  evidence.length && evidence.every((item) => holds(item) !== null) ? null : reason;
