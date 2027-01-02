// Who holds the records can change while a page is open: the switch and the way back (rt-87), here or in another window.
// No page is made again for it, as what is typed or chosen in it would go. A page reads again in place, without "Opening…",
// and what it shows stays when that reading fails. What a copy does not take is switched off with its sentence.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import type { Status } from "./api.ts";

export interface Hands {
  /** Null until the server was asked. */
  mode: Status["mode"] | null;
  /** How often the records changed hands. */
  changes: number;
  /** How often a run ended and left them where they were: nothing in any window changes for it. */
  ends: number;
}
export const NO_HANDS: Hands = { mode: null, changes: 0, ends: 0 };
export const HandsContext = createContext<Hands>(NO_HANDS);

/** Kept by the window. `heard` is told who holds the records, and whether the switch runs; `forget`, that the twin is another. */
export function useHands(): { hands: Hands; heard: (mode: Status["mode"] | null, switching?: boolean) => void; forget: () => void } {
  const [hands, setHands] = useState(NO_HANDS);
  const running = useRef(false);
  const heard = useCallback((mode: Status["mode"] | null, switching = false) => {
    if (switching) return void (running.current = true);
    if (!mode) return;
    const ended = running.current;
    running.current = false;
    setHands((was) => {
      const changed = was.mode !== null && was.mode !== mode;
      if (was.mode === mode && !ended) return was;
      return { mode, changes: was.changes + (changed ? 1 : 0), ends: was.ends + (ended && !changed ? 1 : 0) };
    });
  }, []);
  const forget = useCallback(() => {
    running.current = false;
    setHands(NO_HANDS);
  }, []);
  return { hands, heard, forget };
}

/**
 * `read` reads the page again, quietly. `unread`: the page has nothing to show, as it was opened while the switch ran and
 * could not read the twin: then it also reads when a run ends that changed nothing.
 */
export function useFollow(read: () => void, unread = false): void {
  const { changes, ends } = useContext(HandsContext);
  const now = useRef({ read, unread });
  now.current = { read, unread };
  const seen = useRef({ changes, ends });
  useEffect(() => {
    const was = seen.current;
    if (was.changes === changes && was.ends === ends) return;
    seen.current = { changes, ends };
    if (was.changes !== changes || now.current.unread) now.current.read();
  }, [changes, ends]);
}

/** Whether the twin is a copy: as the window knows it, else as the page read it. */
export function useCopy(read: boolean): boolean {
  const { mode } = useContext(HandsContext);
  return mode ? mode === "mirror" : read;
}
