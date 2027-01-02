// Other programs the owner lets ask the twin (ap-07): GigRadar, Cardea, Suada
// and others. Each neighbour has a name, a token, a list of what it may read
// and a switch, kept in neighbours.db in the twin's folder. None is needed:
// with no neighbour, Sosia works as it did.
//
// This is not a wall. A program the owner runs as the owner can read twin.db
// itself; the names, tokens and switch only decide what `sosia mcp` answers.
// App pairing also writes settings through app/connection-store.ts. Neither opens twin.db.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { undoStoppedWrite } from "./stopped-writes.ts";

export const NEIGHBOURS_APPLICATION_ID = 0x534f534e; // "SOSN"
export const NEIGHBOURS_FORMAT = 1;

/**
 * What a neighbour may do: the four doors, whether public words may be quoted or only described, and
 * whether it may suggest test results (so-13). A suggestion waits for the owner; no neighbour can say yes.
 */
export const READS = ["find", "open", "prove", "status", "words", "suggest", "draft", "skills"] as const;
export type Read = (typeof READS)[number];

/** A choice the owner cannot make as asked, or a file Sosia cannot use. Its message is for the owner. */
export class NeighbourError extends Error {}

export interface Neighbour {
  paired?: boolean;
  id: number;
  name: string;
  reads: Read[];
  on: boolean;
  madeAt: string;
  /** When it last asked through sosia mcp, and what it got. Null until it asks. */
  lastAskedAt: string | null;
  lastAnswer: string | null;
  /**
   * The one side of the owner's life it answers from, with that side's tone (so-13), or null for none.
   * Kept in settings as `side:<id>`, so the file's format stays as it was.
   */
  side: number | null;
}

export const neighboursPath = (home: string): string => path.join(home, "neighbours.db");

const SCHEMA = `
  PRAGMA application_id = ${NEIGHBOURS_APPLICATION_ID}; PRAGMA user_version = ${NEIGHBOURS_FORMAT};
  CREATE TABLE neighbours (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    -- Only a print of the token: the token itself is shown once, when it is made.
    token_hash TEXT NOT NULL, reads TEXT NOT NULL DEFAULT '[]', on_ INTEGER NOT NULL DEFAULT 1,
    made_at TEXT NOT NULL, last_asked_at TEXT, last_answer TEXT
  );
  -- names: 1 when a caller must give a name; owner_token: what the owner's own chat gives instead.
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

/** Opens neighbours.db, making it the first time unless read-only. A newer or a foreign file is refused and left as it is. */
export function openNeighbours(home: string, opts: { readOnly?: boolean } = {}): DatabaseSync {
  const file = neighboursPath(home);
  if (!fs.existsSync(file)) {
    if (opts.readOnly) throw new NeighbourError("No neighbour is kept yet.");
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    fs.closeSync(fs.openSync(file, "wx", 0o600));
    const created = new DatabaseSync(file);
    created.exec(`BEGIN; ${SCHEMA} COMMIT;`);
    created.exec("PRAGMA busy_timeout = 2000");
    return created;
  }
  if (opts.readOnly) undoStoppedWrite(file);
  const db = new DatabaseSync(file, { readOnly: opts.readOnly === true });
  let id: number;
  let version: number;
  try {
    id = Number((db.prepare("PRAGMA application_id").get() as { application_id: number }).application_id);
    version = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  } catch {
    db.close();
    throw new NeighbourError(`${file} is not a neighbours store; nothing was changed`);
  }
  if (id !== NEIGHBOURS_APPLICATION_ID) {
    db.close();
    throw new NeighbourError(`${file} is not a neighbours store; nothing was changed`);
  }
  if (version > NEIGHBOURS_FORMAT) {
    db.close();
    throw new NeighbourError(`${file} was written by a newer Sosia; update Sosia to use it. Nothing was changed`);
  }
  db.exec("PRAGMA busy_timeout = 2000");
  return db;
}

/** Runs `read` on neighbours.db when it is there; gives `none` when it is not. Never makes the file. */
function whenThere<T>(home: string, none: T, read: (db: DatabaseSync) => T): T {
  if (!fs.existsSync(neighboursPath(home))) return none;
  const db = openNeighbours(home, { readOnly: true });
  try {
    return read(db);
  } finally {
    db.close();
  }
}

const now = (): string => new Date().toISOString();
const print = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");
const newToken = (): string => randomBytes(32).toString("base64url");

interface Row {
  id: number;
  name: string;
  reads: string;
  on_: number;
  made_at: string;
  last_asked_at: string | null;
  last_answer: string | null;
}
const COLUMNS = "id, name, reads, on_, made_at, last_asked_at, last_answer";

function readsOf(raw: string): Read[] {
  try {
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list) ? READS.filter((read) => list.includes(read)) : [];
  } catch {
    return [];
  }
}
const sideKey = (id: number): string => `side:${id}`;
function sideOfNeighbour(db: DatabaseSync, id: number): number | null {
  const value = Number(setting(db, sideKey(id)) ?? NaN);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}
const neighbourOf = (db: DatabaseSync, row: Row): Neighbour => ({ id: Number(row.id), name: row.name, reads: readsOf(row.reads), on: row.on_ === 1, madeAt: row.made_at, lastAskedAt: row.last_asked_at, lastAnswer: row.last_answer, side: sideOfNeighbour(db, Number(row.id)) });

function cleanName(name: string): string {
  const clean = name.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!clean) throw new NeighbourError("Give the neighbour a name.");
  if (clean.length > 60) throw new NeighbourError("That name is too long. Keep it under 60 letters.");
  // The name goes on a command line the owner copies: letters, digits, spaces, dots, dashes and underscores only.
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(clean)) throw new NeighbourError("A name may hold letters, digits, spaces, dots, dashes and underscores.");
  return clean;
}
const cleanReads = (reads: readonly string[]): Read[] => READS.filter((read) => reads.includes(read));

export function listNeighbours(db: DatabaseSync): Neighbour[] {
  return (db.prepare(`SELECT ${COLUMNS} FROM neighbours ORDER BY name COLLATE NOCASE`).all() as unknown as Row[]).map((row) => neighbourOf(db, row));
}

export function getNeighbour(db: DatabaseSync, id: number): Neighbour | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM neighbours WHERE id = ?`).get(id) as Row | undefined;
  return row ? neighbourOf(db, row) : null;
}

