// Listing and taking pages from the owner's website (story rt-69).
// Every person, site, and page here is made up; no real network is contacted.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";

import { distinctSources } from "../distinct-sources.ts";
import { forget } from "../forget.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import {
  addPage,
  fetchPage,
  MAX_PDF_BYTES,
  SCRIPT_ONLY_PAGE,
  type PageAddress,
  type PageAnswer,
  type PageLookup,
  type PageRequest,
} from "../material/page.ts";
import { listSite, PAGE_LIST_FILE, readPageList, takePages } from "../material/page-list.ts";
import { addText, MirrorError } from "../record.ts";
import { answers } from "./material/decks.ts";
import { makePdf } from "./material/make.ts";

const temps: string[] = [];
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-page-list-"));
  temps.push(dir);
  return dir;
}
function makeHome(mode: "own" | "mirror" = "own"): string {
  const dir = tempDir();
  createTwin(twinDbPath(dir), mode).close();
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const PUBLIC: PageAddress = { address: "93.184.216.34", family: 4 };
const publicLookup: PageLookup = async () => [PUBLIC];

const htmlPage = (title: string, body: string) =>
  new Response(`<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });

const xmlResponse = (body: string | Buffer, extraHeaders: Record<string, string> = {}) =>
  new Response(body, {
    status: 200,
    headers: { "content-type": "application/xml; charset=utf-8", ...extraHeaders },
  });

function sitemapXml(urls: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${u}</loc></url>`).join("")}</urlset>`;
}

function sitemapIndexXml(sitemaps: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${sitemaps.map((s) => `<sitemap><loc>${s}</loc></sitemap>`).join("")}</sitemapindex>`;
}

