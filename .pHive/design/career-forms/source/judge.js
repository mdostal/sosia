/* Judging what was taken in automatically (rt-86). */
(function () {
  "use strict";

  const qs = new URLSearchParams(location.search);
  const initialState = qs.get("state") || "line";
  const initialCopy = qs.get("copy") === "1";

  const REASONS = [
    { id: "wrong_date", label: "Wrong date" },
    { id: "wrong_employer", label: "Wrong employer" },
    { id: "not_me", label: "Not me" },
    { id: "doubled", label: "Doubled" },
    { id: "says_too_much", label: "Says too much" },
    { id: "other", label: "Other" },
  ];

  const HAND = [
    {
      id: "l-1",
      kind: "Skill tie",
      claim: "Press tools was used at Larkspur Maps",
      detail: "2012 to 2018 · taken in at careful in pass 3",
      changedByOwner: false,
      sources: [
        { id: "s-1", title: "CV 2024.pdf — page 2", quote: "“Maintained Press tools and plate calibration for Larkspur Maps from 2012 to 2018.”" },
        { id: "s-2", title: "Larkspur annual review 2017.pdf — page 1", quote: "“Owned Press tools setup across the cartography press room.”" },
      ],
    },
    {
      id: "l-2",
      kind: "Project",
      claim: "Print orders at Hollowbrook Millwork (2022 to 2024)",
      detail: "Taken in at careful in pass 3",
      changedByOwner: true,
      changedNote: "You changed its year to 2021–2024 on 31 December 2026.",
      sources: [
        { id: "s-3", title: "Hollowbrook shop notes 2023.txt", quote: "“Print orders cut turnaround from four days to two.”" },
        { id: "s-4", title: "CV 2024.pdf — page 1", quote: "“Built Print orders scheduling sheet for Hollowbrook Millwork.”" },
      ],
    },
    {
      id: "l-3",
      kind: "Tool tie",
      claim: "Orderbase was used at Bramblewick Cycles",
      detail: "2018 to 2021 · taken in at careful in pass 3",
      changedByOwner: false,
      sources: [
        { id: "s-5", title: "Bramblewick handover.md", quote: "“Frame orders tracked in Orderbase through 2021.”" },
      ],
    },
    {
      id: "l-4",
      kind: "Certificate",
      claim: "Brazing level 2 — Guild of Small Forges (2019)",
      detail: "Taken in at careful in pass 2",
      changedByOwner: false,
      sources: [
        { id: "s-6", title: "Guild of Small Forges certificate.pdf", quote: "“Awarded Brazing level 2, May 2019.”" },
      ],
    },
    {
      id: "l-5",
      kind: "Role",
      claim: "Frame builder at Bramblewick Cycles (2018 to 2021)",
      detail: "Taken in at careful in pass 2",
      changedByOwner: false,
      sources: [
        { id: "s-7", title: "CV 2024.pdf — page 1", quote: "“Frame builder, Bramblewick Cycles, 2018–2021.”" },
      ],
    },
  ];

  const state = {
    view: initialState, // line | wrong | changed | tally | few | none | not-saved | later
    copy: initialCopy,
    idx: initialState === "changed" ? 1 : 0,
    openSrc: {},
    pickedReason: initialState === "wrong" ? "wrong_date" : "",
    rightCount: initialState === "tally" ? 18 : 3,
    wrongCount: initialState === "tally" ? 2 : (initialState === "wrong" || initialState === "changed") ? 1 : 0,
    notSureCount: 0,
    laterCount: initialState === "later" ? 1 : 0,
    lastAction: initialState === "later"
      ? "Put aside for later. It stays unrated and comes back in the next hand."
      : initialState === "wrong"
        ? "Taken out."
        : initialState === "changed"
          ? "Kept as you changed it."
          : "",
    lastRated: initialState === "wrong"
      ? { item: HAND[0], rating: "wrong", kept: false }
      : initialState === "changed"
        ? { item: HAND[1], rating: "wrong", kept: true }
        : null,
    error: initialState === "not-saved"
      ? "Could not save that rating. Nothing changed on your twin."
      : "",
    recent: [
      { claim: "Wheel truing at Bramblewick Cycles", verdict: "Right" },
      { claim: "Frame jig tracker (2019 to 2021)", verdict: "Right" },
      { claim: "Map tile service at Larkspur Maps", verdict: "Right" },
    ],
  };

  function icon(name) {
    if (name === "tick") return '<svg class="ic" aria-hidden="true" viewBox="0 0 18 18"><path d="M3.5 9.5l3.5 3.5 7.5-8"/></svg>';
    if (name === "auto") return '<svg class="ic" aria-hidden="true" viewBox="0 0 18 18"><path d="M4.5 9.5l3 3 6.5-7"/><circle cx="13.5" cy="13.5" r="2"/></svg>';
    if (name === "warn") return '<svg class="ic" aria-hidden="true" viewBox="0 0 18 18"><path d="M9 3.5v6.5M9 13.5v.5"/></svg>';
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
      <p><strong>Copy of GigRadar — read only here.</strong> You can read what was taken in, but ratings cannot be saved until your twin holds its own records.</p>
      <div class="cf-acts"><a class="btn yes" href="settings.html?group=records&amp;copy=1#own-records">Make it my own</a></div>
    </div>`;
  }

  function renderTabs() {
    return `<nav class="wait-tabs" aria-label="Waiting views">
      <a class="wait-tab" href="#/waiting">Waiting for your yes</a>
      <a class="wait-tab" href="#/waiting/auto" aria-current="page">Taken in automatically</a>
    </nav>`;
  }

  function renderWrongBox() {
    if (state.view === "wrong" && state.lastRated) {
      return `<section class="jg-wrong-box" aria-labelledby="jg-wrong-h">
        <div class="jg-wrong-top">
          <div>
            <h2 id="jg-wrong-h" tabindex="-1">Taken out.</h2>
            <p class="soft sm">“${esc(state.lastRated.item.claim)}” is off your timeline and will not come back in the next pass.</p>
          </div>
          <div class="cf-acts" style="margin-top:0">
            <button type="button" class="btn" data-jg-undo>Undo</button>
            <button type="button" class="btn tw" data-jg-next>Next card</button>
          </div>
        </div>
        <p class="cf-hint" style="margin-top:12px">Say why, if you want — optional. Reasons keep no names or employers.</p>
        <div class="jg-reasons" role="radiogroup" aria-label="Why it was wrong (optional)">
          ${REASONS.map((r, i) => {
            const checked = state.pickedReason === r.id;
            const tabIdx = checked || (!state.pickedReason && i === 0) ? "0" : "-1";
            return `<button type="button" class="jg-reason" role="radio" aria-checked="${checked ? "true" : "false"}" tabindex="${tabIdx}" data-reason="${esc(r.id)}">${esc(r.label)}</button>`;
          }).join("")}
        </div>
      </section>`;
    }

    if (state.view === "changed" && state.lastRated) {
      return `<section class="jg-wrong-box is-changed" aria-labelledby="jg-changed-h">
        <div class="jg-wrong-top">
          <div>
            <h2 id="jg-changed-h" tabindex="-1">Kept as you changed it.</h2>
            <p class="sm">“${esc(state.lastRated.item.claim)}” stayed on your timeline because ${esc(state.lastRated.item.changedNote)} Your rating of the automatic pick was still noted.</p>
          </div>
          <div class="cf-acts" style="margin-top:0">
            <button type="button" class="btn" data-jg-undo>Undo</button>
            <button type="button" class="btn tw" data-jg-next>Next card</button>
          </div>
        </div>
        <p class="cf-hint" style="margin-top:10px">Say why the automatic pick was wrong, if you want:</p>
        <div class="jg-reasons" role="radiogroup" aria-label="Why the automatic pick was wrong (optional)">
          ${REASONS.map((r, i) => {
            const checked = state.pickedReason === r.id;
            const tabIdx = checked || (!state.pickedReason && i === 0) ? "0" : "-1";
            return `<button type="button" class="jg-reason" role="radio" aria-checked="${checked ? "true" : "false"}" tabindex="${tabIdx}" data-reason="${esc(r.id)}">${esc(r.label)}</button>`;
          }).join("")}
        </div>
      </section>`;
    }

    return "";
  }

  function renderMainColumn() {
    if (state.view === "few") {
      return `<div class="jg-hd"><h1>Judge what was taken in</h1></div>
      <section class="jg-tally" aria-labelledby="jg-few-h">
        <h2 id="jg-few-h" tabindex="-1">Too few to judge yet</h2>
        <p class="cf-lead">Only 4 open lines have been taken in automatically so far. A hand opens once there are at least 5.</p>
        <p class="soft">You can still inspect each line individually on the Taken in automatically list.</p>
        <div class="cf-acts">
          <a class="btn" href="#/waiting/auto">Back to Taken in automatically</a>
        </div>
      </section>`;
    }

    if (state.view === "none") {
      return `<div class="jg-hd"><h1>Judge what was taken in</h1></div>
      <section class="jg-tally" aria-labelledby="jg-none-h">
        <h2 id="jg-none-h" tabindex="-1">Nothing taken in automatically yet</h2>
        <p class="cf-lead">When automatic acceptance takes lines in, a hand of up to 20 opens here so you can check how well it did.</p>
        <div class="cf-acts">
          <a class="btn" href="settings.html?group=records#automatic">Open Take in automatically</a>
        </div>
      </section>`;
    }

    if (state.view === "tally") {
      return `<div class="jg-hd"><h1>Judge what was taken in</h1></div>
      <section class="jg-tally" aria-labelledby="jg-tally-h">
        <h2 id="jg-tally-h" tabindex="-1">18 of 20 right</h2>
        <p class="cf-lead">That is how well automatic acceptance did on these 20 lines — not a score of you.</p>
        <ul>
          <li><strong>18 right</strong> — each now counts as your yes.</li>
          <li><strong>2 wrong</strong> — taken off your timeline, and will not come back in the next pass.</li>
          <li><strong>Automatic level unchanged</strong> — stays at <strong>Careful</strong>. Sosia never changes the level by itself.</li>
        </ul>
        <p class="soft sm">Lessons keep only line kinds, source counts and your ratings — never a name, employer or word from a paper.</p>
        <div class="cf-acts">
          <a class="btn yes" href="#/waiting/auto">Done</a>
          <a class="btn" href="settings.html?group=records#automatic">Change level in Settings</a>
        </div>
      </section>`;
    }

    const item = HAND[state.idx % HAND.length];
    const shownNum = state.idx + 1;
    const totalNum = 20;
    const dots = Array.from({ length: 5 }, (_, i) => `<i${i <= state.idx ? ' class="on"' : ""}></i>`).join("");

    return `
      <div class="jg-hd">
        <h1>Judge what was taken in</h1>
        <div class="jg-pos" aria-label="Card ${shownNum} of ${totalNum}">
          <span>${shownNum} of ${totalNum}</span>
          <span class="jg-dots" aria-hidden="true">${dots}</span>
        </div>
      </div>

      ${state.error ? `<div class="cf-alert" role="alert"><p><strong>Not saved.</strong> ${esc(state.error)}</p><div class="cf-acts"><button type="button" class="btn yes" data-jg-retry>Try again</button></div></div>` : ""}

      <div class="jg-deck">
        <article class="jg-card" id="jg-card" tabindex="0" aria-labelledby="jg-claim-h" aria-describedby="jg-card-note">
          <div class="jg-kind-row">
            <span class="cf-mark-twin">${icon("auto")}Taken in automatically</span>
            <span class="soft sm">${esc(item.kind)}</span>
          </div>
          <h2 class="jg-claim" id="jg-claim-h">${esc(item.claim)}</h2>
          <p class="jg-sub">${esc(item.detail)}</p>
          <div class="jg-srcs">
            <p class="jg-srcs-h">Sources (${item.sources.length})</p>
            <ul>
              ${item.sources.map((s) => {
                const isOpen = Boolean(state.openSrc[s.id]);
                return `<li>
                  <button type="button" class="lk src" aria-expanded="${isOpen ? "true" : "false"}" data-src-id="${esc(s.id)}">${esc(s.title)}</button>
                  ${isOpen ? `<blockquote class="jg-quote">${esc(s.quote)}</blockquote>` : ""}
                </li>`;
              }).join("")}
            </ul>
          </div>
          <p class="jg-note" id="jg-card-note">Right counts as your yes from now on. Wrong takes the line off your timeline unless you changed it since.</p>
        </article>
      </div>

      <div class="jg-ans" role="group" aria-label="Judge this line">
        <button type="button" class="btn yes" data-jg-act="right"${state.copy ? " disabled" : ""}>Right</button>
        <button type="button" class="btn" data-jg-act="wrong"${state.copy ? " disabled" : ""}>Wrong</button>
        <button type="button" class="btn" data-jg-act="not_sure"${state.copy ? " disabled" : ""}>Not sure</button>
        <button type="button" class="btn" data-jg-act="later"${state.copy ? " disabled" : ""}>Later</button>
      </div>

      <div class="jg-under">
        <p class="soft sm" id="jg-feedback" tabindex="-1">${state.lastAction ? esc(state.lastAction) : "Right. It counts as your yes from now on."}</p>
        ${(state.lastRated || state.lastAction) && state.view !== "wrong" && state.view !== "changed" ? `<button type="button" class="lk" data-jg-undo>Undo</button>` : ""}
      </div>
      <p class="jg-keys">Keys when card has focus: <b>→ Right</b> · <b>← Wrong</b> · <b>↑ Not sure</b> · <b>↓ Later</b> · <b>Ctrl Z Undo</b></p>

      ${renderWrongBox()}
    `;
  }

  function renderRail() {
    const rated = state.rightCount + state.wrongCount + state.notSureCount;
    return `<aside class="jg-rail" aria-label="This hand so far">
      <h2>This hand</h2>
      <p class="soft sm">${state.view === "tally" ? "20 of 20 rated · 18 right, 2 wrong." : state.view === "few" ? "4 open lines — need at least 5." : `${rated} rated · ${state.rightCount} right · ${state.wrongCount} wrong${state.laterCount ? ` · ${state.laterCount} later` : ""}.`}</p>
      <h2>Recently judged</h2>
      <ul>
        ${state.recent.map((r) => `<li>
          <div class="jg-r-item">
            <b>${esc(r.claim)}</b>
            <span class="soft sm">${esc(r.verdict)}</span>
          </div>
        </li>`).join("")}
      </ul>
      <h2>What is kept</h2>
      <p class="soft sm">Only line kind, source count, level and your rating. Never a name, employer or word from a paper. Never used to train your voice.</p>
    </aside>`;
  }

  function render(focusId) {
    const root = document.getElementById("page");
    root.innerHTML = `
      ${renderTabs()}
      ${copyBanner()}
      <div class="jg-wrap">
        <div class="jg-col">${renderMainColumn()}</div>
        ${renderRail()}
      </div>
      <p class="sr" aria-live="polite" id="judge-live"></p>
    `;

    bindEvents();
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) el.focus();
    }
  }

  function doAction(act) {
    if (state.copy) return;
    const item = HAND[state.idx % HAND.length];
    state.error = "";
    if (act === "right") {
      state.rightCount += 1;
      state.recent.unshift({ claim: item.claim, verdict: "Right" });
      state.recent = state.recent.slice(0, 5);
      state.lastRated = { item, rating: "right", kept: false };
      state.lastAction = "Right. It counts as your yes from now on.";
      state.view = "line";
      state.idx = (state.idx + 1) % HAND.length;
      render("jg-card");
    } else if (act === "wrong") {
      state.wrongCount += 1;
      state.recent.unshift({ claim: item.claim, verdict: item.changedByOwner ? "Wrong (kept yours)" : "Wrong" });
      state.recent = state.recent.slice(0, 5);
      state.lastRated = { item, rating: "wrong", kept: item.changedByOwner };
      state.pickedReason = "";
      if (item.changedByOwner) {
        state.view = "changed";
        state.lastAction = "Kept as you changed it.";
        render("jg-changed-h");
      } else {
        state.view = "wrong";
        state.lastAction = "Taken out.";
        render("jg-wrong-h");
      }
    } else if (act === "not_sure") {
      state.notSureCount += 1;
      state.recent.unshift({ claim: item.claim, verdict: "Not sure" });
      state.recent = state.recent.slice(0, 5);
      state.lastRated = { item, rating: "not_sure", kept: false };
      state.lastAction = "Marked not sure. Nothing changed on your timeline.";
      state.view = "line";
      state.idx = (state.idx + 1) % HAND.length;
      render("jg-card");
    } else if (act === "later") {
      state.laterCount += 1;
      state.lastRated = null;
      state.lastAction = "Put aside for later. It stays unrated and comes back in the next hand.";
      state.view = "line";
      state.idx = (state.idx + 1) % HAND.length;
      render("jg-card");
    }
  }

  function doUndo() {
    if (state.copy) return;
    if (state.lastRated) {
      if (state.lastRated.rating === "right" && state.rightCount > 0) state.rightCount -= 1;
      if (state.lastRated.rating === "wrong" && state.wrongCount > 0) state.wrongCount -= 1;
      if (state.lastRated.rating === "not_sure" && state.notSureCount > 0) state.notSureCount -= 1;
      state.lastRated = null;
    }
    state.view = "line";
    state.pickedReason = "";
    state.lastAction = "Undone. The line is back as before with no rating.";
    render("jg-card");
  }

  function bindEvents() {
    const root = document.getElementById("page");

    root.querySelectorAll("[data-src-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.srcId;
        state.openSrc[id] = !state.openSrc[id];
        render();
        const again = root.querySelector(`[data-src-id="${id}"]`);
        if (again) again.focus();
      });
    });

    root.querySelectorAll("[data-jg-act]").forEach((btn) => {
      btn.addEventListener("click", () => doAction(btn.dataset.jgAct));
    });

    root.querySelectorAll("[data-jg-undo]").forEach((btn) => {
      btn.addEventListener("click", doUndo);
    });

    root.querySelectorAll("[data-jg-next]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.view = "line";
        state.idx = (state.idx + 1) % HAND.length;
        render("jg-card");
      });
    });

    root.querySelectorAll("[data-jg-retry]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.error = "";
        state.view = "line";
        render("jg-card");
      });
    });

    /* Radio group arrow navigation inside reasons — never throws a card! */
    const reasonBtns = [...root.querySelectorAll("[data-reason]")];
    reasonBtns.forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        state.pickedReason = state.pickedReason === btn.dataset.reason ? "" : btn.dataset.reason;
        render();
        const again = document.querySelector(`[data-reason="${btn.dataset.reason}"]`);
        if (again) again.focus();
      });
      btn.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault();
          e.stopPropagation();
          const next = reasonBtns[(idx + 1) % reasonBtns.length];
          state.pickedReason = next.dataset.reason;
          render();
          document.querySelector(`[data-reason="${next.dataset.reason}"]`)?.focus();
        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          e.preventDefault();
          e.stopPropagation();
          const prev = reasonBtns[(idx - 1 + reasonBtns.length) % reasonBtns.length];
          state.pickedReason = prev.dataset.reason;
          render();
          document.querySelector(`[data-reason="${prev.dataset.reason}"]`)?.focus();
        }
      });
    });

    /* Card keyboard throws ONLY when focus is inside the card */
    const card = document.getElementById("jg-card");
    if (card) {
      card.addEventListener("keydown", (e) => {
        if (e.target.closest(".jg-reasons")) return;
        if (e.key === "ArrowRight") { e.preventDefault(); doAction("right"); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); doAction("wrong"); }
        else if (e.key === "ArrowUp") { e.preventDefault(); doAction("not_sure"); }
        else if (e.key === "ArrowDown") { e.preventDefault(); doAction("later"); }
      });
    }
  }

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      if (state.view === "line" || state.view === "wrong" || state.view === "changed") {
        e.preventDefault();
        doUndo();
      }
      return;
    }
    if (e.key === "Escape") {
      const openKeys = Object.keys(state.openSrc).filter((k) => state.openSrc[k]);
      if (openKeys.length) {
        state.openSrc = {};
        render("jg-card");
      } else if (state.view === "wrong" || state.view === "changed") {
        state.view = "line";
        render("jg-card");
      }
    }
  });

  render();
})();
