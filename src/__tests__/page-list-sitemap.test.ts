// What a sitemap may say, and when a list may be called whole (story rt-69).
// Two rules, each as a table:
//   1. A list is whole only when every sitemap was read to its end. Any limit, break or
//      failure keeps what was found and marks the list as cut, in the root and in a child.
//   2. An element counts by its own resolved namespace; "bare" is decided at the root.
// Every site here is made up, and no real network is contacted.
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";

import { isCut, listSite, parseSitemapXml, type ListOptions } from "../material/page-list.ts";
import { MAX_SITEMAP_BYTES, type PageAnswer, type PageLookup, type PageRequest } from "../material/page.ts";

const SM = "http://www.sitemaps.org/schemas/sitemap/0.9";
const OTHER = "http://schemas.example/other";
const SITE = "https://marlo.example";
const lookup: PageLookup = async () => [{ address: "93.184.216.34", family: 4 }];

type Reply = { status?: number; type?: string; headers?: Record<string, string>; body?: string | Uint8Array | AsyncIterable<Uint8Array> };
const html = (title: string): Reply => ({ type: "text/html", body: `<title>${title}</title><p>Words.</p>` });
const missing: Reply = { status: 404, body: "" };

/** A made-up site: the given addresses, every other page a small one, and no robots.txt or sitemap unless given. */
function site(replies: Record<string, Reply | (() => Reply)>): { request: PageRequest; asked: string[] } {
  const asked: string[] = [];
  const request: PageRequest = async (url, _addresses, signal): Promise<PageAnswer> => {
    signal.throwIfAborted();
    asked.push(url.pathname);
    const given = replies[url.pathname];
    const reply = (typeof given === "function" ? given() : given) ?? (/\.(?:xml|txt)$/.test(url.pathname) ? missing : html(url.pathname));
    const body = reply.body ?? "";
    return {
      status: reply.status ?? 200,
      headers: { "content-type": reply.type ?? "application/xml", ...reply.headers },
      body: typeof body === "string" || body instanceof Uint8Array ? once(Buffer.from(body)) : body,
      close: () => {},
    };
  };
  return { request, asked };
}

const urls = (...paths: string[]) => paths.map((p) => `<url><loc>${SITE}${p}</loc></url>`).join("");
const urlset = (inside: string) => `<urlset xmlns="${SM}">${inside}</urlset>`;
const index = (...paths: string[]) => `<sitemapindex xmlns="${SM}">${paths.map((p) => `<sitemap><loc>${SITE}${p}</loc></sitemap>`).join("")}</sitemapindex>`;
const nest = (levels: number) => "<x>".repeat(levels) + "</x>".repeat(levels);
const attrs = (count: number) => Array.from({ length: count }, (_, i) => `a${i}=""`).join(" ");
/** One sitemap of exactly `size` bytes: /p1, room, /p2. */
const ofSize = (size: number) => {
  const head = `<urlset xmlns="${SM}">${urls("/p1")}`;
  const tail = `${urls("/p2")}</urlset>`;
  return head + " ".repeat(size - head.length - tail.length) + tail;
};
async function* once(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  yield bytes;
}
async function* broken(text: string): AsyncGenerator<Uint8Array> {
  yield Buffer.from(text);
  throw new Error("the line broke");
}
async function* hanging(text: string): AsyncGenerator<Uint8Array> {
  yield Buffer.from(text);
  await new Promise(() => {});
}

interface Row {
  name: string;
  /** The sitemap's answer. */
  reply: () => Reply;
  cut: boolean;
  /** Pages kept from it. */
  kept: string[];
  opts?: ListOptions;
}
const xml = (inside: string) => () => ({ body: urlset(inside) });
const around = (piece: string) => urls("/p1") + piece + urls("/p2");
const both = ["/p1", "/p2"];

