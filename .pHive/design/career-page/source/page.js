// One opened page with its margin: what is claimed on the left, where it is written on the right. One name on the page: Page.
// It needs marks.js (career-marks) and graph.js. The first half makes text from the graph; the second half, from "In the browser", ties it together.
globalThis.Page = (() => {
  const M = globalThis.Marks, { G, SRC, PROJECTS, CLIENTS, CERTS, FREE, words, project } = globalThis.Graph, esc = globalThis.Graph.escape;
  const THREE = 3, FIVE = 5, TWELVE = 12, MANY = 20, JUMP = 25; // numbers on a line; projects and sources at first; other lines at first; lines from which the head has links to its parts
  const plural = (n, a, b = `${a}s`) => `${n} ${n === 1 ? a : b}`, up = (s) => s.charAt(0).toUpperCase() + s.slice(1), slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const dates = (p) => M.dates(M.filled(p)).join(", ");

  // ---- 1. What is on a page. A line: { name, to, when, soft, piece, src, no, about, subs }. A block: { id, title, count, lines, first }.
  const usesOf = (f) => G.uses.filter(f), inJob = (u, job) => u.job === job;
  const newest = (a, b) => (b.from ? M.start(b.from) : -1) - (a.from ? M.start(a.from) : -1);
  const lineOf = (name, x, more = {}) => ({ name, piece: { state: x.state, from: x.from, differ: x.differ, sources: x.src?.length ?? 0 }, src: x.src ?? [], no: x.no ?? [], ...more });
  const says = (u) => ({ t: "tech", name: u.name, job: u.job, project: u.project }), ofProject = (ps, mark) => ({ t: "project", ps, mark }), ofRole = (r, mark) => ({ t: "role", name: r.name, job: r.job, from: r.from, to: r.to, mark }); // what a source has to say: see Graph.words
  const techLine = (u, about) => lineOf(u.name, u, { to: `tech:${u.name}`, about, w: says(u) });
  /** A project with what was underneath: what was used, and what came of it. */
  function projectLine(p, { at = false } = {}) {
    return lineOf(p.name, p, { to: `project:${p.name}`, bold: true, about: p.job, key: `project:${p.name}`, w: ofProject([p]), when: p.from ? (p.from === p.to ? `some time in ${p.from}` : dates(p)) : `some time at ${p.job}`, soft: at && p.from ? [`at ${esc(p.job)}`] : [], whom: p.forWhom && { name: p.forWhom, to: `client:${p.forWhom}@${p.job}` },
      subs: [{ k: "used", lines: usesOf((u) => u.project === p.name).map((u) => techLine(u, u.differ?.values ? p.name : p.job)) }, { k: "result", lines: p.results.map(([t, state, src]) => lineOf(t, { state, src }, { about: p.job, w: { t: "result", name: t, project: p.name } })) }].filter((s) => s.lines.length) });
  }
  /** What several projects say of one client: the owner's yes only if it is on all of them, and "one source" only if it is one. */
  const together = (ps) => { const src = [...new Set(ps.flatMap((p) => p.src))], st = ["waiting", "one", "auto", "yes"].find((s) => ps.some((p) => p.state === s)); return { state: st === "one" && src.length > 1 ? "waiting" : st, src }; };
  const jobLine = (name, x, w) => lineOf(name === FREE ? "Freelance work" : name, x, { to: `job:${name}`, bold: true, about: name, w });
  const freeWork = (n, mark) => { const [from, to] = CLIENTS[n]; return { t: "client", name: n, from, to, mark }; };
  const flat = (blocks) => blocks.flatMap((b) => b.lines.flatMap(function deep(l) { return [l, ...(l.subs ?? []).flatMap((s) => s.lines.flatMap(deep))]; }));

  const MAKE = {
    job(name) {
      const j = G.jobs.get(name), all = PROJECTS.filter((p) => p.job === name).sort(newest), loose = usesOf((u) => inJob(u, name) && !u.project), whom = new Map();
      for (const p of all) if (p.forWhom) whom.set(p.forWhom, [...(whom.get(p.forWhom) ?? []), p]);
      const clients = j.free ? Object.entries(CLIENTS).map(([n, [from, to, state, src]]) => lineOf(n, { state, src }, { to: `client:${n}@${name}`, bold: true, when: dates({ from, to }), about: name, w: freeWork(n) })) : [...whom].map(([n, ps]) => lineOf(n, together(ps), { to: `client:${n}@${name}`, soft: [`for ${ps.map((p) => esc(p.name)).join(" and ")}`], about: name, ps, w: ofProject(ps, n) }));
      const certs = Object.entries(CERTS).filter(([, c]) => c.job === name).map(([n, c]) => lineOf(n, c, { to: `cert:${n}`, when: c.at ? dates({ from: c.at, to: c.at }) : "date not on file", soft: [`from ${esc(c.who)}`], about: name, w: { t: "cert", name: n } }));
      const blocks = [
        { id: "roles", title: "Roles", lines: j.roles.map((r) => lineOf(r.name, r, { to: `role:${r.name}@${name}`, bold: true, when: dates(r), about: name, w: ofRole(r) })) },
        { id: "projects", title: "Projects", first: FIVE, lines: all.map((p) => projectLine(p)), none: j.free ? "" : loose.length ? "No source names a project here." : "No source names a project here, or what you worked with. That does not mean there was none." },
        { id: "loose", title: all.length ? "Used there, project not named" : "Used there", first: TWELVE, flow: true, lines: loose.map((u) => techLine(u, name)) },
        { id: "clients", title: "For whom", lines: clients }, { id: "certs", title: "Certificates", lines: certs },
      ];
      if (j.free) blocks.splice(1, 0, blocks.splice(3, 1)[0]); // freelance work is told by its clients
      return { blocks, held: j.held, tell: !all.length && !j.free && !loose.length, head: (lines) => ({ kind: "job", name, from: j.from, to: j.to, roles: j.roles.length, projects: all.length, clients: clients.length, lines: lines.map((l) => l.piece), held: 0 }) };
    },
    role(at) {
      const [name, job] = at.split("@"), r = G.jobs.get(job).roles.find((q) => q.name === name), others = G.jobs.get(job).roles.filter((q) => q !== r);
      return { blocks: [{ id: "it", title: "What it says", lines: [lineOf(name, r, { bold: true, when: dates(r), about: job, w: ofRole(r) })] }, { id: "job", title: "The job", lines: [jobLine(job, r, ofRole(r, job))] }, { id: "others", title: "Your other roles there", lines: others.map((q) => lineOf(q.name, q, { to: `role:${q.name}@${job}`, when: dates(q), about: job, w: ofRole(q) })) }], head: () => ({ kind: "role", name, who: job === FREE ? "" : job, from: r.from, to: r.to, state: r.state, sources: r.src.length }) };
    },
    project(name) {
      const p = project(name), l = projectLine(p), used = l.subs.find((s) => s.k === "used")?.lines ?? [], res = l.subs.find((s) => s.k === "result")?.lines ?? [];
      return { blocks: [
        { id: "it", title: "Where it belongs", lines: [lineOf(p.job, p, { to: `job:${p.job}`, bold: true, when: p.from ? l.when : "some time in this job, dates not on file", w: ofProject([p], p.job), about: p.job })] },
        { id: "whom", title: "For whom", lines: p.forWhom ? [lineOf(p.forWhom, p, { to: `client:${p.forWhom}@${p.job}`, bold: true, about: p.job, w: ofProject([p], p.forWhom) })] : [] },
        { id: "used", title: "What you used", first: TWELVE, lines: used, none: "No source says what you used here." }, { id: "came", title: "What came of it", lines: res },
      ], head: () => ({ kind: "project", name, job: p.job, forWhom: p.forWhom, from: p.from, to: p.to, state: p.state, sources: p.src.length }) };
    },
    client(at) {
      const [name, job] = at.split("@"), own = CLIENTS[name], ps = PROJECTS.filter((p) => p.forWhom === name).sort(newest), here = job === FREE ? null : ps.filter((p) => p.job === job), dated = here?.filter((p) => p.from) ?? [];
      const x = here ? { from: dated.map((p) => p.from).sort()[0], to: dated.map((p) => p.to).sort().at(-1), ...together(here) } : { from: own[0], to: own[1], state: own[2], src: own[3] };
      const where = [here && lineOf(job, x, { to: `job:${job}`, bold: true, when: x.from ? dates(x) : "dates not on file", about: job, w: ofProject(here, job) }), own && lineOf("Freelance work", { state: own[2], src: own[3] }, { to: `job:${FREE}`, bold: true, when: dates({ from: own[0], to: own[1] }), about: FREE, w: freeWork(name, "Freelance") })].filter(Boolean), did = ps.map((p) => ({ ...projectLine(p, { at: true }), whom: null })), undated = here && dated.length ? here.length - dated.length : 0;
      return { own: !x.src.length, many: here?.length > 1 ? here.map((p) => did[ps.indexOf(p)].piece) : null, undated, blocks: [{ id: "where", title: "Where", lines: where }, { id: "did", title: "What you did for them", first: FIVE, lines: did, none: x.src.length ? "No source names a project for them." : "" }], head: () => ({ kind: "client", name, job: job === FREE ? "" : job, from: x.from, to: x.to, state: x.state, sources: x.src.length }) };
    },
    /** A technology turns it around: a block for each work, oldest first. A bar opens the same page, with the words of that bar in its head. */
    tech(at) {
      const [name, id] = at.split("@"), s = G.skills.get(name), uses = usesOf((u) => u.name === name), one = id && uses.find((u) => u.id === id), jobs = [...new Set(uses.map((u) => u.job))], first = (j) => Math.min(...uses.filter((u) => u.job === j && u.from).map((u) => M.start(u.from)));
      const works = jobs.sort((a, b) => first(a) - first(b)).map((j) => ({ name: j, lines: uses.filter((u) => u.job === j).map((u) => { const p = u.project && project(u.project);
        return p ? { ...projectLine(p), ...lineOf(p.name, u, { to: `project:${p.name}`, bold: true, when: dates(u), about: u.differ?.values ? p.name : j, say: name, w: says(u) }), whom: p.forWhom && { name: p.forWhom, to: `client:${p.forWhom}@${p.job}` }, here: u.id === id, subs: projectLine(p).subs.filter((q) => q.k === "result") } : lineOf(`From your time there`, u, { when: M.dates({ ...M.filled(u), differ: undefined }, true).join(", "), say: name, about: j, w: says(u), here: u.id === id }); }) }));
      const certs = Object.entries(CERTS).filter(([, c]) => c.shows === name).map(([n, c]) => lineOf(n, c, { to: `cert:${n}`, bold: true, when: `earned ${dates({ from: c.at, to: c.at })}`, soft: [`from ${esc(c.who)}`], about: n, w: { t: "cert", name: n } }));
      return { untied: !uses.length, talks: s.talks ? { n: s.talks, at: s.at } : null, own: one && !one.src.length, blocks: [{ id: "works", title: "Where you used it", count: uses.length ? `in ${plural(jobs.length, "job")}` : "", works, lines: works.flatMap((w) => w.lines) }, { id: "certs", title: "Certificates", lines: certs }], head: () => ({ ...(one ? { ...one, job: one.freelance ? "" : one.job } : { ...s, talks: 0 }), name }), conflict: one?.differ && one };
    },
    cert(name) {
      const c = CERTS[name];
      return { untied: !c.job && !c.shows, paper: c.paper, blocks: [{ id: "says", title: "What it says", lines: [...c.says.map(([k, v, src, mark]) => lineOf(k, { state: src.length ? c.state : null, src }, { value: v, about: name, w: { t: "cert", name, mark } })), lineOf("Given by", c, { value: c.who, about: name, w: { t: "cert", name, mark: c.who } })] }, { id: "shows", title: "What it shows that you know", lines: c.shows ? [lineOf(c.shows, c, { to: `tech:${c.shows}`, bold: true, about: name, w: { t: "cert", name, mark: c.shows } })] : [] }, { id: "job", title: "Where it belongs", lines: c.job ? [jobLine(c.job, c, { t: "cert", name, mark: c.job })] : [] }],
        head: () => ({ kind: "certificate", name, who: c.who, at: c.at, past: c.past, state: c.state, sources: c.src.length }) };
    },
    /** Kept out until the owner decides: no name, no words, no source. */
    held() { return { heldPiece: true, blocks: [], head: () => ({ kind: "project", name: "", state: "held" }) }; },
  };

  /** The whole page: blocks, and its own numbers, given out in the order in which the page is read. */
  function make(key, more = {}) {
    const i = key.indexOf(":"), m = { key, held: 0, ...MAKE[key.slice(0, i)](key.slice(i + 1)), ...more }, lines = flat(m.blocks), numbers = new Map(), rests = new Map();
    lines.forEach((l, n) => { l.id = `l${n}`; });
    const give = (k) => numbers.has(k) || numbers.set(k, numbers.size + 1);
    if (m.conflict) for (const k of sidesOf(m.conflict).flatMap((s) => s.src)) give(k);
    for (const l of lines) for (const k of [...l.src, ...l.no]) { give(k); rests.set(k, [...(rests.get(k) ?? []), l]); }
    return { ...m, lines, numbers, rests, piece: m.head(lines) };
  }

  /** Both sides of a dispute, with who says it. */
  function sidesOf(p) {
    if (p.differ.what === "use") return [{ says: "You used it there", src: p.src }, { says: "You did not use it there", src: p.no, no: true }];
    const v = (d) => M.dates({ from: d, to: d })[0].replace("some time in ", ""), verb = (p.kind === "technology" ? { from: `You used ${p.name} there from`, to: `You used ${p.name} there until` } : { from: "It began in", to: "It ended in", at: "It was in", name: "" })[p.differ.what];
    return p.differ.values.map((q) => ({ says: q.value === "going" ? "It is still going" : `${verb} ${/^\d/.test(q.value) ? v(q.value) : q.value}`.trim(), src: q.src }));
  }

  // ---- 2. Its text
  const name1 = (k) => SRC[k][0];
  /** One number. Its name says which paper it is, and whether that one says no. */
  const number = (m, l, k) => `<button type="button" class="pg-n${l.no.includes(k) ? " no" : ""}" data-n="${k}" aria-expanded="false"><span class="vh">Source </span><b>${m.numbers.get(k)}</b><span class="vh">, ${esc(name1(k))}, ${esc(words(k, l.w).place)}${l.no.includes(k) ? ", says no" : ""}</span>${l.no.includes(k) ? '<svg class="pg-x" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg>' : ""}</button>`;
  function numbersHtml(m, l) {
    const all = [...l.src, ...l.no].sort((a, b) => m.numbers.get(a) - m.numbers.get(b)); let first = all.slice(0, THREE); const no = all.find((k) => l.no.includes(k) && !first.includes(k)); if (no) first = [...first.slice(0, THREE - 1), no]; // a source that says no is never behind "+4"
    const rest = all.filter((k) => !first.includes(k));
    return `<span class="pg-ns">${first.map((k) => number(m, l, k)).join("")}${rest.length ? `<button type="button" class="pg-n more" data-more>+${rest.length}<span class="vh"> more ${rest.length === 1 ? "source" : "sources"}</span></button><span class="pg-rest" hidden>${rest.map((k) => number(m, l, k)).join("")}</span>` : ""}</span>`;
  }
  const link = (to, text, cls = "") => `<a class="pg-a ${cls}" href="#/page/${encodeURIComponent(to)}" data-to="${esc(to)}">${esc(text)}</a>`;
  /** The mark of a line. The settled one has only the word "Yes"; a dispute says it in words; the others are the shape alone, for the head has its words. */
  function markOf(l) {
    const s = M.stateOf(l.piece); if (!s || s === "one") return ""; if (s === "yes") return M.mark("yes");
    return M.mark(s, { alone: !["conflict", "disagree"].includes(s) });
  }
  function lineHtml(m, l, o) {
    const st = M.stateOf(l.piece), own = !l.src.length && !l.no.length && st === "yes", name = l.value !== undefined ? `<span class="pg-k">${esc(l.name)}</span> <span>${esc(l.value)}</span>` : l.to ? link(l.to, l.name, l.bold ? "big" : "") : `<span class="${l.bold ? "pg-b" : ""}">${esc(l.name)}</span>`;
    const soft = [l.when && `<span class="${l.when.length < 26 ? "pg-nb" : ""}">${esc(l.when)}</span>`, ...(l.soft ?? [])].filter(Boolean).join(", ") + (l.whom ? `${l.when ? '<span class="pg-cm">, </span>' : ""}<span class="pg-whom">for ${link(l.whom.to, l.whom.name)}</span>` : ""), words = [soft && `<span class="pg-when">${soft}</span>`, ["one", "waiting"].includes(st) && l.src.length === 1 ? '<span class="pg-when pg-nb">One source so far</span>' : own && m.numbers.size ? '<span class="pg-when">Only your own word</span>' : ""].filter(Boolean).join('<span class="vh">, </span><span class="pg-when pg-dot" aria-hidden="true">\u00a0·</span> ');
    const asks = o.ticks && !["yes", "conflict", "disagree", null].includes(st), t = `${m.uid}-${l.id}`;
    return `<li class="pg-row${l.here ? " here" : ""}"${l.here ? ' aria-current="true"' : ""} data-l="${l.id}"><div class="pg-line mo-claim"${l.src.length || l.no.length ? " data-src" : ""}>${o.ticks ? `<span class="pg-tick">${asks ? `<label><input type="checkbox" checked aria-labelledby="${t}"></label>` : ""}</span>` : ""}<span class="pg-t"><span id="${t}">${name}${words ? `<span class="vh">, </span> ${words}` : ""}</span></span><span class="pg-e"><span class="pg-m">${markOf(l)}</span>${l.src.length || l.no.length ? numbersHtml(m, l) : '<span class="pg-ns"></span>'}</span></div>${(l.subs ?? []).map((s) => `<div class="pg-sub ${s.k}"><span class="pg-k" id="${t}-${s.k}">${s.k}</span><ul class="${s.k === "used" ? "pg-flow" : ""}" aria-labelledby="${t}-${s.k}">${s.lines.map((q) => lineHtml(m, q, o)).join("")}</ul></div>`).join("")}</li>`;
  }
  const arrow = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>', cls = (b) => (b.flow ? "pg-ul pg-flow" : "pg-ul");
  /** The first ones, then all of them behind one button. Those stay closed in the page, so a search in the window finds them. */
  const tc = (o) => (o.ticks ? ' <span class="pg-tc"></span>' : "");
  /** More than twenty projects stand in years, the newest open. Each year is a part that can be read, and on the job card saved, by itself. */
  const yearsHtml = (m, b, o) => { const by = new Map(), at = (l) => l.piece.from?.slice(0, 4) ?? "Without dates"; for (const l of b.lines) by.set(at(l), [...(by.get(at(l)) ?? []), l]);
    return `${[...by].map(([y, lines], i) => { const id = `${b.id}-${slug(y)}`; return `<div class="pg-year"><h${o.level + 2}><button type="button" class="lk pg-all" data-list="${id}" data-of="${b.id}" aria-expanded="${!i}">${arrow}${y}<span class="vh">, </span> <span class="pg-c">${plural(lines.length, "project")}</span>${tc(o)}</button></h${o.level + 2}><ul class="pg-ul" id="${m.uid}-${id}-rest" aria-label="${y}"${i ? " hidden" : ""}>${lines.map((l) => lineHtml(m, l, o)).join("")}</ul></div>`; }).join("")}<button type="button" class="lk pg-all" data-every="${b.id}" aria-expanded="false">${arrow}All ${b.lines.length}<span class="vh"> under ${esc(b.title)}</span></button>`; };
  const listHtml = (m, b, lines, o) => { if (b.id === "projects" && lines.length > MANY) return yearsHtml(m, b, o); const n = b.first && lines.length > b.first ? b.first : lines.length, rest = lines.slice(n);
    return `<ul class="${cls(b)}" aria-labelledby="${m.uid}-${b.id}">${lines.slice(0, n).map((l) => lineHtml(m, l, o)).join("")}</ul>${rest.length ? `<button type="button" class="lk pg-all" data-list="${b.id}" aria-expanded="false">${arrow}All ${lines.length}<span class="vh"> under ${esc(b.title)}</span>${tc(o)}</button><ul class="${cls(b)}" id="${m.uid}-${b.id}-rest" aria-label="${esc(b.title)}, the other ${rest.length}" hidden>${rest.map((l) => lineHtml(m, l, o)).join("")}</ul>` : ""}`; };
  function blockHtml(m, b, o) {
    if (!b.lines.length) return b.none ? `<div class="pg-block"><p class="pg-none">${b.none}</p></div>` : "";
    const h = `h${o.level + 1}`, w = `h${o.level + 2}`, count = b.count ?? (b.lines.length > 1 && b.id !== "says" ? String(b.lines.length) : "");
    const body = b.works ? b.works.map((k, i) => `<div class="pg-work"><${w} id="${m.uid}-w${i}">${link(`job:${k.name}`, k.name === FREE ? "Freelance work" : k.name, "big")}</${w}><ul class="pg-ul" aria-labelledby="${m.uid}-w${i}">${k.lines.map((l) => lineHtml(m, l, o)).join("")}</ul></div>`).join("") : listHtml(m, b, b.lines, o);
    return `<div class="pg-block" id="${m.uid}-b-${b.id}"><${h} class="pg-h" id="${m.uid}-${b.id}" tabindex="-1">${b.title}${count ? `<span class="vh">, </span> <span class="pg-c">${count}</span>` : ""}</${h}>${body}</div>`;
  }
  const titleOf = (m, l) => (l.say && !l.to ? `${l.say}, ${l.about === FREE ? "freelance work" : l.about}` : l.value ? `${l.name}, ${l.value}` : l.w?.t === "tech" && l.w.project && m.key !== `project:${l.w.project}` && l.w.project !== l.name ? `${l.name}, ${l.w.project}` : l.name);
  /**
   * What unfolds: the exact words, the way to the paper, and the way back to the line.
   *   under   it stands under the line itself, so it says which source it is, and not for which line
   *   list    it was opened at the source: all the lines that rest on it, each with its own words
   */
  function wordsHtml(m, k, l, { back = true, under = false, list = false } = {}) {
    const w = words(k, l.w), of = list ? m.rests.get(k) : [], item = (q) => `<li><button type="button" class="lk" data-show="${q.id}"${q === l ? ' aria-current="true"' : ""}>${esc(titleOf(m, q))}</button></li>`, rest = of.length > FIVE + 1 ? of.slice(FIVE) : [], open = rest.includes(l);
    return `<div class="pg-words" data-words="${k}"><div class="mo-appear"><blockquote>“${w.html}”</blockquote>${l.no.includes(k) ? '<p class="pg-when">It says no to this line.</p>' : ""}<p class="pg-from">${under ? `<b class="pg-no">${m.numbers.get(k)}</b> ${esc(name1(k))}, ${esc(w.place)}` : `${esc(up(w.place))}, for: ${esc(titleOf(m, l))}`}</p></div><p class="pg-act"><button type="button" class="lk src" data-paper="${k}" data-l="${l.id}">Open the paper<span class="vh">, ${esc(name1(k))}, ${esc(w.place)}</span></button>${back ? `<button type="button" class="lk" data-back-to="${l.id}">To the line<span class="vh">: ${esc(titleOf(m, l))}</span></button>` : ""}</p>${of.length > 1 ? `<div class="pg-also"><p class="pg-when" id="${m.uid}-also">What it says here</p><ul aria-labelledby="${m.uid}-also">${of.slice(0, of.length - rest.length).map(item).join("")}</ul>${rest.length ? `<button type="button" class="lk pg-all" data-list="also" aria-expanded="${open}">${arrow}All ${of.length}<span class="vh"> lines</span></button><ul id="${m.uid}-also-rest" aria-labelledby="${m.uid}-also"${open ? "" : " hidden"}>${rest.map(item).join("")}</ul>` : ""}</div>` : ""}</div>`;
  }
  function sourcesHtml(m, o) {
    const keys = [...m.numbers.keys()], n = keys.length > FIVE + 1 ? FIVE : keys.length, h = `h${o.level + 1}`, not = (k) => m.lines.filter((l) => l.no.includes(k)), denies = (k) => not(k).length > 0;
    const one = (k) => { const r = (m.rests.get(k) ?? []).filter((l) => !l.no.includes(k)); return `<li class="pg-src mo-noted" data-s="${k}"><div class="pg-sh"><button type="button" class="pg-sb" aria-expanded="false"${denies(k) ? ` aria-describedby="${m.uid}-no-${k}"` : ""}><b class="pg-no">${m.numbers.get(k)}</b><span><span class="pg-sn">${esc(name1(k))}</span><small><span class="vh">, </span>${SRC[k][1]}${r.length ? ` · ${plural(r.length, "line")} here` : ""}</small></span></button>${denies(k) ? `<span class="pg-deny" id="${m.uid}-no-${k}">${M.mark("saysno")} <span class="pg-when">to ${not(k).length === 1 ? esc(titleOf(m, not(k)[0])) : `${not(k).length} lines`}</span></span>` : ""}</div></li>`; };
    const rest = keys.slice(n);
    return `<${h} class="pg-h" id="${m.uid}-src" tabindex="-1">Where it is written${keys.length > 1 ? `<span class="vh">, </span> <span class="pg-c">${keys.length}</span>` : ""}</${h}><ol class="pg-ol" aria-labelledby="${m.uid}-src">${keys.slice(0, n).map(one).join("")}</ol>${rest.length ? `<button type="button" class="lk pg-all" data-list="src" aria-expanded="false">${arrow}All ${keys.length}<span class="vh"> sources</span></button><ol class="pg-ol" id="${m.uid}-src-rest" start="${n + 1}" aria-label="The other ${rest.length} sources" hidden>${rest.map(one).join("")}</ol>` : ""}${heldHtml(m, o)}${m.paper === false ? `<p class="pg-held">The certificate itself is not on file.${o.copy ? "" : ` <button type="button" class="lk">Add the paper</button>`}</p>` : ""}`;
  }
  const heldHtml = (m, o) => (m.held ? `<p class="pg-held">${M.mark("held", { alone: true, quiet: true })} ${plural(m.held, "held source")}, not shown. <a class="lk" href="#/held">Look under Held</a></p>` : "");
  /** Straight under the head: both values, who says each, and their words. The question itself and its answers are brief F. */
  function conflictHtml(m, o) {
    const p = m.conflict, l = m.lines.find((q) => q.here) ?? m.lines[0], h = `h${o.level + 1}`;
    return `<div class="pg-conflict" role="group" aria-labelledby="${m.uid}-conf"><${h} class="pg-h" id="${m.uid}-conf">${p.differ.what === "use" ? "Did you use it there?" : "Which one is right?"}</${h}><div class="pg-sides">${sidesOf(p).map((s) => `<div class="pg-side"><p class="pg-v">${esc(s.says)}</p><p class="pg-when">${plural(s.src.length, "source")} ${s.src.length === 1 ? "says" : "say"} so</p>${s.src.map((k) => { const w = words(k, l.w); return `<div class="pg-cq"><b class="pg-no" aria-hidden="true">${m.numbers.get(k)}</b><div><blockquote>“${w.html}”</blockquote><button type="button" class="lk src" data-paper="${k}" data-l="${l.id}"><span class="vh">Open the paper, </span>${esc(name1(k))}, ${esc(w.place)}</button></div></div>`; }).join("")}</div>`).join("")}</div><p class="pg-stand">${o.copy ? "This twin is a copy of what GigRadar holds, so you cannot answer here." : "Here stand the answers: that one, this one, something else, I don’t know, later. They are brief F."}</p></div>`;
  }
  const waits = (m) => m.lines.filter((l) => ["waiting", "conflict", "disagree"].includes(M.stateOf(l.piece))).length, taken = (m) => m.lines.filter((l) => l.piece.state === "auto").length;
  /** Under the head: where the owner answers, and where they undo. One link each, never a number that looks like a task. */
  function doHtml(m, o) {
    if (o.card || m.heldPiece) return ""; if (o.copy) return m.conflict ? "" : '<p class="pg-do pg-when">This twin is a copy of what GigRadar holds, so you can open everything here and change nothing.</p>';
    const a = [waits(m) && !m.conflict && '<a class="lk" href="#/waiting/job">Answer on the card</a>', taken(m) && '<a class="lk" href="#/waiting/automatic">Undo what was taken in</a>'].filter(Boolean);
    return a.length ? `<p class="pg-do">${a.join("")}</p>` : "";
  }
  const jumpHtml = (m, o) => { const shown = m.blocks.filter((b) => b.lines.length); return m.lines.length < JUMP ? "" : `<nav class="pg-jump" aria-label="Parts of this page"><span class="pg-when" aria-hidden="true">On this page</span>${shown.map((b) => `<a class="lk${b.id === "projects" ? "" : " less"}" href="#${m.uid}-${b.id}" data-jump="${m.uid}-${b.id}">${b.title}</a>`).join("")}<a class="lk" href="#${m.uid}-src" data-jump="${m.uid}-src">Where it is written</a>${o.ticks ? `<a class="lk" href="#${m.uid}-yes" data-jump="${m.uid}-yes">Your yes</a>` : ""}</nav>`; };

  /** Name, when, how sure: the words of brief A. A client with more than one project is counted like a job: two sources that speak of different projects do not agree. */
  function headHtml(m, o) {
    let i = 0; const own = { when: m.undated ? (t) => `${t}, and ${plural(m.undated, "project")} without dates` : null, sure: m.many ? () => M.partsHtml(M.counts(m.many, { on: "page", yes: true })) : null };
    return M.headHtml(m.piece, { id: `${m.uid}-h`, level: o.level }).replace(/(<p[^>]*?)>([\s\S]*?)<\/p>/g, (all, a, t) => { const k = ["when", "sure"][i++]; return `${a} id="${m.uid}-${k}">${own[k] ? own[k](t) : t}</p>`; }).replace(/<h(\d)/, `<h$1 aria-describedby="${m.uid}-when ${m.uid}-sure"`);
  }
  function html(m, o) {
    const said = o.back ? `<button type="button" class="lk pg-back" data-up><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>Back to ${esc(o.back)}</button>` : "", head = `<div class="pg-top"><div class="hd"><div class="pg-hl">${said}${headHtml(m, o)}</div>${o.close === false ? "" : '<button type="button" class="btn" data-close>Close</button>'}</div></div>`;
    if (o.error) return `${head}<div class="pg-bad" role="alert"><p>Sosia could not read this just now. Nothing was changed.</p><button type="button" class="btn" data-again>Try again</button></div>`;
    if (o.loading) return `${head}<p class="pg-wait" role="status"></p>`;
    if (m.heldPiece) return `${head}<div class="pg-one"><p>You or Sosia held it, so its name, its dates and its words stay out of sight here. Nothing from it is used.</p><p class="pg-do"><a class="lk" href="#/held">Look under Held</a></p></div>`;
    const talks = m.talks ? `<div class="pg-block"><button type="button" class="lk pg-all" data-list="talks" aria-expanded="false">${arrow}Also came up in ${plural(m.talks.n, "talk")}</button><div id="${m.uid}-talks-rest" hidden><p class="pg-when">Talking about it is not using it, so these give no years. You find them on the timeline, under what came up.</p></div></div>` : "";
    const tie = m.untied ? `<div class="pg-block">${o.copy ? "" : '<p class="pg-none"><button type="button" class="lk">Say where you used it</button></p>'}</div>` : "", tell = m.tell && !o.copy ? '<p class="pg-do"><a class="lk" href="#/talk">Tell your twin about it</a></p>' : "";
    const claims = `${tie}${m.blocks.map((b) => blockHtml(m, b, o)).join("")}${tell}${talks}`;
    const body = m.numbers.size ? `<div class="pg-cols"><div class="pg-claims">${claims}</div><div class="pg-edge" aria-hidden="true"></div><div class="pg-margin">${sourcesHtml(m, o)}</div></div>` : `<div class="pg-one">${claims}<p class="pg-none">${M.stateOf(m.piece) === "yes" || m.own ? "No paper on file for this." : "No paper on file names it."}${o.copy ? "" : ' <button type="button" class="lk">Add a paper</button>'}</p>${heldHtml(m, o)}</div>`;
    return `${head}${m.conflict ? conflictHtml(m, o) : ""}${doHtml(m, o)}${jumpHtml(m, o)}${body}`;
  }

  // ---- 3. In the browser
  let made = 0; const two = (view) => { const c = view.querySelector(".pg-cols"); return !!c && getComputedStyle(c).display === "grid"; };
  const quietFade = (view) => { view.querySelectorAll(".mo-appear").forEach((e) => e.classList.remove("mo-appear")); };
  /**
   * One page that stays the same element while names are followed. Gives { el, key, open(key), up(), size(), stop() }.
   *   level     the heading level of its title
   *   card      the job card of brief F: a tick before each line without a yes, except where sources disagree. Only on its own page, not on one that is followed from it
   *   ticked    called with { on, all, hid } after every change of a tick
   *   close     false: no Close button
   *   copy      a twin that is a copy of GigRadar: opens, changes nothing
   *   error, loading   for the first page only
   *   top()     where the fixed years end, in the window
   */
  function open(key, o = {}) {
    o = { level: 4, top: () => 0, ...o }; const el = document.createElement("section"); el.className = "opened pg"; el.id = o.id ?? "opened"; const past = []; let view, m, lit = null, last = 0, wide = null, ties = [], fading = [], cause = 0;
    say(""); // the place for messages is there before the first message, or a screen reader misses it

    function show(k, { fade = false, back = null, more = {} } = {}) {
      const ticks = !!o.card && !past.length; m = make(k, o.make?.[k]); m.uid = `pg${++made}`; view = document.createElement("div"); view.className = `pg-view${ticks ? " ticks" : ""}`; view.model = m; view.innerHTML = html(m, { ...o, ...more, ticks, back }); if (fade) fadeIn(view, fade === "body"); el.replaceChildren(view); named(); lit = null; wide = two(view); return view;
    }
    /** The words fade, never what can have the focus: a ring that fades in is a ring that is missing. */
    const fadeIn = (v, body) => { const h = v.querySelector(".ex-head > :first-child"); if (!body) h.innerHTML = `<span class="mo-appear">${h.innerHTML}</span>`; v.querySelectorAll(`${body ? "" : ".ex-head p, "}.pg-conflict, .pg-claims > *, .pg-ol, .pg-one > p, .pg-bad p`).forEach((e) => e.classList.add("mo-appear")); };
    const title = () => view.querySelector(".ex-head > :first-child"), named = () => { el.setAttribute("aria-labelledby", title().id); el.dataset.page = m.key; };
    const line = (id) => view.querySelector(`.pg-row[data-l="${id}"] > .pg-line`), entry = (k) => view.querySelector(`.pg-src[data-s="${k}"]`), seen = (e) => !!e && !e.closest("[hidden]");
    const settle = (b, f) => { const y = b.getBoundingClientRect().top; f(); if (b.isConnected) scrollBy({ top: b.getBoundingClientRect().top - y, behavior: "instant" }); }; // what was pressed stays under the pointer

    // ---- the edge: which lines, numbers and sources belong together
    function light(target) {
      if (!target) return dark(); fading.forEach((t) => t.remove()); fading = []; const row = target.closest(".pg-row"), n = target.closest(".pg-n[data-n]"), src = target.closest(".pg-src"), w = target.closest(".pg-words"), of = w?.line && line(w.line.id); let lines = [], keys = [], from = null;
      if (of && seen(of)) { keys = [w.key]; lines = [of]; from = of; } // the open words are about one line, and only that one shines
      else if (src) { keys = [src.dataset.s]; lines = [...view.querySelectorAll(".pg-row")].filter((r) => seen(r) && has(r, src.dataset.s)).map((r) => r.firstElementChild); from = src.querySelector(".pg-sb"); }
      else if (row) { const l = m.lines.find((q) => q.id === row.dataset.l); keys = n ? [n.dataset.n] : [...l.src, ...l.no]; lines = [row.firstElementChild]; from = lines[0]; }
      if (!keys.length) return dark();
      const again = ties.length > 0 || performance.now() - last < 120, was = lit; lit = { target, lines, keys, from, only: !!n };
      if (was) for (const e of view.querySelectorAll(".is-linked")) if (!e.classList.contains("mo-tie")) e.classList.remove("is-linked");
      for (const l of lines) l.classList.add("is-linked");
      for (const k of keys) { const e = entry(k); if (e) e.classList.add("is-linked"); if (e && !seen(e)) view.querySelector('[data-list="src"]').classList.add("is-linked"); for (const l of lines) for (const b of l.querySelectorAll(`.pg-n[data-n="${k}"]`)) (seen(b) ? b : l.querySelector("[data-more]")).classList.add("is-linked"); }
      draw(!again);
    }
    const has = (r, k) => { const l = m.lines.find((q) => q.id === r.dataset.l); return l.src.includes(k) || l.no.includes(k); };
    /** At most two pieces of edge, from the place that is pointed at up and down to the farthest that belongs to it; and a leader when a claim does not reach the edge. */
    function draw(play) {
      ties.forEach((t) => t.remove()); ties = []; if (!lit || !two(view)) return; const edge = view.querySelector(".pg-edge"), e = edge.getBoundingClientRect(), low = (r) => r.bottom - 1.5 - e.top, mid = (x) => { const b = (x.querySelector(".pg-sb") ?? x).getBoundingClientRect(); return b.top + Math.min(b.height / 2, 22) - e.top; };
      const at = lit.from.matches(".pg-line") ? low(lit.from.getBoundingClientRect()) : mid(lit.from), src = lit.keys.map((k) => entry(k)).map((x) => mid(seen(x) ? x : view.querySelector('[data-list="src"]'))), ends = lit.from.matches(".pg-line") ? src : lit.lines.map((l) => low(l.getBoundingClientRect()));
      const add = (css, c) => { const t = document.createElement("i"); t.className = `mo-tie pg-tie ${c}`; t.style.cssText = css; edge.append(t); ties.push(t); return t; }, to = [Math.min(at, ...ends), Math.max(at, ...ends)];
      if (to[0] < at - 0.5) add(`top:${to[0] - 1.5}px;height:${at - to[0] + 3}px`, "is-up"); if (to[1] > at + 0.5) add(`top:${at - 1.5}px;height:${to[1] - at + 3}px`, ""); if (!ties.length) add(`top:${at - 1.5}px;height:3px`, "");
      for (const l of lit.lines) { const r = l.getBoundingClientRect(), gap = e.left - r.right; if (gap > 2) add(`top:${low(r) - 1}px;left:${-gap - 1}px;width:${gap}px;height:0`, "run"); }
      if (play) { void edge.offsetHeight; ties.forEach((t) => t.classList.add("is-linked")); } else { ties.forEach((t) => t.classList.add("is-moved", "is-linked")); requestAnimationFrame(() => ties.forEach((t) => t.classList.remove("is-moved"))); }
    }
    function dark() { if (!lit) return; last = performance.now(); lit = null; for (const e of view.querySelectorAll(".is-linked")) e.classList.remove("is-linked"); fading = ties; ties = []; const old = fading; setTimeout(() => old.forEach((t) => t.remove()), 200); }
    /** The page scrolls: the margin keeps its place under the years, and the edge goes with both. Set, never played. */
    function place() { cause = 0; if (!el.isConnected) return; const g = view.querySelector(".pg-margin.stays"); if (g) g.style.setProperty("--top", `${o.top() + 8}px`); if (lit) draw(false); }
    addEventListener("scroll", () => { cause ||= requestAnimationFrame(place); }, { passive: true });
    /** Everything that changes a height ends here: the margin may stand still only while it is wholly in view, and the edge is measured again. */
    function size() { const g = view.querySelector(".pg-margin"); if (g) { g.classList.remove("stays"); if (two(view)) { const top = o.top() + 8; g.style.setProperty("--top", `${top}px`); g.classList.toggle("stays", g.scrollHeight <= innerHeight - top - 8); } } draw(false); }

    // ---- a source's words
    const closeWords = () => { const w = view.querySelector(".pg-words"); if (!w) return null; const b = view.querySelector('.pg-n[aria-expanded="true"], .pg-sb[aria-expanded="true"]'); view.querySelectorAll('.pg-n[aria-expanded="true"], .pg-sb[aria-expanded="true"]').forEach((x) => { x.setAttribute("aria-expanded", "false"); x.removeAttribute("aria-controls"); }); const from = w.from; w.remove(); return from ?? b; };
    /**
     * Where they open: in the margin, as long as line and source are in sight together. That is when the margin stands still and the source is not closed under "All 11".
     * Else, and in one column, under the line itself. What was opened at the source stays there.
     */
    function openWords(k, l, b, { under = false } = {}) {
      const g = view.querySelector(".pg-margin"), e = entry(k), num = b.matches(".pg-n"), beside = !num || (!under && two(view) && seen(e) && g.classList.contains("stays"));
      const t = document.createElement("div"); t.innerHTML = wordsHtml(m, k, l, { back: beside, under: !beside, list: !num }); const w = t.firstChild; w.id = `${m.uid}-words`; w.from = b; w.line = l; w.key = k;
      if (beside) e.append(w); else b.closest(".pg-row").firstElementChild.after(w);
      size(); if (num && beside && !g.classList.contains("stays")) { w.remove(); return openWords(k, l, b, { under: true }); }
      for (const x of beside ? [b, e.querySelector(".pg-sb")] : [b]) { x.setAttribute("aria-expanded", "true"); x.setAttribute("aria-controls", w.id); } return w;
    }
    function press(b, k, l) {
      const was = b.getAttribute("aria-expanded") === "true"; let w = null; settle(b, () => { closeWords(); if (!was) w = openWords(k, l, b); else size(); });
      if (w && b.matches(".pg-n")) { if (w.closest(".pg-src")) { entry(k).querySelector(".pg-sb").focus({ preventScroll: true }); nearest(entry(k)); } else keep(w, b); light(b); } else if (w) keep(w, b);
      if (Paper.el) { if (w) Paper.open(k, l, w.querySelector("[data-paper]")); else Paper.shut(); } // the paper follows what was pressed
    }
    /** Into view, and no farther: between the years and what is fixed at the bottom. */
    const room = () => [o.top() + 12, innerHeight - (innerWidth <= 760 ? 74 : 12)];
    const nearest = (e) => { const r = e.getBoundingClientRect(), [top, low] = room(); if (r.top < top) scrollBy({ top: r.top - top, behavior: "instant" }); else if (r.bottom > low) scrollBy({ top: Math.min(r.bottom - low, r.top - top), behavior: "instant" }); };
    /** What was opened comes into view, but what was pressed does not leave it. */
    const keep = (w, b) => { const [top, low] = room(), d = Math.min(w.getBoundingClientRect().bottom - low, b.getBoundingClientRect().top - top); if (d > 0) scrollBy({ top: d, behavior: "instant" }); };
    function all(id, open) { const years = [...view.querySelectorAll(`[data-of="${id}"]`)]; if (years.length) { years.forEach((y) => all(y.dataset.list, open)); return; } const b = view.querySelector(`[data-list="${id}"]`), r = view.querySelector(`#${m.uid}-${id}-rest`), on = open ?? r.hidden; if (r.hidden === !on) return; if (!on && r.contains(view.querySelector(".pg-words"))) closeWords(); r.hidden = !on; r.classList.toggle("mo-appear", on); b.setAttribute("aria-expanded", String(on)); const every = b.dataset.of && view.querySelector(`[data-every="${b.dataset.of}"]`); if (every) every.setAttribute("aria-expanded", String([...view.querySelectorAll(`[data-of="${b.dataset.of}"]`)].every((y) => y.getAttribute("aria-expanded") === "true"))); size(); tally(); }

    // ---- ticks. One tick for each claim, only on the card itself, so the number at the end is always the whole of it
    const boxes = (e) => [...e.querySelectorAll(".pg-tick input")], root = () => past[0]?.view ?? view;
    function tally() {
      if (!o.card) return; const v = root(), t = boxes(v), on = t.filter((x) => x.checked);
      for (const c of v.querySelectorAll(".pg-tc")) { const r = c.closest("[data-list]"), b = boxes(v.querySelector(`#${v.model.uid}-${r.dataset.list}-rest`)), s = `${b.filter((x) => x.checked).length} of ${b.length} ticked${r.dataset.of ? "" : " in here"}`; if (c.textContent !== s) c.textContent = s; }
      o.ticked?.({ on: on.length, all: t.length, hid: on.filter((x) => x.closest("[hidden]")).length });
    }
    /** A project that is left out takes what stands under it along, and a client that is only known from it. Ticked again, they come back as they were. */
    function tick(x) {
      const row = x.closest(".pg-row"), under = [...row.querySelectorAll(":scope > .pg-sub")].flatMap(boxes), parent = row.parentElement.closest(".pg-row"), off = (y) => { if (y.checked) { y.checked = false; y.along = true; } }, on = (y) => { if (y.along) { y.checked = true; y.along = false; } }; x.along = false;
      const box = (l) => line(l.id)?.querySelector("input");
      if (under.length) { under.forEach(x.checked ? on : off); row.querySelector(":scope > .pg-left")?.remove(); if (!x.checked) row.firstElementChild.insertAdjacentHTML("afterend", '<p class="pg-left pg-when">Left out, with what stands under it.</p>'); say(x.checked ? "What stands under it is ticked again." : `Left out, with ${plural(under.length, "line")} under it.`); }
      const p = parent && parent.querySelector(":scope > .pg-line input"); if (p && x.checked && !p.checked) { p.checked = true; parent.querySelector(":scope > .pg-left")?.remove(); }
      for (const c of m.lines.filter((l) => l.ps)) { const y = box(c), its = c.ps.map((q) => m.lines.find((l) => l.key === `project:${q.name}`)).filter(Boolean); if (!its.length) continue; const stay = its.filter((l) => !box(l) || box(l).checked), t = line(c.id).querySelector(".pg-when"); if (y && y !== x) (stay.length ? on : off)(y); if (stay.length) t.textContent = `for ${stay.map((l) => l.name).join(" and ")}`; } // it names only the projects that stay
      tally();
    }
    el.addEventListener("change", (e) => { if (e.target.matches(".pg-tick input")) tick(e.target); });

    // ---- another name, and Back
    function go(k, a) { past.push({ view, m, a, y: el.getBoundingClientRect().top }); const from = short(m); if (lit) dark(); show(k, { fade: true, back: from }); arrive(); o.moved?.(m); }
    const short = (q) => (q.piece.state === "held" ? "the held piece" : q.piece.name);
    function arrive() { const h = title(); h.focus({ preventScroll: true }); nearest(view.querySelector(".pg-top")); size(); }
    function upOne() { const p = past.pop(); if (!p) return false; view = p.view; m = p.m; quietFade(view); lit = null; ties.forEach((t) => t.remove()); ties = []; view.querySelectorAll(".pg-tie").forEach((t) => t.remove()); view.querySelectorAll(".is-linked").forEach((e) => e.classList.remove("is-linked")); el.replaceChildren(view); named(); scrollBy({ top: el.getBoundingClientRect().top - p.y, behavior: "instant" }); (p.a?.isConnected ? p.a : title()).focus({ preventScroll: true }); refit(); nearest(p.a?.isConnected ? p.a : title()); tally(); say(short(m)); o.moved?.(m); return true; }
    function say(t) { let s = document.getElementById("pg-say"); if (!s) { s = document.createElement("p"); s.id = "pg-say"; s.className = "vh"; s.setAttribute("role", "status"); document.body.append(s); } if (t) s.textContent = t; }
    /** From two columns to one, or back: the open words move to their new place, and the focus with them. `had`: what had the focus before the chart was drawn again. Gives what has it now, if that is another. */
    function refit(had = document.activeElement) { const now = two(view); let to = null; if (now !== wide) { size(); const w = view.querySelector(".pg-words"); if (w) { const { key: k, line: l } = w, inside = w.contains(had) || w.from === had || (view.contains(had) && had.matches(".pg-sb")); closeWords(); const b = (l && line(l.id)?.querySelector(`.pg-n[data-n="${k}"]`)) || entry(k).querySelector(".pg-sb"); const now1 = openWords(k, l, b).closest(".pg-src"); quietFade(view); if (inside) { to = now1 ? entry(k).querySelector(".pg-sb") : b; to.focus({ preventScroll: true }); } } wide = now; } size(); return to; }

    el.addEventListener("click", (e) => {
      const a = e.target.closest("a[data-to]"); if (e.detail > 1 && e.target.closest("a[data-to], [data-more], .pg-rest")) return e.preventDefault(); // the second half of a double click would hit what has just appeared there
      if (a) { e.preventDefault(); return go(a.dataset.to, a); } const j = e.target.closest("[data-jump]"); if (j) { e.preventDefault(); const t = document.getElementById(j.dataset.jump); t.focus({ preventScroll: true }); return scrollBy({ top: t.getBoundingClientRect().top - o.top() - 16, behavior: "instant" }); }
      if (e.target.closest('a[href^="#/"]')) return e.preventDefault();
      const b = e.target.closest("button"); if (!b) return; const d = b.dataset, row = b.closest(".pg-row"), l = m.lines.find((q) => q.id === (d.l ?? row?.dataset.l));
      if ("up" in d) return void upOne();
      if ("more" in d) { const r = b.nextElementSibling; r.hidden = false; r.querySelectorAll("b").forEach((x) => x.classList.add("mo-appear")); b.remove(); r.querySelector("button").focus({ preventScroll: true }); return size(); }
      if (d.n) return press(b, d.n, l);
      if (b.matches(".pg-sb")) { const k = b.closest(".pg-src").dataset.s; return press(b, k, m.rests.get(k)?.[0] ?? m.lines[0]); }
      if (d.list) return settle(b, () => all(d.list)); if ("every" in d) return settle(b, () => all(d.every, b.getAttribute("aria-expanded") !== "true"));
      if (d.backTo) { const w = b.closest(".pg-words"), ln = line(d.backTo); const r = ln.closest("[hidden]"); if (r) all(r.id.replace(`${m.uid}-`, "").replace("-rest", ""), true); const t = ln.querySelector(`.pg-n[data-n="${w.dataset.words}"]`) ?? ln.querySelector("button"); const to = seen(t) ? t : ln.querySelector("[data-more]"); w.from = to; to.focus({ preventScroll: true }); return nearest(ln); }
      if (d.show) { const w = b.closest(".pg-words"), k = w.key, sb = entry(k).querySelector(".pg-sb"), more = b.closest("[hidden], ul")?.id?.endsWith("also-rest"); return settle(sb, () => { closeWords(); const n = openWords(k, m.lines.find((q) => q.id === d.show), sb); if (more) all("also", true); quietFade(n.querySelector(".pg-also")); n.querySelector(`[data-show="${d.show}"]`).focus({ preventScroll: true }); }); }
      if (d.paper) return Paper.open(d.paper, l, b);
      if ("again" in d) { if (b.getAttribute("aria-disabled")) return; b.setAttribute("aria-disabled", "true"); setTimeout(() => { if (b.isConnected) b.textContent = "Trying again"; }, 240); setTimeout(() => { if (!b.isConnected) return; if (o.stuck) { b.removeAttribute("aria-disabled"); b.textContent = "Try again"; const p = view.querySelector(".pg-bad p"), t = p.textContent; p.textContent = ""; p.textContent = t; return; } show(m.key, { fade: "body", more: { error: false } }); arrive(); }, 700); }
    });
    el.addEventListener("keydown", (e) => { if (e.key !== "Escape" || e.defaultPrevented) return; const w = view.querySelector(".pg-words"); if (w) { e.preventDefault(); const from = w.from; settle(from, closeWords); size(); (seen(from) ? from : title()).focus({ preventScroll: true }); nearest(seen(from) ? from : title()); } else if (past.length) { e.preventDefault(); upOne(); } });
    // The last one used decides. A pointer that lies still while the page moves under it lights nothing.
    let moved = 0; el.addEventListener("pointermove", (e) => { if (e.pointerType === "touch") return; moved = performance.now(); over(e.target); }); el.addEventListener("pointerleave", (e) => { if (e.pointerType !== "touch") over(null); });
    let on = null; const spot = (t) => t?.closest?.(".pg-n[data-n], .pg-words, .pg-src") ?? t?.closest?.(".pg-line")?.parentElement ?? null; function over(t) { const s = spot(t); if (s === on) return; on = s; light(s); }
    el.addEventListener("focusin", (e) => { if (!e.target.matches(":focus-visible")) return; const s = spot(e.target); on = s; light(s); }); el.addEventListener("focusout", (e) => { if (el.contains(e.relatedTarget) && spot(e.relatedTarget)) return; // the next one is lit in the same moment
      if (performance.now() - moved > 300) { on = null; dark(); } });

    show(key, { fade: o.fade, more: { error: o.error, loading: o.loading } }); if (o.loading) setTimeout(() => { const p = view.querySelector(".pg-wait"); if (p) p.innerHTML = '<span class="mo-appear">Reading where it is written</span>'; }, 240); if (o.loading && o.ready) setTimeout(() => { const had = title() === document.activeElement; show(m.key, { fade: "body", more: { loading: false } }); if (had) title().focus({ preventScroll: true }); size(); }, o.ready);
    tally();
    return { el, get key() { return m.key; }, get first() { return past[0]?.m.key ?? m.key; }, get deep() { return past.length; }, get model() { return m; }, title, go, up: upOne, quiet: () => quietFade(view), nearest, tally, size, refit, all, light, line, entry, number: (id, k) => line(id).querySelector(`.pg-n[data-n="${k}"]`), dark };
  }

  // ---- 4. The paper itself: today's source panel, from the right, at the exact line. It lies over the page and moves nothing.
  const Paper = { el: null, from: null,
    open(k, l, b) {
      const w = words(k, l.w), fresh = !Paper.el, a = Paper.el ?? document.createElement("div"), phone = innerWidth <= 760; Paper.from = b; Paper.el = a; a.className = `paper${fresh ? " mo-source" : ""}`; a.setAttribute("aria-labelledby", "paper-h"); a.setAttribute("role", phone ? "dialog" : "complementary"); if (phone) { a.setAttribute("aria-modal", "true"); document.querySelector(".app").inert = true; }
      a.innerHTML = `<div class="hd"><div><h2 id="paper-h" tabindex="-1">${esc(name1(k))}</h2><p class="pg-when">${SRC[k][1]}, ${esc(w.place)}</p></div><button type="button" class="btn" data-shut>Close</button></div><div class="paper-text" aria-hidden="true"><i></i><i></i><i style="width:62%"></i></div><p class="paper-w">${w.html.replace("<mark>", '<mark class="mo-exact">')}</p><div class="paper-text" aria-hidden="true"><i></i><i style="width:81%"></i><i></i><i style="width:44%"></i></div>`;
      if (fresh) document.body.append(a); a.querySelector("h2").focus({ preventScroll: true });
    },
    shut() { if (!Paper.el) return; Paper.el.remove(); Paper.el = null; document.querySelector(".app").inert = false; Paper.from?.isConnected && Paper.from.focus({ preventScroll: true }); } };
  if (globalThis.document) {
    document.addEventListener("click", (e) => { if (e.target.closest?.("[data-shut]")) Paper.shut(); });
    addEventListener("keydown", (e) => { if (e.key === "Escape" && Paper.el && !e.defaultPrevented) { e.preventDefault(); e.stopImmediatePropagation(); Paper.shut(); } }, true);
    addEventListener("keydown", (e) => { if (e.key === "Tab" && e.shiftKey && Paper.el && innerWidth > 760 && document.activeElement.matches("#paper-h, [data-shut]")) { e.preventDefault(); Paper.shut(); } }, true); // backwards out of the paper: to where it was opened
    document.addEventListener("focusin", (e) => { if (!Paper.el || innerWidth <= 760 || Paper.el.contains(e.target) || !e.target.matches(":focus-visible")) return; const p = Paper.el.getBoundingClientRect(), r = e.target.getBoundingClientRect(); if (r.right > p.left) { Paper.el.remove(); Paper.el = null; } });
  }
  return { make, open, html, Paper, slug, sidesOf, MAKE };
})();
