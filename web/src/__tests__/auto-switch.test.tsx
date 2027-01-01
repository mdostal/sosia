// Settings #automatic switch and Home first-time notice (rt-28b, PANT-4793).
// Made-up people, firms, and papers only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AutoLog, AutoLook } from "../api/passes.ts";
import { AutoNotice } from "../parts/AutoNotice.tsx";
import { AutoSwitch } from "../parts/AutoSwitch.tsx";
import { readRoute, settingsAutomaticHref } from "../route.ts";
import { Home } from "../screens/Home.tsx";
import { Settings } from "../screens/Settings.tsx";
import { fakeServer, STATUS, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const NOTHING_MODEL = {
  model: null,
  here: {
    ollama: { running: false, address: "http://127.0.0.1:11434", models: [] },
    claude: { installed: false, signedIn: false },
  },
};

function makeLog(extra: Partial<AutoLog> = {}): AutoLog {
  return {
    enabled: true,
    level: "careful",
    open: true,
    passes: [],
    lines: [],
    next: null,
    disputedCount: 0,
    totalLines: 0,
    totalInUse: 0,
    totalPasses: 0,
    offSince: null,
    notice: null,
    ...extra,
  };
}

const CAREFUL_LOOK: AutoLook = {
  enabled: true,
  level: "careful",
  open: true,
  counts: { take: 12, conflicts: 1, oneSource: 5, undone: 0, other: 0, openDates: 2 },
  countsByKind: { role: 5, project: 4, skill: 3 },
  wideWouldAdd: 47,
  examples: [
    { kind: "role", name: "Harbour Engineer", employer: "Larkspur Maps", sources: 3, from: "2020", to: "2024" },
    { kind: "project", name: "Tidal Chart Rebuild", employer: "Larkspur Maps", sources: 2, from: "2022", to: "2023" },
    { kind: "skill", name: "Cartography", employer: "", sources: 2, from: null, to: null },
  ],
};

const WIDE_LOOK: AutoLook = {
  enabled: true,
  level: "wide",
  open: true,
  counts: { take: 59, conflicts: 1, oneSource: 0, undone: 0, other: 0, openDates: 2 },
  countsByKind: { role: 20, project: 24, skill: 15 },
  wideWouldAdd: 47,
  examples: [
    { kind: "role", name: "Junior Cartographer", employer: "Corrigan & Vale Print", sources: 1, from: "2016", to: "2018" },
    { kind: "project", name: "Copperplate Press Setup", employer: "Corrigan & Vale Print", sources: 1, from: "2017", to: "2018" },
    { kind: "role", name: "Map Room Intern", employer: "Bramwell Foundry", sources: 1, from: "2015", to: "2016" },
  ],
};

function lookReply(_url: URL, init: RequestInit): Reply {
  const body = JSON.parse(String(init.body ?? "{}")) as { level?: string };
  return { body: body.level === "wide" ? WIDE_LOOK : CAREFUL_LOOK };
}

describe("route #/settings#automatic", () => {
  it("parses #/settings#automatic and #/settings?section=automatic", () => {
    expect(settingsAutomaticHref()).toBe("#/settings#automatic");
    expect(readRoute("#/settings#automatic")).toEqual({ screen: "settings", section: "automatic" });
    expect(readRoute("#/settings?section=automatic")).toEqual({ screen: "settings", section: "automatic" });
    expect(readRoute("#/settings")).toEqual({ screen: "settings" });
  });
});

describe("Settings #automatic switch (rt-28b)", () => {
  it("opens on by default at careful with counts and three examples, and lands on #automatic when opened directly", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const { calls } = fakeServer({
      "/api/model": { body: NOTHING_MODEL },
      "/api/status": { body: { twin: STATUS } },
      "/api/auto": { body: makeLog() },
      "/api/auto/look": lookReply,
    });

    render(<Settings section="automatic" onSessionEnded={() => {}} />);

    const heading = await screen.findByRole("heading", { level: 2, name: "Take in automatically" });
    const section = heading.closest("section")!;
    expect(section.id).toBe("automatic");
    await vi.waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    expect(document.activeElement).toBe(heading);

    const sw = await within(section).findByRole("switch", { name: "Automatic acceptance is on" });
    expect(sw.getAttribute("aria-checked")).toBe("true");

    const careful = within(section).getByRole("radio", { name: /Careful/ });
    const wide = within(section).getByRole("radio", { name: /Wide/ });
    expect(careful.getAttribute("aria-checked")).toBe("true");
    expect(wide.getAttribute("aria-checked")).toBe("false");
    expect(careful.textContent).toContain("Would take 12 lines now");
    expect(careful.textContent).toContain("Harbour Engineer at Larkspur Maps, 2020–2024 (3 sources)");
    expect(careful.textContent).toContain("Tidal Chart Rebuild at Larkspur Maps, 2022–2023 (2 sources)");
    expect(careful.textContent).toContain("Cartography (2 sources)");
    expect(wide.textContent).toContain("Would take 59 lines now");
    expect(wide.textContent).toContain("47 more lines than careful");

    // Look was called for careful and wide when the section opened.
    expect(calls.filter((c) => c.url.pathname === "/api/auto/look")).toHaveLength(2);
    // Never says "round".
    expect(section.textContent!.toLowerCase()).not.toContain("round");
  });

  it("previews how many more lines wide would take BEFORE saving or running a pass", async () => {
    const { calls } = fakeServer({
      "/api/status": { body: { twin: STATUS } },
      "/api/auto": { body: makeLog() },
      "/api/auto/look": lookReply,
      "/api/auto/set": (_url, init) => {
        const body = JSON.parse(String(init.body));
        return { body: { enabled: true, level: body.level ?? "wide" } };
      },
      "/api/auto/run": { body: { pass: 2, level: "wide", taken: 47, stopped: false } },
    });

    render(<AutoSwitch onSessionEnded={() => {}} />);
    const wide = await screen.findByRole("radio", { name: /Wide/ });
    await userEvent.click(wide);

    // Nothing written yet! Preview box asks first.
    expect(calls.some((c) => c.url.pathname === "/api/auto/set" || c.url.pathname === "/api/auto/run")).toBe(false);
    const confirm = screen.getByRole("region", { name: "Switch to wide?" });
    expect(confirm.textContent).toContain("47 more lines");
    expect(confirm.textContent).toContain("Nothing has been taken in at wide yet.");
    expect(document.activeElement).toBe(wide);

    // Stay on careful cancels without writing.
    await userEvent.click(within(confirm).getByRole("button", { name: "Stay on careful" }));
    expect(screen.queryByRole("region", { name: "Switch to wide?" })).toBeNull();
    expect(calls.some((c) => c.url.pathname === "/api/auto/set")).toBe(false);

    // Pick wide again and confirm: saves wide and runs a pass.
    await userEvent.click(wide);
    await userEvent.click(screen.getByRole("button", { name: "Use wide and run a pass" }));
    await vi.waitFor(() => expect(calls.some((c) => c.url.pathname === "/api/auto/run")).toBe(true));
    const setCall = calls.find((c) => c.url.pathname === "/api/auto/set")!;
    expect(JSON.parse(String(setCall.init.body))).toEqual({ level: "wide" });
    expect(screen.getByText(/Saved: wide\. Ran a pass: 47 lines taken in\./)).toBeTruthy();
  });

  it("turns off with date and link to the list, and turning back on runs a pass while keeping focus on the switch", async () => {
    let enabled = true;
    const offDate = "2026-12-28T09:15:00.000Z";
    const { calls } = fakeServer({
      "/api/status": { body: { twin: STATUS } },
      "/api/auto": () => ({ body: makeLog({ enabled, offSince: enabled ? null : offDate }) }),
      "/api/auto/look": lookReply,
      "/api/auto/set": (_url, init) => {
        const body = JSON.parse(String(init.body)) as { enabled?: boolean };
        enabled = body.enabled ?? enabled;
        return {
          body: enabled
            ? { enabled: true, level: "careful", pass: { pass: 1, level: "careful", taken: 3, stopped: false } }
            : { enabled: false, level: "careful" },
        };
      },
    });

    render(<AutoSwitch onSessionEnded={() => {}} />);
    const sw = await screen.findByRole("switch", { name: "Automatic acceptance is on" });
    await userEvent.click(sw);

    await vi.waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("false"));
    expect(document.activeElement).toBe(sw);
    expect(screen.getByText(/Off since 2026-12-28\./)).toBeTruthy();
    expect(screen.getByText(/Off stops new ones\. What was taken in stays; undo it in the list\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Taken in automatically" }).getAttribute("href")).toBe("#/waiting?tab=auto");

    // Levels are disabled while off.
    expect(screen.getByRole("radio", { name: /Careful/ }).getAttribute("aria-disabled")).toBe("true");

    // Turn back on -> runs a pass and keeps focus on the switch.
    await userEvent.click(sw);
    await vi.waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("true"));
    expect(document.activeElement).toBe(sw);
    expect(screen.getByText(/Turned on at careful\. Ran a pass: 3 lines taken in\./)).toBeTruthy();
    expect(calls.filter((c) => c.url.pathname === "/api/auto/set")).toHaveLength(2);
  });

  it("handles keyboard-only navigation on the switch and both levels, keeping focus on them", async () => {
    fakeServer({
      "/api/status": { body: { twin: STATUS } },
      "/api/auto": { body: makeLog() },
      "/api/auto/look": lookReply,
    });

    render(<AutoSwitch onSessionEnded={() => {}} />);
    const careful = await screen.findByRole("radio", { name: /Careful/ });
    const wide = screen.getByRole("radio", { name: /Wide/ });

    careful.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(wide);
    expect(wide.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("region", { name: "Switch to wide?" })).toBeTruthy();

    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(careful);
    expect(careful.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("region", { name: "Switch to wide?" })).toBeNull();
  });

  it("keeps the switch unchanged on failure and shows what happened, Nothing was changed, and Try again", async () => {
    let fail = true;
    fakeServer({
      "/api/status": { body: { twin: STATUS } },
      "/api/auto": { body: makeLog() },
      "/api/auto/look": lookReply,
      "/api/auto/set": () =>
        fail
          ? { status: 500, body: { error: { code: "failed", message: "The twin is busy with a backup." } } }
          : { body: { enabled: false, level: "careful" } },
    });

    render(<AutoSwitch onSessionEnded={() => {}} />);
    const sw = await screen.findByRole("switch", { name: "Automatic acceptance is on" });
    await userEvent.click(sw);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The twin is busy with a backup.");
    expect(alert.textContent).toContain("Nothing was changed. The switch stays as before.");
    expect(sw.getAttribute("aria-checked")).toBe("true");

    fail = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("false"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens read-only on a copy of GigRadar and explains why nothing is taken in there", async () => {
    const { calls } = fakeServer({
      "/api/status": { body: { twin: { ...STATUS, mode: "mirror" } } },
      "/api/auto": { body: makeLog() },
    });

    render(<AutoSwitch onSessionEnded={() => {}} />);
    expect(await screen.findByText(/It is a copy of what GigRadar holds\. Nothing is taken in automatically here/)).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(calls.some((c) => c.url.pathname === "/api/auto/look")).toBe(false);
  });
});

describe("Home first-time automatic acceptance notice (rt-28b)", () => {
  it("shows the exact notice count on Home, never calls /api/auto/look, and disappears after Look", async () => {
    const { calls } = fakeServer({
      "/api/status": { body: { twin: STATUS } },
      "/api/facts": { body: { items: [], next: null } },
      "/api/auto": { body: makeLog({ notice: { pass: 1, taken: 214 } }) },
      "/api/auto/notice": { body: { ok: true, pass: 1 } },
    });

    render(<Home onSessionEnded={() => {}} />);
    const notice = await screen.findByText(/214 lines were taken in automatically/);
    const wrap = notice.closest("section")!;
    expect(wrap.textContent).toContain("214 lines were taken in automatically, because your sources agree. None of it counts as your yes.");
    const lookLink = within(wrap).getByRole("link", { name: "Look" });
    expect(lookLink.getAttribute("href")).toBe("#/waiting?tab=auto");
    expect(within(wrap).getByRole("button", { name: "Undo all" })).toBeTruthy();
    expect(within(wrap).getByRole("button", { name: "Turn off" })).toBeTruthy();
    expect(within(wrap).getByRole("button", { name: "Close notice" })).toBeTruthy();

    // Never calls /api/auto/look at start or on Home.
    expect(calls.some((c) => c.url.pathname === "/api/auto/look")).toBe(false);

    // Clicking Look marks the notice answered and hides it.
    await userEvent.click(lookLink);
    await vi.waitFor(() => expect(calls.some((c) => c.url.pathname === "/api/auto/notice")).toBe(true));
    const answered = calls.find((c) => c.url.pathname === "/api/auto/notice")!;
    expect(JSON.parse(String(answered.init.body))).toEqual({ pass: 1 });
    expect(screen.queryByText(/214 lines were taken in automatically/)).toBeNull();
  });

  it("asks once with the exact count on Undo all, undoes in steps, and says how many stayed and why", async () => {
    const { calls } = fakeServer({
      "/api/auto": { body: makeLog({ notice: { pass: 1, taken: 214 } }) },
      "/api/auto/undo": {
        body: {
          undone: Array.from({ length: 206 }, (_, i) => i + 1),
          press: "p_0123456789abcdef:206:1-206",
          kept: Array.from({ length: 8 }, (_, i) => ({ id: 300 + i, name: `Role ${i}`, reason: "confirmed by the owner" })),
          left: 0,
          stopped: false,
        },
      },
      "/api/auto/notice": { body: { ok: true, pass: 1 } },
    });

    render(<AutoNotice mirror={false} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Undo all" }));

    expect(screen.getByRole("heading", { level: 2, name: "Undo all 214 lines?" })).toBeTruthy();
    expect(calls.some((c) => c.url.pathname === "/api/auto/undo")).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Undo all 214" }));
    expect(await screen.findByRole("heading", { level: 2, name: "206 lines undone" })).toBeTruthy();
    expect(screen.getByText(/8 stayed because confirmed by the owner\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Take it in again" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open list" }).getAttribute("href")).toBe("#/waiting?tab=auto");
    expect(calls.some((c) => c.url.pathname === "/api/auto/notice")).toBe(true);
  });

  it("turns off from the notice and marks it answered", async () => {
    const { calls } = fakeServer({
      "/api/auto": { body: makeLog({ notice: { pass: 1, taken: 12 } }) },
      "/api/auto/set": { body: { enabled: false, level: "careful" } },
      "/api/auto/notice": { body: { ok: true, pass: 1 } },
    });

    render(<AutoNotice mirror={false} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Turn off" }));

    expect(await screen.findByRole("heading", { level: 2, name: "Automatic acceptance is off" })).toBeTruthy();
    expect(screen.getByText(/Off stops new ones\. What was taken in stays; undo it in the list\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("#/settings#automatic");
    expect(calls.some((c) => c.url.pathname === "/api/auto/set")).toBe(true);
    expect(calls.some((c) => c.url.pathname === "/api/auto/notice")).toBe(true);
  });

  it("hides the notice on a copy of GigRadar", async () => {
    const { calls } = fakeServer({
      "/api/auto": { body: makeLog({ notice: { pass: 1, taken: 214 } }) },
    });

    render(<AutoNotice mirror={true} onSessionEnded={() => {}} />);
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByText(/214 lines/)).toBeNull();
    expect(calls).toHaveLength(0);
  });
});
