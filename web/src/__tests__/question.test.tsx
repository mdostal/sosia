import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Question as QuestionData, QuestionKind } from "../api.ts";
import { Question } from "../parts/Question.tsx";
import { fakeServer } from "./fake-server.ts";

const makeQuestion = (kind: QuestionKind): QuestionData => {
  const base = { print: "a".repeat(32), question: "b".repeat(32), kind };
  if (kind === "dates") {
    return {
      ...base,
      choices: [
        { choice: "s1", label: "2008", sources: [{ link: "sosia:document/1#line=1", name: "ledger-one.txt, line 1", passage: "Started in 2008." }] },
        {
          choice: "s2",
          label: "2009",
          sources: [
            { link: "sosia:document/2#line=1", name: "dossier-two.txt, line 1", passage: "Started in 2009." },
            { link: "sosia:document/3#line=1", name: "notes-three.txt, line 1", passage: "Joined Gullwing in 2009." },
          ],
        },
      ],
    };
  }
  if (kind === "one_or_two") {
    return {
      ...base,
      choices: [
        { choice: "one", label: "One job: Potter / Kiln lead (2018–2021)", sources: [{ link: "sosia:document/1#line=1", name: "cv.txt", passage: "Potter and Kiln lead." }] },
        { choice: "two", label: "Two jobs: Potter and Kiln lead (2018–2021)", sources: [{ link: "sosia:document/2#line=1", name: "bio.txt", passage: "Kiln lead." }] },
      ],
    };
  }
  if (kind === "employer_spelling") {
    return {
      ...base,
      choices: [
        { choice: "s1", label: "Gullwing Ferries", sources: [{ link: "sosia:document/1#line=1", name: "a.txt", passage: "Worked at Gullwing Ferries." }] },
        { choice: "s2", label: "Gullwing Ferries Ltd", sources: [{ link: "sosia:document/2#line=1", name: "b.txt", passage: "Invoice from Gullwing Ferries Ltd." }] },
        { choice: "other", label: "Different firms", sources: [] },
      ],
    };
  }
  if (kind === "source_no") {
    return {
      ...base,
      choices: [
        { choice: "stays", label: "Ledgerline", sources: [{ link: "sosia:document/1#line=1", name: "cv.txt", passage: "Used Ledgerline." }] },
        { choice: "goes", label: "Remove Ledgerline", sources: [{ link: "sosia:document/2#line=1", name: "correction.txt", passage: "Never used Ledgerline.", against: true }] },
      ],
    };
  }
  if (kind === "version") {
    return {
      ...base,
      choices: [
        { choice: "s1", label: "Kiln Safety Level 1", sources: [{ link: "sosia:document/1#line=1", name: "a.txt", passage: "Level 1" }] },
        { choice: "s2", label: "Kiln Safety Level 2", sources: [{ link: "sosia:document/2#line=1", name: "b.txt", passage: "Level 2" }] },
      ],
    };
  }
  return {
    ...base,
    choices: [
      { choice: "node:10", label: "Systems developer (2009–2012)", sources: [{ link: "sosia:document/1#line=1", name: "a.txt", passage: "First stay." }] },
      { choice: "node:11", label: "Systems developer (2016–2019)", sources: [{ link: "sosia:document/2#line=1", name: "b.txt", passage: "Second stay." }] },
    ],
  };
};

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

