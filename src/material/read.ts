// Text out of a file the owner adds: PDF, Word, OpenDocument, RTF, HTML or
// plain text. Code only, no model: what comes out is what the file says, in
// reading order, one line of the page per line of text, so a line can be
// pointed at (sosia:document/<id>#line=<n>). A PDF in two columns is read
// one column after the other. Nothing here writes; record.ts keeps it.
import zlib from "node:zlib";
import { Worker } from "node:worker_threads";
import { docText, odtText, htmlText, rtfText, MAX_TEXT, trimNewlines } from "./legacy.ts";

/** A file that could not be read, and why, in the owner's words. */
export class ReadError extends Error {}

export type Kind = "pdf" | "docx" | "doc" | "odt" | "rtf" | "html" | "text";

export interface Read {
  kind: Kind;
  /** Present only when a PDF has images and no readable words. */
  note?: "pictures only";
  /** The words, line by line. Empty when the file has none (a scan). */
  text: string;
  /** Pages, for a PDF. */
  pages: number | null;
}

/** The largest file Sosia reads. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** What kind of file this is, by its first bytes, then by its name. Null when Sosia does not read it. */
export function kindOf(name: string, bytes: Uint8Array): Kind | null {
  const head = Buffer.from(bytes.subarray(0, 8));
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (head.length >= 4 && head.readUInt32LE(0) === 0x04034b50 && /\.docx$/i.test(name)) return "docx";
  if (head.length >= 8 && head.equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return "doc";
  if (/^\{\\rtf(?:1)?\b/.test(Buffer.from(bytes.subarray(0, 16)).toString("latin1"))) return "rtf";
  if (/\.odt$/i.test(name)) return "odt";
  if (/\.rtf$/i.test(name)) return "rtf";
  if (/\.html?$/i.test(name)) return "html";
  if (/\.pdf$/i.test(name)) return "pdf";
  if (/\.docx$/i.test(name)) return "docx";
  if (/\.doc$/i.test(name)) return "doc";
  return asText(bytes) === null ? null : "text";
}

/** Line breaks as "\n", no trailing spaces, no blank lines at either end. */
export function tidy(text: string): string {
  return trimNewlines(text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      let end = line.length;
      while (end && (line[end - 1] === " " || line[end - 1] === "\t" || line[end - 1] === "\u00a0")) end--;
      return line.slice(0, end);
    })
    .join("\n"));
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

  if (kind === null) throw new ReadError("Sosia reads PDF, Word, OpenDocument, RTF, HTML and text files. This is none of them.");
  if (kind === "text") return { kind, text: tidy(asText(bytes)!), pages: null };
  try {
    if (kind === "docx") return { kind, text: tidy(readDocx(bytes)), pages: null };
    if (kind === "doc") return { kind, text: tidy(docText(bytes)), pages: null };
    if (kind === "rtf") return { kind, text: tidy(rtfText(bytes)), pages: null };
    if (kind === "html") return { kind, text: tidy(htmlText(bytes)), pages: null };
    if (kind === "odt") {
      const xml = unzip(bytes, "content.xml");
      if (!xml) throw new Error("Missing content");
      const styles = unzip(bytes, "styles.xml");
      const text = [odtText(xml), styles ? odtText(styles, true) : ""].filter(Boolean).join("\n");
      if (text.length > MAX_TEXT) throw new Error("Too much text");
      return { kind, text: tidy(text), pages: null };
    }
  } catch (error) {
    if (error instanceof ReadError) throw error;
    throw new ReadError("This document could not be read. It may be damaged, locked, too complex, or an unsupported version. Save it as .docx or PDF and add it again.");
  }
  return readPdf(bytes);
}

// ---- Word ----

