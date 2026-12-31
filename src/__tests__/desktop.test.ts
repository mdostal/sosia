// The desktop app (ap-08): `sosia app` as the shell starts it, the server the
// package carries, and the check that keeps the package clean. The Tauri shell
// itself is built and tried by scripts/package. All people here are made up.
import { createHash } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { DESKTOP_ENV, READY_PREFIX, parseReady, restartPort, restartLine, windowVisible } from "../app/desktop.ts";
import { PARENT_PID_ENV } from "../app/parent.ts";
import { makeDemo } from "../demo.ts";
import { checkTree, forbiddenPath, machineTraces, runsHere, stageServer } from "../../scripts/package-check.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CLI = path.join(ROOT, "src/cli.ts");

let dir: string;
const started: ChildProcess[] = [];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-desktop-"));
});
afterEach(async () => {
  for (const child of started.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) {
      const gone = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGKILL");
      await gone;
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

function track(child: ChildProcess): ChildProcess {
  started.push(child);
  return child;
}

function request(port: number, method: string, route: string, body?: unknown, key?: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const headers: Record<string, string> = { origin: `http://127.0.0.1:${port}` };
    if (text) headers["content-type"] = "application/json";
    if (key) headers.authorization = `Bearer ${key}`;
    const req = http.request({ host: "127.0.0.1", port, method, path: route, headers, agent: false }, (res) => {
      let out = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (out += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: out }));
    });
    req.on("error", reject);
    req.end(text);
  });
}

/** A stand-in for the Tauri shell: a process that only waits, whose id the server is given. */
function standInShell(): ChildProcess {
  return track(spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }));
}

