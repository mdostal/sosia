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

  /** Makes chosen calls fail or wait, over the made-up server; `dead` is a server that stopped. */
  function meddle(on: (url: string, init: RequestInit | undefined) => Promise<Response> | null) {
    const real = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((input, init) => on(String(input), init) ?? real(input, init));
  }
  const dead = () => Promise.reject(new TypeError("Failed to fetch"));
  const pagesIn = () => screen.queryByRole("list", { name: "What is in" })!;
  const siteRow = () => within(pagesIn()).getByText("Your website").closest("li")!;

  async function listedPart() {
    const done = await open(userEvent.setup(), /^Find (its|more) pages/);
    await find(done.user);
    await within(part()).findByRole("button", { name: "Take 12 pages" });
    await rest();
    return done;
  }

  const UNKNOWN = "Some pages may be on file. Look under Added lately before you try again.";

  it("keeps what may be on file on the page when the server stops, and never says nothing was changed", async () => {
    serve();
    const { user } = await listedPart();
    let stopped = false;
    meddle((url) => {
      if (url.includes("/api/pages/take")) stopped = true;
      return stopped ? dead() : null;
    });
    await user.click(within(part()).getByRole("button", { name: "Take 12 pages" }));
    expect(await within(part()).findByText(UNKNOWN, { exact: false })).toBeTruthy();
    // The refresh after it has failed too: the card says so, and the part stands beside it.
    await screen.findByText("Sosia could not look at your papers.");
    expect(part().textContent).toContain("Sosia could not say what was taken.");
    // The focus is on the sentence, so it is in sight.
    expect(part().textContent).not.toMatch(/nothing was changed/i);
    expect(document.activeElement?.textContent).toContain(UNKNOWN);

    // Closed, the line says it; and a screen opened again does not claim otherwise either.
    await user.click(within(part()).getByRole("button", { name: "Close" }));
    expect(siteAlone().textContent).toContain(UNKNOWN);
  });

  it("says what may be on file on a screen opened again after the server stopped", async () => {
    serve();
    const { user, unmount } = await listedPart();
    meddle((url) => (url.includes("/api/pages/take") || url.includes("/api/reading") ? dead() : null));
    await user.click(within(part()).getByRole("button", { name: "Take 12 pages" }));
    await within(part()).findByText(UNKNOWN, { exact: false });
    unmount();
    render(<Add onSessionEnded={() => {}} />);
    await waitFor(() => expect(document.body.textContent).toContain("Sosia could not look at your papers."));
    expect(siteAlone().textContent).toContain(UNKNOWN);
    await user.click(within(siteAlone()).getByRole("button", { name: /^Open/ }));
    expect(part().textContent).toContain(UNKNOWN);
  });

  const siteAlone = () => document.querySelector<HTMLElement>(".site-alone")!;

  it("says on the card that the server does not answer, also with a result on the page and a reading going on", async () => {
    let stopped = false;
    serve({ "/api/reading": () => ({ body: { ...view(3), state: "going", hasStarted: true, left: 3, current: "paper.txt" } }) });
    meddle((url) => (stopped ? dead() : null));
    const { user } = await listedPart();
    await user.click(within(part()).getByRole("button", { name: "Take 12 pages" }));
    await within(part()).findByText("12 taken.");
    stopped = true;
    expect(await screen.findByText("Sosia could not look at your papers.", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(within(part()).getByText("12 taken.")).toBeTruthy();
  });

  const asked = (server: ReturnType<typeof serve>) =>
    ["/api/reading", "/api/added", "/api/papers/held"].map((path) => server.calls.filter((c) => c.url.pathname === path).length);
  const quiet = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)));

  it("asks for the lists once for each take that ended, and never while a Try again runs", async () => {
    let takes = 0;
    const server = serve({
      "/api/pages/take": (_u, init) => {
        takes += 1;
        if (takes === 1) return { body: { added: urlsOf(init).slice(1).map((u) => added(u)), failed: [{ url: urlsOf(init)[0]!, reason: "The page answered with status 500." }] } };
        return { status: 500, body: { error: { code: "internal", message: "x" } } };
      },
    }, { siteIn: () => 3 });
    const { user } = await listedPart();
    await quiet(200);
    let before = asked(server);
    const since = () => asked(server).map((n, i) => n - before[i]!);
    await user.click(within(part()).getByRole("button", { name: "Take 12 pages" }));
    await within(part()).findByText("11 taken.");
    await quiet(300);
    expect(since()).toEqual([1, 1, 1]);

    await rest();
    before = asked(server);
    await user.click(again());
    await within(part()).findByText(UNKNOWN, { exact: false });
    await quiet(300);
    expect(since()).toEqual([1, 1, 1]);

    await rest();
    meddle((url) => (url.includes("/api/pages/take") ? new Promise(() => {}) : null));
    before = asked(server);
    await user.click(again());
    await quiet(3000);
    expect(since()).toEqual([0, 0, 0]);
  }, 20_000);

  it("keeps the focus and Escape when the list was replaced by another window", async () => {
    const { user, line } = await failedPart();
    meddle((url) => (url.includes("/api/pages/take") ? answers(400, "bad_request", "That page list is no longer current. List the site again.")() : null));
    await user.click(again());
    await within(part()).findByText("That page list is no longer current. List the site again.");
    expect(within(part()).queryByRole("button", { name: /Try again/ })).toBeNull();
    await waitFor(() => expect(document.activeElement?.textContent).toContain("no longer current"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(line.isConnected ? line : document.querySelector("[data-site]")));
    expect(part()).toBeNull();
  });

  it("goes from a found list to another address, with the address in the field", async () => {
    serve();
    const { user } = await listedPart();
    await user.click(within(part()).getByRole("button", { name: "Another address" }));
    const field = screen.getByLabelText("The address of your website") as HTMLInputElement;
    expect(field.value).toBe("https://marlo.example");
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  const answers = (status: number, code: string, message: string) => () =>
    Promise.resolve(new Response(JSON.stringify({ error: { code, message } }), { status }));

  it.each([
    [500, "internal", "Sosia could not write that. Nothing was changed."],
    [409, "mirror", "This twin is a mirror."],
  ])("does not know what was taken after an answer of %i %s", async (status, code, message) => {
    serve();
    const { user } = await listedPart();
    meddle((url) => (url.includes("/api/pages/take") ? answers(status, code, message)() : null));
    await user.click(within(part()).getByRole("button", { name: "Take 12 pages" }));
    expect(await within(part()).findByText(UNKNOWN, { exact: false })).toBeTruthy();
    expect(part().textContent).not.toContain("Nothing was changed");
  });

  const oneFails = (reason = "The page answered with status 500.") => ({
    "/api/pages/take": (_u: URL, init: RequestInit) => {
      const urls = urlsOf(init);
      return urls.length > 1
        ? { body: { added: urls.slice(1).map((u) => added(u)), failed: [{ url: urls[0]!, reason }] } }
        : { body: { added: urls.map((u) => added(u)), failed: [] } };
    },
  });
  const again = () => within(part()).getByRole("button", { name: /Try again.*Title work/ });

  async function failedPart(reason?: string) {
    serve(oneFails(reason), { siteIn: () => 3 });
    const done = await listedPart();
    await done.user.click(within(part()).getByRole("button", { name: "Take 12 pages" }));
    await within(part()).findByText("11 taken.");
    await rest();
    return done;
  }

  it("says the same after a Try again that got no answer", async () => {
    const { user } = await failedPart();
    let stopped = false;
    meddle((url) => {
      if (url.includes("/api/pages/take")) stopped = true;
      return stopped ? dead() : null;
    });
    await user.click(again());
    expect(await within(part()).findByText(UNKNOWN, { exact: false })).toBeTruthy();
    expect(part().textContent).not.toContain("Nothing was changed");
  });

  it.each(["Close", "See which papers"])("never aborts a Try again when %s is pressed, and shows its result later", async (name) => {
    const { user } = await failedPart();
    let signal: AbortSignal | undefined;
    let finish = () => {};
    const real = vi.mocked(fetch).getMockImplementation()!;
    meddle((url, init) => {
      if (!url.includes("/api/pages/take")) return null;
      signal = init!.signal!;
      return new Promise((resolve) => (finish = () => resolve(real(url, init))));
    });
    await user.click(again());
    await user.click(screen.getByRole("button", { name }));
    expect(signal!.aborted).toBe(false);
    expect(siteRow().textContent).toContain("11 taken, 1 not.");
    await act(async () => finish());
    await waitFor(() => expect(siteRow().textContent).toContain("12 taken."));
    await user.click(within(pagesIn()).getByRole("button", { name: /^Open/ }));
    expect(within(part()).getByText("12 taken.")).toBeTruthy();
  });

  it("keeps the typed address when looking fails after the part was closed and opened again, and says so on the line", async () => {
    serve();
    let fail = () => {};
    meddle((url) =>
      url.includes("/api/pages/list")
        ? new Promise((resolve) => (fail = () => resolve(new Response(JSON.stringify({ error: { code: "bad_request", message: "Sosia could not reach that address." } }), { status: 400 }))))
        : null,
    );
    const { user, line } = await open();
    await find(user);
    await user.click(within(part()).getByRole("button", { name: "Close" }));
    await user.click(line);
    await act(async () => fail());
    const field = () => screen.getByLabelText("The address of your website") as HTMLInputElement;
    await waitFor(() => expect(field().value).toBe("https://marlo.example"));

    // Closed and opened again after the failure: the address is still there.
    await user.click(within(part()).getByRole("button", { name: "Close" }));
    await user.click(line);
    expect(field().value).toBe("https://marlo.example");

    // A failure while the part is closed shows on its line.
    await rest();
    await user.click(within(part()).getByRole("button", { name: "Find its pages" }));
    await user.click(within(part()).getByRole("button", { name: "Close" }));
    await act(async () => fail());
    await waitFor(() => expect(siteRow().textContent).toContain("Sosia could not open marlo.example. Nothing was taken."));
    expect(line.textContent).toMatch(/^Open/);
  });

  it("offers no Try again for a forgotten page, and says what is so", async () => {
    await failedPart("This document was forgotten, so it is not taken back");
    expect(within(part()).getByText("You forgot this page, so it is not taken again.")).toBeTruthy();
    expect(within(part()).getByRole("heading", { name: "1 was not taken:" })).toBeTruthy();
    expect(within(part()).queryByRole("button", { name: /Try again/ })).toBeNull();
  });

  it.each(["http://marlo.example", "marlo.example"])("says what %s lacks", async (address) => {
    const server = serve();
    const { user } = await open();
    await find(user, address);
    expect(await within(part()).findByText("Only an address that starts with https:// can be opened.")).toBeTruthy();
    expect(server.calls.some((c) => c.url.pathname === "/api/pages/list")).toBe(false);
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
