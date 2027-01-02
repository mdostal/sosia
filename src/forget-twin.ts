// The part of forgetting (story so-16) that works inside one twin-shaped
// file: which documents and recordings a set of prints names, and everything
// that hangs on them, then taking it out. The import uses it to leave a
// forgotten source out, so this file imports nothing that opens the folder.
import { isAbout, type TakenUndo } from "./answers-taken.ts";
import { createHash } from "node:crypto";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { certificateTwins, shownCertificates } from "./certificate-guard.ts";
import { type ChoiceSaid, isOwnDates, keptSays } from "./date-choice.ts";
import { watchOwnerSaw } from "./certificate-shown.ts";
import { withoutWords } from "./facet-words.ts";
import { forgetPieces } from "./gone-pieces.ts";
import { careerNodeKey } from "./graph/index.ts";
import { CAREER_FACETS } from "./graph/schema.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { ASKER, INTERVIEW } from "./interview/kept.ts";
import { prunePageList } from "./material/page-list-store.ts";
import { notifyReadingForgot } from "./material/reading-cache.ts";
import { givenTo, sweepGiven, type Settled } from "./forget-given.ts";
import { settleFills } from "./join-held.ts";
import { watchPrints } from "./kept-prints.ts";
import type { Change } from "./record.ts";
import { parseTranscript, recordingPrint } from "./recordings.ts";
import { factIdentities, gluedRoleIdentity, namedKey, saysTheSame } from "./suggestion-identity.ts";
import type { Tie } from "./ties.ts";
import { settleKeptYeses } from "./yes-went.ts";

export const sha256 = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");
/** A kept file is named by the hash of its bytes. */
export const fileHash = (file: string | null | undefined): string | null => /^[0-9a-f]{64}/.exec(path.basename(file ?? ""))?.[0] ?? null;

export const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = ? AND type IN ('table', 'view')").get(table));
export const hasColumn = (db: DatabaseSync, table: string, column: string): boolean =>
  (db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>).some((c) => c.name === column);
export const pragma = (db: DatabaseSync, name: string): number => Number(Object.values(db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown>)[0]);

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
    /** Which facts stand beside this one and which it is not: ids only, kept so that the owner is still asked, or not asked again. */
    beside?: Array<[number, number]>;
    apart?: number[];
    /** The employer it is linked to is named only by papers that wait. */
    rests?: true;
  }>;
  /** Suggestions that wait, or that the owner said no to, and that a paper that stays gives too: they go on with what those papers say. A no that keeps words of its own goes whole. */
  trimmed: Array<{ id: number; sources: string }>;
  nodesGone: Array<{ id: number; name: string }>;
  weaker: Array<{ id: number; name: string }>;
  edgesGone: number[];
  /** Surviving edges that lost their owner evidence and drop back to `proposed`. */
  weakerEdges: number[];
  versionsGone: number[];
}

export const startsWith = (value: string, link: string): boolean => value === link || value.startsWith(`${link}#`);

