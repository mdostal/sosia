// Listing and taking pages from the owner's own website (story rt-69).
// Finds pages from robots.txt / /sitemap.xml (up to depth 2, 5 MB unpacked),
// else from links on the given page and one step further, on the same host only.
// Strictly bounded in requests (60), pages (60), total bytes (50 MB), total time
// (5 min), concurrency (1), and per-page limits (2 MB HTML/text, 10 MB PDF).
// Keeps the last list in page-list.json with an id; takePages accepts only
// addresses from that list, re-checks every one, and adds it via addPage.
import { createHash, randomUUID } from "node:crypto";

import { Parser } from "htmlparser2";
import { SaxesParser } from "saxes";

import { ForgottenError } from "../choices.ts";
import { getMeta, openTwin } from "../home.ts";
import { MirrorError } from "../record.ts";
import { htmlDecodeSteps, htmlTextSteps } from "./legacy.ts";
import {
  addPage,
  ByteBudgetError,
  fetchRawPage,
  isWwwPair,
  MAX_HTML_DEPTH,
  MAX_SITEMAP_BYTES,
  parsePageUrl,
  requestPage,
  SCRIPT_ONLY_PAGE,
  SettledError,
  SlowError,
  TooLargeError,
  type AddedPage,
  type PageLookup,
  type PageRequest,
  type RawFetchedPage,
} from "./page.ts";
import { readPageList, savePageList, urlKey, type ListedPage } from "./page-list-store.ts";
import { ReadError, tidy } from "./read.ts";
import { feedHtml, Pace, plainHost, runSteps, type Steps } from "./steps.ts";

export { PAGE_LIST_FILE, prunePageList, readPageList, type ListedPage, type SavedPageList } from "./page-list-store.ts";

export const MAX_LIST_REQUESTS = 60;
export const MAX_LIST_PAGES = 60;
export const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
export const MAX_TOTAL_MS = 5 * 60 * 1000;
export const MAX_SITEMAP_DEPTH = 2;
export const MAX_TAKE_URLS = 60;

const MAX_XML_DEPTH = 64;
const XML_CHUNK_CHARS = 1024;
const MAX_XML_NAME_LEN = 256;
const MAX_XML_ATTRS = 64;
const MAX_XML_ATTR_CHARS = 8192;
/** The longest address, and the longest line of a robots.txt, that is looked at. */
const MAX_LOC_CHARS = 4096;
/** The addresses that wait to be asked for, for a whole list: how many, and how long all together. */
const MAX_WAITING = 5000;
const MAX_WAITING_CHARS = 2 * 1024 * 1024;
/** Addresses a list remembers to have seen, each by a short print of it. */
const MAX_SEEN = 50_000;
/** What is read of a title before its markup is taken out. */
const MAX_RAW_TITLE_CHARS = 4096;
/** How long a file that came only in part may still be read, when its own time is over. */
const READ_ON_MS = 1000;
const MAX_TITLE_CHARS = 200;
const MAX_TITLE_STRIP_PASSES = 8;
/** Entries read from one sitemap, links from one page, lines from robots.txt. */
const MAX_SITEMAP_ENTRIES = 5000;
const SITEMAP_NAMESPACES = new Set([
  "http://www.sitemaps.org/schemas/sitemap/0.9",
  "https://www.sitemaps.org/schemas/sitemap/0.9",
  "http://www.google.com/schemas/sitemap/0.84",
  "https://www.google.com/schemas/sitemap/0.84",
]);
const ASSET_EXTENSIONS = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp|tiff?|css|m?js|cjs|map|woff2?|ttf|otf|eot|mp4|webm|mov|avi|mp3|wav|ogg|m4a|flac|zip|tar|gz|tgz|bz2|xz|7z|rar|dmg|exe|bin|iso|wasm)$/i;

export interface ListOptions {
  /** When given, checks the twin is not a mirror, persists page-list.json and returns its list id. */
  home?: string;
  request?: PageRequest;
  lookup?: PageLookup;
  now?: string;
  timeoutMs?: number;
  totalTimeoutMs?: number;
  maxTotalBytes?: number;
  maxRequests?: number;
  maxPages?: number;
  /** Optional caller abort signal (e.g. HTTP client disconnect). */
  signal?: AbortSignal;
}

export interface TakePagesOptions {
  request?: PageRequest;
  lookup?: PageLookup;
  now?: string;
  timeoutMs?: number;
  totalTimeoutMs?: number;
  maxTotalBytes?: number;
  /** Optional caller abort signal (e.g. HTTP client disconnect). */
  signal?: AbortSignal;
}

export interface FailedPage {
  url: string;
  reason: string;
}

export interface TakenPages {
  added: AddedPage[];
  failed: FailedPage[];
}

export class PagesBusyError extends Error {
  constructor(message = "Sosia is already reading pages from a website. Wait for it to finish.") {
    super(message);
    this.name = "PagesBusyError";
  }
}

export class PagesCancelledError extends Error {
  constructor(message = "Stopped reading pages.") {
    super(message);
    this.name = "PagesCancelledError";
  }
}

class BudgetError extends ReadError {}

/**
 * Why Sosia did not take an address it saw:
 * - "limit": a count, a size, a length or a depth was reached
 * - "time": the time for one page or for the whole list was over
 * - "failed": the site or the line failed, or a sitemap the site names is not there
 * - "unreadable": an address, a sitemap or its encoding could not be read
 * - "not followed": linked on the last pages read
 * - "www twin": on the same name with or without "www.", which the site did not lead to
 * - "other host": a sitemap names it, or an address of the site leads there
 * - "refused": an address Sosia never asks for (a port, a sign-in, a private network)
 */
