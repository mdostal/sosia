import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OtherDevices, type DevicesView } from "../parts/OtherDevices.tsx";

const HOST = "example-box.example.test";

afterEach(() => {
  vi.restoreAllMocks();
});

function mockFetch(handlers: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const key = `${method} ${url}`;
      const body = handlers[key] ?? handlers[url];
      if (body === undefined) return new Response(JSON.stringify({ error: { code: "not_found", message: "missing" } }), { status: 404 });
      return new Response(JSON.stringify(typeof body === "function" ? body(init) : body), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

describe("OtherDevices settings", () => {
  it("shows plain-word message when Tailscale is missing", async () => {
    const view: DevicesView = {
      enabled: false,
      address: null,
      problem: null,
      devices: [],
      pairing: null,
      tailscale: { state: "missing", message: "Tailscale is not installed on this computer." },
      commandOn: null,
      commandOff: null,
    };
    mockFetch({ "GET /api/devices": view });
    render(<OtherDevices />);
    expect(await screen.findByText("Tailscale is not installed on this computer.")).toBeTruthy();
  });

  it("asks before running tailscale serve, shows address and QR code, and manages devices", async () => {
    const offView: DevicesView = {
      enabled: false,
      address: null,
      problem: null,
      devices: [],
      pairing: null,
      tailscale: { state: "ready", hostname: HOST, servePort: 443 },
      commandOn: "tailscale serve --bg --https=443 http://127.0.0.1:41234",
      commandOff: "tailscale serve --https=443 off",
    };
    const onView: DevicesView = {
      ...offView,
      enabled: true,
      address: `https://${HOST}`,
      devices: [{ id: "dev-1", name: "Phone", pairedAt: "2026-12-30T00:00:00Z", lastSeenAt: null }],
    };
    mockFetch({
      "GET /api/devices": offView,
      "POST /api/devices/enable": onView,
      "POST /api/devices/code": { code: "ABCD-EFGH", expiresAt: "2026-12-30T01:00:00Z" },
      "DELETE /api/devices/dev-1": { removed: true },
    });

    render(<OtherDevices />);
    await screen.findByRole("button", { name: "Use this computer’s address" });

    // Asks before running the command.
    fireEvent.click(screen.getByRole("button", { name: "Use this computer’s address" }));
    expect(screen.getByText("tailscale serve --bg --https=443 http://127.0.0.1:41234")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Run this command" }));
    expect(await screen.findByText(`https://${HOST}`)).toBeTruthy();
    expect(screen.getByRole("img", { name: `QR code for https://${HOST}` })).toBeTruthy();

    // Pair a device shows a short code.
    fireEvent.click(screen.getByRole("button", { name: "Pair a device" }));
    expect(await screen.findByText("ABCD-EFGH")).toBeTruthy();

    // Remove a paired device.
    expect(screen.getByText("Phone")).toBeTruthy();
    expect(screen.getByText("not here yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByText("Phone")).toBeNull());
  });
  const nodeOff: DevicesView = {
    enabled: false, mode: "node", node: { state: "stopped" }, address: null, problem: null,
    devices: [], pairing: null,
    tailscale: { state: "missing", message: "The computer’s Tailscale client is not installed." },
    commandOn: null, commandOff: null,
  };

  it("requires consent, completes separate sign-in, shows the assigned name, and turns off", async () => {
    const pending: DevicesView = { ...nodeOff, node: { state: "signed_out", authUrl: "https://login.tailscale.com/a/example" } };
    const ready: DevicesView = { ...nodeOff, node: { state: "ready", hostname: "sosia-2.example.test", renamed: true } };
    const enabled: DevicesView = { ...ready, enabled: true, address: "https://sosia-2.example.test" };
    let current = nodeOff;
    mockFetch({
      "GET /api/devices": () => current,
      "POST /api/devices/node/start": () => { current = ready; return pending; },
      "POST /api/devices/node/enable": enabled,
      "POST /api/devices/disable": nodeOff,
    });
    render(<OtherDevices />);
    fireEvent.click(await screen.findByRole("button", { name: "Give Sosia its own address" }));
    expect(screen.getByText(/This does not change this computer/)).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Add Sosia to my Tailscale network" }));
    expect((await screen.findByRole("link", { name: /Sign in to Tailscale/ })).getAttribute("href")).toBe(pending.node?.authUrl);
    const start = vi.mocked(fetch).mock.calls.find(([url]) => url === "/api/devices/node/start");
    expect(JSON.parse(String(start?.[1]?.body))).toEqual({ consent: true });
    fireEvent.click(screen.getByRole("button", { name: "I’ve signed in" }));
    expect(await screen.findByText("https://sosia-2.example.test")).toBeTruthy();
    expect(screen.getByText(/Tailscale assigned Sosia a different name/)).toBeTruthy();
    expect(screen.getByRole("img", { name: "QR code for https://sosia-2.example.test" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    fireEvent.click(screen.getByRole("button", { name: "Turn off Sosia’s connection" }));
    expect(await screen.findByText("Access from other devices is off.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pair a device" })).toBeNull();
  });

  it("can cancel pending sign-in without enabling or switching to host fallback", async () => {
    mockFetch({
      "GET /api/devices": { ...nodeOff, node: { state: "signed_out", authUrl: "https://login.tailscale.com/a/example" } },
      "POST /api/devices/disable": nodeOff,
    });
    render(<OtherDevices />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel setup" }));
    expect(await screen.findByRole("button", { name: "Give Sosia its own address" })).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "POST").map(([url]) => url)).toEqual(["/api/devices/disable"]);
  });

  it("reports missing node binary and keeps retry available", async () => {
    mockFetch({ "GET /api/devices": { ...nodeOff, node: { state: "missing", message: "Install tailscaled to give Sosia its own address." } } });
    render(<OtherDevices />);
    expect(await screen.findByText("Install tailscaled to give Sosia its own address.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Give Sosia its own address" })).toBeTruthy();
  });

  it("keeps consent and recovery available after a start error", async () => {
    mockFetch({ "GET /api/devices": nodeOff });
    render(<OtherDevices />);
    fireEvent.click(await screen.findByRole("button", { name: "Give Sosia its own address" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Sosia to my Tailscale network" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add Sosia to my Tailscale network" }).hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Use this computer’s address instead")).toBeTruthy();
  });

  it("keeps a ready node cancellable when enabling HTTPS fails", async () => {
    const ready: DevicesView = { ...nodeOff, node: { state: "ready", hostname: "sosia.example.test" } };
    mockFetch({
      "GET /api/devices": nodeOff,
      "POST /api/devices/node/start": ready,
      "POST /api/devices/disable": nodeOff,
      // Missing enable handler returns an error after enrollment succeeded.
    });
    render(<OtherDevices />);
    fireEvent.click(await screen.findByRole("button", { name: "Give Sosia its own address" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Sosia to my Tailscale network" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Finish connecting" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add Sosia to my Tailscale network" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel setup" }));
    expect(await screen.findByRole("button", { name: "Give Sosia its own address" })).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls.some(([url]) => url === "/api/devices/disable")).toBe(true);
  });

  it("can stop a node after an error to recover the host fallback", async () => {
    mockFetch({
      "GET /api/devices": { ...nodeOff, node: { state: "error", message: "Sosia could not read the connection status." } },
      "POST /api/devices/disable": nodeOff,
    });
    render(<OtherDevices />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel setup" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel setup" })).toBeNull());
    expect(vi.mocked(fetch).mock.calls.some(([url, init]) => url === "/api/devices/disable" && init?.method === "POST")).toBe(true);
    expect(screen.getByText("Use this computer’s address instead")).toBeTruthy();
  });

  const broken: DevicesView = {
    enabled: true,
    address: null,
    problem: "Another program had Sosia's place on this computer when it started, so your other devices do not reach it. Set it up again.",
    devices: [{ id: "dev-1", name: "Phone", pairedAt: "2026-12-30T00:00:00Z", lastSeenAt: "2026-12-30T12:00:00Z" }],
    pairing: null,
    tailscale: { state: "ready", hostname: HOST, servePort: 443 },
    commandOn: "tailscale serve --bg --https=443 http://127.0.0.1:41235",
    commandOff: "tailscale serve --https=443 off",
  };

  it("says when the other devices cannot reach Sosia, shows no address, and sets it up again after asking", async () => {
    mockFetch({ "GET /api/devices": broken, "POST /api/devices/enable": { ...broken, address: `https://${HOST}`, problem: null } });
    render(<OtherDevices />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/do not reach it/);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("last here Dec 30, 2026")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Set it up again" }));
    expect(screen.getByText(broken.commandOn!)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run this command" }));
    expect(await screen.findByText(`https://${HOST}`)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows on another device that devices are managed on the owner's computer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "forbidden", message: "Your devices are managed on the computer Sosia runs on." } }), { status: 403 })));
    render(<OtherDevices />);
    expect(await screen.findByText("Your devices are managed on the computer Sosia runs on.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
