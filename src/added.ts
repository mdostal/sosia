// What the owner added lately (story ap-09), for the Add screen: the
// documents they brought and the transcripts they gave, newest first. Each
// says where it stands, so the owner sees what the twin can search and what
// waits for them: a document waits for lines to be marked, a transcript may
// be held. "On the map" names the facts the owner said yes to from it.
import type { DatabaseSync } from "node:sqlite";

import type { Hold } from "../web/src/api/papers.ts";
import { getMeta } from "./home.ts";
import { type HiddenFacts, hiddenFacts } from "./hidden-facts.ts";
import { choicesOf, metadataOf } from "./index-recordings.ts";
import { documentPageUrl } from "./material/text-identity.ts";
import { documentHolds, paperHolds } from "./paper-held.ts";
import { recordingHoldOf } from "./recording-hold.ts";
import { isOwner } from "./recordings.ts";
import { factHidden, statesFor } from "./state.ts";

export interface AddedDocument {
  kind: "document";
  link: string;
  id: number;
  /** Null while it is held: a file's name can be the private part. */
  name: string | null;
  /** The address a fetched web page came from, or null/undefined for files. */
  url?: string | null;
  addedAt: string;
  /** "no text": the file is kept, but nothing could be read out of it. */
  note: "no text" | "pictures only" | null;
  lineCount: number;
  /** Why it waits, or null. */
  held: string | null;
  /** Structured hold state and reason code for the window (rt-55); never quotes the paper. */
  hold: Hold;
  /** How many facts show nowhere while it is held. */
  hiddenFacts: number;
  suggestions: { waiting: number; kept: number };
  onTheMap: string[];
}

export interface AddedRecording {
  kind: "recording";
  link: string;
  id: number;
  /** Null while it is held: its title can be the private part. */
  name: string | null;
  addedAt: string;
  /** Why it waits, or null when the owner's turns are searchable. */
  held: string | null;
  /** The speakers in it, and which of them are the owner. */
  speakers: Array<{ name: string; owner: boolean; atSeconds?: number }>;
  /** The owner said it is not private, or holds it: they can say otherwise. */
  released: boolean;
  heldByOwner: boolean;
  hiddenFacts: number;
  onTheMap: string[];
}

export type Added = AddedDocument | AddedRecording;

const ownerNames = (db: DatabaseSync): string[] => {
  try {
    const names = JSON.parse(getMeta(db, "owner_names") ?? "[]") as unknown;
    return Array.isArray(names) ? names.filter((name): name is string => typeof name === "string") : [];
  } catch {
    return [];
  }
};

/** Names of the standing facts with evidence from a source under this link. */
function onTheMap(db: DatabaseSync, link: string, states: ReturnType<typeof statesFor>): string[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT n.id, n.name FROM career_evidence e JOIN career_nodes n ON e.target = 'node:' || n.id
       WHERE (e.source = ? OR e.source LIKE ?) AND n.invalidated_at IS NULL ORDER BY n.name`,
    )
    .all(link, `${link}#%`) as Array<{ id: number; name: string }>;
  return rows.filter((row) => !factHidden(states, Number(row.id))).map((row) => row.name);
}

/** The documents and transcripts the owner added, newest first. Commits a repository sync kept (so-23) are not among them. */
export function listAdded(db: DatabaseSync, opts: { limit?: number } = {}): { items: Added[] } {
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 50), 1), 200);
  const items: Added[] = [];
  const states = statesFor(db);
  let counted: HiddenFacts | undefined;
  const hidden = (): HiddenFacts => (counted ??= hiddenFacts(db));
  const documents = db.prepare("SELECT id, hash, name, text, added_at, read_note FROM documents WHERE hash NOT LIKE 'commit:%' ORDER BY added_at DESC, id DESC LIMIT ?").all(limit) as Array<{ id: number; hash: string; name: string; text: string; read_note: "pictures only" | null; added_at: string }>;
  const counts = db.prepare("SELECT state, count(*) AS n FROM suggestions WHERE from_source LIKE ? GROUP BY state");
  const paper = documentHolds(db);
  const holdOf = paperHolds(db);
  for (const row of documents) {
    const link = `sosia:document/${row.id}`, held = paper(row.id), hold = holdOf(row.id);
    const url = held === null ? documentPageUrl(db, row.hash) : null;
    const by = Object.fromEntries((counts.all(`${link}#%`) as Array<{ state: string; n: number }>).map((count) => [count.state, count.n]));
    items.push({
      kind: "document",
      link,
      id: Number(row.id),
      name: held === null ? row.name : null,
      ...(url ? { url } : {}),
      addedAt: row.added_at,
      note: row.text.trim() ? null : row.read_note ?? "no text",
      lineCount: row.text.trim() ? row.text.split("\n").length : 0,
      held,
      hold,
      hiddenFacts: held === null ? 0 : (hidden().by.get(link) ?? 0),
      suggestions: { waiting: Number(by.waiting ?? 0), kept: Number(by.yes ?? 0) },
      onTheMap: held === null ? onTheMap(db, link, states) : [],
    });
  }
  const names = ownerNames(db);
  const recordings = db.prepare("SELECT id, title, metadata, ingested_at FROM episodes WHERE source = 'transcript' ORDER BY ingested_at DESC, id DESC LIMIT ?").all(limit) as Array<{ id: number; title: string; metadata: string; ingested_at: string }>;
  const speakers = db.prepare("SELECT speaker, min(at_seconds) AS at FROM passages WHERE recording_id = ? GROUP BY speaker ORDER BY min(seq)");
  for (const row of recordings) {
    const choices = choicesOf(row.metadata);
    const media = metadataOf(row.metadata).localMedia === true;
    const own = [...(media ? [] : names), ...(choices.ownerSpeakers ?? [])];
    const link = `sosia:recording/${row.id}`, held = recordingHoldOf(db, row.id);
    items.push({
      kind: "recording",
      link,
      id: Number(row.id),
      name: held === null ? row.title : null,
      addedAt: row.ingested_at,
      held,
      speakers: (speakers.all(row.id) as Array<{ speaker: string | null; at: number | null }>).filter((turn) => turn.speaker).map((turn) => ({ name: turn.speaker!, owner: isOwner(turn.speaker!, own), ...(media && turn.at !== null ? { atSeconds: turn.at } : {}) })),
      released: choices.notPrivate === true,
      heldByOwner: choices.heldByOwner === true,
      hiddenFacts: held === null ? 0 : (hidden().by.get(link) ?? 0),
      onTheMap: held === null ? onTheMap(db, link, states) : [],
    });
  }
  items.sort((a, b) => (a.addedAt < b.addedAt ? 1 : a.addedAt > b.addedAt ? -1 : b.id - a.id));
  return { items: items.slice(0, limit) };
}
