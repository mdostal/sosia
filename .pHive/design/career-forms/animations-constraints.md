# Motion & Animation Constraints — Brief H (`career-forms`)

All timings come from `web/src/tokens.css` and `.pHive/brand/motion.yaml`. No ad-hoc durations or spring curves.

## 1. Timing, easing, distance & scale tokens (`web/src/tokens.css`)

| Token | Full motion | Reduced motion (`prefers-reduced-motion: reduce`) |
| --- | --- | --- |
| `--mo-touch` | `80ms` | `0ms` |
| `--mo-quick` | `160ms` | `120ms` |
| `--mo-open` | `420ms` | `120ms` |
| `--mo-meet` | `520ms` | `120ms` |
| `--mo-wide` | `600ms` | `120ms` |
| `--mo-patience` | `240ms` | `240ms` *(unchanged)* |
| `--mo-press` | `0.97` | `1` |
| `--mo-near` / `--mo-slide` / `--mo-step` | `12px` / `28px` / `min(80px, 12vw)` | `0px` |
| `--mo-down` / `--mo-tilt` | `0.95` / `6deg` | `1` / `0deg` |
| `--mo-arrive` / `--mo-cross` | `cubic-bezier(0.2, 0.8, 0.2, 1)` / `cubic-bezier(0.65, 0, 0.35, 1)` | unchanged |
| `--mo-fade` / `--mo-progress` | `ease-out` / `linear` | unchanged |

## 2. Moments used by Brief H (`.pHive/brand/motion.yaml`)

| Moment | Where used | Full motion | Less-motion form (`prefers-reduced-motion: reduce`) |
| --- | --- | --- | --- |
| `voice-file-check` *(added in Brief H)* | Settings → `Who thinks` → `Your own voice`, base model fetch, Search index build | `opacity` (`mo-appear`) over `var(--mo-quick)` (`160ms`, `ease-out`) and `clip-path` (`mo-progress`) over `var(--mo-quick)` (`160ms`, `linear`) only — no vertical translation | Progress bars step at once; status lines fade in `120ms` |
| `judge-reasons` *(added in Brief H)* | Judging → after pressing `Wrong` (reasons box, `"Kept as you changed it."`, and end-of-hand tally) | `opacity` (`mo-appear`) over `var(--mo-quick)` (`160ms`, `ease-out`) only — no vertical translation; card leaves by `card-throw`; tally fades in quietly without `round-end` or settle bounce; focus moves to heading / reason control outside what fades | Opacity fade in `120ms`; `card-throw` and `card-later` follow their own less-motion forms |
| `card-throw` | Judging → Right / Wrong / Not sure throw | Card follows hand 1:1 up to `var(--mo-tilt)` (`6deg`), flies `card width + 80px` over `160–420ms` (`var(--mo-open)` `420ms` from key/button, `var(--mo-arrive)`); next card rises `var(--mo-near)` (`12px`) from `var(--mo-down)` (`0.95`) over `var(--mo-quick)` | Follows flat (`0deg`); thrown card is gone at once and next card fades in (`120ms`) |
| `card-later` | Judging → Later (`↓`) | Card moves `80px` down (`var(--mo-step)`) to `var(--mo-down)` (`0.95`), fading over `var(--mo-open)` (`420ms`, `var(--mo-arrive)`) | Gone at once |
| `note-saved` | Receipts for `Say where`, `These two are one`, `Type a certificate`, Settings saves | Calm `opacity` fade-in (`mo-appear`, `var(--mo-quick)`) + focus on receipt heading | Opacity fade (`120ms`) |
| `row-open` | Expanding source quotes on Judge cards; opening small forms under a piece | `opacity` reveal (`mo-appear`, `var(--mo-quick)`) | Opacity fade (`120ms`) |
| `error` | Refused voice file, wrong base checksum, failed save/join/rating | Calm immediate alert appearance (`mo-appear`, `role="alert"`, never shakes or flashes) | Identical calm appearance (`120ms`) |

## 3. Rules

- Never animate layout properties (`width`, `height`, `top`, `left`); animate `transform`, `opacity`, and `clip-path` only.
- Never auto-play looping spinners or shimmer animations on checking or building states; progress updates on real step/count changes.
- Test every new moment under Playwright `reducedMotion: "reduce"` to verify `less_motion` applies cleanly with zero layout jump.
