// Fetching the owner's own web page safely (late review of rt-19). Made-up pages; the only server asked is one started here.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { forget } from "../forget.ts";
import { hardlyShown, markableDocuments, markPublic, readHardlyShown, strongButHidden } from "../hardly-shown.ts";
import { createTwin, openTwin, twinDbPath } from "../home.ts";
import { addPage, checkPageUrl, fetchPage, isPrivateIp, isWwwPair, MAX_PDF_BYTES, requestPage, SCRIPT_ONLY_PAGE, type PageAddress, type PageRequest } from "../material/page.ts";
import { accept, addText, listSuggestions, MirrorError, suggest } from "../record.ts";
import { answers } from "./material/decks.ts";
import { makePdf } from "./material/make.ts";

const temps: string[] = [];
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-page-"));
  temps.push(dir);
  return dir;
};
function makeHome(mode: "own" | "mirror" = "own"): string {
  const dir = tempDir();
  createTwin(twinDbPath(dir), mode).close();
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const PUBLIC = { address: "93.184.216.34", family: 4 };
const lookup = async () => [PUBLIC];
const html = (body: string) => new Response(`<p>${body}</p>`, { headers: { "content-type": "text/html" } });

describe("which addresses are public", () => {
  it("refuses every way to write a private one", () => {
    const refused = [
      "::", "::1", "0:0:0:0:0:0:0:1", "::127.0.0.1", "::ffff:127.0.0.1", "0:0:0:0:0:ffff:7f00:1", "::ffff:0:127.0.0.1", "64:ff9b::127.0.0.1", "64:ff9b:1::1",
      "fec0::1", "fe80::1%eth0", "fd00::1", "ff02::1", "0100::1", "2002:7f00:1::", "2001:0:1::1", "2001:0db8::1", "3fff::1",
      "127.0.0.1", "0.0.0.0", [100, 64, 0, 1].join("."), "192.88.99.1", "255.255.255.255", "not an address", "",
    ];
    expect(refused.filter((ip) => !isPrivateIp(ip))).toEqual([]);
    expect(["93.184.216.34", "2606:4700::1111", "2a00:1450:4001:80b::200e", "2001:4860:4860::8888"].filter(isPrivateIp)).toEqual([]);
  });

  it("refuses local names, other ports, and any private place among the public ones", async () => {
    for (const url of [`https://mybox.${"ts"}.net/`, "https://localhost../", `https://foo.${"local"}../`, "https://printer/", `https://nas.${"lan"}/`, "https://93.184.216.34:8443/", "https://example.org:22/", "https://[64:ff9b::127.0.0.1]/", "https://[::127.0.0.1]/", "https://[2002:7f00:1::]/", "https://me:pw@example.org/"]) {
      await expect(checkPageUrl(url, lookup), url).rejects.toThrow(/cannot be fetched|not allowed/);
    }
    await expect(checkPageUrl("https://example.org/", async () => [PUBLIC, { address: "::1", family: 6 }])).rejects.toThrow(/private network/);
    expect((await checkPageUrl("https://example.org:443/a#b", lookup)).url.href).toBe("https://example.org/a");
  });
});

describe("one request", () => {
  it("connects to the address that was checked, asked for once", async () => {
    let looked = 0;
    // The second answer would be this computer.
    const turning = async () => [looked++ ? { address: "127.0.0.1", family: 4 } : PUBLIC];
    const given: PageAddress[][] = [];
    const inner = answers(async () => html("Potter"));
    const request: PageRequest = (url, addresses, signal) => (given.push([...addresses]), inner(url, addresses, signal));
    expect((await fetchPage("https://rebind.example/", { request, lookup: turning })).text).toBe("Potter");
    expect(looked).toBe(1);
    expect(given).toEqual([[PUBLIC]]);
  });

  it("has one time limit over looking up, every redirect and the body, and one over what unpacks", async () => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const slow = /took too long/;
    await expect(fetchPage("https://example.org/", { lookup: () => new Promise(() => {}), timeoutMs: 50 })).rejects.toThrow(slow);
    let hops = 0;
    const redirects = answers(async () => (await wait(40), new Response(null, { status: 302, headers: { location: `/hop-${++hops}` } })));
    await expect(fetchPage("https://example.org/", { request: redirects, lookup, timeoutMs: 100 })).rejects.toThrow(slow);
    expect(hops).toBeLessThan(5);
    const stalled = answers(async () => new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(3)) }), { headers: { "content-type": "text/html" } }));
    await expect(fetchPage("https://example.org/", { request: stalled, lookup, timeoutMs: 50 })).rejects.toThrow(slow);
    const bomb = answers(async () => new Response(zlib.gzipSync(Buffer.alloc(5 * 1024 * 1024, 65)), { headers: { "content-type": "text/plain", "content-encoding": "gzip" } }));
    await expect(fetchPage("https://example.org/", { request: bomb, lookup })).rejects.toThrow(/too large/);
    const packed = answers(async () => new Response(zlib.gzipSync("Salt kiln"), { headers: { "content-type": "text/plain", "content-encoding": "gzip" } }));
    expect((await fetchPage("https://example.org/", { request: packed, lookup })).text).toBe("Salt kiln");
    for (const encoding of ["constructor", "tostring", "zstd"]) {
      const odd = answers(async () => new Response("Salt kiln", { headers: { "content-type": "text/plain", "content-encoding": encoding } }));
      await expect(fetchPage("https://example.org/", { request: odd, lookup })).rejects.toThrow(/could not be read as text/);
    }
  });
});

