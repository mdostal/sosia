import { describe, expect, it } from "vitest";

import type { Span, SpanRow } from "../api/spans.ts";
import { sourcesSaid } from "../parts/head-words.ts";
import { stripLanes } from "../parts/row-holds.ts";
import { groupName, groupTechs, techRowKeys } from "../parts/tech-groups.ts";

const span = (over: Partial<Span> = {}): Span => ({
  skill: 1, from: "2014", to: "2018", end: "known", draw: "outline", work: 9, via: "sosia:fact/9", viaName: "Larkspur Maps", state: "yes",
  fromGigradar: false, conflict: false, edge: null, suggestion: null, sources: 1, paper: null, ...over,
});
const tech = (skill: number, name: string, ...spans: Span[]): SpanRow => ({ skill, name, spans: spans.map((s) => ({ ...s, skill })) });

describe("technologies of the same work and years", () => {
  it("are one group by name, however many sources each has", () => {
    const groups = groupTechs([tech(3, "Pressqueue", span({ sources: 4 })), tech(1, "Bindery", span()), tech(2, "Docklog", span())]);
    expect(groups.map((g) => g.rows.map((r) => r.name))).toEqual([["Bindery", "Docklog", "Pressqueue"]]);
    expect(groupName(groups[0]!)).toBe("Bindery, Docklog and 1 more");
  });

  it.each<[string, Partial<Span>]>([
    ["another year", { to: "2017" }],
    ["another job", { via: "sosia:fact/8" }],
    ["an answer that is still open", { state: "waits" }],
    ["years the sources differ on", { conflict: true }],
    ["the dates of a project", { draw: "filled" }],
    ["dates that are held", { datesHeld: true }],
  ])("stay apart for %s", (_, over) => {
    expect(groupTechs([tech(1, "Bindery", span()), tech(2, "Docklog", span(over))])).toHaveLength(2);
  });

  it("stay apart when one was used at a second job too", () => {
    expect(groupTechs([tech(1, "Bindery", span()), tech(2, "Docklog", span(), span({ via: "sosia:fact/8" }))])).toHaveLength(2);
  });

  it("find each technology's page under the one row, and none for one without years or without a page", () => {
    const keys = techRowKeys([tech(2, "Docklog", span()), tech(1, "Bindery", span()), tech(4, "Undated", span({ from: null })), tech(-7, "Inkmeter", span())]);
    expect([...keys]).toEqual([["sosia:fact/1", "skill:1"], ["sosia:fact/2", "skill:1"]]);
  });
});

describe("lanes of the thin line", () => {
  const now = Date.UTC(2026, 0, 1);
  const item = (link: string, validFrom: string, validTo: string | null, end?: "ongoing") => ({ link, name: link, validFrom, validTo, end }) as Parameters<typeof stripLanes>[0][number];

  it("keep work that follows on one line, and give work at the same time its own", () => {
    const { lane, lanes } = stripLanes([item("a", "2012-01", "2014-05"), item("b", "2014-06", null, "ongoing"), item("c", "2016-02", "2016-08")], now);
    expect(lanes).toBe(2);
    expect([lane.get("a"), lane.get("b"), lane.get("c")]).toEqual([0, 0, 1]);
  });

  it("have room for one even with nothing in them", () => expect(stripLanes([], now).lanes).toBe(1));
});

it("says how many sources name a thing, and never counts the owner's own word as one", () => {
  expect([sourcesSaid(1, "there", true), sourcesSaid(3, "there", true)]).toEqual(["1 source", "3 sources"]);
  expect(sourcesSaid(0, "none", true)).toBe("only your own word");
  expect(sourcesSaid(0, "none", false)).toBe("no source on file");
  // Unknown is not none.
  expect(sourcesSaid(0, undefined, true)).toBeNull();
});
