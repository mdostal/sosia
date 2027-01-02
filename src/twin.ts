// The twin's door: find, open, prove (and named, bears). All only read. Everything they
// return is private to the owner until evidence carries its own "who may
// see it" (story so-03), and every answer says so.
import { DatabaseSync } from "node:sqlite";

import { type FactsShown, factsShown } from "./fact-shown.ts";
import { linkedCertificates, linkedCertificatesFor, certificateWords, type LinkedCertificate } from "./linked-certificates.ts";
import { slideNumbers } from "./material/slides.ts";
import { documentCopyOf, documentPageUrl } from "./material/text-identity.ts";
import { documentHeld } from "./paper-held.ts";
import { COMMIT, commitKey } from "./commit-link.ts";
import {
  backsDirectly,
  computeFreshness,
  CAREER_NODE_KINDS,
  careerNodeKey,
  getCareerNode,
  getCareerNodeDetail,
  listAllCareerEvidence,
  listCareerEdges,
  listCareerEvidence,
  listCareerNodes,
  listSkillVersions,
  RATIONALE_RELATIONS,
  type CareerEvidence,
  type CareerNode,
  type CareerNodeKind,
  type ConfirmationState,
  type FluencyTier,
} from "./graph/index.ts";
import type { SideOf } from "./model/for-model.ts";
import { factsHiddenFromWork } from "./sides.ts";
import { edgesShown, factHidden, statesFor } from "./state.ts";
import { attributesShown, versionsShown } from "./held-names.ts";
import { quietTurns } from "./interview/quiet.ts";
import { isKeyOf } from "./suggestion-identity.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { evidenceHold, type EvidenceHolds, evidenceHolds, evidenceSetAside, facetsShown, heldEvidence, originOf, shown } from "./held.ts";
import { CHECKED_SQL } from "./index-recordings.ts";
import { joinedTrail, levelsFromJoins } from "./joined.ts";
import { recordingHold, recordingHoldOf, sourceHolds, type Holds } from "./recording-hold.ts";
import { ownerYes, type OwnerYes } from "./yes.ts";

export type FindKind = "fact" | "evidence" | "recording";
export interface Hit {
  link: string;
  kind: FindKind;
  title: string;
  text: string;
  date: string | null;
  /** fact: how far it is confirmed. evidence: where it came from. recording: always "said, not confirmed". */
  standing: string;
  /** A fact the owner denied. */
  denied?: true;
  /** Evidence of a waiting edge (or one to a withdrawn fact): shown to the owner, never to a model or neighbour. */
  ownerOnly?: true;
  /** Evidence of a tie taken in automatically, not checked by the owner (rt-53). */
  takenIn?: true;
  /** A fact taken in automatically, not yet checked by the owner (rt-27b). */
  autoAccepted?: true;
}

const clip = (text: string, max = 400): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
export const clock = (at: number): string => {
  const [h, m, s] = [Math.floor(at / 3600), Math.floor((at % 3600) / 60), String(at % 60).padStart(2, "0")];
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};

interface PassageRow { recording_id: number; seq: number; at_seconds: number | null; speaker: string; text: string; own: number; title: string; occurred_at: string; metadata: string }
const PASSAGE = "SELECT p.*, e.title, e.occurred_at, e.metadata FROM passages p JOIN episodes e ON e.id = p.recording_id";

interface EdgeEvidenceGate {
  check: (evidenceId: number, target: string) => { allowed: boolean; ownerOnly: boolean; takenIn: boolean };
  states: () => ReturnType<typeof statesFor>;
  facts: () => FactsShown;
  /** Why a piece of evidence is held, or null: one reading for the whole answer. */
  holds: EvidenceHolds;
}
function edgeEvidenceGate(db: DatabaseSync): EdgeEvidenceGate {
  const holds = evidenceHolds(db);
  let facts: FactsShown | undefined, loaded: { states: ReturnType<typeof statesFor>; owner: (id: number) => boolean; model: (id: number) => boolean; aside: Set<number> } | undefined;
  const load = () => {
    if (!loaded) {
      const states = statesFor(db);
      loaded = {
        states,
        owner: edgesShown(db, "owner", undefined, states),
        model: edgesShown(db, "model", undefined, states),
        aside: setAside(db),
      };
    }
    return loaded;
  };
  return {
    check(evidenceId, target) {
      if (!target.startsWith("edge:")) return { allowed: true, ownerOnly: false, takenIn: false };
      const edgeId = Number(target.slice(5));
      if (!Number.isInteger(edgeId)) return { allowed: false, ownerOnly: false, takenIn: false };
      const state = load();
      if (state.aside.has(evidenceId) || !state.owner(edgeId)) return { allowed: false, ownerOnly: false, takenIn: false };
      return { allowed: true, ownerOnly: !state.model(edgeId), takenIn: state.states({ edgeId }).state === "taken_in" };
    },
    states: () => load().states,
    facts: () => (facts ??= factsShown(db, { evHolds: holds })),
    holds,
  };
}

/** A link read again from the record; null when it is gone, held or withdrawn. */
export function readHit(db: DatabaseSync, link: string, kind: FindKind, gate?: EdgeEvidenceGate): Hit | null {
  const [id, turn] = (link.match(/\d+/g) ?? []).map(Number) as [number, number?];
  if (kind === "recording") {
    if (recordingHoldOf(db, id) !== null) return null;
    const row = db.prepare(`${PASSAGE} WHERE p.recording_id = ? AND p.seq = ?`).get(id, turn!) as PassageRow | undefined;
    if (!row) return null;
    const minute = row.at_seconds === null ? "" : ` at ${clock(row.at_seconds)}`;
    return { link, kind, title: `${row.title}${minute}`, text: clip(row.text), date: row.occurred_at, standing: "said, not confirmed" };
  }
  if (kind === "fact") {
    const onFile = getCareerNode(id, { db });
    if (!onFile || onFile.invalidatedAt) return null;
    const states = gate ? gate.states() : statesFor(db), node = (gate ? gate.facts() : factsShown(db)).node(onFile);
    if (factHidden(states, node.id)) return null;
    const autoAccepted = states({ nodeId: node.id }).takenIn;
    return { link, kind, title: `${node.kind}: ${node.name}`, text: clip(node.summary ?? ""), date: node.validFrom, standing: node.confirmationState, ...(node.confirmationState !== "owner_confirmed" && standing(db, node).answer === "denied by the owner" ? { denied: true as const } : {}), ...(autoAccepted ? { autoAccepted: true as const } : {}) };
  }
  const row = db.prepare("SELECT target, source_kind, source, passage, created_at FROM career_evidence WHERE id = ?").get(id) as { target: string; source_kind: string; source: string; passage: string; created_at: string } | undefined;
  if (!row || (gate ? gate.holds({ id, source: row.source }) : evidenceHold(db, id)) !== null) return null;
  const checked = (gate ?? edgeEvidenceGate(db)).check(id, row.target);
  if (!checked.allowed) return null;
  return { link, kind, title: row.source, text: clip(row.passage), date: row.created_at, standing: row.source_kind, ...(checked.ownerOnly ? { ownerOnly: true as const } : {}), ...(checked.takenIn ? { takenIn: true as const } : {}) };
}

