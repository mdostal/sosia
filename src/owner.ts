// The owner's own reads: everything in the twin, a page at a time. For the
// owner's eyes only. Never offered through src/mcp.ts or to a model. All of
// it only reads. A held piece shows its link, date and reason. Its words come
// back only when the owner asks for them on purpose (`show`).
import type { DatabaseSync } from "node:sqlite";

import { computeFreshness, getCareerNode, type CareerEvidence, type CareerNode, type CareerNodeKind, type ConfirmationState, type FluencyTier, type Freshness } from "./graph/index.ts";
import { evidenceHold, originOf, recordingHold, type Origin } from "./held.ts";
import { getMeta } from "./home.ts";
import { holdReason, isOwner, parseTranscript, type Turn } from "./recordings.ts";
import { clock, PROOF_MEANS, standings, type Level, type Proof, type Standing } from "./twin.ts";

/** A page of a list. Pass `next` back as `after` for the page after it; null means this was the last. */
export interface Page<T> {
  items: T[];
  next: string | null;
}
interface Paging {
  after?: string;
  limit?: number;
}

const LEVELS: Record<FluencyTier, Level | null> = { exposure: "entry", working: "intermediate", proficient: "advanced", architect: "expert", rusty: null };

const limitOf = (limit: number | undefined): number => Math.min(Math.max(Math.trunc(limit ?? 50), 1), 200);
/** Pages go by id, so a page never repeats or skips a row, whatever is filtered. */
function afterOf(after: string | undefined): number {
  if (after === undefined) return 0;
  if (!/^\d+$/.test(after)) throw new Error(`Not a cursor from this list: ${after}`);
  return Number(after);
}
function page<T>(rows: T[], limit: number, idOf: (row: T) => number): Page<T> {
  const items = rows.slice(0, limit);
  return { items, next: rows.length > limit ? String(idOf(items[items.length - 1]!)) : null };
}

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
const idOfLink = (value: number | string, kind: "fact" | "recording"): number | null => {
  if (typeof value === "number") return Number.isInteger(value) ? value : null;
  const match = new RegExp(`^sosia:${kind}/(\\d+)$`).exec(value.trim());
  return match ? Number(match[1]) : null;
};
const like = (text: string): string => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export interface FactRow {
  link: string;
  kind: CareerNodeKind;
  name: string;
  summary: string | null;
  level: Level | null;
  confirmation: ConfirmationState;
  confirmed: boolean;
  withdrawn: boolean;
  validFrom: string | null;
  validTo: string | null;
  lastPracticedAt: string | null;
  /** How far it stands, as prove() says it: proof, what that proof means and the answer. Never one number. */
  proof: Proof;
  proofMeans: string;
  answer: Standing["answer"];
  /** Computed on read; a null score is unknown, never forgotten. */
  fresh: Freshness;
  /** Evidence on the fact itself that may be shown, and how many pieces are held. */
  evidence: number;
  held: number;
}

/** Every fact, withdrawn ones too, marked. `waiting`: current facts without the owner's yes. `text`: in the name or summary. */
export function listFacts(db: DatabaseSync, opts: Paging & { kind?: CareerNodeKind; waiting?: boolean; text?: string } = {}): Page<FactRow> {
  const limit = limitOf(opts.limit);
  const where = ["n.id > ?"];
  const args: Array<string | number> = [afterOf(opts.after)];
  if (opts.kind) {
    where.push("n.kind = ?");
    args.push(opts.kind);
  }
  if (opts.waiting) where.push("n.invalidated_at IS NULL AND n.confirmation_state <> 'owner_confirmed'");
  if (opts.text?.trim()) {
    where.push("(n.name LIKE ? ESCAPE '\\' OR COALESCE(n.summary, '') LIKE ? ESCAPE '\\')");
    args.push(like(opts.text.trim()), like(opts.text.trim()));
  }
  const rows = db
    .prepare(
      `SELECT n.id, n.kind, n.name, n.summary, n.fluency_tier, n.confirmation_state, n.invalidated_at, n.valid_from, n.valid_to, n.last_practiced_at,
         (SELECT count(*) FROM career_evidence e WHERE e.target = 'node:' || n.id AND e.id NOT IN (SELECT evidence_id FROM held_evidence)) AS shown,
         (SELECT count(*) FROM career_evidence e WHERE e.target = 'node:' || n.id AND e.id IN (SELECT evidence_id FROM held_evidence)) AS held
       FROM career_nodes n WHERE ${where.join(" AND ")} ORDER BY n.id LIMIT ?`,
    )
    .all(...args, limit + 1) as Array<{
    id: number;
    kind: CareerNodeKind;
    name: string;
    summary: string | null;
    fluency_tier: FluencyTier | null;
    confirmation_state: ConfirmationState;
    invalidated_at: string | null;
    valid_from: string | null;
    valid_to: string | null;
    last_practiced_at: string | null;
    shown: number;
    held: number;
  }>;
  const nodes = rows.slice(0, limit).flatMap((row) => getCareerNode(row.id, { db }) ?? []) as CareerNode[];
  const standing = standings(db, nodes);
  const now = new Date();
  const facts = rows.map((row) => {
    const stands = standing.get(row.id);
    const proof = stands?.proof ?? 0;
    return {
      link: `sosia:fact/${row.id}`,
      kind: row.kind,
      name: row.name,
      summary: row.summary,
      level: row.fluency_tier ? LEVELS[row.fluency_tier] : null,
      confirmation: row.confirmation_state,
      confirmed: row.confirmation_state === "owner_confirmed",
      withdrawn: row.invalidated_at !== null,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      lastPracticedAt: row.last_practiced_at,
      proof,
      proofMeans: PROOF_MEANS[proof],
      answer: stands?.answer ?? (row.invalidated_at ? "withdrawn" : "not proven yet"),
      fresh: computeFreshness({ fluencyTier: row.fluency_tier, lastPracticedAt: row.last_practiced_at, validTo: row.valid_to }, now),
      evidence: Number(row.shown),
      held: Number(row.held),
    };
  });
  return page(facts, limit, (fact) => Number(fact.link.split("/")[1]));
}

