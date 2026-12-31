// What becomes a question to the owner (rt-64a, D30). Both sides of every rule, in every order.
// All people, firms and titles are made up.
import { describe, expect, it } from "vitest";

import { datesDisagree, sharedDate, type TitleClaim, titleRelation } from "../conflicts.ts";

/** Every order of a short list. */
const orders = <T>(list: readonly T[]): T[][] =>
  list.length < 2 ? [[...list]] : list.flatMap((first, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [first, ...rest]));

describe("dates for one end of one stay", () => {
  it.each<[string[], boolean, string | null]>([
    // from the acceptance criteria
    [["2019", "2019-03"], false, "2019-03"],
    [["2019-03", "2019-05"], false, "2019"],
    [["2018", "2019"], true, null],
    // finer and coarser
    [[], false, null],
    [["2019"], false, "2019"],
    [["2019-03-12"], false, "2019-03-12"],
    [["2019", "2019-03", "2019-03-12"], false, "2019-03-12"],
    [["2019", "2019-03-12"], false, "2019-03-12"],
    [["2019-03-12", "2019-03-20"], false, "2019-03"],
    [["2019-03-12", "2019-03-20", "2019-03"], false, "2019-03"],
    [["2019-03-12", "2019-05-12"], false, "2019"],
    [["2019", "2019-03", "2019-05"], false, "2019"],
    [["2019-03-12", "2019-03", "2019-05"], false, "2019"],
    // the year decides, not the distance
    [["2018-12-31", "2019-01-01"], true, null],
    [["2019-03", "2019", "2018-03"], true, null],
    // what is no date says nothing
    [["", "now", "March 2019", "2019-13", "2019-02-30", "19", "2019-3"], false, null],
    [["2019", "since 2018"], false, "2019"],
    [["2019-13", "2019-03"], false, "2019-03"],
    [["2018-13", "2019"], false, "2019"],
  ])("%j: asked %s, shown %s, in any order", (dates, disagree, shared) => {
    for (const order of orders(dates.slice(0, 5))) {
      const all = Object.freeze([...order, ...dates.slice(5)]);
      expect(datesDisagree(all)).toBe(disagree);
      expect(sharedDate(all)).toBe(shared);
    }
  });
});

const both = (a: TitleClaim, b: TitleClaim) => {
  const answer = titleRelation(a, b);
  expect(titleRelation(b, a)).toBe(answer);
  return answer;
};
const years = { from: "2012", to: "2016" };
/** One stay, the same years, two sources: only the words decide. */
const byWords = (a: string, b: string) => both({ title: a, source: "paper-1", ...years }, { title: b, source: "paper-2", ...years });
const inOnePaper = (a: string, b: string) => both({ title: a, source: "paper-1", ...years }, { title: b, source: "paper-1", ...years });

describe("two titles for one stay", () => {
  it.each([
    ["Sr. Developer", "Senior developer"],
    ["Sr.Developer", "Senior developer"],
    ["Jr Dev", "Junior Developer"],
    ["Workshop Mgr.", "workshop manager"],
    ["Software Eng.", "Software engineer"],
    ["Eng. manager", "Engineering manager"],
    ["Head of dev", "Head of development"],
    ["Developer, senior", "Senior developer"],
    ["Director of sales", "Sales director"],
    ["Front-end developer", "Frontend developer"],
    ["Café manager", "Cafe Manager"],
  ])("%s and %s are the same words, even in one paper", (a, b) => {
    expect(byWords(a, b)).toBe("one_name");
    expect(inOnePaper(a, b)).toBe("one_name");
  });

  it.each([
    ["Sr. Developer", "Senior software developer"],
    ["Developer", "Senior developer"],
    ["Software developer", "Software engineer"],
    ["Eng. manager", "Engineering lead"],
    ["Manager", "Workshop manager"],
    ["Lead", "Team lead"],
    ["Intern", "Design intern"],
    ["Teacher", "Evening class teacher"],
  ])("%s and %s are two wordings of one job", (a, b) => {
    expect(byWords(a, b)).toBe("one_name");
    expect(inOnePaper(a, b)).toBe("promotion");
  });

  it.each([
    ["Workshop manager", "Evening class teacher"],
    // shared words that name no work
    ["Senior developer", "Senior bookkeeper"],
    ["Lead developer", "Lead gardener"],
    ["Head of sales", "Head of engineering"],
    ["Director of sales", "Teacher of physics"],
    ["Workshop manager", "Account manager"],
    ["Sales director", "Museum director"],
    ["Part-time teacher", "Part-time cook"],
    ["Teacher II", "Developer II"],
    ["Clerk 2", "Welder 2"],
    ["Children's nurse", "Women's coach"],
    ["Design intern", "Sales intern"],
    ["Chef de cuisine", "Agent de voyage"],
    // only rank words
    ["Senior", "Lead"],
    ["Principal", "Chief of staff"],
    // another language: asked, the safer side
    ["Gärtnerin", "Gardener"],
    ["庭師", "教師"],
  ])("%s and %s: one job or two?", (a, b) => {
    expect(byWords(a, b)).toBe("one_or_two");
    expect(inOnePaper(a, b)).toBe("promotion");
  });

  it("takes other years for a promotion, at either end", () => {
    const a = { title: "Developer", source: "paper-1" }, b = { title: "Team lead", source: "paper-2" };
    expect(both({ ...a, from: "2012" }, { ...b, from: "2015" })).toBe("promotion");
    expect(both({ ...a, to: "2014-06" }, { ...b, to: "2018" })).toBe("promotion");
    expect(both({ ...a, from: "2012", to: "2014" }, { ...b, from: "2012", to: "2018" })).toBe("promotion");
  });

  it("asks when the years are the same, unknown, or cannot be compared", () => {
    const a = { title: "Developer", source: "paper-1" }, b = { title: "Team lead", source: "paper-2" };
    expect(both(a, b)).toBe("one_or_two");
    expect(both({ ...a, from: "2012" }, b)).toBe("one_or_two");
    expect(both({ ...a, from: "2012-03" }, { ...b, from: "2012-09" })).toBe("one_or_two");
    expect(both({ ...a, from: "2012" }, { ...b, to: "2015" })).toBe("one_or_two");
    expect(both({ ...a, from: "2012" }, { ...b, from: "about 2015" })).toBe("one_or_two");
  });

  it("keeps one title one name, whatever its years", () => {
    expect(both({ title: "Sr. Developer", source: "paper-1", from: "2012" }, { title: "Senior developer", source: "paper-2", from: "2015" })).toBe("one_name");
  });

  it("asks nothing about a source that gives no title", () => {
    for (const blank of ["", "  ", "-", "..."]) {
      for (const other of ["", "Teacher", "Senior", "?"]) {
        expect(byWords(blank, other)).toBe("one_name");
        expect(inOnePaper(blank, other)).toBe("one_name");
      }
    }
  });

  it("answers the same in either order for every pair", () => {
    const titles = ["", "of", "Senior", "Lead", "Dev", "Eng", "Sr. Dev", "Developer", "Eng manager", "Head of eng", "Engineering manager", "Workshop manager", "Manager", "Team lead", "Teacher II", "Cook/Teacher", "A"];
    const dates = [{}, { from: "2012" }, { from: "2015", to: "2016" }, { from: "x", to: "2018-02" }];
    const claims = titles.flatMap((title) => dates.flatMap((when) => ["paper-1", "paper-2"].map((source) => ({ title, source, ...when }))));
    for (const a of claims) for (const b of claims) expect(["one_name", "promotion", "one_or_two"]).toContain(both(a, b));
  });
});
