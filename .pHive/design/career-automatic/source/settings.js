// Settings -> Your records -> #automatic (rt-28b, Brief D).
// Reuses the approved Settings shell and groups from real-twin/source/settings.html.
// States: careful (default, on), wide (previewing +47 more before taking), off (with date), failed, copy.
(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const root = document.getElementById("page");
  const state = ask.get("state") || "careful";
  if (ask.get("text") === "200") document.documentElement.style.fontSize = "200%";

  const isCopy = state === "copy";
  let enabled = state !== "off";
  let activeLevel = state === "wide" ? "wide" : "careful";
  let pendingWide = state === "wide"; // Wide shows how many more it would take before anything is taken
  let saveError = state === "failed";
  let statusNote = "";

  const live = document.createElement("div");
  live.className = "vh";
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  document.body.append(live);
  const announce = (msg) => {
    live.textContent = "";
    requestAnimationFrame(() => (live.textContent = msg));
  };

  const G = {
    who: ["Who thinks", "Claude, on this computer"],
    you: ["You", "Your sides, how cards are shown"],
    see: ["Who may see it", "Other programs, devices, a public copy"],
    records: ["Your records", "Automatic acceptance, where they are, backups"],
    app: ["This app", "Light and dark, updates, the film"],
  };

  function renderLevel(key, data) {
    const selected = activeLevel === key;
    const isWide = key === "wide";
    const numText = isWide
      ? `Would take ${data.wouldTake} lines now`
      : `Would take ${data.wouldTake} lines now`;

    if (isCopy) {
      return `<div class="sw-level" role="region" aria-label="${esc(data.name)}">
        <div class="sw-level-top">
          <span class="sw-level-name">${esc(data.name)}${selected ? " (default)" : ""}</span>
          <span class="sw-level-num">${esc(numText)}</span>
        </div>
        <span class="sw-level-sent">${esc(data.sentence)}</span>
        ${isWide ? `<span class="sw-level-more">${data.moreThanCareful} more lines than careful</span>` : ""}
        <span class="sw-ex-h">Three examples from your papers</span>
        <ul class="sw-ex">${data.examples.map((ex) => `<li>${esc(ex)}</li>`).join("")}</ul>
      </div>`;
    }

    const badgeHtml = !enabled
      ? ""
      : pendingWide
        ? key === "careful"
          ? ' <span class="mark ok" style="margin-left:6px">In use</span>'
          : ' <span class="mark" style="margin-left:6px">Previewing</span>'
        : selected
          ? ' <span class="mark ok" style="margin-left:6px">In use</span>'
          : "";

    return `<button type="button" class="sw-level" role="radio" aria-checked="${selected}" data-level="${key}" ${!enabled ? 'aria-disabled="true"' : ""}>
      <span class="sw-level-top">
        <span class="sw-level-name">${esc(data.name)}${badgeHtml}</span>
        <span class="sw-level-num">${esc(numText)}</span>
      </span>
      <span class="sw-level-sent">${esc(data.sentence)}</span>
      ${isWide ? `<span class="sw-level-more">${data.moreThanCareful} more lines than careful</span>` : ""}
      <span class="sw-ex-h">Three examples from your papers</span>
      <ul class="sw-ex">${data.examples.map((ex) => `<li>${esc(ex)}</li>`).join("")}</ul>
    </button>`;
  }

  function renderAutomaticSection() {
    const S = AutoData.SETTINGS;
    return `<section id="automatic" aria-labelledby="automatic-h"${isCopy ? ' class="sw-readonly"' : ""}>
      <h2 id="automatic-h">Take in automatically</h2>
      <p>On by default at careful. When your sources agree, Sosia takes a line in without asking. None of it counts as your yes.</p>
      <div style="margin:6px 0 12px">${Marks.key(["auto"])}</div>

      ${
        isCopy
          ? `<p class="soft">Below is what careful and wide cover, with examples from your papers.</p>`
          : `<div class="sw-row">
              <div class="sw-copy">
                <b id="sw-label">Automatic acceptance is ${enabled ? "on" : "off"}</b>
                <small>${
                  enabled
                    ? "Runs a pass when turned on and after your papers are read."
                    : "Turn on to resume automatic passes."
                }</small>
              </div>
              <button type="button" class="sw-btn" role="switch" aria-checked="${enabled}" aria-labelledby="sw-label" data-toggle-auto>
                <span class="sw-track" aria-hidden="true"><span class="sw-thumb"></span></span>
                <span>${enabled ? "On" : "Off"}</span>
              </button>
            </div>`
      }

      ${
        !isCopy && !enabled
          ? `<div class="sw-off-note" role="status">
              <p><strong>Off since ${esc(S.offSince)}.</strong> Off stops new ones. What was taken in stays; undo it in the list.</p>
              <p><a class="lk" href="waiting.html?state=off">Open Taken in automatically</a></p>
            </div>`
          : !isCopy
            ? `<p class="soft sm">Off stops new ones. What was taken in stays; undo it in the list.</p>`
            : ""
      }

      ${
        saveError
          ? `<div class="auto-err mo-appear" role="alert">
              <div class="ae-title">${icon("cross")} <span>Sosia could not save this setting just now.</span></div>
              <p>Nothing was changed. The switch stays as before.</p>
              <button type="button" class="btn" data-retry-set>Try again</button>
            </div>`
          : ""
      }

      ${
        statusNote
          ? `<div class="auto-note mo-appear" role="status"><p>${esc(statusNote)}</p></div>`
          : ""
      }

      <div class="sw-levels" role="radiogroup" aria-label="How careful automatic acceptance should be">
        ${renderLevel("careful", S.careful)}
        ${renderLevel("wide", S.wide)}
      </div>

      ${
        !isCopy && enabled && pendingWide
          ? `<div class="sw-confirm mo-appear" role="region" aria-labelledby="wide-confirm-h">
              <h3 id="wide-confirm-h" style="margin-bottom:4px">Switch to wide?</h3>
              <p>Wide would take <strong>${S.wide.moreThanCareful} more lines</strong> now (${S.wide.wouldTake} total, up from ${S.careful.wouldTake} at careful). Nothing has been taken in at wide yet.</p>
              <div class="auto-acts">
                <button type="button" class="btn" data-cancel-wide>Stay on careful</button>
                <button type="button" class="btn tw" data-apply-wide>Use wide and run a pass</button>
              </div>
            </div>`
          : ""
      }

      <p class="sw-foot-note">Examples skip held papers. Disputed lines are never taken in automatically. <a class="lk" href="waiting.html">See what was taken in</a></p>
    </section>`;
  }

  function renderOtherRecords() {
    const ownBlock = isCopy
      ? ""
      : `<section>
          <h2>Your twin holds its own records</h2>
          <p>Since 30 December 2026.</p>
          <div class="box good">${icon("tick")} Every link was checked, and none is broken.</div>
        </section>`;

    const backupBlock = `<section>
      <h2>Back up and move</h2>
      <p>Everything your twin holds goes in one file, to keep or to open on another computer.</p>
      <div class="kv"><span>Last backup: today, 09:12</span>${isCopy ? "" : `<button type="button" class="btn">Back up now</button>`}</div>
    </section>`;

    return `${ownBlock}${backupBlock}`;
  }

  function render(focusSelector = null) {
    const phone = PHONE.matches;
    const groups = `<nav class="groups" aria-label="Settings">${Object.entries(G)
      .map(
        ([k, [n, about]]) =>
          `<a href="#/settings-${k}"${k === "records" ? ' aria-current="page"' : ""}><b>${esc(n)}</b><small>${esc(about)}</small></a>`
      )
      .join("")}</nav>`;

    const copyBanner = isCopy
      ? `<p class="auto-copy">It is a copy of what GigRadar holds. You can look at everything here; turning automatic acceptance on or off waits until your twin holds its own records. <a class="lk" href="#/own">Make it my own</a></p>`
      : "";

    const cols = `<div class="cols">${renderAutomaticSection()}<div class="stack" style="display:grid;gap:28px;align-content:start">${renderOtherRecords()}</div></div>`;

    root.innerHTML = phone
      ? `<a class="lk" href="#/settings">${icon("left")}Settings</a><h1>${esc(G.records[0])}</h1>${copyBanner}<div style="margin-top:14px">${cols}</div>`
      : `<h1>Settings</h1>${copyBanner}<div class="set">${groups}${cols}</div>`;

    if (focusSelector) {
      root.querySelector(focusSelector)?.focus({ preventScroll: true });
    }
  }

  root.addEventListener("click", (e) => {
    if (e.target.closest('a[href^="#/"]')) {
      e.preventDefault();
      return;
    }
    if (e.target.closest("[data-toggle-auto]")) {
      if (ask.has("fail")) {
        saveError = true;
        render("[data-retry-set]");
        return;
      }
      saveError = false;
      enabled = !enabled;
      pendingWide = false;
      statusNote = enabled
        ? `Turned on at ${activeLevel}. Running a pass on your papers.`
        : "";
      announce(enabled ? `Automatic acceptance turned on at ${activeLevel}.` : "Automatic acceptance turned off. What was taken in stays.");
      render("[data-toggle-auto]");
      return;
    }
    const lvlBtn = e.target.closest("[data-level]");
    if (lvlBtn) {
      if (!enabled) return;
      const picked = lvlBtn.dataset.level;
      saveError = false;
      activeLevel = picked;
      if (picked === "wide") {
        pendingWide = true;
        statusNote = "";
        announce(`Wide selected: would take ${AutoData.SETTINGS.wide.moreThanCareful} more lines than careful. Confirm below to run a pass.`);
      } else {
        pendingWide = false;
        statusNote = "Saved: careful. New passes will only take lines where at least two sources agree.";
        announce("Careful saved.");
      }
      render(`[data-level="${picked}"]`);
      return;
    }
    if (e.target.closest("[data-cancel-wide]")) {
      activeLevel = "careful";
      pendingWide = false;
      statusNote = "Stayed on careful. Nothing new was taken in.";
      announce(statusNote);
      render('[data-level="careful"]');
      return;
    }
    if (e.target.closest("[data-apply-wide]")) {
      pendingWide = false;
      statusNote = `Saved: wide. Running a pass for ${AutoData.SETTINGS.wide.moreThanCareful} more lines.`;
      announce(statusNote);
      render('[data-level="wide"]');
      return;
    }
    if (e.target.closest("[data-retry-set]")) {
      saveError = false;
      enabled = !enabled;
      statusNote = enabled ? "Turned on at careful." : "Turned off. What was taken in stays.";
      announce(statusNote);
      render("[data-toggle-auto]");
    }
  });

  render();
  document.fonts.ready.then(() => (document.body.dataset.ready = "1"));
})();
