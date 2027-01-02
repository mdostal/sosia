// Text out of a file the owner adds: PDF, Word, OpenDocument, RTF, HTML or
// plain text. Code only, no model: what comes out is what the file says, in
// reading order, one line of the page per line of text, so a line can be
// pointed at (sosia:document/<id>#line=<n>). A PDF in two columns is read
// one column after the other. Nothing here writes; record.ts keeps it.
import zlib from "node:zlib";
import { Worker } from "node:worker_threads";
import { SaxesParser } from "saxes";
import { docText, odtText, htmlText, rtfText, MAX_TEXT, trimNewlines } from "./legacy.ts";
import { slidesText, type Slide } from "./slides.ts";
import { OWN_EXT } from "../package-root.ts";

/** A file that could not be read, and why, in the owner's words. */
export class ReadError extends Error {}

export type Kind = "pdf" | "docx" | "doc" | "odt" | "pptx" | "odp" | "rtf" | "html" | "text";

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
  if (head.length >= 4 && head.readUInt32LE(0) === 0x04034b50 && /\.pptx$/i.test(name)) return "pptx";
  if (head.length >= 4 && head.readUInt32LE(0) === 0x04034b50 && /\.odp$/i.test(name)) return "odp";
  if (head.length >= 8 && head.equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return "doc";
  if (/^\{\\rtf(?:1)?\b/.test(Buffer.from(bytes.subarray(0, 16)).toString("latin1"))) return "rtf";
  if (/\.odt$/i.test(name)) return "odt";
  if (/\.odp$/i.test(name)) return "odp";
  if (/\.pptx$/i.test(name)) return "pptx";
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

  if (kind === null) throw new ReadError("Sosia reads PDF, Word, OpenDocument, slides (.pptx, .odp), RTF, HTML and text files. This is none of them.");
  if (kind === "text") return { kind, text: tidy(asText(bytes)!), pages: null };
  try {
    if (kind === "docx") return { kind, text: tidy(readDocx(bytes)), pages: null };
    if (kind === "pptx") return readPptx(bytes);
    if (kind === "odp") return readOdp(bytes);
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
  return entry ? unpack(zip, entry) : null;
}

function unpack(zip: Buffer, entry: ZipEntry): Buffer | null {
  if (entry.size > MAX_TEXT || entry.flags & 1) throw new ReadError("This archive is locked or expands beyond the reading limit.");
  const { local } = entry;
  if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) return null;
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  if (start + entry.packedSize > zip.length) throw new ReadError("This archive is damaged.");
  const packed = zip.subarray(start, start + entry.packedSize);
  const result = entry.method === 0 ? packed : entry.method === 8 ? zlib.inflateRawSync(packed, { maxOutputLength: MAX_TEXT }) : null;
  if (result && result.length !== entry.size) throw new ReadError("This archive is damaged.");
  return result;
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

// ---- Slides (.pptx, .odp) ----

const MAX_XML_DEPTH = 64;
/** The most XML unpacked from one presentation. A slide's XML is mostly layout, so its words have their own, smaller limit. */
const MAX_DECK_XML = 64 * 1024 * 1024;
const MAX_SLIDES = 5000;
const DRAWING_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const CHART_NS = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const DIAGRAM_NS = "http://schemas.openxmlformats.org/drawingml/2006/diagram";
const COMPAT_NS = "http://schemas.openxmlformats.org/markup-compatibility/2006";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const PRES_NS = "http://schemas.openxmlformats.org/presentationml/2006/main";
const ODF_OFFICE_NS = "urn:oasis:names:tc:opendocument:xmlns:office:1.0";
const ODF_DRAW_NS = "urn:oasis:names:tc:opendocument:xmlns:drawing:1.0";
const ODF_PRES_NS = "urn:oasis:names:tc:opendocument:xmlns:presentation:1.0";
const ODF_TEXT_NS = "urn:oasis:names:tc:opendocument:xmlns:text:1.0";
const ODF_STYLE_NS = "urn:oasis:names:tc:opendocument:xmlns:style:1.0";
const ODF_SCRIPT_NS = "urn:oasis:names:tc:opendocument:xmlns:script:1.0";

const TOO_BIG = "This archive is locked or expands beyond the reading limit.";
const HAS_MACROS = "This presentation contains macros and was not read.";
const unsafeDeck = (): never => { throw new ReadError("This presentation could not be read safely."); };

interface DeckTag {
  uri: string;
  /** The element's name without its prefix. */
  name: string;
  /** An attribute's value by its name, in any namespace unless one is given. */
  attr: (name: string, uri?: string) => string | undefined;
}

/** Walks one XML part, bounded in depth, with document types refused. `open` returns "skip" to leave out an element and everything in it; `every` still sees those. */
function walkXml(xml: Buffer, on: { every?: (tag: DeckTag) => void; open: (tag: DeckTag, depth: number) => "skip" | void; close?: (tag: { uri: string; name: string }, depth: number) => void; text?: (value: string) => void }): void {
  const parser = new SaxesParser({ xmlns: true });
  let depth = 0;
  let skipped = 0;
  parser.on("doctype", unsafeDeck);
  parser.on("error", unsafeDeck);
  parser.on("opentag", (tag) => {
    depth += 1;
    if (depth > MAX_XML_DEPTH) unsafeDeck();
    if (skipped && !on.every) return;
    const attr = (name: string, uri?: string) => Object.values(tag.attributes).find((a) => a["local"] === name && (uri === undefined || a.uri === uri))?.value;
    const seen: DeckTag = { uri: tag.uri, name: tag["local"], attr };
    on.every?.(seen);
    if (!skipped && on.open(seen, depth) === "skip") skipped = depth;
  });
  parser.on("closetag", (tag) => {
    if (!skipped) on.close?.({ uri: tag.uri, name: tag["local"] }, depth);
    else if (skipped === depth) skipped = 0;
    depth -= 1;
  });
  const text = (value: string) => { if (!skipped) on.text?.(value); };
  parser.on("text", text);
  parser.on("cdata", text);
  parser.write(new TextDecoder("utf-8", { fatal: true }).decode(xml)).close();
}

/** Counts every character taken from one presentation as it is taken, so blanks that are trimmed later count too. */
function wordsLimit(): (text: string) => string {
  let taken = 0;
  return (text) => {
    taken += text.length;
    if (taken > MAX_TEXT) throw new ReadError(TOO_BIG);
    return text;
  };
}

/** The parts of a presentation's zip. The directory is read once; what is unpacked is counted together. */
function deckParts(bytes: Uint8Array, kind: ".pptx" | ".odp"): { names: string[]; take: (name: string) => Buffer | null } {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let entries: ZipEntry[] | null = null;
  try {
    entries = zipEntries(zip);
  } catch {
    // A directory that points outside the file: not a zip Sosia can open.
  }
  if (!entries) throw new ReadError(`This presentation could not be opened. It may be damaged, or not ${kind === ".odp" ? "an" : "a"} ${kind} inside.`);
  const byName = new Map<string, ZipEntry>();
  for (const entry of entries) if (!byName.has(entry.name)) byName.set(entry.name, entry);
  let left = MAX_DECK_XML;
  return {
    names: entries.map((entry) => entry.name.replaceAll("\\", "/").split("/").filter((part) => part && part !== ".").join("/")),
    take: (name) => {
      const entry = byName.get(name);
      if (!entry) return null;
      left -= entry.size;
      if (left < 0) throw new ReadError(TOO_BIG);
      return unpack(zip, entry);
    },
  };
}

/** Normalizes a relative zip path (e.g. "../notesSlides/notesSlide1.xml" from "ppt/slides/"). Null on traversal or external URI. */
function resolveZipPath(baseDir: string, target: string): string | null {
  if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//") || target.startsWith("\\")) return null;
  const parts = (target.startsWith("/") ? target.slice(1) : `${baseDir}${target}`).split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

/** Parses an OOXML .rels file into internal-only relationships (external targets are ignored, never fetched). */
function parseRels(xml: Buffer): Map<string, { type: string; target: string }> {
  const rels = new Map<string, { type: string; target: string }>();
  walkXml(xml, {
    open: (tag) => {
      if (tag.name !== "Relationship" || (tag.uri && tag.uri !== PKG_REL_NS)) return;
      if (tag.attr("TargetMode")?.toLowerCase() === "external") return;
      const id = tag.attr("Id");
      const type = tag.attr("Type");
      const target = tag.attr("Target");
      if (id && type && target) rels.set(id, { type, target });
    },
  });
  return rels;
}

const SHAPES = new Set(["sp", "grpSp", "graphicFrame", "pic", "cxnSp"]);
/** Where a chart keeps its labels: copied from its sheet, or written straight into it. */
const LABELS = new Set(["strCache", "strLit"]);
const isFalse = (value: string | undefined): boolean => value === "0" || value === "false";
const isTrue = (value: string | undefined): boolean => value === "1" || value === "true";

/**
 * The words of one slide, notes page, chart or diagram: DrawingML paragraphs, and a chart's kept labels.
 * Slide numbers, hidden shapes and the second telling of the same thing (mc:Fallback) are left out.
 * `shown` has the ids of the charts and diagrams that stand in a place that is told.
 */
function drawingWords(xml: Buffer, count: (text: string) => string): { words: string; hidden: boolean; shown: Set<string> } {
  const lines: string[] = [];
  const shown = new Set<string>();
  let hidden = false;
  let current: string[] | null = null;
  let label: string[] | null = null;
  let inText = false;
  let inLabels = 0;
  // A shape says that it is hidden, or only a number, in its first child: its words are dropped from there on.
  const shapes: Array<{ depth: number; dropped: boolean }> = [];
  const told: boolean[] = [];
  walkXml(xml, {
    open: (tag, depth) => {
      if (depth === 1 && tag.uri === PRES_NS && tag.name === "sld" && isFalse(tag.attr("show"))) hidden = true;
      if (hidden || shapes.some((shape) => shape.dropped)) {
        if (!SHAPES.has(tag.name)) return "skip";
      }
      if (tag.uri === COMPAT_NS) {
        if (tag.name === "AlternateContent") told.push(false);
        else if (tag.name === "Choice" || tag.name === "Fallback") {
          if (told.at(-1)) return "skip";
          if (told.length) told[told.length - 1] = true;
        }
        return;
      }
      if (tag.uri === PRES_NS) {
        const shape = shapes.at(-1);
        if (SHAPES.has(tag.name)) shapes.push({ depth, dropped: shape?.dropped ?? false });
        else if (shape && ((tag.name === "cNvPr" && isTrue(tag.attr("hidden"))) || (tag.name === "ph" && tag.attr("type") === "sldNum"))) shape.dropped = true;
        return;
      }
      const part = tag.uri === CHART_NS && tag.name === "chart" ? tag.attr("id", REL_NS) : tag.uri === DIAGRAM_NS && tag.name === "relIds" ? tag.attr("dm", REL_NS) : undefined;
      if (part) shown.add(part);
      if (tag.uri === CHART_NS) {
        if (LABELS.has(tag.name)) inLabels += 1;
        else if (tag.name === "v" && inLabels) label = [];
        return;
      }
      if (tag.uri !== DRAWING_NS) return;
      if (tag.name === "fld" && tag.attr("type")?.toLowerCase() === "slidenum") return "skip";
      if (tag.name === "p") current = [];
      else if (current && tag.name === "t") inText = true;
      else if (current && tag.name === "br") current.push(count("\n"));
      else if (current && tag.name === "tab") current.push(count("\t"));
    },
    close: (tag, depth) => {
      if (tag.uri === COMPAT_NS && tag.name === "AlternateContent") told.pop();
      else if (tag.uri === PRES_NS && shapes.at(-1)?.depth === depth) shapes.pop();
      else if (tag.uri === CHART_NS) {
        if (LABELS.has(tag.name)) inLabels -= 1;
        else if (tag.name === "v" && label) {
          const line = label.join("").trim();
          if (line) lines.push(line);
          label = null;
        }
      } else if (tag.uri === DRAWING_NS && tag.name === "t") inText = false;
      else if (tag.uri === DRAWING_NS && tag.name === "p" && current) {
        const line = current.join("").trim();
        if (line) lines.push(line);
        current = null;
      }
    },
    text: (value) => {
      if (inText && current) current.push(count(value));
      else if (label) label.push(count(value));
    },
  });
  return { words: tidy(lines.join("\n")), hidden, shown };
}

/** Reads a .pptx presentation locally. Refuses macros and zip bombs; never fetches external links. */
function readPptx(bytes: Uint8Array): Read {
  const { names, take } = deckParts(bytes, ".pptx");
  if (names.some((name) => /(?:^|\/)(?:vbaProject\.bin|vbaData\.xml)$/i.test(name) || (/\.bin$/i.test(name) && /vba/i.test(name)))) throw new ReadError(HAS_MACROS);
  const contentTypes = take("[Content_Types].xml");
  if (contentTypes && /vbaProject|macroEnabled/i.test(contentTypes.toString("utf8"))) throw new ReadError(HAS_MACROS);

  let slidePaths: string[] = [];
  const presXml = take("ppt/presentation.xml");
  const presRelsXml = take("ppt/_rels/presentation.xml.rels");
  if (presXml && presRelsXml) {
    const rels = parseRels(presRelsXml);
    walkXml(presXml, {
      open: (tag) => {
        if (tag.uri !== PRES_NS || tag.name !== "sldId") return;
        const rel = rels.get(tag.attr("id", REL_NS) ?? "");
        const resolved = rel ? resolveZipPath("ppt/", rel.target) : null;
        if (resolved) slidePaths.push(resolved);
      },
    });
  }
  if (!slidePaths.length) {
    slidePaths = names
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => Number(/\d+/.exec(a)![0]) - Number(/\d+/.exec(b)![0]));
  }
  if (!slidePaths.length) throw new ReadError("This presentation has no slides that Sosia could read.");
  if (slidePaths.length > MAX_SLIDES) throw new ReadError(TOO_BIG);

  const count = wordsLimit();
  const slides: Slide[] = [];
  for (const slidePath of slidePaths) {
    const slideXml = take(slidePath);
    // A slide that is named but not there keeps its number: the ones after it stay where they are.
    const slide: Slide = { body: "", notes: "" };
    slides.push(slide);
    if (!slideXml) continue;
    const read = drawingWords(slideXml, count);
    if (read.hidden) {
      slide.hidden = true;
      continue;
    }
    const body = [read.words];
    const slash = slidePath.lastIndexOf("/");
    const dir = slidePath.slice(0, slash + 1);
    const relsXml = take(`${dir}_rels/${slidePath.slice(slash + 1)}.rels`);
    for (const [id, rel] of relsXml ? parseRels(relsXml) : []) {
      const what = /\/(notesSlide|chart|diagramData)$/i.exec(rel.type)?.[1]?.toLowerCase();
      // A chart or diagram that only a hidden shape uses, or that was left behind, is not on the slide.
      if (what !== "notesslide" && !read.shown.has(id)) continue;
      const target = what ? resolveZipPath(dir, rel.target) : null;
      const xml = target ? take(target) : null;
      if (!xml) continue;
      if (what === "notesslide") slide.notes ||= drawingWords(xml, count).words;
      else body.push(drawingWords(xml, count).words);
    }
    slide.body = body.filter(Boolean).join("\n");
  }
  if (!slides.some((slide) => slide.body || slide.notes || slide.hidden)) return { kind: "pptx", text: "", pages: slides.length };
  return { kind: "pptx", text: slidesText(slides), pages: slides.length };
}

/** Refuses a part that starts a macro or a program. A click that only turns the page is no macro. */
function refuseOdfScripts(tag: DeckTag): void {
  if ((tag.uri === ODF_OFFICE_NS && tag.name === "script") || (tag.uri === ODF_SCRIPT_NS && tag.name === "event-listener")) throw new ReadError(HAS_MACROS);
  if (tag.uri === ODF_PRES_NS && tag.name === "event-listener" && /^(?:execute|verb|macro)$/i.test(tag.attr("action", ODF_PRES_NS) ?? "")) throw new ReadError(HAS_MACROS);
}

/** Reads an OpenDocument .odp presentation locally. Refuses macros and zip bombs; never fetches external links. */
function readOdp(bytes: Uint8Array): Read {
  const { names, take } = deckParts(bytes, ".odp");
  if (names.some((name) => /(?:^|\/)(?:Basic|Scripts)\//i.test(name))) throw new ReadError(HAS_MACROS);
  const xml = take("content.xml");
  if (!xml) throw new ReadError("This presentation could not be opened. It may be damaged, or not an .odp inside.");

  // A page is hidden by its own mark or by its style, and a style can take that from its parent, and last from the usual page style.
  interface PageStyle { hidden: boolean | null; parent: string | undefined }
  const styles = new Map<string, PageStyle>();
  const usual: PageStyle = { hidden: null, parent: undefined };
  /** The page style being read. Null inside any other. */
  let style: PageStyle | null = null;
  /** Layers that are not on the screen. */
  const hiddenLayers = new Set<string>();
  const offScreen = (display: string | undefined): boolean => display === "none" || display === "printer";
  const readStyle = (tag: DeckTag): void => {
    if (tag.uri === ODF_DRAW_NS && tag.name === "layer") {
      const name = tag.attr("name", ODF_DRAW_NS);
      if (name && offScreen(tag.attr("display", ODF_DRAW_NS))) hiddenLayers.add(name);
    }
    if (tag.uri !== ODF_STYLE_NS) return;
    if (tag.name === "style" || tag.name === "default-style") {
      style = null;
      if (tag.attr("family", ODF_STYLE_NS) !== "drawing-page") return;
      const name = tag.attr("name", ODF_STYLE_NS);
      style = tag.name === "default-style" ? usual : { hidden: null, parent: tag.attr("parent-style-name", ODF_STYLE_NS) };
      if (name && style !== usual) styles.set(name, style);
    } else if (tag.name === "drawing-page-properties" && style) {
      const visibility = tag.attr("visibility", ODF_PRES_NS);
      if (visibility) style.hidden = visibility === "hidden";
    }
  };
  const closeStyle = (tag: { uri: string; name: string }): void => {
    if (tag.uri === ODF_STYLE_NS && (tag.name === "style" || tag.name === "default-style")) style = null;
  };
  const hiddenByStyle = (name: string | undefined): boolean => {
    for (let at = name, steps = 0; at && steps < 32; steps += 1) {
      const found = styles.get(at);
      if (!found) break;
      if (found.hidden !== null) return found.hidden;
      at = found.parent;
    }
    return usual.hidden ?? false;
  };
  const stylesXml = take("styles.xml");
  if (stylesXml) walkXml(stylesXml, { every: refuseOdfScripts, open: readStyle, close: closeStyle });

  const count = wordsLimit();
  const slides: Array<{ body: string[]; notes: string[]; hidden: boolean }> = [];
  let slide: (typeof slides)[number] | null = null;
  let inPresentation = 0;
  let inNotes = 0;
  let inParagraph = 0;
  let paragraph: string[] = [];

  walkXml(xml, {
    every: refuseOdfScripts,
    open: (tag) => {
      readStyle(tag);
      if (tag.uri === ODF_OFFICE_NS && tag.name === "presentation") inPresentation += 1;
      if (!inPresentation) return;
      if (tag.uri === ODF_DRAW_NS && tag.name === "page") {
        const mark = tag.attr("visibility", ODF_PRES_NS);
        slide = { body: [], notes: [], hidden: mark ? mark === "hidden" : hiddenByStyle(tag.attr("style-name", ODF_DRAW_NS)) };
        slides.push(slide);
        if (slides.length > MAX_SLIDES) throw new ReadError(TOO_BIG);
        return;
      }
      if (!slide) return;
      if (slide.hidden) return "skip";
      // A shape on a layer that is off the screen, or off it by itself (LibreOffice writes that in a name space of its own).
      if (hiddenLayers.has(tag.attr("layer", ODF_DRAW_NS) ?? "") || (tag.uri === ODF_DRAW_NS && offScreen(tag.attr("display")))) return "skip";
      if (tag.uri === ODF_OFFICE_NS && tag.name === "annotation") return "skip";
      if (tag.uri === ODF_PRES_NS && tag.name === "notes") inNotes += 1;
      if (tag.uri !== ODF_TEXT_NS) return;
      if (tag.name === "tracked-changes" || tag.name === "deletion" || (tag.name === "hidden-text" && tag.attr("is-hidden", ODF_TEXT_NS) === "true")) return "skip";
      if (tag.name === "page-number") return "skip";
      if (tag.name === "p" || tag.name === "h") {
        if (inParagraph === 0) paragraph = [];
        inParagraph += 1;
      } else if (inParagraph > 0) {
        if (tag.name === "tab") paragraph.push(count("\t"));
        else if (tag.name === "line-break") paragraph.push(count("\n"));
        else if (tag.name === "s") {
          const blanks = tag.attr("c", ODF_TEXT_NS) ?? "1";
          if (!/^\d{1,5}$/.test(blanks) || Number(blanks) > 10000) unsafeDeck();
          paragraph.push(count(" ".repeat(Number(blanks))));
        }
      }
    },
    close: (tag) => {
      closeStyle(tag);
      if (tag.uri === ODF_TEXT_NS && (tag.name === "p" || tag.name === "h") && inParagraph > 0) {
        inParagraph -= 1;
        const line = inParagraph === 0 ? paragraph.join("").trim() : "";
        if (line && slide) (inNotes > 0 ? slide.notes : slide.body).push(line);
      } else if (tag.uri === ODF_PRES_NS && tag.name === "notes" && inNotes > 0) inNotes -= 1;
      else if (tag.uri === ODF_DRAW_NS && tag.name === "page") slide = null;
      else if (tag.uri === ODF_OFFICE_NS && tag.name === "presentation" && inPresentation > 0) inPresentation -= 1;
    },
    text: (value) => { if (inParagraph > 0) paragraph.push(count(value)); },
  });

  if (!slides.length) throw new ReadError("This presentation has no slides that Sosia could read.");
  const read = slides.map((one) => ({ body: tidy(one.body.join("\n")), notes: tidy(one.notes.join("\n")), hidden: one.hidden }));
  if (!read.some((one) => one.body || one.notes || one.hidden)) return { kind: "odp", text: "", pages: read.length };
  return { kind: "odp", text: slidesText(read), pages: read.length };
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
  const worker = new Worker(new URL(`./pdf-images${OWN_EXT}`, import.meta.url), {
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
