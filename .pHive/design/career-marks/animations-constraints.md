# Career marks and the explanation box: motion constraints
Builds on `accessibility-constraints.md`. Nothing here edits `motion.yaml` or `motion.css`; the text to add is below.

## Found: `mo-pin` does not draw today
1. **With less motion, yes:** the tokens give opacity 0 to 1 over 120 ms (`--mo-veil: 0`, `--mo-open: 120ms`), and the line is whole (`--mo-shut: 0%`).
2. **With full motion, no:** the keyframes have no end value for `clip-path`, so it goes from `inset()` to `none`, which cannot be blended. In Chromium (headless test) the line is hidden until halfway, then appears whole. One base value, `clip-path: inset(0)`, fixes it (tested). `motion-guide.html` line 213 has the same fault. This also affects `timeline-pick`.

## The box
3. **First box on pointing: after a 120 ms rest** on the bar, so a sweep over many bars raises nothing. Then `mo-appear`. The wait is not motion, so it is the same with less motion. **The job outline does not wait.**
4. **Keyboard focus: no wait** (`:focus-visible` only). Escape and press never wait. Touch never raises it.
5. **Bar to bar while a box is up:** the old box stays until the pointer has rested 120 ms on the new bar, then the new one replaces it at once, with no fade. This also lets the pointer pass over a neighbour on its way into the box. By Tab or arrow keys: replaced at once, no fade. Never two boxes, and the box never slides.
6. **Leaving:** no exit animation. On pointer leave, a 120 ms grace, cancelled by entering the box or the bar; then gone. Escape, press and focus moving away: gone at once. Gap of 4 px at most, covered by an unseen bridge.
7. After the box has gone, the next pointing is a first one again (wait and fade).

## The job's thicker outline
8. **At once, on and off. No transition.** Draw it as an overlaid border, so no width or place changes and forced colours keep it. Never animate `border-width`.
9. It comes at once when no box is up. While a box is up, it changes only when the box does (point 5), so outline and words never name different jobs. It goes when the box goes.

## `years-from`
10. **Do not chain line, then page.** Both start at the press: the page is in the document, focus is on its title and clicks work. The page fades as `row-open` (160 ms) while the line is drawn (420 ms). A delayed page would be focused but unseen.
11. **Job row above the technology row:** line from the job's bar down to the technology's bar, at the middle of the shared years. The page opens under the pressed row, so both ends stay put.
12. **Job row below: no line.** The page would open between the two ends and the line would cross its text. Outline and words say it.
13. **Job bar not wholly visible** (off the window or under the year row) at the press: no line. Do not scroll to fetch it.
14. **Keyboard press:** the same as a click. The line never takes focus or clicks (`aria-hidden`, `pointer-events: none`).
15. **It stays while that page is open**, gone at once on Close, Escape, another press or another name on the page.
16. **Back, an address, a redraw, a resize, zoom:** never replayed. Show it whole if points 11 and 12 allow, else leave it out.
17. **Several jobs:** a bar is per work, so normally one line. If one bar's years come from two jobs, draw both at once, no beat. From three, or if two lines would overlap: none.
18. No job behind the years (own dates), or slice 1: no line.

## The marks and loading
19. **Nothing in any mark moves**, pill or alone: no pulse, fade-in of its own, turn or draw.
20. **Automatic acceptance never moves**, one line or 214. No stagger, no count rolling.
21. **The half square does not animate into a whole one.** At the owner's yes the mark is taken away at once; `waiting-yes` on the card or question is the join. Undo puts the mark back at once. Where "Yes" is a new word, `mo-appear` is enough.
22. **The box has no loading state.** Its four lines come with the bar's data. No spinner, skeleton or shimmer.
23. **The page:** head at once (the same words as the box), the rest with `mo-appear`. After 240 ms (`patience`) still words, "Reading where it is written". No `model-wait`: no model is asked. Failure is `error`. The line never waits for the page's data.

## Text for `motion.yaml` (after `timeline-pick`, under `moments:`)
```yaml
  - id: explain
    name: "What a bar rests on"
    trigger: "Resting 120 ms on a role, project, technology, certificate or talk moment; keyboard focus on it, at once"
    moves: "A box with four lines fades in beside the bar. It moves nothing. The job the years come from has its thicker outline at once"
    class: mo-appear
    properties: [opacity]
    duration: quick
    easing: fade
    less_motion: "The same, 120 ms. The 120 ms rest stays"
    why: "Seen all day, and swept past. It must be quiet and never in the way."
    build: >-
      One box at a time. Only a box that appears from nothing gets mo-appear; one that replaces another is there at once.
      With a box up, another bar takes over after 120 ms of rest, and the outline changes with it. Gone with no fade:
      120 ms after the pointer has left bar and box; at once on Escape, a press or focus moving away. Touch never raises it.
  - id: years-from
    name: "Where the years come from"
    trigger: "A press or Enter on a technology's bar whose years are a job's, with that job above and wholly in view"
    moves: "A thin ink line is let down from the job's bar to the technology's bar, along the years they share, while the page opens"
    class: mo-pin
    properties: [clip-path]
    duration: open
    easing: travel
    less_motion: "The line is there whole and fades in, 120 ms"
    why: "It answers why these years without a word."
    build: >-
      The page, the focus and clicks do not wait for the line. Decoration: aria-hidden, pointer-events none. No settle.
      No line if the job is below, since the page opens between them, or out of view. It stays while the page is open and
      goes at once. Never replayed by Back, an address, a redraw or a new window size: then it is whole or left out.
      Two jobs: both lines at once; three or more: none.
```
Add under `ariadne.past_the_limit`, before `in_every_case`:
```yaml
    years-from: "420 ms"
```
`explain` needs no line: 160 ms, 0 px. Its `properties` are opacity only; the outline is a switch, not a movement.

## CSS
In `motion.css`, section 6, replace the `.mo-pin` rule (keyframes and reduced block unchanged):
```css
/* The base clip-path is what the drawing ends on; without it there is nothing to blend towards. */
.mo-pin { clip-path: inset(0); animation: mo-pin var(--mo-open) var(--mo-travel) backwards; }
```
`explain` reuses `mo-appear` unchanged. Component CSS (names are proposals):
```css
.explain::before { content: ""; position: absolute; left: 0; right: 0; height: 4px; bottom: 100%; } /* bridge */
.explain.is-above::before { bottom: auto; top: 100%; }
.job-bar { position: relative; }
.job-bar.is-source::after { content: ""; position: absolute; inset: 0; border: 3px solid var(--ink); border-radius: inherit; pointer-events: none; }
.years-line { position: absolute; width: 0; border-left: 2px solid var(--ink); pointer-events: none; } /* plus .mo-pin on a press only */
@media (forced-colors: active) { .years-line, .job-bar.is-source::after { border-color: CanvasText; } }
```
The bridge must follow a box that was slid sideways: it has to span the way from the bar, not only the box's edge.

## To test
24. Sweep a dense row: no box. Move bar to box across a neighbour: the box stays. The line at 100 ms is part drawn (full) and faint but whole (less motion).
