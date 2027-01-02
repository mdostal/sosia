// The npm package runs compiled JavaScript (PANT-5042): Node strips no types
// under node_modules, so `npx` on a package whose bin is a .ts file fails with
// ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING. This lays the compiled program
// out the way npm installs it, inside a node_modules folder, and runs its bin.
// scripts/try-packed does the same from a real `npm pack` with npx.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as { name: string; bin: Record<string, string>; files: string[]; scripts: Record<string, string> };

let dir: string;
let installed: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-packed-"));
  installed = path.join(dir, "node_modules", ...PKG.name.split("/"));
  execFileSync(process.execPath, [path.join(ROOT, "scripts", "build"), "--out", path.join(installed, "dist")], { stdio: "ignore" });
  fs.copyFileSync(path.join(ROOT, "package.json"), path.join(installed, "package.json"));
  // The dependencies, where npm would put them for this package.
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(installed, "node_modules"), "junction");
}, 120_000);
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const bin = () => path.join(installed, PKG.bin.sosia!);
const env = () => ({ ...process.env, SOSIA_HOME: path.join(dir, "not-this-one"), XDG_DATA_HOME: path.join(dir, "data"), SOSIA_BROWSER: "none" });
const sosia = (...args: string[]): string => execFileSync(process.execPath, [bin(), ...args], { cwd: dir, encoding: "utf8", env: env() });

describe("the npm package", () => {
  it("names a compiled bin that the package carries, built when it is packed", () => {
    expect(PKG.bin.sosia).toMatch(/^dist\/.+\.js$/);
    // The compiled program and the built window, and no source beside them.
    expect(PKG.files).toEqual(["dist/src", "web/dist", "CHANGELOG.md"]);
    expect(PKG.scripts.prepack).toContain("build:web");
    expect(PKG.scripts.prepack).toContain("scripts/build");
    expect(fs.readFileSync(bin(), "utf8")).toMatch(/^#!\/usr\/bin\/env node\n/);
  });

  it("imports no .ts file anywhere in what it runs", () => {
    const found: string[] = [];
    const walk = (folder: string) => {
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const file = path.join(folder, entry.name);
        if (entry.isDirectory()) walk(file);
        else if (entry.name.endsWith(".ts")) found.push(file);
        else if (entry.name.endsWith(".js") && /(from |import\()\s*["'][^"']+\.ts["']/.test(fs.readFileSync(file, "utf8"))) found.push(file);
      }
    };
    walk(path.join(installed, "dist"));
    expect(found).toEqual([]);
  });

  it("runs from node_modules: demo, then prove Terraform answers disputed", () => {
    const twin = path.join(dir, "twin");
    sosia("demo", "--home", twin);
    expect(fs.existsSync(path.join(twin, "twin.db"))).toBe(true);
    expect(JSON.parse(sosia("prove", "Terraform", "--home", twin)).answer).toBe("disputed");
  }, 120_000);

  it("runs from node_modules: mcp lists its tools", async () => {
    const twin = path.join(dir, "twin-mcp");
    sosia("demo", "--home", twin);
    const child = spawn(process.execPath, [bin(), "mcp", "--home", twin], { cwd: dir, env: env(), stdio: ["pipe", "pipe", "pipe"] });
    const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    try {
      const tools = await new Promise<{ name: string }[]>((resolve, reject) => {
        let out = "";
        let err = "";
        child.stderr.on("data", (chunk) => (err += chunk));
        child.on("exit", (code) => reject(new Error(`sosia mcp ended (exit ${code})\n${err}`)));
        child.stdout.on("data", (chunk) => {
          out += chunk;
          for (let end = out.indexOf("\n"); end >= 0; end = out.indexOf("\n")) {
            const message = JSON.parse(out.slice(0, end)) as { id?: number; result?: { tools?: { name: string }[] } };
            out = out.slice(end + 1);
            if (message.id === 1) {
              send({ method: "notifications/initialized" });
              send({ id: 2, method: "tools/list" });
            } else if (message.id === 2) resolve(message.result?.tools ?? []);
          }
        });
        send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "packed-test", version: "1" } } });
      });
      expect(tools.map((t) => t.name)).toContain("twin_prove");
    } finally {
      child.removeAllListeners("exit");
      child.kill();
    }
  }, 120_000);
});
