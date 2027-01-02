import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { evidenceHolds, evidenceSetAside, heldOnRecord } from "./evidence-held.ts";
import { activeJoinedSources } from "./joined.ts";
import { DOCUMENT_SOURCE } from "./paper-held.ts";
import { ownerNames, sourceHolds } from "./recording-hold.ts";

// A certificate's qualifiers stay in its name: level, version and exam number
// cannot disappear when two files are compared.
export interface CertificateIdentity {
  name: string;
  issuer?: string;
  credentialId?: string;
  from?: string;
  to?: string;
}

const words = (value: string): string =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b(?:certificate|certification|certified)\b/g, "certification")
    .match(/[\p{L}\p{N}]+/gu)
    ?.join(" ") ?? "";
export const certificateNameKey = words;
const number = (value: string): string => value.normalize("NFKC").trim().toLowerCase();
const dateCompatible = (a?: string, b?: string): boolean => !a || !b || a.startsWith(b) || b.startsWith(a);

// Words immediately preceding a bare number that name a level, exam, standard,
// part, duration, or credential type rather than a version of the same certificate.
const NON_VERSION_PREFIXES = new Set([
  "level", "lvl", "lv", "tier", "grade", "class", "rank", "stage", "phase", "step",
  "band", "dan", "kyu", "belt", "degree", "rating", "category", "cat", "group", "grp",
  "type", "series", "track", "division", "div", "order",
  "exam", "examination", "test", "paper", "assessment",
  "part", "pt", "module", "mod", "unit", "section", "sec", "chapter", "ch", "lesson",
  "course", "session", "block", "day", "days", "hour", "hours", "hr", "hrs",
  "week", "weeks", "month", "months", "year", "years", "yr", "yrs",
  "no", "num", "number", "id", "code", "ref", "form", "rule", "clause", "article", "item", "point",
  "cone", "zone", "area", "sector", "region", "district",
  "iso", "iec", "ieee", "ansi", "astm", "din", "osha", "nfpa", "nist", "soc", "pci", "dss",
  "en", "bs", "as", "nzs", "ul", "ce", "csa", "asme", "api",
  "certificate", "certification", "cert", "diploma", "license", "licence", "permit", "qualification", "award", "credential",
]);

const VERSION_NUMBER = "[1-9]\\d?(?:\\.\\d{1,2})?";
const TRAILING_CERT = "(?:\\s+(?:certificate|certification|certified))?";

// Explicit version markers: "Harbour safety v5", "Harbour safety (v5)", "Harbour safety version 4.2", "Kiln Safety Certificate v2".
const EXPLICIT_VERSION = new RegExp(
  `^(.*?)(?:\\s*\\(\\s*(?:v\\.?|ver\\.?|version)\\s*(${VERSION_NUMBER})\\s*\\)|(?:[\\s,]+|[\\s,]+[-–—]\\s*)(?:v\\.?|ver\\.?|version)\\s*(${VERSION_NUMBER}))(${TRAILING_CERT})$`,
  "iu",
);
// Bare trailing version number: "Harbour safety 5", "Harbour safety 4.2", "Harbour safety 5 Certificate".
const BARE_VERSION = new RegExp(`^(.*\\S)\\s+(${VERSION_NUMBER})(${TRAILING_CERT})$`, "iu");

