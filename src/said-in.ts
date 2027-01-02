// Whether a passage contains a detail, read as people write it (PANT-5088). Whole words and whole numbers only: 201 is
// not in 2012, and a year inside a certificate's number is no year. Reads text, knows nothing of the twin.
import { foldText } from "./graph/text-key.ts";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const FULL = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const monthOf = (word: string): number => { const w = word.toLowerCase().replace(/\.$/, ""); return (w === "sept" ? 8 : MONTHS.includes(w) ? MONTHS.indexOf(w) : FULL.indexOf(w)) + 1; };
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const NOW = "(?:present|current|now|today|date|ongoing)";
const YEAR = "(?:19|20)\\d{2}";
const two = (n: number | string): string => String(n).padStart(2, "0");

/** Words that may hang on a year by a hyphen, a stroke or a dot without making it a number of something: "mid-2012", "2014-present", "Mar-2012". */
const BY_A_DATE = new RegExp(`^(?:${MONTH}|${NOW}|mid|early|late|to|until|since|th|st|nd|rd)$`, "i");
/** Digits joined to digits that are dates, and no number. */
const DATE_RUN = /^(?:\d{4}|\d{4}[-/.]\d{1,2}(?:[-/.]\d{1,2})?|\d{1,2}[-/.]\d{4}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{4}[-/]\d{4}|\d{4}-\d{2}[-/]\d{4}-\d{2}|\d{1,2}\/\d{2}|\d{1,2}\/\d{4}-\d{1,2}\/(?:\d{4}|\d{2}))$/;
const NUMBER_BEFORE = /(?:\b(?:no|nr|number|id|licen[cs]e|credential|serial|ref|reference|version|room|order)\b[.:]?\s*#?|[#€$£])\s*$/i;

/** The passage with everything blanked that only looks like a date: "KS-2012-88", "AB2012", "2,012", "number 2012". */
function withoutNumbers(passage: string): string {
  return passage.replace(/[\p{L}\p{N}]+(?:[-/_.,:#+][\p{L}\p{N}]+)*/gu, (run, at: number) => {
    if (!/\d{2}/.test(run)) return run;
    const blank = " # ";
    if (/^\d{4}$/.test(run)) return NUMBER_BEFORE.test(passage.slice(0, at)) ? blank : run;
    const parts = run.split(/[-/_.,:#+]/);
    if (parts.every((part) => /^\d+$/.test(part))) return DATE_RUN.test(run) && !NUMBER_BEFORE.test(passage.slice(0, at)) ? run : /^\d+$/.test(run) ? run : blank;
    // "18th", "Mar-2012", "2014-present"; any other letters make it a name or a number. A comma or a full stop with no space after it only ends a word.
    if (parts.every((part) => /^(?:\d{4}|\d{1,2}(?:st|nd|rd|th)?)$/i.test(part) || BY_A_DATE.test(part))) return run;
    return run.split(/([.,:])/).map((piece) => (/^[.,:]$/.test(piece) ? `${piece} ` : /[-/_#+]/.test(piece) || (/\d/.test(piece) && !/^\d{4}$/.test(piece)) ? blank : piece)).join("");
  });
}

const day = (y: string, m: number, d?: number): string | null => (m < 1 || m > 12 || (d !== undefined && (d < 1 || d > 31)) ? null : `${y}-${two(m)}${d === undefined ? "" : `-${two(d)}`}`);

/** Every date a passage writes, as "2012", "2012-03" or "2012-03-14", and whether it says that something still goes on. */
export function datesIn(passage: string): { dates: string[]; ongoing: boolean } {
  const found = new Set<string>(), add = (one: string | null): void => void (one && found.add(one));
  // A passage without a figure has no number to leave out and no date.
  let text = /\d/.test(passage) ? withoutNumbers(passage) : passage;
  const ongoing = new RegExp(`(?:[–—-]|\\b(?:to|until|till|through))\\s*(?:the\\s+)?${NOW}(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])(?:since|still)(?![\\p{L}\\p{N}])`, "iu").test(text);
  if (!/\d{4}/.test(text)) return { dates: [], ongoing };
  const take = (pattern: string, read: (m: string[]) => void): void => { text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "giu"), (...m) => { read(m as string[]); return " ; "; }); };
  // Two digits after a full year are the year it ended: "2012–18", "2012-18", "March 2012 to June 18", "03/2012 - 06/18".
  const later = (y: string, short: string): string | null => { const full = Number(y.slice(0, 2) + short); return full >= Number(y) ? String(full) : null; };
  for (const m of text.matchAll(new RegExp(`(?<!\\d)(${YEAR})\\s*(-|[–—/]|to|until)\\s*(['’]?)(\\d{2})(?![\\d\\p{L}]|[-/.]\\d)`, "giu"))) if (m[2] !== "-" || m[3] || Number(m[4]) > 12) add(later(m[1]!, m[4]!));
  for (const m of text.matchAll(new RegExp(`(?<!\\d)(${YEAR})\\s*(?:[-–—]|to|until|till|through)\\s*(?:(${MONTH})\\s*['’]?|(\\d{1,2})\\/)(\\d{2})(?![\\d\\p{L}]|[-/.]\\d)`, "giu"))) {
    const y = later(m[1]!, m[4]!);
    if (y) add(day(y, m[2] ? monthOf(m[2]) : Number(m[3])));
  }
  take(`(${YEAR})[-/.](\\d{1,2})[-/.](\\d{1,2})`, (m) => add(day(m[1]!, Number(m[2]), Number(m[3]))));
  take(`(\\d{1,2})[-/.](\\d{1,2})[-/.](${YEAR})`, (m) => { const [a, b] = [Number(m[1]), Number(m[2])]; add(a > 12 ? day(m[3]!, b, a) : b > 12 ? day(m[3]!, a, b) : a === b ? day(m[3]!, a, b) : m[3]!); });
  // Not the range "2012-2018", nor one whose second year has two digits.
  take(`(${YEAR})[-/.](0\\d|1[0-2]|\\d)(?!\\d)`, (m) => add(day(m[1]!, Number(m[2]))));
  take(`(\\d{1,2})[/.](${YEAR})`, (m) => add(day(m[2]!, Number(m[1])) ?? m[2]!));
  take(`(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]+(${MONTH}),?[\\s-]+(${YEAR})`, (m) => add(day(m[3]!, monthOf(m[2]!), Number(m[1]))));
  take(`(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(${YEAR})`, (m) => add(day(m[3]!, monthOf(m[1]!), Number(m[2]))));
  // "March to June 2012", "from March until August 2014": the year is that of both.
  take(`(${MONTH})\\s*(?:[-–—]|to|until|till|through|and)\\s*(${MONTH}),?\\s+(${YEAR})`, (m) => { add(day(m[3]!, monthOf(m[1]!))); add(day(m[3]!, monthOf(m[2]!))); });
  take(`(${MONTH}),?(?:\\s+of)?[\\s-]+(${YEAR})`, (m) => add(day(m[2]!, monthOf(m[1]!))));
  take(`(${YEAR})`, (m) => add(m[1]!));
  return { dates: [...found], ongoing };
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const flat = (text: string): string => foldText(text).replace(/\s+/g, " ").trim();

/** Whether these words stand in the passage as whole words, and a number as a whole number. */
export const containsText = (passage: string, value: string): boolean => containsFlat(flat(passage), value);
/** The same for a passage that `flat` was already done with. */
function containsFlat(passage: string, value: string): boolean {
  const wanted = flat(value);
  if (!wanted || !passage.includes(wanted)) return false;
  const before = /^\d/.test(wanted) ? "(?<![\\p{L}\\p{N}]|[\\p{L}\\p{N}][-/_]|\\d[.,])" : /^[\p{L}\p{N}]/u.test(wanted) ? "(?<![\\p{L}\\p{N}])" : "";
  const after = /\d$/.test(wanted) ? "(?![\\p{L}\\p{N}]|[-/_.,]\\d)" : /[\p{L}\p{N}]$/u.test(wanted) ? "(?![\\p{L}\\p{N}])" : "";
  return new RegExp(`${before}${escaped(wanted)}${after}`, "iu").test(passage);
}

const SMALL = new Set("a an the and or of in on at to for from by with as is was were be been it its this that their his her my our i we they he she into over under than then so but not no".split(" "));
/** "Zorvani's" is the word "zorvani", and 12,000 the number 12000. */
const wordsOf = (text: string): string[] => (flat(text).toLowerCase().match(/[\p{L}\p{N}]+(?:[.,'’][\p{L}\p{N}]+)*/gu) ?? []).map((word) => word.replace(/['’]s$/, "").replace(/(?<=\d),(?=\d{3})/g, ""));
/** Whether a summary was taken from this passage: it stands there, or every word of it that says something does. */
export function summaryFrom(passage: string, summary: string): boolean {
  if (containsText(passage, summary)) return true;
  const says = [...new Set(wordsOf(summary).filter((word) => !SMALL.has(word)))];
  if (says.length < 3) return false;
  const there = new Set(wordsOf(passage));
  return says.every((word) => there.has(word));
}

/** The words a text writes with a capital inside a sentence: a name of something, as far as the writing tells. */
const namesIn = (text: string): Set<string> => new Set([...text.matchAll(/(?<=[\p{L}\p{N},;:&/)][ \t]+(?:[("'“‘*]+)?)\p{Lu}[\p{L}\p{N}]+/gu)].flatMap(([word]) => wordsOf(word)).filter((word) => !SMALL.has(word)));
/** Dates as people shorten them: "'14", "FY16", "3/14", "Mar 14". Too loose to show a date by, enough to say that a paper may have it. */
function shortDates(text: string): string[] {
  const years = (two: string): string[] => [`20${two}`, `19${two}`], found: string[] = [];
  for (const m of text.matchAll(/(?<![\p{L}\p{N}])(?:FY\s?['’]?|['’])(\d{2})(?![\p{L}\p{N}])/giu)) found.push(...years(m[1]!));
  for (const m of text.matchAll(/(?<![\p{L}\p{N}])FY\s?(\d{4})(?!\d)/giu)) found.push(m[1]!);
  for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}/.])(?:(${MONTH})\\s*['’]?|(\\d{1,2})/)(\\d{2})(?![\\p{L}\\p{N}]|[/.:]\\d)`, "giu"))) for (const y of years(m[3]!)) { const one = day(y, m[1] ? monthOf(m[1]) : Number(m[2])); if (one) found.push(one); }
  return found;
}
/** What is known of a fact without the paper: its names, and what its open sources say. */
export interface Known { names: readonly string[]; open: readonly string[] }

/** A whole paper, read once, to ask about many details: whether it has a date, these words, or a summary in other words. */
export function paperText(text: string): { dates: ReturnType<typeof datesIn>; has(value: string): boolean; muchOf(summary: string, known: Known): boolean } {
  const all = flat(text), there = new Set(wordsOf(text.replace(/(?<![\d:])\d{1,2}:\d{2}(?::\d{2})?(?![\d:])/g, " "))), capitals = namesIn(text), { dates, ongoing } = datesIn(text);
  // The time a turn has in a transcript ("0:10") is no number that somebody said.
  return {
    dates: { dates: [...dates, ...shortDates(text)], ongoing },
    has: (value) => containsFlat(all, value),
    muchOf(summary, { names, open }) {
      const own = new Set(names.flatMap(wordsOf)), says = [...new Set(wordsOf(summary).filter((word) => !SMALL.has(word) && !own.has(word)))], shared = says.filter((word) => there.has(word));
      // A name or a number that is in this paper and in nothing that is open came from here, however the rest is put.
      // The first word of a sentence has its capital anyway: it is a name when this paper writes it as one.
      const called = new Set([...namesIn(summary), ...summary.split(/(?<=[.!?:;\n])\s+/).flatMap((part) => wordsOf(part).slice(0, 1)).filter((word) => capitals.has(word))]), isOpen = new Set(open.flatMap(wordsOf));
      if (shared.some((word) => !isOpen.has(word) && (/\d/.test(word) || called.has(word)))) return true;
      // Other words can say the same, so half of the words that say something are enough to doubt it.
      return says.length > 0 && shared.length * 2 >= says.length;
    },
  };
}

/** The words people use for a level, beside Sosia's own. */
const LEVEL: Record<string, string[]> = {
  exposure: ["entry", "entry level", "beginner", "basic", "basics", "novice", "exposure"],
  working: ["intermediate", "working", "working knowledge"],
  proficient: ["advanced", "proficient", "fluent"],
  architect: ["expert", "architect", "mastery", "master"],
  rusty: ["rusty"],
};
/** Every word for it, for asking whether a held paper may have it. */
export const levelWords = (tier: string): string[] => LEVEL[tier] ?? [tier];
/** Titles, degrees and everyday words: they never give a level, wherever they stand. */
const NO_LEVEL = new Set(["entry", "working", "architect", "master", "mastery"]);
/**
 * Whether a passage says this level of this very skill, and of nothing else: "Ropework, expert" alone on its line, one of
 * a list of skills as "Ropework (expert)" or "Ropework: expert", or "expert in Ropework" at the start. A level word
 * anywhere else is about a job, a firm, a degree or somebody else.
 */
export function levelIn(passage: string, tier: string, names: readonly string[]): boolean {
  const any = (words: readonly string[]): string => `(?:${words.map((word) => escaped(flat(word))).sort((a, b) => b.length - a.length).join("|")})`;
  const words = levelWords(tier).filter((word) => !NO_LEVEL.has(word)), called = names.filter((name) => flat(name));
  if (!words.length || !called.length) return false;
  const level = `${any(words)}(?: level)?`, name = any(called);
  const alone = new RegExp(`^${name}\\s*(?:[,:|–—-]|\\s-)\\s*${level}$|^${name}\\s*\\(${level}\\)$`, "iu"), listed = new RegExp(`^${name}\\s*(?:\\(${level}\\)|(?::|[–—]|\\s-\\s)\\s*${level})$`, "iu");
  const first = new RegExp(`^(?:(?:i am|i['’]m)\\s+)?(?:an?\\s+)?${level}\\s+(?:in|at|with|of)\\s+${name}$`, "iu");
  return passage.split(/[\n;•]|(?<=[.!?])\s+/).some((part) => {
    const said = flat(part).replace(/^[-*·\s]+|[.!?\s]+$/g, "").replace(/^(?:[\p{L}]+ )?(?:skills?|tools?|technolog(?:y|ies)|languages?|methods?)\s*:\s*/u, "");
    // "Fortran, Basic" are two languages.
    if (/[,|]\s*(?:Basics?|BASIC|Fluent)\W*$/.test(part)) return false;
    return alone.test(said) || first.test(said) || said.split(",").some((item) => listed.test(item.trim()));
  });
}
