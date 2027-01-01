// How you sound in its two other ways (vt-06): both versions on one card, and one version yes or no. The
// keys, the buttons, what each sends, and the end of a round with and without a lesson. Made-up cards only.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HowYouSound } from "../screens/HowYouSound.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => {
  sessionStorage.setItem("sosia-key", "test-key");
  document.documentElement.dataset.motion = "reduce";
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.motion;
});

const open = (card: number, extra: Record<string, unknown> = {}) => ({
  card,
  to: `To made-up friend ${card}`,
  about: `made-up moment ${card}`,
  plain: "A plain draft.",
  first: `Version one of note ${card}.`,
  second: `Version two of note ${card}.`,
  fits: { first: [], second: [] },
  later: false,
  typing: null,
  ...extra,
});
/** An answered card as the round lists it, so the place ("Card N of 5") follows. */
const kept = (c: ReturnType<typeof open> & { half?: number }) => ({ ...c, answer: c.half === undefined ? "first" : "second", words: null, round: 1, at: "2026-12-01T10:00:00Z", changed: 0 });
const both = (answered: number, extra: Record<string, unknown> = {}) => ({
  round: 1,
  way: "both",
  ended: answered === 5,
  hand: [1, 2, 3, 4, 5].slice(answered).map((n) => open(n)),
  answered: [1, 2, 3, 4, 5].slice(0, answered).map((n) => kept(open(n))),
  undo: answered > 0,
  waiting: 7,
  ...extra,
});
/** A one-card round: card 1 version 1 (version 2 still open), then card 2 version 2 alone, then card 3. */
const ONE_HAND = [open(1, { half: 0, otherOpen: true }), open(2, { half: 1, otherOpen: false }), open(3, { half: 0, otherOpen: true })];
const one = (answered: number) => ({ round: 1, way: "one", ended: answered === 3, hand: ONE_HAND.slice(answered), answered: ONE_HAND.slice(0, answered).map(kept), undo: answered > 0, waiting: 2 });
const body = (init: RequestInit) => JSON.parse(String(init.body)) as Record<string, unknown>;
const sent = (calls: { url: URL; init: RequestInit }[], route: string) => calls.filter((c) => c.url.pathname === `/api/voice/${route}`).map((c) => body(c.init));

