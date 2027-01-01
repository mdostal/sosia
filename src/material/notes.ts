// Notes other programs keep about the owner (story rt-20, first: Mnemosyne).
// One walker reads a folder of Markdown notes, compares folders by device and
// inode (never path spelling), follows no links, skips hidden names and the
// twin's own folder, and opens files with O_NOFOLLOW. Listing returns only
// opaque IDs, titles and dates; reading walks again and accepts only IDs the
// walk hands out. Refused folders leave no trace in any answer.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { certificateKey } from "../certificates.ts";
import { readWrittenDate } from "../graph/dates.ts";
import { careerNodeKey } from "../graph/index.ts";
import { CAREER_NODE_KINDS, type CareerNodeKind } from "../graph/schema.ts";
import { comparePartialDates } from "../graph/store.ts";
import { getMeta, openTwin } from "../home.ts";
import { readIntake } from "../intake.ts";
import { checkPaperIn } from "../paper-hold.ts";
import { ChangeSchema, fileName, keptOut, listSuggestions, MirrorError, noteProgram, suggestIn, suggestionBatch, write, type Change } from "../record.ts";
import { edgesShown, statesFor } from "../state.ts";
import { activeCertificates, factIdentities, sameSuggestionIdentity, SCOPED, suggestionIdentity, type FactIdentities } from "../suggestion-identity.ts";
import { endsNamed, headingAbove } from "../tie-heading.ts";
import { tieKey, TieSchema, type Tie } from "../ties.ts";
import { MAX_FILE_BYTES, tidy } from "./read.ts";

export const DEFAULT_NOTES_PROGRAM = "mnemosyne";
const MARKDOWN_TYPES = new Set([".md", ".markdown"]);
const MAX_NAME_CHARS = 200;

/** Plain error for invalid user input; never carries filesystem paths or system errors. */
export class NotesError extends Error {}

/** One note listed from a folder: only its opaque ID, title, and date. */
export interface NoteListing {
  id: string;
  title: string;
  date: string;
}

export interface NotesFolderList {
  /** Titles and dates only; nothing is ticked beforehand and nothing is stored. */
  notes: NoteListing[];
}

export interface NoteItem {
  line: number;
  to: number;
  passage: string;
  change: Change;
}

export interface UnresolvedCorrection {
  line: number;
  to: number;
  passage: string;
  name: string;
}

export interface ParsedNote {
  items: NoteItem[];
  unresolvedCorrections: UnresolvedCorrection[];
  skipped: string[];
}

export interface AddedNote {
  id: string;
  title: string;
  link: string;
  documentId: number;
  added: boolean;
  suggested: number;
  seen: number;
}

export interface SkippedNote {
  id: string;
  title: string;
  reason: string;
}

export interface ReadNotesOutcome {
  program: string;
  read: AddedNote[];
  skipped: SkippedNote[];
  suggested: number;
  seen: number;
}

interface WalkedNote {
  id: string;
  name: string;
  title: string;
  date: string;
  text: string;
}

function wholePath(folder: string): string {
  const raw = folder.trim();
  if (!raw || !path.isAbsolute(raw)) throw new NotesError("Give the folder's whole path.");
  return path.resolve(raw);
}

function devIno(stat: fs.Stats | fs.BigIntStats): string {
  return `${stat.dev}:${stat.ino}`;
}

/** Device and inode of every folder that must never be read, including the twin's own folder. */
function refusedIdentities(home: string, extra: readonly string[] = []): Set<string> {
  const ids = new Set<string>();
  const candidates = [home, ...readIntake(home).refuse, ...extra];
  for (const item of candidates) {
    if (!item.trim()) continue;
    try {
      const real = fs.realpathSync.native(item);
      ids.add(devIno(fs.statSync(real)));
    } catch {
      // Missing refused folder: nothing to match on disk.
    }
  }
  return ids;
}

/** True when `dir` itself or any ancestor up to the filesystem root is in `refused`. */
function isDirOrAncestorRefused(dir: string, refused: ReadonlySet<string>): boolean {
  let current = dir;
  for (;;) {
    try {
      const stat = fs.statSync(current);
      if (refused.has(devIno(stat))) return true;
    } catch {
      return true;
    }
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

function assertOwnTwin(home: string): void {
  const db = openTwin(home);
  try {
    if (getMeta(db, "mode") !== "own") throw new MirrorError();
  } finally {
    db.close();
  }
}

/** Opens a regular file without following symlinks, checks dev:ino, and decodes strict UTF-8. */
function readFileNoFollow(filePath: string, expected: fs.Stats): { text: string; mtime: Date } | null {
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, flags);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.dev !== expected.dev || stat.ino !== expected.ino) return null;
    if (stat.size > MAX_FILE_BYTES) return null;
    const bytes = fs.readFileSync(fd);
    let raw: string;
    try {
      raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return null;
    }
    if (raw.includes("\u0000")) return null;
    return { text: tidy(raw), mtime: stat.mtime };
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close errors.
      }
    }
  }
}

