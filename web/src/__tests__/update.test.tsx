// The notice of a new release, on every screen.
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { RESTART_MS, Update, type Notice } from "../parts/Update.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const sent = (calls: ReturnType<typeof fakeServer>["calls"]) => calls.map((c) => JSON.parse(String(c.init.body)) as Record<string, unknown>);
const serve = (update?: Notice, restart: Reply = { body: {} }) =>
  fakeServer({ "/api/update": (_, init) => (JSON.parse(String(init.body)).restart ? restart : { body: { present: true, ...(update ? { update } : {}) } }) });

it("says nothing when there is no release", async () => {
  const { calls } = serve();
  const { container } = render(<Update />);
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  expect(container.textContent).toBe("");
});

it("says a release is being fetched, with nothing to press", async () => {
  serve({ state: "getting", version: "9.0.0" });
  render(<Update />);
  expect((await screen.findByRole("status")).textContent).toContain("Update available: Sosia 9.0.0. Getting it now");
  expect(screen.queryByRole("button")).toBeNull();
});

it("restarts with one press, and never before it", async () => {
  const { calls } = serve({ state: "ready", version: "9.0.0" });
  render(<Update />);
  const button = await screen.findByRole("button", { name: "Restart now" });
  expect(sent(calls).some((body) => body.restart)).toBe(false);
  await userEvent.click(button);
  expect(sent(calls).filter((body) => body.restart)).toHaveLength(1);
  expect(screen.getByRole("status").textContent).toBe("Restarting Sosia…");
});

it("says so when the restart is refused, or did not happen", async () => {
  serve({ state: "ready", version: "9.0.0" }, { status: 409, body: { error: { code: "busy", message: "Something is still running." } } });
  render(<Update />);
  await userEvent.click(await screen.findByRole("button", { name: "Restart now" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Something is still running.");
  cleanup();
  serve({ state: "ready", version: "9.0.0" });
  render(<Update />);
  const button = await screen.findByRole("button", { name: "Restart now" });
  vi.useFakeTimers();
  act(() => button.click());
  await act(() => vi.advanceTimersByTimeAsync(RESTART_MS));
  expect(screen.getByRole("alert").textContent).toContain("did not restart");
});

it("sends a breaking release and a .deb to Settings", async () => {
  serve({ state: "asks", version: "9.0.0" });
  render(<Update />);
  expect((await screen.findByRole("link", { name: "See what changes" })).getAttribute("href")).toBe("#/settings#updates");
  cleanup();
  serve({ state: "shown", version: "9.0.0" });
  render(<Update />);
  expect(await screen.findByRole("link", { name: "How to install it" })).toBeTruthy();
});