describe("the real request", () => {
  let server: https.Server;
  let ca: string;
  let port: number;
  let folder: string;
  const names: Array<string | undefined> = [];
  beforeAll(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-page-tls-"));
    const [keyFile, certFile] = [path.join(folder, "k.pem"), path.join(folder, "c.pem")];
    execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2", "-subj", "/CN=page.example", "-addext", "subjectAltName=DNS:page.example", "-keyout", keyFile, "-out", certFile], { stdio: "ignore" });
    ca = fs.readFileSync(certFile, "utf8");
    server = https.createServer({ key: fs.readFileSync(keyFile), cert: ca }, (req, res) => {
      names.push(req.headers.host);
      res.writeHead(200, { "content-type": "text/html" });
      if (req.url === "/stall") res.write("<p>Half");
      else res.end("<p>Wood kilns</p>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const here: PageRequest = (url, _addresses, signal) => requestPage(url, [{ address: "127.0.0.1", family: 4 }], signal, { ca, port });

  it("goes to the given address under the page's own name, and checks the certificate for that name", async () => {
    expect((await fetchPage("https://page.example/", { request: here, lookup })).text).toBe("Wood kilns");
    expect(names.at(-1)).toBe("page.example");
    await expect(fetchPage("https://other.example/", { request: here, lookup })).rejects.toThrow(/could not reach/);
  });

  it("says a page that stops halfway took too long", async () => {
    await expect(fetchPage("https://page.example/stall", { request: here, lookup, timeoutMs: 300 })).rejects.toThrow(/took too long/);
  });

  it("uses no proxy from the environment", async () => {
    let asked = 0;
    const proxy = http.createServer().on("connect", (_req, socket) => (asked++, socket.destroy()));
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    const at = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
    const script = `import { requestPage } from ${JSON.stringify(new URL("../material/page.ts", import.meta.url).href)};
      const answer = await requestPage(new URL("https://page.example/"), [{ address: "127.0.0.1", family: 4 }], AbortSignal.timeout(5000), { ca: process.env.PAGE_CA, port: ${port} });
      answer.close(); console.log(answer.status);`;
    const out = await new Promise<string>((resolve) => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, NODE_USE_ENV_PROXY: "1", HTTPS_PROXY: at, https_proxy: at, NO_PROXY: "", no_proxy: "", PAGE_CA: ca } });
      let said = "";
      child.stdout.on("data", (chunk) => (said += chunk));
      child.stderr.on("data", (chunk) => (said += chunk));
      child.on("close", () => resolve(said));
    });
    await new Promise((resolve) => proxy.close(resolve));
    expect(out.trim()).toBe("200");
    expect(asked).toBe(0);
  });
});

