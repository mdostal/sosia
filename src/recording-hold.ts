// Whether the words of a source wait, asked in one place. Every reader and
// every writer of what a source says goes through here: a list that hides a
// recording and a yes that then took it in would be two answers to one
// question. The answer is worked out on asking and never stored, so a
// recording that is let go gives its words back wherever they stand.
import type { DatabaseSync } from "node:sqlite";

import type { CareerEvidence } from "./graph/index.ts";
import { getMeta } from "./home.ts";
import { DOCUMENT_SOURCE, documentHolds } from "./paper-held.ts";
import { CHECKED_SOURCES, choicesOf, isOwner, looksPrivate, NO_TRANSCRIPT, parseTranscript, reasonFor, type Turn, VOICE_NOT_NAMED } from "./recordings.ts";

/** Where a piece of evidence came from, as far as can be told. */
export type Origin =
  | { from: "recording"; link: string }
  | { from: "episode"; source: string }
  | { from: "recording that cannot be found" }
  | { from: CareerEvidence["sourceKind"] };

/** GigRadar names evidence it took from an episode `episode:<source>:<external id>` (consolidate.ts). */
const EPISODE_SOURCE = /^episode:([^:]+):(.+)$/;
/** What an answer in an interview, or a neighbour, took from a recording in the twin names it by its link. */
export const RECORDING_SOURCE = /^sosia:recording\/(\d+)(?:#|$)/;
/** A recording that is not here may have been held, or private, before it went. Unknown is not "no". */
export const GONE = "its recording cannot be found";

const hasTable = (db: DatabaseSync, table: string): boolean => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);

const hasColumn = (db: DatabaseSync, table: string, column: string): boolean =>
  (db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>).some((c) => c.name === column);

export interface EpisodeRow {
  id: number;
  source: string;
  title: string;
  occurred_at: string;
  body: string;
  metadata: string;
}
export const EPISODE = "SELECT id, source, title, occurred_at, body, metadata FROM episodes";

export const ownerNames = (db: DatabaseSync): string[] => {
  try {
    const names = JSON.parse(getMeta(db, "owner_names") ?? "[]") as unknown;
    return Array.isArray(names) ? names.filter((name): name is string => typeof name === "string") : [];
  } catch {
    return [];
  }
};

/**
 * A recording's turns and why it waits. Recordings the import checked have
 * their passages and their hold stored. Any other source is checked here, on
 * reading, by the same rules, so every source counts and none slips past.
 */
export function recordingOf(db: DatabaseSync, row: EpisodeRow, names: () => string[]): { turns: Array<Turn & { seq: number; own: boolean }>; held: string | null } {
  const stored = db.prepare("SELECT seq, at_seconds, speaker, text, own FROM passages WHERE recording_id = ? ORDER BY seq").all(row.id) as Array<{
    seq: number;
    at_seconds: number | null;
    speaker: string;
    text: string;
    own: number;
  }>;
  const checked = (CHECKED_SOURCES as readonly string[]).includes(row.source);
  if (checked) {
    return { turns: stored.map((turn) => ({ seq: Number(turn.seq), atSeconds: turn.at_seconds, speaker: turn.speaker, text: turn.text, own: turn.own === 1 })), held: recordingHold(db, row.id) ?? (stored.length ? null : NO_TRANSCRIPT) };
  }
  // What the owner said of it is kept with it, and counts here as for a recording Sosia took in (record.ts).
  const choices = choicesOf(row.metadata), owners = [...names(), ...(choices.ownerSpeakers ?? [])];
  const turns = parseTranscript(row.body), why = recordingHold(db, row.id) ?? reasonFor(row.title, turns, owners, choices);
  // A letter or a note from another program was never spoken, so no transcript is missing; it can still look private.
  const held = why === NO_TRANSCRIPT && !choices.notPrivate && (looksPrivate(row.title) || looksPrivate(row.body)) ? "may be private" : why;
  return { turns: turns.map((turn, seq) => ({ ...turn, seq, own: isOwner(turn.speaker, owners) })), held };
}

