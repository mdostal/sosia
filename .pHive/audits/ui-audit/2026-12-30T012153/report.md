# Design review (implementation): vt-04 How you sound (PANT-4164)

Skill: `/plugin-hive:design-review --artifact-target implementation`, run by hand from its SKILL.md
(the plugin is not loaded in this harness). Steps: accessibility-specialist, animations-specialist,
ui-designer critique, synthesis. Target: `web/src/screens/HowYouSound.tsx`, `web/src/parts/Deck.tsx`,
the `.vc` rules in `web/src/app.css`, against `.pHive/design/voice-cards/{brief,accessibility-constraints,animations-constraints}.md`.

## Accessibility specialist

- Every way to answer has a button: "Version N is me", Later, Neither, Undo, Change, Fix it. Drag is never the only way.
- Keys: ← / → bring a version forward, ↑ answers, Ctrl Z undoes. They are listed under the buttons and work once focus is on the card. Focus starts on the card.
- After a card leaves, focus moves at once to the next card or the end heading (flushSync, then focus). A double Enter answers one card (e2e).
- The front card is `role="group"` with a label and description. The back card's text is `aria-hidden`, and its tab names "Version 2 / bring it to the front" with no mismatched aria-label. The drag ghost is `aria-hidden`.
- Announcements: a visually hidden `role="status"` reports each saved answer, and a failed save shows `role="alert"` with Try again. Nothing claims "saved" before the server answers.
- Earlier answers is an `aside` labelled by its heading. The current revisit is `aria-current`.
- axe (`@axe-core/playwright`) finds nothing at 390px and 1280px in light and dark, on the deck and at the end of a round (e2e `how-you-sound.spec.ts`). No text is cut there either.
- Finding A1 (minor): the end heading takes programmatic focus with `outline: none`. It is `tabindex=-1`, so this is not a keyboard stop. Accepted.

## Animations specialist

- Every movement is in `.pHive/brand/motion.yaml` (card-throw, card-swap, card-back, card-later), added there before the screen. Only Deck.tsx and Opening.tsx call `.animate(` (look.test).
- With less motion (`lessMotion()`: the OS setting or `data-motion="reduce"`), there is no tilt or throw and cards only fade. Dragging stays flat. Every action still works (e2e reduced-motion case).
- Input never waits for a movement. Starting a drag finishes any running swap, so the strip is measured at rest. Nothing loops or flashes.
- Finding M1 (nit): the throw's end pose is decided in JS from the drag velocity, not as a token. Accepted: the duration and easing come from tokens.

## UI designer critique

- Matches rendition 3 (see `.pHive/audits/visual-qa/2026-12-30-vt04/report.md`, verdict acceptable).
- The screen shows no counts of what is left, no streaks, no model names and no score: only "Card N of 5" and its dots, as the brief allows.
- Finding U1 (minor): the end panel comparing "you" and "your twin" is left to vt-06 (PANT-4165).

## Synthesis

| ID | Severity | Finding | Decision |
| -- | -------- | ------- | -------- |
| A1 | minor | End heading focus has no outline (tabindex -1) | accepted |
| M1 | nit | Throw end pose computed, not tokenised | accepted |
| U1 | minor | Learned panel belongs to vt-06 | deferred to PANT-4165 |

Nothing blocks. **Verdict: passed.**