/**
 * Ranking every match of a very common word costs too much on a big twin
 * (ap-06: an answer within 200 ms over 100,000 passages). Past this many
 * matches only the newest are ranked. Facts and evidence are indexed after the
 * recordings (indexFacts runs last), so they are always among them.
 */
const RANKED_AT_MOST = 4000;

/** The words a fact is found by, as indexFacts() and reindex() write them. */
const indexedWords = (node: CareerNode): string => `${node.name} ${node.summary ?? ""}${node.kind === "certification" ? ` certificate certificates ${typeof node.attributes.issuer === "string" ? node.attributes.issuer : ""}` : ""}`;
/**
 * How well a question fits a text, read and ranked as find_index does it (bm25, as SQLite documents it), or null when it
 * does not find it. Only asked for a fact whose words are not all shown: the index has them all, and neither whether it
 * is found nor where it stands may tell of the others. (How long a text is on average, over the whole index, still counts them all.)
 */
function shownWords(db: DatabaseSync): { rank(text: string, match: string, phrases: readonly string[]): number | null; close(): void } {
  let words: DatabaseSync | undefined, all: { rows: number; length: number } | undefined;
  const having = new Map<string, number>();
  /** How many rows the index has, and how many words one has on average: its own record of it, numbers of seven bits a byte. */
  const averages = (): { rows: number; length: number } => {
    const { block } = db.prepare("SELECT block FROM find_index_data WHERE id = 1").get() as { block: Uint8Array }, numbers: number[] = [];
    let value = 0;
    for (const byte of block) { value = value * 128 + (byte & 127); if (byte < 128) { numbers.push(value); value = 0; } }
    const [rows = 1, ...tokens] = numbers;
    return { rows, length: tokens.reduce((a, b) => a + b, 0) / Math.max(rows, 1) };
  };
  return {
    rank(text, match, phrases) {
      if (!words) {
        words = new DatabaseSync(":memory:");
        words.exec("CREATE VIRTUAL TABLE one USING fts5 (text, tokenize = 'porter unicode61 remove_diacritics 2'); CREATE VIRTUAL TABLE each USING fts5vocab (one, 'instance')");
      }
      words.exec("DELETE FROM one");
      words.prepare("INSERT INTO one (text) VALUES (?)").run(text);
      if (words.prepare("SELECT 1 FROM one WHERE one MATCH ?").get(match) === undefined) return null;
      const { rows, length } = (all ??= averages()), own = (words.prepare("SELECT COUNT(*) AS n FROM each").get() as { n: number }).n, times = words.prepare("SELECT highlight(one, 0, char(1), '') AS text FROM one WHERE one MATCH ?");
      return -phrases.reduce((sum, phrase) => {
        if (!having.has(phrase)) having.set(phrase, Number((db.prepare("SELECT count(*) AS n FROM find_index WHERE find_index MATCH ?").get(phrase) as { n: number }).n));
        const n = having.get(phrase)!, rare = Math.log((rows - n + 0.5) / (n + 0.5)), found = ((times.get(phrase) as { text: string } | undefined)?.text.split("\u0001").length ?? 1) - 1;
        return sum + (rare > 0 ? rare : 1e-6) * ((found * 2.2) / (found + 1.2 * (0.25 + 0.75 * (own / length))));
      }, 0);
    },
    close: () => words?.close(),
  };
}

/** Facts are found by their own words, never by what they are, so a search for nothing but a kind ("employer", "roles") lists the facts of that kind. */
const kindsOf = (words: readonly string[]): CareerNodeKind[] => {
  const kinds = words.map((word) => ["certificate", "certificates"].includes(word) ? "certification" as const : CAREER_NODE_KINDS.find((kind) => word === kind || word === `${kind}s`));
  return kinds.every((kind) => kind !== undefined) ? [...new Set(kinds)] : [];
};

/** Every word first; when nothing holds them all, any of them. */
export function find(db: DatabaseSync, query: string, opts: { limit?: number; kind?: FindKind } = {}): Hit[] {
  const tokens = [...new Set(keyTokens(foldText(query)))];
  const words = tokens.map((word) => `"${word.replaceAll('"', "")}"`);
  if (!words.length) return [];
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 10), 1), 50);
  const kinds = opts.kind === undefined || opts.kind === "fact" ? kindsOf(tokens) : [];
  const kind = opts.kind ? [opts.kind] : [];
  const count = db.prepare("SELECT count(*) AS n FROM find_index WHERE find_index MATCH ?");
  const ranked = db.prepare(`SELECT link, kind, rank FROM find_index WHERE find_index MATCH ? ${opts.kind ? "AND kind = ?" : ""} ORDER BY rank`);
  const newest = db.prepare(`SELECT link, kind, rank FROM (SELECT link, kind, rank FROM find_index WHERE find_index MATCH ? ORDER BY rowid DESC LIMIT ${RANKED_AT_MOST}) ${opts.kind ? "WHERE kind = ?" : ""} ORDER BY rank`);
  const gate = edgeEvidenceGate(db), byShown = shownWords(db);
  const matched = db.prepare("SELECT link, rank FROM find_index WHERE find_index MATCH ? AND kind = 'fact'");
  // What is held is left out before the limit and before the second try: a word only a held paper has finds what a word nobody wrote finds.
  const run = (match: string): Hit[] => {
    const many = Number((count.get(match) as { n: number }).n) > RANKED_AT_MOST, hits: Hit[] = [];
    // A fact whose words are not all shown stands where the shown ones put it, or nowhere.
    const moved = new Set<string>(), again: Array<{ link: string; kind: FindKind; rank: number }> = [];
    if ((!opts.kind || opts.kind === "fact") && gate.facts().some()) for (const { link } of matched.iterate(match) as Iterable<{ link: string }>) {
      const id = Number(link.slice("sosia:fact/".length)), node = gate.facts().touched(id) ? getCareerNode(id, { db }) : null;
      if (!node) continue;
      const { summary } = gate.facts().row({ id, summary: node.summary }), shown = indexedWords(node.kind === "certification" ? gate.facts().node(node) : { ...node, summary: summary ?? null });
      if (shown === indexedWords(node)) continue;
      moved.add(link);
      const rank = byShown.rank(shown, match, words);
      if (rank !== null) again.push({ link, kind: "fact", rank });
    }
    again.sort((a, b) => b.rank - a.rank);
    const take = (row: { link: string; kind: FindKind }): boolean => {
      const hit = readHit(db, row.link, row.kind, gate);
      if (hit) hits.push(hit);
      return hits.length === limit;
    };
    for (const row of (many ? newest : ranked).iterate(match, ...kind) as Iterable<{ link: string; kind: FindKind; rank: number }>) {
      while (again.length && again.at(-1)!.rank <= row.rank) if (take(again.pop()!)) return hits;
      if (!moved.has(row.link) && take(row)) return hits;
    }
    while (again.length) if (take(again.pop()!)) break;
    return hits;
  };
  let hits = run(words.join(" AND "));
  if (!hits.length && words.length > 1) hits = run(words.join(" OR "));
  byShown.close();
  if (!kinds.length) return hits;
  // What still goes on first, then the newest.
  const listed = kinds
    .flatMap((each) => listCareerNodes({ kind: each, current: true }, { db }))
    .filter((row) => !factHidden(gate.states(), row.id))
    .map((row) => gate.facts().node(row))
    .sort((a, b) => Number(b.end === "ongoing") - Number(a.end === "ongoing") || (b.validFrom ?? "").localeCompare(a.validFrom ?? "") || a.id - b.id)
    .slice(0, limit);
  const facts = listed.map((row) => readHit(db, `sosia:fact/${row.id}`, "fact", gate)).filter((hit) => hit !== null);
  const seen = new Set(facts.map((hit) => hit.link));
  return [...facts, ...hits.filter((hit) => !seen.has(hit.link))].slice(0, limit);
}

