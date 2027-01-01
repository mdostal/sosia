// New material lands here (so-09). The owner names folders to read and
// folders never to read. A sync takes each new file in a named folder once:
// a transcript becomes a recording, a document a document, mail the owner
// sent a piece of writing. Sosia reads files the owner's other programs
// export (Circleback, a mail client); it never calls them, opens a mailbox
// or opens another program's database.
//
// The refused folders win, by their real path: nothing under one is listed
// or opened, however it is reached. Links are never followed. The folder
// lists live in intake.json, and what was seen in intake-seen.json, keyed by
// a hash of the path, so no folder path or name is ever written to twin.db.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { BusyError } from "./lock.ts";

import { getMeta, openTwin } from "./home.ts";
import { ForgottenError } from "./choices.ts";
import { homePlace, stopSound, checkSoundStop, cancelSoundFile, discardSound, readPending, unreadableSound, SoundRefused, SoundForgotten, cleanSoundScratch, dropProgress, privateJson, soundQueue, soundStatus, SoundChanged, SoundError } from "./material/sound-worker.ts";
import { SEEN_FILE } from "./intake-constants.ts";
export { SEEN_FILE } from "./intake-constants.ts";
import { addSound, SOUND } from "./material/sound.ts";
import { readMail } from "./material/mail.ts";
import { MAX_FILE_BYTES, ReadError } from "./material/read.ts";
import { addFile, MirrorError, namesOf } from "./record.ts";
import { isOwner } from "./recordings.ts";
import { addWriting, openWriting, type WritingState } from "./writing.ts";

export const INTAKE_FILE = "intake.json";


/** What a folder holds: anything (decided file by file), only recordings, only documents, or only mail. */
export const FOLDER_KINDS = ["any", "recordings", "archive", "documents", "mail"] as const;
export type FolderKind = (typeof FOLDER_KINDS)[number];
export interface IntakeFolder {
  path: string;
  as: FolderKind;
}
export interface IntakeLists {
  folders: IntakeFolder[];
  refuse: string[];
}

/** One file a sync took. `added` is false when the twin already had the same thing. */
export interface Taken {
  name: string;
  as: "recording" | "document" | "mail";
  link: string | null;
  id: number | null;
  added: boolean;
  /** Why a recording waits for the owner; null when it may be searched. */
  held: string | null;
  /** What became of mail as writing; null for anything else. */
  state: WritingState | null;
  note?: "no text" | "pictures only" | null;
}
export interface SyncReport {
  added: Taken[];
  /** Files seen before and not changed since: not read again. */
  unchanged: number;
  /** Refused folders the sync came to and did not enter. */
  refused: number;
  /** Links, which are never followed. */
  links: number;
  /** Mail somebody else sent: not taken as the owner's writing. */
  notFromOwner: number;
  /** Files of a kind Sosia does not read, or not of the folder's kind. */
  skipped: number;
  /** Files that could not be read, by their own name only, and why. */
  failed: Array<{ name: string; why: string }>;
  /** Named folders that are not there. */
  missing: number;
}

const MAIL_SOURCE = "intake-mail";
const TEXT_TYPES = new Set([".txt", ".md", ".text"]);
const CAPTIONS = new Set([".vtt", ".srt"]);
const DOCUMENT_TYPES = new Set([".pdf", ".docx", ".doc", ".odt", ".pptx", ".odp", ".rtf", ".html", ".htm"]);

/** A folder as the lists keep it: whole, without a trailing separator. */
function wholePath(folder: string): string {
  const raw = folder.trim();
  if (!raw || !path.isAbsolute(raw)) throw new Error(`Give the folder's whole path, starting at ${path.parse(process.cwd()).root}`);
  return path.resolve(raw);
}

/** Writes beside the file and moves it into place, readable by the owner only. */
function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  privateJson(file, value);
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`${path.basename(file)} cannot be read: ${(error as Error).message}`);
  }
}

/** The folder lists. Empty, and nothing written, until the owner names one. */
export function readIntake(home: string): IntakeLists {
  const raw = readJson(path.join(home, INTAKE_FILE)) as Partial<IntakeLists> | null;
  const folders = Array.isArray(raw?.folders)
    ? raw.folders.filter((f): f is IntakeFolder => typeof f?.path === "string" && (FOLDER_KINDS as readonly string[]).includes(f.as))
    : [];
  const refuse = Array.isArray(raw?.refuse) ? raw.refuse.filter((f): f is string => typeof f === "string") : [];
  return { folders: folders.map((f) => ({ path: f.path, as: f.as })), refuse };
}

