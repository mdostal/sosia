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

it("says what a yes did to a name the owner denied, and offers no way back it does not have", async () => {
  fakeServer(routes([pair({ denied: true })], { body: {} }));
  render(<Waiting onSessionEnded={() => {}} />);
  expect(await screen.findByText(/you said no to it/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Yes, one, Ash Glazing" }));
  expect(await screen.findByText(/Your no covers both now/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Take it back/ })).toBeNull();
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