interface CodeFence {
  char: "`" | "~";
  len: number;
}

/**
 * Shared fenced code-block tracker for both `titleOf` and `parseNote`.
 * A fence closes only on a line of the same character, at least as long,
 * with nothing after it.
 */
function nextFence(trimmed: string, fence: CodeFence | null): { fence: CodeFence | null; isFenceLine: boolean } {
  if (!fence) {
    const open = /^(`{3,}|~{3,})/.exec(trimmed);
    if (!open) return { fence: null, isFenceLine: false };
    const ch = open[1]![0] as "`" | "~";
    // CommonMark: backtick info strings cannot contain backticks.
    if (ch === "`" && trimmed.slice(open[1]!.length).includes("`")) return { fence: null, isFenceLine: false };
    return { fence: { char: ch, len: open[1]!.length }, isFenceLine: true };
  }
  const close = new RegExp(`^${fence.char}{${fence.len},}\\s*$`);
  if (close.test(trimmed)) return { fence: null, isFenceLine: true };
  return { fence, isFenceLine: false };
}

// ---- Frontmatter & Markdown parsing ----

interface FrontmatterField {
  value: string;
  line: number;
  rawLine: string;
}

interface Frontmatter {
  fields: Map<string, FrontmatterField>;
  bodyStartLine: number;
}

/** Parses flat YAML frontmatter starting at line 1 `---` and ending at `---` or `...`. */
function parseFrontmatter(text: string): Frontmatter {
  const lines = text.split("\n");
  if (lines[0]?.trim() !== "---") return { fields: new Map(), bodyStartLine: 1 };
  const fields = new Map<string, FrontmatterField>();
  for (let i = 1; i < lines.length; i++) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();
    if (trimmed === "---" || trimmed === "...") return { fields, bodyStartLine: i + 2 };
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(rawLine);
    if (!match) continue;
    const key = match[1]!.toLowerCase();
    const raw = match[2]!.trim();
    // Ignore YAML multiline block indicators (`>`, `|`, `>-`, `|-`) as scalar values.
    if (!raw || /^[>|][-+]?$/.test(raw)) continue;
    const value = raw.replace(/^["'](.*)["']$/, "$1").trim();
    if (value) fields.set(key, { value, line: i + 1, rawLine });
  }
  return { fields: new Map(), bodyStartLine: 1 };
}

function isoDateOf(value: string | undefined, fallback: Date): string {
  if (value) {
    const iso = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    if (iso) {
      const checked = readWrittenDate(iso[1]!);
      if (checked && "at" in checked && checked.at === iso[1]!) return iso[1]!;
    }
    const read = readWrittenDate(value);
    if (read && "at" in read) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(read.at)) return read.at;
      if (/^\d{4}-\d{2}$/.test(read.at)) return `${read.at}-01`;
      if (/^\d{4}$/.test(read.at)) return `${read.at}-01-01`;
    }
  }
  return fallback.toISOString().slice(0, 10);
}

/** Extracts title from frontmatter `title`, or first `# Heading` in the body outside fenced code blocks. */
function titleOf(text: string, fm: Frontmatter, filePath: string): string {
  const fmTitle = fm.fields.get("title")?.value;
  if (fmTitle) return fmTitle;
  const lines = text.split("\n");
  let fence: CodeFence | null = null;
  for (let i = fm.bodyStartLine - 1; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    const step = nextFence(trimmed, fence);
    fence = step.fence;
    if (step.isFenceLine || fence) continue;
    const heading = /^#\s+(.+)$/.exec(trimmed);
    if (heading?.[1]?.trim()) return heading[1].trim();
  }
  return path.basename(filePath, path.extname(filePath));
}

/**
 * THE ONE WALKER used by both listing and reading.
 * - Rejects symlinked root, refused root/ancestors, and twin's own folder.
 * - Compares directories by dev:ino, never path spelling.
 * - Skips all symlinks, hidden names (anything starting with `.`), non-Markdown files, and unreadable dirs.
 * - Opens files with O_NOFOLLOW and verifies dev:ino.
 * - Returns an empty array when the root is refused or unreadable (zero trace).
 */
