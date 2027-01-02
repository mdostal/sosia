// How a date on file is said, in Record's lists and on the lines of an opened page. One place, so
// that the two never differ. A date is never guessed: what is not on file is said to be not on file.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2019-01" and "2019-01-31" are "Jan 2019"; a year stays a year; anything else stays as written. */
export function formatShortDate(iso: string): string {
  if (iso === "going") return "still going";
  if (iso.length === 4) return iso;
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month} ${m[1]}` : iso;
}

const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Written out: "31 December 2026", "December 2026" where no day is on file, a year as a year. The day as the twin wrote it down. */
export function formatLongDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(iso);
  const month = m && LONG_MONTHS[Number(m[2]) - 1];
  if (!m || !month) return iso;
  return [m[3] && Number(m[3]), month, m[1]].filter(Boolean).join(" ");
}

/** The same inside a span that came as words: "2019-03 to going" is "March 2019, still going". */
export const writeOutDates = (span: string): string => span.replace(/ to going$/, ", still going").replace(/\d{4}-\d{2}(?:-\d{2})?/g, formatLongDate);

/** A certificate's end as a phrase: "ran out Jun 2019", or "runs out Jun 2030" while that is still to come. */
export function expiryWords(to: string, now = new Date().toISOString()): string {
  return `${to.slice(0, 7) < now.slice(0, to.slice(0, 7).length) ? "ran out" : "runs out"} ${formatShortDate(to)}`;
}

/** The spans of a technology's use, as they are, never joined over a gap. A span with one date says which it is. */
export const spansSaid = (spans: ReadonlyArray<{ from: string | null; to: string | null }>, ending?: string | null): string[] =>
  spans.flatMap((s) => formatDates(s.from, s.to, true, ending) ?? []);

/**
 * From one date to another. `to` is "going" only where a source says so. Null when neither is on file.
 * `lasts`: a job, a role, a project or a client has an end; a result or a certificate has only its date.
 * `ending`: what is said of an end that is not there (parts/missing.ts). Without it, nothing is.
 */
export function formatDates(from: string | null, to: string | null, lasts = true, ending?: string | null): string | null {
  if (from && to === "going") return `${formatShortDate(from)}, still going`;
  if (from && to) {
    const f = formatShortDate(from);
    const t = formatShortDate(to);
    if (f === t) return from.length === 4 ? `some time in ${f}` : f;
    // No range runs backwards: where what is on file would, each side is said by itself.
    const n = Math.min(from.length, to.length);
    if (from.slice(0, n) > to.slice(0, n)) return `start ${f}, end ${t}`;
    return `${f} to ${t}`;
  }
  if (from && !lasts) return formatShortDate(from);
  if (from) return ending ? `${formatShortDate(from)}, ${ending}` : `from ${formatShortDate(from)}`;
  if (!to) return null;
  return to === "going" ? "still going" : `until ${formatShortDate(to)}`;
}

/** Years only, for a place to choose or a receipt: "2012 to 2018", "2021 to now", "from 2012" where no end is on file. Null when neither is. */
export function yearsSaid({ from, to }: { from: string | null; to: string | null }): string | null {
  const a = from?.slice(0, 4), b = to === "going" ? "now" : to?.slice(0, 4);
  if (a && b) return a === b ? a : `${a} to ${b}`;
  return a ? `from ${a}` : to === "going" ? "still going" : b ? `until ${b}` : null;
}