/** Who speaks in a recording, in the order they begin, and which of them are the owner. Nothing here asks whether it is held. */
export function speakersIn(db: DatabaseSync, id: number): Array<{ name: string; owner: boolean }> {
  const row = db.prepare(`${EPISODE} WHERE id = ?`).get(id) as unknown as EpisodeRow | undefined, found = new Map<string, boolean>();
  for (const { speaker, own } of row ? recordingOf(db, row, () => ownerNames(db)).turns : []) if (speaker) found.set(speaker, own || found.get(speaker) === true);
  return [...found].map(([name, owner]) => ({ name, owner }));
}

/** The recording or episode a source names: its program (null for a `sosia:` link) and its id here, or null when it is not here. Null when the source names none. */
function episodeOf(db: DatabaseSync, source: string): { source: string | null; id: number | null } | null {
  const recording = RECORDING_SOURCE.exec(source), named = recording ? null : EPISODE_SOURCE.exec(source);
  if (!recording && !named) return null;
  const from = named?.[1] ?? null;
  if (!hasTable(db, "episodes") || (named && !hasColumn(db, "episodes", "external_id"))) return { source: from, id: null };
  const row = (recording
    ? db.prepare("SELECT id FROM episodes WHERE id = ?").get(Number(recording[1]))
    : db.prepare("SELECT id FROM episodes WHERE source = ? AND external_id = ?").get(named![1]!, named![2]!)) as { id: number } | undefined;
  return { source: from, id: row ? Number(row.id) : null };
}
/** The id of the recording or episode a source names, when it is here. */
export const episodeIdOf = (db: DatabaseSync, source: string): number | null => episodeOf(db, source)?.id ?? null;

export function originOf(db: DatabaseSync, evidence: Pick<CareerEvidence, "source" | "sourceKind">): Origin {
  const episode = episodeOf(db, evidence.source);
  if (!episode) return { from: evidence.sourceKind };
  if (episode.source !== null && episode.source !== "circleback") return { from: "episode", source: episode.source };
  return episode.id === null ? { from: "recording that cannot be found" } : { from: "recording", link: `sosia:recording/${episode.id}` };
}

/** The hold stored for a recording. Only part of the answer: `sourceHeld` is the whole question. */
export function recordingHold(db: DatabaseSync, recordingId: number): string | null {
  return (db.prepare("SELECT reason FROM held_recordings WHERE recording_id = ?").get(recordingId) as { reason: string } | undefined)?.reason ?? null;
}

/**
 * Why a recording or an episode waits, by its id: the one decision, whichever way a source names it. One that is not
 * here waits too. A letter or a note from another program was never spoken, so no transcript is missing; it can still
 * look private. (The list of recordings still says of it that it has no transcript.)
 */
export function recordingHoldOf(db: DatabaseSync, id: number, names: () => string[] = () => ownerNames(db)): string | null {
  const here = hasTable(db, "episodes") ? (db.prepare("SELECT source FROM episodes WHERE id = ?").get(id) as { source: string } | undefined) : undefined;
  if (!here) return GONE;
  // The same answer recordingOf gives, without reading every turn.
  if ((CHECKED_SOURCES as readonly string[]).includes(here.source)) return recordingHold(db, id) ?? (db.prepare("SELECT 1 FROM passages WHERE recording_id = ? LIMIT 1").get(id) ? null : NO_TRANSCRIPT);
  const { held } = recordingOf(db, db.prepare(`${EPISODE} WHERE id = ?`).get(id) as unknown as EpisodeRow, names);
  return held === NO_TRANSCRIPT ? null : held;
}

/**
 * Whether what was typed in one of Sosia's interviews rests on something held,
 * by the interview's own id. An interview that is not in the twin waits too.
 */
export function interviewHeld(db: DatabaseSync, interview: string): boolean {
  const row = db.prepare("SELECT id FROM episodes WHERE source = 'interview' AND external_id = ?").get(interview) as { id: number } | undefined;
  return !row || recordingHoldOf(db, Number(row.id)) !== null;
}

