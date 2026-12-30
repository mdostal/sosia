// Text out of a file the owner adds (story ap-09): PDF, Word (.docx) or
// plain text. Code only, no model: what comes out is what the file says, in
// reading order, one line of the page per line of text, so a line can be
// pointed at (sosia:document/<id>#line=<n>). A PDF in two columns is read
// one column after the other. Nothing here writes; record.ts keeps it.
import zlib from "node:zlib";

/** A file that could not be read, and why, in the owner's words. */
export class ReadError extends Error {}

export type Kind = "pdf" | "docx" | "text";

export interface Read {
  kind: Kind;
  /** The words, line by line. Empty when the file has none (a scan). */
  text: string;
  /** Pages, for a PDF. */
  pages: number | null;
}

/** The largest file Sosia reads. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** What kind of file this is, by its first bytes, then by its name. Null when Sosia does not read it. */
export function kindOf(name: string, bytes: Uint8Array): Kind | "doc" | null {
  const head = Buffer.from(bytes.subarray(0, 8));
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (head.readUInt32LE(0) === 0x04034b50 && /\.docx$/i.test(name)) return "docx";
  if (head.length >= 8 && head.equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return "doc";
  if (/\.pdf$/i.test(name)) return "pdf";
  if (/\.docx$/i.test(name)) return "docx";
  if (/\.doc$/i.test(name)) return "doc";
  return asText(bytes) === null ? null : "text";
}

/** Line breaks as "\n", no trailing spaces, no blank lines at either end. */
export function tidy(text: string): string {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+$/, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

/** The text of a UTF-8 file, or null when it is not text. */
function asText(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.includes("\u0000") ? null : text;
  } catch {
    return null;
  }
}

/** Reads one file. Throws a ReadError that says why when it cannot. */
export async function readFile(name: string, bytes: Uint8Array): Promise<Read> {
  if (bytes.length > MAX_FILE_BYTES) throw new ReadError(`This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  if (!bytes.length) throw new ReadError("This file is empty.");
  const kind = kindOf(name, bytes);
  if (kind === "doc") throw new ReadError("Word 97-2003 files (.doc) cannot be read. Save it as .docx or PDF and add it again.");
  if (kind === null) throw new ReadError("Sosia reads PDF, Word (.docx) and text files. This is none of them.");
  if (kind === "text") return { kind, text: tidy(asText(bytes)!), pages: null };
  if (kind === "docx") return { kind, text: tidy(readDocx(bytes)), pages: null };
  return readPdf(bytes);
}

// ---- Word ----

/** One entry of a zip's central directory. */
interface ZipEntry {
  name: string;
  method: number;
  packedSize: number;
  local: number;
}

/** The entries of a zip, by its central directory. Null when it is not one. */
function zipEntries(zip: Buffer): ZipEntry[] | null {
  let end = -1;
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 22 - 0xffff); at -= 1) {
    if (zip.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) return null;
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count && at + 46 <= zip.length; i += 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50) return null;
    const nameLength = zip.readUInt16LE(at + 28);
    entries.push({
      name: zip.subarray(at + 46, at + 46 + nameLength).toString("utf8"),
      method: zip.readUInt16LE(at + 10),
      packedSize: zip.readUInt32LE(at + 20),
      local: zip.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}

/** The names of the files in a zip, or null when it is not one. Nothing is unpacked. */
export function zipNames(bytes: Uint8Array): string[] | null {
  try {
    return zipEntries(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))?.map((entry) => entry.name) ?? null;
  } catch {
    return null;
  }
}

/** One file out of a zip, by name. Only that file is unpacked. */
export function unzip(bytes: Uint8Array, wanted: string): Buffer | null {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entry = zipEntries(zip)?.find((one) => one.name === wanted);
  if (!entry) return null;
  const { local } = entry;
  if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) return null;
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const packed = zip.subarray(start, start + entry.packedSize);
  if (entry.method === 0) return packed;
  if (entry.method === 8) return zlib.inflateRawSync(packed, { maxOutputLength: MAX_FILE_BYTES * 4 });
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, code: string) =>
    code[0] === "#" ? String.fromCodePoint(Number.parseInt(code.slice(code[1] === "x" || code[1] === "X" ? 2 : 1), code[1] === "x" || code[1] === "X" ? 16 : 10)) : (ENTITIES[code] ?? whole),
  );

/** The paragraphs of a .docx, one per line. */
function readDocx(bytes: Uint8Array): string {
  let document: Buffer | null;
  try {
    document = unzip(bytes, "word/document.xml");
  } catch {
    document = null;
  }
  if (!document) throw new ReadError("This Word file could not be opened. It may be damaged, or not a .docx inside.");
  const body = document.toString("utf8");
  const lines: string[] = [];
  for (const paragraph of body.match(/<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g) ?? []) {
    let line = "";
    for (const piece of paragraph.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g)) {
      if (piece[0] === "<w:tab/>") line += "\t";
      else if (piece[0] === "<w:br/>") line += "\n";
      else line += unescapeXml(piece[1] ?? "");
    }
    lines.push(line);
  }
  return lines.join("\n");
}

// ---- PDF ----

interface Piece {
  x: number;
  y: number;
  end: number;
  size: number;
  text: string;
}

/** A run of words on one row that belong together. */
interface Segment {
  x: number;
  end: number;
  text: string;
}

/** The rows of a page, top first, each split where the words leave a wide gap. */
function rowsOf(pieces: Piece[]): Segment[][] {
  const sorted = [...pieces].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Piece[][] = [];
  for (const piece of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0]!.y - piece.y) <= Math.max(2, piece.size * 0.3)) row.push(piece);
    else rows.push([piece]);
  }
  return rows.map((row) => {
    const segments: Segment[] = [];
    for (const piece of row.sort((a, b) => a.x - b.x)) {
      const last = segments[segments.length - 1];
      const gap = last ? piece.x - last.end : Infinity;
      if (last && gap < piece.size * 2) {
        last.text += gap > piece.size * 0.15 && !/\s$/.test(last.text) && !/^\s/.test(piece.text) ? ` ${piece.text}` : piece.text;
        last.end = Math.max(last.end, piece.end);
      } else segments.push({ x: piece.x, end: piece.end, text: piece.text });
    }
    return segments.map((segment) => ({ ...segment, text: segment.text.trim() }));
  });
}

/**
 * Where a page splits into two columns, or null. A gap that two rows or more
 * share, and that no row's words cross, is the gutter.
 */
function gutterOf(rows: Segment[][]): number | null {
  const gaps: number[] = [];
  for (const row of rows) for (let i = 1; i < row.length; i += 1) gaps.push((row[i - 1]!.end + row[i]!.x) / 2);
  if (gaps.length < 2) return null;
  gaps.sort((a, b) => a - b);
  const middle = gaps[Math.floor(gaps.length / 2)]!;
  const crossing = (row: Segment[]) => row.some((segment) => segment.x < middle && segment.end > middle);
  const split = rows.filter((row) => !crossing(row) && row.some((s) => s.end <= middle) && row.some((s) => s.x >= middle));
  return split.length >= 2 ? middle : null;
}

/** A page's lines in reading order: across the page where words cross the gutter, one column after the other where they do not. */
function pageLines(pieces: Piece[]): string[] {
  const rows = rowsOf(pieces);
  const gutter = gutterOf(rows);
  if (gutter === null) return rows.map((row) => row.map((segment) => segment.text).join(" "));
  const lines: string[] = [];
  let left: string[] = [];
  let right: string[] = [];
  const flush = () => {
    lines.push(...left, ...right);
    left = [];
    right = [];
  };
  for (const row of rows) {
    if (row.some((segment) => segment.x < gutter && segment.end > gutter)) {
      flush();
      lines.push(row.map((segment) => segment.text).join(" "));
      continue;
    }
    const l = row.filter((segment) => segment.end <= gutter).map((segment) => segment.text);
    const r = row.filter((segment) => segment.x >= gutter).map((segment) => segment.text);
    if (l.length) left.push(l.join(" "));
    if (r.length) right.push(r.join(" "));
  }
  flush();
  return lines;
}

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjs: Promise<PdfJs> | null = null;

async function readPdf(bytes: Uint8Array): Promise<Read> {
  pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs");
  const { getDocument } = await pdfjs;
  // A copy: pdf.js takes the buffer it is given.
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0, disableFontFace: true, useSystemFonts: false, stopAtErrors: false });
  let pages: string[][];
  try {
    const doc = await task.promise;
    pages = [];
    for (let number = 1; number <= doc.numPages; number += 1) {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      const pieces: Piece[] = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const [a, b, , , x, y] = item.transform as number[];
        const size = Math.hypot(a!, b!) || item.height || 10;
        pieces.push({ x: x!, y: y!, end: x! + item.width, size, text: item.str });
      }
      pages.push(pageLines(pieces));
      page.cleanup();
    }
    const count = doc.numPages;
    await task.destroy();
    const text = tidy(pages.map((lines) => lines.join("\n")).filter(Boolean).join("\n\n"));
    return { kind: "pdf", text, pages: count };
  } catch (error) {
    await task.destroy().catch(() => {});
    const why = error instanceof Error && /password/i.test(error.message) ? "it is locked with a password" : "it may be damaged, or cut off";
    throw new ReadError(`This PDF could not be read: ${why}.`);
  }
}
