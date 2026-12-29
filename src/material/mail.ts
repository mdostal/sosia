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
  text: string;
}

type Headers = Map<string, string>;

function splitMessage(raw: string): { headers: Headers; body: string } {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const end = text.indexOf("\n\n");
  const head = end < 0 ? text : text.slice(0, end);
  const body = end < 0 ? "" : text.slice(end + 2);
  const headers: Headers = new Map();
  let last: string | null = null;
  for (const line of head.split("\n")) {
    if (/^[ \t]/.test(line) && last) {
      headers.set(last, `${headers.get(last)!} ${line.trim()}`);
      continue;
    }
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    last = line.slice(0, colon).trim().toLowerCase();
    if (!headers.has(last)) headers.set(last, line.slice(colon + 1).trim());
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
  const encoding = (headers.get("content-transfer-encoding") ?? "").toLowerCase();
  const charset = param(headers.get("content-type") ?? "", "charset") ?? "utf-8";
  if (encoding === "base64") return decodeBytes(Buffer.from(body.replace(/\s+/g, ""), "base64"), charset);
  if (encoding === "quoted-printable") return decodeBytes(quotedPrintable(body), charset);
  return body;
}

/** The first text/plain part, however deep in multipart/* it sits. Null when there is none. */
function plainText(headers: Headers, body: string, depth = 0): string | null {
  const type = (headers.get("content-type") ?? "text/plain").toLowerCase();
  if (/attachment/i.test(headers.get("content-disposition") ?? "")) return null;
  if (type.startsWith("multipart/") && depth < 5) {
    const boundary = param(headers.get("content-type") ?? "", "boundary");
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
  const angled = /^(.*?)<([^>]+)>\s*$/.exec(decoded);
  if (angled) {
    const name = angled[1]!.trim().replace(/^"(.*)"$/, "$1").trim();
    return { name: name || angled[2]!.trim(), address: angled[2]!.trim() };
  }
  const bare = /^(\S+@\S+)\s*(?:\((.*)\))?$/.exec(decoded);
  if (bare) return { name: bare[2]?.trim() || bare[1]!, address: bare[1]! };
  return { name: decoded, address: null };
}

/** Reads one .eml file. Throws a ReadError that says why when it is not mail. */
export function readMail(bytes: Uint8Array): Mail {
  const raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8");
  const { headers, body } = splitMessage(raw);
  const from = headers.get("from");
  if (!from) throw new ReadError("This is not a mail message: it has no sender.");
  const text = plainText(headers, body);
  if (text === null) throw new ReadError("This mail has no plain text to read.");
  const { name, address } = sender(from);
  const when = headers.get("date") ? new Date(headers.get("date")!) : null;
  const id = /<[^>]+>/.exec(headers.get("message-id") ?? "")?.[0] ?? null;
  const first = /<[^>]+>/.exec(headers.get("references") ?? "")?.[0] ?? /<[^>]+>/.exec(headers.get("in-reply-to") ?? "")?.[0] ?? id;
  return {
    fromName: name,
    fromAddress: address,
    date: when && !Number.isNaN(when.getTime()) ? when.toISOString() : null,
    subject: decodeHeader(headers.get("subject") ?? "").trim(),
    messageId: id,
    thread: first,
    text: text.replace(/\r\n?/g, "\n"),
  };
}