function walkNotes(home: string, folder: string, opts: { refuse?: readonly string[] } = {}): WalkedNote[] {
  const root = wholePath(folder);
  let rootLstat: fs.Stats;
  try {
    rootLstat = fs.lstatSync(root);
  } catch {
    return [];
  }
  if (rootLstat.isSymbolicLink() || !rootLstat.isDirectory()) return [];

  let rootReal: string;
  try {
    rootReal = fs.realpathSync.native(root);
  } catch {
    return [];
  }
  const refused = refusedIdentities(home, opts.refuse);
  if (isDirOrAncestorRefused(rootReal, refused)) return [];

  const rootStat = fs.statSync(rootReal);
  const visitedDirs = new Set<string>([devIno(rootStat)]);
  const walked: WalkedNote[] = [];

  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const entry of entries) {
      // Skip all hidden files/folders and any dot-prefixed name (including `..`-prefixed).
      if (entry.name.startsWith(".")) continue;
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      let lstat: fs.Stats;
      try {
        lstat = fs.lstatSync(full);
      } catch {
        continue;
      }
      if (lstat.isSymbolicLink()) continue;

      if (lstat.isDirectory()) {
        const key = devIno(lstat);
        if (refused.has(key) || visitedDirs.has(key)) continue;
        visitedDirs.add(key);
        walk(full);
        continue;
      }
      if (!lstat.isFile()) continue;
      if (!MARKDOWN_TYPES.has(path.extname(entry.name).toLowerCase())) continue;

      const loaded = readFileNoFollow(full, lstat);
      if (!loaded) continue;

      const fm = parseFrontmatter(loaded.text);
      const rel = path.relative(rootReal, full).split(path.sep).join("/");
      const id = createHash("sha256")
        .update(JSON.stringify([String(rootStat.dev), String(rootStat.ino), String(lstat.dev), String(lstat.ino), rel]))
        .digest("hex")
        .slice(0, 24);

      walked.push({
        id,
        name: entry.name,
        title: titleOf(loaded.text, fm, full),
        date: isoDateOf(fm.fields.get("date")?.value ?? fm.fields.get("updated")?.value ?? fm.fields.get("created")?.value, loaded.mtime),
        text: loaded.text,
      });
    }
  };

  walk(rootReal);
  walked.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  return walked;
}

/**
 * Lists only opaque IDs, titles and dates of Markdown notes in `folder`.
 * Never writes to `folder` and never stores anything in `home`.
 * Refused folders leave no trace.
 */
export function listNotesFolder(home: string, folder: string, opts: { refuse?: readonly string[] } = {}): NotesFolderList {
  assertOwnTwin(home);
  const walked = walkNotes(home, folder, opts);
  return { notes: walked.map(({ id, title, date }) => ({ id, title, date })) };
}

// ---- Structured line parsing ----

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

function validIsoDate(raw: string): string | null {
  const read = readWrittenDate(raw.trim());
  return read && "at" in read && read.at === raw.trim() ? read.at : null;
}

function stripDates(raw: string): { value: string; from?: string; to?: string; badDate?: boolean } {
  let value = raw.trim();
  let from: string | undefined;
  let to: string | undefined;
  let badDate = false;

  const parenRange = /\(\s*(\d{4}(?:-\d{2}(?:-\d{2})?)?)\s*(?:[-–—]|to)\s*(\d{4}(?:-\d{2}(?:-\d{2})?)?)\s*\)\s*$/i.exec(value);
  if (parenRange) {
    const f = validIsoDate(parenRange[1]!);
    const t = validIsoDate(parenRange[2]!);
    value = value.slice(0, parenRange.index).trim();
    if (!f || !t || comparePartialDates(f, t) > 0) badDate = true;
    else {
      from = f;
      to = t;
    }
  } else {
    const parenSingle = /\(\s*(\d{4}(?:-\d{2}(?:-\d{2})?)?)\s*\)\s*$/.exec(value);
    if (parenSingle) {
      const f = validIsoDate(parenSingle[1]!);
      value = value.slice(0, parenSingle.index).trim();
      if (!f) badDate = true;
      else from = f;
    }
  }
  return { value, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(badDate ? { badDate } : {}) };
}

function parseFactValue(kind: CareerNodeKind, rawValue: string): { change: Change } | { skip: string } {
  const { value, from, to, badDate } = stripDates(rawValue);
  if (badDate) return { skip: "Skipped a line with a date that could not be read." };
  if (!value) return { skip: "Skipped an empty line." };
  if (value.length > MAX_NAME_CHARS) return { skip: "Skipped a line whose name is too long." };

  let candidate: Change;
  if (kind === "role") {
    const atMatch = /^(.+?)\s+at\s+(.+)$/i.exec(value);
    if (atMatch) {
      const roleName = atMatch[1]!.trim();
      const employer = atMatch[2]!.trim();
      if (!roleName || !employer || roleName.length > MAX_NAME_CHARS || employer.length > MAX_NAME_CHARS) {
        return { skip: "Skipped a role line whose name or employer is too long." };
      }
      candidate = { do: "fact", kind: "role", name: roleName, employer, ...(from ? { from } : {}), ...(to ? { to } : {}) };
    } else {
      candidate = { do: "fact", kind: "role", name: value, ...(from ? { from } : {}), ...(to ? { to } : {}) };
    }
  } else {
    candidate = { do: "fact", kind, name: value, ...(from ? { from } : {}), ...(to ? { to } : {}) };
  }

  const parsed = ChangeSchema.safeParse(candidate);
  if (!parsed.success) return { skip: "Skipped a line that could not be read as a suggestion." };
  return { change: parsed.data };
}

