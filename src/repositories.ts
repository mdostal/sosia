// Repositories land here too (so-23). The owner names a repository on this
// computer the way they name a folder for intake, and says once which
// author is them, by email. A sync reads the history with git log: the
// owner's commits and the names of the files they touched, never a file's
// contents. For each skill the files show, the newest commit that shows it
// becomes one suggestion, linked to it (sosia:commit/<hash>), that waits for
// the owner's yes.
//
// The refused folders from intake win, by real path: git is never run in a
// repository under one, and a file touched under one is not named. The
// lists live in repositories.json, so no repository's path or folder name is
// ever written to twin.db.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { getMeta, openTwin } from "./home.ts";
import { readIntake, realOrResolved, within } from "./intake.ts";
import { addCommit, MirrorError, suggest } from "./record.ts";

export const REPOSITORIES_FILE = "repositories.json";

export interface Repository {
  path: string;
  /** What the record calls it. The folder's own name is never used: it can say more than the owner meant. */
  label: string | null;
}
export interface RepositoryLists {
  repositories: Repository[];
  /** The authors the owner said are them, by email, in every repository. */
  me: string[];
}

export interface RepositoryReport {
  label: string;
  /** The owner's commits read. */
  read: number;
  /** Commits by anybody else: not taken. */
  others: number;
  /** Files touched under a refused folder: not named. */
  leftOut: number;
  suggestions: Array<{ skill: string; link: string; made: "added" | "seen" | "refused" }>;
}
export interface RepositorySyncReport {
  repositories: RepositoryReport[];
  /** Authors the owner has not said are them, most commits first, so the owner can say "that is me". */
  authors: Array<{ email: string; name: string; commits: number }>;
  /** Named repositories under a refused folder: git was not run in them. */
  refused: number;
  /** Named repositories that are not there. */
  missing: number;
  /** Repositories that could not be read, by their label only, and why. */
  failed: Array<{ label: string; why: string }>;
}

const UNNAMED = "a repository";
/** The newest commits a sync reads in one repository. The newest are the freshest proof. */
export const COMMITS_READ_AT_MOST = 20_000;
/** The most file names one commit's record keeps. */
export const FILES_KEPT_AT_MOST = 500;
const AUTHORS_SHOWN = 20;

/** What a file's name says its author worked in. A fixed table, on this computer: no model reads a commit. */
const SKILL_OF_EXTENSION: Readonly<Record<string, string>> = {
  ".ts": "TypeScript", ".tsx": "TypeScript", ".mts": "TypeScript", ".cts": "TypeScript",
  ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript",
  ".py": "Python", ".go": "Go", ".rs": "Rust", ".java": "Java", ".kt": "Kotlin", ".kts": "Kotlin",
  ".swift": "Swift", ".rb": "Ruby", ".php": "PHP", ".cs": "C#", ".fs": "F#", ".c": "C", ".h": "C",
  ".cpp": "C++", ".cc": "C++", ".cxx": "C++", ".hpp": "C++", ".m": "Objective-C", ".scala": "Scala",
  ".ex": "Elixir", ".exs": "Elixir", ".erl": "Erlang", ".hs": "Haskell", ".clj": "Clojure", ".dart": "Dart",
  ".lua": "Lua", ".pl": "Perl", ".r": "R", ".jl": "Julia", ".zig": "Zig", ".sql": "SQL",
  ".sh": "Shell scripting", ".bash": "Shell scripting", ".zsh": "Shell scripting", ".ps1": "PowerShell",
  ".css": "CSS", ".scss": "Sass", ".sass": "Sass", ".less": "Less", ".html": "HTML", ".vue": "Vue", ".svelte": "Svelte",
  ".tf": "Terraform", ".sol": "Solidity", ".graphql": "GraphQL", ".proto": "Protocol Buffers", ".ipynb": "Jupyter",
};
const SKILL_OF_NAME: Readonly<Record<string, string>> = { dockerfile: "Docker", makefile: "Make", "cmakelists.txt": "CMake" };

/** The skill a touched file shows, by its name alone; null when the name says none. */
export function skillOf(file: string): string | null {
  const base = path.posix.basename(file).toLowerCase();
  return SKILL_OF_NAME[base] ?? (base.startsWith("dockerfile.") ? "Docker" : null) ?? SKILL_OF_EXTENSION[path.posix.extname(base)] ?? null;
}

/** A folder as the lists keep it: whole, without a trailing separator. */
function wholePath(folder: string): string {
  const raw = folder.trim();
  if (!raw || !path.isAbsolute(raw)) throw new Error(`Give the repository's whole path, starting at ${path.parse(process.cwd()).root}`);
  return path.resolve(raw);
}
const emailOf = (email: string): string => {
  const said = email.trim().toLowerCase();
  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(said)) throw new Error(`Give the email the commits carry, like name@example.org; not ${email}`);
  return said;
};

