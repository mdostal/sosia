// A hand of two cards (card-throw, card-swap, card-back, card-later in .pHive/brand/motion.yaml).
// The front card follows the pointer 1:1 and turns --mo-tilt at most; let go past --mo-commit, or
// flicked faster than --mo-flick, it commits to a way. Which way means what is the screen's to say;
// the deck only moves. Saving comes first: a committed card is held where it was let go until the
// screen calls letGo (saved) or home (not saved). With less motion nothing flies: cards only fade.
// How Settings shows cards (vt-06) and the twin's own cards (vt-23) use this same part. In a hand a
// sideways throw swaps the two cards; on one card (both versions, or one version yes or no) it is an
// answer like up, held until saved (swaps false), and with no card behind. Judging what was taken in (rt-86)
// uses it too, with its own card id and arrows only on the card itself.
import { forwardRef, useCallback, useImperativeHandle, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

import { lessMotion } from "./Opening.tsx";

export type Way = "up" | "down" | "left" | "right";

export interface DeckHandle {
  /** The front card leaves: thrown along a way, or set aside (Later, Neither). Call before the new card renders. */
  letGo(way: Way | "aside"): void;
  /** The new front card comes up from beneath. */
  arrive(): void;
  /** The two cards changed places: the new front comes from where the back one was. */
  swapped(): void;
  /** A card that was undone comes back from the side it left by. */
  comeBack(way: Way | "aside"): void;
  /** Back to rest: a save that failed, or a drag that did not commit. */
  home(): void;
  /** Fades the front card in, for a card that is opened again. */
  appear(): void;
}

interface Props {
  /** What the front card holds. Its strip (where a drag starts on touch) has the class vc-strip. */
  front: ReactNode;
  /** What shows of the card behind: its tab. Null when there is only one card. */
  back: ReactNode | null;
  /** Which side the back card peeks out on: -1 left, 1 right. */
  backSide: -1 | 1;
  /** Whether an edge shows beneath, for the cards still to come. */
  under: boolean;
  /** What a committed drag along each way does; a way left out springs back. */
  ways: Partial<Record<Way, () => void>>;
  /** The word shown on the card while it is dragged a way. */
  badges: Partial<Record<Way, string>>;
  /** A press on the card behind. */
  onBack?: () => void;
  /** A press (not a drag) on the front card. */
  onPress?: () => void;
  /** Keys pressed while focus is inside the card; called before arrow handling. */
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  /** No dragging, while a field is open on the card. */
  still?: boolean;
  /** Whether a sideways throw swaps the two cards (a hand) rather than answers. Default true. */
  swaps?: boolean;
  frontLabel: string;
  frontDescribed: string;
  /** The front card's id. Default vc-card. */
  cardId?: string;
  /** Arrows throw only while the card itself has the focus, not a button on it (judging, rt-86). Default false. */
  keysOnCard?: boolean;
}

const PHONE = "(max-width: 760px)";
const FLY_KEYS = 420;
const AIR_MAX = 2;
/** How far a finger moves before it is a swipe and not a tap, in px. */
const TOUCH_SLOP = 12;

const css = (name: string, fallback: number): number => {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n)) return fallback;
  return raw.endsWith("ms") ? n : raw.endsWith("s") && !raw.endsWith("ms") ? n * 1000 : n;
};
const ease = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const phone = () => typeof matchMedia === "function" && matchMedia(PHONE).matches;
const canAnimate = (el: Element | null): el is HTMLElement => !!el && typeof (el as HTMLElement).animate === "function";

/** Where the back card rests: aside and up, turned a little; with less motion not turned. */
function backPose(side: -1 | 1): string {
  const less = lessMotion();
  const isPhone = phone();
  const aside = isPhone ? (less ? 28 * 0.36 : 10) : 28;
  const up = isPhone ? -44 : -50;
  const turn = less ? 0 : isPhone ? 2 : 3;
  return `translate(${side * aside}px, ${up}px) rotate(${side * turn}deg)`;
}

/** Where a card waits beneath: a little down and smaller. */
function waiting(h: number): string {
  const near = css("--mo-near", 12);
  const down = css("--mo-down", 0.95);
  return `translate(0px, ${near + (h * (1 - down)) / 2}px) scale(${down})`;
}

