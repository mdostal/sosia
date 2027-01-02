// Routes for card questions: POST /api/career-cards/answer-question (rt-64b, D78), refused on a mirror, and
// GET /api/career-cards/questions (rt-83). Owner-only. Never leaks paper words in any error response.
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

import { z } from "zod";

import type { AnswerQuestionReply, OpenQuestionsReply, TakeBackQuestionReply } from "../../../web/src/api/card-questions.ts";
import { answersShown, answerQuestion, CardQuestionError, openQuestions, takeBackAnswer } from "../../card-questions.ts";
import { twinDbPath } from "../../home.ts";
import { DecisionError } from "../../record.ts";
import { AppError, badRequest, decisionError, fail, json, readJson, withTwin } from "../http.ts";

const AnswerBody = z
  .object({
    print: z.string().trim().min(1).max(128),
    question: z.string().trim().min(1).max(128),
    choice: z.string().trim().min(1).max(64),
  })
  .strict();

/** The dates the owner typed instead of a choice: `to: null` is "still there". */
const OwnDatesBody = z
  .object({
    print: z.string().trim().min(1).max(128),
    question: z.string().trim().min(1).max(128),
    dates: z.object({ from: z.string().max(10).optional(), to: z.string().max(10).nullable().optional() }).strict(),
  })
  .strict();

const TakeBackBody = z
  .object({
    print: z.string().trim().min(1).max(128),
    question: z.string().trim().min(1).max(128),
    takeBack: z.literal(true),
  })
  .strict();

const RequestBody = z.union([AnswerBody, OwnDatesBody, TakeBackBody]);

/**
 * POST /api/career-cards/answer-question:
 * - `{ print, question, choice }` answers or marks "later"
 * - `{ print, question, dates: { from?, to? } }` answers a question about dates with the owner's own, and says yes to nothing
 * - `{ print, question, takeBack: true }` takes back the answer and what it changed
 */
export async function cardQuestionsRoute(req: IncomingMessage, res: ServerResponse, opts: { home: string }): Promise<void> {
  if (req.method !== "POST") return fail(res, 404, "not_found", "Nothing is here.");
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");

  const raw = await readJson(req, 4096, "a question answer");
  const parsed = RequestBody.safeParse(raw);
  if (!parsed.success) return fail(res, 400, "bad_request", "That is not a question answer.");

  try {
    if ("takeBack" in parsed.data) {
      takeBackAnswer(opts.home, parsed.data.print, parsed.data.question);
      const reply: TakeBackQuestionReply = { takenBack: true };
      return json(res, 200, reply);
    }
    const result: AnswerQuestionReply = answerQuestion(opts.home, parsed.data);
    return json(res, 200, result);
  } catch (error) {
    if (error instanceof CardQuestionError) {
      const status = error.code === "bad_request" ? 400 : error.code === "not_found" ? 404 : 409;
      return fail(res, status, error.code, error.message);
    }
    if (error instanceof DecisionError) {
      const status = error.code === "not_found" ? 404 : 409;
      const code = error.code === "not_found" ? "not_found" : "decided";
      return fail(res, status, code, "This line could not be changed as requested. Look at it again.");
    }
    throw error instanceof AppError ? error : decisionError(error);
  }
}

/** GET /api/career-cards/questions?limit=3: what the sources disagree on, the first ones first (1 to 10), and how many there are. */
export function openQuestionsRoute(req: IncomingMessage, res: ServerResponse, opts: { home: string }, searchParams: URLSearchParams): void {
  if (req.method !== "GET") return fail(res, 404, "not_found", "Nothing is here.");
  const keys = [...searchParams.keys()], said = searchParams.get("limit") ?? "3";
  if (keys.length > 1 || keys.some((key) => key !== "limit") || !/^(?:[1-9]|10)$/.test(said)) throw badRequest();
  const { value, importedAt } = withTwin(opts.home, (db): OpenQuestionsReply => ({ ...openQuestions(db, { limit: Number(said) }), said: answersShown(db) }));
  return json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
}