describe("Question block (Brief F)", () => {
  it.each<QuestionKind>(["dates", "one_or_two", "employer_spelling", "source_no", "version", "which_stay"])(
    "renders %s with no side preselected, plain choice buttons, and quotes",
    (kind) => {
      const q = makeQuestion(kind);
      const { container } = render(<Question question={q} onOpenSource={() => {}} />);

      expect(screen.getByRole("heading", { name: "Which one is right?" })).toBeTruthy();
      // NEVER preselected / NEVER mustard (.btn-yes) beforehand!
      expect(container.querySelector(".btn-yes")).toBeNull();
      const picks = [...container.querySelectorAll("button.qb-pick")];
      expect(picks.length).toBe(q.choices.length);
      for (const btn of picks) {
        expect(btn.getAttribute("aria-pressed")).toBeNull();
      }
      // Quotes and source counts shown
      const firstWithSources = q.choices.find((c) => c.sources.length > 0)!;
      expect(screen.getByText(firstWithSources.sources[0]!.passage)).toBeTruthy();
    },
  );

  it("shows distinct source counts and opens the paper when clicked", async () => {
    const user = userEvent.setup();
    const onOpenSource = vi.fn();
    render(<Question question={makeQuestion("dates")} onOpenSource={onOpenSource} />);

    expect(screen.getByText("1 source says so")).toBeTruthy();
    expect(screen.getByText("2 sources say so")).toBeTruthy();

    const openButtons = screen.getAllByRole("button", { name: "Open the paper" });
    await user.click(openButtons[0]!);
    expect(onOpenSource).toHaveBeenCalledWith("sosia:document/1#line=1", openButtons[0]);
  });

  it("plays waiting-yes receipt on factual choice and restores cleanly on Undo", async () => {
    const user = userEvent.setup();
    const { calls } = fakeServer({
      "/api/career-cards/answer-question": { body: { print: "a".repeat(32), state: "answered" } },
    });
    const onAnswered = vi.fn();
    const onUndone = vi.fn();
    const { container } = render(<Question question={makeQuestion("dates")} onAnswered={onAnswered} onUndone={onUndone} />);

    await user.click(screen.getByRole("button", { name: "Choose 2009" }));
    expect(await screen.findByText("Saved: 2009")).toBeTruthy();
    expect(screen.getByText("Undo is here until you leave this page.")).toBeTruthy();
    // waiting-yes motion classes present
    expect(container.querySelector(".jc-join.mo-still")).toBeTruthy();
    expect(container.querySelector(".mo-meet")).toBeTruthy();
    expect(container.querySelector(".mo-tick")).toBeTruthy();
    expect(onAnswered).toHaveBeenCalledTimes(1);

    const postBody = JSON.parse(String(calls[0]!.init.body));
    expect(postBody).toEqual({ print: "a".repeat(32), question: "b".repeat(32), choice: "s2" });

    // Undo restores question with no side preselected and plays quiet note-saved
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone. Everything is back as it was.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose 2008" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose 2009" })).toBeTruthy();
    expect(onUndone).toHaveBeenCalledTimes(1);

    const undoBody = JSON.parse(String(calls[1]!.init.body));
    expect(undoBody).toEqual({ print: "a".repeat(32), question: "b".repeat(32), takeBack: true });
  });

  it("plays quiet note-saved (no mo-meet / no mo-tick) for I don't know and Later", async () => {
    const user = userEvent.setup();
    fakeServer({
      "/api/career-cards/answer-question": { body: { print: "a".repeat(32), state: "answered" } },
    });

    const first = render(<Question question={makeQuestion("dates")} />);
    await user.click(screen.getByRole("button", { name: "I don't know" }));
    expect(await screen.findByText("Noted: you don't know yet.")).toBeTruthy();
    expect(first.container.querySelector(".jc-quiet.mo-appear")).toBeTruthy();
    expect(first.container.querySelector(".mo-meet")).toBeNull();
    expect(first.container.querySelector(".mo-tick")).toBeNull();
    first.unmount();

    const second = render(<Question question={makeQuestion("dates")} />);
    await user.click(screen.getByRole("button", { name: "Later" }));
    expect(await screen.findByText("Saved for later.")).toBeTruthy();
    expect(second.container.querySelector(".jc-quiet.mo-appear")).toBeTruthy();
    expect(second.container.querySelector(".mo-meet")).toBeNull();
    expect(second.container.querySelector(".mo-tick")).toBeNull();
  });

  it("handles Something else inline form with validation, Escape focus return, and custom save", async () => {
    const user = userEvent.setup();
    const onSomethingElse = vi.fn().mockResolvedValue(undefined);
    render(<Question question={makeQuestion("dates")} onSomethingElse={onSomethingElse} />);

    const otherBtn = screen.getByRole("button", { name: "Something else" });
    await user.click(otherBtn);
    const input = screen.getByLabelText(/Other dates/i);
    expect(document.activeElement).toBe(input);

    // Invalid date shows validation alert
    await user.type(input, "not-a-date");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toContain("Use a year or month");

    // Escape closes and returns focus to Something else
    await user.keyboard("{Escape}");
    expect(screen.queryByLabelText(/Other dates/i)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Something else" }));

    // Reopen and save valid date
    await user.click(screen.getByRole("button", { name: "Something else" }));
    await user.clear(screen.getByLabelText(/Other dates/i));
    await user.type(screen.getByLabelText(/Other dates/i), "2010-03");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSomethingElse).toHaveBeenCalledWith("2010-03");
    expect(await screen.findByText("Saved: 2010-03")).toBeTruthy();
  });

  it("never renders Something else when no custom handler is provided (including employer_spelling and version)", () => {
    for (const kind of ["dates", "one_or_two", "employer_spelling", "source_no", "version", "which_stay"] as const) {
      const view = render(<Question question={makeQuestion(kind)} />);
      expect(screen.queryByRole("button", { name: "Something else" })).toBeNull();
      view.unmount();
    }
  });

  it("validates custom date ranges (YYYY–YYYY, YYYY-MM–YYYY-MM, YYYY–present) and rejects inverted ranges", async () => {
    const user = userEvent.setup();
    const onSomethingElse = vi.fn().mockResolvedValue({ takeBack: [41] });
    render(<Question question={makeQuestion("dates")} onSomethingElse={onSomethingElse} />);

    await user.click(screen.getByRole("button", { name: "Something else" }));
    const input = screen.getByLabelText(/Other dates/i);

    await user.type(input, "2022–2019");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toContain("Use a year or month");
    expect(onSomethingElse).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, "2019-03–present");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSomethingElse).toHaveBeenCalledWith("2019-03–present");
    expect(await screen.findByText("Saved: 2019-03–present")).toBeTruthy();
  });

  it("supports Undo for custom Something else answers with takeBack IDs and retries only remaining IDs on Undo failure", async () => {
    const user = userEvent.setup();
    let failSecond = true;
    const { calls } = fakeServer({
      "/api/suggestions/take-back": (_url, init) => {
        const { id } = JSON.parse(String(init.body)) as { id: number };
        if (id === 12 && failSecond) {
          return { status: 500, body: { error: { code: "internal", message: "boom" } } };
        }
        return { status: 200, body: { id, state: "waiting" } };
      },
    });
    const onSomethingElse = vi.fn().mockResolvedValue({ takeBack: [11, 12] });
    const onUndone = vi.fn();

    render(<Question question={makeQuestion("dates")} onSomethingElse={onSomethingElse} onUndone={onUndone} />);
    await user.click(screen.getByRole("button", { name: "Something else" }));
    await user.type(screen.getByLabelText(/Other dates/i), "2010–2013");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved: 2010–2013")).toBeTruthy();

    // First Undo succeeds on 11, fails on 12 -> shows accurate partway undo failure, NOT save failure!
    await user.click(screen.getByRole("button", { name: "Undo" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Sosia undid 1 of 2 lines");
    expect(alert.textContent).not.toContain("could not save");
    expect(alert.textContent).not.toContain("Nothing was changed");
    expect(onSomethingElse).toHaveBeenCalledTimes(1);

    // Retry Undo -> retries ONLY ID 12, never re-calls onSomethingElse!
    failSecond = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Undone. Everything is back as it was.")).toBeTruthy();
    expect(onUndone).toHaveBeenCalledTimes(1);
    expect(onSomethingElse).toHaveBeenCalledTimes(1);
    const takeBacks = calls
      .filter((c) => c.url.pathname === "/api/suggestions/take-back")
      .map((c) => JSON.parse(String(c.init.body)).id);
    expect(takeBacks).toEqual([11, 12, 12]);
  });

  it("enters dedicated undo-error state when standard question Undo fails and retries Undo (not Save)", async () => {
    const user = userEvent.setup();
    let failUndo = true;
    const { calls } = fakeServer({
      "/api/career-cards/answer-question": (_url, init) => {
        const body = JSON.parse(String(init.body)) as { takeBack?: boolean };
        if (body.takeBack && failUndo) {
          return { status: 500, body: { error: { code: "internal", message: "boom" } } };
        }
        return { status: 200, body: { print: "a".repeat(32), state: body.takeBack ? "undone" : "answered" } };
      },
    });

    render(<Question question={makeQuestion("dates")} />);
    await user.click(screen.getByRole("button", { name: "Choose 2008" }));
    expect(await screen.findByText("Saved: 2008")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Sosia could not undo that just now");
    expect(alert.textContent).not.toContain("could not save");

    failUndo = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Undone. Everything is back as it was.")).toBeTruthy();

    const bodies = calls.map((c) => JSON.parse(String(c.init.body)) as { takeBack?: boolean; choice?: string });
    expect(bodies).toEqual([
      { print: "a".repeat(32), question: "b".repeat(32), choice: "s1" },
      { print: "a".repeat(32), question: "b".repeat(32), takeBack: true },
      { print: "a".repeat(32), question: "b".repeat(32), takeBack: true },
    ]);
  });

  it("shows alert and Try again on error, and recovers on retry", async () => {
    const user = userEvent.setup();
    let fail = true;
    fakeServer({
      "/api/career-cards/answer-question": () =>
        fail
          ? { status: 500, body: { error: { code: "internal", message: "boom" } } }
          : { status: 200, body: { print: "a".repeat(32), state: "answered" } },
    });

    render(<Question question={makeQuestion("dates")} />);
    await user.click(screen.getByRole("button", { name: "Choose 2008" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Sosia could not save this just now. Nothing was changed.");

    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Saved: 2008")).toBeTruthy();
  });

  it("renders read-only on a mirror with zero write buttons", () => {
    render(<Question question={makeQuestion("source_no")} readOnly onOpenSource={() => {}} />);
    expect(screen.getByText("Ledgerline")).toBeTruthy();
    expect(screen.getByText("Remove Ledgerline")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Choose/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "I don't know" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Later" })).toBeNull();
    // Reading sources still works
    expect(screen.getAllByRole("button", { name: "Open the paper" }).length).toBe(2);
  });
});
