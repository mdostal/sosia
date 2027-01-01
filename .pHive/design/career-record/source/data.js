// Made-up career data for Brief G (Record: Jobs, Projects, Technologies, Certificates).
// Everybody, every firm, every product and every paper in this file is made up.
// Builds on Life (career-years) and Graph (career-page) without changing either file.
globalThis.RecordData = (() => {
  const CV = "Corrigan & Vale Print";
  const LM = "Larkspur Maps";
  const TT = "Thistledown Tools";
  const FR = "Freelance";
  const BC = "Bramblewick Cycles";
  const HC = "Hollowbrook College";

  // Extra certificate sources and certificates added to Graph so Brief E's Page.open()
  // renders every certificate state in Brief G:
  // - 3+ of one giver grouped (Guild of Small Forges: 4 certificates)
  // - with a version (Brazing level 2, Version 2; Silver soldering, Version 1; Web accessibility, Version 2.1)
  // - version unsure ("Version 4 or 5: which one?" — Workshop electrics)
  // - without its paper ("The certificate itself is not on file." + Add it)
  // - typed by the owner ("your own word" — Annealing & temper)
  // - ungrouped givers with 1 or 2 certificates (Red Lantern Training, Ostler & Finch x2, Saddler's Lane Bike Kitchen, Not on file)
  // Patch Graph.words BEFORE page.js loads so Page captures our certificate sentences
  const EXTRA_CERT_WORDS = {
    "sold|Silver soldering": [
      "page 1",
      "Guild of Small Forges. Silver soldering, Version 1, awarded June 2020. Does not expire.",
    ],
    "li|Silver soldering": [
      "under Licences",
      "Silver soldering (Version 1), Guild of Small Forges. Issued Jun 2020.",
    ],
    "li|Workshop electrics": [
      "under Licences",
      "Workshop electrics, Version 4, Guild of Small Forges. Issued Nov 2021, valid until Nov 2026.",
    ],
    "cv22|Workshop electrics": [
      "page 2",
      "Certificates: Workshop electrics, Version 5, Guild of Small Forges, November 2021.",
    ],
    "old|Lathe safety": [
      "page 2",
      "Workshop certificates: Lathe safety.",
    ],
  };

  if (globalThis.Graph) {
    const origWords = globalThis.Graph.words;
    globalThis.Graph.words = function patchedWords(src, w) {
      if (w && w.t === "cert" && EXTRA_CERT_WORDS[`${src}|${w.name}`]) {
        const [place, text] = EXTRA_CERT_WORDS[`${src}|${w.name}`];
        const target =
          typeof w.mark === "object" ? w.mark[src] : w.mark ?? w.name;
        const esc = globalThis.Graph.escape;
        const t = esc(text);
        const q = esc(target || w.name);
        const i = t.toLowerCase().indexOf(q.toLowerCase());
        if (i >= 0) {
          return {
            place,
            html: `${t.slice(0, i)}<mark>${t.slice(i, i + q.length)}</mark>${t.slice(i + q.length)}`,
          };
        }
        return { place, html: t };
      }
      return origWords(src, w);
    };
  }

  function extendGraph() {
    const { SRC, CERTS } = globalThis.Graph;
    if (CERTS["Silver soldering"]) return;
    SRC.sold = ["silver-soldering.pdf", "Certificate"];
    SRC.cv22 = ["cv-2022.pdf", "Resume"];
    SRC.notes2 = ["workshop-notes.md", "Notes"];

    // Enrich existing Graph certificates with version metadata and paper flags
    CERTS["Brazing level 2"].version = "Version 2";
    CERTS["Brazing level 2"].paper = true;
    CERTS["Brazing level 2"].says.splice(0, 0, [
      "Version",
      "Version 2",
      ["braz", "li"],
      { braz: "Brazing level 2", li: "Brazing level 2" },
    ]);

    CERTS["First aid"].version = null;
    CERTS["First aid"].paper = true;

    CERTS["Wheel truing"].version = null;
    CERTS["Wheel truing"].paper = false;

    CERTS["Web accessibility"].version = "Version 2.1";
    CERTS["Web accessibility"].paper = false;

    CERTS["Map drafting"].version = null;
    CERTS["Map drafting"].paper = false;

    // Add 3 more certificates from Guild of Small Forges (4 total -> triggers 3+ giver group)
    CERTS["Silver soldering"] = {
      who: "Guild of Small Forges",
      version: "Version 1",
      at: "2020-06",
      past: null,
      runsOutText: "Does not run out",
      state: "auto",
      src: ["sold", "li"],
      paper: true,
      shows: "Brazing",
      says: [
        ["Version", "Version 1", ["sold", "li"], { sold: "Version 1", li: "Version 1" }],
        ["Earned", "Jun 2020", ["sold", "li"], { sold: "June 2020", li: "Jun 2020" }],
        ["Runs out", "Does not run out", ["sold"], { sold: "Does not expire" }],
      ],
    };

    CERTS["Workshop electrics"] = {
      who: "Guild of Small Forges",
      version: "Version 4 or 5: which one?",
      versionConflict: {
        what: "name",
        values: [
          { value: "Version 4", sources: 1, src: ["li"] },
          { value: "Version 5", sources: 1, src: ["cv22"] },
        ],
      },
      at: "2021-11",
      past: null,
      runsOutText: "Nov 2026",
      state: "conflict",
      src: ["li", "cv22"],
      paper: false,
      shows: "CNC router",
      says: [
        [
          "Version",
          "Version 4 or 5: which one?",
          ["li", "cv22"],
          { li: "Version 4", cv22: "Version 5" },
        ],
        ["Earned", "Nov 2021", ["li", "cv22"], { li: "Nov 2021", cv22: "November 2021" }],
        ["Runs out", "Nov 2026", ["li"], { li: "Nov 2026" }],
      ],
    };

    CERTS["Annealing & temper"] = {
      who: "Guild of Small Forges",
      version: "Version 1",
      at: "2022",
      past: null,
      runsOutText: "Not on file",
      state: "yes",
      ownWord: true,
      src: [],
      paper: false,
      shows: "Brazing",
      says: [
        ["Version", "Version 1", []],
        ["Earned", "2022", []],
        ["Proof", "Your own word", []],
      ],
    };

    CERTS["Lathe safety"] = {
      who: "Not on file",
      version: null,
      at: null,
      past: null,
      runsOutText: "Not on file",
      state: "waiting",
      src: ["old"],
      paper: false,
      says: [["Earned", "date not on file", ["old"], { old: "Lathe safety" }]],
    };

    // Patch Page.MAKE.cert so Version conflict, "your own word", and "Add it" behave per Brief G
    const origCertMake = globalThis.Page.MAKE.cert;
    globalThis.Page.MAKE.cert = function patchedCert(name) {
      const c = CERTS[name];
      const base = origCertMake(name);
      base.paper = c.paper;
      base.ownWord = !!c.ownWord;
      if (c.versionConflict) {
        base.conflict = {
          kind: "certificate",
          name,
          differ: c.versionConflict,
          src: c.src,
        };
        // Only the Version line is in conflict; the other lines agree across sources
        for (const blk of base.blocks) {
          for (const ln of blk.lines) {
            if (ln.name !== "Version" && ln.piece?.state === "conflict") {
              ln.piece.state = ln.src.length >= 2 ? "auto" : "one";
            }
          }
        }
      }
      const origHead = base.head;
      base.head = () => ({
        ...origHead(),
        differ: c.versionConflict
          ? { what: "name", values: c.versionConflict.values.map((v) => ({ value: v.value, sources: v.sources })) }
          : undefined,
        name: c.version && !c.versionConflict ? `${name}, ${c.version}` : name,
        who: c.who === "Not on file" ? "giver not on file" : c.who,
      });
      return base;
    };
  }

  // ---- Core Jobs (6 rows from the approved career graph) ----
  const CORE_JOBS = [
    {
      id: "job-hollowbrook",
      key: `job:${HC}`,
      employer: HC,
      title: "Evening class teacher",
      years: "Jan 2021, still going",
      projects: "0",
      projectsNum: 0,
      technologies: "Lesson planner",
      techCount: 1,
      sources: 2,
      state: "yes",
    },
    {
      id: "job-bramblewick",
      key: `job:${BC}`,
      employer: BC,
      title: "Frame builder and tools developer",
      years: "Mar 2018, still going",
      projects: "3 projects",
      projectsNum: 3,
      technologies: "TypeScript, Rust, SQLite +8",
      techCount: 11,
      sources: 4,
      state: "yes",
    },
    {
      id: "job-freelance",
      key: `job:${FR}`,
      employer: FR,
      title: "Web developer",
      years: "Apr 2016 to Feb 2018",
      projects: "3 clients",
      projectsNum: 3,
      technologies: "WordPress, PHP, CSS +4",
      techCount: 7,
      sources: 3,
      state: "yes",
    },
    {
      id: "job-larkspur",
      key: `job:${LM}`,
      employer: LM,
      title: "Senior software developer (3 roles)",
      years: "Sep 2012 to Feb 2018",
      projects: "14 projects",
      projectsNum: 14,
      technologies: "TypeScript, Orderbase, Python +11",
      techCount: 14,
      sources: 5,
      state: "auto",
    },
    {
      id: "job-thistledown",
      key: `job:${TT}`,
      employer: TT,
      title: "Workshop manager",
      years: "May 2012, end not on file",
      projects: "0",
      projectsNum: 0,
      technologies: "Stock sheets, Lathe",
      techCount: 2,
      sources: 1,
      state: "one",
    },
    {
      id: "job-corrigan",
      key: `job:${CV}`,
      employer: CV,
      title: "Software developer",
      years: "Mar 2009 to Aug 2012",
      projects: "1 project",
      projectsNum: 1,
      technologies: "Orderbase, Press tools, Perl +4",
      techCount: 7,
      sources: 4,
      state: "yes",
    },
  ];

  // ---- Core Projects (from Graph.PROJECTS) ----
  const CORE_PROJECTS = [
    { id: "proj-cut-list", key: "project:Cut list printer", name: "Cut list printer", forWhom: BC, years: "Mar 2024 to Sep 2024", technologies: "Rust, PDF kit", sources: 2, state: "auto" },
    { id: "proj-jig", key: "project:Jig planner", name: "Jig planner", forWhom: BC, years: "Jan 2022, end not on file", technologies: "Three.js", sources: 2, state: "auto" },
    { id: "proj-order-book", key: "project:Order book", name: "Order book", forWhom: BC, years: "2019 to May 2020", technologies: "SQLite", sources: 2, state: "yes" },
    { id: "proj-walking", key: "project:Walking guides", name: "Walking guides", forWhom: "Copperbeech Allotments", years: "Sep 2017 to Jan 2018", technologies: "JavaScript", sources: 2, state: "auto" },
    { id: "proj-print-orders", key: "project:Print orders", name: "Print orders", forWhom: "Tansy & Rook", years: "Feb 2016 to Aug 2017", technologies: "Orderbase, Labelforge, Barcode readers", sources: 3, state: "auto" },
    { id: "proj-route-sheets", key: "project:Route sheets", name: "Route sheets", forWhom: "Nettlebed Farm", years: "Nov 2015 to May 2016", technologies: "TypeScript, Node.js", sources: 2, state: "yes" },
    { id: "proj-legend-editor", key: "project:Legend editor", name: "Legend editor", forWhom: "Quillfeather Books", years: "Sep 2014 to Jun 2015", technologies: "TypeScript, React", sources: 4, state: "auto" },
    { id: "proj-station-maps", key: "project:Station maps", name: "Station maps", forWhom: "Applecart Deliveries", years: "2014", technologies: "Not on file", sources: 1, state: "one" },
    { id: "proj-tile-service", key: "project:Map tile service", name: "Map tile service", forWhom: LM, years: "Mar 2013 to Oct 2015", technologies: "Python, Tilewright", sources: 3, state: "auto" },
    { id: "proj-street-index", key: "project:Street index", name: "Street index", forWhom: LM, years: "Oct 2012 to Feb 2013", technologies: "PostgreSQL", sources: 1, state: "waiting" },
    { id: "proj-print-queue", key: "project:Print queue", name: "Print queue", forWhom: CV, years: "Apr 2010 to Jul 2012", technologies: "Perl, Shell scripts", sources: 2, state: "yes" },
    { id: "proj-proof-viewer", key: "project:Proof viewer", name: "Proof viewer", forWhom: "Tansy & Rook", years: "Not on file", technologies: "Not on file", sources: 2, state: "auto" },
    { id: "proj-price-labels", key: "project:Price labels", name: "Price labels", forWhom: "Applecart Deliveries", years: "Not on file", technologies: "Not on file", sources: 1, state: "waiting" },
    { id: "proj-fold-guide", key: "project:Fold guide", name: "Fold guide", forWhom: LM, years: "Not on file", technologies: "Not on file", sources: 1, state: "one" },
  ];

  // ---- Core Technologies (built directly from Life.FULL with distinct source counts) ----
  function coreTechnologies() {
    const M = globalThis.Marks;
    const { G } = globalThis.Graph;
    return globalThis.Life.FULL.map((s) => {
      const uses = G.uses.filter((u) => u.name === s.name);
      const distinctSrc = new Set(uses.flatMap((u) => [...(u.src ?? []), ...(u.no ?? [])]));
      const whereList = [...new Set(uses.map((u) => u.project ? `${u.project} (${u.job})` : u.job))];
      const yearsParts = [];
      for (const u of uses) {
        if (!u.from) continue;
        const d = M.dates(M.filled(u), true).join(", ");
        if (!yearsParts.includes(d)) yearsParts.push(d);
      }
      const states = uses.map((u) => M.stateOf(u));
      let state = "yes";
      if (states.includes("disagree")) state = "disagree";
      else if (states.includes("conflict")) state = "conflict";
      else if (states.includes("waiting")) state = "waiting";
      else if (states.includes("auto")) state = "auto";
      else if (states.includes("one")) state = "one";
      else if (states.every((x) => x === "yes")) state = "yes";
      return {
        id: s.id.replace(/^skill-/, "tech-"),
        key: `tech:${s.name}`,
        name: s.name,
        yearsUsed: yearsParts.length ? yearsParts.join("; ") : "Not on file",
        where: whereList.length ? whereList.join("; ") : "Not tied to any work",
        sources: distinctSrc.size,
        state,
      };
    });
  }

  // ---- Certificates (covering all 5 required states + 3+ giver group) ----
  const CERTIFICATES = [
    // Group: Guild of Small Forges (4 certificates -> grouped because >= 3)
    {
      id: "cert-brazing",
      key: "cert:Brazing level 2",
      name: "Brazing level 2",
      version: "Version 2",
      versionUnsure: false,
      giver: "Guild of Small Forges",
      earned: "Mar 2019",
      runsOutKind: "past",
      runsOut: "Mar 2024",
      proof: "In a document",
      paper: true,
      ownWord: false,
      sources: 2,
      state: "yes",
    },
    {
      id: "cert-silver",
      key: "cert:Silver soldering",
      name: "Silver soldering",
      version: "Version 1",
      versionUnsure: false,
      giver: "Guild of Small Forges",
      earned: "Jun 2020",
      runsOutKind: "never",
      runsOut: "Does not run out",
      proof: "In a document",
      paper: true,
      ownWord: false,
      sources: 2,
      state: "auto",
    },
    {
      id: "cert-electrics",
      key: "cert:Workshop electrics",
      name: "Workshop electrics",
      version: "Version 4 or 5: which one?",
      versionUnsure: true,
      giver: "Guild of Small Forges",
      earned: "Nov 2021",
      runsOutKind: "date",
      runsOut: "Nov 2026",
      proof: "On a profile",
      paper: false,
      ownWord: false,
      sources: 2,
      state: "conflict",
    },
    {
      id: "cert-annealing",
      key: "cert:Annealing & temper",
      name: "Annealing & temper",
      version: "Version 1",
      versionUnsure: false,
      giver: "Guild of Small Forges",
      earned: "2022",
      runsOutKind: "none",
      runsOut: "Not on file",
      proof: "Your own word",
      paper: false,
      ownWord: true,
      sources: 0,
      state: "yes",
    },
    // Ungrouped givers (< 3 certificates each)
    {
      id: "cert-first-aid",
      key: "cert:First aid",
      name: "First aid",
      version: "Not on file",
      versionUnsure: false,
      giver: "Red Lantern Training",
      earned: "Nov 2023",
      runsOutKind: "date",
      runsOut: "Nov 2028",
      proof: "In a document",
      paper: true,
      ownWord: false,
      sources: 1,
      state: "yes",
    },
    {
      id: "cert-web-a11y",
      key: "cert:Web accessibility",
      name: "Web accessibility",
      version: "Version 2.1",
      versionUnsure: false,
      giver: "Ostler & Finch",
      earned: "Oct 2015",
      runsOutKind: "never",
      runsOut: "Does not run out",
      proof: "On a profile",
      paper: false,
      ownWord: false,
      sources: 2,
      state: "yes",
    },
    {
      id: "cert-map-drafting",
      key: "cert:Map drafting",
      name: "Map drafting",
      version: "Not on file",
      versionUnsure: false,
      giver: "Ostler & Finch",
      earned: "Not on file",
      runsOutKind: "none",
      runsOut: "Not on file",
      proof: "In a resume",
      paper: false,
      ownWord: false,
      sources: 1,
      state: "one",
    },
    {
      id: "cert-wheel-truing",
      key: "cert:Wheel truing",
      name: "Wheel truing",
      version: "Not on file",
      versionUnsure: false,
      giver: "Saddler’s Lane Bike Kitchen",
      earned: "2017",
      runsOutKind: "none",
      runsOut: "Not on file",
      proof: "On a profile",
      paper: false,
      ownWord: false,
      sources: 1,
      state: "waiting",
    },
    {
      id: "cert-lathe-safety",
      key: "cert:Lathe safety",
      name: "Lathe safety",
      version: "Not on file",
      versionUnsure: false,
      giver: "Not on file",
      earned: "Not on file",
      runsOutKind: "none",
      runsOut: "Not on file",
      proof: "In a resume",
      paper: false,
      ownWord: false,
      sources: 1,
      state: "waiting",
    },
  ];

  // ---- 60-row stress datasets (100% made-up local workshops, presses, and craft firms) ----
  const EXTRA_FIRMS = [
    "Alderney Press", "Ashbrook Bindery", "Barleycorn Mill", "Bellwether Tools", "Birchwood Maps",
    "Bramble & Reed", "Briarwood Foundry", "Cairn & Compass", "Chalkhill Print", "Cinderblock Works",
    "Cloverleaf Press", "Cobblestone Bikes", "Coppermill Craft", "Crowfoot Paper", "Damson Ink",
    "Dewdrop Cartography", "Elderberry Studio", "Elmwood Workshop", "Fenwick Foundry", "Fernbank Press",
    "Flintlock Letterpress", "Foxglove Books", "Gorse & Reed", "Gristmill Theatre", "Hawthorn Maps",
    "Hazelwood Print", "Heatherbell Mill", "Holm Oak Cycles", "Juniper & Loom", "Kestrel Bindery",
    "Lindenwood Press", "Mallow Creek Studio", "Meadowbrook Mill", "Mossbank Tools", "Nettleton Print",
    "Oakhaven Forge", "Osprey Yard", "Pebbleford Forge", "Pennywhistle Labs", "Pinecone Maps",
    "Plumtree Works", "Quince & Press", "Redwing Workshop", "Rowan Tree Print", "Ryegrass Studio",
    "Saffron & Ink", "Silverleaf Bindery", "Sloebush Cycles", "Sorrel Creek Maps", "Spindlewood Craft",
    "Starling Press", "Thornbury Print", "Watercress Mill", "Wren & Willow",
  ];

  const EXTRA_ROLES = [
    "Print systems developer", "Workshop tools developer", "Typesetting lead", "Catalogue developer",
    "Map production developer", "Order desk engineer", "Shop floor coordinator", "Archive builder",
    "Press maintenance lead", "Bindery systems specialist", "Evening instructor", "Frame tooling assistant",
  ];

  const EXTRA_TECHS = [
    "Orderbase, Press tools", "TypeScript, SQLite", "Python, PostgreSQL", "Perl, Shell scripts",
    "HTML, CSS, JavaScript", "Rust, PDF kit", "Node.js, React", "WordPress, PHP",
    "Tilewright, SQL", "Three.js, WebAssembly", "Docker, Playwright", "PostScript, Labelforge",
  ];

  const EXTRA_PROJECTS = [
    "Sheet counter", "Ink ledger", "Proof register", "Parcel labels", "Folio index",
    "Press schedule", "Spoke table", "Rota sheet", "Delivery slips", "Binding tracker",
    "Paper stock log", "Map fold calculator", "Plate archive", "Customer cards", "Invoice export",
    "Shelf tags", "Timber cut list", "Kiln logbook", "Wheel stand spec", "Bench checklist",
    "Order slips", "Dispatch board", "Colour swatches", "Type catalogue", "Workshop calendar",
    "Crate stickers", "Specimen book", "Tool checkout", "Repair tickets", "Parts list",
    "Route cards", "Town gazetteer", "Atlas plates", "Field sketch book", "Signage templates",
    "Batch tracker", "Glue room timer", "Stitched booklet tool", "Carton planner", "Trim guide",
    "Margin checker", "Font index", "Cover proofs", "Press check log", "Reprint queue",
    "Label batcher",
  ];

  const STATES_CYCLE = ["yes", "auto", "auto", "waiting", "one", "yes", "auto", "one"];

  function sixtyJobs() {
    const out = [...CORE_JOBS];
    for (let i = 0; out.length < 60; i++) {
      const firm = EXTRA_FIRMS[i % EXTRA_FIRMS.length];
      const role = EXTRA_ROLES[i % EXTRA_ROLES.length];
      const y1 = 2008 + (i % 15);
      const y2 = y1 + 1 + (i % 2);
      const st = STATES_CYCLE[i % STATES_CYCLE.length];
      const sources = st === "one" ? 1 : st === "waiting" ? 1 : 2 + (i % 3);
      const pNum = i % 4;
      out.push({
        id: `job-extra-${i + 1}`,
        key: `job:${LM}`, // clicking opens Larkspur Maps in the prototype so full Brief E page works
        employer: firm,
        title: role,
        years: i % 9 === 0 ? `${y1}, end not on file` : `${y1} to ${y2}`,
        projects: pNum === 0 ? "0" : pNum === 1 ? "1 project" : `${pNum} projects`,
        projectsNum: pNum,
        technologies: EXTRA_TECHS[i % EXTRA_TECHS.length],
        techCount: 2,
        sources,
        state: st,
      });
    }
    return out;
  }

  function sixtyProjects() {
    const out = [...CORE_PROJECTS];
    for (let i = 0; out.length < 60; i++) {
      const name = EXTRA_PROJECTS[i % EXTRA_PROJECTS.length];
      const forWhom = EXTRA_FIRMS[(i + 7) % EXTRA_FIRMS.length];
      const y1 = 2010 + (i % 14);
      const st = STATES_CYCLE[i % STATES_CYCLE.length];
      const sources = st === "one" ? 1 : st === "waiting" ? 1 : 2 + (i % 3);
      out.push({
        id: `proj-extra-${i + 1}`,
        key: "project:Print orders",
        name,
        forWhom,
        years: i % 7 === 0 ? "Not on file" : i % 3 === 0 ? `${y1}` : `${y1} to ${y1 + 1}`,
        technologies: EXTRA_TECHS[i % EXTRA_TECHS.length],
        sources,
        state: st,
      });
    }
    return out;
  }

  return {
    extendGraph,
    CORE_JOBS,
    CORE_PROJECTS,
    CERTIFICATES,
    coreTechnologies,
    sixtyJobs,
    sixtyProjects,
  };
})();
