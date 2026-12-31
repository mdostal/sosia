// One public web page the owner typed by its address (story rt-19).
// Fetches that single address over https only, never inside a private or local
// network, never following links inside the page. Redirects are checked before
// they are followed, and responses are bounded in size and time. A changed page
// is kept beside the old one, and both versions count as one source.
import { createHash } from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";

import { htmlText, MAX_TEXT } from "./legacy.ts";
import { ReadError, tidy } from "./read.ts";
import { keptOut, write } from "../record.ts";

/** Largest response body Sosia will read from a web page (2 MB). */
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 15_000;

export type PageLookup = (hostname: string) => Promise<Array<{ address: string; family: number }>>;
export type PageFetch = typeof globalThis.fetch;

export interface FetchPageOptions {
  fetch?: PageFetch;
  lookup?: PageLookup;
  now?: string;
  maxBytes?: number;
  timeoutMs?: number;
}

export interface FetchedPage {
  url: string;
  fetchedAt: string;
  text: string;
}

export interface AddedPage {
  as: "document";
  link: string;
  id: number;
  name: string;
  url: string;
  fetchedAt: string;
  added: boolean;
  lines: number;
  pages: null;
  note: null;
  text: string;
}

/** True when an IPv4 address is loopback, private, link-local, CGNAT, multicast or reserved. */
function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / Tailscale
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true; // RFC 1918
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

/** True when an IPv4 or IPv6 address is private, local, loopback, link-local or non-routable. */
export function isPrivateIp(raw: string): boolean {
  const ip = raw.trim().replace(/^\[|\]$/g, "").split("%")[0]!.toLowerCase();
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateIpv4(ip);
  if (kind !== 6) return true;
  if (ip === "::" || ip === "::1") return true;
  // IPv4-mapped IPv6: ::ffff:a.b.c.d or ::ffff:xxxx:yyyy
  const mappedDotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mappedDotted) return isPrivateIpv4(mappedDotted[1]!);
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip);
  if (mappedHex) {
    const hi = Number.parseInt(mappedHex[1]!, 16);
    const lo = Number.parseInt(mappedHex[2]!, 16);
    return isPrivateIpv4(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
  }
  const first = ip.split(":")[0] || "0";
  const lead = Number.parseInt(first, 16);
  if ((lead & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((lead & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((lead & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (ip.startsWith("100::") || ip.startsWith("2001:db8:")) return true;
  return false;
}

function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  return h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".home.arpa");
}

/** Validates one URL: https only, no credentials, public host and public resolved IPs only. */
export async function validatePageUrl(raw: string, lookup?: PageLookup): Promise<URL> {
  const trimmed = raw.trim();
  if (!trimmed) throw new ReadError("Type a web address starting with https://.");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new ReadError("That is not a valid web address.");
  }
  if (url.protocol !== "https:") throw new ReadError("Only https:// addresses can be fetched.");
  if (url.username || url.password) throw new ReadError("Addresses with a username or password are not allowed.");
  url.hash = "";
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || isLocalHostname(host)) throw new ReadError("Addresses inside a local or private network cannot be fetched.");
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new ReadError("Addresses inside a local or private network cannot be fetched.");
    return url;
  }
  const resolve = lookup ?? ((h: string) => dns.lookup(h, { all: true, verbatim: true }));
  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await resolve(host);
  } catch {
    throw new ReadError("That address could not be found.");
  }
  if (!addresses.length) throw new ReadError("That address could not be found.");
  if (addresses.some((entry) => isPrivateIp(entry.address))) {
    throw new ReadError("Addresses inside a local or private network cannot be fetched.");
  }
  return url;
}

