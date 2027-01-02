// "Say where" on an opened page (rt-85, PANT-4881). Everybody and everything is made up.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { afterSaying, saidWhereWords } from "../parts/card-words.ts";
import { yearsSaid } from "../parts/dates.ts";
import { FormsKeep } from "../parts/piece-forms.ts";
import { PieceForms } from "../parts/PieceForms.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const WHERE = "/api/say-where", UNDO = "/api/say-where/undo";
const fact = { id: 1, link: "sosia:fact/1", kind: "skill", name: "Press tools" };
const larkspur = { id: 2, link: "sosia:fact/2", kind: "employer", name: "Larkspur Maps", from: "2012-09", to: "2018-02", titles: ["Map developer"] };
const places = [
  { id: 3, link: "sosia:fact/3", kind: "employer", name: "Hollowbrook Millwork", from: "2021", to: "going", titles: ["Shop lead"] },
  larkspur,
  { id: 4, link: "sosia:fact/4", kind: "project", name: "Map tile service", from: "2014", to: "2016", at: "Larkspur Maps" },
];
const saved = { suggestion: 9, suggestions: [8, 9], link: "sosia:edge/5", place: larkspur, drawn: true, untiedBefore: true, fresh: true };

function shown(routes: Record<string, Reply | ((url: URL, init: RequestInit) => Reply | Promise<Reply>)> = {}, more: Partial<Parameters<typeof PieceForms>[0]> = {}) {
  const server = fakeServer({ [WHERE]: (_url, init) => (init.method === "POST" ? { body: saved } : { body: { fact, places } }), [UNDO]: { body: {} }, ...routes });
  const onChanged = vi.fn(), onSessionEnded = vi.fn();
  const view = render(<PieceForms fact={fact} offered empty="Not tied to any work." tied={false} readOnly={false} level={3} keep={new FormsKeep()} onChanged={onChanged} onSessionEnded={onSessionEnded} {...more} />);
  return { ...server, onChanged, onSessionEnded, ...view };
}
const open = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Say where" }));
  return screen.findByRole("radio", { name: /^Larkspur Maps/ });
};
const sent = (calls: Array<{ url: URL; init: RequestInit }>) => calls.filter((c) => c.init.method === "POST").map((c) => [c.url.pathname, JSON.parse(String(c.init.body))]);

