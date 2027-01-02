// What ships beside the app that is not ours (rt-89): llama.cpp's llama-server
// and one embedding model, pinned in vendor/*.json. Used by scripts/package,
// scripts/check-licences and their tests.
//
// A file is fetched once into a cache (SOSIA_VENDOR_CACHE, else
// desktop/target/vendor), its size and SHA-256 are checked before anything
// reads it, and an archive is unpacked into its own empty folder: no entry may
// leave that folder, by its name or by a link. The server is then built from
// its pinned source with a pinned CMake, without what the app never uses
// (OpenSSL, OpenMP, GPU libraries on Linux, the chat page, server tools), so
// it needs no library a plain system lacks. Nothing here runs when the app
// runs; the app never fetches.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";

export type Platform = "linux-x64" | "darwin-arm64";
const PLATFORMS: readonly string[] = ["linux-x64", "darwin-arm64", "any"];

export type VendorFile = {
  platform: Platform | "any";
  url: string;
  sha256: string;
  size: number;
  /** An archive is what the program is built from or with, and never ships; any other file ships as it is. */
  archive: boolean;
};

/** One piece of somebody else's code inside the built program, and where its source carries its notice. */
export type Notice = {
  name: string;
  licence: string;
  /** In the source, or in this repo where the source forgot to carry it. */
  file: string;
  /** The notice stands in this repo: code that was adapted into the source without its notice. */
  here?: boolean;
  /** The first and last line of the notice, when the file holds more than that. */
  lines?: [number, number];
  /** The third-party folder this notice speaks for, when the file is not in it. */
  covers?: string;
};

/** How the program is made from the archives, with CMake. Paths are relative to where an archive is unpacked. */
export type VendorBuild = {
  /** The source's own folder in its archive. */
  source: string;
  cmake: Partial<Record<Platform, string>>;
  options: Partial<Record<Platform | "any", string[]>>;
  targets: Partial<Record<Platform, string[]>>;
  /** What ships of the build folder, `*` within a name. Staged flat under their own names. */
  keep: Partial<Record<Platform, string[]>>;
  /** The source's folder of other people's code: each folder in it needs a notice, or a place in `unused`. */
  thirdParty: string;
  unused: string[];
  notices: Notice[];
};

export type VendorManifest = {
  name: string;
  version: string;
  licence: string;
  source: string;
  /** The staged file a caller starts or loads: the program, or the model. */
  main: string;
  /** The staged file that carries the licence text. */
  licenceFile: string;
  files: VendorFile[];
  build?: VendorBuild;
};

/** The staged file with the notices of the code inside a built program. */
export const NOTICES = "NOTICES";

/** A manifest and the folder name it stages into: vendor/llama-server.json stages vendor/llama-server/. */
export type Vendored = { id: string; manifest: VendorManifest };

export type Download = (url: string) => Promise<Buffer>;

/** This computer's platform as the manifests name it, or null when nothing is packed for it (Windows). */
export function vendorPlatform(platform: string = process.platform, arch: string = process.arch): Platform | null {
  const here = `${platform}-${arch}`;
  return here === "linux-x64" || here === "darwin-arm64" ? here : null;
}

export function vendorCache(root: string, env: NodeJS.ProcessEnv = process.env): string {
  return env.SOSIA_VENDOR_CACHE ? path.resolve(env.SOSIA_VENDOR_CACHE) : path.join(root, "desktop", "target", "vendor");
}

