// Waiting as rows, and a key for each button (PANT-4398). All names are made up.
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Waiting } from "../screens/Waiting.tsx";
import { readRoute, waitingCardHref } from "../route.ts";
import { fact, fakeServer, STATUS, type Routes } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const page = (items: unknown[]) => ({ body: { items, next: null } });
const suggestion = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "suggestion",
  link: `sosia:suggestion/${id}`,
  kind: "skill",
  label: name,
  date: "2026-11-01",
  from: "sosia:evidence/7",
  held: null,
  passage: `Did ${name.toLowerCase()} for the club.`,
  place: null,
  change: { do: "fact", kind: "skill", name },
  against: [],
  ...extra,
});
const THREE = [suggestion(5, "Wheel truing"), suggestion(6, "Rim taping"), suggestion(7, "Spoke lacing")];

function serve(extra: Routes = {}, mode = "own") {
  return fakeServer({
    "/api/status": { body: { twin: { ...STATUS, mode } } },
    "/api/facts": page([]),
    "/api/waiting": page(THREE),
    "/api/suggestions/accept": (url, init) => ({ body: { id: JSON.parse(String(init.body)).id, state: "yes", fact: "sosia:fact/1", refused: [] } }),
    "/api/suggestions/refuse": (url, init) => ({ body: { id: JSON.parse(String(init.body)).id, state: "no" } }),
    "/api/suggestions/take-back": (url, init) => ({ body: { id: JSON.parse(String(init.body)).id, state: "waiting" } }),
    ...extra,
  });
}

const item = (name: string) => screen.getByRole("listitem", { name });
const opened = () => screen.findByRole("heading", { level: 1, name: "3 things wait for your yes" });

