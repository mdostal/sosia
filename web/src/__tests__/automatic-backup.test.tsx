// rt-14: Settings state comes from a synthetic server, never a real twin.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AutomaticBackups } from "../screens/settings/YourRecords.tsx";
import { fakeServer } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => vi.unstubAllGlobals());

it("shows the last checked backup and saves an owner-chosen folder", async () => {
  let state = { destination: "/made-up/backups", lastSuccess: "2026-06-01T12:00:00.000Z", lastFile: "/made-up/backups/copy.sosia", error: null };
  const { calls } = fakeServer({ "/api/backup/automatic": (_url, init) => {
    if (init.method === "PUT") state = { ...state, ...JSON.parse(String(init.body)) };
    return { body: state };
  } });
  render(<AutomaticBackups onSessionEnded={() => {}} />);
  expect(screen.getByRole("heading", { name: "Automatic backups" })).toBeTruthy();
  expect(await screen.findByText(/Last checked backup:/)).toBeTruthy();
  expect(screen.getByText(/June 1, 2026/)).toBeTruthy();
  const folder = screen.getByRole("textbox", { name: "Backup folder" });
  expect((folder as HTMLInputElement).value).toBe("/made-up/backups");
  await userEvent.clear(folder);
  await userEvent.type(folder, "/made-up/other-disk");
  await userEvent.click(screen.getByRole("button", { name: "Use backup folder" }));
  expect(state.destination).toBe("/made-up/other-disk");
  const saved = calls.find(call => call.init.method === "PUT")!;
  expect(JSON.parse(String(saved.init.body))).toEqual({ destination: "/made-up/other-disk" });
  expect(new Headers(saved.init.headers).get("Authorization")).toBe("Bearer test-key");
});

it("shows backup failures while retaining the last successful date", async () => {
  fakeServer({ "/api/backup/automatic": { body: {
    destination: "/made-up/backups", lastSuccess: "2026-06-01T12:00:00.000Z", lastFile: "/made-up/backups/good.sosia", error: "No space left on the backup disk.",
  } } });
  render(<AutomaticBackups onSessionEnded={() => {}} />);
  expect((await screen.findByRole("alert")).textContent).toContain("No space left on the backup disk.");
  expect(screen.getByText(/June 1, 2026/)).toBeTruthy();
});


it("shows a plain privacy notice without marking a successful backup as failed", async () => {
  const warning = "This disk cannot keep backup files private from other users.";
  fakeServer({ "/api/backup/automatic": { body: {
    destination: "/made-up/disk/Sosia backups", lastSuccess: "2026-06-01T12:00:00.000Z", lastFile: "/made-up/disk/Sosia backups/good.sosia", error: null, warning,
  } } });
  render(<AutomaticBackups onSessionEnded={() => {}} />);
  expect(await screen.findByText(warning)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText(/June 1, 2026/)).toBeTruthy();
});
