// Waiting screen with two tabs: "For you" | "Taken in automatically" (rt-28a, Brief D).
// Supports all states: full (214 in 3 passes), few (<10 open), many (5 passes + Earlier passes),
// none, off, undone, again-left-out, kept-yes, undo-running, undo-stopped, undo-failed,
// one-source, undo-all-ask, copy, for-you.
(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const root = document.getElementById("page");
  const state = ask.get("state") || "full";
  if (ask.get("text") === "200") document.documentElement.style.fontSize = "200%";

  const isCopy = state === "copy";
  let activeTab = state === "for-you" ? "for-you" : "auto";
  let forYouView = ask.get("view") === "rows" ? "rows" : "cards";
  let kindFilter = "all";
  let showEarlier = false;
  let autoOff = state === "off";
  let undoAllAsked = state === "undo-all-ask";
  let undoAllDone = false;
  let keptReceipt = state === "kept-yes";
  let againReceipt = state === "again-left-out";
  let longUndoState = state === "undo-running" ? "running" : state === "undo-stopped" ? "stopped" : "idle";
  let longUndoDone = 400;
  const longUndoTotal = 1000;
  let failedLineId = state === "undo-failed" ? "l-print-orders" : null;
  let statusBanner = "";
  let liveMsg = "";

  // Build passes dataset per state
  let passes = [];
  let earlierPasses = [];
  let fewMode = false;
  if (state === "none") {
    passes = [];
  } else if (state === "few") {
    passes = AutoData.makeFewPasses();
    fewMode = true;
  } else if (state === "many") {
    const m = AutoData.makeManyPasses();
    passes = m.visible;
    earlierPasses = m.earlier;
  } else if (state === "undone") {
    passes = AutoData.makeFullPasses({ includeOneSource: true, includeUndone: true, includeHeldUndone: true });
  } else if (state === "kept-yes") {
    passes = AutoData.makeFullPasses({ includeOneSource: true, includeConfirmedSince: true });
    // Mark non-confirmed lines in Larkspur Maps as undone to reflect pass undo keeping owner yeses
    for (const l of passes[0].jobs[0].lines) {
      if (!l.confirmedSince) l.undone = true;
    }
  } else if (state === "one-source") {
    passes = AutoData.makeFullPasses({ includeOneSource: true });
    // Make two lines in Larkspur Maps rest on one source now
    passes[0].jobs[0].lines[3].oneSourceNow = true;
    passes[0].jobs[0].lines[3].sourcesCount = 1;
    passes[0].jobs[0].lines[3].sources = passes[0].jobs[0].lines[3].sources.slice(0, 1);
  } else {
    passes = AutoData.makeFullPasses({ includeOneSource: true });
  }

  // Picked job id (desktop right column) and open jobs set (mobile inline or few mode)
  let pickedJobId = passes[0]?.jobs[0]?.id ?? null;
  const preOpen = fewMode
    ? passes.flatMap((p) => p.jobs.map((j) => j.id))
    : ["undone", "undo-failed", "one-source", "kept-yes"].includes(state) && pickedJobId
      ? [pickedJobId]
      : [];
  const openJobs = new Set(preOpen);
  const openSources = new Set(state === "full" ? ["l-sr-dev"] : []);
  const undonePasses = new Set();

  // Polite live region
  const live = document.createElement("div");
  live.className = "vh";
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  document.body.append(live);
  const announce = (msg) => {
    liveMsg = msg;
    live.textContent = "";
    requestAnimationFrame(() => (live.textContent = msg));
  };

  // Paper drawer (source-open)
  let paperEl = null;
  let paperBack = null;
  function closePaper() {
    if (!paperEl) return;
    paperEl.remove();
    paperEl = null;
    paperBack?.focus({ preventScroll: true });
    paperBack = null;
  }
  function openPaper(paperId, trigger) {
    closePaper();
    const p = AutoData.PAPERS[paperId];
    if (!p) return;
    paperBack = trigger;
    paperEl = document.createElement("aside");
    paperEl.className = "paper mo-source";
    paperEl.setAttribute("aria-label", p.title);
    paperEl.innerHTML = `<div class="hd">
        <div>
          <h2 id="paper-h" tabindex="-1">${esc(p.title)}</h2>
          <p class="soft sm">${esc(p.place)}</p>
        </div>
        <button type="button" class="btn" data-close-paper>Close</button>
      </div>
      <div class="paper-text">
        <i></i>
        <p class="paper-w">${esc(p.before)}</p>
        <p class="paper-w"><mark class="mo-exact">${esc(p.exact)}</mark></p>
        <p class="paper-w">${esc(p.after)}</p>
        <i></i>
      </div>`;
    paperEl.querySelector("[data-close-paper]").addEventListener("click", closePaper);
    document.body.append(paperEl);
    paperEl.querySelector("#paper-h").focus({ preventScroll: true });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && paperEl) {
      e.preventDefault();
      closePaper();
    }
  });

  const allVisiblePasses = () => (showEarlier ? [...passes, ...earlierPasses] : passes);
  const findJob = (jobId) => {
    for (const p of allVisiblePasses()) {
      for (const j of p.jobs) {
        if (j.id === jobId) return { pass: p, job: j };
      }
    }
    return null;
  };
  const totalLinesCount = () => allVisiblePasses().reduce((n, p) => n + p.total, 0);

  function renderQuote(s) {
    const idx = s.quote.indexOf(s.mark);
    if (idx < 0) return esc(s.quote);
    return `${esc(s.quote.slice(0, idx))}<mark>${esc(s.mark)}</mark>${esc(s.quote.slice(idx + s.mark.length))}`;
  }

  function renderLine(line, jobId) {
    if (line.heldHidden) {
      return `<li class="auto-line is-undone" data-line="${esc(line.id)}">
        <div class="auto-line-row">
          <div class="auto-line-main">
            <div class="auto-line-claim">
              <span class="auto-line-held">A line from a held source</span>
            </div>
            <span class="auto-line-undone-note">Undone. Its paper is held, so its name is not shown.</span>
          </div>
          ${isCopy ? "" : `<div class="auto-line-act"><button type="button" class="btn" data-take-again-line="${esc(line.id)}" data-job="${esc(jobId)}">Take it in again</button></div>`}
        </div>
      </li>`;
    }

    const srcOpen = openSources.has(line.id);
    const isFailed = failedLineId === line.id;
    const isUndone = !!line.undone;
    const isKept = !!line.confirmedSince && keptReceipt;

    return `<li class="auto-line${isUndone ? " is-undone" : ""}" data-line="${esc(line.id)}">
      <div class="auto-line-row">
        <div class="auto-line-main">
          <div class="auto-line-claim">
            <span class="auto-line-title">${esc(line.text)}</span>
            <span class="auto-line-kind">${esc(line.kindLabel)}</span>
          </div>
          ${line.when ? `<span class="auto-line-when">${esc(line.when)}</span>` : ""}
          ${line.oneSourceNow && !isUndone ? `<span class="auto-line-one">rests on one source now</span>` : ""}
          ${isKept ? `<span class="auto-line-kept">Kept: confirmed by you since</span>` : ""}
          ${isUndone ? `<span class="auto-line-undone-note">Undone.</span>` : ""}
          <div class="auto-line-meta">
            ${isKept ? `<span class="mk-plain">Yes</span>` : isUndone ? "" : Marks.mark("auto")}
            <button type="button" class="auto-line-srcbtn" data-toggle-src="${esc(line.id)}" aria-expanded="${srcOpen}">
              ${line.sourcesCount === 1 ? "1 source" : `${line.sourcesCount} sources`}
            </button>
          </div>
        </div>
        ${
          isCopy || isKept
            ? ""
            : `<div class="auto-line-act">
                ${
                  isUndone
                    ? `<button type="button" class="btn" data-take-again-line="${esc(line.id)}" data-job="${esc(jobId)}">Take it in again</button>`
                    : `<button type="button" class="btn" data-undo-line="${esc(line.id)}" data-job="${esc(jobId)}" aria-label="Undo ${esc(line.text)}">Undo</button>`
                }
              </div>`
        }
      </div>
      ${
        isFailed
          ? `<div class="auto-err mo-appear" role="alert">
              <div class="ae-title">${icon("cross")} <span>Sosia could not undo this line just now.</span></div>
              <p>Nothing was changed. The line is as before.</p>
              <button type="button" class="btn" data-retry-line="${esc(line.id)}" data-job="${esc(jobId)}">Try again</button>
            </div>`
          : ""
      }
      ${
        srcOpen && line.sources.length
          ? `<ul class="auto-srcs mo-appear" aria-label="Sources for ${esc(line.text)}">
              ${line.sources
                .map(
                  (s) => `<li>
                    <div class="sm"><strong>${esc(s.title)}</strong> <span class="soft">· ${esc(s.place)}</span></div>
                    <blockquote>“${renderQuote(s)}”</blockquote>
                    <button type="button" class="as-paper" data-open-paper="${esc(s.paperId)}">Open the paper, ${esc(s.title)}, ${esc(s.place)}</button>
                  </li>`
                )
                .join("")}
            </ul>`
          : ""
      }
    </li>`;
  }

  function renderJobLinesBlock(pass, job, { inline = false } = {}) {
    const filtered = kindFilter === "all" ? job.lines : job.lines.filter((l) => l.kind === kindFilter);
    const allUndone = job.lines.length > 0 && job.lines.every((l) => l.undone || l.confirmedSince);
    const moreInJob = Math.max(0, job.count - job.lines.length);
    const head = `<div class="auto-detail-head">
        <div>
          <h3 id="job-h-${esc(job.id)}" tabindex="-1">${esc(job.name)}</h3>
          <p class="auto-detail-meta">${esc(pass.title)} · ${esc(pass.date)} · ${job.count} lines · at least ${job.minSources} sources each</p>
        </div>
        ${
          isCopy
            ? ""
            : `<div class="auto-detail-acts">
                ${
                  allUndone
                    ? `<button type="button" class="btn" data-take-again-job="${esc(job.id)}">Take this job in again</button>`
                    : `<button type="button" class="btn" data-undo-job="${esc(job.id)}">Undo this job</button>`
                }
              </div>`
        }
      </div>`;

    const listHtml = filtered.length
      ? `<ul class="auto-lines">${filtered.map((l) => renderLine(l, job.id)).join("")}</ul>`
      : `<p class="soft" style="margin-top:12px">No lines of this kind in ${esc(job.name)} for ${esc(pass.title)}.</p>`;

    const pageNote =
      moreInJob > 0 && kindFilter === "all"
        ? `<p class="soft sm" style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line)">Showing ${job.lines.length} of ${job.count} lines in ${esc(job.name)} (read in pages of 50).</p>`
        : "";

    if (inline) {
      return `<div class="auto-inline-lines mo-appear" data-inline-for="${esc(job.id)}">${head}${listHtml}${pageNote}</div>`;
    }
    return `<section class="auto-detail" aria-labelledby="job-h-${esc(job.id)}">${head}${listHtml}${pageNote}</section>`;
  }

  function renderForYouTab() {
    return `<div role="tabpanel" id="panel-for-you" aria-labelledby="tab-for-you">
      <div class="fy-bar">
        <p class="soft">Everything here waits for your own yes. Automatic passes never count here.</p>
        <div class="tabs" role="group" aria-label="Show as">
          <button type="button" data-fy-view="cards" aria-pressed="${forYouView === "cards"}"><span class="w" data-w="Cards">Cards</span></button>
          <button type="button" data-fy-view="rows" aria-pressed="${forYouView === "rows"}"><span class="w" data-w="Rows">Rows</span></button>
        </div>
      </div>
      ${
        forYouView === "cards"
          ? `<article class="fy-card">
              <h3>Larkspur Maps</h3>
              <p class="fy-meta">Job card · 4 lines waiting · 1 question where sources disagree</p>
              <p>Review undisputed lines and pick which start year is right (2018 or 2019).</p>
              ${
                isCopy
                  ? ""
                  : `<div class="fy-acts" style="margin-top:12px"><button type="button" class="btn yes">Open card</button></div>`
              }
            </article>
            <article class="fy-card">
              <h3>Corrigan &amp; Vale Print</h3>
              <p class="fy-meta">Job card · 2 lines waiting</p>
              <p>Production engineer and Press tools wait for your yes.</p>
              ${
                isCopy
                  ? ""
                  : `<div class="fy-acts" style="margin-top:12px"><button type="button" class="btn yes">Open card</button></div>`
              }
            </article>`
          : `<ul class="fy-rows">
              <li>
                <div class="fy-rtext"><b>Wheel truing</b><small>Certificate, 2017 · from your profile on LinkedIn</small></div>
                ${isCopy ? "" : `<span class="auto-acts"><button type="button" class="btn yes">Yes</button><button type="button" class="btn">No</button></span>`}
              </li>
              <li>
                <div class="fy-rtext"><b>Lathe safety</b><small>Certificate, no date · from old-resume.pdf</small></div>
                ${isCopy ? "" : `<span class="auto-acts"><button type="button" class="btn yes">Yes</button><button type="button" class="btn">No</button></span>`}
              </li>
              <li>
                <div class="fy-rtext"><b>Stock planning</b><small>Suggested skill · from order-book-notes.md</small></div>
                ${isCopy ? "" : `<span class="auto-acts"><button type="button" class="btn yes">Yes</button><button type="button" class="btn">No</button></span>`}
              </li>
            </ul>`
      }
    </div>`;
  }

  function renderAutoTab() {
    const narrow = matchMedia("(max-width: 1099px)").matches;
    const total = totalLinesCount();

    if (state === "none") {
      return `<div role="tabpanel" id="panel-auto" aria-labelledby="tab-auto">
        <section class="auto-empty" aria-labelledby="auto-empty-h">
          <h2 id="auto-empty-h">Nothing taken in yet</h2>
          <p>Nothing taken in yet. It starts after your papers are read.</p>
          <p class="soft">When your sources agree, lines taken in automatically appear here so you can inspect or undo them at any time. None of it counts as your yes.</p>
          ${isCopy ? "" : `<p style="margin-top:14px"><a class="btn" href="settings.html#automatic">Automatic acceptance settings</a></p>`}
        </section>
      </div>`;
    }

    const visPasses = allVisiblePasses();
    const picked = findJob(pickedJobId) ?? (visPasses[0]?.jobs[0] ? { pass: visPasses[0], job: visPasses[0].jobs[0] } : null);

    const offBanner = autoOff
      ? `<div class="auto-note is-off" role="status">
          <p><strong>Off since ${esc(AutoData.SETTINGS.offSince)}.</strong> New lines are not taken in automatically. What was taken in stays; undo anything below.</p>
          ${
            isCopy
              ? ""
              : `<div class="auto-acts"><button type="button" class="btn" data-turn-on>Turn on</button><a class="lk" href="settings.html?state=off#automatic">Settings</a></div>`
          }
        </div>`
      : "";

    const undoAllBox =
      undoAllAsked && !isCopy
        ? `<div class="auto-ask mo-appear" role="region" aria-labelledby="undo-all-h">
            <h3 id="undo-all-h" tabindex="-1">Undo all ${total} lines taken in automatically?</h3>
            <p>Lines you confirmed yourself since then stay on file. Everything else goes back to waiting, and you can still take it in again from here.</p>
            <div class="auto-acts">
              <button type="button" class="btn" data-cancel-undo-all>Cancel</button>
              <button type="button" class="btn" data-confirm-undo-all>Undo all ${total} lines</button>
            </div>
          </div>`
        : "";

    const longUndoBox =
      longUndoState === "running"
        ? `<section class="auto-steps mo-appear" role="status" aria-labelledby="steps-h">
            <h3 id="steps-h" tabindex="-1">Undoing ${longUndoDone} of ${longUndoTotal.toLocaleString("en-US")} lines</h3>
            <p class="as-lead">Working in steps of 50 so nothing is left half undone. You can stop at any time.</p>
            <div class="auto-bar-wrap" aria-hidden="true"><div class="auto-bar-fill" style="--mo-done:${Math.floor((longUndoDone / longUndoTotal) * 100)}%"></div></div>
            <progress class="vh" max="${longUndoTotal}" value="${longUndoDone}">Undone ${longUndoDone} of ${longUndoTotal} lines</progress>
            <div class="auto-acts">
              <button type="button" class="btn" data-stop-long-undo>Stop</button>
            </div>
          </section>`
        : longUndoState === "stopped"
          ? `<section class="auto-steps is-stopped mo-appear" role="status" aria-labelledby="steps-h">
              <h3 id="steps-h" tabindex="-1">Undo stopped half way: ${longUndoDone} of ${longUndoTotal.toLocaleString("en-US")} lines undone</h3>
              <p class="as-lead">${longUndoDone} lines are undone. The other ${longUndoTotal - longUndoDone} are as before. Nothing was left half undone.</p>
              <div class="auto-bar-wrap" aria-hidden="true"><div class="auto-bar-fill" style="--mo-done:${Math.floor((longUndoDone / longUndoTotal) * 100)}%"></div></div>
              <progress class="vh" max="${longUndoTotal}" value="${longUndoDone}">Stopped at ${longUndoDone} of ${longUndoTotal} lines</progress>
              <div class="auto-acts">
                <button type="button" class="btn" data-go-on-undo>Go on with the remaining ${longUndoTotal - longUndoDone}</button>
                <button type="button" class="btn" data-take-again-400>Take the ${longUndoDone} in again</button>
              </div>
            </section>`
          : "";

    const keptBox = keptReceipt
      ? `<section class="auto-receipt mo-appear" role="status" aria-labelledby="kept-h">
          <h3 id="kept-h" tabindex="-1">206 lines undone. 8 lines stayed because you confirmed them since.</h3>
          <p>Automatic undo never takes back what you gave your own yes to, or what you edited.</p>
          <ul class="auto-list" aria-label="Lines kept because confirmed by you">
            <li>
              <div class="al-main"><span class="al-name">Senior software developer at Larkspur Maps</span><span class="al-detail">Jun 2014 to Feb 2018</span></div>
              <span class="auto-reason">confirmed by you</span>
            </li>
            <li>
              <div class="al-main"><span class="al-name">TypeScript at Larkspur Maps</span><span class="al-detail">2014 to 2018</span></div>
              <span class="auto-reason">confirmed by you</span>
            </li>
            <li>
              <div class="al-main"><span class="al-name">6 more lines across 3 jobs</span><span class="al-detail">Confirmed or edited by you after the pass</span></div>
              <span class="auto-reason">confirmed by you</span>
            </li>
          </ul>
          ${isCopy ? "" : `<div class="auto-acts"><button type="button" class="btn" data-take-again-kept>Take the 206 in again</button></div>`}
        </section>`
      : "";

    const againBox = againReceipt
      ? `<section class="auto-receipt mo-appear" role="status" aria-labelledby="again-h">
          <h3 id="again-h" tabindex="-1">7 of 11 lines were taken in again. 4 were left out.</h3>
          <p>Each line was checked again before coming back. Nothing that is held, forgotten, refused, or rests on one source was taken in.</p>
          <ul class="auto-list" aria-label="Lines left out">
            ${AutoData.LEFT_OUT.map((item) =>
              item.name
                ? `<li>
                    <div class="al-main"><span class="al-name">${esc(item.name)}</span><span class="al-detail">${esc(item.detail)}</span></div>
                    <span class="auto-reason">${esc(item.why)}</span>
                  </li>`
                : `<li>
                    <div class="al-main"><span class="al-name">Held</span><span class="al-detail">A line from a held source — name not shown.</span></div>
                    <span class="auto-reason">${esc(item.why)}</span>
                  </li>`
            ).join("")}
          </ul>
        </section>`
      : "";

    const statusBox = statusBanner
      ? `<div class="auto-note mo-appear" role="status"><p>${esc(statusBanner)}</p></div>`
      : "";

    const passesHtml = `<div class="auto-passes">
      ${visPasses
        .map((pass) => {
          const passUndone = undonePasses.has(pass.id);
          return `<section class="auto-pass" aria-labelledby="pass-h-${esc(pass.id)}">
            <div class="auto-pass-head">
              <h2 id="pass-h-${esc(pass.id)}">${esc(pass.title)}</h2>
              <span class="auto-pass-meta">${esc(pass.date)} · ${esc(pass.level)} · ${pass.total} lines</span>
            </div>
            <ul class="auto-jobs">
              ${pass.jobs
                .map((job) => {
                  const isPicked = !narrow && !fewMode && picked?.job.id === job.id;
                  const isOpen = (narrow || fewMode) && openJobs.has(job.id);
                  const closedSummary = `${job.name}, ${job.count} lines, at least ${job.minSources} sources each`;
                  return `<li class="auto-job">
                    <button type="button" class="auto-job-btn" data-job-pick="${esc(job.id)}" ${
                      !narrow && !fewMode ? `aria-current="${isPicked}"` : `aria-expanded="${isOpen}"`
                    } aria-label="${esc(closedSummary)}">
                      <span class="auto-job-text">
                        <span class="auto-job-name">${esc(job.name)}</span>
                        <span class="auto-job-sub">${job.count} lines · at least ${job.minSources} sources each</span>
                      </span>
                      <span class="auto-job-chev" aria-hidden="true">${icon("open")}</span>
                    </button>
                    ${isOpen ? renderJobLinesBlock(pass, job, { inline: true }) : ""}
                  </li>`;
                })
                .join("")}
            </ul>
            ${
              isCopy
                ? ""
                : `<div class="auto-pass-foot">
                    <span class="soft sm">${passUndone ? "This pass was undone." : `${pass.jobs.length} ${pass.jobs.length === 1 ? "job" : "jobs"}`}</span>
                    ${
                      passUndone
                        ? `<button type="button" class="lk" data-take-again-pass="${esc(pass.id)}">Take this pass in again</button>`
                        : `<button type="button" class="lk" data-undo-pass="${esc(pass.id)}">Undo this pass</button>`
                    }
                  </div>`
            }
          </section>`;
        })
        .join("")}
      ${
        earlierPasses.length && !showEarlier
          ? `<div class="auto-earlier"><button type="button" class="btn" data-show-earlier>Earlier passes (${earlierPasses.length} more)</button></div>`
          : ""
      }
    </div>`;

    const rightColumn =
      !narrow && !fewMode && picked ? renderJobLinesBlock(picked.pass, picked.job, { inline: false }) : "";

    return `<div role="tabpanel" id="panel-auto" aria-labelledby="tab-auto">
      <div class="auto-top">
        <div class="auto-top-text">
          <p class="soft">A quiet record of what Sosia took in because your sources agree. Nothing here asks for your yes, and nothing here counts as your yes.</p>
          ${Marks.key(["auto"])}
        </div>
        ${
          isCopy
            ? ""
            : `<div class="auto-top-acts">
                <a class="lk" href="settings.html#automatic">Settings</a>
                ${undoAllDone ? `<button type="button" class="btn" data-take-again-all>Take all in again</button>` : `<button type="button" class="btn" data-undo-all>Undo all</button>`}
              </div>`
        }
      </div>
      ${offBanner}
      <div class="auto-disputed">
        ${Marks.mark("conflict", { alone: true, quiet: true })}
        <span>3 lines were left for you, because sources disagree.</span>
        <button type="button" class="lk" data-jump-for-you>Look in For you</button>
      </div>
      ${undoAllBox}
      ${longUndoBox}
      ${keptBox}
      ${againBox}
      ${statusBox}
      <div class="auto-filters" role="group" aria-label="Filter by kind">
        <span class="fl-label">Show:</span>
        ${AutoData.KINDS.map(
          ([k, label]) => `<button type="button" data-kind="${esc(k)}" aria-pressed="${kindFilter === k}">${esc(label)}</button>`
        ).join("")}
      </div>
      ${
        fewMode
          ? passesHtml
          : `<div class="auto-grid">${passesHtml}${rightColumn}</div>`
      }
    </div>`;
  }

  function render(focusSelector = null) {
    root.innerHTML = `<div class="wait-head">
        <div>
          <h1>Waiting</h1>
          <p class="wait-sub">${activeTab === "for-you" ? "What waits for your own yes." : "What Sosia took in automatically, by pass and job."}</p>
        </div>
      </div>
      ${
        isCopy
          ? `<p class="auto-copy">It is a copy of what GigRadar holds. You can look at everything here and open every source; undoing or changing automatic acceptance waits until your twin holds its own records. <a class="lk" href="#/own">Make it my own</a></p>`
          : ""
      }
      <div class="wait-tabs" role="tablist" aria-label="Waiting sections">
        <button type="button" class="wait-tab" role="tab" id="tab-for-you" aria-controls="panel-for-you" aria-selected="${activeTab === "for-you"}" tabindex="${activeTab === "for-you" ? "0" : "-1"}" data-tab="for-you">
          <span>For you</span>
          <span class="count"><span aria-hidden="true">6</span><span class="vh">, 6 waiting for your yes</span></span>
        </button>
        <button type="button" class="wait-tab" role="tab" id="tab-auto" aria-controls="panel-auto" aria-selected="${activeTab === "auto"}" tabindex="${activeTab === "auto" ? "0" : "-1"}" data-tab="auto">
          <span>Taken in automatically</span>
        </button>
      </div>
      ${activeTab === "for-you" ? renderForYouTab() : renderAutoTab()}`;

    if (focusSelector) {
      const el = root.querySelector(focusSelector);
      el?.focus({ preventScroll: true });
    }
  }

  // Event delegation
  root.addEventListener("click", (e) => {
    if (e.target.closest('a[href^="#/"]')) {
      e.preventDefault();
      return;
    }
    const tabBtn = e.target.closest("[data-tab]");
    if (tabBtn) {
      activeTab = tabBtn.dataset.tab;
      render(`[data-tab="${activeTab}"]`);
      return;
    }
    if (e.target.closest("[data-jump-for-you]")) {
      activeTab = "for-you";
      render('[data-tab="for-you"]');
      return;
    }
    const fyBtn = e.target.closest("[data-fy-view]");
    if (fyBtn) {
      forYouView = fyBtn.dataset.fyView;
      render(`[data-fy-view="${forYouView}"]`);
      return;
    }
    const kindBtn = e.target.closest("[data-kind]");
    if (kindBtn) {
      kindFilter = kindBtn.dataset.kind;
      render(`[data-kind="${kindFilter}"]`);
      return;
    }
    const jobBtn = e.target.closest("[data-job-pick]");
    if (jobBtn) {
      const id = jobBtn.dataset.jobPick;
      const narrow = matchMedia("(max-width: 1099px)").matches;
      if (narrow || fewMode) {
        if (openJobs.has(id)) openJobs.delete(id);
        else openJobs.add(id);
        render(`[data-job-pick="${id}"]`);
      } else {
        pickedJobId = id;
        render(`#job-h-${id}`);
      }
      return;
    }
    const srcBtn = e.target.closest("[data-toggle-src]");
    if (srcBtn) {
      const id = srcBtn.dataset.toggleSrc;
      if (openSources.has(id)) openSources.delete(id);
      else openSources.add(id);
      render(`[data-toggle-src="${id}"]`);
      return;
    }
    const paperBtn = e.target.closest("[data-open-paper]");
    if (paperBtn) {
      openPaper(paperBtn.dataset.openPaper, paperBtn);
      return;
    }
    const undoLineBtn = e.target.closest("[data-undo-line]");
    if (undoLineBtn) {
      const id = undoLineBtn.dataset.undoLine;
      const found = findJob(undoLineBtn.dataset.job);
      const line = found?.job.lines.find((l) => l.id === id);
      if (line) {
        if (ask.has("fail")) {
          failedLineId = id;
          render(`[data-retry-line="${id}"]`);
          return;
        }
        failedLineId = null;
        line.undone = true;
        announce(`Undone: ${line.text}. You can take it in again.`);
        render(`[data-take-again-line="${id}"]`);
      }
      return;
    }
    const retryBtn = e.target.closest("[data-retry-line]");
    if (retryBtn) {
      const id = retryBtn.dataset.retryLine;
      const found = findJob(retryBtn.dataset.job);
      const line = found?.job.lines.find((l) => l.id === id);
      if (line) {
        failedLineId = null;
        line.undone = true;
        announce(`Undone: ${line.text}.`);
        render(`[data-take-again-line="${id}"]`);
      }
      return;
    }
    const againLineBtn = e.target.closest("[data-take-again-line]");
    if (againLineBtn) {
      const id = againLineBtn.dataset.takeAgainLine;
      const found = findJob(againLineBtn.dataset.job);
      const line = found?.job.lines.find((l) => l.id === id);
      if (line) {
        if (line.heldHidden) {
          againReceipt = true;
          announce("That line was left out because its paper is held.");
          render("#again-h");
          return;
        }
        line.undone = false;
        announce(`Taken in again: ${line.text}.`);
        render(`[data-undo-line="${id}"]`);
      }
      return;
    }
    const undoJobBtn = e.target.closest("[data-undo-job]");
    if (undoJobBtn) {
      const found = findJob(undoJobBtn.dataset.undoJob);
      if (found) {
        let count = 0;
        for (const l of found.job.lines) {
          if (!l.confirmedSince && !l.undone) {
            l.undone = true;
            count++;
          }
        }
        announce(`Undone ${count} lines in ${found.job.name}.`);
        render(`[data-take-again-job="${found.job.id}"]`);
      }
      return;
    }
    const againJobBtn = e.target.closest("[data-take-again-job]");
    if (againJobBtn) {
      const found = findJob(againJobBtn.dataset.takeAgainJob);
      if (found) {
        for (const l of found.job.lines) {
          if (!l.heldHidden) l.undone = false;
        }
        announce(`Taken ${found.job.name} in again.`);
        render(`[data-undo-job="${found.job.id}"]`);
      }
      return;
    }
    const undoPassBtn = e.target.closest("[data-undo-pass]");
    if (undoPassBtn) {
      const passId = undoPassBtn.dataset.undoPass;
      undonePasses.add(passId);
      const pass = allVisiblePasses().find((p) => p.id === passId);
      if (pass) {
        for (const j of pass.jobs) for (const l of j.lines) if (!l.confirmedSince) l.undone = true;
      }
      announce(`Undone ${pass?.title ?? "pass"}.`);
      render(`[data-take-again-pass="${passId}"]`);
      return;
    }
    const againPassBtn = e.target.closest("[data-take-again-pass]");
    if (againPassBtn) {
      const passId = againPassBtn.dataset.takeAgainPass;
      undonePasses.delete(passId);
      const pass = allVisiblePasses().find((p) => p.id === passId);
      if (pass) {
        for (const j of pass.jobs) for (const l of j.lines) if (!l.heldHidden) l.undone = false;
      }
      againReceipt = true;
      announce("7 of 11 lines were taken in again. 4 were left out.");
      render("#again-h");
      return;
    }
    if (e.target.closest("[data-undo-all]")) {
      undoAllAsked = true;
      render("[data-cancel-undo-all]");
      return;
    }
    if (e.target.closest("[data-cancel-undo-all]")) {
      undoAllAsked = false;
      render("[data-undo-all]");
      return;
    }
    if (e.target.closest("[data-confirm-undo-all]")) {
      undoAllAsked = false;
      undoAllDone = true;
      keptReceipt = true;
      for (const p of allVisiblePasses()) {
        undonePasses.add(p.id);
        for (const j of p.jobs) for (const l of j.lines) if (!l.confirmedSince) l.undone = true;
      }
      announce("206 lines undone. 8 lines stayed because you confirmed them since.");
      render("#kept-h");
      return;
    }
    if (e.target.closest("[data-take-again-all]") || e.target.closest("[data-take-again-kept]")) {
      undoAllDone = false;
      keptReceipt = false;
      againReceipt = true;
      undonePasses.clear();
      for (const p of allVisiblePasses()) for (const j of p.jobs) for (const l of j.lines) if (!l.heldHidden) l.undone = false;
      announce("7 of 11 lines were taken in again. 4 were left out.");
      render("#again-h");
      return;
    }
    if (e.target.closest("[data-stop-long-undo]")) {
      longUndoState = "stopped";
      announce(`Undo stopped after ${longUndoDone} of ${longUndoTotal} lines.`);
      render("[data-go-on-undo]");
      return;
    }
    if (e.target.closest("[data-go-on-undo]")) {
      longUndoDone = longUndoTotal;
      longUndoState = "idle";
      statusBanner = `All ${longUndoTotal.toLocaleString("en-US")} lines are undone. You can take them in again from the passes below.`;
      announce(statusBanner);
      render(".auto-note");
      return;
    }
    if (e.target.closest("[data-take-again-400]")) {
      longUndoState = "idle";
      statusBanner = `The ${longUndoDone} undone lines were taken in again.`;
      announce(statusBanner);
      render(".auto-note");
      return;
    }
    if (e.target.closest("[data-turn-on]")) {
      autoOff = false;
      statusBanner = "Automatic acceptance is on at careful. A pass runs after your papers are read.";
      announce(statusBanner);
      render(".auto-note");
      return;
    }
    if (e.target.closest("[data-show-earlier]")) {
      showEarlier = true;
      announce(`Showing ${earlierPasses.length} earlier passes.`);
      render(`#pass-h-${earlierPasses[0].id}`);
      return;
    }
  });

  // Keyboard support: ArrowLeft / ArrowRight on tablist; Escape closes inline job on narrow or Undo all ask
  root.addEventListener("keydown", (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab && (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End")) {
      e.preventDefault();
      activeTab = activeTab === "for-you" ? "auto" : "for-you";
      render(`[data-tab="${activeTab}"]`);
      return;
    }
    if (e.key === "Escape") {
      if (undoAllAsked && e.target.closest(".auto-ask")) {
        e.preventDefault();
        undoAllAsked = false;
        render("[data-undo-all]");
        return;
      }
      const inlineBox = e.target.closest(".auto-inline-lines");
      if (inlineBox) {
        e.preventDefault();
        const id = inlineBox.dataset.inlineFor;
        openJobs.delete(id);
        render(`[data-job-pick="${id}"]`);
      }
    }
  });

  render();
  document.fonts.ready.then(() => (document.body.dataset.ready = "1"));
})();
