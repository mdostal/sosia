// GET /api/career-cards/questions (story rt-83, PANT-4879). Apart from its types, which the server reads too.
import { get } from "../api.ts";
import type { OpenQuestionsReply } from "./card-questions.ts";

/** What the sources disagree on, the first ones first; `limit` 1 to 10. */
export const getOpenQuestions = (limit = 3): Promise<OpenQuestionsReply> => get<OpenQuestionsReply>("/api/career-cards/questions", { limit });
