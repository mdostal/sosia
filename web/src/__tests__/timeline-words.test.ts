// The drawn timeline's rules, over generated careers (rt-80): what is said about a time is true and never
// runs backwards, and everything dated is placed.
import { describe, expect, it } from "vitest";

import { rowToPiece } from "../parts/YearsOfUse.tsx";
import { explainWords, timeSaid } from "../parts/explain-words.ts";
import { employerRows, parseEnd, parseWhen, timelineSummary, type TimelineSpanInput } from "../parts/timeline-rows.ts";

const NOW = Date.UTC(2027, 0, 1);
type Years = { from: string | null; to: string | null | "going" };
const OWN: Array<Years> = [
  { from: null, to: null },
  { from: "2010", to: "2015" },
  { from: "2010-03", to: "2015-06" },
  { from: "2012", to: "2012" },
  { from: "2010", to: null },
  { from: "2010-03", to: null },
  { from: null, to: "2015" },
  { from: null, to: "2015-06" },
  { from: "2010", to: "going" },
  { from: null, to: "2030" },
  { from: "2015", to: "2010" },
];
const ROLES: Record<string, Years[]> = {
  none: [],
  inside: [{ from: "2011", to: "2012" }],
  several: [{ from: "2011-01", to: "2012-06" }, { from: "2012-07", to: "2014-01" }],
  before: [{ from: "2006-01", to: "2008-06" }],
  after: [{ from: "2018-02", to: "going" }],
  later: [{ from: "2017", to: "2019" }],
  open: [{ from: "2012-05", to: null }],
  goingInside: [{ from: "2013", to: "going" }],
  around: [{ from: "2006", to: "2020-04" }, { from: "2012", to: "going" }],
  endOnly: [{ from: null, to: "2018" }],
};
const EMPLOYERS = ["none", "one", "two", "freelance"] as const;

const item = (id: number, kind: string, name: string, y: Years, employers: string[] = []): TimelineSpanInput => ({
  link: `sosia:fact/${id}`,
  kind,
  name,
  validFrom: y.from,
  validTo: y.to === "going" ? null : y.to,
  end: y.to === "going" ? "ongoing" : y.to ? "known" : "unknown",
  employers,
  confirmed: true,
  evidence: 1,
});

function career(own: Years, roles: Years[], employer: (typeof EMPLOYERS)[number]): TimelineSpanInput[] {
  const names = employer === "none" ? [] : employer === "one" ? ["Gullwing"] : employer === "two" ? ["Gullwing", "Tern"] : ["Freelance"];
  return [
    ...names.map((name, i) => item(10 + i, "employer", name, i === 0 ? own : { from: null, to: null })),
    ...roles.map((y, i) => item(20 + i, "role", `Role ${i}`, y, names)),
  ];
}

const CASES = OWN.flatMap((own) => Object.entries(ROLES).flatMap(([shape, roles]) => EMPLOYERS.map((employer) => ({ own, shape, roles, employer, label: `${JSON.stringify(own)} ${shape} ${employer}` }))));

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const datesIn = (words: string): string[] =>
  [...words.matchAll(/(?:(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) )?(\d{4})/g)].map((m) => (m[1] ? `${m[2]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}` : m[2]!));
/** "A to B" must begin before it ends. */
function forwards(words: string): boolean {
  const range = /((?:[A-Z][a-z]{2} )?\d{4}) to ((?:[A-Z][a-z]{2} )?\d{4})/.exec(words);
  if (!range) return true;
  const [a, b] = datesIn(`${range[1]} ${range[2]}`) as [string, string];
  return parseWhen(a)!.t < parseEnd(b)!;
}
const ownEnded = (own: Years) => own.to !== null && own.to !== "going" && parseEnd(own.to)! <= NOW;

