# Motion & Animation Constraints — Brief H (`career-forms`)

All timings come from `web/src/tokens.css` and `.pHive/brand/motion.yaml`. No ad-hoc durations or spring curves.

## 1. Timing tokens (`web/src/tokens.css`)

| Token | Full motion | Reduced motion (`prefers-reduced-motion: reduce`) |
| --- | --- | --- |
| `--mo-touch` | `80ms` | `0ms` |
| `--mo-quick` | `160ms` | `120ms` |
| `--mo-open` | `420ms` | `120ms` |
| `--mo-meet` | `520ms` | `120ms` |
| `--mo-wide` | `600ms` | `120ms` |
| `--mo-patience` | `240ms` | `120ms` |
| `--mo-press` | `0.985` | `1` |
| `--mo-short` / `--mo-step` / `--mo-cross` | `6px` / `14px` / `28px` | `0px` |

## 2. Moments used by Brief H (`.pHive/brand/motion.yaml`)

| Moment | Where used | Full motion | Less-motion form (`prefers-reduced-motion: reduce`) |
| --- | --- | --- | --- |
| `voice-file-check` *(added in Brief H)* | Settings → `Who thinks` → `Your own voice` (checking steps, refused/in-use reveal) | `opacity` + `translateY(var(--mo-short))` over `var(--mo-quick)` (`160ms`), ease-out; progress bars use `clip-path` over `var(--mo-quick)` linear | Opacity fade only (`120ms`, `0px` shift); progress snaps cleanly on step change |
| `judge-reasons` *(added in Brief H)* | Judging → after pressing `Wrong` (reasons box & `"Kept as you changed it."` reveal) | `opacity` + `translateY(var(--mo-short))` over `var(--mo-quick)` (`160ms`), ease-out; focus moves to `"Taken out."` / `"Kept as you changed it."` heading | Opacity fade only (`120ms`, `0px` shift); focus moves immediately |
| `card-mark` | Judging → Right / Wrong / Not sure throw | Card leaves in the pressed direction (`var(--mo-cross)`, `var(--mo-quick)`), next card settles | Opacity crossfade (`120ms`, `0px` translation) |
| `card-later` | Judging → Later (`↓`) | Card drops toward bottom (`var(--mo-step)`, `var(--mo-quick)`) | Opacity fade (`120ms`, `0px` translation) |
| `note-saved` | Receipts for `Say where`, `These two are one`, `Type a certificate`, Settings saves | Calm fade-in (`var(--mo-quick)`) + focus on receipt heading | Opacity fade (`120ms`, `0px` shift) |
| `row-open` | Expanding source quotes on Judge cards; opening small forms under a piece | Smooth reveal (`var(--mo-quick)`) | Instant / opacity (`120ms`, `0px` shift) |
| `error` | Refused voice file, wrong base checksum, failed save/join/rating | Calm immediate alert appearance (`role="alert"`, never shakes or flashes) | Identical calm appearance (`120ms`) |

## 3. Rules

- Never animate layout properties (`width`, `height`, `top`, `left`); animate `transform`, `opacity`, and `clip-path` only.
- Never auto-play looping spinners or shimmer animations on checking or building states; progress updates on real step/count changes.
- Test every new moment under Playwright `reducedMotion: "reduce"` to verify `less_motion` applies cleanly with zero layout jump.
