// How you sound (vt-04): save first, move after; one answer per press; a changed answer; the end of a round.
// Made-up cards only.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Frame, navFor } from "../parts/Frame.tsx";
import { readRoute } from "../route.ts";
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
const done = (card: number, answer: string, extra: Record<string, unknown> = {}) => ({
  ...open(card),
  answer,
  words: null,
  round: 1,
  at: `2026-12-01T10:0${card}:00Z`,
  changed: 0,
  ...extra,
});
const view = (answered: number, extra: Record<string, unknown> = {}) => ({
  round: 1,
  ended: answered === 5,
  hand: [1, 2, 3, 4, 5].slice(answered).map((n) => open(n)),
  answered: [1, 2, 3, 4, 5].slice(0, answered).map((n) => done(n, "first")),
  undo: answered > 0,
  waiting: 7,
  ...extra,
});
const body = (init: RequestInit) => JSON.parse(String(init.body)) as Record<string, unknown>;

describe("the menu", () => {
  it("shows How you sound only when there are cards, at #/voice", () => {
    expect(navFor(false).map((n) => n.id)).not.toContain("voice");
    expect(navFor(true).map((n) => n.id)).toEqual(["home", "talk", "timeline", "record", "map", "add", "waiting", "voice", "settings"]);
    expect(readRoute("#/voice")).toEqual({ screen: "voice" });
    render(
      <Frame current="voice" voice>
        <p>page</p>
      </Frame>,
    );
    expect(screen.getByRole("link", { name: /How you sound/ }).getAttribute("aria-current")).toBe("page");
  });
});

