// Makes one drawing that opens from disk: the real tokens, movement, fonts, logo and menu, and the approved drawing's own style.
// For the other folders of the career drawings too:
//   import { page, write, timelineParts } from "../../career-marks/source/shell.mjs";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../../../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const b64 = (file) => fs.readFileSync(path.join(root, file)).toString("base64");
const APPROVED = ".pHive/design/real-twin/source";

const face = (family, file, weight, style) => `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};src:url(data:font/woff2;base64,${b64(`node_modules/@fontsource/${file}/files/${file}-latin-${weight}-${style}.woff2`)}) format("woff2")}`;
let kept;
const base = () => (kept ??= {
  css: [
    ...[[400, "normal"], [400, "italic"], [500, "normal"], [700, "normal"], [800, "normal"]].map(([w, s]) => face("Alegreya", "alegreya", w, s)), ...[400, 700].map((w) => face("Alegreya Sans", "alegreya-sans", w, "normal")),
    read("web/src/tokens.css").replace(/@font-face \{[^}]*\}\s*/g, ""), read(".pHive/brand/motion.css"), read(`${APPROVED}/shared.css`), read(".pHive/design/career-marks/source/marks.css"), read(".pHive/design/career-marks/source/bars.css"),
  ].join("\n"),
  js: read(`${APPROVED}/shared.js`), marks: read(".pHive/design/career-marks/source/marks.js"), bars: read(".pHive/design/career-marks/source/bars.js"),
});
const logo = (name) => `data:image/svg+xml;base64,${b64(`.pHive/brand/logo/color/${name}.svg`)}`;
export const brand = () => `<img class="logo l" src="${logo("logo-color")}" alt="" width="56" height="49"><img class="logo d" src="${logo("logo-color-dark")}" alt="" width="56" height="49"><span class="name">Sosia</span>`;

const NAV = ["Home", "Talk", "Timeline", "Record", "Map", "Add", "Waiting", "How you sound", "Settings"], BAR = ["Talk", "Timeline", "Map", "Add"];
const count = `<span class="count"><span aria-hidden="true">6</span><span class="vh">, 6 waiting for your yes</span></span>`;
const link = (name, on) => `<a href="#"${name === on ? ' aria-current="page"' : ""}><span>${name}</span>${name === "Waiting" ? count : ""}</a>`;

/**
 * The whole page as text.
 *   title, current    the window's title; the menu's current page ("Timeline"). Without `current` there is no menu: a sheet, not a screen
 *   css, js, body     your own, as text. `js` runs last; Marks, Bars, esc, icon, ask and NYET are there
 *   from              the file to change, named in the first comment
 */
export function page({ title, current = null, css = "", js = "", body = "", from = "" }) {
  const b = base(), inBar = BAR.includes(current), main = `<main id="main" tabindex="-1">${body}</main>`;
  const frame = current === null ? `<div class="sheet">${main}</div>` : `<div class="app"><header class="top">${brand()}</header>
<nav class="side" aria-label="Sosia">${brand()}<div class="nav">${NAV.map((n) => link(n, current)).join("")}</div></nav>
${main}
<nav class="bar" aria-label="Sosia">${BAR.map((n) => link(n, current)).join("")}<a href="#"${inBar ? "" : ' aria-current="page"'}><span>More</span>${count}</a></nav></div>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<!-- Made by a build${from ? ` from ${from}. Change it there` : ""}. Everybody and everything in it is made up. -->
<style>
${b.css}
${css}
</style></head><body>
<script>${b.js}</script>
<script>${b.marks}</script>
<script>${b.bars}</script>
${frame}
<script>${js}</script></body></html>
`;
}
export const write = (file, options) => fs.writeFileSync(file, page(options));

/** Pieces of the approved timeline, taken from its own file, so that a drawing on the same years has the same names, dates and shapes. */
export function timelineParts() {
  const src = read(`${APPROVED}/timeline.html`), between = (a, b) => { const i = src.indexOf(a), k = src.indexOf(b, i); if (i < 0 || k < 0) throw new Error(`The approved timeline has no "${a}"`); return src.slice(i, k); };
  // The approved drawing knows one mark, "Not yet". Here every piece has its own: chartMark(piece) after a label, listMark(piece) after the words of a line.
  const swap = (text, old, now) => { if (!text.includes(old)) throw new Error(`The approved timeline has no ${old}`); return text.replaceAll(old, now); };
  return {
    css: /<style>([\s\S]*?)<\/style>/.exec(src)[1],
    /** The made-up life, the dates, `state`, and frame(), size(), lay(), ribbon(). Wants a `ruler` element before the first lay(), and your own chartMark(p). */
    chart: swap(between("// ---- made-up life", "// ---- what opens under a row"), '${it.wait ? ` ${NYET}` : ""}', "${chartMark(it)}"),
    /** phone(d): the list. Wants your own source(p), fade(id) and listMark(p). */
    phone: swap(between("function phone(d) {", "\nconst noDate"), '${p.wait ? ` ${NYET}` : ""}', "${listMark(p)}"),
  };
}
