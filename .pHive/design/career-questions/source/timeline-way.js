// Timeline way to the card (timeline.html):
// Clicking a "?" on "What you worked with" opens the item and gives "Answer on the card"
// leading straight to waiting.html?state=from-timeline#card-larkspur.
// Never says "cannot take your answer yet".
(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const root = document.getElementById("page");
  const state = ask.get("state") || "open";
  const answered = state === "answered";
  if (ask.get("text") === "200") document.documentElement.style.fontSize = "200%";

  const ITEMS = [
    {
      id: "orderbase",
      name: "Orderbase",
      when: "2009 to 2017 · 2 employers",
      waiting: !answered,
      cardTitle: "Larkspur Maps",
      cardHref: "waiting.html?state=from-timeline#card-larkspur",
      meanwhileHref: "waiting.html?state=answered-meanwhile",
      spans: [
        { from: 2009, to: 2012, kind: "confirmed", label: "Corrigan & Vale Print, 2009 to 2012, confirmed" },
        { from: 2016, to: 2017, kind: answered ? "confirmed" : "waiting", label: answered ? "Larkspur Maps, 2016 to 2017, confirmed" : "Larkspur Maps, 2016 to 2017, waiting for your yes" },
      ],
      quote: "Print orders: moved order desk for Tansy &amp; Rook to <mark>Orderbase</mark>.",
      source: "cv18",
      place: "page 1",
    },
    {
      id: "press-tools",
      name: "Press tools",
      when: "2009 to 2019 · stay unsure",
      waiting: true,
      cardTitle: "Corrigan & Vale Print",
      cardHref: "waiting.html?state=q-stay#card-corrigan",
      meanwhileHref: "waiting.html?state=answered-meanwhile",
      spans: [
        { from: 2009, to: 2012, kind: "waiting", label: "Corrigan & Vale Print, 2009 to 2012, waiting for your yes" },
        { from: 2018, to: 2019, kind: "waiting", label: "Corrigan & Vale Print, 2018 to 2019, waiting for your yes" },
      ],
      quote: "Used <mark>Press tools at Corrigan &amp; Vale Print</mark>.",
      source: "old",
      place: "page 2",
    },
    {
      id: "typescript",
      name: "TypeScript",
      when: "2016 to 2022 · confirmed",
      waiting: false,
      cardTitle: "Larkspur Maps",
      cardHref: "page.html",
      spans: [{ from: 2016, to: 2022, kind: "confirmed", label: "Larkspur Maps and Bramblewick Cycles, 2016 to 2022, confirmed" }],
      quote: "Print orders front end built in <mark>TypeScript</mark>.",
      source: "cv18",
      place: "page 1",
    },
  ];

  let openId = "orderbase";

  function barHtml(it) {
    const startYear = 2009;
    const total = 2025 - startYear;
    const segs = it.spans
      .map((s) => {
        const left = (((s.from - startYear) / total) * 100).toFixed(1);
        const width = Math.max(((s.to - s.from) / total) * 100, 10).toFixed(1);
        const cls = s.kind === "waiting" ? "seg is-wait" : "seg is-you";
        const q = s.kind === "waiting" ? '<span class="seg-q" aria-hidden="true">?</span>' : "";
        return `<span class="${cls}" style="left:${left}%;width:${width}%" title="${esc(s.label)}">${q}</span>`;
      })
      .join("");
    return `<div class="tl-track" aria-hidden="true">${segs}</div>`;
  }

  function render() {
    root.innerHTML = `<div class="tl-head">
        <h1>Timeline</h1>
        <p class="tl-sub">What you worked with. Any bar with a question mark has lines waiting for your yes on its card.</p>
      </div>
      ${
        answered
          ? `<div class="tl-done-banner" role="status"><strong>Saved from Larkspur Maps.</strong> Orderbase is now confirmed on your timeline and the question mark is gone.</div>`
          : ""
      }
      <section aria-labelledby="tl-sec-h">
        <h2 id="tl-sec-h">What you worked with</h2>
        <div class="tl-list">
          ${ITEMS.map((it) => {
            const isOpen = openId === it.id;
            const mark = it.waiting ? Marks.mark("waiting", { alone: true }) : Marks.mark("yes", { alone: true });
            return `<div class="tl-row" data-item="${it.id}">
              <button type="button" class="tl-btn" data-toggle="${it.id}" aria-expanded="${isOpen}" aria-controls="tl-p-${it.id}">
                <span class="tl-name">${mark}<span>${esc(it.name)}</span></span>
                <span class="tl-bar-wrap">${barHtml(it)}</span>
                <span class="tl-meta">${esc(it.when)}</span>
              </button>
              <div class="tl-panel mo-appear" id="tl-p-${it.id}"${isOpen ? "" : " hidden"}>
                <div class="tl-panel-h">
                  <h3 tabindex="-1">${esc(it.name)} at ${esc(it.cardTitle)}</h3>
                  <span>${it.waiting ? Marks.mark("waiting") : Marks.mark("yes")}</span>
                </div>
                <div class="tl-quotes">
                  <blockquote>“${it.quote}”</blockquote>
                  <p>${esc(QData.SRC[it.source][0])}, ${esc(it.place)} · <button type="button" class="lk src" data-tl-paper="${it.source}" data-tl-place="${esc(it.place)}" data-tl-quote="${esc(it.quote)}">Open the paper</button></p>
                </div>
                ${
                  it.waiting
                    ? `<div class="tl-lead">
                        <p><strong>${esc(it.cardTitle)}</strong> has lines waiting for your yes, including ${esc(it.name)}.</p>
                        <a class="btn yes mo-press" href="${it.cardHref}">Answer on the card</a>
                      </div>
                      <p class="pg-when" style="margin-top:8px"><a class="lk" href="page.html">Open ${esc(it.cardTitle)} page</a></p>`
                    : `<p class="pg-when">Confirmed by you. <a class="lk" href="page.html">Open ${esc(it.cardTitle)} page</a></p>`
                }
              </div>
            </div>`;
          }).join("")}
        </div>
      </section>`;
  }

  // Inline track styling (only brand tokens)
  const st = document.createElement("style");
  st.textContent = `
    .tl-track{position:relative;height:20px;background:var(--paper);border:1px solid var(--line);border-radius:var(--radius-small);overflow:hidden}
    .tl-track .seg{position:absolute;top:2px;bottom:2px;border-radius:4px;display:grid;place-items:center}
    .tl-track .seg.is-you{background:var(--twin-text);border:1px solid var(--twin-text)}
    .tl-track .seg.is-wait{background:var(--you-pale);border:1.5px solid var(--ink);color:var(--on-you-field);font:700 0.75rem/1 var(--font-body)}
    @media(forced-colors:active){.tl-track{border-color:CanvasText;background:Canvas}.tl-track .seg.is-you{background:Highlight;border-color:CanvasText}.tl-track .seg.is-wait{background:Canvas;border-color:CanvasText;color:CanvasText}}
  `;
  document.head.append(st);

  root.addEventListener("click", (e) => {
    const t = e.target.closest("[data-toggle]");
    if (t) {
      openId = openId === t.dataset.toggle ? null : t.dataset.toggle;
      render();
      if (openId) root.querySelector(`#tl-p-${openId} h3`)?.focus({ preventScroll: true });
      return;
    }
    const p = e.target.closest("[data-tl-paper]");
    if (p) {
      Question.Paper.open(p.dataset.tlPaper, p.dataset.tlPlace, p.dataset.tlQuote, p);
    }
  });

  render();
  document.fonts.ready.then(() => (document.body.dataset.ready = "1"));
})();