// At the limit: whole. One past it: cut, and what came before is kept.
const limits: Row[] = [
  { name: "depth 64", reply: xml(around(`<url>${nest(62)}</url>`)), cut: false, kept: both },
  { name: "depth 65", reply: xml(around(`<url>${nest(63)}</url>`)), cut: true, kept: ["/p1"] },
  { name: "64 attributes", reply: xml(around(`<url ${attrs(64)}/>`)), cut: false, kept: both },
  { name: "65 attributes", reply: xml(around(`<url ${attrs(65)}/>`)), cut: true, kept: ["/p1"] },
  { name: "8192 characters of attributes", reply: xml(around(`<url a="${"x".repeat(8191)}"/>`)), cut: false, kept: both },
  { name: "8193 characters of attributes", reply: xml(around(`<url a="${"x".repeat(8192)}"/>`)), cut: true, kept: ["/p1"] },
  { name: "a name of 256 characters", reply: xml(around(`<${"n".repeat(256)}/>`)), cut: false, kept: both },
  { name: "a name of 257 characters", reply: xml(around(`<${"n".repeat(257)}/>`)), cut: true, kept: ["/p1"] },
  { name: "an address of 4096 characters", reply: xml(urls("/p1", `/p1?${"q".repeat(4096 - SITE.length - 4)}`, "/p2")), cut: false, kept: both },
  { name: "an address of 4097 characters", reply: xml(urls("/p1", `/p1?${"q".repeat(4097 - SITE.length - 4)}`, "/p2")), cut: true, kept: both },
  { name: "an address of 4097 characters in CDATA", reply: xml(`${urls("/p1")}<url><loc><![CDATA[${"q".repeat(4097)}]]></loc></url>${urls("/p2")}`), cut: true, kept: both },
  { name: "5000 entries", reply: xml(urls("/p1").repeat(4999) + urls("/p2")), cut: false, kept: both },
  { name: "5001 entries", reply: xml(urls("/p1").repeat(5000) + urls("/p2")), cut: true, kept: ["/p1"] },
  { name: "5 MB", reply: () => ({ body: ofSize(MAX_SITEMAP_BYTES) }), cut: false, kept: both },
  { name: "5 MB and one byte", reply: () => ({ body: ofSize(MAX_SITEMAP_BYTES + 1) }), cut: true, kept: both },
  { name: "more than 5 MB", reply: () => ({ body: ofSize(MAX_SITEMAP_BYTES + 200) }), cut: true, kept: ["/p1"] },
  { name: "more than 5 MB, told beforehand", reply: () => ({ body: ofSize(MAX_SITEMAP_BYTES + 200), headers: { "content-length": String(MAX_SITEMAP_BYTES + 200) } }), cut: true, kept: ["/p1"] },
  { name: "5 MB unpacked (content-encoding)", reply: () => ({ body: zlib.gzipSync(ofSize(MAX_SITEMAP_BYTES)), headers: { "content-encoding": "gzip" } }), cut: false, kept: both },
  { name: "more than 5 MB unpacked (content-encoding)", reply: () => ({ body: zlib.gzipSync(ofSize(MAX_SITEMAP_BYTES + 200)), headers: { "content-encoding": "gzip" } }), cut: true, kept: ["/p1"] },
  { name: "5 MB unpacked (.gz)", reply: () => ({ body: zlib.gzipSync(ofSize(MAX_SITEMAP_BYTES)), type: "application/gzip" }), cut: false, kept: both },
  { name: "more than 5 MB unpacked (.gz)", reply: () => ({ body: zlib.gzipSync(ofSize(MAX_SITEMAP_BYTES + 200)), type: "application/gzip" }), cut: true, kept: ["/p1"] },
];

// Broken, cut off, or not readable: never whole.
const whole = urlset(urls("/p1", "/p2"));
const breaks: Row[] = [
  { name: "cut off after an entry", reply: () => ({ body: `<urlset xmlns="${SM}">${urls("/p1")}` }), cut: true, kept: ["/p1"] },
  { name: "cut off inside an address", reply: () => ({ body: `<urlset xmlns="${SM}">${urls("/p1")}<url><loc>${SITE}/p` }), cut: true, kept: ["/p1"] },
  { name: "cut off inside a closing tag", reply: () => ({ body: whole.slice(0, -2) }), cut: true, kept: both },
  { name: "cut off before anything was found", reply: () => ({ body: `<urlset xmlns="${SM}"><url>` }), cut: true, kept: [] },
  { name: "a bare & in an address", reply: xml(urls("/p1", "/p2?a=1&b=2")), cut: true, kept: ["/p1"] },
  { name: "an entity nobody declared", reply: xml(around("<url><loc>&nope;</loc></url>")), cut: true, kept: ["/p1"] },
  { name: "an attribute without quotes", reply: xml(around("<url a=b/>")), cut: true, kept: ["/p1"] },
  { name: "tags closed in the wrong order", reply: xml(around("<url><x></url></x>")), cut: true, kept: ["/p1"] },
  { name: "a name with two colons", reply: xml(around("<a:b:c/>")), cut: true, kept: ["/p1"] },
  { name: "words after the end", reply: () => ({ body: `${whole}more` }), cut: true, kept: both },
  { name: "a second root", reply: () => ({ body: whole + whole }), cut: true, kept: both },
  { name: "a DOCTYPE", reply: () => ({ body: `<!DOCTYPE urlset>${whole}` }), cut: true, kept: [] },
  { name: "nothing at all", reply: () => ({ body: "" }), cut: true, kept: [] },
  { name: "another kind of XML", reply: () => ({ body: `<rss><channel><link>${SITE}/p1</link></channel></rss>` }), cut: true, kept: [] },
  { name: "the line breaks", reply: () => ({ body: broken(`<urlset xmlns="${SM}">${urls("/p1")}`) }), cut: true, kept: ["/p1"] },
  { name: "the line breaks while unpacking", reply: () => ({ body: zlib.gzipSync(whole).subarray(0, -6), headers: { "content-encoding": "gzip" } }), cut: true, kept: both },
  { name: "a packed file cut off (.gz)", reply: () => ({ body: zlib.gzipSync(whole).subarray(0, -6), type: "application/gzip" }), cut: true, kept: both },
  { name: "the time for one answer ends", reply: () => ({ body: hanging(`<urlset xmlns="${SM}">${urls("/p1")}`) }), cut: true, kept: ["/p1"], opts: { timeoutMs: 60 } },
  { name: "an error of the site", reply: () => ({ status: 500 }), cut: true, kept: [] },
  { name: "no leave to read it", reply: () => ({ status: 403 }), cut: true, kept: [] },
  { name: "a redirect to another host", reply: () => ({ status: 302, headers: { location: "https://other.example/s.xml" } }), cut: true, kept: [] },
  { name: "read whole", reply: () => ({ body: whole }), cut: false, kept: both },
  { name: "read whole, with nothing in it", reply: () => ({ body: urlset("") }), cut: false, kept: [] },
];