describe("listSite: sitemaps, crawl, limits, and safety", () => {
  it("lists 12 pages with titles and cut: false from marlo.example's sitemap, one request at a time", async () => {
    const slugs = Array.from({ length: 12 }, (_, i) => (i === 0 ? "/" : `/page-${i}`));
    const sitemap = sitemapXml(slugs.map((s) => `https://marlo.example${s}`));
    let inFlight = 0;
    let maxInFlight = 0;

    const base = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (u.pathname === "/sitemap.xml") return xmlResponse(sitemap);
      const idx = slugs.indexOf(u.pathname);
      if (idx >= 0) return htmlPage(`Marlo Page ${idx}`, `<p>Pottery notes for page ${idx}.</p>`);
      return new Response("Not found", { status: 404 });
    });
    const request: PageRequest = async (url, addresses, signal) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        return await base(url, addresses, signal);
      } finally {
        inFlight -= 1;
      }
    };

    const result = await listSite("https://marlo.example/", { request, lookup: publicLookup });
    expect(result.cut).toBe(false);
    expect(result.pages).toHaveLength(12);
    expect(result.pages[0]).toEqual({ url: "https://marlo.example/", title: "Marlo Page 0" });
    expect(result.pages[11]).toEqual({ url: "https://marlo.example/page-11", title: "Marlo Page 11" });
    expect(maxInFlight).toBe(1);
  });

  it("reads robots.txt Sitemap directives and follows sitemap indexes up to depth 2 only", async () => {
    const fetchedSitemaps: string[] = [];
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") {
        return new Response("User-agent: *\nSitemap: https://marlo.example/maps/root.xml\nSitemap: https://other.example/evil.xml\n", {
          status: 200,
          headers: { "content-type": "text/plain" },
        });
      }
      if (u.pathname.startsWith("/maps/")) fetchedSitemaps.push(u.pathname);
      if (u.pathname === "/maps/root.xml") return xmlResponse(sitemapIndexXml(["https://marlo.example/maps/sub.xml"]));
      if (u.pathname === "/maps/sub.xml") {
        return xmlResponse(sitemapIndexXml(["https://marlo.example/maps/leaf.xml"]));
      }
      if (u.pathname === "/maps/leaf.xml") {
        // Depth 2: pages here are read, but any child sitemap (depth 3) is stopped.
        return xmlResponse(
          `<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://marlo.example/maps/too-deep.xml</loc></sitemap></sitemapindex>`,
        );
      }
      if (u.pathname === "/maps/too-deep.xml") {
        return xmlResponse(sitemapXml(["https://marlo.example/never"]));
      }
      if (u.pathname === "/") return htmlPage("Marlo Home", "<p>Home page</p>");
      return new Response("Not found", { status: 404 });
    });

    const result = await listSite("https://marlo.example/", { request, lookup: publicLookup });
    expect(fetchedSitemaps).toEqual(["/maps/root.xml", "/maps/sub.xml", "/maps/leaf.xml"]);
    expect(fetchedSitemaps).not.toContain("/maps/too-deep.xml");
    expect(result.cut).toBe(true);
  });

  it("without a sitemap, collects links from the given page and one step further, on the same host only", async () => {
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt" || u.pathname === "/sitemap.xml") return new Response("", { status: 404 });
      if (u.pathname === "/") {
        return htmlPage(
          "Marlo Home",
          `<a href="/work">Work</a> <a href="https://marlo.example/notes">Notes</a> <a href="https://other.example/outside">Outside</a> <a href="https://www.marlo.example/www-only">WWW</a>`,
        );
      }
      if (u.pathname === "/work") {
        return htmlPage("Work", `<a href="/work/kilns">Kilns</a> <a href="https://elsewhere.example/x">Elsewhere</a>`);
      }
      if (u.pathname === "/notes") {
        return htmlPage("Notes", `<p>Workshop notes</p>`);
      }
      if (u.pathname === "/work/kilns") {
        // Depth 2: links from here are NOT followed (more than one step further).
        return htmlPage("Kilns", `<a href="/work/kilns/deep">Too far</a>`);
      }
      if (u.pathname === "/work/kilns/deep") {
        return htmlPage("Deep", `<p>Should not be crawled</p>`);
      }
      return new Response("Not found", { status: 404 });
    });

    const result = await listSite("https://marlo.example/", { request, lookup: publicLookup });
    expect(result.cut).toBe(false);
    expect(result.pages).toEqual([
      { url: "https://marlo.example/", title: "Marlo Home" },
      { url: "https://marlo.example/work", title: "Work" },
      { url: "https://marlo.example/notes", title: "Notes" },
      { url: "https://marlo.example/work/kilns", title: "Kilns" },
    ]);
  });

  it("treats www. and bare domain as the same host only when the first page redirected between them", async () => {
    const requestWithRedirect = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.hostname === "marlo.example" && u.pathname === "/") {
        return new Response(null, { status: 301, headers: { location: "https://www.marlo.example/" } });
      }
      if (u.pathname === "/robots.txt" || u.pathname === "/sitemap.xml") return new Response("", { status: 404 });
      if (u.hostname === "www.marlo.example" && u.pathname === "/") {
        return htmlPage("Marlo Home", `<a href="https://marlo.example/about">About bare</a> <a href="https://blog.marlo.example/sub">Sub</a>`);
      }
      if (u.hostname === "marlo.example" && u.pathname === "/about") {
        return htmlPage("About Marlo", "<p>Ceramicist</p>");
      }
      return new Response("Not found", { status: 404 });
    });

    const redirected = await listSite("https://marlo.example/", { request: requestWithRedirect, lookup: publicLookup });
    expect(redirected.pages).toEqual([
      { url: "https://www.marlo.example/", title: "Marlo Home" },
      { url: "https://marlo.example/about", title: "About Marlo" },
    ]);

    // Without a first-page www redirect, a redirect from /about to www.marlo.example is refused.
    const requestNoFirstRedirect = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt" || u.pathname === "/sitemap.xml") return new Response("", { status: 404 });
      if (u.hostname === "marlo.example" && u.pathname === "/") {
        return htmlPage("Marlo Home", `<a href="/about">About</a>`);
      }
      if (u.hostname === "marlo.example" && u.pathname === "/about") {
        return new Response(null, { status: 302, headers: { location: "https://www.marlo.example/about" } });
      }
      if (u.hostname === "www.marlo.example") {
        return htmlPage("Should Not Fetch", "<p>Nope</p>");
      }
      return new Response("Not found", { status: 404 });
    });

    const noRedirect = await listSite("https://marlo.example/", { request: requestNoFirstRedirect, lookup: publicLookup });
    expect(noRedirect.pages).toEqual([{ url: "https://marlo.example/", title: "Marlo Home" }]);
  });

  it("caps a 300-page site at 60 pages with cut: true in at most 60 requests", async () => {
    const urls = Array.from({ length: 300 }, (_, i) => `https://marlo.example/item-${i + 1}`);
    const sitemap = sitemapXml(urls);
    let requests = 0;

    const base = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (u.pathname === "/sitemap.xml") return xmlResponse(sitemap);
      if (u.pathname === "/") return htmlPage("Marlo Home", "<p>Home</p>");
      const match = /^\/item-(\d+)$/.exec(u.pathname);
      if (match) return htmlPage(`Item ${match[1]}`, `<p>Entry ${match[1]}</p>`);
      return new Response("Not found", { status: 404 });
    });
    const request: PageRequest = (url, addresses, signal) => {
      requests += 1;
      return base(url, addresses, signal);
    };

    const result = await listSite("https://marlo.example/", { request, lookup: publicLookup });
    expect(result.pages).toHaveLength(60);
    expect(result.cut).toBe(true);
    expect(requests).toBeLessThanOrEqual(60);
  });

  it("terminates cleanly on an endless calendar (/day/1 -> /day/2 -> ...) within limits", async () => {
    let requests = 0;
    const base = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt" || u.pathname === "/sitemap.xml") return new Response("", { status: 404 });
      const match = /^\/day\/(\d+)$/.exec(u.pathname);
      if (match) {
        const day = Number(match[1]);
        return htmlPage(`Day ${day}`, `<a href="/day/${day + 1}">Next</a> <a href="/day/${day + 100}">Jump</a>`);
      }
      return new Response("Not found", { status: 404 });
    });
    const request: PageRequest = (url, addresses, signal) => {
      requests += 1;
      return base(url, addresses, signal);
    };

    const result = await listSite("https://marlo.example/day/1", { request, lookup: publicLookup });
    expect(requests).toBeLessThanOrEqual(60);
    expect(result.pages.length).toBeLessThanOrEqual(60);
    expect(result.pages[0]?.url).toBe("https://marlo.example/day/1");
  });

  it("reads a self-listing or cyclic sitemap only once", async () => {
    const counts = new Map<string, number>();
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      counts.set(u.pathname, (counts.get(u.pathname) ?? 0) + 1);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (u.pathname === "/sitemap.xml") {
        return xmlResponse(sitemapIndexXml(["https://marlo.example/sitemap.xml", "https://marlo.example/sitemap-b.xml"]));
      }
      if (u.pathname === "/sitemap-b.xml") {
        return xmlResponse(
          `<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://marlo.example/sitemap.xml</loc></sitemap></sitemapindex>`,
        );
      }
      if (u.pathname === "/") return htmlPage("Marlo Home", "<p>Wood kilns</p>");
      return new Response("Not found", { status: 404 });
    });

    await listSite("https://marlo.example/", { request, lookup: publicLookup });
    expect(counts.get("/sitemap.xml")).toBe(1);
    expect(counts.get("/sitemap-b.xml")).toBe(1);
  });

  it("refuses a 3rd-hop redirect to loopback, private network, or another host", async () => {
    for (const target of ["https://127.0.0.1/secret", `https://${[10, 0, 0, 9].join(".")}/internal`, "https://other.example/steal"]) {
      const touched: string[] = [];
      const request = answers(async (rawUrl) => {
        const u = new URL(rawUrl);
        touched.push(u.href);
        if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
        if (u.pathname === "/sitemap.xml") {
          return xmlResponse(sitemapXml(["https://marlo.example/ok", "https://marlo.example/hop0"]));
        }
        if (u.pathname === "/" || u.pathname === "/ok") return htmlPage("Good Page", "<p>Safe</p>");
        if (u.pathname === "/hop0") return new Response(null, { status: 302, headers: { location: "/hop1" } });
        if (u.pathname === "/hop1") return new Response(null, { status: 302, headers: { location: "/hop2" } });
        if (u.pathname === "/hop2") return new Response(null, { status: 302, headers: { location: target } });
        return new Response("Should never reach", { status: 200 });
      });

      const result = await listSite("https://marlo.example/", { request, lookup: publicLookup });
      expect(result.pages).toEqual([{ url: "https://marlo.example/ok", title: "Good Page" }]);
      expect(touched).not.toContain(target);
    }
  });

  it("refuses DNS rebinding when a host turns private between two requests", async () => {
    const home = makeHome();
    let lookupCalls = 0;
    const rebindingLookup: PageLookup = async () => {
      lookupCalls += 1;
      // First 4 lookups (entry, robots, sitemap, /bio title) are public; takePages gets private IP!
      if (lookupCalls <= 4) return [PUBLIC];
      return [{ address: "127.0.0.1", family: 4 }];
    };
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (u.pathname === "/sitemap.xml") return xmlResponse(sitemapXml(["https://marlo.example/bio"]));
      if (u.pathname === "/") return htmlPage("Home", "<p>Home</p>");
      if (u.pathname === "/bio") return htmlPage("Bio", "<p>Ceramicist</p>");
      return new Response("Not found", { status: 404 });
    });

    const listed = await listSite("https://marlo.example/", { home, request, lookup: rebindingLookup });
    expect(listed.pages).toEqual([{ url: "https://marlo.example/bio", title: "Bio" }]);

    const taken = await takePages(home, listed.list, ["https://marlo.example/bio"], { request, lookup: rebindingLookup });
    expect(taken.added).toEqual([]);
    expect(taken.failed).toHaveLength(1);
    expect(taken.failed[0]!.reason).toMatch(/local or private/i);
  });

  it("stops a packed sitemap that unpacks to 50 MB at 5 MB (both Content-Encoding: gzip and .xml.gz)", async () => {
    // 50 MB of repeated XML comments compresses to ~50 KB of gzip!
    const huge = Buffer.concat([
      Buffer.from('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'),
      Buffer.alloc(50 * 1024 * 1024, 0x20),
      Buffer.from("</urlset>"),
    ]);
    const packed = zlib.gzipSync(huge);
    expect(packed.length).toBeLessThan(200 * 1024);

    // 1) Content-Encoding: gzip
    const reqHeaderGzip = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (u.pathname === "/sitemap.xml") {
        return new Response(packed, { status: 200, headers: { "content-type": "application/xml", "content-encoding": "gzip" } });
      }
      if (u.pathname === "/") return htmlPage("Home", "<p>Safe</p>");
      return new Response("Not found", { status: 404 });
    });

    await expect(
      fetchPage("https://marlo.example/sitemap.xml", { request: reqHeaderGzip, lookup: publicLookup, types: ["xml"] }),
    ).rejects.toThrow(/too large.*5 MB/i);

    const listed1 = await listSite("https://marlo.example/", { request: reqHeaderGzip, lookup: publicLookup });
    expect(listed1.cut).toBe(true);

    // 2) .xml.gz served as application/gzip (no Content-Encoding header)
    const reqFileGz = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") {
        return new Response("Sitemap: https://marlo.example/sitemap.xml.gz\n", { status: 200, headers: { "content-type": "text/plain" } });
      }
      if (u.pathname === "/sitemap.xml.gz") {
        return new Response(packed, { status: 200, headers: { "content-type": "application/gzip" } });
      }
      if (u.pathname === "/") return htmlPage("Home", "<p>Safe</p>");
      return new Response("Not found", { status: 404 });
    });

    await expect(
      fetchPage("https://marlo.example/sitemap.xml.gz", { request: reqFileGz, lookup: publicLookup, types: ["xml"] }),
    ).rejects.toThrow(/too large.*5 MB/i);

    const listed2 = await listSite("https://marlo.example/", { request: reqFileGz, lookup: publicLookup });
    expect(listed2.cut).toBe(true);
  });

  it("deduplicates addresses differing only in query or fragment, and strips HTML markup from titles", async () => {
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (u.pathname === "/sitemap.xml") {
        return xmlResponse(
          sitemapXml([
            "https://marlo.example/work?a=1",
            "https://marlo.example/work?a=2",
            "https://marlo.example/work#top",
            "https://marlo.example/about",
          ]),
        );
      }
      if (u.pathname === "/") return htmlPage("Home", "<p>Home</p>");
      if (u.pathname === "/work") {
        return htmlPage("<b>Marlo</b> <script>alert(1)</script>   Work", "<p>Kilns</p>");
      }
      if (u.pathname === "/about") {
        return htmlPage("&lt;img src=x onerror=alert(1)&gt;Marlo &amp; Co", "<p>Bio</p>");
      }
      return new Response("Not found", { status: 404 });
    });

    const result = await listSite("https://marlo.example/", { request, lookup: publicLookup });
    expect(result.cut).toBe(false);
    expect(result.pages).toEqual([
      { url: "https://marlo.example/work?a=1", title: "Marlo Work" },
      { url: "https://marlo.example/about", title: "Marlo & Co" },
    ]);
  });

  it("refuses addresses with a username or password", async () => {
    let called = 0;
    const request = answers(async () => {
      called += 1;
      return htmlPage("Nope", "<p>Nope</p>");
    });
    await expect(listSite("https://marlo:secret@marlo.example/", { request, lookup: publicLookup })).rejects.toThrow(/username or password/i);
    expect(called).toBe(0);
  });

  it("gives the script-only message when a page shows nothing without scripts", async () => {
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt" || u.pathname === "/sitemap.xml") return new Response("", { status: 404 });
      return new Response(`<html><head><title>App</title></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>`, {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    });

    await expect(listSite("https://marlo.example/", { request, lookup: publicLookup })).rejects.toThrow(SCRIPT_ONLY_PAGE);
    await expect(fetchPage("https://marlo.example/", { request, lookup: publicLookup })).rejects.toThrow(SCRIPT_ONLY_PAGE);
  });
});

