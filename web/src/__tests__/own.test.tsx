// The own button in Settings, Your records (rt-87): before, while it runs, what stopped it, after, and the way back.
// The server is made up here; the real one is in src/__tests__/own-route.test.ts and e2e/own.spec.ts.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OwnLine, OwnRefusal, OwnView } from "../api/own.ts";
import { OWN_REFUSALS, OWN_WORDS as W } from "../parts/states.ts";
import { HandsContext, useHands } from "../follow.ts";
import { Settings } from "../screens/Settings.tsx";
import { fakeServer, type Reply, type Routes } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const COPY: OwnView = { mode: "mirror", switchedAt: null, wayBackUntil: null, wayBack: false, here: true };
const OWN: OwnView = { mode: "own", switchedAt: "2027-01-03T12:00:00.000Z", wayBackUntil: "2027-01-17T12:00:00.000Z", wayBack: true, here: true };
const automatic = { destination: "/made-up", lastSuccess: null, lastFile: null, error: null, warning: null };

/** A stream the test feeds line by line. */
function stream() {
  let feed!: ReadableStreamDefaultController<Uint8Array>;
  const raw = new ReadableStream<Uint8Array>({ start: (controller) => void (feed = controller) });
  return {
    reply: { body: null, raw, headers: { "Content-Type": "application/x-ndjson" } } satisfies Reply,
    say: (line: OwnLine) => act(async () => feed.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`))),
    end: () => act(async () => feed.close()),
  };
}
/** Settings as the window holds it: what one part hears of who holds the records, the others follow. */
const nothing = () => {};
function Window() {
  const { hands, heard } = useHands();
  return (
    <HandsContext.Provider value={hands}>
      <Settings section="own-records" onHolder={heard} onSessionEnded={nothing} />
    </HandsContext.Provider>
  );
}
const open = (routes: Routes) => {
  const server = fakeServer({ "/api/backup/automatic": { body: automatic }, ...routes });
  render(<Window />);
  return server;
};
/** Only of this part: the one beside it has a Try again of its own. */
const button = (name: string) => within(document.querySelector<HTMLElement>(".own")!).getByRole("button", { name }) as HTMLButtonElement;
const posts = (calls: ReturnType<typeof fakeServer>["calls"], route = "/api/own") => calls.filter((c) => c.url.pathname === route && c.init.method === "POST");
const fill = async () => {
  await userEvent.type(await screen.findByLabelText(W.file), "/made-up/gigradar.db");
  await userEvent.type(screen.getByLabelText(W.folder), "/made-up/gigradar");
};

describe("before", () => {
  it("says what changes, and the button waits for the file and one of the two choices", async () => {
    const { calls } = open({ "/api/own": { body: COPY } });
    expect((await screen.findByRole("heading", { name: W.copyTitle })).id).toBe("own-records");
    for (const [, says] of W.changed) screen.getByText(says);
    const go = button(W.go);
    expect(go.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText(W.folder), "/made-up/gigradar");
    expect(go.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText(W.file), "  ");
    expect(go.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText(W.file), "/made-up/gigradar.db{Enter}");
    expect(posts(calls)).toHaveLength(1);
  });

  it("the tick takes the place of the folder", async () => {
    const { calls } = open({ "/api/own": (_url, init) => (init.method === "POST" ? { status: 400, body: { error: { code: "bad_request", message: "no" } } } : { body: COPY }) });
    await userEvent.type(await screen.findByLabelText(W.file), "/made-up/gigradar.db");
    expect(button(W.go).disabled).toBe(true);
    await userEvent.click(screen.getByLabelText(W.never));
    expect((screen.getByLabelText(W.folder) as HTMLInputElement).disabled).toBe(true);
    await userEvent.click(button(W.go));
    expect(JSON.parse(String(posts(calls)[0]!.init.body))).toEqual({ source: "/made-up/gigradar.db", neverAsked: true });
  });

  it("a twin that never was a copy, and one that could not be read, show nothing of it", async () => {
    const { calls } = open({ "/api/own": { body: { ...OWN, switchedAt: null, wayBackUntil: null, wayBack: false } } });
    await screen.findByRole("heading", { name: "Back up and move" });
    await waitFor(() => expect(calls.filter((c) => c.url.pathname === "/api/own").length).toBeGreaterThan(1));
    expect(document.querySelector(".own")).toBeNull();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("a paired device reads the state, and one line says where it works", async () => {
    open({ "/api/own": { body: { ...COPY, here: false } } });
    await screen.findByText(W.onlyThere);
    expect(screen.queryByRole("button", { name: W.go })).toBeNull();
    expect(screen.queryByLabelText(W.file)).toBeNull();
    const notes = screen.getAllByRole("note");
    expect(notes.map((one) => one.textContent)).toEqual([expect.stringContaining(W.bannerCopy), expect.stringContaining(W.bannerPaired)]);
    expect(within(notes[0]!).queryByRole("link")).toBeNull();
  });
});

describe("while it runs, and after", () => {
  it("a line per check in order, then the title has the focus and the page no longer calls it a copy", async () => {
    const run = stream();
    let view: OwnView = COPY;
    const { calls } = open({ "/api/own": (_url, init) => (init.method === "POST" ? run.reply : { body: view }) });
    await screen.findByText(W.bannerCopy);
    await fill();
    await userEvent.dblClick(button(W.go));
    expect(posts(calls)).toHaveLength(1);
    expect(document.activeElement?.textContent).toBe(W.checking);
    screen.getByText(W.noStop);
    expect(screen.queryByRole("button", { name: /stop|cancel/i })).toBeNull();
    const passed = () => screen.queryAllByRole("listitem").filter((one) => one.closest(".own")).map((one) => one.textContent);
    await run.say({ step: "backup" });
    await run.say({ step: "import" });
    expect(passed()).toEqual([W.steps.backup.done, W.steps.import.done]);
    expect(document.querySelector('.own [role="status"]')?.textContent).toBe(`${W.now} ${W.steps.links.now}`);
    await run.say({ step: "links" });
    screen.getByText(W.passed);
    await run.say({ step: "copy" });
    await run.say({ step: "yours" });
    view = OWN;
    const before = calls.filter((c) => c.url.pathname === "/api/backup/automatic").length;
    await run.say({ done: true, state: OWN, brokenBefore: 0 });
    await run.end();
    const title = await screen.findByRole("heading", { name: W.ownTitle });
    expect(document.activeElement).toBe(title);
    screen.getByText("Your twin owns its records since 3 January 2027.");
    screen.getByText(/You can go back until 17 January 2027/);
    screen.getByText(W.linksWhole);
    await waitFor(() => expect(screen.queryByText(W.bannerCopy)).toBeNull());
    expect(calls.filter((c) => c.url.pathname === "/api/backup/automatic").length).toBeGreaterThan(before);
  });

  it("links that led nowhere before are named as such, never as whole", async () => {
    const run = stream();
    open({ "/api/own": (_url, init) => (init.method === "POST" ? run.reply : { body: COPY }) });
    await fill();
    await userEvent.click(button(W.go));
    await run.say({ done: true, state: OWN, brokenBefore: 2 });
    await screen.findByText(W.linksBefore(2));
    expect(screen.queryByText(W.linksWhole)).toBeNull();
  });

  it("another window's switch is followed to its end, and nobody's focus is taken", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let answer: unknown = { running: { what: "own", done: ["backup"] } };
    open({ "/api/own": () => ({ body: answer }) });
    await screen.findByText(W.steps.backup.done);
    const at = document.activeElement;
    answer = { ...COPY, refused: { code: "no_sign", message: "x", what: "own" } };
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect((await screen.findByRole("alert")).textContent).toContain(OWN_REFUSALS.no_sign.todo);
    expect(document.activeElement === at || document.activeElement === document.body || document.activeElement?.id === "own-records").toBe(true);
  });
});

describe("left while it runs", () => {
  it("its end is not told to the window as seen: the window follows by itself", async () => {
    const line = stream();
    let now: OwnView = COPY;
    fakeServer({ "/api/backup/automatic": { body: automatic }, "/api/own": (_url, init) => (init.method === "POST" ? line.reply : { body: now }) });
    const heard = vi.fn();
    const shown = render(<Settings section="own-records" onHolder={heard} onSessionEnded={nothing} />);
    await fill();
    await userEvent.click(button(W.go));
    expect(heard.mock.calls).toEqual([["mirror"]]);
    shown.unmount();
    now = OWN;
    await line.end();
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(heard.mock.calls).toEqual([["mirror"]]);
  });

  it("Settings on another group drops the banner when the window hears that it ended", async () => {
    let now: OwnView = COPY;
    fakeServer({ "/api/own": () => ({ body: now }), "/api/status": () => ({ body: { twin: { mode: now.mode } } }) });
    const shown = render(<Settings section="light-and-dark" holder="mirror" onSessionEnded={() => {}} />);
    await screen.findByText(W.bannerCopy);
    now = OWN;
    shown.rerender(<Settings section="light-and-dark" holder="own" onSessionEnded={() => {}} />);
    await waitFor(() => expect(screen.queryByText(W.bannerCopy)).toBeNull());
  });
});

describe("what stopped it", () => {
  it("names the check, what to do, and that nothing changed; the choices stay and it can be tried again", async () => {
    const run = stream();
    const { calls } = open({ "/api/own": (_url, init) => (init.method === "POST" ? run.reply : { body: COPY }) });
    await userEvent.type(await screen.findByLabelText(W.file), "/made-up/gigradar.db");
    await userEvent.click(screen.getByLabelText(W.never));
    await userEvent.click(button(W.go));
    await run.say({ step: "backup" });
    await run.say({ done: false, refused: { code: "asked_before", message: "x" }, state: COPY });
    await run.end();
    screen.getByText(W.stopped);
    screen.getByText(W.steps.backup.done);
    screen.getByText(OWN_REFUSALS.asked_before.what);
    expect(document.activeElement?.textContent).toContain(OWN_REFUSALS.asked_before.todo);
    expect(document.activeElement?.textContent).toContain(W.asItWas);
    expect((screen.getByLabelText(W.file) as HTMLInputElement).value).toBe("/made-up/gigradar.db");
    expect((screen.getByLabelText(W.never) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(button(W.again));
    expect(posts(calls)).toHaveLength(2);
  });

  it("one nobody knows is shown in its own words", async () => {
    open({ "/api/own": { body: { ...COPY, refused: { code: "unknown", message: "The kiln is cold", what: "own" } } } });
    expect((await screen.findByText(/The kiln is cold/)).textContent).toContain(W.found);
    // It is old news when the page opens: shown, not called out.
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("every refusal has a plain sentence and a next step, with no word of the engine in it", () => {
    for (const [code, { what, todo }] of Object.entries(OWN_REFUSALS) as Array<[OwnRefusal, { what: string; todo: string }]>) {
      expect(what, code).toMatch(/^[A-Z].*[^.]$/);
      expect(todo, code).toMatch(/\.$/);
      expect(`${what} ${todo}`, code).not.toMatch(/mirror|solid|capability|snapshot|--|sosia:/);
    }
  });

  it("a busy folder is said, and an answer that never came is asked after, never guessed", async () => {
    let gone = false;
    open({
      "/api/own": (_url, init) => {
        if (gone) throw new TypeError("Failed to fetch");
        return init.method === "POST" ? { status: 409, body: { error: { code: "busy", message: "A backup runs." } } } : { body: COPY };
      },
    });
    await fill();
    await userEvent.click(button(W.go));
    await screen.findByText(OWN_REFUSALS.busy.what);
    gone = true;
    await userEvent.click(button(W.again));
    await screen.findByText(W.noAnswer);
    expect(screen.queryByText(new RegExp(W.asItWas))).toBeNull();
  });
});

describe("going back", () => {
  const routes = (writtenSince: unknown[], answer: () => Reply): Routes => ({
    "/api/own": { body: OWN },
    "/api/own/back": (_url, init) => (JSON.parse(String(init.body)).yes ? answer() : { body: { writtenSince } }),
  });

  it("names what was written since, asks once, and Escape closes it", async () => {
    const { calls } = open(routes([{ kind: "fact", n: 5, names: ["Glazing", "Soldering", "Kiln building"] }, { kind: "document", n: 1, names: ["Raku notes"] }], () => ({ body: { done: true, state: COPY } })));
    await userEvent.click(await screen.findByRole("button", { name: W.goBack }));
    const asks = await screen.findByRole("group", { name: W.asks });
    expect(within(asks).getAllByRole("listitem").map((one) => one.textContent)).toEqual(["5 facts: Glazing, Soldering, Kiln building and 2 more", "1 paper: Raku notes"]);
    expect(document.activeElement).toBe(within(asks).getByRole("button", { name: W.keep }));
    expect(posts(calls, "/api/own/back")).toHaveLength(1);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: W.asks })).toBeNull();
    expect(document.activeElement).toBe(button(W.goBack));
    await userEvent.click(button(W.goBack));
    await userEvent.click(within(await screen.findByRole("group", { name: W.asks })).getByRole("button", { name: W.goBack }));
    const title = await screen.findByRole("heading", { name: W.copyTitle });
    expect(document.activeElement).toBe(title);
  });

  it("a way back that did not work says so, and the twin is as it is", async () => {
    open(routes([], () => ({ status: 409, body: { error: { code: "decided", message: "no" }, refused: { code: "copy_gone", message: "x" } } })));
    await userEvent.click(await screen.findByRole("button", { name: W.goBack }));
    await screen.findByText(W.nothingLost);
    await userEvent.click(within(screen.getByRole("group", { name: W.asks })).getByRole("button", { name: W.goBack }));
    expect((await screen.findByText(W.notBack)).closest(".way-failed")?.textContent).toContain(W.asItIs);
    screen.getByText(new RegExp(OWN_REFUSALS.copy_gone.what));
  });

  it("after 14 days there is no button, and the day it closed is there", async () => {
    open({ "/api/own": { body: { ...OWN, wayBack: false } } });
    await screen.findByText(W.closed("17 January 2027"));
    expect(screen.queryByRole("button", { name: W.goBack })).toBeNull();
  });
});
