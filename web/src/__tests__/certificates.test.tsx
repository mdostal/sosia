// rt-16: made-up credentials only, no real twin.
import userEvent from "@testing-library/user-event";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closedGivers } from "../parts/CertificateRow.tsx";
import { readRoute } from "../route.ts";
import { Add } from "../screens/Add.tsx";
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
type Row = ReturnType<typeof fact>;
type Seen = "there" | "waiting" | "not_shown" | "none";
const seen = (more: Partial<globalThis.Record<"version" | "issuer" | "number" | "paper", Seen>> = {}) => ({ version: "none", issuer: "none", number: "none", paper: "none", ...more });
const around = (more: object = {}) => ({ sources: "there", employer: "none", project: "none", client: "none", technology: "none", used: "none", under: "none", start: "none", end: "none", ...more });
/** A certificate's row as the twin gives it (src/certificate-row.ts). */
function cert(id: number, name: string, more: globalThis.Record<string, unknown> = {}): Row {
  const { version = null, issuer = null, ...rest } = more as { version?: string | null; issuer?: string | null };
  return fact(id, name, {
    ...proof, kind: "certification", sources: 1, confirmed: false, version, issuer, paper: null, certificate: { issuer, credentialId: null },
    certificateSeen: seen({ ...(version ? { version: "there" } : {}), ...(issuer ? { issuer: "there" } : {}) }), presence: around(), ...rest,
  } as never);
}
const openedOf = (row: Row, more: { numbered?: object[]; conflict?: object; which?: object } = {}) => {
  const r = row as never as globalThis.Record<string, any>;
  return {
    fact: { id: Number(r.link.split("/").at(-1)), link: r.link, kind: "certification", name: r.name, from: r.validFrom ?? null, to: r.validTo ?? null, state: r.confirmed ? "yes" : "waits", takenIn: false, ...(more.conflict ? { conflict: more.conflict } : {}) },
    groups: [],
    numbered: more.numbered ?? [{ n: 1, link: "sosia:document/3#line=2", name: "course-list.txt, line 2", passage: `On the list: ${r.name}`, also: [] }],
    held: 0,
    head: { sources: r.sources, heldSources: r.held ?? 0, presence: r.presence, certificate: { version: r.version, issuer: r.issuer, credentialId: r.certificate.credentialId, paper: r.paper, seen: r.certificateSeen, ...(r.whichVersion ? { which: r.whichVersion } : {}) } },
  };
};
function show(rows: Row[], more: { mode?: "own" | "mirror"; opened?: object } = {}) {
  closedGivers.clear();
  fakeServer({
    "/api/status": { body: { twin: { ...STATUS, mode: more.mode ?? "own" } } },
    "/api/facts": { body: { items: rows, next: null } },
    ...Object.fromEntries(rows.map((row) => [`/api/opened/${(row as { link: string }).link.split("/").at(-1)}`, { body: more.opened ?? openedOf(row) }])),
  });
  return render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
}
const cells = (name: string) => [...screen.getByRole("button", { name }).closest("tr")!.querySelectorAll("td")].map((td) => td.textContent);
const LEDGER = [1, 2, 3].map((n) => cert(n, `Orderbase Exam ${"ABC"[n - 1]}`, { issuer: n === 2 ? "LEDGERLINE" : "Ledgerline" }));
const THISTLE = cert(4, "Orderbase Administrator 4", { version: "4", issuer: "Thistledown" });