const paths = (pages: Array<{ url: string }>) => pages.map((page) => page.url.slice(SITE.length));

describe("a list is whole only when every sitemap was read to its end", () => {
  describe.each([["limit", limits], ["break", breaks]] as const)("%s", (_kind, rows) => {
    it.each(rows)("$name, in the root: cut $cut", async ({ reply, cut, kept, opts }) => {
      const { request } = site({ "/sitemap.xml": reply });
      const listed = await listSite(`${SITE}/`, { request, lookup, ...opts });
      // The given page itself is always listed.
      expect({ cut: listed.cut, pages: paths(listed.pages) }).toEqual({ cut, pages: [...kept, "/"] });
    });

    it.each(rows)("$name, in a child: cut $cut", async ({ reply, cut, kept, opts }) => {
      const { request } = site({ "/sitemap.xml": { body: index("/a.xml", "/b.xml", "/c.xml") }, "/a.xml": { body: urlset(urls("/a")) }, "/b.xml": reply, "/c.xml": { body: urlset(urls("/c")) } });
      const listed = await listSite(`${SITE}/`, { request, lookup, ...opts });
      expect({ cut: listed.cut, pages: paths(listed.pages) }).toEqual({ cut, pages: ["/a", ...kept, "/c", "/"] });
    });
  });

  // The given page is the only entry, so no request is needed for titles.
  const home = { body: urlset(urls("/")) };
  const children = (count: number) => Array.from({ length: count }, (_, i) => `/s${i}.xml`);
  it.each([[57, false], [58, true], [200, true]])("%i child sitemaps in 60 requests: cut %s", async (count, cut) => {
    const names = children(count);
    const { request, asked } = site({ "/sitemap.xml": { body: index(...names) }, ...Object.fromEntries(names.map((name) => [name, home])) });
    const listed = await listSite(`${SITE}/`, { request, lookup });
    expect({ cut: listed.cut, pages: paths(listed.pages) }).toEqual({ cut, pages: ["/"] });
    expect(asked.length).toBeLessThanOrEqual(60);
  });

  it.each([[2, false], [3, true]])("sitemaps %i deep: cut %s", async (deep, cut) => {
    const { request } = site({
      "/sitemap.xml": { body: index("/1.xml") },
      "/1.xml": { body: index("/2.xml") },
      "/2.xml": deep === 2 ? home : { body: index("/3.xml") },
      "/3.xml": home,
    });
    expect((await listSite(`${SITE}/`, { request, lookup })).cut).toBe(cut);
  });

  it("the entry limit counts sitemaps in an index as well", () => {
    const at = parseSitemapXml(Buffer.from(index(...children(5000))));
    expect([at.entries.length, at.complete]).toEqual([5000, true]);
    const past = parseSitemapXml(Buffer.from(index(...children(5001))));
    expect([past.entries.length, past.complete]).toEqual([5000, false]);
  });

  it.each([
    ["in the root", { "/sitemap.xml": { body: `<urlset xmlns="${SM}">${urls("/p1", "/p2")}<!--${"x".repeat(5000)}-->${urls("/p3")}</urlset>` } }, ["/p1", "/p2"]],
    ["in a child", { "/sitemap.xml": { body: index("/a.xml") }, "/a.xml": { body: `<urlset xmlns="${SM}">${urls("/p1")}<!--${"x".repeat(5000)}-->${urls("/p2")}</urlset>` } }, ["/p1"]],
  ] as const)("the bytes for the whole list end %s: what came is kept", async (_where, replies, kept) => {
    const { request } = site(replies);
    const listed = await listSite(`${SITE}/`, { request, lookup, maxTotalBytes: 2000 });
    expect(listed).toMatchObject({ cut: true, pages: [...kept.map((p) => ({ url: SITE + p, title: null })), { url: `${SITE}/`, title: "/" }] });
  });

  it.each([
    ["in the root", { "/sitemap.xml": { body: hanging(`<urlset xmlns="${SM}">${urls("/p1")}`) } }],
    ["in a child", { "/sitemap.xml": { body: index("/a.xml") }, "/a.xml": { body: hanging(`<urlset xmlns="${SM}">${urls("/p1")}`) } }],
  ] as const)("the time for the whole list ends %s: what came is kept", async (_where, replies) => {
    const { request } = site(replies);
    expect(await listSite(`${SITE}/`, { request, lookup, totalTimeoutMs: 80 })).toMatchObject({ cut: true, leftOut: { time: 2 }, pages: [{ url: `${SITE}/p1`, title: null }, { url: `${SITE}/`, title: "/" }] });
  });

  it.each<[string, Record<string, Reply>, boolean]>([
    ["no robots.txt and no sitemap", {}, false],
    ["the site answers /sitemap.xml with a web page", { "/sitemap.xml": html("Not here") }, false],
    ["robots.txt cannot be read", { "/robots.txt": { status: 503 } }, true],
    ["robots.txt names a sitemap that is gone", { "/robots.txt": { type: "text/plain", body: `Sitemap: ${SITE}/gone.xml` } }, true],
    ["robots.txt names a sitemap Sosia may not ask for", { "/robots.txt": { type: "text/plain", body: "Sitemap: https://other.example/s.xml" } }, true],
    ["an index names a sitemap that is gone", { "/sitemap.xml": { body: index("/gone.xml") } }, true],
    ["an index names a sitemap on another host", { "/sitemap.xml": { body: `<sitemapindex xmlns="${SM}"><sitemap><loc>https://other.example/s.xml</loc></sitemap></sitemapindex>` } }, true],
  ])("%s", async (_name, replies, cut) => {
    const { request } = site(replies);
    const listed = await listSite(`${SITE}/`, { request, lookup });
    expect({ cut: listed.cut, pages: paths(listed.pages) }).toEqual({ cut, pages: ["/"] });
  });

  it.each<[string, Reply, boolean]>([
    ["is gone", missing, false],
    ["is a picture", { type: "image/png", body: "x" }, false],
    ["leads to another host", { status: 302, headers: { location: "https://other.example/" } }, true],
    ["fails on the site's side", { status: 500 }, true],
    ["is too large", { type: "text/html", body: "x".repeat(2 * 1024 * 1024 + 1) }, true],
    ["takes too long", { type: "text/html", body: hanging("") }, true],
  ])("a page that %s is left out; cut unless no page stands there", async (_name, reply, cut) => {
    for (const replies of [{ "/sitemap.xml": { body: whole }, "/p2": reply }, { "/": { type: "text/html", body: `<title>/</title><a href="/p1">1</a><a href="/p2">2</a>` }, "/p2": reply }] as Array<Record<string, Reply>>) {
      const { request } = site(replies);
      const listed = await listSite(`${SITE}/`, { request, lookup, timeoutMs: 80 });
      expect(listed.cut).toBe(cut);
      expect(paths(listed.pages)).not.toContain("/p2");
    }
  });
});

