// The way back: its words and its parts. The report has the shape of rt-43: { to, installVersion, lost: { yeses, added, ties, automatic, holds } }.
const Back = (() => {
  const NOW = "0.14.0", DAY = "4 January 2027";
  const num = (n, one, many) => `<b>${n || "No"}</b><span>${n === 1 ? one : many}`;
  /** `yeses` counts every accepted suggestion, also what was taken in automatically. That is never called a yes, so it is taken off here. */
  const lost = ({ yeses, added, ties, automatic, holds }) => [
    `${num(yeses - automatic, "yes you gave", "yeses you gave")}</span>`,
    `${num(automatic, "thing taken in automatically", "things taken in automatically")}</span>`,
    `${num(ties, "place where you used something", "places where you used something")}${ties ? '<small class="soft">Counted in the two lines above, too.</small>' : ""}</span>`,
    `${num(added, "paper you added", "papers you added")}</span>`,
    `${num(holds, "held paper", "held papers")}${holds ? `<small class="soft">The older Sosia does not know about holding. It may read ${holds === 1 ? "it" : "them"} and show what is in ${holds === 1 ? "it" : "them"}.</small>` : ""}</span>`,
  ];
  const report = (r, open) => `<h3 id="report-h" tabindex="-1">What you would lose</h3><div class="${open ? "mo-appear" : ""}"><p>All of this came after the update:</p><ul class="loss" aria-labelledby="report-h">${lost(r.lost).map((l) => `<li>${l}</li>`).join("")}</ul><p class="soft sm" style="margin-top:8px">Lost too, but not counted: noes you gave, recordings you added or held, and anything else you changed.</p>
<h3>What stays</h3><ul class="stays"><li>${icon("tick")}<span>What you made Sosia forget stays forgotten.</span></li><li>${icon("tick")}<span>Today’s twin is not deleted. It is kept aside on this computer.</span></li></ul>
<h3>What you do then</h3><p>Close Sosia and install version ${r.installVersion}. This version leaves your twin alone until you ask for the update.</p></div>`;
  const question = (still = false) => `<div role="group" class="asked" aria-labelledby="ask-h" aria-describedby="ask-p"><h3 id="ask-h" class="${still ? "" : "mo-appear"}">Go back to how it was before ${DAY}?</h3><p id="ask-p" class="${still ? "" : "mo-appear"}">You lose what came after the update. Once it has begun it cannot be stopped.</p><div class="acts"><button type="button" class="btn" data-do="cancel">Cancel</button><button type="button" class="btn" data-do="go">Go back to before the update</button></div></div>`;
  return { NOW, DAY, report, question };
})();
