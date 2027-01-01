// Settings: "On my other devices" (PANT-4501, PANT-4811).
// Off by default. The tailnet name is Vulcan's front door's; Sosia runs no Tailscale of its own
// and only says yes or no to paired devices coming through it.
import { useEffect, useState } from "react";

import { ApiError, get, send } from "../api.ts";
import { QrCode } from "./QrCode.tsx";

export interface PairedDevice {
  id: string;
  name: string;
  pairedAt: string;
  lastSeenAt: string | null;
}

export interface DevicesView {
  /** The owner's yes to paired devices over the tailnet. */
  enabled: boolean;
  /** The tailnet address while the front door has it up and the owner said yes. */
  address: string | null;
  /** What Vulcan's front door says about Sosia's tailnet name; null when no front door runs. */
  tailnet: { state: string; message: string | null } | null;
  /** Sosia's local name, when it has one. */
  name: string | null;
  /** The command that turns the tailnet name on in Vulcan. */
  command: string | null;
  /** What an earlier Sosia set up for the tailnet itself, until the owner takes it down. */
  old: { mode: "node" | "host"; commandOff: string | null } | null;
  devices: PairedDevice[];
  pairing: { expiresAt: string } | null;
}

/** The front door's states, in plain words, for when it sends no message of its own. */
const STATE_WORDS: Record<string, string> = {
  off: "The tailnet name is off in Vulcan.",
  starting: "Vulcan is putting Sosia on your tailnet. This can take a moment.",
  checking: "Vulcan is checking Sosia's tailnet name.",
  ready: "Sosia is on your tailnet.",
  no_helper: "Vulcan is missing the part that puts apps on your tailnet. Update Vulcan.",
  not_supported: "This Vulcan cannot put apps on your tailnet yet. Update Vulcan.",
  not_on_windows: "Tailnet names do not work on Windows yet.",
  unsafe: "Vulcan stopped Sosia's tailnet name because it was not safe. Look in Vulcan.",
  error: "Vulcan could not put Sosia on your tailnet. Look in Vulcan.",
};

export function OtherDevices() {
  const [view, setView] = useState<DevicesView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"off" | "old" | null>(null);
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

  const act = async (run: () => Promise<DevicesView>, failed: string) => {
    setBusy(true);
    setError("");
    try {
      setView(await run());
      setConfirm(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : failed);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (next: "on" | "off") =>
    act(async () => {
      const updated = await send<DevicesView>("POST", next === "on" ? "/api/devices/enable" : "/api/devices/disable");
      if (next === "off") setCode(null);
      return updated;
    }, "Could not change this setting.");

  const look = () => act(() => get<DevicesView>("/api/devices"), "Could not ask Vulcan.");

  const forgetOld = () => act(() => send<DevicesView>("DELETE", "/api/devices/old"), "Could not remove the old setup.");

  const issueCode = async () => {
    setBusy(true);
    setError("");
    try {
      setCode(await send<{ code: string; expiresAt: string }>("POST", "/api/devices/code"));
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

  const door = view.tailnet;
  const doorWords = door ? (door.message ?? STATE_WORDS[door.state] ?? STATE_WORDS.error) : null;

  return (
    <section aria-labelledby="other-devices">
      <h2 id="other-devices">On my other devices</h2>
      <p className="soft">
        Open your twin from your phone or another computer on your Tailscale network. Vulcan gives Sosia its name there; Sosia stays on this computer and never opens itself to the public internet. Each device still needs pairing here.
      </p>

      {view.old && (
        <div className="mo-appear" role="status">
          <h3>Sosia’s old tailnet setup</h3>
          {view.old.mode === "node" ? (
            <p>
              An earlier Sosia added its own device named <strong>sosia</strong> to your Tailscale network. Sosia no longer starts it. Remove that device in the Tailscale admin console, under Machines, then remove its leftover settings here. If its tailscaled program still runs, stop it or restart the computer.
            </p>
          ) : (
            <>
              <p>An earlier Sosia served itself with this computer’s Tailscale. Run this on this computer to take that entry out of Tailscale, then remove the note here:</p>
              {view.old.commandOff && (
                <p>
                  <code>{view.old.commandOff}</code>
                </p>
              )}
            </>
          )}
          {confirm !== "old" ? (
            <p>
              <button type="button" className="text-button" disabled={busy} onClick={() => setConfirm("old")}>
                Remove the old setup
              </button>
            </p>
          ) : (
            <div className="row">
              <button type="button" className="btn mo-press" disabled={busy} onClick={forgetOld}>
                {view.old.mode === "node" ? "Remove its settings" : "Remove the note"}
              </button>
              <button type="button" className="text-button" disabled={busy} onClick={() => setConfirm(null)}>
                Cancel
              </button>
            </div>
          )}
        </div>
      )}

      {!view.enabled && (
        <>
          <p className="soft">Access from other devices is off.</p>
          <p>
            <button type="button" className="btn mo-press" disabled={busy} onClick={() => toggle("on")}>
              Let paired devices in
            </button>
          </p>
        </>
      )}

      {view.enabled && (
        <div className="mo-appear">
          {doorWords && <p role={door!.state === "ready" ? "status" : "alert"}>{doorWords}</p>}
          {!view.address && view.command && (
            <>
              <p>{door ? "To give Sosia its tailnet name, run this in a terminal:" : "Sosia gets its tailnet name from Vulcan. With Vulcan installed and Tailscale signed in, run this in a terminal:"}</p>
              <p>
                <code>{view.command}</code>
              </p>
              <p>
                <button type="button" className="text-button" disabled={busy} onClick={look}>
                  Look again
                </button>
              </p>
            </>
          )}
          {!view.address && !view.command && <p className="soft">Sosia has no local name on this computer, so Vulcan cannot give it a tailnet name.</p>}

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
                        <input aria-label="Device name" value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} required />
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
              <p>Sosia stops answering your other devices at once. The tailnet name stays in Vulcan until you turn it off there.</p>
              <div className="row">
                <button type="button" className="btn mo-press" disabled={busy} onClick={() => toggle("off")}>
                  Turn it off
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
