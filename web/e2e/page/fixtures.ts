// Made-up Opened fixtures for every state of rt-79 (PANT-4874).
// Public repo: every person, firm, product and paper name is invented.
import type { Opened, OpenedLine, OpenedSource } from "../../src/parts/Page.tsx";

export function makeSources(count: number, againstNums: number[] = []): OpenedSource[] {
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    const line = n * 10;
    return {
      n,
      link: `sosia:document/${n}#line=${line}`,
      name: `career-notes-${n}.txt, line ${line}`,
      passage: `Made-up passage ${n} describing work on Larkspur Maps and Orderbase.`,
      ...(againstNums.includes(n) ? { against: true as const } : {}),
      also: n === 1 ? [{ link: "sosia:document/99#line=4", name: "career-copy.txt", passage: "Close copy." }] : [],
    };
  });
}

function makeLarkspurFull(): Opened {
  const projects: OpenedLine[] = Array.from({ length: 14 }, (_, i) => {
    const n = i + 1;
    return {
      name: i === 0 ? "Orderbase" : `Atlas module ${n}`,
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
    };
  });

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
      {
        kind: "certificates",
        lines: [
          {
            name: "Harbour Safety Level 2",
            link: "sosia:fact/50",
            state: "yes",
            takenIn: false,
            from: "2021-05",
            to: null,
            sources: [4],
          },
        ],
      },
    ],
    numbered: makeSources(11, [2]),
    held: 1,
  };
}

