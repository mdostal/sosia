// Repositories land here too (story so-23): the owner's commits in a
// repository they named become suggestions that wait for their yes. Made-up
// twins, repositories and people only; every test makes its own in a
// temporary folder, with git itself.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { refuseFolder } from "../intake.ts";
import { accept, listSuggestions, refuse } from "../record.ts";
import { addRepository, notMe, readRepositories, REPOSITORIES_FILE, removeRepository, sayMe, skillOf, syncRepositories } from "../repositories.ts";
import { open } from "../twin.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-repositories-"));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const NOW = "2026-07-01T10:00:00.000Z";
const OWNER = "wren.okafor@example.org";
const OTHER = "pell.marsh@example.org";

function twin(mode: "own" | "mirror" = "own"): string {
  const home = path.join(root, `twin-${mode}`);
  makeDemo({ home, mode });
  return home;
}
function read<T>(home: string, work: (db: ReturnType<typeof openTwin>) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}
/** Every byte of the twin's database files, to look for a word in. */
const twinBytes = (home: string): string =>
  fs
    .readdirSync(home)
    .filter((name) => name.startsWith("twin.db"))
    .map((name) => fs.readFileSync(path.join(home, name)).toString("latin1"))
    .join("\n");

/** git with nobody's own settings: the tests' repositories are made up. */
const GIT_ENV = { PATH: process.env.PATH ?? "", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", LC_ALL: "C" };
let tick = 0;
function git(dir: string, args: string[], env: Record<string, string> = {}): string {
  return execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], { cwd: dir, env: { ...GIT_ENV, HOME: root, ...env }, encoding: "utf8" });
}
function repository(name: string): string {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q"]);
  return dir;
}
/** One commit by this author touching these files; the files get these contents. Each commit is a minute after the last. */
function commit(dir: string, email: string, files: Record<string, string>, message: string): string {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  git(dir, ["add", "-A"]);
  tick += 1;
  const date = new Date(Date.UTC(2026, 0, 1, 9, tick)).toISOString();
  git(dir, ["-c", `user.email=${email}`, "-c", `user.name=${email.split("@")[0]}`, "commit", "-q", "-m", message], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  return git(dir, ["rev-parse", "HEAD"]).trim();
}
const fromCommits = (home: string) => read(home, (db) => listSuggestions(db).filter((s) => s.source.startsWith("sosia:commit/")));
const facts = (home: string) => read(home, (db) => db.prepare("SELECT count(*) AS n, group_concat(fluency_tier) AS tiers FROM career_nodes").get());

describe("the lists", () => {
  it("keeps repositories and the owner's authors in repositories.json, never in twin.db", () => {
    const home = twin();
    const repo = repository("quarry-ledger");
    addRepository(home, repo, "the ledger");
    sayMe(home, "Wren.Okafor@Example.org");
    expect(readRepositories(home)).toEqual({ repositories: [{ path: repo, label: "the ledger" }], me: [OWNER] });
    expect(fs.existsSync(path.join(home, REPOSITORIES_FILE))).toBe(true);
    notMe(home, OWNER);
    removeRepository(home, repo);
    expect(readRepositories(home)).toEqual({ repositories: [], me: [] });
    expect(() => addRepository(home, "relative/folder")).toThrow(/whole path/);
    expect(() => sayMe(home, "not an email")).toThrow(/email/);
  });

  it("tells a skill by a file's name alone", () => {
    expect(skillOf("src/a.ts")).toBe("TypeScript");
    expect(skillOf("deploy/Dockerfile")).toBe("Docker");
    expect(skillOf("notes.txt")).toBeNull();
  });
});

describe("a sync", () => {
  it("suggests each skill once, from the owner's newest commit that shows it, and changes no fact", () => {
    const home = twin();
    const repo = repository("quarry-ledger");
    commit(repo, OWNER, { "src/old.ts": "x" }, "Start the ledger");
    const newest = commit(repo, OWNER, { "src/tally.ts": "x", "src/tally.test.ts": "x", "tools/fetch.py": "x" }, "Tally the ledger by week");
    addRepository(home, repo, "the ledger");
    sayMe(home, OWNER);
    const before = facts(home);

    const report = syncRepositories(home, { now: NOW });

    expect(report.repositories).toEqual([{ label: "the ledger", read: 2, others: 0, leftOut: 0, suggestions: expect.any(Array) }]);
    const waiting = fromCommits(home);
    expect(waiting.map((s) => [s.change, s.source, s.passage, s.state])).toEqual([
      [{ do: "evidence", kind: "skill", name: "Python", stance: "affirms" }, `sosia:commit/${newest}`, "tools/fetch.py", "waiting"],
      [{ do: "evidence", kind: "skill", name: "TypeScript", stance: "affirms" }, `sosia:commit/${newest}`, "src/tally.test.ts\nsrc/tally.ts", "waiting"],
    ]);
    expect(facts(home)).toEqual(before);
  });

  it("on the owner's yes, gives the skill evidence of kind repo whose link opens the commit", () => {
    const home = twin();
    const repo = repository("quarry-ledger");
    const hash = commit(repo, OWNER, { "src/tally.ts": "x" }, "Tally the ledger by week");
    addRepository(home, repo);
    sayMe(home, OWNER);
    syncRepositories(home, { now: NOW });
    const [suggestion] = fromCommits(home);

    accept(home, [suggestion!.id], { now: NOW });

    const link = `sosia:commit/${hash}`;
    const evidence = read(home, (db) => db.prepare("SELECT source_kind FROM career_evidence WHERE source = ?").all(link));
    expect(evidence).toEqual([{ source_kind: "repo" }]);
    const opened = read(home, (db) => open(db, link)) as { kind: string; lines: Array<{ link: string; text: string }>; lineCount: number };
    expect(opened.kind).toBe("commit");
    const texts = read(home, (db) => Array.from({ length: opened.lineCount }, (_, n) => (open(db, `${link}#line=${n + 1}`) as { lines: Array<{ here: boolean; text: string }> }).lines.find((line) => line.here)!.text));
    expect(texts).toContain(`Commit ${hash}`);
    expect(texts).toContain("In a repository");
    expect(texts).toContain("Tally the ledger by week");
    expect(texts).toContain("src/tally.ts");
    expect(opened.lines[0]!.link).toBe(`${link}#line=1`);
    expect(read(home, (db) => open(db, `sosia:commit/${"0".repeat(40)}`))).toBeNull();
  });

  it("takes nothing from somebody else, and names them so the owner can say that is me", () => {
    const home = twin();
    const repo = repository("quarry-ledger");
    commit(repo, OTHER, { "src/theirs.go": "x" }, "Their change");
    commit(repo, OTHER, { "src/theirs2.go": "x" }, "Their other change");
    addRepository(home, repo);

    const report = syncRepositories(home, { now: NOW });

    expect(report.repositories[0]).toMatchObject({ read: 0, others: 2, suggestions: [] });
    expect(report.authors).toEqual([{ email: OTHER, name: "pell.marsh", commits: 2 }]);
    expect(fromCommits(home)).toEqual([]);
    expect(twinBytes(home)).not.toContain("Their change");
  });

  it("reads an author once the owner says that is me, and nothing more once they take it back", () => {
    const home = twin();
    const repo = repository("quarry-ledger");
    commit(repo, OWNER, { "src/a.rs": "x" }, "First");
    addRepository(home, repo);
    expect(syncRepositories(home, { now: NOW }).repositories[0]!.read).toBe(0);

    sayMe(home, OWNER);
    expect(syncRepositories(home, { now: NOW }).repositories[0]!.read).toBe(1);
    expect(fromCommits(home).map((s) => s.change.name)).toEqual(["Rust"]);

    notMe(home, OWNER);
    commit(repo, OWNER, { "src/b.swift": "x" }, "Second");
    expect(syncRepositories(home, { now: NOW }).repositories[0]!.read).toBe(0);
    expect(fromCommits(home).map((s) => s.change.name)).toEqual(["Rust"]);
  });

  it("adds nothing the second time, and a no stays a no", () => {
    const home = twin();
    const repo = repository("quarry-ledger");
    commit(repo, OWNER, { "src/a.ts": "x", "b.py": "x" }, "Both");
    addRepository(home, repo);
    sayMe(home, OWNER);
    syncRepositories(home, { now: NOW });
    const first = fromCommits(home);
    const documents = read(home, (db) => db.prepare("SELECT count(*) AS n FROM documents").get());
    refuse(home, [first[0]!.id], { now: NOW });

    const again = syncRepositories(home, { now: NOW });

    expect(again.repositories[0]!.suggestions.map((s) => s.made)).toEqual(["seen", "seen"]);
    expect(fromCommits(home).map((s) => [s.id, s.state])).toEqual([
      [first[0]!.id, "no"],
      [first[1]!.id, "waiting"],
    ]);
    expect(read(home, (db) => db.prepare("SELECT count(*) AS n FROM documents").get())).toEqual(documents);
  });

  it("says why one repository cannot be read and reads the others", () => {
    const home = twin();
    const notRepo = path.join(root, "plain-folder");
    fs.mkdirSync(notRepo);
    const repo = repository("quarry-ledger");
    commit(repo, OWNER, { "src/a.ts": "x" }, "One");
    addRepository(home, notRepo, "the plain one");
    addRepository(home, repo, "the ledger");
    addRepository(home, path.join(root, "gone"), "the gone one");
    sayMe(home, OWNER);

    const report = syncRepositories(home, { now: NOW });

    expect(report.failed).toEqual([{ label: "the plain one", why: "This folder is not a repository git can read." }]);
    expect(report.missing).toBe(1);
    expect(report.repositories.map((r) => [r.label, r.read])).toEqual([["the ledger", 1]]);

    const withoutGit = syncRepositories(home, { now: NOW, git: path.join(root, "no-git-here") });
    expect(withoutGit.failed.map((f) => f.why)).toEqual(["git is not on this computer, so no repository can be read.", "git is not on this computer, so no repository can be read."]);
  });

  it("keeps neither the repository's path nor its folder's name nor any file's contents in twin.db", () => {
    const home = twin();
    const repo = repository("quarry-ledger-xq7");
    commit(repo, OWNER, { "src/a.ts": "const CONTENTMARKER7 = 1;" }, "One");
    addRepository(home, repo);
    sayMe(home, OWNER);
    syncRepositories(home, { now: NOW });

    const bytes = twinBytes(home);
    expect(fromCommits(home)).toHaveLength(1);
    expect(bytes).not.toContain("quarry-ledger-xq7");
    expect(bytes).not.toContain(root);
    expect(bytes).not.toContain("CONTENTMARKER7");
    expect(bytes).not.toContain(OWNER);
  });
});

describe("the refuse list wins", () => {
  /** A git that writes down every time it is run, then runs git. */
  function watchedGit(): { git: string; runs: () => string } {
    const log = path.join(root, "git-runs.log");
    const git = path.join(root, "watched-git");
    fs.writeFileSync(git, `#!/bin/sh\necho run >> '${log}'\nexec git "$@"\n`, { mode: 0o755 });
    return { git, runs: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "") };
  }

  it("never runs git in a repository under a refused folder, named directly or through a link", () => {
    const home = twin();
    const refused = path.join(root, "private");
    const repo = repository("private/diary-repo");
    commit(repo, OWNER, { "src/PRIVATEMARKER.ts": "x" }, "PRIVATEMESSAGE");
    const link = path.join(root, "innocent-link");
    fs.symlinkSync(repo, link);
    refuseFolder(home, refused);
    addRepository(home, repo);
    addRepository(home, link);
    sayMe(home, OWNER);
    const { git, runs } = watchedGit();

    const report = syncRepositories(home, { now: NOW, git });

    expect(report.refused).toBe(2);
    expect(report.repositories).toEqual([]);
    expect(runs()).toBe("");
    const bytes = twinBytes(home);
    expect(bytes).not.toContain("PRIVATEMARKER");
    expect(bytes).not.toContain("PRIVATEMESSAGE");
  });

  it("names no file under a refused folder inside a repository, and a commit that touched only those suggests nothing", () => {
    const home = twin();
    const repo = repository("quarry-ledger");
    const kept = commit(repo, OWNER, { "src/a.ts": "x", "secret/HIDDENMARKER.py": "x" }, "Mixed");
    commit(repo, OWNER, { "secret/ONLYHIDDEN.go": "x" }, "Only hidden");
    refuseFolder(home, path.join(repo, "secret"));
    addRepository(home, repo);
    sayMe(home, OWNER);

    const report = syncRepositories(home, { now: NOW });

    expect(report.repositories[0]).toMatchObject({ read: 2, leftOut: 2 });
    expect(fromCommits(home).map((s) => [s.change.name, s.source])).toEqual([["TypeScript", `sosia:commit/${kept}`]]);
    const bytes = twinBytes(home);
    expect(bytes).not.toContain("HIDDENMARKER");
    expect(bytes).not.toContain("ONLYHIDDEN");
  });
});

