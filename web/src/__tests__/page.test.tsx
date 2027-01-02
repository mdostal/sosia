import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
    // The counts stand at the headings below, not in the head.
    expect(when.textContent).not.toMatch(/projects|clients|roles/);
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
    expect(heldLine.textContent).toContain("1 held piece, not shown.");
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

  it("restores expansion state synchronously on Back to a project beyond #5 (Atlas module 8) so focus lands directly on it", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const larkspur = makeLarkspurOpened();
    const atlas8: Opened = {
      fact: {
        id: 107,
        link: "sosia:fact/107",
        kind: "project",
        name: "Atlas module 8",
        from: "2020",
        to: "2023",
        state: "taken_in",
        takenIn: true,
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

    const { rerender } = render(<Page opened={larkspur} state="ready" onOpen={onOpen} onBack={null} />);

    // Expand "All 14", click Atlas module 8 (project #8, sosia:fact/107), and navigate into it.
    await user.click(screen.getByRole("button", { name: "All 14" }));
    const atlasLink = screen.getByRole("link", { name: "Atlas module 8" });
    expect(atlasLink.getAttribute("data-link")).toBe("sosia:fact/107");
    await user.click(atlasLink);
    expect(onOpen).toHaveBeenCalledWith("sosia:fact/107", atlasLink);

    rerender(
      <Page opened={atlas8} state="ready" onOpen={onOpen} onBack={vi.fn()} backLabel="Back to Larkspur Maps" />,
    );
    expect(screen.getByRole("heading", { level: 2, name: "Atlas module 8" })).toBeTruthy();

    // Return to Larkspur Maps with focusLink="sosia:fact/107": projects 6..14 must be expanded on the first commit
    // so focus lands on Atlas module 8 instead of falling back to h2.pg-title.
    rerender(
      <Page opened={larkspur} state="ready" onOpen={onOpen} onBack={null} focusLink="sosia:fact/107" />,
    );
    const restoredAtlas = screen.getByRole("link", { name: "Atlas module 8" });
    expect(document.activeElement).toBe(restoredAtlas);
    expect(screen.getByRole("link", { name: "Atlas module 14" })).toBeTruthy();
  });

  it("renders conflict headers cleanly across dates (start, end, full-range), employer_spelling, version, which_stay, one_or_two, and unknown kinds without 'undefined' or '0 sources say so'", () => {
    const baseSources = makeOpenedSources(2);
    const src1 = { link: "sosia:document/1#line=3", name: "cv-2021.txt", passage: "Bramblewick Cycles, 2016–2019." };
    const src2 = { link: "sosia:document/2#line=8", name: "bio-2022.txt", passage: "Joined Bramblewick in 2017." };

    // 1. dates start-date range conflict ("2016 to 2019" vs "2017 to 2019")
    const datesStartOpened: Opened = {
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
            { choice: "a", label: "2016 to 2019", sources: [src1] },
            { choice: "b", label: "2017 to 2019", sources: [src2] },
          ],
        },
      },
      groups: [],
      numbered: baseSources,
      held: 0,
    };

    const { container, rerender } = render(<Page opened={datesStartOpened} state="ready" onOpenSource={vi.fn()} />);
    const header = container.querySelector("header.pg-head") as HTMLElement;
    const conflict = container.querySelector("section.pg-conflict")!;
    const cols = container.querySelector(".pg-cols")!;
    expect(header.compareDocumentPosition(conflict) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(conflict.compareDocumentPosition(cols) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(header.querySelector(".pg-when")!.textContent).toBe("2016 or 2017 to 2019");
    expect(header.textContent!.toLowerCase()).not.toContain("undefined");
    expect(conflict.textContent!).not.toContain("0 sources say so");

    // 2. dates end-date conflict (range "2016–2019" vs "2016–2020" and bare "2019" vs "2020")
    for (const choices of [
      [
        { choice: "a", label: "2016–2019", sources: [src1] },
        { choice: "b", label: "2016–2020", sources: [src2] },
      ],
      [
        { choice: "a", label: "2019", sources: [src1] },
        { choice: "b", label: "2020", sources: [src2] },
      ],
    ]) {
      rerender(
        <Page
          opened={{
            ...datesStartOpened,
            fact: {
              ...datesStartOpened.fact,
              conflict: { print: "p-end", kind: "dates", question: "q-end", choices },
            },
          }}
          state="ready"
          onOpenSource={vi.fn()}
        />,
      );
      expect(container.querySelector(".pg-when")!.textContent).toBe("2016 to 2019 or 2020");
      expect(container.textContent!.toLowerCase()).not.toContain("undefined");
      expect(container.textContent!).not.toContain("0 sources say so");
    }

    // 3. dates end-date conflict with still going ("2016–2019" vs "2016–present")
    rerender(
      <Page
        opened={{
          ...datesStartOpened,
          fact: {
            ...datesStartOpened.fact,
            conflict: {
              print: "p-going",
              kind: "dates",
              question: "q-going",
              choices: [
                { choice: "a", label: "2016–2019", sources: [src1] },
                { choice: "b", label: "2016–present", sources: [src2] },
              ],
            },
          },
        }}
        state="ready"
        onOpenSource={vi.fn()}
      />,
    );
    expect(container.querySelector(".pg-when")!.textContent).toBe("2016 to 2019, or still going");
    expect(container.textContent!.toLowerCase()).not.toContain("undefined");

    // 4. dates full-range conflict ("2016–2019" vs "2017–2020")
    rerender(
      <Page
        opened={{
          ...datesStartOpened,
          fact: {
            ...datesStartOpened.fact,
            conflict: {
              print: "p-full",
              kind: "dates",
              question: "q-full",
              choices: [
                { choice: "a", label: "2016–2019", sources: [src1] },
                { choice: "b", label: "2017–2020", sources: [src2] },
              ],
            },
          },
        }}
        state="ready"
        onOpenSource={vi.fn()}
      />,
    );
    expect(container.querySelector(".pg-when")!.textContent).toBe("2016 to 2019");
    expect(container.querySelector(".pg-sure")!.textContent).toContain("2016–2019");
    expect(container.querySelector(".pg-sure")!.textContent).toContain("2017–2020");
    expect(container.textContent!.toLowerCase()).not.toContain("undefined");
    expect(container.textContent!).not.toContain("0 sources say so");

    // 5. employer_spelling with choice: "other" (sources: []) -> must NOT render "0 sources say so"
    rerender(
      <Page
        opened={{
          ...datesStartOpened,
          fact: {
            ...datesStartOpened.fact,
            name: "Gullwing Ferries",
            conflict: {
              print: "p-spell",
              kind: "employer_spelling",
              question: "q-spell",
              choices: [
                { choice: "s1", label: "Gullwing Ferries", sources: [src1] },
                { choice: "s2", label: "Gullwing Ferry Co", sources: [src2] },
                { choice: "other", label: "Different firms", sources: [] },
              ],
            },
          },
        }}
        state="ready"
        onOpenSource={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Gullwing Ferries or Gullwing Ferry Co");
    expect(container.textContent!.toLowerCase()).not.toContain("undefined");
    expect(container.textContent!).not.toContain("0 sources say so");

    // 6. which_stay -> must NOT overwrite page title with joined choice labels
    rerender(
      <Page
        opened={{
          ...datesStartOpened,
          fact: {
            id: 21,
            link: "sosia:fact/21",
            kind: "skill",
            name: "SQL",
            from: "2020",
            to: "2023",
            state: "waits",
            takenIn: false,
            conflict: {
              print: "p-stay",
              kind: "which_stay",
              question: "q-stay",
              choices: [
                { choice: "node:1", label: "Larkspur Maps (2018–2020)", sources: [src1] },
                { choice: "node:2", label: "Larkspur Maps (2022–2024)", sources: [src2] },
              ],
            },
          },
        }}
        state="ready"
        onOpenSource={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("SQL");
    expect(container.querySelector(".pg-sure")!.textContent).toContain("fits more than one stay");
    expect(container.textContent!.toLowerCase()).not.toContain("undefined");
    expect(container.textContent!).not.toContain("0 sources say so");

    // 7. one_or_two -> must NOT overwrite page title with joined choice labels
    rerender(
      <Page
        opened={{
          ...datesStartOpened,
          fact: {
            id: 22,
            link: "sosia:fact/22",
            kind: "role",
            name: "Workshop manager",
            from: "2020",
            to: "2022",
            state: "waits",
            takenIn: false,
            conflict: {
              print: "p-one-two",
              kind: "one_or_two",
              question: "q-one-two",
              choices: [
                { choice: "one", label: "One job: Workshop manager / Evening class teacher (2020–2022)", sources: [src1, src2] },
                { choice: "two", label: "Two jobs: Workshop manager and Evening class teacher (2020–2022)", sources: [src1, src2] },
              ],
            },
          },
        }}
        state="ready"
        onOpenSource={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Workshop manager");
    expect(container.querySelector(".pg-sure")!.textContent).toContain("one job or two");
    expect(container.textContent!.toLowerCase()).not.toContain("undefined");
    expect(container.textContent!).not.toContain("0 sources say so");

    // 8. Any other / custom question kind (e.g. "title") -> preserves page title, zero "undefined" / "0 sources say so"
    rerender(
      <Page
        opened={{
          ...datesStartOpened,
          fact: {
            id: 23,
            link: "sosia:fact/23",
            kind: "role",
            name: "Systems developer",
            from: "2020",
            to: "2022",
            state: "waits",
            takenIn: false,
            conflict: {
              print: "p-title",
              kind: "title" as unknown as "one_or_two",
              question: "q-title",
              choices: [
                { choice: "a", label: "Systems developer", sources: [src1] },
                { choice: "b", label: "Senior developer", sources: [src2] },
              ],
            },
          },
        }}
        state="ready"
        onOpenSource={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Systems developer");
    expect(container.textContent!.toLowerCase()).not.toContain("undefined");
    expect(container.textContent!).not.toContain("0 sources say so");
  });

  it("uses a single underline class (.pg-a without .mo-line) on linked piece names", () => {
    render(<Page opened={makeLarkspurOpened()} state="ready" onOpen={vi.fn()} />);
    const orderbaseLink = screen.getByRole("link", { name: "Orderbase" });
    expect(orderbaseLink.classList.contains("pg-a")).toBe(true);
    expect(orderbaseLink.classList.contains("mo-line")).toBe(false);
  });

  it("reconciles open line-source placement and aria-controls when toggling between narrow and wide layout (including source > 5)", async () => {
    const user = userEvent.setup();
    const larkspur = makeLarkspurOpened();
    const { container, rerender } = render(
      <Page opened={larkspur} state="ready" narrow onOpen={vi.fn()} onOpenSource={vi.fn()} />,
    );

    // Reveal sources 4..7 on Orderbase in narrow (single-column) mode and open source 7 inline.
    const orderbaseLi = screen.getByRole("link", { name: "Orderbase" }).closest("li.pg-line") as HTMLElement;
    const orderbaseRow = orderbaseLi.querySelector(":scope > .pg-row") as HTMLElement;
    await user.click(within(orderbaseRow).getByRole("button", { name: "+4 more sources" }));
    const ref7 = within(orderbaseRow).getByRole("button", { name: /Source 7,/ });
    await user.click(ref7);

    // Inline box is rendered and matches aria-controls; margin does not show source 7 yet.
    const inlineId = ref7.getAttribute("aria-controls")!;
    expect(inlineId).toContain("-inline-");
    const inlineEl = document.getElementById(inlineId);
    expect(inlineEl).toBeTruthy();
    expect(inlineEl!.textContent).toContain("Made-up source passage 7");
    expect(ref7.getAttribute("aria-expanded")).toBe("true");

    // Flip to wide (two-column) mode -> moves source 7 to the margin, auto-expands "All 11", updates aria-controls!
    rerender(<Page opened={larkspur} state="ready" narrow={false} onOpen={vi.fn()} onOpenSource={vi.fn()} />);
    expect(orderbaseLi.querySelector(":scope > .pg-inline-src")).toBeNull();
    const marginId = ref7.getAttribute("aria-controls")!;
    expect(marginId).toContain("-src-body-7");
    const marginBody = document.getElementById(marginId)!;
    expect(marginBody).toBeTruthy();
    expect(marginBody.hidden).toBe(false);
    expect(marginBody.textContent).toContain("Made-up source passage 7");

    // Flip back to narrow mode -> moves source 7 back inline under Orderbase and updates aria-controls!
    rerender(<Page opened={larkspur} state="ready" narrow onOpen={vi.fn()} onOpenSource={vi.fn()} />);
    expect(marginBody.hidden).toBe(true);
    const inlineAgainId = ref7.getAttribute("aria-controls")!;
    expect(inlineAgainId).toContain("-inline-");
    const inlineAgainEl = document.getElementById(inlineAgainId)!;
    expect(inlineAgainEl).toBeTruthy();
    expect(inlineAgainEl.textContent).toContain("Made-up source passage 7");
    expect(container.querySelectorAll(".pg-inline-src")).toHaveLength(1);
  });

  it("renders empty job with no papers ('No source names a project here', and your own word at the head) and omits empty margin", () => {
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
      head: { sources: 0, heldSources: 0, presence: seen() },
    };

    const { container } = render(<Page opened={emptyJob} state="ready" />);
    expect(screen.getByText(/No source names a project here/)).toBeTruthy();
    expect(container.querySelector(".pg-sure")!.textContent).toBe("You said yes · only your own word");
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
    expect(screen.getByRole("heading", { level: 3, name: /^Where it belongs\s+1$/ })).toBeTruthy();
  });

  it("explains the '?' mark on a project line of an opened job for pointer, keyboard focus and screen readers", () => {
    const openedJob: Opened = {
      fact: {
        id: 10,
        link: "sosia:fact/10",
        kind: "role",
        name: "Senior software developer",
        from: "2019-01",
        to: "2023-06",
        state: "yes",
        takenIn: false,
      },
      groups: [
        {
          kind: "projects",
          lines: [
            {
              name: "Print orders",
              link: "sosia:fact/21",
              state: "waits",
              takenIn: false,
              from: "2020-02",
              to: "2022-08",
              sources: [1, 2],
            },
          ],
        },
      ],
      numbered: makeOpenedSources(2),
      held: 0,
    };

    render(<Page opened={openedJob} state="ready" canAnswer />);
    const mark = screen.getByRole("img", { name: "that it belongs to this job waits for your yes" });
    expect(mark.getAttribute("tabindex")).toBe("0");
    const box = mark.querySelector<HTMLElement>(".mk-tip-box")!;
    expect(box.hidden).toBe(true);
    fireEvent.mouseEnter(mark);
    expect(box.hidden).toBe(false);
    expect(box.textContent).toBe("that it belongs to this job waits for your yes");
    fireEvent.mouseLeave(mark);
    fireEvent.focus(mark);
    expect(box.hidden).toBe(false);
    fireEvent.keyDown(mark, { key: "Escape" });
    expect(box.hidden).toBe(true);
  });
});

/** Nothing on file for anything, but for what is named. */
const seen = (more: Partial<NonNullable<Opened["head"]>["presence"]> = {}): NonNullable<Opened["head"]>["presence"] => ({
  sources: "none", employer: "none", project: "none", client: "none", technology: "none", used: "none", under: "none", start: "none", end: "none", ...more,
});

describe("Opened page says only what is so (rt-82, review of b983e743)", () => {
  const line = (id: number, name: string, more: Partial<OpenedLine> = {}): OpenedLine => ({
    name,
    link: `sosia:fact/${id}`,
    state: "yes",
    takenIn: false,
    from: null,
    to: null,
    sources: [1],
    ...more,
  });
  const job = (groups: Opened["groups"], fact: Partial<Opened["fact"]> = {}): Opened => ({
    fact: { id: 10, link: "sosia:fact/10", kind: "role", name: "Weaver", from: "2019-01", to: "going", state: "yes", takenIn: false, ...fact },
    groups,
    numbered: makeOpenedSources(2),
    held: 0,
  });
  const textOf = (name: string) => screen.getByText(name).closest("li")!.textContent ?? "";

  it("never shows a piece that only came from GigRadar as a yes", () => {
    const { container } = render(
      <Page opened={job([{ kind: "technologies", lines: [line(21, "Perl", { state: "gigradar" })] }], { state: "gigradar" })} state="ready" canAnswer />,
    );
    expect(textOf("Perl")).not.toMatch(/\bYes\b/);
    expect(within(screen.getByText("Perl").closest("li")!).getByRole("img", { name: "that you used it here waits for your yes" })).toBeTruthy();
    expect(container.querySelector(".pg-sure")!.textContent).not.toMatch(/you said yes/i);
  });

  it("says nothing of a missing end on a line", () => {
    render(
      <Page
        opened={job([
          { kind: "projects", lines: [line(21, "Shuttle", { from: "2020-02" })] },
          { kind: "results", lines: [line(22, "Won loom prize", { from: "2021-06" })] },
          { kind: "certificates", lines: [line(23, "Loom safety", { from: "2012-05" })] },
        ])}
        state="ready"
        canAnswer
      />,
    );
    expect(textOf("Shuttle")).toContain("from Feb 2020");
    expect(textOf("Won loom prize")).toContain("Jun 2021");
    expect(textOf("Won loom prize")).not.toContain("from");
    expect(textOf("Loom safety")).toContain("May 2012");
    for (const name of ["Shuttle", "Won loom prize", "Loom safety"]) expect(textOf(name)).not.toMatch(/not on file|no source|own word/i);
  });

  it("puts what is tied only to the employer under its own part", () => {
    render(
      <Page
        opened={job([
          { kind: "technologies", lines: [line(21, "Warping")] },
          { kind: "projects", at: "Loomworks", atId: 7, lines: [line(22, "Shuttle", { state: "waits" })] },
          { kind: "technologies", at: "Loomworks", atId: 7, lines: [line(23, "Dye kit")] },
        ])}
        state="ready"
        canAnswer
      />,
    );
    const titles = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(titles.filter((t) => t === "Tied to Loomworks itself")).toHaveLength(1);
    const part = screen.getByRole("region", { name: "Tied to Loomworks itself" });
    expect(within(part).getByText("Shuttle")).toBeTruthy();
    expect(within(part).getByText("Dye kit")).toBeTruthy();
    expect(within(part).queryByText("Warping")).toBeNull();
    expect(within(part).getByRole("img", { name: "that it belongs to this job waits for your yes" })).toBeTruthy();
  });

  it("gives two employers of one name a heading each, says both on a shared line, and the kind of two of one name", () => {
    render(
      <Page
        opened={job([
          { kind: "technologies", lines: [line(31, "Queues", { sameName: "skill" }), line(32, "Queues", { sameName: "concept" })] },
          { kind: "technologies", at: "Harbor", atId: 1, lines: [line(33, "Kit", { ats: ["Harbor", "Harbor"] })] },
          { kind: "technologies", at: "Harbor", atId: 2, lines: [line(34, "Rope")] },
        ])}
        state="ready"
      />,
    );
    const parts = screen.getAllByRole("region", { name: "Tied to Harbor itself" });
    expect(parts).toHaveLength(2);
    expect(within(parts[0]!).getByText("At Harbor and Harbor")).toBeTruthy();
    expect(within(parts[0]!).queryByText("Rope")).toBeNull();
    expect(within(parts[1]!).getByText("Rope")).toBeTruthy();
    expect(screen.getByText("concept")).toBeTruthy();
    expect(screen.getByText("skill")).toBeTruthy();
  });

  it("says the row's number of sources at the head, and links where a thing was used", () => {
    const head = { sources: 1, heldSources: 0, presence: seen({ sources: "there", under: "there" }) };
    const { container } = render(<Page opened={{ ...job([{ kind: "technologies", lines: [line(21, "Warping")] }]), head }} state="ready" />);
    expect(container.querySelector(".pg-sure")!.textContent).toContain("1 source");
    expect(container.querySelector(".pg-sure")!.textContent).not.toContain("agree");
    cleanup();
    const onOpen = vi.fn();
    const skill: Opened = {
      ...job([], { kind: "skill", name: "SQLite", from: null, to: null }),
      head: { ...head, useSpans: [{ from: "2008-06", to: "going" }], usedAt: [{ id: 3, kind: "employer", name: "Harbor" }, { id: 4, kind: "employer", name: "Loomworks" }] },
    };
    const used = render(<Page opened={skill} state="ready" onOpen={onOpen} />);
    expect(used.container.querySelector(".pg-when")!.textContent).toBe("Jun 2008, still going");
    expect(used.container.querySelector(".pg-ties")!.textContent).toBe("Used at 2 jobs: Harbor, Loomworks");
    expect(used.container.textContent).not.toMatch(/not tied to any work|nothing else on file/i);
    fireEvent.click(screen.getByRole("link", { name: "Loomworks" }));
    expect(onOpen.mock.calls[0]![0]).toBe("sosia:fact/4");
    cleanup();
    const client: Opened = {
      ...job([], { kind: "client", name: "Tansy", from: null, to: null }),
      head: { ...head, clientOf: [{ project: { id: 5, kind: "project", name: "Print orders" }, at: [{ id: 3, kind: "employer", name: "Harbor" }] }] },
    };
    const of = render(<Page opened={client} state="ready" />);
    expect(of.container.querySelector(".pg-ties")!.textContent).toBe("A client of Print orders at Harbor");
    expect(of.container.textContent).not.toMatch(/freelance/i);
  });

  it("calls nothing your own word that you have not said yes to", () => {
    const page: Opened = { ...job([], { state: "waits" }), numbered: [], head: { sources: 0, heldSources: 0, presence: seen() } };
    const { container } = render(<Page opened={page} state="ready" />);
    expect(container.textContent).toContain("No source on file");
    expect(container.textContent).not.toMatch(/only your own word/i);
  });

  it("gives the two parts of two employers of one name ids of their own", () => {
    const { container } = render(
      <Page opened={job([{ kind: "projects", at: "Harbor", atId: 1, lines: [line(31, "Berths")] }, { kind: "projects", at: "Harbor", atId: 2, lines: [line(32, "Cranes")] }])} state="ready" />,
    );
    const ids = [...container.querySelectorAll(".pg-sub-group")].map((el) => el.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });
});

describe("the page of a technology, a project, a client, a certificate and every other kind (rt-81)", () => {
  const line = (id: number, name: string, more: Partial<OpenedLine> = {}): OpenedLine => ({ name, link: `sosia:fact/${id}`, state: "yes", takenIn: false, from: null, to: null, sources: [], ...more });
  const there = Object.fromEntries(["sources", "employer", "project", "client", "technology", "used", "under", "start", "end"].map((k) => [k, "there"])) as NonNullable<Opened["head"]>["presence"];
  const pageOf = (kind: Opened["fact"]["kind"], name: string, groups: Opened["groups"], more: Partial<Opened> = {}, presence: Partial<typeof there> = {}): Opened => ({
    fact: { id: 1, link: "sosia:fact/1", kind, name, from: null, to: null, state: "yes", takenIn: false },
    groups,
    numbered: makeOpenedSources(2),
    held: 0,
    head: { sources: 1, heldSources: 0, presence: { ...there, ...presence } },
    ...more,
  });
  const corrigan = line(2, "Corrigan & Vale Print", { from: "2009", to: "2012", sources: [1] });
  const orders = line(4, "Print orders", { from: "2016", to: "2017", state: "taken_in", takenIn: true, sources: [2], under: [{ kind: "clients", lines: [line(5, "Tansy & Rook")] }, { kind: "results", lines: [line(6, "Half the turnaround")] }] });
  const larkspur = line(3, "Larkspur Maps", { from: "2016", to: "2017", state: "taken_in", takenIn: true, under: [{ kind: "projects", lines: [orders] }] });
  const waits = line(7, "Harrow & Finch", { from: "2020", to: "2021", state: "waits", suggestion: "s41", sources: [2] });
  const text = (selector: string, root: ParentNode = document) => root.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim() ?? null;

  it("says in how many jobs a technology was used and when, and lists each place once, oldest first", () => {
    const { container } = render(<Page opened={pageOf("skill", "Orderbase", [{ kind: "employers", lines: [corrigan, larkspur, waits] }])} state="ready" onOpen={() => {}} />);
    expect(text(".pg-when")).toBe("Used in 2 jobs, 2009 to 2012 and 2016 to 2017");
    expect(text(".pg-ties")).toBeNull();
    expect(text(".pg-sec-h")).toBe("Where you used it in 2 jobs");
    const places = [...container.querySelectorAll(".pg-sec > .pg-list > .pg-line")];
    expect(places.map((place) => text(".pg-a", place))).toEqual(["Corrigan & Vale Print", "Larkspur Maps", "Harrow & Finch"]);
    for (const name of ["Corrigan & Vale Print", "Larkspur Maps"]) expect(container.textContent!.split(name)).toHaveLength(2);
    // The employer is the heading of its part: what says so, and how sure it is, stands at the line under it.
    expect(places[0]!.querySelector(":scope > .pg-row .pg-ref")).toBeNull();
    expect(text(".pg-sub-list .pg-row", places[0]!)).toBe("From your time there 2009 to 2012Yes1");
    expect(places[1]!.textContent).not.toContain("From your time there");
    expect([...places[1]!.querySelectorAll(".pg-sub-k")].map((k) => k.textContent)).toEqual(["for", "result"]);
    // What waits is listed with its mark, and followed like the rest.
    expect(within(places[2] as HTMLElement).getByRole("img", { name: "that you used it here waits for your yes" })).toBeTruthy();
    expect(within(places[2] as HTMLElement).getByRole("link", { name: "Harrow & Finch" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Answer on the card" }).getAttribute("href")).toBe("#/waiting?card=s41");
    expect(screen.getByRole("link", { name: "Undo what was taken in" }).getAttribute("href")).toBe("#/waiting?tab=auto");
  });

  it("marks a source that says no at its number and in the margin, and the line that nobody decided as one sources disagree on", () => {
    const numbered = makeOpenedSources(2, [2]);
    const { container } = render(<Page opened={pageOf("skill", "Orderbase", [{ kind: "employers", lines: [line(2, "Corrigan & Vale Print", { from: "2009", to: "2012", state: "waits", sources: [1, 2] }), line(3, "Larkspur Maps", { sources: [1, 2] })] }], { numbered })} state="ready" />);
    const [open, decided] = [...container.querySelectorAll(".pg-sec > .pg-list > .pg-line")];
    expect(open!.textContent).toContain("Sources disagree");
    expect(decided!.textContent).not.toContain("Sources disagree");
    expect(within(open as HTMLElement).getByRole("button", { name: /^Source 2, .*, says no$/ })).toBeTruthy();
    const [yes, no] = [...container.querySelectorAll("li.pg-src")];
    expect(yes!.textContent).toContain("2 lines here");
    expect(no!.textContent).toContain("Says no");
    expect(no!.textContent).not.toMatch(/lines? here/);
  });

  it("offers nothing to answer on a copy of GigRadar", () => {
    render(<Page opened={pageOf("skill", "Orderbase", [{ kind: "employers", lines: [waits] }])} state="ready" mirror />);
    expect(screen.queryByRole("link", { name: "Answer on the card" })).toBeNull();
  });

  it("gives no year to what has none, and never fills a gap between two times", () => {
    const at = (...lines: OpenedLine[]) => {
      cleanup();
      render(<Page opened={pageOf("skill", "Orderbase", [{ kind: "employers", lines }], {}, { start: lines.some((l) => l.from) ? "there" : "none", end: "none" })} state="ready" />);
      return text(".pg-when");
    };
    expect(at(line(2, "Alder"))).toBe("Used in 1 job, years not on file");
    expect(at(corrigan, line(2, "Alder"))).toBe("Used in 2 jobs, 2009 to 2012, some years not on file");
    expect(at(line(2, "Alder", { from: "2009", to: "2012" }), line(3, "Birch", { from: "2013", to: "2014" }))).toBe("Used in 2 jobs, 2009 to 2014");
    expect(at(line(2, "Alder", { from: "2009", to: "2012" }), line(3, "Birch", { from: "2014", to: "going" }))).toBe("Used in 2 jobs, 2009 to 2012 and 2014, still going");
    // Two projects at one job with years between them: the stay is no single time of use.
    const two = line(3, "Birch", { from: "2009", to: "2018", under: [{ kind: "projects", lines: [line(8, "First", { from: "2009", to: "2010" }), line(9, "Last", { from: "2017", to: "2018" })] }] });
    expect(at(two)).toBe("Used in 1 job, 2009 to 2010 and 2017 to 2018");
  });

  it("counts a stay once, also with a tie to that employer or a project there of which nobody knows the stay", () => {
    const first = line(3, "Larkspur Maps", { from: "2009", to: "2011", under: [{ kind: "projects", lines: [line(8, "First", { from: "2009", to: "2011" })] }] });
    const second = line(3, "Larkspur Maps", { from: "2016", to: "2018", under: [{ kind: "projects", lines: [line(9, "Last", { from: "2016", to: "2018" })] }] });
    const at = (...lines: OpenedLine[]) => {
      cleanup();
      render(<Page opened={pageOf("skill", "Orderbase", [{ kind: "employers", lines }])} state="ready" />);
      // Counted or not, each is listed.
      expect(document.querySelectorAll(".pg-sec > .pg-list > .pg-line")).toHaveLength(lines.length);
      return [text(".pg-when"), text(".pg-sec-h")];
    };
    const itself = line(3, "Larkspur Maps", { noStay: true, sources: [1] });
    // A tie to a dated stay itself has the years; an undated project in it takes none away.
    expect(at({ ...first, sources: [1], under: undefined }, { ...corrigan, under: [{ kind: "projects", lines: [line(11, "Proof sheets")] }] })[0]).toBe("Used in 2 jobs, 2009 to 2012");
    const undated = line(3, "Larkspur Maps", { noStay: true, under: [{ kind: "projects", lines: [line(10, "Some atlas")] }] });
    for (const loose of [itself, undated]) {
      expect(at(first, second, loose)).toEqual(["Used in 2 jobs, 2009 to 2011 and 2016 to 2018", "Where you used it in 2 jobs"]);
      expect(at(first, loose)).toEqual(["Used in 1 job, 2009 to 2011", "Where you used it in 1 job"]);
      // Where it is all there is, or the stay beside it only waits, it is a job.
      expect(at(loose)[1]).toBe("Where you used it in 1 job");
      expect(at({ ...first, state: "waits", under: [] }, loose)[1]).toBe("Where you used it in 1 job");
      expect(at(corrigan, loose)[1]).toBe("Where you used it in 2 jobs");
    }
  });

  it("says what was built right under a project's head, as plain text, and only the first line in a list", () => {
    const built = "Built the order desk that prints labels for forty shops.";
    const project = pageOf("project", "Order desk", []);
    const of = (fact: Partial<Opened["fact"]>) => {
      cleanup();
      return render(<Page opened={{ ...project, fact: { ...project.fact, ...fact } }} state="ready" />).container;
    };
    const shown = of({ summary: `${built} <b>Bold</b>` });
    expect(text(".pg-built", shown)).toBe(`${built} <b>Bold</b>`);
    expect(shown.querySelector(".pg-head")!.nextElementSibling!.className).toBe("pg-built");
    expect(text(".pg-built", of({ summaryHeld: true }))).toBe("What was built is not shown.");
    expect(of({}).querySelector(".pg-built")).toBeNull();
    cleanup();
    const list = [{ kind: "projects" as const, lines: [line(4, "Order desk", { summary: built }), line(5, "Shelf labels")] }];
    const { container } = render(<Page opened={pageOf("employer", "Larkspur Maps", list)} state="ready" />);
    expect([...container.querySelectorAll(".pg-row")].map((row) => text(".pg-built-line", row))).toEqual([built, null]);
    cleanup();
    const { container: tech } = render(<Page opened={pageOf("skill", "Orderbase", [{ kind: "employers", lines: [line(3, "Larkspur Maps", { from: "2016", to: "2017", under: list })] }])} state="ready" />);
    expect(text(".pg-built-line", tech)).toBe(built);
  });

  it("counts a project without an employer as a project, and a stay whose project has the yes", () => {
    const stay = line(3, "Larkspur Maps", { from: "2012", to: "2018", state: "waits", suggestion: "s9", under: [{ kind: "projects", lines: [line(4, "Print orders", { from: "2016", to: "2017" })] }] });
    render(<Page opened={pageOf("skill", "Orderbase", [{ kind: "employers", lines: [stay] }, { kind: "projects", lines: [line(8, "Evening atlas", { from: "2014", to: "2014" })] }])} state="ready" />);
    expect(text(".pg-when")).toBe("Used in 1 job and 1 project, some time in 2014 and 2016 to 2017");
    expect(screen.getByText("A project")).toBeTruthy();
  });

  it.each([
    ["none", "Not tied to any work."],
    ["not_shown", "Where you used it is not shown."],
  ] as const)("says once that a technology is tied to nothing (%s), beside the button that says where", (used, said) => {
    const { container } = render(<Page opened={pageOf("skill", "Press tools", [], { held: used === "none" ? 0 : 1 }, { used, under: used, start: used, end: used })} state="ready" onOpen={() => {}} onOpenSource={() => {}} />);
    expect(text(".pg-none")).toBe(said);
    expect(container.textContent!.toLowerCase().split(said.slice(0, -1).toLowerCase())).toHaveLength(2);
    expect(text(".pg-when")).toBeNull();
    // The sentence and what can be done about it are one line (rt-85).
    expect(screen.getByText(said).parentElement!.contains(screen.getByRole("button", { name: "Say where" }))).toBe(true);
  });

  it("keeps the talks closed, says that they are no use, and opens a talk from its line", async () => {
    const onOpenSource = vi.fn();
    const talks = Array.from({ length: 11 }, (_, i) => line(0, `Talk ${i + 1}`, { link: `sosia:recording/${i + 1}#turn=2`, state: "waits", from: "2024-01-05" }));
    const opened = pageOf("skill", "Orderbase", [{ kind: "employers", lines: [corrigan] }, { kind: "talks", lines: talks }], { held: 2 });
    const { rerender } = render(<Page opened={opened} state="ready" onOpenSource={onOpenSource} />);
    const button = screen.getByRole("button", { name: "Also came up in 11 talks" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Talk 1")).toBeNull();
    expect(text(".pg-sure")).not.toMatch(/talk|wait/);
    await userEvent.click(button);
    expect(screen.getByText("Talking about it is not using it, so these give no years.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Talk 1" }));
    expect(onOpenSource.mock.calls[0]![0]).toBe("sosia:recording/1#turn=2");
    expect(screen.getByText("2 held pieces, not shown.")).toBeTruthy();
    rerender(<Page opened={{ ...opened, groups: [{ kind: "talks", lines: Array.from({ length: 50 }, (_, i) => talks[i % 11]!) }] }} state="ready" />);
    expect(screen.getByRole("button", { name: "Also came up in 50 or more talks" })).toBeTruthy();
  });

  it("shows a project's employer, client, technologies and result under headings of its own", () => {
    render(
      <Page
        opened={{
          ...pageOf("project", "Print orders", [
            { kind: "employers", lines: [line(3, "Larkspur Maps")] },
            { kind: "clients", lines: [line(5, "Tansy & Rook")] },
            { kind: "technologies", lines: [line(9, "Orderbase")] },
            { kind: "results", lines: [line(6, "Half the turnaround")] },
          ]),
          fact: { id: 4, link: "sosia:fact/4", kind: "project", name: "Print orders", from: "2016-02", to: "2017-08", state: "yes", takenIn: false },
        }}
        state="ready"
        onOpen={() => {}}
      />,
    );
    expect(text(".pg-when")).toBe("Feb 2016 to Aug 2017");
    expect([...document.querySelectorAll(".pg-sec-h")].map((h) => h.textContent)).toEqual(["Where it belongs 1", "For whom 1", "What you used 1", "What came of it 1"]);
    for (const name of ["Larkspur Maps", "Tansy & Rook", "Orderbase", "Half the turnaround"]) expect(screen.getByRole("link", { name })).toBeTruthy();
  });

  it("gives a client the years of the work for them, and no job in the head that the list has", () => {
    const opened = pageOf("client", "Tansy & Rook", [
      { kind: "employers", lines: [line(3, "Larkspur Maps")] },
      { kind: "projects", lines: [line(4, "Print orders", { ats: ["Larkspur Maps"], from: "2016", to: "2017", under: [{ kind: "technologies", lines: [line(9, "Orderbase")] }] })] },
    ]);
    opened.head!.clientOf = [{ project: { id: 4, kind: "project", name: "Print orders" }, at: [{ id: 3, kind: "employer", name: "Larkspur Maps" }] }];
    render(<Page opened={opened} state="ready" />);
    expect(text(".pg-when")).toBe("2016 to 2017");
    expect(text(".pg-ties")).toBeNull();
    expect([...document.querySelectorAll(".pg-sec-h")].map((h) => h.textContent)).toEqual(["Where 1", "What you did for them 1"]);
    expect(screen.getByText("At Larkspur Maps")).toBeTruthy();
  });

  it("says what a certificate says, each with the papers that give it, and 'Not shown' for what only a held one gives", () => {
    const certificate = (head: NonNullable<Opened["head"]>["certificate"], from: string | null = "2019-03-14"): Opened => {
      const made = pageOf("certification", "Brazing level 2", [{ kind: "employers", lines: [line(3, "Ostler & Finch")] }, { kind: "technologies", lines: [line(9, "Brazing", { sources: [1] })] }]);
      return {
        ...made,
        fact: { ...made.fact, name: "Brazing level 2", from, to: "2024-03" },
        numbered: [
          { n: 1, link: "sosia:document/5#line=1", name: "brazing-certificate.pdf", passage: "Brazing level 2, GSF-0419, 14 Mar 2019 to 2024-03. Guild of Small Forges", also: [] },
          { n: 2, link: "sosia:document/6#line=4", name: "profile.txt", passage: "Guild of Small Forges, 2019", also: [] },
        ],
        head: { ...made.head!, certificate: head },
      };
    };
    const { container } = render(<Page opened={certificate({ version: "2", issuer: "Guild of Small Forges", credentialId: "GSF-0419", paper: null, seen: { version: "there", issuer: "there", number: "there", paper: "there" } })} state="ready" />);
    expect(text(".pg-when")).toBe("Earned Mar 2019, ran out Mar 2024, from Guild of Small Forges, number GSF-0419");
    const says = () => [...container.querySelector(".pg-sec")!.querySelectorAll(".pg-row")].map((row) => [row.querySelector(".pg-lead")!.textContent!.trim(), text(".pg-name", row), [...row.querySelectorAll(".pg-ref")].map((ref) => ref.textContent)]);
    expect(says()).toEqual([["Earned", "Mar 2019", ["1"]], ["Ran out", "Mar 2024", ["1"]], ["Number", "GSF-0419", ["1"]], ["Given by", "Guild of Small Forges", ["1", "2"]]]);
    // An employer it is tied to did not give it.
    expect([...container.querySelectorAll(".pg-sec-h")].map((h) => h.textContent)).toEqual(["What it says", "Where it belongs 1", "What it shows that you know 1"]);
    cleanup();
    const held = render(<Page opened={certificate({ version: "2", issuer: null, credentialId: null, paper: null, seen: { version: "there", issuer: "not_shown", number: "not_shown", paper: "not_shown" } })} state="ready" />);
    expect(held.container.textContent).toContain("Number Not shown");
    expect(held.container.textContent).toContain("Given by Not shown");
    expect(held.container.textContent).not.toMatch(/not on file/i);
  });

  it("lists what another kind is tied to by what it is", () => {
    render(<Page opened={pageOf("milestone", "Drew two atlases", [{ kind: "employers", lines: [larkspur] }, { kind: "technologies", lines: [line(9, "Lettering")] }, { kind: "others", lines: [line(12, "Type school", { sameName: "education" })] }])} state="ready" />);
    expect([...document.querySelectorAll(".pg-sec-h")].map((h) => h.textContent)).toEqual(["Where it belongs 1", "Technologies 1", "Also tied to 1"]);
    expect(screen.getByText("School")).toBeTruthy();
  });
});
