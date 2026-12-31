// One-click setup for local speech transcription tools (story rt-24, PANT-4741).
// Downloads pinned, CPU-only whisper.cpp (with its shared libraries), a small
// multilingual GGML speech model (ggml-small.bin), and LGPL FFmpeg (where
// available) into the twin's tools/ folder (which backups leave out).
// On Apple silicon the same button also downloads static whisper.cpp and
// static FFmpeg and ffprobe. No Homebrew and no terminal. Intel Macs have no
// pinned tools. Windows downloads are pinned and were not tried on a real
// Windows computer; Add says so.
// Nothing is ever downloaded without the owner's click. Every download is
// bounded by its pinned size and a 60s stall limit, verified against its pinned
// SHA-256, and smoke-tested in staging before anything is moved into tools/;
// any failure leaves nothing half-made behind.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export type SpeechItemId = "whisper" | "model" | "ffmpeg";
export type SpeechArchiveFormat = "file" | "tar.gz" | "tar.xz" | "zip";

export interface SpeechExtractRule {
  /** Base filename to match inside the archive (e.g. "ffmpeg", "ffprobe"). */
  match: string;
  /** Relative path to write inside tools/ (e.g. "ffmpeg"). */
  target: string;
  executable?: boolean;
}

export interface SpeechBundleRule {
  /** Subdirectory inside tools/ to place the executable and its shared libraries (e.g. "whisper"). */
  subdir: string;
  /** Required executable filename inside the bundle (e.g. "whisper-cli"). */
  required: string;
  /** Predicate for filenames to keep (executable + shared libs/DLLs; leaves out tests and unrelated tools). */
  keep: (name: string) => boolean;
}

export interface SpeechSmokeCheck {
  /** Relative path inside staging outDir / tools/ (e.g. "whisper/whisper-cli", "ffmpeg"). */
  bin: string;
  args: string[];
}

export interface SpeechManifestEntry {
  id: SpeechItemId;
  name: string;
  url: string;
  source: string;
  sizeBytes: number;
  licence: string;
  sha256: string;
  format: SpeechArchiveFormat;
  /** For format === "file": target filename inside tools/. */
  target?: string;
  executable?: boolean;
  /** For archive formats: individual files to extract into tools/. */
  extract?: SpeechExtractRule[];
  /** For archive formats: keep an executable together with its shared libraries and symlinks in a subdir. */
  bundle?: SpeechBundleRule;
  /** Programs to run once in staging before moving anything into tools/. */
  smoke?: SpeechSmokeCheck[];
  /** Further pinned files for this same item (one licence, one row). */
  extra?: SpeechExtraDownload[];
}

export interface SpeechExtraDownload {
  url: string;
  sizeBytes: number;
  sha256: string;
  format: SpeechArchiveFormat;
  extract?: SpeechExtractRule[];
}

export interface SpeechManifest {
  /** Keyed by `${platform}-${arch}` (e.g. "linux-x64", "darwin-arm64", "win32-x64"). */
  platforms: Record<string, SpeechManifestEntry[]>;
  /** Plain-language steps for parts that cannot be downloaded automatically on a platform. */
  manualSteps?: Record<string, string[]>;
}

export interface SpeechSetupItem {
  id: SpeechItemId;
  name: string;
  url: string;
  source: string;
  sizeBytes: number;
  licence: string;
  sha256: string;
  installed: boolean;
}

export interface SpeechSetupStatus {
  ready: boolean;
  platform: string;
  arch: string;
  toolsDir: string;
  items: SpeechSetupItem[];
  totalBytes: number;
  manualSteps: string[];
  /** Plain line when this platform's download path has not been run on a real computer of that kind. */
  notTried: string | null;
  running: boolean;
  stage: string | null;
  error: string | null;
}

