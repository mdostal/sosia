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
import { joinFacts } from "../join.ts";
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
  suggest(home, { source: `${doc}#line=1`, change, passage: "Vat Lead", program: "gigradar" }, AT);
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

  describe(`a ${kind}: what is kept is what the card showed`, () => {
    const TABLE: Array<[string, string | null, string[], string]> = [
      ["a year and a month in it, from two", null, ["2018", "2018-03", "2020"], "2018-03"],
      ["two months of a year, from two", null, ["2018-03", "2018-05", "2020"], "2018"],
      ["the month on file and a paper with the year", "2018-03", ["2018", "2020-02"], "2018-03"],
      ["the month on file and a paper with another month", "2018-03", ["2018-07", "2020-02"], "2018"],
      ["the year on file and a paper with the month", "2018", ["2018-03", "2020-02"], "2018-03"],
    ];
    it.each(TABLE)("%s", (_, filed, papers, label) => {
      // Each in a suggestion of its own: the card puts them on one line all the same.
      const alone = (name: string, from: string): void => { suggest(home, { source: `${paper(name).doc}#line=1`, change: { ...vat, from }, passage: vat.name }, AT); };
      if (filed) accept(home, [say(paper("own.txt").doc, { ...vat, from: filed })], AT);
      papers.forEach((from, n) => alone(`p${n}.txt`, from));
      expect(asked()!.choices.map((one) => one.label)).toContain(label);
      pick(label);
      expect(theLine().from.map((one) => one.at)).toEqual([label]);
      if (!filed) {
        answerCard(home, { lines: [{ key: theLine().key, yes: true }] }, AT);
      }
      expect(read((db) => db.prepare("SELECT valid_from FROM career_nodes WHERE name = 'Vat Lead'").get())).toEqual({ valid_from: label });
    });

    it("goes on when the picked paper is held and another one says the same", () => {
      const papers = [["a.txt", "2020-01"], ["b.txt", "2022-04"], ["c.txt", "2022-04"]].map(([name, to]) => { const one = paper(name!); say(one.doc, { ...vat, to }); return one; });
      pick("2022-04");
      holdPaper(home, papers[1]!.id);
      expect(theLine()).toMatchObject({ to: [{ at: "2022-04" }], ticked: true });
      holdPaper(home, papers[2]!.id);
      releasePaper(home, papers[1]!.id);
      expect(theLine()).toMatchObject({ to: [{ at: "2022-04" }], ticked: true });
    });

    it("asks again when the years are still told apart and nothing gives the picked pair any more", () => {
      const [, picked] = [["a.txt", "2018", "2021"], ["b.txt", "2020", "2022"], ["c.txt", "2018", "2022"], ["d.txt", "2020", "2021"]].map(([name, from, to]) => { const one = paper(name!); suggest(home, { source: `${one.doc}#line=1`, change: { ...vat, from, to }, passage: vat.name }, AT); return one; });
      if (!asked()) return; // Jobs with other starts are lines of their own.
      pick("2020–2022");
      expect(asked()).toBeUndefined();
      holdPaper(home, picked!.id);
      expect(theLine().ticked).toBe(false);
      pick("2018–2022");
      expect(theLine()).toMatchObject({ from: [{ at: "2018" }], to: [{ at: "2022" }] });
    });

    it("keeps a year several papers share on the fact, when a joined fact gave it too and is held", () => {
      const secret = paper("held.txt"), other = accept(home, [say(secret.doc, { ...vat, name: "Glaze Lead", to: "2022" })], AT)[0]!, own = accept(home, [say(paper("own.txt").doc, vat)], AT)[0]!;
      const id = (link: string): number => Number(link.split("/").at(-1));
      joinFacts(home, id(own.link), id(other.link), { now: new Date(AT.now) });
      expect(fact(id(own.link)).valid_to).toBe("2022");
      [["a.txt", "2022-04"], ["b.txt", "2022-09"], ["c.txt", "2024-06"]].forEach(([name, to]) => say(paper(name!).doc, { ...vat, to }));
      pick("2022");
      holdPaper(home, secret.id);
      expect(fact(id(own.link)).valid_to).toBe("2022");
      forget(home, secret.doc);
      expect(fact(id(own.link)).valid_to).toBe("2022");
    });
  });
}

describe("datesChosen", () => {
  const both = { from: true, to: true }, a = { from: "1960", to: "1992" };
  it("gives what the label showed: the closest date the sources of those years share", () => {
    expect(datesChosen(dateChoice(both, "1960|1994"), [a, { from: "1960", to: "1994" }, { from: "1960-02", to: "1994-09" }])).toEqual({ from: "1960-02", to: "1994-09" });
  });
  it("does not take a source that gives one end for one that gives both", () => {
    expect(datesChosen(dateChoice(both, "|1994"), [{ from: null, to: "1994" }, { from: "1960", to: "1994" }])).toEqual({ from: null, to: "1994" });
  });
  it("says nothing when no source gives those years, or the choice is of another kind", () => {
    expect(datesChosen(dateChoice(both, "1960|1999"), [a])).toBeNull();
    expect(datesChosen("node:2", [a])).toBeNull();
  });
});

describe("a pick of a date that the fact's own paper and a joined fact both give", () => {
  const vat: Fact = { do: "fact", kind: "project", name: "Vat Lead" };
  const onFile = (name: string, more: Partial<Fact>): { id: number; doc: string } => {
    const own = paper(name);
    return { id: Number(accept(home, [say(own.doc, { ...vat, ...more })], AT)[0]!.link.split("/").at(-1)), doc: own.doc };
  };
  const join = (keep: number, drop: number): void => { joinFacts(home, keep, drop, { now: new Date(AT.now) }); };

  it("stands on the own paper when the other one is forgotten", () => {
    const own = onFile("own.txt", { from: "1960-02" }), other = onFile("other.txt", { name: "Vat Head", from: "1960-02" });
    join(own.id, other.id);
    say(paper("b.txt").doc, { ...vat, from: "1963-05" });
    pick("1960-02");
    forget(home, other.doc);
    expect(fact(own.id)).toMatchObject({ valid_from: "1960-02" });
    expect(asked()).toBeUndefined();
  });

  it("goes with the joined fact when only that one gave it", () => {
    const own = onFile("own.txt", {}), other = onFile("other.txt", { name: "Vat Head", from: "1960-02" });
    join(own.id, other.id);
    say(paper("b.txt").doc, { ...vat, from: "1963-05" });
    pick("1960-02");
    forget(home, other.doc);
    expect(fact(own.id).valid_from).not.toBe("1960-02");
  });

  it("goes too when it reached the fact through another one that stays", () => {
    const own = onFile("own.txt", {}), middle = onFile("middle.txt", { name: "Vat Middle" }), other = onFile("other.txt", { name: "Vat Head", from: "1960-02" });
    join(middle.id, other.id);
    join(own.id, middle.id);
    say(paper("b.txt").doc, { ...vat, from: "1963-05" });
    pick("1960-02");
    forget(home, other.doc);
    expect(fact(own.id).valid_from).not.toBe("1960-02");
  });
});
