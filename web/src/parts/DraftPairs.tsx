import { useCallback, useEffect, useState } from "react";

import { get, send, type WhatGoes } from "../api.ts";
import { DamagedCopies, damagedIn } from "./DamagedCopies.tsx";
import { DAMAGED_COPY } from "./states.ts";

type Pair = { id: string; neighbour: string; draft: string; approved: string; state: "ask" | "own" | "held"; link: string; model: string; side: string };

export function DraftPairs({ ended }: { ended: (error: unknown) => string }) {
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [forgetting, setForgetting] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [damaged, setDamaged] = useState<string[] | null>(null);
  const load = useCallback(async () => {
    const view = await get<{ pairs: Pair[] }>("/api/neighbour-drafts");
    setPairs(view.pairs);
  }, []);
  useEffect(() => { void load().catch(error => setError(ended(error))); }, [load, ended]);

  const change = async (id: string, decision: "yes" | "no" | "forget", leave?: string[]) => {
    setBusy(true);
    setError("");
    setMessage("");
    setDamaged(null);
    try {
      // Without the damaged copies the owner was told of: only the forget route takes that word.
      const left = leave && (await send<{ goes: WhatGoes }>("POST", "/api/forget", { link: `sosia:draft/${id}`, leave })).goes.copiesLeft;
      if (!leave) await send(decision === "forget" ? "DELETE" : "POST", `/api/neighbour-drafts/${encodeURIComponent(id)}`, decision === "forget" ? undefined : { decision });
      setForgetting(null);
      await load();
      setMessage(decision === "forget" ? `The pair was forgotten.${left?.length ? ` ${DAMAGED_COPY.left(left)}` : ""}` : decision === "yes" ? "You allowed learning from this edit." : "This edit is held out of learning.");
    } catch (error) {
      const files = damagedIn(error);
      if (files) return setDamaged(files);
      setError(ended(error));
    } finally {
      setBusy(false);
    }
  };

  return <section aria-labelledby="neighbour-drafts">
    <h2 id="neighbour-drafts">Draft edits from neighbours</h2>
    <p>A neighbour can report words you approved there. Sosia still needs your separate yes to learn from the edit.</p>
    {pairs === null && !error && <p role="status">Opening draft edits…</p>}
    {pairs?.length === 0 && <p className="soft">No draft edits waiting.</p>}
    {pairs?.map(pair => <article key={pair.id} aria-label={`Draft edit from ${pair.neighbour}`}>
      <h3>{pair.neighbour}</h3>
      <p>{pair.neighbour} reports that you approved these words.</p>
      <h4>Draft</h4>
      <p className="draft-words">{pair.draft}</p>
      <h4>Reported approved words</h4>
      <p className="draft-words">{pair.approved}</p>
      {pair.link && <p>Source: {pair.link}</p>}
      {pair.model && <p>Model: {pair.model}</p>}
      {pair.side && <p>Side: {pair.side}</p>}
      <p>{pair.state === "ask" ? "Waiting for your permission to learn from this edit." : pair.state === "own" ? "You allowed learning from this edit." : "Held out of learning."}</p>
      <div className="rw-do">
        {pair.state !== "own" && <button className="btn mo-press" disabled={busy} onClick={() => void change(pair.id, "yes")}>Yes, learn from this edit</button>}
        {pair.state !== "held" && <button className="btn mo-press" disabled={busy} onClick={() => void change(pair.id, "no")}>No, hold it out</button>}
        <button className="btn mo-press" disabled={busy} onClick={() => { setDamaged(null); setForgetting(pair.id); }}>Forget this pair</button>
      </div>
      {forgetting === pair.id && <div>
        <p>Forget this pair and its copies in accessible backups in your Sosia folder? Copies elsewhere need removing separately. A model already trained on this edit needs retraining to remove its influence.</p>
        <button className="btn mo-press" disabled={busy} onClick={() => void change(pair.id, "forget")}>Forget this pair for good</button>
        <button className="btn mo-press" disabled={busy} onClick={() => { setForgetting(null); setDamaged(null); }}>Keep it</button>
        {damaged && <DamagedCopies files={damaged} busy={busy} onLeave={() => void change(pair.id, "forget", damaged)} />}
      </div>}
    </article>)}
    {error && <p role="alert">{error}</p>}
    <p role="status">{message}</p>
  </section>;
}