describe("an element counts by its own namespace", () => {
  const loc = (p: string, tag = "loc", extra = "") => `<${tag}${extra}>${SITE}/${p}</${tag}>`;
  const ns = (prefix: string, uri: string) => ` xmlns${prefix && `:${prefix}`}="${uri}"`;
  // `false` at the end: a <loc> stands where none may stand, so the sitemap names more than Sosia can read.
  const rows: Array<[name: string, xml: string, pages: string[], whole?: boolean]> = [
    ["default", `<urlset${ns("", SM)}><url>${loc("a")}</url></urlset>`, ["a"]],
    ["default, older and https names", `<urlset${ns("", "https://www.google.com/schemas/sitemap/0.84")}><url>${loc("a")}</url></urlset>`, ["a"]],
    ["default, written with a slash at the end", `<urlset${ns("", `${SM}/`)}><url>${loc("a")}</url></urlset>`, ["a"]],
    ["prefixed", `<sm:urlset${ns("sm", SM)}><sm:url>${loc("a", "sm:loc")}</sm:url></sm:urlset>`, ["a"]],
    ["default and prefix mean the same", `<urlset${ns("", SM)}${ns("sm", SM)}><sm:url>${loc("a")}${loc("b", "sm:loc")}</sm:url></urlset>`, ["a", "b"]],
    ["two prefixes, one redeclared", `<a:urlset${ns("a", SM)}${ns("b", SM)}><a:url${ns("a", OTHER)}>${loc("no")}</a:url><b:url${ns("a", OTHER)}>${loc("no", "a:loc")}${loc("b", "b:loc")}</b:url></a:urlset>`, ["b"], false],
    ["image:loc and video:loc beside loc", `<urlset${ns("", SM)}${ns("image", OTHER)}${ns("video", OTHER)}><url>${loc("no", "image:loc")}${loc("a")}${loc("no", "video:loc")}</url></urlset>`, ["a"]],
    ["image:loc deeper", `<urlset${ns("", SM)}${ns("image", OTHER)}><url>${loc("a")}<image:image>${loc("no", "image:loc")}${loc("no")}</image:image></url></urlset>`, ["a"], false],
    ["prefixed: no prefix is no namespace", `<sm:urlset${ns("sm", SM)}><sm:url>${loc("no")}${loc("a", "sm:loc")}</sm:url><url>${loc("no", "sm:loc")}</url></sm:urlset>`, ["a"], false],
    ["prefixed: prefix redeclared on loc without prefix", `<sm:urlset${ns("sm", SM)}><sm:url>${loc("a", "sm:loc")}${loc("no", "loc", ns("sm", OTHER))}</sm:url></sm:urlset>`, ["a"], false],
    ["prefixed: prefix redeclared on loc itself", `<sm:urlset${ns("sm", SM)}><sm:url>${loc("no", "sm:loc", ns("sm", OTHER))}${loc("a", "sm:loc")}</sm:url></sm:urlset>`, ["a"]],
    ["prefixed: prefix redeclared on url", `<sm:urlset${ns("sm", SM)}><sm:url${ns("sm", OTHER)}>${loc("no", "sm:loc")}${loc("no")}</sm:url><sm:url>${loc("a", "sm:loc")}</sm:url></sm:urlset>`, ["a"], false],
    ["prefixed: default is the sitemap's on loc", `<sm:urlset${ns("sm", SM)}><sm:url>${loc("a", "loc", ns("", SM))}${loc("no")}</sm:url></sm:urlset>`, ["a"], false],
    ["another prefix redeclared to the sitemap's", `<urlset${ns("", SM)}${ns("x", OTHER)}><url>${loc("no", "x:loc")}${loc("a", "x:loc", ns("x", SM))}${loc("no", "x:loc")}</url></urlset>`, ["a"]],
    ["foreign default on loc", `<urlset${ns("", SM)}><url>${loc("no", "loc", ns("", OTHER))}${loc("a")}</url></urlset>`, ["a"]],
    ["foreign default on url", `<urlset${ns("", SM)}><url${ns("", OTHER)}>${loc("no")}${loc("no", "loc", ns("", SM))}</url><url>${loc("a")}</url></urlset>`, ["a"], false],
    ["foreign default on url, prefixed inside", `<sm:urlset${ns("sm", SM)}><sm:url${ns("", OTHER)}>${loc("no")}${loc("a", "sm:loc")}</sm:url></sm:urlset>`, ["a"]],
    ["default taken away on loc", `<urlset${ns("", SM)}><url>${loc("no", "loc", ns("", ""))}${loc("a")}</url></urlset>`, ["a"], false],
    ["an empty element ends its own declaration", `<urlset${ns("", SM)}><url><x${ns("", OTHER)}/>${loc("a")}</url></urlset>`, ["a"]],
    ["a prefix nobody declared", `<urlset${ns("", SM)}><url>${loc("no", "zz:loc")}${loc("a")}</url></urlset>`, ["a"]],
    ["a prefix called like something every object has", `<urlset${ns("", SM)}><url>${loc("no", "constructor:loc")}${loc("a")}</url></urlset>`, ["a"]],
    ["bare", `<urlset><url>${loc("a")}</url></urlset>`, ["a"]],
    ["bare, said aloud", `<urlset${ns("", "")}><url>${loc("a")}</url></urlset>`, ["a"]],
    ["bare, with image:loc", `<urlset${ns("image", OTHER)}><url>${loc("a")}${loc("no", "image:loc")}${loc("no", "zz:loc")}</url></urlset>`, ["a"]],
    ["bare, foreign default inside", `<urlset><url>${loc("no", "loc", ns("", OTHER))}${loc("a")}</url><url${ns("", OTHER)}>${loc("no")}${loc("no", "loc", ns("", ""))}</url></urlset>`, ["a"], false],
    ["bare stays bare when a prefix is declared inside", `<urlset><url${ns("sm", SM)}>${loc("a")}</url><url>${loc("b")}</url></urlset>`, ["a", "b"]],
    ["bare, mixed with the sitemap's own namespace", `<urlset${ns("sm", SM)}><url>${loc("a")}${loc("b", "sm:loc")}</url><url${ns("", SM)}>${loc("c")}</url></urlset>`, ["a", "b", "c"]],
    ["comments in and around an address", `<!-- <loc>no</loc> --><urlset${ns("", SM)}><!-- x --><url><!-- ${loc("no")} --><loc>${SITE}/<!-- no -->a</loc></url></urlset><!-- x -->`, ["a"]],
    ["CDATA, whole and in part", `<urlset${ns("", SM)}><url><loc><![CDATA[${SITE}/a]]></loc></url><url><loc>${SITE}/<![CDATA[b]]>c</loc></url></urlset>`, ["a", "bc"]],
    ["CDATA with a tag written in it", `<urlset${ns("", SM)}><url><x><![CDATA[${loc("no")}]]></x>${loc("a")}</url></urlset>`, ["a"]],
    ["entities, in text and in a namespace", `<urlset xmlns="http://www.sitemaps.org&#47;schemas/sitemap/0.9"><url><loc>${SITE}/a?x=1&amp;y=&#x32;</loc></url></urlset>`, ["a?x=1&y=2"]],
    ["processing instructions", `<?xml version="1.0"?><?xml-stylesheet href="a.xsl"?><urlset${ns("", SM)}><?x <loc>no</loc> ?><url><loc>${SITE}/<?x y?>a</loc></url></urlset><?x?>`, ["a"]],
    ["words of an element inside loc are not the address", `<urlset${ns("", SM)}${ns("x", OTHER)}><url><loc>${SITE}/a<x:b>no<![CDATA[no]]></x:b></loc></url></urlset>`, ["a"], false],
    ["a loc inside loc", `<urlset${ns("", SM)}><url><loc>${SITE}/a<loc>no</loc></loc></url></urlset>`, ["a"], false],
    ["loc outside url", `<urlset${ns("", SM)}>${loc("no")}<sitemap>${loc("no")}</sitemap><url><x>${loc("no")}</x>${loc("a")}</url></urlset>`, ["a"], false],
    ["an empty loc", `<urlset${ns("", SM)}><url><loc/><loc> </loc>${loc("a")}</url></urlset>`, ["a"]],
  ];

  it.each(rows)("%s", (_name, text, pages, whole = true) => {
    const want = { entries: pages.map((p) => ({ kind: "page", url: `${SITE}/${p}` })), complete: whole, ...(whole ? {} : { left: "unreadable" }) };
    expect(parseSitemapXml(Buffer.from(text))).toEqual(want);
    // The same rules hold for an index of sitemaps.
    const asIndex = text.replace(/\bsitemap>/g, "other>").replace(/\burlset\b/g, "sitemapindex").replace(/(<\/?(?:\w+:)?)url\b/g, "$1sitemap");
    expect(parseSitemapXml(Buffer.from(asIndex))).toEqual({ ...want, entries: want.entries.map((entry) => ({ ...entry, kind: "sitemap" })) });
    // And wherever the text is split while it is read.
    for (const pad of [1000, 1010, 1020]) expect(parseSitemapXml(Buffer.from(text.replace(/<(?:sm:|a:)?url\b/, `<!--${"x".repeat(pad - 200)}-->$&`)))).toEqual(want);
  });

  it.each([
    ["a foreign default", `<urlset${ns("", OTHER)}><url>${loc("no")}${loc("no", "loc", ns("", SM))}</url></urlset>`],
    ["a foreign prefix", `<x:urlset${ns("x", OTHER)}${ns("", SM)}><url>${loc("no")}</url></x:urlset>`],
    ["a prefix nobody declared", `<sm:urlset><url>${loc("no")}</url></sm:urlset>`],
    ["another name", `<feed${ns("", SM)}><url>${loc("no")}</url></feed>`],
  ])("a root with %s is no sitemap Sosia can read: nothing found, and not whole", (_name, text) => {
    expect(parseSitemapXml(Buffer.from(text))).toEqual({ entries: [], complete: false, left: "unreadable" });
  });
});

