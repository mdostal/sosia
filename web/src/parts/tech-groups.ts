// Technologies of the same work and the same years are one line on the timeline, with all their names.
import type { Span, SpanRow } from "../api/spans.ts";

export interface TechGroup {
  /** The first by name. Its row is the row of them all. */
  lead: SpanRow;
  rows: SpanRow[];
}

/** What a bar looks like and says: two with the same are the same bar. How many sources each has stands on its own page. */
const looks = (s: Span) => [s.via, s.viaName, s.from, s.to, s.end, s.draw, s.state, s.conflict, s.datesHeld ?? false].join("\u0001");

export function groupTechs(rows: readonly SpanRow[]): TechGroup[] {
  const groups = new Map<string, TechGroup>();
  for (const row of [...rows].sort((a, b) => a.name.localeCompare(b.name, "en") || a.skill - b.skill)) {
    const key = row.spans.map(looks).sort().join("\u0002");
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { lead: row, rows: [row] });
  }
  return [...groups.values()];
}

export const skillKey = (row: SpanRow): string => `skill:${row.skill}`;

/** Each technology that has a page, by its link, with the row it stands in. */
export function techRowKeys(rows: readonly SpanRow[]): Map<string, string> {
  const keys = new Map<string, string>();
  for (const { lead, rows: all } of groupTechs(rows)) {
    if (!lead.spans.some((span) => span.from)) continue;
    for (const row of all) if (row.skill > 0) keys.set(`sosia:fact/${row.skill}`, skillKey(lead));
  }
  return keys;
}

const NAMED = 2;
/** "Bindery, Docklog and 10 more". */
export const groupName = ({ rows }: TechGroup): string =>
  rows.length === 1 ? rows[0]!.name : rows.length === 2 ? `${rows[0]!.name} and ${rows[1]!.name}` : `${rows.slice(0, NAMED).map((r) => r.name).join(", ")} and ${rows.length - NAMED} more`;
