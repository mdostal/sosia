// Every record in view (ap-06): the record, a recording, what waits, the source panel. All names are made up.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../App.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { readRoute, recordHref } from "../route.ts";
import { expiryWords } from "../parts/dates.ts";
import { Record } from "../screens/Record.tsx";
import { Recording } from "../screens/Recording.tsx";
import { Waiting } from "../screens/Waiting.tsx";
import { fakeServer, fact, STATUS, type Routes, openedFact } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

const fresh = (score: number | null, rusty: boolean | null = null) => ({
  score,
  rusty,
  basis: score === null ? null : "last_practiced_at",
  daysSince: score === null ? null : 30,
  stabilityDays: 365,
});
const SKILLS = [
  fact(1, "Wheel truing", {
    level: "advanced",
    proof: 3,
    proofMeans: "there is something to show",
    answer: "proven",
    confirmed: true,
    confirmation: "confirmed",
    lastPracticedAt: "2026-10-01",
    fresh: fresh(0.9),
  }),
  fact(2, "Saddle stitching", {
    proof: 0,
    proofMeans: "only mentioned",
    answer: "not proven yet",
    fresh: fresh(null),
  }),
  fact(3, "Enamel badges", {
    proof: 1,
    proofMeans: "on a profile or in a document",
    answer: "withdrawn",
    withdrawn: true,
    fresh: fresh(0.1, true),
    validTo: "2019",
  }),
];
const page = (items: unknown[], next: string | null = null) => ({
  body: { items, next },
});
const proposal = (
  id: number,
  label: string | null,
  extra: Record<string, unknown> = {},
) => ({
  id,
  type: "proposal",
  link: `suggestion/${id}`,
  kind: "skill",
  label,
  date: "2026-11-01",
  from: null,
  held: null,
  passage: null,
  place: null,
  change: null,
  against: [],
  ...extra,
});
const suggestion = (
  id: number,
  name: string,
  extra: Record<string, unknown> = {},
) => ({
  ...proposal(id, name),
  type: "suggestion",
  link: `sosia:suggestion/${id}`,
  from: "sosia:evidence/7",
  passage: "Trued forty wheels for the club.",
  change: { do: "fact", kind: "skill", name },
  ...extra,
});
const OPEN_FACT = {
  link: "sosia:fact/1",
  withdrawn: false,
  fact: {
    node: {
      id: 1,
      kind: "skill",
      name: "Wheel truing",
      summary: "Trues wheels by hand.",
    },
    evidence: [
      {
        id: 7,
        sourceKind: "repo",
        source: "jig-notes",
        passage: "Trued forty wheels for the club.",
      },
    ],
    versions: [],
    edges: [],
  },
};
const HELD_WORDS = "Pick up the parcel before noon";
const SHOWN = {
  link: "sosia:recording/4",
  source: "circleback",
  date: "2026-09-02T08:00:00Z",
  held: "may be private",
  title: "Morning errand",
  url: null,
  turns: [
    {
      link: "sosia:recording/4#turn=0",
      at: "0:05",
      speaker: "Pim Arden",
      owner: true,
      text: HELD_WORDS,
    },
    {
      link: "sosia:recording/4#turn=1",
      at: "0:20",
      speaker: "Tove Rask",
      owner: false,
      text: "Noted.",
    },
  ],
};
const OPEN_TURN = {
  link: "sosia:recording/2#turn=1",
  title: "Frame shop sync",
  date: "2026-08-01T10:00:00Z",
  url: null,
  held: null,
  turns: [
    {
      at: "0:10",
      speaker: "Pim Arden",
      owner: true,
      here: false,
      text: "Morning all.",
    },
    {
      at: "0:42",
      speaker: "Pim Arden",
      owner: true,
      here: true,
      text: "I brazed the fork crown.",
    },
    {
      at: "1:03",
      speaker: "Tove Rask",
      owner: false,
      here: false,
      text: "Looks clean.",
    },
  ],
};

function opens(extra: Routes = {}): Routes {
  return {
    "/api/status": { body: { twin: STATUS } },
    "/api/facts": (url) => {
      const only = url.searchParams.get("only")?.split(",").filter(Boolean) ?? [];
      const group = url.searchParams.get("group");
      const kind = url.searchParams.get("kind");
      let items: Array<Record<string, unknown>> = [];
      if (!group && (!kind || kind.includes("skill"))) items = [...SKILLS];
      if (only.includes("not-yet")) items = items.filter((f) => !f.confirmed && !f.withdrawn && f.answer !== "withdrawn" && f.answer !== "denied by the owner");
      if (only.includes("taken-in")) items = items.filter((f) => f.state === "taken_in");
      if (only.includes("one-source")) items = items.filter((f) => f.sources === 1);
      return page(items);
    },
    "/api/opened/1": {
      body: {
        fact: { id: 1, link: "sosia:fact/1", kind: "skill", name: "Wheel truing", from: null, to: null, state: "yes", takenIn: false },
        groups: [],
        numbered: [{ n: 1, link: "sosia:evidence/7", name: "jig-notes", passage: "Trued forty wheels for the club.", also: [] }],
        held: 0,
      },
    },
    "/api/opened/5": {
      body: {
        fact: { id: 5, link: "sosia:fact/5", kind: "skill", name: "Frame brazing", from: null, to: null, state: "yes", takenIn: false },
        groups: [],
        numbered: [
          { n: 1, link: "sosia:evidence/21", name: "frame-notes", passage: "Brazed six frames.", also: [] },
          { n: 2, link: "sosia:evidence/22", name: "interview", passage: "I never brazed a frame.", against: true, also: [] },
        ],
        held: 0,
      },
    },
    "/api/open": (url) => {
      const link = url.searchParams.get("link");
      if (link === "sosia:fact/1") return { body: OPEN_FACT };
      if (link === "sosia:evidence/7")
        return {
          body: {
            link,
            held: null,
            origin: null,
            evidence: {
              source: "jig-notes",
              source_kind: "repo",
              passage: "Trued forty wheels for the club.",
            },
          },
        };
      if (link === "sosia:evidence/8")
        return { body: { link, held: "may be private", evidence: null } };
      if (link === "sosia:recording/2#turn=1") return { body: OPEN_TURN };
      if (link === "sosia:recording/4#turn=0")
        return {
          body: { link, date: "2026-09-02T08:00:00Z", held: "may be private" },
        };
      return {
        status: 404,
        body: { error: { code: "not_found", message: "Nothing is here." } },
      };
    },
    "/api/recordings/4": (url) =>
      url.searchParams.get("show") === "1"
        ? { body: SHOWN }
        : {
            body: {
              link: "sosia:recording/4",
              source: "circleback",
              date: SHOWN.date,
              held: "may be private",
              turns: null,
            },
          },
    ...extra,
  };
}

describe("the address", () => {
  it("names a screen, a link to open and a turn", () => {
    expect(readRoute("")).toEqual({ screen: "home" });
    expect(readRoute("#/")).toEqual({ screen: "home" });
    const none = { view: null, sort: null, only: null };
    expect(readRoute("#/record")).toEqual({ screen: "record", open: null, ...none });
    expect(
      readRoute(
        `#/record?open=${encodeURIComponent("sosia:recording/2#turn=1")}`,
      ),
    ).toEqual({ screen: "record", open: "sosia:recording/2#turn=1", ...none });
    expect(readRoute(recordHref({ view: "roles", sort: "-proof", only: "not-yet" }))).toEqual({
      screen: "record",
      open: null,
      view: "roles",
      sort: "-proof",
      only: "not-yet",
    });
    expect(recordHref({})).toBe("#/record");
    expect(readRoute("#/waiting")).toEqual({ screen: "waiting" });
    expect(readRoute("#/talk")).toEqual({ screen: "talk", ask: null });
    expect(readRoute(`#/talk?ask=${encodeURIComponent("What & why?")}`)).toEqual({ screen: "talk", ask: "What & why?" });
    expect(readRoute("#/recording/4?turn=3")).toEqual({
      screen: "recording",
      id: 4,
      turn: 3,
    });
    expect(readRoute("#/recording/x")).toEqual({ screen: "home" });
  });
});

