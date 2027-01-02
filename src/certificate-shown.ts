// Which details of a certificate may be shown while one of its papers is held (rt-104): its giver, number and dates.
// One rule for every reader: a detail is shown only when somebody who may speak says it OF THIS CERTIFICATE. That is
// what a shown source was read to say of it, a passage that is an entry of this certificate and of nothing else, or the
// owner, for what stood on the screen or what they typed when they said yes. When that cannot be told, it is not shown.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { certificateNameKey } from "./certificates.ts";
import { type EvidenceHolds, evidenceHolds, evidenceSetAside } from "./evidence-held.ts";
import { readWrittenDate } from "./graph/dates.ts";
import { type CareerNode, getCareerNode } from "./graph/index.ts";
import { ownerNames } from "./recording-hold.ts";

export interface CertificateDetails {
  issuer: string | null;
  credentialId: string | null;
  from: string | null;
  to: string | null;
}
type Says = { [field in keyof CertificateDetails]?: string | null | undefined };
type Fact = CertificateDetails & { id: number; name: string };

/**
 * The attribute with what the owner's yes covered: a one-way print of each detail that was shown to them or that they
 * typed, never the detail itself. It stands in the fact's row, so a yes that is taken back takes it along.
 */
const OWNER_SAW = "ownerSaw";

const FIELDS = ["issuer", "credentialId", "from", "to"] as const;
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
const parse = (raw: unknown): Record<string, unknown> => {
  try {
    const value = JSON.parse(String(raw)) as unknown;
    return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const written = (value: unknown): string | null => {
  const read = readWrittenDate(value);
  return read && "at" in read ? read.at : null;
};

/** What is on file of a detail, as far as `said` says it too: a year alone gives no month. */
function agreed(field: keyof CertificateDetails, onFile: string, said: string | null | undefined): string | null {
  if (!said) return null;
  if (field === "issuer") return certificateNameKey(onFile) === certificateNameKey(said) ? onFile : null;
  if (field === "credentialId") return onFile.normalize("NFKC").trim().toLowerCase() === said.normalize("NFKC").trim().toLowerCase() ? onFile : null;
  const at = written(said);
  return at === null ? null : onFile.startsWith(at) ? at : at.startsWith(onFile) ? onFile : null;
}

const DATE = /(?<![\p{L}\p{N}])(?:\d{4}-\d{2}-\d{2}|\d{4}-\d{2}|\d{1,2}\/\d{4}|\d{1,2} [a-z]{3,9}\.? \d{4}|[a-z]{3,9}\.? \d{1,2},? \d{4}|[a-z]{3,9}\.?,? \d{4}|\d{4})(?![\p{L}\p{N}])/giu;
const RANGE = /^\s*(?:[–—-]|to|until|through)\s*$/i;
/** What stands before a date says which one it is; the last such word counts, and a date alone is the one it was earned. */
const ROLE = /\b(?:(expires?|expired|expiry|expiration|until|through|ran out|runs out)|earned|issued|awarded|obtained|completed|passed|granted|given|received|presented|conferred|from)\b/gi;
/** The words an entry may have beside the name, the giver, the number, the dates and the owner's name. Any other word may be about something else. */
const ENTRY_WORDS = new Set(
  ("certification certifications certificates certifies certify that this is has the a an of by from to in on completion passed completed earned obtained received awarded issued granted given " +
    "presented conferred giver issuer date valid until through expires expire expired expiry expiration ran runs out").split(" "),
);
const NUMBER_WORDS = new Set(["number", "no", "id", "credential", "license", "licence"]);

/** Takes every run of these words out of a text, whatever stands between them; null when it has none. */
function without(part: string, value: string | null): string | null {
  const wanted = value ? certificateNameKey(value).split(" ").filter(Boolean) : [];
  if (!wanted.length) return null;
  const tokens = [...part.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ key: certificateNameKey(m[0]), at: m.index, end: m.index + m[0].length }));
  let left = "", from = 0;
  for (let i = 0; i + wanted.length <= tokens.length; i += 1) {
    if (!wanted.every((word, j) => tokens[i + j]!.key === word)) continue;
    left += `${part.slice(from, tokens[i]!.at)} ; `;
    i += wanted.length - 1;
    from = tokens[i]!.end;
  }
  return from ? left + part.slice(from) : null;
}

/** What a passage says of this certificate: only when it, or a line of it, names this one and has no word that could be about anything else. */
function entrySays(passage: string, fact: Fact, owners: readonly string[]): Says[] {
  return [...new Set([passage, ...passage.split(/[\r\n;•|]+/)])].flatMap((part): Says[] => {
    let rest = without(part, fact.name);
    if (rest === null) return [];
    const said: Says = {};
    for (const field of ["credentialId", "issuer"] as const) {
      const cut = without(rest, fact[field]);
      if (cut !== null) { said[field] = fact[field]; rest = cut; }
    }
    const dates: Array<{ at: string; end: "from" | "to" }> = [];
    let words = "", done = 0;
    for (const match of rest.matchAll(DATE)) {
      // "passed 2019" has the shape of a month and a year.
      const year = written(match[0]) === null ? /\d{4}$/.exec(match[0]) : null, at = written(year?.[0] ?? match[0]);
      if (at === null) continue;
      const before = rest.slice(done, match.index + (year?.index ?? 0)), last = [...before.matchAll(ROLE)].at(-1);
      const range = dates.length > 0 && RANGE.test(before);
      if (range) dates.at(-1)!.end = "from";
      dates.push({ at, end: range || last?.[1] ? "to" : "from" });
      words += `${before} `;
      done = match.index + match[0].length;
    }
    words += rest.slice(done);
    for (const owner of owners) words = without(words, owner) ?? words;
    const allowed = (word: string): boolean => ENTRY_WORDS.has(word) || (said.credentialId !== undefined && NUMBER_WORDS.has(word));
    if (!certificateNameKey(words).split(" ").filter(Boolean).every(allowed)) return [];
    for (const end of ["from", "to"] as const) {
      const those = dates.filter((date) => date.end === end);
      if (those.length === 1) said[end] = those[0]!.at;
    }
    return [said];
  });
}

