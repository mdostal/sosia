// Holding a paper on Add and on the opened paper (story rt-55, brief I).
// Every person, firm and paper here is made up.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { HeldPaperItem, HeldPapersAnswer, Hold } from "../api/papers.ts";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { Add } from "../screens/Add.tsx";
import { fakeServer } from "./fake-server.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  location.hash = "";
});

const NO_FOLDERS = { body: { folders: [], refuse: [] } };
const OWN_STATUS = { body: { twin: { mode: "own" } } };
const MIRROR_STATUS = { body: { twin: { mode: "mirror" } } };
const FREE: Hold = { state: "free", by: "words", reason: null };
const UNLOOKED: Hold = { state: "not_looked_at", by: null, reason: null };
const BY_OWNER: Hold = { state: "held", by: "owner", reason: "owner" };
const BY_WORDS = (reason: "health" | "legal" | "tax" | "someone_else" | "unsure"): Hold => ({
  state: "held",
  by: "words",
  reason,
});

function doc(id: number, name: string | null, hold: Hold = FREE, extra: Record<string, unknown> = {}) {
  const held = hold.state === "held" ? (hold.by === "owner" ? "held by the owner" : "may be private") : null;
  return {
    kind: "document",
    link: `sosia:document/${id}`,
    id,
    name: held === null ? name : null,
    addedAt: "2026-07-01T10:00:00.000Z",
    note: null,
    lineCount: 12,
    held,
    hold,
    suggestions: { waiting: 0, kept: 0 },
    onTheMap: [],
    ...extra,
  };
}

function heldItem(id: number, name: string, hold: Hold): HeldPaperItem {
  return { link: `sosia:document/${id}`, name, ...hold };
}

function heldAnswer(items: HeldPaperItem[], overrides: Partial<HeldPapersAnswer> = {}): HeldPapersAnswer {
  return {
    look: { going: false, looked: 10, all: 10 },
    held: items.length,
    items,
    next: null,
    ...overrides,
  };
}

