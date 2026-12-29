// A draft for one side, checked (story ap-12, 2-work.html "Work together").
// The links are always checked: a name, a number or a claim about the owner
// needs one, a joke or a story does not. The tone is checked against the
// side's own rules, unless the owner says "I mean it". Sosia never changes the
// draft and never sends it: the owner copies it and sends it themselves.
import { useEffect, useRef, useState } from "react";

import { ApiError, checkDraft, type DraftCheck as Checked, type Remark } from "../api.ts";
import { withoutLinks } from "./Claim.tsx";

const READING: Record<string, string> = {
  no_model: "No model is chosen, so only the plain rules were checked.",
  no_rules: "This side has no tone rules yet. You can write them under Sides.",
  failed: "The model could not read the draft, so only the plain rules were checked.",
};

export function DraftCheck({ text, side, sideName, onSessionEnded, atOnce = false }: { text: string; side: number | null; sideName: string | null; onSessionEnded: () => void; atOnce?: boolean }) {
  const [result, setResult] = useState<Checked | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const check = async (meanIt: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      setResult(await checkDraft({ text, ...(side === null ? {} : { side }), ...(meanIt ? { meanIt } : {}) }));
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setProblem(error instanceof ApiError ? error.message : "Sosia could not reach its server. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  const started = useRef(false);
  useEffect(() => {
    if (atOnce && !started.current) {
      started.current = true;
      void check(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atOnce]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(withoutLinks(text).trim());
      setCopied(true);
    } catch {
      setProblem("The browser did not let Sosia copy. Select the words and copy them yourself.");
    }
  };

  const tone = result?.tone;
  const held = result?.claims.filter((claim) => !claim.good) ?? [];
  return (
    <section className="draft-check" aria-label="Check the draft">
      <p className="draft-actions">
        <button type="button" className="btn mo-press" disabled={busy} onClick={() => void check(false)}>
          {result ? "Check it again" : "Check it"}
        </button>
        <button type="button" className="btn btn-twin mo-press" onClick={() => void copy()}>
          Copy the message
        </button>
        <small className="soft">Nothing is sent by itself.</small>
      </p>
      {busy && <p role="status">Checking…</p>}
      {copied && <p role="status">Copied. Send it yourself, where you want.</p>}
      {problem && (
        <p role="alert" className="talk-error">
          {problem}
        </p>
      )}
      {result && tone && (
        <div className="draft-result" role="status">
          {tone.meantIt ? (
            <p>You mean it: the tone is not checked for this draft. The links still are.</p>
          ) : tone.passed ? (
            <p>The tone fits{sideName ? ` ${sideName}` : ""}.</p>
          ) : (
            <>
              <p>
                {tone.remarks.length === 1 ? "One thing does not fit" : `${tone.remarks.length} things do not fit`}
                {sideName ? ` ${sideName}` : ""}. The draft is unchanged.
              </p>
              <ol className="draft-remarks" aria-label="What does not fit">
                {tone.remarks.map((remark, i) => (
                  <RemarkLine key={i} remark={remark} />
                ))}
              </ol>
              {tone.more > 0 && <p className="soft">{tone.more === 1 ? "One more thing" : `${tone.more} more things`} too, after these.</p>}
              <button type="button" className="btn mo-press" disabled={busy} onClick={() => void check(true)}>
                I mean it
              </button>
            </>
          )}
          {READING[tone.reading] && <p className="soft">{READING[tone.reading]}</p>}
          {held.length > 0 && (
            <ul className="draft-held" aria-label="Held: not backed by your twin">
              {held.map((claim, i) => (
                <li key={i}>
                  <span aria-hidden="true">†</span>
                  {withoutLinks(claim.text).trim()}
                  <span aria-hidden="true">†</span> <span className="soft">— {claim.why}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function RemarkLine({ remark }: { remark: Remark }) {
  return (
    <li>
      {remark.sentence && <q>{withoutLinks(remark.sentence).trim()}</q>} <span>{remark.why}</span>
    </li>
  );
}

/** A draft the owner wrote somewhere else, pasted here. Works with no model: then only the plain rules run. */
export function PasteDraft({ sides, onSessionEnded }: { sides: Array<{ id: number; name: string }>; onSessionEnded: () => void }) {
  const [text, setText] = useState("");
  const [side, setSide] = useState<number | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  return (
    <details className="draft-paste">
      <summary>Check a draft you wrote</summary>
      <form
        aria-label="Check a draft you wrote"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) setShown(text);
        }}
      >
        <textarea aria-label="Your draft" value={text} maxLength={20000} rows={5} onChange={(event) => setText(event.target.value)} />
        {sides.length > 0 && (
          <p className="talk-side">
            <label htmlFor="paste-side">For</label>
            <select id="paste-side" value={side === null ? "" : String(side)} onChange={(event) => setSide(event.target.value === "" ? null : Number(event.target.value))}>
              <option value="">No side</option>
              {sides.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </p>
        )}
        <button type="submit" className="btn mo-press">
          Check this draft
        </button>
      </form>
      {shown !== null && <DraftCheck key={`${side}:${shown}`} text={shown} side={side} sideName={sides.find((s) => s.id === side)?.name ?? null} onSessionEnded={onSessionEnded} atOnce />}
    </details>
  );
}
