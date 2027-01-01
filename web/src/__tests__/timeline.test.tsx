// The timeline of a life (ap-26): what the owner did as bars, what came up as ribbons. All names are made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MomentLink } from "../parts/MomentLink.tsx";
import { openOnTimelineHref, readRoute, timelineHref } from "../route.ts";
import { Timeline } from "../screens/Timeline.tsx";
import { fakeServer, fact, STATUS, type Routes } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

type M = { source: string; link: string; date: string | null; mentions?: number; found?: string };
const moment = ({ source, link, date, mentions = 1, found = "on the fact" }: M) => ({ source, link, date, mentions, found });

function theme(id: number, name: string, moments: ReturnType<typeof moment>[], kind = "skill") {
  const dated = moments.filter((m) => m.date !== null).sort((a, b) => a.date!.localeCompare(b.date!));
  const years = new Map<string, number>();
  for (const m of dated) years.set(m.date!.slice(0, 4), (years.get(m.date!.slice(0, 4)) ?? 0) + 1);
  const peak = [...years].reduce<{ year: string; moments: number } | null>((best, [year, n]) => (best === null || n > best.moments ? { year, moments: n } : best), null);
  return {
    link: `sosia:fact/${id}`,
    kind,
    factKind: kind,
    name,
    moments: [...dated, ...moments.filter((m) => m.date === null)],
    sources: moments.length,
    first: dated[0]?.date ?? null,
    last: dated.at(-1)?.date ?? null,
    peak,
    undated: moments.length - dated.length,
    level: null,
    proof: 1,
    lastUsed: null,
    confirmed: false,
    answer: "not proven yet",
    strong: false,
  };
}

const rec = (id: number, turn: number, date: string | null) => moment({ source: `sosia:recording/${id}`, link: `sosia:recording/${id}#turn=${turn}`, date });
const doc = (id: number, source: string) => moment({ source, link: `sosia:evidence/${id}`, date: null });

// Nothing at all in 2021 and 2022: a gap the screen must leave empty.
const THEMES = [
  theme(11, "Wheel truing", [rec(1, 0, "2019-04-02T09:00:00Z"), rec(2, 1, "2020-06-10T09:00:00Z"), rec(3, 2, "2023-03-12T10:00:00Z"), rec(4, 0, "2023-03-12T15:00:00Z"), rec(5, 1, "2024-01-20T10:00:00Z"), doc(31, "notes.txt")]),
  theme(12, "Saddle stitching", [rec(3, 2, "2023-03-12T10:00:00Z"), rec(6, 0, "2024-02-02T10:00:00Z"), rec(7, 0, "2024-05-02T10:00:00Z"), doc(32, "profile")]),
  theme(13, "Enamel badges", [rec(8, 0, "2019-08-08T10:00:00Z"), rec(9, 0, "2020-01-01T10:00:00Z"), doc(31, "notes.txt")]),
  theme(14, "Fork raking", [rec(10, 0, "2024-07-07T10:00:00Z"), rec(11, 0, "2024-07-08T10:00:00Z")]),
  theme(15, "Lug carving", [rec(12, 0, "2023-09-09T10:00:00Z")]),
  theme(16, "Spoke lacing", [doc(33, "profile")]),
  theme(17, "Tube mitring", [rec(13, 0, "2020-02-02T10:00:00Z")]),
  theme(18, "Shop hand", [rec(1, 0, "2019-04-02T09:00:00Z"), rec(2, 1, "2020-06-10T09:00:00Z")], "role"),
];

const ROLES = [
  fact(18, "Shop hand", { kind: "role", validFrom: "2019-02", validTo: "2020-11" }),
  fact(19, "Frame builder", { kind: "role", validFrom: "2023-01", validTo: null }),
  fact(20, "Sailmaker", { kind: "role", validFrom: null, validTo: null }),
];
const PROJECTS = [fact(21, "Jig planner", { kind: "project", validFrom: "2023-06", validTo: "2024-03" })];
const STUDY = [fact(22, "Night school, metalwork", { kind: "education", validFrom: "2017-09", validTo: "2018-06" })];

