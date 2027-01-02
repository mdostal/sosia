// Who may see each piece (story so-03), in the window. Every piece and client is made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SourcePanel } from "../parts/SourcePanel.tsx";
import { readRoute } from "../route.ts";
import { WhoMaySee } from "../screens/WhoMaySee.tsx";
import { fakeServer, type Reply, openedFact } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const body = (init: RequestInit) => JSON.parse(String(init.body ?? "null")) as Record<string, unknown>;

const VIEW = {
  sources: [
    { source: "repo", label: "Repositories", seen: "public", from: "first read", count: 3 },
    { source: "owner", label: "Your own words", seen: "private", from: "first read", count: 2 },
  ],
  pieces: [{ link: "sosia:evidence/9", title: "Made-up kiln notes", seen: "described" }],
  again: [],
  clients: [{ link: "sosia:fact/4", name: "Made-up Bakery", named: false }],
};
const OPENED_EVIDENCE = { link: "sosia:evidence/9", evidence: { passage: "Fired the kiln twice.", source_kind: "owner", source: "interview:1" } };

describe("who may see it", () => {
  it("lives at #/seen", () => {
    expect(readRoute("#/seen")).toEqual({ screen: "seen" });
  });

  it("shows every source's level, pieces with their own, and asks before naming a client", async () => {
    const { calls } = fakeServer({
      "/api/seen/sources": { body: VIEW },
      "/api/seen/clients": { body: { link: "sosia:fact/4", seen: "private", from: "first read", again: false, skill: false, client: { named: true } } },
    });
    render(<WhoMaySee onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Whole sources" })).toBeTruthy();
    expect((screen.getByLabelText("Who may see Repositories") as HTMLSelectElement).value).toBe("public");
    expect((screen.getByLabelText("Who may see Your own words") as HTMLSelectElement).value).toBe("private");
    expect((screen.getByLabelText("Who may see Made-up kiln notes") as HTMLSelectElement).value).toBe("described");
    const client = screen.getByRole("button", { name: "May we name them?" });
    expect(client.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(client);
    expect(body(calls.find((c) => c.url.pathname === "/api/seen/clients")!.init)).toEqual({ link: "sosia:fact/4", yes: true });
  });

  it("changes a whole source", async () => {
    const { calls } = fakeServer({
      "/api/seen/sources": (_url, init): Reply => ({ body: init.method === "PUT" ? { ...VIEW, sources: [{ ...VIEW.sources[0], seen: "private", from: "you" }, VIEW.sources[1]] } : VIEW }),
    });
    render(<WhoMaySee onSessionEnded={() => {}} />);
    await userEvent.selectOptions(await screen.findByLabelText("Who may see Repositories"), "private");
    expect(body(calls.find((c) => c.init.method === "PUT")!.init)).toEqual({ source: "repo", seen: "private" });
    expect(await screen.findByText(/3 pieces, your choice/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "As first read" })).toBeTruthy();
  });
});

describe("the source panel", () => {
  it("shows who may see a piece, where it comes from, and keeps the owner's choice", async () => {
    const { calls } = fakeServer({
      "/api/open": { body: OPENED_EVIDENCE },
      "/api/seen": { body: { link: "sosia:evidence/9", seen: "private", from: "first read", again: false, skill: false } },
      "/api/seen/pieces": { body: { link: "sosia:evidence/9", seen: "described", from: "piece", again: false, skill: false } },
    });
    render(<SourcePanel link="sosia:evidence/9" onClose={() => {}} onSessionEnded={() => {}} />);
    const part = await screen.findByRole("region", { name: "Who may see it" });
    expect(within(part).getByText(/New pieces are private/)).toBeTruthy();
    expect((within(part).getByRole("radio", { name: /Private/ }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(within(part).getByRole("radio", { name: /May be described/ }));
    expect(body(calls.find((c) => c.url.pathname === "/api/seen/pieces")!.init)).toEqual({ link: "sosia:evidence/9", seen: "described" });
    expect((await within(part).findByRole("radio", { name: /May be described/ }) as HTMLInputElement).checked).toBe(true);
    expect(within(part).getByText(/You chose this for this piece/)).toBeTruthy();
  });

  it("asks about a client by name", async () => {
    fakeServer({
      "/api/opened/4": { body: openedFact(4, "Made-up Bakery", { kind: "client" }) },
      "/api/seen": { body: { link: "sosia:fact/4", seen: "private", from: "first read", again: false, skill: false, client: { named: false } } },
    });
    render(<SourcePanel link="sosia:fact/4" onClose={() => {}} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Who may see it" }));
    const part = await screen.findByRole("region", { name: "Who may see it" });
    expect(within(part).getByRole("button", { name: "May we name them?" }).getAttribute("aria-pressed")).toBe("false");
    expect(within(part).getByText(/answers call them "a client"/)).toBeTruthy();
  });

  it("a skill defaults to described and lets the owner choose private, described or reset", async () => {
    const { calls } = fakeServer({
      "/api/opened/2": { body: openedFact(2, "Glazing") },
      "/api/open": { body: { link: "sosia:fact/2", withdrawn: false, fact: { node: { id: 2, kind: "skill", name: "Glazing", summary: null }, evidence: [] } } },
      "/api/seen": { body: { link: "sosia:fact/2", seen: "described", from: "skill", again: false, skill: true } },
      "/api/seen/pieces": (_url, init): Reply => {
        const seen = body(init).seen;
        return { body: { link: "sosia:fact/2", seen: seen ?? "described", from: seen === null ? "skill" : "piece", again: false, skill: true } };
      },
    });
    render(<SourcePanel link="sosia:fact/2" onClose={() => {}} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Work or outside work, since when, and who may see it" }));
    const part = await screen.findByRole("region", { name: "Who may see it" });
    expect(within(part).getAllByRole("radio")).toHaveLength(2);
    expect((within(part).getByRole("radio", { name: /May be described/ }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(within(part).getByRole("radio", { name: /Private/ }));
    expect((await within(part).findByRole("radio", { name: /Private/ }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(within(part).getByRole("radio", { name: /May be described/ }));
    expect((await within(part).findByRole("radio", { name: /May be described/ }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(within(part).getByRole("button", { name: "Use the skill default" }));
    expect((await within(part).findByRole("radio", { name: /May be described/ }) as HTMLInputElement).checked).toBe(true);
    expect(within(part).queryByRole("button", { name: "Use the skill default" })).toBeNull();
    expect(calls.filter(c => c.url.pathname === "/api/seen/pieces").map(c => body(c.init))).toEqual([
      { link: "sosia:fact/2", seen: "private" }, { link: "sosia:fact/2", seen: "described" }, { link: "sosia:fact/2", seen: null },
    ]);
  });
});
