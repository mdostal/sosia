import { useEffect } from "react";

/**
 * After a paper was held, a screen is read again, and the button that had the focus may go with what the paper gave.
 * The screen's heading then has it, and not nothing. `again`: how often it was read again; `read`: what was read.
 */
export function useFocusKept(again: number, read: unknown, heading: () => HTMLElement | null): void {
  useEffect(() => {
    if (again > 0 && (!document.activeElement || document.activeElement === document.body)) heading()?.focus();
  }, [read]); // eslint-disable-line react-hooks/exhaustive-deps
}
