# Motion constraints: voice cards

For the designer and builder of all three renditions. Names in `code` are tokens in `web/src/motion.css`. Thresholds marked "tune" are starting values, not yet tried by hand.

## 1. Four rules above all
1. **State first, picture second.** On commit, in the same tick: send the save, make the next card current, move focus. The animation is a picture of something that already happened. Never wait for `animation.finished`.
2. **Every frame accepts input.** A new press, key or undo takes over from where things are on screen now. No lock, no queue.
3. **The hand moves the card, the program does not.** At rest nothing drifts, wobbles or hints. The card stands still while it is read.
4. **One settle, 4 px (`settle`) at most.** No confetti, shaking, pulsing, rolling numbers or sound.

## 2. The brand rules this needs to change
`motion.yaml` says a movement needs an entry there first. Swipe breaks four present rules, so add a moment `card-throw` (and `round-end`) before building:
- "Nothing turns or follows the pointer": allowed here only during a drag, never on hover.
- "There are no exit animations": allowed only for a card the owner threw, because nothing waits for it.
- Text being read stands still: still true at rest; the owner may pick the card up.
- The `motion-flight` limit (160 px): a throw goes past it. Record it under `past_the_limit`.
Also add `round-end` to `idea.used_for`, and lift "swipe" from the shared kit's `leave` list.

New tokens, because nothing existing describes a hand. Everything else below is an existing token.
| Token | Value | Less motion | Why |
| --- | --- | --- | --- |
| `--mo-tilt` | 6deg | 0deg | Gives the card weight; past this, lines are hard to read |
| `--mo-commit` | 96px | same | Distance that counts as an answer; must not shrink with less motion |
| `--mo-flick` | 0.5 (px per ms) | same | Speed that counts as an answer |

## 3. Drag
| Part | Value |
| --- | --- |
| Start | After 5 px (`aside`) by mouse or pen, 12 px (`near`) by touch. Less is a tap. Subtract this distance, so the card does not jump |
| Follow | 1:1, no smoothing, no transition. Written once per frame |
| A direction without an answer | Follows at 0.3 of the hand (tune), always springs back |
| Tilt | `tilt * clamp(dx / 160, -1, 1)`; reversed when picked up in the lower half. No tilt from vertical movement |
| Axis | The larger one wins; up needs `abs(dy) > 1.5 * abs(dx)` |
| Commit by distance | `min(96px, 28% of card width)` on release |
| Commit by speed | At least 0.5 px/ms over the last 80 ms (`touch`), at least 28 px (`slide`) travelled, and speed in the same direction as the distance |
| Change of mind | Moving back at 0.5 px/ms or more on release cancels, even past the distance |
| The answer's word | Opacity = `p`, where `p = min(1, distance / commit)`. At `p = 1` its outline turns solid at once: "let go now". Sign and word, never colour alone; no red, no maroon |

**Trackpad:** add up `wheel` deltaX. Commit at the same distance; 80 ms without an event counts as release. After a commit ignore the rest of that glide until 80 ms of quiet or a change of direction, so one push never answers two cards. Do not take vertical wheel: it scrolls.
**Keys and buttons:** commit at once with the same throw. Ignore `event.repeat`: a held key answers one card. Off while typing in Fix it.

## 4. After letting go
| Moment | Moves | Time and easing |
| --- | --- | --- |
| Throw | From where it is, along the release direction, for card width + 80 px (`step`); keeps its tilt. Opaque for the first half, then fades | `clamp(160, 4 * distance / speed, 420)` ms (`quick` to `open`), `arrive`. Keys and buttons: 420 |
| Spring back | To its place, 4 px past it at 70%, then rest; tilt goes to 0 without passing it | `open` 420, `arrive`, then `soft` for the last 30% |
| Next card rises | Waits at scale 0.95 (`down`), 12 px (`near`) lower. During a drag it follows `p`, so at the commit point it is already in place | From a key, button or flick: the rest in `quick` 160, `arrive` |
| Skip | Up 80 px (`step`), to scale 0.95, fading. It is laid aside, not thrown, so it looks different from an answer | `open` 420, `arrive` |
| Undo | The card returns from the side it left by, starting 80 px (`step`) out with the tilt it left with, settles 4 px. The current card goes back to 0.95 | `open` 420, `arrive`, then `soft` |
| Undo while it still flies | Starts from its present position, not from outside | the same |
| An earlier answer reopened | `mo-appear`; no flight, it did not just leave | `quick` 160 |
| Long text opened, Fix it | Space is there at once, words use `mo-appear`. Never animate height | `quick` 160 |

