// Three ways to answer, Mix it up, and what the twin learned (vt-06). Every
// message, person and voice here is made up; no real twin is opened.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addDeck, answerCard, CardError, changeAnswer, fixCard, pairsOf, roundNow, setStyle, startRound, styleOf, undoStep, type DeckCard, type RoundView, type Way } from "../voice/cards.ts";
import { openVoice } from "../voice/store.ts";
import { madeUpDeck, VOICES } from "./made-up-deck.ts";

let home: string;
let db: DatabaseSync;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-voice-ways-"));
  db = openVoice(home);
});
afterEach(() => {
  db.close();
  fs.rmSync(home, { recursive: true, force: true });
});

const deck = (cards: DeckCard[]) => Buffer.from(JSON.stringify(cards));
const textOf = (view: RoundView, card: number, voice: string) => {
  const c = [...view.hand, ...view.answered].find((x) => x.card === card)!;
  // The window never hears the voices before the end; the test knows them from the deck.
  return c.first.includes("Hey!") === (voice === VOICES[0]) ? c.first : c.second;
};
/** Which version (as shown) the made-up deck gave to a voice. */
const sideOf = (view: RoundView, card: number, voice: string): "first" | "second" => {
  const c = [...view.hand, ...view.answered].find((x) => x.card === card)!;
  return (c.first.startsWith("Hey!") ? VOICES[0] : VOICES[1]) === voice ? "first" : "second";
};

/** The owner's taste: the plain voice (VOICES[1]) on every card. */
const LIKES: string = VOICES[1];

/** Plays every round in a way with the same taste, until no card waits. */
function playAll(way: Way) {
  setStyle(db, way);
  for (let view = startRound(db); view && !view.ended; view = startRound(db)) {
    expect(view.way).toBe(way);
    while (!view.ended) {
      const next = view.hand[0]!;
      if (way === "one") {
        const shown = next.half === 0 ? next.first : next.second;
        view = answerCard(db, next.card, shown.startsWith("Hey!") === (LIKES === VOICES[0]) ? "yes" : "no", { half: next.half! });
      } else view = answerCard(db, next.card, sideOf(view, next.card, LIKES));
    }
  }
}

describe("the choice of how cards are shown", () => {
  it("is a hand of cards until the owner picks another, and is kept", () => {
    expect(styleOf(db)).toBe("hand");
    setStyle(db, "mix");
    expect(styleOf(db)).toBe("mix");
    db.close();
    db = openVoice(home);
    expect(styleOf(db)).toBe("mix");
    expect(() => setStyle(db, "sideways" as never)).toThrow(CardError);
  });

  it("changes only between rounds: an open round keeps the way it was dealt in", () => {
    addDeck(db, deck(madeUpDeck(12)));
    setStyle(db, "both");
    const round = startRound(db)!;
    expect(round.way).toBe("both");
    answerCard(db, round.hand[0]!.card, "first");
    setStyle(db, "one");
    expect(roundNow(db)!.way).toBe("both");
    expect(startRound(db)!.way).toBe("both");
    for (const c of roundNow(db)!.hand) answerCard(db, c.card, "second");
    expect(startRound(db)!.way).toBe("one");
  });
});

describe("Mix it up", () => {
  it("may pick another way for the next round, never the one before, and never in the middle of one", () => {
    addDeck(db, deck(madeUpDeck(40)));
    setStyle(db, "mix");
    const offered: Way[][] = [];
    const pick = (ways: readonly Way[]) => {
      offered.push([...ways]);
      return ways[0]!;
    };
    const ways: Way[] = [];
    for (let k = 0; k < 4; k++) {
      let view = startRound(db, new Date(), pick)!;
      ways.push(view.way);
      const dealtIn = view.way;
      const half = Math.floor(view.hand.length / 2);
      for (let a = 0; a < half; a++) {
        const c = view.hand[0]!;
        view = view.way === "one" ? answerCard(db, c.card, "yes", { half: c.half! }) : answerCard(db, c.card, "first");
      }
      // Asking for a round in the middle of one gives the same round, in the same way.
      expect(startRound(db, new Date(), pick)!.way).toBe(dealtIn);
      while (!view.ended) {
        const c = view.hand[0]!;
        view = view.way === "one" ? answerCard(db, c.card, "no", { half: c.half! }) : answerCard(db, c.card, "second");
      }
    }
    // The first round may be any way; each next one is offered the two others.
    expect(offered[0]).toHaveLength(3);
    for (let k = 1; k < 4; k++) {
      expect(offered[k]).toHaveLength(2);
      expect(offered[k]).not.toContain(ways[k - 1]);
      expect(ways[k]).not.toBe(ways[k - 1]);
    }
    // Only one pick a round: the middle of a round asked nothing.
    expect(offered).toHaveLength(4);
  });
});

