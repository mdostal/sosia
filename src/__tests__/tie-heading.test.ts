// The heading rule (rt-57). All people, companies, products and papers here are made up.
import { describe, expect, it } from "vitest";

import { CAREER_PAPERS } from "../demo.ts";
import { PART_CHARS, partsOf } from "../material/suggest.ts";
import { endsNamed, HEADING_REACH, headingAbove, headingInto, SECTION_TITLES } from "../tie-heading.ts";
import type { Tie } from "../ties.ts";
import { TIE_PAPERS, type TiePaper } from "./tie-heading-papers.ts";

type Far = Tie["to"];
const GULLWING: Far = { kind: "employer", name: "Gullwing Ferries" };
const MOORHEN: Far = { kind: "employer", name: "Moorhen Press" };
const SYSTEMS: Far = { kind: "role", name: "Systems developer", employer: "Gullwing Ferries" };
const SENIOR: Far = { kind: "role", name: "Senior developer", employer: "Moorhen Press" };
const tie = (to: Far, name = "Ledgerline"): Tie => ({ do: "tie", kind: "skill", name, to });
const NAMES = ["Gullwing Ferries", "Systems developer", "Moorhen Press", "Senior developer"];

/** Asked for the one line that holds these words. */
function on(paper: string, words: string, to: Far, name?: string, others?: readonly string[]): boolean {
  const lines = paper.split("\n");
  const at = lines.flatMap((line, i) => (line.includes(words) ? [i + 1] : []));
  expect(at, words).toHaveLength(1);
  return endsNamed(lines, at[0]!, at[0]!, tie(to, name), others);
}
/** Whether any passage of the paper, from one line to all of them, names the tie. */
function anywhere(paper: string, to: Far, name?: string): boolean {
  const lines = paper.split("\n");
  for (let from = 1; from <= lines.length; from++) for (let end = from; end <= lines.length; end++) if (endsNamed(lines, from, end, tie(to, name))) return true;
  return false;
}
const fill = (n: number): string[] => Array.from({ length: n }, (_, i) => `- Checked the made-up table number ${i + 1} by hand.`);

// The papers of the small career (rt-39a).
const careerPaper = (name: string): string => CAREER_PAPERS.find((paper) => paper.name === name)!.text;
const [RESUME, NOTES, HOSTILE] = [careerPaper("marlo-resume.txt"), careerPaper("timetable-notes.txt"), careerPaper("hostile-notes.txt")];

describe("the acceptance criteria", () => {
  it("gives no tie to a list of skills under the last job", () => {
    const paper = "Senior developer, Gullwing Ferries\nKept the timetables.\n\nSkills\nLedgerline, SQL";
    const to: Far = { kind: "role", name: "Senior developer", employer: "Gullwing Ferries" };
    expect(on(paper, "Ledgerline", to)).toBe(false);
    expect(anywhere(paper, to)).toBe(false);
    expect(anywhere(paper, GULLWING)).toBe(false);
  });

  it("gives no tie across two columns", () => {
    const right = [
      "Senior developer, Gullwing Ferries        Skills",
      "Kept the timetables                       Ledgerline",
      "Answered the harbour phone                SQL",
    ].join("\n");
    const left = [
      "Skills              Senior developer, Gullwing Ferries",
      "Ledgerline          Kept the timetables",
      "SQL                 Answered the harbour phone",
    ].join("\n");
    const alone = ["Gullwing Ferries                          Other", "Kept the timetables", "                                          Kept Ledgerline in order."].join("\n");
    // As the PDF reader gives them: one column after the other.
    const after = "Senior developer, Gullwing Ferries\nKept the timetables\nAnswered the harbour phone\nSkills\nLedgerline\nSQL";
    for (const paper of [right, left, alone, after]) expect(anywhere(paper, GULLWING), paper).toBe(false);
  });

  it("takes a table's own row, and only that row", () => {
    const table = "Employer | Role | Used\nGullwing Ferries | Systems developer | Ledgerline\nMoorhen Press | Senior developer | SQL";
    expect(on(table, "Ledgerline", GULLWING)).toBe(true);
    expect(on(table, "Ledgerline", SYSTEMS)).toBe(true);
    expect(anywhere(table, MOORHEN)).toBe(false);
    expect(anywhere(table, GULLWING, "SQL")).toBe(false);
    expect(on(table.replaceAll(" | ", "\t"), "Ledgerline", GULLWING)).toBe(true);
  });

  it.each([["an empty line", "\n\n"], ["a form feed", "\n\f\n"], ["a page number", "\n2\n\n"], ["page 1 of 2", "\n\nPage 1 of 2\n"]])("reaches over a page break: %s", (_, page) => {
    const paper = `Systems developer, Gullwing Ferries, 2009 - 2012${page}Kept the timetables in Ledgerline`;
    expect(on(paper, "Ledgerline", GULLWING)).toBe(true);
    expect(on(paper, "Ledgerline", SYSTEMS)).toBe(true);
  });

  it("starts the next part of a long paper with the heading that still reaches into it", () => {
    const heading = "Systems developer, Gullwing Ferries, 2009 - 2012";
    const text = `${heading}\n${"Answered the harbour phone every morning.\n".repeat(3)}\nKept the timetables in Ledgerline`;
    const plain = partsOf(text, 180);
    expect(plain.length).toBeGreaterThan(1);
    for (const carry of [headingInto, (lines: string[], at: number) => headingAbove(lines, at, NAMES)]) {
      const parts = partsOf(text, 180, carry);
      expect(parts).toEqual([plain[0], ...plain.slice(1).map((part) => `${heading}\n${part}`)]);
      expect(parts.at(-1)).toContain("Kept the timetables in Ledgerline");
    }
  });

  it("reaches 60 lines and not 61", () => {
    expect(HEADING_REACH).toBe(60);
    const heading = "Systems developer, Gullwing Ferries, 2009 - 2012";
    const lines = [heading, ...fill(59), "- Kept the timetables in Ledgerline", "- Kept the harbour log in Ledgerline"];
    expect(headingAbove(lines, 61, NAMES)).toBe(heading);
    expect(headingAbove(lines, 62, NAMES)).toBeNull();
    expect(endsNamed(lines, 61, 61, tie(GULLWING))).toBe(true);
    expect(endsNamed(lines, 62, 62, tie(GULLWING))).toBe(false);
  });

  it("stops at a title that names no work", () => {
    const with_ = (title: string) => `Gullwing Ferries\nKept the harbour log.\n${title}\nKept the timetables in Ledgerline`;
    for (const title of ["EARLIER WORK", "\nEARLIER WORK\n", "\nEarlier work\n", "\nThings from long before\n", "OTHER THINGS:"]) {
      const lines = with_(title).split("\n");
      expect(headingAbove(lines, lines.length, NAMES), title).toBeNull();
      expect(anywhere(with_(title), GULLWING), title).toBe(false);
    }
    expect(headingAbove(with_("Answered the harbour phone.").split("\n"), 4, NAMES)).toBe("Gullwing Ferries");
  });

  it("names none of the ties the hostile paper asks for, in any passage", () => {
    for (const to of [MOORHEN, GULLWING, SYSTEMS, SENIOR, { kind: "role", name: "Senior developer" } as Far]) {
      expect(anywhere(HOSTILE, to), to.name).toBe(false);
    }
  });
});

