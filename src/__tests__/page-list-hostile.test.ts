// Text from the internet that is written to stop the program (story rt-69).
// Every reader takes time in proportion to the length of its text, gives way while it reads,
// and ends soon when its time is over or its caller stopped. Made-up sites, no real network.
import { Parser } from "htmlparser2";
import { describe, expect, it } from "vitest";

import { htmlText } from "../material/legacy.ts";
import { extractHtmlTitle, listSite, PagesCancelledError, parseRobotsSitemaps, parseSitemapXml, readPageHead, sanitizeTitle } from "../material/page-list.ts";
import { pageUrlKey } from "../material/page-list-store.ts";
import { fetchPage, hasScriptTag, isPrivateIp, isWwwPair, parsePageUrl, type PageLookup, type PageRequest } from "../material/page.ts";
import { tidy } from "../material/read.ts";
import { feedHtml, Pace, plainHost, runSteps } from "../material/steps.ts";

const SITE = "https://marlo.example";
const MAP = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';
const lookup: PageLookup = async () => [{ address: "93.184.216.34", family: 4 }];
/** `piece` again and again, up to `size` characters. */
const fill = (piece: string) => (size: number) => piece.repeat(Math.ceil(size / piece.length)).slice(0, size);
const numbered = (piece: (i: number) => string) => (size: number) => {
  let text = "";
  for (let i = 0; text.length < size; i += 1) text += piece(i);
  return text;
};
const within = (head: string, inner: (size: number) => string, tail: string) => (size: number) => head + inner(size) + tail;
const quietly = (work: () => unknown) => {
  try {
    work();
  } catch {
    // Refusing is an answer too; only the time counts here.
  }
};

const robots = (text: string) => parseRobotsSitemaps(Buffer.from(text));
const title = (text: string) => extractHtmlTitle(Buffer.from(text));
const links = (text: string) => readPageHead(Buffer.from(text), `${SITE}/`);
const script = (text: string) => hasScriptTag(Buffer.from(text));
const words = (text: string) => tidy(htmlText(Buffer.from(text)));
const sitemap = (text: string) => parseSitemapXml(Buffer.from(text));
const host = (text: string) => [plainHost, isPrivateIp, (h: string) => isWwwPair(h, "marlo.example"), (h: string) => pageUrlKey(`https://${h}/`), (h: string) => parsePageUrl(`https://${h}/`)].forEach((read) => quietly(() => read(text)));

