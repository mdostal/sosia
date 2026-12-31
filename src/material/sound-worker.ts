// One queue for local sound work. The separate file lock lets normal twin
// reads and writes continue while another process waits its turn.
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { setTimeout as pause } from "node:timers/promises";
import type { Turn } from "../recordings.ts";
import { ReadError } from "./read.ts";

export class SoundError extends ReadError {
  readonly retryable: boolean;
  constructor(message: string, retryable = false) { super(message); this.retryable = retryable; }
}
export class SoundChanged extends SoundError {
  constructor() { super("Recording changed. Read again.", true); }
}
export const alive = (pid: number) => {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
};
export function cleanSoundScratch(home: string): string[] {
  if (!fs.existsSync(home)) return [];
  const removed: string[] = [];
  let locked = false;
  try { locked = alive(JSON.parse(fs.readFileSync(path.join(home, ".sound.lock"), "utf8")).pid); } catch {}
  const referenced = new Set<string>();
  for (const name of fs.readdirSync(home).filter(n => /^\.pending-sound-[a-f0-9]{64}$/.test(n))) {
    try { referenced.add(JSON.parse(fs.readFileSync(path.join(home, name), "utf8")).hash); } catch {}
  }
  for (const name of fs.readdirSync(home)) {
    const match = /^\.decode-(\d+)-/.exec(name);
    const progress = /^\.speech-([a-f0-9]{64})\.json$/.exec(name);
    const legacy = /^\.decode-[A-Za-z0-9]{6}$/.test(name) || /^\.speech-[a-f0-9]{64}\.json\.part$/.test(name);
    if ((match && !alive(Number(match[1]))) || (!locked && (legacy || (progress && !referenced.has(progress[1]!))))) {
      fs.rmSync(path.join(home, name), { recursive: true, force: true });
      removed.push(name);
    }
  }
  return removed;
}
export const speechPath = (home: string, hash: string) => path.join(home, ".speech-" + hash + ".json");
export function dropProgress(home: string, hash: unknown) {
  if (typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash)) fs.rmSync(speechPath(home, hash), { force: true });
}
export function privateJson(file: string, value: unknown) {
  const work = fs.mkdtempSync(path.join(path.dirname(file), ".decode-" + process.pid + "-"));
  const part = path.join(work, "state.part");
  try {
    fs.writeFileSync(part, JSON.stringify(value), { mode: 0o600, flag: "wx" });
    fs.renameSync(part, file);
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
export async function soundHash(file: string) {
  const hash = createHash("sha256");
  for await (const bytes of fs.createReadStream(file)) { checkSoundStop(); hash.update(bytes); }
  return hash.digest("hex");
}
export function unchanged(file: string, before: fs.Stats) {
  const current = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!current?.isFile() || current.size !== before.size || current.mtimeMs !== before.mtimeMs
    || current.ino !== before.ino || current.dev !== before.dev) throw new SoundChanged();
}
export interface SoundWork { home: string; signal: AbortSignal; file: string | null; at: number; }
const scope = new AsyncLocalStorage<SoundWork>();
const jobs = new Set<{ home: string; controller: AbortController; done: Promise<unknown>; source?: AbortSignal }>();
let queue: Promise<unknown> = Promise.resolve();
export function soundStatus(home: string) {
  const job = [...jobs].find(j => j.home === path.resolve(home));
  return { running: !!job, file: active?.home === path.resolve(home) && active.file ? path.basename(active.file) : null, at: active?.home === path.resolve(home) ? active.at : 0 };
}
let active: SoundWork | null = null;
export function soundPosition(file: string, at: number) {
  const work = scope.getStore();
  if (work) { work.file = path.resolve(file); work.at = at; }
}
export function cancelSoundFile(home: string, file?: string) {
  if (active?.home !== path.resolve(home) || (file && active.file !== path.resolve(file))) return;
  for (const job of jobs) if (job.home === path.resolve(home)) {
    job.controller.abort(new SoundError("Folder choices changed. Read now to continue.", true));
  }
}
export function checkSoundStop() { scope.getStore()?.signal.throwIfAborted(); }

async function takeSoundLock(home: string, signal: AbortSignal): Promise<() => void> {
  const file = path.join(home, ".sound.lock");
  // Publish a fully written lock atomically; a crash cannot leave half JSON.
  const claim = path.join(home, ".decode-" + process.pid + "-" + randomUUID());
  fs.mkdirSync(claim, { mode: 0o700 });
  const ticket = path.join(claim, "lock");
  const token = randomUUID();
  fs.writeFileSync(ticket, JSON.stringify({ pid: process.pid, token }), { mode: 0o600 });
  try {
    for (;;) {
      signal.throwIfAborted();
      try {
        fs.linkSync(ticket, file);
        return () => {
          try { if (JSON.parse(fs.readFileSync(file, "utf8")).token === token) fs.unlinkSync(file); } catch {}
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      try {
        const old = fs.readFileSync(file, "utf8");
        const owner = JSON.parse(old);
        if (Number.isSafeInteger(owner.pid) && owner.pid > 0 && !alive(owner.pid)) {
          // All contenders for the same stale lock use the same exclusive claim.
          const reclaim = file + ".reap-" + owner.pid;
          try {
            fs.linkSync(ticket, reclaim);
            try { if (fs.readFileSync(file, "utf8") === old) fs.unlinkSync(file); }
            finally { fs.rmSync(reclaim, { force: true }); }
          } catch {
            try {
              const reaper = JSON.parse(fs.readFileSync(reclaim, "utf8")).pid;
              if (reaper > 0 && !alive(reaper)) fs.rmSync(reclaim, { force: true });
            } catch {}
          }
        }
      } catch {}
      await pause(100, undefined, { signal });
    }
  } finally { fs.rmSync(claim, { recursive: true, force: true }); }
}

let signalsInstalled = false;
function onSignal(signal: NodeJS.Signals) {
  const standalone = process.listenerCount(signal) === 1;
  for (const job of jobs) job.controller.abort();
  if (standalone) {
    void Promise.allSettled([...jobs].map(job => job.done)).then(() => {
      process.off("SIGINT", onInt); process.off("SIGTERM", onTerm);
      signalsInstalled = false;
      // Restore the OS signal behaviour only after private work and children are gone.
      if (!process.listenerCount(signal)) process.kill(process.pid, signal);
    });
  }
}
const onInt = () => onSignal("SIGINT");
const onTerm = () => onSignal("SIGTERM");

export function soundQueue<T>(home: string, run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  home = path.resolve(home);
  if (scope.getStore()?.home === home) return run();
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (!signalsInstalled) {
    process.on("SIGINT", onInt); process.on("SIGTERM", onTerm); signalsInstalled = true;
  }
  const job = { home, controller, source: signal, done: Promise.resolve() as Promise<unknown> };
  const result = queue.catch(() => {}).then(async () => {
    controller.signal.throwIfAborted();
    if (!fs.existsSync(home)) return run();
    cleanSoundScratch(home);
    const release = await takeSoundLock(home, controller.signal);
    const work: SoundWork = { home, signal: controller.signal, file: null, at: 0 };
    try { active = work; return await scope.run(work, run); }
    finally { active = null; release(); }
  });
  job.done = result;
  jobs.add(job);
  queue = result.catch(() => {});
  void result.finally(() => {
    jobs.delete(job);
    signal?.removeEventListener("abort", abort);
    if (!jobs.size) {
      process.off("SIGINT", onInt); process.off("SIGTERM", onTerm); signalsInstalled = false;
    }
  }).catch(() => {});
  return result;
}
export async function stopSound(home?: string, source?: AbortSignal) {
  const matching = [...jobs].filter(j => !home || j.home === path.resolve(home) || (source && j.source === source));
  for (const job of matching) job.controller.abort();
  await Promise.allSettled(matching.map(j => j.done));
}

/** Child output never goes to logs or errors. Kill the entire process group on Unix. */
export async function local(program: string, args: string[], timeout = 1800000): Promise<string> {
  const signal = scope.getStore()?.signal;
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { windowsHide: true, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "ignore"] });
    let stdout = "";
    let stopped = false;
    let hard: ReturnType<typeof setTimeout> | undefined;
    const kill = (how: NodeJS.Signals) => {
      if (!child.pid) return;
      try { process.platform === "win32" ? child.kill(how) : process.kill(-child.pid, how); } catch {}
    };
    const stop = () => {
      if (stopped) return;
      stopped = true;
      kill("SIGTERM");
      hard = setTimeout(() => kill("SIGKILL"), 2000);
    };
    const timer = setTimeout(stop, timeout);
    signal?.addEventListener("abort", stop, { once: true });
    child.stdout.on("data", (bytes: Buffer) => {
      // Only ffprobe uses stdout. Whisper writes private JSON, with -np.
      if (stdout.length < 1024 * 1024) stdout += bytes.toString();
      else stop();
    });
    let failed: Error | undefined;
    child.on("error", error => { failed = error; });
    child.on("close", code => {
      clearTimeout(timer);
      if (hard) clearTimeout(hard);
      signal?.removeEventListener("abort", stop);
      if (signal?.aborted || stopped) reject(new SoundError("Reading stopped. Read again to continue.", true));
      else if (failed || code !== 0) reject(new SoundError("This file could not be read.", path.basename(program).startsWith("whisper") || (failed as NodeJS.ErrnoException | undefined)?.code === "ENOENT"));
      else resolve(stdout);
    });
  });
}

