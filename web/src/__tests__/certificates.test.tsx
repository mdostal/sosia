// rt-16: made-up credentials only, no real twin.
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  expect(within(table).getByText("Number EG-12")).toBeTruthy();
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
  await userEvent.click(await screen.findByRole("button", { name: /Work without dates/ }));
  expect(screen.getByText("Glaze Chemistry Certificate")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Months" }));
  expect(container.querySelector("circle.job")).toBeNull();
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
it("year-only certificates stay out of finer table and list periods and chart labels are clipped", async () => {
  server();
  const { container } = render(<Timeline at="2019" onSessionEnded={() => {}} />);
  await screen.findAllByText("Kiln Safety Certificate");
  expect(container.querySelector(".tl-job-name")?.getAttribute("clip-path")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Months" }));
  expect(within(screen.getByRole("table")).queryByText("Kiln Safety Certificate")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "List" }));
  expect(screen.queryByText("Kiln Safety Certificate")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Days" }));
  expect(screen.queryByText("Kiln Safety Certificate")).toBeNull();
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

// rt-104: version, paper and giver in Record. Made-up givers and products only.
const cert = (id: number, name: string, extra: Record<string, unknown> = {}) => fact(id, name, { ...proof, kind: "certification", ...extra });
const opened = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
  body: {
    fact: { id, link: `sosia:fact/${id}`, kind: "certification", name, from: null, to: null, state: "waits", takenIn: false, ...extra },
    groups: [],
    numbered: [{ n: 1, link: `sosia:evidence/${id}0`, name: "resume.txt, line 4", passage: `Holds the ${name}.`, also: [] }],
    held: 0,
  },
});
function certServer(items: ReturnType<typeof cert>[], more: Record<string, unknown> = {}) {
  return fakeServer({
    "/api/status": { body: { twin: STATUS } },
    "/api/facts": (url) => ({ body: { items: url.searchParams.get("kind") === "certification" ? items : [], next: null } }),
    ...more,
  } as Parameters<typeof fakeServer>[0]);
}

describe("certificates in Record (rt-104)", () => {
  beforeEach(() => sessionStorage.removeItem("sosia.record.closedGivers"));

  it("shows the version from the name, or not on file, with columns in order", async () => {
    certServer([cert(1, "Orderbase Administrator 4", { version: "4" }), cert(2, "Orderbase Basics")]);
    render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table", { name: "Certificates" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent?.replace(/[↑↓]/g, "").trim())).toEqual(["Certificate", "Version", "Given by", "Date", "Sources", "Your yes"]);
    const rowOf = (name: string) => within(table).getByRole("button", { name: new RegExp(name) }).closest("tr")!;
    expect(within(rowOf("Orderbase Administrator 4")).getByText("Version 4")).toBeTruthy();
    expect(within(rowOf("Orderbase Basics")).getAllByText("Not on file").length).toBeGreaterThan(0);
    expect(table.textContent).not.toMatch(/missing|invalid/i);
  });

  it("groups three certificates of one giver; a single one stands alone; closing is kept for the visit", async () => {
    const user = userEvent.setup();
    const items = [
      cert(11, "Ledgerline Books 1", { issuer: "Ledgerline" }),
      cert(12, "Ledgerline Books 2", { issuer: "Ledgerline" }),
      cert(13, "Ledgerline Payroll", { issuer: "Ledgerline" }),
      cert(14, "Thistledown Rigging", { issuer: "Thistledown" }),
    ];
    certServer(items);
    const first = render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table", { name: "Certificates" });
    const group = within(table).getByRole("button", { name: /^Ledgerline\s*, 3 certificates$/ });
    expect(group.getAttribute("aria-expanded")).toBe("true");
    expect(within(table).queryByRole("button", { name: /Thistledown,/ })).toBeNull();
    expect(within(table).getByRole("button", { name: /Thistledown Rigging/ })).toBeTruthy();
    await user.click(group);
    expect(group.getAttribute("aria-expanded")).toBe("false");
    expect(within(table).queryByRole("button", { name: /Ledgerline Payroll/ })).toBeNull();
    expect(document.activeElement).toBe(group);
    first.unmount();
    render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
    const again = await screen.findByRole("button", { name: /^Ledgerline\s*, 3 certificates$/ });
    expect(again.getAttribute("aria-expanded")).toBe("false");
  });

  it("a certificate named only in a resume ends its page with not on file and Add it, and keeps the resume", async () => {
    const user = userEvent.setup();
    certServer([cert(21, "Orderbase Basics")], { "/api/opened/21": opened(21, "Orderbase Basics") });
    render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table", { name: "Certificates" });
    expect(within(table).getByText("The certificate itself is not on file")).toBeTruthy();
    await user.click(within(table).getByRole("button", { name: /Orderbase Basics/ }));
    const margin = (await screen.findAllByText("resume.txt, line 4"))[0]!.closest(".pg-margin")!;
    const last = margin.lastElementChild!;
    expect(last.textContent).toMatch(/The certificate itself is not on file\./);
    const add = within(last as HTMLElement).getByRole("link", { name: /^Add it\s*, Orderbase Basics$/ });
    expect(add.getAttribute("href")).toBe("#/add?for=Orderbase%20Basics");
  });

  it("an uploaded certificate drops the line and opens the paper at its line", async () => {
    const user = userEvent.setup();
    const paper = { link: "sosia:document/5#line=3", name: "ledgerline.pdf, line 3" };
    const { calls } = certServer([cert(31, "Ledgerline Payroll", { paper })], {
      "/api/opened/31": opened(31, "Ledgerline Payroll"),
      "/api/open": { body: { link: paper.link, document: { name: "ledgerline.pdf", lines: [] } } },
    });
    render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table", { name: "Certificates" });
    expect(within(table).queryByText("The certificate itself is not on file")).toBeNull();
    await user.click(within(table).getByRole("button", { name: /Ledgerline Payroll/ }));
    await screen.findAllByText("resume.txt, line 4");
    expect(screen.queryByText(/The certificate itself is not on file/)).toBeNull();
    await user.click(screen.getByRole("button", { name: /ledgerline\.pdf, line 3/ }));
    await waitFor(() => expect(calls.some((c) => c.url.pathname === "/api/open" && c.url.searchParams.get("link") === paper.link)).toBe(true));
  });

  it("a held paper shows neither its name nor its words and says it is held, not shown", async () => {
    const user = userEvent.setup();
    certServer([cert(41, "Thistledown Rigging", { paper: null, paperHeld: true })], { "/api/opened/41": opened(41, "Thistledown Rigging") });
    render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table", { name: "Certificates" });
    await user.click(within(table).getByRole("button", { name: /Thistledown Rigging/ }));
    expect(await screen.findByText(/held, not shown/)).toBeTruthy();
    expect(screen.queryByText(/The certificate itself is not on file/)).toBeNull();
    expect(screen.queryByRole("link", { name: /Add it/ })).toBeNull();
  });

  it("typed by the owner with no paper says your own word", async () => {
    const user = userEvent.setup();
    certServer([cert(51, "Orderbase Basics", { ownWord: true })], { "/api/opened/51": { body: { ...opened(51, "Orderbase Basics").body, numbered: [] } } });
    render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table", { name: "Certificates" });
    await user.click(within(table).getByRole("button", { name: /Orderbase Basics/ }));
    expect(await screen.findByText(/your own word/)).toBeTruthy();
  });

  it("sources that say version 4 and 5 ask which one, and the answer names the chosen version", async () => {
    const user = userEvent.setup();
    let answered = false;
    const question = {
      print: "a".repeat(32),
      kind: "version",
      question: "b".repeat(32),
      choices: [
        { choice: "c4", label: "Orderbase Administrator 4", sources: [{ link: "sosia:evidence/610", name: "resume.txt, line 4", passage: "Orderbase Administrator 4" }] },
        { choice: "c5", label: "Orderbase Administrator 5", sources: [{ link: "sosia:evidence/611", name: "profile.txt, line 2", passage: "Orderbase Administrator 5" }] },
      ],
    };
    const { calls } = fakeServer({
      "/api/status": { body: { twin: STATUS } },
      "/api/facts": () => ({ body: { items: [answered ? cert(61, "Orderbase Administrator 5", { version: "5" }) : cert(61, "Orderbase Administrator", { versions: ["4", "5"] })], next: null } }),
      "/api/opened/61": () => (answered ? opened(61, "Orderbase Administrator 5") : opened(61, "Orderbase Administrator", { conflict: question, state: "yes" })),
      "/api/career-cards/answer-question": () => {
        answered = true;
        return { body: { print: question.print, state: "answered" } };
      },
    } as Parameters<typeof fakeServer>[0]);
    render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
    const table = await screen.findByRole("table", { name: "Certificates" });
    const ask = within(table).getByRole("button", { name: /^Version 4 or 5: which one\?\s*, Orderbase Administrator$/ });
    await user.click(ask);
    await user.click(await screen.findByRole("button", { name: "Choose Orderbase Administrator 5" }));
    expect(calls.some((c) => c.url.pathname === "/api/career-cards/answer-question")).toBe(true);
    expect((await screen.findAllByText(/Version 5$/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/which one\?/)).toBeNull();
    expect(screen.getAllByText("Orderbase Administrator 5").length).toBeGreaterThan(0);
  });
});
