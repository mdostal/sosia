import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "../api.ts";
import { DraftPairs } from "../parts/DraftPairs.tsx";
import { Neighbours } from "../screens/Neighbours.tsx";
import { fakeServer } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());
const ended = (error: unknown) => error instanceof ApiError ? error.message : "Could not load edits.";
const pair = { id: "made-up-pair", neighbour: "Reed", draft: "<script>draft</script>", approved: "**edited words**", link: "javascript:alert(1)", model: "Made-up model", side: "Studio", state: "ask" as "ask" | "own" | "held" };

it("requires separate learning consent, renders supplied words as plain text and holds edits out", async () => {
  const user = userEvent.setup();
  let current = { ...pair };
  const { calls } = fakeServer({
    "/api/neighbour-drafts": () => ({ body: { pairs: [current] } }),
    "/api/neighbour-drafts/made-up-pair": (_url, init) => {
      current = { ...current, state: JSON.parse(String(init.body)).decision === "yes" ? "own" : "held" };
      return { body: {} };
    },
  });
  const { container } = render(<DraftPairs ended={ended} />);
  expect(await screen.findByText("Reed reports that you approved these words.")).toBeTruthy();
  expect(screen.getByText(/Waiting for your permission/)).toBeTruthy();
  expect(screen.getByText(pair.draft)).toBeTruthy();
  expect(screen.getByText(pair.approved)).toBeTruthy();
  expect(container.querySelector("script, a")).toBeNull();
  expect(calls.some(c => c.init.method === "POST")).toBe(false);
  await user.click(screen.getByRole("button", { name: "Yes, learn from this edit" }));
  await screen.findAllByText("You allowed learning from this edit.");
  await user.click(screen.getByRole("button", { name: "No, hold it out" }));
  expect(await screen.findByText("Held out of learning.")).toBeTruthy();
  expect(calls.filter(c => c.init.method === "POST").map(c => JSON.parse(String(c.init.body)))).toEqual([{ decision: "yes" }, { decision: "no" }]);
});

it("explains backup and trained model limits before forgetting", async () => {
  const user = userEvent.setup();
  let pairs = [pair];
  const { calls } = fakeServer({
    "/api/neighbour-drafts": () => ({ body: { pairs } }),
    "/api/neighbour-drafts/made-up-pair": () => { pairs = []; return { body: {} }; },
  });
  render(<DraftPairs ended={ended} />);
  await user.click(await screen.findByRole("button", { name: "Forget this pair" }));
  expect(screen.getByText(/accessible backups.*retraining/)).toBeTruthy();
  expect(calls.some(c => c.init.method === "DELETE")).toBe(false);
  await user.click(screen.getByRole("button", { name: "Forget this pair for good" }));
  expect(await screen.findByText("No draft edits waiting.")).toBeTruthy();
  expect(calls.filter(c => c.init.method === "DELETE")).toHaveLength(1);
});

it("names a damaged copy and forgets the pair everywhere else when told to", async () => {
  const user = userEvent.setup(), file = "backups/one.sosia";
  let pairs = [pair];
  const { calls } = fakeServer({
    "/api/neighbour-drafts": () => ({ body: { pairs } }),
    "/api/neighbour-drafts/made-up-pair": { status: 409, body: { error: { code: "damaged_copy", message: "no" }, files: [file] } },
    "/api/forget": () => { pairs = []; return { body: { forgotten: true, goes: { copiesLeft: [file] } } }; },
  });
  render(<DraftPairs ended={ended} />);
  await user.click(await screen.findByRole("button", { name: "Forget this pair" }));
  await user.click(screen.getByRole("button", { name: "Forget this pair for good" }));
  await user.click(await screen.findByRole("button", { name: "Forget it everywhere else, leave that copy" }));
  expect(await screen.findByText(/The pair was forgotten\. Not forgotten in backups\/one\.sosia/)).toBeTruthy();
  expect(JSON.parse(String(calls.find((c) => c.url.pathname === "/api/forget")!.init.body))).toEqual({ link: "sosia:draft/made-up-pair", leave: [file] });
});

it("keeps draft sharing off by default in Connections", async () => {
  fakeServer({
    "/api/neighbours": { body: { names: false, neighbours: [] } },
    "/api/neighbour-drafts": { body: { pairs: [] } },
  });
  render(<Neighbours onSessionEnded={() => {}} />);
  const form = await screen.findByRole("form", { name: "Add a neighbour" });
  expect((within(form).getByRole("checkbox", { name: /Reply drafts/ }) as HTMLInputElement).checked).toBe(false);
  expect(await screen.findByRole("region", { name: "Draft edits from neighbours" })).toBeTruthy();
});

it("reports failed learning consent without claiming success", async () => {
  fakeServer({
    "/api/neighbour-drafts": { body: { pairs: [pair] } },
    "/api/neighbour-drafts/made-up-pair": { status: 403, body: { error: { code: "forbidden", message: "Owner permission required." } } },
  });
  render(<DraftPairs ended={ended} />);
  await userEvent.click(await screen.findByRole("button", { name: "Yes, learn from this edit" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Owner permission required.");
  expect(screen.getByText(/Waiting for your permission/)).toBeTruthy();
});