describe("keys on Waiting", () => {
  it("shows each button's key, and keeps the button's name", async () => {
    serve();
    render(<Waiting onSessionEnded={() => {}} />);
    await opened();
    expect(screen.getByText(/^Keys:/)).toBeTruthy();
    const yes = within(item("Wheel truing")).getByRole("button", { name: "Yes, Wheel truing" });
    expect(yes.getAttribute("aria-keyshortcuts")).toBe("y");
    expect(within(yes).getByText("Y").getAttribute("aria-hidden")).toBe("true");
    expect(within(item("Wheel truing")).getByRole("button", { name: "No, Wheel truing" }).getAttribute("aria-keyshortcuts")).toBe("n");
    expect(within(item("Wheel truing")).getByRole("button", { name: "Change it first, Wheel truing" }).getAttribute("aria-keyshortcuts")).toBe("c");
  });

  it("says yes and no with Y and N, and goes on to the next one after each", async () => {
    const { calls } = serve();
    render(<Waiting onSessionEnded={() => {}} />);
    await opened();
    within(item("Wheel truing")).getByRole("button", { name: "Yes, Wheel truing" }).focus();
    await userEvent.keyboard("y");
    expect(await within(item("Wheel truing")).findByText(/on your record now/)).toBeTruthy();
    expect(within(item("Rim taping")).getByRole("button", { name: "Yes, Rim taping" })).toBe(document.activeElement);
    await userEvent.keyboard("n");
    expect(await within(item("Rim taping")).findByText(/will not be suggested again/)).toBeTruthy();
    expect(within(item("Spoke lacing")).getByRole("button", { name: "Yes, Spoke lacing" })).toBe(document.activeElement);
    const sent = calls.filter((call) => call.url.pathname.startsWith("/api/suggestions/")).map((call) => [call.url.pathname, JSON.parse(String(call.init.body)).id]);
    expect(sent).toEqual([
      ["/api/suggestions/accept", 5],
      ["/api/suggestions/refuse", 6],
    ]);
  });

  it("moves with J and K without deciding anything, and U takes a yes back", async () => {
    const { calls } = serve();
    render(<Waiting onSessionEnded={() => {}} />);
    await opened();
    within(item("Wheel truing")).getByRole("button", { name: "Yes, Wheel truing" }).focus();
    await userEvent.keyboard("j");
    expect(within(item("Rim taping")).getByRole("button", { name: "Yes, Rim taping" })).toBe(document.activeElement);
    await userEvent.keyboard("{ArrowDown}");
    expect(within(item("Spoke lacing")).getByRole("button", { name: "Yes, Spoke lacing" })).toBe(document.activeElement);
    await userEvent.keyboard("kk");
    expect(within(item("Wheel truing")).getByRole("button", { name: "Yes, Wheel truing" })).toBe(document.activeElement);
    expect(calls.some((call) => call.url.pathname.startsWith("/api/suggestions/"))).toBe(false);
    await userEvent.keyboard("y");
    await within(item("Wheel truing")).findByText(/on your record now/);
    await userEvent.keyboard("k");
    expect(within(item("Wheel truing")).getByRole("button", { name: "Take it back, Wheel truing" })).toBe(document.activeElement);
    await userEvent.keyboard("u");
    expect(await within(item("Wheel truing")).findByRole("button", { name: "Yes, Wheel truing" })).toBeTruthy();
  });

  it("opens Change it first with C, and letters typed there stay in the field", async () => {
    const { calls } = serve();
    render(<Waiting onSessionEnded={() => {}} />);
    await opened();
    within(item("Wheel truing")).getByRole("button", { name: "Yes, Wheel truing" }).focus();
    await userEvent.keyboard("c");
    const name = within(item("Wheel truing")).getByLabelText("Name");
    expect(name).toBe(document.activeElement);
    await userEvent.keyboard(" yny");
    expect((name as HTMLInputElement).value).toBe("Wheel truing yny");
    expect(calls.some((call) => call.url.pathname.startsWith("/api/suggestions/"))).toBe(false);
  });

  it("offers yes and no on the owner's own answer, and nothing to reword (so-24)", async () => {
    serve({ "/api/waiting": page([suggestion(5, "Loom board, outcomes", { change: { do: "facet", kind: "project", name: "Loom board", facet: "outcomes", value: "It saved 3 hours." }, passage: "It saved 3 hours." })]) });
    render(<Waiting onSessionEnded={() => {}} />);
    await screen.findByRole("heading", { level: 1, name: "One thing waits for your yes" });
    const card = within(item("Loom board, outcomes"));
    expect(card.getByText(/It saved 3 hours/)).toBeTruthy();
    card.getByRole("button", { name: "Yes, Loom board, outcomes" }).focus();
    expect(card.queryByRole("button", { name: /Change it first/ })).toBeNull();
    await userEvent.keyboard("c");
    expect(screen.queryByRole("form")).toBeNull();
    await userEvent.keyboard("y");
    expect(await card.findByText(/on your record now/)).toBeTruthy();
  });

  it("ignores a key with Ctrl or Meta held", async () => {
    const { calls } = serve();
    render(<Waiting onSessionEnded={() => {}} />);
    await opened();
    within(item("Wheel truing")).getByRole("button", { name: "Yes, Wheel truing" }).focus();
    await userEvent.keyboard("{Control>}y{/Control}{Meta>}n{/Meta}");
    expect(calls.some((call) => call.url.pathname.startsWith("/api/suggestions/"))).toBe(false);
  });

  it("never says yes or no to one after another while a key is held, but still moves", async () => {
    const { calls } = serve();
    render(<Waiting onSessionEnded={() => {}} />);
    await opened();
    const yes = within(item("Wheel truing")).getByRole("button", { name: "Yes, Wheel truing" });
    yes.focus();
    // A held key: the first keydown, then repeats.
    await userEvent.keyboard("y");
    await within(item("Wheel truing")).findByText(/on your record now/);
    const next = within(item("Rim taping")).getByRole("button", { name: "Yes, Rim taping" });
    expect(next).toBe(document.activeElement);
    expect(fireEvent.keyDown(next, { key: "Enter", repeat: true })).toBe(false);
    for (const key of ["y", "n", "c"]) fireEvent.keyDown(next, { key, repeat: true });
    // The browser's own held keys still go on.
    for (const key of ["Tab", "PageDown", "PageUp", " "]) expect(fireEvent.keyDown(next, { key, repeat: true })).toBe(true);
    expect(within(item("Rim taping")).queryByLabelText("Name")).toBeNull();
    fireEvent.keyDown(next, { key: "j", repeat: true });
    expect(within(item("Spoke lacing")).getByRole("button", { name: "Yes, Spoke lacing" })).toBe(document.activeElement);
    const sent = calls.filter((call) => call.url.pathname.startsWith("/api/suggestions/")).map((call) => call.url.pathname);
    expect(sent).toEqual(["/api/suggestions/accept"]);
  });

  it("takes any key, even a quote mark, without an error", async () => {
    const { calls } = serve();
    render(<Waiting onSessionEnded={() => {}} />);
    await opened();
    within(item("Wheel truing")).getByRole("button", { name: "Yes, Wheel truing" }).focus();
    // React reports an error thrown in a handler on window, not to the caller.
    const errors: unknown[] = [];
    const caught = (event: ErrorEvent) => {
      errors.push(event.error);
      event.preventDefault();
    };
    window.addEventListener("error", caught);
    try {
      for (const key of ['"', "\\", "]", "'"]) fireEvent.keyDown(document.activeElement!, { key });
    } finally {
      window.removeEventListener("error", caught);
    }
    expect(errors).toEqual([]);
    expect(calls.some((call) => call.url.pathname.startsWith("/api/suggestions/"))).toBe(false);
  });

  it("decides a fact that waits with Y and N, one at a time, even with the key held (PANT-4410)", async () => {
    const { calls } = serve({
      "/api/facts": page([fact(2, "Saddle stitching"), fact(4, "Rim taping")]),
      "/api/waiting": page([]),
      "/api/facts/yes": { body: { id: 2, state: "yes", fact: "sosia:fact/2" } },
      "/api/facts/no": { body: { id: 4, state: "no" } },
    });
    render(<Waiting onSessionEnded={() => {}} />);
    await screen.findByRole("heading", { level: 1, name: "2 things wait for your yes" });
    const yes = within(item("Saddle stitching")).getByRole("button", { name: "Yes, Saddle stitching" });
    expect(yes.getAttribute("aria-keyshortcuts")).toBe("y");
    expect(within(item("Saddle stitching")).getByRole("button", { name: "No, Saddle stitching" }).getAttribute("aria-keyshortcuts")).toBe("n");
    yes.focus();
    await userEvent.keyboard("y");
    expect(await within(item("Saddle stitching")).findByText(/on your record now/)).toBeTruthy();
    const next = within(item("Rim taping")).getByRole("button", { name: "Yes, Rim taping" });
    expect(next).toBe(document.activeElement);
    // The rest of a held Y, or a held Enter, lands on the next fact and decides nothing there.
    for (const key of ["y", "y", "n"]) fireEvent.keyDown(next, { key, repeat: true });
    expect(fireEvent.keyDown(next, { key: "Enter", repeat: true })).toBe(false);
    expect(calls.filter((call) => call.url.pathname.startsWith("/api/facts/")).map((call) => call.url.pathname)).toEqual(["/api/facts/yes"]);
    await userEvent.keyboard("n");
    expect(await within(item("Rim taping")).findByText(/will not come back/)).toBeTruthy();
    expect(calls.filter((call) => call.url.pathname.startsWith("/api/facts/")).map((call) => call.url.pathname)).toEqual(["/api/facts/yes", "/api/facts/no"]);
  });

  it("has no keys on a mirror", async () => {
    serve({}, "mirror");
    render(<Waiting onSessionEnded={() => {}} />);
    await opened();
    expect(screen.queryByText(/^Keys:/)).toBeNull();
    expect(screen.queryAllByRole("button", { name: /^Yes\b/ })).toHaveLength(0);
  });
});

