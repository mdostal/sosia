// One queue for local sound work. The separate file lock lets normal twin
// reads and writes continue while another process waits its turn.
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { setTimeout as pause } from "node:timers/promises";
import { recordingPrint, type Turn } from "../recordings.ts";
import { BusyError } from "../lock.ts";
import { ReadError } from "./read.ts";

export class SoundError extends ReadError {
  readonly retryable: boolean;
  constructor(message: string, retryable = false) { super(message); this.retryable = retryable; }
}
export class SoundRefused extends SoundError {
  constructor() { super("This folder is no longer allowed."); }
}
export const unreadableSound = (error: unknown) => ["ENOENT", "EACCES", "EPERM", "EISDIR"].includes((error as NodeJS.ErrnoException)?.code ?? "");
export class SoundForgotten extends SoundError {
  constructor() { super("Recording forgotten."); }
}
/**
 * Refuses while a recording is being read. `unless` is for forgetting: this process's own reading may go on
 * when it reads something else, since it asks again what is forgotten before it writes. Another process never may.
 */
export function assertSoundIdle(home: string, unless?: "own" | ReadonlySet<string>) {
  let pid: unknown;
  try { pid = JSON.parse(fs.readFileSync(path.join(home, ".sound.lock"), "utf8"))?.pid; } catch { return; }
  if (!alive(pid as number)) return;
  if (pid === process.pid && unless && (unless === "own" || !readingOne(home, unless))) return;
  throw new BusyError(null);
}
/** Whether this process reads one of these recordings now. */
function readingOne(home: string, prints: ReadonlySet<string>): boolean {
  // By where the folder really is: a twin opened through a link is the same twin.
  if (!active?.file || !sameHome(active.home, home)) return false;
  // Not known yet which recording this is: it may be one of these.
  const { hash } = active;
  return hash === null || prints.has(hash) || prints.has(recordingPrint("transcript", hash));
}
/** Where a twin's folder really is, so one opened through a link is the same twin. */
export function homePlace(home: string): string {
  try { return fs.realpathSync(home); } catch { return path.resolve(home); }
}
const sameHome = (a: string, b: string): boolean => homePlace(a) === homePlace(b);
export class SoundChanged extends SoundError {
  constructor() { super("Recording changed. Read again.", true); }
}
export const alive = (pid: number) => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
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
export interface SoundWork { home: string; signal: AbortSignal; file: string | null; at: number; /** The recording being read; null until its bytes are known. */ hash: string | null; }
const scope = new AsyncLocalStorage<SoundWork>();
const jobs = new Set<{ home: string; controller: AbortController; done: Promise<unknown>; source?: AbortSignal }>();
let queue: Promise<unknown> = Promise.resolve();
export function soundStatus(home: string) {
  const mine = active && sameHome(active.home, home) ? active : null;
  return { running: [...jobs].some(j => sameHome(j.home, home)), file: mine?.file ? path.basename(mine.file) : null, at: mine?.at ?? 0 };
}
let active: SoundWork | null = null;
export function soundPosition(file: string, at: number) {
  const work = scope.getStore();
  if (work) { work.file = path.resolve(file); work.at = at; }
}
/** Says which recording the file being read holds; null while its bytes are still being read. */
export function soundKnown(hash: string | null) {
  const work = scope.getStore();
  if (work) work.hash = hash;
}
export async function cancelSoundFile(home: string, file?: string, reason: Error = new SoundRefused()) {
  const work = active;
  if (!work || !sameHome(work.home, home) || (file && work.file !== path.resolve(file))) return;
  const job = [...jobs].find(j => j.controller.signal === work.signal);
  if (job) {
    job.controller.abort(reason);
    await Promise.allSettled([job.done]);
  }
}
// A pending marker identifies the source without reading or retaining its words.
export async function cancelSoundPrints(home: string, prints: ReadonlySet<string>) {
  // Wait until it is known which recording is read: one that is not asked about goes on.
  while (active?.file && active.hash === null && sameHome(active.home, home)) await pause(20);
  if (readingOne(home, prints)) await cancelSoundFile(home, active!.file!, new SoundForgotten());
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
        const snapshot = fs.statSync(file);
        let owner: { pid?: number } = {};
        try { owner = JSON.parse(old) ?? {}; } catch {}
        const valid = Number.isSafeInteger(owner.pid) && owner.pid! > 0;
        if (valid ? !alive(owner.pid!) : Date.now() - snapshot.mtimeMs > 5000) {
          // All contenders for the same stale lock use the same exclusive claim.
          const reclaim = file + ".reap-" + (valid ? owner.pid : "invalid");
          try {
            fs.linkSync(ticket, reclaim);
            try {
              const current = fs.statSync(file);
              if (current.ino === snapshot.ino && current.mtimeMs === snapshot.mtimeMs && fs.readFileSync(file, "utf8") === old) fs.unlinkSync(file);
            }
            finally { fs.rmSync(reclaim, { force: true }); }
          } catch {
            try {
              const raw = fs.readFileSync(reclaim, "utf8"), stat = fs.statSync(reclaim);
              let reaper: number | undefined;
              try { reaper = JSON.parse(raw)?.pid; } catch {}
              const valid = Number.isSafeInteger(reaper) && reaper! > 0;
              if ((valid ? !alive(reaper!) : Date.now() - stat.mtimeMs > 5000)
                && fs.statSync(reclaim).ino === stat.ino && fs.readFileSync(reclaim, "utf8") === raw) fs.rmSync(reclaim, { force: true });
            } catch {}
          }
        }
      } catch {}
      await pause(100, undefined, { signal });
    }
  } finally { fs.rmSync(claim, { recursive: true, force: true }); }
}

