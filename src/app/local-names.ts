// The list of running apps (vulcan#134, docs/local-names.md contract v1).
// Every app writes one small JSON file in the per-user folder when it starts
// and removes it when it stops. The file holds no keys, no tokens, no twin
// path and nothing about the owner.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const SCHEMA = 1;
export const FRONT_DOOR_FILE = "front-door.state.json";
export const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const RESERVED_NAMES = new Set(["localhost", "www", "front-door"]);
export const STALE_AGE_MS = 30_000;
export const STALE_GAP_MS = 1000;
/** How an app that opts in to tailnet names knows its user (contract section 9). */
export const TAILNET_MODES = ["own-sign-in", "identity"] as const;
export type TailnetMode = (typeof TAILNET_MODES)[number];

export interface LocalNameEntry {
  schema: number;
  id: string;
  name: string;
  version: string | null;
  url: string;
  pid: number;
  health: string;
  connect: string | null;
  started_at: string;
  tailnet?: TailnetMode;
}

export interface FrontDoorState {
  pid: number;
  port: number;
  ipv6?: boolean;
  started_at?: string;
}

export class NameTakenError extends Error {
  readonly code = "ENAMETAKEN";
  readonly localName: string;
  readonly holder: LocalNameEntry | null;
  constructor(name: string, holder?: LocalNameEntry | null) {
    super(
      `the name "${name}" is already used by a running app` +
        (holder ? ` (${holder.id || "unknown id"}, process ${holder.pid})` : "") +
        "; pick another name or stop that app",
    );
    this.localName = name;
    this.holder = holder ?? null;
  }
}

/** Per-user folder for running apps, resolved in the contract's exact order. */
export function registryDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  sys: { uid?: number | null; stat?: (p: string) => fs.Stats } = {},
): string {
  if (env.LOCAL_NAMES_DIR) return path.resolve(env.LOCAL_NAMES_DIR);
  const home = env.HOME || os.homedir();
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "local-names");
  if (platform === "win32") return path.join(env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "local-names");
  if (env.XDG_RUNTIME_DIR) return path.join(env.XDG_RUNTIME_DIR, "local-names");
  const uid = sys.uid ?? (typeof process.getuid === "function" ? process.getuid() : null);
  if (uid !== null) {
    const run = path.join("/run/user", String(uid));
    try {
      const st = (sys.stat ?? fs.statSync)(run);
      if (st.isDirectory() && st.uid === uid) return path.join(run, "local-names");
    } catch {
      // No /run/user/<uid>; fall back to the state folder.
    }
  }
  return path.join(env.XDG_STATE_HOME || path.join(home, ".local", "state"), "local-names");
}

/** Creates the folder owner-only (0700), or refuses if owned by another user. */
export function ensureDir(dir: string = registryDir()): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform === "win32") return dir;
  const st = fs.lstatSync(dir);
  if (!st.isDirectory()) throw new Error(`${dir} is not a folder`);
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
    throw new Error(`${dir} belongs to another user; refusing to use it`);
  }
  if ((st.mode & 0o077) !== 0) fs.chmodSync(dir, 0o700);
  return dir;
}

export function checkName(name: string): string {
  const n = String(name ?? "").trim().toLowerCase();
  if (!NAME_RE.test(n)) {
    throw new Error(`"${name}" is not a valid local name: use lowercase letters, digits and dashes (one DNS label)`);
  }
  if (RESERVED_NAMES.has(n)) throw new Error(`"${n}" is reserved`);
  return n;
}

const entryPath = (dir: string, name: string): string => path.join(dir, `${name}.json`);

export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: unknown) {
    return (e as NodeJS.ErrnoException)?.code === "EPERM";
  }
}

const LOOPBACK_URL_RE = /^http:\/\/(?:127\.0\.0\.1|\[::1\]|localhost):(\d{1,5})\/?$/;

export function isLoopbackUrl(u: unknown): u is string {
  const m = typeof u === "string" ? LOOPBACK_URL_RE.exec(u) : null;
  return Boolean(m) && Number(m![1]) > 0 && Number(m![1]) < 65536;
}

