// Whether the words of a source wait, asked in one place. Every reader and
// every writer of what a source says goes through here: a list that hides a
// recording and a yes that then took it in would be two answers to one
// question. The answer is worked out on asking and never stored, so a
// recording that is let go gives its words back wherever they stand.
import type { DatabaseSync } from "node:sqlite";

import type { CareerEvidence } from "./graph/index.ts";
import { getMeta } from "./home.ts";
import { DOCUMENT_SOURCE, documentHolds } from "./paper-held.ts";
import { CHECKED_SOURCES, holdReason, isOwner, looksPrivate, parseTranscript, type Turn } from "./recordings.ts";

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
    return { turns: stored.map((turn) => ({ seq: Number(turn.seq), atSeconds: turn.at_seconds, speaker: turn.speaker, text: turn.text, own: turn.own === 1 })), held: recordingHold(db, row.id) ?? (stored.length ? null : "no transcript") };
  }
  const owners = names();
  const turns = parseTranscript(row.body);
  return { turns: turns.map((turn, seq) => ({ ...turn, seq, own: isOwner(turn.speaker, owners) })), held: recordingHold(db, row.id) ?? holdReason(row.title, turns, owners) };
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
  if ((CHECKED_SOURCES as readonly string[]).includes(here.source)) return recordingHold(db, id) ?? (db.prepare("SELECT 1 FROM passages WHERE recording_id = ? LIMIT 1").get(id) ? null : "no transcript");
  const row = db.prepare(`${EPISODE} WHERE id = ?`).get(id) as unknown as EpisodeRow, { held } = recordingOf(db, row, names);
  if (held !== "no transcript") return held;
  return looksPrivate(row.title) || looksPrivate(row.body) ? "may be private" : null;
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

/**
 * The question for one read or one transaction, asked once per source. Never
 * keep it longer: a recording can be held or let go at any time in between.
 * A paper waits as paper-held.ts says. A source that names neither never waits.
 */
export function sourceHolds(db: DatabaseSync): Holds {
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

/** Whether the words of one source wait. For more than one, ask `sourceHolds` once. */
export const sourceHeld = (db: DatabaseSync, source: string): string | null => sourceHolds(db)(source);
