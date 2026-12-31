// Every date a text has, each only as exactly as it is written there: "March
// 2019" is a month, "2019" a year. A model that read the text may have filled
// in the rest; what is not in this list was not written.

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const M = "(?<!\\p{L})(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?!\\p{L})\\.?";
const D = "(?<!\\d)(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?";
/** 2019, or '19. */
const Y = "(?<![\\p{L}\\d])(\\d{4}|'\\d{2})(?![\\p{L}\\d])";
const TO = "\\s?(?:-|–|—|to|until|through)\\s?";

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
  let left = text.normalize("NFKC").replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u2010\u2011\u2212]/g, "-").replace(/\s+/g, " ");
  const add = (year: string, month?: number | null, day?: number): boolean => {
    if (month === null) return false;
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

  // 2019-21, and with a long dash 2009–11; 2009-11 is a month. Only the end is taken out here.
  read(`(?<=(?<!\\d)(\\d{4}))( ?[-/–—] ?)'?(\\d{2})(?![\\d/.-]|\\p{L})`, (first, dash, end) => {
    const last = `${first!.slice(0, 2)}${end}`;
    return Number(last) > Number(first) && (Number(end) > 12 || /[–—]/.test(dash!)) && add(last);
  });
  read("(?<!\\d)(\\d{4})([-/.])(\\d{1,2})\\2(\\d{1,2})(?!\\d)", (y, _dot, m, d) => add(y!, Number(m), Number(d)));
  // 03/08/2019 is March or August: either may be meant.
  read("(?<![\\d/.-])(\\d{1,2})([-/.])(\\d{1,2})\\2(\\d{4}|\\d{2})(?!\\d)", (a, _dot, b, y) => {
    const one = add(year(y!), Number(a), Number(b)), other = add(year(y!), Number(b), Number(a));
    return one || other;
  });
  // March to August 2019: the first month has the year of the second.
  read(`${M}(?: ${D},?)?(?=${TO}${M}(?: ${D},?)?,? ?${Y})`, (m, d, m2, _d2, y) => monthOf(m2!) !== null && add(year(y!), monthOf(m!), d === undefined ? undefined : Number(d)));
  read(`${D}\\.? ${M},? ?${Y}`, (d, m, y) => add(year(y!), monthOf(m!), Number(d)));
  read(`${M} ${D},? ${Y}`, (m, d, y) => add(year(y!), monthOf(m!), Number(d)));
  read(`${M},?[ /-]?${Y}`, (m, y) => add(year(y!), monthOf(m!)));
  read(`${Y},? ${M} ${D}`, (y, m, d) => add(year(y!), monthOf(m!), Number(d)));
  read(`${Y},?[ /-]${M}`, (y, m) => add(year(y!), monthOf(m!)));
  read("(?<![\\d/.-])(\\d{1,2})[/.-](\\d{4})(?!\\d)", (m, y) => add(y!, Number(m)));
  read("(?<![\\d/])(\\d{1,2})/(\\d{2})(?![\\d/])", (m, y) => add(year(y!), Number(m)));
  read("(?<!\\d)(\\d{4})[/-](\\d{1,2})(?![\\d/-])", (y, m) => add(y!, Number(m)));
  read(Y, (y) => add(year(y!)));
  read("(?<!\\d)(\\d{4})(?!\\d)", (y) => add(y!));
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
