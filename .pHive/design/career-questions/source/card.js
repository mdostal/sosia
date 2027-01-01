// Job card built as career-page with ticks before every undisputed line,
// inline "Which one is right?" blocks in place of ticks on disputed lines,
// 130-line saving in parts (ends first), receipts with Undo, and claim-link edge.
globalThis.JobCard = (() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const plural = (n, a, b = `${a}s`) => `${n} ${n === 1 ? a : b}`;
  const arrow = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  let uidCounter = 0;

  function collectAllLines(blocks) {
    const out = [];
    for (const b of blocks) {
      for (const l of b.lines) {
        out.push(l);
        for (const s of l.subs ?? []) {
          for (const sub of s.lines) out.push(sub);
        }
      }
    }
    return out;
  }

  function numberSources(blocks) {
    const numbers = new Map();
    const rests = new Map();
    const add = (k, l) => {
      if (!numbers.has(k)) numbers.set(k, numbers.size + 1);
      if (!rests.has(k)) rests.set(k, []);
      if (!rests.get(k).includes(l)) rests.get(k).push(l);
    };
    for (const l of collectAllLines(blocks)) {
      if (l.question) {
        const q = QData.QUESTIONS[l.question];
        if (q.tieNote) add(q.tieNote.k, l);
        for (const side of q.sides) for (const s of side.sources) add(s.k, l);
      }
      for (const k of [...(l.src ?? []), ...(l.no ?? [])]) add(k, l);
    }
    return { numbers, rests };
  }

  function quoteFor(l, k) {
    if (l.quotes?.[k]) return { place: l.quotes[k][0], html: l.quotes[k][1] };
    if (l.question) {
      const q = QData.QUESTIONS[l.question];
      if (q.tieNote?.k === k) return { place: q.tieNote.place, html: q.tieNote.quote };
      for (const side of q.sides) {
        const hit = side.sources.find((s) => s.k === k);
        if (hit) return { place: hit.place, html: hit.quote };
      }
    }
    return { place: "page 1", html: `Mentions <mark>${esc(l.name)}</mark>.` };
  }

  /**
   * Mounts one interactive Job Card.
   * opts:
   *   copy          copy of GigRadar (read-only)
   *   cardState     "" | "saved" | "undone" | "not-saved" | "line-changed" | "parts-running" | "parts-stopped"
   *   questionInit  { [questionId]: { state, savedLabel, otherValue } }
   *   failSave      simulate save error
   *   onSaved(info) called when card is saved/undone
   */
  function mount(spec, opts = {}) {
    const o = { copy: false, cardState: "", questionInit: {}, failSave: false, ...opts };
    const cid = `jc${++uidCounter}`;
    const allLines = collectAllLines(spec.blocks);
    const { numbers, rests } = numberSources(spec.blocks);
    const el = document.createElement("section");
    el.className = "opened pg jc-card";
    el.id = spec.id || cid;
    el.setAttribute("aria-labelledby", `${cid}-h`);

    let cardState = o.cardState || "open";
    let playMotion = false;
    let savedCount = 0;
    let waitingLeft = 0;
    let partsSaved = cardState === "parts-stopped" ? 60 : cardState === "parts-running" ? 60 : 0;
    const totalLines = allLines.filter((l) => !l.question).length;
    const checked = new Map();
    const along = new Map();
    for (const l of allLines) {
      if (!l.question) checked.set(l.id, !l.unticked);
    }
    const mountedQuestions = new Map();

    // Margin & claim-link edge state
    let lit = null;
    let ties = [];
    const view = document.createElement("div");
    view.className = `pg-view${o.copy ? "" : " ticks"}`;
    el.append(view);

    const isTwoCol = () => {
      const c = view.querySelector(".pg-cols");
      return !!c && getComputedStyle(c).display === "grid";
    };

    const numBtnHtml = (l, k) => {
      const denies = (l.no ?? []).includes(k);
      const q = quoteFor(l, k);
      return `<button type="button" class="pg-n${denies ? " no" : ""}" data-n="${k}" data-l="${l.id}" aria-expanded="false"><span class="vh">Source </span><b>${numbers.get(k)}</b><span class="vh">, ${esc(QData.SRC[k][0])}, ${esc(q.place)}${denies ? ", says no" : ""}</span>${denies ? '<svg class="pg-x" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg>' : ""}</button>`;
    };

    function numbersHtml(l) {
      const all = [...new Set([...(l.src ?? []), ...(l.no ?? [])])].sort((a, b) => numbers.get(a) - numbers.get(b));
      if (!all.length) return '<span class="pg-ns"></span>';
      const first = all.slice(0, 3);
      const rest = all.slice(3);
      return `<span class="pg-ns">${first.map((k) => numBtnHtml(l, k)).join("")}${
        rest.length
          ? `<button type="button" class="pg-n more" data-more>+${rest.length}<span class="vh"> more ${plural(rest.length, "source")}</span></button><span class="pg-rest" hidden>${rest.map((k) => numBtnHtml(l, k)).join("")}</span>`
          : ""
      }</span>`;
    }

    function lineMarkHtml(l) {
      if (l.question) return ""; // pill lives inside the Question block header
      if (l.state === "auto") return Marks.mark("auto", { alone: true });
      if (l.state === "waiting") return Marks.mark("waiting", { alone: true });
      return "";
    }

    function renderLine(l) {
      const lid = `${cid}-${l.id}`;
      if (l.question) {
        return `<li class="pg-row jc-disputed" data-l="${l.id}"><div data-qslot="${l.question}"></div></li>`;
      }
      const isChecked = checked.get(l.id);
      const tickCol = o.copy
        ? ""
        : `<span class="pg-tick"><label><input type="checkbox" data-tick="${l.id}"${isChecked ? " checked" : ""} aria-labelledby="${lid}"></label></span>`;
      const parts = [
        l.when && `<span class="${l.when.length < 28 ? "pg-nb" : ""}">${esc(l.when)}</span>`,
        l.soft && `<span>${esc(l.soft)}</span>`,
        l.whom && `<span class="pg-whom">for ${esc(l.whom)}</span>`,
      ].filter(Boolean);
      const softLine = parts.length ? `<span class="pg-when">${parts.join(", ")}</span>` : "";
      const oneLine = l.oneSource ? `<span class="jc-one">one source so far</span>` : "";
      const alsoLine = l.also ? `<span class="jc-also">${esc(l.also)}</span>` : "";
      const meta = [softLine, oneLine].filter(Boolean).join('<span class="vh">, </span><span class="pg-when pg-dot" aria-hidden="true">\u00a0·</span> ');

      const leftOutMsg =
        !o.copy && !isChecked && (l.subs?.length ?? 0) > 0
          ? `<p class="pg-left pg-when">Left out, with what stands under it.</p>`
          : "";
      const changedNotice =
        l.changed && cardState === "line-changed"
          ? `<div class="jc-new" role="status"><strong>This line is new, look again.</strong><span>Other lines on this card were saved. Tick this line and say yes if it is right.</span></div>`
          : "";

      const subs = (l.subs ?? [])
        .filter((s) => s.lines.length)
        .map(
          (s) =>
            `<div class="pg-sub ${s.k}"><span class="pg-k" id="${lid}-${s.k}">${esc(s.k)}</span><ul class="${s.k === "used" ? "pg-flow" : ""}" aria-labelledby="${lid}-${s.k}">${s.lines.map(renderLine).join("")}</ul></div>`
        )
        .join("");

      return `<li class="pg-row" data-l="${l.id}">
        <div class="pg-line mo-claim" data-src>${tickCol}<span class="pg-t"><span id="${lid}"><span class="pg-b">${esc(l.name)}</span>${meta ? `<span class="vh">, </span> ${meta}` : ""}${alsoLine}</span></span><span class="pg-e"><span class="pg-m">${lineMarkHtml(l)}</span>${numbersHtml(l)}</span></div>${leftOutMsg}${changedNotice}${subs}
      </li>`;
    }

    function renderBlock(b) {
      if (!b.lines.length) return "";
      const heading = `<h3 class="pg-h" id="${cid}-${b.id}" tabindex="-1">${esc(b.title)}${b.lines.length > 1 ? `<span class="vh">, </span> <span class="pg-c">${b.lines.length}</span>` : ""}</h3>`;
      if (b.groupedByYear) {
        const byYear = new Map();
        for (const l of b.lines) {
          const y = l.year || "Without dates";
          if (!byYear.has(y)) byYear.set(y, []);
          byYear.get(y).push(l);
        }
        const sortedGroups = [...byYear.entries()].sort(([a], [b]) => {
          if (a === "Without dates") return 1;
          if (b === "Without dates") return -1;
          return Number(b) - Number(a);
        });
        const groups = sortedGroups
          .map(([y, lines], idx) => {
            const gid = `${b.id}-${y.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
            return `<div class="pg-year"><h4><button type="button" class="lk pg-all" data-list="${gid}" data-of="${b.id}" aria-expanded="${idx === 0}">${arrow}${esc(y)}<span class="vh">, </span> <span class="pg-c">${plural(lines.length, "project")}</span> <span class="pg-tc" data-tc="${gid}"></span></button></h4><ul class="pg-ul" id="${cid}-${gid}-rest" aria-label="${esc(y)}"${idx === 0 ? "" : " hidden"}>${lines.map(renderLine).join("")}</ul></div>`;
          })
          .join("");
        return `<div class="pg-block" id="${cid}-b-${b.id}">${heading}${groups}<button type="button" class="lk pg-all" data-every="${b.id}" aria-expanded="false">${arrow}All ${b.lines.length}<span class="vh"> under ${esc(b.title)}</span></button></div>`;
      }
      return `<div class="pg-block" id="${cid}-b-${b.id}">${heading}<ul class="pg-ul" aria-labelledby="${cid}-${b.id}">${b.lines.map(renderLine).join("")}</ul></div>`;
    }

    function renderSources() {
      const keys = [...numbers.keys()];
      const limit = keys.length > 6 ? 5 : keys.length;
      const denies = (k) => allLines.filter((l) => (l.no ?? []).includes(k));
      const one = (k) => {
        const denied = denies(k);
        const count = (rests.get(k) ?? []).filter((l) => !(l.no ?? []).includes(k)).length;
        return `<li class="pg-src mo-noted" data-s="${k}"><div class="pg-sh"><button type="button" class="pg-sb" aria-expanded="false"${denied.length ? ` aria-describedby="${cid}-no-${k}"` : ""}><b class="pg-no">${numbers.get(k)}</b><span><span class="pg-sn">${esc(QData.SRC[k][0])}</span><small><span class="vh">, </span>${esc(QData.SRC[k][1])}${count ? ` · ${plural(count, "line")} here` : ""}</small></span></button>${denied.length ? `<span class="pg-deny" id="${cid}-no-${k}">${Marks.mark("saysno")} <span class="pg-when">to ${esc(denied[0].name)}</span></span>` : ""}</div></li>`;
      };
      const rest = keys.slice(limit);
      const held = spec.held ? `<p class="pg-held">${Marks.mark("held", { alone: true, quiet: true })} ${plural(spec.held, "held source")}, not shown. <a class="lk" href="#/held">Look under Held</a></p>` : "";
      return `<h3 class="pg-h" id="${cid}-src" tabindex="-1">Where it is written${keys.length > 1 ? `<span class="vh">, </span> <span class="pg-c">${keys.length}</span>` : ""}</h3><ol class="pg-ol" aria-labelledby="${cid}-src">${keys.slice(0, limit).map(one).join("")}</ol>${
        rest.length
          ? `<button type="button" class="lk pg-all" data-list="src" aria-expanded="false">${arrow}All ${keys.length}<span class="vh"> sources</span></button><ol class="pg-ol" id="${cid}-src-rest" start="${limit + 1}" aria-label="The other ${rest.length} sources" hidden>${rest.map(one).join("")}</ol>`
          : ""
      }${held}`;
    }

    function summaryCountsHtml() {
      const disputed = allLines.filter((l) => {
        if (!l.question) return false;
        const st = mountedQuestions.get(l.question)?.getState() ?? o.questionInit[l.question]?.state ?? "open";
        return !["saved", "dont-know", "later"].includes(st);
      }).length;
      const oneSrc = allLines.filter((l) => l.oneSource).length;
      const autoCount = allLines.filter((l) => l.state === "auto").length;
      const parts = [];
      if (autoCount) parts.push({ state: "auto", text: `${autoCount} taken in automatically` });
      if (disputed) parts.push({ state: "waiting", text: `${plural(disputed, "question")} to answer` });
      if (oneSrc) parts.push({ state: "one", text: `${oneSrc} with one source so far` });
      if (!parts.length) parts.push({ state: "waiting", text: `${plural(totalLines, "line")} waiting for your yes` });
      return Marks.partsHtml(parts);
    }

    function footerHtml() {
      if (o.copy) {
        return `<div class="jc-foot"><div class="jc-foot-info"><p class="pg-when">This twin is a copy of what GigRadar holds. You can open every source here; saying yes waits until your twin holds its own records.</p></div></div>`;
      }
      if (cardState === "parts-running") {
        const pct = Math.round((partsSaved / totalLines) * 100);
        return `<div class="jc-parts" id="${cid}-yes" tabindex="-1" role="status">
          <p class="jc-parts-h">Saving in parts, ends first: ${partsSaved} of ${totalLines} lines saved</p>
          <p class="jc-parts-sub">Roles and projects are saved before technologies. Keep this page open while the remaining ${totalLines - partsSaved} save.</p>
          <div class="jc-bar-track" role="progressbar" aria-label="Lines saved" aria-valuenow="${partsSaved}" aria-valuemin="0" aria-valuemax="${totalLines}"><div class="jc-bar-fill mo-progress" style="--mo-done:${pct}%"></div></div>
        </div>`;
      }
      if (cardState === "parts-stopped") {
        const left = totalLines - partsSaved;
        const pct = Math.round((partsSaved / totalLines) * 100);
        return `<div class="jc-parts stopped${playMotion ? " mo-appear" : ""}" id="${cid}-yes" tabindex="-1" role="alert">
          <p class="jc-parts-h">${icon("cross")}<span>Stopped at ${partsSaved} of ${totalLines} lines</span></p>
          <p class="jc-parts-sub"><strong>${partsSaved} are saved</strong> and stay saved (roles and projects went first). <strong>${left} are not saved yet.</strong> Nothing was lost.</p>
          <div class="jc-bar-track" role="progressbar" aria-label="Lines saved" aria-valuenow="${partsSaved}" aria-valuemin="0" aria-valuemax="${totalLines}"><div class="jc-bar-fill mo-progress" style="--mo-done:${pct}%"></div></div>
          <div class="jc-parts-act">
            <button type="button" class="btn yes mo-press" data-go-on>Go on with the remaining ${left}</button>
            <button type="button" class="btn mo-press" data-stop-parts>Stop for now</button>
          </div>
        </div>`;
      }
      if (cardState === "saved") {
        const n = savedCount || countTicked().on;
        const tickSvg = `<svg class="jc-join-tick" viewBox="0 0 24 24" aria-hidden="true"><path class="${playMotion ? "mo-tick" : ""}" pathLength="1" d="M4 13l5 5L20 6"/></svg>`;
        return `<div class="jc-join" id="${cid}-yes">
          <div class="jc-join-you mo-still">
            <h3 class="jc-join-h" id="${cid}-rec-h" tabindex="-1">Your yes</h3>
            <p>${plural(n, "line")} confirmed by you for ${esc(spec.title)}.${waitingLeft ? ` ${plural(waitingLeft, "unticked line")} still wait without a no.` : ""}</p>
          </div>
          <div class="jc-join-twin${playMotion ? " mo-meet" : ""}">
            <div>
              <p class="jc-join-h">${tickSvg}<span>Saved to your twin</span></p>
              <p class="jc-join-undo">Undo is here until you leave this page.</p>
            </div>
            <div class="jc-join-actions"><button type="button" class="btn mo-press" data-card-undo>Undo</button></div>
          </div>
        </div>`;
      }

      const counts = countTicked();
      const errBlock =
        cardState === "not-saved"
          ? `<div class="jc-err${playMotion ? " mo-appear" : ""}" role="alert"><div class="jc-err-body"><p class="jc-err-title">${icon("cross")}<span>Sosia could not save this just now. Nothing was changed.</span></p><p class="jc-err-sub">All ${counts.on} ticks are kept as you set them.</p></div><button type="button" class="btn mo-press" data-card-retry>Try again</button></div>`
          : "";
      const undoneBlock =
        cardState === "undone"
          ? `<div class="jc-quiet${playMotion ? " mo-appear" : ""}" role="status"><div class="jc-quiet-body"><p class="jc-quiet-h" id="${cid}-undone-h" tabindex="-1">Undone. Everything is back as it was.</p><p class="jc-quiet-sub">Your ticks are restored so you can change them or say yes again.</p></div></div>`
          : "";
      const lineChangedBanner =
        cardState === "line-changed"
          ? `<div class="jc-quiet" role="status"><div class="jc-quiet-body"><p class="jc-quiet-h">Saved ${counts.all - 1} unchanged lines. 1 line changed since you opened this card.</p><p class="jc-quiet-sub">Look at the marked line above before saying yes to it. Undo is here until you leave this page.</p></div><button type="button" class="btn mo-press" data-card-undo>Undo</button></div>`
          : "";
      const halfNote =
        spec.halfDone
          ? `<p class="jc-half-note">Saved on this computer as you go. Your choices and ticks stay if you close Sosia.</p>`
          : "";

      const subText =
        counts.on === 0
          ? "Tick at least one line to save."
          : `${counts.on} of ${counts.all} ticked${counts.hid ? `, ${counts.hid} of them not shown now` : ""}.${counts.all - counts.on > 0 ? ` ${plural(counts.all - counts.on, "unticked line")} will stay waiting without a no.` : ""}`;

      return `${halfNote}${errBlock}${undoneBlock}${lineChangedBanner}<div class="jc-foot" id="${cid}-yes" tabindex="-1">
        <div class="jc-foot-info"><p role="status" id="${cid}-said">${subText}</p>${spec.is130 ? '<p class="jc-foot-sub">Over 100 lines: saved in parts, ends first.</p>' : ""}</div>
        <div class="jc-foot-act"><button type="button" class="btn yes mo-press" data-card-yes aria-describedby="${cid}-said"${counts.on === 0 ? ' aria-disabled="true"' : ""}>${counts.on === 0 ? "Nothing ticked" : `Yes to ${plural(counts.on, "line")}`}</button></div>
      </div>`;
    }

    function countTicked() {
      let on = 0;
      let all = 0;
      let hid = 0;
      for (const l of allLines) {
        if (l.question) continue;
        all++;
        if (checked.get(l.id)) {
          on++;
          const row = view.querySelector(`.pg-row[data-l="${l.id}"]`);
          if (row?.closest("[hidden]")) hid++;
        }
      }
      return { on, all, hid };
    }

    function updateCounts() {
      const counts = countTicked();
      for (const tc of view.querySelectorAll("[data-tc]")) {
        const list = view.querySelector(`#${cid}-${tc.dataset.tc}-rest`);
        if (!list) continue;
        const boxes = [...list.querySelectorAll("input[data-tick]")];
        const n = boxes.filter((b) => b.checked).length;
        tc.textContent = `${n} of ${boxes.length} ticked`;
      }
      const said = view.querySelector(`#${cid}-said`);
      const btn = view.querySelector("[data-card-yes]");
      if (said && btn) {
        said.textContent =
          counts.on === 0
            ? "Tick at least one line to save."
            : `${counts.on} of ${counts.all} ticked${counts.hid ? `, ${counts.hid} of them not shown now` : ""}.${counts.all - counts.on > 0 ? ` ${plural(counts.all - counts.on, "unticked line")} will stay waiting without a no.` : ""}`;
        btn.textContent = counts.on === 0 ? "Nothing ticked" : `Yes to ${plural(counts.on, "line")}`;
        if (counts.on === 0) btn.setAttribute("aria-disabled", "true");
        else btn.removeAttribute("aria-disabled");
      }
    }

    function render(focusTarget) {
      const ctx = spec.timelineContext
        ? `<div class="jc-ctx"><span>Opened from your timeline</span><a class="lk" href="timeline.html">Back to timeline</a></div>`
        : "";
      const jump =
        allLines.length >= 25
          ? `<nav class="pg-jump" aria-label="Parts of this card"><span class="pg-when" aria-hidden="true">On this card</span>${spec.blocks
              .filter((b) => b.lines.length)
              .map((b) => `<a class="lk${b.id === "projects" ? "" : " less"}" href="#${cid}-${b.id}" data-jump="${cid}-${b.id}">${esc(b.title)}</a>`)
              .join("")}<a class="lk" href="#${cid}-src" data-jump="${cid}-src">Where it is written</a><a class="lk" href="#${cid}-yes" data-jump="${cid}-yes">Your yes</a></nav>`
          : "";

      const head = `<div class="pg-top">${ctx}<div class="hd"><div class="pg-hl"><div class="ex-head"><h2 id="${cid}-h" tabindex="-1" aria-describedby="${cid}-when ${cid}-sure">${esc(spec.title)}</h2><p id="${cid}-when">${esc(spec.when)}</p><p id="${cid}-sure">${summaryCountsHtml()}</p></div></div></div></div>`;

      if (cardState === "saved") {
        view.innerHTML = `${head}${footerHtml()}`;
      } else {
        const claims = spec.blocks.map(renderBlock).join("");
        view.innerHTML = `${head}${jump}<div class="pg-cols"><div class="pg-claims">${claims}</div><div class="pg-edge" aria-hidden="true"></div><div class="pg-margin">${renderSources()}</div></div>${footerHtml()}`;
        // Mount interactive Question components into disputed line slots
        mountedQuestions.clear();
        for (const slot of view.querySelectorAll("[data-qslot]")) {
          const qKey = slot.dataset.qslot;
          const qObj = QData.QUESTIONS[qKey];
          const init = o.questionInit[qKey] ?? {};
          const inst = Question.mount(qObj, {
            level: 4,
            numbers,
            copy: o.copy,
            initialState: init.state || "",
            savedLabel: init.savedLabel || "",
            otherValue: init.otherValue || "",
            failNext: init.failNext || false,
            stuck: init.stuck || false,
          });
          slot.replaceWith(inst.el);
          mountedQuestions.set(qKey, inst);
        }
        updateCounts();
      }
      playMotion = false;
      if (focusTarget === "receipt") view.querySelector(`#${cid}-rec-h`)?.focus({ preventScroll: true });
      else if (focusTarget === "heading") view.querySelector(`#${cid}-h`)?.focus({ preventScroll: true });
      else if (focusTarget === "undone") view.querySelector(`#${cid}-undone-h`)?.focus({ preventScroll: true });
      else if (focusTarget === "parts") view.querySelector("[data-go-on]")?.focus({ preventScroll: true });
      else if (focusTarget === "retry") view.querySelector("[data-card-retry]")?.focus({ preventScroll: true });
      sizeMargin();
    }

    // ---- claim-link edge & source unfolding (identical behaviour to career-page)
    function clearLight() {
      lit = null;
      ties.forEach((t) => t.remove());
      ties = [];
      view.querySelectorAll(".is-linked").forEach((e) => e.classList.remove("is-linked"));
    }

    function drawEdge() {
      ties.forEach((t) => t.remove());
      ties = [];
      if (!lit || !isTwoCol()) return;
      const edge = view.querySelector(".pg-edge");
      if (!edge) return;
      const e = edge.getBoundingClientRect();
      const low = (r) => r.bottom - 1.5 - e.top;
      const mid = (x) => {
        const b = (x.querySelector(".pg-sb") ?? x).getBoundingClientRect();
        return b.top + Math.min(b.height / 2, 22) - e.top;
      };
      const entry = (k) => view.querySelector(`.pg-src[data-s="${k}"]`);
      const seen = (el2) => !!el2 && !el2.closest("[hidden]");
      const at = lit.from.matches(".pg-line") ? low(lit.from.getBoundingClientRect()) : mid(lit.from);
      const ends = lit.from.matches(".pg-line")
        ? lit.keys.map((k) => entry(k)).filter(Boolean).map((x) => mid(seen(x) ? x : view.querySelector('[data-list="src"]')))
        : lit.lines.map((l) => low(l.getBoundingClientRect()));
      if (!ends.length) return;
      const add = (css, cls) => {
        const t = document.createElement("i");
        t.className = `mo-tie pg-tie is-moved is-linked ${cls}`;
        t.style.cssText = css;
        edge.append(t);
        ties.push(t);
      };
      const minY = Math.min(at, ...ends);
      const maxY = Math.max(at, ...ends);
      if (minY < at - 0.5) add(`top:${minY - 1.5}px;height:${at - minY + 3}px`, "is-up");
      if (maxY > at + 0.5) add(`top:${at - 1.5}px;height:${maxY - at + 3}px`, "");
      if (!ties.length) add(`top:${at - 1.5}px;height:3px`, "");
    }

    function light(target) {
      if (!target) return clearLight();
      const row = target.closest(".pg-row");
      const nBtn = target.closest(".pg-n[data-n]");
      const srcEl = target.closest(".pg-src");
      if (target.closest(".qb")) return clearLight();
      let lines = [];
      let keys = [];
      let from = null;
      if (srcEl) {
        keys = [srcEl.dataset.s];
        lines = [...view.querySelectorAll(".pg-row[data-l]")]
          .filter((r) => !r.closest("[hidden]") && !r.classList.contains("jc-disputed"))
          .filter((r) => {
            const l = allLines.find((q) => q.id === r.dataset.l);
            return l && [...(l.src ?? []), ...(l.no ?? [])].includes(srcEl.dataset.s);
          })
          .map((r) => r.firstElementChild);
        from = srcEl.querySelector(".pg-sb");
      } else if (row && !row.classList.contains("jc-disputed")) {
        const l = allLines.find((q) => q.id === row.dataset.l);
        if (!l) return clearLight();
        keys = nBtn ? [nBtn.dataset.n] : [...(l.src ?? []), ...(l.no ?? [])];
        lines = [row.firstElementChild];
        from = lines[0];
      }
      if (!keys.length || !lines.length) return clearLight();
      clearLight();
      lit = { lines, keys, from };
      for (const l of lines) l.classList.add("is-linked");
      for (const k of keys) {
        const s = view.querySelector(`.pg-src[data-s="${k}"]`);
        if (s) s.classList.add("is-linked");
        for (const l of lines) {
          for (const b of l.querySelectorAll(`.pg-n[data-n="${k}"]`)) b.classList.add("is-linked");
        }
      }
      drawEdge();
    }

    function sizeMargin() {
      const g = view.querySelector(".pg-margin");
      if (!g) return;
      g.classList.remove("stays");
      if (isTwoCol()) {
        g.style.setProperty("--top", "16px");
        g.classList.toggle("stays", g.scrollHeight <= innerHeight - 32);
      }
      drawEdge();
    }

    function closeWords() {
      const w = view.querySelector(".pg-words");
      if (!w) return null;
      const from = w.from;
      view.querySelectorAll('.pg-n[aria-expanded="true"], .pg-sb[aria-expanded="true"]').forEach((x) => {
        x.setAttribute("aria-expanded", "false");
      });
      w.remove();
      sizeMargin();
      return from;
    }

    function openSourceWords(k, l, trigger) {
      const was = trigger.getAttribute("aria-expanded") === "true";
      closeWords();
      if (was) return;
      const q = quoteFor(l, k);
      const entry = view.querySelector(`.pg-src[data-s="${k}"]`);
      const beside = !trigger.matches(".pg-n") || (isTwoCol() && entry && !entry.closest("[hidden]") && view.querySelector(".pg-margin")?.classList.contains("stays"));
      const wrap = document.createElement("div");
      wrap.className = "pg-words";
      wrap.from = trigger;
      wrap.innerHTML = `<div class="mo-appear"><blockquote>“${q.html}”</blockquote><p class="pg-from">${
        beside ? `${esc(q.place)}, for: ${esc(l.name)}` : `<b class="pg-no">${numbers.get(k)}</b> ${esc(QData.SRC[k][0])}, ${esc(q.place)}`
      }</p></div><p class="pg-act"><button type="button" class="lk src" data-open-paper="${k}" data-place="${esc(q.place)}" data-quote="${esc(q.html)}">Open the paper<span class="vh">, ${esc(QData.SRC[k][0])}, ${esc(q.place)}</span></button>${
        beside ? `<button type="button" class="lk" data-to-line="${l.id}">To the line<span class="vh">: ${esc(l.name)}</span></button>` : ""
      }</p>`;
      if (beside && entry) {
        entry.append(wrap);
        entry.querySelector(".pg-sb").setAttribute("aria-expanded", "true");
        trigger.setAttribute("aria-expanded", "true");
      } else {
        trigger.closest(".pg-row").firstElementChild.after(wrap);
        trigger.setAttribute("aria-expanded", "true");
      }
      sizeMargin();
    }

    // ---- Checkbox cascading (Brief E section 10 rule)
    el.addEventListener("change", (e) => {
      const box = e.target.closest("input[data-tick]");
      if (!box) return;
      const lid = box.dataset.tick;
      const on = box.checked;
      checked.set(lid, on);
      along.set(lid, false);

      // Project cascade down
      const lineObj = allLines.find((l) => l.id === lid);
      const row = box.closest(".pg-row");
      const subLines = (lineObj?.subs ?? []).flatMap((s) => s.lines);
      if (subLines.length) {
        for (const sub of subLines) {
          if (on) {
            if (along.get(sub.id)) {
              checked.set(sub.id, true);
              along.set(sub.id, false);
            }
          } else {
            if (checked.get(sub.id)) {
              checked.set(sub.id, false);
              along.set(sub.id, true);
            }
          }
          const subBox = view.querySelector(`input[data-tick="${sub.id}"]`);
          if (subBox) subBox.checked = checked.get(sub.id);
        }
        row.querySelector(":scope > .pg-left")?.remove();
        if (!on) row.firstElementChild.insertAdjacentHTML("afterend", '<p class="pg-left pg-when">Left out, with what stands under it.</p>');
        Question.say(on ? "What stands under it is ticked again." : `Left out, with ${plural(subLines.length, "line")} under it.`);
      }

      // Child re-ticks parent project only
      const parentRow = row.parentElement?.closest(".pg-row");
      if (parentRow && on) {
        const pid = parentRow.dataset.l;
        if (!checked.get(pid)) {
          checked.set(pid, true);
          const pBox = parentRow.querySelector(`input[data-tick="${pid}"]`);
          if (pBox) pBox.checked = true;
          parentRow.querySelector(":scope > .pg-left")?.remove();
        }
      }

      // Client lines tied to projects
      for (const cl of allLines.filter((l) => l.projects?.length)) {
        const stay = cl.projects.filter((pid) => checked.get(pid));
        const clBox = view.querySelector(`input[data-tick="${cl.id}"]`);
        if (clBox && cl.id !== lid) {
          if (!stay.length && checked.get(cl.id)) {
            checked.set(cl.id, false);
            along.set(cl.id, true);
            clBox.checked = false;
          } else if (stay.length && along.get(cl.id)) {
            checked.set(cl.id, true);
            along.set(cl.id, false);
            clBox.checked = true;
          }
        }
      }
      updateCounts();
    });

    // ---- Clicks inside card
    let lock = 0;
    let lastAct = "";
    el.addEventListener("click", (e) => {
      if (e.target.closest(".qb")) return; // handled by Question
      const jump = e.target.closest("[data-jump]");
      if (jump) {
        e.preventDefault();
        const t = document.getElementById(jump.dataset.jump);
        t?.focus({ preventScroll: true });
        t?.scrollIntoView({ block: "start", behavior: "instant" });
        return;
      }
      if (e.target.closest('a[href^="#/"]')) {
        e.preventDefault();
        return;
      }
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.dataset.openPaper) {
        Question.Paper.open(btn.dataset.openPaper, btn.dataset.place, btn.dataset.quote, btn);
        return;
      }
      if (btn.dataset.toLine) {
        const target = view.querySelector(`.pg-row[data-l="${btn.dataset.toLine}"] .pg-n`);
        target?.focus({ preventScroll: true });
        return;
      }
      if (btn.dataset.n) {
        const l = allLines.find((q) => q.id === btn.dataset.l);
        if (l) openSourceWords(btn.dataset.n, l, btn);
        return;
      }
      if (btn.matches(".pg-sb")) {
        const k = btn.closest(".pg-src").dataset.s;
        const l = rests.get(k)?.[0] ?? allLines[0];
        openSourceWords(k, l, btn);
        return;
      }
      if (btn.hasAttribute("data-more")) {
        const rest = btn.nextElementSibling;
        rest.hidden = false;
        btn.remove();
        rest.querySelector("button")?.focus({ preventScroll: true });
        return;
      }
      if (btn.dataset.list) {
        const r = view.querySelector(`#${cid}-${btn.dataset.list}-rest`);
        if (!r) return;
        const on = r.hidden;
        r.hidden = !on;
        r.classList.toggle("mo-appear", on);
        btn.setAttribute("aria-expanded", String(on));
        updateCounts();
        sizeMargin();
        return;
      }
      if (btn.dataset.every) {
        const openAll = btn.getAttribute("aria-expanded") !== "true";
        for (const y of view.querySelectorAll(`[data-of="${btn.dataset.every}"]`)) {
          const r = view.querySelector(`#${cid}-${y.dataset.list}-rest`);
          if (r) {
            r.hidden = !openAll;
            y.setAttribute("aria-expanded", String(openAll));
          }
        }
        btn.setAttribute("aria-expanded", String(openAll));
        updateCounts();
        sizeMargin();
        return;
      }

      const act = btn.hasAttribute("data-card-undo") ? "undo" : btn.hasAttribute("data-card-retry") ? "retry" : "save";
      const now = performance.now();
      if (act === lastAct && now < lock) return;
      lastAct = act;
      lock = now + 350;

      if (btn.hasAttribute("data-card-yes")) {
        if (btn.getAttribute("aria-disabled") === "true") return;
        const counts = countTicked();
        savedCount = counts.on;
        waitingLeft = counts.all - counts.on;
        if (o.failSave) {
          cardState = "not-saved";
          playMotion = true;
          render("retry");
          return;
        }
        if (spec.is130) {
          partsSaved = 60;
          cardState = "parts-stopped";
          playMotion = true;
          render("parts");
          Question.say(`Stopped at 60 of ${totalLines} lines. 60 are saved, ${totalLines - 60} are not saved yet.`);
          return;
        }
        cardState = "saved";
        playMotion = true;
        render("receipt");
        Question.say(`Saved ${plural(savedCount, "line")} for ${spec.title}. Undo is here until you leave this page.`);
        o.onSaved?.({ id: spec.id, state: "saved" });
        return;
      }
      if (btn.hasAttribute("data-go-on")) {
        savedCount = totalLines;
        waitingLeft = 0;
        cardState = "saved";
        playMotion = true;
        render("receipt");
        Question.say(`Saved all ${totalLines} lines for ${spec.title}. Undo is here until you leave this page.`);
        o.onSaved?.({ id: spec.id, state: "saved" });
        return;
      }
      if (btn.hasAttribute("data-stop-parts")) {
        Question.say(`60 lines stay saved. The remaining ${totalLines - 60} stay waiting.`);
        return;
      }
      if (btn.hasAttribute("data-card-undo")) {
        cardState = "undone";
        playMotion = true;
        render("undone");
        Question.say("Undone. Everything is back as it was.");
        o.onSaved?.({ id: spec.id, state: "open" });
        return;
      }
      if (btn.hasAttribute("data-card-retry")) {
        if (btn.getAttribute("aria-disabled")) return;
        btn.setAttribute("aria-disabled", "true");
        setTimeout(() => {
          if (btn.isConnected) btn.textContent = "Trying again";
        }, 240);
        setTimeout(() => {
          if (!btn.isConnected) return;
          cardState = "saved";
          playMotion = true;
          render("receipt");
          o.onSaved?.({ id: spec.id, state: "saved" });
        }, 480);
      }
    });

    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !e.defaultPrevented && view.querySelector(".pg-words")) {
        e.preventDefault();
        const from = closeWords();
        from?.focus({ preventScroll: true });
      }
    });

    el.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      const target = e.target.closest(".pg-n[data-n], .pg-src, .pg-line");
      if (target) light(target);
      else clearLight();
    });
    el.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "touch") clearLight();
    });

    render();
    return {
      el,
      title: () => view.querySelector(`#${cid}-h`),
      refit: sizeMargin,
      openAll: (id) => {
        const b = view.querySelector(`[data-list="${id}"], [data-every="${id}"]`);
        b?.click();
      },
      getState: () => cardState,
    };
  }

  return { mount };
})();
