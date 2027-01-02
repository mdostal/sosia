// Home: what is in the twin, and what is missing. All names are made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Home } from "../screens/Home.tsx";
import { fakeServer, fact, STATUS, openedFact } from "./fake-server.ts";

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
    expect(within(line).getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("#/settings#who");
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
    fakeServer({ "/api/status": { body: { twin: { ...STATUS, suggestionsWaiting: 1 } } }, "/api/facts": waitingFacts(), "/api/waiting": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    const missing = await screen.findByRole("list", { name: "What is missing" });
    expect(missing.textContent).toMatch(/4\s*facts wait for your yes/);
    expect(missing.textContent).toMatch(/1\s*suggestion waits for your yes/);
  });

  it("a level that is not shown is never called one that is not there", async () => {
    const waits = waitingFacts([fact(1, "Ash glazing", { levelNotShown: true }), fact(2, "Knot tying")]);
    fakeServer({ "/api/status": { body: { twin: { ...STATUS, skills: 6, skillsWithLevel: 4, levelsNotShown: 1 } } }, "/api/facts": waits });
    render(<Home onSessionEnded={() => {}} />);
    expect((await screen.findByRole("list", { name: "What is missing" })).textContent).toMatch(/1\s*skill has no level yet/);
    const list = await screen.findByRole("list", { name: "Waiting for your yes" });
    expect(list.textContent).toContain("level not shown");
    expect(list.textContent).toContain("level not set");
  });

  it("offers Waiting when only a suggestion waits", async () => {
    fakeServer({ "/api/status": { body: { twin: { ...STATUS, factsConfirmed: 9, skillsWithLevel: 6, heldEvidence: 0, held: {}, suggestionsWaiting: 2 } } }, "/api/facts": waitingFacts(), "/api/waiting": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    const missing = await screen.findByRole("list", { name: "What is missing" });
    expect(missing.textContent).toMatch(/2\s*suggestions wait for your yes/);
    expect(missing.textContent).not.toMatch(/Nothing waits/);
    expect(screen.getByRole("link", { name: "See everything that waits for your yes" }).getAttribute("href")).toBe("#/waiting");
  });

  it("says how many more facts wait than its short list shows, with a way to Waiting", async () => {
    fakeServer({ "/api/status": { body: { twin: { ...STATUS, factsConfirmed: 3 } } }, "/api/facts": waitingFacts([1, 2, 3, 4, 5].map((id) => fact(id, `Made-up skill ${id}`))) });
    render(<Home onSessionEnded={() => {}} />);
    const list = await screen.findByRole("list", { name: "Waiting for your yes" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByRole("link", { name: "and 1 more waits for your yes" }).getAttribute("href")).toBe("#/waiting");
  });

  it("says no more when its list shows every fact that waits", async () => {
    fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts([1, 2, 3, 4].map((id) => fact(id, `Made-up skill ${id}`))) });
    render(<Home onSessionEnded={() => {}} />);
    await screen.findByRole("list", { name: "Waiting for your yes" });
    expect(screen.queryByRole("link", { name: /more waits? for your yes/ })).toBeNull();
  });

  it("opens the record of what each count counts (PANT-4401)", async () => {
    fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": waitingFacts() });
    render(<Home onSessionEnded={() => {}} />);
    const counts = await screen.findByRole("list", { name: "In your twin" });
    const tiles = within(counts).getAllByRole("link");
    expect(tiles.map((a) => a.getAttribute("href"))).toEqual(["#/record?view=facts", "#/record?view=technologies", "#/record?view=evidence", "#/record?view=recordings"]);
    expect(tiles.map((a) => a.textContent)).toEqual([
      "9 facts5 confirmed by youSee them →",
      "6 skills4 with a levelSee them →",
      "12 pieces of evidenceSee them →",
      "7 passages in your own wordsSee them →",
    ]);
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
    expect(items.map((li) => li.textContent)).toEqual(["Add a file, done", "Say yes to a fact, done", "Choose who thinks with your twin", "Ask your twin something"]);
    expect(within(steps).getByRole("link", { name: "Choose who thinks with your twin" }).getAttribute("href")).toBe("#/settings#who");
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
      "/api/opened/3": { body: openedFact(3, name, { summary: "<script>alert(1)</script>" }, { numbered: [{ n: 1, link: "sosia:evidence/40", name: null, passage: "<i>said</i> on a call", also: [] }] }) },
    });
    render(<Home onSessionEnded={() => {}} />);
    const open = await screen.findByRole("button", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
    await userEvent.click(open);
    const source = await screen.findByRole("complementary", { name: "Opened" });
    expect(await within(source).findByText(name)).toBeTruthy();
    await userEvent.click(await within(source).findByRole("button", { name: /^1 ?Paper/ }));
    expect(within(source).getByText("<i>said</i> on a call")).toBeTruthy();
    expect(document.querySelector("img[src='x'], b, script, i")).toBeNull();
    expect((window as unknown as { pwned?: number }).pwned).toBeUndefined();
  });
});

