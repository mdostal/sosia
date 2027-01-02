// The log and undo in Waiting (rt-28a, Brief D). All names are made up.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AutoAgain, AutoLog as AutoLogData, AutoLogJob, AutoLogLine, AutoLogPass, AutoUndo } from "../api/passes.ts";
import { Waiting } from "../screens/Waiting.tsx";
import { readRoute, waitingAutoHref } from "../route.ts";
import { fakeServer, STATUS, type Routes } from "./fake-server.ts";

beforeEach(() => {
  sessionStorage.setItem("sosia-key", "test-key");
  window.history.replaceState(null, "", "#/waiting");
});
afterEach(() => vi.unstubAllGlobals());

const page = (items: unknown[]) => ({ body: { items, next: null } });

function makeLine(overrides: Partial<AutoLogLine> & { id: number; pass: number; jobKey: string }): AutoLogLine {
  const name = overrides.name === undefined ? `Line ${overrides.id}` : overrides.name;
  return {
    id: overrides.id,
    pass: overrides.pass,
    kind: overrides.kind ?? "role",
    state: overrides.state ?? "active",
    link: overrides.link !== undefined ? overrides.link : `sosia:fact/${overrides.id}`,
    name,
    employer: overrides.employer !== undefined ? overrides.employer : "Kestrel Boats",
    sources: overrides.sources ?? 2,
    openDates: overrides.openDates ?? [],
    at: overrides.at ?? "2026-04-11T09:00:00Z",
    press: overrides.press ?? null,
    oneSourceNow: overrides.oneSourceNow ?? false,
    when: overrides.when !== undefined ? overrides.when : "2020–2023",
    jobId: overrides.jobId !== undefined ? overrides.jobId : 10,
    jobKey: overrides.jobKey,
    rating: overrides.rating ?? null,
    yes: overrides.yes ?? false,
    yesWent: overrides.yesWent ?? false,
    kept: overrides.kept ?? null,
    sourcesList: overrides.sourcesList ?? [
      {
        link: `sosia:document/${overrides.id}`,
        title: `resume-${overrides.id}.pdf`,
        place: "line 4",
        passage: `Worked as ${name ?? "held"} from 2020 to 2023.`,
      },
      {
        link: `sosia:document/${overrides.id + 50}`,
        title: "linkedin-export.csv",
        place: "line 12",
        passage: `${name ?? "held"} at employer.`,
      },
    ],
  };
}

function makeJob(overrides: Partial<AutoLogJob> & { key: string; pass: number; name: string; count: number }): AutoLogJob {
  return {
    key: overrides.key,
    pass: overrides.pass,
    jobId: overrides.jobId !== undefined ? overrides.jobId : 10,
    name: overrides.name,
    count: overrides.count,
    inUse: overrides.inUse ?? overrides.count,
    minSources: overrides.minSources ?? 2,
  };
}

function makePass(id: number, jobs: AutoLogJob[], overrides: Partial<AutoLogPass> = {}): AutoLogPass {
  const accepted = overrides.accepted ?? jobs.reduce((sum, j) => sum + j.count, 0);
  const inUse = overrides.inUse ?? jobs.reduce((sum, j) => sum + j.inUse, 0);
  return {
    id,
    startedAt: overrides.startedAt ?? `2026-04-${String(10 + id).padStart(2, "0")}T09:00:00Z`,
    finishedAt: overrides.finishedAt !== undefined ? overrides.finishedAt : `2026-04-${String(10 + id).padStart(2, "0")}T09:01:00Z`,
    level: overrides.level ?? "careful",
    ruleVersion: overrides.ruleVersion ?? "rt-27a",
    accepted,
    inUse,
    status: overrides.status ?? "done",
    jobs,
  };
}

function makeAutoLog(overrides: Partial<AutoLogData> = {}): AutoLogData {
  return {
    enabled: true,
    level: "careful",
    open: true,
    offSince: null,
    disputedCount: 0,
    totalLines: 0,
    totalInUse: 0,
    totalPasses: 0,
    passes: [],
    lines: [],
    next: null,
    notice: null,
    ...overrides,
  };
}

