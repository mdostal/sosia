// The folders on the Add screen (so-09): named and refused folders, and what
// "Read now" came to. Made-up folders and names only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Folders } from "../parts/Folders.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const IDLE = { running: false, file: null, at: 0, report: null, error: null };
const REPORT = {
  added: [
    { name: "standup.md", as: "recording", link: "sosia:recording/4", id: 4, added: true, held: null, state: null },
    { name: "retro.vtt", as: "recording", link: "sosia:recording/5", id: 5, added: true, held: "owner's voice not named", state: null },
  ],
  unchanged: 3,
  refused: 1,
  links: 0,
  notFromOwner: 2,
  skipped: 0,
  failed: [{ name: "broken.pdf", why: "This PDF could not be read: it may be damaged." }],
  missing: 0,
};

describe("the folders Sosia reads", () => {
  it("names a folder and refuses one, each kept as the whole lists", async () => {
    let lists = { folders: [] as Array<{ path: string; as: string }>, refuse: [] as string[] };
    const { calls } = fakeServer({
      "/api/intake/status": { body: IDLE },
      "/api/intake": (_url, init): Reply => {
        if (init.method === "PUT") lists = JSON.parse(String(init.body));
        return { body: lists };
      },
    });
    render(<Folders onRead={() => {}} ended={() => false} />);
    expect(await screen.findByText("No folders yet.")).toBeTruthy();
    const name = screen.getByRole("form", { name: "Read a folder" });
    await userEvent.type(within(name).getByLabelText("A folder's whole path"), "/made/up/Recordings");
    await userEvent.selectOptions(within(name).getByLabelText("It holds"), "recordings");
    await userEvent.click(within(name).getByRole("button", { name: "Read this folder" }));
    const read = await screen.findByRole("list", { name: "Folders read" });
    expect(read.textContent).toMatch(/\/made\/up\/Recordings.*Recordings/);

    const refuse = screen.getByRole("form", { name: "Refuse a folder" });
    await userEvent.type(within(refuse).getByLabelText("A folder never to open"), "/made/up/Recordings/Clinic Letters");
    await userEvent.click(within(refuse).getByRole("button", { name: "Never read it" }));
    expect((await screen.findByRole("list", { name: "Folders never read" })).textContent).toMatch(/Clinic Letters/);

    const puts = calls.filter((call) => call.init.method === "PUT");
    expect(JSON.parse(String(puts.at(-1)!.init.body))).toEqual({ folders: [{ path: "/made/up/Recordings", as: "recordings" }], refuse: ["/made/up/Recordings/Clinic Letters"] });

    await userEvent.click(screen.getByRole("button", { name: "Allow it" }));
    expect(await screen.findByText("No refused folders.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Stop reading it" }));
    expect(await screen.findByText("No folders yet.")).toBeTruthy();
    expect(lists).toEqual({ folders: [], refuse: [] });
  });

  it("says when a path is not a whole one", async () => {
    fakeServer({
      "/api/intake/status": { body: IDLE },
      "/api/intake": (_url, init): Reply =>
        init.method === "PUT" ? { status: 400, body: { error: { code: "bad_request", message: "Give the folder's whole path, starting at /" } } } : { body: { folders: [], refuse: [] } },
    });
    render(<Folders onRead={() => {}} ended={() => false} />);
    await userEvent.type(await screen.findByLabelText("A folder's whole path"), "Recordings");
    await userEvent.click(screen.getByRole("button", { name: "Read this folder" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/whole path/);
    expect((screen.getByLabelText("A folder's whole path") as HTMLInputElement).value).toBe("Recordings");
  });

  it("reads now and says what came of it, a held recording and a broken file by name", async () => {
    const onRead = vi.fn();
    let started = false;
    const { calls } = fakeServer({
      "/api/intake": { body: { folders: [{ path: "/made/up/Recordings", as: "any" }], refuse: [] } },
      "/api/intake/sync": () => { started = true; return { status: 202, body: { ...IDLE, running: true } }; },
      "/api/intake/status": () => ({ body: { ...IDLE, report: started ? REPORT : null } }),
    });
    render(<Folders onRead={onRead} ended={() => false} />);
    await userEvent.click(await screen.findByRole("button", { name: "Read now" }));
    const what = await screen.findByRole("list", { name: "What was read" });
    expect(screen.getByText("2 new files added.")).toBeTruthy();
    expect(screen.getByText("3 files read before and not changed.")).toBeTruthy();
    expect(screen.getByText("1 refused folder left closed.")).toBeTruthy();
    expect(screen.getByText("2 mails somebody else sent, left out.")).toBeTruthy();
    expect(within(what).getByText("standup.md").closest("li")!.textContent).toMatch(/Searchable/);
    expect(within(what).getByText("retro.vtt").closest("li")!.textContent).not.toMatch(/Searchable/);
    expect(within(what).getByText("broken.pdf").closest("li")!.textContent).toMatch(/Not added.*could not be read/);
    expect(onRead).toHaveBeenCalledOnce();
    expect(calls.find((call) => call.url.pathname === "/api/intake/sync")!.init.method).toBe("POST");
  });

  it("shows what a waiting sound file needs", async () => {
    let started = false;
    fakeServer({
      "/api/intake/status": () => ({ body: { ...IDLE, report: started ? { ...REPORT, failed: [{ name: "kiln.wav", why: "Waiting for a local speech model named speech.bin" }] } : null } }),
      "/api/intake": { body: { folders: [{ path: "/made/up/Calls", as: "archive" }], refuse: [] } },
      "/api/intake/sync": () => { started = true; return { status: 202, body: { ...IDLE, running: true } }; },
    });
    render(<Folders onRead={() => {}} ended={() => false} />);
    await userEvent.click(await screen.findByRole("button", { name: "Read now" }));
    expect((await screen.findByText("kiln.wav")).closest("li")!.textContent).toContain("speech.bin");
  });

  it("says a mirror is not read into", async () => {
    fakeServer({
      "/api/intake/status": { body: IDLE },
      "/api/intake": { body: { folders: [{ path: "/made/up/Recordings", as: "any" }], refuse: [] } },
      "/api/intake/sync": { status: 409, body: { error: { code: "mirror", message: "This twin is a mirror: GigRadar owns it, so nothing is changed here. Say it in GigRadar." } } },
    });
    render(<Folders onRead={() => {}} ended={() => false} />);
    await userEvent.click(await screen.findByRole("button", { name: "Read now" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/mirror/);
  });
});
