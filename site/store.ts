// What Ask my twin keeps on the owner's website (story ap-31): the chats,
// the questions that wait for the owner, the messages visitors send, and
// what was spent each day. Nothing else: no address, no cookie, no tracking.
// A visitor is a random id their own browser made for this one visit.
// Everything is deleted 30 days after it was written; the owner's app fetches
// what waits and deletes it here once seen.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { Ledger } from "../src/ask-public.ts";

export const SITE_DB = "site.db";
export const KEEP_DAYS = 30;
const DAY_MS = 86_400_000;

export interface Turn {
  by: "visitor" | "twin";
  text: string;
  at: string;
}

export interface Waiting {
  id: string;
  chat: string;
  question: string;
  at: string;
}

export interface Message {
  id: string;
  chat: string | null;
  name: string;
  reach: string;
  text: string;
  at: string;
}

export interface ChatSummary {
  id: string;
  started: string;
  turns: Turn[];
}

export class SiteStore implements Ledger {
  readonly db: DatabaseSync;

  constructor(folder: string) {
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const file = path.join(folder, SITE_DB);
    if (!fs.existsSync(file)) fs.closeSync(fs.openSync(file, "wx", 0o600));
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA secure_delete = ON;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, visitor TEXT NOT NULL, started TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS turns (id INTEGER PRIMARY KEY, chat TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE, by TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS waiting (id TEXT PRIMARY KEY, chat TEXT NOT NULL, question TEXT NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, chat TEXT, visitor TEXT NOT NULL, name TEXT NOT NULL, reach TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS asked (visitor TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (visitor, day));
      CREATE TABLE IF NOT EXISTS spend (day TEXT PRIMARY KEY, cents INTEGER NOT NULL, answers INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS turns_chat ON turns(chat);
    `);
  }

  close(): void {
    this.db.close();
  }

  // --- the ledger ------------------------------------------------------

  spentToday(day: string): number {
    return Number((this.db.prepare("SELECT cents FROM spend WHERE day = ?").get(day) as { cents: number } | undefined)?.cents ?? 0);
  }

  charge(day: string, cents: number): void {
    this.db.prepare("INSERT INTO spend (day, cents, answers) VALUES (?, ?, 1) ON CONFLICT(day) DO UPDATE SET cents = cents + excluded.cents, answers = answers + 1").run(day, cents);
  }

  refund(day: string, cents: number): void {
    this.db.prepare("UPDATE spend SET cents = max(0, cents - ?), answers = max(0, answers - 1) WHERE day = ?").run(cents, day);
  }

  askedToday(visitor: string, day: string): number {
    return Number((this.db.prepare("SELECT n FROM asked WHERE visitor = ? AND day = ?").get(visitor, day) as { n: number } | undefined)?.n ?? 0);
  }

  countAsk(visitor: string, day: string): void {
    this.db.prepare("INSERT INTO asked (visitor, day, n) VALUES (?, ?, 1) ON CONFLICT(visitor, day) DO UPDATE SET n = n + 1").run(visitor, day);
  }

  messagesToday(visitor: string, day: string): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE visitor = ? AND substr(at, 1, 10) = ?").get(visitor, day) as { n: number }).n);
  }

  spending(): { day: string; cents: number; answers: number }[] {
    return this.db.prepare("SELECT day, cents, answers FROM spend ORDER BY day DESC").all() as unknown as { day: string; cents: number; answers: number }[];
  }

  // --- chats -----------------------------------------------------------

  /** The chat to add to: the visitor's own, or a new one. Another visitor's chat is never returned. */
  chatFor(visitor: string, chat: string | undefined, now: Date): string {
    if (chat) {
      const row = this.db.prepare("SELECT id FROM chats WHERE id = ? AND visitor = ?").get(chat, visitor) as { id: string } | undefined;
      if (row) return row.id;
    }
    const id = randomUUID();
    this.db.prepare("INSERT INTO chats (id, visitor, started) VALUES (?, ?, ?)").run(id, visitor, now.toISOString());
    return id;
  }

  turnsOf(chat: string, limit = 12): Turn[] {
    const rows = this.db.prepare("SELECT by, text, at FROM turns WHERE chat = ? ORDER BY id DESC LIMIT ?").all(chat, limit) as unknown as Turn[];
    return rows.reverse();
  }

  addTurn(chat: string, by: Turn["by"], text: string, now: Date): void {
    this.db.prepare("INSERT INTO turns (chat, by, text, at) VALUES (?, ?, ?, ?)").run(chat, by, text, now.toISOString());
  }

  chats(limit = 100): ChatSummary[] {
    const chats = this.db.prepare("SELECT id, started FROM chats ORDER BY started DESC LIMIT ?").all(limit) as { id: string; started: string }[];
    return chats.map((c) => ({ id: c.id, started: c.started, turns: this.turnsOf(c.id, 200) }));
  }

  // --- what waits for the owner ---------------------------------------

  keep(chat: string, question: string, now: Date): void {
    this.db.prepare("INSERT INTO waiting (id, chat, question, at) VALUES (?, ?, ?, ?)").run(randomUUID(), chat, question, now.toISOString());
  }

  addMessage(input: { visitor: string; chat: string | null; name: string; reach: string; text: string }, now: Date): string {
    const id = randomUUID();
    this.db.prepare("INSERT INTO messages (id, chat, visitor, name, reach, text, at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, input.chat, input.visitor, input.name, input.reach, input.text, now.toISOString());
    return id;
  }

  waiting(): { questions: Waiting[]; messages: Message[] } {
    return {
      questions: this.db.prepare("SELECT id, chat, question, at FROM waiting ORDER BY at").all() as unknown as Waiting[],
      messages: this.db.prepare("SELECT id, chat, name, reach, text, at FROM messages ORDER BY at").all() as unknown as Message[],
    };
  }

  /** Deletes one question or message once the owner has it. True when there was one. */
  remove(kind: "question" | "message", id: string): boolean {
    const table = kind === "question" ? "waiting" : "messages";
    return Number(this.db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id).changes) > 0;
  }

  /** Deletes everything older than 30 days. */
  sweep(now: Date): void {
    const before = new Date(now.getTime() - KEEP_DAYS * DAY_MS).toISOString();
    const day = before.slice(0, 10);
    this.db.exec("BEGIN");
    try {
      this.db.prepare("DELETE FROM turns WHERE at < ?").run(before);
      this.db.prepare("DELETE FROM chats WHERE started < ? AND NOT EXISTS (SELECT 1 FROM turns WHERE turns.chat = chats.id)").run(before);
      this.db.prepare("DELETE FROM waiting WHERE at < ?").run(before);
      this.db.prepare("DELETE FROM messages WHERE at < ?").run(before);
      this.db.prepare("DELETE FROM asked WHERE day < ?").run(day);
      this.db.prepare("DELETE FROM spend WHERE day < ?").run(day);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