function serveWaiting(
  auto: AutoLogData | ((url: URL, init: RequestInit) => { status?: number; body: unknown }),
  extra: Routes = {},
  mode = "own",
) {
  return fakeServer({
    "/api/status": { body: { twin: { ...STATUS, mode } } },
    "/api/facts": page([]),
    "/api/waiting": page([
      {
        id: 5,
        type: "suggestion",
        link: "sosia:suggestion/5",
        kind: "skill",
        label: "Wheel truing",
        date: "2026-11-01",
        from: "sosia:evidence/7",
        held: null,
        passage: "Did wheel truing.",
        place: null,
        change: { do: "fact", kind: "skill", name: "Wheel truing" },
        against: [],
      },
    ]),
    "/api/career-cards": { body: { cards: [], more: false } },
    "/api/auto": typeof auto === "function" ? auto : { body: auto },
    ...extra,
  });
}

describe("rt-28a route and Waiting tabs", () => {
  it("parses #/waiting?tab=auto and keeps #/waiting plain", () => {
    expect(waitingAutoHref()).toBe("#/waiting?tab=auto");
    expect(readRoute("#/waiting")).toEqual({ screen: "waiting" });
    expect(readRoute("#/waiting?tab=auto")).toEqual({ screen: "waiting", tab: "auto" });
  });

  it("renders two tabs, puts no badge on Taken in automatically, and switches with arrows/Home/End", async () => {
    const job = makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 14 });
    const line = makeLine({ id: 1, pass: 1, jobKey: "p1:e10", name: "Lead boatbuilder" });
    serveWaiting(
      makeAutoLog({
        totalLines: 14,
        totalInUse: 14,
        totalPasses: 1,
        passes: [makePass(1, [job])],
        lines: [line],
      }),
    );

    render(<Waiting onSessionEnded={() => {}} />);
    const tablist = await screen.findByRole("tablist", { name: "Waiting" });
    const forYouTab = within(tablist).getByRole("tab", { name: /For you, 1 waiting for your yes/ });
    const autoTab = within(tablist).getByRole("tab", { name: "Taken in automatically" });

    // For you counts ONLY waiting items (1), never the 14 auto lines.
    expect(forYouTab.textContent).toContain("1");
    expect(forYouTab.textContent).not.toContain("14");
    // Taken in automatically carries NO count badge.
    expect(autoTab.textContent).toBe("Taken in automatically");
    expect(forYouTab.getAttribute("aria-selected")).toBe("true");
    expect(autoTab.getAttribute("aria-selected")).toBe("false");

    // ArrowRight moves to Taken in automatically and updates the URL hash.
    forYouTab.focus();
    fireEvent.keyDown(forYouTab, { key: "ArrowRight" });
    await waitFor(() => expect(autoTab.getAttribute("aria-selected")).toBe("true"));
    expect(window.location.hash).toBe("#/waiting?tab=auto");
    const jobBtn = await screen.findByRole("button", { name: "Kestrel Boats, 14 lines, at least 2 sources each" });
    expect(jobBtn.textContent).toContain("14 lines · at least 2 sources each");

    // Home returns to For you; End jumps back to Taken in automatically.
    fireEvent.keyDown(autoTab, { key: "Home" });
    await waitFor(() => expect(forYouTab.getAttribute("aria-selected")).toBe("true"));
    fireEvent.keyDown(forYouTab, { key: "End" });
    await waitFor(() => expect(autoTab.getAttribute("aria-selected")).toBe("true"));
  });
});