/** One entry of a zip's central directory. */
interface ZipEntry {
  name: string;
  method: number;
  packedSize: number;
  size: number;
  flags: number;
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
  if (count > 4096 || zip.readUInt16LE(end + 4) || zip.readUInt16LE(end + 6) || zip.readUInt16LE(end + 8) !== count) return null;
  if (end + 22 + zip.readUInt16LE(end + 20) !== zip.length) return null;
  let at = zip.readUInt32LE(end + 16);
  if (at + zip.readUInt32LE(end + 12) !== end) return null;
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count && at + 46 <= zip.length; i += 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50) return null;
    const nameLength = zip.readUInt16LE(at + 28);
    const next = at + 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (next > end) return null;
    entries.push({
      name: zip.subarray(at + 46, at + 46 + nameLength).toString("utf8"),
      method: zip.readUInt16LE(at + 10),
      size: zip.readUInt32LE(at + 24),
      flags: zip.readUInt16LE(at + 8),
      packedSize: zip.readUInt32LE(at + 20),
      local: zip.readUInt32LE(at + 42),
    });
    at = next;
  }
  return entries.length === count && at === end ? entries : null;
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
  if (entry.size > MAX_TEXT || entry.flags & 1) throw new ReadError("This archive is locked or expands beyond the reading limit.");
  const { local } = entry;
  if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) return null;
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  if (start + entry.packedSize > zip.length) throw new ReadError("This archive is damaged.");
  const packed = zip.subarray(start, start + entry.packedSize);
  const result = entry.method === 0 ? packed : entry.method === 8 ? zlib.inflateRawSync(packed, { maxOutputLength: MAX_TEXT }) : null;
  if (result && result.length !== entry.size) throw new ReadError("This archive is damaged.");
  if (result) return result;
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
  // Both cursors only move forward, including when a closing tag is missing.
  let at = 0;
  for (;;) {
    const start = body.indexOf("<w:p", at);
    if (start < 0) break;
    at = start + 4;
    if (body.startsWith("/>", at)) { lines.push(""); at += 2; continue; }
    if (!/[\s>]/.test(body[at] ?? "")) continue;
    const end = body.indexOf("</w:p>", at);
    if (end < 0) break;
    const paragraph = body.slice(start, end);
    at = end + 6;
    const pieces: string[] = [];
    let cursor = 0;
    for (;;) {
      const tag = paragraph.indexOf("<w:", cursor);
      if (tag < 0) break;
      cursor = tag + 3;
      if (paragraph.startsWith("tab/>", cursor)) { pieces.push("\t"); cursor += 5; }
      else if (paragraph.startsWith("br/>", cursor)) { pieces.push("\n"); cursor += 4; }
      else if (paragraph[cursor] === "t" && /[\s>]/.test(paragraph[cursor + 1] ?? "")) {
        const open = paragraph.indexOf(">", cursor + 1);
        if (open < 0) break;
        const close = paragraph.indexOf("</w:t>", open + 1);
        if (close < 0) break;
        pieces.push(unescapeXml(paragraph.slice(open + 1, close)));
        cursor = close + 6;
      }
    }
    lines.push(pieces.join(""));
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

/** Inspect images without decoding pixels or sharing pdf.js diagnostics with another read. */
async function pdfHasImages(bytes: Uint8Array): Promise<boolean> {
  const worker = new Worker(new URL("./pdf-images.ts", import.meta.url), {
    workerData: new Uint8Array(bytes),
    resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 },
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<boolean>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("PDF image inspection timed out")), 15000);
      worker.once("message", (found: unknown) => typeof found === "boolean" ? resolve(found) : reject(new Error("PDF image inspection failed")));
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("PDF image inspection stopped")));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

async function readPdf(bytes: Uint8Array): Promise<Read> {
  pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs");
  const { getDocument } = await pdfjs;
  // A copy: pdf.js takes the buffer it is given.
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0, disableFontFace: true, useSystemFonts: false, stopAtErrors: false, maxImageSize: 16 * 1024 * 1024 });
  let pages: string[][];
  try {
    const doc = await task.promise;
    if (doc.numPages > 2000) throw new Error("Too many pages");
    let chars = 0;
    pages = [];
    for (let number = 1; number <= doc.numPages; number += 1) {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      if (content.items.length > 100000) throw new Error("Too many text items");
      const pieces: Piece[] = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        chars += item.str.length;
        if (chars > MAX_TEXT) throw new Error("Too much text");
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
    const images = !text && await pdfHasImages(bytes);
    return { kind: "pdf", text, pages: count, ...(!text && images ? { note: "pictures only" as const } : {}) };
  } catch (error) {
    await task.destroy().catch(() => {});
    const why = error instanceof Error && /password/i.test(error.message) ? "it is locked with a password" : "it may be damaged, or cut off";
    throw new ReadError(`This PDF could not be read: ${why}.`);
  }
}
