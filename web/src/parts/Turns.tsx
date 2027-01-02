// Turns of a recording, as text. The owner's own words are searched; somebody else's never are.
import { forwardRef, type ReactNode } from "react";

export interface TurnLine {
  at: string | null;
  speaker: string | null;
  owner: boolean;
  text: string;
}

export const Turn = forwardRef<HTMLLIElement, { turn: TurnLine; here: boolean; children?: ReactNode }>(function Turn({ turn, here, children }, ref) {
  return (
    <li ref={ref} className={here ? "turn here" : "turn"} tabIndex={here ? -1 : undefined} aria-current={here ? "location" : undefined}>
      <span className="turn-meta soft">
        {turn.at && <span className="turn-at">{turn.at}</span>}
        <span className="turn-who">{turn.owner ? "You" : `${turn.speaker ?? "Somebody else"}, not searched`}</span>
      </span>
      <span className="turn-text">{turn.text}</span>
      {children}
    </li>
  );
});

/** Nobody held these: there are no words to look up. What is known from them still shows. */
const AWAY: Readonly<Record<string, string>> = {
  "its recording cannot be found": "Its recording is not in the twin.",
  "its original cannot be found": "The piece it was copied from is not in the twin.",
};
/** "may be private" → "Held: may be private." */
export const heldSays = (reason: string): string => AWAY[reason] ?? `Held: ${reason.replace(/\.$/, "")}.`;

/** The date part of an ISO time, as it is: nothing is made up about the hour. */
export const day = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : "");
