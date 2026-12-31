// Puts recordings in the index, or holds them (story ap-09; moved out of
// import-gigradar.ts so the import and a transcript the owner adds go by the
// same rules). A recording is held until it has a transcript, nothing in it
// looks private, and the owner's own voice is named in it. Only the owner's
// turns are ever searchable.
//
// In an own twin the owner can change that for one recording: say which
// speaker is them, let a recording in that looked private, or hold one again.
// What they said is kept in the recording's metadata, under "sosia", so the
// recording can be checked again at any time and comes out the same.
import type { DatabaseSync } from "node:sqlite";

import { holdEvidence } from "./held.ts";
import { INTERVIEW, takenBackIn } from "./interview/kept.ts";
import { holdReason, isOwner, looksPrivate, parseTranscript, type Turn } from "./recordings.ts";

/** The sources whose recordings are checked here and have their turns stored. */
export const CHECKED_SOURCES = ["circleback", "transcript", INTERVIEW] as const;
export const CHECKED_SQL = `source IN (${CHECKED_SOURCES.map((source) => `'${source}'`).join(", ")})`;

/** Held because the owner said so. */
export const HELD_BY_OWNER = "held by the owner";

/** What the owner said about one recording. */
export interface Choices {
  /** Speakers the owner said are them, as the transcript names them. */
  ownerSpeakers?: string[];
  /** The owner looked and it is not private. */
  notPrivate?: true;
  /** The owner holds it, whatever else is true. */
  heldByOwner?: true;
}

