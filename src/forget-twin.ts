// The part of forgetting (story so-16) that works inside one twin-shaped
// file: which documents and recordings a set of prints names, and everything
// that hangs on them, then taking it out. The import uses it to leave a
// forgotten source out, so this file imports nothing that opens the folder.
import { createHash } from "node:crypto";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { withoutWords } from "./facet-words.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { ASKER, INTERVIEW } from "./interview/kept.ts";
import type { Change } from "./record.ts";
import { parseTranscript, recordingPrint } from "./recordings.ts";
import { factIdentities, namedKey, saysTheSame } from "./suggestion-identity.ts";
import type { Tie } from "./ties.ts";

export const sha256 = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");
/** A kept file is named by the hash of its bytes. */
export const fileHash = (file: string | null | undefined): string | null => /^[0-9a-f]{64}/.exec(path.basename(file ?? ""))?.[0] ?? null;

export const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = ? AND type IN ('table', 'view')").get(table));
export const hasColumn = (db: DatabaseSync, table: string, column: string): boolean =>
  (db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>).some((c) => c.name === column);
export const pragma = (db: DatabaseSync, name: string): number => Number(Object.values(db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown>)[0]);

/** Words only, padded, so a quote matches whole words whatever the punctuation (as held.ts does). */
const squeeze = (text: string): string => ` ${keyTokens(foldText(text)).join(" ")} `;
/** A quote shorter than this says too little to tell where it came from. */
const QUOTE_MIN = 24;

export interface Plan {
  documents: Array<{ id: number; hash: string; file: string | null; text: string }>;
  episodes: Array<{ id: number; file: string | null; body: string }>;
  /** The source links, here: `sosia:document/<id>`, `sosia:recording/<id>`. */
  links: string[];
  /** What their programs call the recordings that go: `episode:<program>:<id>`. */
  episodeNames: ReadonlySet<string>;
  evidence: Set<number>;
  suggestions: number[];
  retainedSuggestions: Array<{
    id: number;
    sources: string;
    nodeId: number;
    seq?: number;
    employerEdges?: Array<{ id: number; was?: string | null }>;
    madeEmployer?: { id: number; added: number[] };
  }>;
  nodesGone: Array<{ id: number; name: string }>;
  weaker: Array<{ id: number; name: string }>;
  edgesGone: number[];
  versionsGone: number[];
}

export const startsWith = (value: string, link: string): boolean => value === link || value.startsWith(`${link}#`);

/** Whether a source is one of those that go, by its link or by the name its program gives a recording (`episode:<program>:<id>`). Every column that names a source asks this. */
const isGone = (p: Pick<Plan, "links" | "episodeNames">, source: string): boolean => p.episodeNames.has(source) || p.links.some((link) => startsWith(source, link));

