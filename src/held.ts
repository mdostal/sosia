// What stays out of every answer until the owner lets it in. A recording
// that is held keeps its words to itself, and so does every piece of
// evidence that came out of it, whether it names the recording as its
// source or only quotes it. Wrongly holding costs a question; wrongly
// letting through can leak.
import type { DatabaseSync } from "node:sqlite";

import type { CareerEvidence } from "./graph/index.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";

/** Where a piece of evidence came from, as far as can be told. */
export type Origin =
  | { from: "recording"; link: string }
  | { from: "episode"; source: string }
  | { from: "recording that cannot be found" }
  | { from: CareerEvidence["sourceKind"] };

/** GigRadar names evidence it took from an episode `episode:<source>:<external id>` (consolidate.ts). */
const EPISODE = /^episode:([^:]+):(.+)$/;
/** A quote shorter than this says too little to tell where it came from. */
const QUOTE_MIN = 24;

const hasColumn = (db: DatabaseSync, table: string, column: string): boolean =>
  (db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>).some((c) => c.name === column);
const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

/** The recording an `episode:circleback:<id>` source names, or null when it names none that is here. */
function episodeOf(db: DatabaseSync, source: string): { source: string; id: number | null } | null {
  const match = EPISODE.exec(source);
  if (!match) return null;
  const [, from, externalId] = match as unknown as [string, string, string];
  if (!hasTable(db, "episodes") || !hasColumn(db, "episodes", "external_id")) return { source: from, id: null };
  const row = db.prepare("SELECT id FROM episodes WHERE source = ? AND external_id = ?").get(from, externalId) as { id: number } | undefined;
  return { source: from, id: row?.id ?? null };
}

export function originOf(db: DatabaseSync, evidence: Pick<CareerEvidence, "source" | "sourceKind">): Origin {
  const episode = episodeOf(db, evidence.source);
  if (!episode) return { from: evidence.sourceKind };
  if (episode.source !== "circleback") return { from: "episode", source: episode.source };
  return episode.id === null ? { from: "recording that cannot be found" } : { from: "recording", link: `sosia:recording/${episode.id}` };
}

/** Words only, padded, so a quote matches whole words whatever the punctuation. */
const squeeze = (text: string): string => ` ${keyTokens(foldText(text)).join(" ")} `;

/**
 * Fills held_evidence from held_recordings. Run inside the import, after the
 * recordings are held. Evidence is held when its source is a held recording,
 * a recording that is not here (it may have been held, or private, before it
 * went), or when its passage quotes a held recording word for word.
 */
export function holdEvidence(db: DatabaseSync): number {
  const held = db.prepare("SELECT recording_id FROM held_recordings").all() as Array<{ recording_id: number }>;
  const heldIds = new Set(held.map((row) => row.recording_id));
  const heldTurns = (db.prepare("SELECT p.recording_id, p.text FROM passages p JOIN held_recordings h ON h.recording_id = p.recording_id").all() as Array<{ recording_id: number; text: string }>)
    .map((turn) => ({ id: turn.recording_id, text: squeeze(turn.text) }))
    .filter((turn) => turn.text.length >= QUOTE_MIN);
  const insert = db.prepare("INSERT OR IGNORE INTO held_evidence (evidence_id, recording_id, reason) VALUES (?, ?, ?)");
  let count = 0;
  for (const row of db.prepare("SELECT id, source, source_kind, passage FROM career_evidence").iterate() as Iterable<{ id: number; source: string; source_kind: CareerEvidence["sourceKind"]; passage: string }>) {
    const origin = originOf(db, { source: row.source, sourceKind: row.source_kind });
    let hold: [number | null, string] | null = null;
    if (origin.from === "recording that cannot be found") hold = [null, "its recording cannot be found"];
    else if (origin.from === "recording") {
      const id = Number(origin.link.split("/")[1]);
      if (heldIds.has(id)) hold = [id, "its recording is held"];
    }
    if (!hold) {
      const passage = squeeze(row.passage);
      const quoted = heldTurns.find((turn) => passage.includes(turn.text) || (passage.length >= QUOTE_MIN && turn.text.includes(passage)));
      if (quoted) hold = [quoted.id, "it quotes a held recording"];
    }
    if (hold) count += Number(insert.run(row.id, hold[0], hold[1]).changes);
  }
  return count;
}

/** Why this evidence is held, or null when it may be shown. */
export function evidenceHold(db: DatabaseSync, evidenceId: number): string | null {
  return (db.prepare("SELECT reason FROM held_evidence WHERE evidence_id = ?").get(evidenceId) as { reason: string } | undefined)?.reason ?? null;
}

export function recordingHold(db: DatabaseSync, recordingId: number): string | null {
  return (db.prepare("SELECT reason FROM held_recordings WHERE recording_id = ?").get(recordingId) as { reason: string } | undefined)?.reason ?? null;
}

/** Drops held evidence from a list. */
export const shown = <T extends { id: number }>(db: DatabaseSync, items: readonly T[]): T[] => items.filter((item) => evidenceHold(db, item.id) === null);