describe("home: what waits for your yes (PANT-4401)", () => {
  const suggestion = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: "suggestion",
    link: `sosia:suggestion/${id}`,
    kind: "skill",
    label: name,
    date: "2026-11-01",
    from: "sosia:evidence/7",
    fromName: null,
    held: null,
    passage: `Did ${name.toLowerCase()} for the club.`,
    place: null,
    change: { do: "fact", kind: "skill", name },
    against: [],
    ...extra,
  });
  const HELD = suggestion(1, "Held one", { label: null, held: "private", change: null, passage: null });
  const PROPOSAL = suggestion(2, "Merge two names", { type: "proposal", change: null });
  const DISPUTED = suggestion(3, "Wheel truing", { against: [{ link: "sosia:evidence/9", stance: "denies", says: "Never trued one.", held: null, suggestion: null, source: null, sourceName: null }] });
  const READY = suggestion(4, "Spoke lacing");
  const twin = (extra: Record<string, unknown> = {}) => ({ ...STATUS, factsConfirmed: 7, suggestionsWaiting: 4, ...extra });
  const serve = (status: Record<string, unknown> = twin(), more: Record<string, unknown> = {}) =>
    fakeServer({
      "/api/status": { body: { twin: status } },
      "/api/facts": waitingFacts([fact(10, "Brazing"), fact(11, "Lugged frames")]),
      "/api/waiting": waitingFacts([HELD, PROPOSAL, DISPUTED, READY]),
      ...more,
    });
  const rows = (list: HTMLElement) => within(list).getAllByRole("listitem");

  it("lists the ones ready to decide first, each with its Yes and No, and the rest after", async () => {
    serve();
    render(<Home onSessionEnded={() => {}} />);
    const list = await screen.findByRole("list", { name: "Waiting for your yes" });
    const items = rows(list);
    expect(items.map((li) => li.querySelector(".fact-name")!.textContent)).toEqual(["Spoke lacing", "Brazing", "Lugged frames", "A suggestion from a held recording", "Merge two names"]);
    for (const [i, name] of ["Spoke lacing", "Brazing", "Lugged frames"].entries()) {
      expect(within(items[i]!).getByRole("button", { name: `Yes, ${name}` })).toBeTruthy();
      expect(within(items[i]!).getByRole("button", { name: `No, ${name}` })).toBeTruthy();
    }
    for (const item of items.slice(3)) {
      expect(within(item).queryByRole("button", { name: /^(Yes|No),/ })).toBeNull();
      expect(within(item).getByRole("link", { name: "Look at it" }).getAttribute("href")).toBe("#/waiting");
    }
    expect(items[3]!.textContent).toMatch(/Held: private\./);
    // Six wait in all (two facts, four suggestions); the dispute is the one the short list leaves out.
    expect(screen.getByRole("link", { name: "and 1 more waits for your yes" }).getAttribute("href")).toBe("#/waiting");
  });

  it("says yes to a fact in one press, says so, reads the counts again and goes on to the next", async () => {
    let confirmed = 7;
    const { calls } = serve(undefined, {
      "/api/status": () => ({ body: { twin: twin({ factsConfirmed: confirmed }) } }),
      "/api/facts/yes": () => {
        confirmed += 1;
        return { body: { ok: true } };
      },
    });
    render(<Home onSessionEnded={() => {}} />);
    const list = await screen.findByRole("list", { name: "Waiting for your yes" });
    await userEvent.click(within(list).getByRole("button", { name: "Yes, Brazing" }));
    const said = calls.find((c) => c.url.pathname === "/api/facts/yes")!;
    expect(JSON.parse(String(said.init.body))).toEqual({ id: 10 });
    const item = rows(list)[1]!;
    expect(await within(item).findByText(/It is on your record now/)).toBeTruthy();
    expect(within(item).getByRole("link", { name: "See it on the record" }).getAttribute("href")).toBe("#/record?open=sosia%3Afact%2F10");
    expect(within(item).queryByRole("button", { name: "Yes, Brazing" })).toBeNull();
    expect(document.activeElement).toBe(within(list).getByRole("button", { name: "Yes, Lugged frames" }));
    await vi.waitFor(() => expect(screen.getByRole("list", { name: "What is missing" }).textContent).toMatch(/1\s*fact waits for your yes/));
    expect(screen.getByRole("status").textContent).toBe("Yes, Brazing. It is on your record now.");
  });

  it("says no to a suggestion, and says it will not be suggested again", async () => {
    const { calls } = serve(undefined, { "/api/suggestions/refuse": { body: { ok: true } } });
    render(<Home onSessionEnded={() => {}} />);
    const list = await screen.findByRole("list", { name: "Waiting for your yes" });
    await userEvent.click(within(list).getByRole("button", { name: "No, Spoke lacing" }));
    expect(JSON.parse(String(calls.find((c) => c.url.pathname === "/api/suggestions/refuse")!.init.body))).toEqual({ id: 4 });
    expect(await within(rows(list)[0]!).findByText(/It will not be suggested again/)).toBeTruthy();
  });

  it("says when a yes could not be saved, and changes nothing", async () => {
    serve(undefined, { "/api/suggestions/accept": { status: 409, body: { error: { code: "busy", message: "x" } } } });
    render(<Home onSessionEnded={() => {}} />);
    const list = await screen.findByRole("list", { name: "Waiting for your yes" });
    await userEvent.click(within(list).getByRole("button", { name: "Yes, Spoke lacing" }));
    expect((await within(rows(list)[0]!).findByRole("alert")).textContent).toMatch(/Nothing was changed/);
    expect(within(rows(list)[0]!).getByRole("button", { name: "Yes, Spoke lacing" })).toBeTruthy();
  });

  it("shows a test's new words when they changed since Home opened, and sends those with the next yes", async () => {
    const row = (label: string) => ({ id: 4, type: "suggestion", link: "sosia:suggestion/4", kind: "skill", label, date: "2026-11-01", from: "https://tests.example/quiz", fromName: null, held: null, passage: "Passed.", place: null, change: { do: "test", kind: "skill", name: "Spoke lacing", level: "intermediate", test: "Shop quiz" }, against: [] });
    const [old, fresh] = ["Spoke lacing: stays expert; the test is added as proof", "Spoke lacing: goes from entry to intermediate"];
    const { calls } = serve(undefined, {
      "/api/waiting": (url: URL) => ({ body: { items: [row(url.searchParams.get("after") === "s3" ? fresh : old)], next: null } }),
      "/api/suggestions/accept": { status: 409, body: { error: { code: "changed", message: `It now says: ${fresh}.` } } },
    });
    render(<Home onSessionEnded={() => {}} />);
    const list = await screen.findByRole("list", { name: "Waiting for your yes" });
    await userEvent.click(within(list).getByRole("button", { name: `Yes, ${old}` }));
    await userEvent.click(await within(list).findByRole("button", { name: `Yes, ${fresh}` }));
    await vi.waitFor(() => expect(calls.filter((c) => c.url.pathname === "/api/suggestions/accept").map((c) => JSON.parse(String(c.init.body)))).toEqual([{ id: 4, label: old }, { id: 4, label: fresh }]));
  });

  it.each([
    ["held", { held: "may be private", label: null, change: null, passage: null }],
    ["disputed", { against: DISPUTED.against }],
  ])("keeps a yes that failed in its place, with why, when more than five wait and it is %s now", async (_what, now) => {
    const quiz = suggestion(1, "Rim taping", { change: { do: "test", kind: "skill", name: "Rim taping", level: "intermediate", test: "Shop quiz" }, against: [] });
    const others = [2, 3, 4, 5, 6].map((id) => suggestion(id, `Skill ${id}`));
    serve(twin({ suggestionsWaiting: 6 }), {
      "/api/facts": waitingFacts([]),
      "/api/waiting": (url: URL) => ({ body: { items: url.searchParams.get("after") === "s0" ? [{ ...quiz, ...now }] : [quiz, ...others], next: null } }),
      "/api/suggestions/accept": { status: 409, body: { error: { code: "changed", message: "This changed since it was shown. Nothing was stored." } } },
    });
    render(<Home onSessionEnded={() => {}} />);
    const list = await screen.findByRole("list", { name: "Waiting for your yes" });
    await userEvent.click(within(list).getByRole("button", { name: "Yes, Rim taping" }));
    expect((await within(rows(list)[0]!).findByRole("alert")).textContent).toContain("Nothing was stored.");
    expect(rows(list)).toHaveLength(5);
    expect(within(rows(list)[0]!).getByRole("link", { name: "Look at it" })).toBeTruthy();
    expect(within(rows(list)[0]!).queryByRole("button", { name: /^(Yes|No),/ })).toBeNull();
  });

  it("on GigRadar's copy, lists what waits with no Yes or No", async () => {
    serve(twin({ mode: "mirror" }));
    render(<Home onSessionEnded={() => {}} />);
    const list = await screen.findByRole("list", { name: "Waiting for your yes" });
    expect(within(list).queryAllByRole("button", { name: /^(Yes|No),/ })).toHaveLength(0);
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

describe("home in two columns (rt-87)", () => {
  const order = () => [...document.querySelectorAll(".home h2")].map((h) => h.textContent);
  const routes = {
    "/api/status": { body: { twin: { ...STATUS, suggestionsWaiting: 0 } } },
    "/api/facts": waitingFacts([fact(1, "Wheel truing")]),
    "/api/voice/round": { body: { round: null, waiting: 3 } },
    "/api/model": { body: { model: null } },
    "/api/chats": { body: { items: [] } },
  };
  const wide = (width: number) => {
    vi.stubGlobal("innerWidth", width);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width >= 1100 ? width - 250 : width - 32);
  };
  afterEach(() => vi.restoreAllMocks());

  it("what needs you stands in the second column, and is read after the first", async () => {
    wide(1440);
    fakeServer(routes);
    render(<Home onSessionEnded={() => {}} />);
    await screen.findByRole("heading", { name: "How you sound" });
    expect(document.querySelector(".home-two")).not.toBeNull();
    expect(order()).toEqual(["Try a question", "First steps", "How you sound", "In it", "What is missing", "Waiting for your yes"]);
  });

  it("on a copy of GigRadar there is no Yes and no No", async () => {
    wide(390);
    fakeServer({ ...routes, "/api/status": { body: { twin: { ...STATUS, mode: "mirror" } } } });
    render(<Home onSessionEnded={() => {}} />);
    await screen.findByRole("list", { name: "Waiting for your yes" });
    expect(document.querySelector(".home-two")).toBeNull();
    expect(screen.queryByRole("button", { name: /^(Yes|No), / })).toBeNull();
  });
});
