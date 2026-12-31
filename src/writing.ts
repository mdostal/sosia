// The owner's own writing: the text a personal model may learn a voice from.
// Kept in its own file (writing.db), so replacing the mirror never loses it.
//
// The rule that matters most: only text the owner surely wrote alone is
// "own". Anything written after assistants became common waits, because a
// model trained on machine-written drafts learns the machine's voice.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { looksPrivate } from "./recordings.ts";

/** ChatGPT's public release. Text dated before this day was not written by a chat assistant. */
export const ASSISTANTS_SINCE = "2022-11-30";
export const WRITING_APPLICATION_ID = 0x534f5357; // "SOSW"
export const WRITING_FORMAT = 2;

/** Words the owner typed into Sosia's own chat (ap-18). They are the owner's, whatever the date. */
export const SOSIA_CHAT = "sosia-chat";
/** Answers the owner typed to Sosia's questions (so-24). Judged as the chat is. */
export const SOSIA_INTERVIEW = "sosia-interview";
/** Why a piece waits while what it rests on is held. The hold's doing, never the owner's: what it was before is kept beside it. */
export const ITS_INTERVIEW_HELD = "its interview is held";

export const KINDS = ["email", "poem", "post", "chat", "document"] as const;
export type WritingKind = (typeof KINDS)[number];

export interface WritingInput {
  source: string;
  id: string;
  kind: WritingKind;
  /** When it was written, ISO, partial allowed ("2009"). Null when unknown. */
  writtenAt: string | null;
  title?: string | null;
  text: string;
  /** Pieces of one conversation share it, so a check never sees half of what was trained on. */
  thread?: string | null;
  /** Something was pasted into it. Then it is not surely the owner's own words, however short, and the owner says. */
  pasted?: boolean;
  /** What it rests on is held: it is kept, and waits until that is let go. */
  held?: boolean;
  /**
   * Who it was written to, where the source names them; null or nothing when
   * unknown. Names of other people, for the owner alone (D92): no model, door,
   * public copy, log or training script reads them.
   */
  readers?: string[] | null;
}

/**
 * - own: may be used.
 * - ask: may be machine-written; the owner says.
 * - held: may be private.
 * - left out: not the owner's words, or nothing to learn from.
 */
export type WritingState = "own" | "ask" | "held" | "left out";

const QUOTE_STARTS = [
  /^\s*On\b.{0,200}\bwrote:\s*$/i,
  /^\s*-{2,}\s*(?:Original|Forwarded) Message\s*-{2,}/i,
  /^\s*-{5,}\s*Forwarded message/i,
  /^\s*Begin forwarded message:/i,
  /^\s*_{10,}\s*$/,
  /^\s*(?:\*)?From:(?:\*)?\s.+@/i,
];
const SIGNATURE = /^(?:--\s?|—\s?|Sent from my .{2,40}|Sent via .{2,40}|Get Outlook for .+)$/i;
const FORWARD_TITLE = /^\s*(?:fwd?|fw)\s*:/i;
const AUTOMATIC_TITLE = /^\s*(?:accepted|declined|tentative|canceled|cancelled|updated invitation|invitation|automatic reply|out of office|unsubscribe|read)\s*:|^\s*unsubscribe\s*$/i;

