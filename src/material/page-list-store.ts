// Saved website page list beside twin.db (story rt-69).
// Kept free of any twin-folder or database imports so src/forget-twin.ts can
// prune forgotten pages without pulling in database openers.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { renameLocked } from "../private-folder.ts";
import { plainHost } from "./steps.ts";

export const PAGE_LIST_FILE = "page-list.json";

export interface ListedPage {
  url: string;
  title: string | null;
}

export interface SavedPageList {
  id: string;
  host: string;
  altHost: string | null;
  createdAt: string;
  pages: ListedPage[];
}

/**
 * Normalizes an https:// page address to its host + path so addresses that
 * differ only in query or fragment map to one key. When `altHost` is set (the
 * bare/www. pair from a first-page redirect), both hostnames share `canonicalHost`.
 */
export function pageUrlKey(raw: string, canonicalHost?: string, altHost?: string | null): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  return urlKey(url, canonicalHost, altHost);
}

/** The same for an address that is read already. */
export function urlKey(url: URL, canonicalHost?: string, altHost?: string | null): string | null {
  if (url.protocol !== "https:") return null;
  const rawHost = plainHost(url.hostname);
  if (!rawHost) return null;
  const canonical = canonicalHost && plainHost(canonicalHost);
  const alt = altHost && plainHost(altHost);
  const host = canonical && alt && rawHost === alt ? canonical : rawHost;
  return `https://${host}${url.pathname}`;
}

export function readPageList(home: string): SavedPageList | null {
  const file = path.join(home, PAGE_LIST_FILE);
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<SavedPageList> | null;
    if (
      !raw ||
      typeof raw !== "object" ||
      typeof raw.id !== "string" ||
      !raw.id ||
      typeof raw.host !== "string" ||
      !raw.host ||
      (raw.altHost !== null && typeof raw.altHost !== "string") ||
      typeof raw.createdAt !== "string" ||
      !Array.isArray(raw.pages)
    ) {
      return null;
    }
    const pages: ListedPage[] = [];
    for (const entry of raw.pages) {
      if (!entry || typeof entry !== "object" || typeof entry.url !== "string" || (entry.title !== null && typeof entry.title !== "string")) {
        return null;
      }
      pages.push({ url: entry.url, title: entry.title });
    }
    return { id: raw.id, host: raw.host, altHost: raw.altHost, createdAt: raw.createdAt, pages };
  } catch {
    return null;
  }
}

export function savePageList(home: string, saved: SavedPageList): void {
  const target = path.join(home, PAGE_LIST_FILE);
  const tmp = path.join(home, `.${PAGE_LIST_FILE}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`);
  fs.writeFileSync(tmp, `${JSON.stringify(saved, null, 2)}\n`, { mode: 0o600 });
  try {
    fs.chmodSync(tmp, 0o600);
  } catch {
    /* best effort on platforms without POSIX modes */
  }
  try {
    renameLocked(tmp, target);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}

/** Removes any line in page-list.json matching one of the forgotten URLs. */
export function prunePageList(home: string, urls: readonly string[]): void {
  if (!urls.length) return;
  const saved = readPageList(home);
  if (!saved) return;
  const exact = new Set<string>();
  const keys = new Set<string>();
  for (const url of urls) {
    if (!url) continue;
    exact.add(url);
    const key = pageUrlKey(url, saved.host, saved.altHost);
    if (key) keys.add(key);
  }
  const remaining = saved.pages.filter((entry) => {
    if (exact.has(entry.url)) return false;
    const key = pageUrlKey(entry.url, saved.host, saved.altHost);
    return !key || !keys.has(key);
  });
  if (remaining.length === saved.pages.length) return;
  if (!remaining.length) {
    fs.rmSync(path.join(home, PAGE_LIST_FILE), { force: true });
    return;
  }
  savePageList(home, { ...saved, pages: remaining });
}
