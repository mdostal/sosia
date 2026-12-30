// Safe Tailscale CLI inspection and `tailscale serve` management (PANT-4501).
//
// Sosia never runs `tailscale funnel`, never touches another program's serve
// entry, and always tells the owner the exact `tailscale` command before
// running it.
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

export type TailscaleStatus =
  | { state: "missing"; message: string }
  | { state: "signed_out"; message: string }
  | {
      state: "ready";
      hostname: string;
      servePort: number;
      funnelOnPort: boolean;
      commandOn: string[];
      commandOff: string[];
    };

export function formatTailscaleCommand(args: string[]): string {
  return `tailscale ${args.join(" ")}`;
}

interface ServeInspection {
  takenByOthers: Set<number>;
  funnelPorts: Set<number>;
}

/** Parses `tailscale serve status --json` to find ports used by other programs and any Funnel ports. */
export function parseServeStatus(raw: string, localPort: number): ServeInspection {
  const takenByOthers = new Set<number>();
  const funnelPorts = new Set<number>();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { takenByOthers, funnelPorts };
  }
  if (!parsed || typeof parsed !== "object") return { takenByOthers, funnelPorts };
  const doc = parsed as Record<string, unknown>;
  const ownTarget = `http://127.0.0.1:${localPort}`;

  const allowFunnel = doc.AllowFunnel;
  if (allowFunnel && typeof allowFunnel === "object") {
    for (const [hostPort, allowed] of Object.entries(allowFunnel as Record<string, unknown>)) {
      if (!allowed) continue;
      const m = /:(\d+)$/.exec(hostPort);
      if (m) funnelPorts.add(Number(m[1]));
    }
  }

  const web = doc.Web;
  if (web && typeof web === "object") {
    for (const [hostPort, entry] of Object.entries(web as Record<string, unknown>)) {
      const m = /:(\d+)$/.exec(hostPort);
      if (!m) continue;
      const p = Number(m[1]);
      const handlers = (entry as { Handlers?: Record<string, { Proxy?: string }> } | null)?.Handlers;
      const proxies = handlers ? Object.values(handlers).map((h) => h?.Proxy ?? "") : [];
      const isOwn = proxies.length > 0 && proxies.every((proxy) => proxy === ownTarget || proxy === `${ownTarget}/`);
      if (!isOwn) takenByOthers.add(p);
    }
  }

  const tcp = doc.TCP;
  if (tcp && typeof tcp === "object") {
    for (const [portStr, entry] of Object.entries(tcp as Record<string, unknown>)) {
      const p = Number(portStr);
      if (!Number.isInteger(p) || p <= 0) continue;
      const isHttps = Boolean((entry as { HTTPS?: boolean } | null)?.HTTPS);
      // If TCP entry is not HTTPS (e.g. raw TCP forward) it's not Sosia's.
      if (!isHttps) takenByOthers.add(p);
    }
  }

  return { takenByOthers, funnelPorts };
}

export function pickServePort(takenByOthers: Set<number>, preferred?: number | null): number {
  if (preferred && !takenByOthers.has(preferred)) return preferred;
  if (!takenByOthers.has(443)) return 443;
  for (let p = 8443; p <= 8499; p++) {
    if (!takenByOthers.has(p)) return p;
  }
  return 8443;
}

export async function inspectTailscale(
  localPort: number,
  savedServePort: number | null,
  runner: TailscaleRunner = defaultTailscaleRunner,
): Promise<TailscaleStatus> {
  const st = await runner(["status", "--json"]);
  if (!st.ok) {
    if (st.code === "ENOENT") {
      return { state: "missing", message: "Tailscale is not installed on this computer." };
    }
    return { state: "signed_out", message: "Tailscale is not signed in or not running on this computer." };
  }
  let doc: Record<string, unknown> | null = null;
  try {
    doc = JSON.parse(st.stdout) as Record<string, unknown>;
  } catch {
    return { state: "signed_out", message: "Tailscale did not answer with a readable status." };
  }
  const backend = typeof doc?.BackendState === "string" ? doc.BackendState : "";
  const self = doc?.Self as { DNSName?: unknown } | undefined;
  const dnsName = typeof self?.DNSName === "string" ? self.DNSName.trim().toLowerCase().replace(/\.$/, "") : "";
  if (backend !== "Running" || !dnsName) {
    return { state: "signed_out", message: "Tailscale is not signed in on this computer." };
  }

  const serve = await runner(["serve", "status", "--json"]);
  try {
    const doc = JSON.parse(serve.stdout);
    if (!serve.ok || !doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("unknown serve config");
  } catch { return { state: "signed_out", message: "Tailscale Serve settings could not be safely inspected." }; }
  const { takenByOthers, funnelPorts } = parseServeStatus(serve.stdout, localPort);
  const servePort = pickServePort(takenByOthers, savedServePort);
  const funnelOnPort = funnelPorts.has(servePort);
  const commandOn = ["serve", "--bg", `--https=${servePort}`, `http://127.0.0.1:${localPort}`];
  const commandOff = ["serve", `--https=${servePort}`, "off"];
  return { state: "ready", hostname: dnsName, servePort, funnelOnPort, commandOn, commandOff };
}

/** Runs a validated `tailscale serve` command. Refuses `funnel` or anything else. */
export async function runTailscaleServe(
  args: string[],
  runner: TailscaleRunner = defaultTailscaleRunner,
): Promise<{ ok: boolean; message?: string }> {
  if (args[0] !== "serve" || args.some((a) => /funnel/i.test(a))) {
    return { ok: false, message: "Sosia only runs tailscale serve, never funnel." };
  }
  const res = await runner(args);
  if (!res.ok) {
    if (res.code === "ENOENT") return { ok: false, message: "Tailscale is not installed on this computer." };
    return { ok: false, message: "Tailscale could not update its serve setting." };
  }
  return { ok: true };
}
