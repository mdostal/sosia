// Home screen with the first-time automatic acceptance notice (rt-28b, Brief D).
// Exact notice text:
// "214 lines were taken in automatically, because your sources agree. None of it counts as your yes. Look · Undo all · Turn off"
// States: notice (default), undo-ask, undo-done, turned-off, answered (gone), copy.
(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const root = document.getElementById("page");
  const state = ask.get("state") || "notice";
  if (ask.get("text") === "200") document.documentElement.style.fontSize = "200%";

  const isCopy = state === "copy";
  let noticeState = isCopy || state === "answered" ? "gone" : state; // notice | undo-ask | undo-done | turned-off | gone

  const WAIT = [
    ["Larkspur Maps", "job card, 4 lines waiting"],
    ["Corrigan & Vale Print", "job card, 2 lines waiting"],
    ["Wheel truing", "certificate, 2017, from your profile on LinkedIn"],
    ["Lathe safety", "certificate, no date, from old-resume.pdf"],
  ];

  const count = (n, what, sub) => `<li><a href="#/in"><strong>${n}</strong> <span>${what}</span><small>${sub}</small></a></li>`;
  const miss = (n, what, held) => `<li><span class="q${held ? " held" : ""}" aria-hidden="true">${held ? "" : "?"}</span><span><strong>${n}</strong> ${what}</span></li>`;

  const live = document.createElement("div");
  live.className = "vh";
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  document.body.append(live);
  const announce = (msg) => {
    live.textContent = "";
    requestAnimationFrame(() => (live.textContent = msg));
  };

  function renderNotice() {
    if (noticeState === "gone") return "";
    if (noticeState === "undo-ask") {
      return `<section class="home-notice-wrap" aria-labelledby="auto-notice-h">
        <div class="auto-notice mo-appear">
          <div class="auto-notice-head">
            <h2 id="auto-notice-h" tabindex="-1">Undo all 214 lines?</h2>
            <button type="button" class="auto-notice-close" data-notice-close aria-label="Close notice">Close</button>
          </div>
          <p class="auto-notice-body">Lines you confirmed yourself since then stay on file. Everything else goes back to waiting, and you can take it in again in Waiting.</p>
          <div class="auto-acts" style="margin-top:12px">
            <button type="button" class="btn" data-notice-cancel>Cancel</button>
            <button type="button" class="btn" data-notice-confirm-undo>Undo all 214</button>
          </div>
        </div>
      </section>`;
    }
    if (noticeState === "undo-done") {
      return `<section class="home-notice-wrap" aria-labelledby="auto-notice-h">
        <div class="auto-notice mo-appear" role="status">
          <div class="auto-notice-head">
            <h2 id="auto-notice-h" tabindex="-1">206 lines undone</h2>
            <button type="button" class="auto-notice-close" data-notice-close aria-label="Close notice">Close</button>
          </div>
          <p class="auto-notice-body">206 lines went back to waiting. <strong>8 stayed</strong> because you confirmed them since.</p>
          <div class="auto-acts" style="margin-top:12px">
            <button type="button" class="btn" data-notice-again>Take it in again</button>
            <a class="lk" href="waiting.html?state=kept-yes">Open list</a>
          </div>
        </div>
      </section>`;
    }
    if (noticeState === "turned-off") {
      return `<section class="home-notice-wrap" aria-labelledby="auto-notice-h">
        <div class="auto-notice mo-appear" role="status">
          <div class="auto-notice-head">
            <h2 id="auto-notice-h" tabindex="-1">Automatic acceptance is off</h2>
            <button type="button" class="auto-notice-close" data-notice-close aria-label="Close notice">Close</button>
          </div>
          <p class="auto-notice-body">Off stops new ones. What was taken in stays; undo it in the list.</p>
          <div class="auto-acts" style="margin-top:12px">
            <a class="lk" href="waiting.html?state=off">Open Taken in automatically</a>
            <a class="lk" href="settings.html?state=off#automatic">Settings</a>
          </div>
        </div>
      </section>`;
    }
    return `<section class="home-notice-wrap" aria-labelledby="auto-notice-h">
      <div class="auto-notice">
        <div class="auto-notice-head">
          <h2 id="auto-notice-h">${Marks.mark("auto")}</h2>
          <button type="button" class="auto-notice-close" data-notice-close aria-label="Close notice">Close</button>
        </div>
        <p class="auto-notice-body"><strong>214 lines were taken in automatically</strong>, because your sources agree. None of it counts as your yes.</p>
        <div class="auto-notice-acts">
          <a class="lk" href="waiting.html" data-notice-look>Look</a>
          <span class="auto-notice-sep" aria-hidden="true">·</span>
          <button type="button" class="lk" data-notice-undo>Undo all</button>
          <span class="auto-notice-sep" aria-hidden="true">·</span>
          <button type="button" class="lk quiet" data-notice-off>Turn off</button>
        </div>
      </div>
    </section>`;
  }

  function render(focusSelector = null) {
    const hasNotice = noticeState !== "gone";
    root.innerHTML = `<h1 id="home-h" tabindex="-1">Your twin</h1>
      ${
        isCopy
          ? `<p class="auto-copy">It is a copy of what GigRadar holds. You can look at everything here; a yes or a no is said in GigRadar until your twin holds its own records. <a class="lk" href="#/own">Make it my own</a></p>`
          : ""
      }
      <div class="home home-auto${hasNotice ? "" : " no-notice"}">
        <section class="box1 ask home-ask">
          <h2>Try a question</h2>
          <p><a href="#/ask">“What am I best at, and what shows it?”</a></p>
          <p class="soft">Each sentence of the answer links to where it came from.</p>
        </section>
        ${renderNotice()}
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
              ${miss(4, "facts wait for your yes")}
              ${miss(2, "suggestions wait for your yes")}
              ${miss(3, "skills have no level yet")}
              ${miss(2, "pieces are held: they stay out of every answer", true)}
            </ul>
          </section>
          <section>
            <h2>Waiting for your yes</h2>
            <ul class="wait" style="margin-top:6px">
              ${WAIT.map(
                ([n, about]) =>
                  `<li class="w1"><a class="n" href="waiting.html?state=for-you" style="text-decoration:none;color:inherit"><b>${esc(n)}</b><small>${esc(about)}</small></a></li>`
              ).join("")}
            </ul>
            <a class="lk" href="waiting.html?state=for-you">Open Waiting</a>
          </section>
        </div>
      </div>`;

    if (focusSelector) {
      root.querySelector(focusSelector)?.focus({ preventScroll: true });
    }
  }

  root.addEventListener("click", (e) => {
    if (e.target.closest('a[href^="#/"]')) {
      e.preventDefault();
      return;
    }
    if (e.target.closest("[data-notice-undo]")) {
      noticeState = "undo-ask";
      render("[data-notice-cancel]");
      return;
    }
    if (e.target.closest("[data-notice-cancel]")) {
      noticeState = "notice";
      render("[data-notice-undo]");
      return;
    }
    if (e.target.closest("[data-notice-confirm-undo]")) {
      noticeState = "undo-done";
      announce("206 lines undone. 8 stayed because you confirmed them since.");
      render("#auto-notice-h");
      return;
    }
    if (e.target.closest("[data-notice-again]")) {
      noticeState = "notice";
      announce("The undone lines were taken in again.");
      render("#auto-notice-h");
      return;
    }
    if (e.target.closest("[data-notice-off]")) {
      noticeState = "turned-off";
      announce("Automatic acceptance turned off. What was taken in stays.");
      render("#auto-notice-h");
      return;
    }
    if (e.target.closest("[data-notice-close]")) {
      noticeState = "gone";
      announce("Notice closed.");
      render("#home-h");
      return;
    }
    if (e.target.closest("[data-notice-look]")) {
      // Allow navigation or dismiss in interactive demo when ?stay=1
      if (ask.has("stay")) {
        e.preventDefault();
        noticeState = "gone";
        render("#home-h");
      }
    }
  });

  render();
  document.fonts.ready.then(() => (document.body.dataset.ready = "1"));
})();