export function parseEntry(text: string): LocalNameEntry | null {
  let e: unknown;
  try {
    e = JSON.parse(text);
  } catch {
    return null;
  }
  if (!e || typeof e !== "object") return null;
  const rec = e as Record<string, unknown>;
  if (rec.schema !== SCHEMA) return null;
  if (typeof rec.name !== "string" || !NAME_RE.test(rec.name)) return null;
  if (typeof rec.pid !== "number" || !Number.isInteger(rec.pid)) return null;
  if (!isLoopbackUrl(rec.url)) return null;
  return rec as unknown as LocalNameEntry;
}

export function readEntry(name: string, opts: { dir?: string } = {}): LocalNameEntry | null {
  const dir = opts.dir ?? registryDir();
  try {
    return parseEntry(fs.readFileSync(entryPath(dir, name), "utf8"));
  } catch {
    return null;
  }
}

export function checkHealth(entry: LocalNameEntry, opts: { timeoutMs?: number } = {}): Promise<boolean> {
  const timeoutMs = opts.timeoutMs ?? 1000;
  return new Promise((resolve) => {
    let target: URL;
    try {
      target = new URL(entry.health || "/healthz", entry.url);
    } catch {
      resolve(false);
      return;
    }
    const req = http.get(target, { timeout: timeoutMs, headers: { host: `${entry.name}.localhost` } }, (res) => {
      res.resume();
      resolve((res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 300);
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
  });
}

export interface StaleOptions {
  now?: number;
  minAgeMs?: number;
  gapMs?: number;
  health?: (entry: LocalNameEntry) => Promise<boolean>;
}

export async function isStale(entry: LocalNameEntry | null, opts: StaleOptions = {}): Promise<boolean> {
  if (!entry || !pidAlive(entry.pid)) return true;
  const now = opts.now ?? Date.now();
  const minAgeMs = opts.minAgeMs ?? STALE_AGE_MS;
  const gapMs = opts.gapMs ?? STALE_GAP_MS;
  const health = opts.health ?? checkHealth;
  const started = Date.parse(entry.started_at);
  if (Number.isFinite(started) && now - started <= minAgeMs) return false;
  if (await health(entry)) return false;
  await new Promise((r) => setTimeout(r, gapMs));
  return !(await health(entry));
}

function writeExclusive(file: string, body: string): void {
  const fd = fs.openSync(file, "wx", 0o600);
  try {
    fs.writeSync(fd, body);
  } finally {
    fs.closeSync(fd);
  }
}

export async function register(
  name: string,
  entry: {
    id?: string;
    version?: string | null;
    url: string;
    pid?: number;
    health?: string;
    connect?: string | null;
    tailnet?: TailnetMode;
  },
  opts: { dir?: string; stale?: StaleOptions } = {},
): Promise<LocalNameEntry> {
  const dir = opts.dir ?? registryDir();
  const n = checkName(name);
  ensureDir(dir);
  const record: LocalNameEntry = {
    schema: SCHEMA,
    id: entry.id || crypto.randomUUID(),
    name: n,
    version: entry.version ?? null,
    url: entry.url,
    pid: entry.pid ?? process.pid,
    health: entry.health ?? "/healthz",
    connect: entry.connect ?? null,
    started_at: new Date().toISOString(),
    ...(entry.tailnet ? { tailnet: entry.tailnet } : {}),
  };
  if (entry.tailnet && !TAILNET_MODES.includes(entry.tailnet)) {
    throw new Error(`tailnet must be one of ${TAILNET_MODES.join(", ")}, got ${entry.tailnet}`);
  }
  if (!isLoopbackUrl(record.url)) {
    throw new Error(`url must be a loopback http address, got ${record.url}`);
  }
  const file = entryPath(dir, n);
  const body = `${JSON.stringify(record, null, 2)}\n`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      writeExclusive(file, body);
      return record;
    } catch (e: unknown) {
      if ((e as NodeJS.ErrnoException)?.code !== "EEXIST") throw e;
    }
    const holder = readEntry(n, { dir });
    if (holder && pidAlive(holder.pid)) {
      if (holder.pid === record.pid && holder.id === record.id) {
        fs.writeFileSync(file, body, { mode: 0o600 });
        return record;
      }
      if (!(await isStale(holder, opts.stale))) throw new NameTakenError(n, holder);
    }
    if (readEntry(n, { dir })?.id === holder?.id) fs.rmSync(file, { force: true });
  }
  throw new NameTakenError(n, readEntry(n, { dir }));
}

export async function pickName(base: string, opts: { dir?: string; max?: number; stale?: StaleOptions } = {}): Promise<string> {
  const dir = opts.dir ?? registryDir();
  const max = opts.max ?? 99;
  const b = checkName(base);
  for (let i = 1; i <= max; i++) {
    const n = i === 1 ? b : `${b}-${i}`;
    if (n.length > 63) break;
    const e = readEntry(n, { dir });
    if (!e || (await isStale(e, opts.stale))) return n;
  }
  throw new Error(`no free local name left for "${b}"`);
}

export function unregister(name: string, id?: string, opts: { dir?: string } = {}): void {
  const dir = opts.dir ?? registryDir();
  const n = checkName(name);
  const e = readEntry(n, { dir });
  if (e && (id === undefined || e.id === id)) fs.rmSync(entryPath(dir, n), { force: true });
}

/** `<name>` from a Host header when it is exactly `<name>.localhost[:port]`; null otherwise. */
export function nameFromHost(host: string | undefined): string | null {
  if (typeof host !== "string") return null;
  const h = host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  if (!h.endsWith(".localhost")) return null;
  const label = h.slice(0, -".localhost".length);
  return NAME_RE.test(label) && !RESERVED_NAMES.has(label) ? label : null;
}

export function frontDoorState(opts: { dir?: string } = {}): FrontDoorState | null {
  const dir = opts.dir ?? registryDir();
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dir, FRONT_DOOR_FILE), "utf8")) as FrontDoorState;
    return s && Number.isInteger(s.port) && pidAlive(s.pid) ? s : null;
  } catch {
    return null;
  }
}