describe("takePages, PDFs, distinctSources, and forget", () => {
  it("refuses an unlisted address and adds nothing, and refuses a stale list id", async () => {
    const home = makeHome();
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (u.pathname === "/sitemap.xml") return xmlResponse(sitemapXml(["https://marlo.example/bio"]));
      if (u.pathname === "/") return htmlPage("Home", "<p>Home</p>");
      if (u.pathname === "/bio") return htmlPage("Bio", "<p>Marlo builds kilns.</p>");
      return htmlPage("Secret", "<p>Should never be added</p>");
    });

    const listed = await listSite("https://marlo.example/", { home, request, lookup: publicLookup });
    expect(readPageList(home)?.id).toBe(listed.list);

    await expect(
      takePages(home, listed.list, ["https://marlo.example/bio", "https://marlo.example/not-listed"], { request, lookup: publicLookup }),
    ).rejects.toThrow(/current list/i);
    await expect(
      takePages(home, "wrong-list-id", ["https://marlo.example/bio"], { request, lookup: publicLookup }),
    ).rejects.toThrow(/no longer current/i);

    const db = openTwin(home);
    try {
      expect((db.prepare("SELECT COUNT(*) AS n FROM documents").get() as { n: number }).n).toBe(0);
    } finally {
      db.close();
    }
  });

  it("puts a page that now redirects elsewhere in failed with its reason, and adds the others", async () => {
    const home = makeHome();
    let phase: "list" | "take" = "list";
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (u.pathname === "/sitemap.xml") {
        return xmlResponse(sitemapXml(["https://marlo.example/good", "https://marlo.example/turns-bad"]));
      }
      if (u.pathname === "/") return htmlPage("Home", "<p>Home</p>");
      if (u.pathname === "/good") return htmlPage("Good", "<p>Wood-fired stoneware in Vermont.</p>");
      if (u.pathname === "/turns-bad") {
        if (phase === "list") return htmlPage("Was Fine", "<p>Fine during list</p>");
        return new Response(null, { status: 302, headers: { location: "https://other.example/moved" } });
      }
      return new Response("Not found", { status: 404 });
    });

    const listed = await listSite("https://marlo.example/", { home, request, lookup: publicLookup });
    phase = "take";
    const taken = await takePages(
      home,
      listed.list,
      ["https://marlo.example/good", "https://marlo.example/turns-bad"],
      { request, lookup: publicLookup },
    );

    expect(taken.added).toHaveLength(1);
    expect(taken.added[0]!.url).toBe("https://marlo.example/good");
    expect(taken.failed).toHaveLength(1);
    expect(taken.failed[0]!.url).toBe("https://marlo.example/turns-bad");
    expect(taken.failed[0]!.reason).toMatch(/another host/i);
  });

  it("reads a PDF on the owner's site like a dropped file (up to 10 MB) and refuses PDFs over 10 MB", async () => {
    const home = makeHome();
    const pdfBytes = makePdf([[{ text: "Marlo Quill", x: 72, y: 720 }, { text: "Salt kiln builder", x: 72, y: 700 }]]);
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (u.pathname === "/sitemap.xml") {
        return xmlResponse(sitemapXml(["https://marlo.example/cv.pdf", "https://marlo.example/huge.pdf"]));
      }
      if (u.pathname === "/") return htmlPage("Home", "<p>Home</p>");
      if (u.pathname === "/cv.pdf") {
        return new Response(pdfBytes, { status: 200, headers: { "content-type": "application/pdf" } });
      }
      if (u.pathname === "/huge.pdf") {
        return new Response(Buffer.alloc(16), {
          status: 200,
          headers: { "content-type": "application/pdf", "content-length": String(MAX_PDF_BYTES + 1) },
        });
      }
      return new Response("Not found", { status: 404 });
    });

    const listed = await listSite("https://marlo.example/", { home, request, lookup: publicLookup });
    expect(listed.pages).toEqual([{ url: "https://marlo.example/cv.pdf", title: null }]);

    const taken = await takePages(home, listed.list, ["https://marlo.example/cv.pdf"], { request, lookup: publicLookup });
    expect(taken.failed).toEqual([]);
    expect(taken.added).toHaveLength(1);
    expect(taken.added[0]!.pages).toBe(1);
    expect(taken.added[0]!.text).toContain("Marlo Quill");
    expect(taken.added[0]!.text).toContain("Salt kiln builder");

    // Direct check that a PDF over 10 MB is refused.
    await expect(
      fetchPage("https://marlo.example/huge.pdf", { request, lookup: publicLookup, types: ["pdf"] }),
    ).rejects.toThrow(/too large.*10 MB/i);
  });

  it("distinctSources counts a website page that is nearly the resume as one source", async () => {
    const home = makeHome();
    const resumeText = [
      "Marlo Quill — Studio Ceramicist",
      "Built wood-fired anagama and salt kilns for workshops across northern Vermont from 2016 to 2025.",
      "Formulated stoneware and porcelain glazes, led firing crews of twelve potters, and taught wheel throwing.",
      "Designed brick arches, damper assemblies, and pyrometer logs for thirty-six multi-day firings.",
    ].join("\n");
    const resume = addText(home, { name: "marlo-resume.txt", text: resumeText });

    const pageHtml = `<html><body><h1>Marlo Quill — Studio Ceramicist</h1>
      <p>Built wood-fired anagama and salt kilns for workshops across northern Vermont from 2016 to 2025.</p>
      <p>Formulated stoneware and porcelain glazes, led firing crews of twelve potters, and taught wheel throwing.</p>
      <p>Designed brick arches, damper assemblies, and pyrometer logs for thirty-six multi-day firings.</p>
      <p>Contact: hello at marlo.example</p></body></html>`;
    const request = answers(async () => new Response(pageHtml, { status: 200, headers: { "content-type": "text/html" } }));
    const page = await addPage(home, "https://marlo.example/resume", { request, lookup: publicLookup });

    const db = openTwin(home);
    try {
      expect(distinctSources(db, [resume.link, page.link])).toBe(1);
    } finally {
      db.close();
    }
  });

  it("removes a forgotten page's line from page-list.json, leaving no trace when all listed pages are forgotten", async () => {
    const home = makeHome();
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (u.pathname === "/sitemap.xml") {
        return xmlResponse(sitemapXml(["https://marlo.example/keep-me", "https://marlo.example/forget-me-secret"]));
      }
      if (u.pathname === "/") return htmlPage("Home", "<p>Home</p>");
      if (u.pathname === "/keep-me") return htmlPage("Keep Me", "<p>Stoneware glazes</p>");
      if (u.pathname === "/forget-me-secret") return htmlPage("Forget Me", "<p>Private ceramic note</p>");
      return new Response("Not found", { status: 404 });
    });

    const listed = await listSite("https://marlo.example/", { home, request, lookup: publicLookup });
    const taken = await takePages(
      home,
      listed.list,
      ["https://marlo.example/keep-me", "https://marlo.example/forget-me-secret"],
      { request, lookup: publicLookup },
    );
    expect(taken.added).toHaveLength(2);
    const keepDoc = taken.added.find((d) => d.url.endsWith("/keep-me"))!;
    const forgetDoc = taken.added.find((d) => d.url.endsWith("/forget-me-secret"))!;

    forget(home, forgetDoc.link);
    const afterFirst = readPageList(home);
    expect(afterFirst?.pages).toEqual([{ url: "https://marlo.example/keep-me", title: "Keep Me" }]);
    expect(fs.readFileSync(path.join(home, PAGE_LIST_FILE), "utf8")).not.toContain("forget-me-secret");

    forget(home, keepDoc.link);
    expect(fs.existsSync(path.join(home, PAGE_LIST_FILE))).toBe(false);
  });

  it("refuses listSite and takePages on a mirror without making any request", async () => {
    const home = makeHome("mirror");
    let called = 0;
    const request: PageRequest = async () => {
      called += 1;
      throw new Error("should not be called");
    };
    await expect(listSite("https://marlo.example/", { home, request, lookup: publicLookup })).rejects.toThrow(MirrorError);
    await expect(takePages(home, "any-id", ["https://marlo.example/"], { request, lookup: publicLookup })).rejects.toThrow(MirrorError);
    expect(called).toBe(0);
  });

  it("enforces the total byte budget across pages in listSite and takePages", async () => {
    const home = makeHome();
    const bigText = "Kiln firing notes. ".repeat(200);
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (u.pathname === "/sitemap.xml") {
        return xmlResponse(sitemapXml(["https://marlo.example/p1", "https://marlo.example/p2", "https://marlo.example/p3"]));
      }
      return htmlPage(`Page ${u.pathname}`, `<p>${bigText}</p>`);
    });

    const listed = await listSite("https://marlo.example/", { home, request, lookup: publicLookup, maxTotalBytes: 9000 });
    expect(listed.cut).toBe(true);

    const taken = await takePages(
      home,
      listed.list,
      ["https://marlo.example/p1", "https://marlo.example/p2", "https://marlo.example/p3"],
      { request, lookup: publicLookup, maxTotalBytes: 5000 },
    );
    expect(taken.added.length).toBeGreaterThanOrEqual(1);
    expect(taken.failed.length).toBeGreaterThanOrEqual(1);
  });
});