/** Adds a neighbour, switched on. The token is given back once and kept only as a print. */
export function addNeighbour(db: DatabaseSync, input: { name: string; reads: readonly string[] }): { neighbour: Neighbour; token: string } {
  const name = cleanName(input.name);
  if (db.prepare("SELECT 1 FROM neighbours WHERE name = ?").get(name)) throw new NeighbourError(`There is a neighbour called ${name} already.`);
  const token = newToken();
  const row = db.prepare("INSERT INTO neighbours (name, token_hash, reads, made_at) VALUES (?, ?, ?, ?) RETURNING id").get(name, print(token), JSON.stringify(cleanReads(input.reads)), now()) as { id: number };
  return { neighbour: getNeighbour(db, Number(row.id))!, token };
}

/**
 * Changes a neighbour's name, reads, switch or side. A new token, when asked, ends the old one at once. Null when
 * it is not there. Whether the side is there is for the caller to check: this file never opens the owner's choices.
 */
export function changeNeighbour(db: DatabaseSync, id: number, change: { name?: string; reads?: readonly string[]; on?: boolean; side?: number | null; newToken?: boolean }): { neighbour: Neighbour; token?: string } | null {
  if (!getNeighbour(db, id)) return null;
  if (change.reads !== undefined || change.on !== undefined || change.side !== undefined || change.newToken)
    db.prepare("DELETE FROM settings WHERE key LIKE ?").run(`skills:${id}:%`);
  if (change.name !== undefined) {
    const name = cleanName(change.name);
    if (db.prepare("SELECT 1 FROM neighbours WHERE name = ? AND id <> ?").get(name, id)) throw new NeighbourError(`There is a neighbour called ${name} already.`);
    db.prepare("UPDATE neighbours SET name = ? WHERE id = ?").run(name, id);
  }
  if (change.reads !== undefined) db.prepare("UPDATE neighbours SET reads = ? WHERE id = ?").run(JSON.stringify(cleanReads(change.reads)), id);
  if (change.on !== undefined) db.prepare("UPDATE neighbours SET on_ = ? WHERE id = ?").run(change.on ? 1 : 0, id);
  if (change.side === null) db.prepare("DELETE FROM settings WHERE key = ?").run(sideKey(id));
  else if (change.side !== undefined) {
    if (!Number.isSafeInteger(change.side) || change.side <= 0) throw new NeighbourError("That is not a side.");
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(sideKey(id), String(change.side));
  }
  let token: string | undefined;
  if (change.newToken) {
    token = newToken();
    db.prepare("UPDATE neighbours SET token_hash = ? WHERE id = ?").run(print(token), id);
  }
  return { neighbour: getNeighbour(db, id)!, ...(token && { token }) };
}

