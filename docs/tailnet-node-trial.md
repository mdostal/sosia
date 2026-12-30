# An application-owned tailnet node

An isolated, unprivileged `tailscaled` process reached `NeedsLogin` on macOS arm64 without using the computer's Tailscale socket or enrolling a device. This supports a separate node for Sosia; it does not prove authenticated access, HTTPS certificate issuance, or cross-platform packaging.

## Measurement

One local run on 2026-12-30 used installed Tailscale 1.94.2 binaries. This is a development measurement, not a reproducible performance benchmark.

| Measurement | Result |
| --- | --- |
| Daemon binary, uncompressed | 21,782,882 bytes |
| CLI binary, uncompressed | 14,833,490 bytes |
| Combined binary size | 36,616,372 bytes (34.92 MiB) |
| Child launch to first observed `NeedsLogin` | 35.8 ms |
| Daemon resident memory at readiness | 27,536 KiB (26.89 MiB) |
| Private state directory permissions | `0700` |
| State file created | Yes |
| Owned child terminated and reaped | Yes |
| Temporary directory removed | Yes |

The readiness time includes polling and a local API request. It excludes login, control-plane enrollment, relay negotiation, certificates and serving traffic. Binary sizes are the existing macOS arm64 files, not a signed application download or the size of a minimal Go `tsnet` helper. No real twin, credentials, owner configuration, default socket, or existing daemon was read or changed. Raw daemon output was kept private and deleted.

Two further live checks exercised the implemented `TailnetNode` controller with fresh fake homes and no login:

- `start(false)` returned `signed_out` in 172.6 ms through the real CLI and supervisor. The private socket existed, the persistent directory was `0700`, and no authentication URL was generated. `stop()` returned `stopped` and removed the socket and ownership lock.
- After another `start(false)`, killing the exact test parent with `SIGKILL` caused its supervisor and daemon to exit within 205.1 ms. The foreground test identified only its own process descendants and removed the leftover temporary runtime directory and fake state. Abrupt death can leave runtime files, but did not leave the daemon running in this test.

These are separate single-sample lifecycle checks, not additional direct-daemon readiness samples. They do not authenticate or test a live peer connection.

## Reproduce the isolated startup

This Python example requires `tailscaled`, `curl`, and `ps`. Set `SOSIA_TRIAL_DAEMON` to the installed daemon executable if it is not on `PATH`. It creates only a fresh temporary state directory, never authenticates, suppresses telemetry, prints only measurements, and terminates its exact child in `finally`. Use a short temporary root because Unix socket paths have a platform length limit.

```python
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

daemon = os.environ.get("SOSIA_TRIAL_DAEMON") or shutil.which("tailscaled")
if not daemon:
    raise SystemExit("Set SOSIA_TRIAL_DAEMON to the daemon executable")
trial = Path(tempfile.mkdtemp(prefix="so-", dir="/tmp"))
trial.chmod(0o700)
state = trial / "state"
state.mkdir(mode=0o700)
socket = trial / "s.sock"
env = {k: v for k, v in os.environ.items() if k in ("PATH", "LANG")}
env.update(HOME=str(trial), XDG_CONFIG_HOME=str(trial / "config"),
           XDG_CACHE_HOME=str(trial / "cache"), TS_NO_LOGS_NO_SUPPORT="true")
child = None
result = {}
try:
    with (trial / "daemon.log").open("wb") as log:
        started = time.monotonic()
        child = subprocess.Popen([
            daemon, "--tun=userspace-networking", "--port=0",
            "--no-logs-no-support", f"--state={state / 'tailscaled.state'}",
            f"--statedir={state}", f"--socket={socket}",
        ], env=env, stdout=log, stderr=log)
        while time.monotonic() - started < 15:
            if child.poll() is not None:
                raise RuntimeError("Trial daemon exited before readiness")
            if socket.exists():
                response = subprocess.run([
                    "curl", "--silent", "--max-time", "1", "--unix-socket",
                    str(socket), "http://local-tailscaled.sock/localapi/v0/status",
                ], capture_output=True, text=True)
                try:
                    status = json.loads(response.stdout)
                except ValueError:
                    status = {}
                if status.get("BackendState") == "NeedsLogin":
                    result["ready_ms"] = round((time.monotonic() - started) * 1000, 1)
                    result["rss_kib"] = int(subprocess.check_output(
                        ["ps", "-o", "rss=", "-p", str(child.pid)], text=True))
                    result["backend_state"] = "NeedsLogin"
                    break
            time.sleep(0.025)
        else:
            raise RuntimeError("Trial readiness deadline exceeded")
finally:
    if child is not None and child.poll() is None:
        child.terminate()
        try:
            child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait(timeout=5)
    result["child_reaped"] = child is not None and child.poll() is not None
    shutil.rmtree(trial)
    result["private_trial_directory_removed"] = not trial.exists()
print(json.dumps(result, indent=2))
```

