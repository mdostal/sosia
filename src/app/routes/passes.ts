// Routes for automatic acceptance (story rt-27b, D78): GET /api/auto, POST /api/auto/look|set|run|undo|again.
// Owner-only; never opens passes (never passes `open: true`); never leaks paper words in any error response.
import type { IncomingMessage, ServerResponse } from "node:http";

import { z } from "zod";

import type { AutoAgain, AutoLog, AutoLook, AutoPass, AutoSettings, AutoUndo } from "../../../web/src/api/passes.ts";
import { AUTO_LEVELS, autoLog, lookAuto, NotYetError, runAuto, setAuto, takeAgain, undoAuto } from "../../auto-accept.ts";
import { getMeta } from "../../home.ts";
import { MirrorError } from "../../record.ts";
import { AppError, badRequest, decisionError, fail, json, openForRequest, readJson, withTwin } from "../http.ts";

const POSITIVE = z.number().int().positive();
const LEVEL = z.enum(AUTO_LEVELS);

const LookBody = z.object({ level: LEVEL.optional() }).strict();
const SetBody = z
  .object({ enabled: z.boolean().optional(), level: LEVEL.optional() })
  .strict()
  .refine((v) => v.enabled !== undefined || v.level !== undefined);
const RunBody = z.object({ level: LEVEL.optional() }).strict();
const WhichBody = z.union([
  z.object({ line: POSITIVE }).strict(),
  z.object({ job: POSITIVE }).strict(),
  z.object({ pass: POSITIVE }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);
const AgainBody = z.union([
  z.object({ press: z.string().min(1).max(4096) }).strict(),
  WhichBody,
]);

const defined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

/**
 * Automatic acceptance routes:
 * - GET /api/auto?before= : switch and log, newest first, writes nothing (reads off while shut)
 * - POST /api/auto/look : what a pass would do, writes nothing (409 mirror on a copy of GigRadar)
 * - POST /api/auto/set | /run | /undo | /again : 409 not_yet while passes are shut
 */
export async function passesRoute(
  req: IncomingMessage,
  res: ServerResponse,
  opts: { home: string },
  pathname: string,
  searchParams: URLSearchParams,
): Promise<void> {
  try {
    if (pathname === "/api/auto" && req.method === "GET") {
      const rawBefore = searchParams.get("before");
      if (rawBefore !== null && !/^[1-9]\d*$/.test(rawBefore)) throw badRequest("That is not a page of the log.");
      const { value, importedAt } = withTwin(opts.home, (db): AutoLog => autoLog(db, rawBefore ? { before: Number(rawBefore) } : {}));
      return json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
    }
    if (req.method !== "POST") return fail(res, 404, "not_found", "Nothing is here.");

    if (pathname === "/api/auto/look") {
      const parsed = LookBody.safeParse(await readJson(req, 4096, "what to look at"));
      if (!parsed.success) throw badRequest("Choose careful or wide, or send an empty object.");
      const db = openForRequest(opts.home);
      try {
        if (getMeta(db, "mode") === "mirror") throw new MirrorError();
      } finally {
        db.close();
      }
      const look: AutoLook = await lookAuto(opts.home, parsed.data.level);
      return json(res, 200, look);
    }

    if (pathname === "/api/auto/set") {
      const parsed = SetBody.safeParse(await readJson(req, 4096, "automatic acceptance"));
      if (!parsed.success) throw badRequest("Say enabled, level, or both.");
      const settings: AutoSettings = setAuto(opts.home, defined(parsed.data));
      return json(res, 200, settings);
    }

    if (pathname === "/api/auto/run") {
      const parsed = RunBody.safeParse(await readJson(req, 4096, "a pass"));
      if (!parsed.success) throw badRequest("Choose careful or wide, or send an empty object.");
      const pass: AutoPass = await runAuto(opts.home, defined(parsed.data));
      return json(res, 200, pass);
    }

    if (pathname === "/api/auto/undo") {
      const parsed = WhichBody.safeParse(await readJson(req, 4096, "what to undo"));
      if (!parsed.success) throw badRequest("Name one line, one job, one pass, or all.");
      const undone: AutoUndo = await undoAuto(opts.home, parsed.data);
      return json(res, 200, undone);
    }

    if (pathname === "/api/auto/again") {
      const parsed = AgainBody.safeParse(await readJson(req, 4096, "what to take in again"));
      if (!parsed.success) throw badRequest("Name a press, one line, one job, one pass, or all.");
      const again: AutoAgain = await takeAgain(opts.home, "press" in parsed.data ? parsed.data.press : parsed.data);
      return json(res, 200, again);
    }

    return fail(res, 404, "not_found", "Nothing is here.");
  } catch (error) {
    if (error instanceof NotYetError) return fail(res, 409, "not_yet", `${error.message}.`);
    if (error instanceof AppError) throw error;
    throw decisionError(error);
  }
}
