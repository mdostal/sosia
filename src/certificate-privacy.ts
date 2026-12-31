import type { DatabaseSync } from "node:sqlite";
import { getCareerNode } from "./graph/index.ts";

/** Numbers remain owner-only, including pending, rejected and withdrawn certificates.
 * Undo records retain old numbers when a certificate is corrected. */
export function certificateNumbers(db: DatabaseSync): string[] {
  const numbers = new Set<string>();
  const collect = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    for (const [key, item] of Object.entries(value)) {
      if (key === "credentialId" && typeof item === "string" && item.trim()) numbers.add(item.trim());
      else if (item && typeof item === "object") collect(item);
      else if ((key === "attributes" || key === "what") && typeof item === "string") read(item);
    }
  };
  const read = (json: string): void => { try { collect(JSON.parse(json)); } catch { /* Old unrelated records need not be JSON. */ } };
  for (const row of db.prepare("SELECT attributes FROM career_nodes").all() as { attributes: string }[]) read(row.attributes);
  for (const row of db.prepare("SELECT what, undo FROM suggestions").all() as { what: string; undo: string | null }[]) {
    read(row.what);
    if (row.undo) read(row.undo);
  }
  return [...numbers].sort((a, b) => b.length - a.length);
}

export function scrubCertificateText(text: string, numbers: readonly string[]): string {
  for (const number of numbers) {
    const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(escaped, "gi"), "[certificate number]");
  }
  return text;
}

export function scrubCertificateNumbers<T>(value: T, numbers: readonly string[]): T {
  if (typeof value === "string") return scrubCertificateText(value, numbers) as T;
  if (Array.isArray(value)) return value.map(item => scrubCertificateNumbers(item, numbers)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "credentialId").map(([key, item]) => [key, scrubCertificateNumbers(item, numbers)])) as T;
  return value;
}

/** Explicit allowlist: never serialize certificate attributes into outward answers. */
export function certificateDetails(db: DatabaseSync, id: number): { words: string; date: string | null } | null {
  const node = getCareerNode(id, { db });
  if (!node || node.kind !== "certification") return null;
  return {
    words: [typeof node.attributes.issuer === "string" ? `Given by ${node.attributes.issuer}` : "", node.validFrom ? `Earned ${node.validFrom}` : "", node.validTo ? `Ran out in ${node.validTo}` : ""].filter(Boolean).join("; "),
    date: node.validFrom,
  };
}