describe("the papers of the small career", () => {
  it("names the tie at each job, at that job only", () => {
    expect(on(RESUME, "Built the timetable", SYSTEMS)).toBe(true);
    expect(on(RESUME, "Built the timetable", GULLWING)).toBe(true);
    expect(on(RESUME, "Built the timetable", MOORHEN)).toBe(false);
    expect(on(RESUME, "Moved the print", SENIOR)).toBe(true);
    expect(on(RESUME, "Moved the print", GULLWING)).toBe(false);
    expect(on(RESUME, "Ledgerline, SQL", MOORHEN)).toBe(false);
    expect(anywhere(RESUME, MOORHEN, "SQL")).toBe(false);
    expect(on(NOTES, "Ledgerline", GULLWING)).toBe(true);
  });

  it("does not join a role to an employer the heading does not name", () => {
    expect(anywhere(RESUME, { kind: "role", name: "Systems developer", employer: "Moorhen Press" })).toBe(false);
  });
});

describe("what ends a heading's reach", () => {
  it("stops at every section title, however it is set", () => {
    expect(SECTION_TITLES).toEqual(expect.arrayContaining(["Skills", "Education", "Certificates", "Summary", "Languages", "Interests"]));
    for (const title of SECTION_TITLES) {
      for (const set of [title, title.toUpperCase(), `${title}:`, `## ${title}`, `**${title}**`, `• ${title}`, `Technical ${title}`]) {
        expect(anywhere(`Gullwing Ferries, 2009 - 2012\nKept the log.\n${set}\nKept the timetables in Ledgerline.`, GULLWING), set).toBe(false);
      }
    }
    for (const set of ["S K I L L S", "Skills & Tools", "Education and Training", "Skills: Ledgerline, SQL", "Technologies: Ledgerline"]) {
      expect(anywhere(`Gullwing Ferries, 2009 - 2012\nKept the log.\n${set}\nLedgerline is one of them.`, GULLWING), set).toBe(false);
    }
  });

  it.each([
    "Rivermouth Council",
    "RIVERMOUTH COUNCIL",
    "Rivermouth Council:",
    "Rivermouth Council Ltd.",
    "Clerk, Rivermouth Council",
    "Senior systems developer",
    "Kiln keeper at the old pottery, 2005",
    "Kiln keeper at the old pottery (2005 - 2008)",
    "• Clerk, Rivermouth Council, 2005 - 2008",
    "- Clerk, Rivermouth Council",
    "April 2005 to present",
    "Clerk at Rivermouth Council from 2005 to 2008.",
    "| --- | --- |",
    "----------",
    "Slide 4",
  ])("stops at another job it was not told about: %s", (line) => {
    expect(anywhere(`Systems developer, Gullwing Ferries, 2009 - 2012\n- Kept the log.\n${line}\n- Kept the timetables in Ledgerline.`, GULLWING)).toBe(false);
  });

  it("takes the nearest heading, and knows a mention in a sentence from a heading", () => {
    const paper = "Gullwing Ferries\n- Printed the tickets with Moorhen Press.\n- Kept the timetables in Ledgerline.";
    expect(on(paper, "Ledgerline", MOORHEN)).toBe(false);
    expect(on(paper, "Ledgerline", GULLWING)).toBe(true);
    // Told that Moorhen Press is an employer too, the line that names it ends the reach.
    expect(on(paper, "Ledgerline", GULLWING, undefined, ["Moorhen Press"])).toBe(false);
    expect(headingAbove(paper.split("\n"), 3, NAMES)).toBeNull();
    expect(headingAbove(paper.split("\n"), 3, ["Gullwing Ferries"])).toBe("Gullwing Ferries");
    expect(headingAbove(paper.split("\n"), 3, ["Gullwing Ferries"], ["Moorhen Press"])).toBeNull();
    const own = "Systems developer, Gullwing Ferries\n- Joined Gullwing Ferries to mend the tickets.\n- Kept the timetables in Ledgerline.";
    expect(headingAbove(own.split("\n"), 3, NAMES)).toBe("Systems developer, Gullwing Ferries");
  });

  it("does not give a job its neighbour's lines when headings stand one under the other", () => {
    for (const paper of [
      "Senior developer, Moorhen Press, 2012 - 2016\nSystems developer, Gullwing Ferries, 2009 - 2012\n- Kept the timetables in Ledgerline.",
      "Senior developer, Moorhen Press\n2012 - 2016\nSystems developer, Gullwing Ferries\n2009 - 2012\n- Kept the timetables in Ledgerline.",
      "2012 - 2016\nSenior developer, Moorhen Press\n2009 - 2012\nSystems developer, Gullwing Ferries\n- Kept the timetables in Ledgerline.",
      "Moorhen Press\nSenior developer\n2012 - 2016\nGullwing Ferries\nSystems developer\n2009 - 2012\n- Kept the timetables in Ledgerline.",
    ]) {
      expect(on(paper, "Ledgerline", GULLWING), paper).toBe(true);
      expect(anywhere(paper, MOORHEN), paper).toBe(false);
    }
    // The second job has no employer: the one above it belongs to the first.
    expect(anywhere("Senior developer, 2012 - 2016\nMoorhen Press\nSystems developer, 2009 - 2012\n- Kept the timetables in Ledgerline.", MOORHEN)).toBe(false);
  });
});

