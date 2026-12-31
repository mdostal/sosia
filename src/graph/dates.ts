// Dates the way a source writes them: "Mar 2019", "03/2019", "Present". Read
// when a fact is shown and never stored, so a copied row stays as it was
// copied. Never guessed: what cannot be read stays unknown, and an end that is
// not on file is neither "still going" nor "left".
import type { CareerNodeKind } from "./schema.ts";

export type WrittenDate = { at: string } | { ongoing: true };

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** "Mar", "Sept" and "March" are months; "Marble" is not. */
function monthOf(word: string): string | null {
  const at = MONTHS.findIndex((name) => name.startsWith(word.toLowerCase()));
  return at < 0 ? null : String(at + 1).padStart(2, "0");
}
const within = (text: string, last: number): string | null => (Number(text) >= 1 && Number(text) <= last ? text.padStart(2, "0") : null);
const joined = (...parts: Array<string | null>): WrittenDate | null => (parts.includes(null) ? null : { at: parts.join("-") });

/** One written date, or null when it cannot be read. A season gives its year only. */
export function readWrittenDate(value: unknown): WrittenDate | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (/^(present|current|now|today)$/i.test(text)) return { ongoing: true };
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(text))) return joined(m[1]!, ...(m[2] ? [within(m[2], 12)] : []), ...(m[3] ? [within(m[3], 31)] : []));
  if ((m = /^(\d{1,2})\/(\d{4})$/.exec(text))) return joined(m[2]!, within(m[1]!, 12));
  if ((m = /^(?:spring|summer|autumn|fall|winter),? (\d{4})$/i.exec(text))) return { at: m[1]! };
  if ((m = /^([a-z]{3,9})\.?,? (\d{4})$/i.exec(text))) return joined(m[2]!, monthOf(m[1]!));
  if ((m = /^(\d{1,2}) ([a-z]{3,9})\.? (\d{4})$/i.exec(text))) return joined(m[3]!, monthOf(m[2]!), within(m[1]!, 31));
  if ((m = /^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/i.exec(text))) return joined(m[3]!, monthOf(m[1]!), within(m[2]!, 31));
  return null;
}

/** Kinds whose written dates say when they were true. A skill's may be a certificate's, and its end would make the skill look old. */
const DATED: ReadonlySet<CareerNodeKind> = new Set<CareerNodeKind>(["role", "employer", "client", "project", "education"]);

export interface FactDates {
  from: string | null;
  to: string | null;
  /** "unknown": no end is on file. Never read that as still going. */
  end: "known" | "ongoing" | "unknown";
  /** True when a date here was read from the source's own words. */
  read: boolean;
}

/**
 * When a fact was true. A stored date always wins; a written one fills what is
 * missing. `mixed` is asked only when a written date would be used, and says
 * that the words may come from more than one job. Written dates that make the
 * fact end before it starts are dropped.
 */
export function datesOf(fact: { kind: CareerNodeKind; validFrom: string | null; validTo: string | null; attributes: Record<string, unknown> }, mixed: () => boolean = () => false): FactDates {
  const { validFrom, validTo } = fact;
  const stored: FactDates = { from: validFrom, to: validTo, end: validTo ? "known" : "unknown", read: false };
  if (!DATED.has(fact.kind) || (validFrom && validTo)) return stored;
  const start = validFrom ? null : readWrittenDate(fact.attributes.start);
  const end = validTo ? null : readWrittenDate(fact.attributes.end);
  const from = validFrom ?? (start && "at" in start ? start.at : null);
  const to = validTo ?? (end && "at" in end ? end.at : null);
  const ongoing = end !== null && "ongoing" in end;
  if (from === validFrom && to === validTo && !ongoing) return stored;
  if (from && to) {
    const shared = Math.min(from.length, to.length);
    if (from.slice(0, shared) > to.slice(0, shared)) return stored;
  }
  if (mixed()) return stored;
  return { from, to, end: to ? "known" : ongoing ? "ongoing" : "unknown", read: true };
}
