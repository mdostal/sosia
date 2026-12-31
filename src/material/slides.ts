// Where one slide ends and the next begins in a kept presentation. The reader
// writes a line "Slide <n>" before each slide, counted from 1 without gaps, and
// puts a space before a line of the slides' own words that reads the same. So a
// line inside a slide can never pass for the start of another one.

const DECK = /\.(pptx|odp)$/i;
const START = /^Slide (\d+)$/;
const NOTES = "Speaker notes:";
/** What stands in place of a slide its author hid. */
export const HIDDEN_SLIDE = "(Hidden in the presentation. Sosia did not read it.)";

export interface Slide {
  body: string;
  notes: string;
  hidden?: boolean;
}

const own = (text: string): string => text.split("\n").map((line) => (START.test(line) ? ` ${line}` : line)).join("\n");

/** The slides as one text, in order. Every slide has its number, also a hidden one, so the numbers are the presentation's own. */
export function slidesText(slides: readonly Slide[]): string {
  return slides
    .map((slide, index) => {
      const lines = [`Slide ${index + 1}`];
      if (slide.hidden) lines.push(HIDDEN_SLIDE);
      if (slide.body) lines.push(own(slide.body));
      if (slide.notes) lines.push(NOTES, own(slide.notes));
      return lines.join("\n");
    })
    .join("\n\n");
}

/** The slide each line stands on (both counted from 1; the first line is at index 0). Null when the document is no presentation. */
export function slideNumbers(name: string, lines: readonly string[]): number[] | null {
  if (!DECK.test(name) || lines[0] !== "Slide 1") return null;
  let slide = 0;
  return lines.map((line) => {
    if (line === `Slide ${slide + 1}`) slide += 1;
    return slide;
  });
}

/** Whether Sosia wrote this line of a presentation itself, to show where things are. */
export const isSlideMark = (line: string): boolean => START.test(line) || line === NOTES || line === HIDDEN_SLIDE;

/** Where lines of a document are, as the link's end and in words: its slide in a presentation, its line anywhere else. */
export function placeOf(name: string, lines: readonly string[], from: number, to = from): { at: string; place: string } {
  const slides = slideNumbers(name, lines);
  const first = slides?.[from - 1];
  if (!slides || first === undefined) return { at: `#line=${from}`, place: from === to ? `line ${from}` : `lines ${from}-${to}` };
  const last = slides[to - 1] ?? first;
  return { at: `#slide=${first}`, place: first === last ? `slide ${first}` : `slides ${first}-${last}` };
}
