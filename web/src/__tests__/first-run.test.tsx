// First run in the window (ap-02): the name, one empty twin, and the made-up one to look at.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DemoBar } from "../parts/Busy.tsx";
import { Home } from "../screens/Home.tsx";
import { OpeningAgain } from "../screens/settings/ThisApp.tsx";
import { fakeServer, STATUS } from "./fake-server.ts";

/** The fake server answers by path; this lets "POST /api/twin" and "/api/status" be written as one table. */
function server(table: Record<string, { status?: number; body: unknown }>) {
  const routes: Record<string, (url: URL, init: RequestInit) => { status?: number; body: unknown }> = {};
  for (const [key, reply] of Object.entries(table)) {
    const [method, path] = key.includes(" ") ? key.split(" ") : ["GET", key];
    const before = routes[path!];
    routes[path!] = (url, init) => ((init.method ?? "GET") === method ? reply : before ? before(url, init) : { status: 405, body: { error: { code: "bad_request", message: "No." } } });
  }
  return fakeServer(routes).calls;
}
const sent = (calls: ReturnType<typeof server>, route: string) => {
  const [method, path] = route.split(" ");
  return calls.filter((c) => (c.init.method ?? "GET") === method && c.url.pathname === path);
};

const EMPTY = { ...STATUS, skills: 0, skillsWithLevel: 0, facts: 0, factsConfirmed: 0, evidence: 0, ownPassages: 0, heldEvidence: 0, held: {} };

// The brand's film.js measures real SVG paths, which happy-dom cannot (a length of 0 never ends);
// the real film runs in web/e2e/first-run.spec.ts. Here a stand-in records what was drawn.
const drawn: number[] = [];
const realFilm = window.SosiaFilm;
beforeEach(() => {
  sessionStorage.setItem("sosia-key", "k");
  document.documentElement.dataset.motion = "full";
  drawn.length = 0;
  window.SosiaFilm = () => ({ render: (t: number) => void drawn.push(t), duration: 11.5 });
});
afterEach(() => {
  window.SosiaFilm = realFilm;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.motion;
});

describe("first run", () => {
  it("asks only for a name, then shows one empty twin and what can be done next", async () => {
    const calls = server({ "/api/status": { body: { twin: null } }, "POST /api/twin": { status: 201, body: { twin: EMPTY } } });
    render(<Home onSessionEnded={() => {}} />);
    const name = await screen.findByLabelText("What are you called?");
    // Nothing but the name: no account, no address, no model.
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.queryByLabelText(/password|e-?mail|address|model|key/i)).toBeNull();
    await userEvent.type(name, "Robin Vale{Enter}");
    expect(await screen.findByRole("region", { name: "Empty" })).toBeTruthy();
    expect(screen.getByText(/Your twin is made/)).toBeTruthy();
    const next = screen.getByRole("list", { name: "What you can do next" });
    expect(next.textContent).toMatch(/who thinks/i);
    expect(next.textContent).toMatch(/sosia import gigradar/);
    expect(JSON.parse(String(sent(calls, "POST /api/twin")[0]?.init.body))).toEqual({ name: "Robin Vale" });
  });

  it("can be finished with the keyboard alone", async () => {
    server({ "/api/status": { body: { twin: null } }, "POST /api/twin": { status: 201, body: { twin: EMPTY } } });
    render(<Home onSessionEnded={() => {}} />);
    await screen.findByLabelText("What are you called?");
    const user = userEvent.setup();
    await user.tab();
    // The first stop on the page is the name; then the button that makes the twin.
    expect(document.activeElement).toBe(screen.getByLabelText("What are you called?"));
    await user.keyboard("Robin Vale");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Make my twin" }));
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("region", { name: "Empty" })).toBeTruthy();
  });

  it("says what is wrong with a name and keeps it", async () => {
    server({ "/api/status": { body: { twin: null } }, "POST /api/twin": { status: 400, body: { error: { code: "bad_request", message: "A name needs a letter in it." } } } });
    render(<Home onSessionEnded={() => {}} />);
    const name = await screen.findByLabelText("What are you called?");
    await userEvent.type(name, "   {Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/at least one letter/);
    await userEvent.clear(name);
    await userEvent.type(name, "Rö{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/needs a letter/);
    expect((name as HTMLInputElement).value).toBe("Rö");
    expect(name.getAttribute("aria-invalid")).toBe("true");
  });

  it("looks at the made-up twin, and tells the window it changed", async () => {
    const calls = server({ "/api/status": { body: { twin: null } }, "POST /api/demo": { body: { demo: true } } });
    const changed = vi.fn();
    render(<Home onSessionEnded={() => {}} onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: "Look at a made-up one first" }));
    await waitFor(() => expect(changed).toHaveBeenCalledOnce());
    expect(sent(calls, "POST /api/demo").length > 0).toBe(true);
  });

  it("opens a twin that is already there at once, with no film", async () => {
    server({ "/api/status": { body: { twin: STATUS, opening: "new" } }, "/api/facts": { body: { items: [], total: 0 } } });
    render(<Home onSessionEnded={() => {}} />);
    expect(await screen.findByRole("list", { name: "In your twin" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "The opening" })).toBeNull();
  });
});

