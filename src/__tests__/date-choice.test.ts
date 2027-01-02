// One suggestion, several papers, different dates: what the owner picks on the card is what is kept.
// Every firm, name and paper here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { answerCard, careerCards, type CareerLine } from "../career-cards.ts";
import { answerQuestion, conflictsOf, type Question, takeBackAnswer } from "../card-questions.ts";
import { dateChoice, datesChosen } from "../date-choice.ts";
import { forget } from "../forget.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { accept, addDocument, type Change, listSuggestions, suggest } from "../record.ts";

const AT = { now: "2026-07-01T10:00:00.000Z" };
type Fact = Extract<Change, { do: "fact" }>;
let home: string;

const read = <T>(work: (db: DatabaseSync) => T): T => {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
};
const paper = (name: string): { id: number; doc: string } => {
  const added = addDocument(home, { name, text: `Vat Lead, as ${name} has it` }, AT);
  return { id: added.id, doc: added.link };
};
/** Papers of GigRadar that mean the same job or project wait as one suggestion. */
const say = (doc: string, change: Fact): number => {
  suggest(home, { source: `${doc}#line=1`, change, passage: change.name, program: "gigradar" }, AT);
  return read((db) => listSuggestions(db, "waiting")).at(-1)!.id;
};
const theLine = (): CareerLine => read((db) => careerCards(db, { limit: 50 }).cards.flatMap((card) => card.lines).find((line) => line.name === "Vat Lead")!);
const asked = (): Question | undefined => read((db) => conflictsOf(db, theLine())).find((q) => q.kind === "dates");
const pick = (label: string): { print: string; question: string } => {
  const q = asked()!, choice = q.choices.find((one) => one.label === label)!;
  return { ...answerQuestion(home, { print: q.print, question: q.question, choice: choice.choice }, AT), question: q.question };
};
const fact = (id: number) => read((db) => db.prepare("SELECT valid_from, valid_to FROM career_nodes WHERE id = ?").get(id) as { valid_from: string | null; valid_to: string | null });

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-date-choice-"));
  createTwin(twinDbPath(home), "own").close();
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

for (const [kind, where] of [["role", { employer: "Quill Kilns" }], ["project", {}]] as const) {
  const vat: Fact = { do: "fact", kind, name: "Vat Lead", ...where };

  describe(`a ${kind} with one suggestion from two papers that end it differently`, () => {
    /** The two papers wait as one suggestion. */
    const twoPapers = (): { a: ReturnType<typeof paper>; b: ReturnType<typeof paper>; id: number } => {
      const a = paper("a.txt"), b = paper("b.txt");
      const first = say(a.doc, { ...vat, from: "1960-02", to: "1992-09" }), id = say(b.doc, { ...vat, from: "1960-02", to: "1994-09" });
      expect(id).toBe(first);
      return { a, b, id };
    };
    const onFile = (): number => {
      const own = paper("own.txt");
      return Number(accept(home, [say(own.doc, { ...vat, from: "1960-02" })], AT)[0]!.link.split("/").at(-1));
    };

    for (const year of ["1992-09", "1994-09"]) {
      it(`keeps ${year} on the fact on file when that is picked, and takes it back`, () => {
        const id = onFile();
        twoPapers();
        const q = asked()!;
        expect(q.choices.map((one) => one.label)).toEqual(["1992-09", "1994-09"]);
        expect(new Set(q.choices.map((one) => one.choice)).size).toBe(2);
        const done = pick(year);
        expect(fact(id)).toEqual({ valid_from: "1960-02", valid_to: year });
        takeBackAnswer(home, done.print, done.question);
        expect(fact(id)).toEqual({ valid_from: "1960-02", valid_to: null });
      });

      it(`shows ${year} on a line that waits, and a yes to it keeps that`, () => {
        twoPapers();
        pick(year);
        const line = theLine();
        expect(line.to.map((one) => one.at)).toEqual([year]);
        expect(answerCard(home, { lines: [{ key: line.key, yes: true }] }, AT).lines[0]!.state).toBe("saved");
        expect(read((db) => db.prepare("SELECT valid_to FROM career_nodes WHERE name = 'Vat Lead'").get())).toEqual({ valid_to: year });
      });
    }

    it("shows nothing of a paper that is held after it was picked, and the pick again once it is let go", () => {
      const { b } = twoPapers();
      pick("1994-09");
      holdPaper(home, b.id);
      expect(JSON.stringify(theLine())).not.toContain("1994");
      expect(theLine().to.map((one) => one.at)).toEqual(["1992-09"]);
      releasePaper(home, b.id);
      expect(theLine().to.map((one) => one.at)).toEqual(["1994-09"]);
    });

    it("drops the answer with the last paper that said so, and keeps it when the other one goes", () => {
      const kept = (): number => read((db) => (db.prepare("SELECT count(*) AS n FROM question_answers").get() as { n: number }).n);
      const { a, b } = twoPapers();
      pick("1994-09");
      const line = theLine();
      answerCard(home, { lines: [{ key: line.key, yes: true }] }, AT);
      forget(home, a.doc, AT);
      expect(kept()).toBe(1);
      forget(home, b.doc, AT);
      expect(kept()).toBe(0);
    });
  });
}

describe("datesChosen", () => {
  const own = { from: "1960", to: "1992" }, both = { from: true, to: true };
  it("reads an answer kept before there were prints as the suggestion's own dates", () => {
    expect(datesChosen("s2", own, [own, { from: "1960", to: "1994" }])).toEqual(own);
  });
  it("gives what the label showed: the closest date the papers of those years share", () => {
    expect(datesChosen(dateChoice(2, both, "1960|1994"), own, [own, { from: "1960", to: "1994" }, { from: "1960-02", to: "1994-09" }])).toEqual({ from: "1960-02", to: "1994-09" });
  });
  it("does not take a paper that gives one end for one that gives both", () => {
    const papers = [{ from: null, to: "1994" }, { from: "1960", to: "1994" }];
    expect(datesChosen(dateChoice(2, both, "|1994"), own, papers)).toEqual({ from: null, to: "1994" });
  });
  it("says nothing when no paper gives those years, or it is a choice of another suggestion", () => {
    expect(datesChosen(dateChoice(2, both, "1960|1999"), own, [own])).toBeNull();
    expect(datesChosen(dateChoice(3, both, "1960|1992").replace("s3", "s2"), own, [own])).toBeNull();
    expect(datesChosen("node:2", own, [own])).toBeNull();
  });
});
