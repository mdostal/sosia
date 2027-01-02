// What ships beside the app that is not ours (rt-89): llama.cpp's llama-server
// and one embedding model, pinned in vendor/*.json. Used by scripts/package,
// scripts/check-licences and their tests.
//
// A file is fetched once into a cache (SOSIA_VENDOR_CACHE, else
// desktop/target/vendor), its size and SHA-256 are checked before anything
// reads it, and an archive is unpacked into its own empty folder: no entry may
// leave that folder, by its name or by a link. Nothing here runs when the app
// runs; the app never fetches.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

export type Platform = "linux-x64" | "darwin-arm64";
const PLATFORMS: readonly string[] = ["linux-x64", "darwin-arm64", "any"];

export type VendorFile = {
  platform: Platform | "any";
  url: string;
  sha256: string;
  size: number;
  archive: boolean;
  /** For an archive: the entries that ship, relative to the archive, `*` within a name. Staged flat under their own names. */
  keep?: string[];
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
};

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
    if (f.archive && (!Array.isArray(f.keep) || !f.keep.length)) bad(`${at}: an archive says which entries it keeps`);
    if (!f.archive && f.keep !== undefined) bad(`${at}: only an archive keeps entries`);
    for (const pattern of f.keep ?? []) if (typeof pattern !== "string" || outside(pattern)) bad(`${at}: keep ${String(pattern)} leaves the archive`);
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

/** Entries of an unpacked archive that match one keep pattern; `*` stands for any part of one name. */
function matching(unpacked: string, pattern: string): string[] {
  const parts = path.posix.normalize(pattern).split("/");
  const dir = path.join(unpacked, ...parts.slice(0, -1));
  const last = parts.at(-1)!;
  if (!last.includes("*")) return fs.existsSync(path.join(dir, last)) ? [path.join(dir, last)] : [];
  const re = new RegExp(`^${last.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`);
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => re.test(name)).sort().map((name) => path.join(dir, name)) : [];
}

/**
 * Fetches every manifest in <root>/vendor for one platform, then puts each
 * under <serverDir>/vendor/<id>/ with its licence file, and the manifests
 * beside them. Nothing is staged until every file is fetched and checked.
 */
export async function stageVendor(
  root: string,
  serverDir: string,
  platform: Platform,
  options: { cache?: string; download?: Download } = {},
): Promise<{ dir: string; staged: { id: string; main: string; licence: string; files: string[] }[] }> {
  const cache = options.cache ?? vendorCache(root);
  const vendored = readVendor(root);
  if (!vendored.length) throw new Error("vendor: no manifests in vendor/");
  const fetched = [];
  for (const { id, manifest } of vendored) fetched.push({ id, manifest, files: await fetchVendor(manifest, platform, cache, options.download) });

  const dir = path.join(serverDir, "vendor");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const staged = [];
  for (const { id, manifest, files } of fetched) {
    const into = path.join(dir, id);
    fs.mkdirSync(into);
    const put: string[] = [];
    const copy = (from: string, name: string) => {
      const to = path.join(into, name);
      if (fs.existsSync(to)) throw new Error(`vendor: ${manifest.name} stages ${name} twice`);
      fs.copyFileSync(from, to);
      fs.chmodSync(to, fs.statSync(from).mode & 0o755);
      put.push(name);
    };
    for (const { file, path: at } of files) {
      if (!file.archive) {
        copy(at, path.basename(at));
        continue;
      }
      const real = fs.realpathSync(at);
      for (const pattern of file.keep!) {
        const found = matching(at, pattern);
        if (!found.length) throw new Error(`vendor: ${manifest.name} ${fileName(file.url)} has no ${pattern}`);
        for (const entry of found) {
          // A kept link is staged as the file it names, under the link's name; it must name a file in the same archive.
          const resolved = fs.realpathSync(entry);
          if (!resolved.startsWith(real + path.sep) || !fs.statSync(resolved).isFile()) throw new Error(`vendor: ${manifest.name} ${pattern} is not a file inside the archive`);
          copy(resolved, path.basename(entry));
        }
      }
    }
    for (const needed of [manifest.main, manifest.licenceFile])
      if (!put.includes(needed)) throw new Error(`vendor: ${manifest.name} staged no ${needed}`);
    fs.copyFileSync(path.join(root, "vendor", `${id}.json`), path.join(dir, `${id}.json`));
    staged.push({ id, main: path.join(into, manifest.main), licence: path.join(into, manifest.licenceFile), files: put.sort() });
  }
  return { dir, staged };
}
