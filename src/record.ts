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
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { unfinishedRestores } from "./backup.ts";
import { forgottenIn, ForgottenError } from "./choices.ts";
import { COMMIT, commitKey } from "./commit-link.ts";
import { addCareerEvidence, careerNodeKey, invalidateCareerNode, upsertCareerNode, type CareerEvidence, type FluencyTier } from "./graph/index.ts";
import { CAREER_NODE_KINDS } from "./graph/schema.ts";
import { assertTwin, BUSY_WAIT_MS, busyAsBusyError, getMeta, openTwin, twinDbPath } from "./home.ts";
import { choicesOf, metadataOf, reindexRecording, CHECKED_SQL, type Choices } from "./index-recordings.ts";
import { takeLock } from "./lock.ts";
import { readFile, ReadError, type Read } from "./material/read.ts";
import { readTranscript, recordingPrint, writeTranscript } from "./recordings.ts";
import type { Level } from "./twin.ts";
import { sayYes } from "./yes.ts";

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

/** A document, or one line of it (1 is the first). */
export const DOCUMENT = /^sosia:document\/(\d+)(?:#line=(\d+))?$/;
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
export function addDocument(home: string, input: { name: string; text: string; file?: string }, opts: { now?: string } = {}): { id: number; link: string; added: boolean } {
  const text = input.text;
  if (!squeeze(text)) throw new Error("The document is empty");
  const hash = createHash("sha256").update(text).digest("hex");
  keptOut(home, "document", [hash]);
  return write(home, (db) => {
    const added = db
      .prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (hash) DO NOTHING")
      .run(input.name.trim() || "document", hash, input.file ?? null, text, opts.now ?? new Date().toISOString());
    const { id } = db.prepare("SELECT id FROM documents WHERE hash = ?").get(hash) as { id: number };
    return { id, link: `sosia:document/${id}`, added: Number(added.changes) > 0 };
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
      const commit = COMMIT.exec(s.source.trim());
      if (commit) {
        const row = db.prepare("SELECT text FROM documents WHERE hash = ?").get(commitKey(commit[1]!)) as { text: string } | undefined;
        if (!row || !squeeze(row.text).includes(squeeze(passage))) return "refused";
        if (commit[2] && (Number(commit[2]) < 1 || Number(commit[2]) > row.text.split("\n").length)) return "refused";
      }
      if (doc) {
        const row = db.prepare("SELECT text FROM documents WHERE id = ?").get(Number(doc[1])) as { text: string } | undefined;
        if (!row || !squeeze(row.text).includes(squeeze(passage))) return "refused";
        if (doc[2] && (Number(doc[2]) < 1 || Number(doc[2]) > row.text.split("\n").length)) return "refused";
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
  // A commit is something to show (proof 3).
  if (COMMIT.test(source)) return "repo";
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

function acceptOne(db: DatabaseSync, row: SuggestionRow, change: Change, now: string, answer?: string): { id: number; link: string } {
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
  addCareerEvidence(on, { sourceKind: "owner", source: `sosia:suggestion/${row.id}`, passage: `The owner said it on ${now.slice(0, 10)}: ${said(change)}.${answer ? ` In their words: "${answer}"` : ""}`, stance: denies ? "denies" : "affirms" }, { db, now });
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

/** One yes in decide(): a suggestion, and the owner's own wording of it when they changed it. */
export interface Decision {
  id: number;
  change?: Change;
}

/** What the owner's answer may hold, as evidence, at most. */
export const SAID_MAX = 4000;

/**
 * Many yeses and nos in one transaction (story so-05): all are written, or
 * none. `said` is the owner's answer in their own words; each yes keeps it as
 * the owner's evidence. A change of wording stays on the same fact: same kind,
 * same name. A suggestion cannot get a yes and a no at once, and none is
 * decided twice.
 */
export function decide(home: string, input: { yes: readonly Decision[]; no?: readonly number[]; said?: string; now?: string }): { yes: Array<{ id: number; link: string }>; no: number[] } {
  const no = [...(input.no ?? [])];
  const yesIds = input.yes.map((item) => item.id);
  if (new Set([...yesIds, ...no]).size !== yesIds.length + no.length) throw new Error("A suggestion cannot get a yes and a no at once");
  const said = input.said?.trim().slice(0, SAID_MAX) || undefined;
  const now = input.now ?? new Date().toISOString();
  const changes = input.yes.map((item) => (item.change ? ChangeSchema.parse(item.change) : null));
  return write(home, (db) => {
    for (const id of no) {
      waitingRow(db, id);
      db.prepare("UPDATE suggestions SET state = 'no', decided_at = ? WHERE id = ?").run(now, id);
    }
    const yes = input.yes.map((item, i) => {
      const row = waitingRow(db, item.id);
      const own = ChangeSchema.parse(JSON.parse(row.what));
      const change = changes[i];
      if (change && (change.kind !== own.kind || careerNodeKey(change.kind, change.name) !== careerNodeKey(own.kind, own.name))) {
        throw new Error(`A change of wording must stay on the same fact (suggestion ${item.id})`);
      }
      return acceptOne(db, row, change ?? own, now, said);
    });
    return { yes, no };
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

/** A fact that waits for the owner: there, not withdrawn, and without their yes. */
function waitingFact(db: DatabaseSync, nodeId: number): { id: number; name: string } {
  const node = db.prepare("SELECT id, name, confirmation_state, invalidated_at FROM career_nodes WHERE id = ?").get(nodeId) as { id: number; name: string; confirmation_state: string; invalidated_at: string | null } | undefined;
  if (!node) throw new DecisionError("not_found", `No fact ${nodeId}`);
  if (node.invalidated_at) throw new DecisionError("decided", `Fact ${nodeId} was said no to already`);
  if (node.confirmation_state === "owner_confirmed") throw new DecisionError("decided", `Fact ${nodeId} has the owner's yes already`);
  return { id: Number(node.id), name: node.name };
}

/**
 * The owner's yes to a fact that waits (one a document or an import put in
 * the record without their yes). It covers the fact as it stands: its level
 * and the evidence attached. "The owner said it" is added with the date.
 */
export function sayYesToFact(home: string, nodeId: number, opts: { now?: string } = {}): { link: string } {
  const now = opts.now ?? new Date().toISOString();
  return write(home, (db) => {
    const node = waitingFact(db, nodeId);
    sayYes(db, node.id, { now });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "owner", source: `sosia:fact/${node.id}`, passage: `The owner said it on ${now.slice(0, 10)}: ${node.name}.`, stance: "affirms" }, { db, now });
    reindex(db, node.id, (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${node.id}`) as Array<{ id: number }>).map((item) => item.id));
    return { link: `sosia:fact/${node.id}` };
  });
}

/**
 * The owner's no to a fact that waits. The fact is withdrawn, not removed:
 * its row and evidence stay, it leaves the index and every answer, and an
 * import that finds it again never brings it back (the graph never clears a
 * withdrawal; only the owner's yes to a suggestion does).
 */
export function sayNoToFact(home: string, nodeId: number, opts: { now?: string } = {}): void {
  const now = opts.now ?? new Date().toISOString();
  write(home, (db) => {
    const node = waitingFact(db, nodeId);
    invalidateCareerNode(node.id, {}, { db, now });
    reindex(db, node.id, (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(`node:${node.id}`) as Array<{ id: number }>).map((item) => item.id));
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

// ---- Material the owner adds (story ap-09) ----

/** The original files the owner added, kept under the twin's folder by their hash. */
export const FILES_DIR = "files";
const EXTENSIONS = new Set([".pdf", ".docx", ".txt", ".md", ".vtt", ".srt", ".text"]);

/** Only the file's own name: a folder it came from can say more than the owner meant to. */
export const fileName = (name: string): string => path.basename(name.replaceAll("\\", "/")).trim().slice(0, 200) || "document";

/** Keeps the original bytes once, as files/<sha256><ext>, and gives that name back. */
function keptName(hash: string, name: string, read: Read): string {
  const ext = path.extname(name).toLowerCase();
  return `${hash}${EXTENSIONS.has(ext) ? ext : read.kind === "pdf" ? ".pdf" : read.kind === "docx" ? ".docx" : ".txt"}`;
}

function writeKept(home: string, kept: string, bytes: Uint8Array): void {
  const dir = path.join(home, FILES_DIR);
  const file = path.join(dir, kept);
  if (fs.existsSync(file)) return;
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, bytes, { mode: 0o600 });
  fs.renameSync(part, file);
}

export type Added =
  | { as: "document"; link: string; id: number; name: string; added: boolean; lines: number; pages: number | null; note: "no text" | null }
  | { as: "recording"; link: string; id: number; name: string; added: boolean; turns: number; held: string | null; searchable: number };

/**
 * Adds one file the owner gave: its text comes out, the file is kept under
 * files/, and it becomes a document, or a recording when it is a transcript.
 * The same file twice is one document. A PDF without text is kept, and says
 * so. Throws a ReadError that says why when the file cannot be read.
 */
export async function addFile(home: string, input: { name: string; bytes: Uint8Array; as?: "document" | "transcript"; date?: string }, opts: { now?: string } = {}): Promise<Added> {
  const name = fileName(input.name);
  const read = await readFile(name, input.bytes);
  const hash = createHash("sha256").update(input.bytes).digest("hex");
  const kept = keptName(hash, name, read);
  if (input.as === "transcript") return addTranscript(home, { name, text: read.text, file: kept, bytes: input.bytes, ...(input.date ? { date: input.date } : {}) }, opts);
  keptOut(home, "document", [hash, createHash("sha256").update(read.text).digest("hex")]);
  return write(home, (db) => {
    const now = opts.now ?? new Date().toISOString();
    writeKept(home, kept, input.bytes);
    const added = db.prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (hash) DO NOTHING").run(name, hash, kept, read.text, now);
    const row = db.prepare("SELECT id, name, text FROM documents WHERE hash = ?").get(hash) as { id: number; name: string; text: string };
    return {
      as: "document",
      link: `sosia:document/${row.id}`,
      id: Number(row.id),
      name: row.name,
      added: Number(added.changes) > 0,
      lines: row.text ? row.text.split("\n").length : 0,
      pages: read.pages,
      note: row.text.trim() ? null : "no text",
    };
  });
}

/**
 * Adds a transcript as a recording, held by the same rules as one the import
 * brings: until the owner's voice is named in it and nothing in it looks
 * private. Only the owner's turns become searchable.
 */
export function addTranscript(home: string, input: { name: string; text: string; date?: string; file?: string; bytes?: Uint8Array }, opts: { now?: string } = {}): Added {
  const turns = readTranscript(input.text);
  if (!turns.length) throw new ReadError("No one speaks in this text. A transcript has lines like \"Name: what they said\", with or without a time.");
  const body = writeTranscript(turns);
  const hash = createHash("sha256").update(body).digest("hex");
  const title = input.name.trim().replace(/\.(txt|md|vtt|srt|text|pdf|docx)$/i, "") || "Transcript";
  keptOut(home, "recording", [hash, recordingPrint("transcript", hash), ...(input.bytes ? [createHash("sha256").update(input.bytes).digest("hex")] : [])]);
  return write(home, (db) => {
    const now = opts.now ?? new Date().toISOString();
    if (input.file && input.bytes) writeKept(home, input.file, input.bytes);
    const added = db
      .prepare(
        `INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, file_path, ingested_at, updated_at)
         VALUES ('transcript', ?, ?, ?, ?, ?, '{}', ?, ?, ?, ?) ON CONFLICT (source, external_id) DO NOTHING`,
      )
      .run(hash, input.date ?? now, title, JSON.stringify([...new Set(turns.map((turn) => turn.speaker))]), body, hash, input.file ?? null, now, now);
    const row = db.prepare("SELECT id, title FROM episodes WHERE source = 'transcript' AND external_id = ?").get(hash) as { id: number; title: string };
    const id = Number(row.id);
    const result = reindexRecording(db, id, namesOf(db));
    return { as: "recording", link: `sosia:recording/${id}`, id, name: row.title, added: Number(added.changes) > 0, turns: turns.length, ...result };
  });
}

/** A source the owner forgot (so-16) is not taken back, by any of its prints. */
function keptOut(home: string, what: "document" | "recording", prints: readonly string[]): void {
  const forgotten = forgottenIn(home);
  if (prints.some((print) => forgotten.has(print))) throw new ForgottenError(what);
}

/**
 * Keeps one commit's record word for word (so-23): its message and the names
 * of the files it touched, never their contents. The same commit is kept
 * once. Its link is sosia:commit/<hash>.
 */
export function addCommit(home: string, input: { hash: string; text: string; name: string }, opts: { now?: string } = {}): { link: string; added: boolean } {
  const hash = input.hash.toLowerCase();
  if (!COMMIT.test(`sosia:commit/${hash}`)) throw new Error(`Not a commit's hash: ${input.hash}`);
  if (!squeeze(input.text)) throw new Error("The commit's record is empty");
  return write(home, (db) => {
    const added = db
      .prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, NULL, ?, ?) ON CONFLICT (hash) DO NOTHING")
      .run(input.name.trim().slice(0, 200) || "Commit", commitKey(hash), input.text, opts.now ?? new Date().toISOString());
    return { link: `sosia:commit/${hash}`, added: Number(added.changes) > 0 };
  });
}

/** Pasted text, kept as a document word for word. */
export function addText(home: string, input: { name: string; text: string }, opts: { now?: string } = {}): Added {
  const text = input.text.replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "");
  if (!squeeze(text)) throw new ReadError("There is no text to add.");
  const name = input.name.trim().slice(0, 200) || "Pasted text";
  const { id, link, added } = addDocument(home, { name, text }, opts);
  return { as: "document", link, id, name, added, lines: text.split("\n").length, pages: null, note: null };
}

/** The names the owner goes by, as the twin keeps them. */
export const namesOf = (db: DatabaseSync): string[] => {
  try {
    const names = JSON.parse(getMeta(db, "owner_names") ?? "[]") as unknown;
    return Array.isArray(names) ? names.filter((name): name is string => typeof name === "string") : [];
  } catch {
    return [];
  }
};

/** Changes what the owner said about one recording, then checks it again. */
function choose(home: string, link: number | string, change: (choices: Choices, db: DatabaseSync, id: number) => Choices): { link: string; held: string | null; searchable: number } {
  const id = typeof link === "number" ? link : Number(/^(?:sosia:recording\/)?(\d+)$/.exec(String(link))?.[1] ?? Number.NaN);
  if (!Number.isInteger(id)) throw new DecisionError("not_found", `Not a recording: ${String(link)}`);
  return write(home, (db) => {
    const row = db.prepare(`SELECT metadata FROM episodes WHERE id = ? AND ${CHECKED_SQL}`).get(id) as { metadata: string | null } | undefined;
    if (!row) throw new DecisionError("not_found", `There is no recording ${id}`);
    const metadata = metadataOf(row.metadata);
    const next = change(choicesOf(row.metadata), db, id);
    db.prepare("UPDATE episodes SET metadata = ?, updated_at = ? WHERE id = ?").run(JSON.stringify({ ...metadata, sosia: next }), new Date().toISOString(), id);
    return { link: `sosia:recording/${id}`, ...reindexRecording(db, id, namesOf(db)) };
  });
}

/** The owner says "that is me": this speaker's words in this recording are theirs. */
export function nameSpeaker(home: string, recording: number | string, speaker: string) {
  const said = speaker.trim();
  return choose(home, recording, (choices, db, id) => {
    const known = db.prepare("SELECT 1 FROM passages WHERE recording_id = ? AND speaker = ? LIMIT 1").get(id, said);
    if (!known) throw new DecisionError("not_found", `No one called "${said}" speaks in this recording`);
    return { ...choices, ownerSpeakers: [...new Set([...(choices.ownerSpeakers ?? []), said])] };
  });
}

/** Takes back "that is me". */
export function unnameSpeaker(home: string, recording: number | string, speaker: string) {
  return choose(home, recording, (choices) => {
    const left = (choices.ownerSpeakers ?? []).filter((name) => name !== speaker.trim());
    const { ownerSpeakers: _drop, ...rest } = choices;
    return left.length ? { ...rest, ownerSpeakers: left } : rest;
  });
}

/** The owner has looked and it is not private: it may be searched, once their voice is named in it. */
export function releaseRecording(home: string, recording: number | string) {
  return choose(home, recording, (choices) => {
    const { heldByOwner: _drop, ...rest } = choices;
    return { ...rest, notPrivate: true };
  });
}

/** The owner holds it again: nothing in it is searched, whatever else is true. */
export function holdRecording(home: string, recording: number | string) {
  return choose(home, recording, (choices) => {
    const { notPrivate: _drop, ...rest } = choices;
    return { ...rest, heldByOwner: true };
  });
}

/**
 * The owner marks lines of a document and says what they show: one
 * suggestion, from `sosia:document/<id>#line=<first>`, so the evidence it
 * becomes opens the document at those lines. It waits for the owner's yes
 * like any other.
 */
export function suggestFromLines(home: string, input: { document: number; from: number; to?: number; change: Change }, opts: { now?: string } = {}): "added" | "seen" | "refused" {
  const from = Math.trunc(input.from);
  const to = Math.trunc(input.to ?? input.from);
  if (!(from >= 1) || to < from) return "refused";
  const db = openTwin(home);
  let text: string | undefined;
  try {
    text = (db.prepare("SELECT text FROM documents WHERE id = ?").get(input.document) as { text: string } | undefined)?.text;
  } finally {
    db.close();
  }
  const lines = text?.split("\n") ?? [];
  if (to > lines.length) return "refused";
  const passage = lines.slice(from - 1, to).join("\n");
  return suggest(home, { source: `sosia:document/${input.document}#line=${from}`, change: input.change, passage, place: from === to ? `line ${from}` : `lines ${from}-${to}` }, opts);
}