export function soundQueue<T>(home: string, run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  home = path.resolve(home);
  const within = scope.getStore();
  if (within && sameHome(within.home, home)) return run();
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const job = { home, controller, source: signal, done: Promise.resolve() as Promise<unknown> };
  const result = queue.catch(() => {}).then(async () => {
    controller.signal.throwIfAborted();
    if (!fs.existsSync(home)) return run();
    cleanSoundScratch(home);
    const release = await takeSoundLock(home, controller.signal);
    const work: SoundWork = { home, signal: controller.signal, file: null, at: 0, hash: null };
    try { active = work; return await scope.run(work, run); }
    finally { active = null; release(); }
  });
  job.done = result;
  jobs.add(job);
  queue = result.catch(() => {});
  void result.finally(() => {
    jobs.delete(job);
    signal?.removeEventListener("abort", abort);
  }).catch(() => {});
  return result;
}
export async function stopSound(home?: string, source?: AbortSignal) {
  const matching = [...jobs].filter(j => !home || sameHome(j.home, home) || (source && j.source === source));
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
  const toolsModel = path.join(home, "tools", "speech.bin");
  const legacyModel = path.join(home, "speech.bin");
  const model = fs.statSync(toolsModel, { throwIfNoEntry: false })?.isFile() ? toolsModel : legacyModel;
  const hasModel = fs.statSync(model, { throwIfNoEntry: false })?.isFile();
  const missing = [
    ...(!ffprobe || !ffmpeg ? ["FFmpeg (includes the sound reader)"] : []),
    ...(!whisper ? ["whisper.cpp (the local speech reader)"] : []),
    ...(!hasModel ? ["a local speech model at " + legacyModel] : []),
  ];
  if (missing.length) {
    const setup = process.platform === "darwin" ? "On macOS, install FFmpeg and whisper.cpp with Homebrew: brew install ffmpeg whisper-cpp."
      : process.platform === "win32" ? "On Windows, install FFmpeg with winget install Gyan.FFmpeg, and unpack the Windows whisper.cpp release into the tools folder."
      : "On Linux, install FFmpeg with your system's package manager (apt install ffmpeg, dnf install ffmpeg, or pacman -S ffmpeg), and unpack a compatible whisper.cpp release into the tools folder.";
    throw new SoundError("Waiting for: " + missing.join("; ") + ". " + setup
      + " Local tool folder: " + path.join(home, "tools") + "." + (hasModel ? "" : " Get a GGML .bin speech model from whisper.cpp's model page (https://github.com/ggml-org/whisper.cpp/tree/master/models), and save it as " + legacyModel + ".") + " Nothing is downloaded by Sosia.", true);
  }
  return { ffprobe: ffprobe!, ffmpeg: ffmpeg!, whisper: whisper!, model };
}

const chunk = 300;
const input = ["-v", "error", "-protocol_whitelist", "file", "-format_whitelist", "ogg,mov,mp4,m4a,3gp,3g2,mj2,mp3,wav,matroska,webm"];
export interface Media { date: string; duration: number; hash: string }
type Tools = ReturnType<typeof speechTools>;

