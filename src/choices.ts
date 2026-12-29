// What only Sosia knows about a piece (so-17): which side of the owner's
// life it belongs to, and where the owner let it cross. Kept in its own file,
// choices.db, by link, so it works on a mirror and outlives every import.
// This file is the only writer of choices.db, and it never opens twin.db.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export const CHOICES_APPLICATION_ID = 0x534f5343; // "SOSC"
export const CHOICES_FORMAT = 1;

/** A choice the owner cannot make as asked: a name taken, a side that is not there. Its message is for the owner. */
export class ChoiceError extends Error {}

export interface Side {
  id: number;
  name: string;
  /** The owner's own written rules for how answers in this side sound. */
  tone: string;
}

export const choicesPath = (home: string): string => path.join(home, "choices.db");

const SCHEMA = `
  PRAGMA application_id = ${CHOICES_APPLICATION_ID}; PRAGMA user_version = ${CHOICES_FORMAT};
  CREATE TABLE sides (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, tone TEXT NOT NULL DEFAULT '', made_at TEXT NOT NULL
  );
  -- A whole source at once: "everything from GigRadar is work".
  CREATE TABLE source_sides (
    source TEXT PRIMARY KEY, side_id INTEGER NOT NULL REFERENCES sides (id) ON DELETE CASCADE, set_at TEXT NOT NULL
  );
  -- One piece, by link, with a print of its words when the owner chose.
  CREATE TABLE piece_sides (
    link TEXT PRIMARY KEY, side_id INTEGER NOT NULL REFERENCES sides (id) ON DELETE CASCADE, print TEXT NOT NULL, set_at TEXT NOT NULL
  );
  -- The owner's yes for one piece to be seen from another side.
  CREATE TABLE crossings (
    link TEXT NOT NULL, side_id INTEGER NOT NULL REFERENCES sides (id) ON DELETE CASCADE, print TEXT NOT NULL, said_at TEXT NOT NULL,
    PRIMARY KEY (link, side_id)
  );
`;

/** Opens choices.db in the twin's folder, making it the first time. A newer or a foreign file is refused and left as it is. */
export function openChoices(home: string, opts: { readOnly?: boolean } = {}): DatabaseSync {
  const file = choicesPath(home);
  if (!opts.readOnly && !fs.existsSync(file)) {
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    fs.closeSync(fs.openSync(file, "wx", 0o600));
    const created = new DatabaseSync(file);
    created.exec(`BEGIN; ${SCHEMA} COMMIT;`);
    created.exec("PRAGMA foreign_keys = ON");
    return created;
  }
  const db = new DatabaseSync(file, { readOnly: true });
  const id = Number((db.prepare("PRAGMA application_id").get() as { application_id: number }).application_id);
  const version = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  if (opts.readOnly && id === CHOICES_APPLICATION_ID && version <= CHOICES_FORMAT) return db;
  db.close();
  if (id !== CHOICES_APPLICATION_ID) throw new ChoiceError(`${file} is not a choices store; nothing was changed`);
  if (version > CHOICES_FORMAT) throw new ChoiceError(`${file} was written by a newer Sosia; update Sosia to use it. Nothing was changed`);
  const open = new DatabaseSync(file);
  open.exec("PRAGMA foreign_keys = ON");
  return open;
}

const now = (): string => new Date().toISOString();
const rowToSide = (row: { id: number; name: string; tone: string }): Side => ({ id: Number(row.id), name: row.name, tone: row.tone });

export function listSides(db: DatabaseSync): Side[] {
  return (db.prepare("SELECT id, name, tone FROM sides ORDER BY name COLLATE NOCASE").all() as Array<{ id: number; name: string; tone: string }>).map(rowToSide);
}

export function getSide(db: DatabaseSync, id: number): Side | null {
  const row = db.prepare("SELECT id, name, tone FROM sides WHERE id = ?").get(id) as { id: number; name: string; tone: string } | undefined;
  return row ? rowToSide(row) : null;
}

const cleanName = (name: string): string => {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) throw new ChoiceError("Give the side a name.");
  if (clean.length > 60) throw new ChoiceError("Keep the side's name to 60 characters.");
  return clean;
};
const cleanTone = (tone: string): string => {
  if (tone.length > 2000) throw new ChoiceError("Keep the tone rules to 2000 characters.");
  return tone.trim();
};
const taken = (db: DatabaseSync, name: string, except: number | null): boolean =>
  Boolean(db.prepare("SELECT 1 FROM sides WHERE name = ? COLLATE NOCASE AND id IS NOT ?").get(name, except));

