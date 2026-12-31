// ?theme=dark|light and ?motion=reduce, as in the voice-cards drawings.
const ask = new URLSearchParams(location.search);
if (ask.get("theme")) document.documentElement.dataset.theme = ask.get("theme");
if (ask.get("motion")) document.documentElement.dataset.motion = ask.get("motion");
const PHONE = matchMedia("(max-width: 760px)");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const NYET = `<span class="nyet"><span aria-hidden="true">?</span> Not yet</span>`; // the brand's mark for what waits for a yes
const icon = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${{
  tick: "M4 13l5 5L20 6", cross: "M5 5l14 14M19 5L5 19", up: "M12 20V4M5 11l7-7 7 7", down: "M12 4v16M5 13l7 7 7-7",
  undo: "M8 4L3 9l5 5M3 9h11a6 6 0 0 1 0 12h-3", pen: "M4 20l1-5L16 4l4 4L9 19z", open: "M9 5l7 7-7 7", left: "M20 12H4M11 5l-7 7 7 7", right: "M4 12h16M13 5l7 7-7 7",
}[name]}"/></svg>`;
