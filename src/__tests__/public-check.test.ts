// Every planted value here is made up, and each is built from pieces so that
// this file itself passes scripts/check-public.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkLicences, listedInGoingPublic, readPrivateWords, scanDiff, scanText } from "../../scripts/public-check.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CHECK = path.join(ROOT, "scripts/check-public");
const LICENCES = path.join(ROOT, "scripts/check-licences");

const planted = {
  home: "/ho" + "me/ada/notes/kiln.txt",
  mac: "/Us" + "ers/ada/Desktop",
  windows: "C:\\" + "Users\\ada\\Documents",
  lanName: "kiln-box" + ".local",
  tailnet: "kiln-box.tail0" + ".ts.net",
  privateIp: "192.168" + ".4.20",
  sshTarget: "ada" + "@kilnbox",
  privateKey: "-----BEGIN " + "OPENSSH PRIVATE KEY-----",
  githubToken: "gh" + "p_" + "A1b2C3d4".repeat(4) + "E5f6",
  anthropicKey: "sk-" + "ant-api03-" + "Zx9Yw8Vu7".repeat(4),
  awsKey: "AK" + "IA" + "ABCDEFGH23456789",
  email: "ada.lovelace" + "@kilnworks.co",
};

const rulesOf = (text: string, words: string[] = []) => scanText("notes.md", text, { privateWords: words }).map((hit) => hit.rule);

describe("looking through one file", () => {
  it("finds a home folder, on Linux, macOS and Windows", () => {
    expect(rulesOf(`see ${planted.home}`)).toEqual(["home-path"]);
    expect(rulesOf(`open ${planted.mac}`)).toEqual(["home-path"]);
    expect(rulesOf(`dir ${planted.windows}`)).toEqual(["home-path"]);
  });

  it("lets a placeholder home folder through", () => {
    expect(rulesOf("export SOSIA_HOME=/ho" + "me/you/twin")).toEqual([]);
    expect(rulesOf("~/twin and $HOME/twin")).toEqual([]);
  });

  it("finds private network host names and addresses", () => {
    expect(rulesOf(`ssh ${planted.lanName}`)).toEqual(["private-host"]);
    expect(rulesOf(`http://${planted.tailnet}:8477/`)).toEqual(["private-host"]);
    expect(rulesOf(`connect to ${planted.privateIp}`)).toEqual(["private-host"]);
    expect(rulesOf(`ssh ${planted.sshTarget}`)).toEqual(["private-host"]);
  });

  it("leaves public names, file names and placeholders alone", () => {
    expect(rulesOf("https://registry.npmjs.org/zod and settings.local.json and localhost:3000")).toEqual([]);
    expect(rulesOf("never placeholder authors (`x@x`, `t@t`); import @types/node")).toEqual([]);
    expect(rulesOf("sam@example.com writes to noreply@anthropic.com")).toEqual([]);
  });

  it("finds a private key and the shapes of API keys", () => {
    expect(rulesOf(planted.privateKey)).toEqual(["private-key"]);
    expect(rulesOf(`token: ${planted.githubToken}`)).toEqual(["api-key"]);
    expect(rulesOf(`ANTHROPIC_API_KEY=${planted.anthropicKey}`)).toEqual(["api-key"]);
    expect(rulesOf(planted.awsKey)).toEqual(["api-key"]);
  });

  it("finds a real-looking email address", () => {
    expect(rulesOf(`mail ${planted.email}`)).toEqual(["email"]);
  });

  it("lets the address in a commit trailer through, as public as the author's, but nothing else on that line", () => {
    const trailer = `Co-authored-by: A Bot <${planted.email}>`;
    expect(scanText("(commit message)", trailer, { privateWords: [], commitMessage: true })).toEqual([]);
    expect(scanText("notes.md", trailer, { privateWords: [] }).map((hit) => hit.rule)).toEqual(["email"]);
    expect(scanText("(commit message)", `Co-authored-by: ${planted.home}`, { privateWords: [], commitMessage: true }).map((hit) => hit.rule)).toEqual(["home-path"]);
  });

  it("finds private words from the owner's own list, whatever their case", () => {
    expect(rulesOf("Worked with BARTHOLOMEW on the kiln", ["Bartholomew"])).toEqual(["private-word"]);
    expect(rulesOf("Bartholomewson is someone else", ["Bartholomew"])).toEqual([]);
    expect(rulesOf("Copyright (c) 2026 Bartholomew Kiln", ["Bartholomew"])).toEqual([]);
  });

  it("names the line, never the value", () => {
    const hits = scanText("docs/a.md", `one\ntwo\nkey ${planted.githubToken}\n`, { privateWords: [] });
    expect(hits).toEqual([{ file: "docs/a.md", line: 3, rule: "api-key" }]);
    expect(JSON.stringify(hits)).not.toContain(planted.githubToken);
  });
});