/** Writes beside the file and moves it into place, readable by the owner only. */
function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(part, file);
}

/** The repositories and the owner's authors. Empty, and nothing written, until the owner names one. */
export function readRepositories(home: string): RepositoryLists {
  let raw: Partial<RepositoryLists> | null = null;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(home, REPOSITORIES_FILE), "utf8")) as Partial<RepositoryLists>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`${REPOSITORIES_FILE} cannot be read: ${(error as Error).message}`);
  }
  const repositories = Array.isArray(raw?.repositories)
    ? raw.repositories.filter((r): r is Repository => typeof r?.path === "string").map((r) => ({ path: r.path, label: typeof r.label === "string" && r.label.trim() ? r.label.trim() : null }))
    : [];
  const me = Array.isArray(raw?.me) ? raw.me.filter((e): e is string => typeof e === "string") : [];
  return { repositories, me };
}

function saveRepositories(home: string, lists: RepositoryLists): RepositoryLists {
  const seen = new Set<string>();
  const repositories: Repository[] = [];
  for (const repository of lists.repositories) {
    const whole = wholePath(repository.path);
    if (seen.has(whole)) continue;
    seen.add(whole);
    repositories.push({ path: whole, label: repository.label?.trim().slice(0, 100) || null });
  }
  const saved = { repositories, me: [...new Set(lists.me.map(emailOf))] };
  writeJson(path.join(home, REPOSITORIES_FILE), saved);
  return saved;
}

/** Names a repository to read. Naming it again changes its label. */
export function addRepository(home: string, folder: string, label: string | null = null): RepositoryLists {
  const whole = wholePath(folder);
  const lists = readRepositories(home);
  return saveRepositories(home, { ...lists, repositories: [...lists.repositories.filter((r) => r.path !== whole), { path: whole, label }] });
}

export function removeRepository(home: string, folder: string): RepositoryLists {
  const whole = wholePath(folder);
  const lists = readRepositories(home);
  return saveRepositories(home, { ...lists, repositories: lists.repositories.filter((r) => r.path !== whole) });
}

/** The owner says "that is me": commits with this author email are theirs, in every repository. */
export function sayMe(home: string, email: string): RepositoryLists {
  const lists = readRepositories(home);
  return saveRepositories(home, { ...lists, me: [...lists.me, emailOf(email)] });
}

/** Takes back "that is me". What was suggested stays as the owner decided it. */
export function notMe(home: string, email: string): RepositoryLists {
  const said = emailOf(email);
  const lists = readRepositories(home);
  return saveRepositories(home, { ...lists, me: lists.me.filter((e) => e !== said) });
}

export class GitError extends Error {}

/**
 * Runs git in one repository, to read and nothing else: no hooks, no file
 * system monitor, no signatures checked, no pager, no replaced objects, no
 * prompt and no lock taken, and never through a shell.
 */
function runGit(git: string, cwd: string, args: string[]): string {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1", GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" };
  try {
    return execFileSync(
      git,
      ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "log.showSignature=false", "-c", "core.pager=cat", "--no-pager", "-C", cwd, ...args],
      { env, encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 },
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new GitError("git is not on this computer, so no repository can be read.");
    throw new GitError("This folder is not a repository git can read.");
  }
}

interface Commit {
  hash: string;
  email: string;
  name: string;
  date: string;
  message: string;
  files: string[];
}

/** git log -z with a record separator before each commit, its fields apart, then the file names NUL-separated. */
const FORMAT = "%x1e%H%x1f%ae%x1f%an%x1f%aI%x1f%B%x1f";
function parseLog(out: string): Commit[] {
  const commits: Commit[] = [];
  for (const part of out.split("\x1e")) {
    if (!part) continue;
    const fields = part.split("\x1f");
    if (fields.length < 6) continue;
    const [hash, email, name, date, message] = fields as [string, string, string, string, string];
    const files = fields.slice(5).join("\x1f").split("\0").map((file, i) => (i === 0 ? file.replace(/^\n+/, "") : file)).filter(Boolean);
    commits.push({ hash: hash.trim().toLowerCase(), email: email.trim().toLowerCase(), name: name.trim(), date: date.trim(), message: message.trim(), files });
  }
  return commits;
}

/**
 * A commit's record, word for word as it is kept: its hash, the label, its
 * date, its message, and the files it touched, grouped by the skill each
 * shows so the files of one skill are one passage. Returns the passage of
 * each skill too.
 */
