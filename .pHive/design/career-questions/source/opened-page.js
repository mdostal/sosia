// Opened timeline page (page.html): shows the exact same "Which one is right?" block
// directly under the head of an opened employer/career page.
(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const root = document.getElementById("page");
  const state = ask.get("state") || "open";
  const qKey = ask.get("q") || (state === "saysno" ? "saysno" : "years");
  const isCopy = state === "copy";
  if (ask.get("text") === "200") document.documentElement.style.fontSize = "200%";

  const qObj = QData.QUESTIONS[qKey] || QData.QUESTIONS.years;
  const spec = QData.makeLarkspurCard();

  // Build numbered map of sources for this opened page
  const numbers = new Map();
  const addNum = (k) => {
    if (!numbers.has(k)) numbers.set(k, numbers.size + 1);
  };
  for (const s of qObj.sides) for (const src of s.sources) addNum(src.k);
  for (const b of spec.blocks) {
    for (const l of b.lines) {
      if (l.question) continue;
      for (const k of [...(l.src ?? []), ...(l.no ?? [])]) addNum(k);
      for (const sub of l.subs ?? []) {
        for (const sl of sub.lines) for (const k of [...(sl.src ?? []), ...(sl.no ?? [])]) addNum(k);
      }
    }
  }

  const head = document.createElement("div");
  head.innerHTML = `<p class="pg-when" style="margin-bottom:6px"><a class="lk" href="timeline.html">Timeline</a> / Larkspur Maps</p>
    <h1>Larkspur Maps</h1>
    ${isCopy ? '<p class="wait-copy">It is a copy of what GigRadar holds. You can open every source here; answering waits until your twin holds its own records. <a class="lk" href="#/own">Make it my own</a></p>' : ""}`;
  head.addEventListener("click", (e) => {
    if (e.target.closest('a[href^="#/"]')) e.preventDefault();
  });
  root.append(head);

  const shell = document.createElement("section");
  shell.className = "opened pg";
  shell.setAttribute("aria-labelledby", "op-h");
  shell.innerHTML = `<div class="pg-view">
    <div class="pg-top">
      <div class="hd">
        <div class="pg-hl">
          <div class="ex-head">
            <h2 id="op-h" tabindex="-1">Larkspur Maps</h2>
            <p>2018 or 2019 to 2022 · 2 roles, 3 projects and 2 clients</p>
            <p>${Marks.partsHtml([
              { state: "auto", text: "7 confirmed or automatic" },
              { state: "conflict", text: "1 question to answer" },
              { state: "one", text: "3 with one source so far" },
            ])}</p>
          </div>
        </div>
        <a class="btn" href="waiting.html?state=from-timeline#card-larkspur">Open full card</a>
      </div>
    </div>
    <div class="pg-cols">
      <div class="pg-claims">
        <div id="op-question-slot"></div>
        <div class="pg-block">
          <h3 class="pg-h" id="op-roles">Roles <span class="pg-c">2</span></h3>
          <ul class="pg-ul" aria-labelledby="op-roles">
            <li class="pg-row"><div class="pg-line"><span class="pg-t"><span class="pg-b">Senior software developer</span> <span class="pg-when pg-nb">Jun 2014 to Feb 2018</span><span class="jc-also">Also written as: Developer</span></span><span class="pg-e"><span class="pg-m">${Marks.mark("auto", { alone: true })}</span><span class="pg-ns"><b class="pg-no">${numbers.get("cv18")}</b><b class="pg-no">${numbers.get("cv16")}</b><b class="pg-no">${numbers.get("ref")}</b></span></span></div></li>
            <li class="pg-row"><div class="pg-line"><span class="pg-t"><span class="pg-b">Software developer</span> <span class="pg-when pg-nb">Sep 2012 to May 2014</span></span><span class="pg-e"><span class="pg-m">${Marks.mark("waiting", { alone: true })}</span><span class="pg-ns"><b class="pg-no">${numbers.get("li")}</b><b class="pg-no">${numbers.get("old")}</b></span></span></div></li>
          </ul>
        </div>
        <div class="pg-block">
          <h3 class="pg-h" id="op-projects">Projects <span class="pg-c">2</span></h3>
          <ul class="pg-ul" aria-labelledby="op-projects">
            <li class="pg-row">
              <div class="pg-line"><span class="pg-t"><span class="pg-b">Print orders</span> <span class="pg-when">Feb 2016 to Aug 2017, <span class="pg-whom">for Tansy &amp; Rook</span></span> <span class="jc-one">one source so far</span></span><span class="pg-e"><span class="pg-m">${Marks.mark("one", { alone: true })}</span><span class="pg-ns"><b class="pg-no">${numbers.get("cv18")}</b></span></span></div>
            </li>
            <li class="pg-row">
              <div class="pg-line"><span class="pg-t"><span class="pg-b">Map tile service</span> <span class="pg-when">Mar 2013 to Oct 2015</span></span><span class="pg-e"><span class="pg-m">${Marks.mark("auto", { alone: true })}</span><span class="pg-ns"><b class="pg-no">${numbers.get("notes")}</b><b class="pg-no">${numbers.get("repo")}</b><b class="pg-no">${numbers.get("li")}</b></span></span></div>
            </li>
          </ul>
        </div>
      </div>
      <div class="pg-edge" aria-hidden="true"></div>
      <div class="pg-margin">
        <h3 class="pg-h" id="op-src">Where it is written <span class="pg-c">${numbers.size}</span></h3>
        <ol class="pg-ol" aria-labelledby="op-src">
          ${[...numbers.entries()]
            .map(
              ([k, n]) =>
                `<li class="pg-src" data-s="${k}"><div class="pg-sh"><button type="button" class="pg-sb" data-open-s="${k}"><b class="pg-no">${n}</b><span><span class="pg-sn">${esc(QData.SRC[k][0])}</span><small>${esc(QData.SRC[k][1])}</small></span></button></div></li>`
            )
            .join("")}
        </ol>
      </div>
    </div>
  </div>`;

  const initMap = {
    open: { initialState: "open" },
    saysno: { initialState: "open" },
    "something-else": { initialState: "something-else", otherValue: "2017" },
    saved: { initialState: "saved", savedLabel: qObj.sides[0].button },
    "dont-know": { initialState: "dont-know" },
    later: { initialState: "later" },
    "not-saved": { initialState: "not-saved", savedLabel: qObj.sides[0].button },
    copy: { initialState: "open", copy: true },
  };
  const qInst = Question.mount(qObj, {
    level: 3,
    numbers,
    ...(initMap[state] || {}),
    failNext: ask.has("fail"),
  });
  shell.querySelector("#op-question-slot").replaceWith(qInst.el);

  shell.addEventListener("click", (e) => {
    const sb = e.target.closest("[data-open-s]");
    if (!sb) return;
    const k = sb.dataset.openS;
    Question.Paper.open(k, "page 1", `Mentions <mark>Larkspur Maps</mark> in ${esc(QData.SRC[k][0])}.`, sb);
  });

  root.append(shell);
  document.fonts.ready.then(() => (document.body.dataset.ready = "1"));
})();
