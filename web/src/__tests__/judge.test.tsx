// Judging what was taken in automatically, by a hand of cards (rt-86). All names are made up.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AutoRated, JudgeHand, JudgeLine } from "../api/passes.ts";
import { claimOf, Judge } from "../parts/Judge.tsx";
import { AutoLog } from "../parts/AutoLog.tsx";
import { readRoute, waitingJudgeHref } from "../route.ts";
import { Waiting } from "../screens/Waiting.tsx";
import { fakeServer, STATUS, type Reply } from "./fake-server.ts";

beforeEach(() => {
  sessionStorage.setItem("sosia-key", "test-key");
  window.history.replaceState(null, "", "#/waiting?tab=auto&judge=1");
});
afterEach(() => vi.unstubAllGlobals());

const line = (id: number, extra: Partial<JudgeLine> = {}): JudgeLine => ({
  id,
  pass: 3,
  level: "careful",
  kind: "role",
  name: `Frame builder ${id}`,
  employer: "Bramblewick Cycles",
  when: "2018 to 2021",
  link: `sosia:fact/${id}`,
  made: true,
  under: 0,
  keeps: null,
  ends: null,
  sourcesList: [
    { link: `sosia:document/${id}#line=3`, title: "cv-2024.pdf", place: "page 1", passage: `Frame builder ${id}, Bramblewick Cycles.` },
    { link: `sosia:document/${id + 100}#line=9`, title: "shop-notes.txt", place: null as unknown as string, passage: "Built frames." },
  ],
  ...extra,
});
const handOf = (count: number, extra: Partial<JudgeHand> = {}): JudgeHand => ({ lines: Array.from({ length: count }, (_, i) => line(i + 1)), rated: 0, right: 0, open: count, careful: false, ...extra });

const ERROR = (message: string, status = 409, code = "decided"): Reply => ({ status, body: { error: { code, message } } });

/** What is sent, without the other cards it asks about. */
const bare = (sent: Array<[string, any]>) => sent.map(([what, { rest: _, ...body }]) => [what, body]);

/** `hand`: what is dealt, or what is dealt one after the other. */
function open(hand: JudgeHand | Reply | Array<JudgeHand | Reply>, routes: { rate?: (body: any) => Reply; back?: (body: any) => Reply } = {}, props: Partial<Parameters<typeof Judge>[0]> = {}) {
  const sent: Array<[string, any]> = [], hands = Array.isArray(hand) ? [...hand] : [hand];
  const server = fakeServer({
    "/api/auto/judge": () => { const at = hands.length > 1 ? hands.shift()! : hands[0]!; return "body" in at ? at : { body: at }; },
    "/api/auto/rate": (_url, init) => {
      const body = JSON.parse(String(init.body));
      sent.push(["rate", body]);
      return routes.rate?.(body) ?? { body: { rating: body.rating } satisfies AutoRated };
    },
    "/api/auto/rate/back": (_url, init) => {
      const body = JSON.parse(String(init.body));
      sent.push(["back", body]);
      return routes.back?.(body) ?? { body: { left: 0 } };
    },
  });
  const onOpenSource = vi.fn(), onSessionEnded = vi.fn();
  render(<Judge mirror={false} level="careful" everTaken onOpenSource={onOpenSource} onSessionEnded={onSessionEnded} {...props} />);
  return { sent, onOpenSource, onSessionEnded, ...server };
}
const card = () => document.getElementById("vc-card")!;
const dealt = async (name = "Frame builder 1 at Bramblewick Cycles") => screen.findByRole("heading", { name });
/** Gives every card of a hand an answer by its button. */
async function judgeAll(count: number, say: (at: number) => string): Promise<void> {
  for (let i = 1; i <= count; i += 1) {
    await dealt(`Frame builder ${i} at Bramblewick Cycles`);
    fireEvent.click(screen.getByRole("button", { name: say(i) }));
    if (i < count) await dealt(`Frame builder ${i + 1} at Bramblewick Cycles`);
  }
}
const key = (name: string) => fireEvent.keyDown(document.activeElement!, { key: name });

