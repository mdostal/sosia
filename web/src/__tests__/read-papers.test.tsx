// Read my papers on Add, and the one-line reading notice on Home (rt-74, PANT-4869).
// Made-up people, firms and papers only.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReadingView } from "../api/reading.ts";
import { HomeReadingLine } from "../parts/ReadPapers.tsx";
import { readStopHeading } from "../parts/states.ts";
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

  it("renders before-start state with dynamic model label, source kinds, certificate paper statuses, the website's button and no pre-rt-103 buttons", async () => {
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

    // The website: its pages are found from here (rt-70), and one page is still added by its address
    expect(within(section).getByRole("button", { name: "Add another page by its address." })).toBeTruthy();
    expect(within(section).getByRole("button", { name: "Find more pages" })).toBeTruthy();
  });

  // With a model on this computer nothing is sent, so no sentence may say or suggest it; with one online the words stay.
  describe("says what is sent, and only what is sent (visual check of slice 2, finding 7)", () => {
    const HERE = { who: "the model on this computer", here: true, provider: "ollama", model: "made-up-small" };
    const ONLINE = { who: "your Claude", here: false, provider: "claude", model: "sonnet" };
    const receipt = { passesOpen: true, takenIn: 2, questions: 3, oneSource: 4 };
    const cases: Array<[string, Partial<ReadingView>]> = [
      ["before", {}],
      ["fresh", { state: "done", hasStarted: true, read: 3, left: 4 }],
      ["going", { state: "going", hasStarted: true, current: "cedar-notes.txt" }],
      ["limit", { state: "limit", hasStarted: true, read: 1, stopCode: "too_many", stopped: "Your plan's limit was reached. What was found is kept; Sosia will try again later or when you press Go on." }],
      ["offline", { hasStarted: true, read: 1, stopCode: "offline", stopped: "The model could not be reached." }],
      ["signed out", { hasStarted: true, read: 1, stopCode: "not_signed_in", stopped: "Sign in to your model first." }],
      ["not running", { hasStarted: true, read: 1, stopCode: "model_not_running", stopped: "The model is not running right now." }],
      ["stopped by the owner", { hasStarted: true, byOwner: true, read: 1 }],
      ["some not read", { hasStarted: true, stopCode: "incomplete", read: 3, left: 1, failed: [{ link: "sosia:document/4", name: "cedar-notes.txt", kind: "notes", reason: "The answer could not be used." }], receipt }],
      ["done", { state: "done", hasStarted: true, read: 4, left: 0, receipt }],
      ["nothing", { left: 0, goes: [] }],
    ];

    for (const [name, over] of cases) {
      it(`on this computer: ${name}`, async () => {
        const user = userEvent.setup();
        fakeServer(baseAddReplies(makeView({ model: HERE, ...over })));
        render(<Add onSessionEnded={() => {}} />);
        const section = await screen.findByRole("region", { name: "Read my papers" });
        await waitFor(() => expect(section.querySelector("#read-now")).not.toBeNull());
        const opener = within(section).queryAllByRole("button", { name: /^(See which papers|Which papers are read|See held papers)$/ })[0];
        if (opener) await user.click(opener);
        const words = section.textContent!.replace("Nothing is sent off this computer.", "");
        expect(words).not.toMatch(/\bsen[dt]\b|your plan|your Claude/i);
      });
    }

    it("on this computer: papers are read or held, not sent", async () => {
      const user = userEvent.setup();
      fakeServer(baseAddReplies(makeView({ model: HERE })));
      render(<Add onSessionEnded={() => {}} />);
      const section = await screen.findByRole("region", { name: "Read my papers" });
      expect(await within(section).findByText("4 papers will be read.")).toBeTruthy();
      expect(within(section).getByText("1 paper is held, not read.")).toBeTruthy();
      await user.click(within(section).getByRole("button", { name: "See which papers" }));
      expect(await within(section).findAllByText("Will be read")).toHaveLength(4);
    });

    it("online: the same papers are sent, and the card says to whom", async () => {
      const user = userEvent.setup();
      fakeServer(baseAddReplies(makeView({ model: ONLINE })));
      render(<Add onSessionEnded={() => {}} />);
      const section = await screen.findByRole("region", { name: "Read my papers" });
      expect(await within(section).findByText("4 papers will be sent.")).toBeTruthy();
      expect(within(section).getByText("1 paper is held, not sent.")).toBeTruthy();
      expect(section.textContent).toContain("Each paper goes to your Claude.");
      await user.click(within(section).getByRole("button", { name: "See which papers" }));
      expect(await within(section).findAllByText("Will be sent")).toHaveLength(4);
    });

    it("does not say that all waits for a yes while lines are taken in by themselves", async () => {
      fakeServer(baseAddReplies(makeView({ model: ONLINE, receipt })));
      render(<Add onSessionEnded={() => {}} />);
      const section = await screen.findByRole("region", { name: "Read my papers" });
      await within(section).findByText("4 papers will be sent.");
      expect(section.textContent).not.toContain("What is found waits for your yes");
    });

    it("says that Heimdall passes the papers on", async () => {
      fakeServer(baseAddReplies(makeView({ model: { who: "Heimdall", here: false, provider: "heimdall", model: "auto" } })));
      render(<Add onSessionEnded={() => {}} />);
      const section = await screen.findByRole("region", { name: "Read my papers" });
      await within(section).findByText("4 papers will be sent.");
      expect(section.textContent).toContain("Each paper goes through Heimdall to the company of whichever of your plans it picks.");
    });

    it("with nobody chosen it promises neither", async () => {
      fakeServer(baseAddReplies(makeView({ model: null })));
      render(<Add onSessionEnded={() => {}} />);
      const section = await screen.findByRole("region", { name: "Read my papers" });
      expect(await within(section).findByText("4 papers wait to be read.")).toBeTruthy();
      expect(within(section).getByText("1 paper is held, not read.")).toBeTruthy();
    });

    it("a limit names the button that stands there", async () => {
      fakeServer(baseAddReplies(makeView({ state: "limit", hasStarted: true, read: 1, stopCode: "too_many", model: ONLINE, stopped: "Your plan's limit was reached. What was found is kept; Sosia will try again later or when you press Go on." })));
      render(<Add onSessionEnded={() => {}} />);
      expect(await screen.findByText("Your plan's limit was reached. What was found is kept. Sosia tries again later by itself.")).toBeTruthy();
      expect(screen.queryByText(/press Go on/)).toBeNull();
    });

    it("a stop is named with a capital, and an unknown model is not called 'not running'", () => {
      expect(readStopHeading("model_not_running", HERE.who)).toBe("The model on this computer is not running");
      expect(readStopHeading("unknown_model", ONLINE.who)).toBe("Reading stopped");
    });
  });

  describe("lists nothing that is zero at the end (finding 16)", () => {
    const end = (receipt: ReadingView["receipt"]): Partial<ReadingView> => ({ state: "done", hasStarted: true, read: 4, left: 0, receipt });

    it("on Add", async () => {
      fakeServer(baseAddReplies(makeView(end({ passesOpen: true, takenIn: 0, questions: 0, oneSource: 4 }))));
      render(<Add onSessionEnded={() => {}} />);
      await screen.findByRole("heading", { name: "All 4 papers are read" });
      const section = screen.getByRole("region", { name: "Read my papers" });
      expect([...section.querySelectorAll(".receipt a")].map((a) => a.textContent)).toEqual(["4 facts with one source so far"]);
      expect(within(section).getByText("Nothing asks for you.")).toBeTruthy();
    });

    it("on Add with nothing at all", async () => {
      fakeServer(baseAddReplies(makeView(end({ passesOpen: true, takenIn: 0, questions: 0, oneSource: 0 }))));
      render(<Add onSessionEnded={() => {}} />);
      await screen.findByRole("heading", { name: "All 4 papers are read" });
      expect(document.querySelector(".receipt")).toBeNull();
      expect(screen.getByText("Nothing asks for you.")).toBeTruthy();
    });

    it("on Home", async () => {
      fakeServer({ "/api/reading": { body: makeView(end({ passesOpen: true, takenIn: 0, questions: 0, oneSource: 0 })) } });
      render(<HomeReadingLine onSessionEnded={() => {}} />);
      const region = await screen.findByRole("region", { name: "Reading finished" });
      expect(region.querySelector("p")!.textContent).toBe("Finished reading your papers. Nothing asks for you.");
      expect(region.textContent).not.toMatch(/\b0\b/);
    });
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
    expect((await screen.findByRole("link", { name: /14\s*lines taken in automatically/i })).getAttribute("href")).toBe("#/waiting?tab=auto");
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
          return {
            body: {
              ok: true,
              document: 5,
              suggestions: [],
              ties: 0,
              dropped: 0,
              repeats: 0,
              unreadable: 0,
              asked: 0,
            },
          };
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
    expect(await screen.findByRole("button", { name: "Read" })).toBeTruthy();

    // Escape closes the list and returns focus to opener button
    underHeading.focus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Which papers are read" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(seeFailed));
  });

  it("shows D79 error alert (with Shape, role=alert, Nothing was changed, Try again) when close-version read returns HTTP 200 { ok: false, error }", async () => {
    const user = userEvent.setup();
    let attempt = 0;
    fakeServer(
      baseAddReplies(makeView(), {
        "/api/documents/5/read": () => {
          attempt += 1;
          if (attempt === 1) {
            return {
              status: 200,
              body: { ok: false, error: { code: "no_model", message: "No model is chosen yet." } },
            };
          }
          return {
            status: 200,
            body: { ok: true, document: 5, suggestions: [], ties: 0, dropped: 0, repeats: 0, unreadable: 0, asked: 0 },
          };
        },
      }),
    );

    render(<Add onSessionEnded={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "See close versions" }));
    await user.click(await screen.findByRole("button", { name: "Read this one" }));

    const under = document.getElementById("under")!;
    const alert = await within(under).findByRole("alert");
    expect(alert.querySelector("svg.mark-shape")).not.toBeNull();
    expect(alert.textContent).toContain("No model is chosen yet.");
    expect(alert.textContent).toContain("Nothing was changed.");
    // Must NOT mark the close version as Read on { ok: false }
    expect(within(under).queryByRole("button", { name: "Read" })).toBeNull();
    expect(within(under).getByRole("button", { name: "Read this one" })).toBeTruthy();

    // Retry via Try again succeeds
    await user.click(within(alert).getByRole("button", { name: /Try again/i }));
    await waitFor(() => expect(attempt).toBe(2));
    expect(await within(under).findByRole("button", { name: "Read" })).toBeTruthy();
  });

  it("keeps row mounted and focused on Hold in Going and Release in Held, updates Going (N), and shows PaperHoldNotSaved on failure", async () => {
    const user = userEvent.setup();
    let view = makeView({
      read: 100,
      left: 2,
      goes: [
        { link: "sosia:document/1", name: "nadia-resume-2025.pdf", kind: "resumes", read: false },
        { link: "sosia:document/2", name: "about-page.html", kind: "site", read: false },
      ],
    });
    let failHold = false;
    let failRelease = false;

    fakeServer(
      baseAddReplies(() => view, {
        "/api/papers/hold": () => {
          if (failHold) return { status: 500, body: { error: { code: "internal", message: "Disk full" } } };
          view = {
            ...view,
            left: 1,
            held: 2,
            goes: [{ link: "sosia:document/2", name: "about-page.html", kind: "site", read: false }],
          };
          return { body: { document: "sosia:document/1", held: "owner" } };
        },
        "/api/papers/release": () => {
          if (failRelease) return { status: 500, body: { error: { code: "internal", message: "Disk full" } } };
          return { body: { document: "sosia:document/9", held: null } };
        },
      }),
    );

    render(<Add onSessionEnded={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "See which papers" }));

    const under = document.getElementById("under")!;
    // Going (N) excludes the 100 already-read papers
    expect(within(under).getByRole("button", { name: "Going (2)" })).toBeTruthy();

    // Fail hold first -> renders PaperHoldNotSaved in Going tab
    failHold = true;
    const holdBtn = within(under).getByRole("button", { name: "Hold this paper: nadia-resume-2025.pdf" });
    await user.click(holdBtn);
    expect(await within(under).findByText(/Not saved\./)).toBeTruthy();
    expect(within(under).getByText(/It is not held, and nothing was changed\./)).toBeTruthy();
    expect(within(under).getByRole("button", { name: /Try again: hold this paper: nadia-resume-2025\.pdf/i })).toBeTruthy();

    // Succeed hold -> row stays mounted in place with "Let it go" focused, while Going (1) drops at once
    failHold = false;
    holdBtn.focus();
    await user.click(holdBtn);
    await waitFor(() => expect(within(under).getByRole("button", { name: "Going (1)" })).toBeTruthy());
    const letGoBtn = within(under).getByRole("button", { name: "Let it go: nadia-resume-2025.pdf" });
    expect(document.activeElement).toBe(letGoBtn);
    expect(under.contains(document.activeElement)).toBe(true);

    // Switch to Held tab: fail release -> renders PaperHoldNotSaved in Held tab
    await user.click(within(under).getByRole("button", { name: /^Held \(/i }));
    failRelease = true;
    const releaseBtn = await within(under).findByRole("button", { name: "Let it go: clinic-visit.pdf" });
    await user.click(releaseBtn);
    expect(await within(under).findByText(/Not saved\./)).toBeTruthy();
    expect(within(under).getByText(/It is still held, and nothing was changed\./)).toBeTruthy();

    // Succeed release -> row stays in Held tab with "Hold this paper" focused
    failRelease = false;
    releaseBtn.focus();
    await user.click(releaseBtn);
    const reholdBtn = await within(under).findByRole("button", { name: "Hold this paper: clinic-visit.pdf" });
    expect(within(under).getByText(/Let go\. Your twin may use it again\./)).toBeTruthy();
    expect(document.activeElement).toBe(reholdBtn);
    expect(under.contains(document.activeElement)).toBe(true);
  });

  it("ignores Stop pressed within 400ms of Start and honors Stop after 400ms", async () => {
    const user = userEvent.setup();
    let current = makeView({ left: 3, read: 0 });
    const calls: string[] = [];

    fakeServer(
      baseAddReplies(() => current, {
        "/api/reading/start": () => {
          calls.push("start");
          current = makeView({ state: "going", hasStarted: true, left: 3, read: 0, current: "nadia-resume-2025.pdf" });
          return { body: { state: "going", byOwner: false, read: 0, left: 3, held: 1, close: 1, msPerPaper: null, stopped: null } };
        },
        "/api/reading/stop": () => {
          calls.push("stop");
          current = makeView({ state: "stopped", byOwner: true, hasStarted: true, left: 3, read: 0 });
          return { body: { state: "stopped", byOwner: true, read: 0, left: 3, held: 1, close: 1, msPerPaper: null, stopped: null } };
        },
      }),
    );

    render(<Add onSessionEnded={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Read my papers" }));
    const stopBtn = (await screen.findAllByRole("button", { name: "Stop" }))[0]!;

    // Immediate Stop within 400ms cooldown must be ignored
    await user.click(stopBtn);
    expect(calls).toEqual(["start"]);
    expect(screen.getByText("Reading nadia-resume-2025.pdf")).toBeTruthy();

    // After 400ms cooldown, Stop succeeds
    await new Promise((r) => setTimeout(r, 420));
    await user.click(stopBtn);
    await waitFor(() => expect(calls).toEqual(["start", "stop"]));
    expect(await screen.findByRole("heading", { name: /Stopped at paper/ })).toBeTruthy();
  });

  it("follows D79 error contract on load failure, Start failure, and Stop failure", async () => {
    const user = userEvent.setup();
    let failLoad = true;
    let failStart = true;
    let failStop = true;
    let current = makeView({ left: 3, read: 0 });

    fakeServer(
      baseAddReplies(() => current, {
        "/api/reading": () =>
          failLoad
            ? { status: 500, body: { error: { code: "bad_state", message: "The paper index is busy." } } }
            : { body: current },
        "/api/reading/start": () => {
          if (failStart) return { status: 500, body: { error: { code: "busy", message: "Another task is running." } } };
          current = makeView({ state: "going", hasStarted: true, left: 3, read: 0, current: "nadia-resume-2025.pdf" });
          return { body: { state: "going", byOwner: false, read: 0, left: 3, held: 1, close: 1, msPerPaper: null, stopped: null } };
        },
        "/api/reading/stop": () => {
          if (failStop) return { status: 500, body: { error: { code: "internal", message: "Boom" } } };
          current = makeView({ state: "stopped", byOwner: true, hasStarted: true, left: 3, read: 0 });
          return { body: { state: "stopped", byOwner: true, read: 0, left: 3, held: 1, close: 1, msPerPaper: null, stopped: null } };
        },
      }),
    );

    render(<Add onSessionEnded={() => {}} />);
    const section = await screen.findByRole("region", { name: "Read my papers" });

    // Load failure: role="alert", Shape tone="no", what happened, "Nothing was changed.", Try again
    await waitFor(() => expect(section.querySelector(".now[role='alert']")).not.toBeNull());
    const loadAlert = section.querySelector<HTMLElement>(".now[role='alert']")!;
    expect(loadAlert.querySelector("svg.mark-shape")).not.toBeNull();
    expect(loadAlert.textContent).toContain("Sosia could not look at your papers.");
    expect(loadAlert.textContent).toContain("The paper index is busy.");
    expect(loadAlert.textContent).toContain("Nothing was changed.");

    // Try again recovers load
    failLoad = false;
    await user.click(within(loadAlert).getByRole("button", { name: "Try again" }));
    const startBtn = await within(section).findByRole("button", { name: "Read my papers" });

    // Start failure: role="alert", Shape tone="no", what happened, "Nothing was sent, and nothing was changed.", Try again
    await user.click(startBtn);
    await waitFor(() => expect(section.querySelector(".now .nosave[role='alert']")).not.toBeNull());
    const startAlert = section.querySelector<HTMLElement>(".now .nosave[role='alert']")!;
    expect(startAlert.querySelector("svg.mark-shape")).not.toBeNull();
    expect(startAlert.textContent).toContain("The reading did not start.");
    expect(startAlert.textContent).toContain("Another task is running.");
    expect(startAlert.textContent).toContain("Nothing was sent, and nothing was changed.");

    // Try again starts reading
    failStart = false;
    await user.click(within(startAlert).getByRole("button", { name: "Try again" }));
    const stopBtn = (await within(section).findAllByRole("button", { name: "Stop" }))[0]!;

    // Stop failure (after 400ms cooldown): role="alert", Shape tone="no", "It is still reading", "Nothing was changed.", Try again
    await new Promise((r) => setTimeout(r, 420));
    await user.click(stopBtn);
    await waitFor(() => expect(section.querySelector(".now .nosave[role='alert']")).not.toBeNull());
    const stopAlert = section.querySelector<HTMLElement>(".now .nosave[role='alert']")!;
    expect(stopAlert.querySelector("svg.mark-shape")).not.toBeNull();
    expect(stopAlert.textContent).toContain("Not stopped.");
    expect(stopAlert.textContent).toContain("It is still reading. Nothing was changed.");

    // Try again stops reading
    failStop = false;
    await user.click(within(stopAlert).getByRole("button", { name: "Try again" }));
    expect(await within(section).findByRole("heading", { name: /Stopped at paper/ })).toBeTruthy();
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
    expect(region.classList.contains("mo-appear")).toBe(false);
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

  it("shows finished receipt on Home (omitting takenIn while passes shut) without mo-appear until closed", async () => {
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
    expect(region.classList.contains("mo-appear")).toBe(false);
    expect(within(region).queryByText(/taken in|0 lines/i)).toBeNull();
    expect(within(region).getByRole("link", { name: "4 open questions" }).getAttribute("href")).toBe("#/waiting");
    expect(within(region).getByRole("link", { name: "11 facts with one source" }).getAttribute("href")).toBe("#/record?view=facts&sort=proof");

    await user.click(within(region).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Reading finished" })).toBeNull();
  });

  it("links Home finished receipt taken-in count directly to #/waiting?tab=auto when passes are open", async () => {
    fakeServer({
      "/api/reading": {
        body: makeView({
          state: "done",
          hasStarted: true,
          read: 9,
          left: 0,
          receipt: { passesOpen: true, takenIn: 14, questions: 4, oneSource: 11 },
        }),
      },
    });
    render(<HomeReadingLine onSessionEnded={() => {}} />);
    const region = await screen.findByRole("region", { name: "Reading finished" });
    expect(within(region).getByRole("link", { name: "14 lines taken in" }).getAttribute("href")).toBe("#/waiting?tab=auto");
    expect(within(region).getByRole("link", { name: "4 open questions" }).getAttribute("href")).toBe("#/waiting");
    expect(within(region).getByRole("link", { name: "11 facts with one source" }).getAttribute("href")).toBe("#/record?view=facts&sort=proof");
  });

  it("never puts mo-appear on .athome in pass, limit, or stopped-error states", async () => {
    for (const view of [
      makeView({ state: "done", followOn: true, hasStarted: true, read: 4, left: 0 }),
      makeView({ state: "limit", hasStarted: true, read: 2, left: 2, stopCode: "too_many" }),
      makeView({ state: "stopped", byOwner: false, hasStarted: true, read: 2, left: 2, stopCode: "offline" }),
    ]) {
      fakeServer({ "/api/reading": { body: view } });
      const { unmount } = render(<HomeReadingLine onSessionEnded={() => {}} />);
      const region = await screen.findByRole("region", { name: "Reading your papers" });
      expect(region.classList.contains("mo-appear")).toBe(false);
      unmount();
    }
  });
});