describe("one wording of time, over generated careers", () => {
  it(`is true to what is on file and never runs backwards, in ${CASES.length} careers`, () => {
    const wrong: string[] = [];
    for (const { own, roles, employer, label } of CASES) {
      const input = career(own, roles, employer);
      const result = employerRows(input, { now: NOW });
      const onFile = new Set(input.flatMap((x) => [x.validFrom, x.validTo]).filter(Boolean));
      const fail = (what: string) => wrong.push(`${label}: ${what}`);
      const ownCounts = employer === "one" || employer === "two";
      const someGoing = roles.some((r) => r.to === "going");

      for (const row of result.rows) {
        const words = timeSaid({ kind: "job", name: row.name, from: row.fromIso, to: row.toIso });
        if (!forwards(words)) fail(`backwards "${words}"`);
        for (const date of datesIn(words)) if (!onFile.has(date)) fail(`"${words}" says ${date}, which nothing says`);
        const ofEmployer = ownCounts && row.employerFact?.link === "sosia:fact/10";
        if (ofEmployer && own.from && !datesIn(words).includes(own.from)) fail(`"${words}" leaves out its own start`);
        if (ofEmployer && own.to && own.to !== "going" && !datesIn(words).includes(own.to)) fail(`"${words}" leaves out its own end`);
        if (ofEmployer && ownEnded(own) && /^Since|still going/i.test(words) && !/sources differ/.test(words)) fail(`"${words}" after its own end`);
      }

      const summary = timelineSummary(result, { first: 2006, last: 2027 });
      const stillGoing = /Still going: ([^.]*)\./.exec(summary)?.[1] ?? "";
      roles.forEach((role, i) => {
        const link = `sosia:fact/${20 + i}`;
        const words = timeSaid({ kind: "role", name: `Role ${i}`, from: role.from, to: role.to, endDisputed: result.disputedEnds.has(link) });
        const disputed = role.to === "going" && ownCounts && ownEnded(own);
        if (!forwards(words)) fail(`role backwards "${words}"`);
        if (disputed && (/^Since/.test(words) || !/sources differ/i.test(words))) fail(`role "${words}" though its employer ended`);
        if (disputed && stillGoing.includes(`role ${i}`)) fail(`summary says still going: ${summary}`);
        if (disputed && role.from && !new RegExp(`Sources differ on whether role ${i}`).test(summary)) fail(`summary does not say sources differ: ${summary}`);
        if (role.to !== "going" && stillGoing.includes(`role ${i}`)) fail(`summary says an ended role is going: ${summary}`);

        // Everything dated is placed, and nothing without a start is.
        if (role.from && !result.placed.has(link)) fail(`dated role ${i} is not placed`);
        if (!role.from && result.placed.has(link)) fail(`role ${i} has no start and is placed`);
      });
      for (const x of input.filter((f) => f.kind === "employer" && f.validFrom)) if (!result.placed.has(x.link)) fail(`dated employer ${x.name} is not placed`);
      if (!someGoing && stillGoing) fail(`nothing is going: ${summary}`);
    }
    expect(wrong.slice(0, 12), `${wrong.length} wrong`).toEqual([]);
  });

  it("never says a thing is at itself", () => {
    for (const kind of ["role", "project", "school"] as const) {
      const words = explainWords({ kind, name: "Norole Mill", who: "Norole Mill", job: "Norole Mill", from: "2003", to: "2005", at: "2003", state: "yes", sources: 1 });
      expect(`${words.when} ${words.spoken.name}`).not.toContain("at Norole Mill");
      expect(`${words.when}`).not.toMatch(/not on file|freelance/);
    }
  });

  it("names the side that is missing", () => {
    expect(timeSaid({ kind: "job", name: "x", from: null, to: "2015" })).toBe("Until 2015, start not on file");
    expect(timeSaid({ kind: "job", name: "x", from: "2010", to: null })).toBe("From 2010, end not on file");
    expect(timeSaid({ kind: "job", name: "x", from: null, to: null })).toBe("Years not on file");
    expect(timeSaid({ kind: "job", name: "x", from: "2015", to: "2010" })).toBe("Start 2015, end 2010");
  });

  it("says nothing of a side that is held: neither that it is there nor that it is not on file", () => {
    expect(timeSaid({ kind: "role", name: "x", from: "2010-05", to: null, toUnsaid: true })).toBe("From May 2010");
    expect(timeSaid({ kind: "role", name: "x", from: null, to: "2015", fromUnsaid: true })).toBe("Until 2015");
    expect(timeSaid({ kind: "role", name: "x", from: null, to: "going", fromUnsaid: true })).toBe("Still going");
    expect(timeSaid({ kind: "role", name: "x", from: null, to: null, fromUnsaid: true, toUnsaid: true })).toBe("");
    // What is there is said, whatever else is held.
    expect(timeSaid({ kind: "role", name: "x", from: "2010", to: "2015", toUnsaid: true })).toBe("2010 to 2015");
  });
});

it("says nothing of a year that is on file and not shown, and never that it is not on file", () => {
  const span = { skill: 1, from: null, to: null, end: "unknown", draw: "none", work: 2, via: "sosia:fact/2", viaName: "Quill Kilns", state: "yes", fromGigradar: false, conflict: false, edge: 3, suggestion: null, sources: 1, paper: null } as const;
  const said = (...spans: object[]) => JSON.stringify(explainWords(rowToPiece({ skill: 1, name: "Glazing", spans: spans as never })));
  expect(said(span)).toContain("years not on file");
  expect(said({ ...span, datesHeld: true })).not.toContain("not on file");
  const start = { ...span, from: "2011", draw: "filled" };
  expect(said(start, start, { ...start, from: "2014" })).not.toBe("");
  expect(said({ ...start, datesHeld: true })).not.toContain("not on file");
});