`arrive` covers about 80% of the way in the first 120 ms of 420, so the next card is clear early while the end still looks soft.
Spring, if a spring solver is compared: mass 1, stiffness 230, damping 22 (about 4% overshoot, near 4 px from 96 px). The keyframes above are the specification, because they keep 4 px from any distance.
At most two thrown cards are on screen; remove the oldest at once when a third leaves.

## 5. The three renditions
- **v1, one card.** Right, left, up as in the brief. There is no swap, because the versions come apart from each other. That leaves "Must 5" of the request unmet in v1; the designer has to say so or offer it at the round's end.
- **v2, two sides.** Swap by a two-part button (1 | 2) and keys 1 and 2, not by swiping: a sideways swipe already means "throw this one away". The old words go at once and the new ones come 28 px (`slide`) from their own side, `quick` 160, `arrive`. Both versions start on the same line so the eye can compare. No 3D flip: it hides both texts halfway. After a throw the kept side comes forward the same way and settles 4 px, while the next card is already usable.
- **v3, two in a hand.** Front card at 0 degrees; the back one 28 px (`slide`) aside, 12 px (`near`) higher, turned 3 degrees (half `tilt`). Tap the back card, or Left/Right: it is on top from the first frame and straightens while the other takes the back place, `open` 420, `arrive`. Up throws the front card, meaning "this is me"; the other is gone at once and the next hand rises. Later is Down or its button, moving 80 px down. Only the front card can be dragged.
- Swapping again halfway turns round from the present position. The last request wins.

## 6. Saving and the end of a round
- **Saved:** when the store confirms, and not before, a tick and "Saved" appear beside Undo with `mo-appear` (`quick` 160). The place is reserved, `role="status"`. No toast.
- **Slow:** after 240 ms (`patience`) say "Saving". **Failed:** `role="alert"` with a cross, words and Try again, using `mo-appear`. Keep the answer; do not fly the card back under a user who has gone on.
- **End:** the fifth card leaves as usual. In its place stands the owner's half (`mo-still`) with their answer or words; the twin's half meets it with what it learned (`mo-meet`, `meet` 520, 44 px (`gap`), 4 px settle), then `mo-tick`, 286 ms after the start. On a phone `is-below`. This is the brand's own join, so it is the reward.
- Only show a join for something true and on file. Nothing learned: plain words, `mo-appear`, no join. Still working it out: the waiting mark after 240 ms.
- "Five more" and "Done" work from the first frame. Focus goes to the result's heading, and swipes and arrow keys do nothing there, so a fast user cannot skip it by accident.

## 7. Less motion
Follows the computer's setting and `<html data-motion>`; "full" overrides the computer.
| Normal | Becomes |
| --- | --- |
| Drag | Still follows 1:1, because the hand does it; no tilt, next card does not grow |
| Throw, skip | Gone at once; next card fades in, 120 ms |
| Spring back | In its place at once |
| Undo, swap, hand | Fade in place, 120 ms. In v3 the back card lies straight, still 28 px aside |
| End of round | Halves fade in already joined, 120 ms; the tick is whole |
| Answer's word | The same, by opacity |

## 8. Stack and building
**React 19, pointer events and the Web Animations API. No library.** One card is dragged at a time and all targets are known, so a library would add a second motion language and save little. If tuning fails, look at `motion` or `@use-gesture/react` first (check that the licence is still MIT).
- `setPointerCapture` once the drag starts; `pointercancel` and `lostpointercapture` without a release spring back. Ignore a second finger.
- During a drag write `transform` to the element in `requestAnimationFrame`. No React state per move. Animate only `transform` and `opacity`; `will-change` only while moving.
- To take over: read the computed transform, cancel the animation, continue from there.
- Thrown cards are separate elements with their own key: absolute, `inert`, `aria-hidden`, `pointer-events: none`. Clip at the screen's edge, so no scrollbar appears.
- Read times and distances from the `--mo-*` tokens at the start of each gesture; then less motion works by itself. WAAPI takes no `var()`. Accept both `420ms` and `.42s`, and do not read `gap` or `step` as plain px: they are `min(...)`.
- Touch: a closed card has `touch-action: pinch-zoom`, so up can be swiped; it must fit without scrolling. An open card has `pan-y pinch-zoom`, and there up is a button only. Set `overscroll-behavior: contain` against going back a page.
- Closed card: `user-select: none`. Open card with a mouse: drag by the question strip only, so words can be selected.
- Nothing plays when the screen opens, also when it opens halfway through a round. The Home card only has `mo-press`.
- If `element.animate` is missing (tests), everything must still work, without movement.

## 9. Check before it is done
Five arrow presses within one second give five saved answers. Grab a card while it rises; undo during a throw; swap ten times fast; one trackpad push gives one answer; reload during a throw keeps the answer. Do all of it again with less motion, on a phone, and with the keyboard alone.