describe("the record", () => {
  it("shows GigRadar's confirmation as attributed words until one owner yes (rt-11)", async () => {
    let confirmed = false;
    const { calls } = fakeServer(opens({
      "/api/facts": (url) => page(url.searchParams.get("waiting") === "1" && confirmed ? [] : [
        fact(2, "Saddle stitching", { ...SKILLS[1], confirmed, confirmation: confirmed ? "confirmed" : "unconfirmed", saidByGigradar: true, state: confirmed ? "yes" : "gigradar", fresh: fresh(null) }),
      ]),
      "/api/waiting": page([]),
      "/api/facts/yes": () => { confirmed = true; return {body:{id:2,state:"yes",fact:"sosia:fact/2"}}; },
    }));
    let view = render(<Record open={null} view="technologies" onSessionEnded={() => {}} />);
    expect(await screen.findByText("GigRadar says you confirmed this")).toBeTruthy();
    view.unmount();
    view = render(<Waiting onSessionEnded={() => {}} />);
    expect(await screen.findByText("GigRadar says you confirmed this")).toBeTruthy();
    await userEvent.click(await screen.findByRole("button",{name:"Yes, Saddle stitching"}));
    expect(await screen.findByRole("link",{name:"See it on the record"})).toBeTruthy();
    expect(calls.filter(call => call.url.pathname === "/api/facts/yes")).toHaveLength(1);
    view.unmount();
    render(<Record open={null} view="technologies" onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table",{name:"Technologies"});
    const row = within(table).getByRole("button",{name:/Saddle stitching/}).closest("tr")!;
    expect(within(row).getByText("Yes")).toBeTruthy();
    expect(screen.queryByText("GigRadar says you confirmed this")).toBeNull();
  });

  it("shows Technologies columns and puts a skill's level, proof and last used on its opened page (rt-82)", async () => {
    fakeServer(opens());
    render(<Record open={null} view="technologies" onSessionEnded={() => {}} />);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Everything on file",
      }),
    ).toBeTruthy();
    const table = await screen.findByRole("table", { name: "Technologies" });
    const heads = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(heads).toEqual(["Name", "Years used", "Where", "Sources", "Your yes"]);
    // Open Wheel truing: its level, proof and last practised appear on the opened page, not dropped.
    await userEvent.click(within(table).getByRole("button", { name: /Wheel truing/ }));
    expect(await screen.findByText(/Advanced/)).toBeTruthy();
    expect(screen.getByText(/Something to show/)).toBeTruthy();
    expect(screen.getByText(/Last used: Oct 2026/)).toBeTruthy();
    expect(screen.getByText(/“Not on file” does not mean no/)).toBeTruthy();
  });

  it("shows a level their yes did not name as not confirmed", async () => {
    // Its page is there: of a thing with no page nothing is said, its level neither.
    fakeServer({ ...opens(), "/api/opened/4": { body: openedFact(4, "Ash Glazing", { state: "yes" }) }, "/api/facts": page([fact(4, "Ash Glazing", { kind: "skill", confirmed: true, levelNotConfirmed: "expert", proof: 1, proofMeans: "on a profile or in a document", answer: "not proven yet", fresh: fresh(null) })]) });
    render(<Record open={null} view="technologies" onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: /Ash Glazing/ }));
    expect(await screen.findByText("Level: Expert, not confirmed")).toBeTruthy();
  });

  it("opens a technology's page, and gives focus back to the row on Escape", async () => {
    fakeServer(opens());
    render(<Record open={null} view="technologies" onSessionEnded={() => {}} />);
    const button = await screen.findByRole("button", { name: /Wheel truing/ });
    await userEvent.click(button);
    const srcBtn = await screen.findByRole("button", { name: /jig-notes/ });
    await userEvent.click(srcBtn);
    expect(await screen.findByText("Trued forty wheels for the club.")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByText("Trued forty wheels for the club.")).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: /jig-notes/ })).toBeNull();
    expect(document.activeElement).toBe(await screen.findByRole("button", { name: /Wheel truing/ }));
  });

  it("says a disputed skill is disputed on its opened page and in SourcePanel (PANT-4038)", async () => {
    const disputed = fact(5, "Frame brazing", {
      proof: 3,
      proofMeans: "there is something to show",
      answer: "disputed",
      confirmed: true,
      confirmation: "confirmed",
      fresh: fresh(null),
    });
    fakeServer(
      opens({
        "/api/facts": (url) => page(url.searchParams.get("kind")?.includes("skill") ? [...SKILLS, disputed] : []),
        "/api/open": (url) => ({
          body: {
            link: url.searchParams.get("link"),
            withdrawn: false,
            answer: "disputed",
            fact: {
              node: { id: 5, kind: "skill", name: "Frame brazing", summary: null },
              evidence: [
                { id: 21, sourceKind: "repo", source: "frame-notes", passage: "Brazed six frames.", stance: null, createdAt: "2026-10-01" },
                { id: 22, sourceKind: "answer", source: "interview", passage: "I never brazed a frame.", stance: "denies", createdAt: "2026-10-02" },
              ],
            },
          },
        }),
      }),
    );
    render(<Record open={null} view="technologies" onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table", { name: "Technologies" });
    await userEvent.click(within(table).getByRole("button", { name: /Frame brazing/ }));
    expect(await screen.findByText("Disputed")).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: /frame-notes/ }));
    expect(await screen.findByText("Brazed six frames.")).toBeTruthy();
  });

  it("opens the link the address names", async () => {
    fakeServer(opens());
    render(
      <Record open="sosia:recording/2#turn=1" onSessionEnded={() => {}} />,
    );
    const panel = await screen.findByRole("complementary", { name: "Source" });
    const here = await within(panel).findByText(/I brazed the fork crown/);
    expect(here.closest(".turn")!.className).toMatch(/here/);
  });

  it("searches, and filters by kind", async () => {
    const { calls } = fakeServer(
      opens({
        "/api/search": (url) => ({
          body: {
            hits:
              url.searchParams.get("q") === "fork"
                ? [
                    {
                      link: "sosia:recording/2#turn=1",
                      kind: "recording",
                      title: "Frame shop sync at 0:42",
                      text: "I brazed the fork crown.",
                      date: "2026-08-01",
                      standing: "said, not confirmed",
                      found: "words",
                    },
                  ]
                : [],
            meaning: { on: false, reason: "not set" },
          },
        }),
      }),
    );
    render(<Record open={null} view="technologies" onSessionEnded={() => {}} />);
    await screen.findByRole("table", { name: "Technologies" });
    await userEvent.selectOptions(screen.getByLabelText("Only"), "recording");
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search the twin" }),
      "fork{Enter}",
    );
    const results = await screen.findByRole("list", { name: "Found" });
    expect(results.textContent).toMatch(/Frame shop sync at 0:42/);
    const search = calls.find((c) => c.url.pathname === "/api/search")!;
    expect(search.url.searchParams.get("kind")).toBe("recording");
    await userEvent.click(
      within(results).getByRole("button", { name: /Frame shop sync/ }),
    );
    expect(
      await screen.findByText(/I brazed the fork crown/, {
        selector: ".turn *, .turn",
      }),
    ).toBeTruthy();
  });

  it("says nothing found is not on file, never no", async () => {
    fakeServer(
      opens({
        "/api/search": {
          body: { hits: [], meaning: { on: false, reason: "not set" } },
        },
      }),
    );
    render(<Record open={null} view="technologies" onSessionEnded={() => {}} />);
    await screen.findByRole("table", { name: "Technologies" });
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search the twin" }),
      "unicycles{Enter}",
    );
    const none = await screen.findByRole("region", { name: "Nothing found" });
    expect(none.textContent).toMatch(
      /Nothing on file about unicycles\. That does not mean no\./,
    );
    expect(document.body.textContent).not.toMatch(
      /\b(no unicycles|never used)\b/i,
    );
    // Read-only: no way to add or change anything here yet.
    expect(within(none).queryByRole("button")).toBeNull();
  });

  it("lists recordings; a held one gives its date and reason only", async () => {
    fakeServer(
      opens({
        "/api/recordings": page([
          {
            link: "sosia:recording/2",
            source: "circleback",
            date: "2026-08-01T10:00:00Z",
            held: null,
            title: "Frame shop sync",
            url: null,
            turns: 3,
            ownTurns: 2,
          },
          {
            link: "sosia:recording/4",
            source: "circleback",
            date: "2026-09-02T08:00:00Z",
            held: "may be private",
          },
        ]),
      }),
    );
    render(<Record open={null} onSessionEnded={() => {}} />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Recordings" }),
    );
    const list = await screen.findByRole("list", { name: "Recordings" });
    expect(
      within(list)
        .getByRole("link", { name: /Frame shop sync/ })
        .getAttribute("href"),
    ).toBe("#/recording/2");
    expect(list.textContent).toMatch(/Held: may be private/);
    expect(list.textContent).not.toMatch(/Morning errand/);
  });

  it("in a mirror says GigRadar owns it, on the page and in an opened record", async () => {
    fakeServer(
      opens({
        "/api/status": { body: { twin: { ...STATUS, mode: "mirror" } } },
      }),
    );
    render(<Record open="sosia:fact/1" onSessionEnded={() => {}} />);
    // The record says it once, above everything that is opened in it.
    expect(await screen.findByRole("note", { name: "Copy of GigRadar" })).toBeTruthy();
    expect(await screen.findByRole("article", { name: "Wheel truing" })).toBeTruthy();
  });
});

