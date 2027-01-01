// Types for card questions and POST /api/career-cards/answer-question (story rt-64b, PANT-4858).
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
}

export interface Question {
  /** Key of the card line as it was shown. */
  print: string;
  kind: QuestionKind;
  /** One-way print of the question. */
  question: string;
  choices: QuestionChoice[];
}

export type AnswerQuestionRequest =
  | { print: string; question: string; choice: string }
  | { print: string; question: string; takeBack: true };

export interface AnswerQuestionReply {
  print: string;
  state: "answered" | "later";
}

export interface TakeBackQuestionReply {
  takenBack: true;
}
