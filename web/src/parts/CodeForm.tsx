// The code the terminal shows, typed in, for a window that has no key.
import { useId, useState } from "react";

import { ApiError, start } from "../api.ts";

export function CodeForm({ onStarted }: { onStarted: () => void }) {
  const id = useId();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await start(code.trim().toUpperCase());
      onStarted();
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 403 ? "That code is not right. Codes work once; the terminal shows the one for now." : "Sosia did not answer. Is it still running?");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="code-form" onSubmit={submit}>
      <label htmlFor={id}>Code from the terminal</label>
      <div className="row">
        <input id={id} name="code" autoComplete="off" spellCheck={false} placeholder="XXXXX-XXXXX" value={code} onChange={(e) => setCode(e.target.value)} required />
        <button type="submit" className="btn mo-press" disabled={busy}>
          Open it again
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