/** Finds every document and recording known by one of the prints, and everything that hangs on them. Reads only. */
export function plan(db: DatabaseSync, prints: ReadonlySet<string>): Plan {
  const documents = hasTable(db, "documents")
    ? (db.prepare("SELECT id, hash, file, text FROM documents").all() as Array<{ id: number; hash: string; file: string | null; text: string }>).filter(
        (row) => prints.has(row.hash) || prints.has(sha256(row.text)) || prints.has(fileHash(row.file) ?? ""),
      )
    : [];
  const episodeCols = hasTable(db, "episodes") ? ["content_hash", "file_path"].filter((c) => hasColumn(db, "episodes", c)) : null;
  const episodes = episodeCols
    ? (db.prepare(`SELECT id, source, external_id, body${episodeCols.map((c) => `, ${c}`).join("")} FROM episodes`).all() as Array<{ id: number; source: string; external_id: string; body: string; content_hash?: string | null; file_path?: string | null }>).filter(
        (row) => prints.has(recordingPrint(row.source, row.external_id)) || prints.has(row.content_hash ?? "") || prints.has(fileHash(row.file_path) ?? ""),
      )
    : [];
  const links = [...documents.map((row) => `sosia:document/${row.id}`), ...episodes.map((row) => `sosia:recording/${row.id}`)];
  const result: Plan = {
    documents: documents.map((row) => ({ id: Number(row.id), hash: row.hash, file: row.file, text: row.text })),
    episodes: episodes.map((row) => ({ id: Number(row.id), file: row.file_path ?? null, body: row.body })),
    links,
    episodeNames: new Set(episodes.map((row) => `episode:${row.source}:${row.external_id}`)),
    evidence: new Set(),
    suggestions: [],
    retainedSuggestions: [],
    nodesGone: [],
    weaker: [],
    edgesGone: [],
    versionsGone: [],
  };
  if (!links.length || !hasTable(db, "career_evidence")) return result;

  // The words of the source, line by line and turn by turn, to find evidence that quotes it without naming it.
  // In an interview only the answers are its own words: a question can name what another source says.
  const turnsOf = (row: (typeof episodes)[number]): string[] => parseTranscript(row.body).filter((turn) => row.source !== INTERVIEW || turn.speaker !== ASKER).map((turn) => turn.text);
  const wholes = [...documents.map((row) => row.text), ...episodes.map((row) => turnsOf(row).join("\n"))].map(squeeze);
  const units = [...documents.flatMap((row) => row.text.split("\n")), ...episodes.flatMap(turnsOf)]
    .map(squeeze)
    .filter((unit) => unit.length >= QUOTE_MIN);
  const quotes = (passage: string): boolean => {
    const said = squeeze(passage);
    return units.some((unit) => said.includes(unit)) || (said.length >= QUOTE_MIN && wholes.some((whole) => whole.includes(said)));
  };

  if (hasTable(db, "suggestions")) {
    const sourceColumn = hasColumn(db, "suggestions", "sources") ? "sources" : "'[]' AS sources";
    for (const row of db.prepare(`SELECT id, state, from_source, undo, ${sourceColumn} FROM suggestions`).all() as Array<{id:number;state:string;from_source:string;undo:string|null;sources:string}>) {
      const sources=JSON.parse(row.sources) as Array<{source:string;change?:unknown}>;
      const gone=(source:string)=>isGone(result,source);
      if(!gone(row.from_source) && !sources.some(s=>gone(s.source))) continue;
      const left=sources.filter(s=>!gone(s.source));
      const undo=row.undo ? JSON.parse(row.undo) : null;
      if (row.state === "yes" && left.length && left.every((s) => s.change) && undo?.nodeId) {
        const employerEdges = Array.isArray(undo.employerEdges)
          ? (undo.employerEdges as Array<{ id?: unknown; was?: string | null }>)
              .filter((e): e is { id: number; was?: string | null } => Boolean(e) && typeof e.id === "number")
              .map((e) => ({ id: e.id, ...(e.was !== undefined ? { was: e.was } : {}) }))
          : undefined;
        const madeEmployer =
          undo.madeEmployer && typeof undo.madeEmployer === "object" && typeof undo.madeEmployer.id === "number"
            ? { id: undo.madeEmployer.id as number, added: [] as number[] }
            : undefined;
        result.retainedSuggestions.push({
          id: Number(row.id),
          sources: JSON.stringify(left),
          nodeId: undo.nodeId,
          seq: undo.seq,
          ...(employerEdges?.length ? { employerEdges } : {}),
          ...(madeEmployer ? { madeEmployer } : {}),
        });
      } else result.suggestions.push(Number(row.id));
    }
  }
  const ownerEvidence = new Set(result.suggestions.map((id) => `sosia:suggestion/${id}`));
  const rows = db.prepare("SELECT id, target, source, passage FROM career_evidence").all() as Array<{ id: number; target: string; source: string; passage: string }>;
  const targets = new Set<string>();
  // Evidence that waits because it quotes the source goes with it, also when its own words are too few to tell.
  const quoting = new Set(hasTable(db, "held_evidence") && hasColumn(db, "held_evidence", "source")
    ? (db.prepare("SELECT evidence_id, source FROM held_evidence WHERE source IS NOT NULL").all() as Array<{ evidence_id: number; source: string }>).filter((row) => isGone(result, row.source)).map((row) => row.evidence_id)
    : []);
  for (const row of rows) {
    if (quoting.has(row.id) || isGone(result, row.source) || ownerEvidence.has(row.source) || quotes(row.passage)) {
      result.evidence.add(Number(row.id));
      targets.add(row.target);
    }
  }
  // A yes said to a fact itself (PANT-4410) covered the fact as it stood: when any of its evidence goes, that yes goes too.
  const yesToo = (): void => {
    for (const row of rows) if (targets.has(row.target) && row.target.startsWith("node:") && row.source === `sosia:fact/${row.target.slice("node:".length)}`) result.evidence.add(Number(row.id));
  };
  // The copies of evidence that goes, go too: without its original nobody could tell who may see one. True when any went.
  const copies = hasTable(db, "piece_copy") ? (db.prepare("SELECT c.copy_id AS id, c.original_id AS original, e.target FROM piece_copy c JOIN career_evidence e ON e.id = c.copy_id").all() as Array<{ id: number; original: number; target: string }>) : [];
  const copiesToo = (): boolean => {
    const going = copies.filter((copy) => result.evidence.has(copy.original) && !result.evidence.has(copy.id));
    for (const copy of going) {
      result.evidence.add(copy.id);
      targets.add(copy.target);
    }
    return going.length > 0;
  };
  const left = (target: string): number => rows.filter((row) => row.target === target && !result.evidence.has(Number(row.id))).length;
  const nodeName = (id: number): string | null => (db.prepare("SELECT name FROM career_nodes WHERE id = ?").get(id) as { name: string } | undefined)?.name ?? null;
  const edges = new Set<number>();
  const versions = new Set<number>();
  // Again only when a link that went had copies elsewhere.
  do {
    do yesToo(); while (copiesToo());
    result.nodesGone = [];
    result.weaker = [];
    for (const target of targets) {
      const [what, raw] = target.split(":") as [string, string];
      const id = Number(raw);
      const empty = left(target) === 0;
      if (what === "node") {
        const name = nodeName(id);
        if (name === null) continue;
        if (empty) result.nodesGone.push({ id, name });
        else result.weaker.push({ id, name });
      } else if (what === "edge" && empty) edges.add(id);
      else if (what === "version" && empty) versions.add(id);
    }
    // A fact that goes takes its links and versions with it, and what proved them.
    for (const node of result.nodesGone) {
      if (hasTable(db, "career_edges")) for (const row of db.prepare("SELECT id FROM career_edges WHERE from_id = ? OR to_id = ?").all(node.id, node.id) as Array<{ id: number }>) edges.add(Number(row.id));
      if (hasTable(db, "career_skill_versions")) for (const row of db.prepare("SELECT id FROM career_skill_versions WHERE skill_id = ?").all(node.id) as Array<{ id: number }>) versions.add(Number(row.id));
    }
    for (const row of rows) {
      const [what, raw] = row.target.split(":") as [string, string];
      if ((what === "edge" && edges.has(Number(raw))) || (what === "version" && versions.has(Number(raw)))) result.evidence.add(Number(row.id));
    }
  } while (copiesToo());
  result.edgesGone = [...edges];
  result.versionsGone = [...versions];
  const goneNodeIds = new Set(result.nodesGone.map((node) => node.id));
  for (const retained of result.retainedSuggestions) {
    if (retained.employerEdges) {
      retained.employerEdges = retained.employerEdges.filter((edge) => !edges.has(edge.id));
      if (!retained.employerEdges.length) delete retained.employerEdges;
    }
    if (retained.madeEmployer && goneNodeIds.has(retained.madeEmployer.id)) {
      delete retained.madeEmployer;
    }
  }
  return result;
}