export interface EvidenceRow {
  link: string;
  /** The fact it hangs on (also through a version or a link of it), or its raw target. */
  fact: string;
  from: CareerEvidence["sourceKind"];
  date: string;
  /** Why it is held, or null. A held piece gives no source, origin or words. */
  held: string | null;
  source: string | null;
  origin: Origin | null;
  says: string | null;
  stance: CareerEvidence["stance"];
  ownerConfirmed: boolean;
}

/** Every piece of evidence. `fact`: only what hangs on that fact, its versions or its links. */
export function listEvidence(db: DatabaseSync, opts: Paging & { fact?: number | string } = {}): Page<EvidenceRow> {
  const limit = limitOf(opts.limit);
  const where = ["e.id > ?"];
  const args: Array<string | number> = [afterOf(opts.after)];
  if (opts.fact !== undefined) {
    const id = idOfLink(opts.fact, "fact");
    if (id === null) throw new Error(`Not a fact link: ${String(opts.fact)}`);
    // Bound as text: node:sqlite binds a number as REAL, and 'node:' || 9 is 'node:9.0'.
    where.push(`(e.target = 'node:' || ?
      OR e.target IN (SELECT 'version:' || v.id FROM career_skill_versions v WHERE v.skill_id = ?)
      OR e.target IN (SELECT 'edge:' || g.id FROM career_edges g WHERE g.from_id = ? OR g.to_id = ?))`);
    args.push(String(id), id, id, id);
  }
  const rows = db.prepare(`SELECT e.* FROM career_evidence e WHERE ${where.join(" AND ")} ORDER BY e.id LIMIT ?`).all(...args, limit + 1) as Array<{
    id: number;
    target: string;
    source_kind: CareerEvidence["sourceKind"];
    source: string;
    passage: string;
    owner_confirmed: number;
    stance?: CareerEvidence["stance"];
    created_at: string;
  }>;
  const factOf = (target: string): string => {
    const [kind, raw] = target.split(":");
    const id = Number(raw);
    if (kind === "node") return `sosia:fact/${id}`;
    if (kind === "version") {
      const row = db.prepare("SELECT skill_id FROM career_skill_versions WHERE id = ?").get(id) as { skill_id: number } | undefined;
      if (row) return `sosia:fact/${row.skill_id}`;
    }
    if (kind === "edge") {
      const row = db.prepare("SELECT from_id FROM career_edges WHERE id = ?").get(id) as { from_id: number } | undefined;
      if (row) return `sosia:fact/${row.from_id}`;
    }
    return target;
  };
  const items = rows.map((row): EvidenceRow => {
    const held = evidenceHold(db, row.id);
    return {
      link: `sosia:evidence/${row.id}`,
      fact: factOf(row.target),
      from: row.source_kind,
      date: row.created_at,
      held,
      source: held ? null : row.source,
      origin: held ? null : originOf(db, { source: row.source, sourceKind: row.source_kind }),
      says: held ? null : row.passage,
      stance: row.stance ?? null,
      ownerConfirmed: row.owner_confirmed === 1,
    };
  });
  return page(items, limit, (row) => Number(row.link.split("/")[1]));
}

interface EpisodeRow {
  id: number;
  source: string;
  title: string;
  occurred_at: string;
  body: string;
  metadata: string;
}
const EPISODE = "SELECT id, source, title, occurred_at, body, metadata FROM episodes";

