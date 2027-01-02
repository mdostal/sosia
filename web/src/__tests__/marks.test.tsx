// The marks, their words and the explanation box (rt-49), drawn in .pHive/design/career-marks/brief.md.
// Everybody and everything here is made up.
import fs from "node:fs";
import path from "node:path";

import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { place, yearsLines, type Rect } from "../parts/explain-place.ts";
import { counts, drawn, explainWords, shown, type Piece } from "../parts/explain-words.ts";
import { Explained, ExplainHead } from "../parts/Explain.tsx";
import { Mark, MarkKey, PieceMark, SureMark, YourYes } from "../parts/Marks.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { SURE, sureSpoken, type SureState } from "../parts/states.ts";

const repo = path.resolve(import.meta.dirname, "../../..");
const read = (file: string) => fs.readFileSync(path.join(repo, file), "utf8");
afterEach(() => vi.unstubAllGlobals());

const SIX: Array<[SureState, string, string, string]> = [
  ["auto", "Taken in", "Taken in automatically", "half"],
  ["waiting", "Not yet", "Not yet", "ask"],
  ["conflict", "Which one?", "Which one?", "ask"],
  ["saysno", "Says no", "Says no", "cross"],
  ["youno", "You said no", "You said no", "cross"],
  ["held", "Held", "Held", "held"],
];

const ORDER: Piece = { kind: "technology", name: "Orderbase", job: "Corrigan & Vale Print", from: "2009-03", to: "2012-08", state: "auto", sources: 2 };
const PERL: Piece = { kind: "technology", name: "Perl", project: "Print queue", job: "Corrigan & Vale Print", from: "2010", to: "2012-07", differ: { what: "from", values: [{ value: "2010", sources: 1 }, { value: "2011", sources: 1 }] } };
const ROLE: Piece = { kind: "role", name: "Senior software developer", who: "Larkspur Maps", from: "2014-06", to: "2018-02", state: "yes", sources: 4 };
const chart = (p: Piece, canAnswer = true) => explainWords(p, { on: "chart", canAnswer });

describe("the marks", () => {
  it.each(SIX)("%s has its shape and its word, as a pill and alone", (state, word, spoken, shape) => {
    const { container } = render(
      <>
        <SureMark state={state} />
        <SureMark state={state} alone />
      </>,
    );
    const pill = container.querySelector(`.mk.mk-${shape}`)!;
    expect(pill.textContent).toContain(word);
    expect(pill.textContent!.replace(/^\?\s*/, "").trim()).toBe(spoken);
    const alone = screen.getByRole("img", { name: spoken });
    expect(alone.className).toContain(`mk-${shape}`);
    expect(alone.querySelector("svg")).toBeTruthy();
  });

  it("no two states of the same shape have the same words", () => {
    const said = SIX.map(([state]) => `${SURE[state].shape} ${sureSpoken(state)}`);
    expect(new Set(said).size).toBe(6);
  });

  it("your yes and one source so far are words, and nothing alone", () => {
    const { container } = render(<><SureMark state="yes" alone /><SureMark state="one" alone /></>);
    expect(container.innerHTML).toBe("");
    render(<><SureMark state="yes" /><SureMark state="one" /></>);
    expect(screen.getByText("Yes").className).not.toContain("mk-half");
    expect(screen.getByText("One source so far").querySelector("svg")).toBeNull();
  });

  it("a quiet mark is only the drawing", () => {
    const { container } = render(<SureMark state="auto" alone quiet />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(container.firstElementChild!.getAttribute("aria-hidden")).toBe("true");
  });

  it("what was taken in is not your yes: soft words first, then the pill", () => {
    const { container, rerender } = render(<YourYes piece={ORDER} />);
    expect(container.textContent!.replace(/\s+/g, " ")).toBe("Not yet Taken in automatically");
    rerender(<YourYes piece={ROLE} />);
    expect(container.textContent).toBe("Yes");
    rerender(<PieceMark piece={ROLE} />);
    expect(container.innerHTML).toBe("");
    rerender(<PieceMark piece={PERL} />);
    expect(container.textContent).toContain("Which one?");
  });

  it("held is a lying dashed pill in the older mark too, and an error keeps its own colour", () => {
    const { container } = render(<><Mark tone="held" /><Mark tone="no" /></>);
    expect(container.querySelector(".mark.held rect")!.getAttribute("height")).toBe("8");
    expect(container.querySelector(".mark.no")!.textContent).toBe("Stopped");
  });

  it("the key has one entry for each shape that is there, and none for your yes", () => {
    render(<MarkKey states={["auto", "waiting", "conflict", "yes"]} />);
    const key = screen.getByRole("list", { name: "What the marks mean" });
    expect(within(key).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Taken in automatically, because your papers say so or with your answer. You have not said yes yet.",
      "Waits for you: your yes, or a choice between sources.",
    ]);
  });

  it("the key promises no answer where nobody can give one", () => {
    render(<MarkKey states={["one", "waiting"]} canAnswer={false} />);
    expect(screen.getByRole("listitem").textContent).toBe("Not yet: you have not said yes, or your sources differ.");
  });

  it("the words stand in CONTEXT.md", () => {
    const context = read(".pHive/CONTEXT.md");
    for (const state of Object.keys(SURE) as SureState[]) expect(context, state).toContain(sureSpoken(state));
  });
});