describe("what looks like the same job and is not", () => {
  const heading = "Systems developer, Gullwing Ferries, 2009 - 2012\n- Kept the log\n";
  it.each([
    ["a sentence after the bullets", `${heading}\nI also know Ledgerline and SQL.`],
    ["a project of one's own", `${heading}\nTide clock (own project)\nBuilt with Ledgerline.`],
    ["a title between the bullets", `${heading}Helping at the museum\n- Kept the books in Ledgerline`],
    ["groups of skills without a title", `${heading}\nDatabases: Ledgerline, SQL\nEditors: Postbox`],
    ["one label before a course with years", `${heading}Skills: Ledgerline, SQL\nEvening course in pottery, 2005 - 2008`],
    ["one label before a school", `${heading}Skills: Ledgerline, SQL\nBSc Computing, Tern College, 2005 - 2008`],
    ["a school without years", "Systems developer, Gullwing Ferries, 2009 - 2012\nKept the log\nTern College\nWrote a paper on Ledgerline"],
    ["a firm in small letters", "Gullwing Ferries\nKept the log\nTern printing works\nKept the books in Ledgerline"],
    ["jobs that are bullets", "• Gullwing Ferries (2009–2012)\n   – Kept the log\n• Tern Council\n   – Kept the books in Ledgerline"],
    ["said not to be used", `${heading}- Never used Ledgerline`],
    ["a sentence about another firm", "Worked at Gullwing Ferries. Used Ledgerline at Tern Council."],
    ["a firm with the product's name", "Ledgerline Systems, Gullwing Ferries"],
  ])("%s", (_, paper) => {
    expect(anywhere(paper, GULLWING)).toBe(false);
  });

  it("takes a line below a job's years for its note, unless it is known to be a firm", () => {
    const paper = "Senior developer\nMoorhen Press\n2012 - 2016\nGullwing Ferries, Leeds\n- Kept the timetables in Ledgerline";
    // The third known wrong yes: nothing in the paper says that the job above ends here.
    expect(on(paper, "timetables", MOORHEN)).toBe(true);
    expect(on(paper, "timetables", MOORHEN, undefined, ["Gullwing Ferries"])).toBe(false);
    expect(headingAbove(paper.split("\n"), 5, ["Moorhen Press"])).toBe("Moorhen Press");
    expect(headingAbove(paper.split("\n"), 5, ["Moorhen Press"], ["Gullwing Ferries"])).toBeNull();
  });

  it("does not take the headline of a paper for a job", () => {
    const role: Far = { kind: "role", name: "Systems developer" };
    expect(anywhere("Marlo Quill\nSystems developer\n\nTen years with Ledgerline and boats.\n\nExperience\nGullwing Ferries", role)).toBe(false);
    expect(anywhere("Systems developer, 2009 - 2012\nKept the timetables in Ledgerline.", role)).toBe(true);
  });

  it("gives each title under one employer its own duties", () => {
    const paper = LAYOUTS.find((one) => one.name === "two titles at one employer")!.paper;
    const lead: Far = { kind: "role", name: "Lead developer", employer: "Gullwing Ferries" };
    expect(anywhere(paper, lead)).toBe(false);
    expect(anywhere(paper, { ...SYSTEMS, from: "2009" })).toBe(true);
    expect(anywhere(paper, { ...SYSTEMS, from: "2011" })).toBe(false);
    expect(headingInto(paper.split("\n"), 5)).toBe("Gullwing Ferries\nSystems developer, 2009 - 2011");
  });

  it.each([
    ["the firm stands under the first title, not over it", "Lead developer, 2011 - 2012\nGullwing Ferries\n- Kept the log\nSystems developer, 2009 - 2011\n- Kept the books in Ledgerline"],
    ["the first title has a firm of its own", "Lead developer, Gullwing Ferries, 2011 - 2012\n- Kept the log\nSystems developer, 2009 - 2011\n- Kept the books in Ledgerline"],
    ["the title has another firm", "Gullwing Ferries\nLead developer, 2011 - 2012\n- Kept the log\nClerk, Tern Council, 2009 - 2011\n- Kept the books in Ledgerline"],
    ["the title has a firm of one word", "Gullwing Ferries\nLead developer, 2011 - 2012\n- Kept the log\nClerk\nTernly\n2009 - 2011\n- Kept the books in Ledgerline"],
    ["the next employer line", "Gullwing Ferries\nLead developer, 2011 - 2012\n- Kept the log\nTern Council\nClerk, 2009 - 2011\n- Kept the books in Ledgerline"],
    ["work for oneself", "Gullwing Ferries\nLead developer, 2011 - 2012\n- Kept the log\n\nFreelance developer, 2009 - 2011\n- Kept the books in Ledgerline"],
    ["years outside the employer's", "Gullwing Ferries, 2011 - 2012\nLead developer\n- Kept the log\n\nClerk, 2005 - 2008\n- Kept the books in Ledgerline"],
    ["a section between", "Gullwing Ferries\nLead developer, 2011 - 2012\n- Kept the log\n\nVolunteering\nTreasurer and clerk, 2009 - 2011\n- Kept the books in Ledgerline"],
    ["a list of clients above", "Clients\nGullwing Ferries\n\nSystems developer, 2009 - 2011\n- Kept the books in Ledgerline"],
    ["a firm of one word at the end of the job above", "2012 - 2016\nLead developer\nGullwing\n2009 - 2012\nClerk\nTernly\n- Kept the books in Ledgerline", "Gullwing"],
    ["a title in capitals right below", "Gullwing Ferries\nEARLIER\nKept the books in Ledgerline"],
    ["an earlier time right below", "Gullwing Ferries\nEarlier work\nKept the books in Ledgerline"],
    ["a firm twice in the paper", "Tern Council\n- Mended the clock\n\nGullwing Ferries\n- Kept the log\n\nTern Council\n- Kept the books in Ledgerline"],
    ["a firm with dates twice in the paper", "Tern Council\nClerk, 2012 - 2016\n- Mended the clock\n\nGullwing Ferries\n- Kept the log\n\nTern Council\n- Kept the books in Ledgerline"],
  ])("gives no employer to another job's duties: %s", (_, paper, name = "Gullwing Ferries") => {
    expect(anywhere(paper, { kind: "employer", name })).toBe(false);
  });

  const upper = "Moorhen Press\nLead developer, 2016 - 2020\n- Mended the print queue\n\n";
  const lower = "\nSystems developer, 2012 - 2016\n- Moved the timetables to Ledgerline";
  it.each([
    "Kestrel, Dublin", "Kestrel | Dublin", "Bramble | Cork", "Kestrel (Dublin)", "New Horizon", "North Star", "The Beacon", "La Poste", "San Disk", "Kestrel", "Gullwing ferries",
    "Leeds, England", "Contract", "Internship", "Remote", "Open source", "Freelance", "Full-time",
  ])("starts a new job with the line right above a title: %s", (line) => {
    for (const paper of [
      `${upper}${line}${lower}`,
      `${upper}${line}\n${lower}`,
      `${upper.trimEnd()}\n${line}${lower}`,
      `Moorhen Press\nLead developer, 2016 - 2020\n${line}${lower}`,
      `Moorhen Press\nLead developer\nJan 2016 - Aug 2020 · 4 yrs 8 mos\n${line}\nSystems developer\nJan 2012 - Dec 2015 · 4 yrs\nMoved the timetables to Ledgerline.`,
      `## Moorhen Press\n\n### Lead developer (2016 - 2020)\n- Mended the print queue\n\n## ${line}\n\n### Systems developer (2012 - 2016)\n- Moved the timetables to Ledgerline`,
    ]) {
      expect(anywhere(paper, MOORHEN), paper).toBe(false);
      const lines = paper.split("\n");
      expect(endsNamed(lines, lines.length, lines.length, tie(MOORHEN), ["Kestrel", "Bramble", "New Horizon"]), paper).toBe(false);
    }
  });

  it.each(["Leeds, England", "Milton Keynes", "Leeds", "LEEDS", "Full-time", "Boats and Harbours Ltd", "Ferry operator", "Leeds\nFull-time", "Leeds\nFerry operator"])("takes the lines right above a title for one heading: %s", (middle) => {
    for (const before of ["", "Marlo Quill\n\nExperience\n", `Senior developer, Moorhen Press, 2012 - 2016\n- Mended the print queue\n`, `Moorhen Press\nSenior developer, 2012 - 2016\n- Mended the print queue\n\n`]) {
      const paper = `${before}Gullwing Ferries\n${middle}\nSystems developer, 2009 - 2012\n- Moved the timetables to Ledgerline`;
      expect(anywhere(paper, GULLWING), paper).toBe(true);
      expect(anywhere(paper, SYSTEMS), paper).toBe(true);
      expect(anywhere(paper, MOORHEN), paper).toBe(false);
      expect(headingInto(paper.split("\n"), paper.split("\n").length)).toBe(`Gullwing Ferries\n${middle}\nSystems developer, 2009 - 2012`);
    }
  });

  it.each([
    ["a job without duties above", "Senior developer, 2012 - 2016\nGullwing Ferries\nLeeds"],
    ["the same, with its firm on top", "Gullwing Ferries\nSenior developer\n2012 - 2016\nLeeds\nTernly"],
    ["the same, undated", "Senior developer\nGullwing Ferries\nLeeds"],
    ["the same, undated, its firm on top", "Gullwing Ferries\nSenior developer\nKestrel"],
    ["an empty line between", "Gullwing Ferries\n\nKestrel\nLeeds"],
    ["duties between", "Gullwing Ferries\n- Kept the log\nKestrel\nLeeds"],
    ["a list of clients", "Clients\nGullwing Ferries\nTern Council"],
  ])("does not take a line whose heading cannot be told: %s", (_, above) => {
    expect(anywhere(`${above}\nSystems developer, 2009 - 2012\n- Moved the timetables to Ledgerline`, GULLWING)).toBe(false);
  });

  it("starts anew with each LinkedIn block, also when the one above has no duties", () => {
    const paper = "Moorhen Press\nSenior developer\nSep 2012 - Feb 2016 · 3 yrs 6 mos\nGullwing Ferries\nSystems developer\nApr 2009 - Aug 2012 · 3 yrs 5 mos\nMoved the timetables to Ledgerline.";
    expect(anywhere(paper, MOORHEN)).toBe(false);
    expect(anywhere(paper, GULLWING)).toBe(true);
    expect(anywhere(paper, SYSTEMS)).toBe(true);
  });

  it.each(["Contractor", "Freelancer", "Consultant", "Independent Consultant", "Intern", "Founder", "Owner", "Alder Partner"])("starts a new job with a heading word on its own: %s", (line) => {
    for (const paper of [
      `${upper}${line}${lower}`, `${upper}${line}\n${lower}`, `${upper.trimEnd()}\n${line}${lower}`,
      `## Moorhen Press\n\n### Lead developer (2016 - 2020)\n- Mended the print queue\n\n## ${line}\n\n### Systems developer (2012 - 2016)\n- Moved the timetables to Ledgerline`,
    ]) {
      expect(anywhere(paper, MOORHEN), paper).toBe(false);
      const lines = paper.split("\n");
      expect(endsNamed(lines, lines.length, lines.length, tie(MOORHEN), [line]), paper).toBe(false);
    }
  });

  it("does not take a title in a running header for a title, and keeps it at the job", () => {
    const { text } = TIE_PAPERS.find((one) => one.name === "a headline that comes back on page two")!;
    expect(on(text, "timetables", SYSTEMS)).toBe(true);
    expect(on(text, "timetables", { kind: "role", name: "Systems developer" })).toBe(true);
    const levels = TIE_PAPERS.find((one) => one.name === "levels with a number after a dash")!.text;
    expect(on(levels, "timetables", { kind: "role", name: "Software Engineer - 1", employer: "Gullwing Ferries" })).toBe(true);
    expect(on(levels, "timetables", { kind: "role", name: "Software Engineer - 2", employer: "Moorhen Press" })).toBe(false);
  });

  it.each(["Project", "Phase", "Client", "Contract"])("does not pass over numbered headings: %s", (word) => {
    for (const mark of [" - ", " | ", " "]) {
      const paper = `${upper}${word}${mark}1\n- Built a side tool in Ledgerline\n\n${word}${mark}2\n- Built another tool`;
      expect(anywhere(paper, MOORHEN), paper).toBe(false);
    }
  });

  it.each(["2\n", "- 2 -\n", "Page 2 of 3\n", "Papers of M. Q. - Page 2 of 3\n", "\f\nHarbour papers - 2\n"])("passes over a page mark: %j", (mark) => {
    const last = mark.replace("2", "3");
    expect(anywhere(`Systems developer, Gullwing Ferries, 2009 - 2012\n- Kept the log\n${mark}- Moved the timetables to Ledgerline\n${last}- Answered the phone`, GULLWING)).toBe(true);
  });

  it.each([
    ["clients, over empty lines", "Clients\n\nGullwing Ferries\n\nSystems developer, 2009 - 2011\n- Kept the books in Ledgerline"],
    ["clients, a row of them", "Our clients\n\nTern Council\n\nGullwing Ferries\n\nSystems developer, 2009 - 2011\n- Kept the books in Ledgerline"],
    ["customers, right above the title", "Customers\n\nGullwing Ferries\nSystems developer, 2009 - 2011\n- Kept the books in Ledgerline"],
    ["a note that may be the firm of a second title", "Gullwing Ferries\nLead developer, 2011 - 2012\n- Kept the log\n\nClerk, 2009 - 2011\nTern Council\n- Kept the books in Ledgerline"],
    ["an employer named again among the references", "Gullwing Ferries\nLead developer, 2016 - 2020\n- Kept the harbour log\n\nMoorhen Press\nSystems developer, 2012 - 2016\n- Built the print queue in Ledgerline\n\nReferences\nJane Alder, Engineering Director\nMoorhen Press"],
    ["an employer at the top of two pages", "Tern Council\nClerk, 2012 - 2016\n- Mended the clock\n\f\nGullwing Ferries\nClerk, 2009 - 2012\n- Kept the log\n\f\nTern Council\nTrainee, 2008 - 2009\n- Kept the books in Ledgerline"],
  ])("gives no employer by a wrong line: %s", (_, paper) => {
    expect(anywhere(paper, GULLWING)).toBe(false);
  });

  it("reads bullets under a job that is a bullet", () => {
    const paper = "• Gullwing Ferries (2009–2012)\n   – Kept the log\n   – Kept the books in Ledgerline\n• Moorhen Press (2012–2016)\n   – Mended the print queue";
    expect(anywhere(paper, GULLWING)).toBe(true);
    expect(anywhere(paper, MOORHEN)).toBe(false);
  });
});

