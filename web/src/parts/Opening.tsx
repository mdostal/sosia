// The opening film (`opening` in .pHive/brand/motion.yaml): drawn live by the
// brand's film.js, once, on the very first start, and again from Settings.
// Skip has the focus from the first frame; any key or press ends it at once on
// the logo. With less motion it is never played.
import "../../../.pHive/brand/logo/film/shapes.js";
import "../../../.pHive/brand/logo/film/film.js";

import { useLayoutEffect, useRef } from "react";

interface Film {
  render: (seconds: number) => void;
  duration: number;
}
declare global {
  interface Window {
    SosiaFilm?: (svg: SVGSVGElement, shapes: unknown, options: { film: string; dark: boolean; aspect: number }) => Film;
    SOSIA_SHAPES?: unknown;
  }
}

/** Less motion: the switch in Settings (<html data-motion>) first, then the computer's own setting. */
export function lessMotion(root: HTMLElement = document.documentElement): boolean {
  if (root.dataset.motion === "reduce") return true;
  if (root.dataset.motion === "full") return false;
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const darkNow = (root: HTMLElement = document.documentElement): boolean =>
  root.dataset.theme === "dark" || (root.dataset.theme !== "light" && typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches);

/** Plays the film over the window and calls onDone once: at its end, on Skip, a key or a press. */
export function Opening({ onDone }: { onDone: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const skip = useRef<HTMLButtonElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const stop = useRef<() => void>(() => undefined);

  // Before the first paint, not after: Skip has the focus and a key or press
  // ends the film from the first frame, even on a busy computer (PANT-4121).
  useLayoutEffect(() => {
    let ended = false;
    let frame = 0;
    let film: Film | null = null;
    const end = () => {
      if (ended) return;
      ended = true;
      cancelAnimationFrame(frame);
      // The last frame is the logo.
      if (film) film.render(film.duration);
      window.removeEventListener("keydown", onKey, true);
      done.current();
    };
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      end();
    };
    stop.current = end;
    skip.current?.focus();
    window.addEventListener("keydown", onKey, true);
    const el = svg.current;
    if (lessMotion() || !el || !window.SosiaFilm || !window.SOSIA_SHAPES) {
      end();
      return () => window.removeEventListener("keydown", onKey, true);
    }
    const box = el.getBoundingClientRect();
    film = window.SosiaFilm(el, window.SOSIA_SHAPES, { film: "A", dark: darkNow(), aspect: box.height > 0 ? box.width / box.height : 1 });
    const start = performance.now();
    const tick = (now: number) => {
      if (ended || !film) return;
      const t = (now - start) / 1000;
      if (t >= film.duration) return end();
      film.render(t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      ended = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  return (
    <div className="opening" role="region" aria-label="The opening" onPointerDown={() => stop.current()}>
      <svg ref={svg} className="opening-film" aria-hidden="true" preserveAspectRatio="xMidYMid meet" />
      <button ref={skip} type="button" className="btn opening-skip" onClick={() => stop.current()}>
        Skip
      </button>
    </div>
  );
}
