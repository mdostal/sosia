// The only writer of what the twin holds as true (story so-06). Others
// suggest; a suggestion changes no answer until the owner says yes. A yes
// writes the fact, the passage it came from, "the owner said it" with the
// date, and the index, in one transaction and under the folder's lock. A yes
// can be taken back, to the row; a no is remembered, so the same suggestion
// never comes back. A mirror is never written to.
//
// The graph's own writes only ever raise a fact and never clear a withdrawal,
// so this file sets those columns itself, and keeps what was there before in
// the suggestion's undo.
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { unfinishedRestores } from "./backup.ts";
import { addCareerEvidence, careerNodeKey, upsertCareerNode, type CareerEvidence, type FluencyTier } from "./graph/index.ts";
import { CAREER_NODE_KINDS } from "./graph/schema.ts";
import { assertTwin, BUSY_WAIT_MS, busyAsBusyError, getMeta, openTwin, twinDbPath } from "./home.ts";
import { takeLock } from "./lock.ts";
import type { Level } from "./twin.ts";

const kind = z.enum(CAREER_NODE_KINDS);
const name = z.string().trim().min(1);
const level = z.enum(["entry", "intermediate", "advanced", "expert"]);
export const ChangeSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("fact"), kind, name, summary: z.string().trim().min(1).optional(), from: z.string().optional(), to: z.string().optional() }).strict(),
  z.object({ do: z.literal("level"), kind, name, level }).strict(),
  z.object({ do: z.literal("evidence"), kind, name, stance: z.enum(["affirms", "denies"]) }).strict(),
  // A passed test (so-13): the level it shows, and the test's name. The suggestion's source is the test result's address.
  z.object({ do: z.literal("test"), kind, name, level, test: z.string().trim().min(1).max(200) }).strict(),
]);
export type Change = z.infer<typeof ChangeSchema>;

export interface NewSuggestion {
  /** Where it was read: `sosia:document/<id>`, a link, or a recording's link. */
  source: string;
  change: Change;
  /** The words it was read from. */
  passage: string;
  /** Where in the source, when it is known. */
  place?: string;
}

export type SuggestionState = "waiting" | "yes" | "no";
export interface Suggestion {
  id: number;
  source: string;
  change: Change;
  passage: string;
  place: string | null;
  fingerprint: string;
  state: SuggestionState;
  madeAt: string;
  decidedAt: string | null;
}

/** The level the owner says, as the graph keeps it. */
const TIER_OF: Readonly<Record<Level, FluencyTier>> = { entry: "exposure", intermediate: "working", advanced: "proficient", expert: "architect" };

export class MirrorError extends Error {
  constructor() {
    super("This twin is a mirror: another program owns its records, so nothing is written to it here");
  }
}

