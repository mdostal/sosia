// Strictly made-up career data for brief F (career-questions).
// Every person, employer, project, product, certificate, and paper is made up.
// Approved names: Larkspur Maps, Corrigan & Vale Print, Orderbase, Press tools, Print orders, Tansy & Rook, Marlo Quill.
globalThis.QData = (() => {
  const SRC = {
    li: ["Your profile on LinkedIn", "Profile"],
    cv18: ["resume-2018.pdf", "Resume"],
    cv16: ["cv-2016.pdf", "Resume"],
    old: ["old-resume.docx", "Resume"],
    web: ["Your website, /work", "Website"],
    ref: ["reference-letter.pdf", "Letter"],
    cvp: ["corrigan-reference.pdf", "Letter"],
    hr19: ["corrigan-letter-2019.pdf", "Letter"],
    notes: ["tile-service-notes.md", "Notes"],
    inv: ["invoices.csv", "Table"],
    repo: ["map-tiles-proxy", "Repository"],
    plan: ["proof-sheets-plan.docx", "Document"],
    cert4: ["orderbase-cert-notes.md", "Notes"],
    cert5: ["training-log-2019.docx", "Document"],
    braz: ["brazing-certificate.pdf", "Certificate"],
    walk: ["Workshop walkthrough", "Recording"],
    book: ["order-book-notes.md", "Notes"],
    jig: ["jig-planner", "Repository"],
    cls: ["evening-class-plan.docx", "Document"],
  };

  // All 6 required question types (plus all three D84 one-or-two-jobs examples).
  // Neither side is ever preselected. Distinct source counts are shown plainly.
  const QUESTIONS = {
    years: {
      id: "q-years",
      kind: "years",
      heading: "Which one is right?",
      about: "Start at Larkspur Maps",
      aboutLink: "Larkspur Maps",
      pill: "conflict",
      pillText: "Which one?",
      allowOther: true,
      otherLabel: "When did you start at Larkspur Maps?",
      otherHint: "A year is enough, such as 2018.",
      otherPlaceholder: "2018",
      shared: "your work at Larkspur Maps without a start year",
      sides: [
        {
          id: "2018",
          value: "Started in 2018",
          button: "2018",
          sources: [
            { k: "cv18", place: "page 1", quote: "Larkspur Maps, <mark>started in 2018</mark> as Senior software developer." },
            { k: "ref", place: "page 1", quote: "Marlo Quill <mark>joined Larkspur Maps in 2018</mark> and led our order tools." },
          ],
        },
        {
          id: "2019",
          value: "Started in 2019",
          button: "2019",
          sources: [
            { k: "li", place: "under Experience", quote: "Larkspur Maps · Senior software developer · <mark>2019</mark> – 2022" },
          ],
        },
      ],
      extraChoices: [],
    },
    "jobs-eng": {
      id: "q-jobs-eng",
      kind: "jobs",
      heading: "One job or two?",
      about: "Same years (2015 to 2018) at Corrigan & Vale Print",
      aboutLink: "Corrigan & Vale Print",
      pill: "conflict",
      pillText: "Which one?",
      allowOther: true,
      otherLabel: "What was your title there?",
      otherHint: "Write the title as you want it on file.",
      otherPlaceholder: "Order systems engineer",
      shared: "your time at Corrigan & Vale Print (2015 to 2018)",
      sides: [
        {
          id: "se",
          value: "Software engineer",
          button: "Only “Software engineer”",
          sources: [
            { k: "cv18", place: "page 1", quote: "Corrigan &amp; Vale Print: <mark>Software engineer</mark>, 2015 to 2018, order tools and Press tools." },
          ],
        },
        {
          id: "me",
          value: "Mechanical engineer",
          button: "Only “Mechanical engineer”",
          sources: [
            { k: "li", place: "under Experience", quote: "Corrigan &amp; Vale Print · <mark>Mechanical engineer</mark> · 2015 – 2018" },
          ],
        },
      ],
      extraChoices: [{ id: "both", button: "Both, they were two jobs" }],
    },
    "jobs-lead": {
      id: "q-jobs-lead",
      kind: "jobs",
      heading: "One job or two?",
      about: "Same years (2016 to 2018) at Larkspur Maps",
      aboutLink: "Larkspur Maps",
      pill: "conflict",
      pillText: "Which one?",
      allowOther: true,
      otherLabel: "What was your title there?",
      otherHint: "Write the title as you want it on file.",
      otherPlaceholder: "Press desk coordinator",
      shared: "your time at Larkspur Maps (2016 to 2018)",
      sides: [
        {
          id: "lead",
          value: "Team lead",
          button: "Only “Team lead”",
          sources: [
            { k: "ref", place: "page 1", quote: "From 2016 to 2018 Marlo Quill served as <mark>Team lead</mark> on the map press desk." },
          ],
        },
        {
          id: "assist",
          value: "Team assistant",
          button: "Only “Team assistant”",
          sources: [
            { k: "old", place: "page 2", quote: "Larkspur Maps: <mark>Team assistant</mark>, 2016 to 2018." },
          ],
        },
      ],
      extraChoices: [{ id: "both", button: "Both, they were two jobs" }],
    },
    "jobs-rank": {
      id: "q-jobs-rank",
      kind: "jobs",
      heading: "One job or two?",
      about: "Same years (2013 to 2015) at Larkspur Maps",
      aboutLink: "Larkspur Maps",
      pill: "conflict",
      pillText: "Which one?",
      allowOther: true,
      otherLabel: "What was your title there?",
      otherHint: "Write the title as you want it on file.",
      otherPlaceholder: "Software developer",
      shared: "your time at Larkspur Maps (2013 to 2015)",
      sides: [
        {
          id: "jr",
          value: "Junior developer",
          button: "Only “Junior developer”",
          sources: [
            { k: "cv16", place: "page 1", quote: "Larkspur Maps, <mark>Junior developer</mark>, 2013 to 2015." },
          ],
        },
        {
          id: "sr",
          value: "Senior developer",
          button: "Only “Senior developer”",
          sources: [
            { k: "web", place: "part 2", quote: "Larkspur Maps (2013 to 2015) — <mark>Senior developer</mark> on route sheets." },
          ],
        },
      ],
      extraChoices: [{ id: "both", button: "Both, they were two jobs" }],
    },
    spelling: {
      id: "q-spelling",
      kind: "spelling",
      heading: "Are these the same employer?",
      about: "Two spellings found in your papers — settling this groups their lines together",
      aboutLink: "Corrigan & Vale Print",
      pill: "conflict",
      pillText: "Which one?",
      allowOther: true,
      otherLabel: "Employer name",
      otherHint: "Write the spelling you want on file.",
      otherPlaceholder: "Corrigan & Vale Print",
      shared: "both names left separate until you say",
      sides: [
        {
          id: "cvp1",
          value: "Corrigan & Vale Print",
          button: "Same: “Corrigan & Vale Print”",
          sources: [
            { k: "cvp", place: "page 1", quote: "At <mark>Corrigan &amp; Vale Print</mark> Marlo Quill ran our Orderbase desk." },
            { k: "li", place: "under Experience", quote: "<mark>Corrigan &amp; Vale Print</mark> · Software developer · 2009 – 2012" },
            { k: "old", place: "page 2", quote: "<mark>Corrigan &amp; Vale Print</mark>, 2009 to 2012." },
          ],
        },
        {
          id: "cvp2",
          value: "Corrigan and Vale Printing",
          button: "Same: “Corrigan and Vale Printing”",
          sources: [
            { k: "inv", place: "row 14", quote: "<mark>Corrigan and Vale Printing</mark>; Press tools setup; 2011; paid" },
          ],
        },
      ],
      extraChoices: [{ id: "two", button: "Two different employers" }],
    },
    saysno: {
      id: "q-saysno",
      kind: "saysno",
      heading: "Did you use Perl at Larkspur Maps?",
      about: "One source says no to this line",
      aboutLink: "Larkspur Maps",
      pill: "disagree",
      pillText: "Sources disagree",
      allowOther: false,
      shared: "Perl left out of Larkspur Maps until another source speaks",
      sides: [
        {
          id: "yes",
          value: "You used Perl there",
          button: "Yes, I used Perl there",
          sources: [
            { k: "old", place: "page 1", quote: "Larkspur Maps: much of my work was in <mark>Perl</mark>." },
            { k: "cv18", place: "page 2", quote: "Tools at Larkspur Maps: <mark>Perl</mark>, among others." },
          ],
        },
        {
          id: "no",
          value: "You did not use Perl there",
          button: "No, I did not use Perl there",
          saysNo: true,
          sources: [
            { k: "ref", place: "page 2", quote: "They came from a Perl shop, but <mark>we never used Perl here</mark>." },
          ],
        },
      ],
      extraChoices: [],
    },
    version: {
      id: "q-version",
      kind: "version",
      heading: "Which version is right?",
      about: "Orderbase specialist, from Ostler & Finch",
      aboutLink: "Ostler & Finch",
      pill: "conflict",
      pillText: "Which one?",
      allowOther: true,
      otherLabel: "Certificate version",
      otherHint: "Such as Version 3 or no version.",
      otherPlaceholder: "Version 4.2",
      shared: "Orderbase specialist without a version number",
      sides: [
        {
          id: "v4",
          value: "Version 4",
          button: "Version 4",
          sources: [
            { k: "cert4", place: "line 9", quote: "Passed Orderbase specialist (<mark>version 4</mark>) with Ostler &amp; Finch." },
          ],
        },
        {
          id: "v5",
          value: "Version 5",
          button: "Version 5",
          sources: [
            { k: "cert5", place: "page 1", quote: "Ostler &amp; Finch certificate: Orderbase specialist, <mark>version 5</mark>." },
          ],
        },
      ],
      extraChoices: [],
    },
    stay: {
      id: "q-stay",
      kind: "stay",
      heading: "Which stay?",
      about: "Press tools at Corrigan & Vale Print — one source names the employer without a year",
      aboutLink: "Corrigan & Vale Print",
      pill: "conflict",
      pillText: "Which one?",
      allowOther: false,
      shared: "Press tools tied to Corrigan & Vale Print without a stay",
      tieNote: { k: "old", place: "page 2", quote: "Used <mark>Press tools at Corrigan &amp; Vale Print</mark>." },
      sides: [
        {
          id: "stay1",
          value: "Mar 2009 to Aug 2012",
          button: "Mar 2009 to Aug 2012",
          sources: [
            { k: "cvp", place: "page 1", quote: "Corrigan &amp; Vale Print, <mark>March 2009 to August 2012</mark>. Kept the order desk running." },
          ],
        },
        {
          id: "stay2",
          value: "Mar 2018 to Nov 2019",
          button: "Mar 2018 to Nov 2019",
          sources: [
            { k: "hr19", place: "page 1", quote: "Returned to Corrigan &amp; Vale Print from <mark>March 2018 to November 2019</mark> for press desk work." },
          ],
        },
      ],
      extraChoices: [{ id: "both", button: "Both stays" }],
    },
  };

  // Job card definitions. Each card follows career-page's structure with ticks before every undisputed line.
  // Every undisputed line starts ticked; one with a single source explicitly says "one source so far".
  function makeLarkspurCard({ includeJobsQ = false, lineChanged = false, halfDone = false, timelineContext = false } = {}) {
    const roles = [
      {
        id: "r-start",
        name: "Larkspur Maps — start year",
        when: "2018 or 2019 to 2022",
        question: "years",
        src: ["cv18", "ref", "li"],
        no: [],
      },
      {
        id: "r-sr",
        name: "Senior software developer",
        when: "Jun 2014 to Feb 2018",
        also: "Also written as: Developer",
        state: "auto",
        src: ["cv18", "cv16", "ref"],
        no: [],
        quotes: {
          cv18: ["page 1", "Larkspur Maps: <mark>Senior software developer</mark>, June 2014 to February 2018."],
          cv16: ["page 1", "Larkspur Maps, <mark>Developer</mark>, since June 2014."],
          ref: ["page 1", "Marlo Quill was our <mark>Senior software developer</mark> from June 2014 to February 2018."],
        },
      },
      {
        id: "r-sw",
        name: "Software developer",
        when: "Sep 2012 to May 2014",
        state: "waiting",
        src: ["li", "old"],
        no: [],
        quotes: {
          li: ["under Experience", "Larkspur Maps · <mark>Software developer</mark> · Sep 2012 – May 2014"],
          old: ["page 2", "<mark>Software developer</mark>, Larkspur Maps, September 2012 to May 2014."],
        },
      },
    ];
    if (includeJobsQ) {
      roles.push(
        { id: "r-lead", name: "Team lead or Team assistant", when: "2016 to 2018", question: "jobs-lead", src: ["ref", "old"], no: [] },
        { id: "r-rank", name: "Junior developer or Senior developer", when: "2013 to 2015", question: "jobs-rank", src: ["cv16", "web"], no: [] }
      );
    }

    const projects = [
      {
        id: "p-print",
        name: "Print orders",
        when: "Feb 2016 to Aug 2017",
        whom: "Tansy & Rook",
        state: "one",
        oneSource: true,
        src: ["cv18"],
        no: [],
        changed: lineChanged,
        quotes: {
          cv18: ["page 1", "Larkspur Maps: moved <mark>Print orders</mark> for Tansy &amp; Rook from paper to Orderbase, Feb 2016 to Aug 2017."],
        },
        subs: [
          {
            k: "used",
            lines: [
              {
                id: "t-ob",
                name: "Orderbase",
                state: "one",
                oneSource: true,
                src: ["cv18"],
                no: [],
                quotes: {
                  cv18: ["page 1", "Print orders: moved order desk for Tansy &amp; Rook to <mark>Orderbase</mark>."],
                },
              },
              {
                id: "t-ts",
                name: "TypeScript",
                state: "auto",
                src: ["cv18", "web"],
                no: [],
                quotes: {
                  cv18: ["page 1", "Print orders front end built in <mark>TypeScript</mark>."],
                  web: ["part 1", "Print orders at Larkspur Maps, written in <mark>TypeScript</mark>."],
                },
              },
            ],
          },
          {
            k: "result",
            lines: [
              {
                id: "res-day",
                name: "orders printed the same day",
                state: "auto",
                src: ["cv18", "ref"],
                no: [],
                quotes: {
                  cv18: ["page 1", "Before, an order took three days. After, <mark>orders were printed the same day</mark>."],
                  ref: ["page 2", "Our customers got <mark>their prints on the day they ordered</mark>."],
                },
              },
            ],
          },
        ],
      },
      {
        id: "p-route",
        name: "Route sheets",
        when: "Nov 2015 to May 2016",
        whom: "Nettlebed Farm",
        state: "auto",
        src: ["li", "web"],
        no: [],
        unticked: halfDone,
        quotes: {
          li: ["under Experience", "Larkspur Maps: <mark>Route sheets</mark> for Nettlebed Farm, Nov 2015 to May 2016."],
          web: ["part 2", "<mark>Route sheets</mark>. Made at Larkspur Maps for Nettlebed Farm, Nov 2015 to May 2016."],
        },
        subs: [
          {
            k: "used",
            lines: [
              {
                id: "t-node",
                name: "Node.js",
                state: "auto",
                src: ["li", "web"],
                no: [],
                unticked: halfDone,
                quotes: {
                  li: ["under Experience", "Route sheets service in <mark>Node.js</mark>."],
                  web: ["part 2", "Route sheets built with <mark>Node.js</mark>."],
                },
              },
            ],
          },
        ],
      },
      {
        id: "p-tile",
        name: "Map tile service",
        when: "Mar 2013 to Oct 2015",
        state: "auto",
        src: ["notes", "repo", "li"],
        no: [],
        quotes: {
          notes: ["line 3", "Larkspur Maps, <mark>Map tile service</mark>: started March 2013, handed over October 2015."],
          repo: ["its first page", "<mark>Map tile service</mark>, written at Larkspur Maps, Mar 2013 to Oct 2015."],
          li: ["under Experience", "Larkspur Maps: <mark>Map tile service</mark>, Mar 2013 to Oct 2015."],
        },
        subs: [],
      },
    ];

    const loose = [
      {
        id: "u-perl",
        name: "Perl",
        when: "2012 to 2018",
        question: "saysno",
        src: ["old", "cv18"],
        no: ["ref"],
      },
      {
        id: "u-sql",
        name: "SQL",
        state: "one",
        oneSource: true,
        src: ["old"],
        no: [],
        quotes: {
          old: ["page 2", "Larkspur Maps: daily reporting in <mark>SQL</mark>."],
        },
      },
      {
        id: "u-git",
        name: "Git",
        state: "auto",
        src: ["repo", "web"],
        no: [],
        quotes: {
          repo: ["its first page", "Larkspur Maps repositories tracked in <mark>Git</mark>."],
          web: ["part 1", "Larkspur Maps: moved press templates into <mark>Git</mark>."],
        },
      },
    ];

    const clients = [
      {
        id: "c-tr",
        name: "Tansy & Rook",
        soft: "for Print orders",
        projects: ["p-print"],
        state: "one",
        oneSource: true,
        src: ["cv18"],
        no: [],
        quotes: {
          cv18: ["page 1", "Larkspur Maps: moved Print orders for <mark>Tansy &amp; Rook</mark> from paper to Orderbase."],
        },
      },
      {
        id: "c-nf",
        name: "Nettlebed Farm",
        soft: "for Route sheets",
        projects: ["p-route"],
        state: "auto",
        src: ["li", "web"],
        no: [],
        unticked: halfDone,
        quotes: {
          li: ["under Experience", "Larkspur Maps: Route sheets for <mark>Nettlebed Farm</mark>."],
          web: ["part 2", "Route sheets at Larkspur Maps for <mark>Nettlebed Farm</mark>."],
        },
      },
    ];

    return {
      id: "card-larkspur",
      suggestionId: "s41",
      kind: "employer",
      title: "Larkspur Maps",
      when: "Sep 2012 to Feb 2018 · 3 roles, 3 projects and 2 clients",
      held: 1,
      timelineContext,
      halfDone,
      blocks: [
        { id: "roles", title: "Roles", lines: roles },
        { id: "projects", title: "Projects", lines: projects },
        { id: "loose", title: "Used there, project not named", lines: loose },
        { id: "clients", title: "For whom", lines: clients },
      ],
    };
  }

  function makeCorriganCard({ includeSpelling = true, includeStay = true, includeJobsEng = false } = {}) {
    const roles = [
      ...(includeSpelling
        ? [{ id: "cv-spell", name: "Corrigan & Vale Print or Corrigan and Vale Printing", when: "employer spelling", question: "spelling", src: ["cvp", "li", "old", "inv"], no: [] }]
        : []),
      ...(includeJobsEng
        ? [{ id: "cv-jobs", name: "Software engineer or Mechanical engineer", when: "2015 to 2018", question: "jobs-eng", src: ["cv18", "li"], no: [] }]
        : [
            {
              id: "cv-dev",
              name: "Software developer",
              when: "Mar 2009 to Aug 2012",
              state: "auto",
              src: ["old", "li", "cvp"],
              no: [],
              quotes: {
                old: ["page 2", "<mark>Software developer</mark>, Corrigan &amp; Vale Print, March 2009 to August 2012."],
                li: ["under Experience", "Corrigan &amp; Vale Print · <mark>Software developer</mark> · Mar 2009 – Aug 2012"],
                cvp: ["page 1", "Marlo Quill worked as <mark>Software developer</mark> from March 2009 to August 2012."],
              },
            },
          ]),
    ];

    const projects = [
      {
        id: "cv-pq",
        name: "Print queue",
        when: "Apr 2010 to Jul 2012",
        state: "auto",
        src: ["old", "cvp"],
        no: [],
        quotes: {
          old: ["page 2", "Corrigan &amp; Vale Print: <mark>Print queue</mark>, April 2010 to July 2012."],
          cvp: ["page 1", "At Corrigan &amp; Vale Print they led <mark>Print queue</mark>, April 2010 to July 2012."],
        },
        subs: [
          {
            k: "used",
            lines: [
              {
                id: "cv-ob",
                name: "Orderbase",
                state: "auto",
                src: ["old", "cvp", "li"],
                no: [],
                quotes: {
                  old: ["page 2", "At Corrigan &amp; Vale Print I ran the order desk on <mark>Orderbase</mark>."],
                  cvp: ["page 1", "Nobody here knew our <mark>Orderbase</mark> desk better."],
                  li: ["under Experience", "Corrigan &amp; Vale Print. <mark>Orderbase</mark> on the order desk."],
                },
              },
            ],
          },
          {
            k: "result",
            lines: [
              {
                id: "cv-res",
                name: "the queue kept its order after a power cut",
                state: "one",
                oneSource: true,
                src: ["cvp"],
                no: [],
                quotes: {
                  cvp: ["page 1", "Print queue: <mark>the queue kept its order after a power cut</mark>."],
                },
              },
            ],
          },
        ],
      },
    ];

    const loose = [
      ...(includeStay
        ? [{ id: "cv-press", name: "Press tools", when: "which stay?", question: "stay", src: ["old", "cvp", "hr19"], no: [] }]
        : [
            {
              id: "cv-press-plain",
              name: "Press tools",
              state: "auto",
              src: ["old", "cvp"],
              no: [],
              quotes: {
                old: ["page 2", "At Corrigan &amp; Vale Print I kept the <mark>Press tools</mark> in order."],
                cvp: ["page 1", "Maintained our <mark>Press tools</mark> from 2009 to 2012."],
              },
            },
          ]),
      {
        id: "cv-ps",
        name: "PostScript",
        state: "one",
        oneSource: true,
        src: ["old"],
        no: [],
        quotes: {
          old: ["page 2", "Corrigan &amp; Vale Print: wrote <mark>PostScript</mark> templates for proof sheets."],
        },
      },
    ];

    return {
      id: "card-corrigan",
      suggestionId: "s52",
      kind: "employer",
      title: "Corrigan & Vale Print",
      when: "Mar 2009 to Aug 2012 · and Mar 2018 to Nov 2019",
      held: 0,
      blocks: [
        { id: "roles", title: "Roles", lines: roles },
        { id: "projects", title: "Projects", lines: projects },
        { id: "loose", title: "Used there, project not named", lines: loose },
      ],
    };
  }

  function makeBramblewickShortCard() {
    return {
      id: "card-bramblewick",
      suggestionId: "s63",
      kind: "employer",
      title: "Bramblewick Cycles",
      when: "Since Mar 2018 · 1 role and 2 projects",
      held: 2,
      blocks: [
        {
          id: "roles",
          title: "Roles",
          lines: [
            {
              id: "bc-role",
              name: "Frame builder and tools developer",
              when: "since Mar 2018",
              state: "auto",
              src: ["li", "web", "walk"],
              no: [],
              quotes: {
                li: ["under Experience", "Bramblewick Cycles · <mark>Frame builder and tools developer</mark> · Mar 2018 – present"],
                web: ["part 1", "<mark>Frame builder and tools developer</mark> at Bramblewick Cycles since March 2018."],
                walk: ["at 04:12", "at Bramblewick Cycles I am the <mark>frame builder and tools developer</mark>"],
              },
            },
          ],
        },
        {
          id: "projects",
          title: "Projects",
          lines: [
            {
              id: "bc-jig",
              name: "Jig planner",
              when: "from Jan 2022, end not on file",
              state: "auto",
              src: ["jig", "walk"],
              no: [],
              quotes: {
                jig: ["its first page", "<mark>Jig planner</mark>, written at Bramblewick Cycles, from January 2022."],
                walk: ["at 11:20", "and at Bramblewick Cycles we built <mark>Jig planner</mark> from January 2022"],
              },
              subs: [
                {
                  k: "used",
                  lines: [
                    {
                      id: "bc-wasm",
                      name: "WebAssembly",
                      state: "one",
                      oneSource: true,
                      src: ["jig"],
                      no: [],
                      quotes: { jig: ["its first page", "Jig planner geometry runs in <mark>WebAssembly</mark>."] },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
  }

  // 130-line card: 1 role + 43 projects + 86 technologies = 130 lines, grouped by year, saved in parts (ends first), stopped at 60.
  function makeCard130() {
    const A = ["Spring", "Autumn", "Bench", "Route", "Wheel", "Paint", "Order", "Parts", "Trail"];
    const B = ["planner", "ledger", "label sheet", "stock count", "price list"];
    const T = ["TypeScript", "SQL", "Python", "React", "Docker", "Git", "Rust", "CSS", "SQLite", "Node.js"];
    const PAPERS = ["li", "web", "walk", "book", "jig"];
    const projects = A.flatMap((a) => B.map((b) => `${a} ${b}`)).slice(0, 43).map((name, i) => {
      const y = 2025 - (i % 8);
      const dated = i % 5 !== 4;
      const one = i % 4 === 1;
      const src = one ? [PAPERS[i % 5]] : [PAPERS[i % 5], PAPERS[(i + 1) % 5]];
      const mkQuotes = (what) => Object.fromEntries(src.map((k) => [k, ["page 1", `Bramblewick Cycles: <mark>${what}</mark>${dated ? `, ${y}` : ""}.`]]));
      return {
        id: `b130-p-${i}`,
        name,
        year: dated ? String(y) : "Without dates",
        when: dated ? `Jan ${y} to Jun ${y}` : "some time at Bramblewick Cycles",
        state: one ? "one" : "auto",
        oneSource: one,
        src,
        no: [],
        quotes: mkQuotes(name),
        subs: [
          {
            k: "used",
            lines: [0, 3].map((k) => {
              const tn = T[(i + k) % T.length];
              const tOne = (i + k) % 3 === 0;
              const tSrc = tOne ? src.slice(0, 1) : src;
              return {
                id: `b130-t-${i}-${k}`,
                name: tn,
                state: tOne ? "one" : "auto",
                oneSource: tOne,
                src: tSrc,
                no: [],
                quotes: Object.fromEntries(tSrc.map((s) => [s, ["page 1", `${name}: built with <mark>${tn}</mark>.`]])),
              };
            }),
          },
        ],
      };
    });

    return {
      id: "card-130",
      suggestionId: "s130",
      kind: "employer",
      title: "Bramblewick Cycles",
      when: "Since Mar 2018 · 1 role, 43 projects and 86 technologies",
      held: 2,
      is130: true,
      blocks: [
        {
          id: "roles",
          title: "Roles",
          lines: [
            {
              id: "b130-role",
              name: "Frame builder and tools developer",
              when: "since Mar 2018",
              state: "auto",
              src: ["li", "web", "walk"],
              no: [],
              quotes: {
                li: ["under Experience", "Bramblewick Cycles · <mark>Frame builder and tools developer</mark> · Mar 2018 – present"],
                web: ["part 1", "<mark>Frame builder and tools developer</mark> at Bramblewick Cycles."],
                walk: ["at 04:12", "frame builder and tools developer at Bramblewick Cycles"],
              },
            },
          ],
        },
        { id: "projects", title: "Projects", groupedByYear: true, lines: projects },
      ],
    };
  }

  // Giver of certificates: full (Ostler & Finch) and few (Guild of Small Forges).
  function makeGiverFullCard() {
    return {
      id: "card-giver-full",
      suggestionId: "s71",
      kind: "giver",
      title: "Ostler & Finch",
      when: "Giver of certificates · 4 certificates and what they show",
      held: 0,
      blocks: [
        {
          id: "certs",
          title: "Certificates",
          lines: [
            {
              id: "g-ob",
              name: "Orderbase specialist",
              when: "2019, version unsure",
              question: "version",
              src: ["cert4", "cert5"],
              no: [],
            },
            {
              id: "g-a11y",
              name: "Web accessibility",
              when: "earned Oct 2015 · does not run out",
              state: "auto",
              src: ["li", "cv16"],
              no: [],
              quotes: {
                li: ["under Licences", "<mark>Web accessibility</mark>, Ostler &amp; Finch. Issued Oct 2015. Does not expire."],
                cv16: ["page 2", "Certificates: <mark>Web accessibility</mark>, Ostler &amp; Finch, October 2015."],
              },
              subs: [
                {
                  k: "shows",
                  lines: [
                    {
                      id: "g-a11y-s",
                      name: "Accessible HTML",
                      state: "auto",
                      src: ["li", "cv16"],
                      no: [],
                      quotes: {
                        li: ["under Licences", "Web accessibility covers <mark>Accessible HTML</mark>."],
                        cv16: ["page 2", "Web accessibility: <mark>Accessible HTML</mark>."],
                      },
                    },
                  ],
                },
              ],
            },
            {
              id: "g-map",
              name: "Map drafting",
              when: "date not on file",
              state: "one",
              oneSource: true,
              src: ["old"],
              no: [],
              quotes: {
                old: ["page 2", "At Larkspur Maps I took <mark>Map drafting</mark> with Ostler &amp; Finch."],
              },
              subs: [
                {
                  k: "shows",
                  lines: [
                    {
                      id: "g-map-s",
                      name: "Map projections",
                      state: "one",
                      oneSource: true,
                      src: ["old"],
                      no: [],
                      quotes: {
                        old: ["page 2", "Map drafting course covering <mark>Map projections</mark>."],
                      },
                    },
                  ],
                },
              ],
            },
            {
              id: "g-print",
              name: "Print layout",
              when: "earned May 2016",
              state: "one",
              oneSource: true,
              src: ["cv16"],
              no: [],
              quotes: {
                cv16: ["page 2", "Ostler &amp; Finch: <mark>Print layout</mark>, May 2016."],
              },
              subs: [
                {
                  k: "shows",
                  lines: [
                    {
                      id: "g-print-s",
                      name: "Press tools",
                      state: "one",
                      oneSource: true,
                      src: ["cv16"],
                      no: [],
                      quotes: {
                        cv16: ["page 2", "Print layout certificate, using <mark>Press tools</mark>."],
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
  }

  function makeGiverFewCard() {
    return {
      id: "card-giver-few",
      suggestionId: "s72",
      kind: "giver",
      title: "Guild of Small Forges",
      when: "Giver of certificates · 1 certificate",
      held: 0,
      blocks: [
        {
          id: "certs",
          title: "Certificates",
          lines: [
            {
              id: "gf-braz",
              name: "Brazing level 2",
              when: "earned 14 Mar 2019 · ran out 14 Mar 2024 · GSF-0419",
              state: "auto",
              src: ["braz", "li"],
              no: [],
              quotes: {
                braz: ["page 1", "Guild of Small Forges. <mark>Brazing level 2</mark>, number GSF-0419, awarded on 14 March 2019."],
                li: ["under Licences", "<mark>Brazing level 2</mark>, Guild of Small Forges. Issued Mar 2019."],
              },
              subs: [
                {
                  k: "shows",
                  lines: [
                    {
                      id: "gf-braz-s",
                      name: "Brazing",
                      state: "auto",
                      src: ["braz", "li"],
                      no: [],
                      quotes: {
                        braz: ["page 1", "Guild of Small Forges certificate in <mark>Brazing</mark>."],
                        li: ["under Licences", "Brazing level 2: <mark>Brazing</mark>."],
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
  }

  // "No employer named" card: full and few (D59).
  function makeNoEmployerFullCard() {
    return {
      id: "card-no-emp-full",
      suggestionId: "s81",
      kind: "no-employer",
      title: "No employer named",
      when: "Lines whose sources do not name an employer or giver · 6 lines",
      held: 0,
      blocks: [
        {
          id: "roles",
          title: "Roles",
          lines: [
            {
              id: "ne-lect",
              name: "Guest lecturer",
              when: "date not on file",
              state: "one",
              oneSource: true,
              src: ["li"],
              no: [],
              quotes: { li: ["under Experience", "<mark>Guest lecturer</mark> on print workflow."] },
            },
          ],
        },
        {
          id: "projects",
          title: "Projects",
          lines: [
            {
              id: "ne-atlas",
              name: "Pocket atlas",
              when: "date not on file",
              state: "one",
              oneSource: true,
              src: ["cv16"],
              no: [],
              quotes: { cv16: ["page 2", "Personal project: <mark>Pocket atlas</mark>."] },
              subs: [
                {
                  k: "used",
                  lines: [
                    {
                      id: "ne-latex",
                      name: "LaTeX",
                      state: "one",
                      oneSource: true,
                      src: ["cv16"],
                      no: [],
                      quotes: { cv16: ["page 2", "Pocket atlas typeset in <mark>LaTeX</mark>."] },
                    },
                  ],
                },
              ],
            },
            {
              id: "ne-signs",
              name: "Street signs",
              when: "date not on file",
              state: "auto",
              src: ["cv16", "web"],
              no: [],
              quotes: {
                cv16: ["page 2", "Side project: <mark>Street signs</mark> lettering guide."],
                web: ["part 3", "<mark>Street signs</mark> — open lettering guide."],
              },
              subs: [],
            },
          ],
        },
        {
          id: "loose",
          title: "Technologies",
          lines: [
            {
              id: "ne-hask",
              name: "Haskell",
              state: "one",
              oneSource: true,
              src: ["old"],
              no: [],
              quotes: { old: ["page 2", "Skills: <mark>Haskell</mark>."] },
            },
          ],
        },
        {
          id: "certs",
          title: "Certificates",
          lines: [
            {
              id: "ne-fork",
              name: "Forklift licence",
              when: "date not on file · giver not on file",
              state: "one",
              oneSource: true,
              src: ["old"],
              no: [],
              quotes: { old: ["page 2", "Other licences: <mark>Forklift licence</mark>."] },
            },
          ],
        },
      ],
    };
  }

  function makeNoEmployerFewCard() {
    return {
      id: "card-no-emp-few",
      suggestionId: "s82",
      kind: "no-employer",
      title: "No employer named",
      when: "Lines whose sources do not name an employer or giver · 2 lines",
      held: 0,
      blocks: [
        {
          id: "roles",
          title: "Roles",
          lines: [
            {
              id: "nef-lect",
              name: "Guest lecturer",
              when: "date not on file",
              state: "one",
              oneSource: true,
              src: ["li"],
              no: [],
              quotes: { li: ["under Experience", "<mark>Guest lecturer</mark> on print workflow."] },
            },
          ],
        },
        {
          id: "certs",
          title: "Certificates",
          lines: [
            {
              id: "nef-fork",
              name: "Forklift licence",
              when: "date not on file · giver not on file",
              state: "one",
              oneSource: true,
              src: ["old"],
              no: [],
              quotes: { old: ["page 2", "Other licences: <mark>Forklift licence</mark>."] },
            },
          ],
        },
      ],
    };
  }

  // Next three cards (batch 2) for interactive "Next three"
  function makeNextBatchCards() {
    return [
      makeGiverFullCard(),
      makeNoEmployerFullCard(),
      {
        id: "card-thistle",
        suggestionId: "s91",
        kind: "employer",
        title: "Thistledown Tools",
        when: "From May 2012, end not on file · 1 role",
        held: 0,
        blocks: [
          {
            id: "roles",
            title: "Roles",
            lines: [
              {
                id: "tt-mgr",
                name: "Workshop manager",
                when: "from May 2012, end not on file",
                state: "one",
                oneSource: true,
                src: ["old"],
                no: [],
                quotes: { old: ["page 2", "<mark>Workshop manager</mark>, Thistledown Tools, from May 2012."] },
              },
            ],
          },
        ],
      },
    ];
  }

  return {
    SRC,
    QUESTIONS,
    makeLarkspurCard,
    makeCorriganCard,
    makeBramblewickShortCard,
    makeCard130,
    makeGiverFullCard,
    makeGiverFewCard,
    makeNoEmployerFullCard,
    makeNoEmployerFewCard,
    makeNextBatchCards,
  };
})();
