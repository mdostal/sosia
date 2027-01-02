// The window as a whole: the code from the address is traded for a key, once.
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App.tsx";
import { OWN_WORDS } from "../parts/states.ts";
import { fakeServer, STATUS } from "./fake-server.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

const twin = { "/api/status": { body: { twin: STATUS } }, "/api/facts": { body: { items: [], next: null } } };

describe("who holds the records changes while another page is open (rt-87)", () => {
  afterEach(() => vi.useRealTimers());
  const at = (mode: string) => ({ twin: { ...STATUS, mode } });
  const SWITCHING = { twin: null, busy: { what: "switch", since: "2027-01-03T12:00:00.000Z" } };
  const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const open = (hash: string, more = {}) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    sessionStorage.setItem("sosia-key", "k-1");
    history.replaceState(null, "", `/${hash}`);
    const now: { status: object } = { status: at("mirror") };
    fakeServer({ ...twin, "/api/status": () => ({ body: now.status }), ...more });
    render(<App />);
    return now;
  };

  it.each([["own", "mirror"], ["mirror", "own"]])("Home follows from %s to %s without a reload", async (from, to) => {
    const now = open("");
    now.status = at(from);
    await later(3100);
    const copy = () => screen.queryByText("GigRadar owns this") !== null;
    expect(copy()).toBe(from === "mirror");
    now.status = SWITCHING;
    await later(3100);
    now.status = at(to);
    await later(1100);
    expect(copy()).toBe(to === "mirror");
  });

  it("a switch too short to be seen running is followed too, and the focus in the menu stays there", async () => {
    const now = open("");
    await later(3100);
    expect(screen.getByText("GigRadar owns this")).toBeTruthy();
    const menu = screen.getByRole("link", { name: /Home/ });
    menu.focus();
    now.status = at("own");
    await later(3100);
    expect(screen.queryByText("GigRadar owns this")).toBeNull();
    expect(document.activeElement).toBe(menu);
  });

  it("the focus that stands in the page stays there", async () => {
    const now = open("");
    await later(3100);
    const step = screen.getByRole("list", { name: "First steps" }).querySelector("a")!;
    step.focus();
    now.status = at("own");
    await later(3100);
    expect(document.activeElement).toBe(step);
  });

  it("the focus goes to the title only when what had it is gone", async () => {
    const now = open("");
    await later(3100);
    screen.getByRole("link", { name: OWN_WORDS.go }).focus();
    now.status = at("own");
    await later(3100);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });
});

describe("the window", () => {
  it("trades the code in the address for a key, keeps it for the tab and takes the code out of the address", async () => {
    history.replaceState(null, "", "/#pagecode123");
    const { calls } = fakeServer({ ...twin, "/api/start": (_url, init) => ({ body: JSON.parse(String(init.body)).code === "pagecode123" ? { key: "k-1" } : {} }) });
    render(<App />);
    expect(await screen.findByRole("list", { name: "In your twin" })).toBeTruthy();
    expect(calls[0]!.url.pathname).toBe("/api/start");
    expect(sessionStorage.getItem("sosia-key")).toBe("k-1");
    expect(location.hash).toBe("");
  });

  it("has one main part, one h1, a way past the navigation, and Sosia's name", async () => {
    sessionStorage.setItem("sosia-key", "k-1");
    fakeServer(twin);
    render(<App />);
    await screen.findByRole("list", { name: "In your twin" });
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Skip to the page" }).getAttribute("href")).toBe("#main");
    expect(screen.getByRole("navigation", { name: "Sosia" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Home/ }).getAttribute("aria-current")).toBe("page");
  });

  it("asks for the typed code when there is no key, and goes on with it", async () => {
    fakeServer({ ...twin, "/api/start": (_url, init) => (JSON.parse(String(init.body)).code === "ABCDE-FGHJK" ? { body: { key: "k-2" } } : { status: 401, body: { error: { code: "session_ended", message: "That code does not work, or was used already." } } }) });
    render(<App />);
    expect(await screen.findByRole("region", { name: "Code needed" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Session ended" })).toBeNull();
    const field = screen.getByLabelText("Code from the terminal");
    await userEvent.type(field, "WRONG-CODE0{Enter}");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/used already/);
    expect(alert.textContent).toMatch(/sosia app/);
    expect(alert.textContent).not.toMatch(/did not answer/);
    await userEvent.clear(field);
    await userEvent.type(field, "abcde-fghjk{Enter}");
    expect(await screen.findByRole("list", { name: "In your twin" })).toBeTruthy();
    expect(sessionStorage.getItem("sosia-key")).toBe("k-2");
  });

  it("says a code in the address that was used already is used, not that Sosia is down", async () => {
    history.replaceState(null, "", "/#usedcode123");
    fakeServer({ "/api/start": { status: 401, body: { error: { code: "session_ended", message: "That code does not work, or was used already." } } } });
    render(<App />);
    const state = await screen.findByRole("region", { name: "Code used already" });
    expect(state.textContent).toMatch(/sosia app/);
    expect(state.textContent).not.toMatch(/closed from another place|did not answer/);
    expect(screen.getByLabelText("Code from the terminal")).toBeTruthy();
  });

  it("says Sosia did not answer only when it did not", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    render(<App />);
    expect(await screen.findByRole("region", { name: "Code needed" })).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Code from the terminal"), "ABCDE-FGHJK{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/did not answer/);
  });

  it("drops a key the server no longer takes and asks again", async () => {
    sessionStorage.setItem("sosia-key", "old");
    fakeServer({ "/api/status": { status: 401, body: { error: { code: "session_ended", message: "Start Sosia again." } } } });
    render(<App />);
    expect(await screen.findByRole("region", { name: "Session ended" })).toBeTruthy();
    expect(sessionStorage.getItem("sosia-key")).toBeNull();
  });

  it("applies the less-motion choice kept in this browser", async () => {
    localStorage.setItem("sosia-motion", "reduce");
    sessionStorage.setItem("sosia-key", "k-1");
    fakeServer(twin);
    render(<App />);
    await screen.findByRole("list", { name: "In your twin" });
    expect(document.documentElement.dataset.motion).toBe("reduce");
  });
});
