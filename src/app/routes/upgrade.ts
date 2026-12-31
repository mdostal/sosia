// The routes under /api/upgrade (story rt-44): the way back after an upgrade, at this computer only.
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

import { z } from "zod";

import { twinDbPath } from "../../home.ts";
import { isDiskFull, whyNotOpen } from "../../twin-problem.ts";
import { LAST_VERSION, NothingToGoBackError, upgradeBack } from "../../upgrade-back.ts";
import { upgradeHeld } from "../../upgrade-held.ts";
import { twinFormat, upgradeTwin } from "../../upgrade.ts";
import { AppError, decisionError, fail, json, readJson } from "../http.ts";
import { installedVersion } from "../update.ts";

const Yes = z.object({ yes: z.literal(true) }).strict();

/** Why it did not happen, in the server's words. The window itself says that nothing was changed. */
function whyNot(error: unknown): AppError {
  if (isDiskFull(error)) return new AppError(409, "no_room", "There is not enough free space for a second copy of your twin.");
  const known = decisionError(error);
  return new AppError(known.status, known.code, known.code === "internal" ? "Something went wrong in Sosia." : known.message.replace(/[.;,]? *nothing was changed\.?$/i, "."));
}

/**
 * - GET /api/upgrade/back: what going back would lose. Nothing is done. `report` is null when there is nothing to go
 *   back to; `goneBack` is the mark of a twin that went back. What cannot be counted is an error, never a zero.
 * - POST /api/upgrade/back {yes: true}: goes back.
 * - POST /api/upgrade/again {yes: true}: the owner asks for the update again.
 */
export async function upgradeRoute(req: IncomingMessage, res: ServerResponse, opts: { home: string }, pathname: string, remote: boolean): Promise<void> {
  if (remote) return fail(res, 403, "forbidden", "Going back to how it was before the update is done at the computer Sosia runs on.");
  const { home } = opts;
  const held = () => {
    const mark = fs.existsSync(twinDbPath(home)) ? upgradeHeld(home, twinFormat(home)) : null;
    // A mark that could not be read names no version; the format still does.
    return mark && { ...mark, installVersion: mark.installVersion || (LAST_VERSION[mark.format] ?? "") };
  };
  if (pathname === "/api/upgrade/back" && req.method === "GET") {
    const version = installedVersion();
    try {
      const goneBack = held();
      return json(res, 200, { goneBack, report: goneBack || !fs.existsSync(twinDbPath(home)) ? null : upgradeBack(home), version });
    } catch (error) {
      if (error instanceof NothingToGoBackError) return json(res, 200, { goneBack: null, report: null, version, ...(error.olderIsCopy ? { olderIsCopy: true } : {}) });
      throw whyNot(error);
    }
  }
  if (req.method === "POST" && (pathname === "/api/upgrade/back" || pathname === "/api/upgrade/again")) {
    if (!Yes.safeParse(await readJson(req, 1024, "a yes")).success) return fail(res, 400, "bad_request", "That is not a yes.");
    if (pathname === "/api/upgrade/back") {
      try {
        return json(res, 200, upgradeBack(home, { yes: true }));
      } catch (error) {
        if (error instanceof NothingToGoBackError) return fail(res, 409, "decided", "There is nothing to go back to.");
        throw whyNot(error);
      }
    }
    if (!held()) return fail(res, 409, "decided", "This twin has the update already.");
    try {
      return json(res, 200, upgradeTwin(home, { asked: true }));
    } catch (error) {
      throw whyNot(whyNotOpen(error));
    }
  }
  return fail(res, 404, "not_found", "Nothing is here.");
}