describe("a mirror", () => {
  it("refuses, writes nothing and never runs git", () => {
    const home = twin("mirror");
    const repo = repository("quarry-ledger");
    commit(repo, OWNER, { "src/a.ts": "x" }, "One");
    addRepository(home, repo);
    sayMe(home, OWNER);
    const before = twinBytes(home);
    const log = path.join(root, "git-runs.log");
    const git = path.join(root, "watched-git");
    fs.writeFileSync(git, `#!/bin/sh\necho run >> '${log}'\nexec git "$@"\n`, { mode: 0o755 });

    expect(() => syncRepositories(home, { now: NOW, git })).toThrow(/mirror/);
    expect(fs.existsSync(log)).toBe(false);
    expect(twinBytes(home)).toBe(before);
  });
});

describe("sosia repo", () => {
  it("names a repository and the owner's author, and syncs from the command line", () => {
    const home = twin();
    const repo = repository("quarry-ledger");
    commit(repo, OWNER, { "src/a.ts": "x" }, "One");
    const cli = (...args: string[]) =>
      JSON.parse(execFileSync(process.execPath, [path.resolve(import.meta.dirname, "..", "cli.ts"), ...args, "--home", home], { encoding: "utf8", env: { ...process.env, SOSIA_HOME: path.join(root, "not-this-one") } })) as Record<string, unknown>;
    expect(cli("repo", "add", repo, "--label", "the ledger")).toEqual({ repositories: [{ path: repo, label: "the ledger" }], me: [] });
    expect(cli("repo", "sync")).toMatchObject({ authors: [{ email: OWNER, commits: 1 }] });
    expect(cli("repo", "me", OWNER)).toMatchObject({ me: [OWNER] });
    expect(cli("repo", "sync")).toMatchObject({ repositories: [{ label: "the ledger", read: 1, suggestions: [{ skill: "TypeScript", made: "added" }] }] });
    expect(cli("repo", "not-me", OWNER)).toMatchObject({ me: [] });
    expect(cli("repo", "remove", repo)).toEqual({ repositories: [], me: [] });
  }, 60_000);
});
