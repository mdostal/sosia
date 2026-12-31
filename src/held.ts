// What stays out of every answer until the owner lets it in. A recording
// that is held keeps its words to itself, and so does every piece of
// evidence that came out of it, whether it names the recording as its
// source or only quotes it. Wrongly holding costs a question; wrongly
// letting through can leak.
import type { DatabaseSync, StatementSync } from "node:sqlite";

import { withoutWords } from "./facet-words.ts";
import type { CareerFacetValue } from "./graph/index.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { EPISODE, episodeIdOf, GONE, type EpisodeRow, type Holds, ownerNames, recordingOf, RECORDING_SOURCE, sourceHolds } from "./recording-hold.ts";
import { DOCUMENT_SOURCE, heldPapers } from "./paper-held.ts";
import { CHECKED_SOURCES } from "./recordings.ts";

export { originOf, recordingHold, type Origin } from "./recording-hold.ts";

/** A quote shorter than this says too little to tell where it came from. */
const QUOTE_MIN = 24;
const ITS_RECORDING = "its recording is held";
const ITS_PAPER = "its paper is held";

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

/** Words only, padded, so a quote matches whole words whatever the punctuation. */
const squeeze = (text: string): string => ` ${keyTokens(foldText(text)).join(" ")} `;

/** Every turn of every recording that waits, from every source, for finding quotes. */
function heldTurns(db: DatabaseSync): Array<{ id: number; text: string }> {
  const turns = db.prepare("SELECT p.recording_id AS id, p.text FROM passages p JOIN held_recordings h ON h.recording_id = p.recording_id").all() as Array<{ id: number; text: string }>;
  if (hasTable(db, "episodes")) {
    let names: string[] | undefined;
    for (const row of db.prepare(`${EPISODE} WHERE source NOT IN (SELECT value FROM json_each(?))`).iterate(JSON.stringify(CHECKED_SOURCES)) as Iterable<EpisodeRow>) {
      const recording = recordingOf(db, row, () => (names ??= ownerNames(db)));
      if (recording.held) for (const turn of recording.turns) turns.push({ id: row.id, text: turn.text });
    }
  }
  return turns.map((turn) => ({ id: turn.id, text: squeeze(turn.text) })).filter((turn) => turn.text.length >= QUOTE_MIN);
}

/** The words of a held paper: two that stand side by side are how a quote of it is found, since papers are many and long. */
const pairAt = (words: readonly string[], at: number): string => `${words[at]} ${words[at + 1] ?? ""}`;
/** A line, and each sentence of it: a paragraph is often one line, and who quotes it takes a sentence. */
const linesOf = (text: string): string[] => text.split("\n").flatMap((line) => { const sentences = line.split(/(?<=[.!?])\s+/); return sentences.length > 1 ? [line, ...sentences] : [line]; });

/** Finds the held paper a passage quotes word for word: a line or a sentence of it stands in the passage, or the passage stands in the paper, over as many lines as it takes. */
function paperQuoted(db: DatabaseSync): (passage: string) => number | null {
  const held = heldPapers(db);
  const papers = held.map(({ id, text }) => ({ id, text: squeeze(text), pairs: new Set<string>() }));
  const lines = new Map<string, Array<{ id: number; text: string }>>();
  for (const [i, { id, text }] of held.entries()) {
    const words = papers[i]!.text.trim().split(" ");
    words.forEach((_, at) => papers[i]!.pairs.add(pairAt(words, at)));
    for (const line of new Set(linesOf(text).map(squeeze))) {
      if (line.length < QUOTE_MIN) continue;
      const first = pairAt(line.trim().split(" "), 0), alike = lines.get(first);
      if (alike) alike.push({ id, text: line }); else lines.set(first, [{ id, text: line }]);
    }
  }
  return (passage) => {
    if (!papers.length || passage.length < QUOTE_MIN) return null;
    const words = passage.trim().split(" ");
    // A line of one long word is kept under that word alone.
    for (const at of words.keys()) for (const key of [pairAt(words, at), `${words[at]} `]) for (const line of lines.get(key) ?? []) if (passage.includes(line.text)) return line.id;
    return papers.find((paper) => words.every((_, at) => at === words.length - 1 || paper.pairs.has(pairAt(words, at))) && paper.text.includes(passage))?.id ?? null;
  };
}

