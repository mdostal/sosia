import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { Recording } from "../screens/Recording.tsx";
import { Add } from "../screens/Add.tsx";
import { fakeServer } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

it("shows twenty readable passages, expands, and claims only the selected passage", async () => {
  const turns = Array.from({ length: 45 }, (_, i) => ({
    link: `sosia:recording/12#turn=${i}`, at: `0:${String(i).padStart(2, "0")}`,
    speaker: `Voice ${i + 1}`, owner: false, text: `Made-up pottery passage ${i + 1}`,
  }));
  const { calls } = fakeServer({
    "/api/recordings/12": () => ({ body: { link: "sosia:recording/12", source: "transcript", date: "2026-06-01", title: "Pottery", held: "owner's voice not named", localMedia: true, turns } }),
    "/api/recordings/12/speaker": (_url, init) => {
      const { speaker } = JSON.parse(String(init.body));
      turns.find(t => t.speaker === speaker)!.owner = true;
      return { body: {} };
    },
  });
  render(<Recording id={12} turn={null} onSessionEnded={() => {}} />);
  const list = await screen.findByRole("list", { name: "What was said" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(20);
  expect(calls.filter(c => c.init.method === "POST")).toHaveLength(0);
  const first = within(list).getAllByRole("listitem")[0]!;
  expect(first.textContent).toContain("Made-up pottery passage 1");
  await userEvent.click(within(first).getByRole("button", { name: "That is me" }));
  expect(await screen.findByRole("button", { name: "That is not me" })).toBeTruthy();
  expect(turns.filter(t => t.owner)).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Show more" }));
  expect(within(list).getAllByRole("listitem")).toHaveLength(40);
});

it("Add links to a local recording without hundreds of voice buttons", async () => {
  fakeServer({
    "/api/intake": { body: { folders: [], refuse: [] } },
    "/api/intake/status": { body: { running: false, report: null, error: null } },
    "/api/added": { body: { items: [{
      kind: "recording", id: 12, link: "sosia:recording/12", name: "Made-up pottery",
      addedAt: "2026-06-01", held: "owner's voice not named", heldByOwner: false, released: false, onTheMap: [],
      speakers: Array.from({ length: 1500 }, (_, i) => ({ name: `Voice ${i + 1}`, owner: false, atSeconds: i })),
    }] } },
  });
  render(<Add onSessionEnded={() => {}} />);
  expect(await screen.findByRole("link", { name: "Read the passages and choose your voice" })).toBeTruthy();
  expect(screen.queryAllByRole("button", { name: /that is me/i })).toHaveLength(0);
});
