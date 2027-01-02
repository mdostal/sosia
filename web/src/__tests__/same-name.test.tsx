// "Are these one?" on Waiting: asked, answered and taken back. All names are made up.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Waiting } from "../screens/Waiting.tsx";
import { fakeServer, STATUS } from "./fake-server.ts";

const side = (id: number, more = {}) => ({ id, link: `sosia:fact/${id}`, name: "Ash Glazing", kind: "skill", employer: null, from: null, to: null, ties: [], sources: 1, yes: id === 2, ...more });
const pair = (more = {}) => ({ kind: "skill", own: side(2), other: side(1, { from: "2019", sources: 2 }), denied: false, ...more });
const routes = (same: unknown[], reply: unknown, mode = "own") => ({
  "/api/status": { body: { twin: { ...STATUS, mode } } },
  "/api/facts": { body: { items: [], next: null } },
  "/api/waiting": { body: { items: [], next: null, ...(same.length ? { same } : {}) } },
  "/api/same-name": reply as never,
});
const sent = (calls: Array<{ url: URL; init: RequestInit }>) => calls.filter((one) => one.url.pathname === "/api/same-name").map((one) => JSON.parse(String(one.init.body)));
beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

it("asks when nothing else waits, and takes the yes back by its join", async () => {
  const { calls } = fakeServer(routes([pair()], { body: { join: 7 } }));
  render(<Waiting onSessionEnded={() => {}} />);
  expect(await screen.findByRole("heading", { name: "Are these one? Ash Glazing" })).toBeTruthy();
  expect(screen.getByRole("heading", { level: 1, name: "Waiting for your yes" })).toBeTruthy();
  expect(screen.getByText(/2019 to end unknown · 2 sources/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Yes, one, Ash Glazing" }));
  expect(await screen.findByText(/One\. It has the sources of both now/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Take it back, Ash Glazing" }));
  expect(await screen.findByRole("button", { name: "No, two, Ash Glazing" })).toBeTruthy();
  expect(sent(calls)).toEqual([{ own: 2, other: 1, same: true }, { takeBack: { join: 7 } }]);
});

it("keeps both after a no, which can be taken back", async () => {
  const { calls } = fakeServer(routes([pair()], { body: {} }));
  render(<Waiting onSessionEnded={() => {}} />);
  await userEvent.click(await screen.findByRole("button", { name: "No, two, Ash Glazing" }));
  expect(await screen.findByText(/Two\. Both stay/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Take it back, Ash Glazing" }));
  await screen.findByRole("button", { name: "Yes, one, Ash Glazing" });
  expect(sent(calls)).toEqual([{ own: 2, other: 1, same: false }, { takeBack: { own: 2, other: 1 } }]);
});

it("says before the press that one is a second no to a name the owner denied, and takes that no back by itself", async () => {
  const { calls } = fakeServer(routes([pair({ denied: true })], { body: {} }));
  render(<Waiting onSessionEnded={() => {}} />);
  expect(await screen.findByText(/you said no to it/)).toBeTruthy();
  expect(screen.getByText(/says no to this one too: it is a second no, and you can take it back by itself/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Yes, one, Ash Glazing" }));
  expect(await screen.findByText(/You said no to both now/)).toBeTruthy();
  expect(screen.queryByText(/second no/)).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Take it back, Ash Glazing" }));
  expect(await screen.findByText(/second no/)).toBeTruthy();
  expect(sent(calls)).toEqual([{ own: 2, other: 1, same: true }, { takeBack: { own: 2, other: 1 } }]);
});

it("says before the answer what the kept one gets, and what the other one says differently", async () => {
  const takes = [{ what: "level", value: "expert" }, { what: "life", value: "outside" }, { what: "kilnSize", value: "two metres" }], differs = [{ what: "summary", value: "Glazes of oak ash" }, { what: "credentialId", value: "N-9" }];
  fakeServer(routes([pair({ takes, differs })], { body: { join: 7 } }));
  render(<Waiting onSessionEnded={() => {}} />);
  const told = async (name: string) => Array.from((await screen.findByRole("list", { name })).children).map((one) => one.textContent);
  expect(await told("What it gets")).toEqual(["Level: expert, not confirmed by you", "Marked: outside work", "Kiln size: two metres"]);
  expect(await told("What is left out")).toEqual(["Summary: Glazes of oak ash", "Number: N-9"]);
  await userEvent.click(screen.getByRole("button", { name: "Yes, one, Ash Glazing" }));
  await screen.findByText(/One\. It has the sources/);
  expect(screen.queryByRole("list", { name: "What is left out" })).toBeNull();
});

it("says why an answer was not kept, and has no buttons on a copy of GigRadar", async () => {
  fakeServer(routes([pair()], { status: 409, body: { error: { code: "decided", message: "This question does not wait any more. Reload Waiting" } } }));
  const { unmount } = render(<Waiting onSessionEnded={() => {}} />);
  await userEvent.click(await screen.findByRole("button", { name: "Yes, one, Ash Glazing" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/does not wait any more/);
  unmount();
  fakeServer(routes([pair()], { body: {} }, "mirror"));
  render(<Waiting onSessionEnded={() => {}} />);
  await screen.findByRole("heading", { name: "Are these one? Ash Glazing" });
  expect(screen.queryByRole("button", { name: /Yes, one/ })).toBeNull();
});

it("is not there when there is nothing to ask", async () => {
  fakeServer(routes([], { body: {} }));
  render(<Waiting onSessionEnded={() => {}} />);
  await screen.findByRole("heading", { level: 1, name: "Nothing waits for your yes" });
  expect(screen.queryByRole("list", { name: "Are these one?" })).toBeNull();
});

it("shows yours beside what the other one says", async () => {
  const differs = [{ what: "level", value: "expert", yours: "advanced" }, { what: "life", value: "outside", yours: "work" }, { what: "summary", value: "Glazes of oak ash" }];
  fakeServer(routes([pair({ differs })], { body: { join: 7 } }));
  render(<Waiting onSessionEnded={() => {}} />);
  expect([...(await screen.findByRole("list", { name: "What is left out" })).children].map((li) => li.textContent)).toEqual([
    "Level: advanced is yours, the other says expert", "Marked: work is yours, the other says outside work", "Summary: Glazes of oak ash",
  ]);
});

it("does not offer one after a no to the name and a yes to the fact that came back", async () => {
  fakeServer(routes([pair({ denied: true, onlyTwo: true })], { body: {} }));
  render(<Waiting onSessionEnded={() => {}} />);
  expect(await screen.findByText(/they can only stay two/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Yes, one/ })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "No, two, Ash Glazing" }));
  expect(await screen.findByText(/Two\. Both stay/)).toBeTruthy();
});

it("does not ask of the same name below while the question is open, and does again after two", async () => {
  const fact = (id: number, name: string) => ({ link: `sosia:fact/${id}`, name, kind: "skill", summary: null, confirmed: false, denied: false, proof: 0, level: null, sources: 1, employers: [] });
  fakeServer({ ...routes([pair()], { body: {} }), "/api/facts": { body: { items: [fact(1, "Ash Glazing"), fact(3, "Slip Casting")], next: null } } });
  render(<Waiting onSessionEnded={() => {}} />);
  expect(await screen.findByRole("heading", { name: "Slip Casting" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Ash Glazing" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "No, two, Ash Glazing" }));
  expect(await screen.findByRole("heading", { name: "Ash Glazing" })).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Take it back, Ash Glazing" }));
  await screen.findByRole("button", { name: "Yes, one, Ash Glazing" });
  expect(screen.queryByRole("heading", { name: "Ash Glazing" })).toBeNull();
});
