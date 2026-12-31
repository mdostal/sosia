// `sosia app`: the key, the codes, the start page and the browser.
//
// A key is made at each start and lives only in this process. The window gets
// it by trading a code that works once (POST /api/start). The code reaches the
// browser through a start page in a folder only the owner can read: the
// browser is handed the file's path, so no code or key is ever in a command
// line. A packaged browser may not be able to read that page, so the terminal
// also shows a short code to type in, which works once too.
import { stopSound } from "../material/sound-worker.ts";
import { stopSpeechSetup } from "../material/speech-setup.ts";
import { privateFolder } from "../private-folder.ts";
import { randomBytes, randomInt } from "node:crypto";
import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { HARD_STOP_MS, isDesktop, readyLine, restartPort, restartLine, windowVisible } from "./desktop.ts";
import { same } from "./guard.ts";
import { registryDir } from "./local-names.ts";
import { exitWithParent } from "./parent.ts";
import { demoHome } from "../demo.ts";
import { installed } from "./installed.ts";
import { startServer } from "./server.ts";

/** Wrong codes in a row after which every code of this start is void. */
export const WRONG_CODES = 10;
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const typedForm = (code: string): string => code.toUpperCase().replace(/[\s-]/g, "");

export class Session {
  readonly key = randomBytes(32).toString("base64url");
  readonly pageCode = randomBytes(32).toString("base64url");
  /** Ten letters and digits, 50 bits, shown as XXXXX-XXXXX. */
  readonly typedCode: string;
  #unused = new Set<"page" | "typed">(["page", "typed"]);
  #wrong = 0;

  constructor() {
    const letters = Array.from({ length: 10 }, () => CROCKFORD[randomInt(CROCKFORD.length)]).join("");
    this.typedCode = `${letters.slice(0, 5)}-${letters.slice(5)}`;
  }

  /** The key for a code not used before, or null. Each code works once. */
  trade(code: string): string | null {
    return this.tradeFor(code)?.key ?? null;
  }