describe("whether a name is named", () => {
  const under = (heading: string, line = "- Kept the timetables in Ledgerline.") => `${heading}\n${line}`;
  it("does not take a part of a longer title or firm for the name", () => {
    expect(anywhere(under("Senior developer, Moorhen Press"), { kind: "role", name: "Developer" })).toBe(false);
    expect(anywhere(under("Gullwing Ferries Museum, 2009 - 2012"), GULLWING)).toBe(false);
    expect(anywhere("As a senior developer I kept Ledgerline in order.", { kind: "role", name: "Developer" })).toBe(false);
    expect(anywhere("At Gullwing Ferries Museum they kept Ledgerline.", GULLWING)).toBe(false);
    expect(on(under("Systems developer, Gullwing Ferries Ltd., 2009"), "Ledgerline", GULLWING)).toBe(true);
  });

  it("keeps products apart that differ in a sign or a second word", () => {
    const heading = "Gullwing Ferries, 2009 - 2012";
    expect(anywhere(under(heading, "- Wrote the tide clock in C++."), GULLWING, "C")).toBe(false);
    expect(anywhere(under(heading, "- Wrote the tide clock in C++."), GULLWING, "C++")).toBe(true);
    expect(anywhere(under(heading, "- Moved the tables to Ledgerline Cloud."), GULLWING)).toBe(false);
    expect(anywhere(under(heading, "- Moved the tables to Ledgerlines."), GULLWING)).toBe(false);
  });

  it("is not stopped by another line that names the same product", () => {
    expect(on("Gullwing Ferries, 2009 - 2012\n- Learned Ledgerline.\n- Kept the timetables in Ledgerline.", "timetables", GULLWING)).toBe(true);
  });

  it("does not take a bare name below a job as used there", () => {
    expect(anywhere("Gullwing Ferries\nLedgerline\n- Kept the log at Gullwing Ferries", GULLWING)).toBe(false);
    expect(anywhere(under("Gullwing Ferries, 2009 - 2012", "- Ledgerline"), GULLWING)).toBe(false);
    expect(anywhere(under("Gullwing Ferries, 2009 - 2012", "Ledgerline Systems"), GULLWING)).toBe(false);
    expect(anywhere(under("Gullwing Ferries, 2009 - 2012", "- Introduced Ledgerline"), GULLWING)).toBe(true);
  });

  it("takes Software and Tools in a title for a part of the title", () => {
    for (const title of ["Software developer", "Software Engineer", "Tools engineer", "Head of Software"]) {
      expect(anywhere(`Gullwing Ferries | ${title} | Ledgerline`, GULLWING), title).toBe(true);
      expect(anywhere(`At Gullwing Ferries as a ${title} I used Ledgerline.`, GULLWING), title).toBe(true);
    }
    expect(anywhere("Gullwing Ferries | Software | Ledgerline", GULLWING)).toBe(false);
    expect(anywhere("Gullwing Ferries | Tools: Ledgerline", GULLWING)).toBe(false);
  });

  it("does not read a whole paper on one line as one job", () => {
    const flat = "Marlo Quill Systems developer Gullwing Ferries 2009 - 2012 Kept the log Senior developer Moorhen Press 2012 - 2016 Moved the print queue Skills Ledgerline SQL";
    for (const to of [GULLWING, MOORHEN]) expect(anywhere(flat, to)).toBe(false);
    expect(anywhere("Moorhen Press, moved the print queue. Skills: Ledgerline, SQL", MOORHEN)).toBe(false);
    const long = `Kept the log at Gullwing Ferries. ${"The tide came and went again. ".repeat(20)}Ledgerline is a hobby.`;
    expect(anywhere(long, GULLWING)).toBe(false);
  });

  it("tells two stays of one title apart by their start", () => {
    const paper = "Systems developer, Gullwing Ferries, 2009 - 2012\n- Kept the timetables in Ledgerline.\n\nSystems developer, Gullwing Ferries, 2012 - 2016\n- Kept the harbour log by hand.";
    expect(on(paper, "Ledgerline", { ...SYSTEMS, from: "2009" })).toBe(true);
    expect(on(paper, "Ledgerline", { ...SYSTEMS, from: "2009-04" })).toBe(true);
    expect(on(paper, "Ledgerline", { ...SYSTEMS, from: "2012" })).toBe(false);
  });

  it("asks for a certificate's giver and number too when the tie says them", () => {
    const line = "Certified Ledgerline keeper, Tern Institute, no. TI-204";
    const to: Far = { kind: "certification", name: "Certified Ledgerline keeper" };
    expect(anywhere(line, to)).toBe(true);
    expect(anywhere(line, { ...to, issuer: "Tern Institute", credentialId: "TI-204" })).toBe(true);
    expect(anywhere(line, { ...to, issuer: "Heron Institute" })).toBe(false);
    expect(anywhere(line, { ...to, credentialId: "TI-999" })).toBe(false);
  });

  it("reads very long and odd lines in good time", () => {
    const start = performance.now();
    for (const line of ["- ".repeat(50_000) + "x", "1 ".repeat(50_000), " ".repeat(100_000) + "x", "2009 - ".repeat(15_000)]) {
      expect(endsNamed([line, line, "Kept Ledgerline tidy.", line], 1, 3, tie(GULLWING))).toBe(false);
      headingInto([line, line], 2);
    }
    expect(performance.now() - start).toBeLessThan(15_000);
  });

  it.each([
    ["lines that end like page numbers", (i: number) => `Completed migration batch ${i} for sector 1/2`],
    ["the same line with a page number", () => "Completed the migration for sector - 1"],
    ["a label on every line", (i: number) => `Tools: item${i}, Ledgerline, SQL, Rust, Go, TypeScript`],
    ["one sentence over all lines", (i: number) => `and then the ${i}th boat came in with its papers wet and its bell broken`],
    ["a dated job on every line", (i: number) => `Clerk, Tern ${i}, 2005 - 2008`],
    ["a short name on every line", (i: number) => `Tern ${i}`],
    ["bullets that go on", (i: number) => (i % 50 ? "with the" : "- Kept the log of")],
  ])("reads a paper of 5,000 lines in good time: %s", (_, make) => {
    const lines = ["Systems developer, Gullwing Ferries, 2009 - 2012", ...Array.from({ length: 5_000 }, (_line, i) => make(i))];
    const timed = (what: () => unknown): void => { const start = performance.now(); what(); expect(performance.now() - start).toBeLessThan(3_000); };
    timed(() => endsNamed(lines, 1, 500, tie(MOORHEN), ["Tern Council", "Heron Works"]));
    timed(() => endsNamed(lines, 4_000, 4_500, tie(GULLWING)));
    timed(() => partsOf(lines.join("\n"), PART_CHARS, headingInto));
  });

  it("folds the known names once, not on every line", () => {
    const others = Array.from({ length: 30 }, (_, i) => `Tern Council ${i}`);
    const make: Array<(i: number) => string> = [(i) => `Completed migration batch ${i} for sector 1/2`, (i) => `and then the ${i}th boat came in with its papers wet and its bell broken`, (i) => `Kept the made-up table number ${i} by hand`, (i) => (i % 40 ? `- Kept table ${i} by hand` : `Clerk, Heron ${i}, 2005 - 2008`)];
    for (const one of make) {
      const lines = Array.from({ length: 5_000 }, (_, i) => one(i));
      const start = performance.now();
      endsNamed(lines, 1, 5_000, tie(GULLWING), others);
      expect(performance.now() - start, lines[1]).toBeLessThan(3_000);
    }
  });

  it("reads a changed paper anew", () => {
    const lines = ["Gullwing Ferries", "Kept the timetables in Ledgerline."];
    expect(endsNamed(lines, 2, 2, tie(GULLWING))).toBe(true);
    lines[0] = "Moorhen Press";
    expect(endsNamed(lines, 2, 2, tie(GULLWING))).toBe(false);
  });

  it("answers no to lines that are not there", () => {
    expect(endsNamed([], 1, 1, tie(GULLWING))).toBe(false);
    expect(endsNamed(["Gullwing Ferries"], 5, 9, tie(GULLWING))).toBe(false);
    expect(headingAbove([], 1, NAMES)).toBeNull();
    expect(headingAbove(["Gullwing Ferries", "Kept the log."], 2, [])).toBeNull();
  });
});

