// One public web page the owner typed by its address (story rt-19).
// Fetches that single address over https only, never inside a private or local
// network, never following links inside the page. The address a name stands for
// is looked up once, checked, and that same address is the one connected to, so
// a name cannot point somewhere else in between. Every redirect is checked the
// same way. No proxy is used. One time limit covers everything, and what comes
// back is bounded in size, packed and unpacked. A changed page is kept beside
// the old one, and both versions count as one source.
import { createHash } from "node:crypto";
import dns from "node:dns/promises";
import type { IncomingHttpHeaders } from "node:http";
import https from "node:https";
import net from "node:net";
import { pipeline, type Readable } from "node:stream";
import zlib from "node:zlib";

import { getMeta, openTwin } from "../home.ts";
import { htmlText, MAX_TEXT } from "./legacy.ts";
import { ReadError, tidy } from "./read.ts";
import { checkPaperIn } from "../paper-hold.ts";
import { keptOut, MirrorError, write } from "../record.ts";

/** Largest response body Sosia will read from a web page (2 MB). */
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 15_000;
const TOO_SLOW = "The page took too long to answer.";
const NOT_REACHED = "Sosia could not reach that address.";
const PRIVATE = "Addresses inside a local or private network cannot be fetched.";

export interface PageAddress { address: string; family: number }
export type PageLookup = (hostname: string) => Promise<PageAddress[]>;
export interface PageAnswer {
  status: number;
  headers: IncomingHttpHeaders;
  body: AsyncIterable<Uint8Array>;
  /** Stops the answer where it is. */
  close: () => void;
}
/** Asks one address for one page. It connects only to the addresses it is given, and follows nothing. */
export type PageRequest = (url: URL, addresses: readonly PageAddress[], signal: AbortSignal) => Promise<PageAnswer>;

export interface FetchPageOptions {
  request?: PageRequest;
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
  if (a === 192 && b === 88 && c === 99) return true; // 6to4 relays
  if (a === 192 && b === 168) return true; // RFC 1918
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

/** The 8 groups of an IPv6 address, however it is written. Null when it is none. */
function ipv6Groups(ip: string): number[] | null {
  let host: string;
  try {
    // The URL parser writes every form the same way, dotted ends included.
    host = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const [left, right] = host.split("::") as [string, string | undefined];
  const groups = (part: string | undefined): number[] => (part ? part.split(":").map((group) => Number.parseInt(group, 16)) : []);
  const head = groups(left);
  const tail = groups(right);
  const all = right === undefined ? head : [...head, ...Array<number>(Math.max(0, 8 - head.length - tail.length)).fill(0), ...tail];
  return all.length === 8 && all.every((group) => Number.isInteger(group)) ? all : null;
}

/** True unless the address is an ordinary public one. IPv6 is public only inside 2000::/3, without the parts of it that carry another address or are kept for special use. */
export function isPrivateIp(raw: string): boolean {
  const ip = raw.trim().replace(/^\[|\]$/g, "").split("%")[0]!;
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateIpv4(ip);
  const groups = kind === 6 ? ipv6Groups(ip) : null;
  if (!groups) return true;
  const [a, b] = groups as [number, number];
  if ((a & 0xe000) !== 0x2000) return true; // Loopback, IPv4 inside IPv6, NAT64, unique local, link-local, site-local, multicast
  if (a === 0x2001 && (b < 0x0200 || b === 0x0db8)) return true; // Special uses (Teredo among them) and documentation
  if (a === 0x2002) return true; // 6to4: an IPv4 address inside
  if (a === 0x3fff && b < 0x1000) return true; // Documentation
  return false;
}

const LOCAL_ENDINGS = ["localhost", "local", "internal", "home.arpa", "ts.net", "lan"];
/** A name that never means a public site: one word alone, or an ending kept for local and private networks. */
function isLocalHostname(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/\.+$/, "");
  return !name.includes(".") || LOCAL_ENDINGS.some((ending) => name === ending || name.endsWith(`.${ending}`));
}

/** Checks one address: https on its usual port, no sign-in, a public name, and only public places behind it. Gives those places, the only ones to connect to. */
export async function checkPageUrl(raw: string, lookup?: PageLookup): Promise<{ url: URL; addresses: PageAddress[] }> {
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
  if (url.port) throw new ReadError("Addresses with a port number cannot be fetched.");
  url.hash = "";
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const family = net.isIP(host);
  if (family) {
    if (isPrivateIp(host)) throw new ReadError(PRIVATE);
    return { url, addresses: [{ address: host, family }] };
  }
  if (isLocalHostname(host)) throw new ReadError(PRIVATE);
  const resolve = lookup ?? ((name: string) => dns.lookup(name, { all: true, verbatim: true }));
  let addresses: PageAddress[];
  try {
    addresses = await resolve(host);
  } catch {
    throw new ReadError("That address could not be found.");
  }
  if (!addresses.length) throw new ReadError("That address could not be found.");
  if (addresses.some((entry) => isPrivateIp(entry.address))) throw new ReadError(PRIVATE);
  return { url, addresses: addresses.map(({ address }) => ({ address, family: net.isIP(address) })) };
}

const UNPACK: Record<string, () => NodeJS.ReadWriteStream & Readable> = { gzip: zlib.createGunzip, "x-gzip": zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress };

/** The real request. `trust` is for tests, which answer from this computer with a certificate of their own. */
export function requestPage(url: URL, addresses: readonly PageAddress[], signal: AbortSignal, trust: { ca?: string; port?: number } = {}): Promise<PageAnswer> {
  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        host: url.hostname.replace(/^\[|\]$/g, ""),
        port: trust.port ?? 443,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        // Its own agent: no connection is shared, and no proxy from the environment is used.
        agent: new https.Agent({ keepAlive: false }),
        // The name is not looked up again: it can only mean the addresses that were checked.
        lookup: (_name, options, done) => {
          if (options.all) done(null, addresses.map((entry) => ({ ...entry })));
          else done(null, addresses[0]!.address, addresses[0]!.family);
        },
        rejectUnauthorized: true,
        ...(trust.ca ? { ca: trust.ca } : {}),
        headers: { host: url.host, accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1", "accept-encoding": "gzip, br", "user-agent": "Sosia" },
        signal,
      },
      (response) => {
        // Who reads the body hears of a break there; an answer that is dropped unread must not end the program.
        response.on("error", () => {});
        resolve({ status: response.statusCode ?? 0, headers: response.headers, body: response, close: () => response.destroy() });
      },
    );
    request.on("error", reject);
    request.end();
  });
}