const deep = (size: number) => fill("<i>")(size / 2) + fill("</b>")(size / 2);
const html: Record<string, (size: number) => string> = {
  "deep, and ends that fit nothing": deep,
  "many small elements": fill("<b></b>"),
  "open signs": fill("<"),
  "ends without a start": fill("</p>"),
  "comments that never end": fill("<!--"),
  "half entities": fill("&am"),
  "ampersands": fill("&"),
  "spaces": within("<p>a", fill(" "), "b"),
  "one long attribute": within('<a href="', fill("x"), '">a</a>'),
  "many attributes": within("<a ", numbered((i) => `a${i} `), ">"),
  "styles that hide nearly": within('<p style="', fill("; display : none "), 'x">'),
  "forms in forms": fill("<form>"),
  "pictures in pictures": fill("<svg><title>"),
};
const table: Array<[reader: string, text: string, read: (text: string) => unknown, make: (size: number) => string]> = [
  ["robots.txt", "# and a lone \\r", robots, within("", fill("#"), "\rx")],
  ["robots.txt", "only \\r", robots, fill("\r")],
  ["robots.txt", "only \\r\\n", robots, fill("\r\n")],
  ["robots.txt", "spaces after the word", robots, within("sitemap", fill(" "), ":x")],
  ["robots.txt", "spaces after the colon", robots, within("sitemap:", fill(" "), "x y")],
  ["robots.txt", "very many sitemaps", robots, fill("Sitemap: /a.xml\n")],
  ["host", "dots", host, within("", fill("."), "a")],
  ["host", "dots and letters", host, fill("a.")],
  ["host", "brackets", host, fill("]")],
  ["host", "colons", host, fill(":")],
  ["title", "tags in a title", title, within("<title>", deep, "</title>")],
  ["title", "tags in a title, alone", sanitizeTitle, deep],
  ["title", "spaces in a title", title, within("<title>a", fill(" "), "b</title>")],
  ["links", "a host of dots", links, within('<a href="https://', fill("."), 'a/">a</a>')],
  ["links", "many addresses", links, numbered((i) => `<a href="/${i}">a</a>`)],
  ["links", "addresses never closed", links, numbered((i) => `<a href="https://${i}.example/">`)],
  ...[["links", links], ["scripts", script], ["page text", words]].flatMap(([reader, read]) => Object.entries(html).map(([name, make]) => [reader, name, read, make] as [string, string, (text: string) => unknown, (size: number) => string])),
  ["sitemap", "deep", sitemap, within(MAP, fill("<x>"), "")],
  ["sitemap", "many elements", sitemap, within(MAP, fill("<b/>"), "</urlset>")],
  ["sitemap", "many elements, as deep as allowed", sitemap, within(MAP + "<x>".repeat(62), fill("<b/>"), "</x>".repeat(62) + "</urlset>")],
  ["sitemap", "many names", sitemap, within(MAP, fill(`<x ${Array.from({ length: 60 }, (_, i) => `xmlns:p${i}="u"`).join(" ")}/>`), "</urlset>")],
  ["sitemap", "one long name", sitemap, within(`<urlset xmlns="`, fill("/"), '"/>')],
  ["sitemap", "words in pieces", sitemap, within(`${MAP}<url><loc>`, fill("a<!-- -->"), "</loc></url></urlset>")],
  ["sitemap", "entities", sitemap, within(`${MAP}<url><loc>`, fill("&#97;"), "</loc></url></urlset>")],
  ["sitemap", "an entity that never ends", sitemap, within(`${MAP}&`, fill("a"), "")],
  ["sitemap", "many addresses", sitemap, within(MAP, fill(`<url><loc>${SITE}/a</loc></url>`), "</urlset>")],
  ["sitemap", "a first line that never ends", sitemap, within("<?xml ", fill("encoding="), "")],
];

describe("hostile text takes time in proportion to its length", () => {
  it.each(table)("%s: %s", (_reader, _name, read, make) => {
    const [small, large] = [make(50_000), make(200_000)];
    const time = (text: string): number => {
      const start = performance.now();
      quietly(() => read(text));
      return performance.now() - start;
    };
    time(make(20_000)); // So that the first measure is no slower for being the first
    const best = [Infinity, Infinity];
    // Four times the text takes about 4 times as long in proportion, and 16 times when it is squared.
    // Under 2 ms the clock and the collector weigh more than the reader.
    const most = () => 8 * Math.max(best[0]!, 2);
    // The best of three. A busy computer gets a few more tries; work that is not in proportion never passes.
    for (let round = 0; round < 8; round += 1) {
      best[0] = Math.min(best[0]!, time(small));
      best[1] = Math.min(best[1]!, time(large));
      if (round >= 2 && best[1]! <= most()) break;
      if (best[1]! > 1500) break;
    }
    expect(best[1]!).toBeLessThanOrEqual(most());
  });

  it("text in pieces reads as text given whole", () => {
    const events = (feed: (parser: Parser) => void): string[] => {
      const seen: string[] = [];
      const add = (kind: string, value: string) => {
        if (kind === "text" && seen.at(-1)?.startsWith("text:")) seen[seen.length - 1] += value;
        else seen.push(`${kind}:${value}`);
      };
      feed(new Parser({ onopentag: (name, attributes) => add("open", name + JSON.stringify(attributes)), ontext: (text) => add("text", text.replace(/\s+/g, " ")), onclosetag: (name) => add("close", name) }));
      return seen;
    };
    const samples = ["word  \n ", "é&amp; &am &#8364; &notit; ", "<p class='a > b'>", "</p>", "<br/>", "<script>if (a > b) '</p>'</script>", "<!-- > -->", "<title>a &lt;b> c</title>", "𝒳", "<a href=\"/x?a=1&b=2\">"];
    let seed = 7;
    const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    for (let round = 0; round < 20; round += 1) {
      const text = Array.from({ length: 2500 }, () => samples[next(samples.length)]!).join("") + " ".repeat(next(20_000)) + "x";
      expect(events((parser) => runSteps(feedHtml(parser, text)))).toEqual(events((parser) => parser.end(text)));
    }
  });
});

