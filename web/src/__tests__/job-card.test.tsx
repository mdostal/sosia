import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CareerCard, CareerLine, CertificateChoice, Question } from "../api.ts";
import { cardHead } from "../parts/card-words.ts";
import { buildSaveBatches, firstLines, JobCard } from "../parts/JobCard.tsx";
import { fakeServer } from "./fake-server.ts";

const keyOf = (n: number) => n.toString(16).padStart(32, "0");

const makeLine = (n: number, extra: Partial<CareerLine> = {}): CareerLine => ({
  key: keyOf(n),
  kind: "role",
  name: `Line ${n}`,
  ids: [n],
  fact: null,
  sources: 2,
  ticked: true,
  against: false,
  unplaced: false,
  from: [{ at: "2019", sources: 2 }],
  to: [{ at: "2022", sources: 2 }],
  places: [{ link: `sosia:document/${n}#line=1`, name: `paper-${n}.txt, line 1`, passage: `Passage for line ${n}.` }],
  ...extra,
});

const makeCard = (lines: CareerLine[], extra: Partial<CareerCard> = {}): CareerCard => ({
  of: "employer",
  employer: "Gullwing Ferries",
  spellings: ["Gullwing Ferries"],
  seen: ["gullwing ferries"],
  sources: 2,
  lines,
  ...extra,
});