/** The question itself is wrong. Its message is about what was asked only, so whoever asked may read it. */
export class QuestionError extends Error {}

const LINK = /^sosia:(fact|evidence|recording|document)\/(\d+)(?:#(turn|t|line|slide)=(\d+))?$/;

/**
 * The full record behind a link. A recording opens at the turn (or second),
 * and a document at the line (or slide, for presentations), with the two around
 * it on each side, each with its own link.
 */
export function open(db: DatabaseSync, link: string) {
  const commit = COMMIT.exec(link.trim());
  if (commit) {
    const row = db.prepare("SELECT id FROM documents WHERE hash = ?").get(commitKey(commit[1]!)) as { id: number } | undefined;
    if (!row) return null;
    const opened = openDocument(db, link, Number(row.id), commit[2] === undefined ? 1 : Number(commit[2]), `sosia:commit/${commit[1]}`);
    return opened && { ...opened, kind: "commit" as const };
  }
  const match = LINK.exec(link.trim());
  const units: Record<string, ReadonlyArray<string | undefined>> = { fact: [undefined], evidence: [undefined], recording: [undefined, "turn", "t"], document: [undefined, "line", "slide"] };
  if (!match || !units[match[1]!]!.includes(match[3])) throw new QuestionError(`Not a twin link: ${link}`);
  const [, kind, rawId, unit, place] = match;
  const id = Number(rawId);
  if (kind === "document") return openDocument(db, link, id, place === undefined ? 1 : Number(place), `sosia:document/${id}`, unit === "slide" ? "slide" : "line");
  if (kind === "fact") {
    let targetId = id;
    let joinedFrom: string | undefined;
    let joinedFromTrail: string[] | undefined;
    let detail = getCareerNodeDetail(id, { db });
    if (!detail) return null;
    if (detail.node.invalidatedAt !== null) {
      const resolved = joinedTrail(db, id);
      if (resolved !== null) {
        const keptDetail = getCareerNodeDetail(resolved.target, { db });
        if (keptDetail) {
          targetId = resolved.target;
          detail = keptDetail;
          joinedFrom = link;
          joinedFromTrail = resolved.trail.map((nodeId) => `sosia:fact/${nodeId}`);
        }
      }
    }
    const resolvedLink = `sosia:fact/${targetId}`;
    // Identity is internal to the graph: a key can have a certificate's number in it, an employer's name, or the number freeKey gives beside a held fact.
    // Held evidence stays out of the fact too, wherever it hangs: on the fact, a version or an edge.
    const source = sourceHolds(db), holds = evidenceHolds(db, source);
    // As the owner sees them. A door that passes this on leaves out what only waits, by its state.
    const states = statesFor(db, source), shows = edgesShown(db, "owner", undefined, states);
    const nodeState = states({ nodeId: detail.node.id });
    if (factHidden(states, detail.node.id)) return null;
    const facts = factsShown(db, { evHolds: holds }), { key: _key, ...node } = facts.node(detail.node);
    const fact = {
      ...detail,
      node: detail.node.kind === "certification" ? { ...node, attributes: { issuer: typeof node.attributes.issuer === "string" ? node.attributes.issuer : null } } : { ...node, attributes: attributesShown(db, node.name, node.attributes, states, source) },
      freshness: facts.touched(targetId) ? computeFreshness(node) : detail.freshness,
      certificates: linkedCertificates(db, targetId),
      evidence: shown(db, detail.evidence, holds),
      facets: facetsShown(db, targetId, detail.facets, source),
      versions: versionsShown(db, detail.versions, holds).map((version) => ({ ...facts.version(version), evidence: shown(db, version.evidence, holds) })),
      edges: detail.edges.filter((edge) => shows(edge.id)).map((edge) => {
        const state = states({ edgeId: edge.id }).state;
        const confirmationState: ConfirmationState = state === "yes" ? "owner_confirmed" : edge.confirmationState === "owner_confirmed" ? "proposed" : edge.confirmationState;
        return { ...facts.edge(edge), confirmationState, state, other: { ...edge.other, withdrawn: Boolean(getCareerNode(edge.other.id, { db })?.invalidatedAt) }, evidence: shown(db, edge.evidence, holds) };
      }),
    };
    // The same answer prove() gives, so the window can say a disputed fact is disputed.
    const autoAccepted = nodeState.takenIn;
    return { link: resolvedLink, ...(joinedFrom ? { joinedFrom } : {}), ...(joinedFromTrail ? { joinedTrail: joinedFromTrail } : {}), visibility: "private" as const, withdrawn: detail.node.invalidatedAt !== null, answer: standing(db, detail.node).answer, ...(autoAccepted ? { autoAccepted: true as const } : {}), fact };
  }
  if (kind === "evidence") {
    const row = db.prepare("SELECT * FROM career_evidence WHERE id = ?").get(id) as { target: string; source: string; source_kind: CareerEvidence["sourceKind"] } | undefined;
    if (!row) return null;
    const held = evidenceHold(db, id);
    if (held) return { link, visibility: "private" as const, held, evidence: null };
    const gate = edgeEvidenceGate(db).check(id, row.target);
    if (!gate.allowed) return null;
    return { link, visibility: "private" as const, held: null, origin: originOf(db, { source: row.source, sourceKind: row.source_kind }), evidence: { ...row }, ...(gate.ownerOnly ? { ownerOnly: true as const } : {}), ...(gate.takenIn ? { takenIn: true as const } : {}) };
  }
  const recording = db.prepare(`SELECT id, title, occurred_at, metadata FROM episodes WHERE id = ? AND ${CHECKED_SQL}`).get(id) as { id: number; title: string; occurred_at: string; metadata: string } | undefined;
  if (!recording) return null;
  // Without a turn it opens to nothing, below.
  const held = recordingHold(db, id);
  // A held recording says that it exists, when, and why it waits. Its title alone can be the private part.
  if (held) return { link, visibility: "private" as const, date: recording.occurred_at, held };
  const base = { link, visibility: "private" as const, title: recording.title, date: recording.occurred_at, url: (JSON.parse(recording.metadata) as { url?: string }).url ?? null };
  const quiet = quietTurns(db, id);
  let seq = 0;
  if (unit === "turn") seq = Number(place);
  else if (unit === "t") seq = (db.prepare("SELECT max(seq) AS seq FROM passages WHERE recording_id = ? AND at_seconds <= ?").get(id, Number(place)) as { seq: number | null }).seq ?? 0;
  // The first turn that is there: an interview can begin with one the owner took back, or one about a held thing.
  else seq = Number((db.prepare("SELECT min(seq) AS seq FROM passages WHERE recording_id = ? AND seq NOT IN (SELECT value FROM json_each(?))").get(id, JSON.stringify([...quiet])) as { seq: number | null }).seq ?? 0);
  const turns = db.prepare(`${PASSAGE} WHERE p.recording_id = ? AND p.seq BETWEEN ? AND ? ORDER BY p.seq`).all(id, seq - 2, seq + 2) as unknown as PassageRow[];
  if (!turns.some((turn) => turn.seq === seq)) return null;
  if (quiet.has(seq)) return null;
  return { ...base, held: null, turns: turns.filter((turn) => !quiet.has(turn.seq)).map((turn) => ({ link: `sosia:recording/${id}#turn=${turn.seq}`, at: turn.at_seconds === null ? null : clock(turn.at_seconds), speaker: turn.speaker, owner: turn.own === 1, here: turn.seq === seq, text: turn.text })) };
}

/** A document the owner added, at one line or slide (1 is the first). A file without text opens with no lines, and says so. A commit's record opens the same way, under its own link. */
function openDocument(db: DatabaseSync, link: string, id: number, place: number, at = `sosia:document/${id}`, unit: "line" | "slide" = "line") {
  const row = db.prepare("SELECT id, hash, name, file, text, added_at, read_note FROM documents WHERE id = ?").get(id) as { id: number; hash: string; name: string; file: string | null; text: string; read_note: "pictures only" | null; added_at: string } | undefined;
  if (!row) return null;
  const held = documentHeld(db, id);
  if (held) return { link, visibility: "private" as const, date: row.added_at, held };
  const copyOf = documentCopyOf(db, row.hash);
  const url = documentPageUrl(db, row.hash);
  const base = { ...(copyOf ? { copyOf } : {}), ...(url ? { url } : {}), link, visibility: "private" as const, held: null, name: row.name, date: row.added_at, file: row.file !== null };
  if (!row.text.trim()) return unit === "line" && place === 1 ? { ...base, note: row.read_note ?? ("no text" as const), lineCount: 0, lines: [] } : null;
  const all = row.text.split("\n");
  const slides = slideNumbers(row.name, all);
  if (unit === "slide") {
    if (!slides || place < 1) return null;
    const start = slides.findIndex((s) => s === place);
    if (start < 0) return null;
    let end = start;
    while (end + 1 < slides.length && slides[end + 1] === place) end += 1;
    while (end > start && !all[end]!.trim()) end -= 1;
    const lines = [];
    for (let i = start; i <= end; i += 1) {
      lines.push({ link: `${at}#slide=${place}`, line: i + 1, slide: place, here: i === start, text: all[i]! });
    }
    return { ...base, note: null, slide: place, lineCount: all.length, lines };
  }
  const line = place;
  if (line < 1 || line > all.length) return null;
  const lines = [];
  for (let n = Math.max(1, line - 2); n <= Math.min(all.length, line + 2); n += 1) {
    const slide = slides ? slides[n - 1]! : undefined;
    lines.push({ link: slide ? `${at}#slide=${slide}` : `${at}#line=${n}`, line: n, ...(slide ? { slide } : {}), here: n === line, text: all[n - 1]! });
  }
  const slide = slides ? slides[line - 1]! : undefined;
  return { ...base, note: null, ...(slide ? { slide } : {}), lineCount: all.length, lines };
}

/** The most lines one read of a whole document gives. */
export const DOCUMENT_LINES_MAX = 20_000;
/** A whole document, line by line, for the owner to read and mark (ap-09). Null when there is no such document. */
export function readDocument(db: DatabaseSync, id: number) {
  const row = db.prepare("SELECT id, hash, name, file, text, added_at, read_note FROM documents WHERE id = ?").get(id) as { id: number; hash: string; name: string; file: string | null; text: string; read_note: "pictures only" | null; added_at: string } | undefined;
  if (!row) return null;
  const held = documentHeld(db, id);
  if (held) return { link: `sosia:document/${id}`, name: null, date: row.added_at, file: row.file !== null, held, note: null, lineCount: 0, lines: [] };
  const copyOf = documentCopyOf(db, row.hash);
  const url = documentPageUrl(db, row.hash);
  const all = row.text.trim() ? row.text.split("\n") : [];
  const slides = slideNumbers(row.name, all);
  const shown = all.slice(0, DOCUMENT_LINES_MAX);
  return {
    ...(copyOf ? { copyOf } : {}),
    ...(url ? { url } : {}),
    link: `sosia:document/${id}`,
    name: row.name,
    date: row.added_at,
    file: row.file !== null,
    note: all.length === 0 ? row.read_note ?? ("no text" as const) : null,
    lineCount: all.length,
    lines: shown.map((text, i) => {
      const slide = slides ? slides[i]! : undefined;
      return { link: slide ? `sosia:document/${id}#slide=${slide}` : `sosia:document/${id}#line=${i + 1}`, line: i + 1, ...(slide ? { slide } : {}), here: false, text };
    }),
  };
}

export type Level = "entry" | "intermediate" | "advanced" | "expert";
/** "rusty" says it faded, not how good it was, so it gives no level. */
const LEVELS: Record<FluencyTier, Level | null> = { exposure: "entry", working: "intermediate", proficient: "advanced", architect: "expert", rusty: null };

export type Proof = 0 | 1 | 2 | 3;
export const PROOF_MEANS: Record<Proof, string> = { 0: "only mentioned", 1: "on a profile or in a document", 2: "the owner said it", 3: "there is something to show" };
export const PROOF_OF: Record<CareerEvidence["sourceKind"], Proof> = { linkedin: 1, document: 1, answer: 2, owner: 2, site: 3, repo: 3, test: 3 };

const SKILL_KINDS = ["skill", "methodology", "concept"] as const;
/** The skill under this name, a current one before a withdrawn one. One hidden from the side never stands before one it may see. Follows active joins to the kept fact. */
function findSkill(db: DatabaseSync, name: string, side?: SideOf, states = statesFor(db)): { node: CareerNode; joinedFrom?: string; joinedTrail?: string[] } | null {
  const all = SKILL_KINDS.flatMap((kind) => listCareerNodes({ kind }, { db }).filter((node) => isKeyOf(node.key, careerNodeKey(kind, name)) && !factHidden(states, node.id)));
  const seen = side ? all.filter((node) => side(`sosia:fact/${node.id}`) !== "hidden") : all;
  const hits = seen.length ? seen : all;
  // Two of one name stand while same-name.ts asks whether they are one: the owner's yes speaks first.
  const current = hits.filter((node) => !node.invalidatedAt), live = current.find((node) => node.confirmationState === "owner_confirmed") ?? current[0];
  if (live) return { node: live };
  const first = hits[0];
  if (!first) return null;
  const resolved = joinedTrail(db, first.id);
  if (resolved !== null) {
    const kept = getCareerNode(resolved.target, { db });
    if (kept && !factHidden(states, kept.id)) {
      return {
        node: kept,
        joinedFrom: `sosia:fact/${first.id}`,
        joinedTrail: resolved.trail.map((nodeId) => `sosia:fact/${nodeId}`),
      };
    }
  }
  return { node: first };
}

type Answer = "proven" | "not proven yet" | "disputed" | "denied by the owner";
const answerOf = (s: { conflict: boolean; denied: boolean; proof: Proof; confirmed: boolean }): Answer =>
  s.conflict ? "disputed" : s.denied ? "denied by the owner" : s.proof >= 2 && s.confirmed ? "proven" : "not proven yet";

/** The level the owner said yes to; a later proposal does not move it. Without a yes on record it is the fact's own. */
const tierSaid = (node: CareerNode, yes: OwnerYes | null): FluencyTier | null => (yes ? (yes.fluencyTier as FluencyTier | null) : node.fluencyTier) ?? null;

/** The level on file for one fact, as prove() gives it, in the graph's words. A withdrawn fact, or none, has no level. */
export function tierOnFile(db: DatabaseSync, id: number | null): FluencyTier | null {
  const node = id === null ? null : getCareerNode(id, { db });
  if (!node || node.invalidatedAt) return null;
  return tierSaid(node, node.confirmationState === "owner_confirmed" ? ownerYes(db, node.id) : null);
}
export const levelOf = (tier: FluencyTier | null): Level | null => (tier ? LEVELS[tier] : null);

/** The levels that came from another fact the owner said is the same one (join-fill.ts), for facts whose yes names no level. Shown as not confirmed, and only to the owner. */
export function levelsNotConfirmed(db: DatabaseSync, ids: Iterable<number>): Map<number, Level> {
  const joined = levelsFromJoins(db), found = new Map<number, Level>();
  if (!joined.size) return found;
  const told = factsShown(db);
  const row = db.prepare("SELECT n.fluency_tier AS tier FROM career_nodes n JOIN owner_yes y ON y.node_id = n.id WHERE n.id = ? AND n.invalidated_at IS NULL AND n.confirmation_state = 'owner_confirmed' AND y.fluency_tier IS NULL");
  for (const id of ids) {
    const level = joined.has(id) ? levelOf(told.level(id, (row.get(id) as { tier: FluencyTier | null } | undefined)?.tier ?? null)) : null;
    if (level) found.set(id, level);
  }
  return found;
}

/** How far one current fact stands: its proof, the owner's yes and the level said yes to. Shared by prove() and src/connections.ts. */
function standingOf(db: DatabaseSync, node: CareerNode, loaded?: { certificates: LinkedCertificate[]; attached: CareerEvidence[]; all: CareerEvidence[]; yes: OwnerYes | null; aside: ReadonlySet<number>; told: FactsShown }) {
  const attached = loaded?.attached ?? listCareerEvidence({ nodeId: node.id }, { db });
  const all = loaded?.all ?? shown(db, attached);
  // What the owner chose against when two sources disagreed (src/record.ts): it still opens, and backs or denies nothing.
  const aside = loaded?.aside ?? setAside(db);
  const setAsideHere = all.filter((item) => aside.has(item.id));
  const standing = all.filter((item) => !aside.has(item.id));
  const confirmed = node.confirmationState === "owner_confirmed";
  const yes = confirmed ? (loaded ? loaded.yes : ownerYes(db, node.id)) : null;
  // Once the owner has said yes, only what was there at the yes, or what got a yes of its own, is proof.
  // A mirror copies the yes but not its date, so there only evidence with its own yes counts.
  const counts = (item: CareerEvidence): boolean => !confirmed || item.ownerConfirmed || (yes !== null && item.createdAt <= yes.saidAt);
  const denied = standing.filter((item) => item.stance === "denies");
  const backing = standing.filter(backsDirectly).sort((a, b) => PROOF_OF[b.sourceKind] - PROOF_OF[a.sourceKind]);
  const proving = backing.filter(counts);
  const certificates = loaded?.certificates ?? linkedCertificates(db, node.id);
  const proof = Math.max(proving.length ? PROOF_OF[proving[0]!.sourceKind] : 0, certificates.length ? 1 : 0);
  const conflict = denied.length > 0 && backing.length > 0;
  return { certificates, attached, all, confirmed, counts, denied, backing, setAside: setAsideHere, proof: proof as Proof, conflict, level: levelOf((loaded?.told ?? factsShown(db)).level(node.id, tierSaid(node, yes))) };
}

/** The ids of evidence set aside by the owner's yes, together with their copies. */
const setAside = (db: DatabaseSync): Set<number> => evidenceSetAside(db);

/** The four separate values of a current fact, never mixed into one number. Withdrawn facts stand for nothing. */
export type Standing = { answer: Answer | "withdrawn"; level: Level | null; proof: Proof; confirmed: boolean };
const WITHDRAWN: Standing = { answer: "withdrawn", level: null, proof: 0, confirmed: false };
const standingFrom = (s: ReturnType<typeof standingOf>): Standing => ({
  answer: answerOf({ conflict: s.conflict, denied: s.denied.length > 0, proof: s.proof, confirmed: s.confirmed }),
  level: s.level,
  proof: s.proof,
  confirmed: s.confirmed,
});
export function standing(db: DatabaseSync, node: CareerNode): Standing {
  return node.invalidatedAt ? WITHDRAWN : standingFrom(standingOf(db, node));
}

/** standing() for many facts at once: the evidence, what is held and the yeses are read once, not once per fact. */
export function standings(db: DatabaseSync, nodes: Iterable<CareerNode>, source?: Holds): Map<number, Standing> {
  const attached = new Map<string, CareerEvidence[]>();
  for (const item of listAllCareerEvidence({ db })) {
    const list = attached.get(item.target);
    if (list) list.push(item);
    else attached.set(item.target, [item]);
  }
  const holds = evidenceHolds(db, source);
  const yeses = new Map((db.prepare("SELECT node_id, said_at, fluency_tier FROM owner_yes").all() as Array<{ node_id: number; said_at: string; fluency_tier: string | null }>).map((row) => [row.node_id, { saidAt: row.said_at, fluencyTier: row.fluency_tier }]));
  const aside = setAside(db), told = factsShown(db, { evHolds: holds, aside });
  const result = new Map<number, Standing>();
  const list = [...nodes];
  const certificates = linkedCertificatesFor(db, list.map(node => node.id));
  for (const node of list) {
    if (node.invalidatedAt) {
      result.set(node.id, WITHDRAWN);
      continue;
    }
    const own = attached.get(`node:${node.id}`) ?? [];
    result.set(node.id, standingFrom(standingOf(db, node, { certificates: certificates.get(node.id) ?? [], attached: own, all: own.filter((item) => holds(item) === null), yes: yeses.get(node.id) ?? null, aside, told })));
  }
  return result;
}

/**
 * Current facts without the owner's yes that the owner denied. The owner has
 * answered those with a no, so they wait for no yes (PANT-4037): Record says
 * "Denied by you", and Waiting and Home's count leave them out.
 */
export function deniedFacts(db: DatabaseSync): Set<number> {
  const open = listCareerNodes({}, { db }).filter((node) => !node.invalidatedAt && node.confirmationState !== "owner_confirmed");
  return new Set([...standings(db, open)].filter(([, stands]) => stands.answer === "denied by the owner").map(([id]) => id));
}

/**
 * What the twin can prove about one skill. Level, proof, freshness and
 * confirmation are separate answers and are never mixed into one number.
 * A skill that is not on file is "unknown", which never means "no". The
 * wording is left to the caller (the chat's is NOT_ON_FILE in model/for-model.ts).
 */
export function prove(db: DatabaseSync, name: string, side?: SideOf) {
  const states = statesFor(db);
  const found = findSkill(db, name, side, states);
  const proven = proveNode(db, name, found?.node ?? null, { states });
  const level = found && proven.answer !== "unknown" ? levelsNotConfirmed(db, [found.node.id]).get(found.node.id) : undefined;
  const res = level ? { ...proven, levelNotConfirmed: level } : proven;
  return found?.joinedFrom && res.answer !== "unknown"
    ? { ...res, joinedFrom: found.joinedFrom, ...(found.joinedTrail ? { joinedTrail: found.joinedTrail } : {}) }
    : res;
}

/** The same proof for an already-resolved identity, so a rename never changes an export link. */
/** `mentions: false` leaves out the search through recordings, for a caller that reads many skills and shows none. */
export function proveNode(db: DatabaseSync, name: string, node: CareerNode | null, opts: { mentions?: boolean; states?: ReturnType<typeof statesFor> } = {}) {
  const mentions = opts.mentions === false ? [] : find(db, name, { kind: "recording", limit: 5 });
  if (!node || factHidden(opts.states ?? statesFor(db), node.id)) return { skill: name, answer: "unknown" as const, mentions };
  // A withdrawn fact backs nothing: it is no longer believed, so it is not known either way.
  if (node.invalidatedAt) return { skill: node.name, link: `sosia:fact/${node.id}`, answer: "withdrawn" as const, level: null, proof: 0 as Proof, proofMeans: PROOF_MEANS[0], confirmed: false, evidence: [], mentions };
  const { certificates, attached, all, confirmed, counts, denied, backing, setAside: chosenAgainst, proof, conflict, level } = standingOf(db, node);
  return {
    skill: node.name,
    link: `sosia:fact/${node.id}`,
    // Two sources that disagree back nothing until the owner settles it.
    answer: answerOf({ conflict, denied: denied.length > 0, proof, confirmed }),
    level,
    proof,
    proofMeans: PROOF_MEANS[proof],
    fresh: computeFreshness(factsShown(db).node(node)),
    confirmed,
    certificates,
    evidence: [...[
      ...[...backing, ...denied].map((item) => ({ item, counts: counts(item), setAside: false })),
      ...chosenAgainst.map((item) => ({ item, counts: false, setAside: true })),
    ].map(({ item, counts, setAside }) => ({ link: `sosia:evidence/${item.id}`, from: item.sourceKind, origin: originOf(db, item), says: clip(item.passage, 200), stance: item.stance, counts, setAside })),
      ...certificates.map(certificate => ({ link: certificate.link, from: "document" as const, origin: { from: "certificate" }, says: certificateWords(certificate), stance: "affirms" as const, counts: true, setAside: false })),
    ],
    /** Pieces kept out until the owner lets them in. Only the number is given. */
    held: attached.length - all.length,
    mentions,
  };
}

/** A text as padded words, so a name only matches whole words: " c++ and node.js ". */
const asWords = (text: string): string => ` ${keyTokens(foldText(text.replace(/-/g, " "))).join(" ")} `;

/**
 * The owner's skills a text names (a job listing, a question), each with what
 * prove() says about it, without its mentions. It answers about the text it is
 * given and lists nothing else: a skill shows only when the text already has
 * its whole name. Names shorter than 3 characters ("Go", "R") would match
 * ordinary words and are left out; prove() still answers them by name.
 * What the owner marked outside work is left out, unless they let it into a
 * side about work. GigRadar asks this once Sosia owns the records (so-25).
 */
export function named(db: DatabaseSync, text: string) {
  const haystack = asWords(text);
  const names = new Map<string, CareerNode>();
  const outside = factsHiddenFromWork(db);
  const states = statesFor(db);
  for (const kind of SKILL_KINDS) {
    for (const node of listCareerNodes({ kind }, { db })) {
      const key = asWords(node.name);
      if (!node.invalidatedAt && !outside.has(node.id) && !factHidden(states, node.id) && node.name.trim().length >= 3 && key.trim() && haystack.includes(key) && !names.has(key)) names.set(key, node);
    }
  }
  return [...names.values()].map((node) => {
    const { mentions: _mentions, ...answer } = proveNode(db, node.name, node, { states });
    return answer;
  });
}

/** Kinds a listing names as what it asks for. Work (employers, roles, projects) is what the owner did, not what a listing asks for. */
const ASKED_KINDS: readonly CareerNodeKind[] = [...SKILL_KINDS, "domain", "deployment"];
const WORK_KINDS: readonly CareerNodeKind[] = ["employer", "role", "project"];
/** How much of one piece of evidence goes out: enough for a resume's sentences, never a whole document. */
const RESUME_PASSAGE = 2000;

/**
 * The facts behind a resume for one text (a job listing). Like named(), it
 * answers about the text it is given and is not a list of the twin: it gives
 * - `requirements`: each skill, method, concept, domain or deployment whose
 *   whole name the text has, with its answer as prove() would give it;
 * - `facts`: those, the work linked to them (or whose evidence names them),
 *   the employer of that work and the roles held there, and the skills,
 *   outcomes and deployments of that work. Each comes with its dates,
 *   versions, URL and the evidence that backs it directly, held and set-aside
 *   evidence left out;
 * - `edges`: the links between those facts.
 * Withdrawn facts, and facts the owner denied or that stand disputed, are
 * left out: they back nothing. So is what the owner marked outside work and
 * let into no side about work. Cross-knowledge is not carried. GigRadar's
 * tailored resume asks this once Sosia owns the records (so-25, PANT-4258).
 */
export function resumeFacts(db: DatabaseSync, text: string) {
  const haystack = asWords(text);
  const outside = factsHiddenFromWork(db);
  const source = sourceHolds(db), states = statesFor(db, source);
  const current = listCareerNodes({}, { db }).filter((node) => !node.invalidatedAt && !outside.has(node.id) && !factHidden(states, node.id));
  const stand = standings(db, current, source);
  const usable = current.filter((node) => {
    const answer = stand.get(node.id)?.answer;
    return answer !== "denied by the owner" && answer !== "disputed";
  });
  const byId = new Map(usable.map((node) => [node.id, node]));
  const shows = edgesShown(db, "resume", undefined, states);
  // A taken-in edge never adds a job to work or reads as the owner's word; a GigRadar edge keeps today's treatment (rt-53).
  const edges = listCareerEdges({}, { db }).filter((edge) => !edge.invalidatedAt && !RATIONALE_RELATIONS.includes(edge.relation) && byId.has(edge.fromId) && byId.has(edge.toId) && shows(edge.id) && states({ edgeId: edge.id }).state !== "taken_in");
  const aside = setAside(db);
  const holds = evidenceHolds(db, source);
  const evidence = new Map(usable.map((node) => [node.id, shown(db, listCareerEvidence({ nodeId: node.id }, { db }), holds).filter((item) => backsDirectly(item) && !aside.has(item.id))]));

  const asked = usable.filter((node) => ASKED_KINDS.includes(node.kind) && node.name.trim().length >= 3 && asWords(node.name).trim() && haystack.includes(asWords(node.name)));
  const askedIds = new Set(asked.map(({ id }) => id));
  const askedNames = asked.map(({ name }) => asWords(name));
  const linked = (id: number, to: ReadonlySet<number>) => edges.some((edge) => (edge.fromId === id && to.has(edge.toId)) || (edge.toId === id && to.has(edge.fromId)));
  const work = new Set(
    usable
      .filter((node) => WORK_KINDS.includes(node.kind))
      .filter((node) => linked(node.id, askedIds) || evidence.get(node.id)!.some((item) => askedNames.some((name) => asWords(item.passage).includes(name))))
      .map(({ id }) => id),
  );
  // The employer a role or project was at, then every role held there.
  for (const edge of edges) if (work.has(edge.fromId) && (edge.relation === "role_at" || edge.relation === "part_of") && byId.get(edge.toId)?.kind === "employer") work.add(edge.toId);
  for (const edge of edges) if (edge.relation === "role_at" && work.has(edge.toId)) work.add(edge.fromId);
  const facts = new Set([...askedIds, ...work]);
  for (const node of asked) for (const certificate of linkedCertificates(db, node.id)) {
    const id = Number(certificate.link.split("/")[1]);
    if (byId.has(id)) facts.add(id);
  }
  for (const edge of edges) {
    if (!work.has(edge.fromId)) continue;
    const to = byId.get(edge.toId)!;
    if ((edge.relation === "uses_skill" && to.kind === "skill") || (edge.relation === "achieved" && to.kind === "outcome") || (edge.relation === "deployed_as" && to.kind === "deployment")) facts.add(to.id);
  }

  const plain = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null), told = factsShown(db, { evHolds: holds, aside });
  return {
    requirements: asked.map((node) => {
      if (SKILL_KINDS.includes(node.kind as (typeof SKILL_KINDS)[number])) {
        const { mentions: _mentions, evidence: _evidence, ...answer } = proveNode(db, node.name, node);
        return { ...answer, kind: node.kind };
      }
      return { skill: node.name, link: `sosia:fact/${node.id}`, kind: node.kind, ...stand.get(node.id)! };
    }),
    facts: usable
      .filter(({ id }) => facts.has(id))
      .map((node) => told.node(node))
      .map((node) => ({
        link: `sosia:fact/${node.id}`,
        kind: node.kind,
        name: node.name,
        ...(node.kind === "certification" ? { issuer: plain(node.attributes.issuer), validFrom: node.validFrom, validTo: node.validTo } : {}),
        start: plain(node.attributes.start),
        end: plain(node.attributes.end),
        url: plain(node.attributes.url),
        versions: node.kind === "skill" ? versionsShown(db, listSkillVersions(node.id, { db }).map((version) => ({ ...version, evidence: listCareerEvidence({ versionId: version.id }, { db }) })), holds).map((version) => told.version(version)).map(({ version, start, end }) => ({ version, start, end })) : [],
        evidence: evidence.get(node.id)!.map((item) => ({
          link: `sosia:evidence/${item.id}`,
          from: item.sourceKind,
          answer: item.source.startsWith("answer:"),
          stance: item.stance,
          ownerConfirmed: item.ownerConfirmed,
          says: clip(item.passage, RESUME_PASSAGE),
        })),
      })),
    edges: edges
      .filter((edge) => facts.has(edge.fromId) && facts.has(edge.toId))
      .map((edge) => ({ from: `sosia:fact/${edge.fromId}`, to: `sosia:fact/${edge.toId}`, relation: edge.relation })),
  };
}