export type LeftOutReason = "limit" | "time" | "failed" | "unreadable" | "not followed" | "www twin" | "other host" | "refused";
/** Everything that was seen and not taken, or listed without having been looked at, counted by reason. */
export type LeftOut = Partial<Record<LeftOutReason, number>>;

/** Whether a list is cut. The one place that decides it: `false` means that Sosia knows of no page it left out. */
export function isCut(leftOut: LeftOut): boolean {
  return Object.values(leftOut).some((count) => count > 0);
}

/** Why an address is left out after this error; null when the answer says that no page stands there. */
function reasonOf(error: unknown): LeftOutReason | null {
  if (error instanceof SettledError) return error.why === "other host" || error.why === "refused" ? error.why : null;
  if (error instanceof SlowError) return "time";
  if (error instanceof BudgetError || error instanceof ByteBudgetError || error instanceof TooLargeError) return "limit";
  return "failed";
}

/** True when the site says that there is nothing at an address: no answer there, or its usual web page in place of the file. */
const isNotThere = (error: unknown): boolean => error instanceof SettledError && (error.why === "missing" || error.why === "web page");

/** App-wide concurrency-1 guard shared by listSite and takePages. */
let pagesBusy = false;

/** The host names of the site: its own, and the one with or without "www." when its first page led from one to the other. */
interface SiteHosts {
  canonical: string;
  alt: string | null;
}

/**
 * The address to ask for, from one the site wrote: relative ones by where they stand, and
 * http:// as https://, for Sosia asks for nothing else. Otherwise why it is left out.
 */
