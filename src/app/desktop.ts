// `sosia app` under the desktop shell (ap-08, desktop/src/lib.rs).
//
// The shell starts `sosia app` with SOSIA_DESKTOP=1 and its own process id in
// SOSIA_PARENT_PID. The server picks its own port (nothing can take it in
// between) and reports back on stdout, one line the shell reads from the pipe:
//
//   SOSIA_DESKTOP_READY http://127.0.0.1:<port>/#<code>
//
// The code works once, like the start page's. It goes only through that pipe,
// never into a command line or a file. No start page is written and no browser
// is opened: the shell shows the address in its own window.
export const DESKTOP_ENV = "SOSIA_DESKTOP";
export const READY_PREFIX = "SOSIA_DESKTOP_READY";
/** After the shell is gone, how long the server gets to close before the process ends anyway. */
export const HARD_STOP_MS = 500;

export const isDesktop = (env: Record<string, string | undefined>): boolean => env[DESKTOP_ENV]?.trim() === "1";

export const readyLine = (url: string, code: string): string => `${READY_PREFIX} ${url}#${code}`;

/** The address and code from the shell's line, or null for anything else. Only 127.0.0.1 is taken. */
export function parseReady(line: string): { url: string; code: string } | null {
  const match = new RegExp(`^${READY_PREFIX} (http://127\\.0\\.0\\.1:\\d{1,5}/)#([A-Za-z0-9_-]+)$`).exec(line.trim());
  return match ? { url: match[1]!, code: match[2]! } : null;
}

/** Only the shell's private inherited environment may request the old listening port. */
export function restartPort(env: Record<string, string | undefined>): number | undefined {
  if (!isDesktop(env) || !env.SOSIA_RESTART_PORT) return undefined;
  const value = env.SOSIA_RESTART_PORT;
  if (!/^[1-9][0-9]{0,4}$/.test(value) || Number(value) > 65535) throw new Error("Invalid desktop restart port.");
  return Number(value);
}

/** Unknown or lost shell presence never means that the window is safely unattended. */
export const windowVisible = (line: string): boolean => line !== "SOSIA_DESKTOP_VISIBILITY hidden";
export const restartLine = (port: number, automatic: boolean): string => `SOSIA_DESKTOP_RESTART ${port} ${automatic ? "auto" : "manual"}`;
