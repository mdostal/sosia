// Makes waiting.html, settings.html, and home.html one folder up.
// Run: node .pHive/design/career-automatic/source/build.mjs
import fs from "node:fs";
import path from "node:path";
import { page } from "../../career-marks/source/shell.mjs";

const here = import.meta.dirname;
const root = path.resolve(here, "../../../..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const own = (f) => fs.readFileSync(path.join(here, f), "utf8");
const save = (name, html) => fs.writeFileSync(path.join(here, "..", name), html);

const AUTO_CSS = own("auto.css");
const DATA_JS = own("data.js");

// 1. waiting.html — Waiting screen with "For you | Taken in automatically" tabs
save(
  "waiting.html",
  page({
    title: "Waiting — Taken in automatically — Sosia",
    current: "Waiting",
    css: AUTO_CSS,
    js: `${DATA_JS}\n${own("waiting.js")}`,
    body: `<div id="page"></div>`,
    from: "source/waiting.js",
  })
);

// 2. settings.html — Settings -> Your records -> #automatic
{
  const setSrc = read(".pHive/design/real-twin/source/settings.html");
  const setCss = /<style>([\s\S]*?)<\/style>/.exec(setSrc)[1];
  save(
    "settings.html",
    page({
      title: "Settings — Take in automatically — Sosia",
      current: "Settings",
      css: `${setCss}\n${AUTO_CSS}`,
      js: `${DATA_JS}\n${own("settings.js")}`,
      body: `<div id="page"></div>`,
      from: "source/settings.js",
    })
  );
}

// 3. home.html — Home screen with first-time notice
{
  const homeSrc = read(".pHive/design/real-twin/source/home.html");
  const homeCss = /<style>([\s\S]*?)<\/style>/.exec(homeSrc)[1];
  save(
    "home.html",
    page({
      title: "Your twin — Home — Sosia",
      current: "Home",
      css: `${homeCss}\n${AUTO_CSS}`,
      js: `${DATA_JS}\n${own("home.js")}`,
      body: `<div id="page"></div>`,
      from: "source/home.js",
    })
  );
}

console.log("career-automatic built: waiting.html, settings.html, home.html");
