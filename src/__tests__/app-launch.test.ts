// `sosia app` (ap-03): the start page, the typed code, the process list, and
// stopping with the desktop shell. All people and words here are made up.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { opener, Session, writeStartPage } from "../app/launch.ts";
import { exitWithParent, PARENT_PID_ENV } from "../app/parent.ts";
import { makeDemo } from "../demo.ts";

const CLI = path.resolve(import.meta.dirname, "../cli.ts");

let dir: string;
let child: ChildProcess | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-launch-"));
});
afterEach(async () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    const gone = new Promise((resolve) => child!.once("exit", resolve));
    child.kill("SIGTERM");
    await gone;
  }
  child = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

function post(port: number, code: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ code });
    const req = http.request(
      { host: "127.0.0.1", port, method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json" } },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text }));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

/** Starts `sosia app` and waits for the line with the typed code. */
async function runApp(home: string, browser: string): Promise<{ out: () => string; port: number; typed: string }> {
  let out = "";
  child = spawn(process.execPath, [CLI, "app", "--home", home], { env: { ...process.env, SOSIA_HOME: path.join(dir, "not-this-one"), SOSIA_BROWSER: browser }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout!.setEncoding("utf8").on("data", (c) => (out += c));
  child.stderr!.setEncoding("utf8").on("data", (c) => (out += c));
  const deadline = Date.now() + 20_000;
  for (;;) {
    const port = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(out);
    const typed = /\b([0-9A-Z]{5}-[0-9A-Z]{5})\b/.exec(out);
    if (port && typed) return { out: () => out, port: Number(port[1]), typed: typed[1]! };
    if (child.exitCode !== null || Date.now() > deadline) throw new Error(`sosia app did not start:\n${out}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** A browser stand-in that writes down what it was given and the page it got. */
function fakeBrowser(): { command: string; seen: string } {
  const seen = path.join(dir, "browser-saw");
  const command = path.join(dir, "browser.sh");
  // GNU stat (Linux) takes -c '%a'; BSD stat (macOS) takes -f '%Lp'.
  const mode = `mode() { stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1"; }`;
  fs.writeFileSync(command, `#!/bin/sh\n${mode}\nprintf '%s\\n' "$@" > "${seen}.args"\ncp "$1" "${seen}.page"\nmode "$1" > "${seen}.mode"\nmode "$(dirname "$1")" > "${seen}.dirmode"\n`, { mode: 0o700 });
  return { command, seen };
}

async function waitFor(file: string): Promise<string> {
  const deadline = Date.now() + 10_000;
  while (!fs.existsSync(file) || !fs.readFileSync(file, "utf8")) {
    if (Date.now() > deadline) throw new Error(`${file} never came`);
    await new Promise((r) => setTimeout(r, 50));
  }
  return fs.readFileSync(file, "utf8");
}

const cmdline = (pid: number): string => {
  try {
    if (!fs.existsSync("/proc")) return execFileSync("ps", ["-ww", "-o", "args=", "-p", String(pid)], { encoding: "utf8" });
    return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ");
  } catch {
    return "";
  }
};

/** Every command line we can see: /proc where there is one (Linux), `ps` where there is not (macOS). */
const commandLines = (): string[] => {
  if (fs.existsSync("/proc")) return fs.readdirSync("/proc").filter((p) => /^\d+$/.test(p)).map((p) => cmdline(Number(p)));
  return execFileSync("ps", ["-axww", "-o", "args="], { encoding: "utf8" }).split("\n");
};

describe("the session", () => {
  it("makes a new key and new codes at each start", () => {
    const a = new Session();
    const b = new Session();
    expect(a.key).not.toBe(b.key);
    expect(a.pageCode).not.toBe(b.pageCode);
    expect(a.typedCode).not.toBe(b.typedCode);
    expect(a.key.length).toBeGreaterThanOrEqual(43);
    expect(a.pageCode.length).toBeGreaterThanOrEqual(43);
    expect(a.trade(a.pageCode)).toBe(a.key);
    expect(a.trade(a.pageCode)).toBeNull();
  });
});

describe("the start page", () => {
  it("is readable by the owner only, and sends the browser to the window with the code", () => {
    const page = writeStartPage("http://127.0.0.1:4567/", "CODE-abc_123");
    try {
      expect(fs.statSync(page.file).mode & 0o777).toBe(0o600);
      expect(fs.statSync(path.dirname(page.file)).mode & 0o777).toBe(0o700);
      const html = fs.readFileSync(page.file, "utf8");
      expect(html).toContain("http://127.0.0.1:4567/#CODE-abc_123");
      expect(html).toContain('name="referrer" content="no-referrer"');
    } finally {
      page.remove();
    }
    expect(fs.existsSync(page.file)).toBe(false);
  });

  it("is opened by the platform's own opener, with the file and never the code", () => {
    expect(opener("/x/start.html", {}, "linux")).toEqual({ command: "xdg-open", args: ["/x/start.html"] });
    expect(opener("/x/start.html", {}, "darwin")).toEqual({ command: "open", args: ["/x/start.html"] });
    expect(opener("/x/start.html", { SOSIA_BROWSER: "/opt/browser" }, "linux")).toEqual({ command: "/opt/browser", args: ["/x/start.html"] });
    expect(opener("/x/start.html", { SOSIA_BROWSER: "none" }, "linux")).toBeNull();
  });
});

describe("sosia app", () => {
  it("opens the start page, shows a code to type, and keeps key and code out of the process list", async () => {
    const home = path.join(dir, "demo");
    makeDemo({ home });
    const browser = fakeBrowser();
    const app = await runApp(home, browser.command);
    const args = await waitFor(`${browser.seen}.args`);
    const page = await waitFor(`${browser.seen}.page`);
    expect((await waitFor(`${browser.seen}.mode`)).trim()).toBe("600");
    expect((await waitFor(`${browser.seen}.dirmode`)).trim()).toBe("700");
    const pageCode = new RegExp(`http://127\\.0\\.0\\.1:${app.port}/#([A-Za-z0-9_-]+)`).exec(page)?.[1];
    expect(pageCode).toBeTruthy();

    // While it runs: neither code is in any command line we can see.
    const lines = [cmdline(child!.pid!), args, ...commandLines()];
    for (const line of lines) {
      expect(line).not.toContain(pageCode!);
      expect(line).not.toContain(app.typed);
    }
    expect(app.out()).not.toContain(pageCode!);

    const traded = await post(app.port, pageCode!);
    expect(traded.status).toBe(200);
    const key = JSON.parse(traded.body).key as string;
    for (const line of [cmdline(child!.pid!), args]) expect(line).not.toContain(key);
    expect(app.out()).not.toContain(key);
    expect((await post(app.port, pageCode!)).status).toBe(401);
    // The page is gone once its code is spent.
    const file = args.trim().split("\n")[0]!;
    const deadline = Date.now() + 5_000;
    while (fs.existsSync(file) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    expect(fs.existsSync(file)).toBe(false);
  });

  it("still shows a code that works once when no browser can open the page", async () => {
    const home = path.join(dir, "demo");
    makeDemo({ home });
    const app = await runApp(home, path.join(dir, "no-such-browser"));
    const first = await post(app.port, app.typed);
    expect(first.status).toBe(200);
    expect((await post(app.port, app.typed)).status).toBe(401);
  });

  it("starts without a twin and stays up", async () => {
    const app = await runApp(path.join(dir, "nothing-yet"), "none");
    expect((await post(app.port, app.typed)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 200));
    expect(child!.exitCode).toBeNull();
    expect(fs.existsSync(path.join(dir, "nothing-yet", "twin.db"))).toBe(false);
  });
});

describe("stopping with the desktop shell", () => {
  it("does nothing without a parent id", () => {
    let gone = 0;
    const stop = exitWithParent({}, () => (gone += 1), { intervalMs: 1 });
    stop();
    expect(gone).toBe(0);
  });

  it("calls back once when the parent is gone", async () => {
    let alive = true;
    let gone = 0;
    exitWithParent({ [PARENT_PID_ENV]: "4242" }, () => (gone += 1), { intervalMs: 5, alive: () => alive, ppid: () => 1 });
    await new Promise((r) => setTimeout(r, 30));
    expect(gone).toBe(0);
    alive = false;
    await new Promise((r) => setTimeout(r, 40));
    expect(gone).toBe(1);
  });

  it("calls back when this process was handed to another parent", async () => {
    let ppid = 4242;
    let gone = 0;
    exitWithParent({ [PARENT_PID_ENV]: "4242" }, () => (gone += 1), { intervalMs: 5, alive: () => true, ppid: () => ppid });
    ppid = 1;
    await new Promise((r) => setTimeout(r, 40));
    expect(gone).toBe(1);
  });
});
