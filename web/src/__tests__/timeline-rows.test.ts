// Pure tests for employer row grouping, sorting, lane assignment, open-end geometry,
// summary counts, scale stability, and open-link row lookup — no DOM needed.
import { describe, expect, it } from "vitest";

import {
  BAR_MIN_PX,
  OPEN_END_PX,
  centerFocusForYears,
  employerRows,
  findRowForOpenLink,
  focusForScale,
  layoutRowBars,
  timelineSummary,
  undatedJumpLabel,
  visibleAxisLabels,
  type TimelineSpanInput,
} from "../parts/timeline-rows.ts";

const span = (id: number, name: string, extra: Partial<TimelineSpanInput> = {}): TimelineSpanInput => ({
  link: `sosia:fact/${id}`,
  kind: "role",
  name,
  validFrom: "2020-01",
  validTo: "2022-06",
  end: extra.validTo ? "known" : extra.end ?? "unknown",
  employers: [],
  ...extra,
});

describe("undatedJumpLabel", () => {
  it("counts each kind by its own name: a project is no job", () => {
    const of = (...kinds: string[]) => undatedJumpLabel(kinds.map((kind) => ({ kind })));
    expect(of("employer", "role", "project", "project", "project", "education", "certification")).toBe("2 jobs, 3 projects, 1 school and 1 certificate have no date");
    expect(of("project")).toBe("1 project has no date");
    expect(of("certification", "certification")).toBe("2 certificates have no date");
    expect(of("role", "talk")).toBe("1 job and 1 other thing have no date");
    expect(of()).toBeNull();
  });
});

