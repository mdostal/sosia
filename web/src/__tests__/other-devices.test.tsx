import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OtherDevices, type DevicesView } from "../parts/OtherDevices.tsx";

const HOST = "example-box.tail-example.ts.net";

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

  it("asks before running tailscale serve, shows address and QR code, warns on Funnel, and manages devices", async () => {
    const offView: DevicesView = {
      enabled: false,
      address: null,
      devices: [],
      pairing: null,
      tailscale: {
        state: "ready",
        hostname: HOST,
        servePort: 443,
        funnelOnPort: true,
        commandOn: ["serve", "--bg", "--https=443", "http://127.0.0.1:41234"],
        commandOff: ["serve", "--https=443", "off"],
      },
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
    expect((await screen.findByRole("alert")).textContent).toMatch(/Tailscale Funnel is turned on/);

    // Asks before running the command.
    fireEvent.click(screen.getByRole("button", { name: "Turn on for my other devices" }));
    expect(screen.getByText("tailscale serve --bg --https=443 http://127.0.0.1:41234")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Run this command" }));
    expect(await screen.findByText(`https://${HOST}`)).toBeTruthy();
    expect(screen.getByRole("img", { name: `QR code for https://${HOST}` })).toBeTruthy();

    // Pair a device shows a short code.
    fireEvent.click(screen.getByRole("button", { name: "Pair a device" }));
    expect(await screen.findByText("ABCD-EFGH")).toBeTruthy();

    // Remove a paired device.
    expect(screen.getByText("Phone")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByText("Phone")).toBeNull());
  });
});
