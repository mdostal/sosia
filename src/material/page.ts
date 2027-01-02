// One public web page the owner typed by its address (story rt-19), plus optional
// same-host, sitemap and PDF options for listing the owner's own website (story rt-69).
// Fetches over https only, never inside a private or local network. The address a
// name stands for is looked up once, checked, and that same address is the one
// connected to, so a name cannot point somewhere else in between. Every redirect
// is checked the same way. No proxy is used. One time limit covers everything, and
// what comes back is bounded in size, packed and unpacked. A changed page is kept
// beside the old one, and both versions count as one source.
import { createHash } from "node:crypto";
import dns from "node:dns/promises";
import type { IncomingHttpHeaders } from "node:http";
import https from "node:https";
import net from "node:net";
import { pipeline, type Readable } from "node:stream";
import zlib from "node:zlib";

import { Parser } from "htmlparser2";

import { getMeta, openTwin } from "../home.ts";
import { checkPaperIn } from "../paper-hold.ts";
import { keptOut, MirrorError, write } from "../record.ts";
import { htmlTextSteps, MAX_TEXT } from "./legacy.ts";
import { ReadError, readFile, tidy } from "./read.ts";
import { feedHtml, Pace, plainHost, runSteps, type Steps } from "./steps.ts";

/** Largest response body Sosia will read from a web page (2 MB). */
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
/** Largest unpacked sitemap Sosia will read (5 MB). */
export const MAX_SITEMAP_BYTES = 5 * 1024 * 1024;
/** Largest PDF Sosia will read from a web page (10 MB). */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
/** Shown when an HTML page has no visible text without running scripts. */
export const SCRIPT_ONLY_PAGE = "This page shows nothing without scripts. Save it and add the file.";

/** How deep tags may stand in each other; the same as for the text of a page (legacy.ts). */
export const MAX_HTML_DEPTH = 64;
/** The longest address Sosia asks for. */
const MAX_URL_CHARS = 16 * 1024;
const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 15_000;
const TOO_SLOW = "The page took too long to answer.";
const NOT_REACHED = "Sosia could not reach that address.";
const PRIVATE = "Addresses inside a local or private network cannot be fetched.";
const OTHER_HOST = "That address is on another host.";

export type PageType = "html" | "text" | "xml" | "pdf";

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
  /** When set, every request and every redirect must stay on this host. */
  sameHost?: string;
  /** Allowed content kinds. When omitted, only web pages and plain text are read (as before). */
  types?: readonly PageType[];
  /** Secondary host allowed only when the first page redirected between www. and bare domain. */
  sameHostAlt?: string;
  /** Optional caller abort signal (e.g. an overall time limit). */
  signal?: AbortSignal;
  /** Optional remaining total-bytes cap that further bounds the per-kind limit without ever raising it. */
  byteBudget?: number;
  /** Optional callback notified with the bytes read for this fetch. */
  onBytes?: (bytes: number) => void;
}

export interface FetchedPage {
  url: string;
  fetchedAt: string;
  text: string;
  pages?: number | null;
  note?: "pictures only" | "no text" | null;
  rawHash?: string;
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
  pages: number | null;
  note: "pictures only" | "no text" | null;
  text: string;
}

/** Thrown when a fetch exceeds the caller's remaining total byte budget rather than the per-page limit. */
export class ByteBudgetError extends ReadError {
  constructor(message = "The total size limit was reached.") {
    super(message);
    this.name = "ByteBudgetError";
  }
}

/**
 * An answer that settles what stands at an address: nothing ("missing"), a web page where
 * something else was asked for ("web page"), another kind of file ("other type"), or a
 * place Sosia does not ask ("other host", "refused"). Every other ReadError of a fetch (a limit, a
 * failure of the site or of the line) leaves it unknown.
 */
export class SettledError extends ReadError {
  readonly why: "missing" | "web page" | "other type" | "other host" | "refused";
  constructor(message: string, why: SettledError["why"]) {
    super(message);
    this.why = why;
  }
}
const refused = (message: string): SettledError => new SettledError(message, "refused");

