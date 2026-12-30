// Home: what is in the twin, and what is missing. All names are made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Home } from "../screens/Home.tsx";
import { fakeServer, fact, STATUS } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const waitingFacts = (items: unknown[] = []) => ({ body: { items, next: null } });

describe("home", () => {
  it("shows the twin's counts, with the key in a header", async () => {
    const { calls } = fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { level: 1 })).toBeTruthy();
    const counts = await screen.findByRole("list", { name: "In your twin" });
    expect(within(counts).getByText("9").closest("li")!.textContent).toMatch(/9\s*facts/);
    expect(within(counts).getByText("6").closest("li")!.textContent).toMatch(/6\s*skills/);
    expect(within(counts).getByText("12").closest("li")!.textContent).toMatch(/12\s*pieces of evidence/);
    expect(within(counts).getByText("7").closest("li")!.textContent).toMatch(/7\s*passages in your own words/);
    expect(new Headers(calls[0]!.init.headers).get("Authorization")).toBe("Bearer test-key");
  });

  it("says in one line, with a way to Settings, that answers wait while the chosen model is not running (PANT-4402)", async () => {
    fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts(), "/api/model/state": { body: { chosen: true, running: false } } });
    render(<Home onSessionEnded={() => {}} />);
    const line = await screen.findByText("Your model is not running, so answers wait.", { exact: false });
    expect(within(line).getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("#/settings");
  });

  it("says nothing about the model while it runs, or when none is chosen (PANT-4402)", async () => {
    for (const state of [{ chosen: true, running: true }, { chosen: false, running: null }]) {
      const { calls } = fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts(), "/api/model/state": { body: state } });
      const { unmount } = render(<Home onSessionEnded={() => {}} />);
      await screen.findByRole("list", { name: "In your twin" });
      await vi.waitFor(() => expect(calls.some((c) => c.url.pathname === "/api/model/state")).toBe(true));
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.queryByText("Your model is not running", { exact: false })).toBeNull();
      unmount();
    }
  });

  it("says what is missing: facts without a yes, skills without a level, what is held", async () => {
    fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    const missing = await screen.findByRole("list", { name: "What is missing" });
    expect(missing.textContent).toMatch(/4\s*facts wait for your yes/);
    expect(missing.textContent).toMatch(/2\s*skills have no level yet/);
    expect(missing.textContent).toMatch(/4\s*pieces are held/);
    // Waiting is under More on a phone; Home takes you there in one tap.
    expect(screen.getByRole("link", { name: "See everything that waits for your yes" }).getAttribute("href")).toBe("#/waiting");
    // Unknown is never "no".
    expect(document.body.textContent).not.toMatch(/\bno skills\b/i);
  });

  it("names facts and suggestions apart, so its count adds up to Waiting's (PANT-4039)", async () => {
    fakeServer({ "/api/status": { body: { twin: { ...STATUS, suggestionsWaiting: 1 } } }, "/api/facts": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    const missing = await screen.findByRole("list", { name: "What is missing" });
    expect(missing.textContent).toMatch(/4\s*facts wait for your yes/);
    expect(missing.textContent).toMatch(/1\s*suggestion waits for your yes/);
  });

  it("offers Waiting when only a suggestion waits", async () => {
    fakeServer({ "/api/status": { body: { twin: { ...STATUS, factsConfirmed: 9, skillsWithLevel: 6, heldEvidence: 0, held: {}, suggestionsWaiting: 2 } } }, "/api/facts": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    const missing = await screen.findByRole("list", { name: "What is missing" });
    expect(missing.textContent).toMatch(/2\s*suggestions wait for your yes/);
    expect(missing.textContent).not.toMatch(/Nothing waits/);
    expect(screen.getByRole("link", { name: "See everything that waits for your yes" }).getAttribute("href")).toBe("#/waiting");
  });

  it("says how many more facts wait than its short list shows, with a way to Waiting", async () => {
    fakeServer({ "/api/status": { body: { twin: { ...STATUS, factsConfirmed: 3 } } }, "/api/facts": waitingFacts([1, 2, 3, 4, 5].map((id) => fact(id, `Made-up skill ${id}`))) });
    render(<Home onSessionEnded={() => {}} />);
    const list = await screen.findByRole("list", { name: "Facts waiting for your yes" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByRole("link", { name: "and 1 more fact in Waiting" }).getAttribute("href")).toBe("#/waiting");
  });

  it("says no more when its list shows every fact that waits", async () => {
    fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts([1, 2, 3, 4].map((id) => fact(id, `Made-up skill ${id}`))) });
    render(<Home onSessionEnded={() => {}} />);
    await screen.findByRole("list", { name: "Facts waiting for your yes" });
    expect(screen.queryByRole("link", { name: /more facts? in Waiting/ })).toBeNull();
  });

  it("asks for nothing that is not missing", async () => {
    fakeServer({ "/api/status": { body: { twin: { ...STATUS, factsConfirmed: 9, skillsWithLevel: 6, heldEvidence: 0, held: {} } } }, "/api/facts": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    const missing = await screen.findByRole("list", { name: "What is missing" });
    expect(missing.textContent).toMatch(/Nothing waits for you/);
    expect(screen.queryByRole("link", { name: "See everything that waits for your yes" })).toBeNull();
  });

  it("does not count a fact the owner denied as waiting for a yes (PANT-4037)", async () => {
    fakeServer({ "/api/status": { body: { twin: { ...STATUS, factsDenied: 1 } } }, "/api/facts": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    const missing = await screen.findByRole("list", { name: "What is missing" });
    expect(missing.textContent).toMatch(/3\s*facts wait for your yes/);
  });

  it("offers a question to try, which opens Talk with it in the box", async () => {
    fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    const card = await screen.findByRole("region", { name: "Try a question" });
    const link = within(card).getByRole("link", { name: /What am I best at, and what shows it\?/ });
    expect(link.getAttribute("href")).toBe(`#/talk?ask=${encodeURIComponent("What am I best at, and what shows it?")}`);
    expect(card.textContent).toMatch(/links to where it came from/);
  });

  it("lists four first steps, ticks what is done, and links what is not", async () => {
    const NONE = { model: null, here: {} };
    fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts(), "/api/model": { body: NONE }, "/api/chats": { body: { items: [], next: null } } });
    render(<Home onSessionEnded={() => {}} />);
    const steps = await screen.findByRole("list", { name: "First steps" });
    const items = within(steps).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["Done Add a file", "Done Say yes to a fact", "Choose who thinks with your twin", "Ask your twin something"]);
    expect(within(steps).getByRole("link", { name: "Choose who thinks with your twin" }).getAttribute("href")).toBe("#/settings");
    expect(within(steps).getByRole("link", { name: "Ask your twin something" }).getAttribute("href")).toMatch(/^#\/talk\?ask=/);
    expect(screen.getByRole("region", { name: "First steps" }).textContent).toMatch(/2 of 4 done/);
  });

  it("shows a step it could not check as still to do: unknown is never no", async () => {
    fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts(), "/api/model": { status: 500, body: { error: { code: "failed", message: "x" } } } });
    render(<Home onSessionEnded={() => {}} />);
    const steps = await screen.findByRole("list", { name: "First steps" });
    expect(within(steps).getByRole("link", { name: "Choose who thinks with your twin" })).toBeTruthy();
    expect(within(steps).getByRole("link", { name: "Ask your twin something" })).toBeTruthy();
  });

  it("drops the first steps once all four are done, and keeps the question", async () => {
    const MODEL = { model: { provider: "ollama", model: "made-up:8b" }, here: {} };
    fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts(), "/api/model": { body: MODEL }, "/api/chats": { body: { items: [{ id: "c1" }], next: null } } });
    render(<Home onSessionEnded={() => {}} />);
    await screen.findByRole("region", { name: "Try a question" });
    // Both reads have answered once the counts show and a tick of the event loop has passed.
    await screen.findByRole("list", { name: "In your twin" });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("region", { name: "First steps" })).toBeNull();
  });

  it("with no twin yet, starts first run: a name, or a look at a made-up one", async () => {
    fakeServer({ "/api/status": { body: { twin: null } } });
    render(<Home onSessionEnded={() => {}} />);
    expect(await screen.findByLabelText("What are you called?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Look at a made-up one first" })).toBeTruthy();
  });

  it("says an empty twin knows nothing yet", async () => {
    fakeServer({ "/api/status": { body: { twin: { ...STATUS, skills: 0, skillsWithLevel: 0, facts: 0, factsConfirmed: 0, evidence: 0, ownPassages: 0, heldEvidence: 0, held: {} } } }, "/api/facts": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    expect(await screen.findByRole("region", { name: "Empty" })).toBeTruthy();
  });

  it("says when a newer Sosia wrote the twin", async () => {
    fakeServer({ "/api/status": { status: 409, body: { error: { code: "newer_format", message: "This twin was written by a newer Sosia." } } } });
    render(<Home onSessionEnded={() => {}} />);
    expect(await screen.findByRole("region", { name: "Newer format" })).toBeTruthy();
  });

  it("marks a copy as GigRadar's", async () => {
    fakeServer({ "/api/status": { body: { twin: { ...STATUS, mode: "mirror" } } }, "/api/facts": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    expect(await screen.findByRole("region", { name: "GigRadar owns this" })).toBeTruthy();
  });

  it("hands an ended session up", async () => {
    fakeServer({ "/api/status": { status: 401, body: { error: { code: "session_ended", message: "Start Sosia again." } } } });
    const ended = vi.fn();
    render(<Home onSessionEnded={ended} />);
    await vi.waitFor(() => expect(ended).toHaveBeenCalledOnce());
  });

  it("shows record text that looks like HTML as text, in the list and in its source", async () => {
    const name = '<img src=x onerror="window.pwned=1"><b>Brazing</b>';
    fakeServer({
      "/api/status": { body: { twin: STATUS } },
      "/api/facts": waitingFacts([fact(3, name, { summary: "<script>alert(1)</script>" })]),
      "/api/open": { body: { link: "sosia:fact/3", visibility: "private", withdrawn: false, fact: { node: { id: 3, kind: "skill", name, summary: "<script>alert(1)</script>" }, evidence: [{ id: 40, sourceKind: "transcript", source: "circleback:7", passage: "<i>said</i> on a call", createdAt: "2026-10-01" }] } } },
    });
    render(<Home onSessionEnded={() => {}} />);
    const open = await screen.findByRole("button", { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) });
    await userEvent.click(open);
    const source = await screen.findByRole("complementary", { name: "Source" });
    expect(within(source).getByText(name)).toBeTruthy();
    expect(within(source).getByText("<i>said</i> on a call")).toBeTruthy();
    expect(document.querySelector("img[src='x'], b, script, i")).toBeNull();
    expect((window as unknown as { pwned?: number }).pwned).toBeUndefined();
  });
});

describe("home: five cards about how you sound (vt-06)", () => {
  const card = { card: 1, to: "A made-up friend", versions: ["One.", "Two."], test: false, later: false, typing: null };
  const round = (answered: number, ended = false) => ({
    round: 1,
    way: "hand",
    ended,
    hand: ended ? [] : [card],
    answered: Array.from({ length: answered }, (_, i) => ({ ...card, card: i + 2, answer: "first", words: null, round: 1 })),
    undo: false,
    waiting: 3,
  });
  const home = (voice: unknown) => fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts(), "/api/voice/round": { body: voice } });

  it("with cards waiting, offers five short cards", async () => {
    home({ round: null, waiting: 7 });
    render(<Home onSessionEnded={() => {}} />);
    const section = await screen.findByRole("region", { name: "How you sound" });
    expect(section.textContent).toMatch(/Five short cards about how you sound, about a minute/);
    expect(within(section).getByRole("link", { name: "Start" }).getAttribute("href")).toBe("#/voice");
  });

  it("in the middle of a round, says where the owner stopped", async () => {
    home(round(2));
    render(<Home onSessionEnded={() => {}} />);
    const section = await screen.findByRole("region", { name: "How you sound" });
    expect(section.textContent).toMatch(/You stopped at card 3 of 5\. It is as you left it\./);
    expect(within(section).getByRole("link", { name: "Go on" })).toBeTruthy();
  });

  it("with no cards, shows nothing about cards", async () => {
    for (const voice of [{ round: null, waiting: 0 }, { ...round(5, true), waiting: 0 }]) {
      const { calls } = home(voice);
      const { unmount } = render(<Home onSessionEnded={() => {}} />);
      await screen.findByRole("list", { name: "In your twin" });
      await vi.waitFor(() => expect(calls.some((c) => c.url.pathname === "/api/voice/round")).toBe(true));
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.queryByRole("region", { name: "How you sound" })).toBeNull();
      expect(document.body.textContent).not.toMatch(/card/i);
      unmount();
    }
  });
});