/** How many current skills have a level that is not shown: for the window, so that it does not call them skills without one. */
export function levelsNotShown(db: DatabaseSync, states = statesFor(db)): number {
  const told = factsShown(db);
  if (!told.some()) return 0;
  const have = skillsWithLevel(db, states);
  return listCareerNodes({ kind: "skill", current: true }, { db }).filter(({ id }) => told.touched(id) && !have.has(id) && !factHidden(states, id) && told.hides(id).levelNotShown).length;
}

/** The current skills with a level that stands, as prove() gives it: a level only proposed since the owner's yes is not one. */
export function skillsWithLevel(db: DatabaseSync, states = statesFor(db)): Set<number> {
  const rows = db.prepare(`SELECT n.id, CASE WHEN n.confirmation_state = 'owner_confirmed' AND y.node_id IS NOT NULL THEN y.fluency_tier ELSE n.fluency_tier END AS tier
    FROM career_nodes n LEFT JOIN owner_yes y ON y.node_id = n.id WHERE n.kind = 'skill' AND n.invalidated_at IS NULL`).all() as Array<{ id: number; tier: FluencyTier | null }>;
  const told = factsShown(db);
  return new Set(rows.filter((row) => levelOf(told.level(Number(row.id), row.tier)) !== null && !factHidden(states, Number(row.id))).map((row) => Number(row.id)));
}

