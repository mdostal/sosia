// Makes the drawings: each source/<name>.html gets the shell, the real tokens, the fonts and the logo put in, so it opens
// from disk on its own. Run from anywhere: node .pHive/design/real-twin/source/build.mjs   (needs npm install, for the fonts)
import fs from "node:fs";
import path from "node:path";

const here = import.meta.dirname;
const root = path.resolve(here, "../../../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const b64 = (file) => fs.readFileSync(path.join(root, file)).toString("base64");
const logo = (name) => `data:image/svg+xml;base64,${b64(`.pHive/brand/logo/color/${name}.svg`)}`;

const face = (family, file, weight, style) =>
  `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};src:url(data:font/woff2;base64,${b64(`node_modules/@fontsource/${file}/files/${file}-latin-${weight}-${style}.woff2`)}) format("woff2")}`;
const fonts = [
  face("Alegreya", "alegreya", 400, "normal"), face("Alegreya", "alegreya", 400, "italic"), face("Alegreya", "alegreya", 500, "normal"),
  face("Alegreya", "alegreya", 700, "normal"), face("Alegreya", "alegreya", 800, "normal"),
  face("Alegreya Sans", "alegreya-sans", 400, "normal"), face("Alegreya Sans", "alegreya-sans", 700, "normal"),
].join("\n");
const tokens = read("web/src/tokens.css").replace(/@font-face \{[^}]*\}\s*/g, "");
const shared = fs.readFileSync(path.join(here, "shared.css"), "utf8");
const sharedJs = fs.readFileSync(path.join(here, "shared.js"), "utf8");

const NAV = ["Home", "Talk", "Timeline", "Record", "Map", "Add", "Waiting", "How you sound", "Settings"];
const BAR = ["Talk", "Timeline", "Map", "Add"];
const count = `<span class="count"><span aria-hidden="true">6</span><span class="vh">, 6 waiting for your yes</span></span>`;
const marks = `<img class="logo l" src="${logo("logo-color")}" alt="" width="56" height="49"><img class="logo d" src="${logo("logo-color-dark")}" alt="" width="56" height="49"><span class="name">Sosia</span>`;
const link = (name, on) => `<a href="#"${name === on ? ' aria-current="page"' : ""}><span>${name}</span>${name === "Waiting" ? count : ""}</a>`;

for (const name of ["home", "timeline", "cards", "record", "settings"]) {
  const src = fs.readFileSync(path.join(here, `${name}.html`), "utf8");
  const [, current, title] = /<!-- screen: (.+?) \| (.+?) -->/.exec(src);
  const css = /<style>([\s\S]*?)<\/style>/.exec(src)[1];
  const body = /<main>([\s\S]*?)<\/main>/.exec(src)[1];
  const js = /<script>([\s\S]*?)<\/script>/.exec(src)?.[1] ?? "";
  const inBar = BAR.includes(current);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<!-- Made by source/build.mjs from source/${name}.html. Change it there. Everybody and everything in it is made up. -->
<style>
${fonts}
${tokens}
${shared}
${css}
</style></head><body>
<script>${sharedJs}</script>
<div class="app"><header class="top">${marks}</header>
<nav class="side" aria-label="Sosia">${marks}<div class="nav">${NAV.map((n) => link(n, current)).join("")}</div></nav>
<main id="main" tabindex="-1">${body}</main>
<nav class="bar" aria-label="Sosia">${BAR.map((n) => link(n, current)).join("")}<a href="#"${inBar ? "" : ' aria-current="page"'}><span>More</span>${count}</a></nav></div>
<script>${js}</script></body></html>
`;
  fs.writeFileSync(path.resolve(here, "..", `${name}.html`), html);
}
console.log("drawn");
