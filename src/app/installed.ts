// Installed copies only. Paths come from the shell and the system chooser,
// never from the web page. Nothing here belongs in a twin or its backups.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { assertTwin, getMeta, TWIN_APPLICATION_ID, twinDbPath, twinHome } from "../home.ts";
import { undoStoppedWrite } from "../stopped-writes.ts";

async function choose(exe: string, mac: boolean, signal: AbortSignal) {
  const args = mac ? ["-e", 'try\nPOSIX path of (choose folder with prompt "Choose your Sosia twin folder")\non error number -128\nreturn ""\nend try'] : ["--choose-twin"];
  const { stdout } = await promisify(execFile)(mac ? "/usr/bin/osascript" : exe, args, { timeout: 120000, signal });
  return stdout.replace(/\n$/, "");
}

function save(file: string, value: string | Buffer) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + "." + randomUUID();
  try {
    fs.writeFileSync(tmp, value, { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

/** By the number in the file's first bytes, where SQLite keeps it: a file whose write was cut off cannot be asked. */
function looksLikeTwin(file: string): boolean {
  const fd = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(72);
    return fs.readSync(fd, head, 0, 72, 0) === 72 && head.readUInt32BE(68) === TWIN_APPLICATION_ID;
  } finally { fs.closeSync(fd); }
}

function validate(folder: string, config: string, demo: string) {
  try {
    if (!path.isAbsolute(folder)) throw new Error();
    const home = fs.realpathSync(folder);
    const file = twinDbPath(home);
    if (!fs.lstatSync(file).isFile()) throw new Error();
    for (const dir of [config, demo]) {
      const other = fs.existsSync(dir) ? fs.realpathSync(dir) : path.resolve(dir);
      if (other === home || other.startsWith(home + path.sep) || home.startsWith(other + path.sep)) throw new Error();
    }
    // A folder of another program is only looked at, never written to.
    if (looksLikeTwin(file)) undoStoppedWrite(file);
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      assertTwin(db, file, { olderIsFine: true });
      const mode = getMeta(db, "mode");
      if (mode !== "own" && mode !== "mirror") throw new Error();
    } finally { db.close(); }
    return home;
  } catch {
    throw new Error("Sosia couldn’t open a twin here. Choose a folder with a twin.db from this version of Sosia.");
  }
}

function launcher(exe: string, icon: string) {
  if (/[\r\n]/.test(exe + icon)) throw new Error();
  // Desktop Entry has two levels of escaping, plus field codes in Exec.
  const quoted = exe.replace(/["`$\\]/g, "\\$&").replaceAll("\\", "\\\\").replaceAll("%", "%%");
  return '[Desktop Entry]\nType=Application\nName=Sosia\nExec="' + quoted + '"\nIcon=' + icon.replaceAll("\\", "\\\\") + "\nTerminal=false\n";
}

function agent(exe: string) {
  const escaped = exe.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>app.sosia.desktop</string>
<key>ProgramArguments</key><array><string>${escaped}</string></array>
<key>RunAtLoad</key><true/>
</dict></plist>\n`;
}

/** This copy's own AppImage. A terminal or an editor that is an AppImage hands its APPDIR on too, so the shell must be inside it. */
function ownImage(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string | undefined {
  if (platform !== "linux" || !env.APPDIR || !env.APPIMAGE || !env.SOSIA_EXEC) return undefined;
  const real = (file: string) => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } };
  return real(env.SOSIA_EXEC).startsWith(real(env.APPDIR) + path.sep) ? env.APPIMAGE : undefined;
}
/** The file that starts this installed copy: the AppImage itself, else the shell. Undefined for a checkout or npm. */
const programOf = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string | undefined => ownImage(env, platform) ?? (env.SOSIA_EXEC || undefined);

/**
 * How another program on this computer starts `sosia mcp` (PANT-4750). A download has no `sosia` command, so an installed
 * copy names its own file. The folder is said only when that program would otherwise look in another one.
 */
export function mcpCommand(home: string, env: NodeJS.ProcessEnv = process.env, platform = process.platform): { command: string; env: Record<string, string> } {
  const usual = twinHome({ ...env, SOSIA_HOME: undefined });
  return { command: programOf(env, platform) ?? "sosia", env: path.resolve(home) === path.resolve(usual) ? {} : { SOSIA_HOME: path.resolve(home) } };
}

export function installed(env: NodeJS.ProcessEnv, platform = process.platform, picker = choose) {
  const config = env.SOSIA_CONFIG!;
  const shell = env.SOSIA_EXEC!;
  const mac = platform === "darwin";
  const linux = platform === "linux";
  const image = ownImage(env, platform);
  const exe = programOf(env, platform)!;
  const remembered = path.join(config, "folder");
  const icon = path.join(config, "menu.png");
  const user = env.HOME!;
  const files = {
    menu: path.join(env.XDG_DATA_HOME || path.join(user, ".local/share"), "applications/sosia-appimage.desktop"),
    background: path.join(config, "background"),
    login: mac ? path.join(user, "Library/LaunchAgents/app.sosia.desktop.plist") : path.join(env.XDG_CONFIG_HOME || path.join(user, ".config"), "autostart/sosia.desktop"),
  };
  const supported = { menu: !!image, background: env.SOSIA_TRAY === "1", login: mac || linux };
  let choosing: AbortController | undefined;
  return {
    resolve(home: string, demo: string) {
      if (env.SOSIA_HOME || !fs.existsSync(remembered)) return home;
      try { return validate(fs.readFileSync(remembered, "utf8"), config, demo); }
      catch { return home; }
    },
    close() { choosing?.abort(); },
    async pick(demo: string) {
      if (env.SOSIA_HOME || choosing) throw new Error("The twin folder is already set.");
      choosing = new AbortController();
      try {
        // The AppImage itself, not the program inside it: only its start script sets up its own GTK.
        const folder = await picker(exe, mac, choosing.signal).catch(() => { throw new Error("Couldn’t open the folder picker. Try again."); });
        if (!folder) return null;
        const home = validate(folder, config, demo);
        save(remembered, home);
        return home;
      } finally { choosing = undefined; }
    },
    view() {
      return {
        override: !!env.SOSIA_HOME,
        login: supported.login ? fs.existsSync(files.login) : undefined,
        background: supported.background ? fs.existsSync(files.background) : undefined,
        menu: supported.menu ? fs.existsSync(files.menu) : undefined,
      };
    },
    set(name: keyof typeof files, on: boolean) {
      if (!supported[name]) throw new Error();
      const file = files[name];
      if (!on) {
        fs.rmSync(file, { force: true });
        if (name === "menu") fs.rmSync(icon, { force: true });
      } else if (name === "background") save(file, "on");
      else if (name === "login") save(file, mac ? agent(exe) : launcher(exe, "sosia-desktop"));
      else {
        const source = fs.readdirSync(env.APPDIR!).find((f) => f.endsWith(".png"));
        if (!source) throw new Error();
        save(icon, fs.readFileSync(path.join(env.APPDIR!, source)));
        try { save(file, launcher(exe, icon)); }
        catch (error) { fs.rmSync(icon, { force: true }); throw error; }
      }
    },
  };
}
