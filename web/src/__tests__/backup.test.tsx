// Backing up and moving, and what holds the twin's folder (ap-10). All made up.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Busy } from "../parts/Busy.tsx";
import { BackUp } from "../screens/settings/YourRecords.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("back up and move", () => {
  it("downloads a backup, and says the model key is not in it", async () => {
    const saved: string[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:made-up", revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    const { calls } = fakeServer({ "/api/backup": { body: null, raw: new Uint8Array([1, 2, 3]), headers: { "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="sosia-2026-12-29T10-00-00Z.sosia"' } } });
    render(<BackUp onSessionEnded={() => {}} />);
    const part = screen.getByRole("region", { name: "Back up and move" });
    expect(part.textContent).toMatch(/model key/);
    expect(part.textContent).toMatch(/token is never in it/);
    expect(part.textContent).toMatch(/Neighbours move with it/);
    await userEvent.click(within(part).getByRole("button", { name: "Back up" }));
    expect(await within(part).findByText(/Saved sosia-2026-12-29T10-00-00Z\.sosia/)).toBeTruthy();
    expect(saved).toEqual(["sosia-2026-12-29T10-00-00Z.sosia"]);
    expect(calls[0]!.init.method).toBe("POST");
    expect(new Headers(calls[0]!.init.headers).get("Authorization")).toBe("Bearer test-key");
    click.mockRestore();
  });

  it("restores a file only after the owner says replace, and says the twin there is kept aside", async () => {
    const { calls } = fakeServer({
      "/api/restore": (url): Reply =>
        url.searchParams.get("replace") === "1"
          ? { body: { files: 9, aside: "home.before-restore-2026", keyNeeded: true, newOwnerToken: true } }
          : { status: 409, body: { error: { code: "bad_request", message: "This folder already holds a twin. Restore with replace to put the backup in its place; the twin there is kept aside, whole." } } },
    });
    render(<BackUp onSessionEnded={() => {}} />);
    const part = screen.getByRole("region", { name: "Back up and move" });
    const file = new File([new Uint8Array([4, 5, 6])], "moved.sosia", { type: "" });
    await userEvent.upload(within(part).getByLabelText("Restore from a backup file"), file);
    const ask = await within(part).findByRole("alertdialog", { name: "Replace this twin?" });
    expect(ask.textContent).toMatch(/kept aside, whole/);
    expect(calls).toHaveLength(1);
    await userEvent.click(within(ask).getByRole("button", { name: "Replace it" }));
    const said = await within(part).findByText(/Restored 9 files/);
    expect(said.textContent).toMatch(/home\.before-restore-2026/);
    expect(said.textContent).toMatch(/new token; the old one no longer works/);
    expect(within(part).getByText(/choose your model again/i)).toBeTruthy();
    const last = calls.at(-1)!;
    expect(last.url.searchParams.get("replace")).toBe("1");
    expect(new Headers(last.init.headers).get("Content-Type")).toBe("application/octet-stream");
  });

  it("says why a restore was refused, and changes nothing", async () => {
    fakeServer({ "/api/restore": { status: 409, body: { error: { code: "busy", message: "An import runs right now. Try again when it is done; nothing was changed." } } } });
    render(<BackUp onSessionEnded={() => {}} />);
    await userEvent.upload(screen.getByLabelText("Restore from a backup file"), new File(["x"], "moved.sosia"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/An import runs/);
  });
});

describe("what holds the twin's folder", () => {
  it("says an import runs while the window is open, and goes when it is done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let busy: unknown = null;
    fakeServer({ "/api/status": () => ({ body: { twin: null, busy } }) });
    render(<Busy />);
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(screen.queryByRole("status")).toBeNull();
    busy = { what: "import", since: "2026-12-29T10:00:00Z" };
    await act(() => vi.advanceTimersByTimeAsync(3100));
    expect((await screen.findByRole("status")).textContent).toMatch(/An import runs/);
    busy = null;
    await act(() => vi.advanceTimersByTimeAsync(3100));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("tells of a restore that was stopped half way, and where the old twin is", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fakeServer({ "/api/status": () => ({ body: { twin: null, busy: null, restoreStopped: ["home.before-restore-2026-01-02T03-04-05Z"] } }) });
    render(<Busy />);
    await act(() => vi.advanceTimersByTimeAsync(10));
    const note = await screen.findByRole("alert");
    expect(note.textContent).toMatch(/stopped before it was done/);
    expect(note.textContent).toMatch(/safe, whole, in the folder home\.before-restore-2026-01-02T03-04-05Z/);
    expect(note.textContent).toMatch(/Nothing was deleted/);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