function recordOf(commit: Commit, label: string, files: string[]): { text: string; passages: Map<string, string> } {
  const bySkill = new Map<string, string[]>();
  const other: string[] = [];
  for (const file of files) {
    const skill = skillOf(file);
    if (skill) bySkill.set(skill, [...(bySkill.get(skill) ?? []), file]);
    else other.push(file);
  }
  const skills = [...bySkill.keys()].sort();
  const passages = new Map(skills.map((skill) => [skill, bySkill.get(skill)!.sort().join("\n")]));
  const listed = [...skills.flatMap((skill) => bySkill.get(skill)!), ...other.sort()];
  const text = [`Commit ${commit.hash}`, `In ${label}`, commit.date, "", commit.message || "(no message)", "", "Files it touched:", ...listed].join("\n");
  return { text, passages };
}

/**
 * Reads every named repository and suggests what the owner's newest commits
 * show, then says what it did. A repository that cannot be read fails alone.
 * Throws MirrorError on a mirror, before git runs.
 */
export function syncRepositories(home: string, opts: { now?: string; git?: string } = {}): RepositorySyncReport {
  const db = openTwin(home);
  try {
    if (getMeta(db, "mode") !== "own") throw new MirrorError();
  } finally {
    db.close();
  }
  const git = opts.git ?? "git";
  const now = opts.now ?? new Date().toISOString();
  const lists = readRepositories(home);
  const me = new Set(lists.me);
  const refused = readIntake(home).refuse.map(realOrResolved);
  const isRefused = (real: string) => refused.some((r) => within(real, r));
  const report: RepositorySyncReport = { repositories: [], authors: [], refused: 0, missing: 0, failed: [] };
  const authors = new Map<string, { email: string; name: string; commits: number }>();

  for (const repository of lists.repositories) {
    const label = repository.label ?? UNNAMED;
    let real: string;
    try {
      real = fs.realpathSync(repository.path);
      if (!fs.statSync(real).isDirectory()) throw new Error("not a folder");
    } catch {
      report.missing += 1;
      continue;
    }
    if (isRefused(real)) {
      report.refused += 1;
      continue;
    }
    let commits: Commit[];
    let top: string;
    try {
      // Where git keeps the history can sit somewhere else (a worktree, a .git file): that is refused the same way.
      const [shown, gitDir, common] = runGit(git, real, ["rev-parse", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"]).split("\n").map((line) => line.trim());
      top = realOrResolved(shown!);
      if ([top, realOrResolved(gitDir!), realOrResolved(path.resolve(real, common!))].some(isRefused)) {
        report.refused += 1;
        continue;
      }
      commits = parseLog(runGit(git, real, ["log", "--no-merges", "--no-renames", "--no-color", "--no-mailmap", "-z", "--name-only", `--max-count=${COMMITS_READ_AT_MOST}`, `--format=${FORMAT}`, "--", "."]));
    } catch (error) {
      if (error instanceof GitError) {
        report.failed.push({ label, why: error.message });
        continue;
      }
      throw error;
    }

    const done: RepositoryReport = { label, read: 0, others: 0, leftOut: 0, suggestions: [] };
    const shownBy = new Map<string, Commit>();
    const keptFiles = new Map<string, string[]>();
    for (const commit of commits) {
      if (!me.has(commit.email)) {
        done.others += 1;
        const known = authors.get(commit.email) ?? { email: commit.email, name: commit.name, commits: 0 };
        known.commits += 1;
        authors.set(commit.email, known);
        continue;
      }
      done.read += 1;
      const files = commit.files.filter((file) => {
        const left = isRefused(realOrResolved(path.join(top, file)));
        if (left) done.leftOut += 1;
        return !left;
      });
      keptFiles.set(commit.hash, files.slice(0, FILES_KEPT_AT_MOST));
      // Newest first: the first commit that shows a skill is the one it is suggested from.
      for (const file of keptFiles.get(commit.hash)!) {
        const skill = skillOf(file);
        if (skill && !shownBy.has(skill)) shownBy.set(skill, commit);
      }
    }

    const byCommit = new Map<Commit, string[]>();
    for (const [skill, commit] of shownBy) byCommit.set(commit, [...(byCommit.get(commit) ?? []), skill]);
    for (const [commit, skills] of byCommit) {
      const { text, passages } = recordOf(commit, label, keptFiles.get(commit.hash)!);
      const { link } = addCommit(home, { hash: commit.hash, text, name: `Commit ${commit.hash.slice(0, 7)} in ${label}` }, { now });
      for (const skill of skills.sort()) {
        const made = suggest(home, { source: link, change: { do: "evidence", kind: "skill", name: skill, stance: "affirms" }, passage: passages.get(skill)!, place: `commit ${commit.hash.slice(0, 7)}` }, { now });
        done.suggestions.push({ skill, link, made });
      }
    }
    report.repositories.push(done);
  }
  report.authors = [...authors.values()].sort((a, b) => b.commits - a.commits || (a.email < b.email ? -1 : 1)).slice(0, AUTHORS_SHOWN);
  return report;
}
