// The code the terminal shows (local), or the pairing code from the owner's computer (other device).
import { useId, useState } from "react";

import { ApiError, isRemoteOrigin, pairDevice, start } from "../api.ts";

/** A code Sosia refused is told apart from a Sosia that did not answer at all. */
function refusal(failure: unknown, remote: boolean): string {
  if (!(failure instanceof ApiError)) return "Sosia did not answer. Is it still running?";
  if (failure.status >= 400 && failure.status < 500) {
    return remote
      ? "That pairing code is wrong, expired, or was used already. Ask for a new code in Settings on your computer."
      : "That code does not work, or was used already. Each code works once; for a new one, start Sosia again with sosia app.";
  }
  return failure.message;
}

export function CodeForm({ onStarted }: { onStarted: () => void }) {
  const id = useId();
  const nameId = useId();
  const remote = isRemoteOrigin();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (remote) {
        await pairDevice(code.trim().toUpperCase(), name);
      } else {
        await start(code.trim().toUpperCase());
      }
      onStarted();
    } catch (failure) {
      setError(refusal(failure, remote));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="code-form" onSubmit={submit}>
      {remote && (
        <>
          <label htmlFor={nameId}>Name for this device</label>
          <input id={nameId} name="device-name" autoComplete="off" placeholder="My phone" value={name} onChange={(e) => setName(e.target.value)} />
        </>
      )}
      <label htmlFor={id}>{remote ? "Pairing code from your computer" : "Code from the terminal"}</label>
      <div className="row">
        <input id={id} name="code" autoComplete="off" spellCheck={false} placeholder={remote ? "XXXX-XXXX" : "XXXXX-XXXXX"} value={code} onChange={(e) => setCode(e.target.value)} required />
        <button type="submit" className="btn mo-press" disabled={busy}>
          {remote ? "Pair this device" : "Open it again"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mo-appear">
          {error}
        </p>
      )}
    </form>
  );
}
