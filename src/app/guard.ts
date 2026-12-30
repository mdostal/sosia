// The one guard in front of every route of the local server.
//
// - The connection comes from this computer, and Host is 127.0.0.1 or
//   localhost with the server's own port. A web page that rebinds a DNS name
//   to 127.0.0.1 sends its own name as Host, so it is refused.
// - An Origin, when sent, is exactly http://<that Host>. A GET may come
//   without one (a browser opening the window does that); anything else needs
//   it, so a request no browser page made still has to say where it is from.
// - MCP allows native clients to omit Origin, but still checks it when supplied.
//   Its own route requires a neighbour token instead of the window/device key.
// - Native /connect requests have their own consent and bearer checks.
// - Every window API route but POST /api/start needs the key made
//   at this start, as `Authorization: Bearer <key>`. No cookie: a page on
//   another site can make the browser send a cookie, never this header.
//
// What it does not stop: another program the owner runs can read twin.db
// anyway. The guard is for web pages and other users of this computer.
import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { BlockList, isIPv6 } from "node:net";

import { tailnetHostMatch, type DevicesConfig } from "./devices.ts";
import { nameFromHost } from "./local-names.ts";

const loopback = new BlockList();
loopback.addSubnet("127.0.0.0", 8);
loopback.addAddress("::1", "ipv6");

export interface Refusal {
  status: 401 | 403;
  code: "forbidden" | "session_ended";
  message: string;
}

const forbidden = (message: string): Refusal => ({ status: 403, code: "forbidden", message });

export function isLoopbackPeer(req: IncomingMessage): boolean {
  const address = req.socket.remoteAddress;
  return Boolean(address) && loopback.check(address!, isIPv6(address!) ? "ipv6" : "ipv4");
}

export type TailnetPlace = Pick<DevicesConfig, "enabled" | "hostname" | "servePort">;

/** Tailscale Funnel marks public-internet requests with Tailscale-Funnel-Request. Always refused. */
export function isFunnelRequest(req: IncomingMessage): boolean {
  return req.headers["tailscale-funnel-request"] !== undefined;
}

/** Host and Origin, for every route. Null when the request may go on. */
export function checkPlace(
  req: IncomingMessage,
  port: number,
  localName?: string | null,
  tailnet?: TailnetPlace | null,
  allowMissingOrigin = false,
): Refusal | null {
  if (!isLoopbackPeer(req)) return forbidden("Only this computer may call Sosia.");
  if (isFunnelRequest(req)) return forbidden("Sosia never answers requests from the public internet.");
  const host = req.headers.host;
  const ownName = Boolean(localName && nameFromHost(host) === localName);
  const isLocal = host === `127.0.0.1:${port}` || host === `localhost:${port}` || ownName;
  const isTailnet = !isLocal && Boolean(tailnet && tailnetHostMatch(tailnet, host));
  if (!isLocal && !isTailnet) {
    return forbidden("Sosia answers only its own address.");
  }
  const origin = req.headers.origin;
  if (origin === undefined) {
    if (req.method === "GET" || allowMissingOrigin) return null;
    // Native Vulcan clients send no Origin. Match only their literal routes,
    // never a normalized path that could escape to the window API.
    if (req.method === "POST" && /^\/connect\/(asks|read|end)$/.test(req.url ?? "")) return null;
    return forbidden("Only the window may send this.");
  }
  const expectedScheme = isTailnet ? "https" : "http";
  if (origin !== `${expectedScheme}://${host!.toLowerCase()}`) return forbidden("Only the window may send this.");
  return null;
}

const digest = (text: string): Buffer => createHash("sha256").update(text).digest();

/** Compares in constant time, so the answer's timing tells nothing about the secret. */
export function same(given: string, secret: string): boolean {
  return timingSafeEqual(digest(given), digest(secret));
}

/**
 * The key, for every route but the window's files, POST /api/start, and POST /api/devices/pair.
 * On the tailnet address only a paired device's key counts, and here only this start's own key:
 * a device's key cannot pose as this computer by naming it in Host.
 */
export function checkKey(req: IncomingMessage, key: string, device?: (token: string) => boolean): Refusal | null {
  const header = req.headers.authorization;
  const given = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  if (given && (device ? device(given) : same(given, key))) return null;
  return { status: 401, code: "session_ended", message: "Open Sosia again from its start page or with its code." };
}