describe("the words of the box", () => {
  it.each<[string, Piece, string, string, string]>([
    ["a role with your yes", ROLE, "Jun 2014 to Feb 2018, at Larkspur Maps", "You said yes · 4 sources agree", "Press: where it is written"],
    ["a freelance role still going", { kind: "role", name: "Evening class teacher", freelance: true, from: "2021-01", to: "going", state: "auto", sources: 2 }, "Since Jan 2021, freelance", "2 sources agree · taken in automatically", "Press: where it is written"],
    ["an end not on file", { kind: "role", name: "Workshop manager", who: "Thistledown Tools", from: "2012-05", to: null, state: "one", sources: 1 }, "From May 2012, end not on file, at Thistledown Tools", "1 source so far · waits for your yes", "Press: where it is written"],
    ["a project", { kind: "project", name: "Print orders", job: "Larkspur Maps", forWhom: "Tansy & Rook", from: "2016-02", to: "2017-08", state: "auto", sources: 2 }, "Feb 2016 to Aug 2017, a project at Larkspur Maps for Tansy & Rook", "2 sources agree · taken in automatically", "Press: where it is written"],
    ["a role with no employer on file", { kind: "role", name: "Independent Advisor", from: "2015-06", to: "2016-06", state: "yes", sources: 1 }, "Jun 2015 to Jun 2016, employer not on file", "You said yes · 1 source", "Press: where it is written"],
    ["a client", { kind: "client", name: "Hobnail Bakery", freelance: true, from: "2017-06", to: "2018-02", state: "auto", sources: 2 }, "Jun 2017 to Feb 2018, a client of your freelance work", "2 sources agree · taken in automatically", "Press: where it is written"],
    ["the years of a job", ORDER, "2009 to 2012, from your time at Corrigan & Vale Print", "2 sources say you used it there · taken in automatically", "Press: where it is written"],
    ["the dates of a project", { kind: "technology", name: "Orderbase", project: "Print orders", job: "Larkspur Maps", from: "2016-02", to: "2017-08", state: "waiting", sources: 1 }, "Feb 2016 to Aug 2017, on Print orders at Larkspur Maps", "1 source so far · waits for your yes", "Press: where it is written"],
    ["a job without dates", { kind: "technology", name: "Route planner kit", job: "Copperbeech Allotments", state: "one", sources: 1 }, "Years not on file, used at Copperbeech Allotments", "1 source so far · waits for your yes", "Press: where it is written"],
    ["a certificate that ran out", { kind: "certificate", name: "Brazing level 2", who: "Guild of Small Forges", at: "2019-03", past: "2024-03", state: "yes", sources: 2 }, "Earned Mar 2019, ran out Mar 2024, from Guild of Small Forges", "You said yes · 2 sources agree", "Press: where it is written"],
    ["a school with only a year", { kind: "school", name: "Metalwork diploma", who: "Hollowbrook College", at: "2008", state: "yes", sources: 1 }, "Some time in 2008, at Hollowbrook College", "You said yes · 1 source", "Press: where it is written"],
    ["a moment in a talk", { kind: "talk", name: "Brazing", at: "2019-02", nth: 2, of: 5 }, "Feb 2019, moment 2 of 5 in your recordings", "You talked about it, not tied to any work", "Press: where you said it"],
    ["two years", PERL, "2010 or 2011 to Jul 2012, on Print queue at Corrigan & Vale Print", "Which one? 1 source says 2010, 1 says 2011", "Press: see what each one says"],
    ["still going or not", { ...ORDER, name: "Route planner kit", job: "Larkspur Maps", from: "2012-09", to: "going", state: undefined, differ: { what: "to", values: [{ value: "2018-02", sources: 1 }, { value: "going", sources: 2 }] } }, "2012 to 2018, or still going, from your time at Larkspur Maps", "Which one? 1 source says Feb 2018, 2 say it is still going", "Press: see what each one says"],
    ["yes and no", { kind: "technology", name: "Press tools", job: "Larkspur Maps", from: "2012-09", to: "2018-02", differ: { what: "use", yes: 2, no: 1 } }, "Perhaps at Larkspur Maps, 2012 to 2018", "Sources disagree: 2 say you used it there, 1 says no", "Press: see what each one says"],
    ["your own no", { kind: "technology", name: "Press tools", job: "Bramblewick Cycles", from: "2018-03", to: "going", state: "youno", sources: 1 }, "Since 2018, from your job at Bramblewick Cycles", "You said no · 1 source says you used it there", "Press: where it is written"],
    ["only your own word", { kind: "project", name: "Cut list printer", job: "Bramblewick Cycles", from: "2024-03", to: "2024-09", state: "yes", sources: 0 }, "Mar 2024 to Sep 2024, a project at Bramblewick Cycles", "You said yes · only your own word", "Press: what you said"],
    ["a job", { kind: "job", name: "Larkspur Maps", from: "2012-09", to: "2018-02", roles: 3, projects: 2, lines: [{ state: "yes" }, { state: "auto" }, { state: "one" }] }, "Sep 2012 to Feb 2018, 3 roles and 2 projects", "You said yes to 1 · 1 taken in automatically · 1 waits for you", "Press: what you did there"],
  ])("%s", (_what, piece, when, sure, press) => {
    expect(chart(piece)).toMatchObject({ name: piece.name, when, sure, press });
  });

  it("a title in dispute gives both names", () => {
    const p: Piece = { ...ROLE, state: undefined, differ: { what: "name", values: [{ value: "Print lead", sources: 1 }, { value: "Head of print", sources: 2 }] } };
    expect(chart(p)).toMatchObject({ name: "Print lead or Head of print", sure: "Which one? 1 source says “Print lead”, 2 say “Head of print”" });
  });

  it("a whole skill joins no gap, and only counts what is held or denied", () => {
    const uses: Piece["uses"] = [ORDER, { job: "Secret Lantern Works", from: "2013-01", to: "2014-02", state: "held" }, { job: "Hidden Forge", from: "2018-03", to: "going", state: "youno" }, { job: "Larkspur Maps", from: "2016-02", to: "2017-08", state: "waiting", sources: 1 }];
    const words = chart({ kind: "skill", name: "Orderbase", uses });
    expect(words.when).toBe("2009 to 2012 and 2016 to 2017, at Corrigan & Vale Print and Larkspur Maps");
    expect(words.sure).toBe("1 taken in automatically · 1 waits for you · 1 held · you said no to 1");
    expect(JSON.stringify(words)).not.toMatch(/Secret Lantern|Hidden Forge|2013|2018/);
    expect(uses.filter(shown)).toHaveLength(2);
  });

  it("a skill with a sure place without years takes them from the disputed ones, never an empty year", () => {
    const no = (job: string, from: string, to: string) => ({ job, from, to, differ: { what: "use" as const, yes: 1, no: 1 } });
    const words = chart({ kind: "skill", name: "Press tools", uses: [{ job: "Larkspur Maps", state: "auto", sources: 2 }, no("Corrigan & Vale Print", "2009-03", "2012-08"), no("Thistledown Tools", "2012-09", "2014-02"), no("Bramblewick Cycles", "2015-03", "2017-01")] });
    expect(words.when).toMatch(/first in 2009/);
    expect(words.when).toMatch(/2017/);
  });

  it("a held moment of a talk says that it is held, and nothing of what was said", () => {
    const words = chart({ kind: "talk", name: "Secret Lantern", at: "2019-02", nth: 2, of: 5, state: "held" });
    expect(words).toMatchObject({ name: "A held piece", when: "Its name and dates are not shown" });
    expect(JSON.stringify(words)).not.toMatch(/Secret|2019/);
  });

  it("one held source beside two others: counts the two, says one is held, none of its words", () => {
    expect(chart({ ...ORDER, held: 1 }).sure).toBe("2 sources say you used it there · taken in automatically · 1 held source, not shown");
  });

  it("a held piece gives away neither its name nor its dates, also when a dispute is left on it", () => {
    const words = chart({ ...PERL, name: "Secret Lantern Works", state: "held", held: 2, talks: 3 });
    expect(words).toMatchObject({ name: "A held piece", when: "Its name and dates are not shown", sure: "Held · kept out until you decide", press: "Press: why it is held" });
    expect(JSON.stringify(words)).not.toMatch(/Secret|Corrigan|Print queue|201\d/);
  });

  it("your own yes comes before a dispute left on the piece", () => {
    expect(chart({ ...PERL, state: "yes", sources: 2 }).sure).toBe("You said yes · 2 sources say you used it there");
  });

  it("where nobody can answer, no word promises that it waits for an answer", () => {
    const waiting: Piece = { ...ORDER, state: "waiting", sources: 1 };
    expect(chart(waiting).sure).toBe("1 source so far · waits for your yes");
    const words = chart(waiting, false);
    expect(words.sure).toBe("1 source so far · not yet, you have not said yes");
    expect(words.spoken.name).toContain("not yet, you have not said yes");
    const skill = chart({ kind: "skill", name: "Orderbase", uses: [ORDER, waiting] }, false);
    expect(skill.sure).toBe("1 taken in automatically · 1 without your yes so far");
    expect(counts([waiting, waiting], { canAnswer: false })[0]!.text).toBe("2 without your yes so far");
    expect([words.sure, words.spoken.name, words.spoken.more, skill.sure, skill.spoken.more].join()).not.toMatch(/wait/);
    expect(chart(ORDER, false).sure).toBe(chart(ORDER).sure);
  });

  it("one source so far has the question on the chart, and soft words on a page", () => {
    const one: Piece = { ...ORDER, state: "one", sources: 1 };
    expect(drawn(one)).toBe("waiting");
    expect(drawn(one, "page")).toBe("one");
    expect(explainWords(one).sure).toBe("One source so far");
    expect(explainWords(one, { on: "chart" }).sure).toBe("1 source so far · waits for your yes");
  });

  it("the name of a button begins with the words that stand in it, and says each thing once", () => {
    const words = explainWords(ROLE, { on: "chart", seen: ["Senior software developer", "Jun 2014 to Feb 2018"] });
    expect(words.spoken.name).toBe("Senior software developer, Jun 2014 to Feb 2018, at Larkspur Maps");
    expect(chart(ORDER).spoken).toEqual({ name: "Orderbase, 2009 to 2012, from your time at Corrigan & Vale Print, taken in automatically", more: "2 sources say you used it there" });
  });
});

