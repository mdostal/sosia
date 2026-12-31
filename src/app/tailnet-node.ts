// A private, app-owned Tailscale node. Every CLI call names its private socket;
// this module never contacts or configures the computer's default daemon.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultTailscaleRunner, type TailscaleRunner } from "./tailscale.ts";

export const TAILNET_NODE_DIR = "tailnet-node";
export interface NodeView {
  state: "stopped" | "starting" | "signed_out" | "ready" | "missing" | "error";
  message?: string;
  authUrl?: string;
  hostname?: string;
  renamed?: boolean;
}
export interface NodeProcess { stop(): Promise<void>; alive(): boolean }
export type NodeSpawner = (args: string[]) => Promise<NodeProcess>;
const spawnDaemon: NodeSpawner = (args) => new Promise((resolve, reject) => {
  const child: ChildProcess = spawn(process.execPath, [fileURLToPath(new URL("./tailnet-daemon.ts", import.meta.url)), String(process.pid), ...args], { stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
  const timeout = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("daemon startup timed out")); }, 5000);
  child.once("error", (error) => { clearTimeout(timeout); reject(error); });
  child.once("exit", () => { clearTimeout(timeout); reject(new Error("daemon startup exited")); });
  child.once("message", (message: { ready?: boolean; error?: string }) => {
    clearTimeout(timeout);
    if (!message.ready) { reject(Object.assign(new Error("daemon start"), { code: message.error })); return; }
    const onExit = () => { child.kill("SIGTERM"); };
    process.once("exit", onExit);
    child.once("exit", () => process.off("exit", onExit));
    resolve({
      alive: () => child.exitCode === null && child.signalCode === null,
      stop: () => new Promise<void>((done) => {
        if (child.exitCode !== null || child.signalCode !== null) return done();
        const timer = setTimeout(() => child.kill("SIGKILL"), 500);
        child.once("exit", () => { clearTimeout(timer); done(); });
        child.kill("SIGTERM");
      }),
    });
  });
});