export class SpeechSetupError extends Error {
  readonly code: "checksum" | "network" | "extract" | "verify" | "unsupported" | "busy";
  constructor(code: SpeechSetupError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

const keepWhisperLinux = (name: string): boolean =>
  name === "whisper-cli" || /^lib(whisper|ggml[^/]*)\.so(\.\d+)*$/.test(name);

const keepWhisperWin = (name: string): boolean =>
  /^whisper-cli\.exe$/i.test(name) || /\.dll$/i.test(name);

const GGML_SMALL_MODEL: SpeechManifestEntry = {
  id: "model",
  name: "Whisper small speech model (ggml-small.bin)",
  url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
  source: "huggingface.co/ggerganov/whisper.cpp",
  sizeBytes: 487601967,
  licence: "MIT",
  sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
  format: "file",
  target: "speech.bin",
  executable: false,
};

const WINDOWS_NOT_TRIED = "This Windows path has not been tried on a real Windows computer.";

/** Static whisper-cli for Apple silicon. MIT, links only the system libraries. */
const MAC_ARM64_WHISPER: SpeechManifestEntry = {
  id: "whisper",
  name: "whisper.cpp (static, macOS Apple silicon)",
  url: "https://github.com/inference-gateway/binaries/releases/download/v0.7.0/whisper-cli-darwin-arm64",
  source: "github.com/inference-gateway/binaries",
  sizeBytes: 2569728,
  licence: "MIT",
  sha256: "12dd381a380b1fae3041274b419b1d8f12f3bba4da44c019350390efbfb5ce26",
  format: "file",
  target: "whisper-cli",
  executable: true,
  smoke: [{ bin: "whisper-cli", args: ["--help"] }],
};

/** evermeet.cx static FFmpeg 9.1 for Apple silicon. Built with --enable-gpl and libx264, so the licence is GPL-2.0-or-later, not the Linux LGPL build. */
const MAC_ARM64_FFMPEG: SpeechManifestEntry = {
  id: "ffmpeg",
  name: "FFmpeg and ffprobe (GPL static build, macOS Apple silicon)",
  url: "https://evermeet.cx/ffmpeg/ffmpeg-9.1.zip",
  source: "evermeet.cx/ffmpeg",
  sizeBytes: 26555632,
  licence: "GPL-2.0-or-later",
  sha256: "9962f7b3c01af9ac89673c91df9ef998343a280ac0857c295e2d2a301820598a",
  format: "zip",
  extract: [{ match: "ffmpeg", target: "ffmpeg", executable: true }],
  extra: [
    {
      url: "https://evermeet.cx/ffmpeg/ffprobe-9.1.zip",
      sizeBytes: 26451133,
      sha256: "fe81b028c213d6387a5c6b315692b3ceddcd31eb6dae55bbcae257a862573918",
      format: "zip",
      extract: [{ match: "ffprobe", target: "ffprobe", executable: true }],
    },
  ],
  smoke: [
    { bin: "ffmpeg", args: ["-version"] },
    { bin: "ffprobe", args: ["-version"] },
  ],
};

/**
 * Default pinned releases (CPU-only, no NVIDIA, no CUDA).
 * Linux and Windows FFmpeg is an end-of-month LGPL-2.1+ static build (BtbN/FFmpeg-Builds).
 * Apple silicon downloads whisper.cpp, FFmpeg and ffprobe. No Homebrew and no terminal.
 * Intel Macs have no pinned tools. Windows downloads are pinned, and were not tried on a real Windows computer.
 */
export const DEFAULT_SPEECH_MANIFEST: SpeechManifest = {
  platforms: {
    "linux-x64": [
      {
        id: "whisper",
        name: "whisper.cpp (b5907, Linux x64 CPU)",
        url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-ubuntu-x64.tar.gz",
        source: "github.com/ggml-org/whisper.cpp",
        sizeBytes: 10413708,
        licence: "MIT",
        sha256: "a6199027fe5b4239c84171d2bca4c0ff44ec86a515494d5a39b237b212d429bd",
        format: "tar.gz",
        bundle: { subdir: "whisper", required: "whisper-cli", keep: keepWhisperLinux },
        smoke: [{ bin: "whisper/whisper-cli", args: ["--help"] }],
      },
      GGML_SMALL_MODEL,
      {
        id: "ffmpeg",
        name: "FFmpeg (LGPL static build, Linux x64)",
        url: "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-N-129410-g7deb6639f9-linux64-lgpl.tar.xz",
        source: "github.com/FFmpeg-Builds/FFmpeg-Builds",
        sizeBytes: 59016164,
        licence: "LGPL-2.1+",
        sha256: "0b657db17dd40917b19e8cf79a5c8808f15f1d9c21150d731df4fd9bb6ecba8b",
        format: "tar.xz",
        extract: [
          { match: "ffmpeg", target: "ffmpeg", executable: true },
          { match: "ffprobe", target: "ffprobe", executable: true },
        ],
        smoke: [
          { bin: "ffmpeg", args: ["-version"] },
          { bin: "ffprobe", args: ["-version"] },
        ],
      },
    ],
    "linux-arm64": [
      {
        id: "whisper",
        name: "whisper.cpp (b5907, Linux ARM64 CPU)",
        url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-ubuntu-arm64.tar.gz",
        source: "github.com/ggml-org/whisper.cpp",
        sizeBytes: 4623550,
        licence: "MIT",
        sha256: "da2e86ac058e1db0281167355428665b82c0d92e4506d186a3894bec55ceefef",
        format: "tar.gz",
        bundle: { subdir: "whisper", required: "whisper-cli", keep: keepWhisperLinux },
        smoke: [{ bin: "whisper/whisper-cli", args: ["--help"] }],
      },
      GGML_SMALL_MODEL,
      {
        id: "ffmpeg",
        name: "FFmpeg (LGPL static build, Linux ARM64)",
        url: "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-N-129410-g7deb6639f9-linuxarm64-lgpl.tar.xz",
        source: "github.com/FFmpeg-Builds/FFmpeg-Builds",
        sizeBytes: 50838712,
        licence: "LGPL-2.1+",
        sha256: "ec1a54062d3a9e0b7ac4ce8955292ad555a7b279b3c4ceb576784339630de9b3",
        format: "tar.xz",
        extract: [
          { match: "ffmpeg", target: "ffmpeg", executable: true },
          { match: "ffprobe", target: "ffprobe", executable: true },
        ],
        smoke: [
          { bin: "ffmpeg", args: ["-version"] },
          { bin: "ffprobe", args: ["-version"] },
        ],
      },
    ],
    "darwin-arm64": [MAC_ARM64_WHISPER, GGML_SMALL_MODEL, MAC_ARM64_FFMPEG],
    "darwin-x64": [GGML_SMALL_MODEL],
    "win32-x64": [
      {
        id: "whisper",
        name: "whisper.cpp (b5907, Windows x64 CPU)",
        url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
        source: "github.com/ggml-org/whisper.cpp",
        sizeBytes: 9168428,
        licence: "MIT",
        sha256: "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
        format: "zip",
        bundle: { subdir: "whisper", required: "whisper-cli.exe", keep: keepWhisperWin },
        smoke: [{ bin: "whisper/whisper-cli.exe", args: ["--help"] }],
      },
      GGML_SMALL_MODEL,
      {
        id: "ffmpeg",
        name: "FFmpeg (LGPL static build, Windows x64)",
        url: "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-N-129410-g7deb6639f9-win64-lgpl.zip",
        source: "github.com/FFmpeg-Builds/FFmpeg-Builds",
        sizeBytes: 179511176,
        licence: "LGPL-2.1+",
        sha256: "b63089a6e0f4f5d15f5e7f84b230277dedbe1d5db23f0ab0b21200589ce58237",
        format: "zip",
        extract: [
          { match: "ffmpeg.exe", target: "ffmpeg.exe", executable: true },
          { match: "ffprobe.exe", target: "ffprobe.exe", executable: true },
        ],
        smoke: [
          { bin: "ffmpeg.exe", args: ["-version"] },
          { bin: "ffprobe.exe", args: ["-version"] },
        ],
      },
    ],
    "win32-arm64": [
      {
        id: "whisper",
        name: "whisper.cpp (b5907, Windows ARM64 CPU)",
        url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-win-cpu-arm64.zip",
        source: "github.com/ggml-org/whisper.cpp",
        sizeBytes: 4379517,
        licence: "MIT",
        sha256: "4e522946827dcbc517d3cd7ee8d6cfe760e8143076924ac8513622694aa3ccfd",
        format: "zip",
        bundle: { subdir: "whisper", required: "whisper-cli.exe", keep: keepWhisperWin },
        smoke: [{ bin: "whisper/whisper-cli.exe", args: ["--help"] }],
      },
      GGML_SMALL_MODEL,
      {
        id: "ffmpeg",
        name: "FFmpeg (LGPL static build, Windows ARM64)",
        url: "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-N-129410-g7deb6639f9-winarm64-lgpl.zip",
        source: "github.com/FFmpeg-Builds/FFmpeg-Builds",
        sizeBytes: 126895775,
        licence: "LGPL-2.1+",
        sha256: "7dd0f81049fa503032bf023df39bf994c803db22c0ac94d6818f6124d99ca557",
        format: "zip",
        extract: [
          { match: "ffmpeg.exe", target: "ffmpeg.exe", executable: true },
          { match: "ffprobe.exe", target: "ffprobe.exe", executable: true },
        ],
        smoke: [
          { bin: "ffmpeg.exe", args: ["-version"] },
          { bin: "ffprobe.exe", args: ["-version"] },
        ],
      },
    ],
  },
  manualSteps: {
    "darwin-x64": ["This Intel Mac has no pinned FFmpeg or whisper.cpp download. The one-button setup is for Apple silicon."],
  },
};

function hasExecutable(home: string, name: string, platform: string = process.platform): boolean {
  const names = platform === "win32" ? [name + ".exe", name] : [name];
  const dirs = [
    path.join(home, "tools"),
    path.join(home, "tools", "whisper"),
    ...(process.env.PATH ?? "").split(path.delimiter).filter(Boolean),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
  for (const dir of dirs) {
    for (const base of names) {
      const file = path.resolve(dir, base);
      try {
        if (fs.statSync(file).isFile()) {
          if (platform !== "win32") fs.accessSync(file, fs.constants.X_OK);
          return true;
        }
      } catch {}
    }
  }
  return false;
}

function hasModel(home: string): boolean {
  return Boolean(
    fs.statSync(path.join(home, "tools", "speech.bin"), { throwIfNoEntry: false })?.isFile()
      || fs.statSync(path.join(home, "speech.bin"), { throwIfNoEntry: false })?.isFile(),
  );
}

function isItemInstalled(home: string, id: SpeechItemId, platform: string = process.platform): boolean {
  if (id === "whisper") return hasExecutable(home, "whisper-cli", platform);
  if (id === "ffmpeg") return hasExecutable(home, "ffmpeg", platform) && hasExecutable(home, "ffprobe", platform);
  return hasModel(home);
}

const alivePid = (pid: number): boolean => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
};

/** Removes leftover `tools.making-<pid>-*` staging folders left by a crashed setup. */
export function cleanSpeechSetupScratch(home: string): string[] {
  if (!fs.existsSync(home)) return [];
  const removed: string[] = [];
  for (const name of fs.readdirSync(home)) {
    const match = /^tools\.making-(\d+)-/.exec(name);
    if (match && !alivePid(Number(match[1]))) {
      fs.rmSync(path.join(home, name), { recursive: true, force: true });
      removed.push(name);
    }
  }
  return removed;
}

interface SetupState {
  running: boolean;
  stage: string | null;
  error: string | null;
  controller?: AbortController;
  promise?: Promise<SpeechSetupStatus>;
}

const states = new Map<string, SetupState>();

function stateFor(home: string): SetupState {
  const key = path.resolve(home);
  let state = states.get(key);
  if (!state) {
    state = { running: false, stage: null, error: null };
    states.set(key, state);
  }
  return state;
}

export interface SpeechSetupOptions {
  platform?: string;
  arch?: string;
  manifest?: SpeechManifest;
  signal?: AbortSignal;
  /** Stall timeout in milliseconds (default 60_000). */
  stallTimeoutMs?: number;
}

/**
 * Returns what is installed, what will be downloaded, from where, how big it
 * is, and the licences. Never downloads anything.
 */
export function speechSetupStatus(home: string, opts: SpeechSetupOptions = {}): SpeechSetupStatus {
  const platform = opts.platform ?? process.platform;
  const arch = opts.arch ?? process.arch;
  const key = `${platform}-${arch}`;
  const manifest = opts.manifest ?? DEFAULT_SPEECH_MANIFEST;
  const entries = manifest.platforms[key] ?? [];
  const state = stateFor(home);

  const items: SpeechSetupItem[] = entries.map((entry) => ({
    id: entry.id,
    name: entry.name,
    url: entry.url,
    source: entry.source,
    sizeBytes: entry.sizeBytes,
    licence: entry.licence,
    sha256: entry.sha256,
    installed: isItemInstalled(home, entry.id, platform),
  }));

  const hasWhisper = isItemInstalled(home, "whisper", platform);
  const hasFfmpeg = isItemInstalled(home, "ffmpeg", platform);
  const modelReady = isItemInstalled(home, "model", platform);
  const ready = hasWhisper && hasFfmpeg && modelReady;

  const missingManual: string[] = [];
  if (!ready) {
    const manual = manifest.manualSteps?.[key] ?? [];
    for (const step of manual) {
      if (!hasWhisper || !hasFfmpeg) missingManual.push(step);
    }
    if (!entries.length && !manual.length) {
      missingManual.push(`No automatic download is listed for ${key}. Install FFmpeg, whisper-cli, and a GGML speech model into ${path.join(home, "tools")}.`);
    }
  }

  const bytes = (entry: SpeechManifestEntry) =>
    entry.sizeBytes + (entry.extra ?? []).reduce((sum, part) => sum + part.sizeBytes, 0);
  const itemsWithBytes = items.map((item, index) => ({ ...item, sizeBytes: bytes(entries[index]!) }));
  const totalBytes = itemsWithBytes.filter((item) => !item.installed).reduce((sum, item) => sum + item.sizeBytes, 0);

  return {
    ready,
    platform,
    arch,
    toolsDir: path.join(home, "tools"),
    items: itemsWithBytes,
    totalBytes,
    manualSteps: missingManual,
    notTried: platform === "win32" ? WINDOWS_NOT_TRIED : null,
    running: state.running,
    stage: state.stage,
    error: state.error,
  };
}

function allowedUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SpeechSetupError("network", "The download address is not valid.");
  }
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "::1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new SpeechSetupError("network", "Sosia only downloads tools over HTTPS.");
  }
  return url;
}

