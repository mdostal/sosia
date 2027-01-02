// Where sources disagree, asked on Home and on an opened page (rt-83, PANT-4879). Everybody and everything is made up.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AskedQuestion } from "../api/card-questions.ts";
import { Page, type Opened } from "../parts/Page.tsx";
import { Home } from "../screens/Home.tsx";
import { fakeServer, STATUS, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const QUESTIONS = "/api/career-cards/questions", ANSWER = "/api/career-cards/answer-question";
const ask = (n: number, more: Partial<AskedQuestion> = {}): AskedQuestion => ({
  print: `print-${n}`,
  kind: "dates",
  question: `question-${n}`,
  ends: "start",
  choices: [
    { choice: `a${n}`, label: "2018", sources: [{ link: `sosia:document/${n}#line=1`, name: `resume-${n}.txt`, passage: `Joined firm ${n} in 2018` }] },
    { choice: `b${n}`, label: "2019", sources: [{ link: `sosia:document/${n + 50}#line=1`, name: `profile-${n}.txt`, passage: `Firm ${n}, from 2019` }] },
  ],
  about: { link: `sosia:fact/${n}`, name: `Firm ${n}` },
  ...more,
});

/** A server that keeps what was answered: later goes last, an answer closes, Undo puts it back in its place. */
function asking(all: AskedQuestion[], more: Record<string, Reply | ((url: URL, init: RequestInit) => Reply)> = {}, mode = "own") {
  const said = new Map<string, string>();
  const open = () => [...all.filter((q) => !said.has(q.question)), ...all.filter((q) => said.get(q.question) === "later")];
  const server = fakeServer({
    "/api/status": { body: { twin: { ...STATUS, mode } } },
    "/api/facts": { body: { items: [], next: null } },
    [QUESTIONS]: (url) => ({ body: { total: open().length, questions: open().slice(0, Number(url.searchParams.get("limit"))), said: [...said.keys()] } }),
    [ANSWER]: (_url, init) => {
      const body = JSON.parse(String(init.body)) as { print: string; question: string; choice?: string; dates?: object; takeBack?: true };
      if (body.takeBack) {
        said.delete(body.question);
        return { body: { takenBack: true } };
      }
      said.set(body.question, body.choice ?? "own");
      return { body: { print: body.print, state: body.choice === "later" ? "later" : "answered" } };
    },
    ...more,
  });
  return { ...server, said, all };
}
const home = () => render(<Home onSessionEnded={() => {}} />);
const block = () => screen.findByRole("region", { name: "Your sources disagree" });
const asked = (n: number) => screen.getByRole("heading", { level: 3, name: `Which one is right? — Firm ${n}` }).closest("section")!;
const LATE = (n: number) => `Your answer about Firm ${n} was not saved: something about it changed meanwhile.`;
const choose = (n: number, name = "Choose 2018") => userEvent.click(within(asked(n)).getByRole("button", { name }));

/** The questions that stand in one line each, by what they are about. */
const lines = () => screen.queryAllByRole("button", { expanded: false }).filter((b) => b.closest(".home-q-line")).map((b) => b.firstElementChild!.textContent);
const openLine = (n: number) => userEvent.click(screen.getByRole("button", { name: `Start at Firm ${n}` }));

describe("one question stands whole, the others are a line each", () => {
  const three = async () => {
    const server = asking([1, 2, 3, 4].map((n) => ask(n)));
    home();
    await block();
    return server;
  };

  it("the first is whole; an answer opens the next in its place and leaves the focus at the receipt", async () => {
    await three();
    expect(asked(1)).toBeTruthy();
    expect(lines()).toEqual(["Start at Firm 2", "Start at Firm 3"]);
    await choose(1);
    expect(document.activeElement).toBe(await screen.findByText("Saved: 2018"));
    expect(asked(2)).toBeTruthy();
    expect(lines()).toEqual(["Start at Firm 3"]);
    await choose(2, "Later");
    expect(asked(3)).toBeTruthy();
    expect(lines()).toEqual([]);
  });

  it("one that is pressed opens in its place with the focus, and the other keeps what was typed in it", async () => {
    await three();
    await userEvent.click(within(asked(1)).getByRole("button", { name: "Something else" }));
    await userEvent.type(within(asked(1)).getByRole("textbox"), "2017");
    await openLine(3);
    expect(document.activeElement).toBe(within(asked(3)).getByRole("heading"));
    expect(lines()).toEqual(["Start at Firm 1", "Start at Firm 2"]);
    await choose(3);
    await screen.findByText("Saved: 2018");
    // None waits after it: the first that waits is next.
    expect((within(asked(1)).getByRole("textbox") as HTMLInputElement).value).toBe("2017");
  });

  it.each([["saved", 200], ["not saved", 500]])("another one opened while the answer is under way: once it is %s, what the owner has to see stays open", async (_what, status) => {
    await three();
    const real = fetch;
    let go!: () => void;
    const held = new Promise<void>((done) => (go = done));
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes(ANSWER)) return real(input, init);
      await held;
      return status === 200 ? real(input, init) : new Response(JSON.stringify({ error: { code: "internal", message: "made-up" } }), { status, headers: { "content-type": "application/json" } });
    });
    await choose(1);
    await openLine(3);
    await act(async () => go());
    if (status === 200) {
      await screen.findByText("Saved: 2018");
      expect(asked(3)).toBeTruthy();
      expect(lines()).toEqual(["Start at Firm 2"]);
    } else {
      expect((await screen.findByRole("alert")).closest("section")).toBe(asked(1));
      expect(lines()).toEqual(["Start at Firm 2", "Start at Firm 3"]);
    }
  });

  it("Undo brings its question back whole, with the focus", async () => {
    await three();
    await choose(1);
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(document.activeElement).toBe(within(asked(1)).getByRole("heading")));
    expect(lines()).toEqual(["Start at Firm 2", "Start at Firm 3"]);
  });

  it("after Later as the last of three, the next three start with their first, not with the one put off", async () => {
    await three();
    await choose(1);
    await choose(2);
    await choose(3, "Later");
    await userEvent.click(await screen.findByRole("button", { name: "Next three" }));
    await waitFor(() => expect(document.activeElement).toBe(within(asked(4)).getByRole("heading")));
    expect(lines()).toEqual(["Start at Firm 3"]);
  });
});

