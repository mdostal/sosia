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

describe("employerRows", () => {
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
    expect(result.employerCount).toBe(4);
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

  it("excludes withdrawn items, two-employer roles, and excluded repo-only links from drawn rows", () => {
    const items: TimelineSpanInput[] = [
      span(1, "Lead developer", { employers: ["Gullwing Ferries"], validFrom: "2014-01", validTo: "2017-06", end: "known" }),
      span(2, "Consultant", { employers: ["Pennywhistle Labs", "Ostler & Finch"], validFrom: "2015-01", validTo: "2016-01", end: "known" }),
      span(3, "Old role", { employers: ["Gone Co"], validFrom: "2010-01", validTo: "2011-01", end: "known", withdrawn: true }),
      span(4, "Tide table", { kind: "project", employers: [], validFrom: "2020-01", validTo: "2021-01", end: "known" }),
    ];

    const result = employerRows(items, { excludeLinks: new Set(["sosia:fact/4"]) });
    expect(result.rows.map((r) => r.name)).toEqual(["Gullwing Ferries"]);
    expect(result.undated.map((u) => u.name)).toEqual(["Consultant"]);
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
  it("counts employers excluding freelance alongside the year range", () => {
    const result = employerRows([
      span(1, "Software developer", { employers: ["Corrigan & Vale Print"], validFrom: "2009-03", validTo: "2012-08", end: "known" }),
      span(2, "Web developer", { employers: ["Freelance"], validFrom: "2016-04", validTo: "2018-02", end: "known" }),
    ]);
    expect(timelineSummary(result, { first: 2009, last: 2018 })).toBe("1 employer and freelance work with dates, 2009 to 2018.");
    expect(timelineSummary(employerRows([]), null)).toContain("Nothing on file has a date yet");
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