/** Thrown when the time for one page is over. */
export class SlowError extends ReadError {
  constructor() {
    super(TOO_SLOW);
  }
}

/** Thrown when an answer is larger than one page may be. */
export class TooLargeError extends ReadError {}

/** True when two hostnames are the bare/www. pair for the same domain (exactly one leading www.). */
export function isWwwPair(a: string, b: string): boolean {
  const left = plainHost(a);
  const right = plainHost(b);
  if (!left || !right || left === right) return false;
  if (!left.startsWith("www.") && right === `www.${left}`) return true;
  if (!right.startsWith("www.") && left === `www.${right}`) return true;
  return false;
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
  if (raw.length > 100) return true; // Longer than any address can be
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
  const name = plainHost(hostname);
  return !name.includes(".") || LOCAL_ENDINGS.some((ending) => name === ending || name.endsWith(`.${ending}`));
}

/** Parses and checks the address syntax and local/private name rules, before any DNS lookup. */
export function parsePageUrl(raw: string): { url: URL; host: string; family: number } {
  if (raw.length > MAX_URL_CHARS) throw new ReadError("That web address is too long.");
  const trimmed = raw.trim();
  if (!trimmed) throw new ReadError("Type a web address starting with https://.");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new ReadError("That is not a valid web address.");
  }
  if (url.protocol !== "https:") throw refused("Only https:// addresses can be fetched.");
  if (url.username || url.password) throw refused("Addresses with a username or password are not allowed.");
  if (url.port) throw refused("Addresses with a port number cannot be fetched.");
  if (!plainHost(url.hostname)) throw refused("That is not a valid web address.");
  url.hash = "";
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const family = net.isIP(host);
  if (family) {
    if (isPrivateIp(host)) throw refused(PRIVATE);
  } else if (isLocalHostname(host)) {
    throw refused(PRIVATE);
  }
  return { url, host, family };
}

/** Checks one address: https on its usual port, no sign-in, a public name, and only public places behind it. Gives those places, the only ones to connect to. */
export async function checkPageUrl(raw: string, lookup?: PageLookup): Promise<{ url: URL; addresses: PageAddress[] }> {
  const { url, host, family } = parsePageUrl(raw);
  if (family) return { url, addresses: [{ address: host, family }] };
  const resolve = lookup ?? ((name: string) => dns.lookup(name, { all: true, verbatim: true }));
  let addresses: PageAddress[];
  try {
    addresses = await resolve(host);
  } catch {
    throw new ReadError("That address could not be found.");
  }
  if (!addresses.length) throw new ReadError("That address could not be found.");
  if (addresses.some((entry) => isPrivateIp(entry.address))) throw refused(PRIVATE);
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

/** Unpacks a body and hands on each piece at once, so that what came before a break is not lost with it. */
function unpackBody(packed: () => AsyncGenerator<Uint8Array>, unpack: NodeJS.ReadWriteStream & Readable, take: (chunk: Uint8Array) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    unpack.on("data", (chunk: Uint8Array) => {
      try {
        take(chunk);
      } catch (error) {
        unpack.destroy(error as Error);
      }
    });
    // Done is when the last piece is out. The pipeline calls itself done once all is in, before a missing end shows.
    unpack.on("end", resolve);
    unpack.on("error", reject);
    pipeline(packed, unpack, (error) => {
      if (error) reject(error);
    });
  });
}

/**
 * Reads a body up to maxBytes, counted as it comes over the line and again as it unpacks.
 * With `partial`, what was read stands there too, up to maxBytes, when this throws.
 */
