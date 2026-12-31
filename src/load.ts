// Bulk first load (story rt-23). One command to look at folders, load them in
// one go, stop half way and go on later, and report what came in, what was the
// same as something already there, what was left out and what could not be
// read. Uses the same readers (addFile, addLinkedIn/addLinkedInParts), the one
// queue (soundQueue), the one folder lock (through record.ts) and
// intake-seen.json. Nothing here ever says yes for the owner.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { ForgottenError } from "./choices.ts";
import { getMeta, openTwin } from "./home.ts";
import { SEEN_FILE } from "./intake-constants.ts";
import { readIntake, realOrResolved, within } from "./intake.ts";
import { BusyError } from "./lock.ts";
import { addLinkedIn, addLinkedInParts, isLinkedInExport, LINKEDIN_PARTS, readLinkedIn, readLinkedInParts, type LinkedInPart } from "./material/linkedin.ts";
import { MAX_FILE_BYTES, ReadError, readFile } from "./material/read.ts";
import { privateJson, soundQueue } from "./material/sound-worker.ts";
import { documentTextIdentity } from "./material/text-identity.ts";
import { addFile, listSuggestions, MirrorError } from "./record.ts";

export interface LoadOptions {
  /** Folders to load from. */
  folders: string[];
  /** Folders holding plain-text copies of documents that are also in `folders`. */
  copies?: string[];
  /** Names or folder paths to leave out. Wins over everything. */
  leaveOut?: string[];
  /** Path to a file listing names or folder paths to leave out (one per line). */
  leaveOutFile?: string;
  /** Stop the load cleanly; progress is saved in intake-seen.json. */
  signal?: AbortSignal;
  /** Timestamp override for tests. */
  now?: string;
}

export interface LoadCameIn {
  name: string;
  kind: "document" | "linkedin";
  link: string;
}

export interface LoadEntry {
  name: string;
  why: string;
}

export interface LoadPlan {
  filesFound: number;
  refusedFolders: number;
  wouldRead: {
    total: number;
    byType: Record<string, number>;
  };
  sameAs: LoadEntry[];
  leftOut: LoadEntry[];
  couldNotBeRead: LoadEntry[];
}

export interface LoadReport {
  stopped: boolean;
  filesFound: number;
  refusedFolders: number;
  cameIn: LoadCameIn[];
  sameAs: LoadEntry[];
  leftOut: LoadEntry[];
  couldNotBeRead: LoadEntry[];
  waitingForOwner: number;
  counts: {
    filesFound: number;
    refusedFolders: number;
    cameIn: number;
    sameAs: number;
    leftOut: number;
    couldNotBeRead: number;
    waitingForOwner: number;
  };
}

type Seen = Record<string, { size: number; mtimeMs: number; mode?: number; ctimeMs?: number; archived?: boolean; failed?: string }>;

const TEXT_TYPES = new Set([".txt", ".md", ".text"]);
const DOCUMENT_TYPES = new Set([".pdf", ".docx", ".doc", ".odt", ".pptx", ".odp", ".rtf", ".html", ".htm"]);
const MAIL_TYPES = new Set([".eml", ".mbox", ".msg"]);
const TRANSCRIPT_TYPES = new Set([".vtt", ".srt"]);
const HEALTH_PATTERN = /(?:^|[\s._-])(health|medical|lab[\s._-]?results?|blood[\s._-]?test|prescription|diagnosis|patient|clinic|hospital|doctor|dental|therapy|immunization|vaccination|x-?ray|mri)(?:$|[\s._-])/i;

const keyOf = (file: string): string => createHash("sha256").update(file).digest("hex");
const stemOf = (name: string): string => path.basename(name, path.extname(name)).normalize("NFC").toLowerCase();
const isTranscriptText = (bytes: Buffer): boolean => {
  const head = bytes.subarray(0, 64 * 1024).toString("utf8").replace(/^\uFEFF/, "");
  return /^WEBVTT\b/.test(head) || /^##\s+Transcript\s*$/m.test(head);
};
const linkedInPartOf = (name: string): LinkedInPart | null =>
  LINKEDIN_PARTS.find((part) => part.toLowerCase() === name.toLowerCase()) ?? null;

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`${path.basename(file)} cannot be read: ${(error as Error).message}`);
  }
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  privateJson(file, value);
}

