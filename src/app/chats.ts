// The owner's chats with the twin (story ap-18), kept in chats.db beside the
// twin. A chat keeps what was said and the links it sent to the model, never
// a copy of a record: a link is read again when the chat goes on, so a
// record held or gone since then stays out. Nothing of one chat is ever sent
// with another. Deleting a chat overwrites its words on disk.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { checkClaims, type Claim, type Conversation, type Said } from "../model/chat.ts";
import { forModel } from "../model/for-model.ts";
import { open } from "../twin.ts";

export const CHATS_APPLICATION_ID = 0x534f5343; // "SOSC"
/** The format this Sosia writes. A newer one is refused, and nothing is changed. */
export const CHATS_FORMAT = 1;
export const CHATS_PAGE = 50;
const TITLE_LENGTH = 80;

export interface ChatSummary {
  id: string;
  title: string;
  startedAt: string;
  updatedAt: string;
  turns: number;
  /** The side of the owner's life the chat is in (so-17), or null for all of it. */
  side: number | null;
}

export interface KeptTurn {
  by: Said["by"];
  text: string;
  pasted?: boolean;
  at: string;
  /** A model turn: the links first sent to the model in this turn. */
  sent?: string[];
  /** A model turn: its claims, checked against every link the chat had sent by then. */
  claims?: Claim[];
}

export interface KeptChat extends Omit<ChatSummary, "turns"> {
  turns: KeptTurn[];
}

export function openChats(home: string): DatabaseSync {
  const file = path.join(home, "chats.db");
  if (!fs.existsSync(file)) {
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    fs.closeSync(fs.openSync(file, "wx", 0o600));
    const created = new DatabaseSync(file);
    created.exec(`
      PRAGMA application_id = ${CHATS_APPLICATION_ID}; PRAGMA user_version = ${CHATS_FORMAT}; PRAGMA secure_delete = ON;
      CREATE TABLE chats (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, started_at TEXT NOT NULL, updated_at TEXT NOT NULL, touched INTEGER NOT NULL UNIQUE,
        side INTEGER
      );
      CREATE TABLE said (
        chat_id TEXT NOT NULL REFERENCES chats (id) ON DELETE CASCADE, n INTEGER NOT NULL,
        by TEXT NOT NULL CHECK (by IN ('owner', 'model')), text TEXT NOT NULL, pasted INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL,
        PRIMARY KEY (chat_id, n)
      );
      CREATE TABLE sent (
        chat_id TEXT NOT NULL REFERENCES chats (id) ON DELETE CASCADE, seq INTEGER NOT NULL, turn INTEGER NOT NULL, link TEXT NOT NULL,
        PRIMARY KEY (chat_id, seq)
      );
    `);
    created.exec("PRAGMA foreign_keys = ON");
    return created;
  }
  const db = new DatabaseSync(file);
  const id = Number((db.prepare("PRAGMA application_id").get() as { application_id: number }).application_id);
  const format = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  if (id !== CHATS_APPLICATION_ID) {
    db.close();
    throw new Error(`${file} is not a chat store; nothing was changed`);
  }
  if (format > CHATS_FORMAT) {
    db.close();
    throw new Error(`${file} was written by a newer Sosia; nothing was changed`);
  }
  db.exec("PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON");
  return db;
}

