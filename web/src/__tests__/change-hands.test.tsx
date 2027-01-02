// The records change hands while a page is open (rt-87): nothing typed or chosen is lost, no page is made again for it, and a
// try that was refused changes nothing in any window. Everybody and everything here is made up.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../App.tsx";
import { resetSiteJob } from "../parts/WebsitePages.tsx";
import { CARD_WORDS } from "../parts/card-words.ts";
import { certificateKeep } from "../parts/certificate-form.ts";
import { SWITCHED_OFF } from "../parts/states.ts";
import { fact, fakeServer, STATUS, type Reply, type Routes } from "./fake-server.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
  resetSiteJob();
  certificateKeep.reset();
});

type Mode = "own" | "mirror";
const at = (mode: Mode, more = {}) => ({ twin: { ...STATUS, mode, ...more } });
const SWITCHING = { twin: null, busy: { what: "switch", since: "2027-01-03T12:00:00.000Z" } };
const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const BUSY: Reply = { status: 409, body: { error: { code: "busy", message: "The switch runs." } } };

const question = {
  question: "q1", print: "p1", kind: "dates", ends: "start",
  choices: [{ choice: "a", label: "2014", sources: [] }, { choice: "b", label: "2015", sources: [] }],
  about: { link: "sosia:fact/3", name: "Larkspur Maps", at: null },
};
const SIDES = { sides: [], sources: [], waiting: 0, waitingPieces: [], pieces: [], again: [] };
const reading = (mode: Mode) => ({
  state: "stopped", byOwner: false, read: 0, left: 0, held: 0, close: 0, msPerPaper: null, stopped: null, mode, hasStarted: false, restarted: false, stopCode: null, nextRetryAt: null, followOn: false, runBase: 0,
  unlooked: 0, look: { going: false, looked: 0, all: 0 }, model: { who: "your Claude", here: false, provider: "claude", model: "sonnet" }, current: null, found: { jobs: 0, tech: 0 },
  receipt: { passesOpen: false, takenIn: null, questions: 0, oneSource: 0 }, kinds: [{ id: "site", in: 0, read: 0, notRead: 0, held: 0, close: 0 }], goes: [], closeVersions: [], failed: [],
});
const PLAN = { print: "a".repeat(64), about: { name: "", offers: "", reach: "" }, skills: [], pieces: [], out: { private: 0, described: 0, unmarked: 0, changed: 0, held: 0, unnamedClient: 0, unconfirmed: 0 }, waiting: [], changes: null, copies: [] };
const TALK = { asks: "level", question: "How good are you at Brazing?", items: [{ kind: "skill", name: "Brazing", ids: [1], suggested: [], passages: [] }], skip: 0, talks: 1, left: 1 };

/** Opens a page. While the switch runs every route that reads the twin is refused, as the server does it. */
async function open(hash: string, mode: Mode, more: (mode: () => Mode, print: () => string) => Routes = () => ({})) {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  sessionStorage.setItem("sosia-key", "k-1");
  history.replaceState(null, "", `/${hash}`);
  const now = { mode, running: false, print: "a".repeat(64) };
  const routes: Routes = {
    "/api/facts": { body: { items: [], next: null } },
    "/api/waiting": { body: { items: [], next: null } },
    "/api/sides": { body: SIDES },
    "/api/neighbours": { body: { names: false, neighbours: [] } },
    "/api/intake": { body: { folders: [], refuse: [] } },
    "/api/added": { body: { items: [] } },
    "/api/papers/held": { body: { look: { going: false, looked: 0, all: 0 }, held: 0, items: [], next: null } },
    "/api/reading": { status: 404, body: { error: { code: "not_found", message: "Nothing is here." } } },
    "/api/speech/setup": { body: { ready: true, platform: "linux", arch: "x64", toolsDir: "/made-up", items: [], totalBytes: 0, manualSteps: [], notTried: null, running: false, stage: null, error: null } },
    "/api/chats": { body: { items: [] } },
    "/api/themes": { body: [] },
    "/api/spans": { body: { rows: [], undrawn: 0, held: 0, trays: { undated: [], untied: [], projectsFromRepositories: [] } } },
    "/api/auto": { status: 404, body: { error: { code: "not_found", message: "Nothing is here." } } },
    "/api/career-cards": { body: { cards: [], more: false } },
    "/api/upgrade/back": { body: { goneBack: null, report: null } },
    ...more(() => now.mode, () => now.print),
  };
  const shut = Object.fromEntries(Object.entries(routes).map(([path, reply]) => [path, async (url: URL, init: RequestInit) => (now.running ? BUSY : typeof reply === "function" ? reply(url, init) : reply)]));
  const server = fakeServer({ ...shut, "/api/status": () => ({ body: now.running ? SWITCHING : at(now.mode) }) });
  render(<App />);
  await later(3100);
  const run = async (end: Mode) => {
    now.running = true;
    await later(3100);
    now.running = false;
    if (end !== now.mode) now.print = now.print.replace(/^./, (c) => (c === "a" ? "b" : "a"));
    now.mode = end;
    await later(1100);
    await later(3100);
  };
  return { ...server, run };
}

