import { certificateKey } from "../certificates.ts";
// A LinkedIn export (stories ap-22 and rt-26). LinkedIn gives its members a zip
// of their data. Code alone, no model, reads the parts named in LINKEDIN_PARTS
// and suggests from their lines; recommendations and endorsements are other
// people's words and suggest nothing. Every other part stays packed and is never
// read: messages, contacts and invitations are other people's. The zip itself is
// never kept, because it holds them; what is kept is one document made of the
// parts, word for word except the certificate-number column and the private
// columns of Profile.csv, so each suggestion opens at its line. A newer export
// suggests only what is new.
import { readWrittenDate } from "../graph/dates.ts";
import { comparePartialDates } from "../graph/store.ts";
import { careerNodeKey } from "../graph/index.ts";
import { addDocumentIn, fileName, listSuggestions, suggestIn, suggestionBatch, write, type Change } from "../record.ts";
import { sameSuggestionIdentity } from "../suggestion-identity.ts";
import { MAX_FILE_BYTES, ReadError, tidy, unzip, zipNames } from "./read.ts";
import { LINKEDIN_PARTS, LINKEDIN_TEXT, OTHER_PEOPLE_LINKEDIN_PARTS, OTHER_PEOPLE_MARKER } from "./text-identity.ts";

export { LINKEDIN_PARTS, LINKEDIN_TEXT, OTHER_PEOPLE_MARKER };
type Part = (typeof LINKEDIN_PARTS)[number];

export const LINKEDIN_UNKNOWN_HEADERS = "unknown headers (not the LinkedIn export format)";
/** An export none of whose tables has the headers LinkedIn writes. */
export class UnknownHeadersError extends ReadError {}
/** Raise it when the reader covers more of an export, so that a zip or a file seen before is read again. */
export const LINKEDIN_READER = 3;

/** Only these columns of Profile.csv are kept; private fields are never stored anywhere. */
const PROFILE_ALLOWED = new Set(["headline", "summary", "industry", "websites"]);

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
  if (!value) return undefined;
  const trimmed = value.trim();
  // A day with a time of day, as LinkedIn writes some of them. An impossible time makes the whole value unreadable.
  const timed = /^(\d{4}-\d{2}-\d{2})[ T](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?: ?(?:UTC|Z|[+-]\d{2}:?\d{2}))?$/.exec(trimmed);
  const read = readWrittenDate(timed ? timed[1] : trimmed);
  return read && "at" in read ? read.at : undefined;
}

