// The made-up life behind the drawings: 34 technologies over 17 years, on the jobs and projects of the approved timeline.
// Everybody and every firm in it is made up. One name on the page: Life. Plain data, nothing looks at the page.
globalThis.Life = (() => {
  // The jobs with a date, as in the approved drawing. A project whose dates a use takes is named in the use.
  const CV = { job: "Corrigan & Vale Print", from: "2009-03", to: "2012-08" }, LM = { job: "Larkspur Maps", from: "2012-09", to: "2018-02" }, LM2 = { ...LM, from: "2014-06" }, TT = { job: "Thistledown Tools", from: "2012-05", to: null },
    FR = { job: "", freelance: true, from: "2016-04", to: "2018-02" }, BC = { job: "Bramblewick Cycles", from: "2018-03", to: "going" }, HC = { job: "Hollowbrook College", from: "2021-01", to: "going" };
  const PQ = { project: "Print queue", job: CV.job, from: "2010-04", to: "2012-07" }, MT = { project: "Map tile service", job: LM.job, from: "2013-03", to: "2015-10" }, PO = { project: "Print orders", job: LM.job, from: "2016-02", to: "2017-08" }, OB = { project: "Order book", job: BC.job, from: "2019", to: "2020-05" }, JP = { project: "Jig planner", job: BC.job, from: "2022-01", to: null }, CL = { project: "Cut list printer", job: BC.job, from: "2024-03", to: "2024-09" };
  const auto = (at, sources = 2) => ({ ...at, state: "auto", sources }), yes = (at, sources = 2) => ({ ...at, state: "yes", sources }), one = (at) => ({ ...at, state: "one", sources: 1 }), ask = (at, sources = 1) => ({ ...at, state: "waiting", sources });
  const years = (at, what, a, b) => ({ ...at, differ: { what, values: [a, b].map(([value, sources]) => ({ value, sources })) } }), denied = (at, y, n) => ({ ...at, differ: { what: "use", yes: y, no: n } });
  const skill = (name, uses, talks) => { const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-"); return { kind: "skill", id: `skill-${id}`, name, talks, uses: uses.map((u, i) => ({ kind: "technology", name, id: i ? `${id}-${i + 1}` : id, ...u })) }; };

  const FULL = [
    skill("Press tools", [auto(CV)]), skill("Orderbase", [auto(CV, 4), ask(PO)]), skill("PostScript", [auto(CV)]), skill("Perl", [years(PQ, "from", ["2010", 1], ["2011", 1]), denied(LM, 2, 1)]),
    skill("JavaScript", [auto(CV, 2), auto(LM, 3), auto(FR)]), skill("HTML", [auto(CV), auto(FR, 3)]), skill("Shell scripts", [auto(PQ)]), skill("Stock sheets", [ask(TT)]), skill("Lathe", [one(TT)]),
    skill("SQL", [one(LM), yes(BC)], 2), skill("Git", [auto(LM), auto(FR), auto(BC, 3)]), skill("PostgreSQL", [auto(LM)]), skill("Python", [auto(MT), yes(BC, 3)]), skill("Tilewright", [auto(MT, 3)]), skill("Map projections and coordinate systems", [auto(LM)]),
    skill("TypeScript", [auto(LM2, 3), yes(BC, 4)], 13), skill("React", [ask(LM2), auto(BC)]), skill("Node.js", [auto(LM2), auto(BC)]), skill("Labelforge", [auto(PO)]), skill("Barcode readers", [ask(PO)]),
    skill("WordPress", [auto(FR)]), skill("PHP", [auto(FR)]), skill("CSS", [auto(FR, 4)]), skill("Bookwell", [ask(FR)]), skill("Docker", [auto(BC)]), skill("CNC router", [auto(BC)]), skill("Frame jigs", [yes(BC, 3)]), skill("SQLite", [yes(OB)]), skill("Playwright", [auto(BC)]),
    skill("Lesson planner", [auto(HC)]), skill("Three.js", [auto(JP)]), skill("WebAssembly", [ask(BC)]), skill("Rust", [auto(CL)]), skill("PDF kit", [auto(CL)]),
  ];
  const again = (skills, f) => skills.map((s) => ({ ...s, uses: s.uses.map((u) => ({ ...u, ...f(u, s) })) }));
  /** Before any yes, and before anything is taken in by itself: all of it waits. What is in dispute stays in dispute. */
  const B = again(FULL, (u) => (u.differ ? {} : { state: "waiting" }));
  /** Most wait: only three technologies have been answered. */
  const WAITING = again(FULL, (u, s) => (["TypeScript", "Frame jigs", "SQLite"].includes(s.name) ? { state: "yes" } : u.differ ? {} : { state: "waiting" }));
  const FEW = [skill("TypeScript", [yes(BC)]), skill("Jig sketches", [ask(JP)]), skill("Frame jigs", [auto(BC)])];
  const DISPUTED = [
    skill("Perl", [years(PQ, "from", ["2010", 1], ["2011", 1]), denied(LM, 2, 1)]), skill("Orderbase", [years(CV, "to", ["2011-06", 1], ["2012-08", 2]), auto(PO)]),
    skill("Tilewright", [years(MT, "to", ["2015-10", 1], ["2017", 1])]), skill("Bookwell", [years(FR, "from", ["2015", 2], ["2016-04", 1])]), skill("Lesson planner", [years({ ...HC, to: null }, "to", ["2023-06", 1], ["going", 2])]), skill("Press tools", [auto(CV, 4)]),
  ];

  const nowhere = (job, names) => names.map((name) => ({ kind: "technology", name, job, state: "waiting", sources: 1, id: `at-${name.toLowerCase().replace(/[^a-z]+/g, "-")}` }));
  /** Used at a job whose years are not on file. In release (b) they are a line under the group; from (c) on they lie in the first tray. */
  const UNDRAWN = [...nowhere("Saddler’s Lane Bike Kitchen", ["Truing stand", "Spoke calculator", "Parts wiki", "Rota board"]), ...nowhere("Copperbeech Allotments", ["Ledgerline", "Minute keeper", "Plot map", "Seed register"]), ...nowhere("Pennywhistle Labs", ["Kiln controller", "Signal bench"]), ...nowhere("Ostler & Finch", ["Survey forms", "Chart pack"])];
  const LI = "Your profile on LinkedIn";
  const UNDATED = [
    { t: "Consultant", who: "Pennywhistle Labs; Ostler & Finch", why: "It belongs to two employers, so its dates may come from two jobs.", src: LI }, { t: "Volunteer mechanic", who: "Saddler’s Lane Bike Kitchen", why: "No date in any source.", src: LI },
    { t: "Board treasurer", who: "Copperbeech Allotments", why: "No date in any source.", src: LI }, { t: "Guest lecturer", who: "Employer not on file", why: "No date in any source, and no employer.", src: LI }, { t: "Lathe safety", who: "A certificate; who gave it is not on file", why: "A resume names it without a date.", wait: true, src: "old-resume.docx, page 2" },
    ...UNDRAWN.map((u) => ({ t: u.name, who: `A technology, used at ${u.job}`, why: "The years of that job are not on file.", wait: true, src: "old-resume.docx, page 1" })),
  ];
  const talk = (n) => `Came up in ${n === 1 ? "1 talk" : `${n} talks`}, never with a job.`, paper = (f) => `Named in ${f}, without a job.`;
  const ABOVE = ["Brazing", "Welding", "Kubernetes", "Wheel building", "Laser cutter"]; // they came up in talks, so they are drawn there too
  const UNTIED = [
    ...[["Brazing", 5], ["Welding", 4], ["Kubernetes", 3], ["Wheel building", 3], ["Terraform", 2], ["Go", 2], ["Elm", 1], ["Letterpress", 2], ["Bookbinding", 1], ["Laser cutter", 2], ["Screen printing", 1], ["GraphQL", 1], ["Redis", 1], ["Lua", 1]].map(([t, n]) => [t, "Technology", talk(n)]),
    ...["Haskell", "Makefile", "LaTeX", "Quillsheet", "Inkwell CMS", "Gridsmith", "Typecase", "Papertrail Desk", "Svelte", "Vim"].map((t) => [t, "Technology", paper("old-resume.docx")]),
    ...[["Bench clock", 1], ["Tool library", 2], ["Bell tuner", 1], ["Rain gauge", 1], ["Shed inventory", 1]].map(([t, n]) => [t, "Project", talk(n)]), ...["Pocket atlas", "Street signs", "Recipe cards", "Choir rota"].map((t) => [t, "Project", paper("cv-2016.pdf")]),
    ...["Osprey Yard", "Gristmill Theatre", "Fernhollow Radio"].map((t) => [t, "Client", paper("invoices.csv")]),
    ...[["First aid", "2023"], ["Brazing level 2", "2019"], ["Wheel truing", "2017"], ["Web accessibility", "2015"]].map(([t, y]) => [t, "Certificate", `No source says for which job. Also on your timeline, at ${y}.`]), ["Forklift licence", "Certificate", "No source says when, or for which job."], ["Loom maintenance", "Technology", paper("cv-2016.pdf")], ["Type specimens", "Technology", paper("cv-2016.pdf")],
  ].map(([t, who, why]) => ({ t, who, why: ABOVE.includes(t) ? `${why} Also on your timeline.` : why, above: ABOVE.includes(t) || / Also on your timeline/.test(why), src: "old-resume.docx, page 2" }));
  const REPOS = [["tube-miter-core", "2019 to 2021"], ["jig-planner-cli", "2022 to 2023"], ["print-queue-worker", "2010 to 2012"], ["map-tiles-proxy", "2013 to 2015"], ["orders-sync-api-v2", "began 2020, end not on file"], ["frame-geometry-wasm", "2023"], ["react-spoke-calc", "2021"], ["eslint-config-bench", "no date"], ["parts-db-migrations", "no date"], ["shop-site-next", "no date"], ["dotfiles", "no date"], ["tmp-cutlist-test-2", "no date"]];
  const MOMENTS = [["Kubernetes", "I have read about Kubernetes but never ran it."], ["Letterpress", "My aunt had a small press in the shed."], ["Bell tuner", "One day I want to finish the bell tuner."]];
  /** Only what no source ties to work. A technology with a tie stands in the group, and its talks are counted in its explanation. */
  const TALKS = [{ t: "Brazing", at: ["2018-06", "2019-02", "2021-05", "2023-06", "2025-03"] }, { t: "Welding", at: ["2018-07", "2020-02", "2020-05", "2022-11"] }, { t: "Kubernetes", at: ["2021-03", "2022-04", "2024-10"] }, { t: "Wheel building", at: ["2017-05", "2019-08", "2023-02"] }, { t: "Laser cutter", at: ["2024-05", "2025-08"] }];
  /** The words of a paper, for the opened source. Those not named here get a line of the same kind. */
  const PAPER = { orderbase: ["old-resume.docx, page 2", "Ran the order desk on <mark>Orderbase</mark> and kept the press tools in order."], "orderbase-2": ["cv-2016.pdf, page 1", "Print orders: moved the order desk from paper to <mark>Orderbase</mark> for Tansy &amp; Rook."] };
  return { FULL, B, WAITING, FEW, DISPUTED, UNDRAWN, UNDATED, UNTIED, REPOS, MOMENTS, MOMENT_COUNT: 28, TALKS, PAPER };
})();
