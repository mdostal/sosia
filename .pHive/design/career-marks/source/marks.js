// How sure and why: the marks, the words, the explanation box and years-from. One name on the page: Marks.
// In a page: a plain script. In Node: `await import("./marks.js")`, then globalThis.Marks. Everything above "In the browser" is pure.
globalThis.Marks = (() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  // ---- 1. The states. The only table: pills, shapes, key, box and page all read it.
  const STATES = {
    yes: { word: "Yes", shape: null },
    auto: { word: "Taken in", spoken: "Taken in automatically", shape: "half" },
    waiting: { word: "Not yet", shape: "ask" },
    conflict: { word: "Which one?", shape: "ask" }, // two values: years, titles
    disagree: { word: "Sources disagree", shape: "ask" }, // yes or no: "which one?" would not fit
    saysno: { word: "Says no", shape: "cross" },
    youno: { word: "You said no", shape: "cross" },
    held: { word: "Held", shape: "held" },
    one: { word: "One source so far", shape: null }, // on the chart it is drawn as `waiting`: see drawn()
  };
  const spoken = (state) => STATES[state].spoken ?? STATES[state].word;
  /** What the piece is in. A moment in a talk claims nothing, so it has no state. A dispute is data (`differ`), so its state follows from it. Held, and the owner's own yes or no, come before any dispute. */
  const settled = (p) => ["held", "yes", "youno"].includes(p.state);
  const stateOf = (p) => (p.kind === "talk" ? null : p.differ && !settled(p) ? (p.differ.what === "use" ? "disagree" : "conflict") : p.state ?? null);
  /** How it is drawn. One source so far has "?" on the chart, or it would look like your yes. In lists and on pages it has soft words and no mark. */
  const drawn = (p, on = "chart") => { const s = stateOf(p); return s === "one" && on === "chart" ? "waiting" : s; };
  /** Does it stand on a chart, in a list, in a sentence? What is held, or what the owner said no to, does not: at most it is counted. */
  const shown = (p) => !["held", "youno"].includes(stateOf(p));
  /** A date that only the dispute knows is put in its place, so that nothing says "not on file" while two sources give it. A dispute that is settled is left out. */
  const filled = (p) => (p.differ && settled(p) ? { ...p, differ: undefined } : p.differ?.values && ["from", "to", "at"].includes(p.differ.what) && !p[p.differ.what] ? { ...p, [p.differ.what]: p.differ.values[0].value } : p);
  const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);

  // ---- 2. The shapes: 16 by 16, in currentColor, on whole pixels where they are straight.
  const SHAPES = {
    // 14 px square, outline 2 px, the right half solid from the middle: the twin's half is there, yours is open.
    half: '<path d="M1 1H15V15H1ZM3 3V13H8V3Z" fill="currentColor" fill-rule="evenodd" shape-rendering="crispEdges"/>',
    ask: '<circle class="mk-disc" cx="8" cy="8" r="7.25" stroke="currentColor" stroke-width="1.5"/><path d="M5.9 6.5a2.15 2.15 0 1 1 3.2 1.85C8.35 8.8 8 9.05 8 9.7M8 11.3v.9" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    cross: '<path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" stroke-width="2.25"/>',
    // A short pill lying down. Eight dashes, the same on every side.
    held: '<rect x="1" y="4" width="14" height="8" rx="4" pathLength="8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray=".6 .4" stroke-dashoffset=".3"/>',
  };
  const shape = (state) => `<svg class="mk-shape" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${SHAPES[STATES[state].shape]}</svg>`;

  /**
   * One mark. A pill, or with `alone` the shape by itself, named for a screen reader.
   * `quiet`: the drawing only, when its words are already in the name of the button it stands in.
   * `onTwin`: on a teal fill (chat). Yes and "one source" have no shape: plain words as a pill, nothing alone.
   */
  function mark(state, { alone = false, onTwin = false, quiet = false } = {}) {
    const s = STATES[state], on = onTwin ? " on-twin" : "";
    if (!s) throw new Error(`No such state: ${state}`);
    if (!s.shape) return alone ? "" : `<span class="mk-plain${state === "one" ? " soft" : ""}"${quiet ? ' aria-hidden="true"' : ""}>${s.word}</span>`;
    if (alone) return `<span class="mk-alone mk-${s.shape}${on}"${quiet ? ' aria-hidden="true"' : ` role="img" aria-label="${spoken(state)}"`}>${shape(state)}</span>`;
    const more = spoken(state).slice(s.word.length); // "Taken in" is seen, " automatically" is heard
    const first = s.shape === "ask" ? '<span aria-hidden="true">?</span>' : shape(state); // the "?" of the approved drawing is a letter
    return `<span class="mk mk-${s.shape}${on}"${quiet ? ' aria-hidden="true"' : ""}>${first} <span>${s.word}${more ? `<span class="vh">${more}</span>` : ""}</span></span>`;
  }

  /** The mark of a piece, where it stands in a list, a table or on a page: a pill, or soft words. "" for your yes. */
  function markFor(p) {
    const s = stateOf(p); if (!s || s === "yes") return "";
    return mark(s);
  }
  /** The column "Your yes" in a table. What was taken in is not your yes, and not a task either: soft words, then the pill. */
  const yourYes = (p) => (stateOf(p) === "yes" ? mark("yes") : stateOf(p) === "auto" ? `<span class="mk-plain soft">Not yet</span> ${mark("auto")}` : markFor(p));

  // One entry for each shape, not for each state.
  const KEY = {
    half: ["auto", "Taken in automatically: your sources agree. You have not said yes yet."],
    ask: ["waiting", "Waits for you: your yes, or a choice between sources."],
    cross: ["saysno", "Says no: a source, or you."],
    held: ["held", "Held: kept out until you decide."],
  };
  /** The key: a list of shape and words. Give it the states that are on the screen, and only those. It stands right under the heading it belongs to. */
  function key(states = Object.keys(STATES), { label = "What the marks mean" } = {}) {
    const shapes = Object.keys(KEY).filter((k) => states.some((s) => STATES[s]?.shape === k));
    return shapes.length ? `<ul class="mk-key" aria-label="${esc(label)}">${shapes.map((k) => `<li>${mark(KEY[k][0], { alone: true, quiet: true })}<span>${KEY[k][1]}</span></li>`).join("")}</ul>` : "";
  }

  // ---- 3. The words. One function: the box, the button's name, its description and the head of the opened page.
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const isYear = (d) => d.length === 4;
  const say = (d) => (isYear(d) ? d : `${MON[+d.slice(5) - 1]} ${d.slice(0, 4)}`);
  const num = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const list = (a, and = "and") => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} ${and} ${a.at(-1)}`);
  const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const start = (d) => (isYear(d) ? +d : +d.slice(0, 4) + (+d.slice(5) - 1) / 12), end = (d) => (isYear(d) ? +d + 1 : +d.slice(0, 4) + +d.slice(5) / 12);

  /** One date, or both sides of it when the sources disagree about it: "2010 or 2011". */
  const sides = (p, what, years) => (p.differ?.what === what ? list([...new Set(p.differ.values.map((v) => (years ? v.value.slice(0, 4) : say(v.value))))], "or") : years ? p[what].slice(0, 4) : say(p[what]));
  /** Every end the sources give: one, or more when they disagree. "going" is one of them: still going is an answer, not a missing date. */
  const ends = (p) => (p.differ?.what === "to" ? p.differ.values.map((v) => v.value) : [p.to]);
  /** Dates as they are on file, never filled in. `years`: only the years, for what takes its years from a job. */
  function dates(p, years = false) {
    const a = sides(p, "from", years);
    if (p.differ?.what === "to" && ends(p).includes("going")) return [`${a} to ${list([...new Set(ends(p).filter((v) => v !== "going").map((v) => (years ? v.slice(0, 4) : say(v))))], "or")}, or still going`];
    if (p.to === "going") return [`since ${a}`];
    if (p.to === null || p.to === undefined) return [`from ${a}`, "end not on file"];
    const b = sides(p, "to", years);
    if (a === b) return [!years && isYear(p.from) ? `some time in ${a}` : a];
    return [`${a} to ${b}`];
  }

  /** What a whole skill's uses say together. Never over a gap: two times are two times. Only what is shown comes in here. */
  function spans(uses) {
    const out = [];
    for (const u of uses.filter((q) => q.from).sort((a, b) => start(a.from) - start(b.from))) {
      const last = out.at(-1), sure = !u.differ, a = start(u.from), b = u.to === "going" ? Infinity : u.to ? end(u.to) : a;
      if (last && sure && last.sure && u.to && last.known && a <= last.b + 0.001) { if (b > last.b) { last.b = b; last.to = u.to; } continue; }
      out.push({ from: u.from, to: u.to, b, sure, known: !!u.to, differ: u.differ });
    }
    return out;
  }
  const spanWords = (s) => `${s.differ?.what === "use" ? "perhaps " : ""}${dates(s, true).join(", ")}`;
  const jobsOf = (uses) => [...new Set(uses.map((u) => u.job ?? ""))], perhaps = (p) => p.differ?.what === "use";
  /** Where, with the jobs that a source denies as "perhaps". */
  function whereWords(uses) {
    const sure = jobsOf(uses.filter((u) => !perhaps(u))), maybe = jobsOf(uses.filter(perhaps)).filter((j) => !sure.includes(j)), name = (j) => j || "your freelance work", first = sure[0] ?? maybe[0];
    return `${sure.length ? "" : "perhaps "}${first ? "at" : "in"} ${list([...sure.map(name), ...maybe.map((j) => `${sure.length ? "perhaps " : ""}${name(j)}`)])}`;
  }
  /** Three times or more: how many jobs, the first year, the last. What a source denies counts as "perhaps", and gives no year unless there is nothing else. */
  function longWords(uses) {
    const sure = uses.filter((u) => !perhaps(u)), n = jobsOf(sure).length, more = jobsOf(uses.filter(perhaps)).filter((j) => !jobsOf(sure).includes(j)).length, from = (sure.length ? sure : uses).filter((u) => u.from);
    const years = (all) => list([...new Set(all.map((v) => v.slice(0, 4)))].sort(), "or"), starts = from.map((u) => (u.differ?.what === "from" ? u.differ.values.map((v) => v.value) : [u.from]));
    const first = years(starts.flat().filter((v) => start(v) <= Math.min(...starts.map((s) => Math.max(...s.map(start)))))); // both sides, but only those that can still be the first
    const jobs = [n && `in ${num(n, "job")}`, more && `perhaps in ${n ? `${more} more` : num(more, "job")}`].filter(Boolean), begin = [...jobs, `first in ${first}`];
    if (from.some((u) => ends(u).every((v) => v === "going"))) return [...begin.slice(0, -1), `${begin.at(-1)} and still in use`];
    const known = from.map((u) => ends(u).filter((v) => v && v !== "going")).filter((e) => e.length), open = from.some((u) => !u.to), last = known.length ? years(known.flat().filter((v) => end(v) >= Math.max(...known.map((e) => Math.min(...e.map(end)))))) : null;
    return [...begin, last ? `${open ? "last known" : "last"} in ${last}` : "end not on file", from.some((u) => ends(u).includes("going")) && "or still in use"].filter(Boolean);
  }

  /** The second line, in whole parts: the years first, then where. */
  function whenParts(p) {
    if (p.state === "held") return ["its name and dates are not shown"];
    const parts = plainParts(p); if (!perhaps(p) || p.kind === "technology") return parts; // a technology says it at the work
    const i = / not on file$/.test(parts[0]) ? 1 : 0; // what is not on file is not in dispute
    return parts[i] ? parts.map((q, k) => (k === i ? `perhaps ${q}` : q)) : ["perhaps a job of yours", ...parts];
  }
  function plainParts(p) {
    const gap = "years not on file", d = p.from ? dates(p) : [gap], at = p.job ? `at ${p.job}` : "", maybe = perhaps(p) ? "perhaps " : "";
    const on = () => { const all = p.differ?.what === "at" ? p.differ.values.map((v) => v.value) : [p.at]; return `${all.every(isYear) ? "some time in " : ""}${sides(p, "at")}`; }; // a month says enough; a bare year does not
    switch (p.kind) {
      case "job": return [...d, list([p.roles && num(p.roles, "role"), p.projects && num(p.projects, "project"), p.clients && num(p.clients, "client")].filter(Boolean))].filter(Boolean);
      case "role": return [...d, p.who ? `at ${p.who}` : "freelance"];
      case "project": return [...d, ["a project", at, p.forWhom && `for ${p.forWhom}`].filter(Boolean).join(" ")];
      case "client": return [...d, at ? `a client ${at}` : "a client of your freelance work"];
      case "result": return p.project ? [`from ${[p.project, at].filter(Boolean).join(" ")}`] : [at || "not tied to any work"];
      case "technology": {
        if (!p.job && !p.project && !p.freelance) return ["not tied to any work"];
        const where = p.project ? `on ${[p.project, at].filter(Boolean).join(" ")}` : "";
        if (!p.from) return [gap, `${maybe}used ${where || at || "in your freelance work"}`];
        if (maybe) return [`perhaps ${where || at || "in your freelance work"}`, ...dates(p, !p.project)];
        if (where) return [...d, where];
        return [...dates(p, true), `from your ${p.job ? `${ends(p).every((v) => v === "going") ? "job" : "time"} at ${p.job}` : "freelance work"}`];
      }
      case "skill": {
        if (!p.uses.length) return ["not tied to any work"];
        const uses = p.uses.filter(shown).map(filled), s = spans(uses);
        if (!uses.length) return [p.uses.some((u) => stateOf(u) === "held") ? "where you used it is not shown" : "you said no to where it was used"];
        if (!s.length) return [gap, `used ${whereWords(uses)}`.replace("used perhaps", "perhaps used")];
        const some = uses.some((u) => !u.from) ? ["some years not on file"] : [];
        return s.length > 2 ? [...longWords(uses), ...some] : [list([...new Set(s.map(spanWords))]), whereWords(uses), ...some];
      }
      case "certificate": return p.at ? [`earned ${on()}`, p.past && `ran out ${say(p.past)}`, `from ${p.who}`].filter(Boolean) : ["date not on file", `from ${p.who}`];
      case "school": return p.at ? [on(), `at ${p.who}`] : ["date not on file", `at ${p.who}`];
      case "talk": return [say(p.at), p.of > 1 ? `moment ${p.nth} of ${p.of} in your recordings` : "in a recording"];
      default: throw new Error(`No such kind: ${p.kind}`);
    }
  }

  /** How many, by state: for a heading, a whole skill, a job. `yes`: say also how many have your yes, and how many your no. */
  function counts(pieces, { on = "chart", yes = false } = {}) {
    const n = {}; for (const p of pieces) { const s = drawn(p, on), k = STATES[s]?.shape === "ask" ? "waiting" : s; n[k] = (n[k] ?? 0) + 1; }
    return [yes && n.yes && { state: "yes", text: `you said yes to ${n.yes}` }, n.auto && { state: "auto", text: `${n.auto} taken in automatically` }, n.waiting && { state: "waiting", text: `${n.waiting} ${n.waiting === 1 ? "waits" : "wait"} for you` }, n.one && { state: "one", text: `${n.one} with one source so far` }, n.held && { state: "held", text: `${n.held} held` }, yes && n.youno && { text: `you said no to ${n.youno}` }].filter(Boolean);
  }

  /** The parts of the third line. The part with the state is marked, so that its shape can stand before it. */
  function sureParts(p, on) {
    const n = p.sources ?? 0, st = drawn(p, on), state = (text, heard) => ({ text, state: st, heard: heard ?? text }), more = [];
    if (p.talks) more.push({ text: `also came up in ${num(p.talks, "talk")}` });
    if (p.held) more.push({ text: `${num(p.held, "held source")}, not shown` });
    if (p.kind === "talk") return [{ text: p.tied ? "you talked about it" : "you talked about it, not tied to any work" }, ...more];
    if (p.kind === "skill") return [...(p.uses.length === 1 ? sureParts({ ...p.uses[0], talks: 0 }, on) : counts(p.uses, { on, yes: true })), ...more];
    if (p.kind === "job" && st !== "held") more.unshift(...counts(p.lines ?? [], { on, yes: true })); // what it holds comes after a dispute about the job itself
    if (p.kind === "job" && !p.differ && st !== "held") return more;
    const there = p.kind === "technology" && (p.job || p.project || p.freelance), about = there ? `${num(n, "source")} ${n === 1 ? "says" : "say"} you used it there` : n > 1 ? `${n} sources agree` : "1 source";
    switch (st) {
      case "yes": return [state("you said yes"), { text: n ? about : "only your own word" }, ...more];
      case "auto": return [{ text: about }, state("taken in automatically"), ...more];
      case "waiting": return [{ text: n > 1 ? about : n ? "1 source so far" : "only your own word" }, state("waits for your yes"), ...more];
      case "one": return [{ text: "one source so far" }, ...more];
      case "conflict": return [state("which one?"), { text: p.differ.values.map((v, i) => `${i ? v.sources : num(v.sources, "source")} ${v.sources === 1 ? "says" : "say"} ${v.value === "going" && p.differ.what === "to" ? "it is still going" : /^\d{4}(-\d\d)?$/.test(v.value) ? say(v.value) : `“${v.value}”`}`).join(", ") }, ...more];
      case "disagree": return [state("sources disagree:", "sources disagree"), { text: `${p.differ.yes} ${p.differ.yes === 1 ? "says" : "say"} ${there ? "you used it there" : "it is so"}, ${p.differ.no} ${p.differ.no === 1 ? "says" : "say"} no` }, ...more];
      case "youno": return [state("you said no"), { text: n ? about : "no source" }, ...more];
      case "held": return [state("held"), { text: "kept out until you decide" }];
      default: throw new Error(`No such state here: ${st}`); // "says no" belongs to one source, not to a piece: that piece is in dispute
    }
  }
  const dot = (q) => (/[?:]$/.test(q.text) ? " " : " · "); // after a question or a colon, no dot
  const joined = (parts) => parts.length === 0 ? "" : upper(parts.map((q, i) => `${q.text}${i < parts.length - 1 ? dot(q) : ""}`).join(""));

  function pressLine(p) {
    if (p.open) return "Press: close";
    const one = p.kind === "skill" && p.uses.length === 1 ? p.uses[0] : p;
    const what = p.state === "held" ? "why it is held" : one.differ ? "see what each one says" : p.kind === "skill" ? "where you used it" : p.kind === "job" ? "what you did there" : p.kind === "talk" ? "where you said it" : p.state === "yes" && !p.sources ? "what you said" : "where it is written";
    return `Press: ${what}`;
  }

  /**
   * piece: { kind, name, state, sources, held?, talks?, differ?, open?, ...what the kind needs }
   *   job: roles?, projects?, clients?, lines (its pieces). role, certificate, school: who (a role without it is freelance).
   *   project, client: job (none: freelance), forWhom?. result: project, job. talk: at, nth, of, tied?.
   *   technology, one use of a skill: job, project? (then the dates are the project's), freelance?. skill, all its uses: uses.
   *   from and to are "2017", "2017-02", "going" (a source says so) or null (not on file). at is "2017" or "2017-02". sources: how many different ones; 0 is only your own word.
   * differ: the sources disagree. { what: "from" | "to" | "at" | "name", values: [{ value, sources }] } (for "to" a value may be "going"), or for yes or no { what: "use", yes: 2, no: 1 }. Give the numbers; the sentence is made here.
   * on: "chart" (the box; one source waits for your yes) or "page" (lists, tables, opened pages: "One source so far").
   * seen: the parts of text that stand in the button already. The name begins with them and says each thing once (WCAG 2.5.3).
   */
  function explainWords(p, { on = "page", seen = [] } = {}) {
    p = filled(p); if (p.uses) p = { ...p, uses: p.uses.map(filled) };
    const name = p.state === "held" ? "A held piece" : p.differ?.what === "name" ? list(p.differ.values.map((v) => v.value), "or") : p.name;
    const when = whenParts(p), parts = sureParts(p, on), st = drawn(p, on), marked = on === "chart" && st && STATES[st].shape && p.kind !== "skill" && p.kind !== "job";
    const has = (q) => seen.some((x) => x.toLowerCase().includes(q.replace(/^(earned some time in|some time in|earned|since|from|at|on) /, "").toLowerCase()));
    const said = [...(seen.length ? seen : [name]), ...when.flatMap((q) => (has(q) ? [] : q.startsWith("perhaps ") && has(q.slice(8)) ? ["perhaps"] : [q]))]; // the dates are seen already: only the doubt is new
    if (seen.length && (p.kind === "certificate" || p.kind === "school")) said.push(p.kind);
    if (marked && !seen.some((x) => x.includes(STATES[st].word))) said.push(parts.find((q) => q.state).heard);
    return { name, when: upper(when.join(", ")), whenParts: when, sure: joined(parts), parts, press: pressLine(p), spoken: { name: said.join(", "), more: joined(parts.filter((q) => !(marked && q.state) && !seen.some((x) => x.toLowerCase().includes(q.text.toLowerCase()) || (q.state && STATES[q.state].shape && x.includes(STATES[q.state].word))))) } };
  }

  /** Parts of the third line, or counts(), as HTML: a state has its shape before it. */
  const partsHtml = (parts) => {
    const groups = []; // what follows a question or a colon belongs to it; between the others stands a dot
    parts.forEach((q, i) => {
      const text = esc((i ? q.text : upper(q.text)).replace(/(\d+) says? no$/, (t) => t.replace(/ /g, "\u00a0")));
      const html = q.state && STATES[q.state].shape ? `<span class="ex-state">${mark(q.state, { alone: true, quiet: true })} ${text}</span>` : text;
      if (i && dot(parts[i - 1]) === " ") groups[groups.length - 1] += ` ${html}`; else groups.push(html);
    });
    return `<span class="ex-parts">${groups.map((g, i) => `<span class="ex-part">${i ? '<span class="ex-dot"> · </span>' : ""}${g}</span>`).join("")}</span>`;
  };
  /** The inside of the box. Always the words of the chart. */
  function boxHtml(p) { const w = explainWords(p, { on: "chart" }); return `<p class="ex-name">${esc(w.name)}</p><p>${esc(w.when)}</p><p>${partsHtml(w.parts)}</p><p class="ex-press">${esc(w.press)}</p>`; }
  /** The head of an opened page: the first three lines, in the words of a page. `id` names the title, `level` is its heading level. */
  function headHtml(p, { id = "page-h", level = 3 } = {}) { const w = explainWords(p); return `<div class="ex-head"><h${level} id="${id}" tabindex="-1">${esc(w.name)}</h${level}><p>${esc(w.when)}</p><p>${partsHtml(w.parts)}</p></div>`; }

  // ---- 4. Where things stand. Plain numbers in, plain numbers out.
  /**
   * bar: {left, top, right, bottom} in the window. box: {width, height}. win: {width, height, top}, top = the end of the fixed year row.
   * x: where the pointer is. avoid: what must stay in sight, such as the outlined job.
   * Right of the bar, else left of it, else under it or over it from 16 px beside the pointer. So the way straight up and down from the pointer,
   * to the next skill, stays free. Only at the very end of the window, when all that fails: over the bar and across the way up, but still not on the job. null: nowhere without covering something, so there is no box.
   */
  function place({ bar, box, win, x = null, avoid = [], gap = 4, edge = 8 }) {
    const { width: w, height: h } = box, top = Math.max(edge, (win.top ?? 0) + gap), low = win.height - edge, wide = win.width - edge, at = x ?? bar.left + Math.min((bar.right - bar.left) / 2, 60);
    const free = (l, t) => l >= edge && l + w <= wide && t >= top && t + h <= low && [bar, ...avoid].every((r) => l >= r.right || l + w <= r.left || t >= r.bottom || t + h <= r.top), clear = (l, t) => (l > at + 8 || l + w < at - 8) && free(l, t);
    const near = (want, a, b) => { const v = []; for (let d = 0; d <= Math.max(want - a, b - want); d += 4) { if (want + d <= b) v.push(want + d); if (d && want - d >= a) v.push(want - d); } return v; };
    const tops = near((bar.top + bar.bottom) / 2 - 22, bar.top - h + 10, bar.bottom - 10);
    for (const [side, l] of [["right", bar.right + gap], ["left", bar.left - gap - w]]) for (const t of tops) if (clear(l, t)) return { side, left: l, top: t };
    for (const [side, t] of [["below", bar.bottom + gap], ["above", bar.top - gap - h]]) for (let d = 16; d <= 96; d += 8) for (const l of [at + d, at - d - w]) if (clear(l, t)) return { side, left: l, top: t };
    for (const [side, t] of [["above", bar.top - gap - h], ["below", bar.bottom + gap]]) for (let l = at + 16; l >= edge; l -= 8) if (free(l, t)) return { side, left: l, top: t };
    return null;
  }

  /**
   * The line of years-from: from the job's bar down to the technology's bar, in the middle of the years they share.
   * null if the job is not above it, not wholly in view, or shares no years. view: {top, bottom, left, right}, or nothing to skip that test.
   */
  function yearsFrom(jobBar, techBar, view = null) {
    const a = Math.max(jobBar.left, techBar.left), b = Math.min(jobBar.right, techBar.right);
    if (b <= a || jobBar.bottom >= techBar.top) return null;
    if (view && (jobBar.top < view.top || jobBar.bottom > view.bottom || jobBar.left < view.left || jobBar.right > view.right)) return null;
    return { left: Math.round((a + b) / 2) - 1, top: jobBar.bottom, height: techBar.top - jobBar.bottom };
  }
  /** One or two bars of jobs: a line each. Three or more, one that cannot be drawn, or two lines on top of each other: none. */
  function yearsLines(jobBars, techBar, view = null) {
    const lines = jobBars.map((j) => yearsFrom(j, techBar, view));
    return lines.length > 2 || lines.includes(null) || (lines.length === 2 && Math.abs(lines[0].left - lines[1].left) < 6) ? [] : lines;
  }

  // ---- 5. In the browser.
  const REST = 120, GRACE = 120, STILL = 4; // ms on a bar before a box, ms before it goes, px a hand may shake while it rests
  let quietly = false;
  /** Puts the focus back on a bar without raising its box. Use it after Close and Escape. */
  function focusQuietly(el) { quietly = true; try { el?.focus({ preventScroll: true }); } finally { quietly = false; } }

  /** Draws the lines into `into` (position: relative). play: only right after a press; else they are there whole. */
  function drawYears(into, lines, { play = false } = {}) {
    clearYears(into);
    for (const l of lines) { const i = document.createElement("i"); i.className = `years-line${play ? " mo-pin" : ""}`; i.setAttribute("aria-hidden", "true"); i.style.cssText = `left:${l.left}px;top:${l.top}px;height:${l.height}px`; into.prepend(i); }
  }
  const clearYears = (into) => into.querySelectorAll(":scope > .years-line").forEach((l) => l.remove());

  /** The words that stand in a button, part by part, without what is hidden from a screen reader. */
  function seenIn(el) {
    const c = el.cloneNode(true), out = []; c.querySelectorAll('[aria-hidden="true"], svg, .vh').forEach((x) => x.remove());
    const walk = (n) => { for (const k of n.childNodes) if (k.nodeType === 3) { const t = k.textContent.replace(/\s+/g, " ").trim(); if (t) out.push(t); } else walk(k); }; walk(c); return out;
  }
  /**
   * Ties a button to its words: its name, and a description that is always in the page and never read twice.
   * ownName: the button's text says it all already (the list on a phone), so it keeps its own name.
   */
  function describe(bar, p, { ownName = false, on = ownName ? "page" : "chart" } = {}) {
    const w = explainWords(p, { on, seen: seenIn(bar) }), id = `why-${bar.dataset.explain}`; let d = document.getElementById(id);
    if (!ownName) bar.setAttribute("aria-label", w.spoken.name);
    if (!d) { d = document.createElement("span"); d.id = id; d.hidden = true; bar.after(d); }
    d.textContent = w.spoken.more; if (!w.spoken.more) return bar.removeAttribute("aria-describedby"); bar.setAttribute("aria-describedby", id);
  }

  /**
   * The box for every [data-explain] under root. One for the whole chart.
   *   piece(id)    what explainWords needs (with `open` when its page is open)
   *   outline(id)  the bars the years come from; they get the class is-source, and the box never lies on them
   *   avoid(id)    more that should stay in sight, such as the other bars of the same skill. If no place is left, the box may lie on these, never on the outline
   *   kept()       the id whose page is open, or null. While there is one, the outline is that page's and moves nowhere
   *   top()        where the fixed year row ends, in the window
   *   on()         whether there is a box at all; the chart starts at 1100 px
   * Gives back { show, hide, light, current, stop }. Call light() after a page was opened or closed.
   */
  function explain(root, { piece, outline = () => [], avoid = () => [], kept = () => null, top = () => 0, on = () => matchMedia("(min-width: 1100px)").matches }) {
    const box = document.createElement("div"); box.className = "explain"; box.setAttribute("role", "tooltip"); box.setAttribute("aria-hidden", "true"); box.hidden = true; document.body.append(box);
    let cur = null, px = null, near = null, focus = null, inBox = false, gone = null, wait = 0, leave = 0, spot = null, lit = [];
    const bar = (id) => root.querySelector(`[data-explain="${CSS.escape(id)}"]`), of = (e) => e.target.closest?.("[data-explain]")?.dataset.explain ?? null;
    const hovers = (e) => e.pointerType !== "touch" && matchMedia("(hover: hover)").matches && on();
    const light = (id = null) => { id = kept() ?? id; for (const l of lit) l.classList.remove("is-source"); lit = id !== null ? outline(id).filter(Boolean) : []; for (const l of lit) l.classList.add("is-source"); };
    const stopWait = () => { clearTimeout(wait); wait = 0; }, stopLeave = () => { clearTimeout(leave); leave = 0; };

    function put() {
      const b = bar(cur); if (!b) return hide();
      const r = b.getBoundingClientRect(), t = top(), win = { width: document.documentElement.clientWidth, height: innerHeight, top: t };
      if (r.bottom <= t || r.top >= win.height) return hide();
      const gap = focus === cur && b.matches(":focus-visible") ? 7 : 4; // clear of the focus ring
      const rects = (all) => all.filter(Boolean).map((e) => { const q = (e.closest("[data-explain]") ?? e).getBoundingClientRect(); return { left: q.left, right: q.right, top: q.top + 3, bottom: q.bottom - 3 }; }), must = rects(outline(cur)), room = (avoid) => place({ gap, avoid, bar: r, box: { width: Math.ceil(box.offsetWidth), height: Math.ceil(box.offsetHeight) }, win, x: px }), at = room([...must, ...rects(avoid(cur))]) ?? room(must); if (!at) return hide();
      box.dataset.side = at.side; box.style.left = `${at.left + scrollX}px`; box.style.top = `${at.top + scrollY}px`;
      // the unseen bridge: from the bar to the box, also when the box was moved sideways
      const g = box.querySelector(".ex-bridge"), w = box.offsetWidth, h = box.offsetHeight, me = (px ?? r.left + Math.min(r.width / 2, 60)) - at.left, l = Math.min(0, me - 8), rr = Math.max(w, me + 8);
      g.style.cssText = at.side === "below" || at.side === "above" ? `left:${l}px;width:${rr - l}px;height:${gap + 1}px;${at.side === "below" ? "bottom" : "top"}:100%` : `top:0;height:${h}px;width:${gap + 1}px;${at.side === "right" ? "right" : "left"}:100%`;
    }
    function show(id, { x = null } = {}) {
      stopWait(); stopLeave(); if (!on() || !bar(id)) return;
      const fresh = cur === null; cur = id; px = x; light(id);
      box.innerHTML = `<span class="ex-bridge"></span>${boxHtml(piece(id))}`; box.hidden = false; box.classList.toggle("mo-appear", fresh); put();
    }
    function hide() { stopWait(); stopLeave(); cur = null; px = null; inBox = false; box.hidden = true; light(null); }
    const rest = (id, x) => { stopWait(); wait = setTimeout(() => { wait = 0; if (near === id) show(id, { x }); }, REST); };
    const letGo = () => { stopLeave(); leave = setTimeout(() => { leave = 0; if (!inBox && near !== cur && focus !== cur) hide(); }, GRACE); };

    const handlers = {
      pointerover(e) {
        const id = of(e); if (!id || !hovers(e) || id === near) return;
        near = id; spot = { x: e.clientX, y: e.clientY };
        if (id === cur) { stopWait(); stopLeave(); return; }
        if (id === gone) return;
        if (cur === null) light(id); else stopLeave(); // the box that is up waits to see where the pointer rests
        rest(id, e.clientX);
      },
      pointermove(e) { if (wait && near && Math.hypot(e.clientX - spot.x, e.clientY - spot.y) > STILL) { spot = { x: e.clientX, y: e.clientY }; rest(near, e.clientX); } },
      pointerout(e) {
        const id = of(e); if (!id || e.pointerType === "touch" || e.relatedTarget?.closest?.("[data-explain]")?.dataset.explain === id) return;
        if (near === id) near = null; if (gone === id) gone = null; stopWait();
        if (cur === null) light(null); else letGo();
      },
      focusin(e) { const id = of(e); if (!id) return; focus = id; if (quietly) { hide(); gone = id; return; } if (e.target.matches(":focus-visible") && id !== gone) show(id); },
      // On to another bar: its box takes the place of this one, at once and without a fade.
      focusout(e) { const id = of(e); if (!id) return; focus = null; if (gone === id) gone = null; if (e.relatedTarget?.closest?.("[data-explain]") && root.contains(e.relatedTarget)) return; if (cur === id && near !== id && !inBox) hide(); },
      // A press ends the box before the page opens. It stays away until the pointer or the focus has left and come back.
      click(e) { const id = of(e); if (!id) return; hide(); gone = id; },
    };
    for (const [k, f] of Object.entries(handlers)) root.addEventListener(k, f, k === "click");
    box.addEventListener("pointerenter", () => { inBox = true; stopWait(); stopLeave(); });
    box.addEventListener("pointerleave", () => { inBox = false; letGo(); });
    // First in line, and the key ends here: one press closes one thing.
    const onKey = (e) => { if (e.key !== "Escape" || cur === null) return; e.preventDefault(); e.stopImmediatePropagation(); const id = cur; hide(); gone = near === id || focus === id ? id : null; };
    const onScroll = () => { if (cur !== null) put(); }, onSize = () => hide();
    addEventListener("keydown", onKey, true); addEventListener("scroll", onScroll, { passive: true, capture: true }); addEventListener("resize", onSize);
    return { show, hide, light: () => light(cur), get current() { return cur; }, stop() { hide(); for (const l of lit) l.classList.remove("is-source"); box.remove(); for (const [k, f] of Object.entries(handlers)) root.removeEventListener(k, f, k === "click"); removeEventListener("keydown", onKey, true); removeEventListener("scroll", onScroll, true); removeEventListener("resize", onSize); } };
  }

  return { STATES, stateOf, drawn, shown, filled, ends, mark, markFor, yourYes, key, dates, start, end, counts, explainWords, partsHtml, boxHtml, headHtml, place, yearsFrom, yearsLines, explain, describe, drawYears, clearYears, focusQuietly };
})();
