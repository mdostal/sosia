// The owner has a paper held, or lets it go (rt-54a), and Sosia looks at each paper by its words without a model or
// network (rt-54b). Whether one is held is asked in paper-held.ts, which this file gives on: recording-hold.ts asks it
// too, and must not load record.ts.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { holdPapersAgain } from "./held.ts";
import { BUSY_WAIT_MS, getMeta, openTwin, TWIN_APPLICATION_ID, TWIN_FORMAT, twinDbPath } from "./home.ts";
import { BusyError } from "./lock.ts";
import { ownDocumentText } from "./material/text-identity.ts";
import { documentHeld, HEALTH_PATTERN, TRANSCRIPT_NAME_PATTERN } from "./paper-held.ts";
import { DecisionError, MirrorError, write, writer } from "./record.ts";
import { ownerNames } from "./recording-hold.ts";
import { looksPrivate } from "./recordings.ts";
import { upgradeHeld } from "./upgrade-held.ts";

export { documentHeld } from "./paper-held.ts";

/** Current version of the words check, stored in `paper_holds.rule`. */
export const PAPER_HOLD_RULE = "1";

/** Reason codes kept in `paper_holds.reason` (shared with rt-55). */
export type WordHoldReason = "health" | "legal" | "tax" | "someone_else" | "unsure";
export type PaperHoldReason = "owner" | WordHoldReason;

export interface PaperLookProgress {
  /** Whether a background or active paper check pass is currently running for this twin. */
  going: boolean;
  /** Papers already looked at under the active rule (or decided by the owner). */
  looked: number;
  /** All papers (non-commit documents) in the twin. */
  all: number;
}

export interface CheckPapersOptions {
  /** Rule version to record; defaults to PAPER_HOLD_RULE. Older 'words' rows are checked again; 'owner' rows are never overwritten. */
  rule?: string;
  /** Timestamp for looked_at; defaults to now. */
  now?: string;
  /** Stops the look cleanly between papers; the next start continues with the rest. */
  signal?: AbortSignal;
  /** Stop after checking at most this many papers. */
  max?: number;
  /** Retry briefly when another writer holds the folder lock (used by cooperative startup look). */
  retryBusy?: boolean;
  /** Called after each paper is checked with `{ going, looked, all }`. */
  onProgress?: (progress: Readonly<PaperLookProgress>) => void;
}

export interface CheckPapersReport {
  checked: number;
  held: number;
  free: number;
  stopped: boolean;
  looked: number;
  all: number;
}

const fold = (text: string): string => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const stemOf = (name: string): string => path.basename(name, path.extname(name));
const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// --- Health rules (file name uses HEALTH_PATTERN from src/load.ts) ---
const STRONG_HEALTH_TEXT =
  /\b(?:diagnos(?:is|ed|es|tic\s+report)|biops(?:y|ies)|chemo(?:therapy)?|oncolog(?:y|ist)|hospice|surgeon|prescri(?:bed|ption)|therapist|pediatrician|bloodwork|blood\s+test|lab(?:oratory)?\s+(?:results?|report)|pathology\s+report|radiology\s+report|discharge\s+summary|medical\s+record\s+number|clinical\s+(?:lab|notes?|summary|findings)|health\s+(?:record|insurance|plan)|explanation\s+of\s+benefits|immunization\s+record|vaccination\s+record|urinalysis|hemoglobin|hba1c|cholesterol|triglycerides|lipid\s+panel|metabolic\s+panel|complete\s+blood\s+count|white\s+blood\s+cell|red\s+blood\s+cell|fasting\s+glucose|blood\s+glucose|blood\s+pressure|reference\s+range|normal\s+range|vital\s+signs|dosage|hipaa|icd-?10|psychiatrist|psychologist|cardiolog(?:y|ist)|neurolog(?:y|ist)|dermatolog(?:y|ist)|gynecolog(?:y|ist)|endocrinolog(?:y|ist)|ophthalmolog(?:y|ist)|optometr(?:y|ist)|orthodontist)\b|\b(?:patient(?:\s+(?:name|id|dob|portal|chart|record|summary))?|specimen|medications?|allergies|refills?)\s*:|\b(?:mg|g|mmol)\s*\/\s*(?:dl|l)\b|\b[km]\s*\/\s*ul\b/i;

const SOFT_HEALTH_TEXT = /\b(hospital|clinic|medical|doctor|dental|dentist|therapy|vaccine|immunization|healthcare|health\s+care|patient)\b/i;
const PERSONAL_HEALTH_CUES =
  /\b(my\s+(?:doctor|appointment|therapist|medication|clinic|hospital)|your\s+(?:appointment|visit|doctor|dentist|provider|cleaning|treatment)|follow[- ]?up|check\s+in\s+at|appointment\s+(?:at|with)|admitted\s+to|symptoms|fever|prescription|refill|copay|deductible|billing\s+statement|balance\s+due|amount\s+due|dental\s+cleaning|schedule\s+your\s+(?:visit|appointment|cleaning|exam)|office\s+visit|date\s+of\s+service|claim\s+(?:number|no)|insurance\s+claim)\b/i;