export function addressFor(entry: LocalNameEntry, opts: { dir?: string } = {}): { url: string; named: boolean; direct: string } {
  const fd = frontDoorState(opts);
  if (!fd) return { url: entry.url, named: false, direct: entry.url };
  const named = fd.port === 80 ? `http://${entry.name}.localhost` : `http://${entry.name}.localhost:${fd.port}`;
  return { url: named, named: true, direct: entry.url };
}

// Tailnet names (contract section 9), copied from Vulcan's lib/local-names
// (app.mjs, tailnet-settings.mjs, control.mjs). The front door runs one
// tailnet device per app and signs each request it lets through; the app
// checks that proof and decides what the person may do.

/** The header that carries the front door's proof to an app. Never log it. */
export const PROOF_HEADER = "x-local-names-proof";
const PROOF_FILE = ".tailnet-proof";
/** A proof is good for this many seconds, both ways. */
const PROOF_SECONDS = 60;

/**
 * The key the front door signs with: readable by this user only, a fresh one
 * at each front-door start, so it is read for every request. Null when there
 * is none or it cannot be trusted (not a plain file, another owner, open to others).
 */
export function proofKey(dir: string = registryDir()): string | null {
  const file = path.join(dir, PROOF_FILE);
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile()) return null;
    if (typeof process.getuid === "function" && (st.uid !== process.getuid() || (st.mode & 0o077) !== 0)) return null;
    const key = fs.readFileSync(file, "utf8").trim();
    return /^[a-f0-9]{64}$/.test(key) ? key : null;
  } catch {
    return null;
  }
}

/** True for a header only the front door may set. Some servers read `_` as `-`. */
export function isIdentityHeader(header: string): boolean {
  return /^(?:tailscale|x-local-names)-/.test(header.toLowerCase().replaceAll("_", "-"));
}

export interface TailnetWho {
  id: string;
  login: string;
  name?: string;
}