function parseCorrectionTarget(raw: string): { kind: CareerNodeKind; name: string } | { untypedName: string } | null {
  const head = raw.split(/\s+[—–-]\s+|\s*—\s*/)[0]!.trim();
  if (!head) return null;
  const typed = /^([A-Za-z]+)\s*:\s*(.+)$/.exec(head);
  if (typed) {
    const kind = kindFromLabel(typed[1]!);
    if (kind) {
      const stripped = stripDates(typed[2]!).value;
      if (!stripped || stripped.length > MAX_NAME_CHARS) return null;
      if (kind === "role") {
        const atMatch = /^(.+?)\s+at\s+(.+)$/i.exec(stripped);
        if (atMatch?.[1]?.trim()) return { kind: "role", name: atMatch[1].trim() };
      }
      return { kind, name: stripped };
    }
  }
  const stripped = stripDates(head).value;
  if (!stripped || stripped.length > MAX_NAME_CHARS) return null;
  return { untypedName: stripped };
}

export interface NoteKnownRole {
  name: string;
  employer?: string;
  from?: string;
}

export interface NoteKnown {
  /** Active (non-held, non-denied, non-withdrawn) employer names on file. */
  employers?: readonly string[];
  /** Active (non-held, non-denied, non-withdrawn) roles on file. */
  roles?: readonly NoteKnownRole[];
}

const stripNotePrefix = (trimmed: string): string =>
  trimmed
    .replace(/^[-*+]\s+/, "")
    .replace(/^\*\*([^*]+)\*\*\s*:\s*/, "$1: ")
    .replace(/^\*\*([^*:]+):\*\*\s*/, "$1: ");

/** Resolves the best employer or role target in the heading reaching `lineNo`, validated by `endsNamed`. */
function headingTargetFor(
  lines: string[],
  lineNo: number,
  skills: readonly string[],
  employers: readonly string[],
  roles: readonly NoteKnownRole[],
  others: readonly string[],
): Tie["to"] | null {
  const check = (to: Tie["to"]): Tie["to"] | null => {
    for (const skill of skills) {
      const parsed = TieSchema.safeParse({ do: "tie", kind: "skill", name: skill, to });
      if (parsed.success && endsNamed(lines, lineNo, lineNo, parsed.data, others, { note: true })) return parsed.data.to;
    }
    return null;
  };

  let bestRole: { to: Tie["to"]; score: number } | null = null;
  for (const role of roles) {
    const variants: Array<{ to: Tie["to"]; score: number }> = [];
    if (role.employer && role.from) variants.push({ to: { kind: "role", name: role.name, employer: role.employer, from: role.from }, score: 4 });
    if (role.employer) variants.push({ to: { kind: "role", name: role.name, employer: role.employer }, score: 3 });
    if (role.from) variants.push({ to: { kind: "role", name: role.name, from: role.from }, score: 2 });
    variants.push({ to: { kind: "role", name: role.name }, score: 1 });
    for (const variant of variants) {
      if (bestRole && variant.score <= bestRole.score) break;
      const matched = check(variant.to);
      if (matched) {
        bestRole = { to: matched, score: variant.score };
        break;
      }
    }
  }
  if (bestRole) return bestRole.to;

  let bestEmployer: Tie["to"] | null = null;
  for (const employer of employers) {
    const matched = check({ kind: "employer", name: employer });
    if (matched && (!bestEmployer || employer.length > bestEmployer.name.length)) bestEmployer = matched;
  }
  return bestEmployer;
}

/**
 * Extracts deterministic suggestions and ties from a Markdown note, skipping
 * fenced code blocks and anchoring frontmatter `corrects:` to its exact line.
 */