async function downloadAndVerify(
  entry: SpeechManifestEntry,
  dest: string,
  signal: AbortSignal,
  stallTimeoutMs = 60_000,
  onPart: (part: number) => void = () => {},
): Promise<void> {
  const url = allowedUrl(entry.url);
  const dlController = new AbortController();
  const onParentAbort = () => dlController.abort(signal.reason);
  if (signal.aborted) dlController.abort(signal.reason);
  signal.addEventListener("abort", onParentAbort, { once: true });

  let failReason: SpeechSetupError | null = null;
  let stallTimer: ReturnType<typeof setTimeout> | undefined;
  const resetStall = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      failReason = new SpeechSetupError("network", `The download for ${entry.name} stalled. Nothing was kept.`);
      dlController.abort();
    }, stallTimeoutMs);
  };

  try {
    resetStall();
    let response: Response;
    try {
      response = await fetch(url, { signal: dlController.signal, redirect: "follow" });
    } catch {
      if (failReason) throw failReason;
      throw new SpeechSetupError("network", `Could not reach ${entry.source}. Check your connection and try again. Nothing was kept.`);
    }
    if (!response.ok || !response.body) {
      throw new SpeechSetupError("network", `Download failed from ${entry.source} (status ${response.status}). Nothing was kept.`);
    }
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > entry.sizeBytes) {
      throw new SpeechSetupError("network", `The download for ${entry.name} was larger than expected. Nothing was kept.`);
    }

    const hash = createHash("sha256");
    const out = fs.createWriteStream(dest, { flags: "wx", mode: 0o600 });
    let received = 0;
    try {
      const body = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
      body.on("data", (chunk: Buffer) => {
        resetStall();
        received += chunk.length;
        if (received > entry.sizeBytes) {
          failReason = new SpeechSetupError("network", `The download for ${entry.name} was larger than expected. Nothing was kept.`);
          dlController.abort();
          return;
        }
        hash.update(chunk);
        onPart(received / entry.sizeBytes);
      });
      await pipeline(body, out, { signal: dlController.signal });
    } catch (error) {
      if (failReason) throw failReason;
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (code === "ENOSPC" || code === "EDQUOT") throw new SpeechSetupError("network", `There is not enough room on this disk for ${entry.name}. Nothing was kept.`);
      throw new SpeechSetupError("network", `The connection broke while downloading ${entry.name}. Nothing was kept.`);
    }

    const actual = hash.digest("hex").toLowerCase();
    if (actual !== entry.sha256.toLowerCase()) {
      throw new SpeechSetupError("checksum", `The download for ${entry.name} did not match its expected checksum. Nothing was kept.`);
    }
  } finally {
    if (stallTimer) clearTimeout(stallTimer);
    signal.removeEventListener("abort", onParentAbort);
  }
}

