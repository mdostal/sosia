// Review by talking (story so-05). Every skill and answer is made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Review } from "../parts/Review.tsx";
import { fakeServer } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const NAMES = ["Brazing", "Fortran", "Laser cutting"];
const item = (name: string, i: number) => ({ kind: "skill", name, ids: [i + 1], suggested: ["advanced"], passages: [] });
const TALK = { asks: "level", question: `How good are you at each of these? ${NAMES.join(", ")}.`, items: NAMES.map(item), skip: 0, talks: 1, left: 3 };
const READ = {
  answer: "Brazing expert, Fortran basic. Laser cutting, not sure.",
  store: [
    { kind: "skill", name: "Brazing", ids: [1], level: "expert" },
    { kind: "skill", name: "Fortran", ids: [2], level: "entry" },
  ],
  unclear: [{ kind: "skill", name: "Laser cutting", ids: [3], reason: "The answer was not clear about it." }],
  said: "I will store: Brazing at expert level; Fortran at entry level. Still waiting: Laser cutting.",
  token: "a".repeat(64),
};

describe("review by talking", () => {
  it("reads the answer back first, and stores only on the yes to it", async () => {
    const posts: unknown[] = [];
    fakeServer({
      "/api/review": (_url, init) => {
        if (init.method !== "POST") return { body: { talk: TALK } };
        const body = JSON.parse(String(init.body)) as { yes?: string };
        posts.push(body);
        return body.yes ? { body: { stored: { yes: [{}, {}], no: [] }, talk: { ...TALK, items: [item("Laser cutting", 2)], left: 1 } } } : { body: { readBack: READ } };
      },
    });
    render(<Review onSessionEnded={() => {}} />);
    const region = await screen.findByRole("region", { name: "What waits for you" });
    for (const name of NAMES) expect(within(region).getByText(name)).toBeTruthy();

    await userEvent.type(screen.getByLabelText("In your own words"), READ.answer);
    await userEvent.click(screen.getByRole("button", { name: "Read it back" }));
    expect(await screen.findByText(READ.said)).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Will be stored" })).getAllByRole("listitem")).toHaveLength(2);
    expect(within(screen.getByRole("list", { name: "Stays waiting" })).getByText(/Laser cutting/)).toBeTruthy();
    // The read-back wrote nothing: the one POST carried no yes.
    expect(posts).toEqual([{ answer: READ.answer }]);

    await userEvent.click(screen.getByRole("button", { name: "Yes, store this" }));
    expect(await screen.findByText(/Stored\. 2 suggestions were settled/)).toBeTruthy();
    expect(posts[1]).toEqual({ answer: READ.answer, yes: READ.token });
    expect(screen.getByText("One question waits.", { exact: false })).toBeTruthy();
  });

  it("an answer that read back as nothing offers no yes", async () => {
    fakeServer({
      "/api/review": (_url, init) => (init.method === "POST" ? { body: { readBack: { ...READ, store: [], unclear: NAMES.map((name, i) => ({ ...item(name, i), reason: "The answer did not say." })), said: "Nothing to store yet; everything keeps waiting." } } } : { body: { talk: TALK } }),
    });
    render(<Review onSessionEnded={() => {}} />);
    await userEvent.type(await screen.findByLabelText("In your own words"), "later");
    await userEvent.click(screen.getByRole("button", { name: "Read it back" }));
    expect(await screen.findByText("Nothing to store yet; everything keeps waiting.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Yes, store this" })).toBeNull();
  });

  it("shows nothing when nothing waits, or on a mirror", async () => {
    const { calls } = fakeServer({ "/api/review": { body: { talk: null, mirror: true } } });
    const { container } = render(<Review onSessionEnded={() => {}} />);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(container.textContent).toBe("");
  });

  it("a read-back that changed stores nothing and says so", async () => {
    fakeServer({
      "/api/review": (_url, init) => {
        if (init.method !== "POST") return { body: { talk: TALK } };
        const body = JSON.parse(String(init.body)) as { yes?: string };
        return body.yes ? { status: 409, body: { error: { code: "changed", message: "The read-back changed since it was shown; nothing was stored." } } } : { body: { readBack: READ } };
      },
    });
    render(<Review onSessionEnded={() => {}} />);
    await userEvent.type(await screen.findByLabelText("In your own words"), READ.answer);
    await userEvent.click(screen.getByRole("button", { name: "Read it back" }));
    await userEvent.click(await screen.findByRole("button", { name: "Yes, store this" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/nothing was stored/);
    expect(screen.getByRole("button", { name: "Read it back" })).toBeTruthy();
  });
});
