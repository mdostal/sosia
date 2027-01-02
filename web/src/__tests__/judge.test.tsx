// Judging what was taken in (rt-86): save first, move after; wrong takes the line out, with optional reasons and Undo;
// later is not a rating; the tally is of automatic acceptance; the arrow-key rules. Made-up lines only.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Judge } from "../parts/Judge.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => {
  sessionStorage.setItem("sosia-key", "test-key");
  document.documentElement.dataset.motion = "reduce";
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.motion;
});

const line = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  pass: 3,
  kind: "role",
  link: `sosia:fact/${id}`,
  name: `Made-up claim ${id}`,
  employer: "Brightwater Made-up Co",
  job: "Made-up job",
  when: "2021",
  sources: 2,
  sourcesList: [
    { link: `sosia:evidence/${id}1`, title: `Made-up paper ${id}`, place: "page 1", passage: `A made-up passage ${id}.` },
    { link: `sosia:evidence/${id}2`, title: `Other made-up paper ${id}`, place: null, passage: null },
  ],
  at: "2026-12-01T10:00:00Z",
  level: "careful",
  ...extra,
});
const hand = (n: number, extra: Record<string, unknown> = {}) => ({
  lines: Array.from({ length: n }, (_, i) => line(i + 1)),
  rated: 0,
  right: 0,
  open: n,
  suggest: null,
  ...extra,
});
const body = (init: RequestInit) => JSON.parse(String(init.body)) as Record<string, unknown>;
const rated = (init: RequestInit, extra: Record<string, unknown> = {}): Reply => {
  const b = body(init);
  return { body: { rating: b.rating, reason: b.reason ?? null, ...extra } };
};

function open(props: Partial<Parameters<typeof Judge>[0]> = {}) {
  const onClose = vi.fn();
  const onOpenSource = vi.fn();
  render(<Judge mirror={false} level="careful" onOpenSource={onOpenSource} onClose={onClose} onSessionEnded={() => {}} {...props} />);
  return { onClose, onOpenSource };
}
const rates = (calls: Array<{ url: URL; init: RequestInit }>) => calls.filter((c) => c.url.pathname === "/api/auto/rate").map((c) => body(c.init));
const card = () => document.getElementById("jg-card")!;