describe("Certificates in Record (rt-104)", () => {
  it("AC 1: says the version, the giver, when it was earned and runs out, and what is not on file", async () => {
    show([THISTLE, cert(5, "Kiln Safety Certificate", { issuer: "Ember Guild", validFrom: "2019-03", validTo: "2022", presence: around({ start: "there", end: "there" }) })]);
    const table = await screen.findByRole("table", { name: "Certificates" });
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Certificate", "Version", "Given by", "Earned", "Runs out", "Sources", "Your yes"]);
    expect(cells("Orderbase Administrator 4").slice(0, 4)).toEqual(["4", "Thistledown", "Not on file", "Not on file"]);
    expect(cells("Kiln Safety Certificate")).toEqual(["Not on file", "Ember Guild", "Mar 2019", "Ran out 2022", "1 The certificate itself is not on file.", "? Not yet"]);
    expect(table.textContent).not.toMatch(/missing|invalid/i);
  });

  it("AC 2: three of one giver stand as a group with their number, one of another stands alone; a closed group stays closed for the visit", async () => {
    const first = show([...LEDGER, THISTLE]);
    const head = await screen.findByRole("button", { name: "Ledgerline 3 certificates" });
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByRole("button", { name: /^Thistledown/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Orderbase Exam B" }).closest("tr")!.className).toBe("rec-group-member");
    expect(screen.getByRole("button", { name: "Orderbase Administrator 4" }).closest("tr")!.className).toBe("");
    head.focus();
    await userEvent.keyboard("{Enter}");
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(head);
    expect(screen.queryByRole("button", { name: "Orderbase Exam B" })).toBeNull();
    expect(screen.getByText(/^4 certificates ·/)).toBeTruthy();
    first.unmount();
    render(<Record open={null} view="certificates" onSessionEnded={() => {}} />);
    expect((await screen.findByRole("button", { name: "Ledgerline 3 certificates" })).getAttribute("aria-expanded")).toBe("false");
  });

  it("two of one giver, and three with no giver on file, are no group", async () => {
    show([LEDGER[0]!, LEDGER[1]!, cert(6, "First aid"), cert(7, "Ferry radio"), cert(8, "Knots")]);
    await screen.findByRole("table", { name: "Certificates" });
    expect(screen.queryByRole("button", { name: /certificates$/ })).toBeNull();
  });

  it("AC 3: a certificate only a paper lists ends with what is not on file and Add it, which opens Add for this one", async () => {
    show([THISTLE]);
    await userEvent.click(await screen.findByRole("button", { name: "Orderbase Administrator 4" }));
    const page = await screen.findByRole("article");
    const written = within(page).getByRole("region", { name: /^Where it is written/ });
    expect(within(written).getByText(/course-list\.txt/)).toBeTruthy();
    expect(written.lastElementChild!.textContent).toBe("The certificate itself is not on file. Add it I have no paper of it");
    expect(within(written).getByRole("button", { name: "I have no paper of it" })).toBeTruthy();
    expect(within(written).getByRole("link", { name: "Add it: Orderbase Administrator 4" }).getAttribute("href")).toBe("#/add?for=4");
    expect(within(page).getByText(/from Thistledown/)).toBeTruthy();
  });

  it("AC 4: with the certificate itself on file the line is gone, and it opens at its line", async () => {
    const paper = { link: "sosia:document/9#line=4", name: "orderbase-4.txt, line 4", passage: "Orderbase Administrator 4" };
    const row = cert(4, "Orderbase Administrator 4", { version: "4", issuer: "Thistledown", paper, certificateSeen: seen({ version: "there", issuer: "there", paper: "there" }) });
    const { container } = show([row], { opened: openedOf(row, { numbered: [{ n: 1, ...paper, also: [] }] }) });
    await screen.findByRole("table", { name: "Certificates" });
    expect(cells("Orderbase Administrator 4")[4]).toBe("1");
    await userEvent.click(screen.getByRole("button", { name: "Orderbase Administrator 4" }));
    const page = await screen.findByRole("article");
    await within(page).findByText(/orderbase-4\.txt/);
    expect(container.textContent).not.toContain("certificate itself");
  });

  it("AC 5: a held paper is said to be held, with no name, no number and nothing to add", async () => {
    const held = cert(4, "Orderbase Administrator", { held: 1, certificateSeen: seen({ version: "not_shown", issuer: "not_shown", number: "not_shown", paper: "not_shown" }), presence: around({ start: "not_shown", end: "not_shown" }) });
    show([held]);
    await screen.findByRole("table", { name: "Certificates" });
    expect(cells("Orderbase Administrator")).toEqual(["Not shown", "Not shown", "Not shown", "Not shown", "1 The certificate itself is held, not shown.", "? Not yet"]);
    await userEvent.click(screen.getByRole("button", { name: "Orderbase Administrator" }));
    const page = await screen.findByRole("article");
    const written = await within(page).findByRole("region", { name: /^Where it is written/ });
    expect(written.lastElementChild!.textContent).toBe("The certificate itself is held, not shown.");
    expect(within(page).getByText("a source is not shown")).toBeTruthy();
    expect(page.textContent).not.toMatch(/\d+ held|not on file|Nothing else|Add it/);
  });

  it("AC 6: two versions ask which one: the row leads to its card, and the page asks it itself", async () => {
    const which = { versions: ["4", "5"], card: 77 };
    const row = cert(4, "Orderbase Administrator 4", { version: "4", issuer: "Thistledown", whichVersion: which, certificateSeen: seen({ version: "there", issuer: "there" }) });
    const side = (choice: string, v: string, doc: number) => ({ choice, label: `Orderbase Administrator ${v}`, sources: [{ link: `sosia:document/${doc}#line=2`, name: `list-${doc}.txt, line 2`, passage: `Listed: Orderbase Administrator ${v}` }] });
    const conflict = { kind: "version", print: "p", question: "q", choices: [side("node:4", "4", 3), side("s77", "5", 6)] };
    const own = show([row], { opened: openedOf(row, { conflict }) });
    await screen.findByRole("table", { name: "Certificates" });
    const links = screen.getAllByRole("link", { name: "Version 4 or 5: which one?" });
    expect(links.every((link) => link.getAttribute("href") === "#/waiting?card=s77")).toBe(true);
    expect(cells("Orderbase Administrator 4")[5]).toBe("? Which one?");
    await userEvent.click(screen.getByRole("button", { name: "Orderbase Administrator 4" }));
    const page = await screen.findByRole("article");
    expect(await within(page).findByRole("heading", { name: "Version 4 or 5: which one?" })).toBeTruthy();
    expect(within(page).getByRole("heading", { level: 2 }).textContent).toBe("Orderbase Administrator");
    expect(page.querySelector(".pg-sure")!.textContent).toMatch(/which one\?$/i);
    expect(within(page).getByRole("button", { name: "Choose Orderbase Administrator 4" })).toBeTruthy();
    expect(within(page).getByRole("button", { name: "I don't know" })).toBeTruthy();
    expect(within(page).queryByRole("link", { name: "Answer on the card" })).toBeNull();
    own.unmount();
    // A copy asks nothing of its reader.
    show([row], { mode: "mirror", opened: openedOf(row, { conflict }) });
    await userEvent.click(await screen.findByRole("button", { name: "Orderbase Administrator 4" }));
    await within(await screen.findByRole("article")).findByRole("heading", { name: "Version 4 or 5: which one?" });
    expect(screen.queryByRole("link", { name: /which one|Answer on the card|Add it/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Choose|don't know|Later/ })).toBeNull();
  });

  it("AC 7: one the owner typed is their own word", async () => {
    const row = cert(4, "Ferry radio", { issuer: "Gullwing Ferries", confirmed: true, sources: 0, presence: around({ sources: "none" }) });
    show([row], { opened: openedOf(row, { numbered: [] }) });
    await screen.findByRole("table", { name: "Certificates" });
    expect(cells("Ferry radio").slice(4)).toEqual(["Your own word The certificate itself is not on file.", "Yes"]);
    await userEvent.click(screen.getByRole("button", { name: "Ferry radio" }));
    const page = await screen.findByRole("article");
    expect(await within(page).findByText("only your own word")).toBeTruthy();
    expect(within(page).getByRole("link", { name: "Add it: Ferry radio" })).toBeTruthy();
  });

  it("closing the group of an open page leaves the focus on the group when the page closes", async () => {
    show(LEDGER);
    await userEvent.click(await screen.findByRole("button", { name: "Orderbase Exam A" }));
    await screen.findByRole("article");
    await userEvent.click(screen.getByRole("button", { name: "Ledgerline 3 certificates" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("article")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ledgerline 3 certificates" }));
  });

  it("Add names the certificate it was opened for, and nothing when that one is not shown", async () => {
    const base = { "/api/status": { body: { twin: STATUS } }, "/api/added": { body: { items: [] } } };
    fakeServer({ ...base, "/api/open": { body: { link: "sosia:fact/4", fact: { node: { id: 4, kind: "certification", name: "First aid", summary: null }, evidence: [] } } } });
    const add = render(<Add forFact={4} onSessionEnded={() => {}} />);
    expect(await screen.findByText("For the certificate “First aid”: choose its file here. Nothing about it changes until you say yes.")).toBeTruthy();
    add.unmount();
    fakeServer({ ...base, "/api/open": { status: 404, body: { error: { code: "not_found", message: "No fact 4" } } } });
    render(<Add forFact={4} onSessionEnded={() => {}} />);
    await screen.findByText("Nothing added yet.");
    expect(screen.queryByText(/For the certificate/)).toBeNull();
    expect(readRoute("#/add?for=4")).toEqual({ screen: "add", forFact: 4 });
    expect(readRoute("#/add?for=x")).toEqual({ screen: "add" });
  });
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

it("SourcePanel says not shown, and never not on file, for what only a held paper says", async () => {
  const certificates = [{ link: "sosia:fact/91", name: earned.name, issuer: null, validFrom: "2019", validTo: null, datesHeld: true }];
  const answer = (notShown: object) => ({ "/api/open": { body: { link: "sosia:fact/91", fact: {
    ...notShown, node: { id: 91, kind: "certification", name: earned.name, summary: null, attributes: { issuer: null }, validFrom: null, validTo: null },
    certificate: { issuer: null, credentialId: null }, evidence: [], certificates,
  } } } });
  fakeServer(answer({ notShown: true }));
  const held = render(<SourcePanel link="sosia:fact/91" onClose={() => {}} onSessionEnded={() => {}} />);
  expect(await screen.findByText("Giver: Not shown · Number: Not shown · Earned date not shown · Expiry not shown")).toBeTruthy();
  expect(screen.getByText(`${earned.name} · Giver: Not shown · Earned 2019 · Expiry not shown`)).toBeTruthy();
  expect(screen.getByText("One of its sources is held. What only that source says is not shown.")).toBeTruthy();
  expect(held.container.textContent).not.toMatch(/not on file/i);
  held.unmount();
  fakeServer(answer({}));
  render(<SourcePanel link="sosia:fact/91" onClose={() => {}} onSessionEnded={() => {}} />);
  expect(await screen.findByText("Giver: Not on file · Number: Not on file · Earned date not on file · Expiry not on file")).toBeTruthy();
  expect(screen.queryByText(/One of its sources is held/)).toBeNull();
});

it("a skill without a certificate says nothing about certificates", async () => {
  fakeServer({ "/api/status": { body: { twin: STATUS } }, "/api/facts": { body: { items: [fact(95, "Kiln safety", { ...proof, certificates: [], fresh: { score: null } }), fact(96, "Glazing", { ...proof, fresh: { score: null } })], next: null } } });
  render(<Record open={null} view="skills" onSessionEnded={() => {}} />);
  const table = await screen.findByRole("table", { name: "Technologies" });
  expect(table.textContent).not.toMatch(/None on file|Giver|Certificate/);
});
