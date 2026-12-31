// The way back after an update, in Settings, and the one page after it (rt-44, .pHive/design/career-hold/).
// Every number and version here is made up.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../App.tsx";
import { WayBack } from "../parts/WayBack.tsx";
import { fakeServer, STATUS, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "k-1"));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.title = "Sosia";
  history.replaceState(null, "", "/");
});

const LOST = { yeses: 54, automatic: 31, ties: 14, noes: 6, added: 9, recordings: 2, heldRecordings: 1, holds: 3 };
const NONE = { yeses: 0, automatic: 0, ties: 0, noes: 0, added: 0, recordings: 0, heldRecordings: 0, holds: 0 };
const report = (lost = LOST) => ({ to: 8, snapshot: "twin.db.before-format-8-2027-01-04T12-00-00Z", installVersion: "0.13.0", lost });
const can = (lost = LOST): Reply => ({ body: { goneBack: null, report: report(lost), version: "0.14.0" } });
const refused = (status: number, code: string, message = "Made up."): Reply => ({ status, body: { error: { code, message } } });
const GONE = refused(409, "gone_back", "This twin is as it was before the update.");
const MARK: Reply = { body: { goneBack: { format: 8, at: "2027-01-05T12:00:00Z", installVersion: "0.13.0" }, report: null, version: "0.14.0" } };

const OPEN = "Go back to how it was before the update";
const button = (name: string) => screen.getByRole("button", { name });
const posts = (calls: Array<{ url: URL; init: RequestInit }>) => calls.filter((c) => c.init.method === "POST" && c.url.pathname.startsWith("/api/upgrade/")).map((c) => [c.url.pathname, JSON.parse(String(c.init.body))]);

function section(back: Reply | (() => Reply), post: Reply | (() => Reply) = { body: report() }) {
  const answer = (r: Reply | (() => Reply)) => (typeof r === "function" ? r() : r);
  const server = fakeServer({ "/api/upgrade/back": (_url, init) => answer(init.method === "POST" ? post : back) });
  const onGoneBack = vi.fn();
  render(<WayBack onSessionEnded={() => {}} onGoneBack={onGoneBack} />);
  return { ...server, onGoneBack };
}
async function opened(...args: Parameters<typeof section>) {
  const made = section(...args);
  await userEvent.click(await screen.findByRole("button", { name: OPEN }));
  await screen.findByRole("heading", { name: "What you would lose" });
  return made;
}
async function asked(...args: Parameters<typeof section>) {
  const made = await opened(...args);
  await userEvent.click(button("Go back"));
  return made;
}