describe("employerRows", () => {
  it("gives no row a key with a name in it: the key stands in the browser's history", () => {
    const of = (items: TimelineSpanInput[]) => employerRows(items).rows.map((row) => row.key);
    const role = (id: number, name: string) => span(id, name, { employers: ["Larkspur Maps"] });
    const keys = of([role(1, "Tester"), role(2, "Lead"), span(3, "Elder", { employers: ["Hollowbrook"] })]);
    expect(keys.sort()).toEqual(["named:sosia:fact/1", "named:sosia:fact/3"]);
    const two = [span(8, "Larkspur Maps", { kind: "employer" }), span(9, "Larkspur Maps", { kind: "employer" })];
    expect(JSON.stringify(of([...two, role(1, "Tester"), role(2, "Lead")]))).not.toMatch(/larkspur/i);
  });

  it("sorts still-going-on first, then newest start first, unknown start last", () => {
    const items: TimelineSpanInput[] = [
      span(1, "Software developer", { employers: ["Corrigan & Vale Print"], validFrom: "2009-03", validTo: "2012-08", end: "known" }),
      span(2, "Software developer", { employers: ["Larkspur Maps"], validFrom: "2012-09", validTo: "2018-02", end: "known" }),
      span(3, "Evening class teacher", { employers: ["Hollowbrook"], validFrom: "2021-01", validTo: null, end: "ongoing" }),
      span(4, "Board advisor", { employers: ["Elderberry Trust"], validFrom: null, validTo: null, end: "unknown" }),
    ];

    const result = employerRows(items);
    expect(result.rows.map((r) => r.name)).toEqual([
      "Hollowbrook",
      "Larkspur Maps",
      "Corrigan & Vale Print",
      "Elderberry Trust",
    ]);
    // Counts equal what is drawn: 3 dated employers (undated Elderberry Trust is not drawn).
    expect(result.employerCount).toBe(3);
  });

  it("orders multiple ongoing employers by newest start first", () => {
    const items: TimelineSpanInput[] = [
      span(1, "Frame builder", { employers: ["Bramblewick Cycles"], validFrom: "2018-03", validTo: null, end: "ongoing" }),
      span(2, "Evening class teacher", { employers: ["Hollowbrook College"], validFrom: "2021-01", validTo: null, end: "ongoing" }),
      span(3, "Software developer", { employers: ["Larkspur Maps"], validFrom: "2012-09", validTo: "2018-02", end: "known" }),
    ];

    const result = employerRows(items);
    expect(result.rows.map((r) => r.name)).toEqual([
      "Hollowbrook College",
      "Bramblewick Cycles",
      "Larkspur Maps",
    ]);
  });

  it("groups multiple roles and projects under one employer row and uses the employer link when present", () => {
    const items: TimelineSpanInput[] = [
      span(10, "Larkspur Maps", { kind: "employer", validFrom: null, validTo: null }),
      span(11, "Software developer", { employers: ["Larkspur Maps"], validFrom: "2012-09", validTo: "2014-05", end: "known" }),
      span(12, "Senior software developer", { employers: ["Larkspur Maps"], validFrom: "2014-06", validTo: "2018-02", end: "known" }),
      span(13, "Interim operations lead", { employers: ["Larkspur Maps"], validFrom: "2017-02", validTo: "2017-08", end: "known" }),
      span(14, "Print orders", { kind: "project", employers: ["Larkspur Maps"], validFrom: "2016-02", validTo: "2017-08", end: "known" }),
    ];

    const result = employerRows(items);
    expect(result.rows).toHaveLength(1);
    const row = result.rows[0]!;
    expect(row.name).toBe("Larkspur Maps");
    expect(row.openLink).toBe("sosia:fact/10");
    expect(row.roles.map((r) => r.name)).toEqual([
      "Interim operations lead",
      "Senior software developer",
      "Software developer",
    ]);
    expect(row.projects.map((p) => p.name)).toEqual(["Print orders"]);
    expect(row.allLinks).toEqual(expect.arrayContaining(["sosia:fact/10", "sosia:fact/11", "sosia:fact/12", "sosia:fact/13", "sosia:fact/14"]));
    expect(row.fromIso).toBe("2012-09");
    expect(row.toIso).toBe("2018-02");
  });

  it("merges freelance work into one row and never counts it as an employer", () => {
    const items: TimelineSpanInput[] = [
      span(1, "Software developer", { employers: ["Larkspur Maps"], validFrom: "2012-09", validTo: "2018-02", end: "known" }),
      span(2, "Web developer", { employers: ["Freelance"], validFrom: "2016-04", validTo: "2018-02", end: "known" }),
      span(3, "Print layout", { employers: ["freelance"], validFrom: "2019-01", validTo: "2019-08", end: "known" }),
    ];

    const result = employerRows(items);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]!.name).toBe("Freelance");
    expect(result.rows[0]!.free).toBe(true);
    expect(result.rows[0]!.roles).toHaveLength(2);
    expect(result.employerCount).toBe(1);
    expect(result.hasFreelance).toBe(true);
  });

  it("puts a two-employer role under the first, and excludes withdrawn items and repo-only links", () => {
    const items: TimelineSpanInput[] = [
      span(1, "Lead developer", { employers: ["Gullwing Ferries"], validFrom: "2014-01", validTo: "2017-06", end: "known" }),
      span(2, "Consultant", { employers: ["Pennywhistle Labs", "Ostler & Finch"], validFrom: "2015-01", validTo: "2016-01", end: "known" }),
      span(3, "Old role", { employers: ["Gone Co"], validFrom: "2010-01", validTo: "2011-01", end: "known", withdrawn: true }),
      span(4, "Tide table", { kind: "project", employers: [], validFrom: "2020-01", validTo: "2021-01", end: "known" }),
    ];

    const result = employerRows(items, { excludeLinks: new Set(["sosia:fact/4"]) });
    expect(result.rows.map((r) => [r.name, r.roles.map((x) => x.name)])).toEqual([
      ["Pennywhistle Labs", ["Consultant"]],
      ["Gullwing Ferries", ["Lead developer"]],
    ]);
    expect(result.undated).toEqual([]);
  });

  it("leaves out what the owner denied, and shows what is called held: what is hidden never comes here", () => {
    const items: TimelineSpanInput[] = [
      span(1, "Lead developer", { employers: ["Gullwing Ferries"], validFrom: "2014-01", validTo: "2017-06", end: "known", confirmed: true, evidence: 1 }),
      span(2, "Denied role", { employers: ["Denied Co"], validFrom: "2007-01", validTo: "2008-06", end: "known", answer: "denied by the owner", evidence: 1 }),
      span(5, "Said no to", { employers: ["Denied Co"], validFrom: "2007-01", validTo: "2008-06", end: "known", state: "denied", evidence: 1 }),
      span(3, "Gone role", { employers: ["Gone Co"], validFrom: "2004-01", validTo: "2006-06", end: "known", confirmed: false, state: "held", evidence: 0, held: 1 }),
      span(4, "Gone cert", { kind: "certification", validFrom: "2005", validTo: null, confirmed: false, state: "held", evidence: 0, held: 1 }),
    ];

    const result = employerRows(items);
    expect(result.rows.map((r) => r.name)).toEqual(["Gullwing Ferries", "Gone Co"]);
    expect(result.learned.map((x) => x.name)).toEqual(["Gone cert"]);
    expect(result.undated).toHaveLength(0);
    expect(result.employerCount).toBe(2);
  });

  it("keeps two distinct employers with the same name as two rows and never counts solo roles or undated rows as employers (blocker 4)", () => {
    const items: TimelineSpanInput[] = [
      span(10, "North Star", { kind: "employer", validFrom: null, validTo: null, confirmed: true, evidence: 1 }),
      span(20, "North Star", { kind: "employer", validFrom: null, validTo: null, confirmed: true, evidence: 1 }),
      span(11, "Deck hand", { employers: ["North Star"], employerLinks: ["sosia:fact/10"], validFrom: "2011-01", validTo: "2013-06", end: "known", confirmed: true, evidence: 1 }),
      span(21, "Harbour pilot", { employers: ["North Star"], employerLinks: ["sosia:fact/20"], validFrom: "2021-01", validTo: "2023-06", end: "known", confirmed: true, evidence: 1 }),
      span(30, "Independent Advisor", { employers: [], validFrom: "2015-06", validTo: "2016-06", end: "known", confirmed: true, evidence: 1 }),
      span(40, "Undated Role", { employers: ["Elderberry Trust"], validFrom: null, validTo: null, end: "unknown", confirmed: true, evidence: 1 }),
    ];

    const result = employerRows(items);
    const northStars = result.rows.filter((r) => r.name === "North Star");
    expect(northStars).toHaveLength(2);
    expect(northStars.map((r) => r.openLink).sort()).toEqual(["sosia:fact/10", "sosia:fact/20"]);
    expect(northStars.map((r) => [r.fromIso, r.toIso])).toEqual([
      ["2021-01", "2023-06"],
      ["2011-01", "2013-06"],
    ]);

    const solo = result.rows.find((r) => r.name === "Independent Advisor")!;
    expect(solo).toBeTruthy();
    expect(solo.countsAsEmployer).toBe(false);
    // Counts equal what is drawn: 2 dated North Star rows, excluding solo role and undated Elderberry Trust.
    expect(result.employerCount).toBe(2);
  });

  it("puts a role with the employer its id says, not the one its dates suggest", () => {
    const north = (id: number) => span(id, "North Star", { kind: "employer", validFrom: null, validTo: null, confirmed: true, evidence: 1 });
    const role = (id: number, name: string, from: string, to: string, of?: number) =>
      span(id, name, { employers: ["North Star"], ...(of ? { employerLinks: [`sosia:fact/${of}`] } : {}), validFrom: from, validTo: to, end: "known", confirmed: true, evidence: 1 });

    // The first North Star had two stays, the second one stay between them.
    const result = employerRows([north(10), north(20), role(11, "Deck hand", "2005-01", "2006-01", 10), role(12, "Mate", "2015-01", "2016-01", 10), role(21, "Pilot", "2009-01", "2010-01", 20)]);
    expect(result.rows.map((r) => [r.openLink, r.roles.map((x) => x.name)]).sort()).toEqual([
      ["sosia:fact/10", ["Mate", "Deck hand"]],
      ["sosia:fact/20", ["Pilot"]],
    ]);

    // Which one it was is unknown: it is not guessed, and the name is not counted a third time.
    const unknown = employerRows([north(10), north(20), role(11, "Deck hand", "2005-01", "2006-01", 10), role(21, "Pilot", "2009-01", "2010-01", 20), role(31, "Cook", "2012-01", "2013-01")]);
    const loose = unknown.rows.find((r) => r.roles.some((x) => x.name === "Cook"))!;
    expect(loose.employerFact).toBeNull();
    expect(loose.roles).toHaveLength(1);
    expect(unknown.employerCount).toBe(2);
  });

  it("says the employer's own years where it has them, as its page does", () => {
    const result = employerRows([
      span(1, "Gullwing Ferries", { kind: "employer", validFrom: "2010-01", validTo: "2019-12", end: "known", confirmed: true, evidence: 1 }),
      span(2, "Deck hand", { employers: ["Gullwing Ferries"], validFrom: "2012-01", validTo: "2013-06", end: "known", confirmed: true, evidence: 1 }),
    ]);
    expect([result.rows[0]!.fromIso, result.rows[0]!.toIso]).toEqual(["2010-01", "2019-12"]);
  });

  it("gives one employer's years the same way everywhere, and does not choose silently where a role lies outside them", () => {
    const years = (own: Partial<TimelineSpanInput>, role: Partial<TimelineSpanInput>) => {
      const row = employerRows([
        span(1, "Gullwing Ferries", { kind: "employer", validFrom: null, validTo: null, end: "unknown", confirmed: true, evidence: 1, ...own }),
        span(2, "Deck hand", { employers: ["Gullwing Ferries"], confirmed: true, evidence: 1, ...role }),
      ]).rows[0]!;
      return [row.fromIso, row.toIso, row.ongoing, row.differs];
    };
    expect(years({ validFrom: "2010", validTo: "2015" }, { validFrom: "2018-01", validTo: null, end: "ongoing" })).toEqual(["2010", "2015", false, true]);
    expect(years({ validTo: "2019-06" }, { validFrom: "2015-01", validTo: "2019-06", end: "known" })).toEqual(["2015-01", "2019-06", false, false]);
    expect(years({ validFrom: "2010" }, { validFrom: "2018-01", validTo: null, end: "ongoing" })).toEqual(["2010", "going", true, false]);
    expect(years({ validFrom: "2010", validTo: "2019" }, { validFrom: "2010-03", validTo: "2019-11", end: "known" })).toEqual(["2010", "2019", false, false]);
    expect(years({ validFrom: "2012-05", validTo: "2019" }, { validFrom: "2009-01", validTo: "2013-01", end: "known" })).toEqual(["2012-05", "2019", false, true]);
    expect(years({}, { validFrom: "2012-05", validTo: "2013-01", end: "known" })).toEqual(["2012-05", "2013-01", false, false]);
  });

  it("keeps two firms of one name apart when nothing says which a role was at", () => {
    const north = (id: number) => span(id, "North Star", { kind: "employer", validFrom: null, validTo: null, confirmed: true, evidence: 1 });
    const role = (id: number, name: string, from: string, to: string) => span(id, name, { employers: ["North Star"], validFrom: from, validTo: to, end: "known", confirmed: true, evidence: 1 });
    const result = employerRows([north(10), north(20), role(11, "Deck hand", "1998-02", "2000-01"), role(21, "Pilot", "2023-01", "2024-09")]);
    expect(result.rows.map((r) => r.roles.map((x) => x.name))).toEqual([["Pilot"], ["Deck hand"]]);
    expect(result.employerCount).toBe(2);
  });

  it("separates dated education and certifications into learned", () => {
    const items: TimelineSpanInput[] = [
      span(1, "First aid", { kind: "certification", validFrom: "2023-11", validTo: "2028-11", end: "known" }),
      span(2, "Metalwork diploma", { kind: "education", validFrom: "2008", validTo: null, end: "unknown" }),
    ];

    const result = employerRows(items);
    expect(result.rows).toHaveLength(0);
    expect(result.learned.map((l) => l.name)).toEqual(["First aid", "Metalwork diploma"]);
  });
});

