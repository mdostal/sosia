// The website's pages, ticked and taken (rt-70 / PANT-4863). Every person and site here is made up.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReadingView } from "../api/reading.ts";
import { resetSiteJob } from "../parts/WebsitePages.tsx";
import { Add } from "../screens/Add.tsx";
import { fakeServer, type Routes } from "./fake-server.ts";

beforeEach(() => {
  sessionStorage.setItem("sosia-key", "test-key");
  localStorage.clear();
  resetSiteJob();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function view(siteIn = 0, mode: "own" | "mirror" = "own"): ReadingView {
  return {
    state: "stopped", byOwner: false, read: 0, left: siteIn, held: 0, close: 0, msPerPaper: null, stopped: null,
    mode, hasStarted: false, restarted: false, stopCode: null, nextRetryAt: null, followOn: false, runBase: 0,
    unlooked: 0, look: { going: false, looked: 0, all: 0 },
    model: { who: "your Claude", here: false, provider: "claude", model: "sonnet" },
    current: null, found: { jobs: 0, tech: 0 },
    receipt: { passesOpen: false, takenIn: null, questions: 0, oneSource: 0 },
    kinds: [{ id: "site", in: siteIn, read: 0, notRead: siteIn, held: 0, close: 0 }],
    goes: [], closeVersions: [], failed: [],
  };
}

const NAMES = ["work", "orderbase", "print-orders", "tiles", "press", "talks", "paper-maps", "proofing", "about", "teaching", "contact", "privacy"];
const pages = (n = 12, onFile = 0) =>
  Array.from({ length: n }, (_, i) => ({
    url: `https://marlo.example/${NAMES[i] ?? `diary-${i}`}`,
    title: `Title ${NAMES[i] ?? i}`,
    ...(i < onFile ? { onFile: true } : {}),
  }));
const listed = (list = pages(), more: Record<string, unknown> = {}) => ({ body: { list: "L1", pages: list, cut: false, leftOut: {}, ...more } });
const added = (url: string, isNew = true) => ({ as: "document", link: "sosia:document/1", id: 1, name: url, url, fetchedAt: "x", added: isNew, lines: 1, pages: null, note: null, text: "t" });

const urlsOf = (init: RequestInit): string[] => (JSON.parse(String(init.body)) as { urls: string[] }).urls;

function serve(extra: Routes = {}, opts: { siteIn?: () => number; mode?: "own" | "mirror" } = {}) {
  const mode = opts.mode ?? "own";
  return fakeServer({
    "/api/status": { body: { twin: { mode } } },
    "/api/intake": { body: { folders: [], refuse: [] } },
    "/api/added": { body: { items: [] } },
    "/api/papers/held": { body: { look: { going: false, looked: 0, all: 0 }, held: 0, items: [], next: null } },
    "/api/reading": () => ({ body: view(opts.siteIn?.() ?? 0, mode) }),
    "/api/pages/list": listed(),
    "/api/pages/take": (_url, init) => ({ body: { added: urlsOf(init).map((u) => added(u)), failed: [] } }),
    ...extra,
  });
}

/** One press counts once: a press within 400 ms of the last one does nothing. */
const rest = () => act(() => new Promise<void>((done) => setTimeout(done, 420)));

async function open(user = userEvent.setup(), name: RegExp = /^Find its pages/) {
  const done = render(<Add onSessionEnded={() => {}} />);
  const line = await screen.findByRole("button", { name });
  await user.click(line);
  return { user, line, ...done };
}

const part = () => document.getElementById("under")!;

async function find(user: ReturnType<typeof userEvent.setup>, address = "https://marlo.example") {
  await user.type(screen.getByLabelText("The address of your website"), address);
  await rest();
  await user.click(within(part()).getByRole("button", { name: "Find its pages" }));
}

const ticks = () => within(part()).getAllByRole("checkbox") as HTMLInputElement[];

describe("the website's pages (rt-70)", () => {
  it("opens from the line, with the focus in the address field, and refuses what is no address", async () => {
    const server = serve();
    const { user } = await open();
    const field = screen.getByLabelText("The address of your website");
    await waitFor(() => expect(document.activeElement).toBe(field));
    await user.type(field, "marlo{Enter}");
    expect(await within(part()).findByText("That is no address of a website.")).toBeTruthy();
    expect((field as HTMLInputElement).value).toBe("marlo");
    expect(server.calls.filter((c) => c.url.pathname === "/api/pages/list")).toHaveLength(0);
  });

  it("lists 12 pages ticked; 3 unticked gives 9; None and All; 9 are taken", async () => {
    let onFile = 0;
    const server = serve({ "/api/pages/take": (_u, init) => {
      onFile = urlsOf(init).length;
      return { body: { added: urlsOf(init).map((u) => added(u)), failed: [] } };
    } }, { siteIn: () => onFile });
    const { user } = await open();
    await find(user);
    expect(await within(part()).findByRole("heading", { name: "12 pages on marlo.example. Tick the ones about your work." })).toBeTruthy();
    expect(ticks().filter((t) => t.checked)).toHaveLength(12);
    expect(within(part()).getByText("https://marlo.example/about")).toBeTruthy();
    expect(within(part()).getByRole("button", { name: "Take 12 pages" })).toBeTruthy();

    await user.click(within(part()).getByRole("button", { name: "None" }));
    const none = within(part()).getByRole("button", { name: "Take no page" });
    expect(none.getAttribute("aria-disabled")).toBe("true");
    expect(within(part()).getByText("Tick the pages you want.")).toBeTruthy();
    await user.click(within(part()).getByRole("button", { name: "All" }));
    for (const box of ticks().slice(0, 3)) await user.click(box);
    await rest();
    await user.click(within(part()).getByRole("button", { name: "Take 9 pages" }));

    expect(await within(part()).findByText("9 taken.")).toBeTruthy();
    expect(within(part()).getByText("They are on file now, but not read for where things belong.")).toBeTruthy();
    const take = server.calls.find((c) => c.url.pathname === "/api/pages/take")!;
    expect(urlsOf(take.init)).toHaveLength(9);
    expect(await screen.findByText("9 pages in, none read")).toBeTruthy();
    await rest();
    await user.click(within(part()).getByRole("button", { name: "Go to Read my papers" }));
    await waitFor(() => expect(document.activeElement?.id).toBe("read-now"));
    expect(part()).toBeNull();
  });

  it("leaves pages on file unticked and says so", async () => {
    serve({ "/api/pages/list": listed(pages(12, 2)) });
    const { user } = await open();
    await find(user);
    await within(part()).findByRole("button", { name: "Take 10 pages" });
    expect(ticks().slice(0, 3).map((t) => t.checked)).toEqual([false, false, true]);
    expect(within(part()).getAllByText("On file already. Tick it to look for a newer version.")).toHaveLength(2);
    await user.click(within(part()).getByRole("button", { name: "All" }));
    expect(ticks()[0]!.checked).toBe(false);
  });

  it("says there are more than 60", async () => {
    serve({ "/api/pages/list": listed(pages(60), { cut: true, leftOut: { limit: 240 } }) });
    const { user } = await open();
    await find(user);
    expect(await within(part()).findByText("There are more than 60.")).toBeTruthy();
    expect(within(part()).getByText(/These are the first 60; add others by their address\./)).toBeTruthy();
    expect(ticks()).toHaveLength(60);
  });

  it("says when a shorter list may not be all", async () => {
    serve({ "/api/pages/list": listed(pages(5), { cut: true, leftOut: { failed: 1 } }) });
    const { user } = await open();
    await find(user);
    expect(await within(part()).findByText(/There may be more pages/)).toBeTruthy();
    expect(within(part()).queryByText("There are more than 60.")).toBeNull();
  });

  it("shows one page without a list's words", async () => {
    serve({ "/api/pages/list": listed(pages(1)) });
    const { user } = await open();
    await find(user);
    expect(await within(part()).findByRole("heading", { name: "One page on marlo.example" })).toBeTruthy();
    expect(within(part()).getByRole("button", { name: "Take 1 page" })).toBeTruthy();
    expect(within(part()).queryByRole("button", { name: "All" })).toBeNull();
    expect(within(part()).queryByRole("button", { name: "None" })).toBeNull();
    expect(within(part()).queryByText(/Tick the ones/)).toBeNull();
  });

  const refused = (message: string) => ({ "/api/pages/list": { status: 400, body: { error: { code: "bad_request", message } } } });

  it("says that a page shows nothing without scripts", async () => {
    serve(refused("This page shows nothing without scripts. Save it and add the file."));
    const { user } = await open();
    await find(user);
    expect(await within(part()).findByText("This page shows nothing without scripts. Save it and add the file.")).toBeTruthy();
    expect(within(part()).getByRole("button", { name: "Add the file" })).toBeTruthy();
    await rest();
    await user.click(within(part()).getByRole("button", { name: "Another address" }));
    expect(screen.getByLabelText("The address of your website")).toBeTruthy();
  });

  it("says that the address leads to another site, and that a site was not reached", async () => {
    serve(refused("That address is on another host."));
    const { user } = await open();
    await find(user);
    expect(await within(part()).findByText("Not opened.")).toBeTruthy();
    expect(part().textContent).toContain("marlo.example leads to another site. Give that address if it is yours.");
    expect((screen.getByLabelText("The address of your website") as HTMLInputElement).value).toBe("https://marlo.example");
  });

  it("says what was not reached and that nothing was taken", async () => {
    serve(refused("Sosia could not reach that address."));
    const { user } = await open();
    await find(user);
    expect(await within(part()).findByText("Sosia could not open marlo.example.")).toBeTruthy();
    expect(part().textContent).toContain("Nothing was taken. Look at the address, and try again.");
  });

  it("names each page that failed and why, and tries one again", async () => {
    let asked = 0;
    serve({
      "/api/pages/take": (_u, init) => {
        const urls = urlsOf(init);
        if (asked++) return { body: { added: urls.map((u) => added(u)), failed: [] } };
        return {
          body: {
            added: urls.slice(0, 8).map((u) => added(u)),
            failed: [
              { url: urls[8]!, reason: "The page answered with status 500." },
              { url: urls[9]!, reason: "That address is on another host." },
              { url: urls[10]!, reason: "This page shows nothing without scripts. Save it and add the file." },
            ],
          },
        };
      },
    });
    const { user } = await open();
    await find(user);
    await within(part()).findByRole("button", { name: "Take 12 pages" });
    for (const box of ticks().slice(11)) await user.click(box);
    await rest();
    await user.click(within(part()).getByRole("button", { name: "Take 11 pages" }));
    expect(await within(part()).findByText("8 taken.")).toBeTruthy();
    expect(within(part()).getByRole("heading", { name: "3 were not taken:" })).toBeTruthy();
    expect(within(part()).getByText("The page answered with status 500.")).toBeTruthy();
    expect(within(part()).getByText("Not taken: it leads to another site.")).toBeTruthy();
    expect(within(part()).getByText("This page shows nothing without scripts. Save it and add the file.")).toBeTruthy();
    expect(within(part()).getAllByRole("button", { name: /^Try again/ })).toHaveLength(1);
    await rest();
    await user.click(within(part()).getByRole("button", { name: /Try again.*Title about/ }));
    expect(await within(part()).findByText("9 taken.")).toBeTruthy();
    expect(within(part()).getByRole("heading", { name: "2 were not taken:" })).toBeTruthy();
  });

  it("a take that is refused changes nothing and can be pressed again", async () => {
    serve({ "/api/pages/take": { status: 409, body: { error: { code: "busy", message: "Sosia is already taking pages." } } } });
    const { user } = await open();
    await find(user);
    await within(part()).findByRole("button", { name: "Take 12 pages" });
    await rest();
    await user.click(within(part()).getByRole("button", { name: "Take 12 pages" }));
    expect(await within(part()).findByText("Nothing was changed.", { exact: false })).toBeTruthy();
    expect(within(part()).getByText("Sosia is already taking pages.", { exact: false })).toBeTruthy();
    expect(ticks()).toHaveLength(12);
    expect(within(part()).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("goes on while it is closed, says how far on its line, and stops when asked", async () => {
    serve();
    const server = vi.mocked(fetch);
    const real = server.getMockImplementation()!;
    let signal: AbortSignal | undefined;
    server.mockImplementation((input, init) => {
      if (!String(input).includes("/api/pages/list")) return real(input, init);
      signal = init!.signal!;
      return new Promise((_, reject) => signal!.addEventListener("abort", () => reject(new DOMException("x", "AbortError"))));
    });
    const { user, line } = await open();
    await find(user);
    const now = await within(part()).findByText("Looking for the pages of marlo.example.");
    await waitFor(() => expect(document.activeElement).toBe(now.closest("p")));
    expect(part().textContent).toContain("This may take some minutes. You may leave this page and come back.");

    fireEvent.keyDown(now, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(line));
    expect(part()).toBeNull();
    expect(line.textContent).toMatch(/^Open/);
    expect(within(line.closest("li")!).getByText("Looking for the pages of marlo.example.")).toBeTruthy();
    expect(signal!.aborted).toBe(false);

    await user.click(line);
    await rest();
    await user.click(within(part()).getByRole("button", { name: "Stop looking" }));
    expect(signal!.aborted).toBe(true);
    const field = screen.getByLabelText("The address of your website") as HTMLInputElement;
    expect(field.value).toBe("https://marlo.example");
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  it("keeps the list and its ticks while closed, also over another screen", async () => {
    serve();
    const { user, unmount } = await open();
    await find(user);
    await within(part()).findByRole("button", { name: "Take 12 pages" });
    await user.click(ticks()[0]!);
    unmount();
    render(<Add onSessionEnded={() => {}} />);
    expect(await screen.findByText("12 pages found. Tick the ones you want.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Open/ }));
    expect(within(part()).getByRole("button", { name: "Take 11 pages" })).toBeTruthy();
  });

  it("counts the pages in when the taking ends after the screen was left", async () => {
    let onFile = 0;
    serve({}, { siteIn: () => onFile });
    const real = vi.mocked(fetch).getMockImplementation()!;
    let finish = () => {};
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (!String(input).includes("/api/pages/take")) return real(input, init);
      return new Promise((resolve) => (finish = () => {
        onFile = 12;
        resolve(real(input, init));
      }));
    });
    const { user, unmount } = await open();
    await find(user);
    await within(part()).findByRole("button", { name: "Take 12 pages" });
    await rest();
    await user.click(within(part()).getByRole("button", { name: "Take 12 pages" }));
    expect(within(part()).getByText("Taking 12 pages.")).toBeTruthy();
    unmount();
    render(<Add onSessionEnded={() => {}} />);
    await screen.findByRole("button", { name: /^Open/ });
    await act(async () => finish());
    expect(await screen.findByText("12 pages in, none read")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Open/ }).closest("li")!.textContent).toContain("12 taken.");
  });

  it("opens on a copy and says why it cannot take pages", async () => {
    const server = serve({}, { mode: "mirror", siteIn: () => 4 });
    await open(userEvent.setup(), /^Find more pages/);
    expect(part().textContent).toContain("This twin is a copy of what GigRadar holds, so it cannot take pages.");
    expect(within(part()).getByRole("link", { name: "Settings, Your records" })).toBeTruthy();
    expect(within(part()).queryByRole("textbox")).toBeNull();
    expect(server.calls.filter((c) => c.url.pathname.startsWith("/api/pages"))).toHaveLength(0);
  });
});
