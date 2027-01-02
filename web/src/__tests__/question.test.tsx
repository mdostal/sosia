import { render, screen, waitFor } from "@testing-library/react";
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

  const ANSWER = "/api/career-cards/answer-question";
  const dates = (ends: "start" | "end" | "both"): QuestionData => ({ ...makeQuestion("dates"), ends });
  const typed = async (value: string) => {
    if (!screen.queryByLabelText(/Other dates/i)) await userEvent.click(screen.getByRole("button", { name: "Something else" }));
    await userEvent.clear(screen.getByLabelText(/Other dates/i));
    await userEvent.type(screen.getByLabelText(/Other dates/i), `${value}{Enter}`);
  };

  it("Something else: says what is wrong, Escape gives the focus back, and a year answers the question as a pick does, Undo too", async () => {
    const { calls } = fakeServer({ [ANSWER]: (_u, init) => ({ body: String(init.body).includes("takeBack") ? { takenBack: true } : { print: "a".repeat(32), state: "answered" } }) });
    const onAnswered = vi.fn();
    render(<Question question={dates("start")} onAnswered={onAnswered} />);
    await userEvent.click(screen.getByRole("button", { name: "Something else" }));
    expect(document.activeElement).toBe(screen.getByLabelText(/Other dates/i));
    await typed("not-a-date");
    expect(screen.getByRole("alert").textContent).toContain("Use a year or month");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText(/Other dates/i)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Something else" }));

    await typed("2010-03");
    expect(await screen.findByText("Saved: 2010-03 as the start")).toBeTruthy();
    expect(onAnswered).toHaveBeenCalledWith(expect.anything(), "own", "2010-03 as the start");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone. Everything is back as it was.")).toBeTruthy();
    const at = { print: "a".repeat(32), question: "b".repeat(32) };
    expect(calls.map((c) => [c.url.pathname, JSON.parse(String(c.init.body))])).toEqual([[ANSWER, { ...at, dates: { from: "2010-03" } }], [ANSWER, { ...at, takeBack: true }]]);
  });

  it("Something else stands on dates only, and never on a copy", () => {
    for (const kind of ["dates", "one_or_two", "employer_spelling", "source_no", "version", "which_stay"] as const) {
      const view = render(<Question question={makeQuestion(kind)} />);
      expect(screen.queryAllByRole("button", { name: "Something else" })).toHaveLength(kind === "dates" ? 1 : 0);
      view.rerender(<Question question={makeQuestion(kind)} readOnly />);
      expect(screen.queryByRole("button", { name: "Something else" })).toBeNull();
      view.unmount();
    }
  });

  it("takes of what was typed only the ends that are asked about, and the receipt says which", async () => {
    for (const [ends, value, sent, says] of [
      ["both", "2019-03–present", { from: "2019-03", to: null }, "2019-03–present"],
      ["both", "2010–2013", { from: "2010", to: "2013" }, "2010–2013"],
      ["end", "2010–2013", { to: "2013" }, "2013 as the end"],
      ["end", "2010–present", { to: null }, "it has not ended"],
      ["start", "2010–2013", { from: "2010" }, "2010 as the start"],
    ] as const) {
      const { calls } = fakeServer({ [ANSWER]: { body: { print: "a", state: "answered" } } });
      const view = render(<Question question={dates(ends)} />);
      await typed(value);
      expect(await screen.findByText(`Saved: ${says}`)).toBeTruthy();
      expect(JSON.parse(String(calls[0]!.init.body)).dates).toEqual(sent);
      view.unmount();
    }
  });

  it("sends nothing that does not answer the question, and says what the server found at the field", async () => {
    for (const [ends, value, why] of [["both", "2022–2019", "Use a year or month"], ["both", "2010", "both start and end"], ["end", "from 2010", "Only the end is asked"], ["start", "until 2010", "Only the start is asked"]] as const) {
      const { calls } = fakeServer({});
      const view = render(<Question question={dates(ends)} />);
      await typed(value);
      expect(screen.getByRole("alert").textContent).toContain(why);
      expect(calls).toHaveLength(0);
      view.unmount();
    }
    fakeServer({ [ANSWER]: { status: 400, body: { error: { code: "bad_request", message: "The end would be before the start." } } } });
    render(<Question question={dates("end")} />);
    await typed("1999");
    expect((await screen.findByRole("alert")).textContent).toBe("The end would be before the start.");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/Other dates/i)));
  });

  it("the same firm: each button says what it means, both names and their papers stay in sight", async () => {
    fakeServer({ [ANSWER]: { body: { print: "a", state: "answered" } } });
    const q = makeQuestion("employer_spelling"), names = q.choices.filter((c) => c.choice !== "other").map((c) => c.label);
    render(<Question question={q} />);
    for (const name of names) {
      expect(screen.getByText(name, { selector: ".qb-side-label" })).toBeTruthy();
      expect(screen.getByRole("button", { name: `They are the same: “${name}”` })).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "Different firms" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Choose/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: `They are the same: “${names[0]}”` }));
    expect(await screen.findByText(`Saved: they are the same, “${names[0]}”`)).toBeTruthy();
  });

  it("claims no number of sources for a year none of its papers names", () => {
    const q = makeQuestion("dates");
    q.choices[0]!.unsaid = true;
    const { container } = render(<Question question={q} />);
    expect(container.querySelectorAll(".qb-side-count")[0]!.textContent).toBe("On your record. None of these papers names the year.");
    expect(container.querySelectorAll(".qb-side-count")[1]!.textContent).toMatch(/says? so$/);
  });

  it("says why an answer cannot be taken back, as the server says it", async () => {
    const why = "You said yes to something that came in with this answer. Take that yes back first.";
    fakeServer({
      "/api/career-cards/answer-question": (_url, init) =>
        JSON.parse(String(init.body)).takeBack ? { status: 409, body: { error: { code: "decided", message: why } } } : { body: { print: "a".repeat(32), state: "answered" } },
    });
    render(<Question question={makeQuestion("dates")} />);
    await userEvent.click(screen.getByRole("button", { name: "Choose 2009" }));
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect((await screen.findByRole("alert")).textContent).toContain(why);
  });

  it("names the year they gave before as their answer, and sends it again as they gave it", async () => {
    const { calls } = fakeServer({ "/api/career-cards/answer-question": () => ({ body: { print: "a".repeat(32), state: "answered" } }) });
    const q = makeQuestion("dates");
    q.choices.push({ choice: "own:typed", label: "2013", sources: [], yours: true });
    q.choices[1]!.yours = true;
    const { container } = render(<Question question={q} />);
    const sides = [...container.querySelectorAll(".qb-side")].map((side) => [...side.querySelectorAll(".qb-side-label, .qb-side-count")].map((one) => one.textContent));
    expect(sides).toEqual([["2008", "1 source says so"], ["2009", "Your answer", "2 sources say so"], ["2013", "Your answer"]]);
    await userEvent.click(screen.getByRole("button", { name: "Choose 2013" }));
    expect(await screen.findByText("Saved: 2013")).toBeTruthy();
    expect(calls.map((call) => JSON.parse(String(call.init?.body)))).toEqual([{ print: q.print, question: q.question, choice: "own:typed" }]);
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