export function parseNote(text: string, opts: { known?: NoteKnown } = {}): ParsedNote {
  const lines = text.split("\n");
  const fm = parseFrontmatter(text);
  const items: NoteItem[] = [];
  const unresolvedCorrections: UnresolvedCorrection[] = [];
  const skipped: string[] = [];

  const noteEmployers: string[] = [];
  const noteEmployerKeys = new Set<string>();
  const addNoteEmployer = (name: string): void => {
    const key = careerNodeKey("employer", name);
    if (!key || noteEmployerKeys.has(key)) return;
    noteEmployerKeys.add(key);
    noteEmployers.push(name);
  };
  const noteRoles: NoteKnownRole[] = [];
  const pendingExplicitTies: Array<{ line: number; passage: string; skill: string; tie: Tie }> = [];
  const pendingHeadingSkills: Array<{ line: number; passage: string; skills: string[] }> = [];

  let fence: CodeFence | null = null;
  for (let i = fm.bodyStartLine - 1; i < lines.length; i++) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();
    const step = nextFence(trimmed, fence);
    fence = step.fence;
    if (step.isFenceLine || fence) continue;

    const lineNo = i + 1;
    const stripped = stripNotePrefix(trimmed);
    if (!stripped || stripped.startsWith("#")) continue;

    const corr = /^(?:corrects|correction)\s*:\s*(.+)$/i.exec(stripped);
    if (corr) {
      const target = parseCorrectionTarget(corr[1]!);
      if (target && "kind" in target) {
        items.push({
          line: lineNo,
          to: lineNo,
          passage: trimmed,
          change: { do: "evidence", kind: target.kind, name: target.name, stance: "denies" },
        });
      } else if (target && "untypedName" in target) {
        unresolvedCorrections.push({ line: lineNo, to: lineNo, passage: trimmed, name: target.untypedName });
      } else {
        skipped.push("Skipped a correction that could not be read.");
      }
      continue;
    }

    // Form 1: `Used: <skill> at <employer>` (lazy split preserves employers like "At Sea").
    const used = /^used\s*:\s*(.+)$/i.exec(stripped);
    if (used) {
      if (/[|\t]/.test(rawLine)) continue;
      const atMatch = /^(.+?)\s+at\s+(.+)$/i.exec(used[1]!.trim());
      if (!atMatch) continue;
      const skillName = atMatch[1]!.trim();
      const { value: employerName, badDate } = stripDates(atMatch[2]!);
      if (badDate) {
        skipped.push("Skipped a line with a date that could not be read.");
        continue;
      }
      if (!skillName || !employerName) continue;
      if (skillName.length > MAX_NAME_CHARS || employerName.length > MAX_NAME_CHARS) {
        skipped.push("Skipped a line whose name is too long.");
        continue;
      }
      const parsedTie = TieSchema.safeParse({ do: "tie", kind: "skill", name: skillName, to: { kind: "employer", name: employerName } });
      if (!parsedTie.success) continue;
      pendingExplicitTies.push({ line: lineNo, passage: trimmed, skill: skillName, tie: parsedTie.data });
      continue;
    }

    // Form 2: `Skills at <employer>: <skill>, ...`
    const skillsAt = /^skills\s+at\s+(.+?)\s*:\s*(.+)$/i.exec(stripped);
    if (skillsAt) {
      if (/[|\t]/.test(rawLine)) continue;
      const { value: employerName, badDate } = stripDates(skillsAt[1]!);
      if (badDate) {
        skipped.push("Skipped a line with a date that could not be read.");
        continue;
      }
      if (!employerName) continue;
      if (employerName.length > MAX_NAME_CHARS) {
        skipped.push("Skipped a line whose name is too long.");
        continue;
      }
      for (const part of skillsAt[2]!.split(",")) {
        const name = part.trim();
        if (!name) continue;
        if (name.length > MAX_NAME_CHARS) {
          skipped.push("Skipped a skill name that is too long.");
          continue;
        }
        const parsedTie = TieSchema.safeParse({ do: "tie", kind: "skill", name, to: { kind: "employer", name: employerName } });
        if (parsedTie.success) {
          pendingExplicitTies.push({ line: lineNo, passage: trimmed, skill: name, tie: parsedTie.data });
        }
      }
      continue;
    }

    // Form 3: `Skills: <skill>, ...` (always suggests the skills; adds ties under a matching heading).
    const skills = /^skills\s*:\s*(.+)$/i.exec(stripped);
    if (skills) {
      const validSkills: string[] = [];
      for (const part of skills[1]!.split(",")) {
        const name = part.trim();
        if (!name) continue;
        if (name.length > MAX_NAME_CHARS) {
          skipped.push("Skipped a skill name that is too long.");
          continue;
        }
        validSkills.push(name);
        items.push({ line: lineNo, to: lineNo, passage: trimmed, change: { do: "fact", kind: "skill", name } });
      }
      if (validSkills.length > 0 && !/[|\t]/.test(rawLine)) {
        pendingHeadingSkills.push({ line: lineNo, passage: trimmed, skills: validSkills });
      }
      continue;
    }

    const kv = /^([A-Za-z]+)\s*:\s*(.+)$/.exec(stripped);
    if (kv) {
      const kind = kindFromLabel(kv[1]!);
      if (kind) {
        const parsed = parseFactValue(kind, kv[2]!);
        if ("change" in parsed) {
          items.push({ line: lineNo, to: lineNo, passage: trimmed, change: parsed.change });
          if (parsed.change.do === "fact") {
            if (parsed.change.kind === "employer") addNoteEmployer(parsed.change.name);
            else if (parsed.change.kind === "role") {
              noteRoles.push({
                name: parsed.change.name,
                ...(parsed.change.employer ? { employer: parsed.change.employer } : {}),
                ...(parsed.change.from ? { from: parsed.change.from } : {}),
              });
              if (parsed.change.employer) addNoteEmployer(parsed.change.employer);
            }
          }
        } else {
          skipped.push(parsed.skip);
        }
      }
    }
  }

  // Pass B: validate explicit ties and resolve `Skills:` lines under reaching headings via `headingAbove` + `endsNamed`.
  const allEmployers: string[] = [...noteEmployers];
  const seenEmployerKeys = new Set<string>(noteEmployerKeys);
  const addKnownEmployer = (employer: string): void => {
    const key = careerNodeKey("employer", employer);
    if (!key || seenEmployerKeys.has(key)) return;
    seenEmployerKeys.add(key);
    allEmployers.push(employer);
  };
  for (const employer of opts.known?.employers ?? []) addKnownEmployer(employer);
  const allRoles: NoteKnownRole[] = [...noteRoles, ...(opts.known?.roles ?? [])];

  for (const entry of pendingExplicitTies) {
    if (!endsNamed(lines, entry.line, entry.line, entry.tie, allEmployers, { note: true })) continue;
    addKnownEmployer(entry.tie.to.name);
    items.push({ line: entry.line, to: entry.line, passage: entry.passage, change: { do: "fact", kind: "skill", name: entry.skill } });
    items.push({ line: entry.line, to: entry.line, passage: entry.passage, change: entry.tie });
  }
  const others = allEmployers;

  if (pendingHeadingSkills.length > 0) {
    const headingNames = [...new Set([...allEmployers, ...allRoles.map((role) => role.name)])];
    if (headingNames.length > 0) {
      for (const entry of pendingHeadingSkills) {
        const heading = headingAbove(lines, entry.line, headingNames, others);
        if (!heading) continue;
        if (/^(?:corrects|correction)\s*:/i.test(stripNotePrefix(heading.trim()))) continue;
        const to = headingTargetFor(lines, entry.line, entry.skills, allEmployers, allRoles, others);
        if (!to) continue;
        for (const skillName of entry.skills) {
          const parsedTie = TieSchema.safeParse({ do: "tie", kind: "skill", name: skillName, to });
          if (parsedTie.success && endsNamed(lines, entry.line, entry.line, parsedTie.data, others, { note: true })) {
            items.push({ line: entry.line, to: entry.line, passage: entry.passage, change: parsedTie.data });
          }
        }
      }
    }
  }

  // Keep body items in line order (facts before ties on the same line) before appending frontmatter corrections.
  items.sort((a, b) => a.line - b.line || (a.change.do === "tie" ? 1 : 0) - (b.change.do === "tie" ? 1 : 0));

  // Frontmatter `corrects:` anchors directly to the `corrects:` line itself,
  // and is kept beside any different body correction (only deduplicated if identical).
  const fmCorrects = fm.fields.get("corrects");
  if (fmCorrects) {
    const target = parseCorrectionTarget(fmCorrects.value);
    if (target && "kind" in target) {
      const targetKey = careerNodeKey(target.kind, target.name);
      const alreadyInBody = items.some(
        (item) => item.change.do === "evidence" && item.change.stance === "denies" && item.change.kind === target.kind && careerNodeKey(item.change.kind, item.change.name) === targetKey,
      );
      if (!alreadyInBody) {
        items.push({
          line: fmCorrects.line,
          to: fmCorrects.line,
          passage: fmCorrects.rawLine.trim(),
          change: { do: "evidence", kind: target.kind, name: target.name, stance: "denies" },
        });
      }
    } else if (target && "untypedName" in target) {
      const norm = careerNodeKey("skill", target.untypedName);
      const alreadyInBody = unresolvedCorrections.some((u) => careerNodeKey("skill", u.name) === norm);
      if (!alreadyInBody) {
        unresolvedCorrections.push({
          line: fmCorrects.line,
          to: fmCorrects.line,
          passage: fmCorrects.rawLine.trim(),
          name: target.untypedName,
        });
      }
    } else {
      skipped.push("Skipped a frontmatter correction that could not be read.");
    }
  }

  return { items, unresolvedCorrections, skipped };
}

