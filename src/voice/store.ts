// voice.db (story vt-01): the store for how the owner sounds, beside the twin.
// It holds the decks of cards, the two versions of each message (and which
// voice wrote each, which never leaves the server before its round ends), the
// rounds, every answer, and the words being typed for a fix. An answer is
// always a new row: undo and change add rows too, so the history stays and the
// latest one counts. Nothing here reads or writes twin.db, so it works the same
// on a mirror and outlives an import.
//
// Mode 0600, application id SOSV, a format number (user_version) and an
// upgrade path: VOICE_STEPS[k] takes a file from format k to k + 1. A file
// written by a newer Sosia, or one that is not a voice store, is refused and
// nothing in it is changed. secure_delete is on for every connection, so a
// draft that is dropped does not linger in free pages.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** "SOSV" in ASCII. */
export const VOICE_APPLICATION_ID = 0x534f5356;
export const VOICE_FILE = "voice.db";

/** Each step takes the store one format further. The format is the number of steps. */
export const VOICE_STEPS: readonly string[] = [
  `
  -- A deck as it came in, known by the hash of its file, so the same file adds nothing twice.
  CREATE TABLE decks (id INTEGER PRIMARY KEY, print TEXT NOT NULL UNIQUE, added_at TEXT NOT NULL);
  -- A card: one invented message. flip says which version is shown first, chosen at random once and kept.
  -- test: a card that only measures; it never teaches, and the window does not hear it before its round ends.
  CREATE TABLE cards (
    n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, deck INTEGER NOT NULL REFERENCES decks (id),
    to_whom TEXT NOT NULL, about TEXT NOT NULL, plain TEXT NOT NULL,
    test INTEGER NOT NULL CHECK (test IN (0, 1)), flip INTEGER NOT NULL CHECK (flip IN (0, 1)), added_at TEXT NOT NULL
  );
  -- The two versions of a card, side 0 and 1 as the deck gave them, and the voice that wrote each.
  CREATE TABLE versions (
    card INTEGER NOT NULL REFERENCES cards (n) ON DELETE CASCADE, side INTEGER NOT NULL CHECK (side IN (0, 1)),
    voice TEXT NOT NULL, text TEXT NOT NULL, PRIMARY KEY (card, side)
  );
  -- A round: the five cards it was dealt, in order. Where it stands is read from its answers.
  CREATE TABLE rounds (n INTEGER PRIMARY KEY, cards TEXT NOT NULL, started_at TEXT NOT NULL);
  -- Every step, never changed and never deleted while its card is there.
  -- what: answer (to a card in the round), change (of an earlier answer) or undo (of the step in undoes).
  -- answer: first and second as the versions were shown; later counts for nobody; fixed carries the owner's words.
  CREATE TABLE answers (
    id INTEGER PRIMARY KEY, round INTEGER NOT NULL REFERENCES rounds (n),
    card INTEGER REFERENCES cards (n) ON DELETE CASCADE,
    what TEXT NOT NULL CHECK (what IN ('answer', 'change', 'undo')),
    answer TEXT CHECK (answer IN ('first', 'second', 'neither', 'later', 'fixed')),
    words TEXT, undoes INTEGER REFERENCES answers (id), at TEXT NOT NULL,
    CHECK ((what = 'undo') = (undoes IS NOT NULL AND answer IS NULL)),
    CHECK ((answer = 'fixed') = (words IS NOT NULL))
  );
  CREATE INDEX answers_by_card ON answers (card, id);
  CREATE INDEX answers_by_round ON answers (round, id);
  -- The words of a fix while they are typed. Dropped once the fix is saved.
  CREATE TABLE typing (card INTEGER PRIMARY KEY REFERENCES cards (n) ON DELETE CASCADE, words TEXT NOT NULL, at TEXT NOT NULL);
  `,
  `
  -- How a round showed its cards (vt-06): hand (two versions, one in front), both (one card, a version at a
  -- time, keep one), one (one version alone, yes or no). Kept per round, so the way never changes inside one.
  -- A round dealt the one way lists [card, half] pairs in cards instead of card numbers.
  ALTER TABLE rounds ADD COLUMN way TEXT NOT NULL DEFAULT 'hand' CHECK (way IN ('hand', 'both', 'one'));
  -- half: set on an answer to one version alone (the one way), 0 for the first version as shown, 1 for the
  -- second. Its answer is that version's own name for yes, neither for no, later or fixed.
  ALTER TABLE answers ADD COLUMN half INTEGER CHECK (half IN (0, 1));
  -- The owner's choice in Settings: one of the three ways, or mix (another way each round).
  CREATE TABLE style (id INTEGER PRIMARY KEY CHECK (id = 1), way TEXT NOT NULL CHECK (way IN ('hand', 'both', 'one', 'mix')));
  `,
  `
  -- Audience marks are independent of answers. Withdrawal adds a row; the latest id counts.
  CREATE TABLE fits (
    id INTEGER PRIMARY KEY, card INTEGER NOT NULL REFERENCES cards (n) ON DELETE CASCADE,
    half INTEGER NOT NULL CHECK (half IN (0, 1)),
    audience TEXT NOT NULL CHECK (audience IN ('work', 'friends')),
    marked INTEGER NOT NULL CHECK (marked IN (0, 1)), at TEXT NOT NULL
  );
  CREATE INDEX fits_by_card ON fits (card, half, audience, id);
  `,
  `
  -- Intended audience is generation metadata, never an owner mark. Old cards stay unknown.
  ALTER TABLE cards ADD COLUMN audience TEXT CHECK (audience IN ('work', 'friends'));
  `,
];

