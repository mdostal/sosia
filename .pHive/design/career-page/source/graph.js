// The made-up life as a small graph: pieces, ties, sources and their exact words. One name on the page: Graph.
// Every page is read from here, so a job, its project, its client and a technology always say the same thing.
// Everybody, every firm and every paper in it is made up. It widens Life (career-years) and the approved timeline's jobs; it changes neither file.
globalThis.Graph = (() => {
  const CV = "Corrigan & Vale Print", LM = "Larkspur Maps", TT = "Thistledown Tools", FR = "Freelance", BC = "Bramblewick Cycles", HC = "Hollowbrook College";
  // ---- 1. The sources. One paper is one source, however often it speaks.
  const SRC = {
    li: ["Your profile on LinkedIn", "Profile"], cv18: ["resume-2018.pdf", "Resume"], cv16: ["cv-2016.pdf", "Resume"], old: ["old-resume.docx", "Resume"], web: ["Your website, /work", "Website"], ref: ["reference-letter.pdf", "Letter"], cvp: ["corrigan-reference.pdf", "Letter"],
    notes: ["tile-service-notes.md", "Notes"], inv: ["invoices.csv", "Table"], repo: ["map-tiles-proxy", "Repository"], plan: ["print-orders-plan.docx", "Document"], eve: ["Map evening", "Recording"], walk: ["Workshop walkthrough", "Recording"], book: ["order-book-notes.md", "Notes"], jig: ["jig-planner", "Repository"],
    cls: ["evening-class-plan.docx", "Document"], braz: ["brazing-certificate.pdf", "Certificate"], aid: ["first-aid.pdf", "Certificate"], desk: ["workshop-rota.xlsx", "Table"],
  };
  const POOL = { [CV]: ["old", "li", "cvp", "cv16"], [LM]: ["li", "cv18", "ref", "old", "web"], [TT]: ["old", "li"], [FR]: ["inv", "web", "li", "cv18"], [BC]: ["li", "web", "walk", "book"], [HC]: ["li", "cls"] };
  const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

  // ---- 2. The jobs. [title, from, to, state, sources]
  const ROLES = {
    [CV]: [["Software developer", "yes", ["old", "li", "cvp"]]], [TT]: [["Workshop manager", "one", ["old"]]], [HC]: [["Evening class teacher", "yes", ["li", "cls"]]], [BC]: [["Frame builder and tools developer", "yes", ["li", "web", "walk"]]], [FR]: [["Web developer", "yes", ["inv", "web", "li"]]],
    [LM]: [["Interim operations lead for order systems and print automation", "auto", ["cv18", "ref"]], ["Senior software developer", "yes", ["li", "cv18", "ref", "web"]], ["Software developer", "auto", ["li", "old"]]],
  };
  // name, job, from, to (undefined: no date on file), state, sources, client, results [text, state, sources]
  const P = (name, job, from, to, state, src, forWhom, results = []) => ({ name, job, from, to, state, src, forWhom, results });
  const PROJECTS = [
    P("Walking guides", LM, "2017-09", "2018-01", "auto", ["cv18", "web"], "Copperbeech Allotments"),
    P("Print orders", LM, "2016-02", "2017-08", "auto", ["cv18", "ref"], "Tansy & Rook", [["orders printed the same day", "auto", ["cv18", "ref"]]]),
    P("Route sheets", LM, "2015-11", "2016-05", "yes", ["li", "web"], "Nettlebed Farm"),
    P("Legend editor", LM, "2014-09", "2015-06", "auto", ["li", "old", "ref", "web"], "Quillfeather Books", [["one legend for 40 map sheets", "one", ["web"]]]),
    P("Station maps", LM, "2014", "2014", "one", ["old"], "Applecart Deliveries"),
    P("Map tile service", LM, "2013-03", "2015-10", "auto", ["notes", "repo", "li"], "", [["map tiles ready in two minutes, not in an hour", "auto", ["notes", "eve"]]]),
    P("Street index", LM, "2012-10", "2013-02", "waiting", ["old"], ""),
    P("Proof viewer", LM, null, null, "auto", ["cv16", "plan"], "Tansy & Rook"), P("Price labels", LM, null, null, "waiting", ["inv"], "Applecart Deliveries"), P("Fold guide", LM, null, null, "one", ["web"], ""), P("Flood sheets", LM, null, null, "auto", ["eve", "notes"], ""), P("Paper atlas", LM, null, null, "one", ["cv16"], ""), P("Old map scans", LM, null, null, "waiting", ["repo"], ""), P("Index cards", LM, null, null, "one", ["plan"], ""),
    P("Print queue", CV, "2010-04", "2012-07", "yes", ["old", "cvp"], "", [["the queue kept its order after a power cut", "one", ["cvp"]]]),
    P("Order book", BC, "2019", "2020-05", "yes", ["book", "web"], ""), P("Jig planner", BC, "2022-01", null, "auto", ["jig", "walk"], ""), P("Cut list printer", BC, "2024-03", "2024-09", "auto", ["walk", "web"], ""),
  ];
  const CLIENTS = { // of freelance work: they have their own dates
    "Dovecote Ferries": ["2016-04", "2016-10", "auto", ["inv", "web"]], "Tansy & Rook": ["2017-01", "2017-05", "auto", ["inv", "cv18"]], "Hobnail Bakery": ["2017-06", "2018-02", "yes", []],
  };
  const CERTS = {
    "Brazing level 2": { who: "Guild of Small Forges", at: "2019-03", past: "2024-03", state: "yes", src: ["braz", "li"], shows: "Brazing", says: [["Earned", "14 Mar 2019", ["braz", "li"]], ["Ran out", "14 Mar 2024. It still counts as earned", ["braz"]], ["Number", "GSF-0419", ["braz"]]] },
    "First aid": { who: "Red Lantern Training", at: "2023-11", state: "yes", src: ["aid"], says: [["Earned", "Nov 2023", ["aid"]], ["Runs out", "Nov 2028", ["aid"]]] },
    "Wheel truing": { who: "Saddler’s Lane Bike Kitchen", at: "2017", state: "waiting", src: ["li"], paper: false, says: [["Earned", "some time in 2017, month not on file", ["li"]]] },
    "Web accessibility": { who: "Ostler & Finch", at: "2015-10", state: "auto", src: ["li", "cv16"], paper: false, says: [["Earned", "Oct 2015", ["li", "cv16"]], ["Runs out", "Does not run out", ["li"]]] },
    "Map drafting": { who: "Ostler & Finch", state: "one", src: ["old"], job: LM, paper: false, says: [["Earned", "date not on file", []]] },
  };

  // ---- 3. The words of a paper about one line. By hand where the drawings open them; else a sentence of the same kind.
  const WORDS = {
    "cv18|Print orders": ["page 1", "Moved <mark>print orders</mark> for Tansy &amp; Rook from paper to a page of our own, 2016 to 2017."], "ref|Print orders": ["page 1", "They ran <mark>the print orders project</mark> from February 2016 to August 2017, and ran it well."],
    "cv18|orders printed the same day": ["page 1", "Before, an order took three days. After, <mark>orders were printed the same day</mark>."], "ref|orders printed the same day": ["page 2", "Our customers got <mark>their prints on the day they ordered</mark>."],
    "cv18|Senior software developer": ["page 1", "<mark>Senior software developer</mark>, Larkspur Maps, June 2014 to February 2018."], "li|Senior software developer": ["under Experience", "<mark>Senior software developer</mark>, Larkspur Maps, Jun 2014 to Feb 2018."],
    "cv16|Orderbase|LM": ["page 1", "Print orders: moved the order desk from paper to <mark>Orderbase</mark> for Tansy &amp; Rook."], "old|Orderbase|CV": ["page 2", "Ran the order desk on <mark>Orderbase</mark> and kept the press tools in order."], "li|Orderbase|CV": ["under Skills", "<mark>Orderbase</mark>, press tools, Perl."], "cvp|Orderbase|CV": ["page 1", "Nobody knew <mark>our Orderbase desk</mark> better."], "cv16|Orderbase|CV": ["page 2", "2009 to 2012: <mark>Orderbase</mark>, PostScript, JavaScript."],
    "old|Perl|Print queue": ["page 2", "<mark>From 2010</mark> I wrote the print queue in Perl."], "cvp|Perl|Print queue": ["page 1", "The queue was begun <mark>in 2011</mark>, in Perl, and is still in use."],
    "old|Perl|LM": ["page 1", "Larkspur Maps: <mark>Perl</mark> and SQL for the street index."], "cv18|Perl|LM": ["page 2", "Tools at Larkspur Maps: <mark>Perl</mark>, PostgreSQL, Git."], "ref|Perl|LM": ["page 2", "They came from a Perl shop, but <mark>we never used Perl here</mark>."],
    "braz|Earned": ["page 1", "Brazing level 2, <mark>awarded on 14 March 2019</mark>."], "li|Earned|Brazing level 2": ["under Licences", "Brazing level 2, Guild of Small Forges. <mark>Issued Mar 2019</mark>."], "braz|Ran out": ["page 1", "This certificate is <mark>valid until 14 March 2024</mark>."], "braz|Number": ["page 1", "Certificate number <mark>GSF-0419</mark>."],
    "notes|Map tile service": ["line 3", "<mark>Tile service</mark>: started March 2013, handed over October 2015."],
  };
  const PLACE = { Resume: (h) => `page ${1 + (h % 2)}`, Letter: (h) => `page ${1 + (h % 2)}`, Document: (h) => `page ${1 + (h % 4)}`, Certificate: () => "page 1", Profile: () => "under Experience", Website: (h) => `part ${1 + (h % 3)}`, Notes: (h) => `line ${3 + (h % 40)}`, Table: (h) => `row ${2 + (h % 60)}`, Repository: () => "its first page", Recording: (h) => `at ${2 + (h % 30)}:${String(10 + (h % 49))}` };
  const escape = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  /** { place, html }: the exact words of one source about one line. `about` is the job or project it stands in. */
  function words(src, name, about = "") {
    const near = { [LM]: "LM", [CV]: "CV" }[about] ?? about, own = WORDS[`${src}|${name}|${near}`] ?? WORDS[`${src}|${name}`]; if (own) return { place: own[0], html: own[1] };
    const kind = SRC[src][1], h = hash(src + name), m = `<mark>${escape(name)}</mark>`, at = about && about !== FR ? escape(about) : "freelance work";
    const say = { Resume: [`${at}: ${m}, with a team of four.`, `Also ${m}, while at ${at}.`], Letter: [`I remember ${m} well.`, `At ${at} we could not have done ${m} without them.`], Profile: [`${m}, ${at}.`], Website: [`${m}. Made at ${at}.`, `What I did at ${at}: ${m}.`], Notes: [`To do for ${m}: ask who keeps the old files.`], Table: [`${at}; ${m}; paid`], Repository: [`This holds ${m}, written for ${at}.`], Document: [`This plan is about ${m}.`], Recording: [`and then we had ${m}, which took all winter`], Certificate: [`${m}`] }[kind];
    return { place: PLACE[kind](h), html: say[h % say.length] };
  }

  // ---- 4. The uses of a technology: those of Life, with a source for each number. At Larkspur Maps some are tied to a project.
  const MOVED = { TypeScript: ["Legend editor", "Route sheets"], React: ["Legend editor"], "Node.js": ["Route sheets"], PostgreSQL: ["Street index"], JavaScript: ["Walking guides"] };
  const project = (name) => PROJECTS.find((p) => p.name === name);
  function prepare(life, full, { state = "" } = {}) {
    for (const s of life.FULL) {
      s.uses = s.uses.flatMap((u) => { const to = u.job === LM && !u.project && MOVED[s.name]; return to ? to.map((n) => ({ ...u, project: n, from: project(n).from, to: project(n).to, sources: u.sources })) : [u]; });
      s.uses.forEach((u, i) => {
        u.id = i ? `${s.uses[0].id}-${i + 1}` : s.uses[0].id; const job = u.freelance ? FR : u.job, pool = u.project ? [...new Set([...project(u.project).src, ...POOL[job]])] : POOL[job], from = u.project ? 0 : hash(s.name) % pool.length, take = (n, k = 0) => Array.from({ length: Math.min(n, pool.length) }, (_, q) => pool[(from + k + q) % pool.length]);
        if (s.name === "Perl" && u.project) { u.differ.values[0].src = ["old"]; u.differ.values[1].src = ["cvp"]; u.src = ["old", "cvp"]; }
        else if (s.name === "Perl") { u.src = ["old", "cv18"]; u.no = ["ref"]; }
        else if (s.name === "Orderbase") u.src = u.project ? ["cv16"] : ["old", "li", "cvp", "cv16"];
        else u.src = take(u.sources ?? 1);
        if (!u.differ) u.sources = u.src.length;
      });
    }
    const drop = (names) => { for (let i = life.FULL.length - 1; i >= 0; i--) if (names.includes(life.FULL[i].name)) life.FULL.splice(i, 1); };
    if (state === "nothing") drop(["Lesson planner"]);
    if (state === "own") Object.assign(life.FULL.find((s) => s.name === "SQLite").uses[0], { src: [], sources: 0 });
    // The dated projects are drawn in the row; the others are only on the page.
    for (const j of full.jobs) { const mine = PROJECTS.filter((p) => p.job === j.name); if (j.name === LM) j.projects = mine.filter((p) => p.from).map((p) => ({ t: p.name, from: p.from, to: p.to })); j.undated = mine.filter((p) => !p.from).length; }
    build(life, full, state);
  }

  // ---- 5. The pieces. key: "job:…", "project:…", "client:…", "tech:…", "use:…", "cert:…", "role:…"
  const G = { jobs: new Map(), uses: [], skills: new Map(), talks: new Map() };
  function build(life, full, state) {
    for (const j of full.jobs) {
      const roles = ROLES[j.name].map(([name, st, src]) => { const r = j.roles.find((q) => q.t === name); return { name, from: r.from, to: r.to, state: st, src, job: j.name }; }), a = roles.map((r) => r.from).sort()[0], open = roles.some((r) => r.to === null), going = roles.some((r) => r.to === "going");
      G.jobs.set(j.name, { name: j.name, from: a, to: going ? "going" : open ? null : roles.map((r) => r.to).sort().at(-1), roles, free: j.name === FR, held: { [BC]: 2, [LM]: 1 }[j.name] ?? 0 });
    }
    for (const s of life.FULL) { G.skills.set(s.name, s); for (const u of s.uses) G.uses.push({ ...u, job: u.freelance ? FR : u.job }); }
    for (const t of life.TALKS) if (!G.skills.has(t.t)) G.skills.set(t.t, { kind: "skill", id: `skill-${t.t.toLowerCase().replace(/ /g, "-")}`, name: t.t, uses: [], talks: t.at.length, at: t.at });
    G.state = state;
  }
  return { SRC, G, PROJECTS, CLIENTS, CERTS, FREE: FR, words, prepare, project, hash, escape };
})();
