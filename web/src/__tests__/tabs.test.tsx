// One tab look everywhere (PANT-4411): every screen that picks a view or a part draws it with parts/Tabs.tsx.
import fs from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Tabs } from "../parts/Tabs.tsx";

const SRC = path.join(import.meta.dirname, "..");
const read = (f: string) => fs.readFileSync(path.join(SRC, f), "utf8");

/** Every screen, with the groups of Settings in their own folder. */
const SCREENS = (fs.readdirSync(path.join(SRC, "screens"), { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx"));

describe("tabs", () => {
  it("are pressed buttons in a named group, one of them on", async () => {
    const onPick = vi.fn();
    render(
      <Tabs
        label="Show"
        tabs={[
          { id: "map", label: "Map" },
          { id: "list", label: "List" },
        ]}
        on="map"
        onPick={onPick}
      />,
    );
    const group = screen.getByRole("group", { name: "Show" });
    expect(group.className).toBe("tabs");
    expect(screen.getByRole("button", { name: "Map" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(screen.getByRole("button", { name: "List" }));
    expect(onPick).toHaveBeenCalledWith("list");
  });

  it("stack, with a line of explanation and a mark, when a tab carries a hint", () => {
    render(<Tabs label="Who" tabs={[{ id: "a", label: "Made-up model", hint: "Runs here.", mark: <span>In use</span> }]} on={null} onPick={() => {}} />);
    expect(screen.getByRole("group", { name: "Who" }).className).toBe("tabs tabs-tall");
    expect(screen.getByRole("button", { name: /Made-up model/ }).textContent).toBe("Made-up modelIn useRuns here.");
  });

  it("are the only tab look: Record, Timeline, Map, Settings and Waiting use them, and no screen draws its own", () => {
    for (const screenFile of ["screens/Record.tsx", "screens/Timeline.tsx", "screens/Map.tsx", "screens/settings/WhoThinks.tsx", "screens/settings/You.tsx", "screens/settings/ThisApp.tsx", "screens/Waiting.tsx"]) expect(read(screenFile), screenFile).toMatch(/<Tabs\b/);
    const screens = SCREENS.map((f) => read(path.join("screens", f)));
    for (const text of screens) expect(text).not.toMatch(/className="(view|tl-tab)\b/);
    const css = read("app.css");
    expect(css).not.toMatch(/^\.(views?|tl-tabs?)\b/m);
    // Settings' pick-one lists (the model, how cards are shown) are tabs too, not option cards.
    for (const f of SCREENS.filter((f) => f.startsWith("settings"))) expect(read(path.join("screens", f)), f).not.toMatch(/className=\{?[`"]o\b/);
  });
});

describe("file pickers", () => {
  it("are all the styled one: the browser's input hidden but kept, a button-looking label after it", () => {
    const screens = SCREENS;
    const found = screens.flatMap((f) => {
      const text = read(path.join("screens", f));
      return [...text.matchAll(/<input\b[^>]*?type="file"/g)].map((m) => ({ f, text, at: m.index }));
    });
    expect(found.map(({ f }) => f).sort()).toEqual(["Add.tsx", "settings/YourRecords.tsx"]);
    for (const { f, text, at } of found) {
      const tag = text.slice(text.lastIndexOf("<input", at), text.indexOf("/>", at));
      expect(tag, f).toContain('className="visually-hidden"');
      expect(tag, f).not.toContain("tabIndex");
      expect(text.slice(text.lastIndexOf("<span", at), at), f).toContain('className="file-pick"');
      expect(text.slice(at, text.indexOf("</span>", at)), f).toMatch(/<label htmlFor=[^>]*className="btn mo-press"/);
    }
  });
});