/** Other apps supply a name and private folder; no Sosia server or auth dependencies. */
export class TailnetNode {
  readonly directory: string;
  socket = "";
  #runtime: string | null = null;
  #lock: string | null = null;
  readonly runner: TailscaleRunner;
  #spawn: NodeSpawner;
  #process: NodeProcess | null = null;
  #view: NodeView = { state: "stopped" };
  #pending: Promise<NodeView> | null = null;
  #name: string;
  /** The stop in flight. A start waits for it, so the stop never takes away the new start's folder and lock. */
  #stopping: Promise<void> | null = null;
  /** The process may end before a slow stop is through: its folder and lock go all the same. */
  #onExit = (): void => this.#cleanup();
  constructor(opts: { directory: string; name: string; runner?: TailscaleRunner; spawn?: NodeSpawner }) {
    this.directory = path.resolve(opts.directory);

    this.#name = opts.name;
    this.#spawn = opts.spawn ?? spawnDaemon;
    const run = opts.runner ?? defaultTailscaleRunner;
    this.runner = (args) => this.socket && this.#process?.alive() ? run([`--socket=${this.socket}`, ...args]) : Promise.resolve({ ok: false, stdout: "", stderr: "Private node is stopped." });
  }
  get running(): boolean { return Boolean(this.#process?.alive()); }
  async status(): Promise<NodeView> {
    if (!this.#process) return this.#view;
    if (!this.#process.alive()) return this.#view = { state: "error", message: "The private Tailscale node stopped. Start it again in Settings." };
    const asked = this.#process;
    const result = await this.runner(["status", "--json"]);
    // Stopped, or started anew, while it answered: that answer is about the node before.
    if (this.#process !== asked || this.#stopping || !result.ok) return this.#view;
    try {
      const doc = JSON.parse(result.stdout);
      const hostname = typeof doc.Self?.DNSName === "string" ? doc.Self.DNSName.toLowerCase().replace(/\.$/, "") : "";
      if (doc.BackendState === "Running" && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(hostname)) {
        return this.#view = { state: "ready", hostname, renamed: hostname.split(".")[0] !== this.#name };
      }
      // Signed in already, and on its way: nobody has to do anything.
      if (doc.BackendState === "Starting" || (doc.BackendState === "NoState" && !this.#view.authUrl)) return this.#view = { state: "starting" };
      const authUrl = safeAuthUrl(doc.AuthURL) ?? this.#view.authUrl;
      return this.#view = { state: "signed_out", message: "Sign in to Tailscale to connect this app's private node.", ...(authUrl ? { authUrl } : {}) };
    } catch { return this.#view = { state: "error", message: "The private node returned an unreadable status." }; }
  }
  async start(login: boolean): Promise<NodeView> {
    while (this.#stopping) await this.#stopping;
    if (this.#pending) return this.#pending;
    this.#pending = this.#start(login).finally(() => { this.#pending = null; });
    return this.#pending;
  }
  async #start(login: boolean): Promise<NodeView> {
    try {
      if (!this.#process?.alive()) {
        this.#cleanup();
        // Unix sockets and userspace tailscaled are supported on macOS/Linux.
        if (process.platform === "win32") return this.#view = { state: "missing", message: "A private app node is not available on Windows yet. Use this computer's Tailscale connection." };
        fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
        const st = fs.lstatSync(this.directory);
        if (!st.isDirectory() || st.isSymbolicLink() || (process.getuid && st.uid !== process.getuid())) throw new Error("private folder");
        fs.chmodSync(this.directory, 0o700);
        const secure = (dir: string): void => {
          for (const entry of fs.readdirSync(dir)) {
            const file = path.join(dir, entry);
            const info = fs.lstatSync(file);
            if (info.isSymbolicLink() || (process.getuid && info.uid !== process.getuid())) throw new Error("unsafe state");
            fs.chmodSync(file, info.isDirectory() ? 0o700 : 0o600);
            if (info.isDirectory()) secure(file);
          }
        };
        secure(this.directory);
        const lock = path.join(this.directory, "owner.lock");
        if (fs.existsSync(lock)) {
          const pid = Number(fs.readFileSync(lock, "utf8"));
          if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error("invalid lock");
          try { process.kill(pid, 0); throw new Error("node in use"); }
          catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
          fs.unlinkSync(lock);
        }
        fs.writeFileSync(lock, String(process.pid), { mode: 0o600, flag: "wx" });
        this.#lock = lock;
        process.once("exit", this.#onExit);
        this.#runtime = fs.mkdtempSync("/tmp/sosia-ts-");
        fs.chmodSync(this.#runtime, 0o700);
        this.socket = path.join(this.#runtime, "s");
        this.#view = { state: "starting" };
        this.#process = await this.#spawn(["--tun=userspace-networking", "--port=0", "--no-logs-no-support", `--statedir=${this.directory}`, `--state=${path.join(this.directory, "tailscaled.state")}`, `--socket=${this.socket}`]);
        let ready = false;
        for (let n = 0; n < 30; n++) {
          if (this.#stopping) throw new Error("stopped while starting");
          const probe = await this.runner(["status", "--json"]);
          if (probe.ok) { ready = true; break; }
          if (probe.code === "ENOENT") throw Object.assign(new Error("missing"), { code: "ENOENT" });
          if (!this.#process.alive()) throw new Error("daemon stopped");
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        if (!ready) throw new Error("startup timed out");
      }
      const status = await this.status();
      if (status.state !== "ready" && login) {
        // Stopped meanwhile: nobody is asked to sign in any more.
        if (this.#stopping) throw new Error("stopped while starting");
        const result = await this.runner(["up", `--hostname=${this.#name}`, "--accept-dns=false", "--accept-routes=false", "--timeout=3s"]);
        const match = `${result.stdout}\n${result.stderr}`.match(/https:\/\/login\.tailscale\.com\/[^\s]+/);
        const authUrl = safeAuthUrl(match?.[0]);
        this.#view = { state: "signed_out", ...(authUrl ? { authUrl } : {}), message: "Sign in to Tailscale, then finish connecting in Settings." };
      }
      return this.status();
    } catch (error) {
      await this.#process?.stop();
      this.#process = null;
      this.#cleanup();
      return this.#view = { state: (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "error", message: "The private Tailscale node could not start. Install tailscale and tailscaled, or use this computer's Tailscale connection." };
    }
  }
  #cleanup(): void {
    process.off("exit", this.#onExit);
    if (this.#runtime) fs.rmSync(this.#runtime, { recursive: true, force: true });
    if (this.#lock) fs.rmSync(this.#lock, { force: true });
    this.socket = "";
    this.#runtime = null;
    this.#lock = null;
  }
  stop(): Promise<void> {
    return this.#stopping ??= this.#stop().finally(() => { this.#stopping = null; });
  }
  async #stop(): Promise<void> {
    await this.#pending;
    await this.#process?.stop();
    this.#process = null;
    this.#cleanup();
    this.#view = { state: "stopped" };
  }
}
function safeAuthUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.hostname === "login.tailscale.com" && !url.username && !url.password && !url.port) return url.href;
  } catch { /* Untrusted CLI output is never made into an arbitrary link. */ }
}