// `cut: false` means that Sosia knows of no page it left out. Each reason alone is enough for true.
describe("every address that was seen and not taken is told with its reason", () => {
  const map = (...locs: string[]): Reply => ({ body: urlset(locs.map((l) => `<url><loc>${l}</loc></url>`).join("")) });
  const page = (body: string): Reply => ({ type: "text/html", body: `<title>t</title><p>Words.</p>${body}` });
  const robotsTxt = (body: string): Reply => ({ type: "text/plain", body });
  const moved = (location: string): Reply => ({ status: 302, headers: { location } });
  const in16 = (text: string, big = false) => {
    const bytes = Buffer.from(`\uFEFF${text}`, "utf16le");
    return big ? bytes.swap16() : bytes;
  };
  const cafe = (encoding: string) => `<?xml version="1.0" encoding="${encoding}"?>${urlset(urls("/caf\u00e9"))}`;
  const CAFE = "/caf%C3%A9";

  const rows: Array<[name: string, replies: Record<string, Reply>, leftOut: Record<string, number>, pages: string[], opts?: ListOptions]> = [
    // Nothing left out
    ["no sitemap, and every link taken", { "/": page('<a href="/a">a</a>'), "/a": page('<a href="/">home</a><a href="/b">b</a>'), "/b": page('<a href="/a">a</a><a href="#top">top</a>') }, {}, ["/", "/a", "/b"]],
    ["no sitemap, links to elsewhere, pictures and mail", { "/": page('<a href="https://other.example/">o</a><a href="/a.png">p</a><a href="mailto:marlo@marlo.example">m</a><a href="javascript:void(0)">j</a><a href="tel:1">t</a>') }, {}, ["/"]],
    ["http:// on the same host", { "/sitemap.xml": map("http://marlo.example/a", `${SITE}/b`) }, {}, ["/a", "/b", "/"]],
    ["relative addresses", { "/robots.txt": robotsTxt("Sitemap: /maps/m.xml"), "/maps/m.xml": map("/a", "b") }, {}, ["/a", "/maps/b", "/"]],
    ["a link written http://, and one by <base>", { "/": page('<base href="/in/"><a href="http://marlo.example/a">a</a><a href="b">b</a>') }, {}, ["/", "/a", "/in/b"]],
    ["an index with http:// and relative addresses", { "/sitemap.xml": { body: `<sitemapindex xmlns="${SM}"><sitemap><loc>http://marlo.example/1.xml</loc></sitemap><sitemap><loc>2.xml</loc></sitemap></sitemapindex>` }, "/1.xml": map(`${SITE}/a`), "/2.xml": map(`${SITE}/b`) }, {}, ["/a", "/b", "/"]],
    ["lines of robots.txt end with \\r", { "/robots.txt": robotsTxt(`User-agent: *\rSitemap: ${SITE}/m.xml\rAllow: /`), "/m.xml": map(`${SITE}/a`) }, {}, ["/a", "/"]],
    ["lines of robots.txt end in three ways", { "/robots.txt": robotsTxt(`#x\r\nSitemap : ${SITE}/1.xml # one\nsitemap:${SITE}/2.xml\r\rSITEMAP:\t/3.xml`), "/1.xml": map(`${SITE}/a`), "/2.xml": map(`${SITE}/b`), "/3.xml": map(`${SITE}/c`) }, {}, ["/a", "/b", "/c", "/"]],
    ["ISO-8859-1", { "/sitemap.xml": { body: Buffer.from(cafe("ISO-8859-1"), "latin1") } }, {}, [CAFE, "/"]],
    ["windows-1252", { "/sitemap.xml": { body: Buffer.from(cafe("windows-1252").replace('"?>', `" ?>`), "latin1") } }, {}, [CAFE, "/"]],
    ["UTF-16, little end first", { "/sitemap.xml": { body: in16(cafe("UTF-16")) } }, {}, [CAFE, "/"]],
    ["UTF-16, big end first", { "/sitemap.xml": { body: in16(cafe("UTF-16"), true) } }, {}, [CAFE, "/"]],
    ["UTF-16 without a mark", { "/sitemap.xml": { body: in16(cafe("UTF-16LE")).subarray(2) } }, {}, [CAFE, "/"]],
    ["UTF-8 with a mark", { "/sitemap.xml": { body: `\uFEFF${cafe("utf-8")}` } }, {}, [CAFE, "/"]],
    ["a page that is gone, and one that is no page", { "/sitemap.xml": map(`${SITE}/gone`, `${SITE}/x`), "/gone": missing, "/x": { type: "image/png", body: "x" } }, {}, ["/"]],
    // One reason each
    ["a link of a picture map", { "/": page('<map><area href="/a"></map>') }, {}, ["/", "/a"]],
    ["unreadable: a <url> in an index", { "/sitemap.xml": { body: `<sitemapindex xmlns="${SM}"><sitemap><loc>/1.xml</loc></sitemap>${urls("/b")}</sitemapindex>` }, "/1.xml": map("/a") }, { unreadable: 1 }, ["/a", "/"]],
    ["unreadable: a <sitemap> among pages", { "/sitemap.xml": { body: urlset(`${urls("/a")}<sitemap><loc>/1.xml</loc></sitemap>`) } }, { unreadable: 1 }, ["/a", "/"]],
    ["unreadable: a <url> one level too deep", { "/sitemap.xml": { body: urlset(`${urls("/a")}<url>${urls("/b")}</url>`) } }, { unreadable: 1 }, ["/a", "/"]],
    ["unreadable: an address in a tag inside <loc>", { "/sitemap.xml": { body: urlset(`${urls("/a")}<url><loc><b>/b</b></loc></url>`) } }, { unreadable: 1 }, ["/a", "/"]],
    ["limit: an address that grows too long", { "/sitemap.xml": map("/a", `/${"\u00e9".repeat(1000)}`) }, { limit: 1 }, ["/a", "/"]],
    ["not followed, and then reached by a redirect", { "/": page('<a href="/a">a</a>'), "/a": page('<a href="/b">b</a><a href="/c">c</a>'), "/b": page('<a href="/d">d</a>'), "/c": moved("/d") }, {}, ["/", "/a", "/b", "/d"]],
    ["not followed", { "/": page('<a href="/a">a</a>'), "/a": page('<a href="/b">b</a>'), "/b": page('<a href="/c">c</a>') }, { "not followed": 1 }, ["/", "/a", "/b"]],
    ["www twin, in a sitemap", { "/sitemap.xml": map("https://www.marlo.example/a", `${SITE}/b`) }, { "www twin": 1 }, ["/b", "/"]],
    ["www twin, as a link", { "/": page('<a href="https://www.marlo.example/a">a</a>') }, { "www twin": 1 }, ["/"]],
    ["other host, in a sitemap", { "/sitemap.xml": map("https://other.example/a", `${SITE}/b`) }, { "other host": 1 }, ["/b", "/"]],
    ["other host, by a redirect", { "/": page('<a href="/a">a</a>'), "/a": moved("https://other.example/") }, { "other host": 1 }, ["/"]],
    ["refused: a port", { "/sitemap.xml": map(`${SITE}:8443/a`, `${SITE}/b`) }, { refused: 1 }, ["/b", "/"]],
    ["refused: a sign-in, as a link", { "/": page('<a href="https://a:b@marlo.example/a">a</a>') }, { refused: 1 }, ["/"]],
    ["refused: a redirect to http://", { "/sitemap.xml": map(`${SITE}/a`), "/a": moved("http://marlo.example/b") }, { refused: 1 }, ["/"]],
    ["unreadable: an address", { "/sitemap.xml": map("https://[", `${SITE}/b`) }, { unreadable: 1 }, ["/b", "/"]],
    ["unreadable: broken XML", { "/sitemap.xml": { body: `<urlset xmlns="${SM}">${urls("/b")}` } }, { unreadable: 1 }, ["/b", "/"]],
    ["unreadable: names nothing Sosia knows", { "/sitemap.xml": { body: `<sm:urlset xmlns:sm="${SM}">${urls("/b")}</sm:urlset>` } }, { unreadable: 1 }, ["/"]],
    ["unreadable: not the UTF-8 it should be", { "/sitemap.xml": { body: Buffer.from(urlset(urls("/b", "/caf\u00e9")), "latin1") } }, { unreadable: 1 }, ["/"]],
    ["unreadable: not the encoding it declares", { "/sitemap.xml": { body: Buffer.from(cafe("UTF-8"), "latin1") } }, { unreadable: 1 }, ["/"]],
    ["unreadable: an encoding nobody knows", { "/sitemap.xml": { body: cafe("x-marlo") } }, { unreadable: 1 }, ["/"]],
    ["unreadable: says UTF-16 and is not", { "/sitemap.xml": { body: cafe("UTF-16") } }, { unreadable: 1 }, ["/"]],
    ["failed: a page", { "/sitemap.xml": map(`${SITE}/a`), "/a": { status: 500 } }, { failed: 1 }, ["/"]],
    ["failed: a named sitemap that is not there", { "/robots.txt": robotsTxt(`Sitemap: ${SITE}/m.xml`) }, { failed: 1 }, ["/"]],
    ["failed: http:// that is not there on https://", { "/sitemap.xml": map("http://marlo.example/a"), "/a": missing }, { failed: 1 }, ["/"]],
    ["failed: the line breaks", { "/sitemap.xml": { body: broken(`<urlset xmlns="${SM}">${urls("/b")}`) } }, { failed: 1 }, ["/b", "/"]],
    ["time: a page", { "/sitemap.xml": map(`${SITE}/a`), "/a": { type: "text/html", body: hanging("") } }, { time: 1 }, ["/"], { timeoutMs: 60 }],
    ["limit: pages", { "/sitemap.xml": map(`${SITE}/a`, `${SITE}/b`, `${SITE}/c`) }, { limit: 2 }, ["/a", "/"], { maxPages: 2 }],
    ["limit: pages, as links", { "/": page('<a href="/a">a</a><a href="/b">b</a><a href="/c">c</a>') }, { limit: 2 }, ["/", "/a"], { maxPages: 2 }],
    ["limit: one place is the given page's", { "/sitemap.xml": map(`${SITE}/a`) }, { limit: 1 }, ["/"], { maxPages: 1 }],
    ["limit: requests", { "/sitemap.xml": map(`${SITE}/a`, `${SITE}/b`) }, { limit: 1 }, ["/a", "/b", "/"], { maxRequests: 4 }],
    ["limit: a page too large", { "/sitemap.xml": map(`${SITE}/a`), "/a": { type: "text/html", body: "x".repeat(2 * 1024 * 1024 + 1) } }, { limit: 1 }, ["/"]],
    ["limit: links deeper than a page is read", { "/": page(`${"<i>".repeat(70)}<a href="/a">a</a>`) }, { limit: 1 }, ["/"]],
    ["limit: an address too long, as a link", { "/": page(`<a href="/${"a".repeat(4096)}">a</a>`) }, { limit: 1 }, ["/"]],
    ["limit: a line of robots.txt", { "/robots.txt": robotsTxt(`Sitemap:${" ".repeat(5000)}/m.xml`) }, { limit: 1 }, ["/"]],
  ];
  it.each(rows)("%s", async (_name, replies, leftOut, pages, opts) => {
    const { request } = site(replies);
    const listed = await listSite(`${SITE}/`, { request, lookup, ...opts });
    expect({ leftOut: listed.leftOut, cut: listed.cut, pages: paths(listed.pages) }).toEqual({ leftOut, cut: Object.keys(leftOut).length > 0, pages });
  });

  it("isCut is true for each reason alone, and false for none", () => {
    for (const reason of ["limit", "time", "failed", "unreadable", "not followed", "www twin", "other host", "refused"] as const) expect(isCut({ [reason]: 1 })).toBe(true);
    expect(isCut({})).toBe(false);
  });
});