describe("layoutRowBars", () => {
  const win = {
    start: Date.UTC(2009, 0, 1),
    end: Date.UTC(2027, 0, 1),
    needs: 1 as const,
  };
  const nowMs = Date.UTC(2026, 6, 1);

  it("places overlapping roles inside one employer row onto separate lanes", () => {
    const roles: TimelineSpanInput[] = [
      span(11, "Software developer", { employers: ["Larkspur Maps"], validFrom: "2012-09", validTo: "2014-05", end: "known" }),
      span(12, "Senior software developer", { employers: ["Larkspur Maps"], validFrom: "2014-06", validTo: "2018-02", end: "known" }),
      span(13, "Interim operations lead", { employers: ["Larkspur Maps"], validFrom: "2017-02", validTo: "2017-08", end: "known" }),
    ];

    const layout = layoutRowBars(roles, win, 900, nowMs);
    expect(layout.lanes).toBe(2);
    const byId = new Map(layout.bars.map((b) => [b.item.link, b]));
    expect(byId.get("sosia:fact/12")!.lane).not.toBe(byId.get("sosia:fact/13")!.lane);
    for (const bar of layout.bars) {
      expect(bar.width).toBeGreaterThanOrEqual(BAR_MIN_PX);
    }
  });

  it("stands the newest of a row's roles on the top lane, as drawn", () => {
    const roles: TimelineSpanInput[] = [
      span(11, "Software developer", { validFrom: "2012-09", validTo: "2014-05", end: "known" }),
      span(13, "Interim operations lead", { validFrom: "2017-02", validTo: "2017-08", end: "known" }),
      span(12, "Senior software developer", { validFrom: "2014-06", validTo: "2018-02", end: "known" }),
    ];
    const layout = layoutRowBars(roles, win, 900, nowMs);
    expect(layout.bars.map((b) => [b.item.name, b.lane])).toEqual([
      ["Interim operations lead", 0],
      ["Senior software developer", 1],
      ["Software developer", 0],
    ]);
  });

  it("draws an open-ended role as an exact 44 px start and never runs it to today", () => {
    const openRole = span(20, "Workshop manager", {
      employers: ["Thistledown Tools"],
      validFrom: "2012-05",
      validTo: null,
      end: "unknown",
    });

    const layout = layoutRowBars([openRole], win, 900, nowMs);
    expect(layout.bars).toHaveLength(1);
    const bar = layout.bars[0]!;
    expect(bar.isOpenEnd).toBe(true);
    expect(bar.isOngoing).toBe(false);
    expect(bar.bPx - bar.aPx).toBe(OPEN_END_PX);
    expect(bar.bPx).toBeLessThan(800);
  });

  it("runs an ongoing role to today with isOngoing=true", () => {
    const ongoingRole = span(21, "Evening class teacher", {
      employers: ["Hollowbrook"],
      validFrom: "2021-01",
      validTo: null,
      end: "ongoing",
    });

    const layout = layoutRowBars([ongoingRole], win, 900, nowMs);
    expect(layout.bars).toHaveLength(1);
    const bar = layout.bars[0]!;
    expect(bar.isOngoing).toBe(true);
    expect(bar.isOpenEnd).toBe(false);
    const todayPx = ((nowMs - win.start) / (win.end - win.start)) * 900;
    expect(Math.abs(bar.bPx - todayPx)).toBeLessThan(1.5);
  });

  it("flags an open-ended role that began before a zoomed window in offWindowOpen", () => {
    const openRole = span(20, "Workshop manager", {
      employers: ["Thistledown Tools"],
      validFrom: "2012-05",
      validTo: null,
      end: "unknown",
    });
    const zoomedWin = { start: Date.UTC(2017, 0, 1), end: Date.UTC(2018, 0, 1), needs: 2 as const };
    const layout = layoutRowBars([openRole], zoomedWin, 900, nowMs);
    expect(layout.bars).toHaveLength(0);
    expect(layout.offWindowOpen.map((o) => o.name)).toEqual(["Workshop manager"]);
  });
});

