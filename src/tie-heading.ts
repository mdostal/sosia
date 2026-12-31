// Which job a line of a paper stands under (rt-57), decided by code and never by
// a model. A model may offer "this was used at that job"; rt-58 keeps it only
// when endsNamed says that the paper itself names both.
//
// A wrong yes puts a thing at a job where it was never used, a wrong no costs
// one tie. So a line that may be another job, a title or another column ends
// the search, and what is not clear is no. docs/ARCHITECTURE.md, "Which job a
// line stands under", has the rule in words.
//
// Pure: no database, nothing kept. Lines are counted from 1, as findPassage
// (src/material/suggest.ts) gives them.
import { careerNodeKey } from "./graph/index.ts";
import type { CareerNodeKind } from "./graph/schema.ts";
import { foldText } from "./graph/text-key.ts";
import { datesInText } from "./material/dates-in-text.ts";
import type { Tie } from "./ties.ts";

/** The titles that end a job's reach. English first; a new language brings its own test rows. A title may have words before it ("Technical skills") and may join two ("Skills & tools"). */
export const SECTION_TITLES: readonly string[] = [
  "Skills", "Skill set", "Competencies", "Expertise", "Strengths", "Proficiencies", "Qualifications", "Technologies", "Tech stack", "Stack", "Tools", "Software",
  "Education", "Training", "Courses", "Coursework", "Studies",
  "Certificates", "Certifications", "Licenses", "Licences", "Awards", "Honors", "Honours",
  "Summary", "Profile", "Objective", "About", "About me", "Overview",
  "Languages", "Interests", "Hobbies", "Activities", "Volunteering", "Memberships", "Affiliations", "References", "Publications", "Patents", "Talks", "Contact", "Links",
  "Experience", "Employment", "Work history", "Career", "Projects", "Portfolio", "Clients", "Other", "Miscellaneous", "Additional information",
];
/** How many lines below its heading a line may stand. */
export const HEADING_REACH = 60;
/** The longest heading put before the next part of a paper. */
const MAX_CARRIED = 300;

// ---- Words ----