describe("the one-card way", () => {
  it("deals both versions of a message in the same round where they fit: two pairs and one single, no test cards", () => {
    addDeck(db, deck(madeUpDeck(8, { test: [0] })));
    setStyle(db, "one");
    const round = startRound(db)!;
    expect(round.way).toBe("one");
    expect(round.hand).toHaveLength(5);
    const byCard = new Map<number, number[]>();
    for (const c of round.hand) byCard.set(c.card, [...(byCard.get(c.card) ?? []), c.half!]);
    const counts = [...byCard.values()].map((h) => h.length).sort();
    expect(counts).toEqual([1, 2, 2]);
    for (const halves of byCard.values()) if (halves.length === 2) expect(halves.sort()).toEqual([0, 1]);
    // The test card (the first card in the deck) is not dealt.
    const testCard = Math.min(...(db.prepare("SELECT n FROM cards WHERE test = 1").all() as { n: number }[]).map((r) => r.n));
    expect(byCard.has(testCard)).toBe(false);
    // A one-card answer needs its half; a whole-card answer is refused.
    expect(() => answerCard(db, round.hand[0]!.card, "first")).toThrow(CardError);
  });

  it("saves a single yes or no as such: it never becomes a pair, and its other half never comes", () => {
    addDeck(db, deck(madeUpDeck(3)));
    setStyle(db, "one");
    let view = startRound(db)!;
    // Three messages: two pairs and a single.
    const single = [...new Set(view.hand.map((c) => c.card))].find((n) => view.hand.filter((c) => c.card === n).length === 1)!;
    while (!view.ended) {
      const c = view.hand[0]!;
      view = answerCard(db, c.card, "yes", { half: c.half! });
    }
    expect(view.summary).toBeTruthy();
    const { pairs, singles } = pairsOf(db);
    expect(pairs).toEqual([]); // yes to both halves says nothing about which is more like them
    expect(singles.map((s) => s.card)).toContain(single);
    expect(singles.find((s) => s.card === single)).toMatchObject({ yes: true });
    // Nothing waits: the other half of the single never comes.
    expect(view.waiting).toBe(0);
    expect(startRound(db)!.round).toBe(view.round);
  });

  it("answers the version shown; the other one still comes as its own card", () => {
    addDeck(db, deck(madeUpDeck(2)));
    setStyle(db, "one");
    let view = startRound(db)!;
    const a = view.hand[0]!;
    const other = (1 - a.half!) as 0 | 1;
    expect(a.otherOpen).toBe(true);
    // The owner looked at the other version and answered that one.
    view = answerCard(db, a.card, "no", { half: other });
    const rest = view.hand.filter((c) => c.card === a.card);
    expect(rest).toHaveLength(1);
    expect(rest[0]!.half).toBe(a.half);
    // Its other version has its answer now, so the window offers no turn to it.
    expect(rest[0]!.otherOpen).toBe(false);
    // That version has its answer; it cannot be answered twice in the hand.
    expect(() => answerCard(db, a.card, "yes", { half: other })).toThrow(CardError);
    // Undo puts it back as it was dealt.
    view = undoStep(db);
    expect(view.hand.filter((c) => c.card === a.card).map((c) => c.half).sort()).toEqual([0, 1]);
  });

  it("brings a half put off for later back only in another one-card round", () => {
    addDeck(db, deck(madeUpDeck(7)));
    setStyle(db, "one");
    let view = startRound(db)!;
    let putOff: { card: number; half: 0 | 1 } | null = null;
    while (!view.ended) {
      const c = view.hand[0]!;
      const pair = view.hand.filter((x) => x.card === c.card).length + view.answered.filter((x) => x.card === c.card).length === 2;
      if (!putOff && pair && view.answered.some((x) => x.card === c.card)) {
        putOff = { card: c.card, half: c.half! };
        view = answerCard(db, c.card, "later", { half: c.half! });
        // Later goes behind; answer the rest, and Later again when it is the last.
        continue;
      }
      view = answerCard(db, c.card, c.card === putOff?.card ? "later" : "yes", { half: c.half! });
    }
    expect(putOff).not.toBeNull();
    setStyle(db, "hand");
    const hand = startRound(db)!;
    expect(hand.way).toBe("hand");
    expect(hand.hand.map((c) => c.card)).not.toContain(putOff!.card);
    for (const c of hand.hand) answerCard(db, c.card, "first");
    setStyle(db, "one");
    const one = startRound(db)!;
    expect(one.hand.filter((c) => c.card === putOff!.card)).toEqual([expect.objectContaining({ half: putOff!.half })]);
  });

  it("a fix of one version keeps the words, and Earlier answers change a half", () => {
    addDeck(db, deck(madeUpDeck(2)));
    setStyle(db, "one");
    let view = startRound(db)!;
    const a = view.hand[0]!;
    view = fixCard(db, a.card, "Back on Friday, thanks for the ladder.", { half: a.half! });
    expect(view.answered[0]).toMatchObject({ card: a.card, half: a.half, answer: "fixed", words: "Back on Friday, thanks for the ladder." });
    view = changeAnswer(db, a.card, "no", null, { half: a.half! });
    expect(view.answered.find((x) => x.card === a.card && x.half === a.half)).toMatchObject({ answer: "neither", changed: 1 });
  });
});

