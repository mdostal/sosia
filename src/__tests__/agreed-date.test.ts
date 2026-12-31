// The date rule on its own: what every source shares, and nothing a source disputes.
import { describe, expect, it } from "vitest";

import { agreedDate } from "../agreed-date.ts";

const says = (...dates: Array<string | null>) => dates.map((at, i) => ({ identity: `paper ${i}`, at }));

describe("agreedDate", () => {
  it.each([
    ["the same month", says("2019-03", "2019-03"), 2, "2019-03", false],
    ["March and May share the year", says("2019-03", "2019-05"), 2, "2019", false],
    ["a month and its year", says("2019-03", "2019"), 2, "2019", false],
    ["two days of one month", says("2019-03-01", "2019-03-31"), 2, "2019-03", false],
    ["two years stay open", says("2018", "2019"), 2, null, true],
    ["December and January stay open", says("2018-12", "2019-01"), 2, null, true],
    ["one of three disputes the year", says("2019", "2019", "2020"), 2, null, true],
    ["a source without a date disputes nothing", says("2019", "2019", null), 2, "2019", false],
    ["one source is not enough", says("2019", null), 2, null, false],
    ["one source is enough when one is asked for", says("2019-03", null), 1, "2019-03", false],
    ["nobody gives a date", says(null, null), 1, null, false],
  ] as const)("%s", (_name, given, need, at, open) => {
    expect(agreedDate(given, need)).toEqual({ at, open });
  });
  it("counts one source once, however often it says it", () => {
    expect(agreedDate([{ identity: "a", at: "2019" }, { identity: "a", at: "2019" }], 2)).toEqual({ at: null, open: false });
  });
});
