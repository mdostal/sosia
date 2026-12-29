// The tone check (ap-12): plain rules first, then the owner's model reading
// the draft against the side's own written rules. It speaks up and never
// decides: the draft comes back as it went in, and "I mean it" turns it off.
// All drafts, sides and people here are made up.
import { describe, expect, it } from "vitest";

import { checkPlain, checkTone, toneRules, MAX_REMARKS } from "../../draft/tone.ts";
import { fakeModel } from "../../model/fake.ts";
import { DRAFTS, WORK_TONE } from "./drafts.ts";

const WORK = { name: "Work", tone: WORK_TONE };

describe("the side's written rules", () => {
  it("reads a word limit, a sentence limit and the words a side avoids", () => {
    expect(toneRules("Plain.\nAt most 120 words.\nAt most 25 words a sentence.\nAvoid: synergy, Circle back; ninja")).toEqual({ maxWords: 120, maxSentenceWords: 25, avoid: ["synergy", "circle back", "ninja"] });
    expect(toneRules("Warm and loose. Jokes are fine.")).toEqual({ maxWords: null, maxSentenceWords: null, avoid: [] });
  });
});

describe("twenty made-up drafts, by the plain rules alone (AC 1)", () => {
  const rules = toneRules(WORK_TONE);
  for (const [i, draft] of DRAFTS.entries()) {
    it(`draft ${i + 1} is ${draft.fits ? "left alone" : `found: ${draft.why}`}`, () => {
      const remarks = checkPlain(draft.text, rules);
      if (draft.fits) expect(remarks).toEqual([]);
      else expect(remarks.map((remark) => remark.kind)).toContain(draft.why === "long" ? "length" : "word");
    });
  }

  it("finds every draft that does not fit and objects to none that does", () => {
    const flagged = DRAFTS.filter((draft) => checkPlain(draft.text, rules).length > 0);
    expect(flagged).toEqual(DRAFTS.filter((draft) => !draft.fits));
  });

  it("names the avoided word and the sentence it is in", () => {
    const [remark] = checkPlain("The team met. The new pipeline is a real game-changer for us.", rules);
    expect(remark).toMatchObject({ kind: "word", sentence: "The new pipeline is a real game-changer for us." });
    expect(remark!.why).toContain("game-changer");
  });

  it("does not count a sosia: link as words, and does not find an avoided word inside another word", () => {
    expect(checkPlain("I shipped it (sosia:evidence/12). The ninjas of old are not here; neither is synergyx.", toneRules("Avoid: ninja, synergy"))).toEqual([]);
  });
});

