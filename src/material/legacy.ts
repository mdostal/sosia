// Bounded local readers. These inspect bytes only: no programs, macros, or URLs.
import { Parser } from "htmlparser2";
import { SaxesParser } from "saxes";

import { feedHtml, runSteps, type Steps } from "./steps.ts";

export const MAX_TEXT = 8 * 1024 * 1024;
const MAX_DEPTH = 64;
function bad(): never { throw new Error("Damaged or unsupported document"); }
function collector() {
  const parts: string[] = [];
  let length = 0, chunk = "";
  return { add(text: string) { length += text.length; if (length > MAX_TEXT) bad(); chunk += text; if (chunk.length >= 4096) { parts.push(chunk); chunk = ""; } }, text: () => parts.join("") + chunk };
}

/** OpenDocument text, by namespace; external entities and DTDs are refused. */
export function odtText(xml: Buffer, headersOnly = false): string {
  const result = collector();
  let out = result;
  const seen = new Set<string>();
  const parser = new SaxesParser({ xmlns: true });
  const office = "urn:oasis:names:tc:opendocument:xmlns:office:1.0";
  const text = "urn:oasis:names:tc:opendocument:xmlns:text:1.0";
  const style = "urn:oasis:names:tc:opendocument:xmlns:style:1.0";
  const stories = new Set(["header", "header-left", "header-first", "footer", "footer-left", "footer-first"]);
  let depth = 0, body = 0, paragraphs = 0, skippedDepth = 0, masterStyles = 0;
  const isStory = (uri: string, element: string) => headersOnly
    ? masterStyles > 0 && uri === style && stories.has(element)
    : uri === office && element === "text";
  parser.on("doctype", bad);
  parser.on("error", bad);
  parser.on("opentag", (tag) => {
    const { local: element } = tag;
    if (++depth > MAX_DEPTH) bad();
    if (skippedDepth) return;
    const attribute = (uri: string, local: string) => Object.values(tag.attributes).find(({ uri: namespace, local: name }) => namespace === uri && name === local)?.value;
    if ((tag.uri === text && (element === "tracked-changes" || element === "deletion" || (element === "hidden-text" && attribute(text, "is-hidden") === "true")))
      || (tag.uri === office && element === "annotation")
      || (tag.uri === style && stories.has(element) && attribute(style, "display") === "false")) { skippedDepth = depth; return; }
    if (tag.uri === office && element === "master-styles") masterStyles++;
    if (isStory(tag.uri, element)) { body++; if (headersOnly) out = collector(); }
    if (!body || tag.uri !== text) return;
    if (element === "p" || element === "h") paragraphs++;
    if (!paragraphs) return;
    if (element === "tab") out.add("\t");
    if (element === "line-break") out.add("\n");
    if (element === "s") {
      const count = Object.values(tag.attributes).find((a) => a.uri === text && a["local"] === "c")?.value ?? "1";
      if (!/^\d{1,5}$/.test(count) || Number(count) > 10000) bad();
      out.add(" ".repeat(Number(count)));
    }
  });
  parser.on("closetag", (tag) => {
    const { local: element } = tag;
    if (skippedDepth) { if (depth === skippedDepth) skippedDepth = 0; depth--; return; }
    if (body && tag.uri === text && (element === "p" || element === "h")) { out.add("\n"); paragraphs--; }
    if (isStory(tag.uri, element)) {
      body--;
      if (headersOnly) {
        const value = out.text(), key = value.trim();
        if (key && !seen.has(key)) { seen.add(key); result.add(value); }
        out = result;
      }
    }
    if (tag.uri === office && element === "master-styles") masterStyles--;
    depth--;
  });
  parser.on("text", (value) => { if (!skippedDepth && body && paragraphs) out.add(value); });
  parser.on("cdata", (value) => { if (!skippedDepth && body && paragraphs) out.add(value); });
  parser.write(new TextDecoder("utf-8", { fatal: true }).decode(xml)).close();
  return result.text();
}