const ownerNames = (db: DatabaseSync): string[] => {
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
function recordingOf(db: DatabaseSync, row: EpisodeRow, names: () => string[]): { turns: Array<Turn & { own: boolean }>; held: string | null } {
  const stored = db.prepare("SELECT seq, at_seconds, speaker, text, own FROM passages WHERE recording_id = ? ORDER BY seq").all(row.id) as Array<{
    at_seconds: number | null;
    speaker: string;
    text: string;
    own: number;
  }>;
  const checked = row.source === "circleback";
  if (checked) {
    return { turns: stored.map((turn) => ({ atSeconds: turn.at_seconds, speaker: turn.speaker, text: turn.text, own: turn.own === 1 })), held: recordingHold(db, row.id) ?? (stored.length ? null : "no transcript") };
  }
  const owners = names();
  const turns = parseTranscript(row.body);
  return { turns: turns.map((turn) => ({ ...turn, own: isOwner(turn.speaker, owners) })), held: recordingHold(db, row.id) ?? holdReason(row.title, turns, owners) };
}

const urlOf = (metadata: string): string | null => {
  try {
    const url = (JSON.parse(metadata) as { url?: unknown }).url;
    return typeof url === "string" ? url : null;
  } catch {
    return null;
  }
};

export type RecordingRow =
  | { link: string; source: string; date: string; held: string }
  | { link: string; source: string; date: string; held: null; title: string; url: string | null; turns: number; ownTurns: number };

/** Every recording, from every source. A held one gives its link, date and reason only; its title can be the private part. */
export function listRecordings(db: DatabaseSync, opts: Paging & { held?: boolean } = {}): Page<RecordingRow> {
  const limit = limitOf(opts.limit);
  if (!hasTable(db, "episodes")) return { items: [], next: null };
  let names: string[] | null = null;
  const lazyNames = () => (names ??= ownerNames(db));
  const items: RecordingRow[] = [];
  let more = false;
  for (const row of db.prepare(`${EPISODE} WHERE id > ? ORDER BY id`).iterate(afterOf(opts.after)) as Iterable<EpisodeRow>) {
    const { turns, held } = recordingOf(db, row, lazyNames);
    if (opts.held !== undefined && opts.held !== (held !== null)) continue;
    if (items.length === limit) {
      more = true;
      break;
    }
    const base = { link: `sosia:recording/${row.id}`, source: row.source, date: row.occurred_at };
    items.push(held ? { ...base, held } : { ...base, held: null, title: row.title, url: urlOf(row.metadata), turns: turns.length, ownTurns: turns.filter((turn) => turn.own).length });
  }
  return { items, next: more ? items[items.length - 1]!.link.split("/")[1]! : null };
}

export interface RecordingTurn {
  link: string;
  at: string | null;
  speaker: string;
  owner: boolean;
  text: string;
}
export type Recording =
  | { link: string; source: string; date: string; held: string; turns: null }
  | { link: string; source: string; date: string; held: string | null; title: string; url: string | null; turns: RecordingTurn[]; text?: string };

/**
 * A whole recording, every turn. A held one opens to its link, date and
 * reason, unless the owner asks to see it (`show`), and then its words come
 * back as well. A recording without a transcript gives its text.
 */
export function readRecording(db: DatabaseSync, id: number | string, opts: { show?: boolean } = {}): Recording | null {
  const recordingId = idOfLink(id, "recording");
  if (recordingId === null) throw new Error(`Not a recording link: ${String(id)}`);
  if (!hasTable(db, "episodes")) return null;
  const row = db.prepare(`${EPISODE} WHERE id = ?`).get(recordingId) as EpisodeRow | undefined;
  if (!row) return null;
  const { turns, held } = recordingOf(db, row, () => ownerNames(db));
  const link = `sosia:recording/${row.id}`;
  if (held && !opts.show) return { link, source: row.source, date: row.occurred_at, held, turns: null };
  return {
    link,
    source: row.source,
    date: row.occurred_at,
    held,
    title: row.title,
    url: urlOf(row.metadata),
    turns: turns.map((turn, seq) => ({ link: `${link}#turn=${seq}`, at: turn.atSeconds === null ? null : clock(turn.atSeconds), speaker: turn.speaker, owner: turn.own, text: turn.text })),
    ...(turns.length ? {} : { text: row.body }),
  };
}

export interface WaitingRow {
  id: number;
  link: string;
  kind: string;
  /** null when it came from a held recording: the suggestion can repeat what is held. */
  label: string | null;
  date: string;
  from: string | null;
  held: string | null;
}

/** Suggestions that wait for the owner's yes. Nothing here is true yet. */
export function listWaiting(db: DatabaseSync, opts: Paging = {}): Page<WaitingRow> {
  const limit = limitOf(opts.limit);
  if (!hasTable(db, "consolidation_proposals")) return { items: [], next: null };
  const rows = db
    .prepare("SELECT id, episode_id, kind, label, created_at FROM consolidation_proposals WHERE status = 'proposed' AND id > ? ORDER BY id LIMIT ?")
    .all(afterOf(opts.after), limit + 1) as Array<{ id: number; episode_id: number | null; kind: string; label: string; created_at: string }>;
  const episode = hasTable(db, "episodes") ? db.prepare(`${EPISODE} WHERE id = ?`) : null;
  const items = rows.map((row): WaitingRow => {
    const recording = row.episode_id === null ? undefined : (episode?.get(row.episode_id) as EpisodeRow | undefined);
    const held = recording ? recordingOf(db, recording, () => ownerNames(db)).held : null;
    return { id: row.id, link: `suggestion/${row.id}`, kind: row.kind, label: held ? null : row.label, date: row.created_at, from: recording ? `sosia:recording/${recording.id}` : null, held };
  });
  return page(items, limit, (row) => row.id);
}
