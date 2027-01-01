// Shared "Which one is right?" question block (Question) + Source paper viewer (QPaper).
// Drawn once and reused identically on the job card, on an opened timeline page, and on Home.
globalThis.Question = (() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const plural = (n, a, b = `${a}s`) => `${n} ${n === 1 ? a : b}`;
  let uid = 0;

  // Source paper panel from the right (identical to career-page Page.Paper)
  const Paper = {
    el: null,
    from: null,
    open(k, place, htmlQuote, trigger) {
      const src = QData.SRC[k];
      if (!src) return;
      const fresh = !Paper.el;
      const a = Paper.el ?? document.createElement("div");
      const phone = innerWidth <= 760;
      Paper.from = trigger;
      Paper.el = a;
      a.className = `paper${fresh ? " mo-source" : ""}`;
      a.setAttribute("aria-labelledby", "paper-h");
      a.setAttribute("role", phone ? "dialog" : "complementary");
      const app = document.querySelector(".app");
      if (phone && app) {
        a.setAttribute("aria-modal", "true");
        app.inert = true;
      }
      a.innerHTML = `<div class="hd"><div><h2 id="paper-h" tabindex="-1">${esc(src[0])}</h2><p class="pg-when">${esc(src[1])}, ${esc(place)}</p></div><button type="button" class="btn" data-shut>Close</button></div><div class="paper-text" aria-hidden="true"><i></i><i></i><i style="width:62%"></i></div><p class="paper-w">${htmlQuote.replace("<mark>", '<mark class="mo-exact">')}</p><div class="paper-text" aria-hidden="true"><i></i><i style="width:81%"></i><i></i><i style="width:44%"></i></div>`;
      if (fresh) document.body.append(a);
      a.querySelector("h2").focus({ preventScroll: true });
    },
    shut() {
      if (!Paper.el) return;
      Paper.el.remove();
      Paper.el = null;
      const app = document.querySelector(".app");
      if (app) app.inert = false;
      if (Paper.from?.isConnected) Paper.from.focus({ preventScroll: true });
    },
  };

  if (globalThis.document) {
    document.addEventListener("click", (e) => {
      if (e.target.closest?.("[data-shut]")) Paper.shut();
    });
    addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape" && Paper.el && !e.defaultPrevented) {
          e.preventDefault();
          e.stopImmediatePropagation();
          Paper.shut();
        }
      },
      true
    );
    addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Tab" && e.shiftKey && Paper.el && innerWidth > 760 && document.activeElement?.matches?.("#paper-h, [data-shut]")) {
          e.preventDefault();
          Paper.shut();
        }
      },
      true
    );
  }

  function say(text) {
    let s = document.getElementById("q-say");
    if (!s) {
      s = document.createElement("p");
      s.id = "q-say";
      s.className = "vh";
      s.setAttribute("role", "status");
      document.body.append(s);
    }
    if (text) {
      s.textContent = "";
      requestAnimationFrame(() => {
        s.textContent = text;
      });
    }
  }

  /**
   * Mounts one interactive "Which one is right?" block.
   * options:
   *   level         heading level (3 on card/Home, 5 on opened page)
   *   numbers       optional Map(sourceKey -> number) when inside a card/page with numbered margin
   *   initialState  "" | "something-else" | "dont-know" | "later" | "saved" | "undone" | "not-saved"
   *   savedLabel    choice text when initialState === "saved"
   *   otherValue    prefilled text when initialState === "something-else"
   *   copy          copy of GigRadar (read-only)
   *   showAboutLink show link to job/piece (used on Home)
   *   onAnswer(res) callback when answered or undone
   */
  function mount(q, opts = {}) {
    const o = { level: 3, numbers: null, initialState: "", savedLabel: "", otherValue: "", copy: false, showAboutLink: false, ...opts };
    const id = `qb-${++uid}`;
    const el = document.createElement("div");
    el.className = "qb";
    el.dataset.question = q.id;
    el.setAttribute("role", "group");
    el.setAttribute("aria-labelledby", `${id}-h`);

    let state = o.initialState || "open";
    let savedChoice = o.savedLabel || q.sides[0].value;
    let otherText = o.otherValue || "";
    let otherErr = "";
    let failedAction = null;
    let playMotion = false;
    say("");

    const numHtml = (k) => (o.numbers?.has(k) ? `<b class="pg-no" aria-hidden="true">${o.numbers.get(k)}</b>` : "");

    function sideCountText(side) {
      const n = side.sources.length;
      if (side.saysNo) return `${plural(n, "distinct source")} ${n === 1 ? "says" : "say"} no`;
      return `${plural(n, "distinct source")} ${n === 1 ? "says" : "say"} so`;
    }

    function renderOpen() {
      const H = `h${o.level}`;
      const pill = Marks.mark(q.pill === "disagree" ? "disagree" : "conflict");
      const tie = q.tieNote
        ? `<div class="qb-tie"><p class="pg-when">Undated line found in your papers:</p><blockquote>“${q.tieNote.quote}”</blockquote><button type="button" class="lk src" data-qpaper="${q.tieNote.k}" data-qplace="${esc(q.tieNote.place)}" data-qquote="${esc(q.tieNote.quote)}"><span class="vh">Open the paper, </span>${esc(QData.SRC[q.tieNote.k][0])}, ${esc(q.tieNote.place)}</button></div>`
        : "";
      const sides = q.sides
        .map(
          (s) => `<div class="qb-side">
            <p class="qb-val">${esc(s.value)}</p>
            <p class="qb-cnt">${s.saysNo ? `${Marks.mark("saysno")} ` : ""}${esc(sideCountText(s))}</p>
            ${s.sources
              .map(
                (src) => `<div class="qb-q">${numHtml(src.k)}<div><blockquote>“${src.quote}”</blockquote><button type="button" class="lk src" data-qpaper="${src.k}" data-qplace="${esc(src.place)}" data-qquote="${esc(src.quote)}"><span class="vh">Open the paper, </span>${esc(QData.SRC[src.k][0])}, ${esc(src.place)}</button></div></div>`
              )
              .join("")}
          </div>`
        )
        .join("");

      let controls = "";
      if (o.copy) {
        controls = `<p class="qb-copy-note">This twin is a copy of what GigRadar holds, so you can open every source here and answer nothing.</p>`;
      } else {
        const mainBtns = [
          ...q.sides.map((s) => `<button type="button" class="btn mo-press" data-pick-val="${esc(s.value)}">${esc(s.button)}</button>`),
          ...(q.extraChoices ?? []).map((c) => `<button type="button" class="btn mo-press" data-pick-val="${esc(c.button)}">${esc(c.button)}</button>`),
          ...(q.allowOther ? [`<button type="button" class="btn mo-press" data-open-other aria-expanded="${state === "something-else"}">Something else</button>`] : []),
        ].join("");
        const metaBtns = `<button type="button" class="qb-meta-btn mo-press" data-dont-know>I don’t know</button><button type="button" class="qb-meta-btn mo-press" data-later>Later</button>`;
        const otherForm =
          state === "something-else"
            ? `<form class="qb-other${playMotion ? " mo-appear" : ""}" data-other-form novalidate>
                <label for="${id}-other">${esc(q.otherLabel)}</label>
                <p class="qb-other-hint" id="${id}-hint">${esc(q.otherHint)}</p>
                <div class="qb-other-row">
                  <input type="text" id="${id}-other" value="${esc(otherText)}" placeholder="${esc(q.otherPlaceholder)}" aria-describedby="${id}-hint${otherErr ? ` ${id}-oerr` : ""}">
                  <button type="submit" class="btn yes mo-press">Save</button>
                  <button type="button" class="btn mo-press" data-cancel-other>Cancel</button>
                </div>
                ${otherErr ? `<p class="qb-other-err" id="${id}-oerr" role="alert">${esc(otherErr)}</p>` : ""}
              </form>`
            : "";
        const errBlock =
          state === "not-saved"
            ? `<div class="jc-err${playMotion ? " mo-appear" : ""}" role="alert">
                <div class="jc-err-body">
                  <p class="jc-err-title">${icon("cross")}<span>Sosia could not save this just now. Nothing was changed.</span></p>
                  <p class="jc-err-sub">Your choice (“${esc(savedChoice)}”) is still here.</p>
                </div>
                <button type="button" class="btn mo-press" data-retry>Try again</button>
              </div>`
            : "";
        const undoneNote =
          state === "undone"
            ? `<div class="jc-quiet${playMotion ? " mo-appear" : ""}" role="status"><div class="jc-quiet-body"><p class="jc-quiet-h">Undone. Everything is back as it was.</p></div></div>`
            : "";
        controls = `<div class="qb-choices" role="group" aria-labelledby="${id}-h">
            <div class="qb-row-main">${mainBtns}</div>
            <div class="qb-row-meta">${metaBtns}</div>
          </div>${otherForm}${errBlock}${undoneNote}`;
      }

      const aboutLine = o.showAboutLink
        ? `${esc(q.about)} · <a class="pg-a" href="#/job/${encodeURIComponent(q.aboutLink)}">${esc(q.aboutLink)}</a>`
        : esc(q.about);

      el.innerHTML = `<div class="qb-head"><${H} class="qb-h" id="${id}-h" tabindex="-1">${esc(q.heading)}</${H}>${pill}</div>
        <p class="qb-about">${aboutLine}</p>${tie}<div class="qb-sides">${sides}</div>${controls}`;
    }

    function renderSaved() {
      const H = `h${o.level}`;
      const tickSvg = `<svg class="jc-join-tick" viewBox="0 0 24 24" aria-hidden="true"><path class="${playMotion ? "mo-tick" : ""}" pathLength="1" d="M4 13l5 5L20 6"/></svg>`;
      el.innerHTML = `<div class="jc-join">
        <div class="jc-join-you mo-still">
          <${H} class="jc-join-h" id="${id}-h" tabindex="-1">You chose: ${esc(savedChoice)}</${H}>
          <p class="pg-when">${esc(q.about)}</p>
        </div>
        <div class="jc-join-twin${playMotion ? " mo-meet" : ""}">
          <div>
            <p class="jc-join-h">${tickSvg}<span>Saved to your twin</span></p>
            <p class="jc-join-undo">Undo is here until you leave this page.</p>
          </div>
          <div class="jc-join-actions"><button type="button" class="btn mo-press" data-undo>Undo</button></div>
        </div>
      </div>`;
    }

    function renderQuiet(kind) {
      const H = `h${o.level}`;
      const heading = kind === "dont-know" ? "Kept what both sources share" : "Set aside for later";
      const sub =
        kind === "dont-know"
          ? `Sosia kept ${q.shared} and will not ask again unless a new source speaks. Undo is here until you leave this page.`
          : "This question moved to the end and will come up again after the others. Undo is here until you leave this page.";
      el.innerHTML = `<div class="jc-quiet${playMotion ? " mo-appear" : ""}">
        <div class="jc-quiet-body">
          <${H} class="jc-quiet-h" id="${id}-h" tabindex="-1">${esc(heading)}</${H}>
          <p class="jc-quiet-sub">${esc(q.about)} — ${esc(sub)}</p>
        </div>
        <button type="button" class="btn mo-press" data-undo>Undo</button>
      </div>`;
    }

    function draw(focusTarget) {
      if (state === "saved") renderSaved();
      else if (state === "dont-know" || state === "later") renderQuiet(state);
      else renderOpen();
      playMotion = false;
      if (focusTarget === "heading") el.querySelector(`#${id}-h`)?.focus({ preventScroll: true });
      else if (focusTarget === "other") el.querySelector(`#${id}-other`)?.focus({ preventScroll: true });
      else if (focusTarget === "open-other") el.querySelector("[data-open-other]")?.focus({ preventScroll: true });
      else if (focusTarget === "retry") el.querySelector("[data-retry]")?.focus({ preventScroll: true });
    }

    let lockUntil = 0;
    let lastAct = "";
    el.addEventListener("click", (e) => {
      const paperBtn = e.target.closest("[data-qpaper]");
      if (paperBtn) {
        Paper.open(paperBtn.dataset.qpaper, paperBtn.dataset.qplace, paperBtn.dataset.qquote, paperBtn);
        return;
      }
      if (e.target.closest('a[href^="#/"]')) {
        e.preventDefault();
        return;
      }
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.hasAttribute("data-open-other")) {
        state = state === "something-else" ? "open" : "something-else";
        otherErr = "";
        playMotion = true;
        draw(state === "something-else" ? "other" : "open-other");
        return;
      }
      if (btn.hasAttribute("data-cancel-other")) {
        state = "open";
        otherErr = "";
        draw("open-other");
        return;
      }
      const act = btn.hasAttribute("data-undo") ? "undo" : btn.hasAttribute("data-retry") ? "retry" : "answer";
      const now = performance.now();
      if (act === lastAct && now < lockUntil) return;
      lastAct = act;
      lockUntil = now + 350;

      if (btn.hasAttribute("data-pick-val")) {
        savedChoice = btn.dataset.pickVal;
        playMotion = true;
        if (o.failNext) {
          failedAction = () => {
            state = "saved";
            playMotion = true;
            draw("heading");
            say(`Saved: ${savedChoice}.`);
            o.onAnswer?.({ id: q.id, state: "saved", value: savedChoice });
          };
          state = "not-saved";
          draw("retry");
          return;
        }
        state = "saved";
        draw("heading");
        say(`Saved: ${savedChoice}. Undo is here until you leave this page.`);
        o.onAnswer?.({ id: q.id, state: "saved", value: savedChoice });
        return;
      }
      if (btn.hasAttribute("data-dont-know")) {
        state = "dont-know";
        playMotion = true;
        draw("heading");
        say("Kept what both sources share. Undo is here until you leave this page.");
        o.onAnswer?.({ id: q.id, state: "dont-know" });
        return;
      }
      if (btn.hasAttribute("data-later")) {
        state = "later";
        playMotion = true;
        draw("heading");
        say("Set aside for later.");
        o.onAnswer?.({ id: q.id, state: "later" });
        return;
      }
      if (btn.hasAttribute("data-undo")) {
        state = "undone";
        playMotion = true;
        draw("heading");
        say("Undone. Everything is back as it was.");
        o.onAnswer?.({ id: q.id, state: "open" });
        return;
      }
      if (btn.hasAttribute("data-retry")) {
        if (btn.getAttribute("aria-disabled")) return;
        btn.setAttribute("aria-disabled", "true");
        setTimeout(() => {
          if (btn.isConnected) btn.textContent = "Trying again";
        }, 240);
        setTimeout(() => {
          if (!btn.isConnected) return;
          if (o.stuck) {
            btn.removeAttribute("aria-disabled");
            btn.textContent = "Try again";
            say("Sosia could not save this just now. Nothing was changed.");
            return;
          }
          if (failedAction) failedAction();
          else {
            state = "saved";
            playMotion = true;
            draw("heading");
            o.onAnswer?.({ id: q.id, state: "saved", value: savedChoice });
          }
        }, 480);
      }
    });

    el.addEventListener("submit", (e) => {
      if (!e.target.matches("[data-other-form]")) return;
      e.preventDefault();
      const input = el.querySelector(`#${id}-other`);
      otherText = input.value.trim();
      if (!otherText) {
        otherErr = "Write an answer first, or press Cancel.";
        draw("other");
        return;
      }
      otherErr = "";
      savedChoice = otherText;
      state = "saved";
      playMotion = true;
      draw("heading");
      say(`Saved: ${savedChoice}. Undo is here until you leave this page.`);
      o.onAnswer?.({ id: q.id, state: "saved", value: savedChoice });
    });

    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state === "something-else" && !e.defaultPrevented) {
        e.preventDefault();
        state = "open";
        otherErr = "";
        draw("open-other");
      }
    });

    draw();
    return {
      el,
      getState: () => state,
      setState(next, extra = {}) {
        state = next;
        if (extra.savedChoice) savedChoice = extra.savedChoice;
        if (extra.otherText !== undefined) otherText = extra.otherText;
        draw();
      },
    };
  }

  return { mount, Paper, say };
})();
