// Whether a recording waits, asked in one place. Every reader and every writer
// of what a recording says goes through here: a list that hides a recording
// and a yes that then took it in would be two answers to one question.
import type { DatabaseSync } from "node:sqlite";

import { originOf, recordingHold } from "./held.ts";
import { getMeta } from "./home.ts";
import { CHECKED_SOURCES } from "./index-recordings.ts";
import { holdReason, isOwner, parseTranscript, type Turn } from "./recordings.ts";

const hasTable = (db: DatabaseSync, table: string): boolean => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);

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

export function recordingHoldOf(db: DatabaseSync, id: number): string | null {
  const recording = hasTable(db, "episodes") ? (db.prepare(`${EPISODE} WHERE id = ?`).get(id) as EpisodeRow | undefined) : undefined;
  return recording ? recordingOf(db, recording, () => ownerNames(db)).held : null;
}

/** Whether a source link (recording or Circleback episode) points to a held or missing recording. */
export function sourceHeld(db: DatabaseSync, source: string): string | null {
  const origin = originOf(db, { source, sourceKind: "document" });
  if (origin.from === "recording that cannot be found") return "its recording cannot be found";
  if (origin.from !== "recording") return null;
  return recordingHoldOf(db, Number(origin.link.split("/")[1]));
}