describe("rows on Waiting", () => {
  it("shows the same items as rows, says once that nothing is true yet, and remembers the pick", async () => {
    serve();
    const { unmount } = render(<Waiting onSessionEnded={() => {}} />);
    await opened();
    const cards = screen.getByRole("button", { name: "Cards" });
    expect(cards.getAttribute("aria-pressed")).toBe("true");
    // The rule is said once, above every card, in either view (ap-34).
    expect(screen.getAllByText(/Nothing here is true until you say so/)).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Rows" }));
    expect(screen.getByRole("button", { name: "Rows" }).getAttribute("aria-pressed")).toBe("true");
    const list = screen.getByRole("list", { name: "Waiting for your yes" });
    expect(list.classList.contains("rows")).toBe(true);
    expect(screen.getAllByText(/Nothing here is true until you say so/)).toHaveLength(1);
    // The words it was read from still stand beside each one.
    for (const name of ["Wheel truing", "Rim taping", "Spoke lacing"]) expect(within(item(name)).getByText(new RegExp(`Did ${name.toLowerCase()}`))).toBeTruthy();
    unmount();
    render(<Waiting onSessionEnded={() => {}} />);
    await opened();
    expect(screen.getByRole("button", { name: "Rows" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the keys in rows", async () => {
    localStorage.setItem("sosia.waiting.view", "rows");
    serve();
    render(<Waiting onSessionEnded={() => {}} />);
    await opened();
    within(item("Wheel truing")).getByRole("button", { name: "Yes, Wheel truing" }).focus();
    await userEvent.keyboard("y");
    expect(await within(item("Wheel truing")).findByText(/on your record now/)).toBeTruthy();
    expect(within(item("Rim taping")).getByRole("button", { name: "Yes, Rim taping" })).toBe(document.activeElement);
  });
});

describe("a test whose words changed since they were shown", () => {
  it("sends the words it showed, shows the new ones, and the next yes is to those", async () => {
    const change = { do: "test", kind: "skill", name: "Wheel truing", level: "intermediate", test: "Shop quiz" };
    const [old, fresh] = ["Wheel truing: stays expert; the test is added as proof", "Wheel truing: goes from entry to intermediate"];
    let now = old;
    const { calls } = serve({
      "/api/waiting": () => page([suggestion(5, now, { change })]),
      "/api/suggestions/accept": (_url, init) =>
        (JSON.parse(String(init.body)) as { label?: string }).label === fresh
          ? { body: { id: 5, state: "yes", fact: "sosia:fact/1", refused: [] } }
          : { status: 409, body: { error: { code: "changed", message: `This changed since it was shown. Nothing was stored. It now says: ${fresh}.` } } },
    });
    render(<Waiting onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: `Yes, ${old}` }).then((button) => ((now = fresh), button)));
    expect((await screen.findByRole("alert")).textContent).toContain(`It now says: ${fresh}.`);
    await userEvent.click(screen.getByRole("button", { name: `Yes, ${fresh}` }));
    expect(await screen.findByText(/It is on your record now/, { selector: "p.mo-appear" })).toBeTruthy();
    const sent = calls.filter((call) => call.url.pathname === "/api/suggestions/accept").map((call) => JSON.parse(String(call.init.body)));
    expect(sent).toEqual([{ id: 5, label: old }, { id: 5, label: fresh }]);
  });

  it.each([["busy", false], ["session_ended", true]])("when the new words cannot be read (%s), the first message stays unless the session ended", async (code, ends) => {
    const change = { do: "test", kind: "skill", name: "Wheel truing", level: "intermediate", test: "Shop quiz" };
    const message = "This changed since it was shown. Nothing was stored. It now says: Wheel truing: goes to intermediate.";
    serve({
      "/api/waiting": (url) => (url.searchParams.get("after") === "s4" ? { status: ends ? 401 : 409, body: { error: { code, message: "x" } } } : page([suggestion(5, "Wheel truing", { change })])),
      "/api/suggestions/accept": { status: 409, body: { error: { code: "changed", message } } },
    });
    const ended = vi.fn();
    render(<Waiting onSessionEnded={ended} />);
    await userEvent.click(await screen.findByRole("button", { name: "Yes, Wheel truing" }));
    if (ends) return vi.waitFor(() => expect(ended).toHaveBeenCalled());
    expect((await screen.findByRole("alert")).textContent).toContain(message);
    expect(ended).not.toHaveBeenCalled();
  });
});

describe("job cards on Waiting, keyboard order, focus & timeline deep-links (rt-18)", () => {
  const mkCard = (n: number, employer: string, sugId = n * 10) => ({
    of: "employer" as const,
    employer,
    spellings: [employer],
    seen: [employer.toLowerCase()],
    sources: 2,
    lines: [
      {
        key: n.toString(16).padStart(32, "0"),
        kind: "role" as const,
        name: `Role at ${employer}`,
        ids: [sugId],
        fact: null,
        sources: 2,
        ticked: true,
        against: false,
        unplaced: false,
        from: [{ at: "2019", sources: 2 }],
        to: [{ at: "2022", sources: 2 }],
        places: [{ link: `sosia:document/${n}#line=1`, name: `paper-${n}.txt, line 1`, passage: `Worked at ${employer}.` }],
      },
    ],
  });

  it("parses #/waiting?card=s41 and builds waitingCardHref(41)", () => {
    expect(waitingCardHref(41)).toBe("#/waiting?card=s41");
    expect(readRoute("#/waiting?card=s41")).toEqual({ screen: "waiting", card: 41 });
    expect(readRoute("#/waiting?card=bad")).toEqual({ screen: "waiting" });
    expect(readRoute("#/waiting")).toEqual({ screen: "waiting" });
  });

  it("shows at most 3 job cards, supports Next three, That is enough for now, SourcePanel Escape focus return, and Yes focus to receipt", async () => {
    const user = userEvent.setup();
    const { calls } = serve({
      "/api/waiting": page([]),
      "/api/career-cards": {
        body: {
          cards: [mkCard(1, "Alder Rail"), mkCard(2, "Birch Works"), mkCard(3, "Cedar Dock"), mkCard(4, "Overflow Co")],
          more: true,
        },
      },
      "/api/career-cards/next": {
        body: { cards: [mkCard(4, "Dune Forge")], more: false },
      },
      "/api/open": {
        body: {
          link: "sosia:document/1#line=1",
          name: "paper-1.txt",
          date: "2026-06-01T09:00:00Z",
          lineCount: 3,
          lines: [{ line: 1, text: "Worked at Alder Rail.", here: true }],
        },
      },
    });

    render(<Waiting onSessionEnded={() => {}} />);
    // At most 3 job cards rendered even if server returned 4
    expect(await screen.findByRole("heading", { level: 2, name: "Alder Rail" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Birch Works" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Cedar Dock" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Overflow Co" })).toBeNull();

    // Open source from card 1 -> Open the paper -> SourcePanel -> Escape returns focus to opener
    await user.click(screen.getByRole("button", { name: "Source 1: paper-1.txt, line 1" }));
    const openPaper = screen.getByRole("button", { name: "Open the paper" });
    openPaper.focus();
    await user.keyboard("{Enter}");
    const panel = await screen.findByRole("complementary", { name: "Source" });
    expect(await within(panel).findByText("Worked at Alder Rail.")).toBeTruthy();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Source" })).toBeNull();
    expect(document.activeElement).toBe(openPaper);

    // Next three sends seen keys and focuses first new card heading
    await user.click(screen.getByRole("button", { name: "Next three" }));
    const duneHeading = await screen.findByRole("heading", { level: 2, name: "Dune Forge" });
    expect(document.activeElement).toBe(duneHeading);
    const nextCall = calls.find((c) => c.url.pathname === "/api/career-cards/next")!;
    expect(JSON.parse(String(nextCall.init.body))).toEqual({ seen: ["alder rail", "birch works", "cedar dock"] });

    // That is enough for now pauses cleanly
    await user.click(screen.getByRole("button", { name: "That is enough for now" }));
    expect(screen.getByText(/Paused here/)).toBeTruthy();
  });

  it("deep-link card=41 places the linked card first with timeline lead and focuses its heading", async () => {
    serve({
      "/api/waiting": page([]),
      "/api/career-cards": (url) => {
        if (url.searchParams.get("suggestion") === "41") {
          return { body: { card: mkCard(5, "Elm Glass", 41) } };
        }
        return { body: { cards: [mkCard(1, "Alder Rail"), mkCard(2, "Birch Works"), mkCard(3, "Cedar Dock")], more: true } };
      },
    });

    render(<Waiting card={41} onSessionEnded={() => {}} />);
    const elmHeading = await screen.findByRole("heading", { level: 2, name: "Elm Glass" });
    expect(document.activeElement).toBe(elmHeading);
    expect(screen.getByText("Opened from your timeline")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to timeline" }).getAttribute("href")).toBe("#/timeline");
    // Total cards still capped at 3: Elm Glass, Alder Rail, Birch Works
    const jobSection = screen.getByRole("region", { name: "Job cards" });
    const h2s = within(jobSection).getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(h2s).toEqual(["Elm Glass", "Alder Rail", "Birch Works"]);
  });

  it("shows answered-meanwhile status banner focused when card=41 returns 404, followed by normal cards", async () => {
    serve({
      "/api/waiting": page([]),
      "/api/career-cards": (url) => {
        if (url.searchParams.get("suggestion") === "41") {
          return { status: 404, body: { error: { code: "not_found", message: "Gone." } } };
        }
        return { body: { cards: [mkCard(1, "Alder Rail")], more: false } };
      },
    });

    render(<Waiting card={41} onSessionEnded={() => {}} />);
    const banner = await screen.findByText("This was already answered. Here are the cards still waiting.");
    expect(document.activeElement).toBe(banner);
    expect(screen.getByRole("heading", { level: 2, name: "Alder Rail" })).toBeTruthy();
  });

  it("never calls /api/career-cards and shows no write controls on a mirror", async () => {
    const { calls } = serve({ "/api/waiting": page([]) }, "mirror");
    render(<Waiting onSessionEnded={() => {}} />);
    await screen.findByRole("heading", { level: 1 });
    expect(calls.some((c) => c.url.pathname === "/api/career-cards")).toBe(false);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Yes/ })).toBeNull();
  });

  it("refreshes the card in-place when a Question is answered, keeps the Question Undo receipt, and restores on Undo", async () => {
    const user = userEvent.setup();
    let answered = false;
    const datesQ = {
      print: "1".repeat(32),
      question: "q".repeat(32),
      kind: "dates" as const,
      choices: [
        { choice: "s1", label: "2008", sources: [{ link: "sosia:document/1#line=1", name: "a.txt", passage: "Started 2008." }] },
        { choice: "s2", label: "2009", sources: [{ link: "sosia:document/2#line=1", name: "b.txt", passage: "Started 2009." }] },
      ],
    };
    const buildCard = () => ({
      of: "employer" as const,
      employer: "Gullwing Ferries",
      spellings: ["Gullwing Ferries"],
      seen: ["gullwing ferries"],
      sources: 2,
      lines: [
        {
          key: answered ? "9".repeat(32) : "1".repeat(32),
          kind: "role" as const,
          name: "Night dispatch lead",
          ids: [10, 11],
          fact: null,
          sources: 2,
          ticked: answered,
          against: false,
          unplaced: false,
          from: answered ? [{ at: "2009", sources: 1 }] : [{ at: "2008", sources: 1 }, { at: "2009", sources: 1 }],
          to: [{ at: "2011", sources: 2 }],
          places: [{ link: "sosia:document/1#line=1", name: "a.txt, line 1", passage: "Night dispatch lead." }],
          ...(answered ? {} : { question: datesQ.question, questions: [datesQ] }),
        },
        {
          key: "2".repeat(32),
          kind: "role" as const,
          name: "Systems developer",
          ids: [12],
          fact: null,
          sources: 2,
          ticked: true,
          against: false,
          unplaced: false,
          from: [{ at: "2019", sources: 2 }],
          to: [{ at: "2022", sources: 2 }],
          places: [{ link: "sosia:document/2#line=1", name: "b.txt, line 1", passage: "Systems developer." }],
        },
      ],
    });

    serve({
      "/api/waiting": page([]),
      "/api/career-cards": (url) => {
        if (url.searchParams.has("suggestion")) return { body: { card: buildCard() } };
        return { body: { cards: [buildCard()], more: false } };
      },
      "/api/career-cards/answer-question": (_url, init) => {
        const body = JSON.parse(String(init.body)) as { takeBack?: boolean };
        answered = !body.takeBack;
        return { body: { print: datesQ.print, state: body.takeBack ? "undone" : "answered" } };
      },
    });

    render(<Waiting onSessionEnded={() => {}} />);
    expect(await screen.findByRole("button", { name: "Yes to 1 line" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Night dispatch lead" })).toBeNull();

    // Answer the dates question -> card refreshes live WITHOUT page reload!
    await user.click(screen.getByRole("button", { name: "Choose 2009" }));
    expect(await screen.findByRole("checkbox", { name: "Night dispatch lead" })).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Night dispatch lead" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("button", { name: "Yes to 2 lines" })).toBeTruthy();
    expect(screen.getByText("Saved: 2009")).toBeTruthy();

    // Click Undo on the persisted Question receipt -> restores disputed question live!
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: "Choose 2008" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yes to 1 line" })).toBeTruthy();
    expect(screen.getByText("Undone. Everything is back as it was.")).toBeTruthy();
  });

  it("shows empty state with one-source plain link and suppresses legacy tabs/legend when no legacy items wait", async () => {
    serve({
      "/api/waiting": page([]),
      "/api/career-cards": { body: { cards: [], more: false, oneSource: 180 } },
    });

    render(<Waiting onSessionEnded={() => {}} />);
    expect(await screen.findByText("Nothing asks for you.")).toBeTruthy();
    const link = screen.getByRole("link", { name: "180 lines have one source so far" });
    expect(link.getAttribute("href")).toBe("#/record?view=facts&sort=proof");
    // Legacy chrome is suppressed when no legacy waiting items exist
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByText(/Nothing here is true until you say so/)).toBeNull();
  });

  it("surfaces the server 403 paired-device message when /api/career-cards is forbidden", async () => {
    serve({
      "/api/waiting": page([]),
      "/api/career-cards": {
        status: 403,
        body: { error: { code: "forbidden", message: "This paired device can only read. Answer cards on the main computer." } },
      },
    });

    render(<Waiting onSessionEnded={() => {}} />);
    expect(await screen.findByText("This paired device can only read. Answer cards on the main computer.")).toBeTruthy();
  });

  it("scopes card tick localStorage by twinId so two twins on the same origin do not collide", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    serve({
      "/api/status": { body: { twin: { ...STATUS, mode: "own", twinId: "twin-alpha" } } },
      "/api/waiting": page([]),
      "/api/career-cards": { body: { cards: [mkCard(1, "Alder Rail")], more: false } },
    });

    const first = render(<Waiting onSessionEnded={() => {}} />);
    const cb = (await screen.findByRole("checkbox", { name: "Role at Alder Rail" })) as HTMLInputElement;
    await user.click(cb);
    expect(cb.checked).toBe(false);
    first.unmount();

    // Switch to a second twin on the same origin -> ticks from twin-alpha do NOT bleed into twin-beta!
    serve({
      "/api/status": { body: { twin: { ...STATUS, mode: "own", twinId: "twin-beta" } } },
      "/api/waiting": page([]),
      "/api/career-cards": { body: { cards: [mkCard(1, "Alder Rail")], more: false } },
    });
    render(<Waiting onSessionEnded={() => {}} />);
    const cb2 = (await screen.findByRole("checkbox", { name: "Role at Alder Rail" })) as HTMLInputElement;
    expect(cb2.checked).toBe(true);
    expect(screen.queryByText("Your ticks from earlier are still here.")).toBeNull();
    localStorage.clear();
  });
});
