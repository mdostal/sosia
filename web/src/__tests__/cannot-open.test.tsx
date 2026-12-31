// A twin that is there but does not open is never "no twin" (rt-40a): every
// screen gives the server's plain sentence, and Home never starts first run.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Add } from "../screens/Add.tsx";
import { Home } from "../screens/Home.tsx";
import { SkillMap } from "../screens/Map.tsx";
import { Record } from "../screens/Record.tsx";
import { Recording } from "../screens/Recording.tsx";
import { Timeline } from "../screens/Timeline.tsx";
import { Waiting } from "../screens/Waiting.tsx";
import { fakeServer } from "./fake-server.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROOM = "The upgrade needs 12.0 MB of free room and found 3.1 MB; nothing was changed.";
const SCREENS = { Home, SkillMap, Record, Timeline, Waiting, Add } as unknown as Record<string, React.ComponentType<{ onSessionEnded: () => void }>>;

describe.each(Object.entries(SCREENS))("%s", (_name, Screen) => {
  it.each([
    ["no_room", ROOM],
    ["in_use", "Something else has the twin open; close it and try again. Nothing was changed."],
    ["not_upgraded", "This twin is from an older Sosia and could not be upgraded."],
    ["unreadable", "Sosia could not open the twin."],
  ])("says why for %s", async (code, message) => {
    const reply = { status: 409, body: { error: { code, message } } };
    fakeServer({ "/api/status": reply, "/api/added": reply });
    render(<Screen onSessionEnded={() => {}} />);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByText("No twin yet")).toBeNull();
    expect(screen.queryByLabelText("What are you called?")).toBeNull();
  });
});

it.each(Object.entries(SCREENS).filter(([name]) => name !== "Add"))("%s: an upgrade that runs elsewhere is not an empty folder either", async (_name, Screen) => {
  fakeServer({ "/api/status": { body: { twin: null, busy: { what: "upgrade", since: "2026-01-01T00:00:00Z" } } } });
  render(<Screen onSessionEnded={() => {}} />);
  expect(await screen.findByText(/Another part of Sosia is using the twin/)).toBeTruthy();
  expect(screen.queryByText("No twin yet")).toBeNull();
  expect(screen.queryByLabelText("What are you called?")).toBeNull();
});

it("a recording says why too, and keeps its own words for one that is not on file", async () => {
  fakeServer({ "/api/recordings/3": { status: 409, body: { error: { code: "no_room", message: ROOM } } } });
  render(<Recording id={3} turn={null} onSessionEnded={() => {}} />);
  expect(await screen.findByText(ROOM)).toBeTruthy();
  cleanup();
  fakeServer({});
  render(<Recording id={3} turn={null} onSessionEnded={() => {}} />);
  expect(await screen.findByText(/That recording is not on file/)).toBeTruthy();
});
