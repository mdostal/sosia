import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";

/** The LinkedIn export parts Sosia reads, in the order they are kept. */
export const LINKEDIN_PARTS = [
  "Positions.csv",
  "Skills.csv",
  "Education.csv",
  "Publications.csv",
  "Certifications.csv",
  "Honors.csv",
  "Learning.csv",
  "Volunteering.csv",
  "Languages.csv",
  "Profile.csv",
  "Profile Summary.csv",
  "Recommendations_Received.csv",
  "Endorsement_Received_Info.csv",
] as const;

/** Matches any LinkedIn export section header in a kept document. */
export const LINKEDIN_TEXT = new RegExp(`^LinkedIn export: (${LINKEDIN_PARTS.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`, "m");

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

/** Versions of the same fetched web page count as one source; LinkedIn exports are one source; other documents group by extracted text. */
export function documentSourceIdentity(db: DatabaseSync, hash: string, text: string): string | null {
  const pageUrl = documentPageUrl(db, hash);
  if (pageUrl) return `page:${pageUrl}`;
  if (LINKEDIN_TEXT.test(text)) return "linkedin";
  return documentTextIdentity(text);
}