interface Field {
  hash: string;
  routes?: Parameters<typeof open>[2];
  /** What the owner presses to come to the field. */
  press?: string[];
  label: string | RegExp;
  value: string;
  /** The button that writes into the twin: off on a copy, with the sentence. Left out where a copy takes it too. */
  writes?: string | RegExp;
  /** The sentence, where the form has one of its own. */
  says?: string;
  /** The field is there only when the twin is theirs. */
  onlyOwn?: true;
}

const OPENED = { fact: { id: 1, link: "sosia:fact/1", kind: "skill", name: "Press tools", from: null, to: null, state: "yes", takenIn: false }, groups: [], numbered: [], held: 0 };
const places = Array.from({ length: 12 }, (_, i) => ({ id: 10 + i, link: `sosia:fact/${10 + i}`, kind: "employer", name: `Made-up Press ${i + 1}`, from: "2012", to: "2018", titles: ["Printer"] }));
const press = { id: 1, link: "sosia:fact/1", kind: "skill", name: "Press tools" };
const opens = { "/api/opened/1": { body: OPENED }, "/api/say-where": { body: { fact: press, places } } };
const SUGGESTION = { id: 5, type: "suggestion", link: "sosia:suggestion/5", kind: "skill", label: "Wheel truing", date: "2026-11-01", from: "sosia:evidence/7", held: null, passage: "Trued a wheel.", place: null, change: { do: "fact", kind: "skill", name: "Wheel truing" }, against: [] };
const CARD = { card: 1, to: "To a made-up friend", about: "a made-up moment", plain: "A plain draft.", first: "Version one.", second: "Version two.", fits: { first: [], second: [] }, later: false, typing: null };
const asked: Field["routes"] = (mode) => ({ "/api/career-cards/questions": () => ({ body: { total: 1, questions: [{ ...question, print: mode() }], said: [] } }) });
const FIELDS: Record<string, Field> = {
  "a year under Something else on Home": { hash: "", routes: asked, press: ["Something else"], label: /Other dates|dates/i, value: "2013", writes: "Save", onlyOwn: true },
  "the place looked for under Say where": { hash: "#/timeline?open=sosia%3Afact%2F1", routes: () => opens, press: ["Say where"], label: /^Filter jobs/, value: "Press 7", onlyOwn: true },
  "the other name looked for under These two are one": {
    hash: "#/timeline?open=sosia%3Afact%2F1",
    routes: () => ({ ...opens, "/api/join/others": { body: { fact: press, others: Array.from({ length: 12 }, (_, i) => ({ id: 30 + i, link: `sosia:fact/${30 + i}`, kind: "skill", name: `Made-up tool ${i + 1}`, from: "2014", to: "2016", ties: 1, sources: 1 })) } } }),
    press: ["These two are one"], label: "Find the other skill", value: "tool 7", onlyOwn: true,
  },
  "the name of a certificate that is typed in": { hash: "#/record?view=certificates", press: ["Type one in"], label: /^Name/, value: "Kiln safety", writes: "Save", says: CARD_WORDS.mirrorPageNotice },
  "the place looked for under Say where, in the Record": {
    hash: "#/record?view=technologies",
    routes: () => ({ ...opens, "/api/facts": { body: { items: [fact(1, "Press tools", { proof: 0, proofMeans: "only mentioned", fresh: { score: null, last: null, says: "" } })], next: null } } }),
    press: ["Press tools", "Say where"], label: /^Filter jobs/, value: "Press 7", onlyOwn: true,
  },
  "since when, on the page of a skill": {
    hash: "#/record?view=technologies",
    routes: () => ({ ...opens, "/api/facts": { body: { items: [fact(1, "Press tools", { proof: 0, proofMeans: "only mentioned", fresh: { score: null, last: null, says: "" } })], next: null } }, "/api/open": { body: { link: press.link, held: null, fact: { node: { id: 1, kind: "skill", name: press.name, attributes: {} } } } } }),
    press: ["Press tools", "Work or outside work"], label: "Since when", value: "since 2009", writes: "Save since when", says: SWITCHED_OFF, onlyOwn: true,
  },
  "a suggestion that is being changed": { hash: "#/waiting", routes: (mode) => ({ "/api/waiting": () => ({ body: { items: mode() === "own" ? [SUGGESTION] : [], next: null } }) }), press: ["Change it first"], label: "In a line", value: "Trued thirty wheels.", writes: "Yes, as changed", onlyOwn: true },
  "the address of a website": { hash: "#/add", routes: (mode) => ({ "/api/reading": () => ({ body: reading(mode()) }) }), press: ["Find its pages"], label: "The address of your website", value: "https://marlo.example", writes: "Find its pages", onlyOwn: true },
  "the owner's own words in How you sound": { hash: "#/voice", routes: () => ({ "/api/voice/round": { body: { round: 1, ended: false, hand: [CARD], answered: [], undo: false, waiting: 1 } } }), press: ["Fix it"], label: "How would you say it?", value: "Hello from me." },
  "the folder of the backups": { hash: "#/settings#own-records", routes: () => ({ "/api/own": { status: 404, body: {} }, "/api/backup/automatic": { body: { destination: "/made-up", lastSuccess: null, lastFile: null, error: null, warning: null } } }), label: "Backup folder", value: "/made-up/other" },
  "the first side": { hash: "#/sides", label: "Name", value: "Pottery" },
  "the text pasted in Add": { hash: "#/add", press: ["Paste text"], label: "The text", value: "Glazed three bowls.", writes: "Add it" },
  "the address of a page in Add": { hash: "#/add", press: ["Add a web page"], label: /^Web address/, value: "https://marlo.example", writes: "Fetch page" },
  "a folder in Add": { hash: "#/add", label: "A folder's whole path", value: "/made-up/notes" },
  "a folder of notes in Add": { hash: "#/add", label: "A notes folder's whole path", value: "/made-up/memory" },
  "the name of a program in Connections": { hash: "#/neighbours", label: "A program's name", value: "Made-up Diary" },
  "what the public copy says": { hash: "#/public", routes: (_mode, print) => ({ "/api/public": () => ({ body: { ...PLAN, print: print() } }) }), label: "What you offer", value: "Made-up bowls." },
  "an answer to the review in Talk": { hash: "#/talk", routes: (mode) => ({ "/api/review": () => ({ body: mode() === "own" ? { talk: TALK } : { talk: null, mirror: true } }) }), label: "In your own words", value: "Quite good.", writes: "Read it back", onlyOwn: true },
};

