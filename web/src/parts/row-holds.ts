// What a job names at rest on the timeline: its first projects, its most used technologies, and how many sources say it.
// Pure, and made only from what the server already gives: what is held or forgotten is in none of it.
import type { FactRow } from "../api.ts";
import type { Span, SpanRow } from "../api/spans.ts";
import { parseEnd, parseWhen, type EmployerRow, type TimelineSpanInput } from "./timeline-rows.ts";

/** How many names stand at rest: one line in the chart, and about a line each on the phone. */
export const NAMED = { chart: { project: 3, technology: 4 }, list: { project: 2, technology: 3 } } as const;

interface TechUse {
  link: string;
  name: string;
  /** The tie that is surest: the owner's yes, then what was taken in, then what waits. */
  span: Span;
  works: number;
  sources: number;
}
export type TechsByWork = ReadonlyMap<string, ReadonlyArray<{ row: SpanRow; span: Span }>>;

export interface RowHolds {
  /** All of them, those with the most in them first. */
  projects: FactRow[];
  /** All of them, the most used first. */
  techs: TechUse[];
  /** null: nothing may be said of it. */
  sources: number | null;
}

/** Every technology on file, by the work it was used at. Made once for all rows. */
export function techsByWork(rows: readonly SpanRow[]): TechsByWork {
  const at = new Map<string, Array<{ row: SpanRow; span: Span }>>();
  for (const row of rows) {
    // One that only waits has no page to open.
    if (row.skill <= 0) continue;
    for (const span of row.spans) {
      if (span.state === "held" || span.state === "denied") continue;
      const list = at.get(span.via);
      if (list) list.push({ row, span });
      else at.set(span.via, [{ row, span }]);
    }
  }
  return at;
}

const SUREST: Record<Span["state"], number> = { yes: 0, taken_in: 1, waits: 2, held: 3, denied: 3 };
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "en");

/** How much a project holds: what was used in it, for whom it was, and how many sources name it. */
const held = (p: FactRow) => (p.technologies ?? 0) + (p.clients ?? 0) + (p.sources ?? p.evidence);

export function rowHolds(row: EmployerRow<FactRow>, byWork: TechsByWork): RowHolds {
  // A project that has a bar in this row is named there already.
  const drawn = new Set(row.datedItems.map((item) => item.link));
  const projects = row.projects.filter((p) => !drawn.has(p.link)).sort((a, b) => held(b) - held(a) || byName(a, b));
  const techs = new Map<number, TechUse>();
  for (const work of row.allLinks) {
    for (const { row: tech, span } of byWork.get(work) ?? []) {
      const seen = techs.get(tech.skill);
      if (!seen) techs.set(tech.skill, { link: `sosia:fact/${tech.skill}`, name: tech.name, span, works: 1, sources: span.sources });
      else {
        seen.works += 1;
        seen.sources += span.sources;
        if (SUREST[span.state] < SUREST[seen.span.state]) seen.span = span;
      }
    }
  }
  const used = [...techs.values()].sort((a, b) => b.works - a.works || b.sources - a.sources || byName(a, b));
  return {
    projects,
    techs: used,
    sources: sourcesSaying(row),
  };
}

/** How many sources say this job: those of the piece its name opens, so that the page says the same; where it has none, those of the role there that has most. */
function sourcesSaying(row: EmployerRow<FactRow>): number | null {
  const own = [row.employerFact, ...row.roles, ...(row.roles.length || row.employerFact ? [] : row.projects)].filter((f): f is FactRow => f !== null);
  const count = (f: FactRow | undefined) => (f ? (f.sources ?? f.evidence) : 0);
  const most = count(own.find((f) => f.link === row.openLink)) || Math.max(0, ...own.map(count));
  if (most > 0) return most;
  // None to count. That there is none is said only where that is known, and a yes of the owner stands for it.
  const known = own.length > 0 && own.every((f) => f.presence?.sources === "none") && own.some((f) => f.confirmed);
  return known ? 0 : null;
}

export const sourcesWords = (n: number | null): string => (n === null ? "" : n === 0 ? "only your own word" : `${n.toLocaleString("en")} ${n === 1 ? "source" : "sources"}`);

/** Lanes of the thin line in the list: work at the same time stands on a line of its own, the earliest on the first. */
export function stripLanes(items: readonly TimelineSpanInput[], nowMs: number): { lane: Map<string, number>; lanes: number } {
  const ends: number[] = [];
  const lane = new Map<string, number>();
  const timed = items
    .flatMap((item) => {
      const start = parseWhen(item.validFrom)?.t;
      if (start === undefined) return [];
      const end = item.end === "ongoing" ? nowMs : item.validTo ? parseEnd(item.validTo)! : start + 30 * 86_400_000;
      return [{ link: item.link, start, end }];
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  for (const { link, start, end } of timed) {
    let at = ends.findIndex((until) => until <= start);
    if (at < 0) at = ends.length;
    ends[at] = Math.max(end, start + 1);
    lane.set(link, at);
  }
  return { lane, lanes: Math.max(1, ends.length) };
}