  /** As `trade`, and says which code it was. */
  tradeFor(code: string): { key: string; which: "page" | "typed" } | null {
    if (this.#wrong >= WRONG_CODES) return null;
    const given = code.trim();
    const which = this.#unused.has("page") && same(given, this.pageCode) ? "page" : this.#unused.has("typed") && same(typedForm(given), typedForm(this.typedCode)) ? "typed" : null;
    if (!which) {
      this.#wrong += 1;
      if (this.#wrong >= WRONG_CODES) this.#unused.clear();
      return null;
    }
    this.#unused.delete(which);
    return { key: this.key, which };
  }
}

/** Writes the start page in a new folder only the owner can read. */
export function writeStartPage(url: string, code: string): { file: string; remove: () => void } {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-start-"));
  if (process.platform === "win32") privateFolder(folder);
  else fs.chmodSync(folder, 0o700);
  const file = path.join(folder, "start.html");
  const target = `${url}#${code}`;
  fs.writeFileSync(
    file,
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="referrer" content="no-referrer">
<meta http-equiv="refresh" content="0;url=${target}">
<title>Opening Sosia</title>
</head>
<body><p><a href="${target}" rel="noreferrer">Open Sosia</a></p></body>
</html>
`,
    { mode: 0o600, flag: "wx" },
  );
  return { file, remove: () => fs.rmSync(folder, { recursive: true, force: true }) };
}

/** How to open a file in the owner's browser: SOSIA_BROWSER, "none", or the platform's own opener. */
export function opener(file: string, env: Record<string, string | undefined>, platform: NodeJS.Platform = process.platform): { command: string; args: string[] } | null {
  const chosen = env.SOSIA_BROWSER?.trim();
  if (chosen === "none") return null;
  if (chosen) return { command: chosen, args: [file] };
  if (platform === "darwin") return { command: "open", args: [file] };
  if (platform === "win32") return { command: "explorer.exe", args: [file] };
  return { command: "xdg-open", args: [file] };
}

/** Runs the app until it is stopped (Ctrl-C, SIGTERM, or the desktop shell going away). */
export async function launch(input: { home: string; background?: boolean; env?: NodeJS.ProcessEnv; print?: (line: string) => void }): Promise<void> {
  const env = input.env ?? process.env;
  const print = input.print ?? ((line: string) => console.log(line));
  const session = new Session();
  let page: { file: string; remove: () => void } | null = null;
  const desktop = isDesktop(env);
  const background = Boolean(input.background);
  const settings = desktop && env.SOSIA_CONFIG && env.SOSIA_EXEC && env.HOME ? installed(env) : undefined;
  const restartSupported = desktop && env.SOSIA_RESTART_SUPPORTED === "1";
  const port = restartPort(env);
  let visible = true;
  let finishRestart: ((accepted: boolean) => void) | undefined;
  const closeOnEof = desktop && env.SOSIA_CLOSE_ON_EOF === "1";
  let eof = false;
  let stopOnEof: (() => void) | undefined;
  const ended = () => { eof = true; stopOnEof?.(); };
  const detachEof = () => { process.stdin.off("end", ended); process.stdin.off("close", ended); if (closeOnEof) process.stdin.pause(); };
  if (closeOnEof) {
    process.stdin.once("end", ended);
    process.stdin.once("close", ended);
    process.stdin.resume();
  }
  const presence = restartSupported ? createInterface({ input: process.stdin }) : undefined;
  presence?.on("line", (line) => {
    if (line === "SOSIA_DESKTOP_RESTART_ACCEPTED") finishRestart?.(true);
    else if (line === "SOSIA_DESKTOP_RESTART_REJECTED") finishRestart?.(false);
    else visible = windowVisible(line);
  });
  presence?.on("close", () => { visible = true; finishRestart?.(false); });
  const server = await startServer({
    port,
    updateWindowVisible: () => visible,
    onUpdateRestart: restartSupported ? (automatic) => new Promise<boolean>((resolve) => {
      // A late shell response must never restart after we resumed writes. Stay frozen
      // until its explicit answer; a dead shell closes the pipe and parent watcher stops us.
      finishRestart = (accepted) => { finishRestart = undefined; resolve(accepted); };
      process.stdout.write(`${restartLine(server.port, automatic)}\n`);
    }) : undefined,
    desktop: settings,
    installConfig: settings ? env.SOSIA_CONFIG : undefined,
    home: input.home,
    session,
    demoHome: demoHome(env),
    localName: "sosia",
    localNamesDir: registryDir(env),
    onTraded: (which) => which === "page" && page?.remove(),
  }).catch((error: unknown) => { presence?.close(); detachEof(); throw error; });
  if (desktop) {
    // The shell reads this line from the pipe and opens its own window; see desktop.ts.
    process.stdout.write(`${readyLine(server.url, session.pageCode)}\n`);
  } else if (background) {
    const openUrl = server.namedUrl ?? server.url;
    print(`Sosia is running in the background at ${openUrl}`);
    if (server.tailnetUrl) print(`On your other devices: ${server.tailnetUrl}`);
  } else {
    const openUrl = server.namedUrl ?? server.url;
    page = writeStartPage(openUrl, session.pageCode);
    print(`Sosia is open at ${openUrl}`);
    print(`If no window opened, go there and type this code. It works once: ${session.typedCode}`);
  }
  const how = page ? opener(page.file, env) : null;
  if (page && how) {
    const browser = spawn(how.command, how.args, { detached: true, stdio: "ignore" });
    browser.on("error", () => print("No browser could be opened. Go to the address above and type the code."));
    browser.unref();
  }
  await new Promise<void>((resolve) => {
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      unwatch();
      detachEof();
      presence?.close();
      page?.remove();
      // Begin close now, but give local sound children their TERM/KILL grace
      // before the desktop's short last-resort process exit can orphan them.
      const finished = () => { process.off("SIGINT", stop); process.off("SIGTERM", stop); resolve(); };
      const closed = server.close().then(finished, finished);
      void Promise.allSettled([stopSound(), stopSpeechSetup()]).then(() => {
        if (desktop) setTimeout(() => process.exit(0), HARD_STOP_MS).unref();
        return closed;
      });
    };
    const unwatch = exitWithParent(env, stop);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    stopOnEof = stop;
    if (closeOnEof && (eof || process.stdin.readableEnded)) stop();
  });
}