function checkManifest(where: string, value: unknown): VendorManifest {
  const bad = (why: string): never => {
    throw new Error(`vendor: ${where}: ${why}`);
  };
  const m = value as Partial<VendorManifest> | null;
  if (!m || typeof m !== "object") return bad("not an object");
  for (const key of ["name", "version", "licence", "source", "main", "licenceFile"] as const)
    if (typeof m[key] !== "string" || !m[key]) bad(`no ${key}`);
  for (const key of ["main", "licenceFile"] as const) if (path.basename(m[key]!) !== m[key]) bad(`${key} must be a plain file name`);
  if (!Array.isArray(m.files) || !m.files.length) bad("no files");
  for (const [i, f] of m.files!.entries()) {
    const at = `files[${i}]`;
    if (!PLATFORMS.includes(f.platform)) bad(`${at}: platform ${String(f.platform)}`);
    if (typeof f.url !== "string" || !f.url.startsWith("https://")) bad(`${at}: the url must be https`);
    if (typeof f.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(f.sha256)) bad(`${at}: sha256 must be 64 hex digits`);
    if (!Number.isSafeInteger(f.size) || f.size <= 0) bad(`${at}: size must be a whole number of bytes`);
    if (typeof f.archive !== "boolean") bad(`${at}: archive must be true or false`);
    if (f.archive && !m.build) bad(`${at}: an archive is only for a build`);
  }
  if (m.build) {
    const b = m.build;
    const inside = (what: string, value: unknown) => {
      if (typeof value !== "string" || !value || outside(value)) bad(`build: ${what} ${String(value)} leaves its folder`);
    };
    inside("source", b.source);
    inside("thirdParty", b.thirdParty);
    for (const platform of new Set(m.files!.map((f) => f.platform).filter((p) => p !== "any"))) {
      inside(`cmake for ${platform}`, b.cmake?.[platform as Platform]);
      if (!b.targets?.[platform as Platform]?.length) bad(`build: no targets for ${platform}`);
      if (!b.keep?.[platform as Platform]?.length) bad(`build: nothing kept for ${platform}`);
      for (const pattern of b.keep[platform as Platform]!) inside("keep", pattern);
    }
    if (!Array.isArray(b.unused)) bad("build: no list of unused code");
    if (!Array.isArray(b.notices) || !b.notices.length) bad("build: no notices");
    for (const notice of b.notices) {
      if (!notice.name || !notice.licence) bad("build: a notice without a name or a licence");
      inside(`the notice of ${notice.name}`, notice.file);
    }
  }
  return m as VendorManifest;
}