describe("the opening film", () => {
  it("plays on the very first start with Skip focused, and Skip ends it and marks it seen", async () => {
    const calls = server({ "/api/status": { body: { twin: null, opening: "new" } }, "POST /api/opening": { body: { opening: "seen" } } });
    render(<Home onSessionEnded={() => {}} />);
    const skip = await screen.findByRole("button", { name: "Skip" });
    expect(screen.getByRole("region", { name: "The opening" })).toBeTruthy();
    expect(document.activeElement).toBe(skip);
    fireEvent.click(skip);
    expect(screen.queryByRole("region", { name: "The opening" })).toBeNull();
    await waitFor(() => expect(sent(calls, "POST /api/opening").length > 0).toBe(true));
    // It ends on its last frame, the logo, and first run is there with the logo.
    expect(drawn.at(-1)).toBe(11.5);
    expect(screen.getAllByAltText(/Two people face each other/).length).toBeGreaterThan(0);
  });

  it("any key ends it at once", async () => {
    server({ "/api/status": { body: { twin: null, opening: "new" } }, "POST /api/opening": { body: { opening: "seen" } } });
    render(<Home onSessionEnded={() => {}} />);
    await screen.findByRole("button", { name: "Skip" });
    fireEvent.keyDown(window, { key: "q" });
    expect(screen.queryByRole("region", { name: "The opening" })).toBeNull();
  });

  it("a press ends it at once", async () => {
    server({ "/api/status": { body: { twin: null, opening: "new" } }, "POST /api/opening": { body: { opening: "seen" } } });
    render(<Home onSessionEnded={() => {}} />);
    fireEvent.pointerDown(await screen.findByRole("region", { name: "The opening" }));
    expect(screen.queryByRole("region", { name: "The opening" })).toBeNull();
  });

  it("is not played on a later start", async () => {
    server({ "/api/status": { body: { twin: null } } });
    render(<Home onSessionEnded={() => {}} />);
    await screen.findByLabelText("What are you called?");
    expect(screen.queryByRole("region", { name: "The opening" })).toBeNull();
  });

  it("with less motion nothing is played; it still counts as seen", async () => {
    document.documentElement.dataset.motion = "reduce";
    const calls = server({ "/api/status": { body: { twin: null, opening: "new" } }, "POST /api/opening": { body: { opening: "seen" } } });
    render(<Home onSessionEnded={() => {}} />);
    await screen.findByLabelText("What are you called?");
    expect(screen.queryByRole("region", { name: "The opening" })).toBeNull();
    await waitFor(() => expect(sent(calls, "POST /api/opening").length > 0).toBe(true));
  });

  it("Settings plays it again, and never with less motion", async () => {
    render(<OpeningAgain />);
    fireEvent.click(screen.getByRole("button", { name: "Play the opening again" }));
    expect(screen.getByRole("region", { name: "The opening" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.queryByRole("region", { name: "The opening" })).toBeNull();
    document.documentElement.dataset.motion = "reduce";
    fireEvent.click(screen.getByRole("button", { name: "Play the opening again" }));
    expect(screen.queryByRole("region", { name: "The opening" })).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/Less motion/);
  });
});

describe("the made-up twin's bar", () => {
  it("leaves the made-up twin", async () => {
    const calls = server({ "DELETE /api/demo": { body: { demo: false, deleted: true } } });
    const left = vi.fn();
    render(<DemoBar onLeft={left} />);
    expect(screen.getByRole("region", { name: "Made-up twin" }).textContent).toMatch(/made-up twin/);
    fireEvent.click(screen.getByRole("button", { name: /Leave it/ }));
    await waitFor(() => expect(left).toHaveBeenCalledOnce());
    expect(sent(calls, "DELETE /api/demo").length > 0).toBe(true);
  });
});
