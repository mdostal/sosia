// The routes under /api/spans (story rt-48): where each skill was used, for the owner's own window. They only read.
import type { IncomingMessage, ServerResponse } from "node:http";

import type { SpanRow, SpansAnswer, UndrawnAnswer } from "../../../web/src/api/spans.ts";
import { type AllSpans, allSpans, type Span } from "../../spans.ts";
import { trays } from "../../untied.ts";
import { badRequest, fail, json, withTwin } from "../http.ts";

const PAGE = 10;
/** Where a page ends: skill, work and suggestion name one undrawn span, and none of them changes when others come or go. */
const placeOf = (span: Span): number[] => [span.skill, span.work, span.suggestion ?? 0];
const order = (a: readonly number[], b: readonly number[]): number => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!;
const start = (row: SpanRow): string => row.spans[0]!.from!;

/** One row per skill, by its first year and then by name. */
function rowsOf({ spans, waiting, names }: AllSpans): SpanRow[] {
  const rows = new Map<number, SpanRow>();
  for (const span of [...spans, ...waiting]) {
    if (span.draw === "none") continue;
    const row = rows.get(span.skill) ?? { skill: span.skill, name: names.get(span.skill)!, spans: [] };
    row.spans.push(span);
    rows.set(span.skill, row);
  }
  for (const row of rows.values()) row.spans.sort((a, b) => (a.from! < b.from! ? -1 : a.from! > b.from! ? 1 : order(placeOf(a), placeOf(b))));
  return [...rows.values()].sort((a, b) => (start(a) < start(b) ? -1 : start(a) > start(b) ? 1 : a.name.localeCompare(b.name) || a.skill - b.skill));
}
const undrawnOf = ({ undrawn, waiting }: AllSpans): Span[] => [...undrawn, ...waiting.filter((span) => span.draw === "none")];

/**
 * - GET /api/spans: the bars, how many edges are held, and how many ties have no years to be drawn in. What waits is among them.
 * - GET /api/spans/undrawn?after=: those without years, ten a page.
 */
export function spansRoute(req: IncomingMessage, res: ServerResponse, opts: { home: string }, pathname: string, searchParams: URLSearchParams): void {
  if (req.method !== "GET" || (pathname !== "/api/spans" && pathname !== "/api/spans/undrawn")) return fail(res, 404, "not_found", "Nothing is here.");
  const read = <T>(make: (all: AllSpans) => T): void => {
    const { value, importedAt } = withTwin(opts.home, (db) => make(allSpans(db)));
    json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
  };
  if (pathname === "/api/spans") {
    const { value, importedAt } = withTwin(opts.home, (db) => {
      const all = allSpans(db);
      return { rows: rowsOf(all), held: all.held, undrawn: undrawnOf(all).length, trays: trays(db, all) } satisfies SpansAnswer;
    });
    return json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
  }
  const said = searchParams.get("after") || null;
  if (said !== null && !/^-?\d{1,15}\.-?\d{1,15}\.\d{1,15}$/.test(said)) throw badRequest();
  const after = said?.split(".").map(Number);
  read<UndrawnAnswer>((all) => {
    const left = undrawnOf(all).sort((a, b) => order(placeOf(a), placeOf(b))).filter((span) => !after || order(placeOf(span), after) > 0), page = left.slice(0, PAGE);
    return {
      items: page.map((span) => ({ skill: span.skill, name: all.names.get(span.skill)!, work: span.work, workName: span.viaName, paper: span.paper })),
      next: left.length > PAGE ? placeOf(page.at(-1)!).join(".") : null,
    };
  });
}