/** Honor a saved page's declared encoding; undeclared older pages may use Windows-1252. */
export function* htmlDecodeSteps(bytes: Uint8Array): Steps<string> {
  const decode = (encoding: string) => new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decode("utf-16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode("utf-16be");
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return decode("utf-8");
  let utf8: string | undefined;
  try { utf8 = decode("utf-8"); } catch { /* Saved legacy pages may not be UTF-8. */ }
  if (utf8 !== undefined && /[^\x00-\x7f]/.test(utf8)) return utf8;
  let charset: string | undefined, depth = 0;
  const parser = new Parser({
    onopentag(name, attributes) {
      if (++depth > MAX_DEPTH) bad();
      if (name !== "meta") return;
      charset = attributes["charset"]?.trim();
      if (!charset && attributes["http-equiv"]?.trim().toLowerCase() === "content-type") {
        for (const parameter of (attributes["content"] ?? "").split(";")) {
          const equal = parameter.indexOf("=");
          if (equal < 0 || parameter.slice(0, equal).trim().toLowerCase() !== "charset") continue;
          let value = parameter.slice(equal + 1).trim();
          if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
          if (value) { charset = value; break; }
        }
      }
      if (charset) parser.pause();
    },
    onclosetag() { depth--; },
  });
  yield* feedHtml(parser, Buffer.from(bytes).toString("latin1"), () => charset !== undefined && charset !== "");
  if (charset) {
    const decoder = new TextDecoder(charset, { fatal: true });
    // HTML declarations cannot select UTF-16 without its byte-order mark.
    return decoder.encoding.startsWith("utf-16") ? decode("utf-8") : decoder.decode(bytes);
  }
  return utf8 ?? decode("windows-1252");
}

/** Trim line boundaries without retrying a suffix regex at each input character. */
export function trimNewlines(value: string): string {
  let start = 0, end = value.length;
  while (start < end && value[start] === "\n") start++;
  while (end > start && value[end - 1] === "\n") end--;
  return value.slice(start, end);
}

function stripCssComments(value: string): string {
  const parts: string[] = [];
  let at = 0;
  for (;;) {
    const start = value.indexOf("/*", at);
    if (start < 0) { parts.push(value.slice(at)); break; }
    parts.push(value.slice(at, start));
    const end = value.indexOf("*/", start + 2);
    if (end < 0) break;
    at = end + 2;
  }
  return parts.join("");
}

/** HTML is parsed as data. Resource attributes and executable content are ignored. */
export function htmlText(bytes: Uint8Array): string {
  return runSteps(htmlTextSteps(bytes));
}

/** The same, with stops: for pages from the internet. */
export function* htmlTextSteps(bytes: Uint8Array): Steps<string> {
  const out = collector();
  const hidden = new Set(["head", "title", "textarea", "datalist", "script", "style", "template", "iframe", "object", "noscript", "svg", "canvas"]);
  const block = new Set(["p", "div", "section", "article", "header", "footer", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "td", "th", "table", "blockquote", "pre", "dl", "dt", "dd", "main", "aside", "nav", "details", "summary", "figure", "figcaption", "caption", "address", "hr"]);
  const stack: Array<{ skip: boolean; pre: boolean }> = [];
  let skip = false, pre = false, last = "\n";
  const add = (value: string) => { if (value) { out.add(value); last = value.slice(-1); } };
  const boundary = () => { if (last !== "\n") add("\n"); };
  const parser = new Parser({
    onopentag(name, attributes) {
      if (stack.length >= MAX_DEPTH) bad();
      stack.push({ skip, pre });
      const css = stripCssComments(attributes["style"] ?? "");
      skip = skip || hidden.has(name) || "hidden" in attributes || attributes["aria-hidden"]?.trim().toLowerCase() === "true"
        || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\s*(?:!\s*important\s*)?(?:;|$)/i.test(css);
      if (!skip && (block.has(name) || name === "br")) boundary();
      pre = pre || name === "pre";
    },
    ontext(value) {
      if (skip) return;
      if (pre) add(value);
      else { const text = value.replace(/\s+/g, " "); add(last === "\n" ? text.trimStart() : text); }
    },
    onclosetag(name) {
      if (!skip && block.has(name)) boundary();
      const parent = stack.pop(); skip = parent?.skip ?? false; pre = parent?.pre ?? false;
    },
  }, { decodeEntities: true });
  yield* feedHtml(parser, yield* htmlDecodeSteps(bytes));
  return trimNewlines(out.text());
}

/** RTF groups carry their own encoding, Unicode fallback and destination state. */
export function rtfText(bytes: Uint8Array): string {
  const input = Buffer.from(bytes).toString("latin1");
  if (!/^\{\\rtf(?:1)?\b/.test(input)) bad();
  const out = collector();
  const ignored = new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "objdata", "filetbl", "listtable", "listoverridetable", "datastore", "xmlopen", "xmlattrname", "xmlattrvalue", "fldinst", "generator", "revtbl"]);
  const stories = new Set(["header", "headerl", "headerr", "headerf", "footer", "footerl", "footerr", "footerf"]);
  type State = { skip: boolean; hidden: boolean; deleted: boolean; uc: number; fallback: number; encoding: string; story: ReturnType<typeof collector> | null };
  let state: State = { skip: false, hidden: false, deleted: false, uc: 1, fallback: 0, encoding: "windows-1252", story: null };
  const stack: State[] = [];
  let pending: number[] = [];
  const seen = new Set<string>();
  const decoders = new Map<string, InstanceType<typeof TextDecoder>>();
  const add = (value: string) => (state.story ?? out).add(value);
  const visible = () => !state.skip && !state.hidden && !state.deleted;
  const flush = () => {
    if (!pending.length) return;
    let decoder = decoders.get(state.encoding);
    if (!decoder) { decoder = new TextDecoder(state.encoding, { fatal: true }); decoders.set(state.encoding, decoder); }
    add(decoder.decode(Uint8Array.from(pending))); pending = [];
  };
  const byte = (value: number) => {
    if (state.skip) return;
    if (state.fallback) { state.fallback--; return; }
    if (!visible()) return;
    if (pending.length >= MAX_TEXT) bad(); pending.push(value);
  };
  const emit = (value: string, replacement = false) => {
    flush(); if (state.skip) return;
    if (replacement && state.fallback) { state.fallback--; return; }
    if (visible()) add(value);
  };
  const boundary = (value: string) => { state.fallback = 0; emit(value); };
  let ended = false;
  for (let i = 0; i < input.length;) {
    const c = input[i++]!;
    if (ended) { if (!/[\s\0]/.test(c)) bad(); continue; }
    if (c === "{") { flush(); state.fallback = 0; if (stack.length >= MAX_DEPTH) bad(); stack.push(state); state = { ...state }; continue; }
    if (c === "}") {
      flush(); if (!stack.length) bad();
      const parent = stack.pop()!;
      if (state.story && state.story !== parent.story) {
        const value = state.story.text(), key = value.trim();
        if (key && !seen.has(key)) { seen.add(key); (parent.story ?? out).add("\n" + value + "\n"); }
      }
      state = parent; if (!stack.length) ended = true; continue;
    }
    if (!stack.length) bad();
    if (c === "\r" || c === "\n") continue;
    if (c !== "\\") { byte(c.charCodeAt(0)); continue; }
    const next = input[i++]!;
    if (next === "\\" || next === "{" || next === "}") { byte(next.charCodeAt(0)); continue; }
    if (next === "'") {
      const hex = input.slice(i, i + 2); if (!/^[0-9a-f]{2}$/i.test(hex)) bad(); i += 2;
      byte(parseInt(hex, 16)); continue;
    }
    flush();
    if (next === "*") { state.skip = true; continue; }
    if (!/[a-z]/i.test(next ?? "")) {
      if (next === "\r" || next === "\n") { if (next === "\r" && input[i] === "\n") i++; boundary("\n"); }
      else if (next === "~") emit(" ", true); else if (next === "_") emit("‑", true);
      continue;
    }
    const start = i - 1;
    while (i < input.length && /[a-z]/i.test(input[i]!)) i++;
    const word = input.slice(start, i);
    const numberStart = i;
    if (input[i] === "-") i++;
    while (i < input.length && /\d/.test(input[i]!)) i++;
    const raw = input.slice(numberStart, i), number = raw ? Number(raw) : undefined;
    if (raw && !Number.isSafeInteger(number)) bad();
    if (input[i] === " ") i++;
    if (word === "bin") { if (number === undefined || number < 0 || i + number > input.length) bad(); i += number; if (state.fallback) state.fallback--; continue; }
    if (state.skip) continue;
    if (ignored.has(word)) { state.skip = true; continue; }
    if (word === "v") { state.hidden = number !== 0; continue; }
    if (word === "deleted") { state.deleted = number !== 0; continue; }
    if (word === "plain") { state.hidden = state.deleted = false; continue; }
    if (stories.has(word)) state.story = collector();
    if (word === "uc") { if (number === undefined || number < 0 || number > 16) bad(); state.uc = number; }
    else if (word === "u") {
      if (number === undefined || number < -32768 || number > 65535) bad();
      if (visible()) { add(String.fromCharCode(number & 0xffff)); state.fallback = state.uc; }
    } else if (["par", "line", "page", "sect", "row", "nestrow"].includes(word)) boundary("\n");
    else if (["tab", "cell", "nestcell"].includes(word)) boundary("\t");
    else if (word === "emspace" || word === "enspace") emit(" ");
    else if (word === "bullet") emit("• ");
    else if (word === "emdash") emit("—");
    else if (word === "endash") emit("–");
    else if (word === "lquote") emit("‘");
    else if (word === "rquote") emit("’");
    else if (word === "ldblquote") emit("“");
    else if (word === "rdblquote") emit("”");
    else if (word === "ansi") state.encoding = "windows-1252";
    else if (word === "mac") state.encoding = "macintosh";
    else if (word === "pc" || word === "pca") bad();
    else if (word === "ansicpg") {
      const encodings: Record<number, string> = { 0: "windows-1252", 65001: "utf-8", 10000: "macintosh", 932: "shift_jis", 936: "gbk", 949: "euc-kr", 950: "big5", 874: "windows-874" };
      const encoding = number !== undefined && (number >= 1250 && number <= 1258 ? `windows-${number}` : encodings[number]);
      if (!encoding) bad(); state.encoding = encoding;
    }
  }
  if (!ended || stack.length) bad();
  return out.text();
}

