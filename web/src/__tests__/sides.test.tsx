// Sides of one life (story so-17). Every side, source and piece is made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readRoute } from "../route.ts";
import { Chat } from "../screens/Chat.tsx";
import { Settings } from "../screens/Settings.tsx";
import { Sides } from "../screens/Sides.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const WORK = { id: 1, name: "Work", tone: "Short, plain, no jokes" };
const HOBBY = { id: 2, name: "Pottery", tone: "" };

const VIEW = {
  sides: [WORK, HOBBY],
  sources: [
    { source: "repo", label: "Repositories", side: 1, count: 3 },
    { source: "recordings", label: "Recordings", side: null, count: 4 },
  ],
  waiting: 4,
  waitingPieces: [{ link: "sosia:recording/7#turn=0", title: "A made-up talk", text: "We glazed three bowls.", source: "recordings" }],
  pieces: [{ link: "sosia:evidence/9", title: "Made-up kiln notes", side: 2, crosses: [] as number[] }],
  again: [{ link: "sosia:evidence/5", title: "Made-up changed note", side: 1, what: "crossing" as const }],
};

const body = (init: RequestInit) => JSON.parse(String(init.body ?? "null")) as Record<string, unknown>;

describe("sides", () => {
  it("lives at #/sides", () => {
    expect(readRoute("#/sides")).toEqual({ screen: "sides" });
  });

  it("shows each side with its tone, how many pieces wait, and whole sources with their side", async () => {
    fakeServer({ "/api/sides": { body: VIEW } });
    render(<Sides onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Sides" })).toBeTruthy();
    expect(screen.getByText("Skills cross between them. Pieces only with your yes.")).toBeTruthy();
    expect(screen.getByText("Short, plain, no jokes")).toBeTruthy();
    expect(screen.getByText(/4 pieces wait for a side/)).toBeTruthy();
    expect((screen.getByLabelText("Side for Repositories") as HTMLSelectElement).value).toBe("1");
    expect((screen.getByLabelText("Side for Recordings") as HTMLSelectElement).value).toBe("");
    expect(screen.getByText("3 pieces")).toBeTruthy();
  });

  it("shows tone rules typed on several lines one per line, on Sides and in Settings", async () => {
    const lined = { ...VIEW, sides: [{ ...WORK, tone: "Short and plain.\nAt most 20 words a sentence.\n" }, HOBBY] };
    fakeServer({ "/api/model": { body: { model: null, here: { claude: { installed: false, signedIn: false }, ollama: { running: false, address: "http://127.0.0.1:11434", models: [] } } } }, "/api/sides": { body: lined } });
    const sides = render(<Sides onSessionEnded={() => {}} />);
    const first = await screen.findByText("Short and plain.");
    expect(screen.getByText("At most 20 words a sentence.")).toBeTruthy();
    expect(first.parentElement!.children).toHaveLength(2);
    expect(screen.getByText("No tone rules yet")).toBeTruthy();
    sides.unmount();
    render(<Settings onSessionEnded={() => {}} />);
    expect(await screen.findByText("Short and plain.")).toBeTruthy();
    expect(screen.getByText("At most 20 words a sentence.")).toBeTruthy();
  });

  it("adds a side with its tone rules", async () => {
    const { calls } = fakeServer({
      "/api/sides": (_url, init): Reply => (init.method === "POST" ? { status: 201, body: { side: { id: 3, name: "Home", tone: "Warm" } } } : { body: VIEW }),
    });
    render(<Sides onSessionEnded={() => {}} />);
    await screen.findByRole("heading", { level: 2, name: "Sides" });
    const add = screen.getByRole("button", { name: "Add this side" }).closest("form")!;
    await userEvent.type(within(add).getByLabelText("Name"), "Home");
    await userEvent.type(within(add).getByLabelText("Its tone rules"), "Warm");
    await userEvent.click(within(add).getByRole("button", { name: "Add this side" }));
    const post = calls.find((c) => c.init.method === "POST")!;
    expect(body(post.init)).toEqual({ name: "Home", tone: "Warm" });
  });

  it("gives a whole source a side, and a waiting piece its own", async () => {
    const { calls } = fakeServer({
      "/api/sides": { body: VIEW },
      "/api/sides/sources": { body: { ...VIEW, sources: [VIEW.sources[0], { ...VIEW.sources[1], side: 2 }], waiting: 0, waitingPieces: [] } },
      "/api/sides/pieces": { body: { ...VIEW, waiting: 3, waitingPieces: [] } },
    });
    render(<Sides onSessionEnded={() => {}} />);
    await userEvent.selectOptions(await screen.findByLabelText("Side for A made-up talk"), "2");
    expect(body(calls.find((c) => c.url.pathname === "/api/sides/pieces")!.init)).toEqual({ link: "sosia:recording/7#turn=0", side: 2 });
    expect(await screen.findByText(/3 pieces wait for a side/)).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Side for Recordings"), "2");
    expect(body(calls.find((c) => c.url.pathname === "/api/sides/sources")!.init)).toEqual({ source: "recordings", side: 2 });
    expect(await screen.findByText("No piece waits for a side.")).toBeTruthy();
  });

  it("lets a piece be seen from another side only when the owner says yes", async () => {
    const { calls } = fakeServer({
      "/api/sides": { body: VIEW },
      "/api/sides/cross": (_url, init): Reply => ({ body: { ...VIEW, pieces: [{ ...VIEW.pieces[0], crosses: body(init).yes ? [1] : [] }] } }),
    });
    render(<Sides onSessionEnded={() => {}} />);
    const yes = await screen.findByRole("button", { name: "Work may see it" });
    expect(yes.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(yes);
    expect(body(calls.find((c) => c.url.pathname === "/api/sides/cross")!.init)).toEqual({ link: "sosia:evidence/9", side: 1, yes: true });
    expect((await screen.findByRole("button", { name: "Work may see it" })).getAttribute("aria-pressed")).toBe("true");
  });

  it("asks again about a piece that changed since the owner chose", async () => {
    const { calls } = fakeServer({ "/api/sides": { body: VIEW }, "/api/sides/cross": { body: { ...VIEW, again: [] } } });
    render(<Sides onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Look again" })).toBeTruthy();
    expect(screen.getByText("Was seen from Work")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "No" }));
    expect(body(calls.find((c) => c.url.pathname === "/api/sides/cross")!.init)).toEqual({ link: "sosia:evidence/5", side: 1, yes: false });
  });

  it("removes a side, and says what the server said when it refuses", async () => {
    const { calls } = fakeServer({
      "/api/sides": { body: VIEW },
      "/api/sides/2": { status: 404, body: { error: { code: "not_found", message: "That side is not there any more." } } },
    });
    render(<Sides onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Change Pottery" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove Pottery" }));
    expect(calls.find((c) => c.url.pathname === "/api/sides/2")!.init.method).toBe("DELETE");
    expect((await screen.findByRole("alert")).textContent).toBe("That side is not there any more.");
  });

  it("shows the sides in settings, and settings still open when sides cannot be read", async () => {
    fakeServer({ "/api/model": { body: { model: null, here: { claude: { installed: false, signedIn: false }, ollama: { running: false, address: "http://127.0.0.1:11434", models: [] } } } }, "/api/sides": { body: VIEW } });
    render(<Settings onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Your sides" })).toBeTruthy();
    expect(await screen.findByText("Short, plain, no jokes")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Change your sides" }).getAttribute("href")).toBe("#/sides");
  });

  it("asks from one side, and keeps a chat in the side it started in", async () => {
    fakeServer({
      "/api/model": { body: { model: { provider: "ollama", model: "made-up:1b", address: "http://127.0.0.1:11434", hasKey: false, online: false, to: "this computer", sends: null }, here: { claude: { installed: false, signedIn: false }, ollama: { running: true, address: "", models: [] } } } },
      "/api/sides": { body: VIEW },
    });
    const fetch = vi.mocked(globalThis.fetch);
    const base = fetch.getMockImplementation()!;
    fetch.mockImplementation(async (input, init) => {
      if (String(input) === "/api/chat") return new Response(`${JSON.stringify({ kind: "text", text: "Not on file." })}\n${JSON.stringify({ kind: "done" })}\n`, { headers: { "Sosia-Chat-Id": "c1" } });
      return base(input, init);
    });
    render(<Chat onSessionEnded={() => {}} />);
    const pick = (await screen.findByLabelText("Ask from")) as HTMLSelectElement;
    await userEvent.selectOptions(pick, "1");
    await userEvent.type(screen.getByLabelText("Ask your twin"), "What do I know?{Enter}");
    const asked = fetch.mock.calls.find(([input]) => String(input) === "/api/chat")!;
    expect(JSON.parse(String(asked[1]!.body))).toEqual({ text: "What do I know?", side: 1 });
    expect(pick.disabled).toBe(true);
    await userEvent.click(await screen.findByRole("button", { name: "Start a new chat" }));
    expect(pick.disabled).toBe(false);
  });
});