describe("the button and the head of the page", () => {
  it("ties the words to the button, and says open or closed", () => {
    const press = vi.fn();
    render(<Explained id="orderbase" piece={ORDER} open={false} onPress={press} className="bar" />);
    const bar = screen.getByRole("button", { name: /^Orderbase, 2009 to 2012/ });
    expect(bar.getAttribute("aria-expanded")).toBe("false");
    expect(bar.dataset.explain).toBe("orderbase");
    expect(document.getElementById(bar.getAttribute("aria-describedby")!)!.textContent).toBe("2 sources say you used it there");
    fireEvent.click(bar);
    expect(press).toHaveBeenCalledOnce();
  });

  it("the head says the words of the box", () => {
    const { container } = render(<ExplainHead piece={PERL} />);
    const lines = [...container.querySelectorAll("p")].map((p) => p.textContent!.replace(/\u00a0/g, " ").trim());
    expect(screen.getByRole("heading", { level: 2, name: "Perl" })).toBeTruthy();
    expect(lines).toEqual([chart(PERL).when, chart(PERL).sure]);
  });

  it("shows names as text, never as HTML", () => {
    render(<ExplainHead piece={{ ...ORDER, name: "<img src=x>" }} />);
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("Escape in the source panel", () => {
  const open = () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const close = vi.fn();
    render(<SourcePanel link="sosia:fact/1" onClose={close} onSessionEnded={() => {}} about={ORDER} />);
    return close;
  };
  it("leaves a key alone that was already used", () => {
    const close = open();
    const used = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    used.preventDefault();
    document.body.dispatchEvent(used);
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
  });
  it("has the words of the box as its title when it gets the piece, and the focus on it", () => {
    // Of a paper: a fact opens its own drawn page, which has its own head.
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<SourcePanel link="sosia:document/1" onClose={() => {}} onSessionEnded={() => {}} about={ORDER} />);
    const title = screen.getByRole("heading", { level: 2, name: "Orderbase" });
    expect(document.activeElement).toBe(title);
    expect(screen.queryByRole("heading", { name: "Source" })).toBeNull();
  });
});

describe("where things stand", () => {
  const win = { width: 1440, height: 900, top: 30 };
  const box = { width: 320, height: 150 };
  const over = (a: Rect, b: Rect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  it("stays 8 px inside the window, under the years, and never over its bar, at every place", () => {
    for (const width of [24, 170, 700, 1432])
      for (let left = 0; left + width <= win.width; left += 47)
        for (let top = 34; top + 26 <= win.height; top += 31) {
          const bar = { left, right: left + width, top, bottom: top + 26 };
          const at = place({ bar, box, win });
          expect(at, JSON.stringify(bar)).not.toBeNull();
          const there = { left: at!.left, right: at!.left + box.width, top: at!.top, bottom: at!.top + box.height };
          expect(there.left).toBeGreaterThanOrEqual(8);
          expect(there.right).toBeLessThanOrEqual(1432);
          expect(there.top).toBeGreaterThanOrEqual(34);
          expect(there.bottom).toBeLessThanOrEqual(892);
          expect(over(there, bar)).toBe(false);
        }
  });
  it("keeps off what must stay in sight, and gives no box when nothing is free", () => {
    const bar = { left: 100, right: 300, top: 300, bottom: 326 };
    const other = { left: 310, right: 600, top: 300, bottom: 326 };
    const at = place({ bar, box, win, avoid: [other] })!;
    expect(over({ ...at, right: at.left + 320, bottom: at.top + 150 }, other)).toBe(false);
    expect(place({ bar, box, win, avoid: [{ left: 0, right: 1440, top: 0, bottom: 900 }] })).toBeNull();
  });
  it("draws a line from one job or two, down the middle of the years they share, or none", () => {
    const tech = { left: 100, right: 300, top: 400, bottom: 410 };
    const job = { left: 200, right: 500, top: 100, bottom: 124 };
    expect(yearsLines([job], tech)).toEqual([{ left: 249, top: 124, height: 276 }]);
    expect(yearsLines([{ ...job, top: 500, bottom: 524 }], tech)).toEqual([]);
    expect(yearsLines([{ ...job, left: 400 }], tech)).toEqual([]);
    expect(yearsLines([job, job], tech)).toEqual([]);
    expect(yearsLines([job, { ...job, right: 220 }, { ...job, right: 240 }], tech)).toEqual([]);
    expect(yearsLines([job], tech, { left: 0, right: 1440, top: 110, bottom: 900 })).toEqual([]);
  });
});

describe("the movement", () => {
  it("mo-pin has something to draw towards, in the app and in the brand's file", () => {
    for (const file of ["web/src/motion.css", ".pHive/brand/motion.css"]) expect(read(file), file).toMatch(/\.mo-pin \{[^}]*clip-path: inset\(0/);
  });
  it("explain and years-from are named in motion.yaml with their class", () => {
    const yaml = read(".pHive/brand/motion.yaml");
    const moment = (id: string) => yaml.split(/^  - id: /m).find((part) => part.startsWith(`${id}\n`)) ?? "";
    expect(moment("explain")).toMatch(/class: mo-appear/);
    expect(moment("years-from")).toMatch(/class: mo-pin/);
  });
});
