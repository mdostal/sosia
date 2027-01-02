// Listing and taking pages from the owner's own website (story rt-69).
// Finds pages from robots.txt / /sitemap.xml (up to depth 2, 5 MB unpacked),
// else from links on the given page and one step further, on the same host only.
// Strictly bounded in requests (60), pages (60), total bytes (50 MB), total time
// (5 min), concurrency (1), and per-page limits (2 MB HTML/text, 10 MB PDF).
// Keeps the last list in page-list.json with an id; takePages accepts only
// addresses from that list, re-checks every one, and adds it via addPage.
import { randomUUID } from "node:crypto";

import { Parser } from "htmlparser2";
import { SaxesParser } from "saxes";

import { ForgottenError } from "../choices.ts";
import { getMeta, openTwin } from "../home.ts";
import { MirrorError } from "../record.ts";
import { htmlText } from "./legacy.ts";
import {
  addPage,
  ByteBudgetError,
  fetchRawPage,
  hasScriptTag,
  MAX_SITEMAP_BYTES,
  parsePageUrl,
  requestPage,
  SCRIPT_ONLY_PAGE,
  SettledError,
  type AddedPage,
  type PageLookup,
  type PageRequest,
  type RawFetchedPage,
} from "./page.ts";
import { pageUrlKey, readPageList, savePageList, type ListedPage } from "./page-list-store.ts";
import { ReadError, tidy } from "./read.ts";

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
const MAX_LOC_CHARS = 4096;
const MAX_TITLE_CHARS = 200;
const MAX_TITLE_STRIP_PASSES = 8;
/** Entries read from one sitemap, and kept from all of them. */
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

/** True when a page is left out because of a limit or a failure, which says nothing about the page itself. */
const leftUnknown = (error: unknown): boolean => !(error instanceof SettledError);

/** True when the site says that there is nothing at an address: no answer there, or its usual web page in place of the file. */
const isNotThere = (error: unknown): boolean => error instanceof SettledError && (error.why === "missing" || error.why === "web page");

/** App-wide concurrency-1 guard shared by listSite and takePages. */
let pagesBusy = false;

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
}

function isAllowedHost(host: string, canonicalHost: string, altHost: string | null): boolean {
  const normalized = normalizeHost(host);
  return normalized === canonicalHost || (altHost !== null && normalized === altHost);
}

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
  parser.end(input);
  return out;
}

/**
 * Strips any HTML markup (raw, decoded, or nested) from a title string using
 * htmlparser2 and drops any remaining angle brackets so no markup can survive.
 */
export function sanitizeTitle(raw: string): string | null {
  if (!raw) return null;
  let current = raw;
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
  return cleaned.length > MAX_TITLE_CHARS ? cleaned.slice(0, MAX_TITLE_CHARS).trimEnd() : cleaned;
}

/** Extracts the document's <title> as plain text (ignoring <title> inside <svg>). */
export function extractHtmlTitle(bytes: Uint8Array): string | null {
  const html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  let svgDepth = 0;
  let inTitle = false;
  let found = false;
  let raw = "";
  const parser = new Parser(
    {
      onopentag(name) {
        if (name === "svg") svgDepth += 1;
        else if (name === "title" && svgDepth === 0 && !found) inTitle = true;
      },
      ontext(text) {
        if (inTitle) raw += text;
      },
      onclosetag(name) {
        if (name === "svg" && svgDepth > 0) svgDepth -= 1;
        else if (name === "title" && inTitle) {
          inTitle = false;
          found = true;
        }
      },
    },
    { decodeEntities: true },
  );
  parser.end(html);
  return sanitizeTitle(raw);
}

/** Extracts same-host https:// links from <a href> attributes of an HTML page. */
function extractSameHostLinks(bytes: Uint8Array, baseUrl: string, canonicalHost: string, altHost: string | null): string[] {
  const html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const links: string[] = [];
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        if (name !== "a") return;
        const href = attributes.href?.trim();
        if (!href) return;
        let resolved: URL;
        try {
          resolved = new URL(href, baseUrl);
        } catch {
          return;
        }
        if (resolved.protocol !== "https:") return;
        if (resolved.username || resolved.password || resolved.port) return;
        if (!isAllowedHost(resolved.hostname, canonicalHost, altHost)) return;
        if (ASSET_EXTENSIONS.test(resolved.pathname)) return;
        resolved.hash = "";
        links.push(resolved.href);
      },
    },
    { decodeEntities: true },
  );
  parser.end(html);
  return links;
}

/** The addresses in the Sitemap: lines of a robots.txt, as they are written. */
function parseRobotsSitemaps(bytes: Uint8Array): string[] {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const sitemaps: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const match = /^sitemap\s*:\s*(\S+)$/i.exec(line);
    if (match) sitemaps.push(match[1]!);
  }
  return sitemaps;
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

