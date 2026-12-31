import { certificateKey } from "../certificates.ts";
// A LinkedIn export (story ap-22). LinkedIn gives its members a zip of their
// data. Code alone, no model, reads five parts of it: roles (Positions.csv),
// skills (Skills.csv), education (Education.csv), publications
// (Publications.csv) and certificates (Certifications.csv), and suggests each from its line. Every other part stays
// packed and is never read: messages, contacts and invitations are other
// people's. The zip itself is never kept, because it holds them; what is kept
// is one document made of the five parts, word for word except the certificate-number column, so each suggestion
// opens at its line. A newer export suggests only what is new.
import { readWrittenDate } from "../graph/dates.ts";
import { comparePartialDates } from "../graph/store.ts";
import { careerNodeKey } from "../graph/index.ts";
import { addDocumentIn, fileName, listSuggestions, suggestIn, suggestionBatch, write, type Change } from "../record.ts";
import { MAX_FILE_BYTES, ReadError, tidy, unzip, zipNames } from "./read.ts";

/** The parts Sosia reads, in the order they are kept. Nothing else in the zip is unpacked. */
export const LINKEDIN_PARTS = ["Positions.csv", "Skills.csv", "Education.csv", "Publications.csv", "Certifications.csv"] as const;
type Part = (typeof LINKEDIN_PARTS)[number];

type FactChange = Extract<Change, { do: "fact" }>;

/** One thing found in the export, and where. */
export interface LinkedInItem {
  part: Part;
  /** The first line of its row in the kept text (1 is the first). */
  line: number;
  /** The last line of its row: a description can run over several. */
  to: number;
  /** The kept row, with the certificate-number column replaced. */
  passage: string;
  change: FactChange;
}

export interface LinkedInRead {
  /** The parts found, in LINKEDIN_PARTS order. */
  parts: Part[];
  /** What is kept: each part under its name, except certificate numbers. */
  text: string;
  items: LinkedInItem[];
}

const isZip = (bytes: Uint8Array): boolean => bytes.length >= 4 && Buffer.from(bytes.subarray(0, 4)).readUInt32LE(0) === 0x04034b50;
const baseName = (name: string): string => name.replaceAll("\\", "/").split("/").pop() ?? "";

/** The zip entry for each part Sosia reads, by its own name, in any folder. */
function partsOf(bytes: Uint8Array): Map<Part, string> {
  const found = new Map<Part, string>();
  for (const entry of zipNames(bytes) ?? []) {
    const part = LINKEDIN_PARTS.find((one) => one.toLowerCase() === baseName(entry).toLowerCase());
    if (part && !found.has(part)) found.set(part, entry);
  }
  return found;
}

/** A zip that is not a Word or OpenDocument file (both are ZIP containers). */
export const isZipNotWord = (name: string, bytes: Uint8Array): boolean => isZip(bytes) && !/\.(docx|odt|pptx|odp)$/i.test(name);

/** A zip that holds at least one of the parts Sosia reads, and is not a Word file. */
export function isLinkedInExport(name: string, bytes: Uint8Array): boolean {
  return isZipNotWord(name, bytes) && partsOf(bytes).size > 0;
}

interface CsvRow {
  fields: string[];
  spans: Array<{ from: number; to: number }>;
  /** First and last line of the row, 1 is the first. */
  line: number;
  to: number;
}

/** Rows of a CSV, with the lines each one spans. Quoted fields may hold commas, quotes ("") and line breaks. */
function csvRows(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let fields: string[] = [];
  let field = "";
  let fieldStart = 0;
  let spans: CsvRow["spans"] = [];
  let quoted = false;
  let line = 1;
  let start = 1;
  const endField = (at: number) => {
    fields.push(field);
    spans.push({ from: fieldStart, to: at });
    field = "";
    fieldStart = at + 1;
  };
  const endRow = (at: number) => {
    endField(at);
    rows.push({ fields, spans, line: start, to: line });
    spans = [];
    fields = [];
    field = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else {
        if (c === "\n") line += 1;
        field += c;
      }
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      endField(i);
    } else if (c === "\n") {
      endRow(i);
      line += 1;
      start = line;
    } else field += c;
  }
  if (field || fields.length) endRow(text.length);
  return rows;
}

/** A date as the graph keeps it (2019, 2019-03, 2019-03-04), or undefined when it cannot be read. Never guessed. */
export function linkedInDate(value: string | undefined): string | undefined {
  const read = readWrittenDate(value);
  return read && "at" in read ? read.at : undefined;
}

