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
    ["R&D engineer", "R and D engineer"],
    ["Assistant to the director", "Director's assistant"],
    ["CTO", "Chief Technology Officer"],
    ["C.T.O.", "CTO"],
    ["Dev Ops engineer", "DevOps engineer"],
    ["CEO", "Chief Executive Officer"],
    ["CFO", "Chief Financial Officer"],
    ["VP", "Vice President"],
    ["VP Sales", "Vice president of sales"],
    ["SRE", "Site Reliability Engineer"],
    ["DBA", "Database Administrator"],
  ])("%s and %s are the same words, even in one paper", (a, b) => {
    expect(byWords(a, b)).toBe("one_name");
    expect(inOnePaper(a, b)).toBe("one_name");
  });

  it.each([
    // one says less
    ["Sr. Developer", "Senior software developer"],
    ["Developer", "Senior developer"],
    ["Developer", "Junior developer"],
    ["Manager", "Workshop manager"],
    ["Lead", "Team lead"],
    ["Intern", "Design intern"],
    ["Teacher", "Evening class teacher"],
    ["Developer", "Developer II"],
    ["Engineer", "Software engineer"],
    ["Co-founder and CTO", "Chief technology officer"],
    // a rank said by one side only
    ["Senior Software Engineer", "Software Engineer"],
    ["Head chef", "Chef"],
    // the few synonyms
    ["Software developer", "Software engineer"],
    ["Programmer", "Software engineer"],
    ["Senior developer", "Senior software engineer"],
    ["Embedded software developer", "Embedded software engineer"],
  ])("%s and %s are two wordings of one job", (a, b) => {
    expect(byWords(a, b)).toBe("one_name");
    expect(inOnePaper(a, b)).toBe("promotion");
  });

  it.each([
    ["Workshop manager", "Evening class teacher"],
    // the review of pull request 218: a shared word is not one job
    ["VP of Sales", "VP of Engineering"],
    ["Vice President of Sales", "Vice President of Engineering"],
    ["SVP of Finance", "SVP of Engineering"],
    ["Contract Developer", "Contract Cleaner"],
    ["Team Lead", "Team Assistant"],
    ["Team Lead", "Team Member"],
    ["HR Specialist", "SEO Specialist"],
    ["Tax Consultant", "IT Consultant"],
    ["Event Coordinator", "Logistics Coordinator"],
    ["Database Administrator", "Office Administrator"],
    ["Project Supervisor", "Warehouse Supervisor"],
    ["Sales Representative", "Customer Service Representative"],
    ["Managing Director", "Managing Editor"],
    ["General Manager", "General Counsel"],
    ["Co-founder", "Co-host"],
    ["Software Engineer", "Mechanical Engineer"],
    ["Frontend Developer", "Backend Developer"],
    ["Business Developer", "Software Developer"],
    ["Financial Analyst", "Security Analyst"],
    ["Graphic Designer", "Interior Designer"],
    ["Software Developer", "Software Sales"],
    ["Office Manager", "Office Cleaner"],
    ["Bank Manager", "Bank Teller"],
    ["Data Engineer", "Data Entry Clerk"],
    ["Engineer VI", "Teacher VI"],
    ["Engineer I", "Teacher I"],
    ["A/B Testing Manager", "B/C Testing Manager"],
    ["R&D Engineer", "R&D Manager"],
    ["Chef de cuisine", "Chef de projet"],
    ["Directeur commercial", "Directeur technique"],
    // the review: two different ranks
    ["Junior Developer", "Senior Developer"],
    ["Marketing Director", "Marketing Intern"],
    ["Head of Engineering", "Engineering Intern"],
    ["Sales Director", "Sales Intern"],
    ["Chief Engineer", "Trainee Engineer"],
    ["Lead Architect", "Intern Architect"],
    ["Junior engineer", "Engineer lead"],
    ["Senior developer", "Lead software developer"],
    // the review: a rank that makes it another job
    ["CEO", "Assistant to the CEO"],
    ["Director", "Executive Assistant to the Director"],
    ["Manager", "Assistant Manager"],
    ["Director", "Deputy Director"],
    ["President", "Vice President"],
    ["Electrician", "Apprentice electrician"],
    ["Assistant director", "Assistant to the director"],
    ["Sales assistant", "Assistant sales manager"],
    // the review: more than one meaning, or not in the small table
    ["PM", "Product Manager"],
    ["PM", "Project Manager"],
    ["Product Manager", "Project Manager"],
    ["HR Manager", "Human Resources Manager"],
    ["Tech Lead", "Technical Lead"],
    ["Ops Manager", "Operations Manager"],
    ["Sysadmin", "Systems Administrator"],
    // a rank that is the job itself is not left out
    ["Head of sales", "Sales representative"],
    ["Head of sales", "Head of engineering"],
    ["Engineering lead", "Engineering manager"],
    ["Lead, engineering", "Engineering manager"],
    ["Tech lead", "Tech writer"],
    // the synonyms stay narrow
    ["Mechanical engineer", "Developer"],
    ["Mechanical engineer", "Mechanical developer"],
    ["CNC programmer", "Software developer"],
    // only rank words
    ["Senior", "Lead"],
    ["Senior", "Developer"],
    ["Principal", "Chief of staff"],
    // another language: asked, the safer side
    ["Gärtnerin", "Gardener"],
    ["庭師", "教師"],
  ])("%s and %s: one job or two?", (a, b) => {
    expect(byWords(a, b)).toBe("one_or_two");
    expect(inOnePaper(a, b)).toBe("promotion");
  });

  // Forty lifelike pairs, for how often the owner is asked.
  it.each([
    ["Software Engineer II", "Software Engineer"],
    ["Full Stack Developer", "Full-stack Engineer"],
    ["Web Developer", "Front-end Web Developer"],
    ["Senior Software Engineer", "Sr. Software Developer"],
    ["Engineering Manager", "Software Engineering Manager"],
    ["QA Engineer", "Quality Assurance Engineer"],
    ["UX Designer", "User Experience Designer"],
    ["UX/UI Designer", "UI/UX Designer"],
    ["Data Analyst", "Senior Data Analyst"],
    ["Business Analyst", "IT Business Analyst"],
    ["Project Manager", "IT Project Manager"],
    ["Barista", "Barista and Shift Lead"],
    ["Independent Consultant", "Consultant"],
    ["Teacher", "Maths Teacher"],
    ["Research Assistant", "Graduate Research Assistant"],
    ["Software Engineering Intern", "Software Developer Intern"],
    ["Intern", "Marketing Intern"],
    ["DevOps Engineer", "Dev Ops Engineer"],
    // the same rules, further
    ["Web programmer", "Web engineer"],
    ["Frontend developer", "Front-end engineer"],
    ["Back end developer", "Backend programmer"],
    ["Mobile developer", "Mobile engineer"],
    ["Software development intern", "Software engineering intern"],
  ])("does not ask about %s and %s", (a, b) => {
    expect(byWords(a, b)).toBe("one_name");
  });

  it.each([
    // one job, and asked all the same: a needless question is better than a hidden contradiction
    ["Web Developer", "Software Developer"],
    ["Lead Developer", "Development Lead"],
    ["Tech Lead", "Lead Software Engineer"],
    ["Head of Engineering", "Engineering Director"],
    ["QA Tester", "Software Tester"],
    ["Customer Support Agent", "Customer Service Representative"],
    ["Shop Assistant", "Sales Assistant"],
    ["Store Manager", "Shop Manager"],
    ["Freelance Designer", "Graphic Designer"],
    ["Teaching Assistant", "TA"],
    ["CTO", "Chief Technical Officer"],
    ["Systems Administrator", "System Administrator"],
    ["Solutions Architect", "Solution Architect"],
    ["Founder", "Co-Founder & CEO"],
    // two jobs
    ["Waiter", "Kitchen Porter"],
    ["Data Engineer", "Data Analyst"],
    ["Account Manager", "Account Executive"],
    ["Nurse", "Student Nurse"],
    ["Product Owner", "Scrum Master"],
    ["Editor", "Assistant Editor"],
    ["Warehouse Lead", "Warehouse Clerk"],
    ["Sales Engineer", "Software Engineer"],
    // the synonyms and plurals stay narrow
    ["Developer", "Engineer"],
    ["Civil engineer", "Civil developer"],
    ["Web developer", "Mobile developer"],
    ["Software engineering manager", "Software developer"],
  ])("asks about %s and %s", (a, b) => {
    expect(byWords(a, b)).toBe("one_or_two");
  });

  it.each([
    ["Software engineers", "Software engineer"],
    ["Sales coaches", "Sales coach"],
    ["Medical secretaries", "Medical secretary"],
    ["Director, sales", "Sales director"],
    ["Co-founder", "Cofounder"],
    ["QA lead", "Quality assurance lead"],
    ["UX designer", "User experience designer"],
  ])("%s and %s are one spelling, even in one paper", (a, b) => {
    expect(inOnePaper(a, b)).toBe("one_name");
  });

  // The second review of pull request 218: what one title has and the other lacks is never dropped.
  it.each([
    // each has a rank, a level or a kind the other lacks
    ["Senior Software Engineer", "Entry-Level Software Engineer"],
    ["Senior Software Engineer", "Software Engineer I"],
    ["Junior Developer", "Developer III"],
    ["Principal Engineer", "Associate Engineer"],
    ["Senior Director", "Associate Director"],
    ["Senior Consultant", "Associate Consultant"],
    ["Lead Developer", "Graduate Developer"],
    ["Senior Analyst", "Summer Analyst"],
    ["Senior Associate", "Summer Associate"],
    ["Junior Director", "Managing Director"],
    ["Junior Director", "Executive Director"],
    ["Junior Manager", "General Manager"],
    ["Junior Partner", "Managing Partner"],
    ["Senior Vice President", "Executive Vice President"],
    ["Head Chef", "Sous Chef"],
    ["Head Chef", "Pastry Chef"],
    ["Head Teacher", "Substitute Teacher"],
    ["Chief Editor", "Copy Editor"],
    ["Lead Actor", "Supporting Actor"],
    ["Lead Singer", "Backup Singer"],
    ["Head Nurse", "Volunteer Nurse"],
    ["Engineer II", "Engineer III"],
    // a plural is folded only at the end, and not in what somebody is the head of
    ["Securities Analyst", "Security Analyst"],
    ["Securities Officer", "Security Officer"],
    ["Head of Securities", "Head of Security"],
    ["Rails Engineer", "Rail Engineer"],
    ["Windows Installer", "Window Installer"],
    ["Windows Technician", "Window Technician"],
    ["Equities Director", "Equity Director"],
    ["Accounts Manager", "Account Manager"],
    ["Customs Inspector", "Custom Inspector"],
    ["News Editor", "New Editor"],
    ["Canvas Administrator", "Canva Administrator"],
    ["Pilot", "Co-Pilot"],
    // needless, and the price of keeping every rank
    ["Senior developer", "Software developer"],
    ["Staff engineer", "Software engineer"],
    ["Programmer", "Senior developer"],
    ["Senior front-end developer", "Frontend dev"],
    ["Marketing", "Marketing interns"],
  ])("keeps %s and %s apart", (a, b) => {
    expect(byWords(a, b)).toBe("one_or_two");
    expect(inOnePaper(a, b)).toBe("promotion");
  });

  it("counts single letters", () => {
    expect(inOnePaper("A/B Testing Manager", "B Testing Manager")).toBe("promotion");
    // from two sources the second only says less
    expect(byWords("A/B Testing Manager", "B Testing Manager")).toBe("one_name");
  });

  it("never takes years that do not touch for one name", () => {
    const cv = { source: "paper-1" }, page = { source: "paper-2" };
    // an end in one source before a start in the other
    expect(both({ ...cv, title: "Developer", to: "2012" }, { ...page, title: "Senior developer", from: "2015" })).toBe("one_or_two");
    expect(both({ ...cv, title: "Developer", to: "2012" }, { ...page, title: "Team lead", from: "2015" })).toBe("one_or_two");
    expect(both({ ...cv, title: "Developer", to: "2012" }, { ...page, title: "Developer", from: "2015" })).toBe("one_or_two");
    expect(both({ ...cv, title: "Developer", to: "2012" }, { ...cv, title: "Developer", from: "2015" })).toBe("one_or_two");
    expect(both({ ...cv, title: "Developer", from: "2010", to: "2012" }, { ...page, title: "Developer", from: "2015", to: "2016" })).toBe("one_or_two");
    // years that touch
    expect(both({ ...cv, title: "Developer", to: "2015-03" }, { ...page, title: "Senior developer", from: "2015-09" })).toBe("one_name");
    // dates the wrong way round do not say which years are meant
    const reversed = { title: "Developer", from: "2016", to: "2012" };
    expect(both({ ...cv, ...reversed }, { ...page, ...reversed })).toBe("one_name");
  });

  it("is quick with very long titles", () => {
    const long = (word: string) => Array.from({ length: 5000 }, (_, i) => `${word}${i}`).join(" ");
    const a = long("cook"), b = long("clerk");
    // The best of a few runs: a busy machine must not fail it.
    const took = Array.from({ length: 5 }, () => {
      const start = performance.now();
      expect(titleRelation({ title: a, source: "1" }, { title: b, source: "2" })).toBe("one_or_two");
      return performance.now() - start;
    });
    expect(Math.min(...took)).toBeLessThan(50);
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

  it("keeps one title one name while its years can touch", () => {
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