async function readBody(
  answer: PageAnswer,
  maxBytes: number,
  opts: { unpackGzipBody?: boolean; forceGzipBody?: boolean; onBytes?: (bytes: number) => void; baseCap?: number; byteBudget?: number; partial?: Uint8Array[] } = {},
): Promise<Buffer> {
  const limitMb = Math.max(1, Math.round(maxBytes / 1024 / 1024));
  const tooLarge = () => new TooLargeError(`This page is too large to fetch (limit is ${limitMb} MB).`);
  const overLimit = (size: number): ReadError =>
    opts.byteBudget !== undefined && size > opts.byteBudget && size <= (opts.baseCap ?? maxBytes)
      ? new ByteBudgetError()
      : tooLarge();
  const contentLength = Number(answer.headers["content-length"] ?? 0);
  // A body that may be kept in part is read up to the limit instead; the count below stops it there.
  if (contentLength > maxBytes && !opts.partial) throw overLimit(contentLength);
  const encoding = (answer.headers["content-encoding"] ?? "").trim().toLowerCase();
  const headerUnpack = encoding && encoding !== "identity" ? (Object.hasOwn(UNPACK, encoding) ? UNPACK[encoding]!() : undefined) : null;
  if (headerUnpack === undefined) throw new ReadError("This page could not be read as text.");

  let wireTotal = 0;
  let outTotal = 0;
  const chunks: Uint8Array[] = opts.partial ?? [];
  const take = (chunk: Uint8Array): void => {
    const room = maxBytes - outTotal;
    outTotal += chunk.byteLength;
    if (outTotal <= maxBytes) {
      chunks.push(chunk);
      return;
    }
    if (opts.partial && room > 0) chunks.push(chunk.subarray(0, room));
    throw overLimit(outTotal);
  };
  try {
    if (headerUnpack) {
      async function* counted(): AsyncGenerator<Uint8Array> {
        for await (const chunk of answer.body) {
          wireTotal += chunk.byteLength;
          if (wireTotal > maxBytes) throw overLimit(wireTotal);
          yield chunk;
        }
      }
      await unpackBody(counted, headerUnpack, take);
      return Buffer.concat(chunks);
    }

    // For XML sitemaps served as .xml.gz (without Content-Encoding), sniff gzip magic bytes and stream-unpack under maxBytes.
    if (opts.unpackGzipBody || opts.forceGzipBody) {
      const iter = answer.body[Symbol.asyncIterator]();
      const headChunks: Uint8Array[] = [];
      let headLen = 0;
      while (headLen < 2) {
        const step = await iter.next();
        if (step.done) break;
        const chunk = step.value;
        wireTotal += chunk.byteLength;
        headChunks.push(chunk);
        headLen += chunk.byteLength;
      }
      const head = headChunks.length ? Buffer.concat(headChunks) : Buffer.alloc(0);
      const isGzip = Boolean(opts.forceGzipBody) || (head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b);
      if (isGzip) {
        async function* restCounted(): AsyncGenerator<Uint8Array> {
          if (wireTotal > maxBytes) throw overLimit(wireTotal);
          if (head.length) yield head;
          for (;;) {
            const step = await iter.next();
            if (step.done) break;
            const chunk = step.value;
            wireTotal += chunk.byteLength;
            if (wireTotal > maxBytes) throw overLimit(wireTotal);
            yield chunk;
          }
        }
        await unpackBody(restCounted, zlib.createGunzip(), take);
        return Buffer.concat(chunks);
      }
      if (head.length) take(head);
      for (;;) {
        const step = await iter.next();
        if (step.done) break;
        wireTotal += step.value.byteLength;
        take(step.value);
      }
      return Buffer.concat(chunks);
    }

    for await (const chunk of answer.body) {
      wireTotal += chunk.byteLength;
      take(chunk);
    }
    return Buffer.concat(chunks);
  } finally {
    opts.onBytes?.(Math.max(wireTotal, outTotal));
  }
}

/** True when an HTML document contains any <script> element, as deep as its text is read. */
export function hasScriptTag(bytes: Uint8Array): boolean {
  return runSteps(hasScriptSteps(bytes));
}

function* hasScriptSteps(bytes: Uint8Array): Steps<boolean> {
  let found = false;
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  let depth = 0;
  const parser = new Parser({
    onopentag(name) {
      depth += 1;
      if (name === "script") found = true;
    },
    onclosetag() {
      depth -= 1;
    },
  });
  yield* feedHtml(parser, text, () => found || depth > MAX_HTML_DEPTH);
  return found;
}