async function typed(field: Field): Promise<HTMLInputElement> {
  for (const name of field.press ?? []) fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${name}`) }));
  const input = await screen.findByLabelText<HTMLInputElement>(field.label);
  input.focus();
  fireEvent.change(input, { target: { value: field.value } });
  return input;
}
const stands = (field: Field, input: HTMLInputElement) => {
  expect(input.isConnected).toBe(true);
  expect(input.value).toBe(field.value);
  expect(document.activeElement).toBe(input);
};
const off = (field: Field, input: HTMLInputElement, copy: boolean) => {
  if (!field.writes) return;
  const button = [...input.closest("form")!.querySelectorAll("button")].find((b) => (typeof field.writes === "string" ? b.textContent === field.writes : field.writes!.test(b.textContent ?? "")))!;
  expect(button.disabled).toBe(copy);
  expect((field.says ? input.closest("section")! : input.closest("form")!).textContent!.includes(field.says ?? SWITCHED_OFF)).toBe(copy);
};

describe("the records change hands while something is typed (rt-87)", () => {
  for (const [name, field] of Object.entries(FIELDS)) {
    it(`${name} stays when the twin becomes the owner's and goes back`, async () => {
      const start: Mode = field.onlyOwn ? "own" : "mirror";
      const { run } = await open(field.hash, start, field.routes);
      const input = await typed(field);
      off(field, input, start === "mirror");
      const other: Mode = start === "own" ? "mirror" : "own";
      await run(other);
      stands(field, input);
      off(field, input, other === "mirror");
      await run(start);
      stands(field, input);
      off(field, input, start === "mirror");
    });

    it(`${name} stays, and nothing is read anew, after a try that was refused`, async () => {
      const start: Mode = field.onlyOwn ? "own" : "mirror";
      const { run, calls } = await open(field.hash, start, field.routes);
      const input = await typed(field);
      const asked = () => calls.map((c) => c.url.pathname).filter((path) => path !== "/api/status" && path !== "/api/voice/typing"); // What is typed there is kept by the server.
      const before = asked();
      await run(start);
      stands(field, input);
      off(field, input, start === "mirror");
      expect(asked()).toEqual(before);
    });
  }
});