/** MS-CFB sectors are walked iteratively, with bounds and a cycle check before every read. */
function compound(bytes: Uint8Array): Map<string, Buffer> {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length < 512 || b.subarray(0, 8).toString("hex") !== "d0cf11e0a1b11ae1") bad();
  const version = b.readUInt16LE(26), shift = b.readUInt16LE(30);
  if (b.readUInt16LE(28) !== 0xfffe || !((version === 3 && shift === 9) || (version === 4 && shift === 12)) || b.readUInt16LE(32) !== 6 || b.readUInt32LE(56) !== 4096) bad();
  const size = 2 ** shift, count = b.length / size - 1;
  if (!Number.isInteger(count) || count < 1) bad();
  const end = 0xfffffffe, free = 0xffffffff;
  const sector = (id: number): Buffer => { if (id >= count) bad(); return b.subarray((id + 1) * size, (id + 2) * size); };
  const fatIds: number[] = [];
  const expectedFat = b.readUInt32LE(44);
  if (expectedFat > Math.ceil(count / (size / 4))) bad();
  const fatId = (id: number) => { if (id !== free) { if (fatIds.length >= expectedFat) bad(); fatIds.push(id); } };
  for (let at = 76; at < 512; at += 4) { const id = b.readUInt32LE(at); fatId(id); }
  let difat = b.readUInt32LE(68);
  const difatCount = b.readUInt32LE(72), visited = new Set<number>();
  if (difatCount > count) bad();
  for (let i = 0; i < difatCount; i++) {
    if (visited.has(difat)) bad(); visited.add(difat);
    const s = sector(difat);
    for (let at = 0; at < size - 4; at += 4) { const id = s.readUInt32LE(at); fatId(id); }
    difat = s.readUInt32LE(size - 4);
  }
  if (difatCount && difat !== end || fatIds.length !== b.readUInt32LE(44) || fatIds.length > Math.ceil(count / (size / 4)) || new Set(fatIds).size !== fatIds.length) bad();
  const fat = Buffer.concat(fatIds.map(sector));
  const chain = (start: number, table: Buffer, unit: number, read: (id: number) => Buffer, limit: number, wanted?: number): Buffer => {
    if (wanted !== undefined && (wanted > MAX_TEXT || !Number.isSafeInteger(wanted))) bad();
    const chunks: Buffer[] = [], seen = new Set<number>();
    let id = start;
    while (id !== end) {
      if (id >= limit || id * 4 + 4 > table.length || seen.has(id) || (seen.size + 1) * unit > MAX_TEXT) bad();
      seen.add(id); chunks.push(read(id)); id = table.readUInt32LE(id * 4);
      if (wanted !== undefined && chunks.length > Math.ceil(wanted / unit)) bad();
    }
    if (wanted !== undefined && chunks.length !== Math.ceil(wanted / unit)) bad();
    return Buffer.concat(chunks).subarray(0, wanted);
  };
  const directory = chain(b.readUInt32LE(48), fat, size, sector, count);
  const entries = directory.length / 128;
  if (!entries || directory[66] !== 5) bad();
  const streamSize = (at: number) => { const n = version === 3 ? BigInt(directory.readUInt32LE(at + 120)) : directory.readBigUInt64LE(at + 120); if (n > BigInt(MAX_TEXT)) bad(); return Number(n); };
  const rootSize = streamSize(0);
  const mini = rootSize ? chain(directory.readUInt32LE(116), fat, size, sector, count, rootSize) : Buffer.alloc(0);
  const miniCount = b.readUInt32LE(64);
  if (miniCount > count || miniCount * size > MAX_TEXT) bad();
  const miniFat = miniCount ? chain(b.readUInt32LE(60), fat, size, sector, count, miniCount * size) : Buffer.alloc(0);
  const result = new Map<string, Buffer>();
  const pending: Array<[number, number]> = [[directory.readUInt32LE(76), 0]];
  const seen = new Set<number>();
  while (pending.length) {
    const [id, depth] = pending.pop()!;
    if (id === free) continue;
    if (id >= entries || seen.has(id) || depth > MAX_DEPTH) bad(); seen.add(id);
    const at = id * 128, type = directory[at + 66]!;
    const length = directory.readUInt16LE(at + 64);
    if (length < 2 || length > 64 || length % 2 || directory.readUInt16LE(at + length - 2) !== 0) bad();
    const name = directory.subarray(at, at + length - 2).toString("utf16le");
    pending.push([directory.readUInt32LE(at + 68), depth], [directory.readUInt32LE(at + 72), depth]);
    if (type === 1) { pending.push([directory.readUInt32LE(at + 76), depth + 1]); continue; }
    if (type !== 2) bad();
    if (depth || !["WordDocument", "0Table", "1Table"].includes(name)) continue;
    if (result.has(name)) bad();
    const lengthBytes = streamSize(at), start = directory.readUInt32LE(at + 116);
    const data = lengthBytes < 4096
      ? chain(start, miniFat, 64, (n) => { if ((n + 1) * 64 > mini.length) bad(); return mini.subarray(n * 64, (n + 1) * 64); }, Math.floor(mini.length / 64), lengthBytes)
      : chain(start, fat, size, sector, count, lengthBytes);
    result.set(name, data);
  }
  return result;
}

