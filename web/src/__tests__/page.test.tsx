import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Page, type PageGroup, type PageLine, type PageSource } from "../parts/Page.tsx";

const makeSources = (n: number): PageSource[] =>
  Array.from({ length: n }, (_, i) => ({
    n: i + 1,
    link: `sosia:document/${i + 1}#line=1`,
    name: `paper-${i + 1}.txt, line 1`,
    passage: `Made-up passage from paper ${i + 1}.`,
  }));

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
