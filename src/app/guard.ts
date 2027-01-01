// The one guard in front of every route of the local server.
//
// - The connection comes from this computer, and Host is 127.0.0.1 or
//   localhost with the server's own port, or Sosia's own local name. A web page
//   that rebinds a DNS name to 127.0.0.1 sends its own name as Host, so it is refused.
// - Another Host only when Vulcan's front door signed the request for Sosia's
//   own entry: that is a device on the owner's tailnet (Vulcan's local-names
//   contract, section 9). Sosia runs no tailnet connection of its own.
// - An Origin, when sent, is exactly http://<that Host> (https:// on the tailnet). A GET may come
//   without one (a browser opening the window does that); anything else needs
//   it, so a request no browser page made still has to say where it is from.
// - Native /connect and /mcp requests may omit Origin, but supplied Origins
//   are checked. Their routes enforce their own consent and neighbour tokens.
// - Every window API route but POST /api/start needs the key made
//   at this start, as `Authorization: Bearer <key>`. No cookie: a page on
//   another site can make the browser send a cookie, never this header.
//
// What it does not stop: another program the owner runs can read twin.db
// anyway. The guard is for web pages and other users of this computer.
import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { BlockList, isIPv6 } from "node:net";

import { fromTailnet, nameFromHost } from "./local-names.ts";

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

/** Where the front door's proof is checked: the list folder, and the id of Sosia's own entry (null when it has none). */
export interface TailnetPlace {
  dir?: string;
  id: string | null;
}

/** The tailnet person the front door vouched for. It says who is asking, never that they may do anything. */
export interface TailnetUser {
  login: string;
  name: string;
}

export type Place = { refused: Refusal } | { refused: null; remote: TailnetUser | null };

/** Tailscale Funnel marks public-internet requests with Tailscale-Funnel-Request. Always refused. */
export function isFunnelRequest(req: IncomingMessage): boolean {
  return Object.keys(req.headers).some((h) => h.toLowerCase().replaceAll("_", "-") === "tailscale-funnel-request");
}

/**
 * Host and Origin, for every route. A request from the tailnet is one the front door
 * signed for Sosia's own entry (docs/local-names.md in Vulcan, section 9); it comes back
 * as `remote`. Every Tailscale-* and X-Local-Names-* header that is not vouched for is
 * gone afterwards, so no handler can be fooled by one.
 */
export function checkPlace(
  req: IncomingMessage,
  port: number,
  localName?: string | null,
  tailnet?: TailnetPlace | null,
): Place {
  if (!isLoopbackPeer(req)) return { refused: forbidden("Only this computer may call Sosia.") };
  if (isFunnelRequest(req)) return { refused: forbidden("Sosia never answers requests from the public internet.") };
  const remote = fromTailnet(req, { dir: tailnet?.dir, tailnet: tailnet ? "own-sign-in" : null, id: tailnet?.id });
  const host = req.headers.host;
  const ownName = Boolean(localName && nameFromHost(host) === localName);
  const isLocal = !remote && (host === `127.0.0.1:${port}` || host === `localhost:${port}` || ownName);
  if (!isLocal && !(remote && host)) return { refused: forbidden("Sosia answers only its own address.") };
  const origin = req.headers.origin;
  if (origin === undefined) {
    if (req.method === "GET") return { refused: null, remote };
    if (req.url === "/mcp") return { refused: null, remote };
    // Native Vulcan clients send no Origin. Match only their literal routes,
    // never a normalized path that could escape to the window API.
    if (req.method === "POST" && /^\/connect\/(asks|read|end)$/.test(req.url ?? "")) return { refused: null, remote };
    return { refused: forbidden("Only the window may send this.") };
  }
  const expectedScheme = remote ? "https" : "http";
  if (origin !== `${expectedScheme}://${host!.toLowerCase()}`) return { refused: forbidden("Only the window may send this.") };
  return { refused: null, remote };
}

const digest = (text: string): Buffer => createHash("sha256").update(text).digest();

/** Compares in constant time, so the answer's timing tells nothing about the secret. */
export function same(given: string, secret: string): boolean {
  return timingSafeEqual(digest(given), digest(secret));
}

/**
 * The key, for every route but the window's files, POST /api/start, and POST /api/devices/pair.
 * From the tailnet only a paired device's key counts, and here only this start's own key:
 * a device's key cannot pose as this computer by naming it in Host.
 */
export function checkKey(req: IncomingMessage, key: string, device?: (token: string) => boolean): Refusal | null {
  const header = req.headers.authorization;
  const given = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  if (given && (device ? device(given) : same(given, key))) return null;
  return { status: 401, code: "session_ended", message: "Open Sosia again from its start page or with its code." };
}
