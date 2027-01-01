// Which job a line of a paper stands under (rt-57), decided by code and never by
// a model. A model may offer "this was used at that job"; rt-58 keeps it only
// when endsNamed says that the paper itself names both.
//
// A wrong yes puts a thing at a job where it was never used, a wrong no costs
// one tie. So a line that may be another job, a title or another column ends
// the search, and what is not clear is no. docs/ARCHITECTURE.md, "Which job a
// line stands under", has the rule in words.
//
// Pure: no database; only the last paper's reading is kept, so that many
// questions about one paper read it once. Lines are counted from 1, as findPassage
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
  "Experience", "Employment", "Work history", "Career", "Projects", "Portfolio", "Clients", "Customers", "Other", "Miscellaneous", "Additional information",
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
/** Work under no employer: the firm above such a title is not its own. */
const OWN_ACCOUNT = /\b(?:freelancer?|self-employed|independent|volunteer|voluntary)\b/i;
/** Sections that list firms, and the ones that hold jobs. */
const LISTS_FIRMS = /\b(?:clients|customers|references|affiliations|memberships)\b/i;
const HOLDS_JOBS = /experience|employment|career|history/i;
/** A number at an end of a line; it may be a page number. */
const NUMBER = /^(?:page\s*)?(\d{1,3})(?:\s*(?:of|\/)\s*\d{1,3})?\s*[-–—|·,:]?\s+(?=\p{L})|[\s|·,:–—-]*(?:\bpage\s*|\bp\.\s*)?\b(\d{1,3})(?:\s*(?:of|\/)\s*\d{1,3})?$/iu;
/** A line that says itself that its number is a page. */
const SAYS_PAGE = /\b(?:page|p\.)\s*\d{1,3}\b/i;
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
/** A section title inside a line. "Software developer" and "Head of Tools" are titles of a job, not of a section. */
const SECTION_INSIDE = new RegExp(`(?<!\\bof )(?<![\\p{L}\\p{N}])(?:${SECTION_TITLES.flatMap((title) => [title, title.toUpperCase()]).join("|")})(?![\\p{L}\\p{N}])(?! (?:[\\p{L}]+ )?(?:${[...ROLE].flatMap((role) => [role, role[0]!.toUpperCase() + role.slice(1), role.toUpperCase()]).join("|")})(?![\\p{L}]))`, "u");

