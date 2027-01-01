// The drawn timeline with the opened job (rt-80, PANT-4875): employer rows, opened Page,
// unified Explain, What you worked with, What came up ribbons, and trays. All names are made up.
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Opened } from "../api/opened.ts";
import { MomentLink } from "../parts/MomentLink.tsx";
import { openOnTimelineHref, readRoute, timelineHref } from "../route.ts";
import { Timeline } from "../screens/Timeline.tsx";
import { fakeServer, fact, STATUS, type Routes } from "./fake-server.ts";

const setWide = (wide: boolean) => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width: 1100px") ? wide : query.includes("hover: hover") ? wide : !wide && query.includes("max-width: 760px"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: wide ? 1440 : 390 });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: wide ? 1440 : 390 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
};

beforeEach(() => {
  sessionStorage.setItem("sosia-key", "test-key");
  setWide(true);
});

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

const show = (extra: Routes = {}, props: { at?: string | null; open?: string | null } = {}) => {
  const server = fakeServer(opens(extra));
  render(<Timeline at={props.at ?? null} open={props.open ?? null} onSessionEnded={() => {}} />);
  return server;
};
const chart = async () => screen.findByRole("group", { name: /what you did, and how often/i });

// Made-up career fixture matching Brief E / rt-80 acceptance criteria.
const EMPLOYERS = [
  fact(101, "Corrigan & Vale Print", { kind: "employer", confirmed: true, confirmation: "owner_confirmed", evidence: 2 }),
  fact(102, "Larkspur Maps", { kind: "employer", confirmed: true, confirmation: "owner_confirmed", evidence: 2 }),
  fact(103, "Hollowbrook", { kind: "employer", confirmed: true, confirmation: "owner_confirmed", evidence: 2 }),
];
const CAREER_ROLES = [
  fact(111, "Software developer", { kind: "role", employers: ["Corrigan & Vale Print"], validFrom: "2009-03", validTo: "2012-08", end: "known", confirmed: true, confirmation: "owner_confirmed", evidence: 2 }),
  fact(112, "Software developer", { kind: "role", employers: ["Larkspur Maps"], validFrom: "2012-09", validTo: "2014-05", end: "known", confirmed: true, confirmation: "owner_confirmed", evidence: 2 }),
  fact(113, "Senior software developer", { kind: "role", employers: ["Larkspur Maps"], validFrom: "2014-06", validTo: "2018-02", end: "known", confirmed: true, confirmation: "owner_confirmed", evidence: 2 }),
  fact(114, "Interim operations lead", { kind: "role", employers: ["Larkspur Maps"], validFrom: "2017-02", validTo: "2017-08", end: "known", evidence: 1 }),
  fact(115, "Evening class teacher", { kind: "role", employers: ["Hollowbrook"], validFrom: "2021-01", validTo: null, end: "ongoing", confirmed: true, confirmation: "owner_confirmed", evidence: 2 }),
  fact(116, "Web developer", { kind: "role", employers: ["Freelance"], validFrom: "2016-04", validTo: "2018-02", end: "known", confirmed: true, confirmation: "owner_confirmed", evidence: 1 }),
];
const CAREER_PROJECTS = [
  fact(121, "Print orders", { kind: "project", employers: ["Larkspur Maps"], validFrom: "2016-02", validTo: "2017-08", end: "known", confirmed: true, confirmation: "owner_confirmed", evidence: 2 }),
];

const OPENED_LARKSPUR: Opened = {
  fact: { id: 102, link: "sosia:fact/102", kind: "employer", name: "Larkspur Maps", from: "2012-09", to: "2018-02", state: "yes", takenIn: false },
  groups: [
    {
      kind: "roles",
      lines: [
        { name: "Software developer", link: "sosia:fact/112", state: "yes", takenIn: false, from: "2012-09", to: "2014-05", sources: [1] },
        { name: "Senior software developer", link: "sosia:fact/113", state: "yes", takenIn: false, from: "2014-06", to: "2018-02", sources: [1] },
        { name: "Interim operations lead", link: "sosia:fact/114", state: "waits", takenIn: false, from: "2017-02", to: "2017-08", sources: [2] },
      ],
    },
    {
      kind: "projects",
      lines: [
        { name: "Print orders", link: "sosia:fact/121", state: "yes", takenIn: false, from: "2016-02", to: "2017-08", sources: [1, 2] },
      ],
    },
  ],
  numbered: [
    { n: 1, link: "sosia:document/1#line=4", name: "career-notes.txt", passage: "Larkspur Maps, 2012 to 2018.", also: [] },
    { n: 2, link: "sosia:document/2#line=8", name: "handover.txt", passage: "Led Print orders during 2016-2017.", also: [] },
  ],
  held: 0,
};