describe("the source panel", () => {
  it("opens a document at its line, and evidence from it links there (ap-09)", async () => {
    fakeServer({
      "/api/open": (url) =>
        url.searchParams.get("link") === "sosia:evidence/30"
          ? { body: { link: "sosia:evidence/30", held: null, origin: null, evidence: { source: "sosia:document/3#line=2", source_kind: "document", passage: "I teach glaze mixing." } } }
          : {
              body: {
                link: "sosia:document/3#line=2",
                held: null,
                name: "notes.txt",
                date: "2026-12-01T10:00:00Z",
                note: null,
                lineCount: 3,
                lines: ["I fire wood kilns.", "I teach glaze mixing.", "Saturdays only."].map((text, i) => ({ link: `sosia:document/3#line=${i + 1}`, line: i + 1, here: i === 1, text })),
              },
            },
      "/api/seen": { status: 404, body: { error: { code: "not_found", message: "Nothing is here." } } },
      "/api/sides/piece": { status: 404, body: { error: { code: "not_found", message: "Nothing is here." } } },
    });
    const { unmount } = render(<SourcePanel link="sosia:evidence/30" mirror={false} onClose={() => {}} onSessionEnded={() => {}} />);
    const there = await screen.findByRole("link", { name: "Open the document at this line" });
    expect(there.getAttribute("href")).toBe(`#/record?open=${encodeURIComponent("sosia:document/3#line=2")}`);
    unmount();
    render(<SourcePanel link="sosia:document/3#line=2" mirror={false} onClose={() => {}} onSessionEnded={() => {}} />);
    const lines = await screen.findByRole("list", { name: "Where it is written" });
    expect(within(lines).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["I fire wood kilns.", "I teach glaze mixing.", "Saturdays only."]);
    expect(within(lines).getByText("I teach glaze mixing.").getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("notes.txt")).toBeTruthy();
  });

  it("opens a piece of evidence with its words", async () => {
    fakeServer(opens());
    render(
      <SourcePanel
        link="sosia:evidence/7"
        mirror={false}
        onClose={() => {}}
        onSessionEnded={() => {}}
      />,
    );
    expect(
      await screen.findByText("Trued forty wheels for the club."),
    ).toBeTruthy();
    expect(screen.getByText(/jig-notes/)).toBeTruthy();
  });

  it("a held piece of evidence shows its reason, never its words", async () => {
    fakeServer(opens());
    render(
      <SourcePanel
        link="sosia:evidence/8"
        mirror={false}
        onClose={() => {}}
        onSessionEnded={() => {}}
      />,
    );
    expect(await screen.findByText(/may be private/)).toBeTruthy();
  });

  it("a held recording keeps its words off the page until the owner asks", async () => {
    const { calls } = fakeServer(opens());
    render(
      <SourcePanel
        link="sosia:recording/4#turn=0"
        mirror={false}
        onClose={() => {}}
        onSessionEnded={() => {}}
      />,
    );
    expect(await screen.findByText(/may be private/)).toBeTruthy();
    expect(document.body.textContent).not.toContain(HELD_WORDS);
    expect(calls.some((c) => c.url.searchParams.get("show") === "1")).toBe(
      false,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Show it to me" }),
    );
    expect(await screen.findByText(HELD_WORDS)).toBeTruthy();
    expect(screen.getByText(HELD_WORDS).closest(".turn")!.className).toMatch(
      /here/,
    );
    expect(screen.getByText(/still held/i)).toBeTruthy();
  });

  it("says when a link is not in the twin, never no", async () => {
    fakeServer(opens());
    render(
      <SourcePanel
        link="sosia:fact/99"
        mirror={false}
        onClose={() => {}}
        onSessionEnded={() => {}}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /nothing to show here now.*does not mean no/i,
    );
  });
});

describe("a recording", () => {
  it("opens at its turn", async () => {
    fakeServer(
      opens({
        "/api/recordings/2": {
          body: {
            link: "sosia:recording/2",
            source: "circleback",
            date: "2026-08-01T10:00:00Z",
            held: null,
            title: "Frame shop sync",
            url: null,
            turns: OPEN_TURN.turns.map((t, i) => ({
              link: `sosia:recording/2#turn=${i}`,
              at: t.at,
              speaker: t.speaker,
              owner: t.owner,
              text: t.text,
            })),
          },
        },
      }),
    );
    render(<Recording id={2} turn={1} onSessionEnded={() => {}} />);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Frame shop sync" }),
    ).toBeTruthy();
    const here = screen.getByText("I brazed the fork crown.").closest(".turn")!;
    expect(here.className).toMatch(/here/);
    expect(
      screen.getByText("Looks clean.").closest(".turn")!.textContent,
    ).toMatch(/not searched/);
  });

  it("a held one shows its reason, and its words only after Show it to me", async () => {
    fakeServer(opens());
    render(<Recording id={4} turn={null} onSessionEnded={() => {}} />);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "A held recording",
      }),
    ).toBeTruthy();
    expect(screen.getByText(/may be private/)).toBeTruthy();
    expect(document.body.textContent).not.toContain(HELD_WORDS);
    expect(document.body.textContent).not.toContain("Morning errand");
    await userEvent.click(
      screen.getByRole("button", { name: "Show it to me" }),
    );
    expect(await screen.findByText(HELD_WORDS)).toBeTruthy();
  });
});