export interface RawFetchedPage {
  url: string;
  kind: PageType;
  bytes: Buffer;
  contentType: string;
  /** Non-null only when `allowWwwRedirect` was enabled and a redirect crossed between www. and bare domain. */
  wwwRedirectHost: string | null;
  /** True when the body did not come to its end: `bytes` is what came before a limit or a break. Only with `keepPartial`. */
  cutOff: boolean;
  /** What ended it early. */
  cutBy?: unknown;
  /** When the time for this page is over (by performance.now()). Reading its text counts too. */
  until: number;
}

export interface FetchRawOptions extends FetchPageOptions {
  /** Internal: allow a redirect between bare domain and www. on the first page of a site. */
  allowWwwRedirect?: boolean;
  /** Internal: when a limit or a break ends the body early, give what came before it, marked `cutOff`, instead of an error. */
  keepPartial?: boolean;
}

/** A body on its way in, for `keepPartial`. */
interface PartialPage {
  page: Omit<RawFetchedPage, "bytes" | "cutOff" | "cutBy" | "until">;
  chunks: Uint8Array[];
}

function classifyType(contentType: string, pathname: string, allowed: readonly PageType[] | undefined): { kind: PageType; forceGzipBody: boolean } {
  const type = contentType.split(";")[0]!.trim().toLowerCase();
  const isPlain = type === "text/plain" || type === "text/markdown";
  const isHtml = type === "text/html" || type === "application/xhtml+xml";
  const isPdf = type === "application/pdf";
  const isGzipType = type === "application/gzip" || type === "application/x-gzip";
  const isXml =
    type === "application/xml" ||
    type === "text/xml" ||
    type === "application/rss+xml" ||
    type === "application/atom+xml" ||
    isGzipType ||
    (type === "application/octet-stream" && /\.gz$/i.test(pathname));

  if (!allowed) {
    if (type && !isPlain && !isHtml) throw new ReadError("That address did not return a web page or plain text.");
    return { kind: isPlain ? "text" : "html", forceGzipBody: false };
  }

  const allow = new Set<PageType>(allowed);
  if (isPdf && allow.has("pdf")) return { kind: "pdf", forceGzipBody: false };
  if (isXml && allow.has("xml")) return { kind: "xml", forceGzipBody: isGzipType };
  if (isHtml && allow.has("html")) return { kind: "html", forceGzipBody: false };
  if (isPlain && allow.has("text")) return { kind: "text", forceGzipBody: false };
  if (!type) {
    if (allow.has("html")) return { kind: "html", forceGzipBody: false };
    if (allow.has("text")) return { kind: "text", forceGzipBody: false };
    if (allow.has("xml")) return { kind: "xml", forceGzipBody: false };
  }
  throw new SettledError("That address did not return an allowed type.", isHtml ? "web page" : "other type");
}

