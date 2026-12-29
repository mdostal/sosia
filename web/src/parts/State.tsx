// One shared state: what happened, what to do, and maybe a button for it.
import { useId } from "react";

import { Mark } from "./Marks.tsx";
import { STATES, type StateKind, type StateParams } from "./states.ts";

export function State({ kind, onAction, children, ...params }: { kind: StateKind; onAction?: () => void; children?: React.ReactNode } & StateParams) {
  const words = STATES[kind];
  const id = useId();
  const done = params.done ?? 0;
  const total = params.total ?? 0;
  return (
    <section className={`state mo-appear tone-${words.tone}`} aria-labelledby={id}>
      <div className="state-head">
        {words.tone !== "plain" && <Mark tone={words.tone} />}
        <h2 id={id} className="state-title">
          {words.title}
        </h2>
      </div>
      <p className="state-says">{words.says(params)}</p>
      {kind === "import_running" && total > 0 && (
        <progress className="meter" max={total} value={Math.min(done, total)} aria-label="Read so far" />
      )}
      <p className="todo">{words.todo}</p>
      {children}
      {onAction && words.action && (
        <button type="button" className="btn mo-press" onClick={onAction}>
          {words.action}
        </button>
      )}
    </section>
  );
}
