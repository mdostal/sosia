// Talk to the twin (story ap-17). Every question, answer and link is made up.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Chat } from "../screens/Chat.tsx";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const MODEL = { model: { provider: "ollama", model: "made-up-large:8b", address: "http://127.0.0.1:11434", hasKey: false, online: false, to: "this computer", sends: null }, here: { ollama: { running: true, address: "http://127.0.0.1:11434", models: [] } } };
const NO_MODEL = { model: null, here: { ollama: { running: false, address: "http://127.0.0.1:11434", models: [] } } };
const OPENED = { link: "sosia:evidence/4", evidence: { source: "build-notes.txt", source_kind: "document", passage: "Brazed the made-up tandem frame in one weekend." } };

type Line = Record<string, unknown>;

/**
 * A made-up server: /api/model and /api/open answer at once; /api/chat
 * streams the lines a test pushes, one ChatEvent per line, until it ends.
 */
function server(model: unknown = MODEL) {
  const calls: Array<{ url: URL; init: RequestInit }> = [];
  let push: (line: Line) => void = () => {};
  let end: () => void = () => {};
  const fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), "http://127.0.0.1:4000/");
    calls.push({ url, init });
    if (url.pathname === "/api/model") return Response.json(model);
    if (url.pathname === "/api/open") return Response.json({ ...OPENED, link: url.searchParams.get("link") });
    if (url.pathname === "/api/chat") {
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          push = (line) => controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
          end = () => controller.close();
          init.signal?.addEventListener("abort", () => controller.error(new DOMException("stopped", "AbortError")));
        },
      });
      return new Response(body, { headers: { "Content-Type": "application/x-ndjson", "Sosia-Chat-Id": "chat-1" } });
    }
    return Response.json({ error: { code: "not_found", message: "Nothing is here." } }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  return {
    calls,
    push: (line: Line) => act(async () => push(line)),
    end: () => act(async () => end()),
  };
}

async function ask(question: string) {
  const box = await screen.findByRole("textbox", { name: "Ask your twin" });
  await userEvent.type(box, question);
  await userEvent.click(screen.getByRole("button", { name: "Ask" }));
}

const GOOD = "They brazed a tandem frame in one weekend (sosia:evidence/4).";
const BAD = "They are faster than most builders.";