describe("no hand", () => {
  it("says too few to judge yet with 4 open lines", async () => {
    fakeServer({ "/api/auto/judge": { body: hand(0, { open: 4 }) } });
    open();
    expect(await screen.findByRole("heading", { name: "Too few to judge yet" })).toBeTruthy();
    expect(screen.getByText(/Only 4 lines open have been taken in/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Right" })).toBeNull();
  });

  it("says nothing was taken in yet, and when everything is judged", async () => {
    fakeServer({ "/api/auto/judge": { body: hand(0, { open: 0 }) } });
    open();
    expect(await screen.findByRole("heading", { name: "Nothing taken in automatically yet" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Take in automatically" })).toBeTruthy();
  });

  it("says every line is judged when all are rated", async () => {
    fakeServer({ "/api/auto/judge": { body: hand(0, { open: 0, rated: 7, right: 6 }) } });
    open();
    expect(await screen.findByRole("heading", { name: "Every line taken in is judged" })).toBeTruthy();
  });

  it("a failed read says nothing changed and offers Try again", async () => {
    let fail = true;
    fakeServer({ "/api/auto/judge": () => (fail ? { status: 500, body: { error: { code: "internal", message: "No." } } } : { body: hand(5) }) });
    open();
    expect((await screen.findByRole("alert")).textContent).toContain("Nothing changed");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Made-up claim 1")).toBeTruthy();
  });
});

describe("the hand", () => {
  it("shows the claim, the job and the sources, and focuses the card", async () => {
    fakeServer({ "/api/auto/judge": { body: hand(5) } });
    const { onOpenSource } = open();
    expect(await screen.findByRole("heading", { name: "Made-up claim 1" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Card 1 of 5" })).toBeTruthy();
    expect(screen.getByText(/Made-up job · 2021 · Taken in at careful in pass 3/)).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.id).toBe("jg-card"));
    const src = screen.getByRole("button", { name: /Made-up paper 1, page 1/ });
    expect(src.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(src);
    expect(src.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("“A made-up passage 1.”")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Open the paper, Made-up paper 1" }));
    expect(onOpenSource).toHaveBeenCalledWith("sosia:evidence/11", expect.any(HTMLElement));
  });

  it("right saves first, then moves on; an arrow on the card gives the same answer", async () => {
    const { calls } = fakeServer({ "/api/auto/judge": { body: hand(5) }, "/api/auto/rate": (_u, init) => rated(init) });
    open();
    await screen.findByText("Made-up claim 1");
    await userEvent.click(screen.getByRole("button", { name: "Right" }));
    expect(await screen.findByText("Made-up claim 2")).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.id).toBe("jg-card"));
    await userEvent.keyboard("{ArrowRight}");
    expect(await screen.findByText("Made-up claim 3")).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.id).toBe("jg-card"));
    await userEvent.keyboard("{ArrowUp}");
    expect(await screen.findByText("Made-up claim 4")).toBeTruthy();
    expect(rates(calls)).toEqual([
      { id: 1, rating: "right" },
      { id: 2, rating: "right" },
      { id: 3, rating: "not_sure" },
    ]);
  });

  it("arrows do nothing while focus is on a button inside the card", async () => {
    const { calls } = fakeServer({ "/api/auto/judge": { body: hand(5) }, "/api/auto/rate": (_u, init) => rated(init) });
    open();
    await screen.findByText("Made-up claim 1");
    screen.getByRole("button", { name: /Made-up paper 1, page 1/ }).focus();
    await userEvent.keyboard("{ArrowRight}{ArrowLeft}{ArrowDown}");
    expect(rates(calls)).toEqual([]);
    expect(screen.getByRole("heading", { name: "Made-up claim 1" })).toBeTruthy();
  });

  it("wrong says taken out; reasons are optional, arrows move only among them; Undo takes it in again", async () => {
    const { calls } = fakeServer({
      "/api/auto/judge": { body: hand(5) },
      "/api/auto/rate": (_u, init) => rated(init),
      "/api/auto/rate/back": { body: { back: true } },
    });
    open();
    await screen.findByText("Made-up claim 1");
    await waitFor(() => expect(document.activeElement?.id).toBe("jg-card"));
    await userEvent.keyboard("{ArrowLeft}");
    expect(await screen.findByRole("heading", { name: "Taken out." })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.id).toBe("jg-wrong-h"));
    expect(screen.getByRole("button", { name: "Right" }).hasAttribute("disabled")).toBe(true);

    const group = screen.getByRole("radiogroup", { name: "Why it was wrong (optional)" });
    await userEvent.click(within(group).getByRole("radio", { name: "Wrong date" }));
    await waitFor(() => expect(within(group).getByRole("radio", { name: /Wrong date/ }).getAttribute("aria-checked")).toBe("true"));
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement?.getAttribute("data-reason")).toBe("wrong_employer");
    await waitFor(() => expect(within(group).getByRole("radio", { name: /Wrong employer/ }).getAttribute("aria-checked")).toBe("true"));
    // Still on the same card: arrows in the reasons never throw it.
    expect(screen.getByRole("heading", { name: "Made-up claim 1" })).toBeTruthy();
    await waitFor(() =>
      expect(rates(calls)).toEqual([
        { id: 1, rating: "wrong" },
        { id: 1, rating: "wrong", reason: "wrong_date" },
        { id: 1, rating: "wrong", reason: "wrong_employer" },
      ]),
    );

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Taken out." })).toBeNull());
    expect(calls.filter((c) => c.url.pathname === "/api/auto/rate/back").map((c) => body(c.init))).toEqual([{ id: 1 }]);
    expect(document.getElementById("jg-feedback")?.textContent).toBe("Undone. The line is back as before with no rating.");
    expect(screen.getByRole("img", { name: "Card 1 of 5" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.id).toBe("jg-card"));
  });

  it("wrong on a line the owner changed keeps it, with the reason, and Next card moves on", async () => {
    fakeServer({
      "/api/auto/judge": { body: hand(5) },
      "/api/auto/rate": (_u, init) => rated(init, body(init).rating === "wrong" ? { kept: "something was added to it since" } : {}),
    });
    open();
    await screen.findByText("Made-up claim 1");
    await userEvent.click(screen.getByRole("button", { name: "Wrong" }));
    expect(await screen.findByRole("heading", { name: "Kept as you changed it." })).toBeTruthy();
    expect(screen.getAllByText(/stayed on your timeline: something was added to it since/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Next card" }));
    expect(await screen.findByText("Made-up claim 2")).toBeTruthy();
    expect(screen.getByText("Wrong (kept yours)")).toBeTruthy();
  });

  it("Escape closes an open source first, then the reasons", async () => {
    fakeServer({ "/api/auto/judge": { body: hand(5) }, "/api/auto/rate": (_u, init) => rated(init) });
    open();
    await screen.findByText("Made-up claim 1");
    await userEvent.click(screen.getByRole("button", { name: /Made-up paper 1, page 1/ }));
    await userEvent.click(screen.getByRole("button", { name: "Wrong" }));
    await screen.findByRole("heading", { name: "Taken out." });
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByText("“A made-up passage 1.”")).toBeNull();
    expect(screen.getByRole("heading", { name: "Taken out." })).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(await screen.findByText("Made-up claim 2")).toBeTruthy();
  });

  it("Ctrl Z undoes the last rating", async () => {
    const { calls } = fakeServer({
      "/api/auto/judge": { body: hand(5) },
      "/api/auto/rate": (_u, init) => rated(init),
      "/api/auto/rate/back": { body: { back: true } },
    });
    open();
    await screen.findByText("Made-up claim 1");
    await userEvent.click(screen.getByRole("button", { name: "Right" }));
    await screen.findByText("Made-up claim 2");
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(await screen.findByText("Made-up claim 1")).toBeTruthy();
    expect(calls.filter((c) => c.url.pathname === "/api/auto/rate/back").map((c) => body(c.init))).toEqual([{ id: 1 }]);
  });

  it("later saves nothing and is left out of the count", async () => {
    const { calls } = fakeServer({ "/api/auto/judge": { body: hand(5) }, "/api/auto/rate": (_u, init) => rated(init) });
    open();
    await screen.findByText("Made-up claim 1");
    await userEvent.click(screen.getByRole("button", { name: "Later" }));
    await screen.findByText("Made-up claim 2");
    for (let i = 0; i < 4; i++) {
      await userEvent.click(screen.getByRole("button", { name: "Right" }));
      if (i < 3) await screen.findByText(`Made-up claim ${i + 3}`);
    }
    expect(await screen.findByRole("heading", { name: "4 of 4 right" })).toBeTruthy();
    expect(screen.getByText(/1 line put aside/)).toBeTruthy();
    expect(rates(calls).map((r) => r.id)).toEqual([2, 3, 4, 5]);
  });

  it("the end of a hand counts right of rated, says it is not a score of you, and never changes the level", async () => {
    fakeServer({
      "/api/auto/judge": { body: hand(5, { suggest: "careful" }) },
      "/api/auto/rate": (_u, init) => rated(init),
    });
    const { onClose } = open({ level: "wide" });
    await screen.findByText("Made-up claim 1");
    for (const [i, answer] of (["Right", "Right", "Right", "Right", "Wrong"] as const).entries()) {
      await userEvent.click(screen.getByRole("button", { name: answer }));
      if (i < 4) await screen.findByText(`Made-up claim ${i + 2}`);
    }
    await screen.findByRole("heading", { name: "Taken out." });
    await userEvent.click(screen.getByRole("button", { name: "Next card" }));
    expect(await screen.findByRole("heading", { name: "4 of 5 right" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.id).toBe("jg-tally-h"));
    expect(screen.getByText(/not a score of you/)).toBeTruthy();
    expect(await screen.findByText(/stays at Wide. Your ratings so far suggest Careful; only you can change it./)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("a failed save keeps the card, says nothing changed, and Try again saves it", async () => {
    let fail = true;
    const { calls } = fakeServer({
      "/api/auto/judge": { body: hand(5) },
      "/api/auto/rate": (_u, init) => (fail ? { status: 500, body: { error: { code: "internal", message: "No." } } } : rated(init)),
    });
    open();
    await screen.findByText("Made-up claim 1");
    await userEvent.click(screen.getByRole("button", { name: "Right" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Not saved.");
    expect(alert.textContent).toContain("Nothing changed");
    expect(screen.getByRole("heading", { name: "Made-up claim 1" })).toBeTruthy();
    fail = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Made-up claim 2")).toBeTruthy();
    expect(rates(calls)).toHaveLength(2);
  });

  it("a copy of GigRadar reads only: no answers, no throws", async () => {
    const { calls } = fakeServer({ "/api/auto/judge": { body: hand(5) }, "/api/auto/rate": (_u, init) => rated(init) });
    open({ mirror: true });
    await screen.findByText("Made-up claim 1");
    expect(screen.getByRole("region", { name: /A copy of GigRadar/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Right" }).hasAttribute("disabled")).toBe(true);
    card().focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(rates(calls)).toEqual([]);
  });

  it("every answer target is a button of its own and the card is labelled by its claim", async () => {
    fakeServer({ "/api/auto/judge": { body: hand(5) } });
    open();
    await screen.findByText("Made-up claim 1");
    const answers = screen.getByRole("group", { name: "Judge this line" });
    expect(within(answers).getAllByRole("button").map((b) => b.textContent)).toEqual(["Right", "Wrong", "Not sure", "Later"]);
    expect(card().getAttribute("aria-labelledby")).toBe("jg-claim-h");
    expect(card().getAttribute("aria-describedby")).toBe("jg-card-note");
  });
});