export const Deck = forwardRef<DeckHandle, Props>(function Deck(props, ref) {
  const { front, back, backSide, under, badges, onBack, still, frontLabel, frontDescribed } = props;
  const card = useRef<HTMLDivElement>(null);
  const behind = useRef<HTMLDivElement>(null);
  const air = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const latest = useRef(props);
  latest.current = props;
  const drag = useRef<{ id: number; x: number; y: number; dx: number; dy: number; on: boolean; low: boolean; touch: boolean; log: { t: number; x: number; y: number }[]; frame: number } | null>(null);
  const moved = useRef(false);

  // The back card rests at its pose, set through the CSSOM (no style attribute: the page's CSP).
  useLayoutEffect(() => {
    const apply = () => {
      if (behind.current) behind.current.style.transform = backPose(backSide);
    };
    apply();
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia(PHONE);
    mq.addEventListener?.("change", apply);
    return () => mq.removeEventListener?.("change", apply);
  }, [backSide, back]);

  const width = () => card.current?.getBoundingClientRect().width ?? 600;
  const commitAt = () => Math.min(css("--mo-commit", 96), width() * 0.28);

  const pose = (dx: number, dy: number, low: boolean): string => {
    const tilt = lessMotion() ? 0 : css("--mo-tilt", 6);
    const turn = tilt * Math.max(-1, Math.min(1, dx / 160)) * (low ? -1 : 1);
    return `translate(${dx}px, ${dy}px) rotate(${turn}deg)`;
  };
  const wayOf = (dx: number, dy: number): Way => (Math.abs(dy) > 1.5 * Math.abs(dx) ? (dy < 0 ? "up" : "down") : dx < 0 ? "left" : "right");

  const showBadges = (way: Way | null, p: number) => {
    for (const el of card.current?.querySelectorAll<HTMLElement>(".vc-badge") ?? []) {
      const on = el.dataset.way === way;
      el.style.opacity = on ? String(p) : "0";
      el.classList.toggle("vc-go", on && p >= 1);
    }
  };

  const home = useCallback(() => {
    held.current = false;
    const el = card.current;
    showBadges(null, 0);
    if (!el) return;
    const from = el.style.transform;
    el.style.transform = "";
    if (!from || lessMotion() || !canAnimate(el)) return;
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(from);
    const x = m ? Number(m[1]) : 0;
    const y = m ? Number(m[2]) : 0;
    const dist = Math.hypot(x, y) || 1;
    const k = css("--mo-settle", 4) / dist;
    el.animate([{ transform: from }, { transform: `translate(${-x * k}px, ${-y * k}px)`, offset: 0.7 }, { transform: "none" }], { duration: css("--mo-open", 420), easing: ease("--mo-soft", "ease") });
  }, []);

  const flyOff = (way: Way | "aside", speed: number | null) => {
    const el = card.current;
    const sky = air.current;
    held.current = false;
    showBadges(null, 0);
    if (!el) return;
    const from = el.style.transform || "none";
    el.style.transform = "";
    if (lessMotion() || !sky || !canAnimate(el)) return;
    while (sky.children.length >= AIR_MAX) sky.firstElementChild?.remove();
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.removeAttribute("id");
    for (const node of ghost.querySelectorAll("[id]")) node.removeAttribute("id");
    ghost.removeAttribute("tabindex");
    ghost.removeAttribute("aria-labelledby");
    ghost.removeAttribute("aria-describedby");
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    ghost.classList.add("vc-ghost");
    const box = el.getBoundingClientRect();
    const room = sky.getBoundingClientRect();
    ghost.style.left = `${box.left - room.left}px`;
    ghost.style.top = `${box.top - room.top}px`;
    ghost.style.width = `${box.width}px`;
    ghost.style.height = `${box.height}px`;
    sky.append(ghost);
    const step = css("--mo-step", 80);
    let frames: Keyframe[];
    let duration = FLY_KEYS;
    if (way === "aside") {
      const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(from);
      const x = m ? Number(m[1]) : 0;
      const y = m ? Number(m[2]) : 0;
      frames = [
        { transform: from, opacity: 1 },
        { opacity: 1, offset: 0.15 },
        { transform: `translate(${x}px, ${y + step}px) scale(${css("--mo-down", 0.95)})`, opacity: 0 },
      ];
      duration = css("--mo-open", 420);
    } else {
      const far = (way === "up" || way === "down" ? box.height : box.width) + step;
      const [ux, uy] = way === "up" ? [0, -1] : way === "down" ? [0, 1] : way === "left" ? [-1, 0] : [1, 0];
      const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(from);
      const x = m ? Number(m[1]) : 0;
      const y = m ? Number(m[2]) : 0;
      const tilt = css("--mo-tilt", 6) * (Math.sign(x) || 0);
      frames = [
        { transform: from, opacity: 1 },
        { opacity: 1, offset: 0.5 },
        { transform: `translate(${x + ux * far}px, ${y + uy * far}px) rotate(${tilt}deg)`, opacity: 0 },
      ];
      if (speed) duration = Math.max(css("--mo-quick", 160), Math.min(css("--mo-open", 420), (4 * far) / speed));
    }
    const flight = ghost.animate(frames, { duration, easing: ease("--mo-arrive", "ease-out"), fill: "forwards" });
    flight.onfinish = () => ghost.remove();
    flight.oncancel = () => ghost.remove();
  };
  const lastSpeed = useRef<number | null>(null);

  useImperativeHandle(ref, () => ({
    letGo(way) {
      flyOff(way, lastSpeed.current);
      lastSpeed.current = null;
    },
    arrive() {
      const el = card.current;
      if (!canAnimate(el)) return;
      if (lessMotion()) {
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: css("--mo-quick", 160), easing: "linear" });
        return;
      }
      el.animate([{ transform: waiting(el.offsetHeight) }, { transform: "none" }], { duration: css("--mo-open", 420), easing: ease("--mo-arrive", "ease-out") });
    },
    swapped() {
      const el = card.current;
      const other = behind.current;
      if (!canAnimate(el)) return;
      if (lessMotion()) {
        el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: css("--mo-quick", 160), easing: "linear" });
        return;
      }
      const duration = css("--mo-open", 420);
      const easing = ease("--mo-arrive", "ease-out");
      // The new front was behind, on the side the back one shows on now, flipped.
      el.animate([{ transform: backPose((-latest.current.backSide) as -1 | 1) }, { transform: "none" }], { duration, easing });
      if (canAnimate(other)) other.animate([{ transform: "none" }, { transform: backPose(latest.current.backSide) }], { duration, easing });
    },
    comeBack(way) {
      const el = card.current;
      if (!canAnimate(el)) return;
      if (lessMotion()) {
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: css("--mo-quick", 160), easing: "linear" });
        return;
      }
      const step = css("--mo-step", 80);
      const from = way === "aside" || way === "down" ? `translate(0px, ${step}px)` : way === "up" ? `translate(0px, ${-step}px)` : `translate(${way === "left" ? -step : step}px, 0px)`;
      el.animate([{ transform: from, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: css("--mo-open", 420), easing: ease("--mo-arrive", "ease-out") });
    },
    home,
    appear() {
      const el = card.current;
      if (canAnimate(el)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: css("--mo-quick", 160), easing: "linear" });
    },
  }));

  const follow = () => {
    const d = drag.current;
    const el = card.current;
    if (!d || !el) return;
    d.frame = 0;
    el.style.transform = pose(d.dx, d.dy, d.low);
    const way = wayOf(d.dx, d.dy);
    showBadges(latest.current.badges[way] ? way : null, Math.min(1, Math.hypot(d.dx, d.dy) / commitAt()));
  };

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (held.current || latest.current.still || e.button > 0 || drag.current) return;
    if ((e.target as Element).closest("button, a, textarea, input, select, [data-deck-scroll]")) return;
    const box = e.currentTarget.getBoundingClientRect();
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, on: false, low: e.clientY > box.top + box.height / 2, touch: e.pointerType === "touch", log: [], frame: 0 };
    moved.current = false;
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.dx = e.clientX - d.x;
    d.dy = e.clientY - d.y;
    if (!d.on) {
      if (Math.hypot(d.dx, d.dy) < (d.touch ? TOUCH_SLOP : 5)) return;
      d.on = true;
      moved.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      e.currentTarget.classList.add("vc-held");
      // A swap or an arrival still running would hide the drag: it ends now.
      for (const a of e.currentTarget.getAnimations()) a.finish();
      for (const a of behind.current?.getAnimations() ?? []) a.finish();
    }
    const t = performance.now();
    d.log.push({ t, x: e.clientX, y: e.clientY });
    while (d.log.length > 2 && t - d.log[0]!.t > 80) d.log.shift();
    if (!d.frame) d.frame = requestAnimationFrame(follow);
  };
  const stop = (e: React.PointerEvent<HTMLDivElement> | null, cancelled: boolean) => {
    const d = drag.current;
    if (!d || (e && d.id !== e.pointerId)) return;
    drag.current = null;
    if (d.frame) cancelAnimationFrame(d.frame);
    card.current?.classList.remove("vc-held");
    if (!d.on) return;
    if (cancelled) return home();
    card.current!.style.transform = pose(d.dx, d.dy, d.low);
    const way = wayOf(d.dx, d.dy);
    const dist = Math.hypot(d.dx, d.dy);
    const first = d.log[0];
    const last = d.log.at(-1);
    const dt = first && last ? Math.max(1, last.t - first.t) : 1;
    const vx = first && last ? (last.x - first.x) / dt : 0;
    const vy = first && last ? (last.y - first.y) / dt : 0;
    const along = way === "up" ? -vy : way === "down" ? vy : way === "left" ? -vx : vx;
    const flick = css("--mo-flick", 0.5);
    const act = latest.current.ways[way];
    const throws = (dist >= commitAt() && along > -flick) || (along >= flick && dist >= 28);
    if (!act || !throws) return home();
    if ((way === "left" || way === "right") && latest.current.swaps !== false) {
      // A swap: nothing to save. The card goes back to rest and the screen swaps the two.
      card.current!.style.transform = "";
      showBadges(null, 0);
      act();
      return;
    }
    held.current = true;
    lastSpeed.current = Math.hypot(vx, vy) * 1000 || null;
    act();
  };

  // The browser starts its own flick at the end of a swipe, also where touch-action lets nothing scroll. While
  // that flick runs, unseen, the next tap only stops it and never becomes a click. So a swipe the page may not
  // scroll by (any on the strip, a sideways one elsewhere) is claimed: no flick. An up-and-down one elsewhere
  // still scrolls the page. React's own touchmove cannot be claimed, so these are the DOM's.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    let from: { id: number; x: number; y: number; strip: boolean; ours: boolean } | null = null;
    const start = (e: TouchEvent) => {
      const at = e.touches[0];
      const target = e.target as Element;
      from = at && e.touches.length === 1 && !target.closest("textarea, input, select, [data-deck-scroll]") ? { id: at.identifier, x: at.clientX, y: at.clientY, strip: !!target.closest(".vc-strip"), ours: false } : null;
    };
    const slide = (e: TouchEvent) => {
      // Two fingers zoom or scroll the page, also when the second one lands beside the card.
      if (e.touches.length !== 1) from = null;
      const at = e.touches[0];
      if (!from || !at || at.identifier !== from.id) return;
      const dx = Math.abs(at.clientX - from.x);
      const dy = Math.abs(at.clientY - from.y);
      if (Math.hypot(dx, dy) >= TOUCH_SLOP && (from.strip || dx > dy)) from.ours = true;
      if (from.ours && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", slide, { passive: false });
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", slide);
    };
  }, []);

  // A drag ends if the window loses the focus.
  useLayoutEffect(() => {
    const blur = () => stop(null, true);
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  });

  const click = (e: React.MouseEvent<HTMLDivElement>) => {
    if (moved.current) {
      moved.current = false;
      return;
    }
    if ((e.target as Element).closest("button, a, textarea, input, select, [data-deck-scroll]")) return;
    latest.current.onPress?.();
  };

  // Keys work only while focus is inside the card (WCAG 2.1.4), never in a text field, radio group or open scroll box.
  const keyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    latest.current.onKeyDown?.(e);
    if (e.defaultPrevented || held.current || latest.current.still || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    const target = e.target as Element | null;
    if (latest.current.keysOnCard && target !== e.currentTarget) return;
    if (target?.closest("textarea, input, select, [contenteditable], [data-deck-scroll], [role='radiogroup']")) return;
    const way: Way | undefined =
      e.key === "ArrowLeft" ? "left" : e.key === "ArrowRight" ? "right" : e.key === "ArrowUp" ? "up" : e.key === "ArrowDown" ? "down" : undefined;
    if (!way) return;
    const act = latest.current.ways[way];
    if (!act) return;
    e.preventDefault();
    act();
  };

  return (
    <div className="vc-deck">
      {under && <div className="vc-card vc-under" aria-hidden="true" />}
      {back !== null && (
        <div
          ref={behind}
          className="vc-card vc-back"
          onClick={(e) => {
            if (!(e.target as Element).closest("button")) onBack?.();
          }}
        >
          {back}
        </div>
      )}
      <div
        ref={card}
        id={props.cardId ?? "vc-card"}
        className={`vc-card vc-front${still ? " vc-still" : ""}`}
        tabIndex={0}
        role="group"
        aria-labelledby={frontLabel}
        aria-describedby={frontDescribed}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => stop(e, false)}
        onPointerCancel={(e) => stop(e, true)}
        onClick={click}
        onKeyDown={keyDown}
      >
        {(Object.keys(badges) as Way[]).map((way) => (
          <span key={way} className={`vc-badge vc-badge-${way}`} data-way={way} aria-hidden="true">
            {badges[way]}
          </span>
        ))}
        {front}
      </div>
      <div ref={air} className="vc-air" aria-hidden="true" />
    </div>
  );
});