describe("How you sound", () => {
  it("shows the front card readable, and an arrow key brings the other forward", async () => {
    fakeServer({ "/api/voice/round": { body: view(0) }, "/api/voice/earlier": { body: { items: [] } } });
    render(<HowYouSound onSessionEnded={() => {}} />);
    expect(await screen.findByText("Version one of note 1.")).toBeTruthy();
    expect(screen.getByText("Card 1 of 5")).toBeTruthy();
    const rule = screen.getByText("New work cards: no smileys by rule, not learned style.");
    expect(rule.className).toBe("vc-fine");
    expect(rule.closest(".vc-main")).toBeTruthy();
    expect(rule.closest("header")).toBeNull();
    expect(screen.getByRole("button", { name: "Later" }).compareDocumentPosition(rule) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.id).toBe("vc-card"));
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByText("Version 2, in front")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Version 2 is me" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Version 1\s*bring it to the front$/ })).toBeTruthy();
    // Left also swaps to the other version in a hand.
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByText("Version 1, in front")).toBeTruthy();
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByText("Version 2, in front")).toBeTruthy();
  });

  it("shows no rule while loading or when loading fails", async () => {
    fakeServer({ "/api/voice/round": { status: 500, body: { error: { code: "internal", message: "No." } } }, "/api/voice/earlier": { body: { items: [] } } });
    render(<HowYouSound onSessionEnded={() => {}} />);
    expect(screen.queryByText(/smileys/)).toBeNull();
    await screen.findByRole("alert");
    expect(screen.queryByText(/smileys/)).toBeNull();
  });

  it("deals a round when none is open yet", async () => {
    const { calls } = fakeServer({
      "/api/voice/round": (_u, init): Reply => (init.method === "POST" ? { body: view(0) } : { body: { round: null, waiting: 12 } }),
      "/api/voice/earlier": { body: { items: [] } },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    expect(await screen.findByText("Card 1 of 5")).toBeTruthy();
    expect(calls.some((c) => c.init.method === "POST" && c.url.pathname === "/api/voice/round")).toBe(true);
  });

  it("saves first: a failed save keeps the card, says so, and Try again sends it again", async () => {
    let fail = true;
    const { calls } = fakeServer({
      "/api/voice/round": { body: view(0) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/answer": (): Reply => (fail ? { status: 500, body: { error: { code: "internal", message: "No." } } } : { body: view(1) }),
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Version 1 is me" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Not saved.");
    expect(screen.getByText("Card 1 of 5")).toBeTruthy();
    expect(screen.queryByText("Saved")).toBeNull();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Card 2 of 5")).toBeTruthy();
    const sent = calls.filter((c) => c.url.pathname === "/api/voice/answer").map((c) => body(c.init));
    expect(sent).toEqual([
      { card: 1, answer: "first" },
      { card: 1, answer: "first" },
    ]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("answers one card for two quick presses", async () => {
    let release: () => void = () => {};
    const { calls } = fakeServer({
      "/api/voice/round": { body: view(0) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/answer": { body: view(1) },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    const yes = await screen.findByRole("button", { name: "Version 1 is me" });
    const gate = new Promise<void>((r) => (release = r));
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
      if (String(args[0]).includes("/answer")) await gate;
      return real(...args);
    });
    // The screen puts the focus on the card when it opens; before that, it would take the focus back from the button.
    await waitFor(() => expect(document.activeElement?.id).toBe("vc-card"));
    yes.focus();
    await userEvent.keyboard("{Enter}{Enter}");
    await act(async () => release());
    expect(await screen.findByText("Card 2 of 5")).toBeTruthy();
    expect(calls.filter((c) => c.url.pathname === "/api/voice/answer")).toHaveLength(1);
  });

  it("Later, Neither and Fix it send their own answer", async () => {
    const { calls } = fakeServer({
      "/api/voice/round": { body: view(0) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/answer": { body: view(0) },
      "/api/voice/fix": { body: view(1) },
      "/api/voice/typing": { body: { kept: true } },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Later" }));
    await waitFor(() => expect(calls.filter((c) => c.url.pathname === "/api/voice/answer")).toHaveLength(1));
    await userEvent.click(screen.getByRole("button", { name: "Neither" }));
    await waitFor(() => expect(calls.filter((c) => c.url.pathname === "/api/voice/answer")).toHaveLength(2));
    await userEvent.click(screen.getByRole("button", { name: "Fix it" }));
    const field = screen.getByLabelText("How would you say it?");
    await userEvent.clear(field);
    await userEvent.click(screen.getByRole("button", { name: "Save my words" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Write something first, or cancel.");
    await userEvent.type(field, "My made-up words.");
    await userEvent.click(screen.getByRole("button", { name: "Save my words" }));
    expect(await screen.findByText("Card 2 of 5")).toBeTruthy();
    expect(calls.filter((c) => c.url.pathname === "/api/voice/answer").map((c) => body(c.init).answer)).toEqual(["later", "neither"]);
    expect(body(calls.find((c) => c.url.pathname === "/api/voice/fix")!.init)).toEqual({ card: 1, words: "My made-up words." });
  });

  it("changes an earlier answer, then goes on where the round was", async () => {
    const { calls } = fakeServer({
      "/api/voice/round": { body: view(2) },
      "/api/voice/earlier": { body: { items: [done(2, "first"), done(1, "first")] } },
      "/api/voice/change": { body: view(2) },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    const earlier = await screen.findByRole("complementary", { name: "Earlier answers" });
    await userEvent.click(within(earlier).getAllByRole("button", { name: /^Change:/ })[1]!);
    expect(screen.getByText("Earlier answer")).toBeTruthy();
    expect(document.getElementById("vc-msg")?.textContent).toContain("Version one of note 1.");
    await userEvent.click(screen.getByRole("button", { name: "Neither" }));
    expect(await screen.findByText("Card 3 of 5")).toBeTruthy();
    expect(body(calls.find((c) => c.url.pathname === "/api/voice/change")!.init)).toEqual({ card: 1, answer: "neither" });
  });

  it("ends a round with Five more and Done, and no score or names", async () => {
    const summary = { picks: 4, fixes: 0, neither: 0, later: 0, byVoice: { "made-up-plain": 2, "made-up-warm": 2 }, test: { picks: 1, byVoice: { "made-up-plain": 1 } } };
    const { calls } = fakeServer({
      "/api/voice/round": (_u, init): Reply => (init.method === "POST" ? { body: { ...view(0), round: 2 } } : { body: view(5, { summary }) }),
      "/api/voice/earlier": { body: { items: [] } },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    expect(await screen.findByRole("button", { name: "Five more" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/made-up-(plain|warm)|score|streak/i);
    await userEvent.click(screen.getByRole("button", { name: "Five more" }));
    expect(await screen.findByText("Card 1 of 5")).toBeTruthy();
    expect(calls.some((c) => c.init.method === "POST" && c.url.pathname === "/api/voice/round")).toBe(true);
  });

  it("ticks For work and For friends at once, never finishes a card, and exposes optional and state to screen readers", async () => {
    const fitsState: { first: string[]; second: string[] } = { first: [], second: [] };
    const { calls } = fakeServer({
      "/api/voice/round": { body: view(0) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/fits": (_u, init): Reply => {
        const { half, audience, marked } = body(init) as { half: 0 | 1; audience: "work" | "friends"; marked: boolean };
        const key = half === 0 ? "first" : "second";
        fitsState[key] = marked ? [...new Set([...fitsState[key], audience])] : fitsState[key].filter((a) => a !== audience);
        return { body: { fits: { first: [...fitsState.first], second: [...fitsState.second] } } };
      },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    await screen.findByText("Version one of note 1.");
    const group = screen.getByRole("group", { name: /Version 1 is good: optional/i });
    const work = within(group).getByRole("button", { name: "For work" });
    const friends = within(group).getByRole("button", { name: "For friends" });
    expect(work.getAttribute("aria-pressed")).toBe("false");
    expect(friends.getAttribute("aria-pressed")).toBe("false");
    const desc = (work.getAttribute("aria-describedby") ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    expect(desc).toMatch(/Optional.*No tick means you have not said\./i);
    expect(screen.getByText("No tick means you have not said.")).toBeTruthy();

    await userEvent.click(work);
    await waitFor(() => expect(work.getAttribute("aria-pressed")).toBe("true"));
    expect(screen.getByText("Mark saved")).toBeTruthy();
    await userEvent.click(friends);
    await waitFor(() => expect(friends.getAttribute("aria-pressed")).toBe("true"));
    expect(work.getAttribute("aria-pressed")).toBe("true");
    // Both ticks on never finishes the card.
    expect(screen.getByText("Card 1 of 5")).toBeTruthy();
    expect(calls.filter((c) => c.url.pathname === "/api/voice/answer")).toHaveLength(0);
    expect(calls.filter((c) => c.url.pathname === "/api/voice/fits").map((c) => body(c.init))).toEqual([
      { card: 1, half: 0, audience: "work", marked: true },
      { card: 1, half: 0, audience: "friends", marked: true },
    ]);
  });

  it("ArrowDown is Later, and W and F tick only when focus is inside the card", async () => {
    const fitsState: { first: string[]; second: string[] } = { first: [], second: [] };
    const { calls } = fakeServer({
      "/api/voice/round": { body: view(0) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/answer": { body: view(0) },
      "/api/voice/fits": (_u, init): Reply => {
        const { half, audience, marked } = body(init) as { half: 0 | 1; audience: string; marked: boolean };
        const key = half === 0 ? "first" : "second";
        fitsState[key] = marked ? [...new Set([...fitsState[key], audience])] : fitsState[key].filter((a) => a !== audience);
        return { body: { fits: { first: [...fitsState.first], second: [...fitsState.second] } } };
      },
    });
    render(
      <>
        <nav>
          <button type="button">Menu item</button>
        </nav>
        <HowYouSound onSessionEnded={() => {}} />
      </>,
    );
    await waitFor(() => expect(document.activeElement?.id).toBe("vc-card"));

    // Focus outside the card (in the menu): arrows, W and F do nothing.
    screen.getByRole("button", { name: "Menu item" }).focus();
    await userEvent.keyboard("{ArrowLeft}{ArrowRight}{ArrowUp}{ArrowDown}wf");
    expect(screen.getByText("Version 1, in front")).toBeTruthy();
    expect(calls.filter((c) => c.url.pathname === "/api/voice/answer")).toHaveLength(0);
    expect(calls.filter((c) => c.url.pathname === "/api/voice/fits")).toHaveLength(0);

    // Focus inside the card: W ticks work, F ticks friends, Down is Later.
    document.getElementById("vc-card")!.focus();
    await userEvent.keyboard("w");
    await waitFor(() => expect(calls.filter((c) => c.url.pathname === "/api/voice/fits")).toHaveLength(1));
    await userEvent.keyboard("f");
    await waitFor(() => expect(calls.filter((c) => c.url.pathname === "/api/voice/fits")).toHaveLength(2));
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(calls.filter((c) => c.url.pathname === "/api/voice/answer")).toHaveLength(1));
    expect(body(calls.find((c) => c.url.pathname === "/api/voice/answer")!.init)).toEqual({ card: 1, answer: "later" });

    // Focus in Fix it textarea: arrows, W and F type into the box and never answer or tick.
    await userEvent.click(screen.getByRole("button", { name: "Fix it" }));
    const field = screen.getByLabelText("How would you say it?");
    await userEvent.clear(field);
    await userEvent.type(field, "wf{ArrowLeft}{ArrowDown}");
    expect((field as HTMLTextAreaElement).value).toBe("wf");
    expect(calls.filter((c) => c.url.pathname === "/api/voice/answer")).toHaveLength(1);
    expect(calls.filter((c) => c.url.pathname === "/api/voice/fits")).toHaveLength(2);
  });

  it("keeps a second press that comes while the first is being saved", async () => {
    const stored: boolean[] = [];
    let letGo = () => {};
    const { calls } = fakeServer({
      "/api/voice/round": { body: view(0) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/fits": async (_u, init): Promise<Reply> => {
        const { marked } = body(init) as { marked: boolean };
        if (!stored.length) await new Promise<void>((go) => (letGo = go));
        stored.push(marked);
        return { body: { fits: { first: marked ? ["work"] : [], second: [] } } };
      },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    await screen.findByText("Version one of note 1.");
    const work = within(screen.getByRole("group", { name: /Version 1 is good: optional/i })).getByRole("button", { name: "For work" });
    await userEvent.click(work);
    expect(work.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(work);
    expect(work.getAttribute("aria-pressed")).toBe("false");
    // Never two at once: the second goes when the first is back, so the last press is the one that stays.
    expect(calls.filter((c) => c.url.pathname === "/api/voice/fits")).toHaveLength(1);
    letGo();
    await waitFor(() => expect(stored).toEqual([true, false]));
    await screen.findByText("Mark saved");
    expect(work.getAttribute("aria-pressed")).toBe("false");
  });

  it("reverts a tick when saving fails, says so in an alert, and Try again saves it", async () => {
    let fail = true;
    fakeServer({
      "/api/voice/round": { body: view(0) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/fits": (): Reply => (fail ? { status: 500, body: { error: { code: "internal", message: "No." } } } : { body: { fits: { first: ["work"], second: [] } } }),
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    await screen.findByText("Version one of note 1.");
    const group = screen.getByRole("group", { name: /Version 1 is good: optional/i });
    const work = within(group).getByRole("button", { name: "For work" });
    await userEvent.click(work);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Not saved");
    expect(alert.textContent).toContain("Your tick is as it was.");
    expect(work.getAttribute("aria-pressed")).toBe("false");

    fail = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(work.getAttribute("aria-pressed")).toBe("true"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("names a failed tick by what the owner sees, never by the card's number in the store", async () => {
    const shown: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this);
    };
    try {
      // Card 1 was kept for later, so card 2 of the store was answered as "Card 1 of 5" and card 3 is in front now.
      fakeServer({
        "/api/voice/round": { body: view(1, { hand: [open(3), open(4), open(5), open(1)], answered: [done(2, "first")] }) },
        "/api/voice/earlier": { body: { items: [done(2, "first")] } },
        "/api/voice/fits": { status: 500, body: { error: { code: "internal", message: "No." } } },
      });
      render(<HowYouSound onSessionEnded={() => {}} />);
      expect(await screen.findByText("Card 2 of 5")).toBeTruthy();
      const list = await screen.findByRole("complementary", { name: "Earlier answers" });
      const words = async () => (await screen.findByRole("alert")).querySelector("span")!.textContent;
      const fromList = "Not saved: For work, version 1, earlier answer \u201cTo made-up friend 2\u201d. Your tick is as it was.";

      await userEvent.click(within(list).getByRole("button", { name: "For work" }));
      expect(await words()).toBe(fromList);
      // Someone who ticks without scrolling must still see it.
      expect(shown).toContain(screen.getByRole("alert"));

      // The same answer, opened with Change.
      await userEvent.click(within(list).getByRole("button", { name: /^Change: / }));
      const group = await screen.findByRole("group", { name: /Version 1 is good: optional/i });
      await userEvent.click(within(group).getByRole("button", { name: "For work" }));
      expect(await words()).toBe(fromList);
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("names a failed tick on the card in front by its place in the round", async () => {
    fakeServer({
      "/api/voice/round": { body: view(1, { hand: [open(3), open(4), open(5), open(1)], answered: [done(2, "first")] }) },
      "/api/voice/earlier": { body: { items: [] } },
      "/api/voice/fits": { status: 500, body: { error: { code: "internal", message: "No." } } },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    await screen.findByText("Card 2 of 5");
    await userEvent.click(within(screen.getByRole("group", { name: /Version 1 is good: optional/i })).getByRole("button", { name: "For work" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Not saved: For work, version 1, card 2. Your tick is as it was.");
  });

  it("keeps a tick when an answer is undone, and lets Earlier answers change ticks", async () => {
    const marked = open(1, { fits: { first: ["work"], second: [] } });
    let items = [done(2, "first", { fits: { first: ["work"], second: [] } })];
    const { calls } = fakeServer({
      "/api/voice/round": { body: view(1, { hand: [open(2)], answered: [done(1, "first", { fits: { first: ["work"], second: [] } })] }) },
      "/api/voice/undo": { body: view(0, { hand: [marked, open(2), open(3), open(4), open(5)] }) },
      "/api/voice/earlier": (): Reply => ({ body: { items } }),
      "/api/voice/fits": (_u, init): Reply => {
        const { audience, marked: on } = body(init) as { audience: "work" | "friends"; marked: boolean };
        const nextFirst = on ? ["work", audience] : ["work"].filter((a) => a !== audience);
        items = [done(2, "first", { fits: { first: nextFirst, second: [] } })];
        return { body: { fits: { first: nextFirst, second: [] } } };
      },
    });
    render(<HowYouSound onSessionEnded={() => {}} />);
    const earlier = await screen.findByRole("complementary", { name: "Earlier answers" });
    const earlierFriends = within(earlier).getByRole("button", { name: "For friends" });
    expect(earlierFriends.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(earlierFriends);
    await waitFor(() => expect(earlierFriends.getAttribute("aria-pressed")).toBe("true"));
    expect(calls.filter((c) => c.url.pathname === "/api/voice/fits").map((c) => body(c.init))).toEqual([{ card: 2, half: 0, audience: "friends", marked: true }]);

    // Undo brings card 1 back with its tick still on.
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByText("Card 1 of 5");
    const group = screen.getByRole("group", { name: /Version 1 is good: optional/i });
    expect(within(group).getByRole("button", { name: "For work" }).getAttribute("aria-pressed")).toBe("true");
  });
});
