// ap-19. Everything, including the import source, is made here.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { stageServer } from "../../scripts/package-check.ts";
import { writeStartPage } from "../app/launch.ts";
import { makeBackup, restoreBackup } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { getMeta, openTwin, twinDbPath, TWIN_FORMAT } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { renameLocked } from "../private-folder.ts";

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia [test] ' ")); });
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

it("stages the .exe sidecar that Tauri expects for MSVC", () => {
  const triple = "x86_64-pc-windows-msvc";
  const staged = stageServer({ root: path.resolve(import.meta.dirname, "../.."), out: root, node: process.execPath, triple, requireWindow: false });
  expect(path.basename(staged.node)).toBe("sosia-node-x86_64-pc-windows-msvc.exe");
  expect(fs.existsSync(staged.node)).toBe(true);
}, 120_000); // copies the whole package, as desktop.test.ts does with the same limit

it("retries transient Windows sharing errors, but never deletes the destination", () => {
  const old = path.join(root, "old");
  const next = path.join(root, "next");
  fs.writeFileSync(old, "old");
  fs.writeFileSync(next, "new");
  const busy = () => { throw Object.assign(new Error("busy"), { code: "EBUSY" }); };
  const rename = vi.spyOn(fs, "renameSync").mockImplementationOnce(busy);
  renameLocked(next, old, "win32");
  expect(fs.readFileSync(old, "utf8")).toBe("new");
  rename.mockImplementation(busy);
  expect(() => renameLocked(next, old, "win32")).toThrow("busy");
  expect(fs.readFileSync(old, "utf8")).toBe("new");
  expect(rename.mock.calls.length).toBeLessThan(20);
});

function checkOwner(file: string) {
  if (process.platform !== "win32") return;
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `
    $ErrorActionPreference = 'Stop'
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl = Get-Acl -LiteralPath $env:TEST_FILE
    $rules = $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
    if ($acl.GetOwner($sid.GetType()) -ne $sid -or $rules.Count -ne 1 -or
        $rules[0].IdentityReference -ne $sid -or $rules[0].AccessControlType -ne 'Allow') { exit 1 }
  `], { env: { ...process.env, TEST_FILE: file } });
}

it.runIf(process.platform === "win32")("only the current SID can read the browser start page", () => {
  const page = writeStartPage("http://127.0.0.1:1234/", "fictional");
  try {
    checkOwner(path.dirname(page.file));
    checkOwner(page.file);
  } finally {
    page.remove();
  }
});

it("replaces a mirror, restores it and upgrades it without losing the imported rows", async () => {
  const home = path.join(root, "twin");
  const source = path.join(root, "source");
  makeDemo({ home: source });
  const input = { home, source: twinDbPath(source), ownerNames: ["Marlo"] };
  importGigradar({ ...input, now: "2026-01-01" });
  const report = importGigradar({ ...input, now: "2026-01-02" });
  checkOwner(report.file);
  const db = new DatabaseSync(report.file);
  db.exec("PRAGMA user_version = 3");
  db.close();
  const { file } = await makeBackup({ home });
  const { aside } = await restoreBackup({ home, file, replace: true });
  expect(aside).toBeTruthy();
  checkOwner(twinDbPath(path.join(root, aside!)));
  checkOwner(report.file);
  const twin = openTwin(home);
  try {
    expect(twin.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    expect(twin.prepare("PRAGMA user_version").get()).toEqual({ user_version: TWIN_FORMAT });
    expect(getMeta(twin, "imported_at")).toBe("2026-01-02");
    expect(report.tables.career_nodes).toBeGreaterThan(0);
    expect(twin.prepare("SELECT count(*) AS n FROM career_nodes").get()).toEqual({ n: report.tables.career_nodes });
    checkOwner(report.file);
  } finally {
    twin.close();
  }
}, 60000);

it.runIf(process.platform === "win32")("refuses a nonempty folder with inherited permissions before importing", () => {
  const home = path.join(root, "shared");
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, "unrelated"), "leave this alone");
  const source = path.join(root, "source");
  makeDemo({ home: source });
  expect(() => importGigradar({ home, source: twinDbPath(source), ownerNames: ["Marlo"] })).toThrow();
  expect(fs.readdirSync(home)).toEqual(["unrelated"]);
});