// --- Tax rules ---
const TAX_NAME_PATTERN = /(^|[\s._-])(tax(?:es|[-_ ]?return|[-_ ]?form|[-_ ]?statement)?|w[-_ ]?2|w[-_ ]?4|w[-_ ]?9|1099(?:[-_ ]?[a-z]+)?|1040(?:[-_ ]?[a-z]+)?|irs|hmrc|p60|p45|sa100|pay[-_ ]?stub|pay[-_ ]?slip|payroll|ssn|itin)([\s._-]|$)/i;
const TAX_TEXT =
  /\b(?:form\s+(?:w-?[249]|1040(?:-[a-z]+)?|1099(?:-[a-z]+)?|1098(?:-[a-z]+)?|1095(?:-[a-z]+)?|8889|5498|2555)|wage\s+and\s+tax\s+statement|u\.?s\.?\s+individual\s+income\s+tax\s+return|adjusted\s+gross\s+income|taxable\s+income|tax\s+return|tax\s+withheld|federal\s+income\s+tax|state\s+income\s+tax|social\s+security\s+(?:number|wages|tax\s+withheld)|medicare\s+wages|internal\s+revenue\s+service|filing\s+status|married\s+filing\s+(?:jointly|separately)|head\s+of\s+household|standard\s+deduction|itemized\s+deductions?|employer\s+identification\s+number|taxpayer\s+identification\s+number|wages,?\s+tips,?\s+other\s+comp(?:ensation)?|1099-(?:nec|misc|int|div|b|r|k|g|s)|hm\s+revenue\s*(?:&|and)\s*customs|self\s+assessment\s+tax|national\s+insurance\s+number|p60\s+end\s+of\s+year|tax\s+year\s+\d{4}|tax\s+assessment|tax\s+statement|estimated\s+tax|withholding\s+allowance|pay\s*stub|schedule\s+(?:c|d|e|se|k-?1))\b|\b(?:ssn|itin|tin)\s*[:#]/i;

// --- Legal rules ---
const LEGAL_NAME_PATTERN = /(^|[\s._-])(legal|lawsuit|litigation|subpoena|affidavit|deposition|settlement|divorce|custody|probate|testament|power[-_ ]?of[-_ ]?attorney|nda|non[-_ ]?disclosure|severance|court[-_ ]?order|summons|indictment|pleading|retainer|lease[-_ ]?agreement|prenup)([\s._-]|$)/i;
const LEGAL_TEXT =
  /\b(?:custody|divorce|attorney-client\s+privilege|privileged\s+and\s+confidential|without\s+prejudice|plaintiff|defendant|petitioner|respondent|subpoena|affidavit|deposition|summons|indictment|arraignment|verdict|court\s+order|restraining\s+order|child\s+support|alimony|spousal\s+support|dissolution\s+of\s+marriage|marital\s+settlement|last\s+will\s+and\s+testament|power\s+of\s+attorney|living\s+trust|revocable\s+trust|probate|executor\s+of\s+the\s+estate|prenuptial\s+agreement|settlement\s+agreement|severance\s+agreement|separation\s+agreement|release\s+of\s+claims|waiver\s+of\s+claims|non-?disclosure\s+agreement|confidentiality\s+agreement|non-?compete\s+agreement|arbitration\s+agreement|retainer\s+agreement|lease\s+agreement|residential\s+lease|eviction\s+notice|notice\s+to\s+quit|cease\s+and\s+desist|demand\s+letter|in\s+witness\s+whereof|in\s+consideration\s+of\s+the\s+mutual|hereby\s+(?:agrees?|releases?|waives?|indemnifies?|covenants?)|indemnif(?:y|ication)\s+and\s+hold\s+harmless|governing\s+law\s+and\s+jurisdiction|(?:superior|district|circuit|county|family)\s+court\s+of|case\s+no\.?(?:\s*[:#]\s*|\s+)[a-z0-9-]+|docket\s+no)\b/i;

// --- Unsure / sensitive rules ---
const UNSURE_NAME_PATTERN = /(^|[\s._-])(private|confidential|passport|birth[-_ ]?cert(?:ificate)?|bank[-_ ]?statement|credit[-_ ]?report|mortgage|disciplinary|grievance)([\s._-]|$)/i;
const TRANSCRIPT_HEAD = /^(?:\uFEFF)?(?:WEBVTT\b|##\s+Transcript\s*$)/m;
const SENSITIVE_OTHER_TEXT =
  /\b(?:bank\s+account\s+number|routing\s+number|swift\s+code|passport\s+number|driver'?s\s+license\s+number|national\s+id\s+number|credit\s+card\s+number|bank\s+statement|credit\s+report|fico\s+score|mortgage\s+statement|strictly\s+confidential|private\s+and\s+confidential)\b|\biban\s*[:#]/i;

// --- Career context check (so a genuine resume naming a hospital as employer is not wrongly held as health,
//     while a single generic word like "coordinator" or "specialist" never exempts a clinic/hospital letter) ---
const CAREER_RESUME_LABEL = /\b(?:resume|curriculum\s+vitae|work\s+history|employment\s+history)\b/i;
const CAREER_SECTION_HEAD =
  /^(?:#+\s*)?(?:work\s+experience|professional\s+experience|experience|employment|skills|technical\s+skills|education|projects|achievements|certifications)\s*$/gim;
const CAREER_ROLE_CUE =
  /\b(?:(?:software|systems|platform|backend|frontend|full[- ]?stack|data|devops|site\s+reliability|ml|machine\s+learning|cloud|network|security|hardware|embedded|qa|test|civil|mechanical|electrical)\s+engineer|developer|architect|programmer|engineering\s+manager|product\s+manager|project\s+manager|data\s+scientist|data\s+analyst|ux\s+designer|ui\s+designer|graphic\s+designer)\b/i;
const CAREER_YEAR_RANGE = /\b(?:19|20)\d{2}\s*[-–—]\s*(?:(?:19|20)\d{2}|present|current)\b/i;

function looksLikeCareerDocument(text: string): boolean {
  let signals = 0;
  if (CAREER_RESUME_LABEL.test(text)) signals += 1;
  if (CAREER_ROLE_CUE.test(text)) signals += 1;
  if (CAREER_YEAR_RANGE.test(text)) signals += 1;
  const sections = new Set<string>();
  for (const match of text.matchAll(CAREER_SECTION_HEAD)) {
    sections.add(match[0].replace(/^#+\s*/, "").trim().toLowerCase());
    if (sections.size >= 2) break;
  }
  signals += sections.size;
  return signals >= 2;
}

// --- Someone else's paper (D78): head names another person and none of the owner's names ---
const TITLE_WORD = String.raw`\p{Lu}(?:['’]\p{Lu})?\p{Ll}+(?:\p{Lu}\p{Ll}+)?`;
const CAPS_WORD = String.raw`\p{Lu}(?:['’]\p{Lu})?\p{Lu}+`;
const TITLE_TOKEN = String.raw`${TITLE_WORD}(?:[-–]${TITLE_WORD})?`;
const CAPS_TOKEN = String.raw`${CAPS_WORD}(?:[-–]${CAPS_WORD})?`;
const TITLE_CASE_NAME = new RegExp(
  String.raw`^(?:(?:Dr|Mr|Mrs|Ms|Mx|Prof)\.?\s+)?(${TITLE_TOKEN}(?:\s+(?:\p{Lu}\.?|${TITLE_TOKEN})){1,3})$`,
  "u",
);
const ALL_CAPS_NAME = new RegExp(
  String.raw`^(?:(?:DR|MR|MRS|MS|MX|PROF)\.?\s+)?(${CAPS_TOKEN}(?:\s+(?:\p{Lu}\.?|${CAPS_TOKEN})){1,2})$`,
  "u",
);
const TRAILING_NAME_SUFFIX =
  /(?:,\s*|\s+)(?:jr\.?|sr\.?|ii|iii|iv|ph\.?d\.?|m\.?d\.?|j\.?d\.?|m\.?b\.?a\.?|m\.?s\.?|b\.?s\.?|esq\.?|cpa|rn|pe|pmp|cissp)$/i;
const FOLLOWING_SURNAME = new RegExp(
  String.raw`^[ \t]+(?:(?:\p{Lu}\.?[ \t]+){1,2})?(${TITLE_TOKEN}|${CAPS_TOKEN})(?![\p{L}\p{N}])`,
  "u",
);
const PERSON_LABEL_PREFIX =
  /^(?:name|candidate|applicant|employee|patient|author|prepared\s+(?:for|by)|from|to|attention|attn|dear|curriculum\s+vitae(?:\s+(?:of|for))?|resume(?:\s+(?:of|for))?)/iu;
const HEAD_DIVIDER = /[|—–]| - /;
const DOC_BANNER_HEAD = /^(?:#+\s*)?(?:resume|curriculum\s+vitae|cv|profile|bio|biography|reference(?:\s+letter)?|letter(?:\s+of\s+recommendation)?|confidential|private|personal)\s*$/i;

/** Words that mark a heading as a document title, section, or organization rather than a person's name. */
const NON_PERSON_WORDS = new Set([
  // Function / opening words
  "a", "an", "the", "about", "after", "all", "and", "at", "before", "by", "for", "from", "how", "in", "into", "my",
  "new", "no", "not", "of", "on", "or", "our", "that", "these", "this", "those", "to", "up", "what", "when", "where",
  "who", "why", "with", "without", "yes", "your",
  // Days & months that are rarely personal names
  "january", "february", "july", "september", "october", "november", "december",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  // Document / heading / section words
  "achievements", "actions", "agenda", "answers", "appendix", "article", "articles", "audit", "award", "awards",
  "background", "backup", "backups", "bio", "biography", "books", "brochure", "budget", "bugs", "builds", "catalog",
  "catalogue", "cert", "certificate", "certification", "changelog", "changes", "chapter", "checklist", "checks",
  "comments", "conclusion", "config", "contact", "contents", "copyright", "correction", "corrections", "courses",
  "current", "cv", "curriculum", "daily", "deck", "details", "diary", "diploma", "doc", "docs", "document", "draft",
  "edits", "education", "employment", "entries", "essay", "events", "example", "expenses", "experience", "export",
  "facts", "faq", "features", "feedback", "figure", "file", "files", "final", "fitness", "fixes", "flyer", "folder",
  "form", "general", "github", "gitlab", "goals", "guide", "handbook", "health", "help", "history", "hobbies", "home",
  "honors", "ideas", "import", "income", "index", "info", "initial", "interests", "intro", "introduction",
  "investments", "invoice", "issues", "items", "journal", "languages", "letter", "license", "licenses", "line",
  "linkedin", "links", "list", "log", "main", "manual", "medical", "memo", "memorandum", "metrics", "minutes", "misc",
  "monthly", "news", "note", "notes", "notice", "order", "orders", "other", "outcomes", "outline", "overview", "page",
  "paper", "papers", "part", "past", "personal", "plan", "planner", "policy", "portfolio", "posts", "presentation",
  "previous", "privacy", "private", "profile", "project", "projects", "publications", "questions", "readme", "reading",
  "receipt", "recent", "recipes", "record", "records", "references", "releases", "report", "results", "resume",
  "review", "roadmap", "role", "roles", "sample", "savings", "schedule", "secret", "section", "settings", "setup",
  "skill", "skills", "slide", "slides", "speaker", "specs", "statement", "stats", "steps", "stories", "summary",
  "table", "talks", "tasks", "taxes", "template", "terms", "test", "tests", "thoughts", "timetable", "todo",
  "training", "transcript", "travel", "trips", "untitled", "updates", "urls", "versions", "vitae", "weekly", "work",
  "workshops",
  // Job-title / role words
  "administrator", "analyst", "architect", "assistant", "consultant", "coordinator", "designer", "developer",
  "director", "engineer", "glazer", "head", "intern", "junior", "lead", "manager", "potter", "principal", "senior",
  "specialist",
  // Organization / business / craft words
  "academy", "accounting", "agency", "airlines", "allotments", "analytics", "architecture", "associates", "association",
  "authority", "avenue", "board", "boulevard", "brazing", "bureau", "capital", "center", "centre", "ceramic",
  "ceramics", "chemistry", "church", "clay", "client", "clinic", "cloud", "co", "college", "committee",
  "communications", "company", "cone", "consultants", "consulting", "corp", "corporation", "council", "court",
  "cycles", "data", "demo", "department", "design", "development", "division", "drive", "engineering", "factory",
  "farms", "ferries", "finance", "firing", "flow", "foods", "foundation", "foundry", "frame", "frames", "gardens",
  "glaze", "glazes", "glazing", "group", "guild", "harbor", "harbour", "heat", "holdings", "hospital", "house",
  "human", "inc", "institute", "insurance", "kiln", "kilns", "kitchen", "lab", "laboratory", "labs", "legal", "llc",
  "ltd", "made-up", "management", "maps", "market", "marketing", "media", "mobile", "motors", "network", "office",
  "operations", "organisation", "organization", "partners", "pier", "platform", "plaza", "port", "pottery", "press",
  "print", "product", "publishing", "railways", "raku", "repair", "research", "resources", "road", "safety", "sales",
  "salt", "school", "security", "server", "services", "shop", "society", "software", "solutions", "square", "station",
  "street", "studio", "studios", "support", "systems", "tech", "technologies", "technology", "terrace", "throwing",
  "tools", "tower", "transit", "trust", "university", "ventures", "web", "welding", "works", "workshop",
]);

function wholeWordsPresent(foldedText: string, needle: string): boolean {
  if (!needle) return false;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(needle)}(?![\\p{L}\\p{N}])`, "u");
  return re.test(foldedText);
}

function isNonPersonWord(word: string): boolean {
  const clean = word.replace(/\./g, "");
  if (NON_PERSON_WORDS.has(fold(clean))) return true;
  if (clean.includes("-") || clean.includes("–")) {
    return clean.split(/[-–]/).some((part) => NON_PERSON_WORDS.has(fold(part)));
  }
  return false;
}

/** Whether any of the owner's names appears in the paper's text (full name, or capitalized first name not tied to a different surname). */
function ownerNamed(text: string, owners: readonly string[]): boolean {
  if (!owners.length) return false;
  const foldedText = fold(text);
  const foldedOwners = owners.map(fold).filter(Boolean);
  for (const own of foldedOwners) {
    if (own.includes(" ") && wholeWordsPresent(foldedText, own)) return true;
  }
  const ownTokens = new Set(foldedOwners.flatMap((own) => own.split(" ")));
  const asciiSafe = text.normalize("NFKD").replace(/\p{M}/gu, "");
  for (const own of foldedOwners) {
    const first = own.split(" ")[0];
    if (!first || first.length < 3) continue;
    // Match capitalized first name in raw text: ignores lowercase common words (e.g. "mark") and rejects another person's surname (including ALL-CAPS or middle initial).
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(first)}(?![\\p{L}\\p{N}])`, "giu");
    for (const match of asciiSafe.matchAll(re)) {
      if (!/^\p{Lu}/u.test(match[0])) continue;
      const start = match.index + match[0].length;
      const after = asciiSafe.slice(start, start + 80);
      const nextSurname = FOLLOWING_SURNAME.exec(after)?.[1];
      if (!nextSurname || ownTokens.has(fold(nextSurname)) || isNonPersonWord(nextSurname)) return true;
    }
  }
  return false;
}

/** Extracts a candidate person name from a heading fragment, or null if it looks like a title/org/section. */
function personNameInFragment(fragment: string): string | null {
  let start = 0;
  while (start < fragment.length && fragment[start] === "#") start += 1;
  while (start < fragment.length && /\s/.test(fragment[start]!)) start += 1;
  let end = fragment.length;
  while (end > start && /[\s,;:]/.test(fragment[end - 1]!)) end -= 1;
  let cleaned = fragment.slice(start, end);
  if (!cleaned || cleaned.length > 80) return null;
  for (let k = 0; k < 3; k += 1) {
    const next = cleaned.replace(TRAILING_NAME_SUFFIX, "").trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  const matched = TITLE_CASE_NAME.exec(cleaned)?.[1] ?? ALL_CAPS_NAME.exec(cleaned)?.[1];
  if (!matched) return null;
  const words = matched.split(/\s+/);
  // Require at least two real words (not initials alone).
  const fullWords = words.filter((w) => w.replace(/\./g, "").length >= 2);
  if (fullWords.length < 2) return null;
  if (words.some((w) => isNonPersonWord(w))) return null;
  return matched;
}

function beforeDivider(line: string): string {
  const cut = line.search(HEAD_DIVIDER);
  return (cut < 0 ? line : line.slice(0, cut)).trim();
}

function stripPersonLabel(line: string): string | null {
  const match = PERSON_LABEL_PREFIX.exec(line);
  if (!match) return null;
  const tail = line.slice(match[0].length);
  if (!tail) return null;
  const ch = tail[0]!;
  const isSep = ch === ":" || ch === "-" || ch === "–" || ch === "—";
  if (!isSep && !/\s/.test(ch)) return null;
  let rest = tail.trimStart();
  if (rest && (rest[0] === ":" || rest[0] === "-" || rest[0] === "–" || rest[0] === "—")) {
    rest = rest.slice(1).trimStart();
  }
  return rest || null;
}

function firstNonEmptyLines(text: string, count: number): string[] {
  const lines: string[] = [];
  let pos = 0;
  while (pos < text.length && lines.length < count) {
    const nl = text.indexOf("\n", pos);
    const end = nl < 0 ? text.length : nl;
    const trimmed = text.slice(pos, end).trim();
    if (trimmed) lines.push(trimmed);
    if (nl < 0) break;
    pos = nl + 1;
  }
  return lines;
}

/** Whether the head of the paper names a person. */
function headNamesPerson(text: string): boolean {
  const lines = firstNonEmptyLines(text, 8);
  const bannerFirst = lines.length > 1 && lines[0]!.length <= 60 && DOC_BANNER_HEAD.test(lines[0]!);
  for (const [i, line] of lines.entries()) {
    const labeled = stripPersonLabel(line);
    if (labeled && personNameInFragment(beforeDivider(labeled))) return true;
    // Standalone name heading at the very top of a resume, bio, or letter (line 0, or line 1 right after a document banner like "RESUME").
    if (i === 0 || (i === 1 && bannerFirst)) {
      if (personNameInFragment(beforeDivider(line))) return true;
    }
  }
  return false;
}

/**
 * Decides whether a paper should be held by its words and file name, without a model or network call.
 * Returns one of `"health"`, `"legal"`, `"tax"`, `"someone_else"`, `"unsure"`, or `null` when free.
 * Errs towards holding when unsure; never logs the paper's words.
 */
export function paperReason(name: string, text: string, owners: readonly string[]): WordHoldReason | null {
  const stem = stemOf(name);

  // 1. Health: file-name rule from load.ts, or strong clinical/lab/medical signals.
  if (HEALTH_PATTERN.test(stem) || STRONG_HEALTH_TEXT.test(text)) return "health";

  // 2. Tax: tax form file name or text (includes Social Security Number).
  if (TAX_NAME_PATTERN.test(stem) || TAX_TEXT.test(text)) return "tax";

  // 3. Legal: legal file name or court/contract/family-law text.
  if (LEGAL_NAME_PATTERN.test(stem) || LEGAL_TEXT.test(text)) return "legal";

  // 4. Safety net: anything caught by recordings.ts's looksPrivate is never left free.
  if (looksPrivate(name) || looksPrivate(text)) return "unsure";

  // Empty/scan-only text with an ordinary file name has no words to send.
  if (!text.trim()) return null;

  // 5. Another person's paper (D78): head names another person and none of the owner's names appear.
  const ownText = ownDocumentText(text);
  if (!ownerNamed(ownText, owners) && headNamesPerson(ownText)) return "someone_else";

  // 6. Unsure: transcript files/text, sensitive financial/confidential cues, or ambiguous soft health mentions.
  if (TRANSCRIPT_NAME_PATTERN.test(stem) || TRANSCRIPT_HEAD.test(text)) return "unsure";
  if (UNSURE_NAME_PATTERN.test(stem) || SENSITIVE_OTHER_TEXT.test(text)) return "unsure";
  if (SOFT_HEALTH_TEXT.test(text)) {
    const looksCareer = looksLikeCareerDocument(text) && !PERSONAL_HEALTH_CUES.test(text);
    if (!looksCareer) return "unsure";
  }

  return null;
}

/**
 * Checks one paper by its words inside an active write transaction and writes its `paper_holds` row.
 * Never overwrites an owner's choice (`"by" = 'owner'`). Updates `held_evidence` and `find_index` when hold state changes.
 */
export function checkPaperIn(
  db: DatabaseSync,
  id: number,
  name: string,
  text: string,
  opts: { now?: string; rule?: string; overwriteWords?: boolean } = {},
): { state: "held" | "free"; reason: WordHoldReason | null; changed: boolean } {
  const rule = opts.rule ?? PAPER_HOLD_RULE;
  const now = opts.now ?? new Date().toISOString();
  const existing = db.prepare(`SELECT state, "by", rule FROM paper_holds WHERE document_id = ?`).get(id) as
    | { state: "held" | "free"; by: "owner" | "words"; rule: string | null }
    | undefined;
  if (existing) {
    if (existing.by === "owner") return { state: existing.state, reason: null, changed: false };
    if (!opts.overwriteWords || existing.rule === rule) return { state: existing.state, reason: null, changed: false };
  }
  const reason = paperReason(name, text, ownerNames(db));
  const state: "held" | "free" = reason === null ? "free" : "held";
  const result = db
    .prepare(
      `INSERT INTO paper_holds (document_id, state, "by", reason, rule, looked_at) VALUES (?, ?, 'words', ?, ?, ?)
       ON CONFLICT (document_id) DO UPDATE SET state = excluded.state, "by" = 'words', reason = excluded.reason, rule = excluded.rule, looked_at = excluded.looked_at
       WHERE paper_holds."by" <> 'owner'`,
    )
    .run(id, state, reason, rule, now);
  const changed = Number(result.changes) > 0;
  const holdStateChanged = changed && (existing ? existing.state !== state : state === "held");
  if (holdStateChanged) holdPapersAgain(db);
  return { state, reason, changed };
}

/** Active first-look runs refcounted by resolved twin folder, so concurrent runs do not clear `going` early. */
const activeLooks = new Map<string, number>();
const activeLookRules = new Map<string, string[]>();

/** Reads `{ going, looked, all }` from an already-open twin database (for rt-55 and tests). */
export function paperLookProgress(db: DatabaseSync, home?: string, rule = PAPER_HOLD_RULE): PaperLookProgress {
  const resolved = home ? path.resolve(home) : undefined;
  const going = resolved ? (activeLooks.get(resolved) ?? 0) > 0 : false;
  const rules = resolved ? activeLookRules.get(resolved) : undefined;
  const targetRule = (rules && rules.length ? rules[rules.length - 1] : undefined) ?? rule;
  const row = db
    .prepare(
      `SELECT COUNT(*) AS "all",
              COALESCE(SUM(CASE WHEN h.document_id IS NOT NULL AND (h."by" = 'owner' OR h.rule = ?) THEN 1 ELSE 0 END), 0) AS looked
       FROM documents d
       LEFT JOIN paper_holds h ON h.document_id = d.id
       WHERE d.hash NOT LIKE 'commit:%'`,
    )
    .get(targetRule) as { all: number; looked: number };
  return { going, looked: Number(row.looked), all: Number(row.all) };
}

/** Opens the twin read-only and reports `{ going, looked, all }` for the paper look. */
export function paperLook(home: string, rule = PAPER_HOLD_RULE): PaperLookProgress {
  const db = openTwin(home);
  try {
    return paperLookProgress(db, home, rule);
  } finally {
    db.close();
  }
}

const breathe = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const waitBriefly = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", done);
      resolve();
    }, ms);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", done, { once: true });
  });

/**
 * Looks at every paper without a `paper_holds` row (or checked by an older `'words'` rule), paper by paper,
 * cooperatively yielding between papers so the server is not blocked. Can be stopped via `signal` and resumed
 * on the next start. Never overwrites an owner's choice (`"by" = 'owner'`).
 */
export async function checkPapers(home: string, opts: CheckPapersOptions = {}): Promise<CheckPapersReport> {
  const resolved = path.resolve(home);
  const rule = opts.rule ?? PAPER_HOLD_RULE;

  let pending: number[];
  let initial: PaperLookProgress;
  {
    const file = twinDbPath(resolved);
    if (fs.existsSync(file)) {
      const probe = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
      try {
        const hasMeta = !!probe.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'twin_meta'").get();
        if (hasMeta && getMeta(probe, "mode") !== "own") throw new MirrorError();
      } finally {
        probe.close();
      }
    }
    const db = openTwin(resolved);
    try {
      if (getMeta(db, "mode") !== "own") throw new MirrorError();
      pending = (
        db
          .prepare(
            `SELECT d.id
             FROM documents d
             LEFT JOIN paper_holds h ON h.document_id = d.id
             WHERE d.hash NOT LIKE 'commit:%'
               AND (h.document_id IS NULL OR (h."by" = 'words' AND (h.rule IS NULL OR h.rule <> ?)))
             ORDER BY d.id`,
          )
          .all(rule) as Array<{ id: number }>
      ).map((row) => Number(row.id));
      initial = paperLookProgress(db, resolved, rule);
    } finally {
      db.close();
    }
  }

  if (!pending.length) {
    return { checked: 0, held: 0, free: 0, stopped: false, looked: initial.looked, all: initial.all };
  }

  const limit = opts.max ?? pending.length;
  let checked = 0;
  let held = 0;
  let free = 0;
  let stopped = false;
  let looked = initial.looked;
  let all = initial.all;

  activeLooks.set(resolved, (activeLooks.get(resolved) ?? 0) + 1);
  const rules = activeLookRules.get(resolved);
  if (rules) rules.push(rule);
  else activeLookRules.set(resolved, [rule]);
  const batch = writer(resolved);
  try {
    for (const id of pending) {
      if (opts.signal?.aborted || checked >= limit) {
        stopped = checked < pending.length;
        break;
      }
      await breathe();
      if (opts.signal?.aborted) {
        stopped = true;
        break;
      }

      let outcome: { state: "held" | "free"; changed: boolean; progress: PaperLookProgress } | null = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          outcome = batch.write((db) => {
            const doc = db
              .prepare("SELECT id, name, text FROM documents WHERE id = ? AND hash NOT LIKE 'commit:%'")
              .get(id) as { id: number; name: string; text: string } | undefined;
            if (!doc) return { state: "free" as const, changed: false, progress: paperLookProgress(db, resolved, rule) };
            const res = checkPaperIn(db, Number(doc.id), doc.name, doc.text, {
              rule,
              overwriteWords: true,
              ...(opts.now ? { now: opts.now } : {}),
            });
            return { state: res.state, changed: res.changed, progress: paperLookProgress(db, resolved, rule) };
          });
          break;
        } catch (error) {
          if (opts.retryBusy && error instanceof BusyError && attempt < 4 && !opts.signal?.aborted) {
            await waitBriefly(50, opts.signal);
            continue;
          }
          throw error;
        }
      }
      if (!outcome) {
        stopped = true;
        break;
      }
      looked = outcome.progress.looked;
      all = outcome.progress.all;
      if (outcome.changed) {
        checked += 1;
        if (outcome.state === "held") held += 1;
        else free += 1;
        opts.onProgress?.({ going: true, looked, all });
      }
    }
    if (opts.signal?.aborted) stopped = checked < pending.length;
  } finally {
    batch.close();
    const nextCount = (activeLooks.get(resolved) ?? 1) - 1;
    if (nextCount <= 0) {
      activeLooks.delete(resolved);
      activeLookRules.delete(resolved);
    } else {
      activeLooks.set(resolved, nextCount);
      const list = activeLookRules.get(resolved);
      if (list) {
        const idx = list.lastIndexOf(rule);
        if (idx >= 0) list.splice(idx, 1);
      }
    }
  }

  return { checked, held, free, stopped, looked, all };
}

/**
 * Inspects a twin read-only without ever calling `openTwin` or `upgradeTwin`.
 * Returns `"ready"` only for a current-format own twin with unchecked papers and `paper_holds` present.
 */
function inspectForLook(home: string, rule = PAPER_HOLD_RULE): "ready" | "up_to_date" | "older" | "skip" {
  const file = twinDbPath(home);
  if (!fs.existsSync(file)) return "skip";
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true, timeout: BUSY_WAIT_MS });
    const appId = Number((db.prepare("PRAGMA application_id").get() as { application_id: number }).application_id);
    if (appId !== TWIN_APPLICATION_ID) return "skip";
    const format = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
    if (format > TWIN_FORMAT) return "skip";
    if (upgradeHeld(home, format)) return "skip";
    const hasMeta = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'twin_meta'").get();
    if (!hasMeta || getMeta(db, "mode") !== "own") return "skip";
    if (format < TWIN_FORMAT) return "older";
    const hasHolds = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'paper_holds'").get();
    if (!hasHolds) return "skip";
    const progress = paperLookProgress(db, home, rule);
    return progress.looked < progress.all ? "ready" : "up_to_date";
  } catch {
    return "skip";
  } finally {
    if (db?.isOpen) db.close();
  }
}