function runCommand(cmd: string, args: string[], cwd: string, timeoutMs = 60_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      reject(new Error(`${cmd} timed out`));
    }, timeoutMs);
    child.stderr.on("data", (chunk: Buffer) => { if (stderr.length < 4096) stderr += chunk.toString(); });
    child.on("error", (err) => { clearTimeout(timer); reject(err); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `${cmd} exited with code ${code}`));
    });
  });
}

function findRegularFile(root: string, baseName: string): string | null {
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && entry.name === baseName) return full;
    }
  }
  return null;
}

/**
 * Walks `extractDir` and copies every file or relative same-directory symlink
 * matching `bundle.keep(name)` into `outDir/<bundle.subdir>/`.
 */
function collectBundle(extractDir: string, outDir: string, bundle: SpeechBundleRule): void {
  const destDir = path.join(outDir, bundle.subdir);
  fs.mkdirSync(destDir, { recursive: true, mode: 0o700 });
  let foundRequired = false;

  const stack = [extractDir];
  while (stack.length) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!bundle.keep(entry.name)) continue;

      const dest = path.join(destDir, entry.name);
      if (entry.isSymbolicLink()) {
        const linkTarget = fs.readlinkSync(full);
        // Only allow plain same-directory relative symlinks (e.g. libwhisper.so.1 -> libwhisper.so.1.7.6)
        if (path.isAbsolute(linkTarget) || linkTarget.includes("/") || linkTarget.includes("\\") || linkTarget === ".." || linkTarget === ".") {
          continue;
        }
        if (!fs.existsSync(dest)) fs.symlinkSync(linkTarget, dest);
      } else if (entry.isFile()) {
        fs.copyFileSync(full, dest);
        fs.chmodSync(dest, entry.name === bundle.required || entry.name.endsWith(".so") || /\.so\.\d+/.test(entry.name) ? 0o755 : 0o644);
        if (entry.name === bundle.required) foundRequired = true;
      }
    }
  }

  if (!foundRequired) {
    throw new SpeechSetupError("extract", `Expected ${bundle.required} inside the archive, but it was not there. Nothing was kept.`);
  }
}

