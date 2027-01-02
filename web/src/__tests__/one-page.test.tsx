// One thing, one page (finding 2 of the visual check): a link to a fact opens its drawn page, with its row, in the tab that
// lists it; on a screen without such a tab the same page stands over the margin. All names are made up.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { SourcePanel } from "../parts/SourcePanel.tsx";
import { Record } from "../screens/Record.tsx";
import { fact, fakeServer, openedFact, STATUS, type Routes } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

const line = (id: number, name: string, extra: object = {}) => ({ name, link: `sosia:fact/${id}`, state: "yes", takenIn: false, from: null, to: null, sources: [], ...extra });
const MAPS = fact(1, "Larkspur Maps", { kind: "employer", confirmed: true, roles: { count: 3, latest: "Map developer", state: "waits", takenIn: false } });
const routes = (extra: Routes = {}): Routes => ({
  "/api/status": { body: { twin: STATUS } },
  "/api/facts": (url) => ({ body: { items: url.searchParams.get("group") === "jobs" ? [MAPS] : url.searchParams.get("kind")?.startsWith("skill") ? [fact(7, "Press tools", { proof: 1, fresh: { score: null } })] : url.searchParams.get("kind")?.startsWith("client") ? [fact(9, "Orrin Ferry", { kind: "client", proof: 1 })] : [], next: null } }),
  "/api/opened/1": { body: openedFact(1, "Larkspur Maps", { kind: "employer", state: "yes" }, { groups: [{ kind: "roles", lines: [line(2, "Map developer")] }] }) },
  "/api/opened/2": { body: openedFact(2, "Map developer", { kind: "role", state: "yes" }, { groups: [{ kind: "employers", lines: [line(1, "Larkspur Maps")] }] }) },
  "/api/opened/7": { body: openedFact(7, "Press tools", { state: "yes" }, { groups: [{ kind: "employers", lines: [line(1, "Larkspur Maps", { ownWord: true })] }] }) },
  "/api/opened/9": { body: openedFact(9, "Orrin Ferry", { kind: "client" }) },
  ...extra,
});
const at = (link: string) => {
  history.replaceState(null, "", `#/record?open=${encodeURIComponent(link)}`);
  return render(<Record open={link} onSessionEnded={() => {}} />);
};
const NOT_SHOWN = "There is nothing to show here now. That does not mean no.";
const title = (name: string) => screen.findByRole("heading", { level: 2, name });

