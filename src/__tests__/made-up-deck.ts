// A made-up deck for the voice tests. Every message, person and voice is invented.
import type { DeckCard } from "../voice/cards.ts";

export const VOICES = ["early-made-up", "later-made-up"] as const;

/** A made-up deck as `training/voice.py cards` writes it. */
export function madeUpDeck(count: number, opts: { from?: number; test?: number[] } = {}): DeckCard[] {
  const from = opts.from ?? 0;
  return Array.from({ length: count }, (_, k) => ({
    id: `moment-9-${from + k}`,
    to: "a neighbour",
    about: `invented moment ${from + k}`,
    plain: `Plain draft number ${from + k} about a borrowed ladder.`,
    versions: [
      { voice: VOICES[0], text: `Hey! Draft ${from + k}, the ladder is back by Friday.` },
      { voice: VOICES[1], text: `Hello, draft ${from + k}: I will bring the ladder back on Friday.` },
    ],
    teaches: !(opts.test ?? []).includes(k),
  }));
}