describe("findRowForOpenLink", () => {
  it("matches an employer link, a role link, and a project link like Print orders under Larkspur Maps", () => {
    const items: TimelineSpanInput[] = [
      span(10, "Larkspur Maps", { kind: "employer", validFrom: null, validTo: null }),
      span(11, "Software developer", { employers: ["Larkspur Maps"], validFrom: "2012-09", validTo: "2018-02", end: "known" }),
      span(14, "Print orders", { kind: "project", employers: ["Larkspur Maps"], validFrom: "2016-02", validTo: "2017-08", end: "known" }),
      span(30, "First aid", { kind: "certification", validFrom: "2023-11", validTo: "2028-11", end: "known" }),
    ];
    const result = employerRows(items);
    const larkspurKey = result.rows[0]!.key;

    expect(findRowForOpenLink(result, "sosia:fact/10")).toBe(larkspurKey);
    expect(findRowForOpenLink(result, "sosia:fact/11")).toBe(larkspurKey);
    expect(findRowForOpenLink(result, "sosia:fact/14")).toBe(larkspurKey);
    expect(findRowForOpenLink(result, "sosia:fact/30")).toBe("learned");
    expect(findRowForOpenLink(result, "sosia:fact/999")).toBeNull();
  });

  it("falls back to opened groups employers list when the link was not in initial rows", () => {
    const items: TimelineSpanInput[] = [
      span(10, "Larkspur Maps", { kind: "employer", validFrom: null, validTo: null }),
      span(11, "Software developer", { employers: ["Larkspur Maps"], validFrom: "2012-09", validTo: "2018-02", end: "known" }),
    ];
    const result = employerRows(items);
    const larkspurKey = result.rows[0]!.key;

    expect(
      findRowForOpenLink(result, "sosia:fact/99", [{ kind: "employers", lines: [{ link: "sosia:fact/10", name: "Larkspur Maps" }] }]),
    ).toBe(larkspurKey);
  });
});

