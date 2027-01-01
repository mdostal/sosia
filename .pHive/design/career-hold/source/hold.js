// Holding a paper: every word of it, and the three places it stands in. A hold has the shape of rt-55: { state, by, reason }.
//   Hold.why(h)                    why it is held, in plain words
//   Hold.cell(paper, h, now)       the state cell of a line in "Added lately"
//   Hold.does(h)                   the same in the list before "Read my papers"
//   Hold.button(paper, h, now)     the one control: Hold this paper, Let it go. It keeps its place and its size
//   Hold.notSaved(paper, h)        the message under it when the press was not kept, with Try again
//   Hold.panel(paper, h, now)      the part of an opened paper
//   Hold.said(paper, h, now)       what a screen reader hears after a press
// `now` is what just happened to this paper: null | "saving" | "slow" | "held" | "free" | "failed". It is not kept.
const Hold = (() => {
  const LOOKS = "It looks like health, legal or tax.";
  const WHY = { owner: "You held it.", health: LOOKS, legal: LOOKS, tax: LOOKS, someone_else: "It seems to be about someone else.", unsure: "Sosia is not sure, so it is held." };
  const held = (h) => h.state === "held";
  const why = (h) => WHY[h.reason];
  const DOES = "A held paper is not read and not searched, and nothing from it is shown or used. What was found in it goes, and comes back when you let it go.";
  const act = (h) => (held(h) ? "Let it go" : "Hold this paper");
  const BACK = "Let go. Your twin may use it again.";
  const kept = (h) => `${held(h) ? "It is still held" : "It is not held"}, and nothing was changed.`;
  const notSaved = (p, h) => `<div class="nosave"><p class="mo-appear">${icon("cross")}<span><b>Not saved.</b> ${kept(h)}</span></p><button type="button" class="lk" data-again="${p.id}">Try again<span class="vh">: ${act(h).toLowerCase()}: ${esc(p.name)}</span></button></div>`;
  /** A mark and its words. The pill never stands alone. */
  const heldLine = (h) => `${Marks.mark("held")} <span>${why(h)}</span>`;
  const cell = (p, h, now) => held(h) ? heldLine(h) : now === "free" ? BACK : h.state === "not_looked_at" ? '<span class="soft">Not looked at yet</span>' : p.says;
  const does = (h) => held(h) ? `<b>Does not go to your Claude.</b> ${heldLine(h)}` : h.state === "not_looked_at" ? "<b>Does not go yet.</b> Sosia has not looked at it." : "<b>Goes to your Claude.</b>";
  const words = (h, now) => now === "slow" ? (held(h) ? "Letting go…" : "Holding…") : act(h); // "slow": saving takes more than 240 ms
  // The words that are seen come first in its name; after them what a list needs: which paper.
  const busy = (now) => now === "saving" || now === "slow";
  // `about` is the id of the words that say what holding does.
  const button = (p, h, now, { cls = "lk", about = "" } = {}) => `<button type="button" class="${cls} hold mo-press" data-hold="${p.id}"${about ? ` aria-describedby="${about}"` : ""}${busy(now) ? ' aria-disabled="true"' : ""}>${words(h, now)}<span class="vh">: ${esc(p.name)}</span></button>`;
  const panel = (p, h, now, { mirror = false, name = false, loud = true } = {}) => `<section class="part holding" aria-labelledby="hold-h"><h3 id="hold-h">Holding ${name ? "the paper it comes from" : "this paper"}</h3>${name ? `<p><b>${esc(p.name)}</b></p>` : ""}${mirror
    ? "<p>This twin is a copy of what GigRadar holds, so no paper can be held here. Make it your own first.</p><p><a href=\"#\">Settings, Your records</a></p>"
    : `<p class="is${loud && (now === "held" || now === "free") ? " mo-appear" : ""}">${held(h) ? heldLine(h) : now === "free" ? BACK : h.state === "not_looked_at" ? "Sosia has not looked at this paper yet. It is not read before that." : "Your twin uses this paper."}</p><p class="soft sm" id="does-this">${DOES} What your Claude has read before cannot be called back.</p>
<div class="acts">${button(p, h, now, { cls: "btn", about: "does-this" })}${held(h) ? `<button type="button" class="lk" data-show="${p.id}">Show it to me<span class="vh">: ${esc(p.name)}</span></button>` : ""}</div>${loud && now === "failed" ? notSaved(p, h) : ""}`}</section>`;
  const said = (p, h, now) => now === "failed" ? `Not saved: ${p.name}. ${kept(h)}` : now === "held" ? `Held: ${p.name}. ${why(h)}` : now === "free" ? `Let go: ${p.name}. Your twin may use it again.` : "";
  return { held, why, DOES, BACK, cell, does, button, notSaved, panel, said };
})();
