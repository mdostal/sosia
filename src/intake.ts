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

import { getMeta, openTwin } from "./home.ts";
import { addSound, SOUND } from "./material/sound.ts";
import { readMail } from "./material/mail.ts";
import { MAX_FILE_BYTES, ReadError } from "./material/read.ts";
import { addFile, MirrorError, namesOf } from "./record.ts";
import { isOwner } from "./recordings.ts";
import { addWriting, openWriting, type WritingState } from "./writing.ts";

export const INTAKE_FILE = "intake.json";
export const SEEN_FILE = "intake-seen.json";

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
const DOCUMENT_TYPES = new Set([".pdf", ".docx", ".doc", ".odt", ".rtf", ".html", ".htm"]);

/** A folder as the lists keep it: whole, without a trailing separator. */
function wholePath(folder: string): string {
  const raw = folder.trim();
  if (!raw || !path.isAbsolute(raw)) throw new Error(`Give the folder's whole path, starting at ${path.parse(process.cwd()).root}`);
  return path.resolve(raw);
}

/** Writes beside the file and moves it into place, readable by the owner only. */
function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(part, file);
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

type Seen = Record<string, { size: number; mtimeMs: number; archived?: boolean }>;
const pending = (home: string, key: string) => path.join(home, ".pending-sound-" + key);

/** Only resume files the owner already started, through the current refusal list. */
export async function resumeSound(home: string) {
  if (fs.existsSync(home) && fs.readdirSync(home).some(name => /^\.pending-sound-[a-f0-9]{64}$/.test(name))) {
    await syncIntake(home, { resume: true });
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
const whyNot = (error: unknown): string => (error instanceof ReadError ? error.message : "This file could not be read.");

/**
 * Reads every named folder, takes what is new, and says what it did. A file
 * seen before and not changed since is not read again. A file that cannot
 * be read fails alone. Throws MirrorError on a mirror, before anything is read.
 */
export async function syncIntake(home: string, opts: { now?: string; resume?: boolean } = {}): Promise<SyncReport> {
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
  const now = opts.now ?? new Date().toISOString();

  const take = async (file: string, name: string, folder: FolderKind) => {
    const kind = kindFor(name, folder);
    if (kind === null) return void (report.skipped += 1);
    const key = keyOf(file);
    const marker = pending(home, key);
    if (opts.resume && (kind !== "sound" || !fs.existsSync(marker))) return;
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) return;
    const archive = folder === "archive";
    const before = seen[key];
    if (before && before.size === stat.size && before.mtimeMs === stat.mtimeMs && (!archive || before.archived)) return void (report.unchanged += 1);
    try {
      if (kind === "sound") {
        const stamp = { size: stat.size, mtimeMs: stat.mtimeMs, archived: archive };
        if (opts.resume && JSON.stringify(readJson(marker)) !== JSON.stringify(stamp)) return;
        writeJson(marker, stamp);
        const result = await addSound(home, file, stat, archive, now);
        seen[key] = stamp;
        writeJson(seenFile, seen);
        fs.unlinkSync(marker);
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
          state = addWriting(writing, { source: MAIL_SOURCE, id, kind: "email", writtenAt: mail.date, title: mail.subject || null, text: mail.text, thread: mail.thread ?? id });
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
      report.failed.push({ name, why: whyNot(error) });
    }
  };

  const walk = async (dir: string, folder: FolderKind) => {
    if (walked.has(dir)) return;
    walked.add(dir);
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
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

  try {
    for (const folder of lists.folders) {
      let real: string;
      try {
        real = fs.realpathSync(folder.path);
        if (!fs.statSync(real).isDirectory()) throw new Error("not a folder");
      } catch {
        report.missing += 1;
        continue;
      }
      if (isRefused(real)) {
        report.refused += 1;
        continue;
      }
      await walk(real, folder.as);
    }
  } finally {
    writeJson(seenFile, seen);
  }
  return report;
}
