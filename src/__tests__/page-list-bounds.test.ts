// Two things a broken or hostile page must not do (story rt-69): bring its markup, scripts or
// hidden words into the text, and fill the memory. Made-up sites, no real network.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

import { htmlText } from "../material/legacy.ts";
import { extractHtmlTitle, listSite } from "../material/page-list.ts";
import { fetchPage, type PageLookup, type PageRequest } from "../material/page.ts";
import { readFile } from "../material/read.ts";

const text = (html: string) => htmlText(Buffer.from(html));
/** Rows of ordinary page text of at least `size` characters. */
const rows = (size: number) => "<p>Kiln row, fired twice.</p>\n".repeat(Math.ceil(size / 30));
const SECRET = `<div style='display:none'>HIDDENWORD</div><div hidden>HIDDENWORD</div><script>var t='SCRIPTWORD';</script><style>.STYLEWORD{}</style><!-- COMMENTWORD --><svg><title>HIDDENWORD</title></svg>`;
const FORBIDDEN = /HIDDENWORD|SCRIPTWORD|STYLEWORD|COMMENTWORD|ATTRWORD|[<>]/;

/** Every kind of tag and other markup, to be broken off after each of its characters. */
const markup = [
  '<b class="ATTRWORD > x" id=\'ATTRWORD\' k=ATTRWORD hidden/>',
  "<img src=ATTRWORD / >", "<br/>", '<a b="x>ATTRWORD" / >', "<p a = 'x>ATTRWORD' >",
  "</html>", "</body\n>", "</div ATTRWORD='>", "</ COMMENTWORD>", "</b/>",
  "<script>if (a < b) SCRIPTWORD; '</b'</script >", "<style>STYLEWORD</style\n>", "<textarea>HIDDENWORD</b></textarea>", "<title>HIDDENWORD</b></title>",
  "<!-- COMMENTWORD > -- x --!>", "<!-->", "<![CDATA[ COMMENTWORD > ]]>", "<!doctype ATTRWORD>", "<?php COMMENTWORD ?>",
  "<div style='display:none'>HIDDENWORD</div>", "<div hidden>HIDDENWORD<p>HIDDENWORD</div>", "<svg><![CDATA[HIDDENWORD]]></svg>", "<template>HIDDENWORD</template>",
];

describe("the text of a broken page holds its words and nothing else", () => {
  it.each(markup)("broken off anywhere in %j", (piece) => {
    for (let length = 1; length <= piece.length; length += 1) {
      const broken = piece.slice(0, length);
      // "<" alone is a sign like any other, as on dev.
      const end = broken === "<" ? "end\\nword <" : "end\\nword";
      for (const tail of ["", "\n", " ", "\n\n"]) {
        // Under and over the size of one piece, and with its border in and around the break.
        for (const size of [0, 300, 7_900, 8_192 - SECRET.length - 20, 9_600, 24_000]) {
          const got = text(`${rows(size)}${SECRET}<p>end</p>word ${broken}${tail}`);
          const last = got.slice(got.lastIndexOf("end")).trimEnd();
          expect(last, JSON.stringify(broken + tail) + size).toBe(end.replace("\\n", "\n"));
          expect(got.trimEnd().replace(/ <$/, "")).not.toMatch(FORBIDDEN);
        }
      }
    }
  });

  // A break swallows what follows up to the next ">", as it does in a browser.
  it.each(markup)("with words after a break anywhere in %j", (piece) => {
    for (let length = 1; length <= piece.length; length += 1) {
      for (const size of [0, 8_192 - SECRET.length - 20, 9_600]) {
        const got = text(`${rows(size)}${SECRET}<p>end</p>word ${piece.slice(0, length)}<p>after</p>${rows(300)}`);
        expect(got.replace(/word <$/m, "word"), JSON.stringify(piece.slice(0, length)) + size).not.toMatch(FORBIDDEN);
        expect(got).toContain("end\nword");
      }
    }
  });

  it("thousands of pages put together at random and broken off", () => {
    let seed = 11;
    const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    const words = ["word ", "two  words\n", "<p>", "</p>", "<li>", "</ul>", "<br>", "<table><tr><td>", "</table>", "é", "&amp; ", "&am ", rows(1000), rows(4000)];
    for (let round = 0; round < 3000; round += 1) {
      const parts = Array.from({ length: 2 + next(12) }, () => (next(3) ? words[next(words.length)]! : next(3) ? markup[next(markup.length)]! : SECRET));
      const last = markup[next(markup.length)]!;
      const page = parts.join("") + last.slice(0, 2 + next(last.length - 1)) + ["", "\n", " "][next(3)]!;
      const got = text(page);
      if (FORBIDDEN.test(got)) expect.fail(`${JSON.stringify(got.slice(-80))} from ${JSON.stringify(page.slice(-200))}`);
    }
  });

  it("through a saved file, one page and a title", async () => {
    const page = `${rows(9_600)}${SECRET}</body></html\n`;
    const words = rows(9_600).replace(/<\/?p>/g, "").trim();
    expect((await readFile("page.html", Buffer.from(page))).text).toBe(words);
    const request: PageRequest = async () => ({ status: 200, headers: { "content-type": "text/html" }, body: (async function* () { yield Buffer.from(page); })(), close: () => {} });
    const lookup: PageLookup = async () => [{ address: "93.184.216.34", family: 4 }];
    expect((await fetchPage("https://marlo.example/", { request, lookup })).text).toBe(words);
    expect(extractHtmlTitle(Buffer.from("<title>Kiln</b /</title>"))).toBe("Kiln");
  });
});