/** The one way to stop reading early: whatever the reason, the sitemap was not read to its end. */
const stopSitemap = (): never => {
  throw new Error("The sitemap was not read to its end.");
};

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
 * before it and gives `complete: false`.
 *
 * An element counts when its own namespace, as declared at that place, is the sitemap's.
 * Only when the root has no namespace at all (a "bare" sitemap) do elements without one
 * count too. Saxes does not resolve names itself here (xmlns: false): it would copy the
 * namespace's whole name for every attribute.
 */
export function parseSitemapXml(bytes: Uint8Array): { entries: SitemapEntry[]; complete: boolean } {
  const xml = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const entries: SitemapEntry[] = [];
  let skipped = false;

  const stack: XmlFrame[] = [];
  const namespaces = new Map<string, XmlNamespace>();
  let bare = false;
  let declared: Array<[string, XmlNamespace]> = [];
  let attrCount = 0;
  let attrChars = 0;
  /** The address being read; null outside of one. Undefined once it is too long. */
  let loc: string | null | undefined = null;

  const parser = new SaxesParser({ xmlns: false });
  parser.on("doctype", stopSitemap);
  parser.on("error", stopSitemap);
  parser.on("opentagstart", ({ name }) => {
    if (stack.length >= MAX_XML_DEPTH || name.length > MAX_XML_NAME_LEN) stopSitemap();
    declared = [];
    attrCount = 0;
    attrChars = 0;
  });
  parser.on("attribute", ({ name, value }) => {
    attrCount += 1;
    attrChars += name.length + value.length;
    if (attrCount > MAX_XML_ATTRS || attrChars > MAX_XML_ATTR_CHARS) stopSitemap();
    if (name === "xmlns") declared.push(["", namespaceOf(value)]);
    else if (name.startsWith("xmlns:")) declared.push([name.slice("xmlns:".length), namespaceOf(value)]);
  });
  parser.on("opentag", ({ name }) => {
    const parts = name.split(":");
    if (parts.length > 2 || parts.includes("")) stopSitemap();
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
      if (namespace === "foreign" || (local !== "urlset" && local !== "sitemapindex")) stopSitemap();
    }
    const own = namespace === "sitemap" || (bare && namespace === "none");
    stack.push({ el: own ? local : null, restores });

    if (stack.length === 3 && own && local === "loc" && stack[1]!.el === (stack[0]!.el === "urlset" ? "url" : "sitemap")) loc = "";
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
      if (url === undefined) skipped = true;
      else if (url) {
        if (entries.length >= MAX_SITEMAP_ENTRIES) stopSitemap();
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
    }
    parser.close();
  } catch {
    return { entries, complete: false };
  }
  return { entries, complete: !skipped };
}

function normalizeCandidateUrl(raw: string, canonicalHost: string, altHost: string | null): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password || url.port) return null;
  if (!isAllowedHost(url.hostname, canonicalHost, altHost)) return null;
  url.hash = "";
  return url.href;
}

function assertOwnTwin(home: string): void {
  const twin = openTwin(home);
  try {
    if (getMeta(twin, "mode") !== "own") throw new MirrorError();
  } finally {
    twin.close();
  }
}