function executable(home: string, name: string): string | null {
  const names = process.platform === "win32" ? [name + ".exe", name] : [name];
  const dirs = [path.join(home, "tools"), ...(process.env.PATH ?? "").split(path.delimiter).filter(Boolean), "/opt/homebrew/bin", "/usr/local/bin"];
  for (const dir of dirs) for (const base of names) {
    const file = path.resolve(dir, base);
    try { if (fs.statSync(file).isFile()) { fs.accessSync(file, fs.constants.X_OK); return file; } } catch {}
  }
  return null;
}
export function speechTools(home: string) {
  const ffprobe = executable(home, "ffprobe"), ffmpeg = executable(home, "ffmpeg"), whisper = executable(home, "whisper-cli");
  const model = path.join(home, "speech.bin");
  const missing = [
    ...(!ffprobe || !ffmpeg ? ["FFmpeg (includes the sound reader)"] : []),
    ...(!whisper ? ["whisper.cpp (the local speech reader)"] : []),
    ...(!fs.statSync(model, { throwIfNoEntry: false })?.isFile() ? ["a local speech model at " + model] : []),
  ];
  if (missing.length) {
    const setup = process.platform === "darwin" ? "On macOS, install FFmpeg and whisper.cpp with Homebrew: brew install ffmpeg whisper-cpp."
      : process.platform === "win32" ? "On Windows, install FFmpeg with winget install Gyan.FFmpeg, and unpack the Windows whisper.cpp release into the tools folder."
      : "On Linux, install FFmpeg with your system's package manager (apt install ffmpeg, dnf install ffmpeg, or pacman -S ffmpeg), and unpack a compatible whisper.cpp release into the tools folder.";
    throw new SoundError("Waiting for: " + missing.join("; ") + ". " + setup
      + " Local tool folder: " + path.join(home, "tools") + ". Get a GGML .bin speech model from whisper.cpp's model page (https://github.com/ggml-org/whisper.cpp/tree/master/models), and save it as " + model + ". Nothing is downloaded by Sosia.", true);
  }
  return { ffprobe: ffprobe!, ffmpeg: ffmpeg!, whisper: whisper!, model };
}