describe("the words on a card", () => {
  const tie = (relation: string, fromKind: string, toKind: string) => claimOf(line(1, { kind: "tie", name: "Frame builder — Jig press", ends: { from: "Frame builder", to: "Jig press", fromKind, toKind, relation } }));
  it("read true for every kind of tie, in the order the record keeps them", () => {
    expect(tie("uses_skill", "role", "skill")).toBe("Jig press was used as Frame builder");
    expect(tie("uses_skill", "project", "skill")).toBe("Jig press was used in Frame builder");
    expect(tie("uses_skill", "employer", "skill")).toBe("Jig press was used at Frame builder");
    expect(tie("practiced_in", "skill", "client")).toBe("Frame builder was used for Jig press");
    expect(tie("evidenced_by", "skill", "certification")).toBe("Jig press covers Frame builder");
    expect(tie("client_of", "client", "employer")).toBe("Frame builder was a client of Jig press");
    expect(tie("part_of", "project", "client")).toBe("Frame builder was done for Jig press");
    expect(tie("something_new", "skill", "skill")).toBe("Frame builder — Jig press");
  });
  it("name the employer only where it is the job's or the project's", () => {
    expect(claimOf(line(1))).toBe("Frame builder 1 at Bramblewick Cycles");
    expect(claimOf(line(1, { employer: null }))).toBe("Frame builder 1");
    expect(claimOf(line(1, { kind: "certification", name: "Brazing level 2" }))).toBe("Brazing level 2");
  });
});