const OPENED_PRINT_ORDERS: Opened = {
  fact: { id: 121, link: "sosia:fact/121", kind: "project", name: "Print orders", from: "2016-02", to: "2017-08", state: "yes", takenIn: false },
  groups: [],
  numbered: [
    { n: 1, link: "sosia:document/2#line=8", name: "handover.txt", passage: "Led Print orders during 2016-2017.", also: [] },
  ],
  held: 0,
};

const OPENED_HOLLOWBROOK: Opened = {
  fact: { id: 103, link: "sosia:fact/103", kind: "employer", name: "Hollowbrook", from: "2021-01", to: "going", state: "yes", takenIn: false },
  groups: [
    {
      kind: "roles",
      lines: [
        { name: "Evening class teacher", link: "sosia:fact/115", state: "yes", takenIn: false, from: "2021-01", to: "going", sources: [1] },
      ],
    },
  ],
  numbered: [
    { n: 1, link: "sosia:document/3#line=2", name: "timetable.txt", passage: "Teaches evening metalwork at Hollowbrook.", also: [] },
  ],
  held: 0,
};

function careerRoutes(extra: Routes = {}): Routes {
  return {
    "/api/facts": (url) => {
      const kind = url.searchParams.get("kind");
      if (kind === "employer") return { body: { items: EMPLOYERS, next: null } };
      if (kind === "role") return { body: { items: CAREER_ROLES, next: null } };
      if (kind === "project") return { body: { items: CAREER_PROJECTS, next: null } };
      return { body: { items: [], next: null } };
    },
    "/api/spans": {
      body: {
        rows: [
          {
            skill: 201,
            name: "Orderbase",
            spans: [
              {
                skill: 201,
                from: "2009-03",
                to: "2012-08",
                end: "known",
                draw: "outline",
                work: 111,
                via: "sosia:fact/111",
                viaName: "Corrigan & Vale Print",
                state: "waits",
                fromGigradar: false,
                conflict: false,
                edge: null,
                suggestion: 501,
                sources: 1,
                paper: "sosia:document/1#line=4",
              },
            ],
          },
        ],
        held: 0,
        undrawn: 0,
        trays: { undated: [], untied: [], projectsFromRepositories: [] },
      },
    },
    "/api/opened/102": { body: OPENED_LARKSPUR },
    "/api/opened/103": { body: OPENED_HOLLOWBROOK },
    "/api/opened/121": { body: OPENED_PRINT_ORDERS },
    ...extra,
  };
}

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

