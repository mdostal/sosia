import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CareerCard, CareerLine, Question } from "../api.ts";
import { buildSaveBatches, JobCard } from "../parts/JobCard.tsx";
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
});
