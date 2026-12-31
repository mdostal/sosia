// Made-up papers and pages. 142 not read: 131 go, 4 are held, 7 are close versions. In the order they are read: about work first.
const Data = (() => {
  const F = { state: "free", by: null, reason: null }, W = (reason) => ({ state: "held", by: "words", reason });
  const p = (name, kind, more = {}) => ({ id: name.replace(/\W+/g, "-"), name, kind, h: { ...F }, says: "", ...more });
  const goes = [
    ...["resume-2024.docx", "old-resume.pdf", "resume-maps.pdf", "resume-print-shop.docx", "resume-short.docx", "resume-for-talks.pdf", "resume-2009.doc"].map((n) => p(n, "Resume")),
    ...["marlo.example/work", "marlo.example/orderbase", "marlo.example/talks", "marlo.example/about"].map((n) => p(n, "Your website")),
    ...["brazing-certificate.pdf", "press-tools-course.pdf", "first-aid-2021.pdf", "forklift-card.pdf", "colour-proofing.pdf", "orderbase-2-exam.pdf", "typesetting-course.pdf", "map-projection-course.pdf", "fire-warden.pdf"].map((n) => p(n, "Certificate")),
    ...["studio-call.txt", "print-orders-talk.txt", "robin-and-i-on-maps.txt", "shop-floor-talk.txt", "how-we-moved-to-orderbase.txt"].map((n) => p(n, "What you said")),
    ...["orderbase-handbook.pdf", "timetable-notes.txt", "press-tools-plan.docx", "larkspur-tile-service.md", "tansy-rook-order-form.pdf", "print-orders-2016.docx", "corrigan-vale-handover.docx", "paper-stock-list.txt", "map-legend-draft.md", "workshop-rota.txt", "proofing-steps.docx", "colour-notes.txt", "order-book-notes.md"].map((n) => p(n, "Notes")),
    ...Array.from({ length: 93 }, (_, i) => p(`workshop-notes-${String(i + 1).padStart(3, "0")}.txt`, "Notes")),
  ];
  const held = [["committee-letter.pdf", "unsure"], ["reference-for-robin-vale.docx", "someone_else"], ["scan-004.txt", "health"], ["year-end-form-2025.pdf", "tax"]].map(([n, r]) => p(n, "Notes", { h: W(r) }));
  const close = [["resume-2024-b.docx", "resume-2024.docx"], ["resume-2023.docx", "resume-2024.docx"], ["resume-2022.docx", "resume-2024.docx"], ["resume-2021.docx", "resume-2024.docx"], ["resume-maps-final.pdf", "resume-maps.pdf"], ["resume-maps-2.pdf", "resume-maps.pdf"], ["old-resume-copy.docx", "old-resume.pdf"]].map(([n, of]) => p(n, "Resume", { close: of }));
  const failed = [["workshop-notes-041.txt", "No answer after 10 minutes, twice."], ["workshop-notes-066.txt", "The answer could not be used, twice."], ["workshop-notes-090.txt", "Your twin was busy with a backup at that moment."]];
  const HAVE = [{ name: "Harbour safety" }, { name: "Wheel truing" }, { name: "Lathe safety", held: true }];
  /** How many of each kind are in and read, when `n` papers are read, in that order. */
  const kinds = (n, { all = false } = {}) => { const part = (from, size) => Math.max(0, Math.min(size, n - from));
    return [{ id: "resumes", name: "Resumes", in: all ? 7 : 14, read: part(0, 7), close: all ? 0 : 7, add: "resumes" }, { id: "linkedin", name: "LinkedIn export", in: 1, byLine: true, add: "a LinkedIn export" }, { id: "site", name: "Your website", in: 4, what: "page", read: part(7, 4) }, { id: "certificates", name: "Certificates", in: 9, read: part(11, 9), papers: HAVE, add: "certificates" }, { id: "said", name: "What you said", in: 5, what: "talk", read: part(20, 5), add: "something you said" }, { id: "notes", name: "Notes and other papers", in: all ? 117 : 110, read: all ? 117 : part(25, 106), add: "notes" }]; };
  const few = [{ id: "resumes", name: "Resumes", in: 1, read: 0, add: "resumes" }, { id: "linkedin", name: "LinkedIn export", in: 0, add: "a LinkedIn export" }, { id: "site", name: "Your website", in: 0 }, { id: "certificates", name: "Certificates", in: 0, papers: HAVE.slice(0, 1), add: "certificates" }, { id: "said", name: "What you said", in: 0, add: "something you said" }, { id: "notes", name: "Notes and other papers", in: 2, read: 0, add: "notes" }];
  const none = few.map((k) => ({ ...k, in: 0, papers: [] }));
  const base = { read: 0, left: 131, held: 4, close: 7, msPerPaper: null, found: null, byOwner: false }, at = { ...base, read: 38, left: 93, msPerPaper: 77000, found: { jobs: 6, tech: 41 } }, end = { ...base, read: 131, left: 0, found: { jobs: 9, tech: 63 }, receipt: [214, 5, 180] };
  const STATES = {
    before: { ...base, state: "before" }, "start-failed": { ...base, state: "before", trouble: "start" },
    here: { ...base, state: "before", who: "the model on this computer", here: true },
    few: { ...base, state: "before", left: 3, held: 0, close: 0, few: true }, one: { ...base, state: "before", left: 1, held: 0, close: 0, few: true, single: true },
    fresh: { ...base, state: "before", fresh: true, read: 131, left: 6, held: 1, close: 0 },
    running: { ...at, state: "going", read: 37, left: 94 }, early: { ...base, state: "going", read: 2, left: 129, found: { jobs: 2, tech: 9 } }, restarted: { ...at, state: "going", read: 52, left: 79, restarted: true, found: { jobs: 6, tech: 44 } }, "stop-failed": { ...at, state: "going", read: 37, left: 94, trouble: "stop" },
    stopped: { ...at, state: "stopped", byOwner: true }, limit: { ...at, state: "limit", next: "15:10" }, "signed-out": { ...at, state: "signed_out" }, offline: { ...at, state: "offline" }, "no-model": { ...base, state: "no_model" }, "no-model-later": { ...at, state: "no_model" },
    done: { ...end, state: "done" }, "done-failed": { ...end, state: "done", read: 128, left: 3, failed: 3 }, "done-shut": { ...end, state: "done", receipt: [null, 5, 180] },
    nothing: { ...end, state: "nothing", read: 142, held: 0, close: 0 }, empty: { ...base, state: "empty", left: 0, held: 0, close: 0, none: true },
    look: { ...base, state: "look", all: 142, looked: 38, held: 2 }, mirror: { ...base, state: "mirror", held: 0 }, loading: { ...base, state: "loading" }, unknown: { ...base, state: "unknown" },
    "before-website": { ...base, state: "before", pages: false }, // at release (d): no list of a website's pages yet
  };
  const get = (name) => { const r = { ...STATES[name], name }; if (!["loading", "unknown"].includes(name)) r.kinds = r.none ? none : r.few ? (r.single ? few.map((k) => (k.id === "notes" ? { ...k, in: 0 } : k)) : few) : r.fresh ? kinds(131).map((k) => (k.id === "notes" ? { ...k, in: 117 } : k)) : kinds(r.read, { all: name === "nothing" }); return r; };
  const page = (title, url, more = {}) => ({ title, url: `https://marlo.example${url}`, on: true, ...more });
  const PAGES = [page("Work", "/work"), page("How the print shop moved to Orderbase", "/work/orderbase-at-corrigan-and-vale-print"), page("Print orders for Tansy & Rook", "/work/print-orders"), page("Larkspur Maps: a service for map tiles", "/work/larkspur-tiles"), page("Press tools", "/work/press-tools"), page("Talks", "/talks"), page("Why paper maps still matter", "/talks/paper-maps"), page("Notes on proofing colours", "/notes/proofing"), page("About", "/about"), page("Teaching", "/teaching"), page("Contact", "/contact"), page("Privacy", "/privacy")];
  const had = (n) => PAGES.map((x, i) => (i < n ? { ...x, had: true, on: false } : { ...x }));
  const MISS = [{ title: "Teaching", url: "https://marlo.example/teaching", why: "The site did not answer in time.", again: true }], NOTEXT = { title: "Press tools", url: "https://marlo.example/work/press-tools", why: Site.NOTEXT }, LEFT = { title: "Talks", url: "https://marlo.example/talks", why: "Not taken: it leads to another site, slides.example.", left: true };
  const w = { host: "marlo.example", typed: "https://marlo.example", missed: [] };
  const SITES = { ask: { state: "ask" }, looking: { ...w, state: "looking" }, list: { ...w, state: "list", pages: had(0) }, had: { ...w, state: "list", pages: had(2) }, none: { ...w, state: "list", pages: had(0).map((x) => ({ ...x, on: false })) },
    sixty: { ...w, state: "list", more: true, pages: [...had(0), ...Array.from({ length: 48 }, (_, i) => page(`Workshop diary, week ${i + 1}`, `/diary/week-${i + 1}`))] }, one: { ...w, state: "one", pages: [page("Robin Marlo, maps and print", "/")] },
    notext: { ...w, state: "notext" }, away: { ...w, state: "away", to: "robins-shop.example" }, unreached: { ...w, state: "unreached" }, notype: { ...w, state: "notype", typed: "marlo" }, taking: { ...w, state: "taking", at: 4, of: 12 },
    some: { ...w, state: "done", taken: 9, missed: [...MISS, NOTEXT, LEFT] }, taken: { ...w, state: "done", taken: 12 }, mirror: { ...w, state: "mirror" } };
  return { goes, held, close, failed, get, STATES, SITES, MISS };
})();
