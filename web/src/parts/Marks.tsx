// The marks next to a fact: fine, a question, stopped, held. A shape and a word, never colour alone.
import type { Tone } from "./states.ts";

const WORDS: Record<Exclude<Tone, "plain">, string> = { ok: "Done", ask: "Not known yet", no: "Stopped", held: "Held" };

export function Shape({ tone }: { tone: Exclude<Tone, "plain"> }) {
  return (
    <svg className="mark-shape" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      {tone === "ok" && <path d="M3 8.5l3 3 7-7" />}
      {tone === "ask" && <path d="M5.5 6a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V11M8 13.2v.3" />}
      {tone === "no" && <path d="M4 4l8 8M12 4l-8 8" />}
      {tone === "held" && <rect x="3" y="3" width="10" height="10" rx="2" />}
    </svg>
  );
}

export function Mark({ tone, children }: { tone: Exclude<Tone, "plain">; children?: string }) {
  return (
    <span className={`mark ${tone}`}>
      <Shape tone={tone} />
      {children ?? WORDS[tone]}
    </span>
  );
}