const squeeze = (text: string): string => text.replace(/\s+/g, " ").trim();
const sameAs = (change: Change, passage: string): string =>
  JSON.stringify([
    change.do,
    change.kind,
    change.do === "tie"
      ? tieKey(change)
      : change.kind === "certification"
        ? certificateKey(change)
        : careerNodeKey(change.kind, change.name),
    change.do === "evidence" ? change.stance : null,
    squeeze(passage),
  ]);

/**
 * What a correction without a kind is about: a fact on file, a waiting suggestion or a fact in this batch
 * with that name. "Title at Employer" is also read as a title and its employer; an employer nobody gave
 * is unknown, so it does not rule a piece out. Null unless exactly one kind fits; it never falls back to a skill.
 */
function resolveUntypedCorrection(name: string, candidates: readonly Change[], facts: FactIdentities): { kind: CareerNodeKind; name: string } | null {
  const split = /^(.+?)\s+at\s+(.+)$/i.exec(name);
  const title = split?.[1]?.trim();
  const found = new Map<CareerNodeKind, string>();
  const look = (kind: CareerNodeKind, key: string, employer: string | null): void => {
    if (key === careerNodeKey(kind, name)) found.set(kind, name);
    else if (title && !found.has(kind) && SCOPED.has(kind) && key === careerNodeKey(kind, title)) {
      const said = careerNodeKey("employer", split![2]!.trim());
      if (!employer || employer === (facts.employerKeys.get(said) ?? said)) found.set(kind, title);
    }
  };
  for (const { row, identity } of facts.entries) if (!row.invalidated_at && row.kind !== "certification") look(row.kind, identity.key, identity.employer);
  for (const change of candidates) {
    if (change.do === "tie") continue;
    if (change.kind === "certification") {
      if (sameSuggestionIdentity({ do: "evidence", kind: change.kind, name, stance: "denies" }, change, facts)) found.set(change.kind, name);
    } else if (change.do === "fact" || !SCOPED.has(change.kind)) {
      // Evidence or a level for a role names no employer, so it does not say which role it is.
      const identity = suggestionIdentity(change, facts);
      look(change.kind, identity.key, identity.employer);
    }
  }
  if (found.size !== 1) return null;
  const [kind, meant] = [...found][0]!;
  return { kind, name: meant };
}

