// Sides of one life (story so-17). Every side, source and piece is made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pieceWhere } from "../parts/PieceSides.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
import { readRoute } from "../route.ts";
import { Chat } from "../screens/Chat.tsx";
import { Settings } from "../screens/Settings.tsx";
import { Sides } from "../screens/Sides.tsx";
import { fakeServer, type Reply, openedFact } from "./fake-server.ts";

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
  pieces: [{ link: "sosia:evidence/9", title: "Made-up kiln notes", side: 2, from: "piece" as "piece" | "source", crosses: [] as number[] }],
  again: [{ link: "sosia:evidence/5", title: "Made-up changed note", side: 1, what: "crossing" as const }],
};

// A piece that takes its source's side (Repositories: Work).
const REPO_PIECE = { link: "sosia:evidence/3", title: "made-up/wheel-jig", text: "A jig for truing wheels.", side: 1, from: "source" as "piece" | "source" | null, sourceSide: 1, again: false, skill: false, crosses: [] as number[] };
const repoPage = (piece = REPO_PIECE) => ({ source: "repo", label: "Repositories", side: 1, count: 3, from: 0, pieces: [piece] });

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
    render(<Settings section="your-sides" onSessionEnded={() => {}} />);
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

  it("says what a side is about, and keeps its tone while doing so", async () => {
    const { calls } = fakeServer({ "/api/sides": { body: { ...VIEW, sides: [{ ...WORK, asks: null }, { ...HOBBY, asks: "outside" }] } }, "/api/sides/1": { body: {} } });
    render(<Sides onSessionEnded={() => {}} />);
    expect(await screen.findByText("About life outside work")).toBeTruthy();
    await userEvent.click(screen.getAllByRole("button", { name: /^Change/ })[0]!);
    const about = screen.getByLabelText("This side is about") as HTMLSelectElement;
    expect(about.value).toBe("");
    await userEvent.selectOptions(about, "work");
    await userEvent.click(within(about.closest("form")!).getByRole("button", { name: "Save" }));
    expect(body(calls.find((c) => c.init.method === "PUT")!.init)).toEqual({ name: "Work", tone: "Short, plain, no jokes", asks: "work" });
  });

  it("lists what was let in whatever its mark, and takes that back", async () => {
    const { calls } = fakeServer({ "/api/sides": { body: { ...VIEW, letIn: [{ link: "sosia:fact/4", title: "Glaze mixing", crosses: [1] }] } }, "/api/sides/cross": { body: { ...VIEW, letIn: [] } } });
    render(<Sides onSessionEnded={() => {}} />);
    const part = (await screen.findByRole("heading", { name: "Let in, whatever its mark" })).closest("section")!;
    await userEvent.click(within(part).getByRole("button", { name: "Work may see it" }));
    expect(body(calls.find((c) => c.url.pathname === "/api/sides/cross")!.init)).toEqual({ link: "sosia:fact/4", side: 1, yes: false });
  });

  it("marks a skill outside work on its page, says where that keeps it out, and lets it in", async () => {
    let marked = false;
    let yes = false;
    const mark = () => ({ link: "sosia:fact/4", title: "Glaze mixing", text: "", side: null, from: null, sourceSide: null, again: false, skill: true, life: marked ? "outside" : null, keptOutOf: marked ? [1] : [], crosses: yes ? [1] : [] });
    const { calls } = fakeServer({
      "/api/opened/4": { body: openedFact(4, "Glaze mixing") },
      "/api/open": { body: { link: "sosia:fact/4", visibility: "private", withdrawn: false, fact: { node: { id: 4, kind: "skill", name: "Glaze mixing", summary: null, attributes: { sinceWords: "since 2009" } }, evidence: [] } } },
      "/api/facts/life": () => ((marked = true), { body: {} }),
      "/api/sides/piece": () => ({ body: { sides: [WORK, HOBBY], ...mark() } }),
      "/api/sides/cross": () => ((yes = true), { body: {} }),
    });
    render(<SourcePanel link="sosia:fact/4" onClose={() => {}} onSessionEnded={() => {}} />);
    // Closed until it is wanted, on the one drawn page: a page is no wall.
    await userEvent.click(await screen.findByRole("button", { name: "Work or outside work, since when, and who may see it" }));
    const part = (await screen.findByRole("heading", { name: "Work or outside work" })).closest("section")!;
    expect((within(part).getByLabelText("Not said") as HTMLInputElement).checked).toBe(true);
    await userEvent.click(within(part).getByLabelText("Outside work"));
    expect(await within(part).findByText("Saved: Outside work.")).toBeTruthy();
    expect(body(calls.find((c) => c.url.pathname === "/api/facts/life")!.init)).toEqual({ id: 4, life: "outside" });
    expect(await screen.findByText(/keeps it out of Work, unless you let it in/)).toBeTruthy();
    expect(pieceWhere([WORK, HOBBY], { ...REPO_PIECE, keptOutOf: [1] })).toBe("In Work, as its source. Its mark keeps it out of Work, unless you let it in.");
    await userEvent.click(screen.getByRole("button", { name: "Work may see this piece" }));
    expect(body(calls.find((c) => c.url.pathname === "/api/sides/cross")!.init)).toEqual({ link: "sosia:fact/4", side: 1, yes: true });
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

  it("gives every picker a name of its own when pieces share a title", async () => {
    const twin = (link: string, text: string) => ({ link, title: "Made-up interview", text, source: "recordings" });
    fakeServer({
      "/api/sides": {
        body: {
          ...VIEW,
          waitingPieces: [
            twin("sosia:recording/1#turn=0", "We talked about the kiln and the glaze for an hour."),
            twin("sosia:recording/1#turn=1", "Then the bowls cracked."),
            twin("sosia:recording/1#turn=2", "Then the bowls cracked."),
            { link: "sosia:evidence/4", title: "Recordings", text: "Kiln log.", source: "repo" },
            { link: "sosia:evidence/3", title: "A made-up note", text: "Short.", source: "repo" },
          ],
          again: [
            { link: "sosia:evidence/5", title: "Made-up changed note", side: 1, what: "side" as const },
            { link: "sosia:evidence/6", title: "Made-up changed note", side: 2, what: "side" as const },
          ],
        },
      },
    });
    render(<Sides onSessionEnded={() => {}} />);
    await screen.findByRole("heading", { level: 2, name: "Waiting for a side" });
    const names = screen.getAllByRole("combobox").map((pick) => pick.getAttribute("aria-label"));
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("Side for Made-up interview, We talked about the kiln and…");
    expect(names).toContain("Side for Made-up interview, Then the bowls cracked. (1 of 2)");
    expect(names).toContain("Side for Made-up interview, Then the bowls cracked. (2 of 2)");
    expect(names).toContain("Side for A made-up note");
    expect(names).toContain("Review side for Made-up changed note (1 of 2)");
  });

  it("distinguishes a changed piece in Look again from the same piece waiting for a side", async () => {
    const piece = { link: "sosia:evidence/5", title: "A changed note" };
    fakeServer({
      "/api/sides": {
        body: {
          ...VIEW,
          waitingPieces: [{ ...piece, text: "New glaze.", source: "repo" }],
          again: [{ ...piece, side: 1, what: "side" }],
        },
      },
    });
    render(<Sides onSessionEnded={() => {}} />);
    await screen.findByRole("heading", { name: "Look again" });
    expect(screen.getByRole("combobox", { name: "Side for A changed note" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Review side for A changed note" })).toBeTruthy();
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

  it("opens a source to its pieces: one that takes its source's side can be let into another, or given its own", async () => {
    let piece = REPO_PIECE;
    const { calls } = fakeServer({
      "/api/sides": { body: VIEW },
      "/api/sides/sources/repo": () => ({ body: repoPage(piece) }),
      "/api/sides/cross": (_url, init): Reply => {
        piece = { ...piece, crosses: body(init).yes ? [2] : [] };
        return { body: { ...VIEW, pieces: [...VIEW.pieces, { link: piece.link, title: piece.title, side: 1, from: "source", crosses: piece.crosses }] } };
      },
      "/api/sides/pieces": (_url, init): Reply => {
        piece = { ...piece, side: body(init).side as number, from: "piece" };
        return { body: VIEW };
      },
    });
    render(<Sides onSessionEnded={() => {}} />);
    const open = within((await screen.findByText("Repositories")).closest("li")!).getByRole("button", { name: "Its pieces" });
    expect(open.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(open);
    const list = await screen.findByRole("region", { name: "Pieces from Repositories" });
    expect(await within(list).findByText("In Work, as its source.")).toBeTruthy();
    expect((within(list).getByLabelText("In Repositories, side for made-up/wheel-jig") as HTMLSelectElement).value).toBe("");
    expect(within(list).getByRole("option", { name: "As its source: Work" })).toBeTruthy();

    // The yes the owner could not give before.
    const yes = within(list).getByRole("button", { name: "Pottery may see made-up/wheel-jig" });
    expect(yes.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(yes);
    expect(body(calls.find((c) => c.url.pathname === "/api/sides/cross")!.init)).toEqual({ link: "sosia:evidence/3", side: 2, yes: true });
    expect((await within(list).findByRole("button", { name: "Pottery may see made-up/wheel-jig", pressed: true })).getAttribute("aria-pressed")).toBe("true");
    // The Sides screen shows that yes, and that the piece is in its source's side.
    const cross = screen.getByRole("heading", { level: 2, name: "Seen from another side" }).closest("section")!;
    expect(within(cross).getByText(/In Work, as its source/)).toBeTruthy();

    // Its own side.
    await userEvent.selectOptions(within(list).getByLabelText("In Repositories, side for made-up/wheel-jig"), "2");
    expect(body(calls.find((c) => c.url.pathname === "/api/sides/pieces")!.init)).toEqual({ link: "sosia:evidence/3", side: 2 });
    expect(await within(list).findByText("In Pottery, its own side.")).toBeTruthy();
  });

  it("distinguishes repeated titles in an expanded source from the waiting picker", async () => {
    const piece = { ...REPO_PIECE, title: "A made-up talk" };
    fakeServer({
      "/api/sides": { body: VIEW },
      "/api/sides/sources/repo": {
        body: { ...repoPage(), pieces: [piece, { ...piece, link: "sosia:evidence/4" }] },
      },
    });
    render(<Sides onSessionEnded={() => {}} />);
    await userEvent.click(within((await screen.findByText("Repositories")).closest("li")!).getByRole("button", { name: "Its pieces" }));
    const list = await screen.findByRole("region", { name: "Pieces from Repositories" });
    expect(await within(list).findAllByRole("combobox")).toHaveLength(2);
    const names = screen.getAllByRole("combobox").map((pick) => pick.getAttribute("aria-label"));
    expect(new Set(names).size).toBe(names.length);
  });

  it("pages through a source with many pieces", async () => {
    const { calls } = fakeServer({
      "/api/sides": { body: VIEW },
      "/api/sides/sources/repo": (url) => ({ body: { ...repoPage(), count: 120, from: Number(url.searchParams.get("from")) } }),
    });
    render(<Sides onSessionEnded={() => {}} />);
    await userEvent.click(within((await screen.findByText("Repositories")).closest("li")!).getByRole("button", { name: "Its pieces" }));
    await userEvent.click(await screen.findByRole("button", { name: "Next pieces" }));
    expect(await screen.findByText("51 to 51 of 120")).toBeTruthy();
    expect(calls.filter((c) => c.url.pathname === "/api/sides/sources/repo").map((c) => c.url.searchParams.get("from"))).toEqual(["0", "50"]);
    expect(screen.getByRole("button", { name: "Earlier pieces" })).toBeTruthy();
  });

  it("gives a piece its side, and lets it into another, from its source panel", async () => {
    let piece = REPO_PIECE;
    const { calls } = fakeServer({
      "/api/open": { body: { link: "sosia:evidence/3", evidence: { passage: "A jig for truing wheels.", source_kind: "repo", source: "made-up/wheel-jig" } } },
      "/api/sides/piece": () => ({ body: { ...piece, sides: [WORK, HOBBY] } }),
      "/api/sides/cross": (_url, init): Reply => {
        piece = { ...piece, crosses: body(init).yes ? [2] : [] };
        return { body: VIEW };
      },
      "/api/sides/pieces": (_url, init): Reply => {
        const side = body(init).side as number | null;
        piece = side === null ? { ...piece, side: 1, from: "source" } : { ...piece, side, from: "piece" };
        return { body: VIEW };
      },
    });
    render(<SourcePanel link="sosia:evidence/3" mirror={false} onClose={() => {}} onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { level: 3, name: "Its side" })).toBeTruthy();
    expect(screen.getByText("In Work, as its source.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Pottery may see this piece" }));
    expect(body(calls.find((c) => c.url.pathname === "/api/sides/cross")!.init)).toEqual({ link: "sosia:evidence/3", side: 2, yes: true });
    expect((await screen.findByRole("button", { name: "Pottery may see this piece", pressed: true })).getAttribute("aria-pressed")).toBe("true");
    await userEvent.selectOptions(screen.getByLabelText("Side for this piece"), "2");
    expect(await screen.findByText("In Pottery, its own side.")).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Side for this piece"), "");
    expect(await screen.findByText("In Work, as its source.")).toBeTruthy();
    expect(body(calls.filter((c) => c.url.pathname === "/api/sides/pieces").at(-1)!.init)).toEqual({ link: "sosia:evidence/3", side: null });
  });

  it("shows no side part in the source panel while there is no side", async () => {
    fakeServer({
      "/api/open": { body: { link: "sosia:evidence/3", evidence: { passage: "A jig for truing wheels.", source_kind: "repo", source: "made-up/wheel-jig" } } },
      "/api/sides/piece": { body: { ...REPO_PIECE, side: null, from: null, sourceSide: null, sides: [] } },
    });
    render(<SourcePanel link="sosia:evidence/3" mirror={false} onClose={() => {}} onSessionEnded={() => {}} />);
    expect(await screen.findByText("A jig for truing wheels.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Its side" })).toBeNull();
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
    render(<Settings section="your-sides" onSessionEnded={() => {}} />);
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
