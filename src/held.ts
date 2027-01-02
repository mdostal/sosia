// What stays out of every answer until the owner lets it in. A recording
// that is held keeps its words to itself, and so does every piece of
// evidence that came out of it, whether it names the recording as its
// source or only quotes it. Wrongly holding costs a question; wrongly
// letting through can leak.
import type { DatabaseSync } from "node:sqlite";

import { evidenceHolds, evidenceSetAside, heldEvidence, ITS_PAPER, ITS_RECORDING, ORIGINAL_GONE, type EvidencePiece } from "./evidence-held.ts";
import { sourceKeyOf } from "./distinct-sources.ts";
import { withoutWords } from "./facet-words.ts";
import type { CareerFacetValue } from "./graph/index.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { EPISODE, episodeIdOf, GONE, type EpisodeRow, type Holds, ownerNames, recordingOf, RECORDING_SOURCE, sourceHolds } from "./recording-hold.ts";
import { DOCUMENT_SOURCE, heldPapers } from "./paper-held.ts";
import { CHECKED_SOURCES } from "./recordings.ts";
import { edgesShown } from "./state.ts";

export { evidenceHold, evidenceHolds, evidenceSetAside, heldEvidence, originalOf, reasonShown, shown, type EvidenceHolds } from "./evidence-held.ts";
export { originOf, recordingHold, type Origin } from "./recording-hold.ts";

const QUOTES_PAPER = "it quotes a held paper";
/** A quote shorter than this says too little to tell where it came from. */
const QUOTE_MIN = 24;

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
function paperQuoted(db: DatabaseSync): (passage: string, could: (paper: number) => boolean) => number | null {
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
  return (passage, could) => {
    if (!papers.length || passage.length < QUOTE_MIN) return null;
    const words = passage.trim().split(" ");
    // A line of one long word is kept under that word alone.
    for (const at of words.keys()) for (const key of [pairAt(words, at), `${words[at]} `]) for (const line of lines.get(key) ?? []) if (passage.includes(line.text) && could(line.id)) return line.id;
    return papers.find((paper) => words.every((_, at) => at === words.length - 1 || paper.pairs.has(pairAt(words, at))) && paper.text.includes(passage) && could(paper.id))?.id ?? null;
  };
}

/** What came in this close together came at one time: nothing tells which was first. */
const AT_ONCE = 60_000;
const at = (when: string): number => Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(when) ? when : `${when.replace(" ", "T")}Z`);

/**
 * Whether a passage that has the words of a held paper can have them from it (PANT-5088). Not when it was here before
 * the paper came, and not when it stands in a later version of that same paper (`sourceKeyOf`), which says it itself.
 * Everything else may quote: what came at the same time, and a later note, letter or summary.
 */
