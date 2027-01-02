// The measure the time limits use (at-rest.ts): it takes the other programs out, and nothing else.
import { describe, expect, it } from "vitest";

import { atRest, slower, task, took } from "./at-rest.ts";

describe.each(["clock", "processor"] as const)("a time at rest, by the %s", (by) => {
  const times = (n: number) => atRest(by, () => took(by, () => { for (let at = 0; at < n; at += 1) task(); }));

  it("is never more than what was measured, and at most four times less", () => {
    const now = slower(by);
    expect(now).toBeGreaterThanOrEqual(1);
    expect(now).toBeLessThanOrEqual(4);
  });

  it("still tells work that is three times as much", () => {
    task();
    const middle = (n: number) => [times(n), times(n), times(n)].sort((a, b) => a - b)[1]!;
    expect(middle(60) / middle(20)).toBeGreaterThan(1.8);
  });
});