async function unpackEntry(entry: SpeechManifestEntry, downloaded: string, unpackDir: string, outDir: string): Promise<void> {
  if (entry.format === "file") {
    const target = entry.target ?? path.basename(entry.url);
    const dest = path.join(outDir, target);
    fs.renameSync(downloaded, dest);
    fs.chmodSync(dest, entry.executable ? 0o755 : 0o600);
    return;
  }

  const extractDir = path.join(unpackDir, entry.id);
  fs.mkdirSync(extractDir, { recursive: true, mode: 0o700 });

  try {
    if (entry.format === "tar.gz") {
      await runCommand("tar", ["-xzf", downloaded, "-C", extractDir], extractDir);
    } else if (entry.format === "tar.xz") {
      try {
        await runCommand("tar", ["-xJf", downloaded, "-C", extractDir], extractDir);
      } catch {
        await runCommand(
          "python3",
          ["-c", "import sys, tarfile; tarfile.open(sys.argv[1], 'r:xz').extractall(sys.argv[2])", downloaded, extractDir],
          extractDir,
        );
      }
    } else if (entry.format === "zip") {
      if (process.platform === "win32") {
        await runCommand("tar", ["-xf", downloaded, "-C", extractDir], extractDir);
      } else {
        await runCommand("unzip", ["-q", "-o", downloaded, "-d", extractDir], extractDir);
      }
    }
  } catch {
    throw new SpeechSetupError("extract", `Could not unpack ${entry.name}. Nothing was kept.`);
  }

  if (entry.bundle) {
    collectBundle(extractDir, outDir, entry.bundle);
  }

  for (const rule of entry.extract ?? []) {
    const found = findRegularFile(extractDir, rule.match);
    if (!found) {
      throw new SpeechSetupError("extract", `Expected ${rule.match} inside ${entry.name}, but it was not there. Nothing was kept.`);
    }
    const dest = path.join(outDir, rule.target);
    fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
    fs.copyFileSync(found, dest);
    fs.chmodSync(dest, rule.executable ? 0o755 : 0o600);
  }
}

