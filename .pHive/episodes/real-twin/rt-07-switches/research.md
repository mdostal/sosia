# rt-07-switches

Specification: `.pHive/epics/real-twin/stories/rt-07-switches.yaml`, `.pHive/design/real-twin/cards.html` (`source/cards.html`), `.pHive/design/real-twin/brief.md` (part 5), `.pHive/brand/brand-system.yaml`, and `.pHive/brand/motion.yaml`.

## What is already in the code

- **rt-06-marks (backend)** is complete on `origin/dev`: `fits` table in `src/voice/store.ts` (format 3), `fitsOf` and `markFit` in `src/voice/cards.ts`, `fits` attached to `OpenCard` and `AnsweredCard`, `POST /api/voice/fits` in `src/app/server.ts`, and 24 passing tests in `src/__tests__/voice-fits.test.ts`. `src/` needs no changes.
- **`web/src/parts/Deck.tsx`** already holds `Way = "up" | "down" | "left" | "right"`, `ways: Partial<Record<Way, () => void>>`, `badges`, `swaps`, pointer/touch drag, `card-later` (`way: "aside"`), and reduced-motion straight back card (`backPose`). It does not yet handle card-scoped keyboard input.
- **`web/src/screens/HowYouSound.tsx`** already keeps the late-arrival focus fix (`moved` ref). It still listens on `window` for arrow keys, uses vt-06's toggle layout and "Which one is less like you?" for `both`, uses `ArrowUp` as Later in `both` and `one`, and has no `For work` / `For friends` ticks.

## What rt-07 adds

1. `VoiceAudience` and `VoiceFits` types on `VoiceCard` in `web/src/api.ts`.
2. Card-scoped keyboard handling in `Deck.tsx` (arrows mapped to `ways`, ignoring inputs/scrollables/radiogroups and delegating `onKeyDown` first so `rt-86` can reuse `Deck` without words) and `tabIndex={0}` on `#vc-card`.
3. `HowYouSound.tsx`:
   - Move card keys (arrows, `W`, `F`) off `window` onto `#vc-card` (WCAG 2.1.4); keep only `Ctrl/Cmd+Z` and Fix-it `Escape` on `window`.
   - Keys and throws per way: `hand` (`←`/`→` swap, `↑` pick front, `↓` later, `W`/`F` ticks), `both` (`←` version 1, `→` version 2, `↓` later, `↑`/`W`/`F` nothing, both versions shown side by side), `one` (`←` not me, `→` sounds like me, `↓` later, `↑` nothing, `W`/`F` ticks).
   - `For work` and `For friends` tick buttons (`aria-pressed`, optional group label + description, neutral ground, bold width reservation) under each shown version and in Earlier answers, saving via `POST /api/voice/fits`, showing `Mark saved` beside Undo or reverting with an alert naming mark/version/card and `Try again`.
   - Long message `Show all` / `Show less` scrolling inside the card with scrollbar indicator, fade, and arrow-key scroll isolation (`data-deck-scroll`).
   - Undo never clears ticks; ticks never finish a card; no tick means "not said".
4. Styles beside `.vc*` in `web/src/app.css` and a short paragraph under `Keys and ticks of the voice cards` in `docs/ARCHITECTURE.md`.