export class VoiceStoreError extends Error {
  readonly newer: boolean;
  constructor(message: string, newer = false) {
    super(message);
    this.newer = newer;
  }
}

export const voicePath = (home: string): string => path.join(home, VOICE_FILE);

const pragma = (db: DatabaseSync, name: string): number => Number(Object.values(db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown>)[0]);

/** A file made but never filled (a stop right after it was made): no id, no format, nothing in it. Taken as new. */
const neverFilled = (db: DatabaseSync): boolean =>
  pragma(db, "application_id") === 0 && pragma(db, "user_version") === 0 && pragma(db, "page_count") <= 1 && !db.prepare("SELECT 1 FROM sqlite_master LIMIT 1").get();

/** Whether a file is a voice store this Sosia can read; a reason when it is not. For the restore check. */
export function voiceFileProblem(file: string, steps: readonly string[] = VOICE_STEPS): string | null {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    // openVoice fills such a file in, so a backup taken before that restores too.
    if (neverFilled(db)) return null;
    if (pragma(db, "application_id") !== VOICE_APPLICATION_ID) return "is not a voice store";
    if (pragma(db, "user_version") > steps.length) return "was written by a newer Sosia";
    return null;
  } finally {
    db.close();
  }
}

/**
 * Opens voice.db in the twin's folder, making it on first use and taking an
 * older one forward. `steps` is for tests of the upgrade path.
 */
export function openVoice(home: string, steps: readonly string[] = VOICE_STEPS): DatabaseSync {
  const file = voicePath(home);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    try {
      fs.closeSync(fs.openSync(file, "wx", 0o600));
    } catch (error) {
      // Two first uses at once: the other made it.
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    const id = pragma(db, "application_id");
    const format = pragma(db, "user_version");
    if (!neverFilled(db) && id !== VOICE_APPLICATION_ID) throw new VoiceStoreError(`${file} is not a voice store; nothing was changed`);
    if (format > steps.length) throw new VoiceStoreError(`${file} was written by a newer Sosia; nothing was changed`, true);
    db.exec("PRAGMA secure_delete = ON; PRAGMA foreign_keys = ON");
    if (format < steps.length) {
      db.exec("BEGIN IMMEDIATE");
      try {
        // Read again inside the lock: another connection may have taken it forward meanwhile.
        const now = pragma(db, "user_version");
        for (let k = now; k < steps.length; k++) db.exec(steps[k]!);
        db.exec(`PRAGMA application_id = ${VOICE_APPLICATION_ID}; PRAGMA user_version = ${steps.length}`);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
    fs.chmodSync(file, 0o600);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Runs `work` in one write transaction. */
export function inWrite<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = work();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