it("a link opens the page in its tab, asks the list for its row, takes the focus, and leaves the address when closed", async () => {
  const { calls } = fakeServer(routes());
  at("sosia:fact/7");
  const head = await title("Press tools");
  await waitFor(() => expect(document.activeElement).toBe(head));
  expect(screen.getByRole("button", { name: "Technologies" }).getAttribute("aria-pressed")).toBe("true");
  expect(calls.find((one) => one.url.pathname === "/api/facts")!.url.searchParams.get("upTo")).toBe("sosia:fact/7");
  expect(screen.queryByRole("complementary")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(location.hash).toBe("#/record?view=technologies");
  expect((document.activeElement as HTMLElement).textContent).toContain("Press tools");
});

it("a link to a role opens it on its employer's row, one step from the employer's page", async () => {
  fakeServer(routes());
  at("sosia:fact/2");
  await title("Map developer");
  await userEvent.click(screen.getByRole("button", { name: "Back to Larkspur Maps" }));
  await title("Larkspur Maps");
});

it("a job's row is its employer with the latest role and how many there are, and says yes only for all of them", async () => {
  fakeServer(routes());
  render(<Record open={null} onSessionEnded={() => {}} />);
  const row = (await screen.findByRole("button", { name: /Larkspur Maps/ })).closest("tr")!;
  expect(row.textContent).toContain("Map developer (3 roles)");
  expect(within(row).getByText("Not yet")).toBeTruthy();
});

it("a thing no row of its tab lists still has its page, and a fact of another kind opens under its row", async () => {
  fakeServer(routes({ "/api/opened/8": { body: openedFact(8, "Evening lamps") } }));
  const first = at("sosia:fact/8");
  await title("Evening lamps");
  first.unmount();
  at("sosia:fact/9");
  await title("Orrin Ferry");
  expect(screen.getByRole("button", { name: "Orrin Ferry" }).getAttribute("aria-expanded")).toBe("true");
});

it("what is not on file says so and shows the list; a withdrawn one shows its name and asks nothing", async () => {
  fakeServer(routes({ "/api/opened/5": { body: openedFact(5, "Old press", { state: "denied" }, { withdrawn: true, numbered: [{ n: 1, link: "sosia:document/1#line=1", name: "resume.txt, line 1", passage: "Old press", also: [] }] }) } }));
  const first = at("sosia:fact/99");
  expect((await screen.findByRole("alert")).textContent).toBe(NOT_SHOWN);
  expect(await screen.findByRole("table", { name: "Jobs" })).toBeTruthy();
  first.unmount();
  at("sosia:fact/5");
  const page = (await title("Old press")).closest("article")!;
  expect(await within(page).findByText("Withdrawn")).toBeTruthy();
  expect(page.textContent).not.toMatch(/You said no|not on file|Who may see it/);
});

it("the owner's own word is named at its line and has nothing to open", async () => {
  fakeServer(routes());
  render(<SourcePanel link="sosia:fact/7" onClose={() => {}} onSessionEnded={() => {}} />);
  const page = (await title("Press tools")).closest("article")!;
  expect(within(page).getByText("Your own word")).toBeTruthy();
  expect(within(page).queryByRole("button", { name: /^Source|Open the paper/ })).toBeNull();
});

it("over another screen, a paper opened from the page stands in its place, and Escape goes back one at a time", async () => {
  const close = vi.fn();
  fakeServer(routes({
    "/api/opened/7": { body: openedFact(7, "Press tools", {}, { numbered: [{ n: 1, link: "sosia:document/3#line=2", name: "notes.txt, line 2", passage: "Press tools", also: [] }] }) },
    "/api/open": { body: { link: "sosia:document/3#line=2", held: null, name: "notes.txt", note: null, lineCount: 2, lines: [{ link: "", line: 2, here: true, text: "Press tools" }] } },
  }));
  render(<SourcePanel link="sosia:fact/7" onClose={close} onSessionEnded={() => {}} />);
  await userEvent.click(await screen.findByRole("button", { name: /notes\.txt/ }));
  const paper = screen.getByRole("button", { name: "Open the paper" });
  await userEvent.click(paper);
  expect(await screen.findByRole("complementary", { name: "Source" })).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("complementary", { name: "Source" })).toBeNull();
  expect(document.activeElement).toBe(paper);
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("button", { name: "Open the paper" })).toBeNull();
  expect(close).not.toHaveBeenCalled();
  await userEvent.keyboard("{Escape}");
  expect(close).toHaveBeenCalledOnce();
});

