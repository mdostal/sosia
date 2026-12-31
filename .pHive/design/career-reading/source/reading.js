// Read my papers: every word of it. `r` has the shape of rt-73, { state, byOwner, read, left, held, close, msPerPaper, stopped }, and what GET /api/reading adds.
//   Reading.card(r)      the state, with its one button: Read my papers, Stop, Go on
//   Reading.kinds(r)     what is in, by kind, and what is not added yet
//   Reading.home(r)      the line on Home, or ""
//   Reading.said(r)      what a screen reader hears when the state changes
const Reading = (() => {
  const s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`, all = (r) => r.read + r.left;
  const who = (r) => r.who ?? "your Claude", Who = (r) => who(r).replace(/^./, (c) => c.toUpperCase());
  const found = (r) => (r.found?.jobs ? `${s(r.found.jobs, "job")}, ${s(r.found.tech, "technology", "technologies")}` : "nothing yet");
  const kept = (r) => `${r.read} of ${s(all(r), "paper is", "papers are")} read. What was found is kept: ${found(r)}.`;
  const soon = (ms) => { const min = Math.round(ms / 6e4); return min < 2 ? "A minute or two" : min < 55 ? `About ${Math.round(min / 5) * 5 || 5} minutes` : `About ${s(Math.max(1, Math.round(min / 60)), "hour")}`; };
  const time = (r) => (r.msPerPaper ? `${soon(r.msPerPaper * r.left)} left, going by the papers so far.` : "How long it takes can be said after five papers.");
  const open = (list, n, words) => `<button type="button" class="lk" data-list="${list}" aria-expanded="false">${n} ${words}</button>`;
  /** What goes, and what does not. Each number opens its list. */
  const ways = (r) => `<ul class="ways-of">${[
    r.left ? `<li id="n-goes">${open("goes", r.left, r.left === 1 ? "goes" : "go")}<span>to ${who(r)}, with ${r.left === 1 ? "its" : "their"} whole text.</span></li>` : "",
    r.held ? `<li id="n-held">${open("held", r.held, r.held === 1 ? "is held" : "are held")}<span>and ${r.held === 1 ? "does" : "do"} not go.</span></li>` : "",
    r.close ? `<li id="n-close">${open("close", r.close, r.close === 1 ? "is a close version" : "are close versions")}<span>of a longer one: offered, not read.</span></li>` : ""].join("")}</ul>`;
  /** The same after the end. */
  const rest = (r) => { const li = [r.failed ? `<li>${open("failed", r.failed, "could not be read")}</li>` : "", r.held ? `<li>${open("held", r.held, `held ${r.held === 1 ? "paper was" : "papers were"} not read`)}</li>` : "", r.close ? `<li>${open("close", r.close, r.close === 1 ? "close version" : "close versions")}<span>offered, not read</span></li>` : ""].join(""); return li && `<ul class="ways-of">${li}</ul>`; };
  const receipt = (r) => { const [taken, questions, one] = r.receipt, line = (n, words) => `<li><a href="#"><b>${n}</b><span>${words}</span></a></li>`;
    return `<ul class="receipt">${taken === null ? "" : line(taken, `${taken === 1 ? "line" : "lines"} taken in automatically`)}${line(questions, questions === 1 ? "question" : "questions")}${line(one, "with one source so far")}</ul><p>${questions ? `Only the ${questions === 1 ? "question asks" : "questions ask"} for you: your sources disagree there.` : "Nothing asks for you."} The rest you can look at, or leave.</p>`; };
  const bar = (r) => `<div class="gone"><progress max="${all(r)}" value="${r.read}" aria-labelledby="now"></progress><i class="mo-progress" style="--mo-done:${(100 * r.read) / all(r)}%"></i></div>`;
  const button = (what, words, cls = "") => `<button type="button" class="btn ${cls} mo-press" data-do="${what}">${words}</button>`;
  const does = (...b) => `<div class="do1">${b.join("")}</div>`, soft = (t) => `<p class="soft sm">${t}</p>`, cross = () => icon("cross");
  const oops = (t) => `<div class="nosave" role="alert"><p class="mo-appear">${icon("cross")}<span>${t}</span></p></div>`;
  const head = (t) => `<h3 id="now" tabindex="-1">${t}</h3>`;
  const LEAVE = "You may leave this page. It goes on as long as Sosia runs.";
  const which = `<p style="margin:0"><button type="button" class="lk" data-list="goes" aria-expanded="false">Which papers</button></p>`;
  /** [what fades in, the button and what stands under it] */
  const CARD = {
    before: (r) => [`${head(`${s(r.left + r.held + r.close, r.fresh ? "new paper has" : "paper has", r.fresh ? "new papers have" : "papers have")} not been read for where things belong.`)}${ways(r)}`,
      r.left ? `${does(button("start", r.trouble === "start" ? "Try again" : "Read my papers", "yes"))}${r.trouble === "start" ? oops("<b>The reading did not start.</b> Nothing was sent, and nothing was changed.") : ""}${soft(`${r.here ? "Their text stays on this computer. It can take hours." : `It uses the plan of ${who(r)} and can take hours.`} You may leave this page, and stop when you like.`)}` : ""],
    going: (r) => [`${head(`Paper ${r.read + 1} of ${all(r)}`)}<p class="doc" id="doc">${esc(r.doc)}</p>${bar(r)}<p id="time" class="soft">${time(r)}</p><p id="found">Found so far: ${found(r)}</p>${r.restarted ? "<p>Sosia was closed and opened again. The reading went on by itself.</p>" : ""}${which}`,
      `<div class="do1 stopbar"><span class="n" aria-hidden="true">Paper ${r.read + 1} of ${all(r)}</span>${button("stop", "Stop")}</div>${r.trouble === "stop" ? oops("<b>Not stopped.</b> It is still reading. Press Stop again.") : ""}${soft(LEAVE)}`],
    stopped: (r) => [`${head(`Stopped after ${r.read} of ${s(all(r), "paper")}`)}${bar(r)}<p>What was found is kept: ${found(r)}.</p><p>You stopped it, so it waits for you, also when Sosia starts again.</p>${which}`, does(button("start", "Go on", "yes"))],
    limit: (r) => [`${head(`Waiting: the plan of ${who(r)} is used up for now`)}${bar(r)}<p>${kept(r)}</p><p>Sosia tries one paper every hour, next at ${r.next}. When that works, it goes on by itself.</p>${which}`, does(button("start", "Go on now", "yes"), button("stop", "Stop trying"))],
    signed_out: (r) => [`${head(`${cross()}Not finished: ${who(r)} is not signed in`)}${bar(r)}<p>${kept(r)}</p><p>Sign in at the computer Sosia runs on, then press Go on. <a href="#">How to sign in</a></p>${which}`, does(button("start", "Go on", "yes"))],
    offline: (r) => [`${head(`${cross()}Not finished: Sosia cannot reach ${who(r)}`)}${bar(r)}<p>${kept(r)}</p><p>Look at the connection to the internet, then press Go on.</p>${which}`, does(button("start", "Go on", "yes"))],
    no_model: (r) => [`${head(r.read ? `${cross()}Not finished: nobody is chosen to read` : `${s(r.left + r.held + r.close, "paper waits", "papers wait")}, but nobody is chosen to read them`)}${r.read ? `${bar(r)}<p>${kept(r)}</p>` : "<p>Nothing was sent to anybody.</p>"}<p>Choose who thinks with your twin, then come back here.</p>${which}`, does('<a class="btn yes" href="#">Choose in Settings</a>')],
    done: (r) => [`${head(r.failed ? `Finished: ${r.read} of ${all(r)} papers are read` : `Finished: ${s(r.read, "paper is", "papers are")} read`)}${receipt(r)}${rest(r)}`, ""],
    nothing: (r) => [`${head(`All ${r.read} are read.`)}<p>What you add from now on waits here until you have it read.</p>`, ""],
    empty: () => [`${head("There is nothing to read yet.")}<p>Drop a paper in the box above. A resume is a good first one.</p>`, ""],
    look: (r) => [`${head(`${s(r.all, "paper")} can be read soon`)}<p>Sosia first looks at each one on this computer, and holds what looks private. It has looked at ${r.looked}. Nothing goes to ${who(r)} before that is done.</p>${r.held ? `<ul class="ways-of"><li>${open("held", r.held, r.held === 1 ? "is held so far" : "are held so far")}</li></ul>` : ""}`, ""],
    mirror: () => [`${head("Reading waits: this twin is a copy")}<p>What is found in your papers is written into your own records. This twin only shows what GigRadar holds, so there is no place for it yet. Nothing was sent.</p><p>Make it your own first, in <a href="#">Settings, Your records</a>.</p>`, ""],
    loading: () => [`${head("Opening…")}`, ""],
    unknown: () => [`${head(`${cross()}Sosia could not look at your papers`)}<p>Nothing was sent, and nothing was changed.</p>`, does(button("again", "Try again"))],
  };
  const card = (r, fade = false) => { const [a, b] = CARD[r.state](r); return `<div${fade ? ' class="mo-appear"' : ""}>${a}</div>${b}`; };

  // ---- What is in
  const inWords = (k) => (k.byLine ? `${k.in} in, taken in line by line` : `${k.what ? s(k.in, k.what) : k.in} in, ${k.read >= k.in ? "all read" : k.read ? `${k.read} read, ${k.in - k.read} not read` : k.in === 1 ? "not read" : "none read"}`);
  const paper = (c) => `<li><b>${esc(c.name)}</b>: ${c.held ? "held, not shown" : `The certificate itself is not on file. <a href="#">Add the paper<span class="vh"> of ${esc(c.name)}</span>.</a>`}</li>`;
  const kind = (k, r) => { const own = r.state !== "mirror", site = k.id === "site", more = [k.close ? `<li class="soft">${k.close === 1 ? "1 is a close version" : `${k.close} are close versions`} of a longer one</li>` : "", k.id === "notes" && k.in && r.held ? `<li class="soft">${r.held === 1 ? "1 is" : `${r.held} are`} held</li>` : "", ...(own ? (k.papers ?? []).map(paper) : []), site && k.in && own ? '<li><a href="#" data-one>Add another page by its address.</a></li>' : ""].join("");
    return `<li${site ? ' id="site-row"' : ""}><span class="k">${k.name}</span><span class="w${k.in ? "" : " soft"}">${k.in ? inWords(k) : "not added yet"}</span>${own && site && r.pages !== false ? `<button type="button" class="btn act mo-press" data-site aria-expanded="false">${k.in ? "Find more pages" : "Find its pages"}</button>` : own && !k.in ? `<button type="button" class="btn act mo-press">Add<span class="vh"> ${k.add}</span></button>` : ""}${more ? `<ul class="more1">${more}</ul>` : ""}</li>`; };
  const kinds = (r) => (r.kinds ? `<h3 id="in-h">What is in</h3><ul class="kinds" aria-labelledby="in-h">${r.kinds.map((k) => kind(k, r)).join("")}</ul>` : "");

  // ---- Home: one line while it runs, while it waits for something, and the receipt until the owner has seen it
  const home = (r) => { const go = (t) => `<a href="#">${t}</a>`, line = (t, link, cls = "") => `<div class="athome${cls}"><p>${t}</p>${link}</div>`;
    if (r.state === "going") return line(`Your papers are being read: paper ${r.read + 1} of ${all(r)}.`, go("See how far it is"));
    if (r.state === "limit") return line(`Reading your papers waits at ${r.read} of ${all(r)}: the plan of ${who(r)} is used up for now. Sosia tries again at ${r.next}.`, go("Open"));
    if (r.state === "signed_out") return line(`Reading your papers waits at ${r.read} of ${all(r)}: ${who(r)} is not signed in.`, go("What to do"), " ask");
    if (r.state === "offline") return line(`Reading your papers waits at ${r.read} of ${all(r)}: Sosia cannot reach ${who(r)}.`, go("What to do"), " ask");
    if (r.state === "no_model" && r.read) return line(`Reading your papers waits at ${r.read} of ${all(r)}: nobody is chosen to read.`, go("What to do"), " ask");
    if (r.state === "done") { const [taken, q, one] = r.receipt; return line(`${r.failed ? `${r.read} of ${all(r)} papers are read.` : "Your papers are read."}`, `${taken === null ? "" : go(`${s(taken, "line")} taken in automatically`)}${go(s(q, "question"))}${go(`${one} with one source so far`)}<button type="button" class="lk" data-seen>Close<span class="vh"> this message</span></button>`); }
    return ""; };
  const said = (r) => ({ going: `Paper ${r.read + 1} of ${all(r)}.${r.restarted ? " It went on by itself." : ""}`, stopped: `Stopped after ${r.read}. What was found is kept.`, done: `Finished. ${r.read} of ${all(r)} papers are read.` })[r.state] ?? "";
  return { card, kinds, home, said, ways, time, found, all, s, oops, soft, button, who, Who };
})();
