// Settings, You: the sides of one life, and how the cards about how you sound are shown.
import { useEffect, useState } from "react";

import { ApiError, get, send, type SidesView, type VoiceStyle } from "../../api.ts";
import { Tabs } from "../../parts/Tabs.tsx";
import { ToneRules } from "../../parts/ToneRules.tsx";

export function You() {
  return (
    <div className="set-cols">
      <YourSides />
      <CardsShown />
    </div>
  );
}

/** The sides of one life, as rows of a name and its tone (so-17). A read that fails leaves the rest of the settings alone. */
function YourSides() {
  const [view, setView] = useState<SidesView | null>(null);
  useEffect(() => {
    let live = true;
    get<SidesView>("/api/sides")
      .then((found) => live && setView(found))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return (
    <section aria-labelledby="your-sides">
      <h2 id="your-sides">Your sides</h2>
      <small className="soft">Skills cross between them. Pieces only with your yes.</small>
      {view && view.sides.length === 0 && <p className="todo">No side yet. Work, a hobby and private life can each be one.</p>}
      {view && view.sides.length > 0 && (
        <ul className="rws">
          {view.sides.map((side) => (
            <li key={side.id} className="rw">
              <span>
                <b>{side.name}</b>
                <ToneRules tone={side.tone} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {view && view.waiting > 0 && <p className="waits">{`${view.waiting} ${view.waiting === 1 ? "piece waits" : "pieces wait"} for a side.`}</p>}
      <p>
        <a className="mo-link" href="#/sides">
          Change your sides
        </a>
      </p>
    </section>
  );
}

const STYLES: { style: VoiceStyle; title: string; says: string }[] = [
  { style: "hand", title: "Hand of cards", says: "Two cards in your hand. Keep the one that is you." },
  { style: "both", title: "Both on one card", says: "Both versions on one card. Pick the one that is you." },
  { style: "one", title: "One card yes or no", says: "One version at a time. Say whether it sounds like you." },
  { style: "mix", title: "Mix it up", says: "A different way each round." },
];

/** How cards are shown (vt-06). Only there when there are cards; a change counts from the next round. */
function CardsShown() {
  const [style, setStyle] = useState<VoiceStyle | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const [now, earlier] = await Promise.all([
        get<{ round: unknown; waiting: number }>("/api/voice/round"),
        get<{ items: unknown[] }>("/api/voice/earlier"),
      ]);
      if (now.round === null && now.waiting === 0 && earlier.items.length === 0) return;
      const found = await get<{ style: VoiceStyle }>("/api/voice/style");
      if (live) setStyle(found.style);
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!style) return null;
  const choose = async (next: VoiceStyle) => {
    if (next === style) return;
    try {
      const saved = await send<{ style: VoiceStyle }>("PUT", "/api/voice/style", { style: next });
      setStyle(saved.style);
      setSaid("Saved. It counts from the next round.");
    } catch (error) {
      setSaid(error instanceof ApiError ? error.message : "It could not be saved. Try again.");
    }
  };
  return (
    <section aria-labelledby="cards-shown">
      <h2 id="cards-shown">How cards are shown</h2>
      <small className="soft">For the cards about how you sound. A round in progress keeps its way.</small>
      <Tabs
        label="How cards are shown"
        tabs={STYLES.map((o) => ({ id: o.style, label: o.title, hint: o.says, mark: style === o.style && <span className="chip ok">In use</span> }))}
        on={style}
        onPick={(id) => void choose(id)}
      />
      {said && <p role="status">{said}</p>}
    </section>
  );
}
