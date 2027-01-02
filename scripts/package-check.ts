// What goes into the desktop package (ap-08), and the check that it holds
// nothing it must not. Used by scripts/package and its tests.
//
// The server the shell starts is the TypeScript source (SERVER_FILES: src without
// its tests, site, the tokens), the window's built files, the production
// node_modules and one Node binary. The npm package is another thing: it holds
// compiled JavaScript (package.json's "files"). The check then walks the
// unpacked package: no plans (.pHive), no tests, no repo files that have no
// business there, and no path of the machine it was built on.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** Why a path inside a package must not be there, or null when it may. */
export function forbiddenPath(file: string): string | null {
  const parts = file.split(/[\\/]/).filter(Boolean);
  const name = parts.at(-1) ?? "";
  const has = (part: string) => parts.includes(part);
  if (has(".pHive")) return "plans (.pHive)";
  if (has(".claude")) return "agent rules (.claude)";
  if (has(".git") || has(".githooks")) return "git";
  if (has("__tests__") || has("e2e") || /\.(test|spec)\.[cm]?[jt]sx?$/.test(name)) return "tests";
  if (has("training")) return "training data";
  if (/^\.env/.test(name)) return "an environment file";
  if (/\.db(-wal|-shm)?$/.test(name)) return "a database";
  if (/(^|[-_.])(lib)?(cuda|cublas|cudart|cudnn|nvrtc|nvidia)/i.test(name) && /\.(so|dylib|dll)(\.|$)/i.test(name)) return "an NVIDIA library";
  if (!has("node_modules") && /^(tsconfig.*\.json|vitest\.config\.ts|playwright\.config\.ts|vite\.config\.ts|package-lock\.json|hive\.config\.yaml)$/.test(name)) return "a build or test file";
  return null;
}

export type Machine = { root: string; home: string };

/** Which of the build machine's folders a file mentions. Says which folder, never its value. */
export function machineTraces(bytes: Buffer, machine: Machine): string[] {
  const found: string[] = [];
  const root = path.resolve(machine.root);
  const home = path.resolve(machine.home);
  const mentions = (value: string) => bytes.includes(value) || (process.platform === "win32" &&
    [value, value.replaceAll("\\", "/"), value.replaceAll("\\", "\\\\")].some((v) => bytes.includes(v) || bytes.includes(Buffer.from(v, "utf16le"))));
  if (root.length > 1 && mentions(root)) found.push("the source folder");
  else if (home.length > 1 && home !== "/" && mentions(home + path.sep)) found.push("the home folder");
  return found;
}

export type Finding = { path: string; rule: string };

/**
 * Walks an unpacked package. A forbidden folder is named once and not entered.
 * Paths are relative to the package, so a finding never carries the build path.
 */
export function checkTree(tree: string, machine: Machine): Finding[] {
  const found: Finding[] = [];
  const walk = (at: string) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      const file = path.join(at, entry.name);
      const rel = path.relative(tree, file).split(path.sep).join("/");
      const rule = forbiddenPath(rel);
      if (rule) {
        found.push({ path: rel, rule });
        continue;
      }
      if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(file);
        if (path.isAbsolute(target) && machineTraces(Buffer.from(target), machine).length) found.push({ path: rel, rule: "a link into the build machine" });
        continue;
      }
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) for (const trace of machineTraces(fs.readFileSync(file), machine)) found.push({ path: rel, rule: trace });
    }
  };
  walk(tree);
  return found;
}

/**
 * What ships beside the app (rt-89), on Linux and macOS: llama-server and the
 * model, each with its licence, both manifests, and the notices of the code
 * inside llama-server, beside every packed server. Says what is missing,
 * relative to the package.
 */