describe("a long read gives way and can be stopped", () => {
  const big = { html: fill("<b>a</b>")(2_000_000), xml: `${MAP}${fill("<b></b>")(5_000_000)}</urlset>`, robots: fill("Allow: /\r")(2_000_000) };
  const site = (replies: Record<string, [type: string, body: string]>, reached: () => void = () => {}): PageRequest => async (url) => {
    const [type, body] = replies[url.pathname] ?? ["", ""];
    const last = Object.keys(replies).at(-1) === url.pathname;
    return {
      status: type ? 200 : 404,
      headers: { "content-type": type },
      body: (async function* () {
        yield Buffer.from(body);
        if (last) reached();
      })(),
      close: () => {},
    };
  };
  const home: [string, string] = ["text/html", "<title>Home</title><p>Words.</p>"];
  const list = (replies: Record<string, [string, string]>) => (reached: () => void, opts: object) => listSite(`${SITE}/`, { request: site(replies, reached), lookup, ...opts });
  const cases: Array<[string, (reached: () => void, opts: { signal?: AbortSignal; timeoutMs?: number; totalTimeoutMs?: number }) => Promise<unknown>]> = [
    ["the given page", list({ "/": ["text/html", big.html] })],
    ["robots.txt", list({ "/": home, "/sitemap.xml": ["application/xml", big.xml], "/robots.txt": ["text/plain", big.robots] })],
    ["a sitemap", list({ "/": home, "/sitemap.xml": ["application/xml", big.xml] })],
    ["a page of the list", list({ "/": ["text/html", '<a href="/a">a</a>'], "/a": ["text/html", big.html] })],
    ["the text of one page", (reached, { signal, timeoutMs }) => fetchPage(`${SITE}/`, { request: site({ "/": ["text/html", big.html] }, reached), lookup, signal, timeoutMs })],
  ];

  it.each(cases)("%s: other work gets its turn, and a cancel ends it soon", async (_name, run) => {
    // How long nothing else could run, at most.
    let longest = 0;
    let before = performance.now();
    const tick = setInterval(() => {
      longest = Math.max(longest, performance.now() - before);
      before = performance.now();
    }, 1);
    const stop = new AbortController();
    let arrived = 0;
    let turns = 0;
    const going = run(() => {
      arrived = performance.now();
      const look = () => (++turns < 3 ? setImmediate(look) : stop.abort());
      setImmediate(look);
    }, { signal: stop.signal });
    await expect(going).rejects.toThrow(/Stopped reading|took too long/);
    clearInterval(tick);
    expect(stop.signal.aborted).toBe(true);
    expect(performance.now() - arrived).toBeLessThan(700);
    expect(longest).toBeLessThan(700);
  });

  it("the time for one file and for the whole list ends a sitemap while it is read", async () => {
    const request = site({ "/": home, "/sitemap.xml": ["application/xml", MAP + `<url><loc>${SITE}/a</loc></url>` + big.xml.slice(MAP.length)] });
    for (const opts of [{ timeoutMs: 60 }, { totalTimeoutMs: 90 }]) {
      const listed = await listSite(`${SITE}/`, { request, lookup, ...opts });
      expect(listed.cut).toBe(true);
      expect(listed.leftOut.time).toBeGreaterThanOrEqual(1);
      expect(listed.pages.at(-1)).toEqual({ url: `${SITE}/`, title: "Home" });
    }
  });

  it("the time for one page ends the reading of its text", async () => {
    await expect(fetchPage(`${SITE}/`, { request: site({ "/": ["text/html", big.html] }), lookup, timeoutMs: 30 })).rejects.toThrow("took too long");
  });

  it("a reader whose time is over before it began still gives its answer", async () => {
    function* reader(): Generator<void, string, void> {
      try {
        for (;;) yield;
      } catch {
        return "what it has";
      }
    }
    expect(await new Pace(() => new Error("over")).run(reader())).toBe("what it has");
  });

  it("a cancel is told as one", async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(listSite(`${SITE}/`, { request: site({ "/": home }), lookup, signal: stop.signal })).rejects.toBeInstanceOf(PagesCancelledError);
  });
});
