// Every record in view (ap-06): the record, a recording, what waits, the source panel. All names are made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../App.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { readRoute, recordHref } from "../route.ts";
import { Record } from "../screens/Record.tsx";
import { Recording } from "../screens/Recording.tsx";
import { Waiting } from "../screens/Waiting.tsx";
import { fakeServer, fact, STATUS, type Routes } from "./fake-server.ts";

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
    "/api/facts": (url) =>
      page(
        url.searchParams.get("kind") === "skill" ||
          !url.searchParams.get("kind")
          ? SKILLS
          : [],
      ),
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
        fact(2, "Saddle stitching", { ...SKILLS[1], confirmed, confirmation: confirmed ? "confirmed" : "unconfirmed", saidByGigradar: true, fresh: fresh(null) }),
      ]),
      "/api/waiting": page([]),
      "/api/facts/yes": () => { confirmed = true; return {body:{id:2,state:"yes",fact:"sosia:fact/2"}}; },
    }));
    let view = render(<Record open={null} onSessionEnded={() => {}} />);
    expect(await screen.findByText("GigRadar says you confirmed this")).toBeTruthy();
    view.unmount();
    view = render(<Waiting onSessionEnded={() => {}} />);
    expect(await screen.findByText("GigRadar says you confirmed this")).toBeTruthy();
    await userEvent.click(await screen.findByRole("button",{name:"Yes, Saddle stitching"}));
    expect(await screen.findByRole("link",{name:"See it on the record"})).toBeTruthy();
    expect(calls.filter(call => call.url.pathname === "/api/facts/yes")).toHaveLength(1);
    view.unmount();
    render(<Record open={null} onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table",{name:"Skills"});
    const row = within(table).getByRole("button",{name:"Saddle stitching"}).closest("tr")!;
    expect(within(row).getByText("Yes")).toBeTruthy();
    expect(screen.queryByText("GigRadar says you confirmed this")).toBeNull();
  });

  it("shows a skill's level, proof, freshness and the owner's yes side by side", async () => {
    fakeServer(opens());
    render(<Record open={null} onSessionEnded={() => {}} />);
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Everything on file",
      }),
    ).toBeTruthy();
    const table = await screen.findByRole("table", { name: "Skills" });
    const heads = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(heads).toEqual(["Skill", "Certificates", "Level", "Proof", "Last used", "Your yes"]);
    const row = (name: string) =>
      within(table).getByRole("button", { name }).closest("tr")!;
    const cells = (name: string) =>
      within(row(name))
        .getAllByRole("cell")
        .map((c) => c.textContent);
    // The skill's name is the row's header; the five answers are its cells.
    expect(cells("Wheel truing")).toEqual([
      "None on file",
      "Advanced",
      "Something to show",
      "2026-10-01",
      "Yes",
    ]);
    expect(cells("Saddle stitching")).toEqual([
      "None on file",
      "Not set",
      "Only mentioned",
      "Not on file",
      "Not yet",
    ]);
    expect(cells("Enamel badges")[3]).toMatch(/2019.*rusty/i);
    expect(cells("Enamel badges")[4]).toBe("Withdrawn");
    expect(screen.getByText(/“Not on file” does not mean no/)).toBeTruthy();
  });

  it("says None on file for an empty or absent list of skill certificates", async () => {
    fakeServer(opens({
      "/api/facts": (url) => page(url.searchParams.get("kind") === "skill" ? [
        { ...SKILLS[0], certificates: [] },
        SKILLS[1],
      ] : []),
    }));
    render(<Record open={null} onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table", { name: "Skills" });
    for (const name of ["Wheel truing", "Saddle stitching"]) {
      const row = within(table).getByRole("button", { name }).closest("tr")!;
      expect(row.querySelector('[data-label="Certificates"]')?.textContent).toBe("None on file");
    }
  });

  it("opens a skill's source, and gives focus back to the row on close", async () => {
    fakeServer(opens());
    render(<Record open={null} onSessionEnded={() => {}} />);
    const button = await screen.findByRole("button", { name: "Wheel truing" });
    await userEvent.click(button);
    const panel = await screen.findByRole("complementary", { name: "Source" });
    expect(
      await within(panel).findByText("Trued forty wheels for the club."),
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      within(panel).getByRole("heading", { name: "Source" }),
    );
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Source" })).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("says a disputed skill is disputed, in words, in its row and in its panel (PANT-4038)", async () => {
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
        "/api/facts": (url) => page(url.searchParams.get("kind") === "skill" ? [...SKILLS, disputed] : []),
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
    render(<Record open={null} onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table", { name: "Skills" });
    const cells = (name: string) =>
      within(within(table).getByRole("button", { name }).closest("tr")!)
        .getAllByRole("cell")
        .map((c) => c.textContent);
    expect(cells("Frame brazing")[2]).toBe("Something to show Disputed");
    // Only the disputed row carries the word.
    expect(cells("Wheel truing")[2]).toBe("Something to show");
    await userEvent.click(within(table).getByRole("button", { name: "Frame brazing" }));
    const panel = await screen.findByRole("complementary", { name: "Source" });
    expect(await within(panel).findByText("Disputed")).toBeTruthy();
    expect(within(panel).getByText(/These sources disagree/)).toBeTruthy();
    const from = [...panel.querySelectorAll(".passages p")].map((p) => p.textContent);
    expect(from).toEqual(["repo: frame-notes", "answer: interview · says it is not so"]);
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
    render(<Record open={null} onSessionEnded={() => {}} />);
    await screen.findByRole("table", { name: "Skills" });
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
    render(<Record open={null} onSessionEnded={() => {}} />);
    await screen.findByRole("table", { name: "Skills" });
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
    const panel = await screen.findByRole("complementary", { name: "Source" });
    expect(await within(panel).findByText(/GigRadar owns this/)).toBeTruthy();
    expect(within(panel).getByText(/Change it in GigRadar/)).toBeTruthy();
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
      /not on file/i,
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

describe("the record's tables (PANT-4405)", () => {
  const names = (table: HTMLElement) =>
    within(table)
      .getAllByRole("rowheader")
      .map((h) => h.textContent);
  const skills = () => screen.findByRole("table", { name: "Skills" });

  it("sorts by level, most first, then the other way; a level not set stays last", async () => {
    fakeServer(opens());
    history.replaceState(null, "", "/#/record");
    render(<App />);
    let table = await skills();
    await userEvent.click(within(table).getByRole("button", { name: "Level" }));
    expect(location.hash).toBe("#/record?sort=-level");
    table = await skills();
    expect(within(table).getByRole("columnheader", { name: /Level/ }).getAttribute("aria-sort")).toBe("descending");
    // Wheel truing is advanced; the other two have no level, which is not on file, never least.
    expect(names(table)).toEqual(["Wheel truing", "Saddle stitching", "Enamel badges"]);
    await userEvent.click(within(table).getByRole("button", { name: "Level" }));
    expect(location.hash).toBe("#/record?sort=level");
    table = await skills();
    expect(within(table).getByRole("columnheader", { name: /Level/ }).getAttribute("aria-sort")).toBe("ascending");
    expect(names(table)[2]).toBe("Enamel badges");
    expect(names(table)[0]).toBe("Wheel truing");
  });

  it("sorts by proof, last used and the owner's yes", async () => {
    fakeServer(opens());
    const at = (sort: string) => {
      history.replaceState(null, "", `/${recordHref({ sort })}`);
      return render(<App />);
    };
    let view = at("-proof");
    expect(names(await skills())).toEqual(["Wheel truing", "Enamel badges", "Saddle stitching"]);
    view.unmount();
    view = at("proof");
    expect(names(await skills())).toEqual(["Saddle stitching", "Enamel badges", "Wheel truing"]);
    view.unmount();
    // Saddle stitching was never used on file: last, whichever way.
    view = at("used");
    expect(names(await skills())).toEqual(["Enamel badges", "Wheel truing", "Saddle stitching"]);
    view.unmount();
    view = at("-yes");
    expect(names(await skills())).toEqual(["Wheel truing", "Saddle stitching", "Enamel badges"]);
    view.unmount();
  });

  it("review 6: Only not yet includes GigRadar-attributed facts awaiting the owner", async () => {
    fakeServer(opens({"/api/facts":page([...SKILLS,fact(4,"Loom tuning",{saidByGigradar:true,confirmed:false,proof:0,proofMeans:"only mentioned",answer:"not proven yet",fresh:fresh(null)})])}));
    history.replaceState(null,"","/#/record"); render(<App />); await skills();
    await userEvent.click(screen.getByRole("button",{name:"Only not yet"}));
    expect(names(await skills())).toEqual(["Loom tuning","Saddle stitching"]);
  });

  it("review 6: Your yes sorts attributed facts with other facts awaiting the owner in both directions", async () => {
    fakeServer(opens({"/api/facts":page([...SKILLS,fact(4,"Loom tuning",{saidByGigradar:true,confirmed:false,proof:0,proofMeans:"only mentioned",answer:"not proven yet",fresh:fresh(null)})])}));
    history.replaceState(null,"","/#/record?sort=yes"); let view=render(<App />);
    expect(names(await skills())).toEqual(["Enamel badges","Loom tuning","Saddle stitching","Wheel truing"]); view.unmount();
    history.replaceState(null,"","/#/record?sort=-yes"); view=render(<App />);
    expect(names(await skills())).toEqual(["Wheel truing","Loom tuning","Saddle stitching","Enamel badges"]);
  });

  it("shows only what has no yes yet, and keeps it in the address", async () => {
    fakeServer(opens());
    history.replaceState(null, "", "/#/record");
    render(<App />);
    await skills();
    const only = screen.getByRole("button", { name: "Only not yet" });
    expect(only.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(only);
    expect(location.hash).toBe("#/record?only=not-yet");
    expect(names(await skills())).toEqual(["Saddle stitching"]);
    expect(screen.getByRole("button", { name: "Only not yet" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "Only not yet" }));
    expect(location.hash).toBe("#/record");
    expect(names(await skills())).toHaveLength(3);
  });

  it("opens on the view, sort and filter the address names, as after a reload", async () => {
    const roles = [
      fact(11, "Shop lead", { kind: "role", proof: 2, proofMeans: "you said it", answer: "not proven yet", fresh: fresh(null) }),
      fact(12, "Courier", { kind: "role", proof: 3, proofMeans: "there is something to show", answer: "proven", confirmed: true, fresh: fresh(null) }),
      fact(13, "Mechanic", { kind: "role", proof: 3, proofMeans: "there is something to show", answer: "not proven yet", fresh: fresh(null) }),
    ];
    const { calls } = fakeServer(
      opens({
        "/api/facts": (url) =>
          url.searchParams.get("kind") !== "role"
            ? page([])
            : url.searchParams.get("after")
              ? page(roles.slice(2))
              : page(roles.slice(0, 2), "12"),
      }),
    );
    history.replaceState(null, "", `/${recordHref({ view: "roles", sort: "-proof", only: "not-yet" })}`);
    render(<App />);
    const table = await screen.findByRole("table", { name: "Roles" });
    expect(screen.getByRole("button", { name: "Roles" }).getAttribute("aria-pressed")).toBe("true");
    // Every page is read before a sort or a filter, so they cover the whole list.
    expect(names(table)).toEqual(["Mechanic", "Shop lead"]);
    expect(
      calls.filter((c) => c.url.pathname === "/api/facts" && c.url.searchParams.get("kind") === "role").map((c) => c.url.searchParams.get("after")),
    ).toEqual([null, "12"]);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    // Another view starts plain.
    await userEvent.click(screen.getByRole("button", { name: "Skills" }));
    expect(location.hash).toBe("#/record");
  });

  it("browses employers, and every other kind of fact, without a search (PANT-4042)", async () => {
    const shop = fact(21, "Bramble Frames", { kind: "employer", proof: 1, proofMeans: "on a profile or in a document", answer: "not proven yet", fresh: fresh(null) });
    const course = fact(22, "Frame building course", { kind: "education", proof: 0, proofMeans: "only mentioned", answer: "not proven yet", fresh: fresh(null) });
    const way = fact(23, "Lean shop floor", { kind: "methodology", proof: 2, proofMeans: "you said it", answer: "not proven yet", fresh: fresh(null) });
    const { calls } = fakeServer(
      opens({
        "/api/facts": (url) => {
          const kind = url.searchParams.get("kind") ?? "";
          if (kind === "employer") return page([shop]);
          if (kind.includes(",")) return page([course, way]);
          if (!url.searchParams.has("kind")) return page([shop, course, way]);
          return page(kind === "skill" ? SKILLS : []);
        },
      }),
    );
    history.replaceState(null, "", `/${recordHref({})}`);
    render(<App />);
    await skills();
    await userEvent.click(screen.getByRole("button", { name: "Employers" }));
    expect(names(await screen.findByRole("table", { name: "Employers" }))).toEqual(["Bramble Frames"]);
    expect(location.hash).toBe("#/record?view=employers");
    await userEvent.click(screen.getByRole("button", { name: "Other" }));
    const other = await screen.findByRole("table", { name: "Other facts" });
    expect(names(other)).toEqual(["Frame building course", "Lean shop floor"]);
    expect(within(other).getByText("Education")).toBeTruthy();
    expect(within(other).getByText("Way of working")).toBeTruthy();
    // Other asks for every kind no tab of its own shows, in one list.
    const asked = calls.filter((c) => c.url.pathname === "/api/facts" && c.url.searchParams.get("kind")?.includes(",")).map((c) => c.url.searchParams.get("kind")!.split(","));
    expect(asked[0]).not.toContain("skill");
    expect(asked[0]).not.toContain("employer");
    expect(asked[0]).toContain("client");
    expect(asked[0]).not.toContain("certification");
    // All facts is every kind at once: what Home's count of facts counts (PANT-4401).
    await userEvent.click(screen.getByRole("button", { name: "All facts" }));
    const every = await screen.findByRole("table", { name: "All facts" });
    expect(names(every)).toEqual(["Bramble Frames", "Frame building course", "Lean shop floor"]);
    expect(location.hash).toBe("#/record?view=facts");
  });

  it("says when nothing waits for a yes, and the filter can be turned off", async () => {
    fakeServer(opens({ "/api/facts": page([SKILLS[0]]) }));
    history.replaceState(null, "", `/${recordHref({ only: "not-yet" })}`);
    render(<App />);
    expect(await screen.findByText("Nothing here waits for your yes.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Only not yet" }));
    expect(names(await skills())).toEqual(["Wheel truing"]);
  });

  it("keeps the view and sort when an opened record closes", async () => {
    fakeServer(opens());
    history.replaceState(null, "", `/${recordHref({ sort: "-level" })}`);
    render(<App />);
    await userEvent.click(within(await skills()).getByRole("button", { name: "Wheel truing" }));
    await screen.findByRole("complementary", { name: "Source" });
    await userEvent.keyboard("{Escape}");
    expect(location.hash).toBe("#/record?sort=-level");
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
