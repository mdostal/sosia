// @vitest-environment node
// Every sentence of Record, its head and its lines for what is not there is written in parts/missing.ts (rt-82):
// written anywhere else, it would work out its own condition, which is how untrue sentences got in.
import fs from "node:fs";

import { describe, expect, it } from "vitest";

const FILES = ["screens/Record.tsx", "parts/Page.tsx", "parts/head-words.ts", "parts/CertificateRow.tsx", "parts/explain-words.ts", "parts/dates.ts"];
const NEGATIVE = /not on file|no source|not tied|nothing else|own word|no paper|no project|not named|not shown|not set|does not mean there w/i;

/** What may stand outside, each with why. */
const ALLOWED: Record<string, RegExp[]> = {
  // Explains the words themselves, under the list; it says nothing of any one thing.
  // The last one is #299's: how many facts are hidden, on the Held tab, naming none.
  "screens/Record.tsx": [/“Not on file” does not mean no/, /That does not mean there were none\./, /not shown because of what is held\./, /No paper is held\./],
  // The words of the charts and the marks (rt-49), which have no presence; the page's head passes `quiet` and replaces them.
  "parts/explain-words.ts": [
    /const none = p\.quiet \? "" : "only your own word";/,
    /\.\.\.first\(n \? about : p\.quiet \? "" : "no source"\)/,
    /"you talked about it, not tied to any work"/,
    /"held source"\)\}, not shown/,
    /"some years not on file"/,
    /return \["not tied to any work"\]/,
    /"where you used it is not shown"/,
    /const NO_YEARS = "years not on file";/,
    /"employer not on file"/,
    // A use with no job in the years of a skill: the chart says that the work has no employer, never that it is freelance.
    /"work whose employer is not on file"/,
    /"start not on file"/,
    /"end not on file"/,
    /"date not on file"/,
    /"its name and dates are not shown"/,
    /at \|\| "not tied to any work"/,
    / not on file\$\//,
  ],
  // The count of held pieces, which names none of them.
  "parts/Page.tsx": [],
};

/** The source without its comments. */
const code = (file: string) =>
  fs
    .readFileSync(new URL(`../${file}`, import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, ""));

describe("sentences for what is missing (rt-82)", () => {
  it.each(FILES)("%s writes none of its own", (file) => {
    const stray = code(file).filter((line) => NEGATIVE.test(line) && !(ALLOWED[file] ?? []).some((allowed) => allowed.test(line)));
    expect(stray).toEqual([]);
  });
});