/**
 * Reads only the owner-ticked Markdown notes (by opaque ID from `listNotesFolder`),
 * checks every note first, and writes all valid notes + suggestions in ONE transaction.
 * Refuses mirrors upfront. Never writes to `folder` and never confirms anything.
 */
export function readTickedNotes(
  home: string,
  input: { folder: string; notes: readonly string[]; program?: string; refuse?: readonly string[] },
  opts: { now?: string } = {},
): ReadNotesOutcome {
  // Reject mirrors upfront before touching the filesystem.
  assertOwnTwin(home);

  const program = input.program?.trim() || DEFAULT_NOTES_PROGRAM;
  const walked = walkNotes(home, input.folder, { refuse: input.refuse });
  const byId = new Map(walked.map((note) => [note.id, note]));

  const selected: WalkedNote[] = [];
  const seenIds = new Set<string>();
  for (const id of input.notes) {
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const note = byId.get(id);
    if (note) selected.push(note);
  }

  // Phase 1: check every note before writing anything (all-or-nothing batch).
  const valid: Array<{ note: WalkedNote; hash: string }> = [];
  const skipped: SkippedNote[] = [];
  for (const note of selected) {
    if (!squeeze(note.text)) {
      skipped.push({ id: note.id, title: note.title, reason: "This note is empty." });
      continue;
    }
    const hash = createHash("sha256").update(note.text).digest("hex");
    valid.push({ note, hash });
  }

  // Check forgotten status for every valid note before writing anything (throws ForgottenError -> 409).
  if (valid.length > 0) {
    keptOut(home, "document", valid.map((v) => v.hash));
  }

  if (valid.length === 0) {
    return { program, read: [], skipped, suggested: 0, seen: 0 };
  }

  // Phase 2: write all valid notes, origins, and suggestions in ONE transaction.
  const now = opts.now ?? new Date().toISOString();
  return write(home, (db) => {
    const states = statesFor(db);
    const shows = edgesShown(db, "owner", undefined, states);
    const facts = factIdentities(db, shows);
    const isVisible = (nodeId: number): boolean => {
      const { state } = states({ nodeId });
      return state !== "held" && state !== "denied";
    };
    const employerRows = db
      .prepare("SELECT id, name FROM career_nodes WHERE kind = 'employer' AND invalidated_at IS NULL")
      .all() as Array<{ id: number; name: string }>;
    const visibleEmployerById = new Map<number, string>();
    for (const r of employerRows) {
      if (isVisible(Number(r.id))) visibleEmployerById.set(Number(r.id), r.name);
    }
    const visibleRoles = (
      db
        .prepare("SELECT id, name FROM career_nodes WHERE kind = 'role' AND invalidated_at IS NULL")
        .all() as Array<{ id: number; name: string }>
    ).filter((r) => isVisible(Number(r.id)));
    const visibleRoleIds = new Set(visibleRoles.map((r) => Number(r.id)));
    const roleEmployers = new Map<number, string[]>();
    if (visibleRoleIds.size && visibleEmployerById.size) {
      const edgeRows = db
        .prepare("SELECT id, from_id, to_id FROM career_edges WHERE relation = 'role_at' AND invalidated_at IS NULL")
        .all() as Array<{ id: number; from_id: number; to_id: number }>;
      for (const edge of edgeRows) {
        if (!shows(Number(edge.id))) continue;
        const roleId = Number(edge.from_id);
        if (!visibleRoleIds.has(roleId)) continue;
        const empName = visibleEmployerById.get(Number(edge.to_id));
        if (!empName) continue;
        let employers = roleEmployers.get(roleId);
        if (!employers) {
          employers = [];
          roleEmployers.set(roleId, employers);
        }
        if (!employers.includes(empName)) employers.push(empName);
      }
    }
    const known: NoteKnown = {
      employers: [...visibleEmployerById.values()],
      roles: visibleRoles.flatMap((r) => {
        const employers = roleEmployers.get(Number(r.id));
        return employers?.length ? employers.map((employer) => ({ name: r.name, employer })) : [{ name: r.name }];
      }),
    };

    const parsedValid = valid.map(({ note, hash }) => ({ note, hash, parsed: parseNote(note.text, { known }) }));
    const before = new Set(
      listSuggestions(db).flatMap((s) =>
        (s.sources ?? [{ passage: s.passage, change: s.change }]).map((source) => sameAs(source.change ?? s.change, source.passage)),
      ),
    );

    // What an untyped correction can be about, beside the facts on file.
    const candidates: Change[] = activeCertificates(db).map(({ name }) => ({ do: "fact", kind: "certification", name }));
    for (const s of listSuggestions(db, "waiting")) if (s.change.do !== "tie") candidates.push(s.change);
    for (const entry of parsedValid) {
      for (const item of entry.parsed.items) if (item.change.do !== "tie") candidates.push(item.change);
    }

    const prepared: Array<{
      note: WalkedNote;
      docLink: string;
      documentId: number;
      added: boolean;
      items: NoteItem[];
      suggested: number;
      seen: number;
    }> = [];

    for (const { note, hash, parsed } of parsedValid) {
      const docName = fileName(note.name);
      const inserted = db
        .prepare("INSERT INTO documents (name, hash, file, text, added_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (hash) DO NOTHING")
        .run(docName, hash, null, note.text, now);
      const row = db.prepare("SELECT id, name FROM documents WHERE hash = ?").get(hash) as { id: number; name: string };
      const documentId = row.id;
      checkPaperIn(db, Number(documentId), row.name, note.text, { now });
      const docLink = `sosia:document/${documentId}`;
      // Never overwrite an existing document's origin when re-reading an unchanged note.
      if (Number(inserted.changes) > 0 || !db.prepare("SELECT 1 FROM piece_origin WHERE piece = ?").get(docLink)) {
        noteProgram(db, docLink, program);
      }

      for (const reason of parsed.skipped) {
        skipped.push({ id: note.id, title: note.title, reason });
      }

      const items = [...parsed.items];
      for (const unresolved of parsed.unresolvedCorrections) {
        const meant = resolveUntypedCorrection(unresolved.name, candidates, facts);
        if (meant) {
          items.push({
            line: unresolved.line,
            to: unresolved.to,
            passage: unresolved.passage,
            change: { do: "evidence", ...meant, stance: "denies" },
          });
        } else {
          skipped.push({ id: note.id, title: note.title, reason: "Could not tell which piece a correction refers to." });
        }
      }

      prepared.push({ note, docLink, documentId, added: Number(inserted.changes) > 0, items, suggested: 0, seen: 0 });
    }

    // One suggestionBatch for the note batch (created after checkPaperIn so holds are current):
    // suggest facts first, then evidence/corrections, then ties.
    const batch = suggestionBatch(db);
    let totalSuggested = 0;
    let totalSeen = 0;
    for (const pass of ["fact", "evidence", "tie"] as const) {
      for (const entry of prepared) {
        for (const item of entry.items) {
          const matchesPass =
            pass === "fact"
              ? item.change.do === "fact"
              : pass === "tie"
                ? item.change.do === "tie"
                : item.change.do !== "fact" && item.change.do !== "tie";
          if (!matchesPass) continue;
          const print = sameAs(item.change, item.passage);
          if (before.has(print)) {
            entry.seen += 1;
            totalSeen += 1;
            continue;
          }
          const said = suggestIn(
            db,
            {
              source: `${entry.docLink}#line=${item.line}`,
              change: item.change,
              passage: item.passage,
              place: item.to > item.line ? `lines ${item.line}-${item.to}` : `line ${item.line}`,
              program,
            },
            { now, batch, ...(item.change.do === "tie" ? { note: true } : {}) },
          );
          if (said === "added") {
            before.add(print);
            entry.suggested += 1;
            totalSuggested += 1;
          } else if (said === "seen") {
            before.add(print);
            entry.seen += 1;
            totalSeen += 1;
          } else if (said === "refused" && item.change.do === "evidence") {
            skipped.push({ id: entry.note.id, title: entry.note.title, reason: "Could not match this correction to a piece on file or waiting." });
          }
        }
      }
    }

    const read: AddedNote[] = prepared.map(({ note, docLink, documentId, added, suggested, seen }) => ({
      id: note.id,
      title: note.title,
      link: docLink,
      documentId,
      added,
      suggested,
      seen,
    }));

    return { program, read, skipped, suggested: totalSuggested, seen: totalSeen };
  });
}
