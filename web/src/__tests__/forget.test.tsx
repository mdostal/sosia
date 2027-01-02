// Forget by link (story so-16), in the window. Every source and fact is made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SourcePanel } from "../parts/SourcePanel.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const OPENED_DOC = {
  link: "sosia:document/3#line=2",
  name: "made-up-kiln-notes.md",
  lineCount: 2,
  lines: [
    { link: "sosia:document/3#line=1", line: 1, here: false, text: "Kiln notes" },
    { link: "sosia:document/3#line=2", line: 2, here: true, text: "Fired the made-up kiln twice." },
  ],
};
const GOES = {
  link: "sosia:document/3",
  kind: "document",
  name: "made-up-kiln-notes.md",
  stillIn: null,
  evidence: 2,
  facts: { gone: ["Kiln firing"], weaker: ["Glazing"] },
  suggestions: 1,
  files: 1,
  chats: 1,
  writing: 0,
  snapshots: 1,
  backups: 0,
  outOfReach: "Backups written outside this folder are not changed.",
};

describe("forget this source", () => {
  it("first says what goes with it, and forgets only after the owner says so", async () => {
    const { calls } = fakeServer({
      "/api/open": { body: OPENED_DOC },
      "/api/forget": (_url, init): Reply => ({ body: init.method === "POST" ? { forgotten: true, goes: GOES } : GOES }),
    });
    render(<SourcePanel link="sosia:document/3#line=2" onClose={() => {}} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Forget this source" }));
    const part = await screen.findByRole("region", { name: "Forget this source" });
    expect(calls.filter((c) => c.url.pathname === "/api/forget").map((c) => c.init.method ?? "GET")).toEqual(["GET"]);
    expect(calls.find((c) => c.url.pathname === "/api/forget")!.url.searchParams.get("link")).toBe("sosia:document/3");
    expect(within(part).getByText(/Kiln firing/)).toBeTruthy();
    expect(within(part).getByText(/Glazing/)).toBeTruthy();
    expect(within(part).getByText(/1 chat/)).toBeTruthy();
    expect(within(part).getByText(/Backups written outside this folder/)).toBeTruthy();
    await userEvent.click(within(part).getByRole("button", { name: "Forget it" }));
    const post = calls.find((c) => c.url.pathname === "/api/forget" && c.init.method === "POST")!;
    expect(JSON.parse(String(post.init.body))).toEqual({ link: "sosia:document/3" });
    expect(await screen.findByText(/is forgotten/)).toBeTruthy();
  });

  it("names a damaged copy, forgets everywhere else only when told to, and says that the copy is still there", async () => {
    const file = "twin.db.after-switch-2026-12-01T10-00-00Z";
    const { calls } = fakeServer({
      "/api/open": { body: OPENED_DOC },
      "/api/forget": (_url, init): Reply => {
        if (init.method !== "POST") return { body: GOES };
        return JSON.parse(String(init.body)).leave ? { body: { forgotten: true, goes: { ...GOES, copiesLeft: [file] } } } : { status: 409, body: { error: { code: "damaged_copy", message: "no" }, files: [file] } };
      },
    });
    render(<SourcePanel link="sosia:document/3#line=2" onClose={() => {}} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Forget this source" }));
    await userEvent.click(await screen.findByRole("button", { name: "Forget it" }));
    const said = await screen.findByRole("alert");
    expect(document.activeElement).toBe(said);
    expect(said.textContent).toContain("Nothing was forgotten yet.");
    expect(said.textContent).toContain(file);
    await userEvent.click(within(said).getByRole("button", { name: "Forget it everywhere else, leave that copy" }));
    expect((await screen.findByText(/is forgotten here/)).textContent).toContain(`Not forgotten in ${file}`);
    expect(calls.filter((c) => c.init.method === "POST").map((c) => JSON.parse(String(c.init.body)))).toEqual([{ link: "sosia:document/3" }, { link: "sosia:document/3", leave: [file] }]);
  });

  it("names a public copy elsewhere before the yes", async () => {
    const copy = { file: "/made-up/site/public.db", madeAt: "2026-12-01T10:00:00Z", state: "replace", goes: 2, new: 0, missing: false };
    fakeServer({ "/api/open": { body: OPENED_DOC }, "/api/forget": { body: { ...GOES, publicCopies: [copy] } } });
    render(<SourcePanel link="sosia:document/3#line=2" onClose={() => {}} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Forget this source" }));
    const part = await screen.findByRole("region", { name: "Forget this source" });
    expect(part.textContent).toContain("A public copy you made holds it: /made-up/site/public.db. Sosia cannot change that file");
    expect(within(part).getByRole("button", { name: "Forget it" })).toBeTruthy();
  });

  it("keeps the source and the retry button when forgetting fails", async () => {
    const refresh = vi.fn();
    fakeServer({
      "/api/open": { body: OPENED_DOC },
      "/api/forget": (_url, init): Reply => init.method === "POST"
        ? { status: 500, body: { error: { code: "failed", message: "Could not forget." } } }
        : { body: GOES },
    });
    render(<SourcePanel link={OPENED_DOC.link} onForgotten={refresh} onClose={() => {}} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Forget this source" }));
    await userEvent.click(await screen.findByRole("button", { name: "Forget it" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/Fired the made-up kiln/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Forget it" }).hasAttribute("disabled")).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("keeps everything when the owner changes their mind", async () => {
    const { calls } = fakeServer({ "/api/open": { body: OPENED_DOC }, "/api/forget": { body: GOES } });
    render(<SourcePanel link="sosia:document/3#line=2" onClose={() => {}} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Forget this source" }));
    const part = await screen.findByRole("region", { name: "Forget this source" });
    await userEvent.click(within(part).getByRole("button", { name: "Keep it" }));
    expect(calls.some((c) => c.init.method === "POST")).toBe(false);
    expect(screen.queryByRole("region", { name: "Forget this source" })).toBeNull();
  });

  it("in a mirror, says the piece is hidden here and still in GigRadar", async () => {
    fakeServer({
      "/api/open": { body: { link: "sosia:recording/5", title: "Made-up call", turns: [] } },
      "/api/forget": { body: { ...GOES, link: "sosia:recording/5", kind: "recording", name: "Made-up call", stillIn: "GigRadar" } },
    });
    render(<SourcePanel link="sosia:recording/5#turn=1" mirror onClose={() => {}} onSessionEnded={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Forget this source" }));
    const part = await screen.findByRole("region", { name: "Forget this source" });
    expect(within(part).getByText(/still in GigRadar/)).toBeTruthy();
  });

  it("offers nothing to forget on a fact: a fact is not a source", async () => {
    fakeServer({ "/api/open": { body: { link: "sosia:fact/4", fact: { node: { id: 4, kind: "skill", name: "Made-up skill", summary: null }, evidence: [] } } } });
    render(<SourcePanel link="sosia:fact/4" onClose={() => {}} onSessionEnded={() => {}} />);
    expect(await screen.findByText("Made-up skill")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Forget this source" })).toBeNull();
  });
});