function siteAddress(raw: string, base: string, hosts: SiteHosts): { url: URL; upgraded: boolean } | { left: LeftOutReason } {
  const text = raw.trim();
  if (text.length > MAX_LOC_CHARS) return { left: "limit" };
  let url: URL;
  try {
    url = new URL(text, base);
  } catch {
    return { left: "unreadable" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { left: "refused" };
  const host = plainHost(url.hostname);
  if (!host) return { left: "unreadable" };
  if (host !== hosts.canonical && host !== hosts.alt) return { left: isWwwPair(host, hosts.canonical) ? "www twin" : "other host" };
  if (url.username || url.password || url.port) return { left: "refused" };
  const upgraded = url.protocol === "http:";
  url.protocol = "https:";
  url.hash = "";
  // It may have grown: by where it stands, and by signs that are written as %..
  if (url.href.length > MAX_LOC_CHARS) return { left: "limit" };
  return { url, upgraded };
}

/** A short print of a name, to know it again without keeping it. */
const printOf = (name: string): string => createHash("sha256").update(name).digest("base64url").slice(0, 22);

function stripHtmlOnce(input: string): string {
  let out = "";
  let skipDepth = 0;
  const parser = new Parser(
    {
      onopentag(name) {
        if (name === "script" || name === "style") skipDepth += 1;
      },
      ontext(text) {
        if (skipDepth === 0) out += text;
      },
      onclosetag(name) {
        if ((name === "script" || name === "style") && skipDepth > 0) skipDepth -= 1;
      },
    },
    { decodeEntities: false },
  );
  runSteps(feedHtml(parser, input));
  return out;
}

/**
 * Strips any HTML markup (raw, decoded, or nested) from a title string using
 * htmlparser2 and drops any remaining angle brackets so no markup can survive.
 */
export function sanitizeTitle(raw: string): string | null {
  if (!raw) return null;
  let current = raw.slice(0, MAX_RAW_TITLE_CHARS);
  for (let pass = 0; pass < MAX_TITLE_STRIP_PASSES; pass += 1) {
    const next = stripHtmlOnce(current);
    if (next === current) break;
    current = next;
  }
  const cleaned = current
    .replace(/[<>]/g, "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  // A copy: a piece of a text keeps the whole text in memory, here the page it stands on.
  return Buffer.from(cleaned.slice(0, MAX_TITLE_CHARS).trimEnd()).toString();
}

/** What a list needs of one web page. */
interface PageHead {
  title: string | null;
  /** Each address once, as the page writes it. */
  links: string[];
  /** Where the page says its addresses stand. */
  base: string;
  hasScript: boolean;
  /** Why not all links were read; null when they were. */
  left: LeftOutReason | null;
}

/** Reads the title (as plain text, not one inside <svg>), the links of <a href> and <area href> and whether there is a script, as deep as a page's text is read. */
function* pageHeadSteps(bytes: Uint8Array, pageUrl: string): Steps<PageHead> {
  let html: string;
  try {
    html = yield* htmlDecodeSteps(bytes);
  } catch (error) {
    if (error instanceof SlowError) throw error;
    // Its signs are not all readable. What is, still counts; an address with such a sign does not.
    html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
  const links = new Set<string>();
  const head: PageHead = { title: null, links: [], base: pageUrl, hasScript: false, left: null };
  let base: string | null = null;
  let depth = 0;
  let svgDepth = 0;
  let inTitle = false;
  let found = false;
  let raw = "";
  let tooDeep = false;
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        depth += 1;
        if (depth > MAX_HTML_DEPTH) tooDeep = true;
        if (tooDeep) return;
        if (name === "svg") svgDepth += 1;
        else if (name === "title" && svgDepth === 0 && !found) inTitle = true;
        else if (name === "script") head.hasScript = true;
        const href = name === "a" || name === "area" || name === "base" ? attributes.href?.trim() : undefined;
        if (!href) return;
        if (name === "base") {
          if (base === null && href.length <= MAX_LOC_CHARS && URL.canParse(href, pageUrl)) base = new URL(href, pageUrl).href;
          return;
        }
        if (links.has(href) || /^(?:data|javascript|blob|mailto):/i.test(href)) return;
        if (href.length > MAX_LOC_CHARS || links.size >= MAX_SITEMAP_ENTRIES) head.left = "limit";
        else if (href.includes("\uFFFD")) head.left ??= "unreadable";
        else links.add(href);
      },
      ontext(text) {
        if (inTitle && raw.length < MAX_RAW_TITLE_CHARS) raw += text.slice(0, MAX_RAW_TITLE_CHARS - raw.length);
      },
      onclosetag(name) {
        depth -= 1;
        if (name === "svg" && svgDepth > 0) svgDepth -= 1;
        else if (name === "title" && inTitle) {
          inTitle = false;
          found = true;
        }
      },
    },
    { decodeEntities: true },
  );
  try {
    yield* feedHtml(parser, html, () => tooDeep);
    if (tooDeep) head.left = "limit";
  } catch (error) {
    if (!(error instanceof SlowError)) throw error;
    head.left = "time";
  }
  head.base = base ?? pageUrl;
  head.links = [...links];
  head.title = sanitizeTitle(raw);
  return head;
}

/** The title of a web page as plain text. */
export function extractHtmlTitle(bytes: Uint8Array): string | null {
  return runSteps(pageHeadSteps(bytes, "https://site.invalid/")).title;
}

/** Title, links and scripts of a web page, in one go. */
export function readPageHead(bytes: Uint8Array, pageUrl: string): PageHead {
  return runSteps(pageHeadSteps(bytes, pageUrl));
}

/**
 * The addresses in the Sitemap: lines of a robots.txt, as they are written. A line ends at
 * \n, \r\n or \r alone. A line that is too long to be looked at is told as `left`, unless it is a comment.
 */
export function parseRobotsSitemaps(bytes: Uint8Array): { sitemaps: string[]; left: LeftOutReason | null } {
  return runSteps(robotsSteps(bytes));
}

function* robotsSteps(bytes: Uint8Array): Steps<{ sitemaps: string[]; left: LeftOutReason | null }> {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  const text = new TextDecoder(encoding, { fatal: false }).decode(bytes);
  const sitemaps: string[] = [];
  let left: LeftOutReason | null = null;
  let start = 0;
  try {
    for (let at = 0; at <= text.length; at += 1) {
      if (at % 20_000 === 19_999) yield;
      if (at < text.length && text[at] !== "\n" && text[at] !== "\r") continue;
      const from = start;
      start = at + 1;
      if (at - from > MAX_LOC_CHARS) {
        if (text[from] !== "#") left = "limit";
        continue;
      }
      let line = text.slice(from, at);
      const comment = line.indexOf("#");
      if (comment >= 0) line = line.slice(0, comment);
      const colon = line.indexOf(":");
      if (colon < 0 || line.slice(0, colon).trim().toLowerCase() !== "sitemap") continue;
      const address = line.slice(colon + 1).trim();
      if (!address) continue;
      if (sitemaps.length >= MAX_SITEMAP_ENTRIES) {
        left = "limit";
        break;
      }
      if (address.includes("\uFFFD")) left ??= "unreadable";
      else sitemaps.push(address);
    }
  } catch (error) {
    if (!(error instanceof SlowError)) throw error;
    left = "time";
  }
  return { sitemaps, left };
}

/** What a sitemap names: pages of the site, or further sitemaps. */
export interface SitemapEntry {
  kind: "page" | "sitemap";
  url: string;
}

/** What a namespace is to a sitemap. An element without one is "none". */
type XmlNamespace = "sitemap" | "none" | "foreign";

interface XmlFrame {
  /** The local name when the element counts as the sitemap's own, else null. */
  el: string | null;
  /** The declarations this element replaced, to be put back when it ends. */
  restores: Array<[prefix: string, before: XmlNamespace | undefined]>;
}

/** The one way to stop reading early: the sitemap was not read to its end. */
class SitemapStop extends Error {
  readonly left: LeftOutReason;
  constructor(left: LeftOutReason) {
    super("The sitemap was not read to its end.");
    this.left = left;
  }
}
const brokenSitemap = (): never => {
  throw new SitemapStop("unreadable");
};
const sitemapLimit = (): never => {
  throw new SitemapStop("limit");
};

/**
 * The words of a sitemap, by its byte order mark, else by the encoding its first line declares,
 * else as UTF-8. Null when it says another encoding than it has, or one that is not known here:
 * a sign read wrong would make an address the site never named. `cutOff`: its last sign may be half.
 */
function sitemapText(bytes: Uint8Array, cutOff: boolean): string | null {
  const [a, b, c, d] = bytes;
  let encoding = "utf-8";
  if (a === 0xff && b === 0xfe) encoding = "utf-16le";
  else if (a === 0xfe && b === 0xff) encoding = "utf-16be";
  else if (a === 0x3c && b === 0 && c !== 0 && d === 0) encoding = "utf-16le"; // "<?" without a mark
  else if (a === 0 && b === 0x3c && c === 0 && d !== 0) encoding = "utf-16be";
  else if (!(a === 0xef && b === 0xbb && c === 0xbf)) {
    encoding = declaredEncoding(Buffer.from(bytes.subarray(0, 512)).toString("latin1")) ?? "utf-8";
    // Its first line could be read one byte at a time, so this is not true.
    if (encoding.toLowerCase().startsWith("utf-16")) return null;
  }
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: cutOff });
  } catch {
    return null;
  }
}