/** Reads a body up to maxBytes, counted as it comes over the line and again as it unpacks. */
async function readBody(answer: PageAnswer, maxBytes: number): Promise<Buffer> {
  const tooLarge = () => new ReadError(`This page is too large to fetch (limit is ${Math.round(maxBytes / 1024 / 1024)} MB).`);
  if (Number(answer.headers["content-length"] ?? 0) > maxBytes) throw tooLarge();
  const encoding = (answer.headers["content-encoding"] ?? "").trim().toLowerCase();
  const unpack = encoding && encoding !== "identity" ? (Object.hasOwn(UNPACK, encoding) ? UNPACK[encoding]!() : undefined) : null;
  if (unpack === undefined) throw new ReadError("This page could not be read as text.");
  async function* counted(): AsyncGenerator<Uint8Array> {
    let total = 0;
    for await (const chunk of answer.body) {
      total += chunk.byteLength;
      if (total > maxBytes) throw tooLarge();
      yield chunk;
    }
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  // An error on the way in reaches the loop below through the stream it ends.
  const body: AsyncIterable<Uint8Array> = unpack ? pipeline(counted, unpack, () => {}) as unknown as Readable : counted();
  for await (const chunk of body) {
    total += chunk.byteLength;
    if (total > maxBytes) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function fetchWithin(rawUrl: string, opts: FetchPageOptions, signal: AbortSignal): Promise<FetchedPage> {
  const request = opts.request ?? ((url, addresses, stop) => requestPage(url, addresses, stop));
  let next = rawUrl;
  for (let redirects = 0; ; redirects += 1) {
    const { url, addresses } = await checkPageUrl(next, opts.lookup);
    signal.throwIfAborted();
    const answer = await request(url, addresses, signal);
    try {
      if (answer.status >= 300 && answer.status < 400) {
        const location = answer.headers.location;
        if (!location) throw new ReadError("The page redirected without giving a new address.");
        if (redirects === MAX_REDIRECTS) throw new ReadError("Too many redirects.");
        if (!URL.canParse(location, url.href)) throw new ReadError("The page redirected to an invalid address.");
        next = new URL(location, url).href;
        continue;
      }
      if (answer.status < 200 || answer.status >= 300) throw new ReadError(`The page answered with status ${answer.status}.`);
      const type = (answer.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
      const isPlain = type === "text/plain" || type === "text/markdown";
      if (type && !isPlain && type !== "text/html" && type !== "application/xhtml+xml") throw new ReadError("That address did not return a web page or plain text.");
      const bytes = await readBody(answer, opts.maxBytes ?? MAX_PAGE_BYTES);
      if (!bytes.length) throw new ReadError("This page had no text to read.");
      let text: string;
      try {
        text = tidy(isPlain ? new TextDecoder("utf-8", { fatal: true }).decode(bytes) : htmlText(bytes));
      } catch {
        throw new ReadError("This page could not be read as text.");
      }
      if (!text) throw new ReadError("This page had no readable text.");
      if (text.length > MAX_TEXT) throw new ReadError("This page has too much text to read.");
      return { url: url.href, fetchedAt: opts.now ?? new Date().toISOString(), text };
    } finally {
      answer.close();
    }
  }
}

/** Fetches one public https page. One time limit covers looking up, every redirect and the page itself. */
export async function fetchPage(rawUrl: string, opts: FetchPageOptions = {}): Promise<FetchedPage> {
  const limit = new AbortController();
  const late = new Promise<never>((_, reject) => limit.signal.addEventListener("abort", () => reject(new ReadError(TOO_SLOW)), { once: true }));
  const timer = setTimeout(() => limit.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    // A name lookup cannot be stopped, so the wait for it is.
    return await Promise.race([fetchWithin(rawUrl, opts, limit.signal), late]);
  } catch (error) {
    if (limit.signal.aborted) throw new ReadError(TOO_SLOW);
    throw error instanceof ReadError ? error : new ReadError(NOT_REACHED);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches one public web page and keeps its text with its address and date.
 * Fetching the same unchanged page again is a no-op; fetching a changed page
 * keeps the new version beside the old one, and both count as one source.
 * A mirror refuses before anything is asked for.
 */
export async function addPage(home: string, rawUrl: string, opts: FetchPageOptions = {}): Promise<AddedPage> {
  const twin = openTwin(home);
  try {
    if (getMeta(twin, "mode") !== "own") throw new MirrorError();
  } finally {
    twin.close();
  }
  const page = await fetchPage(rawUrl, opts);
  const hash = createHash("sha256").update(`page:${page.url}\n${page.text}`).digest("hex");
  const textHash = createHash("sha256").update(page.text).digest("hex");
  keptOut(home, "document", [hash, textHash]);
  return write(home, (db) => {
    const kept = db
      .prepare("SELECT d.hash FROM documents d JOIN twin_meta m ON m.key = 'page-url:' || d.hash WHERE m.value = ? ORDER BY d.added_at DESC, d.id DESC LIMIT 1")
      .get(page.url) as { hash: string } | undefined;
    const inserted = db
      .prepare("INSERT INTO documents (name, hash, file, text, added_at, read_note) VALUES (?, ?, NULL, ?, ?, NULL) ON CONFLICT (hash) DO NOTHING")
      .run(page.url, hash, page.text, page.fetchedAt);
    db.prepare("INSERT INTO twin_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(`page-url:${hash}`, page.url);
    // The page says again what an earlier version said: that version is the newest one now.
    const back = !inserted.changes && kept !== undefined && kept.hash !== hash;
    if (back) db.prepare("UPDATE documents SET added_at = ? WHERE hash = ?").run(page.fetchedAt, hash);
    const row = db.prepare("SELECT id, name, text, added_at FROM documents WHERE hash = ?").get(hash) as { id: number; name: string; text: string; added_at: string };
    checkPaperIn(db, Number(row.id), row.name, row.text, { now: page.fetchedAt });
    return {
      as: "document" as const,
      link: `sosia:document/${row.id}`,
      id: Number(row.id),
      name: row.name,
      url: page.url,
      fetchedAt: row.added_at,
      added: Number(inserted.changes) > 0 || back,
      lines: row.text ? row.text.split("\n").length : 0,
      pages: null,
      note: null,
      text: row.text,
    };
  });
}