/** A fact with only the parts that are there; dates that run backwards are left out, not guessed. */
function fact(kind: FactChange["kind"], name: string, more: { summary?: string; from?: string; to?: string }): FactChange | null {
  const named = name.replace(/\s+/g, " ").trim();
  if (!named) return null;
  let { from, to } = more;
  if (from && to && comparePartialDates(from, to) > 0) from = to = undefined;
  const summary = more.summary?.trim();
  return { do: "fact", kind, name: named, ...(summary ? { summary } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

const both = (a: string, joiner: string, b: string): string => (a && b ? `${a}${joiner}${b}` : a || b);

/** What one row of a part says, as a fact. Null when it names nothing. */
function changeOf(part: Part, get: (column: string) => string): FactChange | null {
  switch (part) {
    case "Positions.csv":
      return fact("role", both(get("title"), " at ", get("company name")), { summary: get("description"), from: linkedInDate(get("started on")), to: linkedInDate(get("finished on")) });
    case "Skills.csv":
      return fact("skill", get("name"), {});
    case "Education.csv":
      return fact("education", both(get("degree name"), ", ", get("school name")), { summary: both(get("notes"), ". ", get("activities")), from: linkedInDate(get("start date")), to: linkedInDate(get("end date")) });
    case "Certifications.csv": {
      const read = fact("certification", get("name"), { from: linkedInDate(get("started on")), to: linkedInDate(get("finished on")) });
      const issuer = get("authority") || get("issuer");
      const credentialId = get("license number") || get("credential id");
      return read ? { ...read, ...(issuer ? { issuer } : {}), ...(credentialId ? { credentialId } : {}) } : null;
    }
    case "Publications.csv": {
      const publisher = get("publisher");
      return fact("outcome", get("name"), { summary: both(publisher ? `Published by ${publisher}` : "", ". ", get("description")), from: linkedInDate(get("published on")) });
    }
  }
}

/** The column a part's header must have; LinkedIn may put notes above it. */
const HEADER: Record<Part, string> = { "Positions.csv": "title", "Skills.csv": "name", "Education.csv": "school name", "Publications.csv": "name", "Certifications.csv": "name" };

function readLinkedInParts(found: Map<Part, Buffer>): LinkedInRead {
  if (!found.size) throw new ReadError(`This is not a LinkedIn export: it has none of ${LINKEDIN_PARTS.join(", ")}.`);
  const out: string[] = [];
  const items: LinkedInItem[] = [];
  const parts: Part[] = [];
  for (const part of LINKEDIN_PARTS) {
    const packed = found.get(part);
    if (!packed) continue;
    const decoded = packed.toString("utf8");
    const text = part === "Certifications.csv" ? decoded.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") : tidy(decoded);
    parts.push(part);
    if (out.length) out.push("");
    out.push(`LinkedIn export: ${part}`);
    const offset = out.length;

    const rows = csvRows(text);
    let header = rows.findIndex((row) => row.fields.some((f) => f.trim().toLowerCase() === HEADER[part]));
    if (header < 0 && part === "Certifications.csv") header = rows.findIndex((row) => row.fields.some((f) => ["license number", "credential id"].includes(f.trim().toLowerCase())));
    if (header < 0) { out.push(...text.split("\n")); continue; }
    const columns = rows[header]!.fields.map((f) => f.trim().toLowerCase());
    // Replace the credential column at ingestion, never by searching arbitrary
    // prose. Keep every other byte and every newline so evidence anchors stay put.
    let kept = text;
    if (part === "Certifications.csv") {
      const columnsToKeepPrivate = columns.flatMap((column, i) => ["license number", "credential id"].includes(column) ? [i] : []);
      const spans = rows.slice(header + 1).flatMap((row) => columnsToKeepPrivate.flatMap((i) => row.fields[i]?.trim() ? [row.spans[i]!] : []));
      for (const span of spans.sort((a, b) => b.from - a.from)) {
        const breaks = text.slice(span.from, span.to).match(/\n/g)?.length ?? 0;
        const replacement = breaks ? `"[kept with the certificate]${"\n".repeat(breaks)}"` : "[kept with the certificate]";
        kept = kept.slice(0, span.from) + replacement + kept.slice(span.to);
      }
    }
    out.push(...kept.split("\n"));
    const lines = kept.split("\n");
    for (const row of rows.slice(header + 1)) {
      const get = (column: string) => row.fields[columns.indexOf(column)]?.trim() ?? "";
      const change = changeOf(part, get);
      if (!change) continue;
      const passage = lines.slice(row.line - 1, row.to).join("\n");
      items.push({ part, line: offset + row.line, to: offset + row.to, passage, change });
    }
  }
  return { parts, text: out.join("\n"), items };
}

/**
 * Reads a LinkedIn export. Only the five parts are unpacked; the rest of the
 * zip is not read. Throws a ReadError when the zip has none of them.
 */
export function readLinkedIn(bytes: Uint8Array): LinkedInRead {
  if (bytes.length > MAX_FILE_BYTES) throw new ReadError(`This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const found = isZip(bytes) ? partsOf(bytes) : new Map<Part, string>();
  if (!found.size) throw new ReadError(`This is not a LinkedIn export: it has none of ${LINKEDIN_PARTS.join(", ")}.`);
  const unpacked = new Map<Part, Buffer>();
  for (const part of LINKEDIN_PARTS) {
    const entry = found.get(part);
    if (!entry) continue;
    let packed: Buffer | null;
    try {
      packed = unzip(bytes, entry);
    } catch {
      packed = null;
    }
    if (!packed) throw new ReadError(`${part} in this export could not be opened. It may be damaged.`);
    unpacked.set(part, packed);
  }
  return readLinkedInParts(unpacked);
}

/** Matches a loose CSV filename to one of the five LinkedIn export parts, or null. */
export function linkedInPartFor(name: string): Part | null {
  const base = baseName(name).toLowerCase();
  return LINKEDIN_PARTS.find((one) => one.toLowerCase() === base) ?? null;
}

/**
 * Reads loose LinkedIn CSV files from one folder as one export, using the same
 * reader as a LinkedIn zip.
 */
export function readLinkedInLoose(files: ReadonlyArray<{ name: string; bytes: Uint8Array }>): LinkedInRead {
  const unpacked = new Map<Part, Buffer>();
  let total = 0;
  for (const file of files) {
    const part = linkedInPartFor(file.name);
    if (!part || unpacked.has(part)) continue;
    total += file.bytes.length;
    if (total > MAX_FILE_BYTES) throw new ReadError(`This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
    unpacked.set(part, Buffer.from(file.bytes));
  }
  return readLinkedInParts(unpacked);
}

export interface AddedLinkedIn {
  as: "linkedin";
  link: string;
  id: number;
  name: string;
  /** False when the same export was added before. */
  added: boolean;
  lines: number;
  /** New suggestions, waiting for the owner's yes. */
  suggested: number;
  /** Things an earlier export suggested already, whatever the owner said. */
  seen: number;
}

const squeeze = (text: string): string => text.replace(/\s+/g, " ").trim();
/** The same thing from the same words: what it is, its key, and the row. The document it came from is left out, so a newer export does not suggest it again. */
const sameAs = (change: Change, passage: string): string => JSON.stringify([change.do, change.kind, change.kind === "certification" ? certificateKey(change) : careerNodeKey(change.kind, change.name), squeeze(passage)]);

/** The document and all it suggests in one step: a stop leaves both or neither. */
function storeLinkedInRead(home: string, name: string, read: LinkedInRead, opts: { now?: string } = {}): AddedLinkedIn {
  return write(home, (db) => {
    const doc = addDocumentIn(db, home, { name, text: read.text }, opts);
    const before = new Set(listSuggestions(db).flatMap((s) => (s.sources ?? [{ passage: s.passage, change: s.change }]).map((source) => sameAs(source.change ?? s.change, source.passage))));
    const batch = suggestionBatch(db);
    let suggested = 0;
    let seen = 0;
    for (const item of read.items) {
      const print = sameAs(item.change, item.passage);
      if (before.has(print)) {
        seen += 1;
        continue;
      }
      before.add(print);
      const said = suggestIn(
        db,
        { source: `${doc.link}#line=${item.line}`, change: item.change, passage: item.passage, place: item.to > item.line ? `lines ${item.line}-${item.to}` : `line ${item.line}` },
        { ...opts, batch },
      );
      if (said === "added") suggested += 1;
      else if (said === "seen") seen += 1;
    }
    return { as: "linkedin", link: doc.link, id: doc.id, name, added: doc.added, lines: read.text.split("\n").length, suggested, seen };
  });
}

/**
 * Adds a LinkedIn export: keeps the five parts as one document (never the
 * zip) and suggests each role, skill, education, publication and certificate from its
 * line. What an earlier export suggested, whatever the owner said, is not
 * suggested again. Nothing here makes a fact.
 */
export function addLinkedIn(home: string, input: { name: string; bytes: Uint8Array }, opts: { now?: string } = {}): AddedLinkedIn {
  const name = fileName(input.name);
  const read = readLinkedIn(input.bytes);
  return storeLinkedInRead(home, name, read, opts);
}

/**
 * Adds loose LinkedIn CSV files from one folder as one export, using the same
 * reader and suggestion rules as a LinkedIn zip.
 */
export function addLinkedInLoose(home: string, input: { name: string; files: ReadonlyArray<{ name: string; bytes: Uint8Array }> }, opts: { now?: string } = {}): AddedLinkedIn {
  const name = fileName(input.name);
  const read = readLinkedInLoose(input.files);
  return storeLinkedInRead(home, name, read, opts);
}
