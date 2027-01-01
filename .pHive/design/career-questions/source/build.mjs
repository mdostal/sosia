// Makes waiting.html, page.html, home.html, and timeline.html one folder up.
// Run: node .pHive/design/career-questions/source/build.mjs
import fs from "node:fs";
import path from "node:path";
import { page } from "../../career-marks/source/shell.mjs";

const here = import.meta.dirname;
const root = path.resolve(here, "../../../..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const own = (f) => fs.readFileSync(path.join(here, f), "utf8");
const save = (name, html) => fs.writeFileSync(path.join(here, "..", name), html);

const PAGE_CSS = read(".pHive/design/career-page/source/page.css");
const Q_CSS = own("questions.css");
const SHARED_JS = `${own("data.js")}\n${own("question.js")}\n${own("card.js")}`;

// 1. waiting.html — Job cards in Waiting + all 6 questions + all required card & Waiting states
{
  const body = `<div id="page"></div>`;
  const js = own("waiting.js");
  save(
    "waiting.html",
    page({
      title: "Waiting — Sosia",
      current: "Waiting",
      css: `${PAGE_CSS}\n${Q_CSS}`,
      js: `${SHARED_JS}\n${js}`,
      body,
      from: "source/waiting.js",
    })
  );
}

// 2. page.html — The same "Which one is right?" block directly under the head of an opened page
{
  const body = `<div id="page"></div>`;
  const js = own("opened-page.js");
  save(
    "page.html",
    page({
      title: "Timeline — Opened page — Sosia",
      current: "Timeline",
      css: `${PAGE_CSS}\n${Q_CSS}`,
      js: `${SHARED_JS}\n${js}`,
      body,
      from: "source/opened-page.js",
    })
  );
}

// 3. home.html — The same "Which one is right?" block on Home (right column at 1440, after Try a question at 390)
{
  const homeSrc = read(".pHive/design/real-twin/source/home.html");
  const homeCss = /<style>([\s\S]*?)<\/style>/.exec(homeSrc)[1];
  const body = `<div id="page"></div>`;
  const js = own("home.js");
  save(
    "home.html",
    page({
      title: "Your twin — Home — Sosia",
      current: "Home",
      css: `${homeCss}\n${PAGE_CSS}\n${Q_CSS}`,
      js: `${SHARED_JS}\n${js}`,
      body,
      from: "source/home.js",
    })
  );
}

// 4. timeline.html — Way from a "?" on the timeline to its card (no "cannot take your answer yet")
{
  const body = `<div id="page"></div>`;
  const js = own("timeline-way.js");
  save(
    "timeline.html",
    page({
      title: "Timeline — Sosia",
      current: "Timeline",
      css: `${PAGE_CSS}\n${Q_CSS}\n${own("timeline-way.css")}`,
      js: `${SHARED_JS}\n${js}`,
      body,
      from: "source/timeline-way.js",
    })
  );
}

console.log("career-questions built: waiting.html, page.html, home.html, timeline.html");
