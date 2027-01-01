import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
import { createTwin, twinDbPath } from "../home.ts";
import { installed, mcpCommand } from "../app/installed.ts";
import { Session } from "../app/launch.ts";
import { startServer } from "../app/server.ts";
import { writeUpgradeHeld } from "../upgrade-held.ts";

const roots: string[] = [];
afterEach(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function fixture() {
  // Keep exact path assertions portable when the OS temp directory is an alias.
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "installed-")));
  roots.push(root);
  const home = path.join(root, "empty");
  const other = path.join(root, "another folder");
  fs.mkdirSync(other);
  const env = { HOME: root, SOSIA_CONFIG: path.join(root, "config"), SOSIA_EXEC: path.join(root, "usr/bin/sosia-desktop"), SOSIA_TRAY: "1", APPIMAGE: path.join(root, "My 100% App.AppImage"), APPDIR: root };
  return { home, other, env, root };
}

it("opens the chosen twin now and on restart without changing its files or reusing the old key", async () => {
  const { home, other, env, root } = fixture();
  createTwin(twinDbPath(other), "own").close();
  const bytes = fs.readFileSync(twinDbPath(other));
  for (const first of [true, false]) {
    const session = new Session();
    const desktop = installed(env, "linux", async () => other);
    const server = await startServer({ home, desktop, session, demoHome: path.join(root, "demo") });
    let key = session.key;
    const call = (route: string, method = "GET") => fetch(server.url + "api/" + route, { method, headers: { Origin: new URL(server.url).origin, Authorization: "Bearer " + key } });
    try {
      if (first) {
        expect(await (await call("status")).json()).toMatchObject({ twin: null });
        const answer = await (await call("desktop/pick", "POST")).json() as { key: string };
        expect((await call("status")).status).toBe(401);
        key = answer.key;
      }
      expect(await (await call("desktop")).json()).toMatchObject({ home: other });
      expect(await (await call("status")).json()).toMatchObject({ twin: { mode: "own" } });
    } finally { await server.close(); }
    expect(fs.readdirSync(other)).toEqual(["twin.db"]);
    expect(fs.readFileSync(twinDbPath(other)).equals(bytes)).toBe(true);
  }
  expect(installed({ ...env, SOSIA_HOME: home }, "linux").resolve(home, "demo")).toBe(home);
});

it("keeps a chosen custom twin folder when that twin went back to an older format", () => {
  const { home, other, env, root } = fixture();
  createTwin(twinDbPath(other), "own").close();
  const db = new DatabaseSync(twinDbPath(other));
  try {
    db.exec("DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version = 7;");
  } finally {
    db.close();
  }
  writeUpgradeHeld(other, { format: 7, at: "2026-07-02T10:00:00.000Z", installVersion: "0.8.0" });
  fs.mkdirSync(env.SOSIA_CONFIG, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(env.SOSIA_CONFIG, "folder"), other, { mode: 0o600 });
  expect(installed(env, "linux").resolve(home, path.join(root, "demo"))).toBe(other);
});

it("asks for the folder through the AppImage itself, or the installed program where there is none", async () => {
  const { env, root } = fixture();
  const asked: string[] = [];
  const picker = async (exe: string) => { asked.push(exe); return ""; };
  await installed(env, "linux", picker).pick(path.join(root, "demo"));
  await installed({ ...env, APPIMAGE: undefined, APPDIR: undefined }, "linux", picker).pick(path.join(root, "demo"));
  expect(asked).toEqual([env.APPIMAGE, env.SOSIA_EXEC]);
});

it("refuses a non-twin without writing anything", async () => {
  const { other, env } = fixture();
  fs.writeFileSync(twinDbPath(other), "ordinary file");
  const desktop = installed(env, "linux", async () => other);
  await expect(desktop.pick("demo")).rejects.toThrow(/twin/);
  expect(fs.readdirSync(other)).toEqual(["twin.db"]);
  expect(fs.readFileSync(twinDbPath(other), "utf8")).toBe("ordinary file");
  expect(fs.existsSync(env.SOSIA_CONFIG)).toBe(false);
});

it("keeps login, background and AppImage integration independent and reversible", () => {
  const { env, root } = fixture();
  fs.writeFileSync(path.join(root, "Sosia.png"), "icon");
  const app = installed(env, "linux");
  expect(app.view()).toMatchObject({ login: false, background: false, menu: false });
  app.set("menu", true);
  app.set("background", true);
  app.set("login", true);
  const entry = path.join(root, ".config/autostart/sosia.desktop");
  expect(fs.readFileSync(entry, "utf8")).toContain('My 100%% App.AppImage"');
  app.set("login", false);
  expect(fs.existsSync(entry)).toBe(false);
  expect(installed(env, "linux").view()).toMatchObject({ login: false, background: true, menu: true });
  app.set("menu", false);
  app.set("background", false);
  expect(fs.readdirSync(path.join(root, ".local/share/applications"))).toEqual([]);
  expect(fs.readdirSync(env.SOSIA_CONFIG)).toEqual([]);
  const mac = installed({ ...env, SOSIA_EXEC: "/Applications/Sosia.app/Contents/MacOS/sosia-desktop" }, "darwin");
  expect(mac.view().menu).toBeUndefined();
  mac.set("login", true);
  mac.set("login", false);
  expect(fs.readdirSync(path.join(root, "Library/LaunchAgents"))).toEqual([]);
});

it("names the file another program starts, and the twin's folder only when it is not the usual one (PANT-4750)", () => {
  const { home, env, root } = fixture();
  const data = { ...env, XDG_DATA_HOME: path.join(root, "data") };
  const usual = path.join(root, "data", "sosia");
  expect(mcpCommand(usual, data, "linux")).toEqual({ command: env.APPIMAGE, env: {} });
  expect(mcpCommand(home, data, "linux")).toEqual({ command: env.APPIMAGE, env: { SOSIA_HOME: home } });
  // Started with its own SOSIA_HOME: the other program does not have that setting.
  expect(mcpCommand(home, { ...data, SOSIA_HOME: home }, "linux").env).toEqual({ SOSIA_HOME: home });
  expect(mcpCommand(usual, { ...data, APPIMAGE: undefined, APPDIR: undefined, SOSIA_EXEC: "/usr/bin/sosia-desktop" }, "linux").command).toBe("/usr/bin/sosia-desktop");
  // Started from a terminal that is itself an AppImage: that one is not Sosia.
  expect(mcpCommand(usual, { ...data, SOSIA_EXEC: "/usr/bin/sosia-desktop" }, "linux").command).toBe("/usr/bin/sosia-desktop");
  expect(mcpCommand(usual, { ...data, SOSIA_EXEC: undefined }, "linux").command).toBe("sosia");
  expect(mcpCommand(usual, { ...data, SOSIA_EXEC: "/Applications/Sosia.app/Contents/MacOS/sosia-desktop" }, "darwin").command).toBe("/Applications/Sosia.app/Contents/MacOS/sosia-desktop");
  expect(mcpCommand(usual, { XDG_DATA_HOME: data.XDG_DATA_HOME }, "linux").command).toBe("sosia");
});
