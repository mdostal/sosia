// The local server (ap-03): one guard on every route, a key made at each start,
// a code that works once, and the twin opened per request.
// All people, companies and words here are made up.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { connections, themes } from "../connections.ts";
import { makeDemo } from "../demo.ts";
import { openTwin, setMeta, twinDbPath } from "../home.ts";
import { scriptedEngine, type Step } from "../model/fake.ts";
import { saveModel } from "../model/config.ts";
import { listSuggestions, suggest } from "../record.ts";
import { prove } from "../twin.ts";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  json: () => any;
}

/**
 * A raw request, so Host and Origin can be anything. Each call opens its own
 * connection: a kept-alive one can be closed by the server while a slow step
 * holds the process, and the next call then fails with ECONNRESET.
 */
function call(port: number, opts: { method?: string; path?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, agent: false, method: opts.method ?? "GET", path: opts.path ?? "/", headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body, json: () => JSON.parse(body) }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

async function start(home: string, session = new Session(), files?: string): Promise<{ server: AppServer; session: Session; key: string }> {
  server = await startServer({ home, session, ...(files ? { files } : {}) });
  const traded = await call(server.port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${server.port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
  expect(traded.status).toBe(200);
  return { server, session, key: traded.json().key };
}

function demoHome(mode: "own" | "mirror" = "own"): string {
  const home = path.join(dir, `demo-${mode}`);
  makeDemo({ home, mode });
  return home;
}

const API_GETS = [
  "/api/status",
  "/api/find?q=jig",
  "/api/search?q=jig",
  "/api/open?link=sosia%3Afact%2F1",
  "/api/prove?skill=Soldering",
  "/api/facts",
  "/api/evidence",
  "/api/recordings",
  "/api/waiting",
  "/api/career-cards",
  "/api/recordings/1?show=1",
  "/api/themes",
  "/api/connections?of=sosia%3Afact%2F1&until=2024",
];

describe("the server", () => {
  it("listens on 127.0.0.1 only, on a port the system picked", async () => {
    const { server } = await start(demoHome());
    expect(server.port).toBeGreaterThan(0);
    expect(server.url).toBe(`http://127.0.0.1:${server.port}/`);
    expect(server.address).toBe("127.0.0.1");
  });
});

describe("the guard", () => {
  it("refuses a wrong Host on every route, the window's files and /api/start included", async () => {
    const { server, key } = await start(demoHome());
    for (const host of ["evil.example", `evil.example:${server.port}`, `127.0.0.1:${server.port + 1}`, "127.0.0.1", `0.0.0.0:${server.port}`, `[::1]:${server.port}`]) {
      for (const route of ["/", "/assets/app.js", ...API_GETS]) {
        const answer = await call(server.port, { path: route, headers: { host, authorization: `Bearer ${key}` } });
        expect(answer.status, `${host} ${route}`).toBe(403);
        expect(answer.json().error.code).toBe("forbidden");
      }
      const start = await call(server.port, { method: "POST", path: "/api/start", headers: { host, "content-type": "application/json" }, body: JSON.stringify({ code: "x" }) });
      expect(start.status).toBe(403);
    }
  });

  it("accepts localhost with the right port", async () => {
    const { server, key } = await start(demoHome());
    const answer = await call(server.port, { path: "/api/status", headers: { host: `localhost:${server.port}`, authorization: `Bearer ${key}` } });
    expect(answer.status).toBe(200);
  });

  it("refuses a foreign Origin on every route, even with the key", async () => {
    const { server, key } = await start(demoHome());
    for (const origin of ["http://evil.example", `https://127.0.0.1:${server.port}`, `http://localhost:${server.port}`, `http://127.0.0.1:${server.port + 1}`, "null"]) {
      for (const route of ["/", ...API_GETS]) {
        const answer = await call(server.port, { path: route, headers: { origin, authorization: `Bearer ${key}` } });
        expect(answer.status, `${origin} ${route}`).toBe(403);
      }
    }
  });

  it("allows a GET without an Origin, and one with its own Origin", async () => {
    const { server, key } = await start(demoHome());
    expect((await call(server.port, { path: "/api/status", headers: { authorization: `Bearer ${key}` } })).status).toBe(200);
    expect((await call(server.port, { path: "/api/status", headers: { origin: `http://127.0.0.1:${server.port}`, authorization: `Bearer ${key}` } })).status).toBe(200);
  });

  it("refuses a POST without an Origin", async () => {
    const session = new Session();
    server = await startServer({ home: demoHome(), session });
    const answer = await call(server.port, { method: "POST", path: "/api/start", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
    expect(answer.status).toBe(403);
    // The refused call did not spend the code.
    const again = await call(server.port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${server.port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
    expect(again.status).toBe(200);
  });

  it("refuses every API route without the key, or with a wrong one", async () => {
    const { server, key } = await start(demoHome());
    for (const route of [...API_GETS, "/api/nothing-here"]) {
      for (const authorization of [undefined, "Bearer ", `Bearer ${key}x`, `Bearer ${key.slice(1)}`, key, `Basic ${key}`]) {
        const answer = await call(server.port, { path: route, headers: authorization === undefined ? {} : { authorization } });
        expect(answer.status, `${route} ${authorization}`).toBe(401);
        expect(answer.json().error.code).toBe("session_ended");
      }
    }
  });

  it("refuses a key from another start", async () => {
    const first = await start(demoHome());
    await first.server.close();
    server = null;
    const second = await start(path.join(dir, "demo-own"));
    const answer = await call(second.server.port, { path: "/api/status", headers: { authorization: `Bearer ${first.key}` } });
    expect(answer.status).toBe(401);
  });

  it("serves the window's files without a key, and nothing private in them", async () => {
    const files = path.join(dir, "web");
    fs.mkdirSync(path.join(files, "assets"), { recursive: true });
    fs.writeFileSync(path.join(files, "index.html"), "<!doctype html><title>window</title>");
    fs.writeFileSync(path.join(files, "assets", "app.js"), "console.log('window')");
    fs.writeFileSync(path.join(dir, "outside.txt"), "not a window file");
    const { server } = await start(demoHome(), new Session(), files);
    const index = await call(server.port, { path: "/" });
    expect(index.status).toBe(200);
    expect(index.body).toContain("window");
    expect(index.headers["content-type"]).toMatch(/^text\/html/);
    const script = await call(server.port, { path: "/assets/app.js" });
    expect(script.status).toBe(200);
    expect(script.headers["content-type"]).toMatch(/javascript/);
    for (const route of ["/assets/../../outside.txt", "/assets/%2e%2e/%2e%2e/outside.txt", "/assets/..%2F..%2Foutside.txt", "/outside.txt", "/assets/missing.js"]) {
      expect((await call(server.port, { path: route })).status, route).toBe(404);
    }
    // POST to a window file needs the key like everything else.
    expect((await call(server.port, { method: "POST", path: "/", headers: { origin: `http://127.0.0.1:${server.port}` } })).status).toBe(401);
  });

  it("serves a page of its own when the window is not built", async () => {
    const { server } = await start(demoHome(), new Session(), path.join(dir, "no-window-here"));
    const index = await call(server.port, { path: "/" });
    expect(index.status).toBe(200);
    expect(index.headers["content-type"]).toMatch(/^text\/html/);
  });
});

describe("the start code", () => {
  const post = (port: number, code: unknown) =>
    call(port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json" }, body: JSON.stringify({ code }) });

  it("trades once for the key, and is refused the second time", async () => {
    const session = new Session();
    server = await startServer({ home: demoHome(), session });
    const first = await post(server.port, session.pageCode);
    expect(first.status).toBe(200);
    expect(first.json()).toEqual({ key: session.key });
    const second = await post(server.port, session.pageCode);
    expect(second.status).toBe(401);
    expect(second.json().error.code).toBe("session_ended");
    expect(second.body).not.toContain(session.key);
  });

  it("takes the typed code once, however it is typed", async () => {
    const session = new Session();
    server = await startServer({ home: demoHome(), session });
    expect(session.typedCode).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}$/);
    const typed = ` ${session.typedCode.toLowerCase().replace("-", " ")} `;
    const first = await post(server.port, typed);
    expect(first.status).toBe(200);
    expect(first.json().key).toBe(session.key);
    expect((await post(server.port, session.typedCode)).status).toBe(401);
  });

  it("ends every code after ten wrong ones", async () => {
    const session = new Session();
    server = await startServer({ home: demoHome(), session });
    for (let i = 0; i < 10; i += 1) expect((await post(server.port, `WRONG-${i}`)).status).toBe(401);
    expect((await post(server.port, session.pageCode)).status).toBe(401);
    expect((await post(server.port, session.typedCode)).status).toBe(401);
  });

  it("refuses a body that is not a code", async () => {
    const session = new Session();
    server = await startServer({ home: demoHome(), session });
    for (const body of ["", "not json", "{}", JSON.stringify({ code: 7 }), "x".repeat(10_000)]) {
      const answer = await call(server.port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${server.port}`, "content-type": "application/json" }, body });
      expect(answer.status, body.slice(0, 20)).toBeGreaterThanOrEqual(400);
      expect(answer.status).toBeLessThan(500);
    }
    const form = await call(server.port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${server.port}`, "content-type": "text/plain" }, body: JSON.stringify({ code: session.pageCode }) });
    expect(form.status).toBe(415);
    expect((await post(server.port, session.pageCode)).status).toBe(200);
  });
});

describe("the reads", () => {
  const get = (port: number, key: string, route: string) => call(port, { path: route, headers: { authorization: `Bearer ${key}` } });

  it("answers the door and the owner's lists from the twin", async () => {
    const { server, key } = await start(demoHome());
    const status = (await get(server.port, key, "/api/status")).json();
    expect(status.twin.mode).toBe("own");
    expect(status.twin.facts).toBeGreaterThan(0);
    // The window's status also says how many rows Waiting lists besides facts (PANT-4039).
    expect(status.twin.suggestionsWaiting).toBe((await get(server.port, key, "/api/waiting?limit=100")).json().items.length);
    const facts = (await get(server.port, key, "/api/facts?limit=2")).json();
    expect(facts.items).toHaveLength(2);
    expect(typeof facts.next).toBe("string");
    const rest = (await get(server.port, key, `/api/facts?limit=2&after=${facts.next}`)).json();
    expect(rest.items[0].link).not.toBe(facts.items[0].link);
    expect((await get(server.port, key, "/api/facts?waiting=1&kind=skill")).status).toBe(200);
    // Employers browse on their own, and one read can take several kinds (PANT-4042).
    const employers = (await get(server.port, key, "/api/facts?kind=employer")).json();
    expect(employers.items.map((row: { name: string }) => row.name)).toContain("Bramblewick Cycles");
    const several = (await get(server.port, key, "/api/facts?kind=role,employer&limit=200")).json();
    expect(new Set(several.items.map((row: { kind: string }) => row.kind))).toEqual(new Set(["role", "employer"]));
    expect((await get(server.port, key, "/api/facts?kind=role,nonsense")).status).toBe(400);
    expect((await get(server.port, key, "/api/facts?kind=")).status).toBe(400);
    // A cursor of the other order, or a broken one, is said as such and is no fault of Sosia's.
    for (const query of ["order=name&after=5", "after=5~YQ", "after=nonsense"]) {
      const answer = await get(server.port, key, `/api/facts?${query}`);
      expect(answer.status, query).toBe(400);
      expect(answer.body, query).toContain("That is not a place in this list. Open the list again from the top.");
    }
    expect((await get(server.port, key, "/api/evidence?fact=sosia%3Afact%2F1")).status).toBe(200);
    const bare = await get(server.port, key, "/api/evidence?fact=1");
    expect(bare.status).toBe(400);
    expect(JSON.parse(bare.body)).toMatchObject({ error: { code: "bad_request", message: "That request is not one Sosia understands." } });
    expect((await get(server.port, key, "/api/recordings?held=1")).json().items.length).toBeGreaterThan(0);
    expect((await get(server.port, key, "/api/waiting")).json().items.length).toBeGreaterThan(0);
    expect(Array.isArray((await get(server.port, key, "/api/find?q=jig")).json())).toBe(true);
    // No instance set: word search answers and says meaning search was off.
    const searched = (await get(server.port, key, "/api/search?q=jig&kind=evidence&limit=3")).json();
    expect(searched.hits.length).toBeGreaterThan(0);
    expect(searched.hits.every((hit: { kind: string; found: string }) => hit.kind === "evidence" && hit.found === "words")).toBe(true);
    expect(searched.meaning).toEqual({ on: false, reason: expect.stringMatching(/not set/) });
    expect((await get(server.port, key, "/api/prove?skill=Terraform")).json()).toHaveProperty("skill");
    expect((await get(server.port, key, "/api/open?link=sosia%3Afact%2F1")).status).toBe(200);
  });

  it("answers themes and connections as connections.ts reads them", async () => {
    const home = demoHome();
    // What connections.ts reads from the same twin, opened here and closed before the server starts.
    const db = openTwin(home);
    const read = () => {
      const all = connections(db);
      const of = all[0]?.a.link ?? "sosia:fact/1";
      return { allThemes: themes(db), oldThemes: themes(db, { until: "2023" }), all, of, ofOne: connections(db, { of }), until: connections(db, { of, until: "2023-06" }) };
    };
    let expected: ReturnType<typeof read>;
    try {
      expected = read();
    } finally {
      db.close();
    }
    const { allThemes, oldThemes, all, of, ofOne, until } = expected;
    expect(all.length).toBeGreaterThan(0);
    const { server, key } = await start(home);
    // The window's answer names each source too (`sourceName`): all the rest is what connections.ts gives.
    const told = async (ask: string) => JSON.parse((await get(server.port, key, ask)).body, (name, value: unknown) => (name === "sourceName" ? undefined : value));
    expect(allThemes.length).toBeGreaterThan(0);
    expect(await told("/api/themes")).toEqual(allThemes);
    expect(await told("/api/themes?until=2023")).toEqual(oldThemes);
    expect(await told("/api/connections")).toEqual(all);
    const link = encodeURIComponent(of);
    expect(await told(`/api/connections?of=${link}`)).toEqual(ofOne);
    expect(await told(`/api/connections?of=${of.split("/")[1]}`)).toEqual(ofOne);
    expect(await told(`/api/connections?of=${link}&until=2023-06`)).toEqual(until);
  });

  it("opens a held recording's words only with show", async () => {
    const { server, key } = await start(demoHome());
    const held = (await get(server.port, key, "/api/recordings?held=1")).json().items[0];
    const id = held.link.split("/")[1];
    const closed = (await get(server.port, key, `/api/recordings/${id}`)).json();
    const shown = (await get(server.port, key, `/api/recordings/${id}?show=1`)).json();
    expect(JSON.stringify(shown).length).toBeGreaterThan(JSON.stringify(closed).length);
  });

  it("says not_found and bad_request with codes, never the twin's path", async () => {
    const home = demoHome();
    const { server, key } = await start(home);
    const missing = await get(server.port, key, "/api/open?link=sosia%3Afact%2F99999");
    expect(missing.status).toBe(404);
    expect(missing.json().error.code).toBe("not_found");
    expect((await get(server.port, key, "/api/recordings/99999")).json().error.code).toBe("not_found");
    for (const route of ["/api/find", "/api/find?q=", "/api/search", "/api/search?q=&limit=1", "/api/search?q=jig&kind=nonsense", "/api/prove", "/api/open", "/api/facts?after=abc", "/api/facts?limit=x", "/api/facts?kind=nonsense", "/api/recordings/abc",
      "/api/themes?until=soon", "/api/themes?until=2024-13", "/api/connections?of=", "/api/connections?of=Rust", "/api/connections?of=sosia%3Afact%2F", "/api/connections?of=sosia%3Arecording%2F1",
      "/api/connections?until=", "/api/connections?until=2024-02-30x", "/api/connections?of=1&until=yesterday"]) {
      const answer = await get(server.port, key, route);
      expect(answer.status, route).toBe(400);
      expect(answer.json().error.code).toBe("bad_request");
      expect(answer.body).not.toContain(home);
    }
    expect((await get(server.port, key, "/api/nothing-here")).status).toBe(404);
  });

  it("answers the next call after a pause longer than the server keeps an idle connection", async () => {
    const { server, key } = await start(demoHome());
    expect((await get(server.port, key, "/api/status")).status).toBe(200);
    // Hold the whole process, as a slow makeDemo() does, past the server's keep-alive (5 s, plus Node's 1 s grace).
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 7000);
    expect((await get(server.port, key, "/api/status")).status).toBe(200);
  }, 15_000);

  it("answers from a newly imported file at the next request, and tells when it was imported", async () => {
    const home = demoHome("mirror");
    const { server, key } = await start(home);
    const before = await get(server.port, key, "/api/status");
    expect(before.json().twin.importedAt).toBeNull();
    // An import builds a new file beside the old and renames it over it.
    const next = path.join(dir, "next");
    makeDemo({ home: next, mode: "mirror" });
    const db = new DatabaseSync(twinDbPath(next));
    setMeta(db, "imported_at", "2026-11-30T09:00:00Z");
    db.exec("DELETE FROM career_nodes WHERE id = (SELECT max(id) FROM career_nodes)");
    db.close();
    fs.renameSync(twinDbPath(next), twinDbPath(home));
    const after = await get(server.port, key, "/api/status");
    expect(after.json().twin.importedAt).toBe("2026-11-30T09:00:00Z");
    expect(after.headers["sosia-imported-at"]).toBe("2026-11-30T09:00:00Z");
    expect(after.json().twin.facts).toBeLessThanOrEqual(before.json().twin.facts);
  });

  it("never writes to the twin", async () => {
    const home = demoHome();
    const file = twinDbPath(home);
    const before = fs.readFileSync(file);
    const { server, key } = await start(home);
    for (const route of API_GETS) await get(server.port, key, route);
    expect(fs.readFileSync(file).equals(before)).toBe(true);
    expect(fs.readdirSync(home).sort()).toEqual(["twin.db"]);
  });
});

describe("the owner's yes and no (ap-23)", () => {
  const get = (port: number, key: string, route: string) => call(port, { path: route, headers: { authorization: `Bearer ${key}` } });
  const decide = (port: number, key: string, what: string, body: unknown) =>
    call(port, { method: "POST", path: `/api/suggestions/${what}`, headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
  const ids = (home: string) => {
    const db = openTwin(home);
    try {
      return Object.fromEntries(listSuggestions(db).map((row) => [row.change.name + (row.change.do === "evidence" && row.change.stance === "denies" ? "-" : ""), row]));
    } finally {
      db.close();
    }
  };
  const proof = (home: string, skill: string) => {
    const db = openTwin(home);
    try {
      return prove(db, skill) as { answer: string };
    } finally {
      db.close();
    }
  };
  function suggested(): string {
    const home = demoHome();
    suggest(home, { source: "https://notes.example/a", change: { do: "fact", kind: "skill", name: "Brazing" }, passage: "I braze bike frames." });
    suggest(home, { source: "https://notes.example/b", change: { do: "fact", kind: "skill", name: "Julia" }, passage: "Julia came back for the jig maths." });
    suggest(home, { source: "https://code.example/site", change: { do: "evidence", kind: "skill", name: "Terraform", stance: "affirms" }, passage: "infra/main.tf" });
    suggest(home, { source: "https://notes.example/c", change: { do: "evidence", kind: "skill", name: "Terraform", stance: "denies" }, passage: "Never touched Terraform." });
    return home;
  }

  it("says yes, and the skill is proven at the next read; takes it back; says no", async () => {
    const home = suggested();
    const { server, key } = await start(home);
    const { Brazing, Julia } = ids(home);
    const yes = await decide(server.port, key, "accept", { id: Brazing!.id });
    expect(yes.status).toBe(200);
    expect(yes.json()).toMatchObject({ id: Brazing!.id, state: "yes", fact: expect.stringMatching(/^sosia:fact\/\d+$/), refused: [] });
    expect((await get(server.port, key, `/api/prove?skill=Brazing`)).json()).toMatchObject({ answer: "proven" });
    expect((await decide(server.port, key, "accept", { id: Brazing!.id })).json()).toMatchObject({ error: { code: "decided" } });
    expect((await decide(server.port, key, "take-back", { id: Brazing!.id })).json()).toEqual({ id: Brazing!.id, state: "waiting" });
    expect(proof(home, "Brazing").answer).not.toBe("proven");
    expect((await decide(server.port, key, "refuse", { id: Julia!.id })).json()).toEqual({ id: Julia!.id, state: "no" });
    expect(ids(home).Julia!.state).toBe("no");
  });

  it.each(["role", "project", "education", "certification"] as const)("Change it preserves legacy dates for %s but rejects newly written invalid dates", async (kind) => {
    const home = demoHome();
    const db = new DatabaseSync(twinDbPath(home));
    const change = {do: "fact", kind, name: `Legacy ${kind}`, from: "Mar 2019", to: "Present"};
    const id = Number(db.prepare("INSERT INTO suggestions (from_source,what,passage,fingerprint,made_at) VALUES (?,?,?,?,?)").run("legacy:document", JSON.stringify(change), "original words", `legacy-${kind}`, "2020-01-01").lastInsertRowid);
    db.close();
    const {server, key} = await start(home);
    for (const from of ["last spring", "2019-02-30", "Mar 2020"]) {
      expect((await decide(server.port, key, "accept", {id, change: {...change, from}})).status).toBe(400);
    }
    expect((await decide(server.port, key, "accept", {id, change: {...change, summary: "Owner clarified the work"}})).status).toBe(200);
    const checked = openTwin(home);
    try {
      expect(checked.prepare("SELECT valid_from,valid_to FROM career_nodes WHERE name = ?").get(change.name)).toEqual({valid_from: "2019-03", valid_to: null});
      expect(listSuggestions(checked).find(row => row.id === id)?.state).toBe("yes");
    } finally { checked.close(); }
  });

  it("takes the owner's own wording", async () => {
    const home = suggested();
    const { server, key } = await start(home);
    const { Julia } = ids(home);
    const answer = await decide(server.port, key, "accept", { id: Julia!.id, change: { do: "level", kind: "skill", name: "Julia", level: "intermediate" } });
    expect(answer.status).toBe(200);
    expect(proof(home, "Julia")).toMatchObject({ answer: "proven", level: "intermediate" });
  });

  it("settles a dispute: one side yes, the other no, and the set-aside evidence still opens", async () => {
    const home = suggested();
    const { server, key } = await start(home);
    const before = (await get(server.port, key, "/api/waiting")).json().items.find((row: { label: string }) => row.label === "Terraform");
    const onFile = before.against.find((side: { link: string }) => side.link.startsWith("sosia:evidence/"));
    expect(onFile).toBeTruthy();
    const other = ids(home)["Terraform-"]!;
    const answer = await decide(server.port, key, "accept", { id: ids(home).Terraform!.id, refuse: [other.id] });
    expect(answer.json()).toMatchObject({ state: "yes", refused: [other.id] });
    expect(proof(home, "Terraform").answer).toBe("proven");
    expect(ids(home)["Terraform-"]!.state).toBe("no");
    expect((await get(server.port, key, `/api/open?link=${encodeURIComponent(onFile.link)}`)).status).toBe(200);
  });

  it("decides one suggestion per request: a list, an unknown field or a bad id is refused", async () => {
    const home = suggested();
    const { server, key } = await start(home);
    const all = Object.values(ids(home)).map((row) => row.id);
    for (const body of [{ id: all }, { ids: all }, { id: all[0], also: 1 }, { id: "1" }, { id: -1 }, "yes", null, { id: all[0], refuse: Array.from({ length: 21 }, (_, i) => i + 1) }]) {
      const answer = await decide(server.port, key, "accept", body);
      expect(answer.status, JSON.stringify(body)).toBe(400);
      expect(answer.json().error.code).toBe("bad_request");
    }
    expect((await decide(server.port, key, "accept-all", {})).status).toBe(404);
    expect((await decide(server.port, key, "accept", { id: 9999 })).json()).toMatchObject({ error: { code: "not_found" } });
    expect(Object.values(ids(home)).every((row) => row.state === "waiting")).toBe(true);
    // Only a POST decides.
    expect((await get(server.port, key, `/api/suggestions/accept?id=${all[0]}`)).status).toBe(404);
  });

  it("refuses every decision on a mirror: GigRadar owns it", async () => {
    const home = demoHome("mirror");
    const before = fs.readFileSync(twinDbPath(home));
    const { server, key } = await start(home);
    for (const what of ["accept", "refuse", "take-back"]) {
      const answer = await decide(server.port, key, what, { id: 1 });
      expect(answer.status).toBe(409);
      expect(answer.json().error).toMatchObject({ code: "mirror", message: expect.stringMatching(/GigRadar/) });
    }
    expect(fs.readFileSync(twinDbPath(home)).equals(before)).toBe(true);
  });

  it("says busy, not an error, while another program holds the twin", async () => {
    const home = suggested();
    const { server, key } = await start(home);
    const id = ids(home).Brazing!.id;
    const holder = new DatabaseSync(twinDbPath(home));
    holder.exec("BEGIN EXCLUSIVE");
    try {
      const answer = await decide(server.port, key, "refuse", { id });
      expect(answer.status).toBe(409);
      expect(answer.json().error.code).toBe("busy");
    } finally {
      holder.exec("ROLLBACK");
      holder.close();
    }
  }, 30_000);
});

describe("no twin", () => {
  it("answers with that state and keeps running", async () => {
    for (const home of [path.join(dir, "empty"), path.join(dir, "never-made")]) {
      if (home.endsWith("empty")) fs.mkdirSync(home);
      const { server, key } = await start(home);
      const status = await call(server.port, { path: "/api/status", headers: { authorization: `Bearer ${key}` } });
      expect(status.status).toBe(200);
      expect(status.json()).toEqual({ twin: null, busy: null, opening: "new" });
      const find = await call(server.port, { path: "/api/find?q=jig", headers: { authorization: `Bearer ${key}` } });
      expect(find.status).toBe(409);
      expect(find.json().error.code).toBe("no_twin");
      expect(find.body).not.toContain(home);
      expect((await call(server.port, { path: "/api/status", headers: { authorization: `Bearer ${key}` } })).status).toBe(200);
      expect(fs.existsSync(twinDbPath(home))).toBe(false);
      await server.close();
    }
    server = null;
  });

  it("says newer_format for a twin from a newer Sosia, and no_twin for a file that is not a twin", async () => {
    const home = demoHome();
    const db = new DatabaseSync(twinDbPath(home));
    db.exec("PRAGMA user_version = 99");
    db.close();
    const { server, key } = await start(home);
    const newer = await call(server.port, { path: "/api/status", headers: { authorization: `Bearer ${key}` } });
    expect(newer.status).toBe(409);
    expect(newer.json().error.code).toBe("newer_format");
    await server.close();
    const strangerHome = path.join(dir, "stranger");
    fs.mkdirSync(strangerHome);
    const stranger = new DatabaseSync(twinDbPath(strangerHome));
    stranger.exec("CREATE TABLE jobs (id INTEGER)");
    stranger.close();
    const other = await start(strangerHome);
    const answer = await call(other.server.port, { path: "/api/status", headers: { authorization: `Bearer ${other.key}` } });
    expect(answer.status).toBe(409);
    expect(answer.json().error.code).toBe("no_twin");
  });
});

describe("every answer's headers", () => {
  it("carry a strict content policy, no-store and no-referrer, refusals included", async () => {
    const { server, key } = await start(demoHome());
    const answers = [
      await call(server.port, { path: "/" }),
      await call(server.port, { path: "/assets/none.js" }),
      await call(server.port, { path: "/api/status", headers: { authorization: `Bearer ${key}` } }),
      await call(server.port, { path: "/api/status" }),
      await call(server.port, { path: "/api/status", headers: { host: "evil.example" } }),
      await call(server.port, { path: "/api/status", headers: { origin: "http://evil.example" } }),
      await call(server.port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${server.port}`, "content-type": "application/json" }, body: "{}" }),
      await call(server.port, { path: "/api/open?link=sosia%3Afact%2F99999", headers: { authorization: `Bearer ${key}` } }),
    ];
    for (const answer of answers) {
      const csp = String(answer.headers["content-security-policy"]);
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain("unsafe-inline");
      expect(csp).not.toContain("unsafe-eval");
      expect(csp).not.toContain("*");
      expect(answer.headers["cache-control"]).toBe("no-store");
      expect(answer.headers["referrer-policy"]).toBe("no-referrer");
      expect(answer.headers["x-content-type-options"]).toBe("nosniff");
      expect(answer.headers["access-control-allow-origin"]).toBeUndefined();
    }
  });
});

describe("the chat route (ap-05)", () => {
  const begin = async (home: string, engines: Step[][]) => {
    const session = new Session();
    const made: ReturnType<typeof scriptedEngine>[] = [];
    server = await startServer({ home, session, chatEngine: () => {
      const engine = scriptedEngine(engines[made.length] ?? ["Nothing more."]);
      made.push(engine);
      return engine;
    } });
    const traded = await call(server.port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${server.port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
    const key = traded.json().key as string;
    const port = server.port;
    const chat = (body: unknown) => call(port, { method: "POST", path: "/api/chat", headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    return { made, chat, key, port };
  };
  const lines = (body: string) => body.trim().split("\n").map((line) => JSON.parse(line));

  it("answers with one event per line, keeps the chat and its links, and checks the claims", async () => {
    const home = demoHome();
    saveModel(home, { provider: "ollama", model: "made-up-llm" });
    const { made, chat } = await begin(home, [[{ call: "find", input: { query: "jig" } }, "It is a jig (sosia:fact/1)."], ["Still about it (sosia:fact/1)."]]);
    const first = await chat({ text: "What is the jig planner?" });
    expect(first.status).toBe(200);
    expect(first.headers["content-type"]).toMatch(/^application\/x-ndjson/);
    expect(first.headers["content-security-policy"]).toBeTruthy();
    const id = first.headers["sosia-chat-id"] as string;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const events = lines(first.body);
    expect(events.map((event) => event.kind)).toEqual(["looked", "text", "claims", "done"]);
    const sentLinks = events[0].passages.map((passage: { link: string }) => passage.link);
    expect(events[2].claims[0].good).toBe(sentLinks.includes("sosia:fact/1"));

    // The same chat goes on: the model sees the earlier turns, and the links sent before still count.
    const second = await chat({ id, text: "And more?" });
    expect(second.headers["sosia-chat-id"]).toBe(id);
    expect(made[1]!.seen[0]!.input.said.map((turn) => turn.by)).toEqual(["owner", "model", "owner"]);
    expect(lines(second.body).at(-2).claims[0].good).toBe(sentLinks.includes("sosia:fact/1"));
    // A new chat starts empty.
    await chat({ text: "Fresh start" });
    expect(made[2]!.seen[0]!.input.said).toEqual([{ by: "owner", text: "Fresh start" }]);
  });

  it("says no_model when none is chosen, and refuses what is not a question", async () => {
    const home = demoHome();
    const { chat, port, key } = await begin(home, []);
    expect(lines((await chat({ text: "Hi" })).body)).toEqual([{ kind: "claims", claims: [] }, { kind: "error", code: "no_model", message: expect.any(String) }]);
    expect((await chat({ text: "" })).status).toBe(400);
    expect((await chat({ id: "00000000-0000-4000-8000-000000000000", text: "Hi" })).status).toBe(404);
    expect((await call(port, { method: "POST", path: "/api/chat", headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    expect((await call(port, { method: "POST", path: "/api/chat", headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, "content-type": "text/plain" }, body: "Hi" })).status).toBe(415);
  });

  it("stops when the window lets go; what came is kept for the chat", async () => {
    const home = demoHome();
    saveModel(home, { provider: "ollama", model: "made-up-llm" });
    const { made, chat, key, port } = await begin(home, [["The first part came. ", "hang"], ["Next."]]);
    const id = await new Promise<string>((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, method: "POST", path: "/api/chat", headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, "content-type": "application/json" } }, (res) => {
        res.setEncoding("utf8");
        res.once("data", (chunk: string) => {
          expect(JSON.parse(chunk.split("\n")[0]!)).toEqual({ kind: "text", text: "The first part came. " });
          resolve(res.headers["sosia-chat-id"] as string);
          req.destroy();
        });
      });
      req.on("error", () => {});
      req.end(JSON.stringify({ text: "Tell me all" }));
      setTimeout(() => reject(new Error("no first line")), 5000);
    });
    // The stopped chat is free again, and holds what came.
    let next = await chat({ id, text: "Go on" });
    for (let i = 0; next.status === 409 && i < 50; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      next = await chat({ id, text: "Go on" });
    }
    expect(next.status).toBe(200);
    expect(made[1]!.seen[0]!.input.said).toEqual([
      { by: "owner", text: "Tell me all" },
      { by: "model", text: "The first part came. " },
      { by: "owner", text: "Go on" },
    ]);
  });
});

describe("kept chats (ap-18)", () => {
  // One server per test; a restart is a new server on the same home.
  const boot = async (home: string, engines: Step[][]) => {
    await server?.close();
    const session = new Session();
    const made: ReturnType<typeof scriptedEngine>[] = [];
    server = await startServer({ home, session, chatEngine: () => {
      const engine = scriptedEngine(engines[made.length] ?? ["Nothing more."]);
      made.push(engine);
      return engine;
    } });
    const port = server.port;
    const traded = await call(port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
    const key = traded.json().key as string;
    const headers = { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}` };
    const chat = (body: unknown) => call(port, { method: "POST", path: "/api/chat", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
    const get = (where: string) => call(port, { path: where, headers });
    const drop = (where: string) => call(port, { method: "DELETE", path: where, headers });
    return { made, chat, get, drop };
  };
  const pieces = (home: string) => {
    const db = new DatabaseSync(path.join(home, "writing.db"), { readOnly: true });
    try {
      return db.prepare("SELECT external_id, text, state, reason FROM pieces ORDER BY id").all() as Array<{ external_id: string; text: string; state: string; reason: string | null }>;
    } finally {
      db.close();
    }
  };
  const bytesOf = (home: string, name: string) => ["", "-journal", "-wal"].map((end) => path.join(home, `${name}${end}`)).filter((file) => fs.existsSync(file)).map((file) => fs.readFileSync(file).toString("latin1")).join("");

  it("keeps a finished chat through a restart, and its links still open", async () => {
    const home = demoHome();
    saveModel(home, { provider: "ollama", model: "made-up-llm" });
    let app = await boot(home, [[{ call: "open", input: { link: "sosia:fact/1" } }, "It is a jig (sosia:fact/1)."]]);
    const first = await app.chat({ text: "What is the jig planner for?" });
    const id = first.headers["sosia-chat-id"] as string;
    expect(fs.statSync(path.join(home, "chats.db")).mode & 0o777).toBe(0o600);

    app = await boot(home, []);
    const list = (await app.get("/api/chats")).json();
    expect(list).toEqual({ items: [expect.objectContaining({ id, title: "What is the jig planner for?" })], next: null });
    const kept = await app.get(`/api/chats/${id}`);
    expect(kept.status).toBe(200);
    expect(kept.json()).toMatchObject({
      id,
      turns: [
        { by: "owner", text: "What is the jig planner for?" },
        { by: "model", text: "It is a jig (sosia:fact/1).", sent: ["sosia:fact/1", "sosia:fact/2", "sosia:fact/3"], claims: [{ links: ["sosia:fact/1"], good: true }] },
      ],
    });
    // Links, not copies: the record's own words are not in chats.db.
    const fact = (await app.get(`/api/open?link=${encodeURIComponent("sosia:fact/1")}`));
    expect(fact.status).toBe(200);
    const name = fact.json().fact.node.name as string;
    expect(bytesOf(home, "chats.db")).not.toContain(name);
    expect((await app.get("/api/chats/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("keeps which model answered and where it was sent, whatever the setting says later (PANT-4063)", async () => {
    const home = demoHome();
    saveModel(home, { provider: "ollama", model: "made-up-llm" });
    let app = await boot(home, [[{ answeredBy: "made-up-llm:7b" }, "It is a jig."]]);
    const first = await app.chat({ text: "What is the jig planner for?" });
    const id = first.headers["sosia-chat-id"] as string;
    saveModel(home, { provider: "anthropic", model: "made-up-online", key: "sk-made-up-key-0000" });
    app = await boot(home, []);
    const kept = (await app.get(`/api/chats/${id}`)).json();
    expect(kept.turns[1]).toMatchObject({ answeredBy: "made-up-llm:7b", sentTo: { to: "this computer", online: false, model: "made-up-llm" } });
    expect(JSON.stringify(kept)).not.toContain("sk-made-up");
  });

  it("sends no word of an older chat with a new chat's first request", async () => {
    const home = demoHome();
    saveModel(home, { provider: "ollama", model: "made-up-llm" });
    let app = await boot(home, [["Noted about the marmalade kettle."]]);
    await app.chat({ text: "Remember the marmalade kettle story" });
    app = await boot(home, [["Fresh."]]);
    await app.chat({ text: "What do I build?" });
    const seen = JSON.stringify(app.made[0]!.seen[0]!.input.said) + app.made[0]!.seen[0]!.input.system;
    expect(seen).not.toMatch(/marmalade|kettle/i);
    expect(app.made[0]!.seen[0]!.input.said).toEqual([{ by: "owner", text: "What do I build?" }]);
  });

  it("puts only the owner's typed words in writing.db; a paste waits as ask, however short", async () => {
    const home = demoHome();
    saveModel(home, { provider: "ollama", model: "made-up-llm" });
    const app = await boot(home, [["The model says something long enough to count as words."], ["Another answer from the model."]]);
    const first = await app.chat({ text: "I want to plan the next frame build this spring" });
    const id = first.headers["sosia-chat-id"] as string;
    await app.chat({ id, text: "ok here", pasted: true });
    const kept = pieces(home);
    expect(kept.map((piece) => piece.external_id)).toEqual([`${id}/0`, `${id}/2`]);
    expect(kept[0]).toMatchObject({ text: "I want to plan the next frame build this spring", state: "own" });
    expect(kept[1]).toMatchObject({ state: "ask", reason: "pasted" });
    expect(JSON.stringify(kept)).not.toMatch(/model says|Another answer/);
  });

  it("reads an old chat's passages again when it goes on; one held by now stays out", async () => {
    const home = demoHome();
    saveModel(home, { provider: "ollama", model: "made-up-llm" });
    let app = await boot(home, [[
      { call: "open", input: { link: "sosia:recording/1#turn=1" } },
      { call: "open", input: { link: "sosia:fact/1" } },
      "They said so on the call (sosia:recording/1#turn=1). It is a jig (sosia:fact/1).",
    ]]);
    const id = (await app.chat({ text: "What did I say about the jig?" })).headers["sosia-chat-id"] as string;
    // The owner holds the recording after the chat.
    const twin = new DatabaseSync(twinDbPath(home));
    twin.prepare("INSERT INTO held_recordings (recording_id, reason) VALUES (1, 'may be private')").run();
    twin.close();

    app = await boot(home, [["Again (sosia:recording/1#turn=1). Still a jig (sosia:fact/1)."]]);
    const next = await app.chat({ id, text: "Say it again" });
    expect(next.status).toBe(200);
    const said = app.made[0]!.seen[0]!.input.said;
    expect(said.map((turn) => turn.by)).toEqual(["owner", "model", "owner"]);
    expect(JSON.stringify(said)).not.toContain("sosia:recording/1");
    expect(said[1]!.text).toContain("sosia:fact/1");
    const claims = next.body.trim().split("\n").map((line) => JSON.parse(line)).find((event) => event.kind === "claims").claims;
    expect(claims.map((claim: { good: boolean }) => claim.good)).toEqual([false, true]);
    // The kept chat is not rewritten.
    expect((await app.get(`/api/chats/${id}`)).json().turns[1].text).toContain("sosia:recording/1#turn=1");
  });

  it("deletes a chat from chats.db and writing.db, word for word", async () => {
    const home = demoHome();
    saveModel(home, { provider: "ollama", model: "made-up-llm" });
    const app = await boot(home, [["Answer about zephyrquill."], ["Fine."]]);
    const id = (await app.chat({ text: "Tell me about the zephyrquill jig please" })).headers["sosia-chat-id"] as string;
    await app.chat({ text: "Another chat about the kiln door hinge" });
    expect(bytesOf(home, "chats.db")).toContain("zephyrquill");
    expect(bytesOf(home, "writing.db")).toContain("zephyrquill");
    expect((await app.drop(`/api/chats/${id}`)).status).toBe(204);
    expect(bytesOf(home, "chats.db")).not.toContain("zephyrquill");
    expect(bytesOf(home, "writing.db")).not.toContain("zephyrquill");
    expect((await app.get(`/api/chats/${id}`)).status).toBe(404);
    expect((await app.drop(`/api/chats/${id}`)).status).toBe(404);
    expect((await app.get("/api/chats")).json().items).toHaveLength(1);
    expect((await app.chat({ id, text: "Go on" })).status).toBe(404);
  });

  it("keeps nothing when no model is chosen", async () => {
    const home = demoHome();
    const app = await boot(home, []);
    await app.chat({ text: "Is anything kept when no model answers?" });
    expect((await app.get("/api/chats")).json()).toEqual({ items: [], next: null });
    expect(fs.existsSync(path.join(home, "writing.db")) ? pieces(home) : []).toEqual([]);
  });
});

describe("the owner's yes and no to a fact that waits (PANT-4410)", () => {
  const get = (port: number, key: string, route: string) => call(port, { path: route, headers: { authorization: `Bearer ${key}` } });
  const decide = (port: number, key: string, what: string, body: unknown) =>
    call(port, { method: "POST", path: `/api/facts/${what}`, headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
  const waiting = async (port: number, key: string): Promise<Array<{ link: string; name: string }>> => (await get(port, key, "/api/facts?waiting=1&limit=200")).json().items;
  const idOf = (link: string) => Number(link.slice("sosia:fact/".length));

  it("says yes: the fact is confirmed, stops waiting, and carries the owner's word with the date", async () => {
    const home = demoHome();
    const { server, key } = await start(home);
    const before = await waiting(server.port, key);
    expect(before.length).toBeGreaterThan(0);
    const fact = before[0]!;
    const yes = await decide(server.port, key, "yes", { id: idOf(fact.link) });
    expect(yes.status).toBe(200);
    expect(yes.json()).toEqual({ id: idOf(fact.link), state: "yes", fact: fact.link });
    expect((await waiting(server.port, key)).map((row) => row.link)).not.toContain(fact.link);
    const db = openTwin(home);
    try {
      expect(db.prepare("SELECT confirmation_state AS state FROM career_nodes WHERE id = ?").get(idOf(fact.link))).toEqual({ state: "owner_confirmed" });
      expect(db.prepare("SELECT 1 FROM owner_yes WHERE node_id = ?").get(idOf(fact.link))).toBeTruthy();
      const owner = db.prepare("SELECT passage FROM career_evidence WHERE target = ? AND source_kind = 'owner'").all(`node:${idOf(fact.link)}`) as Array<{ passage: string }>;
      expect(owner.some((row) => row.passage.startsWith("The owner said it on ") && row.passage.includes(fact.name))).toBe(true);
    } finally {
      db.close();
    }
    // A second decision on the same fact is refused and changes nothing.
    for (const what of ["yes", "no"]) expect((await decide(server.port, key, what, { id: idOf(fact.link) })).json()).toMatchObject({ error: { code: "decided" } });
  });

  it("says no: the fact is withdrawn, leaves the waiting list and the index, and a yes cannot bring it back", async () => {
    const home = demoHome();
    const { server, key } = await start(home);
    const fact = (await waiting(server.port, key))[0]!;
    const no = await decide(server.port, key, "no", { id: idOf(fact.link) });
    expect(no.status).toBe(200);
    expect(no.json()).toEqual({ id: idOf(fact.link), state: "no" });
    expect((await waiting(server.port, key)).map((row) => row.link)).not.toContain(fact.link);
    const db = openTwin(home);
    try {
      expect((db.prepare("SELECT invalidated_at AS at FROM career_nodes WHERE id = ?").get(idOf(fact.link)) as { at: string | null }).at).not.toBeNull();
      expect(db.prepare("SELECT 1 FROM find_index WHERE link = ?").get(fact.link)).toBeUndefined();
    } finally {
      db.close();
    }
    expect((await decide(server.port, key, "yes", { id: idOf(fact.link) })).json()).toMatchObject({ error: { code: "decided" } });
  });

  it("decides one fact per request: a list, an unknown field or a bad id is refused; only a POST decides", async () => {
    const home = demoHome();
    const { server, key } = await start(home);
    const ids = (await waiting(server.port, key)).map((row) => idOf(row.link));
    for (const body of [{ id: ids }, { ids }, { id: ids[0], also: 1 }, { id: "1" }, { id: -1 }, "yes", null]) {
      const answer = await decide(server.port, key, "yes", body);
      expect(answer.status, JSON.stringify(body)).toBe(400);
      expect(answer.json().error.code).toBe("bad_request");
    }
    expect((await decide(server.port, key, "yes", { id: 99_999 })).json()).toMatchObject({ error: { code: "not_found" } });
    expect((await decide(server.port, key, "all", { id: ids[0] })).status).toBe(404);
    expect((await get(server.port, key, `/api/facts/yes?id=${ids[0]}`)).status).toBe(404);
    expect((await waiting(server.port, key)).map((row) => idOf(row.link))).toEqual(ids);
  });

  it("refuses both on a mirror: GigRadar owns it", async () => {
    const home = demoHome("mirror");
    const before = fs.readFileSync(twinDbPath(home));
    const { server, key } = await start(home);
    const fact = (await waiting(server.port, key))[0];
    for (const what of ["yes", "no"]) {
      const answer = await decide(server.port, key, what, { id: fact ? idOf(fact.link) : 1 });
      expect(answer.status).toBe(409);
      expect(answer.json().error).toMatchObject({ code: "mirror", message: expect.stringMatching(/GigRadar/) });
    }
    expect(fs.readFileSync(twinDbPath(home)).equals(before)).toBe(true);
  });
});