## Reusable integration pattern

The implemented boundary is `TailnetNode` in `src/app/tailnet-node.ts`, backed by the owned-process supervisor in `src/app/tailnet-daemon.ts`. It accepts `{ directory, name, runner?, spawn? }`; the optional `TailscaleRunner` and `NodeSpawner` drivers make CLI and process behavior testable without a live tailnet. Sosia supplies the private `tailnet-node` folder beside its twin and requests `sosia`. Another product supplies its own folder and requested name.

1. Start the application's local listener and retain its port.
2. After consent, call `node.start(true)` and show its validated Tailscale sign-in URL. Read `node.status()` to find the actual assigned hostname. For a previously enabled node, `start(false)` restores state without initiating login.
3. Pass `node.runner` to `inspectTailscale(localPort, 443, node.runner)`. Only a ready result with port 443 and no Funnel may be passed to `runTailscaleServe(result.commandOn, node.runner)`. Save enabled access only after success; keep authentication and request guards in the product.
4. On disable, refuse product access first, remove its Serve entry through the same runner, then `await node.stop()`. On application shutdown, also await `stop()`. It removes the temporary socket and lock while preserving enrollment state.

The daemon and CLI must both be on `PATH`; this change does not bundle or update them. The adapter supports macOS and Linux Unix sockets; Windows returns an explicit unsupported message and retains the host-port fallback. A private short temporary socket directory avoids long home-directory socket paths. An ownership lock prevents two instances from sharing persistent identity. The supervisor watches parent IPC/PID and terminates only its own daemon after parent death.

Give each application its own node identity, persistent state directory and private control socket. Use userspace networking to avoid changing host tunnel interfaces or requiring root. Every CLI operation, including status, login, Serve, stop and cleanup, must explicitly select that socket; an unavailable application node must never fall back to the system daemon. Keep the local application listener on loopback and expose only its intended port through the owned node. Preserve application pairing and origin checks behind the proxy.

Serialize process startup, retain the exact child handle, and terminate/reap that child on shutdown. Keep enrollment state private and outside backups. Ordinary process shutdown should preserve enrollment; an explicit reset can remove it after the daemon exits. Never kill a daemon by executable name. Keep node login URLs and daemon logs out of shared diagnostics. Live enrollment remains an owner action.

For a Go application, `tsnet.Server` is an alternative to shipping a daemon and CLI: it embeds the userspace network stack and lets the caller supply a separate state directory. This trial did not build or measure a `tsnet` helper.

## Sources and remaining checks

- [Tailscaled daemon flags](https://tailscale.com/docs/reference/tailscaled): explicit state, socket, userspace mode and telemetry controls; compared with the installed binary's help.
- [Userspace networking](https://tailscale.com/docs/concepts/userspace-networking): operation without a kernel tunnel.
- [tsnet overview](https://tailscale.com/docs/features/tsnet) and [server API](https://tailscale.com/docs/reference/tsnet-server-api): embedding a node and choosing an independent state directory.

Documentation was checked against official sources; context7 and Firecrawl were unavailable. Still required before a packaged release: owner-authorized enrollment and remote access, live HTTPS/Serve compatibility, live naming conflicts and restart identity continuity, signed binary distribution and updates, and live Windows/Linux/macOS lifecycle behavior. Mocked regression coverage is separate from these live checks. No claim of those checks passing follows from this unauthenticated trial.
