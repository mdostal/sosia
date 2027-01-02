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
const MAX_SITEMAP_CANDIDATES = 5000;
const MAX_PARSED_LOCS = MAX_SITEMAP_CANDIDATES + 1;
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
class BadSitemapXml extends Error {}
const badSitemap = (): never => {
  throw new BadSitemapXml();
};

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

/** Parses Sitemap: directives from robots.txt, keeping only same-host https:// addresses. */
function parseRobotsSitemaps(bytes: Uint8Array, canonicalHost: string, altHost: string | null): string[] {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const sitemaps: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const match = /^sitemap\s*:\s*(\S+)$/i.exec(line);
    if (!match) continue;
    let url: URL;
    try {
      url = new URL(match[1]!);
    } catch {
      continue;
    }
    if (url.protocol !== "https:") continue;
    if (url.username || url.password || url.port) continue;
    if (!isAllowedHost(url.hostname, canonicalHost, altHost)) continue;
    url.hash = "";
    sitemaps.push(url.href);
  }
  return sitemaps;
}

interface XmlFrame {
  el: string;
  inSitemap: boolean;
  restores: Array<[string, boolean | undefined]> | null;
}

/**
 * Parses an XML sitemap or sitemap index safely with xmlns: false (avoiding
 * namespace-URI × attribute amplification), tracking sitemap namespace bindings
 * in O(1) per element, and bounding depth, tag names, attribute count/length,
 * and <loc> length with immediate throw-and-catch abort on violation.
 */
