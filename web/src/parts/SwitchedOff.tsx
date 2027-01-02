// Under a form that writes into the twin, while the twin is a copy (rt-87): its button is off, and what was typed stays.
import { SWITCHED_OFF, SWITCHED_OFF_HERE } from "./states.ts";

export function SwitchedOff({ id, off, field = true }: { id?: string; off: boolean; /** False where there is nothing to type. */ field?: boolean }) {
  return off ? (
    <p id={id} className="soft sm switched-off">
      {field ? SWITCHED_OFF : SWITCHED_OFF_HERE}
    </p>
  ) : null;
}
