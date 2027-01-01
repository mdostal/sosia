// Route for card questions (story rt-64b, D78): POST /api/career-cards/answer-question.
// Owner-only; refused on a mirror. Never leaks paper words in any error response.
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

import { z } from "zod";

import type { AnswerQuestionReply, TakeBackQuestionReply } from "../../../web/src/api/card-questions.ts";
import { answerQuestion, CardQuestionError, takeBackAnswer } from "../../card-questions.ts";
import { twinDbPath } from "../../home.ts";
import { DecisionError } from "../../record.ts";
import { AppError, decisionError, fail, json, readJson } from "../http.ts";

const AnswerBody = z
  .object({
    print: z.string().trim().min(1).max(128),
    question: z.string().trim().min(1).max(128),
    choice: z.string().trim().min(1).max(64),
  })
  .strict();

const TakeBackBody = z
  .object({
    print: z.string().trim().min(1).max(128),
    question: z.string().trim().min(1).max(128),
    takeBack: z.literal(true),
  })
  .strict();

const RequestBody = z.union([AnswerBody, TakeBackBody]);

/**
 * POST /api/career-cards/answer-question:
 * - `{ print, question, choice }` answers or marks "later"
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
