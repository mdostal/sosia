// Waiting screen (waiting.html): job cards with ticks, all 6 questions, and every required state.
(() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const root = document.getElementById("page");
  const state = ask.get("state") || "full";
  if (ask.get("text") === "200") document.documentElement.style.fontSize = "200%";

  const cardsMount = [];
  let batchIndex = 0;

  function makeEndBar({ totalDone = 3, moreLeft = 4, onNext }) {
    const end = document.createElement("section");
    end.className = "wait-end mo-appear";
    end.setAttribute("aria-labelledby", "wait-end-h");
    end.innerHTML = `<h2 id="wait-end-h" tabindex="-1">That is enough for now</h2>
      <p>You went through ${totalDone} cards. ${moreLeft} more cards are still waiting whenever you want to come back.</p>
      <div class="actions">
        <button type="button" class="btn yes mo-press" data-next-three>Next three</button>
        <a class="btn" href="timeline.html">Back to timeline</a>
      </div>`;
    end.querySelector("[data-next-three]").addEventListener("click", () => {
      onNext?.();
    });
    return end;
  }

  function renderHeader({ copy = false, countText = "Showing at most three cards at a time. Every undisputed line starts ticked; untick anything you want to leave out." } = {}) {
    const h = document.createElement("div");
    h.innerHTML = `<div class="wait-head">
        <div>
          <h1>Waiting for your yes</h1>
          <p class="wait-sub">${esc(countText)}</p>
        </div>
      </div>
      ${copy ? '<p class="wait-copy">It is a copy of what GigRadar holds. You can open every source here; saying yes waits until your twin holds its own records. <a class="lk" href="#/own">Make it my own</a></p>' : ""}
      <nav class="wait-tabs" aria-label="Waiting sections">
        <a class="tab" href="waiting.html" aria-current="page">Career cards</a>
        <a class="tab" href="#/waiting-other">Other waiting</a>
      </nav>`;
    h.addEventListener("click", (e) => {
      if (e.target.closest('a[href^="#/"]')) e.preventDefault();
    });
    return h;
  }

  function mountStack(specs, opts = {}) {
    const stack = document.createElement("div");
    stack.className = "wait-stack";
    const savedIds = new Set(opts.preSavedIds ?? []);
    let endShown = false;

    const checkBatchDone = () => {
      if (opts.noBatchEnd || endShown) return;
      if (specs.length >= 3 && savedIds.size >= specs.length) {
        endShown = true;
        const bar = makeEndBar({
          totalDone: specs.length,
          moreLeft: batchIndex === 0 ? 4 : 1,
          onNext: () => {
            batchIndex++;
            const nextSpecs = QData.makeNextBatchCards();
            stack.replaceWith(mountStack(nextSpecs, { noBatchEnd: true }));
            const firstH = root.querySelector(".jc-card h2");
            firstH?.focus({ preventScroll: true });
            Question.say("Showing the next three cards.");
          },
        });
        stack.append(bar);
      }
    };

    for (const s of specs) {
      const cardOpts = {
        copy: !!opts.copy,
        cardState: opts.cardStateFor?.(s) || "",
        questionInit: opts.questionInitFor?.(s) || {},
        failSave: !!opts.failSave,
        onSaved: ({ id, state: next }) => {
          if (next === "saved") savedIds.add(id);
          else savedIds.delete(id);
          checkBatchDone();
        },
      };
      const c = JobCard.mount(s, cardOpts);
      cardsMount.push(c);
      stack.append(c.el);
    }

    if (opts.showEndBar) {
      endShown = true;
      stack.append(
        makeEndBar({
          totalDone: 3,
          moreLeft: 4,
          onNext: () => {
            batchIndex++;
            const nextSpecs = QData.makeNextBatchCards();
            stack.replaceWith(mountStack(nextSpecs, { noBatchEnd: true }));
            root.querySelector(".jc-card h2")?.focus({ preventScroll: true });
            Question.say("Showing the next three cards.");
          },
        })
      );
    }
    return stack;
  }

  // ---- Route by ?state=
  const isCopy = state === "copy";

  if (state === "nothing") {
    document.querySelectorAll(".nav .count, .bar .count").forEach((c) => c.remove());
    root.append(renderHeader({ countText: "Everything your sources could confirm or ask about is settled for now." }));
    const box = document.createElement("section");
    box.className = "wait-nothing";
    box.setAttribute("aria-labelledby", "nothing-h");
    box.innerHTML = `<h2 id="nothing-h">Nothing asks for you</h2>
      <p>Nothing asks for you. <a class="plain-link" href="#/one-source">180 lines have one source so far</a></p>`;
    box.querySelector(".plain-link").addEventListener("click", (e) => e.preventDefault());
    root.append(box);
  } else if (state === "three-done") {
    root.append(renderHeader({ countText: "Three cards answered. Stop here or go on with the next three." }));
    const specs = [QData.makeLarkspurCard(), QData.makeCorriganCard(), QData.makeBramblewickShortCard()];
    root.append(
      mountStack(specs, {
        cardStateFor: () => "saved",
        preSavedIds: specs.map((s) => s.id),
        showEndBar: true,
      })
    );
  } else if (state === "q-years") {
    root.append(renderHeader());
    root.append(mountStack([QData.makeLarkspurCard()], { noBatchEnd: true }));
  } else if (state === "q-jobs") {
    root.append(
      renderHeader({
        countText:
          "One job or two: shown for different trades, different ranks, and contrasting titles in the same years. “Developer” and “Senior software developer” stay one ticked line with both wordings under sources.",
      })
    );
    root.append(
      mountStack(
        [
          QData.makeCorriganCard({ includeSpelling: false, includeStay: false, includeJobsEng: true }),
          QData.makeLarkspurCard({ includeJobsQ: true }),
        ],
        { noBatchEnd: true }
      )
    );
  } else if (state === "q-spelling") {
    root.append(renderHeader());
    root.append(mountStack([QData.makeCorriganCard({ includeSpelling: true, includeStay: false })], { noBatchEnd: true }));
  } else if (state === "q-saysno") {
    root.append(renderHeader());
    root.append(mountStack([QData.makeLarkspurCard()], { noBatchEnd: true }));
  } else if (state === "q-version") {
    root.append(renderHeader());
    root.append(mountStack([QData.makeGiverFullCard()], { noBatchEnd: true }));
  } else if (state === "q-stay") {
    root.append(renderHeader());
    root.append(mountStack([QData.makeCorriganCard({ includeSpelling: false, includeStay: true })], { noBatchEnd: true }));
  } else if (state === "something-else") {
    root.append(renderHeader());
    root.append(
      mountStack([QData.makeLarkspurCard()], {
        noBatchEnd: true,
        questionInitFor: () => ({ years: { state: "something-else", otherValue: "2017" } }),
      })
    );
  } else if (state === "dont-know") {
    root.append(renderHeader());
    root.append(
      mountStack([QData.makeLarkspurCard()], {
        noBatchEnd: true,
        questionInitFor: () => ({ years: { state: "dont-know" } }),
      })
    );
  } else if (state === "later") {
    root.append(renderHeader());
    root.append(
      mountStack([QData.makeLarkspurCard()], {
        noBatchEnd: true,
        questionInitFor: () => ({ years: { state: "later" } }),
      })
    );
  } else if (state === "saved") {
    root.append(renderHeader());
    root.append(
      mountStack([QData.makeLarkspurCard()], {
        noBatchEnd: true,
        cardStateFor: () => "saved",
      })
    );
  } else if (state === "undone") {
    root.append(renderHeader());
    root.append(
      mountStack([QData.makeLarkspurCard()], {
        noBatchEnd: true,
        cardStateFor: () => "undone",
      })
    );
  } else if (state === "not-saved") {
    root.append(renderHeader());
    root.append(
      mountStack([QData.makeLarkspurCard()], {
        noBatchEnd: true,
        cardStateFor: () => "not-saved",
        questionInitFor: () => ({ years: { state: "not-saved", savedLabel: "2018" } }),
      })
    );
  } else if (state === "half-done") {
    root.append(renderHeader());
    root.append(
      mountStack([QData.makeLarkspurCard({ halfDone: true })], {
        noBatchEnd: true,
        questionInitFor: () => ({ years: { state: "saved", savedLabel: "2018" } }),
      })
    );
  } else if (state === "line-changed") {
    root.append(renderHeader());
    root.append(
      mountStack([QData.makeLarkspurCard({ lineChanged: true })], {
        noBatchEnd: true,
        cardStateFor: () => "line-changed",
      })
    );
  } else if (state === "giver-full") {
    root.append(renderHeader());
    root.append(mountStack([QData.makeGiverFullCard()], { noBatchEnd: true }));
  } else if (state === "giver-few") {
    root.append(renderHeader());
    root.append(mountStack([QData.makeGiverFewCard()], { noBatchEnd: true }));
  } else if (state === "no-employer-full") {
    root.append(renderHeader());
    root.append(mountStack([QData.makeNoEmployerFullCard()], { noBatchEnd: true }));
  } else if (state === "no-employer-few") {
    root.append(renderHeader());
    root.append(mountStack([QData.makeNoEmployerFewCard()], { noBatchEnd: true }));
  } else if (state === "card-130-progress") {
    root.append(renderHeader({ countText: "A card with 130 lines saves in parts, roles and projects first." }));
    root.append(
      mountStack([QData.makeCard130()], {
        noBatchEnd: true,
        cardStateFor: () => "parts-running",
      })
    );
  } else if (state === "card-130-stopped") {
    root.append(renderHeader({ countText: "A card with 130 lines saves in parts, roles and projects first." }));
    root.append(
      mountStack([QData.makeCard130()], {
        noBatchEnd: true,
        cardStateFor: () => "parts-stopped",
      })
    );
  } else if (state === "from-timeline") {
    root.append(renderHeader());
    root.append(
      mountStack(
        [
          QData.makeLarkspurCard({ timelineContext: true }),
          QData.makeCorriganCard(),
          QData.makeBramblewickShortCard(),
        ],
        {}
      )
    );
  } else if (state === "answered-meanwhile") {
    root.append(renderHeader());
    const banner = document.createElement("div");
    banner.className = "wait-banner mo-appear";
    banner.setAttribute("role", "status");
    banner.setAttribute("tabindex", "-1");
    banner.innerHTML = `<p><strong>This was already answered.</strong> Here are the cards still waiting.</p>
      <p><a class="lk" href="timeline.html?state=answered">Back to timeline</a></p>`;
    root.append(banner);
    root.append(mountStack([QData.makeCorriganCard(), QData.makeBramblewickShortCard()], { noBatchEnd: true }));
  } else if (isCopy) {
    root.append(renderHeader({ copy: true, countText: "Read-only view of waiting cards while this twin is a copy of GigRadar." }));
    root.append(
      mountStack([QData.makeLarkspurCard(), QData.makeCorriganCard()], {
        copy: true,
        noBatchEnd: true,
      })
    );
  } else {
    // Default "full": 3 cards max (Larkspur Maps, Corrigan & Vale Print, Bramblewick Cycles)
    root.append(renderHeader());
    root.append(
      mountStack([QData.makeLarkspurCard(), QData.makeCorriganCard(), QData.makeBramblewickShortCard()], {
        failSave: ask.has("fail"),
      })
    );
  }

  addEventListener("resize", () => {
    for (const c of cardsMount) c.refit();
  });
  document.fonts.ready.then(() => (document.body.dataset.ready = "1"));
})();
