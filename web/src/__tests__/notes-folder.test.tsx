// Notes from other programs on the Add screen (rt-20): lists only opaque IDs,
// titles and dates, nothing ticked beforehand, sends the owner's chosen
// program name, and reads only what the owner ticks. Made-up folders and notes only.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotesFolder } from "../parts/NotesFolder.tsx";
import { fakeServer } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

describe("notes from other programs (rt-20)", () => {
  it("lists titles and dates with nothing ticked beforehand, and sends chosen program name", async () => {
    const user = userEvent.setup();
    const onRead = vi.fn();
    let readBody: unknown = null;

    fakeServer({
      "/api/notes/list": {
        body: {
          notes: [
            { id: "opaque-id-1", title: "Cedar Kilns role", date: "2025-04-12" },
            { id: "opaque-id-2", title: "Raku Firing Workshop", date: "2024-11-02" },
          ],
        },
      },
      "/api/notes/read": (_url, init) => {
        readBody = JSON.parse(String(init.body));
        return {
          body: {
            program: "atelier-notes",
            read: [{ id: "opaque-id-1", title: "Cedar Kilns role", link: "sosia:document/1", documentId: 1, added: true, suggested: 2, seen: 0 }],
            skipped: [{ id: "opaque-id-1", title: "Cedar Kilns role", reason: "Skipped a line with a date that could not be read." }],
            suggested: 2,
            seen: 0,
          },
        };
      },
    });

    render(<NotesFolder onRead={onRead} ended={() => false} />);
    await user.type(screen.getByLabelText("A notes folder's whole path"), "/made-up/notes");
    const programInput = screen.getByLabelText("Program name");
    await user.clear(programInput);
    await user.type(programInput, "atelier-notes");
    await user.click(screen.getByRole("button", { name: "List notes" }));

    const checkboxes = (await screen.findAllByRole("checkbox")) as HTMLInputElement[];
    expect(checkboxes).toHaveLength(2);
    for (const box of checkboxes) expect(box.checked).toBe(false);
    expect(screen.getByText("Cedar Kilns role")).toBeTruthy();
    expect(screen.getByText("2025-04-12")).toBeTruthy();

    const readBtn = screen.getByRole("button", { name: /Read 0 ticked notes/i }) as HTMLButtonElement;
    expect(readBtn.disabled).toBe(true);

    await user.click(checkboxes[0]!);
    const readyBtn = screen.getByRole("button", { name: /Read 1 ticked note/i }) as HTMLButtonElement;
    expect(readyBtn.disabled).toBe(false);
    await user.click(readyBtn);

    expect(await screen.findByText(/2 suggestions wait for your yes/i)).toBeTruthy();
    expect(screen.getByText("Skipped a line with a date that could not be read.")).toBeTruthy();
    expect(readBody).toEqual({ folder: "/made-up/notes", notes: ["opaque-id-1"], program: "atelier-notes" });
    expect(onRead).toHaveBeenCalledTimes(1);
  });

  it("shows the same empty state when a folder has no readable notes (no trace of refused folders)", async () => {
    const user = userEvent.setup();
    fakeServer({
      "/api/notes/list": { body: { notes: [] } },
    });

    render(<NotesFolder onRead={() => {}} ended={() => false} />);
    await user.type(screen.getByLabelText("A notes folder's whole path"), "/made-up/family");
    await user.click(screen.getByRole("button", { name: "List notes" }));

    expect(await screen.findByText(/No Markdown notes found/i)).toBeTruthy();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });
});
