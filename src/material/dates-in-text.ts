// Every date a text has, each only as exactly as it is written there: "March
// 2019" is a month, "2019" a year. A model that read the text may have filled
// in the rest; what is not in this list was not written.

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** Only a shortened month has a full stop of its own. */
const M = "(?<!\\p{L})(jan(?:uary|\\.)?|feb(?:ruary|\\.)?|mar(?:ch|\\.)?|apr(?:il|\\.)?|may|june?|july?|jun\\.|jul\\.|aug(?:ust|\\.)?|sept?(?:ember|\\.)?|oct(?:ober|\\.)?|nov(?:ember|\\.)?|dec(?:ember|\\.)?)(?!\\p{L})";
/** A day stands by itself: not the 11 of 3.11, the 19 of 03/19 or the 1 of Q1. */
const D = "(?<![\\p{L}\\d./:,-])(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?";
/** 2019, or '19. */
const Y = "(?<![\\p{L}\\d])(\\d{4}|'\\d{2})(?![\\p{L}\\d])";
const TO = " ?(?:-|–|—|to|until|through) ?";

const two = (n: number): string => String(n).padStart(2, "0");
/** Two digits mean the last such year that has come. */
const yearOf = (said: string, now: number): string => {
  const short = said.slice(-2);
  return said.length === 4 ? said : Number(`20${short}`) <= now ? `20${short}` : `19${short}`;
};
/** "may" in small letters is the verb far more often than the month. */
const monthOf = (word: string): number | null => (word === "may" ? null : MONTH_NAMES.findIndex((name) => name.startsWith(word.toLowerCase().slice(0, 3))) + 1);

/** The dates in a text, as 2019, 2019-03 or 2019-03-12. */
export function datesInText(text: string, now = new Date().getFullYear()): Set<string> {
  const found = new Set<string>();
  let left = text.normalize("NFKC").replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u2010\u2011\u2212]/g, "-").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n");
  const add = (year: string, month?: number | null, day?: number): boolean => {
    // 9001 and 1080 are no years.
    if (month === null || Number(year) < 1900 || Number(year) > now + 10) return false;
    if (month === undefined) { found.add(year); return true; }
    if (month < 1 || month > 12) return false;
    if (day === undefined) { found.add(`${year}-${two(month)}`); return true; }
    if (day < 1 || day > new Date(Date.UTC(Number(year), month, 0)).getUTCDate()) return false;
    found.add(`${year}-${two(month)}-${two(day)}`);
    return true;
  };
  /** Reads one way of writing; what was read is taken out, so no part of it is read again as something else. */
  const read = (pattern: string, take: (...groups: string[]) => boolean): void => {
    left = left.replace(new RegExp(pattern, "giu"), (whole: string, ...rest: unknown[]) => (take(...(rest.slice(0, rest.findIndex((one) => typeof one === "number")) as string[])) ? ";".repeat(whole.length) : whole));
  };
  const year = (said: string): string => yearOf(said, now);

  // 2019-21, and with a long dash or spaces 2009–11 and 1999–01; 2009-11 is a month. Only the end is taken out here.
  read(`(?<=(?<!\\d)(\\d{4}))( ?[-/–—] ?)'?(\\d{2})(?![\\d/-]|\\.\\d|\\p{L})`, (first, dash, end) => {
    const wide = /[–—]|^ .* $/.test(dash!);
    const century = Number(first!.slice(0, 2));
    const last = Number(`${century}${end}`) > Number(first) ? `${century}${end}` : wide ? `${century + 1}${end}` : "";
    return last !== "" && Number(last) - Number(first) < 60 && (Number(end) > 12 || wide) && add(last);
  });
  read("(?<!\\d)(\\d{4})([-/.])(\\d{1,2})\\2(\\d{1,2})(?!\\d)", (y, _dot, m, d) => add(y!, Number(m), Number(d)));
  // 03/08/2019 is March or August: either may be meant. Two digits for the year only with slashes: 3.11.12 is a version.
  const either = (a: string, b: string, y: string): boolean => {
    const one = add(year(y), Number(a), Number(b)), other = add(year(y), Number(b), Number(a));
    return one || other;
  };
  read("(?<![\\d/.])(?<!(?<!\\d)\\d{1,3}-)(\\d{1,2})/(\\d{1,2})/(\\d{4}|\\d{2})(?![\\d/])", (a, b, y) => either(a!, b!, y!));
  read("(?<![\\d/.])(?<!(?<!\\d)\\d{1,3}-)(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})(?!\\d)", (a, b, y) => either(a!, b!, y!));
  read("(?<![\\d/.-])(\\d{1,2})-(\\d{1,2})-(\\d{4})(?!\\d)", (a, b, y) => either(a!, b!, y!));
  // March to August 2019, 1 March to 15 August 2019: the first has the year of the second.
  read(`(?:${D} )?${M}(?: ${D},?)?(?=${TO}(?:${D} )?${M}(?: ${D},?)?,? ?${Y})`, (d1, m, d2, _d3, m2, _d4, y) => monthOf(m2!) !== null && add(year(y!), monthOf(m!), d1 ?? d2 ? Number(d1 ?? d2) : undefined));
  read(`${D}[ -]${M}(?:,? ?|-)${Y}`, (d, m, y) => add(year(y!), monthOf(m!), Number(d)));
  read(`${M} ${D}(?:, ?| )${Y}`, (m, d, y) => add(year(y!), monthOf(m!), Number(d)));
  // A line may break between a month and its year, and nowhere else.
  read(`${M}(?:,?[ /-]?|,?\\n)${Y}`, (m, y) => add(year(y!), monthOf(m!)));
  read(`${Y},? ${M} ${D}`, (y, m, d) => add(year(y!), monthOf(m!), Number(d)));
  read(`${Y}(?:,? |[/-])${M}`, (y, m) => add(year(y!), monthOf(m!)));
  read("(?<![\\d/.])(?<!(?<!\\d)\\d{1,3}-)(\\d{1,2})[/.](\\d{4})(?!\\d)", (m, y) => add(y!, Number(m)));
  read("(?<![\\d/.-])(\\d{1,2})-(\\d{4})(?!\\d)", (m, y) => add(y!, Number(m)));
  // 03/19 and 3/19; 9/10 is a mark, 1/12 a page.
  read("(?<![\\d/.])(\\d{1,2})/(\\d{2})(?![\\d/])", (m, y) => (m!.length === 2 || Number(y) > 12) && add(year(y!), Number(m)));
  read("(?<!\\d)(\\d{4})[/-](\\d{1,2})(?!\\d|[/-]\\d{1,3}(?!\\d))", (y, m) => add(y!, Number(m)));
  read("(?<![\\p{L}\\d])('\\d{2})(?![\\p{L}\\d])", (y) => add(year(y!)));
  // Also with a word grown onto it, as text taken out of a file often has; not the 1920 of 1920x1080.
  read("(?<!\\d|\\dx)(\\d{4})(?!\\d|x\\d)", (y) => add(y!));
  return found;
}

/** A date as exactly as those of the text have it, or null when not even its year is there. */
export function dateAmong(written: ReadonlySet<string>, date: string): string | null {
  for (let length = date.length; length >= 4; length -= 3) {
    const part = date.slice(0, length);
    for (const one of written) if (one === part || one.startsWith(`${part}-`)) return part;
  }
  return null;
}
