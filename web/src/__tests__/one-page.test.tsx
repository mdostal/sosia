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
  expect((await screen.findByRole("alert")).textContent).toBe("That is not on file. That does not mean no.");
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