export function addSide(db: DatabaseSync, input: { name: string; tone: string }): Side {
  const name = cleanName(input.name);
  if (taken(db, name, null)) throw new ChoiceError(`There is a side called ${name} already.`);
  const id = Number(db.prepare("INSERT INTO sides (name, tone, made_at) VALUES (?, ?, ?)").run(name, cleanTone(input.tone), now()).lastInsertRowid);
  return getSide(db, id)!;
}

/** Renames a side or rewrites its tone rules. Null when there is no such side. */
export function changeSide(db: DatabaseSync, id: number, input: { name?: string; tone?: string }): Side | null {
  const side = getSide(db, id);
  if (!side) return null;
  const name = input.name === undefined ? side.name : cleanName(input.name);
  if (taken(db, name, id)) throw new ChoiceError(`There is a side called ${name} already.`);
  db.prepare("UPDATE sides SET name = ?, tone = ? WHERE id = ?").run(name, input.tone === undefined ? side.tone : cleanTone(input.tone), id);
  return getSide(db, id);
}

/** Removes a side. What belonged to it waits for a side again; nothing in the twin changes. */
export function removeSide(db: DatabaseSync, id: number): boolean {
  return Number(db.prepare("DELETE FROM sides WHERE id = ?").run(id).changes) > 0;
}

const mustExist = (db: DatabaseSync, id: number): void => {
  if (!getSide(db, id)) throw new ChoiceError("That side is not there any more.");
};

/** Gives a whole source a side, or takes it away with null. */
export function setSourceSide(db: DatabaseSync, source: string, sideId: number | null): void {
  if (sideId === null) {
    db.prepare("DELETE FROM source_sides WHERE source = ?").run(source);
    return;
  }
  mustExist(db, sideId);
  db.prepare("INSERT INTO source_sides (source, side_id, set_at) VALUES (?, ?, ?) ON CONFLICT (source) DO UPDATE SET side_id = excluded.side_id, set_at = excluded.set_at").run(source, sideId, now());
}

export function sourceSides(db: DatabaseSync): Map<string, number> {
  return new Map((db.prepare("SELECT source, side_id FROM source_sides").all() as Array<{ source: string; side_id: number }>).map((row) => [row.source, Number(row.side_id)]));
}

/** Gives one piece its own side, or with null lets it follow its source again. */
export function setPieceSide(db: DatabaseSync, link: string, sideId: number | null, print: string): void {
  if (sideId === null) {
    db.prepare("DELETE FROM piece_sides WHERE link = ?").run(link);
    return;
  }
  mustExist(db, sideId);
  db.prepare("INSERT INTO piece_sides (link, side_id, print, set_at) VALUES (?, ?, ?, ?) ON CONFLICT (link) DO UPDATE SET side_id = excluded.side_id, print = excluded.print, set_at = excluded.set_at").run(link, sideId, print, now());
}

export function pieceSide(db: DatabaseSync, link: string): { side: number; print: string } | null {
  const row = db.prepare("SELECT side_id, print FROM piece_sides WHERE link = ?").get(link) as { side_id: number; print: string } | undefined;
  return row ? { side: Number(row.side_id), print: row.print } : null;
}

export function pieceSides(db: DatabaseSync): Array<{ link: string; side: number; print: string }> {
  return (db.prepare("SELECT link, side_id, print FROM piece_sides ORDER BY link").all() as Array<{ link: string; side_id: number; print: string }>).map((row) => ({ link: row.link, side: Number(row.side_id), print: row.print }));
}

/** The owner's yes (or no, which takes the yes back) for one piece to be seen from another side. */
export function setCrossing(db: DatabaseSync, link: string, sideId: number, yes: boolean, print: string): void {
  if (!yes) {
    db.prepare("DELETE FROM crossings WHERE link = ? AND side_id = ?").run(link, sideId);
    return;
  }
  mustExist(db, sideId);
  db.prepare("INSERT INTO crossings (link, side_id, print, said_at) VALUES (?, ?, ?, ?) ON CONFLICT (link, side_id) DO UPDATE SET print = excluded.print, said_at = excluded.said_at").run(link, sideId, print, now());
}

export function crossing(db: DatabaseSync, link: string, sideId: number): { print: string } | null {
  const row = db.prepare("SELECT print FROM crossings WHERE link = ? AND side_id = ?").get(link, sideId) as { print: string } | undefined;
  return row ? { print: row.print } : null;
}

export function crossings(db: DatabaseSync): Array<{ link: string; side: number; print: string }> {
  return (db.prepare("SELECT link, side_id, print FROM crossings ORDER BY link, side_id").all() as Array<{ link: string; side_id: number; print: string }>).map((row) => ({ link: row.link, side: Number(row.side_id), print: row.print }));
}
