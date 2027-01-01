import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  Page,
  type Opened,
  type OpenedLine,
  type OpenedSource,
  type PageGroup,
  type PageLine,
  type PageSource,
} from "../parts/Page.tsx";

const makeSources = (n: number): PageSource[] =>
  Array.from({ length: n }, (_, i) => ({
    n: i + 1,
    link: `sosia:document/${i + 1}#line=1`,
    name: `paper-${i + 1}.txt, line 1`,
    passage: `Made-up passage from paper ${i + 1}.`,
  }));

const makeOpenedSources = (n: number, againstIndices: number[] = []): OpenedSource[] =>
  Array.from({ length: n }, (_, i) => ({
    n: i + 1,
    link: `sosia:document/${i + 1}#line=${(i + 1) * 10}`,
    name: `cv-draft-${i + 1}.txt, line ${(i + 1) * 10}`,
    passage: `Made-up source passage ${i + 1} for Larkspur Maps.`,
    ...(againstIndices.includes(i + 1) ? { against: true as const } : {}),
    also: i === 0 ? [{ link: "sosia:document/99#line=4", name: "cv-copy.txt", passage: "Close copy." }] : [],
  }));

function makeLarkspurOpened(): Opened {
  const projects: OpenedLine[] = Array.from({ length: 14 }, (_, i) => ({
    name: i === 0 ? "Orderbase" : `Atlas module ${i + 1}`,
    link: `sosia:fact/${100 + i}`,
    state: i < 5 ? "yes" : "taken_in",
    takenIn: i >= 5,
    from: "2020",
    to: "2023",
    sources: i === 0 ? [1, 2, 3, 4, 5, 6, 7] : [((i % 11) + 1)],
    under:
      i === 0
        ? [
            {
              kind: "technologies",
              lines: [
                {
                  name: "SQL",
                  link: "sosia:fact/301",
                  state: "taken_in",
                  takenIn: true,
                  from: "2020",
                  to: "2023",
                  sources: [1, 2],
                },
              ],
            },
            {
              kind: "clients",
              lines: [
                {
                  name: "Tansy & Rook",
                  link: "sosia:fact/302",
                  state: "yes",
                  takenIn: false,
                  from: "2021",
                  to: "2022",
                  sources: [2],
                },
              ],
            },
            {
              kind: "results",
              lines: [
                {
                  name: "Cut route lookup time in half",
                  link: "sosia:fact/303",
                  state: "waits",
                  takenIn: false,
                  from: null,
                  to: null,
                  sources: [3],
                  suggestion: "s41",
                },
              ],
            },
          ]
        : undefined,
  }));

  return {
    fact: {
      id: 1,
      link: "sosia:fact/1",
      kind: "employer",
      name: "Larkspur Maps",
      from: "2019",
      to: "2024",
      state: "yes",
      takenIn: false,
    },
    groups: [
      {
        kind: "roles",
        lines: [
          {
            name: "Senior software developer",
            link: "sosia:fact/10",
            state: "yes",
            takenIn: false,
            from: "2019",
            to: "2024",
            sources: [1, 2],
          },
        ],
      },
      {
        kind: "projects",
        lines: projects,
      },
    ],
    numbered: makeOpenedSources(11, [2]),
    held: 1,
  };
}

