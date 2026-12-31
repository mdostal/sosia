// rt-21. A skill or a project may be marked work, outside work, or both.
// No mark means not said. Nothing here guesses a mark from a job, a title or a side name.
// Years count what was done: dates on the piece, dates on projects it was practiced in,
// or the owner's own word ("since 2009"). A job title never counts.

export const LIFE_MARKS = ["work", "outside", "both"] as const;
export type LifeMark = (typeof LIFE_MARKS)[number];
export const NOT_SAID = "Work or outside work has not been said.";
export const ownWord = (since: string): string => `since ${since}, your own word`;

export function lifeOf(attributes: Record<string, unknown> | null | undefined): LifeMark | null {
  const value = attributes?.life;
  return value === "work" || value === "outside" || value === "both" ? value : null;
}

export function lifeWords(mark: LifeMark | null): string {
  if (mark === "work") return "Work.";
  if (mark === "outside") return "Outside work.";
  if (mark === "both") return "Work and outside work.";
  return NOT_SAID;
}

/**
 * Whether something with this mark shows where `asks` is what the owner said the place is about.
 * No mark is not a no, and both shows anywhere. While the owner has not said what a place is about,
 * it may be work, so what is marked outside work only stays out of it.
 */
export function shownOn(mark: LifeMark | null, asks: "work" | "outside" | null): boolean {
  if (!mark || mark === "both") return true;
  return mark === (asks ?? "work");
}

const yearOf = (text: string | null | undefined): number | null => {
  const match = text && /^(\d{4})/.exec(text.trim());
  return match ? Number(match[1]) : null;
};

export interface Practice {
  years: number | null;
  lastUse: string | null;
  /** Set only when the span rests on the owner's own word. */
  words: string | null;
}

/** A checked calendar date, or a year. Invalid months and days are refused. */
export function checkedDate(text: string): string | null {
  const year = /^(\d{4})$/.exec(text.trim());
  if (year) return year[1]!;
  const month = /^(\d{4})-(\d{2})$/.exec(text.trim());
  if (month && Number(month[2]) >= 1 && Number(month[2]) <= 12) return `${month[1]}-${month[2]}`;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!day) return null;
  const at = new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])));
  return at.getUTCFullYear() === Number(day[1]) && at.getUTCMonth() === Number(day[2]) - 1 && at.getUTCDate() === Number(day[3]) ? `${day[1]}-${day[2]}-${day[3]}` : null;
}

/** Years and last use from what was done. `pieces` are projects, courses and the like: the caller never passes a role or an employer. */
export function practiceSpan(
  node: { validFrom: string | null; validTo: string | null; lastPracticedAt: string | null; attributes: Record<string, unknown> },
  pieces: ReadonlyArray<{ from: string | null; to: string | null }>,
  _now: string,
): Practice {
  const own = node.attributes.sinceOwn === true && typeof node.attributes.since === "string" ? node.attributes.since.trim() : null;
  const closed = [
    node.validFrom && node.validTo ? { from: node.validFrom, to: node.validTo } : null,
    ...pieces.filter((piece) => piece.from && piece.to),
  ].filter((piece): piece is { from: string; to: string } => piece !== null);
  const startYear = closed.map((piece) => yearOf(piece.from)).filter((year): year is number => year !== null);
  const endYear = closed.map((piece) => yearOf(piece.to)).filter((year): year is number => year !== null);
  const years = startYear.length && endYear.length ? Math.max(0, Math.max(...endYear) - Math.min(...startYear)) : null;
  const lastUse = node.lastPracticedAt;
  if (!closed.length && own) return { years: null, lastUse, words: ownWord(own) };
  return { years, lastUse, words: years !== null ? (own ? `${ownWord(own)}. Dates on what was done.` : "Dates on what was done.") : null };
}
