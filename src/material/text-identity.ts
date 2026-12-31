import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";

/** Different originals with the same words count as one source, preserving case. */
export function documentTextIdentity(text: string): string | null {
  const normalized = text.normalize("NFC").replace(/\s+/g, " ").trim();
  return normalized ? `document-text:${createHash("sha256").update(normalized).digest("hex")}` : null;
}

/** A tailored original stays available, but is never an independent source. */
export function documentCopyOf(db: DatabaseSync, hash: string): string | null {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'twin_meta'").get()) return null;
  return (db.prepare("SELECT value FROM twin_meta WHERE key = ?").get(`gigradar-copy:${hash}`) as { value: string } | undefined)?.value ?? null;
}

/** The canonical address a fetched web page came from, or null for other documents. */
export function documentPageUrl(db: DatabaseSync, hash: string): string | null {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'twin_meta'").get()) return null;
  return (db.prepare("SELECT value FROM twin_meta WHERE key = ?").get(`page-url:${hash}`) as { value: string } | undefined)?.value ?? null;
}

/** Versions of the same fetched web page count as one source; other documents group by extracted text. */
export function documentSourceIdentity(db: DatabaseSync, hash: string, text: string): string | null {
  const pageUrl = documentPageUrl(db, hash);
  if (pageUrl) return `page:${pageUrl}`;
  return documentTextIdentity(text);
}
