// Safe Tailscale CLI inspection and `tailscale serve` management (PANT-4501).
//
// Sosia never runs `tailscale funnel`, never touches another program's serve
// entry, and always tells the owner the exact `tailscale` command before
// running it. When Tailscale does not say what it already serves, Sosia
// changes nothing: it cannot know whose entry it would replace.
import { execFile } from "node:child_process";

export interface TailscaleRunResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  code?: string | number | null;
}

export type TailscaleRunner = (args: string[]) => Promise<TailscaleRunResult>;

export const defaultTailscaleRunner: TailscaleRunner = (args) =>
  new Promise((resolve) => {
    execFile("tailscale", args, { timeout: 5000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const e = err as NodeJS.ErrnoException & { code?: string | number };
        resolve({ ok: false, stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), code: e.code ?? 1 });
        return;
      }
      resolve({ ok: true, stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), code: 0 });
    });
  });

/** What Sosia set up before, as devices.json keeps it. */
export interface SavedServe {
  enabled: boolean;
  /** The port on this computer the entry leads to. */
  port: number | null;
  /** The HTTPS port on the tailnet. */
  servePort: number | null;
}

export type TailscaleStatus =
  | { state: "missing"; message: string }
  | { state: "signed_out"; message: string }
  /** Tailscale runs, but Sosia cannot set anything up safely. */
  | { state: "stuck"; message: string }
  | {
      state: "ready";
      hostname: string;
      /** The HTTPS port turning it on would use: Sosia's own from before, or a free one. */
      servePort: number;
      /** Funnel is on for the port Sosia uses now. */
      funnelOnPort: boolean;
      /** The entry Sosia made before: leads here, leads to a port Sosia no longer has, or is gone or another program's. */
      entry: "here" | "old" | "none";
      commandOn: string[];
      /** Takes Sosia's own entry away; null when there is none. */
      commandOff: string[] | null;
    };

export function formatTailscaleCommand(args: string[]): string {
  return `tailscale ${args.join(" ")}`;
}

export interface ServeInspection {
  /** Every HTTPS port with the addresses it leads to, whoever made it. */
  targets: Map<number, string[]>;
  /** Ports that carry something other than web pages. */
  otherPorts: Set<number>;
  funnelPorts: Set<number>;
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const portOf = (hostPort: string): number | null => {
  const m = /:(\d+)$/.exec(hostPort);
  return m ? Number(m[1]) : null;
};

/** Reads `tailscale serve status --json`; null when it cannot be read. */
export function parseServeStatus(raw: string): ServeInspection | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed !== null && !isObject(parsed)) return null;
  const found: ServeInspection = { targets: new Map(), otherPorts: new Set(), funnelPorts: new Set() };
  const read = (doc: Record<string, unknown>): void => {
    for (const [hostPort, allowed] of Object.entries(isObject(doc.AllowFunnel) ? doc.AllowFunnel : {})) {
      const port = portOf(hostPort);
      if (allowed && port !== null) found.funnelPorts.add(port);
    }
    for (const [hostPort, entry] of Object.entries(isObject(doc.Web) ? doc.Web : {})) {
      const port = portOf(hostPort);
      if (port === null) continue;
      const handlers = isObject(entry) && isObject(entry.Handlers) ? Object.values(entry.Handlers) : [];
      const leads = handlers.map((handler) => (isObject(handler) && typeof handler.Proxy === "string" ? handler.Proxy.replace(/\/$/, "") : "something else"));
      found.targets.set(port, [...(found.targets.get(port) ?? []), ...(leads.length ? leads : ["something else"])]);
    }
    for (const [name, entry] of Object.entries(isObject(doc.TCP) ? doc.TCP : {})) {
      const port = Number(name);
      if (Number.isInteger(port) && port > 0 && !(isObject(entry) && entry.HTTPS === true)) found.otherPorts.add(port);
    }
    // What `tailscale serve` without --bg set up, by session.
    for (const session of Object.values(isObject(doc.Foreground) ? doc.Foreground : {})) if (isObject(session)) read(session);
  };
  if (parsed) read(parsed);
  return found;
}

