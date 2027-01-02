import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OtherDevices, type DevicesView } from "../parts/OtherDevices.tsx";

// A made-up tailnet name; never a real one.
const HOST = "sosia.example-tailnet.example.test";
const COMMAND = "vulcan local-names tailnet on sosia";

afterEach(() => {
  vi.restoreAllMocks();
});

function mockFetch(handlers: Record<string, unknown>) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const key = `${method} ${url}`;
      calls.push(key);
      const body = handlers[key] ?? handlers[url];
      if (body === undefined) return new Response(JSON.stringify({ error: { code: "not_found", message: "missing" } }), { status: 404 });
      return new Response(JSON.stringify(typeof body === "function" ? body(init) : body), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

const off: DevicesView = { enabled: false, address: null, tailnet: null, name: "sosia", command: COMMAND, old: null, devices: [], pairing: null };
const ready: DevicesView = {
  ...off,
  enabled: true,
  address: `https://${HOST}`,
  tailnet: { state: "ready", message: null },
  devices: [{ id: "d1", name: "Phone", pairedAt: "2026-12-30T10:00:00.000Z", lastSeenAt: null }],
};

describe("OtherDevices settings", () => {
  it("is off until the owner lets paired devices in, and says nothing about Tailscale while off", async () => {
    const calls = mockFetch({ "GET /api/devices": off, "POST /api/devices/enable": { ...off, enabled: true } });
    render(<OtherDevices />);
    expect(await screen.findByText("Access from other devices is off.")).toBeTruthy();
    expect(screen.queryByText(COMMAND)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Let paired devices in" }));
    // No front door runs: the owner is told the one command that gives Sosia its tailnet name.
    expect(await screen.findByText(COMMAND)).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
    expect(calls).toContain("POST /api/devices/enable");
  });

  it("says in plain words what the front door reports, and looks again on request", async () => {
    const starting: DevicesView = { ...off, enabled: true, tailnet: { state: "starting", message: null } };
    let answer: DevicesView = starting;
    mockFetch({ "GET /api/devices": () => answer });
    render(<OtherDevices />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/putting Sosia on your tailnet/);
    expect(screen.getByText(COMMAND)).toBeTruthy();
    answer = ready;
    fireEvent.click(screen.getByRole("button", { name: "Look again" }));
    expect(await screen.findByText(`https://${HOST}`)).toBeTruthy();
    expect(screen.getByText("Sosia is on your tailnet.")).toBeTruthy();
    expect(screen.queryByText(COMMAND)).toBeNull();
  });

  it("shows the front door's own message when it sends one", async () => {
    mockFetch({ "GET /api/devices": { ...off, enabled: true, tailnet: { state: "unsafe", message: "Made-up reason from the front door." } } });
    render(<OtherDevices />);
    expect((await screen.findByRole("alert")).textContent).toBe("Made-up reason from the front door.");
  });

  it("shows the address with its QR code, pairs, renames and removes a device", async () => {
    mockFetch({
      "GET /api/devices": ready,
      "POST /api/devices/code": { code: "ABCD-EFGH", expiresAt: "2027-01-01T00:05:00.000Z" },
      "PUT /api/devices/d1": { device: { ...ready.devices[0], name: "Tablet" } },
      "DELETE /api/devices/d1": { removed: true },
    });
    render(<OtherDevices />);
    expect(await screen.findByText(`https://${HOST}`)).toBeTruthy();
    expect(screen.getByRole("img", { name: `QR code for https://${HOST}` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pair a device" }));
    expect(await screen.findByText("ABCD-EFGH")).toBeTruthy();

    expect(screen.getByText("not here yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Device name" }), { target: { value: "Tablet" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Tablet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByText("Tablet")).toBeNull());
  });

  it("asks before turning off, and forgets the pairing code", async () => {
    const calls = mockFetch({
      "GET /api/devices": ready,
      "POST /api/devices/code": { code: "ABCD-EFGH", expiresAt: "2027-01-01T00:05:00.000Z" },
      "POST /api/devices/disable": { ...ready, enabled: false, address: null },
    });
    render(<OtherDevices />);
    fireEvent.click(await screen.findByRole("button", { name: "Pair a device" }));
    expect(await screen.findByText("ABCD-EFGH")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(calls).not.toContain("POST /api/devices/disable");
    fireEvent.click(screen.getByRole("button", { name: "Turn it off" }));
    expect(await screen.findByText("Access from other devices is off.")).toBeTruthy();
    expect(screen.queryByText("ABCD-EFGH")).toBeNull();
  });

  it("tells someone who used Sosia's own node to remove that device from the tailnet, then forgets its settings", async () => {
    const calls = mockFetch({
      "GET /api/devices": { ...off, old: { mode: "node", commandOff: null } },
      "DELETE /api/devices/old": off,
    });
    render(<OtherDevices />);
    expect((await screen.findByText(/added its own device named/)).textContent).toMatch(/Tailscale admin console, under Machines/);
    fireEvent.click(screen.getByRole("button", { name: "Remove the old setup" }));
    expect(calls).not.toContain("DELETE /api/devices/old");
    fireEvent.click(screen.getByRole("button", { name: "Remove its settings" }));
    await waitFor(() => expect(screen.queryByText(/added its own device named/)).toBeNull());
    expect(calls).toContain("DELETE /api/devices/old");
  });

  it("gives someone who used the computer's own Tailscale the exact command that takes the old entry out", async () => {
    mockFetch({ "GET /api/devices": { ...off, old: { mode: "host", commandOff: "tailscale serve --https=8443 off" } } });
    render(<OtherDevices />);
    expect(await screen.findByText("tailscale serve --https=8443 off")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove the old setup" }));
    expect(screen.getByRole("button", { name: "Remove the note" })).toBeTruthy();
  });

  it("says so when Sosia has no local name to put on the tailnet", async () => {
    mockFetch({ "GET /api/devices": { ...off, enabled: true, name: null, command: null } });
    render(<OtherDevices />);
    expect(await screen.findByText(/no local name on this computer/)).toBeTruthy();
  });

  it("shows on another device that devices are managed on the owner's computer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "forbidden", message: "Your devices are managed on the computer Sosia runs on." } }), { status: 403 })));
    render(<OtherDevices />);
    expect(await screen.findByText("Your devices are managed on the computer Sosia runs on.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