describe("Home asks where the sources disagree", () => {
  it("none: no block and no heading", async () => {
    asking([]);
    home();
    await screen.findByRole("list", { name: "In your twin" });
    expect(screen.queryByText("Your sources disagree")).toBeNull();
    expect(document.querySelector(".home-q")).toBeNull();
  });

  it("three at most, each with both sides, its sources and what it is about; nothing is picked beforehand", async () => {
    asking([1, 2, 3, 4, 5].map((n) => ask(n)));
    home();
    const here = await block();
    expect(within(here).getAllByRole("heading", { level: 3 })).toHaveLength(3);
    expect(here.textContent).toContain("Up to three at a time. Answer here or on the job card.");
    expect(asked(1).textContent).toContain("Start at Firm 1");
    expect(within(asked(1)).getByRole("link", { name: "Firm 1" }).getAttribute("href")).toContain("open=");
    expect(within(asked(1)).getAllByRole("button", { name: "Open the paper" })).toHaveLength(2);
    expect(here.querySelector(".btn-yes, [aria-pressed], :checked")).toBeNull();
    // It stands after "Try a question" and before the first steps: the order a phone and a screen reader have.
    const order = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(order.indexOf("Your sources disagree")).toBe(order.indexOf("Try a question") + 1);
  });

  it("names the job a role is at, and leads to the card in Waiting what has no page yet", async () => {
    asking([ask(1, { kind: "one_or_two", ends: undefined, about: { link: "sosia:suggestion/7", name: "Printer", at: "Ash Press" } })]);
    home();
    const here = await block();
    expect(here.textContent).toContain("Printer at Ash Press");
    expect(within(here).getByRole("link", { name: "Printer" }).getAttribute("href")).toBe("#/waiting?card=s7");
    expect(within(here).queryByRole("button", { name: "Something else" })).toBeNull();
  });

  it("an answer leaves its receipt, does not bring the fourth, and Undo puts the question back", async () => {
    const { calls, said } = asking([1, 2, 3, 4].map((n) => ask(n)));
    home();
    await block();
    await choose(1);
    expect((await screen.findByText("Saved: 2018")) === document.activeElement).toBe(true);
    const sent = calls.find((c) => c.url.pathname === ANSWER)!;
    expect(JSON.parse(String(sent.init.body))).toEqual({ print: "print-1", question: "question-1", choice: "a1" });
    await waitFor(() => expect(calls.filter((c) => c.url.pathname === QUESTIONS).length).toBe(2));
    expect(screen.queryByText("Firm 4")).toBeNull();
    expect(screen.queryByText("That is enough for now")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(document.activeElement).toBe(within(asked(1)).getByRole("heading")));
    expect(screen.getByText("Undone. Everything is back as it was.")).toBeTruthy();
    expect(said.size).toBe(0);
    await waitFor(() => expect(calls.filter((c) => c.url.pathname === QUESTIONS).length).toBe(3));
    expect(asked(1)).toBeTruthy();
  });

  it("after three: enough for now, and the next three only when asked for; the receipts keep their Undo", async () => {
    const { said } = asking([1, 2, 3, 4, 5].map((n) => ask(n)));
    home();
    await block();
    await choose(1);
    await choose(2, "Later");
    await choose(3, "I don't know");
    const end = await screen.findByRole("heading", { level: 3, name: "That is enough for now" });
    expect(document.activeElement).toBe(end);
    expect(said.get("question-3")).toBe("unknown");
    expect(screen.queryByText("Firm 4")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Next three" }));
    await waitFor(() => expect(document.activeElement).toBe(within(asked(4)).getByRole("heading")));
    // What was put off comes up after the others, once, as a question.
    expect(lines()).toEqual(["Start at Firm 5", "Start at Firm 2"]);
    expect(screen.queryByText("Saved for later.")).toBeNull();
    expect(screen.getByText("Saved: 2018")).toBeTruthy();
    expect(screen.queryByText("That is enough for now")).toBeNull();
  });

  it("the last ones answered: the receipts alone, and nothing says that more wait", async () => {
    asking([ask(1)]);
    home();
    await block();
    await choose(1);
    expect(await screen.findByText("Saved: 2018")).toBeTruthy();
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(screen.queryByText("That is enough for now")).toBeNull();
    expect(screen.queryByRole("button", { name: "Next three" })).toBeNull();
  });

  it("more than ten: the sentence about 10, and no number of what is open", async () => {
    asking(Array.from({ length: 14 }, (_, i) => ask(i + 1)));
    home();
    const here = await block();
    expect(here.textContent).toContain("10 that matter most. The other differences stand at their jobs.");
    expect(document.body.textContent).not.toMatch(/\b14\b/);
  });

  it("not saved: the question stays, says what was chosen and that nothing was changed, and Try again saves it", async () => {
    let fails = true;
    asking([ask(1)], { [ANSWER]: () => (fails ? { status: 500, body: { error: { code: "internal", message: "no" } } } : { body: { print: "print-1", state: "answered" } }) });
    home();
    await block();
    await choose(1, "Choose 2019");
    const alert = await within(asked(1)).findByRole("alert");
    expect(alert.textContent).toContain("Nothing was changed.");
    expect(alert.textContent).toContain("You chose “2019”.");
    fails = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Saved: 2019")).toBeTruthy();
  });

  it("answered meanwhile somewhere else: it says so, and the question is gone", async () => {
    let open = [ask(1), ask(2)];
    asking([], {
      [QUESTIONS]: () => ({ body: { total: open.length, questions: open, said: [] } }),
      [ANSWER]: () => {
        open = [ask(2)];
        return { status: 409, body: { error: { code: "decided", message: "That question was already answered." } } };
      },
    });
    home();
    await block();
    // Everything a screen reader is told from here on.
    const heard: string[] = [];
    const watch = new MutationObserver((all) => all.forEach((one) => one.addedNodes.forEach((node) => node instanceof HTMLElement && [node, ...node.querySelectorAll<HTMLElement>("*")].forEach((el) => /alert|status/.test(el.getAttribute("role") ?? "") && heard.push(el.textContent!)))));
    watch.observe(document.body, { childList: true, subtree: true });
    await choose(1);
    const said = await screen.findByText(LATE(1));
    await waitFor(() => expect(screen.queryByRole("heading", { name: /Firm 1/ })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(said));
    watch.disconnect();
    expect(heard, "said once, and nothing to try again").toEqual([LATE(1)]);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(asked(2)).toBeTruthy();
  });

  it("changed meanwhile and still open: it says so once, above the question as it is now", async () => {
    asking([ask(1)], { [ANSWER]: { status: 409, body: { error: { code: "changed", message: "This line changed since it was shown. Look at it again." } } } });
    home();
    await block();
    await choose(1);
    expect(await screen.findByText(LATE(1))).toBeTruthy();
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(screen.getAllByText(/changed/)).toHaveLength(1);
    expect(within(asked(1)).getByRole("button", { name: "Choose 2018" })).toBeTruthy();
    expect(within(asked(1)).queryByRole("alert")).toBeNull();
  });

  it("a receipt goes when a paper of its question was held in another window", async () => {
    const { said } = asking([ask(1), ask(2)]);
    home();
    await block();
    await choose(1);
    await screen.findByText("Saved: 2018");
    act(() => void window.dispatchEvent(new Event("focus")));
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(screen.getByText("Saved: 2018")).toBeTruthy();
    said.delete("question-1"); // The server lists it neither as open nor as said.
    (screen.getByRole("heading", { level: 3, name: /Firm 2/ })).focus();
    const open = [ask(2)];
    vi.unstubAllGlobals();
    asking(open);
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(screen.queryByText("Saved: 2018")).toBeNull());
    expect(document.body.textContent).not.toContain("Firm 1");
    expect(asked(2)).toBeTruthy();
  });

  it("“Nothing else waits for you” follows what is asked now", async () => {
    const counts = { facts: 3, factsConfirmed: 3, factsDenied: 0, suggestionsWaiting: 0, skills: 0, skillsWithLevel: 0, heldEvidence: 0, held: {}, hiddenFacts: 0 };
    asking([ask(1)], { "/api/status": { body: { twin: { ...STATUS, mode: "own", ...counts } } } });
    home();
    await block();
    expect(screen.getByText("Nothing else waits for you.")).toBeTruthy();
    await choose(1);
    expect(await screen.findByText("Nothing waits for you.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Nothing else waits for you.")).toBeTruthy();
  });

  it("reads again when the window comes back: one that closed is gone, and with the last one the whole block", async () => {
    let open = [ask(1), ask(2)];
    asking([], { [QUESTIONS]: () => ({ body: { total: open.length, questions: open, said: [] } }) });
    home();
    await block();
    open = [ask(2)];
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(screen.queryByRole("heading", { name: /Firm 1/ })).toBeNull());
    within(asked(2)).getByRole("button", { name: "Later" }).focus();
    open = [];
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(screen.queryByText("Your sources disagree")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });

  it("a date of their own goes to the end the sources differ on", async () => {
    const { calls } = asking([ask(1, { ends: "end" })]);
    home();
    await block();
    await userEvent.click(screen.getByRole("button", { name: "Something else" }));
    await userEvent.type(screen.getByRole("textbox"), "2020-03{Enter}");
    expect(await screen.findByText("Saved: 2020-03 as the end")).toBeTruthy();
    expect(JSON.parse(String(calls.find((c) => c.url.pathname === ANSWER)!.init.body))).toEqual({ print: "print-1", question: "question-1", dates: { to: "2020-03" } });
    expect(calls.some((c) => c.url.pathname === "/api/career-cards")).toBe(false);
  });

  it("when they cannot be read, Home opens and says so, without claiming that the sources disagree", async () => {
    let broken = true;
    asking([], { [QUESTIONS]: () => (broken ? { status: 500, body: { error: { code: "internal", message: "no" } } } : { body: { total: 1, questions: [ask(1)], said: [] } }) });
    home();
    const alert = await screen.findByText(/could not read where your sources disagree/);
    expect(screen.getByRole("list", { name: "In your twin" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Your sources disagree" })).toBeNull();
    broken = false;
    await userEvent.click(within(alert.closest("div")!).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(document.activeElement).toBe(within(asked(1)).getByRole("heading")));
  });

  it("a copy of GigRadar shows both sides and takes no answer", async () => {
    asking([ask(1)], {}, "mirror");
    home();
    await block();
    expect(within(asked(1)).getAllByRole("button").map((b) => b.textContent)).toEqual(["Open the paper", "Open the paper"]);
  });
});

describe("an opened page asks it under its head", () => {
  const openedWith = (conflict?: AskedQuestion, from = "2018"): Opened =>
    ({
      fact: { id: 1, link: "sosia:fact/1", kind: "employer", name: "Firm 1", from, to: "2022", state: "yes", takenIn: false, ...(conflict ? { conflict } : {}) },
      groups: [],
      numbered: [{ n: 1, link: "sosia:document/1#line=1", name: "resume-1.txt", passage: "Joined firm 1 in 2018", date: null }],
      held: 0,
    }) as unknown as Opened;

  it("asks after a yes too, numbers its sources, and keeps the receipt with Undo once it is read again", async () => {
    fakeServer({ [ANSWER]: (_u, init) => ({ body: String(init.body).includes("takeBack") ? { takenBack: true } : { print: "print-1", state: "answered" } }) });
    const read = vi.fn();
    const page = (opened: Opened) => <Page opened={opened} state="ready" onOpenSource={() => {}} onAnswered={read} />;
    const { container, rerender } = render(page(openedWith(ask(1))));
    const question = container.querySelector(".pg-conflict")!;
    expect(question.textContent).toContain("Start at Firm 1");
    expect(question.querySelector(".pg-src-n")!.textContent).toBe("1");
    expect(container.querySelector(".pg-head")!.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Choose 2019" }));
    expect(await screen.findByText("Saved: 2019")).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(1);
    rerender(page(openedWith(undefined, "2019")));
    expect(screen.getByText("Saved: 2019")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    // Between the Undo and the next read the question already stands there, and has the focus.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Which one is right?" })));
    expect(read).toHaveBeenCalledTimes(2);
    rerender(page(openedWith(ask(1))));
    expect(screen.getAllByRole("button", { name: "Choose 2019" })).toHaveLength(1);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Which one is right?" }));
  });

  it("a receipt goes here too when a paper of its question was held in another window", async () => {
    let said = ["question-1"];
    fakeServer({ [ANSWER]: { body: { print: "print-1", state: "answered" } }, [QUESTIONS]: () => ({ body: { total: 0, questions: [], said } }) });
    const page = (conflict?: AskedQuestion) => <Page opened={openedWith(conflict)} state="ready" />;
    const { rerender } = render(page(ask(1)));
    await userEvent.click(screen.getByRole("button", { name: "Choose 2019" }));
    await screen.findByText("Saved: 2019");
    rerender(page());
    act(() => void window.dispatchEvent(new Event("focus")));
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(screen.getByText("Saved: 2019")).toBeTruthy();
    said = [];
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(screen.queryByText("Saved: 2019")).toBeNull());
  });

  it("says how many sources there are, and not that they agree, once the owner picked between them", () => {
    const two = { ...openedWith(), head: { sources: 2, heldSources: 0, presence: {} } } as unknown as Opened;
    const { container, rerender } = render(<Page opened={two} state="ready" />);
    const before = container.querySelector(".pg-head")!.textContent!;
    rerender(<Page opened={{ ...two, head: { ...two.head!, differed: true } }} state="ready" />);
    const after = container.querySelector(".pg-head")!.textContent!;
    expect(before).toContain("2 sources agree");
    expect(after).toMatch(/2 sources/);
    expect(after).not.toContain("agree");
  });

  it("drawn anew in another place, as when the window gets narrow, it still has its receipt and Undo", async () => {
    fakeServer({ [ANSWER]: () => ({ body: { print: "print-1", state: "answered" } }) });
    const askedKeep = new Map();
    const page = (conflict?: AskedQuestion) => <Page opened={openedWith(conflict)} state="ready" askedKeep={askedKeep} />;
    const first = render(page(ask(1)));
    await userEvent.click(screen.getByRole("button", { name: "Choose 2019" }));
    await screen.findByText("Saved: 2019");
    first.rerender(page());
    first.unmount();
    render(page());
    expect(screen.getByText("Saved: 2019")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  });

  it("shows every source of a side, three at first", async () => {
    const many = ask(1);
    many.choices[0]!.sources = [1, 2, 3, 4, 5].map((n) => ({ link: `sosia:document/${n}#line=1`, name: `paper-${n}.txt`, passage: `From 2018 (${n})` }));
    render(<Page opened={openedWith(many)} state="ready" onOpenSource={() => {}} />);
    const question = document.querySelector<HTMLElement>(".pg-conflict")!;
    expect(within(question).queryByText("paper-4.txt")).toBeNull();
    await userEvent.click(within(question).getByRole("button", { name: "Show all 5 sources" }));
    expect(within(question).getByText("paper-5.txt")).toBeTruthy();
    expect(document.activeElement).toBe(within(question).getByText("paper-4.txt").parentElement!.querySelector("button"));
  });

  it("does not ask what the owner said no to, and asks nothing on a copy", () => {
    const no = openedWith(ask(1));
    (no.fact as { state: string }).state = "denied";
    const { rerender, container } = render(<Page opened={no} state="ready" />);
    expect(container.querySelector(".pg-conflict")).toBeNull();
    rerender(<Page opened={openedWith(ask(1))} state="ready" canAnswer={false} mirror />);
    expect(container.querySelector(".pg-conflict")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Choose|Later|know|Something/ })).toBeNull();
  });
});
