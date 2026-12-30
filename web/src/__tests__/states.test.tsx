// Every shared state from ap-01 (.pHive/design/app-look/11-states.html) says
// what happened and what to do, with a sign and a word, never colour alone.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { State } from "../parts/State.tsx";
import { STATES, type StateKind } from "../parts/states.ts";

const KINDS: StateKind[] = ["no_twin", "empty", "nothing_found", "import_running", "import_done", "session_ended", "code_needed", "code_used", "no_model", "wrong_key", "model_not_running", "newer_format", "offline", "too_many", "held", "mirror"];

describe("the shared states", () => {
  it("has every state ap-01 drew", () => {
    expect(Object.keys(STATES).sort()).toEqual([...KINDS].sort());
  });

  it.each(KINDS)("%s says what happened and what to do", (kind) => {
    render(<State kind={kind} />);
    const part = screen.getByRole("region", { name: STATES[kind].title });
    expect(part.textContent).toContain(STATES[kind].title);
    expect(STATES[kind].says({}).length).toBeGreaterThan(10);
    expect(part.textContent).toContain(STATES[kind].says({}));
    // With nothing to press yet, the next step is said in words.
    expect(screen.getByText(STATES[kind].todo)).toBeTruthy();
  });

  it.each(KINDS)("%s offers its action as a button when there is one", async (kind) => {
    const act = vi.fn();
    render(<State kind={kind} onAction={act} />);
    if (!STATES[kind].action) return;
    await userEvent.click(screen.getByRole("button", { name: STATES[kind].action! }));
    expect(act).toHaveBeenCalledOnce();
  });

  it("fills in what it knows", () => {
    render(<State kind="nothing_found" what="glassblowing" />);
    expect(screen.getByText(/Nothing on file about glassblowing\. That does not mean no\./)).toBeTruthy();
  });

  it("marks with a sign and a word, the held one dashed", () => {
    render(<State kind="held" />);
    const mark = screen.getByText("Held", { selector: ".mark" });
    expect(mark.className).toContain("held");
    expect(mark.querySelector("svg")).toBeTruthy();
  });

  it("shows record words as text, never as HTML", () => {
    render(<State kind="nothing_found" what={'<img src=x onerror="alert(1)">'} />);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByText(/<img src=x onerror="alert\(1\)">/)).toBeTruthy();
  });
});