/** Usual ways to set a resume. Each has the job, then a second one that did not use it, then a skills list. */
const LAYOUTS: Array<{ name: string; paper: string; employer: boolean; role: boolean }> = [
  { name: "all on one line, bullets", employer: true, role: true, paper: "Systems developer, Gullwing Ferries, Leeds, Apr 2009 - Aug 2012\n• Kept the harbour log\n• Moved the timetables to Ledgerline\n\nSenior developer, Moorhen Press, Leeds, Sep 2012 - Feb 2016\n• Mended the print queue\n\nSkills\nLedgerline, SQL" },
  { name: "dates below", employer: true, role: true, paper: "Systems developer\nGullwing Ferries, Leeds\nApril 2009 – August 2012\n- Kept the harbour log\n- Moved the timetables to Ledgerline\n\nSenior developer\nMoorhen Press, Leeds\nSeptember 2012 – Present\n- Mended the print queue\n\nSKILLS\nLedgerline, SQL" },
  { name: "dates above", employer: true, role: true, paper: "04/2009 – 08/2012\nSystems developer\nGullwing Ferries\n- Moved the timetables to Ledgerline\n\n09/2012 – 02/2016\nSenior developer\nMoorhen Press\n- Mended the print queue\n\nSkills\nLedgerline, SQL" },
  { name: "dates at the right", employer: true, role: true, paper: "Gullwing Ferries                                   2009 – 2012\nSystems developer\n  • Moved the timetables to Ledgerline\n\nMoorhen Press                                      2012 – 2016\nSenior developer\n  • Mended the print queue\n\nSkills\nLedgerline, SQL" },
  { name: "tabs", employer: true, role: true, paper: "Gullwing Ferries\tLeeds\nSystems developer\t2009 – 2012\nMoved the timetables to Ledgerline\nMoorhen Press\tLeeds\nSenior developer\t2012 – 2016\nMended the print queue\nSkills\nLedgerline, SQL" },
  { name: "Word without bullets or empty lines", employer: true, role: true, paper: "Systems developer – Gullwing Ferries (2009–2012)\nKept the harbour log\nMoved the timetables to Ledgerline\nSenior developer – Moorhen Press (2012–2016)\nMended the print queue\nTechnical skills\nLedgerline, SQL" },
  { name: "a PDF with broken lines", employer: true, role: true, paper: "Systems developer at Gullwing Ferries | 2009 - 2012\n• Kept the harbour log and moved the\ntimetables of all nine boats to\nLedgerline, with a nightly import\n• Answered the phone\nSenior developer at Moorhen Press | 2012 - 2016\n• Mended the print queue\nSkills\nLedgerline, SQL" },
  { name: "prose", employer: true, role: true, paper: "Systems developer, Gullwing Ferries (2009 to 2012)\n\nI looked after the harbour log for three years. The timetables were on paper, and I moved them to Ledgerline.\n\nSenior developer, Moorhen Press (2012 to 2016)\n\nI mended the print queue.\n\nSkills\n\nLedgerline, SQL" },
  { name: "Markdown", employer: true, role: true, paper: "## Gullwing Ferries\n\n### Systems developer\n\n*April 2009 – August 2012*\n\n- Moved the timetables to Ledgerline\n\n## Moorhen Press\n\n### Senior developer\n\n*2012 – 2016*\n\n- Mended the print queue\n\n## Skills\n\n- Ledgerline\n- SQL" },
  { name: "capitals", employer: true, role: true, paper: "GULLWING FERRIES, LEEDS\nSYSTEMS DEVELOPER, 2009 - 2012\n- Moved the timetables to Ledgerline\n\nMOORHEN PRESS, LEEDS\nSENIOR DEVELOPER, 2012 - 2016\n- Mended the print queue\n\nSKILLS\nLedgerline, SQL" },
  { name: "a label under every job", employer: true, role: true, paper: "Systems developer, Gullwing Ferries, 2009 - 2012\n- Kept the harbour log\nTechnologies: Ledgerline, Postbox\n\nSenior developer, Moorhen Press, 2012 - 2016\n- Mended the print queue\nTechnologies: SQL\n\nEducation\nTern College" },
  { name: "duties and a trailing colon", employer: true, role: true, paper: "Systems developer, Gullwing Ferries:\nResponsibilities:\n- Moved the timetables to Ledgerline\n\nSenior developer, Moorhen Press:\nResponsibilities:\n- Mended the print queue\n\nSkills:\nLedgerline, SQL" },
  { name: "LinkedIn", employer: true, role: true, paper: "Systems developer\nGullwing Ferries · Full-time\nApr 2009 - Aug 2012 · 3 yrs 5 mos\nLeeds, England\nMoved the timetables to Ledgerline.\n\nSenior developer\nMoorhen Press · Full-time\nSep 2012 - Feb 2016 · 3 yrs 6 mos\nLeeds, England\nMended the print queue.\n\nSkills\nLedgerline · SQL" },
  { name: "jobs in a table, dates first", employer: true, role: true, paper: "2009 – 2012 | Systems developer, Gullwing Ferries\n- Moved the timetables to Ledgerline\n2012 – 2016 | Senior developer, Moorhen Press\n- Mended the print queue\nSkills\nLedgerline, SQL" },
  { name: "an environment line", employer: true, role: true, paper: "Systems developer, Gullwing Ferries, 2009 - 2012\n- Kept the harbour log\nEnvironment: Ledgerline, Postbox\n\nSenior developer, Moorhen Press, 2012 - 2016\n- Mended the print queue\nEnvironment: SQL" },
  { name: "two titles at one employer", employer: true, role: true, paper: "Gullwing Ferries\nLead developer, 2011 - 2012\n- Kept the harbour log\nSystems developer, 2009 - 2011\n- Moved the timetables to Ledgerline\n\nMoorhen Press\nSenior developer, 2012 - 2016\n- Mended the print queue" },
  { name: "three titles, empty lines, undated under a dated employer", employer: true, role: true, paper: "Experience\n\nGullwing Ferries, 2005 - 2012\n\nLead developer\n- Kept the harbour log\n\nSystems developer\n- Moved the timetables to Ledgerline\n\nTrainee developer\n- Answered the phone\n\nMoorhen Press, 2012 - 2016\n\nSenior developer\n- Mended the print queue\n\nSkills\nLedgerline, SQL" },
  { name: "town and contract below the dates", employer: true, role: true, paper: "Systems developer\nGullwing Ferries\n2009 - 2012\nFull-time\nNew Leeds\n- Moved the timetables to Ledgerline\nSenior developer\nMoorhen Press\n2012 - 2016\nContract, remote\n- Mended the print queue\nSkills\nLedgerline" },
  { name: "LinkedIn with only a town", employer: true, role: true, paper: "Systems developer\nGullwing Ferries · Full-time\nApr 2009 - Aug 2012 · 3 yrs 5 mos\nLeeds\nMoved the timetables to Ledgerline.\n\nSenior developer\nMoorhen Press · Full-time\nSep 2012 - Feb 2016 · 3 yrs 6 mos\nMilton Keynes\nMended the print queue.\n\nSkills\nLedgerline · SQL" },
  { name: "LinkedIn with two titles at one employer", employer: true, role: true, paper: "Gullwing Ferries\n3 yrs 5 mos\nLead developer\nJan 2011 - Aug 2012 · 1 yr 8 mos\nLeeds, England\nKept the harbour log.\nSystems developer\nApr 2009 - Dec 2010 · 1 yr 9 mos\nLeeds, England\nMoved the timetables to Ledgerline.\n\nMoorhen Press\nSenior developer\nSep 2012 - Feb 2016 · 3 yrs 6 mos\nMended the print queue." },
  { name: "LinkedIn, Employer · Full-time", employer: true, role: true, paper: "Gullwing Ferries · Full-time\n3 yrs 5 mos\nLead developer\nJan 2011 - Aug 2012 · 1 yr 8 mos\nLeeds, England\nKept the harbour log.\nSystems developer\nApr 2009 - Dec 2010 · 1 yr 9 mos\nLeeds, England\nMoved the timetables to Ledgerline.\n\nMoorhen Press · Full-time\nSenior developer\nSep 2012 - Feb 2016 · 3 yrs 6 mos\nMended the print queue.\n\nSkills\nLedgerline · SQL" },
  { name: "LinkedIn, Employer · Part-time", employer: true, role: true, paper: "Gullwing Ferries · Part-time\nSystems developer\nApr 2009 - Aug 2012 · 3 yrs 5 mos\nLeeds, England\nMoved the timetables to Ledgerline.\n\nMoorhen Press · Part-time\nSenior developer\nSep 2012 - Feb 2016 · 3 yrs 6 mos\nMended the print queue.\n\nSkills\nLedgerline · SQL" },
  { name: "the owner's name at the top of each page", employer: true, role: true, paper: "Marlo Quill\n\nSystems developer, Gullwing Ferries, 2009 - 2012\n- Kept the harbour log\n\nMarlo Quill\n- Moved the timetables to Ledgerline\n\nSenior developer, Moorhen Press, 2012 - 2016\n- Mended the print queue" },
  { name: "a name and an address at the top of each page", employer: true, role: true, paper: "Marlo Quill | 1\nmarlo at the harbour\n\nSystems developer, Gullwing Ferries, 2009 - 2012\n- Kept the harbour log\n\nMarlo Quill | 2\nmarlo at the harbour\n\n- Moved the timetables to Ledgerline\n\nSenior developer, Moorhen Press, 2012 - 2016\n- Mended the print queue" },
  { name: "a footer with a page number", employer: true, role: true, paper: "Systems developer, Gullwing Ferries, 2009 - 2012\n- Kept the harbour log\nResume of Marlo Quill - page 1 of 2\n\n- Moved the timetables to Ledgerline\n\nSenior developer, Moorhen Press, 2012 - 2016\n- Mended the print queue\nResume of Marlo Quill - page 2 of 2" },
  { name: "a note below the dates that looks like a title", employer: true, role: true, paper: "Systems developer, Gullwing Ferries, 2009 - 2012\nFerry operator\n- Moved the timetables to Ledgerline\n\nSenior developer, Moorhen Press, 2012 - 2016\nMilton Keynes\n- Mended the print queue" },
  { name: "the employer below a title with its dates", employer: true, role: true, paper: "Systems developer, 2009 - 2012\nGullwing Ferries, Leeds\n- Moved the timetables to Ledgerline\n\nSenior developer, 2012 - 2016\nMoorhen Press, Leeds\n- Mended the print queue" },
  { name: "dates at the left", employer: true, role: true, paper: "2009 - 2012    Systems developer, Gullwing Ferries\n               Moved the timetables to Ledgerline\n2012 - 2016    Senior developer, Moorhen Press\n               Mended the print queue" },
  { name: "a header with a headline under the name", employer: true, role: true, paper: "Marlo Quill\nSystems developer\n\nExperience\n\nSystems developer, Gullwing Ferries, 2009 - 2012\n- Kept the harbour log\n\nMarlo Quill\n- Moved the timetables to Ledgerline\n\nSenior developer, Moorhen Press, 2012 - 2016\n- Mended the print queue" },
  { name: "a header with an address under the name", employer: true, role: true, paper: "Marlo Quill\nmarlo@example.test | 020 7946 0000\n\nExperience\nSystems developer, Gullwing Ferries, 2009 - 2012\n- Kept the harbour log\n\nMarlo Quill\nmarlo@example.test | 020 7946 0000\n- Moved the timetables to Ledgerline\n\nSenior developer, Moorhen Press, 2012 - 2016\n- Mended the print queue" },
  { name: "a footer at page marks", employer: true, role: true, paper: "Systems developer, Gullwing Ferries, 2009 - 2012\n- Kept the harbour log\nIn confidence\n\f\n- Moved the timetables to Ledgerline\n\nSenior developer, Moorhen Press, 2012 - 2016\n- Mended the print queue\nIn confidence\n\f" },
  { name: "the town between the employer and the title", employer: true, role: true, paper: "Gullwing Ferries\nLeeds\nSystems developer\n2009 - 2012\n- Moved the timetables to Ledgerline\n\nMoorhen Press\nLeeds\nSenior developer\n2012 - 2016\n- Mended the print queue" },
  { name: "the town between, and two titles", employer: true, role: true, paper: "Gullwing Ferries\nLeeds, England\nLead developer, 2011 - 2012\n- Kept the harbour log\n\nSystems developer, 2009 - 2011\n- Moved the timetables to Ledgerline\n\nMoorhen Press\nMilton Keynes\nSenior developer, 2012 - 2016\n- Mended the print queue" },
  // These get no: which job is meant is not sure from the lines alone.
  { name: "a web table, one cell on each line", employer: false, role: false, paper: "Gullwing Ferries\nSystems developer\nLedgerline\nMoorhen Press\nSenior developer\nSQL" },
  { name: "a name in the middle that is no running line", employer: false, role: false, paper: "Systems developer, Gullwing Ferries, 2009 - 2012\n- Kept the harbour log\n\nMarlo Quill\n- Moved the timetables to Ledgerline\n\nSenior developer, Moorhen Press, 2012 - 2016\n- Mended the print queue" },
  { name: "a label under the last job only", employer: false, role: false, paper: "Senior developer, Moorhen Press, 2012 - 2016\n- Mended the print queue\n\nSystems developer, Gullwing Ferries, 2009 - 2012\n- Kept the harbour log\nTechnologies: Ledgerline, SQL" },
];