/** The encoding in `<?xml version="1.0" encoding="..."?>`, when the text starts with one that names it. */
function declaredEncoding(start: string): string | null {
  const end = start.startsWith("<?xml") ? start.indexOf("?>") : -1;
  const at = end < 0 ? -1 : start.slice(0, end).indexOf("encoding");
  if (at < 0) return null;
  const value = start.slice(at + "encoding".length, end).trim();
  if (!value.startsWith("=")) return null;
  const quoted = value.slice(1).trim();
  const close = quoted.indexOf(quoted[0]!, 1);
  return close < 0 ? null : quoted.slice(1, close);
}

function namespaceOf(uri: string): XmlNamespace {
  const name = uri.trim();
  // Some generators write the sitemap's name with a slash at the end.
  return !name ? "none" : SITEMAP_NAMESPACES.has(name.replace(/\/$/, "")) ? "sitemap" : "foreign";
}

/**
 * Reads a sitemap or an index of sitemaps.
 *
 * `complete` is true only when the text was read to its end as well-formed XML, its root is
 * one of a sitemap, and no entry was left out because of a limit. Everything else (a limit,
 * broken or cut-off XML, a DOCTYPE, another kind of document) keeps the entries found
 * before it and gives `complete: false`, with the reason in `left`. So does one that has
 * elements but names nothing Sosia can take, or a <loc> that stands where none may stand or
 * has elements in it. One of another namespace (image:loc) means something else and is passed over.
 *
 * An element counts when its own namespace, as declared at that place, is the sitemap's.
 * Only when the root has no namespace at all (a "bare" sitemap) do elements without one
 * count too. Saxes does not resolve names itself here (xmlns: false): it would copy the
 * namespace's whole name for every attribute.
 */
export function parseSitemapXml(bytes: Uint8Array, cutOff = false): SitemapRead {
  return runSteps(sitemapSteps(bytes, cutOff));
}

interface SitemapRead {
  entries: SitemapEntry[];
  complete: boolean;
  left?: LeftOutReason;
}

function* sitemapSteps(bytes: Uint8Array, cutOff: boolean): Steps<SitemapRead> {
  const xml = sitemapText(bytes, cutOff);
  if (xml === null) return { entries: [], complete: false, left: "unreadable" };
  const entries: SitemapEntry[] = [];
  let skipped: LeftOutReason | null = null;
  let elements = 0;

  const stack: XmlFrame[] = [];
  const namespaces = new Map<string, XmlNamespace>();
  let bare = false;
  let declared: Array<[string, XmlNamespace]> = [];
  let attrCount = 0;
  let attrChars = 0;
  /** The address being read; null outside of one. Undefined once it is too long. */
  let loc: string | null | undefined = null;

  const parser = new SaxesParser({ xmlns: false });
  parser.on("doctype", brokenSitemap);
  parser.on("error", brokenSitemap);
  parser.on("opentagstart", ({ name }) => {
    if (stack.length >= MAX_XML_DEPTH || name.length > MAX_XML_NAME_LEN) sitemapLimit();
    elements += 1;
    declared = [];
    attrCount = 0;
    attrChars = 0;
  });
  parser.on("attribute", ({ name, value }) => {
    attrCount += 1;
    attrChars += name.length + value.length;
    if (attrCount > MAX_XML_ATTRS || attrChars > MAX_XML_ATTR_CHARS) sitemapLimit();
    if (name === "xmlns") declared.push(["", namespaceOf(value)]);
    else if (name.startsWith("xmlns:")) declared.push([name.slice("xmlns:".length), namespaceOf(value)]);
  });
  parser.on("opentag", ({ name }) => {
    const parts = name.split(":");
    if (parts.length > 2 || parts.includes("")) brokenSitemap();
    const local = parts.at(-1)!.toLowerCase();
    const prefix = parts.length === 2 ? parts[0]! : "";

    const restores: XmlFrame["restores"] = declared.map(([declaredPrefix, namespace]) => {
      const before = namespaces.get(declaredPrefix);
      namespaces.set(declaredPrefix, namespace);
      return [declaredPrefix, before];
    });
    // A prefix nobody declared could mean anything; no prefix and no default is no namespace.
    const namespace = namespaces.get(prefix) ?? (prefix ? "foreign" : "none");
    if (!stack.length) {
      bare = namespace === "none";
      if (namespace === "foreign" || (local !== "urlset" && local !== "sitemapindex")) brokenSitemap();
    }
    const own = namespace === "sitemap" || (bare && namespace === "none");
    if (loc !== null) skipped ??= "unreadable";
    stack.push({ el: own ? local : null, restores });

    if (local !== "loc" || namespace === "foreign") return;
    if (stack.length === 3 && own && stack[1]!.el === (stack[0]!.el === "urlset" ? "url" : "sitemap")) loc = "";
    else skipped ??= "unreadable";
  });
  const onText = (text: string): void => {
    // Only the words of <loc> itself, not of an element inside it.
    if (typeof loc !== "string" || stack.length !== 3) return;
    loc = loc.length + text.length > MAX_LOC_CHARS ? undefined : loc + text;
  };
  parser.on("text", onText);
  parser.on("cdata", onText);
  parser.on("closetag", () => {
    if (stack.length === 3 && loc !== null) {
      const url = loc?.trim();
      loc = null;
      if (url === undefined) skipped ??= "limit";
      else if (url) {
        if (entries.length >= MAX_SITEMAP_ENTRIES) sitemapLimit();
        entries.push({ kind: stack[0]!.el === "urlset" ? "page" : "sitemap", url });
      }
    }
    for (const [prefix, before] of stack.pop()!.restores.reverse()) {
      if (before === undefined) namespaces.delete(prefix);
      else namespaces.set(prefix, before);
    }
  });

  try {
    let offset = 0;
    while (offset < xml.length) {
      let end = Math.min(xml.length, offset + XML_CHUNK_CHARS);
      if (end < xml.length) {
        const code = xml.charCodeAt(end - 1);
        if (code >= 0xd800 && code <= 0xdbff) end += 1;
      }
      parser.write(xml.slice(offset, end));
      offset = end;
      yield;
    }
    parser.close();
  } catch (error) {
    return { entries, complete: false, left: error instanceof SlowError ? "time" : error instanceof SitemapStop ? error.left : "unreadable" };
  }
  if (skipped) return { entries, complete: false, left: skipped };
  // Elements, and not one address: it names something in a way Sosia does not know.
  if (elements > 1 && !entries.length) return { entries, complete: false, left: "unreadable" };
  return { entries, complete: true };
}

