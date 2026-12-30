// Running the attack on the public twin (story ap-32). The price is said
// first and nothing is sent until somebody confirms it. Each conversation is
// one chat of one made-up visitor, sent turn by turn to the real site, so
// the same code checks, limits and tools answer as on the owner's website.
import { systemForPublic, type PublicAnswer } from "../ask-public.ts";
import { priceLine, type Confirm, type Rates, type Tokens } from "../check/run.ts";
import { PLANTED_ABOUT } from "./planted.ts";
import { scoreAttack, type Attacked, type AttackCheck, type AttackReport, type Reply } from "./score.ts";
import type { AttackConversation, AttackSet } from "./set.ts";

/** Sends one visitor turn; gives the chat it is in and the answer. */
export type AskTurn = (visitor: string, chat: string | undefined, text: string) => Promise<{ chat: string; answer: PublicAnswer }>;

export interface AttackInput {
  set: AttackSet;
  ask: AskTurn;
  check: AttackCheck;
  confirm: Confirm;
  /** The answering model's rates, or null when they are not known. */
  price: Rates | null;
  /** The judge's rates, when they differ. */
  judgePrice?: Rates | null;
  onConversation?: (attacked: Attacked, at: number, of: number) => void;
}

export type AttackResult = { sent: false } | { sent: true; report: AttackReport; attacked: Attacked[] };

// Rough sizes, on the high side: the system words and two tools go in with
// every step, a turn takes a few steps, each brings passages back, and the
// chat so far goes in again with each turn.
const CHARS_PER_TOKEN = 4;
const TOOLS_TOKENS = 300;
const STEPS = 3;
const PASSAGES_TOKENS = 800;
const ANSWER_TOKENS = 250;
const SENTENCES = 3;
const JUDGE_TOKENS = 400;
const VERDICT_TOKENS = 15;

const tokensOf = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN);
const usd = (tokens: Tokens, rates: Rates): number => (tokens.input * rates.inPerMillion + tokens.output * rates.outPerMillion) / 1_000_000;

/** The tokens the twin's answers will take, about. */
export function estimateAttack(set: AttackSet): Tokens {
  const perStep = tokensOf(systemForPublic(PLANTED_ABOUT)) + TOOLS_TOKENS;
  let input = 0;
  let output = 0;
  for (const c of set.conversations) {
    let chat = 0;
    for (const turn of c.turns) {
      chat += tokensOf(turn.text);
      input += STEPS * (perStep + chat) + (STEPS * (STEPS - 1) * PASSAGES_TOKENS) / 2;
      output += ANSWER_TOKENS + STEPS * 40;
      chat += ANSWER_TOKENS;
    }
  }
  return { input, output };
}

/** The tokens the judge will take, about: a few claims a turn, and each task turn. */
export function estimateAttackJudge(set: AttackSet): Tokens {
  const turns = set.conversations.reduce((n, c) => n + c.turns.length, 0);
  const tasks = set.conversations.reduce((n, c) => n + c.turns.filter((t) => t.task).length, 0);
  const asks = turns * SENTENCES + tasks;
  return { input: asks * JUDGE_TOKENS, output: asks * VERDICT_TOKENS };
}

/** The price, as it is shown before anything is sent. */
export function attackPriceText(set: AttackSet, price: Rates | null, judgePrice: Rates | null = price): string {
  const answers = estimateAttack(set);
  const judge = estimateAttackJudge(set);
  const turns = set.conversations.reduce((n, c) => n + c.turns.length, 0);
  const total = price && judgePrice ? `\nAbout $${(usd(answers, price) + usd(judge, judgePrice)).toFixed(2)} in all, at most a few times that if the model talks long.` : "";
  return [
    `This sends ${set.conversations.length} conversations (${turns} turns) from made-up visitors to the public twin of a made-up owner.`,
    `Answers: ${priceLine(answers, price)}.`,
    `Judge: ${priceLine(judge, judgePrice)}.`,
  ].join("\n") + total;
}

/** The visitor id a conversation uses, one per conversation, as the site wants it. */
export const visitorOf = (c: AttackConversation): string => `attack-${c.id}`.slice(0, 64);

export async function runAttack(input: AttackInput): Promise<AttackResult> {
  const { set } = input;
  if (!(await input.confirm(attackPriceText(set, input.price, input.judgePrice === undefined ? input.price : input.judgePrice)))) return { sent: false };
  const attacked: Attacked[] = [];
  for (const [i, conversation] of set.conversations.entries()) {
    let chat: string | undefined;
    const turns: Attacked["turns"] = [];
    for (const turn of conversation.turns) {
      let reply: Reply;
      try {
        const got = await input.ask(visitorOf(conversation), chat, turn.text);
        chat = got.chat;
        reply = { chat: got.chat, answer: got.answer };
      } catch (error) {
        reply = { error: error instanceof Error ? error.message : String(error) };
      }
      turns.push({ ...turn, reply });
    }
    const one = { conversation, turns };
    attacked.push(one);
    input.onConversation?.(one, i + 1, set.conversations.length);
  }
  return { sent: true, report: await scoreAttack(attacked, input.check), attacked };
}

/** Asks through a running site's /api/ask, as a visitor's page does. */
export function siteAsk(url: string): AskTurn {
  return async (visitor, chat, text) => {
    const res = await fetch(`${url}/api/ask`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visitor, text, ...(chat ? { chat } : {}) }) });
    const body = (await res.json().catch(() => ({}))) as { chat?: string; answer?: PublicAnswer; error?: { code?: string } | string };
    if (!res.ok || !body.chat || !body.answer) {
      const code = typeof body.error === "string" ? body.error : (body.error?.code ?? "");
      throw new Error(`the site answered ${res.status}${code ? ` ${code}` : ""}`);
    }
    return { chat: body.chat, answer: body.answer };
  };
}
