// Timeline trays (rt-05): Work without dates, Projects known only from a repository, Moments without a date,
// and Not tied to any work. Every person, firm, project and paper here is made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SpansAnswer, TrayRow, TraysAnswer } from "../api/spans.ts";
import { sureSpoken } from "../parts/states.ts";
import { Trays } from "../parts/Trays.tsx";
import { Timeline } from "../screens/Timeline.tsx";
import { fakeServer, fact, openedFact, STATUS, type Routes } from "./fake-server.ts";

beforeEach(() => {
  sessionStorage.setItem("sosia-key", "test-key");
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

const EMPTY_TRAYS: TraysAnswer = { undated: [], untied: [], projectsFromRepositories: [] };

const makeSpans = (trays: Partial<TraysAnswer> = {}, over: Partial<SpansAnswer> = {}): SpansAnswer => ({
  rows: [],
  held: 0,
  undrawn: 0,
  trays: { ...EMPTY_TRAYS, ...trays },
  ...over,
});

const BASE_ROLES = [
  fact(201, "Deck engineer", { kind: "role", validFrom: "2015-01", validTo: "2018-06", employers: ["Gullwing Ferries"] }),
  fact(202, "Systems developer", { kind: "role", validFrom: null, validTo: null, employers: ["Gullwing Ferries", "Moorhen Press"] }),
];

const BASE_PROJECTS = [
  fact(301, "Tide table", { kind: "project", validFrom: "2021-03", validTo: "2022-11" }),
  fact(302, "Ferry timetable", { kind: "project", validFrom: "2016-01", validTo: "2017-05" }),
];

function routesFor(spans: SpansAnswer | (() => { status?: number; body: unknown }), extra: Routes = {}): Routes {
  return {
    "/api/status": { body: { twin: STATUS } },
    "/api/themes": { body: [] },
    "/api/facts": (url) => {
      const kind = url.searchParams.get("kind");
      return { body: { items: kind === "role" ? BASE_ROLES : kind === "project" ? BASE_PROJECTS : [], next: null } };
    },
    "/api/spans": typeof spans === "function" ? spans : { body: spans },
    "/api/added": { body: { items: [], next: null } },
    "/api/opened/202": { body: openedFact(202, "Systems developer", { kind: "role" }) },
    "/api/open": (url) => {
      const link = url.searchParams.get("link") ?? "";
      return {
        body: {
          link,
          held: null,
          origin: null,
          evidence: { source: "notes.txt", source_kind: "document", passage: `Source words for ${link}` },
        },
      };
    },
    ...extra,
  };
}

describe("Trays (rt-05)", () => {
  it("renders nothing and leaves no heading when every tray is empty", async () => {
    fakeServer(routesFor(makeSpans()));
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    await screen.findByRole("group", { name: /what you did, and how often/i });
    expect(screen.queryByRole("heading", { name: "Without a date or a job" })).toBeNull();
    // Old wall-of-names sentence and Release (b) undrawn line are gone.
    expect(screen.queryByText(/of what you did has no date/i)).toBeNull();
    expect(screen.queryByText(/pieces have no date/i)).toBeNull();
    expect(screen.queryByText(/belong to a job whose years are not on file/i)).toBeNull();
  });

  it("omits empty trays, hides repository-only projects from the chart, and shows two-employer, undrawn-tie, and certificate notes", async () => {
    const user = userEvent.setup();
    const server = fakeServer(
      routesFor(
        makeSpans(
          {
            undated: [
              {
                link: "sosia:fact/202",
                kind: "role",
                name: "Systems developer",
                who: "Gullwing Ferries and Moorhen Press",
                why: "it belongs to two employers, so its dates may come from two jobs",
              },
              {
                link: "sosia:document/1#line=4",
                kind: "tie",
                name: "Ledgerline",
                why: "used at Gullwing Ferries, years not on file",
                waiting: true,
              },
            ],
            projectsFromRepositories: [
              {
                link: "sosia:fact/301",
                kind: "project",
                name: "Tide table",
                dates: "2021–2022",
                why: "known only from a repository",
              },
            ],
            untied: [
              {
                link: "sosia:fact/401",
                kind: "certification",
                name: "Harbour safety",
                why: "no source ties it to any work; also in the years",
                alsoInYears: true,
              },
              {
                link: "sosia:fact/402",
                kind: "skill",
                name: "Brazing",
                why: "no source ties it to any work",
              },
            ],
          },
          { undrawn: 1 },
        ),
      ),
    );
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const chart = await screen.findByRole("group", { name: /what you did, and how often/i });
    // Repository-only project is NOT drawn in the chart, while normal project is.
    expect(within(chart).queryByText("Tide table")).toBeNull();
    expect(within(chart).getByText("Ferry timetable")).toBeTruthy();

    // Release (b) undrawn line is gone.
    expect(screen.queryByText(/belong to a job whose years are not on file/i)).toBeNull();
    expect(screen.queryByText(/of what you did has no date/i)).toBeNull();

    const section = screen.getByRole("heading", { level: 2, name: "Without a date or a job" }).closest("section")!;
    // Empty "Moments without a date" tray is omitted.
    expect(within(section).queryByRole("button", { name: /Moments without a date/ })).toBeNull();

    // All three non-empty trays start closed.
    const workBtn = within(section).getByRole("button", { name: /Work without dates\s*2/ });
    const repoBtn = within(section).getByRole("button", { name: /Projects known only from a repository\s*1/ });
    const untiedBtn = within(section).getByRole("button", { name: /Not tied to any work\s*2/ });
    expect(workBtn.getAttribute("aria-expanded")).toBe("false");
    expect(repoBtn.getAttribute("aria-expanded")).toBe("false");
    expect(untiedBtn.getAttribute("aria-expanded")).toBe("false");

    // Open Work without dates with Enter, check contents, open source panel, close panel, Escape closes tray & returns focus.
    workBtn.focus();
    await user.keyboard("{Enter}");
    expect(workBtn.getAttribute("aria-expanded")).toBe("true");
    // Pressing Escape directly while focus is still on the open tray toggle button closes it cleanly.
    await user.keyboard("{Escape}");
    expect(workBtn.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(workBtn);

    // Re-open with Enter to inspect contents and SourcePanel Escape precedence.
    await user.keyboard("{Enter}");
    expect(workBtn.getAttribute("aria-expanded")).toBe("true");
    const workBody = document.getElementById("tray-work")!;
    expect(workBody.textContent).toContain("Systems developer");
    expect(workBody.textContent).toContain("it belongs to two employers, so its dates may come from two jobs");
    expect(workBody.textContent).toContain("Ledgerline");
    expect(workBody.textContent).toContain("used at Gullwing Ferries, years not on file");
    // Waiting mark in tray rows exposes its accessible label to screen readers.
    const waitingMark = within(workBody).getByRole("img", { name: sureSpoken("waiting") });
    expect(waitingMark).toBeTruthy();

    const openSys = within(workBody).getByRole("button", { name: "Open Systems developer" });
    await user.click(openSys);
    // A fact opens its one drawn page (finding 2).
    const panel = await screen.findByRole("complementary", { name: "Opened" });
    expect(await within(panel).findByRole("heading", { level: 2, name: "Systems developer" })).toBeTruthy();
    expect(server.calls.some((c) => c.url.pathname === "/api/opened/202")).toBe(true);

    // Even if focus moves back onto a button inside the tray while SourcePanel is open,
    // Escape closes ONLY SourcePanel first (not the tray underneath), returning focus to the opener.
    workBtn.focus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Opened" })).toBeNull();
    expect(workBtn.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(openSys);

    // Next Escape closes the tray and returns focus to its toggle button.
    await user.keyboard("{Escape}");
    expect(workBtn.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(workBtn);

    // Open repo tray and untied tray independently (opening one does not close the other).
    await user.click(repoBtn);
    await user.click(untiedBtn);
    expect(repoBtn.getAttribute("aria-expanded")).toBe("true");
    expect(untiedBtn.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("tray-repos")!.textContent).toContain("Tide table");
    expect(document.getElementById("tray-untied")!.textContent).toContain("Harbour safety");
    expect(document.getElementById("tray-untied")!.textContent).toContain("also in the years");
    expect(document.getElementById("tray-untied")!.textContent).toContain("1 of them is also on your timeline.");
  });

  it("shows 10 rows with Show all for 11 pieces, and moves focus to the 11th on Show all", async () => {
    const user = userEvent.setup();
    const eleven: TrayRow[] = Array.from({ length: 11 }, (_, i) => ({
      link: `sosia:fact/${500 + i}`,
      kind: "skill",
      name: `Craft ${String(i + 1).padStart(2, "0")}`,
      why: "no source ties it to any work",
    }));

    fakeServer(routesFor(makeSpans({ untied: eleven })));
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const btn = await screen.findByRole("button", { name: /Not tied to any work\s*11/ });
    await user.click(btn);
    const body = document.getElementById("tray-untied")!;
    expect(within(body).getAllByRole("listitem")).toHaveLength(10);
    expect(within(body).queryByLabelText(/Search in/)).toBeNull();

    const showAll = within(body).getByRole("button", { name: "Show all 11" });
    await user.click(showAll);
    expect(within(body).getAllByRole("listitem")).toHaveLength(11);
    const eleventhBtn = within(body).getByRole("button", { name: "Open Craft 11" });
    expect(document.activeElement).toBe(eleventhBtn);
    expect(within(body).queryByRole("button", { name: /Show all/ })).toBeNull();
  });

  it("adds a search field from 20 pieces on, keeps header count unchanged, announces matches, and Escape clears query before closing", async () => {
    const user = userEvent.setup();
    const twenty: TrayRow[] = Array.from({ length: 20 }, (_, i) => ({
      link: `sosia:fact/${600 + i}`,
      kind: "skill",
      name: i === 17 ? "Copper brazing" : `Trade ${String(i + 1).padStart(2, "0")}`,
      why: "no source ties it to any work",
    }));

    fakeServer(routesFor(makeSpans({ untied: twenty })));
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const btn = await screen.findByRole("button", { name: /Not tied to any work\s*20/ });
    await user.click(btn);
    const body = document.getElementById("tray-untied")!;
    const search = within(body).getByRole("searchbox", { name: /Search in “Not tied to any work”/ });

    // Finds the 18th item (beyond the first 10) while keeping badge at 20.
    await user.type(search, "Copper");
    expect(within(body).getAllByRole("listitem")).toHaveLength(1);
    expect(within(body).getByText("Copper brazing")).toBeTruthy();
    expect(within(body).getByRole("status").textContent).toBe("1 of 20");
    expect(btn.querySelector(".n")!.textContent).toBe("20");

    // No match gives the calm empty-search sentence.
    await user.clear(search);
    await user.type(search, "Unobtanium");
    expect(within(body).getByRole("status").textContent).toBe("Nothing here by that name. That does not mean you never used it.");

    // First Escape clears the search without closing the tray.
    await user.keyboard("{Escape}");
    expect((search as HTMLInputElement).value).toBe("");
    expect(btn.getAttribute("aria-expanded")).toBe("true");

    // Second Escape on empty search closes the tray and returns focus to toggle button.
    await user.keyboard("{Escape}");
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(btn);
  });

  it("opens trays on a copy of GigRadar and says what has not come over from GigRadar yet", async () => {
    const user = userEvent.setup();
    fakeServer(
      routesFor(
        makeSpans({
          untied: [{ link: "sosia:fact/402", kind: "skill", name: "Brazing", why: "no source ties it to any work" }],
        }),
        { "/api/status": { body: { twin: { ...STATUS, mode: "mirror" } } } },
      ),
    );
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "Without a date or a job" });
    const section = heading.closest("section")!;
    expect(section.textContent).toMatch(/GigRadar.*not come over|not in your twin yet/i);

    const btn = within(section).getByRole("button", { name: /Not tied to any work\s*1/ });
    await user.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("tray-untied")!.textContent).toContain("Brazing");
  });

  it("shows what happened, that nothing was changed, and Try again when /api/spans fails, and recovers on retry", async () => {
    const user = userEvent.setup();
    let fail = true;
    const readySpans = makeSpans({
      untied: [{ link: "sosia:fact/402", kind: "skill", name: "Brazing", why: "no source ties it to any work" }],
    });

    fakeServer(
      routesFor(() => (fail ? { status: 500, body: { code: "failed", message: "boom" } } : { status: 200, body: readySpans })),
    );
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "Without a date or a job" });
    const section = heading.closest("section")!;
    const alert = within(section).getByRole("alert");
    expect(alert.textContent).toContain("Nothing was changed.");
    const retry = within(section).getByRole("button", { name: "Try again" });

    fail = false;
    await user.click(retry);
    expect(await within(section).findByRole("button", { name: /Not tied to any work\s*1/ })).toBeTruthy();
  });

  it("sets aria-expanded only on the opened row when sibling rows share a source link", async () => {
    const user = userEvent.setup();
    fakeServer(
      routesFor(
        makeSpans({
          undated: [
            {
              link: "sosia:document/1#line=4",
              kind: "tie",
              name: "Ledgerline",
              why: "used at Gullwing Ferries, years not on file",
            },
            {
              link: "sosia:document/1#line=4",
              kind: "tie",
              name: "Brazing",
              why: "used at Gullwing Ferries, years not on file",
            },
          ],
        }),
      ),
    );
    render(<Timeline at={null} onSessionEnded={() => {}} />);

    const workBtn = await screen.findByRole("button", { name: /Work without dates\s*2/ });
    await user.click(workBtn);
    const workBody = document.getElementById("tray-work")!;
    const openLedger = within(workBody).getByRole("button", { name: "Open Ledgerline" });
    const openBrazing = within(workBody).getByRole("button", { name: "Open Brazing" });

    expect(openLedger.getAttribute("aria-expanded")).toBe("false");
    expect(openBrazing.getAttribute("aria-expanded")).toBe("false");

    await user.click(openLedger);
    await screen.findByRole("complementary", { name: "Source" });
    expect(openLedger.getAttribute("aria-expanded")).toBe("true");
    expect(openBrazing.getAttribute("aria-expanded")).toBe("false");

    await user.keyboard("{Escape}");
    expect(openLedger.getAttribute("aria-expanded")).toBe("false");
    expect(openBrazing.getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps the search field visible mid-search if a live refresh drops the tray count below 20", async () => {
    const user = userEvent.setup();
    const makeRows = (n: number): TrayRow[] =>
      Array.from({ length: n }, (_, i) => ({
        link: `sosia:fact/${700 + i}`,
        kind: "skill",
        name: i === 0 ? "Copper brazing" : `Trade ${String(i + 1).padStart(2, "0")}`,
        why: "no source ties it to any work",
      }));

    const { rerender } = render(
      <Trays
        loaded={{ state: "ready", data: makeSpans({ untied: makeRows(20) }), hasPaper: true }}
        mirror={false}
        openLink={null}
        onOpen={() => {}}
        onRetry={async () => true}
      />,
    );

    const btn = screen.getByRole("button", { name: /Not tied to any work\s*20/ });
    await user.click(btn);
    const search = screen.getByRole("searchbox", { name: /Search in “Not tied to any work”/ });
    await user.type(search, "Copper");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);

    // Live refresh reduces count from 20 to 19 while a query is active: search field remains visible so the user can clear it.
    rerender(
      <Trays
        loaded={{ state: "ready", data: makeSpans({ untied: makeRows(19) }), hasPaper: true }}
        mirror={false}
        openLink={null}
        onOpen={() => {}}
        onRetry={async () => true}
      />,
    );
    const searchAfter = screen.getByRole("searchbox", { name: /Search in “Not tied to any work”/ });
    expect((searchAfter as HTMLInputElement).value).toBe("Copper");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);

    // Clearing the query when count < 20 restores the full list and hides the search field.
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("searchbox", { name: /Search in “Not tied to any work”/ })).toBeNull();
  });
});
