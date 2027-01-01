// Made-up papers and pages. 142 not read: 131 go, 4 are held, 7 are close versions. In the order they are read: about work first.
const Data = (() => {
  const F = { state: "free", by: null, reason: null }, W = (reason) => ({ state: "held", by: "words", reason });
  const p = (name, kind, more = {}) => ({ id: name.replace(/\W+/g, "-"), name, kind, h: { ...F }, says: "", ...more });
  const LATHE = "lathe-safety-card.pdf", notes = (n) => `workshop-notes-${String(n).padStart(3, "0")}.txt`;
  const goes = [
    ...["resume-2024.docx", "old-resume.pdf", "resume-maps.pdf", "resume-print-shop.docx", "resume-short.docx", "resume-for-talks.pdf", "resume-2009.doc"].map((n) => p(n, "resumes")),
    ...["marlo.example/work", "marlo.example/work/orderbase-at-corrigan-and-vale-print", "marlo.example/writing", "marlo.example/old-shop"].map((n) => p(n, "site")),
    ...["brazing-certificate.pdf", "press-tools-course.pdf", "first-aid-2021.pdf", "forklift-card.pdf", "colour-proofing.pdf", "orderbase-2-exam.pdf", "typesetting-course.pdf", "map-projection-course.pdf"].map((n) => p(n, "certificates")),
    ...["studio-call.txt", "print-orders-talk.txt", "robin-and-i-on-maps.txt", "shop-floor-talk.txt", "how-we-moved-to-orderbase.txt"].map((n) => p(n, "said")),
    ...["orderbase-handbook.pdf", "timetable-notes.txt", "press-tools-plan.docx", "larkspur-tile-service.md", "tansy-rook-order-form.pdf", "print-orders-2016.docx", "corrigan-vale-handover.docx", "paper-stock-list.txt", "map-legend-draft.md", "workshop-rota.txt", "proofing-steps.docx", "colour-notes.txt", "ink-prices.txt", "order-book-notes.md"].map((n) => p(n, "notes")),
    ...Array.from({ length: 93 }, (_, i) => p(notes(i + 1), "notes")),
  ];
  const held = [["committee-letter.pdf", "unsure", "notes"], [LATHE, "unsure", "certificates"], ["reference-for-robin-vale.docx", "someone_else", "notes"], ["scan-004.txt", "health", "notes"]].map(([n, r, k]) => p(n, k, { h: W(r) }));
  const close = [["resume-2024-b.docx", "resume-2024.docx"], ["resume-2023.docx", "resume-2024.docx"], ["resume-2022.docx", "resume-2024.docx"], ["resume-2021.docx", "resume-2024.docx"], ["resume-maps-final.pdf", "resume-maps.pdf"], ["resume-maps-2.pdf", "resume-maps.pdf"], ["old-resume-copy.docx", "old-resume.pdf"]].map(([n, of]) => p(n, "resumes", { close: of }));
  const WHY = { [notes(41)]: "No answer after 10 minutes, twice.", [notes(66)]: "The answer could not be used, twice.", [notes(90)]: "Your twin was busy with a backup at that moment." };
  const KINDS = [["resumes", "Resumes", "Resume", "resumes"], ["linkedin", "LinkedIn export", "", "a LinkedIn export"], ["site", "Your website", "Your website", "pages", "page"], ["certificates", "Certificates", "Certificate", "certificates"], ["said", "What you said", "What you said", "something you said", "talk"], ["notes", "Notes and other papers", "Notes", "notes"]];
  const one = Object.fromEntries(KINDS.map(([id, , n]) => [id, n]));
  /** The papers of a state. Every number on the page is counted from them, so they agree. */
  const papers = (name) => { const N = { running: 37, "stop-failed": 37, early: 2, restarted: 52, before: 0 }, n = N[name] ?? (["stopped", "limit", "signed-out", "offline", "no-model-later", "model-down", "other"].includes(name) ? 38 : ["done", "done-failed", "done-shut", "nothing", "fresh", "pass"].includes(name) ? 131 : 0), copy = (x) => ({ ...x, h: { ...x.h } });
    if (name === "empty") return []; if (name === "few") return [goes[0], goes[30], goes[31]].map(copy); if (name === "one") return [copy(goes[0])];
    let all = [...goes.map((x, i) => ({ ...copy(x), done: i < n })), ...held.map(copy), ...close.map(copy)];
    if (name === "running-failed") all = all.map((x, i) => ({ ...x, done: i < 82, failed: x.name === notes(41) }));
    if (name === "done-failed") for (const x of all) if (WHY[x.name]) x.failed = true;
    if (name === "nothing") all = [...goes.map((x) => ({ ...copy(x), done: true })), ...Array.from({ length: 11 }, (_, i) => ({ ...p(notes(94 + i), "notes"), done: true }))];
    if (name === "fresh") all.push(...Array.from({ length: 6 }, (_, i) => p(notes(94 + i), "notes")));
    if (name === "unlooked") for (const x of all.filter((y) => y.kind === "notes" && !y.done).slice(-5, -3)) x.h = { state: "not_looked_at", by: null, reason: null };
    if (name === "look") all = all.map((x) => ({ ...x, close: undefined, h: goes.slice(0, 36).some((g) => g.id === x.id) || ["committee-letter.pdf", LATHE].includes(x.name) ? x.h : { state: "not_looked_at", by: null, reason: null } }));
    return all; };
  /** Counted anew after each press. `base`: papers done before this reading began (a second reading counts from 1). */
  const count = (r, list) => { const is = (f) => list.filter(f).length, H = (x) => x.h.state === "held", U = (x) => x.h.state === "not_looked_at", C = (x) => !!x.close && !x.too && !x.done && !H(x), G = (x) => !x.done && !H(x) && !U(x) && !C(x);
    const done = is((x) => x.done), left = is(G), base = r.base ?? 0, failed = is((x) => x.failed), n = Math.max(0, done - base);
    Object.assign(r, { papers: list.length, left, held: is(H), close: is(C), unlooked: is(U), failed, n, read: Math.max(0, n - failed), all: n + left });
    r.kinds = ["loading", "unknown"].includes(r.state) ? null : KINDS.map(([id, name, , add, what]) => { const mine = list.filter((x) => x.kind === id), f = (g) => mine.filter(g).length, few = ["few", "one"].includes(r.name);
      return id === "linkedin" ? { id, name, add, in: few || r.name === "empty" ? 0 : 1, byLine: true } : { id, name, add, what, in: mine.length, read: f((x) => x.done && !x.failed), held: f(H), close: f(C), papers: id === "certificates" && r.name !== "empty" ? [{ name: "Harbour safety" }, ...(few ? [] : [{ name: "Wheel truing" }]), ...list.filter((x) => x.name === LATHE && H(x)).map(() => ({ name: "Lathe safety", held: true }))] : [] }; });
    return r; };
  const at = { msPerPaper: 77000, found: { jobs: 6, tech: 41 } }, end = { found: { jobs: 9, tech: 63 }, receipt: [214, 5, 180] };
  const STATES = {
    before: { state: "before" }, "before-website": { state: "before", pages: false }, // at release (d): no list of a website's pages yet
    "start-failed": { state: "before", trouble: "start" }, here: { state: "before", who: "the model on this computer", here: true }, unlooked: { state: "before" }, few: { state: "before" }, one: { state: "before" }, fresh: { ...end, state: "done" },
    running: { ...at, state: "going" }, early: { state: "going", found: { jobs: 2, tech: 9 } }, restarted: { ...at, state: "going", restarted: true, found: { jobs: 6, tech: 44 } }, "running-failed": { ...at, state: "going", found: { jobs: 7, tech: 52 } }, "stop-failed": { ...at, state: "going", trouble: "stop" },
    stopped: { ...at, state: "stopped", byOwner: true }, limit: { ...at, state: "limit", next: "15:10" }, "signed-out": { ...at, state: "signed_out" }, offline: { ...at, state: "offline" }, "model-down": { ...at, state: "model_down", who: "the model on this computer", here: true }, other: { ...at, state: "other", stopped: "The key was refused. Check that it is whole and still valid, or make a new one." }, "no-model": { state: "no_model", nobody: true }, "no-model-later": { ...at, state: "no_model", nobody: true },
    pass: { ...end, state: "pass" }, done: { ...end, state: "done" }, "done-failed": { ...end, state: "done" }, "done-shut": { ...end, state: "done", receipt: [null, 5, 180] },
    nothing: { ...end, state: "nothing" }, empty: { state: "empty" }, look: { state: "look" }, mirror: { state: "mirror" }, loading: { state: "loading" }, unknown: { state: "unknown" },
  };
  /** A state and its papers. After an end, papers that can go make it "before" again, with the last receipt under them. */
  const get = (name) => { const r = { ...STATES[name], name }, list = papers(name); count(r, list); return { r: later(r, list), list }; };
  const later = (r, list) => { if (["done", "nothing"].includes(r.state) && r.left && !r.after) Object.assign(r, { state: "before", after: true, back: r.state, backBase: r.base ?? 0, base: list.filter((x) => x.done).length }); else if (r.after && r.state === "before" && !r.left) Object.assign(r, { state: r.back, after: false, base: r.backBase }); return count(r, list); };
  const page = (title, url, more = {}) => ({ title, url: `https://marlo.example${url}`, on: true, ...more });
  const PAGES = [page("Work", "/work"), page("How the print shop moved to Orderbase", "/work/orderbase-at-corrigan-and-vale-print"), page("Print orders for Tansy & Rook", "/work/print-orders"), page("Larkspur Maps: a service for map tiles", "/work/larkspur-tiles"), page("Press tools", "/work/press-tools"), page("Talks", "/talks"), page("Why paper maps still matter", "/talks/paper-maps"), page("Notes on proofing colours", "/notes/proofing"), page("About", "/about"), page("Teaching", "/teaching"), page("Contact", "/contact"), page("Privacy", "/privacy")];
  const had = (n) => PAGES.map((x, i) => (i < n ? { ...x, had: true, on: false } : { ...x }));
  const MISS = [{ title: "Teaching", url: "https://marlo.example/teaching", why: "The site did not answer in time.", again: true }], NOTEXT = { title: "Press tools", url: "https://marlo.example/work/press-tools", why: Site.NOTEXT }, LEFT = { title: "Talks", url: "https://marlo.example/talks", why: "Not taken: it leads to another site, slides.example.", left: true };
  const w = { host: "marlo.example", typed: "https://marlo.example", missed: [] };
  const SITES = { ask: { state: "ask" }, looking: { ...w, state: "looking" }, list: { ...w, state: "list", pages: had(0) }, had: { ...w, state: "list", pages: had(2) }, none: { ...w, state: "list", pages: had(0).map((x) => ({ ...x, on: false })) },
    sixty: { ...w, state: "list", more: true, pages: [...had(0), ...Array.from({ length: 48 }, (_, i) => page(`Workshop diary, week ${i + 1}`, `/diary/week-${i + 1}`))] }, one: { ...w, state: "one", pages: [page("Robin Marlo, maps and print", "/")] },
    notext: { ...w, state: "notext" }, away: { ...w, state: "away", to: "robins-shop.example" }, unreached: { ...w, state: "unreached" }, notype: { ...w, state: "notype", typed: "marlo" }, taking: { ...w, state: "taking", at: 4, of: 12 },
    some: { ...w, state: "done", taken: 9, missed: [...MISS, NOTEXT, LEFT] }, taken: { ...w, state: "done", taken: 12 }, mirror: { ...w, state: "mirror" } };
  return { get, count, later, page: p, one, WHY, STATES, SITES, MISS };
})();
