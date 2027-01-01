// Read my papers on Add, and the one-line reading notice on Home (rt-74, PANT-4869).
// Made-up people, firms and papers only.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReadingView } from "../api/reading.ts";
import { HomeReadingLine } from "../parts/ReadPapers.tsx";
import { readRoute } from "../route.ts";
import { Add } from "../screens/Add.tsx";
import { fakeServer } from "./fake-server.ts";

beforeEach(() => {
  sessionStorage.setItem("sosia-key", "test-key");
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

function makeView(overrides: Partial<ReadingView> = {}): ReadingView {
  return {
    state: "stopped",
    byOwner: false,
    read: 0,
    left: 4,
    held: 1,
    close: 1,
    msPerPaper: null,
    stopped: null,
    mode: "own",
    hasStarted: false,
    restarted: false,
    stopCode: null,
    nextRetryAt: null,
    followOn: false,
    runBase: 0,
    unlooked: 0,
    look: { going: false, looked: 6, all: 6 },
    model: { who: "your Claude", here: false, provider: "claude", model: "sonnet" },
    current: null,
    found: { jobs: 0, tech: 0 },
    receipt: { passesOpen: false, takenIn: null, questions: 7, oneSource: 12 },
    kinds: [
      { id: "resumes", in: 2, read: 0, notRead: 1, held: 0, close: 1 },
      { id: "linkedin", in: 3, read: 3, notRead: 0, held: 0, close: 0, byLine: true },
      { id: "site", in: 2, read: 0, notRead: 2, held: 0, close: 0 },
      {
        id: "certificates",
        in: 0,
        read: 0,
        notRead: 0,
        held: 0,
        close: 0,
        missingPapers: [
          { name: "Harbour safety", held: false },
          { name: "Kiln inspection", held: true },
        ],
      },
      { id: "said", in: 0, read: 0, notRead: 0, held: 0, close: 0 },
      { id: "notes", in: 2, read: 0, notRead: 1, held: 1, close: 0 },
    ],
    goes: [
      { link: "sosia:document/1", name: "nadia-resume-2025.pdf", kind: "resumes", read: false },
      { link: "sosia:document/2", name: "about-page.html", kind: "site", read: false },
      { link: "sosia:document/3", name: "projects-page.html", kind: "site", read: false },
      { link: "sosia:document/4", name: "cedar-notes.txt", kind: "notes", read: false },
    ],
    closeVersions: [
      { link: "sosia:document/5", name: "nadia-resume-short.pdf", kind: "resumes", closeOf: "nadia-resume-2025.pdf" },
    ],
    failed: [],
    ...overrides,
  };
}

function baseAddReplies(view: ReadingView | (() => ReadingView), extra: Record<string, any> = {}) {
  const getView = typeof view === "function" ? view : () => view;
  return {
    "/api/status": { body: { twin: { mode: getView().mode } } },
    "/api/intake": { body: { folders: [], refuse: [] } },
    "/api/added": { body: { items: [] } },
    "/api/papers/held": {
      body: {
        look: { going: false, looked: 6, all: 6 },
        held: 1,
        items: [{ link: "sosia:document/9", name: "clinic-visit.pdf", state: "held", by: "words", reason: "health" }],
        next: null,
      },
    },
    "/api/reading": () => ({ body: getView() }),
    ...extra,
  };
}

describe("Read my papers on Add (rt-74)", () => {
  it("parses #/add?read=1 route", () => {
    expect(readRoute("#/add?read=1")).toEqual({ screen: "add", read: true });
    expect(readRoute("#/add")).toEqual({ screen: "add" });
  });

  it("renders before-start state with dynamic model label, source kinds, certificate paper statuses, and no pre-rt-70/rt-103 buttons", async () => {
    const view = makeView({
      model: { who: "the model on this computer", here: true, provider: "ollama", model: "llama3" },
    });
    fakeServer(baseAddReplies(view));
    render(<Add onSessionEnded={() => {}} />);

    const section = await screen.findByRole("region", { name: "Read my papers" });
    expect(within(section).getByText(/Nothing is sent off this computer/i)).toBeTruthy();
    expect(within(section).getByText(/the model on this computer/i)).toBeTruthy();
    expect(within(section).queryByText(/your Claude/i)).toBeNull();

    // Certificate paper statuses via paperOf: missing vs held (never "type it in", never leaks held name)
    expect(within(section).getByText(/Harbour safety/)).toBeTruthy();
    expect(within(section).getByText(/The certificate itself is not on file\./)).toBeTruthy();
    expect(within(section).getByRole("button", { name: "Add the paper" })).toBeTruthy();
    expect(within(section).queryByText(/type it in/i)).toBeNull();
    expect(within(section).getByText(/Kiln inspection/)).toBeTruthy();
    expect(within(section).getByText(/held, not shown/)).toBeTruthy();

    // Website note before rt-70: no "Find its pages" button
    expect(within(section).getByRole("button", { name: "Add another page by its address." })).toBeTruthy();
    expect(within(section).queryByText(/Find its pages|Find more pages/i)).toBeNull();
  });

  it("shows Choose a model before reading when no model is saved", async () => {
    fakeServer(baseAddReplies(makeView({ model: null })));
    render(<Add onSessionEnded={() => {}} />);

    const section = await screen.findByRole("region", { name: "Read my papers" });
    expect(within(section).getByRole("heading", { name: "Choose a model before reading" })).toBeTruthy();
    expect(within(section).getByRole("link", { name: "Choose a model" }).getAttribute("href")).toBe("#/settings");
    expect(within(section).queryByRole("button", { name: "Read my papers" })).toBeNull();
  });

  it("moves focus from Read my papers -> Stop -> Go on, and hides time-left when fewer than 5 papers", async () => {
    const user = userEvent.setup();
    let current = makeView({ left: 3, read: 0, msPerPaper: null });
    const calls: string[] = [];

    fakeServer(
      baseAddReplies(() => current, {
        "/api/reading/start": () => {
          calls.push("start");
          current = makeView({
            state: "going",
            hasStarted: true,
            left: 3,
            read: 0,
            current: "nadia-resume-2025.pdf",
            msPerPaper: null,
          });
          return {
            body: { state: "going", byOwner: false, read: 0, left: 3, held: 1, close: 1, msPerPaper: null, stopped: null },
          };
        },
        "/api/reading/stop": () => {
          calls.push("stop");
          current = makeView({
            state: "stopped",
            byOwner: true,
            hasStarted: true,
            left: 2,
            read: 1,
            msPerPaper: null,
          });
          return {
            body: { state: "stopped", byOwner: true, read: 1, left: 2, held: 1, close: 1, msPerPaper: null, stopped: null },
          };
        },
      }),
    );

    render(<Add onSessionEnded={() => {}} />);
    const startBtn = await screen.findByRole("button", { name: "Read my papers" });
    await user.click(startBtn);

    const stopBtns = await screen.findAllByRole("button", { name: "Stop" });
    const stopBtn = stopBtns[0]!;
    expect(calls).toEqual(["start"]);
    expect(screen.getByText("Reading nadia-resume-2025.pdf")).toBeTruthy();
    // Fewer than 5 papers: no time-left message at all
    expect(screen.queryByText(/after five papers|minutes left|minute left/i)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(stopBtn));

    // Wait past 400ms cooldown before stopping
    await new Promise((r) => setTimeout(r, 420));
    await user.click(stopBtn);

    const goOnBtns = await screen.findAllByRole("button", { name: "Go on" });
    const goOnBtn = goOnBtns[0]!;
    expect(calls).toEqual(["start", "stop"]);
    await waitFor(() => expect(document.activeElement).toBe(goOnBtn));
  });

  it("shows time-left note at >=5 papers before measurement, time estimate after measurement, and restart note when auto-resumed", async () => {
    const view5 = makeView({
      state: "going",
      hasStarted: true,
      restarted: true,
      read: 2,
      left: 8,
      msPerPaper: null,
      current: "cedar-notes.txt",
    });
    fakeServer(baseAddReplies(view5));
    const { unmount } = render(<Add onSessionEnded={() => {}} />);

    expect(await screen.findByText("Went on by itself after Sosia restarted.")).toBeTruthy();
    expect(screen.getByText("How long it takes can be said after five papers.")).toBeTruthy();
    unmount();

    const viewMeasured = makeView({
      state: "going",
      hasStarted: true,
      read: 6,
      left: 10,
      msPerPaper: 30_000,
      current: "cedar-notes.txt",
    });
    fakeServer(baseAddReplies(viewMeasured));
    render(<Add onSessionEnded={() => {}} />);
    expect(await screen.findByText("About 5 minutes left")).toBeTruthy();
  });

  it("omits automatic taken-in lines from receipt while passes are shut (never '0 lines'), and shows them when passes are open", async () => {
    fakeServer(
      baseAddReplies(
        makeView({
          state: "done",
          hasStarted: true,
          read: 12,
          left: 0,
          receipt: { passesOpen: false, takenIn: null, questions: 5, oneSource: 9 },
        }),
      ),
    );
    const { unmount } = render(<Add onSessionEnded={() => {}} />);

    expect(await screen.findByRole("heading", { name: "All 12 papers are read" })).toBeTruthy();
    expect(screen.queryByText(/taken in automatically|0 lines/i)).toBeNull();
    expect(screen.getByRole("link", { name: /5\s*open questions waiting for you/i }).getAttribute("href")).toBe("#/waiting");
    expect(screen.getByRole("link", { name: /9\s*facts with one source so far/i }).getAttribute("href")).toBe("#/record?view=facts&sort=proof");
    expect(screen.getByText(/What was found waits with \?/)).toBeTruthy();
    unmount();

    fakeServer(
      baseAddReplies(
        makeView({
          state: "done",
          hasStarted: true,
          read: 12,
          left: 0,
          receipt: { passesOpen: true, takenIn: 14, questions: 5, oneSource: 9 },
        }),
      ),
    );
    render(<Add onSessionEnded={() => {}} />);
    expect((await screen.findByRole("link", { name: /14\s*lines taken in automatically/i })).getAttribute("href")).toBe("#/record?view=facts&only=not-yet");
  });

  it("renders rate-limit waiting state with Try now and Stop, and lets the owner hold a paper from the Going tab", async () => {
    const user = userEvent.setup();
    let heldPosted = 0;
    let tryNowPosted = 0;
    const limitView = makeView({
      state: "limit",
      hasStarted: true,
      read: 2,
      left: 2,
      stopCode: "too_many",
      nextRetryAt: "2027-01-01T15:30:00Z",
    });
    fakeServer(
      baseAddReplies(limitView, {
        "/api/reading/start": () => {
          tryNowPosted += 1;
          return { status: 202, body: { state: "going", byOwner: false } };
        },
        "/api/papers/hold": () => {
          heldPosted += 1;
          return { body: { document: "sosia:document/1", state: "held" } };
        },
      }),
    );

    render(<Add onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { name: /Waiting for your Claude/i })).toBeTruthy();
    expect(screen.getByText(/Next try around/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Try now" }));
    await waitFor(() => expect(tryNowPosted).toBe(1));

    await user.click(screen.getByRole("button", { name: "Which papers are read" }));
    const holdButtons = await screen.findAllByRole("button", { name: /^Hold/i });
    await user.click(holdButtons[0]!);
    await waitFor(() => expect(heldPosted).toBe(1));
  });

  it("renders rate-limit waiting, failed papers with retry, close-version single read, and Escape closing the paper list", async () => {
    const user = userEvent.setup();
    const readOneCalls: string[] = [];
    const view = makeView({
      state: "stopped",
      byOwner: false,
      hasStarted: true,
      stopCode: "incomplete",
      read: 3,
      left: 1,
      failed: [{ link: "sosia:document/4", name: "cedar-notes.txt", kind: "notes", reason: "The answer could not be used." }],
    });
    fakeServer(
      baseAddReplies(view, {
        "/api/documents/5/read": () => {
          readOneCalls.push("doc-5");
          return { body: { document: "sosia:document/5", suggested: 1, repeats: 0, dropped: 0, unreadable: 0 } };
        },
      }),
    );

    render(<Add onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Finished: 3 of 4 papers are read" })).toBeTruthy();
    const seeFailed = screen.getByRole("button", { name: "See which ones" });
    await user.click(seeFailed);

    const underHeading = await screen.findByRole("heading", { name: "Which papers are read" });
    expect(screen.getByText("The answer could not be used.")).toBeTruthy();

    // Switch to Close versions tab and read one close version by itself
    await user.click(screen.getByRole("button", { name: /Close versions/i }));
    expect(screen.getByText(/Offered, not read\. Close to nadia-resume-2025\.pdf, which is longer\./)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Read this one" }));
    await waitFor(() => expect(readOneCalls).toEqual(["doc-5"]));

    // Escape closes the list and returns focus to opener button
    underHeading.focus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Which papers are read" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(seeFailed));
  });

  it("renders mirror notice without reading or holding actions", async () => {
    fakeServer(baseAddReplies(makeView({ mode: "mirror" })));
    render(<Add onSessionEnded={() => {}} />);

    const section = await screen.findByRole("region", { name: "Read my papers" });
    expect(within(section).getByRole("heading", { name: "Your twin is a copy from GigRadar." })).toBeTruthy();
    expect(within(section).queryByRole("button", { name: "Read my papers" })).toBeNull();
    expect(within(section).queryByRole("button", { name: "Add" })).toBeNull();
  });
});

describe("HomeReadingLine (rt-74)", () => {
  it("shows running status linking to #/add?read=1, and hides when stopped by owner or before starting", async () => {
    fakeServer({
      "/api/reading": { body: makeView({ state: "going", hasStarted: true, read: 2, left: 6, msPerPaper: 60_000 }) },
    });
    const { unmount } = render(<HomeReadingLine onSessionEnded={() => {}} />);
    const region = await screen.findByRole("region", { name: "Reading your papers" });
    expect(within(region).getByText(/Reading your papers — 2 of 8/)).toBeTruthy();
    expect(within(region).getByRole("link", { name: "See reading" }).getAttribute("href")).toBe("#/add?read=1");
    unmount();

    fakeServer({
      "/api/reading": { body: makeView({ state: "stopped", byOwner: true, hasStarted: true, read: 2, left: 6 }) },
    });
    const { container } = render(<HomeReadingLine onSessionEnded={() => {}} />);
    await new Promise((r) => setTimeout(r, 30));
    expect(container.textContent).toBe("");
  });

  it("shows finished receipt on Home (omitting takenIn while passes shut) until closed", async () => {
    const user = userEvent.setup();
    fakeServer({
      "/api/reading": {
        body: makeView({
          state: "done",
          hasStarted: true,
          read: 9,
          left: 0,
          receipt: { passesOpen: false, takenIn: null, questions: 4, oneSource: 11 },
        }),
      },
    });
    render(<HomeReadingLine onSessionEnded={() => {}} />);
    const region = await screen.findByRole("region", { name: "Reading finished" });
    expect(within(region).queryByText(/taken in|0 lines/i)).toBeNull();
    expect(within(region).getByRole("link", { name: "4 open questions" }).getAttribute("href")).toBe("#/waiting");
    expect(within(region).getByRole("link", { name: "11 facts with one source" }).getAttribute("href")).toBe("#/record?view=facts&sort=proof");

    await user.click(within(region).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Reading finished" })).toBeNull();
  });
});