const here = (port: number): string => `http://127.0.0.1:${port}`;

/** Whose the entry on this HTTPS port is, seen from Sosia on `localPort`. */
function entryOf(found: ServeInspection, servePort: number | null, localPort: number, oldPort: number | null): "here" | "old" | "none" {
  const leads = servePort === null || found.otherPorts.has(servePort) ? [] : (found.targets.get(servePort) ?? []);
  if (!leads.length) return "none";
  if (leads.every((target) => target === here(localPort))) return "here";
  if (oldPort !== null && leads.every((target) => target === here(oldPort))) return "old";
  return "none";
}

/** A port nobody uses and Funnel does not open; Sosia's own from before when it can stay. Null when none is left. */
export function pickServePort(found: ServeInspection, own: number | null): number | null {
  const free = (port: number): boolean => !found.funnelPorts.has(port) && (port === own || (!found.targets.has(port) && !found.otherPorts.has(port)));
  if (own !== null && free(own)) return own;
  return [443, ...Array.from({ length: 57 }, (_, i) => 8443 + i)].find(free) ?? null;
}

export async function inspectTailscale(localPort: number, saved: SavedServe, runner: TailscaleRunner = defaultTailscaleRunner): Promise<TailscaleStatus> {
  const st = await runner(["status", "--json"]);
  if (!st.ok) {
    if (st.code === "ENOENT") return { state: "missing", message: "Tailscale is not installed on this computer." };
    return { state: "signed_out", message: "Tailscale is not signed in or not running on this computer." };
  }
  let doc: unknown;
  try {
    doc = JSON.parse(st.stdout);
  } catch {
    return { state: "signed_out", message: "Tailscale did not answer with a readable status." };
  }
  const self = isObject(doc) && isObject(doc.Self) ? doc.Self : {};
  const hostname = typeof self.DNSName === "string" ? self.DNSName.trim().toLowerCase().replace(/\.$/, "") : "";
  if (!isObject(doc) || doc.BackendState !== "Running" || !hostname) return { state: "signed_out", message: "Tailscale is not signed in on this computer." };

  const serve = await runner(["serve", "status", "--json"]);
  const found = serve.ok ? parseServeStatus(serve.stdout) : null;
  if (!found) return { state: "stuck", message: "Tailscale did not say what it already serves on this computer, so Sosia changes nothing: it could replace another program's address." };
  const entry = entryOf(found, saved.servePort, localPort, saved.port);
  const servePort = pickServePort(found, entry === "none" ? null : saved.servePort);
  if (servePort === null) return { state: "stuck", message: "Every address Sosia could use on your tailnet is taken by another program or open to the internet through Funnel." };
  return {
    state: "ready",
    hostname,
    servePort,
    funnelOnPort: saved.enabled && saved.servePort !== null && found.funnelPorts.has(saved.servePort),
    entry,
    commandOn: ["serve", "--bg", `--https=${servePort}`, here(localPort)],
    commandOff: entry === "none" ? null : ["serve", `--https=${saved.servePort}`, "off"],
  };
}

/** Runs a validated `tailscale serve` command. Refuses `funnel` or anything else. */
export async function runTailscaleServe(args: string[], runner: TailscaleRunner = defaultTailscaleRunner): Promise<{ ok: boolean; message?: string }> {
  if (args[0] !== "serve" || args.some((a) => /funnel/i.test(a))) {
    return { ok: false, message: "Sosia only runs tailscale serve, never funnel." };
  }
  const res = await runner(args);
  if (!res.ok) {
    if (res.code === "ENOENT") return { ok: false, message: "Tailscale is not installed on this computer." };
    if (/access denied|operator/i.test(res.stderr)) return { ok: false, message: "Tailscale lets only an administrator change this. In a terminal, run once: sudo tailscale set --operator=$USER, then try again." };
    return { ok: false, message: "Tailscale could not update its serve setting." };
  }
  return { ok: true };
}
