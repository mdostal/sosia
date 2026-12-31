// When the desktop shell starts `sosia app`, it sets SOSIA_PARENT_PID to its
// own process id. If the shell crashes or is killed nothing tells the server,
// so the server checks that its parent is still there and stops when it is
// gone. Started from a terminal there is no SOSIA_PARENT_PID and nothing
// changes. The same guard as Suada's parent.ts.
export const PARENT_PID_ENV = "SOSIA_PARENT_PID";
/** Often enough that the server is gone within a second of the shell (ap-08). */
export const PARENT_POLL_MS = 250;

/** True while a process with this id exists. Signal 0 checks without sending anything. */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but belongs to someone else, so it is still alive.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Calls `onGone` once when the process named by SOSIA_PARENT_PID is gone, or
 * when this process was handed to another parent (a crashed shell's children
 * are adopted). Returns a function that stops watching.
 */
export function exitWithParent(
  env: Record<string, string | undefined>,
  onGone: () => void,
  options: { intervalMs?: number; alive?: (pid: number) => boolean; ppid?: () => number } = {},
): () => void {
  const raw = env[PARENT_PID_ENV]?.trim();
  const parent = raw ? Number(raw) : NaN;
  if (!Number.isInteger(parent) || parent <= 0) return () => {};
  const alive = options.alive ?? isAlive;
  const ppid = options.ppid ?? (() => process.ppid);
  // Only a direct child can notice being adopted; one started through a wrapper relies on the id check.
  const direct = ppid() === parent;
  const timer = setInterval(() => {
    const adopted = direct && ppid() !== parent;
    if (adopted || !alive(parent)) {
      clearInterval(timer);
      onGone();
    }
  }, options.intervalMs ?? PARENT_POLL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