describe("the drawn timeline (rt-80)", () => {
  it("orders employer rows Hollowbrook -> Freelance -> Larkspur Maps -> Corrigan & Vale Print and never counts freelance as an employer", async () => {
    show(careerRoutes());
    const drawn = await chart();
    const list = within(drawn).getByRole("list", { name: /Where you worked/i });
    const names = within(list)
      .getAllByRole("heading", { level: 3 })
      .map((h) => h.querySelector("b")!.textContent);
    expect(names).toEqual(["Hollowbrook", "Freelance", "Larkspur Maps", "Corrigan & Vale Print"]);
    // Summary counts 3 employers (excluding Freelance) and years.
    expect(screen.getByText(/3 employers and freelance work with dates/)).toBeTruthy();
  });

  it("places overlapping roles at Larkspur Maps on separate lanes inside its one row and lets both be pressed", async () => {
    show(careerRoutes());
    const drawn = await chart();
    const row = within(drawn).getByRole("heading", { level: 3, name: /Larkspur Maps/ }).closest<HTMLElement>("li.tl-row-group")!;
    const senior = within(row).getByRole("button", { name: /Senior software developer/ });
    const interim = within(row).getByRole("button", { name: /Interim operations lead/ });
    expect(senior).toBeTruthy();
    expect(interim).toBeTruthy();
    expect(senior.style.top).not.toBe(interim.style.top);
  });

  it("draws an open-ended role as a 44 px thick start without a drawn end and says end is not on file", async () => {
    show({
      "/api/facts": (url) => ({
        body: {
          items:
            url.searchParams.get("kind") === "role"
              ? [
                  fact(54, "Net mender", { kind: "role", employers: ["Harbour Co"], validFrom: "2019-03", end: "ongoing" }),
                  fact(55, "Lock keeper", { kind: "role", employers: ["Canal Trust"], validFrom: "2020-05", validTo: null, end: "unknown" }),
                ]
              : [],
          next: null,
        },
      }),
    });
    const drawn = await chart();
    const openBtn = within(drawn).getByRole("button", { name: /Lock keeper.*end not on file/i });
    const openBar = openBtn.querySelector<HTMLElement>(".tl-bar-open")!;
    expect(openBar).toBeTruthy();
    expect(parseFloat(openBar.style.width)).toBe(44);

    const goingBtn = within(drawn).getByRole("button", { name: /Net mender, since Mar 2019/i });
    expect(within(drawn).getByText(/Mar 2019, still going/i)).toBeTruthy();
    expect(goingBtn.querySelector(".tl-bar-tip")).toBeTruthy();
    expect(goingBtn.querySelector(".tl-bar-open")).toBeNull();
  });

  it("opens Page directly under Larkspur Maps when pressed, updates #/timeline?open=, moves to another row, and returns focus on Close", async () => {
    const user = userEvent.setup();
    show(careerRoutes());
    const drawn = await chart();
    const larkspurRow = within(drawn).getByRole("heading", { level: 3, name: /Larkspur Maps/ }).closest<HTMLElement>("li.tl-row-group")!;
    const larkspurBtn = within(larkspurRow).getByRole("button", { name: /^Larkspur Maps/ });

    await user.click(larkspurBtn);
    expect(window.location.hash).toBe(openOnTimelineHref("sosia:fact/102"));
    expect(larkspurBtn.getAttribute("aria-expanded")).toBe("true");
    const page = await within(larkspurRow).findByRole("article", { name: /Larkspur Maps/ });
    expect(within(page).getByText("Print orders")).toBeTruthy();

    // Pressing another employer moves the single page to that row.
    const hollowRow = within(drawn).getByRole("heading", { level: 3, name: /Hollowbrook/ }).closest<HTMLElement>("li.tl-row-group")!;
    const hollowBtn = within(hollowRow).getByRole("button", { name: /^Hollowbrook/ });
    await user.click(hollowBtn);
    expect(window.location.hash).toBe(openOnTimelineHref("sosia:fact/103"));
    expect(larkspurBtn.getAttribute("aria-expanded")).toBe("false");
    expect(hollowBtn.getAttribute("aria-expanded")).toBe("true");
    expect(await within(hollowRow).findByRole("article", { name: /Hollowbrook/ })).toBeTruthy();
    expect(within(larkspurRow).queryByRole("article")).toBeNull();

    // Close removes the page and returns focus to Hollowbrook's name.
    await user.click(within(hollowRow).getByRole("button", { name: "Close" }));
    expect(within(hollowRow).queryByRole("article")).toBeNull();
    expect(window.location.hash).toBe("#/timeline");
    expect(document.activeElement).toBe(hollowBtn);
  });

  it("opens Print orders directly under Larkspur Maps when loaded via #/timeline?open=", async () => {
    show(careerRoutes(), { open: "sosia:fact/121" });
    const drawn = await chart();
    const larkspurRow = within(drawn).getByRole("heading", { level: 3, name: /Larkspur Maps/ }).closest<HTMLElement>("li.tl-row-group")!;
    const page = await within(larkspurRow).findByRole("article", { name: /Print orders/ });
    expect(page).toBeTruthy();
  });

  it("follows links inside the opened Page and Back returns to the employer page", async () => {
    const user = userEvent.setup();
    show(careerRoutes());
    const drawn = await chart();
    const larkspurRow = within(drawn).getByRole("heading", { level: 3, name: /Larkspur Maps/ }).closest<HTMLElement>("li.tl-row-group")!;
    await user.click(within(larkspurRow).getByRole("button", { name: /^Larkspur Maps/ }));
    const page = await within(larkspurRow).findByRole("article", { name: /Larkspur Maps/ });

    await user.click(within(page).getByRole("link", { name: "Print orders" }));
    expect(window.location.hash).toBe(openOnTimelineHref("sosia:fact/121"));
    const childPage = await within(larkspurRow).findByRole("article", { name: /Print orders/ });
    expect(childPage).toBeTruthy();

    await user.click(within(childPage).getByRole("button", { name: /Back to Larkspur Maps/ }));
    expect(window.location.hash).toBe(openOnTimelineHref("sosia:fact/102"));
    expect(await within(larkspurRow).findByRole("article", { name: /Larkspur Maps/ })).toBeTruthy();
  });

  it("keeps the middle year stable across Years, Months, and Days and ignores re-pressing the active scale", async () => {
    const user = userEvent.setup();
    show(careerRoutes());
    await chart();
    const yearsBtn = screen.getByRole("button", { name: "Years" });
    const monthsBtn = screen.getByRole("button", { name: "Months" });
    const daysBtn = screen.getByRole("button", { name: "Days" });

    const beforeLabel = document.querySelector(".tl-window")!.textContent;
    await user.click(yearsBtn);
    expect(document.querySelector(".tl-window")!.textContent).toBe(beforeLabel);

    await user.click(monthsBtn);
    const monthsYear = document.querySelector(".tl-window")!.textContent!;
    expect(monthsYear).toMatch(/^\d{4}$/);

    await user.click(monthsBtn);
    expect(document.querySelector(".tl-window")!.textContent).toBe(monthsYear);

    await user.click(daysBtn);
    expect(document.querySelector(".tl-window")!.textContent).toContain(monthsYear);

    await user.click(yearsBtn);
    expect(document.querySelector(".tl-window")!.textContent).toBe(beforeLabel);
  });

  it("shows the error with Nothing was changed and recovers on Try again (both timeline and opened Page)", async () => {
    const user = userEvent.setup();
    let failThemes = true;
    let failOpened = true;
    show(
      careerRoutes({
        "/api/themes": () => (failThemes ? { status: 500, body: { error: { code: "failed", message: "boom" } } } : { body: THEMES }),
        "/api/opened/102": () => (failOpened ? { status: 500, body: { error: { code: "failed", message: "boom" } } } : { body: OPENED_LARKSPUR }),
      }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Nothing was changed.");
    failThemes = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    const drawn = await chart();

    const larkspurRow = within(drawn).getByRole("heading", { level: 3, name: /Larkspur Maps/ }).closest<HTMLElement>("li.tl-row-group")!;
    await user.click(within(larkspurRow).getByRole("button", { name: /^Larkspur Maps/ }));
    expect((await within(larkspurRow).findByRole("alert")).textContent).toContain("Nothing was changed.");
    failOpened = false;
    await user.click(within(larkspurRow).getByRole("button", { name: "Try again" }));
    expect(await within(larkspurRow).findByText("Print orders")).toBeTruthy();
  });

  it("opens on a copy of GigRadar (mirror) and says why it cannot write", async () => {
    const user = userEvent.setup();
    show(careerRoutes({ "/api/status": { body: { twin: { ...STATUS, mode: "mirror" } } } }));
    const drawn = await chart();
    expect(screen.getAllByText(/copy of what GigRadar holds/i).length).toBeGreaterThan(0);
    const larkspurRow = within(drawn).getByRole("heading", { level: 3, name: /Larkspur Maps/ }).closest<HTMLElement>("li.tl-row-group")!;
    await user.click(within(larkspurRow).getByRole("button", { name: /^Larkspur Maps/ }));
    expect(await within(larkspurRow).findByText(/open everything here and change nothing/i)).toBeTruthy();
  });

  it("opens the unified Explain box on both a job bar and a technology bar", async () => {
    show(careerRoutes());
    const drawn = await chart();
    const jobBar = within(drawn).getByRole("button", { name: /Evening class teacher/ });
    const techBar = drawn.querySelector<HTMLElement>("section.yu button.it.use")!;
    expect(techBar).toBeTruthy();

    // Give bars real geometry in JSDOM so Explain's visibility check places the box.
    const box = (left: number, top: number, width: number, height: number): DOMRect =>
      ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(jobBar, "getBoundingClientRect").mockReturnValue(box(320, 120, 180, 26));
    vi.spyOn(techBar, "getBoundingClientRect").mockReturnValue(box(320, 320, 140, 24));

    // Pointing at the job bar raises the Explain tooltip after REST delay (120 ms).
    fireEvent.pointerOver(jobBar, { pointerType: "mouse", clientX: 360, clientY: 130 });
    expect(await screen.findByText(/Evening class teacher/, { selector: ".explain .ex-name" })).toBeTruthy();

    // Moving pointer to the technology bar swaps to the same box with Orderbase words.
    fireEvent.pointerOut(jobBar, { pointerType: "mouse", relatedTarget: techBar });
    fireEvent.pointerOver(techBar, { pointerType: "mouse", clientX: 360, clientY: 330 });
    expect(await screen.findByText(/Orderbase/, { selector: ".explain .ex-name" })).toBeTruthy();
  });

  it("Escape with Explain, SourcePanel, and Page open closes only the topmost layer each press", async () => {
    const user = userEvent.setup();
    show(careerRoutes());
    const drawn = await chart();
    const larkspurRow = within(drawn).getByRole("heading", { level: 3, name: /Larkspur Maps/ }).closest<HTMLElement>("li.tl-row-group")!;
    const larkspurBtn = within(larkspurRow).getByRole("button", { name: /^Larkspur Maps/ });

    // 1. Open Page under Larkspur Maps.
    await user.click(larkspurBtn);
    const page = await within(larkspurRow).findByRole("article", { name: /Larkspur Maps/ });
    expect(page).toBeTruthy();

    // 2. Open SourcePanel from the margin ("Open the paper").
    const margin = within(page).getByRole("region", { name: /Where it is written/i });
    await user.click(within(margin).getByRole("button", { name: /career-notes\.txt/ }));
    await user.click(within(margin).getByRole("button", { name: "Open the paper" }));
    expect(await screen.findByRole("complementary", { name: "Source" })).toBeTruthy();

    // 3. Hover a bar on the chart so Explain is also open on top.
    const jobBar = within(drawn).getByRole("button", { name: /Evening class teacher/ });
    const box = (left: number, top: number, width: number, height: number): DOMRect =>
      ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(jobBar, "getBoundingClientRect").mockReturnValue(box(320, 120, 180, 26));
    fireEvent.pointerOver(jobBar, { pointerType: "mouse", clientX: 360, clientY: 130 });
    expect(await screen.findByText(/Evening class teacher/, { selector: ".explain .ex-name" })).toBeTruthy();

    // Escape #1: closes ONLY Explain; SourcePanel and Page stay open.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(document.querySelector(".explain")).toBeNull();
    expect(screen.getByRole("complementary", { name: "Source" })).toBeTruthy();
    expect(within(larkspurRow).getByRole("article", { name: /Larkspur Maps/ })).toBeTruthy();

    // Escape #2: closes ONLY SourcePanel; Page stays open.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Source" })).toBeNull();
    expect(within(larkspurRow).getByRole("article", { name: /Larkspur Maps/ })).toBeTruthy();

    // Escape #3: closes unfolded margin source inside Page, or Page itself when outside.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(within(larkspurRow).queryByRole("article")).toBeNull();
  });

  it("matches suggestion-only skill spans by unique name, and lights nothing when two stays share a name", async () => {
    const uniqueRole = fact(301, "Systems builder", { kind: "role", employers: ["Gullwing Ferries"], validFrom: "2010-01", validTo: "2013-06", confirmation: "owner_confirmed" });
    const stay1 = fact(302, "Typesetter", { kind: "role", employers: ["Moorhen Press"], validFrom: "2014-01", validTo: "2016-06", confirmation: "owner_confirmed" });
    const stay2 = fact(303, "Typesetter", { kind: "role", employers: ["Moorhen Press"], validFrom: "2018-01", validTo: "2020-06", confirmation: "owner_confirmed" });
    show(
      careerRoutes({
        "/api/facts": (url) => ({
          body: { items: url.searchParams.get("kind") === "role" ? [uniqueRole, stay1, stay2] : [], next: null },
        }),
        "/api/spans": {
        body: {
          rows: [
            {
              skill: 401,
              name: "Ledgerline",
              spans: [
                {
                  skill: 401,
                  from: "2010-01",
                  to: "2013-06",
                  end: "known",
                  draw: "outline",
                  work: -90,
                  via: "sosia:suggestion/90",
                  viaName: "Systems builder",
                  state: "waits",
                  fromGigradar: false,
                  conflict: false,
                  edge: null,
                  suggestion: 90,
                  sources: 1,
                  paper: "sosia:document/1#line=1",
                },
              ],
            },
            {
              skill: 402,
              name: "Inkpress",
              spans: [
                {
                  skill: 402,
                  from: "2014-01",
                  to: "2016-06",
                  end: "known",
                  draw: "outline",
                  work: -91,
                  via: "sosia:suggestion/91",
                  viaName: "Typesetter",
                  state: "waits",
                  fromGigradar: false,
                  conflict: false,
                  edge: null,
                  suggestion: 91,
                  sources: 1,
                  paper: "sosia:document/1#line=2",
                },
              ],
            },
          ],
          undrawn: 0,
          held: 0,
          trays: { undated: [], untied: [], projectsFromRepositories: [] },
        },
      },
      }),
    );
    const drawn = await chart();
    const box = (left: number, top: number, width: number, height: number): DOMRect =>
      ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

    const ledgerBar = drawn.querySelector<HTMLElement>('section.yu button.it.use[aria-label^="Ledgerline"]')!;
    const inkBar = drawn.querySelector<HTMLElement>('section.yu button.it.use[aria-label^="Inkpress"]')!;
    const uniqueJob = drawn.querySelector<HTMLElement>('[data-work="sosia:fact/301"]')!;
    vi.spyOn(ledgerBar, "getBoundingClientRect").mockReturnValue(box(320, 320, 140, 24));
    vi.spyOn(inkBar, "getBoundingClientRect").mockReturnValue(box(420, 360, 140, 24));
    vi.spyOn(uniqueJob, "getBoundingClientRect").mockReturnValue(box(320, 120, 140, 24));

    // Unique name "Systems builder" lights its job bar.
    fireEvent.pointerOver(ledgerBar, { pointerType: "mouse", clientX: 350, clientY: 330 });
    expect(await screen.findByText(/Ledgerline/, { selector: ".explain .ex-name" })).toBeTruthy();
    expect(uniqueJob.hasAttribute("data-lit")).toBe(true);

    // Ambiguous name "Typesetter" (two stays) lights neither stay.
    fireEvent.pointerOut(ledgerBar, { pointerType: "mouse", relatedTarget: inkBar });
    fireEvent.pointerOver(inkBar, { pointerType: "mouse", clientX: 450, clientY: 370 });
    expect(await screen.findByText(/Inkpress/, { selector: ".explain .ex-name" })).toBeTruthy();
    expect(drawn.querySelectorAll("[data-work][data-lit]").length).toBe(0);
  });
});

describe("the timeline core & moments", () => {
  it("shows the roles, projects and study and the five most frequent themes by year", async () => {
    show();
    const drawn = await chart();
    expect(screen.getByRole("heading", { level: 1, name: "Your life, and what keeps coming back" })).toBeTruthy();
    for (const name of ["Shop hand", "Frame builder", "Jig planner", "Night school, metalwork"]) expect(within(drawn).getByText(name)).toBeTruthy();
    const ribbons = within(drawn)
      .getAllByRole("button", { name: /moments? shown$/ })
      .map((b) => b.getAttribute("aria-label"));
    expect(ribbons).toEqual(["Wheel truing, 5 moments shown", "Saddle stitching, 3 moments shown", "Enamel badges, 2 moments shown", "Fork raking, 2 moments shown", "Lug carving, 1 moment shown"]);
    expect(ribbons.join(" ")).not.toMatch(/Shop hand|Tube mitring/);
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
    show({ "/api/themes": { body: [theme(41, "Rim taping", [rec(41, 0, "2024-12-31T20:00:00-08:00"), rec(42, 0, "2025-03-12T22:30:00"), rec(43, 0, "2025-03-12T08:00:00+09:00")])] } });
    const drawn = await chart();
    const labels = within(drawn)
      .getAllByRole("button", { name: /^Rim taping: / })
      .map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual(["Rim taping: 31 December 2024, a recording", "Rim taping: 12 March 2025, a recording", "Rim taping: 12 March 2025, a recording"]);
    const table = screen.getByRole("table", { name: /the same years and themes/i });
    expect(within(within(table).getByRole("row", { name: /^2024/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Jig planner; Frame builder", "1"]);
    expect(within(within(table).getByRole("row", { name: /^2025/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Frame builder", "2"]);
  });

  it("picks a moment by mouse and a theme by click", async () => {
    const user = userEvent.setup();
    show();
    const drawn = await chart();
    await user.click(within(drawn).getByRole("button", { name: /^Fork raking: 7 July 2024/ }));
    const words = await screen.findByRole("region", { name: "The moment" });
    expect(await within(words).findByText(WORDS)).toBeTruthy();

    const ribbon = within(drawn).getByRole("button", { name: "Wheel truing, 5 moments shown" });
    await user.click(ribbon);
    expect(ribbon.getAttribute("aria-pressed")).toBe("true");
    const about = screen.getByRole("region", { name: "The theme" });
    expect(within(about).getByRole("heading", { name: "Wheel truing" })).toBeTruthy();
    expect(within(about).getByText(/First came up in 2019, most often in 2023, last in 2024\./)).toBeTruthy();
  });

  it("counts the undated moments in the Moments without a date tray and lists them", async () => {
    const user = userEvent.setup();
    show();
    await chart();
    const trayBtn = screen.getByRole("button", { name: /Moments without a date\s*3/ });
    await user.click(trayBtn);
    const body = document.getElementById("tray-moments")!;
    expect(within(body).getAllByRole("listitem")).toHaveLength(3);
    expect(within(body).getByText(/notes\.txt/)).toBeTruthy();
  });

  it("gives screen readers the same years and themes as a table and adds a theme by searching", async () => {
    const user = userEvent.setup();
    show();
    const drawn = await chart();
    const table = screen.getByRole("table", { name: /the same years and themes/i });
    const head = within(table).getAllByRole("columnheader").map((h) => h.textContent);
    expect(head).toEqual(["Year", "What you did", "Wheel truing", "Saddle stitching", "Enamel badges", "Fork raking", "Lug carving"]);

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

  it("opens at the moment a claim links to (#/timeline?at=)", async () => {
    fakeServer(opens());
    render(<Timeline at="sosia:recording/13#turn=0" onSessionEnded={() => {}} />);
    const heading = await screen.findByRole("heading", { name: /2 February 2020/ });
    expect(heading.closest("section")?.getAttribute("aria-label")).toBe("The moment");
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

describe("the timeline under 1100 px (list only, no hover box)", () => {
  it("shows employer blocks as a list, offers no Chart toggle or hover box, and opens Page under its block", async () => {
    const user = userEvent.setup();
    setWide(false);
    show(careerRoutes());

    const workedList = await screen.findByRole("list", { name: /Where you worked/i });
    expect(screen.queryByRole("group", { name: /what you did, and how often/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Chart" })).toBeNull();

    const larkspurBlock = within(workedList).getByRole("button", { name: "Larkspur Maps" }).closest<HTMLElement>("li.tl-em")!;
    fireEvent.pointerOver(within(larkspurBlock).getByRole("button", { name: "Larkspur Maps" }), { pointerType: "mouse" });
    expect(document.querySelector(".explain")).toBeNull();

    await user.click(within(larkspurBlock).getByRole("button", { name: "Larkspur Maps" }));
    expect(await within(larkspurBlock).findByRole("article", { name: /Larkspur Maps/ })).toBeTruthy();
    expect(window.location.hash).toBe(openOnTimelineHref("sosia:fact/102"));
  });

  it("opens a moment from What came up and lands on #/timeline?at= in list mode", async () => {
    const user = userEvent.setup();
    setWide(false);
    fakeServer(opens());
    render(<Timeline at="sosia:recording/13#turn=0" onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { name: /2 February 2020/ });
    expect(heading.closest("section")?.getAttribute("aria-label")).toBe("The moment");
    const tube = await screen.findByRole("button", { name: /Tube mitring/ });
    expect(tube.getAttribute("aria-expanded")).toBe("true");
    await user.click(screen.getByRole("button", { name: /2 February 2020, a recording/ }));
    expect(screen.getByRole("button", { name: /2 February 2020, a recording/ }).getAttribute("aria-pressed")).toBe("true");
  });
});
