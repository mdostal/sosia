/* Small forms under a piece: Say where (rt-85), These two are one (rt-85), Certificate typed by the owner (rt-103). */
(function () {
  "use strict";

  const qs = new URLSearchParams(location.search);
  const initialForm = qs.get("form") || "say-where";
  const initialState = qs.get("state") || (initialForm === "say-where" ? "open" : initialForm === "join" ? "compare" : "empty");
  const initialCopy = qs.get("copy") === "1";

  const JOBS_FIVE = [
    { id: "j-hollow", kind: "job", name: "Hollowbrook Millwork", role: "Shop lead", dates: "2021 to now" },
    { id: "j-bramble", kind: "job", name: "Bramblewick Cycles", role: "Frame builder", dates: "2018 to 2021" },
    { id: "j-larkspur", kind: "job", name: "Larkspur Maps", role: "Cartography technician", dates: "2012 to 2018" },
    { id: "j-thistle", kind: "job", name: "Thistledown Tools", role: "Machinist", dates: "2009 to 2012" },
    { id: "j-corrigan", kind: "job", name: "Corrigan & Vale Print", role: "Press operator", dates: "2006 to 2009" },
  ];

  const EXTRA_JOBS = [
    { id: "j-tansy", kind: "job", name: "Tansy & Rook", role: "Bindery assistant", dates: "2005 to 2006" },
    { id: "j-ostler", kind: "job", name: "Ostler & Finch", role: "Apprentice setter", dates: "2004 to 2005" },
    { id: "j-lantern", kind: "job", name: "Red Lantern Training", role: "Workshop tutor", dates: "2003 to 2004" },
  ];

  const PROJECTS = [
    { id: "p-print", kind: "project", name: "Print orders", role: "Project at Hollowbrook Millwork", dates: "2022 to 2024" },
    { id: "p-jig", kind: "project", name: "Frame jig tracker", role: "Project at Bramblewick Cycles", dates: "2019 to 2021" },
    { id: "p-tile", kind: "project", name: "Map tile service", role: "Project at Larkspur Maps", dates: "2014 to 2018" },
  ];

  const OTHER_CANDIDATES = [
    { id: "c-presstools", name: "PressTools", kind: "Skill", ties: "2 ties", sources: "1 source", dates: "2013 to 2016" },
    { id: "c-press-setup", name: "Print press setup", kind: "Skill", ties: "1 tie", sources: "1 source", dates: "2007 to 2009" },
    { id: "c-orderbase", name: "Orderbase", kind: "Skill", ties: "3 ties", sources: "2 sources", dates: "2015 to 2024" },
  ];

  const state = {
    form: initialForm,
    view: initialState,
    copy: initialCopy,
    /* Say where state */
    swPick: initialState === "not-saved" ? "j-larkspur" : "",
    swQuery: "",
    swError: initialState === "not-saved" ? "Could not save that. Your twin did not change." : "",
    swClosed: false,
    /* Join state */
    joinQuery: "",
    joinOther: "c-presstools",
    joinKeep: initialState === "not-joined" ? "Press tools" : "",
    joinError: initialState === "not-joined"
      ? "Those two cannot be joined: PressTools was already part of a later join. Nothing changed."
      : initialState === "undo-refused"
        ? "Cannot undo this join automatically — Press tools was changed on 31 December 2026 after you joined them. Nothing changed."
        : "",
    /* Certificate state */
    cert: {
      name: initialState === "year-only" ? "Orderbase Basics"
        : initialState === "exists" ? "Orderbase Basics"
        : initialState === "not-saved" ? "Orderbase Basics"
        : initialState === "saved" ? "Orderbase Basics"
        : "",
      issuer: initialState === "year-only" ? "Ledgerline"
        : initialState === "not-saved" ? "Ledgerline"
        : initialState === "saved" ? "Ledgerline"
        : "",
      version: initialState === "year-only" ? "4"
        : initialState === "not-saved" ? "4"
        : initialState === "saved" ? "4"
        : "",
      fromY: initialState === "year-only" ? "2011"
        : initialState === "not-saved" ? "20111"
        : initialState === "saved" ? "2011"
        : "",
      fromM: "",
      fromD: "",
      untilY: "",
      untilM: "",
      untilD: "",
      number: initialState === "exists" ? "OB-4402" : initialState === "not-saved" ? "OB-9012" : "",
    },
    certError: initialState === "not-saved"
      ? "Check the year under From — use four digits, like 2011. Nothing was saved, and everything you typed is still here."
      : "",
    certFieldErr: initialState === "not-saved" ? "fromY" : "",
  };

  function icon(name) {
    if (name === "tick") {
      return '<svg class="ic" aria-hidden="true" viewBox="0 0 18 18"><path d="M3.5 9.5l3.5 3.5 7.5-8"/></svg>';
    }
    if (name === "word") {
      return '<svg class="ic" aria-hidden="true" viewBox="0 0 18 18"><circle cx="9" cy="9" r="5.5"/></svg>';
    }
    if (name === "stop") {
      return '<svg class="ic" aria-hidden="true" viewBox="0 0 18 18"><path d="M4.5 4.5l9 9M13.5 4.5l-9 9"/></svg>';
    }
    if (name === "warn") {
      return '<svg class="ic" aria-hidden="true" viewBox="0 0 18 18"><path d="M9 3.5v6.5M9 13.5v.5"/></svg>';
    }
    return "";
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function copyBanner() {
    if (!state.copy) return "";
    return `<div class="cf-banner" role="region" aria-label="Copy of GigRadar">
      <p><strong>Copy of GigRadar — read only here.</strong> You can open these forms and read your record, but nothing you save lasts until your twin holds its own records.</p>
      <div class="cf-acts"><a class="btn yes" href="settings.html?group=records&amp;copy=1#own-records">Make it my own</a></div>
    </div>`;
  }

  function renderSayWhere() {
    const isMany = state.view === "open-many";
    const isNone = state.view === "none";
    const jobs = isNone ? [] : isMany ? JOBS_FIVE.concat(EXTRA_JOBS) : JOBS_FIVE;
    const projects = isNone ? [] : PROJECTS;
    const total = jobs.length + projects.length;
    const q = state.swQuery.trim().toLowerCase();
    const match = (item) => !q || `${item.name} ${item.role} ${item.dates}`.toLowerCase().includes(q);
    const fJobs = jobs.filter(match);
    const fProjects = projects.filter(match);

    const saved = state.view === "saved";
    const undone = state.view === "undone";
    const showForm = !state.swClosed && (state.view === "open" || state.view === "open-many" || state.view === "not-saved" || state.view === "none");

    const pieceHead = `<section class="piece-head" aria-labelledby="piece-title">
      <div class="piece-top">
        <div>
          <h2 id="piece-title">Press tools</h2>
          <p class="piece-meta">Skill · 18 mentions across 3 papers · first seen 2012</p>
        </div>
        <div class="cf-acts" style="margin-top:0">
          ${saved
            ? '<span class="mark ok">' + icon("tick") + 'You said so</span>'
            : '<span class="cf-mark-warn">' + icon("warn") + 'Not tied to any work</span>'}
        </div>
      </div>
      <div class="piece-untied">
        ${saved
          ? `<p>Used at <strong>Larkspur Maps</strong>, 2012 to 2018 <span class="soft">(from your time there · your word)</span>.</p>`
          : `<p>Not tied to any work.</p>`}
        <div class="cf-acts" style="margin-top:0">
          <button type="button" class="btn${showForm ? " tw" : ""}" id="open-say-where" aria-expanded="${showForm ? "true" : "false"}" data-sw-toggle>${saved ? "Say another place" : "Say where"}</button>
          <a class="lk" href="?form=join&amp;state=compare">These two are one</a>
        </div>
      </div>
    </section>`;

    let body = "";
    if (saved) {
      body = `<div class="srcbox" role="region" aria-labelledby="sw-rcpt">
        <h3 id="sw-rcpt" tabindex="-1">Press tools was used at Larkspur Maps, 2012 to 2018. You said so.</h3>
        <p class="soft">It now appears over those years on your timeline, and has left “Not tied to any work”.</p>
        <div class="cf-acts">
          <button type="button" class="btn" data-sw-undo>Undo</button>
          <button type="button" class="btn" data-sw-reopen>Say another place</button>
        </div>
      </div>`;
    } else if (undone) {
      body = `<div class="srcbox" role="region" aria-labelledby="sw-undone">
        <h3 id="sw-undone" tabindex="-1">Removed. Press tools is no longer tied to Larkspur Maps.</h3>
        <p class="soft">No evidence of that tie is left, and “Not tied to any work” is back.</p>
        <div class="cf-acts">
          <button type="button" class="btn" data-sw-reopen>Say where</button>
        </div>
      </div>`;
    } else if (showForm) {
      const renderRows = (list) => list.map((item) => {
        const checked = state.swPick === item.id;
        return `<label class="pick-row">
          <input type="radio" name="sw-work" value="${esc(item.id)}"${checked ? " checked" : ""}${state.copy ? " disabled" : ""}>
          <span class="pick-row-text">
            <b>${esc(item.name)}</b>
            <small>${esc(item.role)} · ${esc(item.dates)}</small>
          </span>
        </label>`;
      }).join("");

      body = `<section class="srcbox" aria-labelledby="sw-h">
        <h3 id="sw-h" tabindex="-1">Where did you use Press tools?</h3>
        <p class="cf-lead">Jobs are listed newest first, then their projects. Nothing is chosen beforehand.</p>
        ${state.swError ? `<div class="cf-alert" role="alert"><p><strong>Not saved.</strong> ${esc(state.swError)}</p></div>` : ""}
        ${total >= 10 ? `<div class="cf-field">
          <label for="sw-search">Filter jobs and projects (${total} on file)</label>
          <input id="sw-search" class="cf-input" type="search" value="${esc(state.swQuery)}" placeholder="Type a firm or project name">
        </div>` : ""}
        ${isNone
          ? `<div class="cf-status"><p>There are no jobs or projects on file yet. Add a CV or a job first, then say where Press tools was used.</p></div>
             <div class="cf-acts"><button type="button" class="btn" data-sw-cancel>Close</button></div>`
          : `<form id="sw-form" novalidate>
              <div class="pick-list" role="radiogroup" aria-label="Jobs and projects on file">
                ${fJobs.length ? `<p class="pick-group-h">Jobs — newest first</p>${renderRows(fJobs)}` : ""}
                ${fProjects.length ? `<p class="pick-group-h">Projects</p>${renderRows(fProjects)}` : ""}
                ${!fJobs.length && !fProjects.length ? `<p class="soft" style="padding:12px 0">Nothing matches “${esc(state.swQuery)}”.</p>` : ""}
              </div>
              <div class="cf-acts">
                <button type="submit" class="btn yes" ${(!state.swPick || state.copy) ? "disabled" : ""}>${state.swError ? "Try again" : "Save"}</button>
                <button type="button" class="btn" data-sw-cancel>Cancel</button>
              </div>
              ${!state.swPick && !state.copy ? `<p class="cf-hint" style="margin-top:8px">Choose one job or project to turn on Save.</p>` : ""}
            </form>`}
      </section>`;
    }

    return `${pieceHead}${body}`;
  }

  function renderJoin() {
    const pieceHead = `<section class="piece-head" aria-labelledby="piece-title">
      <div class="piece-top">
        <div>
          <h2 id="piece-title">Press tools</h2>
          <p class="piece-meta">Skill · 18 mentions across 3 papers · tied to Larkspur Maps</p>
        </div>
        <div class="cf-acts" style="margin-top:0">
          <a class="lk" href="?form=say-where&amp;state=open">Say where</a>
          <button type="button" class="btn tw" id="open-join" aria-expanded="${state.view === "choose" || state.view === "compare" || state.view === "not-joined" ? "true" : "false"}" data-join-reopen>These two are one</button>
        </div>
      </div>
      <p class="cf-hint" style="margin-top:10px">Offered on skills, employers, roles, clients and projects — never on certificates.</p>
    </section>`;

    let body = "";
    if (state.view === "choose") {
      const q = state.joinQuery.trim().toLowerCase();
      const hits = OTHER_CANDIDATES.filter((c) => !q || `${c.name} ${c.kind}`.toLowerCase().includes(q));
      body = `<section class="srcbox" aria-labelledby="join-h">
        <h3 id="join-h" tabindex="-1">These two are one — find the other name</h3>
        <p class="cf-lead">Search for the other piece on file. Both lists will stand side by side before anything is joined.</p>
        <div class="cf-field">
          <label for="join-search">Find the other skill</label>
          <input id="join-search" class="cf-input" type="search" value="${esc(state.joinQuery)}" placeholder="Search by name, e.g. PressTools">
        </div>
        <div class="pick-list" role="list" aria-label="Matching skills on file">
          ${hits.map((c) => `<div class="kv" role="listitem">
            <div class="kv-meta"><b>${esc(c.name)}</b><small>${esc(c.kind)} · ${esc(c.ties)} · ${esc(c.sources)} · ${esc(c.dates)}</small></div>
            <button type="button" class="btn" data-join-pick="${esc(c.id)}">Compare with Press tools</button>
          </div>`).join("")}
        </div>
        <div class="cf-acts">
          <button type="button" class="btn" data-join-cancel>Cancel</button>
        </div>
      </section>`;
    } else if (state.view === "compare" || state.view === "not-joined") {
      const canJoin = Boolean(state.joinKeep) && !state.copy;
      body = `<section class="srcbox" aria-labelledby="join-h">
        <h3 id="join-h" tabindex="-1">These two are one — check both before joining</h3>
        <p class="cf-lead">Read what each holds side by side, then pick which name stays. Join stays off until you choose a name.</p>
        ${state.joinError ? `<div class="cf-alert" role="alert"><p><strong>Not joined.</strong> ${esc(state.joinError)}</p></div>` : ""}
        <div class="join-grid">
          <article class="join-side" aria-label="Press tools">
            <h4>Press tools</h4>
            <p class="soft sm">Skill · on file since 2012</p>
            <dl class="join-dl">
              <div><dt>Ties</dt><dd>Larkspur Maps (2012 to 2018), Corrigan &amp; Vale Print (2006 to 2009)</dd></div>
              <div><dt>Sources</dt><dd>3 papers — CV 2024, Larkspur review, Press log</dd></div>
              <div><dt>Dates</dt><dd>2006 to 2018</dd></div>
              <div><dt>Your yes</dt><dd>Yes — confirmed on 30 Dec 2026</dd></div>
            </dl>
          </article>
          <article class="join-side" aria-label="PressTools">
            <h4>PressTools</h4>
            <p class="soft sm">Skill · on file since 2013</p>
            <dl class="join-dl">
              <div><dt>Ties</dt><dd>Map tile service (2014 to 2018)</dd></div>
              <div><dt>Sources</dt><dd>1 paper — Tile service handover notes</dd></div>
              <div><dt>Dates</dt><dd>2013 to 2016</dd></div>
              <div><dt>Your yes</dt><dd>Taken in automatically · no yes from you yet</dd></div>
            </dl>
          </article>
        </div>
        <form id="join-form" novalidate>
          <fieldset class="join-keep">
            <legend>Which name stays?</legend>
            <div class="join-keep-opts">
              <label class="join-keep-opt">
                <input type="radio" name="join-keep" value="Press tools"${state.joinKeep === "Press tools" ? " checked" : ""}${state.copy ? " disabled" : ""}>
                <span>Press tools</span>
              </label>
              <label class="join-keep-opt">
                <input type="radio" name="join-keep" value="PressTools"${state.joinKeep === "PressTools" ? " checked" : ""}${state.copy ? " disabled" : ""}>
                <span>PressTools</span>
              </label>
            </div>
          </fieldset>
          <div class="cf-acts">
            <button type="submit" class="btn yes" id="join-submit"${canJoin ? "" : " disabled"}>${state.joinError ? "Try again" : "Join"}</button>
            <button type="button" class="btn" data-join-back>Choose another</button>
            <button type="button" class="btn" data-join-cancel>Cancel</button>
          </div>
          ${!state.joinKeep && !state.copy ? `<p class="cf-hint" style="margin-top:8px">Pick which name stays to turn on Join.</p>` : ""}
        </form>
      </section>`;
    } else if (state.view === "joined") {
      const kept = state.joinKeep || "Press tools";
      const dropped = kept === "Press tools" ? "PressTools" : "Press tools";
      body = `<div class="srcbox" role="region" aria-labelledby="join-rcpt">
        <h3 id="join-rcpt" tabindex="-1">Joined ${esc(dropped)} into ${esc(kept)}.</h3>
        <p class="soft">All 3 ties and 4 papers now stand under ${esc(kept)}. Nothing was lost.</p>
        <div class="cf-acts">
          <button type="button" class="btn" data-join-undo>Undo</button>
        </div>
      </div>`;
    } else if (state.view === "undone") {
      body = `<div class="srcbox" role="region" aria-labelledby="join-undone">
        <h3 id="join-undone" tabindex="-1">Undone. Press tools and PressTools are two pages again.</h3>
        <p class="soft">Each has its own ties, sources and dates as they were before the join.</p>
        <div class="cf-acts">
          <button type="button" class="btn" data-join-reopen>These two are one</button>
        </div>
      </div>`;
    } else if (state.view === "undo-refused") {
      body = `<div class="srcbox" role="region" aria-labelledby="join-refused">
        <h3 id="join-refused" tabindex="-1">Joined PressTools into Press tools.</h3>
        <div class="cf-alert" role="alert">
          <p><strong>Undo refused.</strong> ${esc(state.joinError)}</p>
        </div>
        <div class="cf-acts">
          <button type="button" class="btn" data-join-reopen>Review Press tools</button>
        </div>
      </div>`;
    }

    return `${pieceHead}${body}`;
  }

  function renderCert() {
    const isSaved = state.view === "saved";
    const isExists = state.view === "exists";
    const showForm = !isSaved;
    const c = state.cert;
    const displayName = c.name ? (c.version ? `${c.name} ${c.version}` : c.name) : "Orderbase Basics 4";

    const head = `<section class="piece-head" aria-labelledby="certs-h">
      <div class="piece-top">
        <div>
          <h2 id="certs-h">Certificates</h2>
          <p class="piece-meta">Record · ${isSaved ? "3" : "2"} certificates on file</p>
        </div>
        <div class="cf-acts" style="margin-top:0">
          <button type="button" class="btn${showForm ? " tw" : " yes"}" id="open-cert" aria-expanded="${showForm ? "true" : "false"}" data-cert-toggle>Type one in</button>
        </div>
      </div>
      <div class="pick-list" style="margin-top:14px">
        ${isSaved ? `<div class="kv">
          <div class="kv-meta">
            <b>${esc(displayName)}</b>
            <small>${esc(c.issuer || "not on file")} · ${c.fromY ? `From ${esc(c.fromY)}` : "Date not on file"} · <span class="cf-mark-word">${icon("word")}your own word</span></small>
          </div>
          <span class="mark ok">${icon("tick")}Your yes</span>
        </div>` : ""}
        <div class="kv">
          <div class="kv-meta"><b>Brazing level 2</b><small>Guild of Small Forges · From 2019 · paper on file</small></div>
          <span class="mark ok">${icon("tick")}Confirmed</span>
        </div>
        <div class="kv">
          <div class="kv-meta"><b>Lathe safety</b><small>Red Lantern Training · From 2016 · paper on file</small></div>
          <span class="mark ok">${icon("tick")}Confirmed</span>
        </div>
      </div>
    </section>`;

    let body = "";
    if (isSaved) {
      const fromText = c.fromY ? [c.fromY, c.fromM, c.fromD].filter(Boolean).join("-") : "not on file";
      const untilText = c.untilY ? [c.untilY, c.untilM, c.untilD].filter(Boolean).join("-") : "not on file";
      body = `<div class="srcbox" role="region" aria-labelledby="cert-rcpt">
        <div class="cf-status-head" style="margin-bottom:6px">
          <span class="cf-mark-word">${icon("word")}your own word</span>
          <span class="mark ok">${icon("tick")}Your yes</span>
        </div>
        <h3 id="cert-rcpt" tabindex="-1">${esc(displayName)} is on file.</h3>
        <dl class="join-dl">
          <div><dt>Given by</dt><dd>${esc(c.issuer || "not on file")}</dd></div>
          <div><dt>Version</dt><dd>${esc(c.version || "not on file")}</dd></div>
          <div><dt>From</dt><dd>${esc(fromText)}</dd></div>
          <div><dt>Until</dt><dd>${esc(untilText)}</dd></div>
        </dl>
        <p class="cf-hint" style="margin-top:10px">The certificate itself is not on file yet. Add its paper later and it will join this same record.</p>
        <div class="cf-acts">
          <button type="button" class="btn" data-cert-reopen>Type another</button>
        </div>
      </div>`;
    } else {
      body = `<section class="srcbox" aria-labelledby="cert-form-h">
        <h3 id="cert-form-h" tabindex="-1">Type a certificate</h3>
        <p class="cf-lead">For a certificate with no paper yet. What you type is kept as your own word; anything left blank stays “not on file”.</p>
        ${isExists ? `<div class="cf-alert" role="alert">
          <p><strong>This one is on file already.</strong> Orderbase Basics is already in your record. Another number or date makes it another one.</p>
          <div class="cf-acts">
            <a class="btn tw" href="#/record/certificate/orderbase-basics">Open it</a>
            <button type="button" class="btn" data-cert-another>Change date or number</button>
          </div>
        </div>` : ""}
        ${state.certError ? `<div class="cf-alert" role="alert"><p><strong>Not saved.</strong> ${esc(state.certError)}</p></div>` : ""}
        <form id="cert-form" novalidate>
          <div class="cf-field">
            <label for="cert-name">Name <span class="soft">(needed)</span></label>
            <input id="cert-name" class="cf-input" type="text" required value="${esc(c.name)}" placeholder="e.g. Orderbase Basics"${state.copy ? " disabled" : ""}>
          </div>
          <div class="cf-field">
            <label for="cert-issuer">Given by <span class="soft">— if you know it</span></label>
            <input id="cert-issuer" class="cf-input" type="text" value="${esc(c.issuer)}" placeholder="e.g. Ledgerline"${state.copy ? " disabled" : ""}>
          </div>
          <div class="cf-field">
            <label for="cert-version">Version <span class="soft">— if you know it</span></label>
            <input id="cert-version" class="cf-input" type="text" value="${esc(c.version)}" placeholder="e.g. 4" aria-describedby="cert-ver-hint"${state.copy ? " disabled" : ""}>
            <span class="cf-hint" id="cert-ver-hint">A version becomes the end of the name (“Orderbase Basics” and 4: “Orderbase Basics 4”).</span>
          </div>
          <fieldset class="cert-fieldset">
            <legend>From — if you know it <span class="soft">(a year is enough)</span></legend>
            <div class="cert-dates">
              <div class="cf-field" style="margin-top:0">
                <label for="cert-from-y">Year</label>
                <input id="cert-from-y" class="cf-input" type="text" inputmode="numeric" value="${esc(c.fromY)}" placeholder="2011"${state.certFieldErr === "fromY" ? ' aria-invalid="true" aria-describedby="cert-from-y-err"' : ""}${state.copy ? " disabled" : ""}>
                ${state.certFieldErr === "fromY" ? `<span class="cf-field-err" id="cert-from-y-err">Use four digits, like 2011.</span>` : ""}
              </div>
              <div class="cf-field" style="margin-top:0">
                <label for="cert-from-m">Month</label>
                <input id="cert-from-m" class="cf-input" type="text" inputmode="numeric" value="${esc(c.fromM)}" placeholder="1–12"${state.copy ? " disabled" : ""}>
              </div>
              <div class="cf-field" style="margin-top:0">
                <label for="cert-from-d">Day</label>
                <input id="cert-from-d" class="cf-input" type="text" inputmode="numeric" value="${esc(c.fromD)}" placeholder="1–31"${state.copy ? " disabled" : ""}>
              </div>
            </div>
          </fieldset>
          <fieldset class="cert-fieldset">
            <legend>Until — if you know it</legend>
            <div class="cert-dates">
              <div class="cf-field" style="margin-top:0">
                <label for="cert-until-y">Year</label>
                <input id="cert-until-y" class="cf-input" type="text" inputmode="numeric" value="${esc(c.untilY)}" placeholder="2028"${state.copy ? " disabled" : ""}>
              </div>
              <div class="cf-field" style="margin-top:0">
                <label for="cert-until-m">Month</label>
                <input id="cert-until-m" class="cf-input" type="text" inputmode="numeric" value="${esc(c.untilM)}" placeholder="1–12"${state.copy ? " disabled" : ""}>
              </div>
              <div class="cf-field" style="margin-top:0">
                <label for="cert-until-d">Day</label>
                <input id="cert-until-d" class="cf-input" type="text" inputmode="numeric" value="${esc(c.untilD)}" placeholder="1–31"${state.copy ? " disabled" : ""}>
              </div>
            </div>
          </fieldset>
          <div class="cf-field">
            <label for="cert-num">Number <span class="soft">— if you know it</span></label>
            <input id="cert-num" class="cf-input" type="text" value="${esc(c.number)}" autocomplete="off" aria-describedby="cert-num-hint"${state.copy ? " disabled" : ""}>
            <span class="cf-hint" id="cert-num-hint">Kept private on this computer. Never shown in lists, messages or logs.</span>
          </div>
          <div class="cf-acts">
            <button type="submit" class="btn yes"${state.copy ? " disabled" : ""}>${state.certError ? "Try again" : "Save"}</button>
            <button type="button" class="btn" data-cert-cancel>Cancel</button>
          </div>
        </form>
      </section>`;
    }

    return `${head}${body}`;
  }

  function render(focusId) {
    const root = document.getElementById("page");
    const pageTitle = state.form === "say-where" ? "Say where"
      : state.form === "join" ? "These two are one"
      : "Type a certificate";

    root.innerHTML = `
      <div class="cf-head">
        <div>
          <p class="soft sm">Record · ${state.form === "cert" ? "Certificates" : "Skills"}</p>
          <h1>${esc(pageTitle)}</h1>
        </div>
      </div>
      ${copyBanner()}
      ${state.form === "say-where" ? renderSayWhere() : state.form === "join" ? renderJoin() : renderCert()}
      <p class="sr" aria-live="polite" id="forms-live"></p>
    `;

    bindEvents();
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) el.focus();
    }
  }

  function bindEvents() {
    const root = document.getElementById("page");

    /* Say where */
    const swSearch = document.getElementById("sw-search");
    if (swSearch) {
      swSearch.addEventListener("input", () => {
        state.swQuery = swSearch.value;
        render("sw-search");
        const next = document.getElementById("sw-search");
        if (next) next.setSelectionRange(next.value.length, next.value.length);
      });
    }
    root.querySelectorAll('input[name="sw-work"]').forEach((r) => {
      r.addEventListener("change", () => {
        state.swPick = r.value;
        state.swError = "";
        const btn = root.querySelector('#sw-form button[type="submit"]');
        if (btn && !state.copy) btn.disabled = false;
      });
    });
    const swForm = document.getElementById("sw-form");
    if (swForm) {
      swForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!state.swPick || state.copy) return;
        state.view = "saved";
        state.swError = "";
        render("sw-rcpt");
      });
    }
    root.querySelectorAll("[data-sw-undo]").forEach((b) => {
      b.addEventListener("click", () => {
        state.view = "undone";
        state.swPick = "";
        render("sw-undone");
      });
    });
    root.querySelectorAll("[data-sw-reopen], [data-sw-toggle]").forEach((b) => {
      b.addEventListener("click", () => {
        state.swClosed = false;
        state.view = "open";
        state.swPick = "";
        state.swError = "";
        render("sw-h");
      });
    });
    root.querySelectorAll("[data-sw-cancel]").forEach((b) => {
      b.addEventListener("click", () => {
        state.swClosed = true;
        render("open-say-where");
      });
    });

    /* Join */
    const joinSearch = document.getElementById("join-search");
    if (joinSearch) {
      joinSearch.addEventListener("input", () => {
        state.joinQuery = joinSearch.value;
        render("join-search");
        const next = document.getElementById("join-search");
        if (next) next.setSelectionRange(next.value.length, next.value.length);
      });
    }
    root.querySelectorAll("[data-join-pick]").forEach((b) => {
      b.addEventListener("click", () => {
        state.joinOther = b.dataset.joinPick;
        state.joinKeep = "";
        state.joinError = "";
        state.view = "compare";
        render("join-h");
      });
    });
    root.querySelectorAll('input[name="join-keep"]').forEach((r) => {
      r.addEventListener("change", () => {
        state.joinKeep = r.value;
        state.joinError = "";
        const btn = document.getElementById("join-submit");
        if (btn && !state.copy) btn.disabled = false;
      });
    });
    const joinForm = document.getElementById("join-form");
    if (joinForm) {
      joinForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!state.joinKeep || state.copy) return;
        state.view = "joined";
        state.joinError = "";
        render("join-rcpt");
      });
    }
    root.querySelectorAll("[data-join-undo]").forEach((b) => {
      b.addEventListener("click", () => {
        state.view = "undone";
        render("join-undone");
      });
    });
    root.querySelectorAll("[data-join-back]").forEach((b) => {
      b.addEventListener("click", () => {
        state.view = "choose";
        render("join-h");
      });
    });
    root.querySelectorAll("[data-join-reopen]").forEach((b) => {
      b.addEventListener("click", () => {
        state.view = "compare";
        state.joinKeep = "";
        state.joinError = "";
        render("join-h");
      });
    });
    root.querySelectorAll("[data-join-cancel]").forEach((b) => {
      b.addEventListener("click", () => {
        state.view = "choose";
        render("open-join");
      });
    });

    /* Certificate */
    const certForm = document.getElementById("cert-form");
    if (certForm) {
      const readFields = () => {
        state.cert.name = (document.getElementById("cert-name")?.value || "").trim();
        state.cert.issuer = (document.getElementById("cert-issuer")?.value || "").trim();
        state.cert.version = (document.getElementById("cert-version")?.value || "").trim();
        state.cert.fromY = (document.getElementById("cert-from-y")?.value || "").trim();
        state.cert.fromM = (document.getElementById("cert-from-m")?.value || "").trim();
        state.cert.fromD = (document.getElementById("cert-from-d")?.value || "").trim();
        state.cert.untilY = (document.getElementById("cert-until-y")?.value || "").trim();
        state.cert.untilM = (document.getElementById("cert-until-m")?.value || "").trim();
        state.cert.untilD = (document.getElementById("cert-until-d")?.value || "").trim();
        state.cert.number = (document.getElementById("cert-num")?.value || "").trim();
      };
      certForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (state.copy) return;
        readFields();
        if (!state.cert.name) {
          state.certError = "Type a name first. Nothing was saved.";
          state.certFieldErr = "name";
          state.view = "not-saved";
          render("cert-name");
          return;
        }
        if (state.cert.fromY && !/^\d{4}$/.test(state.cert.fromY)) {
          state.certError = "Check the year under From — use four digits, like 2011. Nothing was saved, and everything you typed is still here.";
          state.certFieldErr = "fromY";
          state.view = "not-saved";
          render("cert-from-y");
          return;
        }
        state.certError = "";
        state.certFieldErr = "";
        state.view = "saved";
        render("cert-rcpt");
      });
    }
    root.querySelectorAll("[data-cert-another]").forEach((b) => {
      b.addEventListener("click", () => {
        state.view = "year-only";
        render("cert-from-y");
      });
    });
    root.querySelectorAll("[data-cert-reopen], [data-cert-toggle]").forEach((b) => {
      b.addEventListener("click", () => {
        state.view = "empty";
        state.cert = { name: "", issuer: "", version: "", fromY: "", fromM: "", fromD: "", untilY: "", untilM: "", untilD: "", number: "" };
        state.certError = "";
        state.certFieldErr = "";
        render("cert-form-h");
      });
    });
    root.querySelectorAll("[data-cert-cancel]").forEach((b) => {
      b.addEventListener("click", () => {
        render("open-cert");
      });
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (state.form === "say-where" && !state.swClosed && (state.view === "open" || state.view === "open-many" || state.view === "not-saved")) {
      state.swClosed = true;
      render("open-say-where");
    } else if (state.form === "join" && (state.view === "compare" || state.view === "not-joined")) {
      state.view = "choose";
      render("open-join");
    }
  });

  render();
})();