/** Starts `sosia app` the way the shell does, and waits for the line the shell reads. */
async function startAsShell(input: { node: string; cli: string; home: string; parent: number; env?: NodeJS.ProcessEnv }): Promise<{ child: ChildProcess; url: string; code: string; out: () => string }> {
  const browserSaw = path.join(dir, "browser-saw");
  const browser = path.join(dir, "browser.sh");
  fs.writeFileSync(browser, `#!/bin/sh\ntouch "${browserSaw}"\n`, { mode: 0o700 });
  const child = track(
    spawn(input.node, [input.cli, "app", "--home", input.home], {
      env: { ...(input.env ?? process.env), [DESKTOP_ENV]: "1", [PARENT_PID_ENV]: String(input.parent), SOSIA_BROWSER: browser },
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
  let out = "";
  child.stdout!.on("data", (c) => (out += c));
  child.stderr!.on("data", (c) => (out += c));
  const deadline = Date.now() + 20_000;
  for (;;) {
    const line = out.split("\n").find((l) => l.startsWith(READY_PREFIX));
    if (line) {
      const ready = parseReady(line);
      expect(ready).not.toBeNull();
      expect(fs.existsSync(browserSaw)).toBe(false);
      return { child, ...ready!, out: () => out };
    }
    if (child.exitCode !== null || Date.now() > deadline) throw new Error(`sosia app did not start:\n${out}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function goneWithin(child: ChildProcess, ms: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

/** Every file under a folder with its SHA-256, so two moments can be compared byte for byte. */
function prints(folder: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (at: string) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      const file = path.join(at, entry.name);
      if (entry.isDirectory()) walk(file);
      else out[path.relative(folder, file)] = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    }
  };
  walk(folder);
  return out;
}

describe("the line the shell reads", () => {
  it("carries the address and the one-time code, and nothing else parses", () => {
    expect(parseReady(`${READY_PREFIX} http://127.0.0.1:4567/#abc_DEF-123`)).toEqual({ url: "http://127.0.0.1:4567/", code: "abc_DEF-123" });
    expect(parseReady(`${READY_PREFIX} http://example.org:4567/#abc`)).toBeNull();
    expect(parseReady(`${READY_PREFIX} http://127.0.0.1:4567/`)).toBeNull();
    expect(parseReady("Sosia is open at http://127.0.0.1:4567/")).toBeNull();
  });
});

describe("sosia app under the desktop shell", () => {
  it("picks its own port, reports it with a code that works once, and opens no browser", async () => {
    const shell = standInShell();
    const app = await startAsShell({ node: process.execPath, cli: CLI, home: path.join(dir, "nothing-yet"), parent: shell.pid! });
    const port = Number(new URL(app.url).port);
    expect(port).toBeGreaterThan(0);
    const traded = await request(port, "POST", "/api/start", { code: app.code });
    expect(traded.status).toBe(200);
    expect((await request(port, "POST", "/api/start", { code: app.code })).status).toBe(401);
    // No twin yet: the window shows First run.
    const status = await request(port, "GET", "/api/status", undefined, JSON.parse(traded.body).key);
    expect(status.status).toBe(200);
    expect(JSON.parse(status.body).twin).toBeNull();
  });

  it("restarts on the same port with a fresh authentication code", async () => {
    const shell = standInShell();
    const home = path.join(dir, "restart-home");
    const first = await startAsShell({ node: process.execPath, cli: CLI, home, parent: shell.pid! });
    const port = Number(new URL(first.url).port);
    const oldSession = JSON.parse((await request(port, "POST", "/api/start", { code: first.code })).body).key;
    first.child.kill("SIGTERM");
    expect(await goneWithin(first.child, 1000)).toBe(true);
    const second = await startAsShell({ node: process.execPath, cli: CLI, home, parent: shell.pid!, env: { ...process.env, SOSIA_RESTART_PORT: String(port) } });
    expect(second.url).toBe(first.url);
    expect(second.code).not.toBe(first.code);
    expect((await request(port, "GET", "/api/status", undefined, oldSession)).status).toBe(401);
    expect((await request(port, "POST", "/api/start", { code: second.code })).status).toBe(200);
  });

  it("is gone within a second when the window is closed (the shell sends SIGTERM)", async () => {
    const shell = standInShell();
    const app = await startAsShell({ node: process.execPath, cli: CLI, home: path.join(dir, "nothing-yet"), parent: shell.pid! });
    // A window keeps a connection open; closing must not wait for it.
    const port = Number(new URL(app.url).port);
    const held = http.get({ host: "127.0.0.1", port, path: "/", headers: { connection: "keep-alive" } });
    held.on("error", () => {});
    await new Promise((r) => setTimeout(r, 100));
    app.child.kill("SIGTERM");
    expect(await goneWithin(app.child, 1000)).toBe(true);
  });

  it("is gone within a second when the shell is killed", async () => {
    const shell = standInShell();
    const app = await startAsShell({ node: process.execPath, cli: CLI, home: path.join(dir, "nothing-yet"), parent: shell.pid! });
    shell.kill("SIGKILL");
    expect(await goneWithin(app.child, 1000)).toBe(true);
  });
});

describe("the server the package carries", () => {
  let stage: string;
  let staged: { serverDir: string; node: string; files: string[] };
  beforeAll(() => {
    stage = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-stage-"));
    // The window's files are built by scripts/package; this test runs before web/dist may exist.
    staged = stageServer({ root: ROOT, out: stage, node: process.execPath, requireWindow: false });
    return () => fs.rmSync(stage, { recursive: true, force: true });
  }, 120_000);

  it("starts first run with no node on PATH, using only the Node inside", async () => {
    const shell = standInShell();
    const empty = path.join(dir, "bin");
    fs.mkdirSync(empty);
    const env: NodeJS.ProcessEnv = { HOME: dir, PATH: empty, TMPDIR: os.tmpdir() };
    const app = await startAsShell({ node: staged.node, cli: path.join(staged.serverDir, "src/cli.ts"), home: path.join(dir, "fresh"), parent: shell.pid!, env });
    const port = Number(new URL(app.url).port);
    const traded = await request(port, "POST", "/api/start", { code: app.code });
    expect(traded.status).toBe(200);
    const status = JSON.parse((await request(port, "GET", "/api/status", undefined, JSON.parse(traded.body).key)).body);
    expect(status.twin).toBeNull();
  }, 60_000);

  it("holds no .pHive, no tests and nothing of the machine it was built on", () => {
    expect(staged.files.some((f) => f.startsWith("src/cli.ts"))).toBe(true);
    expect(checkTree(stage, { root: ROOT, home: os.homedir() })).toEqual([]);
  });

  it("leaves a twin byte for byte the same through an install, an update and an uninstall", async () => {
    const home = path.join(dir, "twin");
    makeDemo({ home });
    const before = prints(home);
    // Install: a package unpacked to its own folder, started once on the twin.
    const install = path.join(dir, "installed");
    fs.cpSync(stage, install, { recursive: true });
    const shell = standInShell();
    const app = await startAsShell({ node: path.join(install, path.relative(stage, staged.node)), cli: path.join(install, path.relative(stage, staged.serverDir), "src/cli.ts"), home, parent: shell.pid! });
    app.child.kill("SIGTERM");
    expect(await goneWithin(app.child, 1000)).toBe(true);
    // Update: the new version replaces the old folder. Uninstall: the folder goes.
    fs.rmSync(install, { recursive: true, force: true });
    fs.cpSync(stage, install, { recursive: true });
    fs.rmSync(install, { recursive: true, force: true });
    expect(prints(home)).toEqual(before);
  }, 60_000);
});

describe("the package check", () => {
  it("leaves out a dependency built for another computer or another libc", () => {
    const here = { os: "linux", cpu: "x64", libc: "glibc" };
    expect(runsHere({}, here)).toBe(true);
    expect(runsHere({ os: ["linux"], cpu: ["x64"], libc: ["glibc"] }, here)).toBe(true);
    expect(runsHere({ os: ["linux"], cpu: ["x64"], libc: ["musl"] }, here)).toBe(false);
    expect(runsHere({ os: ["darwin"] }, here)).toBe(false);
    expect(runsHere({ os: ["!win32"] }, here)).toBe(true);
    expect(runsHere({ os: ["!linux"] }, here)).toBe(false);
    expect(runsHere({ libc: ["musl"] }, { ...here, os: "darwin", libc: null })).toBe(true);
  });

  it("names what must never be in a package", () => {
    for (const bad of [".pHive/epics/x.yaml", "server/.pHive/brand.yaml", "server/src/__tests__/a.test.ts", "server/src/a.test.ts", "server/web/e2e/a.spec.ts", "server/.git/HEAD", "server/.env", "server/twin.db", "server/.claude/rules.md", "server/training/x.jsonl", "server/tsconfig.json"]) {
      expect(forbiddenPath(bad), bad).not.toBeNull();
    }
    for (const good of ["server/src/cli.ts", "server/web/dist/index.html", "server/node_modules/zod/package.json", "binaries/sosia-node-x86_64-unknown-linux-gnu"]) {
      expect(forbiddenPath(good), good).toBeNull();
    }
  });

  it("finds the build machine's folders in a file, never naming the value", () => {
    const machine = { root: "/work/buildbox/sosia", home: "/work/buildbox" };
    expect(machineTraces(Buffer.from("const a = '/work/buildbox/sosia/src/cli.ts';"), machine)).toEqual(["the source folder"]);
    expect(machineTraces(Buffer.from("cache at /work/buildbox/.cargo"), machine)).toEqual(["the home folder"]);
    expect(machineTraces(Buffer.from("nothing here"), machine)).toEqual([]);
  });

  it("fails a tree with planted tests, plans or build paths", () => {
    const tree = path.join(dir, "tree");
    fs.mkdirSync(path.join(tree, "server/src/__tests__"), { recursive: true });
    fs.mkdirSync(path.join(tree, ".pHive"), { recursive: true });
    fs.writeFileSync(path.join(tree, "server/src/__tests__/x.test.ts"), "");
    fs.writeFileSync(path.join(tree, ".pHive/plan.md"), "");
    fs.writeFileSync(path.join(tree, "server/src/a.ts"), `// built in ${ROOT}`);
    fs.writeFileSync(path.join(tree, "server/src/b.ts"), "fine");
    const found = checkTree(tree, { root: ROOT, home: path.join(dir, "no-such-home") });
    expect(found.map((f) => f.path).sort()).toEqual([".pHive", "server/src/__tests__", "server/src/a.ts"]);
    expect(JSON.stringify(found)).not.toContain(ROOT);
  });
});

describe("the desktop shell's settings (ap-08)", () => {
  it("carries the same version as the program", () => {
    const cargo = fs.readFileSync(path.join(ROOT, "desktop", "Cargo.toml"), "utf8");
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as { version: string };
    expect(/^version = "(.+)"$/m.exec(cargo)?.[1]).toBe(pkg.version);
  });

  const read = (file: string) => fs.readFileSync(path.join(ROOT, "desktop", file), "utf8");
  it("macOS lets the bundled Node run code: signing it again drops Node's own entitlements", () => {
    const mac = JSON.parse(fs.readFileSync(path.join(ROOT, "desktop/tauri.conf.json"), "utf8")).bundle.macOS;
    const plist = fs.readFileSync(path.join(ROOT, "desktop", mac.entitlements), "utf8");
    for (const name of ["allow-jit", "allow-unsigned-executable-memory", "disable-library-validation"]) {
      expect(plist).toMatch(new RegExp(`<key>com\\.apple\\.security\\.cs\\.${name}</key>\\s*<true/>`));
    }
  });

  it("is unsigned but for macOS's free ad-hoc signature, and installs and removes without scripts", () => {
    const conf = JSON.parse(read("tauri.conf.json"));
    expect(conf.bundle.macOS.signingIdentity).toBe("-");
    expect(conf.bundle.targets).toEqual(expect.arrayContaining(["appimage", "deb", "app"]));
    expect(conf.bundle.linux.deb.preInstallScript ?? conf.bundle.linux.deb.postInstallScript ?? conf.bundle.linux.deb.preRemoveScript ?? conf.bundle.linux.deb.postRemoveScript).toBeUndefined();
    expect(conf.bundle.externalBin).toEqual(["binaries/sosia-node"]);
    expect(conf.version).toBe("../package.json"); // one version, the one scripts/release makes
  });
  it("never names the twin's folder and compiles in no path of the build machine", () => {
    const shell = read("src/lib.rs");
    expect(shell).not.toMatch(/\.env\("SOSIA_HOME"/);
    expect(shell).not.toMatch(/CARGO_MANIFEST_DIR/);
    expect(shell).toContain('"SOSIA_DESKTOP", "1"');
    expect(shell).toContain("PR_SET_PDEATHSIG");
  });
});

describe("desktop restart protocol", () => {
  it("retains only a valid desktop port and refuses silent fallback", () => {
    expect(restartPort({ SOSIA_DESKTOP: "1", SOSIA_RESTART_PORT: "4567" })).toBe(4567);
    expect(restartPort({ SOSIA_RESTART_PORT: "4567" })).toBeUndefined();
    for (const port of ["0", "65536", "-1", "4567x", " 4567"]) {
      expect(() => restartPort({ SOSIA_DESKTOP: "1", SOSIA_RESTART_PORT: port })).toThrow();
    }
    expect(restartLine(4567, false)).toBe("SOSIA_DESKTOP_RESTART 4567 manual");
  });
  it("only explicit shell hidden presence permits quiet restart", () => {
    expect(windowVisible("SOSIA_DESKTOP_VISIBILITY hidden")).toBe(false);
    for (const line of ["SOSIA_DESKTOP_VISIBILITY visible", "", "hidden", "unknown"]) expect(windowVisible(line)).toBe(true);
  });
});