beforeEach(() => {
  sessionStorage.setItem("sosia-key", "test-key");
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("JobCard (rt-18, all 13 states & invariants)", () => {
  it("full + one source (D64): single-source undisputed lines start ticked with 'one source so far', dynamic Yes count, never sends unticked as no", async () => {
    const user = userEvent.setup();
    const { calls } = fakeServer({
      "/api/career-cards": {
        body: { lines: [{ key: keyOf(1), state: "saved", fact: 10, takeBack: [1] }] },
      },
    });
    const card = makeCard([
      makeLine(1, { kind: "role", name: "Systems developer", sources: 2 }),
      makeLine(2, { kind: "project", name: "Ticket desk", sources: 1 }),
    ]);

    render(<JobCard card={card} />);
    const cb1 = screen.getByRole("checkbox", { name: "Systems developer" }) as HTMLInputElement;
    const cb2 = screen.getByRole("checkbox", { name: "Ticket desk" }) as HTMLInputElement;
    expect(cb1.checked).toBe(true);
    expect(cb2.checked).toBe(true);
    expect(screen.getByText("one source so far")).toBeTruthy();

    const yesBtn = screen.getByRole("button", { name: "Yes to 2 lines" }) as HTMLButtonElement;
    expect(yesBtn.disabled).toBe(false);

    // Untick Ticket desk -> Yes updates to 1 line, and only line 1 is sent (NEVER yes: false!)
    await user.click(cb2);
    expect(screen.getByRole("button", { name: "Yes to 1 line" })).toBeTruthy();

    // Untick Systems developer too -> Nothing ticked, disabled
    await user.click(cb1);
    const noneBtn = screen.getByRole("button", { name: "Nothing ticked" }) as HTMLButtonElement;
    expect(noneBtn.disabled).toBe(true);
    expect(noneBtn.getAttribute("aria-disabled")).toBe("true");

    // Re-tick Systems developer and save
    await user.click(cb1);
    await user.click(screen.getByRole("button", { name: "Yes to 1 line" }));

    const post = calls.find((c) => c.url.pathname === "/api/career-cards")!;
    const sent = JSON.parse(String(post.init.body));
    expect(sent).toEqual({ lines: [{ key: keyOf(1), yes: true }] });

    // Saved receipt + focus moved to receipt heading + unticked count reported
    const rcptHeading = await screen.findByRole("heading", { name: "Saved 1 line for Gullwing Ferries." });
    expect(document.activeElement).toBe(rcptHeading);
    expect(screen.getByText(/1 unticked line still waits/)).toBeTruthy();
    expect(screen.getByText("Undo is here until you leave this page.")).toBeTruthy();
  });

  it("disputed + which stay: disputed lines carry NO tick and show Question inline", () => {
    const datesQ: Question = {
      print: keyOf(1),
      question: "q".repeat(32),
      kind: "dates",
      choices: [
        { choice: "s1", label: "2008", sources: [{ link: "sosia:document/1#line=1", name: "a.txt", passage: "2008" }] },
        { choice: "s2", label: "2009", sources: [{ link: "sosia:document/2#line=1", name: "b.txt", passage: "2009" }] },
      ],
    };
    const stayQ: Question = {
      print: keyOf(2),
      question: "w".repeat(32),
      kind: "which_stay",
      choices: [
        { choice: "node:1", label: "Developer (2009–2012)", sources: [] },
        { choice: "node:2", label: "Developer (2016–2019)", sources: [] },
      ],
    };

    const card = makeCard([
      makeLine(1, { kind: "role", name: "Systems developer", ticked: false, question: datesQ.question, questions: [datesQ] }),
      makeLine(2, { kind: "tie", name: "Ledgerline", ticked: false, unplaced: true, question: stayQ.question, questions: [stayQ] }),
    ]);

    render(<JobCard card={card} />);
    expect(screen.queryByRole("checkbox", { name: "Systems developer" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Ledgerline" })).toBeNull();
    expect(screen.getAllByRole("heading", { name: /Which one is right\?/ })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Choose Developer (2009–2012)" })).toBeTruthy();
  });

  it("giver and 'No employer named' cards show their headings and notes", () => {
    const giverCard = makeCard([makeLine(1, { kind: "certification", name: "Kiln Safety" })], {
      of: "giver",
      employer: "North Board",
      seen: ["giver:north board"],
    });
    const first = render(<JobCard card={giverCard} />);
    expect(screen.getByRole("heading", { name: "North Board" })).toBeTruthy();
    expect(screen.getByText(/Certificate giver/)).toBeTruthy();
    first.unmount();

    const noneCard = makeCard([makeLine(2, { kind: "project", name: "Garden wall" })], {
      of: "none",
      employer: "No employer named",
      seen: ["card:none"],
    });
    render(<JobCard card={noneCard} />);
    expect(screen.getByRole("heading", { name: "No employer named" })).toBeTruthy();
    expect(screen.getByText(/did not name an employer/)).toBeTruthy();
  });

  it("project untick cascade: unticking project unticks its children with notice, re-ticking restores, ticking child re-ticks parent", async () => {
    const user = userEvent.setup();
    const proj = makeLine(1, { kind: "project", name: "Kiln rebuild" });
    const tie = makeLine(2, { kind: "tie", name: "Ledgerline", under: proj.key, needs: [proj.key] });
    render(<JobCard card={makeCard([proj, tie])} />);

    const projCb = screen.getByRole("checkbox", { name: "Kiln rebuild" }) as HTMLInputElement;
    const tieCb = screen.getByRole("checkbox", { name: "Ledgerline" }) as HTMLInputElement;
    expect(projCb.checked).toBe(true);
    expect(tieCb.checked).toBe(true);

    // Untick project -> child unticks and notice appears
    await user.click(projCb);
    expect(projCb.checked).toBe(false);
    expect(tieCb.checked).toBe(false);
    expect(screen.getByText("Left out, with what stands under it.")).toBeTruthy();

    // Ticking child re-ticks parent
    await user.click(tieCb);
    expect(tieCb.checked).toBe(true);
    expect(projCb.checked).toBe(true);

    // Untick project again, then re-tick project -> restores child
    await user.click(projCb);
    expect(tieCb.checked).toBe(false);
    await user.click(projCb);
    expect(tieCb.checked).toBe(true);
  });

  it("half done: persists unticked state in localStorage across reopen and clears after save", async () => {
    const user = userEvent.setup();
    fakeServer({
      "/api/career-cards": {
        body: { lines: [{ key: keyOf(1), state: "saved", fact: 10, takeBack: [1] }] },
      },
    });
    const card = makeCard([
      makeLine(1, { name: "Role A" }),
      makeLine(2, { name: "Role B" }),
    ]);

    const first = render(<JobCard card={card} />);
    await user.click(screen.getByRole("checkbox", { name: "Role B" }));
    first.unmount();

    // Reopen card -> Role B is still unticked and restored note shown
    render(<JobCard card={card} />);
    expect((screen.getByRole("checkbox", { name: "Role A" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: "Role B" }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText("Your ticks from earlier are still here.")).toBeTruthy();

    // Save -> clears storage
    await user.click(screen.getByRole("button", { name: "Yes to 1 line" }));
    await screen.findByRole("heading", { name: "Saved 1 line for Gullwing Ferries." });
    expect(localStorage.length).toBe(0);
  });

  it("line changed (409): unchanged line stays saved, changed line shows 'This line is new, look again'", async () => {
    const user = userEvent.setup();
    fakeServer({
      "/api/career-cards": {
        status: 409,
        body: {
          error: { code: "changed", message: "Not every line was saved." },
          lines: [
            { key: keyOf(1), state: "changed" },
            { key: keyOf(2), state: "saved", fact: 22, takeBack: [2] },
          ],
        },
      },
    });
    const card = makeCard([makeLine(1, { name: "Changed role" }), makeLine(2, { name: "Kept role" })]);

    render(<JobCard card={card} />);
    await user.click(screen.getByRole("button", { name: "Yes to 2 lines" }));

    expect(await screen.findByText("This line is new, look again")).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Kept role" }) as HTMLInputElement).disabled).toBe(true);
  });

  it("over 100 lines: splits into <= 100-line batches ends-first, recovers with Go on after batch 2 fails", async () => {
    const user = userEvent.setup();
    const lines: CareerLine[] = [
      ...Array.from({ length: 80 }, (_, i) => makeLine(i + 1, { kind: "project", name: `Project ${i + 1}` })),
      ...Array.from({ length: 50 }, (_, i) => makeLine(i + 81, { kind: "tie", name: `Tool ${i + 1}`, needs: [keyOf(1)] })),
    ];

    // Verify batching helper puts ends first and caps each batch at 100
    const batches = buildSaveBatches(lines, new Set(lines.map((l) => l.key)));
    expect(batches).toHaveLength(2);
    expect(batches[0]!.length).toBe(100);
    expect(batches[1]!.length).toBe(30);
    expect(batches[0]!.slice(0, 80).every((l) => l.kind === "project")).toBe(true);

    let postCount = 0;
    const { calls } = fakeServer({
      "/api/career-cards": (_url, init) => {
        postCount++;
        const sent = JSON.parse(String(init.body)) as { lines: Array<{ key: string; yes: boolean }> };
        if (postCount === 2) {
          return { status: 500, body: { error: { code: "internal", message: "boom" } } };
        }
        return {
          status: 200,
          body: { lines: sent.lines.map((l, idx) => ({ key: l.key, state: "saved", fact: idx + 1, takeBack: [idx + 1] })) },
        };
      },
    });

    render(<JobCard card={makeCard(lines)} />);
    // The yes is for what was shown, so all lines are shown first.
    await user.click(screen.getByRole("button", { name: "Show all 130" }));
    await user.click(screen.getByRole("button", { name: "Yes to 130 lines" }));

    // Batch 1 (100) saved, batch 2 (30) failed -> stopped state with Go on button
    expect((await screen.findByRole("alert")).textContent).toContain("100 of 130 lines were saved. 30 could not be saved just now.");
    const goOn = screen.getByRole("button", { name: "Go on with the remaining 30" });
    await user.click(goOn);

    expect(await screen.findByRole("heading", { name: "Saved 130 lines for Gullwing Ferries." })).toBeTruthy();
    const posts = calls.filter((c) => c.url.pathname === "/api/career-cards");
    expect(posts).toHaveLength(3);
    expect((JSON.parse(String(posts[0]!.init.body)).lines as unknown[]).length).toBe(100);
    expect((JSON.parse(String(posts[2]!.init.body)).lines as unknown[]).length).toBe(30);
  });

  it("undone: Undo calls take-back in order, restores ticks intact, announces Undone, and focuses card heading", async () => {
    const user = userEvent.setup();
    const { calls } = fakeServer({
      "/api/career-cards": {
        body: { lines: [{ key: keyOf(1), state: "saved", fact: 10, takeBack: [101, 102] }] },
      },
      "/api/suggestions/take-back": { body: { id: 101, state: "waiting" } },
    });

    render(<JobCard card={makeCard([makeLine(1, { name: "Systems developer" })])} />);
    await user.click(screen.getByRole("button", { name: "Yes to 1 line" }));
    await screen.findByRole("heading", { name: "Saved 1 line for Gullwing Ferries." });

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone. Everything is back as it was.")).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Systems developer" }) as HTMLInputElement).checked).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Gullwing Ferries" }));

    const takeBacks = calls
      .filter((c) => c.url.pathname === "/api/suggestions/take-back")
      .map((c) => JSON.parse(String(c.init.body)).id);
    expect(takeBacks).toEqual([101, 102]);
  });

  it("not saved: 500 error shows alert with Try again and keeps ticks intact", async () => {
    const user = userEvent.setup();
    let fail = true;
    fakeServer({
      "/api/career-cards": () =>
        fail
          ? { status: 500, body: { error: { code: "internal", message: "boom" } } }
          : { status: 200, body: { lines: [{ key: keyOf(1), state: "saved", fact: 10, takeBack: [1] }] } },
    });

    render(<JobCard card={makeCard([makeLine(1, { name: "Systems developer" })])} />);
    await user.click(screen.getByRole("button", { name: "Yes to 1 line" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Sosia could not save this just now. Nothing was changed.");
    expect((screen.getByRole("checkbox", { name: "Systems developer" }) as HTMLInputElement).checked).toBe(true);

    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Saved 1 line for Gullwing Ferries." })).toBeTruthy();
  });

  it("undone: Undo takes back ties before ends across multiple saved lines while preserving within-line order", async () => {
    const user = userEvent.setup();
    const role = makeLine(1, { kind: "role", name: "Systems developer" });
    const tie = makeLine(2, { kind: "tie", name: "Ledgerline", under: role.key, needs: [role.key] });
    const { calls } = fakeServer({
      "/api/career-cards": {
        body: {
          lines: [
            { key: role.key, state: "saved", fact: 10, takeBack: [101, 100] },
            { key: tie.key, state: "saved", takeBack: [201, 202] },
          ],
        },
      },
      "/api/suggestions/take-back": { body: { id: 201, state: "waiting" } },
    });

    render(<JobCard card={makeCard([role, tie])} />);
    await user.click(screen.getByRole("button", { name: "Yes to 2 lines" }));
    await screen.findByRole("heading", { name: "Saved 2 lines for Gullwing Ferries." });

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone. Everything is back as it was.")).toBeTruthy();

    const takeBacks = calls
      .filter((c) => c.url.pathname === "/api/suggestions/take-back")
      .map((c) => JSON.parse(String(c.init.body)).id);
    expect(takeBacks).toEqual([201, 202, 101, 100]);
  });

  it("compatible date precisions: shows each date with its distinct source count and asks nothing", () => {
    const role = makeLine(1, {
      kind: "role",
      name: "Systems developer",
      from: [
        { at: "2009-04", sources: 2 },
        { at: "2009", sources: 1 },
      ],
      to: [],
    });
    render(<JobCard card={makeCard([role])} />);
    expect(screen.getByText(/Apr 2009 \(2 sources\), 2009 \(1 source\)/)).toBeTruthy();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("mirror: renders zero checkboxes and zero Yes button", () => {
    render(<JobCard card={makeCard([makeLine(1, { name: "Systems developer" })])} mirror />);
    expect(screen.getByRole("heading", { name: "Gullwing Ferries" })).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Yes to/ })).toBeNull();
  });

  it("Something else on dates supports ranges (from+to and to:null for present), says yes to nothing, and is absent on employer_spelling and version", async () => {
    const user = userEvent.setup();
    const { calls } = fakeServer({
      "/api/career-cards/answer-question": { body: { print: keyOf(1), state: "answered" } },
    });

    const datesQ: Question = {
      print: keyOf(1),
      question: "d".repeat(32),
      kind: "dates",
      ends: "both",
      choices: [
        { choice: "s1", label: "2008 to 2011", sources: [{ link: "sosia:document/1#line=1", name: "a.txt", passage: "2008-2011" }] },
        { choice: "s2", label: "2009 to 2012", sources: [{ link: "sosia:document/2#line=1", name: "b.txt", passage: "2009-2012" }] },
      ],
    };
    const spellQ: Question = {
      print: keyOf(2),
      question: "e".repeat(32),
      kind: "employer_spelling",
      choices: [
        { choice: "s3", label: "Gullwing Ferries", sources: [] },
        { choice: "other", label: "Different firms", sources: [] },
      ],
    };
    const verQ: Question = {
      print: keyOf(3),
      question: "v".repeat(32),
      kind: "version",
      choices: [
        { choice: "s4", label: "Safety 1", sources: [] },
        { choice: "s5", label: "Safety 2", sources: [] },
      ],
    };

    const card = makeCard([
      makeLine(1, {
        name: "Night dispatch lead",
        ticked: false,
        from: [
          { at: "2008", sources: 1 },
          { at: "2009", sources: 1 },
        ],
        to: [
          { at: "2011", sources: 1 },
          { at: "2012", sources: 1 },
        ],
        question: datesQ.question,
        questions: [datesQ],
      }),
      makeLine(2, { kind: "employer", name: "Gullwing Ferries", ticked: false, question: spellQ.question, questions: [spellQ] }),
      makeLine(3, { kind: "certification", name: "Safety", ticked: false, question: verQ.question, questions: [verQ] }),
    ]);

    const onCardChanged = vi.fn();
    render(<JobCard card={card} onCardChanged={onCardChanged} />);

    // Only the dates question shows Something else — NEVER employer_spelling or version!
    expect(screen.getAllByRole("button", { name: "Something else" })).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Something else" }));
    const input = screen.getByLabelText(/Other dates/i);

    // Single date when both from and to disagree is rejected with a helpful prompt.
    await user.type(input, "2010");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toContain("both start and end");
    expect(calls).toHaveLength(0);

    // A range with present sends from and to: null, as an answer: the line goes on waiting for a yes.
    await user.clear(input);
    await user.type(input, "2010–present");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved: 2010–present")).toBeTruthy();
    const at = { print: keyOf(1), question: datesQ.question };
    expect(calls.map((c) => JSON.parse(String(c.init.body)))).toEqual([{ ...at, dates: { from: "2010", to: null } }]);
    expect(onCardChanged).toHaveBeenCalledWith(card, "question");

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone. Everything is back as it was.")).toBeTruthy();
    expect(calls.map((c) => c.url.pathname)).toEqual(["/api/career-cards/answer-question", "/api/career-cards/answer-question"]);
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ ...at, takeBack: true });
  });

  it("preserves Question Undo receipt across live card prop refresh while updating tickability and Yes count", async () => {
    const user = userEvent.setup();
    const { calls } = fakeServer({
      "/api/career-cards/answer-question": (_url, init) => {
        const body = JSON.parse(String(init.body)) as { takeBack?: boolean };
        return { body: { print: keyOf(1), state: body.takeBack ? "undone" : "answered" } };
      },
    });
    const datesQ: Question = {
      print: keyOf(1),
      question: "q".repeat(32),
      kind: "dates",
      choices: [
        { choice: "s1", label: "2008", sources: [{ link: "sosia:document/1#line=1", name: "a.txt", passage: "2008" }] },
        { choice: "s2", label: "2009", sources: [{ link: "sosia:document/2#line=1", name: "b.txt", passage: "2009" }] },
      ],
    };

    const beforeCard = makeCard([
      makeLine(1, { name: "Night dispatch lead", ids: [10, 11], ticked: false, question: datesQ.question, questions: [datesQ] }),
      makeLine(2, { name: "Systems developer", ids: [12], ticked: true }),
    ]);
    const refreshedCard = makeCard([
      makeLine(99, { name: "Night dispatch lead", ids: [10, 11], ticked: true, from: [{ at: "2009", sources: 1 }] }),
      makeLine(2, { name: "Systems developer", ids: [12], ticked: true }),
    ]);

    const onCardChanged = vi.fn();
    const { rerender } = render(<JobCard card={beforeCard} onCardChanged={onCardChanged} />);
    expect(screen.getByRole("button", { name: "Yes to 1 line" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Choose 2009" }));
    expect(await screen.findByText("Saved: 2009")).toBeTruthy();
    expect(onCardChanged).toHaveBeenCalledWith(beforeCard, "question");

    // Simulate parent live refresh replacing card with resolved line (new key 99, tickable & ticked).
    rerender(<JobCard card={refreshedCard} onCardChanged={onCardChanged} />);
    expect((screen.getByRole("checkbox", { name: "Night dispatch lead" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("button", { name: "Yes to 2 lines" })).toBeTruthy();
    // Question Undo receipt MUST still be visible!
    expect(screen.getByText("Saved: 2009")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();

    // Clicking Undo on the persisted receipt takes back the question answer and notifies parent.
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(calls.some((c) => JSON.parse(String(c.init.body)).takeBack === true)).toBe(true);
    expect(onCardChanged).toHaveBeenLastCalledWith(refreshedCard, "question");
  });

  it("409 partial save retains takeBack with Undo button and calls onCardChanged(card, 'partial-save')", async () => {
    const user = userEvent.setup();
    const { calls } = fakeServer({
      "/api/career-cards": {
        status: 409,
        body: {
          error: { code: "changed", message: "Not every line was saved." },
          lines: [
            { key: keyOf(1), state: "changed" },
            { key: keyOf(2), state: "saved", fact: 22, takeBack: [201, 202] },
          ],
        },
      },
      "/api/suggestions/take-back": { body: { id: 201, state: "waiting" } },
    });
    const card = makeCard([makeLine(1, { name: "Changed role" }), makeLine(2, { name: "Kept role" })]);
    const onCardChanged = vi.fn();

    render(<JobCard card={card} onCardChanged={onCardChanged} />);
    await user.click(screen.getByRole("button", { name: "Yes to 2 lines" }));

    expect(await screen.findByText("This line is new, look again")).toBeTruthy();
    expect(screen.getByText("Saved 1 line. Look again at what changed above.")).toBeTruthy();
    expect(onCardChanged).toHaveBeenCalledWith(card, "partial-save");

    // Undo button is present and takes back the saved lines cleanly!
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone. Everything is back as it was.")).toBeTruthy();
    const takeBacks = calls
      .filter((c) => c.url.pathname === "/api/suggestions/take-back")
      .map((c) => JSON.parse(String(c.init.body)).id);
    expect(takeBacks).toEqual([201, 202]);
    expect(onCardChanged).toHaveBeenLastCalledWith(card, "card-undone");
  });

  it("failed Undo partway through takeBack IDs enters undo-error and Try again retries ONLY remaining Undo IDs (never Save)", async () => {
    const user = userEvent.setup();
    let failSecond = true;
    const { calls } = fakeServer({
      "/api/career-cards": {
        body: { lines: [{ key: keyOf(1), state: "saved", fact: 10, takeBack: [301, 302] }] },
      },
      "/api/suggestions/take-back": (_url, init) => {
        const { id } = JSON.parse(String(init.body)) as { id: number };
        if (id === 302 && failSecond) {
          return { status: 500, body: { error: { code: "internal", message: "boom" } } };
        }
        return { status: 200, body: { id, state: "waiting" } };
      },
    });

    render(<JobCard card={makeCard([makeLine(1, { name: "Systems developer" })])} />);
    await user.click(screen.getByRole("button", { name: "Yes to 1 line" }));
    await screen.findByRole("heading", { name: "Saved 1 line for Gullwing Ferries." });

    await user.click(screen.getByRole("button", { name: "Undo" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Sosia undid 1 of 2 lines");
    expect(alert.textContent).not.toContain("could not save");
    expect(alert.textContent).not.toContain("Nothing was changed");

    // Try again MUST retry ONLY take-back 302, NEVER POST /api/career-cards!
    failSecond = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Undone. Everything is back as it was.")).toBeTruthy();

    const saveCalls = calls.filter((c) => c.url.pathname === "/api/career-cards");
    const takeBacks = calls
      .filter((c) => c.url.pathname === "/api/suggestions/take-back")
      .map((c) => JSON.parse(String(c.init.body)).id);
    expect(saveCalls).toHaveLength(1);
    expect(takeBacks).toEqual([301, 302, 302]);
  });

  it("cascades untick and re-tick transitively across line.needs as well as line.under", async () => {
    const user = userEvent.setup();
    const { calls } = fakeServer({
      "/api/career-cards": {
        body: { lines: [{ key: keyOf(2), state: "saved", fact: 20, takeBack: [2] }] },
      },
    });

    const emp = makeLine(1, { kind: "employer", name: "Gullwing Ferries" });
    const role = makeLine(2, { kind: "role", name: "Systems developer" });
    const tie = makeLine(3, { kind: "tie", name: "Ledgerline", under: role.key, needs: [emp.key, role.key] });
    render(<JobCard card={makeCard([emp, role, tie])} />);

    const empCb = screen.getByRole("checkbox", { name: "Gullwing Ferries" }) as HTMLInputElement;
    const roleCb = screen.getByRole("checkbox", { name: "Systems developer" }) as HTMLInputElement;
    const tieCb = screen.getByRole("checkbox", { name: "Ledgerline" }) as HTMLInputElement;

    // Unticking employer (needed by tie, even though tie.under is role!) MUST untick tie!
    await user.click(empCb);
    expect(empCb.checked).toBe(false);
    expect(roleCb.checked).toBe(true);
    expect(tieCb.checked).toBe(false);
    expect(screen.getByRole("button", { name: "Yes to 1 line" })).toBeTruthy();

    // Ticking tie MUST re-tick BOTH employer and role!
    await user.click(tieCb);
    expect(empCb.checked).toBe(true);
    expect(roleCb.checked).toBe(true);
    expect(tieCb.checked).toBe(true);

    // Unticking employer again and saving sends ONLY role (no dangling tie -> no 409!).
    await user.click(empCb);
    expect(tieCb.checked).toBe(false);
    await user.click(screen.getByRole("button", { name: "Yes to 1 line" }));
    const post = calls.find((c) => c.url.pathname === "/api/career-cards")!;
    expect(JSON.parse(String(post.init.body))).toEqual({ lines: [{ key: role.key, yes: true }] });
  });
});

describe("a certificate that could be one of several on file", () => {
  const choice = (id: number, extra: Partial<CertificateChoice> = {}): CertificateChoice => ({ id, link: `sosia:fact/${id}`, name: "Harbour Watch", issuer: "Tidewell Institute", credentialId: null, from: null, to: null, ...extra });
  const line = (which: CertificateChoice[]) => makeLine(1, { kind: "certification", name: "Harbour Watch", ticked: false, from: [], to: [], which });
  const saved = { "/api/career-cards": { body: { lines: [{ key: keyOf(1), state: "saved", fact: 7, takeBack: [1] }] } } } as const;

  it("asks which one, with giver, number and dates, and sends the chosen one", async () => {
    const user = userEvent.setup(), { calls } = fakeServer(saved);
    render(<JobCard card={makeCard([line([choice(7, { credentialId: "HW-12" }), choice(8, { name: "Harbour Watch v2", from: "2019", to: "2021" })])])} />);
    const asks = screen.getByRole("group", { name: "Which certificate is this?" });
    expect(within(asks).getAllByRole("radio")).toHaveLength(4);
    expect(within(asks).getByRole("radio", { name: "Harbour Watch v2, Tidewell Institute, 2019 to 2021" })).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect((within(asks).getByRole("radio", { name: "Leave it waiting" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("button", { name: "Nothing ticked" })).toBeTruthy();
    await user.click(within(asks).getByRole("radio", { name: "Tidewell Institute, number HW-12, no dates" }));
    await user.click(screen.getByRole("button", { name: "Yes to 1 line" }));
    expect(JSON.parse(String(calls.find((call) => call.url.pathname === "/api/career-cards")!.init.body))).toEqual({ lines: [{ key: keyOf(1), yes: true, target: 7 }] });
  });

  it("takes another one, or leaves it waiting again", async () => {
    const user = userEvent.setup(), { calls } = fakeServer(saved);
    render(<JobCard card={makeCard([line([choice(7), choice(8)])])} />);
    expect(screen.getByRole("radio", { name: /1 of 2 that look the same/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /2 of 2 that look the same/ })).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Another one, not on file yet" }));
    await user.click(screen.getByRole("radio", { name: "Leave it waiting" }));
    expect(screen.getByRole("button", { name: "Nothing ticked" })).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Another one, not on file yet" }));
    await user.click(screen.getByRole("button", { name: "Yes to 1 line" }));
    expect(JSON.parse(String(calls.find((call) => call.url.pathname === "/api/career-cards")!.init.body))).toEqual({ lines: [{ key: keyOf(1), yes: true, target: "new" }] });
  });

  it("shows them without a choice on a copy of GigRadar", () => {
    render(<JobCard mirror card={makeCard([line([choice(7), choice(8)])])} />);
    expect(screen.getByRole("group", { name: "Which certificate is this?" })).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
  });
});

describe("a long card is folded, and its yes is for what was shown", () => {
  const saves = () =>
    fakeServer({
      "/api/career-cards": (_url, init) => {
        const sent = JSON.parse(String(init.body)) as { lines: Array<{ key: string }> };
        return { body: { lines: sent.lines.map((l, i) => ({ key: l.key, state: "saved", fact: i + 1, takeBack: [i + 1] })) } };
      },
    });
  const sentKeys = (calls: ReturnType<typeof fakeServer>["calls"]): string[] => calls.filter((c) => c.url.pathname === "/api/career-cards").flatMap((c) => (JSON.parse(String(c.init.body)) as { lines: Array<{ key: string }> }).lines.map((l) => l.key));
  const many = (n: number): CareerLine[] => Array.from({ length: n }, (_, i) => makeLine(i + 1, { kind: "project", name: `Project ${i + 1}` }));

  it("shows ten of 130, says how many are not shown, and sends the ten and no other", async () => {
    const user = userEvent.setup(), { calls } = saves(), changed = vi.fn();
    render(<JobCard card={makeCard(many(130))} onCardChanged={changed} />);
    expect(screen.getAllByRole("checkbox")).toHaveLength(10);
    expect(screen.getByText("10 of 10 ticked. 120 more are not shown, and not part of this yes.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Yes to 10 lines" }));
    expect(await screen.findByRole("heading", { name: "Saved 10 lines for Gullwing Ferries." })).toBeTruthy();
    expect(sentKeys(calls)).toEqual(many(10).map((l) => l.key));
    expect(screen.getByText("120 more lines of this card wait. You have not seen them yet.")).toBeTruthy();
    // The next ones are read from the server again.
    await user.click(screen.getByRole("button", { name: "Show the next ones" }));
    expect(changed).toHaveBeenLastCalledWith(expect.anything(), "card-next");
  });

  it("has all lines in its yes once they are shown, and only the first again when it is folded", async () => {
    const user = userEvent.setup();
    saves();
    render(<JobCard card={makeCard(many(30))} />);
    await user.click(screen.getByRole("button", { name: "Show all 30" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(30);
    expect(screen.getByRole("button", { name: "Yes to 30 lines" })).toBeTruthy();
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe("Project 11"));
    await user.click(screen.getByRole("button", { name: "Show the first 10" }));
    expect(screen.getByRole("button", { name: "Yes to 10 lines" })).toBeTruthy();
  });

  it("shows what a shown line stands under or needs, so a yes rests on no line the owner has not seen", () => {
    const lines = [...many(20), ...Array.from({ length: 5 }, (_, i) => makeLine(100 + i, { kind: "client", name: `Client ${i}` }))];
    // The second project rests on the last client, far below the fold.
    lines[1] = { ...lines[1]!, needs: [keyOf(104)] };
    const shown = firstLines(lines);
    expect(shown.has(keyOf(104))).toBe(true);
    for (const line of lines) if (shown.has(line.key)) for (const need of [...(line.needs ?? []), ...(line.under ? [line.under] : [])]) expect(shown.has(need)).toBe(true);
    saves();
    render(<JobCard card={makeCard(lines)} />);
    expect(screen.getByRole("checkbox", { name: "Client 4" })).toBeTruthy();
  });

  it("counts ten lines that wait: what has its yes already does not fill the fold", () => {
    const filed = Array.from({ length: 12 }, (_, i) => makeLine(200 + i, { kind: "role", name: `Role ${i}`, ids: [], fact: { id: i, link: `sosia:fact/${i}`, name: `Role ${i}`, confirmed: true, from: null, to: null } }));
    saves();
    render(<JobCard card={makeCard([...filed, ...many(20)])} />);
    expect(screen.getByRole("button", { name: "Yes to 10 lines" })).toBeTruthy();
  });

  it("shows a card of 12 lines whole", () => {
    saves();
    render(<JobCard card={makeCard(many(12))} />);
    expect(screen.getAllByRole("checkbox")).toHaveLength(12);
    expect(screen.queryByRole("button", { name: /^Show all/ })).toBeNull();
  });
});

describe("the head and the papers of a card", () => {
  it("lists each paper once, as many as the head says, and a number opens the words of its own line", async () => {
    const user = userEvent.setup(), open = vi.fn();
    const at = (file: number, line: number, passage: string, paper: number) => ({ link: `sosia:document/${file}#line=${line}`, name: `paper-${file}.txt, line ${line}`, passage, paper });
    fakeServer({});
    render(
      <JobCard
        card={makeCard([
          makeLine(1, { name: "Deck hand", places: [at(1, 1, "Deck hand, it says.", 1), at(2, 4, "The same in a copy.", 1)] }),
          makeLine(2, { name: "Night lead", places: [at(1, 7, "Night lead, it says.", 1), at(3, 1, "No night lead.", 2)].map((p, i) => (i ? { ...p, against: true as const } : p)) }),
        ])}
        onOpenSource={open}
      />,
    );
    expect(screen.getByText("2 sources")).toBeTruthy();
    const list = screen.getByRole("region", { name: /^Sources \(2\)/ });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("2 lines here · + 1 close version")).toBeTruthy();
    const line = screen.getByText("Night lead").closest("li")!;
    await user.click(within(line).getByRole("button", { name: "Source 1: paper-1.txt" }));
    expect(screen.getByText("Night lead, it says.")).toBeTruthy();
    expect(screen.queryByText("Deck hand, it says.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Open the paper" }));
    expect(open).toHaveBeenCalledWith("sosia:document/1#line=7", expect.anything());
    expect(within(line).getByRole("button", { name: "Source 2: paper-3.txt, says no" })).toBeTruthy();
  });

  it("names the employer once: its own line says what it is, and its tick still says the name", () => {
    fakeServer({});
    render(<JobCard card={makeCard([makeLine(1, { kind: "employer", name: "Gullwing Ferries", from: [], to: [] }), makeLine(2, { kind: "role", name: "Deck hand" })])} />);
    expect(screen.getAllByText("Gullwing Ferries")).toHaveLength(1);
    expect(screen.getByText("This employer itself")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Gullwing Ferries" })).toBeTruthy();
  });

  const on = (at: string) => [{ at, sources: 1 }];
  it("says when, how many of what, and how sure; nothing that is zero", () => {
    const yes = makeLine(9, { kind: "client", ids: [], fact: { id: 9, link: "sosia:fact/9", name: "North Bay", confirmed: true, from: null, to: null } });
    const lines = [makeLine(1, { from: on("2012-09"), to: on("2015") }), makeLine(2, { from: on("2015"), to: on("2018-02"), sources: 1 }), makeLine(3, { kind: "project" }), yes];
    expect(cardHead(lines)).toEqual({ about: "Sep 2012 to Feb 2018, 2 roles, 1 project and 1 client", yes: 1, waits: 3, oneSource: 1 });
    fakeServer({});
    const { container } = render(<JobCard card={makeCard([makeLine(1)])} />);
    expect(container.querySelector(".jc-sub")!.textContent).toBe("2019 to 2022, 1 role 1 waits for you1 source");
  });

  it("says no years the sources do not agree on, or that a role does not give", () => {
    const two = [...on("2011"), ...on("2012")];
    expect(cardHead([makeLine(1, { from: two, to: on("2013") })]).about).toBe("Until 2013, 1 role");
    expect(cardHead([makeLine(1, { from: on("2009"), to: on("2012") }), makeLine(2, { from: two, to: [...on("2012"), ...on("2013")] })]).about).toBe("From 2009, 2 roles");
    expect(cardHead([makeLine(1, { from: on("2009"), to: on("2012") }), makeLine(2, { from: [], to: [] })]).about).toBe("2 roles");
  });
});
