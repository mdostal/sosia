// The map of skills and knowledge (ap-28). All names are made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readRoute } from "../route.ts";
import { SkillMap } from "../screens/Map.tsx";
import { fakeServer, STATUS, type Routes } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

const moment = (source: string, date: string | null, n = 0) => ({ source, link: `${source}#turn=${n}`, date, mentions: 1, found: "on the fact" });
const theme = (id: number, name: string, moments: ReturnType<typeof moment>[], extra: Record<string, unknown> = {}) => ({
  link: `sosia:fact/${id}`,
  kind: "skill",
  factKind: "skill",
  name,
  moments,
  sources: new Set(moments.map((m) => m.source)).size,
  first: moments.find((m) => m.date)?.date ?? null,
  last: moments.filter((m) => m.date).at(-1)?.date ?? null,
  peak: null,
  undated: moments.filter((m) => !m.date).length,
  level: null,
  proof: 0,
  lastUsed: null,
  confirmed: false,
  answer: "not proven yet",
  strong: false,
  ...extra,
});

const R1 = "sosia:recording/1";
const R2 = "sosia:recording/2";
const WHEELS = theme(1, "Wheel truing", [moment(R1, "2022-03-01"), moment(R2, "2024-05-01"), moment(R2, "2024-05-01", 4)], { level: "advanced", proof: 3, answer: "proven", confirmed: true, lastUsed: "2024-05-01" });
const BRAZE = theme(2, "Brazing", [moment(R2, "2024-05-01")]);
const GLUE = theme(3, "Glue-ups", [moment(R1, "2022-03-01")]);
const DENIED = theme(4, "Unicycles", [], { answer: "denied by the owner" });
const LINE = {
  a: { link: WHEELS.link, name: "Wheel truing", kind: "skill" },
  b: { link: BRAZE.link, name: "Brazing", kind: "skill" },
  reasons: [
    { why: "same passage", source: R2, link: `${R2}#turn=0`, date: "2024-05-01" },
    { why: "edge", relation: "used_in", rationale: "Brazed the truing stand.", confirmation: "confirmed", link: "sosia:fact/1" },
  ],
};

const HIDDEN_NONE = { known: true, say: null, offer: null, rule: "", publicSources: [], skills: [], words: [], documents: [] };

const routes = (extra: Routes = {}): Routes => ({
  "/api/status": { body: { twin: STATUS } },
  "/api/themes": (url) => ({ body: url.searchParams.get("until") === "2022" ? [{ ...WHEELS, moments: WHEELS.moments.slice(0, 1), sources: 1 }, { ...BRAZE, moments: [], sources: 0 }, GLUE, DENIED] : [WHEELS, BRAZE, GLUE, DENIED] }),
  "/api/connections": (url) => ({ body: url.searchParams.get("until") === "2022" ? [] : [LINE] }),
  "/api/hardly-shown": { body: HIDDEN_NONE },
  "/api/open": { body: { link: `${R2}#turn=0`, title: "Frame shop sync", date: "2024-05-01", url: null, held: null, turns: [] } },
  ...extra,
});

const open = async (extra?: Routes) => {
  const server = fakeServer(routes(extra));
  render(<SkillMap onSessionEnded={() => {}} />);
  await screen.findByRole("group", { name: /Map of 3 words/ });
  return server;
};