function splitVersion(name: string): { base: string; version: string } | null {
  const trimmed = name.normalize("NFKC").trim();
  if (!trimmed) return null;

  const explicit = EXPLICIT_VERSION.exec(trimmed);
  if (explicit) {
    const prefix = explicit[1] ?? "";
    const version = explicit[2] ?? explicit[3] ?? "";
    const suffix = explicit[4] ?? "";
    if (!/\p{L}/u.test(prefix)) return null;
    const base = words(`${prefix}${suffix}`);
    return base && /\p{L}/u.test(base) ? { base, version } : null;
  }

  const bare = BARE_VERSION.exec(trimmed);
  if (bare) {
    const prefix = bare[1] ?? "";
    const version = bare[2] ?? "";
    const suffix = bare[3] ?? "";
    // Require a letter directly before the space (rejects codes/punctuation like "AZ-104", "Part/2", "Exam #5", "Safety: 5").
    if (!/\p{L}$/u.test(prefix)) return null;
    const prefixWords = prefix.match(/[\p{L}\p{N}]+/gu) ?? [];
    if (!prefixWords.length) return null;
    const prevWord = prefixWords[prefixWords.length - 1]!;
    if (NON_VERSION_PREFIXES.has(prevWord.toLowerCase())) return null;
    const isUpper = prevWord === prevWord.toUpperCase() && /\p{Lu}/u.test(prevWord);
    // Reject short department/standard codes like "CS 10", "AZ 90", "SOC 2", "OSHA 10".
    if (prefixWords.length === 1 && (prevWord.length <= 2 || (prevWord.length <= 4 && isUpper))) return null;
    if (prevWord.length <= 2 && isUpper) return null;
    const base = words(`${prefix}${suffix}`);
    return base && /\p{L}/u.test(base) ? { base, version } : null;
  }

  return null;
}

/** The version written in a certificate's name, e.g. `"5"` in `"Harbour safety 5"`, or `null`. */
export function versionIn(name: string): string | null {
  return splitVersion(name)?.version ?? null;
}

/** Whether two certificate names differ in nothing but a version. */
export function versionsApart(a: string, b: string): boolean {
  const va = splitVersion(a);
  const vb = splitVersion(b);
  return va !== null && vb !== null && va.version !== vb.version && va.base === vb.base;
}

/** Base key of a versioned certificate name (for card grouping), or `null` when no version is written. */
export function certificateVersionBase(name: string): string | null {
  return splitVersion(name)?.base ?? null;
}

const VERSION_PREFIX = "(?:v\\.?|ver\\.?|version)\\s*(?=\\d)";

/** Puts a typed version into a certificate's name unless the name already ends with it. */
export function nameWithVersion(name: string, version?: string): string {
  const cleanName = name.trim();
  const cleanVersion = version?.trim() ?? "";
  if (!cleanName || !cleanVersion) return cleanName;
  const foldedName = cleanName.normalize("NFKC");
  const foldedVersion = cleanVersion.normalize("NFKC");
  const bare = foldedVersion.replace(new RegExp(`^${VERSION_PREFIX}`, "i"), "") || foldedVersion;
  const existing = versionIn(foldedName);
  if (existing && existing.toLowerCase() === bare.toLowerCase()) return cleanName;
  const escaped = bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const trailing = new RegExp(
    `(?:\\(\\s*(?:${VERSION_PREFIX})?${escaped}\\s*\\)|(?:^|[\\s,\\-–—:;])(?:${VERSION_PREFIX})?${escaped})$`,
    "iu",
  );
  if (trailing.test(foldedName)) return cleanName;
  return `${cleanName} ${cleanVersion}`;
}

export function sameCertificate(
  a: CertificateIdentity,
  b: CertificateIdentity,
  opts?: { versions?: boolean },
): boolean {
  const combined = exactCertificate(a, b);
  const chronological =
    !combined.from ||
    !combined.to ||
    combined.from.slice(0, Math.min(combined.from.length, combined.to.length)) <=
      combined.to.slice(0, Math.min(combined.from.length, combined.to.length));
  const sameName = words(a.name) === words(b.name) || (!!opts?.versions && versionsApart(a.name, b.name));
  return (
    chronological &&
    sameName &&
    (!a.issuer || !b.issuer || words(a.issuer) === words(b.issuer)) &&
    (!a.credentialId || !b.credentialId || number(a.credentialId) === number(b.credentialId)) &&
    dateCompatible(a.from, b.from) &&
    dateCompatible(a.to, b.to)
  );
}