/** What is in the twin and what is missing from it. */
export function status(db: DatabaseSync) {
  const count = (sql: string): number => Number((db.prepare(sql).get() as { n: number }).n);
  const holds = sourceHolds(db), states = statesFor(db, holds);
  const visibleNodes = (db.prepare("SELECT id, kind, confirmation_state AS state FROM career_nodes WHERE invalidated_at IS NULL").all() as Array<{ id: number; kind: string; state: string }>)
    .filter((row) => !factHidden(states, Number(row.id)));
  return {
    skills: visibleNodes.filter((row) => row.kind === "skill").length,
    skillsWithLevel: skillsWithLevel(db, states).size,
    facts: visibleNodes.length,
    factsConfirmed: visibleNodes.filter((row) => row.state === "owner_confirmed").length,
    /** Current facts the owner denied: answered, so they wait for no yes. */
    factsDenied: deniedFacts(db).size,
    evidence: count("SELECT count(*) AS n FROM career_evidence"),
    ownPassages: count("SELECT count(*) AS n FROM find_index WHERE kind = 'recording'"),
    heldEvidence: heldEvidence(db).size,
    held: Object.fromEntries((db.prepare("SELECT reason, count(*) AS n FROM held_recordings GROUP BY reason").all() as Array<{ reason: string; n: number }>).map((row) => [row.reason, row.n])),
    mode: (db.prepare("SELECT value FROM twin_meta WHERE key = 'mode'").get() as { value: string }).value,
    importedAt: (db.prepare("SELECT value FROM twin_meta WHERE key = 'imported_at'").get() as { value: string } | undefined)?.value ?? null,
  };
}

