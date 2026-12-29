// The public copy from the app (ap-30). The window shows what would go and
// writes public.db only with the yes to that plan, into the twin's folder.
// All people, companies and words here are made up.
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startServer, type AppServer } from "../app/server.ts";
import { Session } from "../app/launch.ts";
import { makeDemo } from "../demo.ts";
import { publicPath } from "../public-copy.ts";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-public-app-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

function call(port: number, opts: { method?: string; path?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; json: () => any }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path ?? "/", headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, json: () => JSON.parse(body) }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

async function begin(home: string) {
  const session = new Session();
  server = await startServer({ home, session });
  const port = server.port;
  const traded = await call(port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
  const key = traded.json().key as string;
  return (method: string, where: string, body?: unknown) =>
    call(port, { method, path: where, headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

const printOf = (file: string) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

describe("the public copy routes", () => {
  it("show the plan, take what the copy says about the owner, and write only with the yes", async () => {
    const home = path.join(dir, "demo");
    makeDemo({ home, mode: "own" });
    const twinBefore = printOf(path.join(home, "twin.db"));
    const send = await begin(home);

    const first = await send("GET", "/api/public");
    expect(first.status).toBe(200);
    expect(first.json()).toMatchObject({ changes: null, copies: [], out: expect.any(Object) });

    const about = await send("PUT", "/api/public/about", { offers: "Custom steel frames", reach: "frames@marlo.example" });
    expect(about.status).toBe(200);
    expect(about.json().about).toEqual({ name: "", offers: "Custom steel frames", reach: "frames@marlo.example" });
    expect(about.json().print).not.toBe(first.json().print);

    // The yes to the plan before the change no longer writes.
    const stale = await send("POST", "/api/public", { print: first.json().print });
    expect(stale.status).toBe(409);
    expect(stale.json().error.code).toBe("not_seen");
    expect(fs.existsSync(publicPath(home))).toBe(false);

    expect((await send("POST", "/api/public", { print: "nope" })).status).toBe(400);
    expect((await send("POST", "/api/public", { print: about.json().print, to: "/elsewhere/public.db" })).status).toBe(400);

    const made = await send("POST", "/api/public", { print: about.json().print });
    expect(made.status).toBe(200);
    expect(made.json().written).toBe(true);
    expect(made.json().plan.copies).toEqual([expect.objectContaining({ file: publicPath(home), state: "current" })]);
    expect(fs.readFileSync(publicPath(home)).toString("latin1")).toContain("frames@marlo.example");
    expect(printOf(path.join(home, "twin.db"))).toBe(twinBefore);
  });
});