const titleOf = (said: readonly Said[]): string => {
  const first = said.find((turn) => turn.by === "owner");
  if (!first) return "A chat";
  if (first.pasted) return "Pasted text";
  const words = first.text.replace(/\s+/g, " ").trim();
  return words.length > TITLE_LENGTH ? `${words.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : words;
};

/**
 * Saves a chat: the turns from `from` on, and the links sent since the last
 * save, which belong to its last turn. Turns saved before are never rewritten.
 */
export function saveChat(db: DatabaseSync, conversation: Conversation, from: number, now = new Date()): void {
  const at = now.toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    const touched = Number((db.prepare("SELECT coalesce(max(touched), 0) + 1 AS next FROM chats").get() as { next: number }).next);
    // The side is chosen when the chat starts and never changed by a later save.
    db.prepare(
      `INSERT INTO chats (id, title, started_at, updated_at, touched, side) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at, touched = excluded.touched`,
    ).run(conversation.id, titleOf(conversation.said), at, at, touched, conversation.side ?? null);
    const turn = db.prepare("INSERT OR IGNORE INTO said (chat_id, n, by, text, pasted, at) VALUES (?, ?, ?, ?, ?, ?)");
    conversation.said.forEach((said, n) => {
      if (n >= from) turn.run(conversation.id, n, said.by, said.text, said.pasted ? 1 : 0, at);
    });
    const kept = Number((db.prepare("SELECT count(*) AS n FROM sent WHERE chat_id = ?").get(conversation.id) as { n: number }).n);
    const link = db.prepare("INSERT INTO sent (chat_id, seq, turn, link) VALUES (?, ?, ?, ?)");
    conversation.sent.forEach((sent, seq) => {
      if (seq >= kept) link.run(conversation.id, seq, Math.max(0, conversation.said.length - 1), sent);
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

interface ChatRow {
  id: string;
  title: string;
  started_at: string;
  updated_at: string;
  touched: number;
  turns: number;
  side: number | null;
}
const summary = (row: ChatRow): ChatSummary => ({ id: row.id, title: row.title, startedAt: row.started_at, updatedAt: row.updated_at, turns: Number(row.turns), side: row.side === null ? null : Number(row.side) });

/** The chats, the one touched last first, a page at a time. Pass `next` back as `after`. */
export function listChats(db: DatabaseSync, opts: { after?: string; limit?: number } = {}): { items: ChatSummary[]; next: string | null } {
  const limit = opts.limit ?? CHATS_PAGE;
  const after = opts.after && /^\d+$/.test(opts.after) ? Number(opts.after) : null;
  const rows = db.prepare(
    `SELECT c.*, (SELECT count(*) FROM said s WHERE s.chat_id = c.id) AS turns FROM chats c
     WHERE ? IS NULL OR c.touched < ? ORDER BY c.touched DESC LIMIT ?`,
  ).all(after, after, limit + 1) as unknown as ChatRow[];
  const items = rows.slice(0, limit);
  return { items: items.map(summary), next: rows.length > limit ? String(items[items.length - 1]!.touched) : null };
}

const chatRow = (db: DatabaseSync, id: string) =>
  db.prepare("SELECT c.*, (SELECT count(*) FROM said s WHERE s.chat_id = c.id) AS turns FROM chats c WHERE id = ?").get(id) as unknown as ChatRow | undefined;
const saidRows = (db: DatabaseSync, id: string) =>
  db.prepare("SELECT n, by, text, pasted, at FROM said WHERE chat_id = ? ORDER BY n").all(id) as Array<{ n: number; by: Said["by"]; text: string; pasted: number; at: string }>;
const sentRows = (db: DatabaseSync, id: string) =>
  db.prepare("SELECT turn, link FROM sent WHERE chat_id = ? ORDER BY seq").all(id) as Array<{ turn: number; link: string }>;

/** One chat for the window: each turn, and each model turn's links and claims. Null when there is none. */
export function readChat(db: DatabaseSync, id: string): KeptChat | null {
  const row = chatRow(db, id);
  if (!row) return null;
  const sent = sentRows(db, id);
  const turns = saidRows(db, id).map((turn): KeptTurn => {
    const base: KeptTurn = { by: turn.by, text: turn.text, at: turn.at, ...(turn.pasted ? { pasted: true } : {}) };
    if (turn.by !== "model") return base;
    const known = sent.filter((link) => link.turn <= turn.n).map((link) => link.link);
    return { ...base, sent: sent.filter((link) => link.turn === turn.n).map((link) => link.link), claims: checkClaims(turn.text, known) };
  });
  return { ...summary(row), turns };
}

/** The chat as the server holds it, to go on with. Null when there is none. */
export function loadConversation(db: DatabaseSync, id: string): Conversation | null {
  const row = chatRow(db, id);
  if (!row) return null;
  return {
    id,
    ...(row.side === null ? {} : { side: Number(row.side) }),
    said: saidRows(db, id).map((turn): Said => ({ by: turn.by, text: turn.text, ...(turn.pasted ? { pasted: true } : {}) })),
    sent: sentRows(db, id).map((link) => link.link),
  };
}

/** Deletes a chat, its words overwritten on disk. False when there was none. */
export function deleteChat(db: DatabaseSync, id: string): boolean {
  db.exec("PRAGMA secure_delete = ON");
  return Number(db.prepare("DELETE FROM chats WHERE id = ?").run(id).changes) > 0;
}

/** Whether a link still gives the model a passage now: not gone, not held. */
export function stillReads(twin: DatabaseSync, link: string): boolean {
  try {
    const result = open(twin, link);
    if (!result) return false;
    return forModel({ tool: "open", result }).passages.some((passage) => passage.link === link);
  } catch {
    return false;
  }
}

/**
 * What a kept chat hands the model when it goes on. Every link it sent is
 * read again; one that is gone or held by now is no longer sent, and the
 * model's sentences that cite it are left out, so its words do not come
 * back through the chat. The kept chat itself is not changed.
 */
export function goOn(twin: DatabaseSync, kept: Conversation): Conversation {
  const gone = new Set(kept.sent.filter((link) => !stillReads(twin, link)));
  const side = kept.side === undefined ? {} : { side: kept.side };
  if (!gone.size) return { id: kept.id, said: [...kept.said], sent: [...kept.sent], ...side };
  const cites = (piece: string) => [...gone].some((link) => piece.includes(link));
  const said = kept.said.map((turn): Said => {
    if (turn.by !== "model" || !cites(turn.text)) return turn;
    const kept = turn.text.split(/(?<=[.!?])\s+/).filter((piece) => !cites(piece)).join(" ");
    return { ...turn, text: [...gone].reduce((text, link) => text.split(link).join(""), kept) };
  });
  return { id: kept.id, said, sent: kept.sent.filter((link) => !gone.has(link)), ...side };
}