async function fetchRawWithin(rawUrl: string, opts: FetchRawOptions, signal: AbortSignal, onBody: (partial: PartialPage) => void): Promise<Omit<RawFetchedPage, "until">> {
  const request = opts.request ?? ((url, addresses, stop) => requestPage(url, addresses, stop));
  const sameHost = opts.sameHost ? plainHost(opts.sameHost) : null;
  let sameHostAlt = opts.sameHostAlt && sameHost && isWwwPair(sameHost, opts.sameHostAlt) ? plainHost(opts.sameHostAlt) : null;
  let wwwRedirectHost: string | null = null;

  let next = rawUrl;
  for (let redirects = 0; ; redirects += 1) {
    const parsed = parsePageUrl(next);
    const currentHost = plainHost(parsed.host);
    if (sameHost !== null) {
      const allowedHost = currentHost === sameHost || (sameHostAlt !== null && currentHost === sameHostAlt);
      if (!allowedHost) {
        if (opts.allowWwwRedirect && redirects > 0 && sameHostAlt === null && isWwwPair(sameHost, currentHost)) {
          sameHostAlt = currentHost;
          wwwRedirectHost = currentHost;
        } else {
          throw new SettledError(OTHER_HOST, "other host");
        }
      }
    }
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
      if (answer.status === 404 || answer.status === 410) throw new SettledError(`The page answered with status ${answer.status}.`, "missing");
      if (answer.status < 200 || answer.status >= 300) throw new ReadError(`The page answered with status ${answer.status}.`);
      const contentType = answer.headers["content-type"] ?? "";
      const { kind, forceGzipBody } = classifyType(contentType, url.pathname, opts.types);
      const defaultCap = kind === "pdf" ? MAX_PDF_BYTES : kind === "xml" ? MAX_SITEMAP_BYTES : MAX_PAGE_BYTES;
      const baseCap = opts.maxBytes ?? defaultCap;
      const maxBytes = opts.byteBudget !== undefined ? Math.min(baseCap, opts.byteBudget) : baseCap;
      const page = { url: url.href, kind, contentType, wwwRedirectHost };
      const partial: Uint8Array[] | undefined = opts.keepPartial ? [] : undefined;
      if (partial) onBody({ page, chunks: partial });
      const bytes = await readBody(answer, maxBytes, {
        unpackGzipBody: kind === "xml",
        forceGzipBody,
        onBytes: opts.onBytes,
        baseCap,
        byteBudget: opts.byteBudget,
        partial,
      });
      return { ...page, bytes, cutOff: false };
    } finally {
      answer.close();
    }
  }
}

/** Internal helper shared by fetchPage and page-list.ts: enforces all SSRF, redirect, sameHost, size and timeout checks. */
export async function fetchRawPage(rawUrl: string, opts: FetchRawOptions = {}): Promise<RawFetchedPage> {
  if (opts.signal?.aborted) throw new SlowError();
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const until = performance.now() + timeoutMs;
  const limit = new AbortController();
  const onParentAbort = () => limit.abort();
  opts.signal?.addEventListener("abort", onParentAbort, { once: true });
  const late = new Promise<never>((_, reject) => limit.signal.addEventListener("abort", () => reject(new SlowError()), { once: true }));
  const timer = setTimeout(() => limit.abort(), timeoutMs);
  let begun: PartialPage | null = null;
  const onBody = (partial: PartialPage): void => void (begun = partial);
  try {
    // A name lookup cannot be stopped, so the wait for it is.
    return { ...(await Promise.race([fetchRawWithin(rawUrl, opts, limit.signal, onBody), late])), until };
  } catch (error) {
    const came = begun as PartialPage | null;
    if (came) return { ...came.page, bytes: Buffer.concat(came.chunks), cutOff: true, cutBy: limit.signal.aborted ? new SlowError() : error, until };
    if (limit.signal.aborted) throw new SlowError();
    throw error instanceof ReadError ? error : new ReadError(NOT_REACHED);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onParentAbort);
  }
}

/** Ends the reading of a page's text when its time is over or its caller stopped. */
function paceOf(raw: RawFetchedPage, signal?: AbortSignal): Pace {
  return new Pace(() => (signal?.aborted || performance.now() > raw.until ? new SlowError() : null));
}

