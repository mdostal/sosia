// Home — showing the quiet Search-by-meaning first-index line while building, and absent once built (Brief H, rt-93).
(() => {
  const root = document.getElementById("page");
  if (ask.get("text") === "200") document.documentElement.style.fontSize = "200%";

  const search = ask.get("search") || "building"; // building | on
  const isCopy = ask.get("mode") === "copy";

  const WAIT = [
    ["Wheel truing", "certificate, 2017, from your profile on LinkedIn"],
    ["Lathe safety", "certificate, no date, from old-resume.pdf"],
    ["Wheel building", "suggested skill, from an interview"],
    ["Stock planning", "suggested skill, from order-book-notes.md"],
    ["Paint mixing", "skill, level not set"],
  ];

  const count = (n, what, sub) =>
    `<li><a href="#"><strong>${n}</strong> <span>${esc(what)}</span><small>${esc(sub)}</small></a></li>`;
  const miss = (n, what, held) =>
    `<li><span class="q${held ? " held" : ""}" aria-hidden="true">${held ? "" : "?"}</span><span><strong>${n}</strong> ${esc(what)}</span></li>`;

  const copyBanner = isCopy
    ? `<div class="cf-banner" role="note"><p>It is a copy of what GigRadar holds. You can look at everything here; a yes or a no waits until your twin holds its own records. <a class="lk" href="settings.html?group=records&mode=copy">Make it my own</a></p></div>`
    : "";

  const searchLine =
    search === "building"
      ? `<div class="home-search-line mo-appear" role="status">
          <span><strong>Search by meaning is being built</strong> (1,200 of 8,400). Search by words works meanwhile.</span>
          <a class="lk" href="settings.html?group=app&search=building">See Search in Settings</a>
        </div>`
      : "";

  root.innerHTML = `<h1>Your twin</h1>${copyBanner}${searchLine}
    <div class="home">
      <div>
        <div class="trio">
          <section class="box1 ask">
            <h2>Try a question</h2>
            <p><a href="#">“What am I best at, and what shows it?”</a></p>
            <p class="soft">Each sentence of the answer links to where it came from.</p>
          </section>
          <section class="box1">
            <h2>First steps</h2>
            <p class="soft">3 of 4 done</p>
            <ol class="first">
              ${["Add a file", "Say yes to a fact", "Choose who thinks with your twin"]
                .map((s) => `<li>${icon("tick")}<span>${esc(s)}<span class="vh">, done</span></span></li>`)
                .join("")}
              <li class="to"><a href="#">Ask your twin something</a></li>
            </ol>
          </section>
          <section class="box1">
            <h2>How you sound</h2>
            <p>You stopped at card 3 of 5. It is as you left it.</p>
            <a class="btn yes" href="#">Go on</a>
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
      <div>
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
                `<li class="w1"><button type="button" class="n"><b>${esc(n)}</b><small>${esc(about)}</small></button>${
                  isCopy
                    ? ""
                    : `<span class="yn"><button type="button" class="btn yes" aria-label="Yes, ${esc(n)}">Yes</button><button type="button" class="btn" aria-label="No, ${esc(n)}">No</button></span>`
                }</li>`
            ).join("")}
          </ul>
          <a class="lk" href="#">and 1 more waits for your yes</a>
        </section>
      </div>
    </div>`;

  root.addEventListener("click", (e) => {
    if (e.target.closest('a[href="#"]')) e.preventDefault();
  });

  document.fonts.ready.then(() => (document.body.dataset.ready = "1"));
})();