/** Whether a source is one of those that go, by its link or by the name its program gives a recording (`episode:<program>:<id>`). Every column that names a source asks this. */
export const isGone = (p: Pick<Plan, "links" | "episodeNames">, source: string): boolean => p.episodeNames.has(source) || p.links.some((link) => startsWith(source, link));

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
    trimmed: [],
    nodesGone: [],
    weaker: [],
    edgesGone: [],
    weakerEdges: [],
    versionsGone: [],
  };
  if (!links.length || !hasTable(db, "career_evidence")) return result;

  // The words of the source, line by line and turn by turn, to find evidence that quotes it without naming it.
  // In an interview only the answers are its own words: a question can name what another source says.
  const turnsOf = (row: (typeof episodes)[number]): string[] => parseTranscript(row.body).filter((turn) => row.source !== INTERVIEW || turn.speaker !== ASKER).map((turn) => turn.text);
  const wholeTokens = [...documents.map((row) => row.text), ...episodes.map((row) => turnsOf(row).join("\n"))].map((text) => keyTokens(foldText(text)));
  const wholes = wholeTokens.map((tokens) => ` ${tokens.join(" ")} `);
  const wholeBigrams = new Set<string>();
  const wholeSingleTokens = new Set<string>();
  for (const tokens of wholeTokens) {
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i]!.length + 2 >= QUOTE_MIN) wholeSingleTokens.add(tokens[i]!);
      if (i + 1 < tokens.length) wholeBigrams.add(`${tokens[i]} ${tokens[i + 1]}`);
    }
  }
  const unitsByBigram = new Map<string, string[]>();
  const singleTokenUnits = new Set<string>();
  const seenUnits = new Set<string>();
  for (const raw of [...documents.flatMap((row) => row.text.split("\n")), ...episodes.flatMap(turnsOf)]) {
    const tokens = keyTokens(foldText(raw));
    if (!tokens.length) continue;
    const unit = ` ${tokens.join(" ")} `;
    if (unit.length < QUOTE_MIN || seenUnits.has(unit)) continue;
    seenUnits.add(unit);
    if (tokens.length === 1) {
      singleTokenUnits.add(tokens[0]!);
    } else {
      const bigram = `${tokens[0]} ${tokens[1]}`;
      const list = unitsByBigram.get(bigram);
      if (list) list.push(unit);
      else unitsByBigram.set(bigram, [unit]);
    }
  }
  const quotes = (passage: string): boolean => {
    const tokens = keyTokens(foldText(passage));
    if (!tokens.length) return false;
    let said: string | null = null;
    const full = (): string => (said ??= ` ${tokens.join(" ")} `);
    if (singleTokenUnits.size > 0) {
      for (const token of tokens) if (singleTokenUnits.has(token)) return true;
    }
    if (unitsByBigram.size > 0 && tokens.length >= 2) {
      for (let i = 0; i + 1 < tokens.length; i += 1) {
        const candidates = unitsByBigram.get(`${tokens[i]} ${tokens[i + 1]}`);
        if (candidates && candidates.some((unit) => full().includes(unit))) return true;
      }
    }
    const text = full();
    if (text.length < QUOTE_MIN) return false;
    if (tokens.length === 1) return wholeSingleTokens.has(tokens[0]!) && wholes.some((whole) => whole.includes(text));
    if (!wholeBigrams.has(`${tokens[0]} ${tokens[1]}`) || !wholeBigrams.has(`${tokens[tokens.length - 2]} ${tokens[tokens.length - 1]}`)) return false;
    return wholes.some((whole) => whole.includes(text));
  };
  // The same sentence can stand in two papers. What the one that stays says itself does not go with the other.
  const wordsThatStay = new Map<string, string>();
  const docText = hasTable(db, "documents") ? db.prepare("SELECT text FROM documents WHERE id = ?") : null;
  const talkText = hasTable(db, "episodes") ? db.prepare("SELECT id, source, body FROM episodes WHERE id = ?") : null;
  const saidByAnother = (source: string, passage: string): boolean => {
    const at = /^sosia:(document|recording)\/([1-9]\d*)(?:#|$)/.exec(source);
    if (!at || isGone(result, source)) return false;
    const key = `${at[1]}/${at[2]}`;
    let words = wordsThatStay.get(key);
    if (words === undefined) {
      const row = (at[1] === "document" ? docText : talkText)?.get(Number(at[2])) as ((typeof episodes)[number] & { text?: string }) | undefined;
      words = !row ? "" : ` ${keyTokens(foldText(row.text ?? turnsOf(row).join("\n"))).join(" ")} `;
      wordsThatStay.set(key, words);
    }
    const said = keyTokens(foldText(passage)).join(" ");
    return said !== "" && words.includes(` ${said} `);
  };

  // A yes that stays with fewer sources speaks for an employer that only the forgotten one named as long as a paper that
  // waits names it too (`rests`), and no longer. One the owner said yes to stays as long as the suggestion has a paper left.
  const unnamed = new Set<string>(), leaning: Array<{ yes: number; named: string[]; targets: string[]; before: boolean }> = [];
  const employerAt = hasTable(db, "career_edges") ? db.prepare("SELECT n.id, n.name, n.attributes FROM career_edges e JOIN career_nodes n ON n.id = e.to_id WHERE e.id = ? AND n.kind = 'employer'") : null;
  const employerIn = (change: unknown): string | null => { const said = (change as { employer?: unknown } | undefined)?.employer; return typeof said === "string" ? careerNodeKey("employer", said) : null; };
  type Employed = { change?: unknown; employerEdges?: unknown; rests?: true };
  const saidYes = hasTable(db, "owner_yes") ? db.prepare("SELECT 1 FROM owner_yes WHERE node_id = ?") : null;
  const noteLeaning = (yes: number, sources: ReadonlyArray<{ change?: unknown }>, left: ReadonlyArray<{ change?: unknown }>, undo: Employed): void => {
    const typed = employerIn(undo.change), says = [...left.map((one) => employerIn(one.change)), ...(sources.some((one) => employerIn(one.change) === typed) ? [] : [typed])]; // Also the owner's own word.
    for (const { id } of Array.isArray(undo.employerEdges) ? (undo.employerEdges as Array<{ id: number }>) : []) {
      const employer = employerAt?.get(id) as { id: number; name: string; attributes: string } | undefined;
      if (!employer) continue;
      const { aliases } = JSON.parse(employer.attributes) as { aliases?: unknown }, named = [employer.name, ...(Array.isArray(aliases) ? aliases : [])].filter((name) => typeof name === "string").map((name) => careerNodeKey("employer", name));
      if (!says.some((said) => said !== null && named.includes(said)) && !saidYes?.get(employer.id)) leaning.push({ yes, named, targets: [`edge:${id}`, `node:${employer.id}`], before: undo.rests === true });
    }
  };

  if (hasTable(db, "suggestions")) {
    const sourceColumn = hasColumn(db, "suggestions", "sources") ? "sources" : "'[]' AS sources";
    for (const row of db.prepare(`SELECT id, state, from_source, undo, ${sourceColumn} FROM suggestions`).all() as Array<{id:number;state:string;from_source:string;undo:string|null;sources:string}>) {
      const sources = row.sources === "[]" ? [] : (JSON.parse(row.sources) as Array<{ source: string; change?: unknown }>);
      const gone = (source: string) => isGone(result, source);
      if (!gone(row.from_source) && !sources.some((s) => gone(s.source))) {
        if (row.state === "yes" && row.undo?.includes('"rests":true')) noteLeaning(Number(row.id), sources, sources, JSON.parse(row.undo) as Employed);
        continue;
      }
      const left = sources.filter((s) => !gone(s.source));
      const undo = row.undo ? JSON.parse(row.undo) : null;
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
          ...(Array.isArray(undo.beside) ? { beside: undo.beside as Array<[number, number]> } : {}),
          ...(Array.isArray(undo.apart) ? { apart: undo.apart as number[] } : {}),
        });
        noteLeaning(Number(row.id), sources, left, undo);
      } else if ((row.state === "waiting" || (row.state === "no" && undo?.refusal && !undo.refusal.said && !undo.refusal.line)) && left.length && left.every((s) => s.change)) result.trimmed.push({ id: Number(row.id), sources: JSON.stringify(left) });
      else result.suggestions.push(Number(row.id));
    }
  }
  if (leaning.length) {
    const going = new Set(result.suggestions), waits = new Set<string | null>(), goes = new Set<string | null>();
    const trimmed = new Map(result.trimmed.map((row) => [row.id, row.sources]));
    for (const row of db.prepare("SELECT id, state, what FROM suggestions WHERE json_extract(what, '$.employer') IS NOT NULL").iterate() as Iterable<{ id: number; state: string; what: string }>) {
      const stays = trimmed.get(Number(row.id));
      if (stays) { goes.add(employerIn(JSON.parse(row.what))); for (const { change } of JSON.parse(stays) as Array<{ change: unknown }>) waits.add(employerIn(change)); }
      else if (going.has(Number(row.id))) goes.add(employerIn(JSON.parse(row.what)));
      else if (row.state === "waiting") waits.add(employerIn(JSON.parse(row.what)));
    }
    for (const { yes, named, targets, before } of leaning) {
      const kept = result.retainedSuggestions.find((one) => one.id === yes);
      if (named.some((name) => waits.has(name))) { if (kept) kept.rests = true; }
      else if (kept ? !before || named.some((name) => goes.has(name)) : named.some((name) => goes.has(name))) for (const target of targets) unnamed.add(`${target} sosia:suggestion/${yes}`);
    }
  }
  const ownerEvidence = new Set(result.suggestions.map((id) => `sosia:suggestion/${id}`));
  const hasOwnerConfirmed = hasColumn(db, "career_evidence", "owner_confirmed");
  const rows = db
    .prepare(`SELECT id, target, source, passage, source_kind, ${hasColumn(db, "career_evidence", "created_at") ? "created_at" : "'' AS created_at"}${hasOwnerConfirmed ? ", owner_confirmed" : ""} FROM career_evidence`)
    .all() as Array<{ id: number; target: string; source: string; passage: string; source_kind: string; created_at: string; owner_confirmed?: number }>;
  const byTarget = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byTarget.get(row.target);
    if (list) list.push(row);
    else byTarget.set(row.target, [row]);
  }
  const targets = new Set<string>();
  // Evidence that waits because it quotes the source goes with it, also when its own words are too few to tell, unless its own paper says them.
  const quoting = new Set(hasTable(db, "held_evidence") && hasColumn(db, "held_evidence", "source")
    ? (db.prepare("SELECT evidence_id, source FROM held_evidence WHERE source IS NOT NULL").all() as Array<{ evidence_id: number; source: string }>).filter((row) => isGone(result, row.source)).map((row) => row.evidence_id)
    : []);
  for (const row of rows) {
    if (isGone(result, row.source) || ownerEvidence.has(row.source) || unnamed.has(`${row.target} ${row.source}`) || ((quoting.has(row.id) || quotes(row.passage)) && !saidByAnother(row.source, row.passage))) {
      result.evidence.add(Number(row.id));
      targets.add(row.target);
    }
  }
  // A yes said to a fact itself (PANT-4410) covered the fact as it stood: when any of the evidence it had then goes, that
  // yes goes too. What was added later, or came with a later join, it never spoke of.
  const cameAt = new Map(hasTable(db, "joins")
    ? (db.prepare("SELECT json_extract(m.value, '$.id') AS id, j.joined_at AS at FROM joins j, json_each(j.moved) m WHERE j.undone_at IS NULL AND json_extract(m.value, '$.t') = 'ev_node' ORDER BY j.id").all() as Array<{ id: number; at: string }>).map((row) => [Number(row.id), row.at] as const)
    : []);
  const there = (row: { id: number; created_at: string }): string => cameAt.get(Number(row.id)) ?? row.created_at;
  const yesToo = (): void => {
    for (const target of targets) {
      if (!target.startsWith("node:")) continue;
      const selfSource = `sosia:fact/${target.slice("node:".length)}`, rows = byTarget.get(target) ?? [];
      const own = rows.filter((row) => row.source === selfSource && !result.evidence.has(Number(row.id)));
      if (!own.length) continue;
      const going = rows.filter((row) => result.evidence.has(Number(row.id)) && row.source !== selfSource).map(there);
      for (const row of own) if (going.some((at) => at <= there(row))) result.evidence.add(Number(row.id));
    }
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
  const left = (target: string): number => (byTarget.get(target) ?? []).filter((row) => !result.evidence.has(Number(row.id))).length;
  const nodeNameStmt = db.prepare("SELECT name FROM career_nodes WHERE id = ?");
  const nodeName = (id: number): string | null => (nodeNameStmt.get(id) as { name: string } | undefined)?.name ?? null;
  const edges = new Set<number>();
  const versions = new Set<number>();
  const nodeEdgesStmt = hasTable(db, "career_edges") ? db.prepare("SELECT id FROM career_edges WHERE from_id = ? OR to_id = ?") : null;
  const nodeVersionsStmt = hasTable(db, "career_skill_versions") ? db.prepare("SELECT id FROM career_skill_versions WHERE skill_id = ?") : null;
  const activeJoins = hasTable(db, "joins")
    ? (db.prepare("SELECT id, keep_id, drop_id, moved FROM joins WHERE undone_at IS NULL").all() as Array<{
        id: number;
        keep_id: number;
        drop_id: number;
        moved: string;
      }>).map((row) => {
        let movedEv: number[] = [];
        try {
          const parsed = JSON.parse(row.moved) as Array<{ t?: string; id?: number; was?: number }>;
          if (Array.isArray(parsed)) {
            movedEv = parsed
              .filter((e) => e && e.t === "ev_node" && e.was === Number(row.drop_id) && typeof e.id === "number")
              .map((e) => e.id as number);
          }
        } catch {
          movedEv = [];
        }
        return { dropId: Number(row.drop_id), movedEv };
      })
    : [];
  // Again only when a link that went had copies elsewhere, or a joined withdrawn fact lost all its moved evidence.
  let joinedChanged = false;
  do {
    joinedChanged = false;
    do yesToo(); while (copiesToo());
    for (const j of activeJoins) {
      if (!j.movedEv.length) continue;
      if (j.movedEv.every((id) => result.evidence.has(id))) {
        const dropTarget = `node:${j.dropId}`;
        if (!targets.has(dropTarget)) {
          targets.add(dropTarget);
          joinedChanged = true;
        }
      }
    }
    if (joinedChanged) {
      do yesToo(); while (copiesToo());
    }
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
      if (nodeEdgesStmt) for (const row of nodeEdgesStmt.all(node.id, node.id) as Array<{ id: number }>) edges.add(Number(row.id));
      if (nodeVersionsStmt) for (const row of nodeVersionsStmt.all(node.id) as Array<{ id: number }>) versions.add(Number(row.id));
    }
    for (const id of edges) for (const row of byTarget.get(`edge:${id}`) ?? []) result.evidence.add(Number(row.id));
    for (const id of versions) for (const row of byTarget.get(`version:${id}`) ?? []) result.evidence.add(Number(row.id));
  } while (copiesToo() || joinedChanged);
  result.edgesGone = [...edges];
  const isOwnerEvidence = (row: (typeof rows)[number]): boolean => row.owner_confirmed === 1 || row.source_kind === "owner";
  const edgeStateStmt =
    hasTable(db, "career_edges") && hasColumn(db, "career_edges", "confirmation_state")
      ? db.prepare("SELECT confirmation_state FROM career_edges WHERE id = ?")
      : null;
  const weakerEdges = new Set<number>();
  for (const target of targets) {
    if (!target.startsWith("edge:")) continue;
    const id = Number(target.slice("edge:".length));
    if (edges.has(id)) continue;
    const edgeRows = byTarget.get(target) ?? [];
    const remaining = edgeRows.filter((row) => !result.evidence.has(Number(row.id)));
    if (!remaining.length || remaining.some(isOwnerEvidence)) continue;
    const edgeRow = edgeStateStmt?.get(id) as { confirmation_state: string } | undefined;
    if (edgeRow?.confirmation_state === "owner_confirmed") weakerEdges.add(id);
  }
  result.weakerEdges = [...weakerEdges];
  result.versionsGone = [...versions];
  const goneNodeIds = new Set(result.nodesGone.map((node) => node.id));
  const endOf = hasTable(db, "career_edges") ? db.prepare("SELECT 1 FROM career_edges WHERE id = ? AND to_id = ?") : null;
  for (const retained of result.retainedSuggestions) {
    if (retained.employerEdges) {
      const made = retained.madeEmployer?.id, had = retained.employerEdges.length;
      retained.employerEdges = retained.employerEdges.filter((edge) => !edges.has(edge.id));
      // A yes that loses its link to an employer needs that employer no more: else it stays when the last yes that does is taken back.
      if (made !== undefined && retained.employerEdges.length < had && !retained.employerEdges.some((edge) => endOf?.get(edge.id, made))) delete retained.madeEmployer;
      if (!retained.employerEdges.length) delete retained.employerEdges;
    }
    if (retained.madeEmployer && goneNodeIds.has(retained.madeEmployer.id)) {
      delete retained.madeEmployer;
    }
    // An id of a fact that goes can be given to another one later.
    if (retained.beside) retained.beside = retained.beside.filter((pair) => !pair.some((id) => goneNodeIds.has(id)));
    if (retained.apart) retained.apart = retained.apart.filter((id) => !goneNodeIds.has(id));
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
  const bucketKeys = (change: Change | Tie): string[] => {
    const keys = [namedKey(change, facts)];
    if (change.do !== "tie" && change.kind === "role") {
      const glued = gluedRoleIdentity(change, facts);
      if (glued) keys.push(`role:${glued.key}`);
    }
    if (change.do === "fact" && change.kind === "certification" && change.credentialId) {
      keys.push(`certcred:${change.credentialId.normalize("NFKC").trim().toLowerCase()}`);
    }
    return keys;
  };
  const byBucket = new Map<string, Array<{ id: number; change: Change | Tie }>>();
  for (const row of db.prepare("SELECT id, what FROM suggestions WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id").all(JSON.stringify([...undone])) as Array<{ id: number; what: string }>) {
    const change = JSON.parse(row.what) as Change | Tie;
    const entry = { id: row.id, change };
    for (const key of bucketKeys(change)) {
      const list = byBucket.get(key);
      if (list) list.push(entry);
      else byBucket.set(key, [entry]);
    }
  }
  const seen = new Map<number, Set<number>>();
  for (const row of db.prepare("SELECT id, what FROM suggestions WHERE state = 'waiting' AND id NOT IN (SELECT value FROM json_each(?)) ORDER BY id").all(JSON.stringify(going)) as Array<{ id: number; what: string }>) {
    const change = JSON.parse(row.what) as Change | Tie;
    // The name first: a twin has tens of thousands of these, and the whole comparison costs more.
    for (const key of bucketKeys(change)) {
      for (const one of byBucket.get(key) ?? []) {
        let added = seen.get(one.id);
        if (added?.has(row.id)) continue;
        if (saysTheSame(one.change, change, facts)) {
          if (!added) { added = new Set(); seen.set(one.id, added); }
          added.add(row.id);
          const list = heirs.get(one.id);
          if (list) list.push(row.id);
          else heirs.set(one.id, [row.id]);
        }
      }
    }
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

/** The owner's answers (rt-40b, rt-64b). One goes with what it is about, with what it chose, and with the last suggestion it was asked of. */
function forgetAnswers(db: DatabaseSync, p: Plan, out: ReadonlySet<string>): void {
  if (!hasTable(db, "question_answers")) return;
  const goneNodes = new Set(p.nodesGone.map((node) => node.id));
  const weakerNodes = new Set(p.weaker.map((node) => node.id));
  const gone = new Set([...p.nodesGone.map((node) => `node:${node.id}`), ...p.edgesGone.map((id) => `edge:${id}`), ...p.suggestions.map((id) => `s${id}`)]);
  const going = new Set(p.suggestions), rewritten = new Map([...p.retainedSuggestions, ...p.trimmed].map((row) => [row.id, row.sources]));
  /** Who still gives the dates they picked: the answer goes with the last one. */
  const stillSaid = (answer: string, said: ChoiceSaid, ends: readonly string[] = []): ChoiceSaid => ({ s: said.s.filter((id) => !going.has(id) && (!rewritten.has(id) || keptSays(answer, rewritten.get(id)!))), n: said.n.filter((id) => !goneNodes.has(id) && !(ends.length && ends.every((end) => out.has(`${id}:valid_${end}`)))) });
  const saidIn = (raw: string | null): ChoiceSaid | undefined => (raw?.includes('"said"') ? (JSON.parse(raw) as { said?: ChoiceSaid }).said : undefined);
  /** Dates they typed themselves rest on no source. On a fact they stay as long as it does. */
  const ownIn = (answer: string | null, raw: string | null): { ends: string[]; picked: Record<string, string>; also?: string } | null => (answer && raw && isOwnDates(answer) ? (JSON.parse(raw) as { ends: string[]; picked: Record<string, string>; also?: string }) : null);
  const endsIn = (raw: string | null): string[] => (JSON.parse(raw ?? "{}") as { ends?: string[] }).ends ?? [];
  const choiceGone = (answer: string | null, undo: string | null): boolean => {
    const said = saidIn(undo);
    if (!said) return gone.has(answer ?? "");
    const left = stillSaid(answer!, said, endsIn(undo));
    return !left.s.length && !left.n.length;
  };
  const undoTouched = (raw: string | null): boolean => {
    if (!raw) return false;
    try {
      const undo = JSON.parse(raw) as {
        factId?: number;
        invalidatedFactId?: number;
        stayId?: number;
        renamed?: boolean;
        oldNameFrom?: number | null;
        waitingIds?: number[];
        refusedIds?: number[];
        takeBack?: number[];
        setAsideIds?: number[];
      };
      if (undo.factId !== undefined && goneNodes.has(undo.factId)) return true;
      if (undo.factId !== undefined && undo.renamed === true && undo.oldNameFrom == null && weakerNodes.has(undo.factId)) return true;
      if (undo.invalidatedFactId !== undefined && goneNodes.has(undo.invalidatedFactId)) return true;
      if (undo.stayId !== undefined && goneNodes.has(undo.stayId)) return true;
      if (undo.oldNameFrom !== undefined && undo.oldNameFrom !== null && (going.has(undo.oldNameFrom) || rewritten.has(undo.oldNameFrom))) return true;
      if (undo.waitingIds?.some((id) => going.has(id) || rewritten.has(id))) return true;
      if (undo.refusedIds?.some((id) => going.has(id) || rewritten.has(id))) return true;
      if (undo.takeBack?.some((id) => going.has(id) || rewritten.has(id))) return true;
      if (undo.setAsideIds?.some((id) => p.evidence.has(id))) return true;
    } catch {
      return false;
    }
    return false;
  };
  // "Are these one?" (same-name.ts) is about two facts: with either one gone there is nothing left to take back.
  const pairGone = (raw: string | null): boolean => raw !== null && raw.includes('"pair"') && (JSON.parse(raw) as { pair?: number[] }).pair?.some((id) => goneNodes.has(id)) === true;
  // Which end of the dates was asked about, a print of the date and who gives it: no words, and what the answer covers (join-held.ts).
  const endsOut = (about: string | null, raw: string | null): string[] => (about?.startsWith("node:") ? endsIn(raw).filter((end) => out.has(`${about.slice("node:".length)}:valid_${end}`)) : []);
  const pickOnly = (about: string | null, answer: string | null, raw: string | null): string | null => {
    const typed = ownIn(answer, raw);
    // The facts a pass made with it, the ends it was about, who gave the years in it, and which yeses it came after.
    const { kind, taken, asked, covers, seen, seqBefore } = JSON.parse(raw ?? "{}") as { kind?: string; taken?: number[]; asked?: string[]; covers?: string[]; seen?: ChoiceSaid; seqBefore?: number }, with_ = { ...(taken ? { taken } : {}), ...(asked ? { asked } : {}), ...(covers ? { covers } : {}), ...(seen ? { seen } : {}), ...(seqBefore !== undefined ? { seqBefore } : {}) };
    // A date they typed is theirs, whatever papers say or said: its print stays. `also` is looked at in question-sides.ts.
    if (typed) return JSON.stringify({ kind: "dates", ends: typed.ends, picked: typed.picked, own: true, ...(typed.also ? { also: typed.also } : {}), ...with_ });
    const said = saidIn(raw);
    if (!said) return taken || asked || covers ? JSON.stringify({ kind, ...with_ }) : null;
    const { ends, picked } = JSON.parse(raw!) as { ends: string[]; picked: Record<string, string> };
    // An end whose date went: a date is soon guessed back from its print.
    for (const end of endsOut(about, raw)) delete picked[end];
    return JSON.stringify({ kind: "dates", ends, picked, said: stillSaid(answer!, said, ends), ...with_ });
  };
  // A fact whose yes was taken back is gone: nobody can tell any more whose dates an answer about it keeps.
  // So is one that got its number back since: what the answer found there was of the first.
  const factThere = db.prepare("SELECT id, created_at FROM career_nodes WHERE id = ?");
  const aboutGone = (row: { about: string | null; undo: string | null; answered_at: string }): boolean => {
    if (!row.about?.startsWith("node:")) return false;
    const fact = factThere.get(Number(row.about.slice("node:".length))) as { id: number; created_at: string } | undefined;
    return !fact || !isAbout({ answered_at: row.answered_at, undo: row.undo ? JSON.parse(row.undo) as TakenUndo : null }, fact);
  };
  for (const row of db.prepare("SELECT question, about, answer, suggestion_ids, undo, answered_at FROM question_answers").all() as Array<{ question: string; about: string | null; answer: string | null; suggestion_ids: string; undo: string | null; answered_at: string }>) {
    // Another one can get the number of what goes.
    const seen = row.undo?.includes('"seen"') ? (JSON.parse(row.undo) as { seen: ChoiceSaid }).seen : undefined, here = seen && { s: seen.s.filter((id) => !going.has(id)), n: seen.n.filter((id) => !goneNodes.has(id)) };
    if (here && here.s.length + here.n.length < seen!.s.length + seen!.n.length) db.prepare("UPDATE question_answers SET undo = ? WHERE question = ?").run((row.undo = JSON.stringify({ ...(JSON.parse(row.undo!) as object), seen: here })), row.question);
    // Dates on a fact were also asked between it and what is joined into it: while two of those stay, so does the answer.
    const between = here !== undefined && here.s.length + here.n.length > 1;
    const ids = JSON.parse(row.suggestion_ids) as number[], left = ids.filter((id) => !going.has(id));
    if (gone.has(row.about ?? "") || choiceGone(row.answer, row.undo) || pairGone(row.undo) || (ids.length && !left.length && !(row.about && (ownIn(row.answer, row.undo) || between)))) db.prepare("DELETE FROM question_answers WHERE question = ?").run(row.question);
    // What it would put back may be words of what is forgotten.
    else if (left.length < ids.length || ids.some((id) => rewritten.has(id)) || undoTouched(row.undo) || (row.undo?.includes('"picked"') && endsOut(row.about, row.undo).length) || aboutGone(row)) db.prepare("UPDATE question_answers SET suggestion_ids = ?, undo = ? WHERE question = ?").run(JSON.stringify(left), pickOnly(row.about, row.answer, row.undo), row.question);
  }
}

/**
 * The log of automatic acceptances (rt-27). Reads only the lines the plan reaches, by their suggestions or by
 * their fact. Runs early, while the evidence and the suggestions that go are still there.
 */
function forgetInLog(db: DatabaseSync, p: Plan): void {
  if (!hasTable(db, "auto_accepts")) return;
  const touched = db.prepare(`SELECT from_source AS source, passage, ${hasColumn(db, "suggestions", "sources") ? "sources" : "'[]' AS sources"} FROM suggestions WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify([...p.suggestions, ...p.retainedSuggestions.map((row) => row.id), ...p.trimmed.map((row) => row.id)])) as Array<{ source: string; passage: string; sources: string | null }>;
  forgetPieces(db, touched.flatMap((row) => [row, ...(JSON.parse(row.sources ?? "[]") as Array<{ source: string; passage: string }>)].filter((one) => isGone(p, one.source))), p.links, new Set(p.suggestions));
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
      if (state === "active") db.prepare("UPDATE auto_accepts SET added = ? WHERE id = ?").run(JSON.stringify((JSON.parse(added) as number[]).filter((one) => !p.evidence.has(one))), id);
      continue;
    }
    const maker = state === "active" && (made.get(id) as { made: number }).made;
    for (const table of ["auto_ratings", "auto_accept_suggestions"]) db.prepare(`DELETE FROM ${table} WHERE accept_id = ?`).run(id);
    db.prepare("DELETE FROM auto_accepts WHERE id = ?").run(id);
    // The next line that rests on a fact a pass made is the one that takes it away when it is undone.
    if (maker) db.prepare("UPDATE auto_accepts SET made = 1 WHERE id = (SELECT MIN(id) FROM auto_accepts WHERE target = ? AND state = 'active')").run(target);
  }
}

/**
 * Scrubs `joins` rows (rt-84): drops rows whose `keep_id` or `drop_id` went away, removes deleted evidence/edge/version/
 * facet/auto_accept ids from `moved` (and any withdrawn source edge whose joined twin went away), and updates edge state
 * markers when a surviving edge dropped back to `proposed`, so `undoJoin` still works cleanly for everything that remains.
 */
function forgetJoins(db: DatabaseSync, p: Plan): void {
  if (!hasTable(db, "joins")) return;
  const goneNodes = new Set(p.nodesGone.map((n) => n.id));
  const goneEdges = new Set(p.edgesGone);
  const weakerEdges = new Set(p.weakerEdges);
  const goneVersions = new Set(p.versionsGone);
  const hasOrigin = hasTable(db, "piece_origin");
  const hasAuto = hasTable(db, "auto_accepts");
  const hasFacets = hasTable(db, "career_facets");
  const facetExistsStmt = hasFacets ? db.prepare("SELECT 1 FROM career_facets WHERE node_id = ? AND facet = ?") : null;
  const autoExistsStmt = hasAuto ? db.prepare("SELECT 1 FROM auto_accepts WHERE id = ?") : null;
  const evRemainingStmt = db.prepare(
    "SELECT 1 FROM career_evidence WHERE target = ? AND source NOT LIKE 'sosia:fact/%' AND source NOT LIKE 'sosia:edge/%' AND source NOT LIKE 'sosia:suggestion/%' LIMIT 1",
  );

  const rows = db.prepare("SELECT id, keep_id, drop_id, moved, undone_at FROM joins ORDER BY id").all() as Array<{
    id: number;
    keep_id: number;
    drop_id: number;
    moved: string;
    undone_at: string | null;
  }>;
  if (!rows.length) return;

  const delJoin = db.prepare("DELETE FROM joins WHERE id = ?");
  const updJoin = db.prepare("UPDATE joins SET moved = ? WHERE id = ?");
  const delEdge = db.prepare("DELETE FROM career_edges WHERE id = ?");
  const delEdgeEv = db.prepare("DELETE FROM career_evidence WHERE target = ?");
  const delOrigin = hasOrigin ? db.prepare("DELETE FROM piece_origin WHERE piece = ?") : null;

  for (const row of rows) {
    if (goneNodes.has(Number(row.keep_id)) || goneNodes.has(Number(row.drop_id))) {
      delJoin.run(row.id);
      continue;
    }
    let entries: Array<Record<string, unknown>>;
    try {
      const parsed = JSON.parse(row.moved) as unknown;
      if (!Array.isArray(parsed)) continue;
      entries = parsed as Array<Record<string, unknown>>;
    } catch {
      continue;
    }

    // Track withdrawn drop edges whose corresponding new edge went away, or whose moved edge-evidence all went away.
    const dropEdgesToRemove = new Set<number>();
    const remainingEvFromDropEdge = new Set<number>();
    const removedEvFromDropEdge = new Set<number>();
    for (const e of entries) {
      if (e.t === "edge_new" && typeof e.id === "number" && goneEdges.has(e.id) && typeof e.from === "number") {
        dropEdgesToRemove.add(e.from);
      } else if (e.t === "ev_edge" && typeof e.id === "number" && typeof e.was === "number") {
        if (p.evidence.has(e.id)) removedEvFromDropEdge.add(e.was);
        else remainingEvFromDropEdge.add(e.was);
      }
    }
    for (const dropEdgeId of removedEvFromDropEdge) {
      if (remainingEvFromDropEdge.has(dropEdgeId)) continue;
      if (!evRemainingStmt.get(`edge:${dropEdgeId}`)) {
        dropEdgesToRemove.add(dropEdgeId);
      }
    }
    if (row.undone_at === null && dropEdgesToRemove.size) {
      for (const dropEdgeId of dropEdgesToRemove) {
        delEdgeEv.run(`edge:${dropEdgeId}`);
        delEdge.run(dropEdgeId);
        delOrigin?.run(`sosia:edge/${dropEdgeId}`);
        goneEdges.add(dropEdgeId);
      }
    }

    let changed = false;
    const droppedSharedMeta = new Map<number, { toAt: unknown; toSt?: unknown }>();
    const next: Array<Record<string, unknown>> = [];
    for (const e of entries) {
      const t = e.t;
      if (t === "ev_node" || t === "ev_ver") {
        if (typeof e.id === "number" && p.evidence.has(e.id)) {
          changed = true;
          continue;
        }
        if (t === "ev_ver" && ((typeof e.was === "number" && goneVersions.has(e.was)) || (typeof e.to === "number" && goneVersions.has(e.to)))) {
          changed = true;
          continue;
        }
        next.push(e);
      } else if (t === "ev_edge") {
        if (
          (typeof e.id === "number" && p.evidence.has(e.id)) ||
          (typeof e.was === "number" && goneEdges.has(e.was)) ||
          (typeof e.to === "number" && goneEdges.has(e.to))
        ) {
          if (typeof e.to === "number" && !goneEdges.has(e.to) && e.toAt !== undefined && !droppedSharedMeta.has(e.to)) {
            droppedSharedMeta.set(e.to, { toAt: e.toAt, ...(e.toSt !== undefined ? { toSt: e.toSt } : {}) });
          }
          changed = true;
          continue;
        }
        if (typeof e.to === "number" && e.toAt !== undefined && weakerEdges.has(e.to) && e.toSt !== 1) {
          changed = true;
          next.push({ ...e, toSt: 1 });
          continue;
        }
        next.push(e);
      } else if (t === "edge_yes") {
        if (typeof e.id === "number" && goneEdges.has(e.id)) {
          changed = true;
          continue;
        }
        // What the owner's yes rested on is forgotten: the kept tie lost it, and so did the one it came from.
        if (row.undone_at === null && typeof e.id === "number" && weakerEdges.has(e.id) && !e.gone) {
          if (typeof e.was === "number") db.prepare("UPDATE career_edges SET confirmation_state = 'proposed' WHERE id = ? AND confirmation_state = 'owner_confirmed'").run(e.was);
          changed = true;
          next.push({ ...e, gone: 1 });
          continue;
        }
        next.push(e);
      } else if (t === "edge_new") {
        if (typeof e.id === "number" && goneEdges.has(e.id)) {
          changed = true;
          continue;
        }
        let entry = e;
        if (typeof entry.from === "number" && goneEdges.has(entry.from)) {
          const { from: _from, ...rest } = entry;
          entry = rest;
          changed = true;
        }
        if (typeof entry.id === "number" && weakerEdges.has(entry.id) && entry.st !== 1) {
          entry = { ...entry, st: 1 };
          changed = true;
        }
        next.push(entry);
      } else if (t === "edge_drop") {
        if (typeof e.id === "number" && goneEdges.has(e.id)) {
          changed = true;
          continue;
        }
        if (typeof e.to === "number" && goneEdges.has(e.to)) {
          const { to: _to, ...rest } = e;
          changed = true;
          next.push(rest);
          continue;
        }
        next.push(e);
      } else if (t === "ver") {
        if (typeof e.id === "number" && goneVersions.has(e.id)) {
          changed = true;
          continue;
        }
        next.push(e);
      } else if (t === "facet") {
        const idx = typeof e.f === "number" ? e.f : -1;
        const facetName = idx >= 0 && idx < CAREER_FACETS.length ? CAREER_FACETS[idx] : undefined;
        if (row.undone_at === null && facetName && facetExistsStmt && !facetExistsStmt.get(row.keep_id, facetName)) {
          changed = true;
          continue;
        }
        next.push(e);
      } else if (t === "auto_edge") {
        if (
          (typeof e.id === "number" && autoExistsStmt && !autoExistsStmt.get(e.id)) ||
          (typeof e.was === "number" && goneEdges.has(e.was)) ||
          (typeof e.to === "number" && goneEdges.has(e.to))
        ) {
          changed = true;
          continue;
        }
        next.push(e);
      } else {
        next.push(e);
      }
    }
    if (droppedSharedMeta.size) {
      for (let i = 0; i < next.length; i += 1) {
        const e = next[i]!;
        if (e.t !== "ev_edge" || typeof e.to !== "number" || e.toAt !== undefined) continue;
        const meta = droppedSharedMeta.get(e.to);
        if (!meta) continue;
        next[i] = {
          ...e,
          toAt: meta.toAt,
          ...(meta.toSt !== undefined ? { toSt: weakerEdges.has(e.to) ? 1 : meta.toSt } : {}),
        };
        droppedSharedMeta.delete(e.to);
        changed = true;
        if (!droppedSharedMeta.size) break;
      }
    }
    if (changed) {
      updJoin.run(JSON.stringify(next), row.id);
    }
  }
}

/** What a kept fact got from one joined into it (join-fill.ts) is that one's: when all of that one is forgotten, it goes too, unless another says the same. */
function forgetFills(db: DatabaseSync, p: Plan, own: ReadonlyMap<string, string>): Settled {
  const going = new Set(p.suggestions), left = new Map([...p.retainedSuggestions, ...p.trimmed].map((row) => [row.id, row.sources])), kept = new Map(p.retainedSuggestions.map((row) => [row.id, JSON.stringify((JSON.parse(row.sources) as Array<{ change: Change }>)[0]!.change)]));
  return settleFills(db, { own, nodes: new Set(p.nodesGone.map((node) => node.id)), versions: new Set(p.versionsGone), says: (id, what) => (going.has(id) ? null : kept.get(id) ?? what), gives: (id, choice) => !going.has(id) && (!left.has(id) || keptSays(choice, left.get(id)!)) });
}

/** Takes the plan out of one twin-shaped file. Runs inside the caller's transaction. */
export function apply(db: DatabaseSync, p: Plan): void {
  const run = (sql: string, ...values: Array<string | number>): void => {
    db.prepare(sql).run(...values);
  };
  const ifTable = (table: string, sql: string, ...values: Array<string | number>): void => {
    if (hasTable(db, table)) run(sql, ...values);
  };
  const certificates = hasTable(db, "career_nodes") && hasTable(db, "career_evidence") ? { shown: new Set(shownCertificates(db).map((one) => one.id)), twins: certificateTwins(db) } : null;
  const settleOwnerSaw = watchOwnerSaw(db), settlePrints = watchPrints(db, p, (source) => isGone(p, source));
  // What only the forgotten source gave a fact that stays. Asked while everything is there; the joins say what a joined fact gives too.
  const given = givenTo(db, { isGone: (source) => isGone(p, source), going: new Set(p.suggestions), kept: new Map([...p.retainedSuggestions, ...p.trimmed].map((row) => [row.id, row.sources])), nodesGone: new Set(p.nodesGone.map((node) => node.id)), edgesGone: new Set(p.edgesGone) });
  const out = given.takeOut(forgetFills(db, p, given.own));
  settleKeptYeses(db, p);
  forgetUndone(db, p);
  forgetInLog(db, p);
  forgetAnswers(db, p, out);
  const allGoneLinks = goneLinks(p);
  if (allGoneLinks.length && hasTable(db, "piece_origin")) {
    const dropOrigin = db.prepare("DELETE FROM piece_origin WHERE piece = ?");
    for (const link of allGoneLinks) dropOrigin.run(link);
  }
  const pieces = JSON.stringify([...p.evidence]);
  ifTable("piece_copy", "DELETE FROM piece_copy WHERE copy_id IN (SELECT value FROM json_each(?)) OR original_id IN (SELECT value FROM json_each(?))", pieces, pieces);
  if (p.evidence.size) {
    const dropEv = db.prepare("DELETE FROM career_evidence WHERE id = ?");
    const dropHeld = hasTable(db, "held_evidence") ? db.prepare("DELETE FROM held_evidence WHERE evidence_id = ?") : null;
    const dropAside = hasTable(db, "evidence_set_aside") ? db.prepare("DELETE FROM evidence_set_aside WHERE evidence_id = ?") : null;
    for (const id of p.evidence) {
      dropEv.run(id);
      dropHeld?.run(id);
      dropAside?.run(id);
    }
  }
  // What its own paper says too stays, and waits for nothing of the forgotten one any more.
  if (hasTable(db, "held_evidence") && hasColumn(db, "held_evidence", "source")) {
    for (const row of db.prepare("SELECT evidence_id AS id, source FROM held_evidence WHERE source IS NOT NULL").all() as Array<{ id: number; source: string }>) if (isGone(p, row.source)) run("DELETE FROM held_evidence WHERE evidence_id = ?", row.id);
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
      ...(row.beside?.length ? { beside: row.beside } : {}),
      ...(row.apart?.length ? { apart: row.apart } : {}),
      ...(row.rests ? { rests: true } : {}),
    };
    run("UPDATE suggestions SET from_source=?,what=?,passage=?,place=?,sources=?,undo=?,fingerprint=? WHERE id=?", first.source, JSON.stringify(first.change), first.passage, first.place, row.sources, JSON.stringify(keptUndo), sha256(JSON.stringify([row.id, first.change, first.source, first.passage])), row.id);
  }
  for (const row of p.trimmed) {
    const sources = JSON.parse(row.sources) as Array<{ source: string; change: Change | Tie; passage: string; place: string | null }>, first = sources[0]!;
    // Papers that say one certificate or one tie say it together; of anything else the first one speaks.
    const what = first.change.do === "tie" || first.change.do === "fact" && first.change.kind === "certification" ? Object.assign({}, ...sources.map((one) => one.change).reverse()) as Change | Tie : first.change;
    const skills = [...new Set(sources.flatMap((one) => (one.change as { skills?: string[] }).skills ?? []))];
    if (what.do === "fact" && what.kind === "certification" && skills.length) what.skills = skills;
    const print = sha256(JSON.stringify([row.id, what, first.source, first.passage]));
    run("UPDATE suggestions SET from_source=?,what=?,passage=?,place=json_extract(?,'$'),sources=?,fingerprint=?,undo=CASE state WHEN 'no' THEN undo END WHERE id=?", first.source, JSON.stringify(what), first.passage, JSON.stringify(first.place ?? null), row.sources, print, row.id);
  }
  if (p.suggestions.length) {
    const dropAsideSug = hasTable(db, "evidence_set_aside") ? db.prepare("DELETE FROM evidence_set_aside WHERE suggestion_id = ?") : null;
    const dropSug = db.prepare("DELETE FROM suggestions WHERE id = ?");
    for (const id of p.suggestions) {
      dropAsideSug?.run(id);
      dropSug.run(id);
    }
  }
  if (p.edgesGone.length) {
    const dropEdge = db.prepare("DELETE FROM career_edges WHERE id = ?");
    for (const id of p.edgesGone) dropEdge.run(id);
  }
  if (p.weakerEdges.length && hasTable(db, "career_edges") && hasColumn(db, "career_edges", "confirmation_state")) {
    const weakenEdge = db.prepare("UPDATE career_edges SET confirmation_state = 'proposed' WHERE id = ? AND confirmation_state = 'owner_confirmed'");
    for (const id of p.weakerEdges) weakenEdge.run(id);
  }
  if (p.versionsGone.length) {
    const dropVersion = db.prepare("DELETE FROM career_skill_versions WHERE id = ?");
    for (const id of p.versionsGone) dropVersion.run(id);
  }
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
  const forgottenPageUrls: string[] = [];
  if (p.documents.length) {
    const readMeta = hasTable(db, "twin_meta") ? db.prepare("SELECT value FROM twin_meta WHERE key = ?") : null;
    const readDocName = hasTable(db, "documents") ? db.prepare("SELECT name FROM documents WHERE id = ?") : null;
    for (const document of p.documents) {
      const metaRow = readMeta?.get(`page-url:${document.hash}`) as { value: string } | undefined;
      if (metaRow?.value) forgottenPageUrls.push(metaRow.value);
      const listedRow = readMeta?.get(`page-listed-url:${document.hash}`) as { value: string } | undefined;
      if (listedRow?.value) {
        try {
          const parsed = JSON.parse(listedRow.value);
          if (Array.isArray(parsed)) {
            for (const entry of parsed) if (typeof entry === "string" && entry) forgottenPageUrls.push(entry);
          }
        } catch {
          /* ignore malformed metadata */
        }
      }
      const nameRow = readDocName?.get(document.id) as { name: string } | undefined;
      if (nameRow?.name.startsWith("https://")) forgottenPageUrls.push(nameRow.name);
    }
  }
  for (const document of p.documents) {
    // A page's address and a copy's mark are kept under the document's hash: they go with it.
    for (const mark of ["page-url:", "page-listed-url:", "gigradar-copy:", "read-by-model:"]) ifTable("twin_meta", "DELETE FROM twin_meta WHERE key = ?", `${mark}${document.hash}`);
    ifTable("paper_holds", "DELETE FROM paper_holds WHERE document_id = ?", document.id);
    run("DELETE FROM documents WHERE id = ?", document.id);
  }
  if (p.documents.length) {
    try {
      const dbList = db.prepare("PRAGMA database_list").all() as Array<{ name: string; file: string }>;
      const mainFile = dbList.find((row) => row.name === "main")?.file;
      if (mainFile) {
        const home = path.dirname(mainFile);
        notifyReadingForgot(home);
        if (forgottenPageUrls.length && path.basename(mainFile) === "twin.db") {
          prunePageList(home, forgottenPageUrls);
        }
      }
    } catch {
      /* never abort forgetting */
    }
  }
  if (hasTable(db, "career_facets") && hasColumn(db, "career_facets", "source")) {
    for (const { source } of db.prepare("SELECT DISTINCT source FROM career_facets").all() as Array<{ source: string }>) if (isGone(p, source)) run("DELETE FROM career_facets WHERE source = ?", source);
  }
  forgetJoins(db, p);
  // A fact that lost its only free source is held now, and so is what a join took from it.
  settleFills(db);
  if (certificates) {
    // A no that rested on the forgotten paper goes with it, and a forget is never refused. When the owner has said the
    // same certificate again since, the one they had said no to stays away: it is withdrawn, so there are never two.
    for (const pair of certificateTwins(db)) {
      const back = certificates.twins.has(pair) ? undefined : pair.split("|").map(Number).find((id) => !certificates.shown.has(id));
      if (back === undefined) continue;
      run("UPDATE career_nodes SET invalidated_at = ? WHERE id = ?", new Date().toISOString(), back);
      allGoneLinks.push(`sosia:fact/${back}`, ...(db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${back}`) as Array<{ id: number }>).map((one) => `sosia:evidence/${one.id}`));
    }
  }
  settleOwnerSaw();
  sweepGiven(db);
  settlePrints();
  if (hasTable(db, "find_index")) {
    // One pass over find_index (D89): avoids scanning the FTS5 table once per link without adding a link table.
    const gone = new Set(allGoneLinks);
    const prefixes = p.links.map((link) => `${link}#`);
    const rowids: number[] = [];
    for (const row of db.prepare("SELECT rowid, link FROM find_index").all() as Array<{ rowid: number; link: string }>) {
      if (gone.has(row.link) || prefixes.some((prefix) => row.link.startsWith(prefix))) rowids.push(Number(row.rowid));
    }
    if (rowids.length) {
      const drop = db.prepare("DELETE FROM find_index WHERE rowid = ?");
      for (const rowid of rowids) drop.run(rowid);
    }
    // Merges the index into one piece even when rowids is empty, so earlier FTS5 tombstones (sayNoToTie, takeBack, holds) leave no forgotten words behind.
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
