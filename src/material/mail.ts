// One mail message as a file (.eml): who sent it, when, what about, and its
// plain text. Enough to take the owner's own sent mail as writing (so-09);
// not a mail client. Attachments and HTML-only parts are left alone.
import { ReadError } from "./read.ts";

export interface Mail {
  /** The sender's display name, or the address when there is none. */
  fromName: string;
  fromAddress: string | null;
  /** ISO, or null when the Date header is missing or unreadable. */
  date: string | null;
  subject: string;
  messageId: string | null;
  /** The first message of the thread, when the headers say which. */
  thread: string | null;
  /** Everybody under To and Cc, or null when the mail names nobody. Bcc is never read. */
  readers: string[] | null;
  text: string;
}

type Headers = Map<string, string[]>;

const header = (headers: Headers, name: string): string | undefined => headers.get(name)?.[0];

function splitMessage(raw: string): { headers: Headers; body: string } {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const end = text.indexOf("\n\n");
  const head = end < 0 ? text : text.slice(0, end);
  const body = end < 0 ? "" : text.slice(end + 2);
  const headers: Headers = new Map();
  let last: string[] | null = null;
  for (const line of head.split("\n")) {
    if (/^[ \t]/.test(line) && last) {
      last[last.length - 1] = `${last[last.length - 1]!} ${line.trim()}`;
      continue;
    }
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    const list = headers.get(name) ?? [];
    list.push(line.slice(colon + 1).trim());
    headers.set(name, list);
    last = list;
  }
  return { headers, body };
}

function decodeBytes(bytes: Buffer, charset: string): string {
  try {
    return new TextDecoder(charset.toLowerCase() === "latin1" ? "iso-8859-1" : charset).decode(bytes);
  } catch {
    return bytes.toString("utf8");
  }
}

function quotedPrintable(text: string, header = false): Buffer {
  const source = header ? text.replaceAll("_", " ") : text.replace(/=\n/g, "");
  const out: number[] = [];
  for (let i = 0; i < source.length; i += 1) {
    const hex = source[i] === "=" ? /^[0-9A-Fa-f]{2}/.exec(source.slice(i + 1, i + 3)) : null;
    if (hex) {
      out.push(parseInt(hex[0], 16));
      i += 2;
    } else out.push(...Buffer.from(source[i]!, "utf8"));
  }
  return Buffer.from(out);
}

/** `=?utf-8?Q?...?=` and `=?utf-8?B?...?=` words in a header. */
export function decodeHeader(value: string): string {
  return value
    .replace(/(\?=)\s+(=\?)/g, "$1$2")
    .replace(/=\?([^?]+)\?([QqBb])\?([^?]*)\?=/g, (_all, charset: string, how: string, words: string) =>
      decodeBytes(how.toUpperCase() === "B" ? Buffer.from(words, "base64") : quotedPrintable(words, true), charset),
    );
}

