// "These two are one" on an opened page (rt-85, PANT-4881). Everybody and everything is made up.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { FormsKeep } from "../parts/piece-forms.ts";
import { PieceForms } from "../parts/PieceForms.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const fact = { id: 1, link: "sosia:fact/1", kind: "skill", name: "Press tools" };
const other = (id: number, name: string) => ({ id, link: `sosia:fact/${id}`, kind: "skill", name, from: "2014", to: "2016", ties: 1, sources: 1 });
const side = (id: number, name: string, tied: string, yes: boolean) => ({ link: `sosia:fact/${id}`, kind: "skill", name, employer: null, from: "2014", to: "2016", tied: [{ link: "sosia:fact/9", kind: "project", name: tied, from: "2014", to: "2016" }], sources: 1, yes });
const look = { keep: side(1, "Press tools", "Larkspur Maps", true), drop: side(2, "PressTools", "Map tile service", false), doubled: 0, refused: null };

function shown(routes: Record<string, Reply | ((url: URL, init: RequestInit) => Reply | Promise<Reply>)> = {}, more: Partial<Parameters<typeof PieceForms>[0]> = {}) {
  const server = fakeServer({
    "/api/join/others": { body: { fact, others: [other(3, "Fennelscript"), other(4, "Orderbase"), other(2, "PressTools")] } },
    "/api/join": (_url, init) => (init.method === "POST" ? { body: { join: 7, keep: `sosia:fact/${JSON.parse(String(init.body)).keep}` } } : { body: look }),
    "/api/join/undo": { body: { drop: "sosia:fact/2" } },
    ...routes,
  });
  const onChanged = vi.fn(), onReplaced = vi.fn(), keep = new FormsKeep();
  render(<PieceForms fact={fact} offered empty={null} tied={false} readOnly={false} level={3} keep={keep} onChanged={onChanged} onReplaced={onReplaced} {...more} />);
  return { ...server, onChanged, onReplaced, keep };
}
const compare = async () => {
  await userEvent.click(screen.getByRole("button", { name: "These two are one" }));
  await userEvent.click(await screen.findByRole("button", { name: "PressTools: Compare with Press tools" }));
};

it("finds the other name: one written almost the same comes first, and nothing is chosen", async () => {
  shown();
  await userEvent.click(screen.getByRole("button", { name: "These two are one" }));
  expect((await screen.findAllByRole("listitem")).map((li) => li.querySelector("b")!.textContent)).toEqual(["PressTools", "Fennelscript", "Orderbase"]);
  expect(screen.getAllByRole("listitem")[0]!.textContent).toContain("Skill · 1 tie · 1 source · 2014 to 2016");
  await userEvent.type(screen.getByRole("searchbox", { name: "Find the other skill" }), "order");
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
});

it("has no Join before both lists are on the screen, and none to press before a name is picked", async () => {
  let come: (reply: Reply) => void = () => {};
  const { calls } = shown({ "/api/join": () => new Promise<Reply>((done) => (come = done)) });
  await compare();
  await screen.findByRole("heading", { name: "These two are one: check both before joining" });
  expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  expect(screen.queryByRole("radio")).toBeNull();
  come({ body: look });
  const join = await screen.findByRole<HTMLButtonElement>("button", { name: "Join" });
  expect(join.disabled).toBe(true);
  expect(document.querySelector(":checked")).toBeNull();
  expect(within(screen.getByRole("article", { name: "Press tools" })).getByText("Larkspur Maps (2014 to 2016)")).toBeTruthy();
  expect(within(screen.getByRole("article", { name: "PressTools" })).getByText("not yet")).toBeTruthy();
  expect(calls.every((c) => c.init.method !== "POST")).toBe(true);
});

it("joins into the picked name, and Undo makes two pages again", async () => {
  const { calls, onChanged, onReplaced } = shown();
  await compare();
  await userEvent.click(await screen.findByRole("radio", { name: "Press tools" }));
  await userEvent.click(screen.getByRole("button", { name: "Join" }));
  expect(document.activeElement).toBe(await screen.findByRole("heading", { name: "Joined PressTools into Press tools." }));
  expect(onReplaced).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(document.activeElement).toBe(await screen.findByRole("heading", { name: "Undone. Press tools and PressTools are two pages again." }));
  expect(calls.filter((c) => c.init.method === "POST").map((c) => JSON.parse(String(c.init.body)))).toEqual([{ keep: 1, drop: 2 }, { join: 7 }]);
  expect(onChanged).toHaveBeenCalledTimes(2);
});