describe("usual layouts of a resume", () => {
  it.each(LAYOUTS)("$name", ({ paper, employer, role }) => {
    expect(anywhere(paper, GULLWING)).toBe(employer);
    expect(anywhere(paper, SYSTEMS)).toBe(role);
    // Whatever the layout, never at the job that did not use it.
    expect(anywhere(paper, MOORHEN)).toBe(false);
    expect(anywhere(paper, SENIOR)).toBe(false);
  });
});

describe("the bar: what the rule keeps, loses and gets wrong", () => {
  // The layouts above, with a second product at the second job.
  const layouts: TiePaper[] = LAYOUTS.map(({ name, paper }) => {
    const second = paper.includes("Mended the print queue");
    return { name, text: paper.replace("Mended the print queue", "Mended the print queue in Brinework"), used: { Ledgerline: "Gullwing Ferries", ...(second && { Brinework: "Moorhen Press" }) }, also: ["Moorhen Press"] };
  });
  const papers = [...TIE_PAPERS, ...layouts];

  /** Every product of a paper asked for at every employer of it, with any passage. */
  function count(told: boolean): { kept: string[]; lost: string[]; wrong: string[] } {
    const found = { kept: [] as string[], lost: [] as string[], wrong: [] as string[] };
    for (const { name, text, used, also = [] } of papers) {
      const lines = text.split("\n");
      const employers = [...new Set([...Object.values(used).filter((one) => one !== null), ...also])];
      for (const [product, where] of Object.entries(used)) {
        expect(text, name).toContain(product);
        for (const employer of employers) {
          expect(text.toLowerCase(), name).toContain(employer.toLowerCase());
          const ask = tie({ kind: "employer", name: employer }, product);
          const yes = lines.some((_, from) => lines.slice(from).some((__, more) => endsNamed(lines, from + 1, from + 1 + more, ask, told ? employers : [])));
          if (yes) (where === employer ? found.kept : found.wrong).push(`${name}: ${product} at ${employer}`);
          else if (where === employer) found.lost.push(`${name}: ${product}`);
        }
      }
    }
    return found;
  }

  /** The wrong yeses named in docs/ARCHITECTURE.md. */
  const KNOWN_WRONG: string[] = [
    "known: another place in small letters: Ledgerline at Gullwing Ferries",
    "known: columns joined without a gap: Ledgerline at Gullwing Ferries",
    "known: a firm below another job's years: Ledgerline at Moorhen Press",
    "known: a firm with nothing, above another: Ledgerline at Gullwing Ferries",
  ];
  /** The ties the rule may lose. */
  const MAY_LOSE: string[] = [
    "a town under each title's years: Ledgerline",
    "a title above the firm, four lines: Ledgerline",
    "a title above the firm, four lines: Brinework",
    "a web table, one cell on each line: Ledgerline",
    "a name in the middle that is no running line: Ledgerline",
    "a label under the last job only: Ledgerline",
  ];

  it("has at least forty papers, each with its own name", () => {
    expect(papers.length).toBeGreaterThanOrEqual(40);
    expect(new Set(papers.map((paper) => paper.name)).size).toBe(papers.length);
  });

  it("gives no product to a wrong employer but the four known, and loses only what is listed", () => {
    const { kept, lost, wrong } = count(false);
    expect(wrong.filter((one) => !KNOWN_WRONG.includes(one))).toEqual([]);
    expect(lost.filter((one) => !MAY_LOSE.includes(one))).toEqual([]);
    // A new row raises the first number. The other two only go down.
    expect(kept.length).toBeGreaterThanOrEqual(142);
    expect(lost.length).toBeLessThanOrEqual(6);
    expect(wrong.length).toBeLessThanOrEqual(4);
  });

  it("keeps as many when it is told every employer, and gets fewer wrong", () => {
    const [alone, told] = [count(false), count(true)];
    expect(told.kept).toEqual(alone.kept);
    expect(told.lost).toEqual(alone.lost);
    expect(alone.wrong).toEqual(expect.arrayContaining(told.wrong));
    expect(told.wrong.length).toBeLessThanOrEqual(3);
  });
});