export function checkVendorTree(tree: string): string[] {
  const servers: string[] = [];
  const walk = (at: string) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      const file = path.join(at, entry.name);
      if (entry.isDirectory() && entry.name !== "node_modules") walk(file);
      else if (entry.isFile() && entry.name === "cli.ts" && path.basename(at) === "src" && fs.existsSync(path.join(at, "..", "package.json"))) servers.push(path.dirname(at));
    }
  };
  walk(tree);
  if (!servers.length) return ["no packed server to hold vendor/"];
  const missing: string[] = [];
  for (const server of servers) {
    const vendor = path.join(server, "vendor");
    const rel = (file: string) => path.relative(tree, path.join(vendor, file)).split(path.sep).join("/");
    const need = (file: string) => {
      if (!fs.existsSync(path.join(vendor, file))) missing.push(rel(file));
    };
    for (const file of ["llama-server.json", "model.json", "llama-server/llama-server", "llama-server/LICENSE", "llama-server/NOTICES", "model/LICENSE"]) need(file);
    if (fs.existsSync(path.join(vendor, "llama-server.json")) && fs.existsSync(path.join(vendor, "llama-server", "NOTICES"))) {
      const notices = fs.readFileSync(path.join(vendor, "llama-server", "NOTICES"), "utf8");
      const build = readJson(path.join(vendor, "llama-server.json")).build as { notices?: { name: string }[] } | undefined;
      for (const { name } of build?.notices ?? []) if (!notices.includes(`${name} (`)) missing.push(`${rel("llama-server/NOTICES")}: ${name}`);
    }
    const models = fs.existsSync(path.join(vendor, "model")) ? fs.readdirSync(path.join(vendor, "model")).filter((name) => name.endsWith(".gguf")) : [];
    if (!models.length) missing.push(rel("model/*.gguf"));
  }
  return missing;
}

/** What every Linux desktop has: the C and C++ libraries the app itself needs. */
const LINUX_HAS = /^(ld-linux-[\w-]+|lib(c|m|dl|rt|pthread|stdc\+\+|gcc_s))\.so\.\d+$/;
const MAC_HAS = /^(\/usr\/lib\/|\/System\/Library\/)/;

/** Of the libraries a packed program names, those that are neither packed beside it nor part of every system. */
export function foreignLibraries(needed: string[], packed: string[], platform: string = process.platform): string[] {
  const has = platform === "darwin" ? MAC_HAS : LINUX_HAS;
  return [...new Set(needed)].filter((name) => !has.test(name) && !packed.includes(name)).sort();
}

/** The libraries the programs in one folder name themselves: `readelf -d` on Linux, `otool -L` on macOS. */
export function neededLibraries(dir: string): string[] {
  return fs.readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    const magic = fs.readFileSync(file).subarray(0, 4).toString("hex");
    if (magic === "7f454c46") {
      const said = execFileSync("readelf", ["-dW", file], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
      return [...said.matchAll(/\(NEEDED\)\s+Shared library: \[([^\]]+)\]/g)].map((m) => m[1]!);
    }
    if (magic === "cffaedfe") return execFileSync("otool", ["-L", file], { encoding: "utf8" }).split("\n").slice(1).flatMap((line) => /^\s+(\S+)/.exec(line)?.[1] ?? []);
    return [];
  });
}

/** Rust's name for this computer, as Tauri wants it on the bundled Node. */
export function targetTriple(): string {
  try {
    const host = /^host:\s*(\S+)/m.exec(execFileSync("rustc", ["-vV"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }))?.[1];
    if (host) return host;
  } catch {
    // No rustc: the same names from Node's own.
  }
  const triples: Record<string, string> = {
    "win32-x64": "x86_64-pc-windows-msvc",
    "linux-x64": "x86_64-unknown-linux-gnu",
    "linux-arm64": "aarch64-unknown-linux-gnu",
    "darwin-arm64": "aarch64-apple-darwin",
    "darwin-x64": "x86_64-apple-darwin",
  };
  const triple = triples[`${process.platform}-${process.arch}`];
  if (!triple) throw new Error(`no desktop package for ${process.platform}-${process.arch} yet`);
  return triple;
}

// On Windows npm.cmd is a batch script. Invoke the JS entry directly
// with the build Node, including when the install path contains spaces.
export function npmCommand(...args: string[]): [string, string[]] {
  if (process.platform !== "win32") return ["npm", args];
  const cli = process.env.npm_execpath ?? path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  return [process.execPath, [cli, ...args]];
}

const readJson = (file: string): Record<string, unknown> => JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;

/** Copies a dependency without its own tests, docs folders or source maps of its tests. */
const keepInDependency = (src: string): boolean => forbiddenPath(src.slice(src.lastIndexOf("node_modules"))) === null;

