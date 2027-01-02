// The public copy (story ap-30), in the window. Every piece and person is made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readRoute } from "../route.ts";
import { Public } from "../screens/Public.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const body = (init: RequestInit) => JSON.parse(String(init.body ?? "null")) as Record<string, unknown>;

const PRINT = "a".repeat(64);
const PLAN = {
  print: PRINT,
  about: { name: "Made-up Maker", offers: "", reach: "" },
  skills: [{ name: "Lug brazing", link: "sosia:fact/1", kind: "skill", answer: "proven", level: "advanced", proof: "documented", proofMeans: "shown in public pieces", confirmed: true, pieces: ["sosia:evidence/2"] }],
  pieces: [
    { link: "sosia:evidence/2", kind: "evidence", title: "Made-up frame notes", words: "Brazed a frame with Zara Quill.", date: null, from: "In the owner's words", where: null, skills: ["Lug brazing"], people: ["Zara Quill"] },
  ],
  out: { private: 3, described: 1, unmarked: 4, changed: 0, held: 2, unnamedClient: 1, unconfirmed: 1 },
  waiting: [{ link: "sosia:fact/9", title: "skill: Kiln firing", words: null, from: "A fact" }],
  changes: null,
  copies: [],
};

describe("the public copy", () => {
  it("lives at #/public", () => {
    expect(readRoute("#/public")).toEqual({ screen: "public" });
  });

  it("shows what would go, points out other people's names, and writes only on yes to that print", async () => {
    const written = { ...PLAN, changes: { added: [], removed: [], changed: [], skillsAdded: [], skillsRemoved: [], about: false }, copies: [{ file: "/made-up/public.db", madeAt: "2026-12-01T10:00:00Z", state: "current", goes: 0, new: 0, missing: false }] };
    const { calls } = fakeServer({
      "/api/public": (_url, init): Reply => ({ body: init.method === "POST" ? { written: true, plan: written } : PLAN }),
    });
    render(<Public onSessionEnded={() => {}} />);
    const pieces = await screen.findByRole("region", { name: /Pieces that would go/ });
    expect(within(pieces).getByText("Brazed a frame with Zara Quill.")).toBeTruthy();
    expect(within(pieces).getByText("Names somebody else: Zara Quill")).toBeTruthy();
    expect(screen.getByText("4 pieces you have not marked public")).toBeTruthy();
    // What waits for a yes is named, with the way to it (PANT-4349).
    const out = screen.getByRole("region", { name: "What stays out" });
    expect(within(out).getByText("1 skill or fact you have not said yes to")).toBeTruthy();
    expect(within(out).getByRole("link", { name: "skill: Kiln firing" }).getAttribute("href")).toBe("#/record?open=sosia%3Afact%2F9");
    expect(calls.some((c) => c.init.method === "POST")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Yes, write the copy" }));
    expect(body(calls.find((c) => c.init.method === "POST")!.init)).toEqual({ print: PRINT });
    expect(await screen.findByText("Up to date")).toBeTruthy();
  });

  it("shows the difference from the last copy and which copies must be replaced", async () => {
    fakeServer({
      "/api/public": {
        body: {
          ...PLAN,
          changes: { added: [], removed: [
            { link: "sosia:evidence/7", title: "profile", words: "Fires a made-up kiln", from: "LinkedIn" },
            { link: "sosia:evidence/8", title: "profile", words: "Glazes made-up tiles", from: "LinkedIn" },
          ], changed: [], skillsAdded: [], skillsRemoved: ["Kiln firing"], about: false },
          copies: [{ file: "/made-up/site/public.db", madeAt: "2026-12-01T10:00:00Z", state: "replace", goes: 2, new: 0, missing: false }],
        },
      },
    });
    render(<Public onSessionEnded={() => {}} />);
    const changes = await screen.findByRole("region", { name: "What changed since your last copy" });
    // Two pieces with one title are told apart by what they say (PANT-4347).
    expect(within(changes).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["profile Fires a made-up kiln LinkedIn", "profile Glazes made-up tiles LinkedIn", "Kiln firing"]);
    expect(within(changes).getByText("Kiln firing")).toBeTruthy();
    expect(screen.getByText("Must be replaced")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/1 copy holds what may no longer go/);
    expect(screen.getByRole("button", { name: "Yes, write a new copy" })).toBeTruthy();
  });

  it("shows the plan again when it changed under the owner, and writes nothing", async () => {
    let gets = 0;
    fakeServer({
      "/api/public": (_url, init): Reply => {
        if (init.method === "POST") return { status: 409, body: { error: { code: "not_seen", message: "Look again." } } };
        gets++;
        return { body: gets === 1 ? PLAN : { ...PLAN, print: "b".repeat(64), pieces: [] } };
      },
    });
    render(<Public onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Yes, write the copy" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/nothing was written/);
    expect(await screen.findByText("No piece would go.")).toBeTruthy();
  });

  it("says one sentence and offers no button when nothing would go", async () => {
    const nothing = { ...PLAN, about: { name: "", offers: "", reach: "" }, pieces: [], skills: [], out: { private: 0, described: 0, unmarked: 4, changed: 0, held: 0, unnamedClient: 0, unconfirmed: 0 } };
    fakeServer({ "/api/public": { body: nothing } });
    const { unmount } = render(<Public onSessionEnded={() => {}} />);
    expect(await screen.findByText(/^Nothing would go yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Yes, write/ })).toBeNull();
    expect(screen.queryByRole("region", { name: "What stays out" })).toBeNull();
    expect(screen.queryByText(/No piece would go|No skill would go/)).toBeNull();
    // What a yes would bring in is still named.
    expect(screen.getByRole("link", { name: "skill: Kiln firing" })).toBeTruthy();
    unmount();

    // A copy that is out there and must be replaced can still be replaced by an empty one.
    fakeServer({ "/api/public": { body: { ...nothing, copies: [{ file: "/made-up/public.db", madeAt: "2026-12-01T10:00:00Z", state: "replace", goes: 1, new: 0, missing: false }] } } });
    render(<Public onSessionEnded={() => {}} />);
    expect(await screen.findByRole("button", { name: "Yes, write a new copy" })).toBeTruthy();
  });

  it("names only what really stays out, never a zero", async () => {
    fakeServer({ "/api/public": { body: PLAN } });
    render(<Public onSessionEnded={() => {}} />);
    const out = await screen.findByRole("region", { name: "What stays out" });
    expect(within(out).getByText("3 private pieces")).toBeTruthy();
    expect(out.textContent).not.toMatch(/\b0 /);
  });

  it("saves what the owner offers and how to reach them", async () => {
    const { calls } = fakeServer({
      "/api/public": { body: PLAN },
      "/api/public/about": (_url, init): Reply => ({ body: { ...PLAN, print: "c".repeat(64), about: body(init) } }),
    });
    render(<Public onSessionEnded={() => {}} />);
    await userEvent.type(await screen.findByLabelText("How to reach you"), "maker@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(body(calls.find((c) => c.init.method === "PUT")!.init)).toEqual({ name: "Made-up Maker", offers: "", reach: "maker@example.test" });
  });
});