/** status() from one side: only what that side sees is counted. What is held is in no side, so only the owner hears of it. */
export function statusWithin(db: DatabaseSync, side: SideOf): ReturnType<typeof status> {
  const holds = sourceHolds(db), states = statesFor(db, holds);
  const here = (kind: string, rows: Iterable<unknown>): number[] => [...(rows as Iterable<{ id: number }>)].map((row) => Number(row.id)).filter((id) => side(`sosia:${kind}/${id}`) === "here");
  const facts = new Set(here("fact", db.prepare("SELECT id FROM career_nodes WHERE invalidated_at IS NULL").iterate()).filter((id) => !factHidden(states, id)));
  const nodes = (db.prepare("SELECT id, kind, confirmation_state AS state FROM career_nodes WHERE invalidated_at IS NULL").all() as Array<{ id: number; kind: string; state: string }>).filter((row) => facts.has(Number(row.id)));
  const skills = nodes.filter((row) => row.kind === "skill"), levels = skillsWithLevel(db, states), held = heldEvidence(db);
  return {
    ...status(db),
    skills: skills.length,
    skillsWithLevel: skills.filter((row) => levels.has(Number(row.id))).length,
    facts: nodes.length,
    factsConfirmed: nodes.filter((row) => row.state === "owner_confirmed").length,
    factsDenied: [...deniedFacts(db)].filter((id) => facts.has(id)).length,
    evidence: here("evidence", db.prepare("SELECT id FROM career_evidence").iterate()).filter((id) => !held.has(id)).length,
    ownPassages: (db.prepare("SELECT link FROM find_index WHERE kind = 'recording'").all() as Array<{ link: string }>).filter((row) => side(row.link) === "here").length,
    heldEvidence: 0,
    held: {},
  };
}