const WORDS = "We trued the front wheel twice before it ran straight.";
const DEFAULT_TRAYS = {
  undated: [
    { link: "sosia:fact/20", kind: "role", name: "Sailmaker", why: "no date in any source" },
    { link: "sosia:evidence/31", kind: "moment", name: "notes.txt", why: "Wheel truing, Enamel badges — no date in any source" },
    { link: "sosia:evidence/32", kind: "moment", name: "profile", why: "Saddle stitching — no date in any source" },
    { link: "sosia:evidence/33", kind: "moment", name: "profile", why: "Spoke lacing — no date in any source" },
  ],
  untied: [],
  projectsFromRepositories: [],
};
function opens(extra: Routes = {}): Routes {
  return {
    "/api/status": { body: { twin: STATUS } },
    "/api/themes": { body: THEMES },
    "/api/spans": { body: { rows: [], held: 0, undrawn: 0, trays: DEFAULT_TRAYS } },
    "/api/added": { body: { items: [], next: null } },
    "/api/facts": (url) => {
      const kind = url.searchParams.get("kind");
      return { body: { items: kind === "role" ? ROLES : kind === "project" ? PROJECTS : kind === "education" ? STUDY : [], next: null } };
    },
    "/api/open": (url) => {
      const link = url.searchParams.get("link")!;
      if (link.startsWith("sosia:recording/")) {
        return {
          body: {
            link,
            title: "Studio call",
            date: "2023-03-12T10:00:00Z",
            url: null,
            held: null,
            turns: [
              { at: "0:10", speaker: "Pim Arden", owner: true, here: false, text: "Morning." },
              { at: "0:42", speaker: "Pim Arden", owner: true, here: true, text: WORDS },
            ],
          },
        };
      }
      return { body: { link, held: null, origin: null, evidence: { source: "notes.txt", source_kind: "document", passage: "Trues wheels for the club." } } };
    },
    ...extra,
  };
}

const show = (extra: Routes = {}) => {
  const server = fakeServer(opens(extra));
  render(<Timeline at={null} onSessionEnded={() => {}} />);
  return server;
};
const chart = async () => screen.findByRole("group", { name: /what you did, and how often/i });

describe("the address", () => {
  it("names the timeline, a moment to pick, and an opened piece on it", () => {
    expect(readRoute("#/timeline")).toEqual({ screen: "timeline", at: null, open: null });
    expect(readRoute("#/timeline?at=sosia%3Aevidence%2F4")).toEqual({ screen: "timeline", at: "sosia:evidence/4", open: null });
    expect(readRoute("#/timeline?open=sosia%3Afact%2F7")).toEqual({ screen: "timeline", at: null, open: "sosia:fact/7" });
    expect(readRoute("#/timeline?at=sosia%3Aevidence%2F4&open=sosia%3Afact%2F7")).toEqual({ screen: "timeline", at: "sosia:evidence/4", open: "sosia:fact/7" });
    expect(timelineHref("sosia:recording/2#turn=1")).toBe("#/timeline?at=sosia%3Arecording%2F2%23turn%3D1");
    expect(openOnTimelineHref("sosia:fact/7")).toBe("#/timeline?open=sosia%3Afact%2F7");
  });

  it("gives a claim a link to its moment on the timeline", () => {
    render(
      <p>
        <MomentLink link="sosia:recording/3#turn=2">I trued wheels for years</MomentLink>
      </p>,
    );
    const link = screen.getByRole("link", { name: /I trued wheels for years/ });
    expect(link.getAttribute("href")).toBe(timelineHref("sosia:recording/3#turn=2"));
  });
});