interface LeaveOutMatcher {
  isRefusedPath(realOrFull: string, rawPath: string): boolean;
  isRefusedName(name: string): boolean;
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, "i");
}

function buildLeaveOut(home: string, opts: LoadOptions): LeaveOutMatcher {
  const entries: string[] = [];
  if (opts.leaveOut) {
    for (const item of opts.leaveOut) {
      const trimmed = item.trim();
      if (trimmed) entries.push(trimmed);
    }
  }
  if (opts.leaveOutFile) {
    const raw = fs.readFileSync(path.resolve(opts.leaveOutFile), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      entries.push(trimmed);
    }
  }

  const intakeRefuse = readIntake(home).refuse.map(realOrResolved);
  const homeReal = realOrResolved(home);
  const refusedPaths: string[] = [homeReal, ...intakeRefuse];
  const refusedNames: RegExp[] = [];

  for (const entry of entries) {
    if (path.isAbsolute(entry) || entry.includes(path.sep) || entry.includes("/")) {
      refusedPaths.push(realOrResolved(entry));
      refusedPaths.push(path.resolve(entry));
    } else {
      refusedNames.push(globToRegex(entry));
    }
  }

  return {
    isRefusedPath(realOrFull: string, rawPath: string): boolean {
      const real = realOrResolved(realOrFull);
      const resolved = path.resolve(rawPath);
      return refusedPaths.some((r) => within(real, r) || within(resolved, r));
    },
    isRefusedName(name: string): boolean {
      return refusedNames.some((re) => re.test(name));
    },
  };
}

interface DiscoveredFile {
  fullPath: string;
  realPath: string;
  dir: string;
  name: string;
  inCopies: boolean;
  kind:
    | "document"
    | "text"
    | "zip"
    | "linkedin-csv"
    | "left-out";
  linkedInPart?: LinkedInPart;
  leftOutWhy?: string;
}

interface WalkResult {
  files: DiscoveredFile[];
  refusedFolders: number;
  unreadableFolders: LoadEntry[];
}

function classifyFileName(name: string, leaveOut: LeaveOutMatcher, fullPath: string): Pick<DiscoveredFile, "kind" | "linkedInPart" | "leftOutWhy"> {
  if (leaveOut.isRefusedName(name) || leaveOut.isRefusedPath(fullPath, fullPath)) {
    return { kind: "left-out", leftOutWhy: "on the leave-out list" };
  }
  if (name.startsWith(".")) {
    return { kind: "left-out", leftOutWhy: "hidden file" };
  }
  if (HEALTH_PATTERN.test(name)) {
    return { kind: "left-out", leftOutWhy: "health paper is left out by default" };
  }
  const ext = path.extname(name).toLowerCase();
  if (MAIL_TYPES.has(ext)) {
    return { kind: "left-out", leftOutWhy: "mail is left out by default" };
  }
  if (TRANSCRIPT_TYPES.has(ext)) {
    return { kind: "left-out", leftOutWhy: "transcript is left out by default" };
  }
  if (ext === ".csv") {
    const part = linkedInPartOf(name);
    if (part) return { kind: "linkedin-csv", linkedInPart: part };
    return { kind: "left-out", leftOutWhy: "not a kind Sosia reads" };
  }
  if (ext === ".zip") return { kind: "zip" };
  if (TEXT_TYPES.has(ext)) return { kind: "text" };
  if (DOCUMENT_TYPES.has(ext)) return { kind: "document" };
  return { kind: "left-out", leftOutWhy: "not a kind Sosia reads" };
}

