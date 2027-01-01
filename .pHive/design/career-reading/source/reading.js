// Read my papers: every word of it. `r` has the shape of rt-73, { state, byOwner, read, left, held, close, msPerPaper, stopped }, and what GET /api/reading adds.
//   Reading.card(r)      the state, with its one button: Read my papers, Stop, Go on
//   Reading.kinds(r)     what is in, by kind, and what is not added yet
//   Reading.home(r)      the line on Home, or ""
//   Reading.said(r)      what a screen reader hears when the state changes
const Reading = (() => {
  const s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const who = (r) => r.who ?? "your Claude", Who = (r) => who(r).replace(/^./, (c) => c.toUpperCase());
  const found = (r) => (r.found?.jobs || r.found?.tech ? `${s(r.found.jobs, "job")}, ${s(r.found.tech, "technology", "technologies")}` : "nothing yet");
  const kept = (r) => `${r.n} of ${s(r.all, "paper is", "papers are")} done. What was found is kept: ${found(r)}.`;
  const soon = (ms) => { const min = Math.round(ms / 6e4); return min < 2 ? "A minute or two" : min < 55 ? `About ${Math.round(min / 5) * 5 || 5} minutes` : `About ${s(Math.max(1, Math.round(min / 60)), "hour")}`; };
  const time = (r) => (r.msPerPaper ? `${soon(r.msPerPaper * r.left)} left, going by the papers so far.` : r.all < 5 ? "" : "How long it takes can be said after five papers.");
  const open = (list, n, words) => `<button type="button" class="lk" data-list="${list}" aria-expanded="false">${n} ${words}</button>`;
  const li = (key, html) => `<li data-k="${key}">${html}</li>`;
  /** What goes, and what does not. Each number opens its list. The line for held papers is always there, so holding the first one moves nothing. */
  const ways = (r) => `<ul class="ways-of">${[
    r.left ? li("goes", `${open("goes", r.left, r.nobody ? "would go" : r.left === 1 ? "goes" : "go")}<span>to ${r.nobody ? "the one you choose" : who(r)}, with ${r.left === 1 ? "its" : "their"} whole text.</span>`) : "",
    r.held ? li("held", `${open("held", r.held, r.held === 1 ? "is held" : "are held")}<span>and ${r.held === 1 ? "does" : "do"} not go.</span>`) : li("held", "<span>None is held.</span>"),
    r.close ? li("close", `${open("close", r.close, r.close === 1 ? "is a close version" : "are close versions")}<span>of a longer one: offered, not read.</span>`) : "",
    r.after && r.failed ? li("failed", open("failed", r.failed, "could not be read")) : "",
    r.unlooked ? li("unlooked", `<span><b>${s(r.unlooked, "waits", "wait")}</b>: Sosia looks at ${r.unlooked === 1 ? "it" : "them"} first.</span>`) : ""].join("")}</ul>`;
  /** The same after the end. */
  const rest = (r) => { const t = [r.failed ? li("failed", open("failed", r.failed, "could not be read")) : "", r.held ? li("held", open("held", r.held, `held ${r.held === 1 ? "paper was" : "papers were"} not read`)) : "", r.close ? li("close", `${open("close", r.close, r.close === 1 ? "close version" : "close versions")}<span>offered, not read</span>`) : ""].join(""); return t && `<ul class="ways-of">${t}</ul>`; };
  const parts = (r) => { const [taken, q, one] = r.receipt; return [taken === null ? null : [taken, `${taken === 1 ? "line" : "lines"} taken in automatically`], [q, q === 1 ? "question" : "questions"], [one, "with one source so far"]].filter(Boolean); };
  const receipt = (r) => { const [taken, q] = r.receipt;
    return `<p>Found: ${found(r)}.</p><ul class="receipt">${parts(r).map(([n, w]) => `<li><a href="#"><b>${n}</b><span>${w}</span></a></li>`).join("")}</ul><p>${taken === null ? "What was found waits with <b>?</b>. One yes on the card of a job takes that job. There is no hurry." : q ? `Only the ${q === 1 ? "question asks" : "questions ask"} for you: your sources disagree there. The rest you can look at, or leave.` : "Nothing asks for you. You can look at it, or leave it."}</p>`; };
  /** The last receipt, small, under papers that came after it. */
  const last = (r) => (r.receipt ? `<p class="last">The last reading: ${parts(r).map(([n, w]) => `<a href="#">${n} ${w}</a>`).join(" ")}</p>` : "");
  const bar = (r) => `<div class="gone"><progress max="${r.all}" value="${r.n}" aria-labelledby="now"></progress><i class="mo-progress" style="--mo-done:${(100 * r.n) / r.all}%"></i></div>`;
  const button = (what, words, cls = "") => `<button type="button" class="btn ${cls} mo-press" data-do="${what}">${words}</button>`;
  const soft = (t) => `<p class="soft sm">${t}</p>`, cross = () => icon("cross");
  const oops = (t) => `<div class="nosave"><p class="mo-appear">${icon("cross")}<span>${t}</span></p></div>`;
  const head = (t) => `<h3 id="now" tabindex="-1">${t}</h3>`;
  const LEAVE = "You may leave this page. It goes on as long as Sosia runs.";
  const which = `<p class="which"><button type="button" class="lk" data-list="goes" aria-expanded="false">Which papers</button></p>`;
  const badly = (r) => (r.failed ? `<p>${s(r.failed, "paper")} could not be read so far.</p>` : "");
  const not = (r, title, does) => ({ title: `${cross()}Not finished: ${title}`, bar: true, say: `<p>${kept(r)}</p><p>${does}</p>${which}`, short: `Not finished: ${r.n} of ${r.all}`, act: button("start", "Go on", "yes") });
  /** title: never fades, it can take the focus. say: what fades in with a new state. act: the one button. short: its words in the bar on the phone. */
  const CARD = {
    before: (r) => ({ title: r.after ? `${s(r.left, "more paper has", "more papers have")} not been read for where things belong.` : `${s(r.left + r.held + r.close + r.unlooked, "paper has", "papers have")} not been read for where things belong.`, say: ways(r), act: r.left ? button("start", r.trouble === "start" ? "Try again" : "Read my papers", "yes") : "",
      under: `${r.trouble === "start" ? oops("<b>The reading did not start.</b> Nothing was sent, and nothing was changed.") : ""}${r.left ? soft(`${r.here ? "Their text stays on this computer. " : `It uses the plan of ${who(r)}. `}${r.left >= 20 ? "It can take hours. " : ""}You may leave this page, and stop when you like.`) : ""}${r.after ? last(r) : ""}` }),
    going: (r) => ({ title: `Paper ${Math.min(r.n + 1, r.all)} of ${r.all}`, bar: true, say: `<p class="doc" id="doc">${esc(r.doc)}</p><p id="time" class="soft">${time(r)}</p><p id="found">Found so far: ${found(r)}</p>${badly(r)}${r.restarted ? "<p>Sosia was closed and opened again. The reading went on by itself.</p>" : ""}${which}`,
      short: r.trouble === "stop" ? "Not stopped: it still reads" : `Paper ${Math.min(r.n + 1, r.all)} of ${r.all}`, act: button("stop", "Stop"), under: `${r.trouble === "stop" ? oops("<b>Not stopped.</b> It is still reading. Press Stop again.") : ""}${soft(LEAVE)}` }),
    stopped: (r) => ({ title: `Stopped after ${r.n} of ${s(r.all, "paper")}`, bar: true, say: `<p>What was found is kept: ${found(r)}.</p>${badly(r)}<p>You stopped it, so it waits for you, also when Sosia starts again.</p>${which}`, short: `Stopped after ${r.n} of ${r.all}`, act: button("start", "Go on", "yes") }),
    limit: (r) => ({ title: `Waiting: the plan of ${who(r)} is used up for now`, bar: true, say: `<p>${kept(r)}</p><p>Sosia tries one paper every hour, next at ${r.next}. When that works, it goes on by itself.</p>${which}`, short: `Waiting at ${r.n} of ${r.all}`, act: button("start", "Go on now", "yes"), more: button("stop", "Stop trying") }),
    signed_out: (r) => not(r, `${who(r)} is not signed in`, 'Sign in at the computer Sosia runs on, then press Go on. <a href="#">How to sign in</a>'),
    offline: (r) => not(r, `Sosia cannot reach ${who(r)}`, "Look at the connection to the internet, then press Go on."),
    model_down: (r) => not(r, `${who(r)} is not running`, "Start it there, then press Go on."),
    other: (r) => ({ ...not(r, "the reading stopped", `${esc(r.stopped)} Press Go on to try again.`), more: '<a class="btn" href="#">Choose in Settings</a>' }),
    no_model: (r) => ({ ...(r.n ? not(r, "nobody is chosen to read", "Choose who thinks with your twin, then come back here.") : { title: `${s(r.left + r.held + r.close + r.unlooked, "paper waits", "papers wait")}, but nobody is chosen to read`, say: `${ways(r)}<p>Nothing was sent to anybody. Choose who thinks with your twin, then come back here.</p>` }), act: '<a class="btn yes" href="#">Choose in Settings</a>' }),
    pass: (r) => ({ title: `${s(r.read, "paper is", "papers are")} read. Now Sosia puts together what was found`, bar: true, say: "<p>It compares your sources with each other, on this computer. This takes a few minutes.</p>", short: "Putting it together" }),
    done: (r) => ({ title: r.failed ? `Finished: ${r.read} of ${r.all} papers are read` : `Finished: ${s(r.read, "paper is", "papers are")} read`, say: `${receipt(r)}${rest(r)}`, short: `${s(r.read, "paper is", "papers are")} read`, phone: button("see", "See what was found", "yes") }),
    nothing: (r) => ({ title: `All ${r.read} are read.`, say: "<p>What you add from now on waits here until you have it read.</p>" }),
    empty: () => ({ title: "There is nothing to read yet.", say: "<p>Drop a paper in the box above. A resume is a good first one.</p>" }),
    look: (r) => ({ title: `${s(r.papers, "paper")} can be read soon`, say: `<p>Sosia first looks at each one on this computer, and holds what looks private. It has looked at ${r.papers - r.unlooked}. Nothing goes to ${who(r)} before that is done.</p>${r.held ? `<ul class="ways-of">${li("held", open("held", r.held, r.held === 1 ? "is held so far" : "are held so far"))}</ul>` : ""}` }),
    mirror: () => ({ title: "Reading waits: this twin is a copy", say: '<p>What is found in your papers is written into your own records. This twin only shows what GigRadar holds, so there is no place for it yet. Nothing was sent.</p><p>Make it your own first, in <a href="#">Settings, Your records</a>.</p>' }),
    loading: () => ({ title: "Opening…", say: "" }),
    unknown: () => ({ title: `${cross()}Sosia could not look at your papers`, say: "<p>Nothing was sent, and nothing was changed.</p>", act: button("again", "Try again") }),
  };
  /** `fade`: a new state just came. `live`: it came while the page was open, so on the phone the bar with the button stays. */
  const card = (r, { fade = false, live = false } = {}) => { const c = CARD[r.state](r), inBar = c.short && (r.state === "going" || live), act = c.act ?? (inBar ? c.phone ?? "" : "");
    return `${head(c.title)}${c.bar ? bar(r) : ""}<div class="say${fade ? " mo-appear" : ""}" data-k="say-${r.state}">${c.say}</div>${act || c.more || inBar ? `<div class="acts1"><div class="do1${inBar ? " stopbar" : ""}${!c.act && inBar ? " only" : ""}"><span class="n" aria-hidden="true">${inBar ? c.short : ""}</span>${act}</div>${c.more ? `<div class="do1">${c.more}</div>` : ""}</div>` : ""}<div class="under-act">${c.under ?? ""}</div>`; };

  // ---- What is in
  const inWords = (k) => (k.byLine ? `${k.in} in, taken in line by line` : `${k.what ? s(k.in, k.what) : k.in} in, ${k.read >= k.in ? "all read" : k.read ? `${k.read} read, ${k.in - k.read} not read` : k.in === 1 ? "not read" : "none read"}`);
  const paper = (c) => `<li><b>${esc(c.name)}</b>: ${c.held ? "held, not shown" : `The certificate itself is not on file. <a href="#">Add the paper<span class="vh"> of ${esc(c.name)}</span>.</a>`}</li>`;
  const kind = (k, r) => { const own = r.state !== "mirror", site = k.id === "site", more = [k.close || k.held ? `<li class="soft">${[k.close ? `${k.close === 1 ? "1 is a close version" : `${k.close} are close versions`} of a longer one` : "", k.held ? `${k.held === 1 ? "1 is" : `${k.held} are`} held` : ""].filter(Boolean).join(", ")}</li>` : "", ...(own ? (k.papers ?? []).map(paper) : []), site && r.siteSays ? `<li id="site-says">${r.siteSays}</li>` : "", site && k.in && own ? '<li><a href="#" data-one>Add another page by its address.</a></li>' : ""].join("");
    return `<li data-k="${k.id}"${site ? ' id="site-row"' : ""}><span class="k">${k.name}</span><span class="w${k.in ? "" : " soft"}">${k.in ? inWords(k) : "not added yet"}</span>${own && site && r.pages !== false ? `<button type="button" class="btn act mo-press" data-site aria-expanded="false"${r.siteSays ? ' aria-describedby="site-says"' : ""}>${r.siteSays ? "Open" : k.in ? "Find more pages" : "Find its pages"}${r.siteSays ? '<span class="vh">: your website</span>' : ""}</button>` : own && !k.in ? `<button type="button" class="btn act mo-press">Add<span class="vh"> ${k.add}</span></button>` : ""}${more ? `<ul class="more1">${more}</ul>` : ""}</li>`; };
  const kinds = (r) => (r.kinds ? `<h3 id="in-h">What is in</h3><ul class="kinds" aria-labelledby="in-h">${r.kinds.map((k) => kind(k, r)).join("")}</ul>` : "");

  // ---- Home: one line while it runs, while it waits for something, and the receipt until the owner has seen it
  const home = (r) => { const go = (t) => `<a href="#">${t}</a>`, line = (t, link, cls = "") => `<div class="athome${cls}"><p>${t}</p>${link}</div>`, waits = (why) => line(`Reading your papers waits at ${r.n} of ${r.all}: ${why}.`, go("What to do"), " needs");
    if (r.state === "going") return line(`Your papers are being read: paper ${r.n + 1} of ${r.all}.`, go("See how far it is"));
    if (r.state === "pass") return line("Your papers are read. Sosia is putting together what was found.", go("Open"));
    if (r.state === "limit") return line(`Reading your papers waits at ${r.n} of ${r.all}: the plan of ${who(r)} is used up for now. Sosia tries again at ${r.next}.`, go("Open"));
    const why = { signed_out: `${who(r)} is not signed in`, offline: `Sosia cannot reach ${who(r)}`, no_model: r.n ? "nobody is chosen to read" : null, model_down: `${who(r)} is not running`, other: "it stopped" }[r.state]; if (why) return waits(why);
    return r.state === "done" ? line(`${r.failed ? `${r.read} of ${r.all} papers are read.` : "Your papers are read."}`, `${parts(r).map(([n, w]) => go(`${n} ${w}`)).join("")}<button type="button" class="lk" data-seen>Close<span class="vh"> this message</span></button>`) : ""; };
  /** Said once, when the state changes. */
  const said = (r) => { const at = `${r.n} of ${r.all} papers are done, and what was found is kept.`;
    return { going: `Paper ${r.n + 1} of ${r.all}.`, stopped: `Stopped after ${r.n}. What was found is kept.`, limit: `The reading waits: the plan of ${who(r)} is used up for now. ${at} Sosia tries again at ${r.next}.`, signed_out: `The reading stopped: ${who(r)} is not signed in. ${at}`, offline: `The reading stopped: Sosia cannot reach ${who(r)}. ${at}`, model_down: `The reading stopped: ${who(r)} is not running. ${at}`, other: `The reading stopped. ${r.stopped} ${at}`, no_model: `The reading stopped: nobody is chosen to read. ${at}`, pass: "The papers are read. Sosia puts together what was found.", done: `Finished. ${r.read} of ${r.all} papers are read.` }[r.state] ?? ""; };
  return { card, kinds, home, said, s, oops, soft, button, who, Who };
})();