const list = (words: string): ReadonlySet<string> => new Set(words.split(" "));
const clean = (line: string): string => line.replace(/\u00ad/g, "").normalize("NFKC");
/** Words, as keyTokens (graph/text-key.ts) cuts them, so "C++" is not "C"; here with their places. */
const WORD = /\.?[\p{L}\p{N}](?:[\p{L}\p{N}\p{M}+#.]*[\p{L}\p{N}\p{M}+#])?/gu;
const wordsOf = (text: string): string[] => text.match(WORD) ?? [];

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|spring|summer|autumn|fall|winter)\\.?";
const YEAR = "(?:(?:19|20)\\d{2}|'\\d{2})(?!\\d)";
const WHEN = `(?:${MONTH},? ?|\\d{1,2} ${MONTH},? ?|\\d{1,2}[/.-])?${YEAR}(?:[-/]\\d{2}(?!\\d))?`;
const RANGE = `(?:${WHEN}|${MONTH}) ?(?:-|–|—|\\bto\\b|\\buntil\\b|\\bthrough\\b) ?(?:${WHEN}|'?\\d{2}\\b|present\\b|now\\b|today\\b|current\\b|ongoing\\b)|\\bsince ${WHEN}|${WHEN} ?[-–—]\\s*$`;
const RANGES = new RegExp(`(?<![\\p{L}\\d])(?:${RANGE})`, "giu");
const rangesIn = (text: string): number => text.match(RANGES)?.length ?? 0;
const hasRange = (text: string): boolean => rangesIn(text) > 0;
/** "3 years 5 months", as LinkedIn writes it after the dates. */
const LENGTH = /\b\d{1,2} (?:yrs?|years?|mos?|months?)\b/gi;
const DATES = new RegExp(`(?<![\\p{L}\\d])(?:${RANGE}|${WHEN})(?![\\p{L}\\d])`, "giu");
/** Where a date stood, for segmentsOf. */
const DATE = "\u0001";

/** Small words that may stand beside a title or a firm without being part of its name. */
const BESIDE = list("at for with in as the and from to a an by on i we my our was were is");
const MONTHS = new RegExp(`^${MONTH}$`, "i");
const LEGAL = /^(?:inc|incorporated|llc|llp|ltd|limited|corp|corporation|co|company|plc|gmbh|ag|sa|bv|pty)$/i;
/** What parts a heading: "Clerk, Tern Council (2005)", "Clerk at Tern Council". A bare hyphen is part of a word. */
const BREAK = /[,|()[\]\t•·@:;/&*_#]|\s[-–—]|[-–—]\s|[–—]|\.\s| {3,}/;

interface Span { start: number; end: number }

/**
 * Where a text names a thing, as whole words. `alone` says how strictly:
 * "heading": it is a part of its own there, so "Developer" is not in "Senior developer";
 * "firm": no other capital word belongs to it, so "Tern Council" is not in "Tern Council Museum";
 * "thing": the same, looking only at what follows ("SQL" and "SQL Server");
 * "word": it only has to be there.
 */
function placesOf(text: string, kind: CareerNodeKind, name: string, alone: "heading" | "firm" | "thing" | "word"): Span[] {
  const want = careerNodeKey(kind, name).split(" ");
  const words = [...text.matchAll(WORD)].map((m) => ({ said: m[0], key: foldText(m[0]), start: m.index, end: m.index + m[0].length }));
  const found: Span[] = [];
  for (let i = 0; i + want.length <= words.length; i++) {
    if (!want.every((word, n) => words[i + n]!.key === word)) continue;
    const start = words[i]!.start;
    if (alone === "thing" && NOT_USED.test(text.slice(Math.max(0, start - 60), start))) continue;
    let last = i + want.length - 1;
    while ((kind === "employer" || kind === "client") && words[last + 1] && LEGAL.test(words[last + 1]!.said)) last++;
    const end = words[last]!.end;
    /** Whether a neighbour may be more of the name. */
    const joined = (word: (typeof words)[number] | undefined, gap: string, first: boolean): boolean => {
      if (!word || BREAK.test(gap) || alone === "word") return false;
      if (BESIDE.has(word.key) || /^\d+$/.test(word.said) || MONTHS.test(word.said)) return false;
      if (alone === "heading") return true;
      return !first && /^\s+$/.test(gap) && /^\p{Lu}/u.test(word.said);
    };
    const before = words[i - 1];
    // The first word of a sentence has a capital of its own.
    const opens = i === 1 || (i > 1 && /[.!?:]\s/.test(text.slice(words[i - 2]!.end, before!.start)));
    if (alone !== "thing" && joined(before, text.slice(before?.end ?? 0, start), opens)) continue;
    const after = words[last + 1];
    if (joined(after, text.slice(end, after?.start), false)) continue;
    found.push({ start, end });
  }
  return found;
}

// ---- What a line is ----

const BULLET = /^\s*(?:[-–—•·*▪◦‣●○■□➢✓>\uf0b7]|o(?= )|\d{1,2}[.)])\s+(?=\S)/;
const LONE_BULLET = /^[-–—•·*▪◦‣●○■□➢✓\uf0b7o]$/;
const PAGE = /^(?:[-–—]\s*)?(?:page\s*)?\d{1,3}(?:\s*(?:of|\/)\s*\d{1,3})?(?:\s*[-–—])?$/i;
/** A row of a table, or one line with parts. */
const CELLS = /[|\t]/;
/** Space that parts two columns set side by side. */
const GAP = /(?<=\S)(?: {3,}|(?<![.!?:]) {2})(?=\S)/;
const ABBREVIATION = /\b(?:ltd|inc|co|corp|llc|st|jr|sr|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.$/i;
const ROLE = list("developer engineer programmer architect analyst consultant designer manager director administrator officer assistant associate lead leader head chief president founder cofounder owner partner specialist coordinator supervisor technician scientist researcher teacher lecturer professor tutor instructor trainer coach nurse editor writer journalist clerk secretary accountant buyer planner tester operator intern trainee apprentice contractor freelancer advisor adviser agent representative strategist executive cto ceo cfo coo cio");
/** Last words of a firm or a school, for one that is not in capitals. */
const FIRM = list("works council college university school institute academy bank group agency studio museum hospital services systems solutions partners laboratory laboratories");
const JOINING = list("of and the for in at de van la to with on by a an und der");
const IN_JOB = /^(?:(?:key|main|my) )?(?:responsibilities|duties|tasks)$|^(?:(?:key|main|selected) )?(?:achievements|accomplishments|highlights|results):$/i;
/** "Environment: Ledgerline" is said of one job, never of a whole paper. */
const JOB_LABEL = /^(?:environment|built with|reporting to|reports to|team|team size|industry):/i;
const PLACE = /^\p{Lu}[\p{L} .'-]*(?:, \p{Lu}[\p{L} .'-]*){1,2}$|^\p{Lu}.* area$/iu;
const NOT_USED = /\b(?:never|not|without|no)(?:\s+[\p{L}]+){0,2}\s+$/iu;
/** A sentence about another place: "Used it at Tern Council." */
const ELSEWHERE = /\b(?:at|for|with)\s+(?:the\s+)?\p{Lu}/u;
/** A word that says something was done, so "- Introduced Ledgerline" is more than a name. */
const DID = /(?:ed|ing)$|^(?:built|ran|led|kept|wrote|made|used|taught|set|cut|grew|sold|won|brought|rebuilt|drew)$/i;
/** Ends that show the sentence goes on in the next line. */
const GOES_ON = /(?:,|\b(?:of|and|the|for|in|at|to|with|on|by|a|an|or|from|into|using|via|as|our|their|its))$/i;

const TITLES: ReadonlySet<string> = new Set(SECTION_TITLES.map((title) => title.toLowerCase()));
/** Whether these words are a section title. `whole`: nothing but titles, with no other words before them. */
function isSection(words: string, whole = false): boolean {
  // "S K I L L S"
  const text = /^(?:\p{L} ){3,}\p{L}$/u.test(words) ? words.replaceAll(" ", "") : words;
  const parts = text.toLowerCase().split(/\s*(?:&|\/|,|\band\b)\s*/).filter(Boolean);
  if (whole) return parts.length > 0 && parts.every((part) => TITLES.has(part));
  return parts.some((part) => {
    const said = part.split(/\s+/);
    return said.length <= 4 && said.some((_, i) => TITLES.has(said.slice(i).join(" ")));
  });
}
const SECTION_INSIDE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${SECTION_TITLES.flatMap((title) => [title, title.toUpperCase()]).join("|")})(?![\\p{L}\\p{N}])`, "u");

/** The line without marks around it, and without what stands in another column; dates at the right belong to it. */
function sayingOf(line: string): { text: string; bullet: boolean; indent: number } {
  const bullet = BULLET.exec(line);
  const [first = "", ...others] = line.slice(bullet?.[0].length ?? 0).trim().split(GAP);
  const dates = others.filter((cell) => cell.replace(DATES, "").trim() === "");
  const text = [first, ...dates].join("\t").replace(/^[#*_>\s]+|[*_#\s]+$/g, "");
  return { text, bullet: bullet !== null, indent: line.length - line.trimStart().length };
}

const segmentsOf = (text: string): string[] =>
  text.replace(DATES, ` | ${DATE} | `).replace(LENGTH, "|").split(/\s*[|,;:()[\]\t•·@]\s*|\s[-–—/]\s|\s?[–—]\s?|\s+at\s+/i).map((part) => part.trim()).filter(Boolean);
function isRole(segment: string): boolean {
  const words = wordsOf(segment).map((word) => word.toLowerCase()).filter((word) => !/^(?:i{1,3}|\d+)$/.test(word));
  if (!words.length || words.length > 5) return false;
  if (/^(?:head|director|president|chief|vp|manager|lead)$/.test(words[0]!) && words[1] === "of") return true;
  return ROLE.has(words.at(-1)!) && !words.some((word) => BESIDE.has(word));
}

/** "head": a line that may name a job, a firm or a title, and which of the three things a heading has it brings. */
type Shape = { is: "blank" | "body" | "end" } | { is: "head"; date: boolean; role: boolean; other: boolean };

function shapeOf(line: string, names: readonly string[] = []): Shape {
  const { text, bullet } = sayingOf(line);
  if (!line.trim() || LONE_BULLET.test(line.trim()) || PAGE.test(line.trim())) return { is: "blank" };
  const words = wordsOf(text);
  // A ruler or a fence: something else begins.
  if (!words.length) return { is: "end" };
  if (words.length > 16) return { is: "body" };
  const bare = text.replace(/\s*:$/, "");
  if (isSection(bare, true)) return { is: "end" };
  if (IN_JOB.test(text) || IN_JOB.test(bare)) return { is: "body" };

  const segments = segmentsOf(text);
  const roles = segments.filter(isRole);
  const head: Shape = { is: "head", date: segments.includes(DATE), role: roles.length > 0, other: segments.some((part) => part !== DATE && !isRole(part) && wordsOf(part).some((word) => !JOINING.has(word.toLowerCase()))) };
  if (hasRange(text)) return head;
  if (JOB_LABEL.test(text)) return { is: "body" };
  const isNamed = names.some((name) => foldText(segments[0] ?? "") === foldText(clean(name).trim()));
  // "Technical skills" is a title, "Gullwing Software" may be the firm.
  if (!bullet && !head.role && !isNamed && isSection(bare)) return { is: "end" };
  if (bullet) return head.role && segments.length > 1 && words.length <= 8 ? head : { is: "body" };
  if (/^\p{Ll}/u.test(text)) return { is: "body" };
  if (/[.!?…]$/.test(text) && !ABBREVIATION.test(text)) return { is: "body" };
  if (words.length > 14) return { is: "body" };
  if (head.date || head.role || words.length <= 2 || (words.length <= 5 && FIRM.has(words.at(-1)!.toLowerCase()))) return head;
  if (words.every((word) => !/^\p{Ll}/u.test(word) || JOINING.has(word))) return head;
  return isNamed ? head : { is: "body" };
}

/** A paper with its lines read. Every line number is from 1. */
class Paper {
  readonly lines: readonly string[];
  constructor(lines: readonly string[]) {
    this.lines = lines;
  }
  line(at: number): string {
    return clean(this.lines[at - 1] ?? "");
  }
  empty(at: number): boolean {
    return shapeOf(this.line(at)).is === "blank";
  }

  /** What the line is, also from the lines around it. `asked`: it is the passage itself, which may stand alone on its page. */
  shape(at: number, names?: readonly string[], asked = false): Shape {
    const line = this.line(at);
    const shape = shapeOf(line, names);
    if (shape.is === "blank" || shape.is === "end") return shape;
    const { text, bullet } = sayingOf(line);
    // "Skills: Ledgerline, SQL": under every job in some papers, once for all of them in others.
    const label = /^([^:]{2,40}):\s*\S/.exec(text)?.[1];
    if (label && isSection(label)) return this.underEachJob(label) ? { is: "body" } : { is: "end" };
    if (hasRange(text)) return shape;
    if (shape.is === "head" && at > 1) {
      const before = this.line(at - 1);
      if (GOES_ON.test(before.trim()) && shapeOf(before).is === "body") return { is: "body" };
    }
    if (shape.is === "body" && this.leavesBullets(at)) return { is: "end" };
    // A title that names no work.
    if (!asked && shape.is === "body" && !bullet && wordsOf(text).length <= 5 && !/[.!?…]$/.test(text) && this.empty(at - 1) && this.empty(at + 1)) {
      return { is: "head", date: false, role: false, other: true };
    }
    return shape;
  }

  /** A line of its own after a list of bullets is the start of something else, unless a bullet goes on in it. */
  private leavesBullets(at: number): boolean {
    const goesOn = (n: number): boolean => /^\s*\p{Ll}/u.test(this.line(n)) || GOES_ON.test(this.line(n - 1).trim());
    if (BULLET.test(this.line(at)) || JOB_LABEL.test(this.line(at).trim()) || goesOn(at)) return false;
    let above = at - 1;
    while (above >= 1 && this.empty(above)) above--;
    while (above > 1 && !BULLET.test(this.line(above)) && goesOn(above)) above--;
    return BULLET.test(this.line(above));
  }

  /** Whether this label stands between two dated jobs somewhere, so it belongs to each job and not to the whole paper. */
  private underEachJob(label: string): boolean {
    const job = (at: number): boolean | null => {
      const text = this.line(at);
      if (isSection(sayingOf(text).text.replace(/\s*:.*$/, "")) || /\b(?:b\.?sc|b\.?a|m\.?sc|m\.?a|mba|phd|degree|diploma|bachelor|master|college|university|school|institute|academy|certificate|certified)\b/i.test(text)) return null;
      const isRoleLine = (n: number): boolean => { const shape = shapeOf(this.line(n)); return shape.is === "head" && shape.role; };
      return shapeOf(text).is === "head" && hasRange(text) && [at - 1, at, at + 1].some(isRoleLine);
    };
    const meets = (at: number, step: 1 | -1, most: number): boolean => {
      for (let i = at + step, seen = 0; i >= 1 && i <= this.lines.length && seen < most; i += step) {
        if (this.empty(i)) continue;
        seen++;
        const is = job(i);
        if (is !== false) return is === true;
      }
      return false;
    };
    const start = label.toLowerCase();
    return this.lines.some((line, i) => line.toLowerCase().includes(start) && sayingOf(clean(line)).text.toLowerCase().startsWith(`${start}:`) && meets(i + 1, -1, HEADING_REACH) && meets(i + 1, 1, 3));
  }

  /** Whether a line is the town below a LinkedIn job: under dates with their length ("3 yrs 5 mos"), and a title and a firm over those. */
  private townUnder(at: number, known: readonly string[]): boolean {
    const { text } = sayingOf(this.line(at));
    if (!PLACE.test(text) || this.line(at - 1).search(LENGTH) < 0 || known.some((name) => placesOf(text, "employer", name, "word").length > 0)) return false;
    const has = { date: false, role: false, other: false };
    let i = at - 1;
    for (; i >= 1; i--) {
      const shape = this.shape(i, known);
      if (shape.is !== "head") break;
      if (i === at - 1 && !shape.date) return false;
      if ((shape.date && has.date) || (shape.role && has.role) || (shape.other && has.other)) return false;
      has.date ||= shape.date;
      has.role ||= shape.role;
      has.other ||= shape.other;
    }
    return has.date && has.role && has.other;
  }

  /** The lines of the heading over a line, top first, or null. `known`: names that end the reach when a line on the way has them and the heading has not. */
  headingOver(at: number, known: readonly string[]): number[] | null {
    const passed: number[] = [];
    let bottom = Math.min(at, this.lines.length + 1) - 1;
    for (; bottom >= 1 && at - bottom <= HEADING_REACH; bottom--) {
      const shape = this.shape(bottom, known);
      if (shape.is === "end") return null;
      if (shape.is === "head") break;
      if (shape.is === "body") passed.push(bottom);
    }
    if (bottom < 1 || at - bottom > HEADING_REACH) return null;

    // A heading has a date, a title and a firm, each once: a second one is the job above.
    const has = { date: false, role: false, other: false };
    const block: number[] = [];
    const parts = ["date", "role", "other"] as const;
    const next = (from: number): number => {
      if (!this.empty(from - 1)) return from - 1;
      // Markdown sets an empty line between a title and the smaller one below it.
      const [upper, lower] = [/^#+/.exec(this.line(from - 2))?.[0].length, /^#+|^[*_](?!\s)/.exec(this.line(from))?.[0]];
      return upper && lower && (lower[0] !== "#" || lower.length > upper) ? from - 2 : 0;
    };
    let i = bottom;
    const town = this.townUnder(bottom, known);
    if (town) i = next(i);
    for (; i >= 1 && at - i <= HEADING_REACH; i = next(i)) {
      const shape = this.shape(i, known);
      if (shape.is !== "head" || parts.some((part) => shape[part] && has[part])) break;
      for (const part of parts) has[part] ||= shape[part];
      block.unshift(i);
    }
    if (town) block.push(bottom);
    // The firm on top may be the last line of the heading above, when that one has no other firm.
    const top = this.shape(block[0]!, known);
    if (block.length > 1 && top.is === "head" && top.other && !top.role && !top.date) {
      const job = { date: false, role: false };
      for (; i >= 1; i--) {
        const above = this.shape(i, known);
        if (above.is !== "head" || above.other || (above.date && job.date) || (above.role && job.role)) {
          if (above.is === "head" && above.other) job.date = job.role = false;
          break;
        }
        job.date ||= above.date;
        job.role ||= above.role;
      }
      if (job.date || job.role) block.shift();
    }

    // Jobs that are bullets themselves: another bullet as far to the left is the next one.
    const last = this.line(block.at(-1)!);
    const indent = sayingOf(last).indent;
    if (BULLET.test(last) && passed.some((n) => BULLET.test(this.line(n)) && sayingOf(this.line(n)).indent <= indent)) return null;

    const heading = block.map((n) => sayingOf(this.line(n)).text).join("\n");
    const isIn = (text: string, name: string): boolean => placesOf(text, "employer", name, "word").length > 0;
    return known.some((name) => !isIn(heading, name) && passed.some((n) => isIn(this.line(n), name))) ? null : block;
  }
}

/** The nearest line above line `at` that is a heading and names one of these employers or roles, when it still reaches; otherwise null. */
export function headingAbove(lines: string[], at: number, names: readonly string[]): string | null {
  const paper = new Paper(lines);
  const block = paper.headingOver(at, names);
  const line = block?.findLast((n) => names.some((name) => placesOf(sayingOf(paper.line(n)).text, "employer", name, "heading").length > 0));
  return line === undefined ? null : lines[line - 1]!;
}

/**
 * The job heading, all its lines, that reaches into a part of a paper that
 * starts at line `at`; null when none does. For partsOf, before anybody read
 * which names the paper has: so it goes by form, and proves nothing by itself.
 */
export function headingInto(lines: string[], at: number): string | null {
  const paper = new Paper(lines);
  let first = at;
  while (first <= lines.length && paper.empty(first)) first++;
  if (first > lines.length || paper.shape(first, [], true).is !== "body") return null;
  const block = paper.headingOver(first, []);
  if (!block || !block.some((n) => { const shape = paper.shape(n); return shape.is === "head" && (shape.date || shape.role); })) return null;
  const heading = block.map((n) => lines[n - 1]!).join("\n");
  return heading.length <= MAX_CARRIED ? heading : null;
}

/**
 * Whether lines `from` to `to` of a paper name both ends of the tie: both on
 * one line, or one in a heading that reaches the line with the other. What the
 * tie says to tell its far end apart (employer, giver, number, start) has to be
 * there as well. `others`: further employers and roles known from this paper;
 * a line that names one ends a heading's reach.
 */
export function endsNamed(lines: string[], from: number, to: number, tie: Tie, others: readonly string[] = []): boolean {
  const paper = new Paper(lines);
  type Name = { kind: CareerNodeKind; name: string; near: boolean };
  const employer = (name: string | undefined, near: boolean): Name[] => (name ? [{ kind: "employer", name, near }] : []);
  const far = tie.to;
  const names: Name[] = [
    { kind: tie.kind, name: tie.name, near: true }, ...employer(tie.employer, true),
    { kind: far.kind, name: far.name, near: false }, ...employer(far.employer, false), ...employer(far.issuer, false),
    ...(far.credentialId ? [{ kind: "certification" as const, name: far.credentialId, near: false }] : []),
  ];
  const strict = ({ kind, near }: Name): "heading" | "firm" | "thing" => (kind === "role" ? "heading" : near ? "thing" : "firm");
  /** The start on this text is the tie's, when the tie has one. */
  const starts = (text: string): boolean => {
    if (!far.from) return true;
    const first = [...datesInText(text)].sort()[0];
    return first !== undefined && (first.startsWith(far.from) || far.from.startsWith(first));
  };

  /** One line names everything, and nothing between the names says that they do not belong together. */
  const together = (text: string): boolean => {
    if (rangesIn(text) > 1 || !starts(text)) return false;
    const ends = names.filter((one) => !one.near).map((one) => placesOf(text, one.kind, one.name, strict(one)));
    if (ends.some((places) => !places.length)) return false;
    const own = ends.flat();
    // "Ledgerline" in "Ledgerline Systems" says nothing about Ledgerline; a certificate's name does say its skill.
    const near = names.filter((one) => one.near).map((one) => placesOf(text, one.kind, one.name, strict(one))
      .filter((place) => far.kind === "certification" || !own.some((end) => place.start < end.end && end.start < place.end)));
    if (near.some((places) => !places.length)) return false;
    const all = [...near, ...ends];
    return near[0]!.some((place) => {
      const closest = all.map((places) => places.reduce((a, b) => (Math.abs(b.start - place.start) < Math.abs(a.start - place.start) ? b : a)));
      closest[0] = place;
      const between = text.slice(Math.min(...closest.map((one) => one.start)), Math.max(...closest.map((one) => one.end)));
      const rest = closest.reduce((said, one) => said.replace(text.slice(one.start, one.end), " "), between.replace(GAP, "\u0002"));
      if (rest.includes("\u0002") || SECTION_INSIDE.test(rest)) return false;
      if (!/[.!?]\s+\p{Lu}/u.test(rest)) return true;
      // Two sentences: a long line is a whole paper, and the thing's own sentence may name another place.
      const from = Math.max(...[...text.slice(0, place.start).matchAll(/[.!?]\s+(?=\p{Lu})/gu)].map((m) => m.index + 1), 0);
      const sentence = text.slice(from).split(/(?<=[.!?])\s+(?=\p{Lu})/u).find((part) => part.trim()) ?? "";
      return text.length <= 400 && !ELSEWHERE.test(sentence.replace(tie.name, ""));
    });
  };

  for (let at = Math.max(1, from); at <= Math.min(to, lines.length); at++) {
    const line = paper.line(at);
    if (!line.trim()) continue;
    // A sentence that goes on in the next lines of the passage is one text.
    let text = BULLET.test(line) ? line.replace(BULLET, "") : line.trim();
    for (let next = at + 1; next <= Math.min(to, lines.length); next++) {
      const more = paper.line(next);
      if (!/^\s*\p{Ll}/u.test(more) || BULLET.test(more) || GAP.test(more) || paper.shape(next).is !== "body") break;
      text = /\p{L}\p{Pd}$/u.test(text) ? `${text.slice(0, -1)}${more.trim()}` : `${text} ${more.trim()}`;
    }
    if (together(text)) return true;

    // Under a heading. A bare name, a row of a table and another job's line are not under it.
    if (CELLS.test(line.trim()) || paper.shape(at, names.map((one) => one.name), true).is !== "body") continue;
    const own = sayingOf(line);
    const said = GAP.test(line.slice(own.indent)) ? own.text : text;
    if (own.bullet && !wordsOf(said).some((word) => /^\p{Ll}/u.test(word) && !JOINING.has(word)) && !DID.test(wordsOf(said)[0] ?? "")) continue;
    const missing = names.filter((one) => !placesOf(said, one.kind, one.name, strict(one)).length);
    if (!missing.length) continue;
    const block = paper.headingOver(at, [...missing.map((one) => one.name), ...others]);
    // "Systems developer" under the owner's own name is a headline: a title alone is a job only with its dates.
    if (far.kind === "role" && !far.employer && block && !block.some((n) => { const shape = paper.shape(n); return shape.is === "head" && shape.date; })) continue;
    if (!block || block.some((n) => Math.abs(sayingOf(paper.line(n)).indent - own.indent) > 8)) continue;
    const heads = block.map((n) => sayingOf(paper.line(n)).text);
    // Neither end is in the passage: the heading has to say both on one line.
    if (missing.length === names.length) {
      if (heads.some(together)) return true;
      continue;
    }
    if (missing.every((one) => heads.some((head) => placesOf(head, one.kind, one.name, "heading").length > 0)) && starts(heads.join("\n"))) return true;
  }
  return false;
}