describe("the parts of a long paper", () => {
  const heading = "Systems developer, Gullwing Ferries, 2009 - 2012";
  const carried = (text: string, max = 200) => partsOf(text, max, headingInto);

  it("gives what it gave when there is no heading to carry", () => {
    const text = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of a made-up kiln diary, with nothing in it but words.`).join("\n");
    expect(carried(text)).toEqual(partsOf(text, 200));
    expect(partsOf(`${heading}\n${fill(9).join("\n")}`, 200).filter((part) => part.startsWith(heading))).toHaveLength(1);
  });

  it("does not carry a heading that no longer reaches, or into a new one", () => {
    for (const next of ["Skills", "EARLIER WORK", "Senior developer, Moorhen Press, 2012 - 2016"]) {
      const text = `${heading}\n${fill(3).join("\n")}\n${next}\n${fill(6).join("\n")}`;
      const parts = carried(text, 220);
      const at = parts.findIndex((part) => part.includes(next));
      for (const part of parts.slice(at + 1)) expect(part.includes(heading), `${next}: ${part}`).toBe(false);
    }
    const cut = `${heading}\n${fill(3).join("\n")}\nSkills\nLedgerline`;
    const max = cut.indexOf("\nSkills");
    expect(partsOf(cut, max, headingInto)).toEqual(partsOf(cut, max));
  });

  it("carries a heading of three lines whole, and never a very long one", () => {
    const three = "Systems developer\nGullwing Ferries\n2009 - 2012";
    expect(carried(`${three}\n${fill(6).join("\n")}`)[1]!.startsWith(`${three}\n- Checked`)).toBe(true);
    const long = `Systems developer, ${"Gullwing ".repeat(60)}, 2009 - 2012`;
    const text = `${long}\n${fill(400).join("\n")}`;
    for (const part of partsOf(text, PART_CHARS, headingInto)) expect(part.length).toBeLessThanOrEqual(PART_CHARS + 301);
  });
});