export function saveIntake(home: string, lists: IntakeLists): IntakeLists {
  const seen = new Set<string>();
  const folders: IntakeFolder[] = [];
  for (const folder of lists.folders) {
    const whole = wholePath(folder.path);
    if (!(FOLDER_KINDS as readonly string[]).includes(folder.as)) throw new Error(`A folder holds ${FOLDER_KINDS.join(", ")}; not ${String(folder.as)}`);
    if (seen.has(whole)) continue;
    seen.add(whole);
    folders.push({ path: whole, as: folder.as });
  }
  const refuse = [...new Set(lists.refuse.map(wholePath))];
  const saved = { folders, refuse };
  writeJson(path.join(home, INTAKE_FILE), saved);
  // The owner's new refusal takes effect now, including unfinished words.
  for (const name of fs.readdirSync(home).filter(n => /^\.pending-sound-[a-f0-9]{64}$/.test(n))) {
    const marker = path.join(home, name);
    const state = readPending(marker);
    const file = state?.file;
    const real = file ? realOrResolved(file) : null;
    if (!real || refuse.some(r => within(real, realOrResolved(r)))
      || !folders.some(f => within(real, realOrResolved(f.path)) && kindFor(path.basename(real), f.as) === "sound")) {
      void cancelSoundFile(home, file);
      dropProgress(home, state?.hash);
      fs.rmSync(marker, { force: true });
    }
  }
  return saved;
}

/** Names a folder to read. Naming it again changes what it holds. */
export function addFolder(home: string, folder: string, as: FolderKind = "any"): IntakeLists {
  const whole = wholePath(folder);
  const lists = readIntake(home);
  const others = lists.folders.filter((f) => f.path !== whole);
  return saveIntake(home, { ...lists, folders: [...others, { path: whole, as }] });
}

export function removeFolder(home: string, folder: string): IntakeLists {
  const whole = wholePath(folder);
  const lists = readIntake(home);
  return saveIntake(home, { ...lists, folders: lists.folders.filter((f) => f.path !== whole) });
}

/** A folder never to read, nor anything under it. It wins over any folder named to read. */
export function refuseFolder(home: string, folder: string): IntakeLists {
  const lists = readIntake(home);
  return saveIntake(home, { ...lists, refuse: [...lists.refuse, wholePath(folder)] });
}

export function allowFolder(home: string, folder: string): IntakeLists {
  const whole = wholePath(folder);
  const lists = readIntake(home);
  return saveIntake(home, { ...lists, refuse: lists.refuse.filter((f) => f !== whole) });
}

type Seen = Record<string, { size: number; mtimeMs: number; mode?: number; ctimeMs?: number; archived?: boolean; failed?: string }>;
const stampOf = (stat: fs.Stats) => ({ size: stat.size, mtimeMs: stat.mtimeMs, mode: stat.mode, ctimeMs: stat.ctimeMs });
const pending = (home: string, key: string) => path.join(home, ".pending-sound-" + key);

/** Only resume files the owner already started, through the current refusal list. */
export async function resumeSound(home: string, signal?: AbortSignal) {
  cleanSoundScratch(home);
  if (fs.existsSync(home)) {
    return await syncIntake(home, { resume: true, signal });
  }
}
const keyOf = (file: string): string => createHash("sha256").update(file).digest("hex");

/** A folder's real path, or its whole path when it is not there. */
export const realOrResolved = (folder: string): string => {
  try {
    return fs.realpathSync(folder);
  } catch {
    return path.resolve(folder);
  }
};
/** True when a folder is the other one, or under it. */
export const within = (folder: string, under: string): boolean => folder === under || folder.startsWith(under.endsWith(path.sep) ? under : `${under}${path.sep}`);