// Each site runs in a program of its own that has 128 MB, and tells how the list came out.
const run = promisify(execFile);
// 60 requests less robots.txt and /sitemap.xml are 58 pages; the long links reach the 50 MB first.
const sites: Record<string, [site: string, leftOut: object, pages: number]> = {
  // Every page names another long base, and 5,000 short links that each become an address of 4 kB.
  "short links on a long base": [`(path) => html('<base href="/' + n++ + "b".repeat(4050) + '/">' + links(5000, (i) => i))`, { limit: expect.any(Number) }, 58],
  "long links": [`(path) => html(links(490, (i) => "/" + n + "-" + i + "c".repeat(4000)) + n++)`, { limit: expect.any(Number) }, 26],
  // From the 13th page on all links are the same. Past 50,000 seen addresses they are no longer known again, and counted each time.
  "more addresses than are remembered": [`(path) => html(links(5000, (i) => "/" + Math.min(n, 12) + "-" + i) + (n++, ""))`, { limit: 58 * 5000 - 57 }, 58],
  "links that are refused": [`(path) => html('<a href="/' + n++ + '">a</a>' + links(4900, (i) => "https://marlo.example:1/" + n + "-" + i + "d".repeat(350)))`, { refused: expect.any(Number) }, 3],
  "large pages with short titles": [`(path) => html("<title>A title of a large page, number " + n + "</title>" + links(70, (i) => "/" + i) + "<!--" + "e".repeat(700000) + n++ + "-->")`, { limit: expect.any(Number) }, 58],
  "a sitemap of short addresses on a long name": [`(path) => path === "/sitemap.xml" ? { status: 302, headers: { location: "/" + "f".repeat(4000) + "/s.xml" } } : path.endsWith("/s.xml") ? xml(Array.from({ length: 5000 }, (_, i) => "<url><loc>" + i + "</loc></url>").join("")) : html("w")`, { limit: expect.any(Number) }, 60],
};

describe("a hostile site cannot fill the memory", () => {
  it.each(Object.entries(sites))("%s", async (_name, [site, leftOut, pages]) => {
    const script = `
      import { listSite } from ${JSON.stringify(new URL("../material/page-list.ts", import.meta.url).href)};
      let n = 0;
      const links = (count, to) => Array.from({ length: count }, (_, i) => "<a href=" + to(i) + ">").map((a) => a + "</a>").join("");
      const html = (body) => ({ status: 200, headers: { "content-type": "text/html" }, body });
      const xml = (body) => ({ status: 200, headers: { "content-type": "application/xml" }, body: '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + body + "</urlset>" });
      const site = ${site};
      const request = async ({ pathname }) => {
        const answer = pathname === "/robots.txt" ? { status: 404 } : pathname === "/sitemap.xml" && !String(site).includes("sitemap") ? { status: 404 } : site(pathname);
        return { headers: {}, ...answer, body: (async function* () { yield Buffer.from(answer.body ?? ""); })(), close() {} };
      };
      const listed = await listSite("https://marlo.example/", { request, lookup: async () => [{ address: "93.184.216.34", family: 4 }] });
      console.log(JSON.stringify({ cut: listed.cut, leftOut: listed.leftOut, pages: listed.pages.length }));`;
    const { stdout } = await run(process.execPath, ["--max-old-space-size=128", "--input-type=module", "-e", script], { timeout: 20_000 });
    expect(JSON.parse(stdout)).toMatchObject({ cut: true, leftOut, pages });
  }, 25_000);
});

describe("the given page always has its place, and is never counted as left out", () => {
  const lookup: PageLookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const list = (paths: string[], maxPages?: number) => {
    const map = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>https://marlo.example${p}</loc></url>`).join("")}</urlset>`;
    const request: PageRequest = async ({ pathname }) => ({
      status: pathname === "/robots.txt" ? 404 : 200,
      headers: { "content-type": pathname === "/sitemap.xml" ? "application/xml" : "text/html" },
      body: (async function* () { yield Buffer.from(pathname === "/sitemap.xml" ? map : `<title>${pathname}</title>w`); })(),
      close: () => {},
    });
    return listSite("https://marlo.example/", { request, lookup, maxPages, maxRequests: 100 });
  };
  const others = (count: number) => Array.from({ length: count }, (_, i) => `/${i}`);

  it.each<[string, string[], number | undefined, object]>([
    ["59 others, and it is not named", others(59), undefined, {}],
    ["60 others, and it is not named", others(60), undefined, { limit: 1 }],
    ["59 others, and it stands last", [...others(59), "/"], undefined, {}],
    ["60 others, and it stands last", [...others(60), "/"], undefined, { limit: 1 }],
    ["64 others, and it stands in the middle of the rest", [...others(62), "/", "/a", "/b"], undefined, { limit: 5 }],
    ["room for one page only", others(2), 1, { limit: 2 }],
  ])("%s", async (_name, paths, maxPages, leftOut) => {
    const listed = await list(paths, maxPages);
    expect(listed.leftOut).toEqual(leftOut);
    expect(listed.cut).toBe(Object.keys(leftOut).length > 0);
    expect(listed.pages).toHaveLength(maxPages ?? 60);
    expect(listed.pages.at(-1)).toEqual({ url: "https://marlo.example/", title: "/" });
  });
});