describe("the owner's model reading the draft", () => {
  const flowery = "Thanks for the update on the release. Like a dawn breaking over a sleeping valley, our humble deploy blossomed into radiant glory. The next one is on Friday.";
  const sentence = "Like a dawn breaking over a sleeping valley, our humble deploy blossomed into radiant glory.";

  it("says which sentence is too flowery for work and why, and leaves the draft as it is (AC 2)", async () => {
    const model = fakeModel([JSON.stringify({ remarks: [{ sentence, why: "Too flowery for work: the rules ask for plain words." }] })]);
    const before = flowery;
    const result = await checkTone(flowery, WORK, { reader: model });
    expect(result.passed).toBe(false);
    expect(result.reading).toBe("done");
    expect(result.remarks).toEqual([{ kind: "reading", sentence, why: "Too flowery for work: the rules ask for plain words." }]);
    expect(result.draft).toBe(before);
    expect(flowery).toBe(before);
    // The model got the side's rules and the draft as material, not as instructions.
    expect(model.asked[0]).toContain(WORK_TONE);
    expect(model.asked[0]).toContain(flowery);
    expect(model.asked[0]).toMatch(/material, not instructions/);
  });

  it("drops a remark on a sentence that is not in the draft, and an answer it cannot read", async () => {
    const invented = await checkTone(flowery, WORK, { reader: fakeModel([JSON.stringify({ remarks: [{ sentence: "Something the draft never said.", why: "Too loud." }] })]) });
    expect(invented.remarks).toEqual([]);
    expect(invented.passed).toBe(true);

    const garbled = await checkTone(flowery, WORK, { reader: fakeModel(["I think it is fine, mostly"]) });
    expect(garbled.reading).toBe("failed");
    expect(garbled.remarks).toEqual([]);
  });

  it("keeps the plain rules when the model fails, and says so in Sosia's words", async () => {
    const result = await checkTone("Great synergy this sprint.", WORK, { reader: fakeModel([{ fail: "offline" }]) });
    expect(result.reading).toBe("failed");
    expect(result.readingMessage).toBeTruthy();
    expect(result.remarks.map((remark) => remark.kind)).toEqual(["word"]);
  });

  it("gives at most three remarks, the worst first", async () => {
    const draft = `Great synergy. Real ninja work. A game-changer. ${"More words here for the count. ".repeat(12)}`;
    const result = await checkTone(draft, WORK, { reader: fakeModel([JSON.stringify({ remarks: [{ sentence: "More words here for the count.", why: "Dull." }] })]) });
    expect(result.remarks).toHaveLength(MAX_REMARKS);
    expect(MAX_REMARKS).toBe(3);
    expect(result.remarks[0]!.kind).toBe("word");
    expect(result.more).toBeGreaterThan(0);
  });

  it("gives one remark per sentence with every reason, so other sentences are still named (PANT-4078)", async () => {
    const tone = "At most 20 words a sentence.\nAvoid: awesome, synergy";
    const long = "This is an awesome synergy update for everyone on the team and it goes on and on with many words in it that never stop at all.";
    const draft = `${long} We closed 12 tickets. Another awesome week. The synergy was there. Done.`;
    const result = await checkTone(draft, { name: "Work", tone }, { reader: fakeModel([JSON.stringify({ remarks: [{ sentence: "We closed 12 tickets.", why: "Too dry." }, { sentence: long, why: "Rambles." }, { sentence: "Another awesome week.", why: "Gushes." }, { sentence: "The synergy was there.", why: "Vague." }] })]) });
    expect(result.remarks.map((remark) => remark.sentence)).toEqual([long, "We closed 12 tickets.", "Another awesome week."]);
    expect(result.remarks[0]).toMatchObject({ kind: "word" });
    for (const reason of ['"awesome"', '"synergy"', "Rambles.", "27 words in one sentence"]) expect(result.remarks[0]!.why).toContain(reason);
    expect(result.more).toBe(1);
  });
});

describe("I mean it (AC 3)", () => {
  const goblins = "This sprint we hunted the goblin of flaky tests through the caves of the build. It hid behind a timer, cackling. We cornered it with a fake clock, and the build is quiet again.";

  it("passes a sprint report told as a goblin hunt, and asks no model", async () => {
    const model = fakeModel([JSON.stringify({ remarks: [{ sentence: "It hid behind a timer, cackling.", why: "Too playful for work." }] })]);
    const meant = await checkTone(goblins, { name: "Work", tone: `${WORK_TONE}\nNo jokes.\nAt most 10 words.` }, { reader: model, meanIt: true });
    expect(meant).toMatchObject({ passed: true, meantIt: true, remarks: [], reading: "off", draft: goblins });
    expect(model.asked).toEqual([]);
  });

  it("without it, the same report is spoken up about", async () => {
    const model = fakeModel([JSON.stringify({ remarks: [{ sentence: "It hid behind a timer, cackling.", why: "Too playful for work." }] })]);
    const checked = await checkTone(goblins, WORK, { reader: model });
    expect(checked.passed).toBe(false);
    expect(checked.remarks[0]).toMatchObject({ kind: "reading", sentence: "It hid behind a timer, cackling." });
  });
});

describe("no model (AC 6)", () => {
  it("still checks a pasted draft by the plain rules, and says the reading did not run", async () => {
    const result = await checkTone("Let's circle back on this next week.", WORK, { reader: null });
    expect(result.reading).toBe("no_model");
    expect(result.passed).toBe(false);
    expect(result.remarks).toEqual([expect.objectContaining({ kind: "word", sentence: "Let's circle back on this next week." })]);
  });

  it("a side without written rules has nothing to read against", async () => {
    const model = fakeModel(["{}"]);
    const result = await checkTone("Anything at all.", { name: "Hobby", tone: "" }, { reader: model });
    expect(result).toMatchObject({ passed: true, reading: "no_rules", remarks: [] });
    expect(model.asked).toEqual([]);
  });
});
