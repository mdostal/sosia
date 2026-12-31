// Other programs that may ask the twin (story ap-07), in the window. Every neighbour and token is made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readRoute } from "../route.ts";
import { Neighbours } from "../screens/Neighbours.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const body = (init: RequestInit) => JSON.parse(String(init.body ?? "null")) as Record<string, unknown>;

const FOX = { id: 1, name: "Ledger Fox", reads: ["find", "prove"], on: true, side: null, madeAt: "2026-12-01T10:00:00Z", lastAskedAt: "2026-12-02T10:00:00Z", lastAnswer: "find: answered" };
const DESK = { id: 2, name: "Harbor Desk", reads: ["status"], on: false, side: null, madeAt: "2026-12-01T11:00:00Z", lastAskedAt: null, lastAnswer: null };
const MADE_UP_TOKEN = "made-up-token-for-tests-only";

describe("neighbours", () => {
  it("copies client setups for the tailnet or this computer without embedding a token", async () => {
    const user = userEvent.setup();
    fakeServer({
      "/api/neighbours": { body: { names: false, neighbours: [] } },
      "/api/neighbours/mcp": { body: { local: "http://127.0.0.1:4312/mcp", tailnet: "https://made-up.example.test/mcp" } },
    });
    render(<Neighbours onSessionEnded={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Copy the set-up for Claude Code" }));
    expect(JSON.parse(await navigator.clipboard.readText()).mcpServers.sosia).toEqual({ type: "http", url: "https://made-up.example.test/mcp", headers: { Authorization: "Bearer ${SOSIA_TOKEN}" } });
    await user.click(screen.getByRole("button", { name: "Copy the set-up for Codex" }));
    expect(await navigator.clipboard.readText()).toContain('bearer_token_env_var = "SOSIA_TOKEN"');
    await user.click(screen.getByRole("checkbox", { name: "Set up a program on this computer" }));
    await user.click(screen.getByRole("button", { name: "Copy the set-up for Plain MCP client" }));
    expect(JSON.parse(await navigator.clipboard.readText()).url).toBe("http://127.0.0.1:4312/mcp");
  });

  it("copies the command that starts Sosia on this computer (PANT-4750)", async () => {
    const user = userEvent.setup();
    fakeServer({
      "/api/neighbours": { body: { names: false, neighbours: [] } },
      "/api/neighbours/mcp": { body: { local: "http://127.0.0.1:4312/mcp", tailnet: null, command: { command: "/made-up/Sosia.AppImage", env: { SOSIA_HOME: "/made-up/twin" } } } },
    });
    render(<Neighbours onSessionEnded={() => {}} />);
    const how = await screen.findByRole("region", { name: "How to connect one" });
    await within(how).findByText(/Sosia\.AppImage/);
    await user.click(within(how).getByRole("button", { name: "Copy the command" }));
    expect(JSON.parse(await navigator.clipboard.readText())).toEqual({ command: "/made-up/Sosia.AppImage", args: ["mcp", "--as", "its name"], env: { SOSIA_HOME: "/made-up/twin", SOSIA_TOKEN: "its token" } });
    expect(within(how).getByText("Copied.")).toBeTruthy();
    expect(within(how).queryByText(/Open Sosia there/)).toBeNull();
  });

  it("on another device, says where the full command is", async () => {
    fakeServer({
      "/api/neighbours": { body: { names: false, neighbours: [] } },
      "/api/neighbours/mcp": { body: { local: "http://127.0.0.1:4312/mcp", tailnet: null, command: null } },
    });
    render(<Neighbours onSessionEnded={() => {}} />);
    expect(await screen.findByText(/Open Sosia there to copy it/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy the command" })).toBeNull();
  });

  it("hands out no guessed command when it could not be read", async () => {
    fakeServer({ "/api/neighbours": { body: { names: false, neighbours: [] } }, "/api/neighbours/mcp": { status: 500, body: { error: "internal", message: "made up" } } });
    render(<Neighbours onSessionEnded={() => {}} />);
    expect(await screen.findByText(/could not read the command for this computer/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy the command" })).toBeNull();
  });

  it("lives at #/neighbours", () => {
    expect(readRoute("#/neighbours")).toEqual({ screen: "neighbours" });
  });

  it("with no neighbour, says nothing is missing and that this is not a wall", async () => {
    fakeServer({ "/api/neighbours": { body: { names: false, neighbours: [] } } });
    render(<Neighbours onSessionEnded={() => {}} />);
    expect(await screen.findByText(/Nothing is missing without one/)).toBeTruthy();
    const wall = screen.getByRole("region", { name: "This is not a wall" });
    expect(within(wall).getByText("twin.db")).toBeTruthy();
    expect(within(wall).getByText(/can read the twin/)).toBeTruthy();
    expect(screen.getByRole("region", { name: "How to connect one" }).textContent).toContain("SOSIA_TOKEN");
  });

  it("shows each neighbour's reads, switch and when it last asked", async () => {
    fakeServer({ "/api/neighbours": { body: { names: true, neighbours: [FOX, DESK] } } });
    render(<Neighbours onSessionEnded={() => {}} />);
    const fox = (await screen.findByText("Ledger Fox")).closest("li")!;
    expect(within(fox).getByText(/Last asked .*find: answered/)).toBeTruthy();
    expect((within(fox).getByRole("checkbox", { name: /Search/ }) as HTMLInputElement).checked).toBe(true);
    expect((within(fox).getByRole("checkbox", { name: /Quote words/ }) as HTMLInputElement).checked).toBe(false);
    expect(within(fox).getByRole("button", { name: "Ledger Fox may ask" }).getAttribute("aria-pressed")).toBe("true");
    const desk = screen.getByText("Harbor Desk").closest("li")!;
    expect(within(desk).getByText("Has not asked yet")).toBeTruthy();
    expect(within(desk).getByRole("button", { name: "Harbor Desk may ask" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: /Every program gives a name/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("adds a neighbour and shows its token once", async () => {
    let view = { names: false, neighbours: [] as unknown[] };
    const { calls } = fakeServer({
      "/api/neighbours": (_url, init): Reply => {
        if (init.method === "POST") {
          view = { names: false, neighbours: [FOX] };
          return { status: 201, body: { neighbour: FOX, token: MADE_UP_TOKEN } };
        }
        return { body: view };
      },
    });
    render(<Neighbours onSessionEnded={() => {}} />);
    await userEvent.type(await screen.findByLabelText("A program's name"), "Ledger Fox");
    const form = screen.getByRole("form", { name: "Add a neighbour" });
    await userEvent.click(within(form).getByRole("checkbox", { name: /How much is in it/ }));
    await userEvent.click(within(form).getByRole("button", { name: "Add this neighbour" }));
    expect(body(calls.find((c) => c.init.method === "POST")!.init)).toEqual({ name: "Ledger Fox", reads: ["find", "open", "prove"] });
    const token = await screen.findByRole("region", { name: "Ledger Fox's token" });
    expect(within(token).getAllByText(new RegExp(MADE_UP_TOKEN)).length).toBeGreaterThan(0);
    expect(await screen.findByText("Ledger Fox")).toBeTruthy();
  });

  it("switches a neighbour off, limits what it reads, and turns names on", async () => {
    const { calls } = fakeServer({
      "/api/neighbours": { body: { names: false, neighbours: [FOX] } },
      "/api/neighbours/1": { body: { neighbour: { ...FOX, on: false } } },
      "/api/neighbours/names": { body: { names: true, neighbours: [FOX] } },
    });
    render(<Neighbours onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Ledger Fox may ask" }));
    expect(body(calls.filter((c) => c.url.pathname === "/api/neighbours/1").at(-1)!.init)).toEqual({ on: false });
    await userEvent.click(within(screen.getByText("Ledger Fox").closest("li")!).getByRole("checkbox", { name: /Open a link/ }));
    expect(body(calls.filter((c) => c.url.pathname === "/api/neighbours/1").at(-1)!.init)).toEqual({ reads: ["find", "open", "prove"] });
    await userEvent.click(screen.getByRole("button", { name: /Every program gives a name/ }));
    expect(body(calls.find((c) => c.url.pathname === "/api/neighbours/names")!.init)).toEqual({ on: true });
    expect((await screen.findByRole("button", { name: /Every program gives a name/ })).getAttribute("aria-pressed")).toBe("true");
  });

  it("asks once more before removing a neighbour", async () => {
    const { calls } = fakeServer({
      "/api/neighbours": { body: { names: false, neighbours: [FOX] } },
      "/api/neighbours/1": { body: { names: false, neighbours: [] } },
    });
    render(<Neighbours onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Ledger Fox" }));
    expect(calls.some((c) => c.init.method === "DELETE")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Remove Ledger Fox for good" }));
    expect(calls.find((c) => c.init.method === "DELETE")!.url.pathname).toBe("/api/neighbours/1");
    expect(await screen.findByText(/Nothing is missing without one/)).toBeTruthy();
  });

  it("gives a neighbour one side to answer from, in its tone, and lets it suggest test results (so-13)", async () => {
    const { calls } = fakeServer({
      "/api/neighbours": { body: { names: false, neighbours: [FOX] } },
      "/api/sides": { body: { sides: [{ id: 7, name: "Front desk", tone: "Warm and plain." }], sources: [], waiting: 0, pieces: [], again: [] } },
      "/api/neighbours/1": (_url, init): Reply => ({ body: { ...FOX, ...body(init) } }),
    });
    render(<Neighbours onSessionEnded={() => {}} />);
    const pick = (await screen.findByLabelText("Side for Ledger Fox")) as HTMLSelectElement;
    expect(pick.value).toBe("");
    await userEvent.selectOptions(pick, "7");
    expect(body(calls.filter((c) => c.url.pathname === "/api/neighbours/1").at(-1)!.init)).toEqual({ side: 7 });
    await userEvent.click(within(screen.getByText("Ledger Fox").closest("li")!).getByRole("checkbox", { name: /Suggest test results/ }));
    expect(body(calls.filter((c) => c.url.pathname === "/api/neighbours/1").at(-1)!.init)).toEqual({ reads: ["find", "prove", "suggest"] });
  });

  it("with no sides, has nothing to choose", async () => {
    fakeServer({ "/api/neighbours": { body: { names: false, neighbours: [FOX] } } });
    render(<Neighbours onSessionEnded={() => {}} />);
    await screen.findByText("Ledger Fox");
    expect(screen.queryByLabelText("Side for Ledger Fox")).toBeNull();
  });
});

it("shows an app that starts later and lets the owner approve only one requested read", async () => {
  const user = userEvent.setup();
  let started = false;
  const { calls } = fakeServer({
    "/api/neighbours": { body: { names: false, neighbours: [] } },
    "/api/neighbours/connections": () => ({ body: {
      local: started ? [{ name: "reed", id: "b", available: true }] : [],
      connected: [], remotePending: [],
      asks: [{ id: "ask", from: { name: "finch" }, items: [{ read: "find", why: "To look up pottery" }, { read: "open", why: "To check proof" }] }],
    } }),
  });
  render(<Neighbours onSessionEnded={() => {}} />);
  const section = await screen.findByRole("region", { name: "Asks for you" });
  expect(screen.queryByText("reed")).toBeNull();
  started = true;
  await screen.findByText("reed", {}, { timeout: 4000 });
  await user.click(screen.getByRole("button", { name: "Connect" }));
  await user.click(within(section).getByRole("checkbox", { name: /Search/ }));
  await user.click(within(section).getByRole("button", { name: "Allow selected" }));
  expect(calls.filter(c => c.init.method === "POST").map(c => body(c.init))).toEqual([
    { action: "connect", id: "b" }, { action: "allow", id: "ask", reads: ["find"] },
  ]);
});
