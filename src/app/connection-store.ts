// Vulcan's grants live in neighbours.db. A pair points to an ordinary
// neighbour, so edits to its reads, switch and side apply on the next call.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { addNeighbour, changeNeighbour, getNeighbour, openNeighbours, removeNeighbour } from "../neighbours.ts";

// Opening an install must leave even an existing twin byte-for-byte unchanged.
// The shell owns a config folder. CLI installs are distinguished by their
// initial data location, and keep their ID alongside it, outside backups.
export function installId(home: string, config?: string): string {
  const base = path.resolve(home);
  const file = config ? path.join(config, "app-id") : path.join(path.dirname(base), "." + path.basename(base) + ".sosia-app-id");
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(file, randomUUID(), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size !== 36) throw new Error("Invalid app id file");
  const id = fs.readFileSync(file, "utf8");
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Invalid app id");
  return id;
}

export interface Peer {
  id: string;
  name: string;
  version?: string | null;
}
export interface Pair extends Peer {
  seen: number;
  remote?: boolean;
  neighbour?: number;
  held?: { key: string; scopes: string[]; paused: boolean; used?: string; address?: string };
}

export function store<T>(home: string, work: (db: DatabaseSync) => T): T {
  const db = openNeighbours(home);
  try {
    db.exec("BEGIN IMMEDIATE");
    const result = work(db);
    db.exec("COMMIT");
    return result;
  } finally {
    db.close();
  }
}

export function pairs(db: DatabaseSync): Pair[] {
  return db.prepare("SELECT value FROM settings WHERE key LIKE 'pair:%'").all().map(row => JSON.parse(String(row.value)) as Pair);
}
export function save(db: DatabaseSync, pair: Pair) {
  const key = "pair:" + pair.id;
  if (!pair.neighbour && !pair.held) db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  else db.prepare("INSERT OR REPLACE INTO settings VALUES (?, ?)").run(key, JSON.stringify(pair));
}

export function revoke(db: DatabaseSync, pair: Pair) {
  if (pair.neighbour) removeNeighbour(db, pair.neighbour);
  delete pair.neighbour;
  save(db, pair);
}

export function grant(db: DatabaseSync, peer: Peer, remote: boolean, reads: string[]) {
  const pair: Pair = pairs(db).find(p => p.id === peer.id) ?? { ...peer, seen: Date.now() };
  pair.remote = remote;
  // Never adopt a manual neighbour by name, even when the app has the same name.
  if (!pair.neighbour) {
    let name = peer.name.slice(0, 50);
    while (db.prepare("SELECT 1 FROM neighbours WHERE name = ?").get(name)) name = peer.name.slice(0, 50) + "-" + randomUUID().slice(0, 8);
    pair.neighbour = addNeighbour(db, { name, reads }).neighbour.id;
  }
  const result = changeNeighbour(db, pair.neighbour, { reads, newToken: true })!;
  save(db, pair);
  return result.token!;
}

export function incoming(db: DatabaseSync, pair: Pair) {
  return pair.neighbour ? getNeighbour(db, pair.neighbour) : null;
}
