// "What you worked with" on today's timeline (rt-50, briefs A and B). All people, firms and products are made up.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Span, SpanRow, SpansAnswer } from "../api/spans.ts";
import { YearsOfUse } from "../parts/YearsOfUse.tsx";
import { Timeline } from "../screens/Timeline.tsx";
import { fakeServer, fact, STATUS, type Routes } from "./fake-server.ts";

beforeEach(() => {
  sessionStorage.setItem("sosia-key", "test-key");
  // Default to a wide desktop window (>= 1100 px) unless a test sets phone/narrow.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width: 1100px"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

const setPhone = () =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width: 760px"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

function makeSpan(over: Partial<Span> = {}): Span {
  return {
    skill: 101,
    from: "2009-04",
    to: "2012-08",
    end: "known",
    draw: "outline",
    work: 201,
    via: "sosia:fact/201",
    viaName: "Systems developer",
    state: "waits",
    fromGigradar: false,
    conflict: false,
    edge: null,
    suggestion: 501,
    sources: 1,
    paper: "sosia:document/1#line=4",
    ...over,
  };
}

function makeRow(skill: number, name: string, spans: Span[]): SpanRow {
  return { skill, name, spans: spans.map((s) => ({ ...s, skill })) };
}

const ROLES = [
  fact(201, "Systems developer", { kind: "role", validFrom: "2009-04", validTo: "2012-08", employers: ["Gullwing Ferries"] }),
  fact(202, "Senior developer", { kind: "role", validFrom: "2012-09", validTo: "2016-02", employers: ["Moorhen Press"] }),
  fact(203, "Frame builder", { kind: "role", validFrom: "2018-03", validTo: null, end: "ongoing", employers: ["Bramblewick Cycles"] }),
];

const LEDGERLINE_THEME = {
  link: "sosia:fact/101",
  kind: "skill",
  factKind: "skill",
  name: "Ledgerline",
  moments: [{ source: "sosia:recording/9", link: "sosia:recording/9#turn=1", date: "2025-05-10T10:00:00Z", mentions: 1, found: "on the fact" }],
  sources: 1,
  first: "2025-05-10T10:00:00Z",
  last: "2025-05-10T10:00:00Z",
  peak: { year: "2025", moments: 1 },
  undated: 0,
  level: null,
  proof: 1,
  lastUsed: null,
  confirmed: true,
  answer: "not proven yet",
  strong: false,
};

const BRAZING_THEME = {
  link: "sosia:fact/102",
  kind: "skill",
  factKind: "skill",
  name: "Brazing",
  moments: [{ source: "sosia:recording/2", link: "sosia:recording/2#turn=1", date: "2024-03-14T10:00:00Z", mentions: 2, found: "on the fact" }],
  sources: 2,
  first: "2024-03-14T10:00:00Z",
  last: "2024-03-14T10:00:00Z",
  peak: { year: "2024", moments: 1 },
  undated: 0,
  level: "working",
  proof: 1,
  lastUsed: "2024-03-14",
  confirmed: true,
  answer: "not proven yet",
  strong: false,
};

const EMPTY_TRAYS = { undated: [], untied: [], projectsFromRepositories: [] };

const CAREER_SPANS: SpansAnswer = {
  rows: [
    makeRow(101, "Ledgerline", [
      makeSpan({ from: "2009-04", to: "2012-08", work: 201, via: "sosia:fact/201", viaName: "Systems developer", paper: "sosia:document/1#line=4", suggestion: 501 }),
      makeSpan({ from: "2012-09", to: "2016-02", work: 202, via: "sosia:fact/202", viaName: "Senior developer", paper: "sosia:document/1#line=7", suggestion: 502 }),
    ]),
  ],
  held: 0,
  undrawn: 0,
  trays: EMPTY_TRAYS,
};

/** The same bars of a technology that only waiting words name: it has no page of its own, so its paper opens. */
const WAITING_ONLY: SpansAnswer = { ...CAREER_SPANS, rows: CAREER_SPANS.rows.map((row) => makeRow(-row.skill, row.name, row.spans)) };

/** A technology's page as /api/opened gives it. */
const openedSkill = (id: number, name: string, more: Record<string, unknown> = {}) => ({
  fact: { id, link: `sosia:fact/${id}`, kind: "skill", name, from: null, to: null, state: "yes", takenIn: false },
  groups: [{ kind: "employers", lines: [{ name: "Gullwing Ferries", link: "sosia:fact/301", state: "yes", takenIn: false, from: "2009-04", to: "2012-08", sources: [] }] }],
  numbered: [],
  held: 0,
  ...more,
});

function baseRoutes(spans: SpansAnswer | (() => { status?: number; body: unknown }) = CAREER_SPANS, extra: Routes = {}): Routes {
  return {
    "/api/status": { body: { twin: STATUS } },
    "/api/themes": { body: [LEDGERLINE_THEME, BRAZING_THEME] },
    "/api/facts": (url) => ({
      body: { items: url.searchParams.get("kind") === "role" ? ROLES : [], next: null },
    }),
    "/api/spans": typeof spans === "function" ? spans : { body: spans },
    "/api/added": { body: { items: [], next: null } },
    "/api/open": (url) => {
      const link = url.searchParams.get("link") ?? "";
      if (link.startsWith("sosia:document/1")) {
        const line = Number(/#line=(\d+)/.exec(link)?.[1] ?? 4);
        return {
          body: {
            link,
            name: "marlo-resume.txt",
            date: "2026-06-01T09:00:00Z",
            lineCount: 10,
            lines: [
              { line: 3, text: "Systems developer, Gullwing Ferries, April 2009 - August 2012", here: line === 3 },
              { line: 4, text: "Built the timetable service on Ledgerline.", here: line === 4 },
              { line: 7, text: "Moved the print queue to Ledgerline.", here: line === 7 },
            ],
          },
        };
      }
      return { body: { link, held: null, origin: null, evidence: { source: "marlo-resume.txt", source_kind: "document", passage: "Ledgerline" } } };
    },
    ...extra,
  };
}

describe("What you worked with (rt-50)", () => {
  it("shows Ledgerline with outline waiting bars in 2009-2012 and 2012-2016, none at the talk year, and removes it from What came up", async () => {
    fakeServer(baseRoutes());
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    // Release (c) words under the heading: waiting for your yes, with no release-(b) "cannot take your answer yet" notice.
    expect(group.textContent).toContain("Sosia found these in your papers.");
    expect(group.textContent).toContain("means: waiting for your yes. Press a name to see where it is written and answer on its card.");
    expect(group.textContent).not.toContain("cannot take your answer yet");

    const row = within(group).getByRole("heading", { level: 3, name: "Ledgerline" }).closest("li")!;
    const bars = Array.from(row.querySelectorAll<HTMLButtonElement>("button.it.use"));
    expect(bars).toHaveLength(2);
    expect(bars[0]!.getAttribute("aria-label")).toMatch(/2009 to 2012/);
    expect(bars[1]!.getAttribute("aria-label")).toMatch(/2012 to 2016/);
    // No bar at the 2025 talk year.
    expect(bars.some((b) => /2025/.test(b.getAttribute("aria-label") ?? ""))).toBe(false);
    // Outline bars with "?" mark shape (shape + word, never color alone).
    for (const bar of bars) {
      expect(bar.querySelector(".from-job")).toBeTruthy();
      expect(bar.querySelector(".mk-ask")).toBeTruthy();
    }

    // Tied skill Ledgerline leaves "What came up" below; untied Brazing stays.
    const chart = screen.getByRole("group", { name: /what you did, and how often/i });
    const ribbons = within(chart)
      .getAllByRole("button", { name: /moments? shown$/ })
      .map((b) => b.getAttribute("aria-label"));
    expect(ribbons).toEqual(["Brazing, 1 moment shown"]);
  });

  it("shows Ledgerline in the phone list form with both jobs and no talk year", async () => {
    setPhone();
    fakeServer(baseRoutes());
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    const item = within(group).getByRole("heading", { level: 3, name: "Ledgerline" }).closest("li")!;
    expect(item.textContent).toMatch(/2009 to 2012/);
    expect(item.textContent).toMatch(/2012 to 2016/);
    expect(item.textContent).not.toMatch(/2025/);
    expect(item.querySelectorAll(".mk-ask").length).toBeGreaterThanOrEqual(2);
  });

  it("shows 12 of 34 technologies wide (each dated job first, then most years), and All opens the rest", async () => {
    const user = userEvent.setup();
    const jobs = [
      { id: 301, name: "Job One", from: "2009-01", to: "2011-12" },
      { id: 302, name: "Job Two", from: "2012-01", to: "2014-12" },
      { id: 303, name: "Job Three", from: "2015-01", to: "2018-12" },
      { id: 304, name: "Job Four", from: "2019-01", to: "2023-12" },
    ];
    // 34 technologies: the first 4 each cover one job with high source count; the rest vary in years of use.
    const rows: SpanRow[] = Array.from({ length: 34 }, (_, i) => {
      const job = jobs[i % jobs.length]!;
      const longSpan = i >= 4 && i < 12;
      return makeRow(1000 + i, `Tech ${String(i + 1).padStart(2, "0")}`, [
        makeSpan({
          // Each begins in a month of its own: two with the same years would be one row.
          from: `${(longSpan ? "2009-01" : job.from).slice(0, 4)}-${String(Math.floor(i / 4) + 1).padStart(2, "0")}`,
          to: longSpan ? "2023-12" : job.to,
          work: job.id,
          via: `sosia:fact/${job.id}`,
          viaName: job.name,
          sources: i < 4 ? 5 : 1,
          state: i % 3 === 0 ? "yes" : i % 3 === 1 ? "taken_in" : "waits",
          draw: i % 2 === 0 ? "filled" : "outline",
          paper: `sosia:document/1#line=${i + 1}`,
          suggestion: 2000 + i,
        }),
      ]);
    });

    fakeServer(baseRoutes({ rows, held: 0, undrawn: 0, trays: EMPTY_TRAYS }));
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    expect(within(group).getAllByRole("heading", { level: 3 })).toHaveLength(12);
    // Each of the 4 dated jobs is represented in the first 12.
    for (const name of ["Tech 01", "Tech 02", "Tech 03", "Tech 04"]) {
      expect(within(group).getByRole("heading", { level: 3, name })).toBeTruthy();
    }

    const allBtn = within(group).getByRole("button", { name: "All 34 technologies" });
    expect(allBtn.getAttribute("aria-expanded")).toBe("false");
    await user.click(allBtn);
    expect(allBtn.getAttribute("aria-expanded")).toBe("true");
    expect(within(group).getAllByRole("heading", { level: 3 })).toHaveLength(34);

    // Close the list returns focus to the All button.
    const closeList = within(group).getByRole("button", { name: "Close the list" });
    await user.click(closeList);
    expect(allBtn.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(allBtn);
  });

  it("picks earliest jobs first when there are more dated jobs than rows, and shows 8 rows on phone", async () => {
    setPhone();
    // 14 distinct dated jobs (2009..2022), 1 tech each. On phone (limit 8), earliest 8 jobs (2009..2016) must win.
    const rows: SpanRow[] = Array.from({ length: 14 }, (_, i) => {
      const year = 2009 + i;
      return makeRow(2000 + i, `EarlyTech ${year}`, [
        makeSpan({
          from: `${year}-01`,
          to: `${year}-12`,
          work: 400 + i,
          via: `sosia:fact/${400 + i}`,
          viaName: `Role ${year}`,
          sources: 1,
          suggestion: 3000 + i,
        }),
      ]);
    });

    fakeServer(baseRoutes({ rows, held: 0, undrawn: 0, trays: EMPTY_TRAYS }));
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    const shown = within(group)
      .getAllByRole("heading", { level: 3 })
      .map((h) => h.textContent);
    expect(shown).toHaveLength(8);
    expect(shown).toEqual(["EarlyTech 2009", "EarlyTech 2010", "EarlyTech 2011", "EarlyTech 2012", "EarlyTech 2013", "EarlyTech 2014", "EarlyTech 2015", "EarlyTech 2016"]);
    expect(within(group).getByRole("button", { name: "All 14 technologies" })).toBeTruthy();
  });

  it("shows few rows without an All button", async () => {
    const rows: SpanRow[] = [
      makeRow(101, "Ledgerline", [makeSpan()]),
      makeRow(102, "SQL", [makeSpan({ from: "2014-01", to: "2016-02", draw: "filled", state: "taken_in", viaName: "Jig planner" })]),
    ];
    fakeServer(baseRoutes({ rows, held: 0, undrawn: 0, trays: EMPTY_TRAYS }));
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    expect(within(group).getAllByRole("heading", { level: 3 })).toHaveLength(2);
    expect(within(group).queryByRole("button", { name: /^All \d+ technologies$/ })).toBeNull();
  });

  it("shows the empty-before-paper state with Read a paper leading to Add, even with no dated facts", async () => {
    fakeServer(
      baseRoutes(
        { rows: [], held: 0, undrawn: 0, trays: EMPTY_TRAYS },
        {
          "/api/themes": { body: [] },
          "/api/facts": { body: { items: [], next: null } },
          "/api/added": { body: { items: [], next: null } },
        },
      ),
    );
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    expect(within(group).getByText("No source says yet where you used what.")).toBeTruthy();
    const link = within(group).getByRole("link", { name: "Read a paper" });
    expect(link.getAttribute("href")).toBe("#/add");
  });

  it("shows the empty-after-paper state with no Read a paper button when a paper is already on file", async () => {
    fakeServer(
      baseRoutes(
        { rows: [], held: 0, undrawn: 0, trays: EMPTY_TRAYS },
        {
          "/api/added": { body: { items: [{ link: "sosia:document/1", kind: "document", name: "notes.txt", date: "2026-06-01T09:00:00Z" }], next: null } },
        },
      ),
    );
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    expect(await within(group).findByText("Your papers name no technology together with a job. That does not mean there was none.")).toBeTruthy();
    expect(within(group).queryByRole("link", { name: "Read a paper" })).toBeNull();
  });

  it("shows disputed years with a dashed bar and Which one? words", async () => {
    const rows: SpanRow[] = [
      makeRow(101, "Ledgerline", [makeSpan({ from: "2009", to: "2012", conflict: true, state: "waits", sources: 2 })]),
    ];
    fakeServer(baseRoutes({ rows, held: 0, undrawn: 0, trays: EMPTY_TRAYS }));
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    const bar = group.querySelector<HTMLButtonElement>("button.it.use")!;
    expect(bar.querySelector(".fuzzy")).toBeTruthy();
    expect(bar.querySelector(".mk-ask")).toBeTruthy();
    expect(bar.getAttribute("aria-label")).toMatch(/Which one\?/i);
    expect(group.textContent).toMatch(/Your sources differ|Sources differ/i);
  });

  it("leaves undrawn ties to the Work without dates tray instead of release (b)'s undrawn line", async () => {
    const user = userEvent.setup();
    const undrawnTies = Array.from({ length: 12 }, (_, i) => ({
      link: `sosia:document/1#line=${i + 1}`,
      kind: "tie",
      name: `UndrawnTech ${i + 1}`,
      why: "used at Undated workshop, years not on file",
      waiting: true as const,
    }));

    fakeServer(
      baseRoutes({
        ...CAREER_SPANS,
        undrawn: 12,
        trays: { ...EMPTY_TRAYS, undated: undrawnTies },
      }),
    );
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    expect(group.textContent).not.toContain("belong to a job whose years are not on file");
    expect(within(group).queryByRole("button", { name: "Show their names" })).toBeNull();

    const trayBtn = screen.getByRole("button", { name: /Work without dates\s*12/ });
    await user.click(trayBtn);
    const trayBody = document.getElementById("tray-work")!;
    expect(within(trayBody).getByText("UndrawnTech 1")).toBeTruthy();
    expect(within(trayBody).getAllByText("used at Undated workshop, years not on file").length).toBeGreaterThan(0);
    await user.click(within(trayBody).getByRole("button", { name: "Show all 12" }));
    const eleventh = within(trayBody).getByRole("button", { name: "Open UndrawnTech 11" });
    expect(document.activeElement).toBe(eleventh);
  });

  it("opens the paper at its line in SourcePanel with the holding sentence, and Escape returns focus to the bar", async () => {
    const user = userEvent.setup();
    const server = fakeServer(baseRoutes(WAITING_ONLY));
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    const bar = group.querySelectorAll<HTMLButtonElement>("button.it.use")[0]!;

    bar.focus();
    await user.keyboard("{Enter}");

    const panel = await screen.findByRole("complementary", { name: "Source" });
    expect(await within(panel).findByText("Built the timetable service on Ledgerline.")).toBeTruthy();
    expect(within(panel).getByText("Is this wrong? Hold the paper, and what was found in it goes from here.")).toBeTruthy();
    const answerLink = within(panel).getByRole("link", { name: "Answer on the card" });
    expect(answerLink.getAttribute("href")).toBe("#/waiting?card=s501");
    expect(panel.textContent).not.toContain("cannot take your answer yet");
    expect(server.calls.some((c) => c.url.pathname === "/api/open" && c.url.searchParams.get("link") === "sosia:document/1#line=4")).toBe(true);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Source" })).toBeNull();
    expect(document.activeElement).toBe(bar);
  });

  it("shows an error with nothing changed and Try again when /api/spans fails, and recovers on retry", async () => {
    const user = userEvent.setup();
    let fail = true;
    fakeServer(
      baseRoutes(() => (fail ? { status: 500, body: { code: "failed", message: "boom" } } : { status: 200, body: CAREER_SPANS })),
    );
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    expect((await within(group).findByRole("alert")).textContent).toContain("Sosia could not read this just now. Nothing was changed.");
    const retry = within(group).getByRole("button", { name: "Try again" });

    // Rest of timeline still loaded normally.
    expect(screen.getByRole("group", { name: /what you did, and how often/i })).toBeTruthy();

    fail = false;
    await user.click(retry);
    expect(await within(group).findByRole("heading", { level: 3, name: "Ledgerline" })).toBeTruthy();
    expect(document.activeElement).toBe(heading);
  });

  it("opens on a copy of GigRadar and says why it cannot write, without Hold in the panel", async () => {
    const user = userEvent.setup();
    fakeServer(
      baseRoutes(WAITING_ONLY, {
        "/api/status": { body: { twin: { ...STATUS, mode: "mirror" } } },
      }),
    );
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    // Said once for the whole screen, in its one calm line.
    expect(screen.getAllByText(/copy/i)).toHaveLength(1);
    expect(group.textContent).not.toMatch(/GigRadar/);
    expect(group.textContent).toContain("Not yet: you have not said yes, or your sources differ.");

    const bar = group.querySelector<HTMLButtonElement>("button.it.use")!;
    await user.click(bar);
    const panel = await screen.findByRole("complementary", { name: "Source" });
    expect(within(panel).getByText("You cannot answer here: this twin is a copy.")).toBeTruthy();
    expect(within(panel).queryByText(/Hold the paper/)).toBeNull();
  });

  it("keeps role=status mounted from the start while loading and populates mo-appear text once at 240 ms without .mo-wait", () => {
    vi.useFakeTimers();
    try {
      const { container } = render(
        <YearsOfUse
          loaded={{ state: "loading" }}
          mode="chart"
          win={null}
          mirror={false}
          openId={null}
          onOpen={() => {}}
          onRetry={async () => true}
          onSessionEnded={() => {}}
        />,
      );
      const status = screen.getByRole("status");
      expect(status.textContent).toBe("");
      expect(status.classList.contains("mo-wait")).toBe(false);
      expect(container.querySelector(".mo-wait")).toBeNull();

      act(() => {
        vi.advanceTimersByTime(239);
      });
      expect(status.textContent).toBe("");

      act(() => {
        vi.advanceTimersByTime(1);
      });
      // Same DOM node populated in place with mo-appear (no second 240 ms .mo-wait delay).
      expect(screen.getByRole("status")).toBe(status);
      expect(status.textContent).toBe("Opening what you worked with…");
      expect(status.querySelector(".mo-appear")).toBeTruthy();
      expect(container.querySelector(".mo-wait")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the user on Timeline and moves focus when activating skip links on wide and phone viewports", async () => {
    const user = userEvent.setup();
    history.replaceState(null, "", "/#/timeline");
    fakeServer(baseRoutes());
    const { unmount } = render(<Timeline at={null} onSessionEnded={() => {}} />);

    await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const skipWide = screen.getByRole("link", { name: "Skip what you worked with" });
    await user.click(skipWide);
    expect(location.hash).toBe("#/timeline");
    expect(document.activeElement).toBe(document.getElementById("tl-came-up"));
    unmount();

    setPhone();
    history.replaceState(null, "", "/#/timeline");
    fakeServer(baseRoutes());
    render(<Timeline at={null} onSessionEnded={() => {}} />);
    const worked = await screen.findByRole("heading", { level: 2, name: "Where you worked" });
    const withHeading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    // On phone, jobs stand first before What you worked with, so no phone skip link is needed (rt-80).
    expect(worked.compareDocumentPosition(withHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Skip to your jobs/i })).toBeNull();
  });

  it("closes an orphaned SourcePanel and returns focus to All when collapsing #yu-rest", async () => {
    const user = userEvent.setup();
    const rows: SpanRow[] = Array.from({ length: 15 }, (_, i) =>
      makeRow(-3000 - i, `Tool ${String(i + 1).padStart(2, "0")}`, [
        makeSpan({
          from: `2009-${String((i % 12) + 1).padStart(2, "0")}`,
          to: i < 12 ? "2016-02" : "2010-04",
          work: 201,
          via: "sosia:fact/201",
          viaName: "Systems developer",
          paper: `sosia:document/1#line=4`,
          suggestion: 4000 + i,
        }),
      ]),
    );
    fakeServer(baseRoutes({ rows, held: 0, undrawn: 0, trays: EMPTY_TRAYS }));
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    const allBtn = within(group).getByRole("button", { name: "All 15 technologies" });

    // Open All, open a bar inside #yu-rest, then collapse via All button.
    await user.click(allBtn);
    const rest = document.getElementById("yu-rest")!;
    const restBar = rest.querySelector<HTMLButtonElement>("button.it.use")!;
    await user.click(restBar);
    expect(await screen.findByRole("complementary", { name: "Source" })).toBeTruthy();

    await user.click(allBtn);
    expect(screen.queryByRole("complementary", { name: "Source" })).toBeNull();
    expect(document.activeElement).toBe(allBtn);

    // Re-open All, open a bar inside #yu-rest, then collapse via Close the list.
    await user.click(allBtn);
    const restBar2 = document.getElementById("yu-rest")!.querySelector<HTMLButtonElement>("button.it.use")!;
    await user.click(restBar2);
    expect(await screen.findByRole("complementary", { name: "Source" })).toBeTruthy();

    await user.click(within(group).getByRole("button", { name: "Close the list" }));
    expect(screen.queryByRole("complementary", { name: "Source" })).toBeNull();
    expect(document.activeElement).toBe(allBtn);

    // Opening a bar in the first 12 and collapsing #yu-rest keeps SourcePanel open.
    await user.click(allBtn);
    const firstBar = group.querySelector<HTMLButtonElement>(".yu-rows button.it.use")!;
    await user.click(firstBar);
    expect(await screen.findByRole("complementary", { name: "Source" })).toBeTruthy();
    await user.click(allBtn);
    expect(screen.queryByRole("complementary", { name: "Source" })).toBeTruthy();
  });

  it("marks the background inert when SourcePanel opens as a phone dialog and restores on Escape", async () => {
    const user = userEvent.setup();
    setPhone();
    fakeServer(baseRoutes(WAITING_ONLY));
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    const bar = group.querySelector<HTMLButtonElement>("button.role")!;
    const timeline = document.querySelector<HTMLElement>(".timeline")!;

    await user.click(bar);
    const dialog = await screen.findByRole("dialog", { name: "Source" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(timeline.inert).toBe(true);
    expect(timeline.hasAttribute("inert")).toBe(true);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Source" })).toBeNull();
    expect(timeline.inert).toBe(false);
    expect(timeline.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(bar);
  });

  it("does not mislabel confirmed job filled bars as Dates of a project in the bars key", async () => {
    const rows: SpanRow[] = [
      makeRow(101, "Ledgerline", [
        makeSpan({ from: "2009-04", to: "2012-08", work: 201, via: "sosia:fact/201", viaName: "Systems developer", state: "yes", draw: "filled" }),
      ]),
    ];
    fakeServer(baseRoutes({ rows, held: 0, undrawn: 0, trays: EMPTY_TRAYS }));
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "What you worked with" });
    const group = heading.closest("section")!;
    const barsKey = within(group).getByRole("list", { name: "What the bars mean" });
    expect(barsKey.textContent).toContain("Years of a job you said yes to");
    expect(barsKey.textContent).not.toContain("Dates of a project");
  });

  describe("a technology on file opens its page under its own row (rt-81)", () => {
    afterEach(() => history.replaceState(null, "", "/"));
    const pageIn = (row: Element | null) => row?.querySelector("#tl-opened-page") ?? null;

    it("from a bar and from its name, closes on a second press, and gives the focus back", async () => {
      const user = userEvent.setup();
      fakeServer(baseRoutes(CAREER_SPANS, { "/api/opened/101": { body: openedSkill(101, "Ledgerline") } }));
      render(<Timeline at={null} onSessionEnded={() => {}} />);
      const name = (await screen.findByRole("heading", { level: 3, name: "Ledgerline" })).querySelector("button")!;
      const row = name.closest("li")!;
      const bar = row.querySelectorAll<HTMLButtonElement>("button.it.use")[1]!;
      await user.click(bar);
      const title = await screen.findByRole("heading", { name: "Ledgerline", level: 4 });
      expect(pageIn(row)).toBeTruthy();
      expect(screen.queryByRole("complementary", { name: "Source" })).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(title));
      expect(await screen.findByText(/Used in 1 job, Apr 2009 to Aug 2012/)).toBeTruthy();
      expect(location.hash).toBe("#/timeline?open=sosia%3Afact%2F101");
      // Name and bars all say that it is open, and each closes it.
      expect([...row.querySelectorAll("[data-explain]")].map((one) => one.getAttribute("aria-expanded"))).toEqual(["true", "true", "true"]);
      await user.click(bar);
      expect(pageIn(row)).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(bar));
      expect(location.hash).toBe("#/timeline");

      await user.click(name);
      await screen.findByText(/Used in 1 job/);
      await user.keyboard("{Escape}");
      expect(pageIn(row)).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(name));
    });

    it("by its address, also in the closed list, and closing that list closes the page", async () => {
      const user = userEvent.setup();
      const rows: SpanRow[] = Array.from({ length: 15 }, (_, i) =>
        makeRow(3000 + i, `Tool ${String(i + 1).padStart(2, "0")}`, [makeSpan({ from: `2009-${String((i % 12) + 1).padStart(2, "0")}`, to: i < 12 ? "2016-02" : "2010-04", work: 201, via: "sosia:fact/201", viaName: "Systems developer" })]),
      );
      fakeServer(baseRoutes({ rows, held: 0, undrawn: 0, trays: EMPTY_TRAYS }, { "/api/opened/3014": { body: openedSkill(3014, "Tool 15") } }));
      history.replaceState(null, "", "/#/timeline?open=sosia:fact/3014");
      render(<Timeline at={null} open="sosia:fact/3014" onSessionEnded={() => {}} />);
      const title = await screen.findByRole("heading", { name: "Tool 15", level: 4 });
      const all = screen.getByRole("button", { name: "All 15 technologies" });
      expect(all.getAttribute("aria-expanded")).toBe("true");
      expect(title.closest("#yu-rest [data-row-key]")!.getAttribute("data-row-key")).toBe("skill:3014");
      await user.click(all);
      expect(document.getElementById("tl-opened-page")).toBeNull();
      expect(all.getAttribute("aria-expanded")).toBe("false");
      await waitFor(() => expect(document.activeElement).toBe(all));
    });

    it("on a phone too, under its item in the list", async () => {
      const user = userEvent.setup();
      setPhone();
      fakeServer(baseRoutes(CAREER_SPANS, { "/api/opened/101": { body: openedSkill(101, "Ledgerline") } }));
      render(<Timeline at={null} onSessionEnded={() => {}} />);
      const item = (await screen.findByRole("heading", { level: 3, name: "Ledgerline" })).closest("li")!;
      await user.click(item.querySelector<HTMLButtonElement>("button.role")!);
      await screen.findByRole("heading", { name: "Ledgerline", level: 4 });
      expect(pageIn(item)).toBeTruthy();
    });
  });
});