/** Every manifest in <root>/vendor, by file name. */
export function readVendor(root: string): Vendored[] {
  const dir = path.join(root, "vendor");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => ({ id: name.slice(0, -".json".length), manifest: checkManifest(`vendor/${name}`, JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"))) }));
}

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const fileName = (url: string) => decodeURIComponent(new URL(url).pathname.split("/").at(-1) ?? "") || "file";

/** Whether a relative path leaves the folder it is read in. */
function outside(relative: string): boolean {
  if (path.posix.isAbsolute(relative) || path.win32.isAbsolute(relative) || relative.includes("\\")) return true;
  const normal = path.posix.normalize(relative);
  return normal === ".." || normal.startsWith("../");
}

async function httpsDownload(url: string): Promise<Buffer> {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * One file of a manifest, fetched or taken from the cache and checked. Bytes
 * that are not the pinned ones never reach the cache: the check runs on the
 * download, before it is written.
 */
async function fetchFile(manifest: VendorManifest, file: VendorFile, cache: string, download: Download): Promise<string> {
  const name = fileName(file.url);
  const dir = path.join(cache, file.sha256);
  const target = path.join(dir, name);
  const says = `vendor: ${manifest.name} ${name} (${file.url})`;
  const pinned = (bytes: Buffer): string | null =>
    bytes.length !== file.size ? `is ${bytes.length} bytes, the manifest says ${file.size}` : sha256(bytes) !== file.sha256 ? `has sha256 ${sha256(bytes)}, the manifest says ${file.sha256}` : null;
  if (fs.existsSync(target) && pinned(fs.readFileSync(target)) === null) return target;
  let bytes: Buffer;
  try {
    bytes = await download(file.url);
  } catch (error) {
    throw new Error(`${says} could not be downloaded: ${(error as Error).message}`);
  }
  const wrong = pinned(bytes);
  if (wrong) throw new Error(`${says} ${wrong}`);
  fs.mkdirSync(dir, { recursive: true });
  const part = `${target}.part`;
  fs.writeFileSync(part, bytes);
  fs.renameSync(part, target);
  return target;
}

/**
 * Downloads what a manifest needs on one platform into the cache, checks each
 * file's size and SHA-256, and unpacks an archive into its own empty folder.
 * Returns, per file, the checked file or the folder it was unpacked into.
 */
export async function fetchVendor(manifest: VendorManifest, platform: Platform, cache: string, download: Download = httpsDownload): Promise<{ file: VendorFile; path: string }[]> {
  const wanted = manifest.files.filter((file) => file.platform === platform || file.platform === "any");
  if (!wanted.length) throw new Error(`vendor: ${manifest.name} has nothing for ${platform}`);
  const fetched: { file: VendorFile; path: string }[] = [];
  for (const file of wanted) {
    const at = await fetchFile(manifest, file, cache, download);
    if (!file.archive) {
      fetched.push({ file, path: at });
      continue;
    }
    const into = path.join(path.dirname(at), "unpacked");
    fs.rmSync(into, { recursive: true, force: true });
    fs.mkdirSync(into);
    try {
      unpackTarGz(fs.readFileSync(at), into);
    } catch (error) {
      fs.rmSync(into, { recursive: true, force: true });
      throw new Error(`vendor: ${manifest.name} ${fileName(file.url)}: ${(error as Error).message}`);
    }
    fetched.push({ file, path: into });
  }
  return fetched;
}

/**
 * Unpacks a .tar.gz into an empty folder. Refused: a name that leaves the
 * folder, a link whose target leaves it, an entry written through a link, and
 * anything that is not a file, a folder or a link.
 */
export function unpackTarGz(bytes: Buffer, into: string): void {
  const tar = gunzipSync(bytes);
  const root = path.resolve(into);
  if (fs.readdirSync(root).length) throw new Error("the folder to unpack into is not empty");
  const text = (at: number, length: number) => {
    const raw = tar.subarray(at, at + length);
    const end = raw.indexOf(0);
    return raw.subarray(0, end < 0 ? raw.length : end).toString("utf8");
  };
  const octal = (at: number, length: number) => parseInt(text(at, length).trim() || "0", 8);
  let longName: string | null = null;
  let longLink: string | null = null;
  let pax: Record<string, string> = {};
  let at = 0;
  while (at + 512 <= tar.length) {
    const h = at;
    const header = tar.subarray(h, h + 512);
    if (header.every((byte) => byte === 0)) break;
    const size = octal(h + 124, 12);
    const type = String.fromCharCode(header[156]!) || "0";
    const data = tar.subarray(h + 512, h + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
    if (type === "L") {
      longName = data.toString("utf8").replace(/\0+$/, "");
      continue;
    }
    if (type === "K") {
      longLink = data.toString("utf8").replace(/\0+$/, "");
      continue;
    }
    if (type === "x") {
      pax = {};
      for (const line of data.toString("utf8").split("\n")) {
        const m = /^\d+ ([^=]+)=(.*)$/.exec(line);
        if (m) pax[m[1]!] = m[2]!;
      }
      continue;
    }
    if (type === "g") continue;
    const prefix = text(h + 345, 155);
    const name = pax.path ?? longName ?? (prefix ? `${prefix}/${text(h, 100)}` : text(h, 100));
    const link = pax.linkpath ?? longLink ?? text(h + 157, 100);
    const mode = octal(h + 100, 8);
    longName = longLink = null;
    pax = {};

    if (!name || outside(name)) throw new Error(`the entry ${name || "(no name)"} leaves its folder`);
    const relative = path.posix.normalize(name).replace(/\/$/, "");
    if (relative === "." || relative === "") continue;
    const target = path.join(root, ...relative.split("/"));
    // Every folder above the entry must be a real folder inside, never a link: a link there could lead anywhere.
    let parent = root;
    for (const part of relative.split("/").slice(0, -1)) {
      parent = path.join(parent, part);
      const seen = fs.lstatSync(parent, { throwIfNoEntry: false });
      if (seen?.isSymbolicLink()) throw new Error(`the entry ${name} goes through a link`);
      if (!seen) fs.mkdirSync(parent);
    }
    if (fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`the entry ${name} replaces a link`);
    if (type === "5") {
      fs.mkdirSync(target, { recursive: true });
    } else if (type === "0" || type === "7") {
      fs.writeFileSync(target, data, { mode: mode & 0o755 });
    } else if (type === "2") {
      const resolved = path.posix.join(path.posix.dirname(relative), link);
      if (!link || path.posix.isAbsolute(link) || outside(resolved)) throw new Error(`the link ${name} points out of its folder`);
      fs.symlinkSync(link, target);
    } else if (type === "1") {
      if (!link || outside(link)) throw new Error(`the link ${name} points out of its folder`);
      const source = path.join(root, ...path.posix.normalize(link).split("/"));
      if (!fs.lstatSync(source, { throwIfNoEntry: false })?.isFile()) throw new Error(`the link ${name} points at no file before it`);
      fs.copyFileSync(source, target);
    } else {
      throw new Error(`the entry ${name} is neither a file, a folder nor a link`);
    }
  }
}

/** Files below a folder that match one pattern; `*` stands for any part of one name. */
function matching(folder: string, pattern: string): string[] {
  const parts = path.posix.normalize(pattern).split("/");
  const dir = path.join(folder, ...parts.slice(0, -1));
  const last = parts.at(-1)!;
  if (!last.includes("*")) return fs.existsSync(path.join(dir, last)) ? [path.join(dir, last)] : [];
  const re = new RegExp(`^${last.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`);
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => re.test(name)).sort().map((name) => path.join(dir, name)) : [];
}

/**
 * The notices of everybody's code inside the built program, as one text. It
 * stops at a notice that is not in the source, and at a folder of third-party
 * code no notice speaks for, so a newer source can't bring one in unseen.
 */
export function noticesOf(build: VendorBuild, source: string, root: string): string {
  const texts = build.notices.map(({ name, licence, file, here, lines }) => {
    const at = path.join(here ? root : source, file);
    if (!fs.existsSync(at)) throw new Error(`the notice of ${name} is not in ${here ? "this repo" : "the source"}: ${file}`);
    const all = fs.readFileSync(at, "utf8").split(/\r?\n/);
    const text = (lines ? all.slice(lines[0] - 1, lines[1]) : all).join("\n").trim();
    if (!text || (lines && lines[1] > all.length)) throw new Error(`the notice of ${name} is empty: ${file}`);
    const title = `${name} (${licence})`;
    return `${title}\n${"=".repeat(title.length)}\n\n${text}\n`;
  });
  const speaks = (folder: string) =>
    build.unused.includes(folder) || build.notices.some(({ file, covers }) => covers === folder || file.startsWith(`${folder}/`));
  const walk = (folder: string, top: boolean) => {
    for (const entry of fs.readdirSync(path.join(source, folder), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const inner = `${folder}/${entry.name}`;
      if (build.unused.includes(inner)) continue;
      const licensed = fs.readdirSync(path.join(source, inner)).some((name) => /^(licen[cs]e|copying|notice)/i.test(name));
      if ((top || licensed) && !speaks(inner)) throw new Error(`no notice speaks for ${inner}`);
      walk(inner, false);
    }
  };
  walk(build.thirdParty, true);
  return texts.join("\n\n");
}

export type BuildJob = { cmake: string; source: string; out: string; options: string[]; targets: string[] };

/** Configures and builds with CMake. No setting of this machine reaches it, and no path of this machine the program. */
function cmakeBuild({ cmake, source, out, options, targets }: BuildJob): void {
  const env: NodeJS.ProcessEnv = { HOME: out, LC_ALL: "C", GIT_CEILING_DIRECTORIES: path.dirname(source) };
  for (const name of ["PATH", "TMPDIR", "DEVELOPER_DIR", "SDKROOT"]) if (process.env[name]) env[name] = process.env[name];
  const maps = `"-ffile-prefix-map=${source}=llama.cpp" "-ffile-prefix-map=${out}=build"`;
  const run = (args: string[]) => {
    const done = spawnSync(cmake, args, { env, encoding: "utf8", maxBuffer: 1 << 28 });
    if (done.status === 0) return;
    const said = `${done.stdout ?? ""}\n${done.stderr ?? ""}`.trim().split("\n").slice(-40).join("\n");
    throw new Error(`CMake failed (${done.error?.message ?? done.status})\n${said}`);
  };
  run(["-S", source, "-B", out, "-G", "Unix Makefiles", ...["C", "CXX", "OBJC", "ASM"].map((language) => `-DCMAKE_${language}_FLAGS=${maps}`), ...options]);
  run(["--build", out, "--parallel", String(Math.max(1, Math.floor(os.availableParallelism() / 2))), "--target", ...targets]);
}

/**
 * Fetches every manifest in <root>/vendor for one platform, builds what is
 * built, then puts each under <serverDir>/vendor/<id>/ with its licence file
 * and notices, and the manifests beside them. Nothing is staged until every
 * file is fetched and checked and every build is done.
 */
export async function stageVendor(
  root: string,
  serverDir: string,
  platform: Platform,
  options: { cache?: string; download?: Download; build?: (job: BuildJob) => void } = {},
): Promise<{ dir: string; staged: { id: string; main: string; licence: string; files: string[] }[] }> {
  const cache = options.cache ?? vendorCache(root);
  const vendored = readVendor(root);
  if (!vendored.length) throw new Error("vendor: no manifests in vendor/");
  const scratch: string[] = [];
  try {
    const ready: { id: string; manifest: VendorManifest; files: { name: string; from: string }[]; notices: string | null }[] = [];
    for (const { id, manifest } of vendored) {
      const fetched = await fetchVendor(manifest, platform, cache, options.download);
      const unpacked = fetched.filter(({ file }) => file.archive).map((f) => f.path);
      scratch.push(...unpacked);
      const files = fetched.filter(({ file }) => !file.archive).map((f) => ({ name: path.basename(f.path), from: f.path }));
      let notices: string | null = null;
      if (manifest.build) {
        const build = manifest.build;
        const find = (what: string) =>
          unpacked.map((dir) => path.join(dir, what)).find((at) => fs.existsSync(at)) ??
          (() => {
            throw new Error(`vendor: ${manifest.name}: no archive holds ${what}`);
          })();
        const source = find(build.source);
        const out = path.join(path.dirname(path.dirname(source)), "build");
        scratch.push(out);
        fs.rmSync(out, { recursive: true, force: true });
        fs.mkdirSync(out);
        try {
          notices = noticesOf(build, source, root);
          (options.build ?? cmakeBuild)({ cmake: find(build.cmake[platform]!), source, out, options: [...(build.options.any ?? []), ...(build.options[platform] ?? [])], targets: build.targets[platform]! });
        } catch (error) {
          throw new Error(`vendor: ${manifest.name}: ${(error as Error).message}`);
        }
        const real = fs.realpathSync(out);
        for (const pattern of build.keep[platform]!) {
          const found = matching(out, pattern);
          if (!found.length) throw new Error(`vendor: ${manifest.name}: the build made no ${pattern}`);
          for (const entry of found) {
            // A kept link is staged as the file it names, under the link's name.
            const resolved = fs.realpathSync(entry);
            if (!resolved.startsWith(real + path.sep) || !fs.statSync(resolved).isFile()) throw new Error(`vendor: ${manifest.name}: ${pattern} is not a file the build made`);
            files.push({ name: path.basename(entry), from: resolved });
          }
        }
        files.push({ name: manifest.licenceFile, from: path.join(source, manifest.licenceFile) });
      }
      const names = files.map((file) => file.name);
      for (const name of names) if (names.indexOf(name) !== names.lastIndexOf(name) || name === NOTICES) throw new Error(`vendor: ${manifest.name} stages ${name} twice`);
      for (const needed of [manifest.main, manifest.licenceFile])
        if (!files.some(({ name, from }) => name === needed && fs.existsSync(from))) throw new Error(`vendor: ${manifest.name} staged no ${needed}`);
      ready.push({ id, manifest, files, notices });
    }

    const dir = path.join(serverDir, "vendor");
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const staged = [];
    for (const { id, manifest, files, notices } of ready) {
      const into = path.join(dir, id);
      fs.mkdirSync(into);
      for (const { name, from } of files) {
        fs.copyFileSync(from, path.join(into, name));
        fs.chmodSync(path.join(into, name), fs.statSync(from).mode & 0o111 ? 0o755 : 0o644);
      }
      if (notices !== null) fs.writeFileSync(path.join(into, NOTICES), notices, { mode: 0o644 });
      fs.copyFileSync(path.join(root, "vendor", `${id}.json`), path.join(dir, `${id}.json`));
      staged.push({ id, main: path.join(into, manifest.main), licence: path.join(into, manifest.licenceFile), files: fs.readdirSync(into).sort() });
    }
    return { dir, staged };
  } finally {
    // Unpacked source, CMake and the build are some 600 MB; the checked archives stay.
    for (const folder of scratch) fs.rmSync(folder, { recursive: true, force: true });
  }
}
