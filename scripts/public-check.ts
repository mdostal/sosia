// What scripts/check-public and scripts/check-licences look for. See docs/going-public.md.
//
// A hit names the file, the line and the rule, never the value it found:
// the report itself must be safe to paste into a public pull request.
import fs from "node:fs";

export type Rule = "home-path" | "private-host" | "private-key" | "api-key" | "email" | "private-word";
export interface Hit {
  file: string;
  line: number;
  rule: Rule;
  commit?: string;
}
export interface ScanOptions {
  /** The owner's own words, read from SOSIA_PRIVATE_WORDS. Never from the repo. */
  privateWords: string[];
  /** A commit message: a trailer's address (Co-authored-by and the like) is as public as the author's. */
  commitMessage?: boolean;
}

const TRAILER = /^\s*(?:co-authored-by|signed-off-by|reviewed-by|acked-by|helped-by):/i;

/** Home folder names that stand for "yours", not for anybody. */
const PLACEHOLDER_USERS = new Set(["user", "username", "you", "yourname", "your-name", "name", "me", "someone", "example"]);
/** npm tags, which read like a login at a machine: `npx tool` then an at sign and `latest`. */
const PACKAGE_TAGS = new Set(["latest", "next", "beta", "alpha", "canary", "rc", "dev", "main"]);
/** Domains made for examples (RFC 2606, RFC 6761) and addresses nobody reads. */
const EXAMPLE_DOMAIN = /(?:^|\.)(?:example\.(?:com|org|net)|example|test|invalid|localhost|users\.noreply\.github\.com)$/i;
const NOBODY = /^no-?reply$/i;

const HOME = /(?<![\w.~$-])(?:\/(?:home|Users)\/|[A-Za-z]:\\Users\\)([A-Za-z0-9._-]+)/g;
const PRIVATE_NAME = /(?<![\w.-])(?:[A-Za-z0-9-]+\.)+(?:local|lan|internal|intranet|corp|localdomain|home\.arpa|ts\.net)(?![\w-]|\.[A-Za-z0-9])/gi;
const PRIVATE_IP = /(?<![\d.])(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|169\.254(?:\.\d{1,3}){2}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.\d{1,3}){2})(?!\.?\d)/g;
const USER_AT_HOST = /(?<![\w.%+@/-])[A-Za-z0-9._-]{2,}@([A-Za-z][A-Za-z0-9-]+)(?![\w@/-]|\.[A-Za-z0-9])/g;
const EMAIL = /(?<![\w.%+-])([A-Za-z0-9._%+-]+)@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})/g;
const PRIVATE_KEY = /-----BEGIN[A-Z ]* PRIVATE KEY(?: BLOCK)?-----/;
const KEY_SHAPES = [
  /\bgh[pousr]_[A-Za-z0-9]{36,}/, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{22,}/,
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/, // Anthropic, OpenAI and the like
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, // AWS
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/, // Slack
  /\bAIza[0-9A-Za-z_-]{35}/, // Google
  /\bglpat-[A-Za-z0-9_-]{20,}/, // GitLab
  /\bnpm_[A-Za-z0-9]{36}\b/,
  /\b[rs]k_live_[A-Za-z0-9]{16,}/, // Stripe
];
const KEY_ASSIGNED = /(?:api[_-]?key|secret|token|passw(?:or)?d)["']?\s*[:=]\s*["']([A-Za-z0-9_\-+/=]{24,})["']/gi;

/** A copyright notice names its holder on purpose. */
const COPYRIGHT = /^\s*(?:copyright\b|\(c\)|©)/i;

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function lineRules(text: string, words: RegExp | undefined, trailer = false): Rule[] {
  const rules = new Set<Rule>();
  for (const [, user] of text.matchAll(HOME)) if (!PLACEHOLDER_USERS.has(user!.toLowerCase())) rules.add("home-path");
  if (PRIVATE_NAME.test(text) || PRIVATE_IP.test(text)) rules.add("private-host");
  PRIVATE_NAME.lastIndex = PRIVATE_IP.lastIndex = 0;
  for (const [, host] of text.matchAll(USER_AT_HOST)) if (!PACKAGE_TAGS.has(host!.toLowerCase())) rules.add("private-host");
  if (PRIVATE_KEY.test(text)) rules.add("private-key");
  if (KEY_SHAPES.some((shape) => shape.test(text))) rules.add("api-key");
  for (const [, value] of text.matchAll(KEY_ASSIGNED)) if (/\d/.test(value!) && /[A-Za-z]/.test(value!)) rules.add("api-key");
  if (!trailer) for (const [, local, domain] of text.matchAll(EMAIL)) if (!EXAMPLE_DOMAIN.test(domain!) && !NOBODY.test(local!)) rules.add("email");
  if (words?.test(text) && !COPYRIGHT.test(text)) rules.add("private-word");
  return [...rules];
}

const wordPattern = (words: string[]) => (words.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "iu") : undefined);

/** Every hit in one file's text, one per line and rule. */
export function scanText(file: string, text: string, options: ScanOptions): Hit[] {
  const words = wordPattern(options.privateWords);
  return text.split("\n").flatMap((line, i) => lineRules(line, words, options.commitMessage === true && TRAILER.test(line)).map((rule) => ({ file, line: i + 1, rule })));
}

/**
 * Every hit in the lines a commit added, from
 * `git log -p --unified=0 --format=%x00commit %H`.
 */
