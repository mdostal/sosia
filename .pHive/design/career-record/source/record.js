// Interactive renderer for Brief G: Record (Jobs, Projects, Technologies, Certificates).
// Reuses Marks (Brief A) and Graph + Page (Brief E) with zero mutations to earlier briefs.
(() => {
  const M = globalThis.Marks;
  const G = globalThis.Graph;
  const P = globalThis.Page;
  const RD = globalThis.RecordData;
  const esc = G.escape;

  if (ask.has("text")) {
    document.documentElement.style.fontSize = `${ask.get("text")}%`;
  }

  // Prepare the shared career graph and extend with Brief G's certificates
  G.prepare(globalThis.Life, globalThis.FULL);
  RD.extendGraph();

  const ALL_TABS = [
    { id: "jobs", label: "Jobs" },
    { id: "projects", label: "Projects" },
    { id: "technologies", label: "Technologies" },
    { id: "certificates", label: "Certificates" },
    { id: "other", label: "Other" },
    { id: "facts", label: "All facts" },
    { id: "evidence", label: "Evidence" },
    { id: "recordings", label: "Recordings" },
    { id: "held", label: "Held" },
  ];

  const FILTERS = [
    { id: "notYet", label: "Only not yet" },
    { id: "auto", label: "Only taken in automatically" },
    { id: "oneSource", label: "One source so far" },
  ];

  const PAGE_SIZE = 50;
  const chevron = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  const errCross = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  // Initial state from query string
  const qState = ask.get("state") ?? "full";
  const initialTab = (() => {
    const t = ask.get("tab");
    if (t && ALL_TABS.some((x) => x.id === t)) return t;
    return "jobs";
  })();

  const state = {
    tab: initialTab,
    mode: qState, // full | 60 | few | empty | empty-filter | nothing-found | error
    copy: ask.get("copy") === "1" || qState === "copy",
    stuck: ask.get("stuck") === "1",
    filters: {
      notYet: ask.get("filter") === "not-yet" || ask.get("notYet") === "1",
      auto: ask.get("filter") === "auto" || ask.get("auto") === "1" || qState === "empty-filter",
      oneSource: ask.get("filter") === "one-source" || ask.get("oneSource") === "1",
    },
    search: ask.get("q") ?? (qState === "nothing-found" ? "glassblowing" : ""),
    searchScope: ask.get("scope") ?? "everything",
    openId: ask.get("open") ?? null,
    shownLimit: PAGE_SIZE,
    openGroups: new Set(["Guild of Small Forges"]),
    statusMsg: "",
  };

  let activePage = null;
  const root = document.getElementById("page");

  function announce(msg) {
    state.statusMsg = msg;
    const live = document.getElementById("rec-live");
    if (live) live.textContent = msg;
  }

  function rawRowsFor(tab) {
    if (state.mode === "empty") return [];
    if (tab === "jobs") {
      if (state.mode === "60") return RD.sixtyJobs();
      if (state.mode === "few") return RD.CORE_JOBS.slice(0, 2);
      if (state.mode === "empty-filter") return RD.CORE_JOBS.filter((j) => j.state === "yes");
      return RD.CORE_JOBS;
    }
    if (tab === "projects") {
      if (state.mode === "60") return RD.sixtyProjects();
      if (state.mode === "few") return RD.CORE_PROJECTS.slice(0, 2);
      if (state.mode === "empty-filter") return RD.CORE_PROJECTS.filter((p) => p.state === "yes");
      return RD.CORE_PROJECTS;
    }
    if (tab === "technologies") {
      const all = RD.coreTechnologies();
      if (state.mode === "few") return all.slice(0, 3);
      if (state.mode === "empty-filter") return all.filter((t) => t.state === "yes");
      return all;
    }
    if (tab === "certificates") {
      if (state.mode === "few") return RD.CERTIFICATES.slice(0, 2);
      if (state.mode === "empty-filter") return RD.CERTIFICATES.filter((c) => c.state === "yes");
      return RD.CERTIFICATES;
    }
    return [];
  }

  function matchesFilters(row) {
    if (state.filters.notYet && row.state === "yes") return false;
    if (state.filters.auto && row.state !== "auto") return false;
    if (state.filters.oneSource && row.sources !== 1) return false;
    return true;
  }

  function activeFilterLabels() {
    return FILTERS.filter((f) => state.filters[f.id]).map((f) => `“${f.label}”`);
  }

  function yourYesHtml(row) {
    if (row.state === "yes") return `<span class="rec-yes-cell">${M.mark("yes")}</span>`;
    if (row.state === "auto") {
      return `<span class="rec-yes-cell"><span class="mk-plain soft">Not yet</span> ${M.mark("auto")}</span>`;
    }
    if (row.state === "one") {
      return `<span class="rec-yes-cell"><span class="mk-plain soft">One source so far</span></span>`;
    }
    return `<span class="rec-yes-cell">${M.mark(row.state)}</span>`;
  }

  function runsOutHtml(c) {
    if (c.runsOutKind === "past") {
      return `<span class="rec-ranout"><span class="mark past"><i class="rec-dia" aria-hidden="true"></i>Ran out</span> <span>${esc(c.runsOut)}</span></span>`;
    }
    return esc(c.runsOut);
  }

  function proofCellHtml(c) {
    const base = c.ownWord ? "Your own word" : esc(c.proof);
    if (!c.paper) {
      return `${base}<span class="rec-no-paper-note">The certificate itself is not on file</span>`;
    }
    return base;
  }

  function versionCellHtml(c) {
    if (c.versionUnsure) {
      return `<span class="rec-version-unsure">${esc(c.version)}</span>`;
    }
    return esc(c.version);
  }

  function sourcesCellHtml(n) {
    if (n === 0) return `<span class="soft">Your own word</span>`;
    return `${n}<span class="vh"> distinct ${n === 1 ? "source" : "sources"}</span>`;
  }

  // Group certificates by giver when a giver has 3 or more
  function groupCertificates(rows) {
    const counts = new Map();
    for (const r of rows) {
      if (r.giver && r.giver !== "Not on file") {
        counts.set(r.giver, (counts.get(r.giver) ?? 0) + 1);
      }
    }
    const grouped = new Map();
    const ungrouped = [];
    for (const r of rows) {
      if (counts.get(r.giver) >= 3) {
        if (!grouped.has(r.giver)) grouped.set(r.giver, []);
        grouped.get(r.giver).push(r);
      } else {
        ungrouped.push(r);
      }
    }
    return { grouped: [...grouped.entries()], ungrouped };
  }

  function openRowObj(rows) {
    if (!state.openId) return null;
    return rows.find((r) => r.id === state.openId) ?? null;
  }

  // Build the Brief E opened page for a selected Record row
  function mountBriefEPage(slot, row, { fade = false } = {}) {
    activePage = null;
    const isCert = state.tab === "certificates";
    const opened = P.open(row.key, {
      level: 2,
      id: `rec-opened-${row.id}`,
      copy: state.copy,
      fade,
    });
    activePage = opened;

    // Brief G refinements applied cleanly to the mounted Brief E page:
    // 1. Copy-of-GigRadar banner already stands ONCE at the top of Record — remove any duplicate copy line inside the opened page.
    if (state.copy) {
      opened.el.querySelectorAll(".pg-do.pg-when, .pg-stand").forEach((el) => {
        if (/copy of what GigRadar holds/i.test(el.textContent)) el.remove();
      });
    }

    // 2. For certificates without their paper: exact copy "The certificate itself is not on file." + "Add it" (hidden on copy).
    //    For owner-typed certificates ("your own word"): explicitly state "Only your own word. The certificate itself is not on file." + "Add it".
    if (isCert) {
      const certData = G.CERTS[row.name];
      // Replace Brief E's "Add the paper" wording with Brief G's required "Add it"
      opened.el.querySelectorAll(".pg-held").forEach((el) => {
        if (/The certificate itself is not on file/i.test(el.textContent)) {
          el.className = "pg-add-row";
          el.innerHTML = `<span>The certificate itself is not on file.</span>${
            state.copy
              ? ""
              : `<button type="button" class="lk" data-add-cert="${esc(row.name)}">Add it<span class="vh">, ${esc(row.name)}</span></button>`
          }`;
        }
      });

      // Handle owner-typed certificate (0 document sources -> rendered in .pg-one)
      if (certData?.ownWord) {
        const one = opened.el.querySelector(".pg-one");
        if (one) {
          one.querySelectorAll(".pg-none").forEach((p) => {
            p.innerHTML = `Only your own word. The certificate itself is not on file.${
              state.copy
                ? ""
                : ` <button type="button" class="lk" data-add-cert="${esc(row.name)}">Add it<span class="vh">, ${esc(row.name)}</span></button>`
            }`;
          });
        }
      }

      // Handle version unsure conflict heading ("Version 4 or 5: which one?") & keep certificate title intact
      if (certData?.versionConflict) {
        const titleEl = opened.el.querySelector(".ex-head h2, .ex-head h3");
        if (titleEl) titleEl.textContent = row.name;
        const confH = opened.el.querySelector(".pg-conflict .pg-h");
        if (confH) confH.textContent = "Version 4 or 5: which one?";
      }
    }

    // Replace Brief E's placeholder "They are brief F." note with clean owner link (or remove in copy mode)
    opened.el.querySelectorAll(".pg-stand").forEach((el) => {
      if (state.copy) {
        el.remove();
      } else if (/brief F/i.test(el.textContent)) {
        el.innerHTML = `<a class="lk" href="#/waiting/job">Answer on the card</a>`;
      }
    });

    // Wire Close button inside the Brief E page
    opened.el.addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) {
        const backId = state.openId;
        state.openId = null;
        render({ focusRowId: backId });
        announce(`Closed ${row.name ?? row.employer}`);
        return;
      }
      const addBtn = e.target.closest("[data-add-cert]");
      if (addBtn) {
        announce(`Add paper for ${addBtn.dataset.addCert} opens Add`);
      }
    });

    // Escape on the root page closes the opened piece and restores focus to its row button
    opened.el.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !e.defaultPrevented && opened.deep === 0 && !opened.el.querySelector(".pg-words")) {
        e.preventDefault();
        const backId = state.openId;
        state.openId = null;
        render({ focusRowId: backId });
        announce(`Closed ${row.name ?? row.employer}`);
      }
    });

    slot.replaceChildren(opened.el);
    opened.refit();
    if (!fade) opened.quiet();
  }

  // ---- Table HTML for >= 1100px when NO piece is open (or inline row open at 1100-1279px) ----
  function tableHeaders(tab) {
    if (tab === "jobs") {
      return [
        { label: "Employer and title" },
        { label: "Years" },
        { label: "Projects" },
        { label: "Technologies", cls: "col-fold-1" },
        { label: "Sources", cls: "num" },
        { label: "Your yes" },
      ];
    }
    if (tab === "projects") {
      return [
        { label: "Project" },
        { label: "For whom" },
        { label: "Years" },
        { label: "Technologies", cls: "col-fold-1" },
        { label: "Sources", cls: "num" },
        { label: "Your yes" },
      ];
    }
    if (tab === "technologies") {
      return [
        { label: "Name" },
        { label: "Years used" },
        { label: "Where" },
        { label: "Sources", cls: "num" },
        { label: "Your yes" },
      ];
    }
    return [
      { label: "Certificate" },
      { label: "Version", cls: "col-fold-2" },
      { label: "Given by" },
      { label: "Earned" },
      { label: "Runs out" },
      { label: "Proof", cls: "col-fold-1" },
      { label: "Your yes" },
    ];
  }

  function tableRowHtml(tab, r, { isOpen = false, member = false } = {}) {
    const cur = isOpen ? ' aria-current="true"' : "";
    const trCls = member ? ' class="rec-group-member"' : "";
    const btn = (primary, sub = "", fold = "") =>
      `<button type="button" class="rec-row-btn" data-open-row="${esc(r.id)}" aria-expanded="${isOpen}"><span class="rec-row-name">${esc(primary)}</span>${sub ? `<span class="rec-row-sub">${esc(sub)}</span>` : ""}${fold ? `<span class="rec-fold">${esc(fold)}</span>` : ""}</button>`;

    if (tab === "jobs") {
      return `<tr${trCls}${cur}><th scope="row">${btn(r.employer, r.title, `Technologies: ${r.technologies}`)}</th><td>${esc(r.years)}</td><td>${esc(r.projects)}</td><td class="col-fold-1">${esc(r.technologies)}</td><td class="num">${sourcesCellHtml(r.sources)}</td><td>${yourYesHtml(r)}</td></tr>`;
    }
    if (tab === "projects") {
      return `<tr${trCls}${cur}><th scope="row">${btn(r.name, "", `Technologies: ${r.technologies}`)}</th><td>${esc(r.forWhom)}</td><td>${esc(r.years)}</td><td class="col-fold-1">${esc(r.technologies)}</td><td class="num">${sourcesCellHtml(r.sources)}</td><td>${yourYesHtml(r)}</td></tr>`;
    }
    if (tab === "technologies") {
      return `<tr${trCls}${cur}><th scope="row">${btn(r.name)}</th><td>${esc(r.yearsUsed)}</td><td>${esc(r.where)}</td><td class="num">${sourcesCellHtml(r.sources)}</td><td>${yourYesHtml(r)}</td></tr>`;
    }
    const foldBits = [r.version !== "Not on file" ? r.version : "", r.ownWord ? "Your own word" : r.proof].filter(Boolean).join(" · ");
    return `<tr${trCls}${cur}><th scope="row">${btn(r.name, "", foldBits)}</th><td class="col-fold-2">${versionCellHtml(r)}</td><td>${esc(r.giver)}</td><td>${esc(r.earned)}</td><td>${runsOutHtml(r)}</td><td class="col-fold-1">${proofCellHtml(r)}</td><td>${yourYesHtml(r)}</td></tr>`;
  }

  function fullTableHtml(tab, rows, openRow, inlineOpen) {
    const heads = tableHeaders(tab);
    const colSpan = heads.length;
    const inlineTr = (r) =>
      inlineOpen && openRow?.id === r.id
        ? `<tr class="rec-inline-row"><td colspan="${colSpan}"><div data-page-slot="inline"></div></td></tr>`
        : "";

    let bodyHtml = "";
    if (tab === "certificates") {
      const { grouped, ungrouped } = groupCertificates(rows);
      for (const [giver, items] of grouped) {
        const exp = state.openGroups.has(giver);
        bodyHtml += `<tr class="rec-group-row"><td colspan="${colSpan}"><button type="button" class="rec-group-btn" data-group="${esc(giver)}" aria-expanded="${exp}"><span class="rec-group-left">${chevron}<span class="rec-group-name">${esc(giver)}</span></span><span class="rec-group-count">${items.length} certificates</span></button></td></tr>`;
        if (exp) {
          for (const c of items) {
            bodyHtml += tableRowHtml(tab, c, { isOpen: openRow?.id === c.id, member: true }) + inlineTr(c);
          }
        }
      }
      for (const c of ungrouped) {
        bodyHtml += tableRowHtml(tab, c, { isOpen: openRow?.id === c.id }) + inlineTr(c);
      }
    } else {
      bodyHtml = rows.map((r) => tableRowHtml(tab, r, { isOpen: openRow?.id === r.id }) + inlineTr(r)).join("");
    }

    const ariaLabel = ALL_TABS.find((t) => t.id === tab)?.label ?? "Record";
    return `<table class="rec-table" aria-label="${esc(ariaLabel)}"><thead><tr>${heads.map((h) => `<th scope="col"${h.cls ? ` class="${h.cls}"` : ""}>${esc(h.label)}</th>`).join("")}</tr></thead><tbody>${bodyHtml}</tbody></table>`;
  }

  // ---- Compact 280px list beside Brief E page at >= 1280px ----
  function listItemHtml(tab, r, isOpen) {
    const primary = tab === "jobs" ? r.employer : r.name;
    const sub =
      tab === "jobs"
        ? `${r.title} · ${r.years}`
        : tab === "projects"
          ? `${r.forWhom} · ${r.years}`
          : tab === "technologies"
            ? r.yearsUsed
            : `${r.giver}${r.version && r.version !== "Not on file" ? ` · ${r.version}` : ""}`;
    const meta =
      tab === "certificates"
        ? `${r.earned !== "Not on file" ? `Earned ${esc(r.earned)} · ` : ""}${yourYesHtml(r)}`
        : `${r.sources === 0 ? "Your own word" : `${r.sources} ${r.sources === 1 ? "source" : "sources"}`} · ${yourYesHtml(r)}`;
    return `<li class="rec-list-item"><button type="button" class="rec-list-btn" data-open-row="${esc(r.id)}" aria-current="${isOpen ? "true" : "false"}" aria-expanded="${isOpen}"><span class="rec-list-name">${esc(primary)}</span><span class="rec-list-sub">${esc(sub)}</span><span class="rec-list-meta">${meta}</span></button></li>`;
  }

  function splitViewHtml(tab, rows, openRow) {
    let listHtml = "";
    if (tab === "certificates") {
      const { grouped, ungrouped } = groupCertificates(rows);
      for (const [giver, items] of grouped) {
        const exp = state.openGroups.has(giver);
        listHtml += `<div class="rec-list-group"><button type="button" class="rec-list-group-btn" data-group="${esc(giver)}" aria-expanded="${exp}"><span class="rec-group-left">${chevron}<span class="rec-group-name">${esc(giver)}</span></span><span class="rec-group-count">${items.length}</span></button>${exp ? `<ul class="rec-list">${items.map((c) => listItemHtml(tab, c, openRow?.id === c.id)).join("")}</ul>` : ""}</div>`;
      }
      if (ungrouped.length) {
        listHtml += `<ul class="rec-list">${ungrouped.map((c) => listItemHtml(tab, c, openRow?.id === c.id)).join("")}</ul>`;
      }
    } else {
      listHtml = `<ul class="rec-list">${rows.map((r) => listItemHtml(tab, r, openRow?.id === r.id)).join("")}</ul>`;
    }
    return `<div class="rec-split"><div class="rec-list-col" aria-label="${esc(ALL_TABS.find((t) => t.id === tab).label)} list">${listHtml}</div><div class="rec-page-col" data-page-slot="split"></div></div>`;
  }

  // ---- Stacked blocks below 1100px (and at 200% text via container query) ----
  function blockCardHtml(tab, r, isOpen) {
    const primary = tab === "jobs" ? r.employer : r.name;
    const sub = tab === "jobs" ? r.title : "";
    let fields = [];
    if (tab === "jobs") {
      fields = [
        ["Years", esc(r.years)],
        ["Projects", esc(r.projects)],
        ["Technologies", esc(r.technologies)],
        ["Sources", sourcesCellHtml(r.sources)],
        ["Your yes", yourYesHtml(r)],
      ];
    } else if (tab === "projects") {
      fields = [
        ["For whom", esc(r.forWhom)],
        ["Years", esc(r.years)],
        ["Technologies", esc(r.technologies)],
        ["Sources", sourcesCellHtml(r.sources)],
        ["Your yes", yourYesHtml(r)],
      ];
    } else if (tab === "technologies") {
      fields = [
        ["Years used", esc(r.yearsUsed)],
        ["Where", esc(r.where)],
        ["Sources", sourcesCellHtml(r.sources)],
        ["Your yes", yourYesHtml(r)],
      ];
    } else {
      fields = [
        ["Version", versionCellHtml(r)],
        ["Given by", esc(r.giver)],
        ["Earned", esc(r.earned)],
        ["Runs out", runsOutHtml(r)],
        ["Proof", proofCellHtml(r)],
        ["Your yes", yourYesHtml(r)],
      ];
    }

    return `<article class="rec-block${isOpen ? " is-open" : ""}" data-block-id="${esc(r.id)}"><div class="rec-block-head"><button type="button" class="rec-block-btn" data-open-row="${esc(r.id)}" aria-expanded="${isOpen}"><span class="rec-row-name">${esc(primary)}</span>${sub ? `<span class="rec-row-sub">${esc(sub)}</span>` : ""}</button></div><dl class="rec-block-dl">${fields.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>${isOpen ? `<div class="rec-block-open" data-page-slot="block"></div>` : ""}</article>`;
  }

  function blocksViewHtml(tab, rows, openRow) {
    if (tab === "certificates") {
      const { grouped, ungrouped } = groupCertificates(rows);
      let out = "";
      for (const [giver, items] of grouped) {
        const exp = state.openGroups.has(giver);
        out += `<div class="rec-block-group"><button type="button" class="rec-block-group-head" data-group="${esc(giver)}" aria-expanded="${exp}"><span class="rec-group-left">${chevron}<span class="rec-group-name">${esc(giver)}</span></span><span class="rec-group-count">${items.length} certificates</span></button>${exp ? `<div class="rec-block-group-list">${items.map((c) => blockCardHtml(tab, c, openRow?.id === c.id)).join("")}</div>` : ""}</div>`;
      }
      out += ungrouped.map((c) => blockCardHtml(tab, c, openRow?.id === c.id)).join("");
      return `<div class="rec-blocks">${out}</div>`;
    }
    return `<div class="rec-blocks">${rows.map((r) => blockCardHtml(tab, r, openRow?.id === r.id)).join("")}</div>`;
  }

  // ---- Search results / Nothing found ----
  function searchViewHtml() {
    const q = state.search.trim();
    const ql = q.toLowerCase();
    const pool = [
      ...RD.CORE_JOBS.map((j) => ({ kind: "Job", tab: "jobs", id: j.id, title: j.employer, sub: `${j.title} · ${j.years}`, text: `${j.employer} ${j.title} ${j.technologies}`.toLowerCase() })),
      ...RD.CORE_PROJECTS.map((p) => ({ kind: "Project", tab: "projects", id: p.id, title: p.name, sub: `${p.forWhom} · ${p.years}`, text: `${p.name} ${p.forWhom} ${p.technologies}`.toLowerCase() })),
      ...RD.coreTechnologies().map((t) => ({ kind: "Technology", tab: "technologies", id: t.id, title: t.name, sub: `${t.yearsUsed} · ${t.where}`, text: `${t.name} ${t.where}`.toLowerCase() })),
      ...RD.CERTIFICATES.map((c) => ({ kind: "Certificate", tab: "certificates", id: c.id, title: c.name, sub: `${c.giver}${c.version !== "Not on file" ? ` · ${c.version}` : ""}`, text: `${c.name} ${c.giver} ${c.version}`.toLowerCase() })),
    ].filter((item) => state.searchScope === "everything" || item.tab === state.searchScope);
    const hits = pool.filter((item) => item.text.includes(ql));
    if (!hits.length) {
      return `<section class="rec-state" aria-labelledby="rec-nf-h"><h2 id="rec-nf-h">Nothing on file matches “${esc(q)}”.</h2><p>That does not mean it did not happen. It means nothing in your twin says it yet.</p><div class="rec-acts"><button type="button" class="btn" data-clear-search>Back to everything</button></div></section>`;
    }
    return `<section aria-labelledby="rec-found-h"><div class="rec-meta-bar"><h2 id="rec-found-h">${hits.length} found for “${esc(q)}”</h2><button type="button" class="btn" data-clear-search>Back to everything</button></div><div class="rec-blocks">${hits.map((h) => `<article class="rec-block"><button type="button" class="rec-block-btn" data-open-hit="${esc(h.tab)}|${esc(h.id)}"><span class="rec-row-name">${esc(h.title)}</span><span class="rec-row-sub">${esc(h.kind)} · ${esc(h.sub)}</span></button></article>`).join("")}</div></section>`;
  }

  // ---- Main render ----
  function render({ focusRowId = null, focusPage = false, fadePage = false, focusSelector = null } = {}) {
    const tabMeta = ALL_TABS.find((t) => t.id === state.tab);
    const tabLabelLower = tabMeta.label.toLowerCase();
    const isCareerTab = ["jobs", "projects", "technologies", "certificates"].includes(state.tab);
    const copyBanner = state.copy
      ? `<p class="rec-copy" role="note">This twin is a copy of what GigRadar holds. You can open everything here, and change nothing. <a class="lk" href="#/own">Make it my own</a></p>`
      : "";

    const searchForm = `<form class="rec-find" role="search" aria-label="Search the twin" id="rec-search-form">
      <div><label for="rec-q">Search the twin</label><input id="rec-q" name="q" type="search" value="${esc(state.search)}" autocomplete="off"></div>
      <div class="rec-only"><label for="rec-scope">Only</label><select id="rec-scope" name="scope">
        <option value="everything"${state.searchScope === "everything" ? " selected" : ""}>Everything</option>
        <option value="jobs"${state.searchScope === "jobs" ? " selected" : ""}>Jobs</option>
        <option value="projects"${state.searchScope === "projects" ? " selected" : ""}>Projects</option>
        <option value="technologies"${state.searchScope === "technologies" ? " selected" : ""}>Technologies</option>
        <option value="certificates"${state.searchScope === "certificates" ? " selected" : ""}>Certificates</option>
      </select></div>
      <button type="submit" class="btn">Search</button>
    </form>`;

    const tabsHtml = `<div class="rec-tabs" role="tablist" aria-label="Show">${ALL_TABS.map((t) => {
      const sel = t.id === state.tab;
      return `<button type="button" class="rec-tab" role="tab" id="tab-${t.id}" aria-selected="${sel}" aria-controls="panel-${t.id}" tabindex="${sel ? "0" : "-1"}" data-tab="${t.id}"><span class="w" data-w="${esc(t.label)}">${esc(t.label)}</span></button>`;
    }).join("")}</div>`;

    let panelBody = "";
    let mountedRow = null;

    if (state.search.trim()) {
      panelBody = searchViewHtml();
    } else if (state.mode === "error") {
      panelBody = `<div class="rec-err mo-appear" role="alert">
        <p class="rec-err-head">${errCross}<span>Could not be read</span></p>
        <p>Sosia could not read this just now. Nothing was changed.</p>
        <button type="button" class="btn" data-try-again>Try again</button>
      </div>`;
    } else if (!isCareerTab) {
      panelBody = `<section class="rec-state"><h2>${esc(tabMeta.label)}</h2><p>This view keeps the approved layout of Record. Switch to Jobs, Projects, Technologies or Certificates to inspect the career tables.</p></section>`;
    } else {
      const allRows = rawRowsFor(state.tab);
      const filteredRows = allRows.filter(matchesFilters);
      const visibleRows = filteredRows.slice(0, state.shownLimit);
      const remaining = filteredRows.length - visibleRows.length;
      const activeFilters = activeFilterLabels();
      const filtersBar = `<div class="rec-filters" role="group" aria-label="Filter ${esc(tabLabelLower)}">
        <span class="rec-filter-label" aria-hidden="true">Filter</span>
        ${FILTERS.map((f) => `<button type="button" class="rec-filter" data-filter="${f.id}" aria-pressed="${state.filters[f.id]}">${esc(f.label)}</button>`).join("")}
        ${activeFilters.length ? `<button type="button" class="lk rec-clear" data-clear-filters>Clear ${activeFilters.length === 1 ? "filter" : "filters"}</button>` : ""}
      </div>`;

      if (allRows.length === 0) {
        panelBody = `${filtersBar}<section class="rec-state" aria-labelledby="rec-empty-h">
          <h2 id="rec-empty-h">No ${esc(tabLabelLower)} on file yet.</h2>
          <p>That does not mean there were none. Add a resume or document, or tell your twin in Talk.</p>
          ${state.copy ? "" : `<div class="rec-acts"><a class="btn" href="#/add">Add a paper</a><a class="lk" href="#/talk">Tell your twin about it</a></div>`}
        </section>`;
      } else if (filteredRows.length === 0) {
        const names = activeFilters.length > 1 ? `${activeFilters.slice(0, -1).join(", ")} and ${activeFilters.at(-1)}` : activeFilters[0] ?? "these filters";
        panelBody = `${filtersBar}<section class="rec-state" aria-labelledby="rec-ef-h">
          <h2 id="rec-ef-h">No ${esc(tabLabelLower)} match ${names}.</h2>
          <p>${allRows.length} ${allRows.length === 1 ? "entry is" : "entries are"} on file in ${esc(tabMeta.label)} without this filter.</p>
          <div class="rec-acts"><button type="button" class="btn" data-clear-filters>Clear ${activeFilters.length === 1 ? "filter" : "filters"}</button></div>
        </section>`;
      } else {
        const openRow = openRowObj(visibleRows);
        mountedRow = openRow;
        const statesPresent = [...new Set(visibleRows.map((r) => r.state))];
        const keyHtml = M.key(statesPresent, { label: "What the marks mean" });
        const countText =
          remaining > 0
            ? `Showing ${visibleRows.length} of ${filteredRows.length} ${tabLabelLower}`
            : `${filteredRows.length} ${filteredRows.length === 1 ? tabLabelLower.replace(/s$/, "").replace(/ie$/, "y") : tabLabelLower}`;

        const wideIsSplit = innerWidth >= 1280 && !!openRow;
        const wideHtml = wideIsSplit
          ? splitViewHtml(state.tab, visibleRows, openRow)
          : fullTableHtml(state.tab, visibleRows, openRow, innerWidth >= 1100 && innerWidth < 1280 && !!openRow);
        const blocksHtml = blocksViewHtml(state.tab, visibleRows, openRow);
        const moreBar =
          remaining > 0
            ? `<div class="rec-more-bar"><span class="rec-count">Showing ${visibleRows.length} of ${filteredRows.length} ${tabLabelLower}</span><button type="button" class="btn" data-show-more>Show ${remaining} more</button></div>`
            : "";

        panelBody = `${filtersBar}
          <div class="rec-meta-bar"><p class="rec-count">${esc(countText)}${state.tab !== "certificates" ? " · Sources counts distinct sources" : ""}</p>${keyHtml}</div>
          <div class="rec-wide-wrap">${wideHtml}</div>
          <div class="rec-blocks-wrap">${blocksHtml}</div>
          ${moreBar}`;
      }
    }

    root.innerHTML = `<div class="rec-root">
      <h1 id="rec-h" tabindex="-1">Everything on file</h1>
      ${copyBanner}
      ${searchForm}
      ${state.search.trim() ? "" : tabsHtml}
      <div role="tabpanel" id="panel-${state.tab}" aria-labelledby="${state.search.trim() ? "rec-h" : `tab-${state.tab}`}">${panelBody}</div>
      <p class="rec-foot">“Not on file” does not mean no. It means nothing in the twin says it yet.</p>
      <p id="rec-live" class="vh" role="status" aria-live="polite">${esc(state.statusMsg)}</p>
    </div>`;

    // Mount Brief E's opened page in whichever layout slot is currently visible
    if (mountedRow) {
      const wideWrap = root.querySelector(".rec-wide-wrap");
      const isWideVisible = wideWrap && getComputedStyle(wideWrap).display !== "none";
      const slot = isWideVisible
        ? root.querySelector('.rec-wide-wrap [data-page-slot]')
        : root.querySelector('.rec-blocks-wrap [data-page-slot="block"]');
      if (slot) {
        mountBriefEPage(slot, mountedRow, { fade: fadePage });
        if (focusPage) {
          activePage?.title()?.focus({ preventScroll: true });
        }
      }
    }

    if (focusRowId) {
      const target = [...root.querySelectorAll(`[data-open-row="${CSS.escape(focusRowId)}"]`)].find(
        (el) => el.checkVisibility?.({ visibilityProperty: true })
      );
      target?.focus({ preventScroll: true });
    } else if (focusSelector) {
      root.querySelector(focusSelector)?.focus({ preventScroll: true });
    }
  }

  // ---- Events ----
  root.addEventListener("submit", (e) => {
    if (e.target.id !== "rec-search-form") return;
    e.preventDefault();
    const q = root.querySelector("#rec-q").value.trim();
    const sc = root.querySelector("#rec-scope")?.value ?? "everything";
    state.search = q;
    state.searchScope = sc;
    state.openId = null;
    render();
    announce(q ? `Searched for ${q}` : "Back to everything");
  });

  root.addEventListener("click", (e) => {
    const tabBtn = e.target.closest("[data-tab]");
    if (tabBtn) {
      state.tab = tabBtn.dataset.tab;
      state.openId = null;
      state.shownLimit = PAGE_SIZE;
      render({ focusSelector: `#tab-${state.tab}` });
      announce(`${tabBtn.textContent.trim()} selected`);
      return;
    }

    const filterBtn = e.target.closest("[data-filter]");
    if (filterBtn) {
      const id = filterBtn.dataset.filter;
      state.filters[id] = !state.filters[id];
      if (state.mode === "empty-filter" && !Object.values(state.filters).some(Boolean)) {
        state.mode = "full";
      }
      state.openId = null;
      state.shownLimit = PAGE_SIZE;
      render({ focusSelector: `[data-filter="${id}"]` });
      announce(`${filterBtn.textContent.trim()} ${state.filters[id] ? "on" : "off"}`);
      return;
    }

    if (e.target.closest("[data-clear-filters]")) {
      state.filters = { notYet: false, auto: false, oneSource: false };
      if (state.mode === "empty-filter") state.mode = "full";
      state.openId = null;
      render({ focusSelector: `#tab-${state.tab}` });
      announce("Filters cleared");
      return;
    }

    if (e.target.closest("[data-clear-search]")) {
      state.search = "";
      if (state.mode === "nothing-found") state.mode = "full";
      render({ focusSelector: "#rec-q" });
      announce("Search cleared");
      return;
    }

    const hitBtn = e.target.closest("[data-open-hit]");
    if (hitBtn) {
      const [tab, id] = hitBtn.dataset.openHit.split("|");
      state.search = "";
      state.tab = tab;
      state.openId = id;
      render({ focusPage: true, fadePage: true });
      return;
    }

    const groupBtn = e.target.closest("[data-group]");
    if (groupBtn) {
      const giver = groupBtn.dataset.group;
      if (state.openGroups.has(giver)) state.openGroups.delete(giver);
      else state.openGroups.add(giver);
      render({ focusSelector: `[data-group="${CSS.escape(giver)}"]` });
      return;
    }

    const rowBtn = e.target.closest("[data-open-row]");
    if (rowBtn) {
      const id = rowBtn.dataset.openRow;
      if (state.openId === id) {
        state.openId = null;
        render({ focusRowId: id });
      } else {
        state.openId = id;
        render({ focusPage: true, fadePage: true });
      }
      return;
    }

    const moreBtn = e.target.closest("[data-show-more]");
    if (moreBtn) {
      const prevCount = state.shownLimit;
      state.shownLimit += PAGE_SIZE;
      const rows = rawRowsFor(state.tab).filter(matchesFilters);
      const firstNewId = rows[prevCount]?.id ?? null;
      render({ focusRowId: firstNewId });
      announce(`Showing ${Math.min(state.shownLimit, rows.length)} of ${rows.length}`);
      return;
    }

    const againBtn = e.target.closest("[data-try-again]");
    if (againBtn) {
      if (againBtn.getAttribute("aria-disabled") === "true") return;
      againBtn.setAttribute("aria-disabled", "true");
      setTimeout(() => {
        if (againBtn.isConnected) againBtn.textContent = "Trying again";
      }, 240);
      setTimeout(() => {
        if (!againBtn.isConnected) return;
        if (state.stuck) {
          againBtn.removeAttribute("aria-disabled");
          againBtn.textContent = "Try again";
          announce("Sosia could not read this just now. Nothing was changed.");
          return;
        }
        state.mode = "full";
        render({ focusSelector: "#rec-h" });
        announce("Loaded");
      }, 500);
    }
  });

  // Roving tabindex keyboard navigation across Record tabs
  root.addEventListener("keydown", (e) => {
    const tabBtn = e.target.closest('[role="tab"]');
    if (!tabBtn) return;
    const tabs = [...root.querySelectorAll('[role="tab"]')];
    const i = tabs.indexOf(tabBtn);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next >= 0) {
      e.preventDefault();
      state.tab = tabs[next].dataset.tab;
      state.openId = null;
      state.shownLimit = PAGE_SIZE;
      render({ focusSelector: `#tab-${state.tab}` });
      announce(`${tabs[next].textContent.trim()} selected`);
    }
  });

  // Refit layout cleanly on breakpoint cross without replaying animations
  let prevBand = innerWidth >= 1280 ? "split" : innerWidth >= 1100 ? "mid" : "stack";
  addEventListener("resize", () => {
    const band = innerWidth >= 1280 ? "split" : innerWidth >= 1100 ? "mid" : "stack";
    if (band !== prevBand) {
      prevBand = band;
      render({ fadePage: false });
    } else {
      activePage?.refit();
    }
  });

  render({ fadePage: false });
  document.fonts.ready.then(() => {
    activePage?.refit();
    document.body.dataset.ready = "1";
  });
})();