function parseSitemapXml(bytes: Uint8Array): { pages: string[]; sitemaps: string[]; truncated: boolean } | null {
  const xml = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const pages: string[] = [];
  const sitemaps: string[] = [];
  const stack: XmlFrame[] = [];
  const nsMap = new Map<string, boolean>();
  let sitemapNsCount = 0;
  let locKind: "url" | "sitemap" | null = null;
  let locText = "";
  let locTooLong = false;
  let truncated = false;

  let tagAttrCount = 0;
  let tagAttrChars = 0;
  let pendingNs: Array<[string, boolean]> | null = null;

  const setNs = (prefix: string, value: boolean): boolean | undefined => {
    const prev = nsMap.get(prefix);
    if (prev === true) sitemapNsCount -= 1;
    if (value) sitemapNsCount += 1;
    nsMap.set(prefix, value);
    return prev;
  };

  const restoreNs = (prefix: string, prev: boolean | undefined): void => {
    const cur = nsMap.get(prefix);
    if (cur === true) sitemapNsCount -= 1;
    if (prev === undefined) {
      nsMap.delete(prefix);
    } else {
      if (prev) sitemapNsCount += 1;
      nsMap.set(prefix, prev);
    }
  };

  const parser = new SaxesParser({ xmlns: false });
  parser.on("doctype", badSitemap);
  parser.on("error", badSitemap);
  parser.on("opentagstart", ({ name }) => {
    if (stack.length >= MAX_XML_DEPTH) badSitemap();
    if (name.length > MAX_XML_NAME_LEN) badSitemap();
    tagAttrCount = 0;
    tagAttrChars = 0;
    pendingNs = null;
  });
  parser.on("attribute", ({ name, value }) => {
    tagAttrCount += 1;
    if (tagAttrCount > MAX_XML_ATTRS) badSitemap();
    tagAttrChars += name.length + value.length;
    if (tagAttrChars > MAX_XML_ATTR_CHARS) badSitemap();
    if (name === "xmlns") {
      (pendingNs ??= []).push(["", SITEMAP_NAMESPACES.has(value.trim())]);
    } else if (name.startsWith("xmlns:")) {
      const pfx = name.slice(6);
      if (!pfx || pfx.includes(":")) badSitemap();
      (pendingNs ??= []).push([pfx, SITEMAP_NAMESPACES.has(value.trim())]);
    }
  });
  parser.on("opentag", ({ name }) => {
    const colon = name.indexOf(":");
    if (colon === 0 || colon === name.length - 1 || (colon > 0 && name.indexOf(":", colon + 1) >= 0)) {
      badSitemap();
    }
    let restores: Array<[string, boolean | undefined]> | null = null;
    if (pendingNs) {
      restores = [];
      for (const [pfx, isSitemap] of pendingNs) {
        restores.push([pfx, setNs(pfx, isSitemap)]);
      }
      pendingNs = null;
    }
    const prefix = colon >= 0 ? name.slice(0, colon) : "";
    const el = (colon >= 0 ? name.slice(colon + 1) : name).toLowerCase();
    const inSitemap = prefix === "" ? (nsMap.has("") ? nsMap.get("")! : sitemapNsCount === 0) : nsMap.get(prefix) === true;
    stack.push({ el, inSitemap, restores });
    if (stack.length > MAX_XML_DEPTH) badSitemap();

    if (inSitemap && el === "loc" && stack.length === 3) {
      const root = stack[0]!;
      const parent = stack[1]!;
      if (root.inSitemap && parent.inSitemap) {
        if (root.el === "urlset" && parent.el === "url") {
          locKind = "url";
          locText = "";
          locTooLong = false;
        } else if (root.el === "sitemapindex" && parent.el === "sitemap") {
          locKind = "sitemap";
          locText = "";
          locTooLong = false;
        }
      }
    }
  });
  parser.on("text", (text) => {
    if (!locKind || locTooLong) return;
    if (locText.length + text.length > MAX_LOC_CHARS) {
      locTooLong = true;
      locText = "";
      return;
    }
    locText += text;
  });
  parser.on("cdata", (text) => {
    if (!locKind || locTooLong) return;
    if (locText.length + text.length > MAX_LOC_CHARS) {
      locTooLong = true;
      locText = "";
      return;
    }
    locText += text;
  });
  parser.on("closetag", () => {
    const closed = stack.pop();
    if (!closed) return;
    if (stack.length === 2 && closed.inSitemap && closed.el === "loc" && locKind) {
      if (!locTooLong) {
        const value = locText.trim();
        if (value) {
          if (locKind === "url") {
            if (pages.length < MAX_PARSED_LOCS) pages.push(value);
            else truncated = true;
          } else {
            if (sitemaps.length < MAX_PARSED_LOCS) sitemaps.push(value);
            else truncated = true;
          }
        }
      }
      locKind = null;
      locText = "";
      locTooLong = false;
    }
    if (closed.restores) {
      for (let i = closed.restores.length - 1; i >= 0; i -= 1) {
        const [pfx, prev] = closed.restores[i]!;
        restoreNs(pfx, prev);
      }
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
    return null;
  }
  return { pages, sitemaps, truncated };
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

    const fetchSiteRaw = (targetUrl: string, types: readonly ("html" | "text" | "xml" | "pdf")[], maxBytes?: number): Promise<RawFetchedPage> =>
      fetchRawPage(targetUrl, {
        request: countedRequest,
        lookup: opts.lookup,
        timeoutMs: opts.timeoutMs,
        sameHost: canonicalHost,
        sameHostAlt: altHost ?? undefined,
        types,
        maxBytes,
        signal: stop.signal,
        byteBudget: remainingBytes,
        onBytes,
      });

    // 2. Discover sitemaps via robots.txt and /sitemap.xml.
    let cut = false;
    const sitemapQueue: Array<{ url: string; depth: number }> = [];
    const queuedSitemaps = new Set<string>();
    let sitemapIdx = 0;
    const enqueueSitemap = (rawUrl: string, depth: number): void => {
      const normalized = normalizeCandidateUrl(rawUrl, canonicalHost, altHost);
      if (!normalized || queuedSitemaps.has(normalized)) return;
      if (sitemapQueue.length >= maxRequests) {
        cut = true;
        return;
      }
      queuedSitemaps.add(normalized);
      sitemapQueue.push({ url: normalized, depth });
    };

    if (opts.signal?.aborted) throw new PagesCancelledError();
    if (budgetLeft()) {
      try {
        const robots = await fetchSiteRaw(`https://${canonicalHost}/robots.txt`, ["text"]);
        for (const sm of parseRobotsSitemaps(robots.bytes, canonicalHost, altHost)) {
          enqueueSitemap(sm, 0);
        }
      } catch (error) {
        if (opts.signal?.aborted) throw new PagesCancelledError();
        if (isBudgetStop(error)) {
          if (error instanceof ByteBudgetError) budgetExhausted = true;
          cut = true;
        }
        // Missing or unreadable robots.txt is normal; fall through to /sitemap.xml.
      }
    } else {
      cut = true;
    }
    if (!sitemapQueue.length) {
      enqueueSitemap(`https://${canonicalHost}/sitemap.xml`, 0);
    }

    const visitedSitemaps = new Set<string>();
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
        raw = await fetchSiteRaw(next.url, ["xml"], MAX_SITEMAP_BYTES);
      } catch (error) {
        if (opts.signal?.aborted) throw new PagesCancelledError();
        if (isBudgetStop(error)) {
          if (error instanceof ByteBudgetError) budgetExhausted = true;
          cut = true;
          sitemapBudgetHit = true;
          break;
        }
        if (error instanceof ReadError && /too large/i.test(error.message)) {
          cut = true;
        }
        continue;
      }
      visitedSitemaps.add(raw.url);
      const parsed = parseSitemapXml(raw.bytes);
      if (!parsed) continue;
      if (parsed.truncated) cut = true;

      for (const child of parsed.sitemaps) {
        const normalized = normalizeCandidateUrl(child, canonicalHost, altHost);
        if (!normalized || visitedSitemaps.has(normalized) || queuedSitemaps.has(normalized)) continue;
        if (next.depth >= MAX_SITEMAP_DEPTH) {
          cut = true;
          continue;
        }
        enqueueSitemap(normalized, next.depth + 1);
      }

      for (const loc of parsed.pages) {
        const normalized = normalizeCandidateUrl(loc, canonicalHost, altHost);
        if (!normalized) continue;
        const key = pageUrlKey(normalized, canonicalHost, altHost);
        if (!key || seenSitemapKeys.has(key)) continue;
        seenSitemapKeys.add(key);
        if (sitemapCandidates.length < MAX_SITEMAP_CANDIDATES) {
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
          }
          // Non-page, off-host redirect, private redirect, or broken URL is left out of the list.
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