/** A fact with only the parts that are there; dates that run backwards are left out, not guessed. */
function fact(kind: FactChange["kind"], name: string, more: { employer?: string; summary?: string; from?: string; to?: string }): FactChange | null {
  const named = name.replace(/\s+/g, " ").trim();
  if (!named) return null;
  let { from, to } = more;
  if (from && to && comparePartialDates(from, to) > 0) from = to = undefined;
  const employer = more.employer?.replace(/\s+/g, " ").trim();
  const summary = more.summary?.trim();
  return { do: "fact", kind, name: named, ...(employer ? { employer } : {}), ...(summary ? { summary } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

const both = (a: string, joiner: string, b: string): string => (a && b ? `${a}${joiner}${b}` : a || b);

/** What one row of a part says, as a fact. Null when it names nothing or is not suggested. */
function changeOf(part: Part, get: (column: string) => string): FactChange | null {
  switch (part) {
    case "Positions.csv":
      return fact("role", get("title"), { employer: get("company name"), summary: get("description"), from: linkedInDate(get("started on")), to: linkedInDate(get("finished on")) });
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
    case "Honors.csv":
      return fact("milestone", get("title"), { summary: get("description"), from: linkedInDate(get("issued on")) });
    case "Learning.csv":
      return fact("coursework", get("content title"), {
        summary: get("content description"),
        from: linkedInDate(get("content completed at (if completed)")) ?? linkedInDate(get("content last watched date (if viewed)")),
      });
    case "Volunteering.csv":
      return fact("role", get("role"), {
        employer: get("company name") || get("organization"),
        summary: both(get("cause"), ". ", get("description")),
        from: linkedInDate(get("started on")),
        to: linkedInDate(get("finished on")),
      });
    case "Languages.csv":
      return fact("skill", get("name"), { summary: get("proficiency") });
    case "Projects.csv":
      return fact("project", get("title"), { summary: get("description"), from: linkedInDate(get("started on")), to: linkedInDate(get("finished on")) });
    case "Profile.csv":
    case "Profile Summary.csv":
    case "Recommendations_Received.csv":
    case "Endorsement_Received_Info.csv":
      return null;
  }
}

/** Whether a CSV row's headers match the public LinkedIn export format for this part (order free). */
function matchesHeader(part: Part, columns: readonly string[]): boolean {
  const has = (name: string) => columns.includes(name);
  switch (part) {
    case "Positions.csv":
      return has("title");
    case "Skills.csv":
      return has("name");
    case "Education.csv":
      return has("school name");
    case "Publications.csv":
      return has("name");
    case "Certifications.csv":
      return has("name") || has("license number") || has("credential id");
    case "Honors.csv":
      return has("title");
    case "Learning.csv":
      return has("content title");
    case "Volunteering.csv":
      return has("role") && (has("company name") || has("organization"));
    case "Languages.csv":
      return has("name") && has("proficiency");
    case "Profile.csv":
      return has("headline") || has("summary") || has("industry") || has("websites");
    case "Profile Summary.csv":
      return has("summary");
    case "Projects.csv":
      return has("title");
    case "Recommendations_Received.csv":
      return has("text") && (has("first name") || has("last name") || has("creation date") || has("status"));
    case "Endorsement_Received_Info.csv":
      return has("skill name");
  }
}

/**
 * The header row, or -1. Only the first row that holds anything can be it, or
 * the first after the "Notes:" block LinkedIn puts above some tables. A data row
 * is never taken for a header, whatever it says.
 */
function findHeaderRow(part: Part, rows: readonly CsvRow[]): number {
  const blank = (row: CsvRow): boolean => row.fields.every((field) => !field.trim());
  const filledFrom = (from: number): number => rows.findIndex((row, i) => i >= from && !blank(row));
  let at = filledFrom(0);
  // The note stands alone in its row; a table whose first column is called "Notes:" is a table.
  const [first, ...others] = rows[at]?.fields.map((field) => field.trim().toLowerCase()) ?? [];
  if (first === "notes:" && !others.some(Boolean)) {
    const end = rows.findIndex((row, i) => i > at && blank(row));
    at = end < 0 ? -1 : filledFrom(end);
  }
  return at >= 0 && matchesHeader(part, rows[at]!.fields.map((f) => f.trim().toLowerCase())) ? at : -1;
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** Whether raw CSV bytes have the public LinkedIn export headers for this part. */
export function hasLinkedInHeaders(part: Part, bytes: Uint8Array): boolean {
  const decoded = Buffer.from(bytes).toString("utf8");
  const text = part === "Certifications.csv" ? decoded.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") : tidy(decoded);
  return findHeaderRow(part, csvRows(text)) >= 0;
}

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
    const rows = csvRows(text);
    const header = findHeaderRow(part, rows);
    if (header < 0) continue;
    const columns = rows[header]!.fields.map((f) => f.trim().toLowerCase());

    parts.push(part);
    if (out.length) out.push("");
    out.push(`LinkedIn export: ${part}`);
    if (OTHER_PEOPLE_LINKEDIN_PARTS.has(part)) out.push(OTHER_PEOPLE_MARKER);
    const offset = out.length;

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
    } else if (part === "Profile.csv" || part === "Profile Summary.csv") {
      // Keep only headline, summary, industry and websites; never private fields.
      const keepIndices = columns.flatMap((column, i) => (PROFILE_ALLOWED.has(column) ? [i] : []));
      kept = rows
        .slice(header)
        .map((row) => keepIndices.map((i) => csvCell(row.fields[i] ?? "")).join(","))
        .join("\n");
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
  if (!parts.length) throw new UnknownHeadersError(`This is not a LinkedIn export: ${LINKEDIN_UNKNOWN_HEADERS}.`);
  return { parts, text: out.join("\n"), items };
}

/**
 * Reads a LinkedIn export. Only the parts in LINKEDIN_PARTS are unpacked; the rest of the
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

/** Matches a loose CSV filename to one of the LinkedIn export parts, or null. */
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
const sameAs = (change: Change, passage: string): string =>
  JSON.stringify([
    change.do,
    change.kind,
    change.do !== "tie" && change.kind === "certification" ? certificateKey(change) : careerNodeKey(change.kind, change.name),
    change.do === "fact" && change.employer ? careerNodeKey("employer", change.employer) : "",
    squeeze(passage),
  ]);

/** The document and all it suggests in one step: a stop leaves both or neither. */
function storeLinkedInRead(home: string, name: string, read: LinkedInRead, opts: { now?: string } = {}): AddedLinkedIn {
  return write(home, (db) => {
    const doc = addDocumentIn(db, home, { name, text: read.text }, opts);
    const existing = listSuggestions(db);
    const before = new Set(existing.flatMap((s) => (s.sources ?? [{ passage: s.passage, change: s.change }]).map((source) => sameAs(source.change ?? s.change, source.passage))));
    const decidedByPassage = new Map<string, Change[]>();
    for (const s of existing) {
      if (s.state === "waiting") continue;
      for (const source of s.sources ?? [{ passage: s.passage, change: s.change }]) {
        const key = squeeze(source.passage);
        const list = decidedByPassage.get(key);
        const change = source.change ?? s.change;
        if (list) list.push(change);
        else decidedByPassage.set(key, [change]);
      }
    }
    const batch = suggestionBatch(db);
    let suggested = 0;
    let seen = 0;
    for (const item of read.items) {
      const print = sameAs(item.change, item.passage);
      if (before.has(print)) {
        seen += 1;
        continue;
      }
      if (decidedByPassage.get(squeeze(item.passage))?.some((prev) => sameSuggestionIdentity(prev, item.change, batch.refusals.facts))) {
        before.add(print);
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
 * Adds a LinkedIn export: keeps its parts as one document (never the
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