export function listSite(url: string, opts: ListOptions & { home: string }): Promise<{ list: string; pages: ListedPage[]; cut: boolean }>;
export function listSite(url: string, opts?: ListOptions): Promise<{ list?: string; pages: ListedPage[]; cut: boolean }>;
export async function listSite(url: string, opts: ListOptions = {}): Promise<{ list?: string; pages: ListedPage[]; cut: boolean }> {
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
    const initialHost = normalizeHost(checked.host);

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

    const finalHost = normalizeHost(new URL(entryRaw.url).hostname);
    const canonicalHost = finalHost;
    const altHost = entryRaw.wwwRedirectHost ? (finalHost === initialHost ? entryRaw.wwwRedirectHost : initialHost) : null;
    const entryKey = pageUrlKey(entryRaw.url, canonicalHost, altHost)!;
    const entryTitle = entryRaw.kind === "html" ? extractHtmlTitle(entryRaw.bytes) : null;
    const entryTextEmpty = entryRaw.kind === "html" ? !tidy(htmlText(entryRaw.bytes)) : false;
    const entryHasScript = entryRaw.kind === "html" ? hasScriptTag(entryRaw.bytes) : false;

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

    // 2. Discover sitemaps via robots.txt and /sitemap.xml.
    let cut = false;
    // `cut` stays false only while every sitemap the site names was read to its end. One that could
    // not be asked for, did not answer, or stopped half way may name more pages: unknown is never "no".
    const sitemapQueue: Array<{ url: string; depth: number; guessed: boolean }> = [];
    const queuedSitemaps = new Set<string>();
    const visitedSitemaps = new Set<string>();
    let sitemapIdx = 0;
    /** `guessed`: nobody named it, so that it is not there says that the site has none. */
    const enqueueSitemap = (rawUrl: string, depth: number, guessed = false): void => {
      const normalized = normalizeCandidateUrl(rawUrl, canonicalHost, altHost);
      if (normalized && (queuedSitemaps.has(normalized) || visitedSitemaps.has(normalized))) return;
      if (!normalized || depth > MAX_SITEMAP_DEPTH || sitemapQueue.length >= maxRequests) {
        cut = true;
        return;
      }
      queuedSitemaps.add(normalized);
      sitemapQueue.push({ url: normalized, depth, guessed });
    };

    if (opts.signal?.aborted) throw new PagesCancelledError();
    if (budgetLeft()) {
      try {
        const robots = await fetchSiteRaw(`https://${canonicalHost}/robots.txt`, ["text"]);
        for (const sm of parseRobotsSitemaps(robots.bytes)) {
          enqueueSitemap(sm, 0);
        }
      } catch (error) {
        if (opts.signal?.aborted) throw new PagesCancelledError();
        if (error instanceof ByteBudgetError) budgetExhausted = true;
        // A missing robots.txt is normal. One that could not be read may name sitemaps. Either way /sitemap.xml is asked for.
        if (!isNotThere(error)) cut = true;
      }
    } else {
      cut = true;
    }
    if (!sitemapQueue.length) {
      enqueueSitemap(`https://${canonicalHost}/sitemap.xml`, 0, true);
    }

    const sitemapCandidates: string[] = [];
    const seenSitemapKeys = new Set<string>();
    let sitemapBudgetHit = false;

    while (sitemapIdx < sitemapQueue.length) {
      if (opts.signal?.aborted) throw new PagesCancelledError();
      const next = sitemapQueue[sitemapIdx++]!;
      if (visitedSitemaps.has(next.url)) continue;
      if (!budgetLeft()) {
        cut = true;
        sitemapBudgetHit = true;
        break;
      }
      visitedSitemaps.add(next.url);
      let raw: RawFetchedPage;
      try {
        raw = await fetchSiteRaw(next.url, ["xml"], { maxBytes: MAX_SITEMAP_BYTES, keepPartial: true });
      } catch (error) {
        if (opts.signal?.aborted) throw new PagesCancelledError();
        if (isBudgetStop(error)) {
          if (error instanceof ByteBudgetError) budgetExhausted = true;
          cut = true;
          sitemapBudgetHit = true;
          break;
        }
        if (!next.guessed || !isNotThere(error)) cut = true;
        continue;
      }
      visitedSitemaps.add(raw.url);
      const { entries, complete } = parseSitemapXml(raw.bytes);
      if (raw.cutOff || !complete) cut = true;

      for (const entry of entries) {
        if (entry.kind === "sitemap") {
          enqueueSitemap(entry.url, next.depth + 1);
          continue;
        }
        const normalized = normalizeCandidateUrl(entry.url, canonicalHost, altHost);
        if (!normalized) continue;
        const key = pageUrlKey(normalized, canonicalHost, altHost);
        if (!key || seenSitemapKeys.has(key)) continue;
        seenSitemapKeys.add(key);
        if (sitemapCandidates.length < MAX_SITEMAP_ENTRIES) {
          sitemapCandidates.push(normalized);
        } else {
          cut = true;
        }
      }

      // Stop reading more sitemaps once we already have more candidates than maxPages.
      if (sitemapCandidates.length > maxPages && sitemapIdx < sitemapQueue.length) {
        cut = true;
        break;
      }
    }

    const pages: ListedPage[] = [];
    const addedKeys = new Set<string>();

    if (sitemapCandidates.length > 0) {
      // 3a. Site has its own list of pages: take up to maxPages, fetching titles while budget allows.
      let index = 0;
      while (index < sitemapCandidates.length && pages.length < maxPages) {
        if (opts.signal?.aborted) throw new PagesCancelledError();
        const candidate = sitemapCandidates[index++]!;
        const candidateKey = pageUrlKey(candidate, canonicalHost, altHost)!;
        if (addedKeys.has(candidateKey)) continue;

        if (candidateKey === entryKey) {
          addedKeys.add(entryKey);
          pages.push({ url: entryRaw.url, title: entryTitle });
          continue;
        }

        if (!budgetLeft() || sitemapBudgetHit) {
          // Keep the sitemap URL with title: null so up to 60 pages are returned within the 60-request cap.
          // takePages still re-checks every ticked URL before adding it.
          cut = true;
          addedKeys.add(candidateKey);
          pages.push({ url: candidate, title: null });
          continue;
        }

        try {
          const fetched = await fetchSiteRaw(candidate, ["html", "text", "pdf"]);
          const finalKey = pageUrlKey(fetched.url, canonicalHost, altHost);
          if (!finalKey || addedKeys.has(finalKey)) continue;
          addedKeys.add(candidateKey);
          addedKeys.add(finalKey);
          const title = fetched.kind === "html" ? extractHtmlTitle(fetched.bytes) : null;
          pages.push({ url: fetched.url, title });
        } catch (error) {
          if (opts.signal?.aborted) throw new PagesCancelledError();
          if (isBudgetStop(error)) {
            if (error instanceof ByteBudgetError) budgetExhausted = true;
            sitemapBudgetHit = true;
            cut = true;
            addedKeys.add(candidateKey);
            pages.push({ url: candidate, title: null });
          } else if (leftUnknown(error)) {
            cut = true;
          }
          // Not there, not a page, or leading off the site: left out of the list.
        }
      }
      if (index < sitemapCandidates.length) cut = true;
    } else {
      // 3b. No sitemap: collect links from the given page and one step further, same host only.
      const entryLinks = entryRaw.kind === "html" ? extractSameHostLinks(entryRaw.bytes, entryRaw.url, canonicalHost, altHost) : [];
      if (entryRaw.kind === "html" && entryTextEmpty && entryHasScript && entryLinks.length === 0) {
        throw new ReadError(SCRIPT_ONLY_PAGE);
      }

      addedKeys.add(entryKey);
      pages.push({ url: entryRaw.url, title: entryTitle });

      const seenQueued = new Set<string>([entryKey]);
      const depth1: string[] = [];
      for (const link of entryLinks) {
        const key = pageUrlKey(link, canonicalHost, altHost);
        if (!key || seenQueued.has(key)) continue;
        seenQueued.add(key);
        depth1.push(link);
      }

      const depth2: string[] = [];
      let stoppedEarly = false;

      for (let i = 0; i < depth1.length; i += 1) {
        if (opts.signal?.aborted) throw new PagesCancelledError();
        if (pages.length >= maxPages) {
          cut = true;
          stoppedEarly = true;
          break;
        }
        if (!budgetLeft()) {
          cut = true;
          stoppedEarly = true;
          break;
        }
        const link = depth1[i]!;
        const linkKey = pageUrlKey(link, canonicalHost, altHost)!;
        if (addedKeys.has(linkKey)) continue;
        try {
          const fetched = await fetchSiteRaw(link, ["html", "text", "pdf"]);
          const finalKey = pageUrlKey(fetched.url, canonicalHost, altHost);
          if (!finalKey || addedKeys.has(finalKey)) continue;
          addedKeys.add(linkKey);
          addedKeys.add(finalKey);
          const title = fetched.kind === "html" ? extractHtmlTitle(fetched.bytes) : null;
          pages.push({ url: fetched.url, title });
          if (fetched.kind === "html") {
            for (const sub of extractSameHostLinks(fetched.bytes, fetched.url, canonicalHost, altHost)) {
              const subKey = pageUrlKey(sub, canonicalHost, altHost);
              if (!subKey || seenQueued.has(subKey)) continue;
              seenQueued.add(subKey);
              depth2.push(sub);
            }
          }
        } catch (error) {
          if (opts.signal?.aborted) throw new PagesCancelledError();
          if (isBudgetStop(error)) {
            if (error instanceof ByteBudgetError) budgetExhausted = true;
            cut = true;
            stoppedEarly = true;
            break;
          }
          if (leftUnknown(error)) cut = true;
        }
      }

      if (!stoppedEarly) {
        for (let i = 0; i < depth2.length; i += 1) {
          if (opts.signal?.aborted) throw new PagesCancelledError();
          if (pages.length >= maxPages) {
            cut = true;
            break;
          }
          if (!budgetLeft()) {
            cut = true;
            break;
          }
          const link = depth2[i]!;
          const linkKey = pageUrlKey(link, canonicalHost, altHost)!;
          if (addedKeys.has(linkKey)) continue;
          try {
            const fetched = await fetchSiteRaw(link, ["html", "text", "pdf"]);
            const finalKey = pageUrlKey(fetched.url, canonicalHost, altHost);
            if (!finalKey || addedKeys.has(finalKey)) continue;
            addedKeys.add(linkKey);
            addedKeys.add(finalKey);
            const title = fetched.kind === "html" ? extractHtmlTitle(fetched.bytes) : null;
            pages.push({ url: fetched.url, title });
          } catch (error) {
            if (opts.signal?.aborted) throw new PagesCancelledError();
            if (isBudgetStop(error)) {
              if (error instanceof ByteBudgetError) budgetExhausted = true;
              cut = true;
              break;
            }
            if (leftUnknown(error)) cut = true;
          }
        }
      } else if (depth2.length > 0 && pages.length >= maxPages) {
        cut = true;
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
      return { list: id, pages, cut };
    }
    return { pages, cut };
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