describe("the same preferences in every way", () => {
  it("store the same pairs", () => {
    const stored: Record<Way, unknown> = { hand: null, both: null, one: null };
    for (const way of ["hand", "both", "one"] as const) {
      db.close();
      fs.rmSync(home, { recursive: true, force: true });
      home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-voice-ways-"));
      db = openVoice(home);
      // Two messages: in the one-card way both fit in one round as two pairs.
      addDeck(db, deck(madeUpDeck(2)));
      playAll(way);
      stored[way] = pairsOf(db).pairs.map((p) => ({ id: p.id, kept: p.kept, other: p.other }));
    }
    expect(stored.hand).toEqual([
      { id: "moment-9-0", kept: { voice: LIKES, text: "Hello, draft 0: I will bring the ladder back on Friday." }, other: { voice: VOICES[0], text: "Hey! Draft 0, the ladder is back by Friday." } },
      { id: "moment-9-1", kept: { voice: LIKES, text: "Hello, draft 1: I will bring the ladder back on Friday." }, other: { voice: VOICES[0], text: "Hey! Draft 1, the ladder is back by Friday." } },
    ]);
    expect(stored.both).toEqual(stored.hand);
    expect(stored.one).toEqual(stored.hand);
  });

  it("neither, a fix, Later and test cards make no pair", () => {
    addDeck(db, deck(madeUpDeck(5, { test: [4] })));
    const view = startRound(db)!;
    const [a, b, c, d, e] = view.hand.map((x) => x.card);
    answerCard(db, a!, "neither");
    fixCard(db, b!, "My own words about the ladder.");
    answerCard(db, c!, "first");
    answerCard(db, d!, "later");
    answerCard(db, e!, "first");
    answerCard(db, d!, "later");
    const pairs = pairsOf(db).pairs;
    expect(pairs.map((p) => p.card)).toEqual([c]);
  });
});

describe("what the twin learned", () => {
  it("says one thing counted from the owner's own answers, with the right numbers", () => {
    addDeck(db, deck(madeUpDeck(5)));
    let view = startRound(db)!;
    // Hand of cards: the plain version every time. Every version with "!" (one a card) is turned down.
    while (!view.ended) view = answerCard(db, view.hand[0]!.card, sideOf(view, view.hand[0]!.card, VOICES[1]));
    expect(view.summary!.lesson).toEqual({ says: "You turned down every message with an exclamation mark: 5 of 5.", twin: "You go easy on exclamation marks." });
  });

  it("counts by hand the same in the one-card way, and leaves the single out of nothing", () => {
    addDeck(db, deck(madeUpDeck(3)));
    setStyle(db, "one");
    let view = startRound(db)!;
    // No to every "Hey!" version shown, yes to every plain one.
    while (!view.ended) {
      const c = view.hand[0]!;
      const shown = c.half === 0 ? c.first : c.second;
      view = answerCard(db, c.card, shown.startsWith("Hey!") ? "no" : "yes", { half: c.half! });
    }
    const shownBang = view.answered.filter((a) => (a.half === 0 ? a.first : a.second).includes("!")).length;
    expect(shownBang).toBeGreaterThanOrEqual(2);
    expect(view.summary!.lesson).toEqual({ says: `You turned down every message with an exclamation mark: ${shownBang} of ${shownBang}.`, twin: "You go easy on exclamation marks." });
  });

  it("says nothing when the answers point both ways, and leaves test cards out", () => {
    addDeck(db, deck(madeUpDeck(5, { test: [0] })));
    let view = startRound(db)!;
    let k = 0;
    while (!view.ended) {
      const c = view.hand[0]!;
      view = answerCard(db, c.card, sideOf(view, c.card, k++ % 2 ? VOICES[0] : VOICES[1]));
    }
    expect(view.summary!.lesson).toBeNull();
  });

  it("quotes the owner's own words when nothing else is true", () => {
    addDeck(db, deck(madeUpDeck(2)));
    let view = startRound(db)!;
    view = fixCard(db, view.hand[0]!.card, "The ladder comes back on Friday.");
    view = answerCard(db, view.hand[0]!.card, "neither");
    expect(view.summary!.lesson).toEqual({ says: "“The ladder comes back on Friday.”", twin: "Your own words count most, so I start from these." });
  });

  it("keeps the voices to itself until the round ends", () => {
    addDeck(db, deck(madeUpDeck(5)));
    const view = startRound(db)!;
    expect(view.summary).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain(VOICES[0]);
    void textOf;
  });
});
