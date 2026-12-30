import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Desktop } from "../parts/Desktop.tsx";
import { fakeServer } from "./fake-server.ts";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("offers selection on first run and hides unsupported settings", async () => {
  fakeServer({ "/api/desktop": { body: { home: "/example", login: false } } });
  const ui = render(<Desktop first />);
  expect(await screen.findByText("Use a twin on this computer")).toBeTruthy();
  ui.rerender(<Desktop />);
  expect(screen.getByRole("switch", { name: "Start at login" })).toBeTruthy();
  expect(screen.getAllByRole("switch")).toHaveLength(1);
  expect(screen.queryByText("Add to app menu")).toBeNull();
});