export function metadataOf(raw: string | null): Record<string, unknown> {
  try {
    const value = JSON.parse(raw ?? "{}") as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function choicesOf(raw: string | null): Choices {
  const sosia = metadataOf(raw).sosia;
  if (!sosia || typeof sosia !== "object") return {};
  const s = sosia as Record<string, unknown>;
  const speakers = Array.isArray(s.ownerSpeakers) ? s.ownerSpeakers.filter((name): name is string => typeof name === "string") : [];
  return { ...(speakers.length ? { ownerSpeakers: speakers } : {}), ...(s.notPrivate === true ? { notPrivate: true } : {}), ...(s.heldByOwner === true ? { heldByOwner: true } : {}) };
}

/** Why this recording waits, by the import's rules and the owner's choices. Null when it may be searched. */
export function reasonFor(title: string, turns: readonly Turn[], ownerNames: readonly string[], choices: Choices = {}): string | null {
  if (choices.heldByOwner) return HELD_BY_OWNER;
  const names = [...ownerNames, ...(choices.ownerSpeakers ?? [])];
  if (!choices.notPrivate) return holdReason(title, turns, names);
  if (!turns.length) return "no transcript";
  if (!turns.some((turn) => isOwner(turn.speaker, names))) return "owner's voice not named";
  return null;
}

/** Whether anything in it looks private, for the owner deciding. */
export const looksPrivateIn = (title: string, turns: readonly Turn[]): boolean => looksPrivate(title) || turns.some((turn) => looksPrivate(turn.text));

interface RecordingRow {
  id: number;
  source: string;
  title: string;
  body: string;
  metadata: string | null;
}

/** Checks one recording and stores its turns, its hold or its owner's words in the index. Its old rows must be gone. */
function indexOne(db: DatabaseSync, recording: RecordingRow, ownerNames: readonly string[]): { held: string | null; own: number } {
  // Media labels describe anonymous segments. Even a matching alias grants nothing.
  if (metadataOf(recording.metadata).localMedia === true) ownerNames = [];
  const turns = parseTranscript(recording.body);
  const choices = choicesOf(recording.metadata);
  const names = [...ownerNames, ...(choices.ownerSpeakers ?? [])];
  // An answer the owner took back stays in the transcript, so no link shifts, and is nowhere else: it holds nothing and is found nowhere.
  const takenBack = recording.source === INTERVIEW ? takenBackIn(db, recording.id) : new Set<number>();
  const live = turns.filter((_, seq) => !takenBack.has(seq));
  // An interview is the owner's own from its first question: there is no voice to name.
  const held = recording.source === INTERVIEW
    ? (choices.heldByOwner ? HELD_BY_OWNER : !choices.notPrivate && looksPrivateIn(recording.title, live) ? "may be private" : null)
    : reasonFor(recording.title, turns, ownerNames, choices);
  if (held) db.prepare("INSERT INTO held_recordings (recording_id, reason) VALUES (?, ?)").run(recording.id, held);
  const passage = db.prepare("INSERT INTO passages (recording_id, seq, at_seconds, speaker, text, own) VALUES (?, ?, ?, ?, ?, ?)");
  const index = db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, 'recording')");
  let own = 0;
  turns.forEach((turn, seq) => {
    if (takenBack.has(seq)) return;
    const mine = isOwner(turn.speaker, names);
    passage.run(recording.id, seq, turn.atSeconds, turn.speaker, turn.text, mine ? 1 : 0);
    if (!mine || held) return;
    index.run(turn.text, `sosia:recording/${recording.id}#turn=${seq}`);
    own += 1;
  });
  return { held, own };
}

/** Every checked recording, into a twin that has none of their rows yet (the import). */
export function indexRecordings(db: DatabaseSync, ownerNames: readonly string[]): { recordings: { searchable: number; held: Record<string, number> }; ownPassages: number } {
  const held: Record<string, number> = {};
  let searchable = 0;
  let ownPassages = 0;
  for (const recording of db.prepare(`SELECT id, source, title, body, metadata FROM episodes WHERE ${CHECKED_SQL} ORDER BY id`).all() as unknown as RecordingRow[]) {
    const result = indexOne(db, recording, ownerNames);
    if (result.held) held[result.held] = (held[result.held] ?? 0) + 1;
    else searchable += 1;
    ownPassages += result.own;
  }
  return { recordings: { searchable, held }, ownPassages };
}

/**
 * Checks one recording again, after it was added or the owner changed their
 * mind about it, and then which evidence it holds back. Runs inside a write.
 */
export function reindexRecording(db: DatabaseSync, id: number, ownerNames: readonly string[]): { held: string | null; searchable: number } {
  const recording = db.prepare(`SELECT id, source, title, body, metadata FROM episodes WHERE id = ? AND ${CHECKED_SQL}`).get(id) as RecordingRow | undefined;
  if (!recording) throw new Error(`No recording ${id}`);
  db.prepare("DELETE FROM passages WHERE recording_id = ?").run(id);
  db.prepare("DELETE FROM held_recordings WHERE recording_id = ?").run(id);
  db.prepare("DELETE FROM find_index WHERE link LIKE ?").run(`sosia:recording/${id}#%`);
  const result = indexOne(db, { ...recording, id: Number(recording.id) }, ownerNames);
  // Evidence that quotes this recording is held, or let go, with it.
  const before = new Set((db.prepare("SELECT evidence_id FROM held_evidence").all() as Array<{ evidence_id: number }>).map((row) => row.evidence_id));
  db.exec("DELETE FROM held_evidence");
  holdEvidence(db);
  const after = new Set((db.prepare("SELECT evidence_id FROM held_evidence").all() as Array<{ evidence_id: number }>).map((row) => row.evidence_id));
  const drop = db.prepare("DELETE FROM find_index WHERE link = ?");
  const put = db.prepare(
    `INSERT INTO find_index (text, link, kind)
       SELECT e.passage, 'sosia:evidence/' || e.id, 'evidence' FROM career_evidence e
       WHERE e.id = ? AND NOT EXISTS (SELECT 1 FROM career_nodes n WHERE e.target = 'node:' || n.id AND n.invalidated_at IS NOT NULL)`,
  );
  for (const evidenceId of before) if (!after.has(evidenceId)) put.run(evidenceId);
  for (const evidenceId of after) if (!before.has(evidenceId)) drop.run(`sosia:evidence/${evidenceId}`);
  return { held: result.held, searchable: result.own };
}