describe("the map", () => {
  it("has its own address", () => {
    expect(readRoute("#/map")).toEqual({ screen: "map" });
  });

  it("draws every word but the denied ones, strong evidence solid and the rest dashed, the owner's yes as a tick, and says so in words", async () => {
    await open();
    const map = screen.getByRole("group", { name: /Map of 3 words/ });
    const wheels = within(map).getByRole("button", { name: /^Wheel truing: 3 moments, proven, solid outline: there is something to show, you said yes/ });
    expect(wheels.getAttribute("class")).toContain("solid");
    expect(wheels.querySelector(".map-word-yes")).not.toBeNull();
    const braze = within(map).getByRole("button", { name: /^Brazing: 1 moment, not proven yet, dashed outline: only mentioned$/ });
    expect(braze.getAttribute("class")).toContain("dashed");
    expect(braze.getAttribute("aria-label")).not.toContain("you said yes");
    expect(braze.querySelector(".map-word-yes")).toBeNull();
    expect(within(map).queryByRole("button", { name: /Unicycles/ })).toBeNull();
    expect(screen.getByText("Solid outline: strong evidence. Dashed: weaker evidence")).toBeTruthy();
    expect(screen.getByText("Tick: you said yes")).toBeTruthy();
  });

  it("a yes on weak evidence keeps the dashed outline and gets the tick, so dashed never reads as 'you have not said yes'", async () => {
    const said = theme(2, "Brazing", [moment(R2, "2024-05-01")], { proof: 1, confirmed: true });
    await open({ "/api/themes": { body: [WHEELS, said, GLUE, DENIED] } });
    const braze = screen.getByRole("button", { name: /^Brazing: 1 moment, not proven yet, dashed outline: on a profile or in a document, you said yes$/ });
    expect(braze.getAttribute("class")).toContain("dashed");
    expect(braze.getAttribute("class")).toContain("confirmed");
    expect(braze.querySelector(".map-word-yes")).not.toBeNull();
  });

  it("says a solid outline in words even when the word is not proven, so a screen reader can tell solid from dashed", async () => {
    const disputed = theme(2, "Brazing", [moment(R2, "2024-05-01")], { proof: 3, confirmed: true, answer: "disputed" });
    await open({ "/api/themes": { body: [WHEELS, disputed, GLUE, DENIED] } });
    const braze = screen.getByRole("button", { name: /^Brazing: 1 moment, not proven yet, solid outline: there is something to show, you said yes$/ });
    expect(braze.getAttribute("class")).toContain("solid");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "List" }));
    const row = within(screen.getByRole("list", { name: "Words" })).getByRole("button", { name: /^Brazing/ });
    expect(row.textContent).toContain("Not proven yet · There is something to show · You said yes");
    expect(row.textContent).not.toContain("Strong");
  });

  it("a picked word shows its level, proof, last use and yes, keeps its neighbours in front and can be put in the middle", async () => {
    await open();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Wheel truing: 3 moments/ }));
    const about = screen.getByRole("region", { name: "Wheel truing" });
    expect(within(about).getByText("Advanced")).toBeTruthy();
    expect(within(about).getByText("There is something to show")).toBeTruthy();
    expect(within(about).getByText("2024-05-01")).toBeTruthy();
    expect(within(about).getByText("Confirmed by you")).toBeTruthy();
    expect(within(about).getByRole("button", { name: /Brazing/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Brazing: 1 moment/ }).getAttribute("class")).not.toContain("back");
    expect(screen.getByRole("button", { name: /Glue-ups: 1 moment/ }).getAttribute("class")).toContain("back");
    await user.click(within(about).getByRole("button", { name: "Put it in the middle" }));
    expect(within(about).getByRole("button", { name: "Back to the usual places" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("says what is missing and links to the record to add it", async () => {
    await open();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Brazing: 1 moment/ }));
    const stronger = screen.getByRole("region", { name: "Make Brazing stronger" });
    expect(within(stronger).getByText("No level set")).toBeTruthy();
    expect(within(stronger).getByText("Not confirmed by you yet")).toBeTruthy();
    expect(within(stronger).getByRole("link", { name: "Open Brazing in the record" }).getAttribute("href")).toBe("#/record?open=sosia%3Afact%2F2");
  });

  it("a level and a last use that only a held paper says are not shown, never missing", async () => {
    await open({ "/api/themes": { body: [WHEELS, { ...BRAZE, levelNotShown: true, lastUsedNotShown: true }, GLUE, DENIED] } });
    await userEvent.setup().click(screen.getByRole("button", { name: /Brazing: 1 moment/ }));
    const about = screen.getByRole("region", { name: "Brazing" });
    expect(within(about).getAllByText("Not shown")).toHaveLength(2);
    expect(about.textContent).not.toMatch(/No level set|Not on file/);
  });

  it("a picked line says why the two are joined, with links that open the source", async () => {
    const server = await open();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Wheel truing and Brazing: together 1 time, linked on file" }));
    const why = screen.getByRole("region", { name: "Why Wheel truing and Brazing are joined" });
    const link = within(why).getByRole("link", { name: /In the same passage of recording 2/ });
    expect(within(why).getByRole("link", { name: /On file: used in. Brazed the truing stand./ })).toBeTruthy();
    await user.click(link);
    expect(await screen.findByRole("complementary", { name: "Source" })).toBeTruthy();
    expect(server.calls.some((c) => c.url.pathname === "/api/open" && c.url.searchParams.get("link") === `${R2}#turn=0`)).toBe(true);
  });

  it("the slider counts only what was on file by then", async () => {
    const server = await open();
    const slider = screen.getByRole("slider", { name: "Drag to see how it grew" });
    expect(slider.getAttribute("aria-valuetext")).toBe("Today");
    // 2022..2024, then Today: 2022 is the first stop.
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(slider, { target: { value: "0" } });
    await screen.findByRole("group", { name: /Map of 2 words/ });
    expect(server.calls.some((c) => c.url.pathname === "/api/themes" && c.url.searchParams.get("until") === "2022")).toBe(true);
    expect(server.calls.some((c) => c.url.pathname === "/api/connections" && c.url.searchParams.get("until") === "2022")).toBe(true);
    expect(screen.getByRole("button", { name: /Wheel truing: 1 moment, proven/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Brazing/ })).toBeNull();
  });

  it("the list has the same words, numbers and connections, and the ones the map leaves out", async () => {
    await open();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "List" }));
    const list = screen.getByRole("list", { name: "Words" });
    const wheels = within(list).getByRole("button", { name: /^Wheel truing/ });
    expect(wheels.textContent).toContain("3 moments");
    expect(wheels.textContent).toContain("Proven · There is something to show · You said yes");
    expect(within(list).getByRole("button", { name: /^Glue-ups/ }).textContent).toContain("Only mentioned");
    expect(within(list).getByRole("button", { name: /^Glue-ups/ }).textContent).not.toContain("You said yes");
    expect(wheels.textContent).toContain("Meets Brazing (together 1 time, linked on file)");
    expect(within(list).getByRole("button", { name: /Unicycles/ })).toBeTruthy();
    await user.click(wheels);
    expect(wheels.getAttribute("aria-expanded")).toBe("true");
    expect(within(list).getByRole("link", { name: /In the same passage of recording 2/ })).toBeTruthy();
  });

  it("says when nothing has a date, and there is no slider", async () => {
    const undated = theme(5, "Lacing", [moment(R1, null)]);
    fakeServer(routes({ "/api/themes": { body: [undated] }, "/api/connections": { body: [] } }));
    render(<SkillMap onSessionEnded={() => {}} />);
    await screen.findByRole("group", { name: /Map of 1 word\./ });
    expect(screen.getByText(/cannot go back in time/)).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("an ended session is handed back", async () => {
    fakeServer({ "/api/status": { status: 401, body: { error: { code: "unauthorized", message: "no" } } } });
    const ended = vi.fn();
    render(<SkillMap onSessionEnded={ended} />);
    await vi.waitFor(() => expect(ended).toHaveBeenCalled());
  });

  it("shows a waiting tie reason with ? and the state words from the shared words module in both Map and List views", async () => {
    const waitingLine = {
      a: { link: WHEELS.link, name: "Wheel truing", kind: "skill" },
      b: { link: BRAZE.link, name: "Brazing", kind: "skill" },
      reasons: [
        { why: "edge", relation: "uses_skill", rationale: null, confirmation: "proposed", state: "waits", link: "sosia:fact/1" },
        { why: "edge", relation: "transfers_to", rationale: "Both align tubes.", confirmation: "proposed", state: "taken_in", link: "sosia:fact/1" },
        { why: "edge", relation: "related_to", rationale: null, confirmation: "owner_confirmed", state: "yes", link: "sosia:fact/1" },
        { why: "edge", relation: "part_of", rationale: null, confirmation: "proposed", state: "gigradar", link: "sosia:fact/1" },
      ],
    };
    await open({ "/api/connections": { body: [waitingLine] } });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Wheel truing and Brazing: linked on file" }));
    const why = screen.getByRole("region", { name: "Why Wheel truing and Brazing are joined" });
    const items = within(why).getAllByRole("listitem");
    expect(items[0]!.textContent).toContain("On file: uses skill");
    expect(items[0]!.textContent).toContain("?");
    expect(items[0]!.textContent).toContain("Not yet");
    expect(items[0]!.textContent).not.toContain("proposed");
    expect(items[1]!.textContent).toContain("Taken in");
    expect(items[1]!.textContent).not.toContain("proposed");
    expect(items[2]!.textContent).toContain("Yes");
    expect(items[3]!.textContent).toContain("?");
    expect(items[3]!.textContent).toContain("From GigRadar");

    // Same words and ? in List view
    await user.click(screen.getByRole("button", { name: "List" }));
    const list = screen.getByRole("list", { name: "Words" });
    await user.click(within(list).getByRole("button", { name: /^Wheel truing/ }));
    expect(list.textContent).toContain("?");
    expect(list.textContent).toContain("Not yet");
    expect(list.textContent).toContain("Taken in");
    expect(list.textContent).toContain("From GigRadar");
  });
});

