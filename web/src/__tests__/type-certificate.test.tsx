// A certificate the owner types in (rt-103, PANT-4899). Everybody and everything is made up.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { certificateKeep } from "../parts/certificate-form.ts";
import { Record } from "../screens/Record.tsx";
import { fact, fakeServer, type Reply, STATUS } from "./fake-server.ts";

const ADD = "/api/certificate", UNDO = "/api/certificate/undo";
const NUMBER = "OB-4402";
const made = fact(50, "Orderbase Basics 4", { kind: "certification", sources: 1, confirmed: true, version: "4", issuer: "Ledgerline", certificate: { issuer: "Ledgerline", credentialId: NUMBER } } as never);

beforeEach(() => {
  sessionStorage.setItem("sosia-key", "test-key");
  certificateKeep.reset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

const MADE = { link: "sosia:fact/50", suggestion: 7 };

function shown(answer: Reply | (() => Reply | Promise<Reply>) = { body: MADE }, mode: "own" | "mirror" = "own", undone: Reply = { body: {} }) {
  let written = false;
  const server = fakeServer({
    "/api/status": { body: { twin: { ...STATUS, mode } } },
    "/api/themes": { body: [] },
    "/api/facts": () => ({ body: { items: written ? [made] : [], next: null } }),
    [ADD]: async () => {
      const reply = typeof answer === "function" ? await answer() : answer;
      written = (reply.status ?? 200) === 200;
      return reply;
    },
    [UNDO]: () => {
      if ((undone.status ?? 200) === 200) written = false;
      return undone;
    },
  });
  const onSessionEnded = vi.fn();
  const view = render(<Record open={null} view="certificates" onSessionEnded={onSessionEnded} />);
  return { ...server, ...view, onSessionEnded };
}
const button = (name: string) => screen.getByRole("button", { name });
const opener = () => screen.findByRole("button", { name: "Type one in" });
const open = async () => userEvent.click(await opener());
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>("textbox", { name });
const date = (side: "From" | "Until", part: "Year" | "Month" | "Day") => within(screen.getByRole("group", { name: new RegExp(`^${side}`) })).getByRole<HTMLInputElement>("textbox", { name: part });
const sent = (calls: Array<{ url: URL; init: RequestInit }>, path = ADD) => calls.filter((c) => c.init.method === "POST" && c.url.pathname === path).map((c) => JSON.parse(String(c.init.body)));
const heading = (name: string) => screen.findByRole("heading", { name });

describe("Type a certificate", () => {
  it("opens with every field empty, the heading focused, and says what is optional", async () => {
    shown();
    await screen.findByRole("heading", { name: "No certificates to show" });
    await open();
    expect(document.activeElement).toBe(await heading("Type a certificate"));
    expect(screen.getAllByRole<HTMLInputElement>("textbox").map((i) => i.value)).toEqual(Array(10).fill(""));
    expect(box(/^Given by — if you know it/)).toBeTruthy();
    expect(box(/^Name \(needed\)/).required).toBe(true);
    expect(button("Type one in").getAttribute("aria-expanded")).toBe("true");
  });

  it("sends only the name when only the name is typed, and the receipt says the rest is not on file", async () => {
    const { calls } = shown();
    await open();
    await userEvent.type(box(/^Name/), "  Orderbase Basics {Enter}");
    const receipt = await heading("Orderbase Basics 4 is on file.");
    await waitFor(() => expect(document.activeElement).toBe(receipt));
    expect(sent(calls)).toEqual([{ name: "Orderbase Basics" }]);
    expect(screen.getByText("your own word")).toBeTruthy();
    expect(screen.getByText("Your yes", { selector: ".mark" })).toBeTruthy();
    const dd = [...receipt.closest("section")!.querySelectorAll("dd")].map((d) => d.textContent);
    expect(dd).toEqual(["not on file", "4", "not on file", "not on file"]);
    // The list has read again.
    expect(await screen.findByRole("button", { name: "Orderbase Basics 4" })).toBeTruthy();
  });

  it("sends a year, a month or a day as far as it is typed, and never shows the number again", async () => {
    const { calls, container } = shown();
    await open();
    await userEvent.type(box(/^Name/), "Orderbase Basics");
    await userEvent.type(box(/^Given by/), "Ledgerline");
    await userEvent.type(box(/^Version/), "4");
    await userEvent.type(date("From", "Year"), "2011");
    await userEvent.type(date("Until", "Year"), "2014");
    await userEvent.type(date("Until", "Month"), "6");
    await userEvent.type(date("Until", "Day"), "3");
    await userEvent.type(box(/^Number/), NUMBER);
    await userEvent.click(button("Save"));
    await heading("Orderbase Basics 4 is on file.");
    expect(sent(calls)).toEqual([{ name: "Orderbase Basics", issuer: "Ledgerline", version: "4", from: "2011", to: "2014-06-03", credentialId: NUMBER }]);
    expect(container.textContent).not.toContain(NUMBER);
    expect(location.href).not.toContain(NUMBER);
    await open();
    expect(box(/^Number/).value).toBe("");
  });

  it.each([
    [{ "From Year": "20111" }, "From", "Year", "Use four digits, like 2011."],
    [{ "From Month": "3" }, "From", "Year", "Give the year too, or leave this date empty."],
    [{ "From Year": "2011", "From Day": "4" }, "From", "Month", "Give the month too, or leave the day empty."],
    [{ "Until Year": "2011", "Until Month": "13" }, "Until", "Month", "A month is a number from 1 to 12."],
    [{ "Until Year": "2011", "Until Month": "2", "Until Day": "30" }, "Until", "Day", "That month has no such day."],
    [{ "From Year": "2012", "Until Year": "2011" }, "Until", "Year", "Until is before From."],
  ] as const)("says what a field takes and sends nothing: %o", async (typed, side, part, words) => {
    const { calls } = shown();
    await open();
    await userEvent.type(box(/^Name/), "Orderbase Basics");
    for (const [key, value] of Object.entries(typed)) {
      const [s, p] = key.split(" ") as ["From", "Year"];
      await userEvent.type(date(s, p), value as string);
    }
    await userEvent.click(button("Save"));
    const field = date(side, part);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field);
    expect(document.getElementById(field.getAttribute("aria-describedby")!)!.textContent).toBe(words);
    expect(screen.getByRole("alert").textContent).toContain("Nothing was saved, and everything you typed is still here.");
    for (const [key, value] of Object.entries(typed)) {
      const [s, p] = key.split(" ") as ["From", "Year"];
      expect(date(s, p).value).toBe(value);
    }
    expect(sent(calls)).toEqual([]);
  });

  it("names the field in the line above, as drawn", async () => {
    shown();
    await open();
    await userEvent.type(box(/^Name/), "Orderbase Basics");
    await userEvent.type(date("From", "Year"), "20111");
    await userEvent.click(button("Save"));
    expect(screen.getByRole("alert").textContent).toBe("Not saved. Check the year under From — use four digits, like 2011. Nothing was saved, and everything you typed is still here.");
  });

  it("asks for a name", async () => {
    const { calls } = shown();
    await open();
    await userEvent.click(button("Save"));
    expect(document.activeElement).toBe(box(/^Name/));
    expect(screen.getByRole("alert").textContent).toContain("A certificate needs a name.");
    expect(sent(calls)).toEqual([]);
  });

  it("keeps what was typed when it is not saved, says no word of the other side's, and tries again", async () => {
    let times = 0;
    shown(() => (++times === 1 ? { status: 409, body: { error: { code: "busy", message: `Busy with ${NUMBER}` } } } : { body: MADE }));
    await open();
    await userEvent.type(box(/^Name/), "Orderbase Basics");
    await userEvent.type(box(/^Number/), NUMBER);
    await userEvent.click(button("Save"));
    expect((await screen.findByRole("alert")).textContent).toBe("Not saved. Sosia could not save that. Your twin did not change, and what you typed is still here.");
    expect(box(/^Name/).value).toBe("Orderbase Basics");
    expect(box(/^Number/).value).toBe(NUMBER);
    await userEvent.click(button("Try again"));
    await heading("Orderbase Basics 4 is on file.");
  });

  it("says one on file already, with Open it, and another date is one change away", async () => {
    shown({ status: 409, body: { error: { code: "exists", message: "x" }, link: "sosia:fact/50" } });
    await open();
    await userEvent.type(box(/^Name/), "Orderbase Basics");
    await userEvent.type(box(/^Version/), "4");
    await userEvent.click(button("Save"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("This one is on file already. Orderbase Basics 4 is already in your record.Open itThis is another oneChange date or number");
    expect(document.activeElement).toBe(button("Open it"));
    await userEvent.click(button("Change date or number"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(date("From", "Year"));
    expect(box(/^Name/).value).toBe("Orderbase Basics");
  });

  it("saves it as another one with what was typed, and the receipt has the focus", async () => {
    let times = 0;
    const { calls } = shown(() => (++times === 1 ? { status: 409, body: { error: { code: "exists", message: "x" }, link: "sosia:fact/12" } } : { body: MADE }));
    await open();
    await userEvent.type(box(/^Name/), "Orderbase Basics");
    await userEvent.type(box(/^Number/), `${NUMBER}{Enter}`);
    await userEvent.click(await screen.findByRole("button", { name: "This is another one" }));
    const receipt = await heading("Orderbase Basics 4 is on file.");
    await waitFor(() => expect(document.activeElement).toBe(receipt));
    expect(sent(calls)).toEqual([{ name: "Orderbase Basics", credentialId: NUMBER }, { name: "Orderbase Basics", credentialId: NUMBER, another: true }]);
  });

  it("puts the answer away once something else is typed, so that another one is never said of it", async () => {
    shown({ status: 409, body: { error: { code: "exists", message: "x" }, link: "sosia:fact/12" } });
    await open();
    await userEvent.type(box(/^Name/), "Orderbase Basics{Enter}");
    await screen.findByRole("button", { name: "This is another one" });
    await userEvent.type(box(/^Name/), "!");
    expect(screen.queryByRole("button", { name: "This is another one" })).toBeNull();
  });

  const save = async () => {
    await open();
    await userEvent.type(box(/^Name/), "Orderbase Basics{Enter}");
    await heading("Orderbase Basics 4 is on file.");
  };

  it("takes it back with Undo, says so with the focus, and the list no longer has it", async () => {
    const { calls } = shown();
    await save();
    await userEvent.click(button("Undo"));
    const gone = await heading("Removed. Orderbase Basics 4 is no longer on file.");
    await waitFor(() => expect(document.activeElement).toBe(gone));
    expect(sent(calls, UNDO)).toEqual([MADE]);
    expect(await screen.findByRole("heading", { name: "No certificates to show" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Open it" })).toBeNull();
  });

  it.each([
    [{ status: 409, body: { error: { code: "decided", message: `no ${NUMBER}` } } }, "Undo refused. Something that came later rests on this certificate, so it stays. Your twin did not change."],
    [{ status: 404, body: { error: { code: "not_found", message: "x" } } }, "Not undone. This certificate is not on file any more. Nothing was changed."],
    [{ status: 409, body: { error: { code: "busy", message: "x" } } }, "Not undone. Your twin did not change. Try again."],
  ])("keeps the receipt and says why where Undo does not go through", async (reply, words) => {
    shown(undefined, "own", reply);
    await save();
    await userEvent.click(button("Undo"));
    expect((await screen.findByRole("alert")).textContent).toBe(words);
    expect(screen.getByRole("heading", { name: "Orderbase Basics 4 is on file." })).toBeTruthy();
    expect(button("Undo")).toBeTruthy();
  });

  it("keeps what was typed over Escape and over leaving Record, and Cancel drops it", async () => {
    const first = shown();
    await open();
    await userEvent.type(box(/^Name/), "Orderbase Basics");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("heading", { name: "Type a certificate" })).toBeNull();
    expect(document.activeElement).toBe(button("Type one in"));
    await open();
    first.unmount();
    render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
    await opener();
    expect(box(/^Name/).value).toBe("Orderbase Basics");
    await userEvent.click(button("Cancel"));
    await open();
    expect(box(/^Name/).value).toBe("");
  });

  it("finishes a save that was on its way while Record was left", async () => {
    let answer!: (r: Reply) => void;
    const { unmount, calls } = shown(() => new Promise<Reply>((done) => (answer = done)));
    await open();
    await userEvent.type(box(/^Name/), "Orderbase Basics{Enter}");
    expect(button("Saving…").getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(button("Saving…"));
    unmount();
    await act(async () => answer({ body: MADE }));
    render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
    expect(await screen.findByRole("heading", { name: /is on file\.$/ })).toBeTruthy();
    expect(sent(calls)).toHaveLength(1);
  });

  it("says when the window was closed from elsewhere", async () => {
    const { onSessionEnded } = shown({ status: 401, body: { error: { code: "session_ended", message: "x" } } });
    await open();
    await userEvent.type(box(/^Name/), "Orderbase Basics{Enter}");
    await waitFor(() => expect(onSessionEnded).toHaveBeenCalled());
  });

  it("opens in a copy of GigRadar and says why it cannot write", async () => {
    shown(undefined, "mirror");
    await open();
    expect(screen.getByText("This twin is a copy of what GigRadar holds, so you can open everything here and change nothing.")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    // The field is open like every field on a copy: what stands in it stays when the records change hands (rt-87).
    expect(box(/^Name/).disabled).toBe(false);
  });
});