describe("the way back in Settings", () => {
  it("offers it with the day of the update, and shows nothing more until it is pressed", async () => {
    section(can());
    expect((await screen.findByRole("button", { name: OPEN })).getAttribute("aria-expanded")).toBe("false");
    const part = screen.getByRole("region", { name: "Before the last update" });
    expect(part.textContent).toContain("on 4 January 2027.");
    expect(part.textContent).toContain("not about going back to the copy from GigRadar");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("counts each kind once: a yes nobody was asked for is no yes, and what is not counted is said", async () => {
    await opened(can());
    expect(document.activeElement?.textContent).toBe("What you would lose");
    const lines = within(screen.getByRole("list", { name: "What you would lose" })).getAllByRole("listitem").map((l) => l.textContent);
    expect(lines).toEqual([
      "23 yeses you gave",
      "31 things taken in automatically",
      "14 places where you used something Counted in the two lines above, too.",
      "6 noes you gave",
      "9 papers you added",
      "3 held papers The older Sosia does not know about holding. It may read them and show what is in them.",
      "2 recordings added Your interviews count here, too.",
      "1 recording you held It is not held in the twin from before. What is in it may be shown again.",
    ]);
    const part = screen.getByRole("region", { name: "Before the last update" }).textContent!;
    expect(part).toContain("Lost too, but not counted: anything else you changed.");
    expect(part).toContain("What you made Sosia forget stays forgotten.");
    expect(part).toContain("Today’s twin is not deleted. It is kept aside on this computer.");
    expect(part).toContain("Close Sosia and install version 0.13.0.");
  });

  it("writes a zero in words", async () => {
    await opened(can({ ...NONE, yeses: 1 }));
    const lines = within(screen.getByRole("list", { name: "What you would lose" })).getAllByRole("listitem").map((l) => l.textContent);
    expect(lines).toEqual(["1 yes you gave", "No things taken in automatically", "No places where you used something", "No noes you gave", "No papers you added", "No held papers", "No recordings added", "No recordings you held"]);
  });

  it("asks once in the page: Cancel is first and has the focus, and Cancel and Escape change nothing", async () => {
    const { calls } = await asked(can());
    const group = screen.getByRole("group", { name: "Go back to how it was before 4 January 2027?" });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel", "Go back to before the update"]);
    expect(document.activeElement).toBe(button("Cancel"));
    expect(group.getAttribute("aria-describedby")).toBeTruthy();
    // What gets the focus stands outside what fades in.
    expect(button("Cancel").closest(".mo-appear")).toBeNull();
    await userEvent.keyboard("{Enter}");
    expect(screen.queryByRole("group")).toBeNull();
    expect(document.activeElement).toBe(button("Go back"));
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(button("Cancel"));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group")).toBeNull();
    expect(document.activeElement).toBe(button("Go back"));
    expect(posts(calls)).toEqual([]);
  });

  it("goes back after the yes, once, and says that it cannot be stopped", async () => {
    let done: (r: Response) => void = () => {};
    const { fetch, onGoneBack } = await asked(can());
    fetch.mockImplementationOnce(() => new Promise<Response>((resolve) => (done = resolve)));
    const before = fetch.mock.calls.length;
    await userEvent.dblClick(button("Go back to before the update"));
    const line = screen.getByText("Going back. This cannot be stopped now. Keep Sosia open.");
    expect(document.activeElement).toBe(line);
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(button(OPEN).getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(button(OPEN));
    expect(fetch.mock.calls.length).toBe(before + 1);
    expect(JSON.parse(String(fetch.mock.calls.at(-1)![1]!.body))).toEqual({ yes: true });
    expect(onGoneBack).not.toHaveBeenCalled();
    await act(async () => done(new Response(JSON.stringify(report()), { status: 200 })));
    expect(onGoneBack).toHaveBeenCalledTimes(1);
  });

  it("that failed says why and that the twin is as it is now; Try again asks again", async () => {
    const { calls, onGoneBack } = await asked(can(), refused(409, "no_room", "There is not enough free space for a second copy of your twin."));
    await userEvent.click(button("Go back to before the update"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Sosia could not go back. There is not enough free space for a second copy of your twin.");
    expect(alert.textContent).toContain("Your twin is as it is now, and nothing was changed.");
    expect(document.activeElement).toBe(button("Try again"));
    await userEvent.click(button("Try again"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(button("Cancel"));
    expect(posts(calls)).toHaveLength(1);
    expect(onGoneBack).not.toHaveBeenCalled();
  });

  it("with no answer does not claim that nothing was changed", async () => {
    let away = false;
    await asked(() => { if (away) throw new TypeError("made up"); return can(); }, () => { away = true; throw new TypeError("made up"); });
    await userEvent.click(button("Go back to before the update"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/does not answer/);
    expect(alert.textContent).not.toMatch(/nothing was changed/i);
  });

  it("flips straight to GoneBack when another window already went back (409 decided)", async () => {
    let gone = false;
    const { onGoneBack } = await asked(
      () => (gone ? MARK : can()),
      () => {
        gone = true;
        return refused(409, "decided", "There is nothing to go back to.");
      },
    );
    await userEvent.click(button("Go back to before the update"));
    await waitFor(() => expect(onGoneBack).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("explains unreleased intermediate formats in Report and GoneBack", async () => {
    await opened({ body: { goneBack: null, report: { to: 7, snapshot: "twin.db.before-format-7-2027-01-04T12-00-00Z", installVersion: "0.8.0", lost: NONE }, version: "0.14.0" } });
    const part = screen.getByRole("region", { name: "Before the last update" }).textContent!;
    expect(part).toContain("Close Sosia and install version 0.8.0. No released Sosia kept a twin in that earlier shape, so version 0.8.0 updates this twin again when it opens — with the older Sosia, without what came after the update.");
  });

  it("does not offer it when it could not count, and Try again counts again", async () => {
    let fails = false;
    section(() => (fails ? refused(500, "internal") : can()));
    const open = await screen.findByRole("button", { name: OPEN });
    fails = true;
    await userEvent.click(open);
    expect((await screen.findByRole("alert")).textContent!.trim()).toBe("Sosia could not count what you would lose, so it does not offer to go back. Nothing was changed.");
    expect(document.activeElement).toBe(button("Try again"));
    expect(screen.queryByRole("button", { name: "Go back" })).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
    fails = false;
    await userEvent.click(button("Try again"));
    await screen.findByRole("heading", { name: "What you would lose" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each<[string, Reply, RegExp]>([
    ["nothing to go back to", { body: { goneBack: null, report: null, version: "0.14.0" } }, /There is nothing to go back to\. No twin from before an update is kept here\./],
    ["only a twin that was still a copy", { body: { goneBack: null, report: null, version: "0.14.0", olderIsCopy: true } }, /There is nothing to go back to\. The twin kept from before the last update is still a copy of what GigRadar holds\./],
    ["a copy of GigRadar", refused(409, "mirror"), /This twin is a copy of what GigRadar holds, so there is nothing to go back to here\./],
    ["another device", refused(403, "forbidden"), /is done at the computer Sosia runs on\./],
  ])("says one line and has no button: %s", async (_what, back, line) => {
    section(back);
    expect(await screen.findByText(line)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the window of a twin that went back", () => {
  const TITLE = "Your twin is as it was before the update";
  /** The whole window; `again` answers Update again. */
  function windowOf(opts: { back?: Reply; again?: () => Reply; route?: string } = {}) {
    if (opts.route) history.replaceState(null, "", `/${opts.route}`);
    const state = { gone: true };
    const server = fakeServer({
      "/api/status": () => (state.gone ? GONE : { body: { twin: STATUS } }),
      "/api/facts": () => (state.gone ? GONE : { body: { items: [], next: null } }),
      "/api/waiting": () => (state.gone ? GONE : { body: { items: [], next: null } }),
      "/api/upgrade/back": opts.back ?? MARK,
      "/api/upgrade/again": () => { const r = opts.again?.() ?? { body: { from: 8, to: 9 } }; if (!r.status) state.gone = false; return r; },
    });
    render(<App />);
    return { ...server, state };
  }

  it.each(["", "#/settings", "#/record", "#/timeline"])("is one page with no menu, at /%s", async (route) => {
    windowOf({ route });
    expect(await screen.findByText("Install version 0.13.0.")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([TITLE]);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    expect(document.title).toBe(TITLE);
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Update again"]);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getByText("github.com/mdostal/sosia/releases", { exact: false })).toBeTruthy();
    expect(screen.getByRole("main").textContent).toContain("Sosia 0.14.0 then updates this twin once more.");
    expect(document.querySelector(".mo-appear")).toBeNull();
  });

  it("Update again brings the window back as before, with the focus on its title", async () => {
    const { calls } = windowOf();
    await userEvent.click(await screen.findByRole("button", { name: "Update again" }));
    await screen.findByRole("navigation", { name: "Sosia" });
    expect(posts(calls)).toEqual([["/api/upgrade/again", { yes: true }]]);
    expect(document.title).toBe("Sosia");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));
  });

  it("an update that fails says that the twin is as it was, and keeps the button", async () => {
    let tries = 0;
    windowOf({ again: () => (tries++ ? { body: { from: 8, to: 9 } } : refused(409, "not_upgraded")) });
    await userEvent.click(await screen.findByRole("button", { name: "Update again" }));
    expect((await screen.findByRole("alert")).textContent!.trim()).toBe("Sosia could not update your twin. It is as it was before the update, and nothing was changed.");
    expect(document.activeElement).toBe(button("Update again"));
    await userEvent.click(button("Update again"));
    await screen.findByRole("navigation", { name: "Sosia" });
  });

  it("says why when there is something to do about it", async () => {
    windowOf({ again: () => refused(409, "no_room", "The upgrade needs 9.0 MB of free room and found 1.0 MB.") });
    await userEvent.click(await screen.findByRole("button", { name: "Update again" }));
    expect((await screen.findByRole("alert")).textContent).toContain("could not update your twin. The upgrade needs 9.0 MB of free room and found 1.0 MB. It is as it was");
  });

  it("another device sees the title and one line", async () => {
    windowOf({ back: refused(403, "forbidden") });
    expect(await screen.findByText("What to do now stands on the computer Sosia runs on.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("goes by itself when the update was asked for elsewhere", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { state } = windowOf({ back: refused(403, "forbidden") });
    await screen.findByText("What to do now stands on the computer Sosia runs on.");
    state.gone = false;
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(await screen.findByRole("navigation", { name: "Sosia" })).toBeTruthy();
  });

  it("explains unreleased intermediate formats on the GoneBack page", async () => {
    windowOf({ back: { body: { goneBack: { format: 7, at: "2027-01-05T12:00:00Z", installVersion: "0.8.0" }, report: null, version: "0.14.0" } } });
    expect(await screen.findByText("Install version 0.8.0.")).toBeTruthy();
    expect(screen.getByRole("main").textContent).toContain("You find it at github.com/mdostal/sosia/releases. No released Sosia kept a twin in that earlier shape, so version 0.8.0 will update it when it opens.");
  });

  it("keeps Opening… until initial status settles and never flashes Frame or Settings controls on gone_back", async () => {
    history.replaceState(null, "", "/#/settings");
    let settleStatus: (r: Response) => void = () => {};
    const { fetch, calls } = fakeServer({
      "/api/upgrade/back": MARK,
      "/api/model": { body: { model: null, here: { ollama: { running: false, address: "", models: [] }, claude: { installed: false, signedIn: false } } } },
      "/api/voice/round": { body: { round: null, waiting: 0 } },
    });
    const baseFetch = fetch.getMockImplementation()!;
    fetch.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://127.0.0.1:4000/");
      if (url.pathname === "/api/status") {
        return new Promise<Response>((resolve) => {
          settleStatus = resolve;
        });
      }
      return baseFetch(input, init);
    });
    render(<App />);
    expect(await screen.findByText("Opening…")).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(calls.map((c) => c.url.pathname)).not.toContain("/api/model");
    expect(calls.map((c) => c.url.pathname)).not.toContain("/api/voice/round");
    await act(async () => {
      settleStatus(new Response(JSON.stringify(GONE.body), { status: 409, headers: { "Content-Type": "application/json" } }));
    });
    expect(await screen.findByRole("heading", { level: 1, name: TITLE })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
