// Makes every logo file from source/shapes.json. The shapes are the owner's pick and are not to be redrawn.
// Run: PLAYWRIGHT=/path/to/a/package.json/with/playwright node .pHive/brand/logo/build.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const here = import.meta.dirname, at = (...p) => path.join(here, ...p);
const s = JSON.parse(fs.readFileSync(at("source/shapes.json"), "utf8"));
const book = [s.book_lowL, s.book_lowR, s.book_upL, s.book_upR].join("");
const LIGHT = { you: "#f6bb35", twin: "#0d5257", book: "#a0123c" }, DARK = { you: "#f2b632", twin: "#20696c", book: "#ff93ac" };
const BOX = "50 110 900 780"; // the mark with a little air
const parts = c => `<path fill="${c.you}" d="${s.you}"/><path fill="${c.twin}" d="${s.twin}"/><path fill="${c.book}" d="${book}"/>`;
const svg = (c, box = BOX) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" role="img" aria-label="Sosia">${parts(c)}</svg>\n`;
const one = c => ({ you: c, twin: c, book: c });
const w = (f, d) => fs.writeFileSync(at(f), d);
w("source/logo.svg", svg(LIGHT)); w("color/logo-color.svg", svg(LIGHT)); w("color/logo-color-dark.svg", svg(DARK));
w("mono/logo-black.svg", svg(one("#16211d"))); w("mono/logo-white.svg", svg(one("#ffffff")));
const tile = (bg, c, r = 220) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" role="img" aria-label="Sosia"><rect width="1000" height="1000" rx="${r}" fill="${bg}"/><g transform="translate(60 60) scale(.88)">${parts(c)}</g></svg>\n`;
w("favicon/favicon.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="50 50 900 900"><style>@media (prefers-color-scheme:dark){.y{fill:${DARK.you}}.t{fill:${DARK.twin}}.b{fill:${DARK.book}}}</style><path class="y" fill="${LIGHT.you}" d="${s.you}"/><path class="t" fill="${LIGHT.twin}" d="${s.twin}"/><path class="b" fill="${LIGHT.book}" d="${book}"/></svg>\n`);
w("favicon/app-icon.svg", tile("#f2f5f4", LIGHT));
const { chromium } = createRequire(process.env.PLAYWRIGHT)("playwright");
const b = await chromium.launch(); const p = await b.newPage();
const shot = async (html, W, H, f) => { await p.setViewportSize({ width: W, height: H }); await p.setContent(`<style>*{margin:0}body{width:${W}px;height:${H}px;overflow:hidden}svg{display:block}</style>${html}`, { waitUntil: "networkidle" }); await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: at(f), omitBackground: true }); };
const sized = (x, W, H) => x.replace("<svg ", `<svg width="${W}" height="${H}" `), h = W => Math.round(W * 780 / 900);
for (const [n, W] of [["1x", 512], ["2x", 1024], ["3x", 1536]]) { await shot(sized(svg(LIGHT), W, h(W)), W, h(W), `color/logo-color@${n}.png`); await shot(sized(svg(DARK), W, h(W)), W, h(W), `color/logo-color-dark@${n}.png`); }
await shot(sized(svg(one("#16211d")), 512, h(512)), 512, h(512), `mono/logo-mono@${"1x"}.png`);
for (const n of [16, 32, 48]) await shot(sized(svg(LIGHT, "50 50 900 900"), n, n), n, n, `favicon/favicon-${n}.png`);
await shot(sized(tile("#f2f5f4", LIGHT, 0), 180, 180), 180, 180, "favicon/apple-touch-icon-180.png");
await shot(sized(tile("#f2f5f4", LIGHT), 1024, 1024), 1024, 1024, "favicon/app-icon-1024.png");
await shot(sized(tile("#f2f5f4", LIGHT, 0), 512, 512), 512, 512, "social/avatar-square-512.png");
const font = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Alegreya:wght@400;800&display=swap">`;
const share = (W, H, logo, name, line) => `${font}<div style="width:${W}px;height:${H}px;background:#f2f5f4;color:#16211d;display:flex;align-items:center;justify-content:center;gap:${logo * .16}px">${sized(svg(LIGHT), logo, h(logo))}<div><div style="font:800 ${name}px/.95 Alegreya">Sosia</div><div style="font:400 ${line}px/1.25 Alegreya;margin-top:${line * .5}px;max-width:13em">Your digital twin. It knows what you know, and shows where it got it.</div></div></div>`;
await shot(share(1200, 630, 440, 150, 40), 1200, 630, "social/social-1200x630.png");
await shot(share(1500, 500, 340, 130, 34), 1500, 500, "social/social-1500x500.png");
await b.close();
// favicon.ico holds the three small PNGs as they are
const im = [16, 32, 48].map(n => [n, fs.readFileSync(at(`favicon/favicon-${n}.png`))]); let off = 6 + 16 * im.length;
const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(im.length, 4);
const dir = im.map(([n, d]) => { const e = Buffer.alloc(16); e[0] = n; e[1] = n; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(d.length, 8); e.writeUInt32LE(off, 12); off += d.length; return e; });
w("favicon/favicon.ico", Buffer.concat([head, ...dir, ...im.map(([, d]) => d)]));
