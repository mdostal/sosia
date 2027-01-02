// rt-16: made-up credentials only, no real twin.
import userEvent from "@testing-library/user-event";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Record } from "../screens/Record.tsx";
import { SourcePanel } from "../parts/SourcePanel.tsx";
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
    "/api/spans": {
      body: {
        rows: [],
        undrawn: 0,
        held: 0,
        trays: {
          undated: [{ link: "sosia:fact/92", kind: "certification", name: "Glaze Chemistry Certificate", why: "no date in any source" }],
          untied: [],
          projectsFromRepositories: [],
        },
      },
    },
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
function setWide(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((q: string) => ({
      matches: q.includes("min-width: 1100px") || q.includes("hover: hover") ? matches : false,
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })),
  );
}

it("Timeline draws a certificate at earning, never a bar to expiry, and leaves undated certificates unplaced", async () => {
  setWide(true);
  server();
  const { container } = render(<Timeline at={null} onSessionEnded={() => {}} />);
  await screen.findAllByText("Kiln Safety Certificate");
  const point = container.querySelector(".tl-pt");
  expect(point).toBeTruthy();
  const btn = point!.closest("button")!;
  expect(btn.getAttribute("aria-label")).toMatch(/Kiln Safety Certificate.*2019.*2022/i);
  expect(container.querySelector(".tl-bar-solid")).toBeNull();
  await userEvent.click(await screen.findByRole("button", { name: /Work without dates/ }));
  expect(screen.getByText("Glaze Chemistry Certificate")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Months" }));
  expect(container.querySelector(".tl-pt")).toBeNull();
});

it("a skill shows its linked certificate on its opened page in Record and in SourcePanel", async () => {
  const certificates = [{ link: "sosia:fact/91", name: earned.name, issuer: "Ember Guild", validFrom: "2019", validTo: "2022" }];
  fakeServer({
    "/api/status": { body: { twin: STATUS } },
    "/api/facts": { body: { items: [fact(95, "Kiln safety", { ...proof, certificates, fresh: { score: null } })], next: null } },
    "/api/opened/95": {
      body: {
        fact: { id: 95, link: "sosia:fact/95", kind: "skill", name: "Kiln safety", from: null, to: null, state: "waits", takenIn: false },
        groups: [],
        numbered: [],
        held: 0,
      },
    },
  });
  const record = render(<Record open={null} view="skills" onSessionEnded={() => {}} />);
  await userEvent.click(await screen.findByRole("button", { name: /Kiln safety/ }));
  expect(await screen.findByText(/ran out in 2022/)).toBeTruthy();
  expect(screen.getByText(/Ember Guild/)).toBeTruthy();
  record.unmount();
  fakeServer({ "/api/open": { body: { link: "sosia:fact/95", fact: { node: { id: 95, kind: "skill", name: "Kiln safety", summary: null }, evidence: [], certificates } } } });
  render(<SourcePanel link="sosia:fact/95" onClose={() => {}} onSessionEnded={() => {}} />);
  expect(await screen.findByText(/ran out in 2022/)).toBeTruthy();
  expect(screen.queryByText(/Nothing on file shows it yet/)).toBeNull();
});
it("year-only certificates stay out of finer chart/table periods, List hides scale buttons, and chart labels do not use SVG clip-path", async () => {
  setWide(true);
  server();
  const { container } = render(<Timeline at="2019" onSessionEnded={() => {}} />);
  await screen.findAllByText("Kiln Safety Certificate");
  expect(container.querySelector(".tl-pt")).toBeTruthy();
  const labelEl = container.querySelector(".tl-bar-label");
  expect(labelEl).toBeTruthy();
  expect(labelEl?.getAttribute("clip-path")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Months" }));
  expect(within(screen.getByRole("table")).queryByText("Kiln Safety Certificate")).toBeNull();
  expect(container.querySelector(".tl-pt")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Days" }));
  expect(within(screen.getByRole("table")).queryByText("Kiln Safety Certificate")).toBeNull();
  expect(container.querySelector(".tl-pt")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "List" }));
  // List view always shows the full year span with no Years / Months / Days scale buttons (rt-80).
  expect(screen.queryByRole("button", { name: "Months" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Days" })).toBeNull();
  expect(screen.getByText("Kiln Safety Certificate")).toBeTruthy();
});

it("SourcePanel shows the number supplied only by the owner source response", async () => {
  fakeServer({ "/api/open": { body: { link: "sosia:fact/91", fact: {
    node: { id: 91, kind: "certification", name: earned.name, summary: null, attributes: { issuer: "Ember Guild" }, validFrom: "2019", validTo: "2022" },
    certificate: { issuer: "Ember Guild", credentialId: "EG-12" }, evidence: [],
  } } } });
  render(<SourcePanel link="sosia:fact/91" onClose={() => {}} onSessionEnded={() => {}} />);
  expect(await screen.findByText(/Number: EG-12/)).toBeTruthy();
});

it("a skill without a certificate says nothing about certificates", async () => {
  fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": { body: { items: [fact(95, "Kiln safety", { ...proof, certificates: [], fresh: { score: null } }), fact(96, "Glazing", { ...proof, fresh: { score: null } })], next: null } } });
  render(<Record open={null} view="skills" onSessionEnded={() => {}} />);
  const table = await screen.findByRole("table", { name: "Technologies" });
  expect(table.textContent).not.toMatch(/None on file|Giver|Certificate/);
});