/** What a file is, by its name, its folder and, for plain text, its first lines. Null when Sosia does not take it from this folder. */
function kindFor(name: string, folder: FolderKind): "sound" | "transcript" | "document" | "mail" | "text" | null {
  const ext = path.extname(name).toLowerCase();
  if (SOUND.has(ext)) return folder === "documents" || folder === "mail" ? null : "sound";
  if (folder === "archive") return null;
  if (ext === ".eml") return folder === "any" || folder === "mail" ? "mail" : null;
  if (folder === "mail") return null;
  if (!TEXT_TYPES.has(ext) && !CAPTIONS.has(ext) && !DOCUMENT_TYPES.has(ext)) return null;
  if (folder === "recordings") return "transcript";
  if (folder === "documents") return "document";
  if (CAPTIONS.has(ext)) return "transcript";
  return TEXT_TYPES.has(ext) ? "text" : "document";
}

/** In a folder of anything, plain text is a transcript when it says so: a Transcript heading, or WebVTT. */
const isTranscript = (bytes: Buffer): boolean => {
  const head = bytes.subarray(0, 64 * 1024).toString("utf8").replace(/^\uFEFF/, "");
  return /^WEBVTT\b/.test(head) || /^##\s+Transcript\s*$/m.test(head);
};

/** A ReadError says what is wrong with the file; anything else gets one plain line, never a path. */
const whyNot = (error: unknown): string => (error instanceof BusyError ? "The twin is busy. Try again soon; the recording is saved for another try." : error instanceof ReadError ? error.message : "This file could not be read.");

/**
 * Reads every named folder, takes what is new, and says what it did. A file
 * seen before and not changed since is not read again. A file that cannot
 * be read fails alone. Throws MirrorError on a mirror, before anything is read.
 */
