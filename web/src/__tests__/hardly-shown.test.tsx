// Strong, but hardly shown (ap-29), on the map screen. All names are made up.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SkillMap } from "../screens/Map.tsx";
import { fakeServer, STATUS, type Routes } from "./fake-server.ts";

beforeEach(() => sessionStorage.setItem("sosia-key", "test-key"));
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

const R1 = "sosia:recording/1";
const moment = (n: number) => ({ source: `sosia:recording/${n}`, link: `sosia:recording/${n}#turn=0`, date: "2024-05-01", mentions: 1, found: "on the fact" });
const theme = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
  link: `sosia:fact/${id}`,
  kind: "skill",
  factKind: "skill",
  name,
  moments: [moment(1), moment(2), moment(3)],
  sources: 3,
  first: "2024-05-01",
  last: "2024-05-01",
  peak: null,
  undated: 0,
  level: "advanced",
  proof: 3,
  lastUsed: "2024-05-01",
  confirmed: true,
  answer: "proven",
  strong: true,
  ...extra,
});
const KILN = theme(1, "Kiln firing");
const GLAZE = theme(2, "Glaze mixing");
const LINKEDIN = { link: "sosia:document/1", kind: "linkedin", name: "Skills.csv" };
const RESUME = { link: "sosia:document/2", kind: "resume", name: "potter.pdf" };

const CANNOT = {
  known: false,
  say: "Sosia cannot know yet what your public profiles leave out: no LinkedIn export, website or resume is on file.",
  offer: { label: "Add your LinkedIn export, a website or a resume", to: "#/add" },
  rule: "",
  publicSources: [],
  skills: [],
  words: [],
  documents: [{ link: "sosia:document/3", name: "notes.txt", as: null }],
};
const KNOWN = {
  known: true,
  say: null,
  offer: null,
  rule: "",
  publicSources: [LINKEDIN, RESUME],
  skills: [{ link: KILN.link, name: KILN.name, proof: 3, level: "advanced", moments: KILN.moments, sources: 3, shownIn: [], missingFrom: [LINKEDIN, RESUME] }],
  words: [{ word: "throwing", sources: 6, from: { link: `${R1}#turn=2`, passage: "throwing on the wheel" }, state: "new" }],
  documents: [{ link: RESUME.link, name: RESUME.name, as: "resume" }],
};

const routes = (hidden: unknown, extra: Routes = {}): Routes => ({
  "/api/status": { body: { twin: STATUS } },
  "/api/themes": { body: [KILN, GLAZE] },
  "/api/connections": { body: [] },
  "/api/hardly-shown": { body: hidden },
  "/api/open": { body: { link: RESUME.link, title: "potter.pdf", date: null, url: null, held: null, turns: [] } },
  ...extra,
});

const panel = async () => screen.findByRole("region", { name: "Strong, but hardly shown" });