describe("talk to the twin", () => {
  it("opens each claim's source beside the answer with one click (chat.steps_to_a_source = 1)", async () => {
    const s = server();
    render(<Chat onSessionEnded={() => {}} />);
    await ask("What shows my brazing?");
    await s.push({ kind: "looked", tool: "find", passages: [{ link: "sosia:evidence/4", text: "Brazed the made-up tandem frame in one weekend.", date: "2025-03-14", who: "document" }] });
    await s.push({ kind: "text", text: GOOD });
    await s.push({ kind: "claims", claims: [{ text: GOOD, links: ["sosia:evidence/4"], good: true }] });
    await s.push({ kind: "done" });
    await s.end();
    const claim = await screen.findByRole("button", { name: /They brazed a tandem frame in one weekend/ });
    expect(claim.textContent).not.toMatch(/sosia:/);
    let clicks = 0;
    clicks += 1;
    await userEvent.click(claim);
    const source = await screen.findByRole("complementary", { name: "Source" });
    expect(await within(source).findByText(/Brazed the made-up tandem frame in one weekend\./)).toBeTruthy();
    console.log(`chat.steps_to_a_source = ${clicks}`);
    expect(clicks).toBe(1);
    expect(s.calls.some((call) => call.url.pathname === "/api/open" && call.url.searchParams.get("link") === "sosia:evidence/4")).toBe(true);
    const sent = JSON.parse(String(s.calls.find((call) => call.url.pathname === "/api/chat")!.init.body));
    expect(sent).toEqual({ text: "What shows my brazing?" });
  });

  it("marks a claim without a good link with daggers and says why, in words", async () => {
    const s = server();
    render(<Chat onSessionEnded={() => {}} />);
    await ask("Am I quick?");
    await s.push({ kind: "text", text: `${GOOD} ${BAD}` });
    await s.push({
      kind: "claims",
      claims: [
        { text: GOOD, links: ["sosia:evidence/4"], good: true },
        { text: BAD, links: [], good: false, why: "no link" },
      ],
    });
    await s.push({ kind: "done" });
    await s.end();
    const bad = await screen.findByText((_, el) => !!el?.matches(".claim-bad") && (el.textContent ?? "").includes(BAD));
    expect(bad.textContent).toMatch(/^†.*†$/);
    expect(bad.closest("p, li, div")!.textContent).toMatch(/Not from your twin: no link\./);
    expect(screen.queryByRole("button", { name: new RegExp(BAD) })).toBeNull();
  });

  it("says an answer that is still coming is not checked yet, and does not announce it word by word", async () => {
    const s = server();
    render(<Chat onSessionEnded={() => {}} />);
    await ask("What shows my brazing?");
    await s.push({ kind: "text", text: "They brazed " });
    await s.push({ kind: "text", text: "a tandem frame" });
    const answer = await screen.findByRole("article", { name: /answer/i });
    expect(answer.textContent).toMatch(/Not checked yet/);
    expect(answer.getAttribute("aria-busy")).toBe("true");
    expect(answer.closest("[aria-live]")).toBeNull();
    const announced = screen.getByTestId("announce");
    expect(announced.getAttribute("aria-live")).toBe("polite");
    expect(announced.textContent).toBe("");
    await s.push({ kind: "text", text: " in one weekend (sosia:evidence/4)." });
    await s.push({ kind: "claims", claims: [{ text: GOOD, links: ["sosia:evidence/4"], good: true }] });
    await s.push({ kind: "done" });
    await s.end();
    expect(await screen.findByText(/They brazed a tandem frame in one weekend/, { selector: "[data-testid=announce]" })).toBeTruthy();
    expect(announced.textContent).not.toMatch(/sosia:/);
    expect(answer.textContent).not.toMatch(/Not checked yet/);
    expect(answer.getAttribute("aria-busy")).toBe("false");
  });

  it("loads nothing from an outside link or picture, and opens a link only after its address was shown", async () => {
    const s = server();
    render(<Chat onSessionEnded={() => {}} />);
    await ask("Where is my shop?");
    const text = "See [the shop](https://shop.example/frames) and ![a frame](https://img.example/frame.png) or javascript:alert(1).";
    await s.push({ kind: "text", text });
    await s.push({ kind: "claims", claims: [{ text, links: [], good: false, why: "no link" }] });
    await s.push({ kind: "done" });
    await s.end();
    await screen.findByText(/Not from your twin/);
    expect(document.querySelector("img[src*='example'], img[src^='http']")).toBeNull();
    expect(document.querySelector("a[href^='https://shop'], a[href^='javascript']")).toBeNull();
    expect(screen.getByText(/A picture, not loaded/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Show the address of the shop/ }));
    expect(screen.getByText("https://shop.example/frames")).toBeTruthy();
    const link = screen.getByRole("link", { name: /Open https:\/\/shop\.example\/frames/ });
    expect(link.getAttribute("href")).toBe("https://shop.example/frames");
    expect(link.getAttribute("rel")).toMatch(/noopener/);
    expect(link.getAttribute("rel")).toMatch(/noreferrer/);
    expect(s.calls.every((call) => call.url.hostname === "127.0.0.1")).toBe(true);
  });

  it("shows under each answer what was sent and to whom", async () => {
    const s = server({ ...MODEL, model: { ...MODEL.model, provider: "anthropic", online: true, to: "Anthropic" } });
    render(<Chat onSessionEnded={() => {}} />);
    await ask("What shows my brazing?");
    await s.push({ kind: "looked", tool: "find", passages: [{ link: "sosia:evidence/4", text: "x", date: null, who: "document" }, { link: "sosia:fact/2", text: "y", date: null, who: "document" }] });
    await s.push({ kind: "text", text: GOOD });
    await s.push({ kind: "claims", claims: [{ text: GOOD, links: ["sosia:evidence/4"], good: true }] });
    await s.push({ kind: "done" });
    await s.end();
    expect((await screen.findByText(/2 passages from your twin were sent to Anthropic/)).textContent).toBeTruthy();
  });

  it("names the model that answered, in plain words, and a model line does not end the answer", async () => {
    const s = server({ ...MODEL, model: { ...MODEL.model, provider: "heimdall", online: true, to: "Heimdall", hasKey: true } });
    render(<Chat onSessionEnded={() => {}} />);
    await ask("What shows my brazing?");
    await s.push({ kind: "text", text: GOOD });
    await s.push({ kind: "model", model: "made-up-plan-small" });
    const answer = await screen.findByRole("article", { name: /answer/i });
    expect(answer.getAttribute("aria-busy")).toBe("true");
    expect(answer.textContent).toMatch(/Not checked yet/);
    await s.push({ kind: "claims", claims: [{ text: GOOD, links: ["sosia:evidence/4"], good: true }] });
    await s.push({ kind: "done" });
    await s.end();
    expect((await within(answer).findByText("Answered by made-up-plan-small.")).textContent).toBeTruthy();
    expect(answer.getAttribute("aria-busy")).toBe("false");
    expect(answer.textContent).not.toMatch(/test-key/);
  });

  it("ends an answer whose stream stops after the model line without a done", async () => {
    const s = server();
    render(<Chat onSessionEnded={() => {}} />);
    await ask("Anything?");
    await s.push({ kind: "text", text: GOOD });
    await s.push({ kind: "model", model: "made-up-plan-small" });
    await s.end();
    const answer = await screen.findByRole("article", { name: /answer/i });
    await within(answer).findByText("Answered by made-up-plan-small.");
    expect(answer.getAttribute("aria-busy")).toBe("false");
    expect(answer.textContent).not.toMatch(/Not checked yet/);
  });

  it("with no model, leads to settings and to search", async () => {
    server(NO_MODEL);
    render(<Chat onSessionEnded={() => {}} />);
    const settings = await screen.findByRole("link", { name: /Choose a model/ });
    expect(settings.getAttribute("href")).toBe("#/settings");
    expect(screen.getByRole("link", { name: /Search your record/ }).getAttribute("href")).toBe("#/record");
    expect(screen.queryByRole("textbox", { name: "Ask your twin" })).toBeNull();
  });

  it.each([
    ["bad_key", "The key was not taken."],
    ["too_many", "Your claude command says the plan is used up. Or choose Ollama or your own key in settings."],
    ["not_signed_in", "Your claude command is not signed in. Run claude in a terminal and sign in there. Or choose Ollama or your own key in settings."],
  ] as const)("shows the server's explanation for %s and leads to settings", async (code, message) => {
    const s = server();
    render(<Chat onSessionEnded={() => {}} />);
    await ask("Anything?");
    await s.push({ kind: "claims", claims: [] });
    await s.push({ kind: "error", code, message });
    await s.end();
    expect((await screen.findByRole("alert")).textContent).toContain(message);
    expect(screen.getByRole("link", { name: /Settings/ }).getAttribute("href")).toBe("#/settings");
  });

  it("stops an answer, keeps what came, and sends the chat's id with the next question", async () => {
    const s = server();
    render(<Chat onSessionEnded={() => {}} />);
    await ask("First?");
    await s.push({ kind: "text", text: "Part of it" });
    await userEvent.click(await screen.findByRole("button", { name: "Stop" }));
    expect(await within(screen.getByRole("article", { name: /answer/i })).findByText(/Stopped\. What came is kept\./)).toBeTruthy();
    expect(within(screen.getByRole("article", { name: /answer/i })).getByText(/Part of it/)).toBeTruthy();
    await ask("Second?");
    const bodies = s.calls.filter((call) => call.url.pathname === "/api/chat").map((call) => JSON.parse(String(call.init.body)));
    expect(bodies[1]).toEqual({ id: "chat-1", text: "Second?" });
  });
});

