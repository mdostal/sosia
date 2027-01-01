# Animation constraints — Career automatic acceptance (Brief D)

*Motion registry:* `.pHive/brand/motion.yaml` (strictly additive — one new moment `auto-undo-steps` added).

## Core motion rule: zero movement on automatic acceptance
- **No movement happens when Sosia takes a line in automatically.** Lines taken in automatically appear quietly in the log as a calm record.
- **`waiting-yes` (`.mo-meet`, `.mo-tick`) MUST NEVER be used anywhere in Brief D.** It belongs strictly to the owner's own yes on `For you` cards/rows. Playwright (`shoot.mjs`) enforces zero `.mo-meet` or `.mo-tick` elements on every rendered state.

## Approved moments used in Brief D

| Moment | Where used | Behaviour | `prefers-reduced-motion: reduce` |
| --- | --- | --- | --- |
| `auto-undo-steps` *(new in `motion.yaml`)* | Long undo (1,000 lines in steps of 50) progress bar (`.auto-bar-fill`) | `clip-path: inset(0 calc(100% - var(--mo-done)) 0 0)` advances once per finished step of 50 (`150 ms`, linear). Stops cleanly at the finished step on `Stop` or error. | Instant jump per completed step of 50 (`0 ms` transition); `aria-live="polite"` reads step counts. |
| `row-open` | Unfolding a job inline on mobile (`<= 1099 px`) or unfolding sources under a line (`.mo-appear`) | Subtle opacity arrival (`150 ms`), no layout bounce. | Instant appearance (`0 ms`). |
| `source-open` | Side paper drawer (`.paper.mo-source`) and exact-word mark (`.mo-exact`) | Calm side reveal (`220 ms`), exact words highlighted cleanly. | Instant reveal (`0 ms`). |
| `note-saved` | Inline status banners, receipts (`kept-yes`, `again-left-out`), and `Undo all` / `Switch to wide` confirmation boxes | Quiet arrival (`150 ms`), never steals focus unexpectedly unless user invoked the ask. | Instant appearance (`0 ms`). |
| `error` | Inline `role="alert"` on failed line undo or failed settings save | Instant calm arrival at the control (`"Nothing was changed"`), no shake. | Instant appearance (`0 ms`). |
| Switch thumb slide | Settings `#automatic` on/off switch thumb (`.sw-thumb`) | `transform: translateX(18px)` (`150 ms`, `--mo-arrive`). | Instant position change (`0 ms`). |

## Properties & safety
- Animate only GPU-composited properties (`clip-path`, `transform`, `opacity`). Never animate `width`, `height`, `top`, `left`, or `margin`.
- Under `@media (prefers-reduced-motion: reduce)`, every transition and keyframe in Brief D collapses to `0 ms` with no loss of state clarity.