/** The line without marks around it, and without what stands in another column; dates beside it belong to it. */
function sayingOf(line: string): { text: string; bullet: boolean; indent: number; column: number } {
  const bullet = BULLET.exec(line);
  const cells = line.slice(bullet?.[0].length ?? 0).trim().split(GAP);
  const isDate = (cell: string): boolean => cell.replace(DATES, "").trim() === "";
  const first = cells.findIndex((cell) => !isDate(cell));
  const dates = first < 0 ? cells : [...cells.slice(0, first), cells[first]!, ...cells.slice(first + 1).filter(isDate)];
  const text = dates.join("\t").replace(/^[#*_>\s]+|[*_#\s]+$/g, "");
  return { text, bullet: bullet !== null, indent: line.length - line.trimStart().length, column: line.indexOf(cells[Math.max(first, 0)]!) };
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

interface Reading { text: string; bullet: boolean; indent: number; /** Where the words start, after dates at the left. */ column: number; shape: Shape; first: string }

/** The longest line that is read for a heading or two names; a longer one is a whole paper without its line breaks. */
const MAX_LINE = 4000;
const BLANK: Shape = { is: "blank" };
const BODY: Shape = { is: "body" };
const END: Shape = { is: "end" };
const TITLE: Shape = { is: "head", date: false, role: false, other: true };

function read(line: string): Reading {
  if (line.length > MAX_LINE) return { text: line, bullet: false, indent: 0, column: 0, shape: BODY, first: "" };
  const saying = sayingOf(line);
  const { text, bullet } = saying;
  const segments = segmentsOf(text);
  const as = (shape: Shape): Reading => ({ ...saying, shape, first: foldText(segments[0] ?? "") });
  const trimmed = line.trim();
  if (!trimmed || LONE_BULLET.test(trimmed) || PAGE.test(trimmed)) return as(BLANK);
  const words = wordsOf(text);
  // A ruler or a fence: something else begins.
  if (!words.length) return as(END);
  if (words.length > 16) return as(BODY);
  // Only "3 yrs 5 mos", as LinkedIn puts it under an employer.
  if (!wordsOf(text.replace(LENGTH, "")).length) return as(BLANK);
  const bare = text.replace(/\s*:$/, "");
  if (isSection(bare, true)) return as(END);
  if (IN_JOB.test(text) || IN_JOB.test(bare)) return as(BODY);

  const head: Shape = {
    is: "head", date: segments.includes(DATE), role: segments.some(isRole),
    other: segments.some((part) => part !== DATE && !isRole(part) && wordsOf(part).some((word) => !JOINING.has(word.toLowerCase()))),
  };
  if (hasRange(text)) return as(head);
  if (JOB_LABEL.test(text)) return as(BODY);
  if (!bullet && !head.role && isSection(bare)) return as(END);
  if (bullet) return as(head.role && segments.length > 1 && words.length <= 8 ? head : BODY);
  // "eTern" is a name.
  if (/^\p{Ll}(?!\p{Lu})/u.test(text) || (/[.!?…]$/.test(text) && !ABBREVIATION.test(text)) || words.length > 14) return as(BODY);
  if (head.date || head.role || words.length <= 2 || (words.length <= 5 && FIRM.has(words.at(-1)!.toLowerCase()))) return as(head);
  // "Full-time", "Part-time", "Self-employed": a hyphenated tail on a capital word is still one heading word.
  const titleWords = wordsOf(text.replace(/(?<=\p{Lu}\p{L}*)-(?=\p{Ll})/gu, ""));
  return as(titleWords.every((word) => !/^\p{Ll}(?!\p{Lu})/u.test(word) || JOINING.has(word)) ? head : BODY);
}

/** A paper, read once: what holds whatever names are asked for. Every line number is from 1. */
class Paper {
  readonly lines: readonly string[];
  private readonly readings: Array<Reading | undefined> = [];
  private readonly shapes: Array<Shape | undefined> = [];
  private readonly cleaned: Array<string | undefined> = [];
  private readonly keyed: Array<string | undefined> = [];
  private readonly running: ReadonlySet<number>;
  private labels: ReadonlySet<string> | null = null;
  constructor(lines: readonly string[]) {
    this.lines = lines;
    this.running = this.runningLines();
  }
  line(at: number): string {
    return (this.cleaned[at] ??= clean(this.lines[at - 1] ?? ""));
  }
  reading(at: number): Reading {
    return (this.readings[at] ??= read(this.line(at)));
  }
  /** The line's words as careerNodeKey writes them, with a space around each. */
  keys(at: number): string {
    return (this.keyed[at] ??= ` ${wordsOf(this.line(at)).map(foldText).join(" ")} `);
  }
  isRunning(at: number): boolean {
    return this.running.has(at);
  }
  empty(at: number): boolean {
    return this.running.has(at) || this.reading(at).shape.is === "blank";
  }
  /** The first line from `at` on, going by `step`, that is not empty; 0 or one past the end when there is none. */
  full(at: number, step: 1 | -1): number {
    while (at >= 1 && at <= this.lines.length && this.empty(at)) at += step;
    return at;
  }

  /**
   * Headers and footers: lines that come back at the edges of pages, passed over
   * like the page break. With a number they are one when they say "page", when
   * the words are the first line of the paper (the owner's name), or when they
   * stand at form feeds or page marks with a number that goes up: "Project - 2"
   * is none. Without a number they stand at such marks, or are the first line of
   * the paper and come back after an empty line, which is all a PDF leaves of a
   * page break. The lines below that come back with them (a headline, an
   * address) go with them. A line over a title that lacks a firm is an employer.
   */
  private runningLines(): Set<number> {
    const found = new Set<number>();
    const shape = (at: number): Shape => this.reading(at).shape;
    const next = (at: number, step: 1 | -1): number => { do at += step; while (at >= 1 && at <= this.lines.length && shape(at).is === "blank"); return at; };
    const [plain, numbered] = [new Map<string, number[]>(), new Map<string, number[]>()];
    const numbers = new Map<number, number>();
    const put = (places: Map<string, number[]>, words: string, at: number): void => { const there = places.get(words); if (there) there.push(at); else places.set(words, [at]); };
    for (let at = 1; at <= this.lines.length; at++) {
      const line = this.line(at).trim().toLowerCase();
      if (line.length > 160 || !line || BULLET.test(line)) continue;
      put(plain, line, at);
      const number = NUMBER.exec(line);
      const words = number ? line.replace(NUMBER, "").trim() : "";
      if (!number || !words) continue;
      numbers.set(at, Number(number[1] ?? number[2]));
      put(numbered, words, at);
    }
    const top = next(0, 1);
    const topLine = this.line(top).trim().toLowerCase();
    const name = numbers.has(top) ? topLine.replace(NUMBER, "").trim() : topLine;
    const hasJob = (at: number): boolean => {
      const below = next(at, 1);
      const [one, two] = [shape(below), shape(below + 1)];
      return one.is === "head" && !one.other && (one.date || (one.role && two.is === "head" && two.date && !two.other));
    };
    const marked = (at: number): boolean => at === top || this.line(at).includes("\f") || ([1, -1] as const).some((step) => {
      for (let i = at + step; i >= 1 && i <= this.lines.length && shape(i).is === "blank"; i += step) if (this.line(i).includes("\f") || PAGE.test(this.line(i).trim())) return true;
      return false;
    });
    /** Takes the lines, and what stands below each of them as it does below the first. */
    const take = (there: readonly number[], origin: number): void => {
      for (const at of there) {
        found.add(at);
        for (let k = 1; k <= 3 && at !== origin; k++) {
          const line = this.line(at + k).trim();
          const same = shape(at + k);
          if (!line || line !== this.line(origin + k).trim() || same.is === "end" || BULLET.test(line) || (same.is === "head" && same.date)) break;
          found.add(at + k).add(origin + k);
        }
      }
    };
    for (const [words, there] of numbered) {
      const isName = words === name && !there.some(hasJob);
      const goesUp = there.every((at, i) => i === 0 || numbers.get(at)! > numbers.get(there[i - 1]!)!);
      const pages = there.filter((at) => SAYS_PAGE.test(this.line(at)));
      if (isName && goesUp) take(there, top);
      else if (pages.length > 1) take(pages, pages[0]!);
      else if (there.length > 1 && goesUp && there.every(marked)) take(there, there[0]!);
    }
    for (const there of plain.values()) {
      const first = shape(there[0]!);
      if (there.length < 2 || found.has(there[0]!) || first.is !== "head" || first.date || there.some(hasJob)) continue;
      const under = next(top, 1);
      // Duties right under the first line: it is a firm.
      const opens = there[0] === top && !BULLET.test(this.line(under)) && !(shape(under).is === "body" && /[.!?]$/.test(this.line(under).trim()));
      if (there.every(marked) || (opens && there.every((at) => at === top || shape(at - 1).is === "blank"))) take(there, there[0]!);
    }
    return found;
  }

  /** What the line is, also from the lines around it. A title that names no work is "alone": it ends the reach, unless it is the passage itself. */
  shape(at: number): Shape {
    return this.running.has(at) ? BLANK : (this.shapes[at] ??= this.shapeAround(at));
  }
  alone(at: number): boolean {
    const { text, bullet, shape } = this.reading(at);
    return shape.is === "body" && !bullet && text.length < 160 && wordsOf(text).length <= 5 && !/[.!?…]$/.test(text) && this.empty(at - 1) && this.empty(at + 1);
  }
  private shapeAround(at: number): Shape {
    const { text, shape } = this.reading(at);
    if (shape.is === "blank" || shape.is === "end") return shape;
    // "Skills: Ledgerline, SQL": under every job in some papers, once for all of them in others.
    const label = this.labelOf(at);
    if (label) return this.jobLabels().has(label) ? BODY : END;
    if (shape.is === "head" && hasRange(text)) return shape;
    if (shape.is === "head" && GOES_ON.test(this.line(at - 1).trim().slice(-20)) && this.reading(at - 1).shape.is === "body") return BODY;
    return shape.is === "body" && this.leavesBullets(at) ? END : shape;
  }
  private labelOf(at: number): string | null {
    const label = /^([^:]{2,40}):\s*\S/.exec(this.reading(at).text)?.[1];
    return label && isSection(label) ? label.toLowerCase() : null;
  }

  /** Whether a line is more of the one above it. */
  goesOn(at: number): boolean {
    return at > 1 && (/^\s*\p{Ll}(?!\p{Lu})/u.test(this.line(at)) || GOES_ON.test(this.line(at - 1).trim().slice(-20)));
  }
  /** A line of its own after a list of bullets is the start of something else, unless a bullet goes on in it. */
  private leavesBullets(at: number): boolean {
    if (this.reading(at).bullet || JOB_LABEL.test(this.line(at).trim()) || this.goesOn(at)) return false;
    let above = this.full(at - 1, -1);
    for (let n = 0; n < HEADING_REACH && above > 1 && !this.reading(above).bullet && this.goesOn(above); n++) above--;
    return above >= 1 && this.reading(above).bullet;
  }

  /** The labels that stand between two dated jobs somewhere, so they belong to each job and not to the whole paper. */
  private jobLabels(): ReadonlySet<string> {
    if (this.labels) return this.labels;
    const found = new Set<string>();
    const jobs: Array<boolean | null | undefined> = [];
    const isRoleLine = (n: number): boolean => { const { shape } = this.reading(n); return shape.is === "head" && shape.role; };
    /** null: a section or a school, where the look ends. */
    const job = (at: number): boolean | null => {
      if (jobs[at] !== undefined) return jobs[at];
      const { text, shape } = this.reading(at);
      const ends = isSection(text.slice(0, 200).replace(/\s*:.*$/, "")) || /\b(?:b\.?sc|b\.?a|m\.?sc|m\.?a|mba|phd|degree|diploma|bachelor|master|college|university|school|institute|academy|certificate|certified)\b/i.test(text);
      return (jobs[at] = ends ? null : shape.is === "head" && hasRange(text) && [at - 1, at, at + 1].some(isRoleLine));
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
    for (let at = 1; at <= this.lines.length; at++) {
      const label = this.labelOf(at);
      if (label && !found.has(label) && meets(at, 1, 3) && meets(at, -1, HEADING_REACH)) found.add(label);
    }
    return (this.labels = found);
  }
}

let last: Paper | null = null;
/** The paper's reading, kept while questions about the same text go on. */
function paperOf(lines: readonly string[]): Paper {
  if (last?.lines.length !== lines.length || !last.lines.every((line, i) => line === lines[i])) last = new Paper([...lines]);
  return last;
}

/**
 * One heading. What a line in it is comes from where it stands: the lines right
 * above the title, with nothing between, are the employer's (also its town, or
 * what it does), one between title and years is too, and below a title with its
 * years it is a note.
 * `firm`: the lines that may name the employer, top first. `unsure`: a line may be another firm, so
 * the title may not take an employer from further up.
 */
interface Block { top: number; role?: number; date?: number; firm: number[]; notes: number[]; unsure: boolean }
interface Heading { block: Block; employer: number[] }

/** The headings of a paper for a question that knows some names of employers and roles. */
class Headings {
  readonly paper: Paper;
  private readonly known: ReadonlyArray<{ name: string; key: string }>;
  private readonly shapes: Array<Shape | undefined> = [];
  private readonly wholes: ReadonlySet<string>;
  private readonly mentions: Array<readonly string[] | undefined> = [];
  constructor(paper: Paper, known: readonly string[]) {
    this.paper = paper;
    this.known = known.map((name) => ({ name, key: ` ${careerNodeKey("employer", name)} ` }));
    this.wholes = new Set(known.map((name) => foldText(clean(name).trim())));
  }
  private knownIn(at: number): readonly string[] {
    return (this.mentions[at] ??= this.known.filter(({ key }) => this.paper.keys(at).includes(key)).map(({ name }) => name));
  }
  shape(at: number, asked = false): Shape {
    if (at < 1 || at > this.paper.lines.length) return BLANK;
    return asked ? this.shapeOf(at, true) : (this.shapes[at] ??= this.shapeOf(at, false));
  }
  private shapeOf(at: number, asked: boolean): Shape {
    const shape = this.paper.shape(at);
    if (shape.is === "head") return shape;
    // A known name in front makes it a heading: "Gullwing Software", "Gullwing Ferries (the boats of the east coast)".
    const { first, bullet, shape: own } = this.paper.reading(at);
    const isKnown = !bullet && this.wholes.has(first) && !this.paper.line(at).trim().endsWith(".");
    // In a running line only a firm stays one: a title there is the owner's headline.
    if (this.paper.isRunning(at)) return isKnown && own.is === "head" && !own.role ? TITLE : BLANK;
    if (isKnown) return TITLE;
    return !asked && shape.is === "body" && this.paper.alone(at) ? TITLE : shape;
  }
  private isHead(at: number): boolean {
    return this.shape(at).is === "head";
  }
  /** The line above in the same heading, or 0. */
  private over(at: number): number {
    const { paper } = this;
    if (!paper.empty(at - 1)) return at - 1;
    // Markdown sets an empty line between a title and the smaller one below it.
    const [upper, lower] = [/^#+/.exec(paper.line(at - 2))?.[0].length, /^#+|^[*_](?!\s)/.exec(paper.line(at))?.[0]];
    return upper && lower && (lower[0] !== "#" || lower.length > upper) ? at - 2 : 0;
  }

  /** The heading that ends at line `bottom`, without notes: a date, a title and a firm, each once. */
  private core(bottom: number): Block {
    const block: Block = { top: bottom, firm: [], notes: [], unsure: false };
    for (let i = bottom; i >= 1 && bottom - i <= HEADING_REACH; i = this.over(i)) {
      const shape = this.shape(i);
      if (shape.is !== "head") break;
      if ((shape.date && block.date) || (shape.role && block.role) || (shape.other && block.firm.length)) break;
      // Below the years, and no title yet: not of this heading by itself.
      if (shape.date && block.firm.length && !block.role) break;
      const starts = shape.other && !shape.role && block.role !== undefined;
      if (shape.date) block.date = i;
      if (shape.role) block.role = i;
      if (shape.other) block.firm = [i];
      block.top = i;
      if (starts) break;
    }
    return this.withLinesAbove(block);
  }
  /**
   * All lines that stand together right above a title are its employer's, up to
   * one with the employer's years. Only a word such as "Contractor" there, or a
   * second title, says that the employer further up is not this title's.
   */
  private withLinesAbove(block: Block): Block {
    const { role, firm } = block;
    if (!role || (firm.length && firm[0] !== block.top)) return block;
    const at = (n: number): Shape => (this.paper.empty(n) ? BLANK : this.shape(n));
    let i = block.top - 1;
    let years: number | undefined;
    let named = false;
    if (firm.length === 0 || firm[0] === role) for (let shape = at(i); shape.is === "head" && shape.role && !shape.other && !shape.date; shape = at(i)) i--;
    for (; block.top - i <= HEADING_REACH; i--) {
      const shape = at(i);
      if (shape.is !== "head" || shape.role || (shape.date && years !== undefined)) break;
      // Years above are the employer's, unless they are another job's.
      if (shape.date && !shape.other && block.date) break;
      if (shape.date) years = i;
      named ||= shape.other;
      if (shape.date && shape.other) { i--; break; }
    }
    const top = i + 1;
    if (top === block.top) return block;
    const above = Array.from({ length: block.top - top }, (_, n) => top + n);
    // Not told where this heading starts, or years that are not the employer's: only the firm in the title counts.
    const inTitle = firm[0] === role ? firm : [];
    if (at(i).is === "head" || (years && block.date && !this.fits(block, [years]))) return { ...block, firm: inTitle, unsure: true };
    if (!named) return { ...block, unsure: true };
    return { ...block, top, firm: [...above, ...firm], ...(block.date || !years ? {} : { date: years }) };
  }

  /** The heading that ends at line `bottom`, with the notes below its title. */
  private blockAt(bottom: number, depth = 0): Block {
    const block = this.core(bottom);
    const above = this.over(block.top);
    if (!this.isHead(above)) return this.listed(block);
    const line = this.paper.line(bottom).trim();
    if (block.top === bottom && !block.date && !(block.role && block.firm.length) && depth < 4 && !/:$/.test(line) && /\p{Ll}/u.test(line)) {
      const upper = this.blockAt(above, depth + 1);
      const years = upper.date !== undefined && this.shape(upper.date);
      // Only a title with years of its own, not those of the employer, has notes below it.
      if (upper.role && years && years.is === "head" && (years.role || !years.other)) {
        if (!this.knownIn(bottom).length) return { ...upper, notes: [...upper.notes, bottom], unsure: upper.unsure || !this.isLinkedIn(upper) };
        if (!upper.firm.length && !upper.notes.length) return { ...upper, firm: [bottom] };
      }
    }
    // The employer line may belong to the title above it, when that one has no other.
    if (block.firm[0] === block.top && block.role && block.top !== block.role && block.top !== block.date) {
      const upper = this.core(above);
      if (!upper.firm.length && (upper.role || upper.date)) return { ...block, firm: [], unsure: true };
    }
    return this.listed(block);
  }
  /** LinkedIn writes how long a job was after its years, and the town below. */
  private isLinkedIn(block: Block): boolean {
    return block.date !== undefined && this.paper.line(block.date).search(LENGTH) >= 0;
  }
  /** A firm in a list of clients is no employer. */
  private listed(block: Block): Block {
    return block.firm[0] === block.top && LISTS_FIRMS.test(this.sectionOver(block.top)) ? { ...block, firm: [], unsure: true } : block;
  }
  /** The section title right above a line, with only names and empty lines between; "" when there is none. */
  private sectionOver(at: number): string {
    for (let i = at - 1, n = 0; i >= 1 && n < HEADING_REACH; i--, n++) {
      const shape = this.shape(i);
      if (shape.is === "end") return this.paper.reading(i).text;
      if (shape.is === "body" || (shape.is === "head" && (shape.date || shape.role))) return "";
    }
    return "";
  }

  /** The employer line over a title that names none, with only other such titles and their duties between. */
  private employerOver(block: Block, at: number, passed: number[]): number[] {
    const { paper } = this;
    if (!block.role || block.firm.length || block.unsure || OWN_ACCOUNT.test(paper.line(block.role))) return [];
    let duties = false;
    for (let i = block.top - 1; i >= 1 && at - i <= HEADING_REACH; i--) {
      const shape = this.shape(i);
      if (shape.is === "end") return [];
      if (shape.is === "body") passed.push(i);
      duties ||= shape.is === "body";
      if (shape.is !== "head") continue;
      const upper = this.blockAt(i);
      if (upper.unsure) return [];
      if (upper.firm.length) {
        const line = this.shape(upper.firm[0]!);
        const section = this.sectionOver(upper.top);
        // It has to stand over its titles, by itself: not in a title, not under one, not in a row of firms.
        if (upper.firm[0] !== upper.top || (line.is === "head" && line.role) || this.isHead(upper.top - 1) || (section && !HOLDS_JOBS.test(section))) return [];
        const over = upper.firm.filter((n) => !upper.role || n < upper.role);
        const years = upper.date && (!upper.role || upper.date < upper.role) ? [upper.date] : [];
        return this.fits(block, [...over, ...years]) ? over : [];
      }
      // "Contractor" by itself, with no years and no duties, is no title of the employer above.
      if (!upper.role || (!upper.date && !duties)) return [];
      duties = false;
      i = upper.top;
    }
    return [];
  }
  /** Whether a title's years lie in those of the employer. One of the two has to have years. */
  private fits(block: Block, firm: readonly number[]): boolean {
    const said = (lines: readonly number[]): string => lines.map((n) => this.paper.line(n)).join("\n");
    const years = (lines: readonly number[]): string[] => [...datesInText(said(lines))].map((date) => date.slice(0, 4)).sort();
    const [mine, whole] = [years(block.date ? [block.date] : []), years(firm)];
    if (!mine.length || !whole.length) return mine.length + whole.length > 0;
    const open = /\b(?:present|now|today|current|ongoing|since)\b/i.test(said(firm));
    return mine[0]! >= whole[0]! && (open || whole.length === 1 || mine.at(-1)! <= whole.at(-1)!);
  }

  /** The heading that reaches a line, or null. A line on the way that has a known name ends the reach when the heading has not. */
  reaching(at: number): Heading | null {
    const { paper } = this;
    const passed: number[] = [];
    let bottom = Math.min(at, paper.lines.length + 1) - 1;
    for (; bottom >= 1 && at - bottom <= HEADING_REACH; bottom--) {
      const shape = this.shape(bottom);
      if (shape.is === "end") return null;
      if (shape.is === "head") break;
      if (shape.is === "body") passed.push(bottom);
    }
    if (bottom < 1 || at - bottom > HEADING_REACH) return null;
    const block = this.blockAt(bottom);
    // Jobs that are bullets themselves: another bullet as far to the left is the next one.
    const own = paper.reading(bottom);
    if (own.bullet && passed.some((n) => paper.reading(n).bullet && paper.reading(n).indent <= own.indent)) return null;

    const between: number[] = [];
    const employer = this.employerOver(block, at, between);
    const named = new Set([...linesOf({ block, employer }), ...block.notes].flatMap((n) => this.knownIn(n)));
    const names = (over: number[]): boolean => over.some((n) => this.knownIn(n).some((name) => !named.has(name)));
    if (names(passed)) return null;
    return { block, employer: names(between) ? [] : employer };
  }
}

/** The lines of a heading that name its job, top first. */
const linesOf = ({ block, employer }: Heading): number[] =>
  [...new Set([...employer, ...block.firm, block.role, block.date].filter((n): n is number => n !== undefined))].sort((a, b) => a - b);

/** The nearest line above line `at` that is a heading and names one of these employers or roles, when it still reaches; otherwise null. `others`: known employers on file; a line that names one ends the reach of the heading above. */
export function headingAbove(lines: string[], at: number, names: readonly string[], others: readonly string[] = []): string | null {
  const paper = paperOf(lines);
  const heading = new Headings(paper, [...names, ...others]).reaching(at);
  const line = heading && linesOf(heading).findLast((n) => at - n <= HEADING_REACH && names.some((name) => placesOf(paper.reading(n).text, "employer", name, "heading").length > 0));
  return line ? lines[line - 1]! : null;
}

/**
 * The job heading, all its lines, that reaches into a part of a paper that
 * starts at line `at`; null when none does. For partsOf, before anybody read
 * which names the paper has: so it goes by form, and proves nothing by itself.
 */
export function headingInto(lines: string[], at: number, others: readonly string[] = []): string | null {
  const paper = paperOf(lines);
  const headings = new Headings(paper, others);
  const first = paper.full(at, 1);
  if (first > lines.length || headings.shape(first, true).is !== "body") return null;
  const over = headings.reaching(first);
  if (!over || !(over.block.role || over.block.date)) return null;
  const text = [...linesOf(over), ...over.block.notes].sort((a, b) => a - b).map((n) => lines[n - 1]!).join("\n");
  return text.length <= MAX_CARRIED ? text : null;
}

const isNoteSkills = (text: string): boolean =>
  /^skills\s*:\s*\S/i.test(
    text
      .replace(/^\+\s+/, "")
      .replace(/^\*\*([^*]+)\*\*\s*:\s*/, "$1: ")
      .replace(/^\*\*([^*:]+):\*\*\s*/, "$1: "),
  );

/**
 * Whether lines `from` to `to` of a paper name both ends of the tie: both on
 * one line, or one in a heading that reaches the line with the other. What the
 * tie says to tell its far end apart (employer, giver, number, start) has to be
 * there as well. `others`: further employers and roles known from this paper;
 * a line that names one ends a heading's reach. `opts.note`: true only for
 * structured Markdown notes (`src/material/notes.ts`), where a `Skills:` line
 * under a reaching job heading names skills for that heading without changing
 * how papers or resumes are read.
 */
export function endsNamed(
  lines: string[],
  from: number,
  to: number,
  tie: Tie,
  others: readonly string[] = [],
  opts: { note?: boolean } = {},
): boolean {
  type Name = { kind: CareerNodeKind; name: string; near: boolean };
  const employer = (name: string | undefined, near: boolean): Name[] => (name ? [{ kind: "employer", name, near }] : []);
  const far = tie.to;
  const names: Name[] = [
    { kind: tie.kind, name: tie.name, near: true }, ...employer(tie.employer, true),
    { kind: far.kind, name: far.name, near: false }, ...employer(far.employer, false), ...employer(far.issuer, false),
    ...(far.credentialId ? [{ kind: "certification" as const, name: far.credentialId, near: false }] : []),
  ];
  // A skill is no job: a line that names it on the way ends nothing.
  const isThing = (one: Name): boolean => one.near && ["skill", "concept", "methodology"].includes(one.kind);
  const jobs = names.filter((one) => !isThing(one));
  const paper = paperOf(lines);
  const headings = new Headings(paper, [...jobs.map((one) => one.name), ...others]);
  const strict = ({ kind, near }: Name): "heading" | "firm" | "thing" => (kind === "role" ? "heading" : near ? "thing" : "firm");
  /** The start on this text is the tie's, when the tie has one. */
  const starts = (text: string): boolean => {
    if (!far.from) return true;
    const first = [...datesInText(text)].sort()[0];
    return first !== undefined && (first.startsWith(far.from) || far.from.startsWith(first));
  };

  /** One line names everything, and nothing between the names says that they do not belong together. */
  const together = (text: string): boolean => {
    if (text.length > MAX_LINE || rangesIn(text) > 1 || !starts(text)) return false;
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

  const joins = (at: number): boolean => {
    const line = paper.line(at);
    return /^\s*\p{Ll}/u.test(line) && !BULLET.test(line) && !GAP.test(line) && headings.shape(at).is === "body";
  };
  for (let at = Math.max(1, from); at <= Math.min(to, lines.length); at++) {
    const line = paper.line(at);
    if (!line.trim() || line.length > MAX_LINE) continue;
    // A sentence that goes on in the next lines of the passage is one text.
    let text = BULLET.test(line) ? line.replace(BULLET, "") : line.trim();
    // Its later lines are not joined again when their turn comes.
    for (let next = at + 1; next <= Math.min(to, lines.length) && text.length <= MAX_LINE && !(at > from && joins(at)); next++) {
      if (!joins(next)) break;
      const more = paper.line(next).trim();
      text = /\p{L}\p{Pd}$/u.test(text) ? `${text.slice(0, -1)}${more}` : `${text} ${more}`;
    }
    if (together(text)) return true;

    // Under a heading. A bare name, a row of a table and another job's line are not under it.
    if (CELLS.test(line.trim())) continue;
    const noteSkills = Boolean(opts.note) && isNoteSkills(text);
    if (!noteSkills && headings.shape(at, true).is !== "body") continue;
    const own = paper.reading(at);
    const said = GAP.test(line.slice(own.indent)) ? own.text : text;
    if (!noteSkills && own.bullet && !wordsOf(said).some((word) => /^\p{Ll}/u.test(word) && !JOINING.has(word)) && !DID.test(wordsOf(said)[0] ?? "")) continue;
    const missing = names.filter((one) => !placesOf(said, one.kind, one.name, strict(one)).length);
    if (!missing.length) continue;
    const over = headings.reaching(at);
    if (!over) continue;
    // A line that starts far to the side stands in another column.
    const beside = (n: number): boolean => [paper.reading(n).indent, paper.reading(n).column].every((column) => Math.abs(column - own.indent) > 8);
    if (beside(linesOf(over).at(-1)!)) continue;
    const block = linesOf(over).filter((n) => at - n <= HEADING_REACH && !beside(n));
    // "Systems developer" under the owner's own name is a headline: a title alone is a job only with its dates.
    if (!noteSkills && far.kind === "role" && !far.employer && !over.block.date) continue;
    const textOf = (n: number): string => paper.reading(n).text;
    const heads = block.map(textOf);
    // The thing is not in the passage: a line of the heading has to say all.
    if (missing.length === names.length || missing.some(isThing)) {
      if (heads.some(together)) return true;
      continue;
    }
    // A title's own years count before those of its employer.
    const dated = over.block.date ? [over.block.date] : [...over.employer, ...over.block.firm];
    if (missing.every((one) => block.some((n) => placesOf(textOf(n), one.kind, one.name, "heading").length > 0)) && starts(dated.map(textOf).join("\n"))) return true;
  }
  return false;
}
