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

/**
 * From one date to another. `to` is "going" only where a source says so. Null when neither is on file.
 * `lasts`: a job, a role, a project or a client has an end to miss; a result or a certificate has only its date.
 */
export function formatDates(from: string | null, to: string | null, lasts = true): string | null {
  if (from && to === "going") return `${formatShortDate(from)}, still going`;
  if (from && to) {
    const f = formatShortDate(from);
    const t = formatShortDate(to);
    if (f === t) return from.length === 4 ? `some time in ${f}` : f;
    return `${f} to ${t}`;
  }
  if (from) return lasts ? `${formatShortDate(from)}, end not on file` : formatShortDate(from);
  if (!to) return null;
  return to === "going" ? "still going" : `until ${formatShortDate(to)}`;
}
