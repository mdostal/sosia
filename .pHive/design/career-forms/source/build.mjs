// Builds standalone HTML drawings for Brief H (career-forms, rt-38, PANT-4827).
// Opens directly from disk with real tokens, fonts, logo, and Marks (Brief A).
// Run from anywhere after npm ci: node .pHive/design/career-forms/source/build.mjs
import fs from "node:fs";
import path from "node:path";
import { page } from "../../career-marks/source/shell.mjs";

const here = import.meta.dirname;
const own = (f) => fs.readFileSync(path.join(here, f), "utf8");
const has = (f) => fs.existsSync(path.join(here, f));
const save = (name, html) => fs.writeFileSync(path.join(here, "..", name), html);

const css = own("forms.css");
const built = [];

save(
  "settings.html",
  page({
    title: "Settings — Sosia",
    current: "Settings",
    css,
    js: own("settings.js"),
    body: `<div id="page"></div>`,
    from: "source/settings.js",
  })
);
built.push("settings.html");

save(
  "home.html",
  page({
    title: "Your twin — Home — Sosia",
    current: "Home",
    css,
    js: own("home.js"),
    body: `<div id="page"></div>`,
    from: "source/home.js",
  })
);
built.push("home.html");

if (has("forms.js")) {
  save(
    "forms.html",
    page({
      title: "Forms under a piece — Sosia",
      current: "Record",
      css,
      js: own("forms.js"),
      body: `<div id="page"></div>`,
      from: "source/forms.js",
    })
  );
  built.push("forms.html");
}

if (has("judge.js")) {
  save(
    "judge.html",
    page({
      title: "Judge what was taken in — Waiting — Sosia",
      current: "Waiting",
      css,
      js: own("judge.js"),
      body: `<div id="page"></div>`,
      from: "source/judge.js",
    })
  );
  built.push("judge.html");
}

console.log(`career-forms built: ${built.join(", ")}`);