/** The proof for one request: who is asking, for which running app, and when. */
export function signProof(key: string, who: TailnetWho, at: number | string = Math.floor(Date.now() / 1000)): string {
  const said = Buffer.from([at, who.id, who.login, who.name ?? ""].join("\n"), "latin1");
  return `v1.${at}.${crypto.createHmac("sha256", key).update(said).digest("hex")}`;
}

export function proofOk(key: string | null, proof: string | undefined, who: Partial<TailnetWho>, now = Date.now()): boolean {
  const at = /^v1\.(\d{1,12})\.[a-f0-9]{64}$/.exec(proof ?? "")?.[1];
  if (!key || !who.id || !who.login || !at || !proof) return false;
  if (Math.abs(now / 1000 - Number(at)) > PROOF_SECONDS) return false;
  const want = signProof(key, { id: who.id, login: who.login, name: who.name ?? "" }, at);
  return crypto.timingSafeEqual(Buffer.from(proof), Buffer.from(want));
}

const oneHeader = (v: string | string[] | undefined): string | undefined => (typeof v === "string" ? v : undefined);

/**
 * True when the front door let this request in from the tailnet: `Tailscale-User-Login`
 * is set and the proof is right for this app's entry. Either way it removes every
 * `Tailscale-*` and `X-Local-Names-*` header a handler should not trust (the proof
 * always; the user headers unless the proof holds), so nothing later can read them.
 */
export function fromTailnet(
  req: http.IncomingMessage,
  opts: { dir?: string; tailnet?: TailnetMode | null; id?: string | null } = {},
): { login: string; name: string } | null {
  const proof = oneHeader(req.headers[PROOF_HEADER]);
  const login = oneHeader(req.headers["tailscale-user-login"]);
  const name = oneHeader(req.headers["tailscale-user-name"]) ?? "";
  const ok =
    Boolean(opts.tailnet && proof && opts.id) &&
    proofOk(proofKey(opts.dir ?? registryDir()), proof, { id: opts.id ?? "", login, name });
  const drop = (h: string) => isIdentityHeader(h) && !(ok && /^tailscale-user-(?:login|name)$/i.test(h));
  for (const h of Object.keys(req.headers)) if (drop(h)) delete req.headers[h];
  for (let i = req.rawHeaders.length - 2; i >= 0; i -= 2) if (drop(req.rawHeaders[i]!)) req.rawHeaders.splice(i, 2);
  return ok ? { login: login!, name } : null;
}

/** What the front door says about this app's tailnet address. */
export interface TailnetView {
  state: string;
  host: string | null;
  message: string | null;
}

/**
 * Asks the front door over its private socket how this app's tailnet name stands.
 * Null when no front door runs, or it is too old to know tailnet names. Never throws.
 */
export function tailnetView(name: string, opts: { dir?: string; timeoutMs?: number } = {}): Promise<TailnetView | null> {
  const file = path.resolve(opts.dir ?? registryDir(), ".fd");
  // Unix socket paths can be silently truncated by libuv.
  if (process.platform === "win32" || Buffer.byteLength(file) > (process.platform === "darwin" ? 103 : 107)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let reply = "";
    const socket = net.connect(file, () => socket.write("tailnet"));
    socket.setTimeout(opts.timeoutMs ?? 1000, () => socket.destroy());
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      reply += chunk;
      if (reply.length > 1_000_000) socket.destroy();
    });
    socket.on("error", () => resolve(null));
    socket.on("close", () => {
      try {
        const apps = (JSON.parse(reply) as { tailnet?: { apps?: unknown } })?.tailnet?.apps;
        const app = Array.isArray(apps) ? apps.find((a) => a && (a as { name?: unknown }).name === name) : null;
        if (!app) return resolve(null);
        const { state, host, message } = app as Record<string, unknown>;
        const h = typeof host === "string" ? host.trim().toLowerCase().replace(/\.$/, "") : "";
        resolve({
          state: typeof state === "string" ? state : "error",
          host: /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/.test(h) ? h : null,
          message: typeof message === "string" ? message : null,
        });
      } catch {
        resolve(null);
      }
    });
  });
}