export function syncIntake(home: string, opts: { now?: string; resume?: boolean; retryFailures?: boolean; signal?: AbortSignal } = {}): Promise<SyncReport> {
  home = path.resolve(home);
  return soundQueue(home, () => syncFolders(home, opts), opts.signal);
}
async function syncFolders(home: string, opts: { now?: string; resume?: boolean; retryFailures?: boolean; signal?: AbortSignal }): Promise<SyncReport> {
  const db = openTwin(home);
  let ownerNames: string[];
  try {
    if (getMeta(db, "mode") !== "own") throw new MirrorError();
    ownerNames = namesOf(db);
  } finally {
    db.close();
  }

  const lists = readIntake(home);
  const refused = lists.refuse.map(realOrResolved);
  const isRefused = (real: string) => within(real, realOrResolved(home)) || refused.some((r) => within(real, r));
  const seenFile = path.join(home, SEEN_FILE);
  const seen = ((readJson(seenFile) as Seen | null) ?? {}) satisfies Seen;
  const report: SyncReport = { added: [], unchanged: 0, refused: 0, links: 0, notFromOwner: 0, skipped: 0, failed: [], missing: 0 };
  const walked = new Set<string>();
  const pendingSeen = new Set<string>();
  const unknownDirs = new Set<string>();
  const inaccessible = (dir: string) => {
    unknownDirs.add(dir);
    const key = "folder:" + keyOf(dir);
    let stat: fs.Stats | undefined;
    try { stat = fs.statSync(dir); } catch {}
    const stamp = stat ? stampOf(stat) : { size: -1, mtimeMs: -1 };
    const before = seen[key];
    if (opts.retryFailures || !before || JSON.stringify({ ...stamp, failed: "folder" }) !== JSON.stringify(before)) {
      report.failed.push({ name: path.basename(dir), why: "This folder cannot be read. Check its permissions and try again." });
    }
    seen[key] = { ...stamp, failed: "folder" };
    // Unknown is not gone. Keep the resumable marker, but discard its words.
    for (const name of fs.readdirSync(home).filter(n => /^\.pending-sound-[a-f0-9]{64}$/.test(n))) {
      const marker = path.join(home, name), state = readPending(marker);
      if (state?.file && within(state.file, dir)) dropProgress(home, state.hash);
    }
  };
  const discard = (marker: string) => discardSound(home, marker);
  const now = opts.now ?? new Date().toISOString();

  const take = async (file: string, name: string, folder: FolderKind) => {
    checkSoundStop();
    const kind = kindFor(name, folder);
    if (kind === null) return void (report.skipped += 1);
    const key = keyOf(file);
    const marker = pending(home, key);
    pendingSeen.add(marker);
    const before = seen[key];
    if (opts.resume && (kind !== "sound" || (!fs.existsSync(marker) && !before?.failed))) return;
    const archive = folder === "archive";
    let stat: fs.Stats | undefined;
    try {
      stat = fs.lstatSync(file);
      if (!stat.isFile()) { if (kind === "sound") discard(marker); return; }
      const same = before && before.size === stat.size && before.mtimeMs === stat.mtimeMs
        && (!before.failed || (before.mode === stat.mode && before.ctimeMs === stat.ctimeMs));
      if (same && (!archive || before.archived || before.failed) && !(before.failed && opts.retryFailures)) {
        if (fs.existsSync(marker)) discard(marker);
        return void (report.unchanged += 1);
      }
      if (kind === "sound") {
        const stamp = { ...stampOf(stat), archived: archive };
        let old = readPending(marker);
        if (old && (old.size !== stat.size || old.mtimeMs !== stat.mtimeMs)) { discard(marker); old = null; }
        // Only startup resumes consume the automatic retry budget. Read now resets it.
        const attempts = opts.retryFailures ? 0 : (old?.attempts ?? 0);
        if (opts.resume && attempts >= 3) {
          seen[key] = { ...stamp, failed: "Reading stopped after three automatic tries. Read now to try again." };
          discard(marker);
          return void (report.unchanged += 1);
        }
        writeJson(marker, { ...stamp, file, hash: old?.hash, attempts: attempts + (opts.resume ? 1 : 0) });
        const result = await addSound(home, file, stat, archive, now, {
          allowed: () => {
            const current = readIntake(home);
            const real = realOrResolved(file);
            return !within(real, realOrResolved(home))
              && !current.refuse.some(r => within(real, realOrResolved(r)))
              && current.folders.some(f => within(real, realOrResolved(f.path)) && kindFor(name, f.as) === "sound");
          },
        });
        seen[key] = stamp;
        writeJson(seenFile, seen);
        fs.rmSync(marker, { force: true });
        report.added.push({ name, as: "recording", ...result, state: null });
        return;
      }
      seen[key] = { size: stat.size, mtimeMs: stat.mtimeMs };
      if (stat.size > MAX_FILE_BYTES) throw new ReadError(`This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
      const bytes = fs.readFileSync(file);
      if (kind === "mail") {
        const mail = readMail(bytes);
        if (!isOwner(mail.fromName, ownerNames)) return void (report.notFromOwner += 1);
        const id = mail.messageId ?? createHash("sha256").update(bytes).digest("hex");
        const writing = openWriting(home);
        let state: WritingState;
        try {
          state = addWriting(writing, { source: MAIL_SOURCE, id, kind: "email", writtenAt: mail.date, title: mail.subject || null, text: mail.text, thread: mail.thread ?? id, readers: mail.readers });
        } finally {
          writing.close();
        }
        report.added.push({ name, as: "mail", link: null, id: null, added: true, held: null, state });
        return;
      }
      const as = kind === "text" ? (isTranscript(bytes) ? "transcript" : "document") : kind;
      const added = await addFile(home, { name, bytes, as, ...(as === "transcript" ? { date: stat.mtime.toISOString() } : {}) }, { now });
      report.added.push({ name, as: added.as, link: added.link, id: added.id, added: added.added, held: added.as === "recording" ? added.held : null, state: null, ...(added.as === "document" && added.note ? { note: added.note } : {}) });
    } catch (error) {
      if (error instanceof MirrorError) throw error;
      if (kind === "sound") {
        const refused = error instanceof SoundRefused;
        const permanent = error instanceof ForgottenError || (error instanceof SoundError && !error.retryable) || unreadableSound(error);
        if (permanent || error instanceof SoundChanged) discard(marker);
        if (refused) { delete seen[key]; return; }
        if (permanent) {
          const why = whyNot(error);
          seen[key] = { ...(stat ? stampOf(stat) : before ?? { size: -1, mtimeMs: -1 }), failed: why };
          if (!stat && before?.failed === why && !opts.retryFailures) return;
        }
      }
      checkSoundStop();
      report.failed.push({ name, why: whyNot(error) });
    }
  };

  const walk = async (dir: string, folder: FolderKind) => {
    if (walked.has(dir)) return;
    walked.add(dir);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      delete seen["folder:" + keyOf(dir)];
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EACCES" || code === "EPERM") { inaccessible(dir); return; }
      if (code === "ENOENT") { report.missing += 1; return; }
      throw error;
    }
    const dirs: string[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) report.links += 1;
      else if (entry.isDirectory()) {
        if (isRefused(full)) report.refused += 1;
        else dirs.push(full);
      } else if (entry.isFile()) await take(full, entry.name, folder);
    }
    for (const sub of dirs) await walk(sub, folder);
  };

  let completedWalk = false;
  try {
    for (const folder of lists.folders) {
      let real: string;
      try {
        real = fs.realpathSync(folder.path);
        if (!fs.statSync(real).isDirectory()) throw new Error("not a folder");
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "EACCES" || code === "EPERM") inaccessible(realOrResolved(folder.path));
        else report.missing += 1;
        continue;
      }
      if (isRefused(real)) {
        report.refused += 1;
        continue;
      }
      await walk(real, folder.as);
    }
    completedWalk = true;
  } finally {
    writeJson(seenFile, seen);
    // Unvisited markers are files now gone, refused, or no longer watched.
    for (const name of fs.readdirSync(home)) {
      if (/^\.pending-sound-[a-f0-9]{64}$/.test(name)) {
        const marker = path.join(home, name);
        const state = readPending(marker);
        if (completedWalk && !pendingSeen.has(marker) && ![...unknownDirs].some(dir => state?.file && within(state.file, dir))) discard(marker);
      }
    }
    const hashes = new Set(fs.readdirSync(home).filter(n => /^\.pending-sound-[a-f0-9]{64}$/.test(n))
      .map(n => readPending(path.join(home, n))?.hash));
    for (const name of fs.readdirSync(home)) {
      const match = /^\.speech-([a-f0-9]{64})\.json$/.exec(name);
      if (match && !hashes.has(match[1])) dropProgress(home, match[1]);
    }
  }
  return report;
}

// HTTP jobs return immediately; the process owns and joins them on close.
export interface IntakeStatus {
  running: boolean;
  file: string | null;
  at: number;
  report: SyncReport | null;
  error: string | null;
}
const reads = new Map<string, { done: Promise<void>; report: SyncReport | null; error: string | null; running: boolean; resume: boolean; fullRequested: boolean; stopped: boolean }>();
export function intakeStatus(home: string): IntakeStatus {
  home = homePlace(home);
  const read = reads.get(home);
  const status = soundStatus(home);
  return { ...status, running: status.running || !!read?.running, report: read?.report ?? null, error: read?.error ?? null };
}
export function startIntakeRead(home: string, opts: { resume?: boolean; signal?: AbortSignal } = {}): IntakeStatus {
  home = homePlace(home);
  const current = reads.get(home);
  if (current?.running) {
    if (!opts.resume && current.resume) current.fullRequested = true;
    return intakeStatus(home);
  }
  const read = { done: Promise.resolve(), report: null as SyncReport | null, error: null as string | null, running: true, resume: !!opts.resume, fullRequested: false, stopped: false };
  reads.set(home, read);
  read.done = (async () => {
    try {
      read.report = await syncIntake(home, { ...opts, retryFailures: !opts.resume });
    } catch (error) {
      // Resuming is Sosia's own idea: on a mirror there is nothing to resume, and nothing to tell.
      if (!read.stopped && !opts.signal?.aborted && !(error instanceof SoundForgotten) && !(opts.resume && error instanceof MirrorError)) read.error = whyNot(error);
    }
    try {
      // Let the app's waiting forget request finish its synchronous mutation.
      if (read.fullRequested) await pause(0);
      if (read.fullRequested && !read.stopped && !opts.signal?.aborted) {
        read.resume = false;
        read.report = await syncIntake(home, { signal: opts.signal, retryFailures: true });
      }
    } catch (error) { if (!read.stopped && !opts.signal?.aborted && !(error instanceof SoundForgotten)) read.error = whyNot(error); }
    finally { read.running = false; }
  })();
  return intakeStatus(home);
}
export async function finishIntakeRead(home: string) { await reads.get(homePlace(home))?.done; }
/** Ends the reading and the one asked for after it: the twin it was for is about to go aside. */
export async function stopIntakeRead(home: string) {
  home = homePlace(home);
  const read = reads.get(home);
  if (read) read.stopped = true;
  await stopSound(home);
  await read?.done;
  if (reads.get(home) === read) reads.delete(home);
}
