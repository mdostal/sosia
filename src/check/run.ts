// The forty questions before a release (story ap-13): asking them. The price
// is said first, and nothing is sent until somebody confirms it. Each
// question is asked in a chat of its own, through the same engine, tools and
// link check as the chat screen; then the answers are scored (score.ts).
import type { DatabaseSync } from "node:sqlite";

import { ask, SYSTEM, type Conversation, type Engine } from "../model/chat.ts";
import type { Passage } from "../model/for-model.ts";
import { fewAtOnce, score, type Asked, type Judge, type Question, type Report } from "./score.ts";

/** US dollars for a million tokens in and a million out. */
export interface Rates {
  inPerMillion: number;
  outPerMillion: number;
}
export interface Tokens {
  input: number;
  output: number;
}

/** Shown the price; true only when the person said yes. */
export type Confirm = (text: string) => Promise<boolean>;

// Rough sizes, on the high side: the system words and tool descriptions go in
// with every step, a question takes a few tool steps, each brings passages back.
const CHARS_PER_TOKEN = 4;
const TOOLS_TOKENS = 600;
const STEPS = 4;
const PASSAGES_TOKENS = 800;
const ANSWER_TOKENS = 250;
const SENTENCES = 3;
const JUDGE_TOKENS = 400;
const VERDICT_TOKENS = 15;

const tokensOf = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN);

/** The tokens the answers will take, about. */
export function estimate(questions: Question[]): Tokens {
  const perStep = tokensOf(SYSTEM) + TOOLS_TOKENS;
  return questions.reduce(
    (sum, question) => ({ input: sum.input + STEPS * (perStep + tokensOf(question.question)) + (STEPS * (STEPS - 1) * PASSAGES_TOKENS) / 2, output: sum.output + ANSWER_TOKENS + STEPS * 40 }),
    { input: 0, output: 0 },
  );
}

/** The tokens the judge will take, about. */
export function estimateJudge(questions: Question[]): Tokens {
  return { input: questions.length * SENTENCES * JUDGE_TOKENS, output: questions.length * SENTENCES * VERDICT_TOKENS };
}

const usd = (tokens: Tokens, rates: Rates): number => (tokens.input * rates.inPerMillion + tokens.output * rates.outPerMillion) / 1_000_000;

/** One line about what it costs. Without rates Sosia does not guess a price. */
export function priceLine(tokens: Tokens, rates: Rates | null): string {
  const size = `about ${tokens.input.toLocaleString("en-US")} tokens in and ${tokens.output.toLocaleString("en-US")} out`;
  if (!rates) return `${size}; on your plan, or at rates Sosia was not given (--price-in, --price-out)`;
  return `${size}, about $${usd(tokens, rates).toFixed(2)}`;
}

export interface CheckInput {
  db: DatabaseSync;
  questions: Question[];
  engine: Engine;
  judge: Judge;
  confirm: Confirm;
  /** The answering model's rates, or null when they are not known. */
  price: Rates | null;
  /** The judge's rates, when they differ from the answering model's. */
  judgePrice?: Rates | null;
  /** Told after each answer, so a person can watch it go. */
  onAnswer?: (asked: Asked, at: number, of: number) => void;
  signal?: AbortSignal;
}

export type CheckResult = { sent: false } | { sent: true; report: Report; answers: Asked[] };

/** The price, as it is shown before anything is sent. */
export function priceText(questions: Question[], price: Rates | null, judgePrice: Rates | null = price): string {
  const answers = estimate(questions);
  const judge = estimateJudge(questions);
  const total = price && judgePrice ? `\nAbout $${(usd(answers, price) + usd(judge, judgePrice)).toFixed(2)} in all, at most a few times that if the model talks long.` : "";
  return [`This asks ${questions.length} questions of the made-up demo twin, each sent to the model.`, `Answers: ${priceLine(answers, price)}.`, `Judge: ${priceLine(judge, judgePrice)}.`].join("\n") + total;
}

/**
 * A passage as the judge reads it: its words, and what the model was told
 * with them, who said it, where it came from and when. Without that, a true
 * "on 2 September you said" would look as if nothing backed it.
 */
export function shownToJudge(passage: Passage): string {
  const who = passage.who === "owner" ? "the owner's own words" : passage.who === "other" ? "said by somebody else" : passage.who === "entry" ? "noted, not said" : "written, not said";
  const about = [who, ...(passage.from ? [`from ${passage.from}`] : []), ...(passage.date ? [`dated ${passage.date}`] : [])];
  return `${passage.text}\n[${about.join("; ")}]`;
}

export async function runAnswerCheck(input: CheckInput): Promise<CheckResult> {
  const { db, questions, engine, judge } = input;
  if (!(await input.confirm(priceText(questions, input.price, input.judgePrice === undefined ? input.price : input.judgePrice)))) return { sent: false };

  let done = 0;
  const answers = await fewAtOnce(questions, async (question) => {
    const conversation: Conversation = { id: `check-${question.id}`, said: [{ by: "owner", text: question.question }], sent: [], texts: {} };
    let answer = "";
    let error: string | undefined;
    const sent: Record<string, string[]> = {};
    for await (const event of ask(db, engine, conversation, input.signal ? { signal: input.signal } : {})) {
      if (event.kind === "text") answer += event.text;
      else if (event.kind === "looked") {
        for (const passage of event.passages) {
          const texts = (sent[passage.link] ??= []);
          const text = shownToJudge(passage);
          if (!texts.includes(text)) texts.push(text);
        }
      } else if (event.kind === "error") error = `${event.code}: ${event.message}`;
      else if (event.kind === "stopped") error = "stopped";
    }
    const asked: Asked = { question, answer, sent, ...(error !== undefined ? { error } : {}) };
    input.onAnswer?.(asked, ++done, questions.length);
    return asked;
  });
  return { sent: true, report: await score(db, answers, judge), answers };
}
