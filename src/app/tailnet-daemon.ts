// Supervisor owns exactly one daemon and stops it if the app dies.
import { spawn } from "node:child_process";
const parent = Number(process.argv[2]);
const child = spawn("tailscaled", process.argv.slice(3), { stdio: "ignore", windowsHide: true, env: { ...process.env, TS_NO_LOGS_NO_SUPPORT: "true" } });
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  child.kill("SIGTERM");
  setTimeout(() => child.kill("SIGKILL"), 200).unref();
}
child.once("spawn", () => process.send?.({ ready: true }));
child.once("error", (error: NodeJS.ErrnoException) => { process.send?.({ error: error.code }); process.disconnect?.(); });
child.once("exit", () => { clearInterval(watch); if (process.connected) process.disconnect?.(); });
const watch = setInterval(() => { try { process.kill(parent, 0); } catch { stop(); } }, 100);
watch.unref();
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
process.on("disconnect", stop);