// Drafts for a side (story ap-12). The sides, drafts and numbers are made up.
const SIDES = { sides: [{ id: 1, name: "Work", tone: "Plain and short.\nAvoid: synergy" }], sources: [], waiting: 0, waitingPieces: [], pieces: [], again: [] };
const FLOWERY = "Our sprint blossomed like a meadow of shimmering promise.";
const DRAFT = `The queue fix cut wait times by 35 percent (sosia:evidence/4). ${FLOWERY}`;

function draftServer(model: unknown = MODEL) {
  const s = server(model);
  const inner = vi.mocked(globalThis.fetch);
  const checks: Array<Record<string, unknown>> = [];
  const outer = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), "http://127.0.0.1:4000/");
    if (url.pathname === "/api/sides") {
      s.calls.push({ url, init });
      return Response.json(SIDES);
    }
    if (url.pathname === "/api/drafts/check") {
      s.calls.push({ url, init });
      const body = JSON.parse(String(init.body)) as { text: string; meanIt?: boolean };
      checks.push(body);
      const held = { text: "It went up 90 percent.", links: [], good: false, why: "no link", needs: ["number"] };
      const tone = body.meanIt
        ? { passed: true, meantIt: true, remarks: [], more: 0, reading: "off" }
        : model === NO_MODEL
          ? { passed: true, meantIt: false, remarks: [], more: 0, reading: "no_model" }
          : { passed: false, meantIt: false, remarks: [{ kind: "reading", sentence: FLOWERY, why: "Too flowery for Work: say what happened." }], more: 0, reading: "done" };
      return Response.json({ draft: body.text, claims: [held], tone });
    }
    return inner(input, init);
  });
  vi.stubGlobal("fetch", outer);
  return { ...s, checks };
}