export function scanDiff(log: string, options: ScanOptions): Hit[] {
  const words = wordPattern(options.privateWords);
  const hits: Hit[] = [];
  let commit = "";
  let file: string | undefined;
  let line = 0;
  for (const text of log.split("\n")) {
    if (text.startsWith("\0commit ")) [commit, file] = [text.slice(8).trim(), undefined];
    else if (text.startsWith("+++ ")) file = text === "+++ /dev/null" ? undefined : text.slice(4).replace(/^b\//, "");
    else if (text.startsWith("@@ ")) line = Number(/\+(\d+)/.exec(text)?.[1] ?? 0);
    else if (text.startsWith("+") && file !== undefined) {
      for (const rule of lineRules(text.slice(1), words)) hits.push({ commit, file, line, rule });
      line++;
    }
  }
  return hits;
}

/**
 * The owner's private words: names of people, companies and machines that
 * must never be public. They live in a file outside the repo, named by
 * SOSIA_PRIVATE_WORDS, one per line; a list in the repo would be the leak.
 */
export function readPrivateWords(env: Record<string, string | undefined>): string[] {
  const file = env.SOSIA_PRIVATE_WORDS;
  if (!file) return [];
  if (!fs.existsSync(file)) throw new Error("SOSIA_PRIVATE_WORDS names a file that does not exist");
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .map((word) => word.trim())
    .filter((word) => word && !word.startsWith("#"));
}

/**
 * The history hits the owner has seen, from the table in docs/going-public.md:
 * `| commit | file | rule |`, the commit at least 7 characters of its hash.
 */
export function listedInGoingPublic(markdown: string): (hit: Hit) => boolean {
  const rows = [...markdown.matchAll(/^\|\s*`?([0-9a-f]{7,40})`?\s*\|\s*`?([^|`]+?)`?\s*\|\s*`?([a-z-]+)`?\s*\|/gm)].map(([, commit, file, rule]) => ({ commit: commit!, file: file!, rule: rule! }));
  return (hit) => rows.some((row) => hit.commit?.startsWith(row.commit) && row.file === hit.file && row.rule === hit.rule);
}

const SHIPS = (id: string) => id === "MIT" || id === "ISC" || id === "Apache-2.0" || id === "0BSD" || /^BSD-\d-Clause/.test(id);
const DEV_ONLY = (id: string) => SHIPS(id) || id === "MPL-2.0";
/** A font from Fontsource may also be OFL-1.1: the window bundles it, with OFL.txt beside its files. */
const FONT = (id: string) => SHIPS(id) || id === "OFL-1.1";
const isFont = (name: string) => name.startsWith("@fontsource/");

function allowed(expression: string, ok: (id: string) => boolean) {
  const alternatives = expression.replace(/[()]/g, " ").split(/\s+OR\s+/);
  return alternatives.some((alternative) => alternative.split(/\s+AND\s+/).every((id) => ok(id.trim())));
}

interface Lock {
  packages?: Record<string, { license?: unknown; dev?: boolean; link?: boolean }>;
}

/**
 * Every dependency in package-lock.json whose licence does not fit an MIT app:
 * what ships may be MIT, ISC, BSD or Apache-2.0; tools used only in
 * development may also be MPL-2.0; a font from @fontsource/ may also be OFL-1.1.
 */
export function checkLicences(lock: Lock): string[] {
  const problems: string[] = [];
  for (const [where, entry] of Object.entries(lock.packages ?? {})) {
    if (!where.includes("node_modules/") || entry.link) continue;
    const name = where.slice(where.lastIndexOf("node_modules/") + "node_modules/".length);
    const licence = typeof entry.license === "string" ? entry.license.trim() : "";
    const dev = entry.dev === true;
    if (licence && allowed(licence, dev ? DEV_ONLY : isFont(name) ? FONT : SHIPS)) continue;
    problems.push(`${name}: ${licence || "no licence"} ${dev ? "is used in development" : "ships with the app"}`);
  }
  return problems;
}

/** Code built into what ships beside the app may also be given away with no condition at all, or under Pillow's MIT-CMU, which asks for its notice like MIT. */
const BUILT_IN = (id: string) => SHIPS(id) || id === "MIT-0" || id === "MIT-CMU" || id === "LicenseRef-Public-Domain";

interface VendorLicences {
  file: string;
  licence?: unknown;
  build?: { notices?: { name?: unknown; licence?: unknown; file?: unknown }[] };
}

/**
 * Every manifest in vendor/ whose licence may not ship with an MIT app (what
 * ships beside the app, rt-89), by the same rule as a dependency that ships,
 * and every piece of somebody else's code in a built program that may not, or
 * that has no notice. That the notices are complete is checked against the
 * source when it is built (noticesOf in scripts/vendor.ts).
 */
export function checkVendorLicences(manifests: VendorLicences[]): string[] {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return manifests.flatMap(({ file, licence, build }) => {
    const id = text(licence);
    const problems = id && allowed(id, SHIPS) ? [] : [`${file}: ${id || "no licence"} ships beside the app`];
    if (!build) return problems;
    if (!build.notices?.length) return [...problems, `${file}: a built program without notices of the code inside it`];
    for (const notice of build.notices) {
      const name = text(notice.name) || "unnamed code";
      const inner = text(notice.licence);
      if (!inner || !allowed(inner, BUILT_IN)) problems.push(`${file}: ${name}: ${inner || "no licence"} ships beside the app`);
      if (!text(notice.file)) problems.push(`${file}: ${name}: no notice`);
    }
    return problems;
  });
}