/** The links a plan takes out of the index and out of anything that points at them. */
export function goneLinks(p: Plan): string[] {
  return [...p.links, ...[...p.evidence].map((id) => `sosia:evidence/${id}`), ...p.nodesGone.map((node) => `sosia:fact/${node.id}`), ...p.edgesGone.map((id) => `sosia:edge/${id}`), ...p.suggestions.map((id) => `sosia:suggestion/${id}`)];
}

/** A fact that stays, with nothing of the owner's left behind it, is no longer confirmed: the yes goes with its source. True before the plan is applied and after. */
export function losesYes(db: DatabaseSync, p: Plan): Plan["weaker"] {
  if (!p.weaker.length) return [];
  const ownerKind = hasColumn(db, "career_evidence", "owner_confirmed") ? "owner_confirmed = 1 OR source_kind = 'owner'" : "source_kind = 'owner'";
  const own = db.prepare(`SELECT id FROM career_evidence WHERE target = ? AND (${ownerKind})`);
  return p.weaker.filter((node) => (own.all(`node:${node.id}`) as Array<{ id: number }>).every((row) => p.evidence.has(Number(row.id))));
}

/**
 * What the owner undid is remembered by what its suggestions say. For each one that goes: all that stay, still wait
 * and say the same, which take over from it. All and not one, since a tie without a start says the same as several.
 */