/**
 * Fills held_evidence. Run inside the import, after the recordings are held.
 * Evidence is held when its source waits (`sourceHolds`), or when its passage
 * quotes a held recording or a held paper word for word. Readers ask the first again on every
 * read (`evidenceHolds`); who quotes whom is only known from here.
 * `only`: just this evidence, as a yes adds it.
 */
export function holdEvidence(db: DatabaseSync, only?: readonly number[]): number {
  if (only && !only.length) return 0;
  const holds = sourceHolds(db), turns = heldTurns(db), paperIn = paperQuoted(db);
  const insert = db.prepare("INSERT OR IGNORE INTO held_evidence (evidence_id, recording_id, reason) VALUES (?, ?, ?)");
  let fromPaper: StatementSync | undefined; // a twin on its way up from format 1 has no source yet, and no paper that is held
  const holdPiece = (id: number, reason: string, paper: string) => (fromPaper ??= db.prepare("INSERT OR IGNORE INTO held_evidence (evidence_id, recording_id, reason, source) VALUES (?, NULL, ?, ?)")).run(id, reason, paper).changes;
  let count = 0;
  for (const row of db.prepare(`SELECT id, source, passage FROM career_evidence${only ? " WHERE id IN (SELECT value FROM json_each(?))" : ""}`).iterate(...(only ? [JSON.stringify(only)] : [])) as Iterable<{ id: number; source: string; passage: string }>) {
    const own = holds(row.source);
    if (own !== null && DOCUMENT_SOURCE.test(row.source)) { count += Number(holdPiece(row.id, ITS_PAPER, row.source)); continue; }
    let hold: [number | null, string] | null = own === null ? null : own === GONE ? [null, GONE] : [episodeIdOf(db, row.source), ITS_RECORDING];
    if (!hold) {
      const passage = squeeze(row.passage);
      const quoted = turns.find((turn) => passage.includes(turn.text) || (passage.length >= QUOTE_MIN && turn.text.includes(passage)));
      if (quoted) hold = [quoted.id, "it quotes a held recording"];
      const paper = hold ? null : paperIn(passage);
      if (paper !== null) { count += Number(holdPiece(row.id, "it quotes a held paper", `sosia:document/${paper}`)); continue; }
    }
    if (hold) count += Number(insert.run(row.id, hold[0], hold[1]).changes);
  }
  return count;
}

type Piece = { id: number; source: string };
/** Why a piece of evidence is held, or null when it may be shown. For one read or one transaction, as `sourceHolds`. */
export type EvidenceHolds = (item: Piece) => string | null;
export function evidenceHolds(db: DatabaseSync, holds: Holds = sourceHolds(db)): EvidenceHolds {
  const stored = hasTable(db, "held_evidence") ? db.prepare("SELECT * FROM held_evidence WHERE evidence_id = ?") : null;
  return ({ id, source }) => {
    const own = holds(source);
    if (own !== null) return own === GONE ? GONE : DOCUMENT_SOURCE.test(source) ? ITS_PAPER : ITS_RECORDING;
    const row = stored?.get(id) as { recording_id: number | null; reason: string; source?: string | null } | undefined;
    // A twin on its way up from format 1 has no source yet.
    if (row?.source) return holds(row.source) === null ? null : row.reason;
    // What was stored about its own source is answered above, as it is now. A quote waits as long as what it quotes.
    if (!row || (row.recording_id === null ? row.reason === GONE : holds(`sosia:recording/${row.recording_id}`) === null)) return null;
    return row.reason;
  };
}

/** Why this evidence is held, or null when it may be shown. For more than one, ask `evidenceHolds` once. */
export function evidenceHold(db: DatabaseSync, evidenceId: number): string | null {
  const row = db.prepare("SELECT id, source FROM career_evidence WHERE id = ?").get(evidenceId) as Piece | undefined;
  return row ? evidenceHolds(db)(row) : null;
}

/** The ids of all evidence that is held now. */
export function heldEvidence(db: DatabaseSync, holds: EvidenceHolds = evidenceHolds(db)): Set<number> {
  const held = new Set<number>();
  for (const row of db.prepare("SELECT id, source FROM career_evidence").iterate() as Iterable<Piece>) if (holds(row) !== null) held.add(Number(row.id));
  return held;
}