/** The most transfers one bears() answer gives, the strongest first: an answer, not a list. */
export const BEARS_AT_MOST = 5;
/** What a listing asks for by name: a skill, a domain or a way of deploying. Projects, employers and roles are what the owner did. */
const BEARS_ON_KINDS = [...SKILL_KINDS, "domain", "deployment"] as const;

/**
 * What in the twin bears on one skill or domain the owner has no direct fact
 * for: the transferable experience (`cross_knowledge` and `transfers_to`
 * edges) that leads into it, each with the owner's reason it transfers and a
 * link to the fact it comes from. It answers about the one name it is given,
 * by its whole key as prove() does, and gives at most BEARS_AT_MOST, those
 * with the owner's yes first. A transfer is never direct experience: the
 * caller frames it as related work. An edge that is held, that only waits, or
 * that has an end the owner marked outside work is left out and not counted:
 * `held` is 0, and stays for the programs that read it. Nothing bears is
 * "unknown", never "no".
 * GigRadar asks it for a draft's requirements (PANT-4259).
 */
export function bears(db: DatabaseSync, name: string) {
  const outside = factsHiddenFromWork(db);
  const held = 0, source = sourceHolds(db), states = statesFor(db, source), shows = edgesShown(db, "program", undefined, states), holds = evidenceHolds(db, source), told = factsShown(db, { evHolds: holds });
  const targets = BEARS_ON_KINDS.flatMap((kind) => listCareerNodes({ kind, current: true }, { db }).filter((node) => isKeyOf(node.key, careerNodeKey(kind, name)) && !outside.has(node.id) && !factHidden(states, node.id)));
  const transfers: Array<{ from: string; fromKind: CareerNode["kind"]; link: string; fromAnswer: Standing["answer"]; to: string; edge: number; relation: string; rationale: string; confirmed: boolean; takenIn?: true }> = [];
  for (const target of targets) {
    for (const edge of listCareerEdges({ nodeId: target.id, current: true }, { db })) {
      if (edge.toId !== target.id || !RATIONALE_RELATIONS.includes(edge.relation) || !edge.rationale || !shows(edge.id)) continue;
      const { rationale } = told.edge(edge), from = getCareerNode(edge.fromId, { db });
      // The reason is all a transfer says: one only a held paper gives is not told, and nothing bears without it.
      if (edge.rationale && !rationale) continue;
      if (!from || from.invalidatedAt || outside.has(from.id) || factHidden(states, from.id)) continue;
      const attached = listCareerEvidence({ edgeId: edge.id }, { db });
      const evidence = shown(db, attached, holds);
      // The owner's yes stands, but its reason came from what is held.
      if (attached.length && !evidence.length) continue;
      const edgeState = states({ edgeId: edge.id }).state;
      const confirmed = edgeState === "yes";
      const { answer } = standing(db, from);
      transfers.push({ from: from.name, fromKind: from.kind, link: `sosia:fact/${from.id}`, fromAnswer: answer, to: target.name, edge: edge.id, relation: edge.relation, rationale: clip(rationale ?? "", 400), confirmed, ...(edgeState === "taken_in" ? { takenIn: true as const } : {}) });
    }
  }
  const strength = (item: (typeof transfers)[number]) => (item.confirmed ? 2 : 0) + (item.fromAnswer === "proven" ? 1 : 0);
  transfers.sort((a, b) => strength(b) - strength(a) || a.from.localeCompare(b.from) || a.edge - b.edge);
  const skill = targets[0]?.name ?? name;
  if (!transfers.length) return { skill, answer: "unknown" as const, transfers: [], held };
  return { skill, answer: "transfers" as const, transfers: transfers.slice(0, BEARS_AT_MOST), held };
}
