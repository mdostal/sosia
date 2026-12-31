// Bulk load (rt-23): look at folders, leave out what must stay out, load what
// is new through the existing readers and lock, resume after a stop or kill,
// and return a report that adds up (with a counts-only text form for sharing).
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { ForgottenError } from "./choices.ts";
import { getMeta, openTwin } from "./home.ts";
import { readIntake, realOrResolved, SEEN_FILE, within } from "./intake.ts";
import { BusyError } from "./lock.ts";
import { addLinkedIn, addLinkedInLoose, hasLinkedInHeaders, isLinkedInExport, LINKEDIN_UNKNOWN_HEADERS, linkedInPartFor, LINKEDIN_READER, readLinkedIn, readLinkedInLoose, UnknownHeadersError, type AddedLinkedIn, type LinkedInRead } from "./material/linkedin.ts";
import { parseNote, type ParsedNote } from "./material/notes.ts";
import { MAX_FILE_BYTES, readFile, ReadError, type Read } from "./material/read.ts";
import { privateJson } from "./material/sound-worker.ts";
import { documentTextIdentity } from "./material/text-identity.ts";
import { addFileIn, keptOut, MirrorError, noteProgram, suggestIn, suggestionBatch, write } from "./record.ts";

export interface LoadOptions {
  folders: string[];
  copies?: string[];
  /** Folders of notes about what the owner corrected; kept with that origin. */
  corrections?: string[];
  /** File names left out by default (a health paper, a transcript, by its name) that the owner wants in. Never wins over the leave-out list. */
  keep?: string[];
  leaveOut?: string[];
  leaveOutFile?: string;
  look?: boolean;
  now?: string;
  signal?: AbortSignal;
}

export interface LoadFileEntry {
  name: string;
  kind: string;
  why?: string;
  /** The day a note about a correction gives itself. */
  date?: string;
}

export interface LoadReport {
  mode: "look" | "load";
  stopped: boolean;
  filesFound: number;
  refusedFolders: number;
  missingFolders: number;
  cameIn: LoadFileEntry[];
  sameAs: LoadFileEntry[];
  leftOut: LoadFileEntry[];
  couldNotRead: LoadFileEntry[];
  /** Files a stopped load did not come to; empty when it finished. */
  notReached: LoadFileEntry[];
  counts: {
    notReached: number;
    correctionsToLookAt: number;
    filesFound: number;
    cameIn: number;
    sameAs: number;
    leftOut: number;
    couldNotRead: number;
    refusedFolders: number;
    missingFolders: number;
    waiting: number;
    byType: Record<string, number>;
    leftOutByReason: Record<string, number>;
    couldNotReadByReason: Record<string, number>;
  };
}

type Seen = Record<string, { size: number; mtimeMs: number; mode?: number; ctimeMs?: number; archived?: boolean; failed?: string; linkedin?: number }>;

const TEXT_TYPES = new Set([".txt", ".md", ".text"]);
const SLIDE_TYPES = new Set([".pptx", ".odp"]);
const DOCUMENT_TYPES = new Set([".pdf", ".docx", ".doc", ".odt", ".rtf", ".html", ".htm"]);
const MAIL_TYPES = new Set([".eml", ".mbox", ".msg"]);
const TRANSCRIPT_TYPES = new Set([".vtt", ".srt"]);
const HEALTH_PATTERN = /(^|[\s._-])(health|medical|patient|diagnosis|prescription|bloodwork|lab[-_ ]?results?|doctor|clinic|hospital|therapy|vaccine|immunization|dental|hipaa)([\s._-]|$)/i;
const TRANSCRIPT_NAME_PATTERN = /(^|[\s._-])transcripts?([\s._-]|$)/i;

/** The origin a correction note is kept with. Its wording is not the owner's own. */
export const CORRECTIONS_ORIGIN = "notes of your corrections";

const NOT_READ = "not a kind Sosia reads";
const NO_WORDS = { pictures: "pictures only (scan without words)", none: "no text" } as const;
const keyOf = (file: string): string => createHash("sha256").update(file).digest("hex");
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const stemOf = (name: string): string => path.basename(name, path.extname(name)).toLowerCase();

const isTranscriptText = (bytes: Buffer): boolean => {
  const head = bytes.subarray(0, 64 * 1024).toString("utf8").replace(/^\uFEFF/, "");
  return /^WEBVTT\b/.test(head) || /^##\s+Transcript\s*$/m.test(head);
};