/** Whether a dependency can load on this computer: its own "os", "cpu" and "libc" lists, as npm reads them. */
export function runsHere(pkg: Record<string, unknown>, here = { os: process.platform as string, cpu: process.arch as string, libc: libc() }): boolean {
  const allows = (list: unknown, value: string | null): boolean => {
    if (!Array.isArray(list) || value === null) return true;
    if (list.includes(`!${value}`)) return false;
    return list.every((item) => String(item).startsWith("!")) || list.includes(value);
  };
  return allows(pkg.os, here.os) && allows(pkg.cpu, here.cpu) && allows(pkg.libc, here.libc);
}

/** "glibc" or "musl" on Linux, null elsewhere. */
function libc(): string | null {
  if (process.platform !== "linux") return null;
  const header = (process.report.getReport() as { header?: { glibcVersionRuntime?: string } }).header;
  return header?.glibcVersionRuntime ? "glibc" : "musl";
}

/** Copies the production dependencies of package.json, and theirs, from the repo's node_modules. */
function copyDependencies(root: string, dest: string): void {
  const seen = new Set<string>();
  const queue = Object.keys((readJson(path.join(root, "package.json")).dependencies ?? {}) as Record<string, string>);
  while (queue.length) {
    const name = queue.shift()!;
    if (seen.has(name)) continue;
    seen.add(name);
    const src = path.join(root, "node_modules", ...name.split("/"));
    if (!fs.existsSync(src)) continue; // an optional dependency for another computer
    const pkg = readJson(path.join(src, "package.json"));
    // npm may leave the build for another libc beside ours; it can't load here and linuxdeploy stops at it.
    if (!runsHere(pkg)) continue;
    fs.cpSync(src, path.join(dest, ...name.split("/")), { recursive: true, dereference: true, filter: keepInDependency });
    for (const field of ["dependencies", "optionalDependencies", "peerDependencies"] as const) {
      for (const dep of Object.keys((pkg[field] ?? {}) as Record<string, string>)) if (!seen.has(dep)) queue.push(dep);
    }
  }
}

/** What the packaged app takes from the repo: files, and folders without their tests. */
const SERVER_FILES = ["package.json", "README.md", "LICENSE", "src", "site", "web/src/tokens.css"];

function serverFiles(root: string): string[] {
  const walk = (rel: string): string[] => {
    if (!fs.statSync(path.join(root, rel)).isDirectory()) return [rel];
    return fs.readdirSync(path.join(root, rel)).filter((name) => name !== "__tests__").flatMap((name) => walk(`${rel}/${name}`));
  };
  return SERVER_FILES.flatMap(walk).sort();
}

/**
 * Puts the server and Node where Tauri takes them from:
 * `<out>/resources/server` (bundle.resources) and `<out>/binaries/sosia-node-<triple>` (bundle.externalBin).
 */
export function stageServer(input: { root: string; out: string; node: string; requireWindow?: boolean; triple?: string }): { serverDir: string; node: string; files: string[] } {
  const root = path.resolve(input.root);
  const serverDir = path.join(input.out, "resources", "server");
  const binaries = path.join(input.out, "binaries");
  fs.rmSync(serverDir, { recursive: true, force: true });
  fs.rmSync(binaries, { recursive: true, force: true });
  fs.mkdirSync(serverDir, { recursive: true });
  fs.mkdirSync(binaries, { recursive: true });

  const files = serverFiles(root);
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(serverDir, file)), { recursive: true });
    fs.copyFileSync(path.join(root, file), path.join(serverDir, file));
  }

  const window = path.join(root, "web", "dist");
  if (fs.existsSync(path.join(window, "index.html"))) fs.cpSync(window, path.join(serverDir, "web", "dist"), { recursive: true, dereference: true });
  else if (input.requireWindow !== false) throw new Error("web/dist is missing; run npm run build:web first");

  copyDependencies(root, path.join(serverDir, "node_modules"));

  const version = execFileSync(input.node, ["-p", "process.versions.node"], { encoding: "utf8" }).trim();
  if (Number(version.split(".")[0]) < 24) throw new Error(`the package needs Node 24 or newer inside; ${input.node} is ${version}`);
  const triple = input.triple ?? targetTriple();
  const node = path.join(binaries, `sosia-node-${triple}${triple.includes("-windows-") ? ".exe" : ""}`);
  fs.copyFileSync(fs.realpathSync(input.node), node);
  fs.chmodSync(node, 0o755);
  return { serverDir, node, files };
}