function heirsOf(db: DatabaseSync, undone: ReadonlySet<number>, going: readonly number[]): Map<number, number[]> {
  const heirs = new Map<number, number[]>();
  if (!undone.size) return heirs;
  const facts = factIdentities(db);
  const name = (change: Change | Tie): string => namedKey(change, facts);
  const byName = new Map<string, Array<{ id: number; change: Change | Tie }>>();
  for (const row of db.prepare("SELECT id, what FROM suggestions WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id").all(JSON.stringify([...undone])) as Array<{ id: number; what: string }>) {
    const change = JSON.parse(row.what) as Change | Tie;
    byName.set(name(change), [...(byName.get(name(change)) ?? []), { id: row.id, change }]);
  }
  for (const row of db.prepare("SELECT id, what FROM suggestions WHERE state = 'waiting' AND id NOT IN (SELECT value FROM json_each(?)) ORDER BY id").all(JSON.stringify(going)) as Array<{ id: number; what: string }>) {
    const change = JSON.parse(row.what) as Change | Tie;
    // The name first: a twin has tens of thousands of these, and the whole comparison costs more.
    for (const one of byName.get(name(change)) ?? []) if (saysTheSame(one.change, change, facts)) heirs.set(one.id, [...(heirs.get(one.id) ?? []), row.id]);
  }
  return heirs;
}

/** What the owner undid (rt-40b) and the lines of the log they undid go on to what says the same; the rows of what goes, go. */
function forgetUndone(db: DatabaseSync, p: Plan): void {
  const going = JSON.stringify(p.suggestions), IN = "IN (SELECT value FROM json_each(?))";
  const lines = hasTable(db, "auto_accepts") ? (db.prepare(`SELECT l.accept_id AS line, l.suggestion_id AS id FROM auto_accept_suggestions l JOIN auto_accepts a ON a.id = l.accept_id WHERE l.suggestion_id ${IN} AND a.state = 'undone'`).all(going) as Array<{ line: number; id: number }>) : [];
  const rows = hasTable(db, "undone") ? (db.prepare(`SELECT suggestion_id AS id, print, press, "by", undone_at FROM undone WHERE suggestion_id ${IN} ORDER BY suggestion_id, print`).all(going) as Array<{ id: number; print: string; press: string; by: string; undone_at: string }>) : [];
  const heirs = heirsOf(db, new Set([...lines, ...rows].map((row) => row.id)), p.suggestions);
  for (const { line, id } of lines) for (const heir of heirs.get(id) ?? []) db.prepare("INSERT OR IGNORE INTO auto_accept_suggestions (accept_id, suggestion_id) VALUES (?, ?)").run(line, heir);
  // One heir can take over several, each with its own press. The same line undone by itself keeps the press it has.
  for (const row of rows) for (const heir of heirs.get(row.id) ?? []) db.prepare('INSERT OR IGNORE INTO undone (suggestion_id, print, press, "by", undone_at) VALUES (?, ?, ?, ?, ?)').run(heir, row.print, row.press, row.by, row.undone_at);
  if (rows.length) db.prepare(`DELETE FROM undone WHERE suggestion_id ${IN}`).run(going);
}