describe("rt-28a AutoLog states", () => {
  it("State 1 (none): shows quiet empty state with link to Settings", async () => {
    serveWaiting(makeAutoLog({ enabled: false, totalLines: 0, totalPasses: 0, passes: [], lines: [] }));
    render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Nothing taken in yet" })).toBeTruthy();
    expect(screen.getByText("Nothing taken in yet. It starts after your papers are read.")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Automatic acceptance in Settings" });
    expect(link.getAttribute("href")).toBe("#/settings#automatic");
    expect(document.body.textContent).not.toMatch(/\bround\b/i);
  });

  it("State 2 (few, < 10 lines): opens jobs by default, uses half-square SureMark, and has zero mo-meet/mo-tick", async () => {
    const job = makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 3 });
    const lines = [
      makeLine({ id: 1, pass: 1, jobKey: "p1:e10", name: "Lead boatbuilder", kind: "role" }),
      makeLine({ id: 2, pass: 1, jobKey: "p1:e10", name: "Spar lamination", kind: "project" }),
      makeLine({ id: 3, pass: 1, jobKey: "p1:e10", name: "Epoxy work", kind: "skill", oneSourceNow: true }),
    ];
    serveWaiting(
      makeAutoLog({
        totalLines: 3,
        totalInUse: 3,
        totalPasses: 1,
        passes: [makePass(1, [job])],
        lines,
      }),
    );

    const { container } = render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    // In few mode (< 10 lines), lines show immediately without needing to click the job first.
    expect(await screen.findByText("Lead boatbuilder")).toBeTruthy();
    expect(screen.getByText("Spar lamination")).toBeTruthy();
    expect(screen.getByText("rests on one source now")).toBeTruthy();
    // Half-square mark is used; zero waiting-yes / mo-meet / mo-tick animations.
    expect(container.querySelector(".mk-key")).toBeTruthy();
    expect(container.querySelectorAll(".mo-meet, .mo-tick").length).toBe(0);
    expect(container.textContent).not.toMatch(/\bround\b/i);
  });

  it("State 3 (many, > 5 passes): collapses older passes behind Earlier passes button", async () => {
    const passes: AutoLogPass[] = [];
    for (let p = 7; p >= 1; p--) {
      passes.push(
        makePass(p, [makeJob({ key: `p${p}:e${p}`, pass: p, jobId: p, name: `Firm ${p}`, count: 2 })]),
      );
    }
    serveWaiting(
      makeAutoLog({
        totalLines: 14,
        totalInUse: 14,
        totalPasses: 7,
        passes,
        lines: [makeLine({ id: 1, pass: 7, jobKey: "p7:e7", name: "Newest role", employer: "Firm 7", jobId: 7 })],
      }),
    );

    render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    expect(await screen.findByRole("button", { name: /Firm 7/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Firm 1/ })).toBeNull();

    const earlier = screen.getByRole("button", { name: "Earlier passes (2 more)" });
    await userEvent.click(earlier);
    expect(await screen.findByRole("button", { name: /Firm 1/ })).toBeTruthy();
  });

  it("State 4 (undone): line stays struck through, focus moves to Take it in again, and restores back to Undo", async () => {
    let lineState: "active" | "undone" = "active";
    let linePress: string | null = null;
    const buildData = (): AutoLogData => {
      const inUse = lineState === "active" ? 2 : 1;
      const job = makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 2, inUse });
      return makeAutoLog({
        totalLines: 2,
        totalInUse: inUse,
        totalPasses: 1,
        passes: [makePass(1, [job], { accepted: 2, inUse })],
        lines: [
          makeLine({ id: 1, pass: 1, jobKey: "p1:e10", name: "Lead boatbuilder", state: lineState, press: linePress }),
          makeLine({ id: 2, pass: 1, jobKey: "p1:e10", name: "Hull fairing", state: "active" }),
        ],
      });
    };

    serveWaiting(
      () => ({ body: buildData() }),
      {
        "/api/auto/undo": () => {
          lineState = "undone";
          linePress = "p_0123456789abcdef:1:1";
          const res: AutoUndo = { undone: [1], kept: [], left: 0, press: linePress, stopped: false };
          return { body: res };
        },
        "/api/auto/again": () => {
          lineState = "active";
          linePress = null;
          const res: AutoAgain = { taken: 1, leftOut: [], left: [], stopped: false };
          return { body: res };
        },
      },
    );

    render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    const undoBtn = await screen.findByRole("button", { name: "Undo Lead boatbuilder" });
    await userEvent.click(undoBtn);

    const takeAgainBtn = await screen.findByRole("button", { name: "Take it in again, Lead boatbuilder" });
    await waitFor(() => expect(takeAgainBtn).toBe(document.activeElement));
    const undoneItem = takeAgainBtn.closest("li")!;
    expect(undoneItem.classList.contains("is-undone")).toBe(true);
    expect(within(undoneItem).getByText("Undone.")).toBeTruthy();

    await userEvent.click(takeAgainBtn);
    const restoredUndo = await screen.findByRole("button", { name: "Undo Lead boatbuilder" });
    await waitFor(() => expect(restoredUndo).toBe(document.activeElement));
    expect(restoredUndo.closest("li")?.classList.contains("is-undone")).toBe(false);
  });

  it("State 5 (again-left-out): names reasons and hides held line behind A line from a held source", async () => {
    const press = "p_aaaaaaaaaaaaaaaa:3:1,2,3";
    const job = makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 3, inUse: 0 });
    const data = makeAutoLog({
      totalLines: 3,
      totalInUse: 0,
      totalPasses: 1,
      passes: [makePass(1, [job], { accepted: 3, inUse: 0 })],
      lines: [
        makeLine({ id: 1, pass: 1, jobKey: "p1:e10", name: "Lead boatbuilder", state: "undone", press }),
        makeLine({ id: 2, pass: 1, jobKey: "p1:e10", name: "Forgotten note", state: "undone", press }),
        makeLine({
          id: 3,
          pass: 1,
          jobKey: "p1:e10",
          name: null,
          link: null,
          when: null,
          sourcesList: [],
          state: "undone",
          press,
        }),
      ],
    });
    serveWaiting(data, {
      "/api/auto/again": () => {
        const res: AutoAgain = {
          taken: 1,
          leftOut: [
            { name: "Forgotten note", why: "forgotten" },
            { name: null, why: "held" },
          ],
          left: [],
          stopped: false,
        };
        return { body: res };
      },
    });

    render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    // Held undone line never leaks any name.
    expect(await screen.findByText("A line from a held source")).toBeTruthy();

    const jobAgain = screen.getByRole("button", { name: "Take this job in again" });
    await userEvent.click(jobAgain);

    const receiptHeading = await screen.findByRole("heading", { level: 3, name: "1 taken in again. 2 left out." });
    const receipt = receiptHeading.closest("section")!;
    expect(within(receipt).getByText("Forgotten note")).toBeTruthy();
    expect(within(receipt).getByText("A line from a held source")).toBeTruthy();
    expect(within(receipt).getByText("forgotten")).toBeTruthy();
    expect(within(receipt).getByText("held")).toBeTruthy();
  });

  it("State 6 (kept-yes): shows receipt when owner confirmed/changed lines stayed", async () => {
    const job = makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 3 });
    const data = makeAutoLog({
      totalLines: 3,
      totalInUse: 3,
      totalPasses: 1,
      passes: [makePass(1, [job])],
      lines: [
        makeLine({ id: 1, pass: 1, jobKey: "p1:e10", name: "Lead boatbuilder" }),
        makeLine({ id: 2, pass: 1, jobKey: "p1:e10", name: "Spar lamination" }),
        makeLine({ id: 3, pass: 1, jobKey: "p1:e10", name: "Hull fairing" }),
      ],
    });
    serveWaiting(data, {
      "/api/auto/undo": () => {
        const res: AutoUndo = {
          undone: [2, 3],
          kept: [{ id: 1, name: "Lead boatbuilder", reason: "You said yes to it." }],
          left: 0,
          press: "p_bbbbbbbbbbbbbbbb:2:2,3",
          stopped: false,
        };
        return { body: res };
      },
    });

    render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Undo this job" }));

    expect(await screen.findByRole("heading", { level: 3, name: "2 undone. 1 stayed, because you worked on it." })).toBeTruthy();
    expect(screen.getByText("You said yes to it.")).toBeTruthy();
    expect(screen.getByText("Kept — you worked on it")).toBeTruthy();
  });

  it("State 7 (undo-running & undo-stopped): asks once, cancels on Escape, runs in 50s, stops at 400 of 1,000", async () => {
    const job = makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 1000 });
    const data = makeAutoLog({
      totalLines: 1000,
      totalInUse: 1000,
      totalPasses: 1,
      passes: [makePass(1, [job])],
      lines: [makeLine({ id: 1, pass: 1, jobKey: "p1:e10", name: "Lead boatbuilder" })],
    });

    let calls = 0;
    const gate: { release: (() => void) | null } = { release: null };
    const { fetch: baseFetch } = serveWaiting(data);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = new URL(String(input), "http://127.0.0.1:4000/");
        if (url.pathname === "/api/auto/undo") {
          calls += 1;
          if (calls === 8) {
            await new Promise<void>((resolve) => {
              gate.release = resolve;
            });
          }
          const undoneIds = Array.from({ length: 50 }, (_, i) => (calls - 1) * 50 + i + 1);
          const left = Math.max(0, 1000 - calls * 50);
          const res: AutoUndo = { undone: undoneIds, kept: [], left, press: "p_cccccccccccccccc:400:1", stopped: left > 0 };
          return new Response(JSON.stringify(res), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        return baseFetch(input, init);
      }),
    );

    render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    const undoAllBtn = await screen.findByRole("button", { name: "Undo all" });
    await userEvent.click(undoAllBtn);

    // Confirm card asks once with count; Escape cancels and returns focus to Undo all.
    expect(await screen.findByRole("heading", { level: 3, name: "Undo all 1,000 lines taken in automatically?" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("heading", { level: 3, name: /Undo all 1,000/ })).toBeNull());
    expect(undoAllBtn).toBe(document.activeElement);

    // Open again and confirm.
    await userEvent.click(undoAllBtn);
    await userEvent.click(screen.getByRole("button", { name: "Yes, undo all 1,000" }));

    // Wait until batch 8 is in flight (350 done so far) and click Stop.
    await waitFor(() => expect(calls).toBe(8));
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    gate.release?.();

    const stoppedHeading = await screen.findByRole("heading", { level: 3, name: "Stopped at 400 of 1,000" });
    const stoppedSection = stoppedHeading.closest("section")!;
    expect(within(stoppedSection).getByText("400 undone, 600 as before.")).toBeTruthy();
    expect(within(stoppedSection).getByRole("button", { name: "Go on (600 left)" })).toBeTruthy();
    expect(within(stoppedSection).getByRole("button", { name: "Take the 400 in again" })).toBeTruthy();
  });

  it("State 8 (failed): shows inline role=alert at the line with Try again and changes nothing", async () => {
    let attempt = 0;
    let lineState: "active" | "undone" = "active";
    let linePress: string | null = null;
    const buildData = (): AutoLogData => {
      const inUse = lineState === "active" ? 2 : 1;
      const job = makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 2, inUse });
      return makeAutoLog({
        totalLines: 2,
        totalInUse: inUse,
        totalPasses: 1,
        passes: [makePass(1, [job], { accepted: 2, inUse })],
        lines: [
          makeLine({ id: 1, pass: 1, jobKey: "p1:e10", name: "Lead boatbuilder", state: lineState, press: linePress }),
          makeLine({ id: 2, pass: 1, jobKey: "p1:e10", name: "Hull fairing" }),
        ],
      });
    };
    serveWaiting(() => ({ body: buildData() }), {
      "/api/auto/undo": () => {
        attempt += 1;
        if (attempt === 1) return { status: 409, body: { code: "busy", error: "Another part of Sosia is using the twin." } };
        lineState = "undone";
        linePress = "p_dddddddddddddddd:1:1";
        return { body: { undone: [1], kept: [], left: 0, press: linePress, stopped: false } };
      },
    });

    render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Undo Lead boatbuilder" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Nothing was changed. The line stays as it was.");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Take it in again, Lead boatbuilder" })).toBeTruthy();
  });

  it("shows disputed jump to For you and off note with Turn it back on", async () => {
    const job = makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 2 });
    const data = makeAutoLog({
      enabled: false,
      offSince: "2026-04-08T12:00:00Z",
      disputedCount: 3,
      totalLines: 2,
      totalInUse: 2,
      totalPasses: 1,
      passes: [makePass(1, [job])],
      lines: [makeLine({ id: 1, pass: 1, jobKey: "p1:e10", name: "Lead boatbuilder" })],
    });
    const { calls } = serveWaiting(data, {
      "/api/auto/set": { body: { enabled: true, level: "careful" } },
    });

    render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    expect(await screen.findByText(/3 lines were left for you, because sources disagree\./)).toBeTruthy();
    expect(screen.getByText(/Off since/)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Turn it back on" }));
    expect(calls.some((c) => c.url.pathname === "/api/auto/set")).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Look in For you" }));
    expect(screen.getByRole("tab", { name: /For you/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("mirror opens read-only with copy banner, zero write buttons, and sources still open in SourcePanel", async () => {
    const job = makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 2 });
    const data = makeAutoLog({
      totalLines: 2,
      totalInUse: 2,
      totalPasses: 1,
      passes: [makePass(1, [job])],
      lines: [makeLine({ id: 1, pass: 1, jobKey: "p1:e10", name: "Lead boatbuilder" })],
    });
    serveWaiting(
      data,
      {
        "/api/open": {
          body: {
            kind: "document",
            link: "sosia:document/1",
            name: "resume-1.pdf",
            lines: ["Worked as Lead boatbuilder from 2020 to 2023."],
          },
        },
      },
      "mirror",
    );

    const { container } = render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    expect(await screen.findByText(/This twin is a copy of what GigRadar holds/)).toBeTruthy();
    expect(screen.getByText("Lead boatbuilder")).toBeTruthy();

    // Zero write controls and zero empty inline detail header bars on mirror.
    expect(screen.queryByRole("button", { name: /^Undo/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Take .* again/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Turn it back on" })).toBeNull();
    expect(container.querySelectorAll(".auto-detail-head").length).toBe(0);

    // Sources still unfold and open in SourcePanel.
    await userEvent.click(screen.getByRole("button", { name: "2 sources" }));
    const openPaper = await screen.findByRole("button", { name: /resume-1\.pdf/ });
    await userEvent.click(openPaper);
    expect(await screen.findByRole("complementary", { name: "Source" })).toBeTruthy();
  });

  it("Go on after stopping a stepped pass undo preserves pass scope and deduplicates kept lines", async () => {
    const job = makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 120 });
    const data = makeAutoLog({
      totalLines: 120,
      totalInUse: 120,
      totalPasses: 1,
      passes: [makePass(1, [job])],
      lines: [makeLine({ id: 1, pass: 1, jobKey: "p1:e10", name: "Lead boatbuilder" })],
    });

    const undoPayloads: Array<Record<string, unknown>> = [];
    const againPayloads: Array<Record<string, unknown>> = [];
    let calls = 0;
    let passInUse = 120;
    const gate: { release: (() => void) | null } = { release: null };
    const { fetch: baseFetch } = serveWaiting(() => ({
      body: makeAutoLog({
        ...data,
        totalInUse: passInUse,
        passes: [makePass(1, [makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 120, inUse: passInUse })], { accepted: 120, inUse: passInUse })],
      }),
    }));

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = new URL(String(input), "http://127.0.0.1:4000/");
        if (url.pathname === "/api/auto/undo") {
          calls += 1;
          undoPayloads.push(JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>);
          if (calls === 1) {
            await new Promise<void>((resolve) => {
              gate.release = resolve;
            });
            passInUse = 70;
            const res: AutoUndo = {
              undone: Array.from({ length: 49 }, (_, i) => i + 2),
              kept: [{ id: 1, name: "Lead boatbuilder", reason: "You said yes to it." }],
              left: 70,
              press: "p_1111111111111111:49:2-50:k:1",
              stopped: true,
            };
            return new Response(JSON.stringify(res), { status: 200, headers: { "Content-Type": "application/json" } });
          }
          passInUse = 1;
          const res: AutoUndo = {
            undone: Array.from({ length: 70 }, (_, i) => i + 51),
            kept: [{ id: 1, name: "Lead boatbuilder", reason: "You said yes to it." }],
            left: 0,
            press: "p_1111111111111111:119:2-120:k:1",
            stopped: false,
          };
          return new Response(JSON.stringify(res), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (url.pathname === "/api/auto/again") {
          againPayloads.push(JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>);
          return new Response(JSON.stringify({ taken: 119, leftOut: [], left: [], stopped: false }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return baseFetch(input, init);
      }),
    );

    render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Undo this pass" }));

    await waitFor(() => expect(calls).toBe(1));
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    gate.release?.();

    const goOnBtn = await screen.findByRole("button", { name: "Go on (70 left)" });
    await userEvent.click(goOnBtn);

    // Kept receipt deduplicates id=1 (1 stayed, not 2) and preserves pass scope!
    expect(await screen.findByRole("heading", { level: 3, name: "119 undone. 1 stayed, because you worked on it." })).toBeTruthy();
    expect(undoPayloads).toEqual([
      { pass: 1, limit: 50 },
      { pass: 1, limit: 50, press: "p_1111111111111111:49:2-50:k:1" },
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Take the 119 in again" }));
    await waitFor(() => expect(againPayloads).toEqual([{ press: "p_1111111111111111:119:2-120:k:1" }]));
  });

  it("Escape immediately from an open job button closes the inline job and restores focus to it", async () => {
    const job = makeJob({ key: "p1:e10", pass: 1, name: "Kestrel Boats", count: 2 });
    const data = makeAutoLog({
      totalLines: 2,
      totalInUse: 2,
      totalPasses: 1,
      passes: [makePass(1, [job])],
      lines: [
        makeLine({ id: 1, pass: 1, jobKey: "p1:e10", name: "Lead boatbuilder" }),
        makeLine({ id: 2, pass: 1, jobKey: "p1:e10", name: "Spar lamination" }),
      ],
    });
    serveWaiting(data);

    render(<Waiting tab="auto" onSessionEnded={() => {}} />);
    const jobBtn = await screen.findByRole("button", { name: "Kestrel Boats, 2 lines, at least 2 sources each" });
    expect(jobBtn.getAttribute("aria-expanded")).toBe("true");
    jobBtn.focus();
    fireEvent.keyDown(jobBtn, { key: "Escape" });

    await waitFor(() => expect(jobBtn.getAttribute("aria-expanded")).toBe("false"));
    expect(jobBtn).toBe(document.activeElement);
    expect(screen.queryByText("Lead boatbuilder")).toBeNull();
  });
});