describe("strong, but hardly shown", () => {
  it("with no public source on file, says it cannot know yet and offers to add one", async () => {
    fakeServer(routes(CANNOT));
    render(<SkillMap onSessionEnded={() => {}} />);
    const box = await panel();
    expect(within(box).getByText(/cannot know yet/)).toBeTruthy();
    expect(within(box).getByRole("link", { name: "Add your LinkedIn export, a website or a resume" }).getAttribute("href")).toBe("#/add");
    expect(within(box).queryByText(/Missing from/)).toBeNull();
    // Nothing on the map is drawn as hardly shown when it cannot know.
    expect(screen.getByRole("button", { name: /Kiln firing: 3 moments/ }).getAttribute("class")).not.toContain("hidden");
  });

  it("a strong skill missing from a public source shows its proof and where it is missing, and both open", async () => {
    const server = fakeServer(routes(KNOWN));
    render(<SkillMap onSessionEnded={() => {}} />);
    const box = await panel();
    const missing = within(box).getByRole("list", { name: "Where Kiln firing is missing" });
    expect(within(missing).getByRole("link", { name: "LinkedIn (Skills.csv)" })).toBeTruthy();
    expect(within(box).getByRole("list", { name: "What backs Kiln firing" }).querySelectorAll("a")).toHaveLength(3);
    expect(within(box).getByText(/There is something to show, advanced, in 3 sources/)).toBeTruthy();
    const user = userEvent.setup();
    await user.click(within(missing).getByRole("link", { name: "potter.pdf, your resume" }));
    expect(await screen.findByRole("complementary", { name: "Source" })).toBeTruthy();
    expect(server.calls.some((c) => c.url.pathname === "/api/open" && c.url.searchParams.get("link") === RESUME.link)).toBe(true);
    // The thick ink outline: strong but hardly shown, and only that one.
    expect(screen.getByRole("button", { name: /Kiln firing: .*hardly shown/ }).getAttribute("class")).toContain("hidden");
    expect(screen.getByRole("button", { name: /Glaze mixing: 3 moments/ }).getAttribute("class")).not.toContain("hidden");
    expect(screen.getByText(/Thick ink outline: strong, but hardly shown/)).toBeTruthy();
  });

  it("named in other words: the owner says so and it leaves the list", async () => {
    const server = fakeServer(routes(KNOWN, { "/api/hardly-shown/shown": { body: { ...KNOWN, skills: [] } } }));
    render(<SkillMap onSessionEnded={() => {}} />);
    const box = await panel();
    await userEvent.setup().click(within(box).getByRole("button", { name: "It is there, in other words" }));
    expect(await within(box).findByText("Every strong skill is named in a public source on file.")).toBeTruthy();
    const call = server.calls.find((c) => c.url.pathname === "/api/hardly-shown/shown")!;
    expect(call.init.method).toBe("POST");
    expect(JSON.parse(String(call.init.body))).toEqual({ link: KILN.link });
  });

  it("a frequent word is only suggested when asked, and then waits for the yes", async () => {
    const waiting = { ...KNOWN, words: [{ ...KNOWN.words[0], state: "waiting" }] };
    const server = fakeServer(routes(KNOWN, { "/api/hardly-shown/suggest": { body: { suggestion: "added", ...waiting } } }));
    render(<SkillMap onSessionEnded={() => {}} />);
    const box = await panel();
    const words = within(box).getByRole("list", { name: "You talk about this often" });
    expect(within(words).getByText("throwing")).toBeTruthy();
    expect(within(words).getByText(/in 6 sources/)).toBeTruthy();
    expect(server.calls.some((c) => c.url.pathname === "/api/hardly-shown/suggest")).toBe(false);
    await userEvent.setup().click(within(words).getByRole("button", { name: "Suggest throwing as a skill" }));
    expect(await within(box).findByText("Suggested. It waits for your yes in the record.")).toBeTruthy();
    expect(within(box).getByRole("status").textContent).toContain("no skill until you say yes");
    expect(JSON.parse(String(server.calls.find((c) => c.url.pathname === "/api/hardly-shown/suggest")!.init.body))).toEqual({ word: "throwing" });
  });

  it("a refused word goes and is not offered again", async () => {
    const server = fakeServer(routes(KNOWN, { "/api/hardly-shown/refuse": { body: { ...KNOWN, words: [] } } }));
    render(<SkillMap onSessionEnded={() => {}} />);
    const box = await panel();
    await userEvent.setup().click(within(box).getByRole("button", { name: "Never offer throwing" }));
    expect(await within(box).findByText("No word comes up that often yet.")).toBeTruthy();
    expect(JSON.parse(String(server.calls.find((c) => c.url.pathname === "/api/hardly-shown/refuse")!.init.body))).toEqual({ word: "throwing" });
  });

  it("the owner can say a document is a resume or a website", async () => {
    const server = fakeServer(routes(CANNOT, { "/api/hardly-shown/public": { body: { ...CANNOT, documents: [{ ...CANNOT.documents[0], as: "site" }] } } }));
    render(<SkillMap onSessionEnded={() => {}} />);
    const box = await panel();
    const user = userEvent.setup();
    await user.click(within(box).getByText("Which of your documents are public?"));
    await user.selectOptions(within(box).getByRole("combobox", { name: "What notes.txt is" }), "site");
    const call = await vi.waitFor(() => server.calls.find((c) => c.url.pathname === "/api/hardly-shown/public")!);
    expect(call.init.method).toBe("PUT");
    expect(JSON.parse(String(call.init.body))).toEqual({ document: "sosia:document/3", as: "site" });
  });

  it("a mirror shows both lists and offers no change", async () => {
    fakeServer(routes(KNOWN, { "/api/status": { body: { twin: { ...STATUS, mode: "mirror" } } } }));
    render(<SkillMap onSessionEnded={() => {}} />);
    const box = await panel();
    expect(within(box).getByText("Kiln firing")).toBeTruthy();
    expect(within(box).queryByRole("button")).toBeNull();
  });

  it("when the lists cannot be read, the map still stands", async () => {
    fakeServer(routes(KNOWN, { "/api/hardly-shown": { status: 500, body: { error: { code: "internal", message: "no" } } } }));
    render(<SkillMap onSessionEnded={() => {}} />);
    expect(await screen.findByText(/could not look for what is hardly shown/)).toBeTruthy();
    expect(screen.getByRole("group", { name: /Map of 2 words/ })).toBeTruthy();
  });
});