/** A decision that cannot be made: no such suggestion, decided already, or a later yes on the same fact. */
export class DecisionError extends Error {
  readonly code: "not_found" | "decided";
  constructor(code: "not_found" | "decided", message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * What makes two suggestions the same: the source, what is to change, the
 * fact's key and, for a level or a piece of evidence, its value. The passage
 * is left out, so the same thing said in other words is the same suggestion.
 */
export function fingerprint(s: Pick<NewSuggestion, "source" | "change">): string {
  const c = s.change;
  const value = c.do === "level" || c.do === "test" ? c.level : c.do === "evidence" ? c.stance : null;
  return createHash("sha256").update(JSON.stringify([s.source.trim(), c.do, c.kind, careerNodeKey(c.kind, c.name), value])).digest("hex");
}

const DOCUMENT = /^sosia:document\/(\d+)$/;
/** Words only; spaces and line breaks do not count. */
const squeeze = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * Runs one write. Refused while a restore is stopped half way, on anything
 * that is not a twin of this format, and on a mirror. Takes the lock, so a
 * restore, backup or import that runs makes it wait: the caller gets a
 * BusyError and nothing was written.
 */
function write<T>(home: string, work: (db: DatabaseSync) => T): T {
  const stopped = (): void => {
    const left = unfinishedRestores(home);
    if (left.length) throw new Error(`A restore was stopped before it finished; nothing was written. ${left[0]!.say}`);
  };
  stopped();
  // An older twin is upgraded first, under its own lock.
  openTwin(home).close();
  const release = takeLock(home, "record");
  try {
    stopped();
    const file = twinDbPath(home);
    // A reader can hold the file for a moment: wait for it, then say what is running, never "database is locked".
    const db = new DatabaseSync(file, { timeout: BUSY_WAIT_MS });
    try {
      return busyAsBusyError(home, () => {
        db.exec("PRAGMA foreign_keys = ON");
        assertTwin(db, file);
        if (getMeta(db, "mode") !== "own") throw new MirrorError();
        db.exec("BEGIN IMMEDIATE");
        const result = work(db);
        db.exec("COMMIT");
        return result;
      });
    } finally {
      if (db.isTransaction) db.exec("ROLLBACK");
      db.close();
    }
  } finally {
    release();
  }
}

/** Keeps a document word for word, so the passages taken from it can be checked. The same text is kept once. */
export function addDocument(home: string, input: { name: string; text: string; file?: string }, opts: { now?: string } = {}): { id: number; link: string } {
  const text = input.text;
  if (!squeeze(text)) throw new Error("The document is empty");
  const hash = createHash("sha256").update(text).digest("hex");
  return write(home, (db) => {
    db.prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (hash) DO NOTHING")
      .run(input.name.trim() || "document", hash, input.file ?? null, text, opts.now ?? new Date().toISOString());
    const { id } = db.prepare("SELECT id FROM documents WHERE hash = ?").get(hash) as { id: number };
    return { id, link: `sosia:document/${id}` };
  });
}

/**
 * Keeps a suggestion until the owner decides. "seen" when the same one was
 * made before, whatever was decided; "refused" on a mirror, or when it comes
 * from a document that does not hold its passage word for word.
 */
export function suggest(home: string, s: NewSuggestion, opts: { now?: string } = {}): "added" | "seen" | "refused" {
  const change = ChangeSchema.parse(s.change);
  const passage = s.passage.trim();
  if (!passage || !s.source.trim()) return "refused";
  const print = fingerprint({ source: s.source, change });
  try {
    return write(home, (db) => {
      const doc = DOCUMENT.exec(s.source.trim());
      if (doc) {
        const row = db.prepare("SELECT text FROM documents WHERE id = ?").get(Number(doc[1])) as { text: string } | undefined;
        if (!row || !squeeze(row.text).includes(squeeze(passage))) return "refused";
      }
      const added = db
        .prepare("INSERT INTO suggestions (from_source, what, passage, place, fingerprint, made_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (fingerprint) DO NOTHING")
        .run(s.source.trim(), JSON.stringify(change), passage, s.place ?? null, print, opts.now ?? new Date().toISOString());
      return Number(added.changes) ? "added" : "seen";
    });
  } catch (error) {
    if (error instanceof MirrorError) return "refused";
    throw error;
  }
}

type SuggestionRow = { id: number; from_source: string; what: string; passage: string; place: string | null; fingerprint: string; state: SuggestionState; undo: string | null; made_at: string; decided_at: string | null };
const toSuggestion = (row: SuggestionRow): Suggestion => ({
  id: row.id,
  source: row.from_source,
  change: ChangeSchema.parse(JSON.parse(row.what)),
  passage: row.passage,
  place: row.place,
  fingerprint: row.fingerprint,
  state: row.state,
  madeAt: row.made_at,
  decidedAt: row.decided_at,
});

/** The suggestions, oldest first. */
export function listSuggestions(db: DatabaseSync, state?: SuggestionState): Suggestion[] {
  const rows = (state
    ? db.prepare("SELECT * FROM suggestions WHERE state = ? ORDER BY id").all(state)
    : db.prepare("SELECT * FROM suggestions ORDER BY id").all()) as unknown as SuggestionRow[];
  return rows.map(toSuggestion);
}

type Row = Record<string, string | number | null>;
/** What a yes changed, kept in the suggestion until it is taken back. */
interface Marked {
  id: number;
  owner_confirmed: number;
  stance: string | null;
}

interface Undo {
  /** Counts every yes, so a yes taken back knows whether a later one changed the same fact. */
  seq: number;
  nodeId: number;
  /** The fact's row before the yes; null when the yes made it. */
  node: Row | null;
  yes: Row | null;
  /** The evidence the yes added: all a take-back removes. */
  added?: number[];
  /** Evidence that was there before and that the yes marked, as it was. No passages: a held passage must not live on here. */
  marked?: Marked[];
  /** Written before `added`: every piece of evidence before the yes, passages included. Read only to take an old yes back. */
  evidence?: Row[];
  /** What the yes set aside. */
  setAside: number[];
  change: Change;
}

const one = (db: DatabaseSync, sql: string, ...args: Array<string | number | null>): Row | null => {
  const row = db.prepare(sql).get(...args) as Row | undefined;
  return row ? { ...row } : null;
};
const many = (db: DatabaseSync, sql: string, ...args: Array<string | number | null>): Row[] => (db.prepare(sql).all(...args) as Row[]).map((row) => ({ ...row }));

function waitingRow(db: DatabaseSync, id: number): SuggestionRow {
  const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
  if (!row) throw new DecisionError("not_found", `No suggestion ${id}`);
  if (row.state !== "waiting") throw new DecisionError("decided", `Suggestion ${id} was decided already (${row.state})`);
  return row;
}

/** The kind of source a passage comes from: a document, or what the fact already says of that source. */
function sourceKindOf(db: DatabaseSync, target: string, source: string): CareerEvidence["sourceKind"] {
  if (DOCUMENT.test(source)) return "document";
  const known = db.prepare("SELECT source_kind FROM career_evidence WHERE target = ? AND source = ? ORDER BY id LIMIT 1").get(target, source) as { source_kind: CareerEvidence["sourceKind"] } | undefined;
  return known?.source_kind ?? "document";
}

/** Puts one fact and its evidence back in the index by the rules of indexFacts (import-gigradar.ts). */
function reindex(db: DatabaseSync, nodeId: number, evidenceIds: Iterable<number>): void {
  const links = [`sosia:fact/${nodeId}`, ...[...evidenceIds].map((id) => `sosia:evidence/${id}`)];
  const drop = db.prepare("DELETE FROM find_index WHERE link = ?");
  for (const link of links) drop.run(link);
  db.prepare("INSERT INTO find_index (text, link, kind) SELECT name || ' ' || COALESCE(summary, ''), 'sosia:fact/' || id, 'fact' FROM career_nodes WHERE id = ? AND invalidated_at IS NULL").run(nodeId);
  db.prepare(
    `INSERT INTO find_index (text, link, kind)
       SELECT e.passage, 'sosia:evidence/' || e.id, 'evidence' FROM career_evidence e
       WHERE e.target = ? AND e.id NOT IN (SELECT evidence_id FROM held_evidence)
         AND NOT EXISTS (SELECT 1 FROM career_nodes n WHERE n.id = ? AND n.invalidated_at IS NOT NULL)`,
  ).run(`node:${nodeId}`, nodeId);
}

const said = (change: Change): string => {
  switch (change.do) {
    case "level":
      return `${change.name} at ${change.level} level`;
    case "test":
      return `${change.name} at ${change.level} level, shown by a passed test (${change.test})`;
    case "evidence":
      return `${change.name}: ${change.stance === "denies" ? "no" : "yes"}`;
    case "fact":
      return change.name;
  }
};

function acceptOne(db: DatabaseSync, row: SuggestionRow, change: Change, now: string): { id: number; link: string } {
  const key = careerNodeKey(change.kind, change.name);
  const before = one(db, "SELECT * FROM career_nodes WHERE kind = ? AND key = ?", change.kind, key);
  const target = before ? `node:${Number(before.id)}` : null;
  const evidenceBefore = target ? (many(db, "SELECT id, owner_confirmed, stance FROM career_evidence WHERE target = ? ORDER BY id", target) as unknown as Marked[]) : [];
  const yesBefore = before ? one(db, "SELECT * FROM owner_yes WHERE node_id = ?", Number(before.id)) : null;
  const denies = change.do === "evidence" && change.stance === "denies";

  const node = upsertCareerNode(
    {
      kind: change.kind,
      name: change.name,
      ...(change.do === "fact" ? { summary: change.summary ?? null, validFrom: change.from ?? null, validTo: change.to ?? null } : {}),
      ...(change.do === "level" || change.do === "test" ? { fluencyTier: TIER_OF[change.level] } : {}),
      confirmationState: "owner_confirmed",
    },
    { db, now },
  );
  // The graph never clears a withdrawal: the owner's yes does.
  db.prepare("UPDATE career_nodes SET invalidated_at = NULL, confirmation_state = 'owner_confirmed', updated_at = ? WHERE id = ?").run(now, node.id);
  const on = { nodeId: node.id };
  const nodeTarget = `node:${node.id}`;
  addCareerEvidence(on, { sourceKind: change.do === "test" ? "test" : sourceKindOf(db, nodeTarget, row.from_source), source: row.from_source, passage: row.passage, ownerConfirmed: true, stance: change.do === "evidence" ? change.stance : null }, { db, now });
  addCareerEvidence(on, { sourceKind: "owner", source: `sosia:suggestion/${row.id}`, passage: `The owner said it on ${now.slice(0, 10)}: ${said(change)}.`, stance: denies ? "denies" : "affirms" }, { db, now });
  db.prepare("INSERT INTO owner_yes (node_id, said_at, fluency_tier) VALUES (?, ?, ?) ON CONFLICT (node_id) DO UPDATE SET said_at = excluded.said_at, fluency_tier = excluded.fluency_tier")
    .run(node.id, now, (db.prepare("SELECT fluency_tier FROM career_nodes WHERE id = ?").get(node.id) as { fluency_tier: string | null }).fluency_tier);

  // Two sources that disagree: the owner's yes picks this one. The others still open; they no longer count.
  const against = (db.prepare("SELECT id, stance FROM career_evidence WHERE target = ? AND source <> ? AND source <> ? AND id NOT IN (SELECT evidence_id FROM evidence_set_aside)").all(nodeTarget, row.from_source, `sosia:suggestion/${row.id}`) as Array<{ id: number; stance: string | null }>)
    .filter((item) => (denies ? item.stance !== "denies" : item.stance === "denies"))
    .map((item) => item.id);
  const aside = db.prepare("INSERT INTO evidence_set_aside (evidence_id, suggestion_id, at) VALUES (?, ?, ?)");
  for (const id of against) aside.run(id, row.id, now);

  const after = (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(nodeTarget) as Array<{ id: number }>).map((item) => item.id);
  reindex(db, node.id, after);

  const seq = Number((db.prepare("SELECT COALESCE(MAX(json_extract(undo, '$.seq')), 0) + 1 AS seq FROM suggestions").get() as { seq: number }).seq);
  const had = new Map(evidenceBefore.map((item) => [Number(item.id), item]));
  const added = after.filter((item) => !had.has(item));
  const afterRows = new Map((many(db, "SELECT id, owner_confirmed, stance FROM career_evidence WHERE target = ?", nodeTarget) as unknown as Marked[]).map((item) => [Number(item.id), item]));
  const marked = evidenceBefore.filter((item) => {
    const later = afterRows.get(Number(item.id));
    return later && (later.owner_confirmed !== item.owner_confirmed || later.stance !== item.stance);
  });
  const undo: Undo = { seq, nodeId: node.id, node: before, yes: yesBefore, added, marked, setAside: against, change };
  db.prepare("UPDATE suggestions SET state = 'yes', decided_at = ?, undo = ? WHERE id = ?").run(now, JSON.stringify(undo), row.id);
  return { id: row.id, link: `sosia:fact/${node.id}` };
}

/**
 * The owner's yes, to one or more suggestions, in one transaction. `change`
 * is the owner's own wording of a single suggestion, used in its place.
 * `refuse`: waiting suggestions on the other side of a dispute, given a no
 * in the same transaction.
 */
export function accept(home: string, ids: readonly number[], opts: { change?: Change; refuse?: readonly number[]; now?: string } = {}): Array<{ id: number; link: string }> {
  if (opts.change && ids.length !== 1) throw new Error("A change of wording is for one suggestion at a time");
  const refused = opts.refuse ?? [];
  if (refused.some((id) => ids.includes(id))) throw new Error("A suggestion cannot get a yes and a no at once");
  const override = opts.change ? ChangeSchema.parse(opts.change) : null;
  const now = opts.now ?? new Date().toISOString();
  return write(home, (db) => {
    // The other side of a dispute that was still waiting: a no in the same transaction, so the dispute is settled at once.
    for (const id of refused) {
      waitingRow(db, id);
      db.prepare("UPDATE suggestions SET state = 'no', decided_at = ? WHERE id = ?").run(now, id);
    }
    return ids.map((id) => {
      const row = waitingRow(db, id);
      return acceptOne(db, row, override ?? ChangeSchema.parse(JSON.parse(row.what)), now);
    });
  });
}

/** The owner's no. Kept with its fingerprint, so the same suggestion never comes back. */
export function refuse(home: string, ids: readonly number[], opts: { now?: string } = {}): void {
  const now = opts.now ?? new Date().toISOString();
  write(home, (db) => {
    for (const id of ids) {
      waitingRow(db, id);
      db.prepare("UPDATE suggestions SET state = 'no', decided_at = ? WHERE id = ?").run(now, id);
    }
  });
}

function putBack(db: DatabaseSync, table: string, row: Row): void {
  const columns = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).run(...columns.map((c) => row[c] ?? null));
}

/** Takes a yes back: every row it changed is as it was before, and the suggestion waits again. */
export function takeBack(home: string, id: number): void {
  write(home, (db) => {
    const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
    if (!row) throw new DecisionError("not_found", `No suggestion ${id}`);
    if (row.state !== "yes" || !row.undo) throw new DecisionError("decided", `Suggestion ${id} has no yes to take back`);
    const undo = JSON.parse(row.undo) as Undo;
    const later = db.prepare("SELECT id FROM suggestions WHERE state = 'yes' AND id <> ? AND json_extract(undo, '$.nodeId') = ? AND json_extract(undo, '$.seq') > ? LIMIT 1").get(id, undo.nodeId, undo.seq) as { id: number } | undefined;
    if (later) throw new DecisionError("decided", `A later yes (suggestion ${later.id}) changed the same fact; take that one back first`);

    const target = `node:${undo.nodeId}`;
    const now = (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(target) as Array<{ id: number }>).map((item) => item.id);
    // Only what the yes did is undone. Evidence the owner removed since stays removed; nothing is put back.
    const before = new Set((undo.evidence ?? []).map((evidence) => Number(evidence.id)));
    const added = undo.added ?? now.filter((evidenceId) => !before.has(evidenceId));
    const marked = undo.marked ?? (undo.evidence ?? []).map((evidence) => ({ id: Number(evidence.id), owner_confirmed: Number(evidence.owner_confirmed), stance: (evidence.stance as string | null) ?? null }));
    db.prepare("DELETE FROM evidence_set_aside WHERE suggestion_id = ?").run(id);
    const drop = db.prepare("DELETE FROM career_evidence WHERE id = ? AND target = ?");
    for (const evidenceId of added) drop.run(evidenceId, target);
    const unmark = db.prepare("UPDATE career_evidence SET owner_confirmed = ?, stance = ? WHERE id = ? AND target = ?");
    for (const item of marked) unmark.run(item.owner_confirmed, item.stance, item.id, target);
    db.prepare("DELETE FROM owner_yes WHERE node_id = ?").run(undo.nodeId);
    if (undo.yes) putBack(db, "owner_yes", undo.yes);
    if (undo.node) {
      const { id: nodeId, ...fields } = undo.node;
      const columns = Object.keys(fields);
      db.prepare(`UPDATE career_nodes SET ${columns.map((c) => `"${c}" = ?`).join(", ")} WHERE id = ?`).run(...columns.map((c) => fields[c] ?? null), nodeId ?? undo.nodeId);
    } else {
      db.prepare("DELETE FROM career_nodes WHERE id = ?").run(undo.nodeId);
    }
    reindex(db, undo.nodeId, now);
    db.prepare("UPDATE suggestions SET state = 'waiting', decided_at = NULL, undo = NULL WHERE id = ?").run(id);
  });
}
