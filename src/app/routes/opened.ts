// The /api/opened/:id route (story rt-78, PANT-4873): the tree under a job. Reads only.
import type { IncomingMessage, ServerResponse } from "node:http";

import { joinedInto } from "../../joined.ts";
import { opened, openedWithdrawn } from "../../opened.ts";
import { badRequest, fail, json, notFound, withTwin } from "../http.ts";

/**
 * - GET /api/opened/<id>: the tree under a job (employer or role), or the fact with empty groups for other kinds.
 *   A fact that was joined into another gives that one, under its own link: an address of before the join still opens.
 *   A withdrawn one gives its name and where it was written, with `withdrawn`.
 *   400 when id is not a positive integer, 404 when unknown or held, 409 no_twin without a twin.
 */
export function openedRoute(req: IncomingMessage, res: ServerResponse, opts: { home: string }, pathname: string): void {
  if (req.method !== "GET") return fail(res, 404, "not_found", "Nothing is here.");
  const rest = pathname.startsWith("/api/opened/") ? pathname.slice("/api/opened/".length) : "";
  if (rest.includes("/")) return fail(res, 404, "not_found", "Nothing is here.");
  if (!/^[1-9]\d*$/.test(rest)) throw badRequest();
  const id = Number(rest);
  if (!Number.isSafeInteger(id)) throw badRequest();

  const { value, importedAt } = withTwin(opts.home, (db) => {
    const into = joinedInto(db, id);
    const tree = opened(db, into ?? id) ?? openedWithdrawn(db, into ?? id);
    if (!tree) throw notFound();
    return tree;
  });
  json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
}