function param(value: string, name: string): string | null {
  const match = new RegExp(`(?:^|;)\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i").exec(value);
  return match ? (match[1] ?? match[2] ?? null) : null;
}

function decodeBody(body: string, headers: Headers): string {
  const encoding = (header(headers, "content-transfer-encoding") ?? "").toLowerCase();
  const charset = param(header(headers, "content-type") ?? "", "charset") ?? "utf-8";
  if (encoding === "base64") return decodeBytes(Buffer.from(body.replace(/\s+/g, ""), "base64"), charset);
  if (encoding === "quoted-printable") return decodeBytes(quotedPrintable(body), charset);
  return body;
}

/** The first text/plain part, however deep in multipart/* it sits. Null when there is none. */
function plainText(headers: Headers, body: string, depth = 0): string | null {
  const type = (header(headers, "content-type") ?? "text/plain").toLowerCase();
  if (/attachment/i.test(header(headers, "content-disposition") ?? "")) return null;
  if (type.startsWith("multipart/") && depth < 5) {
    const boundary = param(header(headers, "content-type") ?? "", "boundary");
    if (!boundary) return null;
    const parts = body.split(new RegExp(`^--${boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:--)?\\s*$`, "m")).slice(1);
    for (const part of parts) {
      const inner = splitMessage(part.replace(/^\n/, ""));
      const text = plainText(inner.headers, inner.body, depth + 1);
      if (text !== null) return text;
    }
    return null;
  }
  return type.startsWith("text/plain") ? decodeBody(body, headers) : null;
}

function sender(from: string): { name: string; address: string | null } {
  const decoded = decodeHeader(from).trim();
  if (decoded.endsWith(">")) {
    const end = decoded.length - 1;
    const start = decoded.indexOf("<", decoded.lastIndexOf(">", end - 1) + 1);
    if (start >= 0 && start + 1 < end) {
      const address = decoded.slice(start + 1, end).trim();
      const name = decoded.slice(0, start).trim().replace(/^"(.*)"$/, "$1").trim();
      return { name: name || address, address };
    }
  }
  const whitespace = decoded.search(/\s/);
  const address = whitespace < 0 ? decoded : decoded.slice(0, whitespace);
  const suffix = whitespace < 0 ? "" : decoded.slice(whitespace).trim();
  const at = address.indexOf("@", 1);
  if (at > 0 && at < address.length - 1 && (!suffix || (suffix.startsWith("(") && suffix.endsWith(")")))) {
    return { name: suffix.slice(1, -1).trim() || address, address };
  }
  return { name: decoded, address: null };
}

/** The entries of an address header, split before decoding, as a name may hold a comma. A group's label is dropped. */
function addresses(value: string): string[] {
  const out: string[] = [];
  let entry = "", quoted = false, depth = 0;
  for (let i = 0; i < value.length; i += 1) {
    const c = value[i]!;
    if (c === "\\") {
      entry += c + (value[++i] ?? "");
      continue;
    }
    if (c === '"') quoted = !quoted;
    else if (!quoted) {
      if (c === "<" || c === "(" || c === "[") depth += 1;
      else if (c === ">" || c === ")" || c === "]") depth = Math.max(0, depth - 1);
      else if (depth <= 0 && (c === "," || c === ";")) {
        out.push(entry);
        entry = "";
        continue;
      } else if (depth <= 0 && c === ":") {
        entry = "";
        continue;
      }
    }
    entry += c;
  }
  out.push(entry);
  return out.filter((one) => one.trim());
}

/** Who a mail was written to, each as "Name <address>", or as the one of the two it gives. */
function readersOf(headers: Headers): string[] | null {
  const readers = [...(headers.get("to") ?? []), ...(headers.get("cc") ?? [])]
    .flatMap(addresses)
    .map((entry) => {
      const { name, address } = sender(entry);
      return address && name !== address ? `${name} <${address}>` : name;
    })
    .filter(Boolean);
  return readers.length ? [...new Set(readers)] : null;
}

/** First nonempty angle-delimited ID, including malformed nested starts as before. */
function messageId(value: string): string | null {
  let at = 0;
  for (;;) {
    const start = value.indexOf("<", at);
    if (start < 0) return null;
    const end = value.indexOf(">", start + 1);
    if (end < 0) return null;
    if (end > start + 1) return value.slice(start, end + 1);
    at = end + 1;
  }
}

/** Reads one .eml file. Throws a ReadError that says why when it is not mail. */
export function readMail(bytes: Uint8Array): Mail {
  const raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8");
  const { headers, body } = splitMessage(raw);
  const from = header(headers, "from");
  if (!from) throw new ReadError("This is not a mail message: it has no sender.");
  const text = plainText(headers, body);
  if (text === null) throw new ReadError("This mail has no plain text to read.");
  const { name, address } = sender(from);
  const when = header(headers, "date") ? new Date(header(headers, "date")!) : null;
  const id = messageId(header(headers, "message-id") ?? "");
  const first = messageId(header(headers, "references") ?? "") ?? messageId(header(headers, "in-reply-to") ?? "") ?? id;
  return {
    fromName: name,
    fromAddress: address,
    date: when && !Number.isNaN(when.getTime()) ? when.toISOString() : null,
    subject: decodeHeader(header(headers, "subject") ?? "").trim(),
    messageId: id,
    thread: first,
    readers: readersOf(headers),
    text: text.replace(/\r\n?/g, "\n"),
  };
}
