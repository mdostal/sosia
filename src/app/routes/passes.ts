// Routes for automatic acceptance (rt-27b, rt-28a, rt-28b, rt-86, D78): GET /api/auto and /api/auto/judge, POST /api/auto/look|set|run|undo|again|notice|rate|rate/back.
// Owner-only; never leaks paper words in any error response.
import type { IncomingMessage, ServerResponse } from "node:http";

import { z } from "zod";

import type { AutoAgain, AutoLog, AutoLook, AutoPass, AutoRated, AutoRatedBack, AutoSetResult, AutoUndo, JudgeHand, JudgeRest } from "../../../web/src/api/passes.ts";
import * as autoAccept from "../../auto-accept.ts";
import { answerAutoNotice, AUTO_LEVELS, AUTO_RATINGS, AUTO_REASONS, autoOverview, judgeAgain, judgeHand, lookAuto, rateAuto, setAuto, takeAgain, takeBackRating, undoAuto, type AutoOverviewOptions } from "../../auto-accept.ts";
import { getMeta, setMeta } from "../../home.ts";
import { DecisionError, MirrorError, write } from "../../record.ts";
import { AppError, badRequest, decisionError, fail, json, openForRequest, readJson, withTwin } from "../http.ts";

const POSITIVE = z.number().int().positive();
const LEVEL = z.enum(AUTO_LEVELS);
const PRESS = z.string().min(1).max(4096);

const LookBody = z.object({ level: LEVEL.optional() }).strict();
const SetBody = z
  .object({ enabled: z.boolean().optional(), level: LEVEL.optional() })
  .strict()
  .refine((v) => v.enabled !== undefined || v.level !== undefined);