describe("a hand of cards", () => {
  it("shows what was taken in, for which job, and its sources; each opens", async () => {
    const { onOpenSource } = open(handOf(5));
    await dealt();
    expect(document.activeElement).toBe(card());
    expect(screen.getByText("1 of 5")).toBeTruthy();
    expect(screen.getByText("2018 to 2021 · taken in at careful in pass 3")).toBeTruthy();
    expect(screen.getByText("Sources (2)")).toBeTruthy();
    expect(card().textContent).toMatch(/Right counts as your yes from now on\. Wrong takes it out\.$/);
    const first = screen.getByRole("button", { name: "cv-2024.pdf, page 1" });
    await userEvent.click(first);
    expect(first.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("“Frame builder 1, Bramblewick Cycles.”")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Open the paper: cv-2024.pdf, page 1" }));
    expect(onOpenSource).toHaveBeenCalledWith("sosia:document/1#line=3", expect.any(HTMLElement));
    // Escape closes what is open on the card, and the focus is where it was opened.
    key("Escape");
    expect(screen.queryByText("“Frame builder 1, Bramblewick Cycles.”")).toBeNull();
    expect(document.activeElement).toBe(first);
  });

  it("right, not sure and later by key: each saves once, says what it did, and the next card has the focus", async () => {
    const { sent } = open(handOf(5));
    await dealt();
    key("ArrowRight");
    await dealt("Frame builder 2 at Bramblewick Cycles");
    expect(screen.getAllByText("Right. It counts as your yes from now on.")).toHaveLength(2);
    expect(document.activeElement).toBe(card());
    key("ArrowUp");
    await dealt("Frame builder 3 at Bramblewick Cycles");
    expect(screen.getAllByText("Marked not sure. Nothing else changed.").length).toBeGreaterThan(0);
    key("ArrowDown");
    await dealt("Frame builder 4 at Bramblewick Cycles");
    expect(screen.getAllByText(/comes back in the next hand/).length).toBeGreaterThan(0);
    expect(bare(sent)).toEqual([
      ["rate", { id: 1, rating: "right" }],
      ["rate", { id: 2, rating: "not_sure" }],
    ]);
    expect(screen.getByText("1 right · 0 wrong · 1 not sure · 1 for later")).toBeTruthy();
  });

  it("wrong says Taken out, offers Undo and reasons, and the arrows there move between the reasons only", async () => {
    const { sent } = open(handOf(5));
    await dealt();
    key("ArrowLeft");
    const box = await screen.findByRole("heading", { name: "Taken out." });
    expect(document.activeElement).toBe(box);
    expect(screen.getByText("“Frame builder 1 at Bramblewick Cycles” is out, and will not come back in the next pass.")).toBeTruthy();
    const group = screen.getByRole("radiogroup", { name: "Why it was wrong (optional)" });
    const all = within(group).getAllByRole("radio");
    expect(all.map((one) => one.textContent)).toEqual(["Wrong date", "Wrong employer", "Not me", "Doubled", "Says too much", "Other"]);
    all[0]!.focus();
    key("ArrowRight");
    expect(document.activeElement).toBe(all[1]);
    key("ArrowLeft");
    key("ArrowLeft");
    expect(document.activeElement).toBe(all[5]);
    expect(sent).toHaveLength(1);
    expect(screen.getByText("2 of 5")).toBeTruthy();
    // Chosen, and chosen again: it is taken away.
    await userEvent.click(all[3]!);
    expect(all[3]!.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(all[3]!);
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(all[3]!.getAttribute("aria-checked")).toBe("false");
    expect(bare(sent).slice(1)).toEqual([
      ["rate", { id: 1, rating: "wrong", reason: "doubled" }],
      ["rate", { id: 1, rating: "wrong" }],
    ]);
    // Escape closes the box; the next card has the focus.
    key("Escape");
    expect(screen.queryByRole("heading", { name: "Taken out." })).toBeNull();
    expect(document.activeElement).toBe(card());
  });

  it.each([
    ["edited by the owner", "Kept as you changed it.", /stays, because you changed it since\. Your “wrong” is noted\./],
    ["confirmed by the owner", "Kept.", /stays, because your yes rests on it\./],
    ["you said no to it since", "Kept.", /stays, because you said no to it already\./],
    ["joined with another fact; undo the join first", "Kept.", /because it was joined with another fact\. Undo that join first/],
    ["something was added to it since", "Kept.", /because something was added to it since\./],
    ["something under it is confirmed by the owner", "Kept.", /stays, because something that rests on it has your yes\./],
    ["something under it is edited by the owner", "Kept.", /stays, because you changed something that rests on it\./],
    ["its employer is joined with another; undo the join first", "Kept.", /because its employer was joined with another\. Undo that join first/],
    ["something under it is joined with another fact; undo the join first", "Kept.", /because something that rests on it was joined with another fact\. Undo that join first/],
    ["you said no to something under it since", "Kept.", /because you said no to something that rests on it\./],
    ["something else on file rests on it", "Kept.", /because something else on file rests on it\./],
  ])("says why a wrong line stays: %s", async (kept, title, why) => {
    open(handOf(5), { rate: () => ({ body: { rating: "wrong", kept } }) });
    await dealt();
    await userEvent.click(screen.getByRole("button", { name: "Wrong" }));
    await screen.findByRole("heading", { name: title });
    expect(screen.getByText(why)).toBeTruthy();
    expect(screen.queryByText(/is out/)).toBeNull();
    expect(screen.getByText("Wrong (kept)")).toBeTruthy();
  });

  it("says of a line that was on file before that only what was added goes", async () => {
    const hand = handOf(5);
    hand.lines[0]!.made = false;
    open(hand, { rate: () => ({ body: { rating: "wrong", stays: true } }) });
    await dealt();
    expect(card().textContent).toMatch(/It was on file before; the pass added to it\..*Wrong takes out only what was added\./);
    key("ArrowLeft");
    expect(await screen.findByText(/What the pass added to .* is out\. The line was on file before, so it stays\./)).toBeTruthy();
  });

  it("undoes step by step, with the button and with Ctrl Z; a later needs no call", async () => {
    const { sent } = open(handOf(5));
    await dealt();
    key("ArrowLeft");
    await screen.findByRole("heading", { name: "Taken out." });
    key("Escape");
    key("ArrowDown");
    await dealt("Frame builder 3 at Bramblewick Cycles");
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    await dealt("Frame builder 2 at Bramblewick Cycles");
    expect(sent).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await dealt();
    expect(bare(sent).at(-1)).toEqual(["back", { id: 1 }]);
    expect(screen.getAllByText("Undone. The line is back as before with no rating.").length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(card());
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("says it when something that rested on the line did not come back", async () => {
    open(handOf(5), { back: () => ({ body: { left: 2 } }) });
    await dealt();
    key("ArrowLeft");
    await screen.findByRole("heading", { name: "Taken out." });
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect((await screen.findAllByText(/2 lines that rested on it are still out/)).length).toBeGreaterThan(0);
  });

  it("sends an Undo only after the reason before it", async () => {
    const { sent } = open(handOf(5));
    await dealt();
    key("ArrowLeft");
    await screen.findByRole("heading", { name: "Taken out." });
    fireEvent.click(screen.getByRole("radio", { name: "Not me" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await dealt();
    expect(sent.map(([what, body]) => [what, body.reason])).toEqual([["rate", undefined], ["rate", "not_me"], ["back", undefined]]);
  });
});

describe("what goes with a wrong line", () => {
  const asked = (body: any) => body.rest as number[];
  const fresh = (ids: number[], extra: Record<number, object> = {}) => ids.map((id) => ({ id, under: 0, keeps: null, ...extra[id] }));
  const withUnder = () => { const hand = handOf(6); hand.lines[0] = line(1, { under: 2 }); return hand; };

  it("is said before the answer; its cards leave the hand, come back on Undo, and are in no count", async () => {
    const { sent } = open(withUnder(), {
      rate: (body) => (body.rating === "wrong" ? { body: { rating: "wrong", also: [3, 4, 77], under: 2, rest: fresh([2, 5, 6]) } } : { body: { rating: body.rating, rest: fresh(asked(body)) } }),
      back: (body) => ({ body: { left: 0, rest: fresh(asked(body)) } }),
    });
    await dealt();
    expect(card().textContent).toMatch(/Wrong takes it out, and takes out 2 more that came in with it\./);
    key("ArrowLeft");
    await screen.findByRole("heading", { name: "Taken out." });
    expect(sent[0]![1].rest).toEqual([2, 3, 4, 5, 6]);
    expect(screen.getByText("“Frame builder 1 at Bramblewick Cycles” is out, and so are 2 more that came in with it. They will not come back in the next pass.")).toBeTruthy();
    expect(screen.getByText("2 of 4")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await dealt();
    expect(sent[1]![1].rest).toEqual([1, 2, 3, 4, 5, 6]);
    expect(screen.getByText("1 of 6")).toBeTruthy();

    key("ArrowLeft");
    await screen.findByRole("heading", { name: "Taken out." });
    key("Escape");
    for (const id of [2, 5, 6]) { await dealt(`Frame builder ${id} at Bramblewick Cycles`); card().focus(); key("ArrowRight"); }
    const title = await screen.findByRole("heading", { name: "3 of 4 right" });
    expect(title.closest("section")!.textContent).toMatch(/2 more: went out with what was wrong, and not counted\./);
  });

  it("leaves out of the counts what was put aside or not sure before, and what stays out after an Undo", async () => {
    open(handOf(6), {
      rate: (body) => ({ body: body.rating === "wrong" ? { rating: "wrong", also: [1, 2, 5], under: 3, rest: fresh([4, 6]) } : { rating: body.rating, rest: fresh(asked(body)) } }),
      back: (body) => ({ body: { left: 1, out: [5], rest: fresh(asked(body).filter((id) => id !== 5)) } }),
    });
    await dealt();
    key("ArrowDown");
    await dealt("Frame builder 2 at Bramblewick Cycles");
    key("ArrowUp");
    await dealt("Frame builder 3 at Bramblewick Cycles");
    key("ArrowLeft");
    await screen.findByRole("heading", { name: "Taken out." });
    expect(screen.getByText("0 right · 1 wrong")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await dealt("Frame builder 3 at Bramblewick Cycles");
    expect(screen.getByText("0 right · 0 wrong · 1 not sure · 1 for later")).toBeTruthy();
    expect(screen.getByText("3 of 5")).toBeTruthy();
  });

  it("says on the card why wrong would not take it out, as it is after the answers before it", async () => {
    open(withUnder(), { rate: (body) => ({ body: { rating: body.rating, rest: fresh(asked(body), { 2: { under: 1, keeps: "something under it is confirmed by the owner" } }) } }) });
    await dealt();
    key("ArrowRight");
    await dealt("Frame builder 2 at Bramblewick Cycles");
    expect(card().textContent).toMatch(/Right counts as your yes from now on\. Wrong is noted, but it stays, because something that rests on it has your yes\.$/);
  });

  it("takes a card that can no longer be judged away with one plain sentence, and no Try again", async () => {
    for (const [status, code, message] of [[409, "not_in_use", "It is no longer in use. Nothing was changed."], [404, "not_found", "That is not on your twin."]] as const) {
      open(handOf(5), { rate: (body) => (body.id === 1 ? ERROR(message, status, code) : { body: { rating: body.rating, rest: fresh(asked(body)) } }) });
      await dealt();
      key("ArrowRight");
      await dealt("Frame builder 2 at Bramblewick Cycles");
      expect(screen.getByText("1 of 4")).toBeTruthy();
      expect(screen.getAllByText("That line can no longer be judged, so its card is gone. Nothing was changed.").length).toBeGreaterThan(0);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(document.activeElement).toBe(card());
      cleanup();
    }
  });

  it("says it when other cards left the hand meanwhile", async () => {
    open(handOf(5), { rate: (body) => ({ body: { rating: body.rating, rest: fresh([2, 4]) } }) });
    await dealt();
    key("ArrowRight");
    await dealt("Frame builder 2 at Bramblewick Cycles");
    expect(screen.getAllByText("Right. It counts as your yes from now on. 2 other cards can no longer be judged and left the hand.").length).toBeGreaterThan(0);
    expect(screen.getByText("2 of 3")).toBeTruthy();
  });
});

it("lists the places of one source under it, and counts it once", async () => {
  const hand = handOf(5), paper = hand.lines[0]!.sourcesList[0]!;
  hand.lines[0]!.sourcesList = [{ ...paper, more: [{ ...paper, link: "sosia:document/1#line=8", place: "page 4", passage: "Again: Frame builder 1." }] }];
  const { onOpenSource } = open(hand);
  await dealt();
  expect(screen.getByText("Sources (1)")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "cv-2024.pdf, 2 places" }));
  expect(screen.getByText("“Again: Frame builder 1.”")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Open the paper: cv-2024.pdf, page 4" }));
  expect(onOpenSource).toHaveBeenCalledWith("sosia:document/1#line=8", expect.any(HTMLElement));
});

describe("the end of a hand", () => {
  it("counts right of right and wrong, leaves later and not sure out, and grades nobody", async () => {
    open(handOf(5), { rate: (body) => ({ body: { rating: body.rating, ...(body.id === 3 ? { kept: "edited by the owner" } : {}) } }) });
    await dealt();
    for (const [i, way] of ["ArrowRight", "ArrowLeft", "ArrowLeft", "ArrowUp", "ArrowDown"].entries()) {
      await dealt(`Frame builder ${i + 1} at Bramblewick Cycles`);
      card().focus();
      key(way);
      if (i < 4) await dealt(`Frame builder ${i + 2} at Bramblewick Cycles`);
    }
    const title = await screen.findByRole("heading", { name: "1 of 3 right" });
    expect(document.activeElement).toBe(title);
    const tally = title.closest("section")!.textContent!;
    expect(tally).toMatch(/That is how well automatic acceptance did on these 3 lines, not a score of you\./);
    expect(tally).toMatch(/1 right: it now counts as your yes\./);
    expect(tally).toMatch(/1 wrong: taken out, and will not come back in the next pass\./);
    expect(tally).toMatch(/1 wrong: kept, because you changed it since\./);
    expect(tally).toMatch(/1 not sure: not counted/);
    expect(tally).toMatch(/1 for later: not counted\. Back in the next hand\./);
    expect(tally).toMatch(/The level stays at careful\. Sosia never changes it by itself\./);
    expect(screen.getByRole("link", { name: "Done" }).getAttribute("href")).toBe("#/waiting?tab=auto");
    // The last one can still be taken back.
    fireEvent.keyDown(window, { key: "z", metaKey: true });
    await dealt("Frame builder 5 at Bramblewick Cycles");
  });

  it("says 18 of 20 right", async () => {
    open(handOf(20));
    await dealt();
    for (let i = 1; i <= 20; i += 1) {
      await dealt(`Frame builder ${i} at Bramblewick Cycles`);
      fireEvent.click(screen.getByRole("button", { name: i > 18 ? "Wrong" : "Right" }));
      if (i < 20) await dealt(`Frame builder ${i + 1} at Bramblewick Cycles`);
    }
    expect(await screen.findByRole("heading", { name: "18 of 20 right" })).toBeTruthy();
    // The last was wrong: its box is there too, and has the focus.
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Taken out." }));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "18 of 20 right" }));
  });

  it.each([
    [true, /At careful, two sources must agree\. You can choose it in Settings/],
    [false, /Sosia never changes it by itself\./],
  ])("speaks for careful only when the twin says that enough was judged and too little was right: %s", async (careful, words) => {
    const { calls } = open([handOf(5), handOf(0, { open: 0, careful })], {}, { level: "wide" });
    await judgeAll(5, (i) => (i > 2 ? "Right" : "Wrong"));
    await screen.findByRole("heading", { name: "3 of 5 right" });
    expect(await screen.findByText(words)).toBeTruthy();
    expect(calls.some((call) => call.url.pathname === "/api/auto/set")).toBe(false);
  });

  it("looks again whether another hand is open, and deals it only when asked", async () => {
    const second: JudgeHand = { ...handOf(5), lines: [11, 12, 13, 14, 15].map((id) => line(id)) };
    open([handOf(5), second]);
    await judgeAll(5, () => "Right");
    const another = await screen.findByRole("button", { name: "Another hand" });
    expect(screen.getByRole("heading", { name: "5 of 5 right" })).toBeTruthy();
    expect(card()).toBeNull();
    await userEvent.click(another);
    await dealt("Frame builder 11 at Bramblewick Cycles");
    expect(screen.getByText("1 of 5")).toBeTruthy();
    expect(document.activeElement).toBe(card());
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("offers no other hand when none is open, or when it could not look", async () => {
    for (const then of [handOf(0, { open: 2 }), ERROR("x", 500, "internal")]) {
      const { calls } = open([handOf(5), then]);
      await judgeAll(5, () => "Right");
      await screen.findByRole("heading", { name: "5 of 5 right" });
      await waitFor(() => expect(calls.filter((call) => call.url.pathname === "/api/auto/judge")).toHaveLength(2));
      expect(screen.queryByRole("button", { name: "Another hand" })).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      cleanup();
    }
  });

  it("has no score when everything was put aside", async () => {
    open(handOf(5));
    for (let i = 1; i <= 5; i += 1) {
      await dealt(`Frame builder ${i} at Bramblewick Cycles`);
      fireEvent.click(screen.getByRole("button", { name: "Later" }));
    }
    expect(await screen.findByRole("heading", { name: "Nothing judged this time" })).toBeTruthy();
    expect(screen.queryByText(/not a score of you/)).toBeNull();
  });
});

describe("no hand", () => {
  it.each([
    [{ open: 4 }, true, "Too few to judge yet", /Only 4 lines can be judged now/],
    [{ open: 1 }, true, "Too few to judge yet", /Only 1 line can be judged now/],
    [{ open: 0, rated: 12, right: 9 }, true, "Nothing left to judge now", /So far you judged 12 lines, and 9 were right\./],
    [{ open: 0 }, true, "Nothing to judge now", /No line that was taken in is open to judge\./],
    [{ open: 0 }, false, "Nothing taken in automatically yet", /a hand of up to 20 opens here/],
  ])("%o (ever taken: %s) says %s", async (extra, everTaken, title, lead) => {
    open(handOf(0, extra), {}, { everTaken });
    const heading = await screen.findByRole("heading", { name: title });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByText(lead)).toBeTruthy();
    expect(card()).toBeNull();
    expect(screen.getByRole("link", { name: "Back to Taken in automatically" })).toBeTruthy();
  });
});

describe("when it does not work", () => {
  it("keeps the card, says what happened and that nothing was changed, and tries again", async () => {
    let fails = true;
    const { sent } = open(handOf(5), { rate: (body) => (fails ? ERROR("x", 500, "internal") : { body: { rating: body.rating } }) });
    await dealt();
    key("ArrowRight");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Not saved\. Could not save that rating\. Nothing changed on your twin\./);
    expect(screen.getByText("1 of 5")).toBeTruthy();
    fails = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await dealt("Frame builder 2 at Bramblewick Cycles");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sent).toHaveLength(2);
  });

  it("gives the reason of the server when an Undo cannot be done, and keeps the step", async () => {
    open(handOf(5), { back: () => ERROR("It cannot be taken in again: its source is held. Nothing was changed.") });
    await dealt();
    key("ArrowLeft");
    await screen.findByRole("heading", { name: "Taken out." });
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Not undone\. It cannot be taken in again: its source is held\. Nothing was changed\./);
    expect(screen.getByText("2 of 5")).toBeTruthy();
  });

  it("puts a reason back that was not saved", async () => {
    open(handOf(5), { rate: (body) => (body.reason ? ERROR("x", 500, "internal") : { body: { rating: body.rating } }) });
    await dealt();
    key("ArrowLeft");
    await screen.findByRole("heading", { name: "Taken out." });
    const other = screen.getByRole("radio", { name: "Other" });
    await userEvent.click(other);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Could not save the reason\. Your “wrong” stays as it was\./);
    expect(other.getAttribute("aria-checked")).toBe("false");
  });

  it("says it when no hand could be dealt, and when the window was closed elsewhere", async () => {
    open(ERROR("x", 500, "internal"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Sosia could not deal a hand just now\. Nothing was changed\./);
  });

  it("ends the session when the server says so", async () => {
    const { onSessionEnded } = open(ERROR("x", 401));
    await waitFor(() => expect(onSessionEnded).toHaveBeenCalled());
  });

  it("writes nothing on a copy of GigRadar, and still shows every card", async () => {
    const { sent } = open(handOf(5), {}, { mirror: true });
    await dealt();
    for (const name of ["Right", "Wrong", "Not sure"]) expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    for (const way of ["ArrowRight", "ArrowLeft", "ArrowUp"]) key(way);
    expect(screen.getByText("1 of 5")).toBeTruthy();
    key("ArrowDown");
    await dealt("Frame builder 2 at Bramblewick Cycles");
    expect(sent).toEqual([]);
  });
});

describe("the way in and out", () => {
  const job = { key: "p1:e10", pass: 1, jobId: 10, name: "Bramblewick Cycles", count: 2, inUse: 2, minSources: 2 };
  const logLine = (id: number, extra: object) => ({ id, pass: 1, kind: "role", state: "active", link: `sosia:fact/${id}`, name: `Frame builder ${id}`, employer: "Bramblewick Cycles", sources: 2, openDates: [], at: "2026-04-11T09:00:00Z", press: null, oneSourceNow: false, when: null, jobId: 10, jobKey: "p1:e10", sourcesList: [], rating: null, yes: false, yesWent: false, kept: null, ...extra });
  const log = (lines: unknown[]) => ({ enabled: true, level: "careful", open: true, offSince: null, disputedCount: 0, totalLines: lines.length, totalInUse: lines.length, totalPasses: 1, notice: null, next: null, lines, passes: [{ id: 1, startedAt: "2026-04-11T09:00:00Z", finishedAt: null, level: "careful", ruleVersion: "x", accepted: lines.length, inUse: lines.length, status: "done", jobs: [job] }] });

  it("has an address of its own", () => {
    expect(readRoute(waitingJudgeHref())).toEqual({ screen: "waiting", tab: "auto", judge: true });
    expect(readRoute("#/waiting?judge=1")).toEqual({ screen: "waiting" });
  });

  it("opens from the log, and the log is read anew on the way back", async () => {
    window.history.replaceState(null, "", "#/waiting?tab=auto");
    const { calls } = fakeServer({
      "/api/status": { body: { twin: STATUS } },
      "/api/facts": { body: { items: [], next: null } },
      "/api/waiting": { body: { items: [], next: null } },
      "/api/career-cards": { body: { cards: [], more: false } },
      "/api/auto": { body: log([logLine(1, {}), logLine(2, {})]) },
      "/api/auto/judge": { body: handOf(5) },
    });
    render(<Waiting tab="auto" onSessionEnded={vi.fn()} />);
    const way = await screen.findByRole("link", { name: "Judge what was taken in" });
    const logs = () => calls.filter((call) => call.url.pathname === "/api/auto").length;
    expect(logs()).toBe(1);
    await userEvent.click(way);
    window.location.hash = waitingJudgeHref();
    await dealt();
    window.location.hash = "#/waiting?tab=auto";
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("link", { name: "Judge what was taken in" })));
    expect(logs()).toBe(2);
  });

  it("shows in the log what was said of a line, and takes it back there", async () => {
    const sent: unknown[] = [];
    const lines = [logLine(1, { rating: "right", yes: true }), logLine(2, { rating: "wrong", state: "undone" }), logLine(3, { rating: "not_sure" })];
    fakeServer({
      "/api/auto": { body: log(lines) },
      "/api/auto/rate/back": (_url, init) => {
        sent.push(JSON.parse(String(init.body)));
        return { body: { left: 0 } };
      },
    });
    render(<AutoLog initial={log(lines) as never} mirror={false} onOpenSource={vi.fn()} onJumpForYou={vi.fn()} onSessionEnded={vi.fn()} />);
    expect(screen.getByText(/You judged it right\. It counts as your yes\./)).toBeTruthy();
    expect(screen.getByText(/You were not sure\./)).toBeTruthy();
    // Your yes holds it: the judgement goes first, then it can be undone.
    expect(screen.queryByRole("button", { name: "Undo Frame builder 1" })).toBeNull();
    expect(screen.getByRole("button", { name: "Undo Frame builder 3" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Take that back: Frame builder 1" }));
    await waitFor(() => expect(sent).toEqual([{ id: 1 }]));
    // Wrong also said no: taking the line in again takes the judgement back.
    expect(screen.queryByRole("button", { name: "Take that back: Frame builder 2" })).toBeNull();
    const again = screen.getByRole("button", { name: "Take it in again, Frame builder 2" }) as HTMLButtonElement;
    await waitFor(() => expect(again.disabled).toBe(false));
    await userEvent.click(again);
    await waitFor(() => expect(sent).toEqual([{ id: 1 }, { id: 2 }]));
  });

  const show = (lines: unknown[]) => { fakeServer({ "/api/auto": { body: log(lines) } }); return render(<AutoLog initial={log(lines) as never} mirror={false} onOpenSource={vi.fn()} onJumpForYou={vi.fn()} onSessionEnded={vi.fn()} />); };
  const row = (id: number) => document.querySelector<HTMLElement>(`[data-line="${id}"]`)!;
  it("takes the sentence and the mark in the log from the yes on file, not from the rating", () => {
    show([logLine(1, { rating: "right", yes: true }), logLine(2, { rating: "right", yesWent: true }), logLine(3, { rating: "wrong", kept: "something under it is confirmed by the owner" }), logLine(4, { yes: true })]);
    expect(row(1).textContent).toMatch(/You judged it right\. It counts as your yes\./);
    expect(row(2).textContent).toMatch(/You judged it right, but that yes is no longer on file\./);
    expect(row(3).textContent).toMatch(/You judged it wrong\. It stays, because something that rests on it has your yes\./);
    expect([1, 2, 3, 4].map((id) => row(id).querySelector(".sure-mark, [data-state]")?.textContent ?? row(id).querySelector(".auto-line-meta")!.textContent)).toEqual([expect.stringMatching(/yes/i), expect.not.stringMatching(/your yes/i), expect.not.stringMatching(/your yes/i), expect.stringMatching(/yes/i)]);
    // Without a yes of theirs on file nothing holds it, so it can be undone here.
    expect(screen.queryByRole("button", { name: "Undo Frame builder 1" })).toBeNull();
    expect(screen.getByRole("button", { name: "Undo Frame builder 2" })).toBeTruthy();
  });
  it("lists the places of a source under it in the log", async () => {
    const source = { link: "sosia:document/1#line=3", title: "cv-2024.pdf", place: "line 3", passage: "Built frames." };
    show([logLine(1, { sources: 1, sourcesList: [{ ...source, more: [{ ...source, link: "sosia:document/1#line=9", place: "line 9", passage: "Frames again." }] }] })]);
    await userEvent.click(within(row(1)).getByRole("button", { name: "1 source" }));
    expect(within(row(1)).getAllByText("cv-2024.pdf")).toHaveLength(1);
    expect(within(row(1)).getByText("“Frames again.”")).toBeTruthy();
    expect(within(row(1)).getAllByRole("button", { name: /^Open the paper, cv-2024\.pdf, line/ })).toHaveLength(2);
  });
});