describe("Say where", () => {
  it("lists jobs, then projects, as they came; nothing is chosen and Save waits for a choice", async () => {
    shown();
    await open();
    expect(screen.getByRole("heading", { level: 3, name: "Where did you use Press tools?" })).toBe(document.activeElement);
    expect(screen.getAllByRole("radio").map((r) => r.closest("label")!.textContent)).toEqual([
      "Hollowbrook MillworkShop lead · 2021 to now",
      "Larkspur MapsMap developer · 2012 to 2018",
      "Map tile serviceProject at Larkspur Maps · 2014 to 2016",
    ]);
    expect(document.querySelector(":checked")).toBeNull();
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
    expect(save.disabled).toBe(true);
    expect(document.getElementById(save.getAttribute("aria-describedby")!)!.textContent).toBe("Choose one to turn on Save.");
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("saves the choice, reads the page again, and the receipt has the focus and Undo", async () => {
    const { calls, onChanged } = shown();
    await userEvent.click(await open());
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const receipt = await screen.findByRole("heading", { name: "Press tools was used at Larkspur Maps, 2012 to 2018. You said so." });
    expect(document.activeElement).toBe(receipt);
    expect(screen.getByText("It now appears over those years on your timeline, and has left “Not tied to any work”.")).toBeTruthy();
    expect(onChanged).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(document.activeElement).toBe(await screen.findByRole("heading", { name: "Removed. Press tools is no longer tied to Larkspur Maps." }));
    expect(screen.getByText("No evidence of that tie is left, and “Not tied to any work” is back.")).toBeTruthy();
    expect(sent(calls)).toEqual([[WHERE, { fact: 1, to: 2 }], [UNDO, { suggestions: [8, 9] }]]);
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it("keeps the choice when it is not saved, says why, and tries again", async () => {
    let times = 0;
    const { onChanged } = shown({
      [WHERE]: (_url, init) => (init.method !== "POST" ? { body: { fact, places } } : ++times === 1 ? { status: 409, body: { error: { code: "busy", message: "Another program is writing to your twin." } } } : { body: saved }),
    });
    await userEvent.click(await open());
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Not saved. Another program is writing to your twin. Your twin did not change.");
    expect(screen.getByRole<HTMLInputElement>("radio", { name: /^Larkspur/ }).checked).toBe(true);
    expect(onChanged).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: /You said so/ })).toBeTruthy();
  });

  it("does not say that nothing changed when no answer came", async () => {
    shown({ [WHERE]: (_url, init) => (init.method === "POST" ? Promise.reject(new TypeError("Failed to fetch")) : { body: { fact, places } }) });
    await userEvent.click(await open());
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).not.toMatch(/did not change|[Nn]othing was changed/);
  });

  it("a refused undo says why and leaves the receipt", async () => {
    shown({ [UNDO]: { status: 409, body: { error: { code: "decided", message: "A later join rests on this tie; undo that join first." } } } });
    await userEvent.click(await open());
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Undo refused. A later join rests on this tie; undo that join first. Your twin did not change.");
    expect(screen.getByRole("heading", { name: /You said so/ })).toBeTruthy();
  });

  it("an undo that did not work says what is so, without a word of a choice, and can be pressed again", async () => {
    let times = 0;
    shown({ [UNDO]: () => (++times === 1 ? { status: 409, body: { error: { code: "busy", message: "Another program is writing to your twin." } } } : times === 2 ? Promise.reject(new TypeError("Failed to fetch")) : { body: {} }) });
    await userEvent.click(await open());
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const undo = await screen.findByRole("button", { name: "Undo" });
    await userEvent.click(undo);
    expect((await screen.findByRole("alert")).textContent).toBe("Not undone. Another program is writing to your twin. Your twin did not change. Try again.");
    await userEvent.click(undo);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Sosia did not answer, so it is not known whether this was undone. Try again."));
    await userEvent.click(undo);
    expect(await screen.findByRole("heading", { name: /^Removed\./ })).toBeTruthy();
  });

  it("filters from ten places on, and a choice that is filtered away is still named", async () => {
    const ten = [...places, ...Array.from({ length: 7 }, (_, i) => ({ id: 20 + i, link: `sosia:fact/${20 + i}`, kind: "employer", name: `Firm ${i}`, from: null, to: null }))];
    shown({ [WHERE]: { body: { fact, places: ten } } });
    await userEvent.click(await open());
    const filter = screen.getByRole("searchbox", { name: "Filter jobs and projects (10 to choose from)" });
    await userEvent.type(filter, "tile{Enter}");
    expect(screen.getAllByRole("radio")).toHaveLength(1);
    expect(screen.getByText("Chosen: Larkspur Maps")).toBeTruthy();
    await userEvent.clear(filter);
    await userEvent.type(filter, "zzz");
    expect(screen.getByText("Nothing matches “zzz”.")).toBeTruthy();
  });

  it("says what to do first when there is no place", async () => {
    shown({ [WHERE]: { body: { fact, places: [] } } });
    await userEvent.click(screen.getByRole("button", { name: "Say where" }));
    expect(await screen.findByText(/There is no job or project to choose here/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("Escape closes the form and no more, and the focus goes back to its button", async () => {
    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    shown();
    await open();
    outer.mockClear();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("radio")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Say where" })));
    expect(outer).not.toHaveBeenCalled();
    document.removeEventListener("keydown", outer);
  });

  it("opens in a copy, and says why nothing can be written there", async () => {
    const { calls } = shown({}, { readOnly: true });
    const radio = (await open()) as HTMLInputElement;
    expect(radio.disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    expect(screen.getByText(/This twin is a copy of what GigRadar holds/)).toBeTruthy();
    expect(sent(calls)).toEqual([]);
  });

  it("keeps the receipt for the page it stands on, until a paper changed", async () => {
    const keep = new FormsKeep();
    keep.leave(fact.link, { kind: "said", said: saved as never });
    fakeServer({});
    render(<PieceForms fact={fact} offered empty={null} tied readOnly={false} level={3} keep={keep} />);
    expect(screen.getByRole("heading", { name: /You said so/ })).toBeTruthy();
    act(() => keep.clear());
    expect(screen.queryByRole("heading", { name: /You said so/ })).toBeNull();
  });
});

describe("the page is drawn in another place", () => {
  /** The same page under another row: everything in it is made anew. */
  function moving(routes: Parameters<typeof fakeServer>[0]) {
    const server = fakeServer(routes), keep = new FormsKeep(), onChanged = vi.fn();
    const page = (place: string) => <PieceForms key={place} fact={fact} offered empty={null} tied={false} readOnly={false} level={3} keep={keep} onChanged={onChanged} />;
    const view = render(page("a"));
    return { ...server, keep, onChanged, move: (to = "b") => view.rerender(page(to)), gone: () => view.rerender(<p>Another page</p>) };
  }
  const later = () => {
    let come: (reply: Reply) => void = () => {};
    const reply = new Promise<Reply>((done) => (come = done));
    return { reply, come: (r: Reply) => act(async () => come(r)) };
  };
  const ten = [...places, ...Array.from({ length: 7 }, (_, i) => ({ id: 20 + i, link: `sosia:fact/${20 + i}`, kind: "employer", name: `Firm ${i}`, from: null, to: null }))];

  it("the open form stays with its choice and its search, asks nothing again, and the focus stays on its control", async () => {
    const { calls, move } = moving({ [WHERE]: { body: { fact, places: ten } } });
    await userEvent.click(await open());
    const typed = screen.getByRole("searchbox");
    await userEvent.type(typed, "larks");
    move();
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("larks");
    expect(screen.getByRole("searchbox")).not.toBe(typed);
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    expect(screen.getByRole<HTMLInputElement>("radio", { name: /^Larkspur/ }).checked).toBe(true);
    expect(calls).toHaveLength(1);
    await userEvent.click(screen.getByRole("radio", { name: /^Larkspur/ }));
    move("c");
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: /^Larkspur/ }));
  });

  it("a list that is still read comes in the new place", async () => {
    const list = later();
    const { move } = moving({ [WHERE]: () => list.reply });
    await userEvent.click(screen.getByRole("button", { name: "Say where" }));
    move();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Where did you use Press tools?" }));
    await list.come({ body: { fact, places } });
    expect(screen.getAllByRole("radio")).toHaveLength(3);
  });

  it("a save that answers after the move gives its receipt and its Undo, once", async () => {
    const save = later();
    const { calls, onChanged, move } = moving({ [WHERE]: (_url, init) => (init.method === "POST" ? save.reply : { body: { fact, places } }), [UNDO]: { body: {} } });
    await userEvent.click(await open());
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    move();
    const again = screen.getByRole("button", { name: "Saving…" });
    expect(document.activeElement).toBe(again);
    await userEvent.click(again);
    await save.come({ body: saved });
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /You said so/ }));
    expect(onChanged).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByRole("heading", { name: /^Removed\./ });
    expect(sent(calls)).toEqual([[WHERE, { fact: 1, to: 2 }], [UNDO, { suggestions: [8, 9] }]]);
  });

  it("a save that answers while another page stands there leaves the focus alone, and the receipt is there on the way back", async () => {
    const save = later();
    const { onChanged, move, gone } = moving({ [WHERE]: (_url, init) => (init.method === "POST" ? save.reply : { body: { fact, places } }) });
    await userEvent.click(await open());
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    gone();
    await act(() => new Promise((done) => setTimeout(done)));
    await save.come({ body: saved });
    expect(onChanged).toHaveBeenCalledTimes(1);
    move();
    expect(screen.getByRole("heading", { name: /You said so/ })).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it("Cancel while it is being saved does not lose the Undo", async () => {
    const save = later();
    moving({ [WHERE]: (_url, init) => (init.method === "POST" ? save.reply : { body: { fact, places } }) });
    await userEvent.click(await open());
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await save.come({ body: saved });
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  });

  it("an answer that comes after a paper was held shows nothing, and the page is still read again", async () => {
    const save = later();
    const { keep, onChanged } = moving({ [WHERE]: (_url, init) => (init.method === "POST" ? save.reply : { body: { fact, places } }) });
    await userEvent.click(await open());
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    act(() => keep.clear());
    await save.come({ body: saved });
    expect(document.body.textContent).not.toContain("Larkspur");
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("a press beside the form is not taken back when the page moves", async () => {
    const { move } = moving({ [WHERE]: { body: { fact, places } } });
    await open();
    (document.activeElement as HTMLElement).blur();
    await act(() => new Promise((done) => setTimeout(done)));
    move();
    expect(document.activeElement).toBe(document.body);
  });
});

describe("the words", () => {
  it("say only what is so", () => {
    expect(yearsSaid({ from: "2012-09", to: null })).toBe("from 2012");
    expect(yearsSaid({ from: null, to: null })).toBeNull();
    expect(saidWhereWords({ kind: "skill", name: "Orderbase" }, { kind: "project", name: "Tide charts" }, null)).toBe("Orderbase was used in Tide charts. You said so.");
    expect(saidWhereWords({ kind: "client", name: "Orrin Ferry" }, { kind: "employer", name: "Larkspur Maps" }, "2012 to 2018")).toBe("Orrin Ferry was a client at Larkspur Maps, 2012 to 2018. You said so.");
    expect(saidWhereWords({ kind: "project", name: "Tide charts" }, { kind: "client", name: "Orrin Ferry" }, null)).toBe("Tide charts was for Orrin Ferry. You said so.");
    expect(afterSaying({ drawn: false, years: true, leftTray: false })).toBeNull();
    expect(afterSaying({ drawn: true, years: false, leftTray: true })).toBe("It has left “Not tied to any work”.");
  });
  it("a certificate has neither form", () => {
    fakeServer({});
    const { container } = render(<PieceForms fact={{ ...fact, kind: "certification" }} offered={false} empty={null} tied={false} readOnly={false} level={3} />);
    expect(within(container).queryAllByRole("button")).toEqual([]);
  });
});