describe("Page reusable page-with-margin (Brief E)", () => {
  it("renders claims left, numbered sources right, unfolds quotes on click, and opens the paper", async () => {
    const user = userEvent.setup();
    const onOpenSource = vi.fn();
    const sources = makeSources(2);
    const groups: PageGroup[] = [
      {
        id: "role",
        label: "Roles",
        lines: [{ key: "r1", kind: "role", name: "Systems developer", dates: "2019 to 2022", refs: [1, 2] }],
      },
    ];

    render(
      <Page
        title="Gullwing Ferries"
        groups={groups}
        sources={sources}
        onOpenSource={onOpenSource}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Gullwing Ferries" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "Roles" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "Sources (2)" })).toBeTruthy();

    // Clicking [1] unfolds source 1 and shows its quote + Open the paper button
    await user.click(screen.getByRole("button", { name: "Source 1: paper-1.txt, line 1" }));
    expect(screen.getByText("Made-up passage from paper 1.")).toBeTruthy();

    const openBtn = screen.getByRole("button", { name: "Open the paper" });
    await user.click(openBtn);
    expect(onOpenSource).toHaveBeenCalledWith("sosia:document/1#line=1", openBtn);
  });

  it("highlights linked claim and source on hover/focus (claim-link)", async () => {
    const user = userEvent.setup();
    const sources = makeSources(2);
    const groups: PageGroup[] = [
      {
        id: "role",
        label: "Roles",
        lines: [
          { key: "r1", kind: "role", name: "Potter", refs: [1] },
          { key: "r2", kind: "role", name: "Smith", refs: [2] },
        ],
      },
    ];

    const { container } = render(<Page title="Quill Kilns" groups={groups} sources={sources} />);
    const src1Btn = screen.getByRole("button", { name: /\[1\]\s*paper-1\.txt/ });
    await user.hover(src1Btn);

    const lineItems = [...container.querySelectorAll("li.pg-line")];
    expect(lineItems[0]!.classList.contains("is-linked")).toBe(true);
    expect(lineItems[1]!.classList.contains("is-linked")).toBe(false);
  });

  it("collapses more than 6 sources to 5 with All N, and auto-expands when a higher ref is clicked", async () => {
    const user = userEvent.setup();
    const sources = makeSources(8);
    const groups: PageGroup[] = [
      {
        id: "role",
        label: "Roles",
        lines: [{ key: "r1", kind: "role", name: "Kiln lead", refs: [7] }],
      },
    ];

    render(<Page title="Quill Kilns" groups={groups} sources={sources} />);
    const margin = screen.getByRole("region", { name: "Sources (8) — Quill Kilns" });
    expect(within(margin).getAllByRole("listitem")).toHaveLength(5);
    const allBtn = within(margin).getByRole("button", { name: "All 8" });
    expect(allBtn.getAttribute("aria-expanded")).toBe("false");

    // Clicking [7] on the claim expands the margin so source 7 is visible and unfolded
    await user.click(screen.getByRole("button", { name: "Source 7: paper-7.txt, line 1" }));
    expect(within(margin).getAllByRole("listitem")).toHaveLength(8);
    expect(within(margin).getByText("Made-up passage from paper 7.")).toBeTruthy();

    // Collapsing back via Show fewer returns to 5
    await user.click(within(margin).getByRole("button", { name: "Show fewer" }));
    expect(within(margin).getAllByRole("listitem")).toHaveLength(5);
  });

  it("groups > 20 projects by year (newest first) and shows jump buttons when >= 25 lines", async () => {
    const user = userEvent.setup();
    const sources = makeSources(2);
    const lines: PageLine[] = Array.from({ length: 26 }, (_, i) => ({
      key: `p-${i}`,
      kind: "project",
      name: `Project ${i + 1}`,
      year: i < 13 ? "2020" : "2022",
      refs: [1],
    }));

    const originalHash = location.hash;
    render(<Page title="Long Career" groups={[{ id: "project", label: "Projects", lines }]} sources={sources} />);

    // Year headings appear newest first (2022 before 2020)
    const yearHeadings = screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent);
    expect(yearHeadings).toEqual(["2022", "2020"]);

    // Jump links appear and do NOT alter location.hash
    const jumps = screen.getByRole("navigation", { name: "Jump within Long Career" });
    const jumpSources = within(jumps).getByRole("button", { name: "Sources (2)" });
    await user.click(jumpSources);
    expect(location.hash).toBe(originalHash);
  });

  it("renders prefix and after-line slots cleanly", () => {
    render(
      <Page
        title="Slot Test"
        groups={[{ id: "role", label: "Roles", lines: [{ key: "r1", kind: "role", name: "Builder", refs: [] }] }]}
        sources={[]}
        renderPrefix={(line) => <input type="checkbox" aria-label={`Pick ${line.name}`} defaultChecked />}
        renderAfterLine={(line) => <p>After {line.name}</p>}
      />,
    );

    expect((screen.getByRole("checkbox", { name: "Pick Builder" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("After Builder")).toBeTruthy();
  });

  it("uses 'Without dates' for undated year buckets, collapses > 3 refs behind +N, and marks against sources with Brief A Says no", async () => {
    const user = userEvent.setup();
    const sources = makeSources(5);
    sources[1] = { ...sources[1]!, against: true };
    const lines: PageLine[] = Array.from({ length: 22 }, (_, i) => ({
      key: `p-${i}`,
      kind: "project",
      name: `Project ${i + 1}`,
      year: i === 0 ? null : "2021",
      refs: i === 0 ? [1, 2, 3, 4, 5] : [1],
    }));

    const { container } = render(
      <Page title="Ref Collapse" groups={[{ id: "project", label: "Projects", lines }]} sources={sources} />,
    );

    const yearHeadings = screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent);
    expect(yearHeadings).toEqual(["2021", "Without dates"]);

    // First line has 5 refs -> only first 3 shown initially + "+2" expander button.
    const moreRefs = screen.getByRole("button", { name: "Show 2 more sources" });
    expect(moreRefs.textContent).toBe("+2");
    expect(screen.queryByRole("button", { name: "Source 4: paper-4.txt, line 1" })).toBeNull();

    await user.click(moreRefs);
    expect(screen.getByRole("button", { name: "Source 4: paper-4.txt, line 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Source 5: paper-5.txt, line 1" })).toBeTruthy();

    // Against source renders Brief A "Says no" with SVG cross icon.
    const saysNo = container.querySelector(".pg-src-no");
    expect(saysNo?.textContent).toContain("Says no");
    expect(saysNo?.querySelector("svg")).toBeTruthy();
  });
});

describe("Page widened opened mode (rt-79)", () => {
  it("renders head in exact order (name, when, how sure via explainWords), 5+All 14 projects, 5+All 11 sources, nested under groups, and moves focus on expansion", async () => {
    const user = userEvent.setup();
    const opened = makeLarkspurOpened();
    const { container } = render(
      <Page opened={opened} state="ready" onOpen={vi.fn()} onBack={null} onClose={vi.fn()} />,
    );

    const header = container.querySelector("header.pg-head") as HTMLElement;
    const title = within(header).getByRole("heading", { level: 2, name: "Larkspur Maps" });
    const when = header.querySelector(".pg-when")!;
    const sure = header.querySelector(".pg-sure")!;
    expect(title.compareDocumentPosition(when) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(when.compareDocumentPosition(sure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(when.textContent).toContain("2019 to 2024");
    expect(when.textContent).toContain("14 projects");
    expect(sure.textContent).toContain("taken in automatically");
    expect(sure.textContent).toContain("1 held source, not shown");

    // Direct URL (onBack = null) does not offer Back.
    expect(screen.queryByRole("button", { name: /^Back/ })).toBeNull();

    // Left: 5 projects initially + "All 14"; Orderbase has nested technologies, clients, results.
    const projectsHeading = screen.getByRole("heading", { level: 3, name: /^Projects\s+14$/ });
    const projectsSection = projectsHeading.closest("section")!;
    expect(within(projectsSection).getByText("Orderbase")).toBeTruthy();
    expect(within(projectsSection).getByText("Atlas module 5")).toBeTruthy();
    expect(within(projectsSection).queryByText("Atlas module 6")).toBeNull();
    expect(within(projectsSection).getByText("SQL")).toBeTruthy();
    expect(within(projectsSection).getByText("Tansy & Rook")).toBeTruthy();
    expect(within(projectsSection).getByText("Cut route lookup time in half")).toBeTruthy();

    // Pressing "All 14" expands in place and moves focus to the 6th project (first newly revealed).
    await user.click(within(projectsSection).getByRole("button", { name: "All 14" }));
    const sixthProject = within(projectsSection).getByRole("link", { name: "Atlas module 6" });
    expect(sixthProject).toBeTruthy();
    expect(document.activeElement).toBe(sixthProject);
    expect(within(projectsSection).getByRole("link", { name: "Atlas module 14" })).toBeTruthy();

    // Right: "Where it is written" with 5 sources + "All 11" + held count outside <ol>.
    const margin = screen.getByRole("region", { name: "Where it is written (11) — Larkspur Maps" });
    expect(within(margin).getAllByRole("listitem")).toHaveLength(5);
    const heldLine = margin.querySelector(".pg-held")!;
    expect(heldLine.textContent).toContain("1 held source, not shown.");
    expect(heldLine.closest("ol")).toBeNull();
    expect(within(heldLine as HTMLElement).queryByRole("button")).toBeNull();

    // Pressing "All 11" expands in place and moves focus to source 6.
    await user.click(within(margin).getByRole("button", { name: "All 11" }));
    expect(within(margin).getAllByRole("listitem")).toHaveLength(11);
    const src6Btn = within(margin).getByRole("button", { name: /6\s*cv-draft-6\.txt/ });
    expect(document.activeElement).toBe(src6Btn);
  });

  it("shows 3 refs + '+4' on a 7-source line, reveals the rest and moves focus to the 4th number", async () => {
    const user = userEvent.setup();
    render(<Page opened={makeLarkspurOpened()} state="ready" onOpen={vi.fn()} />);

    const orderbaseRow = screen.getByRole("link", { name: "Orderbase" }).closest(".pg-row") as HTMLElement;
    const moreBtn = within(orderbaseRow).getByRole("button", { name: "+4 more sources" });
    expect(moreBtn.textContent).toBe("+4");
    expect(within(orderbaseRow).queryByRole("button", { name: /Source 4,/ })).toBeNull();

    // Denying source #2 carries a cross icon and ", says no" in aria-label.
    const ref2 = within(orderbaseRow).getByRole("button", { name: /Source 2, .*, says no/ });
    expect(ref2.querySelector("svg.pg-ref-x")).toBeTruthy();

    await user.click(moreBtn);
    const ref4 = within(orderbaseRow).getByRole("button", { name: /Source 4,/ });
    expect(ref4).toBeTruthy();
    expect(document.activeElement).toBe(ref4);
    expect(within(orderbaseRow).getByRole("button", { name: /Source 7,/ })).toBeTruthy();
  });

  it("unfolds source 2 in margin on wide layout, opens paper at exact line, and layers Escape (panel -> words -> Back -> Close)", async () => {
    const user = userEvent.setup();
    const onOpenSource = vi.fn();
    const onBack = vi.fn();
    const onClose = vi.fn();
    render(
      <Page
        opened={makeLarkspurOpened()}
        state="ready"
        onOpen={vi.fn()}
        onBack={onBack}
        onClose={onClose}
        onOpenSource={onOpenSource}
      />,
    );

    const orderbaseRow = screen.getByRole("link", { name: "Orderbase" }).closest(".pg-row") as HTMLElement;
    const ref2 = within(orderbaseRow).getByRole("button", { name: /Source 2,/ });
    await user.click(ref2);

    const margin = screen.getByRole("region", { name: "Where it is written (11) — Larkspur Maps" });
    expect(within(margin).getByText("Made-up source passage 2 for Larkspur Maps.")).toBeTruthy();

    const openPaperBtn = within(margin).getByRole("button", { name: "Open the paper" });
    await user.click(openPaperBtn);
    expect(onOpenSource).toHaveBeenCalledWith("sosia:document/2#line=20", openPaperBtn);

    // While SourcePanel (.source) is present, Page ignores Escape so SourcePanel handles it first.
    const fakePanel = document.createElement("aside");
    fakePanel.className = "source";
    document.body.appendChild(fakePanel);
    await user.keyboard("{Escape}");
    expect(within(margin).getByText("Made-up source passage 2 for Larkspur Maps.")).toBeTruthy();
    fakePanel.remove();

    // Next Escape closes unfolded words and returns focus to ref2.
    await user.keyboard("{Escape}");
    expect(within(margin).queryByText("Made-up source passage 2 for Larkspur Maps.")).toBeNull();
    expect(document.activeElement).toBe(ref2);

    // Next Escape invokes onBack.
    await user.keyboard("{Escape}");
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("in narrow mode (320px piece or < 1100px), pressing number 2 unfolds directly under the line and NOT in the margin at the end", async () => {
    const user = userEvent.setup();
    render(
      <Page opened={makeLarkspurOpened()} state="ready" narrow onOpen={vi.fn()} onOpenSource={vi.fn()} />,
    );

    const orderbaseLi = screen.getByRole("link", { name: "Orderbase" }).closest("li.pg-line") as HTMLElement;
    const orderbaseRow = orderbaseLi.querySelector(":scope > .pg-row") as HTMLElement;
    const ref2 = within(orderbaseRow).getByRole("button", { name: /Source 2,/ });
    await user.click(ref2);

    // Passage unfolds directly under the line inside .pg-inline-src, NOT in .pg-margin.
    const inlineBox = orderbaseLi.querySelector(":scope > .pg-inline-src")!;
    expect(inlineBox).toBeTruthy();
    expect(inlineBox.textContent).toContain("Made-up source passage 2 for Larkspur Maps.");
    expect(document.activeElement).toBe(ref2);

    const margin = screen.getByRole("region", { name: "Where it is written (11) — Larkspur Maps" });
    expect(within(margin).queryByText("Made-up source passage 2 for Larkspur Maps.")).toBeNull();
  });

  it("follows linked pieces (not waiting suggestions), restores focus and expanded lists on Back", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onBack = vi.fn();
    const larkspur = makeLarkspurOpened();
    const orderbase: Opened = {
      fact: {
        id: 100,
        link: "sosia:fact/100",
        kind: "project",
        name: "Orderbase",
        from: "2020",
        to: "2023",
        state: "yes",
        takenIn: false,
      },
      groups: [
        {
          kind: "employers",
          lines: [
            {
              name: "Larkspur Maps",
              link: "sosia:fact/1",
              state: "yes",
              takenIn: false,
              from: "2019",
              to: "2024",
              sources: [1],
            },
          ],
        },
      ],
      numbered: makeOpenedSources(1),
      held: 0,
    };

    const { rerender } = render(
      <Page opened={larkspur} state="ready" onOpen={onOpen} onBack={null} />,
    );

    // Waiting tie with suggestion id is NOT clickable as a link.
    expect(screen.queryByRole("link", { name: "Cut route lookup time in half" })).toBeNull();
    expect(screen.getByText("Cut route lookup time in half")).toBeTruthy();

    // Expand "All 14" before navigating away.
    await user.click(screen.getByRole("button", { name: "All 14" }));
    expect(screen.getByRole("link", { name: "Atlas module 14" })).toBeTruthy();

    // Click Orderbase -> calls onOpen with its link and element; href uses #/timeline?open=...
    const orderbaseLink = screen.getByRole("link", { name: "Orderbase" });
    expect(orderbaseLink.getAttribute("href")).toBe("#/timeline?open=sosia%3Afact%2F100");
    await user.click(orderbaseLink);
    expect(onOpen).toHaveBeenCalledWith("sosia:fact/100", orderbaseLink);

    // Switch to Orderbase with Back button.
    rerender(
      <Page opened={orderbase} state="ready" onOpen={onOpen} onBack={onBack} backLabel="Back to Larkspur Maps" />,
    );
    expect(screen.getByRole("heading", { level: 2, name: "Orderbase" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Back to Larkspur Maps" }));
    expect(onBack).toHaveBeenCalledTimes(1);

    // Return to Larkspur Maps with focusLink="sosia:fact/100" -> focus lands on Orderbase and "All 14" stayed open!
    rerender(
      <Page opened={larkspur} state="ready" onOpen={onOpen} onBack={null} focusLink="sosia:fact/100" />,
    );
    const restoredLink = screen.getByRole("link", { name: "Orderbase" });
    expect(document.activeElement).toBe(restoredLink);
    expect(screen.getByRole("link", { name: "Atlas module 14" })).toBeTruthy();
  });

  it("renders conflict directly under the head before claims and margin", () => {
    const conflictOpened: Opened = {
      fact: {
        id: 20,
        link: "sosia:fact/20",
        kind: "employer",
        name: "Bramblewick Cycles",
        from: "2016",
        to: "2019",
        state: "waits",
        takenIn: false,
        conflict: {
          print: "p-dates-20",
          kind: "dates",
          question: "q-dates-20",
          choices: [
            {
              choice: "a",
              label: "2016 to 2019",
              sources: [{ link: "sosia:document/1#line=3", name: "cv-2021.txt", passage: "Bramblewick Cycles, 2016–2019." }],
            },
            {
              choice: "b",
              label: "2017 to 2019",
              sources: [{ link: "sosia:document/2#line=8", name: "bio-2022.txt", passage: "Joined Bramblewick in 2017." }],
            },
          ],
        },
      },
      groups: [],
      numbered: makeOpenedSources(2),
      held: 0,
    };

    const { container } = render(<Page opened={conflictOpened} state="ready" onOpenSource={vi.fn()} />);
    const header = container.querySelector("header.pg-head") as HTMLElement;
    const conflict = container.querySelector("section.pg-conflict")!;
    const cols = container.querySelector(".pg-cols")!;
    expect(header.compareDocumentPosition(conflict) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(conflict.compareDocumentPosition(cols) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(conflict as HTMLElement).getByText("2016 to 2019")).toBeTruthy();
    expect(within(conflict as HTMLElement).getByText("2017 to 2019")).toBeTruthy();
  });

  it("renders empty job with no papers ('No source names a project here' + 'Only your own word') and omits empty margin", () => {
    const emptyJob: Opened = {
      fact: {
        id: 30,
        link: "sosia:fact/30",
        kind: "employer",
        name: "Moorhen Press",
        from: "2015",
        to: "2016",
        state: "yes",
        takenIn: false,
      },
      groups: [],
      numbered: [],
      held: 0,
    };

    render(<Page opened={emptyJob} state="ready" />);
    expect(screen.getByText(/No source names a project here/)).toBeTruthy();
    expect(screen.getByText(/Only your own word\./)).toBeTruthy();
    expect(screen.queryByRole("region", { name: /Where it is written/ })).toBeNull();
  });

  it("renders loading, error with Try again, mirror copy notice, and all piece kinds cleanly", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();

    const { rerender } = render(
      <Page opened={null} state="opening" headTitle="Larkspur Maps" onBack={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getByRole("status").textContent).toContain("Reading where it is written");
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();

    rerender(
      <Page opened={null} state="failed" headTitle="Larkspur Maps" onRetry={onRetry} onClose={vi.fn()} />,
    );
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Nothing was changed");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    const cert: Opened = {
      fact: {
        id: 50,
        link: "sosia:fact/50",
        kind: "certification",
        name: "Harbour Safety Level 2",
        from: "2021-05",
        to: null,
        state: "waits",
        takenIn: false,
      },
      groups: [
        {
          kind: "employers",
          lines: [
            {
              name: "Harbour Guild",
              link: "sosia:fact/51",
              state: "yes",
              takenIn: false,
              from: null,
              to: null,
              sources: [1],
            },
          ],
        },
      ],
      numbered: makeOpenedSources(1),
      held: 0,
    };

    rerender(<Page opened={cert} state="ready" mirror />);
    expect(screen.getByRole("heading", { level: 2, name: "Harbour Safety Level 2" })).toBeTruthy();
    expect(screen.getByText(/copy of what GigRadar holds/)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: /^Given by\s+1$/ })).toBeTruthy();
  });
});
