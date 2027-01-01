// The pages of a website: every word and state of it. For rt-70. `w` is { state, host, pages, more, taken, missed, at }.
const Site = (() => {
  const s = Reading.s, btn = Reading.button;
  const NOTEXT = "This page shows nothing without scripts. Save it and add the file.";
  const top = (t) => `<div class="head" data-k="head"><h3 id="under-h" tabindex="-1">${t}</h3><button type="button" class="btn" data-shut>Close</button></div>`;
  const ask = (w, trouble = "") => `<form class="ask1" data-find novalidate><label>The address of your website<input class="field" type="url" inputmode="url" autocomplete="url" value="${esc(w.typed ?? "")}"${trouble ? ' aria-invalid="true"' : ""} aria-describedby="${trouble ? "addr-oops " : ""}addr-help" placeholder="https://"></label><button type="submit" class="btn mo-press">Find its pages</button></form><p class="soft sm" id="addr-help">Sosia looks one step further on the same site, never on another, and lists 60 pages at most.</p>${trouble ? `<div id="addr-oops">${Reading.oops(trouble)}</div>` : ""}`;
  const row = (p, i) => `<li><label class="page1"><input type="checkbox" data-tick="${i}"${p.on ? " checked" : ""}><span class="t"><b>${esc(p.title)}</b><span class="a">${esc(p.url)}</span></span>${p.had ? '<span class="n1 soft">On file already. Tick it to look for a newer version.</span>' : ""}</label></li>`;
  const ticked = (w) => w.pages.filter((p) => p.on).length, take = (n) => (n ? `Take ${s(n, "page")}` : "Take no page");
  const list = (w) => `${w.more ? "<p><b>There are more than 60.</b> These are the first 60; add others by their address.</p>" : ""}<ul class="site" aria-labelledby="under-h">${w.pages.map(row).join("")}</ul>
<div class="take"><button type="button" class="btn yes mo-press" data-take${ticked(w) ? "" : ' aria-disabled="true"'}>${take(ticked(w))}</button>${w.pages.length > 1 ? '<button type="button" class="lk" data-all>All</button><button type="button" class="lk" data-none>None</button>' : ""}<span class="soft" id="none-said">${ticked(w) ? "" : "Tick the pages you want."}</span></div>`;
  const miss = (m, i) => `<li><b>${esc(m.title)}</b> <span class="soft">${esc(m.url)}</span><p>${m.why}</p>${m.again ? `<button type="button" class="lk" data-retry="${i}">Try again<span class="vh">: ${esc(m.title)}</span></button>` : ""}</li>`;
  const VIEW = {
    ask: (w) => top("Your website") + ask(w),
    looking: (w) => `${top("Your website")}<p id="site-now" tabindex="-1"><b>Looking for the pages of ${esc(w.host)}.</b></p><p>This may take some minutes. You may leave this page and come back.</p><div class="do1">${btn("site-stop", "Stop looking")}</div>`,
    list: (w) => `${top(`${s(w.pages.length, "page")} on ${esc(w.host)}. Tick the ones about your work.`)}${list(w)}`,
    one: (w) => `${top(`One page on ${esc(w.host)}`)}<p>Sosia found no other pages from there.</p>${list(w)}`,
    notext: (w) => `${top(esc(w.host))}<p>${NOTEXT}</p><div class="do1"><button type="button" class="btn mo-press">Add the file</button><button type="button" class="lk" data-other>Another address</button></div>`,
    away: (w) => top("Your website") + ask(w, `<b>Not opened.</b> ${esc(w.host)} leads to another site, ${esc(w.to)}. Give that address if it is yours.`),
    unreached: (w) => top("Your website") + ask(w, `<b>Sosia could not open ${esc(w.host)}.</b> Nothing was taken. Look at the address, and try again.`),
    notype: (w) => top("Your website") + ask(w, "<b>That is no address of a website.</b> It looks like this: https://marlo.example"),
    taking: (w) => `${top("Your website")}<p id="site-now" tabindex="-1"><b>Taking page ${w.at} of ${w.of}.</b></p><p>You may leave this page. It goes on.</p>`,
    done: (w) => `${top("Your website")}<p id="site-now" tabindex="-1"><b>${w.taken} taken.</b></p>${w.taken ? `<p>${w.taken === 1 ? "It is on file now, but not read" : "They are on file now, but not read"} for where things belong.</p><div class="do1">${btn("to-start", "Go to Read my papers")}</div>` : ""}${w.missed.length ? `<h4 style="margin-top:20px">${w.missed.length} ${w.missed.some((m) => m.left) ? "were not taken" : "could not be read"}:</h4><ul class="missed">${w.missed.map(miss).join("")}</ul>` : ""}`,
    mirror: () => `${top("Your website")}<p>This twin is a copy of what GigRadar holds, so it cannot take pages. Make it your own first, in <a href="#">Settings, Your records</a>.</p>`,
  };
  /** On the line "Your website" while this part is closed: what goes on without it. */
  const says = (w) => ({ looking: `Looking for the pages of ${esc(w.host)}.`, list: `${s(w.pages?.length, "page")} found. Tick the ones you want.`, one: "One page found.", taking: `Taking page ${w.at} of ${w.of}.`, done: `${w.taken} taken${w.missed?.length ? `, ${w.missed.length} not` : ""}.` })[w.state] ?? "";
  return { says, view: (w) => VIEW[w.state](w), ticked, take, NOTEXT };
})();
