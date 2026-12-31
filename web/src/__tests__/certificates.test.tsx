// rt-16: made-up credentials only, no real twin.
import userEvent from "@testing-library/user-event";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Record } from "../screens/Record.tsx";
import { Timeline } from "../screens/Timeline.tsx";
import { fakeServer, fact, STATUS } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => { vi.unstubAllGlobals(); history.replaceState(null, "", "/"); });
const proof = { proof: 1, proofMeans: "on a profile or in a document", answer: "not proven yet" };
const earned = fact(91, "Kiln Safety Certificate", { ...proof, kind: "certification", validFrom: "2019", validTo: "2022", certificate: { issuer: "Ember Guild", credentialId: "EG-12" } });
const undated = fact(92, "Glaze Chemistry Certificate", { ...proof, kind: "certification" });
function server() {
  return fakeServer({
    "/api/status": { body: { twin: STATUS } },
    "/api/themes": { body: [] },
    "/api/facts": (url) => ({ body: { items: url.searchParams.get("kind") === "certification" ? [earned, undated] : [], next: null } }),
  });
}
it("Record has Certificates with giver, number, earned date and expiry, preserving unknowns", async () => {
  server();
  render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
  const table = await screen.findByRole("table", { name: "Certificates" });
  expect(screen.getByRole("button", { name: "Certificates" })).toBeTruthy();
  expect(within(table).getByText("Ember Guild")).toBeTruthy();
  expect(within(table).getByText("EG-12")).toBeTruthy();
  expect(within(table).getByText("Earned 2019; expiry 2022")).toBeTruthy();
  expect(within(table).getByText("Earned date not on file; expiry not on file")).toBeTruthy();
});
it("Timeline draws a certificate at earning, never a bar to expiry, and leaves undated certificates unplaced", async () => {
  server();
  const { container } = render(<Timeline at={null} onSessionEnded={() => {}} />);
  await screen.findAllByText("Kiln Safety Certificate");
  const point = container.querySelector("circle.job");
  expect(point).toBeTruthy();
  expect(point?.parentElement?.querySelector("title")?.textContent).toBe("Kiln Safety Certificate, earned 2019; expiry 2022");
  expect(container.querySelector("rect.job")).toBeNull();
  expect(screen.getByText(/Glaze Chemistry Certificate/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Months" }));
  expect(container.querySelector("circle.job")).toBeNull();
});