it("the Held tab has one line for each held paper, with how many passages it keeps back", async () => {
  fakeServer(routes({
    "/api/recordings": { body: { items: [], next: null } },
    "/api/papers/held": { body: { look: { going: false, looked: 1, all: 1 }, held: 1, next: null, items: [{ link: "sosia:document/4", name: "quiet.txt", state: "held", by: "owner", reason: "owner", passages: 31 }], others: [{ why: "its recording is held", passages: 2 }] } },
  }));
  render(<Record open={null} view="held" onSessionEnded={() => {}} />);
  const list = await screen.findByRole("list", { name: "Held papers" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  expect(list.textContent).toMatch(/quiet\.txt.*31 passages held back/);
  expect(screen.getByRole("list", { name: "Held for another reason" }).textContent).toMatch(/^2 passages held back\. /);
});

it("a link that comes while something was searched opens its page in place of what was found", async () => {
  fakeServer(routes({ "/api/search": { body: { hits: [], meaning: null } } }));
  const view = render(<Record open={null} onSessionEnded={() => {}} />);
  await userEvent.type(await screen.findByRole("searchbox"), "basket weaving{Enter}");
  await screen.findByRole("region", { name: "Nothing found" });
  view.rerender(<Record open="sosia:fact/7" onSessionEnded={() => {}} />);
  await title("Press tools");
  expect(screen.queryByRole("region", { name: "Nothing found" })).toBeNull();
});

it("the menu's Record, pressed while a linked page is open, shows the list", async () => {
  fakeServer(routes());
  const view = at("sosia:fact/7");
  await title("Press tools");
  view.rerender(<Record open={null} onSessionEnded={() => {}} />);
  await screen.findByRole("table", { name: "Jobs" });
  expect(screen.queryByRole("heading", { level: 2, name: "Press tools" })).toBeNull();
});

// ---------- What only a held paper gave goes from an open page ----------

const PAPER = "sosia:document/3#line=2";
const numbered = [{ n: 1, link: PAPER, name: "cv.txt, line 2", passage: "Weaver at Larkspur Maps, 2012 to 2018", also: [] }];
const HELD_WORDS = /Larkspur|Map developer|2012|2018|cv\.txt/;
/** A job, its role and its years, known only from one paper. `held` is what the paper is now; `broken` lets the page's read fail. */
const onePaper = () => {
  const now = { held: false, broken: false };
  const page = (body: object) => () => (now.broken ? { status: 500, body: { error: { code: "internal", message: "x" } } } : now.held ? { status: 404, body: { error: { code: "not_found", message: "x" } } } : { body });
  const state = () => ({ link: "sosia:document/3", name: "cv.txt", state: now.held ? "held" : "free", by: "owner", reason: now.held ? "owner" : null });
  const server = fakeServer(routes({
    "/api/facts": (url) => ({ body: { items: now.held || url.searchParams.get("group") !== "jobs" ? [] : [MAPS], next: null } }),
    "/api/opened/1": page(openedFact(1, "Larkspur Maps", { kind: "employer", from: "2012", to: "2018" }, { groups: [{ kind: "roles", lines: [line(2, "Map developer", { from: "2012", to: "2018", sources: [1] })] }], numbered })),
    "/api/opened/2": page(openedFact(2, "Map developer", { kind: "role", from: "2012", to: "2018" }, { groups: [{ kind: "employers", lines: [line(1, "Larkspur Maps")] }], numbered })),
    "/api/open": () => ({ body: now.held ? { link: PAPER, held: "held by the owner" } : { link: PAPER, held: null, name: "cv.txt", note: null, lineCount: 2, lines: [{ link: "", line: 2, here: true, text: "Weaver" }] } }),
    "/api/papers/hold": (_url, init) => {
      if (init.method === "POST") now.held = true;
      return { body: state() };
    },
  }));
  return { now, ...server };
};
const holdIt = async () => {
  const user = userEvent.setup();
  await user.click((await screen.findAllByRole("button", { name: /cv\.txt/ }))[0]!);
  await user.click(screen.getByRole("button", { name: "Open the paper" }));
  await user.click(await screen.findByRole("button", { name: /^Hold this paper/ }));
  await screen.findByRole("button", { name: /^Let it go/ });
  return user;
};

it("over another screen: a paper held from the page takes every word it gave, also from the way back", async () => {
  onePaper();
  const { container } = render(<SourcePanel link="sosia:fact/1" onClose={() => {}} onSessionEnded={() => {}} />);
  await title("Larkspur Maps");
  await userEvent.click(screen.getByRole("link", { name: "Map developer" }));
  await title("Map developer");
  const user = await holdIt();
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(document.activeElement).toBe(await title("Not shown now"));
  expect(screen.getByRole("alert").textContent).toBe(NOT_SHOWN);
  expect(container.innerHTML).not.toMatch(HELD_WORDS);
  expect(document.title).not.toMatch(HELD_WORDS);
  expect(screen.queryByText(/^Back/)).toBeNull();
});

it("in Record, opened by its link: the held name is no title either", async () => {
  onePaper();
  at("sosia:fact/1");
  await title("Larkspur Maps");
  const user = await holdIt();
  await user.click(within(screen.getByRole("complementary", { name: "Source" })).getByRole("button", { name: "Close" }));
  const head = await title("Not shown now");
  await waitFor(() => expect(document.activeElement).toBe(head));
  expect(document.body.innerHTML).not.toMatch(HELD_WORDS);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("article")).toBeNull();
  expect(location.hash).not.toContain("open=");
  expect((document.activeElement as HTMLElement).tagName).toBe("H1");
});

it.each(["the panel", "a linked page in Record", "a row in Record"])("held in another window: %s lets go of it when the owner comes back", async (where) => {
  const { now } = onePaper();
  const { container } = where === "the panel" ? render(<SourcePanel link="sosia:fact/1" onClose={() => {}} onSessionEnded={() => {}} />) : where === "a row in Record" ? render(<Record open={null} onSessionEnded={() => {}} />) : at("sosia:fact/1");
  if (where === "a row in Record") await userEvent.click(await screen.findByRole("button", { name: /Larkspur Maps/ }));
  await title("Larkspur Maps");
  now.held = true;
  window.dispatchEvent(new Event("focus"));
  await title("Not shown now");
  expect(screen.getByRole("alert").textContent).toBe(NOT_SHOWN);
  await waitFor(() => expect(container.innerHTML).not.toMatch(HELD_WORDS));
});

it("held in another window: a page that stays does not lead back to a name that went", async () => {
  const gone = { yet: false };
  fakeServer(routes({ "/api/opened/1": () => (gone.yet ? { status: 404, body: { error: { code: "not_found", message: "x" } } } : { body: openedFact(1, "Larkspur Maps", { kind: "employer" }, { groups: [{ kind: "roles", lines: [line(2, "Map developer")] }] }) }), "/api/opened/2": { body: openedFact(2, "Map developer", { kind: "role" }) } }));
  const { container } = render(<SourcePanel link="sosia:fact/1" onClose={() => {}} onSessionEnded={() => {}} />);
  await userEvent.click(await screen.findByRole("link", { name: "Map developer" }));
  await screen.findByRole("button", { name: "Back to Larkspur Maps" });
  gone.yet = true;
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => expect(container.innerHTML).not.toContain("Larkspur"));
  await title("Map developer");
});

