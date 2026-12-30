// The code the terminal shows, typed in, for a window that has no key.
import { useId, useState } from "react";

import { ApiError, start } from "../api.ts";

/** A code Sosia refused is told apart from a Sosia that did not answer at all. */
function refusal(failure: unknown): string {
  if (!(failure instanceof ApiError)) return "Sosia did not answer. Is it still running?";
  if (failure.status >= 400 && failure.status < 500) return "That code does not work, or was used already. Each code works once; for a new one, start Sosia again with sosia app.";
  return failure.message;
}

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
      setError(refusal(failure));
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