function walkFolders(home: string, opts: LoadOptions, leaveOut: LeaveOutMatcher): WalkResult {
  const copiesRoots = (opts.copies ?? []).map(realOrResolved);
  const isInCopies = (real: string): boolean => copiesRoots.some((root) => within(real, root));

  const walkedDirs = new Set<string>();
  const files: DiscoveredFile[] = [];
  let refusedFolders = 0;
  const unreadableFolders: LoadEntry[] = [];

  const walk = (dir: string, rawDir: string) => {
    const real = realOrResolved(dir);
    if (walkedDirs.has(real)) return;
    walkedDirs.add(real);

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(real, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EACCES" || code === "EPERM") {
        unreadableFolders.push({ name: path.basename(rawDir), why: "This folder cannot be read. Check its permissions and try again." });
        return;
      }
      if (code === "ENOENT") return;
      throw error;
    }

    const subdirs: Array<{ full: string; name: string }> = [];
    const inCopies = isInCopies(real);

    for (const entry of entries) {
      const full = path.join(real, entry.name);
      if (entry.isSymbolicLink()) {
        files.push({
          fullPath: full,
          realPath: full,
          dir: real,
          name: entry.name,
          inCopies,
          kind: "left-out",
          leftOutWhy: leaveOut.isRefusedName(entry.name) ? "on the leave-out list" : "symbolic link",
        });
        continue;
      }
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || leaveOut.isRefusedName(entry.name) || leaveOut.isRefusedPath(full, full) || HEALTH_PATTERN.test(entry.name)) {
          refusedFolders += 1;
        } else {
          subdirs.push({ full, name: entry.name });
        }
        continue;
      }
      if (entry.isFile()) {
        const classified = classifyFileName(entry.name, leaveOut, full);
        files.push({
          fullPath: full,
          realPath: full,
          dir: real,
          name: entry.name,
          inCopies,
          ...classified,
        });
      }
    }

    for (const sub of subdirs) walk(sub.full, sub.full);
  };

  const allRoots = [...opts.folders, ...(opts.copies ?? [])];
  const seenRoots = new Set<string>();
  for (const rawFolder of allRoots) {
    const resolved = path.resolve(rawFolder);
    const real = realOrResolved(resolved);
    if (seenRoots.has(real)) continue;
    seenRoots.add(real);

    if (leaveOut.isRefusedPath(real, resolved) || leaveOut.isRefusedName(path.basename(resolved))) {
      refusedFolders += 1;
      continue;
    }
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(resolved);
      if (stat.isSymbolicLink()) {
        refusedFolders += 1;
        continue;
      }
      if (!stat.isDirectory()) continue;
    } catch {
      continue;
    }
    walk(real, resolved);
  }

  return { files, refusedFolders, unreadableFolders };
}

function loadExistingFromTwin(home: string): { hashes: Set<string>; textIds: Set<string>; waitingCount: number } {
  const db = openTwin(home);
  try {
    if (getMeta(db, "mode") !== "own") throw new MirrorError();
    const hashes = new Set<string>();
    const textIds = new Set<string>();
    const docs = db.prepare("SELECT hash, text FROM documents").all() as Array<{ hash: string; text: string }>;
    for (const doc of docs) {
      if (doc.hash) hashes.add(doc.hash);
      const tid = documentTextIdentity(doc.text ?? "");
      if (tid) textIds.add(tid);
    }
    const waitingCount = listSuggestions(db, "waiting").length;
    return { hashes, textIds, waitingCount };
  } finally {
    db.close();
  }
}

const whyNot = (error: unknown): string =>
  error instanceof BusyError
    ? "The twin is busy. Try again soon."
    : error instanceof ForgottenError
      ? "This file was forgotten by the owner."
      : error instanceof ReadError
        ? error.message
        : "This file could not be read.";

/**
 * Looks at the named folders without storing anything or writing to intake-seen.json.
 * Returns counts by type, what would be skipped and why, and doubles.
 */