const noteDateOf = (text: string): string | undefined => /^(?:date|updated|created)\s*:\s*["']?(\d{4}(?:-\d{2}(?:-\d{2})?)?)["']?\s*$/im.exec(text)?.[1];

const whyNot = (error: unknown): string => {
  if (error instanceof BusyError) return "The twin is busy. Try again soon.";
  if (error instanceof ForgottenError) return error.message;
  if (error instanceof ReadError) return error.message;
  return "This file could not be read.";
};

function readSeen(home: string): Seen {
  const file = path.join(home, SEEN_FILE);
  try {
    return (JSON.parse(fs.readFileSync(file, "utf8")) as Seen) ?? {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`${SEEN_FILE} cannot be read: ${(error as Error).message}`);
  }
}

function writeSeen(home: string, seen: Seen): void {
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  privateJson(path.join(home, SEEN_FILE), seen);
}

/** Names and paths as they are compared: any case, one way of writing accents, one kind of slash. */
const fold = (file: string): string => file.replaceAll("\\", "/").normalize("NFC").toLowerCase();
const foldedWithin = (file: string, under: string): boolean => file === under || file.startsWith(under.endsWith("/") ? under : `${under}/`);

interface LeaveOutRules {
  /** Whole places, folded. */
  paths: string[];
  /** A name, or folders and a name, wherever they stand: "/private/", "/notes/diary.txt/". */
  names: string[];
}

function buildLeaveOut(home: string, opts: LoadOptions): LeaveOutRules {
  const raw: string[] = [...(opts.leaveOut ?? [])];
  if (opts.leaveOutFile) {
    raw.push(...fs.readFileSync(path.resolve(opts.leaveOutFile), "utf8").split(/\r?\n/).filter((line) => !line.trim().startsWith("#")));
  }
  const paths = [home, ...readIntake(home).refuse].flatMap((one) => [realOrResolved(one), path.resolve(one)]);
  const names: string[] = [];
  for (const entry of raw) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    if (path.isAbsolute(trimmed)) {
      paths.push(realOrResolved(trimmed), path.resolve(trimmed));
      continue;
    }
    const steps = fold(trimmed).split("/").filter((step) => step && step !== ".");
    if (steps.includes("..")) throw new Error("A leave-out entry with .. in it is not clear. Give the whole path, or only the name.");
    if (steps.length) names.push(`/${steps.join("/")}/`);
    // Written as a path from here, it means that place too.
    if (/[\\/]/.test(trimmed)) paths.push(realOrResolved(path.resolve(trimmed)));
  }
  return { paths: [...new Set(paths.map(fold))], names };
}

/** Whether a file or folder is left out, by its own name, any folder above it, or its place. */
function isLeftOut(full: string, rules: LeaveOutRules): boolean {
  return [...new Set([full, realOrResolved(full)])].map(fold).some((file) => rules.names.some((name) => `/${file}/`.includes(name)) || rules.paths.some((one) => foldedWithin(file, one)));
}

function classifyByName(name: string, keep: boolean): { kind: string; defaultLeaveOut?: string } {
  const ext = path.extname(name).toLowerCase();
  const stem = stemOf(name);
  if (MAIL_TYPES.has(ext)) return { kind: "mail", defaultLeaveOut: "mail is left out by default" };
  if (TRANSCRIPT_TYPES.has(ext) || (!keep && TRANSCRIPT_NAME_PATTERN.test(stem))) {
    return { kind: "transcript", defaultLeaveOut: "transcript is left out by default" };
  }
  if (!keep && HEALTH_PATTERN.test(stem)) {
    return { kind: "health", defaultLeaveOut: "health paper is left out by default" };
  }
  if (ext === ".csv") {
    if (linkedInPartFor(name)) return { kind: "linkedin" };
    return { kind: "unknown", defaultLeaveOut: NOT_READ };
  }
  if (ext === ".zip") return { kind: "zip" };
  if (SLIDE_TYPES.has(ext)) return { kind: "slides" };
  if (DOCUMENT_TYPES.has(ext)) return { kind: "document" };
  if (TEXT_TYPES.has(ext)) return { kind: "text" };
  return { kind: "unknown", defaultLeaveOut: NOT_READ };
}