const chunk = 300;
const input = ["-v", "error", "-protocol_whitelist", "file", "-format_whitelist", "ogg,mov,mp4,m4a,3gp,3g2,mj2,mp3,wav,matroska,webm"];
export interface Media { date: string; duration: number; hash: string }
type Tools = ReturnType<typeof speechTools>;

export async function inspectSound(file: string, stat: fs.Stats, hash: string, tools: Tools): Promise<Media> {
  const info = JSON.parse(await local(tools.ffprobe, [...input, "-select_streams", "a:0", "-show_entries", "stream=codec_type,duration:format=duration:format_tags=creation_time", "-of", "json", file], 20000));
  if (!info.streams?.some((s: { codec_type: string }) => s.codec_type === "audio")) throw new SoundError("This file has no sound track.");
  const format = info.format;
  const duration = Number(format?.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new SoundError("Cannot tell how long this recording is.");
  const start = Date.parse(format.tags?.creation_time);
  return { date: Number.isFinite(start) ? new Date(start).toISOString() : stat.mtime.toISOString(), duration, hash };
}
export async function transcribeSound(home: string, file: string, stat: fs.Stats, media: Media, work: string, tools: Tools, validate: () => void): Promise<Turn[]> {
  const progress = speechPath(home, media.hash);
  const state: { next: number; turns: Turn[] } = fs.existsSync(progress)
    ? JSON.parse(fs.readFileSync(progress, "utf8")) : { next: 0, turns: [] };
  const wav = path.join(work, "audio.wav"), out = path.join(work, "words");
  for (let at = state.next; at < media.duration; at += chunk) {
    checkSoundStop();
    unchanged(file, stat);
    soundPosition(file, at);
    await local(tools.ffmpeg, [...input, "-nostdin", "-y", "-ss", String(at), "-i", file, "-t", String(chunk), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav]);
    if (fs.statSync(wav).size > 44) {
      await local(tools.whisper, ["-m", tools.model, "-f", wav, "-l", "auto", "-t", "2", "-np", "-oj", "-of", out]);
      const result = JSON.parse(fs.readFileSync(out + ".json", "utf8"));
      fs.unlinkSync(out + ".json");
      for (const segment of result.transcription) {
        const ms = segment.offsets.from, text = segment.text.trim();
        if (!text) continue;
        if (!Number.isFinite(ms) || ms < 0 || ms > chunk * 1000) throw new SoundError("Missing or invalid speech time.");
        state.turns.push({ atSeconds: Math.min(media.duration, at + Math.floor(ms / 1000)), speaker: "Voice " + (state.turns.length + 1), text });
      }
    }
    unchanged(file, stat);
    checkSoundStop();
    validate();
    state.next = at + chunk;
    privateJson(progress, state);
  }
  if (!state.turns.length) throw new SoundError("No speech found in this recording.");
  return state.turns;
}


export function trackSound(home: string, file: string, stat: fs.Stats, archive: boolean, hash: string): string {
  const marker = path.join(home, ".pending-sound-" + createHash("sha256").update(file).digest("hex"));
  try {
    const old = JSON.parse(fs.readFileSync(marker, "utf8"));
    if (old.hash !== hash) dropProgress(home, old.hash);
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  privateJson(marker, { file, size: stat.size, mtimeMs: stat.mtimeMs, archived: archive, hash });
  return marker;
}
export async function stageSoundArchive(file: string, work: string): Promise<string> {
  const staged = path.join(work, "archive");
  await pipeline(fs.createReadStream(file), fs.createWriteStream(staged, { flags: "wx", mode: 0o600 }), {
    signal: scope.getStore()?.signal,
  });
  return staged;
}