describe("a page that could not be read while the records changed hands", () => {
  it("comes by itself once they have, with its name", async () => {
    let broken = true;
    const { run } = await open("#/record?view=technologies&open=sosia%3Afact%2F1", "own", () => ({ "/api/opened/1": () => (broken ? { status: 500, body: { error: { code: "internal", message: "x" } } } : { body: OPENED }) }));
    expect((await screen.findAllByRole("alert")).some((one) => one.textContent!.includes("Sosia could not read this just now."))).toBe(true);
    broken = false;
    await run("mirror");
    expect(await screen.findByRole("heading", { level: 2, name: "Press tools" })).toBeTruthy();
  });
});

describe("what is chosen in Say where", () => {
  it("stays where the number still has the same name, and is let go where it is another thing now", async () => {
    let second = places[6]!.name;
    const { run } = await open("#/timeline?open=sosia%3Afact%2F1", "own", () => ({ "/api/opened/1": { body: OPENED }, "/api/say-where": () => ({ body: { fact: press, places: places.map((one, i) => (i === 6 ? { ...one, name: second } : one)) } }) }));
    await typed(FIELDS["the place looked for under Say where"]!);
    const pick = () => screen.getByRole<HTMLInputElement>("radio");
    fireEvent.click(pick());
    await run("mirror");
    expect(pick().checked).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    second = "Press 7 of somebody else";
    await run("own");
    expect(pick().checked).toBe(false);
    expect(screen.getByLabelText<HTMLInputElement>(/^Filter jobs/).value).toBe("Press 7");
  });
});

describe("a page that was opened while the switch ran", () => {
  it.each(["own", "mirror"] as const)("reads the twin when the run is over, also when it ends as %s again", async (mode) => {
    const { run } = await open("#/sides", mode, () => ({ "/api/public": { body: PLAN } }));
    const first = run(mode);
    await act(async () => void (location.hash = "#/public"));
    await first;
    await waitFor(() => expect(screen.getByLabelText("What you offer")).toBeTruthy());
  });
});
