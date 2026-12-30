// Settings: "On my other devices" (PANT-4501).
// Off by default. A separate node is preferred; host Serve stays an explicit fallback.
import { useEffect, useState } from "react";

import { ApiError, get, send } from "../api.ts";
import { QrCode } from "./QrCode.tsx";

export interface PairedDevice {
  id: string;
  name: string;
  pairedAt: string;
  lastSeenAt: string | null;
}

export type TailscaleView =
  | { state: "missing"; message: string }
  | { state: "signed_out"; message: string }
  | { state: "stuck"; message: string }
  | { state: "ready"; hostname: string; servePort: number };

export interface DevicesView {
  enabled: boolean;
  mode?: "node" | "host";
  node?: {
    state: "stopped" | "starting" | "signed_out" | "ready" | "missing" | "error";
    message?: string;
    authUrl?: string;
    hostname?: string;
    renamed?: boolean;
  };
  address: string | null;
  /** Turned on, but the other devices cannot reach Sosia now: why. */
  problem: string | null;
  devices: PairedDevice[];
  pairing: { expiresAt: string } | null;
  tailscale: TailscaleView;
  commandOn: string | null;
  commandOff: string | null;
}

export function OtherDevices() {
  const [view, setView] = useState<DevicesView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"on" | "off" | "node" | null>(null);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [elsewhere, setElsewhere] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    get<DevicesView>("/api/devices").then(setView, (e: unknown) => setElsewhere(e instanceof ApiError && e.status === 403 ? e.message : ""));
  }, []);

  if (!view) {
    if (!elsewhere) return null;
    return (
      <section aria-labelledby="other-devices">
        <h2 id="other-devices">On my other devices</h2>
        <p className="soft">{elsewhere}</p>
      </section>
    );
  }

  const runToggle = async (next: "on" | "off") => {
    setBusy(true);
    setError("");
    try {
      const updated = await send<DevicesView>("POST", next === "on" ? "/api/devices/enable" : "/api/devices/disable");
      setView(updated);
      setConfirm(null);
      if (next === "off") setCode(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not change this setting.");
      // It may have changed all the same: turning off closes Sosia first, then asks Tailscale.
      setConfirm(null);
      await get<DevicesView>("/api/devices").then(setView, () => undefined);
    } finally {
      setBusy(false);
    }
  };

  const runNode = async (action: "start" | "complete") => {
    setBusy(true);
    setError("");
    try {
      let updated = action === "start"
        ? await send<DevicesView>("POST", "/api/devices/node/start", { consent: true })
        : await get<DevicesView>("/api/devices");
      // Keep enrollment state even if enabling HTTPS fails, so retry and stop
      // still target the active private node rather than the old consent screen.
      setView(updated);
      setConfirm(null);
      if (updated.node?.state === "ready") {
        updated = await send<DevicesView>("POST", "/api/devices/node/enable");
        setView(updated);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not connect Sosia to Tailscale. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const issueCode = async () => {
    setBusy(true);
    setError("");
    try {
      const issued = await send<{ code: string; expiresAt: string }>("POST", "/api/devices/code");
      setCode(issued);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not make a pairing code.");
    } finally {
      setBusy(false);
    }
  };

  const saveRename = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!renaming) return;
    setBusy(true);
    setError("");
    try {
      const { device } = await send<{ device: PairedDevice }>("PUT", `/api/devices/${encodeURIComponent(renaming.id)}`, { name: renaming.name });
      setView((prev) => (prev ? { ...prev, devices: prev.devices.map((d) => (d.id === device.id ? device : d)) } : prev));
      setRenaming(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not rename that device.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      await send<{ removed: boolean }>("DELETE", `/api/devices/${encodeURIComponent(id)}`);
      setView((prev) => (prev ? { ...prev, devices: prev.devices.filter((d) => d.id !== id) } : prev));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not remove that device.");
    } finally {
      setBusy(false);
    }
  };

  const copyAddress = async () => {
    if (!view.address) return;
    try {
      await navigator.clipboard.writeText(view.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable in some browsers.
    }
  };

  const ts = view.tailscale;
  const node = view.node;
  const onNode = view.enabled && view.mode === "node";
  const nodePending = view.enabled ? onNode && (node?.state === "starting" || node?.state === "signed_out") : node?.state === "starting" || node?.state === "signed_out" || node?.state === "ready";

  return (
    <section aria-labelledby="other-devices">
      <h2 id="other-devices">On my other devices</h2>
      <p className="soft">
        Open your twin from your phone or another computer on your Tailscale network. Sosia stays on this computer and never opens itself to the public internet.
      </p>

      {!view.enabled && <p className="soft">Access from other devices is off.</p>}

      {view.problem && (
        <p role="alert" className="mo-appear">
          {view.problem}
        </p>
      )}
      {view.problem && onNode && !nodePending && (
        <p>
          <button type="button" className="btn mo-press" disabled={busy} onClick={() => runNode("start")}>
            Set it up again
          </button>
        </p>
      )}
      {view.problem && !onNode && view.commandOn && confirm !== "on" && (
        <p>
          <button type="button" className="btn mo-press" disabled={busy} onClick={() => setConfirm("on")}>
            Set it up again
          </button>
        </p>
      )}

      {!view.enabled && !nodePending && confirm !== "node" && (
        <p>
          <button type="button" className="btn mo-press" disabled={busy} onClick={() => setConfirm("node")}>
            Give Sosia its own address
          </button>
        </p>
      )}

      {confirm === "node" && (
        <div className="mo-appear">
          <h3>Sosia’s own place on your Tailscale network</h3>
          <p>Sosia will add a separate device named <strong>sosia</strong> to your Tailscale network, with its own private connection settings. You sign in to Tailscale once to approve it. This does not change this computer’s Tailscale connection.</p>
          <p>If the name is already taken, Tailscale may give it another name. We will show the actual address here.</p>
          <div className="row">
            <button type="button" className="btn mo-press" disabled={busy} onClick={() => runNode("start")}>Add Sosia to my Tailscale network</button>
            <button type="button" className="text-button" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
          </div>
        </div>
      )}

      {node?.message && <p role={node.state === "error" ? "alert" : "status"}>{node.message}</p>}
      {nodePending && (
        <div className="mo-appear">
          <p role="status">{node?.state === "ready" ? "Sosia is signed in. Finish connecting to open it on your other devices." : node?.state === "starting" ? "Sosia is connecting to Tailscale. This can take a moment." : "Sign in to Tailscale to approve Sosia, then come back here."}</p>
          {node?.authUrl && <p><a href={node.authUrl} target="_blank" rel="noreferrer">Sign in to Tailscale (opens a new tab)</a></p>}
          <div className="row">
            <button type="button" className="btn mo-press" disabled={busy} onClick={() => runNode("complete")}>{node?.state === "ready" ? "Finish connecting" : node?.state === "starting" ? "Look again" : "I’ve signed in"}</button>
            {!view.enabled && <button type="button" className="text-button" disabled={busy} onClick={() => runToggle("off")}>Cancel setup</button>}
          </div>
        </div>
      )}

      {!view.enabled && node?.state === "error" && (
        <p><button type="button" className="text-button" disabled={busy} onClick={() => runToggle("off")}>Cancel setup</button></p>
      )}

      {!view.enabled && !nodePending && confirm !== "node" && (
        <div>
          <h3>Use this computer’s address instead</h3>
          <p className="soft">This fallback uses the computer’s existing Tailscale connection and an HTTPS port.</p>
          {ts.state !== "ready" && <p role="status">{ts.message}</p>}
          {ts.state === "ready" && confirm !== "on" && <p><button type="button" className="text-button" disabled={busy} onClick={() => setConfirm("on")}>Use this computer’s address</button></p>}
        </div>
      )}

      {confirm === "on" && view.commandOn && (
        <div className="mo-appear">
          <p>Sosia will run this command to put HTTPS in front of your twin on your tailnet only:</p>
          <p>
            <code>{view.commandOn}</code>
          </p>
          <div className="row">
            <button type="button" className="btn mo-press" disabled={busy} onClick={() => runToggle("on")}>
              Run this command
            </button>
            <button type="button" className="text-button" disabled={busy} onClick={() => setConfirm(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {view.enabled && (
        <div className="mo-appear">
          {view.address && (
            <>
          {onNode && node?.renamed && <p role="status">Tailscale assigned Sosia a different name: <strong>{node.hostname}</strong>. Use the address below.</p>}
          <p>
            Address: <code>{view.address}</code>{" "}
            <button type="button" className="text-button" onClick={copyAddress}>
              {copied ? "Copied" : "Copy"}
            </button>
          </p>
          <p>
            <QrCode value={view.address} label={`QR code for ${view.address}`} />
          </p>
          <p className="soft">Does it not open there? In Tailscale on that device, turn on “Use Tailscale DNS settings”. The name only leads here with it.</p>

          <p>
            <button type="button" className="btn mo-press" disabled={busy} onClick={issueCode}>
              Pair a device
            </button>
          </p>
            </>
          )}

          {code && (
            <div className="mo-appear" role="status">
              <p>
                Pairing code: <strong><code>{code.code}</code></strong>
              </p>
              <p className="soft">Type this code on your other device. It works once and expires in a few minutes.</p>
            </div>
          )}

          {view.devices.length > 0 && (
            <div>
              <h3>Paired devices</h3>
              <ul>
                {view.devices.map((d) => (
                  <li key={d.id}>
                    {renaming?.id === d.id ? (
                      <form className="row" onSubmit={saveRename}>
                        <input
                          aria-label="Device name"
                          value={renaming.name}
                          onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
                          required
                        />
                        <button type="submit" className="btn mo-press" disabled={busy}>
                          Save
                        </button>
                        <button type="button" className="text-button" onClick={() => setRenaming(null)}>
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <div className="row">
                        <span>
                          {d.name} <span className="soft">{d.lastSeenAt ? `last here ${new Date(d.lastSeenAt).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })}` : "not here yet"}</span>
                        </span>
                        <button type="button" className="text-button" disabled={busy} onClick={() => setRenaming({ id: d.id, name: d.name })}>
                          Rename
                        </button>
                        <button type="button" className="text-button" disabled={busy} onClick={() => remove(d.id)}>
                          Remove
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {confirm !== "off" ? (
            <p>
              <button type="button" className="text-button" disabled={busy} onClick={() => setConfirm("off")}>
                Turn off
              </button>
            </p>
          ) : (
            <div className="mo-appear">
              {onNode ? <p>Turn off Sosia’s separate connection? Your computer’s Tailscale connection stays as it is.</p> : view.commandOff ? (
                <>
                  <p>Sosia will run this command to close tailnet access:</p>
                  <p>
                    <code>{view.commandOff}</code>
                  </p>
                </>
              ) : (
                <p>Sosia stops answering your other devices. It has no address of its own in Tailscale to take away.</p>
              )}
              <div className="row">
                <button type="button" className="btn mo-press" disabled={busy} onClick={() => runToggle("off")}>
                  {onNode ? "Turn off Sosia’s connection" : view.commandOff ? "Run this command" : "Turn it off"}
                </button>
                <button type="button" className="text-button" disabled={busy} onClick={() => setConfirm(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {busy && <p role="status">Working…</p>}

      {error && (
        <p role="alert" className="mo-appear">
          {error}
        </p>
      )}
    </section>
  );
}