describe("the owner's private words", () => {
  it("come from the file SOSIA_PRIVATE_WORDS names, one per line, and never from the repo", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-words-"));
    const file = path.join(dir, "words.txt");
    fs.writeFileSync(file, "# names that must not be public\nBartholomew\n\n  Kilnworks  \n");
    expect(readPrivateWords({ SOSIA_PRIVATE_WORDS: file })).toEqual(["Bartholomew", "Kilnworks"]);
    expect(readPrivateWords({})).toEqual([]);
    expect(() => readPrivateWords({ SOSIA_PRIVATE_WORDS: path.join(dir, "missing.txt") })).toThrow(/SOSIA_PRIVATE_WORDS/);
    fs.rmSync(dir, { recursive: true });
  });
});

describe("looking through the history", () => {
  it("finds what a commit added, by commit, file and line", () => {
    const log = [
      "\0commit 1111111111111111111111111111111111111111",
      "diff --git a/notes.md b/notes.md",
      "--- a/notes.md",
      "+++ b/notes.md",
      "@@ -4,0 +5,2 @@",
      "+fine",
      `+see ${planted.home}`,
      "\0commit 2222222222222222222222222222222222222222",
      "diff --git a/notes.md b/notes.md",
      "--- a/notes.md",
      "+++ b/notes.md",
      "@@ -6 +5,0 @@",
      `-see ${planted.home}`,
    ].join("\n");
    expect(scanDiff(log, { privateWords: [] })).toEqual([{ commit: "1111111111111111111111111111111111111111", file: "notes.md", line: 6, rule: "home-path" }]);
  });

  it("reads the owner's list in docs/going-public.md by commit, file and rule", () => {
    const md = "| commit | file | rule |\n|---|---|---|\n| `1111111` | `notes.md` | home-path |\n";
    const listed = listedInGoingPublic(md);
    expect(listed({ commit: "1111111111111111111111111111111111111111", file: "notes.md", line: 6, rule: "home-path" })).toBe(true);
    expect(listed({ commit: "1111111111111111111111111111111111111111", file: "notes.md", line: 6, rule: "api-key" })).toBe(false);
    expect(listed({ commit: "3333333333333333333333333333333333333333", file: "notes.md", line: 6, rule: "home-path" })).toBe(false);
  });
});

describe("licences of the dependencies", () => {
  const lock = (packages: Record<string, { license?: string; dev?: boolean; devOptional?: boolean }>) => ({ packages: { "": {}, ...Object.fromEntries(Object.entries(packages).map(([name, p]) => [`node_modules/${name}`, p])) } });

  it("lets MIT, ISC, BSD and Apache-2.0 ship", () => {
    expect(checkLicences(lock({ a: { license: "MIT" }, b: { license: "ISC" }, c: { license: "BSD-3-Clause" }, d: { license: "Apache-2.0" }, e: { license: "(MIT OR GPL-3.0)" } }))).toEqual([]);
  });

  it("names a shipped dependency with any other licence, or none", () => {
    expect(checkLicences(lock({ ok: { license: "MIT" }, copyleft: { license: "GPL-3.0" }, mozilla: { license: "MPL-2.0" }, unknown: {}, both: { license: "MIT AND GPL-2.0" } }))).toEqual([
      "copyleft: GPL-3.0 ships with the app",
      "mozilla: MPL-2.0 ships with the app",
      "unknown: no licence ships with the app",
      "both: MIT AND GPL-2.0 ships with the app",
    ]);
  });

  it("lets a development-only tool also be MPL-2.0, and nothing else", () => {
    expect(checkLicences(lock({ lightningcss: { license: "MPL-2.0", dev: true }, "axe-core": { license: "MPL-2.0", dev: true } }))).toEqual([]);
    expect(checkLicences(lock({ tool: { license: "GPL-3.0", dev: true } }))).toEqual(["tool: GPL-3.0 is used in development"]);
  });

  it("lets a font from Fontsource also be OFL-1.1, and nothing else", () => {
    expect(checkLicences(lock({ "@fontsource/alegreya": { license: "OFL-1.1" }, "@fontsource/alegreya-sans": { license: "OFL-1.1" } }))).toEqual([]);
    expect(
      checkLicences(lock({ "@fontsource/made-up": { license: "GPL-3.0" }, "made-up-font": { license: "OFL-1.1" }, "@fontsourcery/look-alike": { license: "OFL-1.1" } })),
    ).toEqual([
      "@fontsource/made-up: GPL-3.0 ships with the app",
      "made-up-font: OFL-1.1 ships with the app",
      "@fontsourcery/look-alike: OFL-1.1 ships with the app",
    ]);
  });

  it("passes on this repo's own lock file", () => {
    const run = spawnSync(process.execPath, [LICENCES], { cwd: ROOT, encoding: "utf8" });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
  });
});