/** Reads a response body up to maxBytes, refusing oversized responses. */
async function readBoundedBody(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = response.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new ReadError(`This page is too large to fetch (limit is ${Math.round(maxBytes / 1024 / 1024)} MB).`);
    }
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ReadError(`This page is too large to fetch (limit is ${Math.round(maxBytes / 1024 / 1024)} MB).`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Fetches one public https page, validating every redirect target and bounding size and time. */
export async function fetchPage(rawUrl: string, opts: FetchPageOptions = {}): Promise<FetchedPage> {
  const doFetch = opts.fetch ?? globalThis.fetch;
  const maxBytes = opts.maxBytes ?? MAX_PAGE_BYTES;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchedAt = opts.now ?? new Date().toISOString();

  let current = await validatePageUrl(rawUrl, opts.lookup);
  let response: Response | undefined;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    try {
      response = await doFetch(current.href, {
        method: "GET",
        redirect: "manual",
        headers: { accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1" },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (error instanceof ReadError) throw error;
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
        throw new ReadError("The page took too long to answer.");
      }
      throw new ReadError("Sosia could not reach that address.");
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      const location = response.headers.get("location");
      if (!location) throw new ReadError("The page redirected without giving a new address.");
      if (redirects === MAX_REDIRECTS) throw new ReadError("Too many redirects.");
      let nextUrl: URL;
      try {
        nextUrl = new URL(location, current);
      } catch {
        throw new ReadError("The page redirected to an invalid address.");
      }
      current = await validatePageUrl(nextUrl.href, opts.lookup);
      continue;
    }
    break;
  }
  if (!response) throw new ReadError("Sosia could not reach that address.");
  if (response.status < 200 || response.status >= 300) {
    await response.body?.cancel().catch(() => {});
    throw new ReadError(`The page answered with status ${response.status}.`);
  }
  const contentType = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  const isHtml = !contentType || contentType === "text/html" || contentType === "application/xhtml+xml";
  const isPlain = contentType === "text/plain" || contentType === "text/markdown";
  if (!isHtml && !isPlain) {
    await response.body?.cancel().catch(() => {});
    throw new ReadError("That address did not return a web page or plain text.");
  }

  const bytes = await readBoundedBody(response, maxBytes);
  if (!bytes.length) throw new ReadError("This page had no text to read.");
  let text: string;
  try {
    text = tidy(isPlain ? new TextDecoder("utf-8", { fatal: true }).decode(bytes) : htmlText(bytes));
  } catch {
    throw new ReadError("This page could not be read as text.");
  }
  if (!text) throw new ReadError("This page had no readable text.");
  if (text.length > MAX_TEXT) throw new ReadError("This page has too much text to read.");
  return { url: current.href, fetchedAt, text };
}

/**
 * Fetches one public web page and keeps its text with its address and date.
 * Fetching the same unchanged page again is a no-op; fetching a changed page
 * keeps the new version beside the old one, and both count as one source.
 */
export async function addPage(home: string, rawUrl: string, opts: FetchPageOptions = {}): Promise<AddedPage> {
  const page = await fetchPage(rawUrl, opts);
  const hash = createHash("sha256").update(`page:${page.url}\n${page.text}`).digest("hex");
  const textHash = createHash("sha256").update(page.text).digest("hex");
  keptOut(home, "document", [hash, textHash]);
  return write(home, (db) => {
    const inserted = db
      .prepare("INSERT INTO documents (name, hash, file, text, added_at, read_note) VALUES (?, ?, NULL, ?, ?, NULL) ON CONFLICT (hash) DO NOTHING")
      .run(page.url, hash, page.text, page.fetchedAt);
    db.prepare("INSERT INTO twin_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(`page-url:${hash}`, page.url);
    const row = db.prepare("SELECT id, name, text, added_at FROM documents WHERE hash = ?").get(hash) as { id: number; name: string; text: string; added_at: string };
    return {
      as: "document" as const,
      link: `sosia:document/${row.id}`,
      id: Number(row.id),
      name: row.name,
      url: page.url,
      fetchedAt: row.added_at,
      added: Number(inserted.changes) > 0,
      lines: row.text ? row.text.split("\n").length : 0,
      pages: null,
      note: null,
      text: row.text,
    };
  });
}