/** What the shown sources of this fact were read to say of it, each by itself: never what several said together. */
function readSays(db: DatabaseSync, id: number, shown: ReadonlySet<string>): Says[] {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'suggestions'").get()) return [];
  const rows = db.prepare("SELECT from_source, what, sources FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.nodeId') = ?").all(id) as Array<{ from_source: string; what: string; sources: string | null }>;
  return rows.flatMap((row) => {
    const stored = JSON.parse(row.sources ?? "[]") as Array<{ source: string; change?: unknown }>, what = parse(row.what);
    const each = stored.length > 1 ? stored : [{ source: stored[0]?.source ?? row.from_source, change: stored[0]?.change ?? what }];
    return each.flatMap(({ source, change }) => {
      const said = change as (Says & { do?: string; kind?: string }) | undefined;
      return said?.do === "fact" && said.kind === "certification" && shown.has(source) ? [said] : [];
    });
  });
}

export interface ShownDetails extends CertificateDetails {
  /** A source of it is held, so a detail that is missing here is "not shown", never "not on file". */
  held: boolean;
}

export interface ShownReading {
  evHolds: EvidenceHolds;
  aside: ReadonlySet<number>;
}

/** The details of a certificate that may be shown. `also`: what the owner sees or types at this moment. */
export function detailsShown(db: DatabaseSync, fact: Fact, read: ShownReading, also: readonly Says[] = []): ShownDetails {
  const evidence = db.prepare("SELECT id, source, passage, stance FROM career_evidence WHERE target = ? ORDER BY id").all(`node:${fact.id}`) as Array<{ id: number; source: string; passage: string; stance: string | null }>;
  const { issuer, credentialId, from, to } = fact, onFile = { issuer, credentialId, from, to };
  if (!evidence.some((e) => read.evHolds(e) !== null)) return { ...onFile, held: false };
  const open = evidence.filter((e) => read.evHolds(e) === null && !read.aside.has(Number(e.id)) && e.stance !== "denies"), owners = ownerNames(db);
  const says = [...also, ...readSays(db, fact.id, new Set(open.map((e) => e.source))), ...open.flatMap((e) => entrySays(e.passage, fact, owners))];
  const row = db.prepare("SELECT attributes FROM career_nodes WHERE id = ?").get(fact.id) as { attributes: string } | undefined;
  const saw = (parse(row?.attributes)[OWNER_SAW] ?? {}) as Record<string, unknown>;
  const shown: ShownDetails = { issuer: null, credentialId: null, from: null, to: null, held: true };
  for (const field of FIELDS) {
    const value = onFile[field];
    if (value === null) continue;
    // A date the owner saw as a year is theirs as that year, also when more is known by now.
    const seen = (field === "from" || field === "to" ? [value, value.slice(0, 7), value.slice(0, 4)] : [value]).find((one) => printOf(field, one) === saw[field]);
    shown[field] = [seen ?? null, ...says.map((one) => agreed(field, value, one[field]))].reduce((best, one) => (one !== null && one.length > (best?.length ?? 0) ? one : best), null);
  }
  return shown;
}

const printOf = (field: keyof CertificateDetails, value: string): string => createHash("sha256").update(JSON.stringify([field, field === "issuer" ? certificateNameKey(value) : value])).digest("hex").slice(0, 16);
const factOf = (node: CareerNode): Fact => ({ id: node.id, name: node.name, issuer: text(node.attributes.issuer), credentialId: text(node.attributes.credentialId), from: node.validFrom, to: node.validTo });

/** detailsShown() for certificates on file. For one read, as `evidenceHolds`. */
export function certificatesShown(db: DatabaseSync): (node: CareerNode) => ShownDetails {
  const read = { evHolds: evidenceHolds(db), aside: evidenceSetAside(db) };
  return (node) => detailsShown(db, factOf(node), read);
}

/**
 * Keeps what the owner's yes to a certificate covers, inside the write of that yes: the details that are shown now, and
 * those of `also`. What is held back now is not in it, so it stays "not shown" after the yes, until its paper is let go.
 */
export function keepWhatOwnerSaw(db: DatabaseSync, id: number, also: readonly Says[] = []): void {
  const node = getCareerNode(id, { db });
  if (node?.kind !== "certification") return;
  const shown = detailsShown(db, factOf(node), { evHolds: evidenceHolds(db), aside: evidenceSetAside(db) }, also);
  const prints = Object.fromEntries(FIELDS.flatMap((field) => (shown[field] === null ? [] : [[field, printOf(field, shown[field])]])));
  // Nothing shown leaves nothing behind, not even an empty mark.
  if (Object.keys(prints).length) db.prepare("UPDATE career_nodes SET attributes = json_set(attributes, ?, json(?)) WHERE id = ?").run(`$.${OWNER_SAW}`, JSON.stringify(prints), id);
  else db.prepare("UPDATE career_nodes SET attributes = json_remove(attributes, ?) WHERE id = ? AND json_extract(attributes, ?) IS NOT NULL").run(`$.${OWNER_SAW}`, id, `$.${OWNER_SAW}`);
}