describe("after a paper was held from the map", () => {
  it("a map that cannot be read again does not go on showing what was drawn before", async () => {
    const now = { broken: false, held: false };
    const broken = (body: unknown) => () => (now.broken ? { status: 500, body: { error: { code: "internal", message: "x" } } } : { body });
    const PAPER = "sosia:document/3#line=2";
    await open({
      "/api/themes": broken([WHEELS, BRAZE, GLUE, DENIED]),
      "/api/connections": broken([{ ...LINE, reasons: [{ why: "same passage", source: "sosia:document/3", link: PAPER, date: "2024-05-01" }] }]),
      "/api/hardly-shown": broken(HIDDEN_NONE),
      "/api/open": () => ({ body: now.held ? { link: PAPER, held: "held by the owner" } : { link: PAPER, held: null, name: "cv.txt", note: null, lineCount: 2, lines: [{ link: "", line: 2, here: true, text: "Trued" }] } }),
      "/api/papers/hold": (_url, init) => {
        if (init.method === "POST") now.held = now.broken = true;
        return { body: { link: "sosia:document/3", name: "cv.txt", state: now.held ? "held" : "free", by: "owner", reason: now.held ? "owner" : null } };
      },
    });
    await userEvent.click(screen.getByRole("button", { name: /^Wheel truing and Brazing:/ }));
    await userEvent.click(within(screen.getByRole("region", { name: "Why Wheel truing and Brazing are joined" })).getAllByRole("link")[0]!);
    await userEvent.click(await screen.findByRole("button", { name: /^Hold this paper/ }));
    await screen.findByRole("button", { name: /^Let it go/ });
    await vi.waitFor(() => expect(document.body.textContent).not.toContain("Wheel truing"));
    expect(document.body.textContent).not.toContain("Brazing");
  });
});