function couldQuote(db: DatabaseSync): (row: { source: string; passage: string; created_at: string }) => (paper: number) => boolean {
  const document = hasTable(db, "documents") ? db.prepare("SELECT text, added_at FROM documents WHERE id = ?") : null, recording = (db.prepare("PRAGMA table_info(episodes)").all() as Array<{ name: string }>).some((c) => c.name === "ingested_at") ? db.prepare("SELECT body AS text, ingested_at AS added_at FROM episodes WHERE id = ?") : null;
  const known = new Map<string, { words: string; came: number } | null>();
  const read = (kind: "document" | "recording", id: number): { words: string; came: number } | null => {
    const key = `${kind}/${id}`;
    let found = known.get(key);
    if (found === undefined) {
      const row = (kind === "document" ? document : recording)?.get(id) as { text: string; added_at: string } | undefined;
      known.set(key, (found = row ? { words: squeeze(row.text), came: at(row.added_at) } : null));
    }
    return found;
  };
  let familyOf: ReturnType<typeof sourceKeyOf> | undefined;
  return ({ source, passage, created_at }) => {
    const words = squeeze(passage), paper = DOCUMENT_SOURCE.exec(source), talk = paper ? null : episodeIdOf(db, source), own = paper ? read("document", Number(paper[1])) : talk === null ? null : read("recording", talk);
    // Words that do not stand in their own source were written when the evidence was, by whoever read it.
    const stands = own !== null && words.trim() !== "" && own.words.includes(words), came = stands ? own.came : at(created_at);
    return (id) => {
      const quoted = read("document", id);
      if (!quoted) return true;
      if (came + AT_ONCE < quoted.came) return false;
      const later = stands && paper !== null && quoted.came + AT_ONCE < came;
      return !later || (familyOf ??= sourceKeyOf(db))(`sosia:document/${Number(paper[1])}`) !== familyOf(`sosia:document/${id}`);
    };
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
  const holds = sourceHolds(db), turns = heldTurns(db), paperIn = paperQuoted(db), could = couldQuote(db);
  const hasCopy = hasTable(db, "piece_copy");
  let ids: number[] | undefined;
  if (only) {
    const set = new Set(only.map(Number));
    if (hasCopy) {
      for (const row of db.prepare("SELECT copy_id FROM piece_copy WHERE original_id IN (SELECT value FROM json_each(?))").all(JSON.stringify([...set])) as Array<{ copy_id: number }>) {
        set.add(Number(row.copy_id));
      }
    }
    ids = [...set];
  }
  const hasSource = (db.prepare("PRAGMA table_info(held_evidence)").all() as Array<{ name: string }>).some((c) => c.name === "source");
  const insert = hasSource
    ? db.prepare("INSERT OR IGNORE INTO held_evidence (evidence_id, recording_id, reason, source) VALUES (?, ?, ?, ?)")
    : db.prepare("INSERT OR IGNORE INTO held_evidence (evidence_id, recording_id, reason) VALUES (?, ?, ?)");
  const copyOf = hasCopy ? db.prepare("SELECT original_id FROM piece_copy WHERE copy_id = ?") : null;
  const evidenceRow = hasCopy ? db.prepare("SELECT id, source, passage, created_at FROM career_evidence WHERE id = ?") : null;
  const storedHold = hasCopy
    ? db.prepare(hasSource ? "SELECT recording_id, reason, source FROM held_evidence WHERE evidence_id = ?" : "SELECT recording_id, reason, NULL AS source FROM held_evidence WHERE evidence_id = ?")
    : null;
  const ownHold = (row: { source: string; passage: string; created_at: string }): [number | null, string, string | null] | null => {
    const own = holds(row.source);
    if (own !== null) {
      if (DOCUMENT_SOURCE.test(row.source)) return [null, ITS_PAPER, row.source];
      return own === GONE ? [null, GONE, null] : [episodeIdOf(db, row.source), ITS_RECORDING, null];
    }
    const passage = squeeze(row.passage);
    const quoted = turns.find((turn) => passage.includes(turn.text) || (passage.length >= QUOTE_MIN && turn.text.includes(passage)));
    if (quoted) return [quoted.id, "it quotes a held recording", null];
    const paper = paperIn(passage, could(row));
    return paper !== null ? [null, QUOTES_PAPER, `sosia:document/${paper}`] : null;
  };
  let count = 0;
  for (const row of db.prepare(`SELECT id, source, passage, created_at FROM career_evidence${ids ? " WHERE id IN (SELECT value FROM json_each(?))" : ""}`).iterate(...(ids ? [JSON.stringify(ids)] : [])) as Iterable<{ id: number; source: string; passage: string; created_at: string }>) {
    let hold: [number | null, string, string | null] | null = null;
    const mapped = copyOf?.get(row.id) as { original_id: number } | undefined;
    if (mapped && Number(mapped.original_id) !== Number(row.id)) {
      const original = evidenceRow!.get(Number(mapped.original_id)) as { id: number; source: string; passage: string; created_at: string } | undefined;
      if (!original) hold = [null, ORIGINAL_GONE, null];
      else {
        hold = ownHold(original);
        if (!hold) {
          const prev = storedHold!.get(Number(mapped.original_id)) as { recording_id: number | null; reason: string; source: string | null } | undefined;
          if (prev) {
            if (prev.source) {
              if (holds(prev.source) !== null) hold = [prev.recording_id, prev.reason, prev.source];
            } else if (prev.recording_id === null ? prev.reason !== GONE && prev.reason !== ORIGINAL_GONE : holds(`sosia:recording/${prev.recording_id}`) !== null) {
              hold = [prev.recording_id, prev.reason, null];
            }
          }
        }
      }
    }
    if (!hold) hold = ownHold(row);
    if (hold) count += Number((hasSource ? insert.run(row.id, hold[0], hold[1], hold[2]) : insert.run(row.id, hold[0], hold[1])).changes);
  }
  return count;
}

/** Puts evidence in the index, or takes it out (`only` these): it is found when it is not held, not of a withdrawn fact, and (for edge targets) not on a held/denied edge or set aside. */
export function indexEvidence(db: DatabaseSync, only?: readonly number[]): void {
  const held = heldEvidence(db);
  const aside = evidenceSetAside(db);
  const shows = edgesShown(db, "owner");
  const among = only && new Set(only);
  const wanted = new Set<number>();
  for (const row of db.prepare("SELECT id, target FROM career_evidence e WHERE NOT EXISTS (SELECT 1 FROM career_nodes n WHERE e.target = 'node:' || n.id AND n.invalidated_at IS NOT NULL)").all() as Array<{ id: number; target: string }>) {
    const id = Number(row.id);
    if (held.has(id) || (among && !among.has(id))) continue;
    if (row.target.startsWith("edge:") && (aside.has(id) || !shows(Number(row.target.slice(5))))) continue;
    wanted.add(id);
  }
  const extra: string[] = [];
  for (const { link } of db.prepare("SELECT link FROM find_index WHERE kind = 'evidence'").all() as Array<{ link: string }>) {
    const id = Number(link.split("/")[1]);
    if (!wanted.delete(id) && (!among || among.has(id))) extra.push(link);
  }
  // In one pass: a link has no index here, so each one on its own would read the whole table.
  if (extra.length) db.prepare("DELETE FROM find_index WHERE link IN (SELECT value FROM json_each(?))").run(JSON.stringify(extra));
  db.prepare("INSERT INTO find_index (text, link, kind) SELECT passage, 'sosia:evidence/' || id, 'evidence' FROM career_evidence WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id").run(JSON.stringify([...wanted]));
}

/**
 * Evidence whose own source was held and is not here any more. The hold is written nowhere but in its row, so the row
 * outlives every clearing of the table: a file that went is not a file that was let go (`heldOnRecord`).
 */
function keptHolds(db: DatabaseSync, holds: Holds): Set<number> {
  const document = db.prepare("SELECT 1 FROM documents WHERE id = ?");
  return new Set((db.prepare("SELECT e.id, e.source, h.reason FROM held_evidence h JOIN career_evidence e ON e.id = h.evidence_id WHERE h.reason IN (?, ?)").all(ITS_RECORDING, ITS_PAPER) as Array<EvidencePiece & { reason: string }>).filter(({ source, reason }) => {
    const paper = DOCUMENT_SOURCE.exec(source);
    return reason === ITS_PAPER ? paper !== null && document.get(Number(paper[1])) === undefined : holds(source) === GONE;
  }).map((row) => Number(row.id)));
}

/** Asks anew which evidence waits, after a recording was held, let go or added. */
export function holdEvidenceAgain(db: DatabaseSync): void {
  db.prepare("DELETE FROM held_evidence WHERE evidence_id NOT IN (SELECT value FROM json_each(?))").run(JSON.stringify([...keptHolds(db, sourceHolds(db))]));
  holdEvidence(db);
}

/**
 * After papers were held or let go, however many at once: which evidence waits now, and what the index holds. What no
 * longer waits is asked about again, since it can quote another source that is held, and so is every quote of a paper
 * that is here: who can quote whom is decided anew (`couldQuote`). Runs inside a write.
 */
export function holdPapersAgain(db: DatabaseSync): void {
  const sources = sourceHolds(db), holds = evidenceHolds(db, sources), kept = keptHolds(db, sources), free = db.prepare("DELETE FROM held_evidence WHERE evidence_id = ?");
  for (const row of db.prepare("SELECT e.id, e.source, h.reason, d.id AS paper FROM held_evidence h JOIN career_evidence e ON e.id = h.evidence_id LEFT JOIN documents d ON h.source = 'sosia:document/' || d.id").all() as Array<EvidencePiece & { reason: string; paper: number | null }>) if ((holds(row) === null || (row.reason === QUOTES_PAPER && row.paper !== null)) && !kept.has(Number(row.id))) free.run(row.id);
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
