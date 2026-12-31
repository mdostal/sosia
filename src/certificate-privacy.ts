import type { DatabaseSync } from "node:sqlite";
import { getCareerNode } from "./graph/index.ts";

/** Numbers remain owner-only, including pending, rejected and withdrawn certificates.
 * Undo records retain old numbers when a certificate is corrected. */
interface LinkedInRow { start: number; end: number; dates: Array<{ start: number; end: number }> }

export interface CertificateNumbers extends ReadonlyArray<string> {
  /** Exact imported LinkedIn rows and their credential field, never guessed from prose. */
  linkedinRows?: ReadonlyMap<string, LinkedInRow>;
}

export function certificateNumbers(db: DatabaseSync): CertificateNumbers {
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
  const linkedinRows = new Map<string, LinkedInRow>();
  for (const { text } of db.prepare("SELECT text FROM documents WHERE text LIKE '%LinkedIn export: Certifications.csv%'").all() as { text: string }[]) {
    const section = text.split("LinkedIn export: Certifications.csv\n")[1]?.split(/\nLinkedIn export:/)[0];
    if (!section) continue;
    const rows = csvFields(section);
    const header = rows.findIndex(row => row.some(field => /^(license number|credential id)$/i.test(field.value.trim())));
    if (header < 0) continue;
    const index = rows[header]!.findIndex(field => /^(license number|credential id)$/i.test(field.value.trim()));
    const dateColumns = rows[header]!.flatMap((field, i) => /^(started on|finished on)$/i.test(field.value.trim()) ? [i] : []);
    for (const row of rows.slice(header + 1)) {
      const field = row[index];
      if (!field?.value.trim()) continue;
      numbers.add(field.value.trim());
      const start = row[0]!.start, end = row.at(-1)!.end;
      linkedinRows.set(section.slice(start, end), { start: field.start - start, end: field.end - start, dates: dateColumns.flatMap(i => row[i] ? [{ start: row[i]!.start - start, end: row[i]!.end - start }] : []) });
    }
  }
  return Object.assign([...numbers].sort((a, b) => b.length - a.length), { linkedinRows });
}

/** CSV field offsets keep quoted commas, quotes and line breaks intact. */
function csvFields(text: string): Array<Array<{ value: string; start: number; end: number }>> {
  const rows: Array<Array<{ value: string; start: number; end: number }>> = [];
  let row: Array<{ value: string; start: number; end: number }> = [];
  let start = 0, value = "", quoted = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n" || c === undefined)) {
      row.push({ value, start, end: i });
      if (c !== ",") { rows.push(row); row = []; }
      start = i + 1; value = "";
    } else value += c ?? "";
  }
  return rows;
}

const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LABEL = "(?:number|no\\.|id|licen[cs]e|credential)(?:\\s+(?:number|id))?\\s*[:#=]?\\s*[\"'“‘]?";
// Links and written dates remain as written, including dates embedded in prose.
const STRUCTURE = /(?:[a-z][a-z0-9+.-]*:\/\/[^\s;,]+|sosia:[^\s;,]+|\b\d{4}-\d{2}(?:-\d{2})?(?:T[^\s;,]+)?|\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}\b|\b(?:since|earned|issued|expires?|expired|ran out in|in|from|until|to)\s+\d{4}\b)/gi;

export function scrubCertificateText(text: string, numbers: CertificateNumbers): string {
  // Registered CSV credential and date fields take precedence over prose
  // matching. Other columns remain prose. Recognize the redacted prefix too
  // so repeated boundary passes preserve the neighbouring dates.
  const spans: Array<{ start: number; end: number; text: string }> = [];
  for (const [row, field] of numbers.linkedinRows ?? []) {
    // Recognize both the original row and its canonical redacted form. All
    // prose columns are transformed together; field offsets are recomputed,
    // so another number in a name/issuer cannot shift or erase date columns.
    const canonical = redactedRow(row, field, numbers);
    for (const [raw, fields] of [[row, field], [canonical.text, canonical.fields]] as const) {
      const prefix = raw.slice(0, fields.end);
      let start = text.indexOf(prefix);
      while (start !== -1) {
        const next = text[start + prefix.length];
        if (next !== raw[prefix.length] && next !== undefined && next !== "…") {
          start = text.indexOf(prefix, start + prefix.length);
          continue;
        }
        // Match only an actual imported prefix, including its whole field.
        // Door answers may have clipped the rest of this known passage.
        let length = prefix.length;
        while (length < raw.length && text[start + length] === raw[length]) length++;
        spans.push({ start: start + fields.start, end: start + fields.end, text: "[certificate number]" });
        for (const date of fields.dates) {
          if (date.start >= length) continue;
          const end = Math.min(date.end, length);
          spans.push({ start: start + date.start, end: start + end, text: raw.slice(date.start, end) });
        }
        start = text.indexOf(prefix, start + length);
      }
    }
  }
  for (const match of text.matchAll(STRUCTURE)) spans.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  // Scrub only the spans between structural values; no placeholder can collide with user text.
  const prose = (words: string): string => {
    for (const number of numbers) {
      const token = escape(number);
      const end = "(?![\\p{L}\\p{N}_-])";
      const pattern = number.length < 4
        ? new RegExp(`(?<![\\p{L}\\p{N}_])(${LABEL})${token}${end}`, "giu")
        : new RegExp(`(?<![\\p{L}\\p{N}_-])${token}${end}`, "giu");
      words = number.length < 4 ? words.replace(pattern, "$1[certificate number]") : words.replace(pattern, "[certificate number]");
    }
    return words;
  };
  let result = "", at = 0;
  for (const span of spans) {
    if (span.start < at) continue;
    result += prose(text.slice(at, span.start)) + span.text;
    at = span.end;
  }
  return result + prose(text.slice(at));
}

/** Produce one canonical row using the same prose policy and explicit field
 * offsets. Passing plain numbers avoids recursively treating it as CSV. */
function redactedRow(row: string, fields: LinkedInRow, numbers: CertificateNumbers): { text: string; fields: LinkedInRow } {
  const protectedFields = [{ ...fields, credential: true }, ...fields.dates.map(date => ({ ...date, credential: false }))].sort((a, b) => a.start - b.start);
  const out: LinkedInRow = { start: 0, end: 0, dates: [] };
  let text = "", at = 0;
  for (const field of protectedFields) {
    text += scrubCertificateText(row.slice(at, field.start), [...numbers]);
    const start = text.length;
    text += field.credential ? "[certificate number]" : row.slice(field.start, field.end);
    if (field.credential) { out.start = start; out.end = text.length; }
    else out.dates.push({ start, end: text.length });
    at = field.end;
  }
  return { text: text + scrubCertificateText(row.slice(at), [...numbers]), fields: out };
}

/** Named human-readable fields only. Unknown/structural strings are never edited.
 * This boundary is shared by model answers, program answers and public copies. */
const PROSE_FIELDS = new Set(["text", "passage", "says", "words", "name", "title", "summary", "skill", "issuer", "say", "offers", "word"]);
export function scrubCertificateNumbers<T>(value: T, numbers: CertificateNumbers): T {
  const visit = (item: unknown, field = ""): unknown => {
    if (typeof item === "string") return PROSE_FIELDS.has(field) ? scrubCertificateText(item, numbers) : item;
    if (Array.isArray(item)) return item.map(child => visit(child, field === "skills" ? "name" : field));
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item)
      .filter(([key]) => key !== "credentialId")
      .map(([key, child]) => [key, visit(child, key)]));
    return item;
  };
  return visit(value) as T;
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