it("a page that cannot be read after a hold says so, shows nothing of before, and never that it is gone", async () => {
  const { now } = onePaper();
  const { container } = render(<SourcePanel link="sosia:fact/1" onClose={() => {}} onSessionEnded={() => {}} />);
  await title("Larkspur Maps");
  now.broken = true;
  const user = await holdIt();
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Sosia could not read this just now. Nothing was changed.");
  expect(container.innerHTML).not.toMatch(HELD_WORDS);
  expect(container.textContent).not.toMatch(/nothing to show|Not shown now/);
  now.broken = now.held = false;
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await title("Larkspur Maps");
});

it("coming back to the window while the server does not answer leaves the page as it is", async () => {
  const { now, calls } = onePaper();
  render(<SourcePanel link="sosia:fact/1" onClose={() => {}} onSessionEnded={() => {}} />);
  await title("Larkspur Maps");
  now.broken = true;
  const before = calls.length;
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => expect(calls.length).toBeGreaterThan(before));
  await new Promise((done) => setTimeout(done, 20));
  await title("Larkspur Maps");
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["Escape", "Close"])("a link to what is not there has the focus on its title, and %s takes it out of the address", async (how) => {
  fakeServer(routes());
  at("sosia:fact/99999");
  const head = await title("Not shown now");
  await waitFor(() => expect(document.activeElement).toBe(head));
  expect(screen.getByRole("alert").textContent).toBe(NOT_SHOWN);
  if (how === "Escape") await userEvent.keyboard("{Escape}");
  else await userEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(location.hash).toBe("#/record");
  expect((document.activeElement as HTMLElement).tagName).toBe("H1");
});

it("Escape closes the panel while its page is still being read", async () => {
  const close = vi.fn();
  fakeServer(routes({ "/api/opened/7": () => new Promise(() => {}) }));
  render(<SourcePanel link="sosia:fact/7" onClose={close} onSessionEnded={() => {}} />);
  await userEvent.keyboard("{Escape}");
  expect(close).toHaveBeenCalledOnce();
});
