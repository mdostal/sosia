// Notes other programs keep about the owner (story rt-20, first: Mnemosyne).
// An adapter reads a folder of Markdown notes, lists only titles and dates
// without storing anything, respects folders marked never read, keeps ticked
// notes as documents, and suggests facts and corrections from their lines with
// their origin. Sosia reads the folder only and never writes to it.
import fs from "node:fs";
import path from "node:path";

import { certificateKey } from "../certificates.ts";
import { readWrittenDate } from "../graph/dates.ts";
import { careerNodeKey } from "../graph/index.ts";
import { CAREER_NODE_KINDS, type CareerNodeKind } from "../graph/schema.ts";
import { comparePartialDates } from "../graph/store.ts";
import { openTwin } from "../home.ts";
import { readIntake } from "../intake.ts";
import { addDocument, fileName, listSuggestions, noteProgram, suggest, write, type Change } from "../record.ts";
import { MAX_FILE_BYTES, ReadError, tidy } from "./read.ts";

export const DEFAULT_NOTES_PROGRAM = "mnemosyne";
const MARKDOWN_TYPES = new Set([".md", ".markdown"]);

/** One note listed from a folder: only its relative path, title, and date. */
export interface NoteListing {
  /** Path relative to the listed folder, using forward slashes. */
  path: string;
  title: string;
  date: string;
}

export interface NotesFolderList {
  folder: string;
  /** True when the folder itself is marked never read. */
  refused: boolean;
  /** Titles and dates only; nothing is ticked beforehand and nothing is stored. */
  notes: NoteListing[];
  /** Refused subfolders skipped while walking the folder. */
  skippedFolders: number;
}

export interface NoteItem {
  line: number;
  to: number;
  passage: string;
  change: Change;
}

export interface AddedNote {
  path: string;
  title: string;
  link: string;
  id: number;
  added: boolean;
  suggested: number;
  seen: number;
}

export interface ReadNotesOutcome {
  folder: string;
  program: string;
  read: AddedNote[];
  suggested: number;
  seen: number;
  /** Ticked paths skipped because they live in a refused folder, are links, or are missing. */
  refused: number;
}

function wholePath(folder: string): string {
  const raw = folder.trim();
  if (!raw || !path.isAbsolute(raw)) throw new Error(`Give the folder's whole path, starting at ${path.parse(process.cwd()).root}`);
  return path.resolve(raw);
}