export async function lookLoad(home: string, opts: LoadOptions): Promise<LoadPlan> {
  home = path.resolve(home);
  const { hashes: existingHashes, textIds: existingTextIds } = loadExistingFromTwin(home);
  const seenFile = path.join(home, SEEN_FILE);
  const seen = ((readJson(seenFile) as Seen | null) ?? {}) satisfies Seen;
  const leaveOut = buildLeaveOut(home, opts);
  const { files, refusedFolders } = walkFolders(home, opts, leaveOut);

  const originalStems = new Set<string>();
  for (const file of files) {
    if (!file.inCopies && file.kind !== "left-out") {
      originalStems.add(stemOf(file.name));
    }
  }

  const planHashes = new Set<string>(existingHashes);
  const planTextIds = new Set<string>(existingTextIds);
  const byType: Record<string, number> = {};
  let wouldReadTotal = 0;
  const sameAs: LoadEntry[] = [];
  const leftOut: LoadEntry[] = [];
  const couldNotBeRead: LoadEntry[] = [];

  // Group loose LinkedIn CSVs by folder.
  const looseByDir = new Map<string, DiscoveredFile[]>();
  const regularFiles: DiscoveredFile[] = [];

  for (const file of files) {
    if (file.kind === "left-out") {
      leftOut.push({ name: file.name, why: file.leftOutWhy ?? "left out" });
      continue;
    }
    if (file.inCopies && originalStems.has(stemOf(file.name))) {
      sameAs.push({ name: file.name, why: "text copy of an original in this load" });
      continue;
    }
    if (file.kind === "linkedin-csv") {
      const list = looseByDir.get(file.dir) ?? [];
      list.push(file);
      looseByDir.set(file.dir, list);
      continue;
    }
    regularFiles.push(file);
  }

  // Process regular files (originals before copies so originals win).
  regularFiles.sort((a, b) => Number(a.inCopies) - Number(b.inCopies));

  for (const file of regularFiles) {
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(file.fullPath);
      if (stat.size > MAX_FILE_BYTES) {
        couldNotBeRead.push({ name: file.name, why: `This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.` });
        continue;
      }
    } catch (error) {
      couldNotBeRead.push({ name: file.name, why: whyNot(error) });
      continue;
    }

    const key = keyOf(file.realPath);
    const before = seen[key];
    if (before && !before.failed && before.size === stat.size && before.mtimeMs === stat.mtimeMs) {
      sameAs.push({ name: file.name, why: "already loaded" });
      continue;
    }

    let bytes: Buffer;
    try {
      bytes = fs.readFileSync(file.fullPath);
    } catch (error) {
      couldNotBeRead.push({ name: file.name, why: whyNot(error) });
      continue;
    }

    if (file.kind === "text" && isTranscriptText(bytes)) {
      leftOut.push({ name: file.name, why: "transcript is left out by default" });
      continue;
    }

    if (file.kind === "zip") {
      if (!isLinkedInExport(file.name, bytes)) {
        leftOut.push({ name: file.name, why: "not a kind Sosia reads" });
        continue;
      }
      try {
        const read = readLinkedIn(bytes);
        const tid = documentTextIdentity(read.text);
        if (tid && planTextIds.has(tid)) {
          sameAs.push({ name: file.name, why: "same LinkedIn export as something already there" });
        } else {
          if (tid) planTextIds.add(tid);
          wouldReadTotal += 1;
          byType.linkedin = (byType.linkedin ?? 0) + 1;
        }
      } catch (error) {
        couldNotBeRead.push({ name: file.name, why: whyNot(error) });
      }
      continue;
    }

    const hash = createHash("sha256").update(bytes).digest("hex");
    if (planHashes.has(hash)) {
      sameAs.push({ name: file.name, why: "same file as something already there" });
      continue;
    }

    try {
      const read = await readFile(file.name, bytes);
      if (!read.text.trim()) {
        couldNotBeRead.push({
          name: file.name,
          why: read.note === "pictures only" ? "scan without words (pictures only)" : "no readable text",
        });
        continue;
      }
      const tid = documentTextIdentity(read.text);
      if (tid && planTextIds.has(tid)) {
        sameAs.push({ name: file.name, why: "same text as something already there" });
        continue;
      }
      planHashes.add(hash);
      if (tid) planTextIds.add(tid);
      const ext = path.extname(file.name).toLowerCase().replace(/^\./, "") || "document";
      wouldReadTotal += 1;
      byType[ext] = (byType[ext] ?? 0) + 1;
    } catch (error) {
      couldNotBeRead.push({ name: file.name, why: whyNot(error) });
    }
  }

  // Process loose LinkedIn CSV groups.
  for (const [, group] of looseByDir) {
    const parts = new Map<LinkedInPart, Uint8Array>();
    const readable: DiscoveredFile[] = [];
    for (const file of group) {
      try {
        const stat = fs.lstatSync(file.fullPath);
        if (stat.size > MAX_FILE_BYTES) {
          couldNotBeRead.push({ name: file.name, why: `This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.` });
          continue;
        }
        const bytes = fs.readFileSync(file.fullPath);
        if (file.linkedInPart) parts.set(file.linkedInPart, bytes);
        readable.push(file);
      } catch (error) {
        couldNotBeRead.push({ name: file.name, why: whyNot(error) });
      }
    }
    if (!parts.size) continue;
    try {
      const read = readLinkedInParts(parts);
      const tid = documentTextIdentity(read.text);
      if (tid && planTextIds.has(tid)) {
        for (const file of readable) sameAs.push({ name: file.name, why: "same LinkedIn export as something already there" });
      } else {
        if (tid) planTextIds.add(tid);
        for (const _file of readable) {
          wouldReadTotal += 1;
          byType.linkedin = (byType.linkedin ?? 0) + 1;
        }
      }
    } catch (error) {
      const why = whyNot(error);
      for (const file of readable) couldNotBeRead.push({ name: file.name, why });
    }
  }

  return {
    filesFound: files.length,
    refusedFolders,
    wouldRead: { total: wouldReadTotal, byType },
    sameAs,
    leftOut,
    couldNotBeRead,
  };
}