describe("what waits", () => {
  const waitingList = () => within(screen.getByRole("list", { name: "Waiting for your yes" }));
  /** The page's polite line: what became of the item, and how many are left. */
  const said = () => document.querySelector(".waiting-page > [role=status]")?.textContent;
  /** The words a button shows, without its key badge (that is aria-hidden). */
  const shown = (button: HTMLElement) => {
    const copy = button.cloneNode(true) as HTMLElement;
    for (const hidden of copy.querySelectorAll("[aria-hidden]")) hidden.remove();
    return copy.textContent!.trim();
  };
  it("lists facts and proposals from an import that wait; proposals have no buttons to decide them", async () => {
    fakeServer(
      opens({
        "/api/facts": page([]),
        "/api/waiting": page([
          proposal(1, "Laser cutting", { from: "sosia:recording/2" }),
          proposal(2, null, {
            from: "sosia:recording/4",
            held: "may be private",
          }),
        ]),
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "2 things wait for your yes",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 2, name: "Laser cutting" }),
    ).toBeTruthy();
    expect(document.body.textContent).toMatch(/may be private/);
    expect(
      screen.getAllByText(/Nothing here is true until you say so/).length,
    ).toBeGreaterThan(0);
    for (const word of [/^yes$/i, /^no$/i, /change it/i, /^later$/i])
      expect(screen.queryByRole("button", { name: word })).toBeNull();
  });

  it("says yes and no to facts that wait, one at a time, and the keyboard goes on to the next (PANT-4410)", async () => {
    const { calls } = fakeServer(
      opens({
        "/api/facts": page([SKILLS[1], fact(4, "Rim taping")]),
        "/api/waiting": page([]),
        "/api/facts/yes": { body: { id: 2, state: "yes", fact: "sosia:fact/2" } },
        "/api/facts/no": { body: { id: 4, state: "no" } },
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { level: 1, name: "2 things wait for your yes" })).toBeTruthy();
    const first = screen.getByRole("listitem", { name: "Saddle stitching" });
    const second = screen.getByRole("listitem", { name: "Rim taping" });
    expect(within(first).getByRole("button", { name: "Where it comes from, Saddle stitching" })).toBeTruthy();
    await userEvent.click(within(first).getByRole("button", { name: "Yes, Saddle stitching" }));
    expect(await within(first).findByText(/on your record now/)).toBeTruthy();
    expect(within(first).getByRole("link", { name: "See it on the record" }).getAttribute("href")).toBe("#/record?open=sosia%3Afact%2F2");
    expect(JSON.parse(String(calls.find((call) => call.url.pathname === "/api/facts/yes")?.init.body))).toEqual({ id: 2 });
    expect(document.activeElement).toBe(within(second).getByRole("button", { name: "Yes, Rim taping" }));
    expect(screen.getByRole("heading", { level: 1, name: "One thing waits for your yes" })).toBeTruthy();
    expect(said()).toBe("Yes, Saddle stitching. It is on your record now. One thing waits for your yes.");
    await userEvent.keyboard("{Tab}{Enter}");
    expect(await within(second).findByText(/will not come back/)).toBeTruthy();
    expect(said()).toBe("No, Rim taping. It is off your record and will not come back. Nothing waits for your yes.");
    expect(JSON.parse(String(calls.find((call) => call.url.pathname === "/api/facts/no")?.init.body))).toEqual({ id: 4 });
    expect(within(second).queryByRole("button")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Nothing waits for your yes" })).toBeTruthy();
  });

  it("on a mirror a fact that waits has no Yes or No, and still opens its source", async () => {
    fakeServer(
      opens({
        "/api/status": { body: { twin: { ...STATUS, mode: "mirror" } } },
        "/api/facts": page([SKILLS[1]]),
        "/api/waiting": page([]),
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    const card = await screen.findByRole("listitem", { name: "Saddle stitching" });
    for (const word of [/^yes\b/i, /^no\b/i]) expect(within(card).queryByRole("button", { name: word })).toBeNull();
    expect(within(card).getByRole("button", { name: "Where it comes from, Saddle stitching" })).toBeTruthy();
  });

  it("puts a suggestion beside its words and opens its source", async () => {
    fakeServer(
      opens({
        "/api/facts": page([]),
        "/api/waiting": page([
          suggestion(5, "Wheel truing", { from: "sosia:evidence/7" }),
        ]),
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    const card = await screen.findByRole("listitem", { name: "Wheel truing" });
    expect(within(card).getByText(/Trued forty wheels/)).toBeTruthy();
    expect(
      screen.getAllByText(/Nothing here is true until you say so/),
    ).toHaveLength(1);
    await userEvent.click(
      within(card).getByRole("button", { name: "Where it comes from, Wheel truing" }),
    );
    expect(await within(await screen.findByRole("complementary", { name: "Source" })).findByText("Trued forty wheels for the club.")).toBeTruthy();
  });

  it("names the item on every button, so a list of buttons tells them apart", async () => {
    fakeServer(
      opens({
        "/api/facts": page([SKILLS[1]]),
        "/api/waiting": page([
          suggestion(5, "Wheel truing", { from: "sosia:evidence/7" }),
          suggestion(6, "Rim taping", { from: "sosia:evidence/8" }),
        ]),
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    await screen.findByRole("heading", { level: 1, name: "3 things wait for your yes" });
    const buttons = waitingList().getAllByRole("button");
    // What a screen reader hears: the aria-label, or the words it is not hidden from.
    const heard = (button: HTMLElement) => button.getAttribute("aria-label") ?? shown(button);
    expect(buttons.map(heard)).toEqual([
      "Where it comes from, Wheel truing",
      "Yes, Wheel truing",
      "No, Wheel truing",
      "Change it first, Wheel truing",
      "Where it comes from, Rim taping",
      "Yes, Rim taping",
      "No, Rim taping",
      "Change it first, Rim taping",
      "Yes, Saddle stitching",
      "No, Saddle stitching",
      "Where it comes from, Saddle stitching",
    ]);
    // Each name starts with the words on the button (label in name).
    for (const button of buttons) {
      const copy = button.cloneNode(true) as HTMLElement;
      for (const unseen of copy.querySelectorAll("kbd, .visually-hidden")) unseen.remove();
      expect(heard(button).startsWith(copy.textContent!.trim())).toBe(true);
    }
  });

  it("names a document source by its file and line, and that name opens it", async () => {
    const { calls } = fakeServer(
      opens({
        "/api/facts": page([]),
        "/api/waiting": page([
          suggestion(5, "Wheel truing", { from: "sosia:document/3#line=1", fromName: "workshop-notes.txt, line 1", place: "line 1" }),
        ]),
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    const card = await screen.findByRole("listitem", { name: "Wheel truing" });
    expect(card.textContent).toMatch(/From workshop-notes\.txt, line 1/);
    expect(card.textContent).not.toMatch(/sosia:document/);
    expect(within(card).queryByRole("button", { name: /^Where it comes from/ })).toBeNull();
    // The name starts with the words shown, then says which item it is the source of.
    await userEvent.click(within(card).getByRole("button", { name: "workshop-notes.txt, line 1, where Wheel truing comes from" }));
    await screen.findByRole("complementary", { name: "Source" });
    expect(calls.some((c) => c.url.pathname === "/api/open" && c.url.searchParams.get("link") === "sosia:document/3#line=1")).toBe(true);
  });

  it("says yes to one suggestion, shows it on the record, and takes it back", async () => {
    const { calls } = fakeServer(
      opens({
        "/api/facts": page([]),
        "/api/waiting": page([
          suggestion(5, "Wheel truing"),
          suggestion(6, "Rim taping"),
        ]),
        "/api/suggestions/accept": {
          body: { id: 5, state: "yes", fact: "sosia:fact/1", refused: [] },
        },
        "/api/suggestions/take-back": { body: { id: 5, state: "waiting" } },
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "2 things wait for your yes",
      }),
    ).toBeTruthy();
    const card = screen.getByRole("listitem", { name: "Wheel truing" });
    await userEvent.click(within(card).getByRole("button", { name: /^Yes/ }));
    expect(await within(card).findByText(/on your record now/)).toBeTruthy();
    expect(
      within(card)
        .getByRole("link", { name: "See it on the record" })
        .getAttribute("href"),
    ).toBe("#/record?open=sosia%3Afact%2F1");
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "One thing waits for your yes",
      }),
    ).toBeTruthy();
    const accept = calls.find(
      (call) => call.url.pathname === "/api/suggestions/accept",
    );
    expect(JSON.parse(String(accept?.init.body))).toEqual({ id: 5 });
    await userEvent.click(
      within(card).getByRole("button", { name: "Take it back, Wheel truing" }),
    );
    expect(
      await within(card).findByRole("button", { name: /^Yes/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "2 things wait for your yes",
      }),
    ).toBeTruthy();
  });

  it("has no button that says yes to everything", async () => {
    fakeServer(
      opens({
        "/api/facts": page([]),
        "/api/waiting": page([
          suggestion(5, "Wheel truing"),
          suggestion(6, "Rim taping"),
          suggestion(7, "Spoke lacing"),
        ]),
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    await screen.findByRole("heading", {
      level: 1,
      name: "3 things wait for your yes",
    });
    expect(screen.getAllByRole("button", { name: /^Yes, / })).toHaveLength(3);
    for (const button of screen.getAllByRole("button"))
      expect(button.textContent).not.toMatch(/\ball\b|every|by talking/i);
  });

  it("changes a suggestion first, then says yes in the owner's words", async () => {
    const { calls } = fakeServer(
      opens({
        "/api/facts": page([]),
        "/api/waiting": page([
          suggestion(5, "Wheel truing, at advanced level", {
            change: {
              do: "level",
              kind: "skill",
              name: "Wheel truing",
              level: "advanced",
            },
          }),
        ]),
        "/api/suggestions/accept": {
          body: { id: 5, state: "yes", fact: "sosia:fact/1", refused: [] },
        },
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Change it first, Wheel truing, at advanced level" }),
    );
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Level" }),
      "expert",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Yes, as changed" }),
    );
    expect(await waitingList().findByText(/on your record now/)).toBeTruthy();
    const accept = calls.find(
      (call) => call.url.pathname === "/api/suggestions/accept",
    );
    expect(JSON.parse(String(accept?.init.body))).toEqual({
      id: 5,
      change: {
        do: "level",
        kind: "skill",
        name: "Wheel truing",
        level: "expert",
      },
    });
  });

  it("shows two sources that disagree side by side, and the other still opens after a pick", async () => {
    const against = [
      {
        link: "sosia:evidence/7",
        suggestion: null,
        source: "jig-notes",
        says: "Trued forty wheels for the club.",
        held: null,
        stance: "affirms" as const,
      },
    ];
    const { calls } = fakeServer(
      opens({
        "/api/facts": page([]),
        "/api/waiting": page([
          suggestion(5, "Not Wheel truing", {
            change: {
              do: "evidence",
              kind: "skill",
              name: "Wheel truing",
              stance: "denies",
            },
            passage: "Never trued a wheel.",
            from: "a-letter.txt",
            against,
          }),
        ]),
        "/api/suggestions/refuse": { body: { id: 5, state: "no" } },
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    const sides = await screen.findByRole("group", {
      name: "Two sources disagree: Not Wheel truing",
    });
    expect(within(sides).getByText(/Never trued a wheel/)).toBeTruthy();
    expect(within(sides).getByText(/Trued forty wheels/)).toBeTruthy();
    expect(
      within(sides).getAllByRole("button", { name: /^This one is right/ }).map((button) => button.getAttribute("aria-label")),
    ).toEqual(["This one is right: says no, this suggestion, Not Wheel truing", "This one is right: says yes, on file, Not Wheel truing"]);
    await userEvent.click(
      within(sides).getAllByRole("button", { name: /^This one is right/ })[1]!,
    );
    expect(await waitingList().findByText(/What was on file stands/)).toBeTruthy();
    expect(
      calls.some((call) => call.url.pathname === "/api/suggestions/refuse"),
    ).toBe(true);
    expect(
      within(sides).queryByRole("button", { name: /^This one is right/ }),
    ).toBeNull();
    await userEvent.click(
      within(sides).getByRole("button", { name: "Where it comes from, Not Wheel truing, says yes, on file" }),
    );
    expect(await within(await screen.findByRole("complementary", { name: "Source" })).findByText("Trued forty wheels for the club.")).toBeTruthy();
  });

  it("on a mirror shows what waits with no buttons, and says GigRadar owns it", async () => {
    fakeServer(
      opens({
        "/api/status": { body: { twin: { ...STATUS, mode: "mirror" } } },
        "/api/facts": page([]),
        "/api/waiting": page([suggestion(5, "Wheel truing")]),
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    expect(await screen.findByText("GigRadar owns this")).toBeTruthy();
    const card = screen.getByRole("listitem", { name: "Wheel truing" });
    for (const word of [/^yes$/i, /^no$/i, /change it/i, /take it back/i])
      expect(within(card).queryByRole("button", { name: word })).toBeNull();
  });

  it("settles one after another from the keyboard alone", async () => {
    const names = ["Wheel truing", "Rim taping", "Spoke lacing"];
    fakeServer(
      opens({
        "/api/facts": page([]),
        "/api/waiting": page(names.map((name, i) => suggestion(5 + i, name))),
        "/api/suggestions/accept": (_url, init) => ({
          body: {
            id: JSON.parse(String(init.body)).id,
            state: "yes",
            fact: "sosia:fact/1",
            refused: [],
          },
        }),
        "/api/suggestions/refuse": (_url, init) => ({
          body: { id: JSON.parse(String(init.body)).id, state: "no" },
        }),
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    await screen.findByRole("heading", {
      level: 1,
      name: "3 things wait for your yes",
    });
    const yesOf = (name: string) =>
      within(screen.getByRole("listitem", { name })).getByRole("button", {
        name: `Yes, ${name}`,
      });
    yesOf("Wheel truing").focus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("heading", {
      level: 1,
      name: "2 things wait for your yes",
    });
    expect(document.activeElement).toBe(yesOf("Rim taping"));
    // One polite line says what became of it and how many are left.
    expect(said()).toBe("Yes, Wheel truing. It is on your record now. 2 things wait for your yes.");
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("heading", {
      level: 1,
      name: "One thing waits for your yes",
    });
    expect(said()).toBe("No, Rim taping. It will not be suggested again. One thing waits for your yes.");
    expect(document.activeElement).toBe(yesOf("Spoke lacing"));
    await userEvent.keyboard("{Enter}");
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Nothing waits for your yes",
      }),
    ).toBeTruthy();
    expect(document.activeElement?.tagName).toBe("H1");
  });

  it("says nothing changed when the twin is busy", async () => {
    fakeServer(
      opens({
        "/api/facts": page([]),
        "/api/waiting": page([suggestion(5, "Wheel truing")]),
        "/api/suggestions/accept": {
          status: 409,
          body: { error: { code: "busy", message: "busy" } },
        },
      }),
    );
    render(<Waiting onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Yes, Wheel truing" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /Nothing was changed/,
    );
    expect(screen.getByRole("button", { name: "Yes, Wheel truing" })).toBeTruthy();
  });

  it("says when nothing waits", async () => {
    fakeServer(opens({ "/api/facts": page([]), "/api/waiting": page([]) }));
    render(<Waiting onSessionEnded={() => {}} />);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Nothing waits for your yes",
      }),
    ).toBeTruthy();
  });
});

describe("the record's tables (PANT-4405 & rt-82)", () => {
  const names = (table: HTMLElement) =>
    within(table)
      .getAllByRole("rowheader")
      .map((h) => h.textContent);
  const technologies = () => screen.findByRole("table", { name: "Technologies" });

  it("keeps sort by level possible for Technologies; a level not set stays last", async () => {
    fakeServer(opens());
    history.replaceState(null, "", "/#/record?view=technologies");
    render(<App />);
    await technologies();
    await userEvent.click(screen.getByRole("button", { name: /Sort by level/i }));
    expect(location.hash).toBe("#/record?view=technologies&sort=-level");
    let table = await technologies();
    expect(names(table)).toEqual(["Wheel truing", "Saddle stitching", "Enamel badges"]);
    await userEvent.click(screen.getByRole("button", { name: /Sort by level/i }));
    expect(location.hash).toBe("#/record?view=technologies&sort=level");
    table = await technologies();
    expect(names(table)[2]).toBe("Enamel badges");
    expect(names(table)[0]).toBe("Wheel truing");
  });

  it("sorts by sources and the owner's yes", async () => {
    fakeServer(opens({
      "/api/facts": page([
        fact(1, "Wheel truing", { ...SKILLS[0], sources: 3 }),
        fact(2, "Saddle stitching", { ...SKILLS[1], sources: 1 }),
        fact(3, "Enamel badges", { ...SKILLS[2], sources: 2 }),
      ]),
    }));
    const at = (sort: string) => {
      history.replaceState(null, "", `/${recordHref({ view: "technologies", sort })}`);
      return render(<App />);
    };
    let view = at("-sources");
    expect(names(await technologies())).toEqual(["Wheel truing", "Enamel badges", "Saddle stitching"]);
    view.unmount();
    view = at("sources");
    expect(names(await technologies())).toEqual(["Saddle stitching", "Enamel badges", "Wheel truing"]);
    view.unmount();
    view = at("-yes");
    expect(names(await technologies())).toEqual(["Wheel truing", "Saddle stitching", "Enamel badges"]);
    view.unmount();
  });

  it("review 6: Only not yet includes GigRadar-attributed facts awaiting the owner", async () => {
    fakeServer(opens({
      "/api/facts": (url) => {
        const items = [...SKILLS, fact(4, "Loom tuning", { saidByGigradar: true, state: "gigradar", confirmed: false, proof: 0, proofMeans: "only mentioned", answer: "not proven yet", fresh: fresh(null) })];
        return page(url.searchParams.get("only")?.includes("not-yet") ? items.filter((f) => !f.confirmed && !f.withdrawn) : items);
      },
    }));
    history.replaceState(null, "", "/#/record?view=technologies");
    render(<App />);
    await technologies();
    await userEvent.click(screen.getByRole("button", { name: "Only not yet" }));
    // In the order the server gave them.
    expect(names(await technologies())).toEqual(["Saddle stitching", "Loom tuning"]);
  });

  it("review 6: Your yes sorts attributed facts with other facts awaiting the owner in both directions", async () => {
    fakeServer(opens({
      "/api/facts": page([...SKILLS, fact(4, "Loom tuning", { saidByGigradar: true, state: "gigradar", confirmed: false, proof: 0, proofMeans: "only mentioned", answer: "not proven yet", fresh: fresh(null) })]),
    }));
    history.replaceState(null, "", "/#/record?view=technologies&sort=yes");
    let view = render(<App />);
    expect(names(await technologies())).toEqual(["Enamel badges", "Loom tuning", "Saddle stitching", "Wheel truing"]);
    view.unmount();
    history.replaceState(null, "", "/#/record?view=technologies&sort=-yes");
    view = render(<App />);
    expect(names(await technologies())).toEqual(["Wheel truing", "Loom tuning", "Saddle stitching", "Enamel badges"]);
  });

  it("shows only what has no yes yet, and keeps it in the address", async () => {
    fakeServer(opens());
    history.replaceState(null, "", "/#/record?view=technologies");
    render(<App />);
    await technologies();
    const only = screen.getByRole("button", { name: "Only not yet" });
    expect(only.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(only);
    expect(location.hash).toBe("#/record?view=technologies&only=not-yet");
    expect(names(await technologies())).toEqual(["Saddle stitching"]);
    expect(screen.getByRole("button", { name: "Only not yet" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "Only not yet" }));
    expect(location.hash).toBe("#/record?view=technologies");
    expect(names(await technologies())).toHaveLength(3);
  });

  it("AC 4: view=roles, view=employers and view=skills redirect to Jobs, Jobs and Technologies and update the address", async () => {
    const job = fact(11, "Senior engineer", { kind: "role", employers: ["Larkspur Maps"], from: "2019", to: "2023", projects: 3, technologies: 9, sources: 2, state: "yes", confirmed: true, fresh: fresh(null) });
    fakeServer(opens({
      "/api/facts": (url) => url.searchParams.get("group") === "jobs" ? page([job]) : page(SKILLS),
    }));

    history.replaceState(null, "", "/#/record?view=roles&only=not-yet");
    let view = render(<App />);
    expect(await screen.findByRole("table", { name: "Jobs" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Jobs" }).getAttribute("aria-pressed")).toBe("true");
    expect(location.hash).toBe("#/record?view=jobs&only=not-yet");
    view.unmount();

    history.replaceState(null, "", "/#/record?view=employers");
    view = render(<App />);
    expect(await screen.findByRole("table", { name: "Jobs" })).toBeTruthy();
    expect(location.hash).toBe("#/record?view=jobs");
    view.unmount();

    history.replaceState(null, "", "/#/record?view=skills");
    view = render(<App />);
    expect(await screen.findByRole("table", { name: "Technologies" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Technologies" }).getAttribute("aria-pressed")).toBe("true");
    expect(location.hash).toBe("#/record?view=technologies");
    view.unmount();
  });

  it("AC 1, 2, 3, 5, 6, 7, 8: Jobs, Projects, Technologies columns, 3 filters, 50-row Show more focus, opened Page and empty/error states", async () => {
    const jobs60 = Array.from({ length: 60 }, (_, idx) =>
      fact(100 + idx, idx === 0 ? "Senior engineer" : `Role ${idx + 1}`, {
        kind: "role",
        employers: [idx === 0 ? "Larkspur Maps" : `Firm ${idx + 1}`],
        from: idx === 0 ? "2019-01" : idx === 1 ? "2021-01" : idx === 2 ? "2012-05" : "2019",
        to: idx === 0 ? "2023-06" : idx === 1 ? "going" : idx === 2 ? null : "2023",
        end: idx === 1 ? "ongoing" : idx === 2 ? "unknown" : "known",
        projects: idx === 0 ? 3 : idx === 1 ? 0 : idx === 2 ? 0 : 1,
        clients: idx === 1 ? 3 : 0,
        technologies: idx === 0 ? 9 : idx === 2 ? 0 : 2,
        technologyList:
          idx === 0
            ? { names: ["TypeScript", "Orderbase", "Python"], more: 6 }
            : idx === 2
              ? { names: [], more: 0 }
              : { names: ["SQLite", "Git"], more: 0 },
        sources: idx === 0 ? 2 : 1,
        state: idx === 1 ? "taken_in" : "yes",
        takenIn: idx === 1,
        confirmed: idx !== 1,
        fresh: fresh(null),
      }),
    );
    const projects = [
      fact(201, "Print orders", {
        kind: "project",
        forWhom: ["Larkspur Maps", "Northsea Hydro"],
        from: "2020-02",
        to: "2022-08",
        technologies: 4,
        technologyList: { names: ["Orderbase", "SQLite", "TypeScript"], more: 1 },
        sources: 2,
        state: "yes",
        confirmed: true,
        fresh: fresh(null),
      }),
      fact(202, "Station maps", {
        kind: "project",
        forWhom: ["Larkspur Maps"],
        from: "2014",
        to: "2014",
        technologies: 0,
        technologyList: { names: [], more: 0 },
        sources: 1,
        state: "yes",
        confirmed: true,
        fresh: fresh(null),
      }),
    ];
    const techs = [
      fact(301, "SQLite", {
        kind: "skill",
        useSpans: [{ from: "2012", to: "2015" }, { from: "2018", to: "going" }],
        where: { names: ["Larkspur Maps", "Moorhen Press", "Gullwing Ferries"], more: 1 },
        sources: 3,
        state: "yes",
        confirmed: true,
        fresh: fresh(null),
      }),
      fact(302, "Rust", {
        kind: "skill",
        useSpans: [{ from: "2024", to: "2024" }],
        where: { names: ["Bramblewick Cycles"], more: 0 },
        sources: 2,
        state: "yes",
        confirmed: true,
        fresh: fresh(null),
      }),
    ];
    const { calls } = fakeServer(opens({
      "/api/facts": (url) => {
        const group = url.searchParams.get("group");
        const kind = url.searchParams.get("kind");
        const only = url.searchParams.get("only")?.split(",").filter(Boolean) ?? [];
        const after = Number(url.searchParams.get("after") ?? "0");
        const limit = Number(url.searchParams.get("limit") ?? "50");
        let pool = group === "jobs" ? jobs60 : kind === "project" ? projects : techs;
        if (only.includes("taken-in")) pool = pool.filter((r) => r.state === "taken_in");
        if (only.includes("one-source")) pool = pool.filter((r) => r.sources === 1);
        if (only.includes("not-yet")) pool = pool.filter((r) => !r.confirmed);
        const sliced = pool.filter((r) => Number(r.link.split("/")[1]) > after);
        const items = sliced.slice(0, limit);
        const next = sliced.length > limit ? items[items.length - 1]!.link.split("/")[1]! : null;
        return page(items, next);
      },
      "/api/opened/201": {
        body: {
          fact: { id: 201, link: "sosia:fact/201", kind: "project", name: "Print orders", from: "2020-02", to: "2022-08", state: "yes", takenIn: false },
          groups: [],
          numbered: [{ n: 1, link: "sosia:evidence/10", name: "cv.txt", passage: "Led Print orders at Larkspur Maps.", also: [] }],
          held: 0,
        },
      },
    }));

    history.replaceState(null, "", "/#/record");
    render(<App />);
    // Default is Jobs, 50 rows and Show more; AC 1 & Points 1, 3: formatted dates, projects/clients in words, first 3 technologies + "+N" with accessible count.
    const jobsTable = await screen.findByRole("table", { name: "Jobs" });
    expect(within(jobsTable).getAllByRole("row")).toHaveLength(51); // 1 header + 50 rows
    const firstRow = within(jobsTable).getByRole("button", { name: /Larkspur Maps/ }).closest("tr")!;
    expect(firstRow.textContent).toContain("Senior engineer");
    expect(firstRow.textContent).toContain("Jan 2019 to Jun 2023");
    const firstCells = within(firstRow).getAllByRole("cell").map((c) => c.textContent);
    expect(firstCells[0]).toBe("Jan 2019 to Jun 2023");
    expect(firstCells[1]).toBe("3 projects");
    expect(firstCells[2]).toContain("TypeScript, Orderbase, Python +6");
    expect(firstCells[2]).toContain("9 technologies");
    expect(firstCells[3]).toBe("2");
    expect(firstCells[4]).toBe("Yes");
    // Row 2: still going + 3 clients. Row 3: end not on file + 0 projects + Not on file technologies.
    const row2 = within(jobsTable).getByRole("button", { name: /Firm 2(?!\d)/ }).closest("tr")!;
    expect(row2.textContent).toContain("Jan 2021, still going");
    expect(row2.textContent).toContain("3 clients");
    const row3 = within(jobsTable).getByRole("button", { name: /Firm 3(?!\d)/ }).closest("tr")!;
    expect(row3.textContent).toContain("May 2012, end not on file");
    expect(within(row3).getAllByRole("cell")[1]!.textContent).toBe("Not on file");
    expect(within(row3).getAllByRole("cell")[2]!.textContent).toContain("Not on file");
    // Row 4: 1 project (singular).
    const row4 = within(jobsTable).getByRole("button", { name: /Firm 4(?!\d)/ }).closest("tr")!;
    expect(within(row4).getAllByRole("cell")[1]!.textContent).toBe("1 project");

    // AC 5: Show more loads remaining 10 rows and focuses row 51.
    await userEvent.click(screen.getByRole("button", { name: /Show more/i }));
    expect(await screen.findByRole("button", { name: /Firm 51/ })).toBeTruthy();
    expect(within(jobsTable).getAllByRole("row")).toHaveLength(61);
    expect(document.activeElement).toBe(within(jobsTable).getByRole("button", { name: /Firm 51/ }));
    expect(calls.some((c) => c.url.pathname === "/api/facts" && c.url.searchParams.get("limit") === "50")).toBe(true);

    // AC 3: Only taken in automatically sends only=taken-in to server.
    await userEvent.click(screen.getByRole("button", { name: "Only taken in automatically" }));
    expect(location.hash).toBe("#/record?only=taken-in");
    expect(await screen.findByRole("button", { name: /Firm 2(?!\d)/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Larkspur Maps/ })).toBeNull();

    // AC 6: Projects tab & opening "Print orders" opens Page and Close restores focus; dates & technology previews shown.
    await userEvent.click(screen.getByRole("button", { name: "Projects" }));
    const projTable = await screen.findByRole("table", { name: "Projects" });
    const printBtn = within(projTable).getByRole("button", { name: /Print orders/ });
    const printTr = printBtn.closest("tr")!;
    expect(printTr.textContent).toContain("Larkspur Maps, Northsea Hydro");
    expect(printTr.textContent).toContain("Feb 2020 to Aug 2022");
    expect(printTr.textContent).toContain("Orderbase, SQLite, TypeScript +1");
    expect(printTr.textContent).toContain("4 technologies");
    const stationTr = within(projTable).getByRole("button", { name: /Station maps/ }).closest("tr")!;
    expect(stationTr.textContent).toContain("some time in 2014");
    await userEvent.click(printBtn);
    // Split list beside open page also uses formatted dates, never raw ISO.
    const splitList = screen.getByLabelText("Projects list");
    expect(splitList.textContent).toContain("Feb 2020 to Aug 2022");
    expect(splitList.textContent).not.toContain("2020-02");
    await userEvent.click(await screen.findByRole("button", { name: /cv\.txt/ }));
    expect(await screen.findByText("Led Print orders at Larkspur Maps.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /^Close/ }));
    expect(screen.queryByText("Led Print orders at Larkspur Maps.")).toBeNull();
    expect(document.activeElement).toBe(await screen.findByRole("button", { name: /Print orders/ }));

    // AC 7: Empty filter names the filter and offers Clear filter.
    await userEvent.click(screen.getByRole("button", { name: "Only taken in automatically" }));
    const emptyRegion = await screen.findByRole("region", { name: "Nothing matches this filter" });
    expect(emptyRegion.textContent).toContain("Only taken in automatically");
    await userEvent.click(within(emptyRegion).getByRole("button", { name: /Clear filter/i }));
    expect(await screen.findByRole("table", { name: "Projects" })).toBeTruthy();

    // AC 8 & Point 1: Technologies shows "and 1 more", "still going" without "since", and a bare year alone.
    await userEvent.click(screen.getByRole("button", { name: "Technologies" }));
    const techTable = await screen.findByRole("table", { name: "Technologies" });
    const sqlRow = within(techTable).getByRole("button", { name: /SQLite/ }).closest("tr")!;
    expect(sqlRow.textContent).toContain("Larkspur Maps, Moorhen Press, Gullwing Ferries and 1 more");
    expect(sqlRow.textContent).toContain("2012 to 2015; 2018, still going");
    expect(sqlRow.textContent).not.toMatch(/\bsince\b/i);
    const rustRow = within(techTable).getByRole("button", { name: /Rust/ }).closest("tr")!;
    expect(rustRow.textContent).toContain("some time in 2024");
  });

  it("shows error state with Try again when facts fail to load", async () => {
    let fail = true;
    fakeServer(opens({
      "/api/facts": () => (fail ? { status: 500, body: { error: { code: "internal", message: "boom" } } } : page([fact(11, "Lead engineer", { kind: "role", employers: ["Larkspur Maps"], projects: 1, technologies: 2, sources: 1, state: "yes", confirmed: true, fresh: fresh(null) })])),
    }));
    render(<Record open={null} onSessionEnded={() => {}} />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Could not be read");
    expect(alert.textContent).toContain("Nothing was changed.");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Jobs" })).toBeTruthy();
  });

  it("browses Other and All facts tabs without a search (PANT-4042)", async () => {
    const shop = fact(21, "Bramble Frames", { kind: "employer", proof: 1, proofMeans: "on a profile or in a document", answer: "not proven yet", fresh: fresh(null) });
    const course = fact(22, "Frame building course", { kind: "education", proof: 0, proofMeans: "only mentioned", answer: "not proven yet", fresh: fresh(null) });
    const way = fact(23, "Lean shop floor", { kind: "methodology", proof: 2, proofMeans: "you said it", answer: "not proven yet", fresh: fresh(null) });
    const { calls } = fakeServer(
      opens({
        "/api/facts": (url) => {
          const kind = url.searchParams.get("kind") ?? "";
          if (url.searchParams.get("group") === "jobs") return page([shop]);
          if (kind.includes(",")) return page([course]);
          if (!url.searchParams.has("kind")) return page([shop, course, way]);
          return page(kind === "skill" ? SKILLS : []);
        },
      }),
    );
    history.replaceState(null, "", `/${recordHref({})}`);
    render(<App />);
    await screen.findByRole("table", { name: "Jobs" });
    await userEvent.click(screen.getByRole("button", { name: "Other" }));
    const other = await screen.findByRole("table", { name: "Other facts" });
    expect(names(other)).toEqual(["Frame building course"]);
    expect(within(other).getByText("Education")).toBeTruthy();
    const asked = calls.filter((c) => c.url.pathname === "/api/facts" && c.url.searchParams.get("kind")?.includes(",") && !c.url.searchParams.get("kind")!.includes("skill")).map((c) => c.url.searchParams.get("kind")!.split(","));
    expect(asked[0]).not.toContain("skill");
    expect(asked[0]).not.toContain("employer");
    expect(asked[0]).toContain("client");
    expect(asked[0]).not.toContain("certification");
    await userEvent.click(screen.getByRole("button", { name: "All facts" }));
    const every = await screen.findByRole("table", { name: "All facts" });
    expect(names(every)).toEqual(["Bramble Frames", "Frame building course", "Lean shop floor"]);
    expect(location.hash).toBe("#/record?view=facts");
  });

  it("says when a filter finds nothing, and Clear filter turns it off", async () => {
    fakeServer(opens({
      "/api/facts": (url) => page(url.searchParams.get("only") ? [] : [SKILLS[0]]),
    }));
    history.replaceState(null, "", `/${recordHref({ view: "technologies", only: "not-yet" })}`);
    render(<App />);
    const emptyRegion = await screen.findByRole("region", { name: "Nothing matches this filter" });
    expect(emptyRegion.textContent).toContain("Only not yet");
    await userEvent.click(within(emptyRegion).getByRole("button", { name: /Clear filter/i }));
    expect(names(await technologies())).toEqual(["Wheel truing"]);
  });

  it("keeps the view and sort when an opened source closes", async () => {
    fakeServer(opens());
    history.replaceState(null, "", `/${recordHref({ view: "technologies", sort: "-level" })}`);
    render(<App />);
    await userEvent.click(within(await technologies()).getByRole("button", { name: /Wheel truing/ }));
    await screen.findByRole("button", { name: /jig-notes/ });
    await userEvent.keyboard("{Escape}");
    expect(location.hash).toBe("#/record?view=technologies&sort=-level");
  });
});

describe("the window's screens", () => {
  it("goes to the record and to what waits from the navigation", async () => {
    fakeServer(opens({ "/api/waiting": page([]) }));
    render(<App />);
    await screen.findByRole("list", { name: "In your twin" });
    await userEvent.click(screen.getByRole("link", { name: /Record/ }));
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Everything on file",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /Record/ }).getAttribute("aria-current"),
    ).toBe("page");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    await userEvent.click(screen.getByRole("link", { name: /Waiting/ }));
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: /wait for your yes|waits for your yes/,
      }),
    ).toBeTruthy();
  });
});

describe("Record says only what is so (rt-82, review of b983e743)", () => {
  const show = (view: string, items: unknown[], more: Routes = {}) => {
    const server = fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": page(items), ...more });
    render(<Record open={null} view={view} onSessionEnded={() => {}} />);
    return server;
  };
  const rowOf = (table: HTMLElement, name: RegExp) => within(table).getByRole("button", { name }).closest("tr")!;

  it("says GigRadar says you confirmed only where its own record says so", async () => {
    const row = (id: number, name: string, extra: Record<string, unknown>) => fact(id, name, { kind: "skill", proof: 0, proofMeans: "only mentioned", confirmed: false, state: "gigradar", saidByGigradar: false, ...extra });
    for (const view of ["technologies", "facts"]) {
      show(view, [row(1, "Perl", {}), row(2, "Kubernetes", { saidByGigradar: true }), row(3, "TIG welding", { takenIn: true })]);
      const table = await screen.findByRole("table");
      expect(rowOf(table, /Perl/).textContent).toContain("From GigRadar, not confirmed by you");
      expect(rowOf(table, /Perl/).textContent).not.toContain("you confirmed this");
      expect(rowOf(table, /Kubernetes/).textContent).toContain("GigRadar says you confirmed this");
      expect(rowOf(table, /TIG welding/).textContent).toContain("Taken in");
      expect(rowOf(table, /TIG welding/).textContent).not.toContain("you confirmed this");
      cleanup();
    }
  });

  it("says Not on file, never 0, where no project is on file", async () => {
    show("jobs", [fact(1, "Weaver", { kind: "role", employers: ["Loomworks"], projects: 0, clients: 0, technologies: 0, technologyList: { names: [], more: 0 } })]);
    const table = await screen.findByRole("table", { name: "Jobs" });
    const cells = within(rowOf(table, /Loomworks/)).getAllByRole("cell");
    expect(cells[1]!.textContent).toBe("Not on file");
    expect(table.textContent).not.toMatch(/\b0 (projects|technologies)/);
  });

  it("shows more than three spans of use as the first, the last and how many more, all of them on the page", async () => {
    const useSpans = [
      { from: "2010-01", to: "2010-02" },
      { from: "2012-03", to: "2012-04" },
      { from: "2015-05", to: "2015-06" },
      { from: "2018-07", to: "2018-08" },
    ];
    show("technologies", [fact(1, "Rust", { kind: "skill", proof: 0, proofMeans: "only mentioned", fresh: fresh(null), useSpans })], {
      "/api/opened/1": { body: { fact: { id: 1, link: "sosia:fact/1", kind: "skill", name: "Rust", from: null, to: null, state: "yes", takenIn: false }, groups: [], numbered: [], held: 0, head: { sources: 0, heldSources: 0, useSpans, presence: Object.fromEntries(["sources", "employer", "project", "client", "technology", "used", "under", "start", "end"].map((k) => [k, "there"])) } } },
    });
    const table = await screen.findByRole("table", { name: "Technologies" });
    expect(rowOf(table, /Rust/).textContent).toContain("Jan 2010 to Feb 2010; Jul 2018 to Aug 2018 and 2 more");
    await userEvent.click(within(table).getByRole("button", { name: /Rust/ }));
    expect(await screen.findByText(/Jan 2010 to Feb 2010; Mar 2012 to Apr 2012; May 2015 to Jun 2015; Jul 2018 to Aug 2018/)).toBeTruthy();
  });

  it.each([
    ["projects", "Projects", "project"],
    ["technologies", "Technologies", "skill"],
    ["facts", "All facts", "skill"],
  ])("Show more on %s only adds rows at the end, in the server's order, and focuses the first new one", async (view, label, kind) => {
    const row = (id: number, name: string) => fact(id, name, { kind, proof: 0, proofMeans: "only mentioned" });
    const first = [row(9, "Anvil"), row(3, "bellows")];
    const next = [row(1, "Crucible"), row(2, "Aardvark")];
    const { calls } = fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": (url) => (url.searchParams.get("after") ? page(next) : page(first, "3")) });
    render(<Record open={null} view={view} onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table", { name: label });
    const names = () => within(table).getAllByRole("rowheader").map((h) => h.textContent!.replace(/\d+ technolog.*|Not on file.*/, ""));
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    await within(table).findByRole("button", { name: /Crucible/ });
    expect(names().map((n) => n.match(/Anvil|bellows|Crucible|Aardvark/)![0])).toEqual(["Anvil", "bellows", "Crucible", "Aardvark"]);
    expect(document.activeElement?.textContent).toContain("Crucible");
    expect(calls.map((c) => String(c.url)).filter((u) => u.includes("/api/facts")).every((u) => u.includes("order=name"))).toBe(true);
  });

  it("says the kind beside two technologies of one name, and that a certificate still runs", async () => {
    const skill = (id: number, name: string, kind: string) => fact(id, name, { kind, proof: 0, proofMeans: "only mentioned", fresh: fresh(null) });
    show("technologies", [skill(1, "Queues", "skill"), skill(2, "Queues", "concept"), skill(3, "Rust", "skill")]);
    const table = await screen.findByRole("table", { name: "Technologies" });
    const names = within(table).getAllByRole("rowheader").map((h) => h.textContent);
    expect(names).toEqual(["Queues (skill)", "Queues (concept)", "Rust"]);
    expect(expiryWords("2031-06", "2027-01-01")).toBe("runs out Jun 2031");
    expect(expiryWords("2019", "2027-01-01")).toBe("ran out 2019");
  });
});
