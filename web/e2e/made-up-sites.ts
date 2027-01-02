// Made-up websites for website-pages.spec.ts (rt-70), answered in the test server. Never the internet.
import type { PageLookup, PageRequest } from "../../src/material/page.ts";

async function* once(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  yield bytes;
}

const answers = (make: (url: string) => Promise<Response>): PageRequest => async (url) => {
  const response = await make(url.href);
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: once(new Uint8Array(await response.arrayBuffer())),
    close: () => {},
  };
};

const PAGES: Array<[string, string]> = [
  ["", "Work"], ["orderbase", "How the print shop moved to Orderbase"], ["print-orders", "Print orders for Tansy &amp; Rook"],
  ["tiles", "Larkspur Maps: a service for map tiles"], ["press", "Press tools"], ["talks", "Talks"], ["paper-maps", "Why paper maps still matter"],
  ["proofing", "Notes on proofing colours"], ["about", "About"], ["teaching", "Teaching"], ["contact", "Contact"], ["privacy", "Privacy"],
];

const html = (title: string, body: string) =>
  new Response(`<html><head><title>${title}</title></head><body>${body}</body></html>`, { status: 200, headers: { "content-type": "text/html" } });
const sitemap = (host: string, paths: string[]) =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>https://${host}/${p}</loc></url>`).join("")}</urlset>`,
    { status: 200, headers: { "content-type": "application/xml" } },
  );
const scriptsOnly = () => html("App", `<div id="app"></div><script src="app.js"></script>`);
const leadsTo = (location: string) => new Response("", { status: 302, headers: { location } });

/** Titles that try the page: markup, and one of 300 characters. */
export const LONG_TITLE = `A very long title about proofing colours ${"and then about proofing them again ".repeat(8)}`.slice(0, 300);

export function madeUpSites(): { pageRequest: PageRequest; pageLookup: PageLookup } {
  const times = new Map<string, number>();
  const request = answers(async (raw) => {
    const { hostname: host, pathname, href } = new URL(raw);
    const path = pathname.slice(1);
    const at = (times.get(href) ?? 0) + 1;
    times.set(href, at);
    // Fails late: time to close the part and open it again.
    if (host === "late.example") {
      await new Promise((done) => setTimeout(done, 2000));
      throw new Error("no answer");
    }
    // Never answers: the looking goes on until it is stopped.
    if (host === "slow.example") return new Promise<Response>(() => {});
    if (host === "away.example") return leadsTo("https://robins-shop.example/");
    if (host === "scripts.example") return pathname === "/" ? scriptsOnly() : new Response("", { status: 404 });
    if (host === "one.example") return pathname === "/" ? html("Robin Marlo, maps and print", "<p>Maps and print.</p>") : new Response("", { status: 404 });
    if (pathname === "/robots.txt") return new Response("", { status: 404 });
    if (host === "many.example") {
      if (pathname === "/sitemap.xml") return sitemap(host, Array.from({ length: 299 }, (_, i) => `week-${i + 1}`));
      if (path === "week-1") return html("&lt;img src=x onerror=window.__pwned=1&gt; &lt;b&gt;bold&lt;/b&gt;", "<p>One.</p>");
      if (path === "week-2") return html(LONG_TITLE, "<p>Two.</p>");
      return html(path ? `Workshop diary, ${path.replace("-", " ")}` : "Home", `<p>Diary ${path}.</p>`);
    }
    if (pathname === "/sitemap.xml") return sitemap(host, PAGES.map(([p]) => p));
    // dies.example: a page that never comes while pages are taken, for a server that is stopped then.
    if (host === "dies.example" && path === "proofing" && at >= 2) return new Promise<Response>(() => {});
    // gone.example: "teaching" fails when taken, and its Try again never answers.
    if (host === "gone.example" && path === "teaching") {
      if (at === 2) return new Response("", { status: 500 });
      if (at >= 3) return new Promise<Response>(() => {});
    }
    // fail.example answers the listing, then fails when a page is taken: once for "teaching".
    if (host === "fail.example") {
      if (path === "teaching" && at === 2) return new Response("", { status: 500 });
      if (path === "talks" && at >= 2) return leadsTo("https://slides.example/talks");
      if (path === "press" && at >= 2) return scriptsOnly();
    }
    const found = PAGES.find(([p]) => p === path);
    return found ? html(found[1], `<p>${found[1].replace("&amp;", "and")}, written for the shop on ${host}.</p>`) : new Response("", { status: 404 });
  });
  return { pageRequest: request, pageLookup: async () => [{ address: "93.184.216.34", family: 4 }] };
}