/**
 * Loads the named folders into the twin, saving progress to intake-seen.json
 * after every file so a stopped or killed run continues without duplicates.
 * Never confirms any fact.
 */
export function runLoad(home: string, opts: LoadOptions): Promise<LoadReport> {
  home = path.resolve(home);
  if (opts.signal?.aborted) return executeLoad(home, opts);
  return soundQueue(home, () => executeLoad(home, opts), opts.signal);
}

async function executeLoad(home: string, opts: LoadOptions): Promise<LoadReport> {
  const { hashes: existingHashes, textIds: existingTextIds, waitingCount: waitingBefore } = loadExistingFromTwin(home);
  const seenFile = path.join(home, SEEN_FILE);
  const seen = ((readJson(seenFile) as Seen | null) ?? {}) satisfies Seen;
  const leaveOut = buildLeaveOut(home, opts);
  const { files, refusedFolders } = walkFolders(home, opts, leaveOut);
  const now = opts.now ?? new Date().toISOString();

  const originalStems = new Set<string>();
  for (const file of files) {
    if (!file.inCopies && file.kind !== "left-out") {
      originalStems.add(stemOf(file.name));
    }
  }

  const cameIn: LoadCameIn[] = [];
  const sameAs: LoadEntry[] = [];
  const leftOut: LoadEntry[] = [];
  const couldNotBeRead: LoadEntry[] = [];
  let stopped = false;

  const looseByDir = new Map<string, DiscoveredFile[]>();
  const regularFiles: DiscoveredFile[] = [];

  for (const file of files) {
    if (file.kind === "left-out") {
      leftOut.push({ name: file.name, why: file.leftOutWhy ?? "left out" });
      continue;
    }
    if (file.inCopies && originalStems.has(stemOf(file.name))) {
      sameAs.push({ name: file.name, why: "text copy of an original in this load" });
      continue;
    }
    if (file.kind === "linkedin-csv") {
      const list = looseByDir.get(file.dir) ?? [];
      list.push(file);
      looseByDir.set(file.dir, list);
      continue;
    }
    regularFiles.push(file);
  }

  // Originals first, then copies without originals.
  regularFiles.sort((a, b) => Number(a.inCopies) - Number(b.inCopies));

  try {
    for (const file of regularFiles) {
      if (opts.signal?.aborted) {
        stopped = true;
        break;
      }

      let stat: fs.Stats;
      try {
        stat = fs.lstatSync(file.fullPath);
        if (stat.size > MAX_FILE_BYTES) {
          couldNotBeRead.push({ name: file.name, why: `This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.` });
          continue;
        }
      } catch (error) {
        couldNotBeRead.push({ name: file.name, why: whyNot(error) });
        continue;
      }

      const key = keyOf(file.realPath);
      const before = seen[key];
      if (before && !before.failed && before.size === stat.size && before.mtimeMs === stat.mtimeMs) {
        sameAs.push({ name: file.name, why: "already loaded" });
        continue;
      }

      let bytes: Buffer;
      try {
        bytes = fs.readFileSync(file.fullPath);
      } catch (error) {
        couldNotBeRead.push({ name: file.name, why: whyNot(error) });
        continue;
      }

      if (file.kind === "text" && isTranscriptText(bytes)) {
        leftOut.push({ name: file.name, why: "transcript is left out by default" });
        continue;
      }

      if (file.kind === "zip") {
        if (!isLinkedInExport(file.name, bytes)) {
          leftOut.push({ name: file.name, why: "not a kind Sosia reads" });
          continue;
        }
        try {
          const read = readLinkedIn(bytes);
          const tid = documentTextIdentity(read.text);
          if (tid && existingTextIds.has(tid)) {
            sameAs.push({ name: file.name, why: "same LinkedIn export as something already in the twin" });
            seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
            writeJson(seenFile, seen);
            continue;
          }
          const added = addLinkedIn(home, { name: file.name, bytes }, { now });
          if (tid) existingTextIds.add(tid);
          seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
          writeJson(seenFile, seen);
          if (added.added) cameIn.push({ name: file.name, kind: "linkedin", link: added.link });
          else sameAs.push({ name: file.name, why: "same LinkedIn export as something already in the twin" });
        } catch (error) {
          if (error instanceof MirrorError) throw error;
          couldNotBeRead.push({ name: file.name, why: whyNot(error) });
        }
        continue;
      }

      const hash = createHash("sha256").update(bytes).digest("hex");
      if (existingHashes.has(hash)) {
        sameAs.push({ name: file.name, why: "same file as something already in the twin" });
        seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
        writeJson(seenFile, seen);
        continue;
      }

      try {
        const read = await readFile(file.name, bytes);
        if (!read.text.trim()) {
          couldNotBeRead.push({
            name: file.name,
            why: read.note === "pictures only" ? "scan without words (pictures only)" : "no readable text",
          });
          continue;
        }
        const tid = documentTextIdentity(read.text);
        if (tid && existingTextIds.has(tid)) {
          sameAs.push({ name: file.name, why: "same text as something already in the twin" });
          seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
          writeJson(seenFile, seen);
          continue;
        }
        const added = await addFile(home, { name: file.name, bytes, as: "document" }, { now });
        existingHashes.add(hash);
        if (tid) existingTextIds.add(tid);
        seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
        writeJson(seenFile, seen);
        if (added.added) cameIn.push({ name: file.name, kind: "document", link: added.link });
        else sameAs.push({ name: file.name, why: "same file as something already in the twin" });
      } catch (error) {
        if (error instanceof MirrorError) throw error;
        couldNotBeRead.push({ name: file.name, why: whyNot(error) });
      }
    }

    // Loose LinkedIn CSV groups (one export per folder).
    for (const [dir, group] of looseByDir) {
      if (opts.signal?.aborted) {
        stopped = true;
        break;
      }

      const parts = new Map<LinkedInPart, Uint8Array>();
      const readable: Array<{ file: DiscoveredFile; stat: fs.Stats }> = [];
      let allSeen = true;

      for (const file of group) {
        try {
          const stat = fs.lstatSync(file.fullPath);
          if (stat.size > MAX_FILE_BYTES) {
            couldNotBeRead.push({ name: file.name, why: `This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.` });
            continue;
          }
          const key = keyOf(file.realPath);
          const before = seen[key];
          if (!(before && !before.failed && before.size === stat.size && before.mtimeMs === stat.mtimeMs)) {
            allSeen = false;
          }
          const bytes = fs.readFileSync(file.fullPath);
          if (file.linkedInPart) parts.set(file.linkedInPart, bytes);
          readable.push({ file, stat });
        } catch (error) {
          couldNotBeRead.push({ name: file.name, why: whyNot(error) });
        }
      }

      if (!parts.size) continue;
      if (allSeen) {
        for (const { file } of readable) sameAs.push({ name: file.name, why: "already loaded" });
        continue;
      }

      try {
        const read = readLinkedInParts(parts);
        const tid = documentTextIdentity(read.text);
        if (tid && existingTextIds.has(tid)) {
          for (const { file, stat } of readable) {
            sameAs.push({ name: file.name, why: "same LinkedIn export as something already in the twin" });
            seen[keyOf(file.realPath)] = { size: stat.size, mtimeMs: stat.mtimeMs };
          }
          writeJson(seenFile, seen);
          continue;
        }
        const exportName = `${path.basename(dir) || "LinkedIn"} (LinkedIn export)`;
        const added = addLinkedInParts(home, { name: exportName, parts }, { now });
        if (tid) existingTextIds.add(tid);
        for (const { file, stat } of readable) {
          seen[keyOf(file.realPath)] = { size: stat.size, mtimeMs: stat.mtimeMs };
          if (added.added) cameIn.push({ name: file.name, kind: "linkedin", link: added.link });
          else sameAs.push({ name: file.name, why: "same LinkedIn export as something already in the twin" });
        }
        writeJson(seenFile, seen);
      } catch (error) {
        if (error instanceof MirrorError) throw error;
        const why = whyNot(error);
        for (const { file } of readable) couldNotBeRead.push({ name: file.name, why });
      }
    }
  } finally {
    writeJson(seenFile, seen);
  }

  const { waitingCount: waitingAfter } = loadExistingFromTwin(home);
  const waitingForOwner = Math.max(0, waitingAfter - waitingBefore);

  return {
    stopped,
    filesFound: files.length,
    refusedFolders,
    cameIn,
    sameAs,
    leftOut,
    couldNotBeRead,
    waitingForOwner,
    counts: {
      filesFound: files.length,
      refusedFolders,
      cameIn: cameIn.length,
      sameAs: sameAs.length,
      leftOut: leftOut.length,
      couldNotBeRead: couldNotBeRead.length,
      waitingForOwner,
    },
  };
}

/**
 * Plain text report for sharing: counts only, never a file name, folder path,
 * or person name.
 */
export function formatShareableReport(report: LoadReport): string {
  const lines = [
    report.stopped ? "Load report (stopped early, counts only)" : "Load report (counts only)",
    `Files found: ${report.counts.filesFound}`,
    `Came in: ${report.counts.cameIn}`,
    `The same as: ${report.counts.sameAs}`,
    `Left out: ${report.counts.leftOut}`,
    `Could not be read: ${report.counts.couldNotBeRead}`,
    `Refused folders: ${report.counts.refusedFolders}`,
    `Waiting for owner: ${report.counts.waitingForOwner}`,
  ];
  return lines.join("\n");
}
