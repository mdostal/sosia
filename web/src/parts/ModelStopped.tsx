// One line on Home and Talk while the chosen model is on this computer and
// does not run (PANT-4402), so nobody asks into a wait. It asks the server
// whether it runs, never the model a question, and asks again when the window
// comes back to the front or `again` changes. Unknown is never "no": when the
// server cannot say, or the model is online, nothing is shown.
import { useEffect, useState } from "react";

import { get } from "../api.ts";

export function ModelStopped({ again = 0 }: { again?: number }) {
  const [stopped, setStopped] = useState(false);
  useEffect(() => {
    let live = true;
    const look = () =>
      get<{ chosen: boolean; running: boolean | null }>("/api/model/state")
        .then((state) => live && setStopped(state.chosen && state.running === false))
        .catch(() => live && setStopped(false));
    void look();
    const back = () => document.visibilityState === "visible" && void look();
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [again]);
  if (!stopped) return null;
  return (
    <p className="model-stopped mo-appear" role="status">
      Your model is not running, so answers wait.{" "}
      <a className="mo-link" href="#/settings#who">
        Settings
      </a>
    </p>
  );
}