async function smokeTestEntry(entry: SpeechManifestEntry, outDir: string): Promise<void> {
  for (const check of entry.smoke ?? []) {
    const bin = path.join(outDir, check.bin);
    try {
      await runCommand(bin, check.args, path.dirname(bin), 15_000);
    } catch {
      throw new SpeechSetupError("verify", `${entry.name} did not start on this computer. Nothing was kept.`);
    }
  }
}

/**
 * Starts downloading, verifying, smoke-testing, and installing the missing
 * speech tools into `home/tools/`. Only called on the owner's explicit click.
 */
export function startSpeechSetup(home: string, opts: SpeechSetupOptions = {}): SpeechSetupStatus {
  const state = stateFor(home);
  if (state.running) return speechSetupStatus(home, opts);

  const current = speechSetupStatus(home, opts);
  if (current.ready) {
    state.error = null;
    state.stage = null;
    return current;
  }

  const platform = opts.platform ?? process.platform;
  const arch = opts.arch ?? process.arch;
  const key = `${platform}-${arch}`;
  const manifest = opts.manifest ?? DEFAULT_SPEECH_MANIFEST;
  const entries = (manifest.platforms[key] ?? []).filter((entry) => !isItemInstalled(home, entry.id, platform));

  if (!entries.length) {
    state.error = current.manualSteps[0] ?? "No automatic download is available for this system.";
    state.stage = null;
    return speechSetupStatus(home, opts);
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(opts.signal?.reason);
  if (opts.signal?.aborted) controller.abort(opts.signal.reason);
  opts.signal?.addEventListener("abort", onExternalAbort, { once: true });

  state.running = true;
  state.error = null;
  state.stage = "Starting setup…";
  state.controller = controller;

  const run = (async (): Promise<SpeechSetupStatus> => {
    const staging = path.join(home, `tools.making-${process.pid}-${randomBytes(4).toString("hex")}`);
    const outDir = path.join(staging, "out");
    const unpackDir = path.join(staging, "unpack");
    try {
      fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
      fs.mkdirSync(unpackDir, { recursive: true, mode: 0o700 });

      for (const entry of entries) {
        if (controller.signal.aborted) throw new SpeechSetupError("network", "Setup was stopped. Nothing was kept.");
        state.stage = `Downloading ${entry.name}…`;
        const downloaded = path.join(staging, `${entry.id}.download`);
        await downloadAndVerify(entry, downloaded, controller.signal, opts.stallTimeoutMs,
          (part) => { state.stage = `Downloading ${entry.name}: ${Math.floor(part * 100)}%`; });
        state.stage = `Unpacking ${entry.name}…`;
        await unpackEntry(entry, downloaded, unpackDir, outDir);
        for (const [index, part] of (entry.extra ?? []).entries()) {
          if (controller.signal.aborted) throw new SpeechSetupError("network", "Setup was stopped. Nothing was kept.");
          state.stage = `Downloading ${entry.name}…`;
          const extraFile = path.join(staging, `${entry.id}.extra-${index}`);
          await downloadAndVerify(
            { ...entry, url: part.url, sizeBytes: part.sizeBytes, sha256: part.sha256, format: part.format, extract: part.extract, bundle: undefined, target: undefined },
            extraFile,
            controller.signal,
            opts.stallTimeoutMs,
            (done) => { state.stage = `Downloading ${entry.name}: ${Math.floor(done * 100)}%`; },
          );
          state.stage = `Unpacking ${entry.name}…`;
          await unpackEntry(
            { ...entry, format: part.format, extract: part.extract, bundle: undefined, target: undefined },
            extraFile,
            unpackDir,
            outDir,
          );
        }
        state.stage = `Checking ${entry.name}…`;
        await smokeTestEntry(entry, outDir);
      }

      if (controller.signal.aborted) throw new SpeechSetupError("network", "Setup was stopped. Nothing was kept.");

      state.stage = "Installing into tools/…";
      const toolsDir = path.join(home, "tools");
      fs.mkdirSync(toolsDir, { recursive: true, mode: 0o700 });
      for (const name of fs.readdirSync(outDir)) {
        const src = path.join(outDir, name);
        const dest = path.join(toolsDir, name);
        fs.rmSync(dest, { recursive: true, force: true });
        fs.renameSync(src, dest);
      }
      state.stage = null;
      state.error = null;
    } catch (error) {
      state.error = error instanceof SpeechSetupError
        ? error.message
        : "Setup could not finish. Nothing was kept.";
      state.stage = null;
    } finally {
      opts.signal?.removeEventListener("abort", onExternalAbort);
      fs.rmSync(staging, { recursive: true, force: true });
      state.running = false;
      state.controller = undefined;
      state.promise = undefined;
    }
    return speechSetupStatus(home, opts);
  })();

  state.promise = run;
  return speechSetupStatus(home, opts);
}

/** Stops and joins any running speech setup (for app close, restore, or tests). */
export async function stopSpeechSetup(home?: string): Promise<void> {
  const target = home ? path.resolve(home) : null;
  const waiting: Promise<unknown>[] = [];
  for (const [key, state] of states) {
    if (target && key !== target) continue;
    state.controller?.abort();
    if (state.promise) waiting.push(state.promise);
  }
  await Promise.allSettled(waiting);
}

/** Awaits any in-flight setup for `home` (useful in tests). */
export async function waitForSpeechSetup(home: string): Promise<SpeechSetupStatus> {
  const state = stateFor(home);
  if (state.promise) return state.promise;
  return speechSetupStatus(home);
}
