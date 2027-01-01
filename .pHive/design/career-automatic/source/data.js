// Strictly made-up data for career-automatic (Brief D, rt-34).
// Uses only approved made-up names: Larkspur Maps, Corrigan & Vale Print,
// Bramblewick Cycles, Hollowbrook Studio, Thistledown Tools, Tansy & Rook,
// Ostler & Finch, Guild of Small Forges, Nettlebed Farm, Gullwing Ferries,
// Orderbase, Press tools, Print orders, Map tile service, Ledgerline,
// TypeScript, SQL, Brazing, Wheel truing, Stock planning.
// Word rule: always "pass" / "passes", never the r-word.
globalThis.AutoData = (() => {
  const PAPERS = {
    "resume-2018.pdf": {
      title: "resume-2018.pdf",
      place: "page 1",
      before: "Work history — Larkspur Maps, Cartography and print delivery team.",
      exact: "Senior software developer, Larkspur Maps (Jun 2014 to Feb 2018). Moved Print orders for Tansy & Rook onto Orderbase and TypeScript so orders printed the same day.",
      after: "Earlier role: Software developer, Sep 2012 to May 2014, maintaining SQL tile indexes and Map tile service.",
    },
    "linkedin": {
      title: "Your profile on LinkedIn",
      place: "Experience",
      before: "Larkspur Maps — 5 yrs 6 mos.",
      exact: "Senior software developer, Jun 2014 to Feb 2018. Software developer, Sep 2012 to May 2014. TypeScript, SQL, Map tile service.",
      after: "Corrigan & Vale Print — Production engineer, Mar 2009 to Aug 2012. Press tools and Orderbase.",
    },
    "old-resume.pdf": {
      title: "old-resume.pdf",
      place: "page 2",
      before: "Technical projects and earlier roles.",
      exact: "Software developer at Larkspur Maps (Sep 2012 to May 2014): built Map tile service and SQL query layer. Earlier at Corrigan & Vale Print (2009 to 2012): Press tools and Orderbase.",
      after: "Workshop manager at Thistledown Tools from May 2012.",
    },
    "website-work": {
      title: "Your website, /work",
      place: "Print orders",
      before: "Selected client projects.",
      exact: "Print orders for Tansy & Rook (2016 to 2017): rebuilt the order queue in Orderbase and TypeScript; orders printed the same day.",
      after: "Bramblewick Cycles: wheel truing bench logs and stock planning tools.",
    },
    "order-book-notes.md": {
      title: "order-book-notes.md",
      place: "lines 14–19",
      before: "Notes from the Corrigan & Vale Print press floor.",
      exact: "Migrated job tickets into Orderbase with Press tools scripts; cut setup handoffs between Corrigan & Vale Print and Tansy & Rook.",
      after: "Brazing level 2 certificate from Guild of Small Forges (Mar 2019).",
    },
    "notes-2019.txt": {
      title: "notes-2019.txt",
      place: "paragraph 3",
      before: "Guild and craft records.",
      exact: "Completed Brazing level 2 with Guild of Small Forges in Mar 2019. Also noted Wheel truing work at Bramblewick Cycles (2018 to 2020).",
      after: "Stock planning notes for Hollowbrook Studio.",
    },
    "reference-letter.pdf": {
      title: "reference-letter.pdf",
      place: "page 1",
      before: "To whom it may concern, regarding Hollowbrook Studio.",
      exact: "Led Stock planning and TypeScript tooling at Hollowbrook Studio from Mar 2021, continuing to work with our shop team.",
      after: "Also collaborated with Gullwing Ferries on Ledgerline schedules.",
    },
  };

  const src = (paperId, quote, mark) => ({
    paperId,
    title: PAPERS[paperId].title,
    place: PAPERS[paperId].place,
    quote,
    mark,
  });

  const makeLarkspurLines = ({ includeOneSource = true, includeUndone = false, includeHeldUndone = false, includeConfirmedSince = false } = {}) => {
    const lines = [
      {
        id: "l-sr-dev",
        kind: "role",
        kindLabel: "Role",
        text: "Senior software developer",
        when: "Jun 2014 to Feb 2018",
        sourcesCount: 3,
        sources: [
          src("resume-2018.pdf", "Senior software developer, Larkspur Maps (Jun 2014 to Feb 2018).", "Senior software developer"),
          src("linkedin", "Senior software developer, Jun 2014 to Feb 2018.", "Jun 2014 to Feb 2018"),
          src("website-work", "Senior developer role at Larkspur Maps through Feb 2018.", "Larkspur Maps"),
        ],
        confirmedSince: includeConfirmedSince,
      },
      {
        id: "l-sw-dev",
        kind: "role",
        kindLabel: "Role",
        text: "Software developer",
        when: "Sep 2012 to May 2014",
        sourcesCount: 2,
        sources: [
          src("linkedin", "Software developer, Sep 2012 to May 2014.", "Software developer"),
          src("old-resume.pdf", "Software developer at Larkspur Maps (Sep 2012 to May 2014).", "Sep 2012 to May 2014"),
        ],
      },
      {
        id: "l-print-orders",
        kind: "project",
        kindLabel: "Project",
        text: "Print orders, for Tansy & Rook",
        when: "2016 to 2017",
        sourcesCount: 2,
        sources: [
          src("resume-2018.pdf", "Moved Print orders for Tansy & Rook onto Orderbase and TypeScript.", "Print orders for Tansy & Rook"),
          src("website-work", "Print orders for Tansy & Rook (2016 to 2017): rebuilt the order queue.", "2016 to 2017"),
        ],
        undone: includeUndone,
      },
      {
        id: "l-orderbase",
        kind: "tech",
        kindLabel: "Technology",
        text: "Orderbase, used on Print orders",
        when: "2016 to 2017",
        sourcesCount: 2,
        sources: [
          src("resume-2018.pdf", "Moved Print orders for Tansy & Rook onto Orderbase and TypeScript.", "Orderbase"),
          src("website-work", "Rebuilt the order queue in Orderbase and TypeScript.", "Orderbase"),
        ],
      },
      {
        id: "l-typescript",
        kind: "tech",
        kindLabel: "Technology",
        text: "TypeScript",
        when: "2014 to 2018, from your time at Larkspur Maps",
        sourcesCount: 3,
        sources: [
          src("resume-2018.pdf", "Moved Print orders for Tansy & Rook onto Orderbase and TypeScript.", "TypeScript"),
          src("linkedin", "TypeScript, SQL, Map tile service.", "TypeScript"),
          src("website-work", "Rebuilt the order queue in Orderbase and TypeScript.", "TypeScript"),
        ],
        confirmedSince: includeConfirmedSince,
      },
      {
        id: "l-sql",
        kind: "tech",
        kindLabel: "Technology",
        text: "SQL",
        when: "2012 to 2018, from your time at Larkspur Maps",
        sourcesCount: includeOneSource ? 1 : 2,
        oneSourceNow: includeOneSource,
        oneSourceWhy: "One of its two sources was held later, so it rests on one source now.",
        sources: [
          src("linkedin", "TypeScript, SQL, Map tile service.", "SQL"),
        ],
      },
      {
        id: "l-same-day",
        kind: "result",
        kindLabel: "Result",
        text: "Orders printed the same day, on Print orders",
        when: "2016 to 2017",
        sourcesCount: 2,
        sources: [
          src("resume-2018.pdf", "So orders printed the same day.", "orders printed the same day"),
          src("website-work", "Orders printed the same day.", "Orders printed the same day"),
        ],
      },
      {
        id: "l-tile-service",
        kind: "project",
        kindLabel: "Project",
        text: "Map tile service",
        when: "some time at Larkspur Maps",
        sourcesCount: 2,
        sources: [
          src("linkedin", "TypeScript, SQL, Map tile service.", "Map tile service"),
          src("old-resume.pdf", "Built Map tile service and SQL query layer.", "Map tile service"),
        ],
      },
    ];
    if (includeHeldUndone) {
      lines.splice(3, 0, {
        id: "l-held-undone",
        kind: "tech",
        kindLabel: "Line",
        text: null, // name may not be said because its paper is held
        when: "",
        sourcesCount: 0,
        heldHidden: true,
        undone: true,
        sources: [],
      });
    }
    return lines;
  };

  const makeCorriganLines = ({ includeOneSource = false } = {}) => [
    {
      id: "c-prod-eng",
      kind: "role",
      kindLabel: "Role",
      text: "Production engineer",
      when: "Mar 2009 to Aug 2012",
      sourcesCount: 2,
      sources: [
        src("linkedin", "Corrigan & Vale Print — Production engineer, Mar 2009 to Aug 2012.", "Production engineer"),
        src("old-resume.pdf", "Earlier at Corrigan & Vale Print (2009 to 2012): Press tools and Orderbase.", "Corrigan & Vale Print"),
      ],
    },
    {
      id: "c-press-tools",
      kind: "tech",
      kindLabel: "Technology",
      text: "Press tools",
      when: "2009 to 2012, from your time at Corrigan & Vale Print",
      sourcesCount: 3,
      sources: [
        src("linkedin", "Press tools and Orderbase.", "Press tools"),
        src("old-resume.pdf", "Earlier at Corrigan & Vale Print (2009 to 2012): Press tools and Orderbase.", "Press tools"),
        src("order-book-notes.md", "Migrated job tickets into Orderbase with Press tools scripts.", "Press tools"),
      ],
    },
    {
      id: "c-orderbase",
      kind: "tech",
      kindLabel: "Technology",
      text: "Orderbase",
      when: "2009 to 2012, from your time at Corrigan & Vale Print",
      sourcesCount: includeOneSource ? 1 : 2,
      oneSourceNow: includeOneSource,
      oneSourceWhy: "Its two sources turned out to be copies of the same resume, so it rests on one source now.",
      sources: [
        src("order-book-notes.md", "Migrated job tickets into Orderbase with Press tools scripts.", "Orderbase"),
      ],
    },
  ];

  const makeBramblewickLines = () => [
    {
      id: "b-shop-tech",
      kind: "role",
      kindLabel: "Role",
      text: "Workshop developer",
      when: "Mar 2018 to Dec 2020",
      sourcesCount: 2,
      sources: [
        src("website-work", "Bramblewick Cycles: wheel truing bench logs and stock planning tools.", "Bramblewick Cycles"),
        src("notes-2019.txt", "Also noted Wheel truing work at Bramblewick Cycles (2018 to 2020).", "2018 to 2020"),
      ],
    },
    {
      id: "b-wheel",
      kind: "tech",
      kindLabel: "Skill",
      text: "Wheel truing",
      when: "2018 to 2020, from your time at Bramblewick Cycles",
      sourcesCount: 2,
      sources: [
        src("website-work", "Bramblewick Cycles: wheel truing bench logs.", "wheel truing"),
        src("notes-2019.txt", "Wheel truing work at Bramblewick Cycles (2018 to 2020).", "Wheel truing"),
      ],
    },
  ];

  const makeHollowbrookLines = () => [
    {
      id: "h-lead",
      kind: "role",
      kindLabel: "Role",
      text: "Lead systems builder",
      when: "since Mar 2021",
      sourcesCount: 2,
      sources: [
        src("reference-letter.pdf", "Led Stock planning and TypeScript tooling at Hollowbrook Studio from Mar 2021.", "Hollowbrook Studio"),
        src("notes-2019.txt", "Stock planning notes for Hollowbrook Studio.", "Hollowbrook Studio"),
      ],
    },
    {
      id: "h-stock",
      kind: "tech",
      kindLabel: "Skill",
      text: "Stock planning",
      when: "since 2021, from your job at Hollowbrook Studio",
      sourcesCount: 2,
      sources: [
        src("reference-letter.pdf", "Led Stock planning and TypeScript tooling at Hollowbrook Studio from Mar 2021.", "Stock planning"),
        src("notes-2019.txt", "Stock planning notes for Hollowbrook Studio.", "Stock planning"),
      ],
    },
  ];

  const makeGuildLines = () => [
    {
      id: "g-brazing",
      kind: "cert",
      kindLabel: "Certificate",
      text: "Brazing level 2",
      when: "earned Mar 2019, ran out Mar 2024",
      sourcesCount: 2,
      sources: [
        src("order-book-notes.md", "Brazing level 2 certificate from Guild of Small Forges (Mar 2019).", "Brazing level 2"),
        src("notes-2019.txt", "Completed Brazing level 2 with Guild of Small Forges in Mar 2019.", "Mar 2019"),
      ],
    },
  ];

  const makeThistledownLines = () => [
    {
      id: "t-mgr",
      kind: "role",
      kindLabel: "Role",
      text: "Workshop manager",
      when: "from May 2012, end not on file",
      sourcesCount: 2,
      sources: [
        src("old-resume.pdf", "Workshop manager at Thistledown Tools from May 2012.", "Workshop manager"),
        src("order-book-notes.md", "Workshop manager duties at Thistledown Tools starting May 2012.", "Thistledown Tools"),
      ],
    },
  ];

  const makeGullwingLines = () => [
    {
      id: "gw-ledger",
      kind: "project",
      kindLabel: "Project",
      text: "Ledgerline",
      when: "2020 to 2021",
      sourcesCount: 2,
      sources: [
        src("reference-letter.pdf", "Collaborated with Gullwing Ferries on Ledgerline schedules.", "Ledgerline"),
        src("website-work", "Ledgerline schedule import for Gullwing Ferries.", "Gullwing Ferries"),
      ],
    },
  ];

  // Default 214 lines in 3 passes (118 + 64 + 32 = 214)
  function makeFullPasses(opts = {}) {
    return [
      {
        id: "pass-3",
        title: "Pass 3",
        date: "31 December 2026",
        level: "careful",
        total: 118,
        jobs: [
          { id: "p3-larkspur", name: "Larkspur Maps", count: 23, minSources: 2, lines: makeLarkspurLines(opts) },
          { id: "p3-corrigan", name: "Corrigan & Vale Print", count: 31, minSources: 2, lines: makeCorriganLines(opts) },
          { id: "p3-bramblewick", name: "Bramblewick Cycles", count: 28, minSources: 2, lines: makeBramblewickLines() },
          { id: "p3-hollowbrook", name: "Hollowbrook Studio", count: 21, minSources: 2, lines: makeHollowbrookLines() },
          { id: "p3-guild", name: "Guild of Small Forges", count: 9, minSources: 2, lines: makeGuildLines() },
          { id: "p3-none", name: "No employer named", count: 6, minSources: 2, lines: makeGuildLines().map((l) => ({ ...l, id: "no-emp-1", text: "Stock planning (not tied to a job)", kind: "tech", kindLabel: "Skill", when: "years not on file" })) },
        ],
      },
      {
        id: "pass-2",
        title: "Pass 2",
        date: "19 December 2026",
        level: "careful",
        total: 64,
        jobs: [
          { id: "p2-thistledown", name: "Thistledown Tools", count: 29, minSources: 2, lines: makeThistledownLines() },
          { id: "p2-ostler", name: "Ostler & Finch", count: 21, minSources: 2, lines: makeGuildLines().map((l) => ({ ...l, id: "of-1", text: "Orderbase specialist", when: "earned Jun 2020" })) },
          { id: "p2-nettlebed", name: "Nettlebed Farm", count: 14, minSources: 2, lines: makeBramblewickLines().map((l) => ({ ...l, id: `nf-${l.id}`, text: `${l.text} (contract)` })) },
        ],
      },
      {
        id: "pass-1",
        title: "Pass 1",
        date: "12 December 2026",
        level: "careful",
        total: 32,
        jobs: [
          { id: "p1-gullwing", name: "Gullwing Ferries", count: 19, minSources: 2, lines: makeGullwingLines() },
          { id: "p1-tansy", name: "Tansy & Rook", count: 13, minSources: 2, lines: makeLarkspurLines().slice(2, 4).map((l) => ({ ...l, id: `tr-${l.id}` })) },
        ],
      },
    ];
  }

  // Few state: under 10 lines (7 lines in 1 pass) -> jobs start open by default
  function makeFewPasses() {
    return [
      {
        id: "pass-1",
        title: "Pass 1",
        date: "31 December 2026",
        level: "careful",
        total: 7,
        jobs: [
          { id: "few-larkspur", name: "Larkspur Maps", count: 4, minSources: 2, lines: makeLarkspurLines({ includeOneSource: false }).slice(0, 4) },
          { id: "few-corrigan", name: "Corrigan & Vale Print", count: 3, minSources: 2, lines: makeCorriganLines({ includeOneSource: false }) },
        ],
      },
    ];
  }

  // Many state: 7 passes (5 shown, 2 behind "Earlier passes")
  function makeManyPasses() {
    const base = makeFullPasses();
    const extraVisible = [
      {
        id: "pass-5",
        title: "Pass 5",
        date: "29 December 2026",
        level: "careful",
        total: 42,
        jobs: [{ id: "p5-hollowbrook", name: "Hollowbrook Studio", count: 42, minSources: 2, lines: makeHollowbrookLines() }],
      },
      {
        id: "pass-4",
        title: "Pass 4",
        date: "24 December 2026",
        level: "careful",
        total: 51,
        jobs: [{ id: "p4-bramblewick", name: "Bramblewick Cycles", count: 51, minSources: 2, lines: makeBramblewickLines() }],
      },
    ];
    const earlier = [
      {
        id: "pass-0b",
        title: "Pass 2",
        date: "4 December 2026",
        level: "careful",
        total: 27,
        jobs: [{ id: "p0b-ostler", name: "Ostler & Finch", count: 27, minSources: 2, lines: makeGuildLines() }],
      },
      {
        id: "pass-0a",
        title: "Pass 1",
        date: "28 November 2026",
        level: "careful",
        total: 18,
        jobs: [{ id: "p0a-nettlebed", name: "Nettlebed Farm", count: 18, minSources: 2, lines: makeThistledownLines() }],
      },
    ];
    // Renumber cleanly: Pass 7, Pass 6, Pass 5, Pass 4, Pass 3 visible; Pass 2 and Pass 1 under Earlier passes
    return {
      visible: [
        { ...base[0], id: "pass-7", title: "Pass 7" },
        { ...extraVisible[0], id: "pass-6", title: "Pass 6" },
        { ...extraVisible[1], id: "pass-5", title: "Pass 5" },
        { ...base[1], id: "pass-4", title: "Pass 4" },
        { ...base[2], id: "pass-3", title: "Pass 3" },
      ],
      earlier,
    };
  }

  // Left-out items when "Take it in again" runs on an undone pass
  const LEFT_OUT = [
    { name: "Orderbase at Corrigan & Vale Print", why: "forgotten", detail: "Its sources were forgotten since you undid it." },
    { name: "Press tools at Thistledown Tools", why: "refused", detail: "You said no to this line since you undid it." },
    { name: "Print orders for Tansy & Rook", why: "one source", detail: "Only one source supports it now." },
    { name: null, why: "held", detail: "A paper behind this line was held, so its name is not shown." },
  ];

  // Settings switch data (careful vs wide)
  const SETTINGS = {
    offSince: "3 January 2027",
    careful: {
      name: "Careful",
      sentence: "Only takes in a line when at least two distinct sources agree on it and none disagrees.",
      wouldTake: 214,
      examples: [
        "Senior software developer at Larkspur Maps (Jun 2014 to Feb 2018) — 3 sources",
        "Orderbase on Print orders (2016 to 2017) — 2 sources",
        "Brazing level 2, Guild of Small Forges (Mar 2019) — 2 sources",
      ],
    },
    wide: {
      name: "Wide",
      sentence: "Also takes in lines that agree on the year when months differ, and skills tied to a named job across two sources with shorter wording.",
      wouldTake: 261,
      moreThanCareful: 47,
      examples: [
        "Map tile service at Larkspur Maps (2015) — 2 sources, month differs",
        "Press tools at Corrigan & Vale Print (2009 to 2012) — 2 sources, shorter wording",
        "Workshop manager at Thistledown Tools (from May 2012) — 2 sources, end not on file",
      ],
    },
  };

  const KINDS = [
    ["all", "All kinds"],
    ["role", "Jobs & roles"],
    ["project", "Projects & clients"],
    ["tech", "Technologies & skills"],
    ["cert", "Certificates"],
    ["result", "Results"],
  ];

  return {
    PAPERS,
    KINDS,
    LEFT_OUT,
    SETTINGS,
    makeFullPasses,
    makeFewPasses,
    makeManyPasses,
    makeLarkspurLines,
    makeCorriganLines,
  };
})();