/** Whether `home` is a current-format own twin with unchecked papers, checked read-only without upgrading. */
export function isPaperLookReady(home: string, rule = PAPER_HOLD_RULE): boolean {
  return inspectForLook(home, rule) === "ready";
}

/**
 * Starts the first look cooperatively after the server opens without blocking startup.
 * Skips absent twins, mirrors, unupgraded/older twins, gone-back twins, and twins with no unchecked papers
 * without calling `openTwin`/`upgradeTwin` or taking a write lock.
 * Calling `stop()` aborts between papers and waits for clean shutdown.
 */
export function startPaperLook(home: string, opts: { rule?: string; onOlder?: () => void } = {}): { stop: () => Promise<void> } {
  const ac = new AbortController();
  const rule = opts.rule ?? PAPER_HOLD_RULE;
  const run = (async () => {
    await breathe();
    if (ac.signal.aborted) return;
    const state = inspectForLook(home, rule);
    if (state === "older") {
      opts.onOlder?.();
      return;
    }
    if (state !== "ready" || ac.signal.aborted) return;
    try {
      await checkPapers(home, { rule, signal: ac.signal, retryBusy: true });
    } catch {
      // Stopped, busy, mirror, or removed during shutdown; the next start continues.
    }
  })();
  return {
    stop: async () => {
      ac.abort();
      await run;
    },
  };
}