/** Why the words of a source wait, or null when they may be shown and stored. */
export type Holds = (source: string) => string | null;

const memo = <K, V>(make: (key: K) => V): ((key: K) => V) => {
  const known = new Map<K, V>();
  return (key) => {
    if (!known.has(key)) known.set(key, make(key));
    return known.get(key)!;
  };
};

const past = new WeakSet<DatabaseSync>();
/**
 * What a judgement took out is put back as it stood, held papers and all (rt-86): while `work` runs, nothing counts as
 * held on this connection. It runs inside a write, hands out no word, and what it wrote is held again right after it
 * (`holdEvidence`).
 */
export function pastHolds<T>(db: DatabaseSync, work: () => T): T {
  past.add(db);
  try { return work(); } finally { past.delete(db); }
}
/** Whether this connection is in `pastHolds` now. */
export const looksPastHolds = (db: DatabaseSync): boolean => past.has(db);

/**
 * The question for one read or one transaction, asked once per source. Never
 * keep it longer: a recording can be held or let go at any time in between.
 * A paper waits as paper-held.ts says. A source that names neither never waits.
 */
export function sourceHolds(db: DatabaseSync): Holds {
  if (past.has(db)) return () => null;
  const names = memo((_: null) => ownerNames(db));
  const recording = memo((id: number) => recordingHoldOf(db, id, () => names(null)));
  // Both ways to name one end in its id, and only the id is asked about.
  const idOf = memo((source: string) => episodeIdOf(db, source));
  const paper = documentHolds(db);
  const cache = new Map<string, string | null>();
  return (source) => {
    const cut = source.startsWith("sosia:") ? source.indexOf("#") : -1;
    const key = cut < 0 ? source : source.slice(0, cut);
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    let result: string | null;
    const document = DOCUMENT_SOURCE.exec(key);
    if (document) result = paper(Number(document[1]));
    else {
      const link = RECORDING_SOURCE.exec(key), id = link ? Number(link[1]) : EPISODE_SOURCE.test(key) ? idOf(key) : undefined;
      result = id === undefined ? null : id === null ? GONE : recording(id);
    }
    cache.set(key, result);
    return result;
  };
}

/**
 * The same question, answered only by a hold that is on record: the owner's, or the one Sosia put on a paper or a
 * recording that may be private. That nobody in a recording is named as the owner is no matter of privacy: it keeps the
 * words back, and hides no fact. A recording that is not here, or has no words that can be
 * read, is no such hold: what is known from it stays as the owner last saw it. One that was held stays held when its
 * file is gone. Only whether a whole fact is hidden asks this (`factHidden`); the words of a source ask `sourceHolds`.
 */
export function holdsOnRecord(db: DatabaseSync, holds: Holds): Holds {
  if (past.has(db)) return () => null;
  const paper = hasTable(db, "paper_holds") ? db.prepare("SELECT 1 FROM paper_holds WHERE document_id = ? AND state <> 'free'") : null;
  return memo((source: string) => {
    const why = holds(source);
    if (why === VOICE_NOT_NAMED) return null;
    if (why !== null && why !== GONE && why !== NO_TRANSCRIPT) return why;
    const document = DOCUMENT_SOURCE.exec(source);
    if (document) return why ?? (paper?.get(Number(document[1])) ? "held by the owner" : null);
    const link = RECORDING_SOURCE.exec(source), id = link ? Number(link[1]) : why === null ? null : episodeIdOf(db, source);
    const stored = id !== null && why !== null && hasTable(db, "held_recordings") ? recordingHold(db, id) : null;
    return stored === NO_TRANSCRIPT || stored === VOICE_NOT_NAMED ? null : stored;
  });
}

/** Whether the words of one source wait. For more than one, ask `sourceHolds` once. */
export const sourceHeld = (db: DatabaseSync, source: string): string | null => sourceHolds(db)(source);
