// The check on facts in a draft (story ap-12). Names, numbers and claims
// about the owner need a link to a piece the twin holds in this side; jokes
// and stories do not. A number counts only when the linked passage holds it.
// A piece from another side, without the owner's yes, is marked, and its
// words are never looked at. "I mean it" does not reach this check.
//
// Code decides, never a model. The draft is never changed.
import type { DatabaseSync } from "node:sqlite";

import type { Claim } from "../model/chat.ts";
import { forModel, type SideOf } from "../model/for-model.ts";
import { open } from "../twin.ts";

/** A link to the twin, wherever it stands in a text. */
export const LINKS = /sosia:(?:fact|evidence|recording)\/\d+(?:#(?:turn|t)=\d+)?/g;
/** A text as sentences: split after . ! ? and at line ends. */
export const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((piece) => piece.trim())
    .filter(Boolean);
export const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text.replace(LINKS, ""));

export type Need = "number" | "name" | "claim";

/** What one link leads to, for the side the draft is for. */
export type LinkLook =
  | { state: "here"; texts: string[] }
  | { state: "elsewhere" }
  | { state: "waiting" }
  | { state: "unknown"; why?: string };

export interface DraftClaim extends Claim {
  needs: Need[];
  /** Numbers in the sentence that no linked passage holds. */
  numbers?: string[];
}

const NOT_NAMES = new Set(
  ["I", "I'm", "I've", "I'd", "I'll", "OK"].concat(
    ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
    ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  ),
);
const OWNER_OPENS = /^["'“‘(]*(?:I|I've|I'm|I'd|I’ve|I’m|My team|Our team|We|We've|We’ve)\b/;
const DONE = /\b(?:led|built|ran|run|managed|shipped|wrote|designed|founded|grew|cut|saved|increased|reduced|won|delivered|launched|created|taught|mentored|hired|owned|started|raised|doubled|tripled)\b/i;
const NUMBERS = /\d+(?:[.,]\d+)*/g;

/** Why a sentence needs a link: it has a number, names someone or something, or claims something the owner did. A joke or a story needs none. */
export function needsLink(sentence: string): Need[] {
  const plain = sentence.replace(LINKS, " ");
  const needs: Need[] = [];
  if (/\d/.test(plain)) needs.push("number");
  // The first word of each sentence is capitalized anyway.
  const words = sentences(plain).flatMap((part) => (part.match(/[\p{L}][\p{L}'’-]*/gu) ?? []).slice(1));
  if (words.some((word) => /^\p{Lu}/u.test(word) && !NOT_NAMES.has(word.replace(/’/g, "'")))) needs.push("name");
  if (OWNER_OPENS.test(plain.trim()) && DONE.test(plain)) needs.push("claim");
  return needs;
}

const digitsOf = (text: string): string[] => (text.replace(LINKS, " ").match(NUMBERS) ?? []).map((number) => number.replace(/,/g, ""));
const holdsNumber = (texts: string[], number: string): boolean => texts.some((text) => digitsOf(text).includes(number));

/**
 * Checks every sentence of a draft that needs a link or carries one. `look`
 * says what a link leads to in this side. A sentence is good only when every
 * link is here and every number in it is in a linked passage.
 */
export function checkDraftClaims(text: string, look: (link: string) => LinkLook): DraftClaim[] {
  const pieces: { text: string; links: string[] }[] = [];
  for (const piece of sentences(text)) {
    const links = piece.match(LINKS) ?? [];
    if (!hasWords(piece)) {
      const last = pieces.at(-1);
      if (links.length && last) {
        last.text = `${last.text} ${piece}`;
        last.links.push(...links);
      }
      continue;
    }
    pieces.push({ text: piece, links: [...links] });
  }
  const claims: DraftClaim[] = [];
  for (const piece of pieces) {
    const needs = needsLink(piece.text);
    const links = [...new Set(piece.links)];
    if (!needs.length && !links.length) continue;
    const base = { text: piece.text, links, needs };
    if (!links.length) {
      claims.push({ ...base, good: false, why: "no link" });
      continue;
    }
    const looks = links.map(look);
    if (looks.some((seen) => seen.state === "elsewhere")) {
      claims.push({ ...base, good: false, why: "a piece from another side, without your yes" });
      continue;
    }
    if (looks.some((seen) => seen.state === "waiting")) {
      claims.push({ ...base, good: false, why: "a piece that waits for a side" });
      continue;
    }
    const unknown = looks.find((seen): seen is Extract<LinkLook, { state: "unknown" }> => seen.state === "unknown");
    if (unknown) {
      claims.push({ ...base, good: false, why: unknown.why ?? "a link your twin does not hold" });
      continue;
    }
    const texts = looks.flatMap((seen) => (seen.state === "here" ? seen.texts : []));
    const missing = [...new Set(digitsOf(piece.text))].filter((number) => !holdsNumber(texts, number));
    if (missing.length) {
      claims.push({ ...base, good: false, why: `a number your twin does not hold: ${missing.join(", ")}`, numbers: missing });
      continue;
    }
    claims.push({ ...base, good: true });
  }
  return claims;
}

/**
 * What a link leads to in the twin, for one side: here with its passages, in
 * another side, waiting for a side, or not held. Opens the record and passes
 * it through forModel() with the side's limit, so it sees exactly what the
 * chat in that side could see. Only reads.
 */
export function lookInTwin(db: DatabaseSync, limit?: SideOf): (link: string) => LinkLook {
  return (link) => {
    const where = limit?.(link);
    if (where === "elsewhere") return { state: "elsewhere" };
    if (where === "unsided") return { state: "waiting" };
    if (where === "hidden") return { state: "unknown" };
    let result: ReturnType<typeof open>;
    try {
      result = open(db, link);
    } catch {
      return { state: "unknown" };
    }
    if (!result) return { state: "unknown" };
    const all = forModel({ tool: "open", result }, limit).passages;
    if (!all.length) return { state: "unknown" };
    return { state: "here", texts: all.map((passage) => passage.text) };
  };
}