const RunBody = z.object({ level: LEVEL.optional(), limit: POSITIVE.max(10_000).optional() }).strict();
const WhichBody = z.union([
  z.object({ line: POSITIVE }).strict(),
  z.object({ job: POSITIVE, pass: POSITIVE.optional() }).strict(),
  z.object({ pass: POSITIVE }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);
const UndoBody = z.union([
  z.object({ line: POSITIVE, limit: POSITIVE.max(500).optional(), press: PRESS.optional() }).strict(),
  z.object({ job: POSITIVE, pass: POSITIVE.optional(), limit: POSITIVE.max(500).optional(), press: PRESS.optional() }).strict(),
  z.object({ pass: POSITIVE, limit: POSITIVE.max(500).optional(), press: PRESS.optional() }).strict(),
  z.object({ all: z.literal(true), limit: POSITIVE.max(500).optional(), press: PRESS.optional() }).strict(),
]);
const AgainBody = z.union([
  z.object({ press: PRESS }).strict(),
  WhichBody,
]);
/** The other cards of the hand: the answer says how each stands after it. */
const REST = z.array(POSITIVE).max(20).optional();
const RateBody = z
  .object({ id: POSITIVE, rating: z.enum(AUTO_RATINGS), reason: z.enum(AUTO_REASONS).optional(), rest: REST })
  .strict()
  .refine((v) => v.reason === undefined || v.rating === "wrong");
const RateBackBody = z.object({ id: POSITIVE, rest: REST }).strict();
const NoticeBody = z.object({ pass: POSITIVE }).strict();

const defined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

interface AutoMetaSnapshot {
  enabled: string | null;
  level: string | null;
  offSince: string | null;
}

/** What is left of the hand. The answer is saved by now, so a fault here only leaves this out. */
function restOf(home: string, ids: number[] | undefined): { rest?: JudgeRest[] } {
  if (!ids) return {};
  try { return { rest: withTwin(home, (db) => judgeAgain(db, ids)).value }; } catch { return {}; }
}

function assertNotMirror(home: string): AutoMetaSnapshot {
  const db = openForRequest(home);
  try {
    if (getMeta(db, "mode") === "mirror") throw new MirrorError();
    return {
      enabled: getMeta(db, "auto_enabled"),
      level: getMeta(db, "auto_level"),
      offSince: getMeta(db, "auto_off_since"),
    };
  } finally {
    db.close();
  }
}

function restoreAutoMeta(home: string, prev: AutoMetaSnapshot): void {
  write(home, (db) => {
    const restore = (key: string, value: string | null) => {
      if (value === null) db.prepare("DELETE FROM twin_meta WHERE key = ?").run(key);
      else setMeta(db, key, value);
    };
    restore("auto_enabled", prev.enabled);
    restore("auto_level", prev.level);
    restore("auto_off_since", prev.offSince);
  });
}

/**
 * Automatic acceptance routes:
 * - GET /api/auto?before=&limit=&pass=&job=&kind=&passes= : switch and log by pass and job, 50 lines a page, writes nothing (opens read-only on a copy of GigRadar)
 * - POST /api/auto/look : what a pass would do, counts per kind, wideWouldAdd, 3 examples, writes nothing (409 mirror on a copy of GigRadar)
 * - GET /api/auto/judge : a hand of up to 20 lines to judge, writes nothing
 * - POST /api/auto/rate : what the owner says of one line; /rate/back takes it back with what it did
 * - POST /api/auto/set | /run | /undo | /again | /notice | /rate | /rate/back : 409 mirror on a copy of GigRadar
 */
export async function passesRoute(
  req: IncomingMessage,
  res: ServerResponse,
  opts: { home: string; passesOpen?: boolean },
  pathname: string,
  searchParams: URLSearchParams,
): Promise<void> {
  const openOpt = opts.passesOpen === true ? { open: true } : {};
  try {
    if (pathname === "/api/auto" && req.method === "GET") {
      const query: AutoOverviewOptions = { ...openOpt };
      const rawBefore = searchParams.get("before");
      if (rawBefore !== null) {
        if (!/^[1-9]\d*$/.test(rawBefore)) throw badRequest("That is not a page of the log.");
        query.before = Number(rawBefore);
      }
      const rawLimit = searchParams.get("limit");
      if (rawLimit !== null) {
        if (!/^[1-9]\d*$/.test(rawLimit) || Number(rawLimit) > 50) throw badRequest("A page holds up to 50 lines.");
        query.limit = Number(rawLimit);
      }
      const rawPass = searchParams.get("pass");
      if (rawPass !== null) {
        if (!/^[1-9]\d*$/.test(rawPass)) throw badRequest("That is not a pass.");
        query.pass = Number(rawPass);
      }
      const rawPasses = searchParams.get("passes");
      if (rawPasses !== null) {
        if (!/^[1-9]\d*$/.test(rawPasses) || Number(rawPasses) > 200) throw badRequest("Too many passes asked at once.");
        query.passesLimit = Number(rawPasses);
      }
      const rawJob = searchParams.get("job");
      if (rawJob !== null) {
        if (!rawJob || rawJob.length > 200) throw badRequest("That is not a job.");
        query.job = rawJob;
      }
      const rawKind = searchParams.get("kind");
      if (rawKind !== null) {
        if (!rawKind || rawKind.length > 40) throw badRequest("That is not a kind.");
        query.kind = rawKind;
      }
      const { value, importedAt } = withTwin(opts.home, (db): AutoLog => autoOverview(db, query));
      return json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
    }
    if (pathname === "/api/auto/judge" && req.method === "GET") {
      const { value, importedAt } = withTwin(opts.home, (db): JudgeHand => judgeHand(db));
      return json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
    }
    if (req.method !== "POST") return fail(res, 404, "not_found", "Nothing is here.");

    if (pathname === "/api/auto/look") {
      const parsed = LookBody.safeParse(await readJson(req, 4096, "what to look at"));
      if (!parsed.success) throw badRequest("Choose careful or wide, or send an empty object.");
      assertNotMirror(opts.home);
      const look: AutoLook = await lookAuto(opts.home, parsed.data.level, openOpt);
      return json(res, 200, look);
    }

    if (pathname === "/api/auto/set") {
      const parsed = SetBody.safeParse(await readJson(req, 4096, "automatic acceptance"));
      if (!parsed.success) throw badRequest("Say enabled, level, or both.");
      const prevMeta = assertNotMirror(opts.home);
      const settings = setAuto(opts.home, defined(parsed.data), openOpt);
      let result: AutoSetResult = settings;
      if (parsed.data.enabled === true) {
        try {
          const pass = await autoAccept.runAuto(opts.home, { ...openOpt });
          result = { ...settings, pass };
        } catch (error) {
          if (!(error instanceof DecisionError && error.message.includes("runs already"))) {
            let reverted = false;
            try {
              restoreAutoMeta(opts.home, prevMeta);
              reverted = true;
            } catch {
              reverted = false;
            }
            if (!reverted) {
              const mapped = error instanceof AppError ? error : decisionError(error);
              return json(res, 200, { ...settings, runError: mapped.message });
            }
            throw error;
          }
        }
      }
      return json(res, 200, result);
    }

    if (pathname === "/api/auto/run") {
      const parsed = RunBody.safeParse(await readJson(req, 4096, "a pass"));
      if (!parsed.success) throw badRequest("Choose careful or wide, or send an empty object.");
      assertNotMirror(opts.home);
      const pass: AutoPass = await autoAccept.runAuto(opts.home, { ...defined(parsed.data), ...openOpt });
      return json(res, 200, pass);
    }

    if (pathname === "/api/auto/undo") {
      const parsed = UndoBody.safeParse(await readJson(req, 4096, "what to undo"));
      if (!parsed.success) throw badRequest("Name one line, one job, one pass, or all.");
      assertNotMirror(opts.home);
      const { limit, press, ...which } = parsed.data;
      const undone: AutoUndo = await undoAuto(opts.home, defined(which) as Parameters<typeof undoAuto>[1], {
        ...(limit !== undefined ? { limit } : {}),
        ...(press !== undefined ? { press } : {}),
        ...openOpt,
      });
      return json(res, 200, undone);
    }

    if (pathname === "/api/auto/again") {
      const parsed = AgainBody.safeParse(await readJson(req, 4096, "what to take in again"));
      if (!parsed.success) throw badRequest("Name a press, one line, one job, one pass, or all.");
      assertNotMirror(opts.home);
      const again: AutoAgain = await takeAgain(
        opts.home,
        "press" in parsed.data ? parsed.data.press : (defined(parsed.data) as Parameters<typeof takeAgain>[1]),
        openOpt,
      );
      return json(res, 200, again);
    }

    if (pathname === "/api/auto/rate") {
      const parsed = RateBody.safeParse(await readJson(req, 4096, "what you say of a line"));
      if (!parsed.success) throw badRequest("Say right, wrong or not sure of one line. Only wrong takes a reason.");
      assertNotMirror(opts.home);
      const { id, rating, reason, rest } = parsed.data;
      const rated: AutoRated = await rateAuto(opts.home, { id, rating, ...(reason ? { reason } : {}) }, openOpt);
      return json(res, 200, { ...rated, ...restOf(opts.home, rest) });
    }

    if (pathname === "/api/auto/rate/back") {
      const parsed = RateBackBody.safeParse(await readJson(req, 4096, "what to take back"));
      if (!parsed.success) throw badRequest("Name one line.");
      assertNotMirror(opts.home);
      const back: AutoRatedBack = await takeBackRating(opts.home, parsed.data.id, openOpt);
      return json(res, 200, { ...back, ...restOf(opts.home, parsed.data.rest) });
    }

    if (pathname === "/api/auto/notice") {
      const parsed = NoticeBody.safeParse(await readJson(req, 4096, "the notice"));
      if (!parsed.success) throw badRequest("Name the pass of the notice.");
      assertNotMirror(opts.home);
      const answered = answerAutoNotice(opts.home, parsed.data.pass, openOpt);
      return json(res, 200, answered);
    }

    return fail(res, 404, "not_found", "Nothing is here.");
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw decisionError(error);
  }
}