/** What the owner says of one paper takes the place of what was said of it before, by them or by its words. */
function choose(home: string, paper: number | string, state: "held" | "free"): { link: string; held: string | null } {
  const id = Number(/^(?:sosia:document\/)?(\d+)$/.exec(String(paper))?.[1] ?? Number.NaN);
  return write(home, (db: DatabaseSync) => {
    // A commit's record is kept as a document too, and is no paper.
    if (!Number.isInteger(id) || !db.prepare("SELECT 1 FROM documents WHERE id = ? AND hash NOT LIKE 'commit:%'").get(id)) throw new DecisionError("not_found", `There is no paper ${String(paper)}`);
    db.prepare(
      `INSERT INTO paper_holds (document_id, state, "by", reason, rule, looked_at) VALUES (?, ?, 'owner', ?, NULL, ?)
       ON CONFLICT (document_id) DO UPDATE SET state = excluded.state, "by" = excluded."by", reason = excluded.reason, rule = excluded.rule, looked_at = excluded.looked_at`,
    ).run(id, state, state === "held" ? "owner" : null, new Date().toISOString());
    holdPapersAgain(db);
    return { link: `sosia:document/${id}`, held: documentHeld(db, id) };
  });
}

/** Nothing of this paper, or of a copy of it, is read, searched, shown or used until it is let go. */
export const holdPaper = (home: string, paper: number | string) => choose(home, paper, "held");

/** It may be read and used again. `held` still says why when it waits as a copy of another paper that is held. */
export const releasePaper = (home: string, paper: number | string) => choose(home, paper, "free");
