// The Add screen (ap-09): files sent one by one, pasted text, marked lines,
// and the owner's choices on a held recording. Made-up names only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SourcePanel } from "../parts/SourcePanel.tsx";
import { NAV } from "../parts/Frame.tsx";
import { readRoute } from "../route.ts";
import { Add } from "../screens/Add.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const doc = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
  kind: "document",
  link: `sosia:document/${id}`,
  id,
  name,
  addedAt: "2026-12-01T10:00:00Z",
  note: null,
  lineCount: 3,
  suggestions: { waiting: 0, kept: 0 },
  onTheMap: [],
  ...extra,
});
const rec = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
  kind: "recording",
  link: `sosia:recording/${id}`,
  id,
  name,
  addedAt: "2026-12-01T10:00:00Z",
  held: null,
  speakers: [],
  released: false,
  heldByOwner: false,
  onTheMap: [],
  ...extra,
});
const NO_FOLDERS = { body: { folders: [], refuse: [] } };
const body = (init: RequestInit) => JSON.parse(String(init.body)) as Record<string, unknown>;

describe("the Add screen", () => {
  it("is in the navigation after the map, at #/add", () => {
    expect(NAV.map((item) => item.id)).toEqual(["home", "talk", "timeline", "record", "map", "add", "waiting", "voice", "settings"]);
    expect(readRoute("#/add")).toEqual({ screen: "add" });
  });

  it("keeps the browser's own file input for the keyboard and the screen reader, under the visible label", async () => {
    fakeServer({ "/api/intake": NO_FOLDERS, "/api/added": { body: { items: [] } } });
    render(<Add onSessionEnded={() => {}} />);
    const input = screen.getByLabelText("Choose files") as HTMLInputElement;
    expect(input.type).toBe("file");
    expect(input.multiple).toBe(true);
    expect(input.tabIndex).toBe(0);
    await userEvent.tab();
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole("button", { name: "Choose files" })).toBeNull();
  });

  it("sends each file on its own: nine are added and the one that fails says why", async () => {
    const { calls } = fakeServer({
      "/api/intake": NO_FOLDERS,
      "/api/added": { body: { items: [] } },
      "/api/documents": (url): Reply => {
        const name = url.searchParams.get("name")!;
        if (name === "broken.pdf") return { status: 400, body: { error: { code: "bad_request", message: "This PDF could not be read: it may be damaged." } } };
        return { body: { as: "document", link: "sosia:document/1", id: 1, name, added: true, lines: 4, pages: 1, note: null } };
      },
    });
    render(<Add onSessionEnded={() => {}} />);
    const files = [...Array.from({ length: 9 }, (_, i) => new File([`Note ${i}`], `note-${i}.txt`, { type: "text/plain" })), new File(["%PDF-"], "broken.pdf", { type: "application/pdf" })];
    await userEvent.upload(screen.getByLabelText("Choose files"), files);
    const sent = await screen.findByRole("list", { name: "Files sent" });
    await vi.waitFor(() => expect(within(sent).getAllByText(/4 lines read/)).toHaveLength(9));
    const failed = within(sent).getByRole("alert");
    expect(failed.textContent).toMatch(/Not added.*could not be read/);
    expect(failed.closest("li")!.textContent).toMatch(/broken\.pdf/);
    const posts = calls.filter((call) => call.url.pathname === "/api/documents");
    expect(posts).toHaveLength(10);
    expect(new Headers(posts[0]!.init.headers).get("Content-Type")).toBe("application/octet-stream");
  });

  it("says a PDF without text is kept, and a file sent twice was already here", async () => {
    fakeServer({
      "/api/intake": NO_FOLDERS,
      "/api/added": { body: { items: [doc(2, "scan.pdf", { note: "no text", lineCount: 0 })] } },
      "/api/documents": (url): Reply =>
        url.searchParams.get("name") === "scan.pdf"
          ? { body: { as: "document", link: "sosia:document/2", id: 2, name: "scan.pdf", added: true, lines: 0, pages: 2, note: "no text found: it may be a scan." } }
          : { body: { as: "document", link: "sosia:document/1", id: 1, name: "again.txt", added: false, lines: 2, pages: null, note: null } },
    });
    render(<Add onSessionEnded={() => {}} />);
    await userEvent.upload(screen.getByLabelText("Choose files"), [new File(["x"], "scan.pdf"), new File(["y"], "again.txt")]);
    expect(await screen.findByText(/Kept, but no text found/)).toBeTruthy();
    expect(await screen.findByText(/Already here/)).toBeTruthy();
    const added = await screen.findByRole("list", { name: "Added lately" });
    expect(within(added).getByText(/found no text in it/)).toBeTruthy();
    expect(within(added).queryByRole("button", { name: "Read and mark" })).toBeNull();
  });

  it("identifies a retained scan as pictures only in Add", async () => {
    fakeServer({
      "/api/intake": NO_FOLDERS,
      "/api/added": { body: { items: [doc(2, "scan.pdf", { note: "pictures only", lineCount: 0 })] } },
    });
    render(<Add onSessionEnded={() => {}} />);
    const added = await screen.findByRole("list", { name: "Added lately" });
    expect(within(added).getByText("Pictures only")).toBeTruthy();
    expect(within(added).getByText(/The file is kept.*holds pictures only/)).toBeTruthy();
    expect(within(added).queryByRole("button", { name: "Read and mark" })).toBeNull();
    expect(within(added).queryByText("No text")).toBeNull();
  });

  it("identifies a retained scan as pictures only when its source is opened", async () => {
    fakeServer({ "/api/open": { body: { link: "sosia:document/2", name: "scan.pdf", note: "pictures only", lineCount: 0, lines: [] } } });
    render(<SourcePanel link="sosia:document/2" onClose={() => {}} onSessionEnded={() => {}} />);
    expect(await screen.findByText(/The file is kept.*holds pictures only/)).toBeTruthy();
    expect(screen.queryByText(/found no text in it/)).toBeNull();
  });

  it("takes a LinkedIn export and says what waits for a yes (ap-22)", async () => {
    fakeServer({
      "/api/added": { body: { items: [] } },
      "/api/documents": (url): Reply =>
        url.searchParams.get("name") === "newer.zip"
          ? { body: { as: "linkedin", link: "sosia:document/5", id: 5, name: "newer.zip", added: true, lines: 12, suggested: 0, seen: 6 } }
          : { body: { as: "linkedin", link: "sosia:document/4", id: 4, name: "export.zip", added: true, lines: 12, suggested: 6, seen: 0 } },
    });
    render(<Add onSessionEnded={() => {}} />);
    await userEvent.upload(screen.getByLabelText("Choose files"), [new File(["PK"], "export.zip", { type: "application/zip" }), new File(["PK"], "newer.zip", { type: "application/zip" })]);
    expect(await screen.findByText(/LinkedIn export: 6 suggestions wait for your yes\. Messages and contacts were not read\./)).toBeTruthy();
    expect(await screen.findByText(/LinkedIn export: nothing new\. 6 things were suggested before\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "See what waits" }).getAttribute("href")).toBe("#/waiting");
  });

  it("adds pasted text as a transcript", async () => {
    const { calls } = fakeServer({
      "/api/intake": NO_FOLDERS,
      "/api/added": { body: { items: [] } },
      "/api/documents/text": { body: { as: "recording", link: "sosia:recording/7", id: 7, name: "call", added: true, turns: 3, held: "owner's voice not named", searchable: 0 } },
    });
    render(<Add onSessionEnded={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: /Paste text/ }));
    await userEvent.type(screen.getByLabelText("Its name"), "call");
    await userEvent.click(screen.getByLabelText(/A transcript/));
    await userEvent.type(screen.getByLabelText("The text"), "Speaker 1: The kiln is hot.");
    await userEvent.click(screen.getByRole("button", { name: "Add it" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/3 turns read\. Held: owner's voice not named\./);
    const post = calls.find((call) => call.url.pathname === "/api/documents/text")!;
    expect(body(post.init)).toEqual({ text: "Speaker 1: The kiln is hot.", as: "transcript", name: "call" });
  });

  it("marks lines of a document and suggests them: the suggestion waits for a yes", async () => {
    const { calls } = fakeServer({
      "/api/intake": NO_FOLDERS,
      "/api/added": { body: { items: [doc(3, "notes.txt")] } },
      "/api/documents/3": {
        body: {
          link: "sosia:document/3",
          name: "notes.txt",
          date: "2026-12-01T10:00:00Z",
          note: null,
          lineCount: 3,
          lines: ["I fire wood kilns.", "I teach glaze mixing.", "Saturdays only."].map((text, i) => ({ link: `sosia:document/3#line=${i + 1}`, line: i + 1, here: false, text })),
        },
      },
      "/api/documents/3/suggest": { body: { state: "added" } },
    });
    render(<Add onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Read and mark" }));
    await userEvent.click(await screen.findByRole("checkbox", { name: "Line 2" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Line 3" }));
    expect(screen.getByRole("link", { name: "Open at line 2" }).getAttribute("href")).toBe(`#/record?open=${encodeURIComponent("sosia:document/3#line=2")}`);
    await userEvent.type(screen.getByLabelText(/Lines 2 to 3 show the skill/), "Glaze mixing");
    await userEvent.click(screen.getByRole("button", { name: "Suggest it" }));
    expect(await screen.findByText("Suggested. It waits for your yes in Waiting.")).toBeTruthy();
    const post = calls.find((call) => call.url.pathname === "/api/documents/3/suggest")!;
    expect(body(post.init)).toEqual({ from: 2, to: 3, change: { do: "fact", kind: "skill", name: "Glaze mixing" } });
  });

  it("opens marked lines of a presentation at their slide, and every line is its own (rt-19)", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const lines = ["Slide 1", "Kilns", "", "Slide 2", "Glaze mixing", "Cone ten"].map((text, i) => ({ link: `sosia:document/3#slide=${i < 3 ? 1 : 2}`, line: i + 1, slide: i < 3 ? 1 : 2, here: i === 3, text }));
    fakeServer({
      "/api/added": { body: { items: [doc(3, "talk.pptx", { lineCount: 6 })] } },
      "/api/documents/3": { body: { link: "sosia:document/3", name: "talk.pptx", date: "2026-12-01T10:00:00Z", note: null, lineCount: 6, lines } },
      "/api/open": (url) =>
        url.searchParams.get("link") === "sosia:evidence/30"
          ? { body: { link: "sosia:evidence/30", held: null, origin: null, evidence: { source: "sosia:document/3#slide=2", source_kind: "document", passage: "Glaze mixing" } } }
          : { body: { link: "sosia:document/3#slide=2", held: null, name: "talk.pptx", date: "2026-12-01T10:00:00Z", note: null, lineCount: 6, lines: lines.slice(3) } },
    });
    const { unmount } = render(<Add onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Read and mark" }));
    await userEvent.click(await screen.findByRole("checkbox", { name: "Line 5" }));
    expect(screen.getByRole("link", { name: "Open at slide 2" }).getAttribute("href")).toBe(`#/record?open=${encodeURIComponent("sosia:document/3#slide=2")}`);
    unmount();
    const evidence = render(<SourcePanel link="sosia:evidence/30" onClose={() => {}} onSessionEnded={() => {}} />);
    expect(await screen.findByRole("link", { name: "Open the document at this slide" })).toBeTruthy();
    evidence.unmount();
    render(<SourcePanel link="sosia:document/3#slide=2" onClose={() => {}} onSessionEnded={() => {}} />);
    expect(await screen.findByText("Cone ten")).toBeTruthy();
    expect(errors.mock.calls.filter((call) => /same key/.test(String(call[0])))).toEqual([]);
    errors.mockRestore();
  });

  it("shows the words of a page that is fetched again (rt-19)", async () => {
    const url = "https://example.org/craft";
    fakeServer({
      "/api/added": { body: { items: [doc(3, url, { url })] } },
      "/api/documents/page": { body: { as: "document", link: "sosia:document/4", id: 4, name: url, url, fetchedAt: "2026-12-31T10:00:00Z", added: true, lines: 1, pages: null, note: null, text: "Woodblock carving" } },
    });
    render(<Add onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Fetch again" }));
    expect(await screen.findByText("Woodblock carving")).toBeTruthy();
    expect(screen.getByText("New version kept (1 line).")).toBeTruthy();
  });

  it("has the owner's model read a document: what it suggests waits for a yes, and what is not in it is dropped", async () => {
    let read = false;
    const { calls } = fakeServer({
      "/api/added": () => ({ body: { items: [doc(3, "notes.txt", read ? { suggestions: { waiting: 2, kept: 0 } } : {})] } }),
      "/api/documents/3/read": () => {
        read = true;
        return { body: { ok: true, document: 3, suggestions: [{}, {}], dropped: 1, repeats: 0, unreadable: 0, asked: 1 } };
      },
    });
    render(<Add onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Read it for me" }));
    expect(await screen.findByText("2 suggestions wait for your yes in Waiting. 1 was dropped: its words are not in the document.")).toBeTruthy();
    expect(await screen.findByText("2 suggestions, 0 kept")).toBeTruthy();
    expect(calls.filter((call) => call.url.pathname === "/api/documents/3/read")).toHaveLength(1);
  });

  it("says when no model is chosen, and the lines can still be marked by hand", async () => {
    fakeServer({
      "/api/intake": NO_FOLDERS,
      "/api/added": { body: { items: [doc(3, "notes.txt"), doc(4, "scan.pdf", { note: "no text", lineCount: 0 })] } },
      "/api/documents/3/read": { body: { ok: false, error: { code: "no_model", message: "No model is chosen yet. Choose one in the settings, or mark the lines yourself." } } },
    });
    render(<Add onSessionEnded={() => {}} />);
    const buttons = await screen.findAllByRole("button", { name: "Read it for me" });
    expect(buttons).toHaveLength(1);
    await userEvent.click(buttons[0]!);
    expect((await screen.findByRole("alert")).textContent).toMatch(/No model is chosen yet/);
    expect(screen.getByRole("button", { name: "Read and mark" })).toBeTruthy();
  });

  it("holds a recording with Speaker 1 until the owner says that is them", async () => {
    let named = false;
    const { calls } = fakeServer({
      "/api/intake": NO_FOLDERS,
      "/api/added": () => ({ body: { items: [rec(4, "studio call", named ? { speakers: [{ name: "Speaker 1", owner: true }, { name: "Speaker 2", owner: false }] } : { held: "owner's voice not named", speakers: [{ name: "Speaker 1", owner: false }, { name: "Speaker 2", owner: false }] })] } }),
      "/api/recordings/4/speaker": () => {
        named = true;
        return { body: { link: "sosia:recording/4", held: null, searchable: 2 } };
      },
    });
    render(<Add onSessionEnded={() => {}} />);
    expect(await screen.findByText("Held: owner's voice not named.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Speaker 1: that is me" }));
    expect(await screen.findByText("Searchable")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Speaker 1 is not me" })).toBeTruthy();
    expect(body(calls.find((call) => call.url.pathname === "/api/recordings/4/speaker")!.init)).toEqual({ speaker: "Speaker 1" });
  });

  it("releases a recording that may be private, and holds it again", async () => {
    let state: "held" | "released" | "owner" = "held";
    fakeServer({
      "/api/intake": NO_FOLDERS,
      "/api/added": () => ({
        body: {
          items: [
            rec(5, "monday", {
              speakers: [{ name: "Dana Example", owner: true }],
              ...(state === "held" ? { held: "may be private" } : state === "released" ? { released: true } : { held: "held by the owner", heldByOwner: true }),
            }),
          ],
        },
      }),
      "/api/recordings/5/release": () => ((state = "released"), { body: { held: null } }),
      "/api/recordings/5/hold": () => ((state = "owner"), { body: { held: "held by the owner" } }),
    });
    render(<Add onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "It is not private" }));
    expect(await screen.findByText("Searchable")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Hold it" }));
    expect(await screen.findByText("Held: held by the owner.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Let it be searched" })).toBeTruthy();
  });

  it("does not name a held recording, and still opens it", async () => {
    fakeServer({ "/api/intake": NO_FOLDERS, "/api/added": { body: { items: [{ ...rec(6, ""), name: null, held: "may be private" }] } } });
    render(<Add onSessionEnded={() => {}} />);
    expect((await screen.findByRole("link", { name: "A held recording" })).getAttribute("href")).toBe("#/recording/6");
  });

  it("does not name a held paper, even when opened", async () => {
    fakeServer({
      "/api/intake": NO_FOLDERS,
      "/api/added": { body: { items: [{ kind: "document", link: "sosia:document/3", id: 3, name: null, held: "held by the owner", addedAt: "2026-07-01", note: null, lineCount: 3, suggestions: { waiting: 0, kept: 0 }, onTheMap: [] }] } },
      "/api/documents/3": { body: { link: "sosia:document/3", name: null, date: "2026-07-01", file: false, held: "held by the owner", note: null, lineCount: 0, lines: [] } },
    });
    render(<Add onSessionEnded={() => {}} />);
    expect(await screen.findByText("A held paper")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Read and mark" }));
    const list = await screen.findByRole("list", { name: "The lines of A held paper" });
    expect(list.children).toHaveLength(0);
  });

  it("says a mirror refuses, and a closed window ends the session", async () => {
    fakeServer({
      "/api/intake": NO_FOLDERS,
      "/api/added": { body: { items: [] } },
      "/api/documents": { status: 409, body: { error: { code: "mirror", message: "This twin is a mirror: it changes only by import." } } },
    });
    render(<Add onSessionEnded={() => {}} />);
    await userEvent.upload(screen.getByLabelText("Choose files"), [new File(["x"], "a.txt")]);
    expect((await screen.findByRole("alert")).textContent).toMatch(/mirror/);

    vi.unstubAllGlobals();
    const ended = vi.fn();
    fakeServer({ "/api/added": { status: 401, body: {} } });
    render(<Add onSessionEnded={ended} />);
    await vi.waitFor(() => expect(ended).toHaveBeenCalled());
  });
});
