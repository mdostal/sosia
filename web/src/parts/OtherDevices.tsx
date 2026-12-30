// Settings: "On my other devices" (PANT-4501).
// Off by default. Asks before running any `tailscale` command and says which.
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
  const [confirm, setConfirm] = useState<"on" | "off" | null>(null);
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

  return (
    <section aria-labelledby="other-devices">
      <h2 id="other-devices">On my other devices</h2>
      <p className="soft">
        Open your twin from your phone or another computer on your Tailscale network. Sosia stays on this computer and never opens itself to the public internet.
      </p>

      {ts.state !== "ready" && !view.problem && <p role="status">{ts.message}</p>}

      {view.problem && (
        <p role="alert" className="mo-appear">
          {view.problem}
        </p>
      )}
      {view.problem && view.commandOn && confirm !== "on" && (
        <p>
          <button type="button" className="btn mo-press" disabled={busy} onClick={() => setConfirm("on")}>
            Set it up again
          </button>
        </p>
      )}

      {ts.state === "ready" && !view.enabled && confirm !== "on" && (
        <p>
          <button type="button" className="btn mo-press" disabled={busy} onClick={() => setConfirm("on")}>
            Turn on for my other devices
          </button>
        </p>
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
              {view.commandOff ? (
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
                  {view.commandOff ? "Run this command" : "Turn it off"}
                </button>
                <button type="button" className="text-button" disabled={busy} onClick={() => setConfirm(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mo-appear">
          {error}
        </p>
      )}
    </section>
  );
}