/** Waits for work that cannot be stopped, no longer than the page's time. */
async function inTime<T>(raw: RawFetchedPage, signal: AbortSignal | undefined, work: Promise<T>): Promise<T> {
  let end = (): void => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const over = new Promise<never>((_, reject) => {
    end = () => reject(new SlowError());
    if (signal?.aborted) end();
    signal?.addEventListener("abort", end, { once: true });
    timer = setTimeout(end, Math.max(0, raw.until - performance.now()));
  });
  try {
    return await Promise.race([work, over]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", end);
  }
}

/** Fetches one public https page. One time limit covers looking up, every redirect the page itself and reading it. */
export async function fetchPage(rawUrl: string, opts: FetchPageOptions = {}): Promise<FetchedPage> {
  const raw = await fetchRawPage(rawUrl, opts);
  const fetchedAt = opts.now ?? new Date().toISOString();
  if (!raw.bytes.length) throw new ReadError("This page had no text to read.");

  if (raw.kind === "pdf") {
    const read = await inTime(raw, opts.signal, readFile("page.pdf", raw.bytes));
    if (read.text.length > MAX_TEXT) throw new ReadError("This page has too much text to read.");
    const rawHash = createHash("sha256").update(raw.bytes).digest("hex");
    return {
      url: raw.url,
      fetchedAt,
      text: read.text,
      pages: read.pages,
      note: read.text.trim() ? null : read.note ?? "no text",
      rawHash,
    };
  }

  const pace = paceOf(raw, opts.signal);
  let text: string;
  try {
    if (raw.kind === "text" || raw.kind === "xml") {
      text = tidy(new TextDecoder("utf-8", { fatal: true }).decode(raw.bytes));
    } else {
      text = tidy(await pace.run(htmlTextSteps(raw.bytes)));
    }
  } catch (error) {
    if (error instanceof SlowError) throw error;
    throw new ReadError("This page could not be read as text.");
  }
  if (!text) {
    if (raw.kind === "html" && (await pace.run(hasScriptSteps(raw.bytes)))) throw new ReadError(SCRIPT_ONLY_PAGE);
    throw new ReadError("This page had no readable text.");
  }
  if (text.length > MAX_TEXT) throw new ReadError("This page has too much text to read.");
  return { url: raw.url, fetchedAt, text };
}

/**
 * Fetches one public web page and keeps its text with its address and date.
 * Fetching the same unchanged page again is a no-op; fetching a changed page
 * keeps the new version beside the old one, and both versions count as one source.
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
  const requestedUrl = parsePageUrl(rawUrl).url.href;
  const hash =
    page.rawHash && !page.text
      ? createHash("sha256").update(`page:${page.url}\nbytes:${page.rawHash}`).digest("hex")
      : createHash("sha256").update(`page:${page.url}\n${page.text}`).digest("hex");
  const prints = page.text
    ? [hash, createHash("sha256").update(page.text).digest("hex")]
    : [hash, ...(page.rawHash ? [page.rawHash] : [])];
  keptOut(home, "document", prints);
  const readNote = page.note === "pictures only" ? "pictures only" : null;
  return write(home, (db) => {
    const kept = db
      .prepare("SELECT d.hash FROM documents d JOIN twin_meta m ON m.key = 'page-url:' || d.hash WHERE m.value = ? ORDER BY d.added_at DESC, d.id DESC LIMIT 1")
      .get(page.url) as { hash: string } | undefined;
    const inserted = db
      .prepare("INSERT INTO documents (name, hash, file, text, added_at, read_note) VALUES (?, ?, NULL, ?, ?, ?) ON CONFLICT (hash) DO NOTHING")
      .run(page.url, hash, page.text, page.fetchedAt, readNote);
    db.prepare("INSERT INTO twin_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(`page-url:${hash}`, page.url);
    if (requestedUrl !== page.url) {
      const existing = db.prepare("SELECT value FROM twin_meta WHERE key = ?").get(`page-listed-url:${hash}`) as { value: string } | undefined;
      let aliases: string[] = [];
      if (existing?.value) {
        try {
          const parsed = JSON.parse(existing.value);
          if (Array.isArray(parsed)) aliases = parsed.filter((entry): entry is string => typeof entry === "string");
        } catch {
          aliases = [];
        }
      }
      if (!aliases.includes(requestedUrl)) aliases.push(requestedUrl);
      db.prepare("INSERT INTO twin_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(
        `page-listed-url:${hash}`,
        JSON.stringify(aliases),
      );
    }
    // The page says again what an earlier version said: that version is the newest one now.
    const back = !inserted.changes && kept !== undefined && kept.hash !== hash;
    if (back) db.prepare("UPDATE documents SET added_at = ? WHERE hash = ?").run(page.fetchedAt, hash);
    const row = db.prepare("SELECT id, name, text, added_at, read_note FROM documents WHERE hash = ?").get(hash) as {
      id: number;
      name: string;
      text: string;
      added_at: string;
      read_note: "pictures only" | null;
    };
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
      pages: page.pages ?? null,
      note: row.text.trim() ? null : row.read_note ?? page.note ?? null,
      text: row.text,
    };
  });
}