/** The owner's answers (rt-40b). One goes with what it is about, with what it chose, and with the last suggestion it was asked of. */
function forgetAnswers(db: DatabaseSync, p: Plan): void {
  if (!hasTable(db, "question_answers")) return;
  const gone = new Set([...p.nodesGone.map((node) => `node:${node.id}`), ...p.edgesGone.map((id) => `edge:${id}`), ...p.suggestions.map((id) => `s${id}`)]);
  const going = new Set(p.suggestions), rewritten = new Set(p.retainedSuggestions.map((row) => row.id));
  for (const row of db.prepare("SELECT question, about, answer, suggestion_ids FROM question_answers").all() as Array<{ question: string; about: string | null; answer: string | null; suggestion_ids: string }>) {
    const ids = JSON.parse(row.suggestion_ids) as number[], left = ids.filter((id) => !going.has(id));
    if (gone.has(row.about ?? "") || gone.has(row.answer ?? "") || (ids.length && !left.length)) db.prepare("DELETE FROM question_answers WHERE question = ?").run(row.question);
    // What it would put back may be words of what is forgotten.
    else if (left.length < ids.length || ids.some((id) => rewritten.has(id))) db.prepare("UPDATE question_answers SET suggestion_ids = ?, undo = NULL WHERE question = ?").run(JSON.stringify(left), row.question);
  }
}

/**
 * The log of automatic acceptances (rt-27). Reads only the lines the plan reaches, by their suggestions or by
 * their fact. Runs early, while the evidence and the suggestions that go are still there.
 */
function forgetInLog(db: DatabaseSync, p: Plan): void {
  if (!hasTable(db, "auto_accepts")) return;
  const IN = "IN (SELECT value FROM json_each(?))", suggestions = JSON.stringify(p.suggestions), evidence = JSON.stringify([...p.evidence]);
  const factsGone = new Set([...p.nodesGone.map((node) => `node:${node.id}`), ...p.edgesGone.map((id) => `edge:${id}`)]);
  const proven = db.prepare(`SELECT DISTINCT target FROM career_evidence WHERE id ${IN}`).all(evidence) as Array<{ target: string }>;
  const lines = db.prepare(`SELECT id, target, state, added FROM auto_accepts WHERE id IN (SELECT accept_id FROM auto_accept_suggestions WHERE suggestion_id ${IN}) OR target ${IN} ORDER BY id`)
    .all(suggestions, JSON.stringify([...factsGone, ...proven.map((row) => row.target)])) as Array<{ id: number; target: string; state: "active" | "undone"; added: string }>;
  if (!lines.length) return;

  db.prepare(`DELETE FROM auto_accept_suggestions WHERE suggestion_id ${IN}`).run(suggestions);

  const tied = db.prepare("SELECT 1 FROM auto_accept_suggestions WHERE accept_id = ?"), made = db.prepare("SELECT made FROM auto_accepts WHERE id = ?");
  for (const { id, target, state, added } of lines) {
    // An undone line no longer rests on its fact, so it outlives it.
    if (tied.get(id) && (state === "undone" || !factsGone.has(target))) {
      const left = state === "undone" ? [] : (JSON.parse(added) as number[]).filter((one) => !p.evidence.has(one));
      db.prepare("UPDATE auto_accepts SET added = ? WHERE id = ?").run(JSON.stringify(left), id);
      continue;
    }
    const maker = state === "active" && (made.get(id) as { made: number }).made;
    for (const table of ["auto_ratings", "auto_accept_suggestions"]) db.prepare(`DELETE FROM ${table} WHERE accept_id = ?`).run(id);
    db.prepare("DELETE FROM auto_accepts WHERE id = ?").run(id);
    // The next line that rests on a fact a pass made is the one that takes it away when it is undone.
    if (maker) db.prepare("UPDATE auto_accepts SET made = 1 WHERE id = (SELECT MIN(id) FROM auto_accepts WHERE target = ? AND state = 'active')").run(target);
  }
}

