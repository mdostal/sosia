// Bounded local readers. These inspect bytes only: no programs, macros, or URLs.
import { Parser } from "htmlparser2";
import { SaxesParser } from "saxes";

export const MAX_TEXT = 8 * 1024 * 1024;
const MAX_DEPTH = 64;
function bad(): never { throw new Error("Damaged or unsupported document"); }
function collector() {
  const parts: string[] = [];
  let length = 0, chunk = "";
  return { add(text: string) { length += text.length; if (length > MAX_TEXT) bad(); chunk += text; if (chunk.length >= 4096) { parts.push(chunk); chunk = ""; } }, text: () => parts.join("") + chunk };
}

/** OpenDocument text, by namespace; external entities and DTDs are refused. */
export function odtText(xml: Buffer): string {
  const out = collector();
  const parser = new SaxesParser({ xmlns: true });
  const office = "urn:oasis:names:tc:opendocument:xmlns:office:1.0";
  const text = "urn:oasis:names:tc:opendocument:xmlns:text:1.0";
  let depth = 0, body = 0, paragraphs = 0, skippedDepth = 0;
  parser.on("doctype", bad);
  parser.on("error", bad);
  parser.on("opentag", (tag) => {
    const { local: element } = tag;
    if (++depth > MAX_DEPTH) bad();
    if (skippedDepth) return;
    if ((tag.uri === text && (element === "tracked-changes" || element === "deletion")) || (tag.uri === office && element === "annotation")) { skippedDepth = depth; return; }
    if (tag.uri === office && element === "text") body++;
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
    if (tag.uri === office && element === "text") body--;
    depth--;
  });
  parser.on("text", (value) => { if (!skippedDepth && body && paragraphs) out.add(value); });
  parser.on("cdata", (value) => { if (!skippedDepth && body && paragraphs) out.add(value); });
  parser.write(new TextDecoder("utf-8", { fatal: true }).decode(xml)).close();
  return out.text();
}