describe("drafts for a side", () => {
  it("asks for a draft in a side, says which sentence does not fit and why, and leaves the draft as it was", async () => {
    const s = draftServer();
    render(<Chat onSessionEnded={() => {}} />);
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Ask from" }), "Work");
    await userEvent.click(screen.getByRole("checkbox", { name: "A draft" }));
    await ask("Write the sprint note for the team.");
    await s.push({ kind: "text", text: DRAFT });
    await s.push({ kind: "claims", claims: [{ text: "The queue fix cut wait times by 35 percent (sosia:evidence/4).", links: ["sosia:evidence/4"], good: true }] });
    await s.push({ kind: "done" });
    await s.end();
    const sent = JSON.parse(String(s.calls.find((call) => call.url.pathname === "/api/chat")!.init.body));
    expect(sent).toMatchObject({ side: 1, draft: true });

    await userEvent.click(await screen.findByRole("button", { name: "Check it" }));
    const remarks = await screen.findByRole("list", { name: "What does not fit" });
    expect(remarks.textContent).toContain(FLOWERY);
    expect(remarks.textContent).toContain("Too flowery for Work");
    expect(s.checks[0]).toEqual({ text: DRAFT, side: 1 });
    expect(screen.getByText(/The draft is unchanged/)).toBeTruthy();
    expect(screen.getByText(/blossomed like a meadow/, { selector: ".talk-text *" })).toBeTruthy();
    const held = screen.getByRole("list", { name: "Held: not backed by your twin" });
    expect(held.textContent).toContain("90 percent");

    await userEvent.click(screen.getByRole("button", { name: "I mean it" }));
    expect(await screen.findByText(/You mean it: the tone is not checked/)).toBeTruthy();
    expect(s.checks[1]).toEqual({ text: DRAFT, side: 1, meanIt: true });
    expect(screen.getByRole("list", { name: "Held: not backed by your twin" }).textContent).toContain("90 percent");
  });

  it("copies the message without its links and sends it nowhere", async () => {
    const s = draftServer();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<Chat onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("checkbox", { name: "A draft" }));
    await ask("A note for the team.");
    await s.push({ kind: "text", text: DRAFT });
    await s.push({ kind: "done" });
    await s.end();
    const before = s.calls.length;
    await userEvent.click(await screen.findByRole("button", { name: "Copy the message" }));
    expect(writeText).toHaveBeenCalledWith(`The queue fix cut wait times by 35 percent. ${FLOWERY}`);
    expect(s.calls.length).toBe(before);
    expect(screen.getByText("Nothing is sent by itself.")).toBeTruthy();
  });

  it("with no model, still checks a pasted draft by the plain rules", async () => {
    const s = draftServer(NO_MODEL);
    render(<Chat onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByText("Check a draft you wrote"));
    await userEvent.type(screen.getByRole("textbox", { name: "Your draft" }), "Short and plain.");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "For" }), "Work");
    await userEvent.click(screen.getByRole("button", { name: "Check this draft" }));
    expect(await screen.findByText("No model is chosen, so only the plain rules were checked.")).toBeTruthy();
    expect(s.checks[0]).toEqual({ text: "Short and plain.", side: 1 });
    expect(s.calls.some((call) => call.url.pathname === "/api/chat")).toBe(false);
  });
});