export function exactCertificate<T extends CertificateIdentity>(a: T, b: CertificateIdentity): T {
  const result = { ...a };
  for (const field of ["issuer", "credentialId", "from", "to"] as const) {
    const old = a[field], next = b[field];
    if (next && (!old || ((field === "from" || field === "to") && next.length > old.length))) result[field] = next;
  }
  return result;
}

export function certificateKey(c: CertificateIdentity): string {
  const identity = JSON.stringify([words(c.name), words(c.issuer ?? ""), number(c.credentialId ?? ""), c.from ?? "", c.to ?? ""]);
  return `certificate:${createHash("sha256").update(identity).digest("hex")}`;
}

/** A refusal covers only the same detail or less; new detail needs a new yes. */
export function certificateCovers(known: CertificateIdentity, incoming: CertificateIdentity): boolean {
  return (
    sameCertificate(known, incoming) &&
    (["issuer", "credentialId", "from", "to"] as const).every((field) => {
      const next = incoming[field], old = known[field];
      return !next || (!!old && ((field !== "from" && field !== "to") || old.startsWith(next)));
    })
  );
}

// --- Is this document the certificate paper itself? (D29) ---

/** Same name folding as `src/recordings.ts`. */
const fold = (value: string): string => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const foldedTokens = (value: string): string[] => fold(value).replace(/_/g, " ").match(/[\p{L}\p{N}]+/gu) ?? [];

const certTokens = (value: string): string[] =>
  fold(value)
    .replace(/_/g, " ")
    .replace(/\b(?:certificate|certification|certified)\b/g, "certification")
    .match(/[\p{L}\p{N}]+/gu) ?? [];

