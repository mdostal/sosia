// Home screen (home.html): approved Home layout + "Your sources disagree" block
// using the exact same Question component as job cards and opened pages.
// At >=1100px: right column. At <1100px (phones): directly after "Try a question".
(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const root = document.getElementById("page");
  const state = ask.get("state") || "three";
  const isCopy = state === "copy";
  if (ask.get("text") === "200") document.documentElement.style.fontSize = "200%";

  const WAIT = [
    ["Larkspur Maps", "job card, 10 lines waiting"],
    ["Corrigan & Vale Print", "job card, 6 lines waiting"],
    ["Orderbase specialist", "certificate, version unsure"],
    ["Print orders", "project, one source so far"],
  ];

  const count = (n, what, sub) => `<li><a href="#/in"><strong>${n}</strong> <span>${what}</span><small>${sub}</small></a></li>`;
  const miss = (n, what, held) => `<li><span class="q${held ? " held" : ""}" aria-hidden="true">${held ? "" : "?"}</span><span><strong>${n}</strong> ${what}</span></li>`;

  const BATCH_1 = [QData.QUESTIONS.years, QData.QUESTIONS.spelling, QData.QUESTIONS.stay];
  const BATCH_2 = [QData.QUESTIONS["jobs-eng"], QData.QUESTIONS.saysno, QData.QUESTIONS.version];

  // Build Home grid:
  // DOM order matches mobile reading order AND desktop flow without gaps:
  // 1. Try a question          -> desktop col 1, row 1
  // 2. Your sources disagree   -> desktop col 2, row 1 / span 2 (omitted when state === "none")
  // 3. First steps + Sound + In it -> desktop col 1, row 2 / span 2
  // 4. What is missing + Waiting   -> desktop col 2, row 3 (or row 1 / span 3 when state === "none")
  const hasQuestions = state !== "none";

  root.innerHTML = `<h1>Your twin</h1>
    ${
      isCopy
        ? `<p class="copy">It is a copy of what GigRadar holds. You can look at everything here; a yes or a no is said in GigRadar until your twin holds its own records. <a class="lk" href="#/own">Make it my own</a></p>`
        : ""
    }
    <div class="home home-with-q${hasQuestions ? "" : " no-q"}">
      <section class="box1 ask home-ask">
        <h2>Try a question</h2>
        <p><a href="#/ask">“What am I best at, and what shows it?”</a></p>
        <p class="soft">Each sentence of the answer links to where it came from.</p>
      </section>
      ${hasQuestions ? `<section class="home-q-wrap" id="home-q" aria-labelledby="home-q-h"></section>` : ""}
      <div class="home-left-more">
        <div class="trio">
          <section class="box1">
            <h2>First steps</h2>
            <p class="soft">3 of 4 done</p>
            <ol class="first">
              ${["Add a file", "Say yes to a fact", "Choose who thinks with your twin"]
                .map((s) => `<li>${icon("tick")}<span>${s}<span class="vh">, done</span></span></li>`)
                .join("")}
              <li class="to"><a href="#/ask">Ask your twin something</a></li>
            </ol>
          </section>
          <section class="box1">
            <h2>How you sound</h2>
            <p>You stopped at card 3 of 5. It is as you left it.</p>
            <a class="btn yes" href="#/sound">Go on</a>
          </section>
        </div>
        <section>
          <h2>In it</h2>
          <ul class="counts">
            ${count(64, "facts", "60 confirmed by you")}
            ${count(18, "skills", "15 with a level")}
            ${count(41, "pieces of evidence", "from files and recordings")}
            ${count(37, "passages", "in your own words")}
          </ul>
        </section>
      </div>
      <div class="home-right-more">
        <section>
          <h2>What is missing</h2>
          <ul class="miss">
            ${hasQuestions ? miss(state === "ten" ? 14 : 6, "questions where sources disagree") : ""}
            ${miss(4, "job cards wait for your yes")}
            ${miss(3, "skills have no level yet")}
            ${miss(2, "pieces are held: they stay out of every answer", true)}
          </ul>
        </section>
        <section>
          <h2>Waiting for your yes</h2>
          <ul class="wait" style="margin-top:6px">
            ${WAIT.map(
              ([n, about]) =>
                `<li class="w1"><a class="n" href="waiting.html" style="text-decoration:none;color:inherit"><b>${esc(n)}</b><small>${esc(about)}</small></a></li>`
            ).join("")}
          </ul>
          <a class="lk" href="waiting.html">Open Waiting</a>
        </section>
      </div>
    </div>`;

  // Inject Home grid overrides matching our zero-gap layout
  const style = document.createElement("style");
  style.textContent = `
    .home-with-q{display:grid;gap:24px;margin-top:16px}
    .home-left-more,.home-right-more{display:grid;gap:24px;align-content:start;min-width:0}
    @media(min-width:1100px){
      .home-with-q{grid-template-columns:minmax(0,1fr) 380px;grid-template-rows:auto auto auto;gap:24px 40px;align-items:start}
      .home-ask{grid-column:1;grid-row:1}
      .home-q-wrap{grid-column:2;grid-row:1 / span 2;min-width:0}
      .home-left-more{grid-column:1;grid-row:2 / span 2}
      .home-right-more{grid-column:2;grid-row:3}
      .home-with-q.no-q .home-right-more{grid-column:2;grid-row:1 / span 3}
    }
    .home-left-more .trio{display:grid;gap:16px}
    @media(min-width:1100px){.home-left-more .trio{grid-template-columns:1fr 1fr}}
  `;
  document.head.append(style);

  root.addEventListener("click", (e) => {
    if (e.target.closest('a[href^="#/"]')) e.preventDefault();
  });

  if (hasQuestions) {
    const host = document.getElementById("home-q");
    let batch = 0;

    function mountHomeQuestions(list, { subNote = "", initFirst = null, showDoneOnly = false } = {}) {
      host.innerHTML = `<div class="home-q-head">
          <h2 id="home-q-h">Your sources disagree</h2>
          ${subNote ? `<p class="home-q-sub">${esc(subNote)}</p>` : ""}
        </div>`;

      if (showDoneOnly) {
        const end = document.createElement("div");
        end.className = "wait-end";
        end.innerHTML = `<h3 id="home-done-h" tabindex="-1">That is enough for now</h3>
          <p>You answered three questions. Three more are waiting if you want to keep going.</p>
          <div class="actions"><button type="button" class="btn yes mo-press" data-home-next>Next three</button></div>`;
        end.querySelector("[data-home-next]").addEventListener("click", () => {
          batch++;
          mountHomeQuestions(BATCH_2, { subNote: "Showing the next three questions." });
          host.querySelector(".qb-h")?.focus({ preventScroll: true });
        });
        host.append(end);
        return;
      }

      const qList = document.createElement("div");
      qList.className = "home-q-list";
      const answered = new Set();
      let endAdded = false;

      list.forEach((q, idx) => {
        const extra = idx === 0 && initFirst ? initFirst : {};
        const inst = Question.mount(q, {
          level: 3,
          copy: isCopy,
          showAboutLink: true,
          ...extra,
          onAnswer: ({ id, state: next }) => {
            if (next === "open") answered.delete(id);
            else answered.add(id);
            if (!endAdded && answered.size >= list.length) {
              endAdded = true;
              const end = document.createElement("div");
              end.className = "wait-end mo-appear";
              end.innerHTML = `<h3>That is enough for now</h3>
                <p>You answered three questions. More are waiting if you want to go on.</p>
                <div class="actions"><button type="button" class="btn yes mo-press" data-home-next>Next three</button></div>`;
              end.querySelector("[data-home-next]").addEventListener("click", () => {
                batch++;
                mountHomeQuestions(BATCH_2, { subNote: "Showing the next three questions." });
                host.querySelector(".qb-h")?.focus({ preventScroll: true });
              });
              host.append(end);
            }
          },
        });
        qList.append(inst.el);
      });
      host.append(qList);
    }

    if (state === "done") {
      mountHomeQuestions(BATCH_1, { showDoneOnly: true });
    } else if (state === "ten") {
      mountHomeQuestions(BATCH_1, {
        subNote: "10 that matter most. The other differences stand at their jobs.",
      });
    } else if (state === "saved") {
      mountHomeQuestions(BATCH_1, {
        subNote: "Up to three at a time. Answer here or on the job card.",
        initFirst: { initialState: "saved", savedLabel: "2018" },
      });
    } else if (state === "later") {
      mountHomeQuestions(BATCH_1, {
        subNote: "Up to three at a time. Answer here or on the job card.",
        initFirst: { initialState: "later" },
      });
    } else if (state === "not-saved") {
      mountHomeQuestions(BATCH_1, {
        subNote: "Up to three at a time. Answer here or on the job card.",
        initFirst: { initialState: "not-saved", savedLabel: "2018" },
      });
    } else {
      mountHomeQuestions(BATCH_1, {
        subNote: "Up to three at a time. Answer here or on the job card.",
      });
    }
  }

  document.fonts.ready.then(() => (document.body.dataset.ready = "1"));
})();