describe("Paper hold on Add (rt-55)", () => {
  it("holds timetable-notes.txt: says You held it, hides Read it for me and Read and mark, keeps focus on Let it go, updates count", async () => {
    const { calls } = fakeServer({
      "/api/status": OWN_STATUS,
      "/api/intake": NO_FOLDERS,
      "/api/papers/held": { body: heldAnswer([]) },
      "/api/added": { body: { items: [doc(3, "timetable-notes.txt", FREE)] } },
      "/api/papers/hold": { body: { link: "sosia:document/3", held: "held by the owner" } },
    });

    render(<Add onSessionEnded={() => {}} />);
    const holdBtn = await screen.findByRole("button", { name: "Hold this paper: timetable-notes.txt" });
    expect(screen.getByRole("button", { name: "Read it for me" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Read and mark" })).toBeTruthy();

    await userEvent.click(holdBtn);

    const letGoBtn = await screen.findByRole("button", { name: "Let it go: timetable-notes.txt" });
    expect(document.activeElement).toBe(letGoBtn);
    expect(screen.getByText("You held it.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Read it for me" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Read and mark" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Held papers, 1" })).toBeTruthy();
    expect(calls.some((c) => c.init.method === "POST" && c.url.pathname === "/api/papers/hold")).toBe(true);
  });

  it("shows not_looked_at without Read it for me, allows holding immediately, and shows each word-hold reason in Brief I words", async () => {
    fakeServer({
      "/api/status": OWN_STATUS,
      "/api/intake": NO_FOLDERS,
      "/api/papers/held": {
        body: heldAnswer([
          heldItem(11, "old-resume.docx", BY_WORDS("unsure")),
          heldItem(12, "reference-for-robin-vale.docx", BY_WORDS("someone_else")),
          heldItem(13, "year-end-form-2025.pdf", BY_WORDS("tax")),
          heldItem(14, "ideas-for-the-shop.txt", BY_OWNER),
        ]),
      },
      "/api/added": {
        body: {
          items: [
            doc(10, "offer-letter.txt", UNLOOKED),
            doc(13, null, BY_WORDS("tax")),
          ],
        },
      },
    });

    render(<Add onSessionEnded={() => {}} />);

    // Held papers list shows each reason without quoting paper text.
    const heldList = await screen.findByRole("list", { name: /Held papers, 4/ });
    expect(within(heldList).getByText("Sosia is not sure, so it is held.")).toBeTruthy();
    expect(within(heldList).getByText("It seems to be about someone else.")).toBeTruthy();
    expect(within(heldList).getByText("It looks like health, legal or tax.")).toBeTruthy();
    expect(within(heldList).getByText("You held it.")).toBeTruthy();

    // Added lately: unlooked paper shows "Not looked at yet", keeps "Read and mark" and "Hold this paper", hides "Read it for me".
    const lately = screen.getByRole("list", { name: "Added lately" });
    const unlookedRow = within(lately).getByText("offer-letter.txt").closest("li")!;
    expect(within(unlookedRow).getByText("Not looked at yet")).toBeTruthy();
    expect(within(unlookedRow).getByRole("button", { name: "Hold this paper: offer-letter.txt" })).toBeTruthy();
    expect(within(unlookedRow).getByRole("button", { name: "Read and mark" })).toBeTruthy();
    expect(within(unlookedRow).queryByRole("button", { name: "Read it for me" })).toBeNull();

    // Held paper under Added lately shows Held pill + brief I tax reason and no Read it for me.
    const taxRow = within(lately).getByText("year-end-form-2025.pdf").closest("li")!;
    expect(within(taxRow).getByText("Held")).toBeTruthy();
    expect(within(taxRow).getByText("It looks like health, legal or tax.")).toBeTruthy();
    expect(within(taxRow).queryByRole("button", { name: "Read it for me" })).toBeNull();
  });

  it("shows first look going (38 of 142) and look stopped", async () => {
    fakeServer({
      "/api/status": OWN_STATUS,
      "/api/intake": NO_FOLDERS,
      "/api/papers/held": {
        body: heldAnswer([heldItem(20, "scan-004.txt", BY_WORDS("health"))], {
          held: 3,
          look: { going: true, looked: 38, all: 142 },
        }),
      },
      "/api/added": { body: { items: [] } },
    });

    const view = render(<Add onSessionEnded={() => {}} />);
    const region = await screen.findByRole("region", { name: "Held papers, 3 so far" });
    expect(within(region).getByText("Sosia is still looking at your papers, 38 of 142.")).toBeTruthy();
    const bar = within(region).getByRole("progressbar") as HTMLProgressElement;
    expect(bar.value).toBe(38);
    expect(bar.max).toBe(142);

    view.unmount();
    vi.unstubAllGlobals();

    fakeServer({
      "/api/status": OWN_STATUS,
      "/api/intake": NO_FOLDERS,
      "/api/papers/held": {
        body: heldAnswer([], {
          held: 0,
          look: { going: false, looked: 38, all: 142 },
        }),
      },
      "/api/added": { body: { items: [] } },
    });

    render(<Add onSessionEnded={() => {}} />);
    const stoppedRegion = await screen.findByRole("region", { name: "Held papers" });
    expect(within(stoppedRegion).getByText("Sosia looked at 38 of 142 papers. It goes on when Sosia starts again.")).toBeTruthy();
    expect(within(stoppedRegion).getByText("None is held so far.")).toBeTruthy();
  });

  it("lists 40 held papers, ten a page, moves focus to first new name on Show 10 more, and keeps rows on failure", async () => {
    const all40 = Array.from({ length: 40 }, (_, i) =>
      heldItem(100 + i, `scan-${String(i + 1).padStart(3, "0")}.txt`, BY_WORDS(i < 10 ? "unsure" : "tax")),
    );
    let failMore = false;
    fakeServer({
      "/api/status": OWN_STATUS,
      "/api/intake": NO_FOLDERS,
      "/api/added": { body: { items: [] } },
      "/api/papers/held": (url) => {
        const after = url.searchParams.get("after");
        if (!after) {
          return {
            body: heldAnswer(all40.slice(0, 10), { held: 40, next: "0.109", look: { going: false, looked: 40, all: 40 } }),
          };
        }
        if (failMore) return { status: 500, body: { error: { code: "internal", message: "boom" } } };
        return {
          body: heldAnswer(all40.slice(10, 20), { held: 40, next: "2.119", look: { going: false, looked: 40, all: 40 } }),
        };
      },
    });

    render(<Add onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Held papers, 40" })).toBeTruthy();
    expect(screen.getByText("10 of 40 shown")).toBeTruthy();
    const list = screen.getByRole("list", { name: "Held papers, 40" });
    expect(list.children).toHaveLength(10);

    // Failed Show 10 more keeps the 10 rows and shows the error under the button.
    failMore = true;
    await userEvent.click(screen.getByRole("button", { name: "Show 10 more" }));
    expect(await screen.findByText(/Sosia could not list the held papers\./)).toBeTruthy();
    expect(list.children).toHaveLength(10);

    // Succeeding Show 10 more appends 10 rows and focuses the first new paper name.
    failMore = false;
    await userEvent.click(screen.getByRole("button", { name: "Show 10 more" }));
    expect(await screen.findByText("20 of 40 shown")).toBeTruthy();
    expect(list.children).toHaveLength(20);
    const firstNew = screen.getByRole("link", { name: "scan-011.txt" });
    expect(document.activeElement).toBe(firstNew);
  });

  it("lets a paper go in Held papers (staying in list with Let go message), and handles not-saved and list-failed with Try again", async () => {
    let failHold = true;
    fakeServer({
      "/api/status": OWN_STATUS,
      "/api/intake": NO_FOLDERS,
      "/api/added": { body: { items: [] } },
      "/api/papers/held": { body: heldAnswer([heldItem(5, "scan-004.txt", BY_WORDS("health"))]) },
      "/api/papers/release": () =>
        failHold
          ? { status: 500, body: { error: { code: "internal", message: "disk busy" } } }
          : { body: { link: "sosia:document/5", held: null } },
    });

    render(<Add onSessionEnded={() => {}} />);
    const btn = await screen.findByRole("button", { name: "Let it go: scan-004.txt" });

    // Failure leaves state unchanged and offers Try again.
    await userEvent.click(btn);
    const heldRegion = screen.getByRole("region", { name: "Held papers, 1" });
    expect(await within(heldRegion).findByText(/Not saved\./)).toBeTruthy();
    expect(within(heldRegion).getByText(/It is still held, and nothing was changed\./)).toBeTruthy();
    expect(screen.getByText("Not saved: scan-004.txt. It is still held, and nothing was changed.")).toBeTruthy();

    // Try again succeeds: row stays in list, says Let go, button becomes Hold this paper, count becomes 0 (heading "Held papers").
    failHold = false;
    await userEvent.click(screen.getByRole("button", { name: /Try again: let it go: scan-004\.txt/i }));
    expect(await screen.findByText("Let go. Your twin may use it again.")).toBeTruthy();
    const backBtn = screen.getByRole("button", { name: "Hold this paper: scan-004.txt" });
    expect(backBtn).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Held papers, 0" })).toBeTruthy();
  });

  it("shows none held when empty, and shows list-failed with Try again that focuses heading on recovery", async () => {
    let failList = true;
    fakeServer({
      "/api/status": OWN_STATUS,
      "/api/intake": NO_FOLDERS,
      "/api/added": { body: { items: [] } },
      "/api/papers/held": () =>
        failList
          ? { status: 500, body: { error: { code: "internal", message: "fail" } } }
          : { body: heldAnswer([]) },
    });

    render(<Add onSessionEnded={() => {}} />);
    expect(await screen.findByText(/Sosia could not list the held papers\./)).toBeTruthy();
    expect(screen.getByText(/They are still held, and nothing was changed\./)).toBeTruthy();

    failList = false;
    await userEvent.click(screen.getByRole("button", { name: /Try again: held papers/i }));
    expect(await screen.findByText("None is held. Hold one on its line under Added lately, or when you open it.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Held papers" }));
  });

  it("shows mirror message with no hold buttons anywhere when twin is a copy of GigRadar", async () => {
    fakeServer({
      "/api/status": MIRROR_STATUS,
      "/api/intake": NO_FOLDERS,
      "/api/papers/held": { body: heldAnswer([]) },
      "/api/added": { body: { items: [doc(3, "timetable-notes.txt", FREE)] } },
    });

    render(<Add onSessionEnded={() => {}} />);
    expect(await screen.findByText(/This twin is a copy of what GigRadar holds, so no paper can be held here\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Settings, Your records" }).getAttribute("href")).toBe("#/settings#own-records");
    expect(screen.queryByRole("button", { name: /Hold this paper/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Let it go/ })).toBeNull();
  });

  it("says both numbers after a reading when ReadOutcome.ties is present, and the first sentence only when absent", async () => {
    let withTies = true;
    fakeServer({
      "/api/status": OWN_STATUS,
      "/api/intake": NO_FOLDERS,
      "/api/papers/held": { body: heldAnswer([]) },
      "/api/added": { body: { items: [doc(3, "timetable-notes.txt", FREE)] } },
      "/api/documents/3/read": () => ({
        body: {
          ok: true,
          document: 3,
          suggestions: [{}, {}, {}],
          ...(withTies ? { ties: 14 } : {}),
          dropped: 0,
          repeats: 0,
          unreadable: 0,
          asked: 1,
        },
      }),
    });

    render(<Add onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Read it for me" }));
    expect(
      await screen.findByText("3 suggestions wait for you. 14 places where you used something are on the timeline, with ?."),
    ).toBeTruthy();

    withTies = false;
    await userEvent.click(screen.getByRole("button", { name: "Read it for me" }));
    expect(await screen.findByText("3 suggestions wait for your yes in Waiting.")).toBeTruthy();
  });
});

describe("Paper hold on SourcePanel (rt-55)", () => {
  it("opens a held paper, hides its words, shows them locally via Show it to me, and refuses on paired device (403)", async () => {
    let remote = false;
    fakeServer({
      "/api/open": { body: { link: "sosia:document/5", visibility: "private", date: "2026-07-01T10:00:00.000Z", held: "may be private" } },
      "/api/papers/hold": { body: { link: "sosia:document/5", name: "clinic-visit-2025.pdf", state: "held", by: "words", reason: "health" } },
      "/api/papers/show": () =>
        remote
          ? { status: 403, body: { error: { code: "forbidden", message: "Showing a held paper's words is done at the computer Sosia runs on." } } }
          : {
              body: {
                link: "sosia:document/5",
                name: "clinic-visit-2025.pdf",
                date: "2026-07-01T10:00:00.000Z",
                held: "may be private",
                hold: BY_WORDS("health"),
                note: null,
                lineCount: 2,
                lines: [
                  { link: "sosia:document/5#line=1", line: 1, here: false, text: "First private line" },
                  { link: "sosia:document/5#line=2", line: 2, here: true, text: "Second private line" },
                ],
              },
            },
      "/api/seen": { status: 404, body: {} },
      "/api/sides/piece": { status: 404, body: {} },
    });

    const view = render(<SourcePanel link="sosia:document/5" onClose={() => {}} onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Holding this paper" })).toBeTruthy();
    expect(screen.getByText("Its words are not shown here.")).toBeTruthy();
    expect(screen.getByText("It looks like health, legal or tax.")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Show it to me: clinic-visit-2025.pdf" }));
    const banner = await screen.findByText(/It is still held: it stays out of every answer\./);
    expect(document.activeElement).toBe(banner.closest("p"));
    expect(screen.getByText("First private line")).toBeTruthy();
    expect(screen.getByText("Second private line")).toBeTruthy();

    // Paired device receives 403 and sees the computer-only message.
    view.unmount();
    remote = true;
    render(<SourcePanel link="sosia:document/5" onClose={() => {}} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Show it to me: clinic-visit-2025.pdf" }));
    expect(await screen.findByText("Showing a held paper's words is done at the computer Sosia runs on.")).toBeTruthy();
  });

  it("shows Holding the paper it comes from on a quoted passage, and offers Show its words after letting a held paper go", async () => {
    fakeServer({
      "/api/open": {
        body: {
          link: "sosia:evidence/7",
          held: null,
          evidence: { source: "sosia:document/3#line=2", source_kind: "document", passage: "Wrote the winter timetable" },
        },
      },
      "/api/papers/hold": { body: { link: "sosia:document/3", name: "timetable-notes.txt", state: "free", by: "words", reason: null } },
      "/api/seen": { status: 404, body: {} },
      "/api/sides/piece": { status: 404, body: {} },
    });

    const view = render(<SourcePanel link="sosia:evidence/7" onClose={() => {}} onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Holding the paper it comes from" })).toBeTruthy();
    expect(screen.getByText("timetable-notes.txt")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hold this paper: timetable-notes.txt" })).toBeTruthy();

    view.unmount();
    vi.unstubAllGlobals();

    // Letting a held paper go offers "Show its words" without shifting the button; pressing it loads the lines.
    let released = false;
    fakeServer({
      "/api/open": () =>
        released
          ? {
              body: {
                link: "sosia:document/5",
                name: "clinic-visit-2025.pdf",
                date: "2026-07-01T10:00:00.000Z",
                held: null,
                note: null,
                lineCount: 1,
                lines: [{ link: "sosia:document/5#line=1", line: 1, here: false, text: "Now shown freely" }],
              },
            }
          : { body: { link: "sosia:document/5", date: "2026-07-01T10:00:00.000Z", held: "held by the owner" } },
      "/api/papers/hold": { body: { link: "sosia:document/5", name: "clinic-visit-2025.pdf", state: "held", by: "owner", reason: "owner" } },
      "/api/papers/release": () => {
        released = true;
        return { body: { link: "sosia:document/5", held: null } };
      },
      "/api/seen": { status: 404, body: {} },
      "/api/sides/piece": { status: 404, body: {} },
    });

    render(<SourcePanel link="sosia:document/5" onClose={() => {}} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Let it go: clinic-visit-2025.pdf" }));
    const showWordsBtn = await screen.findByRole("button", { name: "Show its words" });
    await userEvent.click(showWordsBtn);
    expect(await screen.findByText("Now shown freely")).toBeTruthy();
  });

  it("shows mirror notice with no hold button on SourcePanel", async () => {
    fakeServer({
      "/api/open": {
        body: {
          link: "sosia:document/3",
          name: "timetable-notes.txt",
          date: "2026-07-01T10:00:00.000Z",
          held: null,
          note: null,
          lineCount: 1,
          lines: [{ link: "sosia:document/3#line=1", line: 1, here: false, text: "Bus 14" }],
        },
      },
      "/api/papers/hold": { body: { link: "sosia:document/3", name: "timetable-notes.txt", state: "free", by: "words", reason: null } },
      "/api/seen": { status: 404, body: {} },
      "/api/sides/piece": { status: 404, body: {} },
    });

    render(<SourcePanel link="sosia:document/3" mirror onClose={() => {}} onSessionEnded={() => {}} />);
    expect(await screen.findByText(/This twin is a copy of what GigRadar holds, so no paper can be held here\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Hold this paper/ })).toBeNull();
  });
});
