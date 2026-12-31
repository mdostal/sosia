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
import { addLinkedIn, addLinkedInLoose, isLinkedInExport, linkedInPartFor, readLinkedIn, readLinkedInLoose } from "./material/linkedin.ts";
import { parseNote } from "./material/notes.ts";
import { MAX_FILE_BYTES, readFile, ReadError } from "./material/read.ts";
import { privateJson } from "./material/sound-worker.ts";
import { documentTextIdentity } from "./material/text-identity.ts";
import { addFile, addFileIn, MirrorError, noteProgram, suggestIn, suggestionBatch, write } from "./record.ts";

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

type Seen = Record<string, { size: number; mtimeMs: number; mode?: number; ctimeMs?: number; archived?: boolean; failed?: string }>;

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

interface LeaveOutRules {
  paths: string[];
  names: Set<string>;
}

function buildLeaveOut(home: string, opts: LoadOptions): LeaveOutRules {
  const raw: string[] = [...(opts.leaveOut ?? [])];
  if (opts.leaveOutFile) {
    const content = fs.readFileSync(path.resolve(opts.leaveOutFile), "utf8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      raw.push(trimmed);
    }
  }
  const intake = readIntake(home);
  const paths: string[] = [realOrResolved(home), ...intake.refuse.map(realOrResolved)];
  const names = new Set<string>();
  for (const entry of raw) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    if (path.isAbsolute(trimmed) || trimmed.includes("/") || trimmed.includes("\\")) {
      paths.push(realOrResolved(path.resolve(trimmed)));
    } else {
      names.add(trimmed.toLowerCase());
    }
  }
  return { paths, names };
}