/** What a named folder holds. A file belongs to the deepest named folder it lies in. */
type Role = "originals" | "copies" | "corrections";
interface Root {
  dir: string;
  role: Role;
}

interface DiscoveredFile {
  full: string;
  dir: string;
  name: string;
  root: Root;
  kind: string;
  leftOutReason?: string;
}

type Fate = "in" | "out" | "unread";
type Bucket = LoadFileEntry[];

function bump(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

const withoutEnding = (file: string): string => file.slice(0, file.length - path.posix.extname(file).length);

/**
 * Which originals a text copy belongs to. A folder of copies mirrors another
 * folder: a load folder, the folder it stands in, or one beside it. So the
 * way to the file must be the same in both, not only its last name. A copy is
 * called like its original with an ending added (report.docx.txt), or with
 * its own ending in place of the original's (report.txt).
 */
function originalsFinder(discovered: readonly DiscoveredFile[], closed: readonly string[], closedRoots: readonly string[], roots: readonly Root[]): (item: DiscoveredFile) => { files: DiscoveredFile[]; closed: boolean; unsure: boolean } {
  const byWay = new Map<string, DiscoveredFile[]>();
  const byStem = new Map<string, DiscoveredFile[]>();
  const add = (map: Map<string, DiscoveredFile[]>, key: string, item: DiscoveredFile): void => {
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  };
  for (const item of discovered) {
    if (item.root.role === "copies") continue;
    const full = fold(item.full);
    add(byWay, full, item);
    add(byStem, withoutEnding(full), item);
  }
  const shut = closed.map(fold);
  const bases = new Map<string, string[]>();
  const basesOf = (copies: Root): string[] => {
    let found = bases.get(copies.dir);
    if (!found) {
      const up = path.dirname(copies.dir);
      const beside = new Set<string>([up, ...roots.filter((one) => one.role !== "copies").map((one) => one.dir)]);
      // Only folders that are part of this load, found or refused; nothing is looked up on disk.
      for (const dir of [...discovered.map((item) => item.dir), ...closed]) {
        const way = path.relative(up, dir);
        if (way && !way.startsWith("..") && !path.isAbsolute(way)) beside.add(path.join(up, way.split(path.sep)[0]!));
      }
      beside.delete(copies.dir);
      found = [...beside].map(fold);
      bases.set(copies.dir, found);
    }
    return found;
  };
  return (item) => {
    const way = fold(path.relative(item.root.dir, item.full));
    const files = new Set<DiscoveredFile>();
    let inClosed = false;
    // Whether the copies mirror a closed folder itself cannot be seen from outside.
    let unsure = closedRoots.length > 0;
    for (const base of basesOf(item.root)) {
      if (shut.some((dir) => foldedWithin(base, dir))) { unsure ||= !path.posix.basename(base).startsWith("."); continue; }
      const at = `${base}/${withoutEnding(way)}`;
      for (const one of [...(byWay.get(at) ?? []), ...(byStem.get(at) ?? [])]) files.add(one);
      if (shut.some((dir) => foldedWithin(at, dir))) inClosed = true;
    }
    return { files: [...files], closed: inClosed, unsure };
  };
}

/** Keeps one document; a note about a correction is marked as one and its suggestions are made in the same step, so a stop never leaves half. Returns how many suggestions wait. */
function keepDocument(home: string, input: { name: string; bytes: Buffer }, read: Read, note: ParsedNote | null, now: string): number {
  return write(home, (db) => {
    const doc = addFileIn(db, home, { ...input, as: "document" }, read, { now });
    if (!note) return 0;
    noteProgram(db, doc.link, CORRECTIONS_ORIGIN);
    const batch = suggestionBatch(db);
    return note.items.filter((item) => suggestIn(db, { source: `${doc.link}#line=${item.line}`, change: item.change, passage: item.passage, place: item.to > item.line ? `lines ${item.line}-${item.to}` : `line ${item.line}` }, { now, batch }) === "added").length;
  });
}

/** Lets a signal through: reading text never waits for anything by itself. */
const breathe = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/**
 * Looks at or loads one or more folders into the twin.
 * With `look: true`, nothing is written anywhere.
 */
export async function loadFolders(home: string, opts: LoadOptions): Promise<LoadReport> {
  home = path.resolve(home);
  const look = !!opts.look;
  const now = opts.now ?? new Date().toISOString();

  // Verify own twin and read existing document hashes and text identities.
  const db = openTwin(home);
  const existingHashes = new Set<string>();
  const existingTextIds = new Set<string>();
  try {
    if (getMeta(db, "mode") !== "own") throw new MirrorError();
    const rows = db.prepare("SELECT hash, text FROM documents").all() as Array<{ hash: string; text: string }>;
    for (const row of rows) {
      existingHashes.add(row.hash);
      const textId = documentTextIdentity(row.text);
      if (textId) existingTextIds.add(textId);
    }
  } finally {
    db.close();
  }

  const rules = buildLeaveOut(home, opts);
  const seen = readSeen(home);

  const cameIn: Bucket = [];
  const sameAs: Bucket = [];
  const leftOut: Bucket = [];
  const couldNotRead: Bucket = [];
  const refusedDirs: string[] = [];
  let missingFolders = 0;
  let waiting = 0;
  let stopped = false;
  let correctionsToLookAt = 0;
  const keep = new Set((opts.keep ?? []).map((name) => fold(name.trim())));

  // Every named folder first, so a file's part in the load does not depend on which was named first.
  const roots: Root[] = [];
  const closedRoots: string[] = [];
  /** Folders behind a link: never entered either, and their copies stay out with them. */
  const linked: string[] = [];
  const refuse = (dir: string): void => { if (!refusedDirs.includes(dir)) refusedDirs.push(dir); };
  const nameRoot = (folder: string, role: Role): void => {
    const given = path.resolve(folder);
    const shut = (dir: string): void => {
      refuse(dir);
      if (role !== "copies") closedRoots.push(dir);
    };
    if (isLeftOut(given, rules)) return shut(realOrResolved(given));
    try {
      const dir = fs.realpathSync(given);
      if (!fs.statSync(dir).isDirectory()) missingFolders += 1;
      else roots.push({ dir, role });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EACCES" || code === "EPERM") shut(given);
      else missingFolders += 1;
    }
  };
  for (const folder of opts.folders) nameRoot(folder, "originals");
  for (const folder of opts.copies ?? []) nameRoot(folder, "copies");
  for (const folder of opts.corrections ?? []) nameRoot(folder, "corrections");
  // The deepest one wins; for one folder named twice, the more particular word does.
  const rank: Record<Role, number> = { originals: 0, copies: 1, corrections: 2 };
  const rootOf = (dir: string): Root => roots.filter((one) => within(dir, one.dir)).sort((a, b) => b.dir.length - a.dir.length || rank[b.role] - rank[a.role])[0]!;

  const walked = new Set<string>();
  const discovered: DiscoveredFile[] = [];
  const walk = (dir: string): void => {
    if (walked.has(dir)) return;
    walked.add(dir);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") { missingFolders += 1; return; }
      if (code === "EACCES" || code === "EPERM") {
        if (roots.some((one) => one.dir === dir && one.role !== "copies")) closedRoots.push(dir);
        return refuse(dir);
      }
      throw error;
    }
    const root = rootOf(dir);
    const subdirs: string[] = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const found = (kind: string, leftOutReason?: string): void => { discovered.push({ full, dir, name: entry.name, root, kind, ...(leftOutReason ? { leftOutReason } : {}) }); };
      if (entry.isSymbolicLink()) {
        found("link", "link");
        linked.push(full);
      }
      else if (entry.isDirectory()) {
        // Hidden folders and those on the list are never entered.
        if (entry.name.startsWith(".") || isLeftOut(full, rules)) refuse(full);
        else subdirs.push(full);
      } else if (!entry.isFile()) continue;
      else if (isLeftOut(full, rules)) found("leave-out", "on the leave-out list");
      else if (entry.name.startsWith(".")) found("hidden", "hidden file");
      else {
        const classified = classifyByName(entry.name, keep.has(fold(entry.name)));
        found(classified.kind, classified.defaultLeaveOut);
      }
    }
    for (const sub of subdirs) walk(sub);
  };
  for (const root of roots) walk(root.dir);

  const fate = new Map<DiscoveredFile, Fate>();
  /** Reasons that say nothing about the owner's wish, only that Sosia can make nothing of the file. */
  const UNREAD_WHYS = new Set<string>(Object.values(NO_WORDS));
  /** Every file is put in one place once, and what became of it decides about its copies. */
  const put = (bucket: Bucket, item: DiscoveredFile, kind: string, why?: string, date?: string): void => {
    if (fate.has(item)) throw new Error("A file was counted twice in this load");
    bucket.push({ name: item.name, kind, ...(why ? { why } : {}), ...(date ? { date } : {}) });
    // Only a file Sosia itself can make nothing of leaves the word to its text copy. What the owner
    // left out, forgot or closed off stays out in every form.
    const nothingInIt = why !== undefined && (why === NOT_READ || UNREAD_WHYS.has(why));
    fate.set(item, bucket === cameIn || bucket === sameAs ? "in" : nothingInIt ? "unread" : "out");
  };
  const couldNot = (item: DiscoveredFile, kind: string, error: unknown): void => {
    // A damaged or locked file (ReadError) has a copy worth reading; a forgotten one, or one the computer keeps shut, has not.
    const why = whyNot(error);
    if (error instanceof ReadError) UNREAD_WHYS.add(why);
    put(couldNotRead, item, kind, why);
  };
  const originalsOf = originalsFinder(discovered, [...refusedDirs, ...linked], closedRoots, roots);

  // Loose LinkedIn files of one folder are read as one export; a second file with the same name but for its case is another.
  const looseLinkedIn = new Map<string, DiscoveredFile[]>();
  const regularItems: DiscoveredFile[] = [];
  for (const item of discovered) {
    if (item.leftOutReason) put(leftOut, item, item.kind, item.leftOutReason);
    else if (item.kind === "linkedin" && item.root.role !== "copies") {
      let nth = 1;
      const key = (): string => `${item.dir}\0${nth}`;
      while (looseLinkedIn.get(key())?.some((one) => linkedInPartFor(one.name) === linkedInPartFor(item.name))) nth += 1;
      looseLinkedIn.set(key(), [...(looseLinkedIn.get(key()) ?? []), item]);
    } else regularItems.push(item);
  }
  // Corrections first, so the same words elsewhere do not take their place; copies last, when it is known what became of their originals.
  const turn: Record<Role, number> = { corrections: 0, originals: 1, copies: 2 };
  regularItems.sort((a, b) => turn[a.root.role] - turn[b.root.role]);

  const readAsLinkedIn = (item: DiscoveredFile): boolean => item.kind === "linkedin" || item.kind === "zip";
  const remember = (items: ReadonlyArray<{ item: DiscoveredFile; stat: fs.Stats }>): void => {
    if (look) return;
    for (const { item, stat } of items) seen[keyOf(item.full)] = { size: stat.size, mtimeMs: stat.mtimeMs, ...(readAsLinkedIn(item) ? { linkedin: LINKEDIN_READER } : {}) };
    writeSeen(home, seen);
  };
  const loadedBefore = (item: DiscoveredFile, stat: fs.Stats): boolean => {
    const before = seen[keyOf(item.full)];
    // Only a LinkedIn export is remembered from a zip; one read by an older reader is read again.
    return !!before && before.size === stat.size && before.mtimeMs === stat.mtimeMs && !before.failed && (!readAsLinkedIn(item) || before.linkedin === LINKEDIN_READER);
  };
  const sizeOf = (stat: fs.Stats): void => {
    if (stat.size > MAX_FILE_BYTES) throw new ReadError(`This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  };
  /** Reads a LinkedIn export, from its zip or its loose files, and puts every file it came from in one place. */
  const linkedIn = (items: ReadonlyArray<{ item: DiscoveredFile; stat: fs.Stats }>, read: () => LinkedInRead, store: () => AddedLinkedIn): void => {
    const all = (bucket: Bucket, why?: string): void => { for (const { item } of items) put(bucket, item, "linkedin", why); };
    try {
      const { text } = read();
      const hash = sha256(Buffer.from(text));
      keptOut(home, "document", [hash]);
      const textId = documentTextIdentity(text);
      const same = !!textId && existingTextIds.has(textId);
      // Also when this very document is there already: a load that was cut off may still owe its suggestions.
      if (!same || existingHashes.has(hash)) {
        if (!look) waiting += store().suggested;
        existingHashes.add(hash);
      }
      if (textId) existingTextIds.add(textId);
      remember(items);
      if (same) all(sameAs, "same text as a document already in the twin");
      else all(cameIn);
    } catch (error) {
      if (error instanceof MirrorError) throw error;
      // Turned down for its headers is left out, copies and all: its columns may be private ones.
      if (error instanceof UnknownHeadersError) all(leftOut, LINKEDIN_UNKNOWN_HEADERS);
      else for (const { item } of items) couldNot(item, "linkedin", error);
    }
  };

  for (const group of looseLinkedIn.values()) {
    await breathe();
    if (opts.signal?.aborted) { stopped = true; break; }
    const items: Array<{ item: DiscoveredFile; stat: fs.Stats; bytes: Buffer }> = [];
    let changed = false;
    for (const item of group) {
      try {
        const stat = fs.lstatSync(item.full);
        sizeOf(stat);
        const bytes = fs.readFileSync(item.full);
        const part = linkedInPartFor(item.name);
        if (!part || !hasLinkedInHeaders(part, bytes)) {
          put(leftOut, item, "linkedin", LINKEDIN_UNKNOWN_HEADERS);
          continue;
        }
        if (!loadedBefore(item, stat)) changed = true;
        items.push({ item, stat, bytes });
      } catch (error) {
        couldNot(item, "linkedin", error);
      }
    }
    if (!items.length) continue;
    if (!changed) {
      for (const { item } of items) put(sameAs, item, "linkedin", "already loaded");
      continue;
    }
    const files = items.map(({ item, bytes }) => ({ name: item.name, bytes }));
    linkedIn(items, () => readLinkedInLoose(files), () => addLinkedInLoose(home, { name: `LinkedIn export (${path.basename(group[0]!.dir)})`, files }, { now }));
  }

  for (const item of regularItems) {
    await breathe();
    if (opts.signal?.aborted) { stopped = true; break; }
    if (item.root.role === "copies") {
      const { files, closed, unsure } = originalsOf(item);
      // Not come to because the load was stopped: neither is its copy.
      if (files.some((one) => !fate.has(one))) { stopped = true; continue; }
      // A file without an ending says little about whose copy this is when there is another that fits.
      const telling = files.filter((one) => files.length === 1 || fate.get(one) !== "unread" || path.extname(one.name) !== "");
      const became = (telling.length ? telling : files).map((one) => fate.get(one)!);
      if (closed || became.includes("out")) { put(leftOut, item, item.kind, "text copy of a file that is left out"); continue; }
      if (!files.length && unsure) { put(leftOut, item, item.kind, "text copy that may belong to a closed folder"); continue; }
      if (became.length && became.every((one) => one === "in")) { put(sameAs, item, item.kind, "text copy of an original in this load"); continue; }
      if (item.kind === "linkedin") { put(leftOut, item, "unknown", NOT_READ); continue; }
      // No original, or one without words (a scan): the copy is the only text there is.
    }
    const correction = item.root.role === "corrections";
    const kind = correction ? "correction" : item.kind;
    try {
      const stat = fs.lstatSync(item.full);
      if (!stat.isFile()) { put(leftOut, item, kind, "not a regular file"); continue; }
      if (loadedBefore(item, stat)) { put(sameAs, item, kind, "already loaded"); continue; }
      sizeOf(stat);
      const bytes = fs.readFileSync(item.full);

      // Only a LinkedIn export is read from a zip.
      if (item.kind === "zip") {
        if (!isLinkedInExport(item.name, bytes)) put(leftOut, item, "unknown", NOT_READ);
        else linkedIn([{ item, stat }], () => readLinkedIn(bytes), () => addLinkedIn(home, { name: item.name, bytes }, { now }));
        continue;
      }
      // Plain text that turns out to be a transcript is left out by default.
      if (item.kind === "text" && !keep.has(fold(item.name)) && isTranscriptText(bytes)) { put(leftOut, item, "transcript", "transcript is left out by default"); continue; }

      const hash = sha256(bytes);
      if (existingHashes.has(hash)) { remember([{ item, stat }]); put(sameAs, item, kind, "same bytes as a document already in the twin"); continue; }
      const read = await readFile(item.name, bytes);
      // A forgotten paper stays out with or without words in it, and so does its copy.
      keptOut(home, "document", [hash]);
      if (!read.text.trim()) { put(couldNotRead, item, kind, read.note === "pictures only" ? NO_WORDS.pictures : NO_WORDS.none); continue; }
      keptOut(home, "document", [sha256(Buffer.from(read.text))]);
      const textId = documentTextIdentity(read.text);
      if (textId && existingTextIds.has(textId)) { remember([{ item, stat }]); put(sameAs, item, kind, "same text as a document already in the twin"); continue; }

      const note = correction ? parseNote(read.text) : null;
      if (!look) waiting += keepDocument(home, { name: item.name, bytes }, read, note, now);
      existingHashes.add(hash);
      if (textId) existingTextIds.add(textId);
      remember([{ item, stat }]);
      put(cameIn, item, kind, undefined, correction ? noteDateOf(read.text) : undefined);
      if (note && !note.items.some(({ change }) => change.do === "evidence" && change.stance === "denies")) correctionsToLookAt += 1;
    } catch (error) {
      if (error instanceof MirrorError || fate.has(item)) throw error;
      couldNot(item, kind, error);
    }
  }
  const refusedFolders = refusedDirs.length;

  const byType: Record<string, number> = {};
  for (const entry of cameIn) bump(byType, entry.kind);
  const leftOutByReason: Record<string, number> = {};
  for (const entry of leftOut) bump(leftOutByReason, entry.why ?? "left out");
  const couldNotReadByReason: Record<string, number> = {};
  for (const entry of couldNotRead) bump(couldNotReadByReason, entry.why ?? "could not be read");

  const filesFound = discovered.length;
  const notReached = discovered.filter((item) => !fate.has(item)).map((item) => ({ name: item.name, kind: item.kind }));

  return {
    mode: look ? "look" : "load",
    stopped,
    filesFound,
    refusedFolders,
    missingFolders,
    cameIn,
    sameAs,
    leftOut,
    couldNotRead,
    notReached,
    counts: {
      notReached: notReached.length,
      correctionsToLookAt,
      filesFound,
      cameIn: cameIn.length,
      sameAs: sameAs.length,
      leftOut: leftOut.length,
      couldNotRead: couldNotRead.length,
      refusedFolders,
      missingFolders,
      waiting,
      byType,
      leftOutByReason,
      couldNotReadByReason,
    },
  };
}

/**
 * Formats a load report as plain text for sharing: counts only, never any file
 * name, folder name, path, or owner name.
 */
export function formatShareableReport(report: LoadReport): string {
  const c = report.counts;
  const lines: string[] = [];
  lines.push(report.mode === "look" ? "Sosia load preview (nothing stored)" : "Sosia load report");
  if (report.stopped) lines.push("Status: stopped before finishing (run again to continue)");
  lines.push(`Files found: ${c.filesFound}`);
  lines.push(`Came in: ${c.cameIn}`);
  lines.push(`The same as: ${c.sameAs}`);
  lines.push(`Left out: ${c.leftOut}`);
  lines.push(`Could not be read: ${c.couldNotRead}`);
  if (c.notReached > 0) lines.push(`Not reached yet: ${c.notReached}`);
  if (c.correctionsToLookAt > 0) lines.push(`Corrections to look at: ${c.correctionsToLookAt}`);
  if (c.refusedFolders > 0) lines.push(`Refused folders: ${c.refusedFolders}`);
  if (c.missingFolders > 0) lines.push(`Missing folders: ${c.missingFolders}`);
  if (report.mode === "load") lines.push(`Waiting for owner's yes: ${c.waiting}`);

  const types = Object.entries(c.byType).sort(([a], [b]) => a.localeCompare(b));
  if (types.length) {
    lines.push("By type:");
    for (const [kind, count] of types) lines.push(`  ${kind}: ${count}`);
  }
  const leftOutReasons = Object.entries(c.leftOutByReason).sort(([a], [b]) => a.localeCompare(b));
  if (leftOutReasons.length) {
    lines.push("Left out reasons:");
    for (const [reason, count] of leftOutReasons) lines.push(`  ${reason}: ${count}`);
  }
  const failedReasons = Object.entries(c.couldNotReadByReason).sort(([a], [b]) => a.localeCompare(b));
  if (failedReasons.length) {
    lines.push("Could not be read reasons:");
    for (const [reason, count] of failedReasons) lines.push(`  ${reason}: ${count}`);
  }
  return lines.join("\n");
}