/** Word 97–2007 body, headers and textboxes from the piece table, without field instructions. */
export function docText(bytes: Uint8Array): string {
  const streams = compound(bytes), word = streams.get("WordDocument");
  if (!word || word.length < 426 || word.readUInt16LE(0) !== 0xa5ec || ![0xc1, 0xd9, 0x101, 0x10c, 0x112].includes(word.readUInt16LE(2))) bad();
  const flags = word.readUInt16LE(10);
  if (flags & 0x8100) bad(); // encrypted or obfuscated: never attempt to unlock it
  const table = streams.get(flags & 0x200 ? "1Table" : "0Table");
  // MS-DOC 2.3: stories are contiguous, with comments/notes between visible stories.
  let ccp = 0;
  const ranges: Array<{ from: number; to: number; text: ReturnType<typeof collector> }> = [];
  for (const offset of [76, 80, 84, 92, 96, 100, 104]) {
    const count = word.readUInt32LE(offset), from = ccp;
    ccp += count; if (ccp > MAX_TEXT) bad();
    if ([76, 84, 100, 104].includes(offset) && count) ranges.push({ from, to: ccp, text: collector() });
  }
  if (!table || ccp > MAX_TEXT || word.readUInt16LE(32) !== 14 || word.readUInt16LE(62) !== 22 || word.readUInt16LE(152) < 34) bad();
  const fc = word.readUInt32LE(418), length = word.readUInt32LE(422);
  if (fc + length > table.length || length < 5) bad();
  let at = fc;
  while (table[at] === 1) { if (at + 3 > fc + length) bad(); at += 3 + table.readUInt16LE(at + 1); }
  if (table[at] !== 2 || at + 5 > fc + length) bad();
  const plcLength = table.readUInt32LE(at + 1); at += 5;
  if (plcLength < 4 || (plcLength - 4) % 12 || at + plcLength !== fc + length) bad();
  const pieces = (plcLength - 4) / 12;
  if (table.readUInt32LE(at) !== 0 || table.readUInt32LE(at + pieces * 4) < ccp) bad();
  const decode = new TextDecoder("windows-1252");
  for (let i = 0; i < pieces; i++) {
    const from = table.readUInt32LE(at + i * 4), to = table.readUInt32LE(at + (i + 1) * 4);
    if (to < from) bad();
    const encoded = table.readUInt32LE(at + (pieces + 1) * 4 + i * 8 + 2);
    if (encoded & 0x80000000) bad();
    const compressed = Boolean(encoded & 0x40000000), offset = (encoded & 0x3fffffff) / (compressed ? 2 : 1);
    if (!Number.isInteger(offset) || offset + (to - from) * (compressed ? 1 : 2) > word.length) bad();
    for (const range of ranges) {
      const start = Math.max(from, range.from), end = Math.min(to, range.to);
      if (start >= end) continue;
      const width = compressed ? 1 : 2;
      const data = word.subarray(offset + (start - from) * width, offset + (end - from) * width);
      range.text.add(compressed ? decode.decode(data) : data.toString("utf16le"));
    }
  }
  const out = collector();
  for (const [index, range] of ranges.entries()) {
    const fields: boolean[] = [];
    if (index && !ranges[index - 1]!.text.text().endsWith("\r")) out.add("\n");
    for (const char of range.text.text()) {
      if (char === "\x13") { if (fields.length >= MAX_DEPTH) bad(); fields.push(false); }
      else if (char === "\x14") { if (!fields.length) bad(); fields[fields.length - 1] = true; }
      else if (char === "\x15") { if (!fields.length) bad(); fields.pop(); }
      else if (fields.every(Boolean)) {
        if (char === "\r" || char === "\x0b" || char === "\x07" || char === "\x0c" || char === "\x0e") out.add("\n");
        else if (char === "\x1e") out.add("‑");
        else if (char === "\t" || char >= " ") out.add(char);
      }
    }
    if (fields.length) bad();
  }
  return out.text();
}
