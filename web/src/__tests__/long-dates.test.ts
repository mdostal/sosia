import { expect, it } from "vitest";

import { formatLongDate, writeOutDates } from "../parts/dates.ts";

it("writes a date out as far as it is on file, and never guesses the rest", () => {
  expect(formatLongDate("2026-12-31T23:30:00Z")).toBe("31 December 2026");
  expect(formatLongDate("2027-01-03")).toBe("3 January 2027");
  expect(formatLongDate("2019-03")).toBe("March 2019");
  expect(formatLongDate("2019")).toBe("2019");
  expect(formatLongDate("2019-00")).toBe("2019-00");
  expect(formatLongDate("some time")).toBe("some time");
});

it("writes out the dates inside a span", () => {
  expect(writeOutDates("2019-03 to 2021-06-01")).toBe("March 2019 to 1 June 2021");
  expect(writeOutDates("2012 to 2018")).toBe("2012 to 2018");
  expect(writeOutDates("from 2019-03")).toBe("from March 2019");
  expect(writeOutDates("2019-03 to going")).toBe("March 2019, still going");
});