/** Drops held evidence from a list. */
export const shown = <T extends Piece>(db: DatabaseSync, items: readonly T[], holds: EvidenceHolds = evidenceHolds(db)): T[] => items.filter((item) => holds(item) === null);

/** The reason written on an edge, unless every piece of its evidence waits: the reason came from there too. An edge without evidence keeps it. */
export const reasonShown = (reason: string | null, evidence: readonly Piece[], holds: EvidenceHolds): string | null =>
  evidence.length && evidence.every((item) => holds(item) !== null) ? null : reason;

/** Puts evidence in the index, or takes it out: it is found when it is not held and not of a withdrawn fact. */
export function indexEvidence(db: DatabaseSync): void {
  const held = heldEvidence(db);
  const wanted = new Set((db.prepare("SELECT id FROM career_evidence e WHERE NOT EXISTS (SELECT 1 FROM career_nodes n WHERE e.target = 'node:' || n.id AND n.invalidated_at IS NOT NULL)").all() as Array<{ id: number }>).map((row) => Number(row.id)).filter((id) => !held.has(id)));
  const extra: string[] = [];
  for (const { link } of db.prepare("SELECT link FROM find_index WHERE kind = 'evidence'").all() as Array<{ link: string }>) if (!wanted.delete(Number(link.split("/")[1]))) extra.push(link);
  // In one pass: a link has no index here, so each one on its own would read the whole table.
  if (extra.length) db.prepare("DELETE FROM find_index WHERE link IN (SELECT value FROM json_each(?))").run(JSON.stringify(extra));
  db.prepare("INSERT INTO find_index (text, link, kind) SELECT passage, 'sosia:evidence/' || id, 'evidence' FROM career_evidence WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id").run(JSON.stringify([...wanted]));
}

/**
 * After papers were held or let go, however many at once: which evidence waits now, and what the index holds. What no
 * longer waits is asked about again, since it can quote another source that is held. Runs inside a write.
 */
export function holdPapersAgain(db: DatabaseSync): void {
  const holds = evidenceHolds(db), free = db.prepare("DELETE FROM held_evidence WHERE evidence_id = ?");
  for (const row of db.prepare("SELECT e.id, e.source FROM held_evidence h JOIN career_evidence e ON e.id = h.evidence_id").all() as Piece[]) if (holds(row) === null) free.run(row.id);
  holdEvidence(db);
  indexEvidence(db);
}

/** The owner's yeses to words on this fact's facets, with the answer each came from. */
function facetYeses(db: DatabaseSync, nodeId: number): Array<{ source: string; facet: string; value: string }> {
  if (!hasTable(db, "suggestions")) return [];
  const rows = db.prepare("SELECT from_source, undo FROM suggestions WHERE state = 'yes' AND json_extract(what, '$.do') = 'facet' AND json_extract(undo, '$.nodeId') = ? ORDER BY id").all(nodeId) as Array<{ from_source: string; undo: string }>;
  return rows.flatMap((row) => {
    const { change } = JSON.parse(row.undo) as { change?: { facet: string; value: string } };
    return change && (RECORDING_SOURCE.test(row.from_source) || DOCUMENT_SOURCE.test(row.from_source)) ? [{ source: row.from_source, facet: change.facet, value: change.value }] : [];
  });
}

/** A fact's facets without the words that came from a held interview. One with nothing left is not shown. */
export function facetsShown(db: DatabaseSync, nodeId: number, facets: readonly CareerFacetValue[], holds: Holds = sourceHolds(db)): CareerFacetValue[] {
  if (!facets.length) return [];
  const yeses = facetYeses(db, nodeId), held = yeses.filter((yes) => holds(yes.source) !== null);
  return facets.flatMap((facet) => {
    // Words that came straight from a source that waits, with no yes that says which of them are its own.
    if (holds(facet.source) !== null && !yeses.some((yes) => yes.facet === facet.facet && yes.source === facet.source)) return [];
    const value = held.filter((yes) => yes.facet === facet.facet).reduce<string | null>((left, yes) => withoutWords(left, yes.value), facet.value);
    return value === null && facet.value !== null ? [] : [{ ...facet, value }];
  });
}