function containsTokens(haystack: readonly string[], needle: readonly string[]): boolean {
  if (!needle.length || needle.length > haystack.length) return false;
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    let ok = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

const RECIPIENT_CUE =
  /\b(?:(?:this\s+)?certif(?:ies|y)\s+that|(?:is\s+)?(?:awarded|presented|issued|granted)\s+to|conferred\s+(?:upon|on)|certificate\s+holder|recipient)\b[:\s-]*/giu;

const LINKEDIN_DOC = /^linkedin\s+export\s*:/im;
const RESUME_LABEL = /\b(?:curriculum\s+vitae|resume|work\s+experience|professional\s+experience|employment\s+history|work\s+history)\b/i;
const PLURAL_CERTS_HEADING =
  /^(?:#+\s*)?(?:certifications|certificates|licenses\s*(?:&|and)\s*certifications|credentials|qualifications)\s*:?\s*$/im;
const PLURAL_CERTS_INLINE = /\b(?:certifications|certificates|licenses\s*(?:&|and)\s*certifications|credentials)\s*:/i;
const CV_SECTION_HEAD =
  /^(?:#+\s*)?(?:work\s+experience|professional\s+experience|experience|employment|education|skills|technical\s+skills|projects|summary|profile|languages|publications|awards|references|certifications|certificates|credentials|courses)\s*:?\s*$/gim;
const BULLET_LINE = /^\s*[-*•]\s+(.+)$/;
const CREDENTIAL_ID_LINE =
  /\b(?:credential|certificate|certification|license|licence|registration)\s*(?:id|no\.?|number|#)\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{1,})\b/gi;
const RESUME_FILE_NAME = /(?:^|[\s._-])(?:resume|cv|curriculum[-_ ]?vitae)(?:[\s._-]|$)/i;

const CERT_PHRASE_STOP = new Set([
  "this", "the", "a", "an", "my", "your", "our", "their", "its", "that", "these", "those",
  "awarded", "earned", "issued", "granted", "presented", "conferred", "received", "receive",
  "holds", "holding", "has", "have", "had", "is", "are", "was", "were", "be", "been",
  "official", "original", "digital", "verified", "valid", "active", "current", "new",
  "for", "of", "in", "to", "by", "with", "from", "on", "at", "as", "and", "or",
  "completion", "achievement", "attendance", "participation", "appreciation", "recognition",
  "merit", "excellence", "proficiency", "competence", "competency", "training", "qualification",
  "holder", "number", "id", "no", "code", "date", "status",
]);

function recipientContradictsOwner(text: string, ownerLists: readonly (readonly string[])[]): boolean {
  if (!ownerLists.length) return false;
  RECIPIENT_CUE.lastIndex = 0;
  let sawClause = false;
  let match: RegExpExecArray | null;
  while ((match = RECIPIENT_CUE.exec(text)) !== null) {
    const rest = text.slice(match.index + match[0].length).trimStart();
    const firstLine = rest.split(/\r?\n/, 1)[0]?.trim() ?? "";
    if (!firstLine) continue;
    sawClause = true;
    const lineTokens = foldedTokens(firstLine);
    if (ownerLists.some((owner) => containsTokens(lineTokens, owner))) return false;
  }
  return sawClause;
}

function namesAnotherCertificate(
  text: string,
  certWordList: readonly string[],
  issuerWordList: readonly string[],
): boolean {
  // Check for sibling bullet items when this certificate itself appears inside a bulleted list.
  const lines = text.split(/\r?\n/);
  const bulletLines: string[] = [];
  let certInBullet = false;
  for (const line of lines) {
    const bullet = BULLET_LINE.exec(line);
    if (!bullet) continue;
    const body = bullet[1]!;
    bulletLines.push(body);
    if (containsTokens(certTokens(body), certWordList)) certInBullet = true;
  }
  if (certInBullet && bulletLines.length >= 2) return true;

  // Check for multiple distinct credential IDs.
  const seenIds = new Set<string>();
  CREDENTIAL_ID_LINE.lastIndex = 0;
  let idMatch: RegExpExecArray | null;
  while ((idMatch = CREDENTIAL_ID_LINE.exec(text)) !== null) {
    seenIds.add(idMatch[1]!.toLowerCase());
    if (seenIds.size >= 2) return true;
  }

  // Check for explicit "<Other> Certificate / Certification" or "Certified <Other>" phrases.
  const certCore = new Set(certWordList.filter((w) => w !== "certification"));
  const issuerCore = new Set(issuerWordList.filter((w) => w !== "certification"));
  const clauses = text.split(/[\r\n,;•]+/);
  for (const clause of clauses) {
    const beforeCert = /\b([\p{L}\p{N}][\p{L}\p{N}&/\-\s]{0,50}?)\s+(?:certificate|certification)\b/giu;
    let m: RegExpExecArray | null;
    while ((m = beforeCert.exec(clause)) !== null) {
      const candidate = foldedTokens(m[1]!).filter((w) => !CERT_PHRASE_STOP.has(w) && w !== "certificate" && w !== "certification");
      if (!candidate.length) continue;
      const matchesThisCert = candidate.every((w) => certCore.has(w)) || ([...certCore].length > 0 && [...certCore].every((w) => candidate.includes(w)));
      const matchesIssuer = candidate.every((w) => issuerCore.has(w));
      if (!matchesThisCert && !matchesIssuer) return true;
    }

    const afterCertified = /\bcertified\s+([\p{L}\p{N}][\p{L}\p{N}&/\-\s]{0,40})/giu;
    while ((m = afterCertified.exec(clause)) !== null) {
      const candidate = foldedTokens(m[1]!).filter((w) => !CERT_PHRASE_STOP.has(w) && w !== "certificate" && w !== "certification");
      if (!candidate.length) continue;
      const matchesThisCert = candidate.every((w) => certCore.has(w)) || ([...certCore].length > 0 && [...certCore].every((w) => candidate.includes(w)));
      const matchesIssuer = candidate.every((w) => issuerCore.has(w));
      if (!matchesThisCert && !matchesIssuer) return true;
    }
  }
  return false;
}

/**
 * Whether a document is the certificate paper itself (D29):
 * either the certificate reader took it from an uploaded file, or its text names
 * the owner, the giver and this certificate, and no other certificate.
 */
export function isPaperOf(
  doc: { text: string; readAsCertificate: boolean },
  certificate: CertificateIdentity,
  owners: readonly string[],
): boolean {
  const ownerLists = owners.map(foldedTokens).filter((tokens) => tokens.length > 0);
  if (doc.readAsCertificate) {
    if (doc.text.trim() && recipientContradictsOwner(doc.text, ownerLists)) return false;
    return true;
  }

  const text = doc.text;
  if (!text.trim() || !ownerLists.length) return false;
  if (!certificate.issuer?.trim() || !certificate.name.trim()) return false;

  const textFolded = foldedTokens(text);
  if (!ownerLists.some((owner) => containsTokens(textFolded, owner))) return false;
  if (recipientContradictsOwner(text, ownerLists)) return false;

  const issuerWordList = foldedTokens(certificate.issuer);
  if (!issuerWordList.length || !containsTokens(textFolded, issuerWordList)) return false;

  const certWordList = certTokens(certificate.name);
  if (!namesAndIsNoList(text, certWordList)) return false;
  return !namesAnotherCertificate(text, certWordList, issuerWordList);
}

/** Names this certificate, and is no resume, export or list of several. */
function namesAndIsNoList(text: string, certWordList: readonly string[]): boolean {
  if (!certWordList.length || !containsTokens(certTokens(text), certWordList)) return false;
  if (LINKEDIN_DOC.test(text) || RESUME_LABEL.test(text)) return false;
  if (PLURAL_CERTS_HEADING.test(text) || PLURAL_CERTS_INLINE.test(text)) return false;

  const cvSections = new Set<string>();
  CV_SECTION_HEAD.lastIndex = 0;
  let secMatch: RegExpExecArray | null;
  while ((secMatch = CV_SECTION_HEAD.exec(text)) !== null) {
    cvSections.add(secMatch[0].replace(/^#+\s*/, "").replace(/:$/, "").trim().toLowerCase());
    if (cvSections.size >= 2) return false;
  }

  return true;
}

/** The title of a certificate, as in "Ember Hall Certificate" or "Certificate of Completion": a short line, and no sentence. */
const TITLE = /^(?=.*\bcertificat(?:e|ion)\b)(?:[\p{L}\p{N}&'’-]+\s+){0,6}[\p{L}\p{N}&'’-]+$/iu;

/** Whether a text reads as a certificate, and not as a page that tells of one: it is made out to somebody, has the title, or has the names on lines of their own. */
function readsAsCertificate(text: string, certWordList: readonly string[], ownerLists: readonly (readonly string[])[]): boolean {
  if (text.search(RECIPIENT_CUE) >= 0) return true;
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.some((line) => TITLE.test(line))) return true;
  const alone = (words: readonly string[], line: readonly string[]): boolean => words.length === line.length && containsTokens(line, words);
  return lines.some((line) => alone(certWordList, certTokens(line))) && (!ownerLists.length || lines.some((line) => ownerLists.some((owner) => alone(owner, foldedTokens(line)))));
}

/**
 * Of a held paper, where the giver or the owner's name is not known: whether it can be the certificate itself. Nothing
 * may be asked about it then, so "not on file" is said only when it cannot be: when it lacks the one of the two that is
 * known, or only tells of the certificate.
 */
function canBePaperOf(text: string, certificate: CertificateIdentity, owners: readonly string[]): boolean {
  const ownerLists = owners.map(foldedTokens).filter((tokens) => tokens.length > 0), words = foldedTokens(text), name = certTokens(certificate.name), giver = foldedTokens(certificate.issuer ?? "");
  if (ownerLists.length && !ownerLists.some((owner) => containsTokens(words, owner))) return false;
  if (giver.length && !containsTokens(words, giver)) return false;
  return !recipientContradictsOwner(text, ownerLists) && namesAndIsNoList(text, name) && readsAsCertificate(text, name, ownerLists);
}

function parseAttr(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function certIdentityFromRow(row: {
  name: string;
  valid_from: string | null;
  valid_to: string | null;
  attributes: string;
}): CertificateIdentity {
  const attr = parseAttr(row.attributes);
  const issuer = typeof attr.issuer === "string" && attr.issuer.trim() ? attr.issuer.trim() : undefined;
  const credentialId = typeof attr.credentialId === "string" && attr.credentialId.trim() ? attr.credentialId.trim() : undefined;
  return {
    name: row.name,
    ...(issuer ? { issuer } : {}),
    ...(credentialId ? { credentialId } : {}),
    ...(row.valid_from ? { from: row.valid_from } : {}),
    ...(row.valid_to ? { to: row.valid_to } : {}),
  };
}

function sourceNamesDocument(source: string, docId: number): boolean {
  const match = DOCUMENT_SOURCE.exec(source);
  return match !== null && Number(match[1]) === docId;
}

function documentBacksOtherCertificate(
  db: DatabaseSync,
  docId: number,
  factId: number,
  cert: CertificateIdentity,
  aside: ReadonlySet<number>,
): boolean {
  const link = `sosia:document/${docId}`;
  const otherEvidence = db
    .prepare(
      `SELECT e.id AS ev_id, e.stance, n.id, n.name, n.valid_from, n.valid_to, n.attributes
       FROM career_evidence e
       JOIN career_nodes n ON n.id = CAST(SUBSTR(e.target, 6) AS INTEGER)
       WHERE e.target LIKE 'node:%'
         AND (e.source = ? OR e.source LIKE ?)
         AND n.kind = 'certification'
         AND n.invalidated_at IS NULL
         AND n.id <> ?`,
    )
    .all(link, `${link}#%`, factId) as Array<{
    ev_id: number;
    stance: string | null;
    id: number;
    name: string;
    valid_from: string | null;
    valid_to: string | null;
    attributes: string;
  }>;
  for (const row of otherEvidence) {
    if (aside.has(Number(row.ev_id)) || row.stance === "denies") continue;
    if (!sameCertificate(cert, certIdentityFromRow(row))) return true;
  }

  const waitingSugs = db
    .prepare(
      `SELECT what, from_source, sources
       FROM suggestions
       WHERE state = 'waiting'
         AND (from_source = ? OR from_source LIKE ? OR sources LIKE ?)`,
    )
    .all(link, `${link}#%`, `%${link}%`) as Array<{ what: string; from_source: string; sources: string }>;
  for (const row of waitingSugs) {
    let citesDoc = sourceNamesDocument(row.from_source, docId);
    if (!citesDoc) {
      try {
        const parsed = JSON.parse(row.sources) as Array<{ source?: unknown }>;
        if (Array.isArray(parsed)) {
          citesDoc = parsed.some((entry) => typeof entry?.source === "string" && sourceNamesDocument(entry.source, docId));
        }
      } catch {
        // ignore malformed sources
      }
    }
    if (!citesDoc) continue;
    try {
      const what = JSON.parse(row.what) as Record<string, unknown>;
      if (what.do !== "fact" || what.kind !== "certification" || typeof what.name !== "string") continue;
      const other: CertificateIdentity = {
        name: what.name,
        ...(typeof what.issuer === "string" && what.issuer.trim() ? { issuer: what.issuer.trim() } : {}),
        ...(typeof what.credentialId === "string" && what.credentialId.trim() ? { credentialId: what.credentialId.trim() } : {}),
        ...(typeof what.from === "string" && what.from.trim() ? { from: what.from.trim() } : {}),
        ...(typeof what.to === "string" && what.to.trim() ? { to: what.to.trim() } : {}),
      };
      if (!sameCertificate(cert, other)) return true;
    } catch {
      // ignore malformed what
    }
  }
  return false;
}

/**
 * The document link (`sosia:document/N`) that is this certificate's paper itself,
 * `"held"` when such a paper is on file but held (revealing neither name nor link),
 * or `null` when no paper of this certificate is on file.
 */
export function paperOf(db: DatabaseSync, factId: number): string | "held" | null {
  if (!Number.isSafeInteger(factId) || factId <= 0) return null;
  const node = db
    .prepare("SELECT id, kind, name, valid_from, valid_to, attributes, invalidated_at FROM career_nodes WHERE id = ?")
    .get(factId) as
    | {
        id: number;
        kind: string;
        name: string;
        valid_from: string | null;
        valid_to: string | null;
        attributes: string;
        invalidated_at: string | null;
      }
    | undefined;
  if (!node || node.invalidated_at !== null || node.kind !== "certification") return null;

  const cert = certIdentityFromRow(node);
  // A paper that came with a certificate joined into this one is the paper of this one, by what that one says of itself:
  // what the join filled in here is taken out again while the paper is held.
  const joined = db.prepare("SELECT name, valid_from, valid_to, attributes FROM career_nodes WHERE id = ? AND kind = 'certification'");
  const identities = [cert, ...activeJoinedSources(db, factId).flatMap((id) => { const row = joined.get(id) as typeof node | undefined; return row ? [certIdentityFromRow(row)] : []; })];
  const owners = ownerNames(db), unsure = !owners.length || !identities.some((one) => one.issuer);
  const aside = evidenceSetAside(db);
  const holds = sourceHolds(db);
  const evHolds = evidenceHolds(db, holds);

  const evidenceRows = db
    .prepare("SELECT id, source, source_kind, stance FROM career_evidence WHERE target = ? ORDER BY id")
    .all(`node:${factId}`) as Array<{ id: number; source: string; source_kind: string; stance: string | null }>;

  const byDoc = new Map<number, Array<{ id: number; source: string }>>();
  for (const row of evidenceRows) {
    if (aside.has(Number(row.id)) || row.stance === "denies" || row.source_kind === "linkedin") continue;
    const match = DOCUMENT_SOURCE.exec(row.source);
    if (!match) continue;
    const docId = Number(match[1]);
    let list = byDoc.get(docId);
    if (!list) {
      list = [];
      byDoc.set(docId, list);
    }
    list.push({ id: Number(row.id), source: row.source });
  }

  let foundHeld = false;
  const docStmt = db.prepare("SELECT id, name, hash, text FROM documents WHERE id = ?");
  for (const [docId, evRows] of byDoc) {
    const doc = docStmt.get(docId) as { id: number; name: string; hash: string; text: string } | undefined;
    if (!doc || doc.hash.startsWith("linkedin:") || doc.hash.startsWith("commit:")) continue;
    if (RESUME_FILE_NAME.test(doc.name)) continue;
    if (documentBacksOtherCertificate(db, docId, factId, cert, aside)) continue;
    const link = `sosia:document/${docId}`;
    const isHeld = holds(link) !== null || evRows.every((r) => evHolds(r) !== null);
    if (!identities.some((one) => isPaperOf({ text: doc.text, readAsCertificate: false }, one, owners) || (isHeld && unsure && canBePaperOf(doc.text, one, owners)))) continue;
    if (isHeld) {
      // What only a source that is gone holds back is held by nobody.
      if (holds(link) !== null || evRows.some((r) => heldOnRecord(evHolds, r))) foundHeld = true;
      continue;
    }
    return link;
  }

  return foundHeld ? "held" : null;
}

/**
 * Skills backed by a certificate on file, read from confirmed `evidenced_by` edges.
 * Works identically for skills linked via `skill -> certification` ties and older `skills` rows.
 */
export function certificateSkills(db: DatabaseSync, certId: number): string[] {
  const rows = db
    .prepare(
      `SELECT n.name
       FROM career_edges e
       JOIN career_nodes n ON n.id = e.from_id
       WHERE e.to_id = ?
         AND e.relation = 'evidenced_by'
         AND e.invalidated_at IS NULL
         AND e.confirmation_state = 'owner_confirmed'
         AND n.kind = 'skill'
         AND n.invalidated_at IS NULL
       ORDER BY n.name, n.id`,
    )
    .all(certId) as Array<{ name: string }>;
  return [...new Set(rows.map((row) => row.name))];
}
