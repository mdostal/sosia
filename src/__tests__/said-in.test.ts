// Ordinary wording of dates, numbers, summaries and levels (src/said-in.ts). All made up.
import { expect, it } from "vitest";

import { containsText, datesIn, levelIn, paperText, summaryFrom } from "../said-in.ts";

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

it("a summary was taken from a passage that has all of its words", () => {
  const passage = "At Gullwing Ferries I rebuilt the crew planner for 40 boats, and it held through the storm.";
  expect(summaryFrom(passage, "Rebuilt the crew planner for 40 boats")).toBe(true);
  expect(summaryFrom(passage, "Rebuilt the crew planner for the boats of Gullwing Ferries")).toBe(true);
  expect(summaryFrom(passage, "Rebuilt the crew planner for 4 boats")).toBe(false);
  expect(summaryFrom(passage, "Rebuilt the crew planner and cut costs")).toBe(false);
  expect(summaryFrom(passage, "Storm boats")).toBe(false);
});

it.each<[string, string, string, boolean]>([
  ["Ropework, expert", "Ropework", "architect", true],
  ["- Ropework: advanced", "Ropework", "proficient", true],
  ["Expert in Ropework.", "Ropework", "architect", true],
  ["I'm an expert in Ropework", "Ropework", "architect", true],
  ["Kept the quay.\nRopework - intermediate level", "Ropework", "working", true],
  ["Skills: Knots (basic), Ropework (expert), Sails", "Ropework", "architect", true],
  ["Skills: Knots: basic, Ropework: expert", "Ropework", "architect", true],
  ["Ropework, basic", "Ropework", "exposure", true],
  ["Skills: Knots (basic), Ropework (expert), Sails", "Knots", "architect", false],
  ["Knots, Ropework, expert", "Knots", "architect", false],
  ["Solutions architect at Gullwing Ferries: Kubernetes, Terraform", "Kubernetes", "architect", false],
  ["Kubernetes, architect", "Kubernetes", "architect", false],
  ["Working at the quay with Ropework every day", "Ropework", "working", false],
  ["Ropework, working", "Ropework", "working", false],
  ["Used Splicing for Advanced Materials Ltd", "Splicing", "proficient", false],
  ["Advanced Splicing Ltd", "Splicing", "proficient", false],
  ["Scrum master, ran the board in Jira", "Jira", "architect", false],
  ["Scrum, master", "Scrum", "architect", false],
  ["Master of Science, Harbour School: Statistics", "Statistics", "architect", false],
  ["Statistics, expert witness", "Statistics", "architect", false],
  ["Ropework, expert in splicing", "Ropework", "architect", false],
  ["Not an expert in Ropework", "Ropework", "architect", false],
  ["Worked with an expert in Ropework", "Ropework", "architect", false],
  ["Ropework with Tom, an expert in Ropework", "Ropework", "architect", false],
  ["Expert in Ropework Supplies Ltd", "Ropework", "architect", false],
  ["Tom on Ropework: expert", "Ropework", "architect", false],
  ["Fortran, Basic", "Fortran", "exposure", false],
])("%s: %s is %s: %s", (text, name, tier, there) => expect(levelIn(text, tier, [name])).toBe(there));

it.each<[string, string, string[], string[], boolean]>([
  // A name, or a number, that stands in the held paper and nowhere open.
  ["we got Zorvani off the old stack with the billing move, 37% cheaper in the end", "Led the billing migration for Zorvani Group, replacing a legacy platform and cutting hosting costs by 37 percent", ["Billing move at Gullwing Ferries"], ["Billing move at Gullwing Ferries"], true],
  ["that was 12 thousand boats and Zorvani's own idea", "Zorvani asked for a new planner of berths and tides", ["Berth planner"], [], true],
  ["it took 37 people", "Moved a whole depot with 37 people over one weekend in winter", ["Depot move"], [], true],
  ["it took 37 people", "Moved a whole depot with 37 people over one weekend in winter", ["Depot move"], ["37 people did the depot move"], false],
  // Only the fact's own name is the same.
  ["We spoke about Ropework", "Used Ropework daily", ["Ropework"], [], false],
  ["He used it daily", "Used Ropework daily", ["Ropework"], [], true],
  ["Nothing of the kind", "Ropework", ["Ropework"], [], false],
])("%s / %s", (held, summary, names, open, much) => expect(paperText(held).muchOf(summary, { names, open })).toBe(much));

it.each<[string, string]>([["'14 until FY16", "2014"], ["'14 until FY16", "2016"], ["3/14 - 5/16", "2014-03"], ["3/14 - 5/16", "2016-05"], ["Mar 14 to FY2016", "2014-03"], ["from ’98", "1998"]])("a held paper with %s may have %s", (text, date) => {
  expect(paperText(text).dates.dates).toContain(date);
  // Never enough to show one by.
  expect(datesIn(text).dates.filter((one) => one.startsWith(date))).toEqual([]);
});
