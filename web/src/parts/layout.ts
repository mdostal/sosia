// The map's layout: the same words give the same places, every time. No physics,
// no randomness and nothing that moves by itself, so the owner learns where things are.
//
// Words go one by one, the one in the middle first, then by how often they come up,
// along a spiral from the middle. Each takes the first place where its box touches no
// other box. Text is sized from an estimate of its width that errs wide, so a pill is
// never narrower than its word. Boxes keep a gap wide enough to press a line in it.

export interface Word {
  id: string;
  label: string;
  /** How often it comes up: its moments. Bigger means more. */
  weight: number;
}

export interface Placed {
  id: string;
  /** The middle of the word. */
  x: number;
  y: number;
  /** The pill around the word. */
  w: number;
  h: number;
  /** The box the word takes, pill and the room to press it; no two boxes meet. */
  box: { x: number; y: number; w: number; h: number };
  fontSize: number;
  bold: boolean;
}

export interface Layout {
  width: number;
  height: number;
  words: Placed[];
}

/** At most this many words at once: more is a hairball. */
export const MAX_WORDS = 40;
/** A word's box is at least this tall, so it can be pressed. */
export const MIN_TARGET = 44;
/** The two widths the map is laid out for. A window narrower than WIDE_FROM gets the narrow one. */
export const WIDE = 860;
export const NARROW = 360;
export const WIDE_FROM = 700;

/**
 * The room between two words' boxes. A line is drawn under the words, so this gap is
 * where the mouse can pick it: at least 24 px along every line (PANT-4062).
 */
export const GAP = 24;
const MARGIN = 8;
const PAD_X = 14;

interface Scale {
  min: number;
  max: number;
  /** How far the spiral stretches sideways (above 1) or downwards (below 1). */
  stretch: number;
}
const SCALES: Record<"wide" | "narrow", Scale> = { wide: { min: 18, max: 40, stretch: 1.7 }, narrow: { min: 15, max: 24, stretch: 0.55 } };

export const scaleFor = (width: number): Scale => (width >= WIDE_FROM ? SCALES.wide : SCALES.narrow);

/** Font size for a weight, against the heaviest word. The same weight always gets the same size. */
export function fontSize(weight: number, heaviest: number, width: number): number {
  const { min, max } = scaleFor(width);
  if (heaviest <= 0 || weight <= 0) return min;
  return Math.round(min + (max - min) * Math.sqrt(Math.min(weight, heaviest) / heaviest));
}

/** Words with the most weight are bold, as in the drawing. */
export const isBold = (weight: number, heaviest: number): boolean => heaviest > 0 && weight / heaviest >= 0.5;

// Widths in em for a wide bold serif, on the generous side: a fallback font is often wider than the brand's.
const NARROW_CHARS = new Set("ijlft.,:;'|!()[]Iír");
const WIDE_CHARS = new Set("mwMW@%");
function charWidth(char: string): number {
  if (char === " ") return 0.33;
  if (NARROW_CHARS.has(char)) return 0.4;
  if (WIDE_CHARS.has(char)) return 1.05;
  if (/[A-Z]/.test(char)) return 0.8;
  if (/[0-9]/.test(char)) return 0.66;
  if (/[a-z]/.test(char)) return 0.64;
  return 0.8;
}

/** How wide a text is at a font size, erring wide. */
export function textWidth(label: string, size: number, bold: boolean): number {
  let em = 0;
  for (const char of label) em += charWidth(char);
  return em * size * (bold ? 1.08 : 1);
}

/** The pill a word needs at a size. */
export function pill(label: string, size: number, bold: boolean): { w: number; h: number } {
  return { w: Math.ceil(textWidth(label, size, bold) + 2 * PAD_X), h: Math.ceil(size * 1.35 + 8) };
}

const meets = (a: Placed["box"], b: Placed["box"]): boolean => a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;

/** The order words are placed in: the middle one, then its neighbours, then by weight and name. */
function order(words: Word[], centre: string | null, neighbours: string[]): Word[] {
  const byWeight = [...words].sort((a, b) => b.weight - a.weight || (a.label < b.label ? -1 : a.label > b.label ? 1 : a.id < b.id ? -1 : 1));
  if (centre === null || !words.some((w) => w.id === centre)) return byWeight;
  const rank = new Map(neighbours.map((id, i) => [id, i]));
  const first = byWeight.filter((w) => w.id === centre);
  const near = byWeight.filter((w) => w.id !== centre && rank.has(w.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  const rest = byWeight.filter((w) => w.id !== centre && !rank.has(w.id));
  return [...first, ...near, ...rest];
}

/**
 * Lays out at most MAX_WORDS words in a width. Pure: the same words, width, centre
 * and neighbours give the same layout. `neighbours` puts those words near the centre, in that order.
 */
export function layout(input: Word[], width: number, opts: { centre?: string | null; neighbours?: string[] } = {}): Layout {
  const words = order(input, opts.centre ?? null, opts.neighbours ?? []).slice(0, MAX_WORDS);
  const heaviest = Math.max(0, ...input.map((w) => w.weight));
  const { stretch } = scaleFor(width);
  const cx = width / 2;
  const room = width - 2 * MARGIN;
  const placed: Placed[] = [];

  for (const word of words) {
    let size = fontSize(word.weight, heaviest, width);
    const bold = isBold(word.weight, heaviest);
    // A name too long for the width gets a smaller size until it fits.
    while (size > 13 && pill(word.label, size, bold).w > room) size -= 1;
    const { w, h } = pill(word.label, size, bold);
    const bw = Math.min(w, room);
    const bh = Math.max(h, MIN_TARGET);
    const at = (x: number, y: number) => ({ x: Math.round(x - bw / 2), y: Math.round(y - bh / 2), w: bw, h: bh });
    let box: Placed["box"] | null = null;
    // An Archimedean spiral from the middle, in fixed steps: the same every time.
    for (let step = 0; step < 40_000 && box === null; step += 1) {
      const t = step * 0.05;
      const r = 3 * t;
      const x = cx + r * Math.cos(t) * (stretch >= 1 ? stretch : 1);
      const y = r * Math.sin(t) * (stretch < 1 ? 1 / stretch : 1);
      const candidate = at(x, y);
      if (candidate.x < MARGIN || candidate.x + candidate.w > width - MARGIN) continue;
      if (placed.every((p) => !meets(p.box, candidate))) box = candidate;
    }
    // No room on the spiral: below everything, which meets nothing.
    if (box === null) box = at(cx, Math.max(0, ...placed.map((p) => p.box.y + p.box.h)) + GAP + bh / 2);
    placed.push({ id: word.id, x: box.x + bw / 2, y: box.y + bh / 2, w: bw, h, box, fontSize: size, bold });
  }

  // Move it all down so the top word starts at the margin.
  const highest = placed.length ? Math.min(...placed.map((p) => p.box.y)) : 0;
  const shift = placed.length ? MARGIN - highest : 0;
  for (const p of placed) {
    p.y += shift;
    p.box = { ...p.box, y: p.box.y + shift };
  }
  const height = placed.length ? Math.max(...placed.map((p) => p.box.y + p.box.h)) + MARGIN : MIN_TARGET + 2 * MARGIN;
  return { width, height, words: placed };
}