/** HTML is parsed as data. Resource attributes and executable content are ignored. */
export function htmlText(bytes: Uint8Array): string {
  const out = collector();
  const hidden = new Set(["head", "script", "style", "template", "iframe", "object", "noscript", "svg", "canvas"]);
  const block = new Set(["p", "div", "section", "article", "header", "footer", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "td", "th", "table", "blockquote", "pre"]);
  const stack: boolean[] = [];
  let skip = false;
  const parser = new Parser({
    onopentag(name, attributes) {
      if (stack.length >= MAX_DEPTH) bad();
      stack.push(skip);
      skip = skip || hidden.has(name) || "hidden" in attributes || attributes["aria-hidden"] === "true";
      if (!skip && (block.has(name) || name === "br")) out.add("\n");
    },
    ontext(value) { if (!skip) out.add(value.replace(/\s+/g, " ")); },
    onclosetag(name) {
      if (!skip && block.has(name)) out.add("\n");
      skip = stack.pop() ?? false;
    },
  }, { decodeEntities: true });
  parser.end(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  return out.text().split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
}

/** RTF groups carry their own Unicode fallback and ignored-destination state. */
export function rtfText(bytes: Uint8Array): string {
  const input = Buffer.from(bytes).toString("latin1");
  if (!/^\{\\rtf1\b/.test(input)) bad();
  const out = collector();
  const ignored = new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "objdata", "header", "headerl", "headerr", "footer", "footerl", "footerr", "filetbl", "listtable", "listoverridetable", "datastore", "xmlopen", "xmlattrname", "xmlattrvalue", "fldinst", "generator"]);
  type State = { skip: boolean; uc: number };
  let state: State = { skip: false, uc: 1 }, fallback = 0;
  const stack: State[] = [];
  const decode = new TextDecoder("windows-1252");
  const emit = (value: string) => { if (fallback) { fallback--; return; } if (!state.skip) out.add(value); };
  let ended = false;
  for (let i = 0; i < input.length;) {
    const c = input[i++]!;
    if (ended) { if (!/\s/.test(c)) bad(); continue; }
    if (c === "{") { if (stack.length >= MAX_DEPTH) bad(); stack.push(state); state = { ...state }; continue; }
    if (c === "}") { if (!stack.length) bad(); state = stack.pop()!; if (!stack.length) ended = true; continue; }
    if (!stack.length) bad();
    if (c === "\r" || c === "\n") continue;
    if (c !== "\\") { emit(decode.decode(Uint8Array.of(c.charCodeAt(0)))); continue; }
    const next = input[i++]!;
    if (next === "\\" || next === "{" || next === "}") { emit(next); continue; }
    if (next === "*") { state.skip = true; continue; }
    if (next === "'") {
      const hex = input.slice(i, i + 2); if (!/^[0-9a-f]{2}$/i.test(hex)) bad(); i += 2;
      emit(decode.decode(Uint8Array.of(parseInt(hex, 16)))); continue;
    }
    if (!/[a-z]/i.test(next ?? "")) { if (next === "~") emit(" "); else if (next === "_") emit("-"); continue; }
    const start = i - 1;
    while (/[a-z]/i.test(input[i] ?? "") && i < input.length) i++;
    const word = input.slice(start, i);
    const numberStart = i;
    if (input[i] === "-") i++;
    while (i < input.length && /\d/.test(input[i]!)) i++;
    const raw = input.slice(numberStart, i);
    const number = raw ? Number(raw) : undefined;
    if (raw && !Number.isSafeInteger(number)) bad();
    if (input[i] === " ") i++;
    if (ignored.has(word)) state.skip = true;
    if (word === "bin") { if (number === undefined || number < 0 || i + number > input.length) bad(); i += number; continue; }
    if (word === "uc") { if (number === undefined || number < 0 || number > 16) bad(); state.uc = number; }
    else if (word === "u") {
      if (number === undefined || number < -32768 || number > 65535) bad();
      if (!state.skip) out.add(String.fromCharCode(number & 0xffff)); fallback = state.uc;
    } else if (word === "par" || word === "line") emit("\n");
    else if (word === "tab") emit("\t");
    else if (word === "emdash") emit("—");
    else if (word === "endash") emit("–");
    else if (word === "lquote" || word === "rquote") emit("’");
    else if (word === "ldblquote" || word === "rdblquote") emit('"');
    else if (word === "ansicpg" && number !== 1252) bad();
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
  const streamSize = (at: number) => { const n = directory.readBigUInt64LE(at + 120); if (n > BigInt(MAX_TEXT)) bad(); return Number(n); };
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

/** Word 97–2007 main-story text from the piece table, never deleted bytes or field instructions. */
export function docText(bytes: Uint8Array): string {
  const streams = compound(bytes), word = streams.get("WordDocument");
  if (!word || word.length < 426 || word.readUInt16LE(0) !== 0xa5ec || ![0xc1, 0xd9, 0x101, 0x10c, 0x112].includes(word.readUInt16LE(2))) bad();
  const flags = word.readUInt16LE(10);
  if (flags & 0x8100) bad(); // encrypted or obfuscated: never attempt to unlock it
  const table = streams.get(flags & 0x200 ? "1Table" : "0Table");
  const ccp = word.readUInt32LE(76);
  if (!table || ccp > MAX_TEXT || word.readUInt16LE(32) !== 14 || word.readUInt16LE(62) !== 22 || word.readUInt16LE(152) < 34) bad();
  const fc = word.readUInt32LE(418), length = word.readUInt32LE(422);
  if (fc + length > table.length || length < 5) bad();
  let at = fc;
  while (table[at] === 1) { if (at + 3 > fc + length) bad(); at += 3 + table.readUInt16LE(at + 1); }
  if (table[at] !== 2 || at + 5 > fc + length) bad();
  const plcLength = table.readUInt32LE(at + 1); at += 5;
  if (plcLength < 4 || (plcLength - 4) % 12 || at + plcLength !== fc + length) bad();
  const pieces = (plcLength - 4) / 12, text = collector();
  if (table.readUInt32LE(at) !== 0 || table.readUInt32LE(at + pieces * 4) < ccp) bad();
  const decode = new TextDecoder("windows-1252");
  for (let i = 0; i < pieces; i++) {
    const from = table.readUInt32LE(at + i * 4), to = table.readUInt32LE(at + (i + 1) * 4);
    if (to < from) bad();
    const encoded = table.readUInt32LE(at + (pieces + 1) * 4 + i * 8 + 2);
    if (encoded & 0x80000000) bad();
    const compressed = Boolean(encoded & 0x40000000), offset = (encoded & 0x3fffffff) / (compressed ? 2 : 1);
    if (!Number.isInteger(offset) || offset + (to - from) * (compressed ? 1 : 2) > word.length) bad();
    if (from >= ccp) continue;
    const data = word.subarray(offset, offset + (Math.min(to, ccp) - from) * (compressed ? 1 : 2));
    text.add(compressed ? decode.decode(data) : data.toString("utf16le"));
  }
  const out = collector(), fields: boolean[] = [];
  for (const char of text.text()) {
    if (char === "\x13") { if (fields.length >= MAX_DEPTH) bad(); fields.push(false); }
    else if (char === "\x14") { if (!fields.length) bad(); fields[fields.length - 1] = true; }
    else if (char === "\x15") { if (!fields.length) bad(); fields.pop(); }
    else if (fields.every(Boolean)) {
      if (char === "\r" || char === "\x0b" || char === "\x07") out.add("\n");
      else if (char === "\t" || char >= " ") out.add(char);
    }
  }
  if (fields.length) bad();
  return out.text();
}