function isLeftOutPath(fullPath: string, name: string, rules: LeaveOutRules): boolean {
  if (rules.names.has(name.toLowerCase())) return true;
  const real = realOrResolved(fullPath);
  return rules.paths.some((p) => within(real, p));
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

interface DiscoveredFile {
  full: string;
  dir: string;
  name: string;
  isCopy: boolean;
  /** For a copy: its path inside the folder of copies. */
  inCopies?: string;
  kind: string;
  leftOutReason?: string;
}

type Fate = "in" | "out" | "unread" | "waiting";
type Bucket = LoadFileEntry[];

function bump(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

/** A path as copies and originals are matched: folders and name, any case, one way of writing accents. */
const matchKey = (file: string): string => file.split(path.sep).join("/").normalize("NFC").toLowerCase();
const withoutEnding = (file: string): string => file.slice(0, file.length - path.posix.extname(file).length);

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
  let refusedFolders = 0;
  let missingFolders = 0;
  let waiting = 0;
  let stopped = false;

  const keep = new Set((opts.keep ?? []).map((name) => name.trim().toLowerCase()));
  const correctionRoots = (opts.corrections ?? []).map((f) => realOrResolved(path.resolve(f)));
  const isCorrection = (item: DiscoveredFile): boolean => correctionRoots.some((root) => within(item.full, root));
  let correctionsToLookAt = 0;

  const copyRoots = (opts.copies ?? []).map((f) => realOrResolved(path.resolve(f)));
  const isUnderCopyRoot = (dir: string): boolean => copyRoots.some((c) => within(dir, c));

  const walked = new Set<string>();
  const discovered: DiscoveredFile[] = [];

  const walk = (dir: string, isCopy: boolean): void => {
    if (walked.has(dir)) return;
    walked.add(dir);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        missingFolders += 1;
        return;
      }
      if (code === "EACCES" || code === "EPERM") {
        refusedFolders += 1;
        return;
      }
      throw error;
    }

    const subdirs: string[] = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        discovered.push({ full, dir, name: entry.name, isCopy, kind: "link", leftOutReason: "link" });
        continue;
      }
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".")) {
          // Hidden folders are refused/left out without entering.
          refusedFolders += 1;
          continue;
        }
        if (isLeftOutPath(full, entry.name, rules)) {
          refusedFolders += 1;
          continue;
        }
        subdirs.push(full);
        continue;
      }
      if (!entry.isFile()) continue;

      if (isLeftOutPath(full, entry.name, rules)) {
        discovered.push({ full, dir, name: entry.name, isCopy, kind: "leave-out", leftOutReason: "on the leave-out list" });
        continue;
      }
      if (entry.name.startsWith(".")) {
        discovered.push({ full, dir, name: entry.name, isCopy, kind: "hidden", leftOutReason: "hidden file" });
        continue;
      }
      const classified = classifyByName(entry.name, keep.has(entry.name.toLowerCase()));
      discovered.push({
        full,
        dir,
        name: entry.name,
        isCopy,
        kind: classified.kind,
        ...(classified.defaultLeaveOut ? { leftOutReason: classified.defaultLeaveOut } : {}),
      });
    }
    for (const sub of subdirs) walk(sub, isCopy || isUnderCopyRoot(sub));
  };

  const walkRoot = (folder: string, isCopy: boolean): void => {
    const resolved = path.resolve(folder);
    const name = path.basename(resolved);
    if (isLeftOutPath(resolved, name, rules)) {
      refusedFolders += 1;
      return;
    }
    let real: string;
    try {
      real = fs.realpathSync(resolved);
      if (!fs.statSync(real).isDirectory()) {
        missingFolders += 1;
        return;
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EACCES" || code === "EPERM") refusedFolders += 1;
      else missingFolders += 1;
      return;
    }
    if (isLeftOutPath(real, path.basename(real), rules)) {
      refusedFolders += 1;
      return;
    }
    walk(real, isCopy || isUnderCopyRoot(real));
  };

  for (const folder of opts.folders) walkRoot(folder, false);
  for (const folder of opts.copies ?? []) walkRoot(folder, true);
  for (const folder of opts.corrections ?? []) walkRoot(folder, false);

  // Which original a text copy belongs to: the same folders and name inside the
  // folder of copies as at the end of the original's path, so two files with one
  // short name in different folders stay two files.
  const fate = new Map<string, Fate>();
  const placed = new Set<DiscoveredFile>();
  /** Every file is put in one place once, and what became of it decides about its copies. */
  const put = (bucket: Bucket, item: DiscoveredFile, kind: string, why?: string, date?: string): void => {
    if (placed.has(item)) throw new Error("A file was counted twice in this load");
    placed.add(item);
    bucket.push({ name: item.name, kind, ...(why ? { why } : {}), ...(date ? { date } : {}) });
    // A kind Sosia cannot read is no reason to keep its text copy out; everything else left out is.
    if (!item.isCopy) fate.set(item.full, bucket === cameIn || bucket === sameAs ? "in" : bucket === leftOut && why !== NOT_READ ? "out" : "unread");
  };
  const originals = new Map<string, string[]>();
  for (const item of discovered) {
    if (item.isCopy) {
      const root = copyRoots.find((one) => within(item.full, one)) ?? item.dir;
      item.inCopies = matchKey(path.relative(root, item.full));
      continue;
    }
    fate.set(item.full, "waiting");
    const full = matchKey(item.full);
    for (const whole of new Set([full, withoutEnding(full)])) {
      const steps = whole.split("/");
      for (let at = 1; at < steps.length; at += 1) {
        const end = steps.slice(at).join("/");
        const list = originals.get(end) ?? [];
        if (!list.includes(item.full)) list.push(item.full);
        originals.set(end, list);
      }
    }
  }
  /** What became of a copy's originals: one that came in makes it a double, one left out keeps it out too. */
  const originalOf = (item: DiscoveredFile): Fate | null => {
    if (!item.isCopy || !item.inCopies) return null;
    const once = withoutEnding(item.inCopies);
    const found = [...new Set([item.inCopies, once, withoutEnding(once)].flatMap((key) => originals.get(key) ?? []))].map((full) => fate.get(full)!);
    if (!found.length) return null;
    return found.includes("out") ? "out" : found.includes("in") ? "in" : found.includes("waiting") ? "waiting" : "unread";
  };

  // Group loose LinkedIn CSVs by directory so each folder's CSVs are read as one export.
  const looseLinkedInByDir = new Map<string, DiscoveredFile[]>();
  const regularItems: DiscoveredFile[] = [];

  for (const item of discovered) {
    if (item.leftOutReason) {
      put(leftOut, item, item.kind, item.leftOutReason);
      continue;
    }
    if (item.kind === "linkedin" && !item.isCopy) {
      const list = looseLinkedInByDir.get(item.dir) ?? [];
      list.push(item);
      looseLinkedInByDir.set(item.dir, list);
      continue;
    }
    regularItems.push(item);
  }
  // Originals first: only then is it known whether a copy is needed.
  regularItems.sort((a, b) => Number(a.isCopy) - Number(b.isCopy));

  // Process loose LinkedIn CSV groups.
  for (const [dir, group] of looseLinkedInByDir) {
    if (opts.signal?.aborted) {
      stopped = true;
      break;
    }
    const stats: Array<{ item: DiscoveredFile; stat: fs.Stats; key: string }> = [];
    let allSeen = true;
    let statFailed = false;
    for (const item of group) {
      try {
        const stat = fs.lstatSync(item.full);
        const key = keyOf(item.full);
        const before = seen[key];
        if (!before || before.size !== stat.size || before.mtimeMs !== stat.mtimeMs || before.failed) {
          allSeen = false;
        }
        stats.push({ item, stat, key });
      } catch (error) {
        put(couldNotRead, item, "linkedin", whyNot(error));
        statFailed = true;
      }
    }
    if (statFailed || stats.length === 0) continue;

    if (allSeen) {
      for (const { item } of stats) {
        put(sameAs, item, "linkedin", "already loaded");
      }
      continue;
    }

    try {
      const files: Array<{ name: string; bytes: Uint8Array }> = [];
      for (const { item, stat } of stats) {
        if (stat.size > MAX_FILE_BYTES) throw new ReadError(`This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
        files.push({ name: item.name, bytes: fs.readFileSync(item.full) });
      }
      const read = readLinkedInLoose(files);
      const textId = documentTextIdentity(read.text);
      if (textId && existingTextIds.has(textId)) {
        for (const { item, stat, key } of stats) {
          put(sameAs, item, "linkedin", "same text as a document already in the twin");
          if (!look) seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
        }
        if (!look) writeSeen(home, seen);
        continue;
      }
      if (look) {
        if (textId) existingTextIds.add(textId);
        for (const { item } of stats) put(cameIn, item, "linkedin");
      } else {
        const result = addLinkedInLoose(home, { name: `LinkedIn export (${path.basename(dir)})`, files }, { now });
        waiting += result.suggested;
        if (textId) existingTextIds.add(textId);
        for (const { item, stat, key } of stats) {
          seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
          if (result.added) put(cameIn, item, "linkedin");
          else put(sameAs, item, "linkedin", "already in the twin");
        }
        writeSeen(home, seen);
      }
    } catch (error) {
      if (error instanceof MirrorError) throw error;
      const why = whyNot(error);
      for (const { item } of stats) put(couldNotRead, item, "linkedin", why);
    }
  }

  // Process regular files.
  for (const item of regularItems) {
    if (opts.signal?.aborted) {
      stopped = true;
      break;
    }
    if (item.isCopy) {
      const original = originalOf(item);
      if (original === "in") {
        put(sameAs, item, item.kind, "text copy of an original in this load");
        continue;
      }
      if (original === "out") {
        put(leftOut, item, item.kind, "text copy of a file that is left out");
        continue;
      }
      if (item.kind === "linkedin") {
        put(leftOut, item, "unknown", NOT_READ);
        continue;
      }
      // An original without words (a scan) or none at all: the copy is the only text there is.
    }
    const key = keyOf(item.full);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(item.full);
      if (!stat.isFile()) {
        put(leftOut, item, item.kind, "not a regular file");
        continue;
      }
    } catch (error) {
      put(couldNotRead, item, item.kind, whyNot(error));
      continue;
    }

    const before = seen[key];
    if (before && before.size === stat.size && before.mtimeMs === stat.mtimeMs && !before.failed) {
      put(sameAs, item, item.kind, "already loaded");
      continue;
    }

    if (stat.size > MAX_FILE_BYTES) {
      put(couldNotRead, item, item.kind, `This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
      continue;
    }

    let bytes: Buffer;
    try {
      bytes = fs.readFileSync(item.full);
    } catch (error) {
      put(couldNotRead, item, item.kind, whyNot(error));
      continue;
    }

    // Handle .zip files: only LinkedIn exports are read; other zips are left out.
    if (item.kind === "zip") {
      if (!isLinkedInExport(item.name, bytes)) {
        put(leftOut, item, "unknown", NOT_READ);
        continue;
      }
      try {
        const read = readLinkedIn(bytes);
        const textId = documentTextIdentity(read.text);
        if (textId && existingTextIds.has(textId)) {
          put(sameAs, item, "linkedin", "same text as a document already in the twin");
          if (!look) {
            seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
            writeSeen(home, seen);
          }
          continue;
        }
        if (look) {
          if (textId) existingTextIds.add(textId);
          put(cameIn, item, "linkedin");
        } else {
          const result = addLinkedIn(home, { name: item.name, bytes }, { now });
          waiting += result.suggested;
          if (textId) existingTextIds.add(textId);
          seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
          writeSeen(home, seen);
          if (result.added) put(cameIn, item, "linkedin");
          else put(sameAs, item, "linkedin", "already in the twin");
        }
      } catch (error) {
        if (error instanceof MirrorError) throw error;
        put(couldNotRead, item, "linkedin", whyNot(error));
      }
      continue;
    }

    // Plain text that turns out to be a transcript is left out by default.
    if (item.kind === "text" && isTranscriptText(bytes)) {
      put(leftOut, item, "transcript", "transcript is left out by default");
      continue;
    }

    const hash = sha256(bytes);
    if (existingHashes.has(hash)) {
      put(sameAs, item, item.kind, "same bytes as a document already in the twin");
      if (!look) {
        seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
        writeSeen(home, seen);
      }
      continue;
    }

    try {
      const read = await readFile(item.name, bytes);
      if (!read.text.trim()) {
        const why = read.note === "pictures only" ? "pictures only (scan without words)" : "no text";
        put(couldNotRead, item, item.kind, why);
        continue;
      }
      const textId = documentTextIdentity(read.text);
      if (textId && existingTextIds.has(textId)) {
        put(sameAs, item, item.kind, "same text as a document already in the twin");
        if (!look) {
          seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
          writeSeen(home, seen);
        }
        continue;
      }

      if (isCorrection(item)) {
        // Kept, marked as what it is, and its corrections suggested in one step: a stop never leaves half.
        const parsed = parseNote(read.text);
        const noteDate = noteDateOf(read.text);
        const hasCorrectionLine = parsed.items.some((entry) => entry.change.do === "evidence" && entry.change.stance === "denies");
                if (look) {
          existingHashes.add(hash);
          if (textId) existingTextIds.add(textId);
          { put(cameIn, item, "correction", undefined, noteDate); if (!hasCorrectionLine) correctionsToLookAt += 1; }
        } else {
          const added = write(home, (db) => {
            const doc = addFileIn(db, home, { name: item.name, bytes, as: "document" }, read, { now });
            noteProgram(db, doc.link, CORRECTIONS_ORIGIN);
            if (parsed.items.length > 0) {
              const batch = suggestionBatch(db);
              for (const entry of parsed.items) {
                const said = suggestIn(
                  db,
                  {
                    source: `${doc.link}#line=${entry.line}`,
                    change: entry.change,
                    passage: entry.passage,
                    place: entry.to > entry.line ? `lines ${entry.line}-${entry.to}` : `line ${entry.line}`,
                  },
                  { now, batch },
                );
                if (said === "added") waiting += 1;
              }
            }
            return doc;
          });
          existingHashes.add(hash);
          if (textId) existingTextIds.add(textId);
          seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
          writeSeen(home, seen);
          if (added.added) { put(cameIn, item, "correction", undefined, noteDate); if (!hasCorrectionLine) correctionsToLookAt += 1; }
          else put(sameAs, item, "correction", "already in the twin", noteDate);
        }
        continue;
      }

      if (look) {
        existingHashes.add(hash);
        if (textId) existingTextIds.add(textId);
        put(cameIn, item, item.kind);
      } else {
        const added = await addFile(home, { name: item.name, bytes, as: "document" }, { now });
        existingHashes.add(hash);
        if (textId) existingTextIds.add(textId);
        seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
        writeSeen(home, seen);
        if (added.added) put(cameIn, item, item.kind);
        else put(sameAs, item, item.kind, "already in the twin");
      }
    } catch (error) {
      if (error instanceof MirrorError) throw error;
      put(couldNotRead, item, item.kind, whyNot(error));
    }
  }

  const byType: Record<string, number> = {};
  for (const entry of cameIn) bump(byType, entry.kind);
  const leftOutByReason: Record<string, number> = {};
  for (const entry of leftOut) bump(leftOutByReason, entry.why ?? "left out");
  const couldNotReadByReason: Record<string, number> = {};
  for (const entry of couldNotRead) bump(couldNotReadByReason, entry.why ?? "could not be read");

  const filesFound = discovered.length;
  const notReached = discovered.filter((item) => !placed.has(item)).map((item) => ({ name: item.name, kind: item.kind }));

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
