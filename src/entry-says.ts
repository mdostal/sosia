// What a line says of one fact when it says nothing else: an entry of a certificate ("Ember Hall, Wheel throwing, passed
// Feb 2018") or a heading with its years ("Deck planner, 2019 – 2023"). Strict on purpose: it tells what an open source
// says differently from the record (detail-shown.ts), and that is only known from a line about this fact alone.
import { certificateNameKey } from "./certificates.ts";
import { readWrittenDate } from "./graph/dates.ts";
import { foldText } from "./graph/text-key.ts";

interface Says { issuer?: string | null; credentialId?: string | null; from?: string | null; to?: string | null }
export interface Dates { from?: string | null | undefined; to?: string | null | undefined; ongoing?: boolean }
interface Entry { name: string; issuer: string | null; credentialId: string | null }
const written = (value: unknown): string | null => {
  const read = readWrittenDate(value);
  return read && "at" in read ? read.at : null;
};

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
export function without(part: string, value: string | null): string | null {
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
export function entrySays(passage: string, fact: Entry, owners: readonly string[]): Says[] {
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

const ANY_DATE = /\d{4}-\d{2}-\d{2}|\d{4}-\d{2}|\d{1,2}\/\d{4}|(?:\d{1,2} )?[a-z]{3,9}\.?,? (?:\d{1,2},? )?\d{4}|\d{4}/iu;
/** The first date or span of dates in a line: "Mar 2019 – Present". */
const SPAN = new RegExp(`(?<![\\p{L}\\p{N}])(?:${ANY_DATE.source})(?:\\s*(?:[–—-]|to|until|through)\\s*(?:${ANY_DATE.source}|present|current|now|today))?(?![\\p{L}\\p{N}])`, "iu");
const GOES_ON = /(?:[–—-]|to|until|through)\s*(?:present|current|now|today)(?![\p{L}\p{N}])/iu;
/** Words that may stand between a name and its years, beside those of a certificate's entry. */
const BESIDE = /(?<![\p{L}\p{N}])(?:at|as|role|position|job|project|client|employer|present|current|now|today|since|started|ended|began|worked)(?![\p{L}\p{N}])/giu;

/** What a passage says of when this fact was: only from a line, or the beginning of one, that names it and nothing else but what it is tied to. */
export function datesSaid(passage: string, name: string, beside: () => readonly string[], owners: readonly string[]): Dates[] {
  return passage.split(/[\r\n;•|]+/).flatMap((line): Dates[] => {
    const span = SPAN.exec(line);
    if (!span) return [];
    // "Deck planner, 2019 – 2023: planned the decks" says it before the rest, "2019 – 2023 Deck planner" after.
    const head = line.slice(0, span.index + span[0].length), after = line.slice(head.length), at = foldText(after).indexOf(foldText(name).trim());
    const parts = [line, head, ...(!head.slice(0, span.index).trim() && at >= 0 && !/[\p{L}\p{N}]/u.test(after.slice(0, at)) ? [`${head} ; ${name}`] : [])];
    return parts.flatMap((part) => {
      let rest = part;
      for (const other of beside()) rest = without(rest, other) ?? rest;
      const says = entrySays(rest.replace(BESIDE, " "), { name, issuer: null, credentialId: null }, owners);
      return says.map(({ from, to }) => (GOES_ON.test(part) ? { from: from ?? to, ongoing: true } : { from, to }));
    });
  });
}