describe("a kept page", () => {
  const url = "https://example.org/made-up-craft";
  let body = "";
  const request = answers(async () => html(body));
  const add = (home: string, text: string, now: string) => ((body = text), addPage(home, url, { request, lookup, now }));

  it("is not asked for on a mirror", async () => {
    let asked = 0;
    const counted = answers(async () => (asked++, html("x")));
    const home = makeHome("mirror");
    await expect(addPage(home, url, { request: counted, lookup: async () => (asked++, [PUBLIC]) })).rejects.toThrow(MirrorError);
    expect(asked).toBe(0);
  });

  it("leaves neither address nor hash behind when it is forgotten", async () => {
    const home = makeHome();
    const first = await add(home, "Wood kilns", "2026-01-01T00:00:00.000Z");
    const second = await add(home, "Salt kilns", "2026-02-01T00:00:00.000Z");
    const marks = () => {
      const db = openTwin(home);
      try {
        return (db.prepare("SELECT key FROM twin_meta WHERE key LIKE 'page-url:%'").all() as unknown[]).length;
      } finally {
        db.close();
      }
    };
    expect(marks()).toBe(2);
    forget(home, first.link);
    expect(marks()).toBe(1);
    forget(home, second.link);
    expect(marks()).toBe(0);
    for (const file of fs.readdirSync(home, { recursive: true, encoding: "utf8" })) {
      const full = path.join(home, file);
      if (fs.statSync(full).isFile()) expect(fs.readFileSync(full).includes("made-up-craft"), file).toBe(false);
    }
  });

  it("is one public source, spoken for by its newest version", async () => {
    const home = makeHome();
    const first = await add(home, "Wood kilns", "2026-01-01T00:00:00.000Z");
    let db = openTwin(home);
    markPublic(home, db, first.link, "site");
    db.close();
    const second = await add(home, "Wood kilns. Woodblock carving", "2026-02-01T00:00:00.000Z");
    // Enough of the owner's own sources to be strong.
    const sources = ["Woodblock carving, taught it", "Woodblock carving for a show", "Woodblock carving every winter"].map((text, i) => addText(home, { name: `n${i}.txt`, text }));
    const resume = addText(home, { name: "resume.txt", text: "Glaze mixing" });
    for (const source of [second, ...sources]) suggest(home, { source: `${source.link}#line=1`, change: { do: "fact", kind: "skill", name: "Woodblock carving" }, passage: "Woodblock carving" });
    db = openTwin(home);
    const waiting = listSuggestions(db, "waiting").map((s) => s.id);
    db.close();
    accept(home, waiting);
    db = openTwin(home);
    try {
      const choices = readHardlyShown(home);
      expect(markableDocuments(db, choices).filter((d) => d.name === url)).toEqual([{ link: second.link, name: url, as: "site" }]);
      expect(strongButHidden(db, choices).publicSources.map((s) => s.link)).toEqual([second.link]);
      expect(strongButHidden(db, choices).skills.map((s) => s.name)).not.toContain("Woodblock carving");
      // The skill is strong: with a second public place that leaves it out, only that place is said to miss it.
      const seen = strongButHidden(db, markPublic(home, db, resume.link, "resume")).skills.find((s) => s.name === "Woodblock carving")!;
      expect([seen.shownIn.map((s) => s.link), seen.missingFrom.map((s) => s.link)]).toEqual([[second.link], [resume.link]]);
      markPublic(home, db, resume.link, null);
      // Taking it back holds for the page, not for one version of it.
      expect(hardlyShown(db, markPublic(home, db, second.link, null)).known).toBe(false);
    } finally {
      db.close();
    }
  });

  it("stays public when the version that was marked is forgotten, and leaves no mark behind when all are", async () => {
    const home = makeHome();
    const first = await add(home, "Wood kilns", "2026-01-01T00:00:00.000Z");
    let db = openTwin(home);
    markPublic(home, db, first.link, "site");
    db.close();
    const second = await add(home, "Salt kilns", "2026-02-01T00:00:00.000Z");
    forget(home, first.link);
    db = openTwin(home);
    expect(markableDocuments(db, readHardlyShown(home))).toEqual([{ link: second.link, name: url, as: "site" }]);
    db.close();
    forget(home, second.link);
    expect(readHardlyShown(home).public).toEqual({});
  });

  it("that goes back to earlier words has that version as its newest", async () => {
    const home = makeHome();
    const first = await add(home, "Wood kilns", "2026-01-01T00:00:00.000Z");
    await add(home, "Salt kilns", "2026-02-01T00:00:00.000Z");
    const again = await add(home, "Wood kilns", "2026-03-01T00:00:00.000Z");
    expect([again.id, again.added, again.fetchedAt]).toEqual([first.id, true, "2026-03-01T00:00:00.000Z"]);
    const db = openTwin(home);
    try {
      expect(markableDocuments(db, readHardlyShown(home)).map((d) => d.link)).toEqual([first.link]);
    } finally {
      db.close();
    }
    expect((await add(home, "Wood kilns", "2026-04-01T00:00:00.000Z")).added).toBe(false);
  });

  it("that stalls is a plain answer from the app, not a failure", async () => {
    const home = makeHome();
    const session = new Session();
    const late: PageRequest = async () => { throw new Error("socket hang up"); };
    const app = await startServer({ home, session, pageRequest: late, pageLookup: lookup });
    try {
      const origin = `http://127.0.0.1:${app.port}`;
      const post = (route: string, body: unknown, key?: string) => fetch(`${origin}${route}`, { method: "POST", headers: { origin, "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) });
      const { key } = (await (await post("/api/start", { code: session.pageCode })).json()) as { key: string };
      const answer = await post("/api/documents/page", { url }, key);
      expect(answer.status).toBe(400);
      expect(JSON.stringify(await answer.json())).toContain("could not reach");
    } finally {
      await app.close();
    }
  });
});

describe("optional sameHost and types on fetchPage", () => {
  it("refuses another host on the initial URL or after a third redirect, including www. without first-page redirect", async () => {
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/h0") return new Response(null, { status: 302, headers: { location: "/h1" } });
      if (u.pathname === "/h1") return new Response(null, { status: 302, headers: { location: "/h2" } });
      if (u.pathname === "/h2") return new Response(null, { status: 302, headers: { location: "https://other.example/x" } });
      if (u.pathname === "/to-www") return new Response(null, { status: 302, headers: { location: "https://www.marlo.example/bio" } });
      return html("Wood kilns");
    });

    await expect(fetchPage("https://other.example/", { request, lookup, sameHost: "marlo.example" })).rejects.toThrow(/another host/i);
    await expect(fetchPage("https://marlo.example/h0", { request, lookup, sameHost: "marlo.example" })).rejects.toThrow(/another host/i);
    await expect(fetchPage("https://marlo.example/to-www", { request, lookup, sameHost: "marlo.example" })).rejects.toThrow(/another host/i);
    expect((await fetchPage("https://marlo.example/ok", { request, lookup, sameHost: "marlo.example" })).text).toBe("Wood kilns");
  });

  it("keeps default types unchanged and supports xml and pdf (up to 10 MB) only when asked", async () => {
    const pdf = makePdf([[{ text: "Kiln handbook", x: 72, y: 720 }]]);
    const request = answers(async (rawUrl) => {
      const u = new URL(rawUrl);
      if (u.pathname === "/sitemap.xml") return new Response("<urlset></urlset>", { headers: { "content-type": "application/xml" } });
      if (u.pathname === "/cv.pdf") return new Response(pdf, { headers: { "content-type": "application/pdf" } });
      if (u.pathname === "/huge.pdf") return new Response(Buffer.alloc(8), { headers: { "content-type": "application/pdf", "content-length": String(MAX_PDF_BYTES + 1) } });
      if (u.pathname === "/spa") return new Response("<html><body><div id='app'></div><script src='/app.js'></script></body></html>", { headers: { "content-type": "text/html" } });
      return html("Plain");
    });

    // Default (types omitted): XML and PDF stay refused just as before.
    await expect(fetchPage("https://marlo.example/sitemap.xml", { request, lookup })).rejects.toThrow(/web page or plain text/i);
    await expect(fetchPage("https://marlo.example/cv.pdf", { request, lookup })).rejects.toThrow(/web page or plain text/i);

    // Explicit types: XML and PDF work, PDF over 10 MB is refused, script-only page explains why.
    expect((await fetchPage("https://marlo.example/sitemap.xml", { request, lookup, types: ["xml"] })).text).toBe("<urlset></urlset>");
    const gotPdf = await fetchPage("https://marlo.example/cv.pdf", { request, lookup, types: ["pdf"] });
    expect(gotPdf.text).toBe("Kiln handbook");
    expect(gotPdf.pages).toBe(1);
    await expect(fetchPage("https://marlo.example/huge.pdf", { request, lookup, types: ["pdf"] })).rejects.toThrow(/too large.*10 MB/i);
    await expect(fetchPage("https://marlo.example/spa", { request, lookup })).rejects.toThrow(SCRIPT_ONLY_PAGE);
  });

  it("isWwwPair matches only a bare domain and a single leading www., never www.www.", () => {
    expect(isWwwPair("marlo.example", "www.marlo.example")).toBe(true);
    expect(isWwwPair("www.marlo.example", "marlo.example")).toBe(true);
    expect(isWwwPair("www.marlo.example", "www.www.marlo.example")).toBe(false);
    expect(isWwwPair("www.www.marlo.example", "www.marlo.example")).toBe(false);
    expect(isWwwPair("marlo.example", "www.www.marlo.example")).toBe(false);
  });
});
