// Where a technology was used, read from its opened page (rt-81): one list, oldest first, whatever the places are, and
// how many of them count. Pure: the head, the list and the tests ask the same code. What waits is listed, never counted.
import type { GroupKind, Opened, OpenedLine } from "./Page.tsx";

const PLACES = ["employers", "roles", "projects", "clients"] as const satisfies readonly GroupKind[];
const TECHNOLOGIES: ReadonlySet<string> = new Set(["skill", "concept", "methodology"]);
export const isTechnology = (kind: string): boolean => TECHNOLOGIES.has(kind);

export type Years = { from: string | null; to: string | null };
export interface UsedPlace {
  kind: (typeof PLACES)[number];
  line: OpenedLine;
  /** A tie to the employer itself. Else it is named only for the role or the project under it, and says nothing by itself. */
  itself: boolean;
}

const counts = (line: OpenedLine): boolean => line.state !== "waits" && line.state !== "held" && line.state !== "denied";
/** The roles and projects that stand under a place. What a project used or brought is not a place. */
const inside = (line: OpenedLine): OpenedLine[] => (line.under ?? []).flatMap((group) => (group.kind === "roles" || group.kind === "projects" ? group.lines : []));
const starts = (years: Years): string => years.from ?? (years.to === "going" ? null : years.to) ?? "9999";

/** `kept`: some years here are not shown, so they cannot tell. A line whose state none under it has is a tie of its own. */
function speaksItself(line: OpenedLine, kept: boolean): boolean {
  const under = inside(line);
  if (line.sources.length || !under.length || (kept && !under.some((one) => one.state === line.state))) return true;
  const spans = joined(under.filter((one) => one.from || one.to));
  return (line.from !== null && !spans.some((span) => span.from === line.from)) || (line.to !== null && !spans.some((span) => span.to === line.to));
}

export function usedPlaces(opened: Opened): UsedPlace[] {
  const found = opened.groups.flatMap((group) => {
    const kind = PLACES.find((one) => one === group.kind);
    return kind ? group.lines.map((line): UsedPlace => ({ kind, line, itself: kind !== "employers" || speaksItself(line, Boolean(opened.head?.useDatesHeld)) })) : [];
  });
  return found.sort((a, b) => starts(a.line).localeCompare(starts(b.line)) || (a.line.name ?? "").localeCompare(b.line.name ?? "", "en"));
}

const month = (iso: string, end: boolean): number => Number(iso.slice(0, 4)) * 12 + (iso.length > 4 ? Number(iso.slice(5, 7)) - 1 : end ? 11 : 0);
/** Years that touch or overlap are one span. A gap is never filled, and a span with one date stands by itself. */
export function joined(spans: readonly Years[]): Years[] {
  const out: Years[] = [];
  let last: Years | undefined;
  for (const { from, to } of [...spans].sort((a, b) => starts(a).localeCompare(starts(b)))) {
    if (!from || !to) {
      if (!out.some((one) => one.from === from && one.to === to)) out.push({ from, to });
      continue;
    }
    if (last && (last.to === "going" || month(from, false) <= month(last.to!, true) + 1)) {
      if (last.to !== "going" && (to === "going" || month(to, true) > month(last.to!, true))) last.to = to;
      continue;
    }
    out.push((last = { from, to }));
  }
  return out;
}

/** Each tie of its own to a piece of work: the employer itself, and the roles and projects under it. */
export const usesOf = (places: readonly UsedPlace[]): OpenedLine[] => places.flatMap(({ line, itself }) => [...(itself ? [line] : []), ...inside(line)]);

const several = (n: number, one: string, more: string): string[] => (n ? [`${n} ${n === 1 ? one : more}`] : []);

type Counts = (line: OpenedLine) => boolean;
/** For a technology of which every place still waits: they are then told as "perhaps". */
export const anyPlace: Counts = () => true;

const isCounted = ({ line }: UsedPlace, which: Counts): boolean => which(line) || inside(line).some(which);
/** A tie of which nobody knows the stay is no other job where a stay at that employer counts already. */
const sameJob = (place: UsedPlace, places: readonly UsedPlace[], which: Counts): boolean =>
  Boolean(place.line.noStay) && places.some((other) => other !== place && other.kind === place.kind && other.line.link === place.line.link && isCounted(other, which));

/** "2 jobs", "1 job and 2 projects": what counts, or null where nothing does. */
export function countedWords(places: readonly UsedPlace[], which: Counts = counts): string | null {
  const counted = places.filter((place) => isCounted(place, which) && !sameJob(place, places, which));
  const of = (...kinds: string[]) => counted.filter((place) => kinds.includes(place.kind)).length;
  return [...several(of("employers", "roles"), "job", "jobs"), ...several(of("projects"), "project", "projects"), ...several(of("clients"), "client", "clients")].join(" and ") || null;
}

/** The years of what counts, as they are on file. */
export function countedYears(places: readonly UsedPlace[], which: Counts = counts): { spans: Years[]; someWithout: boolean } {
  const all = places.flatMap((place) => {
    const again = sameJob(place, places, which);
    const lines = place.itself && !again && which(place.line) ? [place.line] : inside(place.line).filter(which);
    return lines.map((line) => ({ line, again }));
  });
  return { spans: joined(all.map(({ line }) => line).filter((one) => one.from || one.to)), someWithout: all.some(({ line, again }) => !again && !line.from && !line.to) };
}

/** A client's years are those of the work for them. */
export const projectYears = (opened: Opened): Years[] =>
  joined(opened.groups.filter((group) => group.kind === "projects").flatMap((group) => group.lines.filter((line) => counts(line) && (line.from || line.to))));