describe("both on one card", () => {
  it("shows both versions on one card; ← picks 1, → picks 2, ↓ is later, ↑/W/F do nothing, and each version has its own ticks", async () => {
    let step = 0;
    const { calls } = fakeServer({
      "/api/voice/round": { body: both(0) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/answer": (): Reply => ({ body: both(++step) }),
      "/api/voice/fits": (_u, init): Reply => {
        const { half, audience, marked } = body(init) as { half: 0 | 1; audience: "work" | "friends"; marked: boolean };
        return { body: { fits: half === 0 ? { first: marked ? [audience] : [], second: [] } : { first: [], second: marked ? [audience] : [] } } };
      },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Which one is you?" })).toBeTruthy();
    expect(screen.getByText("Version one of note 1.")).toBeTruthy();
    expect(screen.getByText("Version two of note 1.")).toBeTruthy();
    expect(screen.queryByText(/bring it to the front/)).toBeNull();

    // Ticks stand under both versions; tapping version 2's For friends saves half 1 without answering.
    const g1 = screen.getByRole("group", { name: /Version 1 is good: optional/i });
    const g2 = screen.getByRole("group", { name: /Version 2 is good: optional/i });
    await userEvent.click(within(g2).getByRole("button", { name: "For friends" }));
    await waitFor(() => expect(within(g2).getByRole("button", { name: "For friends" }).getAttribute("aria-pressed")).toBe("true"));
    expect(within(g1).getByRole("button", { name: "For friends" }).getAttribute("aria-pressed")).toBe("false");
    expect(sent(calls, "fits")).toEqual([{ card: 1, half: 1, audience: "friends", marked: true }]);
    expect(sent(calls, "answer")).toEqual([]);

    // Up, W and F do nothing in both mode.
    document.getElementById("vc-card")!.focus();
    await userEvent.keyboard("{ArrowUp}wf");
    expect(sent(calls, "answer")).toEqual([]);
    expect(sent(calls, "fits")).toHaveLength(1);

    // Left picks version 1, Down is later, Right picks version 2, Neither still works.
    await userEvent.keyboard("{ArrowLeft}");
    expect(await screen.findByText("Card 2 of 5")).toBeTruthy();
    await userEvent.keyboard("{ArrowDown}");
    expect(await screen.findByText("Card 3 of 5")).toBeTruthy();
    await userEvent.keyboard("{ArrowRight}");
    expect(await screen.findByText("Card 4 of 5")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Neither" }));
    expect(await screen.findByText("Card 5 of 5")).toBeTruthy();
    expect(sent(calls, "answer")).toEqual([
      { card: 1, answer: "first" },
      { card: 2, answer: "later" },
      { card: 3, answer: "second" },
      { card: 4, answer: "neither" },
    ]);
    expect(document.querySelector(".vc-keys")?.textContent).toMatch(/While you are in the card:.*version 1 is me.*version 2 is me.*later.*Ctrl Z/);
  });

  it("claims a one-finger swipe, and leaves two fingers to the browser's zoom", async () => {
    fakeServer({ "/api/voice/round": { body: both(0) }, "/api/voice/earlier": { body: { items: [] } } });
    const { container } = render(<HowYouSound onSessionEnded={() => {}} />);
    await waitFor(() => expect(container.querySelector("#vc-card .vc-strip")).not.toBeNull());
    const strip = container.querySelector("#vc-card .vc-strip")!;
    const finger = (identifier: number, clientX: number) => ({ identifier, clientX, clientY: 0 });
    const touch = (type: string, ...touches: ReturnType<typeof finger>[]) => {
      const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches });
      strip.dispatchEvent(e);
      return e.defaultPrevented;
    };
    touch("touchstart", finger(1, 0));
    expect(touch("touchmove", finger(1, 40))).toBe(true);
    // The second finger lands beside the card, so the card never hears it start.
    touch("touchstart", finger(1, 0));
    expect(touch("touchmove", finger(1, 40), finger(2, 200))).toBe(false);
    expect(touch("touchmove", finger(1, 60))).toBe(false);
  });
});

describe("a card that arrives late", () => {
  const late = () => {
    fakeServer({ "/api/voice/earlier": { body: { items: [] } } });
    const answers = globalThis.fetch;
    let arrive = () => {};
    const round = new Promise<Response>((resolve) => {
      arrive = () => resolve(new Response(JSON.stringify(both(0)), { status: 200, headers: { "Content-Type": "application/json" } }));
    });
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => (String(input).includes("/api/voice/round") ? round : answers(input, init)));
    render(
      <>
        <button type="button">Menu</button>
        <HowYouSound onSessionEnded={() => {}} />
      </>,
    );
    return () => arrive();
  };

  it("takes the focus when nobody did anything meanwhile", async () => {
    const arrive = late();
    arrive();
    await waitFor(() => expect(document.activeElement?.id).toBe("vc-card"));
  });

  it("leaves the focus where the owner went meanwhile", async () => {
    const arrive = late();
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe("Menu");
    arrive();
    await waitFor(() => expect(document.getElementById("vc-card")).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement?.textContent).toBe("Menu");
  });
});

describe("one card, yes or no", () => {
  it("asks about one version: → sounds like me, ← not me, ↓ later, ↑ does nothing, W/F tick the shown version", async () => {
    let step = 0;
    const { calls } = fakeServer({
      "/api/voice/round": { body: one(0) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/answer": (_u, init): Reply => ({ body: body(init).answer === "later" ? one(step) : one(++step) }),
      "/api/voice/fits": (_u, init): Reply => {
        const { half, audience, marked } = body(init) as { half: 0 | 1; audience: "work" | "friends"; marked: boolean };
        return { body: { fits: half === 0 ? { first: marked ? [audience] : [], second: [] } : { first: [], second: marked ? [audience] : [] } } };
      },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Does this sound like you?" })).toBeTruthy();
    expect(screen.getByText("To made-up friend 1. Version 1.")).toBeTruthy();
    expect(document.getElementById("vc-msg")?.textContent).toBe("Version one of note 1.");
    expect(screen.getByRole("button", { name: "See version 2" })).toBeTruthy();
    expect(document.querySelector(".vc-keys")?.textContent).toMatch(/While you are in the card:.*not me.*sounds like me.*later.*W.*F.*Ctrl Z/);
    // No pick of two here, and no Neither: a no says it.
    expect(screen.queryByRole("button", { name: /is me$/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Neither" })).toBeNull();

    await waitFor(() => expect(document.activeElement?.id).toBe("vc-card"));
    // Up does nothing in one way.
    await userEvent.keyboard("{ArrowUp}");
    expect(sent(calls, "answer")).toEqual([]);
    // W ticks work on the shown half (0).
    await userEvent.keyboard("w");
    await waitFor(() => expect(sent(calls, "fits")).toEqual([{ card: 1, half: 0, audience: "work", marked: true }]));

    await userEvent.keyboard("{ArrowRight}");
    expect(await screen.findByText("Card 2 of 5")).toBeTruthy();
    // Card 2 asks about its second version, and its first has its answer, so there is nothing to turn to.
    expect(screen.getByText("To made-up friend 2. Version 2.")).toBeTruthy();
    expect(document.getElementById("vc-msg")?.textContent).toBe("Version two of note 2.");
    expect(screen.queryByRole("button", { name: /^See version/ })).toBeNull();
    await userEvent.keyboard("{ArrowLeft}");
    // Left was not a swap: the card is answered no and the next one comes.
    expect(await screen.findByText("Card 3 of 5")).toBeTruthy();
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(sent(calls, "answer")).toHaveLength(3));
    expect(sent(calls, "answer")).toEqual([
      { card: 1, half: 0, answer: "yes" },
      { card: 2, half: 1, answer: "no" },
      { card: 3, half: 0, answer: "later" },
    ]);
  });

  it("the corner turns to the other version, and the answer is about the version shown", async () => {
    const { calls } = fakeServer({
      "/api/voice/round": { body: one(0) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/answer": { body: one(1) },
      "/api/voice/fix": { body: one(1) },
      "/api/voice/typing": { body: { kept: true } },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "See version 2" }));
    expect(document.getElementById("vc-msg")?.textContent).toBe("Version two of note 1.");
    expect(screen.getByText("To made-up friend 1. Version 2.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Version 2 shown.");
    // Turning is never an answer.
    expect(sent(calls, "answer")).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "See version 1" }));
    expect(document.getElementById("vc-msg")?.textContent).toBe("Version one of note 1.");
    await userEvent.click(screen.getByRole("button", { name: "See version 2" }));
    await userEvent.click(screen.getByRole("button", { name: "Sounds like me" }));
    expect(await screen.findByText("Card 2 of 5")).toBeTruthy();
    expect(sent(calls, "answer")).toEqual([{ card: 1, half: 1, answer: "yes" }]);
  });

  it("Not me and Fix it carry the version", async () => {
    const { calls } = fakeServer({
      "/api/voice/round": { body: one(0) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/answer": { body: one(1) },
      "/api/voice/fix": { body: one(2) },
      "/api/voice/typing": { body: { kept: true } },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Not me" }));
    expect(await screen.findByText("Card 2 of 5")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Fix it" }));
    const field = screen.getByLabelText("How would you say it?");
    await userEvent.clear(field);
    await userEvent.type(field, "My made-up words.");
    await userEvent.click(screen.getByRole("button", { name: "Save my words" }));
    expect(await screen.findByText("Card 3 of 5")).toBeTruthy();
    expect(sent(calls, "answer")).toEqual([{ card: 1, half: 0, answer: "no" }]);
    expect(sent(calls, "fix")).toEqual([{ card: 2, half: 1, words: "My made-up words." }]);
  });

  it("Earlier answers say yes or no to one version, and a change keeps the version", async () => {
    const yes = { ...open(1, { half: 1 }), answer: "second", words: null, round: 1, at: "2026-12-01T10:01:00Z", changed: 0 };
    const no = { ...open(1, { half: 0 }), answer: "neither", words: null, round: 1, at: "2026-12-01T10:02:00Z", changed: 0 };
    const { calls } = fakeServer({
      "/api/voice/round": { body: one(1) },
      "/api/voice/earlier": { body: { items: [no, yes] } },
      "/api/voice/change": { body: one(1) },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    const earlier = await screen.findByRole("complementary", { name: "Earlier answers" });
    const items = within(earlier).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain("Version one of note 1.");
    expect(items[0]!.textContent).toContain("Not me");
    expect(items[1]!.textContent).toContain("Version two of note 1.");
    expect(items[1]!.textContent).toContain("Sounds like me");
    await userEvent.click(within(items[1]!).getByRole("button", { name: /^Change:/ }));
    expect(screen.getByText("You said: Sounds like me")).toBeTruthy();
    expect(document.getElementById("vc-msg")?.textContent).toBe("Version two of note 1.");
    expect(screen.queryByRole("button", { name: /^See version/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Not me" }));
    await waitFor(() => expect(sent(calls, "change")).toEqual([{ card: 1, half: 1, answer: "no" }]));
  });
});

describe("the end of a round", () => {
  const summary = (lesson: unknown) => ({ picks: 5, fixes: 0, neither: 0, later: 0, byVoice: {}, test: { picks: 0, byVoice: {} }, lesson });
  const done = (n: number) => ({ ...open(n), answer: "first", words: null, round: 1, at: `2026-12-01T10:0${n}:00Z`, changed: 0 });
  const ended = (lesson: unknown) => ({ ...both(5), hand: [], answered: [1, 2, 3, 4, 5].map(done), summary: summary(lesson) });

  it("says the one true thing the twin learned, in the owner's words and the twin's", async () => {
    const lesson = { says: "You left out “Kind regards” in 4 of 4 answers.", twin: "I leave it out too, from now on." };
    fakeServer({ "/api/voice/round": { body: ended(lesson) }, "/api/voice/earlier": { body: { items: [] } } });
    render(<HowYouSound onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Your twin learned something" })).toBeTruthy();
    const said = document.querySelector(".vc-lesson")!;
    expect(within(said as HTMLElement).getByText("You")).toBeTruthy();
    expect(said.textContent).toContain(lesson.says);
    expect(said.textContent).toContain(lesson.twin);
    expect(screen.getByText(/Five answers are saved\./)).toBeTruthy();
  });

  it("says nothing it cannot count when there is no lesson", async () => {
    fakeServer({ "/api/voice/round": { body: ended(null) }, "/api/voice/earlier": { body: { items: [] } } });
    render(<HowYouSound onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Five answers, all kept" })).toBeTruthy();
    expect(screen.queryByText("Your twin learned something")).toBeNull();
    expect(document.querySelector(".vc-lesson")).toBeNull();
    expect(screen.getByText(/It draws no conclusion from this round\./)).toBeTruthy();
  });
});