/** Only what the sender typed: no quoted mail, no signature block. "On ... wrote:" may be wrapped over two lines. */
export function typedPart(raw: string): string {
  const lines = raw.replace(/\r\n?/g, "\n").replace(/[​﻿]/g, "").split("\n");
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const joined = `${line.trimEnd()} ${(lines[i + 1] ?? "").trim()}`;
    if (QUOTE_STARTS.some((start) => start.test(line)) || (/^\s*On\b/.test(line) && QUOTE_STARTS[0]!.test(joined))) break;
    if (SIGNATURE.test(line.trim())) break;
    if (/^\s*>/.test(line)) continue;
    kept.push(line.trimEnd());
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Details a model could repeat are replaced before anything is stored. */
export function mask(text: string): string {
  return text
    .replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, "[link]")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
    .replace(/(?<![\w$.,])\+?(?:\d[\s().-]{0,2}){9,18}\d(?!\w)/g, "[number]")
    .replace(/^(\s*(?:[Hh]i|HI|[Hh]ey|[Hh]ello|[Dd]ear|[Gg]ood (?:[Mm]orning|[Aa]fternoon|[Ee]vening))\s+)\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}[\p{L}'’.-]*){0,2}(?=\s*[,!.:—-]|\s*$)/gmu, "$1[name]");
}

const SECRET = /\b(?:password|passcode|passwd|pin code|routing number|account number|security code|ssn)\b|\b\d{3}-\d{2}-\d{4}\b/i;
export const countWords = (text: string): number => text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0;
const MIN_WORDS: Record<WritingKind, number> = { email: 8, chat: 5, poem: 5, post: 50, document: 50 };

/** Letters to a partner name another person's private life. The owner decides about them. */
const INTIMATE = /\b(?:i (?:still |do |really )?love you|love you|love u|in love with|i miss you|miss you (?:so|too)|baby|babe|sweetheart|sweetie|honey|my love|kiss(?:es|ing)?|cuddl\w*|sexy|sexual\w*|naked|break(?:ing)? up with|broke up|our relationship)\b/i;

/** Long mail that hardly ever says "I" is mostly a pasted log, code, list or somebody else's text. */
export function looksPasted(text: string): boolean {
  const words = countWords(text);
  if (words >= 3000) return true;
  return words >= 300 && ((text.match(/\bI\b/g)?.length ?? 0) / words) * 1000 < 10;
}

const DATE = /^\d{4}(?:-\d{2}(?:-\d{2})?)?/;
/** The last day a date can mean, so "2022" is not taken to be before December 2022. */
const lastDay = (date: string): string => date.length === 4 ? `${date}-12-31` : date.length === 7 ? `${date}-31` : date.slice(0, 10);

export function judge(input: WritingInput, typed: string): { state: WritingState; reason: string | null } {
  if (input.kind === "email" && FORWARD_TITLE.test(input.title ?? "")) return { state: "left out", reason: "forwarded" };
  if (input.kind === "email" && AUTOMATIC_TITLE.test(input.title ?? "")) return { state: "left out", reason: "automatic" };
  const localChat = (input.source === SOSIA_CHAT || input.source === SOSIA_INTERVIEW) && input.kind === "chat";
  if (!typed || (!localChat && countWords(typed) < (input.pasted ? 1 : MIN_WORDS[input.kind]))) return { state: "left out", reason: "too short" };
  if (SECRET.test(typed)) return { state: "held", reason: "may hold a secret" };
  if (looksPrivate(input.title ?? "") || looksPrivate(typed)) return { state: "held", reason: "may be private" };
  if (input.kind === "email" || input.kind === "chat") {
    if (INTIMATE.test(typed)) return { state: "held", reason: "may be a personal letter" };
    if (input.pasted) return { state: "ask", reason: "pasted" };
    if (looksPasted(typed)) return { state: "ask", reason: "may be pasted" };
  }
  // Typed into Sosia, by the owner, now: not a draft some assistant wrote.
  if (localChat) return { state: "own", reason: null };
  const date = DATE.exec(input.writtenAt ?? "")?.[0];
  if (!date) return { state: "ask", reason: "no date" };
  if (lastDay(date) >= ASSISTANTS_SINCE) return { state: "ask", reason: "written since assistants" };
  return { state: "own", reason: null };
}

/** One conversation in ten is kept from training, always the same ones. */
export const isHeldBack = (thread: string): boolean => createHash("sha256").update(thread).digest()[0]! < 26;

/** Prints of pieces the owner forgot (so-16): only a hash of the words, never the words. */
const FORGOTTEN_SCHEMA = "CREATE TABLE IF NOT EXISTS forgotten (fingerprint TEXT PRIMARY KEY, forgotten_at TEXT NOT NULL);";

/** The print a piece is known by: the same words give the same print, whoever sent them. */
export function writingPrint(input: Pick<WritingInput, "kind" | "text">): string {
  const typed = input.kind === "email" ? typedPart(input.text) : input.text.trim();
  return createHash("sha256").update(mask(typed).toLowerCase().replace(/\s+/g, " ")).digest("hex");
}

/** Columns a store from an earlier version does not have yet. */
const LATER_COLUMNS = ["held_from_state", "held_from_reason", "readers"];

const missingColumns = (db: DatabaseSync): string[] => {
  const has = new Set((db.prepare("PRAGMA table_info(pieces)").all() as Array<{ name: string }>).map((column) => column.name));
  return LATER_COLUMNS.filter((column) => !has.has(column));
};

/** How long a change waits for another process that writes the store. */
const BUSY_MS = 5000;

export function openWriting(home: string): DatabaseSync {
  const db = opened(home);
  // What is taken out of the store, a reader's name among it, does not linger in its free pages.
  db.exec("PRAGMA secure_delete = ON");
  return db;
}

function opened(home: string): DatabaseSync {
  const file = path.join(home, "writing.db");
  if (!fs.existsSync(file)) {
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    fs.closeSync(fs.openSync(file, "wx", 0o600));
    const created = new DatabaseSync(file, { timeout: BUSY_MS });
    try {
      created.exec(`
        PRAGMA application_id = ${WRITING_APPLICATION_ID}; PRAGMA user_version = ${WRITING_FORMAT};
        CREATE TABLE pieces (
          id INTEGER PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, kind TEXT NOT NULL,
          written_at TEXT, title TEXT, text TEXT NOT NULL, words INTEGER NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('own', 'ask', 'held', 'left out')), reason TEXT,
          owner_said INTEGER NOT NULL DEFAULT 0, held_back INTEGER NOT NULL, fingerprint TEXT NOT NULL,
          held_from_state TEXT, held_from_reason TEXT, readers TEXT,
          UNIQUE (source, external_id)
        );
        CREATE INDEX pieces_fingerprint ON pieces (fingerprint);
        ${FORGOTTEN_SCHEMA}
      `);
      return created;
    } catch (error) {
      created.close();
      throw error;
    }
  }
  const db = new DatabaseSync(file, { timeout: BUSY_MS });
  try {
    if (Number((db.prepare("PRAGMA application_id").get() as { application_id: number }).application_id) !== WRITING_APPLICATION_ID) {
      throw new Error(`${file} is not a writing store; nothing was changed`);
    }
    db.exec(FORGOTTEN_SCHEMA);
    if (missingColumns(db).length) {
      // Asked again under the write lock: another process may have added them meanwhile.
      db.exec("BEGIN IMMEDIATE");
      for (const column of missingColumns(db)) db.exec(`ALTER TABLE pieces ADD COLUMN ${column} TEXT`);
      db.exec("COMMIT");
    }
    return db;
  } catch (error) {
    if (db.isTransaction) try { db.exec("ROLLBACK"); } catch { /* closing anyway */ }
    db.close();
    throw error;
  }
}

/** Adds or refreshes one piece. What the owner decided about it stays. Text that is left out is not stored. */
export function addWriting(db: DatabaseSync, input: WritingInput): WritingState {
  const typed = input.kind === "email" ? typedPart(input.text) : input.text.trim();
  let { state, reason } = judge(input, typed);
  const text = mask(typed);
  const fingerprint = createHash("sha256").update(text.toLowerCase().replace(/\s+/g, " ")).digest("hex");
  const twin = db.prepare("SELECT 1 FROM pieces WHERE fingerprint = ? AND state <> 'left out' AND NOT (source = ? AND external_id = ?)").get(fingerprint, input.source, input.id);
  if (twin && state !== "left out") [state, reason] = ["left out", "same text twice"];
  // A forgotten piece is never taken back, and nothing of it is stored.
  if (db.prepare("SELECT 1 FROM forgotten WHERE fingerprint = ?").get(fingerprint)) return "left out";
  const old = db.prepare("SELECT state, reason, owner_said, held_from_state, held_from_reason, readers FROM pieces WHERE source = ? AND external_id = ?").get(input.source, input.id) as
    | { state: WritingState; reason: string | null; owner_said: number; held_from_state: WritingState | null; held_from_reason: string | null; readers: string | null }
    | undefined;
  // What it is apart from any hold. What the owner decided about it stays.
  let real = state, why = reason;
  if (old?.owner_said) [real, why] = old.held_from_state ? [old.held_from_state, old.held_from_reason] : [old.state, old.reason];
  const keep = real !== "left out";
  // Adding a piece again never lets it go: only the hold does that.
  const waits = real !== "left out" && (input.held === true || Boolean(old?.held_from_state));
  // A source that names nobody leaves what is known. A piece that is left out keeps no name.
  const named = Array.isArray(input.readers) ? input.readers.filter((one) => typeof one === "string" && one.trim()) : [];
  const readers = real === "left out" ? null : named.length ? JSON.stringify(named) : (old?.readers ?? null);
  db.prepare(
    `INSERT INTO pieces (source, external_id, kind, written_at, title, text, words, state, reason, held_from_state, held_from_reason, held_back, fingerprint, readers)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (source, external_id) DO UPDATE SET kind = excluded.kind, written_at = excluded.written_at, title = excluded.title,
       text = excluded.text, words = excluded.words, held_back = excluded.held_back, fingerprint = excluded.fingerprint,
       state = excluded.state, reason = excluded.reason, held_from_state = excluded.held_from_state, held_from_reason = excluded.held_from_reason,
       readers = excluded.readers`,
  ).run(input.source, input.id, input.kind, input.writtenAt, keep && input.kind !== "email" ? (input.title ?? null) : null, keep ? text : "", keep ? countWords(text) : 0,
    waits ? "held" : real, waits ? ITS_INTERVIEW_HELD : why, waits ? real : null, waits ? why : null, isHeldBack(input.thread ?? `${input.source}/${input.id}`) ? 1 : 0, fingerprint, readers);
  return waits ? "held" : real;
}

/**
 * Every answer of one interview waits from here on. The state says so, as
 * training/voice.py reads the store itself; what each one was is kept.
 */
export function holdInterview(db: DatabaseSync, interview: string): void {
  const prefix = `${interview}/`;
  db.prepare("UPDATE pieces SET held_from_state = state, held_from_reason = reason, state = 'held', reason = ? WHERE source = ? AND substr(external_id, 1, ?) = ? AND state <> 'left out' AND held_from_state IS NULL")
    .run(ITS_INTERVIEW_HELD, SOSIA_INTERVIEW, prefix.length, prefix);
}

/** The interview is let go: each answer is what it was, or what the owner has said of it since. */
export function letGoInterview(db: DatabaseSync, interview: string): void {
  const prefix = `${interview}/`;
  db.prepare("UPDATE pieces SET state = held_from_state, reason = held_from_reason, held_from_state = NULL, held_from_reason = NULL WHERE source = ? AND substr(external_id, 1, ?) = ? AND held_from_state IS NOT NULL")
    .run(SOSIA_INTERVIEW, prefix.length, prefix);
}

/**
 * Forgets every piece of one thread of a source ("<thread>/<n>" ids), as
 * when the owner deletes a chat. Its words are overwritten on disk, not
 * only unlinked.
 */
export function dropWriting(db: DatabaseSync, source: string, thread: string): number {
  db.exec("PRAGMA secure_delete = ON");
  const prefix = `${thread}/`;
  return Number(db.prepare("DELETE FROM pieces WHERE source = ? AND substr(external_id, 1, ?) = ?").run(source, prefix.length, prefix).changes);
}

/** Leaves one piece out, whatever state it had: the owner took it back. Its words are overwritten on disk, and it is not added again. */
export function leaveOut(db: DatabaseSync, source: string, id: string): boolean {
  db.exec("PRAGMA secure_delete = ON");
  return Number(db.prepare("UPDATE pieces SET state = 'left out', reason = 'taken back', owner_said = 1, held_from_state = NULL, held_from_reason = NULL, readers = NULL, title = NULL, text = '', words = 0, fingerprint = ? WHERE source = ? AND external_id = ?").run(createHash("sha256").update(`taken back\0${source}\0${id}`).digest("hex"), source, id).changes) > 0;
}

/**
 * Paragraphs that come back in many pieces (signatures, address blocks,
 * application boilerplate) say nothing about how the owner writes a
 * message. They are cut; a piece with too little left is left out.
 */
export function dropBoilerplate(db: DatabaseSync, atLeast = 5): number {
  const rows = db.prepare("SELECT id, kind, text, words FROM pieces WHERE state = 'own' AND kind IN ('email', 'chat')").all() as Array<{ id: number; kind: WritingKind; text: string; words: number }>;
  const paragraphs = (text: string) => text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  const key = (part: string) => part.toLowerCase().replace(/\s+/g, " ");
  const seen = new Map<string, number>();
  for (const row of rows) for (const part of new Set(paragraphs(row.text).map(key))) seen.set(part, (seen.get(part) ?? 0) + 1);
  const save = db.prepare("UPDATE pieces SET text = ?, words = ?, state = 'own', reason = NULL WHERE id = ?");
  const drop = db.prepare("UPDATE pieces SET text = '', words = 0, state = 'left out', reason = 'only boilerplate', readers = NULL WHERE id = ?");
  let cut = 0;
  for (const row of rows) {
    const parts = paragraphs(row.text);
    const kept = parts.filter((part) => seen.get(key(part))! < atLeast);
    if (kept.length === parts.length) continue;
    cut += parts.length - kept.length;
    const text = kept.join("\n\n");
    const words = countWords(text);
    if (words < MIN_WORDS[row.kind]) drop.run(row.id);
    else save.run(text, words, row.id);
  }
  return cut;
}

/**
 * Records what the owner said about every waiting piece of one kind or one
 * reason. It holds through later imports. About a piece under a held
 * interview it is kept for when that is let go: until then the piece waits.
 */
export function ownerSays(db: DatabaseSync, state: "own" | "held", which: { kind?: string; reason?: string }): number {
  if (!which.kind && !which.reason) throw new Error("Name a kind or a reason");
  const named = [state, which.kind ?? null, which.kind ?? null, which.reason ?? null, which.reason ?? null];
  return ([["state", "state IN ('ask', 'held') AND held_from_state IS NULL", "reason"], ["held_from_state", "held_from_state IN ('ask', 'held')", "held_from_reason"]] as const)
    .reduce((changed, [set, waiting, reason]) => changed + Number(db.prepare(`UPDATE pieces SET ${set} = ?, owner_said = 1 WHERE ${waiting} AND (? IS NULL OR kind = ?) AND (? IS NULL OR ${reason} = ?)`).run(...named).changes), 0);
}

/** Applies today's rules to what an earlier version let in. It only ever makes a piece wait; the owner's own decisions stay. */
export function recheck(db: DatabaseSync): number {
  const rows = db.prepare("SELECT id, source, external_id, kind, written_at, title, text FROM pieces WHERE state IN ('own', 'ask') AND owner_said = 0").all() as Array<{ id: number; source: string; external_id: string; kind: WritingKind; written_at: string | null; title: string | null; text: string }>;
  const save = db.prepare("UPDATE pieces SET state = ?, reason = ? WHERE id = ? AND state <> ?");
  let moved = 0;
  for (const row of rows) {
    const { state, reason } = judge({ source: row.source, id: row.external_id, kind: row.kind, writtenAt: row.written_at, title: row.title, text: row.text }, row.text);
    if (state === "held" || state === "ask") moved += Number(save.run(state, reason, row.id, state).changes);
  }
  return moved;
}

export interface WritingPiece {
  id: number;
  link: string;
  source: string;
  kind: WritingKind;
  writtenAt: string | null;
  title: string | null;
  words: number;
  state: WritingState;
  reason: string | null;
}

/** The training set, piece by piece, without the words. A piece's link is `sosia:writing/<id>`, the way it is forgotten. */
export function listWriting(db: DatabaseSync, opts: { state?: WritingState; limit?: number } = {}): WritingPiece[] {
  const rows = db
    .prepare("SELECT id, source, kind, written_at, title, words, state, reason FROM pieces WHERE (? IS NULL OR state = ?) ORDER BY id LIMIT ?")
    .all(opts.state ?? null, opts.state ?? null, opts.limit ?? -1) as Array<{ id: number; source: string; kind: WritingKind; written_at: string | null; title: string | null; words: number; state: WritingState; reason: string | null }>;
  return rows.map((row) => ({ id: Number(row.id), link: `sosia:writing/${row.id}`, source: row.source, kind: row.kind, writtenAt: row.written_at, title: row.title, words: Number(row.words), state: row.state, reason: row.reason }));
}

export function writingStatus(db: DatabaseSync) {
  return db.prepare("SELECT kind, state, reason, count(*) AS pieces, sum(words) AS words, min(written_at) AS first, max(written_at) AS last FROM pieces GROUP BY kind, state, reason ORDER BY kind, state, pieces DESC").all().map((row) => ({ ...row }));
}
