# Animation constraints — Career record (Brief G)

*Motion registry:* `.pHive/brand/motion.yaml` (strictly additive — one new moment `record-piece-open` added).
*Token source:* `web/src/tokens.css` (`--mo-touch: 80ms`, `--mo-quick: 160ms`, `--mo-open: 420ms`, `--mo-patience: 240ms`, `--mo-press: 0.97`).

## Approved moments used in Brief G

| Moment | Where used | Normal motion (`web/src/tokens.css`) | Reduced motion (`prefers-reduced-motion: reduce` or `data-motion="reduce"`) |
| --- | --- | --- | --- |
| `record-piece-open` *(new in `motion.yaml`)* | Brief E opened page appearing beside the `280 px` list (`>= 1280 px`), inline under a table row (`1100–1279 px`), or under a stacked block (`< 1100 px`) (`.mo-appear`) | `opacity` fade over `--mo-quick` (`160 ms`, `ease-out`). Zero height or width animation. | Same fade over `--mo-quick` reduced (`120 ms`), zero movement. |
| `claim-link` *(from Brief E)* | Moving between a claim and its numbered source in the opened page | Highlight / gentle emphasis (`--mo-quick`, `160 ms`). | Same emphasis, `120 ms`, zero travel. |
| `row-open` | Unfolding a source quote inside the opened page (`.pg-words .mo-appear`) or expanding a certificate giver group | `opacity` fade (`--mo-quick`, `160 ms`, `ease-out`). | Same fade, `120 ms`. |
| `source-open` | Opening the side paper drawer (`.paper.mo-source`) and marking exact words (`.mo-exact`) | Calm panel reveal (`--mo-open`, `420 ms`, `--mo-arrive`) with exact words marked. | `opacity` fade only (`--mo-open` reduced `120 ms`), zero slide (`--mo-slide: 0px`). |
| `page-change` *(from Brief E)* | Following a linked job, project, client, technology, or certificate inside the opened page | Quiet transition (`--mo-quick`, `160 ms`). | Fade only (`120 ms`), zero slide. |
| `error` | Inline `role="alert"` (`Could not be read`) appearing in place of the table (`.rec-err.mo-appear`) | Calm fade (`--mo-quick`, `160 ms`, `ease-out`), zero shake. `Try again` waits `--mo-patience` (`240 ms`) before changing to `"Trying again"`. | Same fade (`120 ms`), zero shake. |
| Press feedback | Record tabs (`.rec-tab:active`) and filter chips (`.rec-filter:active`) | `transform: scale(var(--mo-press))` (`0.97`) over `--mo-touch` (`80 ms`, `ease-out`). | `--mo-touch: 0ms` and `--mo-press: 1` (no scale). |

## Properties & safety
- Animate only GPU-composited properties (`opacity`, `transform`). Never animate `width`, `height`, `top`, `left`, `grid-template-columns`, or `margin`.
- Initial page load and responsive breakpoint crosses call `opened.quiet()` so already-open pieces do not replay entrance fades on resize.
- Never use `waiting-yes` (`.mo-meet`, `.mo-tick`) in Record; Record is a calm reference view, not a confirmation deck.