function assertOwnTwin(home: string): void {
  const twin = openTwin(home);
  try {
    if (getMeta(twin, "mode") !== "own") throw new MirrorError();
  } finally {
    twin.close();
  }
}

export interface SiteList {
  pages: ListedPage[];
  /** False means: Sosia knows of no page it left out (`isCut`). */
  cut: boolean;
  leftOut: LeftOut;
}

export function listSite(url: string, opts: ListOptions & { home: string }): Promise<SiteList & { list: string }>;
export function listSite(url: string, opts?: ListOptions): Promise<SiteList & { list?: string }>;
export async function listSite(url: string, opts: ListOptions = {}): Promise<SiteList & { list?: string }> {
  if (pagesBusy) throw new PagesBusyError();
  pagesBusy = true;

  let totalTimer: ReturnType<typeof setTimeout> | undefined;
  const stop = new AbortController();
  const onCancel = () => stop.abort();

  try {
    if (opts.signal?.aborted) throw new PagesCancelledError();
    opts.signal?.addEventListener("abort", onCancel, { once: true });

    if (opts.home) assertOwnTwin(opts.home);

    // Check entry address syntax, credentials, port and local/private name up front (DNS happens once inside fetchRawPage).
    const checked = parsePageUrl(url);
    const initialHost = plainHost(checked.host);

    const maxRequests = Math.max(1, opts.maxRequests ?? MAX_LIST_REQUESTS);
    const maxPages = Math.max(1, opts.maxPages ?? MAX_LIST_PAGES);
    let totalTimedOut = false;
    let budgetExhausted = false;
    totalTimer = setTimeout(() => {
      totalTimedOut = true;
      stop.abort();
    }, opts.totalTimeoutMs ?? MAX_TOTAL_MS);

    let requestsUsed = 0;
    let remainingBytes = opts.maxTotalBytes ?? MAX_TOTAL_BYTES;
    const baseRequest: PageRequest = opts.request ?? ((target, addresses, signal) => requestPage(target, addresses, signal));
    const countedRequest: PageRequest = async (target, addresses, signal) => {
      if (opts.signal?.aborted) throw new PagesCancelledError();
      if (totalTimedOut) throw new BudgetError("Listing the site took too long.");
      if (budgetExhausted || remainingBytes <= 0) throw new BudgetError("The 50 MB limit for listing the site was reached.");
      if (requestsUsed >= maxRequests) throw new BudgetError("The 60-request limit for listing the site was reached.");
      requestsUsed += 1;
      return baseRequest(target, addresses, signal);
    };
    const onBytes = (bytes: number): void => {
      remainingBytes = Math.max(0, remainingBytes - bytes);
    };
    const budgetLeft = (): boolean =>
      !budgetExhausted && requestsUsed < maxRequests && remainingBytes > 0 && !totalTimedOut && !opts.signal?.aborted;
    const isBudgetStop = (error: unknown): boolean =>
      error instanceof BudgetError || error instanceof ByteBudgetError || budgetExhausted || remainingBytes <= 0 || totalTimedOut;

    // 1. Fetch the given entry page first (allowing a bare <-> www. redirect on this first page only).
    let entryRaw: RawFetchedPage;
    try {
      entryRaw = await fetchRawPage(checked.url.href, {
        request: countedRequest,
        lookup: opts.lookup,
        timeoutMs: opts.timeoutMs,
        sameHost: initialHost,
        allowWwwRedirect: true,
        types: ["html", "text", "pdf"],
        signal: stop.signal,
        byteBudget: remainingBytes,
        onBytes,
      });
    } catch (error) {
      if (opts.signal?.aborted) throw new PagesCancelledError();
      if (error instanceof ReadError) throw error;
      throw new ReadError("Sosia could not reach that address.");
    }

    const finalHost = plainHost(new URL(entryRaw.url).hostname);
    const canonicalHost = finalHost;
    const altHost = entryRaw.wwwRedirectHost ? (finalHost === initialHost ? entryRaw.wwwRedirectHost : initialHost) : null;
    const hosts: SiteHosts = { canonical: canonicalHost, alt: altHost };
    /** What is the same page for the list: a print of its address without query and fragment. */
    const keyOf = (address: URL | string): string => printOf(urlKey(typeof address === "string" ? new URL(address) : address, canonicalHost, altHost)!);
    const entryKey = keyOf(entryRaw.url);

    // Everything that is seen and not taken goes in here, with its reason. Nothing else decides `cut`.
    const leftOut: LeftOut = {};
    const leave = (reason: LeftOutReason | null, count = 1): void => {
      if (reason && count > 0) leftOut[reason] = (leftOut[reason] ?? 0) + count;
    };

    /**
     * An address that waits to be asked for. All of them together have one limit, whatever they come
     * from. An address over it, or one that is not to be followed, is only counted, and what was seen
     * is known again by its print.
     */
    interface Waiting { url: string; key: string; upgraded: boolean }
    let waitingCount = 0;
    let waitingChars = 0;
    /** By print: why it was only counted, or null when it waits or was asked for. */
    const seen = new Map<string, LeftOutReason | null>();
    const addedKeys = new Set<string>();
    const see = (address: { url: URL; upgraded: boolean }, follow: boolean): Waiting | null => {
      const key = keyOf(address.url);
      if (seen.has(key) || addedKeys.has(key)) return null;
      const url = address.url.href;
      const over = waitingCount >= MAX_WAITING || waitingChars + url.length > MAX_WAITING_CHARS;
      const left: LeftOutReason | null = seen.size >= MAX_SEEN ? "limit" : !follow ? "not followed" : over ? "limit" : null;
      leave(left);
      if (seen.size < MAX_SEEN) seen.set(key, left);
      if (left) return null;
      waitingCount += 1;
      waitingChars += url.length;
      return { url, key, upgraded: address.upgraded };
    };
    /** Puts a page's name into the list. One that was only counted before, and came by a redirect, is not left out after all. */
    const add = (key: string): void => {
      addedKeys.add(key);
      const counted = seen.get(key);
      if (!counted) return;
      seen.set(key, null);
      leftOut[counted]! -= 1;
      if (!leftOut[counted]) delete leftOut[counted];
    };
    /** What stops the list as a whole now: its time, or one of its other limits. */
    const spent = (): LeftOutReason => (totalTimedOut ? "time" : "limit");
    const cancelled = (): void => {
      if (opts.signal?.aborted) throw new PagesCancelledError();
    };

    const between = new Pace();
    /** Reads one file within its own time and that of the list. What came only in part is still read, for a moment. */
    const readIn = <T>(raw: RawFetchedPage, steps: Steps<T>): Promise<T> => {
      const listOver = totalTimedOut;
      const until = raw.cutOff || listOver ? Math.max(raw.until, performance.now() + READ_ON_MS) : raw.until;
      return new Pace(() => (opts.signal?.aborted || (totalTimedOut && !listOver) || performance.now() > until ? new SlowError() : null)).run(steps);
    };
    const headOf = async (raw: RawFetchedPage): Promise<PageHead> => {
      const none: PageHead = { title: null, links: [], base: raw.url, hasScript: false, left: null };
      if (raw.kind !== "html") return none;
      try {
        return await readIn(raw, pageHeadSteps(raw.bytes, raw.url));
      } catch (error) {
        cancelled();
        return { ...none, left: reasonOf(error) };
      } finally {
        cancelled();
      }
    };

    /** Whether a page shows words without its scripts. One that cannot be read for its words may have some. */
    const hasWords = async (raw: RawFetchedPage): Promise<boolean> => {
      try {
        return tidy(await readIn(raw, htmlTextSteps(raw.bytes))) !== "";
      } catch {
        cancelled();
        return true;
      }
    };

    const entryHead = await headOf(entryRaw);

    const fetchSiteRaw = (targetUrl: string, types: readonly ("html" | "text" | "xml" | "pdf")[], more: { maxBytes?: number; keepPartial?: boolean } = {}): Promise<RawFetchedPage> =>
      fetchRawPage(targetUrl, {
        request: countedRequest,
        lookup: opts.lookup,
        timeoutMs: opts.timeoutMs,
        sameHost: canonicalHost,
        sameHostAlt: altHost ?? undefined,
        types,
        ...more,
        signal: stop.signal,
        byteBudget: remainingBytes,
        onBytes,
      });
    /** True when the list as a whole ends with this error. */
    const ends = (error: unknown): boolean => {
      cancelled();
      if (error instanceof ByteBudgetError) budgetExhausted = true;
      return isBudgetStop(error);
    };

    // 2. Discover sitemaps via robots.txt and /sitemap.xml.
    // A sitemap that could not be asked for, did not answer, or stopped half way may name more
    // pages: unknown is never "no".
    const sitemapQueue: Array<{ url: string; depth: number; guessed: boolean }> = [];
    const queuedSitemaps = new Set<string>();
    const visitedSitemaps = new Set<string>();
    let sitemapIdx = 0;
    /** `guessed`: nobody named it, so that it is not there says that the site has none. */
    const enqueueSitemap = (written: string, base: string, depth: number, guessed = false): void => {
      const address = siteAddress(written, base, hosts);
      if ("left" in address) return leave(address.left);
      const url = address.url.href;
      if (queuedSitemaps.has(url) || visitedSitemaps.has(url)) return;
      if (depth > MAX_SITEMAP_DEPTH || sitemapQueue.length >= maxRequests) return leave("limit");
      queuedSitemaps.add(url);
      sitemapQueue.push({ url, depth, guessed });
    };
    /** How many sitemaps stand in the queue from here on that were not read by another name. */
    const unread = (from: number): number => sitemapQueue.slice(from).filter(({ url }) => !visitedSitemaps.has(url)).length;

    cancelled();
    if (budgetLeft()) {
      try {
        const robots = await fetchSiteRaw(`https://${canonicalHost}/robots.txt`, ["text"]);
        const { sitemaps, left } = await readIn(robots, robotsSteps(robots.bytes));
        leave(left);
        for (const written of sitemaps) enqueueSitemap(written, robots.url, 0);
      } catch (error) {
        // A missing robots.txt is normal. One that could not be read may name sitemaps. Either way /sitemap.xml is asked for.
        if (ends(error)) leave(spent());
        else if (!isNotThere(error)) leave(reasonOf(error) ?? "failed");
      }
    } else {
      leave(spent());
    }
    if (!sitemapQueue.length) enqueueSitemap("/sitemap.xml", `https://${canonicalHost}/`, 0, true);

    const sitemapCandidates: Waiting[] = [];
    let sitemapBudgetHit = false;

    while (sitemapIdx < sitemapQueue.length) {
      cancelled();
      const next = sitemapQueue[sitemapIdx++]!;
      if (visitedSitemaps.has(next.url)) continue;
      // Stop reading more sitemaps once there are more candidates than can be listed.
      if (!budgetLeft() || sitemapCandidates.length > maxPages) {
        leave(spent(), unread(sitemapIdx - 1));
        sitemapBudgetHit = !budgetLeft();
        break;
      }
      visitedSitemaps.add(next.url);
      let raw: RawFetchedPage;
      try {
        raw = await fetchSiteRaw(next.url, ["xml"], { maxBytes: MAX_SITEMAP_BYTES, keepPartial: true });
      } catch (error) {
        if (ends(error)) {
          leave(spent(), 1 + unread(sitemapIdx));
          sitemapBudgetHit = true;
          break;
        }
        if (!next.guessed || !isNotThere(error)) leave(reasonOf(error) ?? "failed");
        continue;
      }
      cancelled();
      visitedSitemaps.add(raw.url);
      const { entries, left } = await readIn(raw, sitemapSteps(raw.bytes, raw.cutOff));
      cancelled();
      if (raw.cutOff) leave(totalTimedOut ? "time" : reasonOf(raw.cutBy) ?? "failed");
      else leave(left ?? null);

      for (const entry of entries) {
        await between.give();
        if (entry.kind === "sitemap") {
          enqueueSitemap(entry.url, raw.url, next.depth + 1);
          continue;
        }
        const address = siteAddress(entry.url, raw.url, hosts);
        if ("left" in address) {
          leave(address.left);
          continue;
        }
        const candidate = see(address, true);
        if (candidate) sitemapCandidates.push(candidate);
      }
    }

    const pages: ListedPage[] = [];
    /** Takes a fetched page into the list, once. Gives what it says about itself, or null when it stands there already. */
    const take = async (key: string, fetched: RawFetchedPage): Promise<PageHead | null> => {
      const finalKey = keyOf(fetched.url);
      if (addedKeys.has(finalKey)) return null;
      add(key);
      add(finalKey);
      const head = await headOf(fetched);
      pages.push({ url: fetched.url, title: head.title });
      return head;
    };
    /** An address that gave no page. An http:// one that is not there on https:// may still stand where the site says. */
    const leaveFailed = (error: unknown, upgraded: boolean): void => leave(reasonOf(error) ?? (upgraded && isNotThere(error) ? "failed" : null));

    if (sitemapCandidates.length > 0) {
      // 3a. Site has its own list of pages: take up to maxPages, fetching titles while budget allows.
      // One place is kept for the given page, which Sosia knows whether the site's own list names it or not.
      const full = (): boolean => pages.length + (addedKeys.has(entryKey) ? 0 : 1) >= maxPages;
      let index = 0;
      for (; index < sitemapCandidates.length && !full(); index += 1) {
        cancelled();
        const { url: candidate, key, upgraded } = sitemapCandidates[index]!;
        if (addedKeys.has(key)) continue;

        if (key === entryKey) {
          add(entryKey);
          pages.push({ url: entryRaw.url, title: entryHead.title });
          continue;
        }

        let error: unknown = null;
        if (budgetLeft() && !sitemapBudgetHit) {
          try {
            await take(key, await fetchSiteRaw(candidate, ["html", "text", "pdf"]));
            continue;
          } catch (caught) {
            error = caught;
          }
          if (!ends(error)) {
            leaveFailed(error, upgraded);
            continue;
          }
          sitemapBudgetHit = true;
        }
        // Keep the sitemap's address with title: null, so that up to 60 pages are listed within the 60 requests.
        // It counts as not looked at; takePages checks every ticked address again before adding it.
        leave(spent());
        add(key);
        pages.push({ url: candidate, title: null });
      }
      leave("limit", sitemapCandidates.slice(index).filter(({ key }) => key !== entryKey && !addedKeys.has(key)).length);
      if (!addedKeys.has(entryKey)) pages.push({ url: entryRaw.url, title: entryHead.title });
    } else {
      // 3b. No sitemap: collect links from the given page and one step further, same host only.
      if (entryHead.hasScript && entryHead.links.length === 0 && entryHead.left === null && !(await hasWords(entryRaw))) {
        throw new ReadError(SCRIPT_ONLY_PAGE);
      }

      add(entryKey);
      pages.push({ url: entryRaw.url, title: entryHead.title });

      /**
       * Looks at the links of a page. Those to pages of the site that were not seen before wait in
       * `into`; without it they are only counted. Links to elsewhere, to pictures and to programs are
       * no pages of the site.
       */
      const look = async (head: PageHead, into: Waiting[] | null): Promise<void> => {
        leave(head.left);
        for (const [index, written] of head.links.entries()) {
          await between.give();
          cancelled();
          if (totalTimedOut) return leave("time", head.links.length - index);
          const address = siteAddress(written, head.base, hosts);
          if ("left" in address) {
            if (address.left === "other host") continue;
            const name = URL.canParse(written, head.base) ? new URL(written, head.base).href : written;
            if (address.left === "refused" && !/^https?:/.test(name)) continue;
            const print = printOf(name);
            if (seen.has(print)) continue;
            if (seen.size < MAX_SEEN) seen.set(print, null);
            leave(address.left);
          } else if (!ASSET_EXTENSIONS.test(address.url.pathname)) {
            const link = see(address, into !== null);
            if (link) into!.push(link);
          }
        }
      };

      let step: Waiting[] = [];
      await look(entryHead, step);
      for (const last of [false, true]) {
        const further: Waiting[] = [];
        for (const [index, link] of step.entries()) {
          cancelled();
          if (addedKeys.has(link.key)) continue;
          const rest = (): number => step.slice(index).filter(({ key }) => !addedKeys.has(key)).length;
          if (pages.length >= maxPages || !budgetLeft()) {
            leave(pages.length >= maxPages ? "limit" : spent(), rest());
            break;
          }
          try {
            const head = await take(link.key, await fetchSiteRaw(link.url, ["html", "text", "pdf"]));
            if (head) await look(head, last ? null : further);
          } catch (error) {
            if (ends(error)) {
              leave(spent(), rest());
              break;
            }
            leaveFailed(error, link.upgraded);
          }
        }
        step = further;
      }
    }

    if (opts.signal?.aborted) throw new PagesCancelledError();
    if (opts.home) {
      const id = randomUUID();
      savePageList(opts.home, {
        id,
        host: canonicalHost,
        altHost,
        createdAt: opts.now ?? new Date().toISOString(),
        pages,
      });
      return { list: id, pages, cut: isCut(leftOut), leftOut };
    }
    return { pages, cut: isCut(leftOut), leftOut };
  } finally {
    if (totalTimer !== undefined) clearTimeout(totalTimer);
    opts.signal?.removeEventListener("abort", onCancel);
    pagesBusy = false;
  }
}