/** Forgetting: the marks of earlier skill lists hold links, so all of them go, freed pages too. The next call starts over. */
export function dropSkillMarks(home: string): void {
  if (!fs.existsSync(neighboursPath(home))) return;
  const db = openNeighbours(home);
  try {
    db.exec("PRAGMA secure_delete = ON; DELETE FROM settings WHERE key LIKE 'skills:%'; VACUUM");
  } finally {
    db.close();
  }
}

export function removeNeighbour(db: DatabaseSync, id: number): boolean {
  db.prepare("DELETE FROM settings WHERE key LIKE ?").run(`skills:${id}:%`);
  // SQLite can reuse this row id. Detach the grant before that can happen.
  db.prepare("UPDATE settings SET value = json_remove(value, '$.neighbour') WHERE key LIKE 'pair:%' AND json_extract(value, '$.neighbour') = ?").run(id);
  db.exec("DELETE FROM settings WHERE key LIKE 'pair:%' AND json_extract(value, '$.held') IS NULL AND json_extract(value, '$.neighbour') IS NULL");
  db.prepare("DELETE FROM settings WHERE key = ?").run(sideKey(id));
  return Number(db.prepare("DELETE FROM neighbours WHERE id = ?").run(id).changes) > 0;
}

const setting = (db: DatabaseSync, key: string): string | null => (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;

/** Whether a caller must give a name. Off when there is no file: nothing changes for an owner with no neighbour. */
export function namesOn(home: string): boolean {
  return whenThere(home, false, (db) => setting(db, "names") === "1");
}

/** Turns names on or off. Turning them on makes the owner's own token, which the owner's chat gives instead of a name. */
export function setNames(db: DatabaseSync, on: boolean): void {
  db.prepare("INSERT INTO settings (key, value) VALUES ('names', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(on ? "1" : "0");
  if (on && !setting(db, "owner_token")) db.prepare("INSERT INTO settings (key, value) VALUES ('owner_token', ?)").run(newToken());
}

/**
 * The token the owner's own chat gives sosia mcp instead of a name, or null
 * when names are off. It is kept as it is, not as a print: whoever can read
 * this file can read twin.db beside it anyway.
 */
export function ownerToken(home: string): string | null {
  return whenThere(home, null, (db) => (setting(db, "names") === "1" ? setting(db, "owner_token") : null));
}

/**
 * For a backup (ap-10): writes a copy of the neighbours file at `from` to `to`
 * with the owner token gone. The row is deleted in `from`, which must be a
 * copy made for this, and `to` is built afresh with VACUUM INTO, so the
 * token's bytes are not left in a freed page either. Every neighbour stays,
 * with the print of its token, its switch and what it may read.
 */
export function copyWithoutOwnerToken(from: string, to: string): void {
  const db = new DatabaseSync(from);
  try {
    db.exec("DELETE FROM settings WHERE key LIKE 'skills:%'");
    db.exec("DELETE FROM settings WHERE key = 'owner_token'");
    // The other app issued this bearer to this install only.
    db.exec("UPDATE settings SET value = json_remove(value, '$.held') WHERE key LIKE 'pair:%'");
    db.exec("DELETE FROM settings WHERE key LIKE 'pair:%' AND json_extract(value, '$.neighbour') IS NULL");
    db.prepare("VACUUM INTO ?").run(to);
  } finally {
    db.close();
  }
}

/** The owner token as it is kept, names on or off, or null; for a backup to make sure no file holds it. */
export function keptOwnerToken(home: string): string | null {
  try {
    return whenThere(home, null, (db) => setting(db, "owner_token"));
  } catch {
    return null;
  }
}

/**
 * After a restore (ap-10): a backup holds no owner token, so a new one is
 * made when names are on. True when one was made. The owner's chat is given
 * the new one when it starts; the old one is refused from now on.
 */
export function makeNewOwnerToken(home: string): boolean {
  if (!fs.existsSync(neighboursPath(home))) return false;
  const db = openNeighbours(home);
  try {
    if (setting(db, "names") !== "1") {
      db.exec("DELETE FROM settings WHERE key = 'owner_token'");
      return false;
    }
    db.prepare("INSERT INTO settings (key, value) VALUES ('owner_token', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(newToken());
    return true;
  } finally {
    db.close();
  }
}

const same = (a: string, b: string): boolean => {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
};

/** True when `token` is the owner's own; always false when names are off. */
export function isOwnerToken(home: string, token: string | undefined): boolean {
  const own = ownerToken(home);
  return Boolean(own && token && same(own, token));
}

/** Who is asking, as sosia mcp sees it on each call. */
export type Caller =
  | { ok: true; neighbour: Neighbour }
  | { ok: false; why: "unknown" | "off"; neighbour?: Neighbour; say: string };

export const UNKNOWN_NEIGHBOUR = "Sosia does not know that name and token. Ask the owner to add this program under Neighbours in Sosia's settings, and to give it the token shown there.";
export const switchedOff = (name: string): string => `The owner has switched ${name} off in Sosia. Nothing was read.`;
export const notAllowed = (name: string, read: Read): string => `The owner has not let ${name} ${READ_WORDS[read]}. Nothing was read.`;

const READ_WORDS: Record<Read, string> = {
  find: "search the twin",
  open: "open links",
  prove: "ask what can be proven",
  status: "ask how much is in the twin",
  words: "quote words",
  suggest: "suggest test results",
  draft: "ask for reply drafts",
  skills: "load skills",
};

/**
 * What neighbours.db looks like from outside, to tell without opening it whether it may have changed. In WAL mode a
 * change lands in the -wal file and the main one does not move, so both count. An empty -wal holds no change, and
 * reading may leave one behind: it counts as none.
 */
export function neighboursPrint(home: string): string {
  return [neighboursPath(home), `${neighboursPath(home)}-wal`]
    .map((file) => fs.statSync(file, { bigint: true, throwIfNoEntry: false }))
    .map((stat) => (stat?.size ? [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(" ") : "none"))
    .join("|");
}

/** Whether a caller that is not known now could be later: it gives a token, and a name a neighbour can have. */
export function mayBecomeKnown(name: string, token: string | undefined): boolean {
  if (!token) return false;
  try {
    return cleanName(name) === name.normalize("NFC").trim();
  } catch {
    return false;
  }
}

/** Checks a name and its token. A wrong token answers as an unknown name: it does not tell that the name is there. */
export function whoAsks(home: string, name: string, token: string | undefined, appId?: string): Caller {
  const unknown = { ok: false as const, why: "unknown" as const, say: UNKNOWN_NEIGHBOUR };
  if (!token) return unknown;
  return whenThere<Caller>(home, unknown, (db) => {
    const row = db.prepare(`SELECT ${COLUMNS}, token_hash FROM neighbours WHERE name = ?`).get(name.normalize("NFC").trim()) as (Row & { token_hash: string }) | undefined;
    if (!row || !same(row.token_hash, print(token))) return unknown;
    // A paired bearer cannot be replayed as a manual MCP token without its app id.
    const pair = db.prepare("SELECT key FROM settings WHERE key LIKE 'pair:%' AND json_extract(value, '$.neighbour') = ?").get(row.id);
    if (pair?.key !== (appId ? "pair:" + appId : undefined)) return unknown;
    const neighbour = neighbourOf(db, row);
    if (!neighbour.on) return { ok: false, why: "off", neighbour, say: switchedOff(neighbour.name) };
    return { ok: true, neighbour };
  });
}

/** HTTP identifies an existing neighbour by its bearer token, never an owner or device key, nor a paired app's token without its app id. */
export function neighbourForToken(home: string, token: string | undefined): Neighbour | null {
  if (!token) return null;
  return whenThere(home, null, (db) => {
    const row = db.prepare(`SELECT ${COLUMNS} FROM neighbours WHERE token_hash = ?`).get(print(token)) as Row | undefined;
    if (!row || db.prepare("SELECT 1 FROM settings WHERE key LIKE 'pair:%' AND json_extract(value, '$.neighbour') = ?").get(row.id)) return null;
    return neighbourOf(db, row);
  });
}

/** Writes when a known neighbour last asked, and what it got. A busy file is let go: the answer matters more than the note. */
export function noteAsked(home: string, id: number, answer: string): void {
  try {
    const db = openNeighbours(home);
    try {
      db.prepare("UPDATE neighbours SET last_asked_at = ?, last_answer = ? WHERE id = ?").run(now(), answer.slice(0, 200), id);
    } finally {
      db.close();
    }
  } catch {
    // A read-only folder or a busy file: the neighbour still gets its answer.
  }
}

export interface NeighboursView {
  names: boolean;
  neighbours: Neighbour[];
}

export function neighboursView(home: string): NeighboursView {
  return whenThere<NeighboursView>(home, { names: false, neighbours: [] }, (db) => ({ names: setting(db, "names") === "1", neighbours: listNeighbours(db).map(n =>
    db.prepare("SELECT 1 FROM settings WHERE key LIKE 'pair:%' AND json_extract(value, '$.neighbour') = ?").get(n.id)
      ? { ...n, paired: true } : n) }));
}
