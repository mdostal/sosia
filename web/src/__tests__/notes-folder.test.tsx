// Notes from other programs on the Add screen (rt-20): lists only titles and
// dates, nothing ticked beforehand, respects never-read folders, and reads
// only what the owner ticks. Made-up folders and notes only.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotesFolder } from "../parts/NotesFolder.tsx";
import { fakeServer } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

describe("notes from other programs (rt-20)", () => {
  it("lists titles and dates with nothing ticked beforehand, and reads only ticked notes", async () => {
    const user = userEvent.setup();
    const onRead = vi.fn();
    let readBody: unknown = null;

    fakeServer({
      "/api/notes/list": {
        body: {
          folder: "/made-up/mnemosyne",
          refused: false,
          skippedFolders: 0,
          notes: [
            { path: "cedar.md", title: "Cedar Kilns role", date: "2025-04-12" },
            { path: "raku.md", title: "Raku Firing Workshop", date: "2024-11-02" },
          ],
        },
      },
      "/api/notes/read": (_url, init) => {
        readBody = JSON.parse(String(init.body));
        return {
          body: {
            folder: "/made-up/mnemosyne",
            program: "mnemosyne",
            read: [{ path: "cedar.md", title: "Cedar Kilns role", link: "sosia:document/1", id: 1, added: true, suggested: 2, seen: 0 }],
            suggested: 2,
            seen: 0,
            refused: 0,
          },
        };
      },
    });

    render(<NotesFolder onRead={onRead} ended={() => false} />);
    await user.type(screen.getByLabelText("A notes folder's whole path"), "/made-up/mnemosyne");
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
    expect(readBody).toEqual({ folder: "/made-up/mnemosyne", notes: ["cedar.md"] });
    expect(onRead).toHaveBeenCalledTimes(1);
  });

  it("shows no titles when the folder is marked never read", async () => {
    const user = userEvent.setup();
    fakeServer({
      "/api/notes/list": { body: { folder: "/made-up/family", refused: true, skippedFolders: 1, notes: [] } },
    });

    render(<NotesFolder onRead={() => {}} ended={() => false} />);
    await user.type(screen.getByLabelText("A notes folder's whole path"), "/made-up/family");
    await user.click(screen.getByRole("button", { name: "List notes" }));

    expect(await screen.findByText(/no titles were listed/i)).toBeTruthy();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });
});