/**
 * Adds ticked pages from the saved list `list` in `home`.
 * Refuses (and adds nothing) on a mirror, when `list` does not match the saved
 * list, when more than 60 addresses are given, or when any address is not in
 * that list. Re-checks every page on the same host and adds it via `addPage`,
 * one at a time, within the 5-minute / 50 MB limits.
 */
export async function takePages(home: string, list: string, urls: readonly string[], opts: TakePagesOptions = {}): Promise<TakenPages> {
  if (pagesBusy) throw new PagesBusyError();
  pagesBusy = true;

  let totalTimer: ReturnType<typeof setTimeout> | undefined;
  const stop = new AbortController();
  const onCancel = () => stop.abort();

  try {
    if (opts.signal?.aborted) throw new PagesCancelledError();
    opts.signal?.addEventListener("abort", onCancel, { once: true });

    assertOwnTwin(home);

    const saved = readPageList(home);
    if (!saved || !list || saved.id !== list) {
      throw new ReadError("That page list is no longer current. List the site again.");
    }
    if (!urls.length) {
      throw new ReadError("Choose at least one page to add.");
    }
    if (urls.length > MAX_TAKE_URLS) {
      throw new ReadError(`You can add at most ${MAX_TAKE_URLS} pages at a time.`);
    }

    const allowed = new Set(saved.pages.map((entry) => entry.url));
    const uniqueUrls: string[] = [];
    const seen = new Set<string>();
    for (const raw of urls) {
      if (!allowed.has(raw)) {
        throw new ReadError("Every address must come from the current list.");
      }
      if (!seen.has(raw)) {
        seen.add(raw);
        uniqueUrls.push(raw);
      }
    }

    let totalTimedOut = false;
    totalTimer = setTimeout(() => {
      totalTimedOut = true;
      stop.abort();
    }, opts.totalTimeoutMs ?? MAX_TOTAL_MS);
    let remainingBytes = opts.maxTotalBytes ?? MAX_TOTAL_BYTES;

    const added: AddedPage[] = [];
    const failed: FailedPage[] = [];

    for (const targetUrl of uniqueUrls) {
      if (opts.signal?.aborted) throw new PagesCancelledError();
      if (totalTimedOut) {
        failed.push({ url: targetUrl, reason: "Taking the pages took too long." });
        continue;
      }
      if (remainingBytes <= 0) {
        failed.push({ url: targetUrl, reason: "The 50 MB limit for taking pages was reached." });
        continue;
      }
      try {
        const result = await addPage(home, targetUrl, {
          request: opts.request,
          lookup: opts.lookup,
          now: opts.now,
          timeoutMs: opts.timeoutMs,
          sameHost: saved.host,
          sameHostAlt: saved.altHost ?? undefined,
          types: ["html", "text", "pdf"],
          signal: stop.signal,
          byteBudget: remainingBytes,
          onBytes: (bytes) => {
            remainingBytes = Math.max(0, remainingBytes - bytes);
          },
        });
        added.push(result);
      } catch (error) {
        if (opts.signal?.aborted) throw new PagesCancelledError();
        if (error instanceof MirrorError) throw error;
        if (error instanceof ByteBudgetError) {
          remainingBytes = 0;
          failed.push({ url: targetUrl, reason: "The 50 MB limit for taking pages was reached." });
        } else if (error instanceof ReadError || error instanceof ForgottenError) {
          failed.push({ url: targetUrl, reason: error.message });
        } else {
          failed.push({ url: targetUrl, reason: "Sosia could not add that page." });
        }
      }
    }
    return { added, failed };
  } finally {
    if (totalTimer !== undefined) clearTimeout(totalTimer);
    opts.signal?.removeEventListener("abort", onCancel);
    pagesBusy = false;
  }
}