function realOrResolved(target: string): string {
  try {
    return fs.realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

function isUnder(target: string, parent: string): boolean {
  const rel = path.relative(parent, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function refusedRoots(home: string, extra: readonly string[] = []): string[] {
  const list = [...readIntake(home).refuse, ...extra];
  const roots: string[] = [];
  for (const item of list) {
    if (!item.trim()) continue;
    roots.push(path.resolve(item));
    const real = realOrResolved(item);
    if (real !== path.resolve(item)) roots.push(real);
  }
  return roots;
}

function isRefusedPath(target: string, refused: readonly string[]): boolean {
  const resolved = path.resolve(target);
  const real = realOrResolved(target);
  return refused.some((root) => isUnder(resolved, root) || isUnder(real, root));
}

/** Parses simple flat YAML frontmatter (`--- ... ---`), if present at line 1. */
function parseFrontmatter(text: string): { meta: Record<string, string>; bodyStartLine: number } {
  const lines = text.split("\n");
  if (lines[0]?.trim() !== "---") return { meta: {}, bodyStartLine: 1 };
  const meta: Record<string, string> = {};
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === "---") return { meta, bodyStartLine: i + 2 };
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1]!.toLowerCase();
    const raw = match[2]!.trim().replace(/^["'](.*)["']$/, "$1").trim();
    if (raw) meta[key] = raw;
  }
  return { meta: {}, bodyStartLine: 1 };
}

function isoDateOf(value: string | undefined, fallback: Date): string {
  if (value) {
    const iso = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    if (iso) return iso[1]!;
    const read = readWrittenDate(value);
    if (read && "at" in read) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(read.at)) return read.at;
      if (/^\d{4}-\d{2}$/.test(read.at)) return `${read.at}-01`;
      if (/^\d{4}$/.test(read.at)) return `${read.at}-01-01`;
    }
  }
  return fallback.toISOString().slice(0, 10);
}

function titleOf(text: string, meta: Record<string, string>, filePath: string): string {
  if (meta.title?.trim()) return meta.title.trim();
  for (const line of text.split("\n")) {
    const heading = /^#\s+(.+)$/.exec(line.trim());
    if (heading?.[1]?.trim()) return heading[1].trim();
  }
  return path.basename(filePath, path.extname(filePath));
}

function readMarkdownFile(filePath: string): { text: string; mtime: Date } {
  const stat = fs.lstatSync(filePath);
  if (stat.isSymbolicLink() || !stat.isFile()) throw new ReadError("Sosia does not follow links.");
  if (stat.size > MAX_FILE_BYTES) throw new ReadError(`This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const raw = fs.readFileSync(filePath, "utf8");
  return { text: tidy(raw), mtime: stat.mtime };
}

/**
 * Lists only titles and dates of Markdown notes in `folder`.
 * Never writes to `folder` and never stores anything in `home`.
 * Folders marked never read in intake (or `opts.refuse`) are never listed.
 */
export function listNotesFolder(home: string, folder: string, opts: { refuse?: readonly string[] } = {}): NotesFolderList {
  const root = wholePath(folder);
  const refused = refusedRoots(home, opts.refuse);
  if (isRefusedPath(root, refused)) {
    return { folder: root, refused: true, notes: [], skippedFolders: 1 };
  }
  if (!fs.existsSync(root) || !fs.lstatSync(root).isDirectory()) {
    throw new ReadError("That notes folder does not exist.");
  }

  const notes: NoteListing[] = [];
  let skippedFolders = 0;

  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (isRefusedPath(full, refused)) {
          skippedFolders += 1;
          continue;
        }
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!MARKDOWN_TYPES.has(path.extname(entry.name).toLowerCase())) continue;
      try {
        const { text, mtime } = readMarkdownFile(full);
        const { meta } = parseFrontmatter(text);
        const rel = path.relative(root, full).split(path.sep).join("/");
        notes.push({
          path: rel,
          title: titleOf(text, meta, full),
          date: isoDateOf(meta.date ?? meta.updated ?? meta.created, mtime),
        });
      } catch {
        // Skip unreadable or oversized files when listing.
      }
    }
  };

  walk(root);
  notes.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  return { folder: root, refused: false, notes, skippedFolders };
}

// ---- Parsing Markdown notes into suggestions ----

const KIND_ALIASES: Readonly<Record<string, CareerNodeKind>> = {
  role: "role",
  job: "role",
  position: "role",
  skill: "skill",
  training: "education",
  course: "coursework",
  coursework: "coursework",
  education: "education",
  project: "project",
  decision: "milestone",
  milestone: "milestone",
  outcome: "outcome",
  certificate: "certification",
  certification: "certification",
  employer: "employer",
  domain: "domain",
  concept: "concept",
  methodology: "methodology",
};

function kindFromLabel(label: string): CareerNodeKind | null {
  const key = label.trim().toLowerCase();
  if (key in KIND_ALIASES) return KIND_ALIASES[key]!;
  if ((CAREER_NODE_KINDS as readonly string[]).includes(key)) return key as CareerNodeKind;
  return null;
}

function stripDates(raw: string): { value: string; from?: string; to?: string } {
  let value = raw.trim();
  let from: string | undefined;
  let to: string | undefined;

  const parenRange = /\(\s*(\d{4}(?:-\d{2}(?:-\d{2})?)?)\s*(?:[-–—]|to)\s*(\d{4}(?:-\d{2}(?:-\d{2})?)?)\s*\)\s*$/i.exec(value);
  if (parenRange) {
    from = parenRange[1]!;
    to = parenRange[2]!;
    value = value.slice(0, parenRange.index).trim();
  } else {
    const parenSingle = /\(\s*(\d{4}(?:-\d{2}(?:-\d{2})?)?)\s*\)\s*$/.exec(value);
    if (parenSingle) {
      from = parenSingle[1]!;
      value = value.slice(0, parenSingle.index).trim();
    }
  }
  if (from && to && comparePartialDates(from, to) > 0) {
    from = undefined;
    to = undefined;
  }
  return { value, ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

function parseFactValue(kind: CareerNodeKind, rawValue: string): Change | null {
  const { value, from, to } = stripDates(rawValue);
  if (!value) return null;
  if (kind === "role") {
    const atMatch = /^(.+?)\s+at\s+(.+)$/i.exec(value);
    if (atMatch) {
      const roleName = atMatch[1]!.trim();
      const employer = atMatch[2]!.trim();
      if (roleName && employer) {
        return { do: "fact", kind: "role", name: roleName, employer, ...(from ? { from } : {}), ...(to ? { to } : {}) };
      }
    }
  }
  return { do: "fact", kind, name: value, ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

function parseCorrectionTarget(raw: string): { kind: CareerNodeKind; name: string } | null {
  // Strip trailing explanation after em-dash, en-dash, or " - "
  const head = raw.split(/\s+[—–-]\s+|\s*—\s*/)[0]!.trim();
  if (!head) return null;
  const typed = /^([A-Za-z]+)\s*:\s*(.+)$/.exec(head);
  if (typed) {
    const kind = kindFromLabel(typed[1]!);
    const name = stripDates(typed[2]!).value;
    if (kind && name) return { kind, name };
  }
  const name = stripDates(head).value;
  return name ? { kind: "skill", name } : null;
}

/**
 * Extracts deterministic suggestions from a Markdown note, each anchored to its
 * exact line in `text`. Nothing here writes to the twin.
 */
export function parseNote(text: string): NoteItem[] {
  const lines = text.split("\n");
  const { meta, bodyStartLine } = parseFrontmatter(text);
  const items: NoteItem[] = [];

  for (let i = bodyStartLine - 1; i < lines.length; i++) {
    const rawLine = lines[i]!;
    const lineNo = i + 1;
    const stripped = rawLine
      .trim()
      .replace(/^[-*+]\s+/, "")
      .replace(/^\*\*([^*]+)\*\*\s*:\s*/, "$1: ")
      .replace(/^\*\*([^*:]+):\*\*\s*/, "$1: ");
    if (!stripped || stripped.startsWith("#")) continue;

    // Corrections: "Corrects: ...", "Correction: ..."
    const corr = /^(?:corrects|correction)\s*:\s*(.+)$/i.exec(stripped);
    if (corr) {
      const target = parseCorrectionTarget(corr[1]!);
      if (target) {
        items.push({
          line: lineNo,
          to: lineNo,
          passage: rawLine.trim(),
          change: { do: "evidence", kind: target.kind, name: target.name, stance: "denies" },
        });
      }
      continue;
    }

    // Plural "Skills: a, b, c"
    const skills = /^skills\s*:\s*(.+)$/i.exec(stripped);
    if (skills) {
      for (const part of skills[1]!.split(",")) {
        const name = part.trim();
        if (!name) continue;
        items.push({
          line: lineNo,
          to: lineNo,
          passage: rawLine.trim(),
          change: { do: "fact", kind: "skill", name },
        });
      }
      continue;
    }

    // Singular structured lines: "Role: ...", "Training: ...", "Decision: ...", etc.
    const kv = /^([A-Za-z]+)\s*:\s*(.+)$/.exec(stripped);
    if (kv) {
      const kind = kindFromLabel(kv[1]!);
      if (kind) {
        const change = parseFactValue(kind, kv[2]!);
        if (change) {
          items.push({ line: lineNo, to: lineNo, passage: rawLine.trim(), change });
        }
      }
    }
  }

  // Frontmatter `corrects:` fallback when no body Correction line was matched.
  if (meta.corrects && !items.some((item) => item.change.do === "evidence" && item.change.stance === "denies")) {
    const target = parseCorrectionTarget(meta.corrects);
    if (target) {
      const firstBody = Math.min(bodyStartLine, lines.length);
      const passage = lines[firstBody - 1]?.trim() || meta.corrects;
      items.push({
        line: firstBody,
        to: firstBody,
        passage,
        change: { do: "evidence", kind: target.kind, name: target.name, stance: "denies" },
      });
    }
  }

  return items;
}

const squeeze = (text: string): string => text.replace(/\s+/g, " ").trim();
const sameAs = (change: Change, passage: string): string =>
  JSON.stringify([
    change.do,
    change.kind,
    change.kind === "certification" ? certificateKey(change) : careerNodeKey(change.kind, change.name),
    change.do === "evidence" ? change.stance : null,
    squeeze(passage),
  ]);

/**
 * Reads only the owner-ticked Markdown notes from `folder`, keeps each as a
 * document with its program origin, and suggests only what is new.
 * Never writes to `folder` and never confirms anything.
 */
export function readTickedNotes(
  home: string,
  input: { folder: string; notes: readonly string[]; program?: string; refuse?: readonly string[] },
  opts: { now?: string } = {},
): ReadNotesOutcome {
  const root = wholePath(input.folder);
  const program = input.program?.trim() || DEFAULT_NOTES_PROGRAM;
  const refused = refusedRoots(home, input.refuse);
  if (isRefusedPath(root, refused)) {
    return { folder: root, program, read: [], suggested: 0, seen: 0, refused: input.notes.length };
  }

  const db = openTwin(home);
  let before: Set<string>;
  try {
    before = new Set(
      listSuggestions(db).flatMap((s) =>
        (s.sources ?? [{ passage: s.passage, change: s.change }]).map((source) => sameAs(source.change ?? s.change, source.passage)),
      ),
    );
  } finally {
    db.close();
  }

  const read: AddedNote[] = [];
  let totalSuggested = 0;
  let totalSeen = 0;
  let refusedCount = 0;

  for (const rel of input.notes) {
    const cleanRel = rel.replaceAll("\\", "/").replace(/^\/+/, "");
    const full = path.resolve(root, cleanRel);
    if (!isUnder(full, root) || isRefusedPath(full, refused)) {
      refusedCount += 1;
      continue;
    }
    let loaded: { text: string; mtime: Date };
    try {
      loaded = readMarkdownFile(full);
    } catch {
      refusedCount += 1;
      continue;
    }

    const { meta } = parseFrontmatter(loaded.text);
    const title = titleOf(loaded.text, meta, full);
    const docName = fileName(path.basename(full));
    const doc = addDocument(home, { name: docName, text: loaded.text }, opts);
    write(home, (wdb) => noteProgram(wdb, doc.link, program));

    const items = parseNote(loaded.text);
    let suggested = 0;
    let seen = 0;
    for (const item of items) {
      const print = sameAs(item.change, item.passage);
      if (before.has(print)) {
        seen += 1;
        continue;
      }
      before.add(print);
      const said = suggest(
        home,
        {
          source: `${doc.link}#line=${item.line}`,
          change: item.change,
          passage: item.passage,
          place: item.to > item.line ? `lines ${item.line}-${item.to}` : `line ${item.line}`,
          program,
        },
        opts,
      );
      if (said === "added") suggested += 1;
      else if (said === "seen") seen += 1;
    }

    totalSuggested += suggested;
    totalSeen += seen;
    read.push({
      path: cleanRel,
      title,
      link: doc.link,
      id: doc.id,
      added: doc.added,
      suggested,
      seen,
    });
  }

  return { folder: root, program, read, suggested: totalSuggested, seen: totalSeen, refused: refusedCount };
}