export const OPENED_FIXTURES: Record<string, Opened> = {
  "sosia:fact/1": makeLarkspurFull(),
  "sosia:fact/100": {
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
    ],
    numbered: makeSources(2),
    held: 0,
  },
  "sosia:fact/302": {
    fact: {
      id: 302,
      link: "sosia:fact/302",
      kind: "client",
      name: "Tansy & Rook",
      from: "2021",
      to: "2022",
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
      {
        kind: "projects",
        lines: [
          {
            name: "Orderbase",
            link: "sosia:fact/100",
            state: "yes",
            takenIn: false,
            from: "2020",
            to: "2023",
            sources: [1],
          },
        ],
      },
    ],
    numbered: makeSources(1),
    held: 0,
  },
  "sosia:fact/301": {
    fact: {
      id: 301,
      link: "sosia:fact/301",
      kind: "skill",
      name: "SQL",
      from: "2017",
      to: "2024",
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
            state: "taken_in",
            takenIn: true,
            from: "2019",
            to: "2024",
            sources: [1, 2],
          },
          {
            name: "Bramblewick Cycles",
            link: "sosia:fact/9",
            state: "yes",
            takenIn: false,
            from: "2017",
            to: "2019",
            sources: [3],
          },
        ],
      },
      {
        kind: "certificates",
        lines: [
          {
            name: "Harbour Safety Level 2",
            link: "sosia:fact/50",
            state: "yes",
            takenIn: false,
            from: "2021-05",
            to: null,
            sources: [2],
          },
        ],
      },
    ],
    numbered: makeSources(3),
    held: 0,
  },
  "sosia:fact/50": {
    fact: {
      id: 50,
      link: "sosia:fact/50",
      kind: "certification",
      name: "Harbour Safety Level 2",
      from: "2021-05",
      to: null,
      state: "yes",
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
      {
        kind: "technologies",
        lines: [
          {
            name: "SQL",
            link: "sosia:fact/301",
            state: "taken_in",
            takenIn: true,
            from: "2021",
            to: "2024",
            sources: [1],
          },
        ],
      },
    ],
    numbered: makeSources(1),
    held: 0,
  },
  "sosia:fact/2": {
    fact: {
      id: 2,
      link: "sosia:fact/2",
      kind: "employer",
      name: "Quill Kilns",
      from: "2018",
      to: "2019",
      state: "yes",
      takenIn: false,
    },
    groups: [
      {
        kind: "roles",
        lines: [
          {
            name: "Kiln technician",
            link: "sosia:fact/21",
            state: "yes",
            takenIn: false,
            from: "2018",
            to: "2019",
            sources: [1],
          },
        ],
      },
    ],
    numbered: makeSources(1),
    held: 0,
  },
  "sosia:fact/3": {
    fact: {
      id: 3,
      link: "sosia:fact/3",
      kind: "employer",
      name: "Moorhen Press",
      from: "2015",
      to: "2016",
      state: "yes",
      takenIn: false,
    },
    groups: [],
    numbered: makeSources(1),
    held: 0,
    head: { sources: 1, heldSources: 0, presence: { sources: "there", employer: "none", project: "none", client: "none", technology: "none", used: "none", under: "none", start: "none", end: "none" } },
  },
  "sosia:fact/4": {
    fact: {
      id: 4,
      link: "sosia:fact/4",
      kind: "employer",
      name: "Alder Studio",
      from: "2014",
      to: "2015",
      state: "yes",
      takenIn: false,
    },
    groups: [],
    numbered: [],
    held: 0,
    head: { sources: 0, heldSources: 0, presence: { sources: "none", employer: "none", project: "none", client: "none", technology: "none", used: "none", under: "none", start: "none", end: "none" } },
  },
  "sosia:fact/5": {
    fact: {
      id: 5,
      link: "sosia:fact/5",
      kind: "project",
      name: "Cinder Dock",
      from: "2022",
      to: "2023",
      state: "waits",
      takenIn: false,
    },
    groups: [
      {
        kind: "employers",
        lines: [
          {
            name: "Larkspur Maps",
            link: "sosia:fact/1",
            state: "waits",
            takenIn: false,
            from: "2019",
            to: "2024",
            sources: [1],
          },
        ],
      },
    ],
    numbered: makeSources(1),
    held: 0,
  },
  "sosia:fact/6": {
    fact: {
      id: 6,
      link: "sosia:fact/6",
      kind: "project",
      name: "Harbour timetable",
      from: "2020",
      to: "2022",
      state: "taken_in",
      takenIn: true,
    },
    groups: [
      {
        kind: "employers",
        lines: [
          {
            name: "Gullwing Ferries",
            link: "sosia:fact/61",
            state: "taken_in",
            takenIn: true,
            from: "2019",
            to: "2022",
            sources: [1, 2, 3],
          },
        ],
      },
    ],
    numbered: makeSources(3),
    held: 0,
  },
  "sosia:fact/7": {
    fact: {
      id: 7,
      link: "sosia:fact/7",
      kind: "project",
      name: "Night dispatch",
      from: "2021",
      to: "2022",
      state: "waits",
      takenIn: false,
      conflict: {
        print: "p-no-7",
        kind: "source_no",
        question: "q-no-7",
        choices: [
          {
            choice: "stays",
            label: "Stays on file",
            sources: [{ link: "sosia:document/1#line=10", name: "career-notes-1.txt, line 10", passage: "Led Night dispatch at Gullwing." }],
          },
          {
            choice: "goes",
            label: "Source says no",
            sources: [{ link: "sosia:document/2#line=20", name: "career-notes-2.txt, line 20", passage: "Did not run Night dispatch.", against: true }],
          },
        ],
      },
    },
    groups: [
      {
        kind: "roles",
        lines: [
          {
            name: "Dispatch coordinator",
            link: "sosia:fact/71",
            state: "waits",
            takenIn: false,
            from: "2021",
            to: "2022",
            sources: [1, 2],
          },
        ],
      },
    ],
    numbered: makeSources(2, [2]),
    held: 0,
  },
  "sosia:fact/8": {
    fact: {
      id: 8,
      link: "sosia:fact/8",
      kind: "project",
      name: "River Ledger",
      from: "2022",
      to: "2024",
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
    numbered: makeSources(1),
    held: 2,
  },
  "sosia:fact/9": {
    fact: {
      id: 9,
      link: "sosia:fact/9",
      kind: "employer",
      name: "Bramblewick Cycles",
      from: "2016",
      to: "2019",
      state: "waits",
      takenIn: false,
      conflict: {
        print: "p-dates-9",
        kind: "dates",
        question: "q-dates-9",
        choices: [
          {
            choice: "a",
            label: "2016 to 2019",
            sources: [{ link: "sosia:document/1#line=10", name: "career-notes-1.txt, line 10", passage: "Bramblewick Cycles, 2016 to 2019." }],
          },
          {
            choice: "b",
            label: "2017 to 2019",
            sources: [{ link: "sosia:document/2#line=20", name: "career-notes-2.txt, line 20", passage: "Joined Bramblewick Cycles in 2017." }],
          },
        ],
      },
    },
    groups: [
      {
        kind: "roles",
        lines: [
          {
            name: "Frame engineer",
            link: "sosia:fact/91",
            state: "yes",
            takenIn: false,
            from: "2016",
            to: "2019",
            sources: [1, 2],
          },
        ],
      },
    ],
    numbered: makeSources(2),
    held: 0,
  },
  "sosia:fact/107": {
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
    numbered: makeSources(1),
    held: 0,
  },
  "sosia:fact/11": {
    fact: {
      id: 11,
      link: "sosia:fact/11",
      kind: "employer",
      name: "Gullwing Ferries",
      from: "2019",
      to: "2022",
      state: "waits",
      takenIn: false,
      conflict: {
        print: "p-spell-11",
        kind: "employer_spelling",
        question: "q-spell-11",
        choices: [
          {
            choice: "s1",
            label: "Gullwing Ferries",
            sources: [{ link: "sosia:document/1#line=10", name: "career-notes-1.txt, line 10", passage: "Gullwing Ferries, 2019–2022." }],
          },
          {
            choice: "s2",
            label: "Gullwing Ferry Co",
            sources: [{ link: "sosia:document/2#line=20", name: "career-notes-2.txt, line 20", passage: "Gullwing Ferry Co, 2019–2022." }],
          },
          {
            choice: "other",
            label: "Different firms",
            sources: [],
          },
        ],
      },
    },
    groups: [],
    numbered: makeSources(2),
    held: 0,
  },
  "sosia:fact/12": {
    fact: {
      id: 12,
      link: "sosia:fact/12",
      kind: "skill",
      name: "SQL",
      from: "2020",
      to: "2023",
      state: "waits",
      takenIn: false,
      conflict: {
        print: "p-stay-12",
        kind: "which_stay",
        question: "q-stay-12",
        choices: [
          {
            choice: "node:1",
            label: "Larkspur Maps (2018–2020)",
            sources: [{ link: "sosia:document/1#line=10", name: "career-notes-1.txt, line 10", passage: "Used SQL on first stay." }],
          },
          {
            choice: "node:2",
            label: "Larkspur Maps (2022–2024)",
            sources: [{ link: "sosia:document/2#line=20", name: "career-notes-2.txt, line 20", passage: "Used SQL on second stay." }],
          },
        ],
      },
    },
    groups: [],
    numbered: makeSources(2),
    held: 0,
  },
  "sosia:fact/13": {
    fact: {
      id: 13,
      link: "sosia:fact/13",
      kind: "role",
      name: "Workshop manager",
      from: "2020",
      to: "2022",
      state: "waits",
      takenIn: false,
      conflict: {
        print: "p-one-two-13",
        kind: "one_or_two",
        question: "q-one-two-13",
        choices: [
          {
            choice: "one",
            label: "One job: Workshop manager / Evening class teacher (2020–2022)",
            sources: [{ link: "sosia:document/1#line=10", name: "career-notes-1.txt, line 10", passage: "Workshop manager, 2020–2022." }],
          },
          {
            choice: "two",
            label: "Two jobs: Workshop manager and Evening class teacher (2020–2022)",
            sources: [{ link: "sosia:document/2#line=20", name: "career-notes-2.txt, line 20", passage: "Evening class teacher, 2020–2022." }],
          },
        ],
      },
    },
    groups: [],
    numbered: makeSources(2),
    held: 0,
  },
  "sosia:fact/14": {
    fact: {
      id: 14,
      link: "sosia:fact/14",
      kind: "employer",
      name: "Bramblewick Cycles",
      from: "2016",
      to: "2019",
      state: "waits",
      takenIn: false,
      conflict: {
        print: "p-full-dates-14",
        kind: "dates",
        question: "q-full-dates-14",
        choices: [
          {
            choice: "a",
            label: "2016–2019",
            sources: [{ link: "sosia:document/1#line=10", name: "career-notes-1.txt, line 10", passage: "Bramblewick Cycles, 2016–2019." }],
          },
          {
            choice: "b",
            label: "2017–2020",
            sources: [{ link: "sosia:document/2#line=20", name: "career-notes-2.txt, line 20", passage: "Bramblewick Cycles, 2017–2020." }],
          },
        ],
      },
    },
    groups: [],
    numbered: makeSources(2),
    held: 0,
  },
};