describe("the timeline", () => {
  it("shows the roles, projects and study as bars and the five most frequent themes by year", async () => {
    show();
    const drawn = await chart();
    expect(screen.getByRole("heading", { level: 1, name: "Your life, and what keeps coming back" })).toBeTruthy();
    for (const name of ["Shop hand", "Frame builder", "Jig planner", "Night school, metalwork"]) expect(within(drawn).getByText(name)).toBeTruthy();
    const ribbons = within(drawn)
      .getAllByRole("button", { name: /moments? shown$/ })
      .map((b) => b.getAttribute("aria-label"));
    expect(ribbons).toEqual(["Wheel truing, 5 moments shown", "Saddle stitching, 3 moments shown", "Enamel badges, 2 moments shown", "Fork raking, 2 moments shown", "Lug carving, 1 moment shown"]);
    // A role is a bar, never a ribbon; the sixth theme waits to be added.
    expect(ribbons.join(" ")).not.toMatch(/Shop hand|Tube mitring/);
    for (const year of ["2017", "2019", "2024"]) expect(within(drawn).getByText(year)).toBeTruthy();
  });

  it("says Title, Employer in the chart and in the table, and never the employer twice (rt-03)", async () => {
    show({
      "/api/facts": (url) => ({
        body: {
          items:
            url.searchParams.get("kind") === "role"
              ? [
                  fact(51, "Net mender", { kind: "role", validFrom: "2019-03", validTo: "2021-06", employers: ["Tidewater Rope"] }),
                  fact(52, "Printer at Pine Street Press", { kind: "role", validFrom: "2022", validTo: "2023", employers: ["Pine Street Press"] }),
                ]
              : url.searchParams.get("kind") === "project"
                ? [fact(53, "Jig planner", { kind: "project", validFrom: "2022", validTo: "2023", employers: ["Pine Street Press"] })]
                : [],
          next: null,
        },
      }),
    });
    const drawn = await chart();
    expect(within(drawn).getByText("Net mender, Tidewater Rope")).toBeTruthy();
    expect(within(drawn).getByText("Net mender, Tidewater Rope, from March 2019 to June 2021")).toBeTruthy();
    const table = screen.getByRole("table", { name: /the same years and themes/i });
    expect(within(within(table).getByRole("row", { name: /^2020/ })).getAllByRole("cell")[0]!.textContent).toBe("Net mender, Tidewater Rope");
    expect(within(within(table).getByRole("row", { name: /^2022/ })).getAllByRole("cell")[0]!.textContent).toBe("Printer at Pine Street Press; Jig planner");
  });

  it("says still going only when the source does, and otherwise that the end is not on file (rt-02)", async () => {
    show({
      "/api/facts": (url) => ({
        body: { items: url.searchParams.get("kind") === "role" ? [fact(54, "Net mender", { kind: "role", validFrom: "2019-03", end: "ongoing" }), fact(55, "Lock keeper", { kind: "role", validFrom: "2020" })] : [], next: null },
      }),
    });
    const drawn = await chart();
    expect(within(drawn).getByText("Net mender, from March 2019, still going").closest(".tl-open")).toBeNull();
    expect(within(drawn).getByText("Lock keeper, from 2020; the end is not on file").closest(".tl-open")).toBeTruthy();
  });

  it("draws no bar for a role without a date, and puts it in Work without dates instead of a sentence", async () => {
    const user = userEvent.setup();
    show();
    const drawn = await chart();
    expect(within(drawn).queryByText("Sailmaker")).toBeNull();
    expect(screen.queryByText(/of what you did has no date/i)).toBeNull();
    const trayBtn = screen.getByRole("button", { name: /Work without dates\s*1/ });
    await user.click(trayBtn);
    expect(document.getElementById("tray-work")!.textContent).toContain("Sailmaker");
  });

  it("leaves a gap in the years empty and never calls it a gap in employment", async () => {
    show();
    await chart();
    const table = screen.getByRole("table", { name: /the same years and themes/i });
    const row = within(table).getByRole("row", { name: /^2022/ });
    expect(within(row).getAllByRole("cell").map((c) => c.textContent)).toEqual(["", "0", "0", "0", "0", "0"]);
    expect(document.body.textContent).not.toMatch(/gap|unemploy|out of work|between jobs|no job/i);
  });

  it("picks a moment by keyboard: its words, and its source in one more step", async () => {
    const user = userEvent.setup();
    const server = show();
    const drawn = await chart();
    const dot = within(drawn).getAllByRole("button", { name: /^Wheel truing: 12 March 2023/ })[0]!;
    dot.focus();
    await user.keyboard("{Enter}");
    const words = await screen.findByRole("region", { name: "The moment" });
    expect(within(words).getByRole("heading", { name: /12 March 2023, Studio call/ })).toBeTruthy();
    expect(await within(words).findByText(WORDS)).toBeTruthy();
    expect(within(words).getByText(/with 1 more moment that day/)).toBeTruthy();
    expect(dot.getAttribute("aria-pressed")).toBe("true");
    await user.click(within(words).getByRole("button", { name: "Open its source" }));
    const panel = await screen.findByRole("complementary", { name: "Source" });
    expect(await within(panel).findByText(WORDS)).toBeTruthy();
    expect(server.calls.some((c) => c.url.pathname === "/api/open" && c.url.searchParams.get("link") === "sosia:recording/3#turn=2")).toBe(true);
  });

  it("places a moment on the day written on file, whatever its zone or the reader's clock", async () => {
    // 20:00 on 31 December at -08:00 is already 2025 in UTC; a time without a zone has no UTC day at all.
    show({ "/api/themes": { body: [theme(41, "Rim taping", [rec(41, 0, "2024-12-31T20:00:00-08:00"), rec(42, 0, "2025-03-12T22:30:00"), rec(43, 0, "2025-03-12T08:00:00+09:00")])] } });
    const drawn = await chart();
    const labels = within(drawn)
      .getAllByRole("button", { name: /^Rim taping: / })
      .map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual(["Rim taping: 31 December 2024, a recording", "Rim taping: 12 March 2025, a recording", "Rim taping: 12 March 2025, a recording"]);
    const table = screen.getByRole("table", { name: /the same years and themes/i });
    expect(within(within(table).getByRole("row", { name: /^2024/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Frame builder; Jig planner", "1"]);
    expect(within(within(table).getByRole("row", { name: /^2025/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Frame builder", "2"]);
  });

  it("picks a moment by mouse", async () => {
    const user = userEvent.setup();
    show();
    const drawn = await chart();
    await user.click(within(drawn).getByRole("button", { name: /^Fork raking: 7 July 2024/ }));
    const words = await screen.findByRole("region", { name: "The moment" });
    expect(await within(words).findByText(WORDS)).toBeTruthy();
  });

  it("picks a theme: when it began, came up most often and last", async () => {
    const user = userEvent.setup();
    show();
    const drawn = await chart();
    const ribbon = within(drawn).getByRole("button", { name: "Wheel truing, 5 moments shown" });
    await user.click(ribbon);
    expect(ribbon.getAttribute("aria-pressed")).toBe("true");
    const about = screen.getByRole("region", { name: "The theme" });
    expect(within(about).getByRole("heading", { name: "Wheel truing" })).toBeTruthy();
    expect(within(about).getByText(/First came up in 2019, most often in 2023, last in 2024\./)).toBeTruthy();
    expect(within(about).getByText(/6 moments, 1 without a date/)).toBeTruthy();
  });

  it("counts the undated moments in the Moments without a date tray and lists them", async () => {
    const user = userEvent.setup();
    show();
    await chart();
    // notes.txt is one piece for two themes; profile is one piece each for two themes, so three in all.
    const trayBtn = screen.getByRole("button", { name: /Moments without a date\s*3/ });
    await user.click(trayBtn);
    const body = document.getElementById("tray-moments")!;
    expect(within(body).getAllByRole("listitem")).toHaveLength(3);
    expect(within(body).getByText(/notes\.txt/)).toBeTruthy();
  });

  it("gives screen readers the same years and themes as a table", async () => {
    show();
    await chart();
    const table = screen.getByRole("table", { name: /the same years and themes/i });
    const head = within(table).getAllByRole("columnheader").map((h) => h.textContent);
    expect(head).toEqual(["Year", "What you did", "Wheel truing", "Saddle stitching", "Enamel badges", "Fork raking", "Lug carving"]);
    const y2023 = within(table).getByRole("row", { name: /^2023/ });
    expect(within(y2023).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Frame builder; Jig planner", "2", "1", "0", "0", "1"]);
  });

  it("adds a theme from the rest by searching", async () => {
    const user = userEvent.setup();
    show();
    const drawn = await chart();
    await user.type(screen.getByRole("combobox", { name: "Add a theme" }), "Tube");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(within(drawn).getByRole("button", { name: "Tube mitring, 1 moment shown" })).toBeTruthy();
  });

  it("zooms to months and days around the picked moment; only the ribbons are stretched", async () => {
    const user = userEvent.setup();
    show();
    const drawn = await chart();
    await user.click(within(drawn).getAllByRole("button", { name: /^Wheel truing: 12 March 2023/ })[0]!);
    await user.click(screen.getByRole("button", { name: "Months" }));
    expect(screen.getByRole("button", { name: "Months" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(drawn).getByText("Mar")).toBeTruthy();
    expect(screen.getByText("2023", { selector: ".tl-window" })).toBeTruthy();
    expect(within(drawn).getByRole("button", { name: "Wheel truing, 2 moments shown" })).toBeTruthy();
    expect(document.querySelector(".tl-ribbons")!.classList.contains("mo-closer")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Days" }));
    expect(screen.getByText("March 2023", { selector: ".tl-window" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Years" }));
    expect(document.querySelector(".tl-ribbons")!.classList.contains("mo-further")).toBe(true);
  });

  it("opens at the moment a claim links to", async () => {
    fakeServer(opens());
    render(<Timeline at="sosia:recording/13#turn=0" onSessionEnded={() => {}} />);
    const heading = await screen.findByRole("heading", { name: /2 February 2020/ });
    expect(heading.closest("section")?.getAttribute("aria-label")).toBe("The moment");
    // The moment's theme was not in the five; it is added so the moment can be seen.
    expect(within(await chart()).getByRole("button", { name: "Tube mitring, 1 moment shown" })).toBeTruthy();
  });

  it("says when there is no twin, and ends a closed session", async () => {
    fakeServer({ "/api/status": { body: { twin: null } } });
    render(<Timeline at={null} onSessionEnded={() => {}} />);
    expect((await screen.findAllByText(/no twin/i)).length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
    const ended = vi.fn();
    fakeServer({ "/api/status": { status: 401, body: {} } });
    render(<Timeline at={null} onSessionEnded={ended} />);
    await vi.waitFor(() => expect(ended).toHaveBeenCalled());
  });
});

describe("the timeline on a phone", () => {
  // A phone-wide window: 760 px or less matches the phone query, nothing else does.
  const phone = () =>
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width: 760px"), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  const list = async () => screen.findByRole("list", { name: /years, newest first/i });

  it("opens on a list by year, newest first, every bar named with its dates", async () => {
    phone();
    show();
    const years = await list();
    expect(screen.queryByRole("group", { name: /what you did, and how often/i })).toBeNull();
    const headings = within(years)
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    // 2021 and 2022 hold nothing and are left out, not called a gap.
    expect(headings).toEqual(["2024", "2023", "2020", "2019", "2018", "2017"]);
    expect(screen.getByText("2 years of 2017 to 2024 have nothing on file, so they are not listed.")).toBeTruthy();
    const y2023 = within(years).getByRole("heading", { level: 2, name: "2023" }).closest("li")!;
    expect(within(y2023).getByText("Frame builder")).toBeTruthy();
    expect(within(y2023).getByText("from January 2023; the end is not on file")).toBeTruthy();
    expect(within(y2023).getByText("from June 2023 to March 2024")).toBeTruthy();
    expect(within(y2023).getByRole("button", { name: /Wheel truing\s*2 moments/ })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/gap|unemploy|out of work|between jobs|no job/i);
  });

  it("says Title, Employer and still going in the list too, and drops an employer only when the title names it", async () => {
    phone();
    show({
      "/api/facts": (url) => ({
        body: {
          items: url.searchParams.get("kind") === "role" ? [fact(56, "Lead architect", { kind: "role", validFrom: "2024", end: "ongoing", employers: ["Arc"] }), fact(57, "Printer at Pine Street Press", { kind: "role", validFrom: "2024", employers: ["Pine Street Press"] })] : [],
          next: null,
        },
      }),
    });
    const y2024 = within(await list()).getByRole("heading", { level: 2, name: "2024" }).closest("li")!;
    expect(within(y2024).getByText("Lead architect, Arc")).toBeTruthy();
    expect(within(y2024).getByText("from 2024, still going")).toBeTruthy();
    expect(within(y2024).getByText("Printer at Pine Street Press")).toBeTruthy();
  });

  it("a theme opens its moments, and a moment shows its words", async () => {
    const user = userEvent.setup();
    phone();
    show();
    const years = await list();
    const y2023 = within(years).getByRole("heading", { level: 2, name: "2023" }).closest("li")!;
    const truing = within(y2023).getByRole("button", { name: /Wheel truing/ });
    expect(truing.getAttribute("aria-expanded")).toBe("false");
    await user.click(truing);
    expect(truing.getAttribute("aria-expanded")).toBe("true");
    const moment = within(y2023).getAllByRole("button", { name: "12 March 2023, a recording" })[0]!;
    await user.click(moment);
    const words = await screen.findByRole("region", { name: "The moment" });
    expect(await within(words).findByText(WORDS)).toBeTruthy();
    expect(moment.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the chart one press away", async () => {
    const user = userEvent.setup();
    phone();
    show();
    await list();
    await user.click(screen.getByRole("button", { name: "Chart" }));
    expect(await chart()).toBeTruthy();
    expect(screen.queryByRole("list", { name: /newest first/i })).toBeNull();
  });

  it("opens the list at the moment a claim links to", async () => {
    phone();
    fakeServer(opens());
    render(<Timeline at="sosia:recording/13#turn=0" onSessionEnded={() => {}} />);
    const years = await list();
    const y2020 = within(years).getByRole("heading", { level: 2, name: "2020" }).closest("li")!;
    // The moment's theme was not in the five; it is added once the twin is read.
    expect((await within(y2020).findByRole("button", { name: /Tube mitring/ })).getAttribute("aria-expanded")).toBe("true");
    expect(within(y2020).getByRole("button", { name: "2 February 2020, a recording" }).getAttribute("aria-pressed")).toBe("true");
  });
});
