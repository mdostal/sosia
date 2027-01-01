// Made-up pieces for the test page of the marks and the box: the cases of the drawing
// (.pHive/design/career-marks/source/marks.html).
import type { Piece } from "../../src/parts/explain-words.ts";

export const ORDER: Piece = { kind: "technology", name: "Orderbase", job: "Corrigan & Vale Print", from: "2009-03", to: "2012-08", state: "auto", sources: 2 };
const ORDER_2: Piece = { kind: "technology", name: "Orderbase", project: "Print orders", job: "Larkspur Maps", from: "2016-02", to: "2017-08", state: "waiting", sources: 1 };
const PERL: Piece = { kind: "technology", name: "Perl", project: "Print queue", job: "Corrigan & Vale Print", from: "2010", to: "2012-07", differ: { what: "from", values: [{ value: "2010", sources: 1 }, { value: "2011", sources: 1 }] } };
const SQL: Piece = { kind: "technology", name: "SQL", job: "Larkspur Maps", from: "2012-09", to: "2018-02", state: "auto", sources: 2, held: 1 };
const PRESS: Piece = { kind: "technology", name: "Press tools", job: "Larkspur Maps", from: "2012-09", to: "2018-02", differ: { what: "use", yes: 2, no: 1 } };

export const BOXES: Array<[string, Piece, boolean?]> = [
  ["A role, with your yes", { kind: "role", name: "Senior software developer", who: "Larkspur Maps", from: "2014-06", to: "2018-02", state: "yes", sources: 4 }],
  ["A project, taken in automatically", { kind: "project", name: "Print orders", job: "Larkspur Maps", forWhom: "Tansy & Rook", from: "2016-02", to: "2017-08", state: "auto", sources: 2 }],
  ["A client", { kind: "client", name: "Hobnail Bakery", from: "2017-06", to: "2018-02", state: "auto", sources: 2 }],
  ["A technology: the years of its job", ORDER],
  ["A technology: the dates of its project", ORDER_2],
  ["A technology in a job without dates", { kind: "technology", name: "Route planner kit", job: "Copperbeech Allotments", state: "one", sources: 1 }],
  ["A certificate that ran out", { kind: "certificate", name: "Brazing level 2", who: "Guild of Small Forges", at: "2019-03", past: "2024-03", state: "yes", sources: 2 }],
  ["Only the year is on file", { kind: "certificate", name: "Wheel truing", who: "Saddler’s Lane Bike Kitchen", at: "2017", state: "waiting", sources: 1 }],
  ["A moment in a talk", { kind: "talk", name: "Brazing", at: "2019-02", nth: 2, of: 5 }],
  ["Sources disagree about a year", PERL],
  ["Sources disagree about yes or no", PRESS],
  ["You said no", { kind: "technology", name: "Press tools", job: "Bramblewick Cycles", from: "2018-03", to: "going", state: "youno", sources: 1 }],
  ["A held source beside it", SQL],
  ["A held piece", { kind: "project", name: "Hidden Lantern", from: "2013-01", state: "held" }],
  ["A whole skill", { kind: "skill", name: "Orderbase", uses: [ORDER, ORDER_2] }],
  ["A whole skill, in many jobs", { kind: "skill", name: "Spreadsheets", talks: 2, uses: [ORDER, { job: "Larkspur Maps", from: "2013-01", to: "2014-02", state: "yes" }, { job: "Bramblewick Cycles", from: "2018-03", to: "going", state: "yes" }, { job: "Copperbeech Allotments", state: "waiting" }] }],
  ["A job", { kind: "job", name: "Larkspur Maps", from: "2012-09", to: "2018-02", roles: 3, projects: 2, lines: [{ state: "yes" }, { state: "yes" }, { state: "yes" }, { state: "auto" }, { state: "one" }] }],
  ["While its page is open", { kind: "technology", name: "TypeScript", job: "Larkspur Maps", from: "2014-06", to: "2018-02", state: "auto", sources: 3, talks: 13 }, true],
];

/** The bars of the small chart, by row. */
export const CHART: Array<{ row: string; bars: Array<{ id: string; piece: Piece; job?: string }> }> = [
  { row: "Corrigan & Vale Print", bars: [{ id: "developer", piece: { kind: "role", name: "Software developer", who: "Corrigan & Vale Print", from: "2009-03", to: "2012-08", state: "yes", sources: 3 } }] },
  { row: "Larkspur Maps", bars: [{ id: "senior", piece: { kind: "role", name: "Senior software developer", who: "Larkspur Maps", from: "2012-09", to: "2018-02", state: "auto", sources: 2 } }] },
  { row: "Orderbase", bars: [{ id: "orderbase", piece: ORDER, job: "developer" }, { id: "orderbase-2", piece: ORDER_2 }] },
  { row: "Perl", bars: [{ id: "perl", piece: PERL }] },
  { row: "SQL", bars: [{ id: "sql", piece: SQL, job: "senior" }] },
  { row: "Route planner kit", bars: [{ id: "route", piece: { kind: "technology", name: "Route planner kit", job: "Corrigan & Vale Print", from: "2009-03", to: "2012-08", state: "waiting", sources: 1 }, job: "developer" }] },
];

const LONG = "The Amalgamated Society of Lantern Makers, Bell Founders and Clock Repairers of Larkspur Vale";
/** At each edge and in the corners of the window (edges.html). */
export const EDGES: Array<{ id: string; piece: Piece }> = [
  { id: "top-left", piece: { kind: "role", name: "Software developer", who: "Corrigan & Vale Print", from: "2009-03", to: "2012-08", state: "yes", sources: 3 } },
  { id: "top", piece: ORDER },
  { id: "top-right", piece: { kind: "certificate", name: "First aid", who: "Red Lantern Training", at: "2023-11", state: "yes", sources: 1 } },
  { id: "left", piece: ORDER_2 },
  { id: "right", piece: { kind: "technology", name: "TypeScript", job: LONG, from: "2014-06", to: "2018-02", state: "auto", sources: 3, talks: 13 } },
  { id: "bottom-left", piece: { kind: "role", name: "Interim operations lead for order systems and print automation", who: LONG, from: "2017-02", to: "2017-08", state: "auto", sources: 2 } },
  { id: "bottom", piece: { kind: "certificate", name: "Brazing level 2", who: "Guild of Small Forges", at: "2019-03", past: "2024-03", state: "yes", sources: 2 } },
  { id: "bottom-right", piece: { kind: "talk", name: "Brazing", at: "2025-03", nth: 5, of: 5 } },
];
