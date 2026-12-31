import { createHash } from "node:crypto";

/** Different originals with the same words count as one source, preserving case. */
export function documentTextIdentity(text: string): string | null {
  const normalized = text.normalize("NFC").replace(/\s+/g, " ").trim();
  return normalized ? `document-text:${createHash("sha256").update(normalized).digest("hex")}` : null;
}
