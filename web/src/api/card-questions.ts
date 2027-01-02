// Types for card questions, POST /api/career-cards/answer-question (story rt-64b, PANT-4858) and
// GET /api/career-cards/questions (story rt-83, PANT-4879).
export type QuestionKind = "dates" | "one_or_two" | "employer_spelling" | "source_no" | "version" | "which_stay";

export interface QuestionPlace {
  link: string;
  name: string | null;
  passage: string;
  against?: true;
}

export interface QuestionChoice {
  choice: string;
  label: string;
  sources: QuestionPlace[];
  /** Of "dates": it stands on file, and none of these papers names the year. */
  unsaid?: true;
  /** Of "dates": what the owner answered before a paper came with another year. */
  yours?: true;
}

export interface Question {
  /** Key of the card line as it was shown. */
  print: string;
  kind: QuestionKind;
  /** One-way print of the question. */
  question: string;
  choices: QuestionChoice[];
  /** Of "dates" only: which end the sources differ on. */
  ends?: "start" | "end" | "both";
}

export type AnswerQuestionRequest =
  | { print: string; question: string; choice: string }
  | { print: string; question: string; dates: { from?: string; to?: string | null } }
  | { print: string; question: string; takeBack: true };

export interface AnswerQuestionReply {
  print: string;
  state: "answered" | "later";
}

export interface TakeBackQuestionReply {
  takenBack: true;
}

/** What a question is about: a page (`sosia:fact/<id>`), or a card in Waiting (`sosia:suggestion/<id>`). */
export interface QuestionAbout {
  link: string;
  name: string;
  /** Whose job it is, when it is not the job itself. */
  at?: string;
}

export type AskedQuestion = Question & { about: QuestionAbout };

export interface OpenQuestionsReply {
  total: number;
  questions: AskedQuestion[];
  /** The newest answers that may still be shown, by their question: the receipt of any other goes. */
  said: string[];
}