describe("scripts/check-public on a repo", () => {
  let repo: string;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "Made Up", GIT_AUTHOR_EMAIL: "made.up@example.com", GIT_COMMITTER_NAME: "Made Up", GIT_COMMITTER_EMAIL: "made.up@example.com" } }).trim();
  const check = (...args: string[]) => spawnSync(process.execPath, [CHECK, ...args], { cwd: repo, encoding: "utf8", env: { ...process.env, SOSIA_PRIVATE_WORDS: "" } });
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  };

  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-public-"));
    git("init", "--quiet", "--initial-branch=dev");
    write("README.md", "# A made-up project\n");
    git("add", ".");
    git("commit", "--quiet", "-m", "first");
  });
  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  it("passes a clean repo", () => {
    const run = check();
    expect(run.status).toBe(0);
    expect(run.stdout).toMatch(/check-public OK/);
  });

  it("fails on each kind of leak, naming the file and the line but not the value", () => {
    write("docs/notes.md", `ok\n${planted.home}\n`);
    write("src/host.ts", `const at = "${planted.lanName}";\n`);
    write("keys/id", `${planted.privateKey}\n`);
    write("src/env.ts", `\n\nexport const key = "${planted.anthropicKey}";\n`);
    git("add", ".");
    write("new-untracked.md", `${planted.privateIp}\n`);
    const run = check();
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("docs/notes.md:2: home-path");
    expect(run.stdout).toContain("src/host.ts:1: private-host");
    expect(run.stdout).toContain("keys/id:1: private-key");
    expect(run.stdout).toContain("src/env.ts:3: api-key");
    expect(run.stdout).toContain("new-untracked.md:1: private-host");
    for (const value of [planted.home, planted.lanName, planted.anthropicKey, planted.privateIp]) expect(run.stdout + run.stderr).not.toContain(value);
  });

  it("reads private words from SOSIA_PRIVATE_WORDS, outside the repo", () => {
    write("notes.md", "Bartholomew was here\n");
    const words = path.join(os.tmpdir(), `sosia-words-${process.pid}.txt`);
    fs.writeFileSync(words, "bartholomew\n");
    const run = spawnSync(process.execPath, [CHECK], { cwd: repo, encoding: "utf8", env: { ...process.env, SOSIA_PRIVATE_WORDS: words } });
    fs.rmSync(words);
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("notes.md:1: private-word");
    expect(run.stdout).not.toMatch(/bartholomew/i);
  });

  it("with --history, fails on a leak that was removed again, until the owner's list names it", () => {
    write("notes.md", `${planted.githubToken}\n`);
    git("add", ".");
    git("commit", "--quiet", "-m", "oops");
    const leaked = git("rev-parse", "HEAD");
    write("notes.md", "nothing here\n");
    git("commit", "--quiet", "-am", "fix");

    expect(check().status).toBe(0);
    const run = check("--history");
    expect(run.status).toBe(1);
    expect(run.stdout).toContain(`${leaked.slice(0, 12)} notes.md:1: api-key`);
    expect(run.stdout).not.toContain(planted.githubToken);

    write("docs/going-public.md", `| commit | file | rule |\n|---|---|---|\n| \`${leaked.slice(0, 12)}\` | \`notes.md\` | api-key |\n`);
    const listed = check("--history");
    expect(listed.stdout + listed.stderr).toMatch(/1 listed in docs\/going-public.md/);
    expect(listed.status).toBe(0);
  });

  it("with --history, also looks at commit messages", () => {
    write("a.md", "a\n");
    git("add", ".");
    git("commit", "--quiet", "-m", `copied from ${planted.home}`);
    const run = check("--history");
    expect(run.status).toBe(1);
    expect(run.stdout).toMatch(/[0-9a-f]{12} \(commit message\):1: home-path/);
  });
});

describe("this repo", () => {
  it("passes scripts/check-public, files and history", () => {
    const run = spawnSync(process.execPath, [CHECK, "--history"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, SOSIA_PRIVATE_WORDS: "" } });
    expect(run.stdout).toMatch(/check-public OK/);
    expect(run.status).toBe(0);
  });
});
