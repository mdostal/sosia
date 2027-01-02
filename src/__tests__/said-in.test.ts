// Ordinary wording of dates, numbers, summaries and levels (src/said-in.ts). All made up.
import { expect, it } from "vitest";

import { containsText, datesIn, levelIn, summaryFrom } from "../said-in.ts";

it.each<[string, string[]]>([
  ["Worked there from 2012 to 2018", ["2012", "2018"]],
  ["2012-2018", ["2012", "2018"]],
  ["Platform engineer | Gullwing Ferries | 2014 - 2018", ["2014", "2018"]],
  ["Worked as Platform engineer for Gullwing Ferries between 2014 and 2018", ["2014", "2018"]],
  ["Joined Gullwing Ferries in March 2014 and left in June 2018", ["2014-03", "2018-06"]],
  ["since March 2012", ["2012-03"]],
  ["(2012 – present)", ["2012"]],
  ["2012-present", ["2012"]],
  ["3/2012", ["2012-03"]],
  ["03.2012", ["2012-03"]],
  ["2012-03-14", ["2012-03-14"]],
  ["14 March 2012", ["2012-03-14"]],
  ["March 14th, 2012", ["2012-03-14"]],
  ["14/03/2012", ["2012-03-14"]],
  ["04/03/2012", ["2012"]],
  ["2012–18", ["2012", "2018"]],
  ["2012-18", ["2012", "2018"]],
  ["2012/18", ["2012", "2018"]],
  ["2012 to '18", ["2012", "2018"]],
  ["March 2012 to June 18", ["2012-03", "2018-06"]],
  ["03/2012 - 06/18", ["2012-03", "2018-06"]],
  ["March to June 2012", ["2012-03", "2012-06"]],
  ["Mar-2012 until Sept. 2014.", ["2012-03", "2014-09"]],
  ["mid-2012", ["2012"]],
  ["Leeds,2014 to 2018.", ["2014", "2018"]],
  ["2012-03 - 2018-06", ["2012-03", "2018-06"]],
  ["Certificate KS-2012-88, AB2012 and 2012-88-1", []],
  ["Certificate number 2012", []],
  ["No. 2012", []],
  ["201 boats, 12012 miles, 2,012 tons, € 2012", []],
  ["https://quay.example/2012/post", []],
  ["nothing at all", []],
])("%s", (text, dates) => expect(datesIn(text).dates.sort()).toEqual([...dates].sort()));

it.each([["2012 – present", true], ["since March 2012", true], ["from 2012 until today", true], ["still there", true], ["2012 to 2018", false], ["the present captain", false]])("still going: %s", (text, going) => expect(datesIn(text).ongoing).toBe(going));

it.each([["120 boats in 2019", "12", false], ["120 boats in 2019", "20", false], ["120 boats in 2019", "201", false], ["120 boats in 2019", "120 boats", true], ["a team of 12.", "12", true], ["12-person team", "12", true], ["KS-12", "12", false], ["1.12 and 12.5", "12", false], ["Ropework", "rope", false], ["in C++ and C#", "c++", true], ["Number ZZ-4417.", "zz-4417", true], ["Number ZZ-44171", "ZZ-4417", false]])("%s has %s: %s", (text, value, there) => expect(containsText(text, value)).toBe(there));

it("a summary was taken from a passage that has all of its words, and a level from one that names it", () => {
  const passage = "At Gullwing Ferries I rebuilt the crew planner for 40 boats, and it held through the storm.";
  expect(summaryFrom(passage, "Rebuilt the crew planner for 40 boats")).toBe(true);
  expect(summaryFrom(passage, "Rebuilt the crew planner for the boats of Gullwing Ferries")).toBe(true);
  expect(summaryFrom(passage, "Rebuilt the crew planner for 4 boats")).toBe(false);
  expect(summaryFrom(passage, "Rebuilt the crew planner and cut costs")).toBe(false);
  expect(summaryFrom(passage, "Storm boats")).toBe(false);
  expect([levelIn("An expert in ropework", "architect"), levelIn("Some expertise", "architect"), levelIn("Advanced ropework", "proficient"), levelIn("Advanced ropework", "architect")]).toEqual([true, false, true, false]);
});