describe("timelineSummary and scale focus stability", () => {
  it("counts employers excluding freelance, names ongoing roles, and gives the earliest year", () => {
    const result = employerRows([
      span(1, "Software developer", { employers: ["Corrigan & Vale Print"], validFrom: "2009-03", validTo: "2012-08", end: "known" }),
      span(2, "Web developer", { employers: ["Freelance"], validFrom: "2016-04", validTo: "2018-02", end: "known" }),
      span(3, "Lead builder", { employers: ["Hollowbrook"], validFrom: "2021-01", validTo: null, end: "ongoing" }),
    ]);
    expect(timelineSummary(result, { first: 2009, last: 2027 })).toBe(
      "2 employers with dates since 2009, and freelance. Still going: lead builder at Hollowbrook.",
    );
    expect(timelineSummary(employerRows([]), null)).toContain("Nothing on file has a date yet");
  });

  it("counts work that has no employer on file as what it is, and says what is still going", () => {
    const line = (items: TimelineSpanInput[]) => timelineSummary(employerRows(items), { first: 2009, last: 2027 });
    const builder = span(1, "Junior builder", { validFrom: "2009-03", validTo: "2012-08", end: "known" });
    const principal = span(2, "Principal builder", { validFrom: "2024-06", validTo: null, end: "ongoing" });
    const planner = span(3, "Route planner", { kind: "project", validFrom: "2014-01", validTo: "2015-10", end: "known" });
    expect(line([builder, principal])).toBe("2 jobs with dates since 2009, employers not on file. Still going: principal builder.");
    expect(line([principal])).toBe("One job with dates since 2024, employer not on file. Still going: principal builder.");
    expect(line([planner])).toBe("One project with dates since 2014, employer not on file.");
    expect(line([builder, planner])).toBe("2 pieces of work with dates since 2009, employers not on file.");
    // An employer that is held is not called missing, and nothing tells that it is there.
    expect(line([builder, { ...principal, presence: { employer: "not_shown" } }])).toBe("2 jobs with dates since 2009. Still going: principal builder.");
  });

  it("drops any axis label that collides with today or an adjacent label", () => {
    const periods = Array.from({ length: 19 }, (_, i) => ({
      label: String(2009 + i),
      start: Date.UTC(2009 + i, 0, 1),
      end: Date.UTC(2010 + i, 0, 1),
    }));
    const start = periods[0]!.start;
    const end = periods.at(-1)!.end;
    const todayMs = Date.UTC(2027, 0, 4);
    const shown = visibleAxisLabels(periods, start, end, 870, 48, todayMs);
    expect(shown.has(Date.UTC(2027, 0, 1))).toBe(false);
    expect(shown.has(Date.UTC(2009, 0, 1))).toBe(true);
    // Adjacent kept labels never overlap at any narrow width either.
    const narrow = visibleAxisLabels(periods, start, end, 360, 48, todayMs);
    const spanMs = end - start;
    const xs = periods.filter((p) => narrow.has(p.start)).map((p) => ((p.start - start) / spanMs) * 360);
    for (let i = 1; i < xs.length; i++) {
      expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(48);
    }
    const todayPx = ((todayMs - start) / spanMs) * 360;
    for (const x of xs) {
      expect(Math.abs(todayPx - x)).toBeGreaterThanOrEqual(48);
    }
  });

  it("keeps the middle year stable across Years, Months, Days and treats re-pressing the same scale as no-op", () => {
    const center = centerFocusForYears(2009, 2026);
    expect(new Date(center).getUTCFullYear()).toBe(2017);

    expect(focusForScale("years", "years", center)).toBeNull();
    const toMonths = focusForScale("years", "months", center);
    expect(toMonths).not.toBeNull();
    expect(new Date(toMonths!).getUTCFullYear()).toBe(2017);

    expect(focusForScale("months", "months", toMonths!)).toBeNull();
    const toDays = focusForScale("months", "days", toMonths!);
    expect(toDays).not.toBeNull();
    expect(new Date(toDays!).getUTCFullYear()).toBe(2017);

    expect(focusForScale("days", "days", toDays!)).toBeNull();
    const backYears = focusForScale("days", "years", toDays!);
    expect(new Date(backYears!).getUTCFullYear()).toBe(2017);
  });
});
