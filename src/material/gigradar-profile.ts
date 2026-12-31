// GigRadar's feed (rt-13). GigRadar writes a folder (`gigradar export --for-sosia DIR`);
// this adapter reads it. It never opens GigRadar's database. Nothing here is confirmed.
// The folder is emptied after it is read. A resume marked as a copy of a base is kept
// and never counts as a new source. The same text in several files is one source.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { careerNodeKey } from "../graph/index.ts";
import { openTwin } from "../home.ts";
import { addDocument, addTranscript, listSuggestions, noteProgram, refusedAcross, suggest, write, type Change } from "../record.ts";

export const FEED_FORMAT = 1;
export const PROGRAM = "gigradar" as const;

export interface FeedFile {
  name: string;
  text: string;
  kind: "original" | "resume";
  /** Hash of the base this resume was tailored from. A copy is not a new source. */
  copyOf?: string;
}

export interface FeedRole {
  employer: string;
  title: string;
  from?: string;
  to?: string;
  /** The words the date and the job were read from. The same text is one source. */
  passage: string;
  /** File names that hold this passage. */
  in: string[];
}

export interface FeedRecording {
  id: string;
  title: string;
  /** A transcript: lines of "Name: words". */
  text: string;
  at?: string;
}

export interface Feed {
  writtenAt?: string;
  files: FeedFile[];
  roles: FeedRole[];
  recordings?: FeedRecording[];
}

export interface FeedReport {
  suggested: number;
  seen: number;
  kept: number;
  /** Distinct texts that count as a source. Copies of a base do not. */
  sources: number;
  recordings: number;
}

const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex");
const squeeze = (text: string): string => text.replace(/\s+/g, " ").trim();

function chmodOwner(file: string, mode: number): void {
  fs.chmodSync(file, mode);
}

/** Writes the folder GigRadar hands over: the directory 0700, every file 0600. */
export function writeForSosia(dir: string, feed: Feed): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodOwner(dir, 0o700);
  const files = feed.files.map((file) => ({ ...file, hash: hashOf(file.text) }));
  const manifest = {
    format: FEED_FORMAT,
    writtenAt: feed.writtenAt ?? new Date().toISOString(),
    files: files.map((file) => ({ hash: file.hash, name: file.name, kind: file.kind, ...(file.copyOf ? { copyOf: file.copyOf } : {}) })),
    recordings: (feed.recordings ?? []).map((recording) => recording.id),
  };
  const writeFile = (name: string, body: string): void => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    chmodOwner(path.dirname(file), 0o700);
    fs.writeFileSync(file, body, { mode: 0o600 });
    chmodOwner(file, 0o600);
  };
  writeFile("manifest.json", `${JSON.stringify(manifest, null, 2)}\n`);
  writeFile("profile.json", `${JSON.stringify({ roles: feed.roles }, null, 2)}\n`);
  for (const file of files) writeFile(path.join("files", file.hash), file.text);
  for (const recording of feed.recordings ?? []) {
    writeFile(path.join("recordings", `${recording.id}.json`), `${JSON.stringify({ id: recording.id, title: recording.title, text: recording.text, at: recording.at ?? null })}\n`);
  }
  chmodOwner(dir, 0o700);
  return dir;
}

interface ManifestFile {
  hash: string;
  name: string;
  kind: "original" | "resume";
  copyOf?: string;
}

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
}

/** How many sources a feed counts: one per distinct passage, never a copy of a base. */
export function sourceCount(feed: Feed): number {
  const copies = new Set(feed.files.filter((file) => file.copyOf).map((file) => file.name));
  const texts = new Set<string>();
  for (const role of feed.roles) {
    const counted = role.in.filter((name) => !copies.has(name));
    if (counted.length) texts.add(squeeze(role.passage));
  }
  return texts.size;
}

function emptyDir(dir: string): void {
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) continue;
    fs.rmSync(file, { recursive: true, force: true });
  }
}

/**
 * Reads one export into an own twin. Suggestions wait for the owner's yes.
 * A fact the owner already refused, from any source, is not asked again.
 * The folder is emptied when the read finishes.
 */
export function readGigradarFeed(home: string, dir: string, opts: { now?: string } = {}): FeedReport {
  if (!fs.existsSync(path.join(dir, "manifest.json"))) return { suggested: 0, seen: 0, kept: 0, sources: 0, recordings: 0 };
  const manifest = readJson(path.join(dir, "manifest.json")) as { format: number; files: ManifestFile[] };
  if (manifest.format !== FEED_FORMAT) throw new Error(`This export is format ${manifest.format}; Sosia reads format ${FEED_FORMAT}.`);
  const profile = readJson(path.join(dir, "profile.json")) as { roles: FeedRole[] };
  const files = new Map(manifest.files.map((file) => [file.name, file]));

  let kept = 0;
  for (const file of manifest.files) {
    const text = fs.readFileSync(path.join(dir, "files", file.hash), "utf8");
    const added = addDocument(home, { name: file.name, text, file: file.hash }, opts);
    if (added.added) kept += 1;
  }
  const db = openTwin(home);
  let refused: Set<string>;
  try {
    refused = new Set(listSuggestions(db, "no").map((row) => `${row.change.do}\u0000${row.change.kind}\u0000${careerNodeKey(row.change.kind, row.change.name)}`));
  } finally {
    db.close();
  }
  let suggested = 0;
  let seen = 0;
  const counted = new Set<string>();
  for (const role of profile.roles) {
    const holders = role.in.map((name) => files.get(name)).filter((file): file is ManifestFile => Boolean(file) && !file!.copyOf);
    if (!holders.length) continue;
    const passage = role.passage.trim();
    if (!passage) continue;
    const text = squeeze(passage);
    counted.add(text);
    const title = `${role.title} at ${role.employer}`.replace(/\s+/g, " ").trim();
    const change: Change = { do: "fact", kind: "role", name: title, ...(role.from ? { from: role.from } : {}), ...(role.to ? { to: role.to } : {}) };
    const key = `${change.do}\u0000${change.kind}\u0000${careerNodeKey(change.kind, change.name)}`;
    if (refused.has(key) || refusedAcrossOpen(home, change)) {
      seen += 1;
      continue;
    }
    const source = `gigradar:${hashOf(text)}`;
    const said = suggest(home, { source, change, passage, place: "GigRadar", program: PROGRAM }, opts);
    if (said === "added") {
      suggested += 1;
      refused.add(key);
    } else seen += 1;
  }
  let recordings = 0;
  const recordingDir = path.join(dir, "recordings");
  if (fs.existsSync(recordingDir)) {
    for (const name of fs.readdirSync(recordingDir)) {
      if (!name.endsWith(".json")) continue;
      const recording = readJson(path.join(recordingDir, name)) as FeedRecording;
      const added = addTranscript(home, { name: recording.title, text: recording.text, ...(recording.at ? { date: recording.at } : {}) }, opts);
      if (added.added) recordings += 1;
      write(home, (twin) => noteProgram(twin, added.link, PROGRAM));
    }
  }
  emptyDir(dir);
  return { suggested, seen, kept, sources: counted.size, recordings };
}

function refusedAcrossOpen(home: string, change: Change): boolean {
  const db = openTwin(home);
  try {
    return refusedAcross(db, change);
  } finally {
    db.close();
  }
}
