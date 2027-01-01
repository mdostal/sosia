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
  "Projects.csv",
  "Recommendations_Received.csv",
  "Endorsement_Received_Info.csv",
] as const;

/** Matches any LinkedIn export section header in a kept document. */
export const LINKEDIN_TEXT = new RegExp(`^LinkedIn export: (${LINKEDIN_PARTS.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`, "m");

/** Parts whose text is other people's words: never the owner's own writing, never in voice training. They are kept last. */
export const OTHER_PEOPLE_LINKEDIN_PARTS: ReadonlySet<string> = new Set<(typeof LINKEDIN_PARTS)[number]>(["Recommendations_Received.csv", "Endorsement_Received_Info.csv"]);
export const OTHER_PEOPLE_MARKER = "Other people's words (not the owner's own writing).";
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const OTHER_PEOPLE_START = new RegExp(`^LinkedIn export: (?:${[...OTHER_PEOPLE_LINKEDIN_PARTS].map(literal).join("|")})\n${literal(OTHER_PEOPLE_MARKER)}$`, "m");

/**
 * A kept document without other people's words. The LinkedIn reader keeps those
 * parts after all of the owner's, so the text is cut where the first of them
 * starts, and nothing inside their words is read as a heading that ends them.
 * What is left starts at line 1, so line numbers stay true.
 */
export function ownDocumentText(text: string): string {
  const at = text.search(OTHER_PEOPLE_START);
  return at < 0 ? text : text.slice(0, at).trimEnd();
}

/** Different originals with the same words count as one source, preserving case. */
export function documentTextIdentity(text: string): string | null {
  const normalized = text.normalize("NFC").replace(/\s+/g, " ").trim();
  return normalized ? `document-text:${createHash("sha256").update(normalized).digest("hex")}` : null;
}

/** A tailored original stays available, but is never an independent source. */
export function documentCopyOf(db: DatabaseSync, hash: string): string | null {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'twin_meta'").get()) {
    if ((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version < 10) return null;
    throw new Error("twin_meta table is missing");
  }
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