export async function inspectSound(file: string, stat: fs.Stats, hash: string, tools: Tools): Promise<Media> {
  const info = toolJson(await local(tools.ffprobe, [...input, "-select_streams", "a:0", "-show_entries", "stream=codec_type,duration:format=duration:format_tags=creation_time", "-of", "json", file], 20000));
  if (!Array.isArray(info?.streams) || !info.streams.every((s: { codec_type?: unknown } | null) => s && typeof s.codec_type === "string")) throw new SoundError("Invalid sound reader output.");
  if (!info.streams.some((s: { codec_type: string }) => s.codec_type === "audio")) throw new SoundError("This file has no sound track.");
  const format = info.format;
  const duration = Number(format?.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new SoundError("Cannot tell how long this recording is.");
  const start = Date.parse(format.tags?.creation_time);
  return { date: Number.isFinite(start) ? new Date(start).toISOString() : stat.mtime.toISOString(), duration, hash };
}
export async function transcribeSound(home: string, file: string, stat: fs.Stats, media: Media, work: string, tools: Tools, validate: () => void): Promise<Turn[]> {
  const progress = speechPath(home, media.hash);
  let state: { next: number; turns: Turn[] } = { next: 0, turns: [] };
  try {
    const saved = JSON.parse(fs.readFileSync(progress, "utf8"));
    if (Number.isFinite(saved.next) && saved.next >= 0 && Array.isArray(saved.turns)
      && saved.turns.every((t: Turn) => typeof t.text === "string" && typeof t.speaker === "string" && Number.isFinite(t.atSeconds))) state = saved;
    else dropProgress(home, media.hash);
  } catch { dropProgress(home, media.hash); }
  const wav = path.join(work, "audio.wav"), out = path.join(work, "words");
  for (let at = state.next; at < media.duration; at += chunk) {
    checkSoundStop();
    unchanged(file, stat);
    soundPosition(file, at);
    await local(tools.ffmpeg, [...input, "-nostdin", "-y", "-ss", String(at), "-i", file, "-t", String(chunk), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav]);
    if (fs.statSync(wav).size > 44) {
      await local(tools.whisper, ["-m", tools.model, "-f", wav, "-l", "auto", "-t", "2", "-np", "-oj", "-of", out]);
      const result = toolJson(fs.readFileSync(out + ".json", "utf8"));
      if (!Array.isArray(result?.transcription)) throw new SoundError("Invalid speech reader output.");
      fs.unlinkSync(out + ".json");
      for (const segment of result.transcription) {
        if (typeof segment?.text !== "string" || !Number.isFinite(segment?.offsets?.from)) throw new SoundError("Invalid speech reader output.");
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


export const pendingSound = (home: string, file: string) => path.join(home, ".pending-sound-" + createHash("sha256").update(path.resolve(file)).digest("hex"));
export interface PendingSound { file?: string; hash?: string; size?: number; mtimeMs?: number; archived?: boolean; attempts?: number; }
/** Recovery files are expendable; damage must never prevent a new read. */
export function readPending(marker: string): PendingSound | null {
  try {
    const raw = JSON.parse(fs.readFileSync(marker, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)
      || (raw.hash !== undefined && (typeof raw.hash !== "string" || !/^[a-f0-9]{64}$/.test(raw.hash)))
      || (raw.file !== undefined && typeof raw.file !== "string")
      || (raw.attempts !== undefined && (!Number.isSafeInteger(raw.attempts) || raw.attempts < 0))) throw new Error("invalid marker");
    return raw;
  } catch {
    fs.rmSync(marker, { force: true });
    return null;
  }
}
export function discardSound(home: string, marker: string) {
  dropProgress(home, readPending(marker)?.hash);
  fs.rmSync(marker, { force: true });
}
export function trackSound(home: string, file: string, stat: fs.Stats, archive: boolean, hash: string): string {
  soundKnown(hash);
  const marker = pendingSound(home, file);
  const old = readPending(marker);
  if (old?.hash !== hash) dropProgress(home, old?.hash);
  privateJson(marker, { file, size: stat.size, mtimeMs: stat.mtimeMs, archived: archive, hash, attempts: old?.attempts ?? 0 });
  return marker;
}
function toolJson(raw: string) {
  try { return JSON.parse(raw); }
  catch { throw new SoundError("Invalid local reader output."); }
}
export async function stageSoundArchive(file: string, work: string): Promise<string> {
  const staged = path.join(work, "archive");
  await pipeline(fs.createReadStream(file), fs.createWriteStream(staged, { flags: "wx", mode: 0o600 }), {
    signal: scope.getStore()?.signal,
  });
  return staged;
}
