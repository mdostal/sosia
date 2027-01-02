// A held recording's own page: what it says and what can be pressed, in each case it can be held in. Made-up names only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Record } from "../screens/Record.tsx";
import { Recording } from "../screens/Recording.tsx";
import { fakeServer, STATUS } from "./fake-server.ts";

const PRIVATE = "may be private", OWNER = "held by the owner", VOICE = "owner's voice not named", NONE = "no transcript";
const people = (mine = false) => [{ name: "Speaker 1", owner: mine, said: mine }, { name: "Marlow Fenwick", owner: false, said: false }];
/** The server's part: what it keeps, and what each press makes of it. */
function serve(first: string | null, more: { [key: string]: unknown } = {}) {
  let held = first, mine = false;
  const answer = (show: boolean) => ({
    link: "sosia:recording/4", source: "zoom", date: "2026-08-01T10:00:00Z", held, hiddenFacts: held === PRIVATE || held === OWNER ? 2 : 0, canChange: true, released: false, heldByOwner: held === OWNER, searched: true, ...more,
    ...(held && !show ? { turns: null } : { title: "Studio call", url: null, speakers: people(mine), turns: [{ link: "sosia:recording/4#turn=0", at: "0:05", speaker: "Speaker 1", owner: mine, text: "I fired the kiln." }] }),
  });
  const reply = () => ({ body: { link: "sosia:recording/4", held, searchable: held ? 0 : 1 } });
  return fakeServer({
    "/api/recordings/4": (url) => ({ body: answer(url.searchParams.get("show") === "1") }),
    "/api/recordings/4/release": () => ((held = mine ? null : VOICE), reply()),
    "/api/recordings/4/hold": () => ((held = OWNER), reply()),
    "/api/recordings/4/speaker": () => ((mine = true), (held = held === VOICE ? null : held), reply()),
    "/api/recordings/4/unname": () => ((mine = false), (held = VOICE), reply()),
  });
}
const shown = () => render(<Recording id={4} turn={null} onSessionEnded={() => {}} />);
const buttons = () => screen.getAllByRole("button").map((one) => one.textContent);
const text = () => document.body.textContent!;
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

describe("a held recording's page", () => {
  it("that may be private: says how many facts it hides, and takes the decision without showing a word", async () => {
    serve(PRIVATE);
    shown();
    expect(await screen.findByText("2 facts are not shown while this is held.")).toBeTruthy();
    expect(text()).toMatch(/Something in it looks private\. Its words stay out of every answer, and what is known only from it is not shown/);
    expect(text()).not.toMatch(/Studio call|kiln|Speaker 1/);
    expect(buttons()).toEqual(["Show it to me", "It is not private", "Keep it held"]);
    await press("It is not private");
    const said = await screen.findByText(/It is not held as private\. What is known from it shows\. Its words still wait, until you are named in it/);
    expect(said.getAttribute("role")).toBe("status");
    expect(document.activeElement).toBe(said);
    expect(text()).toMatch(/This hides no fact/);
    expect(text()).not.toMatch(/facts are not shown|Studio call/);
    expect(buttons()).toEqual(["Show it to me", "Hold it"]);
  });

  it("kept held: the owner's own hold from then on, which they can let go", async () => {
    serve(PRIVATE);
    shown();
    await screen.findByText(/2 facts/);
    await press("Keep it held");
    expect(await screen.findByText(/Saved\. You hold it/)).toBeTruthy();
    expect(buttons()).toEqual(["Show it to me", "Let it go"]);
  });

  it("with no voice named: says it hides no fact, and who speaks can be named once it is shown, and taken back", async () => {
    const { calls } = serve(VOICE);
    shown();
    expect(await screen.findByText(/Nobody in it is named as you/)).toBeTruthy();
    expect(text()).not.toMatch(/is not shown|not shown while/);
    await press("Show it to me");
    expect(await screen.findByText("I fired the kiln.")).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Who in it is you" })).getAllByRole("button").map((one) => one.textContent)).toEqual(["Speaker 1: that is me", "Marlow Fenwick: that is me"]);
    await press("Speaker 1: that is me");
    expect(await screen.findByText("Saved. Speaker 1 is you. Your own words in it can be searched.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Studio call" })).toBeTruthy();
    expect(JSON.parse(String(calls.find((call) => call.url.pathname.endsWith("/speaker"))!.init.body))).toEqual({ speaker: "Speaker 1" });
    expect(buttons()).toEqual(["Hold it", "Speaker 1 is not me"]);
    await press("Speaker 1 is not me");
    expect(await screen.findByText(/Speaker 1 is not you\. Its words still wait/)).toBeTruthy();
  });

  it("without a transcript: says so, and that it hides nothing", async () => {
    serve(NONE);
    shown();
    expect(await screen.findByText(/No spoken words of it are on file, so there are none to search\. This hides no fact/)).toBeTruthy();
    expect(buttons()).toEqual(["Show it to me", "Hold it"]);
  });

  it.each([PRIVATE, VOICE, NONE])("in a copy: says where it can be changed, with no button that does nothing (%s)", async (held) => {
    serve(held, { canChange: false });
    shown();
    expect(await screen.findByText(/This twin is a copy of what GigRadar holds, so this cannot be decided here/)).toBeTruthy();
    expect(buttons()).toEqual(["Show it to me"]);
    await press("Show it to me");
    expect(await screen.findByText("I fired the kiln.")).toBeTruthy();
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  it("does not say words are searched where the twin does not search them", async () => {
    serve(null, { searched: false });
    shown();
    expect(await screen.findByText(/your twin does not search recordings from this program/)).toBeTruthy();
    expect(text()).not.toMatch(/Only your own words are searched/);
  });

  it("says when a decision was not saved, and leaves the buttons", async () => {
    serve(PRIVATE);
    fakeServer({
      "/api/recordings/4": { body: { link: "sosia:recording/4", source: "zoom", date: "2026-08-01", held: PRIVATE, hiddenFacts: 1, canChange: true, turns: null } },
      "/api/recordings/4/release": { status: 409, body: { error: { code: "busy", message: "x" } } },
    });
    shown();
    expect(await screen.findByText("1 fact is not shown while this is held.")).toBeTruthy();
    await press("It is not private");
    expect((await screen.findByRole("alert")).textContent).toMatch(/Nothing was changed/);
    expect(buttons()).toContain("It is not private");
  });
});

it("Record, Held says how many facts are not shown in all, and each held recording its own number", async () => {
  fakeServer({
    "/api/status": { body: { twin: { ...STATUS, hiddenFacts: 3 } } },
    "/api/recordings": { body: { items: [{ link: "sosia:recording/4", source: "zoom", date: "2026-08-01", held: PRIVATE, hiddenFacts: 2 }, { link: "sosia:recording/5", source: "zoom", date: "2026-08-02", held: VOICE, hiddenFacts: 0 }], next: null } },
    "/api/evidence": { body: { items: [], next: null } },
  });
  render(<Record open={null} view="held" onSessionEnded={() => {}} />);
  expect(await screen.findByText("3 facts are not shown because of what is held.")).toBeTruthy();
  const rows = (await screen.findAllByRole("link", { name: /A held recording/ })).map((one) => one.textContent);
  expect(rows[0]).toMatch(/2 facts are not shown while this is held/);
  expect(rows[1]).not.toMatch(/not shown/);
});