it("does not say that both employers stand when two projects of two employers are joined", async () => {
  shown({ "/api/join": (_url, init) => (init.method === "POST" ? { body: { join: 7, keep: "sosia:fact/1" } } : { body: { ...look, keep: { ...look.keep, employer: "Larkspur Maps" }, drop: { ...look.drop, employer: "Harrow & Finch" } } }) });
  await compare();
  await userEvent.click(await screen.findByRole("radio", { name: "Press tools" }));
  await userEvent.click(screen.getByRole("button", { name: "Join" }));
  expect(await screen.findByText("The sources of both now stand under Press tools. It stays at Larkspur Maps. PressTools has no page of its own until you undo this.")).toBeTruthy();
});

it("leads to the piece that stays when the other name is picked, with the receipt on its page", async () => {
  const { onReplaced, onChanged, keep } = shown();
  await compare();
  await userEvent.click(await screen.findByRole("radio", { name: "PressTools" }));
  await userEvent.click(screen.getByRole("button", { name: "Join" }));
  await vi.waitFor(() => expect(onReplaced).toHaveBeenCalledWith("sosia:fact/1", "sosia:fact/2"));
  expect(onChanged).not.toHaveBeenCalled();
  expect(keep.of("sosia:fact/2").receipt).toMatchObject({ kind: "joined", join: 7, keep: { name: "PressTools" }, drop: { name: "Press tools" } });
});

it("says why two cannot be joined, with nothing to press for it", async () => {
  shown({ "/api/join": { body: { ...look, refused: "Two roles at different employers cannot be joined." } } });
  await compare();
  expect((await screen.findByRole("alert")).textContent).toBe("Not joined. Two roles at different employers cannot be joined.");
  expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  expect(screen.getByRole("button", { name: "Choose another" })).toBeTruthy();
});

it("keeps the picked name when the join was refused, and says that nothing changed", async () => {
  shown({ "/api/join": (_url, init) => (init.method === "POST" ? { status: 409, body: { error: { code: "decided", message: "A withdrawn fact cannot be joined." } } } : { body: look }) });
  await compare();
  await userEvent.click(await screen.findByRole("radio", { name: "Press tools" }));
  await userEvent.click(screen.getByRole("button", { name: "Join" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Not joined. A withdrawn fact cannot be joined. Your twin did not change.");
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "Press tools" }).checked).toBe(true);
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});

it("a refused undo leaves the joined receipt and says why", async () => {
  shown({ "/api/join/undo": { status: 409, body: { error: { code: "decided", message: "A later yes changed a tie that moved; take that one back first." } } } });
  await compare();
  await userEvent.click(await screen.findByRole("radio", { name: "Press tools" }));
  await userEvent.click(screen.getByRole("button", { name: "Join" }));
  await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Undo refused. A later yes changed a tie that moved; take that one back first. Your twin did not change.");
  expect(screen.getByRole("heading", { name: "Joined PressTools into Press tools." })).toBeTruthy();
});

it("drawn in another place it keeps the search, then both lists and the name that stays; Join comes only with both lists", async () => {
  let come: (reply: Reply) => void = () => {}, joined: (reply: Reply) => void = () => {};
  const { calls } = fakeServer({
    "/api/join/others": { body: { fact, others: [other(3, "Fennelscript"), other(2, "PressTools")] } },
    "/api/join": (_url, init) => new Promise<Reply>((done) => (init.method === "POST" ? (joined = done) : (come = done))),
  });
  const keep = new FormsKeep(), page = (place: string) => <PieceForms key={place} fact={fact} offered empty={null} tied={false} readOnly={false} level={3} keep={keep} />;
  const { rerender } = render(page("a"));
  await userEvent.click(screen.getByRole("button", { name: "These two are one" }));
  await userEvent.type(await screen.findByRole("searchbox"), "press");
  rerender(page("b"));
  expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("press");
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  await userEvent.click(screen.getByRole("button", { name: "PressTools: Compare with Press tools" }));
  rerender(page("c"));
  expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  expect(screen.queryByRole("radio")).toBeNull();
  await act(async () => come({ body: look }));
  await userEvent.click(screen.getByRole("radio", { name: "Press tools" }));
  rerender(page("d"));
  expect(screen.getAllByRole("article")).toHaveLength(2);
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "Press tools" }).checked).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: "Join" }));
  rerender(page("e"));
  await act(async () => joined({ body: { join: 7, keep: "sosia:fact/1" } }));
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Joined PressTools into Press tools." }));
  expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  expect(calls.filter((c) => c.init.method === "POST")).toHaveLength(1);
});
