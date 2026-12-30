// What waits on the owner's website (ap-31), in the window. Every person is made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FromWebsite } from "../parts/FromWebsite.tsx";
import { fakeServer, type Reply } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

const Q = "11111111-1111-4111-8111-111111111111";
const M = "22222222-2222-4222-8222-222222222222";
const WAITING = {
  questions: [{ id: Q, chat: "c", question: "Do you fire wood kilns?", at: "2026-07-02T12:00:00Z" }],
  messages: [{ id: M, chat: null, name: "Sam Ashby", reach: "sam@example.invalid", text: "A mug order?", at: "2026-07-02T13:00:00Z" }],
};

describe("From your website", () => {
  it("links the site with its token, which is never shown again", async () => {
    let linked = false;
    const { calls } = fakeServer({
      "/api/site": (_u, init): Reply => {
        if (init.method === "PUT") linked = true;
        return { body: { site: linked ? { address: "https://ask.example.org", token: true } : null } };
      },
      "/api/site/waiting": { body: { questions: [], messages: [] } },
    });
    render(<FromWebsite onSessionEnded={() => {}} />);
    await userEvent.type(await screen.findByLabelText("Your website's address"), "https://ask.example.org");
    await userEvent.type(screen.getByLabelText("Owner token from site.json"), "t".repeat(40));
    await userEvent.click(screen.getByRole("button", { name: "Link my website" }));
    expect(await screen.findByText(/Nothing waits there/)).toBeTruthy();
    const put = calls.find((c) => c.init.method === "PUT")!;
    expect(JSON.parse(String(put.init.body))).toEqual({ address: "https://ask.example.org", token: "t".repeat(40) });
    expect(document.body.textContent).not.toContain("t".repeat(40));
  });

  it("shows the questions and messages that wait, and deletes one on the site when the owner is done", async () => {
    const { calls } = fakeServer({
      "/api/site": { body: { site: { address: "https://ask.example.org", token: true } } },
      "/api/site/waiting": { body: WAITING },
      [`/api/site/waiting/question/${Q}`]: { body: { removed: true } },
    });
    render(<FromWebsite onSessionEnded={() => {}} />);
    const questions = await screen.findByRole("list", { name: "Questions your twin could not answer" });
    expect(within(questions).getByText("“Do you fire wood kilns?”")).toBeTruthy();
    const messages = screen.getByRole("list", { name: "Messages from visitors" });
    expect(within(messages).getByText("Sam Ashby wrote")).toBeTruthy();
    expect(within(messages).getByText(/sam@example.invalid/)).toBeTruthy();
    await userEvent.click(within(questions).getByRole("button", { name: "Done with it" }));
    expect(calls.some((c) => c.init.method === "DELETE" && c.url.pathname === `/api/site/waiting/question/${Q}`)).toBe(true);
    expect(await screen.findByText("The question is deleted from your website.")).toBeTruthy();
  });

  it("says why when the website does not answer", async () => {
    fakeServer({
      "/api/site": { body: { site: { address: "https://ask.example.org", token: true } } },
      "/api/site/waiting": { status: 502, body: { error: { code: "site", message: "Your website did not answer. Is the site running?" } } },
    });
    render(<FromWebsite onSessionEnded={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/did not answer/);
    expect(screen.getByRole("button", { name: "Ask again" })).toBeTruthy();
  });
});