/** Takes the plan out of one twin-shaped file. Runs inside the caller's transaction. */
export function apply(db: DatabaseSync, p: Plan): void {
  const run = (sql: string, ...values: Array<string | number>): void => {
    db.prepare(sql).run(...values);
  };
  const ifTable = (table: string, sql: string, ...values: Array<string | number>): void => {
    if (hasTable(db, table)) run(sql, ...values);
  };
  forgetUndone(db, p);
  forgetInLog(db, p);
  forgetAnswers(db, p);
  for (const link of goneLinks(p)) ifTable("piece_origin", "DELETE FROM piece_origin WHERE piece = ?", link);
  const pieces = JSON.stringify([...p.evidence]);
  ifTable("piece_copy", "DELETE FROM piece_copy WHERE copy_id IN (SELECT value FROM json_each(?)) OR original_id IN (SELECT value FROM json_each(?))", pieces, pieces);
  for (const id of p.evidence) {
    run("DELETE FROM career_evidence WHERE id = ?", id);
    ifTable("held_evidence", "DELETE FROM held_evidence WHERE evidence_id = ?", id);
    ifTable("evidence_set_aside", "DELETE FROM evidence_set_aside WHERE evidence_id = ?", id);
  }
  // Words on a facet can come from several answers: only the ones from this source go, and the rest stays under its own source.
  if (p.suggestions.length && hasTable(db, "career_facets")) {
    const yes = db.prepare("SELECT undo FROM suggestions WHERE id = ? AND state = 'yes' AND undo IS NOT NULL");
    for (const id of [...p.suggestions].reverse()) {
      const row = yes.get(id) as { undo: string } | undefined;
      const undo = row && (JSON.parse(row.undo) as { nodeId: number; change?: { do: string; facet?: string; value?: string }; facet?: { had: { source: string } | null } });
      if (!undo?.facet || undo.change?.do !== "facet") continue;
      const at = db.prepare("SELECT value, source FROM career_facets WHERE node_id = ? AND facet = ?").get(undo.nodeId, undo.change.facet!) as { value: string | null; source: string } | undefined;
      if (!at) continue;
      const left = withoutWords(at.value, undo.change.value!);
      const gone = (source: string): boolean => isGone(p, source);
      if (left === null) run("DELETE FROM career_facets WHERE node_id = ? AND facet = ?", undo.nodeId, undo.change.facet!);
      else run("UPDATE career_facets SET value = ?, source = ? WHERE node_id = ? AND facet = ?", left, !gone(at.source) ? at.source : undo.facet.had && !gone(undo.facet.had.source) ? undo.facet.had.source : `sosia:fact/${undo.nodeId}`, undo.nodeId, undo.change.facet!);
    }
  }
  for (const row of p.retainedSuggestions) {
    const first = JSON.parse(row.sources)[0];
    // Keep only surviving source context and non-word ID references, never a snapshot that could restore forgotten words.
    const keptUndo = {
      nodeId: row.nodeId,
      seq: row.seq,
      forgotten: true,
      ...(row.employerEdges?.length ? { employerEdges: row.employerEdges } : {}),
      ...(row.madeEmployer ? { madeEmployer: row.madeEmployer } : {}),
    };
    run("UPDATE suggestions SET from_source=?,what=?,passage=?,place=?,sources=?,undo=? WHERE id=?", first.source, JSON.stringify(first.change), first.passage, first.place, row.sources, JSON.stringify(keptUndo), row.id);
  }
  for (const id of p.suggestions) {
    ifTable("evidence_set_aside", "DELETE FROM evidence_set_aside WHERE suggestion_id = ?", id);
    run("DELETE FROM suggestions WHERE id = ?", id);
  }
  for (const id of p.edgesGone) run("DELETE FROM career_edges WHERE id = ?", id);
  for (const id of p.versionsGone) run("DELETE FROM career_skill_versions WHERE id = ?", id);
  for (const node of p.nodesGone) {
    ifTable("career_facets", "DELETE FROM career_facets WHERE node_id = ?", node.id);
    ifTable("owner_yes", "DELETE FROM owner_yes WHERE node_id = ?", node.id);
    run("UPDATE career_nodes SET supersedes_id = NULL WHERE supersedes_id = ?", node.id);
    run("DELETE FROM career_nodes WHERE id = ?", node.id);
  }
  for (const node of losesYes(db, p)) {
    ifTable("owner_yes", "DELETE FROM owner_yes WHERE node_id = ?", node.id);
    if (hasColumn(db, "career_nodes", "confirmation_state")) run("UPDATE career_nodes SET confirmation_state = 'inferred' WHERE id = ? AND confirmation_state = 'owner_confirmed'", node.id);
  }
  for (const episode of p.episodes) {
    ifTable("passages", "DELETE FROM passages WHERE recording_id = ?", episode.id);
    ifTable("held_recordings", "DELETE FROM held_recordings WHERE recording_id = ?", episode.id);
    ifTable("interviews", "DELETE FROM interviews WHERE recording_id = ?", episode.id);
    if (hasTable(db, "consolidation_proposals") && hasColumn(db, "consolidation_proposals", "episode_id")) run("DELETE FROM consolidation_proposals WHERE episode_id = ?", episode.id);
    run("DELETE FROM episodes WHERE id = ?", episode.id);
  }
  for (const document of p.documents) {
    // A page's address and a copy's mark are kept under the document's hash: they go with it.
    for (const mark of ["page-url:", "gigradar-copy:", "read-by-model:"]) ifTable("twin_meta", "DELETE FROM twin_meta WHERE key = ?", `${mark}${document.hash}`);
    ifTable("paper_holds", "DELETE FROM paper_holds WHERE document_id = ?", document.id);
    run("DELETE FROM documents WHERE id = ?", document.id);
  }
  if (hasTable(db, "career_facets") && hasColumn(db, "career_facets", "source")) {
    for (const { source } of db.prepare("SELECT DISTINCT source FROM career_facets").all() as Array<{ source: string }>) if (isGone(p, source)) run("DELETE FROM career_facets WHERE source = ?", source);
  }
  if (hasTable(db, "find_index")) {
    const drop = db.prepare("DELETE FROM find_index WHERE link = ?");
    for (const link of goneLinks(p)) drop.run(link);
    for (const link of p.links) run("DELETE FROM find_index WHERE substr(link, 1, ?) = ?", link.length + 1, `${link}#`);
    // Merges the index into one piece, so no word of what was taken out is left in an older one.
    run("INSERT INTO find_index (find_index) VALUES ('optimize')");
  }
}

/**
 * Leaves forgotten recordings and documents out of a twin being built (the
 * import, story so-16). Runs after the tables are copied and before they are
 * indexed. True when anything was taken out; the caller vacuums the file.
 */
export function keepForgottenOut(db: DatabaseSync, prints: ReadonlySet<string>): boolean {
  if (!prints.size) return false;
  db.exec("PRAGMA secure_delete = ON");
  const p = plan(db, prints);
  if (!p.links.length) return false;
  apply(db, p);
  return true;
}
